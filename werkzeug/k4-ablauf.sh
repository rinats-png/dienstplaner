#!/usr/bin/env bash
# ==========================================================================
#  K4-P5: Ablaufskript K0–K11 (nur lokal, isoliert, Ausgabe über K4-P1)
#
#  Führt die K4-Migrationsprobe (docs/acc45/PRODUKTIONSWEG-VORBEREITUNG-2026-11-20.md §4)
#  in fester Reihenfolge K0–K11 aus und stoppt SOFORT bei jedem unerwarteten
#  Exit-Code. Keine Produktivzugriffe, kein VPS, keine Netzverbindung.
#  Docker-Desktop-tauglich; Standardmodus ist --trocken (ohne Ausführung).
#
#  Aufruf:
#    werkzeug/k4-ablauf.sh --daten <.../scratchpad/daten-mig…> --zuordnung <datei> [Optionen]
#
#  Modi (Standard: --trocken):
#    --trocken                Nur K0-Prüfung und Plan K0–K11 (keine Ausführung)
#    --synthetisch            Lauf über --runner <skript> (K4-Ausgaben laufen real durch k4-bericht.mjs)
#    --ausfuehren             Lokaler Docker-Desktop-Lauf (erfordert --freigabe-bestaetigt)
#
#  Optionen:
#    --daten <pfad>           Isolierter Datenpfad unter .../scratchpad/daten-mig[-...]
#    --zuordnung <datei>      Lokale K4-P1-Zuordnungsdatei (außerhalb des Repos, Modus 600)
#    --zustand <ordner>       Isoliertes Zustandsverzeichnis (Vorgabe: <tmp>/zustand)
#    --sicherung-ein <dir>    Eingangssicherung für K1 (--ausfuehren)
#    --sicherung-aus <dir>    Zielordner für S0 in K3 (--ausfuehren)
#    --wb-kopie <pfad>        Widerrufbuch-Kopie für K9 (--ausfuehren)
#    --ablage-env <datei>     restic-Konfiguration Ablage für K10 (--ausfuehren)
#    --wb-env <datei>         restic-Konfiguration Widerrufbücher für K10 (--ausfuehren)
#    --env-datei <datei>      .env der Probe (nur Schlüsselnamen werden geprüft, nie Werte)
#    --alt-bild <ref>         Altbild 274bfa0 (nur ...@sha256:<64 hex>)
#    --kandidat-bild <ref>    Kandidatenbild (nur ...@sha256:<64 hex>)
#    --basis-commit <sha>     Basis-Commit (Vorgabe: 274bfa0baca5681f383eea334aab69875f31d5c1)
#    --kandidat-commit <sha>  Kandidaten-Commit (optional, 7..40 hex)
#    --release-id <id>        Release-ID (Vorgabe: v4-k4-probe)
#    --aufraeumen <aus|an>    CENTRIC_AUFRAEUMEN (Vorgabe: aus)
#    --bericht-dir <ordner>   Ordner für geschwärzte K4-P1-Berichte (außerhalb des Repos)
#    --ergebnis <datei>       Ziel für migration.bericht JSON (K4-P6, selbstgeprüft)
#    --runner <skript>        Ausführbare Attrappe (NUR mit --synthetisch zulässig)
#    --freigabe-bestaetigt    Explizite Bestätigung für --ausfuehren
#
#  Exit-Codes:
#    0  alle Schritte bestanden (bzw. --trocken ohne Befund)
#    1  Schritt fehlgeschlagen/abgebrochen oder K4-P1-Wrapper abgelehnt
#    2  Aufruffehler
#    3  Isolation, Schalter, Bild-Digest oder Sicherheitsregel verletzt
# ==========================================================================
set -Eeuo pipefail
umask 077

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WURZEL="$(cd "$SCRIPT_DIR/.." && pwd)"
NODE_BIN="${K4_NODE_BIN:-node}"
DOCKER_BIN="${K4_DOCKER_BIN:-docker}"
WRAPPER="$WURZEL/werkzeug/k4-bericht.mjs"
PRUEFER="$WURZEL/werkzeug/migration-bericht-pruefen.mjs"

# Festgelegte Standardwerte (K0)
MODUS="trocken"
MODUS_GESETZT=0
DATEN=""
ZUORDNUNG=""
ZUSTAND=""
SICH_EIN=""
SICH_AUS=""
WB_KOPIE=""
ABLAGE_ENV=""
WB_ENV=""
ENV_DATEI=""
ALT_BILD=""
KANDIDAT_BILD=""
BASIS_COMMIT="274bfa0baca5681f383eea334aab69875f31d5c1"
KANDIDAT_COMMIT=""
RELEASE_ID="v4-k4-probe"
AUFRAEUMEN="aus"
BERICHT_DIR=""
ERGEBNIS_DATEI=""
RUNNER=""
FREIGABE=0

readonly ZUSTELL_TAKT="aus"
readonly DATENSCHUTZLAUF="vorschau"
readonly -a SCHRITT_IDS=(K0 K1 K2 K3 K4 K5 K6 K7 K8 K9 K10 K11)

TMP_RAW=""
K2_NAME="k4-alt-$$"
K4_NAME="k4-kand-$$"
K6_NAME="k4-k6-$$"
K8_NAME="k4-k8-$$"
S0_PFAD=""
START_MS=""
SCHLUSS_GESCHRIEBEN=0

# Zustandsfelder für migration.bericht (JSON)
ERGEBNIS="nicht_ausgefuehrt"
ABGEBROCHEN_IN=""
WRAPPER_ANGEWANDT=false
ENTFERNT_ZEILEN=0
ENTFERNT_STUFE=0
RAEUME_GEZAEHLT=0
BK_EXIT=""
ABGL_OK=""
ABGL_GLEICH=""
ABGL_ABWEICHEND=""
ABGL_FEHLEND=""
ABGL_NACHSTART=""
ABGL_AUSGELASSEN=""
PROBE_EXIT=""
K6_NOTBETRIEB="nicht_geprueft"
K3_DAUER=""
K7_DAUER=""
K7_EPOCHE=""
KOPIE_GELOESCHT="null"
ENV_SCHLUESSEL_COUNT=0
K4_BILD_START_OK=0
BERICHT_SCHON_GESCHRIEBEN=0

