-- Adds multi-link support for buy items
-- Table: public.buy_item_links

create table if not exists public.buy_item_links (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.buy_items(id) on delete cascade,
  url text not null,
  created_at timestamptz not null default now()
);

-- Basic index for faster lookups by item
create index if not exists idx_buy_item_links_item on public.buy_item_links(item_id);

-- Optional: simple validation to ensure URL has a scheme (allowing http/https)
alter table public.buy_item_links
  add constraint buy_item_links_url_check
  check (url ~* '^(https?:)?//');

-- RPC: add link to item
create or replace function public.add_buy_link(p_item_id uuid, p_url text)
returns void
language plpgsql
security definer
as $$
declare
  v_user uuid;
begin
  select auth.uid() into v_user;
  -- basic ownership/visibility checks can be added here if buy_items has user scoping
  insert into public.buy_item_links(item_id, url)
  values (p_item_id, p_url);
end;
$$;

grant execute on function public.add_buy_link(uuid, text) to authenticated;

-- RPC: delete link by id
create or replace function public.delete_buy_link(p_link_id uuid)
returns void
language sql
security definer
as $$
  delete from public.buy_item_links where id = p_link_id;
$$;

grant execute on function public.delete_buy_link(uuid) to authenticated;


