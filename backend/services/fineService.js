const Issue = require('../models/Issue');
const { countLateDaysExcludingSundays } = require('../utils/dateUtils');

const FINE_PER_DAY_PAISE = 200; // ₹2 per chargeable late day

function calculateFine(dueDate, endDate) {
  const lateDays = countLateDaysExcludingSundays(dueDate, endDate);
  const finePaise = lateDays * FINE_PER_DAY_PAISE;
  return {
    lateDays,
    finePaise,
    fineRupees: finePaise / 100,
  };
}

/**
 * Computes unpaid fines on returned books plus accruing fines on currently overdue active issues
 * as of `asOfDate`.
 */
async function getStudentPendingFineDetails(studentId, asOfDate, session = null) {
  const sid = String(studentId).trim().toUpperCase();

  const returnedUnpaidIssues = await Issue.find({
    studentId: sid,
    status: 'RETURNED',
    paymentStatus: 'PENDING',
    finePaise: { $gt: 0 },
    isDeleted: false,
  })
    .session(session)
    .lean();

  const returnedUnpaidPaise = returnedUnpaidIssues.reduce((sum, item) => sum + item.finePaise, 0);

  const overdueCandidateIssues = await Issue.find({
    studentId: sid,
    status: 'ISSUED',
    dueDate: { $lt: asOfDate },
    isDeleted: false,
  })
    .session(session)
    .lean();

  let activeOverduePaise = 0;
  const activeOverdueIssues = [];
  for (const issue of overdueCandidateIssues) {
    const { lateDays, finePaise } = calculateFine(issue.dueDate, asOfDate);
    if (finePaise > 0) {
      activeOverduePaise += finePaise;
      activeOverdueIssues.push({ ...issue, lateDays, finePaise });
    }
  }

  return {
    returnedUnpaidPaise,
    activeOverduePaise,
    totalPendingPaise: returnedUnpaidPaise + activeOverduePaise,
    returnedUnpaidIssues,
    activeOverdueIssues,
  };
}

module.exports = {
  FINE_PER_DAY_PAISE,
  calculateFine,
  getStudentPendingFineDetails,
};
