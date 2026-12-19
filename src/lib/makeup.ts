import 'server-only'
import { sql } from './db'
import { eventTargetChildIds } from './access'
import { jstParts } from './time'

/*
 * 参加曜日と振替
 * - 子どもごとに「参加曜日」を持つ。その曜日の練習は、何もしなくても参加扱い。
 * - 参加曜日の練習を休むと、振替が1回たまる（欠席連絡・連絡なしで来なかった・クラブ都合の休み）。遅刻・早退ではたまらない。
 * - 参加曜日が1日の人は、ほかの曜日に来るとき振替を1回使う。2日以上の人は使わずに「参加する」を押すだけ。
 * - 振替に期限はない。残り回数 = makeup_credits.delta の合計。
 * - たまるのは 2026年12月1日以降の練習から（MAKEUP_EARN_FROM）。移行時の申告（initial）はそのまま。
 * - 自主練（events.self_practice）は、だれの参加曜日にもならない。参加は都度「参加する」で、振替は使わない・たまらない。
 * - 金曜日などの都度参加の曜日（practice_slots.mode = 'dropin'）は、参加曜日に選べない。
 * - 高校生（学年 10-12）は参加曜日を持たない。練習ごとに「参加する」を押す。振替・欠席の考え方はない（kidPlan = 'high'）。
 * - 休会中の小中学生（children.on_leave）は参加曜日を持たない。振替を1回使って参加できる。振替はたまらない（kidPlan = 'leave'）。
 */

export type Plan = 'none' | 'weekly1' | 'weekly2plus' | 'high' | 'leave'

export function isHighSchool(grade: number): boolean {
  return grade >= 10 && grade <= 12
}

/** 子どもの参加の仕方。高校生・休会中が先、それ以外は参加曜日の数で決まる */
export function kidPlan(k: { weekdays: number[]; grade: number; on_leave: boolean }): Plan {
  if (isHighSchool(k.grade)) return 'high'
  if (k.on_leave) return 'leave'
  return planOf(k.weekdays)
}

/** 参加曜日を持つ（＝欠席・無断・クラブ都合の休みで振替がたまる）子か */
export function hasWeekdays(plan: Plan): boolean {
  return plan === 'weekly1' || plan === 'weekly2plus'
}

export function planOf(weekdays: number[]): 'none' | 'weekly1' | 'weekly2plus' {
  if (weekdays.length === 0) return 'none'
  return weekdays.length === 1 ? 'weekly1' : 'weekly2plus'
}

export function isRegularDay(weekdays: number[], startsAt: Date): boolean {
  return weekdays.includes(jstParts(startsAt).dow)
}

export async function creditBalances(childIds: string[]): Promise<Map<string, number>> {
  if (childIds.length === 0) return new Map()
  const rows = await sql<{ child_id: string; balance: number }[]>`
    select child_id, coalesce(sum(delta), 0)::int as balance from makeup_credits
    where child_id = any(${childIds}::uuid[]) group by child_id`
  return new Map(rows.map((r) => [r.child_id, r.balance]))
}

type Practice = { id: string; starts_at: Date; ends_at: Date | null; status: string; uses_arrival: boolean; self_practice: boolean }

export async function loadPractice(eventId: string): Promise<Practice | null> {
  const [e] = await sql<Practice[]>`
    select e.id, e.starts_at, e.ends_at, e.status, t.uses_arrival, e.self_practice
    from events e join event_types t on t.id = e.type_id where e.id = ${eventId}`
  return e && e.uses_arrival ? e : null
}

export function practiceEnded(e: { starts_at: Date; ends_at: Date | null }, now = new Date()) {
  const end = e.ends_at ?? new Date(e.starts_at.getTime() + 2 * 3600_000)
  return end.getTime() <= now.getTime()
}

/** この練習が参加曜日にあたる（対象クラスにも入っている）子 */
export async function regularChildrenFor(e: Practice): Promise<string[]> {
  if (e.self_practice) return []
  const targets = await eventTargetChildIds(e.id)
  if (targets.length === 0) return []
  const dow = jstParts(e.starts_at).dow
  const rows = await sql<{ id: string }[]>`
    select id from children where id = any(${targets}::uuid[]) and status = 'active' and ${dow}::int = any(weekdays)
      and not on_leave and grade not between 10 and 12`
  return rows.map((r) => r.id)
}

