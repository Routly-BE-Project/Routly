-- AI ride booking assistant: one row per hand-off to a ride-hailing app.
-- Routly compares ESTIMATED fares (Uber / Ola / Rapido have no public live-price
-- API for this) and opens the picked app with the trip; the rider confirms and
-- pays there. Nothing is booked or paid through Routly.
--
--   request     what the rider asked: {text, source ('ai_mode' | 'close_mode'),
--               ride_class, priority, destination: {name, place_id}}. text is
--               null when "Learn from my trips" is off.
--   estimates   what was shown: [{provider, min, max, pickup_min}], ranked
--   recommended the provider Routly recommended
--   provider    the provider the rider opened
--   method      how: 'app_link' (deep link with the trip), 'web_link'
--               (universal / web link with the trip), 'store_copy' (store page
--               + destination copied), 'failed' (nothing could be opened)
--   distance_km / duration_min: the trip the estimates were based on.
-- Coordinates are not stored.
--
-- Users insert (and read / delete) only their own rows; no update. is_test
-- marks device-testing rows to exclude, set server-side only.

create table public.ride_handoffs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  request jsonb not null check (jsonb_typeof(request) = 'object'),
  estimates jsonb not null check (jsonb_typeof(estimates) = 'array'),
  recommended text check (recommended in ('uber', 'ola', 'rapido')),
  provider text not null check (provider in ('uber', 'ola', 'rapido')),
  method text not null check (method in ('app_link', 'web_link', 'store_copy', 'failed')),
  ride_class text not null check (ride_class in ('auto', 'bike', 'cab')),
  priority text not null check (priority in ('cheapest', 'fastest')),
  distance_km numeric(6, 2) check (distance_km >= 0),
  duration_min numeric(6, 1) check (duration_min >= 0),
  is_test boolean not null default false
);

comment on table public.ride_handoffs is
  'AI ride booking assistant: estimates shown and the ride app the rider was handed off to. No booking or payment happens in Routly.';
comment on column public.ride_handoffs.is_test is
  'Row to exclude from research data. Set server-side, never by the app.';

create index ride_handoffs_user_created_idx on public.ride_handoffs (user_id, created_at desc);

alter table public.ride_handoffs enable row level security;

create policy "Users can view own ride handoffs"
  on public.ride_handoffs for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Users can insert own ride handoffs"
  on public.ride_handoffs for insert to authenticated
  with check ((select auth.uid()) = user_id and not is_test);
create policy "Users can delete own ride handoffs"
  on public.ride_handoffs for delete to authenticated
  using ((select auth.uid()) = user_id);
