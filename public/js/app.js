// Guild Hall app shell: routing, views, composer. Shares globals with main.js (state, quests, byId, ...).
'use strict';
const VIEWS = { home: 'Guild Hall', quests: 'Quest Board', needs: 'Needs you', inbox: 'Inbox', automations: 'Automations', memory: 'Memory', adventurers: 'Adventurers' };
const el = (id) => document.getElementById(id);
let view = 'home', target = 'eva', inboxSel = null, memSel = null, memFiles = null, autoData = null;
const seen = new Set(JSON.parse(localStorage.getItem('gh-seen') || '[]'));
const saveSeen = () => localStorage.setItem('gh-seen', JSON.stringify([...seen].slice(-500)));

function face(c, size = 1) { // small portrait canvas of an adventurer
  const cv = document.createElement('canvas'); cv.width = 24; cv.height = 30;
  const g = cv.getContext('2d'); g.imageSmoothingEnabled = false;
  g.drawImage(charSprite(c.look, { bob: 0, blink: false, step: 0, swing: false }, false), 0, -2);
  return cv;
}
function drawFaceInto(cv, c) { const g = cv.getContext('2d'); g.imageSmoothingEnabled = false; g.clearRect(0, 0, cv.width, cv.height); g.drawImage(charSprite(c.look, { bob: 0, blink: false, step: 0, swing: false }, false), 0, -2); }
const engineTag = (e) => `<span class="tag ${e}">${({ gemini: 'Gemini', cursor: 'Cursor', claude: 'Claude' })[e] || 'Grok Bot'}</span>`;
const nameOf = (id) => (byId[id] ? byId[id].name : id);
function toast(msg, err) {
  const t = el('toast'); t.onclick = null; t.textContent = msg;
  t.className = 'toast' + (err ? ' err' : ''); t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 3200);
}
const results = () => quests.filter((q) => q.resultFile || q.status === 'Failed' || q.status === 'Error');
function stripHeader(md) { const i = md.indexOf('\n---\n'); return i >= 0 ? md.slice(i + 5) : md; }

// ── routing ────────────────────────────────────────────────────────────────
function go() {
  const v = (location.hash.match(/^#\/(\w+)/) || [])[1];
  view = VIEWS[v] ? v : 'home';
  for (const k of Object.keys(VIEWS)) el('view-' + k).hidden = k !== view;
  document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.view === view));
  el('viewTitle').textContent = VIEWS[view];
  closeSidebar();
  if (view !== 'home' && typeof closePanel === 'function' && panel.dataset.mode === 'log') closePanel();
  renderApp();
  if (view === 'home') requestAnimationFrame(() => window.guildResize && window.guildResize());
}
window.addEventListener('hashchange', go);

function renderApp() {
  renderPills();
  if (view === 'quests') renderQuests();
  else if (view === 'needs') renderNeeds();
  else if (view === 'inbox') renderInbox();
  else if (view === 'automations') renderAutomations();
  else if (view === 'memory') renderMemory();
  else if (view === 'adventurers') renderAdventurers();
}
window.onGuildData = renderApp;

function renderParty() {
  const box = el('party'); if (!box) return;
  if (!box.children.length) for (const c of ROSTER) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'parchment'; b.dataset.id = c.id;
    b.innerHTML = `<span><span>${esc(c.name)}</span><span class="st"><i></i><em></em></span></span>`; b.prepend(face(c));
    b.onclick = () => openPanel(c.id); box.append(b);
  }
  for (const b of box.children) { const st = statusOf(b.dataset.id), info = STATUS_INFO[st] || STATUS_INFO.Idle; b.querySelector('i').className = info.c; b.querySelector('em').textContent = info.t; b.querySelector('em').style.fontStyle = 'normal'; }
}
function renderUsage() {
  const bar = el('usageBar'); if (!bar) return;
  const engines = (window.usage && window.usage.engines) || {};
  const g = engines.gemini || {}, c = engines.claude || {}, k = engines.grokbot || {}, r = engines.cursor || {};
  const chip = (label, text, title) => `<button type="button" title="${esc(title || 'Today in Asia/Shanghai')}">${esc(label)} ${esc(text)}</button>`;
  bar.innerHTML = [
    chip('Gemini', `${g.requests || 0} req · ${g.tokens || 0} tok`),
    chip('Claude', `${c.quests || 0}${c.limitMessage ? ' · limited' : ''}`, c.limitMessage || 'Claude quests today'),
    chip('Grok', String(k.quests || 0)),
    chip('Cursor', String(r.quests || 0)),
  ].join('');
  bar.querySelectorAll('button').forEach((b) => { b.onclick = () => { location.hash = '#/automations'; }; });
}
function renderPills() {
  renderUsage();
  renderParty();
  const st = state.bots || {};
  el('pillWorking').textContent = Object.values(st).filter((b) => b.status === 'Working' || b.status === 'On Quest').length;
  const today = new Date().toDateString();
  el('pillToday').textContent = quests.filter((q) => new Date(q.ts).toDateString() === today).length;
  const unread = results().filter((q) => !seen.has(q.id)).length;
  el('inboxBadge').hidden = !unread; el('inboxBadge').textContent = unread;
  const qUnread = quests.filter((q) => (q.status === 'Done' || q.status === 'Failed') && !seen.has(q.id)).length;
  const qb = el('questsBadge'); if (qb) { qb.hidden = !qUnread; qb.textContent = qUnread; }
  const needs = quests.filter((q) => q.question && q.question.text && !q.question.answer).length;
  const nb = el('needsBadge'); if (nb) { nb.hidden = !needs; nb.textContent = needs; }
  const pn = el('pillNeeds'); if (pn) pn.textContent = needs;
}

