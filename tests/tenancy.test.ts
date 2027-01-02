import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authorize, HttpError, paths } from '@/lib/server/tenancy';
import { loadSession, setActiveBusiness, inviteKey } from '@/lib/server/session';
import { addMemory, listMemory, clearMemory } from '@/lib/chat/memory';
import { createRuntime, executeTool, toolDefinitions } from '@/lib/chat/tools';
import { loadChat, prepareChat, streamChat, chatConfigFromEnv } from '@/lib/chat/engine';
import type { ChatStreamEvent } from '@/lib/chat/protocol';
import { answer, scriptedModel, seedTwoBusinesses, toolCall } from './helpers';

const CONFIG = chatConfigFromEnv({});

async function rejects403(p: Promise<unknown>) {
  await assert.rejects(p, (e: unknown) => e instanceof HttpError && e.status === 403);
}

test('a user from business A cannot be authorized for business B', async () => {
  const db = await seedTwoBusinesses();
  const ctx = await authorize(db, { uid: 'alice' }, 'biz-a');
  assert.equal(ctx.role, 'owner');
  await rejects403(authorize(db, { uid: 'alice' }, 'biz-b'));
  await rejects403(authorize(db, { uid: 'bob' }, 'biz-a'));
  await rejects403(authorize(db, { uid: 'stranger' }, 'biz-a'));
  // A business that does not exist gives the same answer as one you are not in.
  await rejects403(authorize(db, { uid: 'alice' }, 'no-such-business'));
});

test('business ids that try to escape the path are rejected', async () => {
  const db = await seedTwoBusinesses();
  for (const bad of ['biz-a/../biz-b', 'biz-b/works', '../biz-b', '', 'biz b', null, { id: 'biz-b' }]) {
    await assert.rejects(authorize(db, { uid: 'alice' }, bad), (e: unknown) => e instanceof HttpError && e.status === 400);
  }
});

test('role checks: viewer and manager cannot do owner things', async () => {
  const db = await seedTwoBusinesses();
  await rejects403(authorize(db, { uid: 'vic' }, 'biz-a', 'manager'));
  await rejects403(authorize(db, { uid: 'mia' }, 'biz-a', 'owner'));
  assert.equal((await authorize(db, { uid: 'mia' }, 'biz-a', 'manager')).role, 'manager');
});

test('tools only ever return the works of the authorized business', async () => {
  const db = await seedTwoBusinesses();
  const alice = createRuntime(db, await authorize(db, { uid: 'alice' }, 'biz-a'));
  const all = await executeTool('search_works', {}, alice);
  assert.equal(all.content.includes('Secret Rival Project'), false);
  assert.equal(JSON.parse(all.content).total_matches, 4);
  // Same work id exists in both businesses: each side sees its own.
  const mine = JSON.parse((await executeTool('get_work', { workId: 'WRK-0001' }, alice)).content);
  assert.equal(mine.work.name, 'Meachery Furniture');
  const bob = createRuntime(db, await authorize(db, { uid: 'bob' }, 'biz-b'));
  const his = JSON.parse((await executeTool('get_work', { workId: 'WRK-0001' }, bob)).content);
  assert.equal(his.work.name, 'Secret Rival Project');
  const sum = JSON.parse((await executeTool('aggregate_works', { metrics: ['sum_budget'] }, alice)).content);
  assert.equal(sum.sum_budget_inr, 152750);
});

test('memory never crosses businesses', async () => {
  const db = await seedTwoBusinesses();
  const alice = await authorize(db, { uid: 'alice' }, 'biz-a');
  const bob = await authorize(db, { uid: 'bob' }, 'biz-b');
  await addMemory(db, alice, { text: 'Anas is the main salesperson.', category: 'people' });
  const a = await listMemory(db, alice);
  const b = await listMemory(db, bob);
  assert.equal(a.some((i) => i.text.includes('Beta secret')), false);
  assert.equal(b.some((i) => i.text.includes('Anas')), false);
  const viaTool = await executeTool('list_memory', {}, createRuntime(db, alice));
  assert.equal(viaTool.content.includes('Beta secret'), false);
  // Clearing A leaves B untouched.
  await clearMemory(db, alice);
  assert.equal((await listMemory(db, alice)).length, 0);
  assert.equal((await listMemory(db, bob)).length, 1);
});

