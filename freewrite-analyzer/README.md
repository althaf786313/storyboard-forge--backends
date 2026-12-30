# Free Write Analyzer — LLM-backed Free Write backend

The understanding engine for Storyboard Forge's **✍️ Free Write**. Instead of
regex/keyword guessing, it sends your story idea to an AI model that truly
understands it and returns structured data: real characters with roles, the
actual scene, a fitting art style, tone, genre, a written story draft, and — most
importantly — **story-specific beats** derived from your actual story (not a
generic template).

This lets Free Write render a storyboard that reflects *your* story, not a
fixed arc template with names swapped in.

## What it does

`POST /analyze` receives:

```json
{ "idea": "your story text...", "parts": 6, "tone": "optional tone override" }
```

Returns structured JSON:

```json
{
  "title": "...",
  "characters": [{ "name": "...", "role": "protagonist" }],
  "protagonist": "...",
  "antagonist": "...",
  "scene": "...",
  "style": "...",
  "tone": "...",
  "genre": "...",
  "storyDraft": "...",
  "beats": ["beat 1", "beat 2", "... up to 9*parts ..."]
}
```

The `beats` array is a flat list of concrete visual beats for the whole story —
the website chunks them into groups of 9 (one 9-panel storyboard part each).

## Run

```bash
ARENA_API_KEY="sk-..." PORT=8090 node server.js
```

- Requires **Node 18+** (uses global `fetch`).
- No dependencies — zero-dep, single file.
- The Arena API key stays **server-side** in `ARENA_API_KEY`; the browser never
  sees it.
- The model defaults to `arena-auto` (Arena's router model). Only set
  `ARENA_MODEL` if your workspace allows a specific direct model — direct
  models like `openai/gpt-4o-mini` can fail with
  `organization_model_restricted` ("model not allowed for this workspace").

## Health check

```bash
curl http://localhost:8090/
```

Returns `{ status: "ok", apiKey: "configured" | "NOT SET", model: "arena-auto", ... }`.

## Which models can my key call?

Open `GET /models` on the deployed service. It proxies Arena's
`GET /v1/models` and returns `{ configuredModel, count, models: [{ id, ... }] }` —
the exact list your key is allowed to use. If `/analyze` fails with
`organization_model_restricted`, set `ARENA_MODEL` to one of those ids.

## Deploy

Same pattern as `link-analyzer`: deploy this folder on any Node host (Render,
Heroku, Fly.io, a VPS, etc.), set `ARENA_API_KEY`, then paste the deployed URL
into the website's **✍️ Free Write** → **Free Write Analyzer URL** field.

Exact Render settings: **Branch** `main` (not an `arena/…` branch),
**Root Directory** `freewrite-analyzer`, **Build Command** `npm install`,
**Start Command** `npm start` (or `node server.js`). Do not set `PORT` on
Render (it is injected automatically; 8090 is the local default). After
deploying, `GET /` must show `"model":"arena-auto"` — if it doesn't, the
service is on old code: set Branch to `main` and Manual Deploy → Deploy
latest commit.

## If no key / no URL is set

The website automatically falls back to its **local heuristic parser** (improved
regex + keyword matching), so Free Write still works without this backend — just
not with the full LLM understanding or story-specific beats.
