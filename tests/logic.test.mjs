import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../public/js/logic.js';
import { extrasFor, slotOf, editPlan, cleanPlan, reviewBlock, catchUp, parsePlan, mergePlan, addSynced, liveProfile, planFor, isoWeek, BLOCKS, PLAN_GROUPS, TIMES, profileFor, timesFor, ownInterval, intervalName, intervalWeek, EXTRA, extraInterval, pickExtra } from '../public/js/plan.js';
import { EXERCISES, GROUPS } from '../public/js/catalog.js';

const cat = L.createCatalog();
const log = (o) => L.normalizeLog({ id: String(Math.random()), userId: 'a', piston: '26', sets: ['S7'], exercise: '25: X', date: '2026-01-05', ...o }, cat);

test('Katalog: eindeutige Nummern, gültige Bereiche', () => {
  assert.equal(new Set(EXERCISES.map((e) => e.id)).size, EXERCISES.length);
  assert.equal(EXERCISES.length, 161);
  for (const e of EXERCISES) assert.ok(GROUPS[e.group], e.id);
  assert.deepEqual(EXERCISES.filter((e) => !e.page).map((e) => e.id), ['55']);
  assert.equal(new Set(EXERCISES.map((e) => e.page)).size, EXERCISES.length);
});
test('Gleichnamige Übungen bleiben über die Nummer getrennt', () => {
  assert.equal(cat.resolve('91: TRIZEPSÜBUNG MIT GRIFFBAND EINARMIG').id, '91');
  assert.equal(cat.resolve('Latzug zur Brust').id, '3');
  assert.equal(cat.search('16')[0].name, 'Einbeinige Kniebeuge mit Entlastung');
});
test('Alte Datenformate', () => {
  assert.deepEqual(log({ sets: ['S8/S7/S7'] }).levels, [8, 7, 7]);
  assert.deepEqual(log({ sets: ['6', 'S5,5'] }).levels, [6, 5.5]);
  const shifted = log({ sets: ['Ja'], height: 'S2/S3', piston: '', exercise: 'Hammercurls' });
  assert.deepEqual([shifted.levels, shifted.isExtra, shifted.height, shifted.piston], [[2, 3], true, null, null]);
  assert.equal(log({ height: '096' }).height, 96);
  const none = log({ exercise: '-- WÄHLEN --' });
  assert.deepEqual([none.name, none.key], ['', null]);
});
test('Vergleich nutzt das vorherige Training, nicht das neueste', () => {
  const a = log({ date: '2026-01-05', sets: ['S7'] });
  const b = log({ date: '2026-01-06', sets: ['S8'] });
  const c = log({ date: '2026-01-07', sets: ['S7'], exercise: 'Bankdrücken (Bench Press) / Brustdrücken' });
  const n = L.annotate([c, a, b]);
  assert.equal(n.get(a.id).trend, 'new');
  assert.deepEqual([n.get(b.id).trend, n.get(b.id).diff, n.get(b.id).record], ['up', 12, true]);
  assert.deepEqual([n.get(c.id).trend, n.get(c.id).record], ['down', false]);
});
// Verlauf aus [Datum, Stufen, Kolben], neueste zuerst; days sind zusätzliche Trainingstage
const adv = (date, sets, rows, { days = [], step = 1, piston = rows[0][2] ?? '26', rule } = {}) => {
  const logs = rows.map(([d, s, p = '26']) => log({ date: d, sets: s.split('/').map((n) => `S${n}`), piston: p }));
  return L.advise(logs, { date, sets, piston, step, rule, days: [...logs.map((l) => l.date), ...days] });
};
// Durchgehend trainiert: jeden zweiten Tag ein Eintrag
const steady = (from, to) => { const out = []; for (let d = from; d <= to; d = L.addDays(d, 2)) out.push(d); return out; };

