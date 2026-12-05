// The whole backend: one address, /api/chat. GET lists your chats, POST asks the model, DELETE removes a chat.
import { readFileSync } from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import pkg from "@/package.json";
import { setting, signedInUser } from "@/lib/auth";

// mood: Adam's mood after this message, 1 to 5. captain: who wrote an answer, Adam if it is missing.
// at: when it was written, for the leaderboard. Messages from before version 2.14.0 have none.
type Message = { role: string; content: string; name?: string; mood?: number; rum?: boolean; overboard?: boolean; captain?: Captain; vote?: Captain; at?: string };
type Captain = "adam" | "sunny";

// The rival captain: after each of Adam's answers, Captain Sunny answers too, far too cheerful, with his own prompt.
// You pick a side: side with Sunny, and Adam gets one step grumpier. Side with Adam, and he calms down one step.
// The paths are written out, so that Vercel knows to ship both prompt files.
const CAPTAINS: Record<Captain, { name: string; prompt: string }> = {
  adam: { name: "Grumpy Adam", prompt: path.join(process.cwd(), "prompt.md") },
  sunny: { name: "Captain Sunny", prompt: path.join(process.cwd(), "sunny.md") },
};
const captainOf = (m: Message) => (m.role === "assistant" ? m.captain ?? "adam" : undefined);

// Bribe the captain: once per chat you can give Adam a rum. He drinks it, and his mood drops by one step.
const RUM = "🥃 gives Adam a glass of rum";

// Man overboard: in a storm, Adam does not answer. He throws your message overboard, and that calms him down one step.
// The model is not asked, and never sees these messages.
const OVERBOARD = [
  "Didn't like that one. Over the side it goes. Ask something better.",
  "Splash. Your question is feeding the fish now. Try again, landlubber.",
  "Man overboard! And no, I'm not turning the boat around.",
  "That question just walked the plank. Next.",
  "I threw it in the lake. The perch don't want it either.",
  "Overboard. Ah, that felt good. Now ask something a sailor would ask.",
];

// Adam's mood, from 1 (fair winds) to 5 (storm). The last answer has the chat's mood. A new chat starts at 2.
const START_MOOD = 2;
const MOODS = ["", "fair winds: almost friendly", "a light breeze: grumpy as usual", "choppy: annoyed", "a gale: furious, very short answers", "a storm: raging, insult them in one or two lines"];
function moodOf(messages: Message[]) {
  return messages.findLast((m) => m.mood)?.mood ?? START_MOOD;
}

// The model ends its answer with "[mood: N]": how much this question annoyed Adam. We cut it off and move his mood
// half way towards it, so it builds up over several silly questions. No tag, or a wrong one? The mood stays.
// Small models write it sloppily, like "**mood:** 3]", so the tag only has to start a line or follow a "[".
function readMood(text: string, before: number) {
  const tag = /(?:^|[[(])[\s*_]*mood[\s*_]*[:=]?[\s*_]*([1-5])(?!\d)[\s*_]*[\])]?/gim;
  const ratings = [...text.matchAll(tag)].map((match) => Number(match[1]));
  const content = text
    .replace(tag, "")
    .replace(/^.*your mood right now.*$/gim, "")           // he repeated the note about his mood: that is not for the chat
    .replace(/(?:\d\s*)?of 5, (?:fair winds|a light breeze|choppy|a gale|a storm)[^\n]*/gi, "") // or a piece of it
    .replace(/\[[^\]\n]{0,20}\]/g, "")                        // any other short tag in brackets, like "[0]", "[zoor: 0]" or "[Sad]"
    .replace(/([.!?])\s+[0-5]\s*$/, "$1")                     // or a lone number after the last sentence
    .replace(/^\s*(?:[Gg]rumpy [Aa]dam|[Aa]dam|[a-z]{2,15}):\s+/, "") // a name in front, like "Adam:" or "zoor:" (a sentence starts with a capital)
    .replace(/[ \t]{2,}/g, " ")                                // the gaps the tags left
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const rating = ratings.at(-1);
  if (!rating) return { content, mood: before };
  const halfWay = (before + rating) / 2; // round towards the rating, so every mood from 1 to 5 can be reached
  return { content, mood: rating < before ? Math.floor(halfWay) : Math.ceil(halfWay) };
}

