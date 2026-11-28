create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create table public.trips (
  id text primary key,
  owner_id uuid references auth.users (id) on delete set null,
  is_public boolean not null default false,
  revision integer not null default 0,
  updated_at timestamptz not null default now()
);
create index trips_owner_idx on public.trips (owner_id);

create table public.stays (
  trip_id text not null references public.trips (id) on delete cascade,
  id text not null,
  number text not null,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  dates text not null default '' check (char_length(dates) <= 70),
  nights text not null default '' check (char_length(nights) <= 100),
  note text not null default '' check (char_length(note) <= 1200),
  query text not null default '' check (char_length(query) <= 300),
  map_url text not null default '' check (
    char_length(map_url) <= 2000 and (map_url = '' or map_url ~ '^https://[^/?#@[:space:]]+([/?#][^[:space:]]*)?$')
  ),
  uncertain boolean not null default false,
  primary key (trip_id, id)
);

create table public.days (
  trip_id text not null references public.trips (id) on delete cascade,
  id text not null,
  date date not null,
  label text not null check (char_length(btrim(label)) between 1 and 120),
  area text not null default '' check (char_length(area) <= 120),
  note text not null default '' check (char_length(note) <= 1200),
  stay_id text,
  flight jsonb,
  primary key (trip_id, id),
  unique (trip_id, date),
  foreign key (trip_id, stay_id) references public.stays (trip_id, id)
);
create index days_stay_idx on public.days (trip_id, stay_id);

create table public.activities (
  trip_id text not null,
  id text not null check (char_length(id) between 1 and 64),
  day_id text not null,
  position integer not null check (position >= 0),
  time_label text not null default 'Time TBD' check (char_length(time_label) between 1 and 40),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  note text not null default '' check (char_length(note) <= 1200),
  query text not null default '' check (char_length(query) <= 300),
  map_url text not null default '' check (
    char_length(map_url) <= 2000 and (map_url = '' or map_url ~ '^https://[^/?#@[:space:]]+([/?#][^[:space:]]*)?$')
  ),
  uncertain boolean not null default false,
  primary key (trip_id, id),
  unique (trip_id, day_id, position),
  foreign key (trip_id, day_id) references public.days (trip_id, id) on delete cascade
);

alter table public.trips enable row level security;
alter table public.stays enable row level security;
alter table public.days enable row level security;
alter table public.activities enable row level security;

revoke all on public.trips, public.stays, public.days, public.activities from public, anon, authenticated;
grant select (id, is_public, revision, updated_at) on public.trips to anon, authenticated;
grant select on public.stays, public.days, public.activities to anon, authenticated;

create policy "Read public or owned trips" on public.trips for select to anon, authenticated
  using (is_public or owner_id = (select auth.uid()));
create policy "Read stays for visible trips" on public.stays for select to anon, authenticated
  using (exists (select 1 from public.trips where trips.id = stays.trip_id));
create policy "Read days for visible trips" on public.days for select to anon, authenticated
  using (exists (select 1 from public.trips where trips.id = days.trip_id));
create policy "Read activities for visible trips" on public.activities for select to anon, authenticated
  using (exists (select 1 from public.trips where trips.id = activities.trip_id));

create function public.get_itinerary(p_trip_id text)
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
revoke all on function public.get_itinerary(text) from public, anon, authenticated;
grant execute on function public.get_itinerary(text) to anon, authenticated;

-- Keep the privileged implementation out of the Data API. It only answers for the current user.
create function private.owns_itinerary(p_trip_id text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.trips where id = p_trip_id and owner_id = (select auth.uid()));
$$;
revoke all on function private.owns_itinerary(text) from public, anon, authenticated;
grant execute on function private.owns_itinerary(text) to authenticated;

create function public.can_edit_itinerary(p_trip_id text)
returns boolean
language sql stable security invoker
set search_path = ''
as $$ select private.owns_itinerary(p_trip_id); $$;
revoke all on function public.can_edit_itinerary(text) from public, anon, authenticated;
grant execute on function public.can_edit_itinerary(text) to authenticated;

