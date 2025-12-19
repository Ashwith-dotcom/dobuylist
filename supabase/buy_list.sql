-- Buy List schema, RLS policies, indexes, and RPCs (idempotent)
-- Paste this into Supabase SQL editor and run once.

begin;

create extension if not exists "pgcrypto";

-- Items owned by a user
create table if not exists public.buy_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  link text,
  image_url text,
  created_at timestamptz not null default now()
);

-- Price history per item
create table if not exists public.buy_item_prices (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.buy_items (id) on delete cascade,
  price_date date not null default (now()::date),
  value numeric(12,2) not null check (value >= 0),
  created_at timestamptz not null default now()
);

-- Indexes
create index if not exists idx_buy_items_user on public.buy_items (user_id, created_at desc);
create index if not exists idx_prices_item_date on public.buy_item_prices (item_id, price_date desc, created_at desc);

-- Enable RLS
alter table public.buy_items enable row level security;
alter table public.buy_item_prices enable row level security;

-- Drop existing policies (idempotent)
drop policy if exists buy_items_select on public.buy_items;
drop policy if exists buy_items_insert on public.buy_items;
drop policy if exists buy_items_update on public.buy_items;
drop policy if exists buy_items_delete on public.buy_items;

drop policy if exists buy_prices_select on public.buy_item_prices;
drop policy if exists buy_prices_insert on public.buy_item_prices;
drop policy if exists buy_prices_update on public.buy_item_prices;
drop policy if exists buy_prices_delete on public.buy_item_prices;

-- Owner-only access on items
create policy buy_items_select on public.buy_items for select using (auth.uid() = user_id);
create policy buy_items_insert on public.buy_items for insert with check (auth.uid() = user_id);
create policy buy_items_update on public.buy_items for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy buy_items_delete on public.buy_items for delete using (auth.uid() = user_id);

-- Prices allowed only if the parent item belongs to user
create policy buy_prices_select on public.buy_item_prices
  for select using (exists (select 1 from public.buy_items i where i.id = item_id and i.user_id = auth.uid()));
create policy buy_prices_insert on public.buy_item_prices
  for insert with check (exists (select 1 from public.buy_items i where i.id = item_id and i.user_id = auth.uid()));
create policy buy_prices_update on public.buy_item_prices
  for update using (exists (select 1 from public.buy_items i where i.id = item_id and i.user_id = auth.uid()))
  with check (exists (select 1 from public.buy_items i where i.id = item_id and i.user_id = auth.uid()));
create policy buy_prices_delete on public.buy_item_prices
  for delete using (exists (select 1 from public.buy_items i where i.id = item_id and i.user_id = auth.uid()));

-- Clean up older function signatures if present
drop function if exists public.create_buy_item(text, text, text, numeric, date);
drop function if exists public.add_buy_price(uuid, numeric, date);
drop function if exists public.delete_buy_item(uuid);

-- RPC: create an item (and optional initial price) for the current user
create function public.create_buy_item(
  p_name text,
  p_link text default null,
  p_image_url text default null,
  p_initial_price numeric default null,
  p_price_date date default now()::date
)
returns uuid
language plpgsql
as $$
declare
  v_user uuid := auth.uid();
  v_id uuid;
begin
  if v_user is null then
    raise exception 'unauthenticated' using errcode = '28P01';
  end if;
  if p_name is null or length(trim(p_name)) = 0 then
    raise exception 'name required';
  end if;

  insert into public.buy_items (user_id, name, link, image_url)
  values (v_user, trim(p_name), nullif(trim(p_link), ''), nullif(trim(p_image_url), ''))
  returning id into v_id;

  if p_initial_price is not null then
    insert into public.buy_item_prices (item_id, price_date, value)
    values (v_id, coalesce(p_price_date, now()::date), round(p_initial_price::numeric, 2));
  end if;

  return v_id;
end;
$$;

-- RPC: add a price to an owned item
create function public.add_buy_price(
  p_item_id uuid,
  p_value numeric,
  p_date date default now()::date
)
returns boolean
language plpgsql
as $$
declare
  v_user uuid := auth.uid();
  v_owned int := 0;
begin
  if v_user is null then
    raise exception 'unauthenticated' using errcode = '28P01';
  end if;
  if p_value is null or p_value < 0 then
    raise exception 'price must be >= 0';
  end if;
  select count(*) into v_owned from public.buy_items i where i.id = p_item_id and i.user_id = v_user;
  if v_owned = 0 then
    raise exception 'not found or not owned';
  end if;

  insert into public.buy_item_prices (item_id, price_date, value)
  values (p_item_id, coalesce(p_date, now()::date), round(p_value::numeric, 2));
  return true;
end;
$$;

-- RPC: delete an item (cascade removes prices)
create function public.delete_buy_item(p_item_id uuid)
returns boolean
language plpgsql
as $$
declare
  v_count int;
begin
  delete from public.buy_items where id = p_item_id and user_id = auth.uid();
  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

grant execute on function public.create_buy_item(text, text, text, numeric, date) to authenticated;
grant execute on function public.add_buy_price(uuid, numeric, date) to authenticated;
grant execute on function public.delete_buy_item(uuid) to authenticated;

commit;

