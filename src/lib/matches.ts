import 'server-only'
import { sql } from './db'
import { startOfJstDay, addDays } from './time'
import { normalizeName } from './migration-roster'
import { ratingBridge, type RatingPlayer } from './rating-bridge'

/** 今日（日本時間）到着が記録されている子。pconnect.jp の選手とのつながりも返す */
export async function arrivedToday(now = new Date()) {
  const start = startOfJstDay(now)
  const end = addDays(start, 1)
  return sql<{ id: string; full_name: string; kana: string; rating_player_id: number | null }[]>`
    select distinct c.id, c.full_name, c.kana, c.rating_player_id
    from arrivals a join events e on e.id = a.event_id join children c on c.id = a.child_id
    where a.cancelled_at is null and e.starts_at >= ${start} and e.starts_at < ${end} and c.status = 'active'
    order by c.kana, c.full_name`
}

/** 今日（日本時間）の練習に来た、名簿にいない人（体験参加・OB） */
export async function guestsToday(now = new Date()) {
  const start = startOfJstDay(now)
  const end = addDays(start, 1)
  try {
    return await sql<{ id: string; kind: 'trial' | 'ob'; name: string; rating_player_id: number | null }[]>`
      select g.id, g.kind, g.name, g.rating_player_id from guest_arrivals g join events e on e.id = g.event_id
      where g.cancelled_at is null and e.starts_at >= ${start} and e.starts_at < ${end}
      order by g.arrived_at`
  } catch (e) {
    if ((e as { code?: string }).code === '42P01') return []
    throw e
  }
}

/** 名前から pconnect.jp の選手を探す（フルネームが同じ1人、なければ苗字が同じで1人だけの人） */
export function guessPlayer(fullName: string, players: RatingPlayer[], taken: Set<number>) {
  const free = players.filter((p) => !taken.has(p.id))
  const whole = normalizeName(fullName)
  const exact = free.filter((p) => normalizeName(p.name) === whole)
  if (exact.length === 1) return exact[0]
  const surname = normalizeName(fullName.normalize('NFKC').trim().split(/[\s　]+/)[0] ?? '')
  if (surname && surname !== whole) {
    const same = free.filter((p) => normalizeName(p.name) === surname || normalizeName(p.name).startsWith(surname))
    if (same.length === 1) return same[0]
  }
  return null
}

/** クラブの子どもだけのランキング（pconnect.jp の選手とつながっている子、レーティングの高い順） */
export async function kidsRanking(players: RatingPlayer[]) {
  const linked = await sql<{ id: string; full_name: string; rating_player_id: number }[]>`
    select id, full_name, rating_player_id from children where status = 'active' and rating_player_id is not null`
  const byId = await withLinkedPlayers(players, linked.map((c) => c.rating_player_id))
  return linked
    .filter((c) => byId.has(c.rating_player_id))
    .map((c) => ({ childId: c.id, name: c.full_name, player: byId.get(c.rating_player_id)! }))
    .sort((a, b) => b.player.rating - a.player.rating)
}

/** P-CONNECT 所属の選手一覧に、つないである別所属の選手も足す */
export async function withLinkedPlayers(players: RatingPlayer[], ids: (number | null)[]) {
  const byId = new Map(players.map((p) => [p.id, p]))
  const missing = [...new Set(ids.filter((x): x is number => x != null && !byId.has(x)))]
  if (missing.length) for (const p of await ratingBridge.playersByIds(missing)) byId.set(p.id, p)
  return byId
}
