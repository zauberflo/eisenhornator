import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../public/js/logic.js';
import { EXERCISES, GROUPS } from '../public/js/catalog.js';

const cat = L.createCatalog();
const log = (o) => L.normalizeLog({ id: String(Math.random()), userId: 'a', piston: '26', sets: ['S7'], exercise: '25: X', date: '2026-01-05', ...o }, cat);

test('Katalog: eindeutige Nummern, gültige Bereiche', () => {
  assert.equal(new Set(EXERCISES.map((e) => e.id)).size, EXERCISES.length);
  assert.equal(EXERCISES.length, 128);
  for (const e of EXERCISES) assert.ok(GROUPS[e.group], e.id);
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
  assert.deepEqual(L.cycleInfo('2026-12-01', '2026-12-08'), { week: 2, due: false, end: '2027-01-05' });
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