/** 振替を1回ためる（同じ練習で二重にはたまらない） */
/** 振替がたまり始める日。これより前の練習の欠席・無断・クラブ都合の休みではたまらない（2026年11月までは数えない） */
export const MAKEUP_EARN_FROM = new Date('2026-12-01T00:00:00+09:00')

export async function earnCredit(childId: string, eventId: string, reason: 'absent' | 'no_show' | 'club_cancel', by: string | null = null) {
  await sql`
    insert into makeup_credits (child_id, event_id, delta, reason, created_by)
    select ${childId}, e.id, 1, ${reason}, ${by} from events e
    where e.id = ${eventId} and e.starts_at >= ${MAKEUP_EARN_FROM}::timestamptz
    on conflict (child_id, event_id) where delta > 0 and event_id is not null do nothing`
}

/** ためた振替を取り消す（欠席連絡の取り消し・到着の手動登録・練習ありに戻したとき） */
export async function removeEarned(childId: string | null, eventId: string, reasons: ('absent' | 'no_show' | 'club_cancel')[]) {
  await sql`
    delete from makeup_credits
    where event_id = ${eventId} and delta > 0 and reason = any(${reasons}::text[])
      and (${childId}::uuid is null or child_id = ${childId}::uuid)`
}

/** 練習が中止（休み）になったとき: 参加曜日の子に振替をため、振替を使って参加予定だった子には返す */
export async function onPracticeCancelled(eventId: string, by: string | null) {
  const e = await loadPractice(eventId)
  if (!e) return
  for (const childId of await regularChildrenFor(e)) await earnCredit(childId, eventId, 'club_cancel', by)
  await sql`delete from makeup_credits where event_id = ${eventId} and reason = 'used'`
  await sql`delete from practice_extras where event_id = ${eventId}`
}

/** 休みを取り消して練習ありに戻したとき */
export async function onPracticeRestored(eventId: string) {
  await removeEarned(null, eventId, ['club_cancel'])
}

/**
 * 練習が終わったあと、参加曜日なのに来なかった（到着登録も欠席連絡もない）子に振替をためる。
 * 毎日の定期処理から呼ぶ。直近2週間の練習が対象。
 */
export async function settleNoShows(now = new Date()): Promise<number> {
  const practices = await sql<Practice[]>`
    select e.id, e.starts_at, e.ends_at, e.status, t.uses_arrival, e.self_practice
    from events e join event_types t on t.id = e.type_id
    where t.uses_arrival and e.status = 'active' and not e.self_practice
      and e.starts_at > ${now}::timestamptz - interval '14 days' and e.starts_at < ${now}::timestamptz`
  let added = 0
  for (const e of practices) {
    if (!practiceEnded(e, now)) continue
    const regular = await regularChildrenFor(e)
    if (regular.length === 0) continue
    const rows = await sql<{ id: string }[]>`
      select c.id from children c
      where c.id = any(${regular}::uuid[])
        and not exists (select 1 from arrivals a where a.event_id = ${e.id} and a.child_id = c.id and a.cancelled_at is null)
        and not exists (select 1 from absence_reports r where r.event_id = ${e.id} and r.child_id = c.id and r.kind in ('late', 'early'))
        and not exists (select 1 from makeup_credits m where m.event_id = ${e.id} and m.child_id = c.id and m.delta > 0)`
    for (const r of rows) {
      await earnCredit(r.id, e.id, 'no_show')
      added++
    }
  }
  return added
}

export type PracticeKid = {
  id: string
  full_name: string
  weekdays: number[]
  plan: Plan
  regular: boolean
  /** 自主練（都度参加・振替なし） */
  self: boolean
  extra: { uses_credit: boolean } | null
  balance: number
  arrived: string | null
  report: { kind: 'absent' | 'late' | 'early'; at_time: string; reason: string } | null
  /** 定員に達していればその人数（このときは新しく参加できない） */
  full: number | null
}

