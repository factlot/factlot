-- Classification, re-standardize, and restore for activity names. Not applied to the registry.
-- Organisation names below are the reported examples or invented. The two personal names are the
-- synthetic ones the rule must still withhold. No other natural person is named.
--
-- psql -d factlot_org_test -v ON_ERROR_STOP=1 -f supabase/tests/activity_org_names.sql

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
CREATE TABLE ops.action_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  agent_id uuid,
  action text,
  detail jsonb,
  ok boolean,
  at timestamptz DEFAULT now()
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
CREATE UNIQUE INDEX entity_dedupe_uq ON core.entity (name_key, coalesce(jurisdiction, ''), coalesce(registry_id, ''));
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
CREATE UNIQUE INDEX relationship_load_uq ON core.relationship (from_kind, from_id, rel_type, to_kind, to_id, load_id)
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

-- Stand-in for the live parcel rule: a legal form at the end, and no slash or hyphen.
-- The names this migration is for fail that stand-in and have to pass the new rule.
CREATE FUNCTION ops.is_organization_factlot(v text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  SELECT coalesce(v, '') ~* '(LLC|LLP|LP|INC|CORP|LTD|PLLC)\s*$'
     AND position('/' in coalesce(v, '')) = 0
     AND position('-' in coalesce(v, '')) = 0
$$;

CREATE FUNCTION ops.norm_key(v text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  SELECT nullif(btrim(regexp_replace(regexp_replace(upper(coalesce(v, '')), '[^A-Z0-9]+', ' ', 'g'), '\s+', ' ', 'g')), '')
$$;

CREATE FUNCTION ops.addr_variants(a text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  SELECT CASE
           WHEN ops.norm_key(split_part(coalesce(a, ''), ',', 1)) IS NULL THEN '{}'::text[]
           ELSE ARRAY[ops.norm_key(split_part(coalesce(a, ''), ',', 1))]
         END
$$;

CREATE FUNCTION ops.apply_transform(p_source bigint, p_transform text, p_arg text, v text)
RETURNS text
LANGUAGE sql
STABLE
SET search_path TO ''
AS $$
  SELECT CASE p_transform WHEN 'constant' THEN p_arg ELSE nullif(btrim(v), '') END
$$;

CREATE FUNCTION ops.col_value(d jsonb, c text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  SELECT d ->> c
$$;

CREATE FUNCTION ops.to_date(v text)
RETURNS date
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  SELECT CASE WHEN nullif(btrim(v), '') IS NULL THEN NULL ELSE btrim(v)::date END
$$;

CREATE FUNCTION ops.to_num(v text)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  SELECT CASE WHEN nullif(btrim(v), '') IS NULL THEN NULL ELSE btrim(v)::numeric END
$$;

CREATE FUNCTION ops.refresh_parcel_points(p_state text, p_county text, p_limit integer DEFAULT NULL)
RETURNS void
LANGUAGE sql
SET search_path TO ''
AS $$ SELECT NULL::void $$;

\ir ../migrations/20261203221000_activity_org_name_classification.sql

CREATE TEMP TABLE _expect (name text, want boolean);
INSERT INTO _expect (name, want) VALUES
  ('DEVON ENERGY PRODUCTION CO LP / BORNBOOMER 31 PAD 1', true),
  ('XYZ COMPRESSOR STATION', true),
  ('XYZ COMPRESSOR STATION - UNIT 4', true),
  ('LINCOLN ELEMENTARY SCHOOL', true),
  ('EXAMPLE ACADEMY', true),
  ('EXAMPLE ISD', true),
  ('DALLAS LOVE FIELD', true),
  ('AUSTIN BERGSTROM INTERNATIONAL AIRPORT', true),
  ('EXAMPLE O''HARE INTERNATIONAL AIRPORT', true),
  ('CITY OF EDMOND', true),
  ('OKLAHOMA COUNTY', true),
  ('RURAL WATER SYSTEM', true),
  ('SUNSET MHP', true),
  ('LAKESIDE RV PARK', true),
  ('GREEN VALLEY FARMS', true),
  ('OAK ESTATES', true),
  ('CIRCLE R RANCH', true),
  ('HILLTOP DAIRY', true),
  ('PEACH ORCHARD', true),
  ('SMITH FARM', true),
  ('JONES FARMS', true),
  ('EXAMPLE POWER PLANT', true),
  ('EXAMPLE TERMINAL', true),
  ('PORT OF EXAMPLE', true),
  ('WELL 14', true),
  ('LEASE 7', true),
  ('PAD 1', true),
  ('MEMORIAL CLINIC', true),
  ('EXAMPLE TREATMENT FACILITY', true),
  ('FIRST BAPTIST CHURCH', true),
  ('ACME HOLDINGS LLC', true),
  ('DEVON ENERGY PRODUCTION CO LP', true),
  ('EXAMPLE HOLDINGS, L.L.C.', true),
  ('GULF LOGISTICS L.P.', true),
  ('ACME CO', true),
  ('ACME LAW PLLC / PAD 1', true),
  ('EXAMPLE HOSPITAL', true),
  ('NORTH EXAMPLE SCHOOL DISTRICT', true),
  ('JOHN SMITH', false),
  ('MARY A JONES', false),
  ('ROBERT J SMITH', false),
  ('JOHN FIELD', false),
  ('MARY A FIELD', false),
  ('JOHN CHURCH', false),
  ('JOHN PORT', false),
  ('JOHN SMITH 3', false),
  ('SMITH ESTATE', false),
  ('ESTATE OF MARY JONES', false),
  ('JOHN SMITH / ACME HOLDINGS LLC', false),
  ('MARY A JONES - EXAMPLE ACADEMY', false),
  ('JOHN SMITH DBA SMITH FARMS', false),
  ('JOHN SMITH C/O ACME LLC', false);

DO $$
DECLARE
  r record;
  definer boolean;
  public_exec boolean;
  path text;
BEGIN
  FOR r IN SELECT e.name, e.want, ops.is_organization_strict(e.name) AS got FROM _expect e LOOP
    IF r.got IS DISTINCT FROM r.want THEN
      RAISE EXCEPTION 'classify [%]: expected %, got %', r.name, r.want, r.got;
    END IF;
  END LOOP;

  SELECT p.prosecdef, has_function_privilege('public', p.oid, 'execute'), p.proconfig::text
    INTO definer, public_exec, path
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'ops' AND p.proname = 'restore_activity_names';
  IF definer IS NOT TRUE THEN
    RAISE EXCEPTION 'restore_activity_names must be security definer';
  END IF;
  IF public_exec IS NOT FALSE THEN
    RAISE EXCEPTION 'public must not be able to execute restore_activity_names';
  END IF;
  IF path IS NULL OR position('search_path' in path) = 0 THEN
    RAISE EXCEPTION 'restore_activity_names must set search_path, got %', path;
  END IF;
END $$;

INSERT INTO ref.state (state_fips, usps) VALUES ('40', 'OK');
INSERT INTO ops.source (id, slug, status, use_collect, dataset_kind)
VALUES (41, 'test-activity-names', 'approved', 'allowed', 'business_location');
INSERT INTO ops.load (id, status, source_id, state_fips, county_fips)
VALUES (41, 'landed', 41, '40', '109');

INSERT INTO ops.field_map (id, source_id, status, vocab_field, transform, source_column) VALUES
  (1, 41, 'approved', 'org_name', 'copy', 'name'),
  (2, 41, 'approved', 'loc_address', 'copy', 'address'),
  (3, 41, 'approved', 'loc_city', 'copy', 'city'),
  (4, 41, 'approved', 'publisher_record_id', 'copy', 'rec');

-- Rows 1 and 2 were stored as individuals even though the name is a business, and the name is
-- still on the landed row. Rows 5 and 6 already had the name stripped. Parcel 101 is not the
-- street on row 1, so a re-run only keeps it if the previous link is preserved.
INSERT INTO landed.row (state_fips, load_id, row_num, data) VALUES
  ('40', 41, 1, '{"name":"XYZ COMPRESSOR STATION","address":"999 Nowhere Rd","city":"Edmond","rec":"REC-STATION"}'),
  ('40', 41, 2, '{"name":"EXAMPLE ACADEMY","address":"10 Academy Ln","city":"Edmond","rec":"REC-ACADEMY"}'),
  ('40', 41, 3, '{"name":"JOHN SMITH","address":"500 Factlot Ave","city":"Edmond","rec":"REC-PERSON-A"}'),
  ('40', 41, 4, '{"name":"MARY A JONES","address":"500 Factlot Ave","city":"Edmond","rec":"REC-PERSON-B"}'),
  ('40', 41, 5, '{"address":"10 Academy Ln","city":"Edmond","rec":"REC-DAIRY"}'),
  ('40', 41, 6, '{"address":"999 Nowhere Rd","city":"Edmond","rec":"REC-WITHHELD"}');

INSERT INTO search.parcel_search (state_fips, county_fips, parcel_id, address_key, city, zip, retired) VALUES
  ('40', '109', 101, '1 PRESERVE ST', 'Edmond', NULL, false),
  ('40', '109', 202, '10 ACADEMY LN', 'Edmond', NULL, false),
  ('40', '109', 203, '10 ACADEMY LN EDMOND', 'Edmond', NULL, false),
  ('40', '109', 303, '500 FACTLOT AVE', 'Edmond', NULL, false);

INSERT INTO core.activity_record (
  state_fips, county_fips, kind, load_id, row_num, source_id, individual, parcel_id, match_method, match_confidence
) VALUES
  ('40', NULL, 'business_location', 41, 1, 41, true, 101, 'address_exact', 0.80),
  ('40', '109', 'business_location', 41, 2, 41, true, 202, 'address_exact', 0.90),
  ('40', '109', 'business_location', 41, 5, 41, true, 202, 'address_exact', 0.90),
  ('40', '109', 'business_location', 41, 6, 41, true, 101, 'address_exact', 0.80);

SELECT ops.standardize_activity(41);

DO $$
DECLARE
  n int;
  indiv boolean;
  parcel bigint;
  ename text;
  county text;
  method text;
BEGIN
  SELECT individual, parcel_id, county_fips INTO indiv, parcel, county FROM core.activity_record WHERE load_id = 41 AND row_num = 1;
  SELECT e.name INTO ename
    FROM core.activity_record a JOIN core.entity e ON e.id = a.entity_id
   WHERE a.load_id = 41 AND a.row_num = 1;
  IF indiv IS NOT FALSE OR parcel IS DISTINCT FROM 101 OR ename IS DISTINCT FROM 'XYZ COMPRESSOR STATION' THEN
    RAISE EXCEPTION 'station reclassify: expected org on parcel 101, got individual % parcel % name %', indiv, parcel, ename;
  END IF;
  IF btrim(county) IS DISTINCT FROM '109' THEN
    RAISE EXCEPTION 're-run must set county_fips from the load, got %', county;
  END IF;

  SELECT individual, parcel_id, match_method INTO indiv, parcel, method FROM core.activity_record WHERE load_id = 41 AND row_num = 2;
  IF indiv IS NOT FALSE OR parcel IS DISTINCT FROM 202 OR method IS DISTINCT FROM 'address_exact' THEN
    RAISE EXCEPTION 'academy reclassify: plain key must stay on parcel 202, got individual % parcel % method %', indiv, parcel, method;
  END IF;

  SELECT count(*) INTO n FROM core.activity_record
   WHERE load_id = 41 AND row_num IN (3, 4) AND individual IS TRUE AND entity_id IS NULL AND publisher_record_id IS NULL;
  IF n <> 2 THEN
    RAISE EXCEPTION 'personal names must stay individuals with no entity, got %', n;
  END IF;
  SELECT parcel_id INTO parcel FROM core.activity_record WHERE load_id = 41 AND row_num = 3;
  IF parcel IS DISTINCT FROM 303 THEN
    RAISE EXCEPTION 'personal row should still link its parcel, got %', parcel;
  END IF;

  IF exists (SELECT 1 FROM landed.row WHERE load_id = 41 AND row_num IN (3, 4) AND data ? 'name') THEN
    RAISE EXCEPTION 'personal names were left on landed.row';
  END IF;
  IF exists (SELECT 1 FROM core.entity WHERE name ~* 'JOHN SMITH|MARY A JONES') THEN
    RAISE EXCEPTION 'a natural person was stored on an entity';
  END IF;
  IF exists (SELECT 1 FROM core.relationship WHERE load_id = 41 AND detail::text ~* 'JOHN SMITH|MARY A JONES') THEN
    RAISE EXCEPTION 'a natural person was stored on a relationship';
  END IF;

  SELECT individual, parcel_id INTO indiv, parcel FROM core.activity_record WHERE load_id = 41 AND row_num = 6;
  IF indiv IS NOT TRUE OR parcel IS DISTINCT FROM 101 THEN
    RAISE EXCEPTION 'stripped row with no name must stay individual on parcel 101, got individual % parcel %', indiv, parcel;
  END IF;
END $$;

SELECT ops.restore_activity_names(41, '[
  {"publisher_record_id":"REC-DAIRY","restored_trade_name":"HILLTOP DAIRY"},
  {"publisher_record_id":"REC-WITHHELD","restored_trade_name":"JOHN SMITH"},
  {"publisher_record_id":"REC-MISSING","restored_trade_name":"EXAMPLE ACADEMY"}
]'::jsonb, 'test-admin');

DO $$
DECLARE
  indiv boolean;
  parcel bigint;
  rec text;
  ename text;
  no_entity boolean;
  n int;
  logged text;
BEGIN
  SELECT a.individual, a.parcel_id, a.publisher_record_id, e.name
    INTO indiv, parcel, rec, ename
    FROM core.activity_record a
    LEFT JOIN core.entity e ON e.id = a.entity_id
   WHERE a.load_id = 41 AND a.row_num = 5;
  IF indiv IS NOT FALSE OR parcel IS DISTINCT FROM 202 OR rec IS DISTINCT FROM 'REC-DAIRY' OR ename IS DISTINCT FROM 'HILLTOP DAIRY' THEN
    RAISE EXCEPTION 'dairy restore: expected org HILLTOP DAIRY rec REC-DAIRY parcel 202, got individual % parcel % rec % name %',
      indiv, parcel, rec, ename;
  END IF;
  SELECT count(*) INTO n FROM core.relationship r
    JOIN core.entity e ON e.id = r.from_id
   WHERE r.load_id = 41 AND r.to_id = 202 AND e.name = 'HILLTOP DAIRY';
  IF n <> 1 THEN
    RAISE EXCEPTION 'dairy restore: expected one operates_at link, got %', n;
  END IF;

  SELECT a.individual, a.parcel_id, a.entity_id IS NULL
    INTO indiv, parcel, no_entity
    FROM core.activity_record a WHERE a.load_id = 41 AND a.row_num = 6;
  IF indiv IS NOT TRUE OR parcel IS DISTINCT FROM 101 OR no_entity IS NOT TRUE THEN
    RAISE EXCEPTION 'withheld restore must stay individual on parcel 101 with no entity, got individual % parcel % no_entity %',
      indiv, parcel, no_entity;
  END IF;
  IF exists (SELECT 1 FROM core.entity WHERE name ~* 'JOHN SMITH|MARY A JONES') THEN
    RAISE EXCEPTION 'restore stored a natural person';
  END IF;
  SELECT string_agg(detail::text, ' ') INTO logged FROM ops.action_log WHERE action = 'restore_activity_names';
  IF logged ~* 'JOHN SMITH|HILLTOP|DAIRY' THEN
    RAISE EXCEPTION 'action log must not store the restored name';
  END IF;
  IF NOT exists (
    SELECT 1 FROM ops.action_log
     WHERE action = 'restore_activity_names'
       AND detail->>'restored' = '1'
       AND detail->>'withheld_not_organization' = '1'
       AND detail->>'unmatched' = '1'
  ) THEN
    RAISE EXCEPTION 'restore counts: %', logged;
  END IF;
END $$;

-- A second standardize must keep the restored entity and the parcel, and must not bring a person back.
UPDATE ops.load SET status = 'landed', error = NULL WHERE id = 41;
SELECT ops.standardize_activity(41);

DO $$
DECLARE
  indiv boolean;
  parcel bigint;
  ename text;
  addr text;
BEGIN
  SELECT a.individual, a.parcel_id, e.name, a.address_key
    INTO indiv, parcel, ename, addr
    FROM core.activity_record a
    LEFT JOIN core.entity e ON e.id = a.entity_id
   WHERE a.load_id = 41 AND a.row_num = 5;
  IF indiv IS NOT FALSE OR parcel IS DISTINCT FROM 202 OR ename IS DISTINCT FROM 'HILLTOP DAIRY' THEN
    RAISE EXCEPTION 're-standardize dropped the restored dairy: individual % parcel % name %', indiv, parcel, ename;
  END IF;
  IF addr IS DISTINCT FROM '10 ACADEMY LN' THEN
    RAISE EXCEPTION 're-standardize should fill the restored row address from landed data, got %', addr;
  END IF;
  IF NOT exists (
    SELECT 1 FROM core.relationship r
      JOIN core.entity e ON e.id = r.from_id
     WHERE r.load_id = 41 AND r.to_id = 202 AND e.name = 'HILLTOP DAIRY'
  ) THEN
    RAISE EXCEPTION 're-standardize dropped the restored operates_at link';
  END IF;

  SELECT a.individual, a.parcel_id, e.name
    INTO indiv, parcel, ename
    FROM core.activity_record a
    LEFT JOIN core.entity e ON e.id = a.entity_id
   WHERE a.load_id = 41 AND a.row_num = 1;
  IF indiv IS NOT FALSE OR parcel IS DISTINCT FROM 101 OR ename IS DISTINCT FROM 'XYZ COMPRESSOR STATION' THEN
    RAISE EXCEPTION 're-standardize moved the station: individual % parcel % name %', indiv, parcel, ename;
  END IF;

  SELECT individual, parcel_id INTO indiv, parcel FROM core.activity_record WHERE load_id = 41 AND row_num = 3;
  IF indiv IS NOT TRUE OR parcel IS DISTINCT FROM 303 THEN
    RAISE EXCEPTION 're-standardize changed the personal row: individual % parcel %', indiv, parcel;
  END IF;
  IF exists (SELECT 1 FROM core.entity WHERE name ~* 'JOHN SMITH|MARY A JONES') THEN
    RAISE EXCEPTION 're-standardize stored a natural person';
  END IF;
  IF exists (SELECT 1 FROM landed.row WHERE load_id = 41 AND data::text ~* 'JOHN SMITH|MARY A JONES') THEN
    RAISE EXCEPTION 're-standardize put a personal name back on landed.row';
  END IF;
END $$;

-- A null county on this pass must not wipe a county already stored. A county on the row must be written.
INSERT INTO ops.load (id, status, source_id, state_fips, county_fips) VALUES (42, 'landed', 41, '40', NULL);
INSERT INTO ops.field_map (id, source_id, status, vocab_field, transform, source_column) VALUES
  (5, 41, 'approved', 'county_fips', 'copy', 'county'),
  (6, 41, 'approved', 'loc_latitude', 'copy', 'lat'),
  (7, 41, 'approved', 'loc_longitude', 'copy', 'lon'),
  (8, 41, 'approved', 'loc_zip', 'copy', 'zip');
INSERT INTO landed.row (state_fips, load_id, row_num, data) VALUES
  ('40', 42, 1, '{"name":"EXAMPLE TERMINAL","address":"1 Nowhere Rd","city":"Edmond","rec":"REC-KEEP"}'),
  ('40', 42, 2, '{"name":"EXAMPLE HOSPITAL","address":"2 Nowhere Rd","city":"Edmond","county":"143","rec":"REC-SET"}');
INSERT INTO core.activity_record (
  state_fips, county_fips, kind, load_id, row_num, source_id, individual, parcel_id, match_method, match_confidence
) VALUES
  ('40', '201', 'business_location', 42, 1, 41, true, 101, 'address_exact', 0.80),
  ('40', NULL, 'business_location', 42, 2, 41, true, NULL, NULL, NULL);
SELECT ops.standardize_activity(42);

-- City appended to the street links the one live parcel. A null county links only when one parcel
-- in the state matches. A coordinate link is not replaced by a city-suffix key.
INSERT INTO ops.load (id, status, source_id, state_fips, county_fips) VALUES
  (44, 'landed', 41, '40', '109'),
  (45, 'landed', 41, '40', NULL),
  (46, 'landed', 41, '40', NULL),
  (47, 'landed', 41, '48', '113');
INSERT INTO ref.state (state_fips, usps) VALUES ('48', 'TX');
INSERT INTO landed.row (state_fips, load_id, row_num, data) VALUES
  ('40', 44, 1, '{"name":"EXAMPLE TERMINAL","address":"600 Suffix Ave","city":"Edmond","zip":"73034","rec":"REC-SUFFIX"}'),
  ('40', 45, 1, '{"name":"EXAMPLE TERMINAL","address":"10 Example Rd","city":"Tulsa","rec":"REC-STATE"}'),
  ('40', 46, 1, '{"name":"EXAMPLE TERMINAL","address":"20 Shared Rd","city":"Edmond","rec":"REC-AMBIG"}'),
  ('48', 47, 1, '{"name":"EXAMPLE TERMINAL","address":"9 Coord Ave","city":"Austin","lat":"35.5","lon":"-97.5","rec":"REC-COORD"}');
INSERT INTO search.parcel_search (state_fips, county_fips, parcel_id, address_key, city, zip, retired) VALUES
  ('40', '109', 501, '600 SUFFIX AVE EDMOND', 'Edmond', '73034', false),
  ('40', '109', 502, '600 SUFFIX AVE EDMOND', 'Edmond', '73034', true),
  ('40', '143', 601, '10 EXAMPLE RD', 'Tulsa', NULL, false),
  ('40', '109', 701, '20 SHARED RD', NULL, NULL, false),
  ('40', '143', 702, '20 SHARED RD', NULL, NULL, false),
  ('48', '113', 801, '1 OTHER ST', 'Austin', NULL, false),
  ('48', '113', 802, '9 COORD AVE AUSTIN', 'Austin', NULL, false);
INSERT INTO core.parcel_point (state_fips, county_fips, parcel_id, lat, lon, cell_lat, cell_lon)
VALUES ('48', '113', 801, 35.5, -97.5, floor(35.5 * 500)::int, floor(-97.5 * 500)::int);
SELECT ops.standardize_activity(44);
SELECT ops.standardize_activity(45);
SELECT ops.standardize_activity(46);
SELECT ops.standardize_activity(47);

DO $$
DECLARE
  county text;
  parcel bigint;
  method text;
BEGIN
  SELECT county_fips INTO county FROM core.activity_record WHERE load_id = 42 AND row_num = 1;
  IF btrim(county) IS DISTINCT FROM '201' THEN
    RAISE EXCEPTION 'null county on the re-run must keep the stored county, got %', county;
  END IF;
  SELECT county_fips INTO county FROM core.activity_record WHERE load_id = 42 AND row_num = 2;
  IF btrim(county) IS DISTINCT FROM '143' THEN
    RAISE EXCEPTION 're-run must write the row county, got %', county;
  END IF;

  SELECT parcel_id, match_method INTO parcel, method FROM core.activity_record WHERE load_id = 44;
  IF parcel IS DISTINCT FROM 501 OR method IS DISTINCT FROM 'address_variant' THEN
    RAISE EXCEPTION 'city suffix: expected 501 address_variant, got % %', parcel, method;
  END IF;

  SELECT parcel_id, match_method INTO parcel, method FROM core.activity_record WHERE load_id = 45;
  IF parcel IS DISTINCT FROM 601 OR method IS DISTINCT FROM 'address_exact' THEN
    RAISE EXCEPTION 'null county: expected 601 address_exact, got % %', parcel, method;
  END IF;

  SELECT parcel_id, match_method INTO parcel, method FROM core.activity_record WHERE load_id = 46;
  IF parcel IS NOT NULL OR method IS DISTINCT FROM 'ambiguous_address' THEN
    RAISE EXCEPTION 'null county ambiguous: expected no parcel, got % %', parcel, method;
  END IF;

  SELECT parcel_id, match_method INTO parcel, method FROM core.activity_record WHERE load_id = 47;
  IF parcel IS DISTINCT FROM 801 OR method IS DISTINCT FROM 'coordinates' THEN
    RAISE EXCEPTION 'coordinate link must not be replaced by a city suffix, got % %', parcel, method;
  END IF;
END $$;
