export default function ClientPortalLoading() {
  return <div role="status" aria-label="Loading client portal" className="space-y-5 px-4 py-5 sm:px-6 lg:px-8">
    <div className="h-8 w-56 animate-pulse rounded bg-slate-200" />
    <div className="grid gap-4 sm:grid-cols-3">{[0, 1, 2].map(i => <div key={i} className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white" />)}</div>
    <div className="h-64 animate-pulse rounded-xl border border-slate-200 bg-white" />
    <span className="sr-only">Loading client portal…</span>
  </div>;
}
