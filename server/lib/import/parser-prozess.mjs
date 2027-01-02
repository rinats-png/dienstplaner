/* ==========================================================================
   IMP-2 — Isolation des Parsers in einem eigenen Kindprozess
   (Review 561dd32, H1 / Entscheidung E-A; Vertrag: docs/acc45/IMPORT-VERTRAG.md §4)

   Vorher lief der Parser in einem Worker-Thread im Server-Prozess. Dessen
   Heap-Grenze (resourceLimits) erfasst Speicher außerhalb des JS-Heaps
   (Buffer/ArrayBuffer) nicht, und ein nativer Absturz im Worker beendet den
   ganzen Server. Jetzt läuft jede Datei in einem eigenen Node-Prozess:

   - Programm: dieselbe Node-Binärdatei (process.execPath), feste Argumente,
     ohne Shell-Option von spawn, keine Umgebungsvariablen des Servers (insb. kein NODE_OPTIONS).
   - Heap des Kindes: --max-old-space-size=256 (KIND_HEAP_MB).
   - Linux: zusätzlich Adressraum-Limit über die Shell (ulimit -v, ADRESSRAUM_KB,
     Standard 1.500.000 KB; Umgebungsvariable CENTRIC_IMPORT_ADRESSRAUM_KB, 0 = aus).
     Andere Systeme (Windows, nur Entwicklung): ohne Adressraum-Limit.
   - Wandzeit: zeitMs (Standard 20 s), danach SIGKILL und Antwort ZEITLIMIT.
   - Ein-/Ausgabe: Eingabe über stdin (4 Byte Kopflänge, Kopf-JSON, Dateibytes);
     Ergebnis über stdout als JSON, höchstens ausgabeMax Byte (sonst Kill).
     stderr wird nur zur Einordnung des Abbruchs gelesen (höchstens 16 KB) und verworfen.
   Der Server-Prozess überlebt jeden Absturz des Kindes; das Kind wird immer
   beendet und von Node eingesammelt (kein Zombie).
   Dieses Modul startet nur den Parser; es öffnet keine Netzverbindung und
   schreibt keine Datei.
   ========================================================================== */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const MB = 1024 * 1024;
export const KIND_HEAP_MB = 256;
export const ADRESSRAUM_KB_STANDARD = 1500000;
export const AUSGABE_MAX_BYTES = 128 * MB;
const STDERR_MAX = 16 * 1024;
const SPEICHER_RE = /heap out of memory|Reached heap limit|Allocation failed|out of memory|ERR_MEMORY_ALLOCATION_FAILED|Array buffer allocation failed|std::bad_alloc/i;

/** Laufende Kindprozesse (für Prüfungen und Diagnose). */
const aktiv = new Set();
export const aktiveKinder = () => [...aktiv].map((k) => k.pid);

/* Globale Grenze gleichzeitiger Parser-Kindprozesse (IMP-3-Auflage 3 / W29-01B).
   Gemeinsam genutzt von parseDatei, parseAltplanDatei, parseAltplanTextDatei (parser.mjs)
   und parseDokumentDatei (hier). Überzählige Aufrufe warten nicht, sondern werden sofort
   mit ZU_VIEL_GLEICHZEITIG abgewiesen (HTTP 503). */
export const PARSER_GLEICHZEITIG_MAX = 2;
let laufendeParser = 0;
export const _parserAktiv = () => laufendeParser;
const ZU_VIEL_GLEICHZEITIG_TEXT = "Gerade werden zu viele Dateien gleichzeitig gelesen. Bitte in einigen Sekunden noch einmal versuchen.";

/** Führt `fn` nur aus, solange weniger als PARSER_GLEICHZEITIG_MAX Parser-Aufrufe laufen. */
export async function mitParserPlatz(fn) {
  if (laufendeParser >= PARSER_GLEICHZEITIG_MAX) {
    return { ok: false, code: "ZU_VIEL_GLEICHZEITIG", nachricht: ZU_VIEL_GLEICHZEITIG_TEXT };
  }
  laufendeParser += 1;
  try { return await fn(); } finally { laufendeParser -= 1; }
}

/* Nachreview 6319586, Befund 2: Obergrenze 4 GB. Größere Werte heben das Limit praktisch auf; sie werden
   auf 4 GB geklemmt. 0 (= aus) bleibt als bewusste Betreiberentscheidung möglich, wird aber gemeldet. Nie still. */
export const ADRESSRAUM_KB_MAX = 4 * 1024 * 1024;

