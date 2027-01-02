'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Brain, Check, ChevronRight, Copy, MessageCircle, Plus, Send, Square, X } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import type { ChatMemoryProposal, ChatMessageDTO, ChatStreamEvent, ChatWorkRef } from '@/lib/chat/protocol';
import { MAX_QUESTION_LENGTH } from '@/lib/chat/protocol';

// The floating "Ask" assistant. Questions go to POST /api/chat, which checks the
// caller's membership of the active business, lets Claude look things up with
// read-only tools, and streams the answer back.

interface UiMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  refs?: ChatWorkRef[];
  error?: string;
  retry?: string;
  streaming?: boolean;
}

interface Proposal extends ChatMemoryProposal {
  state: 'open' | 'editing' | 'saving' | 'saved' | 'error';
  draft: string;
  error?: string;
}

const SUGGESTIONS = ['Works led by Anas', 'Total construction works', 'How many works in March', 'Discontinued works'];
const WORK_ID = /WRK-\d{4}/;

/** Only **bold** is rendered; everything else is shown as plain text. */
function renderBold(text: string, keyPrefix: string) {
  return text.split(/(\*\*[^*\n]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') && part.length > 4 ? (
      <strong key={`${keyPrefix}-${i}`} className="font-semibold text-ix-text">{part.slice(2, -2)}</strong>
    ) : (
      <span key={`${keyPrefix}-${i}`}>{part}</span>
    )
  );
}

