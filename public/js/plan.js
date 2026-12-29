// Jahresplan: zehn Blöcke zu fünf Kalenderwochen, jeder mit eigener Satzzahl und eigenen
// Übungsvarianten. Abgeleitet aus den Trainingstagebüchern 2024 bis 2026 (dort in jedem
// Jahr gleich), nicht von Eisenhorn übernommen. Ändert Eisenhorn den Plan, hier anpassen.
import { fromIso, isoDate, addDays, weekStart } from './logic.js';

// Reihenfolge = Montag bis Freitag. null = in den Tagebüchern nicht belegt.
export const PLAN_GROUPS = ['brust', 'beine', 'ruecken', 'schulter', 'heben'];
export const BLOCKS = [
  { sets: 6, ex: ['60', '26', '37', '100', '14'] },
  { sets: 3, ex: ['25', '21', '3', '1', '47'] },
  { sets: 5, ex: ['53', '26', '37', '100', '24'] },
  { sets: 8, ex: ['4', '27', '29', '43', '46'] },
  { sets: 4, ex: ['25', '21', '3', '81', '14'] },
  { sets: 6, ex: ['60', '26', '37', '1', '24'] },
  { sets: 3, ex: ['53', null, '2', '43', '47'] },
  { sets: 5, ex: ['25', null, '3', '100', '46'] },
  { sets: 8, ex: ['53', null, '29', '1', '24'] },
  { sets: 4, ex: ['25', null, '7', '6', '47'] },
];

// Die fünf Intervalle nach den öffentlichen Anleitungen von Eisenhorn (Stand 29.12.2026), Zeiten in
// Sekunden. late ist die verkürzte Pause im Steigerungsintervall ab Woche 4. below: so viele Stufen
// unter dem bisherigen Maximum beginnt Satz 1. climb: danach je Satz eine Stufe mehr bis zum
// Maximum, sonst Stufe halten. hard: ab diesem Satz geht es an die Grenze.
// Eigene Zeiten trägt jede Person in der App ein, oder hier für alle.
const guide = (name) => `https://eisenhorn.com/de-at/training/intervall/intervall-${name}/`;
export const TIMES = {
  3: { work: 80, rest: 100, late: 80, below: 2, hard: 2, guide: guide('3-80-100') },
  4: { work: 50, rest: 80, late: 60, below: 1, hard: 3, guide: guide('4-50-80') },
  5: { work: 40, rest: 60, below: 1, hard: 3, guide: guide('5-40-60') },
  6: { work: 30, rest: 50, late: 40, below: 2, climb: true, hard: 4, guide: guide('6-30-50') },
  8: { work: 20, rest: 10, below: 3, hard: 5, guide: guide('8-20-10') },
};
export const LATE_FROM = 4;

// Zeiten einer Satzzahl mit beiden Pausen. own sind selbst eingetragene Zeiten, null heißt gelöscht. Fehlt dort
// die verkürzte Pause, gilt die von Eisenhorn nur, wenn auch die übrigen Zeiten passen.
export function profileFor(sets, own) {
  const base = TIMES[sets];
  const t = own === undefined ? base : own;
  if (!t) return null;
  const same = base && t.work === base.work && t.rest === base.rest;
  return { work: t.work, rest: t.rest, late: t.late ?? (same ? base.late : null) ?? t.rest, lateFrom: t.lateFrom ?? LATE_FROM };
}

// Zeiten, die gerade gelten: in der Form, die Timer und Einträge brauchen
export const timesFor = (profile, short) => profile && { work: profile.work, rest: short ? profile.late : profile.rest };

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

// Selbst angelegtes Intervall aus Formularwerten. Ohne verkürzte Pause ist late gleich rest.
export function ownInterval({ id, name, sets, work, rest, late, lateFrom, start }) {
  return {
    id: id ?? newId(),
    name: String(name ?? '').trim(), sets: Number(sets), work: Number(work), rest: Number(rest),
    late: late === '' || late == null ? Number(rest) : Number(late), lateFrom: Number(lateFrom || LATE_FROM), start: start ?? null,
  };
}
// Intervall für Zusatzübungen. Die Satzzahl kommt aus der Übung, einen Blockwechsel gibt es nicht.
export const EXTRA = { work: 40, rest: 90 };
export const extraInterval = ({ id, name, work, rest }) => ({ id: id ?? newId(), name: String(name ?? '').trim(), work: Number(work), rest: Number(rest) });
// Gewähltes Intervall einer Zusatzübung: none heißt ohne Zeiten, sonst gilt das erste der Liste
export const pickExtra = (extras, id) => (id === 'none' ? null : extras.find((i) => i.id === id) ?? extras[0] ?? null);

