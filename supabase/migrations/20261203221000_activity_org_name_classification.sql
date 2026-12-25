-- Proposed migration. Not applied by this pull request.
--
-- ops.standardize_activity strips org_name and trade_name from landed.row when
-- ops.is_organization_strict says the coalesced name is a natural person. The live rule
-- (ops.is_organization_factlot) returns false for a slash or a hyphen, and it only accepts a
-- legal form at the end of the string. Business names were stored as individuals and the
-- name was removed: 'DEVON ENERGY PRODUCTION CO LP / BORNBOOMER 31 PAD 1', EPA facility names
-- ('XYZ COMPRESSOR STATION'), school names, and airport names. A name that ends in FARMS,
-- ESTATES, RANCH, or a similar word is a business.
--
-- This replaces ops.is_organization_strict and ops.standardize_activity. The activity function
-- is the live one as of 2026-12-03 (Supabase project czmyqwkauymguoznzpzr), plus the null-county
-- search and the city-suffix pass from the other open pull request that edits this function,
-- plus the organisation-name changes below. Applying this file after that migration keeps both:
-- this body already contains that matcher's county rule and city-suffix pass. It does not change
-- tables or dataset_kind.
--
-- A plain two-token name ('JOHN SMITH') and a three-token name with a middle initial
-- ('MARY A JONES') stay individuals. A natural person is not written onto an entity.
-- Persons stay unmarked as organisations: individual = true, entity_id null, and the name
-- columns removed from landed.row. This migration does not put a person name back.
--
-- After it is applied, re-standardize a load that is already standardized. Rows whose name
-- is still in landed.row are classified again. A parcel already stored is kept when this
-- pass does not find one. A name that was stripped stays stripped; use
-- ops.restore_activity_names for those rows.
--
--   update ops.load set status = 'landed', error = null
--    where id = :load_id and status = 'standardized';
--   select ops.standardize_activity(:load_id);
--
-- Restore business names that were stripped (admin, as the database owner):
--
--   select ops.restore_activity_names(
--     :load_id,
--     '[{"publisher_record_id":"REC-1","restored_trade_name":"HILLTOP DAIRY"}]'::jsonb,
--     :who);