declare -A ST_STATUS ST_ERWARTET ST_ACTUAL ST_DAUER ST_BEFUND
for id in "${SCHRITT_IDS[@]}"; do
  ST_STATUS[$id]="nicht_ausgefuehrt"
  ST_ERWARTET[$id]=""
  ST_ACTUAL[$id]=""
  ST_DAUER[$id]=""
  ST_BEFUND[$id]="NICHT_AUSGEFUEHRT"
done

hilfe() {
  printf '%s\n' "Aufruf: k4-ablauf.sh --daten <.../scratchpad/daten-mig...> --zuordnung <datei> [--trocken|--synthetisch --runner <skript>|--ausfuehren --freigabe-bestaetigt] [Optionen]" >&2
}

# aufraeumen wird über trap aufgerufen
# shellcheck disable=SC2317
aufraeumen() {
  local rc=$?
  trap - EXIT
  set +e
  if [[ "$MODUS" == "ausfuehren" ]]; then
    for c in "$K2_NAME" "$K4_NAME" "$K6_NAME" "$K8_NAME"; do
      "$DOCKER_BIN" rm -f "$c" >/dev/null 2>&1 || true
    done
  fi
  if [[ -n "$TMP_RAW" && -d "$TMP_RAW" ]]; then
    rm -rf -- "$TMP_RAW"
  fi
  exit "$rc"
}
trap aufraeumen EXIT

while [[ $# -gt 0 ]]; do
  case "$1" in
    --trocken|--synthetisch|--ausfuehren)
      if [[ $MODUS_GESETZT -eq 1 ]]; then hilfe; exit 2; fi
      MODUS="${1#--}"
      MODUS_GESETZT=1
      shift
      ;;
    --freigabe-bestaetigt)
      FREIGABE=1
      shift
      ;;
    --daten|--zuordnung|--zustand|--sicherung-ein|--sicherung-aus|--wb-kopie|--ablage-env|--wb-env|--env-datei|--alt-bild|--kandidat-bild|--basis-commit|--kandidat-commit|--release-id|--aufraeumen|--bericht-dir|--ergebnis|--runner)
      if [[ $# -lt 2 || "$2" == --* ]]; then hilfe; exit 2; fi
      case "$1" in
        --daten) DATEN="$2" ;;
        --zuordnung) ZUORDNUNG="$2" ;;
        --zustand) ZUSTAND="$2" ;;
        --sicherung-ein) SICH_EIN="$2" ;;
        --sicherung-aus) SICH_AUS="$2" ;;
        --wb-kopie) WB_KOPIE="$2" ;;
        --ablage-env) ABLAGE_ENV="$2" ;;
        --wb-env) WB_ENV="$2" ;;
        --env-datei) ENV_DATEI="$2" ;;
        --alt-bild) ALT_BILD="$2" ;;
        --kandidat-bild) KANDIDAT_BILD="$2" ;;
        --basis-commit) BASIS_COMMIT="$2" ;;
        --kandidat-commit) KANDIDAT_COMMIT="$2" ;;
        --release-id) RELEASE_ID="$2" ;;
        --aufraeumen) AUFRAEUMEN="$2" ;;
        --bericht-dir) BERICHT_DIR="$2" ;;
        --ergebnis) ERGEBNIS_DATEI="$2" ;;
        --runner) RUNNER="$2" ;;
      esac
      shift 2
      ;;
    *)
      hilfe
      exit 2
      ;;
  esac
done

# ------------------------------ Aufrufvalidierung ---------------------------------------------------------------
if [[ -z "$DATEN" || -z "$ZUORDNUNG" ]]; then
  hilfe
  exit 2
fi
if [[ ! "$RELEASE_ID" =~ ^[a-z0-9][a-z0-9._-]{1,40}$ ]]; then
  printf 'FEHLER Aufruf: release-id ungueltig\n' >&2
  exit 2
fi
if [[ ! "$BASIS_COMMIT" =~ ^[0-9a-f]{7,40}$ ]]; then
  printf 'FEHLER Aufruf: basis-commit ungueltig\n' >&2
  exit 2
fi
if [[ -n "$KANDIDAT_COMMIT" && ! "$KANDIDAT_COMMIT" =~ ^[0-9a-f]{7,40}$ ]]; then
  printf 'FEHLER Aufruf: kandidat-commit ungueltig\n' >&2
  exit 2
fi
if [[ "$AUFRAEUMEN" != "aus" && "$AUFRAEUMEN" != "an" ]]; then
  printf 'FEHLER Aufruf: --aufraeumen erlaubt nur aus oder an\n' >&2
  exit 2
fi
if [[ -n "$RUNNER" && "$MODUS" != "synthetisch" ]]; then
  printf 'FEHLER Aufruf: --runner nur mit --synthetisch zulaessig\n' >&2
  exit 2
fi
if [[ "$MODUS" == "synthetisch" ]]; then
  if [[ -z "$RUNNER" || ! -f "$RUNNER" || ! -x "$RUNNER" ]]; then
    printf 'FEHLER Aufruf: --synthetisch benoetigt ausfuehrbares --runner\n' >&2
    exit 2
  fi
fi
if [[ "$MODUS" == "ausfuehren" ]]; then
  if [[ $FREIGABE -ne 1 ]]; then
    printf 'ABBRUCH K0: --ausfuehren erfordert --freigabe-bestaetigt\n' >&2
    exit 3
  fi
  if [[ -z "$SICH_EIN" || -z "$SICH_AUS" || -z "$WB_KOPIE" || -z "$ABLAGE_ENV" || -z "$WB_ENV" || -z "$ALT_BILD" || -z "$KANDIDAT_BILD" || -z "$ENV_DATEI" ]]; then
    printf 'FEHLER Aufruf: --ausfuehren benoetigt Sicherungs-, Env- und Bild-Parameter\n' >&2
    exit 2
  fi