// ── quests board ─────────────────────────────────────────────────────────────
function questionEl(q) {
  const question = q.question;
  if (!question || !question.text) return null;
  const box = document.createElement('div');
  box.className = 'qask' + (question.answer ? ' answered' : '');
  box.dataset.qid = q.id;
  const who = nameOf(q.bot);
  const opts = (question.options || []).map((opt) => `<button type="button" class="qopt" data-opt="${esc(opt)}">${esc(opt)}</button>`).join('');
  const err = question.answerNotifyError ? `<p class="qask-err">${esc(question.answerNotifyError)}</p>` : '';
  if (question.answer) {
    box.innerHTML = `<div class="qask-h">Question from ${esc(who)}</div><p class="qask-q">${esc(question.text)}</p><p class="qask-a">Answered: ${esc(question.answer)}</p>${err}`;
    return box;
  }
  box.innerHTML = `<div class="qask-h">Question from ${esc(who)}</div><p class="qask-q">${esc(question.text)}</p>
    ${opts ? `<div class="qask-opts">${opts}</div>` : ''}
    <form class="qask-form"><input maxlength="500" placeholder="Or write an answer" aria-label="Your answer"><button class="btn tiny" type="submit">Answer</button><button type="button" class="btn ghost tiny qdismiss">Dismiss</button></form>
    <p class="qask-err" hidden></p>`;
  const send = async (answer) => {
    const errEl = box.querySelector('.qask-err');
    errEl.hidden = true; errEl.textContent = '';
    box.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    try {
      const r = await fetch('/api/quest/' + encodeURIComponent(q.id) + '/answer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ answer }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.error || 'Could not send that answer.');
      await window.guildRefresh();
    } catch (e) {
      errEl.hidden = false; errEl.textContent = e.message;
      box.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    }
  };
  box.querySelectorAll('.qopt').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); send(b.textContent); }));
  box.querySelector('form').addEventListener('submit', (e) => {
    e.preventDefault(); e.stopPropagation();
    const input = box.querySelector('input');
    const answer = input.value.trim();
    if (!answer) { const errEl = box.querySelector('.qask-err'); errEl.hidden = false; errEl.textContent = 'Write an answer first.'; return input.focus(); }
    send(answer);
  });
  const dismiss = box.querySelector('.qdismiss');
  if (dismiss) dismiss.addEventListener('click', async (e) => {
    e.stopPropagation();
    dismiss.disabled = true;
    try {
      const r = await fetch('/api/quest/' + encodeURIComponent(q.id) + '/dismiss', { method: 'POST' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.error || 'Could not dismiss.');
      await window.guildRefresh();
    } catch (err) {
      const errEl = box.querySelector('.qask-err'); errEl.hidden = false; errEl.textContent = err.message; dismiss.disabled = false;
    }
  });
  box.addEventListener('click', (e) => e.stopPropagation());
  box.addEventListener('keydown', (e) => e.stopPropagation());
  return box;
}
function questCard(q) {
  const c = byId[q.bot];
  const st = normQuestStatus(q.status);
  const finished = st === 'Done' || st === 'Failed';
  const openQ = q.question && q.question.text && !q.question.answer;
  const wrap = document.createElement('div');
  wrap.className = 'card parchment' + (finished ? ' finished' : '') + (openQ ? ' has-question' : '');
  const b = document.createElement('button'); b.type = 'button'; b.className = 'card-main';
  const preview = finished && (q.resultPreview || q.error) ? `<span class="qpreview">${esc(q.resultPreview || q.error)}</span>` : '';
  const askTag = openQ ? '<span class="tag ask">Needs your answer</span>' : '';
  const holdTag = q.holdReason ? `<span class="tag ask">${esc(q.holdReason)}</span>` : '';
  const camp = q.campaignId ? quests.find((c) => c.id === q.campaignId && c.kind === 'campaign') : null;
  const stepN = camp && camp.plan ? (camp.plan.steps || []).findIndex((s) => s.key === q.stepKey) + 1 : 0;
  const campLabel = camp ? `<span class="qfrom"><span class="sword">⚔</span> ${esc(camp.summary || camp.title || camp.task)} · step ${stepN || '?'}</span>` : '';
  const from = q.from && !camp ? `<span class="qfrom">↳ from ${esc(nameOf(q.from))}</span>` : '';
  const kids = quests.filter((c) => c.parentId === q.id);
  const kidBlock = !kids.length ? '' : (kids.every((c) => normQuestStatus(c.status) === 'Done')
    ? kids.map((c) => `<span class="qpreview">${esc(nameOf(c.bot))}: ${esc(c.resultPreview || c.task)}</span>`).join('')
    : `<span class="qfrom">${kids.length} handoff${kids.length === 1 ? '' : 's'} still out</span>`);
  b.innerHTML = `<span class="who">${esc(nameOf(q.bot))}<time>${esc(ago(q.finishedAt || q.ts))}</time></span><span class="task">${esc(q.task)}</span>
    <span class="tags">${questBadge(st)}${engineTag(q.engine)}${askTag}${holdTag}${q.resultFile ? '<span class="tag res">Result</span>' : ''}</span>${campLabel}${from}${kidBlock}${preview}${window.QuestAttach ? QuestAttach.thumbsHtml(q.attachments) : ''}`;
  if (c) b.prepend(face(c));
  b.addEventListener('click', () => openQuest(q));
  wrap.append(b);
  if (st === 'Queued') {
    const bar = document.createElement('div');
    bar.className = 'qqueue';
    const release = q.holdReason === 'held: limit reached' ? '<button type="button" class="btn tiny qrelease">Release</button>' : '';
    bar.innerHTML = `<span class="tag ask">Queued #${esc(q.queuePos || '')}</span>${release}<button type="button" class="btn ghost tiny qfront">To the front</button><button type="button" class="btn ghost tiny qcancel">Cancel</button>`;
    bar.addEventListener('click', (e) => e.stopPropagation());
    const rel = bar.querySelector('.qrelease');
    if (rel) rel.onclick = async () => { await fetch('/api/quest/' + encodeURIComponent(q.id) + '/release', { method: 'POST' }); await window.guildRefresh(); };
    bar.querySelector('.qfront').onclick = async () => { await fetch('/api/quest/' + encodeURIComponent(q.id) + '/front', { method: 'POST' }); await window.guildRefresh(); };
    bar.querySelector('.qcancel').onclick = async () => { await fetch('/api/quest/' + encodeURIComponent(q.id) + '/cancel', { method: 'POST' }); await window.guildRefresh(); };
    wrap.append(bar);
  }
  const ask = questionEl(q);
  if (ask) wrap.append(ask);
  return wrap;
}
function renderQuests() {
  const drafts = new Map();
  document.querySelectorAll('.qask input').forEach((inp) => { if (document.activeElement === inp) drafts.set(inp.closest('.qask').dataset.qid, inp.value); });
  const f = el('questFilter');
  if (f.options.length <= 1) for (const c of ROSTER) f.add(new Option(c.name, c.id));
  const list = quests.filter((q) => q.kind !== 'campaign' && (!f.value || q.bot === f.value));
  renderCampaigns(f.value);
  const cols = {
    colQueue: list.filter((q) => q.status === 'Queued'),
    colOpen: list.filter((q) => q.status === 'Posted' || q.status === 'Open'),
    colQuest: list.filter((q) => q.status === 'Working' || q.status === 'On Quest'),
    colDone: list.filter((q) => q.status === 'Done' || q.status === 'Failed' || q.status === 'Error' || q.status === 'Cancelled'),
  };
  const emptyText = { colQueue: 'Nothing queued.', colOpen: 'Nothing waiting.', colQuest: 'No one is out on a quest.', colDone: 'No finished quests yet.' };
  for (const [id, items] of Object.entries(cols)) {
    const box = el(id); if (!box) continue; box.innerHTML = '';
    const h = box.parentElement.querySelector('h3'); let n = h.querySelector('.n'); if (!n) { n = document.createElement('span'); n.className = 'n'; h.append(n); } n.textContent = items.length;
    if (!items.length) box.innerHTML = `<div class="empty">${emptyText[id]}</div>`;
    else items.forEach((q) => box.append(questCard(q)));
  }
  drafts.forEach((val, id) => {
    const inp = document.querySelector(`.qask[data-qid="${CSS.escape(id)}"] input`);
    if (inp) { inp.value = val; inp.focus(); }
  });
  el('questCount').textContent = `${list.length} quest${list.length === 1 ? '' : 's'}`;
}
el('questFilter').addEventListener('change', renderQuests);

function linkify(text) {
  return String(text || '').split(/(https?:\/\/[^\s]+)/g).map((part, i) => i % 2 ? `<a href="${esc(part)}" target="_blank" rel="noopener">${esc(part)}</a>` : esc(part)).join('');
}
function campaignTitle(q) { return q.summary || q.title || q.task; }
function renderCampaigns(filter) {
  const lane = el('campaignLane'); const box = el('colCampaign'); if (!lane || !box) return;
  const camps = quests.filter((q) => q.kind === 'campaign' && (!filter || q.bot === filter || quests.some((c) => c.campaignId === q.id && c.bot === filter)));
  lane.hidden = !camps.length;
  if (box.contains(document.activeElement)) return;
  box.innerHTML = '';
  for (const camp of camps) box.append(campaignCard(camp));
}
function campaignCard(camp) {
  const planSteps = (camp.plan && camp.plan.steps) || [];
  const order = new Map(planSteps.map((s, i) => [s.key, i]));
  const kids = quests.filter((q) => q.campaignId === camp.id && q.kind !== 'campaign').sort((a, b) => (order.get(a.stepKey) || 0) - (order.get(b.stepKey) || 0));
  const done = kids.filter((q) => normQuestStatus(q.status) === 'Done').length;
  const total = kids.length || ((camp.plan && camp.plan.steps) || []).length;
  const art = document.createElement('article');
  art.className = 'camp parchment';
  art.dataset.id = camp.id;
  const steps = planSteps;
  const awaiting = camp.status === 'Planning' && steps.length;
  let body = '';
  if (awaiting) {
    body = steps.map((s, i) => `<div class="cstep${s.flagged ? ' flagged' : ''}" data-key="${esc(s.key)}">
      <div class="meta">Step ${i + 1}${s.dependsOn && s.dependsOn.length ? ' · after ' + esc(s.dependsOn.join(', ')) : ''}</div>
      <select class="step-to">${ROSTER.map((c) => `<option value="${esc(c.id)}"${c.id === s.to ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      <textarea class="step-task" maxlength="2000" rows="2">${esc(s.task)}</textarea>
      ${s.flagged ? '<label class="check"><input type="checkbox" class="step-allow"> Allow this step. It asks to send, post, buy, or delete.</label>' : ''}
      <button type="button" class="btn ghost tiny" data-act="remove">Remove step</button>
    </div>`).join('');
  } else if (camp.status === 'Done' && (camp.report || kids.length)) {
    const rows = kids.length ? kids : [];
    body = rows.map((q, i) => `<div class="cstep"><div class="meta"><span class="sword">⚔</span> ${esc(campaignTitle(camp))} · step ${i + 1} · ${esc(nameOf(q.bot))} · ${esc(normQuestStatus(q.status) === 'Failed' ? 'Error' : q.status)}</div><p class="task">${linkify(q.resultPreview || q.error || q.task)}</p></div>`).join('');
  } else if (kids.length) {
    body = kids.map((q) => {
      const n = steps.findIndex((s) => s.key === q.stepKey) + 1;
      const failed = normQuestStatus(q.status) === 'Failed';
      return `<div class="cstep" data-key="${esc(q.stepKey || '')}"><div class="meta"><span class="sword">⚔</span> ${esc(campaignTitle(camp))} · step ${n || '?'} · ${esc(nameOf(q.bot))} · ${esc(q.status === 'Blocked' ? 'Blocked' : q.status)}</div><p class="task">${esc(q.baseTask || q.task)}</p>${failed ? `<div class="row"><select class="step-re">${ROSTER.map((c) => `<option value="${esc(c.id)}"${c.id === q.bot ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select><button type="button" class="btn tiny" data-act="retry">Retry</button></div>` : ''}</div>`;
    }).join('');
  } else body = '<p class="muted">Waiting for a plan.</p>';
  const geminiBtn = window.usage && window.usage.geminiPlanner && camp.status === 'Planning' ? '<button type="button" class="btn ghost" data-act="gemini">Plan with Gemini</button>' : '';
  const actions = awaiting
    ? `${geminiBtn}<button type="button" class="btn ghost tiny" data-act="add">Add step</button><button type="button" class="btn" data-act="approve">Approve</button><button type="button" class="btn ghost" data-act="cancel">Cancel</button>`
    : (camp.status === 'Planning' ? `${geminiBtn}<button type="button" class="btn ghost" data-act="cancel">Cancel</button>` : (camp.status === 'Running' ? '<button type="button" class="btn ghost" data-act="cancel">Cancel</button>' : ''));
  art.innerHTML = `<h3>${esc(campaignTitle(camp))} ${questBadge(camp.status)} <span class="meta">${done}/${total || 0} done</span></h3><p class="task">${esc(camp.task)}</p><div class="csteps">${body}</div><div class="row">${actions}</div><p class="msg err"></p>`;
  art.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-act]'); if (!btn) return;
    e.stopPropagation();
    const act = btn.dataset.act;
    const msg = art.querySelector('.msg'); msg.textContent = '';
    if (act === 'remove') { const row = btn.closest('.cstep'); if (art.querySelectorAll('.cstep').length > 1) row.remove(); return; }
    if (act === 'add') {
      const key = 's' + Math.random().toString(36).slice(2, 7);
      const row = document.createElement('div'); row.className = 'cstep'; row.dataset.key = key;
      row.innerHTML = `<div class="meta">New step</div><select class="step-to">${ROSTER.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select><textarea class="step-task" maxlength="2000" rows="2"></textarea><button type="button" class="btn ghost tiny" data-act="remove">Remove step</button>`;
      art.querySelector('.csteps').append(row); return;
    }
    if (act === 'cancel') { await fetch('/api/campaign/' + encodeURIComponent(camp.id) + '/cancel', { method: 'POST' }); await window.guildRefresh(); return; }
    if (act === 'gemini') {
      btn.disabled = true;
      const r = await fetch('/api/campaign/' + encodeURIComponent(camp.id) + '/gemini', { method: 'POST' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) { msg.textContent = j.error || 'Gemini did not return a plan.'; btn.disabled = false; return; }
      await window.guildRefresh(); return;
    }
    if (act === 'retry') {
      const row = btn.closest('.cstep');
      const r = await fetch('/api/campaign/' + encodeURIComponent(camp.id) + '/retry', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stepKey: row.dataset.key, to: row.querySelector('.step-re').value }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) { msg.textContent = j.error || 'Could not retry that step.'; return; }
      await window.guildRefresh(); return;
    }
    if (act === 'approve') {
      const edited = [...art.querySelectorAll('.cstep')].map((row, i, all) => {
        const prev = all.slice(0, i).map((p) => p.dataset.key);
        const original = steps.find((s) => s.key === row.dataset.key);
        return {
          key: row.dataset.key, to: row.querySelector('.step-to').value, task: row.querySelector('.step-task').value.trim(),
          dependsOn: original ? (original.dependsOn || []).filter((k) => prev.includes(k)) : [],
          allow: !!(row.querySelector('.step-allow') && row.querySelector('.step-allow').checked),
        };
      });
      const r = await fetch('/api/campaign/' + encodeURIComponent(camp.id) + '/approve', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ summary: camp.summary || camp.task, steps: edited }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) { msg.textContent = j.error || 'Could not approve the plan.'; return; }
      await window.guildRefresh();
    }
  });
  return art;
}

