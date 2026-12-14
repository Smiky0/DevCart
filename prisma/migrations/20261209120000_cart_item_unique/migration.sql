DELETE FROM "CartItem"
WHERE "id" IN (
    SELECT "id"
    FROM (
        SELECT
            "id",
            ROW_NUMBER() OVER (
                PARTITION BY "cartId", "productId"
                ORDER BY "id"
            ) AS row_number
        FROM "CartItem"
    ) AS duplicates
    WHERE duplicates.row_number > 1
);

CREATE UNIQUE INDEX "CartItem_cartId_productId_key" ON "CartItem"("cartId", "productId");
