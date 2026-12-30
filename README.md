# Storyboard Forge Backends

This repository contains the two backend services that power
Storyboard Forge's **🎬 Story Studio** and **✍️ Free Write** tools.

Both backends use the **Arena API** for AI understanding. You deploy
**each folder as a separate service** on a free Node host (Render,
Fly.io, Railway, Heroku) so each gets its own URL.

## What's in this repo

| Folder | Powers | Port | Purpose |
|---|---|---|---|
| `link-analyzer/` | 🎬 Story Studio | 8080 | Analyses YouTube links (art/video style, story structure) |
| `freewrite-analyzer/` | ✍️ Free Write | 8090 | Reads a story idea → real characters, scene, story draft, beats |

Each folder is a single `server.js` file with **zero dependencies**
(plus a minimal `package.json` that only provides the `start` script
`node server.js` and the Node ≥18 engine requirement).

## Quick setup

1. **Get an Arena API key** → https://platform.arena.ai/dashboard/keys
2. **Deploy each folder** as a separate service:
   - Point one service at `link-analyzer/`
   - Point a second service at `freewrite-analyzer/`
3. **Set the environment variable** on each service:
   ```
   ARENA_API_KEY = your-key-from-step-1
   PORT = 8080  (link-analyzer)  OR  8090 (freewrite-analyzer)
   ARENA_MODEL = arena-auto   (optional — this is the default)
   ```

   > **Model note:** both backends default to `arena-auto` (Arena's router
   > model, which picks a model your workspace is allowed to use). Direct
   > models such as `openai/gpt-4o-mini` can fail with
   > `organization_model_restricted` ("model not allowed for this workspace").
   > Only set `ARENA_MODEL` if your workspace allows a specific direct model.
   > To see exactly which models your key can call, open `GET /models` on
   > either deployed service (it proxies Arena's `GET /v1/models` server-side).
   > The health check (`GET /`) shows the model currently in use — if it
   > has no `model` field, that service is still running old code — check
   > the branch setting below and redeploy the latest `main` commit.
4. **Paste both URLs** into the 🔌 API Setup tab in Storyboard Forge.

## Deploy on Render — exact settings

Create **two** Web Services from this repo, one per folder:

| Setting | link-analyzer service | freewrite-analyzer service |
|---|---|---|
| **Branch** | `main` | `main` |
| **Root Directory** | `link-analyzer` | `freewrite-analyzer` |
| **Runtime** | Node | Node |
| **Build Command** | `npm install` | `npm install` |
| **Start Command** | `npm start` (or `node server.js`) | `npm start` (or `node server.js`) |
| **Env vars** | `ARENA_API_KEY` (required) | `ARENA_API_KEY` (required) |

- ⚠️ **Branch must be `main`** — not an `arena/…` branch. Deploy logs show
  the branch/commit checked out (e.g. `Checking out commit … in branch …`);
  if it isn't the latest `main` commit, you're deploying old code.
- **Do not set `PORT` on Render** — Render injects `PORT` automatically
  (e.g. `10000`); the 8080/8090 values are only local defaults.
- Leave `ARENA_MODEL` unset unless `GET /models` shows `arena-auto` is
  restricted for your key (then set it to an allowed model id).
- **Verify after deploy:** `GET /` on the service URL must return
  `"model":"arena-auto"` and a `models` endpoint. If the `model` field is
  missing, the service is still on old code → set Branch to `main`, then
  **Manual Deploy → Deploy latest commit**.

See each folder's own `README.md` for full details.
