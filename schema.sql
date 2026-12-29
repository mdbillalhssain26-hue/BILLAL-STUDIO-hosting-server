create table profiles(id uuid primary key references auth.users on delete cascade,
  email text, name text default '', role text not null default 'user' check(role in('user','admin')),
  suspended boolean not null default false, created_at timestamptz default now());
create table projects(id uuid primary key, owner uuid not null references profiles on delete cascade,
  name text not null, slug text unique not null,
  status text not null default 'published' check(status in('published','unpublished')),
  version text not null, files text[] not null, size bigint not null,
  created_at timestamptz default now(), updated_at timestamptz default now());
create index on projects(owner);
create table activity(id bigint generated always as identity primary key,
  user_id uuid references profiles on delete cascade, action text, at timestamptz default now());
create index on activity(user_id, at desc);
create table settings(id int primary key default 1 check(id=1),
  max_upload_mb int default 5, max_projects int default 5, max_total_mb int default 25);
insert into settings default values;
-- No policies: browsers cannot read tables; only the server key can.
alter table profiles enable row level security;
alter table projects enable row level security;
alter table activity enable row level security;
alter table settings enable row level security;
create function new_user() returns trigger language plpgsql security definer set search_path=public as $$
begin insert into profiles(id,email,name) values(new.id,new.email,coalesce(new.raw_user_meta_data->>'name','')); return new; end $$;
create trigger on_signup after insert on auth.users for each row execute function new_user();
insert into storage.buckets(id,name,public) values('sites','sites',false);
