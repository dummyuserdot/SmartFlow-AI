import type { UserRole } from '../engine/types';

export interface SessionUser {
  id: number;
  email: string;
  fullName: string;
  role: UserRole;
  isActive: boolean;
}

// Held exclusively in JS memory to protect session Bearer tokens from XSS storage theft
let inMemoryToken: string | null = null;
let inMemoryUser: SessionUser | null = null;

export function getStoredToken(): string | null {
  return inMemoryToken;
}

export function getStoredUser(): SessionUser | null {
  return inMemoryUser;
}

export function setAuthStorage(token: string, user: SessionUser): void {
  inMemoryToken = token;
  inMemoryUser = user;
}

export function clearAuthStorage(): void {
  inMemoryToken = null;
  inMemoryUser = null;
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const resp = await fetch(url, { ...options, headers });
  if (resp.status === 401 && !url.includes('/api/auth/login')) {
    clearAuthStorage();
    window.dispatchEvent(new Event('smartflow:unauthorized'));
  }

  const contentType = resp.headers.get('content-type') || '';
  if (!resp.ok) {
    let errMsg = `Request failed (${resp.status})`;
    if (contentType.includes('application/json')) {
      const data = (await resp.json()) as { error?: string };
      if (data?.error) errMsg = data.error;
    }
    throw new Error(errMsg);
  }

  if (contentType.includes('application/json')) {
    return (await resp.json()) as T;
  }
  return (await resp.text()) as unknown as T;
}

export async function fetchAuthorizedBlobUrl(url: string): Promise<string> {
  const token = getStoredToken();
  const resp = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!resp.ok) {
    throw new Error(`Failed to load media stream (${resp.status})`);
  }
  const blob = await resp.blob();
  return URL.createObjectURL(blob);
}

export function connectSmartFlowSocket(
  channel: 'traffic' | 'alerts',
  onMessage: (payload: Record<string, unknown>) => void,
  onStatus?: (connected: boolean) => void
): () => void {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${protocol}//${window.location.host}/ws/${channel}`);

  ws.onopen = () => onStatus?.(true);
  ws.onclose = () => onStatus?.(false);
  ws.onerror = () => onStatus?.(false);
  ws.onmessage = (evt) => {
    try {
      const parsed = JSON.parse(String(evt.data)) as Record<string, unknown>;
      onMessage(parsed);
    } catch {
      // Ignore malformed socket frames
    }
  };

  return () => {
    ws.close();
  };
}
