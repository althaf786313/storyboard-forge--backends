# Story Studio — Link Analyzer Backend

A single-file, **zero-dependency** Node service that powers the **🎬 Story Studio** tab of Storyboard Forge. It analyses a YouTube link and returns a structured story analysis the website uses to generate storyboard prompts.

## What it does

1. **Receives** a YouTube URL from the website (`POST /analyze`).
2. **Fetches the video metadata** (title, author, thumbnail) via YouTube's oEmbed endpoint.
3. **Fetches the transcript** by scraping the watch page's caption tracks (English track preferred, falls back to the first available).
4. **Calls the Arena chat API** (OpenAI-compatible) and asks the model to return a structured JSON analysis:
   - `storySummary` — the video's story concept
   - `artStyle` — the visual art style, extracted **verbatim** from the source
   - `videoStyle` — the video/cinematic style descriptor
   - `genre`, `characters`, `themes`, `tone`
   - `concepts` — **3 original story concepts** in the same genre & style
5. **Returns** the analysis to the website with CORS headers.

The Arena API key stays server-side in the `ARENA_API_KEY` environment variable — **never sent to the browser**.

## Requirements

- **Node.js 18+** (uses the global `fetch`)
- An **Arena API key** (get one at [platform.arena.ai → Keys](https://platform.arena.ai/dashboard/keys))

## Run locally

```bash
ARENA_API_KEY="sk-your-key" PORT=8080 node server.js
```

Then test:

```bash
curl http://localhost:8080/                              # health check
curl -X POST http://localhost:8080/analyze \
  -H "Content-Type: application/json" \
  -d '{"url":"https://youtu.be/9AME0-JP47U"}'
```

## Deploy (Render / Railway / Fly.io / any VPS)

1. Create a Node Web Service from this repo with these settings:
   - **Branch:** `main` (⚠️ not an `arena/…` branch — deploy logs show the branch/commit checked out; a wrong branch silently deploys old code)
   - **Root Directory:** `link-analyzer`
   - **Build Command:** `npm install` (zero dependencies — this is effectively a no-op)
   - **Start Command:** `npm start` (or equivalently `node server.js`; both work via the included `package.json`)
2. Set the **`ARENA_API_KEY`** environment variable to your Arena key. Do **not** set `PORT` on Render — Render injects it automatically (e.g. `10000`); `8080` is only the local default. The model defaults to `arena-auto` (Arena's router); only set **`ARENA_MODEL`** if `GET /models` shows `arena-auto` is restricted for your workspace — direct models like `openai/gpt-4o-mini` can fail with `organization_model_restricted` on restricted workspaces.
3. Deploy. You get a public URL like `https://your-link-analyzer.onrender.com`.
4. Verify: `GET /` must return `"model":"arena-auto"` and a `models` endpoint. If the `model` field is missing, you're running old code → set Branch to `main`, then **Manual Deploy → Deploy latest commit**.
5. Paste that URL into the **Link Analyzer URL** field in the website's Story Studio tab.

## API

### `GET /` (health)
Returns service status, whether the API key is configured, and the model in use (`model`, default `arena-auto`).

### `GET /models`
Returns `{ configuredModel, count, models: [{ id, ... }] }` — the exact list of models this API key is allowed to call (proxies Arena's `GET /v1/models`). If `/analyze` fails with `organization_model_restricted`, pick an `id` from this list and set it as the `ARENA_MODEL` env var. Only model ids are returned; the key never leaves the server.

### `POST /analyze`
**Request:**
```json
{ "url": "https://youtu.be/VIDEO_ID" }
```
**Response (200):**
```json
{
  "videoId": "VIDEO_ID",
  "title": "Video title",
  "author": "Channel name",
  "thumbnail": "https://...",
  "transcriptAvailable": true,
  "analysis": {
    "storySummary": "...",
    "artStyle": "...",
    "videoStyle": "...",
    "genre": "...",
    "characters": ["..."],
    "themes": ["..."],
    "tone": "...",
    "concepts": [
      { "title": "...", "summary": "...", "tone": "...", "scene": "..." }
    ]
  }
}
```

**Error responses:**
- `400 invalid_url` — could not extract a YouTube video ID
- `500 no_api_key` — `ARENA_API_KEY` not set
- `502 arena_error` / `arena_bad_json` — Arena API call failed (if the message says `organization_model_restricted`, the configured model isn't allowed for your workspace — check `GET /models` and set `ARENA_MODEL` to an allowed id)

## Security notes

- The key is read from the environment only and attached to the upstream Arena request. It is **not** stored, logged, or forwarded to the browser.
- Transcripts are fetched server-side and sent to Arena for analysis — this is the intended pipeline.
- The service binds to `0.0.0.0` so it can be reached through the platform's proxy.

## How it fits with the website

The website's **🎬 Story Studio** tab:
1. Takes the analyzer URL + a YouTube link → calls `POST /analyze`
2. Shows the analysis (title, genre, art/video style, tone, story summary)
3. Renders the 3 concept cards → user picks one
4. User picks a duration (10 / 15 / 20 min) + optional tone override
5. Website generates **unlimited locked-continuity storyboard prompts** (10-sec clips × duration), each in the **exact art & video style** extracted from the source, with Panel 9 of each clip chaining to Panel 1 of the next (no visual break).
