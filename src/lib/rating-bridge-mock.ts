import 'server-only'
// テスト・開発用の pconnect.jp の偽物（PCONNECT_BRIDGE_URL=mock のとき）。メモリ上だけで動く。
type P = { id: number; name: string; rating: number; affiliation: string; label: string; annual_registered: number }
type G = { id: number; round_number: number; match_order: number; player1_id: number; player2_id: number; winner_id: number | null; status: string }
type S = { id: number; name: string; match_type: string; status: string; created_at: string; current_round: number; players: number[]; games: G[] }

const g = globalThis as unknown as { __mockBridge?: { players: P[]; sessions: S[]; seq: number } }
function store() {
  g.__mockBridge ??= {
    players: [
      { id: 1, name: '本田司', rating: 2240, affiliation: 'P-CONNECT', label: 'コーチ', annual_registered: 1 },
      { id: 2, name: '山田太郎', rating: 1650, affiliation: 'P-CONNECT', label: '', annual_registered: 1 },
      { id: 3, name: '山田花子', rating: 1420, affiliation: 'P-CONNECT', label: '', annual_registered: 1 },
      { id: 4, name: '鈴木一郎', rating: 1580, affiliation: 'P-CONNECT', label: '', annual_registered: 1 },
      { id: 5, name: '佐藤', rating: 1200, affiliation: 'P-CONNECT', label: '', annual_registered: 0 },
      { id: 7, name: '田中次郎', rating: 1300, affiliation: '朝霞西小', label: '', annual_registered: 0 },
      { id: 6, name: '高橋OB', rating: 1900, affiliation: '個人', label: 'OB', annual_registered: 0 },
      { id: 8, name: '佐々木 健', rating: 1500, affiliation: '個人', label: '現役', annual_registered: 0 },
    ],
    sessions: [],
    seq: 100,
  }
  return g.__mockBridge
}

export function mockBridge(path: string, method: string, body: unknown): unknown {
  const st = store()
  const b = (body ?? {}) as { name?: string; player_ids?: number[]; winner_id?: number }
  const name = (pid: number) => st.players.find((p) => p.id === pid)!
  const view = (s: S) => ({
    ...s,
    participant_count: s.players.length,
    game_total: s.games.length,
    game_done: s.games.filter((x) => x.status === 'completed').length,
    participants: s.players.map((pid) => ({ player_id: pid, name: name(pid).name, rating: name(pid).rating, label: name(pid).label })),
    games: s.games.map((x) => ({ ...x, player1_name: name(x.player1_id).name, player2_name: name(x.player2_id).name, player1_rating: name(x.player1_id).rating, player2_rating: name(x.player2_id).rating })),
  })
  let m: RegExpMatchArray | null
  if (path.startsWith('/players?ids=')) {
    const ids = path.split('ids=')[1].split(',').map(Number)
    return st.players.filter((p) => ids.includes(p.id))
  }
  if (path.startsWith('/players?label=')) {
    const label = decodeURIComponent(path.split('label=')[1])
    return st.players.filter((p) => p.label.split(/[,、，]/).map((x) => x.trim()).includes(label))
  }
  if (path.startsWith('/players')) {
    const q = decodeURIComponent(path.split('q=')[1] ?? '')
    return st.players.filter((p) => (q ? p.name.replace(/\s/g, '').includes(q) : p.affiliation === 'P-CONNECT')).sort((a, z) => z.rating - a.rating)
  }
  if (path === '/records') return []
  if (path === '/internal' && method === 'GET') return st.sessions.map(view).reverse()
  if (path === '/internal' && method === 'POST') {
    const ids = b.player_ids ?? []
    const s: S = { id: ++st.seq, name: b.name ?? '', match_type: 'random', status: 'active', created_at: new Date().toISOString(), current_round: 0, players: ids, games: [] }
    // 総当たりの組み合わせをラウンドに分ける（サークル法）
    const list: (number | null)[] = [...ids]
    if (list.length % 2) list.push(null)
    const n = list.length
    const rot = list.slice(1)
    let gid = s.id * 1000
    for (let r = 0; r < n - 1; r++) {
      const cur = [list[0], ...rot]
      let order = 0
      for (let i = 0; i < n / 2; i++) {
        const a = cur[i]
        const z = cur[n - 1 - i]
        if (a != null && z != null) s.games.push({ id: ++gid, round_number: r + 1, match_order: order++, player1_id: a, player2_id: z, winner_id: null, status: 'pending' })
      }
      rot.unshift(rot.pop()!)
    }
    s.current_round = n - 1
    st.sessions.push(s)
    return { id: s.id }
  }
  if ((m = path.match(/^\/internal\/(\d+)$/)) && method === 'DELETE') {
    st.sessions = st.sessions.filter((x) => x.id !== Number(m![1]))
    return { message: 'ok' }
  }
  if ((m = path.match(/^\/internal\/(\d+)$/))) {
    const s = st.sessions.find((x) => x.id === Number(m![1]))
    if (!s) throw new Error('部内戦が見つかりません')
    return view(s)
  }
  if ((m = path.match(/^\/internal\/(\d+)\/games\/(\d+)\/(submit|reset|start|cancel)$/))) {
    const s = st.sessions.find((x) => x.id === Number(m![1]))!
    const game = s.games.find((x) => x.id === Number(m![2]))!
    if (m[3] === 'submit') Object.assign(game, { winner_id: b.winner_id ?? null, status: 'completed' })
    else if (m[3] === 'start') game.status = game.status === 'pending' ? 'in_progress' : game.status
    else if (m[3] === 'cancel') game.status = game.status === 'in_progress' ? 'pending' : game.status
    else Object.assign(game, { winner_id: null, status: 'pending' })
    return { message: 'ok' }
  }
  if ((m = path.match(/^\/internal\/(\d+)\/finalize$/))) {
    const s = st.sessions.find((x) => x.id === Number(m![1]))!
    for (const x of s.games) {
      if (x.status !== 'completed' || !x.winner_id) continue
      const w = name(x.winner_id)
      const l = name(x.winner_id === x.player1_id ? x.player2_id : x.player1_id)
      const e = 1 / (1 + 10 ** ((l.rating - w.rating) / 400))
      w.rating = Math.round((w.rating + 32 * (1 - e)) * 10) / 10
      l.rating = Math.round((l.rating - 32 * (1 - e)) * 10) / 10
    }
    s.status = 'completed'
    return { message: 'ok' }
  }
  throw new Error('mock: unknown ' + method + ' ' + path)
}