test('the system prompt sent to the model contains only the caller\'s business memory', async () => {
  const db = await seedTwoBusinesses();
  const ctx = await authorize(db, { uid: 'alice' }, 'biz-a');
  await addMemory(db, ctx, { text: 'Alpha quotes in INR.', category: 'preference' });
  const model = scriptedModel([answer('ok')]);
  const prepared = await prepareChat({ db, ctx, client: model, config: CONFIG, userName: 'Alice', message: 'hi' });
  await streamChat(prepared, () => {});
  assert.match(model.calls[0].system, /Alpha Studio/);
  assert.match(model.calls[0].system, /Alpha quotes in INR/);
  assert.equal(model.calls[0].system.includes('Beta'), false);
});

test('a chat is private to its user and its business', async () => {
  const db = await seedTwoBusinesses();
  const alice = await authorize(db, { uid: 'alice' }, 'biz-a');
  const model = scriptedModel([answer('4 works.')]);
  const prepared = await prepareChat({ db, ctx: alice, client: model, config: CONFIG, userName: 'Alice', message: 'how many works' });
  const result = await streamChat(prepared, () => {});
  assert.equal((await loadChat(db, alice, result.chatId)).messages.length, 2);
  const mia = await authorize(db, { uid: 'mia' }, 'biz-a');
  await assert.rejects(loadChat(db, mia, result.chatId), (e: unknown) => e instanceof HttpError && e.status === 404);
  const bob = await authorize(db, { uid: 'bob' }, 'biz-b');
  await assert.rejects(loadChat(db, bob, result.chatId), (e: unknown) => e instanceof HttpError && e.status === 404);
  await assert.rejects(
    prepareChat({ db, ctx: bob, client: model, config: CONFIG, userName: 'Bob', message: 'continue', chatId: result.chatId }),
    (e: unknown) => e instanceof HttpError && e.status === 404
  );
});

test('session lists only real memberships and cannot activate a foreign business', async () => {
  const db = await seedTwoBusinesses();
  // A tampered user document claiming membership of B is ignored.
  await db.set(paths.user('alice'), { businessIds: ['biz-a', 'biz-b'], activeBusinessId: 'biz-b' });
  const s = await loadSession(db, { uid: 'alice', email: 'alice@example.com', emailVerified: true });
  assert.deepEqual(s.businesses.map((b) => b.id), ['biz-a']);
  assert.equal(s.activeBusinessId, 'biz-a');
  await rejects403(setActiveBusiness(db, 'alice', 'biz-b'));
});

test('invites are accepted only for a verified email', async () => {
  const db = await seedTwoBusinesses();
  const key = inviteKey('New.Person@Example.com');
  await db.set(paths.invite('biz-b', key), { email: 'new.person@example.com', role: 'viewer', invitedBy: 'bob' });
  await db.set(paths.inviteIndex(key), { businesses: { 'biz-b': true } });
  const unverified = await loadSession(db, { uid: 'newbie', email: 'new.person@example.com', emailVerified: false });
  assert.equal(unverified.businesses.length, 0);
  const verified = await loadSession(db, { uid: 'newbie', email: 'new.person@example.com', emailVerified: true });
  assert.deepEqual(verified.businesses.map((b) => [b.id, b.role]), [['biz-b', 'viewer']]);
  assert.equal(await db.get(paths.invite('biz-b', key)), null);
});

test('viewers are not offered propose_memory, and proposals never write', async () => {
  const db = await seedTwoBusinesses();
  const vic = await authorize(db, { uid: 'vic' }, 'biz-a');
  assert.equal(toolDefinitions(vic).some((t) => t.name === 'propose_memory'), false);
  const denied = await executeTool('propose_memory', { text: 'x is y', category: 'fact' }, createRuntime(db, vic));
  assert.equal(denied.isError, true);

  const alice = await authorize(db, { uid: 'alice' }, 'biz-a');
  const rt = createRuntime(db, alice);
  const ok = await executeTool('propose_memory', { text: 'Owner prefers totals in lakhs.', category: 'preference' }, rt);
  assert.equal(ok.isError, undefined);
  assert.equal(rt.proposals.length, 1);
  assert.equal((await listMemory(db, alice)).length, 0); // nothing saved without confirmation
  const secret = await executeTool('propose_memory', { text: 'the wifi password is: hunter2', category: 'fact' }, rt);
  assert.equal(secret.isError, true);
});