function renderNeeds() {
  const box = el('needsList'); if (!box) return;
  const list = quests.filter((q) => q.question && q.question.text && !q.question.answer);
  box.innerHTML = '';
  if (!list.length) { box.innerHTML = '<div class="empty">No questions waiting on you.</div>'; return; }
  for (const q of list) {
    const card = document.createElement('article');
    card.className = 'need parchment';
    card.innerHTML = `<div class="who">${esc(nameOf(q.bot))}</div><p class="task">${esc(q.task)}</p>`;
    const ask = questionEl(q);
    if (ask) card.append(ask);
    box.append(card);
  }
}
if (el('needsPill')) el('needsPill').addEventListener('click', () => { location.hash = '#/needs'; });

async function openQuest(q) {
  const box = el('modalBox');
  box.innerHTML = `<button class="close" type="button" aria-label="Close">×</button><h2>${esc(nameOf(q.bot))}'s quest</h2>
    <div class="meta" style="color:var(--steel)">${questBadge(q.status)} · ${engineTag(q.engine)} · posted ${esc(ago(q.ts))}${q.model ? ' · ' + esc(q.model) : ''}</div>
    <p class="qdetail">${esc(q.task)}</p>${q.from ? `<p class="qfrom">↳ from ${esc(nameOf(q.from))}</p>` : ''}${window.QuestAttach ? QuestAttach.thumbsHtml(q.attachments) : ''}<div id="qmKids"></div><div id="qmAsk"></div><div id="qmHist"></div><div id="qmBody"></div>
    <div class="row"><button class="btn ghost" type="button" id="qmOpen">Open ${esc(nameOf(q.bot))}'s panel</button></div>`;
  el('modal').hidden = false;
  const kids = quests.filter((c) => c.parentId === q.id);
  if (kids.length && kids.every((c) => normQuestStatus(c.status) === 'Done')) {
    el('qmKids').innerHTML = kids.map((c) => `<div class="qask answered"><div class="qask-h">↳ ${esc(nameOf(c.bot))}</div><p class="qask-a">${esc(c.resultPreview || c.task)}</p></div>`).join('');
  }
  const ask = questionEl(q);
  if (ask) el('qmAsk').append(ask);
  const hist = q.questionHistory || [];
  if (hist.length) el('qmHist').innerHTML = hist.map((h) => `<div class="qask answered"><div class="qask-h">Earlier question</div><p class="qask-q">${esc(h.text || '')}</p>${h.answer ? `<p class="qask-a">Answered: ${esc(h.answer)}</p>` : ''}</div>`).join('');
  box.querySelector('.close').onclick = closeModal;
  el('qmOpen').onclick = () => { closeModal(); location.hash = '#/home'; setTimeout(() => openPanel(q.bot), 50); };
  if (q.status === 'Failed' || q.status === 'Error') el('qmBody').innerHTML = `<p class="msg err">Failed: ${esc(q.error || 'unknown error')}</p>`;
  else if (q.resultFile) {
    el('qmBody').innerHTML = '<div class="result parchment md">Loading…</div>';
    const j = await fetch('/api/results/' + q.id).then((r) => r.json()).catch(() => ({}));
    el('qmBody').innerHTML = `<div class="result parchment md">${renderMarkdown(stripHeader(j.markdown || ''))}</div>`;
    seen.add(q.id); saveSeen(); renderPills();
  } else el('qmBody').innerHTML = `<p class="muted">${q.engine === 'gemini' ? 'Gemini is still working on this.' : q.engine === 'claude' ? 'Claude is still working on this.' : 'Sent to Grok Bot — the reply arrives in that bot\'s chat.'}</p>`;
}
let seal = null;
function closeModal() { el('modal').hidden = true; }
function presentRecruit(s) {
  if (!s || s.presented || !s.committed) return;
  s.presented = true;
  const j = s.committed;
  const go = async () => {
    try { await window.guildRefresh(); } catch (e) { /* keep the toast */ }
    location.hash = '#/home';
    if (j.delivered === false) toast(j.error || 'The summoning did not go through.', true);
    else if (j.recruit.status === 'summoning') toast(`${j.recruit.name} is being summoned…`);
    const c = byId[j.recruit.id];
    if (c) for (let i = 0; i < 18; i++) particles.push({ k: 'sparkle', x: c.px + (Math.random() - 0.5) * 18, y: c.py - 10 - Math.random() * 20, vx: 0, vy: -10, life: 1 });
  };
  go();
}
function finishSeal() {
  const s = seal;
  if (!s || s.done) { closeModal(); return; }
  s.done = true;
  if (s.raf) cancelAnimationFrame(s.raf);
  if (s.onKey) document.removeEventListener('keydown', s.onKey);
  closeModal();
  if (s.committed) presentRecruit(s);
}
el('modal').addEventListener('click', (e) => {
  if (e.target !== el('modal')) return;
  if (seal && !seal.done && (el('rcForm') || el('rcPull'))) finishSeal();
  else closeModal();
});

// ── inbox ────────────────────────────────────────────────────────────────────
async function renderInbox() {
  const items = results(); const ul = el('inboxList'); ul.innerHTML = '';
  if (!items.length) {
    ul.innerHTML = '<li class="empty" style="cursor:default">No replies yet.</li>';
    el('inboxReader').innerHTML = '<div class="empty-art">When an adventurer finishes a quest, their report lands here.<br><br>Gemini\'s answers appear automatically. Grok Bot adventurers reply in their own chats.</div>';
    return;
  }
  if (!inboxSel || !items.some((q) => q.id === inboxSel)) inboxSel = items[0].id;
  for (const q of items) {
    const li = document.createElement('li'); li.className = (q.id === inboxSel ? 'on ' : '') + (seen.has(q.id) ? '' : 'unread');
    li.innerHTML = `<b>${esc(nameOf(q.bot))}<time>${esc(ago(q.finishedAt || q.ts))}</time></b><span>${esc(q.task)}</span>${window.QuestAttach ? QuestAttach.thumbsHtml(q.attachments) : ''}`;
    li.onclick = () => { inboxSel = q.id; renderInbox(); };
    ul.append(li);
  }
  const q = items.find((x) => x.id === inboxSel); const rd = el('inboxReader');
  if (rd.dataset.id === q.id && rd.dataset.st === q.status) return;
  rd.dataset.id = q.id; rd.dataset.st = q.status;
  const head = `<h2>${esc(nameOf(q.bot))} reports</h2><div class="meta">${esc(q.task)}<br>${q.engine === 'gemini' ? 'Gemini' : q.engine === 'claude' ? 'Claude' : 'Grok Bot'}${q.model ? ' · ' + esc(q.model) : ''} · ${esc(ago(q.finishedAt || q.ts))}</div>${window.QuestAttach ? QuestAttach.thumbsHtml(q.attachments) : ''}`;
  if (q.status === 'Failed' || q.status === 'Error') { rd.innerHTML = head + `<p class="md" style="color:var(--crimson)">This quest failed: ${esc(q.error || 'unknown error')}</p>`; }
  else {
    rd.innerHTML = head + '<div class="md">Loading…</div>';
    const j = await fetch('/api/results/' + q.id).then((r) => r.json()).catch(() => ({}));
    if (rd.dataset.id === q.id) rd.innerHTML = head + `<div class="md">${renderMarkdown(stripHeader(j.markdown || ''))}</div>`;
  }
  if (!seen.has(q.id)) { seen.add(q.id); saveSeen(); renderPills(); ul.querySelector('.on') && ul.querySelector('.on').classList.remove('unread'); }
}

