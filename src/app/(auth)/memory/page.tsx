'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Pencil, Pin, PinOff, Plus, Search, Trash2 } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import type { MemoryItem } from '@/lib/chat/memory';

const CATEGORIES: { value: string; label: string }[] = [
  { value: 'fact', label: 'Fact' },
  { value: 'preference', label: 'Preference' },
  { value: 'terminology', label: 'Terminology' },
  { value: 'people', label: 'People' },
  { value: 'category_keywords', label: 'Category keywords' },
];

function when(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export default function MemoryPage() {
  const { activeBusiness, apiFetch, canEdit, isOwner, demoMode } = useAuth();
  const businessId = activeBusiness?.id || '';
  const [items, setItems] = useState<MemoryItem[]>([]);
  const [ai, setAi] = useState<{ budgetUsd: number; spentUsd: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [text, setText] = useState('');
  const [category, setCategory] = useState('fact');
  const [editing, setEditing] = useState<{ id: string; text: string; category: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [busy, setBusy] = useState(false);

  const allowed = Boolean(businessId) && canEdit && !demoMode;

  type Loaded = { items?: MemoryItem[]; ai?: { budgetUsd: number; spentUsd: number }; error?: string };

  const fetchMemory = useCallback(async (): Promise<Loaded> => {
    try {
      const res = await apiFetch(`/api/memory?businessId=${encodeURIComponent(businessId)}`);
      const data = await res.json();
      return res.ok ? data : { error: data.error || 'Could not load memory.' };
    } catch {
      return { error: 'Could not load memory. Check your connection.' };
    }
  }, [apiFetch, businessId]);

  const apply = useCallback((data: Loaded) => {
    if (data.items) setItems(data.items);
    if (data.ai) setAi(data.ai);
    setError(data.error || '');
    setLoading(false);
  }, []);

  const load = async () => apply(await fetchMemory());

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    fetchMemory().then((data) => {
      if (!cancelled) apply(data);
    });
    return () => {
      cancelled = true;
    };
  }, [allowed, fetchMemory, apply]);

  const call = async (path: string, init: RequestInit) => {
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch(path, init);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'That did not work. Try again.');
      await load();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work. Try again.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    if (await call('/api/memory', { method: 'POST', body: JSON.stringify({ businessId, text, category, source: 'user' }) })) {
      setText('');
    }
  };

  const patch = (id: string, body: Record<string, unknown>) =>
    call(`/api/memory/${id}`, { method: 'PATCH', body: JSON.stringify({ businessId, ...body }) });

  const exportJson = () => {
    const blob = new Blob([JSON.stringify({ business: activeBusiness?.name, exportedAt: new Date().toISOString(), items }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `memory-${businessId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? items.filter((i) => `${i.text} ${i.category}`.toLowerCase().includes(q)) : items;
  }, [items, query]);

  if (!canEdit) {
    return <p className="text-sm text-ix-text-secondary">Memory is managed by owners and managers.</p>;
  }
  if (demoMode) {
    return <p className="text-sm text-ix-text-secondary">Memory is available once Firebase sign-in is set up.</p>;
  }

  const fieldClass =
    'h-11 px-3 rounded-xl bg-ix-bg border border-ix-border text-sm text-ix-text placeholder:text-ix-text-muted focus:border-ix-green focus:outline-none';

  return (
    <div className="max-w-2xl mx-auto space-y-5 animate-fade-in">
      <div>
        <h1 className="text-xl font-bold">Memory</h1>
        <p className="text-sm text-ix-text-secondary mt-1">
          Facts and preferences the assistant keeps in mind for {activeBusiness?.name}. Only this business sees them.
        </p>
      </div>

      {isOwner && ai && (
        <div className="rounded-2xl border border-ix-border bg-ix-surface p-4 text-sm text-ix-text-secondary space-y-1.5">
          <p>
            AI spend this month: <span className="text-ix-text font-semibold">${ai.spentUsd.toFixed(2)}</span> of a $
            {ai.budgetUsd.toFixed(2)} budget.
          </p>
          <p className="text-xs">
            To answer a question, the works that match it and the memory below are sent to Anthropic&apos;s API. The
            whole database is never sent.
          </p>
        </div>
      )}

      <form onSubmit={add} className="rounded-2xl border border-ix-border bg-ix-surface p-4 space-y-3">
        <label htmlFor="new-memory" className="block text-xs font-semibold text-ix-text-secondary uppercase tracking-wider">
          Add a fact or preference
        </label>
        <textarea
          id="new-memory" value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={500}
          placeholder='e.g. "Anas is our main salesperson" or "construction: builder, contractor, interiors, steel"'
          className="w-full rounded-xl bg-ix-bg border border-ix-border p-3 text-sm text-ix-text placeholder:text-ix-text-muted focus:border-ix-green focus:outline-none"
        />
        <div className="flex gap-2">
          <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category" className={`${fieldClass} flex-1 min-w-0`}>
            {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
          <button
            type="submit" disabled={busy || !text.trim()}
            className="h-11 px-4 rounded-xl bg-ix-green text-ix-bg text-sm font-semibold flex items-center gap-1.5 disabled:opacity-40"
          >
            <Plus className="w-4 h-4" /> Add
          </button>
        </div>
        <p className="text-[11px] text-ix-text-muted">
          Category keywords use the form &quot;name: word, word&quot;. They decide which works count as that category.
          Passwords, keys and phone numbers are refused.
        </p>
      </form>

      {error && <p role="alert" className="text-sm text-ix-danger">{error}</p>}

      <div className="flex gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ix-text-muted" />
          <input
            value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search memory" aria-label="Search memory"
            className={`${fieldClass} w-full pl-9`}
          />
        </div>
        <button
          onClick={exportJson} disabled={items.length === 0}
          className="h-11 px-3 rounded-xl border border-ix-border text-sm text-ix-text-secondary hover:text-ix-text flex items-center gap-1.5 disabled:opacity-40"
        >
          <Download className="w-4 h-4" /> Export
        </button>
      </div>

      {loading ? (
        <p className="text-sm text-ix-text-muted">Loading…</p>
      ) : visible.length === 0 ? (
        <p className="text-sm text-ix-text-secondary">
          {items.length === 0 ? 'Nothing saved yet. Add a fact above, or tell the assistant something worth remembering.' : 'No items match that search.'}
        </p>
      ) : (
        <ul className="space-y-2">
          {visible.map((item) => (
            <li key={item.id} className="rounded-2xl border border-ix-border bg-ix-surface p-4">
              {editing?.id === item.id ? (
                <div className="space-y-2">
                  <textarea
                    value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })} rows={3} maxLength={500}
                    aria-label="Memory text"
                    className="w-full rounded-xl bg-ix-bg border border-ix-border p-3 text-sm text-ix-text focus:border-ix-green focus:outline-none"
                  />
                  <div className="flex gap-2">
                    <select
                      value={editing.category} onChange={(e) => setEditing({ ...editing, category: e.target.value })}
                      aria-label="Category" className={`${fieldClass} flex-1 min-w-0`}
                    >
                      {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                    </select>
                    <button
                      disabled={busy || !editing.text.trim()}
                      onClick={async () => {
                        if (await patch(item.id, { text: editing.text, category: editing.category })) setEditing(null);
                      }}
                      className="h-11 px-4 rounded-xl bg-ix-green text-ix-bg text-sm font-semibold disabled:opacity-40"
                    >
                      Save
                    </button>
                    <button onClick={() => setEditing(null)} className="h-11 px-4 rounded-xl border border-ix-border text-sm">
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <p className="text-sm text-ix-text break-words">{item.text}</p>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <p className="text-[11px] text-ix-text-muted min-w-0 truncate">
                      {CATEGORIES.find((c) => c.value === item.category)?.label || item.category} ·{' '}
                      {item.source === 'ai' ? 'Suggested by the assistant' : 'Added by a person'} · {when(item.updatedAt)}
                      {item.pinned ? ' · Pinned' : ''}
                    </p>
                    <div className="flex items-center flex-shrink-0">
                      <button
                        onClick={() => patch(item.id, { pinned: !item.pinned })} disabled={busy}
                        aria-label={item.pinned ? 'Unpin' : 'Pin'} title={item.pinned ? 'Unpin' : 'Pin (always included first)'}
                        className={`w-9 h-9 rounded-lg flex items-center justify-center hover:bg-ix-bg ${item.pinned ? 'text-ix-green' : 'text-ix-text-muted hover:text-ix-text'}`}
                      >
                        {item.pinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
                      </button>
                      <button
                        onClick={() => setEditing({ id: item.id, text: item.text, category: item.category })}
                        aria-label="Edit" className="w-9 h-9 rounded-lg flex items-center justify-center text-ix-text-muted hover:text-ix-text hover:bg-ix-bg"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => call(`/api/memory/${item.id}?businessId=${encodeURIComponent(businessId)}`, { method: 'DELETE' })}
                        disabled={busy} aria-label="Delete"
                        className="w-9 h-9 rounded-lg flex items-center justify-center text-ix-text-muted hover:text-ix-danger hover:bg-ix-bg"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {isOwner && items.length > 0 && (
        <div className="pt-2 border-t border-ix-border">
          {confirmClear ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-ix-text-secondary">Delete all {items.length} items? This can&apos;t be undone.</span>
              <button
                disabled={busy}
                onClick={async () => {
                  await call(`/api/memory?businessId=${encodeURIComponent(businessId)}`, { method: 'DELETE' });
                  setConfirmClear(false);
                }}
                className="h-10 px-4 rounded-xl bg-ix-danger text-white text-sm font-semibold"
              >
                Delete all
              </button>
              <button onClick={() => setConfirmClear(false)} className="h-10 px-4 rounded-xl border border-ix-border text-sm">
                Keep them
              </button>
            </div>
          ) : (
            <button onClick={() => setConfirmClear(true)} className="text-sm text-ix-danger hover:underline">
              Clear all memory
            </button>
          )}
        </div>
      )}
    </div>
  );
}
