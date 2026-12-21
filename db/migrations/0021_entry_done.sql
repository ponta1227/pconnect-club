-- 大会に申し込んだか（管理者が「申し込みました」を押した日時）。部内締めを過ぎて未申込の大会は管理者のホームに出る。
alter table events add column entry_done_at timestamptz;
alter table events add column entry_done_by uuid references profiles on delete set null;
