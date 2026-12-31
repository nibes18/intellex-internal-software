'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { MessageCircle, Send, X, ChevronRight } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useData } from '@/contexts/DataContext';
import { answerQuestion, CHAT_HELP } from '@/lib/works-chat';
import { formatCurrency } from '@/lib/utils';
import type { Work } from '@/types';

interface ChatMessage {
  role: 'user' | 'bot';
  text: string;
  works?: Work[];
  extraTitle?: string;
  extraWorks?: Work[];
}

const SUGGESTIONS = [
  'Works led by Anas',
  'Total construction works',
  'How many works in March',
  'Discontinued works',
];

export default function WorksChat() {
  const { isOwner } = useAuth();
  const { works } = useData();
  const router = useRouter();

  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([
    { role: 'bot', text: `Ask me about your works, for example:\n${CHAT_HELP.replace(/^Try: /, '')}` },
  ]);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, open]);

  // Work details include phone numbers and money, so the chat is for the owner only.
  if (!isOwner) return null;

  const ask = (question: string) => {
    const q = question.trim();
    if (!q) return;
    const answer = answerQuestion(q, works);
    setMessages((prev) => [
      ...prev,
      { role: 'user', text: q },
      {
        role: 'bot',
        text: answer.text,
        works: answer.works,
        extraTitle: answer.extraTitle,
        extraWorks: answer.extraWorks,
      },
    ]);
    setInput('');
  };

  const openWork = (work: Work) => {
    setOpen(false);
    router.push(`/works/${work.id}`);
  };

  const workRow = (work: Work) => (
    <button
      key={work.id}
      onClick={() => openWork(work)}
      className="w-full flex items-center gap-2 text-left px-2.5 py-1.5 rounded-lg bg-ix-bg border border-ix-border hover:border-ix-green/40 transition-colors"
    >
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-ix-text truncate">
          <span className="font-mono text-ix-green mr-1.5">{work.workId}</span>
          {work.projectName || work.clientName}
        </p>
        <p className="text-[10px] text-ix-text-muted truncate">
          {work.salespersonName ? `Lead: ${work.salespersonName}` : 'No lead'}
          {work.totalBudget > 0 ? ` • ${formatCurrency(work.totalBudget)}` : ''}
          {work.statusLabel ? ` • ${work.statusLabel}` : ''}
        </p>
      </div>
      <ChevronRight className="w-3.5 h-3.5 text-ix-text-muted flex-shrink-0" />
    </button>
  );

  return (
    <>
      {open && (
        <div className="fixed z-50 bottom-40 right-4 left-4 sm:left-auto sm:w-[26rem] lg:bottom-24 lg:right-6 h-[60vh] max-h-[34rem] flex flex-col rounded-2xl border border-ix-border bg-ix-surface shadow-2xl animate-fade-in">
          <div className="flex items-center justify-between px-4 py-3 border-b border-ix-border">
            <div>
              <h2 className="text-sm font-bold text-ix-text">Ask about works</h2>
              <p className="text-[10px] text-ix-text-muted">Searches all {works.length} works in AdminLink</p>
            </div>
            <button onClick={() => setOpen(false)} aria-label="Close chat" className="p-1 text-ix-text-muted hover:text-ix-text">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {messages.map((m, i) => (
              <div key={i} className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
                <div
                  className={`max-w-[92%] rounded-2xl px-3 py-2 text-xs ${
                    m.role === 'user'
                      ? 'bg-ix-green text-ix-bg font-medium'
                      : 'bg-ix-bg border border-ix-border text-ix-text-secondary'
                  }`}
                >
                  <p className="whitespace-pre-wrap">{m.text}</p>
                  {m.works && m.works.length > 1 && (
                    <div className="mt-2 space-y-1.5">{m.works.map(workRow)}</div>
                  )}
                  {m.works && m.works.length === 1 && (
                    <div className="mt-2">{workRow(m.works[0])}</div>
                  )}
                  {m.extraWorks && m.extraWorks.length > 0 && (
                    <div className="mt-3">
                      <p className="text-[10px] text-ix-text-muted mb-1.5">{m.extraTitle}</p>
                      <div className="space-y-1.5">{m.extraWorks.map(workRow)}</div>
                    </div>
                  )}
                </div>
              </div>
            ))}
            <div ref={endRef} />
          </div>

          <div className="px-3 pt-2 flex gap-1.5 overflow-x-auto no-scrollbar">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                onClick={() => ask(s)}
                className="flex-shrink-0 px-2.5 py-1 rounded-full bg-ix-bg border border-ix-border text-[10px] text-ix-text-secondary hover:text-ix-text hover:border-ix-green/40"
              >
                {s}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              ask(input);
            }}
            className="p-3 flex items-center gap-2"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Type a question..."
              className="flex-1 h-10 px-3 rounded-xl bg-ix-bg border border-ix-border text-sm text-ix-text placeholder:text-ix-text-muted focus:border-ix-green focus:outline-none"
            />
            <button
              type="submit"
              aria-label="Send"
              className="w-10 h-10 rounded-xl bg-ix-green text-ix-bg flex items-center justify-center hover:bg-ix-green-hover active:scale-95 transition-all"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}

      <button
        onClick={() => setOpen(!open)}
        aria-label="Ask about works"
        className="fixed z-50 bottom-24 right-4 lg:bottom-6 lg:right-24 h-12 px-4 rounded-full bg-ix-surface border border-ix-border text-ix-text shadow-2xl flex items-center gap-2 hover:border-ix-green/50 active:scale-95 transition-all"
      >
        <MessageCircle className="w-4 h-4 text-ix-green" />
        <span className="text-xs font-semibold">Ask</span>
      </button>
    </>
  );
}
