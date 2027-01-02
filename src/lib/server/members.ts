import type { DocDb } from './db';
import { HttpError, isRole, paths, type BusinessContext, type Role } from './tenancy';
import { inviteKey, linkUserToBusiness } from './session';

export interface MemberDTO {
  uid: string;
  email: string;
  name: string;
  role: Role;
  addedAt: string;
}

export interface InviteDTO {
  email: string;
  role: Role;
  createdAt: string;
}

export async function listTeam(db: DocDb, ctx: BusinessContext): Promise<{ members: MemberDTO[]; invites: InviteDTO[] }> {
  const members = (await db.list(paths.members(ctx.businessId)))
    .filter((m) => isRole(m.role))
    .map((m) => ({
      uid: m.id,
      email: String(m.email || ''),
      name: String(m.name || ''),
      role: m.role as Role,
      addedAt: String(m.addedAt || ''),
    }));
  const invites = (await db.list(paths.invites(ctx.businessId)))
    .filter((i) => isRole(i.role))
    .map((i) => ({ email: String(i.email || ''), role: i.role as Role, createdAt: String(i.createdAt || '') }));
  return { members, invites };
}

function cleanEmail(value: unknown): string {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) throw new HttpError(400, 'Enter a valid email address.');
  return email;
}

/**
 * Adds a person by email. If they already have an account they become a member at once;
 * otherwise a pending invite is stored and accepted when they first sign in with that
 * (verified) email. `lookupUid` is the Firebase Auth lookup, injected so this stays testable.
 */
export async function inviteMember(
  db: DocDb,
  ctx: BusinessContext,
  input: { email: unknown; role: unknown },
  lookupUid: (email: string) => Promise<{ uid: string; name?: string } | null>
): Promise<{ status: 'added' | 'invited'; email: string }> {
  const email = cleanEmail(input.email);
  if (!isRole(input.role)) throw new HttpError(400, 'Choose a role.');
  const now = new Date().toISOString();
  const existing = await lookupUid(email);
  if (existing) {
    const current = await db.get(paths.member(ctx.businessId, existing.uid));
    if (current) throw new HttpError(400, 'That person is already a member.');
    await db.set(paths.member(ctx.businessId, existing.uid), {
      role: input.role, email, name: existing.name || '', addedAt: now, invitedBy: ctx.uid,
    });
    await linkUserToBusiness(db, existing.uid, ctx.businessId, true);
    return { status: 'added', email };
  }
  const key = inviteKey(email);
  await db.set(paths.invite(ctx.businessId, key), { email, role: input.role, invitedBy: ctx.uid, createdAt: now });
  const index = (await db.get(paths.inviteIndex(key))) || {};
  const businesses = { ...((index.businesses as Record<string, unknown>) || {}), [ctx.businessId]: true };
  await db.set(paths.inviteIndex(key), { email, businesses });
  return { status: 'invited', email };
}

export async function cancelInvite(db: DocDb, ctx: BusinessContext, emailInput: unknown): Promise<void> {
  const key = inviteKey(cleanEmail(emailInput));
  await db.delete(paths.invite(ctx.businessId, key));
  const index = await db.get(paths.inviteIndex(key));
  if (index) {
    const businesses = { ...((index.businesses as Record<string, unknown>) || {}) };
    delete businesses[ctx.businessId];
    if (Object.keys(businesses).length === 0) await db.delete(paths.inviteIndex(key));
    else await db.set(paths.inviteIndex(key), { ...index, businesses });
  }
}

async function ownerCount(db: DocDb, businessId: string): Promise<number> {
  return (await db.list(paths.members(businessId))).filter((m) => m.role === 'owner').length;
}

export async function setMemberRole(db: DocDb, ctx: BusinessContext, uid: string, role: unknown): Promise<void> {
  if (!isRole(role)) throw new HttpError(400, 'Choose a role.');
  const path = paths.member(ctx.businessId, uid);
  const current = await db.get(path);
  if (!current) throw new HttpError(404, 'Member not found.');
  if (current.role === 'owner' && role !== 'owner' && (await ownerCount(db, ctx.businessId)) <= 1) {
    throw new HttpError(400, 'A business needs at least one owner.');
  }
  await db.set(path, { role }, { merge: true });
}

export async function removeMember(db: DocDb, ctx: BusinessContext, uid: string): Promise<void> {
  const path = paths.member(ctx.businessId, uid);
  const current = await db.get(path);
  if (!current) return;
  if (current.role === 'owner' && (await ownerCount(db, ctx.businessId)) <= 1) {
    throw new HttpError(400, 'A business needs at least one owner.');
  }
  await db.delete(path);
  await linkUserToBusiness(db, uid, ctx.businessId, false);
}
