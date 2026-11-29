'use client';
import React, { useState } from 'react';
import { CheckCircle2, Search, Shield } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { StatusBadge } from '@/components/StatusBadge';
import { apiFetch } from '@/lib/api';

export default function CustomerTrackPage() {
  const [trackingNo, setTrackingNo] = useState('RS-2026-0001');
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function lookup(code = trackingNo) {
    setLoading(true); setError(null);
    try { setData(await apiFetch<any>(`/shipments/track/${encodeURIComponent(code.trim())}`)); }
    catch (err) { setData(null); setError(err instanceof Error ? err.message : 'Not found'); }
    finally { setLoading(false); }
  }

  return (
    <AppShell title="Customer Shipment Tracking" subtitle="Privacy-safe milestone visibility, sanitized corridor position, and Proof of Delivery">
      <div className="bg-white border border-slate-200 rounded-md p-5 max-w-3xl">
        <form onSubmit={(e) => { e.preventDefault(); lookup(); }} className="flex gap-2">
          <input value={trackingNo} onChange={(e) => setTrackingNo(e.target.value)} placeholder="Enter Tracking Number (e.g. RS-2026-0001)" className="flex-1 px-3 py-2 text-sm font-mono border border-slate-300 rounded" />
          <button type="submit" disabled={loading} className="px-4 py-2 rounded bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium inline-flex items-center gap-1.5"><Search className="w-4 h-4" /> Track</button>
        </form>
        <div className="flex gap-2 mt-2.5 text-xs font-mono text-slate-500">
          <span>Try:</span>
          {['RS-2026-0001', 'RS-2026-0003', 'RS-2026-0007'].map((id) => <button key={id} type="button" onClick={() => { setTrackingNo(id); lookup(id); }} className="underline hover:text-slate-900">{id}</button>)}
        </div>
        {error && <div className="mt-4 px-3 py-2 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded">{error}</div>}
        {data && (
          <div className="mt-6 pt-5 border-t border-slate-200 space-y-5">
            <div className="flex items-center justify-between">
              <div><div className="font-mono text-lg font-semibold text-slate-900">{data.tracking_number}</div><div className="text-xs text-slate-500">Destination: {data.recipient_name} · {data.destination_city}</div></div>
              <StatusBadge value={data.status} />
            </div>
            {data.location && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded text-xs">
                <div className="font-mono font-semibold text-slate-800">Approximate Corridor Position: {data.location.approximate_latitude}, {data.location.approximate_longitude}</div>
                <div className="flex items-center gap-1 text-slate-500 mt-1"><Shield className="w-3.5 h-3.5 text-emerald-600" /> {data.location.privacy_notice}</div>
              </div>
            )}
            <div>
              <h3 className="text-xs font-mono uppercase text-slate-500 mb-2">Delivery Milestones</h3>
              <ol className="space-y-2 border-l-2 border-slate-200 pl-4">
                {data.milestones?.map((m: any, idx: number) => <li key={idx} className="text-xs"><div className="font-mono font-semibold text-slate-800">{m.to_status}</div><div className="text-slate-500">{m.reason}</div></li>)}
              </ol>
            </div>
            {data.proof_of_delivery && (
              <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded text-xs">
                <div className="font-semibold text-emerald-900 flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" /> Proof of Delivery Verified</div>
                <div className="mt-1 text-emerald-800">Signed by <strong>{data.proof_of_delivery.recipient_signed_name}</strong> · Ref: <span className="font-mono">{data.proof_of_delivery.signature_code}</span></div>
              </div>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