const six = { below: 2, climb: true };
test('Vorschlag nach oben: Höchststufe über einen Satz mehr, dann neu beginnen', () => {
  assert.equal(L.advise([], { date: '2026-01-12', sets: 2, piston: '26' }), null);
  const next = (levels, o = {}) => adv('2026-01-19', levels.split('/').length, [['2026-01-12', levels, o.piston ?? '26']], o).next;
  assert.deepEqual(next('8/7/7').levels, [8, 8, 7]);
  assert.deepEqual(next('8/7/7', { step: 0.5 }).levels, [8, 7.5, 7]);
  assert.deepEqual(next('8/8/8').levels, [9, 8, 8]);
  assert.deepEqual(next('9/10/11/11/10/10', { rule: six }).levels, [9, 10, 11, 11, 11, 10]);
  assert.deepEqual(next('9/10/11/11/11/11', { rule: six }).levels, [10, 11, 12, 11, 11, 11]);
  assert.equal(next('12/12'), null);
  assert.deepEqual(next('12/12', { piston: '12' }), { levels: [7, 7], piston: '26' });
  assert.deepEqual(next('12/11', { piston: '12' }), { levels: [12, 12], piston: '12' });
  // Zuletzt weniger als davor: erst einmal halten
  assert.equal(adv('2026-01-19', 1, [['2026-01-12', '7'], ['2026-01-05', '8']]).next, null);
});
test('Einstieg nach der Anleitung, wenn die Satzzahl neu ist', () => {
  const s = adv('2026-01-19', 6, [['2026-01-12', '7/7/7']], { rule: six });
  assert.deepEqual([s.reason, s.next.levels], ['start', [5, 6, 7, 7, 7, 7]]);
  assert.deepEqual(L.startLevels(9, 8, TIMES[8]), Array(8).fill(6));
  assert.deepEqual(L.startLevels(2, 3, TIMES[3]), [1, 1, 1]);
});
test('Vorschlag nach unten: zweimal in Folge weniger', () => {
  const down = adv('2026-01-26', 2, [['2026-01-19', '7/6'], ['2026-01-12', '7/7'], ['2026-01-05', '8/7']]);
  assert.deepEqual([down.reason, down.next.levels], ['less', [6, 5]]);
  // Nur einmal weniger oder in verschiedenen Blöcken: kein Rückschritt
  assert.equal(adv('2026-01-26', 2, [['2026-01-19', '7/6'], ['2026-01-12', '8/7'], ['2026-01-05', '8/7']]).next, null);
  assert.equal(adv('2026-06-08', 2, [['2026-06-01', '7/6'], ['2026-03-02', '7/7'], ['2026-01-05', '8/7']], { days: steady('2026-01-05', '2026-06-08') }).reason, 'up');
});
test('Trainingspause: leichter einsteigen, bis so lange trainiert wurde wie pausiert', () => {
  const at = (date, days = []) => adv(date, 1, [['2026-01-05', '10']], { days });
  assert.equal(at('2026-01-18').pause, 0);
  assert.deepEqual([at('2026-01-19').pause, at('2026-01-19').reason, at('2026-01-19').next.levels], [14, 'pause', [9]]);
  assert.deepEqual(at('2026-03-09').next.levels, [8]); // 63 Tage: 80 % von 88 kg
  // Andere Übungen trainiert: keine Pause
  assert.equal(at('2026-03-09', steady('2026-01-05', '2026-03-09')).pause, 0);
  // Pause vom 5. bis 25. Jänner, danach wieder regelmäßig
  assert.equal(at('2026-02-01', steady('2026-01-25', '2026-02-01')).pause, 20);
  assert.equal(at('2026-02-14', steady('2026-01-25', '2026-02-14')).pause, 0);
  assert.equal(adv('2026-03-09', 1, [['2026-01-05', '1']]).next, null);
});
test('Vorjahr und gleiche Satzzahl', () => {
  const days = steady('2025-01-05', '2026-01-20');
  const y = adv('2026-01-19', 3, [['2026-01-12', '7/7/7'], ['2025-01-20', '9/9/9'], ['2025-01-13', '8/8/8']], { days });
  assert.deepEqual([y.reason, y.next.levels, y.year.date, y.diff], ['up', [8, 7, 7], '2025-01-20', -24]);
  const better = adv('2026-01-19', 3, [['2026-01-12', '9/9/9'], ['2025-01-20', '8/8/8']], { days });
  assert.deepEqual([better.next, better.diff], [{ levels: [10, 9, 9], piston: '26' }, 12]);
  // Im selben Block gerade weniger geworden: nicht antreiben
  assert.equal(adv('2026-01-19', 3, [['2026-01-12', '7/7/7'], ['2026-01-05', '8/8/8'], ['2025-01-20', '9/9/9']], { days }).next, null);
  // Blockwechsel: Maßstab ist das letzte Training mit gleich vielen Sätzen
  const s = adv('2026-01-19', 3, [['2025-12-15', '9/9/9/9'], ['2025-09-01', '6/6/5']], { days });
  assert.deepEqual([s.reason, s.next.levels, s.last.date, s.ref.date], ['sets', [6, 6, 5], '2025-12-15', '2025-09-01']);
});
test('Datum, Wochen und Serie', () => {
  assert.equal(L.parseDate('31.11.2023'), null);
  assert.equal(L.parseDate('1.2.2026'), '2026-02-01');
  assert.equal(L.weekStart('2026-12-27'), '2026-12-21');
  const logs = ['2026-12-07', '2026-12-08', '2026-12-14', '2026-12-15', '2026-12-21'].map((date) => log({ date }));
  assert.equal(L.weekStreak(logs, '2026-12-23', 2), 2);
  assert.equal(L.weekStreak(logs, '2026-12-23', 1), 3);
  assert.equal(L.weekStreak(logs, '2026-12-23', 3), 0);
});
test('CSV: Export und Import ergeben dieselben Daten', () => {
  const l = log({ sets: ['S8', 'S7.5'], notes: '=1+1; "gut"\nweiter', height: '44', isExtra: true });
  const text = L.toCsv([l]);
  assert.ok(!/;=/.test(text));
  const opt = { catalog: cat, user: 'a', isMaster: false, existing: [] };
  const [r] = L.readImport(text, opt).logs;
  assert.deepEqual([r.exerciseId, r.levels, r.height, r.isExtra, r.piston], ['25', [8, 7.5], 44, true, '26']);
  assert.equal(L.readImport(text, { ...opt, existing: [l] }).duplicates, 1);
});
test('CSV: Kurzformat, Fehlerzeilen, fremde Nutzer', () => {
  const text = 'Datum;Nutzer;Übung;Sätze;Extra;Notiz\n01.01.2026;MAX;29;S9.5,S9;Nein;Limit!\n99.01.2026;MAX;29;S9;;\n01.01.2026;MAX;Quatsch;S9;;';
  const r = L.readImport(text, { catalog: cat, user: 'flo', isMaster: false, existing: [] });
  assert.deepEqual([r.logs[0].userId, r.logs[0].levels, r.logs[0].notes], ['flo', [9.5, 9], 'Limit!']);
  assert.deepEqual(r.errors.map((e) => e.line), [3, 4]);
});

