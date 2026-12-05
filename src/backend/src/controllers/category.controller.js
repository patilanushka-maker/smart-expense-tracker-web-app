const categoryService = require('../services/category.service');
const { sendSuccess } = require('../utils/response');

/**
 * GET /api/categories
 */
async function list(req, res, next) {
  try {
    const categories = await categoryService.listCategories(
      req.user.id,
      req.validatedQuery
    );
    return sendSuccess(res, 200, 'Categories retrieved successfully', {
      categories,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/categories
 */
async function create(req, res, next) {
  try {
    const category = await categoryService.createCategory(req.user.id, req.body);
    return sendSuccess(res, 201, 'Category created successfully', {
      category,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/categories/:id
 */
async function getById(req, res, next) {
  try {
    const category = await categoryService.getCategoryById(
      req.user.id,
      req.params.id
    );
    return sendSuccess(res, 200, 'Category retrieved successfully', {
      category,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * PATCH /api/categories/:id
 */
async function update(req, res, next) {
  try {
    const category = await categoryService.updateCategory(
      req.user.id,
      req.params.id,
      req.body
    );
    return sendSuccess(res, 200, 'Category updated successfully', {
      category,
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * DELETE /api/categories/:id
 */
async function remove(req, res, next) {
  try {
    const result = await categoryService.deleteCategory(
      req.user.id,
      req.params.id
    );
    const message =
      result.action === 'archived'
        ? 'Category is in use and has been archived'
        : 'Category deleted successfully';

    return sendSuccess(res, 200, message, result);
  } catch (err) {
    return next(err);
  }
}

/**
 * PATCH /api/categories/:id/restore
 */
async function restore(req, res, next) {
  try {
    const category = await categoryService.restoreCategory(
      req.user.id,
      req.params.id
    );
    return sendSuccess(res, 200, 'Category restored successfully', {
      category,
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  list,
  create,
  getById,
  update,
  remove,
  restore,
};
