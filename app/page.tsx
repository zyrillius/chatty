// The whole frontend: the door with "Sign in with GitHub", the list of your chats, and the chat itself.
"use client";

import { FormEvent, ReactNode, useEffect, useRef, useState } from "react";

const NAME = "Grumpy Adam"; // the bot's name
const SUNNY = "Captain Sunny"; // his far too cheerful rival, who answers after him

// jab: a line Adam mutters at Sunny. mutiny: Sunny has taken the helm in this chat, until somebody gives Adam a rum
type Chat = { id: number; title: string; mutiny?: boolean; messages: { role: string; content: string; name?: string; mood?: number; rum?: boolean; overboard?: boolean; captain?: string; vote?: string; jab?: boolean }[] };
const RUM = "🥃 gives Adam a glass of rum"; // the server writes the same words into the chat

// A new chat offers three of these, picked at random: one click, and Adam is already annoyed
const STARTERS = [
  "Is a boat a car for water?",
  "Can I sail with an umbrella?",
  "What's the pointy end of the boat called?",
  "Do fish get seasick?",
  "Why can't I park my boat on the lake?",
  "Is wind just the lake breathing?",
  "Can I steer with my feet?",
  "How many horsepower does a sail have?",
  "Is it dangerous to sail when it's sunny?",
  "Do I need a driving licence for a pedalo?",
];
type Score = { name: string; angry: number; overboard: number; calm: number };
type Board = { angriest: Score[]; calmest: Score[] };
type Data = { version: string; user: string; models: string[]; chats: Chat[] }; // the first model is the standard one

const Logo = ({ size }: { size: number }) => <img src="/icon.svg" width={size} height={size} alt="" />;
const SunnyFace = ({ size }: { size: number }) => <img src="/sunny.svg" width={size} height={size} alt="" />; // public/sunny.svg

// The captains' faces show Adam's mood at that moment. Adam: an almost-smile in fair winds, red in a gale, steaming in
// a storm, and tipsy right after the rum. Sunny: grins harder and sweats when Adam is in a gale or a storm.
type Message = Chat["messages"][number];
function faceOf(messages: Message[], i: number) {
  const m = messages[i];
  if (m.captain === "sunny") return (messages[i - 1]?.mood ?? 2) >= 4 ? "/sunny-nervous.svg" : "/sunny.svg";
  if (m.overboard) return "/adam-storm.svg";
  if (m.jab) return adamFace(messages.slice(0, i).findLast((x) => x.mood)?.mood ?? 2);
  if (messages[i - 1]?.rum) return "/adam-rum.svg";
  return adamFace(m.mood ?? 2);
}
const adamFace = (mood: number) => ["", "/adam-fair.svg", "/icon.svg", "/icon.svg", "/adam-gale.svg", "/adam-storm.svg"][mood];
const Face = ({ src }: { src: string }) => <img src={src} width={36} height={36} alt="" />;

