// The Appointments tab (1.12.0 — the Visits tab, widened): every appointment of
// any category, with its Results & Labs section.
//   #visits            list — Upcoming pinned on top, then newest first, then the results
//   #visits/v/<key>    one appointment: title, category, dates, location, notes; an OB
//                      visit also carries type, vitals, questions and linked results
//   #visits/r/<key>    one result record: status (with history), dates, result text
// The routes keep their 1.4.0 names so every deep link still works.
// apptSheet is the "+ Appointment" bottom sheet (Today and the list open it).
// Typed fields save on a short debounce and flush on blur / when the phone
// locks (the OB Call pattern); date, time and select fields save on change.
// Everything is a plain store write, stamped with who and when, so it syncs
// like a tick. No copy in here interprets anything.
import { store } from './store.js';
import { esc, stamp, uiState } from './ui.js';
import { formatDate, formatTime, todayISO } from './dates.js';
import { VISIT_TYPES, VISIT_STATUS, VITALS, RESULT_CATEGORIES, RESULT_STATUS, DATING_ULTRASOUND_ID, visitType, visitStatus, gestLabel, sortVisits, qStatus, resultStatus, resultCategory } from './visits.js';
import { CATEGORIES, DEFAULT_CATEGORY, APPT_FILTERS, categoryOf, isOB, appointmentTitle, apptPasses, icsFor, icsFileName, whenLine } from './appointments.js';
import { symptomLog, sinceView } from './symptomsview.js';

/** The category chip on a card: OB visits in the theme's light colour, everything else in sand. */
export const catChip = (v) => `<span class="chip${isOB(v) ? '' : ' sand'} cat">${esc(categoryOf(v))}</span>`;

/**
 * "Add to calendar": a real link to appointments/<key>.ics, which the service
 * worker answers with the file as text/calendar — that's what makes iPhone
 * Safari (standalone too) hand it to Apple Calendar in place. With no worker
 * in control yet (first load, or a browser without one) the click handler
 * falls back to a Blob download of the same text.
 */