// ── automations ──────────────────────────────────────────────────────────────
function shanghaiStamp(iso) {
  if (!iso) return '—';
  try { return new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Shanghai', weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  catch (e) { return iso; }
}
const WEEKDAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
function scheduleWhen(s) {
  if (s.freq === 'interval') return `Every ${s.everyHours} hour${s.everyHours === 1 ? '' : 's'}`;
  if (s.freq === 'weekly') return `${WEEKDAYS[s.weekday] || 'Weekly'} at ${s.time} Asia/Shanghai`;
  return `Daily at ${s.time} Asia/Shanghai`;
}
function renderSchedList() {
  const box = el('schedList'); if (!box) return;
  const list = window.scheduleList || [];
  if (!list.length) { box.innerHTML = '<div class="empty">No scheduled quests yet.</div>'; return; }
  box.innerHTML = list.map((s) => `<article class="sched parchment" data-id="${esc(s.id)}">
    <h3>${esc(nameOf(s.bot))} <span class="ok-tag ${s.enabled ? '' : 'bad'}">${s.enabled ? 'On' : 'Off'}</span></h3>
    <p>${esc(s.task)}</p>
    <div class="meta">${esc(scheduleWhen(s))}</div>
    <div class="meta">Last run ${s.lastRunAt ? esc(shanghaiStamp(s.lastRunAt) + (s.lastStatus ? ' · ' + s.lastStatus : '')) : 'not yet'} · Next ${esc(shanghaiStamp(s.nextRunAt))}</div>
    <div class="qqueue">
      <button type="button" class="btn ghost tiny" data-act="toggle">${s.enabled ? 'Disable' : 'Enable'}</button>
      <button type="button" class="btn ghost tiny" data-act="run">Run now</button>
      <button type="button" class="btn ghost tiny" data-act="edit">Edit</button>
      <button type="button" class="btn ghost tiny" data-act="delete">Delete</button>
    </div>
    ${(s.history || []).length ? `<ul class="qhist">${s.history.slice().reverse().map((h) => `<li>${esc(shanghaiStamp(h.at))} · ${esc(h.status || '')}${h.error ? ' · ' + esc(h.error) : ''}</li>`).join('')}</ul>` : ''}
  </article>`).join('');
}
async function renderAutomations() {
  if (!autoData) autoData = await fetch('/api/automations').then((r) => r.json()).catch(() => ({ items: [], schedules: [] }));
  if (autoData.schedules && !window.scheduleList) window.scheduleList = autoData.schedules;
  const box = el('autoList');
  const grok = autoData.items.find((a) => a.engine === 'Grok Bot'), gem = autoData.items.find((a) => a.engine === 'Gemini'), cla = autoData.items.find((a) => a.engine === 'Claude');
  if (grok) el('dotGrok').className = 'dot ' + (/missing/i.test(grok.status) ? 'bad' : 'ok');
  if (gem) el('dotGemini').className = 'dot ' + (/missing/i.test(gem.status) ? 'bad' : 'ok');
  if (cla && el('dotClaude')) el('dotClaude').className = 'dot ' + (/missing|not signed/i.test(cla.status) ? 'bad' : 'ok');
  if (!el('schedForm')) {
    const days = WEEKDAYS.slice(1).map((name, i) => `<option value="${i + 1}">${name}</option>`).join('');
    const adv = ROSTER.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
    box.innerHTML = autoData.items.map((a) => `<div class="auto parchment"><h3>${esc(a.name)} <span class="tag ${({ Gemini: 'gemini', Claude: 'claude', Cursor: 'cursor' }[a.engine] || 'grokbot')}">${esc(a.engine)}</span><span class="ok-tag ${/missing|not signed/i.test(a.status) ? 'bad' : ''}">${esc(a.status)}</span></h3>
      <div class="meta">${esc(a.kind)}</div><p>${esc(a.description)}</p><div class="fields">${a.fields.map((f) => `<code>${esc(f)}</code>`).join('')}</div></div>`).join('')
      + `<div class="section-title">Schedules</div>
      <form id="schedForm" class="sched-form parchment" autocomplete="off">
        <h3 id="schedFormTitle">New schedule</h3>
        <label class="field">Adventurer<select id="schBot">${adv}</select></label>
        <label class="field">Quest<textarea id="schTask" maxlength="2000" rows="3" placeholder="What should they do each time?" required></textarea></label>
        <label class="field">Frequency<select id="schFreq"><option value="daily">Daily at a time</option><option value="weekly">Weekly on a day and time</option><option value="interval">Every N hours</option></select></label>
        <label class="field" id="schTimeWrap">Time (Asia/Shanghai)<input id="schTime" type="time" value="09:00" required></label>
        <label class="field" id="schDayWrap" hidden>Day<select id="schDay">${days}</select></label>
        <label class="field" id="schHoursWrap" hidden>Every N hours (at least 1)<input id="schHours" type="number" min="1" max="720" step="1" value="24"></label>
        <p class="msg err" id="schMsg"></p>
        <div class="row"><button class="btn" type="submit" id="schSave">Save schedule</button><button class="btn ghost" type="button" id="schCancel" hidden>Cancel edit</button></div>
      </form>
      <div id="schedList"></div>
      <form id="limitsForm" class="limits-form parchment" autocomplete="off">
        <h3>Limits</h3>
        <label class="check"><input id="limHandoff" type="checkbox" checked> Allow handoffs</label>
        <label class="check"><input id="limAuto" type="checkbox"> Auto-start Guild Master plans</label>
        <label class="field">Quests per adventurer each hour<input id="limHour" type="number" min="0" max="100" step="1" value="10"></label>
        <label class="field">Gemini tokens per day (empty means no cap)<input id="limTokens" type="number" min="0" step="1" placeholder="no cap"></label>
        <div class="grid2">
          <label class="field">Gemini quests / day<input id="limGem" type="number" min="0" step="1" placeholder="no cap"></label>
          <label class="field">Claude quests / day<input id="limClaude" type="number" min="0" step="1" placeholder="no cap"></label>
          <label class="field">Grok quests / day<input id="limGrok" type="number" min="0" step="1" placeholder="no cap"></label>
          <label class="field">Cursor quests / day<input id="limCursor" type="number" min="0" step="1" placeholder="no cap"></label>
        </div>
        <p class="muted">A quest past a cap waits in the queue as “held: limit reached” until you release it, or until midnight in Asia/Shanghai.</p>
        <p class="msg err" id="limMsg"></p>
        <button class="btn" type="submit">Save limits</button>
      </form>`;
    const freq = el('schFreq');
    const syncFreq = () => {
      const v = freq.value;
      el('schTimeWrap').hidden = v === 'interval';
      el('schDayWrap').hidden = v !== 'weekly';
      el('schHoursWrap').hidden = v !== 'interval';
    };
    freq.addEventListener('change', syncFreq); syncFreq();
    el('schCancel').onclick = () => { editingSchedule = null; el('schedFormTitle').textContent = 'New schedule'; el('schCancel').hidden = true; el('schMsg').textContent = ''; };
    el('schedForm').addEventListener('submit', saveSchedule);
    el('schedList').addEventListener('click', onSchedClick);
    el('limitsForm').addEventListener('submit', saveLimits);
  }
  fillLimits();
  renderSchedList();
}
function fillLimits() {
  const form = el('limitsForm'); if (!form) return;
  if (form.contains(document.activeElement)) return;
  const lim = (window.usage && window.usage.limits) || {};
  const daily = lim.dailyQuests || {};
  el('limHandoff').checked = lim.allowHandoffs !== false;
  if (el('limAuto')) el('limAuto').checked = lim.autoStartCampaigns === true;
  el('limHour').value = lim.perHour == null ? 10 : String(lim.perHour);
  el('limTokens').value = lim.geminiTokens == null ? '' : String(lim.geminiTokens);
  el('limGem').value = daily.gemini == null ? '' : String(daily.gemini);
  el('limClaude').value = daily.claude == null ? '' : String(daily.claude);
  el('limGrok').value = daily.grokbot == null ? '' : String(daily.grokbot);
  el('limCursor').value = daily.cursor == null ? '' : String(daily.cursor);
}
async function saveLimits(e) {
  e.preventDefault();
  const msg = el('limMsg'); msg.textContent = '';
  const blank = (id) => { const v = el(id).value.trim(); return v === '' ? '' : Number(v); };
  const body = {
    allowHandoffs: el('limHandoff').checked,
    autoStartCampaigns: el('limAuto') ? el('limAuto').checked : false,
    perHour: Number(el('limHour').value),
    geminiTokens: blank('limTokens'),
    dailyQuests: { gemini: blank('limGem'), claude: blank('limClaude'), grokbot: blank('limGrok'), cursor: blank('limCursor') },
  };
  const r = await fetch('/api/limits', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) { msg.textContent = j.error || 'Could not save the limits.'; return; }
  window.usage = j;
  msg.textContent = 'Saved.';
  await window.guildRefresh();
}
let editingSchedule = null;
async function saveSchedule(e) {
  e.preventDefault();
  const msg = el('schMsg'); msg.textContent = '';
  const body = { bot: el('schBot').value, task: el('schTask').value.trim(), freq: el('schFreq').value, time: el('schTime').value, weekday: Number(el('schDay').value), everyHours: Number(el('schHours').value), enabled: true };
  const path = editingSchedule ? '/api/schedules/' + encodeURIComponent(editingSchedule) : '/api/schedules';
  const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) { msg.textContent = j.error || 'Could not save the schedule.'; return; }
  editingSchedule = null; el('schedFormTitle').textContent = 'New schedule'; el('schCancel').hidden = true; el('schTask').value = '';
  await window.guildRefresh();
}
async function onSchedClick(e) {
  const btn = e.target.closest('button[data-act]'); if (!btn) return;
  const id = btn.closest('.sched').dataset.id;
  const s = (window.scheduleList || []).find((x) => x.id === id); if (!s) return;
  const act = btn.dataset.act;
  if (act === 'delete') { await fetch('/api/schedules/' + encodeURIComponent(id), { method: 'DELETE' }); }
  else if (act === 'toggle') { await fetch('/api/schedules/' + encodeURIComponent(id), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: !s.enabled }) }); }
  else if (act === 'run') { await fetch('/api/schedules/' + encodeURIComponent(id) + '/run', { method: 'POST' }); }
  else if (act === 'edit') {
    editingSchedule = id; el('schedFormTitle').textContent = 'Edit schedule'; el('schCancel').hidden = false;
    el('schBot').value = s.bot; el('schTask').value = s.task; el('schFreq').value = s.freq; el('schFreq').dispatchEvent(new Event('change'));
    if (s.time) el('schTime').value = s.time; if (s.weekday) el('schDay').value = String(s.weekday); if (s.everyHours) el('schHours').value = String(s.everyHours);
    el('schedForm').scrollIntoView({ block: 'nearest' }); return;
  }
  await window.guildRefresh();
}

