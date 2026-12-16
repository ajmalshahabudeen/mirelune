import { auth } from "@workspace/auth";
import { toNextJsHandler } from "@workspace/auth/next-js";
import { applyCorsHeaders } from "@/lib/cors";

const handler = toNextJsHandler(auth);

export async function GET(request: Request) {
  const res = await handler.GET(request);
  return applyCorsHeaders(request, res);
}

export async function POST(request: Request) {
  const res = await handler.POST(request);
  return applyCorsHeaders(request, res);
}

export async function OPTIONS(request: Request) {
  return applyCorsHeaders(request, new Response(null, { status: 204 }));
}
