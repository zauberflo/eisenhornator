import { GROUPS, MIKE5_URL, pageUrl } from './catalog.js';
import * as L from './logic.js';
import * as S from './store.js';
import { h, icon, button, iconButton, toast, dialog, confirmDialog, busy, explain } from './ui.js';
import { openTimer, testSound } from './timer.js';
import * as M from './mike5.js';
import { planFor, extrasFor, slotOf, mergePlan, addSynced, blockPlan, withOwn, editPlan, cleanPlan, slotLogs, reviewBlock, catchUp, BLOCKS, liveProfile, PLAN_GROUPS, TIMES, LATE_FROM, profileFor, timesFor, ownInterval, intervalName, intervalWeek, EXTRA, extraInterval, pickExtra } from './plan.js';

const root = document.getElementById('root');
const app = {
  account: null, catalog: null, logs: [], notes: new Map(), view: 'train', date: L.isoDate(),
  blocks: [], settings: null, team: [], filter: { user: 'ALL', year: 'ALL', month: 'ALL', group: 'ALL', text: '' },
  limit: 20, progressKey: null, progressMode: 'strength', trendOpen: new Set(), teamRange: '30', teamCode: null,
};
const DEFAULTS = { goal: 5, active: null, times: {}, half: null };
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

const de = (n, digits = 1) => n.toLocaleString('de-DE', { maximumFractionDigits: digits });
const level = (n) => `S${de(n)}`;
const fmtDate = (iso, opts = { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }) => (iso ? L.fromIso(iso).toLocaleDateString('de-DE', opts) : 'Ohne Datum');
// Jede Art von Wert hat ihre eigene Farbe, siehe „Werte“ in app.css
const val = (kind, ...text) => h('span', { class: `v-${kind} num` }, text);
const shortDate = (iso) => fmtDate(iso, { day: '2-digit', month: '2-digit' });
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const me = () => app.account.name;
const mine = () => app.logs.filter((l) => l.userId === me());
const step = () => (app.settings.half ? 0.5 : 1);
const planAt = (date) => mergePlan(date, app.settings.mike5, app.account.plan);
// Aktuelles Intervall: aus dem Jahresplan oder ein selbst angelegtes. times fehlt, solange
// Arbeits- und Pausenzeit für diese Satzzahl nicht bekannt sind. key steht für einen
// Durchlauf des Intervalls, week für die Woche darin.
function currentInterval(date = app.date) {
  const own = app.settings.intervals.find((i) => i.id === app.settings.active);
  const plan = planAt(date);
  const known = profileFor(plan.sets, app.settings.times[plan.sets]);
  const run = own
    ? { own, sets: own.sets, profile: profileFor(own.sets, own), week: intervalWeek(own.start, date), key: `${own.id}|${own.start}` }
    : { sets: plan.sets, profile: plan.live ? liveProfile(plan.live, known) : known, week: plan.blockWeek, key: plan.next, live: plan.live };
  // Verkürzt wird von selbst, von Hand umschaltbar. Gemerkt wird nur die Abweichung.
  // In abgeglichenen Wochen sagt mike5, ob die Pause schon verkürzt ist.
  const late = run.profile != null && (run.live?.phase ? run.live.phase >= LATE_FROM : run.week >= run.profile.lateFrom);
  const pick = app.settings.restPick;
  const short = pick?.key === run.key ? pick.short : late;
  return { ...run, late, short, times: timesFor(run.profile, short) };
}
function pickRest({ key, late }, short) {
  app.settings.restPick = short === late ? null : { key, short };
  saveSettings(); refresh();
}
// Zeiten eines Eintrags: gespeichert, sonst aus dem Profil der Satzzahl. Zusatzübungen
// haben nur gespeicherte, weil ihr Intervall nicht an der Satzzahl hängt.
function timesOf(l) {
  if (l.work) return l;
  if (l.isExtra) return null;
  const sets = l.levels.length;
  const plan = l.date ? planFor(l.date) : null;
  const profile = profileFor(sets, app.settings.times[sets]);
  return timesFor(profile, plan?.sets === sets && plan.blockWeek >= profile?.lateFrom);
}
// Die Big 5 der Woche mit Stand. next ist die, die als Nächstes dran ist.
function planRows(plan = planAt(app.date)) {
  const monday = L.weekStart(app.date);
  const logs = mine().filter((l) => l.date && L.weekStart(l.date) === monday);
  const rows = PLAN_GROUPS.map((g, i) => {
    const ex = plan.ex[i] && app.catalog.get(plan.ex[i]);
    return { g, ex, day: L.addDays(monday, i), done: slotLogs(logs, i, plan.ex[i]).length > 0 };
  });
  return { rows, next: rows.find((r) => r.day === app.date && !r.done) ?? rows.find((r) => !r.done) };
}
// Grundübung, zu der die Zusatzübungen passen sollen: die zuletzt gewählte, sonst die an diesem Tag
// gespeicherte, sonst die nächste laut Plan
function mainSlot() {
  const plan = planAt(app.date);
  const chosen = app.blocks.filter((b) => !b.isExtra).map((b) => ({ ...b, group: app.catalog.get(b.exerciseId)?.group })).reverse();
  for (const b of [...chosen, ...mine().filter((l) => l.date === app.date && !l.isExtra)]) {
    const slot = slotOf(b, plan.ex, plan.tips?.ex);
    if (slot != null) return { slot, name: b.name };
  }
  const { rows, next } = planRows(plan);
  const slot = next ? rows.indexOf(next) : Math.min(4, (L.fromIso(app.date).getDay() + 6) % 7);
  return { slot, name: rows[slot].ex?.name ?? GROUPS[PLAN_GROUPS[slot]].name };
}
const mike5Extras = () => extrasFor(planAt(app.date).tips, mainSlot().slot);
// Als was mike5 eine Übung vorsieht: zuerst passend zur Grundübung, sonst irgendwann in der Woche
function mike5Role(id) {
  const { tips } = planAt(app.date);
  if (!tips) return null;
  const m = mike5Extras();
  for (const [assist, core] of [[m.assist, m.core], [tips.extra.flat(), tips.core.flat()]]) {
    if (assist.includes(id)) return 'assist';
    if (core.includes(id)) return 'core';
  }
  return null;
}
const mike5Times = (id) => { const times = planAt(app.date).tips?.assist; return times && mike5Role(id) === 'assist' ? { ...times, id: 'mike5', name: 'mike5' } : null; };
const isCore = (id) => mike5Role(id) === 'core';
// Intervall einer Zusatzübung, je Übung gemerkt. Ohne eigene Wahl gilt mike5: Assistance mit dem
// Intervall von dort, Core ohne Zeiten. Sonst das erste eigene Intervall.
function extraOf({ exerciseId: id }) {
  const pick = app.settings.extraFor[id];
  const fromMike5 = (!pick || pick === 'mike5') && mike5Times(id);
  return fromMike5 || pickExtra(app.settings.extras, pick ?? (isCore(id) ? 'none' : undefined));
}
// Arbeitszeit für den Kraftverlauf. Zusatzübungen ohne gespeicherte Zeit zählen mit der Vorgabe von 40 s,
// Grundübungen nach der Satzzahl, auch wenn nur ein Wert für alle Sätze eingetragen ist.
const workOf = (l) => l.work ?? (l.isExtra ? EXTRA.work : profileFor(setsOf(l), app.settings.times[setsOf(l)])?.work) ?? null;
const power = (l) => L.powerIndex(l, timesOf(l));
const saveSettings = () => S.local.set(`eh_settings_${me()}`, app.settings);
const saveDraft = () => S.local.set(`eh_draft_${me()}`, app.blocks.length ? { at: Date.now(), blocks: app.blocks } : null);
const stateText = (state, done) => (state === 'queued' ? 'Offline gespeichert. Wird übertragen, sobald du Netz hast.' : done);

function setLogs(logs) {
  app.logs = logs.sort(L.byNewest);
  app.notes = L.annotate(app.logs);
}

// ---------- Anmeldung ----------
function renderLogin(mode = 'login', name = '') {
  const T = {
    login: { btn: 'Anmelden', act: S.login },
    register: { title: 'Konto anlegen', btn: 'Konto anlegen', act: S.register, secret: 'Sicherheitswort (zum Zurücksetzen des Passworts)' },
    reset: { title: 'Passwort zurücksetzen', btn: 'Neues Passwort speichern', act: S.resetPassword, secret: 'Dein Sicherheitswort' },
  }[mode];
  const user = h('input', { autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true, value: name });
  const pw = h('input', { type: 'password', autocomplete: mode === 'login' ? 'current-password' : 'new-password', required: true });
  const secret = T.secret && h('input', { autocomplete: 'off', required: true });
  const submit = h('button', { class: 'btn btn-primary btn-big', type: 'submit' }, T.btn);
  const field = (label, input) => h('label', { class: 'field' }, h('span', {}, label), input);
  root.replaceChildren(h('main', { class: 'login' },
    h('img', { src: 'icons/emblem.png', width: 200, height: 112, alt: '' }),
    h('div', {}, h('h1', { class: 'brand' }, 'Eisenhornator'), h('p', { class: 'muted' }, 'Dein Trainingstagebuch für das Eisenhorn')),
    S.local.get(INVITE, null) && h('p', { class: 'hint' }, `Du bist in ein Eisenhorn-Team eingeladen. Melde dich an oder leg ein Konto an. Hast du die App schon auf dem Home-Bildschirm? Dann gib dort unter „Team“ den Code ${L.showTeamCode(S.local.get(INVITE))} ein.`),
    h('form', { onsubmit: (e) => {
      e.preventDefault();
      busy(submit, async () => { S.session.start(await T.act(user.value, pw.value, secret?.value)); await start(); });
    } }, T.title && h('h2', {}, T.title), field('Name', user), field(mode === 'reset' ? 'Neues Passwort' : 'Passwort', pw),
    secret && field(T.secret, secret), submit),
    mode === 'login'
      ? h('div', { class: 'row between' }, button('Konto anlegen', () => renderLogin('register', user.value), 'btn-link'),
        button('Passwort vergessen?', () => renderLogin('reset', user.value), 'btn-link'))
      : button('Zurück zur Anmeldung', () => renderLogin('login', user.value), 'btn-link')));
}

// ---------- Rahmen ----------
const VIEWS = {
  train: ['Training', renderTrain], history: ['Verlauf', renderHistory], progress: ['Fortschritt', renderProgress],
  team: ['Team', renderTeam], more: ['Mehr', renderMore],
};
let main;

