"""Wandelt das Trainingstagebuch (Excel) in eine CSV für den Import in der App um.

    python tools/excel_zu_csv.py "Eisenhorn Mike5 Training seit 2023.xlsx" NUTZERNAME ausgabe.csv

Schreibt nichts in die Datenbank. Datumsangaben mit offensichtlichem Tippfehler im Jahr
werden anhand der Nachbarzeilen korrigiert und aufgelistet. Benötigt: pip install openpyxl
"""
import csv
import datetime as dt
import re
import sys

import openpyxl


def read_date(value):
    if isinstance(value, dt.datetime):
        return value.date()
    m = re.match(r"(\d{1,2})\.(\d{1,2})\.(\d{4})$", str(value).strip())
    if not m:
        return None
    day, month, year = map(int, m.groups())
    while day > 28:  # z. B. 31.11.
        try:
            return dt.date(max(year, 1), month, day)
        except ValueError:
            day -= 1
    return dt.date(max(year, 1), month, day)


def nearest_year(date, reference):
    """Jahr, mit dem das Datum am nächsten an der Referenz liegt."""
    options = []
    for year in (reference.year - 1, reference.year, reference.year + 1):
        try:
            options.append(date.replace(year=year))
        except ValueError:
            pass
    return min(options, key=lambda d: abs((d - reference).days))


def main(source, user, target):
    ws = openpyxl.load_workbook(source, data_only=True)["Trainingstagebuch"]
    rows, fixes, skipped, date = [], [], [], None
    for line, r in enumerate(ws.iter_rows(min_row=2, values_only=True), 2):
        if r[0]:
            raw = read_date(r[0])
            if raw is None:
                skipped.append((line, f"Datum {r[0]}"))
            else:
                fixed = nearest_year(raw, date) if date else raw
                if str(r[0])[:10] not in (fixed.isoformat(), fixed.strftime("%d.%m.%Y")):
                    fixes.append((line, str(r[0])[:10], fixed.isoformat()))
                date = fixed
        sets = [str(s).strip() for s in r[2:10] if s and re.match(r"S\d", str(s).strip())]
        if not sets:
            continue
        if not r[10] or not date:
            skipped.append((line, "keine Übungsnummer"))
            continue
        extra = str(r[12] or "").strip()
        height = re.search(r"Höhe (\d+)", f"{extra} {r[13] or ''}")
        notes = [t for t in (None if extra in ("", "Zusatzübung") else extra, r[13]) if t]
        rows.append([date.isoformat(), user, int(r[10]), re.sub(r"\D", "", str(r[1])), height.group(1) if height else 0,
                     ",".join(sets), "Ja" if extra == "Zusatzübung" else "Nein", " ".join(str(n).strip() for n in notes)])
    with open(target, "w", encoding="utf-8-sig", newline="") as f:
        out = csv.writer(f, delimiter=";")
        out.writerow(["Datum", "Nutzer", "Übung", "Kolben", "Höhe", "Sätze", "Extra", "Notiz"])
        out.writerows(rows)
    print(f"{len(rows)} Einträge nach {target} geschrieben ({rows[0][0]} bis {rows[-1][0]}).")
    for line, old, new in fixes:
        print(f"  Zeile {line}: {old} -> {new}")
    for line, why in skipped:
        print(f"  Zeile {line} übersprungen: {why}")


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    main(*sys.argv[1:])
