/* PMI UAE Chapter — Speaker Approvals front end.
 * Shared by both apps. <body data-mode="board"> or <body data-mode="volunteer">.
 * The volunteer server has no write endpoints, so this flag only changes the UI. */
(() => {
  const MODE = document.body.dataset.mode === 'board' ? 'board' : 'volunteer';
  const STATUSES = ['Pending', 'Approved', 'Rejected', 'On Hold', 'Closed'];
  const state = {
    user: null,
    submissions: [],
    log: [],
    filter: MODE === 'board' ? 'Pending' : 'Approved',
    query: '',
    sort: 'newest',
    selectedId: null,
    stageFilter: 'All',
    format: '',
    reviews: [],
    settings: { requiredApprovals: 1, maxReviewers: 3 },
    drafts: {}, // unsaved scorecards and comments, kept across refreshes
    busy: false,
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const cls = (status) => 's-' + String(status || 'Pending').replace(/\s/g, '');
  // "Closed" is stored in the Sheet; on screen it is called "Archived" (test entries, spam, duplicates)
  // so it is not mistaken for "finished with this speaker".
  const label = (st) => (st === 'Closed' ? 'Archived' : st);
  const statusOf = (s) => (STATUSES.includes(s.status) ? s.status : 'Pending');
  // Coordination of approved speakers (volunteers + board)
  const STAGES = ['Not started', 'In communication', 'Session scheduled', 'Completed', 'Not proceeding'];
  const stageOf = (s) => (STAGES.includes(s.stage) ? s.stage : 'Not started');
  // Approved speakers whose coordination is finished move to "Past speakers" on their own,
  // so the Approved tab only lists who still needs scheduling.
  const PAST = 'Past speakers';
  const DONE_STAGES = ['Completed', 'Not proceeding'];
  const tabOf = (s) => (statusOf(s) === 'Approved' && DONE_STAGES.includes(stageOf(s)) ? PAST : statusOf(s));
  // Board scorecard (agreed criteria) and event suitability
  const CRITERIA = [
    ['relevance', 'Topic relevance', 'Relevance to PMI, project management, leadership, business or industry topics'],
    ['expertise', 'Expertise & experience', 'Knowledge, professional experience and credibility in the subject'],
    ['value', 'Audience value', 'Practical insights, learning value and takeaways for attendees'],
    ['communication', 'Communication & engagement', 'Ability to communicate clearly, engage an audience and deliver'],
  ];
  const FORMATS = [
    ['f2f', 'Face-to-face', 'Stage presence, audience engagement, delivering in person'],
    ['webinar', 'Webinar', 'Communicating well online, focused content'],
    ['panel', 'Panel discussion', 'Sharing perspectives, interacting with other speakers'],
    ['workshop', 'Industry workshop', 'Hands-on expertise, facilitating interactive learning'],
  ];
  const SUIT = ['Yes', 'Maybe', 'No'];
  const bandOf = (t) => (t >= 17 ? 'Highly recommended' : t >= 14 ? 'Recommended' : t >= 10 ? 'Consider' : 'Not recommended');
  const bandCls = (b) => 'b-' + String(b || '').replace(/\s/g, '');
  const reviewsOf = (s) => state.reviews.filter((r) => r.submissionId === s.id);
  const myReview = (s) => reviewsOf(s).find((r) => r.reviewer === state.user);
  const fmtScore = (n) => String(Math.round(Number(n) * 10) / 10);
  const stageCls = (stage) => 'g-' + String(stage).replace(/\s/g, '');
  const fmtDay = (d) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || ''));
    if (!m) return d ? String(d) : '';
    return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  };

  const icons = {
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
    phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/></svg>',
    linkedin: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M20.4 20.5h-3.6v-5.6c0-1.3 0-3-1.8-3s-2.1 1.4-2.1 2.9v5.7H9.3V9h3.4v1.6c.5-.9 1.6-1.8 3.4-1.8 3.6 0 4.3 2.4 4.3 5.5v6.2zM5.3 7.4a2.1 2.1 0 1 1 0-4.2 2.1 2.1 0 0 1 0 4.2zM7.1 20.5H3.5V9h3.6v11.5z"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4v16l13-8z"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="m5 12 5 5L20 7"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M9 6v12M15 6v12"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a9 9 0 1 1-2.6-6.4L21 8"/><path d="M21 3v5h-5"/></svg>',
    chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>',
    archive: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4"/></svg>',
    link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.1 0l3-3a5 5 0 0 0-7.1-7.1l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.1 0l-3 3a5 5 0 0 0 7.1 7.1l1.7-1.7"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 18l-6-6 6-6"/></svg>',
  };
  const statusIcon = { Approved: icons.check, Rejected: icons.x, 'On Hold': icons.pause, Pending: icons.clock, Closed: icons.archive };

  /* ---------- formatting ---------- */
  const fmtDate = (iso, withTime = false) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d)) return String(iso);
    const opts = { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Dubai' };
    if (withTime) Object.assign(opts, { hour: 'numeric', minute: '2-digit' });
    return d.toLocaleString('en-GB', opts);
  };
  const ago = (iso) => {
    const d = new Date(iso);
    if (isNaN(d)) return '';
    const days = Math.floor((Date.now() - d) / 86400000);
    if (days < 1) return 'Today';
    if (days === 1) return 'Yesterday';
    if (days < 30) return `${days} days ago`;
    return fmtDate(iso);
  };
  const safeUrl = (u) => {
    u = String(u || '').trim();
    if (!u) return '';
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u.replace(/^\/+/, '');
    try {
      const url = new URL(u);
      return /^https?:$/.test(url.protocol) ? url.href : '';
    } catch { return ''; }
  };
  const initials = (n) => String(n || '?').split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();
  const paragraphs = (t) => (t ? `<p>${esc(t)}</p>` : '<p class="muted">Not provided</p>');

  /* ---------- API ---------- */
  async function api(path, opts = {}) {
    const res = await fetch('/api/' + path, {
      credentials: 'same-origin',
      ...opts,
      headers: opts.body ? { 'content-type': 'application/json' } : undefined,
    });
    let data = {};
    try { data = await res.json(); } catch { /* ignore */ }
    if (res.status === 401 && path !== 'login') { showLogin(); throw new Error('Please sign in again'); }
    if (!res.ok || data.ok === false) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  function toast(msg, isError = false) {
    document.querySelectorAll('.toast').forEach((t) => t.remove());
    const t = document.createElement('div');
    t.className = 'toast' + (isError ? ' error' : '');
    t.setAttribute('role', 'status');
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), isError ? 6000 : 3200);
  }

  /* ---------- confirm dialog ---------- */
  // Every status change asks first, so a stray tap on a phone changes nothing.
  function confirmDialog({ title, body = '', confirmLabel = 'Confirm', tone = 'approve', option = '' }) {
    return new Promise((resolve) => {
      const prev = document.activeElement;
      const wrap = document.createElement('div');
      wrap.className = 'modal-backdrop';
      wrap.innerHTML = `<div class="modal" role="alertdialog" aria-modal="true" aria-labelledby="m-title" aria-describedby="m-body">
        <h3 id="m-title">${esc(title)}</h3>
        <div id="m-body" class="m-body">${body}</div>
        ${option ? `<label class="m-option"><input type="checkbox" id="m-option"> <span>${esc(option)}</span></label>` : ''}
        <div class="m-actions">
          <button type="button" class="btn btn-ghost" data-m="no">Cancel</button>
          <button type="button" class="btn btn-${tone}" data-m="yes">${esc(confirmLabel)}</button>
        </div>
      </div>`;
      // Resolves false on cancel, or { option } (the tick box) on confirm.
      const close = (v) => {
        const opt = !!wrap.querySelector('#m-option')?.checked;
        document.removeEventListener('keydown', onKey, true);
        wrap.remove();
        if (prev && prev.focus) prev.focus();
        resolve(v ? { option: opt } : false);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); close(false); }
        if (e.key === 'Tab') { // keep focus inside the dialog
          const f = [...wrap.querySelectorAll('button, input')];
          const i = f.indexOf(document.activeElement);
          e.preventDefault();
          f[(i + (e.shiftKey ? f.length - 1 : 1)) % f.length].focus();
        }
      };
      wrap.addEventListener('click', (e) => { if (e.target === wrap) close(false); });
      wrap.querySelector('[data-m="no"]').addEventListener('click', () => close(false));
      wrap.querySelector('[data-m="yes"]').addEventListener('click', () => close(true));
      document.addEventListener('keydown', onKey, true);
      document.body.appendChild(wrap);
      wrap.querySelector('[data-m="no"]').focus(); // safe default
    });
  }

  /* ---------- saving overlay ---------- */
  // Blocks the whole screen until the change is saved and the list has reloaded.
  let savingEl = null;
  const warnLeave = (e) => { e.preventDefault(); e.returnValue = ''; };
  function saving(on, label = 'Saving…') {
    if (on) {
      if (!savingEl) {
        savingEl = document.createElement('div');
        savingEl.className = 'saving';
        savingEl.setAttribute('role', 'status');
        savingEl.setAttribute('aria-live', 'assertive');
        document.body.appendChild(savingEl);
      }
      savingEl.innerHTML = `<div class="saving-card"><span class="spinner" aria-hidden="true"></span><span>${esc(label)}</span></div>`;
      document.body.setAttribute('aria-busy', 'true');
      window.addEventListener('beforeunload', warnLeave);
    } else {
      if (savingEl) { savingEl.remove(); savingEl = null; }
      document.body.removeAttribute('aria-busy');
      window.removeEventListener('beforeunload', warnLeave);
    }
  }

  /* ---------- views ---------- */
  const loginView = $('#login');
  const appView = $('#app');

  function showLogin() {
    appView.hidden = true;
    loginView.hidden = false;
    setTimeout(() => ($('#username') || $('#password'))?.focus(), 50);
  }

  async function showApp() {
    loginView.hidden = true;
    appView.hidden = false;
    $('#who-name').textContent = state.user;
    $('#who-avatar').textContent = initials(state.user);
    await load();
    openFromHash(); // a shared link survives sign-in
  }

  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#login-btn');
    const err = $('#login-error');
    err.textContent = '';
    btn.disabled = true;
    btn.textContent = 'Signing in…';
    try {
      const body = { password: $('#password').value };
      if ($('#username')) body.username = $('#username').value;
      const data = await api('login', { method: 'POST', body: JSON.stringify(body) });
      state.user = data.name;
      $('#password').value = '';
      await showApp();
    } catch (ex) {
      err.textContent = ex.message;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Sign in';
    }
  });

  $('#logout').addEventListener('click', async () => {
    try { await api('logout', { method: 'POST', body: '{}' }); } catch { /* ignore */ }
    state.user = null;
    state.submissions = [];
    showLogin();
  });

  $('#refresh').addEventListener('click', () => load(true));
  $('#search').addEventListener('input', (e) => { state.query = e.target.value; renderList(); });
  $('#sort').addEventListener('change', (e) => { state.sort = e.target.value; renderList(); });
  if (MODE === 'board') $('#sort').insertAdjacentHTML('beforeend', '<option value="score">Highest score</option>');
  $('#format').addEventListener('change', (e) => { state.format = e.target.value; renderList(); });

  async function load(announce = false) {
    const btn = $('#refresh');
    btn.querySelector('svg')?.classList.add('spin');
    if (!state.submissions.length) $('#list').innerHTML = '<li class="skeleton"></li>'.repeat(4);
    try {
      const data = await api('submissions');
      state.submissions = data.submissions || [];
      state.log = data.log || [];
      state.reviews = data.reviews || [];
      state.settings = { requiredApprovals: 1, maxReviewers: 3, ...(data.settings || {}) };
      renderAll();
      if (announce) toast('Up to date');
    } catch (ex) {
      if (!state.submissions.length) $('#list').innerHTML = `<li class="empty"><strong>Couldn’t load speakers</strong>${esc(ex.message)}</li>`;
      toast(ex.message, true);
    } finally {
      btn.querySelector('svg')?.classList.remove('spin');
    }
  }

  function renderAll() {
    renderTabs();
    renderStageFilter();
    renderList();
    renderDetail();
  }

  function renderTabs() {
    const counts = Object.fromEntries([...STATUSES, PAST].map((s) => [s, 0]));
    state.submissions.forEach((s) => counts[tabOf(s)]++);
    const order = MODE === 'board' ? ['Pending', 'Approved', 'On Hold', 'Rejected', PAST, 'All', 'Closed'] : ['Approved', PAST, 'Pending', 'On Hold', 'Rejected', 'All'];
    $('#tabs').innerHTML = order.map((s) => {
      const n = s === 'All' ? state.submissions.length - counts.Closed : counts[s];
      const dot = s === 'All' ? '' : `<i class="${cls(s)}" style="background:var(--status-color)"></i>`;
      return `<button class="tab${s === 'Closed' ? ' tab-quiet' : ''}" data-filter="${s}" aria-pressed="${state.filter === s}"><span class="n">${n}</span><span class="l">${dot}${label(s)}</span></button>`;
    }).join('');
    $('#tabs').querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
      state.filter = b.dataset.filter;
      state.stageFilter = 'All';
      renderTabs();
      renderStageFilter();
      renderList();
    }));
  }

  // Second-level filter by coordination stage, shown on the Approved tab
  function renderStageFilter() {
    const box = $('#stage-filter');
    if (state.filter !== 'Approved' && state.filter !== PAST) { box.hidden = true; return; }
    const inTab = state.submissions.filter((s) => tabOf(s) === state.filter);
    const groups = state.filter === PAST ? DONE_STAGES : STAGES.filter((g) => !DONE_STAGES.includes(g));
    const count = (g) => (g === 'All' ? inTab.length : inTab.filter((s) => stageOf(s) === g).length);
    box.hidden = false;
    box.innerHTML = ['All', ...groups].map((g) =>
      `<button class="stage-chip ${g === 'All' ? '' : stageCls(g)}" data-stage="${esc(g)}" aria-pressed="${state.stageFilter === g}">${esc(g)} <b>${count(g)}</b></button>`).join('');
    box.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      state.stageFilter = b.dataset.stage;
      renderStageFilter();
      renderList();
    }));
  }

  function visible() {
    const q = state.query.trim().toLowerCase();
    return state.submissions
      .filter((s) => (state.filter === 'All' ? statusOf(s) !== 'Closed' : tabOf(s) === state.filter))
      .filter((s) => state.stageFilter === 'All' || stageOf(s) === state.stageFilter)
      .filter((s) => !state.format || String(s.suitableFor || '').split(/,\s*/).some((f) => f.replace(' (maybe)', '') === state.format))
      .filter((s) => !q || [s.name, s.email, s.topic, s.description, s.about, s.decidedBy, s.coordinator, s.id].join(' ').toLowerCase().includes(q))
      .sort((a, b) => {
        if (state.sort === 'name') return String(a.name).localeCompare(String(b.name));
        if (state.sort === 'score') return (Number(b.avgScore) || 0) - (Number(a.avgScore) || 0);
        const da = new Date(a.submittedAt).getTime() || 0;
        const db = new Date(b.submittedAt).getTime() || 0;
        return state.sort === 'oldest' ? da - db : db - da;
      });
  }

  function renderList() {
    const items = visible();
    const list = $('#list');
    if (!items.length) {
      const msg = state.format ? `No speakers here are marked suitable for ${state.format} yet.` : state.query ? 'No speakers match your search.' : state.filter === 'Pending' ? 'Nothing waiting for a decision. 🎉'
        : state.filter === 'Approved' ? 'No approved speakers waiting to be scheduled.'
        : state.filter === PAST ? 'No past speakers yet. Speakers move here once their coordination is marked Completed or Not proceeding.'
        : `No ${state.filter.toLowerCase()} speakers yet.`;
      list.innerHTML = `<li class="empty"><strong>All clear</strong>${esc(msg)}</li>`;
      return;
    }
    list.innerHTML = items.map((s, i) => {
      const st = statusOf(s);
      const by = st !== 'Pending' && s.decidedBy ? ` · by ${esc(s.decidedBy)}` : '';
      return `<li><button class="item ${cls(st)}" data-id="${esc(s.id)}" aria-current="${s.id === state.selectedId}" style="animation-delay:${Math.min(i, 12) * 25}ms">
        <div class="row1"><span class="name">${esc(s.name || 'Unnamed')}</span><span class="date">${esc(ago(s.submittedAt))}</span></div>
        <div class="topic">${esc(s.topic || s.description || '—')}</div>
        <div class="meta"><span class="pill ${cls(st)}">${esc(label(st))}</span>${st === 'Approved' ? `<span class="chip stage ${stageCls(stageOf(s))}">${esc(stageOf(s))}${stageOf(s) === 'Session scheduled' && s.sessionDate ? ' · ' + esc(fmtDay(s.sessionDate)) : ''}</span>` : ''}${s.mode ? `<span class="chip">${esc(s.mode)}</span>` : ''}${scoreBadge(s)}<span>${esc(s.id)}${by}</span></div>
      </button></li>`;
    }).join('');
    list.querySelectorAll('.item').forEach((b) => b.addEventListener('click', () => select(b.dataset.id)));
  }

  // Board: average score and review count. Volunteers: the recommendation only.
  function scoreBadge(s) {
    if (MODE === 'board' && s.avgScore !== '' && s.avgScore != null) {
      return `<span class="score ${bandCls(s.recommendation)}" title="${esc(s.recommendation)} · ${esc(s.reviewCount)} of ${state.settings.maxReviewers} reviews">${esc(fmtScore(s.avgScore))}<small>/20</small></span>`;
    }
    if (MODE === 'board' && s.reviewCount) return `<span class="score">${esc(s.reviewCount)}/${state.settings.maxReviewers} reviews</span>`;
    if (MODE !== 'board' && s.recommendation) return `<span class="score ${bandCls(s.recommendation)}">${esc(s.recommendation)}</span>`;
    return '';
  }

  /* ---------- direct links: …/#SPK-0068 opens that speaker ---------- */
  const idFromHash = () => {
    const m = /^#\/?(SPK-\d+)$/i.exec(decodeURIComponent(location.hash || ''));
    return m ? m[1].toUpperCase() : null;
  };
  const linkFor = (id) => location.origin + location.pathname + '#' + id;
  function setHash(id, push) {
    const url = id ? '#' + id : location.pathname + location.search;
    if ((idFromHash() || null) === (id || null)) return;
    history[push ? 'pushState' : 'replaceState'](null, '', url);
  }
  // Opens the speaker named in the link, switching to the tab they are in.
  function openFromHash() {
    const id = idFromHash();
    if (!id) { if (state.selectedId) select(null, { fromHash: true }); return; }
    if (!state.submissions.length) return; // not loaded yet; load() calls this again
    const s = state.submissions.find((x) => x.id === id);
    if (!s) {
      toast(MODE === 'board' ? `Speaker ${id} was not found. They may have been removed.` : `Speaker ${id} is not available.`, true);
      setHash(null, false);
      return;
    }
    state.filter = tabOf(s);
    state.stageFilter = 'All';
    state.query = ''; state.format = '';
    if ($('#search')) $('#search').value = '';
    if ($('#format')) $('#format').value = '';
    renderTabs(); renderStageFilter();
    select(id, { fromHash: true });
    document.querySelector(`#list [data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' });
  }
  window.addEventListener('popstate', () => { if (state.user) openFromHash(); });
  window.addEventListener('hashchange', () => { if (state.user) openFromHash(); });

  function select(id, { fromHash = false } = {}) {
    if (!fromHash) setHash(id, true);
    state.selectedId = id;
    appView.classList.toggle('has-selection', !!id);
    renderList();
    renderDetail();
    if (id && window.matchMedia('(max-width: 980px)').matches) window.scrollTo({ top: 0 });
  }

  function renderDetail() {
    const box = $('#detail');
    const s = state.submissions.find((x) => x.id === state.selectedId);
    appView.classList.toggle('has-selection', !!s);
    if (!s) {
      box.innerHTML = `<div class="detail-empty"><div><div class="mark"><span style="height:14px"></span><span style="height:24px"></span><span style="height:34px"></span><span style="height:24px"></span><span style="height:14px"></span></div>
        <strong style="font-family:var(--serif);font-size:20px;font-weight:500;color:var(--ink)">Select a speaker</strong><br>${MODE === 'board' ? 'Their proposal, decision controls and history will appear here.' : 'Their proposal, contact details and approval will appear here.'}</div></div>`;
      return;
    }
    const st = statusOf(s);
    const linkedin = safeUrl(s.linkedin);
    const video = safeUrl(s.video);
    const history = state.log.filter((l) => l.submissionId === s.id).sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

    const decision = st === 'Pending'
      ? `<div class="decision ${cls(st)}"><span class="icon">${icons.clock}</span><div><strong>Awaiting a board decision</strong><div class="when">Submitted ${esc(fmtDate(s.submittedAt, true))}</div></div></div>`
      : `<div class="decision ${cls(st)}"><span class="icon">${statusIcon[st]}</span><div>
          <strong>${esc(label(st))}</strong> by <strong>${esc(s.decidedBy || 'Unknown')}</strong>
          <div class="when">${esc(fmtDate(s.decidedAt, true))}</div>
          ${s.decisionComment ? `<blockquote>${esc(s.decisionComment)}</blockquote>` : ''}
        </div></div>`;

    box.innerHTML = `
      <div class="d-head">
        <button class="btn btn-ghost back" id="back">${icons.back} All speakers</button>
        <div class="top">
          <div><div class="id">${esc(s.id)} · SUBMITTED ${esc(fmtDate(s.submittedAt).toUpperCase())}</div><h2>${esc(s.name || 'Unnamed')}</h2></div>
          <span class="pill ${cls(st)}">${esc(label(st))}</span>
        </div>
        <div class="contacts">
          ${s.email ? `<a class="contact" href="mailto:${esc(s.email)}">${icons.mail}${esc(s.email)}</a>` : ''}
          ${s.phone ? `<a class="contact" href="tel:${esc(String(s.phone).replace(/[^\d+]/g, ''))}">${icons.phone}${esc(s.phone)}</a>` : ''}
          ${linkedin ? `<a class="contact" href="${esc(linkedin)}" target="_blank" rel="noopener noreferrer">${icons.linkedin}LinkedIn</a>` : ''}
          <button type="button" class="contact copy-link" id="copy-link" title="Copy a direct link to this speaker">${icons.link}Copy link</button>
        </div>
      </div>
      ${decision}
      ${st === 'Approved' ? renderCoordination(s) : ''}
      ${renderReviews(s)}
      <div class="d-body">
        <div class="section"><h3>What they’d like to talk about</h3>${s.topic ? `<p class="lead">${esc(s.topic)}</p>` : paragraphs('')}</div>
        <div class="section"><h3>Topic, key message &amp; takeaways</h3>${paragraphs(s.description)}</div>
        <div class="section"><h3>Why it’s relevant to our audience</h3>${paragraphs(s.relevance)}</div>
        <div class="section"><h3>About the speaker</h3>${paragraphs(s.about)}</div>
        <div class="section"><h3>Details</h3><div class="facts">
          <div><span>Mode</span>${esc(s.mode || '—')}</div>
          <div><span>Submitted</span>${esc(fmtDate(s.submittedAt, true) || '—')}</div>
          <div><span>Reference</span>${esc(s.id)}</div>
        </div></div>
        <div class="section"><h3>Intro video</h3>${video
          ? `<a class="video-link" href="${esc(video)}" target="_blank" rel="noopener noreferrer"><span class="play">${icons.play}</span><span><b>Watch intro video</b><small>${esc(video)}</small></span></a>`
          : '<p class="muted">No video shared</p>'}</div>
        <div class="section"><h3>Activity</h3>${renderTimeline(history)}</div>
      </div>
      ${MODE === 'board' ? renderDock(st, s) : ''}`;

    $('#back')?.addEventListener('click', () => select(null));
    $('#copy-link')?.addEventListener('click', async () => {
      const url = linkFor(s.id);
      try {
        await navigator.clipboard.writeText(url);
        toast('Link copied. Paste it anywhere to open this speaker.');
      } catch {
        window.prompt('Copy this link:', url);
      }
    });
    if (MODE === 'board') wireDock(s);
    if (st === 'Approved') wireCoordination(s);
  }

  function suitChips(text) {
    const parts = String(text || '').split(/,\s*/).filter(Boolean);
    if (!parts.length) return '';
    return parts.map((p) => `<span class="fmt${/\(maybe\)/.test(p) ? ' maybe' : ''}">${esc(p.replace(' (maybe)', ''))}${/\(maybe\)/.test(p) ? ' <small>maybe</small>' : ''}</span>`).join('');
  }

  function renderReviews(s) {
    const list = reviewsOf(s);
    if (MODE !== 'board') {
      if (!s.recommendation && !s.suitableFor) return '';
      return `<div class="reviews"><div class="rv-head"><h3>Board recommendation</h3>
        ${s.recommendation ? `<span class="band ${bandCls(s.recommendation)}">${esc(s.recommendation)}</span>` : ''}</div>
        ${s.suitableFor ? `<div class="rv-suit"><span class="muted">Suitable for</span> ${suitChips(s.suitableFor)}</div>` : ''}</div>`;
    }
    const { requiredApprovals: need, maxReviewers: max } = state.settings;
    const approvals = list.filter((r) => r.vote === 'Approved').length;
    const head = `<div class="rv-head"><h3>Board review</h3>
      <span class="muted">${list.length} of ${max} reviews</span>
      ${need > 1 && statusOf(s) !== 'Approved' ? `<span class="muted">· ${approvals} of ${need} approvals</span>` : ''}
      ${s.avgScore !== '' && s.avgScore != null ? `<span class="rv-avg">Average <b>${esc(fmtScore(s.avgScore))}</b>/20</span><span class="band ${bandCls(s.recommendation)}">${esc(s.recommendation)}</span>` : ''}</div>`;
    if (!list.length) return `<div class="reviews">${head}<p class="muted">No scorecards yet. Fill in yours below.</p></div>`;
    return `<div class="reviews">${head}
      ${s.suitableFor ? `<div class="rv-suit"><span class="muted">Suitable for</span> ${suitChips(s.suitableFor)}</div>` : ''}
      <ul class="rv-list">${list.map((r) => `<li>
        <div class="rv-who"><b>${esc(r.reviewer)}</b>${r.vote ? `<span class="pill ${cls(r.vote)}">${esc(r.vote === 'Approved' ? 'Approved' : r.vote)}</span>` : ''}
          <span class="rv-total">${r.total !== '' ? `<b>${esc(r.total)}</b>/20 <span class="band ${bandCls(r.recommendation)}">${esc(r.recommendation)}</span>` : '<span class="muted">Not fully scored</span>'}</span></div>
        <div class="rv-scores">${CRITERIA.map(([k, label]) => `<span title="${esc(label)}">${esc(label.split(' ')[0].replace('&', ''))} <b>${esc(r.scores[k] || '–')}</b></span>`).join('')}</div>
        <div class="rv-formats">${FORMATS.map(([k, label]) => r.suitability[k] ? `<span class="fs fs-${esc(r.suitability[k])}">${esc(label)}: ${esc(r.suitability[k])}</span>` : '').join('')}</div>
        ${r.comment ? `<div class="t-comment">${esc(r.comment)}</div>` : ''}
        <div class="t-time">${esc(fmtDate(r.timestamp, true))}</div>
      </li>`).join('')}</ul></div>`;
  }

  function renderCoordination(s) {
    const g = stageOf(s);
    const steps = STAGES.slice(0, 4);
    const at = steps.indexOf(g);
    const stepper = g === 'Not proceeding'
      ? `<div class="stopped">${icons.x} Not proceeding</div>`
      : `<ol class="stepper">${steps.map((x, i) => `<li class="${i < at ? 'done' : i === at ? 'now' : ''}"><span class="bullet">${i < at ? icons.check : i + 1}</span>${esc(x)}</li>`).join('')}</ol>`;
    const next = g === 'Not started' ? 'In communication' : g === 'In communication' ? 'Session scheduled' : g === 'Session scheduled' ? 'Completed' : g;
    return `<section class="coord ${stageCls(g)}">
      <div class="coord-head">
        <div><div class="eyebrow">Speaker coordination</div>
          <div class="coord-now">${esc(g)}${s.sessionDate && g !== 'Not proceeding' ? ` <span class="muted">· session ${esc(fmtDay(s.sessionDate))}</span>` : ''}</div>
          ${s.coordinator ? `<div class="when">Last update by <b>${esc(s.coordinator)}</b> · ${esc(fmtDate(s.stageUpdatedAt, true))}</div>` : '<div class="when">No one has picked this up yet.</div>'}
          ${s.coordinationNote ? `<blockquote>${esc(s.coordinationNote)}</blockquote>` : ''}
        </div>
        <button class="btn" id="coord-toggle" aria-expanded="false">Update progress</button>
      </div>
      ${stepper}
      <form id="coord-form" class="coord-form" hidden>
        <div class="coord-grid">
          <label><span>Stage</span><select id="coord-stage" class="input">${STAGES.map((x) => `<option ${x === next ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
          <label><span>Session date <em class="muted">(when scheduled)</em></span><input id="coord-date" class="input" type="date" value="${esc(/^\d{4}-\d{2}-\d{2}/.test(s.sessionDate) ? s.sessionDate.slice(0, 10) : '')}"></label>
        </div>
        <label><span>Note <em class="muted">(optional)</em></span><textarea id="coord-note" class="input" rows="2" maxlength="4000" placeholder="e.g. Called the speaker, waiting for their slides. Proposed 12 March, 7pm."></textarea></label>
        <div class="actions"><button class="btn btn-primary" type="submit">Save update</button><button class="btn btn-ghost" type="button" id="coord-note-only">Add note only</button><button class="btn btn-ghost" type="button" id="coord-cancel">Cancel</button></div>
        <div class="hint">Saved as <b>${esc(state.user)}</b> and recorded in the activity log.</div>
      </form>
    </section>`;
  }

  function wireCoordination(s) {
    const form = $('#coord-form');
    const toggle = $('#coord-toggle');
    const open = (v) => { form.hidden = !v; toggle.hidden = v; toggle.setAttribute('aria-expanded', v); if (v) $('#coord-stage').focus(); };
    toggle.addEventListener('click', () => open(true));
    $('#coord-cancel').addEventListener('click', () => open(false));
    const send = async (payload, okMsg) => {
      if (state.busy) return;
      state.busy = true;
      form.querySelectorAll('button').forEach((b) => (b.disabled = true));
      saving(true);
      try {
        await api('stage', { method: 'POST', body: JSON.stringify({ id: s.id, ...payload }) });
        saving(true, 'Saved. Refreshing…');
        await load();
        toast(okMsg);
      } catch (ex) {
        toast(ex.message, true);
        if (/refresh/i.test(ex.message)) await load();
      } finally {
        saving(false);
        state.busy = false;
        form.querySelectorAll('button').forEach((b) => (b.disabled = false));
      }
    };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const stage = $('#coord-stage').value;
      const sessionDate = $('#coord-date').value;
      if (stage === 'Session scheduled' && !sessionDate) { toast('Please pick the session date', true); $('#coord-date').focus(); return; }
      send({ stage, sessionDate, note: $('#coord-note').value.trim(), expectedStage: stageOf(s) }, `${s.name}: ${stage}`);
    });
    $('#coord-note-only').addEventListener('click', () => {
      const note = $('#coord-note').value.trim();
      if (!note) { toast('Write a note first', true); $('#coord-note').focus(); return; }
      send({ note }, 'Note added');
    });
  }

  function renderTimeline(items) {
    if (!items.length) return '<p class="muted">No activity yet.</p>';
    return `<ul class="timeline">${items.map((l) => {
      let verb, c;
      if (l.type === 'Comment') { verb = 'commented <span class="muted">(board only)</span>'; c = 's-Comment'; }
      else if (l.type === 'Coordination') {
        verb = l.action === 'Note' ? 'added a coordination note' : `moved coordination to <b>${esc(l.action)}</b>`;
        c = 'is-coord ' + stageCls(l.to);
      } else if (l.type === 'Review') { verb = `submitted a scorecard · <b>${esc(l.action.replace(/^Scorecard\s*/, ''))}</b>`; c = 's-Comment'; }
      else if (/^Approval \d/.test(l.action)) { verb = `approved (<b>${esc(l.action.replace('Approval ', ''))}</b> approvals needed)`; c = 's-Approved'; }
      else { verb = l.action === 'Reset to Pending' ? 'moved back to Pending' : (l.action === 'Closed' ? 'archived it <span class="muted">(test / spam / duplicate)</span>' : `marked as <b>${esc(l.action)}</b>`); c = cls(l.to); }
      const role = l.role === 'Volunteer' ? ' <span class="role">Volunteer</span>' : '';
      return `<li class="${c}"><span class="dot"></span>
        <div class="t-head"><b>${esc(l.member)}</b>${role} ${verb}</div>
        <div class="t-time">${esc(fmtDate(l.timestamp, true))}${l.from && l.from !== l.to ? ` · was ${esc(label(l.from))}` : ''}</div>
        ${l.comment ? `<div class="t-comment">${esc(l.comment)}</div>` : ''}</li>`;
    }).join('')}</ul>`;
  }

  function renderScorecard(s) {
    const mine = myReview(s);
    const others = reviewsOf(s).filter((r) => r.reviewer !== state.user);
    const max = state.settings.maxReviewers;
    if (!mine && others.length >= max) {
      return `<div class="scorecard full"><p>${max} board members have already reviewed this speaker (${others.map((r) => esc(r.reviewer)).join(', ')}). You can still comment, put on hold, reject or close.</p></div>`;
    }
    const d = state.drafts[s.id]?.card || (mine ? { scores: { ...mine.scores }, suitability: { ...mine.suitability } } : { scores: {}, suitability: {} });
    const st = statusOf(s);
    const open = state.drafts[s.id]?.open ?? (!mine && (st === 'Pending' || st === 'On Hold'));
    const total = CRITERIA.every(([k]) => +d.scores[k]) ? CRITERIA.reduce((t, [k]) => t + +d.scores[k], 0) : null;
    const seg = (name, k, opts, val) => `<div class="seg" role="radiogroup" aria-label="${esc(name)}">${opts.map((o) =>
      `<button type="button" role="radio" aria-checked="${String(val) === String(o)}" data-k="${k}" data-v="${o}">${o}</button>`).join('')}</div>`;
    return `<div class="scorecard${open ? ' open' : ''}">
      <button type="button" class="sc-toggle" aria-expanded="${open}">
        <span><b>${mine ? 'Your scorecard' : 'Score this speaker'}</b>${mine && mine.total !== '' ? ` · ${esc(mine.total)}/20 ${esc(mine.recommendation)}` : ''}</span>
        <span class="muted">${open ? 'Hide' : mine ? 'Edit' : 'Open'}</span>
      </button>
      <div class="sc-body" ${open ? '' : 'hidden'}>
        <div class="sc-total" aria-live="polite"><span><b>${total ?? '–'}</b>/20</span>${total != null ? `<span class="band ${bandCls(bandOf(total))}">${bandOf(total)}</span>` : '<span class="muted">Score all four to see the recommendation</span>'}</div>
        ${CRITERIA.map(([k, label, hint]) => `<div class="sc-row"><div class="sc-label">${esc(label)}<small>${esc(hint)}</small></div>${seg(label, 's.' + k, [1, 2, 3, 4, 5], d.scores[k])}</div>`).join('')}
        <div class="sc-sub">Event suitability</div>
        ${FORMATS.map(([k, label, hint]) => `<div class="sc-row"><div class="sc-label">${esc(label)}<small>${esc(hint)}</small></div>${seg(label, 'f.' + k, SUIT, d.suitability[k])}</div>`).join('')}
        <div class="sc-foot"><span class="muted">17–20 Highly recommended · 14–16 Recommended · 10–13 Consider · below 10 Not recommended</span>
          <button type="button" class="btn" data-review>Save scorecard</button></div>
      </div>
    </div>`;
  }

  function renderDock(st, s) {
    const btn = (status, klass, icon, label) => st === status ? '' : `<button class="btn ${klass}" data-status="${status}">${icon}${label}</button>`;
    return `<div class="dock">
      ${renderScorecard(s)}
      <label for="comment">Comment <span class="muted" style="font-weight:400">(optional · a comment saved with Approve / Reject is also shown to volunteers)</span></label>
      <textarea id="comment" class="input" rows="2" maxlength="4000" placeholder="e.g. Strong topic for our Q1 webinar series — please confirm availability."></textarea>
      <div class="actions">
        ${btn('Approved', 'btn-approve', icons.check, 'Approve')}
        ${btn('On Hold', 'btn-hold', icons.pause, 'On hold')}
        ${btn('Rejected', 'btn-reject', icons.x, 'Reject')}
        <span class="spacer"></span>
        <button class="btn btn-ghost" data-comment>${icons.chat}Comment only</button>
        ${st === 'Pending' || st === 'On Hold' ? `<button class="btn btn-ghost" data-past title="For speakers who have already given their session with us">${icons.check}Already spoke</button>` : ''}
        ${st !== 'Pending' ? `<button class="btn btn-ghost" data-status="Pending">${st === 'Closed' ? 'Restore' : 'Reset to pending'}</button>` : ''}
        ${st !== 'Closed' ? `<button class="btn btn-ghost btn-close" data-status="Closed" title="Only for test entries, spam or duplicates. Hidden from volunteers.">${icons.archive}Archive as spam / test</button>` : ''}
      </div>
      <div class="hint">Signed in as <b>${esc(state.user)}</b> — every action is logged with your name and the time.</div>
    </div>`;
  }

  function wireDock(s) {
    const dock = $('.dock');
    const buttons = () => dock.querySelectorAll('button');
    const run = async (fn, okMsg) => {
      if (state.busy) return;
      state.busy = true;
      buttons().forEach((b) => (b.disabled = true));
      saving(true);
      try {
        await fn();
        saving(true, 'Saved. Refreshing…');
        await load();
        toast(okMsg);
      } catch (ex) {
        toast(ex.message, true);
        if (/updated|refresh/i.test(ex.message)) await load();
      } finally {
        saving(false);
        state.busy = false;
        buttons().forEach((b) => (b.disabled = false));
      }
    };

    // --- scorecard ---
    const draft = () => (state.drafts[s.id] ||= {});
    const mine = myReview(s);
    const card = () => draft().card || (mine ? { scores: { ...mine.scores }, suitability: { ...mine.suitability } } : { scores: {}, suitability: {} });
    const touched = () => !!draft().card;
    const complete = (c) => CRITERIA.every(([k]) => +c.scores[k] >= 1);
    const totalOf = (c) => CRITERIA.reduce((t, [k]) => t + (+c.scores[k] || 0), 0);
    const rerenderCard = () => {
      const el = dock.querySelector('.scorecard');
      const focusKey = document.activeElement?.dataset?.k;
      el.outerHTML = renderScorecard(s);
      wireCard();
      if (focusKey) dock.querySelector(`.scorecard [data-k="${focusKey}"][aria-checked="true"]`)?.focus();
    };
    const wireCard = () => {
      const el = dock.querySelector('.scorecard');
      el.querySelector('.sc-toggle')?.addEventListener('click', () => { draft().open = !el.classList.contains('open'); rerenderCard(); });
      el.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => {
        const c = card();
        const [kind, k] = b.dataset.k.split('.');
        const bucket = kind === 's' ? c.scores : c.suitability;
        bucket[k] = String(bucket[k]) === b.dataset.v ? '' : b.dataset.v; // tap again to clear
        draft().card = c;
        draft().open = true;
        rerenderCard();
      }));
      el.querySelector('[data-review]')?.addEventListener('click', () => {
        const c = card();
        if (!CRITERIA.some(([k]) => c.scores[k]) && !FORMATS.some(([k]) => c.suitability[k])) { toast('Fill in the scorecard first', true); return; }
        run(async () => {
          await api('review', { method: 'POST', body: JSON.stringify({ id: s.id, review: c, comment: $('#comment').value.trim() }) });
          delete state.drafts[s.id];
        }, complete(c) ? `Scorecard saved: ${totalOf(c)}/20, ${bandOf(totalOf(c))}` : 'Scorecard saved');
      });
    };
    if (dock.querySelector('.scorecard .sc-toggle, .scorecard .seg')) wireCard();
    const commentBox = $('#comment');
    if (draft().comment) commentBox.value = draft().comment;
    commentBox.addEventListener('input', () => { draft().comment = commentBox.value; });

    const ASK = {
      Approved: { verb: 'Approve', tone: 'approve', note: 'They will appear in the volunteer app, ready for coordination.' },
      'On Hold': { verb: 'Put on hold', tone: 'hold', note: 'They move to the On Hold tab. You can change this later.' },
      Rejected: { verb: 'Reject', tone: 'reject', note: 'They move to the Rejected tab. You can change this later.' },
      Pending: statusOf(s) === 'Closed'
        ? { verb: 'Restore', tone: 'approve', note: 'They go back to Pending, ready for a board decision.' }
        : { verb: 'Reset to pending', tone: 'approve', note: `This undoes the current decision (${statusOf(s)}).` },
      Closed: { verb: 'Archive', tone: 'reject', title: `Archive ${s.name} as spam, a test or a duplicate?`, confirm: 'Yes, archive',
        note: 'Only use this for entries that are not real speaker applications. It does not decide anything about the speaker. The entry moves to the Archived tab and is hidden from volunteers. You can restore it any time.' },
    };
    dock.querySelectorAll('[data-status]').forEach((b) => b.addEventListener('click', async () => {
      const status = b.dataset.status;
      const comment = $('#comment').value.trim();
      const c = card();
      const full = !mine && reviewsOf(s).length >= state.settings.maxReviewers;
      if (status === 'Approved') {
        if (full) { toast(`${state.settings.maxReviewers} board members have already reviewed this speaker.`, true); return; }
        if (!complete(c)) {
          toast('Score all four criteria in your scorecard before approving', true);
          draft().open = true; draft().card = c; rerenderCard();
          dock.querySelector('.scorecard .seg button')?.focus();
          return;
        }
      }
      const need = state.settings.requiredApprovals;
      const approvalsAfter = reviewsOf(s).filter((r) => r.vote === 'Approved' && r.reviewer !== state.user).length + 1;
      const stillPending = status === 'Approved' && approvalsAfter < need;
      const a = { ...ASK[status] };
      if (stillPending) a.note = `This is approval ${approvalsAfter} of ${need}. They stay in Pending until ${need} board members approve.`;
      const scoreHtml = status === 'Approved' || (touched() && complete(c))
        ? `<p class="m-label">Your scorecard</p><p><b>${totalOf(c)}/20</b> · ${bandOf(totalOf(c))}</p>` : '';
      const commentHtml = comment
        ? `<p class="m-label">Your comment</p><blockquote>${esc(comment)}</blockquote>`
        : status === 'Rejected' ? '<p class="m-warn">No comment added. Consider saying why, for the record.</p>' : '';
      const ok = await confirmDialog({
        title: a.title || `${a.verb} ${s.name}?`,
        body: `<p>${esc(a.note)}</p>${scoreHtml}${commentHtml}`,
        confirmLabel: stillPending ? 'Yes, add my approval' : a.confirm || `Yes, ${a.verb.toLowerCase()}`,
        tone: a.tone,
      });
      if (!ok) return;
      // send the scorecard with Approve, or with any decision if it was filled in
      const sendCard = (status === 'Approved' && (touched() || !mine)) || (['On Hold', 'Rejected'].includes(status) && touched());
      run(async () => {
        await api('decide', { method: 'POST', body: JSON.stringify({ id: s.id, status, comment, expectedStatus: statusOf(s), ...(sendCard ? { review: c } : {}) }) });
        delete state.drafts[s.id];
      }, stillPending ? `Your approval is recorded (${approvalsAfter} of ${need})`
        : status === 'Pending' ? `${s.name} moved back to Pending` : status === 'Closed' ? `${s.name} archived` : `${s.name} marked as ${status}`);
    }));
    // Speakers who have already given their session: recorded as approved and sent
    // straight to Past speakers, without a scorecard. Separate from Approve on purpose.
    dock.querySelector('[data-past]')?.addEventListener('click', async () => {
      const comment = $('#comment').value.trim();
      const ok = await confirmDialog({
        title: `Mark ${s.name} as a past speaker?`,
        body: `<p>Use this only for speakers who have <b>already given their session</b> with us. They go straight to the <b>Past speakers</b> tab, not to Approved, and no scorecard is needed.</p>${comment ? `<p class="m-label">Your comment</p><blockquote>${esc(comment)}</blockquote>` : ''}`,
        confirmLabel: 'Yes, move to Past speakers',
        tone: 'approve',
      });
      if (!ok) return;
      run(async () => {
        await api('decide', { method: 'POST', body: JSON.stringify({ id: s.id, status: 'Approved', pastSpeaker: true, comment, expectedStatus: statusOf(s) }) });
        await api('stage', { method: 'POST', body: JSON.stringify({ id: s.id, stage: 'Completed', note: 'Already spoke before this app (marked as past speaker)', expectedStage: stageOf(s) }) });
        delete state.drafts[s.id];
      }, `${s.name} moved to Past speakers`);
    });
    dock.querySelector('[data-comment]').addEventListener('click', () => {
      const comment = $('#comment').value.trim();
      if (!comment) { toast('Write a comment first', true); $('#comment').focus(); return; }
      run(async () => { await api('comment', { method: 'POST', body: JSON.stringify({ id: s.id, comment }) }); delete state.drafts[s.id]; }, 'Comment added');
    });
  }

  // refresh when the tab regains focus (others may have decided meanwhile)
  let lastFocusLoad = Date.now();
  window.addEventListener('focus', () => {
    if (state.user && !appView.hidden && Date.now() - lastFocusLoad > 30000) { lastFocusLoad = Date.now(); load(); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.selectedId && document.activeElement?.tagName !== 'TEXTAREA') select(null);
    if (e.key === '/' && !appView.hidden && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) { e.preventDefault(); $('#search').focus(); }
  });

  $('#search-icon').innerHTML = icons.search;
  $('#refresh').insertAdjacentHTML('afterbegin', icons.refresh);

  // boot
  api('me').then((d) => { state.user = d.name; showApp(); }).catch(() => showLogin());
})();
