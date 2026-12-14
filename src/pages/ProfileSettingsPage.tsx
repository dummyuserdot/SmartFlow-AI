import React, { useEffect, useState } from 'react';
import { apiFetch, type SessionUser } from '../lib/api';

interface SessionRow {
  id: string;
  user_agent: string;
  created_at: string;
  expires_at: string;
}

export const ProfileSettingsPage: React.FC<{
  user: SessionUser;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
}> = ({ user, theme, onToggleTheme }) => {
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [regEnabled, setRegEnabled] = useState(true);
  const [confThreshold, setConfThreshold] = useState(0.45);
  const [supportedClasses, setSupportedClasses] = useState<string[]>(['car', 'motorcycle', 'bus', 'truck', 'bicycle']);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const [me, setRes] = await Promise.all([
        apiFetch<{ sessions: SessionRow[]; currentSessionId: string }>('/api/auth/me'),
        apiFetch<{ settings: Record<string, unknown> }>('/api/settings'),
      ]);
      setSessions(me.sessions);
      setCurrentSessionId(me.currentSessionId);
      setRegEnabled(setRes.settings.registration_enabled === true || setRes.settings.registration_enabled === 'true');
      setConfThreshold(Number(setRes.settings.confidence_threshold || 0.45));
      if (Array.isArray(setRes.settings.supported_classes)) {
        setSupportedClasses(setRes.settings.supported_classes as string[]);
      }
    } catch (err) {
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setError(null);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setMessage('Password updated securely.');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleSaveSettings = async () => {
    setMessage(null);
    setError(null);
    try {
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          registration_enabled: String(regEnabled),
          confidence_threshold: confThreshold,
          supported_classes: supportedClasses,
        }),
      });
      setMessage('System AI & registration configuration saved.');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const revokeSession = async (id: string) => {
    setError(null);
    setMessage(null);
    try {
      await apiFetch(`/api/auth/sessions/${id}`, { method: 'DELETE' });
      setMessage('Session revoked.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const toggleClass = (cls: string) => {
    setSupportedClasses((prev) =>
      prev.includes(cls) ? prev.filter((c) => c !== cls) : [...prev, cls]
    );
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {message && <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300">{message}</div>}
      {error && <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">{error}</div>}

      <div className="grid md:grid-cols-2 gap-6">
        <div className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-4">
          <h2 className="font-display text-sm font-semibold">Profile & Appearance</h2>
          <div className="text-xs space-y-1.5">
            <div><span className="text-slate-500">Full Name:</span> {user.fullName}</div>
            <div><span className="text-slate-500">Email:</span> {user.email}</div>
            <div><span className="text-slate-500">Assigned Role:</span> <span className="capitalize font-medium">{user.role}</span></div>
          </div>
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-600 dark:text-slate-300">Dashboard Theme ({theme})</span>
            <button
              type="button"
              onClick={onToggleTheme}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Switch to {theme === 'dark' ? 'Light' : 'Dark'}
            </button>
          </div>
        </div>

        <form onSubmit={handlePasswordChange} className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3">
          <h2 className="font-display text-sm font-semibold">Change Password</h2>
          <div>
            <label className="block text-xs mb-1">Current Password</label>
            <input type="password" required value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
          </div>
          <div>
            <label className="block text-xs mb-1">New Password (min 8 chars)</label>
            <input type="password" required minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
          </div>
          <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium">
            Update Password
          </button>
        </form>
      </div>

      {user.role === 'admin' && (
        <div className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-4">
          <h2 className="font-display text-sm font-semibold">Administrator AI & Security Configuration</h2>
          <div className="grid md:grid-cols-2 gap-4 text-xs">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={regEnabled} onChange={(e) => setRegEnabled(e.target.checked)} />
              <span>Allow Public Analyst Self-Registration</span>
            </label>
            <div>
              <label className="block mb-1">Detection Confidence Threshold ({confThreshold})</label>
              <input
                type="range"
                min={0.2}
                max={0.85}
                step={0.05}
                value={confThreshold}
                onChange={(e) => setConfThreshold(Number(e.target.value))}
                className="w-full"
              />
            </div>
          </div>
          <div className="text-xs">
            <div className="mb-2 font-medium">Supported Vehicle Classes</div>
            <div className="flex flex-wrap gap-4">
              {['car', 'motorcycle', 'bus', 'truck', 'bicycle'].map((cls) => (
                <label key={cls} className="flex items-center gap-1.5 capitalize">
                  <input type="checkbox" checked={supportedClasses.includes(cls)} onChange={() => toggleClass(cls)} />
                  <span>{cls}</span>
                </label>
              ))}
            </div>
          </div>
          <button type="button" onClick={handleSaveSettings} className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium">
            Save Configuration
          </button>
        </div>
      )}

      <div className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3">
        <h2 className="font-display text-sm font-semibold">Active Sessions</h2>
        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {sessions.map((s) => (
            <div key={s.id} className="py-2.5 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="font-medium truncate">
                  {s.id === currentSessionId ? 'Current Session' : 'Authenticated Session'} · {s.user_agent}
                </div>
                <div className="text-slate-500 font-mono">Expires {new Date(s.expires_at).toLocaleString()}</div>
              </div>
              {s.id !== currentSessionId && (
                <button type="button" onClick={() => revokeSession(s.id)} className="px-3 py-2 rounded border border-slate-300 dark:border-slate-700 text-xs shrink-0 hover:bg-slate-100 dark:hover:bg-slate-800">
                  Revoke
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
