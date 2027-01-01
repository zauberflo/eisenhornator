// Reine Fachlogik ohne DOM und ohne Datenbank (getestet in tests/logic.test.mjs).
import { EXERCISES } from './catalog.js';

export const WEIGHTS = {
  12: { 1: 6, 1.5: 7.5, 2: 9, 2.5: 10.5, 3: 12, 3.5: 13.5, 4: 15, 4.5: 16.5, 5: 18, 5.5: 19.5, 6: 21, 6.5: 22.5,
    7: 24, 7.5: 27.5, 8: 31, 8.5: 33.5, 9: 36, 9.5: 38.5, 10: 41, 10.5: 43.5, 11: 46, 11.5: 48.5, 12: 51 },
  26: { 1: 13, 1.5: 16.25, 2: 19.5, 2.5: 22.75, 3: 26, 3.5: 29.25, 4: 32.5, 4.5: 35.75, 5: 39, 5.5: 42.25, 6: 45.5,
    6.5: 48.75, 7: 52, 7.5: 58, 8: 64, 8.5: 70, 9: 76, 9.5: 82, 10: 88, 10.5: 94, 11: 100, 11.5: 106, 12: 112 },
};
export const MIN_LEVEL = 1;
export const MAX_LEVEL = 12;
export const MAX_SETS = 12;

export const kgFor = (piston, level) => WEIGHTS[piston]?.[level] ?? null;
export const clampLevel = (n) => Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, Math.round(n * 2) / 2));

// Eine Rast hoch oder runter. Bei ganzen Stufen landet S7,5 auf S8 bzw. S7.
export const stepLevel = (l, dir, step) => clampLevel(dir > 0 ? (Math.floor(l / step) + 1) * step : (Math.ceil(l / step) - 1) * step);
export const usesHalfSteps = (logs) => logs.some((l) => l.levels.some((n) => n % 1));

// Stufe am anderen Kolben, deren Last am nächsten liegt. Im Zweifel die leichtere.
export function convertLevel(level, from, to, step = 0.5) {
  const kg = kgFor(from, level);
  if (kg == null) return level;
  let best = null;
  for (let l = 1; l <= MAX_LEVEL; l += step) {
    const d = Math.abs((kgFor(to, l) ?? Infinity) - kg);
    if (!best || d < best.d - 1e-9) best = { l, d };
  }
  return best.l;
}
export const resizeLevels = (levels, n) => Array.from({ length: n }, (_, i) => levels[i] ?? levels.at(-1) ?? 5);

// ---------- Datum (immer lokale Zeit, Format JJJJ-MM-TT) ----------
const pad = (n) => String(n).padStart(2, '0');
export const isoDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromIso = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = fromIso(s); d.setDate(d.getDate() + n); return isoDate(d); };
export const daysBetween = (a, b) => Math.round((fromIso(b) - fromIso(a)) / 864e5);
export const weekStart = (s) => addDays(s, -((fromIso(s).getDay() + 6) % 7));

export function parseDate(raw) {
  const s = String(raw ?? '').trim();
  let y, m, d, x;
  if ((x = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) [, y, m, d] = x;
  else if ((x = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/))) [, d, m, y] = x;
  else return null;
  const iso = `${y}-${pad(+m)}-${pad(+d)}`;
  return +y >= 2000 && +y <= 2100 && isoDate(fromIso(iso)) === iso ? iso : null;
}

// ---------- Übungen ----------
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9äöüß]/g, '');