-- This write path owns the revision check and the whole transaction. Browser roles have read-only table grants.
create function private.update_itinerary(p_trip_id text, p_revision integer, p_change jsonb)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  item_id text := p_change ->> 'id';
  fields jsonb;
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
    when 'day' then
      fields := p_change -> 'day';
      update public.days set
        label = btrim(fields ->> 'label'), area = coalesce(fields ->> 'area', ''),
        note = coalesce(fields ->> 'note', ''), stay_id = nullif(fields ->> 'stay', '')
      where trip_id = p_trip_id and id = item_id;
      if not found then
        raise exception 'This day could not be found.' using errcode = '22023';
      end if;

      if jsonb_typeof(p_change -> 'items') is distinct from 'array' then
        raise exception 'An activity list is required.' using errcode = '22023';
      end if;
      delete from public.activities where trip_id = p_trip_id and day_id = item_id;
      insert into public.activities (trip_id, id, day_id, position, time_label, title, note, query, map_url, uncertain)
      select p_trip_id, item ->> 'id', item ->> 'dayId',
        coalesce((
          select max(existing.position) from public.activities existing
          where existing.trip_id = p_trip_id and existing.day_id = item ->> 'dayId'
        ), -1) + row_number() over (partition by item ->> 'dayId' order by ordinal),
        coalesce(nullif(btrim(item ->> 'time'), ''), 'Time TBD'), btrim(item ->> 'title'),
        coalesce(item ->> 'note', ''), coalesce(item ->> 'query', ''),
        coalesce(item ->> 'mapUrl', ''), coalesce((item ->> 'uncertain')::boolean, false)
      from jsonb_array_elements(p_change -> 'items') with ordinality as entries(item, ordinal);
    when 'stay' then
      fields := p_change -> 'stay';
      update public.stays set
        name = btrim(fields ->> 'name'), dates = coalesce(fields ->> 'dates', ''),
        nights = coalesce(fields ->> 'nights', ''), note = coalesce(fields ->> 'note', ''),
        query = coalesce(fields ->> 'query', ''), map_url = coalesce(fields ->> 'mapUrl', ''),
        uncertain = coalesce((fields ->> 'uncertain')::boolean, false)
      where trip_id = p_trip_id and id = item_id;
      if not found then
        raise exception 'This hotel could not be found.' using errcode = '22023';
      end if;
    else
      raise exception 'Choose a day or hotel to edit.' using errcode = '22023';
  end case;
end;
$$;
revoke all on function private.update_itinerary(text, integer, jsonb) from public, anon, authenticated;
grant execute on function private.update_itinerary(text, integer, jsonb) to authenticated;

create function public.save_itinerary(p_trip_id text, p_revision integer, p_change jsonb)
returns jsonb
language plpgsql security invoker
set search_path = ''
as $$
begin
  perform private.update_itinerary(p_trip_id, p_revision, p_change);
  return public.get_itinerary(p_trip_id);
end;
$$;
revoke all on function public.save_itinerary(text, integer, jsonb) from public, anon, authenticated;
grant execute on function public.save_itinerary(text, integer, jsonb) to authenticated;

-- Import the published itinerary. Set the editor UUID after creating the Auth user.
insert into public.trips (id, is_public) values
  ('tokyo-winter-2026', true);

insert into public.stays (trip_id, id, number, name, dates, nights, note, query, map_url, uncertain) values
  ('tokyo-winter-2026', 'tsukiji', '01', 'Mitsui Garden Hotel Tsukiji', '03–05 DEC', '2 nights · Tsukiji', '', 'Mitsui Garden Hotel Tsukiji Tokyo', '', false),
  ('tokyo-winter-2026', 'edition', '02', 'The Tokyo EDITION', 'FROM 05 DEC', '05–07 December · Tokyo', 'EDITION property and check-out date to confirm.', 'The Tokyo EDITION Tokyo', '', true);