export const intervalName = (i) => i.name || `${i.sets}-${i.work}-${i.rest}`;
// Woche seit dem Start, beginnend mit 1
export const intervalWeek = (start, iso) => (start ? Math.round((fromIso(weekStart(iso)) - fromIso(weekStart(start))) / 6048e5) + 1 : 1);

export function isoWeek(iso) {
  const thursday = fromIso(addDays(weekStart(iso), 3));
  const year = thursday.getFullYear();
  const dayOfYear = Math.round((Date.UTC(year, thursday.getMonth(), thursday.getDate()) - Date.UTC(year, 0, 1)) / 864e5);
  return { year, week: Math.floor(dayOfYear / 7) + 1 };
}

// Woche 1 ist wie in mike5 die Woche mit dem 1. Jänner. Das weicht in manchen Jahren von der
// Kalenderwoche ab: Am 28.12.2026 (KW 53) lief dort schon Block 1.
const firstWeek = (year) => weekStart(`${year}-01-01`);

export function planFor(iso) {
  const monday = weekStart(iso);
  const year = fromIso(addDays(monday, 6)).getFullYear();
  const planWeek = Math.round((fromIso(monday) - fromIso(firstWeek(year))) / 6048e5) + 1;
  const index = Math.min(BLOCKS.length - 1, Math.floor((planWeek - 1) / 5));
  // Block 10 läuft bis zum Jahresende weiter
  const next = index === BLOCKS.length - 1 ? firstWeek(year + 1) : addDays(firstWeek(year), (index + 1) * 35);
  const blockWeek = planWeek - index * 5;
  return { ...BLOCKS[index], block: index + 1, week: isoWeek(iso).week, blockWeek, next, nextSets: BLOCKS[(index + 1) % BLOCKS.length].sets };
}

// ---------- Wochenplan aus mike5 ----------
// Assistance und Core, die mike5 zu einer Grundübung vorsieht. slot ist ihr Platz in der Woche, 0 bis 4.
export const extrasFor = (plan, slot) => ({ assist: plan?.extra?.[slot] ?? [], core: plan?.core?.[slot] ?? [], times: plan?.assist ?? null });
// Platz einer Grundübung in der Woche: genau diese Übung, sonst der Bereich, null wenn beides nicht passt.
// lists sind die Wochenlisten, die der Reihe nach gelten (eigener Plan, dann mike5).
export function slotOf({ exerciseId, group }, ...lists) {
  for (const ex of lists) if (ex?.includes(exerciseId)) return ex.indexOf(exerciseId);
  const i = PLAN_GROUPS.indexOf(group);
  return i < 0 ? null : i;
}
const int = (n, min, max) => (Number.isInteger(n) && n >= min && n <= max ? n : null);

// Liest aus der Antwort von mike5 nur, was die App braucht: Übungsnummern je Tag, Intervall und
// Intensität je Satz. extra und core sind die Übungen aus Assistance und Core je Tag, assist das
// Intervall der Assistance. Core hat in mike5 keines: jede Übung einmal, bis nichts mehr geht. phase ist die erste Woche, für die der Plan gilt (1 oder 4). Passt der Aufbau nicht, null.
function parseInterval(interval) {
  const work = int(Number(interval?.workTime), 5, 600), rest = int(Number(interval?.restTime), 0, 600);
  const sets = interval?.sets;
  if (!work || rest == null || !Array.isArray(sets) || !int(sets.length, 1, 12)) return null;
  const intensity = sets.map((s) => int(Number(s?.intensity), 1, 100));
  return { sets: sets.length, work, rest, intensity: intensity.every(Boolean) ? intensity : null };
}
export function parsePlan(text) {
  try {
    const list = Object.values(JSON.parse(text));
    const workout = list.find((w) => w.workoutType === 'mike5' && w.isCurrentMike5) ?? list.find((w) => w.workoutType === 'mike5');
    const { big5, assistance, core } = workout.workoutComponents;
    const days = (part) => PLAN_GROUPS.map((_, i) => (part?.exercises?.[i] ?? []).map((e) => int(Number(e.exerciseNumber), 1, 999)).filter(Boolean).map(String));
    const main = parseInterval(big5.interval);
    const ex = days(big5).map((d) => d[0] ?? null);
    if (!main || ex.some((id) => !id)) return null;
    return {
      ex, ...main,
      phase: Number(String(workout.slug ?? workout.title).match(/w(\d)/i)?.[1]) || null, extra: days(assistance), core: days(core), assist: parseInterval(assistance?.interval),
    };
  } catch { return null; }
}

