create table private.itinerary_editors (
  trip_id text not null references public.trips (id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and email like '%@%'),
  primary key (trip_id, email)
);
alter table private.itinerary_editors enable row level security;
revoke all on private.itinerary_editors from public, anon, authenticated;

create function private.can_edit_itinerary(p_trip_id text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce((select auth.jwt()) -> 'amr' @> '[{"method":"oauth"}]'::jsonb, false)
    and exists (
      select 1
      from auth.users as account
      join auth.identities as identity on identity.user_id = account.id
      join private.itinerary_editors as editor on editor.email = lower(account.email)
      where account.id = (select auth.uid())
        and account.email_confirmed_at is not null
        and identity.provider = 'google'
        and lower(identity.identity_data ->> 'email') = editor.email
        and identity.identity_data ->> 'email_verified' = 'true'
        and editor.trip_id = p_trip_id
    );
$$;
revoke all on function private.can_edit_itinerary(text) from public, anon, authenticated;
grant execute on function private.can_edit_itinerary(text) to authenticated;

drop policy "Read public or owned trips" on public.trips;
create policy "Read public trips" on public.trips for select to anon
  using (is_public);
create policy "Read public or editable trips" on public.trips for select to authenticated
  using (is_public or private.can_edit_itinerary(id));

create or replace function public.can_edit_itinerary(p_trip_id text)
returns boolean
language sql stable security invoker
set search_path = ''
as $$ select private.can_edit_itinerary(p_trip_id); $$;

create function private.advance_itinerary_revision(p_trip_id text, p_revision integer)
returns void
language plpgsql security invoker
set search_path = ''
as $$
begin
  if not private.can_edit_itinerary(p_trip_id) then
    raise exception 'This Google account does not have editing access to the trip.' using errcode = '42501';
  end if;

  update public.trips set revision = revision + 1, updated_at = clock_timestamp()
  where id = p_trip_id and revision = p_revision;
  if not found then
    raise exception 'The itinerary was updated elsewhere.' using errcode = '40001';
  end if;
end;
$$;
revoke all on function private.advance_itinerary_revision(text, integer) from public, anon, authenticated;

-- The hook only restricts Google registrations, so existing email-based apps can retain their flow.
create function private.restrict_itinerary_google_signup(event jsonb)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  select case
    when event -> 'user' -> 'app_metadata' ->> 'provider' = 'google'
      and not exists (
        select 1 from private.itinerary_editors
        where trip_id = 'tokyo-winter-2026' and email = lower(event -> 'user' ->> 'email')
      )
    then jsonb_build_object('error', jsonb_build_object(
      'http_code', 403, 'message', 'This Google account is not approved to edit the itinerary.'
    ))
    else '{}'::jsonb
  end;
$$;
revoke all on function private.restrict_itinerary_google_signup(jsonb) from public, anon, authenticated;
grant usage on schema private to supabase_auth_admin;
grant select on private.itinerary_editors to supabase_auth_admin;
grant execute on function private.restrict_itinerary_google_signup(jsonb) to supabase_auth_admin;
create policy "Check Google registration as Auth" on private.itinerary_editors for select to supabase_auth_admin
  using (true);

create or replace function private.update_itinerary(p_trip_id text, p_revision integer, p_change jsonb)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  item_id text := p_change ->> 'id';
  fields jsonb;
begin
  perform private.advance_itinerary_revision(p_trip_id, p_revision);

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

create or replace function private.add_itinerary_entry(p_trip_id text, p_revision integer, p_change jsonb)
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
  perform private.advance_itinerary_revision(p_trip_id, p_revision);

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

create or replace function private.change_itinerary_details(p_trip_id text, p_revision integer, p_change jsonb)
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

  perform private.advance_itinerary_revision(p_trip_id, p_revision);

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

drop function private.owns_itinerary(text);
