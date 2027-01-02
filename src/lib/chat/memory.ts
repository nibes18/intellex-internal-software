import type { DocDb, DocWithId } from '@/lib/server/db';
import { HttpError, paths, type BusinessContext } from '@/lib/server/tenancy';

// ---------------------------------------------------------------------------
// Per-business memory: durable facts and preferences the assistant should know.
// Stored at businesses/{businessId}/memory/{memoryId}. Every function takes the
// BusinessContext produced by authorize(), so memory is always read and written
// under the caller's own business and can never mix across businesses.
// ---------------------------------------------------------------------------

export type MemorySource = 'user' | 'ai';

export interface MemoryItem {
  id: string;
  text: string;
  category: string;
  source: MemorySource;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  pinned: boolean;
}

export const MEMORY_CATEGORIES = ['fact', 'preference', 'terminology', 'people', 'category_keywords'] as const;
export const CATEGORY_KEYWORDS = 'category_keywords';
export const MAX_MEMORY_TEXT = 500;
export const MAX_MEMORY_ITEMS = 300;

// Rough token estimate (about 4 characters per token) used to keep the memory block small.
export const MEMORY_CHAR_BUDGET = 6000;

const DEFAULT_CATEGORY_KEYWORDS: Record<string, string[]> = {
  construction: [
    'construction', 'builder', 'contractor', 'contracting', 'civil', 'architect', 'landscaping',
    'steel', 'engineering', 'mep', 'floors', 'flooring', 'interior', 'interiors',
  ],
  food: ['food', 'restaurant', 'restaurent', 'cafe', 'cafeteria', 'chocolate', 'eat', 'kitchen', 'bites'],
  education: ['school', 'academy', 'education', 'educational', 'institute', 'consultant', 'training'],
  travel: ['travel', 'travels', 'holidays', 'tour'],
  medical: ['medical', 'dental', 'clinic', 'health', 'hospital', 'pharma'],
};

function toItem(d: DocWithId): MemoryItem {
  return {
    id: d.id,
    text: String(d.text || ''),
    category: String(d.category || 'fact'),
    source: d.source === 'ai' ? 'ai' : 'user',
    createdBy: String(d.createdBy || ''),
    createdAt: String(d.createdAt || ''),
    updatedAt: String(d.updatedAt || d.createdAt || ''),
    pinned: d.pinned === true,
  };
}

/** Why a text must not be stored, or null when it is fine. */
export function memoryRejection(text: string): string | null {
  const t = text.trim();
  if (!t) return 'Memory text is empty.';
  if (t.length > MAX_MEMORY_TEXT) return `Keep memory items under ${MAX_MEMORY_TEXT} characters.`;
  if (/\b(sk|pk|rk)[-_][A-Za-z0-9_-]{16,}|\bAIza[0-9A-Za-z_-]{20,}|\bAKIA[0-9A-Z]{12,}|-----BEGIN [A-Z ]*PRIVATE KEY/.test(t)) {
    return 'This looks like an API key or secret. Secrets are never stored in memory.';
  }
  if (/\b(password|passcode|otp|pin)\b\s*(is|:|=)/i.test(t)) {
    return 'This looks like a password. Passwords are never stored in memory.';
  }
  if (/(?:\+?\d[\s-]?){10,}/.test(t)) {
    return 'This contains a phone number. Phone numbers are not stored in memory.';
  }
  return null;
}

export function normalizeCategory(value: unknown): string {
  const c = typeof value === 'string' ? value.trim().toLowerCase().replace(/\s+/g, '_') : '';
  return (MEMORY_CATEGORIES as readonly string[]).includes(c) ? c : 'fact';
}

export async function listMemory(db: DocDb, ctx: BusinessContext): Promise<MemoryItem[]> {
  const docs = await db.list(paths.memory(ctx.businessId));
  return sortMemory(docs.map(toItem));
}

export function sortMemory(items: MemoryItem[]): MemoryItem[] {
  return [...items].sort(
    (a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id)
  );
}

export async function addMemory(
  db: DocDb,
  ctx: BusinessContext,
  input: { text: string; category?: unknown; source?: MemorySource; pinned?: boolean }
): Promise<MemoryItem> {
  const text = String(input.text || '').trim();
  const rejection = memoryRejection(text);
  if (rejection) throw new HttpError(400, rejection);
  const existing = await db.list(paths.memory(ctx.businessId));
  if (existing.length >= MAX_MEMORY_ITEMS) throw new HttpError(400, 'Memory is full. Delete some items first.');
  const now = new Date().toISOString();
  const data = {
    text,
    category: normalizeCategory(input.category),
    source: input.source === 'ai' ? 'ai' : 'user',
    createdBy: ctx.uid,
    createdAt: now,
    updatedAt: now,
    pinned: input.pinned === true,
  };
  const id = await db.add(paths.memory(ctx.businessId), data);
  return toItem({ ...data, id });
}

