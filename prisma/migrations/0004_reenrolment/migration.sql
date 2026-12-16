-- AlterTable
ALTER TABLE "Employee" ADD COLUMN "enrolledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN "deletedAt" TIMESTAMP(3);

-- Everyone already here enrolled when they were added, so their current chains still count.
UPDATE "Employee" SET "enrolledAt" = "createdAt";
