'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Activity, AlertTriangle, CheckCircle2, RefreshCw, XCircle } from 'lucide-react'

type CheckStatus = 'ok' | 'warn' | 'error'

interface HealthCheck {
  id: string
  name: string
  status: CheckStatus
  latencyMs: number | null
  summary: string
  detail?: string
  href?: string
}

interface EnvCheck {
  name: string
  required: boolean
  present: boolean
}

interface HealthResponse {
  overall: CheckStatus
  errorCount: number
  warnCount: number
  checks: HealthCheck[]
  envChecks: EnvCheck[]
  checkedAt: number
}

const STATUS_STYLE: Record<CheckStatus, { dot: string; text: string; label: string }> = {
  ok: { dot: 'bg-emerald-500', text: 'text-emerald-600 dark:text-emerald-400', label: 'Healthy' },
  warn: { dot: 'bg-amber-500', text: 'text-amber-600 dark:text-amber-400', label: 'Warning' },
  error: { dot: 'bg-red-500', text: 'text-red-600 dark:text-red-400', label: 'Issue' },
}

export default function HealthMonitor() {
  const [data, setData] = useState<HealthResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const runCheck = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/admin/health', { cache: 'no-store' })
      if (!res.ok) throw new Error('Health check request failed')
      setData((await res.json()) as HealthResponse)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not run health check')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void runCheck()
  }, [runCheck])

  return (
    <div className="space-y-6 acs-view-enter">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[26px] sm:text-[32px] font-semibold leading-tight">
            System health
          </h1>
          <p className="text-[13.5px] text-muted-foreground mt-1">
            Live status across database, storage, Google sync, and storefront.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void runCheck()}
          disabled={loading}
          className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg border border-border bg-card hover:bg-secondary text-[13px] font-medium transition-colors disabled:opacity-50 shrink-0"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span>{loading ? 'Checking…' : 'Re-check all'}</span>
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-500">
          {error}
        </div>
      )}

      {/* Overall Status Bar */}
      {data && (
        <div className="rounded-xl border border-border bg-card px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {data.overall === 'ok' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
            ) : data.overall === 'warn' ? (
              <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />
            ) : (
              <XCircle className="w-5 h-5 text-red-500 shrink-0" />
            )}
            <div>
              <p className="text-[14px] font-semibold">
                {data.overall === 'ok'
                  ? 'All systems operational'
                  : data.errorCount > 0
                    ? `${data.errorCount} ${data.errorCount === 1 ? 'issue' : 'issues'} detected`
                    : `${data.warnCount} ${data.warnCount === 1 ? 'warning' : 'warnings'} to review`}
              </p>
              <p className="text-xs text-muted-foreground">
                Last checked {new Date(data.checkedAt).toLocaleTimeString()}
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <Activity className="w-3.5 h-3.5" />
            {data.checks.filter((c) => c.status === 'ok').length} / {data.checks.length} healthy
          </span>
        </div>
      )}

      {/* Service Checks Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {!data && loading
          ? Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-[108px] rounded-xl bg-secondary/60 animate-pulse" />
            ))
          : data?.checks.map((check) => {
              const st = STATUS_STYLE[check.status]
              const cardContent = (
                <div className="rounded-xl bg-card border border-border p-4 sm:p-5 h-full flex flex-col justify-between gap-3 transition-colors hover:border-foreground/20">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${st.dot}`} aria-hidden="true" />
                      <h2 className="text-[14px] font-semibold truncate">{check.name}</h2>
                    </div>
                    <span className={`text-[12px] font-medium shrink-0 ${st.text}`}>
                      {st.label}
                    </span>
                  </div>

                  <div className="flex items-end justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium">{check.summary}</p>
                      {check.detail && (
                        <p className="text-[12px] text-muted-foreground truncate mt-0.5">
                          {check.detail}
                        </p>
                      )}
                    </div>
                    {check.latencyMs !== null && (
                      <span className="font-mono-num text-[12px] text-muted-foreground shrink-0">
                        {check.latencyMs} ms
                      </span>
                    )}
                  </div>
                </div>
              )

              return check.href ? (
                <Link key={check.id} href={check.href} className="block">
                  {cardContent}
                </Link>
              ) : (
                <div key={check.id}>{cardContent}</div>
              )
            })}
      </div>

      {/* Environment Checklist (values never exposed) */}
      {data && (
        <section className="rounded-xl bg-card border border-border overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-border flex items-center justify-between gap-2">
            <h2 className="text-[14px] font-semibold">Environment variables</h2>
            <span className="text-[11.5px] text-muted-foreground">Presence check only</span>
          </div>

          <div className="divide-y divide-border">
            {data.envChecks.map((env) => (
              <div
                key={env.name}
                className="flex items-center justify-between gap-3 px-4 sm:px-5 py-2.5 text-[13px]"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono text-[12px] truncate">{env.name}</span>
                  {!env.required && (
                    <span className="text-[10.5px] text-muted-foreground shrink-0">optional</span>
                  )}
                </div>
                <span
                  className={`text-[12px] font-medium shrink-0 ${
                    env.present
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : env.required
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {env.present ? 'Set' : 'Missing'}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
