// Signing out: forget the cookie, back to the start page.
import { SESSION, cookieHeader } from "@/lib/auth";

export function POST(request: Request) {
  return new Response(null, { status: 204, headers: { "Set-Cookie": cookieHeader(SESSION, "", 0, request) } });
}
