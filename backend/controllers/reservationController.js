const Reservation = require('../models/Reservation');
const { sendSuccess } = require('../utils/response');
const issueService = require('../services/issueService');

async function listReservations(req, res, next) {
  try {
    const filter = { isDeleted: false };
    if (req.query.status) {
      filter.status = String(req.query.status).toUpperCase();
    }
    if (req.query.bookId) {
      filter.bookId = String(req.query.bookId).trim().toUpperCase();
    }
    if (req.query.studentId) {
      filter.studentId = String(req.query.studentId).trim().toUpperCase();
    }

    const reservations = await Reservation.find(filter).sort({ createdAt: 1, _id: 1 }).lean();
    return sendSuccess(res, reservations);
  } catch (err) {
    return next(err);
  }
}

async function createReservation(req, res, next) {
  try {
    const reservation = await issueService.createReservation(req.validated);
    return sendSuccess(res, reservation, 201);
  } catch (err) {
    return next(err);
  }
}

async function cancelReservation(req, res, next) {
  try {
    const reservation = await issueService.cancelReservation(req.params.id);
    return sendSuccess(res, reservation);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listReservations,
  createReservation,
  cancelReservation,
};
