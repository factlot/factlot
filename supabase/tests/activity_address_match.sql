-- Runs the proposed matcher against invented rows. Not applied to the registry.
-- Streets and organisation names are made up. No natural person is named.
--
-- psql -d factlot_match_test -v ON_ERROR_STOP=1 -f supabase/tests/activity_address_match.sql

DROP SCHEMA IF EXISTS ops CASCADE;
DROP SCHEMA IF EXISTS core CASCADE;
DROP SCHEMA IF EXISTS search CASCADE;
DROP SCHEMA IF EXISTS landed CASCADE;
DROP SCHEMA IF EXISTS ref CASCADE;

CREATE SCHEMA ops;
CREATE SCHEMA core;
CREATE SCHEMA search;
CREATE SCHEMA landed;
CREATE SCHEMA ref;

CREATE TABLE ops.load (
  id bigint PRIMARY KEY,
  status text,
  source_id bigint,
  state_fips char(2),
  county_fips char(3),
  stats jsonb,
  error text,
  finished_at timestamptz
);
CREATE TABLE ops.source (
  id bigint PRIMARY KEY,
  slug text,
  status text,
  use_collect text,
  dataset_kind text
);
CREATE TABLE ref.state (state_fips char(2) PRIMARY KEY, usps text);
CREATE TABLE landed.row (
  state_fips char(2),
  load_id bigint,
  row_num int,
  data jsonb
);
CREATE TABLE ops.field_map (
  id bigint PRIMARY KEY,
  source_id bigint,
  status text,
  vocab_field text,
  transform text,
  transform_arg text,
  source_column text
);
CREATE TABLE search.parcel_search (
  state_fips char(2),
  county_fips char(3),
  parcel_id bigint,
  address_key text,
  city text,
  zip text,
  retired boolean
);
CREATE TABLE core.parcel_point (
  state_fips char(2),
  county_fips char(3),
  parcel_id bigint,
  lat numeric,
  lon numeric,
  cell_lat int,
  cell_lon int
);
CREATE TABLE core.activity_record (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  state_fips char(2),
  county_fips char(3),
  kind text,
  load_id bigint,
  row_num int,
  source_id bigint,
  publisher_record_id text,
  entity_id bigint,
  individual boolean,
  activity_type text,
  activity_status text,
  issued_on date,
  expires_on date,
  work_description text,
  work_value numeric,
  address_key text,
  city text,
  zip text,
  lat numeric,
  lon numeric,
  parcel_id bigint,
  match_method text,
  match_confidence numeric,
  recorded_at timestamptz,
  UNIQUE (state_fips, load_id, row_num)
);
CREATE TABLE core.entity (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text,
  name_key text,
  jurisdiction text,
  registry_id text,
  kind text,
  created_load bigint
);
CREATE UNIQUE INDEX entity_key ON core.entity (name_key, coalesce(jurisdiction, ''), coalesce(registry_id, ''));
CREATE TABLE core.relationship (
  from_kind text,
  from_state text,
  from_id bigint,
  rel_type text,
  to_kind text,
  to_state text,
  to_id bigint,
  valid_from date,
  valid_to date,
  load_id bigint,
  row_num int,
  source_id bigint,
  detail jsonb,
  recorded_at timestamptz
);
CREATE UNIQUE INDEX relationship_load ON core.relationship (from_kind, from_id, rel_type, to_kind, to_id, load_id)
  WHERE load_id IS NOT NULL;
CREATE TABLE core.event (
  state_fips char(2),
  parcel_id bigint,
  event_type text,
  event_date date,
  amount numeric,
  doc_number text,
  parties jsonb,
  detail jsonb,
  external_key text,
  source_id bigint,
  match_method text,
  match_confidence numeric,
  load_id bigint,
  row_num int,
  recorded_at timestamptz
);
CREATE UNIQUE INDEX event_key ON core.event (state_fips, parcel_id, event_type, external_key)
  WHERE external_key IS NOT NULL;

