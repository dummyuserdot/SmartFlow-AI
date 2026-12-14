import React, { useEffect, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { UserRole } from '../engine/types';

interface UserRow {
  id: number;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: number;
  created_at: string;
  last_login_at: string | null;
}

export const UsersPage: React.FC = () => {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('operator');
  const [resetUserId, setResetUserId] = useState<number | null>(null);
  const [resetPasswordInput, setResetPasswordInput] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const res = await apiFetch<{ users: UserRow[] }>('/api/users');
      setUsers(res.users);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      await apiFetch('/api/users', {
        method: 'POST',
        body: JSON.stringify({ email, fullName, password, role }),
      });
      setEmail('');
      setFullName('');
      setPassword('');
      setMessage('User account created.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const updateRole = async (id: number, nextRole: UserRole) => {
    setError(null);
    setMessage(null);
    try {
      await apiFetch(`/api/users/${id}`, { method: 'PATCH', body: JSON.stringify({ role: nextRole }) });
      setMessage('User role updated.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const toggleActive = async (u: UserRow) => {
    setError(null);
    setMessage(null);
    try {
      await apiFetch(`/api/users/${u.id}`, { method: 'PATCH', body: JSON.stringify({ isActive: !u.is_active }) });
      setMessage(`Account ${u.is_active ? 'disabled' : 'enabled'}.`);
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const submitPasswordReset = async (u: UserRow) => {
    setError(null);
    setMessage(null);
    if (resetPasswordInput.length < 8) {
      setError('Temporary password must be at least 8 characters.');
      return;
    }
    try {
      await apiFetch(`/api/users/${u.id}/password`, {
        method: 'PATCH',
        body: JSON.stringify({ newPassword: resetPasswordInput }),
      });
      setMessage(`Password updated for ${u.email}.`);
      setResetUserId(null);
      setResetPasswordInput('');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      {message && <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300">{message}</div>}
      {error && <div role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-600 dark:text-red-300">{error}</div>}

      <form onSubmit={handleCreate} className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 grid md:grid-cols-5 gap-3 items-end">
        <div>
          <label className="block text-xs font-medium mb-1">Full Name</label>
          <input required value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" placeholder="Jane Doe" />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Email</label>
          <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" placeholder="jane@smartflow.ai" />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Initial Password</label>
          <input required type="password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Role</label>
          <select value={role} onChange={(e) => setRole(e.target.value as UserRole)} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
            <option value="admin">Admin</option>
            <option value="operator">Operator</option>
            <option value="analyst">Analyst (Read-only)</option>
          </select>
        </div>
        <button type="submit" className="flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium whitespace-nowrap">
          <UserPlus className="w-3.5 h-3.5" />
          <span>Add User</span>
        </button>
      </form>

      <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <th className="py-3 px-4 font-medium">User</th>
              <th className="py-3 px-4 font-medium">Role</th>
              <th className="py-3 px-4 font-medium">Status</th>
              <th className="py-3 px-4 font-medium">Last Login</th>
              <th className="py-3 px-4 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {users.map((u) => (
              <tr key={u.id}>
                <td className="py-3 px-4">
                  <div className="font-medium text-slate-900 dark:text-white">{u.full_name}</div>
                  <div className="text-slate-500">{u.email}</div>
                </td>
                <td className="py-3 px-4">
                  <select
                    aria-label={`Role for ${u.email}`}
                    value={u.role}
                    onChange={(e) => updateRole(u.id, e.target.value as UserRole)}
                    className="px-2 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="admin">Admin</option>
                    <option value="operator">Operator</option>
                    <option value="analyst">Analyst</option>
                  </select>
                </td>
                <td className="py-3 px-4">
                  <span className={u.is_active ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-red-500 font-medium'}>
                    {u.is_active ? 'Active' : 'Disabled'}
                  </span>
                </td>
                <td className="py-3 px-4 font-mono tabular-nums text-slate-500">
                  {u.last_login_at ? new Date(u.last_login_at).toLocaleString() : 'Never'}
                </td>
                <td className="py-3 px-4 text-right">
                  {resetUserId === u.id ? (
                    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                      <input
                        type="password"
                        minLength={8}
                        value={resetPasswordInput}
                        onChange={(e) => setResetPasswordInput(e.target.value)}
                        placeholder="Min 8 chars"
                        aria-label={`New password for ${u.email}`}
                        className="w-32 px-2 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => submitPasswordReset(u)}
                        className="px-2.5 py-1.5 rounded bg-blue-600 text-white hover:bg-blue-700 whitespace-nowrap"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => { setResetUserId(null); setResetPasswordInput(''); }}
                        className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => { setResetUserId(u.id); setResetPasswordInput(''); }}
                        className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        Reset Password
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleActive(u)}
                        className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        {u.is_active ? 'Disable' : 'Enable'}
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
