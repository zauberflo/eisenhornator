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
const int = (n, min, max) => (Number.isInteger(n) && n >= min && n <= max ? n : null);

// Liest aus der Antwort von mike5 nur, was die App braucht: Übungsnummern je Tag, Intervall und
// Intensität je Satz. phase ist die erste Woche, für die der Plan gilt (1 oder 4). Passt der Aufbau nicht, null.
export function parsePlan(text) {
  try {
    const list = Object.values(JSON.parse(text));
    const workout = list.find((w) => w.workoutType === 'mike5' && w.isCurrentMike5) ?? list.find((w) => w.workoutType === 'mike5');
    const { big5, assistance, core } = workout.workoutComponents;
    const days = (part) => PLAN_GROUPS.map((_, i) => (part?.exercises?.[i] ?? []).map((e) => int(Number(e.exerciseNumber), 1, 999)).filter(Boolean).map(String));
    const { workTime, restTime, sets } = big5.interval;
    const ex = days(big5).map((d) => d[0] ?? null);
    const work = int(Number(workTime), 5, 600), rest = int(Number(restTime), 0, 600);
    if (!work || rest == null || !int(sets.length, 1, 12) || ex.some((id) => !id)) return null;
    const intensity = sets.map((s) => int(Number(s.intensity), 1, 100));
    return {
      ex, sets: sets.length, work, rest, intensity: intensity.every(Boolean) ? intensity : null,
      phase: Number(String(workout.slug ?? workout.title).match(/w(\d)/i)?.[1]) || null, extra: days(assistance), core: days(core),
    };
  } catch { return null; }
}

// Jahresplan mit dem, was mike5 zuletzt gezeigt hat. synced: { weeks: { Montag: Plan }, blocks: { Block: Plan } }.
// Für abgeglichene Wochen gilt mike5 genau. Für andere Wochen desselben Blocks gelten dessen
// Übungen und Satzzahl, so übernimmt der Jahresplan Änderungen auch für das nächste Jahr.
export function mergePlan(iso, synced) {
  const plan = planFor(iso);
  const weeks = synced?.weeks ?? {}, blocks = synced?.blocks ?? {};
  const live = weeks[weekStart(iso)] ?? null;
  const from = live ?? blocks[plan.block];
  const following = blocks[(plan.block % BLOCKS.length) + 1];
  return { ...plan, ...(from && { ex: from.ex, sets: from.sets }), nextSets: following?.sets ?? plan.nextSets, live };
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
