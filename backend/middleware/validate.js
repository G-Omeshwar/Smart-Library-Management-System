const AppError = require('../utils/AppError');
const { isValidDate, localTodayIso } = require('../utils/dateUtils');

function cleanId(value, label) {
  const id = String(value ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9-]{1,15}$/.test(id)) {
    throw AppError.validation(`${label}: use 1–15 letters, numbers or hyphens.`);
  }
  return id;
}

function cleanStudentName(value) {
  const name = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (!/^\p{L}[\p{L}\p{M} .'-]{0,59}$/u.test(name)) {
    throw AppError.validation('Enter a valid student name.');
  }
  return name;
}

function cleanTitle(value) {
  const title = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (!title || title.length > 100) {
    throw AppError.validation('Enter the book title.');
  }
  return title;
}

function cleanCopies(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 999) {
    throw AppError.validation('Copies must be a whole number from 1 to 999.');
  }
  return n;
}

function validateDateInput(value, label = 'Date', allowEmptyDefaultToday = false) {
  if ((value === undefined || value === null || value === '') && allowEmptyDefaultToday) {
    return localTodayIso();
  }
  if (!isValidDate(String(value ?? ''))) {
    throw AppError.validation(`Enter a valid ${label.toLowerCase()} (YYYY-MM-DD).`);
  }
  return String(value);
}

function validateCreateBook(req, res, next) {
  try {
    const bookId = cleanId(req.body.bookId, 'Book ID');
    const title = cleanTitle(req.body.title);
    const copiesRaw = req.body.totalCopies !== undefined ? req.body.totalCopies : req.body.copies;
    const totalCopies = cleanCopies(copiesRaw);

    req.validated = { bookId, title, totalCopies };
    next();
  } catch (err) {
    next(err);
  }
}

function validateUpdateBook(req, res, next) {
  try {
    const updates = {};
    if (req.body.title !== undefined) {
      updates.title = cleanTitle(req.body.title);
    }
    const copiesRaw = req.body.totalCopies !== undefined ? req.body.totalCopies : req.body.copies;
    if (copiesRaw !== undefined) {
      updates.totalCopies = cleanCopies(copiesRaw);
    }
    if (Object.keys(updates).length === 0) {
      throw AppError.validation('Provide title or copies to update.');
    }
    if (req.body.workingDate !== undefined && !isValidDate(String(req.body.workingDate))) {
      throw AppError.validation('Enter a valid working date (YYYY-MM-DD).');
    }
    req.validated = {
      ...updates,
      workingDate: req.body.workingDate || localTodayIso(),
    };
    next();
  } catch (err) {
    next(err);
  }
}

function validateIssuePayload(req, res, next) {
  try {
    const studentId = cleanId(req.body.studentId, 'Student ID');
    const nameRaw = req.body.studentName !== undefined ? req.body.studentName : req.body.name;
    const studentName = cleanStudentName(nameRaw);
    const bookId = cleanId(req.body.bookId, 'Book ID');
    const dateRaw = req.body.issueDate !== undefined ? req.body.issueDate : req.body.date;
    const issueDate = validateDateInput(dateRaw, 'Issue date', true);

    let workingDate = null;
    if (req.body.workingDate !== undefined && req.body.workingDate !== '') {
      workingDate = validateDateInput(req.body.workingDate, 'Working date', false);
      if (issueDate > workingDate) {
        throw AppError.validation('The date cannot be after today’s date.');
      }
    }

    req.validated = { studentId, studentName, bookId, issueDate, workingDate };
    next();
  } catch (err) {
    next(err);
  }
}

function validateReturnPayload(req, res, next) {
  try {
    const dateRaw = req.body.returnDate !== undefined ? req.body.returnDate : req.body.date;
    const returnDate = validateDateInput(dateRaw, 'Return date', true);

    let workingDate = null;
    if (req.body.workingDate !== undefined && req.body.workingDate !== '') {
      workingDate = validateDateInput(req.body.workingDate, 'Working date', false);
      if (returnDate > workingDate) {
        throw AppError.validation('The return date cannot be after today’s date.');
      }
    }

    req.validated = { returnDate, workingDate };
    next();
  } catch (err) {
    next(err);
  }
}

function validateReservationPayload(req, res, next) {
  try {
    const studentId = cleanId(req.body.studentId, 'Student ID');
    const nameRaw = req.body.studentName !== undefined ? req.body.studentName : req.body.name;
    const studentName = cleanStudentName(nameRaw);
    const bookId = cleanId(req.body.bookId, 'Book ID');
    const dateRaw = req.body.reservedDate !== undefined ? req.body.reservedDate : req.body.date;
    const reservedDate = validateDateInput(dateRaw, 'Reservation date', true);

    req.validated = { studentId, studentName, bookId, reservedDate };
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = {
  cleanId,
  cleanStudentName,
  cleanTitle,
  cleanCopies,
  validateDateInput,
  validateCreateBook,
  validateUpdateBook,
  validateIssuePayload,
  validateReturnPayload,
  validateReservationPayload,
};
