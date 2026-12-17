'use strict';

const findBook = bookId =>
  state.books.find(b => b.bookId === String(bookId || '').trim().toUpperCase());

const activeIssues = () => state.issues.filter(i => i.status === 'ISSUED');
const returnedIssues = () => state.issues.filter(i => i.status === 'RETURNED');
const waitingReservations = () => state.reservations.filter(r => r.status === 'WAITING');
const autoIssuedRecords = () => state.issues.filter(i => i.autoIssued);

const lateDaysFor = issue =>
  issue.status === 'RETURNED'
    ? Number(issue.lateDays || 0)
    : Number(issue.currentLateDays ?? countLateDaysExcludingSundays(issue.dueDate, state.today));

const fineRupeesFor = issue => {
  const paise =
    issue.status === 'RETURNED'
      ? Number(issue.finePaise || 0)
      : Number(
          issue.currentFinePaise ??
            countLateDaysExcludingSundays(issue.dueDate, state.today) * FINE_PER_DAY * 100
        );
  return paiseToRupees(paise);
};

function validateReturnPreview(issue, date) {
  if (!issue || issue.status === 'RETURNED') {
    throw new Error('This book is already returned.');
  }
  if (!isDate(date)) {
    throw new Error('Enter a valid return date.');
  }
  if (date < issue.issueDate) {
    throw new Error('The return date cannot be before the issue date.');
  }
  if (date > state.today) {
    throw new Error('The return date cannot be after the working date.');
  }
  const days = countLateDaysExcludingSundays(issue.dueDate, date);
  return { days, fineRupees: days * FINE_PER_DAY };
}

function exportReport() {
  const cell = value => {
    let v = String(value ?? '');
    if (/^[=+@\-\t\r]/.test(v)) v = `'${v}`;
    return `"${v.replace(/"/g, '""')}"`;
  };

  const rows = [
    ['Student ID', 'Student', 'Book ID', 'Book', 'Issue', 'Due', 'Return', 'Late Days', 'Fine (INR)', 'Payment'],
    ...state.issues.map(issue => {
      const fine = fineRupeesFor(issue);
      const payment =
        issue.paymentStatus && issue.paymentStatus !== 'NONE'
          ? issue.paymentStatus
          : fine > 0
          ? 'PENDING'
          : 'Not required';
      return [
        issue.studentId,
        issue.studentName,
        issue.bookId,
        issue.bookTitle,
        issue.issueDate,
        issue.dueDate,
        issue.returnDate || '',
        lateDaysFor(issue),
        fine,
        payment,
      ];
    }),
  ];

  const csv = rows.map(r => r.map(cell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'library-report.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
