'use client';
import React, { useEffect, useState } from 'react';
import { CheckCircle2, Navigation, Radio } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { StatusBadge } from '@/components/StatusBadge';
import { apiFetch, trackingFetch } from '@/lib/api';

export default function DriverPage() {
  const [shipments, setShipments] = useState<any[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [podTarget, setPodTarget] = useState<string | null>(null);
  const [signedName, setSignedName] = useState('');
  const [notes, setNotes] = useState('');

  async function loadAssigned() {
    try { setShipments((await apiFetch<{ data: any[] }>('/shipments')).data); }
    catch (err) { setFeedback(err instanceof Error ? err.message : 'Sign in to view stops.'); }
  }
  useEffect(() => { loadAssigned(); }, []);

  async function advanceStatus(id: string, nextStatus: string) {
    try {
      await apiFetch(`/shipments/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status: nextStatus, reason: 'Driver Console update' }) });
      setFeedback(`Shipment updated to ${nextStatus}`);
      await loadAssigned();
    } catch (err) { setFeedback(err instanceof Error ? err.message : 'Update failed'); }
  }

  async function emitGpsPing(shipment: any, mode: 'NORMAL' | 'OUT_OF_ORDER') {
    const now = new Date();
    const recordedAt = mode === 'OUT_OF_ORDER' ? new Date(now.getTime() - 45 * 60_000).toISOString() : now.toISOString();
    try {
      const res = await trackingFetch<any>('/gps/events', {
        method: 'POST',
        body: JSON.stringify({ vehicle_id: shipment.assigned_vehicle_id || '33333333-3333-4333-8333-333333333301', shipment_id: shipment.id, device_id: 'GPS-UNIT-401', idempotency_key: `ping-${Date.now()}`, latitude: 37.76 + Math.random() * 0.03, longitude: -122.39 + Math.random() * 0.03, speed_kmh: 44.5, heading_deg: 190, recorded_at: recordedAt }),
      });
      setFeedback(`GPS [${mode}] -> status=${res.status}, latest_position_updated=${String(res.latest_position_updated)}`);
    } catch (err) { setFeedback(err instanceof Error ? err.message : 'GPS emit failed'); }
  }

  async function submitPod(e: React.FormEvent) {
    e.preventDefault();
    if (!podTarget) return;
    try {
      await apiFetch(`/shipments/${podTarget}/pod`, { method: 'POST', headers: { 'Idempotency-Key': `pod-${podTarget}` }, body: JSON.stringify({ recipientSignedName: signedName, signatureCode: `SIG-${Date.now().toString(36).toUpperCase()}`, deliveryNotes: notes || 'Delivered' }) });
      setFeedback('Proof of Delivery captured & shipment marked DELIVERED.');
      setPodTarget(null); setSignedName(''); setNotes('');
      await loadAssigned();
    } catch (err) { setFeedback(err instanceof Error ? err.message : 'POD capture failed'); }
  }

  return (
    <AppShell title="Driver Task Interface" subtitle="Stop execution, live GPS telemetry simulation, and Proof of Delivery">
      {feedback && <div className="mb-4 px-4 py-2.5 bg-slate-900 text-sky-300 font-mono text-xs rounded">{feedback}</div>}
      <div className="grid gap-4 md:grid-cols-2">
        {shipments.map((s) => (
          <div key={s.id} className="bg-white border border-slate-200 rounded-md p-4 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2"><span className="font-mono font-semibold text-sm text-slate-900">{s.tracking_number}</span><StatusBadge value={s.status} /></div>
              <div className="text-sm font-medium text-slate-800">{s.recipient_name}</div>
              <div className="text-xs text-slate-500 mt-0.5">{s.destination_address}</div>
            </div>
            <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap gap-2">
              {s.status === 'ASSIGNED' && <button onClick={() => advanceStatus(s.id, 'IN_TRANSIT')} className="px-2.5 py-1.5 rounded bg-slate-900 text-white text-xs font-medium inline-flex items-center gap-1"><Navigation className="w-3.5 h-3.5" /> Start Transit</button>}
              {['IN_TRANSIT', 'DELAYED'].includes(s.status) && <button onClick={() => advanceStatus(s.id, 'OUT_FOR_DELIVERY')} className="px-2.5 py-1.5 rounded bg-sky-600 text-white text-xs font-medium">Out for Delivery</button>}
              {['IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELAYED'].includes(s.status) && <button onClick={() => setPodTarget(s.id)} className="px-2.5 py-1.5 rounded bg-emerald-600 text-white text-xs font-medium inline-flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> Capture POD</button>}
              <button onClick={() => emitGpsPing(s, 'NORMAL')} className="px-2 py-1.5 rounded border border-slate-300 text-slate-700 text-xs font-mono inline-flex items-center gap-1"><Radio className="w-3 h-3 text-emerald-600" /> GPS Ping</button>
              <button onClick={() => emitGpsPing(s, 'OUT_OF_ORDER')} className="px-2 py-1.5 rounded border border-amber-300 text-amber-800 text-xs font-mono">Late GPS</button>
            </div>
          </div>
        ))}
      </div>
      {podTarget && (
        <div className="fixed inset-0 bg-slate-900/60 flex items-center justify-center p-4 z-50">
          <form onSubmit={submitPod} className="bg-white border border-slate-200 rounded-md p-6 w-full max-w-md space-y-4">
            <h3 className="text-base font-semibold text-slate-900">Capture Proof of Delivery</h3>
            <input value={signedName} onChange={(e) => setSignedName(e.target.value)} required placeholder="Recipient Full Name" className="w-full px-3 py-2 text-sm border border-slate-300 rounded" />
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="Delivery notes..." className="w-full px-3 py-2 text-sm border border-slate-300 rounded" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPodTarget(null)} className="px-3 py-1.5 text-xs border rounded">Cancel</button>
              <button type="submit" className="px-4 py-1.5 text-xs rounded bg-emerald-600 text-white font-medium">Confirm Delivery & POD</button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