test('Halbe und ganze Stufen', () => {
  assert.deepEqual([L.stepLevel(7, 1, 0.5), L.stepLevel(7, 1, 1), L.stepLevel(7.5, 1, 1), L.stepLevel(7.5, -1, 1), L.stepLevel(12, 1, 1), L.stepLevel(1, -1, 1)], [7.5, 8, 8, 7, 12, 1]);
  assert.deepEqual(L.resizeLevels([8, 7], 4), [8, 7, 7, 7]);
  assert.deepEqual(L.resizeLevels([], 2), [5, 5]);
});
test('Power-Index: Last, Satzzahl und Zeiten', () => {
  const l = (n) => log({ sets: Array(n).fill('S7') });
  const kg = L.avgKg(l(4));
  const pi = (n, work, rest) => L.powerIndex(l(n), { work, rest }) / kg;
  assert.ok(Math.abs(pi(4, 50, 80) - 1) < 1e-9);
  assert.ok(pi(4, 60, 80) > 1 && pi(4, 50, 100) < 1 && pi(5, 50, 80) > 1);
  assert.ok(pi(1, 5, 0) < 0.3);
  assert.equal(L.powerIndex(l(4), null), null);
  assert.deepEqual([log({ work: 50, rest: 80 }).work, log({ work: 50 }).work, log({ work: '50', rest: 1 }).work], [50, undefined, undefined]);
});
test('Team-Code: Code, Schreibweise und Link', () => {
  assert.equal(L.parseTeamCode(' abcd-2345 '), 'ABCD2345');
  assert.equal(L.parseTeamCode('https://eisenhornator.web.app/?team=ABCD2345'), 'ABCD2345');
  for (const x of ['', null, 'ABCD234', 'ABCD-2340', '../users']) assert.equal(L.parseTeamCode(x), null);
  assert.equal(L.parseTeamCode(L.showTeamCode('ABCD2345')), 'ABCD2345');
});
test('Kolbenwechsel: Stufe mit ähnlicher Last', () => {
  assert.equal(L.convertLevel(8, '12', '12'), 8);
  for (const [l, a, b] of [[8, '12', '26'], [4, '26', '12'], [1, '26', '12'], [12, '26', '12']]) {
    const x = L.convertLevel(l, a, b, 1);
    assert.ok(Number.isInteger(x) && x >= 1 && x <= 12);
    const d = (n) => Math.abs(L.kgFor(b, n) - L.kgFor(a, l));
    for (let n = 1; n <= 12; n++) assert.ok(d(x) <= d(n) + 1e-9);
  }
});
test('Jahresplan: Kalenderwochen und Blockwechsel', () => {
  assert.deepEqual(isoWeek('2024-12-30'), { year: 2025, week: 1 });
  assert.deepEqual(isoWeek('2027-01-01'), { year: 2026, week: 53 });
  const p = (d) => { const x = planFor(d); return [x.block, x.sets, x.next]; };
  assert.deepEqual(p('2026-06-21'), [5, 4, '2026-06-22']);
  assert.deepEqual(p('2026-06-22'), [6, 6, '2026-07-27']);
  assert.deepEqual(p('2026-10-05'), [9, 8, '2026-11-09']);
  assert.deepEqual(p('2026-12-27'), [10, 4, '2026-12-28']);
  // Am 29.12.2026 so in mike5 abgelesen: 6 Sätze, 60, 26, 37, 100, 14
  assert.deepEqual(p('2026-12-28'), [1, 6, '2027-02-01']);
  assert.deepEqual(planFor('2027-01-01').ex, ['60', '26', '37', '100', '14']);
  assert.deepEqual([planFor('2026-12-28').week, planFor('2026-12-28').blockWeek, planFor('2027-01-04').blockWeek], [53, 1, 2]);
  assert.deepEqual([p('2024-12-29')[0], p('2024-12-30')[0], p('2025-12-28')[0], p('2025-12-29')[0]], [10, 1, 10, 1]);
});
test('Pausenreduzierung ab Woche 4, eigene Zeiten haben Vorrang', () => {
  const at = (d, own) => { const p = planFor(d); const profile = profileFor(p.sets, own); return timesFor(profile, p.blockWeek >= profile?.lateFrom); };
  assert.deepEqual(at('2026-12-28'), { work: 30, rest: 50 });
  assert.deepEqual(at('2027-01-17'), { work: 30, rest: 50 });
  assert.deepEqual(at('2027-01-18'), { work: 30, rest: 40 });
  assert.deepEqual(at('2027-01-31'), { work: 30, rest: 40 });
  assert.deepEqual([at('2027-02-01'), at('2027-02-22')], [{ work: 80, rest: 100 }, { work: 80, rest: 80 }]);
  assert.deepEqual([at('2027-03-08'), at('2027-04-05')], [{ work: 40, rest: 60 }, { work: 40, rest: 60 }]);
  assert.deepEqual([at('2027-04-12'), at('2027-05-10')], [{ work: 20, rest: 10 }, { work: 20, rest: 10 }]);
  assert.deepEqual([at('2027-05-17').rest, at('2027-06-07').rest], [80, 60]);
  assert.equal(at('2027-01-25', { work: 30, rest: 50 }).rest, 40);
  assert.equal(at('2027-01-25', { work: 30, rest: 60 }).rest, 60);
  assert.equal(at('2027-01-25', { work: 30, rest: 50, late: 50 }).rest, 50);
  assert.equal(at('2027-01-25', { work: 30, rest: 50, late: 0 }).rest, 0);
  assert.equal(at('2027-01-25', null), null);
  const early = { work: 30, rest: 50, late: 35, lateFrom: 2 };
  assert.deepEqual([at('2026-12-28', early).rest, at('2027-01-04', early).rest], [50, 35]);
});
test('Eigene Intervalle: Name, Pausenreduzierung, Wochen ab Start', () => {
  const i = ownInterval({ sets: '7', work: '45', rest: '60', late: '35', lateFrom: '3' });
  assert.equal(intervalName(i), '7-45-60');
  assert.deepEqual([i.late, i.lateFrom], [35, 3]);
  assert.equal(ownInterval({ sets: 6, work: 30, rest: 50, late: '' }).late, 50);
  assert.equal(profileFor(6, ownInterval({ sets: 6, work: 30, rest: 50, late: '' })).late, 50);
  assert.deepEqual(['2027-03-15', '2027-03-21', '2027-03-29', '2027-04-05'].map((d) => intervalWeek('2027-03-15', d)), [1, 1, 3, 4]);
});
test('Zusatzübungen: Intervall je Übung, sonst das erste, auf Wunsch keines', () => {
  const list = [extraInterval(EXTRA), extraInterval({ name: ' Arme ', work: '30', rest: '45' })];
  assert.deepEqual([list[0].work, list[0].rest], [40, 90]);
  assert.deepEqual([list[1].name, list[1].work, list[1].rest], ['Arme', 30, 45]);
  assert.equal(pickExtra(list, list[1].id), list[1]);
  assert.equal(pickExtra(list, undefined), list[0]);
  assert.equal(pickExtra(list, 'geloescht'), list[0]);
  assert.equal(pickExtra(list, 'none'), null);
  assert.equal(pickExtra([], undefined), null);
});
test('Jahresplan: jede Übung gehört zum richtigen Bereich', () => {
  for (const b of BLOCKS) b.ex.forEach((id, i) => { if (id) assert.equal(cat.get(id)?.group, PLAN_GROUPS[i], id); });
});