fi

# ------------------------------ Ergebnis JSON (K4-P6) -----------------------------------------------------------
ergebnis_schreiben() {
  if [[ -z "$ERGEBNIS_DATEI" || $BERICHT_SCHON_GESCHRIEBEN -eq 1 ]]; then return 0; fi
  local bericht_modus="$MODUS"
  if [[ "$MODUS" == "ausfuehren" ]]; then bericht_modus="lokal-docker"; fi
  local kandidat_digest=""
  if [[ "$KANDIDAT_BILD" =~ ^[a-z0-9][a-zA-Z0-9._:/-]*@sha256:([0-9a-f]{64})$ ]]; then
    kandidat_digest="sha256:${BASH_REMATCH[1]}"
  fi
  local datum_utc
  datum_utc="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

  local -a args=()
  args+=(
    "$PRUEFER"
    "$RELEASE_ID"
    "$bericht_modus"
    "$BASIS_COMMIT"
    "$KANDIDAT_COMMIT"
    "$kandidat_digest"
    "$datum_utc"
    "$ERGEBNIS"
    "$ABGEBROCHEN_IN"
    "$WRAPPER_ANGEWANDT"
    "$ENTFERNT_ZEILEN"
    "$ENTFERNT_STUFE"
    "$RAEUME_GEZAEHLT"
    "$BK_EXIT"
    "$ABGL_OK"
    "$ABGL_GLEICH"
    "$ABGL_ABWEICHEND"
    "$ABGL_FEHLEND"
    "$ABGL_NACHSTART"
    "$ABGL_AUSGELASSEN"
    "$PROBE_EXIT"
    "$K6_NOTBETRIEB"
    "$K3_DAUER"
    "$K7_DAUER"
    "$K7_EPOCHE"
    "$KOPIE_GELOESCHT"
    "$K4_BILD_START_OK"
  )
  for id in "${SCHRITT_IDS[@]}"; do
    args+=("${ST_STATUS[$id]}" "${ST_ERWARTET[$id]}" "${ST_ACTUAL[$id]}" "${ST_DAUER[$id]}" "${ST_BEFUND[$id]}")
  done

  # shellcheck disable=SC2016
  "$NODE_BIN" --input-type=module -e '
    import { writeFileSync } from "node:fs";
    import { pathToFileURL } from "node:url";
    const [
      ziel, prueferPfad, releaseId, modus, basisCommit, kandidatCommit, kandidatDigest,
      datum, ergebnis, abgebrochenIn, wrapperAngewandt, entferntZeilen, entferntStufe,
      raeumeGezaehlt, bkExit, abglOk, abglGleich, abglAbweichend, abglFehlend,
      abglNachStart, abglAusgelassen, probeExit, k6Notbetrieb, k3Dauer, k7Dauer,
      k7Epoche, kopieGeloescht, k4StartOk, ...rest
    ] = process.argv.slice(1);
    const num = (s) => (s === "" ? null : Number(s));
    const boolNull = (s) => (s === "" || s === "null" ? null : s === "true");
    const ids = ["K0","K1","K2","K3","K4","K5","K6","K7","K8","K9","K10","K11"];
    const schritte = {};
    for (let i = 0; i < ids.length; i++) {
      const [status, exE, exT, dauer, befund] = rest.slice(i * 5, i * 5 + 5);
      schritte[ids[i]] = {
        status,
        exitErwartet: num(exE),
        exitTatsaechlich: num(exT),
        dauerSekunden: num(dauer),
        befundCode: befund,
      };
    }
    const abgleich = abglGleich === "" ? null : {
      gleich: Number(abglGleich),
      abweichend: Number(abglAbweichend),
      fehlend: Number(abglFehlend),
      nachStart: Number(abglNachStart),
      ausgelassen: Number(abglAusgelassen),
    };
    const startOk = k4StartOk === "1";
    const codes = [];
    if (modus === "synthetisch") codes.push("SYNTHETISCH_KEIN_ECHTDATENBELEG");
    if (modus === "trocken") codes.push("TROCKENLAUF_OHNE_AUSFUEHRUNG");
    if (k6Notbetrieb !== "nicht_geprueft" && k6Notbetrieb !== "entfaellt_pfad_0") codes.push("K6_2FA_NICHT_ABGEFRAGT");
    const doc = {
      schema: 1,
      art: "migration.bericht",
      releaseId,
      pfad: "kundenmigration-k0-k11",
      modus,
      basisCommit,
      kandidatCommit: kandidatCommit || null,
      kandidatDigest: kandidatDigest || null,
      datum,
      prueferRolle: modus === "synthetisch" ? "ci-synthetisch" : "betreiber",
      ergebnis,
      abgebrochenIn: abgebrochenIn || null,
      schwaerzungWrapper: {
        fassung: 1,
        angewandt: wrapperAngewandt === "true",
        entferntZeilen: Number(entferntZeilen),
        entferntMitStufenwort: Number(entferntStufe),
        raeumeGezaehlt: Number(raeumeGezaehlt),
      },
      schritte,
      startschreibvorgaenge: {
        STARTBLOCK: startOk ? "schreibt" : "nicht_geprueft",
        "W-1": "nicht_geprueft",
        "W-2": "nicht_geprueft",
        "W-3": "nicht_geprueft",
        "W-4": "nicht_geprueft",
        "W-5": "nicht_geprueft",
        "W-6": "nicht_geprueft",
        "W-7": "nicht_geprueft",
        "W-8": "nicht_geprueft",
        "W-9": "nicht_geprueft",
      },
      k4Ergebnisse: {
        betriebskennungenExit: num(bkExit),
        abgleichOk: boolNull(abglOk),
        abgleich,
        migrationsprobeExit: num(probeExit),
        k6Notbetrieb,
        k3DauerSekunden: num(k3Dauer),
        k7DauerSekunden: num(k7Dauer),
        k7EpocheErneuert: boolNull(k7Epoche),
      },
      sicherheit: {
        netzGetrennt: true,
        keineMailPushSchluessel: true,
        datenschutzlaufNichtAn: true,
        keineKlarnamenBestaetigt: true,
        echtdatenVerwendet: false,
        kopieGeloescht: boolNull(kopieGeloescht),
      },
      bemerkungsCodes: codes,
    };
    const pr = await import(pathToFileURL(prueferPfad).href);
    const check = pr.pruefeBerichtJson(doc);
    if (!check.ok) {
      process.stderr.write(`FEHLER migration.bericht ungueltig: ${check.fehler.join("; ")}\n`);
      process.exit(1);
    }
    writeFileSync(ziel, JSON.stringify(doc, null, 2) + "\n", { mode: 0o600 });
  ' -- "$ERGEBNIS_DATEI" "${args[@]}"
  BERICHT_SCHON_GESCHRIEBEN=1
}

