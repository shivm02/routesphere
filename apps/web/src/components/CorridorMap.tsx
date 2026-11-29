'use client';
import React from 'react';

const BOUNDS = { minLat: 37.28, maxLat: 37.92, minLng: -122.48, maxLng: -121.82 };
function project(lat: number, lng: number, width = 760, height = 340) {
  const x = ((lng - BOUNDS.minLng) / (BOUNDS.maxLng - BOUNDS.minLng)) * (width - 80) + 40;
  const y = height - (((lat - BOUNDS.minLat) / (BOUNDS.maxLat - BOUNDS.minLat)) * (height - 60) + 30);
  return { x: Math.max(24, Math.min(width - 24, x)), y: Math.max(24, Math.min(height - 24, y)) };
}

export function CorridorMap({ vehicles, shipments, warehouses }: { vehicles: any[]; shipments: any[]; warehouses: any[] }) {
  return (
    <div className="bg-[#0c121e] border border-slate-800 rounded-md overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800 text-xs">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
          <span className="font-mono font-semibold text-slate-100 uppercase tracking-wider">Bay Area Freight Corridor — Live Telemetry Grid</span>
        </div>
        <div className="flex items-center gap-4 text-[11px] font-mono text-slate-400">
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 bg-sky-400 rounded-full" /> Vehicle</span>
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 bg-amber-400 rounded-sm" /> Delayed</span>
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 bg-emerald-400 rounded-sm" /> Hub</span>
        </div>
      </div>
      <svg viewBox="0 0 760 340" className="w-full h-[310px] block select-none">
        {[80, 160, 240, 320, 400, 480, 560, 640].map((x) => <line key={`gx-${x}`} x1={x} y1={0} x2={x} y2={340} stroke="#172033" strokeWidth={1} />)}
        {[60, 120, 180, 240, 300].map((y) => <line key={`gy-${y}`} x1={0} y1={y} x2={760} y2={y} stroke="#172033" strokeWidth={1} />)}
        <polyline points="130,90 215,175 390,260 565,295" fill="none" stroke="#1e293b" strokeWidth={3} strokeDasharray="6 4" />
        <polyline points="265,78 430,175 565,295" fill="none" stroke="#1e293b" strokeWidth={3} strokeDasharray="6 4" />
        {warehouses.map((w) => {
          const { x, y } = project(w.latitude, w.longitude);
          return <g key={w.id}><rect x={x - 6} y={y - 6} width={12} height={12} fill="#10b981" stroke="#022c22" strokeWidth={1.5} rx={2} /><text x={x + 10} y={y + 4} fill="#94a3b8" fontSize={10} fontFamily="monospace">{w.code}</text></g>;
        })}
        {shipments.map((s) => {
          const { x, y } = project(s.destination_lat, s.destination_lng);
          const color = s.status === 'DELAYED' ? '#f59e0b' : s.status === 'DELIVERED' ? '#10b981' : '#64748b';
          return <g key={s.id}><circle cx={x} cy={y} r={4.5} fill={color} stroke="#0f172a" strokeWidth={1.2} /><text x={x + 8} y={y + 3} fill="#cbd5e1" fontSize={9.5} fontFamily="monospace">{s.tracking_number.slice(-4)} · {s.destination_city}</text></g>;
        })}
        {vehicles.filter((v) => v.latitude != null && v.longitude != null).map((v) => {
          const { x, y } = project(v.latitude, v.longitude);
          return (
            <g key={v.id}>
              <circle cx={x} cy={y} r={11} fill="#0ea5e9" fillOpacity={0.18} />
              <circle cx={x} cy={y} r={5.5} fill="#38bdf8" stroke="#0c121e" strokeWidth={1.5} />
              <rect x={x - 36} y={y - 24} width={94} height={16} rx={3} fill="#0f172a" stroke="#334155" strokeWidth={1} />
              <text x={x - 31} y={y - 13} fill="#f8fafc" fontSize={9} fontFamily="monospace">{v.plate_number} {v.speed_kmh ? `${Math.round(v.speed_kmh)}kph` : ''}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