function renderShell() {
  main = h('main', { class: 'stack' });
  // Nur .scroll bewegt sich. Das Menü steht daneben und braucht kein position: fixed, das
  // auf iPhones beim Scrollen mitwandern kann.
  root.replaceChildren(h('div', { class: 'frame' }, h('div', { class: 'scroll' }, h('div', { class: 'shell' },
    h('header', { class: 'top' }, h('h1', { class: 'brand' }, 'Eisenhornator'),
      h('span', { class: 'who' }, me(), app.account.isMaster && ' (Master)')), main)),
  h('nav', { class: 'nav', 'aria-label': 'Bereiche' }, Object.entries(VIEWS).map(([id, [label]]) => h('button', {
    type: 'button', 'data-view': id, onclick: () => show(id),
  }, icon(id), label)))));
  show(app.view);
}
const toTop = () => { const el = document.querySelector('.scroll'); if (el) el.scrollTop = 0; };
function show(view) {
  app.view = view;
  document.querySelectorAll('.nav button').forEach((b) => (b.dataset.view === view ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  refresh();
  toTop();
  if (view === 'team') syncTeam().catch(() => {});
}
const refresh = () => main.replaceChildren(...[VIEWS[app.view][1]()].flat().filter(Boolean));

// Führt zur öffentlichen Seite von Eisenhorn mit bewegter Darstellung und Beschreibung
const guideLink = (ex, text) => pageUrl(ex) && h('a', {
  href: pageUrl(ex), target: '_blank', rel: 'noopener', class: text ? 'guide' : 'icon-btn', 'aria-label': `Ausführung ansehen: ${ex.name}`, title: 'Ausführung ansehen',
}, icon('play'), text);

// ---------- Übungsauswahl ----------
function pickExercise(onPick, startGroup = null, tips = []) {
  let group = startGroup;
  const search = h('input', { type: 'search', placeholder: 'Nummer oder Name', 'aria-label': 'Übung suchen', oninput: () => draw() });
  const list = h('div', { class: 'picker-list' });
  const chips = h('div', { class: 'chips' });
  const latest = new Map();
  for (const l of mine()) if (l.exerciseId && !latest.has(l.exerciseId)) latest.set(l.exerciseId, l);
  const item = (e) => {
    const last = latest.get(e.id);
    return h('div', { class: 'pick-row' }, h('button', { type: 'button', onclick: () => { d.close(); onPick(e); } },
      h('span', { class: 'nr num' }, e.id), h('span', {}, e.name), h('span', { class: 'muted small num' }, last && shortDate(last.date))), guideLink(e));
  };
  function draw() {
    chips.replaceChildren(...[[null, { name: 'Alle' }], ...Object.entries(GROUPS)].map(([id, g]) => h('button', {
      type: 'button', class: 'chip', 'aria-pressed': String(group === id), onclick: () => { group = id; draw(); },
    }, g.name)));
    const hits = app.catalog.search(search.value, group);
    const recent = search.value.trim() ? [] : [...latest.keys()].map(app.catalog.get).filter((e) => !group || e.group === group).slice(0, 6);
    const advised = search.value.trim() ? [] : tips.map(app.catalog.get).filter((e) => e && (!group || e.group === group));
    list.replaceChildren(...(hits.length ? [
      advised.length && h('h3', {}, 'Von mike5, passend zur Grundübung'), ...advised.map(item),
      recent.length && h('h3', {}, 'Zuletzt trainiert'), ...recent.map(item),
      recent.length && h('h3', {}, 'Alle Übungen'), ...hits.map(item),
    ].filter(Boolean) : [h('p', { class: 'empty' }, 'Keine Übung gefunden.')]));
    list.scrollTop = 0;
  }
  const d = dialog('Übung wählen', h('div', { class: 'picker' }, search, chips, list), { wide: true });
  draw();
}

// ---------- Eingabe einer Übung (Training und Bearbeiten) ----------
function newBlock(ex, isExtra) {
  const all = mine().filter((l) => l.exerciseId === ex.id);
  const { sets } = currentInterval();
  // Voreingestellt ist immer das letzte Training dieser Übung, auch bei anderer Satzzahl
  const last = all.find((l) => l.levels.length);
  // Zusatzübungen aus mike5: Satzzahl von dort, bei Core ein Satz bis nichts mehr geht
  const planned = isExtra ? extraOf({ exerciseId: ex.id })?.sets ?? (!last && isCore(ex.id) ? 1 : null) : sets;
  return {
    exerciseId: ex.id, name: ex.name, piston: last?.piston ?? '26', height: last?.height ?? null,
    levels: !planned && last ? [...last.levels] : L.resizeLevels(last?.levels ?? [], planned ?? sets), isExtra, notes: '', touched: false,
  };
}

// Ein einzelner Wert bei einer Grundübung steht für alle Sätze: So sind ältere Einträge abgekürzt
const setsOf = (l) => (l.levels.length === 1 && !l.isExtra && l.date ? planAt(l.date).sets : l.levels.length);
const listLevels = (levels, piston) => `${levels.map(level).join(' / ')}${piston ? ` mit P${piston}` : ''}`;

// Hinweis über den Sätzen: letztes Training, Vorjahr und ein Vorschlag mit Begründung
function adviceHint(block, logs, apply) {
  const n = block.levels.length;
  const a = L.advise(logs, { date: app.date, sets: n, piston: block.piston, days: L.trainingDays(mine()), step: step(), setsOf, rule: block.isExtra ? null : TIMES[n] });
  const old = !a && logs.find((l) => l.levels.length); // alter Eintrag ohne Kolben
  const line = (label, ...rest) => h('p', {}, `${label}: `, rest);
  if (old) return [line(`Zuletzt am ${shortDate(old.date)}`, val('level', listLevels(old.levels)), ', Kolben unbekannt')];
  if (!a) return [h('span', {}, 'Diese Übung hast du noch nicht eingetragen. S5 ist nur ein Startwert.')];
  const { last, ref, year, next } = a;
  const nSets = plural(n, 'Satz', 'Sätzen');
  const never = last.piston !== block.piston;
  const reason = next && {
    pause: `Du hattest ${a.pause} Tage Trainingspause, steig deshalb leichter ein.`,
    less: 'Zuletzt ging es zweimal zurück. Eine Stufe leichter hilft, wieder Tritt zu fassen.',
    up: next.piston === ref.piston ? 'Nächster Schritt:' : `Mehr geht mit P${ref.piston} nicht, weiter geht es mit P${next.piston}.`,
    start: `Mit ${nSets} hast du diese Übung noch nicht eingetragen. Eisenhorn empfiehlt für Satz 1 ${plural(TIMES[n]?.below, 'Stufe', 'Stufen')} unter deinem Maximum.`,
    sets: '',
  }[a.reason];
  const text = [
    line(`Zuletzt am ${shortDate(last.date)}`, val('level', listLevels(last.levels, last.piston))),
    never && h('p', {}, `Mit P${block.piston} noch nie, deshalb Stufen mit ähnlicher Last.`),
    ref !== last && line(`Mit ${nSets} am ${fmtDate(ref.date, { day: '2-digit', month: '2-digit', year: '2-digit' })}`, val('level', listLevels(ref.levels, ref.piston))),
    year && year !== ref && line(`Vor einem Jahr mit ${nSets}`, val('level', listLevels(year.levels, year.piston)),
      Math.abs(a.diff) < 0.2 ? ', gleich viel wie zuletzt' : [', ', val('kg', `${de(Math.abs(a.diff))} kg`), ` ${a.diff > 0 ? 'weniger' : 'mehr'} als zuletzt`]),
    reason && h('p', {}, reason),
  ];
  const show = next && !never && (next.levels.join() !== block.levels.join() || next.piston !== block.piston);
  return [h('div', { class: 'facts' }, text), show && button(`${listLevels(next.levels, next.piston !== block.piston && next.piston)} ${a.reason === 'sets' ? 'übernehmen' : 'versuchen'}`, () => apply(next))].filter(Boolean);
}

function blockEditor(block, { onChange, onRemove, history }) {
  const sets = h('div', { class: 'sets' });
  const count = h('span', { class: 'num' });
  const hint = h('div');
  const pistons = h('div', { class: 'seg', role: 'group', 'aria-label': 'Kolben' }, ['12', '26'].map((p) => h('button', {
    type: 'button', 'data-p': p, onclick: () => { switchPiston(p); draw(); onChange(); },
  }, `P${p}`)));
  // P12 und P26 haben eigene Stufen: beim Wechsel die zuletzt mit diesem Kolben benutzten
  // laden. Was hier schon eingestellt war, kommt beim Zurückwechseln wieder.
  const lastWith = (p) => history?.().find((l) => l.piston === p && l.levels.length);
  const kept = {};
  const switchPiston = (p) => {
    if (p === block.piston) return;
    if (history) {
      kept[block.piston] = { levels: [...block.levels], height: block.height, touched: block.touched };
      const from = kept[p] ?? lastWith(p);
      if (from) {
        block.levels = L.resizeLevels(from.levels, block.levels.length);
        block.height = from.height; height.value = block.height ?? '';
        block.touched = from.touched ?? false;
      } else block.levels = block.levels.map((l) => L.convertLevel(l, block.piston, p, step())); // noch nie benutzt: ähnliche Last
    }
    block.piston = p;
    block.adjusted = true;
  };
  const change = (i, dir) => {
    block.touched = true;
    const v = L.stepLevel(block.levels[i], dir, step());
    // Folgende Sätze ziehen mit, wie bisher
    for (let n = i; n < block.levels.length; n++) block.levels[n] = v;
    draw(); onChange();
  };
  const resize = (d) => {
    const n = Math.min(L.MAX_SETS, Math.max(1, block.levels.length + d));
    const last = !block.touched && lastWith(block.piston);
    block.levels = L.resizeLevels(last ? last.levels : block.levels, n);
    block.adjusted = true;
    draw(); onChange();
  };
  let cells = [];
  function draw() {
    if (cells.length !== block.levels.length) {
      cells = block.levels.map((_, i) => {
        const lv = h('strong', { class: 'num' });
        const kg = h('span', { class: 'kg v-kg num' });
        const live = history && (block.isExtra ? extraOf(block) : currentInterval().live);
        const goal = live?.intensity?.length === block.levels.length && live.intensity[i];
        return { lv, kg, el: h('div', { class: 'set', role: 'group', 'aria-label': `Satz ${i + 1}` }, h('span', {}, `Satz ${i + 1}`, goal && [' ', val('int', `${goal} %`)]), lv, kg,
          h('div', {}, button('−', () => change(i, -1), 'step', { 'aria-label': `Satz ${i + 1}: Stufe runter` }),
            button('+', () => change(i, 1), 'step', { 'aria-label': `Satz ${i + 1}: Stufe rauf` }))) };
      });
      sets.replaceChildren(...cells.map((c) => c.el));
    }
    block.levels.forEach((l, i) => {
      const kg = L.kgFor(block.piston, l);
      cells[i].lv.textContent = level(l);
      cells[i].kg.textContent = kg == null ? 'Kolben fehlt' : `${de(kg, 2)} kg`;
    });
    count.textContent = block.levels.length;
    pistons.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.p === block.piston)));
    hint.className = history ? 'hint row between' : '';
    hint.replaceChildren(...(history ? adviceHint(block, history(), (next) => {
      block.piston = next.piston; block.levels = [...next.levels]; block.touched = true; draw(); onChange();
    }) : []));
  }
  const title = h('button', { type: 'button', class: 'pick', onclick: () => pickExercise((ex) => {
    if (history) Object.assign(block, newBlock(ex, block.isExtra), { notes: block.notes });
    else Object.assign(block, { exerciseId: ex.id, name: ex.name });
    drawTitle(); drawGuide(); drawTrend(); drawExtra(); cells = []; draw(); height.value = block.height ?? ''; onChange();
  }) });
  const drawTitle = () => title.replaceChildren(block.exerciseId ? `${block.exerciseId}: ${block.name}` : block.name || 'Übung zuordnen', h('small', {}, 'Übung ändern'));
  const guide = h('div');
  const drawGuide = () => guide.replaceChildren(guideLink(app.catalog.get(block.exerciseId), 'Ausführung ansehen') || '');
  const height = h('input', { type: 'number', inputmode: 'numeric', min: 0, max: 300, value: block.height ?? '', placeholder: '0', oninput: (e) => {
    block.height = Math.min(300, Math.max(0, Math.round(Number(e.target.value)))) || null; block.touched = true; onChange();
  } });
  // Intervall und Timer gibt es nur für Zusatzübungen im laufenden Training
  const extra = h('div', { style: 'margin:.75rem 0' });
  const drawExtra = () => extra.replaceChildren(...(history && block.isExtra ? [extraPanel(block)] : []));
  const trend = h('div');
  const drawTrend = () => trend.replaceChildren((history && strengthPanel(block.exerciseId, history())) || '');
  drawTitle(); drawGuide(); drawTrend(); draw(); drawExtra();
  return h('section', { class: 'block' },
    h('div', { class: 'block-head' }, title, onRemove && iconButton('close', 'Übung entfernen', onRemove)),
    guide, hint, trend,
    h('div', { class: 'fields' },
      h('div', { class: 'field' }, h('span', {}, 'Kolben'), pistons),
      h('label', { class: 'field' }, h('span', {}, 'Höhe in cm'), height),
      h('div', { class: 'field' }, h('span', {}, 'Sätze'), h('div', { class: 'stepper' },
        button('−', () => resize(-1), 'step', { 'aria-label': 'Ein Satz weniger' }), count, button('+', () => resize(1), 'step', { 'aria-label': 'Ein Satz mehr' })))),
    extra, sets,
    h('div', { class: 'row' }, h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: block.isExtra, onchange: (e) => { block.isExtra = e.target.checked; drawExtra(); cells = []; draw(); onChange(); } }), 'Zusatzübung'),
      h('input', { type: 'text', 'aria-label': 'Notiz', placeholder: 'Notiz', maxlength: 500, value: block.notes, style: 'flex:1 1 200px;width:auto', oninput: (e) => { block.notes = e.target.value; onChange(); } })));
}

// ---------- Abgleich mit mike5 ----------
const mike5Key = () => `eh_mike5_${me()}`;
const mike5Token = () => S.local.get(mike5Key(), null);
const SYNC_AFTER = 6 * 36e5;

const mike5Tips = () => { const m = mike5Extras(); return [...new Set([...m.assist, ...m.core])]; };

// Assistance und Core passend zur Grundübung, zum Antippen
function extrasPanel() {
  const m = mike5Extras();
  const done = new Set(mine().filter((l) => l.date === app.date).map((l) => l.exerciseId));
  const part = (title, ids, text) => {
    const list = ids.map(app.catalog.get).filter(Boolean);
    return list.length > 0 && h('div', {}, h('h3', {}, title), text && h('p', { class: 'small muted' }, text),
      h('div', { class: 'big5' }, list.map((ex) => {
        const open = app.blocks.some((b) => b.exerciseId === ex.id);
        return h('div', { class: 'big5-row' }, h('button', { type: 'button', disabled: open, onclick: () => addBlock(ex, true) },
          h('span', { class: 'grow' }, h('b', {}, ex.name), h('span', { class: 'muted small num' }, ` Nr.\u00a0${ex.id}`)),
          h('span', { class: `small ${done.has(ex.id) ? 'finished' : 'muted'}` }, done.has(ex.id) ? 'erledigt' : open ? 'gewählt' : '')), guideLink(ex));
      })));
  };
  const t = m.times;
  const parts = [
    part('Assistance', m.assist, t && [`${plural(t.sets, 'Satz', 'Sätze')} je Übung, `, secondsColored(t), t.intensity && ['. Intensität: ', percent(t.intensity)]]),
    part('Core', m.core, 'Jede Übung einmal, bis du nicht mehr kannst.'),
  ].filter(Boolean);
  return parts.length > 0 && h('section', { class: 'panel stack' }, h('div', {}, h('h2', {}, 'Zusatzübungen von mike5'), h('p', { class: 'muted' }, `Passend zu ${mainSlot().name}`)), parts);
}