// One table: a row is one chat with all its messages, and the GitHub name of its owner.
let pool: Pool | undefined;
async function db(sql: string, values: unknown[] = []) {
  pool ??= new Pool({ connectionString: setting("DATABASE_URL") });
  await pool.query("CREATE TABLE IF NOT EXISTS chats (id SERIAL PRIMARY KEY, title TEXT NOT NULL, messages JSONB NOT NULL)");
  await pool.query("ALTER TABLE chats ADD COLUMN IF NOT EXISTS owner TEXT"); // older chats have none, so nobody sees them
  return (await pool.query(sql, values)).rows;
}

// The provider's models: asked once, then kept, because the page asks for news every three seconds.
// The model from the settings always comes first: it is the standard one. Models that cannot chat are left out.
// The provider does not answer? Then only the standard model, and we ask again in a minute.
const NO_CHAT = /embed|whisper|tts|dall-e|moderation|rerank/i;
let models: Promise<string[]> | undefined;
function listModels() {
  models ??= (async () => {
    const standard = setting("LLM_MODEL");
    try {
      const response = await fetch(`${setting("LLM_BASE_URL")}/models`, {
        headers: { Authorization: `Bearer ${setting("LLM_API_KEY")}`, "anthropic-version": "2023-06-01" },
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error(`status ${response.status}`);
      const ids: string[] = (await response.json()).data.map((model: { id: string }) => model.id);
      return [standard, ...ids.filter((id) => id !== standard && !NO_CHAT.test(id)).sort()];
    } catch (error) {
      console.log(`Could not list the models (${(error as Error).message}), using only ${standard}`);
      setTimeout(() => { models = undefined; }, 60_000);
      return [standard];
    }
  })();
  return models;
}

// Asks the model as one of the captains. His own answers are his, everything else comes in with the name of who said it.
async function askModel(messages: Message[], captain: Captain, model: string, extra = "") {
  const prompt = readFileSync(CAPTAINS[captain].prompt, "utf8") + extra;
  const said = (m: Message) => (m.role === "user" ? m.name : CAPTAINS[captainOf(m)!].name);
  const name = CAPTAINS[captain].name;
  const response = await fetch(`${setting("LLM_BASE_URL")}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${setting("LLM_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      reasoning_effort: "none", // answer right away: a small model on a laptop thinks for a minute
      messages: [{ role: "system", content: prompt }, ...messages.filter((m) => !m.overboard).map((m) =>
        captainOf(m) === captain ? { role: "assistant", content: m.content } : { role: "user", content: `${said(m)}: ${m.content}` })],
    }),
  }).catch((error) => {                                     // the model cannot be reached at all
    console.log(`The model could not be reached: ${(error as Error).message}`);
    throw new Error(`${name}'s radio is dead: the model cannot be reached. Try again in a minute.`);
  });
  if (!response.ok) {                                       // the details go to the log, a sentence a person understands to the page
    const details = await response.text().catch(() => "(the answer broke off)");
    console.log(`The model answered with status ${response.status}: ${details.slice(0, 300)}`);
    throw new Error(modelTrouble(name, response.status));
  }
  return (await response.json()).choices[0].message.content;
}

// What went wrong with the model, in words for the person at the keyboard
function modelTrouble(name: string, status: number) {
  if (status === 401 || status === 403) return `${name} lost his voice: the model key does not work. Tell the owner of this app.`;
  if (status === 404) return `${name} does not know that model. Pick another one next to the message box.`;
  if (status === 429) return `${name} needs a breather: too many questions at once. Try again in a minute.`;
  return `${name}'s radio is down: the model did not answer (status ${status}). Try again in a minute.`;
}

// Checks who is signed in, does the work, and writes one log line. Errors go back to the page as plain text.
async function handle(request: Request, work: (user: string) => Promise<object>) {
  const started = Date.now();
  let response;
  const user = signedInUser(request);
  try {
    response = user ? Response.json(await work(user)) : new Response("Please sign in", { status: 401 });
  } catch (error) {
    response = new Response((error as Error).message, { status: 500 });
  }
  console.log(`${new Date().toISOString()} ${request.method} /api/chat user=${user ?? "-"} status=${response.status} duration_ms=${Date.now() - started}`);
  return response;
}

// GET /api/chat?leaderboard: the leaderboard of the last 7 days. Otherwise your chats.
export function GET(request: Request) {
  if (new URL(request.url).searchParams.has("leaderboard")) return handle(request, leaderboard);
  return handle(request, async (user) => ({
    version: pkg.version,
    user,
    models: await listModels(), // what the drop-down on the page shows
    chats: await db("SELECT * FROM chats WHERE owner = $1 ORDER BY id DESC", [user]),
  }));
}

// Gets {"id": 2 or null, "message": "...", "model": "..."} and answers with the saved chat, written by the chosen model.
// Or {"id": 2, "rum": true}: gives Adam his rum in that chat. Or {"id": 2, "vote": "adam" or "sunny"}: picks a side.
// Or {"id": 2, "sunny": true, "model": "..."}: Sunny answers Adam. The page asks for it right after Adam's answer,
// so that Adam's answer shows up first and Sunny follows, like in a real argument.
// The name in the chat is always the GitHub name: nobody can write as somebody else.
export function POST(request: Request) {
  return handle(request, async (user) => {
    const { id, message, rum, model, vote, sunny } = await request.json();
    if (vote) return pickSide(id, vote, user);
    const available = await listModels();
    const chosen = available.includes(model) ? model : available[0]; // only a model from the list
    if (sunny) return sunnySpeaks(id, chosen, user);
    let before: Message[] = [];
    if (id) {
      const [mine] = await db("SELECT messages FROM chats WHERE id = $1 AND owner = $2", [id, user]);
      if (!mine) throw new Error("That's not your boat, or it sank already");
      before = mine.messages;
    }
    if (rum && !before.length) throw new Error("Adam drinks with people he knows. Ask him something first");
    if (rum && before.some((m) => m.rum)) throw new Error("Adam already had his rum in this chat");
    const at = new Date().toISOString();
    const question: Message = rum ? { role: "user", name: user, content: RUM, rum: true, at } : { role: "user", name: user, content: message, at };
    let answer: Message;
    if (!rum && moodOf(before) === 5) {
      question.overboard = true;
      answer = { role: "assistant", content: OVERBOARD[Math.floor(Math.random() * OVERBOARD.length)], mood: 4, overboard: true, at };
    } else {
      const mood = rum ? Math.max(1, moodOf(before) - 1) : moodOf(before);
      const said = readMood(await askModel([...before, question], "adam", chosen, `\n\nYour mood right now (only for you, never write it): ${mood} of 5, ${MOODS[mood]}.`), mood);
      answer = { role: "assistant", content: said.content || "Hmpf. Ask me something better.", mood: rum ? mood : said.mood, at }; // the rum decides, not his rating
    }
    const added = [question, answer];
    const [chat] = id
      ? await db("UPDATE chats SET messages = messages || $2::jsonb WHERE id = $1 AND owner = $3 RETURNING *", [id, JSON.stringify(added), user])
      : await db("INSERT INTO chats (title, messages, owner) VALUES ($1, $2, $3) RETURNING *", [message.slice(0, 60), JSON.stringify(added), user]);
    return chat;
  });
}

// Sunny answers Adam's newest answer, once. Not when Adam threw a message overboard: then Sunny keeps quiet.
async function sunnySpeaks(id: number, model: string, user: string) {
  const [mine] = await db("SELECT messages FROM chats WHERE id = $1 AND owner = $2", [id, user]);
  if (!mine) throw new Error("That's not your boat, or it sank already");
  const messages: Message[] = mine.messages;
  const last = messages.at(-1);
  if (!last || captainOf(last) !== "adam" || last.overboard) throw new Error("Captain Sunny has nothing to say right now");
  const cheer = readMood(await askModel(messages, "sunny", model), 0).content; // cut off a mood tag he copied from Adam
  if (!cheer) throw new Error("Captain Sunny is lost for words");
  const added = JSON.stringify([{ role: "assistant", captain: "sunny", content: cheer, at: new Date().toISOString() }]);
  const [chat] = await db("UPDATE chats SET messages = messages || $2::jsonb WHERE id = $1 AND owner = $3 RETURNING *", [id, added, user]);
  return chat;
}

// Who is right? Only about the newest answer, and only once. The vote goes on Sunny's answer, with Adam's new mood.
async function pickSide(id: number, vote: Captain, user: string) {
  if (vote !== "adam" && vote !== "sunny") throw new Error("Pick Adam or Sunny");
  const [mine] = await db("SELECT messages FROM chats WHERE id = $1 AND owner = $2", [id, user]);
  if (!mine) throw new Error("That's not your boat, or it sank already");
  const messages: Message[] = mine.messages;
  const last = messages.at(-1);
  if (!last || last.captain !== "sunny" || last.vote) throw new Error("There is nothing to pick a side on right now");
  const mood = moodOf(messages);
  messages[messages.length - 1] = { ...last, vote, mood: vote === "sunny" ? Math.min(5, mood + 1) : Math.max(1, mood - 1), at: new Date().toISOString() };
  const [chat] = await db("UPDATE chats SET messages = $2::jsonb WHERE id = $1 AND owner = $3 RETURNING *", [id, JSON.stringify(messages), user]);
  return chat;
}

// Gets {"id": 2} and deletes that chat, but only if it is yours.
export function DELETE(request: Request) {
  return handle(request, async (user) => {
    const { id } = await request.json();
    const deleted = await db("DELETE FROM chats WHERE id = $1 AND owner = $2 RETURNING id", [id, user]);
    if (!deleted.length) throw new Error("That's not your boat, or it sank already");
    return { id };
  });
}

// The leaderboard of the last 7 days, over everybody's chats: who made Adam angriest, and who calmed him down most.
// It walks through each chat and looks at every change of Adam's mood: up is "angry", down is "calm". Silly questions
// and siding with Sunny push him up; good questions, rum and siding with Adam bring him down. A message thrown
// overboard counts as angry: that Adam calms down after throwing it is not your merit. Only names and numbers leave
// here, never what anybody wrote.
const WEEK = 7 * 24 * 60 * 60 * 1000;
type Score = { name: string; angry: number; overboard: number; calm: number };
async function leaderboard() {
  const since = Date.now() - WEEK;
  const scores = new Map<string, Score>();
  for (const { owner, messages } of await db("SELECT owner, messages FROM chats WHERE owner IS NOT NULL")) {
    const score = scores.get(owner) ?? { name: owner, angry: 0, overboard: 0, calm: 0 };
    let mood = START_MOOD;
    for (const m of messages as Message[]) {
      if (!m.mood) continue;
      const change = m.mood - mood;
      mood = m.mood;
      if (!m.at || Date.parse(m.at) < since) continue;      // too old, or from before there were times
      if (m.overboard) score.overboard++;
      else if (change > 0) score.angry += change;
      else score.calm -= change;
    }
    scores.set(owner, score);
  }
  const all = [...scores.values()];
  return {
    angriest: all.filter((s) => s.angry || s.overboard).sort((a, b) => b.angry - a.angry || b.overboard - a.overboard).slice(0, 5),
    calmest: all.filter((s) => s.calm).sort((a, b) => b.calm - a.calm).slice(0, 5),
  };
}
