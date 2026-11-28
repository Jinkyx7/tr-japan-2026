create function private.add_itinerary_entry(p_trip_id text, p_revision integer, p_change jsonb)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  item_id text := p_change ->> 'id';
  fields jsonb;
  day_date text;
  stay_number text;
begin
  if not private.owns_itinerary(p_trip_id) then
    raise exception 'This account does not have editing access to the trip.' using errcode = '42501';
  end if;

  update public.trips set revision = revision + 1, updated_at = clock_timestamp()
  where id = p_trip_id and owner_id = (select auth.uid()) and revision = p_revision;
  if not found then
    raise exception 'The itinerary was updated elsewhere.' using errcode = '40001';
  end if;

  case p_change ->> 'kind'
    when 'add-day' then
      fields := p_change -> 'day';
      day_date := fields ->> 'date';
      if day_date is null or day_date !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or item_id is distinct from day_date then
        raise exception 'Enter a valid date for this day.' using errcode = '22007';
      end if;

      insert into public.days (trip_id, id, date, label, area, note, stay_id)
      values (p_trip_id, item_id, day_date::date, btrim(fields ->> 'label'),
        coalesce(fields ->> 'area', ''), coalesce(fields ->> 'note', ''), nullif(fields ->> 'stay', ''))
      on conflict (trip_id, date) do nothing;
      if not found then
        raise exception 'There is already an itinerary day for this date.' using errcode = '23505';
      end if;
    when 'add-stay' then
      fields := p_change -> 'stay';
      select (coalesce(max(number::integer), 0) + 1)::text into stay_number
      from public.stays where trip_id = p_trip_id;
      insert into public.stays (trip_id, id, number, name, dates, nights, note, query, map_url, uncertain)
      values (p_trip_id, item_id::uuid::text, lpad(stay_number, greatest(2, length(stay_number)), '0'),
        btrim(fields ->> 'name'), coalesce(fields ->> 'dates', ''), coalesce(fields ->> 'nights', ''),
        coalesce(fields ->> 'note', ''), coalesce(fields ->> 'query', ''),
        coalesce(fields ->> 'mapUrl', ''), coalesce((fields ->> 'uncertain')::boolean, false));
    else
      raise exception 'Choose a day or hotel to add.' using errcode = '22023';
  end case;
end;
$$;
revoke all on function private.add_itinerary_entry(text, integer, jsonb) from public, anon, authenticated;
grant execute on function private.add_itinerary_entry(text, integer, jsonb) to authenticated;

create or replace function public.save_itinerary(p_trip_id text, p_revision integer, p_change jsonb)
returns jsonb
language plpgsql security invoker
set search_path = ''
as $$
begin
  if p_change ->> 'kind' in ('add-day', 'add-stay') then
    perform private.add_itinerary_entry(p_trip_id, p_revision, p_change);
  else
    perform private.update_itinerary(p_trip_id, p_revision, p_change);
  end if;
  return public.get_itinerary(p_trip_id);
end;
$$;
