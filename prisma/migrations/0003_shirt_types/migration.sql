-- CreateTable
CREATE TABLE "ShirtType" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ShirtType_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ShirtType_name_key" ON "ShirtType"("name");

-- AlterTable
ALTER TABLE "OrderRevision" ADD COLUMN "shirtType" TEXT NOT NULL DEFAULT '';

INSERT INTO "ShirtType" ("id", "name", "sort") VALUES ('type_round', 'Round neck', 0);
