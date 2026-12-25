-- Proposed migration. Not applied by this pull request.
--
-- ops.apply_transform treated a to_date format as special only when the arg was exactly
-- 'MM/DD/YY'. Every other arg, including 'Month FMDD, YYYY', fell through to ops.to_date,
-- which parses ISO, MM/DD/YYYY, MM-DD-YYYY, and 8-digit dates and returns null for a month
-- name. 'April 13, 2018' and 'September 3, 2024' became null.
--
-- A to_date transform with a non-empty arg now calls ops.to_date_fmt. That function still
-- handles 'MM/DD/YY' as before, including the two-digit century rule. Any other format is
-- Postgres to_date with that format. A value or a format it cannot parse returns null
-- instead of raising. A blank arg still calls ops.to_date.

CREATE OR REPLACE FUNCTION ops.to_date_fmt(v text, fmt text)
 RETURNS date
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare s text := btrim(coalesce(v, '')); d date;
begin
  if fmt = 'MM/DD/YY' then
    if s !~ '^\d{1,2}/\d{1,2}/\d{2}$' then return ops.to_date(v); end if;
    d := to_date(s, 'MM/DD/YY');
    -- a two-digit year read into the future (beyond next year) belongs to the previous century
    if d > current_date + 366 then d := (d - interval '100 years')::date; end if;
    if extract(year from d) <= 1901 then return null; end if;
    return d;
  end if;
  if nullif(btrim(fmt), '') is not null then
    d := to_date(s, fmt);
    -- Postgres turns an unmatched template into year 1 BC instead of raising.
    if d is null or extract(year from d) <= 1901 then return null; end if;
    return d;
  end if;
  return ops.to_date(v);
exception when others then return null;
end $function$;

CREATE OR REPLACE FUNCTION ops.apply_transform(p_source bigint, p_transform text, p_arg text, v text)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select case p_transform
    when 'copy' then case
        when p_arg ~ '^right:[0-9]+$' then nullif(right(btrim(v), split_part(p_arg, ':', 2)::int), '')
        when p_arg ~ '^left:[0-9]+$' then nullif(left(btrim(v), split_part(p_arg, ':', 2)::int), '')
        when p_arg ~ '^mid:[0-9]+:[0-9]+$' then nullif(substr(btrim(v), split_part(p_arg, ':', 2)::int, split_part(p_arg, ':', 3)::int), '')
        else nullif(btrim(v), '') end
    when 'upper' then nullif(upper(btrim(v)), '')
    when 'to_integer' then case when p_arg = 'null_if_zero' then nullif(round(ops.to_num(v))::bigint, 0)::text
                                else round(ops.to_num(v))::bigint::text end
    when 'to_numeric' then case when p_arg = 'null_if_zero' then nullif(ops.to_num(v), 0)::text
                                else ops.to_num(v)::text end
    when 'to_date' then case when nullif(btrim(p_arg), '') is not null then ops.to_date_fmt(v, p_arg)::text
                             else ops.to_date(v)::text end
    when 'acres_to_sf' then case when p_arg = 'null_if_zero' then nullif(round(ops.to_num(v) * 43560), 0)::text
                                 else round(ops.to_num(v) * 43560)::text end
    when 'multiply' then case when p_arg ~ ';\s*null_if_zero\s*$'
                                then nullif(ops.to_num(v) * ops.to_num(split_part(p_arg, ';', 1)), 0)::text
                              else (ops.to_num(v) * ops.to_num(p_arg))::text end
    when 'constant' then p_arg
    when 'code' then case when nullif(btrim(v), '') is null then null else coalesce(
        (select m.national_code from ops.code_map m
          where m.source_id = p_source and m.code_list = p_arg and m.status = 'approved'
            and m.match = 'exact' and m.local_code = btrim(v)),
        (select m.national_code from ops.code_map m
          where m.source_id = p_source and m.code_list = p_arg and m.status = 'approved'
            and m.match = 'prefix' and left(btrim(v), length(m.local_code)) = m.local_code
          order by length(m.local_code) desc limit 1),
        'unclassified') end
  end
$function$;
