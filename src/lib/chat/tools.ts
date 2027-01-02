import type Anthropic from '@anthropic-ai/sdk';
import type { Work } from '@/types';
import type { DocDb } from '@/lib/server/db';
import { paths, roleAtLeast, type BusinessContext } from '@/lib/server/tenancy';
import {
  aggregateWorks, getWork, searchWorks, MAX_ROWS,
  type Metric, type ViewOptions, type WorkFilters, type WorkRow,
} from './work-tools';
import {
  categoryMap, listMemory, memoryRejection, normalizeCategory, resolveCategory, type MemoryItem,
} from './memory';

// ---------------------------------------------------------------------------
// Tools Claude can call. All are read-only and run on the server for the
// business in `ctx` (already authorized). propose_memory does not write either:
// it only asks the UI to show "Save to memory?".
// ---------------------------------------------------------------------------

const FILTER_PROPERTIES = {
  text: { type: 'string', description: 'Free-text search across work id, name, website, notes, lead and status. All words must match.' },
  lead: { type: 'string', description: 'Lead / salesperson name, e.g. "Anas". A work with several leads matches each of them.' },
  developer: { type: 'string', description: 'Developer name, or "unassigned" for works with no developer.' },
  status: { type: 'string', description: 'Status, e.g. "discontinued", "on hold", "historical", "completed", "ongoing".' },
  section: { type: 'string', description: 'Sheet section or month the work is listed under, e.g. "March".' },
  category: { type: 'string', description: 'A category name from this business\'s keyword lists, e.g. "construction". Resolved to keywords on the server.' },
  category_keywords: { type: 'array', items: { type: 'string' }, description: 'Explicit keywords to match in work name, website and notes. Use instead of `category` for an ad-hoc group.' },
  payout_person: { type: 'string', description: 'Person named in payout entries, e.g. "sruthi".' },
  min_budget: { type: 'number', description: 'Minimum total budget in INR.' },
  max_budget: { type: 'number', description: 'Maximum total budget in INR. Works with no budget recorded are excluded.' },
} as const;

export function toolDefinitions(ctx: BusinessContext): Anthropic.Tool[] {
  const tools: Anthropic.Tool[] = [
    {
      name: 'search_works',
      description:
        `Find works in this business and return up to ${MAX_ROWS} rows. Use for "which works", "list", "show", or to look up one work by name, website or phone. ` +
        'Amounts are INR. A null field means "not recorded", never zero. `total_matches` is the full count even when rows are truncated.',
      input_schema: { type: 'object', properties: FILTER_PROPERTIES, additionalProperties: false },
    },
    {
      name: 'aggregate_works',
      description:
        'Count works and add up money with the same filters as search_works. Use for "how many", "total", "sum", "breakdown by lead", "by month". ' +
        'Always use this for totals instead of adding rows yourself. Sums come with how many works had no amount recorded.',
      input_schema: {
        type: 'object',
        properties: {
          ...FILTER_PROPERTIES,
          metrics: {
            type: 'array',
            items: { type: 'string', enum: ['count', 'sum_budget', 'sum_advance', 'by_lead', 'by_month'] },
            description: 'Which figures to return.',
          },
        },
        required: ['metrics'],
        additionalProperties: false,
      },
    },
    {
      name: 'get_work',
      description: 'Full details of one work by its id, e.g. "WRK-0042".',
      input_schema: {
        type: 'object',
        properties: { workId: { type: 'string', description: 'Work id such as WRK-0042.' } },
        required: ['workId'],
        additionalProperties: false,
      },
    },
    {
      name: 'list_categories',
      description:
        'The keyword lists this business uses for categories such as "construction". Works have no category field; a category is matched by these keywords. Call this when the user asks what a category covers.',
      input_schema: { type: 'object', properties: {}, additionalProperties: false },
    },
    {
      name: 'list_memory',
      description: 'All saved memory items for this business, including ones too old to fit in the prompt.',
      input_schema: { type: 'object', properties: {}, additionalProperties: false },
    },
  ];
  if (roleAtLeast(ctx.role, 'manager')) {
    tools.push({
      name: 'propose_memory',
      description:
        'Suggest saving a lasting fact or preference for this business. The user sees "Save to memory?" and nothing is stored unless they confirm. ' +
        'Use when the user states a durable preference or fact, or corrects you. Never propose passwords, API keys, phone numbers, or one-off figures.',
      input_schema: {
        type: 'object',
        properties: {
          text: { type: 'string', description: 'One short sentence, written so it makes sense on its own later.' },
          category: { type: 'string', enum: ['fact', 'preference', 'terminology', 'people', 'category_keywords'] },
        },
        required: ['text', 'category'],
        additionalProperties: false,
      },
    });
  }
  return tools;
}

export interface WorkRef {
  id: string;
  name: string;
}

export interface MemoryProposal {
  id: string;
  text: string;
  category: string;
}

export interface ToolRuntime {
  ctx: BusinessContext;
  db: DocDb;
  /** work_id (WRK-0042) -> document id, for every work a tool returned this turn. */
  refs: Map<string, WorkRef>;
  proposals: MemoryProposal[];
  onProposal?: (p: MemoryProposal) => void;
  worksCache?: Work[];
  memoryCache?: MemoryItem[];
}

