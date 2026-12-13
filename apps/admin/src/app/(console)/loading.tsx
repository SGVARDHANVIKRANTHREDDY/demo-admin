export default function ConsoleLoading() {
  return (
    <div className="space-y-4 p-4" aria-busy="true" aria-label="Loading console module">
      <div className="h-24 w-full animate-pulse rounded-2xl bg-slate-200/70" />
      <div className="grid gap-4 md:grid-cols-4">
        <div className="h-24 animate-pulse rounded-xl bg-slate-200/70" />
        <div className="h-24 animate-pulse rounded-xl bg-slate-200/70" />
        <div className="h-24 animate-pulse rounded-xl bg-slate-200/70" />
        <div className="h-24 animate-pulse rounded-xl bg-slate-200/70" />
      </div>
    </div>
  );
}
