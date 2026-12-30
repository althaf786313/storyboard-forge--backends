/**
 * Story Studio — Link Analyzer backend (Option: link analysis for Storyboard Forge)
 * --------------------------------------------------------------------------------
 * A single-file, zero-dependency Node relay. It:
 *   1. Receives a YouTube URL from the website.
 *   2. Fetches the video's metadata (title, author, thumbnail, duration) via oEmbed
 *      and the full transcript by scraping the watch page's caption tracks.
 *   3. Sends the metadata + transcript to the Arena chat API (OpenAI-compatible)
 *      and asks the model to return a structured JSON analysis:
 *        - story summary (the concept)
 *        - art style + video style (extracted verbatim from the source)
 *        - genre, characters, themes, tone
 *        - 3 similar concept stories (title + summary + tone + scene)
 *   4. Returns that analysis to the website with CORS headers.
 *
 * The Arena API key stays server-side in the ARENA_API_KEY env var — never sent to
 * the browser. Mirrors the architecture of arena-proxy/server.js.
 *
 * Run:  ARENA_API_KEY="sk-..." PORT=8080 node server.js
 * Requires Node 18+ (uses global fetch).
 */

const http = require('http');
const { URL } = require('url');

const ARENA_API_KEY = process.env.ARENA_API_KEY || '';
const ARENA_BASE = 'https://api.arena.ai/v1';
// 'arena-auto' is Arena's router model: it picks a model your workspace is
// allowed to use. Direct models (e.g. openai/gpt-4o-mini) can fail with
// "organization_model_restricted" on restricted workspaces. Override with
// the ARENA_MODEL env var if your workspace allows a specific direct model.
const ARENA_MODEL = process.env.ARENA_MODEL || 'arena-auto';
const PORT = parseInt(process.env.PORT || '8080', 10);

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

// Extract the YouTube video id from many URL shapes.
function extractYouTubeId(raw) {
  if (!raw) return null;
  const patterns = [
    /(?:youtube\.com\/watch\?[^#]*v=)([A-Za-z0-9_-]{11})/,
    /(?:youtu\.be\/)([A-Za-z0-9_-]{11})/,
    /(?:youtube\.com\/embed\/)([A-Za-z0-9_-]{11})/,
    /(?:youtube\.com\/shorts\/)([A-Za-z0-9_-]{11})/,
    /(?:youtube\.com\/live\/)([A-Za-z0-9_-]{11})/
  ];
  for (const re of patterns) {
    const m = raw.match(re);
    if (m) return m[1];
  }
  // bare 11-char id
  if (/^[A-Za-z0-9_-]{11}$/.test(raw.trim())) return raw.trim();
  return null;
}

/* --------------------- YouTube metadata + transcript --------------------- */

async function fetchYouTubeMeta(videoId) {
  // oEmbed gives title, author, thumbnail reliably without an API key.
  const oembedUrl = 'https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=' + videoId + '&format=json';
  try {
    const r = await fetch(oembedUrl, { headers: { 'User-Agent': 'Mozilla/5.0 StoryboardForge/1.0' } });
    if (r.ok) {
      const j = await r.json();
      return {
        title: j.title || '',
        author: j.author_name || '',
        thumbnail: j.thumbnail_url || ''
      };
    }
  } catch (e) { /* fall through to watch-page parse */ }
  return { title: '', author: '', thumbnail: '' };
}

async function fetchTranscript(videoId) {
  // Fetch the watch page and pull the caption track baseUrl from the player response.
  const watchUrl = 'https://www.youtube.com/watch?v=' + videoId;
  try {
    const r = await fetch(watchUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9'
      }
    });
    if (!r.ok) return null;
    const html = await r.text();
    // The player response is embedded as ytInitialPlayerResponse = {...};
    const m = html.match(/"captionTracks":(\[.*?\])/s);
    if (!m) return null;
    let tracks;
    try { tracks = JSON.parse(m[1]); } catch (e) { return null; }
    if (!tracks || !tracks.length) return null;

    // Prefer an English track, else take the first.
    const track = tracks.find(t => /en/i.test(t.languageCode || t.name?.simpleText || '')) || tracks[0];
    let baseUrl = track.baseUrl || '';
    if (!baseUrl) return null;
    // request JSON3 format for easier parsing
    baseUrl = baseUrl.replace(/[?&]fmt=.*$/, '') + '&fmt=json3';

    const tr = await fetch(baseUrl, { headers: { 'User-Agent': 'Mozilla/5.0 StoryboardForge/1.0' } });
    if (!tr.ok) return null;
    const tj = await tr.json();
    if (!tj.events) return null;

    // Concatenate the transcript text.
    const lines = [];
    for (const ev of tj.events) {
      if (ev.segs) {
        const text = ev.segs.map(s => s.utf8 || '').join('');
        if (text.trim()) lines.push(text.replace(/\s+/g, ' ').trim());
      }
    }
    const transcript = lines.join(' ').trim();
    return transcript || null;
  } catch (e) {
    return null;
  }
}