abbruch() {
  local id="$1"
  local actual="$2"
  local befund="$3"
  local exit_code="${4:-1}"
  local dauer="${5:-0}"
  ST_STATUS[$id]="abgebrochen"
  ST_ACTUAL[$id]="$actual"
  ST_DAUER[$id]="$dauer"
  ST_BEFUND[$id]="$befund"
  ERGEBNIS="abgebrochen"
  ABGEBROCHEN_IN="$id"
  printf 'ABBRUCH %s actual=%s befund=%s\n' "$id" "$actual" "$befund"
  ergebnis_schreiben || true
  exit "$exit_code"
}

# ------------------------------ K0: Isolation, Schalter, Bilder, Zuordnung --------------------------------------
k0_pruefen() {
  local start_s dauer
  start_s="$(date +%s)"
  ST_ERWARTET[K0]=0

  # 1. CENTRIC_BASIS und verbotene Umgebungsvariablen (nie Werte ausgeben)
  if [[ -n "${CENTRIC_BASIS:-}" ]]; then
    abbruch K0 3 ISOLATION_VERLETZT 3 0
  fi
  if [[ "${CENTRIC_DATENSCHUTZLAUF:-}" == "an" ]]; then
    abbruch K0 3 ISOLATION_VERLETZT 3 0
  fi
  if [[ "${CENTRIC_ZUSTELL_TAKT:-}" == "an" ]]; then
    abbruch K0 3 ISOLATION_VERLETZT 3 0
  fi

  local verbotener_schluessel
  verbotener_schluessel="$("$NODE_BIN" --input-type=module -e '
    import { readFileSync } from "node:fs";
    const envDatei = process.argv[1];
    const verboten = /^(?:CENTRIC_BASIS|SMTP_.*|CENTRIC_MAIL_.*|CENTRIC_ALARM_.*|MAIL_.*|RESEND_.*|POSTMARK_.*|SENDGRID_.*|MAILGUN_.*|VAPID_.*|PUSH_.*|NTFY_.*|WEBHOOK_.*|CENTRIC_PUSH_.*|CENTRIC_WEBHOOK_.*)$/;
    for (const k of Object.keys(process.env)) {
      if (verboten.test(k) && process.env[k] !== "") { process.stdout.write(k); process.exit(3); }
    }
    if (!envDatei) { process.stdout.write("0"); process.exit(0); }
    let text;
    try { text = readFileSync(envDatei, "utf8"); } catch { process.stdout.write("ENV_DATEI_UNLESBAR"); process.exit(3); }
    const namen = [];
    for (const roh of text.split(/\r?\n/)) {
      const z = roh.trim();
      if (!z || z.startsWith("#")) continue;
      const m = z.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
      if (!m) { process.stdout.write("ENV_FORMAT"); process.exit(3); }
      const [, k, v] = m;
      if (verboten.test(k) && v.trim() !== "") { process.stdout.write(k); process.exit(3); }
      if (k === "CENTRIC_DATENSCHUTZLAUF" && v.trim().replace(/^["'\'']|["'\'']$/g, "") === "an") { process.stdout.write("CENTRIC_DATENSCHUTZLAUF"); process.exit(3); }
      if (k === "CENTRIC_ZUSTELL_TAKT" && v.trim().replace(/^["'\'']|["'\'']$/g, "") === "an") { process.stdout.write("CENTRIC_ZUSTELL_TAKT"); process.exit(3); }
      if (k === "CENTRIC_AUFRAEUMEN") {
        const av = v.trim().replace(/^["'\'']|["'\'']$/g, "");
        if (av !== "aus" && av !== "an") { process.stdout.write("CENTRIC_AUFRAEUMEN"); process.exit(3); }
      }
      namen.push(k);
    }
    process.stdout.write(String(namen.length));
  ' -- "$ENV_DATEI")" || {
    printf 'FEHLER K0: Umgebung oder env-datei abgewiesen (Schluesselklasse: %s)\n' "$verbotener_schluessel" >&2
    abbruch K0 3 ISOLATION_VERLETZT 3 0
  }
  ENV_SCHLUESSEL_COUNT="$verbotener_schluessel"

  # 2. Datenpfad über bestehende K4-Regel (deploy/migrationsprobe-regeln.mjs)
  if ! "$NODE_BIN" --input-type=module -e '
    import path from "node:path";
    import { pathToFileURL } from "node:url";
    const m = await import(pathToFileURL(path.join(process.argv[1], "deploy/migrationsprobe-regeln.mjs")).href);
    process.exit(m.isolationGeprueft(process.argv[2], process.env) ? 0 : 1);
  ' "$WURZEL" "$DATEN"; then
    printf 'FEHLER K0: Datenpfad verletzt Isolation\n' >&2
    abbruch K0 3 ISOLATION_VERLETZT 3 0
  fi

  # 3. Zuordnung und Bericht-Ordner außerhalb jedes Git-Arbeitsbaums (K4-P1)
  if ! "$NODE_BIN" --input-type=module -e '
    import { lstatSync } from "node:fs";
    import path from "node:path";
    import { pathToFileURL } from "node:url";
    const k4 = await import(pathToFileURL(path.join(process.argv[1], "werkzeug/k4-bericht.mjs")).href);
    try {
      const ziel = k4.zuordnungPfad(process.argv[2]);
      k4.zuordnungLaden(ziel);
      if (process.argv[3]) {
        const bdir = process.argv[3];
        k4.zuordnungPfad(bdir);
        const st = lstatSync(bdir, { throwIfNoEntry: false });
        if (st && !st.isDirectory()) process.exit(3);
      }
    } catch {
      process.exit(3);
    }
  ' "$WURZEL" "$ZUORDNUNG" "$BERICHT_DIR"; then
    printf 'FEHLER K0: Zuordnung oder Bericht-Ordner abgelehnt\n' >&2
    abbruch K0 3 ISOLATION_VERLETZT 3 0
  fi

  # 4. Bilder nur per Digest (falls gesetzt; in --ausfuehren Pflicht), Anfang und Ende verankert
  local digest_re='^[a-z0-9][a-zA-Z0-9._:/-]*@sha256:[0-9a-f]{64}$'
  if [[ -n "$ALT_BILD" && ! "$ALT_BILD" =~ $digest_re ]]; then
    printf 'FEHLER K0: --alt-bild muss eine gueltige Referenz mit @sha256:<64 hex> sein\n' >&2
    abbruch K0 3 ISOLATION_VERLETZT 3 0
  fi
  if [[ -n "$KANDIDAT_BILD" && ! "$KANDIDAT_BILD" =~ $digest_re ]]; then
    printf 'FEHLER K0: --kandidat-bild muss eine gueltige Referenz mit @sha256:<64 hex> sein\n' >&2
    abbruch K0 3 ISOLATION_VERLETZT 3 0
  fi

  # 5. Ergebnisdatei nicht im Repo ablegen, wenn --ausfuehren
  if [[ "$MODUS" == "ausfuehren" && -n "$ERGEBNIS_DATEI" ]]; then
    if ! "$NODE_BIN" --input-type=module -e '
      import path from "node:path";
      import { pathToFileURL } from "node:url";
      const k4 = await import(pathToFileURL(path.join(process.argv[1], "werkzeug/k4-bericht.mjs")).href);
      try { k4.zuordnungPfad(process.argv[2]); } catch { process.exit(3); }
    ' -- "$WURZEL" "$ERGEBNIS_DATEI"; then
      printf 'FEHLER K0: --ergebnis muss ausserhalb jedes Repos liegen\n' >&2
      abbruch K0 3 ISOLATION_VERLETZT 3 0
    fi
  fi

  dauer=$(( $(date +%s) - start_s ))
  ST_STATUS[K0]="bestanden"
  ST_ACTUAL[K0]=0
  ST_DAUER[K0]="$dauer"
  ST_BEFUND[K0]="OK"
  printf 'SCHRITT K0 expected=0 actual=0 dauer_s=%d status=BESTANDEN modus=%s zustell_takt=%s aufraeumen=%s datenschutzlauf=%s env_schluessel=%d\n' \
    "$dauer" "$MODUS" "$ZUSTELL_TAKT" "$AUFRAEUMEN" "$DATENSCHUTZLAUF" "$ENV_SCHLUESSEL_COUNT"
}

