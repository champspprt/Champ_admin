'use client'

import Script from 'next/script'
import { useState, useEffect } from 'react'
import { googleCode } from '@/lib/quick-upload/google'
import { ownerDestination, disconnectOwner } from '@/lib/quick-upload/relay'
import type { Destination } from '@/lib/quick-upload/queue'

export default function OwnerSettings({ clientId }: { clientId: string }) {
  const [target, setTarget] = useState<Destination>()
  const [busy, setBusy] = useState(true)
  const [problem, setProblem] = useState('')
  const [ready, setReady] = useState(false)

  useEffect(() => {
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
  }, [])

  async function change() {
    if (
      target &&
      !confirm('Disconnect Drive for all admins? Existing Drive files will stay in place.')
    )
      return
    setBusy(true)
    setProblem('')
    try {
      if (target) {
        await disconnectOwner()
        setTarget(undefined)
      } else {
        setTarget(await ownerDestination(await googleCode(clientId)))
      }
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="max-w-lg mx-auto space-y-5">
      <a href="/admin/quick-upload" className="text-sm underline">
        ← Quick upload
      </a>
      <h1 className="text-3xl font-bold">Drive &amp; Sheets settings</h1>
      <p>
        Only the owner can manage this connection. All signed-in admins can upload to the connected
        destination.
      </p>
      {problem && <p role="alert">{problem}</p>}
      {target && (
        <p className="break-all">
          Automatic sync is on for {target.account}.{' '}
          <a
            className="underline"
            href={'https://docs.google.com/spreadsheets/d/' + target.sheet + '/edit'}
            target="_blank"
            rel="noreferrer"
          >
            Open spreadsheet
          </a>
        </p>
      )}
      {clientId && !target && (
        <Script
          src="https://accounts.google.com/gsi/client"
          onReady={() => setReady(true)}
          onError={() => setProblem('Google sign-in could not load. Reload settings to try again.')}
        />
      )}
      {!clientId ? (
        <p>Set GOOGLE_CLIENT_ID on this deployment.</p>
      ) : (
        <button
          className="quick-control w-full bg-foreground text-background"
          disabled={busy || (!target && !ready)}
          onClick={change}
        >
          {busy
            ? 'Checking…'
            : target
              ? 'Disconnect for all admins'
              : 'Connect Google for all admins'}
        </button>
      )}
    </section>
  )
}
