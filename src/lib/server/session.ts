import type { DocDb } from './db';
import { HttpError, isRole, paths, toBusiness, type Role } from './tenancy';

export interface SessionBusiness {
  id: string;
  name: string;
  role: Role;
  historicalImport: boolean;
}

export interface SessionInfo {
  uid: string;
  email: string;
  name: string;
  businesses: SessionBusiness[];
  activeBusinessId: string | null;
}

export interface VerifiedUser {
  uid: string;
  email?: string;
  emailVerified?: boolean;
  name?: string;
}

export function inviteKey(email: string): string {
  return encodeURIComponent(email.trim().toLowerCase()).replace(/\./g, '%2E');
}

/** Turn pending invites for this (verified) email into memberships. */
async function acceptInvites(db: DocDb, user: VerifiedUser, businessIds: Set<string>): Promise<void> {
  if (!user.email || !user.emailVerified) return;
  const key = inviteKey(user.email);
  const index = await db.get(paths.inviteIndex(key));
  const pending = (index?.businesses as Record<string, unknown> | undefined) || {};
  for (const businessId of Object.keys(pending)) {
    const invite = await db.get(paths.invite(businessId, key));
    if (invite && isRole(invite.role)) {
      await db.set(paths.member(businessId, user.uid), {
        role: invite.role,
        email: user.email.toLowerCase(),
        name: user.name || '',
        addedAt: new Date().toISOString(),
        invitedBy: invite.invitedBy || '',
      });
      businessIds.add(businessId);
    }
    await db.delete(paths.invite(businessId, key));
  }
  if (index) await db.delete(paths.inviteIndex(key));
}

/**
 * Loads (and creates on first sign-in) the user document, accepts pending invites,
 * and returns only the businesses where a membership document really exists.
 */
export async function loadSession(db: DocDb, user: VerifiedUser): Promise<SessionInfo> {
  const userDoc = (await db.get(paths.user(user.uid))) || {};
  const ids = new Set<string>(Array.isArray(userDoc.businessIds) ? (userDoc.businessIds as string[]) : []);
  await acceptInvites(db, user, ids);

  const businesses: SessionBusiness[] = [];
  for (const id of ids) {
    const member = await db.get(paths.member(id, user.uid));
    if (!member || !isRole(member.role)) continue; // removed since last visit
    const b = await db.get(paths.business(id));
    if (!b) continue;
    const business = toBusiness(id, b);
    businesses.push({ id, name: business.name, role: member.role, historicalImport: business.historicalImport });
  }
  businesses.sort((a, b) => a.name.localeCompare(b.name));

  let activeBusinessId = typeof userDoc.activeBusinessId === 'string' ? userDoc.activeBusinessId : null;
  if (!activeBusinessId || !businesses.some((b) => b.id === activeBusinessId)) {
    activeBusinessId = businesses[0]?.id ?? null;
  }

  await db.set(
    paths.user(user.uid),
    {
      email: (user.email || '').toLowerCase(),
      name: user.name || '',
      businessIds: businesses.map((b) => b.id),
      activeBusinessId,
      lastSeenAt: new Date().toISOString(),
    },
    { merge: true }
  );

  return {
    uid: user.uid,
    email: user.email || '',
    name: user.name || (user.email || '').split('@')[0] || 'User',
    businesses,
    activeBusinessId,
  };
}

export async function setActiveBusiness(db: DocDb, uid: string, businessId: string): Promise<void> {
  const member = await db.get(paths.member(businessId, uid));
  if (!member) throw new HttpError(403, 'You do not have access to this business.');
  await db.set(paths.user(uid), { activeBusinessId: businessId }, { merge: true });
}

/** Keeps users/{uid}.businessIds in step with a membership change. */
export async function linkUserToBusiness(db: DocDb, uid: string, businessId: string, linked: boolean): Promise<void> {
  const userDoc = (await db.get(paths.user(uid))) || {};
  const ids = new Set<string>(Array.isArray(userDoc.businessIds) ? (userDoc.businessIds as string[]) : []);
  if (linked) ids.add(businessId);
  else ids.delete(businessId);
  const update: Record<string, unknown> = { businessIds: [...ids] };
  if (!linked && userDoc.activeBusinessId === businessId) update.activeBusinessId = [...ids][0] ?? null;
  await db.set(paths.user(uid), update, { merge: true });
}
