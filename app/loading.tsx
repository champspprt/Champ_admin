export default function Loading() {
  return (
    <div className="space-y-6 py-1 acs-view-enter">
      <div className="h-8 w-36 rounded-lg bg-secondary animate-pulse" />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="h-24 rounded-xl bg-secondary/70 animate-pulse" />
        <div className="h-24 rounded-xl bg-secondary/70 animate-pulse" />
        <div className="h-24 rounded-xl bg-secondary/70 animate-pulse" />
        <div className="h-24 rounded-xl bg-secondary/70 animate-pulse" />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-4">
        <div className="h-72 rounded-xl bg-secondary/50 animate-pulse" />
        <div className="h-72 rounded-xl bg-secondary/50 animate-pulse" />
      </div>
    </div>
  )
}
