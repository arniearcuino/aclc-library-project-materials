import json
import os
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

from python.server import create_server

ROOT = Path(__file__).resolve().parents[1]


class ReservationApiTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.previous_db_path = os.environ.get("DB_PATH")
        os.environ["DB_PATH"] = str(Path(self.temp_dir.name) / "library.db")
        self.server = create_server(host="127.0.0.1", port=0, root_dir=ROOT)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        host, port = self.server.server_address[:2]
        self.base_url = f"http://{host}:{port}"
        self.book = self.server.db.register_book({
            "title": "HTTP Reservation Flow",
            "author": "Test Author",
            "isbn": "9780000000002",
            "copies": 1,
        })

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=3)
        self.server.db.close()
        if self.previous_db_path is None:
            os.environ.pop("DB_PATH", None)
        else:
            os.environ["DB_PATH"] = self.previous_db_path
        self.temp_dir.cleanup()

    def request_json(self, path, body=None):
        data = None if body is None else json.dumps(body).encode("utf-8")
        request = urllib.request.Request(
            self.base_url + path,
            data=data,
            headers={"Content-Type": "application/json"} if data is not None else {},
        )
        try:
            with urllib.request.urlopen(request, timeout=5) as response:
                return response.status, json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as error:
            return error.code, json.loads(error.read().decode("utf-8"))

    def test_reservation_approval_scanner_return_and_student_history(self):
        status, created = self.request_json("/api/reservations", {
            "bookId": self.book["id"],
            "bookTitle": self.book["title"],
            "studentId": "S-301",
            "requesterName": "Student Three",
        })
        self.assertEqual(status, 200)
        self.assertTrue(created["created"])
        reservation_id = created["reservation"]["id"]

        status, approval = self.request_json("/api/reservations/approve", {
            "reservationId": reservation_id,
            "verifiedStudentId": "S-301",
        })
        self.assertEqual(status, 200)
        self.assertTrue(approval["ok"])
        self.assertEqual(approval["book"]["available"], 0)

        with self.server.db._lock:
            self.server.db._conn.execute(
                "UPDATE loans SET due_date = 'Jan 01, 2020' WHERE id = ?",
                (approval["loan"]["id"],),
            )
            self.server.db._conn.commit()

        status, return_result = self.request_json("/api/scan/return", {
            "barcode": self.book["isbn"],
        })
        self.assertEqual(status, 200)
        self.assertTrue(return_result["ok"])
        self.assertEqual(return_result["book"]["available"], 1)

        status, payment = self.request_json("/api/members/pay-fines", {"query": "S-301"})
        self.assertEqual(status, 200)
        self.assertTrue(payment["ok"])
        self.assertGreater(payment["paid_amount"], 0)

        status, history = self.request_json("/api/members/loan-history?studentId=S-301")
        self.assertEqual(status, 200)
        self.assertEqual(history["loans"][0]["status"], "Returned")
        self.assertEqual(history["fine_logs"][0]["paid"], 1)
        self.assertIsNotNone(history["fine_logs"][0]["paid_at"])

    def test_scanner_payload_aliases_borrow_only_for_queue_head(self):
        status, created = self.request_json("/api/reservations", {
            "bookId": self.book["id"],
            "bookTitle": self.book["title"],
            "studentId": "S-302",
            "requesterName": "Student Two",
        })
        self.assertEqual(status, 200)

        status, borrowed = self.request_json("/api/scan/borrow", {
            "barcode": self.book["isbn"],
            "studentId": "S-302",
            "memberInput": "S-302",
        })
        self.assertEqual(status, 200)
        self.assertTrue(borrowed["ok"])
        self.assertEqual(borrowed["loan"]["borrower_name"], "Student Two")
        self.assertEqual(borrowed["book"]["available"], 0)
        self.assertEqual(self.server.db.list_reservations(), [])
