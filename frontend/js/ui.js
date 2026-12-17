'use strict';

const esc = value =>
  String(value ?? '').replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);

const badge = (text, color) => `<span class="badge text-bg-${color}">${esc(text)}</span>`;
const money = rupees => badge(`₹${rupees}`, rupees > 0 ? 'danger' : 'success');

const button = (action, id, text, style = 'outline-primary') =>
  `<button type="button" class="btn btn-sm btn-${style}" data-action="${esc(action)}" data-id="${esc(id)}">${esc(text)}</button>`;

const table = (heads, rows, emptyText) =>
  rows.length
    ? `<div class="table-responsive"><table class="table"><thead><tr>${heads.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
    : `<p class="text-secondary">${esc(emptyText)}</p>`;

const who = item =>
  `${esc(item.studentName || state.students[item.studentId] || item.studentId)} <small class="text-secondary">(${esc(item.studentId)})</small>`;

const what = item =>
  `${esc(item.bookId)} <small class="text-secondary">${esc(item.bookTitle || '')}</small>`;

function issueStatusBadge(issue) {
  if (issue.status === 'RETURNED') {
    return badge('Returned', 'secondary');
  }
  const late = lateDaysFor(issue);
  if (late > 0) {
    return badge(`Overdue ${late} ${late === 1 ? 'day' : 'days'}`, 'danger');
  }
  if (issue.autoIssued) {
    return badge('Auto-issued', 'info');
  }
  return badge('Issued', 'primary');
}

const bookRows = (books, manage = false) =>
  table(
    ['ID', 'Title', 'Total', 'Available', ...(manage ? ['Actions'] : [])],
    books.map(b => [
      esc(b.bookId),
      esc(b.title),
      b.totalCopies,
      b.availableCopies > 0 ? b.availableCopies : badge('0', 'warning'),
      ...(manage
        ? [button('edit', b.bookId, 'Edit') + ' ' + button('delete', b.bookId, 'Delete', 'outline-danger')]
        : []),
    ]),
    'No books yet. Add one in Book Inventory.'
  );

const activeOrAllLoanRows = issues =>
  table(
    ['Student', 'Book', 'Issued', 'Due', 'Status', 'Fine', 'Action'],
    issues.map(issue => [
      who(issue),
      what(issue),
      show(issue.issueDate),
      show(issue.dueDate),
      issueStatusBadge(issue),
      money(fineRupeesFor(issue)),
      issue.status === 'RETURNED' ? '–' : button('return', issue._id, 'Return'),
    ]),
    'No records.'
  );

const queueRows = queue =>
  table(
    ['Position', 'Student', 'Book', 'Reserved on', 'Action'],
    queue.map(q => [
      queue.filter(x => x.bookId === q.bookId).indexOf(q) + 1,
      who(q),
      what(q),
      show(q.reservedDate),
      button('cancel', q._id, 'Cancel', 'outline-danger'),
    ]),
    'Nobody is waiting.'
  );

function renderStats(report) {
  const active = activeIssues();
  const overdue = active.filter(i => i.dueDate < state.today);
  const statsData = report
    ? [
        [report.totalBookTitles, 'Book titles'],
        [report.currentlyIssued, 'Currently issued'],
        [report.overdueCount, 'Overdue'],
        [`₹${report.fineCollectedRupees}`, 'Fine collected'],
        [`₹${report.pendingFineRupees}`, 'Fine pending'],
      ]
    : [
        [state.books.length, 'Book titles'],
        [active.length, 'Currently issued'],
        [overdue.length, 'Overdue'],
        ['₹0', 'Fine collected'],
        ['₹0', 'Fine pending'],
      ];

  const html = statsData
    .map(([val, label]) => `<div class="col-6 col-md-4 col-lg"><div class="stat"><b>${esc(val)}</b>${esc(label)}</div></div>`)
    .join('');

  $('#stats').innerHTML = html;
  $('#reportStats').innerHTML = html;
}

function render() {
  const active = activeIssues();
  const returned = returnedIssues();
  const overdue = active.filter(i => i.dueDate < state.today);
  const waiting = waitingReservations();
  const autoIssued = autoIssuedRecords();

  renderStats(state.report);

  $('#blocked').textContent = state.blockedBanner ? `✖ ${state.blockedBanner}` : '';
  $('#blocked').hidden = !state.blockedBanner;

  $('#greenBanner').textContent = state.successBanner ? `✔ ${state.successBanner}` : '';
  $('#greenBanner').hidden = !state.successBanner;

  const bookReportRows = (state.report?.bookIssueCounts || []).map(b => [
    esc(b.bookId),
    esc(b.title),
    b.totalCopies,
    b.availableCopies,
    badge(`${b.issueCount} ${b.issueCount === 1 ? 'time' : 'times'}`, 'primary'),
  ]);

  const studentFineRows = (state.report?.pendingFineByStudent || []).map(s => [
    esc(s.studentId),
    esc(s.studentName),
    `₹${paiseToRupees(s.returnedPendingPaise)}`,
    `₹${paiseToRupees(s.activeOverduePaise)}`,
    money(s.totalPendingRupees),
  ]);

  const auditRows = state.auditLogs.map(log => [
    new Date(log.timestamp).toLocaleString(),
    esc(log.collectionName),
    `<code class="small">${esc(log.recordId)}</code>`,
    esc(log.businessId || '–'),
    badge(log.action, log.action === 'DELETE' ? 'danger' : log.action === 'CREATE' ? 'success' : 'primary'),
  ]);

  const views = {
    books: bookRows(state.books, false),
    manage: bookRows(state.books, true),
    active: activeOrAllLoanRows(active),
    returns: table(
      ['Student', 'Book', 'Due', 'Returned', 'Late days', 'Fine', 'Payment'],
      returned.map(issue => {
        const fine = fineRupeesFor(issue);
        let paymentHtml = 'Not required';
        if (fine > 0) {
          if (issue.paymentStatus === 'PAID') {
            paymentHtml = badge('Paid', 'success');
          } else if (issue.paymentStatus === 'WAIVED') {
            paymentHtml = badge('Waived', 'secondary');
          } else {
            paymentHtml =
              badge('Pending', 'warning') +
              ' ' +
              button('pay', issue._id, 'Mark paid') +
              ' ' +
              button('waive', issue._id, 'Waive', 'outline-secondary');
          }
        }
        return [
          who(issue),
          what(issue),
          show(issue.dueDate),
          show(issue.returnDate),
          lateDaysFor(issue),
          money(fine),
          paymentHtml,
        ];
      }),
      'No returns yet.'
    ),
    overdue: table(
      ['Student', 'Book', 'Due date', 'Days late', 'Fine so far'],
      overdue.map(issue => [
        who(issue),
        what(issue),
        show(issue.dueDate),
        lateDaysFor(issue),
        money(fineRupeesFor(issue)),
      ]),
      'Nothing is overdue.'
    ),
    queue: queueRows(waiting),
    auto: activeOrAllLoanRows(autoIssued),
    bookReport: table(
      ['Book ID', 'Title', 'Total Copies', 'Available', 'Times Issued'],
      bookReportRows,
      'No book statistics available.'
    ),
    studentFineReport: table(
      ['Student ID', 'Student Name', 'Returned Unpaid', 'Active Overdue', 'Total Pending'],
      studentFineRows,
      'No pending fines.'
    ),
    auditLogs: table(
      ['Timestamp', 'Collection', 'Record ID', 'Business ID', 'Action'],
      auditRows,
      'No audit records found.'
    ),
  };

  document.querySelectorAll('[data-view]').forEach(el => {
    const key = el.dataset.view;
    if (views[key] !== undefined) {
      el.innerHTML = views[key];
    }
  });

  const select = $('#issueForm').bookId;
  const chosen = select.value;
  select.innerHTML =
    '<option value="">Select a book</option>' +
    state.books
      .map(
        b =>
          `<option value="${esc(b.bookId)}">${esc(b.bookId)} – ${esc(b.title)} (${b.availableCopies} available)</option>`
      )
      .join('');
  select.value = findBook(chosen) ? chosen : '';

  $('#today').value = state.today;
  renderSearch();
}

function renderSearch() {
  const form = $('#searchForm');
  const type = form.type.value;
  const q = form.q.value.trim().toUpperCase();
  if (!q) {
    $('#results').innerHTML = '';
    return;
  }

  const match = item => {
    if (type === 'title') return (item.bookTitle || '').toUpperCase().includes(q);
    if (type === 'name') return (item.studentName || state.students[item.studentId] || '').toUpperCase().includes(q);
    return String(item[type] || '').toUpperCase().includes(q);
  };

  const books = ['bookId', 'title'].includes(type)
    ? state.books.filter(b => (type === 'title' ? b.title : b.bookId).toUpperCase().includes(q))
    : [];
  const loans = state.issues.filter(match);
  const queue = waitingReservations().filter(match);

  $('#results').innerHTML =
    books.length || loans.length || queue.length
      ? (books.length ? bookRows(books) : '') +
        '<h2>Issues and returns</h2>' +
        activeOrAllLoanRows(loans) +
        '<h2>Reservations</h2>' +
        queueRows(queue)
      : `<div class="alert alert-warning">No records found for ${esc(q)}.</div>`;
}

function notify(message, type = 'success') {
  if (!message) {
    $('#alert').innerHTML = '';
    return;
  }
  $('#alert').innerHTML = `<div class="alert alert-${type} alert-dismissible">${esc(message)}<button type="button" class="btn-close" data-bs-dismiss="alert" aria-label="Close"></button></div>`;
}

function setLoading(isLoading) {
  state.loading = isLoading;
  $('#loadingIndicator').classList.toggle('d-none', !isLoading);
  $('#loadingIndicator').classList.toggle('d-flex', isLoading);
}
