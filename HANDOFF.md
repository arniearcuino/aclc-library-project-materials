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
- **Reserve Cart (`borrowedCart`):**
  - Starts empty `[]` (no hardcoded placeholders).
  - Topbar button is labeled **Reserve Cart**. Hovering shows `#cartPreviewList` with `×` remove buttons and **Lock & Reserve Books**.
  - Clicking **Place Hold**, canceling hold, or clicking `×` calls `syncHoldAcrossLists()` / `removeFromBorrowedCart()` to keep Dashboard, Catalog, and Pickup counts in sync.
- **Not Returned Yet (`activeLoans`):**
  - Populated when a book is scanned out via **Scan Book** (`#dashScanBtn`, `#catalogScanBtn`, or `/scan` → `POST /api/scan/borrow`).
  - Drives `Borrowed` KPI, `#sidebarLoanList` (with **Renew +7 days**), and `#activeLoansGrid` in **My Loans**.
- **2026 Charges & History (`renderOwedChartAndHistory()`):**
  - Dynamically computed from `activeLoans`, `simDaysOffset` (Settings simulation), and `aclc_admin_history_records` (`localStorage`). Zero hardcoded chart data.
- **Settings Simulation (`#settingsPanelView`):**
  - Accessible from Student Menu → **Settings**. Adjusts `simDaysOffset` (`+3 Days`, `+7 Days`, `Reset`) to test Due Soon and Overdue fines live.
