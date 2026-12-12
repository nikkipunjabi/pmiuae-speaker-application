/**
 * PMI UAE Chapter – Speaker Approvals backend (Google Apps Script)
 * -----------------------------------------------------------------
 * The Google Sheet this script is bound to is the database.
 *
 *  - RSForm! Pro "Post to Location (Silent Post)" sends every new speaker
 *    registration here  ->  a row is appended to the "Submissions" tab.
 *  - The Board app (Netlify) reads submissions and records decisions.
 *  - The Volunteer app (Netlify) can read, and can update only the
 *    coordination stage of APPROVED speakers (never the board decision).
 *  - Every decision, comment and stage change is appended to the "Activity Log" tab.
 *
 * Access is controlled by three secret keys kept in Script Properties:
 *   FORM_KEY       – sent by RSForm with each submission
 *   BOARD_KEY      – used by the Board app (read + write)
 *   VOLUNTEER_KEY  – used by the Volunteer app (read + coordination stage only)
 * Run setup() once from the Apps Script editor to create the tabs and keys.
 */

var SUBMISSIONS_SHEET = 'Submissions';
var LOG_SHEET = 'Activity Log';

var COLS = {
  id: 'ID',
  submittedAt: 'Submitted At',
  name: 'Name',
  email: 'Email',
  linkedin: 'LinkedIn',
  phone: 'Phone',
  about: 'About',
  topic: 'Talk Topic',
  description: 'Description & Takeaways',
  relevance: 'Relevance',
  video: 'Video Link',
  mode: 'Mode',
  status: 'Status',
  decidedBy: 'Decided By',
  decidedAt: 'Decided At',
  decisionComment: 'Decision Comment',
  stage: 'Coordination Stage',
  sessionDate: 'Session Date',
  coordinator: 'Coordinator',
  stageUpdatedAt: 'Stage Updated At',
  coordinationNote: 'Coordination Note',
  raw: 'Raw Data'
};
var SUB_HEADERS = Object.keys(COLS).map(function (k) { return COLS[k]; });
var LOG_HEADERS = ['Timestamp', 'Submission ID', 'Speaker', 'By', 'Role', 'Type', 'Action', 'Comment', 'From', 'To'];

// 'Closed' = test entries / spam / duplicates. Board only; hidden from volunteers.
var STATUSES = ['Pending', 'Approved', 'Rejected', 'On Hold', 'Closed'];
// Coordination of an approved speaker (updated by volunteers or the board)
var STAGES = ['Not started', 'In communication', 'Session scheduled', 'Completed', 'Not proceeding'];

/**
 * How incoming RSForm fields are matched to columns.
 * Best: in RSForm › Post to Location › Custom Fields, send these exact names
 * (left column of this map). As a fallback, any field whose name contains one
 * of the listed words is used. Every field received is also kept in "Raw Data".
 */
var FIELD_RULES = [
  ['email',       ['email', 'mail']],
  ['linkedin',    ['linkedin']],
  ['phone',       ['phone', 'mobile', 'contactnumber']],
  ['video',       ['video']],
  ['relevance',   ['relevance', 'relevant', 'audience']],
  ['description', ['description', 'describe', 'takeaway', 'keymessage']],
  ['topic',       ['topic', 'talkabout', 'talk', 'title']],
  ['about',       ['about', 'bio']],
  ['mode',        ['mode', 'format']],
  ['name',        ['name', 'fullname', 'yourname']]
];

/* ------------------------------------------------------------------ */
/*  Entry points                                                       */
/* ------------------------------------------------------------------ */

function doGet() {
  return json_({ ok: true, service: 'PMI UAE Speaker Approvals' });
}

function doPost(e) {
  try {
    var body = parseJsonBody_(e);
    if (body && body.action) return json_(handleApi_(body));
    return json_(handleFormSubmission_(e));
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err) });
  }
}

/** Run once from the editor: creates tabs and the three secret keys. */
function setup() {
  sheet_(SUBMISSIONS_SHEET, SUB_HEADERS);
  sheet_(LOG_SHEET, LOG_HEADERS);
  var props = PropertiesService.getScriptProperties();
  ['FORM_KEY', 'BOARD_KEY', 'VOLUNTEER_KEY'].forEach(function (k) {
    if (!props.getProperty(k)) props.setProperty(k, Utilities.getUuid().replace(/-/g, ''));
  });
  Logger.log('FORM_KEY      = ' + props.getProperty('FORM_KEY'));
  Logger.log('BOARD_KEY     = ' + props.getProperty('BOARD_KEY'));
  Logger.log('VOLUNTEER_KEY = ' + props.getProperty('VOLUNTEER_KEY'));
}

