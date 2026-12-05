# ACLC College of Ormoc — Library System AI Handoff Guide

> **READ THIS FIRST BEFORE MAKING ANY EDITS.**
> This file prevents future AI sessions from editing the wrong repository, restoring legacy pages, or breaking the student/admin/scanner architecture.

---

## 1. Git Repository Rules (CRITICAL)
- **Active Git Repo & Remote:**
  - Directory: `c:\Users\yuze2\Desktop\library management system\aclc-library-project-materials`
  - Branch: `main`
  - Remote: `https://github.com/arniearcuino/aclc-library-project-materials.git`
- **DO NOT** commit or push to `c:\Users\yuze2\Desktop\library management system\.git` (the parent folder). All live Render deployments (`https://aclc-library-project-materials.onrender.com`) build from `aclc-library-project-materials` on `main`.

---

## 2. Page Routing (`python/server.py`) — DO NOT REVERT
| URL Route | Served File | Purpose |
| :--- | :--- | :--- |
| `/`, `/dashboard` | `index.html` | **Student Portal** (Learning AMA Navy/Crimson/Gold UI). **Never** make admin the frontpage. |
| `/login` | `aclc_college_student_portal.html` | **Student Login / Signup** (locks Student ID on signup). |
| `/admin`, `/admin/` | `admin.html` | **Simplified Admin Desk** (Fine Payment, Scanner Borrow/Return, Loan & History CRUD, Catalog Books CRUD). **Do NOT** revert `/admin` back to `aclc_college_ormoc_city_library_management_system.html`. |
| `/scan`, `/scan/return` | `scanner.html` | **Mobile Barcode Scanner** (restyled to Learning AMA Navy/Crimson/Gold). |
| `/card` | `library_card.html` | Standalone card route (note: the primary Digital Library Card is rendered **inside the modal in `index.html`** with `card-bg.jpg` and `window.print()`). |

- **Auth Policy:** `_require_auth()` in `python/server.py` returns `True` so `/scan` and `/admin` work immediately after student login without a separate admin login gate. Do **not** re-enable the `#scannerAuthGate` in `scanner.html`.

## Supabase Database Setup
- Run `db/supabase_schema.sql` in the Supabase SQL Editor before starting the Python server.
- Set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` in the server `.env`.
- The service role key is server-only. `python/server.py` does not include it in `/env.js`; never copy it into `config/env.local.js` or browser assets.
- The Python API uses Supabase PostgREST and the `public.execute_sql` RPC; it no longer creates or reads a local SQLite database.

---

## 3. Design System & Assets
- **Palette:** Navy `#0B244C` (`--navy-primary`), Deep Navy `#071936`, Crimson `#CF1D24`, Gold `#F3C12E`, Background `#F4F6FA`.
- **Book Covers (`covers/book-1.jpg` – `covers/book-12.jpg`):**
  - Cropped from the 12-book grid and mapped via `ROOT_COVERS` in `index.html`.
  - Both Dashboard (`books`) and Catalog (`fullCatalogBooks`) share the same covers and stay synced via `syncHoldAcrossLists()`.
- **Digital Library Card (`#printableLibraryCard` in `index.html`):**
  - Uses `/card-bg.jpg` (`2582 × 1632`) with `aspect-ratio: 2582 / 1632` and `container-type: inline-size` (`cqw` units) so fields stay locked to the printed `NAME`, `STUDENT ID`, and `VALID THRU` labels at any screen size.
  - Modal width is `max-width: 574px; width: 90vw;` with diagonal glint animation (`@keyframes aclcCardGlint`).

---

## 4. Key State & Flows in `index.html`
- **Reservations and Reserve Cart:**
  - The Supabase `reservations` table, accessed through `python/db.py`, is authoritative for holds and waitlists. A reservation is not a loan and does not decrement available copies.
  - Dashboard and Catalog holds use `POST /api/reservations`; the current student's queue is loaded from `GET /api/reservations?studentId=...`. `GET /api/books` supplies live `copies` and `available` values.
  - `borrowedCart` remains local for unreserved cart items. On the next student-portal visit, legacy items marked **Locked & Reserved** or **Reserved** are imported idempotently for the signed-in student; unreserved items stay local.
  - The Pickup panel shows each active reservation's per-book queue position and whether stock is currently available or waitlisted. A return changes the stock display to Available but does not remove or reorder the queue.
- **Reservation Approval and Scanner Inventory:**
  - Admin queue actions use `GET /api/reservations` and `POST /api/reservations/approve`. The server requires the matching student ID, first position for that book, available stock, and clear borrowing status before it creates a loan and decrements stock atomically.
  - Scanner borrow (`POST /api/scan/borrow`) cannot bypass the first active reservation. Scanner return (`POST /api/scan/return`) marks the loan returned and restores one available copy; the student catalog refreshes from the same database.
- **Not Returned Yet (`activeLoans`):**
  - Loaded from `GET /api/members/loan-history?studentId=...` and updated when a book is scanned out via **Scan Book** (`#dashScanBtn`, `#catalogScanBtn`, or `/scan` → `POST /api/scan/borrow`).
  - Drives `Borrowed` KPI, `#sidebarLoanList` (with **Renew +7 days**), and `#activeLoansGrid` in **My Loans**.
- **2026 Charges & History (`renderOwedChartAndHistory()`):**
  - Dynamically computed from server-backed loan history and `fine_logs`, plus `activeLoans`, `simDaysOffset` (Settings simulation), and non-duplicate legacy `aclc_admin_history_records` (`localStorage`).
  - Fine logs expose `paid` and `paid_at`; fine settlement is allowed only after overdue books are returned. Paying a fine never changes a loan's return status.
- **Settings Simulation (`#settingsPanelView`):**
  - Accessible from Student Menu → **Settings**. Adjusts `simDaysOffset` (`+3 Days`, `+7 Days`, `Reset`) to test Due Soon and Overdue fines live.
