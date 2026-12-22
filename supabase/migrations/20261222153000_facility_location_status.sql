-- Location status stays separate from archive.
-- Active and Inactive can be changed later without removing the location.

ALTER TABLE public.facility
  ADD COLUMN IF NOT EXISTS location_status text NOT NULL DEFAULT 'active';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'facility_location_status_allowed'
      AND conrelid = 'public.facility'::regclass
  ) THEN
    ALTER TABLE public.facility
      ADD CONSTRAINT facility_location_status_allowed
      CHECK (location_status IN ('active', 'inactive'));
  END IF;
END $$;

COMMENT ON COLUMN public.facility.location_status IS
  'Location availability shown on the Locations screen. Inactive can be changed back to Active later.';

UPDATE public.facility
SET location_status = 'inactive'
WHERE archived_at IS NOT NULL
  AND location_status = 'active';

NOTIFY pgrst, 'reload schema';
