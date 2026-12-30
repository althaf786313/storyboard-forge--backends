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

Each folder is a single `server.js` file with **zero dependencies** —
no `npm install` needed.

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
   > has no `model` field, that service is still running old code and needs
   > a redeploy (on Render: Manual Deploy → Deploy latest commit).
4. **Paste both URLs** into the 🔌 API Setup tab in Storyboard Forge.

See each folder's own `README.md` for full details.
