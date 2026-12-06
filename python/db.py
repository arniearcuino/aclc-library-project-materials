"""ACLC Library data access through Supabase PostgREST."""

from __future__ import annotations

import hashlib
import hmac
import json
import re
import secrets
import sqlite3
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path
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
        if re.fullmatch(r"\s*(BEGIN\s+IMMEDIATE|COMMIT|ROLLBACK)\s*;?\s*", sql, re.IGNORECASE):
            return SupabaseCursor({"rows": [], "rowcount": 0})
        clean_sql = sql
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
        self._res_lock = threading.RLock()
        self._conn = SupabaseSqlConnection(supabase_url, supabase_service_role_key)
        res_dir = Path(__file__).resolve().parent.parent / "data"
        res_dir.mkdir(parents=True, exist_ok=True)
        self._res_db_path = res_dir / "reservations.db"
        self._res_conn = sqlite3.connect(str(self._res_db_path), check_same_thread=False)
        self._res_conn.row_factory = sqlite3.Row
        self._res_conn.execute(
            """
            CREATE TABLE IF NOT EXISTS reservations (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                book_id INTEGER,
                book_title TEXT NOT NULL,
                isbn TEXT DEFAULT '',
                student_id TEXT NOT NULL,
                requester_name TEXT NOT NULL,
                dept TEXT DEFAULT 'BSIT',
                requested_date TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'Pending',
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            )
            """
        )
        self._res_conn.commit()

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
            self._res_conn.execute("DELETE FROM reservations")
            self._res_conn.commit()

    def reset_activity_keep_books(self) -> None:
        """Clear loans, reservations, fines, roster, and logs in Supabase while keeping catalog books intact."""
        with self._lock:
            self._conn.execute(
                "TRUNCATE TABLE public.fines, public.fine_logs, public.reservations, public.loans, "
                "public.members, public.calendar_events, public.notifications, public.scan_events, "
                "public.student_roster RESTART IDENTITY CASCADE"
            )
            self._conn.execute("UPDATE public.books SET available = copies WHERE id IS NOT NULL")
            self._conn.commit()
            self._res_conn.execute("DELETE FROM reservations")
            self._res_conn.commit()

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
            return {"ok": False, "error": "Student account not found."}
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

    def _rest_table(self, table: str, method: str, query_params: Optional[Dict[str, str]] = None, payload: Any = None, prefer: str = "") -> Any:
        qs = urllib.parse.urlencode(query_params or {})
        url = f"{self._conn.url}/rest/v1/{table}" + (f"?{qs}" if qs else "")
        body = json.dumps(payload).encode("utf-8") if payload is not None else None
        headers = {
            "apikey": self._conn.service_role_key,
            "Authorization": f"Bearer {self._conn.service_role_key}",
            "Accept": "application/json",
        }
        if payload is not None:
            headers["Content-Type"] = "application/json"
        if prefer:
            headers["Prefer"] = prefer
        req = urllib.request.Request(url, data=body, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=8.0) as resp:
                raw = resp.read().decode("utf-8")
                return json.loads(raw) if raw else []
        except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, ValueError) as exc:
            detail = ""
            if isinstance(exc, urllib.error.HTTPError):
                try:
                    detail = exc.read().decode("utf-8", errors="replace")
                except OSError:
                    pass
            raise RuntimeError(f"Supabase {table} request failed: {detail or exc}") from exc

    def _rest_reservations(self, method: str, query_params: Optional[Dict[str, str]] = None, payload: Any = None, prefer: str = "") -> Any:
        return self._rest_table("reservations", method, query_params, payload, prefer)

    def _row_to_reservation(self, row: Dict[str, Any]) -> Dict[str, Any]:
        ext = str(row.get("external_id") or "")
        member_obj = row.get("members") if isinstance(row.get("members"), dict) else {}
        sid = str(member_obj.get("student_id") or (ext.split("::", 1)[0] if "::" in ext else "")).strip()
        return {
            "id": int(row["id"]),
            "book_id": row.get("book_id"),
            "book_title": str(row.get("book_title") or ""),
            "isbn": "",
            "student_id": sid,
            "requester_name": str(row.get("requester_name") or sid),
            "dept": str(row.get("dept") or "BSIT"),
            "requested_date": str(row.get("requested_date") or ""),
            "status": str(row.get("status") or "Pending"),
            "created_at": str(row.get("created_at") or ""),
            "available": 1,
            "copies": 1,
            "availability_status": "Available",
            "clearance": {"cleared": True, "unpaid_fines": 0.0, "overdue_count": 0},
        }

    def list_reservations(self, student_id: str = "") -> List[Dict[str, Any]]:
        expected_id = self._normalize_student_id(student_id)
        rows = self._rest_reservations(
            "GET",
            {
                "select": "id,external_id,book_id,member_id,book_title,requester_name,dept,requested_date,status,queue_position,created_at,members(student_id)",
                "order": "created_at.asc,id.asc",
            },
        )
        # Compute unpaid fines per student from public.loans in one fast query
        unpaid_by_sid: Dict[str, float] = {}
        try:
            loan_rows = self._rest_table("loans", "GET", {"select": "external_id,due_date,returned_at,damage_fee,members(student_id)"})
            for lr in (loan_rows if isinstance(loan_rows, list) else []):
                m_obj = lr.get("members") if isinstance(lr.get("members"), dict) else {}
                l_ext = str(lr.get("external_id") or "")
                l_sid = self._normalize_student_id(str(m_obj.get("student_id") or (l_ext.split("::", 1)[0] if "::" in l_ext else "")))
                if not l_sid:
                    continue
                fee = float(lr.get("damage_fee") or 0)
                if fee <= 0 and not lr.get("returned_at"):
                    od = self._calc_overdue_days(str(lr.get("due_date") or ""))
                    if od > 0:
                        fee = od * 10.0
                if fee > 0:
                    unpaid_by_sid[l_sid] = unpaid_by_sid.get(l_sid, 0.0) + fee
        except Exception:
            pass

        inactive = {"fulfilled", "complete", "completed", "cancelled", "canceled", "expired", "borrowed"}
        positions: Dict[str, int] = {}
        reservations: List[Dict[str, Any]] = []
        for raw in (rows if isinstance(rows, list) else []):
            status_l = str(raw.get("status") or "").strip().lower()
            if status_l in inactive:
                continue
            item = self._row_to_reservation(raw)
            book_key = item["book_title"].strip().lower()
            positions[book_key] = positions.get(book_key, 0) + 1
            item["queue_position"] = positions[book_key]
            if expected_id and self._normalize_student_id(item["student_id"]) != expected_id:
                continue
            sid_norm = self._normalize_student_id(item["student_id"])
            u_fine = round(unpaid_by_sid.get(sid_norm, 0.0), 2)
            item["clearance"] = {"cleared": u_fine <= 0, "unpaid_fines": u_fine, "overdue_count": 0}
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
        clean_name = str(requester_name or "").strip() or clean_student_id
        clean_dept = str(dept or "BSIT").strip() or "BSIT"
        if not normalized_student_id:
            return {"ok": False, "error": "Student ID is required"}
        if not clean_title:
            return {"ok": False, "error": "Book title is required"}
        ext_id = f"{normalized_student_id}::{clean_title.lower()}"
        payload = {
            "external_id": ext_id,
            "book_title": clean_title[:255],
            "requester_name": clean_name[:255],
            "dept": clean_dept[:64],
            "requested_date": datetime.now().strftime("%Y-%m-%d"),
            "status": "Pending",
            "queue_position": 1,
        }
        rows = self._rest_reservations(
            "POST",
            {"on_conflict": "external_id"},
            payload,
            prefer="resolution=merge-duplicates,return=representation",
        )
        row = rows[0] if isinstance(rows, list) and rows else None
        reservation = self._row_to_reservation(row) if row else None
        if reservation:
            reservation["queue_position"] = 1
        return {"ok": True, "created": True, "reservation": reservation}

    def cancel_reservation(self, reservation_id: Any, student_id: str) -> Dict[str, Any]:
        normalized_student_id = self._normalize_student_id(student_id)
        if not normalized_student_id:
            return {"ok": False, "error": "Student ID is required"}
        rows = self._rest_reservations(
            "GET",
            {"select": "id,external_id,members(student_id)", "id": f"eq.{reservation_id}", "limit": "1"},
        )
        if not rows:
            return {"ok": False, "error": "Reservation not found"}
        item = self._row_to_reservation(rows[0])
        if item["student_id"] and self._normalize_student_id(item["student_id"]) != normalized_student_id:
            return {"ok": False, "error": "You can only cancel your own reservation"}
        self._rest_reservations(
            "PATCH",
            {"id": f"eq.{reservation_id}"},
            {"status": "Cancelled"},
            prefer="return=minimal",
        )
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
        rows = self._rest_reservations(
            "GET",
            {"select": "id,external_id,book_id,book_title,requester_name,dept,status,members(student_id)", "id": f"eq.{reservation_id}", "limit": "1"},
        )
        if not rows:
            return {"ok": False, "error": "Reservation not found"}
        item = self._row_to_reservation(rows[0])
        if item["status"].lower() in {"fulfilled", "complete", "completed", "cancelled", "canceled", "expired", "borrowed"}:
            return {"ok": False, "error": "Reservation is no longer active"}
        sid = self._normalize_student_id(item["student_id"] or verified_id)
        if item["student_id"] and sid != verified_id:
            return {"ok": False, "error": "Scanned student ID does not match the reservation"}

        # Block approval if student has any unpaid fines
        hist = self.get_member_loan_history(sid)
        unpaid_total = sum(float(f.get("amount") or 0) for f in (hist.get("fine_logs") or []) if not int(f.get("paid") or 0))
        for l_item in (hist.get("loans") or []):
            if float(l_item.get("damage_fee") or 0) <= 0 and not l_item.get("returned_at"):
                od = self._calc_overdue_days(str(l_item.get("due_date") or ""))
                if od > 0:
                    unpaid_total += od * 10.0
        if unpaid_total > 0:
            return {"ok": False, "blocked": True, "error": f"Student has an unpaid fine of ₱{unpaid_total:.2f}. Settle at the library desk before approval."}

        # Ensure member exists in Supabase public.members
        member_id = rows[0].get("member_id")
        if not member_id:
            m_rows = self._rest_table("members", "GET", {"select": "id,student_id", "student_id": f"ilike.{sid}", "limit": "1"})
            if m_rows:
                member_id = int(m_rows[0]["id"])
            else:
                m_created = self._rest_table(
                    "members",
                    "POST",
                    payload={"student_id": sid, "name": item["requester_name"] or sid, "dept": item["dept"] or "BSIT", "status": "Active"},
                    prefer="return=representation",
                )
                if m_created:
                    member_id = int(m_created[0]["id"])

        # Find matching book in Supabase public.books & decrement availability if present
        book_id = item.get("book_id")
        updated_book = None
        b_rows = self._rest_table(
            "books",
            "GET",
            {"select": "id,title,isbn,available,copies,cover_index", "title": f"ilike.{item['book_title']}", "limit": "1"},
        )
        if b_rows:
            b_row = b_rows[0]
            book_id = int(b_row["id"])
            avail = int(b_row.get("available") or 0)
            if avail > 0:
                patched_b = self._rest_table(
                    "books",
                    "PATCH",
                    {"id": f"eq.{book_id}"},
                    {"available": avail - 1},
                    prefer="return=representation",
                )
                updated_book = patched_b[0] if patched_b else b_row

        today = datetime.now()
        borrowed_date = self._fmt_date(today)
        due_date = self._fmt_date(today + timedelta(days=max(1, int(loan_days))))
        loan_payload = {
            "external_id": f"{sid}::{item['book_title'].lower()}::{int(time.time() * 1000)}",
            "book_id": book_id,
            "member_id": member_id,
            "book_title": item["book_title"][:255],
            "borrower_name": (item["requester_name"] or sid)[:255],
            "borrowed_date": borrowed_date,
            "due_date": due_date,
            "status": "Borrowed",
            "cover_index": int((updated_book or {}).get("cover_index") or 1),
        }
        loan_rows = self._rest_table("loans", "POST", payload=loan_payload, prefer="return=representation")
        loan = loan_rows[0] if loan_rows else loan_payload
        loan["student_id"] = sid

        self._rest_reservations(
            "PATCH",
            {"id": f"eq.{reservation_id}"},
            {"status": "Fulfilled"},
            prefer="return=minimal",
        )
        return {"ok": True, "loan": loan, "book": updated_book}

    def get_member_loan_history(self, student_id: str) -> Dict[str, Any]:
        normalized_id = self._normalize_student_id(student_id)
        if not normalized_id:
            return {"loans": [], "fine_logs": []}
        rows = self._rest_table(
            "loans",
            "GET",
            {
                "select": "id,external_id,book_id,member_id,book_title,borrower_name,borrowed_date,due_date,status,cover_index,returned_at,damage_fee,damage_note,members(student_id),books(isbn,cover_index,cover_url)",
                "order": "id.desc",
            },
        )
        loans: List[Dict[str, Any]] = []
        fine_logs: List[Dict[str, Any]] = []
        for row in (rows if isinstance(rows, list) else []):
            member_obj = row.get("members") if isinstance(row.get("members"), dict) else {}
            ext = str(row.get("external_id") or "")
            row_sid = str(member_obj.get("student_id") or (ext.split("::", 1)[0] if "::" in ext else "")).strip()
            if self._normalize_student_id(row_sid) != normalized_id:
                continue
            book_obj = row.get("books") if isinstance(row.get("books"), dict) else {}
            fee = float(row.get("damage_fee") or 0)
            note = str(row.get("damage_note") or "").strip()
            loans.append({
                "id": int(row["id"]),
                "book_id": row.get("book_id"),
                "book_title": str(row.get("book_title") or ""),
                "borrower_name": str(row.get("borrower_name") or ""),
                "student_id": row_sid,
                "borrowed_date": str(row.get("borrowed_date") or ""),
                "due_date": str(row.get("due_date") or ""),
                "status": str(row.get("status") or "Borrowed"),
                "returned_at": row.get("returned_at"),
                "isbn": str(book_obj.get("isbn") or ""),
                "cover_index": int(book_obj.get("cover_index") or row.get("cover_index") or 1),
                "cover_url": str(book_obj.get("cover_url") or ""),
                "damage_fee": fee,
                "damage_note": note,
            })
            paid_matches = re.findall(r"\[Paid\s*₱([0-9]+(?:\.[0-9]+)?)([^\]]*)\]", note)
            paid_sum = sum(float(m[0]) for m in paid_matches)
            is_late = "[late]" in note.lower() or "late" in note.lower() or "overdue" in note.lower()
            if fee > 0:
                fine_logs.append({
                    "id": f"loan-fine-{row['id']}",
                    "loan_id": int(row["id"]),
                    "book_title": str(row.get("book_title") or ""),
                    "reason": note or ("Overdue Return" if is_late else "Damage / Library Charge"),
                    "kind": "late" if is_late else "damage",
                    "amount": fee,
                    "paid": 0,
                    "created_at": str(row.get("due_date") or ""),
                })
            elif paid_sum > 0:
                fine_logs.append({
                    "id": f"loan-fine-paid-{row['id']}",
                    "loan_id": int(row["id"]),
                    "book_title": str(row.get("book_title") or ""),
                    "reason": note or "Fine Paid",
                    "kind": "late" if is_late else "damage",
                    "amount": round(paid_sum, 2),
                    "paid": 1,
                    "paid_at": self._fmt_date(datetime.now()),
                    "created_at": str(row.get("due_date") or ""),
                })
        return {"loans": loans, "fine_logs": fine_logs, "fine_rate_per_day": 10.0}

    def list_all_loans(self) -> List[Dict[str, Any]]:
        rows = self._rest_table(
            "loans",
            "GET",
            {
                "select": "id,external_id,book_id,book_title,borrower_name,borrowed_date,due_date,status,returned_at,damage_fee,damage_note,members(student_id),books(isbn)",
                "order": "id.desc",
            },
        )
        out: List[Dict[str, Any]] = []
        for row in (rows if isinstance(rows, list) else []):
            member_obj = row.get("members") if isinstance(row.get("members"), dict) else {}
            ext = str(row.get("external_id") or "")
            sid = str(member_obj.get("student_id") or (ext.split("::", 1)[0] if "::" in ext else "")).strip()
            book_obj = row.get("books") if isinstance(row.get("books"), dict) else {}
            out.append({
                "id": int(row["id"]),
                "book_id": row.get("book_id"),
                "book": str(row.get("book_title") or ""),
                "isbn": str(book_obj.get("isbn") or ""),
                "studentId": sid or str(row.get("borrower_name") or ""),
                "borrowerName": str(row.get("borrower_name") or ""),
                "dueDate": str(row.get("due_date") or ""),
                "status": str(row.get("status") or "Borrowed"),
                "fine": float(row.get("damage_fee") or 0),
                "fineNote": str(row.get("damage_note") or ""),
            })
        return out

    def mark_loan_returned_by_id(self, loan_id: Any) -> Dict[str, Any]:
        rows = self._rest_table("loans", "GET", {"select": "id,book_id,status", "id": f"eq.{loan_id}", "limit": "1"})
        if not rows:
            return {"ok": False, "error": "Loan not found"}
        loan = rows[0]
        self._rest_table(
            "loans",
            "PATCH",
            {"id": f"eq.{loan_id}"},
            {"status": "Returned", "returned_at": datetime.now().astimezone().isoformat()},
            prefer="return=minimal",
        )
        if loan.get("book_id"):
            b_rows = self._rest_table("books", "GET", {"select": "id,available,copies", "id": f"eq.{loan['book_id']}", "limit": "1"})
            if b_rows:
                b = b_rows[0]
                avail = int(b.get("available") or 0)
                copies = int(b.get("copies") or avail + 1)
                if avail < copies:
                    self._rest_table("books", "PATCH", {"id": f"eq.{b['id']}"}, {"available": avail + 1}, prefer="return=minimal")
        return {"ok": True}

    def add_loan_fine_by_id(self, loan_id: Any, amount: float, fine_type: str = "Damage", reason: str = "") -> Dict[str, Any]:
        rows = self._rest_table("loans", "GET", {"select": "id,due_date,damage_fee,damage_note", "id": f"eq.{loan_id}", "limit": "1"})
        if not rows:
            return {"ok": False, "error": "Loan not found"}
        loan = rows[0]
        kind = str(fine_type or "Damage").strip()
        clean_reason = str(reason or "").strip()
        if kind.lower() == "late" and float(amount or 0) <= 0:
            overdue_days = self._calc_overdue_days(str(loan.get("due_date") or ""))
            amount = max(1, overdue_days) * 10.0
        new_fee = round(float(loan.get("damage_fee") or 0) + max(0.0, float(amount or 0)), 2)
        label = f"[{kind}] {clean_reason}" if clean_reason else f"[{kind}]"
        prev_note = str(loan.get("damage_note") or "").strip()
        combined_note = f"{prev_note}; {label}" if prev_note else label
        self._rest_table(
            "loans",
            "PATCH",
            {"id": f"eq.{loan_id}"},
            {"damage_fee": new_fee, "damage_note": combined_note[:500]},
            prefer="return=minimal",
        )
        return {"ok": True, "fine": new_fee, "fineNote": combined_note[:500]}

    def clear_student_fines(self, student_id: str, amount_paid: Optional[float] = None) -> Dict[str, Any]:
        sid = self._normalize_student_id(student_id)
        if not sid:
            return {"ok": False, "error": "Student ID is required"}
        rows = self._rest_table("loans", "GET", {"select": "id,external_id,damage_fee,damage_note,members(student_id)", "order": "id.asc"})
        matching = []
        for row in (rows if isinstance(rows, list) else []):
            m_obj = row.get("members") if isinstance(row.get("members"), dict) else {}
            ext = str(row.get("external_id") or "")
            r_sid = self._normalize_student_id(str(m_obj.get("student_id") or (ext.split("::", 1)[0] if "::" in ext else "")))
            if r_sid == sid and float(row.get("damage_fee") or 0) > 0:
                matching.append(row)
        remaining_pay = float(amount_paid) if amount_paid is not None else sum(float(r.get("damage_fee") or 0) for r in matching)
        applied = 0.0
        remaining_balance = 0.0
        today_str = self._fmt_date(datetime.now())
        for row in matching:
            fee = float(row.get("damage_fee") or 0)
            deduct = min(fee, max(0.0, remaining_pay))
            new_fee = round(max(0.0, fee - deduct), 2)
            remaining_pay = round(max(0.0, remaining_pay - deduct), 2)
            applied = round(applied + deduct, 2)
            remaining_balance = round(remaining_balance + new_fee, 2)
            if deduct > 0:
                prev_note = str(row.get("damage_note") or "").strip()
                paid_tag = f"[Paid ₱{deduct:.2f} on {today_str}]"
                new_note = f"{prev_note}; {paid_tag}" if prev_note else paid_tag
                self._rest_table("loans", "PATCH", {"id": f"eq.{row['id']}"}, {"damage_fee": new_fee, "damage_note": new_note[:500]}, prefer="return=minimal")
        return {"ok": True, "applied": applied, "remaining": remaining_balance}

    def clear_student_history(self, student_id: str) -> Dict[str, Any]:
        sid = self._normalize_student_id(student_id)
        if not sid:
            return {"ok": False, "error": "Student ID is required"}
        rows = self._rest_table("loans", "GET", {"select": "id,external_id,status,returned_at,damage_fee,members(student_id)"})
        deleted = 0
        for row in (rows if isinstance(rows, list) else []):
            m_obj = row.get("members") if isinstance(row.get("members"), dict) else {}
            ext = str(row.get("external_id") or "")
            r_sid = self._normalize_student_id(str(m_obj.get("student_id") or (ext.split("::", 1)[0] if "::" in ext else "")))
            is_returned = bool(row.get("returned_at")) or str(row.get("status") or "").strip().lower() == "returned"
            if r_sid == sid and is_returned and float(row.get("damage_fee") or 0) <= 0:
                self._rest_table("loans", "DELETE", {"id": f"eq.{row['id']}"}, prefer="return=minimal")
                deleted += 1
        return {"ok": True, "deleted": deleted}

    def delete_loan_by_id(self, loan_id: Any) -> Dict[str, Any]:
        self._rest_table("loans", "DELETE", {"id": f"eq.{loan_id}"}, prefer="return=minimal")
        return {"ok": True}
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
