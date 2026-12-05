-- Guarantee case-insensitive category-name uniqueness per (user_id, type)
-- under concurrent requests. Managed via custom SQL migration because
-- Prisma schema does not natively express functional LOWER("name") indexes.
CREATE UNIQUE INDEX "categories_user_id_lower_name_type_key"
  ON "categories" ("user_id", LOWER("name"), "type");
