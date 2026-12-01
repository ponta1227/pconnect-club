import type { Metadata } from 'next'
import { sql } from '@/lib/db'
import { kioskSessionValid } from '@/lib/kiosk'
import { todaysPractice } from '@/lib/events'
import { eventTargetChildIds } from '@/lib/access'
import { addDays, fmtDateFull, fmtTime, startOfJstDay } from '@/lib/time'
import { KioskBoard, KioskUnlock } from '@/components/kiosk'
import { expectedAttendees } from '@/lib/makeup'
import { guestArrivals } from '@/lib/guests'
import { bridgeConfigured, ratingBridge } from '@/lib/rating-bridge'
import { kidsRanking } from '@/lib/matches'

export const metadata: Metadata = { title: '到着登録', manifest: undefined }

// 会場の共用タブレット用画面。ログイン不要だが、管理者が設定したPINで開始しないと使えない。
export default async function KioskPage() {
  const unlocked = await kioskSessionValid()
  if (!unlocked) return <KioskUnlock />

  const now = new Date()
  const dayStart = startOfJstDay(now)
  const practice = await todaysPractice(dayStart, addDays(dayStart, 1))
  if (!practice) {
    return (
      <KioskBoard
        title={fmtDateFull(now)}
        sub="今日の練習はありません"
        kids={[]}
        classes={[]}
        guests={[]}
        obs={[]}
        ranking={await kioskRanking()}
      />
    )
  }
  const targets = await eventTargetChildIds(practice.id)
  const kids = targets.length
    ? await sql<{ id: string; full_name: string; kana: string; class_ids: string[]; arrived_at: Date | null }[]>`
        select c.id, c.full_name, c.kana,
          coalesce((select array_agg(class_id) from child_classes cc where cc.child_id = c.id), '{}') as class_ids,
          (select arrived_at from arrivals a where a.event_id = ${practice.id} and a.child_id = c.id and a.cancelled_at is null) as arrived_at
        from children c where c.id = any(${targets}::uuid[])
        order by c.kana, c.full_name`
    : []
  // 今日来る予定の子（参加曜日の子＋参加を押した子−欠席連絡のあった子）。それ以外の子は「予定にない子」から選べる
  const expected = new Set((await expectedAttendees(practice.id)).map((k) => k.id))
  const guests = await guestArrivals([practice.id])
  // OB は pconnect.jp で「OB」のラベルが付いている人。読めないときは空（名前の手入力で受け付ける）
  const obs = bridgeConfigured() ? await ratingBridge.playersWithLabel('OB').catch(() => []) : []
  const classes = await sql<{ id: string; name: string }[]>`
    select distinct cl.id, cl.name, cl.sort from classes cl join child_classes cc on cc.class_id = cl.id
    where cc.child_id = any(${targets}::uuid[]) order by cl.sort, cl.name`

  return (
    <KioskBoard
      title={`${fmtDateFull(now)} ${fmtTime(practice.starts_at)}〜`}
      sub={practice.venue_name ?? practice.venue_text ?? ''}
      kids={kids.map((k) => ({ id: k.id, full_name: k.full_name, kana: k.kana, class_ids: k.class_ids, arrived: k.arrived_at ? fmtTime(k.arrived_at) : null, expected: expected.has(k.id) }))}
      classes={classes.map((c) => ({ id: c.id, name: c.name }))}
      guests={guests.map((g) => ({ id: g.id, kind: g.kind, name: g.name, arrived: fmtTime(g.arrived_at) }))}
      obs={obs.map((o) => ({ id: o.id, name: o.name }))}
      ranking={await kioskRanking()}
    />
  )
}

/** タブレットで見せる、子どもだけのランキング（読めないときは空） */
async function kioskRanking() {
  if (!bridgeConfigured()) return []
  try {
    return (await kidsRanking(await ratingBridge.players())).map((k) => ({ name: k.name, rating: Math.round(k.player.rating) }))
  } catch {
    return []
  }
}
