// Kleine DOM-Helfer. Texte werden immer als Text eingesetzt, nie als HTML.
export function h(tag, props = {}, ...children) {
  const el = tag === 'svg' || h.svg.has(tag) ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'selected') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c != null && c !== false));
  return el;
}
h.svg = new Set(['path', 'line', 'circle', 'rect', 'polyline', 'g', 'text']);

const ICONS = {
  train: 'M3 9v6M6 6v12M18 6v12M21 9v6M6 12h12',
  history: 'M4 5h16v15H4zM4 10h16M8 3v4M16 3v4',
  progress: 'M4 20V4M4 20h16M8 15l4-5 3 3 5-7',
  team: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-3.6 2.9-6 6.5-6s6.500 2.400 6.500 6M16 4.500a3.500 3.500 0 0 1 0 6M18 14.500c2.200.8 3.500 2.800 3.500 5.500',
  more: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  timer: 'M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 9v4l2.500 2M9 2h6',
  close: 'M6 6l12 12M18 6L6 18',
  edit: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10 11v5M14 11v5',
  plus: 'M12 5v14M5 12h14',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l5 5',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  same: 'M5 12h14',
  play: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM10 8.500v7l6-3.500z',
  open: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  repeat: 'M4 11a8 8 0 0 1 14-4l2 2M20 4v5h-5M20 13a8 8 0 0 1-14 4l-2-2M4 20v-5h5',
};
export const icon = (name) => h('svg', { viewBox: '0 0 24 24', class: 'icon', 'aria-hidden': 'true' }, h('path', { d: ICONS[name] }));

export const button = (label, onclick, cls = 'btn', attrs = {}) => h('button', { type: 'button', class: cls, onclick, ...attrs }, label);
export const iconButton = (name, label, onclick, cls = '') => h('button', { type: 'button', class: `icon-btn ${cls}`, 'aria-label': label, title: label, onclick }, icon(name));

export function toast(text, { error = false, action, onAction } = {}) {
  const el = h('div', { class: `toast${error ? ' toast-error' : ''}` }, h('span', {}, text),
    action && button(action, () => { el.remove(); onAction(); }, 'toast-action'));
  const box = document.getElementById('toasts');
  box.replaceChildren(el); // immer nur die neueste Meldung
  // Als Popover erneut öffnen, damit die Meldung auch über einem Dialog liegt
  if (box.showPopover) { box.popover = 'manual'; if (box.matches(':popover-open')) box.hidePopover(); box.showPopover(); }
  setTimeout(() => el.remove(), action || error ? 8000 : 4000);
}

export function dialog(title, content, { wide = false, onclose } = {}) {
  const el = h('dialog', { class: `dialog${wide ? ' dialog-wide' : ''}`, 'aria-label': title });
  const close = () => el.close();
  el.append(h('div', { class: 'dialog-head' }, h('h2', {}, title), iconButton('close', 'Schließen', close)),
    h('div', { class: 'dialog-body' }, content));
  el.addEventListener('close', () => { el.remove(); onclose?.(); });
  el.addEventListener('click', (e) => { if (e.target === el) close(); });
  document.body.append(el);
  el.showModal();
  return { el, close };
}

export function confirmDialog(title, text, yes, cls = 'btn btn-danger') {
  return new Promise((resolve) => {
    let ok = false;
    const d = dialog(title, [h('p', {}, text), h('div', { class: 'row end' },
      button('Abbrechen', () => d.close(), 'btn'),
      button(yes, () => { ok = true; d.close(); }, cls))], { onclose: () => resolve(ok) });
  });
}

// Sperrt den Knopf, solange die Aktion läuft (keine doppelten Einträge) und zeigt Fehler an.
export async function busy(btn, fn) {
  if (btn.disabled) return;
  btn.disabled = true;
  try { await fn(); } catch (e) {
    toast(e.name === 'UserError' || e.constructor.name === 'UserError' ? e.message : explain(e), { error: true });
  } finally { btn.disabled = false; }
}
export function explain(e) {
  console.error(e);
  if (e.code === 'permission-denied') return 'Die Datenbank hat das abgelehnt. Prüfe deine Angaben.';
  if (e.code === 'unavailable' || !navigator.onLine) return 'Keine Verbindung. Versuch es mit Internet noch einmal.';
  if (e.code === 'resource-exhausted') return 'Das Tageslimit der Datenbank ist erreicht. Morgen geht es weiter.';
  return `Das hat nicht geklappt (${e.message}).`;
}