// ── memory ───────────────────────────────────────────────────────────────────
function memoryEntries() {
  const book = window.memoryBook || { guild: { content: '', updated: null }, adventurers: [] };
  const list = [{ id: 'guild', name: 'Guild', content: (book.guild && book.guild.content) || '', updated: book.guild && book.guild.updated }];
  for (const a of book.adventurers || []) list.push({ id: a.id, name: a.name, content: a.content || '', updated: a.updated });
  return list;
}
function renderMemory() {
  const entries = memoryEntries();
  const ul = el('memList'); if (!ul) return;
  if (!memSel || !entries.some((f) => f.id === memSel)) memSel = 'guild';
  const typing = document.activeElement && document.activeElement.id === 'memText' && el('memReader').dataset.id === memSel;
  ul.innerHTML = '';
  for (const f of entries) {
    const li = document.createElement('li'); li.className = f.id === memSel ? 'on' : '';
    const preview = (f.content || '').split('\n').find((l) => l.trim()) || 'Empty';
    li.innerHTML = `<b>${esc(f.name)}<time>${esc(f.updated ? ago(f.updated) : '')}</time></b><span>${esc(preview)}</span>`;
    li.onclick = () => { memSel = f.id; renderMemory(); };
    ul.append(li);
  }
  if (typing) return;
  const f = entries.find((x) => x.id === memSel);
  el('memReader').dataset.id = f.id;
  el('memReader').innerHTML = `<h2>${esc(f.name)}</h2><div class="meta">${f.id === 'guild' ? 'Shared by every adventurer' : 'Only this adventurer'}${f.updated ? ' · ' + esc(ago(f.updated)) : ''}</div>
    <form class="mem-edit" id="memForm"><textarea id="memText">${esc(f.content || '')}</textarea>
    <div class="row"><button class="btn" type="submit">Save</button><button class="btn ghost" type="button" id="memClear">Clear</button></div>
    <p class="msg" id="memMsg"></p></form>`;
  el('memForm').addEventListener('submit', saveMemory);
  el('memClear').onclick = clearMemory;
}
async function saveMemory(e) {
  e.preventDefault();
  const path = memSel === 'guild' ? '/api/memory/guild' : '/api/memory/' + encodeURIComponent(memSel);
  const r = await fetch(path, { method: memSel === 'guild' ? 'POST' : 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: el('memText').value }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) { el('memMsg').textContent = j.error || 'Could not save.'; return; }
  if (j.memory) window.memoryBook = j.memory;
  el('memMsg').textContent = 'Saved.';
}
async function clearMemory() {
  const path = memSel === 'guild' ? '/api/memory/guild' : '/api/memory/' + encodeURIComponent(memSel);
  const r = await fetch(path, { method: 'DELETE' });
  const j = await r.json().catch(() => ({}));
  if (j.memory) window.memoryBook = j.memory;
  renderMemory();
}

// ── adventurers ──────────────────────────────────────────────────────────────
function renderAdventurers() {
  const grid = el('advGrid');
  if (!grid.children.length) {
    for (const c of ROSTER) {
      const b = document.createElement('div'); b.className = 'adv parchment'; b.dataset.id = c.id; b.setAttribute('role', 'button'); b.tabIndex = 0;
      b.innerHTML = `<div class="pf"></div><div class="nm">${esc(c.name)}</div><div class="cl">${esc(c.cls)}</div><div class="row2">${engineTag(c.engine)}<span class="pill"></span><button type="button" class="btn ghost tiny rename-adv">Rename</button></div>`;
      b.querySelector('.pf').append(face(c));
      b.addEventListener('click', (e) => { if (!e.target.closest('.rename-adv')) openPanel(c.id); });
      b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPanel(c.id); } });
      b.querySelector('.rename-adv').addEventListener('click', (e) => { e.stopPropagation(); openRename(c.id); });
      grid.append(b);
    }
  }
  for (const b of grid.children) {
    const st = statusOf(b.dataset.id), info = STATUS_INFO[st] || STATUS_INFO.Idle;
    const p = b.querySelector('.pill'); p.className = 'pill ' + info.c; p.textContent = info.t;
    const nm = b.querySelector('.nm'); const c = byId[b.dataset.id]; if (nm && c) nm.textContent = c.name;
  }
}

