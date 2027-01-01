-- ONLY for a throwaway plain-Postgres database (NOT for Supabase): minimal stand-ins for roles and auth.
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; create role supabase_auth_admin nologin;
create schema auth; create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}'::jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

-- Minimal Supabase Storage stand-ins for disposable PostgreSQL CI only.
create schema storage;
create table storage.buckets(
  id text primary key,
  name text not null,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[]
);
create table storage.objects(
  id uuid primary key default gen_random_uuid(),
  bucket_id text not null,
  name text not null,
  owner_id uuid,
  metadata jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table storage.objects enable row level security;
create function storage.foldername(object_name text)
returns text[] language sql immutable as $$
  select case when position('/' in object_name)>0
    then array[split_part(object_name,'/',1)]
    else array[]::text[] end
$$;
grant usage on schema storage to anon, authenticated, service_role;
grant select,insert,update,delete on storage.objects to anon, authenticated, service_role;
grant select,insert,update,delete on storage.buckets to service_role;
