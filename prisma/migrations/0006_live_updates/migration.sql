-- Everything that happens is written to Activity, so that is where open pages learn that something changed.
-- The notice goes out when the transaction commits, from whichever process made the change.
CREATE FUNCTION notify_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  who text := COALESCE(NEW."employeeId", CASE WHEN NEW."entityType" = 'Employee' THEN NEW."entityId" END);
  team text;
BEGIN
  IF NEW."entityType" = 'Team' THEN
    team := NEW."entityId";
  ELSIF NEW."entityType" = 'Chain' THEN
    SELECT "teamId" INTO team FROM "Chain" WHERE id = NEW."entityId";
  ELSIF who IS NOT NULL THEN
    SELECT "teamId" INTO team FROM "Employee" WHERE id = who;
  END IF;
  PERFORM pg_notify('event_change', json_build_object('action', NEW.action, 'employee', who, 'team', team)::text);
  RETURN NULL;
END $$;

CREATE TRIGGER activity_notify AFTER INSERT ON "Activity" FOR EACH ROW EXECUTE FUNCTION notify_change();
