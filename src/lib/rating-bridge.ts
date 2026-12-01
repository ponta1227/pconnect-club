import 'server-only'
import { env } from './env'

// pconnect.jp（レーティング管理システム）の「部内戦」を使うための窓口。
// 記録とレーティングは pconnect.jp 側にあり、クラブのアプリは操作と表示だけをする（大会のレーティングと同じ点数のまま）。
// 管理者だけが使う。呼ぶ側（Server Action・ページ）で必ず requireAdmin / assertAdmin を通すこと。

export type RatingPlayer = { id: number; name: string; rating: number; affiliation: string | null; label: string | null; annual_registered: number }
export type MatchSessionSummary = { id: number; name: string; match_type: 'random' | 'roundrobin'; status: string; created_at: string; participant_count: number; game_total: number; game_done: number | null }
export type MatchGame = {
  id: number
  round_number: number
  match_order: number
  player1_id: number
  player2_id: number
  player1_name: string
  player2_name: string
  player1_rating: number
  player2_rating: number
  winner_id: number | null
  status: string
}
export type MatchSession = MatchSessionSummary & {
  participants: { player_id: number; name: string; rating: number; label: string | null }[]
  games: MatchGame[]
  current_round: number
}
export type MatchRecord = { player_id: number; wins: number; losses: number }

export class BridgeError extends Error {}

export function bridgeConfigured() {
  return env.ratingBridgeUrl() === 'mock' || env.ratingBridgeKey() !== ''
}

async function call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  if (env.ratingBridgeUrl() === 'mock') {
    const { mockBridge } = await import('./rating-bridge-mock')
    return mockBridge(path, init.method ?? 'GET', init.body) as T
  }
  if (!env.ratingBridgeKey()) throw new BridgeError('pconnect.jp との連携の合言葉が設定されていません')
  let res: Response
  try {
    res = await fetch(env.ratingBridgeUrl() + path, {
      method: init.method ?? 'GET',
      headers: { 'x-club-key': env.ratingBridgeKey(), ...(init.body ? { 'content-type': 'application/json' } : {}) },
      body: init.body ? JSON.stringify(init.body) : undefined,
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    })
  } catch {
    throw new BridgeError('pconnect.jp につながりませんでした。少し待ってからもう一度お試しください')
  }
  if (res.status === 401) throw new BridgeError('pconnect.jp との連携の合言葉が合っていません')
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null
  if (!res.ok) throw new BridgeError(data?.error || `pconnect.jp でエラーが起きました（${res.status}）`)
  return data as T
}

const id = (n: number) => {
  if (!Number.isInteger(n) || n <= 0) throw new BridgeError('番号が正しくありません')
  return n
}

export const ratingBridge = {
  /** P-CONNECT 所属の選手（レーティングの高い順）。q を渡すと全選手から名前で探す */
  players: (q = '') => call<RatingPlayer[]>(`/players${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  /** 番号で選手を取り出す（P-CONNECT 以外の所属でつないだ子のため） */
  playersByIds: (ids: number[]) => (ids.length ? call<RatingPlayer[]>(`/players?ids=${ids.map(id).join(',')}`) : Promise.resolve([] as RatingPlayer[])),
  /** ラベル（OB・コーチなど）が付いている選手（名前順） */
  playersWithLabel: (label: string) => call<RatingPlayer[]>(`/players?label=${encodeURIComponent(label)}`),
  records: () => call<MatchRecord[]>('/records'),
  sessions: () => call<MatchSessionSummary[]>('/internal'),
  session: (sid: number) => call<MatchSession>(`/internal/${id(sid)}`),
  create: (name: string, playerIds: number[], matchType: 'random' | 'roundrobin' = 'random') =>
    call<{ id: number }>('/internal', { method: 'POST', body: { name, match_type: matchType, player_ids: playerIds.map(id) } }),
  submit: (sid: number, gameId: number, winnerId: number) =>
    call<{ message: string }>(`/internal/${id(sid)}/games/${id(gameId)}/submit`, { method: 'POST', body: { games: [], winner_id: id(winnerId) } }),
  start: (sid: number, gameId: number) => call<{ message: string }>(`/internal/${id(sid)}/games/${id(gameId)}/start`, { method: 'POST' }),
  cancel: (sid: number, gameId: number) => call<{ message: string }>(`/internal/${id(sid)}/games/${id(gameId)}/cancel`, { method: 'POST' }),
  reset: (sid: number, gameId: number) => call<{ message: string }>(`/internal/${id(sid)}/games/${id(gameId)}/reset`, { method: 'POST' }),
  nextRound: (sid: number) => call<{ round: number }>(`/internal/${id(sid)}/next-round`, { method: 'POST' }),
  remove: (sid: number) => call<{ message: string }>(`/internal/${id(sid)}`, { method: 'DELETE' }),
  finalize: (sid: number) => call<{ message: string }>(`/internal/${id(sid)}/finalize`, { method: 'POST' }),
}

/** 部内戦のその日の順位（勝ち数→レーティングの順） */
export function standings(s: MatchSession) {
  const rows = new Map(s.participants.map((p) => [p.player_id, { ...p, wins: 0, losses: 0 }]))
  for (const g of s.games) {
    if (g.status !== 'completed' || !g.winner_id) continue
    const loser = g.winner_id === g.player1_id ? g.player2_id : g.player1_id
    const w = rows.get(g.winner_id)
    const l = rows.get(loser)
    if (w) w.wins++
    if (l) l.losses++
  }
  return [...rows.values()].sort((a, b) => b.wins - a.wins || a.losses - b.losses || b.rating - a.rating)
}
