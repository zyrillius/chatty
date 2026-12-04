// Sign in with GitHub. Who is signed in lives in a cookie that the server signs, so nobody can fake it.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const SESSION = "session"; // the cookie that says who is signed in
export const STATE = "oauth_state"; // a random value that protects the way back from GitHub
const DAYS = 30;

export function setting(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`The setting ${name} is missing`);
  return value;
}

// ALLOWED_USERS: GitHub names, separated by commas. Only they may sign in. "*" lets in everyone with a GitHub account.
export function isAllowed(login: string) {
  const allowed = setting("ALLOWED_USERS").split(",").map((name) => name.trim().toLowerCase());
  return allowed.includes("*") || allowed.includes(login.toLowerCase());
}

function sign(value: string) {
  return createHmac("sha256", setting("AUTH_SECRET")).update(value).digest("base64url");
}

export function randomState() {
  return randomBytes(16).toString("base64url");
}

// "login.expires.signature"
export function sessionCookie(login: string) {
  const value = `${login}.${Date.now() + DAYS * 24 * 60 * 60 * 1000}`;
  return { value: `${value}.${sign(value)}`, maxAge: DAYS * 24 * 60 * 60 };
}

export function readCookie(request: Request, name: string) {
  const cookies = request.headers.get("cookie") ?? "";
  for (const part of cookies.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}

// The GitHub name of whoever sends this request, or null. Someone removed from ALLOWED_USERS is out at once.
export function signedInUser(request: Request): string | null {
  if (process.env.AUTH_DISABLED === "true") return process.env.LOCAL_USER || "local"; // local development only
  const cookie = readCookie(request, SESSION);
  if (!cookie) return null;
  const [login, expires, signature] = cookie.split(".");
  if (!login || !expires || !signature) return null;
  const expected = Buffer.from(sign(`${login}.${expires}`));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  if (Number(expires) < Date.now() || !isAllowed(login)) return null;
  return login;
}

export function cookieHeader(name: string, value: string, maxAge: number, request: Request) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}
