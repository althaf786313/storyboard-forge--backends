/**
 * Storyboard Forge — Free Write Analyzer backend (LLM-backed Free Write)
 * ------------------------------------------------------------------------------
 * A single-file, zero-dependency Node relay. It:
 *   1. Receives a story idea (plain-language prose) from the website.
 *   2. Sends it to the Arena chat API (OpenAI-compatible) and asks the model to
 *      REALLY understand the story and return structured JSON:
 *        - title
 *        - characters (with roles: protagonist / support / antagonist)
 *        - protagonist, antagonist
 *        - scene, style, tone, genre
 *        - a short story draft
 *        - a flat array of story-specific beats (9 per part, capped)
 *   3. Returns that structured data to the website with CORS headers.
 *
 * The Arena API key stays server-side in the ARENA_API_KEY env var — never sent
 * to the browser. Mirrors the architecture of link-analyzer/server.js.
 *
 * The website uses this to render story-specific storyboard beats (instead of
 * a fixed generic arc template) and an accurate story draft. If no key / URL is
 * set, the website falls back to its local heuristic parser.
 *
 * Run:  ARENA_API_KEY="sk-..." PORT=8090 node server.js
 * Requires Node 18+ (uses global fetch).
 */

const http = require('http');

const ARENA_API_KEY = process.env.ARENA_API_KEY || '';
const ARENA_BASE = 'https://api.arena.ai/v1';
// 'arena-auto' is Arena's router model: it picks a model your workspace is
// allowed to use. Direct models (e.g. openai/gpt-4o-mini) can fail with
// "organization_model_restricted" on restricted workspaces. Override with
// the ARENA_MODEL env var if your workspace allows a specific direct model.
const ARENA_MODEL = process.env.ARENA_MODEL || 'arena-auto';
const PORT = parseInt(process.env.PORT || '8090', 10);

/* ------------------------------ helpers ------------------------------ */

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 2_000_000) { reject(new Error('body too large')); req.destroy(); } });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

/* --------------------- Arena chat API call --------------------- */

const ANALYSIS_PROMPT = `You are the understanding engine for a storyboard prompt generator called "Storyboard Forge". The user gives you a story idea in plain language. Your job is to TRULY understand it and return ONLY a valid JSON object (no markdown, no commentary) with this exact structure:

{
  "title": "a short, evocative title for the story",
  "characters": [
    { "name": "Character name", "role": "protagonist" }
  ],
  "protagonist": "the main character the story follows",
  "antagonist": "the opposing force / character, or an empty string if none",
  "scene": "the concrete setting/location, described visually (1 short phrase)",
  "style": "the art style to render the storyboard in (pick from: black-and-white manga, high-contrast shonen manga, dark anime, cinematic comic ink, Ghibli-inspired detailed ink, gothic dark fantasy manga, intricate steampunk ink, moody noir manga, retro sci-fi ink, fluid action manga, stark crystalline black-and-white ink, elegant minimalist ink, warm poetic manga, delicate nostalgic ink, aggressive action-comic ink, hyper-detailed realistic ink, sharp graphic novel ink, epic surreal manga) — choose the best fit, or describe a style if none match",
  "tone": "one of: drama, mystery, emotion, twist, spectacle, tension, discovery",
  "genre": "primary genre, e.g. 'Fantasy Drama', 'Sci-Fi Thriller'",
  "storyDraft": "a 4-6 sentence story draft that narrates the actual story, using the characters and scene you identified",
  "beats": [
    "beat 1: a concrete visual beat from THIS story",
    "beat 2: ...",
    "beat 9: ..."
  ]
}

RULES:
- Read the idea carefully. Identify the REAL characters by name. Never invent a character from a stray word or phrase — only use actual named characters from the text. If the text has no clear character name, use a generic descriptor like "a lone traveler" only as a last resort.
- The "beats" array must describe the ACTUAL events of THIS story, in order, each beat being one concrete visual moment. Do NOT use generic template beats like "the power begins to build" unless that is genuinely what happens. The beats should let someone storyboard the real story.
- Generate EXACTLY {PARTS} beats total (covering the whole narrative). If the story is short, extend the later beats with escalation, reaction, and resolution so the total count is met, keeping them story-relevant.
- storyDraft should be specific to this story, not a generic template.

STORY IDEA:
{IDEA}

PARTS: {PARTS}
TONES AVAILABLE: drama, mystery, emotion, twist, spectacle, tension, discovery.`;

async function analyzeWithArena(idea, parts, toneOverride) {
  if (!ARENA_API_KEY) {
    throw { code: 'no_api_key', message: 'ARENA_API_KEY environment variable is not set on the server.' };
  }

  const prompt = ANALYSIS_PROMPT
    .replace('{IDEA}', idea.substring(0, 15000))
    .replace('{PARTS}', String(parts));

  // Build a focused instruction if the user forced a tone.
  const userMsg = prompt + (toneOverride ? '\n\nUSER-FORCED TONE: "' + toneOverride + '". Use this tone even if it does not seem the best fit.' : '');

  const resp = await fetch(ARENA_BASE + '/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + ARENA_API_KEY
    },
    body: JSON.stringify({
      model: ARENA_MODEL,
      messages: [
        { role: 'system', content: 'You return only valid JSON. No markdown fences, no extra text.' },
        { role: 'user', content: userMsg }
      ],
      temperature: 0.7,
      response_format: { type: 'json_object' }
    })
  });

  const text = await resp.text();
  if (!resp.ok) {
    throw { code: 'arena_error', status: resp.status, message: text.substring(0, 300) };
  }
  let data;
  try { data = JSON.parse(text); } catch (e) {
    throw { code: 'arena_bad_json', message: text.substring(0, 300) };
  }
  const content = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  if (!content) throw { code: 'arena_empty', message: 'Arena returned no content' };
  try {
    return JSON.parse(content);
  } catch (e) {
    throw { code: 'arena_parse', message: 'Could not parse Arena JSON response: ' + content.substring(0, 200) };
  }
}

