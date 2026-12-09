"""Grumpy Adam in Python: the whole app, pages included. Start it with: .venv/bin/uvicorn app:app --port 8000

The server writes every page as HTML (templates/). htmx, a small library, sends the clicks and swaps the new HTML in,
so Adam's answer comes first and Sunny's after it, without reloading the page and without JavaScript of our own.
The look, the faces and the prompts are the same files as the Next.js app's.
"""

import json
import os
from contextlib import asynccontextmanager
import random
import time
from pathlib import Path
from urllib.parse import urlencode

import httpx
from fastapi import FastAPI, Form, Request
from fastapi.responses import FileResponse, HTMLResponse, RedirectResponse, Response
from fastapi.templating import Jinja2Templates

import auth
import captains as c

HERE = Path(__file__).resolve().parent


def load_env(file: Path):
    """The settings from the project's .env, unless they are already set."""
    if not file.exists():
        return
    for line in file.read_text().splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            key, value = line.split("=", 1)
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


load_env(c.ROOT / ".env")
VERSION = json.loads((c.ROOT / "package.json").read_text())["version"]

@asynccontextmanager
async def lifespan(_app):
    c.prepare_database()  # the table, if it is not there yet
    yield


app = FastAPI(title="Grumpy Adam", lifespan=lifespan)
templates = Jinja2Templates(directory=HERE / "templates")

# A new chat offers three of these, picked at random: one click, and Adam is already annoyed
STARTERS = [
    "Is a boat a car for water?", "Can I sail with an umbrella?", "What's the pointy end of the boat called?",
    "Do fish get seasick?", "Why can't I park my boat on the lake?", "Is wind just the lake breathing?",
    "Can I steer with my feet?", "How many horsepower does a sail have?", "Is it dangerous to sail when it's sunny?",
    "Do I need a driving licence for a pedalo?",
]
MOOD_LABELS = ["", "☀️ Fair winds", "🌤 Light breeze", "⛅ Choppy", "🌧 Gale", "⛈ Storm"]
ADAM_FACES = ["", "/adam-fair.svg", "/icon.svg", "/icon.svg", "/adam-gale.svg", "/adam-storm.svg"]


@app.middleware("http")
async def log(request: Request, call_next):
    """One log line per request, like the Next.js app."""
    started = time.time()
    response = await call_next(request)
    if not request.url.path.endswith((".svg", ".css", ".js")):
        user = auth.signed_in_user(request.cookies.get(auth.SESSION)) or "-"
        print(f"{c.now()} {request.method} {request.url.path} user={user} status={response.status_code} duration_ms={int((time.time() - started) * 1000)}")
    return response


# ---------- What the page shows ----------

def face_of(messages: list, i: int) -> str:
    """The captains' faces show Adam's mood at that moment."""
    m = messages[i]
    before = messages[i - 1] if i > 0 else {}
    if m.get("captain") == "sunny":
        return "/sunny-nervous.svg" if (before.get("mood") or 2) >= 4 else "/sunny.svg"
    if m.get("overboard"):
        return "/adam-storm.svg"
    if m.get("jab"):
        return ADAM_FACES[c.mood_of(messages[:i])]
    if before.get("rum"):
        return "/adam-rum.svg"
    return ADAM_FACES[m.get("mood") or 2]


def bubbles(messages: list, mutiny: bool, sinking: int | None) -> list:
    """Each message, ready for the template: classes, face, name and text."""
    shown = []
    for i, m in enumerate(messages):
        classes = ["message", m["role"]]
        if m.get("rum"):
            classes.append("rum")
        if m.get("captain") == "sunny":
            classes.append("sunny")
        if m.get("jab"):
            classes += ["jab", "last"] if i == len(messages) - 1 else ["jab"]
        if m["role"] == "user":
            label = m.get("name")
        elif m.get("captain") == "sunny":
            label = "Captain Sunny"
        elif m.get("jab"):
            label = "Grumpy Adam · " + ("below deck" if mutiny else "muttering")
        else:
            label = "Grumpy Adam"
        verdict = {"sunny": "☀️ You sided with Sunny. Adam is furious", "adam": "⚓ You sided with Adam. He almost smiled"}.get(m.get("vote"))
        overboard = "sinking" if m["role"] == "user" and m.get("overboard") and i == sinking else "sunk" if m["role"] == "user" and m.get("overboard") else None
        shown.append({
            "classes": " ".join(classes), "face": face_of(messages, i) if m["role"] == "assistant" else None,
            "label": label, "content": m["content"], "verdict": verdict, "overboard": overboard,
        })
    return shown


