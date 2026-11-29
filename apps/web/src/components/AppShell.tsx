'use client';
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Activity, Box, Compass, LogOut, MapPin, PackageSearch, Truck, Warehouse } from 'lucide-react';
import { clearSession, getStoredUser, SessionUser } from '@/lib/api';

const NAV = [
  { href: '/dispatcher', label: 'Dispatch Tower', icon: Compass },
  { href: '/driver', label: 'Driver Console', icon: MapPin },
  { href: '/warehouse', label: 'Warehouse Hub', icon: Warehouse },
  { href: '/fleet', label: 'Fleet & Maint.', icon: Truck },
  { href: '/track', label: 'Customer Track', icon: PackageSearch },
];

export function AppShell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<SessionUser | null>(null);
  useEffect(() => { setUser(getStoredUser()); }, [pathname]);

  return (
    <div className="min-h-screen flex bg-[#f4f6f9] text-slate-900">
      <aside className="w-60 shrink-0 bg-[#0c121e] text-slate-200 flex flex-col border-r border-slate-800">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center gap-2.5">
          <div className="w-8 h-8 rounded bg-sky-500/15 border border-sky-500/40 flex items-center justify-center text-sky-400"><Box className="w-4 h-4" /></div>
          <div>
            <div className="font-semibold tracking-tight text-white text-sm leading-none">RouteSphere</div>
            <div className="text-[10px] font-mono text-slate-400 uppercase tracking-widest mt-1">Logistics OS v1.0</div>
          </div>
        </div>
        <nav className="flex-1 px-3 py-4 space-y-1">
          {NAV.map((item) => {
            const active = pathname === item.href || (pathname === '/' && item.href === '/dispatcher');
            const Icon = item.icon;
            return (
              <Link key={item.href} href={item.href} className={`flex items-center gap-2.5 px-3 py-2 rounded text-[13px] font-medium ${active ? 'bg-slate-800/90 text-white border-l-2 border-sky-400' : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/40'}`}>
                <Icon className="w-4 h-4 shrink-0" /><span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
        <div className="p-4 border-t border-slate-800 text-xs">
          {user ? (
            <div className="space-y-2">
              <div className="font-medium text-slate-100 truncate">{user.fullName}</div>
              <div className="font-mono text-[10px] text-sky-400 uppercase">{user.role}</div>
              <button onClick={() => { clearSession(); setUser(null); router.push('/login'); }} className="w-full mt-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium">
                <LogOut className="w-3.5 h-3.5" /> Sign out
              </button>
            </div>
          ) : (
            <Link href="/login" className="block text-center px-3 py-2 rounded bg-sky-600 hover:bg-sky-500 text-white font-medium">Sign in / Switch Role</Link>
          )}
        </div>
      </aside>
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white border-b border-slate-200 px-6 py-3.5 flex items-center justify-between">
          <div>
            <h1 className="text-base font-semibold text-slate-900 tracking-tight">{title}</h1>
            <p className="text-xs text-slate-500">{subtitle}</p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-mono">
            <Activity className="w-3.5 h-3.5" /> Telemetry Live
          </span>
        </header>
        <main className="flex-1 p-6 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
