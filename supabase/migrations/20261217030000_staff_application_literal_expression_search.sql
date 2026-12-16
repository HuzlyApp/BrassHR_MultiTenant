-- TRIAGE-R12-04: expression-shaped searches must match literal text.
CREATE OR REPLACE FUNCTION public.staff_search_matches(haystack text, search_query text)
RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = public
AS $function$
  SELECT CASE
    WHEN btrim(coalesce(search_query, '')) = '' THEN false
    WHEN search_query ~ '[{}]' THEN strpos(lower(coalesce(haystack, '')), lower(btrim(search_query))) > 0
    ELSE public.staff_search_norm(haystack) LIKE '%' || public.staff_search_norm(search_query) || '%'
  END;
$function$;

-- Preserve the current deployed list function, including later status/count fixes.
DO $patch$
DECLARE
  target_oid oid;
  definition text;
  old_start text := 'OR public.staff_search_norm(concat_ws(';
  old_end text := $old$)) LIKE '%' || public.staff_search_norm($10) || '%'$old$;
BEGIN
  SELECT p.oid INTO STRICT target_oid
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'staff_application_list_page';
  definition := pg_get_functiondef(target_oid);
  IF length(definition) - length(replace(definition, old_start, '')) <> length(old_start)
     OR length(definition) - length(replace(definition, old_end, '')) <> length(old_end) THEN
    RAISE EXCEPTION 'Unexpected staff application search clause; migration not applied';
  END IF;
  definition := replace(definition, old_start, 'OR public.staff_search_matches(concat_ws(');
  definition := replace(definition, old_end, '), $10)');
  EXECUTE definition;
END;
$patch$;