def page(request: Request, user: str, chat_id: int | None, *, model: str | None = None, pending: str = "",
         next_step: dict | None = None, error: str = "", draft: str = "", sinking: int | None = None, push: str = "") -> Response:
    """The whole app for this user, with one chat open. next_step: what htmx asks for right after it is shown."""
    chats = [{**chat, "messages": [c.shown(m) for m in chat["messages"]]} for chat in c.my_chats(user)]
    chat = next((x for x in chats if x["id"] == chat_id), None)
    saved = chat["messages"] if chat else []
    mutiny = c.mutiny_of(saved)
    mood = c.mood_of(saved)
    busy = bool(next_step)
    models = c.list_models()
    context = {
        "request": request, "user": user, "version": VERSION, "chats": chats, "chat": chat, "models": models,
        "model": c.chosen_model(model), "mood": mood, "mood_label": MOOD_LABELS[mood], "mutiny": mutiny, "busy": busy,
        "messages": bubbles(saved, mutiny, sinking), "empty": not saved and not pending,
        "pending": pending, "pending_rum": pending == c.RUM, "sunny_at_helm": mutiny and pending and pending != c.RUM,
        "adam_face": ADAM_FACES[mood], "next_step": next_step, "error": error, "draft": draft,
        "had_rum": any(m.get("rum") for m in saved) and not mutiny,
        "can_pick": not busy and c.can_pick(saved),
        "sunny_retry": not busy and chat is not None and c.sunny_can_answer(saved),
        "starters": random.sample(STARTERS, 3),
    }
    partial = request.headers.get("HX-Request") == "true"
    response = templates.TemplateResponse(request, "app.html" if partial else "page.html", context)
    if push:
        response.headers["HX-Push-Url"] = push
    return response


def who(request: Request) -> str | None:
    return auth.signed_in_user(request.cookies.get(auth.SESSION))


def door(request: Request, error: str = "") -> Response:
    if request.headers.get("HX-Request") == "true":  # signed out in the meantime: back to the door
        return Response(headers={"HX-Redirect": "/"})
    return templates.TemplateResponse(request, "gate.html", {"request": request, "error": error})


def chat_number(value: str | None) -> int | None:
    return int(value) if value and value.isdigit() else None


# ---------- Pages ----------

@app.get("/", response_class=HTMLResponse)
def home(request: Request, error: str = "", lost: str = ""):
    user = who(request)
    if not user:
        return door(request, error)
    return page(request, user, None, error="That's not your boat, or it sank already. Here's a new one." if lost else error)


@app.get("/chat/{chat_id}", response_class=HTMLResponse)
def open_chat(request: Request, chat_id: int):
    user = who(request)
    if not user:
        return door(request)
    if not any(x["id"] == chat_id for x in c.my_chats(user)):
        return RedirectResponse("/?lost=1", status_code=303)
    return page(request, user, chat_id)


# ---------- What the buttons do ----------
# Asking takes two steps, so that your message shows at once and Adam's answer follows: /ask shows it with Adam's
# little boat, and the page then asks /answer, which waits for the model. After Adam, /sunny does the same for Sunny.

@app.post("/ask", response_class=HTMLResponse)
def ask(request: Request, message: str = Form(""), chat: str = Form(""), model: str = Form("")):
    user = who(request)
    if not user:
        return door(request)
    message, chat_id = message.strip(), chat_number(chat)
    if not message:
        return page(request, user, chat_id, model=model)
    return page(request, user, chat_id, model=model, pending=message,
                next_step={"url": "/answer", "values": {"chat": chat or "", "message": message}})


@app.post("/rum", response_class=HTMLResponse)
def rum(request: Request, chat: str = Form(""), model: str = Form("")):
    user = who(request)
    if not user:
        return door(request)
    return page(request, user, chat_number(chat), model=model, pending=c.RUM,
                next_step={"url": "/answer", "values": {"chat": chat, "rum": "yes"}})


@app.post("/answer", response_class=HTMLResponse)
def answer(request: Request, message: str = Form(""), chat: str = Form(""), model: str = Form(""), rum: str = Form("")):
    user = who(request)
    if not user:
        return door(request)
    chat_id = chat_number(chat)
    try:
        saved = c.ask(chat_id, user, c.chosen_model(model), message=message, rum=rum == "yes")
    except c.Trouble as trouble:
        return page(request, user, chat_id, model=model, error=str(trouble), draft=message)
    messages = saved["messages"]
    sinking = len(messages) - 2 if messages[-1].get("overboard") else None  # Adam threw it overboard: let it sink
    sunny_next = c.sunny_can_answer(messages) and not c.mutiny_of(messages)
    return page(request, user, saved["id"], model=model, sinking=sinking, push=f"/chat/{saved['id']}" if not chat_id else "",
                next_step={"url": "/sunny", "values": {"chat": str(saved["id"])}} if sunny_next else None)


