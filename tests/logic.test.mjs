import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../public/js/logic.js';
import { planFor, isoWeek, BLOCKS, PLAN_GROUPS, profileFor, timesFor, ownInterval, intervalName, intervalWeek, EXTRA, extraInterval, pickExtra } from '../public/js/plan.js';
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
test('Steigerung nach zwei gleichen Trainings', () => {
  assert.deepEqual(L.suggest([log({ sets: ['S8', 'S7'] }), log({ sets: ['S8', 'S7'] })]).next, [8.5, 7.5]);
  assert.equal(L.suggest([log({ sets: ['S8'] }), log({ sets: ['S7'] })]).next, null);
  assert.equal(L.suggest([log({ sets: ['S12'] }), log({ sets: ['S12'] })]).next, null);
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
  assert.deepEqual(L.suggest([log({ sets: ['S8', 'S7'] }), log({ sets: ['S8', 'S7'] })], 1).next, [9, 8]);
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
  assert.deepEqual(p('2026-12-23'), [10, 4, '2027-01-04']);
  assert.deepEqual(p('2027-01-04'), [1, 6, '2027-02-08']);
});
test('Pausenreduzierung ab Woche 4, eigene Zeiten haben Vorrang', () => {
  const at = (d, own) => { const p = planFor(d); const profile = profileFor(p.sets, own); return timesFor(profile, p.blockWeek >= profile?.lateFrom); };
  assert.deepEqual(at('2027-01-04'), { work: 30, rest: 50 });
  assert.deepEqual(at('2027-01-24'), { work: 30, rest: 50 });
  assert.deepEqual(at('2027-01-25'), { work: 30, rest: 40 });
  assert.deepEqual(at('2027-02-07'), { work: 30, rest: 40 });
  assert.equal(at('2027-02-08'), null);
  assert.deepEqual([at('2027-04-19'), at('2027-05-17')], [{ work: 20, rest: 10 }, { work: 20, rest: 10 }]);
  assert.equal(at('2026-12-23').rest, 80);
  assert.equal(at('2027-01-25', { work: 30, rest: 50 }).rest, 40);
  assert.equal(at('2027-01-25', { work: 30, rest: 60 }).rest, 60);
  assert.equal(at('2027-01-25', { work: 30, rest: 50, late: 50 }).rest, 50);
  assert.equal(at('2027-01-25', { work: 30, rest: 50, late: 0 }).rest, 0);
  assert.equal(at('2027-01-25', null), null);
  const early = { work: 30, rest: 50, late: 35, lateFrom: 2 };
  assert.deepEqual([at('2027-01-04', early).rest, at('2027-01-11', early).rest], [50, 35]);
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