-- Fold a name to tokens. Slashes, hyphens and other punctuation become spaces so a legal
-- form before a separator is still a token. A bare "L P" is not rewritten to LP unless the
-- source wrote "L.P.": a roll uses "L P" for a person's initials.
CREATE OR REPLACE FUNCTION ops.activity_name_folded(v text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO ''
AS $function$
declare
  raw text;
  s text;
begin
  raw := upper(coalesce(v, ''));
  s := regexp_replace(raw, '[''’‘`´]', '', 'g');
  s := regexp_replace(s, '[^A-Z0-9]+', ' ', 'g');
  s := btrim(regexp_replace(s, '\s+', ' ', 'g'));
  s := regexp_replace(s, '\yLIMITED LIABILITY COMPANY\y', 'LLC', 'g');
  s := regexp_replace(s, '\yLIMITED LIABILITY PARTNERSHIP\y', 'LLP', 'g');
  s := regexp_replace(s, '\yLIMITED PARTNERSHIP\y', 'LP', 'g');
  s := regexp_replace(s, '\yL L L P\y', 'LLLP', 'g');
  s := regexp_replace(s, '\yP L L C\y', 'PLLC', 'g');
  s := regexp_replace(s, '\yP L L P\y', 'PLLP', 'g');
  s := regexp_replace(s, '\yL L C\y', 'LLC', 'g');
  s := regexp_replace(s, '\yL L P\y', 'LLP', 'g');
  if raw ~ '\yL\s*\.\s*P\y' then
    s := regexp_replace(s, '\yL P\y', 'LP', 'g');
  end if;
  s := regexp_replace(s, '\yINCORPORATED\y', 'INC', 'g');
  s := regexp_replace(s, '\yCORPORATION\y', 'CORP', 'g');
  s := regexp_replace(s, '\yCOMPANY\y', 'CO', 'g');
  s := regexp_replace(s, '\yLIMITED\y', 'LTD', 'g');
  return nullif(btrim(regexp_replace(s, '\s+', ' ', 'g')), '');
end
$function$;

REVOKE ALL ON FUNCTION ops.activity_name_folded(text) FROM PUBLIC;

-- True when the name is an organisation and may be stored. False withholds it (a natural
-- person, or a string that still contains one). ops.is_organization_factlot stays the parcel
-- owner rule; this function is what ops.standardize_activity calls.
CREATE OR REPLACE FUNCTION ops.is_organization_strict(v text)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO ''
AS $function$
declare
  raw text;
  piece text;
  folded text;
  whole text;
  gen text;
  n int;
  person boolean;
  -- Legal forms, facility words, and farm words. These are organisations even in a short name.
  -- FIELD, CHURCH, PORT, WELL and PLANT are not in this list: each is also a surname, and a
  -- plain two-token or middle-initial name that ends in one stays a person.
  strong constant text := '\y(LLC|LLP|LLLP|PLLC|PLLP|INC|CORP|LTD|PLC|PC|PA|LC|GP|CO|LP|STATION|FACILITY|FACILITIES|PAD|UNIT|LEASE|TERMINAL|SCHOOL|ACADEMY|DISTRICT|AIRPORT|AIRPORTS|HOSPITAL|CLINIC|MHP|COMPRESSOR|ELEMENTARY|COLLEGE|UNIVERSITY|AUTHORITY|ISD|FARMS|FARM|ESTATES|RANCH|RANCHES|DAIRY|DAIRIES|ORCHARD|ORCHARDS|VINEYARD|VINEYARDS|FARMSTEAD|HOMESTEAD|ACRES|PLANTATION|NURSERY)\y';
  phrase constant text := '\yCITY OF\y|\yCOUNTY\y|\yWATER SYSTEM\y|\yRV PARK\y|\yMOBILE HOME\y|\yPORT OF\y|\yPOWER PLANT\y';
begin
  if v is null or btrim(v) = '' or length(v) > 300 then
    return false;
  end if;
  -- A name the parcel rule already accepts is an organisation here too.
  if ops.is_organization_factlot(v) then
    return true;
  end if;

  raw := upper(v);
  -- Care-of, an estate, a trustee, or a DBA: a natural person is in the string. Do not store it,
  -- even when a company word follows ("JOHN SMITH DBA SMITH FARMS", "JOHN SMITH C/O ACME LLC").
  if raw ~ '(\yC\s*/\s*O\y|\yC\s+O\y|\yCARE OF\y|\yATTN\y|\yATTENTION\y|\yF\s*/\s*B\s*/\s*O\y|\yFBO\y|%|\yU\s*/\s*W\y|\yESTATE OF\y|\yEST OF\y|\yHEIRS?\y|\yDECEASED\y|\yTRUSTEES?\y|\yTTEE\y|\yET UX\y|\yET VIR\y|\yDBA\y|\yD\s*/\s*B\s*/\s*A\y)' then
    return false;
  end if;

  whole := ops.activity_name_folded(raw);
  if whole is null then
    return false;
  end if;

  -- A slash or a spaced hyphen joins pieces ("CO LP / PAD 1", "STATION - UNIT 4"). If any piece
  -- is only a personal name, withhold the whole string so the person is not stored beside the
  -- business ("JOHN SMITH / ACME LLC").
  for piece in
    select btrim(x) from regexp_split_to_table(raw, '/|\s+-\s+') as t(x)
  loop
    if piece is null or piece = '' then
      continue;
    end if;
    folded := ops.activity_name_folded(piece);
    person := false;
    if folded is not null and folded !~ '[0-9]' and folded !~ strong and folded !~ phrase then
      if folded ~ '^[A-Z]{2,} [A-Z]{2,}$' or folded ~ '^[A-Z]{2,} [A-Z] [A-Z]{2,}$' then
        person := true;
      elsif folded ~ '^[A-Z]{2,} [A-Z]{2,} [A-Z]{2,}$'
            and folded !~ '\y(FIELD|CHURCH|WELL|PLANT)$'
            and folded !~ '\yPORT\y' then
        person := true;
      end if;
    end if;
    if person then
      return false;
    end if;
  end loop;

  if whole ~ strong or whole ~ phrase then
    return true;
  end if;
  -- "N.A." is a bank. A bare "NA" is not: it is two letters a roll can use for a person.
  if raw ~ '\yN\s*\.\s*A\y' then
    return true;
  end if;

  if whole ~ '[0-9]' then
    gen := regexp_replace(whole, ' (JR|SR|II|III|IV|V|2ND|3RD|4TH|[234])$', '');
    if gen <> whole
       and gen !~ '[0-9]'
       and gen !~ strong
       and gen !~ phrase
       and (gen ~ '^[A-Z]{2,} [A-Z]{2,}$' or gen ~ '^[A-Z]{2,} [A-Z] [A-Z]{2,}$') then
      return false;
    end if;
    return true;
  end if;

  n := coalesce(array_length(string_to_array(whole, ' '), 1), 0);
  -- Airport and church names of three or more words ("DALLAS LOVE FIELD", "FIRST BAPTIST CHURCH").
  -- "JOHN FIELD" and "MARY A FIELD" stay persons.
  if n >= 3 and whole ~ '\y(FIELD|CHURCH|WELL|PLANT)$' and whole !~ '^[A-Z]{2,} [A-Z] [A-Z]{2,}$' then
    return true;
  end if;
  if whole ~ '\yPORT\y' and not (whole ~ '\yPORT$' and (whole ~ '^[A-Z]{2,} PORT$' or whole ~ '^[A-Z]{2,} [A-Z] PORT$')) then
    return true;
  end if;

  return false;
end
$function$;

REVOKE ALL ON FUNCTION ops.is_organization_strict(text) FROM PUBLIC;

-- Admin-only. Applies a list of (publisher_record_id, restored_trade_name) to one activity
-- load. The publisher id is read from landed.row (it is not one of the columns standardize
-- strips) or from the activity row when that still has it. A name this rule does not accept
-- is not written, anywhere. Does not change ops.load.status and does not put the name back
-- into landed.row.
CREATE OR REPLACE FUNCTION ops.restore_activity_names(p_load bigint, p_rows jsonb, p_by text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  l ops.load;
  src ops.source;
  usps text;
  n_in int := 0;
  n_matched int := 0;
  n_restored int := 0;
  n_withheld int := 0;
  n_unmatched int := 0;
  n_no_activity int := 0;
  n_rel int := 0;
begin
  if coalesce(btrim(p_by), '') = '' then
    raise exception 'name who is restoring (p_by)';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'p_rows must be a json array of publisher_record_id and restored_trade_name';
  end if;
  if jsonb_array_length(p_rows) > 10000 then
    raise exception 'restore list is limited to 10000 rows';
  end if;

  select * into l from ops.load where id = p_load for update;
  if not found then
    raise exception 'load % not found', p_load;
  end if;
  select * into src from ops.source where id = l.source_id;
  if src.dataset_kind not in ('business_location', 'permit') then
    raise exception 'load % is not an activity load', p_load;
  end if;
  select s.usps into usps from ref.state s where s.state_fips = l.state_fips;

  create temp table _restore_in on commit drop as
  select t.ord::int as ord,
         nullif(btrim(t.item->>'publisher_record_id'), '') as publisher_record_id,
         nullif(btrim(t.item->>'restored_trade_name'), '') as restored_trade_name
    from jsonb_array_elements(p_rows) with ordinality as t(item, ord);
  if exists (select 1 from _restore_in where publisher_record_id is null or restored_trade_name is null) then
    raise exception 'each restore row needs publisher_record_id and restored_trade_name';
  end if;
  select count(*) into n_in from _restore_in;

  create temp table _restore_hit on commit drop as
  select distinct on (i.publisher_record_id)
         i.ord, i.publisher_record_id, i.restored_trade_name, q.row_num,
         ops.is_organization_strict(i.restored_trade_name) as ok
    from _restore_in i
    join (
      select r.row_num,
             ops.apply_transform(l.source_id, m.transform, m.transform_arg, ops.col_value(r.data, m.source_column)) as rec_id
        from landed.row r
        join ops.field_map m
          on m.source_id = l.source_id and m.status = 'approved' and m.vocab_field = 'publisher_record_id'
         and position('+' in m.source_column) = 0
       where r.state_fips = l.state_fips and r.load_id = p_load
      union
      select a.row_num, a.publisher_record_id
        from core.activity_record a
       where a.state_fips = l.state_fips and a.load_id = p_load and a.publisher_record_id is not null
    ) q on q.rec_id = i.publisher_record_id
   order by i.publisher_record_id, i.ord, q.row_num;

  select count(*) into n_matched from _restore_hit;
  n_unmatched := n_in - n_matched;
  select count(*) filter (where not ok) into n_withheld from _restore_hit;
  select count(*) into n_no_activity
    from _restore_hit h
   where h.ok
     and not exists (
       select 1 from core.activity_record a
        where a.state_fips = l.state_fips and a.load_id = p_load and a.row_num = h.row_num);

  insert into core.entity (name, name_key, jurisdiction, registry_id, kind, created_load)
  select distinct on (ops.norm_key(h.restored_trade_name))
         h.restored_trade_name, ops.norm_key(h.restored_trade_name), usps, null, 'organisation', p_load
    from _restore_hit h
   where h.ok and ops.norm_key(h.restored_trade_name) is not null
   order by ops.norm_key(h.restored_trade_name), h.ord
  on conflict (name_key, coalesce(jurisdiction, ''), coalesce(registry_id, '')) do nothing;

  update core.activity_record a
     set individual = false,
         entity_id = e.id,
         publisher_record_id = h.publisher_record_id,
         recorded_at = now()
    from _restore_hit h
    join core.entity e
      on e.name_key = ops.norm_key(h.restored_trade_name)
     and coalesce(e.jurisdiction, '') = coalesce(usps, '')
     and coalesce(e.registry_id, '') = ''
   where h.ok
     and a.state_fips = l.state_fips and a.load_id = p_load and a.row_num = h.row_num;
  get diagnostics n_restored = row_count;

  if src.dataset_kind = 'business_location' then
    insert into core.relationship (from_kind, from_state, from_id, rel_type, to_kind, to_state, to_id, valid_from, valid_to, load_id, row_num, source_id, detail)
    select 'entity', null, a.entity_id, 'operates_at', 'parcel', l.state_fips, a.parcel_id,
           a.issued_on, a.expires_on, p_load, a.row_num, l.source_id,
           jsonb_strip_nulls(jsonb_build_object(
             'trade_name', h.restored_trade_name,
             'match_method', a.match_method,
             'match_confidence', a.match_confidence,
             'outlets', 1))
      from _restore_hit h
      join core.activity_record a
        on a.state_fips = l.state_fips and a.load_id = p_load and a.row_num = h.row_num
     where h.ok and a.entity_id is not null and a.parcel_id is not null
    on conflict (from_kind, from_id, rel_type, to_kind, to_id, load_id) where load_id is not null
    do update set detail = excluded.detail, row_num = excluded.row_num, recorded_at = now();
    get diagnostics n_rel = row_count;
  end if;

  insert into ops.action_log (agent_id, action, detail)
  values (null, 'restore_activity_names', jsonb_build_object(
    'load_id', p_load, 'by', btrim(p_by), 'submitted', n_in, 'matched', n_matched,
    'restored', n_restored, 'withheld_not_organization', n_withheld, 'unmatched', n_unmatched,
    'no_activity_record', n_no_activity, 'relationships_written', n_rel));

  return jsonb_build_object(
    'load_id', p_load, 'submitted', n_in, 'matched', n_matched, 'restored', n_restored,
    'withheld_not_organization', n_withheld, 'unmatched', n_unmatched,
    'no_activity_record', n_no_activity, 'relationships_written', n_rel);
end
$function$;

REVOKE ALL ON FUNCTION ops.restore_activity_names(bigint, jsonb, text) FROM PUBLIC;

-- activity_org_names_20261203: reclassify from the name when it is still present, and keep a
-- parcel already stored when this pass does not find one. The address matcher includes the
-- null-county search and the city-suffix pass. A re-run writes county_fips, and keeps the
-- stored county when this pass has none.
CREATE OR REPLACE FUNCTION ops.standardize_activity(p_load bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  l ops.load; src ops.source; usps text; cols text[];
  n_rows int; n_ind int; n_matched int; n_ambig int; n_unmatched int; n_coord int; n_ent int := 0; n_rel int := 0; n_ev int := 0; n_noissue int := 0;
  result jsonb;
begin
  select * into l from ops.load where id = p_load for update;
  if not found then raise exception 'load % not found', p_load; end if;
  if l.status not in ('landed','failed') then raise exception 'load % has status %, expected landed', p_load, l.status; end if;
  select * into src from ops.source where id = l.source_id;
  if src.status <> 'approved' or src.use_collect <> 'allowed' then raise exception 'source % is not approved for collection', src.slug; end if;
  if src.dataset_kind not in ('business_location','permit') then raise exception 'source % is a property roll', src.slug; end if;
  select s.usps into usps from ref.state s where s.state_fips = l.state_fips;

  create temp table _astd on commit drop as
  select r.row_num, m.vocab_field as field, m.id as mid,
         ops.apply_transform(l.source_id, m.transform, m.transform_arg, ops.col_value(r.data, m.source_column)) as value
    from landed.row r
    join ops.field_map m on m.source_id = l.source_id and m.status = 'approved'
     and m.vocab_field in ('county_fips','org_name','trade_name','activity_type','activity_status','issue_date','expiry_date','work_description','work_value',
                           'loc_address','loc_unit','loc_city','loc_zip','loc_latitude','loc_longitude','publisher_record_id','publisher_org_id')
   where r.state_fips = l.state_fips and r.load_id = p_load;
  create temp table _aval on commit drop as
  select distinct on (row_num, field) row_num, field, value from _astd where value is not null order by row_num, field, mid;

  -- activity_org_names_20261203: a name still on the row is classified with the current rule,
  -- including a row an earlier run marked individual. A stripped name has nothing to classify;
  -- the stored individual flag is kept, so a person stays a person and a restored organisation
  -- stays one.
  create temp table _arow on commit drop as
  select w.*,
         case
           when w.nm is not null then not ops.is_organization_strict(w.nm)
           else coalesce(prev.individual, false)
         end as individual
    from (select x.row_num,
                 coalesce(lpad(max(x.value) filter (where x.field = 'county_fips'), 3, '0'), l.county_fips)::char(3) as county,
                 coalesce(max(x.value) filter (where x.field = 'org_name'), max(x.value) filter (where x.field = 'trade_name')) as nm,
                 max(x.value) filter (where x.field = 'trade_name') as trade,
                 max(x.value) filter (where x.field = 'activity_type') as atype,
                 max(x.value) filter (where x.field = 'activity_status') as astatus,
                 ops.to_date(max(x.value) filter (where x.field = 'issue_date')) as issued,
                 ops.to_date(max(x.value) filter (where x.field = 'expiry_date')) as expires,
                 left(max(x.value) filter (where x.field = 'work_description'), 300) as wdesc,
                 ops.to_num(max(x.value) filter (where x.field = 'work_value')) as wvalue,
                 max(x.value) filter (where x.field = 'loc_address') as addr,
                 max(x.value) filter (where x.field = 'loc_unit') as unit,
                 ops.norm_key(max(x.value) filter (where x.field = 'loc_city')) as city_key,
                 nullif(left(regexp_replace(coalesce(max(x.value) filter (where x.field = 'loc_zip'), ''), '[^0-9]', '', 'g'), 5), '') as zip5,
                 ops.to_num(max(x.value) filter (where x.field = 'loc_latitude')) as lat,
                 ops.to_num(max(x.value) filter (where x.field = 'loc_longitude')) as lon,
                 max(x.value) filter (where x.field = 'publisher_record_id') as rec_id,
                 max(x.value) filter (where x.field = 'publisher_org_id') as org_id
            from _aval x group by x.row_num) w
    left join core.activity_record prev
      on prev.state_fips = l.state_fips and prev.load_id = p_load and prev.row_num = w.row_num;
  select count(*), count(*) filter (where individual) into n_rows, n_ind from _arow;

  create temp table _akey on commit drop as
  select a.row_num, v.k, v.o::int as ord from _arow a cross join lateral unnest(ops.addr_variants(a.addr)) with ordinality v(k, o)
   where a.addr is not null;
  create temp table _cand on commit drop as
  select a.row_num, ps.parcel_id, min(k.ord) as ord,
         bool_or(a.zip5 is not null and ps.zip is not null) as zip_known,
         bool_or(a.zip5 is null and a.city_key is not null and ps.city is not null) as city_known
    from _akey k
    join _arow a on a.row_num = k.row_num
    join search.parcel_search ps on ps.state_fips = l.state_fips and ps.address_key = k.k
   where (a.county is null or ps.county_fips = a.county) and not ps.retired
     and (a.zip5 is null or ps.zip is null or left(regexp_replace(ps.zip, '[^0-9]', '', 'g'), 5) = a.zip5)
     and (a.zip5 is not null or a.city_key is null or ps.city is null or ops.norm_key(ps.city) = a.city_key)
   group by a.row_num, ps.parcel_id;
  create temp table _amatch on commit drop as
  select row_num, count(*)::int as n,
         case when count(*) = 1 then min(parcel_id) end as parcel_id,
         case when count(*) = 1 then (case when min(ord) <= 2 then 'address_exact' else 'address_variant' end) else 'ambiguous_address' end as method,
         case when count(*) = 1 then round((case when bool_or(zip_known) then 0.95 when bool_or(city_known) then 0.90 else 0.80 end) - (case when min(ord) <= 2 then 0 else 0.05 end), 2) end as conf
    from _cand group by row_num;

  create temp table _cmatch on commit drop as
  select null::int as row_num, null::bigint as parcel_id, null::text as method, null::numeric as conf where false;
  if exists (select 1 from _arow a where a.lat is not null and a.lon is not null and not exists (select 1 from _amatch m where m.row_num = a.row_num and m.parcel_id is not null)) then
    perform ops.refresh_parcel_points(l.state_fips, (select county from _arow where county is not null limit 1));
    insert into _cmatch
    select q.row_num, case when count(*) = 1 then min(q.parcel_id) end,
           case when count(*) = 1 then 'coordinates' else 'ambiguous_coordinates' end,
           case when count(*) = 1 then (case when min(q.d) <= 20 then 0.75 else 0.60 end) end
      from (select a.row_num, pp.parcel_id,
                   6371000 * 2 * asin(sqrt(power(sin(radians(pp.lat - a.lat) / 2), 2) + cos(radians(a.lat)) * cos(radians(pp.lat)) * power(sin(radians(pp.lon - a.lon) / 2), 2))) as d
              from _arow a
              join core.parcel_point pp on pp.state_fips = l.state_fips and pp.county_fips = a.county
               and pp.cell_lat between floor(a.lat * 500)::int - 1 and floor(a.lat * 500)::int + 1
               and pp.cell_lon between floor(a.lon * 500)::int - 1 and floor(a.lon * 500)::int + 1
             where a.lat is not null and a.lon is not null
               and not exists (select 1 from _amatch m where m.row_num = a.row_num and m.parcel_id is not null)) q
     where q.d <= 50
     group by q.row_num;
  end if;

  -- City suffix is a second pass. A row that already has a plain-key candidate, including an
  -- ambiguous one, keeps that result, and a coordinate link is left in place. The other form of
  -- the key (city appended, or a trailing city removed) is tried only when both of those missed.
  insert into _amatch (row_num, n, parcel_id, method, conf)
  select g.row_num, g.n,
         case when g.n = 1 then g.parcel_id end,
         case when g.n = 1 then 'address_variant' else 'ambiguous_address' end,
         case when g.n = 1 then g.conf end
    from (
      select s.row_num, count(*)::int as n, min(s.parcel_id) as parcel_id,
             round((case when bool_or(s.zip_known) then 0.95 when bool_or(s.city_known) then 0.90 else 0.80 end) - 0.05, 2) as conf
        from (
          select a.row_num, ps.parcel_id,
                 bool_or(a.zip5 is not null and ps.zip is not null) as zip_known,
                 bool_or(a.zip5 is null and a.city_key is not null and ps.city is not null) as city_known
            from _akey k
            join _arow a on a.row_num = k.row_num
            join lateral (
              select case
                       when a.city_key is not null
                        and length(k.k) > length(a.city_key) + 1
                        and right(k.k, length(a.city_key) + 1) = ' ' || a.city_key
                         then left(k.k, length(k.k) - length(a.city_key) - 1)
                       when a.city_key is not null
                         then k.k || ' ' || a.city_key
                     end as alt
            ) alt on alt.alt is not null and alt.alt <> k.k
            join search.parcel_search ps
              on ps.state_fips = l.state_fips and ps.address_key = alt.alt
           where (a.county is null or ps.county_fips = a.county) and not ps.retired
             and (a.zip5 is null or ps.zip is null or left(regexp_replace(ps.zip, '[^0-9]', '', 'g'), 5) = a.zip5)
             and (a.zip5 is not null or a.city_key is null or ps.city is null or ops.norm_key(ps.city) = a.city_key)
             and not exists (select 1 from _cand c where c.row_num = a.row_num)
             and not exists (select 1 from _cmatch c where c.row_num = a.row_num and c.parcel_id is not null)
           group by a.row_num, ps.parcel_id
        ) s
       group by s.row_num
    ) g;

  -- activity_org_names_20261203: a parcel already on the activity row is kept when this pass
  -- finds none. A new unique match still replaces it.
  create temp table _final on commit drop as
  select a.row_num,
         coalesce(m.parcel_id, c.parcel_id, prev.parcel_id) as parcel_id,
         case when m.parcel_id is not null then m.method when c.parcel_id is not null then c.method
              when prev.parcel_id is not null then prev.match_method
              when m.row_num is not null then m.method when c.row_num is not null then c.method else 'unmatched' end as method,
         case when m.parcel_id is not null then m.conf when c.parcel_id is not null then c.conf
              when prev.parcel_id is not null then prev.match_confidence else coalesce(m.conf, c.conf) end as conf
    from _arow a
    left join _amatch m on m.row_num = a.row_num
    left join _cmatch c on c.row_num = a.row_num
    left join core.activity_record prev
      on prev.state_fips = l.state_fips and prev.load_id = p_load and prev.row_num = a.row_num;
  select count(*) filter (where parcel_id is not null), count(*) filter (where method like 'ambiguous%'),
         count(*) filter (where parcel_id is null and method not like 'ambiguous%'), count(*) filter (where method = 'coordinates')
    into n_matched, n_ambig, n_unmatched, n_coord from _final;

  insert into core.entity (name, name_key, jurisdiction, registry_id, kind, created_load)
  select distinct on (q.k, coalesce(q.rid, '')) q.nm, q.k, usps, q.rid, 'organisation', p_load
    from (select a.nm, ops.norm_key(a.nm) as k, a.org_id as rid from _arow a where a.nm is not null and not a.individual) q
   where q.k is not null
   order by q.k, coalesce(q.rid, ''), q.nm
  on conflict (name_key, coalesce(jurisdiction, ''), coalesce(registry_id, '')) do nothing;
  get diagnostics n_ent = row_count;
  create temp table _ent on commit drop as
  select a.row_num, e.id as entity_id from _arow a
    join core.entity e on e.name_key = ops.norm_key(a.nm) and coalesce(e.jurisdiction, '') = coalesce(usps, '') and coalesce(e.registry_id, '') = coalesce(a.org_id, '')
   where a.nm is not null and not a.individual;

  insert into core.activity_record (state_fips, county_fips, kind, load_id, row_num, source_id, publisher_record_id, entity_id, individual,
         activity_type, activity_status, issued_on, expires_on, work_description, work_value, address_key, city, zip, lat, lon, parcel_id, match_method, match_confidence)
  select l.state_fips, a.county, src.dataset_kind, p_load, a.row_num, l.source_id,
         case when a.individual then null else a.rec_id end, case when a.individual then null else en.entity_id end, a.individual,
         a.atype, a.astatus, a.issued, a.expires, case when a.individual then null else a.wdesc end, a.wvalue,
         case when a.individual then null else (ops.addr_variants(a.addr))[1] end,
         case when a.individual then null else a.city_key end, case when a.individual then null else a.zip5 end,
         case when a.individual then null else a.lat end, case when a.individual then null else a.lon end,
         f.parcel_id, f.method, f.conf
    from _arow a join _final f on f.row_num = a.row_num left join _ent en on en.row_num = a.row_num
  on conflict (state_fips, load_id, row_num) do update
     set county_fips = coalesce(excluded.county_fips, core.activity_record.county_fips),
         entity_id = case when excluded.individual then null else coalesce(excluded.entity_id, core.activity_record.entity_id) end,
         individual = excluded.individual,
         publisher_record_id = case when excluded.individual then null else coalesce(excluded.publisher_record_id, core.activity_record.publisher_record_id) end,
         work_description = case when excluded.individual then null else coalesce(excluded.work_description, core.activity_record.work_description) end,
         address_key = case when excluded.individual then null else coalesce(excluded.address_key, core.activity_record.address_key) end,
         city = case when excluded.individual then null else coalesce(excluded.city, core.activity_record.city) end,
         zip = case when excluded.individual then null else coalesce(excluded.zip, core.activity_record.zip) end,
         lat = case when excluded.individual then null else coalesce(excluded.lat, core.activity_record.lat) end,
         lon = case when excluded.individual then null else coalesce(excluded.lon, core.activity_record.lon) end,
         parcel_id = coalesce(excluded.parcel_id, core.activity_record.parcel_id),
         match_method = case when excluded.parcel_id is not null then excluded.match_method
                             when core.activity_record.parcel_id is not null then core.activity_record.match_method
                             else excluded.match_method end,
         match_confidence = case when excluded.parcel_id is not null then excluded.match_confidence
                                 when core.activity_record.parcel_id is not null then core.activity_record.match_confidence
                                 else excluded.match_confidence end,
         recorded_at = now();

  if src.dataset_kind = 'business_location' then
    insert into core.relationship (from_kind, from_state, from_id, rel_type, to_kind, to_state, to_id, valid_from, valid_to, load_id, row_num, source_id, detail)
    select 'entity', null, g.entity_id, 'operates_at', 'parcel', l.state_fips, g.parcel_id, g.vfrom, g.vto, p_load, g.row_num, l.source_id, g.detail
      from (select en.entity_id, f.parcel_id, min(a.issued) as vfrom, max(a.expires) as vto, min(a.row_num) as row_num,
                   jsonb_strip_nulls(jsonb_build_object(
                     'activity_type', (array_agg(a.atype order by a.issued desc nulls last, a.row_num))[1],
                     'status', (array_agg(a.astatus order by a.issued desc nulls last, a.row_num))[1],
                     'trade_name', (array_agg(a.trade order by a.issued desc nulls last, a.row_num))[1],
                     'match_method', min(f.method), 'match_confidence', min(f.conf), 'outlets', count(*))) as detail
              from _arow a join _ent en on en.row_num = a.row_num join _final f on f.row_num = a.row_num
             where f.parcel_id is not null and not a.individual
             group by en.entity_id, f.parcel_id) g
    on conflict (from_kind, from_id, rel_type, to_kind, to_id, load_id) where load_id is not null do update
       set valid_from = excluded.valid_from, valid_to = excluded.valid_to, detail = excluded.detail, row_num = excluded.row_num, recorded_at = now();
    get diagnostics n_rel = row_count;
  else
    select count(*) into n_noissue from _arow a join _final f on f.row_num = a.row_num where f.parcel_id is not null and a.issued is null;
    insert into core.event (state_fips, parcel_id, event_type, event_date, amount, doc_number, parties, detail, external_key, source_id, match_method, match_confidence, load_id, row_num)
    select distinct on (z.parcel_id, z.etype, z.ekey) l.state_fips, z.parcel_id, z.etype, z.issued, z.wvalue, z.rec_id, null,
           jsonb_strip_nulls(jsonb_build_object('permit_type', z.atype, 'status', z.astatus, 'work_description', z.wdesc, 'expires', z.expires)),
           z.ekey, l.source_id, z.method, z.conf, p_load, z.row_num
      from (select f.parcel_id, a.row_num, a.issued, a.wvalue, a.rec_id, a.atype, a.astatus, a.wdesc, a.expires, f.method, f.conf,
                   case when a.atype ~* 'certificate of occupancy|occupancy certificate' then 'certificate_of_occupancy' else 'permit' end as etype,
                   coalesce('p:' || a.rec_id, 'h:' || md5(concat_ws('|', (ops.addr_variants(a.addr))[1], a.issued::text, a.atype, left(a.wdesc, 80)))) as ekey
              from _arow a join _final f on f.row_num = a.row_num
             where f.parcel_id is not null and a.issued is not null) z
     order by z.parcel_id, z.etype, z.ekey, z.row_num
    on conflict (state_fips, parcel_id, event_type, external_key) where external_key is not null do update
       set event_date = excluded.event_date, amount = excluded.amount, detail = excluded.detail, match_method = excluded.match_method,
           match_confidence = excluded.match_confidence, source_id = excluded.source_id, load_id = excluded.load_id, row_num = excluded.row_num, recorded_at = now()
     where (core.event.event_date, core.event.amount, core.event.detail, core.event.match_method, core.event.match_confidence)
           is distinct from (excluded.event_date, excluded.amount, excluded.detail, excluded.match_method, excluded.match_confidence);
    get diagnostics n_ev = row_count;
  end if;

  select array_agg(distinct source_column) into cols from ops.field_map
   where source_id = l.source_id and status = 'approved' and vocab_field in ('org_name','trade_name') and position('+' in source_column) = 0;
  if cols is not null and n_ind > 0 then
    update landed.row r set data = r.data - cols
     where r.state_fips = l.state_fips and r.load_id = p_load and r.row_num in (select row_num from _arow where individual) and r.data ?| cols;
  end if;

  result := jsonb_build_object('load_kind', src.dataset_kind, 'rows_read', n_rows, 'individual_operators_counted_not_stored', n_ind,
            'matched_to_parcel', n_matched, 'matched_by_coordinates', n_coord, 'ambiguous_not_matched', n_ambig, 'unmatched_kept', n_unmatched,
            'entities_new', n_ent, 'relationships_written', n_rel, 'events_written', n_ev, 'rows_without_issue_date_no_event', n_noissue,
            'new_parcels', 0);
  update ops.load set status = 'standardized', stats = result, error = null, finished_at = now() where id = p_load;
  return result;
end $function$;
