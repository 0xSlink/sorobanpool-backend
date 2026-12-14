-- AlterTable
ALTER TABLE "Offer" ADD COLUMN "priceOutlierFlag" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
-- migration-lint: allow non-concurrent-index pre-launch Offer table, small enough that the lock is momentary
CREATE INDEX "Offer_priceOutlierFlag_status_idx" ON "Offer"("priceOutlierFlag", "status");