/* --------------------- Arena chat API call --------------------- */

const ANALYSIS_PROMPT = `You are a story analyst for a storyboard prompt generator. Analyze the YouTube video described below and return ONLY a valid JSON object (no markdown, no commentary) with this exact structure:

{
  "storySummary": "a 1-2 sentence summary of the video's story concept",
  "artStyle": "the visual art style, extracted verbatim from the source (e.g. 'cinematic AI-generated 4K, fantasy drama, dark and atmospheric')",
  "videoStyle": "the video/cinematic style descriptor (e.g. 'cinematic drama, slow pacing, emotional, 4K, English subtitles')",
  "genre": "primary genre, e.g. 'Fantasy Drama'",
  "characters": ["list of main character names/descriptions"],
  "themes": ["list of core themes"],
  "tone": "one word describing tone, e.g. 'emotional', 'tense', 'hopeful'",
  "concepts": [
    {
      "title": "a short, catchy story title similar in spirit to the source",
      "summary": "a 1-2 sentence story concept in the same genre/tone",
      "tone": "story tone word",
      "scene": "a concrete scene/location for the story"
    }
  ]
}

Generate exactly 3 distinct "concepts" — original story ideas that share the genre, tone, and style of the source video but tell different stories. Make each concept self-contained and ready to turn into a storyboard.

VIDEO TITLE: {TITLE}
VIDEO AUTHOR: {AUTHOR}
TRANSCRIPT:
{TRANSCRIPT}`;

async function analyzeWithArena(meta, transcript) {
  if (!ARENA_API_KEY) {
    throw { code: 'no_api_key', message: 'ARENA_API_KEY environment variable is not set on the server.' };
  }
  const prompt = ANALYSIS_PROMPT
    .replace('{TITLE}', meta.title || 'Unknown')
    .replace('{AUTHOR}', meta.author || 'Unknown')
    .replace('{TRANSCRIPT}', transcript ? transcript.substring(0, 12000) : '[no transcript available — analyze from title and description only]');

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
        { role: 'user', content: prompt }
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
      service: 'storyboard-forge link-analyzer',
      apiKey: ARENA_API_KEY ? 'configured' : 'NOT SET',
      model: ARENA_MODEL,
      endpoints: { analyze: 'POST /analyze  { "url": "https://youtu.be/..." }', models: 'GET /models' }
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

      const videoId = extractYouTubeId(parsed.url);
      if (!videoId) { sendJson(res, 400, { error: 'invalid_url', message: 'Could not extract a YouTube video ID from the provided URL.' }); return; }

      const meta = await fetchYouTubeMeta(videoId);
      const transcript = await fetchTranscript(videoId);

      let analysis;
      try {
        analysis = await analyzeWithArena(meta, transcript);
      } catch (err) {
        if (err && err.code === 'no_api_key') { sendJson(res, 500, { error: err.code, message: err.message }); return; }
        console.error('Arena error:', err);
        sendJson(res, 502, { error: err.code || 'upstream_error', message: err.message || 'Arena API call failed' });
        return;
      }

      sendJson(res, 200, {
        videoId,
        title: meta.title,
        author: meta.author,
        thumbnail: meta.thumbnail,
        transcriptAvailable: !!transcript,
        analysis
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
  console.log('Link Analyzer running on http://0.0.0.0:' + PORT);
  console.log('ARENA_API_KEY: ' + (ARENA_API_KEY ? 'configured' : 'NOT SET (set it before deploying)'));
  console.log('ARENA_MODEL: ' + ARENA_MODEL);
});
