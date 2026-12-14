-- CivicConnect: run this once in Supabase (SQL Editor -> New query -> paste -> Run)

create extension if not exists pgcrypto;

create table if not exists contacts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text not null,
  grp text not null default 'General',
  opted_out boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists posts (
  id uuid primary key default gen_random_uuid(),
  title text,
  caption text not null,
  channels text[] not null default '{}',
  photo_file_id text,          -- Telegram file_id of the stored photo
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists feedback (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  ward text,
  topic text,
  message text not null,
  status text not null default 'New',   -- New, In progress, Resolved
  reply text,
  created_at timestamptz not null default now()
);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  grp text not null,
  channel text not null default 'WhatsApp',
  body text not null,
  recipient_count int not null default 0,
  created_at timestamptz not null default now()
);

-- Only signed-in staff can read or change anything.
alter table contacts enable row level security;
alter table posts    enable row level security;
alter table feedback enable row level security;
alter table messages enable row level security;

do $$
declare t text;
begin
  foreach t in array array['contacts','posts','feedback','messages'] loop
    execute format('drop policy if exists "staff all" on %I', t);
    execute format('create policy "staff all" on %I for all to authenticated using (true) with check (true)', t);
  end loop;
end $$;
