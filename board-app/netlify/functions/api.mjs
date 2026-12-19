// Board app API (Netlify Function). Talks to the Google Apps Script backend
// with the BOARD key, which never reaches the browser.
//
// Environment variables (Netlify › Site configuration › Environment variables):
//   APPS_SCRIPT_URL  – the Apps Script web app URL (…/exec)
//   BOARD_KEY        – BOARD_KEY printed by setup() in Apps Script
//   SESSION_SECRET   – any long random string (signs login cookies)
//   BOARD_USERS      – "Joelle:pass1,Jamna:pass2,Hakim:pass3,…"
import crypto from 'node:crypto';

export const config = { path: '/api/*' };

const SESSION_HOURS = 12;
const COOKIE = 'pmi_board';

export default async (req) => {
  const route = new URL(req.url).pathname.replace(/^\/api\/?/, '').replace(/\/$/, '');
  try {
    if (route === 'login' && req.method === 'POST') return await login(req);
    if (route === 'logout' && req.method === 'POST') return json({ ok: true }, 200, { 'set-cookie': cookie('', 0) });

    const session = readSession(req);
    if (!session) return json({ ok: false, error: 'Please sign in' }, 401);

    if (route === 'me') return json({ ok: true, name: session.name });

    if (route === 'submissions' && req.method === 'GET') {
      const data = await callBackend({ action: 'list' });
      return json({ ok: true, submissions: data.submissions, log: data.log || [], reviews: data.reviews || [], settings: data.settings || {} });
    }

    if ((route === 'decide' || route === 'comment' || route === 'review') && req.method === 'POST') {
      if (!String(req.headers.get('content-type') || '').includes('application/json')) {
        return json({ ok: false, error: 'Bad request' }, 400);
      }
      const body = await req.json();
      const payload = {
        action: route,
        id: String(body.id || ''),
        comment: String(body.comment || '').slice(0, 4000),
        member: session.name, // always taken from the signed session, never from the browser
      };
      if (route === 'decide') {
        payload.status = String(body.status || '');
        payload.expectedStatus = String(body.expectedStatus || '');
        if (body.pastSpeaker === true) payload.pastSpeaker = true;
      }
      // Scorecard: only the expected fields are passed on; Apps Script validates the values.
      if ((route === 'decide' || route === 'review') && body.review && typeof body.review === 'object') {
        const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, String((o && o[k]) ?? '').slice(0, 10)]));
        payload.review = {
          scores: pick(body.review.scores, ['relevance', 'expertise', 'value', 'communication']),
          suitability: pick(body.review.suitability, ['f2f', 'webinar', 'panel', 'workshop']),
        };
      }
      const result = await callBackend(payload, true);
      return json(result, result.ok ? 200 : 409);
    }

    if (route === 'stage' && req.method === 'POST') {
      if (!String(req.headers.get('content-type') || '').includes('application/json')) {
        return json({ ok: false, error: 'Bad request' }, 400);
      }
      const body = await req.json();
      const result = await callBackend({
        action: 'stage',
        id: String(body.id || ''),
        stage: String(body.stage || ''),
        sessionDate: String(body.sessionDate || ''),
        note: String(body.note || '').slice(0, 4000),
        expectedStage: String(body.expectedStage || ''),
        member: session.name,
      }, true);
      return json(result, result.ok ? 200 : 409);
    }

    return json({ ok: false, error: 'Not found' }, 404);
  } catch (err) {
    console.error(err);
    return json({ ok: false, error: err.publicMessage || 'Something went wrong. Please try again.' }, 500);
  }
};

/* ---------------- auth ---------------- */

function boardUsers() {
  // "Name:password,Name2:password2" – the password may contain ":" but not ","
  return String(process.env.BOARD_USERS || '')
    .split(',')
    .map((pair) => pair.trim())
    .filter(Boolean)
    .map((pair) => {
      const i = pair.indexOf(':');
      return { name: pair.slice(0, i).trim(), password: pair.slice(i + 1) };
    })
    .filter((u) => u.name && u.password);
}

async function login(req) {
  const { username = '', password = '' } = await req.json().catch(() => ({}));
  const user = boardUsers().find((u) => u.name.toLowerCase() === String(username).trim().toLowerCase());
  // compare even when the user is unknown so timing does not reveal valid names
  const ok = safeEqual(String(password), user ? user.password : crypto.randomBytes(16).toString('hex')) && !!user;
  if (!ok) {
    await new Promise((r) => setTimeout(r, 600));
    return json({ ok: false, error: 'Incorrect username or password' }, 401);
  }
  const exp = Date.now() + SESSION_HOURS * 3600 * 1000;
  return json({ ok: true, name: user.name }, 200, { 'set-cookie': cookie(sign({ name: user.name, exp }), SESSION_HOURS * 3600) });
}

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 16) throw Object.assign(new Error('SESSION_SECRET missing'), { publicMessage: 'Server is not configured (SESSION_SECRET).' });
  return s;
}

function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const mac = crypto.createHmac('sha256', secret()).update(body).digest('base64url');
  return `${body}.${mac}`;
}

function readSession(req) {
  const raw = (req.headers.get('cookie') || '').split(/;\s*/).find((c) => c.startsWith(COOKIE + '='));
  if (!raw) return null;
  const [body, mac] = raw.slice(COOKIE.length + 1).split('.');
  if (!body || !mac) return null;
  const expected = crypto.createHmac('sha256', secret()).update(body).digest('base64url');
  if (!safeEqual(mac, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (!data.exp || data.exp < Date.now()) return null;
    // a removed board member is signed out immediately
    if (!boardUsers().some((u) => u.name === data.name)) return null;
    return data;
  } catch {
    return null;
  }
}

function cookie(value, maxAge) {
  return `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/* ---------------- backend ---------------- */

async function callBackend(payload, allowConflict = false) {
  const url = process.env.APPS_SCRIPT_URL;
  const key = process.env.BOARD_KEY;
  if (!url || !key) throw Object.assign(new Error('backend env missing'), { publicMessage: 'Server is not configured (APPS_SCRIPT_URL / BOARD_KEY).' });
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ ...payload, key }),
    redirect: 'follow',
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw Object.assign(new Error('Non-JSON from backend: ' + text.slice(0, 200)), { publicMessage: 'Could not reach the Google Sheet backend.' });
  }
  if (!data.ok && !(allowConflict && data.conflict)) {
    throw Object.assign(new Error(data.error), { publicMessage: data.error || 'Backend error' });
  }
  return data;
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
  });
}
