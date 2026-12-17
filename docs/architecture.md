# System Architecture & Workflows

## 1. System Architecture Diagram

```mermaid
flowchart TD
    U[Librarian Browser - HTML5 / Bootstrap 5 / Vanilla JS] -->|Fetch API JSON + Idempotency-Key| E[Express.js Server]
    E -->|Static Files| F[frontend/index.html, css, js]
    E --> M1[Request Logger & JSON Parser]
    M1 --> M2[Idempotency Middleware]
    M2 --> R[REST Routers /api/v1/*]
    R --> V[Validation Middleware]
    V --> C[Controllers]
    C --> S1[issueService]
    C --> S2[allocationService]
    C --> S3[fineService]
    C --> S4[auditService]
    C --> S5[migrationService]
    S1 & S2 & S3 & S4 & S5 --> DB[(MongoDB Replica Set / Mongoose)]
    E --> EH[Centralized Error Handler]
```

## 2. Book Issue Workflow

```mermaid
flowchart TD
    Start([POST /api/v1/issues]) --> Val[Validate studentId, name, bookId, issueDate]
    Val --> BookCheck{Active book exists?}
    BookCheck -- No --> Err404[404 NOT_FOUND]
    BookCheck -- Yes --> StuCheck{Student name matches ID?}
    StuCheck -- No --> Err400[400 VALIDATION_ERROR]
    StuCheck -- Yes --> FineCheck{Unpaid returned fine or overdue active fine > 0?}
    FineCheck -- Yes --> ErrFine[409 FINE_PENDING]
    FineCheck -- No --> DupCheck{Already holding same book?}
    DupCheck -- Yes --> ErrDup[409 DUPLICATE]
    DupCheck -- No --> LimCheck{Active books >= 2?}
    LimCheck -- Yes --> ErrLim[409 LIMIT_REACHED]
    LimCheck -- No --> CopyCheck{availableCopies >= 1 & no priority waiter?}
    CopyCheck -- No --> ErrCopy[409 NO_COPY]
    CopyCheck -- Yes --> Tx[Atomic $inc availableCopies: -1 in Transaction]
    Tx --> CreateIssue[Create Issue dueDate = issueDate + 7 days]
    CreateIssue --> Audit[Record AuditLog entries]
    Audit --> Res201([201 Created])
```

## 3. Automatic Book Allocation Workflow

```mermaid
flowchart TD
    Ret([PATCH /api/v1/issues/:id/return]) --> Calc[Calculate Sunday-excluded fine in paise]
    Calc --> MarkRet[Set status=RETURNED & paymentStatus]
    MarkRet --> IncCopy[Atomic $inc availableCopies: +1]
    IncCopy --> Loop{availableCopies > 0 & WAITING queue exists?}
    Loop -- No --> Done([Return Updated Issue + Book])
    Loop -- Yes --> Next[Pick oldest WAITING reservation FIFO]
    Next --> Elig{Active < 2, no duplicate, no pending fine as of returnDate?}
    Elig -- No --> Skip[Skip student, keep FIFO place]
    Skip --> Next
    Elig -- Yes --> Claim[Atomic claim Reservation status=ALLOCATED]
    Claim --> Dec[Atomic $inc availableCopies: -1]
    Dec --> AutoIssue[Create Issue with issueDate=returnDate, dueDate=returnDate+7, autoIssued=true]
    AutoIssue --> AuditAlloc[Record AuditLog for Book, Reservation, Issue]
    AuditAlloc --> Done
```

## 4. API Request–Response Sequence Diagram

```mermaid
sequenceDiagram
    actor Librarian
    participant UI as Frontend (api.js)
    participant Idem as Idempotency Middleware
    participant Ctrl as issueController
    participant Svc as issueService + allocationService
    participant DB as MongoDB Replica Set

    Librarian->>UI: Click Return Book (returnDate)
    UI->>Ctrl: PATCH /api/v1/issues/:id/return
    Ctrl->>Svc: returnBook({ issueId, returnDate })
    Svc->>DB: Start Transaction
    Svc->>DB: Calculate fine & update Issue -> RETURNED
    Svc->>DB: Increment Book.availableCopies (+1)
    Svc->>DB: Query FIFO WAITING reservations
    Svc->>DB: Claim first eligible reservation & decrement copy (-1)
    Svc->>DB: Create auto-issued Issue (issueDate = returnDate)
    Svc->>DB: Insert AuditLog records
    Svc->>DB: Commit Transaction
    Ctrl-->>UI: 200 OK { issue, autoAllocated, book }
    UI-->>Librarian: Refresh Dashboard, Availability & Notifications

    Librarian->>UI: Submit Issue Book (with Idempotency-Key)
    UI->>Idem: POST /api/v1/issues (Idempotency-Key: uuid)
    Idem->>DB: Insert IdempotencyKey (IN_PROGRESS)
    Idem->>Ctrl: Forward request
    Ctrl->>Svc: issueBook(...)
    Svc-->>Ctrl: Result or AppError (e.g. 409 FINE_PENDING)
    Idem->>DB: Save statusCode & responseBody (COMPLETED)
    Idem-->>UI: Return HTTP response
```

## 5. MongoDB Setup Instructions (Replica Set)

Multi-document ACID transactions require a MongoDB Replica Set.

### Option A: MongoDB Atlas (Recommended for Cloud/Quick Setup)
1. Create a free M0 cluster on MongoDB Atlas (replica set is enabled automatically).
2. Add your IP to Network Access and create a database user.
3. Set `MONGODB_URI` in `.env`:
   ```env
   MONGODB_URI=mongodb+srv://<username>:<password>@<cluster>.mongodb.net/smart_library?retryWrites=true&w=majority
   ```

### Option B: Local MongoDB Replica Set
1. Start `mongod` with `--replSet rs0`:
   ```bash
   mongod --replSet rs0 --dbpath C:\data\db --port 27017
   ```
2. Initialize the single-node replica set once in `mongosh`:
   ```javascript
   rs.initiate({ _id: "rs0", members: [{ _id: 0, host: "127.0.0.1:27017" }] })
   ```
3. Set `MONGODB_URI` in `.env`:
   ```env
   MONGODB_URI=mongodb://127.0.0.1:27017/smart_library?replicaSet=rs0
   ```
4. If connected to a standalone `mongod` without `--replSet`, the application automatically falls back to atomic conditional `findOneAndUpdate` operations (`availableCopies: { $gte: 1 }`) so double-allocation is still prevented.
