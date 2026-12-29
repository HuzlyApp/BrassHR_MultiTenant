-- Preserve existing function identities and ACLs. All calls are schema-qualified.
-- SQL helpers without per-call SET configuration can be inlined by PostgreSQL.
CREATE OR REPLACE FUNCTION public.staff_us_state_name(p_code text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SECURITY INVOKER
AS $function$
  SELECT CASE pg_catalog.upper(pg_catalog.btrim(coalesce(p_code, '')))
    WHEN 'AL' THEN 'Alabama'
    WHEN 'AK' THEN 'Alaska'
    WHEN 'AS' THEN 'American Samoa'
    WHEN 'AZ' THEN 'Arizona'
    WHEN 'AR' THEN 'Arkansas'
    WHEN 'CA' THEN 'California'
    WHEN 'CO' THEN 'Colorado'
    WHEN 'CT' THEN 'Connecticut'
    WHEN 'DE' THEN 'Delaware'
    WHEN 'DC' THEN 'District of Columbia'
    WHEN 'FL' THEN 'Florida'
    WHEN 'GA' THEN 'Georgia'
    WHEN 'GU' THEN 'Guam'
    WHEN 'HI' THEN 'Hawaii'
    WHEN 'ID' THEN 'Idaho'
    WHEN 'IL' THEN 'Illinois'
    WHEN 'IN' THEN 'Indiana'
    WHEN 'IA' THEN 'Iowa'
    WHEN 'KS' THEN 'Kansas'
    WHEN 'KY' THEN 'Kentucky'
    WHEN 'LA' THEN 'Louisiana'
    WHEN 'ME' THEN 'Maine'
    WHEN 'MD' THEN 'Maryland'
    WHEN 'MA' THEN 'Massachusetts'
    WHEN 'MI' THEN 'Michigan'
    WHEN 'MN' THEN 'Minnesota'
    WHEN 'MS' THEN 'Mississippi'
    WHEN 'MO' THEN 'Missouri'
    WHEN 'MT' THEN 'Montana'
    WHEN 'NE' THEN 'Nebraska'
    WHEN 'NV' THEN 'Nevada'
    WHEN 'NH' THEN 'New Hampshire'
    WHEN 'NJ' THEN 'New Jersey'
    WHEN 'NM' THEN 'New Mexico'
    WHEN 'NY' THEN 'New York'
    WHEN 'NC' THEN 'North Carolina'
    WHEN 'ND' THEN 'North Dakota'
    WHEN 'OH' THEN 'Ohio'
    WHEN 'OK' THEN 'Oklahoma'
    WHEN 'OR' THEN 'Oregon'
    WHEN 'PA' THEN 'Pennsylvania'
    WHEN 'PR' THEN 'Puerto Rico'
    WHEN 'RI' THEN 'Rhode Island'
    WHEN 'SC' THEN 'South Carolina'
    WHEN 'SD' THEN 'South Dakota'
    WHEN 'TN' THEN 'Tennessee'
    WHEN 'TX' THEN 'Texas'
    WHEN 'VI' THEN 'U.S. Virgin Islands'
    WHEN 'UT' THEN 'Utah'
    WHEN 'VT' THEN 'Vermont'
    WHEN 'VA' THEN 'Virginia'
    WHEN 'WA' THEN 'Washington'
    WHEN 'WV' THEN 'West Virginia'
    WHEN 'WI' THEN 'Wisconsin'
    WHEN 'WY' THEN 'Wyoming'
  END;
$function$;
ALTER FUNCTION public.staff_us_state_name(text) RESET ALL;

CREATE OR REPLACE FUNCTION public.staff_expand_state(p_value text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SECURITY INVOKER
AS $function$
  SELECT CASE
    WHEN pg_catalog.btrim(coalesce(p_value, '')) = '' THEN ''
    WHEN pg_catalog.length(pg_catalog.btrim(p_value)) = 2 THEN coalesce(public.staff_us_state_name(pg_catalog.btrim(p_value)), pg_catalog.btrim(p_value))
    ELSE pg_catalog.btrim(p_value)
  END;
$function$;
ALTER FUNCTION public.staff_expand_state(text) RESET ALL;

CREATE OR REPLACE FUNCTION public.staff_location_display(p_state text, p_city text, p_city_state_zip text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SECURITY INVOKER
AS $function$
  SELECT CASE
    WHEN pg_catalog.btrim(coalesce(p_state, '')) <> '' THEN public.staff_expand_state(p_state)
    WHEN pg_catalog.btrim(coalesce(p_city, '')) <> '' THEN pg_catalog.btrim(p_city)
    WHEN pg_catalog.btrim(coalesce(p_city_state_zip, '')) = '' THEN ''
    WHEN pg_catalog.strpos(p_city_state_zip, ',') > 0 THEN public.staff_expand_state(pg_catalog.split_part(pg_catalog.btrim(pg_catalog.regexp_replace(pg_catalog.split_part(p_city_state_zip, ',', 2), '[0-9]', '', 'g')), ' ', 1))
    WHEN p_city_state_zip !~ '[0-9]' THEN public.staff_expand_state(p_city_state_zip)
    ELSE ''
  END;
$function$;
ALTER FUNCTION public.staff_location_display(text,text,text) RESET ALL;
;

