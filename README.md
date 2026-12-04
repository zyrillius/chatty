# Chatty

A small chat app: one page, one backend file, one database table. Built with Next.js, TypeScript and PostgreSQL.

| File | What it is |
| --- | --- |
| `app/page.tsx` | The frontend: the page you see |
| `app/api/chat/route.ts` | The backend: saves the chats and asks the model |
| `prompt.md` | What the bot is and how it answers |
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
| `ACCESS_CODE` | A code that your group chooses. Everyone who wants to chat needs it |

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

Open http://localhost:3000. The access code is `change-me`. Stop the app with `Ctrl` + `C`, and before you change from one way to the other, also run `docker compose down`. Your chats stay.
