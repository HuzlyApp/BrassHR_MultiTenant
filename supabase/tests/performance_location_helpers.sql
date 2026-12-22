-- Pure helper regression checks: no tenant data or fixture mutations.
BEGIN READ ONLY;
DO $test$
DECLARE mismatches bigint;
BEGIN
 WITH states(code,name) AS (VALUES ('AL','Alabama'),
('AK','Alaska'),
('AS','American Samoa'),
('AZ','Arizona'),
('AR','Arkansas'),
('CA','California'),
('CO','Colorado'),
('CT','Connecticut'),
('DE','Delaware'),
('DC','District of Columbia'),
('FL','Florida'),
('GA','Georgia'),
('GU','Guam'),
('HI','Hawaii'),
('ID','Idaho'),
('IL','Illinois'),
('IN','Indiana'),
('IA','Iowa'),
('KS','Kansas'),
('KY','Kentucky'),
('LA','Louisiana'),
('ME','Maine'),
('MD','Maryland'),
('MA','Massachusetts'),
('MI','Michigan'),
('MN','Minnesota'),
('MS','Mississippi'),
('MO','Missouri'),
('MT','Montana'),
('NE','Nebraska'),
('NV','Nevada'),
('NH','New Hampshire'),
('NJ','New Jersey'),
('NM','New Mexico'),
('NY','New York'),
('NC','North Carolina'),
('ND','North Dakota'),
('OH','Ohio'),
('OK','Oklahoma'),
('OR','Oregon'),
('PA','Pennsylvania'),
('PR','Puerto Rico'),
('RI','Rhode Island'),
('SC','South Carolina'),
('SD','South Dakota'),
('TN','Tennessee'),
('TX','Texas'),
('VI','U.S. Virgin Islands'),
('UT','Utah'),
('VT','Vermont'),
('VA','Virginia'),
('WA','Washington'),
('WV','West Virginia'),
('WI','Wisconsin'),
('WY','Wyoming')),
 inputs(code,expected) AS (
 SELECT code,name FROM states UNION ALL SELECT lower(code),name FROM states
 UNION ALL SELECT ' '||code||' ',name FROM states
 UNION ALL SELECT NULL::text,NULL::text UNION ALL SELECT 'ZZ',NULL UNION ALL SELECT '',NULL
 )
 SELECT count(*) INTO mismatches FROM inputs WHERE public.staff_us_state_name(code) IS DISTINCT FROM expected;
 ASSERT mismatches=0, 'State mapping differs from baseline';
 WITH inputs(state,city,city_state_zip) AS (
 SELECT s,c,z FROM unnest(ARRAY[NULL::text,'','  ','CA','ca','ZZ','New York']) s
 CROSS JOIN unnest(ARRAY[NULL::text,'',' Boston ']) c
 CROSS JOIN unnest(ARRAY[NULL::text,'','New York, NY 10001','CA','94105','Town, ZZ 00000','Town, California 90001']) z
 ), comparisons AS (
 SELECT public.staff_location_display(state,city,city_state_zip) actual,
 CASE
 WHEN btrim(coalesce(state,''))<>'' THEN public.staff_expand_state(state)
 WHEN btrim(coalesce(city,''))<>'' THEN btrim(city)
 WHEN btrim(coalesce(city_state_zip,''))='' THEN ''
 WHEN position(',' IN city_state_zip)>0 THEN public.staff_expand_state(split_part(btrim(regexp_replace(split_part(city_state_zip,',',2),'[0-9]','','g')),' ',1))
 WHEN city_state_zip !~ '[0-9]' THEN public.staff_expand_state(city_state_zip)
 ELSE '' END expected
 FROM inputs)
 SELECT count(*) INTO mismatches FROM comparisons WHERE actual IS DISTINCT FROM expected;
 ASSERT mismatches=0, 'Location formatting differs from baseline';
END
$test$;
ROLLBACK;

