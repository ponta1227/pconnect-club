import 'server-only'
import { sql } from './db'

export type GuestArrival = { id: string; kind: 'trial' | 'ob'; name: string; rating_player_id: number | null; arrived_at: Date }

/** 名簿にいない人（体験参加・OB）の、その練習への到着 */
export async function guestArrivals(eventIds: string[]) {
  if (eventIds.length === 0) return [] as (GuestArrival & { event_id: string })[]
  try {
    return await sql<(GuestArrival & { event_id: string })[]>`
      select id, event_id, kind, name, rating_player_id, arrived_at from guest_arrivals
      where event_id = any(${eventIds}::uuid[]) and cancelled_at is null order by arrived_at`
  } catch (e) {
    // 表を作る前（データベースの更新前）でも、到着登録の画面が止まらないようにする
    if ((e as { code?: string }).code === '42P01') return []
    throw e
  }
}