/* ------------------------------------------------------------------ */
/*  RSForm submission                                                  */
/* ------------------------------------------------------------------ */

function handleFormSubmission_(e) {
  var params = flattenParams_(e);
  var key = params.secret || params.key || '';
  if (!safeEqual_(key, prop_('FORM_KEY'))) throw new Error('Unauthorized');
  delete params.secret;
  delete params.key;

  var record = mapFields_(params);
  if (!record.name && !record.email) throw new Error('Submission has no name or email');

  return withLock_(function () {
    var sh = sheet_(SUBMISSIONS_SHEET, SUB_HEADERS);
    var idx = headerIndex_(sh);
    var row = new Array(sh.getLastColumn()).fill('');
    var put = function (field, value) { if (idx[COLS[field]] !== undefined) row[idx[COLS[field]]] = value; };
    var id = nextId_(sh, idx);
    put('id', id);
    put('submittedAt', new Date());
    Object.keys(record).forEach(function (f) { put(f, record[f]); });
    put('status', 'Pending');
    put('raw', JSON.stringify(params));
    sh.appendRow(row.map(cellSafe_));
    return { ok: true, id: id };
  });
}

function flattenParams_(e) {
  var out = {};
  var multi = (e && e.parameters) || {};
  Object.keys(multi).forEach(function (k) {
    // RSForm may send "form[FieldName]" or "form[FieldName][]"
    var clean = k.replace(/^form\[/, '').replace(/\]\[\]$|\]$/g, '').replace(/\[\]$/, '');
    var v = multi[k];
    out[clean] = Array.isArray(v) ? v.join(', ') : String(v);
  });
  if (!Object.keys(out).length) {
    var single = (e && e.parameter) || {};
    Object.keys(single).forEach(function (k) { out[k] = String(single[k]); });
  }
  return out;
}

function mapFields_(params) {
  var record = {};
  var used = {};
  var norm = function (s) { return String(s).toLowerCase().replace(/[^a-z0-9]/g, ''); };
  // 1) exact names (recommended custom fields)
  FIELD_RULES.forEach(function (rule) {
    Object.keys(params).forEach(function (k) {
      if (record[rule[0]] === undefined && norm(k) === rule[0]) { record[rule[0]] = params[k]; used[k] = true; }
    });
  });
  // 2) fuzzy fallback, in priority order
  FIELD_RULES.forEach(function (rule) {
    if (record[rule[0]] !== undefined) return;
    Object.keys(params).some(function (k) {
      if (used[k]) return false;
      var n = norm(k);
      var hit = rule[1].some(function (w) { return n.indexOf(w) !== -1; });
      if (hit) { record[rule[0]] = params[k]; used[k] = true; }
      return hit;
    });
  });
  // RSForm can send textarea line breaks as <br /> tags
  Object.keys(record).forEach(function (f) {
    record[f] = String(record[f]).replace(/<br\s*\/?>\s*\n?/gi, '\n').replace(/\n{3,}/g, '\n\n').trim();
  });
  return record;
}

/* ------------------------------------------------------------------ */
/*  API for the Netlify apps                                           */
/* ------------------------------------------------------------------ */

function handleApi_(body) {
  var role = null;
  if (safeEqual_(body.key, prop_('BOARD_KEY'))) role = 'board';
  else if (safeEqual_(body.key, prop_('VOLUNTEER_KEY'))) role = 'volunteer';
  if (!role) throw new Error('Unauthorized');

  switch (body.action) {
    case 'list':
      var subs = listSubmissions_();
      if (role !== 'board') {
        // Closed entries (tests, spam, duplicates) are invisible to volunteers.
        var closed = {};
        subs = subs.filter(function (s) { if (s.status === 'Closed') { closed[s.id] = true; return false; } return true; });
        return { ok: true, submissions: subs, log: listLog_(role).filter(function (l) { return !closed[l.submissionId]; }) };
      }
      return { ok: true, submissions: subs, log: listLog_(role) };
    case 'stage':
      return stage_(body, role);
    case 'decide':
      if (role !== 'board') throw new Error('Only board members can do this');
      return decide_(body);
    case 'comment':
      if (role !== 'board') throw new Error('Only board members can do this');
      return comment_(body);
    default:
      throw new Error('Unknown action');
  }
}

