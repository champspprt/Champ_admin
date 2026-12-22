'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'

export default function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const router = useRouter()

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!email.trim() || !password.trim()) {
      toast.error('Please enter both email and password')
      return
    }

    setLoading(true)
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })

      if (!res.ok) {
        const errData = await res.json()
        throw new Error(errData.error || 'Authentication failed')
      }

      toast.success('Signed in')
      const next = new URLSearchParams(window.location.search).get('next')
      router.replace(next === 'upload-settings' ? '/admin/quick-upload/settings' : '/admin')
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Login failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex-1 flex items-center justify-center min-h-dvh px-4 py-12">
      <div className="w-full max-w-xs space-y-7 acs-view-enter">
        <div className="space-y-3 text-center">
          <div className="mx-auto w-10 h-10 rounded-xl bg-[#cdf950] text-[#0f120e] grid place-items-center font-display font-bold text-xs tracking-tighter">
            ACS
          </div>
          <div>
            <h1 className="font-display text-xl font-semibold tracking-tight">Champ Admin</h1>
            <p className="text-xs text-muted-foreground mt-1">Sign in to continue</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="space-y-1.5">
            <label htmlFor="admin-email" className="text-xs font-medium text-muted-foreground">
              Email
            </label>
            <input
              id="admin-email"
              name="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@example.com"
              className="w-full h-10 rounded-lg bg-card border border-border px-3 text-sm text-foreground placeholder:text-muted-foreground outline-none focus:border-foreground/40 transition-colors"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="admin-password" className="text-xs font-medium text-muted-foreground">
              Password
            </label>
            <input
              id="admin-password"
              name="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full h-10 rounded-lg bg-card border border-border px-3 text-sm text-foreground placeholder:text-muted-foreground outline-none focus:border-foreground/40 transition-colors"
            />
          </div>

          <button type="submit" disabled={loading} className="lime-btn w-full min-h-[40px] mt-1 disabled:opacity-55">
            {loading ? 'Signing in...' : 'Sign in'}
          </button>
        </form>
      </div>
    </div>
  )
}
