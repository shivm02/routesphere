'use client';
import React, { useEffect, useState } from 'react';
import { Wrench } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { StatusBadge } from '@/components/StatusBadge';
import { apiFetch } from '@/lib/api';

export default function FleetPage() {
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [maintenance, setMaintenance] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([apiFetch<{ data: any[] }>('/vehicles'), apiFetch<{ data: any[] }>('/maintenance')])
      .then(([v, m]) => { setVehicles(v.data); setMaintenance(m.data); })
      .catch((e) => setError(e.message));
  }, []);

  return (
    <AppShell title="Fleet & Maintenance Registry" subtitle="Vehicle assets, capacity specs, odometer telemetry, and service logs">
      {error && <div className="mb-4 px-4 py-2 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded">{error}</div>}
      <div className="bg-white border border-slate-200 rounded-md overflow-hidden mb-6">
        <div className="px-4 py-3 border-b border-slate-200 text-sm font-semibold">Fleet Inventory</div>
        <table className="w-full text-left text-xs border-collapse">
          <thead><tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-mono uppercase text-[11px]"><th className="px-4 py-2.5">Plate</th><th className="px-4 py-2.5">Model</th><th className="px-4 py-2.5">Capacity</th><th className="px-4 py-2.5">Odometer</th><th className="px-4 py-2.5">GPS Device</th><th className="px-4 py-2.5">Status</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {vehicles.map((v) => (
              <tr key={v.id}><td className="px-4 py-2.5 font-mono font-semibold">{v.plate_number}</td><td className="px-4 py-2.5">{v.model}</td><td className="px-4 py-2.5 font-mono tabular-nums">{v.capacity_kg} kg</td><td className="px-4 py-2.5 font-mono tabular-nums">{Number(v.odometer_km).toLocaleString()} km</td><td className="px-4 py-2.5 font-mono text-slate-600">{v.gps_device_id}</td><td className="px-4 py-2.5"><StatusBadge value={v.status} /></td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 text-sm font-semibold flex items-center gap-1.5"><Wrench className="w-4 h-4 text-slate-600" /> Scheduled & Active Maintenance</div>
        <table className="w-full text-left text-xs border-collapse">
          <thead><tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-mono uppercase text-[11px]"><th className="px-4 py-2.5">Vehicle</th><th className="px-4 py-2.5">Type</th><th className="px-4 py-2.5">Description</th><th className="px-4 py-2.5">Cost</th><th className="px-4 py-2.5">Status</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {maintenance.map((m) => (
              <tr key={m.id}><td className="px-4 py-2.5 font-mono font-semibold">{m.plate_number}</td><td className="px-4 py-2.5 font-mono">{m.maintenance_type}</td><td className="px-4 py-2.5">{m.description}</td><td className="px-4 py-2.5 font-mono tabular-nums">${Number(m.cost_usd).toFixed(2)}</td><td className="px-4 py-2.5"><StatusBadge value={m.status} /></td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
