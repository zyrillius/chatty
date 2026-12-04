// The whole backend: one address, /api/chat. GET lists the chats, POST asks the model.
import { readFileSync } from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import pkg from "@/package.json";

function setting(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`The setting ${name} is missing`);
  return value;
}

type Message = { role: string; content: string; name?: string };

// One table: a row is one chat with all its messages.
let pool: Pool | undefined;
async function db(sql: string, values: unknown[] = []) {
  pool ??= new Pool({ connectionString: setting("DATABASE_URL") });
  await pool.query("CREATE TABLE IF NOT EXISTS chats (id SERIAL PRIMARY KEY, title TEXT NOT NULL, messages JSONB NOT NULL)");
  return (await pool.query(sql, values)).rows;
}

async function askModel(messages: Message[]) {
  const prompt = readFileSync(path.join(process.cwd(), "prompt.md"), "utf8");
  const response = await fetch(`${setting("LLM_BASE_URL")}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${setting("LLM_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: setting("LLM_MODEL"),
      reasoning_effort: "none", // answer right away: a small model on a laptop thinks for a minute
      messages: [{ role: "system", content: prompt }, ...messages.map(({ role, name, content }) => ({ role, content: name ? `${name}: ${content}` : content }))],
    }),
  });
  if (!response.ok) throw new Error(`The model answered with status ${response.status}: ${await response.text()}`);
  return (await response.json()).choices[0].message.content;
}

// Checks the access code, does the work, and writes one log line. Errors go back to the page as plain text.
async function handle(request: Request, work: () => Promise<object>) {
  const started = Date.now();
  let response;
  try {
    response = request.headers.get("X-Access-Code") === setting("ACCESS_CODE")
      ? Response.json(await work())
      : new Response("Wrong access code", { status: 401 });
  } catch (error) {
    response = new Response((error as Error).message, { status: 500 });
  }
  console.log(`${new Date().toISOString()} ${request.method} /api/chat status=${response.status} duration_ms=${Date.now() - started}`);
  return response;
}

export function GET(request: Request) {
  return handle(request, async () => ({
    version: pkg.version,
    models: [setting("LLM_MODEL")], // what the drop-down on the page shows
    chats: await db("SELECT * FROM chats ORDER BY id DESC"),
  }));
}

// Gets {"id": 2 or null, "name": "...", "message": "...", "model": "..."} and answers with the saved chat. The model is not used yet.
export function POST(request: Request) {
  return handle(request, async () => {
    const { id, name, message } = await request.json();
    const before: Message[] = id ? (await db("SELECT messages FROM chats WHERE id = $1", [id]))[0].messages : [];
    const question = { role: "user", name, content: message };
    const answer = { role: "assistant", content: await askModel([...before, question]) };
    const added = JSON.stringify([question, answer]);
    const [chat] = id
      ? await db("UPDATE chats SET messages = messages || $2::jsonb WHERE id = $1 RETURNING *", [id, added])
      : await db("INSERT INTO chats (title, messages) VALUES ($1, $2) RETURNING *", [message.slice(0, 60), added]);
    return chat;
  });
}
