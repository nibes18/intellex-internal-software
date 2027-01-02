import { errorResponse, getDb, readJson, requireUser } from '@/lib/server/http';
import { loadSession, setActiveBusiness } from '@/lib/server/session';
import { assertSafeId } from '@/lib/server/tenancy';

// Who am I, and which businesses can I open? Built from membership documents on the server.
export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    return Response.json(await loadSession(getDb(), user));
  } catch (err) {
    return errorResponse(err);
  }
}

// Switch the active business. Refused unless the caller is a member of it.
export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    const body = await readJson(request);
    const businessId = assertSafeId(body.businessId, 'business');
    await setActiveBusiness(getDb(), user.uid, businessId);
    return Response.json(await loadSession(getDb(), user));
  } catch (err) {
    return errorResponse(err);
  }
}
