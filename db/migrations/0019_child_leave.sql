-- 休会中の小中学生。参加曜日は持たず、振替を使って参加する（振替はたまらない）。
-- 高校生（grade 10-12）は列を足さずに学年で判断する（参加曜日・振替・欠席の考え方がない）。
alter table children add column on_leave boolean not null default false;
