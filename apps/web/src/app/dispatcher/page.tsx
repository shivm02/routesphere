'use client';
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, RefreshCw, Route, Send } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { CorridorMap } from '@/components/CorridorMap';
import { StatusBadge } from '@/components/StatusBadge';
import { apiFetch, getStoredToken } from '@/lib/api';

export default function DispatcherPage() {
  const [shipments, setShipments] = useState<any[]>([]);
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [warehouses, setWarehouses] = useState<any[]>([]);
  const [overview, setOverview] = useState<any>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [optResult, setOptResult] = useState<any>(null);

  async function loadAll() {
    if (!getStoredToken()) { setLoading(false); return; }
    setLoading(true); setError(null);
    try {
      const [sRes, vRes, wRes, aRes] = await Promise.all([
        apiFetch<{ data: any[] }>('/shipments'),
        apiFetch<{ data: any[] }>('/vehicles'),
        apiFetch<{ data: any[] }>('/warehouses'),
        apiFetch<any>('/analytics/overview'),
      ]);
      setShipments(sRes.data); setVehicles(vRes.data); setWarehouses(wRes.data); setOverview(aRes);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to load dispatch board'); }
    finally { setLoading(false); }
  }
  useEffect(() => { loadAll(); }, []);

  async function runRouteOptimization() {
    setStatusMsg(null); setError(null);
    const pending = shipments.filter((s) => ['CREATED', 'SCHEDULED', 'ASSIGNED'].includes(s.status));
    const veh = vehicles.find((v) => v.status === 'AVAILABLE') || vehicles[0];
    if (!pending.length || !veh) { setError('No eligible shipments or vehicles.'); return; }
    try {
      const res = await apiFetch<any>('/dispatch/optimize', {
        method: 'POST',
        body: JSON.stringify({ warehouseId: pending[0].origin_warehouse_id, vehicleId: veh.id, driverId: veh.driver_id || undefined, shipmentIds: pending.map((p) => p.id) }),
      });
      setOptResult(res.optimization);
      setStatusMsg(`Route ${res.routePlan.route_code} optimized via CVRPTW 2-Opt: ${res.optimization.planned_stops.length} stops, ${res.optimization.total_distance_km} km.`);
      await loadAll();
    } catch (err) { setError(err instanceof Error ? err.message : 'Optimization failed'); }
  }

  async function quickAssign(shipmentId: string) {
    const availVeh = vehicles.find((v) => v.driver_id && v.status !== 'MAINTENANCE');
    if (!availVeh) { setError('No available vehicle with assigned driver.'); return; }
    try {
      await apiFetch('/dispatch/assign', { method: 'POST', headers: { 'Idempotency-Key': `assign-${shipmentId}-${availVeh.id}` }, body: JSON.stringify({ shipmentId, vehicleId: availVeh.id, driverId: availVeh.driver_id }) });
      setStatusMsg(`Assigned shipment to ${availVeh.plate_number}.`);
      await loadAll();
    } catch (err) { setError(err instanceof Error ? err.message : 'Assignment failed'); }
  }

  if (!getStoredToken() && !loading) {
    return (
      <AppShell title="Dispatch Control Tower" subtitle="Real-time corridor telemetry, route optimization, and SLA monitoring">
        <div className="bg-white border border-slate-200 rounded-md p-8 text-center max-w-lg mx-auto mt-10">
          <h2 className="text-base font-semibold text-slate-900">Authentication Required</h2>
          <p className="text-sm text-slate-600 mt-1 mb-4">Sign in with a Dispatcher or Fleet Admin account to manage live dispatches.</p>
          <Link href="/login" className="inline-block px-4 py-2 rounded bg-slate-900 text-white text-sm font-medium">Open Sign In</Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell title="Dispatch Control Tower" subtitle="Real-time corridor telemetry, route optimization, and SLA monitoring">
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-5">
        {[
          { label: 'Total Shipments', val: overview?.shipments?.total ?? '—' },
          { label: 'Active In-Transit', val: overview?.shipments?.active ?? '—' },
          { label: 'Delayed SLA Alerts', val: overview?.shipments?.delayed ?? '—', accent: 'text-amber-700' },
          { label: 'Vehicles Active', val: overview?.fleet?.in_transit ?? '—' },
          { label: 'Out-of-Order GPS Preserved', val: overview?.telemetry?.out_of_order_events ?? '—' },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-white border border-slate-200 rounded-md px-4 py-3">
            <div className="text-[11px] font-medium text-slate-500 uppercase tracking-wide">{kpi.label}</div>
            <div className={`text-xl font-mono font-semibold tabular-nums mt-1 ${kpi.accent || 'text-slate-900'}`}>{kpi.val}</div>
          </div>
        ))}
      </div>
      {error && <div className="mb-4 px-4 py-2.5 rounded bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2"><AlertTriangle className="w-4 h-4 shrink-0" /> {error}</div>}
      {statusMsg && <div className="mb-4 px-4 py-2.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-mono">{statusMsg}</div>}
      <div className="mb-5"><CorridorMap vehicles={vehicles} shipments={shipments} warehouses={warehouses} /></div>
      {optResult && (
        <div className="mb-5 bg-white border border-slate-200 rounded-md p-4">
          <div className="text-xs font-mono font-semibold uppercase text-slate-700 mb-2">Latest CVRPTW 2-Opt Sequence ({optResult.total_distance_km} km · {optResult.weight_utilization_pct}% weight util)</div>
          <div className="flex flex-wrap gap-2">
            {optResult.planned_stops?.map((st: any) => <div key={st.shipment_id} className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded text-xs font-mono">#{st.sequence_order} {st.tracking_number} ({st.distance_from_prev_km} km)</div>)}
          </div>
        </div>
      )}
      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Active Shipment Manifest</h2>
          <div className="flex items-center gap-2">
            <button onClick={runRouteOptimization} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium"><Route className="w-3.5 h-3.5" /> Optimize Pending Route</button>
            <button onClick={loadAll} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-medium"><RefreshCw className="w-3.5 h-3.5" /> Refresh</button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-mono uppercase text-[11px]">
                <th className="px-4 py-2.5">Tracking ID</th><th className="px-4 py-2.5">Recipient / City</th><th className="px-4 py-2.5">Origin</th><th className="px-4 py-2.5">Weight</th><th className="px-4 py-2.5">Priority</th><th className="px-4 py-2.5">Status</th><th className="px-4 py-2.5">Vehicle / Driver</th><th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shipments.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50/80">
                  <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">{s.tracking_number}</td>
                  <td className="px-4 py-2.5"><div className="font-medium text-slate-900">{s.recipient_name}</div><div className="text-slate-500">{s.destination_city}</div></td>
                  <td className="px-4 py-2.5 font-mono text-slate-600">{s.warehouse_code}</td>
                  <td className="px-4 py-2.5 font-mono tabular-nums">{Number(s.weight_kg).toFixed(0)} kg</td>
                  <td className="px-4 py-2.5"><StatusBadge value={s.priority} /></td>
                  <td className="px-4 py-2.5"><StatusBadge value={s.status} /></td>
                  <td className="px-4 py-2.5">{s.plate_number ? <><span className="font-mono font-medium">{s.plate_number}</span> <span className="text-slate-500">{s.driver_name}</span></> : <span className="text-slate-400 italic">Unassigned</span>}</td>
                  <td className="px-4 py-2.5 text-right">{['CREATED', 'SCHEDULED'].includes(s.status) && <button onClick={() => quickAssign(s.id)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-700 text-white font-medium"><Send className="w-3 h-3" /> Dispatch</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
