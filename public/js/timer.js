// Intervall-Timer. Rechnet mit der Uhrzeit statt Ticks, damit er auch nach einem
// gesperrten Bildschirm stimmt.
import { h, button, dialog } from './ui.js';

const LEAD = 10;
let audio;
function beep(freq, ms = 150) {
  if (!audio) return;
  const o = audio.createOscillator();
  const g = audio.createGain();
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.25, audio.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + ms / 1000);
  o.connect(g).connect(audio.destination);
  o.start();
  o.stop(audio.currentTime + ms / 1000);
}

export function phases({ sets, work, rest }) {
  const list = [{ kind: 'lead', set: 1, len: LEAD }];
  for (let i = 1; i <= sets; i++) {
    list.push({ kind: 'work', set: i, len: work });
    if (i < sets && rest > 0) list.push({ kind: 'rest', set: i + 1, len: rest });
  }
  return list;
}

const LABEL = { lead: 'Bereit machen', work: 'Arbeit', rest: 'Pause' };

export function openTimer(interval, title) {
  try { audio ??= new AudioContext(); audio.resume(); } catch { audio = null; }
  const list = phases(interval);
  const total = list.reduce((s, p) => s + p.len, 0);
  let startedAt = Date.now();
  let pausedAt = null;
  let current = -1;
  let lastSecond = null;
  let lock = null;

  const phase = h('p', { class: 'timer-phase' });
  const clock = h('p', { class: 'timer-clock', role: 'timer' });
  const setInfo = h('p', { class: 'timer-set' });
  const dots = h('div', { class: 'timer-dots', 'aria-hidden': 'true' }, Array.from({ length: interval.sets }, () => h('i')));
  const toggle = button('Pause', () => {
    if (pausedAt) { startedAt += Date.now() - pausedAt; pausedAt = null; toggle.textContent = 'Pause'; }
    else { pausedAt = Date.now(); toggle.textContent = 'Weiter'; }
  }, 'btn btn-primary');
  const skip = button('Überspringen', () => {
    if (current >= list.length) return;
    const end = list.slice(0, current + 1).reduce((s, p) => s + p.len, 0);
    startedAt = (pausedAt ?? Date.now()) - end * 1000;
    tick();
  });

  const box = h('div', { class: 'timer' }, phase, clock, setInfo, dots, h('div', { class: 'row center' }, toggle, skip));

  function tick() {
    const t = ((pausedAt ?? Date.now()) - startedAt) / 1000;
    let acc = 0;
    let i = 0;
    while (i < list.length && t >= acc + list[i].len) { acc += list[i].len; i++; }
    if (i >= list.length) {
      if (current !== i) { beep(880, 250); setTimeout(() => beep(1175, 500), 250); navigator.vibrate?.([200, 100, 400]); }
      current = i;
      clearInterval(loop);
      box.dataset.kind = 'done';
      phase.textContent = 'Geschafft';
      clock.textContent = '0:00';
      setInfo.textContent = `${interval.sets} ${interval.sets === 1 ? 'Satz' : 'Sätze'} in ${Math.floor((total - LEAD) / 60)}:${String((total - LEAD) % 60).padStart(2, '0')} Minuten`;
      dots.querySelectorAll('i').forEach((d) => { d.className = 'on'; });
      toggle.hidden = skip.hidden = true;
      return;
    }
    const p = list[i];
    const left = Math.ceil(acc + p.len - t);
    if (i !== current) {
      current = i;
      box.dataset.kind = p.kind;
      phase.textContent = LABEL[p.kind];
      setInfo.textContent = p.kind === 'rest' ? `Als Nächstes Satz ${p.set} von ${interval.sets}` : `Satz ${p.set} von ${interval.sets}`;
      dots.querySelectorAll('i').forEach((d, n) => { d.className = n + 1 < p.set ? 'on' : n + 1 === p.set && p.kind === 'work' ? 'now' : ''; });
      if (i > 0) { beep(p.kind === 'work' ? 1175 : 587, 400); navigator.vibrate?.(p.kind === 'work' ? 300 : [100, 80, 100]); }
    } else if (left !== lastSecond && left <= 3 && !pausedAt) beep(784, 100);
    lastSecond = left;
    clock.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  }
  const loop = setInterval(tick, 200);
  const wake = async () => { try { if (document.visibilityState === 'visible') lock = await navigator.wakeLock?.request('screen'); } catch { /* nicht verfügbar */ } };
  document.addEventListener('visibilitychange', wake);
  wake();
  tick();
  dialog(title, box, { onclose: () => { clearInterval(loop); document.removeEventListener('visibilitychange', wake); lock?.release?.(); } });
}
