const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = __dirname;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml'
};

const DATA_DIR = path.join(__dirname, 'data');
const MESSAGES_FILE = path.join(DATA_DIR, 'messages.jsonl');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function sendJson(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

// Contact form endpoint: validates and stores messages in data/messages.jsonl
function handleContact(req, res) {
  let raw = '';
  req.on('data', (chunk) => {
    raw += chunk;
    if (raw.length > 20000) { sendJson(res, 413, { error: 'Payload too large' }); req.destroy(); }
  });
  req.on('end', () => {
    let d;
    try { d = JSON.parse(raw); } catch (e) { return sendJson(res, 400, { error: 'Invalid JSON' }); }
    const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
    const entry = {
      name: str(d.name, 100), email: str(d.email, 200),
      subject: str(d.subject, 150), message: str(d.message, 5000),
      receivedAt: new Date().toISOString()
    };
    if (entry.name.length < 2 || !EMAIL_RE.test(entry.email) || entry.subject.length < 3 || entry.message.length < 10) {
      return sendJson(res, 422, { error: 'Please fill in all fields correctly.' });
    }
    fs.mkdir(DATA_DIR, { recursive: true }, () => {
      fs.appendFile(MESSAGES_FILE, JSON.stringify(entry) + '\n', (err) => {
        if (err) return sendJson(res, 500, { error: 'Could not save message' });
        console.log(`New contact message from ${entry.name} <${entry.email}>`);
        sendJson(res, 200, { ok: true });
      });
    });
  });
}

const server = http.createServer((req, res) => {
  if (req.url.split('?')[0] === '/api/contact') {
    if (req.method === 'POST') return handleContact(req, res);
    return sendJson(res, 405, { error: 'Method not allowed' });
  }
  let reqPath = decodeURIComponent(req.url.split('?')[0]);
  if (reqPath === '/' || reqPath === '') {
    reqPath = '/index.html';
  }

  const safePath = path.normalize(path.join(PUBLIC_DIR, reqPath));
  if (!safePath.startsWith(PUBLIC_DIR) || safePath.startsWith(DATA_DIR) || safePath.includes(path.sep + '.git')) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Access Denied');
    return;
  }

  fs.stat(safePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('File Not Found');
      return;
    }

    const ext = path.extname(safePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    const headers = {
      'Content-Type': contentType,
      'Content-Length': stats.size,
      'Access-Control-Allow-Origin': '*'
    };

    // Aggressive caching for image frames to eliminate any network overhead
    if (ext === '.jpg' || ext === '.js') {
      headers['Cache-Control'] = 'public, max-age=31536000, immutable';
    }

    res.writeHead(200, headers);
    fs.createReadStream(safePath).pipe(res);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Server listening on http://localhost:${PORT}`);
});