export function createRuntime(db: DocDb, ctx: BusinessContext, onProposal?: (p: MemoryProposal) => void): ToolRuntime {
  return { ctx, db, refs: new Map(), proposals: [], onProposal };
}

async function loadWorks(rt: ToolRuntime): Promise<Work[]> {
  if (!rt.worksCache) {
    const docs = await rt.db.list(paths.works(rt.ctx.businessId));
    rt.worksCache = docs.map((d) => ({ ...(d as unknown as Work), id: d.id }));
  }
  return rt.worksCache;
}

async function loadMemory(rt: ToolRuntime): Promise<MemoryItem[]> {
  if (!rt.memoryCache) rt.memoryCache = await listMemory(rt.db, rt.ctx);
  return rt.memoryCache;
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : undefined;
}

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

async function readFilters(input: Record<string, unknown>, rt: ToolRuntime) {
  const filters: WorkFilters = {
    text: str(input.text),
    lead: str(input.lead),
    developer: str(input.developer),
    status: str(input.status),
    section: str(input.section),
    payout_person: str(input.payout_person),
    min_budget: num(input.min_budget),
    max_budget: num(input.max_budget),
  };
  const notes: Record<string, unknown> = {};
  if (Array.isArray(input.category_keywords)) {
    filters.category_keywords = input.category_keywords.filter((k): k is string => typeof k === 'string').slice(0, 40);
  }
  const category = str(input.category);
  if (category) {
    const resolved = resolveCategory(categoryMap(await loadMemory(rt)), category);
    if (!resolved) {
      return { error: `No keyword list for category "${category}" in this business. Call list_categories to see what exists, or pass category_keywords.` };
    }
    filters.category_keywords = [...new Set([...(filters.category_keywords || []), ...resolved.keywords])];
    notes.category_matched_by_keywords = { category: resolved.label, keywords: resolved.keywords };
  }
  return { filters, notes };
}

function remember(rt: ToolRuntime, rows: WorkRow[]) {
  rows.forEach((r) => rt.refs.set(r.work_id, { id: r.id, name: r.name }));
}

export interface ToolOutcome {
  content: string;
  isError?: boolean;
}

export async function executeTool(name: string, rawInput: unknown, rt: ToolRuntime): Promise<ToolOutcome> {
  const input = (rawInput && typeof rawInput === 'object' ? rawInput : {}) as Record<string, unknown>;
  const view: ViewOptions = { includeSensitive: rt.ctx.role === 'owner' };
  try {
    switch (name) {
      case 'search_works': {
        const parsed = await readFilters(input, rt);
        if ('error' in parsed) return { content: JSON.stringify({ error: parsed.error }), isError: true };
        const result = searchWorks(await loadWorks(rt), parsed.filters, view);
        remember(rt, result.rows);
        return { content: JSON.stringify({ ...result, ...parsed.notes }) };
      }
      case 'aggregate_works': {
        const parsed = await readFilters(input, rt);
        if ('error' in parsed) return { content: JSON.stringify({ error: parsed.error }), isError: true };
        const allowed: Metric[] = ['count', 'sum_budget', 'sum_advance', 'by_lead', 'by_month'];
        const metrics = (Array.isArray(input.metrics) ? input.metrics : []).filter((m): m is Metric =>
          allowed.includes(m as Metric)
        );
        const result = aggregateWorks(await loadWorks(rt), parsed.filters, metrics, view);
        return { content: JSON.stringify({ ...result, ...parsed.notes }) };
      }
      case 'get_work': {
        const workId = str(input.workId);
        if (!workId) return { content: JSON.stringify({ error: 'workId is required.' }), isError: true };
        const result = getWork(await loadWorks(rt), workId, view);
        if (result.found) {
          rt.refs.set(String(result.work.work_id), { id: String(result.work.id), name: String(result.work.name) });
        }
        return { content: JSON.stringify(result) };
      }
      case 'list_categories': {
        return { content: JSON.stringify({ categories: categoryMap(await loadMemory(rt)) }) };
      }
      case 'list_memory': {
        const items = await loadMemory(rt);
        return {
          content: JSON.stringify({
            items: items.slice(0, 100).map((i) => ({ text: i.text, category: i.category, pinned: i.pinned, source: i.source })),
            total: items.length,
          }),
        };
      }
      case 'propose_memory': {
        if (!roleAtLeast(rt.ctx.role, 'manager')) {
          return { content: JSON.stringify({ error: 'This user cannot save memory.' }), isError: true };
        }
        const text = String(input.text || '').trim();
        const rejection = memoryRejection(text);
        if (rejection) return { content: JSON.stringify({ error: rejection }), isError: true };
        const proposal: MemoryProposal = {
          id: `p${rt.proposals.length + 1}-${Date.now().toString(36)}`,
          text,
          category: normalizeCategory(input.category),
        };
        rt.proposals.push(proposal);
        rt.onProposal?.(proposal);
        return {
          content: JSON.stringify({
            status: 'shown_to_user',
            note: 'The user now sees "Save to memory?". It is NOT saved yet. Do not say it was saved.',
          }),
        };
      }
      default:
        return { content: JSON.stringify({ error: `Unknown tool ${name}.` }), isError: true };
    }
  } catch {
    // Never pass internal error text (paths, stack traces) to the model.
    return { content: JSON.stringify({ error: 'The lookup failed. Tell the user the data could not be read right now.' }), isError: true };
  }
}
