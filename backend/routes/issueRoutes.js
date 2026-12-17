const express = require('express');
const issueController = require('../controllers/issueController');
const { validateIssuePayload, validateReturnPayload } = require('../middleware/validate');

const router = express.Router();

router.get('/', issueController.listIssues);
router.get('/overdue', issueController.getOverdueIssues);
router.post('/', validateIssuePayload, issueController.createIssue);
router.patch('/:id/return', validateReturnPayload, issueController.returnIssue);
router.patch('/:id/pay-fine', issueController.payIssueFine);

module.exports = router;
