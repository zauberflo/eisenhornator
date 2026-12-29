// Datenzugriff: Firestore, Anmeldung und lokale Einstellungen.
/* global firebase */
import { normalizeLog, createCatalog, exerciseLabel, byNewest, validTimes, CODE_CHARS } from './logic.js';

firebase.initializeApp({
  apiKey: 'AIzaSyBR8eJNNC-iEOpmRzvfz4yiOTLxKl5BqtU',
  authDomain: 'eisenhornator.firebaseapp.com',
  projectId: 'eisenhornator',
  storageBucket: 'eisenhornator.firebasestorage.app',
  messagingSenderId: '954192549991',
  appId: '1:954192549991:web:e8ae2c57dc9f1124235cc2',
});
const db = firebase.firestore();
const emulator = location.hostname === 'localhost' && new URLSearchParams(location.search).get('emulator');
if (emulator) db.useEmulator('127.0.0.1', Number(emulator));
// Einträge bleiben offline verfügbar und werden später übertragen
const ready = db.enablePersistence({ synchronizeTabs: true }).catch(() => {});

const users = db.collection('users');
const teams = db.collection('teams');
const logsRef = db.collection('user_logs');
const { FieldValue } = firebase.firestore;

export const local = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Speicher voll oder gesperrt */ } },
  remove(key) { localStorage.removeItem(key); },
};

// ---------- Passwörter ----------
const ITERATIONS = 310000;
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));

async function hash(text, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(text), 'PBKDF2', false, ['deriveBits']);
  const saltBytes = Uint8Array.from(atob(salt), (c) => c.charCodeAt(0));
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations }, key, 256));
}
async function credentials(pw, secret) {
  const pwSalt = b64(crypto.getRandomValues(new Uint8Array(16)));
  const out = { pwSalt, pwIter: ITERATIONS, pwHash: await hash(pw, pwSalt, ITERATIONS) };
  if (secret) out.secretHash = await hash(secret, pwSalt, ITERATIONS);
  return out;
}
async function matches(data, field, legacyField, value) {
  if (data[field]) return data[field] === await hash(value, data.pwSalt, data.pwIter);
  return data[legacyField] != null && String(data[legacyField]) === value;
}
// Ersetzt Klartext-Passwörter alter Konten durch Hashes
async function upgrade(name, data) {
  if (data.password == null && data.secret == null) return;
  const c = await credentials(String(data.password), data.secret == null ? '' : String(data.secret));
  await users.doc(name).update({ ...c, password: FieldValue.delete(), secret: FieldValue.delete() });
}

export class UserError extends Error {}
const cleanName = (s) => s.trim().toLowerCase();
const cleanSecret = (s) => s.trim().toLowerCase();

async function fetchUser(name) {
  if (!name || name.includes('/') || /^\.{1,2}$|^__/.test(name)) throw new UserError('Dieser Name ist nicht möglich.');
  await ready;
  return users.doc(name).get();
}

export async function login(rawName, rawPw) {
  const name = cleanName(rawName);
  const pw = rawPw.trim();
  const doc = await fetchUser(name);
  if (!doc.exists || !(await matches(doc.data(), 'pwHash', 'password', pw))) {
    throw new UserError('Name oder Passwort stimmt nicht.');
  }
  await upgrade(name, doc.data()).catch(() => {}); // Anmeldung gelingt auch, wenn das Umstellen scheitert
  return name;
}

export async function register(rawName, rawPw, rawSecret) {
  const name = cleanName(rawName);
  if (!/^[\p{L}\p{N} ._-]{2,30}$/u.test(name)) throw new UserError('Der Name braucht 2 bis 30 Buchstaben oder Ziffern.');
  if (rawPw.trim().length < 6) throw new UserError('Das Passwort braucht mindestens 6 Zeichen.');
  if (!cleanSecret(rawSecret)) throw new UserError('Lege ein Sicherheitswort fest. Damit setzt du dein Passwort zurück.');
  const creds = await credentials(rawPw.trim(), cleanSecret(rawSecret));
  await ready;
  await db.runTransaction(async (t) => {
    if ((await t.get(users.doc(name))).exists) throw new UserError('Dieser Name ist schon vergeben.');
    t.set(users.doc(name), { ...creds, role: 'user', created: new Date().toISOString() });
  });
  return name;
}

export async function resetPassword(rawName, rawPw, rawSecret) {
  const name = cleanName(rawName);
  if (rawPw.trim().length < 6) throw new UserError('Das neue Passwort braucht mindestens 6 Zeichen.');
  const secret = cleanSecret(rawSecret);
  const doc = await fetchUser(name);
  if (!doc.exists || !secret || !(await matches(doc.data(), 'secretHash', 'secret', secret))) {
    throw new UserError('Name oder Sicherheitswort stimmt nicht.');
  }
  await users.doc(name).update({
    ...(await credentials(rawPw.trim(), secret)), password: FieldValue.delete(), secret: FieldValue.delete(),
  });
  return name;
}

export const session = {
  get user() { return localStorage.getItem('eh_user'); },
  start(name) { localStorage.setItem('eh_user', name); localStorage.removeItem('eh_role'); },
  end() { localStorage.removeItem('eh_user'); localStorage.removeItem('eh_role'); },
};

// Die Rolle kommt immer aus der Datenbank, nie aus dem Browserspeicher.
export async function loadAccount(name) {
  const doc = await fetchUser(name);
  if (!doc.exists) return null;
  upgrade(name, doc.data()).catch(() => {});
  return { name, isMaster: doc.data().role === 'master', teamCode: doc.data().team ?? null, plan: doc.data().plan ?? null };
}

// Eigene Änderungen am Jahresplan, damit sie auf allen Geräten gelten
export const savePlan = (name, plan) => settle(users.doc(name).update({ plan }));