export function icsLink(v) {
  const ics = icsFor(v);
  if (!ics) return '';
  return `<a class="btn cal" href="appointments/${esc(v.key)}.ics?ics=${encodeURIComponent(ics)}" data-ics="${esc(v.key)}" type="text/calendar">Add to calendar</a>`;
}
export function downloadICS(v) {
  const ics = icsFor(v);
  if (!ics) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  a.download = icsFileName(v);
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

const fmtLong = (iso) => formatDate(iso, { weekday: false, year: true });

export const visits = {
  render(root, params) {
    this.params = params;
    // #visits/symptoms → the log · #visits/since → since the last completed visit
    if (params[0] === 'symptoms' || params[0] === 'since') {
      root.innerHTML = `<div class="page"><button class="back" data-go="visits">← Appointments</button><div id="symHost"></div></div>`;
      (params[0] === 'since' ? sinceView : symptomLog).render(root.querySelector('#symHost'));
      return;
    }
    root.innerHTML = `<section class="visits" id="vFrame"></section>`;
    this.frame = root.firstElementChild;
    this.timers = new Map();
    const f = this.frame;
    f.addEventListener('click', (e) => this.onClick(e));
    f.addEventListener('change', (e) => this.onChange(e));
    f.addEventListener('input', (e) => {
      const el = e.target.closest('[data-doc][data-f]');
      if (el && !this.instant(el)) this.queue(el);
    });
    f.addEventListener('focusout', (e) => this.flush(e.target));
    f.addEventListener('submit', (e) => this.onSubmit(e));
    if (!visits.bound) {
      visits.bound = true;
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') visits.flushAll(); });
      addEventListener('pagehide', () => visits.flushAll());
    }
    this.update();
  },

  // ---- typed fields: <input data-doc="visits/<key>" data-f="summary"> (or data-f="vitals.weight") ----
  instant: (el) => el.tagName === 'SELECT' || el.type === 'date' || el.type === 'time',
  keyFor: (el) => `${el.dataset.doc}#${el.dataset.f}`,
  writeEl(el) {
    const [coll, key] = el.dataset.doc.split('/');
    const f = el.dataset.f, v = el.value;
    let patch;
    if (f.startsWith('vitals.')) patch = { vitals: { [f.slice(7)]: v } };
    else if (f === 'confirmedDueDate') patch = { confirmedDueDate: v || null, confirmedDueBy: v ? store.user : null, confirmedDueAt: v ? Date.now() : null };
    else patch = { [f]: v };
    return coll === 'visits' ? store.saveVisit(key, patch) : store.saveResult(key, patch);
  },
  queue(el) {
    const k = this.keyFor(el);
    clearTimeout(this.timers.get(k)?.t);
    const write = () => { this.timers.delete(k); this.writeEl(el); };
    this.timers.set(k, { t: setTimeout(write, 400), write });
  },
  flush(el) {
    if (!el?.dataset?.doc) return;
    const p = this.timers.get(this.keyFor(el));
    if (p) { clearTimeout(p.t); p.write(); }
  },
  flushAll() { for (const p of [...(this.timers?.values() || [])]) { clearTimeout(p.t); p.write(); } },

  // ---- events ----
  onChange(e) {
    const el = e.target;
    if (el.matches('[data-doc][data-f]') && this.instant(el)) { this.writeEl(el); return; }
    const cb = el.closest('input[data-attach-q]');
    if (!cb) return;
    const key = cb.dataset.attachQ, vk = cb.dataset.visit;
    if (cb.checked) store.write('questions', key, { status: 'asked', askedAtVisitId: vk, askedBy: store.user, askedAt: Date.now() });
    else store.write('questions', key, { status: 'to_ask', askedAtVisitId: null });
  },
  onClick(e) {
    const sum = e.target.closest('summary[data-fold]');
    if (sum) { uiState.open[sum.parentElement.open ? 'delete' : 'add'](sum.dataset.fold); return; }
    const ics = e.target.closest('a[data-ics]');
    if (ics) {
      // the worker serves the link as text/calendar; without one, download the same file
      if (!navigator.serviceWorker?.controller) { e.preventDefault(); downloadICS(store.visit(ics.dataset.ics)); }
      return;
    }
    const chip = e.target.closest('[data-appt-filter]');
    if (chip) { uiState.filter.set('visits', chip.dataset.apptFilter); this.update(); return; }
    const t = e.target.closest('[data-act]');
    if (!t) return;
    const act = t.dataset.act, key = t.dataset.key, val = t.dataset.val;
    if (act === 'v-new') apptSheet.open();
    else if (act === 'v-type') store.saveVisit(key, { type: val });
    else if (act === 'v-cat') store.saveVisit(key, { category: val });
    else if (act === 'v-status') store.saveVisit(key, { status: val });
    else if (act === 'v-delete') {
      if (!confirm(isOB(store.visit(key)) ? 'Delete this visit? Questions being asked here go back to Open; answers already saved stay.' : 'Delete this appointment?')) return;
      for (const q of store.questionsForVisit(key)) if (qStatus(q) === 'asked') store.write('questions', q.key, { status: 'to_ask', askedAtVisitId: null });
      store.remove('visits', key).then(() => { location.hash = '#visits'; });
    } else if (act === 'q-answer') {
      const ta = this.frame.querySelector(`textarea[data-q-ans="${CSS.escape(key)}"]`);
      const answer = ta?.value.trim();
      if (!answer) { ta?.focus(); return; }
      ta.blur();
      const q = store.question(key) || {};
      store.write('questions', key, { status: 'answered', answer, answeredBy: store.user, answeredAt: Date.now(), askedAtVisitId: t.dataset.visit, askedBy: q.askedBy || store.user, askedAt: q.askedAt || Date.now() });
    } else if (act === 'q-detach') store.write('questions', key, { status: 'to_ask', askedAtVisitId: null });
    else if (act === 'r-status') store.setResultStatus(key, val);
    else if (act === 'r-due-clear') store.saveResult(key, { confirmedDueDate: null, confirmedDueBy: null, confirmedDueAt: null });
    else if (act === 'r-delete') { if (confirm('Delete this record?')) store.remove('results', key).then(() => { location.hash = '#visits'; }); }
    else if (act === 'r-add') { uiState.open[uiState.open.has('r-add') ? 'delete' : 'add']('r-add'); this.update(); this.frame.querySelector('form[data-add-result] input')?.focus(); }
  },
  onSubmit(e) {
    const form = e.target.closest('form[data-add-result]');
    if (!form) return;
    e.preventDefault();
    const name = form.name.value.trim();
    if (!name) return;
    uiState.open.delete('r-add');
    store.addResult({ name, category: form.category.value }).then((k) => { location.hash = `#visits/r/${k}`; });
  },

  // ---- pages ----
  update() {
    const [kind, key] = this.params;
    if (kind === 'symptoms') return symptomLog.update();
    if (kind === 'since') return sinceView.update();
    if (kind === 'v') return this.visitPage(key);
    if (kind === 'r') return this.resultPage(key);
    return this.listPage();
  },
  listPage() {
    const today = todayISO();
    const all = store.visits();
    const f = APPT_FILTERS.includes(uiState.filter.get('visits')) ? uiState.filter.get('visits') : 'All';
    const counts = Object.fromEntries(APPT_FILTERS.map((x) => [x, all.filter((v) => apptPasses(v, x)).length]));
    const { upcoming, past } = sortVisits(all.filter((v) => apptPasses(v, f)));
    const results = store.results();
    const addOpen = uiState.open.has('r-add');
    const since = store.sinceLastVisit(), symCount = store.symptomList().length;
    this.frame.innerHTML = `
      <div class="sec-head"><h2 class="serif">Appointments</h2><small>${all.length ? `${all.length} on the calendar` : 'every appointment, on both phones'}</small></div>
      <button class="btn primary big" data-act="v-new">+ Appointment</button>
      <div class="two sym-links">
        <button class="linkrow" data-go="visits/since"><span>Since last visit<small>${since.visit ? `${since.entries.length} logged since ${formatDate(since.visit.date)}` : 'the symptom record for the waiting room'}</small></span><span class="arrow">→</span></button>
        <button class="linkrow" data-go="visits/symptoms"><span>Symptom log<small>${symCount ? `${symCount} logged` : 'by day, from Today'}</small></span><span class="arrow">→</span></button>
      </div>
      ${all.length ? `<div class="filters appt-filters" role="group" aria-label="Show">${APPT_FILTERS.map((x) => `<button type="button" class="opt${x === f ? ' on' : ''}" data-appt-filter="${x}" aria-pressed="${x === f}">${x}<em>${counts[x]}</em></button>`).join('')}</div>` : ''}
      ${upcoming.length ? `<div class="grp vgrp">Upcoming</div>${upcoming.map((v) => this.visitCard(v, today)).join('')}` : ''}
      ${past.length ? `<div class="grp vgrp">Past</div>${past.map((v) => this.visitCard(v, today)).join('')}` : upcoming.length ? '' : all.length ? `<div class="empty"><b>Nothing under ${esc(f)}</b>Switch to All to see the rest.</div>` : `<div class="empty"><b>No appointments yet</b>Tap + Appointment — a date is enough to start; OB visits, scans, classes, tours, anything.</div>`}
      <div class="sec-head" style="margin-top:var(--sp-26)"><h2 class="serif">Results &amp; labs</h2><small>ordered · scheduled · back</small></div>
      ${results.map((r) => this.resultCard(r)).join('')}
      ${addOpen ? `<form class="compose" data-add-result>
          <input type="text" name="name" placeholder="Name of the test or scan" autocomplete="off" enterkeyhint="done" data-hold>
          <div class="row"><select name="category" class="select" aria-label="Category">${RESULT_CATEGORIES.map((c) => `<option>${esc(c)}</option>`).join('')}</select><span><button type="button" class="btn sm" data-act="r-add">Cancel</button> <button class="btn sm primary" type="submit">Add</button></span></div>
        </form>` : `<div class="stack"><button class="btn" data-act="r-add">+ Add a record</button></div>`}`;
  },
  visitCard(v, today) {
    const up = visitStatus(v) === 'Upcoming';
    const late = up && v.date && v.date < today;
    const ob = isOB(v);
    const qs = ob ? store.questionsForVisit(v.key) : [];
    const sub = [v.location, ob && v.provider ? v.provider : ''].filter(Boolean).join(' · ');
    return `<button class="card visit-card${up ? ' upcoming' : ''}" data-go="visits/v/${esc(v.key)}">
      <div class="ev-date">${esc(whenLine(v))}</div>
      <div class="ev-title">${esc(appointmentTitle(v))}</div>
      ${sub ? `<div class="ev-note">${esc(sub)}</div>` : ''}
      ${v.summary ? `<div class="ev-note">${esc(v.summary)}</div>` : up && !sub ? `<div class="ev-note">${late ? 'Date has passed — open it to mark it completed' : 'Tap to fill in as you go'}</div>` : ''}
      <div class="v-foot">${catChip(v)}${up ? `<span class="chip${late ? ' sand' : ''}">${late ? 'Still marked upcoming' : 'Upcoming'}</span>` : `<span class="chip sand">Completed</span>`}${qs.length ? `<small>${qs.length} question${qs.length === 1 ? '' : 's'}</small>` : ''}${v.seenBy ? `<small>seen by ${esc(v.seenBy)}</small>` : ''}</div>
    </button>`;
  },
  visitPage(key) {
    const v = store.visit(key);
    if (!v) { this.frame.innerHTML = `<div class="page"><button class="back" data-go="visits">← Appointments</button><div class="empty"><b>Not on the calendar</b>That appointment was removed.</div></div>`; return; }
    const st = visitStatus(v), type = visitType(v), cat = categoryOf(v), ob = isOB(v), doc = `visits/${esc(key)}`, g = gestLabel(v.gest);
    const field = (label, f, placeholder = '') => `<label class="field"><span>${label}</span><input type="text" data-hold data-doc="${doc}" data-f="${f}" value="${esc(v[f] || '')}" placeholder="${esc(placeholder)}" autocomplete="off" enterkeyhint="done"></label>`;
    // OB-only blocks: type, seen by, vitals, questions, linked results
    let obTop = '', obBottom = '';
    if (ob) {
      const attached = store.questionsForVisit(key);
      const asked = attached.filter((q) => qStatus(q) === 'asked');
      const answered = attached.filter((q) => qStatus(q) === 'answered').sort((a, b) => (a.answeredAt || 0) - (b.answeredAt || 0));
      // attachable: Open, or marked Asked from the Questions tab without a visit
      const attachable = store.openQuestions().filter((q) => qStatus(q) === 'to_ask' || !q.askedAtVisitId);
      const linked = store.resultsForVisit(key);
      obTop = `<div class="field"><span>Type</span><div class="opts">${VISIT_TYPES.map((t) => `<button type="button" class="opt${t === type ? ' on' : ''}" data-act="v-type" data-key="${esc(key)}" data-val="${t}">${t}</button>`).join('')}</div></div>
      ${field('Seen by', 'seenBy', 'who you saw')}`;
      obBottom = `<div class="field"><span>Vitals <em>(as written down · optional)</em></span>
        <div class="vitals">${VITALS.map((x) => `<label><small>${esc(x.label)}</small><input type="text" data-hold data-doc="${doc}" data-f="vitals.${x.key}" value="${esc(v.vitals?.[x.key] || '')}" autocomplete="off" enterkeyhint="done"></label>`).join('')}</div>
      </div>`;
      this.obQuestions = `<div class="sec-head" style="margin-top:var(--sp-22)"><h2 class="serif">Questions</h2><small>${attached.length ? `${answered.length} of ${attached.length} answered here` : 'from Notes &amp; Qs'}</small></div>
      ${asked.length ? `<div class="grp vgrp">Asking at this visit</div>${asked.map((q) => this.askedCard(q, key)).join('')}` : ''}
      ${answered.length ? `<div class="grp vgrp">Answered here</div>${answered.map((q) => this.answeredCard(q)).join('')}` : ''}
      <div class="grp vgrp">Open questions</div>
      ${attachable.length ? `<div class="checklist"><ul class="items">${attachable.map((q) => `<li class="item">
          <label class="chk"><input type="checkbox" data-attach-q="${esc(q.key)}" data-visit="${esc(key)}"><span class="box"></span></label>
          <div class="item-body"><div class="item-text">${esc(q.text)}</div><div class="item-meta">Added by ${stamp(q.author || q.createdBy, q.createdAt)} · tick to ask it here</div></div></li>`).join('')}</ul></div>`
        : `<div class="empty"><b>Nothing open</b>Questions added under Notes &amp; Qs show up here.</div>`}
      <button class="linkrow" data-go="notes/questions"><span>Add a question<small>Notes &amp; Qs → Questions</small></span><span class="arrow">→</span></button>
      ${linked.length ? `<div class="sec-head" style="margin-top:var(--sp-22)"><h2 class="serif">Results from this visit</h2></div>${linked.map((r) => this.resultCard(r)).join('')}` : ''}`;
    } else this.obQuestions = '';
    this.frame.innerHTML = `<div class="page">
      <button class="back" data-go="visits">← Appointments</button>
      <div class="seg" role="group" aria-label="Status">${VISIT_STATUS.map((s) => `<button type="button" class="${s === st ? 'on' : ''}" data-act="v-status" data-key="${esc(key)}" data-val="${s}" aria-pressed="${s === st}">${s}</button>`).join('')}</div>
      <div>${catChip(v)}</div>
      <h2 class="title">${esc(appointmentTitle(v))}</h2>
      <small class="date-meta">${v.date ? `${g ? `${g} on this date` : ''}${v.gest?.due ? ` · counted against due ${fmtLong(v.gest.due)}` : ''}` : 'Set the date to stamp the week'}</small>
      <div class="field"><span>Category</span><div class="opts">${CATEGORIES.map((c) => `<button type="button" class="opt${c === cat ? ' on' : ''}" data-act="v-cat" data-key="${esc(key)}" data-val="${esc(c)}">${esc(c)}</button>`).join('')}</div></div>
      ${field('Title <em>(optional)</em>', 'title', ob ? `${type} visit` : cat)}
      <label class="field"><span>Date</span><input type="date" data-hold data-doc="${doc}" data-f="date" value="${esc(v.date || '')}"></label>
      <div class="two">
        <label class="field"><span>Time <em>(optional)</em></span><input type="time" data-hold data-doc="${doc}" data-f="time" value="${esc(v.time || '')}"></label>
        <label class="field"><span>Ends <em>(optional)</em></span><input type="time" data-hold data-doc="${doc}" data-f="endTime" value="${esc(v.endTime || '')}"></label>
      </div>
      ${field('Location', 'location', 'clinic, address, room…')}
      ${obTop}
      ${field('Provider', 'provider')}
      ${field('Who went', 'attendees', 'Q, Staci…')}
      ${obBottom}
      <label class="field"><span>${ob ? 'Summary' : 'Notes'}</span><textarea data-hold data-doc="${doc}" data-f="summary" placeholder="${ob ? 'What happened, what they said…' : 'Anything to remember…'}">${esc(v.summary || '')}</textarea></label>
      <label class="field"><span>Next steps</span><textarea data-hold data-doc="${doc}" data-f="nextSteps" placeholder="What's next, in their words…">${esc(v.nextSteps || '')}</textarea></label>
      ${v.date ? `<div class="stack cal-row">${icsLink(v)}<small class="hint">Opens in the phone's calendar with reminders a day and an hour before. Times are America/Phoenix.</small></div>` : ''}
      <small class="date-meta">Added by ${stamp(v.createdBy, v.createdAt)}${v.updatedAt && v.updatedAt - (v.createdAt || 0) > 2000 ? ` · last saved by ${stamp(v.updatedBy, v.updatedAt)}` : ''}</small>
      ${this.obQuestions}
      <div class="stack" style="margin-top:var(--sp-22)"><button class="btn danger ghost" data-act="v-delete" data-key="${esc(key)}">Delete ${ob ? 'visit' : 'appointment'}</button></div>
    </div>`;
  },
  askedCard(q, visitKey) {
    return `<article class="q asked">
      <div class="q-top"><div class="q-text">${esc(q.text)}</div></div>
      <div class="q-meta"><b>Asked</b> by ${stamp(q.askedBy, q.askedAt)}</div>
      <div class="q-answer"><textarea data-hold data-q-ans="${esc(q.key)}" placeholder="What did they say?">${esc(q.answer || '')}</textarea></div>
      <div class="q-actions"><button class="btn primary" data-act="q-answer" data-key="${esc(q.key)}" data-visit="${esc(visitKey)}">Save answer</button><button class="btn" data-act="q-detach" data-key="${esc(q.key)}">Not asked</button></div>
    </article>`;
  },
  answeredCard(q) {
    return `<article class="q answered">
      <div class="q-text">${esc(q.text)}</div>
      <div class="ans"><span class="k">Answer</span>${esc(q.answer)}</div>
      <div class="q-meta">Answered by ${stamp(q.answeredBy, q.answeredAt)}</div>
    </article>`;
  },
  resultCard(r) {
    const st = resultStatus(r), idx = RESULT_STATUS.indexOf(st);
    const when = r.resultDate ? `result ${formatDate(r.resultDate, { weekday: false })}` : r.scheduledDate ? `scheduled ${formatDate(r.scheduledDate, { weekday: false })}` : '';
    return `<button class="list-card result-card" data-go="visits/r/${esc(r.key)}">
      <div class="t"><b>${esc(r.name)}</b><span>${esc(resultCategory(r))}</span></div>
      <div class="s"><span class="status-chip s${idx}">${esc(st)}</span>${when ? `<span>${esc(when)}</span>` : ''}${r.key === DATING_ULTRASOUND_ID && r.confirmedDueDate ? `<span>due ${fmtLong(r.confirmedDueDate)}</span>` : ''}</div>
    </button>`;
  },
  resultPage(key) {
    const r = store.result(key);
    if (!r) { this.frame.innerHTML = `<div class="page"><button class="back" data-go="visits">← Appointments</button><div class="empty"><b>No such record</b>It may have been removed.</div></div>`; return; }
    const st = resultStatus(r), doc = `results/${esc(key)}`;
    const { upcoming, past } = sortVisits(store.obVisits());   // results link to OB visits only
    const all = [...upcoming, ...past];
    const hist = [...(r.history || [])].reverse();
    const dating = key === DATING_ULTRASOUND_ID;
    this.frame.innerHTML = `<div class="page">
      <button class="back" data-go="visits">← Appointments</button>
      <div><span class="tag med">${esc(resultCategory(r))}</span></div>
      <h2 class="title">${esc(r.name)}</h2>
      <div class="field"><span>Status</span>
        <div class="opts">${RESULT_STATUS.map((s) => `<button type="button" class="opt${s === st ? ' on' : ''}" data-act="r-status" data-key="${esc(key)}" data-val="${esc(s)}">${esc(s)}</button>`).join('')}</div>
        ${hist.length ? `<details class="info top"${uiState.open.has(`hist:${key}`) ? ' open' : ''}><summary data-fold="hist:${esc(key)}"><span>History</span><i aria-hidden="true">›</i></summary><div class="info-body"><ul class="hist">${hist.map((h) => `<li><b>${esc(h.status)}</b> · ${stamp(h.by, h.at)}</li>`).join('')}</ul></div></details>` : `<small>No status changes yet.</small>`}
      </div>
      <div class="two">
        <label class="field"><span>Scheduled</span><input type="date" data-hold data-doc="${doc}" data-f="scheduledDate" value="${esc(r.scheduledDate || '')}"></label>
        <label class="field"><span>Result date</span><input type="date" data-hold data-doc="${doc}" data-f="resultDate" value="${esc(r.resultDate || '')}"></label>
      </div>
      <label class="field"><span>Result</span><textarea data-hold data-doc="${doc}" data-f="result" placeholder="Copy it in as it was given.">${esc(r.result || '')}</textarea></label>
      <label class="field"><span>Notes</span><textarea data-hold data-doc="${doc}" data-f="notes" placeholder="Anything to remember about this one…">${esc(r.notes || '')}</textarea></label>
      <label class="field"><span>Linked visit</span>
        <select class="select" data-doc="${doc}" data-f="linkedVisitId"><option value="">— none —</option>${all.map((v) => `<option value="${esc(v.key)}"${v.key === r.linkedVisitId ? ' selected' : ''}>${v.date ? esc(formatDate(v.date, { year: true })) : 'No date'} · ${esc(appointmentTitle(v))}</option>`).join('')}</select>
      </label>
      ${dating ? `<label class="field"><span>Confirmed due date <em>(optional)</em></span>
        <div class="addrow" style="padding:0"><input type="date" data-hold data-doc="${doc}" data-f="confirmedDueDate" value="${esc(r.confirmedDueDate || '')}">${r.confirmedDueDate ? `<button type="button" class="btn sm" data-act="r-due-clear" data-key="${esc(key)}">Clear</button>` : ''}</div>
        <small>${r.confirmedDueDate ? `Set by ${stamp(r.confirmedDueBy, r.confirmedDueAt)}. ` : ''}The date the scan gives. Today shows a banner with one button — the app's due date only changes when someone taps it.</small>
      </label>` : ''}
      <small class="date-meta">${r.updatedBy ? `Last saved by ${stamp(r.updatedBy, r.updatedAt)}` : 'Nothing entered yet'}</small>
      ${r.seed ? '' : `<div class="stack" style="margin-top:var(--sp-22)"><button class="btn danger ghost" data-act="r-delete" data-key="${esc(key)}">Delete record</button></div>`}
    </div>`;
  },
};

// ---------- the "+ Appointment" sheet (#apptSheet) ----------
// Opened from Today and from the list. Title, category, date, time, end time,
// location — only the date is required (it defaults to today). Saving is one
// store.addVisit(), which stamps the gestational week exactly as a visit's;
// a half-filled sheet is not saved anywhere and does not survive a reload.
export const apptSheet = {
  el: null, category: DEFAULT_CATEGORY,
  bind() {
    this.el = document.getElementById('apptSheet');
    const form = this.el.querySelector('form');
    form.addEventListener('submit', (e) => { e.preventDefault(); this.save(); });
    this.el.addEventListener('click', (e) => {
      if (e.target === this.el) return this.close();   // backdrop
      const t = e.target.closest('[data-appt],[data-appt-cat]');
      if (!t) return;
      if (t.dataset.apptCat !== undefined) { this.category = t.dataset.apptCat; this.paint(); }
      else if (t.dataset.appt === 'cancel') this.close();
    });
  },
  open({ category = DEFAULT_CATEGORY } = {}) {
    const form = this.el.querySelector('form');
    form.reset();
    form.date.value = todayISO();
    this.category = CATEGORIES.includes(category) ? category : DEFAULT_CATEGORY;
    this.paint();
    this.el.hidden = false;
    form.title.focus();
  },
  paint() {
    this.el.querySelector('#apptCats').innerHTML = CATEGORIES.map((c) => `<button type="button" class="opt${c === this.category ? ' on' : ''}" data-appt-cat="${esc(c)}" aria-pressed="${c === this.category}">${esc(c)}</button>`).join('');
  },
  async save() {
    const form = this.el.querySelector('form');
    const date = form.date.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { form.date.focus(); return; }
    const draft = { date, time: form.time.value || null, endTime: form.endTime.value || null, title: form.title.value, location: form.location.value, category: this.category };
    this.close();
    const key = await store.addVisit(draft);
    window.toast?.('Appointment added', { action: 'Open', duration: 5000, onAction: () => { location.hash = `#visits/v/${key}`; } });
  },
  close() { if (this.el) this.el.hidden = true; },
};
