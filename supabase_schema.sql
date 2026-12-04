-- Run this once in your Supabase Dashboard -> SQL Editor
-- Creates the tables used by server.js for permanent free storage

create table if not exists public.ooh_sites (
  uid text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.ooh_config (
  key text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.ooh_sites enable row level security;
alter table public.ooh_config enable row level security;

grant usage on schema public to service_role;
grant all on table public.ooh_sites to service_role;
grant all on table public.ooh_config to service_role;
