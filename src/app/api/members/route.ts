import { adminAuth } from '@/lib/firebase-admin';
import { businessIdFromUrl, errorResponse, readJson, requireBusiness } from '@/lib/server/http';
import { cancelInvite, inviteMember, listTeam } from '@/lib/server/members';

// Team management is owner-only.
export async function GET(request: Request) {
  try {
    const { ctx, db } = await requireBusiness(request, businessIdFromUrl(request), 'owner');
    return Response.json(await listTeam(db, ctx));
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const body = await readJson(request);
    const { ctx, db } = await requireBusiness(request, body.businessId, 'owner');
    const result = await inviteMember(db, ctx, { email: body.email, role: body.role }, async (email) => {
      try {
        const found = await adminAuth!.getUserByEmail(email);
        return { uid: found.uid, name: found.displayName || '' };
      } catch {
        return null; // no account with that email yet
      }
    });
    return Response.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}

// DELETE /api/members?businessId=...&email=...  cancels a pending invite.
export async function DELETE(request: Request) {
  try {
    const { ctx, db } = await requireBusiness(request, businessIdFromUrl(request), 'owner');
    await cancelInvite(db, ctx, new URL(request.url).searchParams.get('email'));
    return Response.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
