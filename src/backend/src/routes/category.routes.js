const express = require('express');
const categoryController = require('../controllers/category.controller');
const { requireAuth } = require('../middleware/auth');
const {
  validateBody,
  validateParams,
  validateQuery,
} = require('../middleware/validate');
const {
  categoryIdParamsSchema,
  listCategoriesQuerySchema,
  createCategorySchema,
  updateCategorySchema,
} = require('../validators/category.validator');

const router = express.Router();

// Every Categories endpoint requires cookie-based JWT authentication
router.use(requireAuth);

router.get(
  '/',
  validateQuery(listCategoriesQuerySchema),
  categoryController.list
);
router.post('/', validateBody(createCategorySchema), categoryController.create);
router.get(
  '/:id',
  validateParams(categoryIdParamsSchema),
  categoryController.getById
);
router.patch(
  '/:id',
  validateParams(categoryIdParamsSchema),
  validateBody(updateCategorySchema),
  categoryController.update
);
router.patch(
  '/:id/restore',
  validateParams(categoryIdParamsSchema),
  categoryController.restore
);
router.delete(
  '/:id',
  validateParams(categoryIdParamsSchema),
  categoryController.remove
);

module.exports = router;
