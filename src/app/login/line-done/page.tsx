import Link from 'next/link'
import { Logo } from '@/components/logo'

export const metadata = { title: 'ログインしました' }

// LINEアプリから、ログインを始めたのとは別のブラウザに戻ってきたときの案内
export default function LineDonePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 px-6 py-10 text-center">
      <Logo className="mx-auto h-16 w-16" />
      <h1 className="text-xl font-bold">ログインできました</h1>
      <p className="text-sm text-muted">
        ホーム画面に追加したアイコンから始めた方は、そのアイコンからアプリを開き直してください。自動でログインします。
      </p>
      <Link href="/" className="btn w-full">この画面のまま使う</Link>
    </main>
  )
}