/* --------------------- list allowed models (diagnostic) --------------------- */

// GET /models proxies Arena's GET /v1/models, which returns the exact list of
// models this API key is allowed to call. Use it to diagnose
// "organization_model_restricted" errors: pick an id from this list and set
// it as the ARENA_MODEL env var. Only model ids are returned — the API key
// itself never leaves the server.
async function listArenaModels() {
  if (!ARENA_API_KEY) {
    throw { code: 'no_api_key', message: 'ARENA_API_KEY environment variable is not set on the server.' };
  }
  const resp = await fetch(ARENA_BASE + '/models', {
    headers: { 'Authorization': 'Bearer ' + ARENA_API_KEY }
  });
  const text = await resp.text();
  if (!resp.ok) {
    throw { code: 'arena_error', status: resp.status, message: text.substring(0, 300) };
  }
  let data;
  try { data = JSON.parse(text); } catch (e) {
    throw { code: 'arena_bad_json', message: text.substring(0, 300) };
  }
  const raw = Array.isArray(data.data) ? data.data : (Array.isArray(data.models) ? data.models : []);
  const models = raw
    .map((m) => (typeof m === 'string' ? { id: m } : { id: m.id || '', ...(m.object ? { object: m.object } : {}), ...(m.owned_by ? { owned_by: m.owned_by } : {}) }))
    .filter((m) => m.id);
  return models;
}

/* ------------------------------ server ------------------------------ */

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') { sendJson(res, 204, {}); return; }

  if (req.method === 'GET' && (req.url === '/' || req.url === '/health')) {
    sendJson(res, 200, {
      status: 'ok',
      service: 'storyboard-forge freewrite-analyzer',
      apiKey: ARENA_API_KEY ? 'configured' : 'NOT SET',
      model: ARENA_MODEL,
      endpoints: { analyze: 'POST /analyze  { "idea": "...", "parts": 6, "tone": "optional" }', models: 'GET /models' }
    });
    return;
  }

  if (req.method === 'GET' && req.url === '/models') {
    try {
      const models = await listArenaModels();
      sendJson(res, 200, { configuredModel: ARENA_MODEL, count: models.length, models });
    } catch (err) {
      if (err && err.code === 'no_api_key') { sendJson(res, 500, { error: err.code, message: err.message }); return; }
      console.error('Arena models error:', err);
      sendJson(res, 502, { error: (err && err.code) || 'upstream_error', message: (err && err.message) || 'Arena API call failed' });
    }
    return;
  }

  if (req.method === 'POST' && req.url === '/analyze') {
    try {
      let parsed;
      try { parsed = JSON.parse(await readBody(req)); } catch (e) { sendJson(res, 400, { error: 'bad_json', message: 'Request body must be JSON' }); return; }

      const idea = (parsed.idea || '').toString().trim();
      if (!idea) { sendJson(res, 400, { error: 'no_idea', message: 'Provide a "idea" field with the story text.' }); return; }
      if (idea.length > 15000) { sendJson(res, 400, { error: 'idea_too_long', message: 'Idea is too long (max 15000 chars).' }); return; }

      let parts = parseInt(parsed.parts, 10);
      if (!parts || parts < 1) parts = 1;
      if (parts > 120) parts = 120;

      const toneOverride = (parsed.tone || '').toString().trim() || null;

      let analysis;
      try {
        analysis = await analyzeWithArena(idea, parts, toneOverride);
      } catch (err) {
        if (err && err.code === 'no_api_key') { sendJson(res, 500, { error: err.code, message: err.message }); return; }
        console.error('Arena error:', err);
        sendJson(res, 502, { error: err.code || 'upstream_error', message: err.message || 'Arena API call failed' });
        return;
      }

      // Normalize + validate the structured output.
      const chars = Array.isArray(analysis.characters) ? analysis.characters.filter(c => c && c.name) : [];
      const beats = Array.isArray(analysis.beats) ? analysis.beats.filter(b => typeof b === 'string' && b.trim()) : [];
      if (!beats.length) {
        sendJson(res, 502, { error: 'bad_analysis', message: 'Arena returned no usable beats.' });
        return;
      }

      sendJson(res, 200, {
        title: (analysis.title || '').toString(),
        characters: chars,
        protagonist: (analysis.protagonist || (chars[0] && chars[0].name) || '').toString(),
        antagonist: (analysis.antagonist || '').toString(),
        scene: (analysis.scene || 'a dramatic and atmospheric setting').toString(),
        style: (analysis.style || 'cinematic comic ink').toString(),
        tone: (analysis.tone || toneOverride || 'drama').toString(),
        genre: (analysis.genre || '').toString(),
        storyDraft: (analysis.storyDraft || '').toString(),
        beats: beats
      });
    } catch (e) {
      console.error('Server error:', e);
      sendJson(res, 500, { error: 'server_error', message: e.message });
    }
    return;
  }

  sendJson(res, 404, { error: 'not_found', message: 'Use GET / for health, GET /models for allowed models, or POST /analyze' });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('Free Write Analyzer running on http://0.0.0.0:' + PORT);
  console.log('ARENA_API_KEY: ' + (ARENA_API_KEY ? 'configured' : 'NOT SET (set it before deploying)'));
  console.log('ARENA_MODEL: ' + ARENA_MODEL);
});
