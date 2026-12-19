// Local preview of both apps against the fake Apps Script backend (no Google account needed).
//   node dev/server.mjs
//   Board:      http://localhost:8888   (any board name, password "test")
//   Volunteer:  http://localhost:8889   (username Sara or Omar, password "volunteer")
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFakeGas, KEYS } from './fake-gas.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const GAS_PORT = +process.env.GAS_PORT || 8787;
const BOARD_PORT = +process.env.BOARD_PORT || 8888;
const VOL_PORT = +process.env.VOL_PORT || 8889;
const GAS = `http://localhost:${GAS_PORT}/exec`;
const BOARD = ['Joelle', 'Jamna', 'Hakim', 'Nida', 'Abubaker', 'Saleem', 'Nikki', 'Amina'];

Object.assign(process.env, {
  APPS_SCRIPT_URL: GAS,
  BOARD_KEY: KEYS.BOARD_KEY,
  VOLUNTEER_KEY: KEYS.VOLUNTEER_KEY,
  SESSION_SECRET: 'local-dev-session-secret-0123456789',
  BOARD_USERS: BOARD.map((n) => `${n}:test`).join(','),
  VOLUNTEER_USERS: 'Sara:volunteer,Omar:volunteer',
});

await startFakeGas(GAS_PORT);
await seed();

const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };

async function serve(appDir, port) {
  const { default: handler } = await import(path.join(root, appDir, 'netlify/functions/api.mjs'));
  http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://localhost:${port}`);
    if (url.pathname.startsWith('/api/')) {
      let body = '';
      for await (const c of req) body += c;
      const r = await handler(new Request(url, { method: req.method, headers: req.headers, body: req.method === 'GET' ? undefined : body }));
      const headers = Object.fromEntries(r.headers);
      // local http: drop "Secure" so the cookie works on plain localhost in every browser
      if (headers['set-cookie']) headers['set-cookie'] = headers['set-cookie'].replace('; Secure', '');
      res.writeHead(r.status, headers);
      return res.end(await r.text());
    }
    const file = path.join(root, appDir, 'public', url.pathname === '/' ? 'index.html' : path.normalize(url.pathname));
    if (!file.startsWith(path.join(root, appDir, 'public')) || !fs.existsSync(file)) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  }).listen(port);
  console.log(`${appDir} → http://localhost:${port}`);
}

await serve('board-app', BOARD_PORT);
await serve('volunteer-app', VOL_PORT);

// Sample submissions, posted the way RSForm Silent Post would (form-encoded).
async function seed() {
  const people = [
    { FullName: 'Sara Al Mansoori', Email: 'sara@example.com', LinkedIn: 'linkedin.com/in/example-sara', Phone: '+971 50 123 4567',
      AboutYou: 'PMP and PMI-ACP with 14 years leading digital transformation programmes for government entities in Abu Dhabi.',
      WhatYouWouldLikeToTalkAbout: 'Running hybrid agile in regulated government programmes',
      Description: 'How to combine stage-gate governance with agile delivery.\n\nKey takeaways:\n• A governance map you can reuse\n• Three metrics sponsors actually read\n• Common traps when scaling',
      Relevance: 'Most chapter members work on public-sector programmes in the UAE and face exactly this tension.',
      Video: 'https://youtu.be/dQw4w9WgXcQ', Mode: 'Webinar' },
    { FullName: 'Omar Haddad', Email: 'omar@example.com', LinkedIn: '', Phone: '',
      AboutYou: 'Head of PMO at a Dubai real-estate developer.', WhatYouWouldLikeToTalkAbout: 'AI copilots for the PMO: what works today',
      Description: 'Live demo of practical AI use cases for status reporting, risk logs and scheduling.', Relevance: 'AI is the most requested topic in our last survey.',
      Video: '', Mode: 'In-person' },
    { FullName: 'Priya Nair', Email: 'priya@example.com', LinkedIn: 'https://www.linkedin.com/in/example-priya', Phone: '+971 55 987 6543',
      AboutYou: 'Agile coach and author.', WhatYouWouldLikeToTalkAbout: 'Psychological safety in distributed project teams',
      Description: 'Research-backed practices for remote teams across time zones.', Relevance: 'Many members lead teams split between the UAE and India.',
      Video: 'https://drive.google.com/file/d/example/view', Mode: 'Webinar' },
  ];
  for (const p of people) {
    const form = new URLSearchParams({ secret: KEYS.FORM_KEY });
    for (const [k, v] of Object.entries(p)) form.set(`form[${k}]`, v);
    const r = await fetch(GAS, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form });
    console.log('seed', p.FullName, await r.text());
  }
  // one approved speaker so the volunteer view is not empty
  const gas = (body) => fetch(GAS, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify(body) }).then((r) => r.json());
  console.log('seed approve', await gas({ action: 'decide', key: KEYS.BOARD_KEY, id: 'SPK-0001', status: 'Approved', member: 'Joelle', comment: 'Great fit for the public-sector track.',
    review: { scores: { relevance: 5, expertise: 5, value: 4, communication: 4 }, suitability: { webinar: 'Yes', f2f: 'Maybe', panel: 'Yes' } } }));
}
