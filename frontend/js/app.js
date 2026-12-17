'use strict';

const TABS = {
  dashboard: 'Dashboard',
  inventory: 'Book Inventory',
  issue: 'Issue Book',
  return: 'Return Book',
  history: 'Returns',
  late: 'Overdue List',
  search: 'Search',
  reservations: 'Reservations',
  reports: 'Reports & Audit',
};

let returningIssueId = null;
const returnModal = () => bootstrap.Modal.getOrCreateInstance($('#returnModal'));
const importModal = () => bootstrap.Modal.getOrCreateInstance($('#importModal'));

function openTab(id) {
  document.querySelectorAll('section').forEach(s => s.classList.toggle('active', s.id === id));
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === id));
  $('#alert').innerHTML = '';
}

async function refreshAll() {
  setLoading(true);
  try {
    const [books, issues, reservations, students, report, auditLogs] = await Promise.all([
      api.getBooks(),
      api.getIssues(state.today),
      api.getReservations(),
      api.getStudents(),
      api.getLibraryReport(state.today),
      api.getAuditLogs($('#auditForm')?.recordId?.value?.trim() || ''),
    ]);

    state.books = books;
    state.issues = issues;
    state.reservations = reservations;
    state.students = Object.fromEntries(students.map(s => [s.studentId, s.name]));
    state.report = report;
    state.auditLogs = auditLogs;
    render();
  } finally {
    setLoading(false);
  }
}

async function runAction(fn, onSuccess) {
  setLoading(true);
  try {
    const message = await fn();
    await refreshAll();
    if (message) notify(message, 'success');
    onSuccess?.();
    return true;
  } catch (err) {
    notify(err.message || 'Operation failed.', 'danger');
    return false;
  } finally {
    setLoading(false);
  }
}

function resetBookForm() {
  const form = $('#bookForm');
  form.reset();
  form.bookId.readOnly = false;
  state.editingBookId = null;
  $('#saveBookBtn').textContent = 'Save book';
  $('#cancelEditBtn').classList.add('d-none');
  $('#bookFormHint').textContent = 'Add a new book or choose Edit below to update an existing book.';
}

function previewReturn() {
  const issue = state.issues.find(i => i._id === returningIssueId);
  const date = $('#returnForm').date.value;
  try {
    const { days, fineRupees } = validateReturnPreview(issue, date);
    $('#finePreview').textContent = `Late days (excluding Sundays): ${days}. Fine: ₹${fineRupees}.`;
  } catch (err) {
    $('#finePreview').textContent = err.message;
  }
}

const actions = {
  async pay(id) {
    if (!confirm('Confirm actual fine payment received?')) return;
    const issue = state.issues.find(i => i._id === id);
    await runAction(async () => {
      const updated = await api.payFine(id, { action: 'pay', paidDate: state.today });
      if (issue) {
        state.recentFinePaid[issue.studentId] = state.today;
      }
      state.blockedBanner = '';
      state.successBanner = `${shortDayMonth(state.today)}: Fine of ₹${paiseToRupees(updated.finePaise)} paid for ${updated.studentName}.`;
      return `Fine marked paid (₹${paiseToRupees(updated.finePaise)}).`;
    });
  },

  async waive(id) {
    if (!confirm('Confirm fine waiver?')) return;
    await runAction(async () => {
      await api.payFine(id, { action: 'waive', paidDate: state.today });
      return 'Fine marked waived.';
    });
  },

  edit(bookId) {
    const book = findBook(bookId);
    if (!book) return;
    const f = $('#bookForm');
    f.bookId.value = book.bookId;
    f.bookId.readOnly = true;
    f.title.value = book.title;
    f.copies.value = book.totalCopies;
    state.editingBookId = book.bookId;
    $('#saveBookBtn').textContent = 'Update book';
    $('#cancelEditBtn').classList.remove('d-none');
    $('#bookFormHint').textContent = `Editing ${book.bookId}. Click Cancel to switch back to adding a new book.`;
    f.title.focus();
  },

  async delete(bookId) {
    if (!confirm(`Soft-delete book ${bookId}?`)) return;
    await runAction(async () => {
      await api.deleteBook(bookId);
      if (state.editingBookId === bookId) resetBookForm();
      return `Soft-deleted ${bookId}.`;
    });
  },

  async cancel(reservationId) {
    await runAction(async () => {
      await api.cancelReservation(reservationId);
      return 'Reservation cancelled.';
    });
  },

  return(issueId) {
    returningIssueId = issueId;
    const issue = state.issues.find(i => i._id === issueId);
    if (!issue) return;
    const f = $('#returnForm');
    $('#returnInfo').textContent = `${issue.studentName}: ${issue.bookTitle}, due ${show(issue.dueDate)}`;
    f.date.value = state.today;
    previewReturn();
    returnModal().show();
  },
};

