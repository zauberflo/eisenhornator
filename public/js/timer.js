// Intervall-Timer. Rechnet mit der Uhrzeit statt Ticks, damit er auch nach einem
// gesperrten Bildschirm stimmt.
import { h, button, dialog } from './ui.js';

const LEAD = 10;
const INFO = 10; // Sekunden vor jedem Beginn und Ende
let audio;

// Muss aus einem Tippen heraus laufen, sonst bleibt der Ton auf dem iPhone gesperrt.
// "playback" klingt auch im Stummmodus, unterbricht dort aber laufende Musik.
export function unlockSound(loud) {
  try {
    if (navigator.audioSession) navigator.audioSession.type = loud ? 'playback' : 'ambient';
    audio ??= new AudioContext();
    audio.resume();
  } catch { audio = null; }
}

function beep(freq, ms = 150, delay = 0) {
  if (!audio) return;
  const at = audio.currentTime + delay / 1000;
  const end = at + ms / 1000;
  const o = audio.createOscillator();
  const g = audio.createGain();
  o.type = 'triangle';
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(0.7, at + 0.01);
  g.gain.setValueAtTime(0.7, Math.max(at + 0.01, end - 0.08));
  g.gain.exponentialRampToValueAtTime(0.0001, end);
  o.connect(g).connect(audio.destination);
  o.start(at);
  o.stop(end);
}

const SOUND = {
  info: () => { beep(660, 140); beep(880, 200, 180); navigator.vibrate?.([80, 60, 80]); },
  pip: () => beep(880, 130),
  work: () => { beep(1319, 600); navigator.vibrate?.(300); },
  rest: () => { beep(587, 600); navigator.vibrate?.([100, 80, 100]); },
  done: () => { beep(880, 250); beep(1175, 250, 250); beep(1568, 600, 500); navigator.vibrate?.([200, 100, 400]); },
};

// Hörprobe: Infosignal, drei Pieptöne, Start
export function testSound(loud) {
  unlockSound(loud);
  SOUND.info();
  [1000, 2000, 3000].forEach((d) => beep(880, 130, d));
  beep(1319, 600, 4000);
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

export function openTimer(interval, title, loud = true) {
  unlockSound(loud);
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
      if (current !== i) SOUND.done();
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
      SOUND[p.kind === 'lead' ? 'info' : p.kind]();
    } else if (left !== lastSecond && !pausedAt) {
      if (left <= 3) SOUND.pip();
      else if (left <= INFO && lastSecond > INFO) SOUND.info();
    }
    lastSecond = left;
    clock.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  }
  const loop = setInterval(tick, 200);
  const wake = async () => { try { if (document.visibilityState !== 'visible') return; audio?.resume(); lock = await navigator.wakeLock?.request('screen'); } catch { /* nicht verfügbar */ } };
  document.addEventListener('visibilitychange', wake);
  wake();
  tick();
  dialog(title, box, { onclose: () => { clearInterval(loop); document.removeEventListener('visibilitychange', wake); lock?.release?.(); setTimeout(() => { if (!document.querySelector('.timer')) audio?.suspend(); }, 1500); } });
}