// Nachgebauter Ausschnitt der Antwort von mike5
const mike5 = (o = {}) => JSON.stringify([
  { workoutType: 'day-based', slug: 'einsteiger-workout', workoutComponents: { exercises: [], interval: {} } },
  { workoutType: 'mike5', isCurrentMike5: true, slug: o.slug ?? 'mike5-6-30-50-w1-3', workoutComponents: {
    big5: { exercises: (o.ex ?? [60, 26, 37, 100, 14]).map((n) => [{ exerciseNumber: n, contentHTML: '<b>x</b>' }]),
      interval: { workTime: o.work ?? 30, restTime: o.rest ?? 50, sets: (o.intensity ?? [70, 80, 90, 100, 100, 100]).map((intensity) => ({ intensity })) } },
    assistance: { exercises: [[{ exerciseNumber: 79 }, { exerciseNumber: 90 }], [], [], [], []], interval: o.assist ?? { workTime: 40, restTime: 90, sets: [{ intensity: 80 }, { intensity: 90 }, { intensity: 100 }] } },
    core: { exercises: [[{ exerciseNumber: 13 }], [], [], [], [{ exerciseNumber: 80 }]], interval: { sets: [] } } } }]);
test('mike5: Plan lesen, unbekannter Aufbau ergibt null', () => {
  const p = parsePlan(mike5());
  assert.deepEqual([p.ex, p.sets, p.work, p.rest, p.phase], [['60', '26', '37', '100', '14'], 6, 30, 50, 1]);
  assert.deepEqual([p.intensity, p.extra[0], p.core[0]], [[70, 80, 90, 100, 100, 100], ['79', '90'], ['13']]);
  assert.deepEqual(p.assist, { sets: 3, work: 40, rest: 90, intensity: [80, 90, 100] });
  assert.equal(parsePlan(mike5({ assist: {} })).assist, null);
  assert.equal(parsePlan(mike5({ slug: 'mike5-6-30-40-w4-5' })).phase, 4);
  for (const x of [undefined, '', '{}', '[]', '{"a":{"workoutType":"mike5"}}', mike5({ work: 'x' }), mike5({ intensity: [] }), mike5({ ex: [60, 26] })]) assert.equal(parsePlan(x), null);
});
test('mike5: Assistance und Core richten sich nach der Grundübung', () => {
  const p = parsePlan(mike5());
  assert.deepEqual(extrasFor(p, 0), { assist: ['79', '90'], core: ['13'], times: p.assist });
  assert.deepEqual(extrasFor(p, 4).core, ['80']);
  assert.deepEqual(extrasFor(null, 0), { assist: [], core: [], times: null });
  const at = (id, ...lists) => slotOf({ exerciseId: id, group: cat.get(id).group }, ...lists);
  assert.deepEqual(['60', '26', '37', '100', '14'].map((id) => at(id, p.ex)), [0, 1, 2, 3, 4]);
  assert.deepEqual([at('25', p.ex), at('27', p.ex), at('79', p.ex), at('79', p.ex, ['79'])], [0, 1, null, 0]);
});
test('mike5: abgeglichene Woche gilt genau, Änderungen bleiben für den Block', () => {
  const p = parsePlan(mike5({ ex: [25, 27, 37, 100, 14], intensity: [80, 90, 100, 100], work: 50, rest: 80 }));
  const synced = addSynced(null, p, '2026-12-29');
  assert.deepEqual([mergePlan('2027-01-01', synced).live, mergePlan('2027-01-01', synced).sets], [p, 4]);
  const later = mergePlan('2027-01-05', synced);
  assert.deepEqual([later.live, later.block, later.sets, later.ex[1]], [null, 1, 4, '27']);
  assert.deepEqual([mergePlan('2028-01-05', synced).ex[1], mergePlan('2027-02-02', synced).ex[1]], ['27', '21']);
  assert.equal(mergePlan('2027-12-01', synced).nextSets, 4);
  assert.deepEqual(mergePlan('2027-01-05', undefined).ex, planFor('2027-01-05').ex);
});
test('mike5: Zeiten der Woche mit normaler und verkürzter Pause', () => {
  const known = profileFor(6);
  assert.deepEqual(liveProfile({ work: 30, rest: 50, phase: 1 }, known), { work: 30, rest: 50, late: 40, lateFrom: 4 });
  assert.deepEqual(liveProfile({ work: 30, rest: 40, phase: 4 }, known), { work: 30, rest: 50, late: 40, lateFrom: 4 });
  assert.deepEqual(liveProfile({ work: 45, rest: 60, phase: 1 }, known), { work: 45, rest: 60, late: 60, lateFrom: 4 });
  assert.deepEqual(liveProfile({ work: 45, rest: 60, phase: 4 }, null), { work: 45, rest: 60, late: 60, lateFrom: 4 });
});

