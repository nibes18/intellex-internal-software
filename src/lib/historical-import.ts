import type { Work, WorkStage } from '@/types';
import { HISTORICAL_SOURCE_LINES } from './historical-import-data';

// Bump this when the source data or mapping changes. Records carry it so the
// app can tell whether stored historical records are from the current import.
export const HISTORICAL_IMPORT_VERSION = 'v2';

// Source fields look like "Key: value" and are separated by " | ".
function parseSourceFields(parts: string[]): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const part of parts) {
    const idx = part.indexOf(':');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    fields[key] = value;
  }
  return fields;
}

// "18000+" -> 18000 ; "" -> 0 (0 means blank for historical records)
function parseAmount(value?: string): number {
  if (!value) return 0;
  const digits = value.replace(/[^0-9.]/g, '');
  const n = Number(digits);
  return Number.isFinite(n) ? n : 0;
}

// Source websites may use markdown link syntax: [text](url). Keep the visible text.
function parseWebsiteText(value?: string): string {
  if (!value) return '';
  const md = value.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
  return (md ? md[1] : value).trim();
}

const DOMAIN_PATTERN = /^(https?:\/\/)?(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i;

// True when the stored website text is a real domain or URL (not a note such as "discontinued").
export function isValidWebsite(value?: string): boolean {
  if (!value) return false;
  return DOMAIN_PATTERN.test(value.trim());
}

// Link target for a valid website. Adds https:// for the link only, never to the stored value.
export function websiteHref(value?: string): string {
  if (!value || !isValidWebsite(value)) return '';
  const v = value.trim();
  return /^https?:\/\//i.test(v) ? v : `https://${v}`;
}

// Lead / Salesperson can hold several names separated by commas: "Libin, Anas".
export function splitLeadNames(lead?: string): string[] {
  if (!lead) return [];
  return lead
    .split(',')
    .map((n) => n.trim())
    .filter(Boolean);
}

// Balance = Total Budget − Advance. Only when both numbers exist; otherwise null (show "Unknown").
export function getHistoricalBalance(work: Work): number | null {
  if (!work.totalBudget || !work.advanceReceived) return null;
  return Math.max(0, work.totalBudget - work.advanceReceived);
}

export function parseHistoricalLine(line: string): Work | null {
  const parts = line.split(' | ').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return null;

  const idMatch = parts[0].match(/^WRK-(\d{4})$/);
  if (!idMatch) return null;

  const num = Number(idMatch[1]);
  const workId = `WRK-${idMatch[1]}`;
  const f = parseSourceFields(parts.slice(1));

  const name = f['Work'] || '';
  const sourceStatus = (f['Status'] || '').toLowerCase();

  let currentStage: WorkStage = 'HISTORICAL';
  let statusLabel = 'Historical / Not Set';
  if (sourceStatus === 'discontinued') {
    currentStage = 'DISCONTINUED';
    statusLabel = 'Discontinued';
  } else if (sourceStatus === 'on hold') {
    currentStage = 'ON_HOLD';
    statusLabel = 'On Hold';
  }

  const totalBudget = parseAmount(f['Total Budget']);
  const advance = parseAmount(f['Advance']);
  const developerCost = parseAmount(f['Developer Cost']);
  const unlabeledAmount = parseAmount(f['Unlabeled Amount (column G)']);

  return {
    id: `hist-${num}`,
    workId,
    clientId: `cli-hist-${num}`,
    clientName: name,
    clientPhone: f['Contact'] || '',
    clientEmail: '',
    companyName: name,
    projectName: name,
    startDate: '',
    expectedCompletionDate: '',
    actualCompletionDate: '',
    currentStage,
    statusLabel,
    progress: 0,
    projectPackage: 'Historical Work',
    totalBudget,
    advanceReceived: advance,
    secondPayment: 0,
    finalPayment: 0,
    // Historical balances are shown from Total − Advance (see getHistoricalBalance), never as current pending.
    remainingPayment: 0,
    salespersonId: '',
    salespersonName: f['Lead'] || '',
    developerId: '',
    developerName: 'Unassigned',
    developerPayment: 0,
    designerId: '',
    designerName: '',
    designerPayment: 0,
    sameAsDeveloper: false,
    domainCost: 0,
    hostingCost: 0,
    otherExpenses: 0,
    estimatedProfit: 0,
    actualProfit: 0,
    leadSource: 'Historical Record',
    quotedPrice: 0,
    finalPrice: 0,
    discount: 0,
    salesDate: '',
    notes: '',
    historicalNotes: f['Note'] || '',
    website: parseWebsiteText(f['Website']),
    paymentInfo: '',
    isHistorical: true,
    source: 'Historical Import',
    createdAt: '',
    updatedAt: '',
    createdBy: 'Historical Import',
    // Historical-only fields (raw source text or amounts)
    importVersion: HISTORICAL_IMPORT_VERSION,
    developerCost,
    unlabeledAmount,
    paymentStatusText: f['Payment Status'] || '',
    historicalPayoutEntries: f['Payout Entries'] || '',
    sheetDate: f['Sheet Date'] || '',
    sheetSection: f['Sheet Section'] || '',
  };
}

export const historicalWorks: Work[] = HISTORICAL_SOURCE_LINES.split('\n')
  .map((l) => l.trim())
  .filter(Boolean)
  .map(parseHistoricalLine)
  .filter((w): w is Work => w !== null);
