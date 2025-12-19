-- Split Bill schema, Friends, RLS policies, and RPCs (idempotent)
-- Paste into Supabase SQL editor and run.

begin;

create extension if not exists "pgcrypto";

-- Friends (managed per-user)
create table if not exists public.friends (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  email text,
  created_at timestamptz not null default now()
);

-- Splits (parent)
create table if not exists public.splits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  total_amount numeric(12,2) not null check (total_amount >= 0),
  split_date date not null default (now()::date),
  category text not null default 'food' check (category in ('food','entertainment')),
  created_at timestamptz not null default now()
);

-- Participants (snapshot of friend + share)
create table if not exists public.split_participants (
  id uuid primary key default gen_random_uuid(),
  split_id uuid not null references public.splits (id) on delete cascade,
  friend_id uuid references public.friends (id) on delete set null,
  friend_name text not null,
  share numeric(12,2) not null check (share >= 0),
  paid_at timestamptz
);

-- Indexes
create index if not exists idx_friends_user_name on public.friends (user_id, name);
create index if not exists idx_splits_user_date on public.splits (user_id, split_date desc, created_at desc);
create index if not exists idx_splits_user_category on public.splits (user_id, category, split_date desc, created_at desc);
create index if not exists idx_parts_split on public.split_participants (split_id);

-- Enable RLS
alter table public.friends enable row level security;
alter table public.splits enable row level security;
alter table public.split_participants enable row level security;

-- Friends policies (owner-only)
drop policy if exists friends_select on public.friends;
drop policy if exists friends_insert on public.friends;
drop policy if exists friends_update on public.friends;
drop policy if exists friends_delete on public.friends;
create policy friends_select on public.friends for select using (auth.uid() = user_id);
create policy friends_insert on public.friends for insert with check (auth.uid() = user_id);
create policy friends_update on public.friends for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy friends_delete on public.friends for delete using (auth.uid() = user_id);

-- Splits policies (owner-only)
drop policy if exists splits_select on public.splits;
drop policy if exists splits_insert on public.splits;
drop policy if exists splits_update on public.splits;
drop policy if exists splits_delete on public.splits;
create policy splits_select on public.splits for select using (auth.uid() = user_id);
create policy splits_insert on public.splits for insert with check (auth.uid() = user_id);
create policy splits_update on public.splits for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy splits_delete on public.splits for delete using (auth.uid() = user_id);

-- Participants policies (parent must belong to user)
drop policy if exists split_parts_select on public.split_participants;
drop policy if exists split_parts_insert on public.split_participants;
drop policy if exists split_parts_update on public.split_participants;
drop policy if exists split_parts_delete on public.split_participants;
create policy split_parts_select on public.split_participants
  for select using (exists (select 1 from public.splits s where s.id = split_id and s.user_id = auth.uid()));
create policy split_parts_insert on public.split_participants
  for insert with check (exists (select 1 from public.splits s where s.id = split_id and s.user_id = auth.uid()));
create policy split_parts_update on public.split_participants
  for update using (exists (select 1 from public.splits s where s.id = split_id and s.user_id = auth.uid()))
  with check (exists (select 1 from public.splits s where s.id = split_id and s.user_id = auth.uid()));
create policy split_parts_delete on public.split_participants
  for delete using (exists (select 1 from public.splits s where s.id = split_id and s.user_id = auth.uid()));

-- Clean up any older signatures
drop function if exists public.create_split(numeric, date, jsonb);
drop function if exists public.create_split(numeric, jsonb);
drop function if exists public.create_split(numeric, jsonb, date);
drop function if exists public.create_split(numeric, jsonb, date, text);

-- RPC: create_split (order params so defaults are last)
create function public.create_split(
  p_total numeric,
  p_distribution jsonb,
  p_date date default now()::date,
  p_category text default 'food'
)
returns uuid
language plpgsql
as $$
declare
  v_user uuid := auth.uid();
  v_sum numeric := 0;
  v_id uuid;
  v_cnt_all int := 0;
  v_cnt_valid int := 0;
  v_category text := lower(coalesce(p_category, 'food'));
begin
  if v_user is null then
    raise exception 'unauthenticated' using errcode = '28P01';
  end if;

  if v_category not in ('food', 'entertainment') then
    raise exception 'category must be either food or entertainment';
  end if;

  if p_distribution is null or jsonb_typeof(p_distribution) <> 'array' then
    raise exception 'distribution must be a JSON array of {friend_id(uuid), share, friend_name?}';
  end if;

  select jsonb_array_length(p_distribution) into v_cnt_all;

  select coalesce(sum((e->>'share')::numeric), 0)
  into v_sum
  from jsonb_array_elements(p_distribution) e;

  if p_total is null or p_total <= 0 then
    raise exception 'total must be > 0';
  end if;
  if v_sum <= 0 then
    raise exception 'distribution total must be > 0';
  end if;
  -- allow 1 cent rounding tolerance
  if abs(v_sum - p_total) > 0.01 then
    raise exception 'distribution (%.2f) must equal total (%.2f)', v_sum, p_total;
  end if;

  -- validate that all friend_ids belong to current user
  select count(*) into v_cnt_valid
  from jsonb_array_elements(p_distribution) e
  join public.friends f on f.id = (e->>'friend_id')::uuid and f.user_id = v_user;
  if v_cnt_valid <> v_cnt_all then
    raise exception 'one or more friend_id values are invalid for the current user';
  end if;

  insert into public.splits (user_id, total_amount, split_date, category)
  values (v_user, round(p_total::numeric, 2), p_date, v_category)
  returning id into v_id;

  insert into public.split_participants (id, split_id, friend_id, friend_name, share)
  select
    gen_random_uuid(),
    v_id,
    f.id,
    coalesce((e->>'friend_name'), f.name),
    round(coalesce((e->>'share')::numeric, 0), 2)
  from jsonb_array_elements(p_distribution) e
  join public.friends f on f.id = (e->>'friend_id')::uuid and f.user_id = v_user;

  return v_id;
end;
$$;

-- RPC: delete_split
create or replace function public.delete_split(p_split_id uuid)
returns boolean
language plpgsql
as $$
declare
  v_count int;
begin
  delete from public.splits
  where id = p_split_id
    and user_id = auth.uid();
  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

grant execute on function public.create_split(numeric, jsonb, date, text) to authenticated;
grant execute on function public.delete_split(uuid) to authenticated;

-- RPC: mark a participant as paid
create or replace function public.mark_split_participant_paid(
  p_participant_id uuid,
  p_paid_at timestamptz default now()
)
returns boolean
language plpgsql
as $$
declare
  v_rows int := 0;
begin
  update public.split_participants sp
  set paid_at = coalesce(p_paid_at, now())
  where sp.id = p_participant_id
    and exists (
      select 1 from public.splits s
      where s.id = sp.split_id and s.user_id = auth.uid()
    );
  get diagnostics v_rows = row_count;
  return v_rows > 0;
end;
$$;

grant execute on function public.mark_split_participant_paid(uuid, timestamptz) to authenticated;

commit;