/** ある練習についての、指定した子どもたちの状況（参加曜日か・振替での参加・残り回数・到着・欠席連絡） */
export async function practiceKidsFor(
  e: { id: string; starts_at: Date; self_practice?: boolean },
  kids: { id: string; full_name: string }[],
  fmtArrival: (d: Date) => string,
): Promise<PracticeKid[]> {
  if (kids.length === 0) return []
  const ids = kids.map((k) => k.id)
  const [rows, balances, seats] = await Promise.all([
    sql<{ id: string; weekdays: number[]; grade: number; on_leave: boolean; arrived_at: Date | null; uses_credit: boolean | null; kind: 'absent' | 'late' | 'early' | null; at_time: string | null; reason: string | null }[]>`
      select c.id, c.weekdays, c.grade, c.on_leave,
        (select arrived_at from arrivals a where a.event_id = ${e.id} and a.child_id = c.id and a.cancelled_at is null) as arrived_at,
        px.uses_credit, ar.kind, ar.at_time, ar.reason
      from children c
      left join practice_extras px on px.event_id = ${e.id} and px.child_id = c.id
      left join absence_reports ar on ar.event_id = ${e.id} and ar.child_id = c.id
      where c.id = any(${ids}::uuid[])`,
    creditBalances(ids),
    practiceSeats(e.id),
  ])
  return kids.map((k) => {
    const r = rows.find((x) => x.id === k.id)
    const weekdays = r?.weekdays ?? []
    const plan = kidPlan({ weekdays, grade: r?.grade ?? 0, on_leave: r?.on_leave ?? false })
    return {
      id: k.id,
      full_name: k.full_name,
      weekdays,
      plan,
      regular: !e.self_practice && hasWeekdays(plan) && isRegularDay(weekdays, e.starts_at),
      self: !!e.self_practice,
      extra: r?.uses_credit == null ? null : { uses_credit: r.uses_credit },
      balance: balances.get(k.id) ?? 0,
      arrived: r?.arrived_at ? fmtArrival(r.arrived_at) : null,
      report: r?.kind ? { kind: r.kind, at_time: r.at_time ?? '', reason: r.reason ?? '' } : null,
      full: seats && seats.count >= seats.capacity ? seats.capacity : null,
    }
  })
}

/**
 * 練習の定員。予定に定員（events.capacity）があればそれ、なければ
 * 「土曜日の志木市民体育館」は会場が狭いので19人まで。それ以外は上限なし（null）。
 * 参加曜日の子はもともと参加なので止めない。定員で止めるのは「振替で参加」「参加する」（都度参加・高校生・自主練）だけ。
 */
export const SMALL_VENUES: { venue: string; dow: number; capacity: number }[] = [{ venue: '志木市民体育館', dow: 6, capacity: 19 }]

export async function practiceCapacity(eventId: string): Promise<number | null> {
  const [e] = await sql<{ capacity: number | null; starts_at: Date; venue: string | null }[]>`
    select e.capacity, e.starts_at, v.name as venue from events e left join venues v on v.id = e.venue_id where e.id = ${eventId}`
  if (!e) return null
  if (e.capacity) return e.capacity
  const dow = jstParts(e.starts_at).dow
  return SMALL_VENUES.find((s) => s.dow === dow && s.venue === e.venue)?.capacity ?? null
}

/** 定員と、いまの参加予定の人数（定員がなければ null） */
export async function practiceSeats(eventId: string): Promise<{ capacity: number; count: number } | null> {
  const capacity = await practiceCapacity(eventId)
  if (capacity == null) return null
  return { capacity, count: (await expectedAttendees(eventId)).length }
}

/** 管理者向け: ある練習に参加予定の子（参加曜日の子＋追加で参加する子−欠席連絡のあった子） */
export async function expectedAttendees(eventId: string) {
  const e = await loadPractice(eventId)
  if (!e) return []
  const regular = await regularChildrenFor(e)
  return sql<{ id: string; full_name: string; kind: 'regular' | 'credit' | 'extra' }[]>`
    select c.id, c.full_name,
      case when px.child_id is null then 'regular' when px.uses_credit then 'credit' else 'extra' end as kind
    from children c
    left join practice_extras px on px.event_id = ${eventId} and px.child_id = c.id
    where c.status = 'active'
      and (c.id = any(${regular}::uuid[]) or px.child_id is not null)
      and not exists (select 1 from absence_reports r where r.event_id = ${eventId} and r.child_id = c.id and r.kind = 'absent')
    order by c.kana, c.full_name`
}
