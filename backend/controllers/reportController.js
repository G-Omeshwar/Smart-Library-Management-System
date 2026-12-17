const Book = require('../models/Book');
const Issue = require('../models/Issue');
const AppError = require('../utils/AppError');
const { sendSuccess } = require('../utils/response');
const { isValidDate, localTodayIso } = require('../utils/dateUtils');
const { calculateFine } = require('../services/fineService');

async function getLibraryReport(req, res, next) {
  try {
    const reportDate = req.query.date ? String(req.query.date) : localTodayIso();
    if (!isValidDate(reportDate)) {
      throw AppError.validation('Enter a valid report date (YYYY-MM-DD).');
    }

    const [
      titleCountAgg,
      activeIssuedAgg,
      overdueActiveIssues,
      fineCollectedAgg,
      returnedPendingByStudentAgg,
      bookIssueCountsAgg,
      activeBooks,
    ] = await Promise.all([
      Book.aggregate([
        { $match: { isDeleted: false } },
        { $count: 'count' },
      ]),
      Issue.aggregate([
        { $match: { isDeleted: false, status: 'ISSUED' } },
        { $count: 'count' },
      ]),
      Issue.aggregate([
        {
          $match: {
            isDeleted: false,
            status: 'ISSUED',
            dueDate: { $lt: reportDate },
          },
        },
        {
          $project: {
            studentId: 1,
            studentName: 1,
            bookId: 1,
            bookTitle: 1,
            issueDate: 1,
            dueDate: 1,
          },
        },
      ]),
      Issue.aggregate([
        {
          $match: {
            isDeleted: false,
            status: 'RETURNED',
            paymentStatus: 'PAID',
          },
        },
        {
          $group: {
            _id: null,
            totalPaise: { $sum: '$finePaise' },
          },
        },
      ]),
      Issue.aggregate([
        {
          $match: {
            isDeleted: false,
            status: 'RETURNED',
            paymentStatus: 'PENDING',
            finePaise: { $gt: 0 },
          },
        },
        {
          $group: {
            _id: '$studentId',
            studentName: { $first: '$studentName' },
            returnedPendingPaise: { $sum: '$finePaise' },
          },
        },
      ]),
      Issue.aggregate([
        { $match: { isDeleted: false } },
        {
          $group: {
            _id: '$bookId',
            bookTitle: { $first: '$bookTitle' },
            issueCount: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      Book.find({ isDeleted: false }).sort({ bookId: 1 }).lean(),
    ]);

    const totalBookTitles = titleCountAgg[0]?.count || 0;
    const currentlyIssued = activeIssuedAgg[0]?.count || 0;
    const overdueCount = overdueActiveIssues.length;
    const fineCollectedPaise = fineCollectedAgg[0]?.totalPaise || 0;

    // Combine returned pending fines + active overdue fines (excluding Sundays in JS)
    const studentFineMap = new Map();
    let returnedPendingTotalPaise = 0;

    for (const row of returnedPendingByStudentAgg) {
      returnedPendingTotalPaise += row.returnedPendingPaise;
      studentFineMap.set(row._id, {
        studentId: row._id,
        studentName: row.studentName,
        returnedPendingPaise: row.returnedPendingPaise,
        activeOverduePaise: 0,
        totalPendingPaise: row.returnedPendingPaise,
        totalPendingRupees: row.returnedPendingPaise / 100,
      });
    }

    let activeOverdueTotalPaise = 0;
    for (const issue of overdueActiveIssues) {
      const { finePaise } = calculateFine(issue.dueDate, reportDate);
      if (finePaise <= 0) continue;
      activeOverdueTotalPaise += finePaise;

      const existing = studentFineMap.get(issue.studentId) || {
        studentId: issue.studentId,
        studentName: issue.studentName,
        returnedPendingPaise: 0,
        activeOverduePaise: 0,
        totalPendingPaise: 0,
        totalPendingRupees: 0,
      };

      existing.activeOverduePaise += finePaise;
      existing.totalPendingPaise += finePaise;
      existing.totalPendingRupees = existing.totalPendingPaise / 100;
      studentFineMap.set(issue.studentId, existing);
    }

    const pendingFinePaise = returnedPendingTotalPaise + activeOverdueTotalPaise;
    const pendingFineByStudent = Array.from(studentFineMap.values()).sort((a, b) =>
      a.studentId.localeCompare(b.studentId)
    );

    const issueCountMap = new Map(bookIssueCountsAgg.map(item => [item._id, item]));
    const bookIssueCounts = activeBooks.map(book => ({
      bookId: book.bookId,
      title: book.title,
      totalCopies: book.totalCopies,
      availableCopies: book.availableCopies,
      issueCount: issueCountMap.get(book.bookId)?.issueCount || 0,
    }));

    return sendSuccess(res, {
      reportDate,
      totalBookTitles,
      currentlyIssued,
      overdueCount,
      fineCollectedPaise,
      fineCollectedRupees: fineCollectedPaise / 100,
      pendingFinePaise,
      pendingFineRupees: pendingFinePaise / 100,
      bookIssueCounts,
      pendingFineByStudent,
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getLibraryReport,
};
