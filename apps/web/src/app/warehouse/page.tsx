'use client';
import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

export default function WarehousePage() {
  const [warehouses, setWarehouses] = useState<any[]>([]);
  const [recipientName, setRecipientName] = useState('');
  const [destinationAddress, setDestinationAddress] = useState('');
  const [destinationCity, setDestinationCity] = useState('San Francisco');
  const [weightKg, setWeightKg] = useState('150');
  const [createdInfo, setCreatedInfo] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { apiFetch<{ data: any[] }>('/warehouses').then((r) => setWarehouses(r.data)).catch((e) => setError(e.message)); }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault(); setError(null);
    if (!warehouses[0]) return;
    const now = new Date();
    try {
      const res = await apiFetch<any>('/shipments', {
        method: 'POST', headers: { 'Idempotency-Key': `create-${Date.now()}` },
        body: JSON.stringify({ originWarehouseId: warehouses[0].id, recipientName, recipientPhone: '+1-415-555-0199', destinationAddress, destinationCity, weightKg: Number(weightKg), volumeM3: 1.5, priority: 'EXPRESS', deliveryWindowStart: new Date(now.getTime() + 3600_000).toISOString(), deliveryWindowEnd: new Date(now.getTime() + 6 * 3600_000).toISOString() }),
      });
      setCreatedInfo(res); setRecipientName(''); setDestinationAddress('');
    } catch (err) { setError(err instanceof Error ? err.message : 'Create failed'); }
  }

  return (
    <AppShell title="Warehouse Operations Hub" subtitle="Dock capacity, outbound staging, and automated ZPL label generation">
      {error && <div className="mb-4 px-4 py-2 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded">{error}</div>}
      <div className="grid md:grid-cols-3 gap-4 mb-6">
        {warehouses.map((w) => {
          const pct = Math.round((w.current_utilization / w.capacity_units) * 100);
          return (
            <div key={w.id} className="bg-white border border-slate-200 rounded-md p-4">
              <div className="flex justify-between items-center"><span className="font-mono text-xs font-semibold text-sky-700">{w.code}</span><span className="text-xs font-mono text-slate-500">{w.dock_count} Docks</span></div>
              <h3 className="text-sm font-semibold text-slate-900 mt-1">{w.name}</h3>
              <p className="text-xs text-slate-500">{w.address}</p>
              <div className="mt-3"><div className="flex justify-between text-[11px] font-mono mb-1"><span>Staging</span><span>{pct}%</span></div><div className="w-full bg-slate-100 h-2 rounded overflow-hidden"><div className="bg-slate-900 h-2" style={{ width: `${pct}%` }} /></div></div>
            </div>
          );
        })}
      </div>
      <div className="bg-white border border-slate-200 rounded-md p-5 max-w-2xl">
        <h2 className="text-sm font-semibold text-slate-900 mb-3 flex items-center gap-1.5"><Plus className="w-4 h-4" /> Stage Outbound Shipment & Generate Label</h2>
        <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <input placeholder="Recipient Name" value={recipientName} onChange={(e) => setRecipientName(e.target.value)} required className="px-3 py-2 border border-slate-300 rounded" />
          <input placeholder="Destination Address" value={destinationAddress} onChange={(e) => setDestinationAddress(e.target.value)} required className="px-3 py-2 border border-slate-300 rounded" />
          <input placeholder="City" value={destinationCity} onChange={(e) => setDestinationCity(e.target.value)} required className="px-3 py-2 border border-slate-300 rounded" />
          <input type="number" placeholder="Weight (kg)" value={weightKg} onChange={(e) => setWeightKg(e.target.value)} required className="px-3 py-2 border border-slate-300 rounded font-mono" />
          <div className="md:col-span-2"><button type="submit" className="px-4 py-2 rounded bg-slate-900 text-white font-medium">Create Order & Generate ZPL Label</button></div>
        </form>
        {createdInfo && <div className="mt-4 p-3 bg-slate-900 text-emerald-300 font-mono text-[11px] rounded overflow-x-auto"><div>Created: {createdInfo.shipment.tracking_number}</div><div className="text-slate-400 mt-1">{createdInfo.label.zplPreview}</div></div>}
      </div>
    </AppShell>
  );
}
