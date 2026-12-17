const express = require('express');
const reservationController = require('../controllers/reservationController');
const { validateReservationPayload } = require('../middleware/validate');

const router = express.Router();

router.get('/', reservationController.listReservations);
router.post('/', validateReservationPayload, reservationController.createReservation);
router.patch('/:id/cancel', reservationController.cancelReservation);
router.delete('/:id', reservationController.cancelReservation);

module.exports = router;
