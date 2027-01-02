import { businessIdFromUrl, errorResponse, readJson, requireBusiness } from '@/lib/server/http';
import { deleteMemory, updateMemory } from '@/lib/chat/memory';
import { assertSafeId } from '@/lib/server/tenancy';

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = assertSafeId((await params).id, 'memory item');
    const body = await readJson(request);
    const { ctx, db } = await requireBusiness(request, body.businessId, 'manager');
    return Response.json({ item: await updateMemory(db, ctx, id, body) });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = assertSafeId((await params).id, 'memory item');
    const { ctx, db } = await requireBusiness(request, businessIdFromUrl(request), 'manager');
    await deleteMemory(db, ctx, id);
    return Response.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
