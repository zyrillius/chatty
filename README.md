# Chatty

A small chat app: one page, one backend file, one database table. Built with Next.js, TypeScript and PostgreSQL.

It runs online at https://grumpy-adam.vercel.app

| File | What it is |
| --- | --- |
| `app/page.tsx` | The frontend: the page you see |
| `app/api/chat/route.ts` | The backend: saves the chats and asks the model |
| `prompt.md` | What the bot is and how it answers |
| `sunny.md` | Captain Sunny, his far too cheerful rival, who answers after him |
| `docker-compose.yml` | Starts the app and its database on your laptop, with Docker |
| `package.json` | The libraries, and the version of the app |
| `Dockerfile` | The recipe for the package |
| `.github/workflows/` | The pipeline: checks for a pull request |

## Settings

| Setting | Value |
| --- | --- |
| `DATABASE_URL` | The address of your database. Your host gives it to you |
| `LLM_BASE_URL` | Where the model runs. On your laptop: Ollama. Online: from your lecturer, without a slash at the end |
| `LLM_API_KEY` | On your laptop: any word. Online: the real key from your lecturer, only on your host, never in Git |
| `LLM_MODEL` | On your laptop: a model from `ollama ls`. Online: from your lecturer |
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
