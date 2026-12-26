#!/usr/bin/env bash
# =====================================================================
#  Sichere Deaktivierung der isolierten QA-Abnahmeumgebung
#  Geplant nach Abnahmeende: 20.12.2026 15:00 CET.
#
#  Stoppt ausschließlich das Compose-Projekt `centric-qa` und entfernt
#  optional die synthetischen Zugangs-/Datenartefakte (mit --loeschen).
#  Berührt KEINEN Produktionscontainer und KEIN Produktionsverzeichnis.
# =====================================================================
set -euo pipefail

QA_DIR="${QA_DIR:-/opt/apps/centric-qa}"
COMPOSE_FILE="${QA_DIR}/compose.yml"
DATA_DIR="${QA_DIR}/data"
ZUGAENGE="${QA_DIR}/qa-zugaenge.json"
LOESCHEN="nein"

for arg in "$@"; do
  case "${arg}" in
    --loeschen) LOESCHEN="ja" ;;
    *) echo "Unbekannte Option: ${arg}" >&2; exit 2 ;;
  esac
done

case "${QA_DIR}" in
  *centric-dienstplanung*|*centric-staging*|/|/opt|/opt/apps|/etc*|/var*|/usr*|/root*)
    echo "ABBRUCH: Verbotenes QA-Verzeichnis (fail-closed): ${QA_DIR}" >&2
    exit 3
    ;;
esac

if [ -f "${QA_DIR}/.env" ]; then
  if grep -qE '^CENTRIC_BASIS=https?://(www\.|app\.|staging\.)?centric-dienstplanung\.de(/|$)' "${QA_DIR}/.env"; then
    echo "ABBRUCH: CENTRIC_BASIS in ${QA_DIR}/.env zeigt auf eine Produktions- oder Staging-Domain." >&2
    exit 3
  fi
  if grep -qE '^QA_HOST=(www\.|app\.|staging\.)?centric-dienstplanung\.de$' "${QA_DIR}/.env"; then
    echo "ABBRUCH: QA_HOST in ${QA_DIR}/.env zeigt auf eine Produktions- oder Staging-Domain." >&2
    exit 3
  fi
fi

if [ -f "${COMPOSE_FILE}" ]; then
  echo "Stoppe ausschließlich Projekt centric-qa ..."
  docker compose -p centric-qa -f "${COMPOSE_FILE}" down --remove-orphans
else
  echo "HINWEIS: ${COMPOSE_FILE} nicht gefunden; stoppe Container centric-qa-web falls vorhanden."
  docker stop centric-qa-web >/dev/null 2>&1 || true
  docker rm centric-qa-web >/dev/null 2>&1 || true
fi

if [ -f "${ZUGAENGE}" ]; then
  chmod 000 "${ZUGAENGE}" || true
  if [ "${LOESCHEN}" = "ja" ]; then
    rm -f "${ZUGAENGE}"
    echo "Entfernt: ${ZUGAENGE}"
  else
    echo "Gesperrt (chmod 000): ${ZUGAENGE} (zum Löschen --loeschen übergeben)"
  fi
fi

if [ "${LOESCHEN}" = "ja" ] && [ -f "${DATA_DIR}/.centric-qa-umgebung" ]; then
  rm -rf "${DATA_DIR}" "${QA_DIR}/zustand"
  echo "Synthetische QA-Daten entfernt (Marke geprüft)."
fi

echo "OK: QA-Umgebung abgeschaltet. Produktionsumgebung wurde nicht berührt."
