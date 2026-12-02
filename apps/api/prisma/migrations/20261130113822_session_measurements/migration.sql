-- CreateEnum
CREATE TYPE "SessionSampleKind" AS ENUM ('BLOOD_OXYGEN', 'HEART_RATE');

-- CreateEnum
CREATE TYPE "SessionEventKind" AS ENUM ('SNORING', 'MOVEMENT');

-- CreateTable
CREATE TABLE "SessionSample" (
    "id" TEXT NOT NULL,
    "kind" "SessionSampleKind" NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "sessionId" TEXT NOT NULL,

    CONSTRAINT "SessionSample_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SessionEvent" (
    "id" TEXT NOT NULL,
    "kind" "SessionEventKind" NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "durationSeconds" INTEGER NOT NULL DEFAULT 0,
    "sessionId" TEXT NOT NULL,

    CONSTRAINT "SessionEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SessionSample_sessionId_kind_at_idx" ON "SessionSample"("sessionId", "kind", "at");

-- CreateIndex
CREATE INDEX "SessionEvent_sessionId_kind_at_idx" ON "SessionEvent"("sessionId", "kind", "at");

-- AddForeignKey
ALTER TABLE "SessionSample" ADD CONSTRAINT "SessionSample_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "TherapySession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionEvent" ADD CONSTRAINT "SessionEvent_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "TherapySession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
