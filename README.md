# Smart Library Management System (Phase 2)

A full-stack library circulation, fine management, and automatic FIFO reservation allocation system built with **Node.js, Express.js, MongoDB, Mongoose, Bootstrap 5, and Vanilla JavaScript**.

## Problem Statement

Phase 1 was a single-browser `localStorage` prototype suitable only for local demonstrations. It lacked multi-user persistence, concurrency protection against double-issuing the last book copy, idempotent API handling, audit logging, soft deletion, Sunday-excluded fine calculation in integer paise, and database aggregation reports. Phase 2 upgrades the project into a production-structured full-stack REST application backed by MongoDB.

## Phase 1 vs Phase 2 Improvements

- **Persistence**: Replaced browser `localStorage` with MongoDB & Mongoose across 6 collections (`books`, `students`, `issues`, `reservations`, `auditlogs`, `idempotencykeys`).
- **Concurrency & Transactions**: Atomic conditional updates (`availableCopies >= 1`) combined with MongoDB replica-set transactions prevent double-issuing and double-allocation.
- **Idempotency**: `POST` endpoints support the `Idempotency-Key` header backed by a unique index in `idempotencykeys`.
- **Fine Engine**: ₹2/day (`200` paise/day) excluding Sundays, stored in integer paise, blocking new borrowing when unpaid fines exist.
- **Auto-Allocation Engine**: Returning a book automatically issues it to the first eligible student in the FIFO reservation queue using the actual `returnDate`.
- **Audit Trail & Soft Delete**: Every business mutation is logged to `auditlogs` (without recursive self-auditing); deletions use `isDeleted: true` with partial unique indexes.
- **LocalStorage Migration**: `POST /api/v1/import` idempotently migrates Phase 1 `smartLibrary.v1` data into MongoDB.
- **Performance & Reports**: Compound index `{ status: 1, dueDate: 1 }` with `explain("executionStats")` benchmark script and MongoDB aggregation pipelines for dashboard analytics.

## Technology Stack

- **Frontend**: HTML5, CSS3, Bootstrap 5, Vanilla JavaScript ES6+, Fetch API
- **Backend**: Node.js, Express.js, MongoDB, Mongoose, dotenv, cors
- **Testing & Tooling**: Jest, Supertest, `mongodb-memory-server`, Postman, Git

## Folder Structure

```
Smart-Library-Management/
├── frontend/
│   ├── index.html
│   ├── css/style.css
│   └── js/ (api.js, core.js, library.js, ui.js, app.js)
├── backend/
│   ├── config/db.js
│   ├── models/ (Book.js, Student.js, Issue.js, Reservation.js, AuditLog.js, IdempotencyKey.js)
│   ├── controllers/ (bookController.js, issueController.js, reservationController.js, reportController.js, auditController.js, importController.js)
│   ├── routes/ (bookRoutes.js, issueRoutes.js, reservationRoutes.js, reportRoutes.js, auditRoutes.js, importRoutes.js)
│   ├── services/ (allocationService.js, fineService.js, issueService.js, auditService.js, migrationService.js)
│   ├── middleware/ (errorHandler.js, idempotency.js, validate.js, requestLogger.js)
│   ├── utils/ (AppError.js, dateUtils.js, response.js)
│   ├── scripts/ (seed.js, indexAnalysis.js)
│   ├── tests/ (businessLogic.test.js, concurrency.test.js, idempotency.test.js, migration.test.js, phase2Scenario.test.js)
│   ├── app.js
│   └── server.js
├── postman/LibraryAPI.postman_collection.json
├── docs/ (design.md, api.md, schema.md, architecture.md)
├── .env.example
├── .gitignore
├── package.json
└── README.md
```

## Installation & Setup

1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Configure environment**:
   Copy `.env.example` to `.env` and set `MONGODB_URI` (see `docs/architecture.md` for MongoDB Atlas & local replica set instructions):
   ```bash
   cp .env.example .env
   ```
3. **Seed initial sample books (`B101`, `B102`, `B103`)**:
   ```bash
   npm run seed
   ```
4. **Run the application** (Express serves both `/api/v1` and `frontend/`):
   ```bash
   npm run dev
   # or
   npm start
   ```
   Open `http://localhost:5000` in your browser.

## NPM Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start Express server with `nodemon` |
| `npm start` | Start Express server |
| `npm run seed` | Reset database and seed initial books (`B101`, `B102`, `B103`) |
| `npm test` | Run all Jest & Supertest suites against isolated replica-set test DB |
| `npm run indexes` | Run `explain("executionStats")` before/after compound index analysis |

## API Endpoints (`/api/v1`)

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/v1/books` | List active books |
| `GET` | `/api/v1/books/:id` | Get book details |
| `POST` | `/api/v1/books` | Add book |
| `PATCH` | `/api/v1/books/:id` | Update book & auto-allocate if copies increased |
| `DELETE` | `/api/v1/books/:id` | Soft delete book |
| `POST` | `/api/v1/issues` | Issue book |
| `PATCH` | `/api/v1/issues/:id/return` | Return book & trigger FIFO auto-allocation |
| `PATCH` | `/api/v1/issues/:id/pay-fine` | Mark fine paid (or waive) |
| `POST` | `/api/v1/reservations` | Join waiting list |
| `GET` | `/api/v1/issues/overdue?date=` | Overdue active issues as of date |
| `GET` | `/api/v1/reports/library?date=` | Aggregation reports |
| `GET` | `/api/v1/auditlogs?recordId=` | Audit log lookup |
| `POST` | `/api/v1/import` | Idempotent Phase 1 LocalStorage import |

See [docs/api.md](docs/api.md), [docs/schema.md](docs/schema.md), [docs/architecture.md](docs/architecture.md), and [docs/design.md](docs/design.md) for full details.

## Business Rules Summary

- **7-day borrowing period**, max **2 active books** per student, no duplicate active book per student.
- **₹2/day fine** (`200` paise/day) starting the day after `dueDate`, **excluding Sundays**.
- Students with unpaid fines (returned unpaid or overdue active) are blocked from borrowing and skipped in FIFO auto-allocation.
- Business dates use `YYYY-MM-DD` strings independent of system clock so historical demonstration dates (e.g. `2026-12-01` to `2026-12-15`) work accurately.

## Team Contribution Structure

Fill in actual team members, modules owned, and commit IDs after team review:

| Member | Module(s) | Key Responsibilities |
|---|---|---|
| Member 1 | Backend Core & Models | Express setup, Mongoose schemas, partial unique indexes, error handling |
| Member 2 | Business Services | Issue, return, Sunday-excluded fine engine, FIFO auto-allocation |
| Member 3 | Hard Rules & Migration | Concurrency transactions, idempotency middleware, audit logs, `/import` |
| Member 4 | Frontend, Tests & Docs | Fetch API integration, Bootstrap UI, Jest/Supertest suites, Postman & docs |