// ── recruit an adventurer ────────────────────────────────────────────────────
const ENGINE_HELP = {
  grokbot: 'A real Grok Bot is summoned for them. They show “Being summoned” until they report in.',
  gemini: 'Answers straight from Google Gemini, playing their class. Ready right away.',
  cursor: 'A Cursor coding agent. Quests become pull requests and are never merged for you. Ready right away.',
  claude: 'Answers with your Claude Pro subscription, playing their class. Ready when the weekly limit allows.',
};
const SEAL_INK = { d4: 'var(--crimson)', d2: 'var(--orange)', d3: 'var(--red)', wow: 'var(--amber)', eso: 'var(--tan)', dnd: 'var(--yellow)', pf2: 'var(--green)', ffxiv: 'var(--cyan)', gw2: 'var(--clay)' };
function drawSealedFace(cv) {
  const g = cv.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.clearRect(0, 0, cv.width, cv.height);
  g.fillStyle = P.ink; g.fillRect(6, 12, 12, 12);
  g.fillStyle = P.navy; g.fillRect(7, 14, 10, 9);
  g.fillStyle = P.plum; g.fillRect(7, 6, 10, 8);
  g.fillStyle = P.night; g.fillRect(9, 8, 6, 5);
  g.fillStyle = P.amber; g.fillRect(11, 16, 2, 2);
  g.fillStyle = P.yellow; g.fillRect(11, 16, 1, 1);
}
function sealBurst(host, color) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (let i = 0; i < 16; i++) {
    const sp = document.createElement('i');
    sp.className = 'seal-spark';
    const ang = (Math.PI * 2 * i) / 16;
    const dist = 28 + (i % 3) * 12;
    sp.style.setProperty('--dx', Math.round(Math.cos(ang) * dist) + 'px');
    sp.style.setProperty('--dy', Math.round(Math.sin(ang) * dist) + 'px');
    sp.style.background = color;
    host.append(sp);
    sp.addEventListener('animationend', () => sp.remove());
  }
}
async function openRecruitModal() {
  if (seal && !seal.done) {
    seal.done = true;
    if (seal.raf) cancelAnimationFrame(seal.raf);
    if (seal.onKey) document.removeEventListener('keydown', seal.onKey);
    if (seal.committed) presentRecruit(seal);
  }
  const s = { done: false, committed: null, presented: false, raf: 0, pulling: false, onKey: null, landOn: null, onLanded: null };
  seal = s;
  closeSidebar();
  const data = await fetch('/api/recruits').then((r) => r.json()).catch(() => ({ engines: [] }));
  if (seal !== s) return;
  const engines = (data.engines && data.engines.length) ? data.engines : [{ id: 'grokbot', label: 'Grok Bot', available: true }, { id: 'gemini', label: 'Gemini', available: true }, { id: 'cursor', label: 'Cursor', available: true }, { id: 'claude', label: 'Claude', available: true }];
  const firstOk = (engines.find((e) => e.available) || engines[0]).id;
  const pool = RecruitGen.CLASS_POOL || [];
  const box = el('modalBox');
  box.innerHTML = `<button class="close" type="button" aria-label="Close">×</button><h2>Recruit an adventurer</h2>
    <div id="rcFormWrap">
      <p class="muted rc-help">Name them, choose an engine, and say what they are for. The guild seal pulls their class — ${pool.length} paths, each equally likely.</p>
      <div class="preset-row" id="rcPresets">${(window.RolePresets || []).map((p) => `<button type="button" class="preset" data-preset="${esc(p.id)}">${esc(p.name)}</button>`).join('')}</div>
      <form id="rcForm" autocomplete="off" novalidate>
        <div class="rc-top"><div class="rc-frame"><canvas id="rcFace" width="24" height="30"></canvas></div>
          <div class="rc-fields">
            <label class="field">Name<input id="rcName" maxlength="24" placeholder="e.g. Moss" required></label>
            <label class="field">Main role<input id="rcRole" maxlength="48" placeholder="e.g. Research scribe" required></label>
          </div></div>
        <label class="field">Engine<select id="rcEngine">${engines.map((e) => `<option value="${esc(e.id)}"${e.available ? '' : ' disabled'}${e.id === firstOk ? ' selected' : ''}>${esc(e.label)}${e.available ? '' : ' (not set up)'}</option>`).join('')}</select></label>
        <label class="field">What they should do<textarea id="rcDo" maxlength="400" rows="3" placeholder="Look things up and write short notes." required></textarea></label>
        <p class="rc-note" id="rcNote"></p>
        <p class="rc-title" id="rcTitle">Class · sealed until the pull</p>
        <div class="row"><button class="btn" id="rcGo" type="submit">Recruit</button><span class="msg err" id="rcMsg"></span></div>
      </form>
    </div>
    <div id="rcPull" hidden>
      <p class="rc-help" id="rcSpinLine" aria-live="polite">The guild seal is turning…</p>
      <div class="seal-stage">
        <div class="rc-frame"><canvas id="rcReelFace" width="24" height="30"></canvas></div>
        <div class="reel-window" id="rcReel"><div class="reel-track" id="rcTrack"></div><div class="reel-pointer" aria-hidden="true"></div></div>
      </div>
      <div id="rcReveal" class="pull-reveal" hidden>
        <div class="pull-class" id="rcRevealClass"></div>
        <div class="pull-game" id="rcRevealGame"></div>
        <div class="pull-tags" id="rcRevealTags"></div>
        <p class="rc-title" id="rcRevealTitle"></p>
        <p class="rc-blurb" id="rcRevealBlurb"></p>
        <p class="rc-duty" id="rcRevealDuty"></p>
        <div class="row pull-actions"><button class="btn" id="rcWelcome" type="button">Welcome them</button></div>
      </div>
    </div>`;
  el('modal').hidden = false;
  box.querySelector('.close').onclick = () => finishSeal();
  s.onKey = (ev) => { if (ev.key === 'Escape' && (el('rcForm') || el('rcPull'))) { ev.preventDefault(); finishSeal(); } };
  document.addEventListener('keydown', s.onKey);
  const name = el('rcName'), roleEl = el('rcRole'), dutyEl = el('rcDo'), eng = el('rcEngine'), msg = el('rcMsg');
  const squash = (s) => String(s || '').trim().replace(/\s+/g, ' ');
  const preview = () => { drawSealedFace(el('rcFace')); el('rcNote').textContent = ENGINE_HELP[eng.value] || ''; };
  [name, roleEl, dutyEl].forEach((i) => i.addEventListener('input', () => { msg.textContent = ''; }));
  const presets = el('rcPresets');
  if (presets) presets.addEventListener('click', (e) => {
    const b = e.target.closest('.preset'); if (!b || !window.RolePresets) return;
    const p = RolePresets.find((x) => x.id === b.dataset.preset); if (!p) return;
    roleEl.value = p.role; dutyEl.value = p.duty; msg.textContent = '';
    presets.querySelectorAll('.preset').forEach((x) => x.classList.toggle('on', x === b));
  });
  eng.addEventListener('change', preview);
  preview(); setTimeout(() => { if (seal === s && el('rcName')) name.focus(); }, 30);

  const faceCache = new Map();
  const faceFor = (entry, who) => {
    const key = who + '|' + entry.id;
    let cv = faceCache.get(key);
    if (!cv) {
      cv = document.createElement('canvas'); cv.width = 24; cv.height = 30;
      drawFaceInto(cv, { look: RecruitGen.makeLook(who, entry.name, P, 'spin~' + entry.id, entry.game) });
      faceCache.set(key, cv);
    }
    return cv;
  };

  el('rcForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (s.pulling || s.done) return;
    msg.textContent = '';
    const body = { name: squash(name.value), engine: eng.value, mainRole: squash(roleEl.value), shouldDo: squash(dutyEl.value) };
    if (body.name.length < 2 || body.name.length > 24) { msg.textContent = 'Give them a name (2–24 characters).'; return name.focus(); }
    if (body.mainRole.length < 2 || body.mainRole.length > 48) { msg.textContent = 'Give them a main role (2–48 characters).'; return roleEl.focus(); }
    if (body.shouldDo.length < 8 || body.shouldDo.length > 400) { msg.textContent = 'Say what they should do (8–400 characters).'; return dutyEl.focus(); }
    s.pulling = true;
    const btn = el('rcGo'); btn.disabled = true; btn.textContent = 'Recruiting…';
    const who = body.name.trim();
    el('rcFormWrap').hidden = true;
    el('rcPull').hidden = false;
    el('rcReveal').hidden = true;
    el('rcSpinLine').textContent = 'The guild seal is turning…';
    const track = el('rcTrack');
    track.innerHTML = '';
    for (let copy = 0; copy < 2; copy++) {
      for (const entry of pool) {
        const row = document.createElement('div');
        row.className = 'reel-row';
        row.dataset.id = entry.id;
        row.innerHTML = `<b>${esc(entry.name)}</b><i>${esc(entry.short)}</i>`;
        track.append(row);
      }
    }
    const pending = fetch('/api/recruit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(async (r) => ({ ok: r.ok, j: await r.json() }))
      .catch((err) => ({ ok: false, j: { error: err.message } }));
    await new Promise((res) => requestAnimationFrame(res));
    if (s.done) { const early = await pending; if (early.ok && early.j.ok) { s.committed = early.j; presentRecruit(s); } return; }
    const rows = [...track.children];
    const step = rows.length > 1 ? rows[1].offsetTop - rows[0].offsetTop : 44;
    const n = pool.length;
    const cycle = Math.max(step, n * step);
    const windowEl = el('rcReel');
    let pos = 0;
    let mode = 'spin';
    let easeFrom = 0, easeTo = 0, easeT0 = 0;
    const easeDur = 1700;
    let last = performance.now();
    let shown = -1;
    const paint = (p) => {
      const wrapped = ((p % cycle) + cycle) % cycle;
      track.style.transform = `translate3d(0,${-Math.round(wrapped)}px,0)`;
      const idx = ((Math.round((wrapped + windowEl.clientHeight / 2 - step / 2) / step) % n) + n) % n;
      if (idx !== shown && pool[idx]) {
        shown = idx;
        const src = faceFor(pool[idx], who);
        const g = el('rcReelFace').getContext('2d');
        g.imageSmoothingEnabled = false;
        g.clearRect(0, 0, 24, 30);
        g.drawImage(src, 0, 0);
      }
    };
    const stopReel = () => { if (s.raf) cancelAnimationFrame(s.raf); s.raf = 0; };
    s.landOn = (entry) => {
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const i = Math.max(0, pool.findIndex((e) => e.id === entry.id));
      const targetMod = (((i * step + step / 2 - windowEl.clientHeight / 2) % cycle) + cycle) % cycle;
      const finish = () => { paint(pos); stopReel(); if (s.onLanded && !s.done) s.onLanded(); };
      if (reduce || windowEl.clientHeight < 20) { pos = targetMod; finish(); return; }
      const mod = ((pos % cycle) + cycle) % cycle;
      let delta = targetMod - mod;
      if (delta < step * 3) delta += cycle;
      delta += cycle;
      easeFrom = pos; easeTo = pos + delta; easeT0 = performance.now(); mode = 'ease';
      s._finishEase = finish;
    };
    const frame = (now) => {
      if (s.done || seal !== s) return;
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      if (mode === 'spin') pos += 780 * dt;
      else {
        const t = Math.min(1, (now - easeT0) / easeDur);
        const e = 1 - Math.pow(1 - t, 4);
        pos = easeFrom + (easeTo - easeFrom) * e;
        if (t >= 1) { pos = easeTo; if (s._finishEase) s._finishEase(); return; }
      }
      paint(pos);
      s.raf = requestAnimationFrame(frame);
    };
    paint(0);
    s.raf = requestAnimationFrame(frame);
    const result = await pending;
    if (!result.ok || !result.j.ok) {
      stopReel();
      s.pulling = false;
      if (s.done) return;
      el('rcPull').hidden = true;
      el('rcFormWrap').hidden = false;
      msg.textContent = result.j.error || 'Could not recruit.';
      btn.disabled = false; btn.textContent = 'Recruit';
      const focus = { name, mainRole: roleEl, shouldDo: dutyEl, engine: eng }[result.j.field];
      if (focus) focus.focus();
      return;
    }
    s.committed = result.j;
    if (s.done) { presentRecruit(s); return; }
    const rec = result.j.recruit;
    const showReveal = () => {
      if (s.done || !el('rcReveal')) return;
      for (const row of track.children) row.classList.toggle('on', row.dataset.id === rec.classId);
      const look = RecruitGen.recruitLook(rec, P);
      drawFaceInto(el('rcReelFace'), { look });
      el('rcSpinLine').textContent = `${rec.name} is a ${rec.cls}.`;
      el('rcReveal').hidden = false;
      el('rcRevealClass').textContent = rec.cls;
      el('rcRevealGame').textContent = rec.game || '';
      const tags = el('rcRevealTags');
      tags.innerHTML = '';
      if (rec.rarity) { const t = document.createElement('span'); t.className = 'seal-tag ' + rec.rarity; t.textContent = rec.rarity; tags.append(t); }
      if (rec.limited) { const t = document.createElement('span'); t.className = 'seal-tag limited'; t.textContent = 'Limited job'; tags.append(t); }
      el('rcRevealTitle').textContent = rec.title || '';
      el('rcRevealBlurb').textContent = rec.blurb || '';
      const duty = String(rec.shouldDo || '').trim();
      const dutyBrief = duty.length > 180 ? duty.slice(0, 177).trimEnd() + '…' : duty;
      el('rcRevealDuty').textContent = rec.mainRole ? (dutyBrief ? `${rec.mainRole}. ${dutyBrief}` : rec.mainRole) : '';
      sealBurst(el('rcReelFace').parentElement, SEAL_INK[(RecruitGen.poolEntry(rec.cls, rec.game) || {}).gameId] || 'var(--amber)');
      box.classList.add('seal-hit');
      setTimeout(() => box.classList.remove('seal-hit'), 520);
      const welcome = el('rcWelcome');
      welcome.onclick = () => finishSeal();
      welcome.focus();
    };
    s.onLanded = showReveal;
    const landed = RecruitGen.poolEntry(rec.cls, rec.game) || { id: rec.classId, name: rec.cls, game: rec.game };
    if (s.landOn) s.landOn(landed);
  });
}
el('addAdv').addEventListener('click', openRecruitModal);

