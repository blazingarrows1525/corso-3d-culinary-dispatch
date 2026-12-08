import { NextRequest } from "next/server";
import { getSessionContext } from "@/lib/auth";

export async function GET(request: NextRequest) {
  const ctx = await getSessionContext(request);
  if (!ctx) {
    return Response.json({ user: null });
  }
  return Response.json({
    user: ctx.user,
    sessionId: ctx.sessionId,
  });
}
