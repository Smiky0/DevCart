CREATE TYPE "PurchaseStatus" AS ENUM ('PAID', 'PARTIALLY_REFUNDED', 'REFUNDED', 'DISPUTED');
CREATE TYPE "PurchaseEventType" AS ENUM ('PAYMENT_SUCCEEDED', 'REFUND', 'DISPUTE_OPENED', 'DISPUTE_WON', 'DISPUTE_LOST');

ALTER TABLE "Purchase"
ADD COLUMN "stripePaymentIntentId" TEXT,
ADD COLUMN "stripeDisputeId" TEXT,
ADD COLUMN "refundedAmount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "status" "PurchaseStatus" NOT NULL DEFAULT 'PAID',
ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE "Purchase" ALTER COLUMN "updatedAt" DROP DEFAULT;
ALTER TABLE "Purchase" ALTER COLUMN "currency" SET DEFAULT 'inr';

CREATE UNIQUE INDEX "Purchase_stripePaymentIntentId_key" ON "Purchase"("stripePaymentIntentId");
CREATE INDEX "Purchase_buyerId_createdAt_id_idx" ON "Purchase"("buyerId", "createdAt" DESC, "id" DESC);

CREATE TABLE "PurchaseEvent" (
    "id" TEXT NOT NULL,
    "purchaseId" TEXT NOT NULL,
    "type" "PurchaseEventType" NOT NULL,
    "stripeEventId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PurchaseEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PurchaseEvent_stripeEventId_key" ON "PurchaseEvent"("stripeEventId");
CREATE INDEX "PurchaseEvent_purchaseId_createdAt_idx" ON "PurchaseEvent"("purchaseId", "createdAt" DESC);

ALTER TABLE "PurchaseEvent" ADD CONSTRAINT "PurchaseEvent_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "Purchase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