// ---------- Lernender Jahresplan ----------
const entry = (date, exerciseId, sets = 6, isExtra = false) => ({ date, exerciseId, group: cat.get(exerciseId).group, isExtra, levels: Array(sets).fill(7) });
// Block 1 vom 28.12.2026 bis 31.1.2027: je Woche die genannten Übungen ab Montag
const block1 = (...ids) => [0, 1, 2, 3, 4].flatMap((w) => ids.map((id, d) => id && entry(L.addDays('2026-12-28', w * 7 + d), id)).filter(Boolean));
const review = (logs, own) => reviewBlock(logs, '2027-01-31', (d) => mergePlan(d, null, own), (l) => l.levels.length);

test('Eigener Plan: geht vor, auch vor mike5, und lässt sich zurücknehmen', () => {
  const base = { ex: BLOCKS[0].ex, sets: 6 };
  let own = editPlan({}, 1, base, 1, '27');
  own = editPlan(own, 1, base, 'sets', 5);
  assert.deepEqual([mergePlan('2027-01-05', null, own).ex[1], mergePlan('2027-01-05', null, own).sets, mergePlan('2027-02-02', null, own).ex[1]], ['27', 5, '21']);
  const synced = addSynced(null, parsePlan(mike5()), '2027-01-05');
  const m = mergePlan('2027-01-05', synced, own);
  assert.deepEqual([m.ex[1], m.base.ex[1], m.live, m.tips.sets], ['27', '26', null, 6]);
  assert.equal(mergePlan('2026-12-01', null, own).nextSets, 5);
  own = editPlan(editPlan(own, 1, base, 1, '26'), 1, base, 'sets', 6);
  assert.deepEqual(own, {});
  assert.deepEqual(cleanPlan({ 1: { ex: { 1: '27', 9: '1', 2: '<b>' }, sets: 99 }, 11: { sets: 4 }, 3: 'x' }), { 1: { ex: { 1: '27' }, sets: null } });
  assert.deepEqual(cleanPlan(null), {});
});
test('Rückblick: höchstens ein Vorschlag, Ersatz vor Satzzahl vor Ausgelassenem', () => {
  const all = review(block1('60', '26', '37', '100', '14'));
  assert.deepEqual([all.block, all.start, all.weeks, all.rows.map((x) => x.done), all.advice], [1, '2026-12-28', 5, [5, 5, 5, 5, 5], null]);
  assert.deepEqual(review(block1('60', '27', '37', '100', null)).advice, { type: 'replace', slot: 1, from: '26', to: '27', times: 5 });
  assert.deepEqual(review(block1('60', null, '37', '100', '14')).advice, { type: 'skipped', slot: 1, from: '26', times: 0 });
  const four = block1('60', '26', '37', '100', '14').map((l) => ({ ...l, levels: [7, 7, 7, 7] }));
  assert.deepEqual(review(four).advice, { type: 'sets', from: 6, to: 4, times: 25, of: 25 });
  // Zusatzübungen und einmaliger Ersatz ändern nichts, zu wenig Training ergibt keinen Rückblick
  assert.equal(review([...block1('60', '26', '37', '100', '14'), entry('2027-01-05', '27', 3, true), entry('2027-01-12', '27')]).advice, null);
  assert.equal(review(block1('60').slice(0, 3)), null);
  // Übernommener Vorschlag kommt nicht wieder
  assert.equal(review(block1('60', '27', '37', '100', '14'), { 1: { ex: { 1: '27' } } }).advice, null);
});
test('Rückblick: füllt fehlende Übungen der Blöcke 7 bis 10', () => {
  const logs = [0, 1, 2].flatMap((w) => [entry(L.addDays('2027-07-26', w * 7), '53', 3), entry(L.addDays('2027-07-27', w * 7), '27', 3)]);
  const x = reviewBlock(logs, '2027-08-28', (d) => mergePlan(d), (l) => l.levels.length);
  assert.deepEqual([x.block, x.advice], [7, { type: 'replace', slot: 1, from: null, to: '27', times: 3 }]);
});
test('Nachholen: nur am Wochenende, nach Wochenziel und Seltenheit', () => {
  const plan = planFor('2027-01-09');
  const week = [entry('2027-01-04', '60'), entry('2027-01-06', '37'), entry('2027-01-07', '100')];
  const before = [entry('2026-12-29', '26')];
  const ids = (logs, d, goal = 5) => catchUp(logs, d, plan, goal).map((x) => x.id);
  assert.deepEqual(ids([...before, ...week], '2027-01-09'), ['14', '26']);
  assert.deepEqual(ids([...before, ...week], '2027-01-10'), ['14']);
  assert.deepEqual(ids([...before, ...week], '2027-01-09', 4), ['14']);
  assert.deepEqual(ids(week, '2027-01-09', 3), []);
  assert.deepEqual(ids(week, '2027-01-08'), []);
  assert.deepEqual(ids(before, '2027-01-09'), []);
  assert.deepEqual(ids([...week, entry('2027-01-09', '14')], '2027-01-09'), ['26']);
  assert.deepEqual(ids([...week, entry('2027-01-10', '14')], '2027-01-10'), []);
});

