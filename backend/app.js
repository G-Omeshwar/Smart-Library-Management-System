const path = require('path');
const express = require('express');
const cors = require('cors');

const requestLogger = require('./middleware/requestLogger');
const idempotencyMiddleware = require('./middleware/idempotency');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

const bookRoutes = require('./routes/bookRoutes');
const issueRoutes = require('./routes/issueRoutes');
const reservationRoutes = require('./routes/reservationRoutes');
const reportRoutes = require('./routes/reportRoutes');
const auditRoutes = require('./routes/auditRoutes');
const importRoutes = require('./routes/importRoutes');
const Student = require('./models/Student');
const { sendSuccess } = require('./utils/response');

const app = express();

app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(requestLogger);

// Health check
app.get('/api/v1/health', (req, res) => {
  sendSuccess(res, { status: 'ok', service: 'smart-library-management', version: '2.0.0' });
});

// Supporting read endpoint for student name autofill in frontend
app.get('/api/v1/students', async (req, res, next) => {
  try {
    const students = await Student.find({ isDeleted: false }).sort({ studentId: 1 }).lean();
    return sendSuccess(res, students);
  } catch (err) {
    return next(err);
  }
});

// Idempotency protection on all POST /api/v1/* endpoints
app.use('/api/v1', idempotencyMiddleware);

app.use('/api/v1/books', bookRoutes);
app.use('/api/v1/issues', issueRoutes);
app.use('/api/v1/reservations', reservationRoutes);
app.use('/api/v1/reports', reportRoutes);
app.use('/api/v1/auditlogs', auditRoutes);
app.use('/api/v1/import', importRoutes);

// 404 for unmatched API endpoints
app.use('/api', notFoundHandler);

// Serve Phase 2 frontend static files from Express
const frontendDir = path.join(__dirname, '..', 'frontend');
app.use(express.static(frontendDir));
app.get('*', (req, res) => {
  res.sendFile(path.join(frontendDir, 'index.html'));
});

app.use(errorHandler);

module.exports = app;