function confirmDismiss(id) {
  const c = byId[id]; if (!c || !c.recruit) return;
  const box = el('modalBox');
  box.innerHTML = `<button class="close" type="button" aria-label="Close">×</button><h2>Dismiss ${esc(c.name)}?</h2>
    <p class="rc-help">${esc(c.name)} leaves the hall and their saved profile is removed. Past quests stay on the Quest Board. This can't be undone.${c.engine === 'grokbot' ? ' Their Grok Bot is not deleted; remove it in Grok Bot if you no longer need it.' : ''}</p>
    <div class="row"><button class="btn danger" id="dsYes" type="button">Dismiss</button><button class="btn ghost" id="dsNo" type="button">Keep</button></div><p class="msg err" id="dsMsg"></p>`;
  el('modal').hidden = false; box.querySelector('.close').onclick = closeModal; el('dsNo').onclick = closeModal;
  el('dsYes').onclick = async () => {
    el('dsYes').disabled = true;
    try {
      const r = await fetch('/api/recruit/' + encodeURIComponent(id), { method: 'DELETE' }); const j = await r.json();
      if (!r.ok || !j.ok) throw new Error(j.error || 'Failed');
      closeModal(); closePanel(); await window.guildRefresh(); toast(`${c.name} left the guild.`);
    } catch (err) { el('dsMsg').textContent = 'Could not dismiss: ' + err.message; el('dsYes').disabled = false; }
  };
}
el('dismissBtn').addEventListener('click', () => confirmDismiss(el('dismissBtn').dataset.id));
el('renameBtn').addEventListener('click', () => openRename(el('renameBtn').dataset.id));

function openRename(id) {
  const c = byId[id]; if (!c) return;
  const box = el('modalBox');
  box.innerHTML = `<button class="close" type="button" aria-label="Close">×</button><h2>Rename ${esc(c.name)}</h2>
    <p class="rc-help">This changes the name on their hall card, panel, and the Adventurers page. Their id, engine, and quests stay the same.</p>
    <label class="field">New name<input id="rnName" maxlength="24" value="${esc(c.name)}" required></label>
    <div class="row"><button class="btn" id="rnYes" type="button">Save name</button><button class="btn ghost" id="rnNo" type="button">Cancel</button></div><p class="msg err" id="rnMsg"></p>`;
  el('modal').hidden = false; box.querySelector('.close').onclick = closeModal; el('rnNo').onclick = closeModal;
  const input = el('rnName'); input.focus(); input.select();
  const save = async () => {
    el('rnYes').disabled = true; el('rnMsg').textContent = '';
    try {
      const r = await fetch('/api/rename', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bot: c.id, name: input.value }) });
      const j = await r.json();
      if (!r.ok || !j.ok) throw new Error(j.error || 'Failed');
      closeModal();
      await window.guildRefresh();
      toast(`${j.name} it is.`);
    } catch (err) { el('rnMsg').textContent = err.message; el('rnYes').disabled = false; }
  };
  el('rnYes').onclick = save;
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } if (e.key === 'Escape') closeModal(); });
}

// The roster grew, shrank, or was renamed: rebuild everything that was built once from ROSTER.
window.onRosterChange = () => {
  el('party').innerHTML = ''; el('advGrid').innerHTML = '';
  const f = el('questFilter'), v = f.value; while (f.options.length > 1) f.remove(1);
  for (const c of ROSTER) f.add(new Option(c.name, c.id)); f.value = byId[v] ? v : '';
  if (!byId[target]) setTarget('eva');
  else setTarget(target);
  if (view === 'adventurers') renderAdventurers();
};