let syncing = null;
function syncMike5(token = mike5Token()) {
  const name = me();
  syncing ??= (async () => {
    try {
      const today = L.isoDate();
      const { plan, token: next } = await M.fetchPlan(token);
      if (S.session.user !== name) return;
      const before = mergePlan(today, app.settings.mike5);
      S.local.set(mike5Key(), next);
      app.settings.mike5 = { ...addSynced(app.settings.mike5, plan, today), at: Date.now() };
      saveSettings();
      const extras = (p) => JSON.stringify([p.extra, p.core]);
      const moved = before.sets !== plan.sets || before.ex.join() !== plan.ex.join() || (before.tips != null && extras(before.tips) !== extras(plan));
      if (app.view === 'train' || app.view === 'more') refresh();
      return moved;
    } catch (e) {
      if (e.relogin) S.local.remove(mike5Key());
      throw e;
    } finally { syncing = null; }
  })();
  return syncing;
}
// Beim Öffnen von selbst, höchstens alle sechs Stunden, in einer neuen Woche oder wenn dem
// gespeicherten Plan das Intervall der Assistance noch fehlt (bis Version 17)
function autoSync() {
  const { at = 0, weeks } = app.settings.mike5 ?? {};
  if (!mike5Token() || !navigator.onLine || (Date.now() - at < SYNC_AFTER && weeks?.[L.weekStart(L.isoDate())]?.assist !== undefined)) return;
  syncMike5().then((moved) => { if (moved) toast('mike5 hat den Plan geändert. Die Woche ist angepasst.'); })
    .catch((e) => { if (e.relogin) { toast(e.message, { error: true }); refresh(); } else console.warn(e.message); });
}

function mike5Panel() {
  const { at } = app.settings.mike5 ?? {};
  if (mike5Token()) {
    const now = button('Jetzt abgleichen', () => busy(now, async () => {
      try { await syncMike5(); toast('Mit mike5 abgeglichen.'); } catch (e) { if (e.relogin) refresh(); throw e; }
    }), 'btn');
    return h('section', { class: 'panel stack' }, h('h2', {}, 'mike5'),
      h('p', {}, at ? `Verbunden. Zuletzt abgeglichen am ${new Date(at).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}.` : 'Verbunden.'),
      h('p', { class: 'small muted' }, 'Big 5, Assistance und Core der Woche kommen samt Intervall und Intensität beim Öffnen der App von selbst.'),
      h('div', { class: 'row' }, now, button('Verbindung trennen', () => { S.local.remove(mike5Key()); refresh(); toast('Getrennt. Der zuletzt geladene Plan bleibt.'); }, 'btn-link')));
  }
  const mail = h('input', { type: 'email', required: true, autocomplete: 'section-mike5 username', autocapitalize: 'none', spellcheck: 'false' });
  const pw = h('input', { type: 'password', required: true, autocomplete: 'section-mike5 current-password' });
  const go = h('button', { type: 'submit', class: 'btn btn-primary btn-block' }, 'Mit mike5 verbinden');
  return h('section', { class: 'panel stack' }, h('h2', {}, 'mike5'),
    h('p', { class: 'muted' }, 'Holt Big 5, Assistance und Core der laufenden Woche samt Intervall und Intensität aus deinem mike5-Konto.'),
    h('form', { class: 'stack', onsubmit: (e) => {
      e.preventDefault();
      busy(go, async () => {
        const secret = pw.value;
        pw.value = '';
        const token = await M.connect(mail.value, secret);
        S.local.set(mike5Key(), token);
        await syncMike5(token);
        refresh(); toast('Verbunden und abgeglichen.');
      });
    } }, h('label', { class: 'field' }, h('span', {}, 'E-Mail bei Eisenhorn'), mail), h('label', { class: 'field' }, h('span', {}, 'Passwort bei Eisenhorn'), pw), go),
    h('p', { class: 'small muted' }, 'Dein Passwort geht direkt an eisenhorn.com und wird nicht gespeichert. Nur auf diesem Gerät bleibt eine Sitzung, die du jederzeit trennen kannst. Der Zugang ist von Eisenhorn nicht offiziell vorgesehen und kann ausfallen.'));
}

// ---------- Training ----------
function addBlock(ex, isExtra = app.blocks.length > 0) {
  app.blocks.push(newBlock(ex, isExtra));
  saveDraft(); refresh();
  main.querySelector('.block:last-of-type')?.scrollIntoView({ block: 'nearest' });
}

function weekPanel() {
  const today = L.isoDate();
  const start = L.weekStart(app.date);
  const days = L.trainingDays(mine());
  const n = Array.from({ length: 7 }, (_, i) => L.addDays(start, i));
  const done = n.filter((d) => days.has(d)).length;
  const goal = app.settings.goal;
  return h('section', { class: 'panel stack' },
    h('div', { class: 'row between' }, h('h2', {}, done >= goal ? 'Wochenziel erreicht' : `Noch ${plural(goal - done, 'Trainingstag', 'Trainingstage')}`),
      h('span', { class: 'muted num' }, `${done} von ${goal}`)),
    h('div', { class: 'week' }, n.map((d) => h('div', { class: `${days.has(d) ? 'done' : ''} ${d === today ? 'today' : ''}`, 'aria-label': `${fmtDate(d)}${days.has(d) ? ', trainiert' : ''}` },
      fmtDate(d, { weekday: 'short' }), h('i', { class: 'num' }, L.fromIso(d).getDate())))));
}

// ---------- Jahresplan: lernen und bearbeiten ----------
async function changePlan(block, base, slot, value, text) {
  const before = app.account.plan;
  const store = async (plan) => {
    const old = app.account.plan;
    app.account.plan = plan; refresh();
    try { return await S.savePlan(me(), plan); } catch (e) { app.account.plan = old; refresh(); throw e; }
  };
  try {
    const state = await store(editPlan(before, block, base, slot, value));
    toast(stateText(state, text), { action: 'Rückgängig', onAction: () => store(before).catch((e) => toast(explain(e), { error: true })) });
  } catch (e) { toast(explain(e), { error: true }); }
}
const baseOf = (block) => blockPlan(block, app.settings.mike5?.blocks?.[block]);
const exName = (id) => (id ? app.catalog.get(id)?.name ?? `Nr. ${id}` : 'keine Übung');

// Rückblick am letzten Wochenende eines Blocks und in der ersten Woche danach, bis er weggetippt wird
function reviewPanel() {
  const today = L.isoDate();
  const now = planAt(today);
  const ending = L.daysBetween(today, now.next) <= 2;
  if (!ending && now.blockWeek > 1) return null;
  const review = reviewBlock(mine(), ending ? today : L.addDays(L.weekStart(today), -1), planAt, setsOf);
  if (!review || app.settings.reviewed === review.start) return null;
  const { block, weeks, rows, advice } = review;
  const close = () => { app.settings.reviewed = review.start; saveSettings(); refresh(); };
  const group = advice?.slot != null && GROUPS[PLAN_GROUPS[advice.slot]].name;
  const apply = (slot, value, text) => { close(); changePlan(block, baseOf(block), slot, value, text); };
  const A = advice && {
    replace: () => [advice.from ? `Für ${group} hast du ${advice.times} Mal ${exName(advice.to)} statt ${exName(advice.from)} gemacht. Beim nächsten Mal gleich so planen?`
      : `Für ${group} fehlt in Block ${block} noch eine Übung. Du hast ${advice.times} Mal ${exName(advice.to)} gemacht. Beim nächsten Mal gleich so planen?`,
    'So planen', () => apply(advice.slot, advice.to, `Block ${block}: ${exName(advice.to)} ist eingeplant.`)],
    sets: () => [`Du hast meist ${advice.to} statt ${plural(advice.from, 'Satz', 'Sätze')} gemacht (${advice.times} von ${advice.of} Trainings). Beim nächsten Mal mit ${advice.to} planen?`,
      `Mit ${advice.to} planen`, () => apply('sets', advice.to, `Block ${block} hat jetzt ${plural(advice.to, 'Satz', 'Sätze')}.`)],
    skipped: () => [`${group} ${advice.times ? `war nur ${advice.times} Mal dran` : 'fehlte ganz'}${advice.from ? `, geplant war ${exName(advice.from)}` : ''}. Vielleicht passt dir eine andere Übung besser?`,
      'Andere Übung wählen', () => pickExercise((ex) => apply(advice.slot, ex.id, `Block ${block}: ${ex.name} ist eingeplant.`), PLAN_GROUPS[advice.slot])],
  }[advice.type]();
  return h('section', { class: 'panel stack' }, h('h2', {}, `Rückblick auf Block ${block}`),
    h('div', { class: 'meters' }, rows.map((r) => h('div', { class: 'meter' }, h('span', {}, GROUPS[r.group].name), h('div', {}, h('i', { style: `display:block;width:${(r.done / weeks) * 100}%` })), h('span', { class: 'num' }, r.done)))),
    h('p', { class: 'small muted' }, `Trainierte Wochen je Bereich, von ${weeks}.`),
    A && h('p', {}, A[0]),
    h('div', { class: 'row' }, A && button(A[1], A[2], 'btn btn-primary'), button(A ? 'Plan so lassen' : 'Verstanden', close, 'btn')));
}

function catchUpPanel() {
  const list = catchUp(mine(), app.date, planAt(app.date), app.settings.goal)
    .filter((r) => !app.blocks.some((b) => b.exerciseId === r.id || (!b.isExtra && app.catalog.get(b.exerciseId)?.group === r.group)));
  if (!list.length) return null;
  return h('section', { class: 'panel stack' }, h('h2', {}, 'Am Wochenende nachholen'),
    h('p', { class: 'muted' }, list.length > 1 ? 'Das kam diese Woche noch nicht dran, eines pro Tag:' : 'Das kam diese Woche noch nicht dran:'),
    h('div', { class: 'big5' }, list.map((r) => {
      const ex = r.id && app.catalog.get(r.id);
      return h('button', { type: 'button', onclick: () => (ex ? addBlock(ex, false) : pickExercise((e) => addBlock(e, false), r.group)) },
        h('b', {}, ex ? ex.name : `${GROUPS[r.group].big5} auswählen`), h('span', { class: 'small muted' }, GROUPS[r.group].name));
    })));
}

function planEditor() {
  const now = planAt(L.isoDate()).block;
  const block = app.planBlock ?? now;
  const base = baseOf(block);
  const own = app.account.plan?.[block];
  const plan = withOwn(base, own);
  const counts = [...new Set([...Object.keys(TIMES).map(Number), base.sets, plan.sets])].sort((a, b) => a - b);
  return h('section', { class: 'panel stack' }, h('h2', {}, 'Jahresplan'),
    h('div', { class: 'fields' },
      select('Block', String(block), BLOCKS.map((_, i) => [String(i + 1), `Block ${i + 1}${i + 1 === now ? ' (läuft)' : ''}`]), (v) => { app.planBlock = Number(v); refresh(); }),
      select('Sätze', String(plan.sets), counts.map((n) => [String(n), `${n}${n === base.sets ? ' (Vorgabe)' : ''}`]), (v) => changePlan(block, base, 'sets', Number(v), `Block ${block} hat jetzt ${plural(Number(v), 'Satz', 'Sätze')}.`))),
    h('div', { class: 'big5' }, PLAN_GROUPS.map((g, i) => h('div', { class: 'big5-row' },
      h('button', { type: 'button', onclick: () => pickExercise((ex) => changePlan(block, base, i, ex.id, `Block ${block}: ${ex.name} ist eingeplant.`), g) },
        h('span', { class: 'day-name muted small' }, ['Mo', 'Di', 'Mi', 'Do', 'Fr'][i]),
        h('span', { class: 'grow' }, h('b', {}, plan.ex[i] ? exName(plan.ex[i]) : `${GROUPS[g].big5} auswählen`),
          own?.ex?.[i] && h('span', { class: 'small muted' }, h('br'), `Vorgabe: ${exName(base.ex[i])}`))),
      own?.ex?.[i] && iconButton('close', `${GROUPS[g].name}: zurück zur Vorgabe`, () => changePlan(block, base, i, null, 'Zurück zur Vorgabe.'))))),
    h('p', { class: 'small muted' }, 'Deine Änderungen gelten jedes Jahr und auf allen Geräten. Sie gehen auch dem Abgleich mit mike5 vor.'));
}

// ---------- Zusatzübungen: Intervall und Timer ----------
const extraText = (i) => (i.name ? `${i.name}: ${i.work}/${i.rest} s` : seconds(i));

function extraPanel(block) {
  const current = extraOf(block);
  const own = current?.id !== 'mike5';
  const live = mike5Times(block.exerciseId);
  const choose = (id) => { app.settings.extraFor[block.exerciseId] = id; saveSettings(); refresh(); };
  return h('div', { class: 'stack', style: 'gap:.5rem' },
    h('div', { class: 'row', style: 'align-items:end;flex-wrap:nowrap' },
      h('div', { style: 'flex:1;min-width:0' }, select('Intervall der Zusatzübung', current?.id ?? 'none', [...[live, ...app.settings.extras].filter(Boolean).map((i) => [i.id, extraText(i)]), ['none', 'Ohne Zeiten']], choose)),
      current && h('button', { type: 'button', class: 'btn row', 'aria-label': `Timer für ${block.name}`, onclick: () => {
        openTimer({ sets: block.levels.length, work: current.work, rest: current.rest }, block.name, app.settings.loud !== false);
      } }, icon('timer'), 'Timer')),
    h('div', { class: 'row small' },
      current && own && button('Intervall anpassen', () => editExtra(current), 'btn-link inline'),
      button('Neues Intervall', () => editExtra(null, choose), 'btn-link inline')));
}

