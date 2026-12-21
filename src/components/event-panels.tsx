'use client'

import { useState, useTransition } from 'react'
import {
  addArrivalManually,
  cancelArrival,
  cancelEvent,
  deleteEvent,
  reopenEvent,
  setEntryDone,
  answerRsvp,
  nudgeUnanswered,
  setPayment,
  reportAbsence,
  withdrawAbsence,
} from '@/app/actions/events'
import { joinExtra, leaveExtra } from '@/app/actions/attendance'

function useAction() {
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const run = (fn: () => Promise<unknown>, done?: (r: unknown) => void) =>
    start(async () => {
      setError(null)
      setInfo(null)
      try {
        const r = await fn()
        done?.(r)
      } catch (e) {
        setError(e instanceof Error ? e.message : 'エラーが発生しました')
      }
    })
  return { pending, error, info, setInfo, run }
}

type Child = { id: string; full_name: string }

/** 管理者: 参加費を徴収したか（ボタンで切り替え）とメモ */
export function PaymentCell({ rsvpId, name, paid, note }: { rsvpId: string; name: string; paid: boolean; note: string }) {
  const a = useAction()
  const [value, setValue] = useState(note)
  const [memo, setMemo] = useState(note !== '')
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={a.pending}
          aria-pressed={paid}
          aria-label={`${name} の参加費を${paid ? '未徴収に戻す' : '徴収済みにする'}`}
          onClick={() => a.run(() => setPayment(rsvpId, !paid, value))}
          className={`btn btn-sm flex-1 ${paid ? 'bg-ok-soft text-ok' : 'border border-ball bg-white text-ball-ink'}`}
        >
          {a.pending ? '…' : paid ? '✓ 参加費 徴収済み' : '参加費 未徴収（押すと徴収済み）'}
        </button>
        {!memo && (
          <button type="button" className="btn-ghost btn-sm text-xs" onClick={() => setMemo(true)}>
            メモ
          </button>
        )}
      </div>
      {memo && (
        <input
          className="input !min-h-8 py-1 text-xs"
          placeholder="メモ（例：現金で受取、次回払い）"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onBlur={() => value !== note && a.run(() => setPayment(rsvpId, paid, value))}
          maxLength={200}
          aria-label={`${name} の参加費のメモ`}
        />
      )}
      {a.error && <p className="text-xs text-danger">{a.error}</p>}
    </div>
  )
}

