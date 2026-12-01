-- pconnect.jp（レーティング管理システム）の選手とのつながり。部内戦（ランダムマッチ）の参加者を到着記録から選ぶのに使う
alter table children add column rating_player_id integer;
create unique index children_rating_player_idx on children (rating_player_id) where rating_player_id is not null;
