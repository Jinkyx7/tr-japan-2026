update public.trips
set is_public = true
where id = 'tokyo-winter-2026' and not is_public;