// Jahresplan mit dem, was mike5 zuletzt gezeigt hat, und eigenen Änderungen.
//   synced: { weeks: { Montag: Plan }, blocks: { Block: Plan } }. Für abgeglichene Wochen gilt mike5
//   genau. Für andere Wochen desselben Blocks gelten dessen Übungen und Satzzahl, so übernimmt der
//   Jahresplan Änderungen auch für das nächste Jahr.
//   own: { Block: { ex: { Tag 0 bis 4: Übung }, sets } }, nur was die Person selbst geändert hat. Das geht vor.
// base ist die Vorgabe ohne eigene Änderungen, live der mike5-Plan der Woche, solange die Satzzahl passt.
export function mergePlan(iso, synced, own) {
  const plan = planFor(iso);
  const blocks = synced?.blocks ?? {};
  const live = synced?.weeks?.[weekStart(iso)] ?? null;
  const base = blockPlan(plan.block, live ?? blocks[plan.block]);
  const { ex, sets } = withOwn(base, own?.[plan.block]);
  const after = (plan.block % BLOCKS.length) + 1;
  return { ...plan, ex, sets, base, live: live?.sets === sets ? live : null, tips: live,
    nextSets: withOwn(blockPlan(after, blocks[after]), own?.[after]).sets };
}
export const blockPlan = (block, from) => ({ ex: from?.ex ?? BLOCKS[block - 1].ex, sets: from?.sets ?? BLOCKS[block - 1].sets });
export const withOwn = (base, own) => ({ ex: base.ex.map((id, i) => own?.ex?.[i] ?? id), sets: own?.sets ?? base.sets });

// Ändert den eigenen Plan. value null oder gleich der Vorgabe nimmt die Änderung zurück.
export function editPlan(own, block, base, slot, value) {
  const now = { ex: { ...own?.[block]?.ex }, sets: own?.[block]?.sets ?? null };
  if (slot === 'sets') now.sets = value === base.sets ? null : value;
  else if (value == null || value === base.ex[slot]) delete now.ex[slot]; else now.ex[slot] = value;
  const next = { ...own, [block]: now };
  if (!Object.keys(now.ex).length && now.sets == null) delete next[block];
  return next;
}
// Eigener Plan aus der Datenbank: nur was gültig ist
export function cleanPlan(raw) {
  const out = {};
  for (let b = 1; b <= BLOCKS.length; b++) {
    const ex = Object.fromEntries(Object.entries(raw?.[b]?.ex ?? {}).filter(([i, id]) => /^[0-4]$/.test(i) && /^\d{1,3}$/.test(id)));
    const sets = int(raw?.[b]?.sets, 1, 12);
    if (Object.keys(ex).length || sets) out[b] = { ex, sets };
  }
  return out;
}

// ---------- Aus dem Training lernen ----------
// Erledigt ist ein Tag mit der geplanten Übung oder einer anderen Grundübung desselben Bereichs
export const slotLogs = (logs, slot, id) => logs.filter((l) => (id && l.exerciseId === id) || (l.group === PLAN_GROUPS[slot] && !l.isExtra));

