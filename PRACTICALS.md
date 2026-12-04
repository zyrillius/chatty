# Practicals

In groups of three or four. One of you is the **owner** of the repository.

You have never done this before? Follow the steps below: GitHub, GitHub Actions and Vercel.
You have a favorite? Rewrite the app in another stack, or use another host or pipeline. The goals stay the same.

## Practical 1: From a folder to a repository

**Goal:** Your own chat app runs on a laptop in your group, its code is on GitHub, and main is locked.

**Why:** A team needs one shared place for its code, where no change gets in unseen.

1. **Get ready.** Choose a name for your group and tell your lecturer. Install what is missing: see "What you need" below. Then copy the folder `Practicals - Chat App` out of the course repository, for example to your desktop. Name it `chatty`.
2. **Find the parts.** Where is the frontend, the backend, the database, and the question to the model? The table in the [README](README.md) helps.
3. **Run it.** On one laptop with Docker, with your own Ollama as the model: see "Run it on your laptop" in the README. No key needed. No Docker? The README also shows a way without it.
4. **Make it yours.** A new name, a new logo, new colors: see "Make it yours" below.
5. **Put it on GitHub.** The owner creates the repository and pushes the code: see "Put it on GitHub" below. Then **Settings**, **Collaborators**: invite your teammates, and they accept. Look at your files on github.com: `.env` must **not** be there, this is where keys live. `.github` must be there, it holds the pipeline.
6. **Lock main.** The owner adds one rule: see "Lock main" below. From now on, every change needs a pull request and the approval of a teammate.

### What you need

