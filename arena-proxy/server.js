/**
 * Arena Image Proxy — a tiny CORS-friendly relay between the browser and Arena's API.
 *
 * The browser cannot call api.arena.ai directly (no CORS). This proxy:
 *   1. accepts OpenAI-format POST /v1/images/generations from any browser,
 *   2. injects the Arena API key (from the ARENA_API_KEY env var — never in the browser),
 *   3. forwards the request to https://api.arena.ai/v1/images/generations,
 *   4. relays Arena's response (image URL or b64_json) back with CORS headers.
 *
 * Zero dependencies — uses only Node built-ins. Deploy anywhere (Render, Railway,
 * Fly.io, a VPS, etc.). See README.md for deploy instructions.
 */

const http = require('http');
const https = require('https');

const ARENA_API_KEY = process.env.ARENA_API_KEY || '';
const ARENA_BASE = 'api.arena.ai';
const PORT = process.env.PORT || 8080;

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

const server = http.createServer((req, res) => {
  setCors(res);

  // CORS preflight
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // Health check
  if (req.method === 'GET' && req.url === '/') {
    var body = JSON.stringify({
      status: 'ok',
      service: 'storyboard-forge arena-proxy',
      apiKey: ARENA_API_KEY ? 'configured' : 'NOT SET',
      endpoints: { images: 'POST /v1/images/generations  (OpenAI-compatible, forwards to Arena)' }
    });
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*'
    });
    res.end(body);
    return;
  }

  // The only endpoint we serve
  if (req.method === 'POST' && req.url === '/v1/images/generations') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      if (!ARENA_API_KEY) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          error: { code: 'no_api_key', message: 'ARENA_API_KEY environment variable is not set on the proxy.' }
        }));
      }

      let parsed;
      try {
        parsed = JSON.parse(body);
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: { code: 'bad_json', message: 'Request body is not valid JSON.' } }));
      }

      const payload = JSON.stringify(parsed);
      const upstream = https.request({
        hostname: ARENA_BASE,
        path: '/v1/images/generations',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + ARENA_API_KEY,
          'Content-Length': Buffer.byteLength(payload)
        }
      }, (arenaRes) => {
        const chunks = [];
        arenaRes.on('data', (c) => chunks.push(c));
        arenaRes.on('end', () => {
          const data = Buffer.concat(chunks);
          res.writeHead(arenaRes.statusCode, {
            'Content-Type': arenaRes.headers['content-type'] || 'application/json',
            'Access-Control-Allow-Origin': '*'
          });
          res.end(data);
        });
      });

      upstream.on('error', (e) => {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'upstream_error', message: 'Proxy could not reach Arena: ' + e.message } }));
      });

      upstream.write(payload);
      upstream.end();
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: { code: 'not_found', message: 'Use POST /v1/images/generations' } }));
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('Arena image proxy listening on http://0.0.0.0:' + PORT);
  console.log(ARENA_API_KEY ? 'ARENA_API_KEY configured ✓' : 'WARNING: ARENA_API_KEY not set — requests will return 500 until you set it.');
});
