# Grumpy Adam

A chat with Grumpy Adam, an old sailor who knows everything about sailing and weather and is rude about it, and Captain Sunny, his far too cheerful rival. One page, one backend file, one database table. Built with Next.js, TypeScript and PostgreSQL.

It runs online at https://grumpy-adam.vercel.app

## What it does

- **Two captains.** Adam answers first: the insult, then the correct answer. Then Captain Sunny types his reply, shocked by Adam and full of sunshine. Under the newest answer, pick a side: **⚓ Adam** or **☀️ Sunny**.
- **Adam's mood.** A barometer shows it, from ☀️ Fair winds to ⛈ Storm. Silly questions push it up, good sailing questions bring it down, and so does siding with Adam. Siding with Sunny makes it worse. The worse his mood, the shorter and ruder he gets, and in a gale the chat rolls.
- **Faces that show it.** Adam goes red in a gale, steams in a storm, and looks tipsy after the rum. Sunny sweats when Adam is angry.
- **Man overboard.** In a storm, Adam throws silly questions overboard without answering, and that calms him down a step. Anything else, like an insult or a joke, he answers, shouting.
- **Adam mutters.** The angrier he is, the more often he snaps back at Sunny's answer, in a small grey line.
- **Mutiny.** Side with Sunny three times in a row and Sunny takes the helm: he answers first, and Adam mutters from below deck. Only a rum gets Adam back to the helm.
- **Bribe the captain.** Once per chat, give him a 🥃 rum: his mood drops a step.
- **🏆 Leaderboard.** Who made Adam angriest in the last 7 days, and who calmed him down most.
- **Starter questions** for a new chat, **a choice of model** next to the message box, and **deleting** a chat with 🗑. It works on a phone too.

## The files

| File | What it is |
| --- | --- |
| `app/page.tsx` | The frontend: the page you see |
| `app/api/chat/route.ts` | The backend: saves the chats, asks the model for both captains, keeps Adam's mood, and counts the leaderboard |
| `app/api/login/`, `app/api/logout/`, `lib/auth.ts` | Sign in with GitHub |
| `prompt.md` | Grumpy Adam: who he is and how he answers |
| `sunny.md` | Captain Sunny: who he is and how he answers |
| `app/icon.svg`, `public/*.svg` | The captains' faces: Adam in every mood, and Sunny |
| `docker-compose.yml` | Starts the app and its database on your laptop, with Docker |
| `package.json` | The libraries, and the version of the app |
| `Dockerfile` | The recipe for the package |
| `.github/workflows/` | The pipeline: the checks for a pull request, and Claude's review |
| `python/` | The same app in Python (FastAPI and htmx), for your laptop. It shares the prompts, the faces and the database. See `python/README.md` |

## Settings

| Setting | Value |
| --- | --- |
| `DATABASE_URL` | The address of your database. Your host gives it to you |
| `LLM_BASE_URL` | Where the model runs. On your laptop: Ollama. Online: from your lecturer, without a slash at the end |
| `LLM_API_KEY` | On your laptop: any word. Online: the real key from your lecturer, only on your host, never in Git |
| `LLM_MODEL` | The standard model, first in the drop-down. On your laptop: a model from `ollama ls`. Online: from your lecturer. The drop-down also lists the provider's other models, without the ones whose name says they cannot chat (like `embed`, `tts` or `whisper`): a rough filter, so now and then one slips through. Does the provider not answer? Then it shows only this one. Very small models, like `qwen3.5:0.8b`, ramble: for good jokes, choose a bigger one |
| `LLM_MODELS` | Optional. Only these models in the drop-down, separated by commas, like `qwen/qwen3.8-27b`. Useful with a provider that offers hundreds of models, like OpenRouter. Not set: the provider's whole list |
| `AUTH_GITHUB_ID` | The Client ID of your GitHub OAuth app. One app for your laptop, one for your host: the callback address differs |
| `AUTH_GITHUB_SECRET` | The client secret of that OAuth app. Never in Git |
| `AUTH_SECRET` | A long random value that signs the login cookie: `openssl rand -base64 32`. Never in Git |
| `ALLOWED_USERS` | The GitHub names that may sign in, separated by commas, for example `zyrillius,jbaettig`. Or `*`: everyone with a GitHub account |

## Sign in with GitHub

Everybody signs in with GitHub and sees only their own chats. Only the names in `ALLOWED_USERS` get in, or everyone if it is `*`. Careful with `*`: every answer uses your model key, so anyone who finds your app can use it up.

Create an OAuth app on github.com: **Settings**, **Developer settings**, **OAuth Apps**, **New OAuth App**. The callback address is your app's address plus `/api/login/callback`:

| Where | Homepage URL | Authorization callback URL |
| --- | --- | --- |
| Your laptop | `http://localhost:3000` | `http://localhost:3000/api/login/callback` |
| Online | `https://grumpy-adam.vercel.app` | `https://grumpy-adam.vercel.app/api/login/callback` |

GitHub allows one callback address per app, so make one app for each. Preview addresses on Vercel cannot sign in.

## Run it on your laptop

[Ollama](https://ollama.com/download) must be running. For the first two ways, [Docker Desktop](https://www.docker.com/products/docker-desktop/) too.

Open a terminal in this folder. Get the model and make your `.env`:

```bash
ollama pull qwen3.5:0.8b
cp .env.example .env
```

**Everything in Docker:** the app and its database.

```bash
docker compose up --build
```

**Only the database in Docker:** the app runs directly on your laptop. You see your changes right away.

```bash
docker compose up -d db
npm install
npm run dev
```

You have pnpm? Then `pnpm install` and `pnpm dev`.

**No Docker at all:** Docker is a big download. You do not have it? Then the database runs inside the project, with [PGlite](https://pglite.dev). There is nothing more to install.

```bash
npm install
npm run dev:pglite
```

Your chats are kept in the folder `.data`. Start it only once at a time. When you stop it, it may print an error: that is fine.

Open http://localhost:3000 and sign in with GitHub. Stop the app with `Ctrl` + `C`, and before you change from one way to the other, also run `docker compose down`. Your chats stay.

## Change it

`main` is locked: every change goes through a pull request.

1. **A branch:** `git switch -c feature/your-idea`.
2. **A new version** in `package.json`: a new feature raises the middle number (`2.14.1` to `2.15.0`), a fix the last one (`2.14.1` to `2.14.2`). A change only to `.github/` or to `.md` files needs none.
3. **A pull request.** GitHub checks that there is a new version and that the app builds, and Claude reviews it.
4. **Merge** after a teammate approved it. The owner of the repository may merge without an approval (admin bypass in the ruleset). Vercel puts `main` online by itself.
5. **A release**, if the version changed: under **Releases**, tag `v` plus the version, and a few lines on what is new for the people who use it.
