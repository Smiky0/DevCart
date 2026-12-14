CREATE TABLE "Category" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Category_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Category_name_key" ON "Category"("name");
CREATE UNIQUE INDEX "Category_slug_key" ON "Category"("slug");

WITH names AS (
    SELECT DISTINCT "category" AS name FROM "Product"
),
base AS (
    SELECT
        name,
        COALESCE(
            NULLIF(trim(both '-' from lower(regexp_replace(name, '[^a-zA-Z0-9]+', '-', 'g'))), ''),
            'category'
        ) AS base
    FROM names
),
ranked AS (
    SELECT name, base, row_number() OVER (PARTITION BY base ORDER BY name) AS rn
    FROM base
)
INSERT INTO "Category" ("id", "name", "slug", "createdAt")
SELECT
    'cat_' || left(md5(name), 24),
    name,
    base || CASE WHEN rn = 1 THEN '' ELSE '-' || rn::text END,
    CURRENT_TIMESTAMP
FROM ranked;

ALTER TABLE "Product" ADD COLUMN "slug" TEXT;
ALTER TABLE "Product" ADD COLUMN "categoryId" TEXT;

UPDATE "Product"
SET "slug" = left(
        COALESCE(
            NULLIF(trim(both '-' from lower(regexp_replace("title", '[^a-zA-Z0-9]+', '-', 'g'))), ''),
            'product'
        ),
        80
    ) || '-' || md5("id");

UPDATE "Product" p
SET "categoryId" = c."id"
FROM "Category" c
WHERE c."name" = p."category";

ALTER TABLE "Product" ALTER COLUMN "slug" SET NOT NULL;
ALTER TABLE "Product" ALTER COLUMN "categoryId" SET NOT NULL;

CREATE UNIQUE INDEX "Product_slug_key" ON "Product"("slug");
CREATE INDEX "Product_isPublished_categoryId_updatedAt_id_idx" ON "Product"("isPublished", "categoryId", "updatedAt" DESC, "id" DESC);

DROP INDEX "Product_isPublished_category_updatedAt_id_idx";
DROP INDEX "Product_category_trgm_idx";
ALTER TABLE "Product" DROP COLUMN "category";

ALTER TABLE "Product" ADD CONSTRAINT "Product_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
