-- Manual rollback; apply only to the environment that received the optimization.

CREATE OR REPLACE FUNCTION public.staff_us_state_name(p_code text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public
AS $$
  SELECT name
  FROM (
    VALUES
      ('AL', 'Alabama'), ('AK', 'Alaska'), ('AS', 'American Samoa'), ('AZ', 'Arizona'),
      ('AR', 'Arkansas'), ('CA', 'California'), ('CO', 'Colorado'), ('CT', 'Connecticut'),
      ('DE', 'Delaware'), ('DC', 'District of Columbia'), ('FL', 'Florida'), ('GA', 'Georgia'),
      ('GU', 'Guam'), ('HI', 'Hawaii'), ('ID', 'Idaho'), ('IL', 'Illinois'), ('IN', 'Indiana'),
      ('IA', 'Iowa'), ('KS', 'Kansas'), ('KY', 'Kentucky'), ('LA', 'Louisiana'), ('ME', 'Maine'),
      ('MD', 'Maryland'), ('MA', 'Massachusetts'), ('MI', 'Michigan'), ('MN', 'Minnesota'),
      ('MS', 'Mississippi'), ('MO', 'Missouri'), ('MT', 'Montana'), ('NE', 'Nebraska'),
      ('NV', 'Nevada'), ('NH', 'New Hampshire'), ('NJ', 'New Jersey'), ('NM', 'New Mexico'),
      ('NY', 'New York'), ('NC', 'North Carolina'), ('ND', 'North Dakota'), ('OH', 'Ohio'),
      ('OK', 'Oklahoma'), ('OR', 'Oregon'), ('PA', 'Pennsylvania'), ('PR', 'Puerto Rico'),
      ('RI', 'Rhode Island'), ('SC', 'South Carolina'), ('SD', 'South Dakota'), ('TN', 'Tennessee'),
      ('TX', 'Texas'), ('VI', 'U.S. Virgin Islands'), ('UT', 'Utah'), ('VT', 'Vermont'),
      ('VA', 'Virginia'), ('WA', 'Washington'), ('WV', 'West Virginia'), ('WI', 'Wisconsin'),
      ('WY', 'Wyoming')
  ) AS states(code, name)
  WHERE code = upper(btrim(coalesce(p_code, '')));
$$;

CREATE OR REPLACE FUNCTION public.staff_expand_state(p_value text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public
AS $$
  SELECT CASE
    WHEN btrim(coalesce(p_value, '')) = '' THEN ''
    WHEN length(btrim(p_value)) = 2 THEN coalesce(public.staff_us_state_name(btrim(p_value)), btrim(p_value))
    ELSE btrim(p_value)
  END;
$$;

CREATE OR REPLACE FUNCTION public.staff_location_display(
  p_state text,
  p_city text,
  p_city_state_zip text
)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public
AS $$
  SELECT CASE
    WHEN btrim(coalesce(p_state, '')) <> '' THEN public.staff_expand_state(p_state)
    WHEN btrim(coalesce(p_city, '')) <> '' THEN btrim(p_city)
    WHEN btrim(coalesce(p_city_state_zip, '')) = '' THEN ''
    WHEN position(',' IN p_city_state_zip) > 0 THEN public.staff_expand_state(
      split_part(btrim(regexp_replace(split_part(p_city_state_zip, ',', 2), '[0-9]', '', 'g')), ' ', 1)
    )
    WHEN p_city_state_zip !~ '[0-9]' THEN public.staff_expand_state(p_city_state_zip)
    ELSE ''
  END;
$$;