# ------------------------------ Hilfsfunktionen für Ausführung & K4-P1 ------------------------------------------
k4_wrapper_lauf() {
  local schritt="$1"
  local quelle="$2"
  local raw="$3"
  local actual="$4"
  local dauer="$5"
  local out_file="$BERICHT_DIR/k4-${quelle}.txt"
  local err_file="$TMP_RAW/wrapper-${quelle}.err"
  local w_rc=0

  "$NODE_BIN" "$WRAPPER" "$quelle" --zuordnung "$ZUORDNUNG" --exit "$actual" --datei "$raw" >"$out_file" 2>"$err_file" || w_rc=$?
  if [[ $w_rc -ne 0 ]]; then
    rm -f -- "$out_file"
    local exit_ziel=1
    if [[ $w_rc -eq 3 ]]; then exit_ziel=3; fi
    abbruch "$schritt" "$actual" WRAPPER_ABGELEHNT "$exit_ziel" "$dauer"
  fi
  chmod 600 "$out_file"
  WRAPPER_ANGEWANDT=true

  # Nur feste Zahlen aus dem BEREITS geschwärzten K4-BERICHT auslesen (nie aus raw)
  local parsed
  # shellcheck disable=SC2016
  parsed="$("$NODE_BIN" --input-type=module -e '
    import { readFileSync } from "node:fs";
    const quelle = process.argv[1];
    const t = readFileSync(process.argv[2], "utf8");
    const mF = t.match(/^Zeilen: (\d{1,7}), davon ENTFERNT: (\d{1,7}), davon mit Stufenwort: (\d{1,7})$/m);
    const mR = t.match(/^Räume: (\d{1,7})$/m);
    const out = {
      entfernt: mF ? Number(mF[2]) : 0,
      stufe: mF ? Number(mF[3]) : 0,
      raeume: mR ? Number(mR[1]) : 0,
      abgl: "",
    };
    if (quelle === "abgleich") {
      const mA = t.match(/^Abgleich: gleich=(\d{1,7}) abweichend=(\d{1,7}) fehlend=(\d{1,7}) nachStart=(\d{1,7}) ausgelassen=(\d{1,7}) ok=(ja|nein)$/m);
      if (mA) out.abgl = `${mA[1]},${mA[2]},${mA[3]},${mA[4]},${mA[5]},${mA[6] === "ja" ? "true" : "false"}`;
    }
    process.stdout.write(`${out.entfernt} ${out.stufe} ${out.raeume} ${out.abgl}`);
  ' "$quelle" "$out_file")"
  local e_n s_n r_n ab_s
  read -r e_n s_n r_n ab_s <<<"$parsed"
  ENTFERNT_ZEILEN=$(( ENTFERNT_ZEILEN + e_n ))
  ENTFERNT_STUFE=$(( ENTFERNT_STUFE + s_n ))
  if [[ $r_n -gt $RAEUME_GEZAEHLT ]]; then RAEUME_GEZAEHLT=$r_n; fi
  if [[ -n "$ab_s" ]]; then
    IFS=',' read -r ABGL_GLEICH ABGL_ABWEICHEND ABGL_FEHLEND ABGL_NACHSTART ABGL_AUSGELASSEN ABGL_OK <<<"$ab_s"
  fi
  cat "$out_file"
  if [[ $s_n -gt 0 ]]; then
    abbruch "$schritt" 1 WRAPPER_ABGELEHNT 1 "$dauer"
  fi
}