async function init() {
  $('#tabs').innerHTML = Object.entries(TABS)
    .map(([id, name]) => `<button type="button" class="nav-link" data-tab="${id}">${name}</button>`)
    .join('');

  const issueForm = $('#issueForm');
  const previewDue = () => {
    $('#duePreview').textContent = isDate(issueForm.date.value)
      ? `Due date: ${show(addDays(issueForm.date.value, LOAN_DAYS))}`
      : '';
  };
  const resetIssueForm = () => {
    issueForm.reset();
    issueForm.date.value = state.today;
    previewDue();
  };

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-tab],[data-action]');
    if (!el) return;
    if (el.dataset.tab) {
      openTab(el.dataset.tab);
    } else if (el.dataset.action && actions[el.dataset.action]) {
      actions[el.dataset.action](el.dataset.id);
    }
  });

  $('#today').addEventListener('change', async e => {
    const chosen = e.target.value;
    if (!isDate(chosen)) {
      notify('Enter a valid working date.', 'danger');
      e.target.value = state.today;
      return;
    }
    state.today = chosen;
    resetIssueForm();
    await runAction(async () => `Working date set to ${show(state.today)}.`);
  });

  $('#cancelEditBtn').addEventListener('click', resetBookForm);

  $('#bookForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target;
    const payload = {
      bookId: f.bookId.value,
      title: f.title.value,
      totalCopies: Number(f.copies.value),
      workingDate: state.today,
    };

    await runAction(async () => {
      if (state.editingBookId) {
        const res = await api.updateBook(state.editingBookId, payload);
        const autoNote = res.autoAllocated?.length
          ? ` Auto-allocated ${res.autoAllocated.length} reservation(s).`
          : '';
        return `Updated ${res.book.title}.${autoNote}`;
      }
      const created = await api.createBook(payload, generateIdempotencyKey());
      return `Added ${created.title}.`;
    }, resetBookForm);
  });

  issueForm.addEventListener('submit', async e => {
    e.preventDefault();
    const studentId = issueForm.studentId.value.trim().toUpperCase();
    const studentName = issueForm.name.value.trim();
    const bookId = issueForm.bookId.value.trim().toUpperCase();
    const issueDate = issueForm.date.value || state.today;

    setLoading(true);
    try {
      const result = await api.createIssue(
        { studentId, studentName, bookId, issueDate, workingDate: state.today },
        generateIdempotencyKey()
      );
      state.blockedBanner = '';

      if (state.recentFinePaid[studentId] === issueDate) {
        state.successBanner = `${shortDayMonth(issueDate)}: Fine paid. ${result.issue.bookId} issued to ${result.issue.studentName}.`;
        delete state.recentFinePaid[studentId];
      } else {
        state.successBanner = '';
      }

      await refreshAll();
      notify(
        `Issued ${result.issue.bookTitle} to ${result.issue.studentName}. Due ${show(result.issue.dueDate)}.`,
        'success'
      );
      resetIssueForm();
    } catch (err) {
      const whoName = state.students[studentId] || studentName || studentId || 'Student';
      if (err.code === 'FINE_PENDING') {
        const msg = err.message.startsWith('Pay ')
          ? `Pay the pending fine of ${err.message.replace('Pay ', '').replace(' first', '')} first.`
          : err.message;
        state.blockedBanner = `${shortDayMonth(issueDate)}: ${whoName} refused. ${msg}`;
      } else {
        state.blockedBanner = `${shortDayMonth(issueDate)}: ${whoName} refused. ${err.message}`;
      }
      state.successBanner = '';
      render();
      notify(err.message, 'danger');
    } finally {
      setLoading(false);
    }
  });

  $('#reserve').addEventListener('click', async () => {
    const payload = {
      studentId: issueForm.studentId.value,
      studentName: issueForm.name.value,
      bookId: issueForm.bookId.value,
      reservedDate: state.today,
    };
    await runAction(async () => {
      const res = await api.createReservation(payload, generateIdempotencyKey());
      return `${res.studentName} joined the waiting list for ${res.bookTitle}.`;
    }, resetIssueForm);
  });

  let autoName = '';
  issueForm.studentId.addEventListener('input', e => {
    const known = state.students[e.target.value.trim().toUpperCase()] || '';
    if (known || (autoName && issueForm.name.value === autoName)) {
      issueForm.name.value = known;
    }
    autoName = known;
  });

  issueForm.date.addEventListener('input', previewDue);
  $('#returnForm').addEventListener('input', previewReturn);

  $('#returnForm').addEventListener('submit', async e => {
    e.preventDefault();
    const returnDate = e.target.date.value;
    const ok = await runAction(async () => {
      const res = await api.returnIssue(returningIssueId, {
        returnDate,
        workingDate: state.today,
      });
      const fineNote = `Fine due: ₹${paiseToRupees(res.issue.finePaise)}.`;
      const autoNote = res.autoAllocated?.length
        ? ' ' +
          res.autoAllocated
            .map(a => `${a.bookTitle} was auto-issued to ${a.studentName}.`)
            .join(' ')
        : '';
      return `Returned ${res.issue.bookTitle}. ${fineNote}${autoNote}`;
    });
    if (ok) returnModal().hide();
    else previewReturn();
  });

  $('#export').addEventListener('click', exportReport);

  $('#searchForm').addEventListener('submit', e => {
    e.preventDefault();
    renderSearch();
    if (!e.target.q.value.trim()) {
      notify('Enter a search term.', 'warning');
    }
  });

  $('#refreshReportBtn').addEventListener('click', () => runAction(async () => 'Report refreshed.'));

  $('#auditForm').addEventListener('submit', async e => {
    e.preventDefault();
    const recordId = e.target.recordId.value.trim();
    await runAction(async () => {
      state.auditLogs = await api.getAuditLogs(recordId);
      return `Loaded ${state.auditLogs.length} audit log(s).`;
    });
  });

  $('#loadBrowserStorageBtn').addEventListener('click', () => {
    const legacy = readLegacyLocalStorage();
    if (!legacy) {
      notify('No Phase 1 LocalStorage data (smartLibrary.v1) found in this browser.', 'warning');
      return;
    }
    $('#importJson').value = JSON.stringify(legacy, null, 2);
  });

  $('#runImportBtn').addEventListener('click', async () => {
    let parsed;
    try {
      parsed = JSON.parse($('#importJson').value);
    } catch {
      notify('Enter valid JSON data to import.', 'danger');
      return;
    }
    const ok = await runAction(async () => {
      const summary = await api.importLegacyData(parsed, generateIdempotencyKey());
      return `Import complete: ${summary.booksCreated} book(s), ${summary.studentsCreated} student(s), ${summary.issuesCreated} issue(s), ${summary.reservationsCreated} reservation(s) created.`;
    });
    if (ok) importModal().hide();
  });

  $('#reloadDataBtn').addEventListener('click', () => runAction(async () => 'Data reloaded from MongoDB.'));

  openTab('dashboard');
  resetIssueForm();

  try {
    await refreshAll();
  } catch (err) {
    notify(`Could not connect to backend API: ${err.message}`, 'danger');
  }
}

init();
