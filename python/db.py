"""ACLC Library data access through Supabase PostgREST."""

from __future__ import annotations

import hashlib
import hmac
import json
import re
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional


class SupabaseCursor:
    def __init__(self, payload: Dict[str, Any]) -> None:
        self._rows = list(payload.get("rows") or [])
        self._index = 0
        self.rowcount = int(payload.get("rowcount") or 0)
        lastrowid = payload.get("lastrowid")
        self.lastrowid = int(lastrowid) if lastrowid is not None else None

    def fetchone(self) -> Optional[Dict[str, Any]]:
        if self._index >= len(self._rows):
            return None
        row = self._rows[self._index]
        self._index += 1
        return row

    def fetchall(self) -> List[Dict[str, Any]]:
        rows = self._rows[self._index :]
        self._index = len(self._rows)
        return rows


class SupabaseSqlConnection:
    """Small adapter that runs the existing parameterized data queries via a service-only RPC."""

    _COLUMNS = {
        "books": ("id", "title", "author", "isbn", "category", "copies", "available", "cover_index", "cover_url", "created_at", "updated_at"),
        "loans": ("id", "book_id", "member_id", "book_title", "borrower_name", "borrowed_date", "due_date", "status", "cover_index", "returned_at", "created_at", "receipt_no", "copy_barcode", "renewed_count", "condition", "damage_fee", "damage_note", "updated_at"),
    }

    def __init__(self, url: str, service_role_key: str, timeout: float = 8.0) -> None:
        self.url = url.rstrip("/")
        self.service_role_key = service_role_key
        self.timeout = timeout

    def execute(self, sql: str, parameters: Any = ()) -> SupabaseCursor:
        pragma = re.fullmatch(r"\s*PRAGMA\s+table_info\((\w+)\)\s*", sql, re.IGNORECASE)
        if pragma:
            columns = self._COLUMNS.get(pragma.group(1).lower(), ())
            return SupabaseCursor({"rows": [{"name": name} for name in columns], "rowcount": len(columns)})
        clean_sql = re.sub(r"^\s*BEGIN\s+IMMEDIATE\s*;?\s*$", "SELECT 1 WHERE FALSE", sql, flags=re.I)
        clean_sql = re.sub(r"^\s*(COMMIT|ROLLBACK)\s*;?\s*$", "SELECT 1 WHERE FALSE", clean_sql, flags=re.I)
        body = json.dumps({"p_sql": clean_sql, "p_parameters": list(parameters or ())}).encode("utf-8")
        request = urllib.request.Request(
            f"{self.url}/rest/v1/rpc/execute_sql",
            data=body,
            headers={
                "apikey": self.service_role_key,
                "Authorization": f"Bearer {self.service_role_key}",
                "Content-Type": "application/json",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                result = json.loads(response.read().decode("utf-8"))
        except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, ValueError) as exc:
            detail = ""
            if isinstance(exc, urllib.error.HTTPError):
                try:
                    detail = exc.read().decode("utf-8", errors="replace")
                except OSError:
                    pass
            raise RuntimeError(f"Supabase database request failed: {detail or exc}") from exc
        if not isinstance(result, dict):
            raise RuntimeError("Supabase database returned an invalid response")
        return SupabaseCursor(result)

    def executescript(self, _sql: str) -> None:
        raise RuntimeError("Supabase schema must be installed from db/supabase_schema.sql")

    def commit(self) -> None:
        return None

    def rollback(self) -> None:
        return None

    def close(self) -> None:
        return None


def hash_password(password: str, salt: Optional[str] = None) -> str:
    salt_hex = salt or secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), 100_000)
    return f"{salt_hex}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    if "$" not in stored_hash:
        return False
    salt_hex, expected_hex = stored_hash.split("$", 1)
    try:
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), 100_000)
    except ValueError:
        return False
    return hmac.compare_digest(dk.hex(), expected_hex)