einfach_schritt() {
  local id="$1"
  local erwartet="$2"
  local befund_fehler="$3"
  shift 3
  local start_s dauer actual=0 raw="$TMP_RAW/${id}.raw"
  start_s="$(date +%s)"
  ST_ERWARTET[$id]="$erwartet"
  "$@" >"$raw" 2>&1 || actual=$?
  dauer=$(( $(date +%s) - start_s ))
  if [[ $actual -ne $erwartet ]]; then
    abbruch "$id" "$actual" "$befund_fehler" 1 "$dauer"
  fi
  ST_STATUS[$id]="bestanden"
  ST_ACTUAL[$id]="$actual"
  ST_DAUER[$id]="$dauer"
  ST_BEFUND[$id]="OK"
  printf 'SCHRITT %s expected=%d actual=%d dauer_s=%d status=BESTANDEN\n' "$id" "$erwartet" "$actual" "$dauer"
}

# ------------------------------ K0 ausführen --------------------------------------------------------------------
k0_pruefen

if [[ "$MODUS" == "trocken" ]]; then
  printf 'PLAN K0–K11 (Trockenlauf, keine Befehle ausgefuehrt):\n'
  for id in "${SCHRITT_IDS[@]}"; do
    if [[ "$id" != "K0" ]]; then
      ST_ERWARTET[$id]=0
      ST_STATUS[$id]="nicht_ausgefuehrt"
      ST_BEFUND[$id]="NICHT_AUSGEFUEHRT"
      printf 'PLAN %s expected=0\n' "$id"
    fi
  done
  ERGEBNIS="nicht_ausgefuehrt"
  ergebnis_schreiben
  exit 0
fi

# Arbeitsordner für Rohausgaben (wird im Trap gelöscht) und geschwärzte Berichte
TMP_RAW="$(mktemp -d "${TMPDIR:-/tmp}/k4-ablauf-raw.XXXXXX")"
chmod 700 "$TMP_RAW"
if [[ -z "$BERICHT_DIR" ]]; then
  BERICHT_DIR="$(mktemp -d "${TMPDIR:-/tmp}/k4-ablauf-berichte.XXXXXX")"
else
  mkdir -p "$BERICHT_DIR"
fi
chmod 700 "$BERICHT_DIR"
if [[ -z "$ZUSTAND" ]]; then
  ZUSTAND="$TMP_RAW/zustand"
  mkdir -p "$ZUSTAND"
  chmod 700 "$ZUSTAND"
fi

# Einheitliche Laufzeitumgebung ohne Mail/Push und ohne CENTRIC_BASIS
basis_env=(
  env
  -u CENTRIC_BASIS
  CENTRIC_ZUSTELL_TAKT="$ZUSTELL_TAKT"
  CENTRIC_AUFRAEUMEN="$AUFRAEUMEN"
  CENTRIC_DATENSCHUTZLAUF="$DATENSCHUTZLAUF"
  TZ=UTC
)

