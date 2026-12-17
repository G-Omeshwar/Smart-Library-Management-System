const express = require('express');
const importController = require('../controllers/importController');

const router = express.Router();

router.post('/', importController.importData);

module.exports = router;
