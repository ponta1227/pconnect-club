-- LINEログインの途中経過。LINEアプリから戻ってくるブラウザが、始めた画面（ホーム画面のアプリなど）と
-- ちがっても続けられるように、state を Cookie ではなくDBで確かめる。
-- claim_hash は始めた画面の Cookie にだけある合言葉で、あとからその画面でもログインを受け取るのに使う。
create table line_logins (
  state text primary key,
  nonce text not null,
  invite_token text,
  setup_secret text,
  claim_hash text not null,
  profile_id uuid references profiles on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  claimed_at timestamptz
);
create index line_logins_claim_idx on line_logins (claim_hash);
alter table line_logins enable row level security;