/** 管理者: 未回答の子の一覧。その場で代理回答でき、まとめて催促も送れる */
export function UnansweredList({ eventId, kids }: { eventId: string; kids: (Child & { has_guardian: boolean })[] }) {
  const a = useAction()
  const [busy, setBusy] = useState<string | null>(null)
  if (kids.length === 0) return <p className="text-sm text-muted">全員が回答済みです。</p>
  const reachable = kids.filter((k) => k.has_guardian).length
  const answer = (id: string, v: 'going' | 'declined') => {
    setBusy(id)
    a.run(() => answerRsvp(eventId, id, v), () => setBusy(null))
  }
  return (
    <div className="space-y-3">
      <button
        type="button"
        className="btn-primary w-full"
        disabled={a.pending || reachable === 0}
        onClick={() =>
          a.run(
            () => nudgeUnanswered(eventId),
            (r) => a.setInfo(`${(r as { sent: number }).sent}人の保護者に、回答のお願いを送りました`),
          )
        }
      >
        未回答の保護者に催促を送る
      </button>
      {a.info && <p className="rounded-xl bg-ok-soft px-3 py-2 text-sm text-ok">{a.info}</p>}
      {a.error && <p className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{a.error}</p>}
      <ul className="divide-y divide-line">
        {kids.map((k) => (
          <li key={k.id} className="flex min-h-12 items-center gap-2 py-1.5">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{k.full_name}</span>
              {!k.has_guardian && <span className="block text-xs text-ball-ink">保護者が未登録のため、通知が届きません</span>}
            </span>
            <button type="button" className="btn-secondary btn-sm" disabled={a.pending} onClick={() => answer(k.id, 'going')} aria-label={`${k.full_name} を参加にする`}>
              {busy === k.id ? '…' : '参加'}
            </button>
            <button type="button" className="btn-secondary btn-sm" disabled={a.pending} onClick={() => answer(k.id, 'declined')} aria-label={`${k.full_name} を見送りにする`}>
              見送り
            </button>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted">電話や口頭で聞いた回答は、ここで代わりに入力できます。</p>
    </div>
  )
}

/** 管理者: 子どもを選んで手動で到着登録 */
export function AdminChildPicker({ eventId, kids: children }: { eventId: string; kids: Child[] }) {
  const a = useAction()
  const [id, setId] = useState('')
  if (children.length === 0) return null
  return (
    <div className="flex gap-2">
      <select className="input flex-1" value={id} onChange={(e) => setId(e.target.value)} aria-label="手動で到着登録する子">
        <option value="">手動で到着登録…</option>
        {children.map((c) => (
          <option key={c.id} value={c.id}>{c.full_name}</option>
        ))}
      </select>
      <button className="btn-secondary" disabled={!id || a.pending} onClick={() => a.run(() => addArrivalManually(eventId, id), () => setId(''))}>
        登録
      </button>
      {a.error && <p className="text-xs text-danger">{a.error}</p>}
    </div>
  )
}

export function CancelArrivalButton({ arrivalId, name }: { arrivalId: string; name: string }) {
  const a = useAction()
  return (
    <button
      className="text-xs text-danger underline"
      disabled={a.pending}
      onClick={() => confirm(`${name}さんの到着を取り消しますか？（通知は送られません）`) && a.run(() => cancelArrival(arrivalId))}
    >
      取消
    </button>
  )
}

/** 管理者: 大会に申し込んだかの印 */
export function EntryDoneButton({ eventId, done, compact = false }: { eventId: string; done: boolean; compact?: boolean }) {
  const [pending, start] = useTransition()
  const [error, setError] = useState('')
  const toggle = () =>
    start(async () => {
      try {
        setError('')
        await setEntryDone(eventId, !done)
      } catch (e) {
        setError(e instanceof Error ? e.message : '保存できませんでした')
      }
    })
  return (
    <>
      <button type="button" className={done ? 'btn-secondary btn-sm' : compact ? 'btn-primary btn-sm' : 'btn-primary'} disabled={pending} onClick={toggle}>
        {done ? '申込済みを取り消す' : '申し込みました'}
      </button>
      {error && <p className="text-sm text-danger">{error}</p>}
    </>
  )
}

/** 管理者: 予定の削除だけ（編集画面の下に出す） */
export function EventDeletePanel({ eventId, series }: { eventId: string; series: boolean }) {
  const a = useAction()
  const [open, setOpen] = useState(false)
  const [scope, setScope] = useState<'this' | 'following' | 'all'>('this')
  return (
    <section className="card mt-8 space-y-3 p-4">
      <h2 className="font-bold">この予定を削除</h2>
      {!open ? (
        <button className="btn-secondary w-full text-danger" onClick={() => setOpen(true)}>
          この予定を削除する
        </button>
      ) : (
        <div className="space-y-2 rounded-xl bg-danger-soft p-3">
          {series &&
            (
              [
                ['this', 'この予定のみ'],
                ['following', 'これ以降すべて'],
                ['all', 'すべて'],
              ] as const
            ).map(([v, l]) => (
              <label key={v} className="flex items-center gap-2 text-sm">
                <input type="radio" checked={scope === v} onChange={() => setScope(v)} className="h-4 w-4" /> {l}
              </label>
            ))}
          <p className="text-xs text-danger">参加登録・到着記録も削除され、元に戻せません。休みの日は「中止」をおすすめします。通知は送られません。</p>
          <div className="flex gap-2">
            <button className="btn-secondary flex-1" disabled={a.pending} onClick={() => setOpen(false)}>
              やめる
            </button>
            <button className="btn-danger flex-1" disabled={a.pending} onClick={() => a.run(() => deleteEvent(eventId, scope))}>
              削除する
            </button>
          </div>
        </div>
      )}
      {a.error && <p className="text-sm text-danger">{a.error}</p>}
    </section>
  )
}

/** 管理者: 中止・再開・削除 */
export function EventAdminActions({ eventId, cancelled, series }: { eventId: string; cancelled: boolean; series: boolean }) {
  const a = useAction()
  const [mode, setMode] = useState<'none' | 'cancel' | 'delete'>('none')
  const [urgent, setUrgent] = useState(true)
  const [scope, setScope] = useState<'this' | 'following' | 'all'>('this')
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {cancelled ? (
          <button className="btn-secondary btn-sm" disabled={a.pending} onClick={() => a.run(() => reopenEvent(eventId))}>中止を取り消す</button>
        ) : (
          <button className="btn-secondary btn-sm text-danger" onClick={() => setMode(mode === 'cancel' ? 'none' : 'cancel')}>中止にする</button>
        )}
        <button className="btn-secondary btn-sm text-danger" onClick={() => setMode(mode === 'delete' ? 'none' : 'delete')}>削除</button>
      </div>
      {mode === 'cancel' && (
        <div className="space-y-2 rounded-xl bg-danger-soft p-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} className="h-5 w-5" />
            緊急扱い（通知OFFの人にもメールで届けます）
          </label>
          <button className="btn-danger w-full" disabled={a.pending} onClick={() => a.run(() => cancelEvent(eventId, urgent), () => setMode('none'))}>
            中止にして通知する
          </button>
        </div>
      )}
      {mode === 'delete' && (
        <div className="space-y-2 rounded-xl bg-danger-soft p-3">
          {series &&
            (
              [
                ['this', 'この予定のみ'],
                ['following', 'これ以降すべて'],
                ['all', 'すべて'],
              ] as const
            ).map(([v, l]) => (
              <label key={v} className="flex items-center gap-2 text-sm">
                <input type="radio" checked={scope === v} onChange={() => setScope(v)} className="h-4 w-4" /> {l}
              </label>
            ))}
          <p className="text-xs text-danger">参加登録・到着記録も削除されます。休みの日は「中止」をおすすめします。</p>
          <button className="btn-danger w-full" disabled={a.pending} onClick={() => a.run(() => deleteEvent(eventId, scope))}>削除する</button>
        </div>
      )}
      {a.error && <p className="text-sm text-danger">{a.error}</p>}
    </div>
  )
}

type AttKid = { id: string; full_name: string; regular: boolean; balance: number; plan: 'none' | 'weekly1' | 'weekly2plus' | 'high' | 'leave' }

/** 管理者: 子どもを選んで、欠席・遅刻・早退の連絡や、振替（参加曜日以外の日）での参加を代わりに登録する */
export function AdminAttendanceForm({ eventId, kids, selfPractice }: { eventId: string; kids: AttKid[]; selfPractice: boolean }) {
  const a = useAction()
  const [id, setId] = useState('')
  const [kind, setKind] = useState<'absent' | 'late' | 'early' | 'join'>('absent')
  const [time, setTime] = useState('')
  const [reason, setReason] = useState('')
  const kid = kids.find((k) => k.id === id)
  const canJoin = !!kid && (selfPractice || (!kid.regular && kid.plan !== 'none'))
  const high = kid?.plan === 'high'
  // 高校生は欠席・遅刻・早退の考え方がないので「参加」だけ
  const kinds: [typeof kind, string][] = high
    ? [['join', '参加']]
    : [
        ['absent', '欠席'],
        ['late', '遅刻'],
        ['early', '早退'],
        ['join', selfPractice ? '参加' : '振替で参加'],
      ]
  const curKind = high ? 'join' : kind
  const submit = () =>
    a.run(
      () => (curKind === 'join' ? joinExtra(eventId, id) : reportAbsence({ eventId, childId: id, kind: curKind, atTime: curKind === 'absent' ? '' : time, reason })),
      () => {
        a.setInfo(`${kid?.full_name}さんの${kinds.find((k) => k[0] === curKind)?.[1]}を登録しました`)
        setId('')
        setTime('')
        setReason('')
      },
    )
  return (
    <div className="space-y-3">
      <select className="input" value={id} onChange={(e) => setId(e.target.value)} aria-label="欠席・振替を登録する子">
        <option value="">子どもを選ぶ…</option>
        {kids.map((k) => (
          <option key={k.id} value={k.id}>
            {k.full_name}
            {k.regular ? '（参加曜日）' : k.plan === 'high' ? '（高校生）' : k.plan === 'leave' ? '（休会中）' : ''}
          </option>
        ))}
      </select>
      {kid && (
        <>
          <div className={`grid ${high ? 'grid-cols-1' : 'grid-cols-4'} gap-1 rounded-xl bg-bg p-1 text-sm font-semibold`} role="radiogroup" aria-label="登録する内容">
            {kinds.map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={curKind === k}
                disabled={k === 'join' && !canJoin}
                onClick={() => setKind(k)}
                className={`rounded-lg py-2 ${curKind === k ? 'bg-white shadow-sm' : 'text-muted'} disabled:opacity-40`}
              >
                {label}
              </button>
            ))}
          </div>
          {curKind === 'join' ? (
            <p className="text-xs text-muted">
              {selfPractice
                ? '自主練への参加として登録します（振替は使いません）。'
                : kid.plan === 'high'
                  ? '高校生なので、振替は使わずに参加として登録します。'
                : kid.plan === 'weekly1' || kid.plan === 'leave'
                  ? `${kid.plan === 'leave' ? '休会中なので、' : ''}振替を1回使います（いまの残り ${kid.balance}回）。`
                  : '参加曜日が2日以上の子なので、振替は使わずに参加として登録します。'}
            </p>
          ) : (
            <>
              {curKind !== 'absent' && (
                <label className="block text-sm">
                  <span className="label">{kind === 'late' ? '来る時刻' : '帰る時刻'}</span>
                  <input type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} />
                </label>
              )}
              <label className="block text-sm">
                <span className="label">理由（任意）</span>
                <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="例: 電話で連絡あり" />
              </label>
              {kind === 'absent' && <p className="text-xs text-muted">{kid.regular && !selfPractice ? '参加曜日の欠席なので、振替が1回たまります。' : '参加曜日ではないので、参加の取り消しとして扱います（使った振替は戻ります）。'}</p>}
            </>
          )}
          <button type="button" className="btn-primary w-full" disabled={a.pending || (curKind === 'join' && !canJoin)} onClick={submit}>
            登録する
          </button>
        </>
      )}
      {a.error && <p className="text-sm text-danger">{a.error}</p>}
      {a.info && <p className="text-sm font-semibold text-ok">{a.info}</p>}
    </div>
  )
}

/** 管理者: 欠席などの連絡を取り消す（たまった振替も戻る） */
export function WithdrawAbsenceButton({ eventId, childId, name }: { eventId: string; childId: string; name: string }) {
  const a = useAction()
  return (
    <button className="text-xs text-danger underline" disabled={a.pending} onClick={() => confirm(`${name}さんの連絡を取り消しますか？`) && a.run(() => withdrawAbsence(eventId, childId))}>
      取消
    </button>
  )
}

/** 管理者: 振替・追加での参加を取り消す（使った振替は戻る） */
export function LeaveExtraButton({ eventId, childId, name }: { eventId: string; childId: string; name: string }) {
  const a = useAction()
  return (
    <button className="text-xs text-danger underline" disabled={a.pending} onClick={() => confirm(`${name}さんの参加を取り消しますか？（使った振替は戻ります）`) && a.run(() => leaveExtra(eventId, childId))}>
      取消
    </button>
  )
}
