-- A second way to give feedback: everybody chooses teammates to write to, and several people's words make one T-shirt.
ALTER TABLE "Feedback" ALTER COLUMN "turnId" DROP NOT NULL;
CREATE INDEX "Feedback_recipientId_idx" ON "Feedback"("recipientId");
CREATE INDEX "Feedback_authorId_idx" ON "Feedback"("authorId");

ALTER TABLE "DesignSet" ALTER COLUMN "chainId" DROP NOT NULL,
ALTER COLUMN "feedbackId" DROP NOT NULL,
ADD COLUMN "words" JSONB;

-- One current note from one person to another, whatever the application does.
CREATE UNIQUE INDEX "one_current_note_per_pair" ON "Feedback" ("authorId", "recipientId") WHERE "turnId" IS NULL AND "current";
ALTER TABLE "Feedback" ADD CONSTRAINT "feedback_not_self" CHECK ("authorId" <> "recipientId");
