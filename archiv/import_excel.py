import pandas as pd
import firebase_admin
from firebase_admin import credentials, firestore
import datetime

# 1. Firebase Initialisierung
cred = credentials.Certificate("serviceAccountKey.json")
firebase_admin.initialize_app(cred)
db = firestore.client()

excel_file = 'Eisenhorn Mike5 Training seit 2023.xlsx'

def get_clean_df(sheet_name):
    """Findet die Header-Zeile automatisch und bereinigt den DataFrame."""
    try:
        df_raw = pd.read_excel(excel_file, sheet_name=sheet_name)
        header_row_index = None
        for i, row in df_raw.iterrows():
            row_str = " ".join([str(val) for val in row.values])
            if "Übung" in row_str:
                header_row_index = i
                break
        
        if header_row_index is not None:
            df = pd.read_excel(excel_file, sheet_name=sheet_name, skiprows=header_row_index + 1)
            df.columns = [str(c).strip() for c in df_raw.iloc[header_row_index]]
            return df
    except Exception as e:
        print(f"Fehler beim Lesen von {sheet_name}: {e}")
    return None

def run_import():
    print(f"🚀 Starte Eisenhornator Import aus {excel_file}...")

    # --- 1. ÜBUNGEN IMPORTIEREN ---
    df_ex = get_clean_df('Übungen')
    if df_ex is not None:
        col_name = [c for c in df_ex.columns if 'Übung' in str(c)][0]
        # Vorhandene Übungen laden, um Duplikate zu vermeiden
        existing_ex = {doc.to_dict()['name'] for doc in db.collection('exercises').stream()}
        
        ex_count = 0
        for _, row in df_ex.iterrows():
            name = str(row[col_name]).strip()
            if name and name != "nan" and name != "Übung" and name not in existing_ex:
                db.collection('exercises').add({
                    'name': name,
                    'category': "Allgemein", # Standard, da Kategorie oft fehlt
                    'is_global': True
                })
                existing_ex.add(name)
                ex_count += 1
        print(f"✅ {ex_count} neue Übungen hinzugefügt.")

    # --- 2. TAGEBUCH IMPORTIEREN ---
    df_hist = get_clean_df('Trainingstagebuch')
    if df_hist is not None:
        col_date = [c for c in df_hist.columns if 'Datum' in str(c)][0]
        col_ex = [c for c in df_hist.columns if 'Übung' in str(c)][0]
        # Suche nach Gewichts-Spalten (S1 ist bei dir oft das Gewicht)
        weight_cols = [c for c in df_hist.columns if any(x in str(c) for x in ['Gewicht', 'S1', 'Kolbenstufe'])]
        col_w = weight_cols[0] if weight_cols else None

        # Wir laden die letzten 500 Logs, um Duplikate zu checken (Datum + Übung Kombi)
        existing_logs = {f"{doc.to_dict().get('date')}_{doc.to_dict().get('exercise')}" 
                         for doc in db.collection('user_logs').where('userId', '==', 'mike_admin').limit(1000).stream()}

        log_count = 0
        for _, row in df_hist.iterrows():
            raw_date = row[col_date]
            # Datum formatieren
            if pd.isnull(raw_date): continue
            date_str = raw_date.strftime('%Y-%m-%d') if isinstance(raw_date, datetime.datetime) else str(raw_date).split(' ')[0]
            
            ex_name = str(row[col_ex]).strip()
            if ex_name == "nan" or ex_name == "Übung": continue

            # Duplikats-Check
            if f"{date_str}_{ex_name}" not in existing_logs:
                db.collection('user_logs').add({
                    'userId': 'mike_admin',
                    'date': date_str,
                    'exercise': ex_name,
                    'weight': str(row[col_w]) if col_w and pd.notnull(row[col_w]) else "0",
                    'reps': 0, # Standardwerte, da in deiner Excel oft anders strukturiert
                    'sets': 1,
                    'imported': True,
                    'timestamp': firestore.SERVER_TIMESTAMP
                })
                existing_logs.add(f"{date_str}_{ex_name}")
                log_count += 1
        
        print(f"✅ {log_count} neue Trainingseinträge importiert.")

    print("\n--- IMPORT ABGESCHLOSSEN ---")

if __name__ == "__main__":
    run_import()