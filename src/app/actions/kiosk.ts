'use server'

import { refresh } from 'next/cache'
import { sql } from '@/lib/db'
import { verifyPin } from '@/lib/crypto'
import { endKioskSession, kioskSessionValid, pinAttemptsExceeded, recordPinFailure, startKioskSession } from '@/lib/kiosk'
import { todaysPractice } from '@/lib/events'
import { eventTargetChildIds } from '@/lib/access'
import { recordArrival } from '@/lib/arrivals'
import { addDays, startOfJstDay } from '@/lib/time'
import { bridgeConfigured, ratingBridge } from '@/lib/rating-bridge'

async function checkPin(pin: string): Promise<string | null> {
  if (await pinAttemptsExceeded()) return 'PINの入力に何度も失敗したため、10分ほど待ってからお試しください'
  const [s] = await sql<{ kiosk_pin_hash: string | null }[]>`select kiosk_pin_hash from app_settings where id = 1`
  if (!s.kiosk_pin_hash) return 'PINが設定されていません。管理者メニューで設定してください'
  if (!verifyPin(pin, s.kiosk_pin_hash)) {
    await recordPinFailure()
    return 'PINが違います'
  }
  return null
}

export async function unlockKiosk(pin: string) {
  const error = await checkPin(pin)
  if (error) return { error }
  await startKioskSession()
  refresh()
  return { ok: true }
}

export async function lockKiosk(pin: string) {
  const error = await checkPin(pin)
  if (error) return { error }
  await endKioskSession()
  refresh()
  return { ok: true }
}

/** 一定時間操作がないときの自動ロック（PIN不要） */
export async function autoLockKiosk() {
  await endKioskSession()
  refresh()
}

/** タブレットからの到着登録。今日の練習の対象の子だけ */
export async function kioskArrive(childId: string) {
  if (!(await kioskSessionValid())) return { error: 'タブレットがロックされています。コーチにPINで開始してもらってください' }
  const dayStart = startOfJstDay(new Date())
  const practice = await todaysPractice(dayStart, addDays(dayStart, 1))
  if (!practice) return { error: '今日の練習はありません' }
  const targets = await eventTargetChildIds(practice.id)
  if (!targets.includes(childId)) return { error: 'この練習の対象ではありません' }
  const r = await recordArrival(practice.id, childId, 'kiosk', null)
  refresh()
  return { ok: true, already: !r.created }
}

/** タブレットからの、名簿にいない人の到着（体験参加は名前、OB は pconnect.jp で OB のラベルが付いている人） */
export async function kioskGuestArrive(kind: 'trial' | 'ob', input: { name?: string; playerId?: number }) {
  if (!(await kioskSessionValid())) return { error: 'タブレットがロックされています。コーチにPINで開始してもらってください' }
  const dayStart = startOfJstDay(new Date())
  const practice = await todaysPractice(dayStart, addDays(dayStart, 1))
  if (!practice) return { error: '今日の練習はありません' }
  let name = String(input.name ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().slice(0, 40)
  let playerId: number | null = null
  if (kind === 'ob' && input.playerId != null) {
    if (!bridgeConfigured()) return { error: 'OB の一覧を読み込めません。名前を入力してください' }
    const ob = (await ratingBridge.playersWithLabel('OB').catch(() => [])).find((p) => p.id === input.playerId)
    if (!ob) return { error: 'OB の一覧に見つかりませんでした' }
    name = ob.name
    playerId = ob.id
  }
  if (kind !== 'trial' && kind !== 'ob') return { error: '種類が正しくありません' }
  if (!name) return { error: '名前を入力してください' }
  if (playerId != null) {
    const [dup] = await sql`select 1 from guest_arrivals where event_id = ${practice.id} and rating_player_id = ${playerId} and kind = 'ob' and cancelled_at is null`
    if (dup) {
      refresh()
      return { ok: true, name, already: true }
    }
  }
  try {
    await sql`insert into guest_arrivals (event_id, kind, name, rating_player_id) values (${practice.id}, ${kind}, ${name}, ${playerId})`
  } catch (e) {
    if ((e as { code?: string }).code === '42P01') return { error: '体験・OBの受付はまだ準備中です。コーチに伝えてください' }
    throw e
  }
  refresh()
  return { ok: true, name, already: false }
}
