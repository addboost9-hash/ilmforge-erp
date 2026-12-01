-- MCQ answer sheets (OMR) read from photos of the sheets. A new table only.
-- CreateTable
CREATE TABLE "OmrSheet" (
    "id" SERIAL NOT NULL,
    "schoolId" INTEGER NOT NULL,
    "paperId" INTEGER NOT NULL,
    "studentId" INTEGER NOT NULL,
    "answers" TEXT NOT NULL DEFAULT '[]',
    "correct" INTEGER NOT NULL DEFAULT 0,
    "wrong" INTEGER NOT NULL DEFAULT 0,
    "blank" INTEGER NOT NULL DEFAULT 0,
    "score" INTEGER NOT NULL DEFAULT 0,
    "outOf" INTEGER NOT NULL DEFAULT 0,
    "written" INTEGER,
    "checked" BOOLEAN NOT NULL DEFAULT false,
    "scannedBy" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OmrSheet_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OmrSheet_schoolId_paperId_idx" ON "OmrSheet"("schoolId", "paperId");

-- CreateIndex
CREATE UNIQUE INDEX "OmrSheet_paperId_studentId_key" ON "OmrSheet"("paperId", "studentId");

