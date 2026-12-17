# Design Decisions, Ambiguities & Presentation Outline

## 1. Phase 1 vs Phase 2 Improvements

| Area | Phase 1 | Phase 2 |
|---|---|---|
| Storage | Browser `localStorage` (`smartLibrary.v1`) | MongoDB + Mongoose (`books`, `students`, `issues`, `reservations`, `auditlogs`, `idempotencykeys`) |
| Backend | None (static files only) | Express.js REST API (`/api/v1`) serving both API and frontend |
| Fine Calculation | All calendar days, computed on the fly in rupees | ₹2/day excluding Sundays, stored in integer **paise** (`200` paise/day) |
| Unpaid Fine Blocking | Not enforced | Blocked with `409 FINE_PENDING` for unpaid fines |
| Auto-Allocation Date | Used `state.today` | Uses actual `returnDate` as auto-issue date (`dueDate = returnDate + 7`) |
| Concurrency & Idempotency | Single-browser JS only | Atomic `findOneAndUpdate` + MongoDB transactions + `Idempotency-Key` |
| Audit & Soft Delete | Hard array removal, no audit trail | `isDeleted: true` with partial unique indexes + `auditlogs` collection |
| Demonstration Dates | Blocked dates earlier than `localToday()` | Supports any valid `YYYY-MM-DD` historical demo date |
| Analytics & Testing | Manual JS assertions (`node:vm`) | MongoDB aggregation pipelines + Jest & Supertest automated suites |

## 2. Explicit Assumptions & Ambiguities Resolved

1. **Phase 2 PDF Availability**:
   - Only the Phase 1 source archive (`smart-library-management-improved_(2).zip`) was provided in the workspace upload; no separate PDF attachment was present. All Phase 2 rules, schemas, endpoints, test scenarios, and hard rules were implemented directly from the detailed Phase 2 specification in the task prompt and verified against Phase 1 code.
2. **Do Currently Overdue Active Loans Block New Borrowing?**:
   - **Decision: Yes.** Under the Phase 2 specification, *"Pending fine must include overdue active issues and returned books with unpaid fines"*, *"Students with unpaid fines must be blocked from borrowing"*, and *"Skip students with unpaid fines"* in auto-allocation.
   - Accordingly, `fineService.getStudentPendingFineDetails(studentId, asOfDate)` checks both returned `PENDING` fines and currently overdue active issues (`dueDate < asOfDate` with Sunday-excluded `finePaise > 0`). If a student has an unpaid returned fine, borrowing is refused with `409 FINE_PENDING` (`"Pay ₹X first"`). If they have an overdue active loan accruing a fine, borrowing is refused with `409 FINE_PENDING` (`"Return overdue book(s) and pay ₹X fine first"`), and auto-allocation skips them.
   - All 10 steps of the mandatory Phase 2 scenario pass cleanly under this rule.
3. **Retention of Phase 1 Fine Waiver (`Waive`)**:
   - Phase 1 included a `Waive` button (`payment = 'Waived'`) alongside `Mark paid`.
   - In Phase 2, `PATCH /api/v1/issues/:id/pay-fine` defaults to `PAID` (`{ action: 'pay' }`) and also accepts `{ action: 'waive' }` to set `paymentStatus = 'WAIVED'`.
   - Aggregation reports strictly ensure `fineCollected` counts **only** `paymentStatus === 'PAID'` and `pendingFine` counts **only** `paymentStatus === 'PENDING'` + active overdue fines, so waived fines never inflate collected revenue or remain pending.

## 3. Eight-Slide Presentation Content

1. **Slide 1 — Title and Team**:
   - *Smart Library Management System (Phase 2)* — Full-Stack Migration from LocalStorage Prototype to ACID-Compliant Node.js/Express/MongoDB System.
   - Team member names & roles (fill in actual team contributors).
2. **Slide 2 — Problem Statement & Real-World Use**:
   - Phase 1 browser-only `localStorage` cannot support concurrent librarians, multi-device access, audit trails, or race-condition-free inventory.
   - Real-world campus libraries require strict copy accounting, Sunday-excluded fine policies, FIFO waitlists, and historical auditability.
3. **Slide 3 — Technologies and Concepts**:
   - Frontend: HTML5, CSS3, Bootstrap 5, Vanilla ES6+, Fetch API.
   - Backend: Node.js, Express.js, MongoDB, Mongoose, Aggregation Pipelines, Replica-Set Transactions, Idempotency Keys, Partial Unique Indexes.
   - Testing: Jest, Supertest, `mongodb-memory-server` replica set, Postman.
4. **Slide 4 — Workflow and Architecture**:
   - Layered MVC + Service architecture (`Routes -> Validation -> Controllers -> Services -> Mongoose/MongoDB`).
   - Show System Architecture, Book Issue, and Auto-Allocation Mermaid diagrams from `docs/architecture.md`.
5. **Slide 5 — Important Logic and Database Design**:
   - 6 MongoDB collections with ER diagram (`docs/schema.md`).
   - Sunday-excluded fine engine in integer paise (`200` paise/day).
   - Concurrency protection (`availableCopies >= 1` atomic guard + replica-set transaction + `Idempotency-Key`).
   - Soft delete (`isDeleted: true`) paired with partial unique indexes.
6. **Slide 6 — UI and API Screenshots**:
   - Capture live screenshots from `http://localhost:5000` (Dashboard on 15-Dec-2026, red/green banners, Reports & Audit tab) and Postman / `npm run indexes` `explain("executionStats")` output.
7. **Slide 7 — Live Demonstration with Sample Inputs**:
   - Walk through the 10-step Dec 2026 scenario (`B101`, `B102`, `B103`; Rahul, Priya, Arjun, Sneha) showing:
     - 08-Dec auto-issue to Sneha
     - 12-Dec ₹8 fine return
     - 13-Dec red refusal banner & 14-Dec green fine-paid banner
     - 15-Dec Dashboard (`3` titles, `3` issued, `1` overdue, `₹8` collected, `₹8` pending).
8. **Slide 8 — Challenges, Solutions, and Future Work**:
   - *Challenges*: Race conditions on last copy, duplicate retries on POST, soft-delete vs unique `bookId` conflicts, Sunday fine exclusion across historical demo dates.
   - *Solutions*: Atomic conditional updates + transactions, `idempotencykeys` unique lock, partial unique indexes (`isDeleted: false`), UTC `YYYY-MM-DD` date arithmetic.
   - *Future Work*: Role-based librarian authentication, email/SMS overdue reminders, barcode/ISBN scanner integration.