# ------------------------------ K1–K11 (synthetisch) ------------------------------------------------------------
lauf_synthetisch() {
  local raw rc start_s dauer

  einfach_schritt K1 0 SICHERUNG_FEHLER "${basis_env[@]}" "$RUNNER" K1
  einfach_schritt K2 0 EXIT_UNERWARTET "${basis_env[@]}" "$RUNNER" K2

  # K3 (S0 sichern + Dauer)
  einfach_schritt K3 0 SICHERUNG_FEHLER "${basis_env[@]}" "$RUNNER" K3
  K3_DAUER="${ST_DAUER[K3]}"

  # K4 (a: betriebskennungen, start: startprotokoll, abgleich, probe) — ALLE durch K4-P1 Wrapper
  local k4_start_s k4_dauer=0
  k4_start_s="$(date +%s)"
  ST_ERWARTET[K4]=0

  raw="$TMP_RAW/K4a.raw"; rc=0; start_s="$(date +%s)"
  "${basis_env[@]}" "$RUNNER" K4a >"$raw" 2>&1 || rc=$?
  dauer=$(( $(date +%s) - start_s ))
  BK_EXIT="$rc"
  k4_wrapper_lauf K4 betriebskennungen "$raw" "$rc" $(( $(date +%s) - k4_start_s ))
  if [[ $rc -ne 0 ]]; then
    local bcode="EXIT_UNERWARTET"
    if [[ $rc -eq 1 ]]; then bcode="KENNUNG_KEIN_STRING"; fi
    if [[ $rc -eq 3 ]]; then bcode="ISOLATION_VERLETZT"; fi
    abbruch K4 "$rc" "$bcode" 1 $(( $(date +%s) - k4_start_s ))
  fi

  raw="$TMP_RAW/K4-start.raw"; rc=0
  "${basis_env[@]}" "$RUNNER" K4-start >"$raw" 2>&1 || rc=$?
  k4_wrapper_lauf K4 startprotokoll "$raw" "$rc" $(( $(date +%s) - k4_start_s ))
  if [[ $rc -ne 0 ]]; then
    abbruch K4 "$rc" EXIT_UNERWARTET 1 $(( $(date +%s) - k4_start_s ))
  fi
  K4_BILD_START_OK=1

  raw="$TMP_RAW/K4-abgleich.raw"; rc=0
  "${basis_env[@]}" "$RUNNER" K4-abgleich >"$raw" 2>&1 || rc=$?
  k4_wrapper_lauf K4 abgleich "$raw" "$rc" $(( $(date +%s) - k4_start_s ))
  if [[ $rc -ne 0 || "$ABGL_OK" != "true" ]]; then
    abbruch K4 "$rc" ABGLEICH_ABWEICHUNG 1 $(( $(date +%s) - k4_start_s ))
  fi

  raw="$TMP_RAW/K4-probe.raw"; rc=0
  "${basis_env[@]}" "$RUNNER" K4-probe >"$raw" 2>&1 || rc=$?
  PROBE_EXIT="$rc"
  k4_wrapper_lauf K4 migrationsprobe "$raw" "$rc" $(( $(date +%s) - k4_start_s ))
  if [[ $rc -ne 0 ]]; then
    abbruch K4 "$rc" PROBE_FEHLGESCHLAGEN 1 $(( $(date +%s) - k4_start_s ))
  fi

  k4_dauer=$(( $(date +%s) - k4_start_s ))
  ST_STATUS[K4]="bestanden"
  ST_ACTUAL[K4]=0
  ST_DAUER[K4]="$k4_dauer"
  ST_BEFUND[K4]="OK"
  printf 'SCHRITT K4 expected=0 actual=0 dauer_s=%d status=BESTANDEN\n' "$k4_dauer"

  einfach_schritt K5 0 EXIT_UNERWARTET "${basis_env[@]}" "$RUNNER" K5
  einfach_schritt K6 0 EXIT_UNERWARTET "${basis_env[@]}" "$RUNNER" K6
  K6_NOTBETRIEB="unzulaessig"

  # K7 (Datenrücksprung + Epoche prüfen, nie Rohzeilen drucken)
  einfach_schritt K7 0 EXIT_UNERWARTET "${basis_env[@]}" "$RUNNER" K7
  K7_DAUER="${ST_DAUER[K7]}"
  if grep -q "Schlüsselepoche erneuert" "$TMP_RAW/K7.raw"; then
    K7_EPOCHE="true"
  else
    K7_EPOCHE="false"
  fi

  einfach_schritt K8 0 EXIT_UNERWARTET "${basis_env[@]}" "$RUNNER" K8
  einfach_schritt K9 0 EXIT_UNERWARTET "${basis_env[@]}" "$RUNNER" K9

  # K10 (restic: Ablage sichern + prüfen, Widerrufbuch 3x + Probe)
  local k10_start_s
  k10_start_s="$(date +%s)"
  ST_ERWARTET[K10]=0
  for sub in K10a K10b K10c-1 K10c-2 K10c-3 K10d; do
    raw="$TMP_RAW/${sub}.raw"; rc=0
    "${basis_env[@]}" "$RUNNER" "$sub" >"$raw" 2>&1 || rc=$?
    if [[ $rc -ne 0 ]]; then
      abbruch K10 "$rc" SICHERUNG_FEHLER 1 $(( $(date +%s) - k10_start_s ))
    fi
  done
  dauer=$(( $(date +%s) - k10_start_s ))
  ST_STATUS[K10]="bestanden"
  ST_ACTUAL[K10]=0
  ST_DAUER[K10]="$dauer"
  ST_BEFUND[K10]="OK"
  printf 'SCHRITT K10 expected=0 actual=0 dauer_s=%d status=BESTANDEN\n' "$dauer"

  einfach_schritt K11 0 EXIT_UNERWARTET "${basis_env[@]}" "$RUNNER" K11
  KOPIE_GELOESCHT="true"
}