class LibraryDB:
    def __init__(
        self,
        *,
        supabase_url: str = "",
        supabase_service_role_key: str = "",
    ) -> None:
        if not supabase_url or not supabase_service_role_key:
            raise RuntimeError("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required")
        self._lock = threading.RLock()
        self._conn = SupabaseSqlConnection(supabase_url, supabase_service_role_key)

    def list_student_roster(self) -> List[Dict[str, Any]]:
        rows = self._request_student_roster("GET")
        deduped: Dict[str, Dict[str, Any]] = {}
        for row in rows:
            sid_key = str(row.get("student_id") or "").strip().casefold()
            if sid_key:
                deduped[sid_key] = row
        return list(deduped.values())

    def upsert_student_roster(self, rows: List[Dict[str, str]]) -> int:
        now = datetime.now().astimezone().isoformat()
        deduped: Dict[str, Dict[str, str]] = {}
        for row in rows:
            sid = str(row.get("student_id") or "").strip()
            if not sid:
                continue
            deduped[sid.casefold()] = {
                "student_id": sid,
                "full_name": str(row.get("full_name") or "").strip(),
                "email": str(row.get("email") or "").strip().lower(),
                "course": str(row.get("course") or "").strip(),
                "updated_at": now,
            }
        payload = list(deduped.values())
        if payload:
            self._request_student_roster("POST", payload)
        return len(payload)

    def delete_student_roster(self, student_id: str) -> None:
        sid = str(student_id or "").strip()
        if not sid:
            return
        query = urllib.parse.urlencode({"student_id": f"eq.{sid}"})
        url = f"{self._conn.url}/rest/v1/student_roster?{query}"
        req = urllib.request.Request(
            url,
            headers={
                "apikey": self._conn.service_role_key,
                "Authorization": f"Bearer {self._conn.service_role_key}",
                "Prefer": "return=minimal",
            },
            method="DELETE",
        )
        try:
            urllib.request.urlopen(req, timeout=10.0).close()
        except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError) as exc:
            raise RuntimeError(f"Supabase roster delete failed: {exc}") from exc

    def reset_library_data(self) -> None:
        """Clear operational student-resource records while preserving admin access and settings."""
        with self._lock:
            self._conn.execute(
                "TRUNCATE TABLE public.fines, public.fine_logs, public.reservations, public.loans, "
                "public.book_copies, public.books, public.members, public.calendar_events, "
                "public.notifications, public.scan_events, public.student_roster "
                "RESTART IDENTITY CASCADE"
            )
            self._conn.commit()

    def reset_activity_keep_books(self) -> None:
        """Clear loans, reservations, fines, roster, and logs in Supabase while keeping catalog books intact."""
        with self._lock:
            self._conn.execute(
                "TRUNCATE TABLE public.fines, public.fine_logs, public.reservations, public.loans, "
                "public.members, public.calendar_events, public.notifications, public.scan_events, "
                "public.student_roster RESTART IDENTITY CASCADE"
            )
            self._conn.execute("UPDATE public.books SET available = copies")
            self._conn.commit()

    def _request_student_roster(self, method: str, payload: Optional[List[Dict[str, str]]] = None) -> List[Dict[str, Any]]:
        columns = "student_id,full_name,email,course,created_at,updated_at"
        query = urllib.parse.urlencode({"select": columns, "order": "student_id.asc"})
        url = f"{self._conn.url}/rest/v1/student_roster?{query}"
        body = json.dumps(payload).encode("utf-8") if payload is not None else None
        headers = {
            "apikey": self._conn.service_role_key,
            "Authorization": f"Bearer {self._conn.service_role_key}",
            "Accept": "application/json",
        }
        if payload is not None:
            url += "&on_conflict=student_id"
            headers["Content-Type"] = "application/json"
            headers["Prefer"] = "resolution=merge-duplicates,return=representation"
        request = urllib.request.Request(url, data=body, headers=headers, method=method)
        try:
            with urllib.request.urlopen(request, timeout=15.0) as response:
                result = json.loads(response.read().decode("utf-8"))
        except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, ValueError) as exc:
            detail = ""
            if isinstance(exc, urllib.error.HTTPError):
                try:
                    detail = exc.read().decode("utf-8", errors="replace")
                except OSError:
                    pass
            raise RuntimeError(f"Supabase roster request failed: {detail or exc}") from exc
        if not isinstance(result, list):
            raise RuntimeError("Supabase returned an invalid roster response.")
        return result

    def ensure_admin(self, email: str, password: str) -> None:
        clean_email = str(email or "").strip().lower()
        clean_pw = str(password or "")
        if not clean_email or not clean_pw:
            return
        with self._lock:
            row = self._conn.execute("SELECT id FROM admins WHERE email = ?", (clean_email,)).fetchone()
            pw_hash = hash_password(clean_pw)
            if row:
                self._conn.execute("UPDATE admins SET password_hash = ? WHERE id = ?", (pw_hash, row["id"]))
            else:
                self._conn.execute(
                    "INSERT INTO admins (email, password_hash, role) VALUES (?, ?, 'admin')",
                    (clean_email, pw_hash),
                )
            self._conn.commit()

    def authenticate_admin(self, email: str, password: str, ttl_seconds: int = 86400) -> Optional[Dict[str, Any]]:
        clean_email = str(email or "").strip().lower()
        clean_pw = str(password or "")
        if not clean_email or not clean_pw:
            return None
        with self._lock:
            row = self._conn.execute(
                "SELECT id, email, password_hash, role FROM admins WHERE email = ?",
                (clean_email,),
            ).fetchone()
            if not row or not verify_password(clean_pw, row["password_hash"]):
                return None
            token = secrets.token_urlsafe(32)
            expires_at = time.time() + ttl_seconds
            self._conn.execute(
                "INSERT INTO sessions (token, admin_id, expires_at) VALUES (?, ?, ?)",
                (token, row["id"], expires_at),
            )
            self._conn.commit()
            return {
                "token": token,
                "expires_at": expires_at,
                "admin": {"id": row["id"], "email": row["email"], "role": row["role"]},
            }

    def get_session(self, token: str) -> Optional[Dict[str, Any]]:
        clean_token = str(token or "").strip()
        if not clean_token:
            return None
        now = time.time()
        with self._lock:
            row = self._conn.execute(
                """
                SELECT s.token, s.expires_at, a.id AS admin_id, a.email, a.role
                FROM sessions s
                JOIN admins a ON a.id = s.admin_id
                WHERE s.token = ?
                """,
                (clean_token,),
            ).fetchone()
            if not row:
                return None
            if float(row["expires_at"]) < now:
                self._conn.execute("DELETE FROM sessions WHERE token = ?", (clean_token,))
                self._conn.commit()
                return None
            return {
                "token": row["token"],
                "admin": {"id": row["admin_id"], "email": row["email"], "role": row["role"]},
            }

    def delete_session(self, token: str) -> None:
        clean_token = str(token or "").strip()
        if not clean_token:
            return
        with self._lock:
            self._conn.execute("DELETE FROM sessions WHERE token = ?", (clean_token,))
            self._conn.commit()

    def record_scan_event(self, code: str, target: str, source: str, cover_url: str, ts: float) -> int:
        with self._lock:
            cur = self._conn.execute(
                "INSERT INTO scan_events (code, target, source, cover_url, ts) VALUES (?, ?, ?, ?, ?)",
                (code, target, source, cover_url, ts),
            )
            self._conn.commit()
            return int(cur.lastrowid or 0)

    def recent_scan_events(self, limit: int = 50) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT seq, code, target, source, cover_url, ts FROM scan_events ORDER BY seq DESC LIMIT ?",
                (limit,),
            ).fetchall()
            return [dict(r) for r in reversed(rows)]

    @staticmethod
    def _norm_code(code: str) -> str:
        return re.sub(r"[^A-Za-z0-9]", "", str(code or "")).upper()

    @staticmethod
    def _parse_date(val: str) -> Optional[datetime]:
        text = str(val or "").strip()
        for fmt in ("%b %d, %Y", "%Y-%m-%d", "%m/%d/%Y"):
            try:
                return datetime.strptime(text, fmt)
            except ValueError:
                continue
        return None

    @staticmethod
    def _fmt_date(dt: datetime) -> str:
        return dt.strftime("%b %d, %Y")

    def _calc_overdue_days(self, due_date_str: str) -> int:
        due = self._parse_date(due_date_str)
        if not due:
            return 0
        now = datetime.now().replace(hour=0, minute=0, second=0, microsecond=0)
        delta = (now - due).days
        return max(0, delta)

    def authenticate_or_register_student(
        self,
        mode: str,
        email: str,
        password: str,
        full_name: str = "",
        dept: str = "BSIT",
    ) -> Dict[str, Any]:
        clean_email = str(email or "").strip().lower()
        if not clean_email or not password:
            return {"ok": False, "error": "Email and password are required."}
        base_url = self._conn.url
        key = self._conn.service_role_key
        q = urllib.parse.urlencode({"select": "student_id,full_name,email,course,password_hash", "email": f"ilike.{clean_email}", "limit": "1"})
        req = urllib.request.Request(
            f"{base_url}/rest/v1/student_roster?{q}",
            headers={"apikey": key, "Authorization": f"Bearer {key}", "Accept": "application/json"},
            method="GET",
        )
        try:
            with urllib.request.urlopen(req, timeout=5.0) as resp:
                rows = json.loads(resp.read().decode("utf-8"))
        except Exception as exc:
            return {"ok": False, "error": f"Roster lookup failed: {exc}"}
        if not rows:
            try:
                all_rows = self.list_student_roster()
                rows = [r for r in all_rows if str(r.get("email") or "").strip().lower() == clean_email][:1]
            except Exception:
                rows = []
        if not rows:
            return {"ok": False, "error": f"Email ({clean_email}) not found in Admin Excel Roster. Make sure it is saved in Admin -> Student Excel Roster."}
        row_d = rows[0]
        sid = str(row_d.get("student_id") or "")
        name = str(full_name or row_d.get("full_name") or clean_email.split("@")[0])
        course = str(row_d.get("course") or dept or "BSIT")
        stored_hash = str(row_d.get("password_hash") or "")

        def _patch_roster(payload: Dict[str, Any]) -> None:
            pq = urllib.parse.urlencode({"student_id": f"eq.{sid}"})
            preq = urllib.request.Request(
                f"{base_url}/rest/v1/student_roster?{pq}",
                data=json.dumps(payload).encode("utf-8"),
                headers={"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json", "Prefer": "return=minimal"},
                method="PATCH",
            )
            try:
                urllib.request.urlopen(preq, timeout=5.0).close()
            except Exception:
                pass

        if mode == "signup":
            if stored_hash:
                return {"ok": False, "error": "Account already registered. Please sign in instead."}
            _patch_roster({"password_hash": hash_password(password), "full_name": name, "course": course})
            return {"ok": True, "student": {"studentId": sid, "fullName": name, "email": clean_email, "dept": course}}
        if not stored_hash:
            return {"ok": False, "error": "Account not signed up yet. Please switch to Sign Up first."}
        if not verify_password(password, stored_hash):
            return {"ok": False, "error": "Invalid email or password."}
        return {"ok": True, "student": {"studentId": sid, "fullName": str(row_d.get("full_name") or name), "email": clean_email, "dept": course}}

    def list_books(self) -> List[Dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT b.id, b.title, b.author, b.isbn, b.category, b.copies, b.available, b.cover_index, b.cover_url,
                       (SELECT COUNT(*) FROM book_copies c WHERE c.book_id = b.id) AS linked_barcodes
                FROM books b
                ORDER BY b.id DESC
                """
            ).fetchall()
            out = []
            for r in rows:
                d = dict(r)
                d["linked_barcodes"] = max(1 if d.get("isbn") else 0, int(d.get("linked_barcodes") or 0))
                out.append(d)
            return out

    @staticmethod
    def _normalize_student_id(value: str) -> str:
        clean = str(value or "").strip()
        clean = re.sub(r"^ACLC[-\s]*LIB[-\s]*", "", clean, flags=re.IGNORECASE)
        return clean.upper()

    @staticmethod
    def _active_reservation_sql(alias: str = "r") -> str:
        return (
            f"LOWER(COALESCE({alias}.status, '')) NOT IN "
            "('fulfilled', 'complete', 'completed', 'cancelled', 'canceled', 'expired', 'borrowed')"
        )

    def _reservation_rows_locked(self) -> List[Dict[str, Any]]:
        rows = self._conn.execute(
            f"""
            SELECT r.id, r.book_id, r.member_id, r.book_title, r.requester_name, r.requested_date,
                   r.status, r.created_at, m.student_id, m.dept, b.isbn, b.available, b.copies,
                   b.cover_index, b.cover_url
            FROM reservations r
            LEFT JOIN members m ON m.id = r.member_id
            LEFT JOIN books b ON b.id = r.book_id
            WHERE {self._active_reservation_sql()}
            ORDER BY r.book_id, r.created_at, r.id
            """
        ).fetchall()
        positions: Dict[str, int] = {}
        result: List[Dict[str, Any]] = []
        for row in rows:
            item = dict(row)
            book_key = str(item.get("book_id") or item.get("book_title") or "")
            positions[book_key] = positions.get(book_key, 0) + 1
            item["queue_position"] = positions[book_key]
            item["available"] = int(item.get("available") or 0)
            item["copies"] = int(item.get("copies") or 0)
            item["availability_status"] = "Available" if item["available"] > 0 else "Waitlist"
            result.append(item)
        return result

    def list_reservations(self, student_id: str = "") -> List[Dict[str, Any]]:
        expected_id = self._normalize_student_id(student_id)
        with self._lock:
            rows = self._reservation_rows_locked()

        reservations: List[Dict[str, Any]] = []
        for item in rows:
            if expected_id and self._normalize_student_id(item.get("student_id", "")) != expected_id:
                continue
            clearance_key = item.get("student_id") or item.get("requester_name") or ""
            clearance = self.check_member_clearance(str(clearance_key))
            item["cleared"] = bool(clearance["cleared"])
            item["total_due"] = float(clearance["total_due"])
            item["is_first_in_queue"] = item["queue_position"] == 1
            item["can_approve"] = (
                item["is_first_in_queue"] and item["available"] > 0 and item["cleared"]
            )
            reservations.append(item)
        return reservations

    def create_reservation(
        self,
        book_id: Any = None,
        book_title: str = "",
        isbn: str = "",
        student_id: str = "",
        requester_name: str = "",
        dept: str = "BSIT",
    ) -> Dict[str, Any]:
        clean_student_id = str(student_id or "").strip()
        normalized_student_id = self._normalize_student_id(clean_student_id)
        clean_title = str(book_title or "").strip()
        clean_isbn = str(isbn or "").strip()
        clean_name = str(requester_name or "").strip() or clean_student_id
        if not normalized_student_id:
            return {"ok": False, "error": "Student ID is required"}

        with self._lock:
            self._conn.execute("BEGIN IMMEDIATE")
            try:
                book = None
                if book_id not in (None, ""):
                    book = self._conn.execute("SELECT * FROM books WHERE id = ?", (str(book_id),)).fetchone()
                if not book and clean_isbn and clean_isbn != "—":
                    for candidate in self._conn.execute("SELECT * FROM books").fetchall():
                        if self._norm_code(candidate["isbn"]) == self._norm_code(clean_isbn):
                            book = candidate
                            break
                if not book and clean_title:
                    book = self._conn.execute(
                        "SELECT * FROM books WHERE LOWER(TRIM(title)) = LOWER(TRIM(?)) ORDER BY id DESC LIMIT 1",
                        (clean_title,),
                    ).fetchone()
                if not book and clean_title:
                    self._conn.execute(
                        "INSERT INTO books (title, author, isbn, category, copies, available, cover_index) VALUES (?, ?, ?, ?, 3, 3, 1)",
                        (clean_title, "ACLC Collection", clean_isbn or "", "BSIT / CS"),
                    )
                    book = self._conn.execute(
                        "SELECT * FROM books WHERE LOWER(TRIM(title)) = LOWER(TRIM(?)) ORDER BY id DESC LIMIT 1",
                        (clean_title,),
                    ).fetchone()
                if not book:
                    self._conn.rollback()
                    return {"ok": False, "error": "Book was not found in the library catalog"}

                member = None
                for candidate in self._conn.execute("SELECT * FROM members").fetchall():
                    if self._normalize_student_id(candidate["student_id"]) == normalized_student_id:
                        member = candidate
                        break
                if member:
                    member_id = int(member["id"])
                    if not clean_name or clean_name == clean_student_id:
                        clean_name = str(member["name"] or clean_name)
                else:
                    cursor = self._conn.execute(
                        "INSERT INTO members (student_id, name, dept, status) VALUES (?, ?, ?, 'Active')",
                        (normalized_student_id, clean_name, str(dept or "BSIT").strip() or "BSIT"),
                    )
                    member_id = int(cursor.lastrowid)

                duplicate = self._conn.execute(
                    f"""
                    SELECT id FROM reservations r
                    WHERE r.book_id = ? AND r.member_id = ? AND {self._active_reservation_sql()}
                    ORDER BY r.created_at, r.id LIMIT 1
                    """,
                    (book["id"], member_id),
                ).fetchone()
                if duplicate:
                    reservation_id = int(duplicate["id"])
                    self._conn.commit()
                    created = False
                else:
                    cursor = self._conn.execute(
                        """
                        INSERT INTO reservations
                          (book_id, member_id, book_title, requester_name, requested_date, status)
                        VALUES (?, ?, ?, ?, ?, 'Pending')
                        """,
                        (
                            book["id"],
                            member_id,
                            book["title"],
                            clean_name,
                            datetime.now().strftime("%Y-%m-%d"),
                        ),
                    )
                    reservation_id = int(cursor.lastrowid)
                    self._conn.commit()
                    created = True
            except Exception:
                self._conn.rollback()
                raise

        reservation = next(
            (item for item in self.list_reservations() if int(item["id"]) == reservation_id),
            None,
        )
        return {"ok": True, "created": created, "reservation": reservation}

    def cancel_reservation(self, reservation_id: Any, student_id: str) -> Dict[str, Any]:
        normalized_student_id = self._normalize_student_id(student_id)
        if not normalized_student_id:
            return {"ok": False, "error": "Student ID is required"}
        with self._lock:
            self._conn.execute("BEGIN IMMEDIATE")
            try:
                row = self._conn.execute(
                    """
                    SELECT r.id, r.status, m.student_id
                    FROM reservations r LEFT JOIN members m ON m.id = r.member_id
                    WHERE r.id = ?
                    """,
                    (reservation_id,),
                ).fetchone()
                if not row:
                    self._conn.rollback()
                    return {"ok": False, "error": "Reservation not found"}
                if self._normalize_student_id(row["student_id"]) != normalized_student_id:
                    self._conn.rollback()
                    return {"ok": False, "error": "Student ID does not match this reservation"}
                if str(row["status"] or "").lower() in {
                    "fulfilled", "complete", "completed", "cancelled", "canceled", "expired", "borrowed"
                }:
                    self._conn.rollback()
                    return {"ok": False, "error": "Reservation is no longer active"}
                self._conn.execute("UPDATE reservations SET status = 'Cancelled' WHERE id = ?", (row["id"],))
                self._conn.commit()
            except Exception:
                self._conn.rollback()
                raise
        return {"ok": True, "reservation_id": int(reservation_id)}

    def approve_reservation(
        self,
        reservation_id: Any,
        verified_student_id: str,
        loan_days: int = 14,
        fine_rate: float = 10.0,
    ) -> Dict[str, Any]:
        verified_id = self._normalize_student_id(verified_student_id)
        if not verified_id:
            return {"ok": False, "error": "Scan or enter the student's ID before approval"}

        with self._lock:
            self._conn.execute("BEGIN IMMEDIATE")
            try:
                row = self._conn.execute(
                    """
                    SELECT r.*, m.student_id, m.name, m.dept, b.available, b.copies, b.cover_index, b.isbn
                    FROM reservations r
                    LEFT JOIN members m ON m.id = r.member_id
                    LEFT JOIN books b ON b.id = r.book_id
                    WHERE r.id = ?
                    """,
                    (reservation_id,),
                ).fetchone()
                if not row:
                    self._conn.rollback()
                    return {"ok": False, "error": "Reservation not found"}
                if str(row["status"] or "").lower() in {
                    "fulfilled", "complete", "completed", "cancelled", "canceled", "expired", "borrowed"
                }:
                    self._conn.rollback()
                    return {"ok": False, "error": "Reservation is no longer active"}
                if self._normalize_student_id(row["student_id"]) != verified_id:
                    self._conn.rollback()
                    return {"ok": False, "error": "Scanned student ID does not match the reservation"}

                first = self._conn.execute(
                    f"""
                    SELECT id FROM reservations r
                    WHERE r.book_id = ? AND {self._active_reservation_sql()}
                    ORDER BY r.created_at, r.id LIMIT 1
                    """,
                    (row["book_id"],),
                ).fetchone()
                if not first or int(first["id"]) != int(row["id"]):
                    self._conn.rollback()
                    return {"ok": False, "error": "Only the first reservation in this book's queue may be approved"}

                book = self._conn.execute(
                    "SELECT id, title, isbn, available, cover_index FROM books WHERE id = ?",
                    (row["book_id"],),
                ).fetchone()
                if not book or int(book["available"] or 0) <= 0:
                    self._conn.rollback()
                    return {"ok": False, "error": "No copies are currently available; reservation remains queued"}

                clearance = self._check_member_clearance_locked(
                    str(row["student_id"] or row["requester_name"] or ""),
                    fine_rate=fine_rate,
                )
                if not clearance["cleared"]:
                    self._conn.rollback()
                    return {
                        "ok": False,
                        "blocked": True,
                        "error": "Student has an outstanding fine or overdue loan",
                        "clearance": clearance,
                    }

                changed = self._conn.execute(
                    "UPDATE books SET available = available - 1, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND available > 0",
                    (book["id"],),
                )
                if changed.rowcount != 1:
                    self._conn.rollback()
                    return {"ok": False, "error": "No copies are currently available; reservation remains queued"}

                today = datetime.now()
                borrowed_date = self._fmt_date(today)
                due_date = self._fmt_date(today + timedelta(days=max(1, int(loan_days))))
                borrower_name = str(row["name"] or row["requester_name"] or "")
                cursor = self._conn.execute(
                    """
                    INSERT INTO loans
                      (book_id, member_id, book_title, borrower_name, borrowed_date, due_date, status, cover_index)
                    VALUES (?, ?, ?, ?, ?, ?, 'Borrowed', ?)
                    """,
                    (
                        book["id"],
                        row["member_id"],
                        book["title"],
                        borrower_name,
                        borrowed_date,
                        due_date,
                        int(book["cover_index"] or 1),
                    ),
                )
                self._conn.execute(
                    "UPDATE reservations SET status = 'Fulfilled' WHERE id = ?",
                    (row["id"],),
                )
                self._conn.commit()
                loan = dict(self._conn.execute("SELECT * FROM loans WHERE id = ?", (cursor.lastrowid,)).fetchone())
                updated_book = dict(self._conn.execute("SELECT * FROM books WHERE id = ?", (book["id"],)).fetchone())
                return {"ok": True, "loan": loan, "book": updated_book}
            except Exception:
                self._conn.rollback()
                raise

    def get_member_loan_history(self, student_id: str) -> Dict[str, Any]:
        normalized_id = self._normalize_student_id(student_id)
        if not normalized_id:
            return {"loans": [], "fine_logs": []}
        with self._lock:
            member_rows = self._conn.execute("SELECT id, student_id, name FROM members").fetchall()
            name_counts: Dict[str, int] = {}
            for row in member_rows:
                name = str(row["name"] or "").casefold()
                if name:
                    name_counts[name] = name_counts.get(name, 0) + 1
            matching_members = [
                dict(row) for row in member_rows
                if self._normalize_student_id(row["student_id"]) == normalized_id
            ]
            member_ids = [int(row["id"]) for row in matching_members]
            member_names = {
                str(row["name"] or "").casefold()
                for row in matching_members
                if name_counts.get(str(row["name"] or "").casefold()) == 1
            }
            legacy_names = sorted(member_names | {normalized_id.casefold()})
            member_clause = ""
            member_params: List[Any] = []
            if member_ids:
                placeholders = ",".join("?" for _ in member_ids)
                member_clause = f"l.member_id IN ({placeholders}) OR "
                member_params.extend(member_ids)
            name_placeholders = ",".join("?" for _ in legacy_names)
            loan_rows = self._conn.execute(
                f"""
                SELECT l.id, l.book_id, l.member_id, l.book_title, l.borrower_name, l.borrowed_date,
                       l.due_date, l.status, l.cover_index, l.returned_at, l.created_at,
                       b.isbn, b.cover_url
                FROM loans l LEFT JOIN books b ON b.id = l.book_id
                WHERE {member_clause}(l.member_id IS NULL AND LOWER(l.borrower_name) IN ({name_placeholders}))
                ORDER BY l.created_at DESC, l.id DESC
                """,
                tuple(member_params + legacy_names),
            ).fetchall()
            fine_rows = self._conn.execute(
                """
                SELECT id, member_key, borrower_name, book_title, book_isbn, due_date, overdue_days,
                       amount, paid, paid_at, created_at
                FROM fine_logs ORDER BY created_at DESC, id DESC
                """
            ).fetchall()

        loans = [dict(row) for row in loan_rows]
        fine_logs = [
            dict(row) for row in fine_rows
            if self._normalize_student_id(row["member_key"]) == normalized_id
            or (
                str(row["member_key"] or "").casefold() in member_names
                and str(row["borrower_name"] or "").casefold() in member_names
            )
        ]
        return {"loans": loans, "fine_logs": fine_logs}

    def link_copy_barcode(self, book_id: str, barcode: str) -> Dict[str, Any]:
        clean_code = str(barcode or "").strip()
        if not clean_code:
            return {"ok": False, "error": "Barcode is required"}
        norm = self._norm_code(clean_code)
        with self._lock:
            book_row = self._conn.execute("SELECT * FROM books WHERE id = ?", (book_id,)).fetchone()
            if not book_row:
                return {"ok": False, "error": "Book not found"}
            if book_row["isbn"]:
                self._conn.execute(
                    "INSERT OR IGNORE INTO book_copies (book_id, barcode) VALUES (?, ?)",
                    (book_row["id"], book_row["isbn"]),
                )
            existing_copies = self._conn.execute("SELECT book_id, barcode FROM book_copies").fetchall()
            for c in existing_copies:
                if self._norm_code(c["barcode"]) == norm:
                    return {"ok": False, "error": f"Barcode {clean_code} is already linked"}
            self._conn.execute(
                "INSERT INTO book_copies (book_id, barcode) VALUES (?, ?)",
                (book_row["id"], clean_code),
            )
            cnt_row = self._conn.execute(
                "SELECT COUNT(*) AS cnt FROM book_copies WHERE book_id = ?",
                (book_row["id"],),
            ).fetchone()
            linked_count = int(cnt_row["cnt"] or 1)
            copies = int(book_row["copies"] or 1)
            if linked_count > copies:
                self._conn.execute(
                    "UPDATE books SET copies = ?, available = available + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                    (linked_count, book_row["id"]),
                )
            self._conn.commit()
            updated = dict(self._conn.execute("SELECT * FROM books WHERE id = ?", (book_row["id"],)).fetchone())
            updated["linked_barcodes"] = linked_count
            return {
                "ok": True,
                "book": updated,
                "linked_count": linked_count,
                "remaining": max(0, int(updated["copies"] or 1) - linked_count),
            }

    def get_sync_snapshot(self) -> Dict[str, Any]:
        with self._lock:
            books = [
                dict(r)
                for r in self._conn.execute(
                    "SELECT id, title, author, isbn, category, copies, available, cover_index, cover_url FROM books ORDER BY id DESC"
                ).fetchall()
            ]
            members = [
                dict(r)
                for r in self._conn.execute(
                    "SELECT id, student_id, name, dept, status FROM members ORDER BY id DESC"
                ).fetchall()
            ]
            loans = [
                dict(r)
                for r in self._conn.execute(
                    "SELECT id, book_id, member_id, book_title, borrower_name, borrowed_date, due_date, status, cover_index FROM loans WHERE returned_at IS NULL ORDER BY id DESC"
                ).fetchall()
            ]
            return {"books": books, "members": members, "loans": loans}

    def lookup_barcode(self, code: str, fine_rate: float = 10.0) -> Dict[str, Any]:
        clean = str(code or "").strip()
        norm = self._norm_code(clean)
        if not clean:
            return {"status": "empty"}
        with self._lock:
            books = self._conn.execute(
                "SELECT id, title, author, isbn, category, copies, available, cover_index, cover_url FROM books"
            ).fetchall()
            # 1. Direct Receipt No. match (e.g. REC-2026-00006)
            receipt_row = self._conn.execute(
                """
                SELECT id, book_id, member_id, book_title, borrower_name, borrowed_date, due_date, status, receipt_no
                FROM loans
                WHERE returned_at IS NULL AND receipt_no != '' AND UPPER(TRIM(receipt_no)) = UPPER(?)
                ORDER BY id DESC LIMIT 1
                """,
                (clean,),
            ).fetchone()
            if receipt_row:
                r_loan = dict(receipt_row)
                r_book = None
                for b in books:
                    if str(b["id"]) == str(r_loan.get("book_id")) or b["title"].strip().lower() == r_loan["book_title"].strip().lower():
                        r_book = dict(b)
                        break
                if not r_book:
                    r_book = {
                        "id": r_loan.get("book_id") or 0,
                        "title": r_loan["book_title"],
                        "author": "",
                        "isbn": clean,
                        "category": "General",
                        "copies": 1,
                        "available": 0,
                        "cover_index": 1,
                        "cover_url": "",
                    }
                overdue_days = self._calc_overdue_days(r_loan["due_date"])
                if r_loan["status"] == "Overdue" and overdue_days == 0:
                    overdue_days = 1
                fine_amount = round(overdue_days * fine_rate, 2)
                logs = self._conn.execute(
                    "SELECT id, borrower_name, book_title, due_date, overdue_days, amount, paid, created_at FROM fine_logs WHERE LOWER(borrower_name) = LOWER(?) ORDER BY id DESC LIMIT 10",
                    (r_loan["borrower_name"],),
                ).fetchall()
                r_loan["overdue_days"] = overdue_days
                r_loan["fine_amount"] = fine_amount
                r_loan["is_overdue"] = overdue_days > 0 or r_loan["status"] == "Overdue"
                r_loan["logs"] = [dict(r) for r in logs]
                return {
                    "status": "borrowed",
                    "code": r_book.get("isbn") or clean,
                    "book": r_book,
                    "loan": r_loan,
                    "active_loans": [r_loan],
                    "logs": r_loan["logs"],
                }

            # 2. Unique copy barcode lookup (book_copies)
            copy_rows = self._conn.execute("SELECT id, book_id, barcode FROM book_copies").fetchall()
            matched_copy = None
            for cr in copy_rows:
                if self._norm_code(cr["barcode"]) == norm:
                    matched_copy = dict(cr)
                    break
            if matched_copy:
                copy_book = next((dict(b) for b in books if str(b["id"]) == str(matched_copy["book_id"])), None)
                if copy_book:
                    copy_loan_row = self._conn.execute(
                        """
                        SELECT id, book_id, member_id, book_title, borrower_name, borrowed_date, due_date, status, receipt_no, copy_barcode
                        FROM loans
                        WHERE returned_at IS NULL AND copy_barcode != '' AND UPPER(TRIM(copy_barcode)) = UPPER(?)
                        ORDER BY id DESC LIMIT 1
                        """,
                        (matched_copy["barcode"],),
                    ).fetchone()
                    if copy_loan_row:
                        c_loan = dict(copy_loan_row)
                        overdue_days = self._calc_overdue_days(c_loan["due_date"])
                        if c_loan["status"] == "Overdue" and overdue_days == 0:
                            overdue_days = 1
                        fine_amount = round(overdue_days * fine_rate, 2)
                        logs = self._conn.execute(
                            "SELECT id, borrower_name, book_title, due_date, overdue_days, amount, paid, created_at FROM fine_logs WHERE LOWER(borrower_name) = LOWER(?) ORDER BY id DESC LIMIT 10",
                            (c_loan["borrower_name"],),
                        ).fetchall()
                        c_loan["overdue_days"] = overdue_days
                        c_loan["fine_amount"] = fine_amount
                        c_loan["is_overdue"] = overdue_days > 0 or c_loan["status"] == "Overdue"
                        c_loan["logs"] = [dict(r) for r in logs]
                        return {
                            "status": "borrowed",
                            "code": matched_copy["barcode"],
                            "book": copy_book,
                            "loan": c_loan,
                            "active_loans": [c_loan],
                            "logs": c_loan["logs"],
                        }
                    if int(copy_book.get("available") or 0) > 0:
                        return {"status": "available", "code": matched_copy["barcode"], "book": copy_book}

            matched_book = None
            for b in books:
                if self._norm_code(b["isbn"]) == norm or str(b["id"]) == clean:
                    matched_book = dict(b)
                    break
            if not matched_book:
                return {"status": "new", "code": clean}

            loan_rows = self._conn.execute(
                """
                SELECT id, book_id, member_id, book_title, borrower_name, borrowed_date, due_date, status, receipt_no
                FROM loans
                WHERE returned_at IS NULL AND (book_id = ? OR LOWER(book_title) = LOWER(?))
                ORDER BY id DESC
                """,
                (matched_book["id"], matched_book["title"]),
            ).fetchall()

            active_loans: List[Dict[str, Any]] = []
            for loan_row in loan_rows:
                loan = dict(loan_row)
                overdue_days = self._calc_overdue_days(loan["due_date"])
                if loan["status"] == "Overdue" and overdue_days == 0:
                    overdue_days = 1
                fine_amount = round(overdue_days * fine_rate, 2)
                logs = self._conn.execute(
                    "SELECT id, borrower_name, book_title, due_date, overdue_days, amount, paid, created_at FROM fine_logs WHERE LOWER(borrower_name) = LOWER(?) ORDER BY id DESC LIMIT 10",
                    (loan["borrower_name"],),
                ).fetchall()
                loan["overdue_days"] = overdue_days
                loan["fine_amount"] = fine_amount
                loan["is_overdue"] = overdue_days > 0 or loan["status"] == "Overdue"
                loan["logs"] = [dict(r) for r in logs]
                active_loans.append(loan)

            avail_count = int(matched_book.get("available") or 0)
            if avail_count > 0:
                if active_loans:
                    return {
                        "status": "mixed",
                        "code": clean,
                        "book": matched_book,
                        "loan": active_loans[0],
                        "active_loans": active_loans,
                        "logs": active_loans[0]["logs"],
                    }
                return {"status": "available", "code": clean, "book": matched_book}

            if active_loans:
                return {
                    "status": "borrowed",
                    "code": clean,
                    "book": matched_book,
                    "loan": active_loans[0],
                    "active_loans": active_loans,
                    "logs": active_loans[0]["logs"],
                }

            return {"status": "unavailable", "code": clean, "book": matched_book}

    def register_book(self, data: Dict[str, Any]) -> Dict[str, Any]:
        title = str(data.get("title") or "").strip()
        isbn = str(data.get("isbn") or data.get("code") or "").strip()
        author = str(data.get("author") or "").strip()
        category = str(data.get("category") or "General").strip() or "General"
        copies = max(1, int(data.get("copies") or 1))
        cover_url = str(data.get("coverUrl") or data.get("cover_url") or "").strip()
        existing_book_id = str(data.get("existingBookId") or data.get("existing_book_id") or "").strip()
        if not isbn:
            raise ValueError("Barcode/ISBN is required")
        norm = self._norm_code(isbn)
        with self._lock:
            if existing_book_id:
                parent = self._conn.execute("SELECT * FROM books WHERE id = ?", (existing_book_id,)).fetchone()
                if parent:
                    self._conn.execute(
                        "INSERT OR IGNORE INTO book_copies (book_id, barcode) VALUES (?, ?)",
                        (parent["id"], isbn),
                    )
                    self._conn.execute(
                        "UPDATE books SET copies = copies + 1, available = available + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                        (parent["id"],),
                    )
                    self._conn.commit()
                    updated = self._conn.execute("SELECT * FROM books WHERE id = ?", (parent["id"],)).fetchone()
                    return dict(updated)
            if not title:
                raise ValueError("Title and barcode/ISBN are required")
            existing = self._conn.execute("SELECT id, isbn FROM books").fetchall()
            for row in existing:
                if self._norm_code(row["isbn"]) == norm:
                    self._conn.execute(
                        """
                        UPDATE books SET title = ?, author = ?, category = ?, copies = copies + ?, available = available + ?,
                        cover_url = CASE WHEN ? != '' THEN ? ELSE cover_url END, updated_at = CURRENT_TIMESTAMP
                        WHERE id = ?
                        """,
                        (title, author, category, copies, copies, cover_url, cover_url, row["id"]),
                    )
                    self._conn.execute(
                        "INSERT OR IGNORE INTO book_copies (book_id, barcode) VALUES (?, ?)",
                        (row["id"], isbn),
                    )
                    self._conn.commit()
                    updated = self._conn.execute("SELECT * FROM books WHERE id = ?", (row["id"],)).fetchone()
                    return dict(updated)
            cur = self._conn.execute(
                """
                INSERT INTO books (title, author, isbn, category, copies, available, cover_index, cover_url)
                VALUES (?, ?, ?, ?, ?, ?, 1, ?)
                """,
                (title, author, isbn, category, copies, copies, cover_url),
            )
            self._conn.execute(
                "INSERT OR IGNORE INTO book_copies (book_id, barcode) VALUES (?, ?)",
                (cur.lastrowid, isbn),
            )
            self._conn.commit()
            created = self._conn.execute("SELECT * FROM books WHERE id = ?", (cur.lastrowid,)).fetchone()
            return dict(created)

    def update_book(self, identifier: str, data: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        clean = str(identifier or "").strip()
        norm = self._norm_code(clean)
        title = str(data.get("title") or "").strip()
        isbn = str(data.get("isbn") or "").strip()
        author = str(data.get("author") or "").strip()
        category = str(data.get("category") or "General").strip() or "General"
        if not title or not isbn:
            raise ValueError("Title and barcode/ISBN are required")
        with self._lock:
            rows = self._conn.execute("SELECT * FROM books").fetchall()
            target = None
            for r in rows:
                if str(r["id"]) == clean or self._norm_code(r["isbn"]) == norm:
                    target = dict(r)
                    break
            if not target:
                return None
            next_copies = max(1, int(data.get("copies") or target["copies"] or 1))
            delta = next_copies - int(target["copies"] or 1)
            next_available = max(0, min(next_copies, int(target["available"] or 0) + delta))
            self._conn.execute(
                """
                UPDATE books
                SET title = ?, author = ?, isbn = ?, category = ?, copies = ?, available = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
                """,
                (title, author, isbn, category, next_copies, next_available, target["id"]),
            )
            self._conn.commit()
            updated = self._conn.execute("SELECT * FROM books WHERE id = ?", (target["id"],)).fetchone()
            return dict(updated)

    def delete_book(self, identifier: str) -> Optional[Dict[str, Any]]:
        clean = str(identifier or "").strip()
        norm = self._norm_code(clean)
        with self._lock:
            rows = self._conn.execute("SELECT * FROM books").fetchall()
            target = None
            for r in rows:
                if str(r["id"]) == clean or self._norm_code(r["isbn"]) == norm:
                    target = dict(r)
                    break
            if not target:
                return None
            self._conn.execute("DELETE FROM books WHERE id = ?", (target["id"],))
            self._conn.commit()
            return target

    def get_fine_summary(self) -> Dict[str, float]:
        with self._lock:
            row = self._conn.execute(
                """
                SELECT
                  COALESCE(SUM(CASE WHEN paid = 1 THEN amount ELSE 0 END), 0) AS total_collected,
                  COALESCE(SUM(CASE WHEN paid = 0 THEN amount ELSE 0 END), 0) AS total_outstanding
                FROM fine_logs
                """
            ).fetchone()
            return {
                "total_collected": round(float(row["total_collected"] or 0), 2),
                "total_outstanding": round(float(row["total_outstanding"] or 0), 2),
            }

    def check_member_clearance(self, query: str, fine_rate: float = 10.0) -> Dict[str, Any]:
        with self._lock:
            return self._check_member_clearance_locked(query, fine_rate)

    def _check_member_clearance_locked(self, query: str, fine_rate: float = 10.0) -> Dict[str, Any]:
        clean = str(query or "").strip()
        member_row = self._conn.execute(
            "SELECT id, student_id, name, dept, status FROM members WHERE LOWER(student_id) = LOWER(?) OR LOWER(name) = LOWER(?) LIMIT 1",
            (clean, clean),
        ).fetchone()
        if not member_row:
            members = self._conn.execute(
                "SELECT id, student_id, name, dept, status FROM members"
            ).fetchall()
            member_row = next(
                (
                    row for row in members
                    if self._normalize_student_id(row["student_id"]) == self._normalize_student_id(clean)
                ),
                None,
            )
        member = dict(member_row) if member_row else {"student_id": "", "name": clean, "dept": "BSIT", "status": "Active"}
        borrower_name = member["name"] or clean
        student_id = member.get("student_id") or ""

        active_loans = self._conn.execute(
            "SELECT id, book_title, borrowed_date, due_date, status FROM loans WHERE returned_at IS NULL AND LOWER(borrower_name) = LOWER(?)",
            (borrower_name,),
        ).fetchall()
        overdue_loans = []
        for loan in active_loans:
            overdue_days = self._calc_overdue_days(loan["due_date"])
            if overdue_days > 0 or loan["status"] == "Overdue":
                days = max(1, overdue_days) if loan["status"] == "Overdue" and overdue_days == 0 else overdue_days
                overdue_loans.append(
                    {**dict(loan), "overdue_days": days, "fine_amount": round(days * fine_rate, 2)}
                )

        unpaid_rows = self._conn.execute(
            """
            SELECT id, borrower_name, book_title, book_isbn, due_date, overdue_days, amount, paid, created_at
            FROM fine_logs
            WHERE paid = 0 AND (LOWER(borrower_name) = LOWER(?) OR (? != '' AND LOWER(member_key) = LOWER(?)))
            ORDER BY id DESC
            """,
            (borrower_name, student_id, student_id),
        ).fetchall()
        unpaid_fines = [dict(row) for row in unpaid_rows]
        fine_total = round(
            sum(float(fine["amount"] or 0) for fine in unpaid_fines)
            + sum(float(loan["fine_amount"] or 0) for loan in overdue_loans),
            2,
        )
        cleared = len(overdue_loans) == 0 and len(unpaid_fines) == 0
        summary_row = self._conn.execute(
            "SELECT COALESCE(SUM(CASE WHEN paid = 1 THEN amount ELSE 0 END), 0) AS total_collected FROM fine_logs"
        ).fetchone()
        return {
            "cleared": cleared,
            "member": member,
            "overdue_loans": overdue_loans,
            "unpaid_fines": unpaid_fines,
            "total_due": fine_total,
            "total_collected": round(float(summary_row["total_collected"] or 0), 2),
        }

    def pay_member_fines(self, query: str, tendered: Optional[float] = None) -> Dict[str, Any]:
        clean = str(query or "").strip()
        with self._lock:
            clearance = self._check_member_clearance_locked(clean)
            if clearance["overdue_loans"]:
                return {
                    "ok": False,
                    "error": "Return overdue books before settling fines",
                    "total_due": clearance["total_due"],
                }
            m_row = self._conn.execute(
                "SELECT student_id, name FROM members WHERE LOWER(student_id) = LOWER(?) OR LOWER(name) = LOWER(?) LIMIT 1",
                (clean, clean),
            ).fetchone()
            if not m_row:
                members = self._conn.execute("SELECT student_id, name FROM members").fetchall()
                m_row = next(
                    (
                        row for row in members
                        if self._normalize_student_id(row["student_id"]) == self._normalize_student_id(clean)
                    ),
                    None,
                )
            alt_name = m_row["name"] if m_row else clean
            alt_sid = m_row["student_id"] if m_row and m_row["student_id"] else clean
            rows = self._conn.execute(
                """
                SELECT id, amount FROM fine_logs
                WHERE paid = 0 AND (
                  LOWER(borrower_name) IN (LOWER(?), LOWER(?))
                  OR LOWER(member_key) IN (LOWER(?), LOWER(?))
                )
                """,
                (clean, alt_name, clean, alt_sid),
            ).fetchall()
            total_due = round(sum(float(r["amount"] or 0) for r in rows), 2)
            money = total_due if tendered is None else float(tendered)
            if total_due > 0 and money < total_due:
                return {
                    "ok": False,
                    "error": f"Insufficient payment: due ₱{total_due:.2f}, received ₱{money:.2f}",
                    "total_due": total_due,
                    "tendered": money,
                    "paid_amount": 0.0,
                    "change": 0.0,
                }
            cur = self._conn.execute(
                """
                UPDATE fine_logs SET paid = 1, paid_at = CURRENT_TIMESTAMP
                WHERE paid = 0 AND (
                  LOWER(borrower_name) IN (LOWER(?), LOWER(?))
                  OR LOWER(member_key) IN (LOWER(?), LOWER(?))
                )
                """,
                (clean, alt_name, clean, alt_sid),
            )
            self._conn.commit()
            coll_row = self._conn.execute(
                "SELECT COALESCE(SUM(CASE WHEN paid = 1 THEN amount ELSE 0 END), 0) AS total_collected FROM fine_logs"
            ).fetchone()
            return {
                "ok": True,
                "count": int(cur.rowcount or 0),
                "total_due": total_due,
                "tendered": round(money, 2),
                "paid_amount": total_due,
                "change": round(max(0.0, money - total_due), 2),
                "total_collected": round(float(coll_row["total_collected"] or 0), 2),
            }

    def sync_client_mutation(self, action: str, data: Dict[str, Any]) -> Dict[str, Any]:
        with self._lock:
            if action == "clearAll":
                self._conn.execute("DELETE FROM loans")
                self._conn.execute("DELETE FROM book_copies")
                self._conn.execute("DELETE FROM books")
                self._conn.execute("DELETE FROM members")
                self._conn.execute("DELETE FROM fine_logs")
                self._conn.commit()
                return {"ok": True}

            if action in ("upsertBook", "addBook", "updateBook"):
                title = str(data.get("title") or "").strip()
                isbn = str(data.get("isbn") or "").strip()
                if not title or not isbn:
                    return {"ok": False, "error": "Title and ISBN required"}
                author = str(data.get("author") or "").strip()
                category = str(data.get("category") or "General").strip() or "General"
                copies = max(1, int(data.get("copies") or 1))
                available = max(0, min(copies, int(data.get("available") if data.get("available") is not None else copies)))
                cover_url = str(data.get("coverUrl") or data.get("cover_url") or "").strip()
                norm = self._norm_code(isbn)
                existing = self._conn.execute("SELECT id, isbn FROM books").fetchall()
                for r in existing:
                    if self._norm_code(r["isbn"]) == norm:
                        self._conn.execute(
                            "UPDATE books SET title=?, author=?, category=?, copies=?, available=?, cover_url=CASE WHEN ?!='' THEN ? ELSE cover_url END, updated_at=CURRENT_TIMESTAMP WHERE id=?",
                            (title, author, category, copies, available, cover_url, cover_url, r["id"]),
                        )
                        self._conn.commit()
                        return {"ok": True}
                self._conn.execute(
                    "INSERT INTO books (title, author, isbn, category, copies, available, cover_index, cover_url) VALUES (?, ?, ?, ?, ?, ?, 1, ?)",
                    (title, author, isbn, category, copies, available, cover_url),
                )
                self._conn.commit()
                return {"ok": True}

            if action == "deleteBook":
                ident = str(data.get("isbn") or data.get("id") or "").strip()
                norm = self._norm_code(ident)
                rows = self._conn.execute("SELECT id, isbn FROM books").fetchall()
                for r in rows:
                    if str(r["id"]) == ident or (norm and self._norm_code(r["isbn"]) == norm):
                        self._conn.execute("DELETE FROM books WHERE id = ?", (r["id"],))
                self._conn.commit()
                return {"ok": True}

            if action == "issueBook":
                title = str(data.get("title") or "").strip()
                borrower = str(data.get("borrower") or "").strip()
                borrowed = str(data.get("borrowed") or "").strip()
                due = str(data.get("due") or "").strip()
                receipt_no = str(data.get("receiptNo") or "").strip()
                if not title or not borrower:
                    return {"ok": False}
                book_row = self._conn.execute("SELECT id, available FROM books WHERE LOWER(title) = LOWER(?) LIMIT 1", (title,)).fetchone()
                book_id = book_row["id"] if book_row else None
                if book_row and int(book_row["available"] or 0) > 0:
                    self._conn.execute("UPDATE books SET available = MAX(0, available - 1), updated_at = CURRENT_TIMESTAMP WHERE id = ?", (book_id,))
                self._conn.execute(
                    "INSERT INTO loans (book_id, book_title, borrower_name, borrowed_date, due_date, status, receipt_no) VALUES (?, ?, ?, ?, ?, 'Borrowed', ?)",
                    (book_id, title, borrower, borrowed, due, receipt_no),
                )
                self._conn.commit()
                return {"ok": True}

            if action == "returnBook":
                title = str(data.get("title") or "").strip()
                borrower = str(data.get("borrower") or "").strip()
                receipt_no = str(data.get("receiptNo") or "").strip()
                loan_row = None
                if receipt_no:
                    loan_row = self._conn.execute(
                        "SELECT id, book_id FROM loans WHERE returned_at IS NULL AND UPPER(receipt_no) = UPPER(?) LIMIT 1",
                        (receipt_no,),
                    ).fetchone()
                if not loan_row and title and borrower:
                    loan_row = self._conn.execute(
                        "SELECT id, book_id FROM loans WHERE returned_at IS NULL AND LOWER(book_title) = LOWER(?) AND LOWER(borrower_name) = LOWER(?) ORDER BY id DESC LIMIT 1",
                        (title, borrower),
                    ).fetchone()
                if loan_row:
                    self._conn.execute("UPDATE loans SET status = 'Returned', returned_at = CURRENT_TIMESTAMP WHERE id = ?", (loan_row["id"],))
                    if loan_row["book_id"]:
                        self._conn.execute("UPDATE books SET available = MIN(copies, available + 1), updated_at = CURRENT_TIMESTAMP WHERE id = ?", (loan_row["book_id"],))
                    self._conn.commit()
                return {"ok": True}
        return {"ok": True}

    def hydrate_from_supabase(self, books: List[Dict[str, Any]], loans: List[Dict[str, Any]]) -> None:
        with self._lock:
            existing_books = self._conn.execute("SELECT id, isbn, title FROM books").fetchall()
            by_norm_isbn = {self._norm_code(r["isbn"]): r["id"] for r in existing_books if r["isbn"]}
            by_title = {r["title"].strip().lower(): r["id"] for r in existing_books if r["title"]}

            for b in books or []:
                title = str(b.get("title") or "").strip()
                isbn = str(b.get("isbn") or "").strip()
                if not title:
                    continue
                author = str(b.get("author") or "").strip()
                category = str(b.get("category") or "General").strip() or "General"
                copies = max(1, int(b.get("copies") or 1))
                avail = max(0, min(copies, int(b.get("available") if b.get("available") is not None else copies)))
                cover_url = str(b.get("cover_url") or b.get("coverUrl") or "").strip()
                norm = self._norm_code(isbn)
                existing_id = by_norm_isbn.get(norm) if norm else None
                if existing_id is None:
                    existing_id = by_title.get(title.lower())
                if existing_id is not None:
                    self._conn.execute(
                        "UPDATE books SET title=?, author=?, isbn=CASE WHEN ?!='' THEN ? ELSE isbn END, category=?, copies=?, available=?, cover_url=CASE WHEN ?!='' THEN ? ELSE cover_url END, updated_at=CURRENT_TIMESTAMP WHERE id=?",
                        (title, author, isbn, isbn, category, copies, avail, cover_url, cover_url, existing_id),
                    )
                    if norm:
                        by_norm_isbn[norm] = existing_id
                    by_title[title.lower()] = existing_id
                else:
                    cur = self._conn.execute(
                        "INSERT INTO books (title, author, isbn, category, copies, available, cover_index, cover_url) VALUES (?, ?, ?, ?, ?, ?, 1, ?)",
                        (title, author, isbn, category, copies, avail, cover_url),
                    )
                    new_id = cur.lastrowid
                    if norm:
                        by_norm_isbn[norm] = new_id
                    by_title[title.lower()] = new_id

            existing_loans = self._conn.execute(
                "SELECT id, book_title, borrower_name, receipt_no FROM loans WHERE returned_at IS NULL"
            ).fetchall()
            seen_receipts = {str(r["receipt_no"] or "").strip().upper() for r in existing_loans if r["receipt_no"]}
            seen_pairs = {(str(r["book_title"] or "").strip().lower(), str(r["borrower_name"] or "").strip().lower()) for r in existing_loans}

            for l in loans or []:
                if l.get("returned_at") or str(l.get("status") or "").strip() == "Returned":
                    continue
                b_title = str(l.get("book_title") or l.get("title") or "").strip()
                borrower = str(l.get("borrower_name") or l.get("borrower") or "").strip()
                receipt_no = str(l.get("receipt_no") or l.get("receiptNo") or "").strip()
                if not b_title or not borrower:
                    continue
                if (receipt_no and receipt_no.upper() in seen_receipts) or ((b_title.lower(), borrower.lower()) in seen_pairs):
                    continue
                book_id = by_title.get(b_title.lower())
                borrowed = str(l.get("borrowed_date") or l.get("borrowed") or "").strip()
                due = str(l.get("due_date") or l.get("due") or "").strip()
                status = str(l.get("status") or "Borrowed").strip() or "Borrowed"
                self._conn.execute(
                    "INSERT INTO loans (book_id, book_title, borrower_name, borrowed_date, due_date, status, receipt_no) VALUES (?, ?, ?, ?, ?, ?, ?)",
                    (book_id, b_title, borrower, borrowed, due, status, receipt_no),
                )
                if receipt_no:
                    seen_receipts.add(receipt_no.upper())
                seen_pairs.add((b_title.lower(), borrower.lower()))

            self._conn.commit()

    def borrow_by_barcode(
        self,
        code: str,
        borrower_name: str,
        student_id: str = "",
        dept: str = "BSIT",
        loan_days: int = 14,
        fine_rate: float = 10.0,
        pay_fines: bool = False,
    ) -> Dict[str, Any]:
        if pay_fines:
            payment = self.pay_member_fines(student_id or borrower_name)
            if not payment.get("ok"):
                return {"ok": False, "blocked": True, "payment": payment}

        lookup = self.lookup_barcode(code, fine_rate=fine_rate)
        if lookup.get("status") == "new":
            return {"ok": False, "error": "Barcode not registered yet"}
        book = lookup["book"]

        now = datetime.now()
        borrowed_str = self._fmt_date(now)
        due_str = self._fmt_date(now + timedelta(days=loan_days))
        with self._lock:
            self._conn.execute("BEGIN IMMEDIATE")
            try:
                member_rows = self._conn.execute("SELECT * FROM members").fetchall()
                member = next(
                    (
                        candidate for candidate in member_rows
                        if student_id
                        and self._normalize_student_id(candidate["student_id"]) == self._normalize_student_id(student_id)
                    ),
                    None,
                )
                if not member and not student_id:
                    member = next(
                        (
                            candidate for candidate in member_rows
                            if str(candidate["name"] or "").casefold() == str(borrower_name or "").casefold()
                        ),
                        None,
                    )
                if not member:
                    cursor = self._conn.execute(
                        "INSERT INTO members (student_id, name, dept, status) VALUES (?, ?, ?, 'Active')",
                        (self._normalize_student_id(student_id), borrower_name, dept or "BSIT"),
                    )
                    member_id = int(cursor.lastrowid)
                else:
                    member_id = int(member["id"])
                    borrower_name = str(member["name"] or borrower_name)
                    if not student_id:
                        student_id = str(member["student_id"] or "")
                    if not dept:
                        dept = str(member["dept"] or "BSIT")
                    self._conn.execute(
                        "UPDATE members SET status = 'Active', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                        (member_id,),
                    )

                clearance = self._check_member_clearance_locked(student_id or borrower_name, fine_rate)
                if not clearance["cleared"]:
                    self._conn.rollback()
                    return {"ok": False, "blocked": True, "clearance": clearance}

                first_reservation = self._conn.execute(
                    f"""
                    SELECT r.id, r.member_id, m.student_id
                    FROM reservations r LEFT JOIN members m ON m.id = r.member_id
                    WHERE r.book_id = ? AND {self._active_reservation_sql()}
                    ORDER BY r.created_at, r.id LIMIT 1
                    """,
                    (book["id"],),
                ).fetchone()
                if first_reservation:
                    if (
                        self._normalize_student_id(first_reservation["student_id"])
                        != self._normalize_student_id(student_id)
                    ):
                        self._conn.rollback()
                        return {
                            "ok": False,
                            "blocked": True,
                            "error": "This book is reserved for the first student in its queue",
                            "queue_reservation_id": int(first_reservation["id"]),
                        }
                    self._conn.execute(
                        "UPDATE reservations SET status = 'Fulfilled' WHERE id = ?",
                        (first_reservation["id"],),
                    )

                changed = self._conn.execute(
                    "UPDATE books SET available = available - 1, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND available > 0",
                    (book["id"],),
                )
                if changed.rowcount != 1:
                    self._conn.rollback()
                    return {"ok": False, "error": "No available copies"}

                cursor = self._conn.execute(
                    """
                    INSERT INTO loans (book_id, member_id, book_title, borrower_name, borrowed_date, due_date, status, cover_index, copy_barcode)
                    VALUES (?, ?, ?, ?, ?, ?, 'Borrowed', ?, ?)
                    """,
                    (
                        book["id"],
                        member_id,
                        book["title"],
                        borrower_name,
                        borrowed_str,
                        due_str,
                        book.get("cover_index", 1),
                        str(code or "").strip(),
                    ),
                )
                self._conn.commit()
                loan = dict(self._conn.execute("SELECT * FROM loans WHERE id = ?", (cursor.lastrowid,)).fetchone())
                updated_book = dict(self._conn.execute("SELECT * FROM books WHERE id = ?", (book["id"],)).fetchone())
                return {
                    "ok": True,
                    "book": updated_book,
                    "loan": loan,
                    "borrower": borrower_name,
                    "student_id": student_id,
                    "dept": dept,
                }
            except Exception:
                self._conn.rollback()
                raise

    def return_by_barcode(
        self,
        code: str,
        pay_fine: bool = False,
        fine_rate: float = 10.0,
        tendered: Optional[float] = None,
        payer_id: str = "",
        loan_id: Optional[int] = None,
    ) -> Dict[str, Any]:
        lookup = self.lookup_barcode(code, fine_rate=fine_rate)
        if lookup.get("status") not in ("borrowed", "mixed"):
            return {"ok": False, "error": "No active loan found for this barcode"}
        book = lookup["book"]
        active_loans = lookup.get("active_loans") or [lookup["loan"]]
        loan = lookup["loan"]
        if loan_id is not None:
            for item in active_loans:
                if str(item.get("id")) == str(loan_id):
                    loan = item
                    break
        overdue_days = int(loan.get("overdue_days") or 0)
        fine_amount = float(loan.get("fine_amount") or 0.0)
        is_overdue = overdue_days > 0 or loan.get("status") == "Overdue"
        effective_fine = max(fine_rate, fine_amount) if is_overdue else 0.0

        if pay_fine and is_overdue:
            if not str(payer_id or "").strip():
                return {"ok": False, "error": "Scan or enter Student/Member ID to pay fine"}
            money = effective_fine if tendered is None else float(tendered)
            if money < effective_fine:
                return {
                    "ok": False,
                    "error": f"Insufficient amount: fine is ₱{effective_fine:.2f}, entered ₱{money:.2f}",
                }
            change_amount = round(money - effective_fine, 2)
        else:
            money = 0.0
            change_amount = 0.0

        with self._lock:
            self._conn.execute("BEGIN IMMEDIATE")
            try:
                active_loan = self._conn.execute(
                    "SELECT id FROM loans WHERE id = ? AND returned_at IS NULL",
                    (loan["id"],),
                ).fetchone()
                if not active_loan:
                    self._conn.rollback()
                    return {"ok": False, "error": "This loan has already been returned"}
                changed = self._conn.execute(
                    "UPDATE loans SET status = 'Returned', returned_at = CURRENT_TIMESTAMP WHERE id = ? AND returned_at IS NULL",
                    (loan["id"],),
                )
                if changed.rowcount != 1:
                    self._conn.rollback()
                    return {"ok": False, "error": "This loan has already been returned"}
                self._conn.execute(
                    "UPDATE books SET available = MIN(copies, available + 1), updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                    (book["id"],),
                )
                if is_overdue:
                    member_key = loan["borrower_name"]
                    if loan.get("member_id"):
                        mrow = self._conn.execute(
                            "SELECT student_id FROM members WHERE id = ?", (loan["member_id"],)
                        ).fetchone()
                        if mrow and mrow["student_id"]:
                            member_key = mrow["student_id"]
                    self._conn.execute(
                        """
                        INSERT INTO fine_logs (member_key, borrower_name, book_title, book_isbn, due_date, overdue_days, amount, paid, paid_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, CASE WHEN ? = 1 THEN CURRENT_TIMESTAMP ELSE NULL END)
                        """,
                        (
                            member_key,
                            loan["borrower_name"],
                            book["title"],
                            book["isbn"],
                            loan["due_date"],
                            max(1, overdue_days),
                            effective_fine,
                            1 if pay_fine else 0,
                            1 if pay_fine else 0,
                        ),
                    )
                self._conn.commit()
                updated_book = dict(self._conn.execute("SELECT * FROM books WHERE id = ?", (book["id"],)).fetchone())
                return {
                    "ok": True,
                    "book": updated_book,
                    "loan": loan,
                    "was_overdue": is_overdue,
                    "fine_amount": effective_fine,
                    "fine_paid": pay_fine,
                    "tendered": round(money, 2),
                    "paid_amount": effective_fine if pay_fine else 0.0,
                    "change": change_amount,
                }
            except Exception:
                self._conn.rollback()
                raise

    def close(self) -> None:
        with self._lock:
            self._conn.close()
