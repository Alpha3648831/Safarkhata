-- Safarkhata database schema
-- Run this entire file in Supabase Dashboard -> SQL Editor.
-- This app uses Supabase anonymous authentication. Enable it under
-- Authentication -> Providers -> Anonymous Sign-Ins before testing cloud sync.

create extension if not exists pgcrypto;

create table if not exists public.trips (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  invite_code text not null unique,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.trip_members (
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null,
  role text not null default 'member' check (role in ('admin', 'member')),
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  primary key (trip_id, user_id)
);

create index if not exists trips_owner_id_idx on public.trips(owner_id);
create index if not exists trips_invite_code_idx on public.trips(invite_code);
create index if not exists trip_members_user_id_idx on public.trip_members(user_id);

alter table public.trips enable row level security;
alter table public.trip_members enable row level security;

-- SECURITY DEFINER helper avoids recursive RLS evaluation when a policy needs
-- to check membership in trip_members itself.
create or replace function public.is_trip_member(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1 from public.trip_members tm
    where tm.trip_id = p_trip_id and tm.user_id = auth.uid()
  );
$$;
revoke all on function public.is_trip_member(uuid) from public;
grant execute on function public.is_trip_member(uuid) to authenticated;

-- A trip is visible to its owner and recorded members.
drop policy if exists "trip members can read trips" on public.trips;
create policy "trip members can read trips"
on public.trips for select to authenticated
using (
  owner_id = (select auth.uid())
  or public.is_trip_member(trips.id)
);

-- Only the authenticated owner can create a trip.
drop policy if exists "users create their own trips" on public.trips;
create policy "users create their own trips"
on public.trips for insert to authenticated
with check (owner_id = (select auth.uid()));

-- Current members can update shared trip data. Admin-only controls are enforced
-- in the UI for this prototype; sensitive role changes should be moved to RPCs.
drop policy if exists "trip members update trips" on public.trips;
create policy "trip members update trips"
on public.trips for update to authenticated
using (
  owner_id = (select auth.uid())
  or public.is_trip_member(trips.id)
)
with check (
  owner_id = (select auth.uid())
  or public.is_trip_member(trips.id)
);

-- Members can read the membership roster for trips they belong to.
drop policy if exists "members read trip roster" on public.trip_members;
create policy "members read trip roster"
on public.trip_members for select to authenticated
using (
  user_id = (select auth.uid())
  or public.is_trip_member(trip_members.trip_id)
);

-- Trip creator can add their own admin membership row.
drop policy if exists "owner creates initial membership" on public.trip_members;
create policy "owner creates initial membership"
on public.trip_members for insert to authenticated
with check (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.trips t
    where t.id = trip_members.trip_id and t.owner_id = (select auth.uid())
  )
);

-- Join by invite code. SECURITY DEFINER is required because an invitee cannot
-- read the trip row until membership exists. The function only inserts the
-- caller's own membership and returns the trip payload to that caller.
create or replace function public.join_trip_by_code(p_code text, p_display_name text)
returns table(id uuid, invite_code text, data jsonb)
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_trip public.trips%rowtype;
  v_name text;
begin
  if auth.uid() is null then
    raise exception 'You must be signed in to join a trip';
  end if;

  v_name := trim(coalesce(p_display_name, ''));
  if v_name = '' then
    raise exception 'Enter your display name';
  end if;

  select * into v_trip
  from public.trips t
  where upper(t.invite_code) = upper(trim(p_code))
  limit 1;

  if not found then
    raise exception 'That invite code was not found';
  end if;

  insert into public.trip_members(trip_id, user_id, display_name, role, joined_at, left_at)
  values (v_trip.id, auth.uid(), v_name, 'member', now(), null)
  on conflict (trip_id, user_id) do update
    set display_name = excluded.display_name,
        left_at = null;

  return query select v_trip.id, v_trip.invite_code, v_trip.data;
end;
$$;

revoke all on function public.join_trip_by_code(text, text) from public;
grant execute on function public.join_trip_by_code(text, text) to authenticated;

grant select, insert, update on public.trips to authenticated;
grant select, insert on public.trip_members to authenticated;
