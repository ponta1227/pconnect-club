import Link from 'next/link'
import { requireAdmin } from '@/lib/auth'
import { BridgeError, bridgeConfigured, ratingBridge, type MatchSessionSummary, type RatingPlayer } from '@/lib/rating-bridge'
import { arrivedToday, guessPlayer, guestsToday, withLinkedPlayers } from '@/lib/matches'
import { createMatchSession } from '@/app/actions/matches'
import { fmtDate } from '@/lib/time'
import { Empty, Notice, Page, PageHeader } from '@/components/ui'
import { SubmitButton } from '@/components/client'
import { PlayerLinker } from '@/components/matches'

export const metadata = { title: 'ランダムマッチ' }

export default async function MatchesPage({ searchParams }: PageProps<'/admin/matches'>) {
  await requireAdmin()
  const sp = await searchParams
  const error = typeof sp.error === 'string' ? sp.error : null
  if (!bridgeConfigured()) {
    return (
      <>
        <PageHeader title="ランダムマッチ" back="/admin" />
        <Page>
          <Notice tone="warn">pconnect.jp との連携の合言葉（PCONNECT_BRIDGE_KEY）がまだ設定されていません。設定すると、ここからランダムマッチを作れます。</Notice>
        </Page>
      </>
    )
  }
  let players: RatingPlayer[] = []
  let sessions: MatchSessionSummary[] = []
  let bridgeError: string | null = null
  try {
    ;[players, sessions] = await Promise.all([ratingBridge.players(), ratingBridge.sessions()])
  } catch (e) {
    bridgeError = e instanceof BridgeError ? e.message : 'pconnect.jp から読み込めませんでした'
  }
  const [kids, guests] = await Promise.all([arrivedToday(), guestsToday()])
  // OB（pconnect.jp の選手として来た人）も今日いる人に入れる
  const obPlayers = guests.filter((g) => g.rating_player_id != null)
  const trials = guests.filter((g) => g.rating_player_id == null)
  const byId = bridgeError ? new Map<number, RatingPlayer>() : await withLinkedPlayers(players, [...kids.map((k) => k.rating_player_id), ...guests.map((g) => g.rating_player_id)])
  const taken = new Set(kids.map((k) => k.rating_player_id).filter((x): x is number => x != null))
  const linked = kids
    .filter((k) => k.rating_player_id != null && byId.has(k.rating_player_id))
    .map((k) => ({ kid: k, player: byId.get(k.rating_player_id!)! }))
    .sort((a, b) => b.player.rating - a.player.rating)
  const unlinked = kids.filter((k) => k.rating_player_id == null || !byId.has(k.rating_player_id))
  const todayList = [
    ...linked.map(({ kid, player }) => ({ key: kid.id, name: kid.full_name, player, tag: '' })),
    ...obPlayers
      .filter((g) => !linked.some((l) => l.player.id === g.rating_player_id))
      .map((g) => ({ key: g.id, name: g.name, player: byId.get(g.rating_player_id!) ?? { id: g.rating_player_id!, name: g.name, rating: 0, affiliation: null, label: 'OB', annual_registered: 0 }, tag: 'OB' })),
  ].sort((a, b) => b.player.rating - a.player.rating)
  const others = players.filter((p) => !todayList.some((l) => l.player.id === p.id))
  const options = players.map((p) => ({ id: p.id, name: p.name, rating: p.rating }))
  const running = sessions.filter((s) => s.status !== 'completed').slice(0, 5)
  const recent = sessions.filter((s) => s.status === 'completed').slice(0, 10)

  return (
    <>
      <PageHeader title="ランダムマッチ" back="/admin" action={<Link href="/admin/matches/ranking" className="btn-secondary btn-sm">ランキング</Link>} />
      <Page className="space-y-4">
        {error && <Notice tone="danger">{error}</Notice>}
        {bridgeError && <Notice tone="danger">{bridgeError}</Notice>}

        {running.length > 0 && (
          <section className="card space-y-2 p-4">
            <h2 className="font-bold">進行中</h2>
            <ul className="divide-y divide-line">
              {running.map((s) => (
                <li key={s.id}>
                  <Link href={`/admin/matches/${s.id}`} className="flex min-h-12 items-center justify-between gap-2 py-2">
                    <span className="font-semibold">{s.name}</span>
                    <span className="num text-sm text-muted">
                      {s.participant_count}人・{s.game_done ?? 0}試合
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <p className="text-right text-sm">
          <Link href="/admin/matches/links" className="text-brand underline">
            すべての子の pconnect.jp の選手を確認・つなぐ
          </Link>
        </p>
        {unlinked.length > 0 && (
          <section className="card space-y-3 p-4">
            <h2 className="font-bold">pconnect.jp の選手とまだつながっていない子</h2>
            <p className="text-sm text-muted">今日到着した子のうち、レーティングの選手が決まっていない子です。つなぐと下の「今日いる人」に入ります。一度つなげば次からは自動です。</p>
            <ul className="space-y-3">
              {unlinked.map((k) => (
                <li key={k.id} className="space-y-1">
                  <p className="font-semibold">{k.full_name}</p>
                  <PlayerLinker childId={k.id} childName={k.full_name} current={null} options={options} suggested={guessPlayer(k.full_name, players, taken)?.id ?? null} />
                </li>
              ))}
            </ul>
          </section>
        )}

        <form action={createMatchSession} className="card space-y-3 p-4">
          <h2 className="font-bold">今日のランダムマッチを作る</h2>
          <p className="text-sm text-muted">今日到着を記録した子は、はじめから選ばれています（レーティングの高い順）。コーチなどを加えるときは下の「ほかの選手」から選んでください。</p>
          <label className="block">
            <span className="label">名前</span>
            <input name="name" className="input" defaultValue={`${fmtDate(new Date())} ランダムマッチ`} maxLength={60} />
          </label>
          <fieldset className="space-y-1">
            <legend className="label">
              今日いる人 <span className="num">{todayList.length}</span>人
            </legend>
            {todayList.length === 0 ? (
              <p className="text-sm text-muted">{unlinked.length > 0 ? '上で pconnect.jp の選手とつなぐと、ここに入ります。' : 'まだ到着が記録されていません。'}</p>
            ) : (
              <ol className="divide-y divide-line rounded-xl border border-line">
                {todayList.map(({ key, name, player, tag }, i) => (
                  <li key={key}>
                    <label className="flex min-h-11 items-center gap-3 px-3">
                      <input type="checkbox" name="player_ids" value={player.id} defaultChecked className="h-5 w-5" />
                      <span className="num w-5 text-xs text-muted">{i + 1}</span>
                      <span className="flex-1">
                        {name}
                        {tag && <span className="ml-1 text-xs text-muted">{tag}</span>}
                      </span>
                      <span className="num text-sm text-muted">{player.rating ? Math.round(player.rating) : ''}</span>
                    </label>
                  </li>
                ))}
              </ol>
            )}
            {trials.length > 0 && <p className="pt-1 text-xs text-muted">体験参加（レーティングなし）：{trials.map((t) => t.name).join('、')}</p>}
          </fieldset>
          {others.length > 0 && (
            <details className="rounded-xl border border-line">
              <summary className="cursor-pointer px-3 py-2 text-sm font-semibold">ほかの選手（{others.length}人）</summary>
              <ul className="max-h-80 divide-y divide-line overflow-y-auto">
                {others.map((p) => (
                  <li key={p.id}>
                    <label className="flex min-h-11 items-center gap-3 px-3">
                      <input type="checkbox" name="player_ids" value={p.id} className="h-5 w-5" />
                      <span className="flex-1">
                        {p.name}
                        {p.label && <span className="ml-1 text-xs text-muted">{p.label}</span>}
                      </span>
                      <span className="num text-sm text-muted">{Math.round(p.rating)}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <SubmitButton className="btn-primary w-full">選んだ人でランダムマッチを作る</SubmitButton>
          <p className="text-xs text-muted">奇数ラウンドはランダム、偶数ラウンドはレーティングの近い人どうしで組みます（pconnect.jp の部内戦と同じ）。</p>
        </form>

        <section className="space-y-2">
          <h2 className="px-1 font-bold">これまでのランダムマッチ</h2>
          {recent.length === 0 ? (
            <Empty>まだありません</Empty>
          ) : (
            <ul className="card divide-y divide-line">
              {recent.map((s) => (
                <li key={s.id}>
                  <Link href={`/admin/matches/${s.id}`} className="flex min-h-12 items-center justify-between gap-2 px-4 py-2">
                    <span>{s.name}</span>
                    <span className="num text-sm text-muted">
                      {s.participant_count}人・{s.game_done ?? 0}試合
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </Page>
    </>
  )
}
