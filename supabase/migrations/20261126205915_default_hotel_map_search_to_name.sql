-- Clear only the search strings provided by the original hotel seed.
with changed_stays as (
  update public.stays
  set query = ''
  where trip_id = 'tokyo-winter-2026'
    and ((id = 'tsukiji' and query = 'Mitsui Garden Hotel Tsukiji Tokyo')
      or (id = 'edition' and query = 'The Tokyo EDITION Tokyo'))
  returning trip_id
)
update public.trips
set revision = revision + 1, updated_at = clock_timestamp()
where id in (select trip_id from changed_stays);
