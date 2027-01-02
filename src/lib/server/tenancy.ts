import type { Doc, DocDb } from './db';

// ---------------------------------------------------------------------------
// Tenancy: who may touch which business.
//
// Every server route calls authorize() with the uid taken from a VERIFIED
// Firebase ID token and the business id the client asked for. The business id
// is never trusted on its own: authorize() looks up the membership document and
// throws unless it exists. All data access then goes through the BusinessContext
// it returns, so there is no code path that reads a business without a
// membership check first.
// ---------------------------------------------------------------------------

export type Role = 'owner' | 'manager' | 'viewer';
const ROLE_RANK: Record<Role, number> = { viewer: 1, manager: 2, owner: 3 };

export function isRole(value: unknown): value is Role {
  return value === 'owner' || value === 'manager' || value === 'viewer';
}

export function roleAtLeast(role: Role, min: Role): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[min];
}

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

export interface Business {
  id: string;
  name: string;
  plan: string;
  monthlyAiBudget: number | null; // USD per calendar month; null = server default
  historicalImport: boolean;
  createdAt: string;
}

export interface BusinessContext {
  uid: string;
  email: string;
  businessId: string;
  role: Role;
  business: Business;
}

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** Ids become part of a document path, so they must never contain "/" or "..". */
export function assertSafeId(value: unknown, label: string): string {
  if (typeof value !== 'string' || !ID_PATTERN.test(value)) {
    throw new HttpError(400, `Invalid ${label}.`);
  }
  return value;
}

export const paths = {
  user: (uid: string) => `users/${uid}`,
  business: (b: string) => `businesses/${b}`,
  member: (b: string, uid: string) => `businesses/${b}/members/${uid}`,
  members: (b: string) => `businesses/${b}/members`,
  invites: (b: string) => `businesses/${b}/invites`,
  invite: (b: string, key: string) => `businesses/${b}/invites/${key}`,
  inviteIndex: (key: string) => `inviteIndex/${key}`,
  works: (b: string) => `businesses/${b}/works`,
  work: (b: string, id: string) => `businesses/${b}/works/${id}`,
  memoryDigest: (b: string) => `businesses/${b}/private/memoryDigest`,
  memory: (b: string) => `businesses/${b}/memory`,
  memoryItem: (b: string, id: string) => `businesses/${b}/memory/${id}`,
  chats: (b: string) => `businesses/${b}/chats`,
  chat: (b: string, id: string) => `businesses/${b}/chats/${id}`,
  messages: (b: string, id: string) => `businesses/${b}/chats/${id}/messages`,
  usage: (b: string) => `businesses/${b}/usage`,
  usageMonth: (b: string, month: string) => `businesses/${b}/usageMonthly/${month}`,
  rateLimit: (b: string, key: string) => `businesses/${b}/rateLimits/${key}`,
};

export function toBusiness(id: string, data: Doc): Business {
  return {
    id,
    name: typeof data.name === 'string' && data.name ? data.name : id,
    plan: typeof data.plan === 'string' ? data.plan : 'standard',
    monthlyAiBudget: typeof data.monthlyAiBudget === 'number' ? data.monthlyAiBudget : null,
    historicalImport: data.historicalImport === true,
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : '',
  };
}

export async function authorize(
  db: DocDb,
  user: { uid: string; email?: string },
  businessId: unknown,
  minRole: Role = 'viewer'
): Promise<BusinessContext> {
  const id = assertSafeId(businessId, 'business');
  const member = await db.get(paths.member(id, user.uid));
  // Same answer whether the business does not exist or the caller is not in it,
  // so business ids cannot be probed.
  if (!member || !isRole(member.role)) throw new HttpError(403, 'You do not have access to this business.');
  if (!roleAtLeast(member.role, minRole)) {
    throw new HttpError(403, `This needs the ${minRole} role.`);
  }
  const businessDoc = await db.get(paths.business(id));
  if (!businessDoc) throw new HttpError(403, 'You do not have access to this business.');
  return {
    uid: user.uid,
    email: user.email || '',
    businessId: id,
    role: member.role,
    business: toBusiness(id, businessDoc),
  };
}
