# Grumpy Adam in Python

The same app as the Next.js one, written in Python: [FastAPI](https://fastapi.tiangolo.com) for the server,
[Jinja](https://jinja.palletsprojects.com) templates for the pages, and [htmx](https://htmx.org) to swap in new HTML
after each click. It uses the project's `prompt.md`, `sunny.md`, faces, stylesheet and `.env`, and the same database,
so both apps show the same chats.

| File | What it is |
| --- | --- |
| `captains.py` | Adam and Sunny: moods, rum, overboard, picking sides, the mutiny, the leaderboard, the model and the database |
| `auth.py` | Sign in with GitHub: the same cookie as the Next.js app |
| `app.py` | The addresses: the pages, the buttons, signing in |
| `templates/` | The pages: `app.html` is the whole app, sent again after each click |
| `static/` | htmx, a few lines of JavaScript for the windows, and a few lines of CSS |

## Start it

Your database and Ollama run as for the Next.js app (`docker compose up -d db`). Then, in this folder:

```bash
uv venv --python 3.13 .venv
uv pip install --python .venv/bin/python -r requirements.txt
.venv/bin/uvicorn app:app --port 8000
```

Open http://localhost:8000.

**Signing in:** the GitHub OAuth app knows only the callback on port 3000. Sign in on http://localhost:3000 (the
Next.js app): the cookie is the same and cookies on localhost do not care about the port, so you are signed in on
port 8000 too. Or start it with `AUTH_DISABLED=true LOCAL_USER=yourname` in front, for trying things out.

What it leaves out: the Next.js app asks for news every three seconds; this one shows what is new after your next click.
