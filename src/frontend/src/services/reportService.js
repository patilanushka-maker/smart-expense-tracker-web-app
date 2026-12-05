import { apiClient } from './apiClient.js';

const VALID_REPORT_TYPES = new Set(['EXPENSE', 'INCOME']);
const UNSIGNED_INT_REGEX = /^\d+$/;

function normalizeOptionalString(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function normalizeOptionalYear(value) {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value === 'number') {
    return Number.isInteger(value) ? String(value) : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') {
      return null;
    }
    return UNSIGNED_INT_REGEX.test(trimmed) ? String(Number.parseInt(trimmed, 10)) : null;
  }
  return null;
}

/**
 * Retrieves the overall financial summary report via GET /api/reports/summary.
 * Allowlists only { startDate, endDate, currency }, omits empty/undefined
 * values without inventing defaults, never sends userId, and forwards options
 * (including AbortSignal).
 */
export async function getSummaryReport(params = {}, options = {}) {
  const searchParams = new URLSearchParams();

  const startDate = normalizeOptionalString(params?.startDate);
  if (startDate !== null) {
    searchParams.set('startDate', startDate);
  }

  const endDate = normalizeOptionalString(params?.endDate);
  if (endDate !== null) {
    searchParams.set('endDate', endDate);
  }

  const currency = normalizeOptionalString(params?.currency);
  if (currency !== null) {
    searchParams.set('currency', currency);
  }

  const query = searchParams.toString();
  const endpoint = query ? `/reports/summary?${query}` : '/reports/summary';
  return apiClient.get(endpoint, options);
}

/**
 * Retrieves the category breakdown report via GET /api/reports/by-category.
 * Allowlists only { startDate, endDate, currency, type }, omits empty/undefined
 * values without inventing defaults, never sends userId, and forwards options
 * (including AbortSignal).
 */
export async function getByCategoryReport(params = {}, options = {}) {
  const searchParams = new URLSearchParams();

  const startDate = normalizeOptionalString(params?.startDate);
  if (startDate !== null) {
    searchParams.set('startDate', startDate);
  }

  const endDate = normalizeOptionalString(params?.endDate);
  if (endDate !== null) {
    searchParams.set('endDate', endDate);
  }

  const currency = normalizeOptionalString(params?.currency);
  if (currency !== null) {
    searchParams.set('currency', currency);
  }

  const type = normalizeOptionalString(params?.type);
  if (type !== null && VALID_REPORT_TYPES.has(type)) {
    searchParams.set('type', type);
  }

  const query = searchParams.toString();
  const endpoint = query
    ? `/reports/by-category?${query}`
    : '/reports/by-category';
  return apiClient.get(endpoint, options);
}

/**
 * Retrieves the monthly income vs. expense trend report via
 * GET /api/reports/monthly-trend.
 * Allowlists only { year, startDate, endDate, currency }, refuses to combine
 * year with startDate/endDate, omits empty/undefined values without inventing
 * defaults, never sends userId, and forwards options (including AbortSignal).
 */
export async function getMonthlyTrendReport(params = {}, options = {}) {
  const searchParams = new URLSearchParams();

  const year = normalizeOptionalYear(params?.year);
  const startDate = normalizeOptionalString(params?.startDate);
  const endDate = normalizeOptionalString(params?.endDate);
  const currency = normalizeOptionalString(params?.currency);

  if (year !== null && (startDate !== null || endDate !== null)) {
    throw new Error(
      'Cannot combine year with startDate/endDate in getMonthlyTrendReport'
    );
  }

  if (year !== null) {
    searchParams.set('year', year);
  } else {
    if (startDate !== null) {
      searchParams.set('startDate', startDate);
    }
    if (endDate !== null) {
      searchParams.set('endDate', endDate);
    }
  }

  if (currency !== null) {
    searchParams.set('currency', currency);
  }

  const query = searchParams.toString();
  const endpoint = query
    ? `/reports/monthly-trend?${query}`
    : '/reports/monthly-trend';
  return apiClient.get(endpoint, options);
}
