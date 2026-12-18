-- OB（高校生）向けの招待リンク。保護者が登録し、お子さんを高校生として登録する（フォーム・支払いなし）。
alter table invites drop constraint if exists invites_audience_check;
alter table invites add constraint invites_audience_check check (audience in ('existing', 'new', 'ob'));
alter table profiles drop constraint if exists profiles_join_route_check;
alter table profiles add constraint profiles_join_route_check check (join_route in ('existing', 'new', 'ob'));
