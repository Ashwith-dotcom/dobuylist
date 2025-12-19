-- Storage setup for Buy List images (idempotent)
-- Creates a public bucket and RLS policies to allow:
--  - Public read of objects in bucket 'buy-images'
--  - Authenticated users to upload/update/delete objects under their own folder `${auth.uid()}/...`

begin;

-- Ensure the bucket exists and is public
do $$
begin
  if not exists (select 1 from storage.buckets where id = 'buy-images') then
    insert into storage.buckets (id, name, public) values ('buy-images', 'buy-images', true);
  else
    update storage.buckets set public = true where id = 'buy-images';
  end if;
end $$;

-- Drop existing policies if they exist to avoid duplicates
drop policy if exists buy_images_public_read on storage.objects;
drop policy if exists buy_images_auth_insert_own_folder on storage.objects;
drop policy if exists buy_images_auth_update_own on storage.objects;
drop policy if exists buy_images_auth_delete_own on storage.objects;

-- Public read for this bucket
create policy buy_images_public_read
  on storage.objects for select
  using (bucket_id = 'buy-images');

-- Authenticated users may upload to their own folder `${auth.uid()}/...`
create policy buy_images_auth_insert_own_folder
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'buy-images'
    and position(auth.uid()::text || '/' in name) = 1
  );

-- Authenticated users may update only their own files
create policy buy_images_auth_update_own
  on storage.objects for update to authenticated
  using (
    bucket_id = 'buy-images'
    and position(auth.uid()::text || '/' in name) = 1
  )
  with check (
    bucket_id = 'buy-images'
    and position(auth.uid()::text || '/' in name) = 1
  );

-- Authenticated users may delete only their own files
create policy buy_images_auth_delete_own
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'buy-images'
    and position(auth.uid()::text || '/' in name) = 1
  );

commit;

