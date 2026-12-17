const express = require('express');
const reportController = require('../controllers/reportController');
const Student = require('../models/Student');
const { sendSuccess } = require('../utils/response');

const router = express.Router();

router.get('/library', reportController.getLibraryReport);

// Supporting read endpoint for frontend student-name lookup
router.get('/students', async (req, res, next) => {
  try {
    const students = await Student.find({ isDeleted: false }).sort({ studentId: 1 }).lean();
    return sendSuccess(res, students);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
