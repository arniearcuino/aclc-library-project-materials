from concurrent.futures import ThreadPoolExecutor
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "python"))

from db import LibraryDB


class ReservationFlowTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.db = LibraryDB(
            Path(self.temp_dir.name) / "library.db",
            schema_path=ROOT / "db" / "schema.sql",
        )
        self.book = self.db.register_book({
            "title": "Concurrency in Practice",
            "author": "Test Author",
            "isbn": "9780000000001",
            "copies": 1,
        })

    def tearDown(self):
        self.db.close()
        self.temp_dir.cleanup()

    def reserve(self, student_id, name):
        return self.db.create_reservation(
            book_id=self.book["id"],
            book_title=self.book["title"],
            isbn=self.book["isbn"],
            student_id=student_id,
            requester_name=name,
        )

    def test_queue_is_idempotent_fifo_and_uses_returned_stock(self):
        first = self.reserve("S-001", "First Student")
        repeated = self.reserve("S-001", "First Student")
        second = self.reserve("S-002", "Second Student")

        self.assertTrue(first["ok"])
        self.assertTrue(first["created"])
        self.assertFalse(repeated["created"])
        self.assertEqual(first["reservation"]["id"], repeated["reservation"]["id"])
        self.assertEqual([row["queue_position"] for row in self.db.list_reservations()], [1, 2])

        second_approval = self.db.approve_reservation(second["reservation"]["id"], "S-002")
        self.assertFalse(second_approval["ok"])
        self.assertIn("first reservation", second_approval["error"])
        wrong_id = self.db.approve_reservation(first["reservation"]["id"], "S-999")
        self.assertFalse(wrong_id["ok"])
        self.assertIn("does not match", wrong_id["error"])

        approved = self.db.approve_reservation(first["reservation"]["id"], "S-001")
        self.assertTrue(approved["ok"])
        self.assertEqual(approved["book"]["available"], 0)
        blocked = self.db.approve_reservation(second["reservation"]["id"], "S-002")
        self.assertFalse(blocked["ok"])
        self.assertIn("No copies", blocked["error"])

        returned = self.db.return_by_barcode(self.book["isbn"])
        self.assertTrue(returned["ok"])
        queue = self.db.list_reservations()
        self.assertEqual(queue[0]["id"], second["reservation"]["id"])
        self.assertEqual(queue[0]["availability_status"], "Available")
        self.assertTrue(queue[0]["can_approve"])

        second_approval = self.db.approve_reservation(second["reservation"]["id"], "S-002")
        self.assertTrue(second_approval["ok"])
        self.assertEqual(second_approval["book"]["available"], 0)

    def test_scanner_borrow_cannot_skip_queue_head(self):
        first = self.reserve("S-101", "Queue Head")
        self.reserve("S-102", "Later Student")

        blocked = self.db.borrow_by_barcode(
            self.book["isbn"],
            borrower_name="Later Student",
            student_id="S-102",
        )
        self.assertFalse(blocked["ok"])
        self.assertIn("first student", blocked["error"])
        self.assertEqual(self.db.list_books()[0]["available"], 1)

        borrowed = self.db.borrow_by_barcode(
            self.book["isbn"],
            borrower_name="Queue Head",
            student_id="S-101",
        )
        self.assertTrue(borrowed["ok"])
        self.assertEqual(borrowed["book"]["available"], 0)
        self.assertNotIn(first["reservation"]["id"], [row["id"] for row in self.db.list_reservations()])

    def test_concurrent_scanner_borrows_cannot_overissue_stock(self):
        def borrow(student_number):
            return self.db.borrow_by_barcode(
                self.book["isbn"],
                borrower_name=f"Student {student_number}",
                student_id=f"S-{student_number}",
            )

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(borrow, (401, 402)))

        self.assertEqual(sum(1 for result in results if result["ok"]), 1)
        self.assertEqual(self.db.list_books()[0]["available"], 0)
        with self.db._lock:
            loan_count = self.db._conn.execute("SELECT COUNT(*) FROM loans").fetchone()[0]
        self.assertEqual(loan_count, 1)

    def test_unreturned_overdue_fine_is_blocked_then_paid_in_history(self):
        borrowed = self.db.borrow_by_barcode(
            self.book["isbn"],
            borrower_name="Student Fines",
            student_id="S-201",
        )
        self.assertTrue(borrowed["ok"])
        with self.db._lock:
            self.db._conn.execute(
                "UPDATE loans SET due_date = 'Jan 01, 2020' WHERE id = ?",
                (borrowed["loan"]["id"],),
            )
            self.db._conn.commit()

        blocked_payment = self.db.pay_member_fines("ACLC-LIB-S-201")
        self.assertFalse(blocked_payment["ok"])
        self.assertIn("Return overdue books", blocked_payment["error"])

        returned = self.db.return_by_barcode(self.book["isbn"])
        self.assertTrue(returned["ok"])
        unpaid_history = self.db.get_member_loan_history("ACLC-LIB-S-201")
        self.assertEqual(unpaid_history["loans"][0]["status"], "Returned")
        self.assertEqual(unpaid_history["fine_logs"][0]["paid"], 0)

        reservation = self.reserve("S-201", "Student Fines")
        self.assertFalse(self.db.list_reservations()[0]["can_approve"])
        blocked_approval = self.db.approve_reservation(reservation["reservation"]["id"], "S-201")
        self.assertFalse(blocked_approval["ok"])
        self.assertTrue(blocked_approval["blocked"])

        payment = self.db.pay_member_fines("ACLC-LIB-S-201")
        self.assertTrue(payment["ok"])
        paid_history = self.db.get_member_loan_history("ACLC-LIB-S-201")
        self.assertEqual(paid_history["loans"][0]["status"], "Returned")
        self.assertEqual(paid_history["fine_logs"][0]["paid"], 1)
        self.assertIsNotNone(paid_history["fine_logs"][0]["paid_at"])
        self.assertTrue(self.db.list_reservations()[0]["can_approve"])


if __name__ == "__main__":
    unittest.main()
