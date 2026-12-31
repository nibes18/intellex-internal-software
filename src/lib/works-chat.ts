import type { Work } from '@/types';
import { formatCurrency } from './utils';

// Rule-based answers over the works data. Runs entirely in the browser: no AI service,
// no API key, and no work data leaves the app.

export interface ChatAnswer {
  text: string;
  works: Work[];
  extraTitle?: string;
  extraWorks?: Work[];
}

interface Category {
  label: string;
  triggers: string[]; // words in the question that select this category
  keywords: string[]; // words searched in work name, website and notes
}

// Works have no category field, so categories are matched by keywords.
const CATEGORIES: Category[] = [
  {
    label: 'construction',
    triggers: ['construction', 'constructions', 'builders', 'builder', 'building'],
    keywords: [
      'construction', 'builder', 'contractor', 'contracting', 'civil', 'architect',
      'landscaping', 'steel', 'engineering', 'mep', 'floors', 'flooring', 'interior',
      'interiors',
    ],
  },
  {
    label: 'food',
    triggers: ['food', 'restaurant', 'restaurants', 'cafe', 'cafeteria'],
    keywords: ['food', 'restaurant', 'restaurent', 'cafe', 'cafeteria', 'chocolate', 'eat', 'kitchen', 'bites'],
  },
  {
    label: 'education',
    triggers: ['education', 'school', 'schools', 'academy', 'training'],
    keywords: ['school', 'academy', 'education', 'educational', 'institute', 'consultant', 'training', 'robokidz'],
  },
  {
    label: 'travel',
    triggers: ['travel', 'travels', 'holidays', 'tourism'],
    keywords: ['travel', 'travels', 'holidays', 'tour'],
  },
  {
    label: 'medical',
    triggers: ['medical', 'dental', 'health', 'hospital', 'clinic'],
    keywords: ['medical', 'dental', 'clinic', 'health', 'hospital', 'pharma', 'smiles', 'medmello'],
  },
];

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

const STOP_WORDS = new Set([
  'a', 'all', 'an', 'and', 'any', 'are', 'by', 'can', 'count', 'did', 'do', 'does', 'done', 'for', 'from',
  'give', 'got', 'has', 'have', 'how', 'in', 'is', 'it', 'led', 'list', 'many', 'me', 'of', 'on', 'or',
  'show', 'tell', 'that', 'the', 'their', 'there', 'to', 'total', 'was', 'were', 'what', 'which', 'who',
  'with', 'work', 'works', 'project', 'projects', 'related', 'relating', 'about', 'regarding', 'sum',
  'amount', 'budget', 'advance', 'worth', 'value', 'revenue', 'number', 'much', 'find', 'get', 'see', 'his',
  'her', 'under', 'handled', 'sold', 'person', 'company', 'companies', 'client', 'clients', 'status', 'type',
  'cost', 'money', 'paid', 'received', 'collected', 'week', 'this', 'last', 'where', 'whose', 'please',
]);

