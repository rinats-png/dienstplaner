#!/usr/bin/env bash
# =====================================================================
#  Kontrolliertes Zurücksetzen der isolierten QA-Umgebung (7 Betriebe,
#  10 temporäre Rollen, Preisversion 2026-12-19).
#
#  Schutzgrenzen (fail-closed):
#  - Verweigert jeden Produktions- oder Systempfad.
#  - Verweigert /opt/apps/centric-staging ohne explizite Freigabe.
#  - Fordert explizites --bestaetigt.
#  - Prüft aktive Sperrdatei .qa-abnahme-laeuft (bricht sofort ab, damit
#    eine laufende externe Abnahme niemals ungefragt zurückgesetzt wird).
#  - Erfordert vorhandene QA-Marke .centric-qa-umgebung.
# =====================================================================
set -euo pipefail

QA_DIR="${QA_DIR:-/opt/apps/centric-qa}"
DATA_DIR="${QA_DIR}/data"
ZUGAENGE="${ZUGAENGE:-${QA_DIR}/qa-zugaenge.json}"
ENV_FILE="${QA_DIR}/.env"
EXPLIZITES_REPO_DIR="${REPO_DIR:-}"
REPO_DIR="${REPO_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}"
STICHTAG="${STICHTAG:-2026-12-20}"
MARKE="${DATA_DIR}/.centric-qa-umgebung"
LOCK="${QA_DIR}/.qa-abnahme-laeuft"
BESTAETIGT=0

for arg in "$@"; do
  case "${arg}" in
    --bestaetigt) BESTAETIGT=1 ;;
    *)
      echo "ABBRUCH: Unbekannte Option: ${arg}" >&2
      exit 2
      ;;
  esac
done

case "${QA_DIR}" in
  *centric-dienstplanung*|*centric-staging*|/|/opt|/opt/apps|/etc*|/var*|/usr*|/root*)
    echo "ABBRUCH: Verbotenes Zielverzeichnis (fail-closed): ${QA_DIR}" >&2
    exit 3
    ;;
esac

if [ "${BESTAETIGT}" -ne 1 ]; then
  echo "ABBRUCH: Zurücksetzen erfordert ausdrücklich --bestaetigt." >&2
  exit 2
fi

if [ -f "${LOCK}" ]; then
  echo "ABBRUCH: Aktive Abnahme-Sperrdatei gefunden (${LOCK}). Laufende Abnahme wird nicht zurückgesetzt." >&2
  exit 4
fi

if [ ! -f "${MARKE}" ]; then
  echo "ABBRUCH: QA-Marke fehlt (${MARKE}). Kein Reset ohne bestehende QA-Kennung." >&2
  exit 3
fi

if [ -f "${ENV_FILE}" ]; then
  echo "Lade QA-Umgebung aus ${ENV_FILE} (verhindert Rückfall auf sha256-alt) ..."
  set -a
  # shellcheck source=/dev/null
  source "${ENV_FILE}"
  set +a
  if [ -n "${EXPLIZITES_REPO_DIR}" ]; then
    REPO_DIR="${EXPLIZITES_REPO_DIR}"
  fi
fi

if [ ! -f "${REPO_DIR}/werkzeug/qa-abnahme/seed-qa.mjs" ]; then
  echo "ABBRUCH: seed-qa.mjs nicht gefunden unter ${REPO_DIR}/werkzeug/qa-abnahme/seed-qa.mjs (REPO_DIR prüfen)." >&2
  exit 2
fi

echo "Setze isolierte QA-Daten zurück (${DATA_DIR}) ..."
find "${DATA_DIR}" -mindepth 1 -maxdepth 1 ! -name ".centric-qa-umgebung" -exec rm -rf {} +

echo "Erzeuge 7 synthetische Testbetriebe und 10 temporäre Rollen (0600) ..."
node "${REPO_DIR}/werkzeug/qa-abnahme/seed-qa.mjs" \
  --ziel "${DATA_DIR}" \
  --zugaenge "${ZUGAENGE}" \
  --stichtag "${STICHTAG}" \
  --ueberschreiben

chmod 600 "${ZUGAENGE}"
echo "OK: QA-Umgebung sauber auf 7 Testbetriebe & 10 Rollen zurückgesetzt (Preisversion 2026-12-19)."
