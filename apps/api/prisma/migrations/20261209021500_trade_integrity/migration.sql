BEGIN;

ALTER TABLE "TradeOrder"
  ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "settlementEvidenceConfirmed" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "LifecyclePosition" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 0;
-- Fail without changing data if legacy duplicate positions need reconciliation.
CREATE UNIQUE INDEX "LifecyclePosition_orderId_key" ON "LifecyclePosition"("orderId");
DROP INDEX "LifecyclePosition_orderId_idx";

CREATE TABLE "PositionObservation" (
  "positionId" TEXT NOT NULL,
  "period" INTEGER NOT NULL,
  "date" TEXT NOT NULL,
  "observedPricePct" DOUBLE PRECISION NOT NULL,
  "sourceRef" TEXT NOT NULL,
  "periodHighPct" DOUBLE PRECISION,
  CONSTRAINT "PositionObservation_pkey" PRIMARY KEY ("positionId", "period"),
  CONSTRAINT "PositionObservation_positionId_fkey" FOREIGN KEY ("positionId")
    REFERENCES "LifecyclePosition"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PositionObservation_positionId_date_key" ON "PositionObservation"("positionId", "date");

COMMIT;
