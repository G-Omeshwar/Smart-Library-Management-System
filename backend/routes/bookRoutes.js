const express = require('express');
const bookController = require('../controllers/bookController');
const { validateCreateBook, validateUpdateBook } = require('../middleware/validate');

const router = express.Router();

router.get('/', bookController.listBooks);
router.get('/:id', bookController.getBook);
router.post('/', validateCreateBook, bookController.createBook);
router.patch('/:id', validateUpdateBook, bookController.updateBook);
router.delete('/:id', bookController.deleteBook);

module.exports = router;
