-- Proposed migration. Not applied by this pull request.
--
-- The business_location and permit parcel matcher is ops.standardize_activity in the live
-- registry database (Supabase project czmyqwkauymguoznzpzr). This repository did not contain
-- it. Applying this file replaces that function. It does not change tables or dataset_kind.
--
-- After it is applied, re-standardize a load that is already standardized:
--   update ops.load set status = 'landed', error = null
--    where id = :load_id and status = 'standardized';
--   select ops.standardize_activity(:load_id);
-- Or, once status is landed, select ops.request_standardize(:load_id, :who) and let
-- ops.standardize_next call ops.standardize_load, which dispatches here for every source
-- whose dataset_kind is not property_roll.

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

  create temp table _arow on commit drop as
  select w.*, ((w.nm is not null and not ops.is_organization_strict(w.nm)) or exists (select 1 from core.activity_record z where z.state_fips = l.state_fips and z.load_id = p_load and z.row_num = w.row_num and z.individual)) as individual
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
            from _aval x group by x.row_num) w;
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

  create temp table _final on commit drop as
  select a.row_num,
         coalesce(m.parcel_id, c.parcel_id) as parcel_id,
         case when m.parcel_id is not null then m.method when c.parcel_id is not null then c.method
              when m.row_num is not null then m.method when c.row_num is not null then c.method else 'unmatched' end as method,
         coalesce(m.conf, c.conf) as conf
    from _arow a left join _amatch m on m.row_num = a.row_num left join _cmatch c on c.row_num = a.row_num;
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
     set entity_id = excluded.entity_id, individual = excluded.individual, parcel_id = excluded.parcel_id,
         match_method = excluded.match_method, match_confidence = excluded.match_confidence, recorded_at = now();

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
end $function$
