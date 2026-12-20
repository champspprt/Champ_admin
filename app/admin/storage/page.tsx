import { redirect } from 'next/navigation'
import Link from 'next/link'
import { isAdminAuthenticated } from '@/lib/auth'
import { adminGetStorageUsage } from '@/lib/data/storage'
import { 
  HardDrive, 
  Database, 
  FileText, 
  ExternalLink, 
  AlertCircle, 
  CheckCircle2, 
  RefreshCw 
} from 'lucide-react'
import StorageFileManager from '@/components/admin/StorageFileManager'

export const revalidate = 0

function formatBytes(bytes: number, decimals = 2) {
  if (bytes === 0) return '0 Bytes'
  const k = 1024
  const dm = decimals < 0 ? 0 : decimals
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i]
}

export default async function AdminStoragePage() {
  const isAuth = await isAdminAuthenticated()
  if (!isAuth) {
    redirect('/admin/login')
  }

  const storageUsage = await adminGetStorageUsage()

  // Calculate totals
  const totalSize = storageUsage.reduce((sum, item) => sum + Number(item.total_size_bytes), 0)
  const totalFiles = storageUsage.reduce((sum, item) => sum + Number(item.file_count), 0)

  // Supabase Free Tier storage limit is 1 GB (1,073,741,824 bytes)
  const freeTierLimit = 1024 * 1024 * 1024 
  const percentageOfLimit = Math.min((totalSize / freeTierLimit) * 100, 100)

  return (
    <div className="space-y-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black uppercase tracking-wide">
            Storage Usage
          </h1>
          <p className="text-[10px] text-foreground/45 uppercase tracking-widest font-bold">
            Monitor Supabase media files and bucket allocations
          </p>
        </div>
        <div>
          <a
            href="https://supabase.com/dashboard"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 bg-foreground text-background text-xs font-bold uppercase tracking-widest px-4 py-3 hover:bg-foreground/80 transition-colors rounded-sm"
          >
            Supabase Console <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>

      {/* Overview Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {/* Total Size */}
        <div className="border border-border/15 p-6 rounded-sm bg-secondary/5 relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-wider font-bold text-foreground/45">
              Total Storage Used
            </span>
            <HardDrive className="h-4 w-4 text-foreground/40" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-black tracking-tight">
              {formatBytes(totalSize)}
            </span>
          </div>
          <p className="mt-1 text-[10px] font-semibold text-foreground/45 uppercase tracking-wider">
            Across {storageUsage.length} active buckets
          </p>
        </div>

        {/* Total Files */}
        <div className="border border-border/15 p-6 rounded-sm bg-secondary/5 relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-wider font-bold text-foreground/45">
              Total Files Uploaded
            </span>
            <FileText className="h-4 w-4 text-foreground/40" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-black tracking-tight">
              {totalFiles.toLocaleString()}
            </span>
          </div>
          <p className="mt-1 text-[10px] font-semibold text-foreground/45 uppercase tracking-wider">
            Images, banners & attachments
          </p>
        </div>

        {/* Free Tier Quota */}
        <div className="border border-border/15 p-6 rounded-sm bg-secondary/5 relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-wider font-bold text-foreground/45">
              Free Tier Quota (1 GB)
            </span>
            <Database className="h-4 w-4 text-foreground/40" />
          </div>
          <div className="mt-3">
            <div className="flex items-baseline justify-between mb-1">
              <span className="text-2xl font-black tracking-tight">
                {percentageOfLimit.toFixed(1)}%
              </span>
              <span className="text-[9px] font-bold text-foreground/45 uppercase tracking-wider">
                {formatBytes(freeTierLimit)} limit
              </span>
            </div>
            {/* Progress bar */}
            <div className="w-full bg-border/20 h-1.5 rounded-full overflow-hidden">
              <div 
                className={`h-full transition-all duration-500 ${
                  percentageOfLimit > 80 
                    ? 'bg-destructive' 
                    : percentageOfLimit > 50 
                    ? 'bg-amber-500' 
                    : 'bg-foreground'
                }`}
                style={{ width: `${percentageOfLimit}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Warning/Status Info Banner */}
      <div className="border border-white/10 p-4 rounded-sm bg-secondary/5 flex items-start gap-3 shadow-[0_0_15px_rgba(255,255,255,0.03)]">
        {percentageOfLimit > 85 ? (
          <>
            <AlertCircle className="h-5 w-5 text-destructive flex-shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h4 className="text-xs font-black uppercase tracking-wider text-destructive">Approaching Storage Limits</h4>
              <p className="text-[11px] text-foreground/70 leading-relaxed">
                You have used more than 85% of your free Supabase storage limit. To prevent upload interruptions in your storefront, consider cleaning up old images, running the sold items archiving cron, or upgrading your Supabase plan.
              </p>
            </div>
          </>
        ) : (
          <>
            <CheckCircle2 className="h-5 w-5 text-green-500 flex-shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h4 className="text-xs font-black uppercase tracking-wider text-foreground">Storage Health OK</h4>
              <p className="text-[11px] text-foreground/60 leading-relaxed">
                Your media assets are well below the platform limit. Standard cron routines are actively purging old archived products and associated media after 30 days.
              </p>
            </div>
          </>
        )}
      </div>

      {/* Buckets Breakdown */}
      <div className="space-y-6">
        <div className="border-b border-border/25 pb-4">
          <h2 className="text-sm font-black uppercase tracking-wider">Buckets Allocation</h2>
        </div>

        <div className="border border-white/10 rounded-sm overflow-hidden bg-secondary/5 shadow-[0_0_22px_rgba(255,255,255,0.04)]">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-border/15 text-[10px] font-bold uppercase tracking-wider text-foreground/45 bg-secondary/10">
                  <th className="p-4">Bucket ID</th>
                  <th className="p-4">File Count</th>
                  <th className="p-4 text-right">Total Size</th>
                  <th className="p-4 text-right">Percentage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/10 text-xs">
                {storageUsage.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="p-8 text-center text-foreground/45 uppercase font-bold">
                      No buckets detected or failed to load.
                    </td>
                  </tr>
                ) : (
                  storageUsage.map((bucket) => {
                    const bucketPct = totalSize > 0 
                      ? (bucket.total_size_bytes / totalSize) * 100 
                      : 0
                    return (
                      <tr key={bucket.bucket_id} className="hover:bg-secondary/10 transition-colors">
                        <td className="p-4 font-bold uppercase tracking-wider flex items-center gap-2">
                          <Database className="h-3.5 w-3.5 text-foreground/60" />
                          {bucket.bucket_id}
                        </td>
                        <td className="p-4 font-medium text-foreground/75">
                          {bucket.file_count} files
                        </td>
                        <td className="p-4 text-right font-black">
                          {formatBytes(bucket.total_size_bytes)}
                        </td>
                        <td className="p-4 text-right font-semibold text-foreground/65">
                          {bucketPct.toFixed(1)}%
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Storage Files Grid Explorer */}
      <StorageFileManager />
    </div>
  )
}