/** Adressraum-Limit in KB (nur Linux), 0 = aus. Auffällige Werte werden mit console.warn gemeldet. */
export function adressraumKb(plattform = process.platform, env = process.env) {
  if (plattform !== "linux") return 0;
  const roh = env.CENTRIC_IMPORT_ADRESSRAUM_KB;
  if (roh === undefined || roh === "") return ADRESSRAUM_KB_STANDARD;
  const n = Number(roh);
  if (!Number.isInteger(n) || n < 0) {
    console.warn(`Import-Parser: CENTRIC_IMPORT_ADRESSRAUM_KB="${String(roh).slice(0, 20)}" ist ungültig; es gilt der Standard ${ADRESSRAUM_KB_STANDARD} KB.`);
    return ADRESSRAUM_KB_STANDARD;
  }
  if (n === 0) {
    console.warn("Import-Parser: CENTRIC_IMPORT_ADRESSRAUM_KB=0 – Kindprozesse laufen ohne Adressraum-Limit (nur Heap- und Zeitgrenze).");
    return 0;
  }
  if (n > ADRESSRAUM_KB_MAX) {
    console.warn(`Import-Parser: CENTRIC_IMPORT_ADRESSRAUM_KB=${n} ist unplausibel groß; auf ${ADRESSRAUM_KB_MAX} KB (4 GB) geklemmt.`);
    return ADRESSRAUM_KB_MAX;
  }
  return n;
}

/** Programm und Argumente des Kindes (fest; keine Teile der Eingabe). */
export function kindBefehl(skriptPfad, heapMb, kb) {
  /* Review 6e-fix7 (Befund 2): ungültige Grenze nie still ohne Adressraumlimit starten. */
  if (!Number.isSafeInteger(kb) || kb < 0) throw new TypeError("Adressraumgrenze ist keine nichtnegative Ganzzahl");
  const node = [`--max-old-space-size=${heapMb}`, "--disallow-code-generation-from-strings", skriptPfad];
  if (kb > 0) {
    /* sh -c '…' sh <kb> <node> <args…>: ulimit setzen, danach ersetzt exec die Shell durch Node
       (die Prozessnummer ist damit die des Node-Kindes; Kill trifft Node direkt). */
    return { programm: "/bin/sh", argumente: ["-c", 'ulimit -v "$1" || exit 70; shift; exec "$@"', "sh", String(kb), process.execPath, ...node] };
  }
  return { programm: process.execPath, argumente: node };
}

/** Minimale Umgebung für das Kind. */
function umgebung() {
  const env = {};
  if (process.platform === "win32") {
    for (const k of ["SystemRoot", "SYSTEMROOT", "windir"]) if (process.env[k]) env[k] = process.env[k];
  }
  return env;
}

/**
 * Führt das Kindskript aus.
 * @returns {Promise<{ art: "ergebnis", wert: any } | { art: "zeitlimit" } | { art: "speicher" } | { art: "ausgabe" } | { art: "fehler", detail?: string }>}
 */
export function fuehreKindAus({ skript, kopf, daten, zeitMs, ausgabeMax = AUSGABE_MAX_BYTES, heapMb = KIND_HEAP_MB, kb = adressraumKb(), beiStart } = {}) {
  if (!Number.isSafeInteger(kb) || kb < 0) return Promise.resolve({ art: "fehler", detail: "Adressraum" });
  return new Promise((resolve) => {
    let fertig = false;
    let kind;
    let getoetet = false;
    const ende = (e) => {
      if (fertig) return;
      fertig = true;
      clearTimeout(timer);
      resolve(e);
    };
    const toeten = () => {
      if (kind && kind.exitCode === null && kind.signalCode === null) {
        getoetet = true;
        try { kind.kill("SIGKILL"); } catch { /* bereits beendet */ }
      }
    };
    const timer = setTimeout(() => { toeten(); ende({ art: "zeitlimit" }); }, zeitMs);
    const pfad = skript instanceof URL ? fileURLToPath(skript) : String(skript);
    const { programm, argumente } = kindBefehl(pfad, heapMb, kb);
    try {
      kind = spawn(programm, argumente, { stdio: ["pipe", "pipe", "pipe"], env: umgebung(), windowsHide: true, shell: false });
    } catch {
      return ende({ art: "fehler", detail: "Start" });
    }
    aktiv.add(kind);
    if (typeof beiStart === "function" && kind.pid) beiStart(kind.pid);
    const aus = [];
    let ausLaenge = 0;
    let fehlerText = "";
    kind.stdout.on("data", (d) => {
      if (fertig) return;
      ausLaenge += d.length;
      if (ausLaenge > ausgabeMax) { toeten(); aus.length = 0; return ende({ art: "ausgabe" }); }
      aus.push(d);
    });
    kind.stderr.on("data", (d) => { if (fehlerText.length < STDERR_MAX) fehlerText += String(d).slice(0, STDERR_MAX - fehlerText.length); });
    kind.stdin.on("error", () => { /* Kind schon beendet (EPIPE): Ausgang zählt */ });
    kind.on("error", () => { toeten(); ende({ art: "fehler", detail: "Start" }); });
    kind.on("close", (code, signal) => {
      aktiv.delete(kind);
      if (fertig) return;
      if (code === 0 && !signal) {
        try {
          return ende({ art: "ergebnis", wert: JSON.parse(Buffer.concat(aus).toString("utf8")) });
        } catch {
          return ende({ art: "fehler", detail: "Ausgabe" });
        }
      }
      /* Exit 70: ulimit ließ sich nicht setzen → kein Lauf ohne Limit, sondern Fehler (fail closed). */
      if (code !== 70 && (SPEICHER_RE.test(fehlerText) || (signal === "SIGKILL" && !getoetet))) return ende({ art: "speicher" });
      return ende({ art: "fehler", detail: signal || String(code) });
    });
    const kopfBytes = Buffer.from(JSON.stringify(kopf ?? {}), "utf8");
    const laenge = Buffer.alloc(4);
    laenge.writeUInt32BE(kopfBytes.length, 0);
    kind.stdin.write(laenge);
    kind.stdin.write(kopfBytes);
    kind.stdin.end(daten && daten.length ? daten : undefined);
  });
}

