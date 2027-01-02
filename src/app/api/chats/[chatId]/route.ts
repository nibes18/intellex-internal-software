import { businessIdFromUrl, errorResponse, requireBusiness } from '@/lib/server/http';
import { loadChat } from '@/lib/chat/engine';

// GET /api/chats/[chatId]?businessId=...  -> the caller's own chat history in that business.
export async function GET(request: Request, { params }: { params: Promise<{ chatId: string }> }) {
  try {
    const { chatId } = await params;
    const { ctx, db } = await requireBusiness(request, businessIdFromUrl(request), 'viewer');
    const { id, messages } = await loadChat(db, ctx, chatId);
    return Response.json({ chatId: id, messages });
  } catch (err) {
    return errorResponse(err);
  }
}