// A window over the page: the leaderboard, or "delete this chat?". Escape or a click outside closes it. Tab stays
// inside, and when it closes, the focus goes back to the button that opened it.
function Modal({ label, className = "", onClose, children }: { label: string; className?: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const [opener] = useState(() => document.activeElement as HTMLElement | null); // noted before the window takes the focus
  useEffect(() => {
    function keys(event: KeyboardEvent) {
      if (event.key === "Escape") return close.current();
      if (event.key !== "Tab" || !box.current) return;
      const items = [...box.current.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea")];
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1], now = document.activeElement;
      if (!box.current.contains(now) || (event.shiftKey ? now === first : now === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    }
    document.addEventListener("keydown", keys);
    return () => {
      document.removeEventListener("keydown", keys);
      setTimeout(() => { if (!box.current?.isConnected) opener?.focus(); }); // only when the window is really gone
    };
  }, [opener]);
  return (
    <div className="backdrop" onClick={() => close.current()}>
      <div ref={box} className={`dialog ${className}`} role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

// Adam's mood, from 1 to 5. The server keeps it on each of his answers. A new chat starts at 2.
const MOODS = ["", "☀️ Fair winds", "🌤 Light breeze", "⛅ Choppy", "🌧 Gale", "⛈ Storm"];
const Barometer = ({ mood }: { mood: number }) => (
  <div className={`barometer mood-${mood}`} title={`${NAME}'s mood: ${mood} of 5`}>
    <span>{MOODS[mood]}</span>
    <span className="scale" aria-hidden="true">{[1, 2, 3, 4, 5].map((n) => <i key={n} className={n <= mood ? "on" : ""} />)}</span>
  </div>
);

export default function Page() {
  const [data, setData] = useState<Data | null>(null);      // null: still at the door
  const [chatId, setChatId] = useState<number | null>(null); // null: a new chat. Comes from the address, for example /#12
  const [model, setModel] = useState("");                    // the model chosen in the drop-down
  const [draft, setDraft] = useState("");
  const [waiting, setWaiting] = useState("");                // the question that the model is answering
  const [sunnyTyping, setSunnyTyping] = useState(false);     // Adam has answered, and Sunny is writing his reply
  const [error, setError] = useState("");
  // Per chat: why Sunny could not answer there, and after which message. Anything new in that chat makes it old news.
  const [sunnyFailed, setSunnyFailed] = useState<Record<number, { message: string; after: number }>>({});
  const [toDelete, setToDelete] = useState<Chat | null>(null); // the chat waiting for "yes, really delete"
  const [board, setBoard] = useState<Board | "loading" | null>(null); // the leaderboard, when it is open
  const boardRequest = useRef(0);                            // which opening of the leaderboard the numbers are for
  const [sinking, setSinking] = useState<number | null>(null); // the message that Adam just threw overboard
  const [starters, setStarters] = useState<string[]>([]);    // picked after the page is there, so the server and the page agree
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {                                          // signed in? The cookie says so. Back from GitHub with an error? Show it
    const problem = new URLSearchParams(location.search).get("error");
    if (problem) { setError(problem); history.replaceState(null, "", "/"); }
    load(true);
  }, []);
  useEffect(() => {                                          // ask for news every three seconds
    if (!data) return;
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, [!data]);
  useEffect(() => {                                          // the address says which chat is open
    const read = () => setChatId(Number(location.hash.slice(1)) || null);
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  useEffect(() => {                                          // a chat in the address that is not yours (a shared link, a deleted
    if (!data || !chatId || data.chats.some((c) => c.id === chatId)) return; // chat): open a new chat instead of a dead end
    history.replaceState(null, "", location.pathname + location.search); // replace it, so Back does not lead to it again
    setChatId(null);
    setError("That's not your boat, or it sank already. Here's a new one.");
  }, [data, chatId]);

  const saved = data?.chats.find((c) => c.id === chatId)?.messages ?? [];
  useEffect(() => { end.current?.scrollIntoView(); }, [saved.length, chatId, waiting, sunnyTyping]);
  const busy = !!waiting || sunnyTyping;                     // one thing at a time: Adam, then Sunny, then you

  async function api(method: string, body?: object) {
    const response = await fetch("/api/chat", { method, body: JSON.stringify(body) });
    if (response.status === 401) { setData(null); throw new Error(""); } // not signed in (any more): back to the door
    if (!response.ok) throw new Error(await response.text());
    return response.json();
  }

  async function openBoard() {                               // who made Adam angriest this week, and who calmed him down
    const mine = ++boardRequest.current;
    setBoard("loading");
    try {
      const response = await fetch("/api/chat?leaderboard");
      if (!response.ok) throw new Error(await response.text());
      const numbers = await response.json();
      if (mine === boardRequest.current) setBoard(numbers);  // closed in the meantime? Then it stays closed
    } catch (e) {
      if (mine !== boardRequest.current) return;
      setBoard(null);
      setError((e as Error).message);
    }
  }

  function closeBoard() {
    boardRequest.current++;
    setBoard(null);
  }

  async function leave() {
    await fetch("/api/logout", { method: "POST" });
    location.reload();
  }

  async function load(first = false) {
    try {
      const data: Data = await api("GET");
      setData(data);
      setModel((model) => model || data.models[0]);
    } catch (e) {
      if ((e as Error).message || !first) setError((e as Error).message);
    }
  }

  async function remove() {
    if (!toDelete) return;
    const { id } = toDelete;
    setToDelete(null);
    try {
      await api("DELETE", { id });
      if (id === chatId) location.hash = "";
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  useEffect(() => { setStarters([...STARTERS].sort(() => Math.random() - 0.5).slice(0, 3)); }, [chatId]);

  function send(event: FormEvent) {
    event.preventDefault();
    ask(draft.trim());
  }

  async function ask(message: string) {
    if (!message || busy) return;
    setError("");
    setDraft("");
    setWaiting(message);
    try {
      const chat: Chat = await api("POST", { id: chatId, message, model });
      if (chat.messages.at(-2)?.overboard) {                 // Adam threw it overboard: let it sink first
        setSinking(chat.messages.length - 2);
        setTimeout(() => setSinking(null), 1800);
      }
      await load();
      location.hash = String(chat.id);
      setWaiting("");
      await sunnyReplies(chat);
    } catch (e) {
      setDraft(message);
      setError((e as Error).message);
      setWaiting("");
    }
  }

  async function sunnyReplies(chat: Chat) {                  // Adam has had his say: now Sunny. Not after a message went overboard
    const last = chat.messages.at(-1);
    if (!last || last.role !== "assistant" || last.captain || last.overboard || last.jab) return;
    setSunnyFailed(({ [chat.id]: _, ...others }) => others);
    setSunnyTyping(true);
    try {
      await api("POST", { id: chat.id, sunny: true, model });
      await load();
    } catch (e) {                                            // Adam's answer is saved: only Sunny's is missing, and he can try again
      const message = (e as Error).message;
      if (message) setSunnyFailed((all) => ({ ...all, [chat.id]: { message, after: chat.messages.length } }));
    }
    setSunnyTyping(false);
  }

  async function giveRum() {                                 // once per chat: Adam drinks, and his mood drops by one step
    if (busy) return;
    setError("");
    setWaiting(RUM);
    try {
      const chat: Chat = await api("POST", { id: chatId, rum: true, model });
      await load();
      setWaiting("");
      await sunnyReplies(chat);
    } catch (e) {
      setError((e as Error).message);
      setWaiting("");
    }
  }

  async function pickSide(vote: string) {                    // who is right? Sunny: Adam gets grumpier. Adam: he calms down
    if (busy) return;
    setError("");
    try {
      await api("POST", { id: chatId, vote });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!data) {
    return (
      <div className="gate">
        <Logo size={72} />
        <h1>Ahoy. I&apos;m {NAME}.</h1>
        <p>Show me your GitHub papers, then come aboard. And wipe your feet.</p>
        {error && <p className="error">{error}</p>}
        <button className="primary" onClick={() => { location.href = "/api/login"; }}>Come aboard with GitHub</button>
      </div>
    );
  }

  const messages = waiting ? [...saved, { role: "user", name: data.user, content: waiting, rum: waiting === RUM }] : saved;
  const open = data.chats.find((c) => c.id === chatId);
  const mutiny = !!open?.mutiny;
  const hadRum = saved.some((m) => m.rum) && !mutiny;        // in a mutiny, one more rum is allowed: it brings Adam back
  const sunnys = saved.at(-1)?.jab ? saved.at(-2) : saved.at(-1); // Sunny's answer, maybe with Adam's jab after it
  const canPick = !busy && !mutiny && sunnys?.captain === "sunny" && !sunnys.vote;
  const sunnyRetry = !busy && open && sunnyFailed[open.id]?.after === open.messages.length; // still Adam's answer, nothing since
  const mood = saved.findLast((m) => m.mood)?.mood ?? 2;

  return (
    <div className="app">
      <aside>
        <div className="brand"><Logo size={30} /> <span>{NAME}</span></div>
        <button className="new" disabled={busy} onClick={() => { location.hash = ""; }}><span>+</span> New voyage</button>
        <nav>
          {data.chats.map((c) => (
            <div key={c.id} className="item">
              <button className={c.id === chatId ? "active" : ""} disabled={busy} onClick={() => { location.hash = String(c.id); }}>{c.title}</button>
              <button className="delete" disabled={busy} aria-label={`Delete ${c.title}`} title="Scuttle this chat" onClick={() => setToDelete(c)}>🗑</button>
            </div>
          ))}
        </nav>
        <footer><button className="trophy" onClick={openBoard}>🏆 Leaderboard</button><br />{data.user} · <button onClick={leave} title="Log out">Go ashore</button><br />Version {data.version}</footer>
      </aside>
      <main className={`${messages.length ? "" : "start"} mood-${mood}${mutiny ? " mutiny" : ""}`}>
        {messages.length > 0 && (
          <div className="weather">
            <Barometer mood={mood} />
            <button className="rum-button" disabled={busy || hadRum || !chatId} onClick={giveRum}
              title={mutiny ? `Give ${NAME} a rum: he takes the helm back from Sunny` : hadRum ? `${NAME} already had his rum in this chat` : `Give ${NAME} a rum: his mood drops one step. Once per chat`}>
              🥃 {mutiny ? "Rum for Adam!" : hadRum ? "Rum's gone" : "Give rum"}
            </button>
          </div>
        )}
        {mutiny && <p className="mutiny-banner">☀️ <b>Mutiny!</b> Captain Sunny has taken the helm, and Adam sulks below deck. Only a rum gets him back.</p>}
        <div className="messages">
          {messages.length === 0 && <div className="hello"><div className="captains"><Logo size={64} /><span>vs</span><SunnyFace size={64} /></div><h1>What do you want, landlubber?</h1>
            <p>Ask something silly and watch his mood. Too silly, and it goes overboard. Rum helps.</p></div>}
          {messages.map((m, i) => (
            <div key={i} className={`message ${m.role}${m.rum ? " rum" : ""}${m.captain === "sunny" ? " sunny" : ""}${m.jab ? " jab" : ""}${m.jab && i === messages.length - 1 ? " last" : ""}`}>
              {m.role === "assistant" && <div className="face"><Face src={faceOf(messages, i)} /></div>}
              {m.role === "user" && m.overboard
                ? i === sinking
                  ? <><div className="text sinking"><small>{m.name}</small>{m.content}</div><span className="splash" aria-hidden="true">💦</span></>
                  : <div className="text sunk"><small>{m.name} · 🌊 thrown overboard</small><s>{m.content}</s></div>
                : <div className="text"><small>{m.role === "user" ? m.name : m.captain === "sunny" ? SUNNY : m.jab ? `${NAME} · ${mutiny ? "below deck" : "muttering"}` : NAME}</small>{m.content}
                    {m.vote && <small className="verdict">{m.vote === "sunny" ? "☀️ You sided with Sunny. Adam is furious" : "⚓ You sided with Adam. He almost smiled"}</small>}</div>}
            </div>
          ))}
          {canPick && (
            <div className="pick">
              Who&apos;s right?
              <button onClick={() => pickSide("adam")}>⚓ Adam</button>
              <button onClick={() => pickSide("sunny")}>☀️ Sunny</button>
            </div>
          )}
          {waiting && <div className={`message assistant${mutiny && waiting !== RUM ? " sunny" : ""}`}><div className="face"><Face src={mutiny && waiting !== RUM ? "/sunny.svg" : adamFace(mood)} /></div><div className="text"><small>{mutiny && waiting !== RUM ? `${SUNNY} · at the helm` : NAME}</small><div className="sea"><span className="boat">⛵</span></div></div></div>}
          {sunnyTyping && <div className="message assistant sunny"><div className="face"><Face src={mood >= 4 ? "/sunny-nervous.svg" : "/sunny.svg"} /></div><div className="text"><small>{SUNNY}</small><div className="typing" aria-label={`${SUNNY} is typing`}><i /><i /><i /></div></div></div>}
          {sunnyRetry && (
            <div className="pick">
              <span className="error">{sunnyFailed[open.id].message}</span>
              <button onClick={() => sunnyReplies(open)}>☀️ Ask Sunny again</button>
            </div>
          )}
          <div ref={end} />
        </div>
        {error && <p className="error">{error}</p>}
        <form className="ask" onSubmit={send}>
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Ask the old man…" aria-label={`Message ${NAME}`} autoFocus />
          <select value={model} onChange={(e) => setModel(e.target.value)} aria-label="Model">
            {data.models.map((m) => <option key={m}>{m}</option>)}
          </select>
          <button disabled={!draft.trim() || busy} aria-label="Send">↑</button>
        </form>
        <div className="waves" aria-hidden="true" />
        {messages.length === 0 && (
          <div className="starters">
            {starters.map((s) => <button key={s} onClick={() => ask(s)}>{s}</button>)}
          </div>
        )}
      </main>
      {board && (
        <Modal label="Leaderboard" className="board" onClose={closeBoard}>
            <h2>🏆 This week on board</h2>
            <p>&ldquo;Don&apos;t be proud of it.&rdquo; &mdash; {NAME}</p>
            {board === "loading" ? <p>Counting the damage&hellip;</p> : (
              <div className="boards">
                <section>
                  <h3><img src="/adam-storm.svg" width={28} height={28} alt="" /> Made Adam angriest</h3>
                  {board.angriest.length ? <ol>{board.angriest.map((s) => (
                    <li key={s.name} className={s.name === data.user ? "me" : ""}><span>{s.name}</span>
                      <b>{s.angry} ⛈</b>{s.overboard > 0 && <small>{s.overboard} 🌊</small>}</li>
                  ))}</ol> : <p className="empty">Nobody has annoyed him this week. Yet.</p>}
                </section>
                <section>
                  <h3><img src="/adam-fair.svg" width={28} height={28} alt="" /> Calmed him down</h3>
                  {board.calmest.length ? <ol>{board.calmest.map((s) => (
                    <li key={s.name} className={s.name === data.user ? "me" : ""}><span>{s.name}</span><b>{s.calm} ☀️</b></li>
                  ))}</ol> : <p className="empty">Nobody has managed it. Rum might help.</p>}
                </section>
              </div>
            )}
            <small className="legend">⛈ mood steps up · 🌊 thrown overboard · ☀️ mood steps down · last 7 days</small>
            <div className="actions"><button onClick={closeBoard} autoFocus>Back on deck</button></div>
        </Modal>
      )}
      {toDelete && (
        <Modal label="Scuttle this chat?" onClose={() => setToDelete(null)}>
            <h2>Scuttle this chat?</h2>
            <p>&ldquo;{toDelete.title}&rdquo; goes to the bottom of the lake. For good.</p>
            <div className="actions">
              <button onClick={() => setToDelete(null)} autoFocus>Keep it afloat</button>
              <button className="danger" onClick={remove}>Scuttle it</button>
            </div>
        </Modal>
      )}
    </div>
  );
}
