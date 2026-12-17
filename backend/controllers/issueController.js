const Issue = require('../models/Issue');
const AppError = require('../utils/AppError');
const { sendSuccess } = require('../utils/response');
const { isValidDate, localTodayIso } = require('../utils/dateUtils');
const { calculateFine } = require('../services/fineService');
const issueService = require('../services/issueService');

async function listIssues(req, res, next) {
  try {
    const asOfDate = req.query.date ? String(req.query.date) : localTodayIso();
    if (!isValidDate(asOfDate)) {
      throw AppError.validation('Enter a valid date query parameter (YYYY-MM-DD).');
    }

    const filter = { isDeleted: false };
    if (req.query.status) {
      filter.status = String(req.query.status).toUpperCase();
    }
    if (req.query.autoIssued !== undefined) {
      filter.autoIssued = req.query.autoIssued === 'true';
    }
    if (req.query.studentId) {
      filter.studentId = String(req.query.studentId).trim().toUpperCase();
    }
    if (req.query.bookId) {
      filter.bookId = String(req.query.bookId).trim().toUpperCase();
    }

    const issues = await Issue.find(filter).sort({ issueDate: 1, createdAt: 1 }).lean();

    const enriched = issues.map(item => {
      if (item.status === 'RETURNED') {
        return {
          ...item,
          currentLateDays: item.lateDays,
          currentFinePaise: item.finePaise,
        };
      }
      const { lateDays, finePaise } = calculateFine(item.dueDate, asOfDate);
      return {
        ...item,
        currentLateDays: lateDays,
        currentFinePaise: finePaise,
      };
    });

    return sendSuccess(res, enriched);
  } catch (err) {
    return next(err);
  }
}

async function getOverdueIssues(req, res, next) {
  try {
    const asOfDate = req.query.date ? String(req.query.date) : localTodayIso();
    if (!isValidDate(asOfDate)) {
      throw AppError.validation('Enter a valid date query parameter (YYYY-MM-DD).');
    }

    const overdue = await Issue.find({
      status: 'ISSUED',
      dueDate: { $lt: asOfDate },
      isDeleted: false,
    })
      .sort({ dueDate: 1, issueDate: 1 })
      .lean();

    const enriched = overdue.map(item => {
      const { lateDays, finePaise, fineRupees } = calculateFine(item.dueDate, asOfDate);
      return {
        ...item,
        lateDays,
        finePaise,
        fineRupees,
      };
    });

    return sendSuccess(res, enriched);
  } catch (err) {
    return next(err);
  }
}

async function createIssue(req, res, next) {
  try {
    const result = await issueService.issueBook(req.validated);
    return sendSuccess(res, result, 201);
  } catch (err) {
    return next(err);
  }
}

async function returnIssue(req, res, next) {
  try {
    const result = await issueService.returnBook({
      issueId: req.params.id,
      returnDate: req.validated.returnDate,
    });
    return sendSuccess(res, result);
  } catch (err) {
    return next(err);
  }
}

async function payIssueFine(req, res, next) {
  try {
    const action = req.body && req.body.action ? String(req.body.action) : 'pay';
    const paidDate = req.body && (req.body.paidDate || req.body.date);
    if (paidDate && !isValidDate(String(paidDate))) {
      throw AppError.validation('Enter a valid payment date (YYYY-MM-DD).');
    }

    const updated = await issueService.payFine({
      issueId: req.params.id,
      action,
      paidDate: paidDate || null,
    });
    return sendSuccess(res, updated);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listIssues,
  getOverdueIssues,
  createIssue,
  returnIssue,
  payIssueFine,
};
