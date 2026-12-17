# Database Schema & Indexing Design

## Entity-Relationship Diagram

```mermaid
erDiagram
    STUDENTS ||--o{ ISSUES : borrows
    BOOKS ||--o{ ISSUES : issued_as
    STUDENTS ||--o{ RESERVATIONS : requests
    BOOKS ||--o{ RESERVATIONS : queued_for
    RESERVATIONS }o--o| ISSUES : allocates

    BOOKS {
        ObjectId _id PK
        string bookId UK
        string title
        string titleNormalized UK
        int totalCopies
        int availableCopies
        boolean isDeleted
        date deletedAt
    }
    STUDENTS {
        ObjectId _id PK
        string studentId UK
        string name
        boolean isDeleted
        date deletedAt
    }
    ISSUES {
        ObjectId _id PK
        ObjectId book FK
        string bookId
        string bookTitle
        ObjectId student FK
        string studentId
        string studentName
        string issueDate
        string dueDate
        string returnDate
        string status
        boolean autoIssued
        int lateDays
        int finePaise
        string paymentStatus
        string paidDate
        boolean isDeleted
    }
    RESERVATIONS {
        ObjectId _id PK
        ObjectId book FK
        string bookId
        ObjectId student FK
        string studentId
        string reservedDate
        string status
        ObjectId allocatedIssue FK
        string allocatedDate
        boolean isDeleted
    }
    AUDITLOGS {
        ObjectId _id PK
        string collectionName
        string recordId
        string businessId
        string action
        mixed oldValue
        mixed newValue
        date timestamp
    }
    IDEMPOTENCYKEYS {
        ObjectId _id PK
        string key UK
        string method
        string path
        string requestHash
        string status
        int statusCode
        mixed responseBody
        date createdAt
    }
```

## Collections & Indexes

### 1. `books`
- `bookId`: String (`[A-Z0-9-]{1,15}`, uppercase)
- `title`: String (max 100 chars)
- `titleNormalized`: Lowercase trimmed title
- `totalCopies`: Integer (`1..999`)
- `availableCopies`: Integer (`0..totalCopies`)
- `isDeleted`, `deletedAt`: Soft-delete flags
- **Indexes**:
  - `{ bookId: 1 }` — `unique: true`, `partialFilterExpression: { isDeleted: false }`
  - `{ titleNormalized: 1 }` — `unique: true`, `partialFilterExpression: { isDeleted: false }`

### 2. `students`
- `studentId`: String (`[A-Z0-9-]{1,15}`, uppercase)
- `name`: String (max 60 chars)
- `isDeleted`, `deletedAt`: Soft-delete flags
- **Indexes**:
  - `{ studentId: 1 }` — `unique: true`, `partialFilterExpression: { isDeleted: false }`

### 3. `issues`
- References `Book` and `Student`; snapshots `bookTitle` and `studentName` for historical integrity.
- Business dates stored as `YYYY-MM-DD` strings (`issueDate`, `dueDate`, `returnDate`, `paidDate`).
- Fines stored in integer **paise** (`finePaise`, ₹2/day = `200` paise/day, Sundays excluded).
- `status`: `ISSUED` | `RETURNED`
- `paymentStatus`: `NONE` | `PENDING` | `PAID` | `WAIVED`
- **Indexes**:
  - `{ status: 1, dueDate: 1 }` — Compound query index for overdue & active issue lookups.
  - `{ studentId: 1, bookId: 1 }` — `unique: true`, `partialFilterExpression: { status: 'ISSUED', isDeleted: false }` (prevents duplicate active book borrowing).
  - `{ studentId: 1, status: 1, isDeleted: 1 }`
  - `{ bookId: 1, status: 1, isDeleted: 1 }`

### 4. `reservations`
- `status`: `WAITING` | `ALLOCATED` | `CANCELLED`
- FIFO order determined by `{ createdAt: 1, _id: 1 }`.
- **Indexes**:
  - `{ studentId: 1, bookId: 1 }` — `unique: true`, `partialFilterExpression: { status: 'WAITING', isDeleted: false }`
  - `{ bookId: 1, status: 1, createdAt: 1, _id: 1 }`

### 5. `auditlogs`
- Stores `collectionName`, `recordId`, `businessId`, `action` (`CREATE` | `UPDATE` | `DELETE`), `oldValue`, `newValue`, `timestamp`.
- Audit service skips `collectionName === 'auditlogs'` to prevent recursive auditing.
- **Indexes**: `{ recordId: 1, timestamp: -1 }`, `{ businessId: 1, timestamp: -1 }`, `{ collectionName: 1, timestamp: -1 }`.

### 6. `idempotencykeys`
- Stores `key`, `method`, `path`, `requestHash`, `status` (`IN_PROGRESS` | `COMPLETED`), `statusCode`, `responseBody`, `createdAt`.
- **Indexes**: `{ key: 1 }` — `unique: true`.
