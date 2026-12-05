const reportService = require('../services/report.service');
const { sendSuccess } = require('../utils/response');

/**
 * GET /api/reports/summary
 */
async function summary(req, res, next) {
  try {
    const data = await reportService.getSummaryReport(
      req.user,
      req.validatedQuery
    );
    return sendSuccess(res, 200, 'Summary report generated successfully', data);
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/reports/by-category
 */
async function byCategory(req, res, next) {
  try {
    const data = await reportService.getByCategoryReport(
      req.user,
      req.validatedQuery
    );
    return sendSuccess(
      res,
      200,
      'Category breakdown report generated successfully',
      data
    );
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/reports/monthly-trend
 */
async function monthlyTrend(req, res, next) {
  try {
    const data = await reportService.getMonthlyTrendReport(
      req.user,
      req.validatedQuery
    );
    return sendSuccess(
      res,
      200,
      'Monthly trend report generated successfully',
      data
    );
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  summary,
  byCategory,
  monthlyTrend,
};
