'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { LogOut } from 'lucide-react'
import { toast } from 'sonner'

export default function AdminLogoutButton({ compact = false }: { compact?: boolean }) {
  const [loading, setLoading] = useState(false)
  const router = useRouter()

  const handleLogout = async () => {
    if (loading) return
    setLoading(true)

    try {
      const res = await fetch('/api/admin/logout', { method: 'POST' })
      if (!res.ok) throw new Error('Logout failed')

      toast.success('Signed out')
      router.push('/admin/login')
      router.refresh()
    } catch {
      toast.error('Failed to sign out')
    } finally {
      setLoading(false)
    }
  }

  return (
    <button
      type="button"
      onClick={handleLogout}
      disabled={loading}
      title={compact ? 'Sign out' : undefined}
      aria-label="Sign out"
      className={`flex items-center justify-center gap-2 h-10 rounded-[11px] border border-border bg-secondary/40 text-xs font-semibold text-destructive hover:bg-destructive/10 transition-all active:scale-95 disabled:opacity-50 w-full ${
        compact ? 'px-0' : 'px-3'
      }`}
    >
      <LogOut className="h-3.5 w-3.5 shrink-0" />
      {!compact && <span>{loading ? 'Leaving...' : 'Sign out'}</span>}
    </button>
  )
}