function listSubmissions_() {
  return withLock_(function () {
    var sh = sheet_(SUBMISSIONS_SHEET, SUB_HEADERS);
    var idx = headerIndex_(sh);
    var values = sh.getDataRange().getValues();
    var out = [];
    var dirty = false;
    for (var r = 1; r < values.length; r++) {
      var row = values[r];
      if (row.every(function (c) { return c === '' || c === null; })) continue;
      // Rows pasted in by hand (e.g. a CSV backfill) get an ID + status automatically.
      if (!row[idx[COLS.id]]) {
        row[idx[COLS.id]] = nextId_(sh, idx, values);
        sh.getRange(r + 1, idx[COLS.id] + 1).setValue(row[idx[COLS.id]]);
        dirty = true;
      }
      if (!row[idx[COLS.status]]) {
        row[idx[COLS.status]] = 'Pending';
        sh.getRange(r + 1, idx[COLS.status] + 1).setValue('Pending');
        dirty = true;
      }
      var item = {};
      Object.keys(COLS).forEach(function (f) {
        if (f === 'raw') return;
        var i = idx[COLS[f]];
        item[f] = i === undefined ? '' : serialize_(row[i]);
      });
      out.push(item);
    }
    if (dirty) SpreadsheetApp.flush();
    return out;
  });
}

/** Board sees everything; volunteers see decisions and coordination, not board-only comments. */
function listLog_(role) {
  var sh = sheet_(LOG_SHEET, LOG_HEADERS);
  var idx = {};
  sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].forEach(function (h, i) { idx[String(h).trim()] = i; });
  var values = sh.getDataRange().getValues();
  var get = function (row, h) { return idx[h] === undefined ? '' : serialize_(row[idx[h]]); };
  var out = [];
  for (var r = 1; r < values.length; r++) {
    var v = values[r];
    var item = {
      timestamp: get(v, 'Timestamp'), submissionId: get(v, 'Submission ID'), speaker: get(v, 'Speaker'),
      member: get(v, 'By'), role: get(v, 'Role'), type: get(v, 'Type'), action: get(v, 'Action'),
      comment: get(v, 'Comment'), from: get(v, 'From'), to: get(v, 'To')
    };
    if (!item.submissionId) continue;
    if (role !== 'board' && item.type === 'Comment') continue;
    out.push(item);
  }
  return out;
}

function decide_(body) {
  var status = String(body.status || '');
  if (STATUSES.indexOf(status) === -1) throw new Error('Invalid status');
  var member = requireMember_(body);
  var comment = String(body.comment || '').trim().slice(0, 4000);

  return withLock_(function () {
    var sh = sheet_(SUBMISSIONS_SHEET, SUB_HEADERS);
    var idx = headerIndex_(sh);
    var found = findRow_(sh, idx, body.id);
    var prev = String(found.values[idx[COLS.status]] || 'Pending');
    if (body.expectedStatus && body.expectedStatus !== prev) {
      return { ok: false, conflict: true, error: 'This speaker was just updated to "' + prev + '" by someone else. Refresh to see the latest.' };
    }
    var now = new Date();
    var set = function (field, value) { sh.getRange(found.row, idx[COLS[field]] + 1).setValue(cellSafe_(value)); };
    set('status', status);
    if (status === 'Pending') {
      set('decidedBy', ''); set('decidedAt', ''); set('decisionComment', '');
    } else {
      set('decidedBy', member); set('decidedAt', now); set('decisionComment', comment);
    }
    var name = String(found.values[idx[COLS.name]] || '');
    var action = status === 'Pending' ? 'Reset to Pending' : status;
    log_([now, body.id, name, member, 'Board', 'Decision', action, comment, prev, status]);
    return { ok: true };
  });
}

function comment_(body) {
  var member = requireMember_(body);
  var comment = String(body.comment || '').trim().slice(0, 4000);
  if (!comment) throw new Error('Comment is empty');
  return withLock_(function () {
    var sh = sheet_(SUBMISSIONS_SHEET, SUB_HEADERS);
    var idx = headerIndex_(sh);
    var found = findRow_(sh, idx, body.id);
    var st = String(found.values[idx[COLS.status]] || 'Pending');
    log_([new Date(), body.id, String(found.values[idx[COLS.name]] || ''), member, 'Board', 'Comment', 'Comment', comment, st, st]);
    return { ok: true };
  });
}