export function createCatalog(extra = []) {
  const known = new Set(EXERCISES.map((e) => e.id));
  const list = [...EXERCISES, ...extra.filter((e) => e.id && e.name && !known.has(e.id))]
    .sort((a, b) => (Number(a.id) || 1e9) - (Number(b.id) || 1e9));
  const byId = new Map(list.map((e) => [e.id, e]));
  const byName = new Map();
  for (const e of list) if (!byName.has(norm(e.name))) byName.set(norm(e.name), e);
  return {
    list,
    get: (id) => byId.get(id) ?? null,
    // Erkennt "25", "25: BANKDRÜCKEN …" und den reinen Namen
    resolve(text) {
      const s = String(text ?? '').trim();
      const nr = s.match(/^(\d+)\s*(?::|$)/)?.[1];
      return (nr && byId.get(String(Number(nr)))) || byName.get(norm(s.replace(/^\d+\s*:/, ''))) || null;
    },
    search(query, group) {
      const q = query.trim().toLowerCase();
      const words = q.split(/\s+/).filter(Boolean);
      const hits = list.filter((e) => (!group || e.group === group)
        && (e.id === q || words.every((w) => e.name.toLowerCase().includes(w))));
      return hits.sort((a, b) => (b.id === q) - (a.id === q));
    },
  };
}

// ---------- Trainingseinträge ----------
export function parseLevels(value) {
  const parts = (Array.isArray(value) ? value : [value]).flatMap((v) => String(v ?? '').replace(/(S\d+),5(?!\d)/gi, '$1.5').split(/[/,;]/));
  return parts.map((p) => p.trim().match(/^S?\s*(\d+(?:[.,]\d+)?)$/i)?.[1])
    .filter(Boolean).map((n) => Number(n.replace(',', '.')))
    .filter((n) => n >= MIN_LEVEL && n <= MAX_LEVEL);
}

export const parsePiston = (v) => String(v ?? '').match(/(12|26)\s*$/)?.[1] ?? null;

const isYes = (v) => v === true || /^(ja|true|1|x)$/i.test(String(v ?? '').trim());

// Bringt alle bisherigen Datenformate auf eine Form. Alte Einträge bleiben in der
// Datenbank unverändert, bis sie jemand bearbeitet.
// Arbeits- und Pausenzeit in Sekunden, nur wenn beide brauchbar gespeichert sind
export const validTimes = ({ work, rest } = {}) => (Number.isInteger(work) && work >= 5 && work <= 600
  && Number.isInteger(rest) && rest >= 0 && rest <= 600 ? { work, rest } : {});

export function normalizeLog(raw, catalog) {
  let levels = parseLevels(raw.sets);
  let height = String(raw.height ?? '').trim();
  let extra = isYes(raw.isExtra);
  if (!levels.length && /^S\d/i.test(height)) {
    // Verrutschte Spalten aus einem alten CSV-Import
    levels = parseLevels(height);
    extra = extra || isYes(raw.sets?.[0]);
    height = '';
  }
  const ex = catalog.get(String(raw.exerciseId ?? '')) || catalog.resolve(raw.exercise);
  const missing = !ex && (!raw.exercise || /wählen/i.test(raw.exercise));
  return {
    id: raw.id,
    userId: String(raw.userId ?? '').toLowerCase(),
    date: parseDate(raw.date) ?? '',
    exerciseId: ex?.id ?? null,
    name: ex?.name ?? (missing ? '' : String(raw.exercise)),
    group: ex?.group ?? null,
    key: ex ? `#${ex.id}` : missing ? null : norm(raw.exercise),
    piston: parsePiston(raw.piston),
    height: /^\d+$/.test(height) && Number(height) > 0 ? Number(height) : null,
    levels,
    ...validTimes(raw),
    isExtra: extra,
    notes: String(raw.notes ?? ''),
    created: raw.createdAt?.toMillis?.() ?? raw.createdAt ?? 0,
  };
}

