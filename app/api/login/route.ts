// Step 1 of signing in: send the visitor to GitHub, with a random state that we check on the way back.
import { STATE, cookieHeader, randomState, setting } from "@/lib/auth";

export function GET(request: Request) {
  const state = randomState();
  const github = new URL("https://github.com/login/oauth/authorize");
  github.searchParams.set("client_id", setting("AUTH_GITHUB_ID"));
  github.searchParams.set("redirect_uri", new URL("/api/login/callback", request.url).toString());
  github.searchParams.set("state", state);
  github.searchParams.set("allow_signup", "false");
  return new Response(null, {
    status: 302,
    headers: { Location: github.toString(), "Set-Cookie": cookieHeader(STATE, state, 600, request) },
  });
}
