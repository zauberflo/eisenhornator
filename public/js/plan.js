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

// Arbeits- und Pausenzeit je Satzzahl in Sekunden. Öffentlich belegt ist nur 4 × 50/80.
// Fehlende Zeiten trägt jede Person einmal in der App ein, oder hier für alle.
export const TIMES = { 3: null, 4: { work: 50, rest: 80 }, 5: null, 6: null, 8: null };

export function isoWeek(iso) {
  const thursday = fromIso(addDays(weekStart(iso), 3));
  const year = thursday.getFullYear();
  const dayOfYear = Math.round((Date.UTC(year, thursday.getMonth(), thursday.getDate()) - Date.UTC(year, 0, 1)) / 864e5);
  return { year, week: Math.floor(dayOfYear / 7) + 1 };
}

export function planFor(iso) {
  const { year, week } = isoWeek(iso);
  const index = Math.min(BLOCKS.length - 1, Math.floor((week - 1) / 5));
  // Block 10 läuft bis zum Jahresende weiter (KW 51 bis 53)
  const next = index === BLOCKS.length - 1 ? weekStart(isoDate(new Date(year + 1, 0, 4)))
    : addDays(weekStart(isoDate(new Date(year, 0, 4))), (index + 1) * 35);
  return { ...BLOCKS[index], block: index + 1, week, next, nextSets: BLOCKS[(index + 1) % BLOCKS.length].sets };
}