# ------------------------------ K1–K11 (lokal-docker, nur lokal beim Betreiber) ---------------------------------
lauf_docker() {
  local raw rc k4_start_s dauer
  # K1: Eingangssicherung prüfen (ohne Netz, read-only)
  einfach_schritt K1 0 SICHERUNG_FEHLER "${basis_env[@]}" "$NODE_BIN" "$WURZEL/werkzeug/ablage-sicherung.mjs" pruefen --sicherung "$SICH_EIN"

  # K2: Altbild 274bfa0 starten (ohne Netz), Bestände zählen, stoppen
  einfach_schritt K2 0 EXIT_UNERWARTET "$DOCKER_BIN" run --rm --network none --read-only --cap-drop ALL \
    --security-opt no-new-privileges --name "$K2_NAME" \
    -v "$DATEN:/data:ro" -v "$WURZEL/deploy/sicherung/hilfen:/hilfen:ro" \
    "$ALT_BILD" node /hilfen/bestaende-zaehlen.mjs

  # K3: Stand S0 sichern + Dauer
  mkdir -p "$SICH_AUS"
  chmod 700 "$SICH_AUS"
  einfach_schritt K3 0 SICHERUNG_FEHLER "${basis_env[@]}" "$NODE_BIN" "$WURZEL/werkzeug/ablage-sicherung.mjs" sichern --quelle "$DATEN" --ziel "$SICH_AUS" --ruhe 0
  K3_DAUER="${ST_DAUER[K3]}"
  S0_PFAD="$("$NODE_BIN" --input-type=module -e '
    import { readFileSync } from "node:fs";
    const t = readFileSync(process.argv[1], "utf8");
    const m = t.match(/Sicherung vollständig: (.+)/);
    if (m) process.stdout.write(m[1].trim());
  ' "$TMP_RAW/K3.raw")"
  if [[ -z "$S0_PFAD" ]]; then
    abbruch K3 1 SICHERUNG_FEHLER 1 "$K3_DAUER"
  fi

  # K4: Betriebskennungen -> Startprotokoll -> Abgleich -> Migrationsprobe (alles durch K4-P1)
  k4_start_s="$(date +%s)"
  ST_ERWARTET[K4]=0

  raw="$TMP_RAW/K4a.raw"; rc=0
  "${basis_env[@]}" "$NODE_BIN" "$WURZEL/deploy/betriebskennungen-pruefen.mjs" "$DATEN" >"$raw" 2>&1 || rc=$?
  BK_EXIT="$rc"
  k4_wrapper_lauf K4 betriebskennungen "$raw" "$rc" $(( $(date +%s) - k4_start_s ))
  if [[ $rc -ne 0 ]]; then
    local bcode="EXIT_UNERWARTET"
    if [[ $rc -eq 1 ]]; then bcode="KENNUNG_KEIN_STRING"; fi
    if [[ $rc -eq 3 ]]; then bcode="ISOLATION_VERLETZT"; fi
    abbruch K4 "$rc" "$bcode" 1 $(( $(date +%s) - k4_start_s ))
  fi

  START_MS="$(date +%s)000"
  raw="$TMP_RAW/K4-start.raw"; rc=0
  "$DOCKER_BIN" run -d --network none --cap-drop ALL --security-opt no-new-privileges \
    --name "$K4_NAME" --env-file "$ENV_DATEI" \
    -e "CENTRIC_ZUSTELL_TAKT=$ZUSTELL_TAKT" -e "CENTRIC_AUFRAEUMEN=$AUFRAEUMEN" -e "CENTRIC_DATENSCHUTZLAUF=$DATENSCHUTZLAUF" \
    -v "$DATEN:/data" -v "$ZUSTAND:/zustand" \
    "$KANDIDAT_BILD" >/dev/null 2>&1 || rc=$?
  if [[ $rc -ne 0 ]]; then
    abbruch K4 "$rc" EXIT_UNERWARTET 1 $(( $(date +%s) - k4_start_s ))
  fi
  sleep 5
  "$DOCKER_BIN" logs "$K4_NAME" >"$raw" 2>&1 || rc=$?
  k4_wrapper_lauf K4 startprotokoll "$raw" "$rc" $(( $(date +%s) - k4_start_s ))
  if [[ $rc -ne 0 ]]; then
    "$DOCKER_BIN" rm -f "$K4_NAME" >/dev/null 2>&1 || true
    abbruch K4 "$rc" EXIT_UNERWARTET 1 $(( $(date +%s) - k4_start_s ))
  fi
  K4_BILD_START_OK=1

  raw="$TMP_RAW/K4-abgleich.raw"; rc=0
  "${basis_env[@]}" "$NODE_BIN" "$WURZEL/deploy/deploy-abgleich.mjs" "$S0_PFAD" "$DATEN" --start "$START_MS" >"$raw" 2>&1 || rc=$?
  k4_wrapper_lauf K4 abgleich "$raw" "$rc" $(( $(date +%s) - k4_start_s ))
  if [[ $rc -ne 0 || "$ABGL_OK" != "true" ]]; then
    "$DOCKER_BIN" rm -f "$K4_NAME" >/dev/null 2>&1 || true
    abbruch K4 "$rc" ABGLEICH_ABWEICHUNG 1 $(( $(date +%s) - k4_start_s ))
  fi

  # Migrationsprobe im Netz-Namensraum des Kandidaten (weiterhin ohne Außennetz, --network none; schreibt Test-Sitzung in /data)
  raw="$TMP_RAW/K4-probe.raw"; rc=0
  "$DOCKER_BIN" run --rm --network "container:$K4_NAME" --read-only --cap-drop ALL --security-opt no-new-privileges \
    --env-file "$ENV_DATEI" -e "CENTRIC_APP=/app" -e "CENTRIC_DATEN=/data" -e "CENTRIC_ZUSTAND=/zustand" \
    -v "$DATEN:/data" -v "$ZUSTAND:/zustand" -v "$WURZEL/deploy:/probe-deploy:ro" \
    "$KANDIDAT_BILD" node /probe-deploy/migrationsprobe-lokal.mjs >"$raw" 2>&1 || rc=$?
  PROBE_EXIT="$rc"
  k4_wrapper_lauf K4 migrationsprobe "$raw" "$rc" $(( $(date +%s) - k4_start_s ))
  "$DOCKER_BIN" rm -f "$K4_NAME" >/dev/null 2>&1 || true
  if [[ $rc -ne 0 ]]; then
    abbruch K4 "$rc" PROBE_FEHLGESCHLAGEN 1 $(( $(date +%s) - k4_start_s ))
  fi

  dauer=$(( $(date +%s) - k4_start_s ))
  ST_STATUS[K4]="bestanden"
  ST_ACTUAL[K4]=0
  ST_DAUER[K4]="$dauer"
  ST_BEFUND[K4]="OK"
  printf 'SCHRITT K4 expected=0 actual=0 dauer_s=%d status=BESTANDEN\n' "$dauer"

  # K5: Fachprobe ist eine manuelle Interaktionsprüfung — stoppt hier fail-closed bis eine bestätigte Fachprobe vorliegt
  abbruch K5 1 EXIT_UNERWARTET 1 0
  # Vorgesehene Folge (wird nach K5-Abnahme freigeschaltet):
  # K6: Altbild $ALT_BILD mit --network none auf veränderten Daten prüfen (2FA nicht abgefragt dokumentieren)
  # K7: node werkzeug/ablage-sicherung.mjs wiederherstellen --sicherung "$S0_PFAD" --ziel "$DATEN" --ersetzen --zustand "$ZUSTAND"
  # K8: Kandidatenbild $KANDIDAT_BILD einmal starten und Sperren prüfen
  # K9: node werkzeug/ablage-sicherung.mjs widerrufbuch-vereinen --zustand "$ZUSTAND" --kopie "$WB_KOPIE" --daten "$DATEN"
  # K10: deploy/sicherung/sicherung-ausser-haus.sh, wiederherstellung-probe.sh, widerrufbuch-sicherung.sh (3x), widerrufbuch-probe.sh
  # K11: isolierte Kopie unter scratchpad/daten-mig entfernen (Löschvermerk)
}

if [[ "$MODUS" == "synthetisch" ]]; then
  lauf_synthetisch
else
  lauf_docker
fi

if [[ $SCHLUSS_GESCHRIEBEN -eq 0 ]]; then
  ERGEBNIS="bestanden"
  ergebnis_schreiben
  SCHLUSS_GESCHRIEBEN=1
fi
printf 'K4-ABLAUF BESTANDEN modus=%s\n' "$MODUS"
exit 0
