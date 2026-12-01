-- 会場のタブレットで受け付ける、名簿にいない人の到着（体験参加・OB）
create table guest_arrivals (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events on delete cascade,
  kind text not null check (kind in ('trial', 'ob')),
  name text not null,
  rating_player_id integer,
  arrived_at timestamptz not null default now(),
  cancelled_at timestamptz
);
create index guest_arrivals_event_idx on guest_arrivals (event_id);
create unique index guest_arrivals_ob_once on guest_arrivals (event_id, rating_player_id) where kind = 'ob' and cancelled_at is null;
alter table guest_arrivals enable row level security;
