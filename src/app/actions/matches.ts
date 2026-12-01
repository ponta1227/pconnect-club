'use server'

import { redirect } from 'next/navigation'
import { refresh } from 'next/cache'
import { assertAdmin, requireUser } from '@/lib/auth'
import { sql } from '@/lib/db'
import { BridgeError, ratingBridge } from '@/lib/rating-bridge'
import { fmtDate } from '@/lib/time'

// ランダムマッチ（pconnect.jp の部内戦）を管理者がクラブのアプリから操作する。すべて管理者だけ。

async function admin() {
  const user = await requireUser()
  assertAdmin(user)
  return user
}

const msg = (e: unknown) => (e instanceof BridgeError ? e.message : 'うまくいきませんでした。もう一度お試しください')

/** 選んだ人でランダムマッチを作る */
export async function createMatchSession(formData: FormData) {
  await admin()
  const ids = [...new Set(formData.getAll('player_ids').map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0))]
  const name = String(formData.get('name') ?? '').trim().slice(0, 60) || `${fmtDate(new Date())} ランダムマッチ`
  const type = formData.get('match_type') === 'roundrobin' ? 'roundrobin' : 'random'
  if (ids.length < 2) redirect('/admin/matches?error=' + encodeURIComponent('2人以上を選んでください'))
  let sid: number
  try {
    sid = (await ratingBridge.create(name, ids, type)).id
  } catch (e) {
    redirect('/admin/matches?error=' + encodeURIComponent(msg(e)))
  }
  redirect(`/admin/matches/${sid}`)
}

/** 勝った人を記録する（もう一度押すと取り消し） */
export async function setMatchWinner(sid: number, gameId: number, winnerId: number | null): Promise<{ error?: string }> {
  await admin()
  try {
    if (winnerId == null) await ratingBridge.reset(sid, gameId)
    else await ratingBridge.submit(sid, gameId, winnerId)
  } catch (e) {
    return { error: msg(e) }
  }
  refresh()
  return {}
}

/** 試合を「進行中」にする／進行中を取り消す */
export async function setGameInProgress(sid: number, gameId: number, on: boolean): Promise<{ error?: string }> {
  await admin()
  try {
    if (on) await ratingBridge.start(sid, gameId)
    else await ratingBridge.cancel(sid, gameId)
  } catch (e) {
    return { error: msg(e) }
  }
  refresh()
  return {}
}

/** 終わりにしてレーティングに反映する（pconnect.jp の「途中終了・確定」） */
export async function finalizeMatchSession(sid: number): Promise<{ error?: string }> {
  await admin()
  try {
    await ratingBridge.finalize(sid)
  } catch (e) {
    return { error: msg(e) }
  }
  refresh()
  return {}
}

/** お子さんと pconnect.jp の選手をつなぐ（null で外す） */
export async function linkRatingPlayer(childId: string, playerId: number | null): Promise<{ error?: string }> {
  await admin()
  const pid = playerId != null && Number.isInteger(playerId) && playerId > 0 ? playerId : null
  if (pid != null) {
    const [other] = await sql<{ full_name: string }[]>`select full_name from children where rating_player_id = ${pid} and id <> ${childId}`
    if (other) return { error: `その選手はすでに「${other.full_name}」さんとつながっています` }
  }
  await sql`update children set rating_player_id = ${pid} where id = ${childId}`
  refresh()
  return {}
}

/** pconnect.jp の全選手から名前で探す（P-CONNECT 以外の所属の選手もつなげるように） */
export async function searchRatingPlayers(q: string): Promise<{ players: { id: number; name: string; rating: number; affiliation: string | null }[]; error?: string }> {
  await admin()
  const query = q.normalize('NFKC').replace(/\s+/g, '').trim().slice(0, 20)
  if (!query) return { players: [] }
  try {
    const found = await ratingBridge.players(query)
    return { players: found.map((p) => ({ id: p.id, name: p.name, rating: p.rating, affiliation: p.affiliation })) }
  } catch (e) {
    return { players: [], error: msg(e) }
  }
}

/** ランダムマッチを削除する（レーティングに反映する前のものだけ。反映済みは消してもレーティングが戻らないため不可） */
export async function deleteMatchSession(sid: number): Promise<{ error?: string }> {
  await admin()
  try {
    const s = await ratingBridge.session(sid)
    if (s.status === 'completed') return { error: 'レーティングに反映済みのランダムマッチは削除できません' }
    await ratingBridge.remove(sid)
  } catch (e) {
    return { error: msg(e) }
  }
  redirect('/admin/matches')
}
