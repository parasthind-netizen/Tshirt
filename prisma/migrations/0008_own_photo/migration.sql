-- Design 4 holds a photo the employee uploaded for the back of their shirt. Designs 1 to 3 are made from feedback.
ALTER TABLE "Design" DROP CONSTRAINT "design_slot_range";
ALTER TABLE "Design" ADD CONSTRAINT "design_slot_range" CHECK ("slot" BETWEEN 1 AND 4);
