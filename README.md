# Eisenhornator

Trainingstagebuch für das Training am Eisenhorn, angelehnt an das mike5-Konzept: eine Grundübung pro Tag, fünf Trainingstage pro Woche, Intervallwechsel alle fünf Wochen. Privates Projekt, nicht von Eisenhorn.

Live: https://eisenhornator.web.app und https://eisenhornator.fglab.dev (dieselbe App)

## Aufbau

| Pfad | Inhalt |
| --- | --- |
| `public/` | Die App. Kein Build-Schritt, wird unverändert ausgeliefert |
| `public/js/catalog.js` | Übungen mit Nummer, Name und Bereich |
| `public/js/plan.js` | Jahresplan: Satzzahl und Übungen je Block, Zeiten je Satzzahl, Pausenreduzierung, eigene Intervalle |
| `public/js/mike5.js` | Anmeldung bei mike5 und Abruf des Wochenplans, siehe unten |
| `public/js/logic.js` | Kilo-Tabelle, Vergleich, Vorschläge, Auswertung, CSV |
| `public/js/store.js` | Firestore, Anmeldung, Einstellungen |
| `public/js/app.js` | Oberfläche |
| `firestore.rules` | Zugriffsregeln der Datenbank |
| `cloudflare/worker.js` | Reicht eisenhornator.fglab.dev an Firebase durch, siehe unten |
| `tools/excel_zu_csv.py` | Wandelt das Excel-Tagebuch in eine importierbare CSV um |
| `tools/github-einrichten.sh` | Erlaubt GitHub einmalig das Veröffentlichen |
| `archiv/` | Alte Stände und Import-Skripte. Achtung: `import_logs.py` löscht zuerst alle Einträge aller Nutzer |

## Testen

```bash
npm test
```

## Veröffentlichen

Jede Übernahme in `main` geht von selbst live: GitHub testet, veröffentlicht App und Datenbankregeln und prüft danach die Live-Version (`.github/workflows/veroeffentlichen.yml`). Der Stand steht auf GitHub unter „Actions“.

Voraussetzung ist die einmalige Einrichtung in der Google Cloud Shell mit `bash tools/github-einrichten.sh`. Von Hand geht es weiterhin:

```bash
firebase deploy --only hosting,firestore:rules
```

Beides gehört zusammen: Die Regeln lassen nur noch gehashte Passwörter zu, die alte App-Version kann damit keine Konten mehr anlegen.

### Zweite Adresse

eisenhornator.fglab.dev ist ein Cloudflare Worker (`eisenhornator`), der jede Anfrage an eisenhornator.web.app weitergibt. Neue App-Versionen erscheinen dort von selbst. Nur Änderungen an `cloudflare/worker.js` müssen von Hand in Cloudflare übernommen werden. Browser trennen gespeicherte Daten je Adresse: Die Anmeldung in der App und bei mike5 ist auf jeder Adresse einmal nötig, die Trainingseinträge sind dieselben.

## Master-Konto

In der Firebase-Konsole unter Firestore, `users`, dein Nutzername: Feld `role` auf `master` setzen. Aus der App heraus geht das absichtlich nicht.

## Lernender Jahresplan

`plan.js` enthält die Vorgabe. Darüber liegt, was mike5 zuletzt gezeigt hat (nur auf dem Gerät), und darüber die eigenen Änderungen (im Konto, `users/<Name>`, Feld `plan`). Von selbst ändert die App nichts: Am Blockende zeigt sie einen Rückblick mit höchstens einem Vorschlag, am Wochenende bietet sie Ausgelassenes an.

## Abgleich mit mike5

Unter „Mehr“ kann sich jede Person mit dem eigenen mike5-Konto verbinden. Das Passwort geht direkt vom Gerät an eisenhorn.com und wird nicht gespeichert, auf dem Gerät bleibt nur ein Sitzungs-Token. Gelesen wird der laufende Wochenplan mit Big 5, Assistance und Core, geschrieben wird nichts. Assistance bringt ein eigenes Intervall mit, Core hat in mike5 keines (jede Übung einmal, bis nichts mehr geht). Ein selbst gewähltes Intervall einer Zusatzübung geht vor. Welche Assistance- und Core-Übungen die App zeigt, richtet sich nach der gewählten Grundübung, nicht nach dem Wochentag. Der Zugang ist nicht offiziell dokumentiert. Fällt er aus, gilt der Jahresplan aus `plan.js` mit dem zuletzt geladenen Stand.

## Kraftverlauf

Bei jeder Übung im Training und unter „Fortschritt“ zeigt ein Diagramm die Kraft über Monate und Jahre. Weil bei kurzen Sätzen mehr Last geht als bei langen, rechnet die App jede Last auf das laufende Intervall um: `kg × (Arbeitszeit / Arbeitszeit des laufenden Intervalls) ^ 0,2` (`FATIGUE` in `logic.js`). Der Exponent ist aus 388 Grundübungen von 2023 bis 2026 geschätzt und stammt nicht von Eisenhorn. Satzzahl und Pause gehen nicht einzeln ein: Zwei Intervalle mit gleicher Arbeitszeit, aber verschiedener Satzzahl, gelten als gleich schwer. Zusatzübungen ohne gespeicherte Zeit zählen mit 40 s.

## Bekannte Grenze

Die App prüft Passwörter selbst im Browser. Die Datenbank weiß deshalb nicht, wer zugreift: Wer die Schnittstelle kennt, kann Trainingseinträge lesen, ändern und löschen und Passwort-Hashes einzelner Konten abrufen oder überschreiben. Abhilfe schafft nur der Umstieg auf Firebase Authentication.