// ── composer with @adventurer picker ─────────────────────────────────────────
const input = el('composerInput');
function setTarget(id) {
  target = id; const c = byId[id];
  el('targetName').textContent = '@' + c.name; drawFaceInto(el('targetFace'), c);
  if (!masterMode) input.placeholder = id === 'eva' ? 'Send a quest to the Guild Master…' : `Send a quest to ${c.name}…`;
}
function openPicker(filter = '') {
  const ul = el('picker'); ul.innerHTML = '';
  const f = filter.toLowerCase();
  const list = ROSTER.filter((c) => !f || c.name.toLowerCase().replace(/\s/g, '').startsWith(f) || c.id.startsWith(f));
  for (const c of list) {
    const li = document.createElement('li'); li.className = c.id === target ? 'on' : '';
    li.innerHTML = `<span><span>${esc(c.name)}${c.id === 'eva' ? ' · routes to the right bot' : ''}</span><small>${esc(c.cls)}</small></span><span class="eng">${engineTag(c.engine)}</span>`;
    li.prepend(face(c));
    li.onmousedown = (e) => { e.preventDefault(); setTarget(c.id); if (/^@\S*$/.test(input.value.split(' ')[0]) && input.value.startsWith('@')) input.value = input.value.replace(/^@\S*\s?/, ''); closePicker(); input.focus(); };
    ul.append(li);
  }
  ul.hidden = !list.length;
}
function closePicker() { el('picker').hidden = true; }
let masterMode = false;
function syncMaster() {
  const btn = el('masterBtn'); if (!btn) return;
  btn.classList.toggle('on', masterMode);
  btn.setAttribute('aria-pressed', masterMode ? 'true' : 'false');
  el('targetBtn').disabled = masterMode;
  input.placeholder = masterMode ? 'Ask the Guild Master to split this work…' : (target === 'eva' ? 'Send a quest to the Guild Master…' : `Send a quest to ${byId[target] ? byId[target].name : 'them'}…`);
  el('composerSend').textContent = masterMode ? 'Ask ▶' : 'Send ▶';
}
if (el('masterBtn')) el('masterBtn').addEventListener('click', () => { masterMode = !masterMode; syncMaster(); });
el('targetBtn').addEventListener('click', () => { if (masterMode) return; el('picker').hidden ? openPicker() : closePicker(); });
input.addEventListener('input', () => {
  input.style.height = 'auto'; input.style.height = Math.min(160, input.scrollHeight) + 'px';
  const m = input.value.match(/^@(\S*)$/); if (m) openPicker(m[1]); else if (!input.value.startsWith('@')) closePicker();
  const full = input.value.match(/^@(\S+)\s/);
  if (full) { const c = ROSTER.find((r) => r.name.toLowerCase().replace(/\s/g, '') === full[1].toLowerCase() || r.id === full[1].toLowerCase()); if (c) { setTarget(c.id); input.value = input.value.slice(full[0].length); closePicker(); } }
});
input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); el('composer').requestSubmit(); } if (e.key === 'Escape') closePicker(); });
document.addEventListener('click', (e) => { if (!el('composer').contains(e.target)) closePicker(); });
const composerAttach = window.QuestAttach && QuestAttach.create({
  textarea: input,
  button: el('composerAttach'),
  input: el('composerAttachInput'),
  tray: el('composerAttaches'),
  dropRoot: el('composer'),
  onError(msg) { toast(msg, true); },
});
el('composer').addEventListener('submit', async (e) => {
  e.preventDefault();
  const task = input.value.trim();
  const attachmentIds = composerAttach ? composerAttach.ids() : [];
  if (!task && !attachmentIds.length) return;
  const btn = el('composerSend'); btn.disabled = true;
  try {
    const path = masterMode ? '/api/campaign' : '/api/quest';
    const body = masterMode ? { request: task, attachments: attachmentIds } : { bot: target, task, attachments: attachmentIds };
    const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json(); if (!r.ok || !j.ok) throw new Error(j.error || 'Failed');
    state = j.state || state; if (j.quest) quests.unshift(j.quest); input.value = ''; input.style.height = 'auto';
    if (composerAttach) composerAttach.clear();
    if (masterMode) {
      if (j.delivered === false) toast(j.error || 'The request is saved, but the planner was not told.', true);
      else toast('The Guild Master is splitting that up.');
      location.hash = '#/quests';
    } else if (j.held) toast((j.quest && j.quest.holdReason) || 'Held.');
    else if (j.queued) toast(`Queued for ${nameOf(target)}. They will start it when they are free.`);
    else if (j.delivered === false) toast(j.error || 'Not delivered.', true);
    else toast(j.engine === 'gemini' ? 'Gemini is reading the stars…' : j.engine === 'claude' ? 'Claude is opening the archives…' : `Quest sent to ${nameOf(target)}!`);
    const c = byId[target]; for (let i = 0; i < 14; i++) particles.push({ k: 'sparkle', x: c.px + (Math.random() - 0.5) * 18, y: c.py - 10 - Math.random() * 20, vx: 0, vy: -10, life: 0.9 });
    renderApp();
  } catch (err) { toast('Could not send: ' + err.message, true); }
  finally { btn.disabled = false; }
});

// ── mobile sidebar ───────────────────────────────────────────────────────────
function closeSidebar() { el('sidebar').classList.remove('open'); el('scrim').hidden = true; }
el('menuBtn').addEventListener('click', () => { el('sidebar').classList.add('open'); el('scrim').hidden = false; });
el('scrim').addEventListener('click', closeSidebar);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeModal(); closeSidebar(); } });

// ── quest completion notifications ──────────────────────────────────────────
const notified = new Set(JSON.parse(localStorage.getItem('gh-notified') || '[]'));
const saveNotified = () => localStorage.setItem('gh-notified', JSON.stringify([...notified].slice(-500)));
let muteChime = localStorage.getItem('gh-mute') === '1';
let audioCtx = null;

function syncMuteBtn() {
  const b = el('muteBtn'); if (!b) return;
  b.setAttribute('aria-pressed', muteChime ? 'true' : 'false');
  b.title = muteChime ? 'Unmute quest chime' : 'Mute quest chime';
  b.setAttribute('aria-label', b.title);
}
if (el('muteBtn')) {
  syncMuteBtn();
  el('muteBtn').addEventListener('click', () => {
    muteChime = !muteChime;
    localStorage.setItem('gh-mute', muteChime ? '1' : '0');
    syncMuteBtn();
  });
}

function playChime() {
  if (muteChime) return;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  try {
    audioCtx = audioCtx || new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const now = audioCtx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = 'square';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, now + i * 0.09);
      g.gain.exponentialRampToValueAtTime(0.07, now + i * 0.09 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.09 + 0.28);
      o.connect(g).connect(audioCtx.destination);
      o.start(now + i * 0.09);
      o.stop(now + i * 0.09 + 0.3);
    });
  } catch (e) { /* autoplay or WebAudio unavailable */ }
}

function requestNotifPermission() {
  if (!('Notification' in window) || Notification.permission !== 'default') return;
  Notification.requestPermission().catch(() => {});
}
document.addEventListener('click', function askNotifOnce() {
  requestNotifPermission();
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  document.removeEventListener('click', askNotifOnce);
});

function openCompletedQuest(q) {
  const t = el('toast'); t.hidden = true; t.onclick = null;
  if (q.resultFile || q.status === 'Failed' || q.status === 'Error') {
    inboxSel = q.id;
    location.hash = '#/inbox';
    if (view === 'inbox') renderInbox();
  } else {
    location.hash = '#/quests';
    openQuest(q);
  }
}
window.openCompletedQuest = openCompletedQuest;

function osNotify(q) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const name = nameOf(q.bot);
  const title = q.status === 'Failed' ? `${name} failed a quest!` : `${name} completed a quest!`;
  const body = (q.resultPreview || q.error || q.task || '').replace(/\s+/g, ' ').slice(0, 180);
  try {
    const n = new Notification(title, { body, tag: 'guild-hall-' + q.id });
    n.onclick = () => { try { window.focus(); } catch (e) {} openCompletedQuest(q); n.close(); };
  } catch (e) { /* Notifications API not available in this context */ }
}

function questToast(q) {
  const t = el('toast');
  const name = nameOf(q.bot);
  const title = q.status === 'Failed' ? `${name} failed a quest!` : `${name} completed a quest!`;
  const preview = (q.resultPreview || q.error || q.task || '').replace(/\s+/g, ' ').slice(0, 200);
  t.className = 'toast quest' + (q.status === 'Failed' ? ' err' : '');
  t.innerHTML = `<strong>${esc(title)}</strong><span>${esc(preview)}</span>${window.QuestAttach ? QuestAttach.thumbsHtml(q.attachments) : ''}`;
  t.hidden = false;
  t.onclick = () => openCompletedQuest(q);
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { t.hidden = true; t.onclick = null; }, 8000);
}

function announceQuest(q) {
  questToast(q);
  playChime();
  osNotify(q);
}

function watchQuests() {
  const fresh = [];
  for (const q of quests) {
    const st = normQuestStatus(q.status);
    if ((st === 'Done' || st === 'Failed') && !notified.has(q.id)) {
      notified.add(q.id);
      fresh.push(q);
    }
  }
  if (!fresh.length) return;
  saveNotified();
  fresh.sort((a, b) => new Date(b.finishedAt || b.ts) - new Date(a.finishedAt || a.ts));
  announceQuest(fresh[0]);
  for (const q of fresh.slice(1)) osNotify(q);
  renderPills();
}

const _renderApp = renderApp;
renderApp = function() { _renderApp(); watchQuests(); };
window.onGuildData = renderApp;

// ── recruit notifications (toast + chime + OS notification, same system as quests) ─
function announceEvent({ title, body, err, onClick, tag }) {
  const t = el('toast');
  t.className = 'toast quest' + (err ? ' err' : '');
  t.innerHTML = `<strong>${esc(title)}</strong><span>${esc(body)}</span>`;
  t.hidden = false; t.onclick = () => { t.hidden = true; t.onclick = null; if (onClick) onClick(); };
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; t.onclick = null; }, 8000);
  playChime();
  if ('Notification' in window && Notification.permission === 'granted') {
    try { const n = new Notification(title, { body: body.slice(0, 180), tag: tag || 'guild-hall-event' }); n.onclick = () => { try { window.focus(); } catch (e) {} if (onClick) onClick(); n.close(); }; } catch (e) {}
  }
}
const recruitKnown = new Set(); let recruitInit = false;
window.onRecruitSync = (list) => {
  const open = (id) => () => { location.hash = '#/home'; setTimeout(() => openPanel(id), 50); };
  let fresh = null;
  for (const r of list) {
    const key = `recruit:${r.id}:${r.createdAt}`, failKey = key + ':failed';
    if (!recruitInit) { if (r.status === 'ready') notified.add(key); if (r.status === 'failed') notified.add(failKey); }
    else if (r.status === 'ready' && !notified.has(key)) { notified.add(key); fresh = { title: r.engine === 'grokbot' ? `${r.name} has arrived!` : `${r.name} joined the guild!`, body: `${r.title} · ${({ gemini: 'Gemini', cursor: 'Cursor', claude: 'Claude' }[r.engine] || 'Grok Bot')}`, onClick: open(r.id), tag: 'guild-hall-' + key }; }
    else if (r.status === 'failed' && !notified.has(failKey)) { notified.add(failKey); fresh = { title: `${r.name}'s summoning failed`, body: r.summonError || 'Dismiss them and try again.', err: true, onClick: open(r.id), tag: 'guild-hall-' + failKey }; }
  }
  recruitInit = true; saveNotified();
  if (fresh) announceEvent(fresh);
};

setTarget('eva');
renderAutomations().then(() => { if (view !== 'automations') {} });
go();