insert into public.days (trip_id, id, date, label, area, note, stay_id, flight) values
  ('tokyo-winter-2026', 'dec-03', '2026-12-03', 'Arrival · Ginza', 'Tokyo', '', 'tsukiji', '{"number":"NZ99","airline":"Air New Zealand","from":"Auckland","fromCode":"AKL","departure":"10:05","to":"Tokyo Narita","toCode":"NRT","arrival":"17:00"}'),
  ('tokyo-winter-2026', 'dec-04', '2026-12-04', 'Wedding · Yokohama', 'Yokohama → Tokyo', '', 'tsukiji', null),
  ('tokyo-winter-2026', 'dec-05', '2026-12-05', 'Tsukiji · Azabudai', 'Tokyo', 'David arrives today.', 'edition', null),
  ('tokyo-winter-2026', 'dec-06', '2026-12-06', 'Card shopping', 'Tokyo · Akihabara', '', 'edition', null),
  ('tokyo-winter-2026', 'dec-07', '2026-12-07', 'Yining’s birthday', 'Tokyo', '', 'edition', null);

insert into public.activities (trip_id, id, day_id, position, time_label, title, note, query, map_url, uncertain) values
  ('tokyo-winter-2026', 'dec-03-0', 'dec-03', 0, '17:00', 'Arrive at Narita', 'NZ99 · Tokyo Narita Airport.', 'Narita International Airport Japan', '', false),
  ('tokyo-winter-2026', 'dec-03-1', 'dec-03', 1, 'Time TBD', 'Ramen', 'Restaurant to decide.', '', '', false),
  ('tokyo-winter-2026', 'dec-03-2', 'dec-03', 2, '21:30', 'Dinner · Ushigoro S. Ginza', 'Yakiniku.', 'Ushigoro S Ginza Tokyo', '', false),
  ('tokyo-winter-2026', 'dec-04-0', 'dec-04', 0, '14:30', 'Wedding · NEEDS Shin-Yokohama', 'NEEDS新横浜 · 新横浜3-7-15', 'NEEDS新横浜, 3-7-15 Shinyokohama, Yokohama', 'https://www.google.com/maps/place/NEEDS%E6%96%B0%E6%A8%AA%E6%B5%9C(%E6%97%A7+%E3%82%A2%E3%82%AF%E3%82%A2%E3%83%86%E3%83%A9%E3%82%B9%E8%BF%8E%E8%B3%93%E9%A4%A8+%E6%96%B0%E6%A8%AA%E6%B5%9C)/@35.5097953,139.6177748,17z/data=!3m1!4b1!4m6!3m5!1s0x60185ed0fac8500d:0x45dfec8911cff3d9!8m2!3d35.5097953!4d139.6177748!16s%2Fg%2F1tq6dgj_', false),
  ('tokyo-winter-2026', 'dec-04-1', 'dec-04', 1, '16:30', 'Wedding dinner', '', '', '', false),
  ('tokyo-winter-2026', 'dec-04-2', 'dec-04', 2, '18:00', 'Back to the hotel', 'Wedding ends. Return to the hotel to change.', 'Mitsui Garden Hotel Tsukiji Tokyo', '', false),
  ('tokyo-winter-2026', 'dec-04-3', 'dec-04', 3, '20:00', 'Afterparty · Roppongi', 'One hotel / Spotted Stone · Venue to confirm.', 'Spotted Stone Roppongi Tokyo', '', true),
  ('tokyo-winter-2026', 'dec-05-0', 'dec-05', 0, 'Morning', 'Seafood breakfast · Tsukiji Market', 'Shop for a knife and snacks.', 'Tsukiji Outer Market Tokyo', '', false),
  ('tokyo-winter-2026', 'dec-05-1', 'dec-05', 1, 'Time TBD', 'Check in · The Tokyo EDITION', 'Relax at the hotel. Property to confirm.', 'The Tokyo EDITION Tokyo', '', true),
  ('tokyo-winter-2026', 'dec-05-2', 'dec-05', 2, 'Time TBD', 'Explore Azabudai Hills', '', 'Azabudai Hills Tokyo', '', false),
  ('tokyo-winter-2026', 'dec-05-3', 'dec-05', 3, '20:45', 'Dinner · Yoroniku', 'Yakiniku omakase · Azabudai Hills.', 'Azabudai Hills Yoroniku Tokyo', '', false),
  ('tokyo-winter-2026', 'dec-06-0', 'dec-06', 0, 'All day', 'Card shopping · Akihabara', '', 'trading card shops Akihabara Tokyo', '', false),
  ('tokyo-winter-2026', 'dec-07-0', 'dec-07', 0, 'All day', 'Yining’s birthday', 'Plans to decide.', '', '', false);
