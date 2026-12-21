'use client'

import Script from 'next/script'
import { useState, useEffect } from 'react'
import { googleCode } from '@/lib/quick-upload/google'
import { ownerDestination, disconnectOwner, reuseConnection } from '@/lib/quick-upload/relay'
import type { Destination } from '@/lib/quick-upload/queue'

export type OwnerSettingsProps = {
  clientId: string
  deviceOnly: boolean
  directIds?: { root?: string; sheet?: string }
  setupIssue: string
  canReuse: boolean
}
type Props = OwnerSettingsProps & {
  onClose?: () => void
  onDirect?: () => Promise<void>
}

export default function OwnerSettings({
  clientId,
  deviceOnly,
  setupIssue,
  canReuse,
  onClose,
  onDirect,
}: Props) {
  const [target, setTarget] = useState<Destination>()
  const [busy, setBusy] = useState(!setupIssue)
  const [problem, setProblem] = useState('')
  const [ready, setReady] = useState(false)
  const [previous, setPrevious] = useState(canReuse)
  const [checking, setChecking] = useState(0)
  useEffect(() => {
    if (setupIssue) return
    let mounted = true
    ownerDestination()
      .then((value) => {
        if (mounted) setTarget(value)
      })
      .catch((e) => {
        if (mounted) setProblem(e.message)
      })
      .finally(() => {
        if (mounted) setBusy(false)
      })
    return () => {
      mounted = false
    }
  }, [setupIssue, checking])

  async function direct() {
    if (!onDirect) return
    setBusy(true)
    setProblem('')
    try {
      await onDirect()
    } catch (e) {
      setProblem(e instanceof TypeError
        ? 'This browser could not reach Google. Check your connection and try again.'
        : e instanceof Error ? e.message : 'Could not start direct upload.')
    } finally {
      setBusy(false)
    }
  }

  async function change(reuse = false) {
    if (
      target &&
      !confirm(
        deviceOnly
          ? 'Disconnect this browser?'
          : 'Disconnect Drive for all admins? Existing Drive files will stay in place.',
      )
    )
      return
    setBusy(true)
    setProblem('')
    try {
      if (target) {
        await disconnectOwner()
        setPrevious(false)
        setTarget(undefined)
      } else {
        if (reuse) await reuseConnection()
        else await ownerDestination(await googleCode(clientId))
        setPrevious(false)
        // Confirm the saved connection survives a new request before showing success.
        setTarget(await ownerDestination())
      }
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="max-w-lg mx-auto space-y-5">
      {onClose ? (
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-bold text-base">Drive &amp; Sheets settings</h3>
          <button
            type="button"
            disabled={busy}
            className="min-h-11 px-3 underline"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      ) : (
        <>
          <a href="/admin/quick-upload" className="text-sm underline">
            ← Quick upload
          </a>
          <h1 className="text-3xl font-bold">Drive &amp; Sheets settings</h1>
        </>
      )}
      {setupIssue ? (
        <p role="alert">{setupIssue}</p>
      ) : (
        <>
          <p className="text-sm">
            {deviceOnly
              ? 'Single-admin mode. Connect Google on this device to remember access for up to 30 days or until admin logout.'
              : 'Only the owner can manage the connection. All signed-in admins can upload to the selected Drive folder and spreadsheet.'}
          </p>
          {problem && (
            <div className="rounded-xl border border-red-400 p-4 space-y-3">
              <p role="alert">{problem}</p>
              <button
                className="underline text-sm"
                disabled={busy}
                onClick={() => {
                  setBusy(true)
                  setProblem('')
                  setChecking((n) => n + 1)
                }}
              >
                Check again
              </button>
            </div>
          )}
          {target ? (
            <div className="rounded-xl border border-border p-4 space-y-4">
              <p className="break-all">Automatic sync is on for {target.account}.</p>
              <p className="text-sm">
                Google access, the private folder and the ACS Uploads headers are verified.
              </p>
              <div className="flex flex-wrap gap-4 text-sm">
                <a
                  className="underline"
                  href={'https://drive.google.com/drive/folders/' + target.root}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open folder
                </a>
                <a
                  className="underline"
                  href={'https://docs.google.com/spreadsheets/d/' + target.sheet + '/edit'}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open spreadsheet
                </a>
              </div>
              {onClose ? (
                <button
                  type="button"
                  className="quick-control w-full bg-foreground text-background"
                  disabled={busy}
                  onClick={onClose}
                >
                  Resume queued uploads
                </button>
              ) : (
                <a
                  className="quick-control w-full bg-foreground text-background"
                  href="/admin/quick-upload"
                >
                  Resume queued uploads
                </a>
              )}
            </div>
          ) : (
            <>
              <Script
                src="https://accounts.google.com/gsi/client"
                onReady={() => setReady(true)}
                onError={() =>
                  setProblem(
                    'Google sign-in could not load. Open this site in Safari or Chrome and try again.',
                  )
                }
              />
              {deviceOnly && onDirect && (
                <div className="rounded-xl border border-border p-4 space-y-3">
                  <p className="text-sm">
                    For this tab only, use the Google account that owns the existing folder and
                    sheet. Photos and voice go straight to Drive. No server client secret needed.
                  </p>
                  <button
                    type="button"
                    className="quick-control w-full bg-secondary"
                    disabled={busy || !ready}
                    onClick={direct}
                  >
                    Upload directly with Google
                  </button>
                </div>
              )}
              {deviceOnly && !onClose && (
                <a href="/admin/quick-upload" className="block underline">
                  For direct upload, open Quick upload → Owner settings
                </a>
              )}
              {previous && (
                <button
                  className="quick-control w-full bg-secondary"
                  disabled={busy}
                  onClick={() => change(true)}
                >
                  Use previous Google connection
                </button>
              )}
            </>
          )}
          <button
            className={
              target ? 'underline text-sm' : 'quick-control w-full bg-foreground text-background'
            }
            disabled={busy || (!target && !ready)}
            onClick={() => change()}
          >
            {busy
              ? 'Checking…'
              : target
                ? deviceOnly
                  ? 'Disconnect this browser'
                  : 'Disconnect for all admins'
                : deviceOnly
                  ? 'Connect Google on this device'
                  : 'Connect Google for all admins'}
          </button>
        </>
      )}
    </section>
  )
}
