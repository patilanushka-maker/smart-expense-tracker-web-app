const { getPrismaClient } = require('../config/db');
const AppError = require('../utils/AppError');

const CATEGORY_SELECT = {
  id: true,
  name: true,
  type: true,
  color: true,
  icon: true,
  isDefault: true,
  isArchived: true,
  createdAt: true,
  updatedAt: true,
};

/**
 * Lists categories belonging exclusively to the authenticated user.
 * Excludes archived categories unless includeArchived is true.
 */
async function listCategories(userId, { type, includeArchived = false } = {}) {
  const prisma = getPrismaClient();
  const where = { userId };

  if (type) {
    where.type = type;
  }

  if (!includeArchived) {
    where.isArchived = false;
  }

  return prisma.category.findMany({
    where,
    select: CATEGORY_SELECT,
    orderBy: [{ isArchived: 'asc' }, { type: 'asc' }, { name: 'asc' }],
  });
}

/**
 * Fetches a single category strictly scoped to userId using the composite
 * [id, userId] unique key. Returns 404 for missing or other users' categories.
 */
async function getCategoryById(userId, categoryId) {
  const prisma = getPrismaClient();
  const category = await prisma.category.findUnique({
    where: {
      id_userId: { id: categoryId, userId },
    },
    select: CATEGORY_SELECT,
  });

  if (!category) {
    throw new AppError(404, 'Category not found');
  }

  return category;
}

/**
 * Creates a new category for the authenticated user, preventing duplicate
 * names (case-insensitive) for the same user and type.
 */
async function createCategory(userId, { name, type, color, icon }) {
  const prisma = getPrismaClient();
  const trimmedName = name.trim();

  const existing = await prisma.category.findFirst({
    where: {
      userId,
      type,
      name: { equals: trimmedName, mode: 'insensitive' },
    },
    select: { id: true, isArchived: true },
  });

  if (existing) {
    if (existing.isArchived) {
      throw new AppError(
        409,
        'An archived category with this name and type already exists. Restore it instead.'
      );
    }
    throw new AppError(409, 'A category with this name and type already exists');
  }

  try {
    return await prisma.category.create({
      data: {
        userId,
        name: trimmedName,
        type,
        color: color === undefined ? null : color,
        icon: icon === undefined ? null : icon,
      },
      select: CATEGORY_SELECT,
    });
  } catch (err) {
    if (err && err.code === 'P2002') {
      throw new AppError(409, 'A category with this name and type already exists');
    }
    throw err;
  }
}

/**
 * Updates an owned category's name, color, or icon while preventing duplicate
 * names for the same user and type.
 */
async function updateCategory(userId, categoryId, { name, color, icon }) {
  const prisma = getPrismaClient();
  const existing = await prisma.category.findUnique({
    where: {
      id_userId: { id: categoryId, userId },
    },
    select: { id: true, type: true },
  });

  if (!existing) {
    throw new AppError(404, 'Category not found');
  }

  const updateData = {};

  if (name !== undefined) {
    const trimmedName = name.trim();
    const duplicate = await prisma.category.findFirst({
      where: {
        userId,
        type: existing.type,
        name: { equals: trimmedName, mode: 'insensitive' },
        id: { not: categoryId },
      },
      select: { id: true },
    });

    if (duplicate) {
      throw new AppError(409, 'A category with this name and type already exists');
    }

    updateData.name = trimmedName;
  }

  if (color !== undefined) {
    updateData.color = color;
  }

  if (icon !== undefined) {
    updateData.icon = icon;
  }

  try {
    return await prisma.category.update({
      where: {
        id_userId: { id: categoryId, userId },
      },
      data: updateData,
      select: CATEGORY_SELECT,
    });
  } catch (err) {
    if (err && err.code === 'P2002') {
      throw new AppError(409, 'A category with this name and type already exists');
    }
    throw err;
  }
}

/**
 * Deletes a user-owned category following the history-preservation policy:
 * - If referenced by any transaction, budget, or recurring expense: archive
 *   (isArchived = true) without altering any existing linked records.
 * - If completely unused: physically delete the category.
 */
async function deleteCategory(userId, categoryId) {
  const prisma = getPrismaClient();
  const existing = await prisma.category.findUnique({
    where: {
      id_userId: { id: categoryId, userId },
    },
    select: CATEGORY_SELECT,
  });

  if (!existing) {
    throw new AppError(404, 'Category not found');
  }

  const [transactionCount, budgetCount, recurringCount] = await Promise.all([
    prisma.transaction.count({ where: { userId, categoryId } }),
    prisma.budget.count({ where: { userId, categoryId } }),
    prisma.recurringExpense.count({ where: { userId, categoryId } }),
  ]);

  const isReferenced = transactionCount + budgetCount + recurringCount > 0;

  if (isReferenced) {
    const archivedCategory = await prisma.category.update({
      where: {
        id_userId: { id: categoryId, userId },
      },
      data: { isArchived: true },
      select: CATEGORY_SELECT,
    });

    return { action: 'archived', category: archivedCategory };
  }

  try {
    await prisma.category.delete({
      where: {
        id_userId: { id: categoryId, userId },
      },
    });

    return { action: 'deleted', category: existing };
  } catch (err) {
    // Handle race condition if a child record was linked concurrently
    if (err && err.code === 'P2003') {
      const archivedCategory = await prisma.category.update({
        where: {
          id_userId: { id: categoryId, userId },
        },
        data: { isArchived: true },
        select: CATEGORY_SELECT,
      });

      return { action: 'archived', category: archivedCategory };
    }
    throw err;
  }
}

/**
 * Restores an archived category belonging to the authenticated user by setting
 * isArchived = false.
 */
async function restoreCategory(userId, categoryId) {
  const prisma = getPrismaClient();
  const existing = await prisma.category.findUnique({
    where: {
      id_userId: { id: categoryId, userId },
    },
    select: { id: true },
  });

  if (!existing) {
    throw new AppError(404, 'Category not found');
  }

  return prisma.category.update({
    where: {
      id_userId: { id: categoryId, userId },
    },
    data: { isArchived: false },
    select: CATEGORY_SELECT,
  });
}

module.exports = {
  CATEGORY_SELECT,
  listCategories,
  getCategoryById,
  createCategory,
  updateCategory,
  deleteCategory,
  restoreCategory,
};
