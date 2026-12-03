import { NextResponse, type NextRequest } from 'next/server'
import { createSession, SESSION_COOKIE, sessionCookieOptions } from '@/lib/auth'
import { claimLineLogin, LINE_CLAIM_COOKIE } from '@/lib/line-login'

// LINEログインを始めた画面（ホーム画面のアプリなど）が、別のブラウザで済んだログインを受け取る
export async function POST(req: NextRequest) {
  const claim = req.cookies.get(LINE_CLAIM_COOKIE)?.value
  if (!claim) return NextResponse.json({ status: 'none' })
  const r = await claimLineLogin(claim)
  if (r === 'pending') return NextResponse.json({ status: 'pending' })
  const res = NextResponse.json({ status: r === 'none' ? 'none' : 'ok' })
  if (r !== 'none') {
    const session = await createSession(r.profileId, false)
    res.cookies.set(SESSION_COOKIE, session.token, sessionCookieOptions(session.expires))
  }
  res.cookies.delete(LINE_CLAIM_COOKIE)
  return res
}
