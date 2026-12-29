-- Parent deletion/update checks on this active self-reference otherwise scan the full step table.
-- Skip when any valid nonpartial index already begins with parent_step_id.
SET lock_timeout='1s';
DO $migration$
BEGIN
 IF NOT EXISTS (
  SELECT 1 FROM pg_catalog.pg_index i
  JOIN pg_catalog.pg_attribute a ON a.attrelid=i.indrelid AND a.attname='parent_step_id'
  WHERE i.indrelid='public.onboarding_flow_steps'::regclass
   AND i.indisvalid AND i.indisready AND i.indpred IS NULL AND i.indkey[0]=a.attnum
 ) THEN
  CREATE INDEX onboarding_flow_steps_parent_step_id_idx ON public.onboarding_flow_steps(parent_step_id);
 END IF;
END
$migration$;
RESET lock_timeout;
;