export async function updateMemory(
  db: DocDb,
  ctx: BusinessContext,
  id: string,
  patch: { text?: unknown; category?: unknown; pinned?: unknown }
): Promise<MemoryItem> {
  const path = paths.memoryItem(ctx.businessId, id);
  const current = await db.get(path);
  if (!current) throw new HttpError(404, 'Memory item not found.');
  const update: Record<string, unknown> = { updatedAt: new Date().toISOString() };
  if (patch.text !== undefined) {
    const text = String(patch.text).trim();
    const rejection = memoryRejection(text);
    if (rejection) throw new HttpError(400, rejection);
    update.text = text;
  }
  if (patch.category !== undefined) update.category = normalizeCategory(patch.category);
  if (patch.pinned !== undefined) update.pinned = patch.pinned === true;
  await db.set(path, update, { merge: true });
  return toItem({ ...current, ...update, id });
}

export async function deleteMemory(db: DocDb, ctx: BusinessContext, id: string): Promise<void> {
  await db.delete(paths.memoryItem(ctx.businessId, id));
}

export async function clearMemory(db: DocDb, ctx: BusinessContext): Promise<number> {
  const docs = await db.list(paths.memory(ctx.businessId));
  for (const d of docs) await db.delete(paths.memoryItem(ctx.businessId, d.id));
  await db.delete(paths.memoryDigest(ctx.businessId));
  return docs.length;
}

/**
 * Works have no category field, so each business keeps keyword lists in memory
 * (category "category_keywords", text "construction: builder, contractor, ...").
 * The first time a business is used the defaults are written once; after that the
 * owner's edits are the only source.
 */
export async function ensureCategoryDefaults(db: DocDb, ctx: BusinessContext): Promise<void> {
  const seeded = await db.transact(paths.business(ctx.businessId), (current) => {
    if (!current || current.categoriesSeeded === true) return { result: true };
    return { data: { ...current, categoriesSeeded: true }, result: false };
  });
  if (seeded) return;
  const now = new Date().toISOString();
  for (const [label, keywords] of Object.entries(DEFAULT_CATEGORY_KEYWORDS)) {
    await db.add(paths.memory(ctx.businessId), {
      text: `${label}: ${keywords.join(', ')}`,
      category: CATEGORY_KEYWORDS,
      source: 'ai',
      createdBy: 'system',
      createdAt: now,
      updatedAt: now,
      pinned: false,
    });
  }
}

/** Parses "construction: builder, contractor" items into { construction: [...] }. */
export function categoryMap(items: MemoryItem[]): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  items
    .filter((i) => i.category === CATEGORY_KEYWORDS)
    .forEach((i) => {
      const idx = i.text.indexOf(':');
      if (idx === -1) return;
      const label = i.text.slice(0, idx).trim().toLowerCase();
      const keywords = i.text.slice(idx + 1).split(',').map((k) => k.trim().toLowerCase()).filter(Boolean);
      if (label && keywords.length) map[label] = [...new Set([...(map[label] || []), ...keywords])];
    });
  return map;
}

export function resolveCategory(map: Record<string, string[]>, name: string): { label: string; keywords: string[] } | null {
  const n = name.trim().toLowerCase();
  if (!n) return null;
  const labels = Object.keys(map);
  const label =
    labels.find((l) => l === n) ||
    labels.find((l) => l === n.replace(/s$/, '') || `${l}s` === n) ||
    labels.find((l) => map[l].includes(n) || map[l].includes(n.replace(/s$/, '')));
  return label ? { label, keywords: map[label] } : null;
}

export interface MemoryBlock {
  text: string;
  included: MemoryItem[];
  overflow: MemoryItem[];
}

function line(item: MemoryItem): string {
  return `- [${item.category}${item.pinned ? ', pinned' : ''}] ${item.text.replace(/\s+/g, ' ')}`;
}

/**
 * Builds the memory section of the system prompt: pinned items first, then newest,
 * until the character budget is used. Items that do not fit are returned as
 * `overflow`; the caller replaces them with a short digest (see memory-digest.ts).
 */
export function buildMemoryBlock(items: MemoryItem[], digest?: string | null, budget = MEMORY_CHAR_BUDGET): MemoryBlock {
  const sorted = sortMemory(items);
  const included: MemoryItem[] = [];
  const overflow: MemoryItem[] = [];
  let used = 0;
  for (const item of sorted) {
    const cost = line(item).length + 1;
    if (used + cost <= budget) {
      included.push(item);
      used += cost;
    } else {
      overflow.push(item);
    }
  }
  const parts: string[] = [];
  if (included.length === 0 && overflow.length === 0) {
    parts.push('(No saved memory for this business yet.)');
  } else {
    parts.push(included.map(line).join('\n'));
    if (overflow.length > 0) {
      parts.push(
        digest
          ? `Summary of ${overflow.length} older items:\n${digest}`
          : `(${overflow.length} older items are not shown. Call list_memory if they may matter.)`
      );
    }
  }
  return { text: parts.join('\n\n'), included, overflow };
}

/** Changes whenever the set of overflow items changes, so a stale digest is detected. */
export function overflowFingerprint(overflow: MemoryItem[]): string {
  return overflow.map((i) => `${i.id}@${i.updatedAt}`).sort().join('|');
}