function editExtra(old, created = () => {}) {
  const input = (value, min) => h('input', { type: 'number', inputmode: 'numeric', min, max: 600, required: true, value: value ?? '' });
  const field = (label, el) => h('label', { class: 'field' }, h('span', {}, label), el);
  const name = h('input', { maxlength: 40, value: old?.name ?? '', placeholder: 'zum Beispiel Arme' });
  const work = input(old?.work, 5);
  const rest = input(old?.rest, 0);
  const s = app.settings;
  const d = dialog(old ? 'Intervall bearbeiten' : 'Intervall für Zusatzübungen', h('form', { class: 'stack', onsubmit: (e) => {
    e.preventDefault();
    const next = extraInterval({ ...old, name: name.value, work: work.value, rest: rest.value });
    s.extras = old ? s.extras.map((i) => (i.id === old.id ? next : i)) : [...s.extras, next];
    if (!old) created(next.id);
    saveSettings(); d.close(); refresh();
    toast(old ? 'Intervall geändert.' : 'Intervall angelegt.');
  } }, field('Name (freiwillig)', name),
  h('div', { class: 'fields' }, field('Arbeit in Sekunden', work), field('Pause in Sekunden', rest)),
  h('p', { class: 'small muted' }, 'Die Zahl der Sätze übernimmt der Timer aus der Übung.'),
  h('button', { type: 'submit', class: 'btn btn-primary btn-block' }, 'Intervall speichern'),
  old && button('Intervall löschen', () => {
    const before = s.extras;
    s.extras = before.filter((i) => i.id !== old.id);
    saveSettings(); d.close(); refresh();
    toast('Intervall gelöscht.', { action: 'Rückgängig', onAction: () => { s.extras = before; saveSettings(); refresh(); } });
  }, 'btn btn-block')));
}

const extraList = () => h('div', { class: 'stack' },
  app.settings.extras.length > 0 && h('div', { class: 'big5' }, app.settings.extras.map((i) => h('button', { type: 'button', 'aria-label': `${extraText(i)} bearbeiten`, onclick: () => editExtra(i) },
    h('b', {}, i.name || `${i.work}-${i.rest}`), h('span', { class: 'small muted num' }, secondsColored(i))))),
  h('p', { class: 'small muted' }, 'Beim Training wählst du je Zusatzübung eines davon. Ohne Auswahl gilt das erste, bei Übungen aus mike5 die Vorgabe von dort.'),
  button('Intervall für Zusatzübungen anlegen', () => editExtra()));

const seconds = (t) => `${t.work} s Arbeit, ${t.rest} s Pause`;
const bothRests = (p) => (p.late === p.rest ? seconds(p) : `${seconds(p)}, ab Woche ${p.lateFrom} nur ${p.late} s Pause`);
// Dieselben Angaben in Farbe
const secondsColored = (t) => [val('work', `${t.work} s Arbeit`), ', ', val('rest', `${t.rest} s Pause`)];
const bothRestsColored = (p) => [secondsColored(p), p.late !== p.rest && [`, ab Woche ${p.lateFrom} nur `, val('rest', `${p.late} s Pause`)]];
const percent = (list) => val('int', `${list.join(' / ')} %`);

// Umschalter zwischen normaler und verkürzter Pause. Ohne verkürzte Pause ein Weg, sie einzutragen.
function restSwitch(interval) {
  const { profile, short, late, week, own } = interval;
  if (!profile) return null;
  if (profile.late === profile.rest) return h('p', { class: 'small', style: 'margin:0 0 .8rem' }, h('span', { class: 'muted' }, 'Keine Pausenverkürzung. '), button('Eintragen', () => adjust(interval), 'btn-link inline'));
  return h('div', { class: 'field', style: 'margin-bottom:.8rem' }, h('div', { class: 'seg seg-rest', role: 'group', 'aria-label': 'Pause' },
    [[false, `Pause ${profile.rest} s`], [true, `Verkürzt ${profile.late} s`]].map(([v, t]) => button(t, () => pickRest(interval, v), '', { 'aria-pressed': String(v === short) }))),
  h('p', { class: 'small muted' }, short !== late ? `Von Hand gewählt, gilt bis zum Ende dieses ${own ? 'Intervalls' : 'Blocks'}.`
    : `Woche ${Math.max(1, week)} im ${own ? 'Intervall' : 'Block'}. ${late ? 'Die Pause ist jetzt verkürzt.' : `Ab Woche ${profile.lateFrom} verkürzt sich die Pause von selbst.`}`));
}

// Vorgesehene Intensität des Intervalls in einem Satz
function intensity(sets) {
  const { below, climb, hard } = TIMES[sets];
  return `Vorgabe: Satz 1 beginnt ${plural(below, 'Stufe', 'Stufen')} unter deinem Maximum${climb ? ', dann je Satz eine mehr bis zum Maximum' : ', dann halten'}. Ab Satz ${hard} an die Grenze.`;
}

function planPanel() {
  const plan = planAt(app.date);
  const interval = currentInterval();
  const { sets, times, own } = interval;
  const nextTimes = profileFor(plan.nextSets, app.settings.times[plan.nextSets]);
  const guide = !own && TIMES[sets]?.guide;
  const { rows, next } = planRows(plan);
  return h('section', { class: 'panel' }, h('div', { class: 'row between' }, h('h2', {}, `Big 5, Block ${plan.block} von 10`), h('span', { class: 'muted num' }, `KW ${plan.week}`)),
    h('p', { class: 'small', style: 'margin:.3rem 0 .6rem' }, own && `${intervalName(own)}: `, h('b', {}, plural(sets, 'Satz', 'Sätze')), ', ', times ? secondsColored(times) : 'Zeiten fehlen'),
    h('div', { class: 'row small', style: 'margin:0 0 .8rem' },
      button(times ? 'Anpassen' : 'Zeiten eintragen', () => adjust(interval), 'btn-link inline'),
      button('Wechseln', chooseInterval, 'btn-link inline')),
    restSwitch(interval),
    !own && plan.live?.intensity && h('p', { class: 'small', style: 'margin:0 0 .6rem' }, 'Intensität je Satz: ', percent(plan.live.intensity)),
    TIMES[sets] && h('p', { class: 'small muted', style: 'margin:0 0 .6rem' }, intensity(sets)),
    guide && h('p', { class: 'small', style: 'margin:0 0 .6rem' }, h('a', { href: guide, target: '_blank', rel: 'noopener' }, 'Anleitung zu diesem Intervall')),
    h('div', { class: 'big5' }, rows.map((r) => h('div', { class: 'big5-row' }, h('button', { type: 'button', onclick: () => (r.ex ? addBlock(r.ex, false) : pickExercise((ex) => addBlock(ex, false), r.g)) },
      h('span', { class: 'day-name muted small' }, fmtDate(r.day, { weekday: 'short' })),
      h('span', { class: 'grow' }, h('b', {}, r.ex ? r.ex.name : `${GROUPS[r.g].big5} auswählen`), r.ex && h('span', { class: 'muted small num' }, ` Nr.\u00a0${r.ex.id}`)),
      h('span', { class: `small ${r.done ? 'finished' : r === next ? 'next' : 'muted'}` }, r.done ? 'erledigt' : r === next ? 'ist dran' : '')), guideLink(r.ex)))),
    h('p', { class: 'small muted', style: 'margin-top:.6rem' }, own ? `Ab ${shortDate(plan.next)} neuer Block mit anderen Übungen. Dein Intervall bleibt.` : `Ab ${shortDate(plan.next)} neuer Block mit ${plan.nextSets} Sätzen${nextTimes ? `: ${bothRests(nextTimes)}` : ''}.`),
    h('p', { class: 'small muted', style: 'margin-top:.3rem' }, plan.tips ? 'Diese Woche mit mike5 abgeglichen.' : !mike5Token() && button('Mit mike5 abgleichen', () => show('more'), 'btn-link inline')),
    h('a', { class: 'btn row center', style: 'margin-top:.9rem;text-decoration:none;color:inherit', href: MIKE5_URL, target: '_blank', rel: 'noopener' }, 'In mike5 öffnen', icon('open')));
}

const adjust = ({ own, sets }) => (own ? editInterval(own) : askTimes(sets, refresh));

// Fragt Arbeits- und Pausenzeit für eine Satzzahl einmal ab und merkt sie sich.
function askTimes(sets, then) {
  const saved = app.settings.times[sets];
  const old = profileFor(sets, saved ?? undefined); // gelöscht: Vorgabe zum Übernehmen zeigen
  const input = (value, min) => h('input', { type: 'number', inputmode: 'numeric', min, max: 600, required: true, value: value ?? '' });
  const work = input(old?.work, 5);
  const rest = input(old?.rest, 0);
  const late = input(old && old.late !== old.rest ? old.late : '', 0);
  late.required = false;
  late.placeholder = 'keine';
  const from = input(old?.lateFrom ?? LATE_FROM, 1);
  from.max = 8; // längster Block: KW 46 bis 53
  const d = dialog(`Intervall mit ${sets} Sätzen`, h('form', { class: 'stack', onsubmit: (e) => {
    e.preventDefault();
    app.settings.times[sets] = { work: Number(work.value), rest: Number(rest.value), late: Number(late.value === '' ? rest.value : late.value), lateFrom: Number(from.value) };
    saveSettings(); d.close(); then();
  } }, h('p', { class: 'muted' }, 'Die Zeiten stehen beim Intervall-Timer in mike5. Einmal eingetragen, merkt sich die App sie auch für das nächste Mal.'),
  h('div', { class: 'fields' }, h('label', { class: 'field' }, h('span', {}, 'Arbeit in Sekunden'), work), h('label', { class: 'field' }, h('span', {}, 'Pause in Sekunden'), rest)),
  h('div', { class: 'fields' }, h('label', { class: 'field' }, h('span', {}, 'Verkürzte Pause in Sekunden'), late), h('label', { class: 'field' }, h('span', {}, 'Verkürzt ab Woche'), from)),
  h('p', { class: 'small muted' }, 'Die Wochen zählen ab Beginn des Blocks. Ohne verkürzte Pause bleibt die Pause immer gleich.'),
  h('button', { type: 'submit', class: 'btn btn-primary btn-block' }, 'Zeiten speichern'),
  profileFor(sets, saved) && button('Zeiten löschen', () => {
    app.settings.times[sets] = null;
    saveSettings(); d.close(); refresh();
    toast('Zeiten gelöscht.', { action: 'Rückgängig', onAction: () => {
      if (saved) app.settings.times[sets] = saved; else delete app.settings.times[sets];
      saveSettings(); refresh();
    } });
  }, 'btn btn-block')));
}

// Startet ein eigenes Intervall in der laufenden Woche, null geht zurück zum Jahresplan
function activate(id) {
  const own = app.settings.intervals.find((i) => i.id === id);
  if (own && app.settings.active !== id) own.start = L.weekStart(L.isoDate());
  app.settings.active = own ? id : null;
  saveSettings(); refresh();
}

function intervalList(done = () => {}) {
  const { intervals, active } = app.settings;
  const row = (id, title, text, edit) => h('div', { class: 'big5-row' },
    h('button', { type: 'button', 'aria-pressed': String(id === active), onclick: () => { activate(id); done(); } },
      h('span', { class: 'grow' }, h('b', {}, title), h('br'), h('span', { class: 'small muted num' }, text)),
      h('span', { class: 'small next' }, id === active ? 'aktiv' : '')),
    edit && iconButton('edit', `${title} bearbeiten`, () => { done(); editInterval(edit); }));
  return h('div', { class: 'stack' }, h('div', { class: 'big5' },
    row(null, 'Nach Jahresplan', 'Satzzahl wechselt alle fünf Wochen'),
    intervals.map((i) => row(i.id, intervalName(i), [`${plural(i.sets, 'Satz', 'Sätze')}, `, bothRestsColored(profileFor(i.sets, i))], i))),
  button('Intervall anlegen', () => { done(); editInterval(); }));
}

function chooseInterval() {
  const d = dialog('Intervall wählen', intervalList(() => d.close()));
}

// Legt ein eigenes Intervall an oder ändert es
function editInterval(old) {
  const input = (value, min, max, attrs = {}) => h('input', { type: 'number', inputmode: 'numeric', min, max, required: true, value: value ?? '', ...attrs });
  const field = (label, el) => h('label', { class: 'field' }, h('span', {}, label), el);
  const name = h('input', { maxlength: 40, value: old?.name ?? '', placeholder: 'zum Beispiel 6-30-50' });
  const sets = input(old?.sets, 1, L.MAX_SETS);
  const work = input(old?.work, 5, 600);
  const rest = input(old?.rest, 0, 600);
  const late = input(old && old.late !== old.rest ? old.late : '', 0, 600, { required: false, placeholder: 'keine' });
  const from = input(old?.lateFrom ?? LATE_FROM, 1, 52);
  const d = dialog(old ? 'Intervall bearbeiten' : 'Intervall anlegen', h('form', { class: 'stack', onsubmit: (e) => {
    e.preventDefault();
    const next = ownInterval({ ...old, name: name.value, sets: sets.value, work: work.value, rest: rest.value, late: late.value, lateFrom: from.value });
    const s = app.settings;
    s.intervals = old ? s.intervals.map((i) => (i.id === old.id ? next : i)) : [...s.intervals, next];
    d.close();
    if (old) { saveSettings(); refresh(); } else activate(next.id);
    toast(old ? 'Intervall geändert.' : 'Intervall angelegt und aktiv.');
  } }, field('Name (freiwillig)', name),
  h('div', { class: 'fields' }, field('Sätze', sets), field('Arbeit in Sekunden', work), field('Pause in Sekunden', rest)),
  h('div', { class: 'fields' }, field('Verkürzte Pause in Sekunden', late), field('Verkürzt ab Woche', from)),
  h('p', { class: 'small muted' }, 'Die Wochen zählen ab dem Tag, an dem du das Intervall auswählst. Ohne verkürzte Pause bleibt die Pause immer gleich.'),
  h('button', { type: 'submit', class: 'btn btn-primary btn-block' }, 'Intervall speichern'),
  old && button('Intervall löschen', () => {
    app.settings.intervals = app.settings.intervals.filter((i) => i.id !== old.id);
    d.close(); activate(app.settings.active === old.id ? null : app.settings.active);
    toast('Intervall gelöscht.', { action: 'Rückgängig', onAction: () => { app.settings.intervals = [...app.settings.intervals, old]; saveSettings(); refresh(); } });
  }, 'btn btn-block')));
}