@app.post("/sunny", response_class=HTMLResponse)
def sunny(request: Request, chat: str = Form(""), model: str = Form("")):
    user = who(request)
    if not user:
        return door(request)
    chat_id = chat_number(chat)
    try:
        c.sunny_speaks(chat_id, user, c.chosen_model(model))
    except c.Trouble as trouble:  # Adam's answer is saved: only Sunny's is missing, and he can try again
        return page(request, user, chat_id, model=model, error=str(trouble))
    return page(request, user, chat_id, model=model)


@app.post("/vote", response_class=HTMLResponse)
def vote(request: Request, chat: str = Form(""), side: str = Form(""), model: str = Form("")):
    user = who(request)
    if not user:
        return door(request)
    chat_id = chat_number(chat)
    try:
        c.pick_side(chat_id, user, side)
    except c.Trouble as trouble:
        return page(request, user, chat_id, model=model, error=str(trouble))
    return page(request, user, chat_id, model=model)


@app.post("/delete", response_class=HTMLResponse)
def scuttle(request: Request, chat: str = Form(""), open_chat: str = Form(""), model: str = Form("")):
    user = who(request)
    if not user:
        return door(request)
    chat_id, still_open = chat_number(chat), chat_number(open_chat)
    try:
        c.delete(chat_id, user)
    except c.Trouble as trouble:
        return page(request, user, still_open, model=model, error=str(trouble))
    if still_open == chat_id:  # the open chat sank: a new one instead
        return page(request, user, None, model=model, push="/")
    return page(request, user, still_open, model=model)


@app.get("/leaderboard", response_class=HTMLResponse)
def board(request: Request):
    user = who(request)
    if not user:
        return door(request)
    return templates.TemplateResponse(request, "board.html", {"request": request, "user": user, "board": c.leaderboard()})


# ---------- Signing in with GitHub: the same addresses as the Next.js app ----------

def cookie(response: Response, request: Request, name: str, value: str, max_age: int):
    response.set_cookie(name, value, max_age=max_age, path="/", httponly=True, samesite="lax", secure=request.url.scheme == "https")


@app.get("/api/login")
def login(request: Request):
    state = auth.random_state()
    github = "https://github.com/login/oauth/authorize?" + urlencode({
        "client_id": c.setting("AUTH_GITHUB_ID"), "redirect_uri": str(request.url_for("callback")),
        "state": state, "allow_signup": "false",
    })
    response = RedirectResponse(github, status_code=302)
    cookie(response, request, auth.STATE, state, 600)
    return response


@app.get("/api/login/callback", name="callback")
def callback(request: Request, code: str = "", state: str = ""):
    def back(error: str = "", session: str = ""):
        response = RedirectResponse("/?" + urlencode({"error": error}) if error else "/", status_code=302)
        cookie(response, request, auth.STATE, "", 0)
        if session:
            cookie(response, request, auth.SESSION, session, auth.DAYS * 24 * 60 * 60)
        return response

    if not code or not state or state != request.cookies.get(auth.STATE):
        return back("The sign-in took a wrong turn. Please try again.")
    token = httpx.post("https://github.com/login/oauth/access_token", headers={"Accept": "application/json"}, json={
        "client_id": c.setting("AUTH_GITHUB_ID"), "client_secret": c.setting("AUTH_GITHUB_SECRET"),
        "code": code, "redirect_uri": str(request.url_for("callback")),
    }, timeout=15).json()
    if not token.get("access_token"):
        return back("GitHub did not confirm the sign-in.")
    login_name = httpx.get("https://api.github.com/user", headers={"Authorization": f"Bearer {token['access_token']}", "User-Agent": "chatty"}, timeout=15).json()["login"]
    print(f"{c.now()} sign-in {login_name} allowed={auth.is_allowed(login_name)}")
    if not auth.is_allowed(login_name):
        return back(f"{login_name} is not on the list. Ask the owner to add you.")
    return back(session=auth.session_cookie(login_name))


@app.post("/api/logout")
def logout(request: Request):
    response = RedirectResponse("/", status_code=303)
    cookie(response, request, auth.SESSION, "", 0)
    return response


# ---------- The same pictures and stylesheet as the Next.js app, and htmx ----------

FILES = {"/globals.css": c.ROOT / "app" / "globals.css", "/icon.svg": c.ROOT / "app" / "icon.svg",
         "/python.css": HERE / "static" / "python.css", "/htmx.min.js": HERE / "static" / "htmx.min.js",
         "/python.js": HERE / "static" / "python.js"}


@app.get("/{name}")
def files(name: str):
    path = FILES.get(f"/{name}") or (c.ROOT / "public" / name if name.endswith(".svg") and "/" not in name else None)
    if not path or not path.exists():
        return Response("Not found", status_code=404)
    return FileResponse(path, headers={"Cache-Control": "no-cache"})
