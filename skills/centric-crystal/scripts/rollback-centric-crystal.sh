#!/usr/bin/env bash
set -euo pipefail

# rollback-centric-crystal.sh — Reversibles Deaktivieren/Wiederherstellen von centric-crystal
# Berührt NIEMALS src/, server/, public/, website/, deploy/, DESIGN.md oder CLAUDE.md.

MODE=""
TARGET="."

while [ "$#" -gt 0 ]; do
  case "$1" in
    --mode)
      if [ "$#" -lt 2 ]; then
        echo "FEHLER: --mode benötigt einen Wert (status|disable|restore|verify-clean)" >&2
        exit 2
      fi
      MODE="$2"
      shift 2
      ;;
    --mode=*)
      MODE="${1#--mode=}"
      shift
      ;;
    --target)
      if [ "$#" -lt 2 ]; then
        echo "FEHLER: --target benötigt ein Verzeichnis" >&2
        exit 2
      fi
      TARGET="$2"
      shift 2
      ;;
    --target=*)
      TARGET="${1#--target=}"
      shift
      ;;
    -h|--help)
      echo "Verwendung: rollback-centric-crystal.sh --mode status|disable|restore|verify-clean [--target <repoDir>]"
      exit 0
      ;;
    *)
      echo "FEHLER: Unbekanntes Argument: $1" >&2
      exit 2
      ;;
  esac
done

if [ -z "$MODE" ]; then
  echo "FEHLER: --mode ist erforderlich (status|disable|restore|verify-clean)" >&2
  exit 2
fi

if [ ! -d "$TARGET" ]; then
  echo "FEHLER: Zielverzeichnis existiert nicht: $TARGET" >&2
  exit 2
fi

SKILL_DIR="$TARGET/skills/centric-crystal"
DISABLED_MARKER="$SKILL_DIR/.disabled"

verify_integrity() {
  local missing=0
  for rel in \
    "VERSION" \
    "SKILL.md" \
    "rules/rule-schema.json" \
    "rules/mandatory.json" \
    "rules/advisory.json" \
    "rules/protected-design.json" \
    "rules/baseline-existing.json"; do
    if [ ! -f "$SKILL_DIR/$rel" ]; then
      echo "FEHLER: Pflichtdatei fehlt: $SKILL_DIR/$rel" >&2
      missing=1
    fi
  done
  if [ "$missing" -ne 0 ]; then
    return 1
  fi
  return 0
}

case "$MODE" in
  status)
    if [ ! -d "$SKILL_DIR" ]; then
      echo "MISSING"
      exit 0
    fi
    if [ -f "$DISABLED_MARKER" ]; then
      echo "DISABLED"
      exit 0
    fi
    echo "ACTIVE"
    exit 0
    ;;
  disable)
    if [ ! -d "$SKILL_DIR" ]; then
      echo "FEHLER: Skill-Verzeichnis fehlt: $SKILL_DIR" >&2
      exit 2
    fi
    printf 'disabled-by=rollback-centric-crystal.sh\n' > "$DISABLED_MARKER"
    echo "DISABLED: $DISABLED_MARKER"
    exit 0
    ;;
  restore)
    if [ ! -d "$SKILL_DIR" ]; then
      echo "FEHLER: Skill-Verzeichnis fehlt: $SKILL_DIR" >&2
      exit 2
    fi
    if [ -f "$DISABLED_MARKER" ]; then
      rm -f "$DISABLED_MARKER"
    fi
    verify_integrity
    echo "ACTIVE: Integrität bestätigt ($SKILL_DIR)"
    exit 0
    ;;
  verify-clean)
    if ! command -v git >/dev/null 2>&1; then
      echo "FEHLER: git nicht verfügbar für verify-clean" >&2
      exit 2
    fi
    CHANGED="$(git -C "$TARGET" status --porcelain -- src server public website DESIGN.md CLAUDE.md)"
    if [ -n "$CHANGED" ]; then
      echo "FEHLER: Geschützte Pfade wurden verändert:" >&2
      printf '%s\n' "$CHANGED" >&2
      exit 1
    fi
    echo "CLEAN: src/, server/, public/, website/, DESIGN.md und CLAUDE.md sind unberührt."
    exit 0
    ;;
  *)
    echo "FEHLER: Ungültiger Modus '$MODE' (erlaubt: status|disable|restore|verify-clean)" >&2
    exit 2
    ;;
esac
