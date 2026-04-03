import time # Neu für Pausen
import pandas as pd
import firebase_admin
from firebase_admin import credentials, firestore
import datetime

if not firebase_admin._apps:
    cred = credentials.Certificate("serviceAccountKey.json")
    firebase_admin.initialize_app(cred)
db = firestore.client()

excel_file = 'Eisenhorn Mike5 Training seit 2023.xlsx'

def clean_and_import_safe():
    print(f"⏳ Starte Quota-sicheren Import...")
    
    col_ref = db.collection('user_logs')

    # 1. LÖSCHEN IN KLEINEN SCHRITTEN
    print("🗑️ Lösche alte Einträge...")
    while True:
        # Wir holen immer nur 50 Dokumente
        docs = col_ref.limit(50).get()
        if len(docs) == 0:
            break
        
        batch = db.batch()
        for doc in docs:
            batch.delete(doc.ref)
        batch.commit()
        print(f"   50 gelöscht...")
        time.sleep(0.5) # Kurze Pause für die Quota

    # 2. EXCEL LADEN
    df = pd.read_excel(excel_file, sheet_name='Trainingstagebuch', header=None)
    
    last_date = None
    log_count = 0

    print("📦 Starte Neu-Import...")
    batch = db.batch()
    
    for i, row in df.iterrows():
        raw_ex = str(row[11]).strip() if pd.notnull(row[11]) else ""
        raw_date = row[0]
        
        # Datum merken
        if pd.notnull(raw_date) and str(raw_date).strip() != "" and "Datum" not in str(raw_date):
            try:
                if isinstance(raw_date, datetime.datetime):
                    last_date = raw_date.strftime('%Y-%m-%d')
                else:
                    last_date = str(raw_date).split(' ')[0]
            except: pass

        if raw_ex and raw_ex not in ["nan", "Übung", ""] and last_date:
            if any(x in raw_ex for x in ["Trainingstage", "Trainingswochen"]):
                continue

            doc_ref = col_ref.document() # Neue ID erzeugen
            
            # Daten-Objekt
            data = {
                'userId': 'mike_admin',
                'date': last_date,
                'exercise': raw_ex,
                'piston': str(row[2]).strip().replace(".0", "") if pd.notnull(row[2]) else "26",
                'sets': [str(row[c]).strip().replace(".0", "") for c in range(3, 11) if pd.notnull(row[c]) and str(row[c]).strip() not in ["0", "nan"]],
                'notes': str(row[13]) if pd.notnull(row[13]) else "",
                'isExtra': "zusatz" in raw_ex.lower(),
                'imported': True,
                'timestamp': firestore.SERVER_TIMESTAMP
            }
            
            batch.set(doc_ref, data)
            log_count += 1

            # Alle 100 Einträge ein Commit (Firestore Batch Limit ist 500)
            if log_count % 100 == 0:
                batch.commit()
                print(f"   {log_count} hochgeladen...")
                batch = db.batch() # Neuer Batch
                time.sleep(1) # Atempause für die Google-Server

    batch.commit() # Rest hochladen
    print(f"🚀 FERTIG! {log_count} Einträge verarbeitet.")

if __name__ == "__main__":
    clean_and_import_safe()