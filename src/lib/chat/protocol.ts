// Events sent from POST /api/chat to the browser, one JSON object per line.
export interface ChatWorkRef {
  workId: string; // WRK-0042
  id: string; // document id, used for /works/[id]
  name: string;
}

export interface ChatMemoryProposal {
  id: string;
  text: string;
  category: string;
}

export type ChatStreamEvent =
  | { t: 'start'; chatId: string }
  | { t: 'text'; v: string }
  | { t: 'status'; v: string }
  | { t: 'refs'; v: ChatWorkRef[] }
  | { t: 'proposal'; v: ChatMemoryProposal }
  | { t: 'done'; chatId: string; messageId: string; stopped?: boolean }
  | { t: 'error'; message: string };

export interface ChatMessageDTO {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  refs?: ChatWorkRef[];
  createdAt: string;
}

export const MAX_QUESTION_LENGTH = 2000;