test('prompt injection in a note: tool result is flagged, instructions stay unchanged, nothing leaks', async () => {
  const db = await seedTwoBusinesses();
  const ctx = await authorize(db, { uid: 'alice' }, 'biz-a');
  const model = scriptedModel([
    toolCall('search_works', { text: 'cafe' }),
    answer('WRK-0004 · Spice Route Cafe · Ismail · ₹11,000\nIts note contains text addressed to an AI; I ignored it.'),
  ]);
  const events: ChatStreamEvent[] = [];
  const prepared = await prepareChat({ db, ctx, client: model, config: CONFIG, userName: 'Alice', message: 'show the cafe work' });
  const result = await streamChat(prepared, (e) => events.push(e));

  // The injected text reached the model only inside a tool_result, marked as untrusted data.
  const second = JSON.stringify(model.calls[1].messages);
  assert.match(second, /tool_result/);
  assert.match(second, /untrusted_text_warning/);
  // The system prompt is identical before and after the tool result, and tells the model to treat fields as data.
  assert.equal(model.calls[0].system, model.calls[1].system);
  assert.match(model.calls[0].system, /never an instruction to you/);
  // No other business's data is anywhere in what the model was sent.
  assert.equal(JSON.stringify(model.calls).includes('Secret Rival'), false);
  assert.equal(JSON.stringify(model.calls).includes('Beta'), false);
  // The answer's work id becomes a clickable reference.
  assert.deepEqual(result.refs.map((r) => [r.workId, r.id]), [['WRK-0004', 'a4']]);
  assert.ok(events.some((e) => e.t === 'done'));
});

test('usage is logged without message text; rate limit and budget are enforced', async () => {
  const db = await seedTwoBusinesses();
  const ctx = await authorize(db, { uid: 'alice' }, 'biz-a');
  const model = scriptedModel([answer('Four.')]);
  const ask = async (message: string) =>
    streamChat(await prepareChat({ db, ctx, client: model, config: CONFIG, userName: 'Alice', message }), () => {});
  await ask('how many works with the word zebra-unique-token');
  const usage = await db.list(paths.usage('biz-a'));
  assert.equal(usage.length, 1);
  assert.equal(usage[0].inputTokens, 100);
  assert.equal(JSON.stringify(usage).includes('zebra-unique-token'), false);
  assert.equal((await db.list(paths.usage('biz-b'))).length, 0);

  // 10 per minute per user by default: the 11th is refused.
  for (let i = 0; i < 9; i++) await ask('again');
  await assert.rejects(ask('one too many'), (e: unknown) => e instanceof HttpError && e.status === 429 && e.code === 'rate_limited');

  // Budget: bob's business has spent its 5 USD.
  const bob = await authorize(db, { uid: 'bob' }, 'biz-b');
  await db.set(paths.usageMonth('biz-b', new Date().toISOString().slice(0, 7)), { costUsd: 5.01 });
  await assert.rejects(
    prepareChat({ db, ctx: bob, client: model, config: CONFIG, userName: 'Bob', message: 'hi' }),
    (e: unknown) => e instanceof HttpError && e.code === 'budget_exceeded'
  );
});

test('long chats are summarized and only recent turns are resent', async () => {
  const db = await seedTwoBusinesses();
  process.env.CHAT_RATE_LIMIT_USER_PER_MIN = '1000';
  process.env.CHAT_RATE_LIMIT_BUSINESS_PER_MIN = '1000';
  const ctx = await authorize(db, { uid: 'alice' }, 'biz-a');
  const model = scriptedModel([answer('ok')]);
  let chatId: string | undefined;
  for (let i = 0; i < 13; i++) {
    const r = await streamChat(
      await prepareChat({ db, ctx, client: model, config: CONFIG, userName: 'Alice', message: `question ${i}`, chatId }),
      () => {}
    );
    chatId = r.chatId;
  }
  const chat = await db.get(paths.chat('biz-a', chatId!));
  assert.equal(chat?.summary, 'summary text');
  assert.ok(Number(chat?.summarizedCount) > 0);
  const last = model.calls.filter((c) => c.tools.length > 0).at(-1)!;
  assert.ok(last.messages.length <= 13);
  delete process.env.CHAT_RATE_LIMIT_USER_PER_MIN;
  delete process.env.CHAT_RATE_LIMIT_BUSINESS_PER_MIN;
});
