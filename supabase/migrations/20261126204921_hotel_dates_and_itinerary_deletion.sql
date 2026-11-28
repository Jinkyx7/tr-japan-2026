alter table public.stays
  add column check_in date,
  add column check_out date,
  add column area text check (char_length(area) <= 100),
  add constraint stays_checkout_after_checkin check (
    check_in is null or check_out is null or check_out > check_in
  );

-- The original plan confirms the first stay and leaves the EDITION checkout open.
with backfilled as (
  update public.stays
  set check_in = case when id = 'tsukiji' then date '2026-12-03' else date '2026-12-05' end,
      check_out = case when id = 'tsukiji' then date '2026-12-05' end,
      area = substring(nights from ' · (.+)$')
  where trip_id = 'tokyo-winter-2026'
    and ((id = 'tsukiji' and dates = '03–05 DEC') or (id = 'edition' and dates = 'FROM 05 DEC'))
  returning trip_id
)
update public.trips set revision = revision + 1, updated_at = clock_timestamp()
where id in (select trip_id from backfilled);

create or replace function public.get_itinerary(p_trip_id text)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'revision', trip.revision,
    'updatedAt', trip.updated_at,
    'stays', coalesce((
      select jsonb_object_agg(stay.id, jsonb_build_object(
        'number', stay.number, 'name', stay.name, 'dates', stay.dates, 'nights', stay.nights,
        'checkIn', stay.check_in, 'checkOut', stay.check_out, 'area', stay.area,
        'note', stay.note, 'query', stay.query, 'mapUrl', stay.map_url, 'uncertain', stay.uncertain
      ))
      from public.stays stay where stay.trip_id = trip.id
    ), '{}'::jsonb),
    'days', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', day.id, 'date', day.date, 'number', to_char(day.date, 'DD'),
        'weekday', to_char(day.date, 'FMDay'), 'label', day.label, 'area', day.area,
        'note', day.note, 'stay', day.stay_id, 'flight', day.flight,
        'items', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', activity.id, 'time', activity.time_label, 'title', activity.title, 'note', activity.note,
            'query', activity.query, 'mapUrl', activity.map_url, 'uncertain', activity.uncertain
          ) order by activity.position)
          from public.activities activity where activity.trip_id = trip.id and activity.day_id = day.id
        ), '[]'::jsonb)
      ) order by day.date)
      from public.days day where day.trip_id = trip.id
    ), '[]'::jsonb)
  )
  from public.trips trip where trip.id = p_trip_id;
$$;

create function private.change_itinerary_details(p_trip_id text, p_revision integer, p_change jsonb)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  kind text := p_change ->> 'kind';
  item_id text := p_change ->> 'id';
  fields jsonb := p_change -> 'stay';
begin
  if kind in ('stay', 'add-stay') then
    -- Reuse the existing authorization, version check, and basic hotel writes.
    if kind = 'add-stay' then
      perform private.add_itinerary_entry(p_trip_id, p_revision, p_change);
    else
      perform private.update_itinerary(p_trip_id, p_revision, p_change);
    end if;
    if fields ? 'checkIn' then
      update public.stays
      set check_in = nullif(fields ->> 'checkIn', '')::date,
          check_out = nullif(fields ->> 'checkOut', '')::date,
          area = coalesce(fields ->> 'area', '')
      where trip_id = p_trip_id and id = item_id;
    end if;
    return;
  end if;

  if not private.owns_itinerary(p_trip_id) then
    raise exception 'This account does not have editing access to the trip.' using errcode = '42501';
  end if;

  update public.trips set revision = revision + 1, updated_at = clock_timestamp()
  where id = p_trip_id and owner_id = (select auth.uid()) and revision = p_revision;
  if not found then
    raise exception 'The itinerary was updated elsewhere.' using errcode = '40001';
  end if;

  case kind
    when 'delete-day' then
      delete from public.days where trip_id = p_trip_id and id = item_id;
      if not found then
        raise exception 'This day could not be found.' using errcode = '22023';
      end if;
    when 'delete-stay' then
      update public.days set stay_id = null where trip_id = p_trip_id and stay_id = item_id;
      delete from public.stays where trip_id = p_trip_id and id = item_id;
      if not found then
        raise exception 'This hotel could not be found.' using errcode = '22023';
      end if;
    else
      raise exception 'Choose a day or hotel to delete.' using errcode = '22023';
  end case;
end;
$$;
revoke all on function private.change_itinerary_details(text, integer, jsonb) from public, anon, authenticated;
grant execute on function private.change_itinerary_details(text, integer, jsonb) to authenticated;

create or replace function public.save_itinerary(p_trip_id text, p_revision integer, p_change jsonb)
returns jsonb
language plpgsql security invoker
set search_path = ''
as $$
begin
  case p_change ->> 'kind'
    when 'day' then
      perform private.update_itinerary(p_trip_id, p_revision, p_change);
    when 'add-day' then
      perform private.add_itinerary_entry(p_trip_id, p_revision, p_change);
    else
      perform private.change_itinerary_details(p_trip_id, p_revision, p_change);
  end case;
  return public.get_itinerary(p_trip_id);
end;
$$;
