-- Online fee payments: the exact amount of a payment transaction, and the
-- outside references (wallet / Raast transaction IDs, JazzCash and Easypaisa
-- orders, 1Bill / Kuickpay authorisations) that may pay a fee only once.
-- A new nullable column and a new table only.

-- AlterTable
ALTER TABLE "PaymentTransaction" ADD COLUMN     "amountPaisa" INTEGER;

-- CreateTable
CREATE TABLE "PaymentRef" (
    "id" SERIAL NOT NULL,
    "schoolId" INTEGER NOT NULL,
    "channel" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "transactionId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentRef_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PaymentRef_schoolId_channel_ref_key" ON "PaymentRef"("schoolId", "channel", "ref");