export async function userExists(rawName) {
  return (await fetchUser(cleanName(rawName))).exists;
}

// ---------- Team ----------
// Ein Team ist ein Dokument mit Mitgliederliste. Wer den Code kennt, kann beitreten. Eine
// Liste aller Teams gibt es nicht. Transaktionen, damit nichts halb gespeichert bleibt.
export async function loadTeam(code) {
  await ready;
  const doc = await teams.doc(code).get();
  return doc.exists ? doc.data().members.map(String) : null;
}
const MAX_TEAM = 30;
const checkSize = (members) => { if (members.length > MAX_TEAM) throw new UserError(`Ein Team kann höchstens ${MAX_TEAM} Mitglieder haben.`); return members; };

export async function createTeam(name, members) {
  await ready;
  const code = Array.from(crypto.getRandomValues(new Uint32Array(8)), (n) => CODE_CHARS[n % CODE_CHARS.length]).join('');
  await db.runTransaction(async (t) => {
    if ((await t.get(teams.doc(code))).exists) throw new UserError('Versuch es bitte noch einmal.');
    t.set(teams.doc(code), { members: checkSize([...new Set([name, ...members])]), created: new Date().toISOString() });
    t.update(users.doc(name), { team: code });
  });
  return code;
}
export async function joinTeam(code, name, oldCode) {
  await ready;
  return db.runTransaction(async (t) => {
    const doc = await t.get(teams.doc(code));
    const old = oldCode && oldCode !== code ? await t.get(teams.doc(oldCode)) : null;
    if (!doc.exists) throw new UserError('Dieses Team gibt es nicht. Prüfe den Code.');
    const members = checkSize([...new Set([...doc.data().members, name])]);
    t.update(teams.doc(code), { members });
    if (old?.exists) t.update(teams.doc(oldCode), { members: old.data().members.filter((m) => m !== name) });
    t.update(users.doc(name), { team: code });
    return members;
  });
}
export async function changeTeam(code, change) {
  await ready;
  return db.runTransaction(async (t) => {
    const doc = await t.get(teams.doc(code));
    if (!doc.exists) throw new UserError('Dieses Team gibt es nicht mehr.');
    const members = checkSize(change(doc.data().members));
    t.update(teams.doc(code), { members });
    return members;
  });
}
export async function leaveTeam(code, name) {
  await changeTeam(code, (m) => m.filter((x) => x !== name));
  await users.doc(name).update({ team: FieldValue.delete() });
}

// ---------- Übungen und Einträge ----------
export async function loadCatalog() {
  const WEEK = 7 * 864e5;
  let cache = local.get('eh_extra_exercises', null);
  if (!cache || Date.now() - cache.at > WEEK) {
    try {
      const snap = await db.collection('exercises').get();
      const known = createCatalog();
      const list = snap.docs.map((d) => ({ id: d.id, name: d.data().name }))
        .filter((e) => /^\d+$/.test(e.id) && typeof e.name === 'string' && !known.get(e.id));
      cache = { at: Date.now(), list };
      if (!snap.metadata.fromCache) local.set('eh_extra_exercises', cache);
    } catch { cache = cache ?? { list: [] }; }
  }
  return createCatalog(cache.list);
}

export async function loadLogs({ isMaster, names, catalog }) {
  await ready;
  let docs;
  if (isMaster) docs = (await logsRef.get()).docs;
  else {
    const unique = [...new Set(names.map(cleanName))];
    const chunks = [];
    for (let i = 0; i < unique.length; i += 10) chunks.push(unique.slice(i, i + 10));
    docs = (await Promise.all(chunks.map((c) => logsRef.where('userId', 'in', c).get()))).flatMap((s) => s.docs);
  }
  return docs.map((d) => normalizeLog({ ...d.data({ serverTimestamps: 'estimate' }), id: d.id }, catalog)).sort(byNewest);
}

const toDoc = (l) => ({
  userId: l.userId, date: l.date, exerciseId: l.exerciseId ?? '', exercise: exerciseLabel(l),
  piston: l.piston, height: String(l.height ?? 0), sets: l.levels.map((n) => `S${n}`),
  isExtra: l.isExtra, notes: l.notes, ...validTimes(l),
});

// Ohne Netz bestätigt Firestore nie. Der Eintrag liegt dann schon in der lokalen
// Warteschlange, deshalb nach kurzer Zeit "queued" melden statt endlos zu warten.
const settle = (promise) => Promise.race([
  promise.then(() => 'saved'),
  new Promise((r) => { setTimeout(() => r('queued'), navigator.onLine ? 8000 : 300); }),
]);

async function inBatches(items, apply) {
  const jobs = [];
  for (let i = 0; i < items.length; i += 400) {
    const batch = db.batch();
    items.slice(i, i + 400).forEach((item) => apply(batch, item));
    jobs.push(batch.commit());
  }
  return settle(Promise.all(jobs));
}

export async function addLogs(logs) {
  const withIds = logs.map((l, i) => ({ ...l, id: logsRef.doc().id, created: Date.now() + i }));
  const state = await inBatches(withIds, (b, l) => b.set(logsRef.doc(l.id), {
    ...toDoc(l), createdAt: firebase.firestore.Timestamp.fromMillis(l.created),
  }));
  return { logs: withIds, state };
}
export const updateLog = (l) => settle(logsRef.doc(l.id).update(toDoc(l)));
export const deleteLogs = (ids) => inBatches(ids, (b, id) => b.delete(logsRef.doc(id)));
export const restoreLog = (l) => settle(logsRef.doc(l.id).set({
  ...toDoc(l), piston: l.piston ?? '26', createdAt: firebase.firestore.Timestamp.fromMillis(l.created || Date.now()),
}));