function words(text: string): string[] {
  return text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

function digits(text: string): string {
  return text.replace(/\D/g, '');
}

function individualLeads(work: Work): string[] {
  return (work.salespersonName || '')
    .split(',')
    .map((n) => n.trim())
    .filter(Boolean);
}

// Names that appear in payout entries, e.g. "June: sruthi 9500 ; July: shankar 800".
function payoutNames(entries?: string): string[] {
  if (!entries) return [];
  const names: string[] = [];
  entries.split(';').forEach((part) => {
    const cleaned = part.replace(/^\s*[A-Za-z]+:\s*/, '').trim();
    const m = cleaned.match(/^([A-Za-z][A-Za-z .]*?)\s+\d/);
    if (m) names.push(m[1].trim().toLowerCase());
  });
  return names;
}

function haystack(work: Work): string {
  return [
    work.workId, work.projectName, work.clientName, work.website, work.salespersonName,
    work.developerName, work.historicalNotes, work.notes, work.historicalPayoutEntries,
    work.clientPhone, work.statusLabel, work.paymentStatusText,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

function sum(list: Work[], key: 'totalBudget' | 'advanceReceived'): number {
  return list.reduce((s, w) => s + (w[key] || 0), 0);
}

function describeWork(work: Work): string {
  const lines = [
    `${work.workId} — ${work.projectName || work.clientName}`,
    `Status: ${work.statusLabel || work.currentStage}`,
    `Lead: ${work.salespersonName || 'not given'}   Developer: ${work.developerName || 'Unassigned'}`,
    `Contact: ${work.clientPhone || 'not given'}`,
    `Website: ${work.website || 'not given'}`,
    `Total budget: ${work.totalBudget > 0 ? formatCurrency(work.totalBudget) : 'not given'}   Advance: ${
      work.advanceReceived > 0 ? formatCurrency(work.advanceReceived) : 'not given'
    }`,
  ];
  if (work.paymentStatusText) lines.push(`Payment status: ${work.paymentStatusText}`);
  if (work.developerCost) lines.push(`Developer cost: ${formatCurrency(work.developerCost)}`);
  if (work.sheetDate || work.sheetSection) {
    lines.push(`Sheet: ${[work.sheetDate, work.sheetSection].filter(Boolean).join(' · ')}`);
  }
  if (work.historicalNotes) lines.push(`Note: ${work.historicalNotes}`);
  if (work.historicalPayoutEntries) lines.push(`Payout entries: ${work.historicalPayoutEntries}`);
  return lines.join('\n');
}

export const CHAT_HELP =
  'Try: "works led by Anas", "total construction works", "how many works in March", ' +
  '"discontinued works", "WRK-0001", or a phone number or website.';

export function answerQuestion(question: string, works: Work[]): ChatAnswer {
  const q = question.trim();
  if (!q) return { text: CHAT_HELP, works: [] };
  const lower = q.toLowerCase();

  // 1. A single work by ID
  const idMatch = lower.match(/wrk[-\s]?(\d{1,4})/);
  if (idMatch) {
    const id = `WRK-${idMatch[1].padStart(4, '0')}`;
    const work = works.find((w) => w.workId === id);
    return work
      ? { text: describeWork(work), works: [work] }
      : { text: `I couldn't find ${id}.`, works: [] };
  }

  const qWords = words(lower);
  let remaining = new Set(qWords.filter((w) => !STOP_WORDS.has(w)));
  let base = [...works];
  const described: string[] = [];

  // 2. Phone number (7+ digits)
  const qDigits = digits(lower);
  if (qDigits.length >= 7) {
    base = base.filter((w) => digits(w.clientPhone || '').includes(qDigits));
    described.push(`with contact number ${q.match(/[\d+][\d\s\-()+]{5,}\d/)?.[0] || qDigits}`);
    remaining = new Set();
  }

  // 3. Status
  if (/discontinued/.test(lower)) {
    base = base.filter((w) => w.currentStage === 'DISCONTINUED');
    described.push('with status Discontinued');
    remaining.delete('discontinued');
  } else if (/\bon hold\b|\bhold\b/.test(lower)) {
    base = base.filter((w) => w.currentStage === 'ON_HOLD');
    described.push('with status On Hold');
    remaining.delete('hold');
    remaining.delete('on');
  }

  // 4. Month / sheet section
  const month = MONTHS.find((m) => qWords.includes(m));
  if (month) {
    base = base.filter((w) => (w.sheetSection || '').toLowerCase().startsWith(month));
    described.push(`listed under ${month[0].toUpperCase()}${month.slice(1)}`);
    remaining.delete(month);
  }

  // 5. Category
  const category = CATEGORIES.find((c) => c.triggers.some((t) => qWords.includes(t)));
  if (category) {
    base = base.filter((w) => {
      const h = [w.projectName, w.clientName, w.website, w.historicalNotes, w.notes].join(' ').toLowerCase();
      const hWords = words(h);
      // Short keywords must be whole words; longer ones may sit inside a domain name.
      return category.keywords.some((k) => hWords.includes(k) || (k.length >= 6 && h.includes(k)));
    });
    described.push(`related to ${category.label}`);
    category.triggers.forEach((t) => remaining.delete(t));
  }

  // 6. Person (lead names, plus names in payout entries)
  const leadWordSet = new Set<string>();
  works.forEach((w) => {
    individualLeads(w).forEach((n) => words(n).forEach((x) => x.length >= 3 && leadWordSet.add(x)));
    payoutNames(w.historicalPayoutEntries).forEach((n) => words(n).forEach((x) => x.length >= 3 && leadWordSet.add(x)));
  });
  // Full multi-word lead names first, e.g. "sneha alex"
  const fullNames = new Set<string>();
  works.forEach((w) =>
    individualLeads(w).forEach((n) => {
      const nl = n.toLowerCase();
      if (nl.includes(' ')) fullNames.add(nl);
    })
  );
  const personPhrases: string[] = [];
  let scan = ` ${qWords.join(' ')} `;
  Array.from(fullNames)
    .sort((a, b) => b.length - a.length)
    .forEach((name) => {
      const padded = ` ${words(name).join(' ')} `;
      if (scan.includes(padded)) {
        personPhrases.push(words(name).join(' '));
        scan = scan.replace(padded, ' ');
        words(name).forEach((x) => remaining.delete(x));
      }
    });
  const personWords = scan
    .split(' ')
    .filter((x) => x && leadWordSet.has(x) && !STOP_WORDS.has(x));
  personWords.forEach((x) => remaining.delete(x));
  const persons = [...personPhrases, ...personWords];

  let main = base;
  let extra: Work[] = [];
  if (persons.length > 0) {
    const leadMatch = (w: Work) =>
      individualLeads(w).some((lead) => {
        const lw = words(lead);
        const ll = lw.join(' ');
        return persons.some((p) => (p.includes(' ') ? ll === p : lw.includes(p)));
      });
    const payoutMatch = (w: Work) =>
      payoutNames(w.historicalPayoutEntries).some((n) => {
        const nw = words(n);
        return persons.some((p) => nw.join(' ') === p || nw.includes(p));
      });
    main = base.filter(leadMatch);
    extra = base.filter((w) => !leadMatch(w) && payoutMatch(w));
    described.push(`led by ${persons.map((p) => p.replace(/\b\w/g, (c) => c.toUpperCase())).join(' / ')}`);
  }

  // 7. Leftover words become a search term (work name, website, notes, ...)
  const terms = Array.from(remaining).filter((t) => t.length >= 2);
  if (terms.length > 0) {
    const termFilter = (w: Work) => {
      const h = haystack(w);
      return terms.every((t) => h.includes(t));
    };
    main = main.filter(termFilter);
    extra = extra.filter(termFilter);
    described.push(`matching "${terms.join(' ')}"`);
  }

  const nothingSpecific = described.length === 0;
  const sorted = [...main].sort((a, b) => a.workId.localeCompare(b.workId));
  const n = sorted.length;
  const noBudget = sorted.filter((w) => !w.totalBudget).length;

  const parts: string[] = [];
  parts.push(
    `${n} work${n === 1 ? '' : 's'}${nothingSpecific ? ' in total' : ` ${described.join(', ')}`}.`
  );
  if (n > 0) {
    parts.push(
      `Total budget ${formatCurrency(sum(sorted, 'totalBudget'))} · Advance received ${formatCurrency(
        sum(sorted, 'advanceReceived')
      )}${noBudget > 0 ? ` (${noBudget} without a budget recorded)` : ''}.`
    );
  }
  if (category) {
    parts.push(
      `Works have no category field, so "${category.label}" is matched by keywords in the work name, website and notes: ${category.keywords.join(', ')}. Check the list for any that don't belong.`
    );
  }
  if (persons.length > 0 && n === 0 && extra.length === 0) {
    parts.push(
      'No lead or payout entry matches that name. Developers are "Unassigned" for historical works, so I search Lead names and payout entries.'
    );
  }
  if (n === 0 && extra.length === 0) parts.push(CHAT_HELP);
  if (n > 25) parts.push(`Showing the first 25 of ${n}.`);

  const result: ChatAnswer = { text: parts.join('\n'), works: sorted.slice(0, 25) };
  if (extra.length > 0) {
    result.extraTitle = `${extra.length} more work${extra.length === 1 ? '' : 's'} where ${persons.join(' / ')} appears in payout entries (not counted in the totals above)`;
    result.extraWorks = extra.sort((a, b) => a.workId.localeCompare(b.workId)).slice(0, 25);
  }
  return result;
}