/* ALT-02: isolierter Kindprozess-Einstieg für DOCX/ODT/.doc-Dokumenttabellen
   (gleiche Heap-, Adressraum-, Zeit- und Ausgabegrenzen; kein LibreOffice). */
const DOKUMENT_SKRIPT = new URL("./dokument-tabellen.mjs", import.meta.url);
const DOKUMENT_DATEI_MAX_BYTES = 10 * MB;
const DOKUMENT_ZEIT_MS = 20000;
const dokFehler = (code, nachricht) => ({ ok: false, code, nachricht });
const DOK_FEHLGESCHLAGEN = () => dokFehler("VERARBEITUNG_FEHLGESCHLAGEN", "Die Datei konnte nicht verarbeitet werden.");

function pruefeDokumentErgebnis(w) {
  if (!w || typeof w !== "object" || Array.isArray(w)) return DOK_FEHLGESCHLAGEN();
  if (w.ok === false) {
    return typeof w.code === "string" && typeof w.nachricht === "string" ? dokFehler(w.code, w.nachricht) : DOK_FEHLGESCHLAGEN();
  }
  if (w.ok === true && (w.format === "docx" || w.format === "odt") && Array.isArray(w.tabellen) && Array.isArray(w.bilder) && Array.isArray(w.hinweise)) {
    return { ok: true, format: w.format, tabellen: w.tabellen, bilder: w.bilder, hinweise: w.hinweise };
  }
  return DOK_FEHLGESCHLAGEN();
}

export async function parseDokumentDatei({ buffer, name = "", grenzen } = {}, intern = {}) {
  return mitParserPlatz(async () => {
    if (!buffer || !(buffer instanceof Uint8Array)) return dokFehler("EINGABE_UNGUELTIG", "Es wurde keine Datei übergeben.");
    const maxBytes = grenzen && typeof grenzen.dateiBytes === "number" && Number.isFinite(grenzen.dateiBytes) && grenzen.dateiBytes > 0
      ? grenzen.dateiBytes : DOKUMENT_DATEI_MAX_BYTES;
    if (buffer.length === 0) return dokFehler("LEER", "Die Datei ist leer.");
    if (buffer.length > maxBytes) {
      return dokFehler("DATEI_ZU_GROSS", `Die Datei ist zu groß (erlaubt sind höchstens ${Math.round(maxBytes / MB)} MB).`);
    }
    const zeitMs = grenzen && typeof grenzen.zeitMs === "number" && Number.isFinite(grenzen.zeitMs) && grenzen.zeitMs > 0
      ? grenzen.zeitMs : DOKUMENT_ZEIT_MS;
    const lauf = await fuehreKindAus({
      skript: intern.skript ?? DOKUMENT_SKRIPT,
      kopf: { name: String(name ?? ""), grenzen },
      daten: buffer,
      zeitMs,
      ausgabeMax: intern.ausgabeMax,
      kb: intern.kb,
      beiStart: intern.beiStart,
    });
    switch (lauf.art) {
      case "ergebnis": return pruefeDokumentErgebnis(lauf.wert);
      case "zeitlimit": return dokFehler("ZEITLIMIT", "Die Verarbeitung der Datei hat zu lange gedauert und wurde abgebrochen. Bitte eine kleinere oder einfachere Datei verwenden.");
      case "speicher": return dokFehler("SPEICHERLIMIT", "Die Datei benötigt zu viel Arbeitsspeicher und wurde abgebrochen.");
      case "ausgabe": return dokFehler("TEXT_ZU_GROSS", "Das Ergebnis der Datei ist zu groß (zu viel Text). Sie wird aus Sicherheitsgründen nicht verarbeitet.");
      default: return DOK_FEHLGESCHLAGEN();
    }
  });
}
