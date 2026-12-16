-- Chains start by themselves once a team has registered. A team whose chain an admin cancelled waits for the admin.
ALTER TABLE "Team" ADD COLUMN "chainsHeld" BOOLEAN NOT NULL DEFAULT false;

UPDATE "Team" t SET "chainsHeld" = true
WHERE EXISTS (
  SELECT 1 FROM (SELECT c.id, c.status FROM "Chain" c WHERE c."teamId" = t.id ORDER BY c."createdAt" DESC LIMIT 1) last
  WHERE last.status = 'CANCELLED'
    AND EXISTS (SELECT 1 FROM "Activity" a WHERE a."entityId" = last.id AND a.action = 'chain.cancelled' AND a.summary LIKE '%Submitted feedback is kept.')
);
