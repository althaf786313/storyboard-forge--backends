# Arena Image Proxy

A tiny **server-side relay** that lets a static website call Arena's image API
from the browser.

## Why this exists

Arena's API (`api.arena.ai`) is **server-side only** — it does not send CORS
headers, so a browser cannot call it directly. This proxy sits in between:

```
Browser (Storyboard Forge)  →  this proxy  →  api.arena.ai
     (CORS-friendly)           (adds CORS)    (your key, server-side)
```

The proxy accepts an OpenAI-compatible `POST /v1/images/generations` request,
injects your Arena API key (from an environment variable — **never** exposed to
the browser), forwards it to Arena, and relays the response back with CORS
headers. The model is chosen by the website (sent in the request body) — this
proxy forwards whatever model the client requests.

## Setup

**1. Get an Arena API key**

Sign in at [platform.arena.ai](https://platform.arena.ai) → **Keys** page →
create a key and copy it immediately (shown only once).

**2. Run the proxy**

```bash
# install Node.js (v18+), then:
cd arena-proxy
ARENA_API_KEY="sk-your-arena-key" PORT=8080 node server.js
```

It listens on `0.0.0.0:8080` by default. Test it:

```bash
curl http://localhost:8080/
# → {"status":"ok","service":"storyboard-forge arena-proxy","apiKey":"configured",...}
```

**3. Point Storyboard Forge at the proxy**

In the website's Image Studio → advanced panel:

- **Base URL:** your proxy's URL, e.g. `https://your-proxy.onrender.com/v1`
- **API key:** leave **empty** (the proxy holds the key; the browser sends nothing)
- **Model name:** your Arena image model id

No key is ever entered in the browser — that's the whole point.

## Deploy (anywhere Node runs)

The proxy is a single file with **zero dependencies** (plus a minimal
`package.json` that only provides the `start` script). Pick any host:

### Render
1. New → Web Service → connect this repo, **Runtime: Node.js**
2. **Branch:** `main` (not an `arena/…` branch — deploy logs show the branch/commit checked out; a wrong branch silently deploys old code)
3. **Root Directory:** `arena-proxy`
4. **Build Command:** `npm install` (zero dependencies — effectively a no-op)
5. **Start Command:** `npm start` (or equivalently `node server.js`)
6. **Environment variable:** `ARENA_API_KEY` = your key. Do not set `PORT` on Render — it is injected automatically (e.g. `10000`); `8080` is only the local default.
7. Deploy, then verify: `GET /` on your service URL must return `"status":"ok"` with `"apiKey":"configured"`.

### Railway / Fly.io
Same: set `ARENA_API_KEY` as an env var, deploy `server.js`.

### Local / VPS
```bash
ARENA_API_KEY="sk-..." PORT=8080 node server.js
```

## Files

```
arena-proxy/
├── server.js    # the relay (single file, zero deps)
├── package.json # start script + Node >=18 engines (no dependencies)
└── README.md    # this file
```

## Security notes

- The Arena key lives **only** in the proxy's environment variable — never in
  the browser, never in the website's code.
- The proxy does not validate or transform the prompt beyond forwarding it.
- It is intentionally minimal: one endpoint, no auth on the proxy itself (rely
  on your host's network isolation or add your own gate if deploying publicly).
