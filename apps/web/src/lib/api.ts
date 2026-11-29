export const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';
export const TRACKING_BASE = process.env.NEXT_PUBLIC_TRACKING_URL || 'http://localhost:8000/api/v1';

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  role: 'FLEET_ADMIN' | 'DISPATCHER' | 'WAREHOUSE_OPERATOR' | 'DRIVER' | 'CUSTOMER';
  driverId?: string | null;
}

export function getStoredToken(): string | null {
  return typeof window === 'undefined' ? null : localStorage.getItem('rs_access_token');
}
export function getStoredUser(): SessionUser | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem('rs_user');
  if (!raw) return null;
  try { return JSON.parse(raw) as SessionUser; } catch { return null; }
}
export function saveSession(accessToken: string, refreshToken: string, user: SessionUser) {
  localStorage.setItem('rs_access_token', accessToken);
  localStorage.setItem('rs_refresh_token', refreshToken);
  localStorage.setItem('rs_user', JSON.stringify(user));
}
export function clearSession() {
  localStorage.removeItem('rs_access_token');
  localStorage.removeItem('rs_refresh_token');
  localStorage.removeItem('rs_user');
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(init.headers as Record<string, string> | undefined) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || `API request failed (${res.status})`);
  return data as T;
}

export async function trackingFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${TRACKING_BASE}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init.headers as Record<string, string> | undefined) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.detail || `Tracking error (${res.status})`);
  return data as T;
}
