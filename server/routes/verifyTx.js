const express = require('express');
const router = express.Router();

const { protect } = require('../middleware/authMiddleware');
const { verifyTx } = require('../controllers/verifyTxController');

router.use(protect);
router.post('/', verifyTx);

module.exports = router;