| What | Who | How |
| --- | --- | --- |
| Docker Desktop* | One laptop per group | [docker.com](https://www.docker.com/products/docker-desktop/), about 600 MB. Start it once |
| Ollama | The same laptop | [ollama.com](https://ollama.com/download), then `ollama pull qwen3.5:0.8b` |
| Node.js 26 | The same laptop | [nodejs.org](https://nodejs.org). It brings npm. pnpm works too |
| Git | The owner | [git-scm.com](https://git-scm.com). Optional: [GitHub Desktop](https://desktop.github.com), Git with buttons and an easy sign-in |
| GitHub account | Everyone | [github.com](https://github.com) |

\* Docker is a big download. You do not have it, and you do not want to install it? Leave it out: the app also runs without Docker, with PGlite. See "No Docker at all" in the README.

Is it all there? Each line must print a version (`docker` only if you use it):

```bash
docker --version
ollama --version
node --version
git --version
```

On Windows, Docker needs WSL 2. No administrator rights? Use the way without Docker, or another laptop in your group.

### Make it yours

| What | Where |
| --- | --- |
| The name | `NAME` in `app/page.tsx`, and `title` in `app/layout.tsx` |
| The logo | `app/icon.svg`. Ask your AI assistant for a logo as SVG code and paste it in |
| The colors | The first lines of `app/globals.css` |
| The character | `prompt.md` |

With everything in Docker, start the app again to see your changes.

### Put it on GitHub

**With Git:** on github.com, **New repository**. Name it `chatty`, choose **Public**, add no files. Then, in a terminal in your folder, with your own name in the address:

```bash
git init -b main
git add .
git commit -m "First version"
git remote add origin https://github.com/YOUR-NAME/chatty.git
git push -u origin main
```

**With GitHub Desktop:** sign in. **File**, **Add Local Repository**, choose your folder. It is not a repository yet: click **create a repository** and leave the options as they are. Then **Publish repository**, and switch off **Keep this code private**.

Git asks for a password? GitHub does not accept your normal one here. Use GitHub Desktop.

### Lock main

Open `https://github.com/YOUR-NAME/chatty/settings/rules`, with your own name (or **Settings**, then **Rulesets** on the left). Click **New ruleset**, **New branch ruleset**. The page is long, but only four things matter:

| Where | What to set |
| --- | --- |
| **Ruleset Name** | `main` |
| **Enforcement status** | **Active**. It is off at first |
| **Target branches** | **Add target**, **Include default branch** |
| **Branch rules** | Tick **Require a pull request before merging**. Set **Required approvals** to **1** |

Leave the rest as it is. Click **Create** at the bottom.

The rule does not work? Your repository must be **Public**: on a private one, GitHub only offers this with a paid plan.
You work alone? Set **Required approvals** to **0**: nobody can approve their own pull request.

## Practical 2: Put it online

**Goal:** Your app is online, and other people can use it.

**Why:** An app on a laptop has only one user. A host runs it day and night.

1. **Choose a provider.** Vercel cannot reach your Ollama. Choose a provider below and take its key from the folder `API Keys` in the course repository.
2. **Import your repository.** The owner signs in at [vercel.com](https://vercel.com) with GitHub and imports the repository.
3. **Add the settings, then deploy.** Add four settings: `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` and a new, long `ACCESS_CODE`. They live on Vercel, never in Git. Deploy: the page is there, but the chat does not work yet. Why?
4. **Add a database.** Under **Storage**, create a free **Neon** database and connect it to your project. Deploy again: **Deployments**, the newest one, **⋯**, **Redeploy**.
5. **Open your app.** Ask a question, then send the address and the access code to another group.

Done? Tell your lecturer your stack, host, provider, minutes to live, and what was hard.

### The providers

Choose one. The keys are in the folder `API Keys` in the course repository.

| Provider | `LLM_BASE_URL` | `LLM_MODEL` to start with |
| --- | --- | --- |
| Infomaniak | `https://api.infomaniak.com/2/ai/106806/openai/v1` | `Qwen/Qwen3.8-27B-FP8` |
| Ollama Cloud | `https://ollama.com/v1` | `gpt-oss:120b` |
| Anthropic | `https://api.anthropic.com/v1` | `claude-sonnet-5-5` |
| Ollama on your laptop | `http://localhost:11434/v1` | `qwen3.5:0.8b` |

### Where you can trip up

| Where | What to do |
| --- | --- |
| Plan | **Hobby** at Vercel, **Free** at Neon |
| Project | Root directory `./` and the preset **Next.js** stay as they are |
| Settings | Do not import your `.env`: Vercel cannot reach your laptop |
| Database | **Managed Better Auth** and **Realtime** off |
| Connecting it | Branch boxes empty, **Custom Prefix** empty. Vercel then adds `DATABASE_URL` for you |
| Still an error? | A new setting only counts after a redeploy |
| A teammate's change does not go live? | Keep your repository public |

### Or use Render, for any other stack

1. Sign in at [render.com](https://render.com) with GitHub. **New**, **Postgres**, plan **Free**. Copy the **Internal Database URL**.
2. **New**, **Web Service**, your repository, language **Docker**, the same region as the database, instance type **Free**.
3. Add all five settings, then deploy. Open the address.

A free service sleeps after 15 minutes. The next visit then takes about a minute.

## Practical 3: Add a feature, and release it

**Goal:** Your app has a new feature, and version 1.1.0 is released.

**Why:** This is how a team changes an app that people already use.

**Split the work:** one builds, one reviews, one writes the release notes.

1. **Start a branch.** Main is locked, so you work on your own line. In your folder: `git switch -c feature/model-picker`. With GitHub Desktop: **Branch**, **New branch**.
2. **Make the model drop-down work.** The drop-down is already in the message box, but it only knows the one model from your settings, and the backend ignores the choice. Change `app/api/chat/route.ts`: ask the provider for all its models, and use the chosen one for the answer. The page asks the backend for news every three seconds, so get the list only once and keep it. Work on it with your AI assistant, and try it on your laptop first.
3. **Open a pull request.** Commit, push, then **Create pull request** on github.com. GitHub now tests your change by itself: is there a new version, and does the app build?
4. **Make the check green.** It is red on purpose: you forgot the version. Open the check and read the message. A new feature raises the middle number: change `1.0.0` to `1.1.0` in `package.json`. Commit to the same branch. The check runs again and turns green.
5. **Review, then merge.** A teammate opens **Files changed**, reads the change, then **Review changes**, **Approve**. Now **Merge pull request**. Watch it go live by itself.
6. **Publish the release.** Go to **Releases**, **Create a new release**. Under **Choose a tag**, type `v1.1.0` and create it. Click **Generate release notes**: GitHub lists your pull request. Rewrite it, so that your users understand what is new. Then **Publish release**. Your app is already online: the release gives this version a name and tells your users what is new. You then see it under **Releases**, on the right side of your repository's page.

### How to ask a provider for its models

All four providers work in the same way: `GET` on `LLM_BASE_URL` plus `/models`, with the header `Authorization: Bearer` and the key. The names are in `data`, each as `id`. Anthropic also wants the header `anthropic-version: 2023-06-01`. Not every model in a list can chat.

## Optional: build it in another stack

Give this project to your AI assistant and ask for the same app in Python, PHP, C# or any other stack. Keep the page
and its look, `prompt.md`, the five settings and the version. Adapt the `Dockerfile` and the pipeline.