// Team-Code: 8 Zeichen ohne verwechselbare (0/O, 1/I/L). Nimmt auch einen ganzen Link an.
export const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function parseTeamCode(raw) {
  const text = String(raw ?? '');
  const code = (text.match(/[?&]team=([^&#\s]+)/)?.[1] ?? text).toUpperCase().replace(/[\s-]/g, '');
  return code.length === 8 && [...code].every((c) => CODE_CHARS.includes(c)) ? code : null;
}
export const showTeamCode = (code) => `${code.slice(0, 4)}-${code.slice(4)}`;

export const byNewest = (a, b) => b.date.localeCompare(a.date) || b.created - a.created;

const mean = (a) => (a.length ? a.reduce((s, n) => s + n, 0) / a.length : null);
export const setWeights = (log) => log.levels.map((l) => kgFor(log.piston, l)).filter((k) => k != null);
export const avgKg = (log) => mean(setWeights(log));
export const maxKg = (log) => (setWeights(log).length ? Math.max(...setWeights(log)) : null);

// Power-Index: Durchschnittslast, gewichtet mit der gesamten Arbeitszeit und dem Anteil der
// Arbeit am Takt aus Arbeit und Pause (geometrisches Mittel). Maßstab ist das Profil
// 4 x 50 s mit 80 s Pause, dort entspricht der Index der Last in kg.
const effort = (sets, { work, rest }) => Math.sqrt(sets * work * (work / (work + rest)));
const BASE = effort(4, { work: 50, rest: 80 });
export function powerIndex(log, times) {
  const kg = avgKg(log);
  return kg == null || !times ? null : kg * (effort(log.levels.length, times) / BASE);
}

export const avgLevel = (log) => mean(log.levels);

// ---------- Kraftverlauf über alle Intervalle ----------
// Je länger ein Satz dauert, desto weniger Last geht. Die Last wird deshalb auf eine gemeinsame
// Arbeitszeit umgerechnet: kg × (Arbeitszeit / Bezugszeit) ^ fatigue. Der Wert 0,2 stammt aus
// 388 Grundübungen von 2023 bis 2026 (90 % Streubereich 0,12 bis 0,26), keine Vorgabe von Eisenhorn. Ihn je
// Übung zu lernen, sagte neue Wechsel dort nicht genauer voraus.
// Satzzahl und Pause stecken nur mittelbar darin, weil sie dort immer gemeinsam mit der Arbeitszeit wechseln.
export const FATIGUE = 0.2;

// Verlauf einer Übung, älteste zuerst. workOf liefert die Arbeitszeit eines Eintrags oder null, refWork ist die
// Arbeitszeit des Intervalls, auf das umgerechnet wird. kg ist die umgerechnete, raw die bewegte Last.
export function strengthSeries(logs, workOf, refWork) {
  return logs.filter((l) => l.date && avgKg(l) != null && workOf(l)).sort((a, b) => -byNewest(a, b))
    .map((log) => ({ log, date: log.date, work: workOf(log), raw: avgKg(log), kg: avgKg(log) * (workOf(log) / refWork) ** FATIGUE }));
}
// Mittelwert je Abschnitt des Datums: 7 Zeichen für Monate, 4 für Jahre
export function strengthBy(series, chars) {
  const parts = new Map();
  for (const p of series) parts.set(p.date.slice(0, chars), [...(parts.get(p.date.slice(0, chars)) ?? []), p]);
  return [...parts].map(([key, ps]) => ({ key, n: ps.length, kg: mean(ps.map((p) => p.kg)),
    date: addDays(ps[0].date, Math.round(mean(ps.map((p) => daysBetween(ps[0].date, p.date))))) }));
}
// Stufe, deren Last am nächsten liegt
export function levelFor(piston, kg, step = 0.5) {
  let best = MIN_LEVEL;
  for (let l = MIN_LEVEL; l <= MAX_LEVEL; l += step) if (Math.abs((kgFor(piston, l) ?? Infinity) - kg) < Math.abs((kgFor(piston, best) ?? Infinity) - kg) - 1e-9) best = l;
  return best;
}

// Sucht je Eintrag das jeweils VORHERIGE Training derselben Übung und markiert Bestwerte.
export function annotate(logs) {
  const out = new Map();
  const last = new Map();
  const best = new Map();
  for (const log of [...logs].sort((a, b) => -byNewest(a, b))) {
    const k = `${log.userId}|${log.key}`;
    const kg = avgKg(log);
    const top = maxKg(log);
    if (!log.key || kg == null) { out.set(log.id, { trend: 'none' }); continue; }
    const prev = last.get(k);
    const diff = prev == null ? null : kg - prev;
    out.set(log.id, {
      trend: diff == null ? 'new' : diff >= 0.2 ? 'up' : diff <= -0.2 ? 'down' : 'same',
      diff,
      record: best.has(k) && top > best.get(k),
    });
    last.set(k, kg);
    best.set(k, Math.max(best.get(k) ?? 0, top));
  }
  return out;
}

// ---------- Vorschlag für das nächste Training ----------
// Ab zwei Wochen ganz ohne Training wird leichter eingestiegen. Die Abschläge sind vorsichtige
// Faustwerte dieser App, keine Vorgabe von Eisenhorn.
const EASE = [[56, 0.8], [28, 0.9], [14, 0.95]];

// Längste Trainingspause seit from. Sie zählt nicht mehr, sobald danach schon so lange wieder
// trainiert wurde, wie sie gedauert hat.
export function pauseSince(days, from, date) {
  const list = [...new Set([...days, date])].filter((d) => d >= from && d <= date).sort();
  let longest = 0;
  for (let i = 1; i < list.length; i++) {
    const gap = daysBetween(list[i - 1], list[i]);
    if (gap >= EASE.at(-1)[0] && daysBetween(list[i], date) < gap) longest = Math.max(longest, gap);
  }
  return longest;
}

// Höchste Stufe, die nicht über dem Anteil factor der Last liegt, mindestens eine Rast leichter
function easeLevel(level, piston, factor, step) {
  let l = stepLevel(level, -1, step);
  while (l > MIN_LEVEL && kgFor(piston, l) > kgFor(piston, level) * factor) l = stepLevel(l, -1, step);
  return l;
}
const levelsKg = (levels, piston) => mean(levels.map((l) => kgFor(piston, l)));

// Nächster Schritt nach den Anleitungen von Eisenhorn: die höchste Stufe über einen Satz mehr
// halten. Ist sie überall erreicht (bei climb ab Satz 3), beginnt es bei Satz 1 eine Rast höher.
// Ist beim kleinen Kolben Schluss, geht es beim großen mit der nächsthöheren Last weiter.
function raise(levels, piston, step, climb) {
  const top = Math.max(...levels);
  const from = climb ? Math.min(2, levels.length - 1) : 0;
  const open = levels.findIndex((l, i) => i >= from && l < top);
  if (open >= 0) return { levels: levels.map((l, i) => (i === open ? stepLevel(l, 1, step) : l)), piston };
  if (top < MAX_LEVEL) return { levels: levels.map((l, i) => (i <= from ? stepLevel(l, 1, step) : l)), piston };
  if (piston !== '12') return null;
  const other = levels.map((l) => {
    const same = convertLevel(l, '12', '26', step);
    return kgFor('26', same) > kgFor('12', l) ? same : stepLevel(same, 1, step);
  });
  return { levels: other, piston: '26' };
}

// Einstieg in ein Intervall ohne eigene Werte: below Stufen unter dem Maximum beginnen
export const startLevels = (max, sets, { below, climb }) => Array.from({ length: sets },
  (_, i) => clampLevel(climb ? Math.min(max, max - below + i) : max - below));

// Vorschlag aus dem bisherigen Verlauf einer Übung (neueste zuerst). Verglichen wird nur mit
// Trainings gleicher Satzzahl, weil sich die Last zwischen den Intervallen stark unterscheidet.
//   days: alle Trainingstage, auch mit anderen Übungen · setsOf: tatsächliche Satzzahl eines Eintrags
//   rule: Vorgabe des Intervalls (below, climb), falls bekannt
// reason: pause, less (zweimal in Folge weniger), up (gehalten oder gesteigert), start (Einstieg
// nach Vorgabe), sets (zuletzt mit dieser Satzzahl) oder null, wenn es bei der letzten Last bleibt.
export function advise(history, { date, sets, piston, days = [], step = 0.5, setsOf = (l) => l.levels.length, rule = null }) {
  const usable = history.filter((l) => l.levels.length && avgKg(l) != null);
  if (!usable.length) return null;
  const own = usable.filter((l) => l.piston === piston);
  const list = own.length ? own : usable;
  const last = list[0];
  const same = list.filter((l) => setsOf(l) === sets);
  const base = same.length ? same : list.filter((l) => setsOf(l) === setsOf(last));
  const [a, b, c] = base;
  const levels = resizeLevels(a.levels, sets);
  const kg = (l) => levelsKg(resizeLevels(l.levels, sets), l.piston);
  const year = same.filter((l) => Math.abs(daysBetween(l.date, date) - 365) <= 42)
    .reduce((best, l) => (!best || kg(l) > kg(best) ? l : best), null);
  const out = { last, ref: a, year, diff: year ? kg(a) - kg(year) : null, pause: 0, reason: null, next: null };
  const give = (reason, next) => (next ? { ...out, reason, next } : out);
  const eased = (factor) => {
    const next = levels.map((l) => easeLevel(l, a.piston, factor, step));
    return levelsKg(next, a.piston) < kg(a) ? { levels: next, piston: a.piston } : null;
  };

  out.pause = pauseSince(days, usable[0].date, date);
  if (out.pause) return give('pause', eased(EASE.find(([d]) => out.pause >= d)[1]));

  // Noch nie mit dieser Satzzahl: Einstieg nach der Anleitung, gemessen am Maximum der letzten zwei Jahre
  if (!same.length && rule) {
    const recent = list.filter((l) => l.piston === last.piston && daysBetween(l.date, date) <= 730);
    const max = Math.max(...(recent.length ? recent : [last]).flatMap((l) => l.levels));
    return give('start', { levels: startLevels(max, sets, rule), piston: last.piston });
  }
  // Nur Trainings desselben Blocks sagen etwas über die aktuelle Form
  const near = (x, y) => x && y && x.piston === y.piston && daysBetween(y.date, x.date) <= 28;
  const fresh = daysBetween(a.date, date) <= 28;
  if (fresh && near(a, b) && near(b, c) && kg(a) < kg(b) && kg(b) < kg(c)) return give('less', eased(1));
  if (fresh && !(near(a, b) && kg(a) < kg(b))) return give('up', raise(levels, a.piston, step, rule?.climb));
  if (a !== last && levels.join() !== resizeLevels(last.levels, sets).join()) return give('sets', { levels, piston: a.piston });
  return out;
}

// ---------- Auswertung ----------
export const trainingDays = (logs) => new Set(logs.map((l) => l.date).filter(Boolean));

export function weeklyDays(logs, today, count) {
  const days = trainingDays(logs);
  const first = addDays(weekStart(today), -7 * (count - 1));
  return Array.from({ length: count }, (_, i) => {
    const start = addDays(first, i * 7);
    let n = 0;
    for (let d = 0; d < 7; d++) if (days.has(addDays(start, d))) n++;
    return { start, days: n };
  });
}

// Wochen in Folge mit erreichtem Ziel. Die laufende Woche zählt erst, wenn sie geschafft
// ist, unterbricht die Serie aber nicht.
export function weekStreak(logs, today, goal) {
  const days = [...trainingDays(logs)].sort();
  if (!days.length) return 0;
  const count = Math.max(1, Math.floor(daysBetween(weekStart(days[0]), weekStart(today)) / 7) + 1);
  const weeks = weeklyDays(logs, today, count).reverse();
  let streak = weeks[0].days >= goal ? 1 : 0;
  for (const w of weeks.slice(1)) { if (w.days < goal) break; streak++; }
  return streak;
}

// ---------- CSV ----------
export function parseCsv(text) {
  const src = text.replace(/^\uFEFF/, '');
  const head = src.split(/\r?\n/, 1)[0];
  const sep = [';', '\t', ','].sort((a, b) => head.split(b).length - head.split(a).length)[0];
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean));
}

const CSV_HEAD = ['Datum', 'Nutzer', 'Übung', 'Kolben', 'Höhe', 'Sätze', 'Extra', 'Notiz'];
const FULL = { date: 0, user: 1, exercise: 2, piston: 3, height: 4, sets: 5, extra: 6, notes: 7 };
const SHORT = { date: 0, user: 1, exercise: 2, sets: 3, extra: 4, notes: 5 };

function csvColumns(first) {
  const names = { date: /^datum/i, user: /^nutzer|^name$/i, exercise: /^übung|^uebung/i, piston: /^kolben$/i,
    height: /^höhe|^hoehe/i, sets: /^sätze|^saetze/i, extra: /^extra|^zusatz/i, notes: /^notiz|^anmerk/i };
  const cols = {};
  for (const [k, re] of Object.entries(names)) { const i = first.findIndex((c) => re.test(c)); if (i >= 0) cols[k] = i; }
  return cols.date != null && cols.exercise != null && cols.sets != null ? cols : null;
}

const dupKey = (l) => [l.userId, l.date, l.exerciseId ?? norm(l.name), l.piston, l.levels.join('/')].join('|');

// Liefert importierbare Einträge plus Zeilen, die nicht passen, mit Begründung.
export function readImport(text, { catalog, user, isMaster, existing }) {
  const rows = parseCsv(text);
  const header = rows.length ? csvColumns(rows[0]) : null;
  const seen = new Set(existing.map(dupKey));
  const result = { logs: [], errors: [], duplicates: 0 };
  rows.slice(header || !parseDate(rows[0]?.[0]) ? 1 : 0).forEach((r, i) => {
    const line = i + (header || !parseDate(rows[0]?.[0]) ? 2 : 1);
    const c = header ?? (parseLevels(r[3]).length && !parsePiston(r[3]) ? SHORT : FULL);
    const cell = (k) => (c[k] == null ? '' : r[c[k]] ?? '');
    const date = parseDate(cell('date'));
    const levels = parseLevels(cell('sets'));
    const ex = catalog.resolve(cell('exercise'));
    const problem = !date ? 'Datum ungültig' : !ex ? 'Übung unbekannt' : !levels.length ? 'keine gültigen Sätze'
      : levels.length > MAX_SETS ? 'zu viele Sätze' : null;
    if (problem) { result.errors.push({ line, problem }); return; }
    const log = {
      userId: (isMaster && cell('user').toLowerCase()) || user,
      date, exerciseId: ex.id, name: ex.name, levels,
      piston: parsePiston(cell('piston')) ?? '26',
      height: Math.min(300, Number(cell('height').match(/^\d+/)?.[0] ?? 0)) || null,
      isExtra: isYes(cell('extra')), notes: cell('notes').slice(0, 500),
    };
    if (seen.has(dupKey(log))) { result.duplicates++; return; }
    seen.add(dupKey(log));
    result.logs.push(log);
  });
  return result;
}

function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t]/.test(s)) s = `'${s}`; // verhindert, dass Excel Notizen als Formel ausführt
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const exerciseLabel = (l) => (l.exerciseId ? `${l.exerciseId}: ${l.name}` : l.name);

export function toCsv(logs) {
  const rows = logs.map((l) => [l.date, l.userId, exerciseLabel(l), l.piston, l.height ?? 0,
    l.levels.map((n) => `S${n}`).join(','), l.isExtra ? 'Ja' : 'Nein', l.notes]);
  return `\uFEFF${[CSV_HEAD, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n')}\r\n`;
}
