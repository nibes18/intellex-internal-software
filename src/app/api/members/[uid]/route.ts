import { businessIdFromUrl, errorResponse, readJson, requireBusiness } from '@/lib/server/http';
import { removeMember, setMemberRole } from '@/lib/server/members';
import { assertSafeId } from '@/lib/server/tenancy';

export async function PATCH(request: Request, { params }: { params: Promise<{ uid: string }> }) {
  try {
    const uid = assertSafeId((await params).uid, 'member');
    const body = await readJson(request);
    const { ctx, db } = await requireBusiness(request, body.businessId, 'owner');
    await setMemberRole(db, ctx, uid, body.role);
    return Response.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ uid: string }> }) {
  try {
    const uid = assertSafeId((await params).uid, 'member');
    const { ctx, db } = await requireBusiness(request, businessIdFromUrl(request), 'owner');
    await removeMember(db, ctx, uid);
    return Response.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