CREATE FUNCTION ops.norm_key(v text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT nullif(btrim(regexp_replace(regexp_replace(upper(coalesce(v, '')), '[^A-Z0-9]+', ' ', 'g'), '\s+', ' ', 'g')), '')
$$;

CREATE FUNCTION ops.addr_variants(a text) RETURNS text[] LANGUAGE plpgsql IMMUTABLE SET search_path TO '' AS $$
DECLARE
  a2 text; stripped text; raw text; abbr text[] := '{}'; expd text[] := '{}'; toks text[]; t text;
  m_abbr jsonb := '{"STREET":"ST","AVENUE":"AVE","BOULEVARD":"BLVD","ROAD":"RD","DRIVE":"DR","LANE":"LN","HIGHWAY":"HWY","PARKWAY":"PKWY","COURT":"CT","CIRCLE":"CIR","PLACE":"PL","FREEWAY":"FWY","TRAIL":"TRL","EXPRESSWAY":"EXPY","NORTH":"N","SOUTH":"S","EAST":"E","WEST":"W","NORTHEAST":"NE","NORTHWEST":"NW","SOUTHEAST":"SE","SOUTHWEST":"SW"}';
  m_exp jsonb := '{"ST":"STREET","AVE":"AVENUE","BLVD":"BOULEVARD","RD":"ROAD","DR":"DRIVE","LN":"LANE","HWY":"HIGHWAY","PKWY":"PARKWAY","CT":"COURT","CIR":"CIRCLE","PL":"PLACE","FWY":"FREEWAY","TRL":"TRAIL","EXPY":"EXPRESSWAY","N":"NORTH","S":"SOUTH","E":"EAST","W":"WEST","NE":"NORTHEAST","NW":"NORTHWEST","SE":"SOUTHEAST","SW":"SOUTHWEST"}';
BEGIN
  a2 := regexp_replace(split_part(coalesce(a, ''), ',', 1), '\s*#.*$', '');
  raw := ops.norm_key(a2);
  IF raw IS NULL THEN RETURN '{}'; END IF;
  stripped := nullif(btrim(regexp_replace(raw, ' (STE|SUITE|UNIT|APT|APARTMENT|BLDG|FL|FLOOR|RM|ROOM|SPC|TRLR)( .*)?$', '')), '');
  toks := string_to_array(coalesce(stripped, raw), ' ');
  FOREACH t IN ARRAY toks LOOP
    abbr := abbr || coalesce(m_abbr ->> t, t);
    expd := expd || coalesce(m_exp ->> t, t);
  END LOOP;
  RETURN (SELECT coalesce(array_agg(k ORDER BY o), '{}') FROM (
            SELECT k, min(o) o FROM (VALUES (stripped, 1), (raw, 2), (array_to_string(abbr, ' '), 3), (array_to_string(expd, ' '), 4)) v(k, o)
             WHERE k IS NOT NULL AND k <> '' GROUP BY k) q);
END $$;

CREATE FUNCTION ops.apply_transform(p_source bigint, p_transform text, p_arg text, v text)
RETURNS text LANGUAGE sql STABLE SET search_path TO '' AS $$
  SELECT CASE p_transform WHEN 'constant' THEN p_arg ELSE nullif(btrim(v), '') END
$$;
CREATE FUNCTION ops.col_value(d jsonb, c text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT d ->> c
$$;
CREATE FUNCTION ops.to_date(v text) RETURNS date LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT CASE WHEN nullif(btrim(v), '') IS NULL THEN NULL ELSE btrim(v)::date END
$$;
CREATE FUNCTION ops.to_num(v text) RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT CASE WHEN nullif(btrim(v), '') IS NULL THEN NULL ELSE btrim(v)::numeric END
$$;
CREATE FUNCTION ops.is_organization_strict(v text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT coalesce(v, '') ~* '\m(LLC|INC|CORP|LP|LLP)\M'
$$;
CREATE FUNCTION ops.refresh_parcel_points(p_state text, p_county text, p_limit integer DEFAULT NULL)
RETURNS void LANGUAGE sql SET search_path TO '' AS $$ SELECT NULL::void $$;

\ir ../migrations/20261203171600_activity_address_city_and_statewide.sql

INSERT INTO ref.state (state_fips, usps) VALUES ('40', 'OK'), ('48', 'TX');

INSERT INTO ops.source (id, slug, status, use_collect, dataset_kind) VALUES
  (1, 'test-ok-permit', 'approved', 'allowed', 'permit'),
  (2, 'test-ok-statewide', 'approved', 'allowed', 'business_location'),
  (3, 'test-ok-ambiguous', 'approved', 'allowed', 'business_location'),
  (4, 'test-tx-plain', 'approved', 'allowed', 'business_location'),
  (5, 'test-tx-coordinate', 'approved', 'allowed', 'business_location'),
  (6, 'test-ok-strip', 'approved', 'allowed', 'business_location'),
  (7, 'test-ok-suffix-ambiguous', 'approved', 'allowed', 'business_location');

INSERT INTO ops.load (id, status, source_id, state_fips, county_fips) VALUES
  (1, 'landed', 1, '40', '109'),
  (2, 'landed', 2, '40', NULL),
  (3, 'landed', 3, '40', NULL),
  (4, 'landed', 4, '48', '201'),
  (5, 'landed', 5, '48', '113'),
  (6, 'landed', 6, '40', '143'),
  (7, 'landed', 7, '40', '109');

INSERT INTO ops.field_map (id, source_id, status, vocab_field, transform, source_column) VALUES
  (11, 1, 'approved', 'loc_address', 'copy', 'address'),
  (12, 1, 'approved', 'loc_city', 'copy', 'city'),
  (13, 1, 'approved', 'loc_zip', 'copy', 'zip'),
  (14, 1, 'approved', 'issue_date', 'copy', 'issued'),
  (15, 1, 'approved', 'publisher_record_id', 'copy', 'rec'),
  (21, 2, 'approved', 'loc_address', 'copy', 'address'),
  (22, 2, 'approved', 'loc_city', 'copy', 'city'),
  (23, 2, 'approved', 'org_name', 'copy', 'name'),
  (31, 3, 'approved', 'loc_address', 'copy', 'address'),
  (32, 3, 'approved', 'loc_city', 'copy', 'city'),
  (33, 3, 'approved', 'org_name', 'copy', 'name'),
  (41, 4, 'approved', 'loc_address', 'copy', 'address'),
  (42, 4, 'approved', 'loc_city', 'copy', 'city'),
  (43, 4, 'approved', 'loc_zip', 'copy', 'zip'),
  (44, 4, 'approved', 'org_name', 'copy', 'name'),
  (51, 5, 'approved', 'loc_address', 'copy', 'address'),
  (52, 5, 'approved', 'loc_city', 'copy', 'city'),
  (53, 5, 'approved', 'loc_latitude', 'copy', 'lat'),
  (54, 5, 'approved', 'loc_longitude', 'copy', 'lon'),
  (55, 5, 'approved', 'org_name', 'copy', 'name'),
  (61, 6, 'approved', 'loc_address', 'copy', 'address'),
  (62, 6, 'approved', 'loc_city', 'copy', 'city'),
  (63, 6, 'approved', 'org_name', 'copy', 'name'),
  (71, 7, 'approved', 'loc_address', 'copy', 'address'),
  (72, 7, 'approved', 'loc_city', 'copy', 'city'),
  (73, 7, 'approved', 'org_name', 'copy', 'name');

INSERT INTO landed.row (state_fips, load_id, row_num, data) VALUES
  ('40', 1, 1, '{"address":"500 Factlot Ave","city":"Edmond","zip":"73034","issued":"2026-01-15","rec":"P-1"}'),
  ('40', 2, 1, '{"address":"10 Example Rd","city":"Tulsa","name":"Example Holdings LLC"}'),
  ('40', 3, 1, '{"address":"20 Shared Rd","city":"Edmond","name":"Shared Plaza LLC"}'),
  ('48', 4, 1, '{"address":"100 Main St","city":"Houston","zip":"77002","name":"Main Street Holdings LLC"}'),
  ('48', 5, 1, '{"address":"9 Coord Ave","city":"Austin","lat":"35.5","lon":"-97.5","name":"Coord Holdings LLC"}'),
  ('40', 6, 1, '{"address":"11 Strip Rd Tulsa","city":"Tulsa","name":"Strip Road Holdings LLC"}'),
  ('40', 7, 1, '{"address":"30 Double Ave","city":"Edmond","name":"Double Avenue Holdings LLC"}');

INSERT INTO search.parcel_search (state_fips, county_fips, parcel_id, address_key, city, zip, retired) VALUES
  ('40', '109', 101, '500 FACTLOT AVE EDMOND', 'Edmond', '73034', false),
  ('40', '109', 102, '500 FACTLOT AVE EDMOND', 'Edmond', '73034', true),
  ('40', '143', 201, '10 EXAMPLE RD', 'Tulsa', NULL, false),
  ('40', '109', 301, '20 SHARED RD', NULL, NULL, false),
  ('40', '143', 302, '20 SHARED RD', NULL, NULL, false),
  ('48', '201', 401, '100 MAIN ST', 'Houston', '77002', false),
  ('48', '201', 402, '100 MAIN ST HOUSTON', 'Houston', '77002', false),
  ('48', '157', 403, '100 MAIN ST', 'Fort Worth', '76102', false),
  ('48', '113', 501, '1 OTHER ST', 'Austin', NULL, false),
  ('48', '113', 502, '9 COORD AVE AUSTIN', 'Austin', NULL, false),
  ('40', '143', 601, '11 STRIP RD', 'Tulsa', NULL, false),
  ('40', '109', 701, '30 DOUBLE AVE EDMOND', 'Edmond', NULL, false),
  ('40', '109', 702, '30 DOUBLE AVE EDMOND', 'Edmond', NULL, false);

INSERT INTO core.parcel_point (state_fips, county_fips, parcel_id, lat, lon, cell_lat, cell_lon)
VALUES ('48', '113', 501, 35.5, -97.5, floor(35.5 * 500)::int, floor(-97.5 * 500)::int);

SELECT ops.standardize_activity(1);
SELECT ops.standardize_activity(2);
SELECT ops.standardize_activity(3);
SELECT ops.standardize_activity(4);
SELECT ops.standardize_activity(5);
SELECT ops.standardize_activity(6);
SELECT ops.standardize_activity(7);

DO $$
DECLARE
  got_parcel bigint;
  got_method text;
  n int;
BEGIN
  SELECT parcel_id, match_method INTO got_parcel, got_method FROM core.activity_record WHERE load_id = 1;
  IF got_parcel IS DISTINCT FROM 101 OR got_method IS DISTINCT FROM 'address_variant' THEN
    RAISE EXCEPTION 'OK city suffix: expected 101 address_variant, got % %', got_parcel, got_method;
  END IF;
  SELECT count(*) INTO n FROM core.event WHERE load_id = 1 AND parcel_id = 101;
  IF n <> 1 THEN RAISE EXCEPTION 'OK city suffix: expected one permit event, got %', n; END IF;

  SELECT parcel_id, match_method INTO got_parcel, got_method FROM core.activity_record WHERE load_id = 2;
  IF got_parcel IS DISTINCT FROM 201 OR got_method IS DISTINCT FROM 'address_exact' THEN
    RAISE EXCEPTION 'null county: expected 201 address_exact, got % %', got_parcel, got_method;
  END IF;
  SELECT count(*) INTO n FROM core.relationship WHERE load_id = 2 AND to_id = 201;
  IF n <> 1 THEN RAISE EXCEPTION 'null county: expected one operates_at link, got %', n; END IF;

  SELECT parcel_id, match_method INTO got_parcel, got_method FROM core.activity_record WHERE load_id = 3;
  IF got_parcel IS NOT NULL OR got_method IS DISTINCT FROM 'ambiguous_address' THEN
    RAISE EXCEPTION 'ambiguous: expected no parcel, got % %', got_parcel, got_method;
  END IF;
  SELECT count(*) INTO n FROM core.relationship WHERE load_id = 3;
  IF n <> 0 THEN RAISE EXCEPTION 'ambiguous: expected no relationship, got %', n; END IF;

  SELECT parcel_id, match_method INTO got_parcel, got_method FROM core.activity_record WHERE load_id = 4;
  IF got_parcel IS DISTINCT FROM 401 OR got_method IS DISTINCT FROM 'address_exact' THEN
    RAISE EXCEPTION 'TX regression: expected 401 address_exact, got % %', got_parcel, got_method;
  END IF;
  SELECT count(*) INTO n FROM core.relationship WHERE load_id = 4 AND to_id = 401;
  IF n <> 1 THEN RAISE EXCEPTION 'TX regression: expected the plain-key parcel, got % links to it', n; END IF;
  SELECT count(*) INTO n FROM core.relationship WHERE load_id = 4 AND to_id <> 401;
  IF n <> 0 THEN RAISE EXCEPTION 'TX regression: a different parcel was linked'; END IF;

  SELECT parcel_id, match_method INTO got_parcel, got_method FROM core.activity_record WHERE load_id = 5;
  IF got_parcel IS DISTINCT FROM 501 OR got_method IS DISTINCT FROM 'coordinates' THEN
    RAISE EXCEPTION 'coordinate: expected 501 coordinates, got % %', got_parcel, got_method;
  END IF;

  SELECT parcel_id, match_method INTO got_parcel, got_method FROM core.activity_record WHERE load_id = 6;
  IF got_parcel IS DISTINCT FROM 601 OR got_method IS DISTINCT FROM 'address_variant' THEN
    RAISE EXCEPTION 'strip city: expected 601 address_variant, got % %', got_parcel, got_method;
  END IF;

  SELECT parcel_id, match_method INTO got_parcel, got_method FROM core.activity_record WHERE load_id = 7;
  IF got_parcel IS NOT NULL OR got_method IS DISTINCT FROM 'ambiguous_address' THEN
    RAISE EXCEPTION 'suffix ambiguous: expected no parcel, got % %', got_parcel, got_method;
  END IF;
END $$;
