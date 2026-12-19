// Local stand-in for the Google Apps Script web app, for development only.
// Runs the real apps-script/Code.gs against an in-memory spreadsheet.
//   node dev/fake-gas.mjs            -> http://localhost:8787/exec
import http from 'node:http';
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';

const KEYS = { FORM_KEY: 'dev-form-key', BOARD_KEY: 'dev-board-key', VOLUNTEER_KEY: 'dev-volunteer-key' };

function makeSheet(name) {
  const rows = [];
  // like Google Sheets: a leading apostrophe forces text and is not part of the value
  const clean = (v) => (typeof v === 'string' && v.startsWith("'") ? v.slice(1) : v);
  const width = () => Math.max(0, ...rows.map((r) => r.length));
  const cell = (r, c) => (rows[r] && rows[r][c] !== undefined ? rows[r][c] : '');
  const sheet = {
    rows,
    getName: () => name,
    getLastColumn: () => width(),
    setFrozenRows: () => sheet,
    appendRow: (vals) => { rows.push(vals.map(clean)); return sheet; },
    getDataRange: () => sheet.getRange(1, 1, Math.max(rows.length, 1), Math.max(width(), 1)),
    getRange: (row, col, nr = 1, nc = 1) => {
      const range = {
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => cell(row - 1 + i, col - 1 + j))),
        setValues: (vals) => { vals.forEach((r, i) => r.forEach((v, j) => { (rows[row - 1 + i] ||= [])[col - 1 + j] = clean(v); })); return range; },
        setValue: (v) => range.setValues([[v]]),
        setFontWeight: () => range,
      };
      return range;
    },
  };
  return sheet;
}

const sheets = {};
const ss = {
  getSheetByName: (n) => sheets[n] || null,
  insertSheet: (n) => (sheets[n] = makeSheet(n)),
};
const props = { ...KEYS };
const context = vm.createContext({
  SpreadsheetApp: { getActiveSpreadsheet: () => ss, flush: () => {} },
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => (props[k] = v) }) },
  LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ setMimeType: () => ({ text: t }) }) },
  Utilities: { getUuid: () => crypto.randomUUID() },
  Logger: { log: (m) => console.log('[gas]', m) },
  JSON, Date, String, Object, Array, Math, Number, Error, parseInt, console,
});
vm.runInContext(fs.readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8'), context);
context.setup();

function toEvent(body, type) {
  const parameters = {};
  if (type.includes('application/x-www-form-urlencoded')) {
    for (const [k, v] of new URLSearchParams(body)) (parameters[k] ||= []).push(v);
  }
  const parameter = Object.fromEntries(Object.entries(parameters).map(([k, v]) => [k, v[0]]));
  return { parameter, parameters, postData: { contents: body, type } };
}

export function startFakeGas(port = 8787) {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const out = req.method === 'POST' ? context.doPost(toEvent(body, req.headers['content-type'] || '')) : context.doGet();
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(out.text);
    });
  });
  return new Promise((r) => server.listen(port, () => r(server)));
}

export { KEYS, sheets, props };

if (process.argv[1] && import.meta.url.endsWith('/dev/fake-gas.mjs') && process.argv[1].endsWith('fake-gas.mjs')) {
  await startFakeGas();
  console.log('Fake Apps Script on http://localhost:8787/exec', KEYS);
}
