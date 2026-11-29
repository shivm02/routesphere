'use client';
const STYLES: Record<string, string> = {
  CREATED: 'bg-slate-100 text-slate-700 border-slate-300',
  SCHEDULED: 'bg-slate-100 text-slate-800 border-slate-300',
  ASSIGNED: 'bg-sky-50 text-sky-800 border-sky-200',
  PICKED_UP: 'bg-blue-50 text-blue-800 border-blue-200',
  IN_TRANSIT: 'bg-blue-50 text-blue-800 border-blue-300',
  OUT_FOR_DELIVERY: 'bg-cyan-50 text-cyan-800 border-cyan-300',
  DELIVERED: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  DELAYED: 'bg-amber-50 text-amber-800 border-amber-300',
  EXCEPTION: 'bg-rose-50 text-rose-800 border-rose-300',
  CANCELLED: 'bg-zinc-100 text-zinc-600 border-zinc-300',
  AVAILABLE: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  ON_ROUTE: 'bg-blue-50 text-blue-800 border-blue-300',
  MAINTENANCE: 'bg-amber-50 text-amber-800 border-amber-300',
  CRITICAL: 'bg-rose-50 text-rose-800 border-rose-300',
  EXPRESS: 'bg-amber-50 text-amber-800 border-amber-300',
  STANDARD: 'bg-slate-100 text-slate-700 border-slate-300',
};
export function StatusBadge({ value }: { value: string }) {
  return (
    <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-mono font-semibold uppercase tracking-wide border rounded ${STYLES[value] || 'bg-slate-100 text-slate-700 border-slate-300'}`}>
      {value.replace(/_/g, ' ')}
    </span>
  );
}
