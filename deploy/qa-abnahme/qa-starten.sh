#!/usr/bin/env bash
# =====================================================================
#  Kontrollierter Start der isolierten QA-Abnahmeumgebung (20.12.2026)
#  Berührt KEINEN Produktionscontainer und KEIN Produktionsverzeichnis.
# =====================================================================
set -euo pipefail

QA_DIR="${QA_DIR:-/opt/apps/centric-qa}"
DATA_DIR="${QA_DIR}/data"
ZUSTAND_DIR="${QA_DIR}/zustand"
ENV_FILE="${QA_DIR}/.env"
COMPOSE_FILE="${QA_DIR}/compose.yml"
MARKE="${DATA_DIR}/.centric-qa-umgebung"

case "${QA_DIR}" in
  *centric-dienstplanung*|/|/opt|/opt/apps)
    echo "ABBRUCH: Verbotenes QA-Verzeichnis: ${QA_DIR}" >&2
    exit 3
    ;;
esac

if [ ! -f "${COMPOSE_FILE}" ]; then
  echo "ABBRUCH: compose.yml fehlt unter ${COMPOSE_FILE}" >&2
  exit 2
fi

if [ ! -f "${ENV_FILE}" ]; then
  echo "ABBRUCH: .env fehlt unter ${ENV_FILE} (Vorlage: env.qa.beispiel)" >&2
  exit 2
fi

PERM="$(stat -c '%a' "${ENV_FILE}")"
if [ "${PERM}" != "600" ]; then
  echo "ABBRUCH: ${ENV_FILE} hat Dateirechte ${PERM} statt 600." >&2
  exit 2
fi

if grep -q '<[^>]*>' "${ENV_FILE}"; then
  echo "ABBRUCH: ${ENV_FILE} enthält noch unausgefüllte <...>-Platzhalter." >&2
  exit 2
fi

if ! grep -q '^IMAGE_DIGEST=sha256:[0-9a-f]\{64\}$' "${ENV_FILE}"; then
  echo "ABBRUCH: IMAGE_DIGEST muss ein vollständiger sha256-Digest (64 hex) sein." >&2
  exit 2
fi

mkdir -p "${DATA_DIR}" "${ZUSTAND_DIR}"
chmod 700 "${DATA_DIR}" "${ZUSTAND_DIR}"

if [ ! -f "${MARKE}" ]; then
  echo "ABBRUCH: QA-Marke fehlt (${MARKE}). Zuerst werkzeug/qa-abnahme/seed-qa.mjs ausführen." >&2
  exit 3
fi

if grep -qE '^CENTRIC_BASIS=https?://(www\.|app\.)?centric-dienstplanung\.de(/|$)' "${ENV_FILE}"; then
  echo "ABBRUCH: CENTRIC_BASIS zeigt auf eine Produktions-URL." >&2
  exit 3
fi

echo "Starte isolierte QA-Umgebung (${COMPOSE_FILE}) ..."
docker compose -p centric-qa -f "${COMPOSE_FILE}" --env-file "${ENV_FILE}" up -d --pull never

echo "Prüfe Gesundheit auf 127.0.0.1:3099/gesund ..."
for _ in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:3099/gesund >/dev/null 2>&1; then
    echo "OK: centric-qa-web ist gesund (isoliert von Produktion)."
    exit 0
  fi
  sleep 1
done

echo "FEHLER: centric-qa-web meldet nach 30 s keine Gesundheit." >&2
docker compose -p centric-qa -f "${COMPOSE_FILE}" --env-file "${ENV_FILE}" ps
exit 1
