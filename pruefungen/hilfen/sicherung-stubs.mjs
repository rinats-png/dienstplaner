/* Stubs für deploy/sicherung/*.sh (S-6/S-2): docker (nur ablage-sicherung sichern|pruefen) und restic.
   restic protokolliert jeden Aufruf als eine Zeile in $STUB/restic.log, weist --prune zurück, wenn
   $STUB/kein-prune existiert, und gibt für `forget … --dry-run --json` den Inhalt von $STUB/forget.json aus. */
import { mkdirSync, writeFileSync, chmodSync } from "node:fs";
import path from "node:path";

export const DOCKER_STUB = `#!/usr/bin/env bash
ziel=""; nach_bild=0; args=()
while (($#)); do
  case "$1" in
    -v) [[ "$2" == *:/sicherungen || "$2" == *:/sicherungen:ro ]] && ziel="\${2%%:/sicherungen*}"; shift 2 ;;
    --entrypoint) shift 3; nach_bild=1 ;;
    *) if ((nach_bild)); then args+=("$1"); fi; shift ;;
  esac
done
case "\${args[1]:-}" in
  sichern)
    n=$(( $(cat "$STUB/zaehler" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$STUB/zaehler"
    name="centric-sicherung-2026120\${n}T000000Z"
    mkdir -p "$ziel/$name/centric"
    printf '{"probe":%d}' "$n" > "$ziel/$name/centric/kern-x.json"
    : > "$ziel/$name/FERTIG"
    echo "Sicherung vollständig: /sicherungen/$name"
    echo "  2 Dateien, 20 Bytes"
    echo "  centric (A): 1 Dateien" ;;
  pruefen) echo "geprüft" ;;
  *) echo "docker-stub: unerwartet $*" >&2; exit 9 ;;
esac
`;

export const RESTIC_STUB = `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$STUB/restic.log"
for a in "$@"; do
  if [[ "$a" == "--prune" && -e "$STUB/kein-prune" ]]; then echo "restic-stub: --prune verboten" >&2; exit 97; fi
done
case "$1" in
  version) echo "restic 0.17.3 compiled with go1.22 on linux/amd64" ;;
  cat|check) exit 0 ;;
  forget)
    if [[ " $* " == *" --dry-run "* && " $* " == *" --json "* ]]; then cat "$STUB/forget.json"; fi ;;
  backup) echo '{"message_type":"summary","data_added":20,"snapshot_id":"'"$(printf 'b%.0s' {1..64})"'"}' ;;
  *) echo "restic-stub: unerwartet $*" >&2; exit 9 ;;
esac
`;

/** Legt docker und restic unter stubVerz an. */
export function stubsAnlegen(stubVerz) {
  mkdirSync(stubVerz, { recursive: true });
  for (const [n, t] of [["docker", DOCKER_STUB], ["restic", RESTIC_STUB]]) {
    writeFileSync(path.join(stubVerz, n), t);
    chmodSync(path.join(stubVerz, n), 0o755);
  }
}