export default function WorksChat() {
  const { user, activeBusiness, apiFetch, isOwner, canEdit, demoMode } = useAuth();
  const router = useRouter();
  const businessId = activeBusiness?.id || '';
  const storageKey = `adminlink_chat:${businessId}:${user?.uid || ''}`;
  const noticeKey = `adminlink_ai_notice:${businessId}`;

  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [chatId, setChatId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [showNotice, setShowNotice] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, proposals, status, open]);

  // Resume this user's last chat in this business the first time the panel is opened.
  const firstOpen = () => {
    if (historyLoaded || demoMode || !businessId) return;
    setHistoryLoaded(true);
    try {
      setShowNotice(isOwner && localStorage.getItem(noticeKey) !== 'seen');
    } catch {
      setShowNotice(isOwner);
    }
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(storageKey);
    } catch {
      saved = null;
    }
    if (!saved) return;
    setLoadingHistory(true);
    apiFetch(`/api/chats/${encodeURIComponent(saved)}?businessId=${encodeURIComponent(businessId)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('gone');
        const data = (await res.json()) as { chatId: string; messages: ChatMessageDTO[] };
        setChatId(data.chatId);
        setMessages(data.messages.map((m) => ({ id: m.id, role: m.role, text: m.text, refs: m.refs })));
      })
      .catch(() => {
        try {
          localStorage.removeItem(storageKey);
        } catch {
          // ignore
        }
      })
      .finally(() => setLoadingHistory(false));
  };

  useEffect(() => () => abortRef.current?.abort(), []);

  const patchLast = (fn: (m: UiMessage) => UiMessage) =>
    setMessages((prev) => (prev.length ? [...prev.slice(0, -1), fn(prev[prev.length - 1])] : prev));

  const ask = useCallback(
    async (question: string) => {
      const q = question.trim();
      if (!q || busy) return;
      setInput('');
      setBusy(true);
      setStatus('Thinking…');
      const stamp = Date.now();
      setMessages((prev) => [
        ...prev.filter((m) => !m.error),
        { id: `u${stamp}`, role: 'user', text: q },
        { id: `a${stamp}`, role: 'assistant', text: '', streaming: true },
      ]);

      const controller = new AbortController();
      abortRef.current = controller;
      const fail = (message: string) => patchLast((m) => ({ ...m, streaming: false, error: message, retry: q }));

      try {
        const res = await apiFetch('/api/chat', {
          method: 'POST',
          body: JSON.stringify({ businessId, message: q, chatId }),
          signal: controller.signal,
        });
        if (!res.ok || !res.body) {
          const data = await res.json().catch(() => ({}));
          fail(data.error || 'The assistant could not answer right now. Try again.');
          return;
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let finished = false;
        const handle = (event: ChatStreamEvent) => {
          switch (event.t) {
            case 'start':
              setChatId(event.chatId);
              try {
                localStorage.setItem(storageKey, event.chatId);
              } catch {
                // ignore
              }
              break;
            case 'text':
              setStatus('');
              patchLast((m) => ({ ...m, text: m.text + event.v }));
              break;
            case 'status':
              setStatus(event.v);
              break;
            case 'refs':
              patchLast((m) => ({ ...m, refs: event.v }));
              break;
            case 'proposal':
              setProposals((prev) => [...prev, { ...event.v, state: 'open', draft: event.v.text }]);
              break;
            case 'done':
              finished = true;
              patchLast((m) => ({ ...m, id: event.messageId || m.id, text: m.text.trim(), streaming: false }));
              break;
            case 'error':
              finished = true;
              fail(event.message);
              break;
          }
        };
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let newline = buffer.indexOf('\n');
          while (newline >= 0) {
            const line = buffer.slice(0, newline).trim();
            buffer = buffer.slice(newline + 1);
            if (line) {
              try {
                handle(JSON.parse(line) as ChatStreamEvent);
              } catch {
                // ignore a malformed line
              }
            }
            newline = buffer.indexOf('\n');
          }
        }
        if (!finished) fail('The connection dropped before the answer finished. Try again.');
      } catch {
        if (controller.signal.aborted) {
          // The user pressed Stop: keep what has arrived so far.
          patchLast((m) => ({ ...m, streaming: false, text: m.text.trim() || 'Stopped.' }));
        } else {
          fail("Couldn't reach the server. Check your connection and try again.");
        }
      } finally {
        setBusy(false);
        setStatus('');
        abortRef.current = null;
        inputRef.current?.focus();
      }
    },
    [apiFetch, businessId, busy, chatId, storageKey]
  );

  const newChat = () => {
    abortRef.current?.abort();
    setMessages([]);
    setProposals([]);
    setChatId(null);
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // ignore
    }
    inputRef.current?.focus();
  };

  const copy = async (m: UiMessage) => {
    try {
      await navigator.clipboard.writeText(m.text.replace(/\*\*/g, ''));
      setCopied(m.id);
      setTimeout(() => setCopied((c) => (c === m.id ? null : c)), 1500);
    } catch {
      // clipboard blocked
    }
  };

  const updateProposal = (id: string, patch: Partial<Proposal>) =>
    setProposals((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));

  const saveProposal = async (p: Proposal) => {
    updateProposal(p.id, { state: 'saving', error: undefined });
    try {
      const res = await apiFetch('/api/memory', {
        method: 'POST',
        body: JSON.stringify({ businessId, text: p.draft, category: p.category, source: 'ai' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not save.');
      updateProposal(p.id, { state: 'saved' });
    } catch (err) {
      updateProposal(p.id, { state: 'error', error: err instanceof Error ? err.message : 'Could not save.' });
    }
  };

  const openWork = (id: string) => {
    setOpen(false);
    router.push(`/works/${id}`);
  };

  const renderAnswer = (m: UiMessage) => {
    const refs = new Map((m.refs || []).map((r) => [r.workId, r]));
    const blocks: React.ReactNode[] = [];
    let plain: string[] = [];
    const flush = (key: string) => {
      if (plain.length === 0) return;
      blocks.push(
        <p key={key} className="whitespace-pre-wrap break-words">{renderBold(plain.join('\n'), key)}</p>
      );
      plain = [];
    };
    m.text.split('\n').forEach((line, i) => {
      const ref = refs.get(line.match(WORK_ID)?.[0] || '');
      if (ref && line.trim().startsWith(ref.workId)) {
        flush(`p${i}`);
        const rest = line.trim().slice(ref.workId.length).replace(/^\s*[·•\-–—:]\s*/, '');
        blocks.push(
          <button
            key={`w${i}`}
            onClick={() => openWork(ref.id)}
            className="w-full flex items-center gap-2 text-left px-2.5 py-2 rounded-lg bg-ix-surface border border-ix-border hover:border-ix-green/40 transition-colors"
          >
            <span className="min-w-0 flex-1 text-xs text-ix-text truncate">
              <span className="font-mono text-ix-green mr-1.5">{ref.workId}</span>
              {rest.replace(/\*\*/g, '')}
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-ix-text-muted flex-shrink-0" />
          </button>
        );
      } else {
        plain.push(line);
      }
    });
    flush('pend');
    return <div className="space-y-1.5">{blocks}</div>;
  };

  if (!user || !activeBusiness) return null;

  const empty = messages.length === 0 && !loadingHistory;

  return (
    <>
      {open && (
        <div
          role="dialog"
          aria-label={`Ask about ${activeBusiness.name}`}
          className="fixed z-50 inset-x-2 bottom-20 top-16 sm:top-auto sm:inset-x-auto sm:right-4 sm:bottom-24 sm:w-[26rem] sm:h-[34rem] sm:max-h-[calc(100vh-8rem)] lg:right-6 flex flex-col rounded-2xl border border-ix-border bg-ix-surface shadow-2xl animate-fade-in"
        >
          <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-ix-border">
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-ix-text">Ask</h2>
              <p className="text-[11px] text-ix-text-muted truncate">{activeBusiness.name}</p>
            </div>
            <div className="flex items-center gap-1 flex-shrink-0">
              {canEdit && !demoMode && (
                <button
                  onClick={() => {
                    setOpen(false);
                    router.push('/memory');
                  }}
                  className="h-9 px-2.5 rounded-lg text-[11px] font-medium text-ix-text-secondary hover:text-ix-text hover:bg-ix-bg flex items-center gap-1.5"
                >
                  <Brain className="w-3.5 h-3.5" /> Memory
                </button>
              )}
              <button
                onClick={newChat}
                className="h-9 px-2.5 rounded-lg text-[11px] font-medium text-ix-text-secondary hover:text-ix-text hover:bg-ix-bg flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> New chat
              </button>
              <button
                onClick={() => setOpen(false)}
                aria-label="Close"
                className="w-9 h-9 rounded-lg flex items-center justify-center text-ix-text-muted hover:text-ix-text hover:bg-ix-bg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-3" aria-live="polite">
            {showNotice && (
              <div className="rounded-xl border border-ix-border bg-ix-bg p-3 text-[11px] leading-relaxed text-ix-text-secondary">
                To answer a question, the works that match it are sent to Anthropic&apos;s API (the AI service behind
                this assistant). Only matching records are sent, never the whole database.
                <button
                  onClick={() => {
                    setShowNotice(false);
                    try {
                      localStorage.setItem(noticeKey, 'seen');
                    } catch {
                      // ignore
                    }
                  }}
                  className="ml-1.5 text-ix-green font-semibold"
                >
                  Got it
                </button>
              </div>
            )}

            {demoMode && (
              <p className="text-xs text-ix-text-secondary">
                The assistant needs Firebase sign-in and an Anthropic API key, so it is off while you browse sample data.
              </p>
            )}
            {loadingHistory && <p className="text-xs text-ix-text-muted">Loading your last chat…</p>}
            {empty && !demoMode && (
              <p className="text-xs text-ix-text-secondary">
                Ask about works, leads, budgets or payouts in {activeBusiness.name}.
              </p>
            )}

            {messages.map((m) => (
              <div key={m.id} className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
                {m.role === 'user' ? (
                  <div className="max-w-[88%] rounded-2xl px-3 py-2 text-xs bg-ix-green text-ix-bg font-medium whitespace-pre-wrap break-words">
                    {m.text}
                  </div>
                ) : (
                  <div className="max-w-[94%] min-w-0 rounded-2xl px-3 py-2 text-xs leading-relaxed bg-ix-bg border border-ix-border text-ix-text-secondary">
                    {m.text && renderAnswer(m)}
                    {m.streaming && !m.text && <span className="text-ix-text-muted">{status || 'Thinking…'}</span>}
                    {m.streaming && m.text && status && <p className="mt-1.5 text-ix-text-muted">{status}</p>}
                    {m.error && (
                      <div role="alert" className={m.text ? 'mt-2' : ''}>
                        <p className="text-ix-danger">{m.error}</p>
                        {m.retry && (
                          <button onClick={() => ask(m.retry!)} className="mt-1.5 text-ix-green font-semibold">
                            Try again
                          </button>
                        )}
                      </div>
                    )}
                    {!m.streaming && m.text && !m.error && (
                      <button
                        onClick={() => copy(m)}
                        className="mt-1.5 -ml-1 h-7 px-1.5 rounded-md flex items-center gap-1 text-[10px] text-ix-text-muted hover:text-ix-text"
                      >
                        {copied === m.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        {copied === m.id ? 'Copied' : 'Copy'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}

            {proposals
              .filter((p) => p.state !== 'saved')
              .map((p) => (
                <div key={p.id} className="rounded-xl border border-ix-green/30 bg-ix-green-dim p-3 text-xs">
                  <p className="font-semibold text-ix-text mb-1.5">Save to memory?</p>
                  {p.state === 'editing' ? (
                    <textarea
                      value={p.draft}
                      onChange={(e) => updateProposal(p.id, { draft: e.target.value })}
                      rows={3}
                      maxLength={500}
                      aria-label="Memory text"
                      className="w-full rounded-lg bg-ix-bg border border-ix-border p-2 text-xs text-ix-text focus:border-ix-green focus:outline-none"
                    />
                  ) : (
                    <p className="text-ix-text-secondary">{p.draft}</p>
                  )}
                  {p.error && <p className="mt-1 text-ix-danger">{p.error}</p>}
                  <div className="mt-2 flex gap-1.5">
                    <button
                      onClick={() => saveProposal(p)}
                      disabled={p.state === 'saving' || !p.draft.trim()}
                      className="h-8 px-3 rounded-lg bg-ix-green text-ix-bg font-semibold disabled:opacity-50"
                    >
                      {p.state === 'saving' ? 'Saving…' : 'Save'}
                    </button>
                    {p.state !== 'editing' && (
                      <button
                        onClick={() => updateProposal(p.id, { state: 'editing' })}
                        className="h-8 px-3 rounded-lg border border-ix-border text-ix-text-secondary hover:text-ix-text"
                      >
                        Edit
                      </button>
                    )}
                    <button
                      onClick={() => setProposals((prev) => prev.filter((x) => x.id !== p.id))}
                      className="h-8 px-3 rounded-lg border border-ix-border text-ix-text-secondary hover:text-ix-text"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              ))}
            {proposals.some((p) => p.state === 'saved') && (
              <p className="text-[11px] text-ix-text-muted">Saved to memory.</p>
            )}
            <div ref={endRef} />
          </div>

          {empty && !demoMode && (
            <div className="px-3 pb-1 flex gap-1.5 overflow-x-auto no-scrollbar">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => ask(s)}
                  className="flex-shrink-0 h-8 px-3 rounded-full bg-ix-bg border border-ix-border text-[11px] text-ix-text-secondary hover:text-ix-text hover:border-ix-green/40"
                >
                  {s}
                </button>
              ))}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              ask(input);
            }}
            className="p-3 flex items-center gap-2"
          >
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              maxLength={MAX_QUESTION_LENGTH}
              disabled={demoMode}
              placeholder="Ask a question"
              aria-label="Your question"
              className="flex-1 min-w-0 h-11 px-3 rounded-xl bg-ix-bg border border-ix-border text-sm text-ix-text placeholder:text-ix-text-muted focus:border-ix-green focus:outline-none disabled:opacity-50"
            />
            {busy ? (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                aria-label="Stop generating"
                className="w-11 h-11 rounded-xl border border-ix-border text-ix-text flex items-center justify-center hover:border-ix-danger hover:text-ix-danger"
              >
                <Square className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="submit"
                aria-label="Send"
                disabled={!input.trim() || demoMode}
                className="w-11 h-11 rounded-xl bg-ix-green text-ix-bg flex items-center justify-center hover:bg-ix-green-hover active:scale-95 transition-all disabled:opacity-40"
              >
                <Send className="w-4 h-4" />
              </button>
            )}
          </form>
        </div>
      )}

      <button
        onClick={() => {
          if (!open) firstOpen();
          setOpen(!open);
        }}
        aria-label={open ? 'Close assistant' : 'Ask the assistant'}
        aria-expanded={open}
        className={`fixed z-50 bottom-24 right-4 lg:bottom-6 lg:right-24 h-12 px-4 rounded-full bg-ix-surface border border-ix-border text-ix-text shadow-2xl items-center ${open ? 'hidden sm:flex' : 'flex'} gap-2 hover:border-ix-green/50 active:scale-95 transition-all`}
      >
        <MessageCircle className="w-4 h-4 text-ix-green" />
        <span className="text-xs font-semibold">Ask</span>
      </button>
    </>
  );
}
