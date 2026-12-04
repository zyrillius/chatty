// Step 2 of signing in: GitHub sends the visitor back with a code. We trade it for their GitHub name.
import { SESSION, STATE, cookieHeader, isAllowed, readCookie, sessionCookie, setting } from "@/lib/auth";

function back(request: Request, cookies: string[], error?: string) {
  const home = new URL("/", request.url);
  if (error) home.searchParams.set("error", error);
  const headers = new Headers({ Location: home.toString() });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 302, headers });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const clearState = cookieHeader(STATE, "", 0, request);
  if (!code || !state || state !== readCookie(request, STATE)) return back(request, [clearState], "The sign-in took a wrong turn. Please try again.");

  const token = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: setting("AUTH_GITHUB_ID"),
      client_secret: setting("AUTH_GITHUB_SECRET"),
      code,
      redirect_uri: new URL("/api/login/callback", request.url).toString(),
    }),
  }).then((response) => response.json());
  if (!token.access_token) return back(request, [clearState], "GitHub did not confirm the sign-in.");

  const user = await fetch("https://api.github.com/user", {
    headers: { Authorization: `Bearer ${token.access_token}`, "User-Agent": "chatty" },
  }).then((response) => response.json());
  const login: string = user.login;
  console.log(`${new Date().toISOString()} sign-in ${login} allowed=${isAllowed(login)}`);
  if (!isAllowed(login)) return back(request, [clearState], `${login} is not on the list. Ask the owner to add you.`);

  const session = sessionCookie(login);
  return back(request, [clearState, cookieHeader(SESSION, session.value, session.maxAge, request)]);
}
