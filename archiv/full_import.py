import pandas as pd
import firebase_admin
from firebase_admin import credentials, firestore
import datetime

if not firebase_admin._apps:
    cred = credentials.Certificate("serviceAccountKey.json")
    firebase_admin.initialize_app(cred)
db = firestore.client()

excel_file = 'Eisenhorn Mike5 Training seit 2023.xlsx'

def run_full_import():
    print("🗑️ Lösche alte Logs in Firestore...")
    docs = db.collection('user_logs').where('imported', '==', True).stream()
    for doc in docs:
        doc.reference.delete()
    print("✅ Bereinigung abgeschlossen.")

    print(f"⏳ Starte Detail-Import aus {excel_file}...")
    df = pd.read_excel(excel_file, sheet_name='Trainingstagebuch', header=None)
    
    last_date = None
    log_count = 0

    for i, row in df.iterrows():
        # Spalten-Mapping basierend auf deiner Datei:
        # 0: Datum, 2-9: S1-S8, 11: Übung, 12: Anmerkung/Zusatz
        raw_date = row[0]
        raw_ex = str(row[11]).strip() if pd.notnull(row[11]) else ""
        raw_note = str(row[12]).strip() if pd.notnull(row[12]) else ""

        # Datum merken
        if pd.notnull(raw_date) and "Datum" not in str(raw_date):
            if isinstance(raw_date, datetime.datetime):
                last_date = raw_date.strftime('%Y-%m-%d')
            else:
                last_date = str(raw_date).split(' ')[0]

        if raw_ex and raw_ex not in ["nan", "Übung", "Trainingstage"] and last_date:
            # Sätze S1 bis S8 sammeln (Spalten Index 2 bis 9)
            sets = []
            for col_idx in range(2, 10):
                val = str(row[col_idx]).strip()
                if val and val not in ["nan", "0", "None", ""]:
                    sets.append(val)
            
            if sets or raw_note:
                db.collection('user_logs').add({
                    'userId': 'mike_admin',
                    'date': last_date,
                    'exercise': raw_ex,
                    'sets': sets,
                    'notes': raw_note if raw_note != "nan" else "",
                    'imported': True,
                    'timestamp': firestore.SERVER_TIMESTAMP
                })
                log_count += 1
                if log_count % 50 == 0: print(f"✅ {log_count} Übungen importiert...")

    print(f"\n🚀 FERTIG! {log_count} detaillierte Einträge sind jetzt in Firestore.")

if __name__ == "__main__":
    run_full_import()