-- Listi self-hosted schema (replaces the Supabase migrations).
-- Differences from Supabase: auth.users becomes public.users (argon2 password
-- hashes), RLS is replaced by user_id checks in the API, and the signup
-- trigger is done by the API in the same transaction.

create extension if not exists pgcrypto;

create or replace function set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  password_hash text,
  created_at timestamptz not null default now()
);
create unique index users_email_lower_idx on users (lower(email));

create table profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references users(id) on delete cascade,
  display_name text,
  avatar_url text,
  date_of_birth date,
  mbti_type text,
  hobbies jsonb default '[]'::jsonb,
  favorite_food text,
  favorite_music text,
  favorite_color text,
  city text,
  bio text,
  monthly_income numeric default 0,
  currency text default 'KES',
  streak integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger profiles_updated before update on profiles for each row execute function set_updated_at();

create table budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references users(id) on delete cascade,
  salary numeric not null default 0,
  rent numeric not null default 0,
  bills numeric not null default 0,
  subscriptions numeric not null default 0,
  payday_day smallint check (payday_day between 1 and 31),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger budgets_updated before update on budgets for each row execute function set_updated_at();

create type wishlist_status as enum ('active', 'purchased', 'archived');

create table wishlist_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  name text not null,
  price numeric not null default 0,
  category text not null default 'Other',
  priority smallint not null default 3 check (priority between 1 and 5),
  emoji text not null default '✨',
  status wishlist_status not null default 'active',
  target_date date,
  url text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index wishlist_items_user_status_idx on wishlist_items (user_id, status);
create trigger wishlist_items_updated before update on wishlist_items for each row execute function set_updated_at();

create table fixed_expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  name text not null,
  amount numeric not null default 0,
  frequency text not null default 'monthly',
  is_savings boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index fixed_expenses_user_id_idx on fixed_expenses (user_id);
create trigger fixed_expenses_updated before update on fixed_expenses for each row execute function set_updated_at();

create table category_budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  category text not null,
  monthly_limit numeric(12,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, category)
);
create trigger category_budgets_updated before update on category_budgets for each row execute function set_updated_at();

create table payday_cycles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  cycle_month date not null default current_date,
  salary_amount numeric not null,
  total_deductions numeric not null,
  savings_amount numeric not null,
  discretionary_balance numeric not null,
  created_at timestamptz not null default now()
);
create index payday_cycles_user_id_idx on payday_cycles (user_id);

create type allocation_status as enum ('allocated', 'purchased', 'deferred');

create table cycle_allocations (
  id uuid primary key default gen_random_uuid(),
  cycle_id uuid not null references payday_cycles(id) on delete cascade,
  wishlist_item_id uuid not null references wishlist_items(id) on delete cascade,
  status allocation_status not null default 'allocated',
  satisfaction text check (satisfaction in ('worth_it', 'regret')),
  allocated_at timestamptz not null default now(),
  purchased_at timestamptz
);
create index cycle_allocations_cycle_idx on cycle_allocations (cycle_id);

create table price_history (
  id uuid primary key default gen_random_uuid(),
  wishlist_item_id uuid not null references wishlist_items(id) on delete cascade,
  price numeric(12,2) not null,
  recorded_at timestamptz not null default now()
);
create index price_history_item_idx on price_history (wishlist_item_id, recorded_at);
