import type { DocDb } from './db';
import { HttpError, paths, type BusinessContext } from './tenancy';

// ---------------------------------------------------------------------------
// AI cost control: per-request usage log, monthly budget, and rate limits.
// Only token counts and cost are stored. Message text is never written here
// or to server logs.
// ---------------------------------------------------------------------------

export interface TokenUsage {
  input: number;
  output: number;
  cacheWrite: number;
  cacheRead: number;
}

export const ZERO_USAGE: TokenUsage = { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 };

export function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    input: a.input + b.input,
    output: a.output + b.output,
    cacheWrite: a.cacheWrite + b.cacheWrite,
    cacheRead: a.cacheRead + b.cacheRead,
  };
}

// USD per million tokens: [input, output, cache read]. Cache writes cost 1.25x input.
// Override with ANTHROPIC_PRICE_INPUT / ANTHROPIC_PRICE_OUTPUT when prices change.
const PRICES: Array<[RegExp, [number, number, number]]> = [
  [/^claude-sonnet-5/, [2, 10, 0.1]],
  [/^claude-sonnet-4/, [3, 15, 0.3]],
  [/^claude-haiku-5/, [0.1, 0.5, 0.01]],
  [/^claude-haiku-4/, [1, 5, 0.1]],
  [/^claude-opus-5-[56]/, [4, 20, 0.2]],
  [/^claude-opus/, [5, 25, 0.5]],
  [/^claude-(fable|mythos)-5-2/, [8, 40, 0.2]],
  [/^claude-(fable|mythos)/, [10, 50, 1]],
];

export function costUsd(model: string, u: TokenUsage): number {
  const found = PRICES.find(([re]) => re.test(model));
  let [input, output, cacheRead] = found ? found[1] : [2, 10, 0.1];
  const envIn = Number(process.env.ANTHROPIC_PRICE_INPUT);
  const envOut = Number(process.env.ANTHROPIC_PRICE_OUTPUT);
  if (envIn > 0) {
    cacheRead = (cacheRead / input) * envIn;
    input = envIn;
  }
  if (envOut > 0) output = envOut;
  const cost =
    (u.input * input + u.output * output + u.cacheWrite * input * 1.25 + u.cacheRead * cacheRead) / 1_000_000;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

export function monthOf(date = new Date()): string {
  return date.toISOString().slice(0, 7);
}

function envNumber(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function budgetFor(ctx: BusinessContext): number {
  return ctx.business.monthlyAiBudget ?? envNumber('DEFAULT_MONTHLY_AI_BUDGET_USD', 10);
}

export async function monthlySpend(db: DocDb, ctx: BusinessContext): Promise<number> {
  const doc = await db.get(paths.usageMonth(ctx.businessId, monthOf()));
  return Number(doc?.costUsd) || 0;
}

export async function assertWithinBudget(db: DocDb, ctx: BusinessContext): Promise<void> {
  const budget = budgetFor(ctx);
  const spent = await monthlySpend(db, ctx);
  if (spent >= budget) {
    throw new HttpError(
      429,
      "This month's AI budget for this business is used up. The owner can raise it, or it resets on the 1st.",
      'budget_exceeded'
    );
  }
}

export async function recordUsage(
  db: DocDb,
  ctx: BusinessContext,
  rec: { model: string; usage: TokenUsage; kind: 'chat' | 'summary' | 'memory_digest'; chatId?: string; rounds?: number }
): Promise<number> {
  const cost = costUsd(rec.model, rec.usage);
  const now = new Date();
  await db.add(paths.usage(ctx.businessId), {
    uid: ctx.uid,
    model: rec.model,
    kind: rec.kind,
    chatId: rec.chatId || null,
    rounds: rec.rounds ?? 1,
    inputTokens: rec.usage.input,
    outputTokens: rec.usage.output,
    cacheWriteTokens: rec.usage.cacheWrite,
    cacheReadTokens: rec.usage.cacheRead,
    costUsd: cost,
    month: monthOf(now),
    createdAt: now.toISOString(),
  });
  await db.increment(
    paths.usageMonth(ctx.businessId, monthOf(now)),
    {
      requests: 1,
      inputTokens: rec.usage.input,
      outputTokens: rec.usage.output,
      cacheWriteTokens: rec.usage.cacheWrite,
      cacheReadTokens: rec.usage.cacheRead,
      costUsd: cost,
    },
    { month: monthOf(now), updatedAt: now.toISOString() }
  );
  return cost;
}

/** Fixed-window counter stored in Firestore so it holds across serverless instances. */
async function hit(db: DocDb, path: string, limit: number, windowMs: number): Promise<boolean> {
  const now = Date.now();
  return db.transact(path, (current) => {
    const start = Number(current?.windowStart) || 0;
    const count = Number(current?.count) || 0;
    if (now - start >= windowMs) return { data: { windowStart: now, count: 1 }, result: true };
    if (count >= limit) return { result: false };
    return { data: { windowStart: start, count: count + 1 }, result: true };
  });
}

export async function assertRateLimit(db: DocDb, ctx: BusinessContext): Promise<void> {
  const perUser = envNumber('CHAT_RATE_LIMIT_USER_PER_MIN', 10);
  const perBusiness = envNumber('CHAT_RATE_LIMIT_BUSINESS_PER_MIN', 40);
  const userOk = await hit(db, paths.rateLimit(ctx.businessId, `user_${ctx.uid}`), perUser, 60_000);
  if (!userOk) throw new HttpError(429, 'You are sending questions too quickly. Try again in a minute.', 'rate_limited');
  const businessOk = await hit(db, paths.rateLimit(ctx.businessId, 'business'), perBusiness, 60_000);
  if (!businessOk) {
    throw new HttpError(429, 'Your team is sending a lot of questions right now. Try again in a minute.', 'rate_limited');
  }
}