test('Kraftverlauf: lange Sätze zählen mehr als kurze mit derselben Last', () => {
  const work = { 3: 80, 6: 30 };
  const logs = [
    log({ id: 'c', date: '2026-02-02', sets: Array(6).fill('S7') }),
    log({ id: 'a', date: '2025-11-03', sets: Array(3).fill('S7') }),
    log({ id: 'b', date: '2025-11-10', sets: Array(6).fill('S7') }),
    log({ id: 'x', date: '2025-11-11', piston: '' }), // Kolben unbekannt
    log({ id: 'y', date: '2025-11-12', sets: ['S7', 'S7'] }), // Zeiten unbekannt
  ];
  const s = L.strengthSeries(logs, (l) => work[l.levels.length] ?? null, 30);
  assert.deepEqual(s.map((p) => p.log.id), ['a', 'b', 'c']);
  assert.equal(s[1].kg, 52);
  assert.equal(s[0].raw, 52);
  assert.ok(Math.abs(s[0].kg - 52 * (80 / 30) ** 0.2) < 1e-9);
  const months = L.strengthBy(s, 7);
  assert.deepEqual(months.map((m) => [m.key, m.n, m.date]), [['2025-11', 2, '2025-11-07'], ['2026-02', 1, '2026-02-02']]);
  assert.deepEqual(L.strengthBy(s, 4).map((y) => y.key), ['2025', '2026']);
  assert.deepEqual([L.levelFor('26', 63), L.levelFor('26', 59), L.levelFor('26', 59, 1), L.levelFor('12', 99)], [8, 7.5, 8, 12]);
});
