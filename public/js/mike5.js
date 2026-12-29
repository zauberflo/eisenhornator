// Abgleich mit mike5, der Trainings-App von Eisenhorn. Der Zugang ist nicht offiziell
// dokumentiert: Es sind dieselben Schritte, die die mike5-Web-App macht (Stand 29.12.2026).
// Stellt Eisenhorn etwas um, schlägt nur der Abgleich fehl, der Jahresplan der App gilt weiter.
//
// Das Passwort geht direkt vom Gerät an eisenhorn.com und wird nirgends gespeichert. Auf dem
// Gerät bleibt nur das Sitzungs-Token. Gelesen wird der Wochenplan, geschrieben wird nichts.
import { parsePlan } from './plan.js';

const KEY = 'AIzaSyA4bfz58lxBEDj6ZOUiYBWaIZzNg58B1fQ'; // öffentlicher Schlüssel der mike5-Web-App
const PLAN = 'https://firestore.googleapis.com/v1/projects/eisenhorn-auth/databases/(default)/documents/workouts/wordpress-data-de';

export class Mike5Error extends Error {
  constructor(message, relogin = false) { super(message); this.name = 'UserError'; this.relogin = relogin; }
}

async function request(url, options) {
  let res;
  try { res = await fetch(url, { ...options, signal: AbortSignal.timeout(15000), credentials: 'omit', referrerPolicy: 'strict-origin-when-cross-origin' }); } catch {
    throw new Mike5Error('mike5 ist gerade nicht erreichbar. Versuch es später noch einmal.');
  }
  return { status: res.status, ok: res.ok, data: await res.json().catch(() => ({})) };
}
const json = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const changed = () => new Mike5Error('mike5 antwortet anders als erwartet. Der Abgleich geht erst nach einer Anpassung der App wieder.');

// Meldet an und liefert das Sitzungs-Token zum Aufbewahren
export async function connect(email, password) {
  const login = await request('https://eisenhorn.com/api/auth/login-m5/', json({ email: email.trim(), password, rememberMe: true }));
  if (login.status === 429) throw new Mike5Error('Zu viele Versuche. Warte ein paar Minuten.');
  if (login.status >= 500) throw new Mike5Error('mike5 ist gerade gestört. Versuch es später noch einmal.');
  if (!login.ok || !login.data.success) throw new Mike5Error('mike5 hat die Anmeldung abgelehnt. Prüfe E-Mail und Passwort.');
  if (!login.data.token) throw changed();
  const { ok, data } = await request(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${KEY}`, json({ token: login.data.token, returnSecureToken: true }));
  if (!ok || !data.refreshToken) throw changed();
  return data.refreshToken;
}

// Holt den Wochenplan. Liefert ihn mit dem Token für das nächste Mal.
export async function fetchPlan(refreshToken) {
  const session = await request(`https://securetoken.googleapis.com/v1/token?key=${KEY}`, {
    method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken }),
  });
  if (session.status === 400 || session.status === 401) throw new Mike5Error('Die Anmeldung bei mike5 ist abgelaufen. Verbinde dich unter „Mehr“ neu.', true);
  if (!session.ok || !session.data.id_token) throw new Mike5Error('mike5 ist gerade nicht erreichbar. Versuch es später noch einmal.');
  const doc = await request(PLAN, { headers: { Authorization: `Bearer ${session.data.id_token}` } });
  if (doc.status === 403) throw new Mike5Error('mike5 gibt den Plan nicht frei. Ist deine Mitgliedschaft aktiv?');
  if (!doc.ok && doc.status !== 404) throw new Mike5Error('mike5 ist gerade nicht erreichbar. Versuch es später noch einmal.');
  const plan = parsePlan(doc.data.fields?.data?.stringValue);
  if (!plan) throw changed();
  return { plan, token: session.data.refresh_token ?? refreshToken };
}
