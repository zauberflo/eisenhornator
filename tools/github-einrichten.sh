#!/usr/bin/env bash
# Einmalig in der Google Cloud Shell ausführen. Danach veröffentlicht GitHub die App
# bei jeder Übernahme in main selbst (.github/workflows/veroeffentlichen.yml).
#
# Es entsteht kein Schlüssel. Google akzeptiert nur Anmeldungen aus diesem einen
# GitHub-Repository (feste Nummer) und nur vom Zweig main. Mehrfaches Ausführen schadet nicht.
set -euo pipefail

PROJEKT=eisenhornator
NUMMER=954192549991
REPO_ID=1200236543
POOL=github
PROVIDER=eisenhornator
KONTO=github-deploy
EMAIL="$KONTO@$PROJEKT.iam.gserviceaccount.com"
BEDINGUNG="assertion.repository_id == '$REPO_ID' && assertion.ref == 'refs/heads/main'"

# Neue Konten kennt Google erst nach einigen Sekunden überall.
nochmal() {
  local i
  for i in 1 2 3 4 5; do
    "$@" >/dev/null && return 0
    echo "  Noch nicht bereit, neuer Versuch in 10 Sekunden"
    sleep 10
  done
  "$@" >/dev/null
}

echo "1/4 Dienste einschalten"
gcloud services enable iam.googleapis.com cloudresourcemanager.googleapis.com \
  iamcredentials.googleapis.com sts.googleapis.com --project "$PROJEKT"

echo "2/4 Konto zum Veröffentlichen anlegen"
gcloud iam service-accounts describe "$EMAIL" --project "$PROJEKT" >/dev/null 2>&1 ||
  gcloud iam service-accounts create "$KONTO" --project "$PROJEKT" \
    --display-name "GitHub veröffentlicht den Eisenhornator"
# Hosting und Regeln schreiben, Datenbank-Eckdaten lesen. Kein Zugriff auf Trainingsdaten.
for ROLLE in firebasehosting.admin firebaserules.admin datastore.indexAdmin serviceusage.serviceUsageConsumer; do
  nochmal gcloud projects add-iam-policy-binding "$PROJEKT" \
    --member "serviceAccount:$EMAIL" --role "roles/$ROLLE" --condition None --quiet
done

echo "3/4 GitHub als Anmeldung hinterlegen"
gcloud iam workload-identity-pools describe "$POOL" --location global --project "$PROJEKT" >/dev/null 2>&1 ||
  gcloud iam workload-identity-pools create "$POOL" --location global --project "$PROJEKT" \
    --display-name "GitHub"
AKTION=create-oidc
gcloud iam workload-identity-pools providers describe "$PROVIDER" --workload-identity-pool "$POOL" \
  --location global --project "$PROJEKT" >/dev/null 2>&1 && AKTION=update-oidc
nochmal gcloud iam workload-identity-pools providers "$AKTION" "$PROVIDER" \
  --workload-identity-pool "$POOL" --location global --project "$PROJEKT" \
  --issuer-uri "https://token.actions.githubusercontent.com" \
  --attribute-mapping "google.subject=assertion.sub,attribute.repository_id=assertion.repository_id" \
  --attribute-condition "$BEDINGUNG"

echo "4/4 Repository mit dem Konto verbinden"
nochmal gcloud iam service-accounts add-iam-policy-binding "$EMAIL" --project "$PROJEKT" \
  --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$NUMMER/locations/global/workloadIdentityPools/$POOL/attribute.repository_id/$REPO_ID"

echo "Fertig. Ab jetzt veröffentlicht GitHub."