function startTimer() {
  const { sets, times } = currentInterval();
  const run = () => openTimer({ sets, ...currentInterval().times }, app.blocks.find((b) => !b.isExtra)?.name ?? plural(sets, 'Satz', 'Sätze'), app.settings.loud !== false);
  if (times) run(); else askTimes(sets, () => { refresh(); run(); });
}

function renderTrain() {
  const date = h('input', { type: 'date', value: app.date, max: L.addDays(L.isoDate(), 1), 'aria-label': 'Trainingstag', style: 'width:auto', onchange: (e) => {
    app.date = L.parseDate(e.target.value) ?? L.isoDate(); refresh();
  } });
  const save = button('Training speichern', () => busy(save, async () => {
    const { sets, times } = currentInterval();
    const timesFrom = (b) => {
      if (!b.isExtra) return b.levels.length === sets ? times : {};
      const extra = extraOf(b);
      return extra ? { work: extra.work, rest: extra.rest } : {};
    };
    const logs = app.blocks.map((b) => ({ ...b, ...timesFrom(b), userId: me(), date: app.date, notes: b.notes.trim() }));
    const { logs: saved, state } = await S.addLogs(logs);
    setLogs([...saved.map(enrich), ...app.logs]);
    const records = saved.filter((l) => app.notes.get(l.id)?.record);
    app.blocks = []; saveDraft(); refresh(); toTop();
    toast(stateText(state, records.length ? `Gespeichert. Neuer Bestwert: ${records.map((r) => r.name).join(', ')}` : 'Training gespeichert.'));
  }), 'btn btn-primary btn-big btn-block');
  // Wechselt die Grundübung, wechseln auch die Zusatzübungen
  const main5 = JSON.stringify(mainSlot());
  const changed = () => { saveDraft(); if (JSON.stringify(mainSlot()) !== main5) refresh(); };
  return [
    h('div', { class: 'row between' }, h('label', { class: 'row' }, h('span', { class: 'muted hide-s' }, 'Trainingstag'), date),
      h('button', { type: 'button', class: 'btn row', onclick: startTimer }, icon('timer'), 'Timer')),
    h('div', { class: 'grid2' },
      h('div', { class: 'stack' },
        app.blocks.map((b) => blockEditor(b, {
          onChange: changed,
          onRemove: () => { app.blocks = app.blocks.filter((x) => x !== b); saveDraft(); refresh(); },
          history: () => mine().filter((l) => l.exerciseId === b.exerciseId && l.date <= app.date),
        })),
        h('div', { class: 'savebar' },
          button(app.blocks.length ? 'Zusatzübung hinzufügen' : 'Übung wählen', () => pickExercise((ex) => addBlock(ex), null, app.blocks.length ? mike5Tips() : []), `btn btn-big btn-block ${app.blocks.length ? '' : 'btn-primary'}`),
          app.blocks.length > 0 && save)),
      h('div', { class: 'stack' }, reviewPanel(), catchUpPanel(), planPanel(), extrasPanel(), weekPanel())),
  ];
}
const enrich = (l) => ({ ...l, group: app.catalog.get(l.exerciseId)?.group ?? null, key: `#${l.exerciseId}` });

// ---------- Verlauf ----------
function filteredLogs() {
  const f = app.filter;
  const text = f.text.trim().toLowerCase();
  const user = app.account.isMaster ? f.user : me();
  return app.logs.filter((l) => (user === 'ALL' || l.userId === user)
    && (f.year === 'ALL' || l.date.slice(0, 4) === f.year)
    && (f.month === 'ALL' || l.date.slice(5, 7) === f.month)
    && (f.group === 'ALL' || l.group === f.group)
    && (!text || l.exerciseId === text || l.name.toLowerCase().includes(text) || l.notes.toLowerCase().includes(text)));
}

const TREND = {
  new: ['plus', 'Zum ersten Mal', ''], same: ['same', 'Gehalten', ''],
  up: ['up', null, 'up'], down: ['down', null, 'down'],
};
function entryCard(l) {
  const note = app.notes.get(l.id) ?? {};
  const t = TREND[note.trend];
  const avg = L.avgKg(l);
  return h('article', { class: 'entry' },
    h('div', { class: 'entry-head' }, h('div', {}, h('h3', {}, l.name ? L.exerciseLabel(l) : 'Übung fehlt'),
      h('p', { class: 'small muted' }, [app.account.isMaster && l.userId, l.piston ? `P${l.piston}` : 'Kolben unbekannt', l.height && `Höhe ${l.height} cm`, l.isExtra && 'Zusatzübung'].filter(Boolean).join(', '))),
    h('div', {}, iconButton('edit', 'Bearbeiten', () => editEntry(l)), iconButton('trash', 'Löschen', () => removeEntry(l)))),
    !l.name && h('span', { class: 'tag warn' }, 'Beim Speichern war keine Übung gewählt. Über den Stift zuordnen.'),
    h('div', { class: 'levels num' }, l.levels.map((s) => h('span', {}, level(s), ' ', L.kgFor(l.piston, s) != null && h('small', { class: 'v-kg' }, `${de(L.kgFor(l.piston, s), 2)} kg`)))),
    h('div', { class: 'row' }, t && h('span', { class: `tag ${t[2]}` }, icon(t[0]), t[1] ?? `${note.diff > 0 ? '+' : '−'}${de(Math.abs(note.diff))} kg`),
      note.record && h('span', { class: 'tag record' }, 'Bestwert'), avg != null && h('span', { class: 'tag num' }, 'Schnitt ', val('kg', `${de(avg)} kg`))),
    l.notes && h('p', { class: 'small muted' }, l.notes));
}

function editEntry(l) {
  const block = { ...l, levels: l.levels.length ? [...l.levels] : [5], piston: l.piston };
  const date = h('input', { type: 'date', value: l.date });
  const save = button('Änderungen speichern', () => busy(save, async () => {
    const day = L.parseDate(date.value);
    if (!day) throw new S.UserError('Wähle ein gültiges Datum.');
    if (!block.name) throw new S.UserError('Ordne zuerst eine Übung zu.');
    if (!block.piston) throw new S.UserError('Wähle zuerst den Kolben.');
    const next = { ...block, date: day, notes: block.notes.trim() };
    const state = await S.updateLog(next);
    setLogs(app.logs.map((x) => (x.id === l.id ? (next.exerciseId ? enrich(next) : next) : x)));
    d.close(); refresh(); toast(stateText(state, 'Eintrag geändert.'));
  }), 'btn btn-primary btn-block');
  const d = dialog('Eintrag bearbeiten', h('div', { class: 'stack' }, h('label', { class: 'field' }, h('span', {}, 'Datum'), date),
    blockEditor(block, { onChange() {} }), save), { wide: true });
}

async function removeEntry(l) {
  const before = app.logs;
  setLogs(app.logs.filter((x) => x.id !== l.id)); refresh();
  try {
    await S.deleteLogs([l.id]);
    toast('Eintrag gelöscht.', { action: 'Rückgängig', onAction: async () => {
      try { await S.restoreLog(l); setLogs([l, ...app.logs]); refresh(); } catch (e) { toast(explain(e), { error: true }); }
    } });
  } catch (e) { setLogs(before); refresh(); toast(explain(e), { error: true }); }
}

function copyDay(logs) {
  app.blocks = logs.filter((l) => l.exerciseId && l.levels.length).map((l) => ({
    exerciseId: l.exerciseId, name: l.name, piston: l.piston ?? '26', height: l.height, levels: [...l.levels], isExtra: l.isExtra, notes: '',
  }));
  app.date = L.isoDate(); saveDraft(); show('train');
}

const select = (label, value, options, onchange) => h('label', { class: 'field' }, h('span', {}, label),
  h('select', { onchange: (e) => onchange(e.target.value) }, options.map(([v, t]) => h('option', { value: v, selected: v === value }, t))));

function renderHistory() {
  const f = app.filter;
  const years = [...new Set(app.logs.map((l) => l.date.slice(0, 4)).filter(Boolean))].sort().reverse();
  const people = [...new Set(app.logs.map((l) => l.userId))].sort();
  const list = h('div', { class: 'stack' });
  const set = (k) => (v) => { f[k] = v; app.limit = 20; draw(); };
  function draw() {
    const logs = filteredLogs();
    const days = Map.groupBy ? Map.groupBy(logs, (l) => l.date) : logs.reduce((m, l) => m.set(l.date, [...(m.get(l.date) ?? []), l]), new Map());
    const active = [f.year, f.month, f.group].some((v) => v !== 'ALL') || f.text.trim() || (app.account.isMaster && f.user !== 'ALL');
    if (!logs.length) {
      list.replaceChildren(h('div', { class: 'panel empty' }, active ? 'Kein Eintrag passt zu diesem Filter.' : 'Noch kein Training eingetragen.',
        active ? button('Filter zurücksetzen', () => { Object.assign(f, { user: 'ALL', year: 'ALL', month: 'ALL', group: 'ALL', text: '' }); refresh(); })
          : button('Training eintragen', () => show('train'), 'btn btn-primary')));
      return;
    }
    const shown = [...days].slice(0, app.limit);
    list.replaceChildren(
      h('div', { class: 'row between' }, h('span', { class: 'muted num' }, `${plural(logs.length, 'Übung', 'Übungen')} an ${plural(days.size, 'Tag', 'Tagen')}`),
        h('div', { class: 'row' }, button('Als CSV sichern', () => exportCsv(logs), 'btn-link'),
          active && button('Alle angezeigten löschen', () => removeMany(logs, days.size), 'btn-link'))),
      h('div', { class: 'grid2' }, shown.map(([date, items], i) => h('details', { class: 'panel day', open: i < 2 },
        h('summary', {}, h('b', {}, fmtDate(date)), h('span', { class: 'small muted' }, plural(items.length, 'Übung', 'Übungen'))),
        items.slice().reverse().map(entryCard),
        h('button', { type: 'button', class: 'btn-link row', onclick: () => copyDay(items) }, icon('repeat'), 'Heute wiederholen')))),
      days.size > shown.length ? button('Mehr anzeigen', () => { app.limit += 20; draw(); }, 'btn btn-block') : '');
  }
  draw();
  return [h('section', { class: 'panel stack' },
    h('input', { type: 'search', value: f.text, placeholder: 'Übung, Nummer oder Notiz suchen', 'aria-label': 'Verlauf durchsuchen', oninput: (e) => set('text')(e.target.value) }),
    h('div', { class: 'fields' },
      app.account.isMaster && select('Nutzer', f.user, [['ALL', 'Alle'], ...people.map((p) => [p, p])], set('user')),
      select('Jahr', f.year, [['ALL', 'Alle'], ...years.map((y) => [y, y])], set('year')),
      select('Monat', f.month, [['ALL', 'Alle'], ...MONTHS.map((m, i) => [String(i + 1).padStart(2, '0'), m])], set('month')),
      select('Bereich', f.group, [['ALL', 'Alle'], ...Object.entries(GROUPS).map(([id, g]) => [id, g.name])], set('group')))), list];
}

async function removeMany(logs, days) {
  const who = [...new Set(logs.map((l) => l.userId))].join(', ');
  if (!await confirmDialog('Einträge löschen', `${plural(logs.length, 'Übung', 'Übungen')} an ${plural(days, 'Tag', 'Tagen')} von ${who} werden endgültig gelöscht. Sichere sie vorher als CSV, wenn du sie noch brauchst.`, `${plural(logs.length, 'Eintrag', 'Einträge')} löschen`)) return;
  try {
    const state = await S.deleteLogs(logs.map((l) => l.id));
    const gone = new Set(logs.map((l) => l.id));
    setLogs(app.logs.filter((l) => !gone.has(l.id))); refresh();
    toast(stateText(state, `${plural(logs.length, 'Eintrag', 'Einträge')} gelöscht.`));
  } catch (e) { toast(explain(e), { error: true }); }
}

