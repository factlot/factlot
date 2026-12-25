-- Scratch check for ops.apply_transform to_date formats. Not the registry database.
\set ON_ERROR_STOP on

DROP SCHEMA IF EXISTS ops CASCADE;
CREATE SCHEMA ops;

CREATE TABLE ops.code_map (
  source_id bigint,
  code_list text,
  status text,
  match text,
  local_code text,
  national_code text
);

CREATE FUNCTION ops.to_num(v text)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  SELECT CASE WHEN c ~ '^-?[0-9]+(\.[0-9]+)?$' THEN c::numeric END
    FROM (SELECT regexp_replace(coalesce(v, ''), '[$,\s]', '', 'g') AS c) x
$$;

-- The live parser. A month name is not one of its formats, so a to_date transform with no
-- arg must still return null for 'April 13, 2018'.
CREATE FUNCTION ops.to_date(v text)
RETURNS date
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO ''
AS $$
declare s text := btrim(coalesce(v, '')); d date;
begin
  if s ~ '^\d{4}-\d{2}-\d{2}' then
    d := substr(s, 1, 10)::date; if extract(year from d) <= 1901 then return null; end if; return d;
  elsif s ~ '^\d{1,2}/\d{1,2}/\d{4}' then
    d := to_date(substring(s from '^\d{1,2}/\d{1,2}/\d{4}'), 'MM/DD/YYYY'); if extract(year from d) <= 1901 then return null; end if; return d;
  elsif s ~ '^\d{1,2}-\d{1,2}-\d{4}$' then
    d := to_date(s, 'MM-DD-YYYY'); if extract(year from d) <= 1901 then return null; end if; return d;
  elsif s ~ '^\d{8}$' then
    begin
      d := to_date(s, 'YYYYMMDD');
      if extract(year from d) between 1902 and 2100 then return d; end if;
    exception when others then null;
    end;
    d := to_date(s, 'MMDDYYYY');
    if extract(year from d) <= 1901 or extract(year from d) > 2100 then return null; end if;
    return d;
  end if;
  return null;
exception when others then return null;
end $$;

\ir ../migrations/20261203225000_apply_transform_to_date_arg.sql

DO $$
DECLARE
  got text;
BEGIN
  got := ops.apply_transform(0, 'to_date', 'Month FMDD, YYYY', 'April 13, 2018');
  IF got IS DISTINCT FROM '2018-04-13' THEN
    RAISE EXCEPTION 'April 13, 2018: expected 2018-04-13, got %', got;
  END IF;

  got := ops.apply_transform(0, 'to_date', 'Month FMDD, YYYY', 'September 3, 2024');
  IF got IS DISTINCT FROM '2024-09-03' THEN
    RAISE EXCEPTION 'September 3, 2024: expected 2024-09-03, got %', got;
  END IF;

  got := ops.apply_transform(0, 'to_date', 'Month FMDD, YYYY', 'not a date');
  IF got IS NOT NULL THEN
    RAISE EXCEPTION 'bad value must be null, got %', got;
  END IF;

  got := ops.apply_transform(0, 'to_date', 'NOTAFMT', 'April 13, 2018');
  IF got IS NOT NULL THEN
    RAISE EXCEPTION 'bad format must be null, got %', got;
  END IF;

  got := ops.apply_transform(0, 'to_date', NULL, '2018-04-13');
  IF got IS DISTINCT FROM '2018-04-13' THEN
    RAISE EXCEPTION 'no arg must still parse ISO, got %', got;
  END IF;

  got := ops.apply_transform(0, 'to_date', NULL, 'April 13, 2018');
  IF got IS NOT NULL THEN
    RAISE EXCEPTION 'no arg must not parse a month name, got %', got;
  END IF;

  got := ops.apply_transform(0, 'to_date', 'MM/DD/YY', '4/13/18');
  IF got IS DISTINCT FROM '2018-04-13' THEN
    RAISE EXCEPTION 'MM/DD/YY: expected 2018-04-13, got %', got;
  END IF;

  got := ops.apply_transform(0, 'to_date', 'MM/DD/YY', '13/04/18');
  IF got IS NOT NULL THEN
    RAISE EXCEPTION 'MM/DD/YY bad value must be null, got %', got;
  END IF;
END $$;
