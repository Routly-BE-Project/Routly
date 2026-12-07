-- Multi-stop trips: the intermediate stops of each route request, in order.
-- Each item: {"name": text, "place_id": text, "lat": number, "lng": number, "order": 1..3}
-- (order 1 = the first stop after the origin). Empty array for A→B searches.
-- Existing rows get '[]'. RLS is unchanged (the table's own-rows policies cover the column).

alter table public.route_requests
  add column stops jsonb not null default '[]'::jsonb;

alter table public.route_requests
  add constraint route_requests_stops_is_array
    check (jsonb_typeof(stops) = 'array' and jsonb_array_length(stops) <= 3);

comment on column public.route_requests.stops is
  'Intermediate stops in order: [{name, place_id, lat, lng, order}]. Coordinates rounded to 4 dp.';