function exportCsv(logs) {
  const a = h('a', { href: URL.createObjectURL(new Blob([L.toCsv(logs)], { type: 'text/csv;charset=utf-8' })), download: `Eisenhornator_${L.isoDate()}.csv` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

async function importCsv(input) {
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  const bytes = await file.arrayBuffer();
  let text;
  // Excel speichert CSV unter Windows oft nicht als UTF-8
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { text = new TextDecoder('windows-1252').decode(bytes); }
  const r = L.readImport(text, { catalog: app.catalog, user: me(), isMaster: app.account.isMaster, existing: app.logs });
  const go = button(`${plural(r.logs.length, 'Eintrag', 'Einträge')} importieren`, () => busy(go, async () => {
    const { logs, state } = await S.addLogs(r.logs);
    setLogs([...logs.map(enrich), ...app.logs]);
    d.close(); refresh(); toast(stateText(state, `${plural(logs.length, 'Eintrag', 'Einträge')} importiert.`));
  }), 'btn btn-primary btn-block');
  const dates = r.logs.map((l) => l.date).sort();
  const d = dialog('CSV importieren', h('div', { class: 'stack' },
    h('p', {}, r.logs.length ? `${plural(r.logs.length, 'neuer Eintrag', 'neue Einträge')} vom ${fmtDate(dates[0])} bis ${fmtDate(dates.at(-1))}.` : 'In dieser Datei sind keine neuen Einträge.'),
    r.duplicates > 0 && h('p', { class: 'muted' }, `${plural(r.duplicates, 'Eintrag ist', 'Einträge sind')} schon vorhanden und ${r.duplicates === 1 ? 'wird' : 'werden'} übersprungen.`),
    r.errors.length > 0 && h('details', { class: 'more' }, h('summary', {}, `${plural(r.errors.length, 'Zeile passt', 'Zeilen passen')} nicht`),
      h('ul', {}, r.errors.slice(0, 50).map((e) => h('li', { class: 'small' }, `Zeile ${e.line}: ${e.problem}`)))),
    r.logs.length > 0 && go));
}

// ---------- Kraftverlauf einer Übung ----------
// Punkte sind Trainings, die Linie verbindet die Monatsmittel. Die Zeitachse ist maßstäblich.
function trendPlot(series, { refText, piston }) {
  const W = innerWidth < 600 ? 340 : 640, H = 220, X = 40, B = 24, T = 12;
  const months = L.strengthBy(series, 7);
  const first = series[0].date, days = Math.max(1, L.daysBetween(first, series.at(-1).date));
  const values = series.map((p) => p.kg);
  const top = Math.max(...values), low = Math.min(...values), span = Math.max(top - low, top * 0.1);
  const lo = Math.max(0, low - span * 0.15), hi = top + span * 0.15;
  const x = (date) => (series.length === 1 ? (W + X) / 2 : X + 10 + (L.daysBetween(first, date) / days) * (W - X - 20));
  const y = (v) => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  const raw = (hi - lo) / 4;
  const gap = [1, 2, 5, 10, 20, 25, 50].find((s) => s >= raw) ?? 50;
  const ticks = [];
  for (let v = Math.ceil(lo / gap) * gap; v <= hi; v += gap) ticks.push(v);
  // Beschriftet werden Jahreswechsel, bei kurzen Verläufen Anfang und Ende
  const years = [];
  for (let yr = Number(first.slice(0, 4)) + 1; yr <= Number(series.at(-1).date.slice(0, 4)); yr++) years.push(`${yr}-01-01`);
  const text = (px, py, t, anchor) => h('text', { x: px, y: py, 'text-anchor': anchor }, t);
  const tip = h('div', { class: 'tip tip-wrap', hidden: true });
  const mark = h('circle', { class: 'dot', r: 5.5, visibility: 'hidden' });
  const hide = () => { tip.hidden = true; mark.setAttribute('visibility', 'hidden'); };
  const showTip = (e) => {
    const box = svg.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    const p = series.reduce((a, b) => (Math.abs(x(b.date) - px) <= Math.abs(x(a.date) - px) ? b : a));
    const n = setsOf(p.log);
    // Mehr als P12 hergibt, geht nur mit P26
    const on = p.kg > L.kgFor(piston, L.MAX_LEVEL) ? '26' : piston;
    mark.setAttribute('visibility', 'visible'); mark.setAttribute('cx', x(p.date)); mark.setAttribute('cy', y(p.kg));
    tip.hidden = false;
    tip.replaceChildren(h('b', {}, fmtDate(p.date)),
      h('span', {}, `${n} × ${p.work} s: ${listLevels(p.log.levels, p.log.piston)}, im Schnitt ${de(p.raw)} kg`),
      h('span', {}, `Umgerechnet auf ${refText}: `, val('kg', `${de(p.kg)} kg`), `, etwa ${level(L.levelFor(on, p.kg, step()))} mit P${on}`));
    // Der Hinweis bleibt im Diagramm und steht dort, wo Platz ist
    tip.style.left = `${Math.min(68, Math.max(32, (x(p.date) / W) * 100))}%`;
    tip.style.top = `${(y(p.kg) / H) * 100}%`;
    tip.classList.toggle('below', y(p.kg) < H / 2);
  };
  const svg = h('svg', { class: 'plot', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Kraftverlauf, ${plural(series.length, 'Training', 'Trainings')} von ${fmtDate(first)} bis ${fmtDate(series.at(-1).date)}, umgerechnet von ${de(series[0].kg)} auf ${de(series.at(-1).kg)} kg` },
    ticks.map((v) => [h('line', { class: 'gridline', x1: X, x2: W, y1: y(v), y2: y(v) }), text(X - 8, y(v) + 4, de(v), 'end')]),
    years.map((d) => [h('line', { class: 'gridline', x1: x(d), x2: x(d), y1: T, y2: H - B }), x(d) < W - 20 && text(x(d), H - 4, d.slice(0, 4), 'middle')]),
    !years.length && [text(x(first), H - 4, shortDate(first), series.length > 1 ? 'start' : 'middle'), days > 20 && text(W - 10, H - 4, shortDate(series.at(-1).date), 'end')],
    series.map((p) => h('circle', { class: 'dot faint', cx: x(p.date), cy: y(p.kg), r: 4 })),
    h('polyline', { class: 'series', points: months.map((m) => `${x(m.date)},${y(m.kg)}`).join(' ') }),
    mark,
    h('rect', { class: 'hit', x: X, y: 0, width: W - X, height: H, onpointermove: showTip, onpointerdown: showTip, onpointerleave: hide }));
  return h('div', { class: 'chart chart-kg' }, svg, tip);
}

// Umgerechnet wird auf das laufende Intervall, bei Zusatzübungen auf deren eigenes.
function strengthRef(isExtra, exerciseId) {
  if (isExtra) return { work: extraOf({ exerciseId })?.work ?? EXTRA.work };
  const { sets, times } = currentInterval();
  return times ? { sets, work: times.work } : { sets: 4, work: TIMES[4].work };
}
// logs: eine Übung, neueste zuerst
function strengthOf(logs) {
  const ref = strengthRef(logs[0].isExtra, logs[0].exerciseId);
  return { ref, refText: ref.sets ? `${ref.sets} × ${ref.work} s` : `Sätze mit ${ref.work} s`, series: L.strengthSeries(logs, workOf, ref.work) };
}
function strengthView(logs) {
  const { refText, series } = strengthOf(logs);
  if (!series.length) return h('p', { class: 'small muted' }, 'Für einen Kraftverlauf fehlen Kolben oder Zeiten.');
  const years = L.strengthBy(series, 4);
  const missing = logs.length - series.length;
  return h('div', { class: 'stack' },
    h('p', { class: 'small muted' }, `Last in kg, umgerechnet auf ${refText}. Punkte sind Trainings, die Linie ist der Schnitt je Monat.`),
    trendPlot(series, { refText, piston: series.at(-1).log.piston }),
    years.length > 1 && h('dl', { class: 'stats years num' }, years.map((y, i) => {
      const diff = i ? Math.round((y.kg / years[i - 1].kg - 1) * 100) : 0;
      return h('div', {}, h('dt', {}, y.key), h('dd', { class: 'v-kg' }, `${de(y.kg)} kg`),
        i > 0 && h('span', { class: `small ${diff > 0 ? 'up' : diff < 0 ? 'down' : 'muted'}` }, `${diff > 0 ? '+' : diff < 0 ? '−' : '±'}${Math.abs(diff)} %`));
    })),
    h('p', { class: 'small muted' }, 'Kurze Sätze erlauben mehr Last als lange. Das gleicht die Umrechnung aus. Sie ist ein Näherungswert aus echten Trainings, keine Angabe von Eisenhorn.',
      missing > 0 && ` ${plural(missing, 'Training fehlt', 'Trainings fehlen')}, weil Kolben oder Zeiten nicht bekannt sind.`));
}
// Aufklappbar bei jeder Übung im Training
function strengthPanel(exerciseId, logs) {
  if (!logs.some((l) => L.avgKg(l) != null)) return null;
  const body = h('div');
  const draw = () => { if (!body.firstChild) body.append(strengthView(logs)); };
  const open = app.trendOpen.has(exerciseId);
  if (open) draw();
  return h('details', { class: 'more', open, ontoggle: (e) => {
    if (e.target.open) { app.trendOpen.add(exerciseId); draw(); } else app.trendOpen.delete(exerciseId);
  } }, h('summary', {}, 'Kraftverlauf'), body);
}

// ---------- Fortschritt ----------
function plot({ points, bars, goal, unit, label, kind }) {
  const W = innerWidth < 600 ? 340 : 640, H = 220, X = 40, B = 24, T = 12;
  const data = points ?? bars;
  const values = data.map((d) => d.y);
  let lo = 0, hi = Math.max(goal ?? 0, ...values, 1);
  if (points) { const span = Math.max(hi - Math.min(...values), hi * 0.1); lo = Math.max(0, Math.min(...values) - span * 0.25); hi += span * 0.15; } else hi = 7;
  const raw = (hi - lo) / 4;
  const step = bars ? 1 : [1, 2, 5, 10, 20, 25, 50].find((s) => s >= raw) ?? 50;
  const y = (v) => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  const slot = (W - X) / data.length;
  const x = (i) => (points ? (data.length === 1 ? (W + X) / 2 : X + 10 + (i * (W - X - 20)) / (data.length - 1)) : X + slot * (i + 0.5));
  const ticks = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ticks.push(v);
  const tip = h('div', { class: 'tip', hidden: true });
  const showTip = (i) => { tip.hidden = false; tip.textContent = data[i].tip; tip.style.left = `${Math.min(82, Math.max(18, (x(i) / W) * 100))}%`; tip.style.top = `${(y(data[i].y) / H) * 100}%`; };
  const hide = () => { tip.hidden = true; };
  const labelIdx = data.length <= 6 ? data.map((_, i) => i) : [0, 1, 2, 3].map((n) => Math.round((n * (data.length - 1)) / 3));
  const text = (px, py, t, anchor) => h('text', { x: px, y: py, 'text-anchor': anchor }, t);
  const hitW = points ? Math.max(8, (W - X) / data.length) : slot;
  const svg = h('svg', { class: 'plot', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': label },
    ticks.map((v) => [h('line', { class: 'gridline', x1: X, x2: W, y1: y(v), y2: y(v) }), text(X - 8, y(v) + 4, de(v), 'end')]),
    goal && h('line', { class: 'goal', x1: X, x2: W, y1: y(goal), y2: y(goal) }),
    points && h('polyline', { class: 'series', points: data.map((d, i) => `${x(i)},${y(d.y)}`).join(' ') }),
    points && data.map((d, i) => (data.length <= 40 || i === data.length - 1) && h('circle', { class: 'dot', cx: x(i), cy: y(d.y), r: 4.5 })),
    bars && data.map((d, i) => {
      if (!d.y) return null;
      const w = Math.min(24, slot - 6), l = x(i) - w / 2, top = y(d.y), base = y(0);
      return h('path', { class: `bar${goal && d.y >= goal ? ' reached' : ''}`, d: `M${l} ${base}V${top + 4}q0-4 4-4h${w - 8}q4 0 4 4V${base}z` });
    }),
    labelIdx.map((i) => text(x(i), H - 4, data[i].x, points && i === data.length - 1 && data.length > 1 ? 'end' : 'middle')),
    data.map((_, i) => h('rect', { class: 'hit', x: x(i) - hitW / 2, y: 0, width: hitW, height: H, onpointerenter: () => showTip(i), onpointerdown: () => showTip(i), onpointerleave: hide })));
  return h('div', { class: `chart ${kind === 'kg' ? 'chart-kg' : ''}` }, h('p', { class: 'small muted' }, unit), svg, tip);
}

function renderProgress() {
  const logs = mine();
  if (!logs.length) return h('div', { class: 'panel empty' }, 'Hier siehst du deinen Fortschritt, sobald du ein Training eingetragen hast.', button('Training eintragen', () => show('train'), 'btn btn-primary'));
  const today = L.isoDate();
  const { goal } = app.settings;
  const streak = L.weekStreak(logs, today, goal);
  const recent = logs.filter((l) => l.date > L.addDays(today, -28) && l.date <= today);
  const weeks = L.weeklyDays(logs, today, 12);

  const groups = new Map();
  for (const l of logs) if (l.key && L.avgKg(l) != null) groups.set(l.key, [...(groups.get(l.key) ?? []), l]);
  const options = [...groups].map(([k, v]) => ({ k, name: L.exerciseLabel(v[0]), n: v.length })).sort((a, b) => b.n - a.n);
  if (!groups.has(app.progressKey)) app.progressKey = options[0]?.k ?? null;

  const box = h('div', { class: 'stack' });
  function draw() {
    const items = [...(groups.get(app.progressKey) ?? [])].reverse();
    if (!items.length) return;
    const best = items.reduce((a, b) => (L.maxKg(b) > L.maxKg(a) ? b : a));
    const { series, refText } = strengthOf([...items].reverse());
    const even = new Map(series.map((p) => [p.log, p.kg]));
    const diff = series.length ? series.at(-1).kg - series[0].kg : 0;
    const byPower = app.progressMode === 'power';
    const value = byPower ? power : L.avgKg;
    const shown = items.filter((l) => value(l) != null);
    const unit = byPower ? 'Punkte' : 'kg';
    box.replaceChildren(
      h('dl', { class: 'stats num' },
        h('div', {}, h('dt', {}, 'Schwerster Satz'), h('dd', { class: 'v-kg' }, `${de(L.maxKg(best), 2)} `, h('small', {}, `kg am ${fmtDate(best.date, { day: '2-digit', month: '2-digit', year: '2-digit' })}`))),
        h('div', {}, h('dt', {}, 'Seit dem ersten Mal'), h('dd', { class: diff > 0 ? 'up' : diff < 0 ? 'down' : null }, `${diff > 0 ? '+' : diff < 0 ? '−' : ''}${de(Math.abs(diff))} `, h('small', {}, 'kg umgerechnet'))),
        h('div', {}, h('dt', {}, 'Trainiert'), h('dd', {}, `${items.length} `, h('small', {}, 'Mal')))),
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Diagramm zeigt' }, [['strength', 'Kraft'], ['kg', 'Last'], ['power', 'Power']].map(([v, t]) => button(t, () => { app.progressMode = v; draw(); }, '', { 'aria-pressed': String(app.progressMode === v) }))),
      app.progressMode === 'strength' ? strengthView([...items].reverse()) : '',
      app.progressMode === 'strength' || shown.length === items.length ? '' : h('p', { class: 'small muted' }, `${plural(items.length - shown.length, 'Training fehlt', 'Trainings fehlen')} im Power-Index, weil die Zeiten nicht bekannt sind. Für Grundübungen trägst du sie unter „Mehr“ ein.`),
      app.progressMode === 'strength' || !shown.length ? '' : plot({ kind: byPower ? 'power' : 'kg', unit: byPower ? 'Power-Index je Training' : 'Durchschnittslast je Training in kg', label: `Verlauf ${byPower ? 'des Power-Index' : 'der Durchschnittslast'}, ${shown.length} Trainings`,
        points: shown.map((l) => ({ x: L.daysBetween(items[0].date, items.at(-1).date) > 300 ? fmtDate(l.date, { month: '2-digit', year: 'numeric' }) : shortDate(l.date), y: value(l), tip: `${fmtDate(l.date)}: ${de(value(l))} ${unit}` })) }),
      h('details', { class: 'more' }, h('summary', {}, 'Als Tabelle'), h('div', { class: 'table-wrap' }, h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'Datum'), h('th', {}, 'Sätze'), h('th', { class: 'num' }, 'Schnitt'), h('th', { class: 'num' }, 'Umgerechnet'), h('th', { class: 'num' }, 'Power'))),
        h('tbody', { class: 'num' }, [...items].reverse().map((l) => h('tr', {}, h('td', {}, fmtDate(l.date)), h('td', {}, `P${l.piston} ${l.levels.map(level).join(' / ')}`), h('td', { class: 'num v-kg' }, `${de(L.avgKg(l))} kg`), h('td', { class: 'num v-kg' }, even.has(l) ? `${de(even.get(l))} kg` : '–'), h('td', { class: 'num v-power' }, power(l) == null ? '–' : de(power(l))))))))));
  }
  draw();
  const counts = Object.entries(GROUPS).map(([id, g]) => ({ name: g.name, n: recent.filter((l) => l.group === id).length }));
  const top = Math.max(1, ...counts.map((c) => c.n));
  return [
    h('section', { class: 'panel' }, h('dl', { class: 'stats num' },
      h('div', {}, h('dt', {}, 'Serie'), h('dd', { class: 'gold' }, `${streak} `, h('small', {}, streak === 1 ? 'Woche mit Ziel' : 'Wochen mit Ziel'))),
      h('div', {}, h('dt', {}, 'Letzte 4 Wochen'), h('dd', {}, `${L.trainingDays(recent).size} `, h('small', {}, 'Trainingstage'))),
      h('div', {}, h('dt', {}, 'Insgesamt'), h('dd', {}, `${L.trainingDays(logs).size} `, h('small', {}, 'Trainingstage'))))),
    options.length > 0 && h('section', { class: 'panel stack' }, h('h2', {}, 'Fortschritt je Übung'),
      select('Übung', app.progressKey, options.map((o) => [o.k, `${o.name} (${o.n})`]), (v) => { app.progressKey = v; draw(); }), box),
    h('div', { class: 'grid2' },
      h('section', { class: 'panel' }, h('h2', {}, 'Trainingstage pro Woche'),
        plot({ goal, unit: `Letzte 12 Wochen. Gestrichelt: dein Ziel von ${goal}. Grün: Ziel erreicht.`, label: `Trainingstage der letzten 12 Wochen: ${weeks.map((w) => w.days).join(', ')}`,
          bars: weeks.map((w) => ({ x: shortDate(w.start), y: w.days, tip: `Woche ab ${shortDate(w.start)}: ${plural(w.days, 'Tag', 'Tage')}` })) })),
      h('section', { class: 'panel' }, h('h2', {}, 'Verteilung der letzten 4 Wochen'),
        h('div', { class: 'meters' }, counts.map((c) => h('div', { class: 'meter' }, h('span', {}, c.name), h('div', {}, h('i', { style: `display:block;width:${(c.n / top) * 100}%` })), h('span', { class: 'num' }, c.n)))),
        h('p', { class: 'small muted', style: 'margin-top:.75rem' }, 'Anzahl der Übungen je Bereich'))),
  ];
}

// ---------- Team ----------
function renderTeam() {
  const today = L.isoDate();
  const from = app.teamRange === 'ALL' ? '' : L.addDays(today, -Number(app.teamRange));
  const monday = L.weekStart(today);
  const inviteBtn = button('Einladen', () => busy(inviteBtn, async () => { await ensureTeam(); openInvite(); }), 'btn btn-primary btn-big btn-block');
  const rows = [me(), ...app.team].map((name) => {
    const logs = app.logs.filter((l) => l.userId === name);
    const range = logs.filter((l) => l.date > from && l.levels.length);
    const top = range.map(L.maxKg).filter((k) => k != null);
    const base = range.filter((l) => !l.isExtra && L.avgKg(l) != null);
    const known = base.map(power).filter((n) => n != null);
    const day = logs.filter((l) => l.date === app.date).map(L.avgKg).filter((k) => k != null);
    return {
      name, week: L.trainingDays(logs.filter((l) => l.date >= monday)).size, days: L.trainingDays(range).size,
      base: base.length, known: known.length, power: known.length ? known.reduce((a, b) => a + b, 0) / known.length : null,
      intensity: range.length ? (range.reduce((s, l) => s + L.avgLevel(l), 0) / range.length / L.MAX_LEVEL) * 100 : null,
      best: top.length ? Math.max(...top) : null, day: day.length ? day.reduce((a, b) => a + b, 0) / day.length : null,
    };
  }).sort((a, b) => (b.power ?? -1) - (a.power ?? -1));
  const open = rows.reduce((s, r) => s + r.base - r.known, 0);
  const fmt = (v, unit, digits = 0) => (v == null ? '–' : `${de(v, digits)} ${unit}`);
  return [
    h('section', { class: 'panel stack' }, h('div', { class: 'row between' }, h('h2', {}, 'Team Power Index'),
      h('div', { class: 'chips' }, [['30', '30 Tage'], ['ALL', 'Gesamt']].map(([v, t]) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(app.teamRange === v), onclick: () => { app.teamRange = v; refresh(); } }, t)))),
    h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Name'), h('th', { class: 'num' }, 'Power'), h('th', { class: 'num' }, 'Intensität'), h('th', { class: 'num' }, 'Woche'), h('th', { class: 'num' }, app.date === today ? 'Heute Ø' : `${shortDate(app.date)} Ø`), h('th', { class: 'num' }, 'Bester Satz'), h('th', {}, ''))),
      h('tbody', { class: 'num' }, rows.map((r) => h('tr', {}, h('td', {}, h('b', {}, r.name), r.name === me() && h('span', { class: 'muted' }, ' (du)')), h('td', { class: 'num v-power' }, h('b', {}, r.power == null ? '–' : de(r.power))), h('td', { class: 'num v-int' }, fmt(r.intensity, '%')),
        h('td', { class: 'num' }, plural(r.week, 'Tag', 'Tage')), h('td', { class: 'num v-kg' }, fmt(r.day, 'kg', 1)), h('td', { class: 'num v-kg' }, fmt(r.best, 'kg', 1)),
        h('td', { class: 'num' }, r.name !== me() && iconButton('close', `${r.name} aus dem Team nehmen`, () => removeMember(r.name)))))))),
    open > 0 && h('div', { class: 'hint row between' }, h('span', {}, `${plural(open, 'Grundübung zählt', 'Grundübungen zählen')} noch nicht mit, weil die Zeiten zur Satzzahl fehlen.`), button('Zeiten eintragen', () => show('more'), 'btn')),
    h('p', { class: 'small muted' }, 'Power ist der Schnitt aller Grundübungen: Last in kg, gewichtet mit Satzzahl, Arbeits- und Pausenzeit. Bei 4 Sätzen mit 50 s Arbeit und 80 s Pause entspricht er genau den kg. Intensität ist die durchschnittliche Stufe im Verhältnis zu Stufe 12, ohne Kolben und Zeiten.')),
    h('section', { class: 'panel stack' }, h('h2', {}, 'Trainingspartner einladen'),
      h('p', { class: 'muted' }, 'Verschick einen Link. Wer ihn öffnet und sich anmeldet, kommt mit einem Tippen ins Team. Den Nutzernamen brauchst du nicht zu kennen.'),
      inviteBtn,
      h('div', { class: 'row' }, button('Code eingeben', askCode), app.teamCode && button('Team verlassen', leave, 'btn-link')),
      h('details', { class: 'more' }, h('summary', {}, 'Mit Nutzernamen hinzufügen'), addForm()),
      h('p', { class: 'small muted' }, 'Alle im Team sehen die Werte in dieser Tabelle.'))];
}

const inviteUrl = () => `${location.origin}/?team=${app.teamCode}`;
async function ensureTeam() {
  if (app.teamCode) return;
  app.teamCode = await S.createTeam(me(), app.team);
  setTeam([me(), ...app.team]);
  refresh();
}
function setTeam(members) {
  app.team = [...new Set(members.map((m) => m.toLowerCase()))].filter((m) => m !== me());
  S.local.set('myIronTeam', app.team);
}
async function applyTeam(members) {
  setTeam(members);
  await loadAll();
  if (app.view === 'team') refresh();
}
// Holt Änderungen, die andere am Team gemacht haben
async function syncTeam() {
  if (!app.teamCode) return;
  const members = await S.loadTeam(app.teamCode);
  if (members?.includes(me())) {
    if (members.filter((m) => m !== me()).sort().join() !== [...app.team].sort().join()) await applyTeam(members);
  } else { app.teamCode = null; await applyTeam([]); }
}

function openInvite() {
  const url = inviteUrl();
  const text = 'Komm in mein Eisenhorn-Team:';
  const link = h('input', { readonly: true, value: url, 'aria-label': 'Einladungslink', onfocus: (e) => e.target.select() });
  const copy = button('Link kopieren', async () => {
    try { await navigator.clipboard.writeText(url); toast('Link kopiert.'); } catch { link.focus(); toast('Kopier den markierten Link von Hand.'); }
  }, navigator.share ? 'btn btn-block' : 'btn btn-primary btn-block');
  dialog('Trainingspartner einladen', h('div', { class: 'stack' },
    navigator.share && button('Link teilen', () => navigator.share({ title: 'Eisenhornator', text, url }).catch((e) => { if (e.name !== 'AbortError') toast('Teilen geht hier nicht. Kopier den Link.', { error: true }); }), 'btn btn-primary btn-big btn-block'),
    link, copy,
    h('p', { class: 'center' }, 'Oder den Code ansagen:', h('strong', { class: 'team-code num' }, L.showTeamCode(app.teamCode))),
    h('p', { class: 'small muted' }, 'Link und Code bleiben gültig. Gib sie nur Leuten, die ins Team sollen.')));
}

function askCode() {
  const input = h('input', { required: true, autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false', placeholder: 'ABCD-2345' });
  const go = h('button', { type: 'submit', class: 'btn btn-primary btn-block' }, 'Weiter');
  const d = dialog('Team beitreten', h('form', { class: 'stack', onsubmit: (e) => {
    e.preventDefault();
    busy(go, async () => {
      const code = L.parseTeamCode(input.value);
      if (!code) throw new S.UserError('Der Code hat 8 Zeichen, zum Beispiel ABCD-2345.');
      if (await join(code)) d.close();
    });
  } }, h('label', { class: 'field' }, h('span', {}, 'Code oder Link aus der Einladung'), input), go));
  input.focus();
}

async function join(code) {
  if (code === app.teamCode) { toast('Du bist schon in diesem Team.'); return true; }
  const members = await S.loadTeam(code);
  if (!members) throw new S.UserError('Dieses Team gibt es nicht. Prüfe den Code.');
  const others = members.filter((m) => m !== me());
  const ok = await confirmDialog('Team beitreten', `${others.length ? `Im Team: ${others.join(', ')}. ` : ''}Die Mitglieder sehen dann deine Trainingswerte und du ihre.${app.teamCode ? ' Dein bisheriges Team verlässt du damit.' : ''}`, 'Beitreten', 'btn btn-primary');
  if (!ok) return false;
  const next = await S.joinTeam(code, me(), app.teamCode);
  app.teamCode = code;
  await applyTeam(next);
  show('team');
  toast('Du bist jetzt im Team.');
  return true;
}

async function leave() {
  if (!await confirmDialog('Team verlassen', 'Du siehst die Werte der anderen dann nicht mehr. Mit dem Link oder Code kannst du wieder beitreten.', 'Team verlassen')) return;
  try {
    await S.leaveTeam(app.teamCode, me());
    app.teamCode = null;
    await applyTeam([]);
    toast('Du hast das Team verlassen.');
  } catch (e) { toast(e instanceof S.UserError ? e.message : explain(e), { error: true }); }
}

async function removeMember(name) {
  if (!await confirmDialog('Aus dem Team nehmen', `${name} verschwindet für alle aus dem Team. Die Trainings bleiben erhalten.`, `${name} entfernen`)) return;
  try {
    await applyTeam(app.teamCode ? await S.changeTeam(app.teamCode, (m) => m.filter((x) => x !== name)) : app.team.filter((m) => m !== name));
  } catch (e) { toast(e instanceof S.UserError ? e.message : explain(e), { error: true }); }
}

function addForm() {
  const input = h('input', { 'aria-label': 'Nutzername', placeholder: 'Nutzername', autocapitalize: 'none', autocomplete: 'off', style: 'flex:1;width:auto', required: true });
  const add = h('button', { type: 'submit', class: 'btn' }, 'Hinzufügen');
  return h('form', { class: 'row', onsubmit: (e) => {
    e.preventDefault();
    busy(add, async () => {
      const name = input.value.trim().toLowerCase();
      if (!name) return;
      if (name === me() || app.team.includes(name)) throw new S.UserError(`${name} ist schon im Team.`);
      if (!await S.userExists(name)) throw new S.UserError(`Es gibt kein Konto mit dem Namen ${name}. Schick stattdessen eine Einladung.`);
      await ensureTeam();
      await applyTeam(await S.changeTeam(app.teamCode, (m) => [...new Set([...m, name])]));
    });
  } }, input, add);
}

// Einladung aus dem Link merken, bis die Person angemeldet ist
const INVITE = 'eh_invite';
{
  const params = new URLSearchParams(location.search);
  if (params.has('team')) {
    const code = L.parseTeamCode(params.get('team'));
    if (code) S.local.set(INVITE, code); else toast('Dieser Einladungslink ist unvollständig.', { error: true });
    params.delete('team');
    history.replaceState(null, '', location.pathname + (params.size ? `?${params}` : ''));
  }
}
async function openPendingInvite() {
  const code = S.local.get(INVITE, null);
  if (!code) return;
  try { await join(code); S.local.remove(INVITE); } catch (e) {
    if (e instanceof S.UserError) S.local.remove(INVITE);
    toast(e instanceof S.UserError ? e.message : explain(e), { error: true });
  }
}

// ---------- Mehr ----------
function renderMore() {
  const s = app.settings;
  const number = (label, value, min, max, set) => h('label', { class: 'field' }, h('span', {}, label), h('input', { type: 'number', inputmode: 'numeric', min, max, value, onchange: (e) => {
    const n = Math.min(max, Math.max(min, Math.round(Number(e.target.value)) || min));
    e.target.value = n; set(n); saveSettings();
  } }));
  const seg = (label, value, options, set) => h('div', { class: 'field' }, h('span', {}, label), h('div', { class: 'seg', role: 'group', 'aria-label': label },
    options.map(([v, t]) => button(t, () => { set(v); saveSettings(); refresh(); }, '', { 'aria-pressed': String(v === value) }))));
  const file = h('input', { type: 'file', accept: '.csv,text/csv', hidden: true, onchange: (e) => importCsv(e.target) });
  return h('div', { class: 'grid2' },
    mike5Panel(),
    h('section', { class: 'panel stack' }, h('h2', {}, 'Dein Eisenhorn und dein Ziel'),
      seg('Stufen an deinem Gerät', s.half, [[false, 'Nur ganze'], [true, 'Auch halbe']], (v) => { s.half = v; }),
      h('p', { class: 'small muted' }, 'Neuere Geräte rasten auch zwischen den Stufen ein, zum Beispiel bei S7,5.'),
      number('Trainingstage pro Woche', s.goal, 1, 7, (n) => { s.goal = n; }),
      h('p', { class: 'small muted' }, 'Die Einstellungen gelten für dein Konto auf diesem Gerät.')),
    planEditor(),
    h('section', { class: 'panel stack' }, h('h2', {}, 'Intervall'),
      intervalList(),
      h('h3', {}, 'Zeiten im Jahresplan'),
      h('div', { class: 'big5' }, Object.keys(TIMES).map(Number).map((n) => {
        const t = profileFor(n, s.times[n]);
        return h('button', { type: 'button', onclick: () => askTimes(n, refresh) }, h('b', { style: 'white-space:nowrap' }, `${n} Sätze`),
          h('span', { class: `small num ${t ? 'muted' : 'next'}` }, t ? bothRestsColored(t) : 'Zeiten eintragen'));
      })),
      h('h3', {}, 'Zusatzübungen'),
      extraList(),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s.loud !== false, onchange: (e) => { s.loud = e.target.checked; saveSettings(); } }), 'Ton auch im Stummmodus'),
      h('p', { class: 'small muted' }, 'Auf dem iPhone unterbricht das laufende Musik. Ohne Haken läuft die Musik weiter, im Stummmodus bleibt der Timer dann aber lautlos.'),
      h('div', { class: 'row' }, button('Timer starten', startTimer), button('Ton testen', () => testSound(s.loud !== false)))),
    h('section', { class: 'panel stack' }, h('h2', {}, 'Daten'),
      h('p', { class: 'muted small' }, 'Der Import zeigt dir erst, was er gefunden hat. Schon vorhandene Einträge überspringt er.'),
      h('div', { class: 'row' }, button('CSV importieren', () => file.click()), button('Meine Daten als CSV sichern', () => exportCsv(mine())), file),
      h('details', { class: 'more' }, h('summary', {}, 'So muss die CSV aussehen'),
        h('p', { class: 'small' }, 'Datum;Nutzer;Übung;Kolben;Höhe;Sätze;Extra;Notiz'),
        h('p', { class: 'small muted' }, '01.01.2026;max;29;26;0;S9.5,S9,S9;Nein;gut gelaufen'),
        h('p', { class: 'small muted' }, 'Für die Übung reicht die Nummer.'))),
    h('section', { class: 'panel help' }, h('h2', {}, 'So liest du die Werte'), h('dl', {},
      h('div', {}, h('dt', {}, 'Farben'), h('dd', {}, val('level', 'Stufe'), ', ', val('kg', 'Last in kg'), ', ', val('work', 'Arbeit'), ', ', val('rest', 'Pause'), ', ', val('int', 'Intensität'), '. Mehr als zuletzt ist ', h('span', { class: 'up' }, 'grün'), ', weniger ', h('span', { class: 'down' }, 'rot'), '.')),
      h('div', {}, h('dt', {}, 'Schnitt'), h('dd', {}, 'Durchschnittliche Last aller Sätze einer Übung, berechnet aus Kolben und Stufe.')),
      h('div', {}, h('dt', {}, '+ oder − kg'), h('dd', {}, 'Vergleich mit deinem vorherigen Training derselben Übung. Unter 0,2 kg Unterschied steht „Gehalten“.')),
      h('div', {}, h('dt', {}, 'Power-Index'), h('dd', {}, 'Macht Trainings mit verschiedener Satzzahl vergleichbar. Mehr Arbeit und weniger Pause erhöhen den Wert bei gleicher Last. Er ist ein Rechenwert, keine Messung.')),
      h('div', {}, h('dt', {}, 'Bestwert'), h('dd', {}, 'Dein schwerster Satz in dieser Übung bis zu diesem Tag.')),
      h('div', {}, h('dt', {}, 'Die Big 5'), h('dd', {}, 'Eine Grundübung pro Tag, dazu bei Bedarf Zusatzübungen. Satzzahl und Übungen wechseln alle fünf Kalenderwochen. Die App leitet den Plan aus Trainingstagebüchern der letzten Jahre ab. Weicht mike5 davon ab, gilt mike5.'))),
    h('p', { class: 'small muted' }, 'Trainingskonzept und Übungen: ', h('a', { href: MIKE5_URL, target: '_blank', rel: 'noopener' }, 'mike5 von Eisenhorn'), '. Der Eisenhornator ist ein privates Projekt und gehört nicht zu Eisenhorn.')),
    h('section', { class: 'panel stack' }, h('h2', {}, 'Konto'), h('p', { class: 'muted' }, `Angemeldet als ${me()}${app.account.isMaster ? ' (Master)' : ''}`),
      h('div', { class: 'row' }, button('Abmelden', () => { if (app.account) S.local.remove(mike5Key()); S.session.end(); location.reload(); }), h('a', { class: 'btn', href: 'https://paypal.me/zauberflo', target: '_blank', rel: 'noopener', style: 'text-decoration:none' }, 'Projekt unterstützen')),
      h('p', { class: 'small muted' }, '© 2026 ', h('a', { href: 'mailto:zauberflo@gmail.com' }, 'Florian Gabriel'))));
}

// ---------- Start ----------
async function loadAll() {
  setLogs(await S.loadLogs({ isMaster: app.account.isMaster, names: [me(), ...app.team], catalog: app.catalog }));
}

async function start() {
  const name = S.session.user;
  if (!name) { renderLogin(); return; }
  try {
    const [account, catalog] = await Promise.all([S.loadAccount(name), S.loadCatalog()]);
    if (!account) { S.session.end(); renderLogin(); toast('Dieses Konto gibt es nicht. Melde dich neu an.', { error: true }); return; }
    app.account = { ...account, plan: cleanPlan(account.plan) };
    app.catalog = catalog;
    app.settings = { ...DEFAULTS, ...S.local.get(`eh_settings_${name}`, {}) };
    // Bis Version 12 gab es genau ein eigenes Intervall. Es wandert in die neue Liste.
    if (!app.settings.intervals) {
      const { mode, interval } = app.settings;
      const old = interval && ownInterval({ ...interval, start: L.weekStart(L.isoDate()) });
      app.settings.intervals = [...[4, 6, 8].map((sets) => ownInterval({ ...TIMES[sets], sets })), ...(mode === 'own' && old ? [old] : [])];
      if (mode === 'own' && old) app.settings.active = old.id;
      delete app.settings.mode; delete app.settings.interval;
      S.local.set(`eh_settings_${name}`, app.settings);
    }
    if (!app.settings.extras) {
      Object.assign(app.settings, { extras: [extraInterval(EXTRA)], extraFor: {} });
      S.local.set(`eh_settings_${name}`, app.settings);
    }
    app.teamCode = account.teamCode;
    setTeam(S.local.get('myIronTeam', []).map(String));
    app.blocks = S.local.get(`eh_draft_${name}`, null)?.blocks ?? [];
    await loadAll();
    // Entwurf: Übungen, an denen noch nichts verstellt wurde, bekommen die Werte von zuletzt
    app.blocks = app.blocks.map((b) => {
      const ex = b.touched === false && !b.adjusted && app.catalog.get(b.exerciseId);
      return ex ? { ...newBlock(ex, b.isExtra), notes: b.notes } : b;
    });
    // Wer schon halbe Stufen eingetragen hat, besitzt ein neueres Gerät
    app.settings.half ??= L.usesHalfSteps(mine());
    document.getElementById('toasts').replaceChildren();
    renderShell();
    autoSync();
    syncTeam().catch(() => {}).then(openPendingInvite); // offline gilt die zuletzt bekannte Liste
  } catch (e) {
    root.replaceChildren(h('div', { class: 'empty', style: 'padding-top:30vh' }, explain(e), button('Erneut versuchen', () => location.reload(), 'btn btn-primary'),
      button('Abmelden', () => { if (app.account) S.local.remove(mike5Key()); S.session.end(); location.reload(); }, 'btn-link')));
  }
}

// iPhone Duo: Das System hält auf einer Seite eine Leiste mit Uhr und Kamera frei, dorthin zieht die Navigation um.
// Meldet iOS keine Leiste oder ist das Fenster zu niedrig, bleibt sie, wo sie ist.
const probe = h('div', { class: 'probe' });
document.body.append(probe);
function placeNav() {
  const { paddingLeft, paddingRight } = getComputedStyle(probe);
  const left = parseFloat(paddingLeft), right = parseFloat(paddingRight);
  if (innerHeight < 520 || Math.abs(right - left) < 60) delete document.documentElement.dataset.rail;
  else document.documentElement.dataset.rail = right > left ? 'right' : 'left';
}
placeNav();
new ResizeObserver(placeNav).observe(probe);

start();
// Bleibt die App über Mitternacht offen, springt der Trainingstag auf heute
let openedOn = L.isoDate();
document.addEventListener('visibilitychange', () => {
  const now = L.isoDate();
  if (document.visibilityState !== 'visible') return;
  if (main) autoSync();
  if (now === openedOn) return;
  if (app.date === openedOn) app.date = now;
  openedOn = now;
  if (main && app.view === 'train') refresh();
});
if ('serviceWorker' in navigator && (location.protocol === 'https:' || new URLSearchParams(location.search).has('sw'))) navigator.serviceWorker.register('sw.js');
