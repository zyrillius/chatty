// The whole frontend: the door that asks for the access code, the list of chats, and the chat itself.
"use client";

import { FormEvent, useEffect, useRef, useState } from "react";

const NAME = "Grumpy Adam"; // the bot's name

type Chat = { id: number; title: string; messages: { role: string; content: string; name?: string }[] };
type Data = { version: string; models: string[]; chats: Chat[] }; // the first model is the standard one

const Logo = ({ size }: { size: number }) => <img src="/icon.svg" width={size} height={size} alt="" />;

export default function Page() {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [data, setData] = useState<Data | null>(null);      // null: still at the door
  const [chatId, setChatId] = useState<number | null>(null); // null: a new chat. Comes from the address, for example /#12
  const [model, setModel] = useState("");                    // the model chosen in the drop-down
  const [draft, setDraft] = useState("");
  const [waiting, setWaiting] = useState("");                // the question that the model is answering
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => { if (localStorage.code) load(); }, []);   // the browser remembers the name and the code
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

  const saved = data?.chats.find((c) => c.id === chatId)?.messages ?? [];
  useEffect(() => { end.current?.scrollIntoView(); }, [saved.length, chatId, waiting]);

  async function api(method: string, body?: object) {
    const response = await fetch("/api/chat", { method, body: JSON.stringify(body), headers: { "X-Access-Code": localStorage.code } });
    if (!response.ok) throw new Error(await response.text());
    return response.json();
  }

  function enter(event: FormEvent) {
    event.preventDefault();
    localStorage.name = name;
    localStorage.code = code;
    setError("");
    load();
  }

  function leave() {
    delete localStorage.code;
    location.reload();
  }

  async function load() {
    try {
      const data: Data = await api("GET");
      setData(data);
      setModel((model) => model || data.models[0]);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    const message = draft.trim();
    if (!message || waiting) return;
    setError("");
    setDraft("");
    setWaiting(message);
    try {
      const chat: Chat = await api("POST", { id: chatId, name: localStorage.name, message, model });
      await load();
      location.hash = String(chat.id);
    } catch (e) {
      setDraft(message);
      setError((e as Error).message);
    }
    setWaiting("");
  }

  if (!data) {
    return (
      <form className="gate" onSubmit={enter}>
        <Logo size={72} />
        <h1>Hi, I&apos;m {NAME}</h1>
        <p>Who are you, and what is the access code?</p>
        {error && <p className="error">{error}</p>}
        <input placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} autoFocus required />
        <input type="password" placeholder="Access code" value={code} onChange={(e) => setCode(e.target.value)} required />
        <button className="primary">Let&apos;s go</button>
      </form>
    );
  }

  const messages = waiting ? [...saved, { role: "user", name: localStorage.name, content: waiting }] : saved;

  return (
    <div className="app">
      <aside>
        <div className="brand"><Logo size={30} /> {NAME}</div>
        <button className="new" disabled={!!waiting} onClick={() => { location.hash = ""; }}><span>+</span> New chat</button>
        <nav>
          {data.chats.map((c) => (
            <button key={c.id} className={c.id === chatId ? "active" : ""} disabled={!!waiting} onClick={() => { location.hash = String(c.id); }}>{c.title}</button>
          ))}
        </nav>
        <footer>{localStorage.name} · <button onClick={leave}>Log out</button><br />Version {data.version}</footer>
      </aside>
      <main className={messages.length ? "" : "start"}>
        <div className="messages">
          {messages.length === 0 && <div className="hello"><Logo size={64} /><h1>What can I help you with?</h1></div>}
          {messages.map((m, i) => (
            <div key={i} className={`message ${m.role}`}>
              {m.role === "assistant" && <div className="face">{i === messages.length - 1 && <Logo size={28} />}</div>}
              <div className="text"><small>{m.role === "assistant" ? NAME : m.name}</small>{m.content}</div>
            </div>
          ))}
          {waiting && <div className="message assistant"><div className="face"><Logo size={28} /></div><div className="text"><small>{NAME}</small><div className="dots"><i /><i /><i /></div></div></div>}
          <div ref={end} />
        </div>
        {error && <p className="error">{error}</p>}
        <form className="ask" onSubmit={send}>
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={`Message ${NAME}`} autoFocus />
          <select value={model} onChange={(e) => setModel(e.target.value)} aria-label="Model">
            {data.models.map((m) => <option key={m}>{m}</option>)}
          </select>
          <button disabled={!draft.trim() || !!waiting} aria-label="Send">↑</button>
        </form>
      </main>
    </div>
  );
}
