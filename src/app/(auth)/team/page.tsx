'use client';

import { useCallback, useEffect, useState } from 'react';
import { Trash2, UserPlus } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import type { InviteDTO, MemberDTO } from '@/lib/server/members';
import type { UserRole } from '@/types';

const ROLES: { value: UserRole; label: string; hint: string }[] = [
  { value: 'owner', label: 'Owner', hint: 'Everything, including finance, team and AI budget' },
  { value: 'manager', label: 'Manager', hint: 'Add and edit works and alerts, manage memory' },
  { value: 'viewer', label: 'Viewer', hint: 'Read only' },
];

export default function TeamPage() {
  const { activeBusiness, apiFetch, isOwner, user, demoMode } = useAuth();
  const businessId = activeBusiness?.id || '';
  const [members, setMembers] = useState<MemberDTO[]>([]);
  const [invites, setInvites] = useState<InviteDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<UserRole>('viewer');
  const [busy, setBusy] = useState(false);

  const allowed = Boolean(businessId) && isOwner && !demoMode;

  type Loaded = { members?: MemberDTO[]; invites?: InviteDTO[]; error?: string };

  const fetchTeam = useCallback(async (): Promise<Loaded> => {
    try {
      const res = await apiFetch(`/api/members?businessId=${encodeURIComponent(businessId)}`);
      const data = await res.json();
      return res.ok ? data : { error: data.error || 'Could not load the team.' };
    } catch {
      return { error: 'Could not load the team. Check your connection.' };
    }
  }, [apiFetch, businessId]);

  const apply = useCallback((data: Loaded) => {
    if (data.members) setMembers(data.members);
    if (data.invites) setInvites(data.invites);
    if (data.error) setError(data.error);
    setLoading(false);
  }, []);

  const load = async () => apply(await fetchTeam());

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    fetchTeam().then((data) => {
      if (!cancelled) apply(data);
    });
    return () => {
      cancelled = true;
    };
  }, [allowed, fetchTeam, apply]);

  const call = async (path: string, init: RequestInit) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch(path, init);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'That did not work. Try again.');
      await load();
      return data as Record<string, unknown>;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work. Try again.');
      return null;
    } finally {
      setBusy(false);
    }
  };

  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    const result = await call('/api/members', { method: 'POST', body: JSON.stringify({ businessId, email, role }) });
    if (!result) return;
    setNotice(
      result.status === 'added'
        ? `${email} now has access.`
        : `${email} will get access when they sign in with that email address. No email is sent, so let them know.`
    );
    setEmail('');
  };

  if (!isOwner) return <p className="text-sm text-ix-text-secondary">Only the owner can manage the team.</p>;
  if (demoMode) return <p className="text-sm text-ix-text-secondary">Team management is available once Firebase sign-in is set up.</p>;

  const fieldClass =
    'h-11 px-3 rounded-xl bg-ix-bg border border-ix-border text-sm text-ix-text placeholder:text-ix-text-muted focus:border-ix-green focus:outline-none';

  return (
    <div className="max-w-2xl mx-auto space-y-5 animate-fade-in">
      <div>
        <h1 className="text-xl font-bold">Team</h1>
        <p className="text-sm text-ix-text-secondary mt-1">People who can open {activeBusiness?.name}.</p>
      </div>

      <form onSubmit={invite} className="rounded-2xl border border-ix-border bg-ix-surface p-4 space-y-3">
        <label htmlFor="invite-email" className="block text-xs font-semibold text-ix-text-secondary uppercase tracking-wider">
          Invite by email
        </label>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            id="invite-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
            placeholder="name@company.com" className={`${fieldClass} flex-1 min-w-0`}
          />
          <select value={role} onChange={(e) => setRole(e.target.value as UserRole)} aria-label="Role" className={fieldClass}>
            {ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
          <button
            type="submit" disabled={busy || !email.trim()}
            className="h-11 px-4 rounded-xl bg-ix-green text-ix-bg text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40"
          >
            <UserPlus className="w-4 h-4" /> Invite
          </button>
        </div>
        <p className="text-[11px] text-ix-text-muted">{ROLES.find((r) => r.value === role)?.hint}.</p>
      </form>

      {error && <p role="alert" className="text-sm text-ix-danger">{error}</p>}
      {notice && <p role="status" className="text-sm text-ix-green">{notice}</p>}

      <section>
        <h2 className="text-xs font-semibold text-ix-text-secondary uppercase tracking-wider mb-2">Members</h2>
        {loading ? (
          <p className="text-sm text-ix-text-muted">Loading…</p>
        ) : (
          <ul className="space-y-2">
            {members.map((m) => (
              <li key={m.uid} className="rounded-2xl border border-ix-border bg-ix-surface p-3 flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium truncate">
                    {m.name || m.email || m.uid}
                    {m.uid === user?.uid ? ' (you)' : ''}
                  </p>
                  {m.name && <p className="text-xs text-ix-text-muted truncate">{m.email}</p>}
                </div>
                <select
                  value={m.role} disabled={busy} aria-label={`Role for ${m.name || m.email}`}
                  onChange={(e) =>
                    call(`/api/members/${m.uid}`, { method: 'PATCH', body: JSON.stringify({ businessId, role: e.target.value }) })
                  }
                  className={`${fieldClass} h-10`}
                >
                  {ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                </select>
                <button
                  disabled={busy || m.uid === user?.uid} aria-label={`Remove ${m.name || m.email}`}
                  onClick={() => call(`/api/members/${m.uid}?businessId=${encodeURIComponent(businessId)}`, { method: 'DELETE' })}
                  className="w-10 h-10 rounded-lg flex items-center justify-center text-ix-text-muted hover:text-ix-danger hover:bg-ix-bg disabled:opacity-30"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {invites.length > 0 && (
        <section>
          <h2 className="text-xs font-semibold text-ix-text-secondary uppercase tracking-wider mb-2">Waiting to sign in</h2>
          <ul className="space-y-2">
            {invites.map((i) => (
              <li key={i.email} className="rounded-2xl border border-ix-border bg-ix-surface p-3 flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm truncate">{i.email}</p>
                  <p className="text-xs text-ix-text-muted capitalize">{i.role}</p>
                </div>
                <button
                  disabled={busy}
                  onClick={() =>
                    call(`/api/members?businessId=${encodeURIComponent(businessId)}&email=${encodeURIComponent(i.email)}`, { method: 'DELETE' })
                  }
                  className="h-10 px-3 rounded-lg border border-ix-border text-xs text-ix-text-secondary hover:text-ix-text"
                >
                  Cancel invite
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
