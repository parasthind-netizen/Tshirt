-- From design 5 on, each design holds a photo that a teammate sent with their feedback.
ALTER TABLE "Design" DROP CONSTRAINT "design_slot_range";
ALTER TABLE "Design" ADD CONSTRAINT "design_slot_range" CHECK ("slot" BETWEEN 1 AND 99);
