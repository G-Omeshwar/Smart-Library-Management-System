# REST API Reference (`/api/v1`)

## Standard Response Formats

### Success (`200` / `201`)
```json
{
  "success": true,
  "data": {}
}
```

### Error (`400` / `404` / `409` / `500`)
```json
{
  "success": false,
  "error": {
    "code": "FINE_PENDING",
    "message": "Pay ₹8 first"
  }
}
```

### Error Codes
| Code | HTTP Status | Meaning |
|---|---|---|
| `VALIDATION_ERROR` | 400 | Invalid input, malformed date, invalid copy count, or book-in-use deletion restriction |
| `NOT_FOUND` | 404 | Book, issue, reservation, or route does not exist (or was soft-deleted) |
| `DUPLICATE` | 409 | Duplicate `bookId`, duplicate title, duplicate active issue, duplicate reservation, or idempotency conflict |
| `NO_COPY` | 409 | Book has 0 available copies or an eligible FIFO reservation has priority |
| `LIMIT_REACHED` | 409 | Student already holds 2 active books |
| `FINE_PENDING` | 409 | Student has unpaid returned fines or overdue active book fines |
| `INTERNAL_ERROR` | 500 | Unexpected server error |

## Endpoints

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/v1/books` | List active books (optional `?q=` search) |
| `GET` | `/api/v1/books/:id` | Get book by `_id` or `bookId` |
| `POST` | `/api/v1/books` | Create book (`Idempotency-Key` supported) |
| `PATCH` | `/api/v1/books/:id` | Update title or `totalCopies`; triggers auto-allocation if copies freed |
| `DELETE` | `/api/v1/books/:id` | Soft-delete book (`isDeleted: true`) if no issues/waiting reservations exist |
| `GET` | `/api/v1/issues` | Supporting frontend read endpoint (`?status=`, `?date=`) |
| `GET` | `/api/v1/issues/overdue?date=YYYY-MM-DD` | List overdue active issues with Sunday-excluded `lateDays` and `finePaise` |
| `POST` | `/api/v1/issues` | Issue book (`Idempotency-Key` supported) |
| `PATCH` | `/api/v1/issues/:id/return` | Return book, compute fine, and auto-allocate to FIFO reservation queue |
| `PATCH` | `/api/v1/issues/:id/pay-fine` | Mark pending fine as `PAID` (or `WAIVED` via `{ "action": "waive" }`) |
| `GET` | `/api/v1/reservations` | Supporting frontend read endpoint |
| `POST` | `/api/v1/reservations` | Join FIFO reservation queue (`Idempotency-Key` supported) |
| `DELETE` | `/api/v1/reservations/:id` | Soft-cancel waiting reservation |
| `GET` | `/api/v1/reports/library?date=YYYY-MM-DD` | MongoDB aggregation dashboard & student/book reports |
| `GET` | `/api/v1/auditlogs?recordId=` | Fetch audit trail entries by `_id` or business ID |
| `POST` | `/api/v1/import` | Idempotently migrate Phase 1 LocalStorage JSON to MongoDB |
| `GET` | `/api/v1/students` | Supporting frontend read endpoint for student name autofill |
