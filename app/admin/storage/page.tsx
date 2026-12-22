import { redirect } from 'next/navigation'
import { isAdminAuthenticated } from '@/lib/auth'
import { adminGetStorageUsage, adminGetVercelBlobUsage } from '@/lib/data/storage'
import { AlertTriangle, Database, ExternalLink, HardDrive } from 'lucide-react'
import StorageFileManager from '@/components/admin/StorageFileManager'
import VercelBlobExplorer from '@/components/admin/VercelBlobExplorer'
import StorageTabs from '@/components/admin/StorageTabs'

export const revalidate = 0

const ONE_GB = 1024 * 1024 * 1024

function formatBytes(bytes: number, decimals = 1) {
  if (!bytes || bytes <= 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)))
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(decimals))} ${sizes[i]}`
}

function barColor(pct: number) {
  if (pct >= 85) return 'bg-red-500'
  if (pct >= 70) return 'bg-amber-500'
  return 'bg-[#cdf950]'
}

export default async function AdminStoragePage() {
  const isAuth = await isAdminAuthenticated()
  if (!isAuth) {
    redirect('/admin/login')
  }

  const [storageUsage, blobUsage] = await Promise.all([
    adminGetStorageUsage(),
    adminGetVercelBlobUsage(),
  ])

  const supabaseBytes = storageUsage.reduce((sum, item) => sum + Number(item.total_size_bytes), 0)
  const supabaseFiles = storageUsage.reduce((sum, item) => sum + Number(item.file_count), 0)
  const supabasePct = Math.min((supabaseBytes / ONE_GB) * 100, 100)

  const blobPct = Math.min((blobUsage.totalBytes / ONE_GB) * 100, 100)
  const highWarning = supabasePct >= 80 || (blobUsage.configured && blobPct >= 80)

  const supabasePanel = (
    <div className="space-y-5">
      <section className="rounded-xl bg-card border border-border overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-border">
          <h2 className="text-[14px] font-semibold">Supabase buckets</h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[460px]">
            <thead>
              <tr className="border-b border-border text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                <th className="px-4 sm:px-5 py-3">Bucket</th>
                <th className="px-4 sm:px-5 py-3">Files</th>
                <th className="px-4 sm:px-5 py-3 text-right">Size</th>
                <th className="px-4 sm:px-5 py-3 text-right">Share</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-[13px]">
              {storageUsage.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-8 text-center text-muted-foreground">
                    No buckets detected.
                  </td>
                </tr>
              ) : (
                storageUsage.map((bucket) => {
                  const pct = supabaseBytes > 0 ? (bucket.total_size_bytes / supabaseBytes) * 100 : 0
                  return (
                    <tr key={bucket.bucket_id} className="hover:bg-secondary/40 transition-colors">
                      <td className="px-4 sm:px-5 py-3 font-medium">{bucket.bucket_id}</td>
                      <td className="px-4 sm:px-5 py-3 text-muted-foreground tabular-nums">
                        {bucket.file_count}
                      </td>
                      <td className="px-4 sm:px-5 py-3 text-right font-mono-num font-medium">
                        {formatBytes(bucket.total_size_bytes)}
                      </td>
                      <td className="px-4 sm:px-5 py-3 text-right text-muted-foreground tabular-nums">
                        {pct.toFixed(1)}%
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <StorageFileManager />
    </div>
  )

  return (
    <div className="space-y-6 acs-view-enter">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[26px] sm:text-[32px] font-semibold leading-tight">
            Storage
          </h1>
          <p className="text-[13.5px] text-muted-foreground mt-1">
            Monitor usage and browse images across Vercel Blob and Supabase.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <a
            href="https://vercel.com/dashboard/usage"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-border bg-card hover:bg-secondary text-[12.5px] font-medium transition-colors"
          >
            <span>Vercel Usage</span>
            <ExternalLink className="w-3.5 h-3.5 text-muted-foreground" />
          </a>
          <a
            href="https://supabase.com/dashboard"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-border bg-card hover:bg-secondary text-[12.5px] font-medium transition-colors"
          >
            <span>Supabase</span>
            <ExternalLink className="w-3.5 h-3.5 text-muted-foreground" />
          </a>
        </div>
      </div>

      {highWarning && (
        <div
          role="alert"
          className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 flex items-start gap-3 text-[13px]"
        >
          <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            Storage is above <strong>80%</strong> of the 1 GB free tier. Clean up unused images before uploads fail.
          </p>
        </div>
      )}

      {/* Side-by-side Live Provider Monitor */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="rounded-xl bg-card border border-border p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[13.5px] font-semibold">
              <HardDrive className="w-4 h-4 text-muted-foreground" />
              <span>Vercel Blob</span>
            </div>
            <span className="text-[12px] text-muted-foreground tabular-nums">
              {blobUsage.configured && !blobUsage.error
                ? `${blobUsage.fileCount.toLocaleString('en-IN')} files`
                : 'Private store'}
            </span>
          </div>

          {!blobUsage.configured ? (
            <p className="text-[13px] text-muted-foreground leading-relaxed py-2">
              Set <code className="font-mono text-xs px-1 py-0.5 rounded bg-secondary">BLOB_READ_WRITE_TOKEN</code> to view live Vercel Blob usage here.
            </p>
          ) : blobUsage.error ? (
            <p className="text-[13px] text-red-500 leading-relaxed py-2">{blobUsage.error}</p>
          ) : (
            <>
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-mono-num text-[28px] font-semibold tracking-tight leading-none">
                  {formatBytes(blobUsage.totalBytes)}
                </span>
                <span className="text-[12.5px] text-muted-foreground tabular-nums">
                  {blobPct.toFixed(1)}% of 1 GB{blobUsage.truncated ? '+' : ''}
                </span>
              </div>

              <div
                role="progressbar"
                aria-label="Vercel Blob storage usage"
                aria-valuenow={Math.round(blobPct)}
                aria-valuemin={0}
                aria-valuemax={100}
                className="h-2 w-full rounded-full bg-secondary overflow-hidden"
              >
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${barColor(blobPct)}`}
                  style={{ width: `${blobPct}%` }}
                />
              </div>

              <p className="text-[12px] text-muted-foreground tabular-nums">
                {blobUsage.catalogCount} catalog ({formatBytes(blobUsage.catalogBytes)})
                {blobUsage.inboxCount > 0
                  ? ` · ${blobUsage.inboxCount} temp (${formatBytes(blobUsage.inboxBytes)})`
                  : ''}
              </p>
            </>
          )}
        </section>

        <section className="rounded-xl bg-card border border-border p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[13.5px] font-semibold">
              <Database className="w-4 h-4 text-muted-foreground" />
              <span>Supabase Storage</span>
            </div>
            <span className="text-[12px] text-muted-foreground tabular-nums">
              {supabaseFiles.toLocaleString('en-IN')} files
            </span>
          </div>

          <div className="flex items-baseline justify-between gap-3">
            <span className="font-mono-num text-[28px] font-semibold tracking-tight leading-none">
              {formatBytes(supabaseBytes)}
            </span>
            <span className="text-[12.5px] text-muted-foreground tabular-nums">
              {supabasePct.toFixed(1)}% of 1 GB
            </span>
          </div>

          <div
            role="progressbar"
            aria-label="Supabase storage usage"
            aria-valuenow={Math.round(supabasePct)}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-2 w-full rounded-full bg-secondary overflow-hidden"
          >
            <div
              className={`h-full rounded-full transition-[width] duration-300 ${barColor(supabasePct)}`}
              style={{ width: `${supabasePct}%` }}
            />
          </div>

          <p className="text-[12px] text-muted-foreground">
            {storageUsage.length} {storageUsage.length === 1 ? 'bucket' : 'buckets'} active
          </p>
        </section>
      </div>

      {/* Unified Tabbed Media Explorer */}
      <StorageTabs
        vercelCount={blobUsage.fileCount}
        supabaseCount={supabaseFiles}
        vercelContent={<VercelBlobExplorer />}
        supabaseContent={supabasePanel}
      />
    </div>
  )
}
