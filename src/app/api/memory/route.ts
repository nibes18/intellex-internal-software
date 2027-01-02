import { businessIdFromUrl, errorResponse, readJson, requireBusiness } from '@/lib/server/http';
import { addMemory, clearMemory, ensureCategoryDefaults, listMemory } from '@/lib/chat/memory';
import { budgetFor, monthlySpend } from '@/lib/server/usage';

// Memory is managed by owners and managers only.
export async function GET(request: Request) {
  try {
    const { ctx, db } = await requireBusiness(request, businessIdFromUrl(request), 'manager');
    await ensureCategoryDefaults(db, ctx);
    return Response.json({
      items: await listMemory(db, ctx),
      ai: { budgetUsd: budgetFor(ctx), spentUsd: await monthlySpend(db, ctx) },
    });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const body = await readJson(request);
    const { ctx, db } = await requireBusiness(request, body.businessId, 'manager');
    const item = await addMemory(db, ctx, {
      text: String(body.text || ''),
      category: body.category,
      source: body.source === 'ai' ? 'ai' : 'user',
      pinned: body.pinned === true,
    });
    return Response.json({ item });
  } catch (err) {
    return errorResponse(err);
  }
}

// "Clear all" is owner-only.
export async function DELETE(request: Request) {
  try {
    const { ctx, db } = await requireBusiness(request, businessIdFromUrl(request), 'owner');
    return Response.json({ deleted: await clearMemory(db, ctx) });
  } catch (err) {
    return errorResponse(err);
  }
}
