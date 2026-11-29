'use client';
import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Box, ShieldCheck } from 'lucide-react';
import { apiFetch, saveSession, SessionUser } from '@/lib/api';

const DEMO_ACCOUNTS = [
  { label: 'Dispatcher', email: 'dispatcher@routesphere.io', target: '/dispatcher' },
  { label: 'Fleet Admin', email: 'admin@routesphere.io', target: '/fleet' },
  { label: 'Driver (Devon)', email: 'driver1@routesphere.io', target: '/driver' },
  { label: 'Warehouse Op', email: 'warehouse@routesphere.io', target: '/warehouse' },
  { label: 'Customer', email: 'customer1@acme-supply.io', target: '/track' },
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('dispatcher@routesphere.io');
  const [password, setPassword] = useState('RouteSphere123!');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function doLogin(targetEmail: string, targetPassword: string, redirectTo = '/dispatcher') {
    setLoading(true); setError(null);
    try {
      const res = await apiFetch<{ accessToken: string; refreshToken: string; user: SessionUser }>('/auth/login', {
        method: 'POST', body: JSON.stringify({ email: targetEmail, password: targetPassword }),
      });
      saveSession(res.accessToken, res.refreshToken, res.user);
      router.push(redirectTo);
    } catch (err) { setError(err instanceof Error ? err.message : 'Sign-in failed'); }
    finally { setLoading(false); }
  }

  return (
    <div className="min-h-screen bg-[#0c121e] flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-md p-7 shadow-xl">
        <div className="flex items-center gap-2.5 mb-6">
          <div className="w-9 h-9 rounded bg-slate-900 text-sky-400 flex items-center justify-center"><Box className="w-5 h-5" /></div>
          <div><h1 className="text-lg font-semibold text-slate-900">RouteSphere Sign In</h1><p className="text-xs text-slate-500">RBAC-protected logistics operations console</p></div>
        </div>
        {error && <div className="mb-4 px-3 py-2 text-xs bg-rose-50 border border-rose-200 text-rose-800 rounded">{error}</div>}
        <form onSubmit={(e) => { e.preventDefault(); doLogin(email, password); }} className="space-y-4">
          <div><label className="block text-xs font-medium text-slate-700 mb-1">Work Email</label><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded" required /></div>
          <div><label className="block text-xs font-medium text-slate-700 mb-1">Password</label><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded" required /></div>
          <button type="submit" disabled={loading} className="w-full py-2 px-4 rounded bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium">{loading ? 'Authenticating...' : 'Sign In'}</button>
        </form>
        <div className="mt-6 pt-5 border-t border-slate-200">
          <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase text-slate-500 mb-2.5"><ShieldCheck className="w-3.5 h-3.5 text-emerald-600" /> Quick Role Demo (RouteSphere123!)</div>
          <div className="grid grid-cols-2 gap-2">
            {DEMO_ACCOUNTS.map((acc) => (
              <button key={acc.email} type="button" onClick={() => doLogin(acc.email, 'RouteSphere123!', acc.target)} className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded hover:bg-slate-50 text-left text-slate-700">{acc.label}</button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