/** Coordination stage of an approved speaker. Allowed for volunteers and the board. */
function stage_(body, role) {
  var member = requireMember_(body);
  var note = String(body.note || '').trim().slice(0, 4000);
  var stage = String(body.stage || '');
  var noteOnly = !stage;
  if (!noteOnly && STAGES.indexOf(stage) === -1) throw new Error('Invalid stage');
  var date = String(body.sessionDate || '').trim();
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Invalid session date');
  if (noteOnly && !note) throw new Error('Note is empty');

  return withLock_(function () {
    var sh = sheet_(SUBMISSIONS_SHEET, SUB_HEADERS);
    var idx = headerIndex_(sh);
    var found = findRow_(sh, idx, body.id);
    if (String(found.values[idx[COLS.status]]) !== 'Approved') {
      return { ok: false, conflict: true, error: 'Only approved speakers can be coordinated. This speaker is no longer approved – refresh to see the latest.' };
    }
    var prev = String(found.values[idx[COLS.stage]] || 'Not started');
    if (!noteOnly && body.expectedStage && body.expectedStage !== prev) {
      return { ok: false, conflict: true, error: 'This speaker was just moved to "' + prev + '" by someone else. Refresh to see the latest.' };
    }
    var now = new Date();
    var set = function (field, value) { sh.getRange(found.row, idx[COLS[field]] + 1).setValue(value); };
    var next = noteOnly ? prev : stage;
    if (!noteOnly) {
      set('stage', stage);
      if (date || stage === 'Session scheduled') set('sessionDate', date ? "'" + date : '');
    }
    set('coordinator', cellSafe_(member));
    set('stageUpdatedAt', now);
    set('coordinationNote', cellSafe_(note)); // the note belongs to this update
    var action = noteOnly ? 'Note' : stage + (date && stage === 'Session scheduled' ? ' (' + date + ')' : '');
    log_([now, body.id, String(found.values[idx[COLS.name]] || ''), member, role === 'board' ? 'Board' : 'Volunteer', 'Coordination', action, note, prev, next]);
    return { ok: true };
  });
}

function log_(row) {
  sheet_(LOG_SHEET, LOG_HEADERS).appendRow(row.map(cellSafe_));
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

function sheet_(name, headers) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
    return sh;
  }
  // add any columns introduced by a newer version of this script
  var have = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0].map(function (h) { return String(h).trim(); });
  var missing = headers.filter(function (h) { return have.indexOf(h) === -1; });
  if (missing.length) {
    sh.getRange(1, sh.getLastColumn() + 1, 1, missing.length).setValues([missing]).setFontWeight('bold');
  }
  return sh;
}

function headerIndex_(sh) {
  var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  var idx = {};
  headers.forEach(function (h, i) { idx[String(h).trim()] = i; });
  var missing = [COLS.id, COLS.status, COLS.name].filter(function (h) { return idx[h] === undefined; });
  if (missing.length) throw new Error('Sheet "' + sh.getName() + '" is missing columns: ' + missing.join(', '));
  return idx;
}

function findRow_(sh, idx, id) {
  if (!id) throw new Error('Missing submission id');
  var values = sh.getDataRange().getValues();
  for (var r = 1; r < values.length; r++) {
    if (String(values[r][idx[COLS.id]]) === String(id)) return { row: r + 1, values: values[r] };
  }
  throw new Error('Submission not found: ' + id);
}

function nextId_(sh, idx, values) {
  values = values || sh.getDataRange().getValues();
  var max = 0;
  for (var r = 1; r < values.length; r++) {
    var m = /(\d+)$/.exec(String(values[r][idx[COLS.id]] || ''));
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return 'SPK-' + ('0000' + (max + 1)).slice(-4);
}

function requireMember_(body) {
  var m = String(body.member || '').trim();
  if (!m) throw new Error('Missing board member');
  return m.slice(0, 80);
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function serialize_(v) {
  if (v instanceof Date) return v.toISOString();
  return v === null || v === undefined ? '' : String(v);
}

/** Stops values like "=IMPORTXML(...)" from being treated as formulas. */
function cellSafe_(v) {
  // Leading ' stores the value as plain text: blocks formulas (= + - @) and stops
  // Sheets turning phone numbers into numbers (losing the 0) or text into dates.
  if (typeof v === 'string' && (/^[=+\-@]/.test(v) || /^[\d\s().\/:-]+$/.test(v))) return "'" + v;
  return v;
}

function prop_(k) {
  var v = PropertiesService.getScriptProperties().getProperty(k);
  if (!v) throw new Error('Server not configured: run setup() first');
  return v;
}

function safeEqual_(a, b) {
  a = String(a || ''); b = String(b || '');
  if (!a || a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function parseJsonBody_(e) {
  if (!e || !e.postData || !e.postData.contents) return null;
  var t = String(e.postData.type || '');
  if (t.indexOf('json') === -1 && t.indexOf('text/plain') === -1) return null;
  try { return JSON.parse(e.postData.contents); } catch (_) { return null; }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
