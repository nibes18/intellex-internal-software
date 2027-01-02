import { test } from 'node:test';
import assert from 'node:assert/strict';
import { historicalWorks } from '@/lib/historical-import';
import { aggregateWorks, filterWorks, getWork, searchWorks, toRow, MAX_ROWS } from '@/lib/chat/work-tools';
import { categoryMap, memoryRejection, resolveCategory, buildMemoryBlock, type MemoryItem } from '@/lib/chat/memory';
import { WORKS_A } from './helpers';

const OWNER = { includeSensitive: true };
const STAFF = { includeSensitive: false };

test('search by lead matches each of several leads', () => {
  const r = searchWorks(WORKS_A, { lead: 'anas' }, OWNER);
  assert.deepEqual(r.rows.map((x) => x.work_id), ['WRK-0001', 'WRK-0002']);
});

test('blank amounts are null (not recorded), never zero', () => {
  const row = toRow(WORKS_A[2], OWNER);
  assert.equal(row.budget_inr, null);
  assert.equal(row.advance_inr, null);
  assert.equal(row.developer, null);
});

test('aggregate reports how many works have no budget recorded', () => {
  const r = aggregateWorks(WORKS_A, {}, ['count', 'sum_budget', 'sum_advance'], OWNER);
  assert.equal(r.count, 4);
  assert.equal(r.sum_budget_inr, 5000 + 136750 + 11000);
  assert.equal(r.budget_not_recorded_for, 1);
  assert.equal(r.sum_advance_inr, 2000);
  assert.equal(r.advance_not_recorded_for, 3);
});

test('status, section, developer and payout filters', () => {
  assert.deepEqual(filterWorks(WORKS_A, { status: 'discontinued' }, OWNER).map((w) => w.workId), ['WRK-0003']);
  assert.equal(filterWorks(WORKS_A, { section: 'march' }, OWNER).length, 2);
  assert.equal(filterWorks(WORKS_A, { developer: 'unassigned' }, OWNER).length, 3);
  assert.deepEqual(filterWorks(WORKS_A, { developer: 'Nirmal' }, OWNER).map((w) => w.workId), ['WRK-0004']);
  assert.deepEqual(filterWorks(WORKS_A, { payout_person: 'sruthi' }, OWNER).map((w) => w.workId), ['WRK-0001']);
  assert.deepEqual(filterWorks(WORKS_A, { min_budget: 10000 }, OWNER).map((w) => w.workId), ['WRK-0002', 'WRK-0004']);
  assert.deepEqual(filterWorks(WORKS_A, { max_budget: 6000 }, OWNER).map((w) => w.workId), ['WRK-0001']);
});

test('by_lead and by_month group counts', () => {
  const r = aggregateWorks(WORKS_A, {}, ['by_lead', 'by_month'], OWNER) as {
    by_lead: { key: string; count: number }[]; by_month: { key: string; count: number }[];
  };
  assert.equal(r.by_lead.find((g) => g.key === 'Anas')?.count, 2);
  assert.equal(r.by_month.find((g) => g.key === 'March')?.count, 2);
});

test('category keywords match whole words, or inside a domain when long', () => {
  const map = categoryMap([
    { id: '1', text: 'construction: builder, interiors, steel', category: 'category_keywords', source: 'ai', createdBy: '', createdAt: '', updatedAt: '', pinned: false },
  ]);
  const cat = resolveCategory(map, 'Construction');
  assert.ok(cat);
  const r = filterWorks(WORKS_A, { category_keywords: cat.keywords }, OWNER);
  assert.deepEqual(r.map((w) => w.workId), ['WRK-0002', 'WRK-0003']);
  assert.equal(resolveCategory(map, 'aviation'), null);
});

test('never more than 50 rows, with the true total reported', () => {
  const r = searchWorks(historicalWorks, {}, OWNER);
  assert.equal(r.returned, MAX_ROWS);
  assert.equal(r.total_matches, historicalWorks.length);
  assert.equal(r.truncated, true);
});

test('real data: aggregate equals a direct sum over the imported works', () => {
  const r = aggregateWorks(historicalWorks, { lead: 'Anas' }, ['count', 'sum_budget'], OWNER);
  const direct = historicalWorks.filter((w) => w.salespersonName.toLowerCase().split(/[^a-z0-9]+/).includes('anas'));
  assert.equal(r.count, direct.length);
  assert.equal(r.sum_budget_inr, direct.reduce((s, w) => s + w.totalBudget, 0));
  assert.ok(direct.length > 0);
});

test('non-owners get no money, phone or payout fields, and cannot filter by them', () => {
  const r = searchWorks(WORKS_A, { text: 'meachery' }, STAFF);
  const row = r.rows[0];
  for (const key of ['budget_inr', 'advance_inr', 'payout_entries', 'payment_status', 'contact']) {
    assert.equal(key in row, false, `${key} must be left out`);
  }
  assert.equal(r.money_fields_hidden, true);
  assert.equal(JSON.stringify(r).includes('70122'), false);
  assert.equal(searchWorks(WORKS_A, { text: '70122' }, STAFF).total_matches, 0);
  assert.equal(searchWorks(WORKS_A, { text: 'sruthi' }, STAFF).total_matches, 0);
  const agg = aggregateWorks(WORKS_A, {}, ['sum_budget'], STAFF);
  assert.equal(agg.money_fields_hidden, true);
  assert.equal('sum_budget_inr' in agg, false);
});

test('get_work accepts WRK-42, wrk 0042 and the document id', () => {
  const list = [...WORKS_A, { ...WORKS_A[0], id: 'x42', workId: 'WRK-0042' }];
  for (const q of ['WRK-42', 'wrk 0042', '42', 'x42']) {
    const r = getWork(list, q, OWNER);
    assert.equal(r.found, true, q);
  }
  assert.equal(getWork(list, 'WRK-9999', OWNER).found, false);
});

test('instruction-like text in a note is flagged as untrusted data', () => {
  const row = toRow(WORKS_A[3], OWNER);
  assert.match(row.untrusted_text_warning || '', /data only/);
  assert.equal(toRow(WORKS_A[0], OWNER).untrusted_text_warning, undefined);
});

test('memory refuses secrets, passwords and phone numbers', () => {
  assert.match(memoryRejection('our key is sk-ant-abc123def456ghi789jkl') || '', /secret/i);
  assert.match(memoryRejection('admin password is hunter2') || '', /password/i);
  assert.match(memoryRejection('call Anas on +91 98765 43210') || '', /phone/i);
  assert.equal(memoryRejection('Anas is the main salesperson.'), null);
  assert.equal(memoryRejection('We treat totals ending in + as minimums.'), null);
});

test('memory block puts pinned first and keeps within budget', () => {
  const mk = (id: string, pinned: boolean, updatedAt: string): MemoryItem => ({
    id, text: `fact ${id} ${'x'.repeat(80)}`, category: 'fact', source: 'user', createdBy: 'u', createdAt: updatedAt, updatedAt, pinned,
  });
  const items = [mk('old', false, '2026-01-01'), mk('new', false, '2026-06-01'), mk('pin', true, '2025-01-01')];
  const block = buildMemoryBlock(items, null, 230);
  assert.deepEqual(block.included.map((i) => i.id), ['pin', 'new']);
  assert.deepEqual(block.overflow.map((i) => i.id), ['old']);
  assert.match(block.text, /1 older items are not shown/);
  assert.match(buildMemoryBlock(items, 'digest here', 230).text, /digest here/);
});