// Rückblick auf den Block, in dem iso liegt. planAt liefert den Plan eines Tages, setsOf die Satzzahl eines Eintrags.
// Je Bereich: in wie vielen Wochen trainiert. Dazu höchstens ein Vorschlag für das nächste Mal:
//   replace: eine andere Übung kam öfter und mindestens zweimal dran · sets: meist andere Satzzahl
//   skipped: in höchstens einem Drittel der Wochen trainiert, also vielleicht die falsche Übung
export function reviewBlock(logs, iso, planAt, setsOf) {
  const { block, blockWeek, next } = planAt(iso);
  const start = addDays(weekStart(iso), -7 * (blockWeek - 1));
  const weeks = Math.round((fromIso(next) - fromIso(start)) / 6048e5);
  const inside = logs.filter((l) => l.date >= start && l.date < next);
  if (new Set(inside.map((l) => l.date)).size < 5) return null;
  const plan = planAt(addDays(next, -7));
  const rows = PLAN_GROUPS.map((group, slot) => {
    const planned = plan.ex[slot], count = new Map();
    let done = 0;
    for (let w = 0; w < weeks; w++) {
      const monday = addDays(start, w * 7);
      const hits = slotLogs(inside.filter((l) => l.date >= monday && l.date < addDays(monday, 7)), slot, planned);
      if (hits.length) done++;
      for (const id of new Set(hits.map((l) => l.exerciseId).filter(Boolean))) count.set(id, (count.get(id) ?? 0) + 1);
    }
    const [other, times] = [...count].filter(([id]) => id !== planned).sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
    return { group, slot, planned, done, other, times, kept: count.get(planned) ?? 0 };
  });
  const swap = rows.filter((r) => r.times >= 2 && r.times > r.kept).sort((a, b) => b.times - a.times)[0];
  const main = inside.filter((l) => !l.isExtra && plan.ex.includes(l.exerciseId));
  const counts = new Map();
  for (const l of main) { const n = setsOf(l); if (n >= 3) counts.set(n, (counts.get(n) ?? 0) + 1); }
  const [sets, often] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [plan.sets, 0];
  const skipped = rows.filter((r) => r.done <= weeks / 3).sort((a, b) => a.done - b.done)[0];
  const advice = swap ? { type: 'replace', slot: swap.slot, from: swap.planned, to: swap.other, times: swap.times }
    : sets !== plan.sets && often >= 5 && often > main.length / 2 ? { type: 'sets', from: plan.sets, to: sets, times: often, of: main.length }
      : skipped ? { type: 'skipped', slot: skipped.slot, from: skipped.planned, times: skipped.done } : null;
  return { block, start, next, weeks, rows, advice };
}

// Was am Wochenende nachzuholen ist: höchstens so viele Bereiche, wie Tage bleiben und zum Wochenziel
// fehlen. Zuerst, was in den letzten fünf Wochen am seltensten dran war. Nur wenn die Woche begonnen wurde.
export function catchUp(logs, iso, plan, goal) {
  const left = 7 - ((fromIso(iso).getDay() + 6) % 7);
  if (left > 2) return [];
  const monday = weekStart(iso);
  const week = logs.filter((l) => l.date >= monday && l.date <= iso);
  const days = new Set(week.map((l) => l.date));
  const free = Math.min(left - (days.has(iso) ? 1 : 0), goal - days.size);
  if (!days.size || free <= 0) return [];
  const recent = logs.filter((l) => l.date >= addDays(monday, -35) && l.date < monday);
  return PLAN_GROUPS.map((group, slot) => ({ group, slot, id: plan.ex[slot], n: new Set(slotLogs(recent, slot, plan.ex[slot]).map((l) => l.date)).size }))
    .filter((r) => !slotLogs(week, r.slot, r.id).length).sort((a, b) => a.n - b.n || a.slot - b.slot).slice(0, free);
}

export function addSynced(synced, plan, iso) {
  const weeks = Object.entries({ ...synced?.weeks, [weekStart(iso)]: plan }).sort().slice(-60);
  return { weeks: Object.fromEntries(weeks), blocks: { ...synced?.blocks, [planFor(iso).block]: { ex: plan.ex, sets: plan.sets } } };
}

// Zeiten einer abgeglichenen Woche. Die jeweils andere Pause kommt aus den eigenen oder bekannten Zeiten.
export function liveProfile(live, known) {
  const fits = known?.work === live.work;
  const late = live.phase >= LATE_FROM;
  const rest = late ? (fits ? Math.max(known.rest, live.rest) : live.rest) : live.rest;
  return { work: live.work, rest, late: late ? live.rest : fits ? Math.min(known.late, live.rest) : live.rest, lateFrom: known?.lateFrom ?? LATE_FROM };
}
