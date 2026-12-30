# Storyboard Forge Backends

This repository contains the three backend services that power
Storyboard Forge's **🎬 Story Studio**, **✍️ Free Write** and
**🖼️ Image Studio** (image generation) tools.

All backends use the **Arena API**. You deploy
**each folder as a separate service** on a free Node host (Render,
Fly.io, Railway, Heroku) so each gets its own URL.

## What's in this repo

| Folder | Powers | Port (local) | Purpose |
|---|---|---|---|
| `link-analyzer/` | 🎬 Story Studio | 8080 | Analyses YouTube links (art/video style, story structure) |
| `freewrite-analyzer/` | ✍️ Free Write | 8090 | Reads a story idea → real characters, scene, story draft, beats |
| `arena-proxy/` | 🖼️ Image Studio | 8080 | CORS-friendly relay for Arena image generation (`POST /v1/images/generations`); the website sends no API key — the proxy injects it server-side and forwards the client-chosen model as-is |

Each folder is a single `server.js` file with **zero dependencies**
(plus a minimal `package.json` that only provides the `start` script
`node server.js` and the Node ≥18 engine requirement).

## Quick setup

1. **Get an Arena API key** → https://platform.arena.ai/dashboard/keys
2. **Deploy each folder** as a separate service:
   - Point one service at `link-analyzer/`
   - Point a second service at `freewrite-analyzer/`
   - Point a third service at `arena-proxy/`
3. **Set the environment variable** on each service:
   ```
   ARENA_API_KEY = your-key-from-step-1
   PORT = 8080  (link-analyzer / arena-proxy)  OR  8090 (freewrite-analyzer)
   ARENA_MODEL = arena-auto   (optional — link/freewrite default; arena-proxy forwards the model sent by the website)
   ```

   > **Model note:** link-analyzer and freewrite-analyzer default to `arena-auto` (Arena's router
   > model, which picks a model your workspace is allowed to use); arena-proxy forwards
   > whatever model the website sends. Direct
   > models such as `openai/gpt-4o-mini` can fail with
   > `organization_model_restricted` ("model not allowed for this workspace").
   > Only set `ARENA_MODEL` if your workspace allows a specific direct model.
   > To see exactly which models your key can call, open `GET /models` on
   > a deployed link-analyzer/freewrite-analyzer service (it proxies Arena's
   > `GET /v1/models` server-side). Their health check (`GET /`) shows the
   > model currently in use — if it has no `model` field, that service is
   > still running old code — check the branch setting below and redeploy
   > the latest `main` commit. (arena-proxy's health check has no `model`
   > field by design — it forwards the client-chosen model.)
4. **Paste the URLs** into the 🔌 API Setup tab in Storyboard Forge. For
   arena-proxy, use `<its-url>/v1` as the Image Studio **Base URL** and
   leave the website's API key field empty (the proxy holds the key).

## Deploy on Render — exact settings

Create **three** Web Services from this repo, one per folder:

| Setting | link-analyzer service | freewrite-analyzer service | arena-proxy service |
|---|---|---|---|
| **Branch** | `main` | `main` | `main` |
| **Root Directory** | `link-analyzer` | `freewrite-analyzer` | `arena-proxy` |
| **Runtime** | Node | Node | Node |
| **Build Command** | `npm install` | `npm install` | `npm install` |
| **Start Command** | `npm start` (or `node server.js`) | `npm start` (or `node server.js`) | `npm start` (or `node server.js`) |
| **Env vars** | `ARENA_API_KEY` (required) | `ARENA_API_KEY` (required) | `ARENA_API_KEY` (required) |

- ⚠️ **Branch must be `main`** — not an `arena/…` branch. Deploy logs show
  the branch/commit checked out (e.g. `Checking out commit … in branch …`);
  if it isn't the latest `main` commit, you're deploying old code.
- **Do not set `PORT` on Render** — Render injects `PORT` automatically
  (e.g. `10000`); the 8080/8090 values are only local defaults.
- Leave `ARENA_MODEL` unset unless `GET /models` on a link/freewrite service
  shows `arena-auto` is restricted for your key (then set it to an allowed
  model id). arena-proxy ignores `ARENA_MODEL` — the website chooses the
  image model per request.
- **Verify after deploy:** `GET /` on a link/freewrite service URL must
  return `"model":"arena-auto"` and a `models` endpoint; on arena-proxy it
  must return `"service":"storyboard-forge arena-proxy"` with
  `"apiKey":"configured"`. If a link/freewrite `model` field is missing,
  that service is still on old code → set Branch to `main`, then
  **Manual Deploy → Deploy latest commit**.

See each folder's own `README.md` for full details.
