const express = require('express');
const reportController = require('../controllers/report.controller');
const { requireAuth } = require('../middleware/auth');
const { validateQuery } = require('../middleware/validate');
const {
  summaryReportQuerySchema,
  byCategoryReportQuerySchema,
  monthlyTrendReportQuerySchema,
} = require('../validators/report.validator');

const router = express.Router();

// Every Reports endpoint requires cookie-based JWT authentication
router.use(requireAuth);

router.get(
  '/summary',
  validateQuery(summaryReportQuerySchema),
  reportController.summary
);
router.get(
  '/by-category',
  validateQuery(byCategoryReportQuerySchema),
  reportController.byCategory
);
router.get(
  '/monthly-trend',
  validateQuery(monthlyTrendReportQuerySchema),
  reportController.monthlyTrend
);

module.exports = router;
