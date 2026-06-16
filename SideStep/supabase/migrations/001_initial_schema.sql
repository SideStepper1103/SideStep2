-- ============================================================
-- SIDESTEP - Supabase Schema
-- Run this in your Supabase SQL editor to set up the database
-- ============================================================

-- PROFILES (extends Supabase auth.users)
create table public.profiles (
  id           uuid references auth.users(id) on delete cascade primary key,
  name         text not null,
  email        text not null,
  created_at   timestamptz default now()
);
alter table public.profiles enable row level security;
create policy "Users can read their own profile"
  on public.profiles for select using (auth.uid() = id);
create policy "Users can update their own profile"
  on public.profiles for update using (auth.uid() = id);

-- Auto-create profile on signup
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name, email)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'name', 'Vegas Walker'),
    new.email
  );
  return new;
end;
$$;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- USER STEPS (synced from device)
create table public.user_steps (
  id                  uuid default gen_random_uuid() primary key,
  user_id             uuid references auth.users(id) on delete cascade not null,
  session_date        date default current_date not null,
  total_steps         integer default 0,
  steps_into_spin     integer default 0,
  spins_earned        integer default 0,
  spins_available     integer default 0,
  lifetime_steps      bigint default 0,
  lifetime_spins      integer default 0,
  updated_at          timestamptz default now(),
  unique(user_id, session_date)
);
alter table public.user_steps enable row level security;
create policy "Users can manage their own steps"
  on public.user_steps for all using (auth.uid() = user_id);

-- VENUES (partner properties)
create table public.venues (
  id            uuid default gen_random_uuid() primary key,
  casino_id     text not null,        -- matches CASINOS[].id in the app
  name          text not null,
  contact_email text not null,
  logo_url      text,
  active        boolean default true,
  created_at    timestamptz default now()
);
alter table public.venues enable row level security;
create policy "Venues are readable by everyone"
  on public.venues for select using (true);

-- VENUE OFFERS (deals created by partners)
create table public.venue_offers (
  id               uuid default gen_random_uuid() primary key,
  venue_id         uuid references public.venues(id) on delete cascade not null,
  title            text not null,                    -- "Free welcome drink"
  description      text not null,                    -- "Show this at any bar"
  category         text not null,                    -- 'drink','meal','discount','show','hotel'
  discount_pct     integer,                          -- null if not a % discount
  step_threshold   integer default 0,                -- min lifetime steps to be eligible
  prize_weight     integer default 10,               -- higher = more likely to be a slot prize
  total_quantity   integer,                          -- null = unlimited
  remaining_qty    integer,                          -- null = unlimited
  valid_from       timestamptz default now(),
  valid_until      timestamptz,
  active           boolean default true,
  created_at       timestamptz default now()
);
alter table public.venue_offers enable row level security;
create policy "Active offers readable by everyone"
  on public.venue_offers for select using (active = true);

-- VOUCHERS (one-time codes issued to users when they win)
create table public.vouchers (
  id              uuid default gen_random_uuid() primary key,
  code            text unique not null,              -- e.g. VGPS-X7K2-MTNQ
  user_id         uuid references auth.users(id) on delete cascade not null,
  offer_id        uuid references public.venue_offers(id) not null,
  issued_at       timestamptz default now(),
  expires_at      timestamptz not null,
  redeemed        boolean default false,
  redeemed_at     timestamptz,
  spin_outcome    text                               -- 'jackpot','win','near' etc.
);
alter table public.vouchers enable row level security;
create policy "Users can read their own vouchers"
  on public.vouchers for select using (auth.uid() = user_id);

-- SPIN HISTORY
create table public.spin_history (
  id          uuid default gen_random_uuid() primary key,
  user_id     uuid references auth.users(id) on delete cascade not null,
  outcome     text not null,                         -- 'jackpot','win','near','lose'
  symbols     text[],                                -- ['🎰','🎰','🎰']
  voucher_id  uuid references public.vouchers(id),
  steps_at_spin bigint,
  spun_at     timestamptz default now()
);
alter table public.spin_history enable row level security;
create policy "Users can read their own spin history"
  on public.spin_history for select using (auth.uid() = user_id);
create policy "Users can insert their own spin history"
  on public.spin_history for insert with check (auth.uid() = user_id);

-- PUSH SUBSCRIPTIONS (web push)
create table public.push_subscriptions (
  id          uuid default gen_random_uuid() primary key,
  user_id     uuid references auth.users(id) on delete cascade not null,
  endpoint    text not null,
  p256dh      text not null,
  auth_key    text not null,
  created_at  timestamptz default now(),
  unique(user_id, endpoint)
);
alter table public.push_subscriptions enable row level security;
create policy "Users can manage their own push subscriptions"
  on public.push_subscriptions for all using (auth.uid() = user_id);

-- VENUE USERS (partner dashboard logins - separate from app users)
create table public.venue_users (
  id          uuid default gen_random_uuid() primary key,
  venue_id    uuid references public.venues(id) on delete cascade not null,
  user_id     uuid references auth.users(id) on delete cascade not null,
  role        text default 'manager',                -- 'owner','manager','staff'
  created_at  timestamptz default now(),
  unique(venue_id, user_id)
);
alter table public.venue_users enable row level security;
create policy "Venue users can see their venue memberships"
  on public.venue_users for select using (auth.uid() = user_id);

-- INDEXES for performance
create index on public.user_steps(user_id, session_date desc);
create index on public.vouchers(user_id, redeemed, expires_at);
create index on public.venue_offers(venue_id, active);
create index on public.spin_history(user_id, spun_at desc);
create index on public.push_subscriptions(user_id);

-- SEED: example venue data
insert into public.venues (casino_id, name, contact_email) values
  ('bellagio',  'Bellagio Resort and Casino',      'partnerships@bellagio.example.com'),
  ('caesars',   'Caesars Palace',                  'partners@caesars.example.com'),
  ('wynn',      'Wynn Las Vegas',                  'offers@wynn.example.com'),
  ('mgm',       'MGM Grand',                       'deals@mgm.example.com'),
  ('aria',      'Aria Resort and Casino',           'partner@aria.example.com');
