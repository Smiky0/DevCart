-- Search index support.
--
-- `listProducts` filters with `title ILIKE '%term%'`. A leading wildcard
-- cannot be served by a btree index, so without pg_trgm the search path
-- degrades linearly with the table size. This extension provides the
-- gin_trgm operator class used by the Product trigram indexes.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Drop the old browse indexes first: they are replaced by isPublished-leading
-- equivalents below. Dropping before creating keeps peak index size down.
DROP INDEX IF EXISTS "Product_updatedAt_id_idx";
DROP INDEX IF EXISTS "Product_category_updatedAt_id_idx";

-- Published browse, ordered (updatedAt DESC, id DESC). Leading with
-- isPublished turns the predicate from a rejection filter into an index
-- condition, so the scan stops at LIMIT instead of walking past drafts.
CREATE INDEX "Product_isPublished_updatedAt_id_idx"
    ON "Product" ("isPublished", "updatedAt" DESC, "id" DESC);

-- Published browse scoped to one category.
CREATE INDEX "Product_isPublished_category_updatedAt_id_idx"
    ON "Product" ("isPublished", "category", "updatedAt" DESC, "id" DESC);

-- Substring search on title and category.
CREATE INDEX "Product_title_trgm_idx"
    ON "Product" USING GIN ("title" gin_trgm_ops);

CREATE INDEX "Product_category_trgm_idx"
    ON "Product" USING GIN ("category" gin_trgm_ops);
