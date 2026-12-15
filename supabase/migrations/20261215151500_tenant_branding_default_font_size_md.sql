-- Set default base font size to Medium (16px / 'md') for both SMB and Staffing tenants.

ALTER TABLE public.tenants
  ALTER COLUMN base_font_size SET DEFAULT 'md';

UPDATE public.tenants
  SET base_font_size = 'md'
WHERE base_font_size IS NULL;

COMMENT ON COLUMN public.tenants.base_font_size IS
  'Base font size id for branded surfaces: xs (12px), sm (14px), md (16px, default), lg (18px).';
