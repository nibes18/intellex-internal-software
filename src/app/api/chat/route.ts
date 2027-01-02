import { errorResponse, readJson, requireBusiness } from '@/lib/server/http';
import { HttpError } from '@/lib/server/tenancy';
import { chatConfigFromEnv, prepareChat, streamChat } from '@/lib/chat/engine';
import { describeErrorForLog, friendlyModelError, getModelClient } from '@/lib/chat/anthropic-client';
import type { ChatStreamEvent } from '@/lib/chat/protocol';

export const maxDuration = 120;

// POST /api/chat  { businessId, message, chatId? }
// Streams one JSON event per line (see src/lib/chat/protocol.ts).
export async function POST(request: Request) {
  try {
    const body = await readJson(request);
    // 1. Verified ID token, 2. membership of the named business. Only then is anything loaded.
    const { user, ctx, db } = await requireBusiness(request, body.businessId, 'viewer');
    const client = getModelClient();
    if (!client) throw new HttpError(503, 'The assistant is not set up yet. The owner needs to add the API key.', 'ai_not_configured');

    const prepared = await prepareChat({
      db,
      ctx,
      client,
      config: chatConfigFromEnv(),
      userName: user.name || (user.email || '').split('@')[0],
      message: body.message,
      chatId: body.chatId || undefined,
    });

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let open = true;
        const emit = (event: ChatStreamEvent) => {
          if (!open) return;
          try {
            controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
          } catch {
            open = false; // the browser went away
          }
        };
        try {
          // request.signal aborts when the user presses Stop or closes the page,
          // which also cancels the call to Claude.
          await streamChat(prepared, emit, request.signal);
        } catch (err) {
          console.error('[api/chat] failed:', describeErrorForLog(err));
          emit({ t: 'error', message: friendlyModelError(err) });
        } finally {
          open = false;
          try {
            controller.close();
          } catch {
            // already closed
          }
        }
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-store, no-transform',
        'X-Accel-Buffering': 'no',
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
