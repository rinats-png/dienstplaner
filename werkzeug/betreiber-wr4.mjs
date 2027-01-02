#!/usr/bin/env node
/* ==========================================================================
   BETREIBER-WR4-CLI (§ 20 WR-4, UB-05-BE06) — Zweitfreigabe offline verwalten

   Offline-Betreiberwerkzeug für die Vier-Augen-Wiederherstellung nach § 20 WR-4
   (`server/lib/betreiber-wiederherstellung.mjs`). Keine Netzaufrufe, keine
   Stellvertreter-Logik aus E7-W, kein Mastercode, kein E-Mail-only/SMS-Reset.

   Unterbefehle:
     vertrauensperson-setzen      Benennt eine ausdrückliche Vertrauensperson
     vertrauensperson-widerrufen  Widerruft eine Vertrauensperson und deren Fälle
     fall-eroeffnen               Eröffnet einen WR-4-Wiederherstellungsfall
     fall-freigeben               Erteilt die Zweitfreigabe (liefert Einmal-Token)
     fall-zurueckziehen           Zieht einen offenen oder freigegebenen Fall zurück
     status                       Prüft Vorgangsbuch und zeigt bereinigten Stand

   Sicherheit (fail-closed):
     - Aktivierende Schreibbefehle (vertrauensperson-setzen, fall-eroeffnen,
       fall-freigeben) erfordern CENTRIC_BETREIBER_WR4_FREIGABE=1; Widerruf
       und Fall-Rückzug sind jederzeit offline möglich. Alle Schreibbefehle
       erfordern CENTRIC_DATEN, CENTRIC_PFEFFER und ein nicht überlappendes
       CENTRIC_ZUSTAND.
     - Eingabe-Geheimnisse (Betreibercode, Zugangskennung, Faktor-ID,
       CENTRIC_PFEFFER) werden niemals in stdout, stderr, Trockenläufen oder
       Fehlermeldungen ausgegeben.
     - Der Server muss vor Schreibbefehlen gestoppt sein (Prozesssperre).

   Ausgang: 0 = Erfolg, 1 = abgelehnt / Fehler (nichts verändert).
   ========================================================================== */

import path from "node:path";
import { pathToFileURL } from "node:url";
import { getStore } from "../server/lib/ablage.mjs";
import {
  WR4_AKTENZEICHEN_MUSTER,
  WR4_END_EREIGNISSE,
  WR4_FREIGABE_SPERR_EREIGNISSE,
  WR4_VERBOTENE_VERFAHREN,
  WR4_VERFAHREN,
  wr4BuchLesen,
  wr4FallEroeffnen,
  wr4FallFreigeben,
  wr4FallKennungLesen,
  wr4FallZurueckziehen,
  wr4SchalterAn,
  wr4VertrauenspersonenListe,
  wr4VertrauenspersonHinterlegen,
  wr4VertrauenspersonWiderrufen,
  wr4VierAugenPruefen,
  wr4VpImBuchGueltig,
  wr4WirksamerStand,
} from "../server/lib/betreiber-wiederherstellung.mjs";
import { betreiberZweifaktorId } from "../server/lib/betreiber-zweifaktor.mjs";
import { ablageSchluessel, altHash } from "../server/lib/codes.mjs";
import { alleKontenStreng, kontoLesenStreng } from "../server/lib/konten.mjs";
import { pfefferGegenpruefen, NICHT_PRUEFBAR } from "../server/lib/pfeffer-pruefen.mjs";
import { ablageBelegen } from "../server/lib/prozesssperre.mjs";
import { epocheDateiLesen, EpochenFehler, zustandsVerzeichnis } from "../server/lib/schluesselepoche.mjs";
import { istWiderrufenLesend } from "../server/lib/widerrufbuch.mjs";
import { zweifaktorStand } from "../server/lib/zweifaktor.mjs";
import { ueberschreiben, verdecktLesen } from "./verdeckte-eingabe.mjs";

const VP_ID_MUSTER = /^vp-[0-9a-f]{16}$/;
const UNTERBEFEHLE = Object.freeze([
  "vertrauensperson-setzen",
  "vertrauensperson-widerrufen",
  "fall-eroeffnen",
  "fall-freigeben",
  "fall-zurueckziehen",
  "status",
]);

const GEHEIM_CLI_FLAGS = Object.freeze([
  "--zugang",
  "--faktor",
  "--traeger-zugang",
  "--traeger-faktor",
]);

/** Flag-Definitionen je Unterbefehl (strikte Positivliste, fail-closed). */
const BEFEHL_OPTIONEN = {
  "vertrauensperson-setzen": {
    werte: new Set([
      "--person",
      "--zugang",
      "--faktor",
      "--verfahren",
      "--hinterlegt-von",
      "--notiz",
      "--traeger-id",
      "--traeger-person",
      "--traeger-zugang",
      "--traeger-faktor",
    ]),
    schalter: new Set(["--dry-run", "--stdin", "--help", "-h", "--hilfe"]),
  },
  "fall-eroeffnen": {
    werte: new Set([
      "--traeger-id",
      "--traeger-person",
      "--traeger-zugang",
      "--traeger-faktor",
    ]),
    schalter: new Set(["--dry-run", "--stdin", "--help", "-h", "--hilfe"]),
  },
  "fall-freigeben": {
    werte: new Set([
      "--fall",
      "--vp",
      "--zugang",
      "--faktor",
      "--verfahren",
      "--aktenzeichen",
    ]),
    schalter: new Set(["--dry-run", "--stdin", "--help", "-h", "--hilfe"]),
  },
  "vertrauensperson-widerrufen": {
    werte: new Set(["--vp", "--von", "--grund"]),
    schalter: new Set(["--dry-run", "--help", "-h", "--hilfe"]),
  },
  "fall-zurueckziehen": {
    werte: new Set(["--fall", "--von", "--grund"]),
    schalter: new Set(["--dry-run", "--help", "-h", "--hilfe"]),
  },
  status: {
    werte: new Set(["--fall"]),
    schalter: new Set(["--dry-run", "--help", "-h", "--hilfe"]),
  },
};

/** Bereinigte Bedienhilfe ohne jegliche Geheimnisse. */
export function hilfetext() {
  return [
    "Verwendung: node werkzeug/betreiber-wr4.mjs <unterbefehl> [optionen]",
    "",
    "Unterbefehle:",
    "  vertrauensperson-setzen      Vertrauensperson im WR-4-Register hinterlegen",
    "  vertrauensperson-widerrufen  Vertrauensperson und laufende Fälle widerrufen",
    "  fall-eroeffnen               WR-4-Wiederherstellungsfall eröffnen",
    "  fall-freigeben               Zweitfreigabe für offenen Fall erteilen",
    "  fall-zurueckziehen           Offenen oder freigegebenen Fall zurückziehen",
    "  status                       Vorgangsbuch prüfen und bereinigten Stand zeigen",
    "",
    "Optionen für vertrauensperson-setzen:",
    "  --person <id>             Personenkennung der Vertrauensperson (Pflicht)",
    "  --zugang <kennung>        Zugangskennung der VP (oder Zeile 1 via --stdin)",
    "  --faktor <id>             Zweiter Faktor der VP (oder Zeile 2 via --stdin)",
    "  --verfahren <art>         persoenlich | rueckruf | hardware_token (Pflicht)",
    "  --hinterlegt-von <id>     Hinterlegende Person != --person (Pflicht)",
    "  --notiz <text>            Optionale Notiz",
    "  --traeger-person <id>     Optionale Gegenprüfung gegen Träger-Person",
    "  --traeger-zugang <k>      Optionale Gegenprüfung gegen Träger-Zugang",
    "  --traeger-faktor <id>     Optionale Gegenprüfung gegen Träger-Faktor",
    "  --traeger-id <id>         Optionale Träger-ID für Gegenprüfung",
    "",
    "Optionen für vertrauensperson-widerrufen:",
    "  --vp <vp-…>               VP-ID aus dem Register (Pflicht)",
    "  --von <id>                Widerrufende Person (Pflicht)",
    "  --grund <text>            Optionaler Grund (Vorgabe: widerrufen)",
    "",
    "Optionen für fall-eroeffnen:",
    "  (Betreibercode auf Zeile 1 via stdin/Pipe ODER explizite Träger-Flags)",
    "  --stdin                   Betreibercode verdeckt von stdin lesen",
    "  --traeger-id <id>         Explizite Träger-ID",
    "  --traeger-person <id>     Explizite Träger-Person",
    "  --traeger-zugang <k>      Explizite Träger-Zugangskennung",
    "  --traeger-faktor <id>     Explizite Träger-Faktorkennung (Vorgabe: keiner)",
    "",
    "Optionen für fall-freigeben:",
    "  --fall <W-…>              Gültige WR-4-Fallkennung (Pflicht)",
    "  --vp <vp-…>               VP-ID aus dem Register (Pflicht)",
    "  --verfahren <art>         persoenlich | rueckruf | hardware_token (Pflicht)",
    "  --aktenzeichen <az>       Referenz der Identitätsprüfung (Pflicht)",
    "  --zugang <kennung>        Zugangskennung der VP (oder Zeile 1 via --stdin)",
    "  --faktor <id>             Zweiter Faktor der VP (oder Zeile 2 via --stdin)",
    "",
    "Optionen für fall-zurueckziehen:",
    "  --fall <W-…>              Gültige WR-4-Fallkennung (Pflicht)",
    "  --von <id>                Zurückziehende Person (Pflicht)",
    "  --grund <text>            Optionaler Grund (Vorgabe: zurueckgezogen)",
    "",
    "Optionen für status:",
    "  --fall <W-…>              Optional auf einzelnen Fall filtern",
    "",
    "Allgemeine Optionen:",
    "  --dry-run                 Alle Prüfungen ausführen, nichts schreiben",
    "  --help, -h, --hilfe       Diese Hilfe anzeigen",
    "",
    "Erforderliche Umgebungsvariablen (außer --help):",
    "  CENTRIC_DATEN                     Pfad zum Datenordner",
    "  CENTRIC_PFEFFER                   Betriebs-Pfeffer (aus .env)",
    "  CENTRIC_ZUSTAND                   Externer Zustandsordner (nicht in CENTRIC_DATEN)",
    "  CENTRIC_BETREIBER_WR4_FREIGABE=1  Für vertrauensperson-setzen, fall-eroeffnen, fall-freigeben",
    "",
  ].join("\n");
}

const fehler = (text) => ({ ok: /** @type {const} */ (false), text: `FEHLER: ${text}\n` });
const personNorm = (w) => String(w ?? "").trim().toLowerCase();

/** Entfernt Steuerzeichen und schneidet sicher auf max Zeichen zu. */
function bereinigtKurz(wert, max = 120) {
  if (wert === null || wert === undefined) return "";
  let aus = "";
  const s = String(wert);
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    aus += c <= 31 || c === 127 ? " " : s[i];
  }
  const gekuerzt = aus.replace(/\s+/g, " ").trim();
  return gekuerzt.length > max ? gekuerzt.slice(0, max) : gekuerzt;
}

/**
 * Zerlegt und validiert CLI-Argumente strikt fail-closed.
 * @param {string[]} argv
 */
export function parseArgumente(argv) {
  const args = Array.isArray(argv) ? argv.map((x) => String(x)) : [];
  if (args.length === 0 || args[0] === "help" || args.includes("--help") || args.includes("-h") || args.includes("--hilfe")) {
    if (args.length === 0) {
      return { ok: false, grund: `Unterbefehl fehlt (${UNTERBEFEHLE.join(", ")}). --help für Hilfe.` };
    }
    return { ok: true, hilfe: true, befehl: "help", optionen: new Map(), schalter: new Set() };
  }

  const befehl = args[0];
  if (befehl.startsWith("-") || !UNTERBEFEHLE.includes(befehl)) {
    return {
      ok: false,
      grund: `Unbekannter Unterbefehl „${bereinigtKurz(befehl, 40)}“. Erlaubt: ${UNTERBEFEHLE.join(", ")}.`,
    };
  }

  const erlaubte = BEFEHL_OPTIONEN[befehl];
  /** @type {Map<string, string>} */
  const optionen = new Map();
  /** @type {Set<string>} */
  const schalter = new Set();

  for (let i = 1; i < args.length; i += 1) {
    const arg = args[i];
    if (!arg.startsWith("-")) {
      return { ok: false, grund: `Unerwartetes Argument „${bereinigtKurz(arg, 40)}“.` };
    }

    const eq = arg.indexOf("=");
    const name = eq >= 0 ? arg.slice(0, eq) : arg;

    if (name === "--code") {
      return {
        ok: false,
        grund: "--code ist als Argument gesperrt (Prozessliste). Betreibercode über Standardeingabe (Pipe) übergeben oder --traeger-* nutzen.",
      };
    }

    if (erlaubte.schalter.has(name)) {
      if (eq >= 0) return { ok: false, grund: `Schalter ${name} akzeptiert keinen Wert.` };
      if (schalter.has(name)) return { ok: false, grund: `Option mehrfach angegeben: ${name}.` };
      schalter.add(name);
      continue;
    }

    if (!erlaubte.werte.has(name)) {
      return { ok: false, grund: `Unbekannte Option für ${befehl}: ${bereinigtKurz(name, 40)}.` };
    }

    if (optionen.has(name)) {
      return { ok: false, grund: `Option mehrfach angegeben: ${name}.` };
    }

    let wert = "";
    if (eq >= 0) {
      wert = arg.slice(eq + 1);
    } else {
      if (i + 1 >= args.length || args[i + 1].startsWith("--")) {
        return { ok: false, grund: `Wert für Option ${name} fehlt.` };
      }
      wert = args[i + 1];
      i += 1;
    }

    if (!wert.trim()) {
      return { ok: false, grund: `Wert für Option ${name} darf nicht leer sein.` };
    }
    if (wert.includes("\0")) {
      return { ok: false, grund: `Ungültiges Zeichen in Option ${name}.` };
    }
    optionen.set(name, wert);
  }

  return { ok: true, hilfe: false, befehl, optionen, schalter };
}

/** Prüft das Verifikationsverfahren strikt gegen die Positiv- und Verbotsliste. */
function verfahrenPruefen(roh) {
  const v = String(roh || "").trim().toLowerCase();
  if (!v || WR4_VERBOTENE_VERFAHREN.includes(v) || !WR4_VERFAHREN.includes(v)) {
    return null;
  }
  return v;
}

/**
 * Liest die Schlüsselepoche strikt ohne Schreibzugriff (analog betreiber-wr4-status.mjs).
 * Erzeugt niemals eine neue schluessel-epoche.json; fehlende/defekte Epoche → fail-closed.
 * @returns {Promise<{gebunden: false} | {gebunden: true, epoche: string | null}>}
 */
async function faktorEpocheLesend(env, { erzwingePruefung = false } = {}) {
  const umgebung = String((env && env.NODE_ENV !== undefined ? env.NODE_ENV : process.env.NODE_ENV) || "").trim().toLowerCase();
  const epochePflicht = umgebung !== "development" && umgebung !== "test";
  if (!erzwingePruefung && !epochePflicht) return { gebunden: false };
  try {
    const gelesen = await epocheDateiLesen(zustandsVerzeichnis());
    return gelesen && typeof gelesen.epoche === "string" && gelesen.epoche
      ? { gebunden: true, epoche: gelesen.epoche }
      : { gebunden: true, epoche: null };
  } catch {
    return { gebunden: true, epoche: null };
  }
}

/** Prüft Pflichtumgebung und Zustandsverzeichnis (fail-closed ohne Pfad-/Geheimnisleak). */
function umgebungPruefen(env, { schreibend = false } = {}) {
  if (schreibend && !wr4SchalterAn(env)) {
    return {
      ok: false,
      grund: "WR-4 Zweitfreigabe ist deaktiviert (CENTRIC_BETREIBER_WR4_FREIGABE muss exakt „1“ sein).",
    };
  }
  const daten = String(env.CENTRIC_DATEN || "").trim();
  if (!daten || daten.includes("\0")) {
    return { ok: false, grund: "CENTRIC_DATEN fehlt (Pfad des Datenordners)." };
  }
  const ablage = String(env.CENTRIC_ABLAGE || "dateien").trim().toLowerCase();
  if (ablage !== "dateien") {
    return { ok: false, grund: `CENTRIC_ABLAGE=„${bereinigtKurz(ablage, 32)}“ ist ungültig — nur „dateien“ erlaubt.` };
  }
  const pfeffer = String(env.CENTRIC_PFEFFER || "");
  if (!pfeffer.trim()) {
    return { ok: false, grund: "CENTRIC_PFEFFER fehlt — ohne Betriebs-Pfeffer bricht WR-4 fail-closed ab." };
  }
  try {
    zustandsVerzeichnis();
  } catch (e) {
    if (e instanceof EpochenFehler) {
      return { ok: false, grund: bereinigtKurz(e.message, 120) || "Zustandsverzeichnis ist ungültig." };
    }
    return { ok: false, grund: "Zustandsverzeichnis ist ungültig." };
  }
  return { ok: true, daten, pfeffer };
}

/** Synchronisiert relevante CENTRIC_*-Variablen temporär für ablage/epoche-Helfer. */
async function mitUmgebung(env, fn) {
  if (env === process.env) return fn();
  const schluessel = [
    "CENTRIC_DATEN",
    "CENTRIC_ZUSTAND",
    "CENTRIC_ABLAGE",
    "CENTRIC_PFEFFER",
    "CENTRIC_BETREIBER_WR4_FREIGABE",
  ];
  /** @type {Record<string, string|undefined>} */
  const vorher = {};
  for (const k of schluessel) {
    vorher[k] = process.env[k];
    if (env[k] === undefined) delete process.env[k];
    else process.env[k] = env[k];
  }
  try {
    return await fn();
  } finally {
    for (const k of schluessel) {
      if (vorher[k] === undefined) delete process.env[k];
      else process.env[k] = vorher[k];
    }
  }
}

/** Liest Zeilen verdeckt (ohne Echo) und liefert getrimmte Strings; Caller löscht keine Geheimnisse in Logs. */
async function geheimZeilenLesen(fragen, io) {
  const ein = io.ein || process.stdin;
  const aus = io.aus || process.stderr;
  const puffer = await verdecktLesen(fragen, { ein, aus });
  try {
    return puffer.map((b) => b.toString("utf8").trim());
  } finally {
    ueberschreiben(...puffer);
  }
}

/** Führt eine Aktion optional unter der Offline-Prozesssperre aus (Schreibbefehle immer mit Sperre). */
async function mitOptionalerSperre(daten, mitSperre, arbeit) {
  if (!mitSperre) return arbeit();
  const sperre = await ablageBelegen(daten, { puls: false, wartenMs: 0 });
  if (!sperre.ok) return fehler(`${sperre.grund} Den Server zuerst stoppen.`);
  try {
    return await arbeit();
  } finally {
    await sperre.freigeben();
  }
}

async function cmdVertrauenspersonSetzen(parsed, env, io) {
  const dryRun = parsed.schalter.has("--dry-run");
  const umg = umgebungPruefen(env, { schreibend: true });
  if (!umg.ok) return fehler(umg.grund);

  const personId = bereinigtKurz(parsed.optionen.get("--person"), 80);
  const hinterlegtVon = bereinigtKurz(parsed.optionen.get("--hinterlegt-von"), 80);
  const verfahrenRoh = parsed.optionen.get("--verfahren");
  const verfahren = verfahrenPruefen(verfahrenRoh);
  const notizRaw = parsed.optionen.get("--notiz");
  const notiz = notizRaw ? bereinigtKurz(notizRaw, 120) : null;

  if (!personId) return fehler("--person fehlt (Personenkennung der Vertrauensperson).");
  if (!hinterlegtVon) return fehler("--hinterlegt-von fehlt (hinterlegende Person).");
  if (!verfahrenRoh) return fehler("--verfahren fehlt (erlaubt: persoenlich, rueckruf, hardware_token).");
  if (!verfahren) {
    return fehler("Unzulässige Verifikationsart (nur persoenlich, rueckruf, hardware_token — kein E-Mail-only, kein SMS, kein Mastercode).");
  }

  let zugangKennung = String(parsed.optionen.get("--zugang") || "").trim();
  let faktorId = String(parsed.optionen.get("--faktor") || "").trim();

  const ein = io.ein || process.stdin;
  if ((!zugangKennung || !faktorId) && (parsed.schalter.has("--stdin") || !ein.isTTY)) {
    const benoetigt = [];
    if (!zugangKennung) benoetigt.push("Zugangskennung der Vertrauensperson");
    if (!faktorId) benoetigt.push("Zweiter Faktor der Vertrauensperson");
    const zeilen = await geheimZeilenLesen(benoetigt, io);
    let idx = 0;
    if (!zugangKennung) { zugangKennung = zeilen[idx] || ""; idx += 1; }
    if (!faktorId) { faktorId = zeilen[idx] || ""; }
  }

  if (!zugangKennung) return fehler("--zugang fehlt (Zugangskennung der Vertrauensperson).");
  if (!faktorId) return fehler("--faktor fehlt (Faktor-ID der Vertrauensperson).");

  const tId = bereinigtKurz(parsed.optionen.get("--traeger-id"), 128);
  const tPerson = bereinigtKurz(parsed.optionen.get("--traeger-person"), 128);
  const tZugang = String(parsed.optionen.get("--traeger-zugang") || "").trim();
  const tFaktor = String(parsed.optionen.get("--traeger-faktor") || "").trim();
  const hatTraeger = Boolean(tId || tPerson || tZugang || tFaktor);

  /* Vier-Augen-Prinzip vorab erzwingen (fail-closed, auch im --dry-run). */
  if (personNorm(hinterlegtVon) === personNorm(personId)) {
    return fehler("Vier-Augen-Verstoß: Eine Person darf sich nicht selbst als Vertrauensperson hinterlegen.");
  }
  const zVarianten = (w) => {
    const s = String(w || "").trim();
    if (!s) return [];
    const m = new Set([s]);
    try { m.add(ablageSchluessel(s)); } catch { /* leer */ }
    try { m.add(altHash(s)); } catch { /* leer */ }
    return [...m];
  };
  const vpZVar = zVarianten(zugangKennung);
  if (hatTraeger) {
    const trZVar = zVarianten(tZugang);
    const vpPers = new Set([personNorm(personId), ...vpZVar.map((z) => `betreiber:${z}`)]);
    const trPers = new Set([...(tPerson ? [personNorm(tPerson)] : []), ...trZVar.map((z) => `betreiber:${z}`)]);
    if ([...vpPers].some((p) => trPers.has(p))) {
      return fehler("Vier-Augen-Verstoß: Vertrauensperson muss eine andere Person als der Träger sein.");
    }
    if (tZugang && vpZVar.some((z) => trZVar.includes(z))) {
      return fehler("Vier-Augen-Verstoß: Zugang der Vertrauensperson muss vom Träger verschieden sein.");
    }
    const trFak = new Set([
      ...(tId ? [tId] : []),
      ...(tFaktor ? [tFaktor] : []),
      ...trZVar.map((z) => betreiberZweifaktorId(z)),
    ]);
    const vpFak = [faktorId, ...vpZVar.map((z) => betreiberZweifaktorId(z))];
    if (vpFak.some((f) => trFak.has(f))) {
      return fehler("Vier-Augen-Verstoß: Zweiter Faktor der Vertrauensperson muss vom Träger verschieden sein.");
    }
  }

  const traegerObj = hatTraeger
    ? {
        id: tId || "cli-traeger-pruefung",
        personId: tPerson,
        zugangKennung: tZugang,
        faktorKennung: tFaktor || "keiner",
      }
    : null;

  return mitOptionalerSperre(umg.daten, !dryRun, async () => {
    const store = getStore({ name: "centric", consistency: "strong" });
    const pp = await pfefferGegenpruefen(store, umg.pfeffer);
    if (!pp.ok) return fehler("text" in pp ? pp.text : "Pfeffer passt nicht zum Betrieb.");

    {
      let konten;
      try {
        konten = await alleKontenStreng(store);
      } catch {
        return fehler("Betreiberkonten sind nicht lesbar — Vier-Augen-Prüfung nicht möglich.");
      }
      const vpPers = new Set([personNorm(personId), ...vpZVar.map((z) => `betreiber:${z}`)]);
      const vpFak = [faktorId, ...vpZVar.map((z) => betreiberZweifaktorId(z))];
      for (const [kontoKey, eintrag] of Object.entries(konten)) {
        if (!eintrag || typeof eintrag !== "object" || eintrag.rolle !== "betreiber"
          || eintrag.gesperrt || (typeof eintrag.ersetztDurch === "string" && eintrag.ersetztDurch)) {
          continue;
        }
        const betrPers = new Set([`betreiber:${kontoKey}`]);
        if (typeof eintrag.person === "string" && eintrag.person.trim()) {
          betrPers.add(personNorm(eintrag.person));
        }
        if ([...vpPers].some((p) => betrPers.has(p))) {
          return fehler("Vier-Augen-Verstoß: Vertrauensperson kollidiert mit einem bestehenden Betreiberkonto.");
        }
        if (vpZVar.includes(kontoKey)) {
          return fehler("Vier-Augen-Verstoß: Zugang der Vertrauensperson kollidiert mit einem bestehenden Betreiberkonto.");
        }
        const betrZfId = betreiberZweifaktorId(kontoKey);
        let faktorStand;
        try {
          faktorStand = await zweifaktorStand(store, betrZfId);
        } catch {
          return fehler("Faktorzustand eines Betreiberkontos ist nicht lesbar — fail-closed Abbruch.");
        }
        const betrFak = new Set([
          betrZfId,
          ...(faktorStand && typeof faktorStand.faktorKennung === "string" && faktorStand.faktorKennung
            ? [faktorStand.faktorKennung]
            : []),
        ]);
        if (vpFak.some((f) => betrFak.has(f))) {
          return fehler("Vier-Augen-Verstoß: Zweiter Faktor der Vertrauensperson kollidiert mit einem bestehenden Betreiberkonto.");
        }
      }
    }

    if (dryRun) {
      const buch = await wr4BuchLesen();
      if (!buch.ok) return fehler(buch.grund);
      return {
        ok: true,
        text: [
          ...(pp.pruefbar ? [] : [NICHT_PRUEFBAR]),
          "[DRY-RUN] vertrauensperson-setzen: Prüfung bestanden (keine Änderungen geschrieben).",
          `  Person: ${personId}`,
          `  Verfahren: ${verfahren}`,
          `  Hinterlegt von: ${hinterlegtVon}`,
          "",
        ].join("\n"),
      };
    }

    const r = await wr4VertrauenspersonHinterlegen({
      store,
      personId,
      zugangKennung,
      faktorId,
      verifikationsArt: verfahren,
      hinterlegtVon,
      notiz,
      traeger: traegerObj,
      env,
    });
    if (!r.ok || !("id" in r)) return fehler(("grund" in r && r.grund) || "Vertrauensperson konnte nicht hinterlegt werden.");

    return {
      ok: true,
      text: [
        ...(pp.pruefbar ? [] : [NICHT_PRUEFBAR]),
        "Vertrauensperson im WR-4-Register hinterlegt.",
        `VP-ID: ${r.id}`,
        `Person: ${personId}`,
        `Verfahren: ${r.verifikationsArt}`,
        `Wirksam ab: ${new Date(r.wirksamAbMs).toISOString()}`,
        "",
      ].join("\n"),
    };
  });
}

async function cmdFallEroeffnen(parsed, env, io) {
  const dryRun = parsed.schalter.has("--dry-run");
  const umg = umgebungPruefen(env, { schreibend: true });
  if (!umg.ok) return fehler(umg.grund);

  const tId = bereinigtKurz(parsed.optionen.get("--traeger-id"), 128);
  const tPerson = bereinigtKurz(parsed.optionen.get("--traeger-person"), 128);
  const tZugang = String(parsed.optionen.get("--traeger-zugang") || "").trim();
  const tFaktorRaw = parsed.optionen.get("--traeger-faktor");
  const hatTraegerFlags = Boolean(tId || tPerson || tZugang || tFaktorRaw);
  const erzwingeStdin = parsed.schalter.has("--stdin");

  if (hatTraegerFlags && erzwingeStdin) {
    return fehler("--stdin und --traeger-* schließen sich gegenseitig aus.");
  }

  let explizitTraeger = null;
  if (hatTraegerFlags) {
    if (!tId || !tPerson || !tZugang) {
      return fehler("Bei expliziter Trägerangabe sind --traeger-id, --traeger-person und --traeger-zugang Pflicht.");
    }
    explizitTraeger = {
      id: tId,
      personId: tPerson,
      zugangKennung: tZugang,
      faktorKennung: bereinigtKurz(tFaktorRaw || "keiner", 128) || "keiner",
    };
  }

  let code = "";
  if (!explizitTraeger) {
    const ein = io.ein || process.stdin;
    if (ein.isTTY && !erzwingeStdin) {
      return fehler("Trägerangabe fehlt: Betreibercode via stdin (--stdin / Pipe) oder --traeger-id/--traeger-person/--traeger-zugang übergeben.");
    }
    const [zeile] = await geheimZeilenLesen(["Betreibercode"], io);
    code = zeile || "";
    if (!code) {
      return fehler("Betreibercode über Standardeingabe (Zeile 1) oder vollständige --traeger-* Flags erforderlich.");
    }
  }

  return mitOptionalerSperre(umg.daten, !dryRun, async () => {
    const store = getStore({ name: "centric", consistency: "strong" });
    const pp = await pfefferGegenpruefen(store, umg.pfeffer);
    if (!pp.ok) return fehler("text" in pp ? pp.text : "Pfeffer passt nicht zum Betrieb.");

    let traeger = explizitTraeger;
    if (!traeger) {
      const neuS = ablageSchluessel(code);
      const altS = altHash(code);
      let eintrag = null;
      try {
        eintrag = await kontoLesenStreng(store, neuS);
        if (!eintrag && altS !== neuS) eintrag = await kontoLesenStreng(store, altS);
      } catch {
        return fehler("Konten sind nicht lesbar — fail-closed Abbruch.");
      }
      const jetztMs = Date.now();
      if (!eintrag || eintrag.gesperrt || eintrag.rolle !== "betreiber"
        || (typeof eintrag.ersetztDurch === "string" && eintrag.ersetztDurch)) {
        return fehler("Kein gültiger Betreibercode.");
      }
      if (eintrag.laeuftAb) {
        const abMs = /^\d{4}-\d{2}-\d{2}$/.test(String(eintrag.laeuftAb))
          ? Date.parse(`${String(eintrag.laeuftAb)}T23:59:59.999Z`)
          : Date.parse(String(eintrag.laeuftAb));
        if (!Number.isFinite(abMs) || abMs < jetztMs) {
          return fehler("Kein gültiger Betreibercode.");
        }
      }
      const id = betreiberZweifaktorId(neuS);
      let faktorStand;
      try {
        faktorStand = await zweifaktorStand(store, id);
      } catch {
        return fehler("Faktorzustand ist nicht lesbar — fail-closed Abbruch.");
      }
      const traegerPersonId = (typeof eintrag.person === "string" && eintrag.person.trim())
        ? eintrag.person.trim()
        : `betreiber:${neuS}`;
      traeger = {
        id,
        personId: traegerPersonId,
        zugangKennung: neuS,
        ...(altS && altS !== neuS ? { altZugangKennung: altS } : {}),
        faktorKennung: (faktorStand && typeof faktorStand.faktorKennung === "string" && faktorStand.faktorKennung)
          ? faktorStand.faktorKennung
          : "keiner",
      };
    }

    try {
      const pruefSchluessel = [
        traeger.zugangKennung,
        traeger.altZugangKennung,
        ablageSchluessel(traeger.zugangKennung),
        altHash(traeger.zugangKennung),
      ];
      if (await istWiderrufenLesend(store, pruefSchluessel, { pfeffer: umg.pfeffer })) {
        return fehler("Kein gültiger Betreibercode.");
      }
    } catch {
      return fehler("Widerrufbuch ist nicht prüfbar — fail-closed Abbruch.");
    }

    if (dryRun) {
      const buch = await wr4BuchLesen();
      if (!buch.ok) return fehler(buch.grund);
      const pruef = await wr4VierAugenPruefen({ store, traeger, buchEintraege: buch.eintraege });
      if (!pruef.ok) return fehler(pruef.grund);
      const ep = await faktorEpocheLesend(env);
      if (ep.gebunden && !ep.epoche) {
        return fehler("Schlüsselepoche nicht feststellbar — fail-closed Abbruch.");
      }
      return {
        ok: true,
        text: [
          ...(pp.pruefbar ? [] : [NICHT_PRUEFBAR]),
          "[DRY-RUN] fall-eroeffnen: Prüfung bestanden (keine Änderungen geschrieben).",
          `  Träger-Person: ${traeger.personId}`,
          `  Aktive Vertrauenspersonen (verschieden): ${pruef.anzahl}`,
          "",
        ].join("\n"),
      };
    }

    const r = await wr4FallEroeffnen({ store, traeger, env });
    if (!r.ok || !("fallId" in r)) return fehler(("grund" in r && r.grund) || "WR-4-Fall konnte nicht eröffnet werden.");

    return {
      ok: true,
      text: [
        ...(pp.pruefbar ? [] : [NICHT_PRUEFBAR]),
        "WR-4-Wiederherstellungsfall eröffnet.",
        `Fall-ID: ${r.fallId}`,
        `Antragsfrist bis: ${new Date(r.bisMs).toISOString()}`,
        "",
      ].join("\n"),
    };
  });
}

async function cmdFallFreigeben(parsed, env, io) {
  const dryRun = parsed.schalter.has("--dry-run");
  const umg = umgebungPruefen(env, { schreibend: true });
  if (!umg.ok) return fehler(umg.grund);

  const fallRoh = parsed.optionen.get("--fall");
  const fallId = wr4FallKennungLesen(fallRoh);
  if (!fallId) return fehler("Gültige WR-4-Fallkennung (--fall W-…) fehlt oder ist ungültig.");

  const vpId = String(parsed.optionen.get("--vp") || "").trim();
  if (!VP_ID_MUSTER.test(vpId)) return fehler("Gültige Vertrauensperson (--vp vp-…) fehlt oder ist ungültig.");

  const verfahrenRoh = parsed.optionen.get("--verfahren");
  const verfahren = verfahrenPruefen(verfahrenRoh);
  if (!verfahrenRoh) return fehler("--verfahren fehlt (erlaubt: persoenlich, rueckruf, hardware_token).");
  if (!verfahren) {
    return fehler("Unzulässiges Bestätigungsverfahren (nur persoenlich, rueckruf, hardware_token — kein E-Mail-only, kein SMS, kein Mastercode).");
  }

  const aktenzeichen = String(parsed.optionen.get("--aktenzeichen") || "").trim();
  if (!WR4_AKTENZEICHEN_MUSTER.test(aktenzeichen)) {
    return fehler("Gültiges Aktenzeichen (--aktenzeichen, 1–40 Zeichen aus [A-Za-z0-9._/-]) ist Pflicht.");
  }

  let zugangKennung = String(parsed.optionen.get("--zugang") || "").trim();
  let faktorId = String(parsed.optionen.get("--faktor") || "").trim();

  const ein = io.ein || process.stdin;
  if ((!zugangKennung || !faktorId) && (parsed.schalter.has("--stdin") || !ein.isTTY)) {
    const benoetigt = [];
    if (!zugangKennung) benoetigt.push("Zugangskennung der Vertrauensperson");
    if (!faktorId) benoetigt.push("Zweiter Faktor der Vertrauensperson");
    const zeilen = await geheimZeilenLesen(benoetigt, io);
    let idx = 0;
    if (!zugangKennung) { zugangKennung = zeilen[idx] || ""; idx += 1; }
    if (!faktorId) { faktorId = zeilen[idx] || ""; }
  }

  if (!zugangKennung) return fehler("--zugang fehlt (Zugangskennung der Vertrauensperson).");
  if (!faktorId) return fehler("--faktor fehlt (Faktor-ID der Vertrauensperson).");

  return mitOptionalerSperre(umg.daten, !dryRun, async () => {
    const store = getStore({ name: "centric", consistency: "strong" });
    const pp = await pfefferGegenpruefen(store, umg.pfeffer);
    if (!pp.ok) return fehler("text" in pp ? pp.text : "Pfeffer passt nicht zum Betrieb.");

    if (dryRun) {
      const buch = await wr4BuchLesen();
      if (!buch.ok) return fehler(buch.grund);
      if (buch.eintraege.some((e) => e && e.ereignis === "vp-widerrufen" && e.vpId === vpId)) {
        return fehler("Diese Vertrauensperson wurde widerrufen.");
      }
      if (buch.eintraege.some((e) => e && e.fallId === fallId && WR4_FREIGABE_SPERR_EREIGNISSE.includes(e.ereignis))) {
        return fehler("Fall wurde bereits freigegeben, verwendet, widerrufen oder ist abgelaufen.");
      }
      const fall = await store.get(`betreiber-wr4:fall:${fallId}`, { type: "json" });
      if (!fall || fall.fallId !== fallId || !fall.traeger) {
        return fehler("Fall nicht gefunden.");
      }
      const ep = await faktorEpocheLesend(env, { erzwingePruefung: fall.epocheGebunden === true });
      if (ep.gebunden && !ep.epoche) {
        return fehler("Schlüsselepoche nicht feststellbar — fail-closed Abbruch.");
      }
      const stand = wr4WirksamerStand(fall, Date.now(), ep);
      if (stand !== "offen") {
        return fehler(`Fall kann nicht freigegeben werden (Stand: ${stand}).`);
      }
      const pruef = await wr4VierAugenPruefen({
        store,
        traeger: fall.traeger,
        vpId,
        bestaetigung: { zugangKennung, faktorId, verfahren, aktenzeichen },
        buchEintraege: buch.eintraege,
        vorMs: fall.eroeffnetMs,
      });
      if (!pruef.ok) return fehler(pruef.grund);
      return {
        ok: true,
        text: [
          ...(pp.pruefbar ? [] : [NICHT_PRUEFBAR]),
          "[DRY-RUN] fall-freigeben: Prüfung bestanden (keine Änderungen geschrieben, kein Einmal-Token erzeugt).",
          `  Fall-ID: ${fallId}`,
          `  VP-ID: ${vpId}`,
          `  Verfahren: ${verfahren}`,
          `  Aktenzeichen: ${aktenzeichen}`,
          "",
        ].join("\n"),
      };
    }

    const r = await wr4FallFreigeben({
      store,
      fallId,
      vpId,
      bestaetigung: {
        zugangKennung,
        faktorId,
        verfahren,
        aktenzeichen,
      },
      env,
    });
    if (!r.ok || !("token" in r)) return fehler(("grund" in r && r.grund) || "WR-4-Fall konnte nicht freigegeben werden.");

    return {
      ok: true,
      text: [
        ...(pp.pruefbar ? [] : [NICHT_PRUEFBAR]),
        "WR-4-Fall freigegeben (Zweitfreigabe erteilt).",
        `Fall-ID: ${r.fallId}`,
        `VP-ID: ${vpId}`,
        `Verfahren: ${verfahren}`,
        `Aktenzeichen: ${aktenzeichen}`,
        `Token gültig bis: ${new Date(r.tokenBisMs).toISOString()}`,
        "",
        "Einmal-Token (erscheint nur hier, einmal — per Pipe an betreiber-2fa-zuruecksetzen.mjs übergeben):",
        `  ${r.token}`,
        "",
      ].join("\n"),
    };
  });
}

async function cmdVertrauenspersonWiderrufen(parsed, env) {
  const dryRun = parsed.schalter.has("--dry-run");
  const umg = umgebungPruefen(env, { schreibend: false });
  if (!umg.ok) return fehler(umg.grund);

  const vpId = String(parsed.optionen.get("--vp") || "").trim();
  if (!VP_ID_MUSTER.test(vpId)) return fehler("Gültige Vertrauensperson (--vp vp-…) fehlt oder ist ungültig.");
  const von = bereinigtKurz(parsed.optionen.get("--von"), 80);
  if (!von) return fehler("--von fehlt (widerrufende Person).");
  const grund = bereinigtKurz(parsed.optionen.get("--grund"), 120) || "widerrufen";

  return mitOptionalerSperre(umg.daten, !dryRun, async () => {
    const store = getStore({ name: "centric", consistency: "strong" });
    const pp = await pfefferGegenpruefen(store, umg.pfeffer);
    if (!pp.ok) return fehler("text" in pp ? pp.text : "Pfeffer passt nicht zum Betrieb.");

    if (dryRun) {
      const buch = await wr4BuchLesen();
      if (!buch.ok) return fehler(buch.grund);
      const register = await wr4VertrauenspersonenListe(store);
      if (!register.some((v) => v.id === vpId)) return fehler("Unbekannte Vertrauensperson.");
      return {
        ok: true,
        text: [
          ...(pp.pruefbar ? [] : [NICHT_PRUEFBAR]),
          "[DRY-RUN] vertrauensperson-widerrufen: Prüfung bestanden (keine Änderungen geschrieben).",
          `  VP-ID: ${vpId}`,
          `  Von: ${von}`,
          `  Grund: ${grund}`,
          "",
        ].join("\n"),
      };
    }

    const r = await wr4VertrauenspersonWiderrufen({ store, vpId, widerrufenVon: von, grund });
    if (!r.ok) return fehler(("grund" in r && r.grund) || "Vertrauensperson konnte nicht widerrufen werden.");
    return {
      ok: true,
      text: [
        ...(pp.pruefbar ? [] : [NICHT_PRUEFBAR]),
        "Vertrauensperson im WR-4-Register widerrufen.",
        `VP-ID: ${r.vpId}`,
        `Widerrufene Fälle: ${r.widerrufeneFaelle}`,
        "",
      ].join("\n"),
    };
  });
}

async function cmdFallZurueckziehen(parsed, env) {
  const dryRun = parsed.schalter.has("--dry-run");
  const umg = umgebungPruefen(env, { schreibend: false });
  if (!umg.ok) return fehler(umg.grund);

  const fallId = wr4FallKennungLesen(parsed.optionen.get("--fall"));
  if (!fallId) return fehler("Gültige WR-4-Fallkennung (--fall W-…) fehlt oder ist ungültig.");
  const von = bereinigtKurz(parsed.optionen.get("--von"), 80);
  if (!von) return fehler("--von fehlt (zurückziehende Person).");
  const grund = bereinigtKurz(parsed.optionen.get("--grund"), 120) || "zurueckgezogen";

  return mitOptionalerSperre(umg.daten, !dryRun, async () => {
    const store = getStore({ name: "centric", consistency: "strong" });
    const pp = await pfefferGegenpruefen(store, umg.pfeffer);
    if (!pp.ok) return fehler("text" in pp ? pp.text : "Pfeffer passt nicht zum Betrieb.");

    if (dryRun) {
      const buch = await wr4BuchLesen();
      if (!buch.ok) return fehler(buch.grund);
      if (buch.eintraege.some((e) => e && e.fallId === fallId && WR4_END_EREIGNISSE.includes(e.ereignis))) {
        return fehler("Fall ist bereits abgeschlossen (laut Vorgangsbuch).");
      }
      const fall = await store.get(`betreiber-wr4:fall:${fallId}`, { type: "json" });
      if (!fall || fall.fallId !== fallId || !fall.traeger) return fehler("Fall nicht gefunden.");
      if (["eingeloest", "widerrufen", "abgelaufen"].includes(fall.stand)) {
        return fehler(`Fall ist bereits abgeschlossen (${fall.stand}).`);
      }
      return {
        ok: true,
        text: [
          ...(pp.pruefbar ? [] : [NICHT_PRUEFBAR]),
          "[DRY-RUN] fall-zurueckziehen: Prüfung bestanden (keine Änderungen geschrieben).",
          `  Fall-ID: ${fallId}`,
          `  Von: ${von}`,
          `  Grund: ${grund}`,
          "",
        ].join("\n"),
      };
    }

    const r = await wr4FallZurueckziehen({ store, fallId, von, grund });
    if (!r.ok) return fehler(("grund" in r && r.grund) || "WR-4-Fall konnte nicht zurückgezogen werden.");
    return {
      ok: true,
      text: [
        ...(pp.pruefbar ? [] : [NICHT_PRUEFBAR]),
        "WR-4-Fall zurückgezogen (widerrufen).",
        `Fall-ID: ${r.fallId}`,
        "",
      ].join("\n"),
    };
  });
}

async function cmdStatus(parsed, env) {
  const umg = umgebungPruefen(env, { schreibend: false });
  if (!umg.ok) return fehler(umg.grund);

  const filterFallRoh = parsed.optionen.get("--fall");
  let filterFall = null;
  if (filterFallRoh !== undefined) {
    filterFall = wr4FallKennungLesen(filterFallRoh);
    if (!filterFall) return fehler("Ungültige WR-4-Fallkennung in --fall.");
  }

  const store = getStore({ name: "centric", consistency: "strong" });
  const buch = await wr4BuchLesen();
  if (!buch.ok) return fehler(buch.grund || "WR-4-Vorgangsbuch ist nicht lesbar.");

  let vpListe;
  const faelleRoh = [];
  try {
    vpListe = await wr4VertrauenspersonenListe(store);
    const { blobs } = await store.list({ prefix: "betreiber-wr4:fall:" });
    for (const b of blobs) {
      const f = await store.get(b.key, { type: "json" });
      if (f && typeof f === "object" && typeof f.fallId === "string") {
        faelleRoh.push(f);
      }
    }
  } catch {
    return fehler("WR-4-Register oder -Fälle sind nicht lesbar — fail-closed Abbruch.");
  }
  const hatGebundeneFaelle = faelleRoh.some((f) => f.epocheGebunden === true);
  const ep = faelleRoh.length > 0
    ? await faktorEpocheLesend(env, { erzwingePruefung: hatGebundeneFaelle })
    : { gebunden: false };
  const epocheFehlt = faelleRoh.length > 0 && ep.gebunden && !ep.epoche;
  const jetztMs = Date.now();

  const widerrufen = new Set();
  /** @type {Map<string, string>} */
  const buchEndStand = new Map();
  for (const e of buch.eintraege) {
    if (!e || typeof e !== "object") continue;
    if (e.ereignis === "vp-widerrufen" && e.vpId) widerrufen.add(e.vpId);
    if (e.fallId && WR4_END_EREIGNISSE.includes(e.ereignis)) {
      const zustand = e.ereignis === "fall-widerrufen"
        ? "widerrufen"
        : e.ereignis === "fall-abgelaufen"
          ? "abgelaufen"
          : "eingeloest";
      buchEndStand.set(e.fallId, zustand);
    }
  }

  const faelle = faelleRoh
    .filter((f) => !filterFall || f.fallId === filterFall)
    .sort((a, b) => (a.eroeffnetMs || 0) - (b.eroeffnetMs || 0))
    .map((f) => {
      let wirksamerStand = buchEndStand.get(f.fallId) || wr4WirksamerStand(f, jetztMs, ep);
      if (wirksamerStand === "freigegeben" && f.freigabe && widerrufen.has(f.freigabe.vpId)) {
        wirksamerStand = "widerrufen";
      }
      return {
        fallId: f.fallId,
        wirksamerStand,
        eroeffnetAm: Number.isFinite(f.eroeffnetMs) ? new Date(f.eroeffnetMs).toISOString() : null,
        bisAm: Number.isFinite(f.bisMs) ? new Date(f.bisMs).toISOString() : null,
        freigabeVpId: f.freigabe ? f.freigabe.vpId : null,
        freigabeVerfahren: f.freigabe ? f.freigabe.verfahren : null,
        aktenzeichen: f.freigabe ? f.freigabe.aktenzeichen : null,
      };
    });

  if (filterFall && faelle.length === 0) {
    return fehler("WR-4-Fall nicht gefunden.");
  }

  const aktiveVp = vpListe.filter((v) => wr4VpImBuchGueltig(v, buch.eintraege).ok).length;
  const offeneFaelle = faelle.filter((f) => f.wirksamerStand === "offen").length;
  const freigegebeneFaelle = faelle.filter((f) => f.wirksamerStand === "freigegeben").length;
  const letztesEreignis = buch.eintraege.length ? buch.eintraege[buch.eintraege.length - 1] : null;

  const vpStatusText = (v) => {
    if (v.status === "aktiv" && widerrufen.has(v.id)) return "widerrufen (buch)";
    if (v.status === "aktiv" && !wr4VpImBuchGueltig(v, buch.eintraege).ok) return "unbestaetigt (buch)";
    return v.status;
  };

  const zeilen = [
    `WR-4-Schalter (CENTRIC_BETREIBER_WR4_FREIGABE): ${wr4SchalterAn(env) ? "AN (1)" : "AUS"}`,
    `Vorgangsbuch: integritätsgeprüft (${buch.eintraege.length} Einträge${letztesEreignis ? `, letztes Ereignis: ${letztesEreignis.ereignis} @ ${letztesEreignis.zeit}` : ""})`,
    ...(epocheFehlt ? ["Schlüsselepoche: epoche_fehlt (lesend, fail-closed — keine neue Epoche erzeugt)"] : []),
    `Vertrauenspersonen: ${vpListe.length} gesamt, ${aktiveVp} aktiv`,
    ...vpListe.map((v) => `  - ${v.id} | person=${v.personId} | verfahren=${v.verifikationsArt} | status=${vpStatusText(v)}`),
    `Fälle${filterFall ? ` (Filter ${filterFall})` : ""}: ${faelle.length} (offen=${offeneFaelle}, freigegeben=${freigegebeneFaelle})`,
    ...faelle.map((f) => `  - ${f.fallId} | stand=${f.wirksamerStand} | eroeffnet=${f.eroeffnetAm || "-"} | bis=${f.bisAm || "-"}${f.freigabeVpId ? ` | vp=${f.freigabeVpId} (${f.freigabeVerfahren}, ${f.aktenzeichen})` : ""}`),
    "",
  ];

  return { ok: true, text: zeilen.join("\n") };
}

/**
 * Führt die WR-4-CLI aus. Gibt nur bereinigte Ausgaben und Erfolgsstatus zurück.
 * @param {string[]} argv
 * @param {Record<string, string|undefined>} [env]
 * @param {{ ein?: any, aus?: { write: (s: string) => any } }} [io]
 * @returns {Promise<{ok: boolean, text: string}>}
 */
export async function ausfuehren(argv, env = process.env, io = {}) {
  const parsed = parseArgumente(argv);
  if (!parsed.ok) return fehler(parsed.grund);
  if (parsed.hilfe) return { ok: true, text: hilfetext() };

  const genutzteGeheimFlags = GEHEIM_CLI_FLAGS.filter((f) => parsed.optionen.has(f));
  if (genutzteGeheimFlags.length > 0) {
    const warnAus = io.aus || process.stderr;
    warnAus.write(
      `WARNUNG: ${genutzteGeheimFlags.join(", ")} wurde(n) als CLI-Flag übergeben (sichtbar in Shell-Historie und Prozessliste). Bitte stattdessen --stdin verwenden.\n`,
    );
  }

  return mitUmgebung(env, async () => {
    switch (parsed.befehl) {
      case "vertrauensperson-setzen":
        return cmdVertrauenspersonSetzen(parsed, env, io);
      case "vertrauensperson-widerrufen":
        return cmdVertrauenspersonWiderrufen(parsed, env);
      case "fall-eroeffnen":
        return cmdFallEroeffnen(parsed, env, io);
      case "fall-freigeben":
        return cmdFallFreigeben(parsed, env, io);
      case "fall-zurueckziehen":
        return cmdFallZurueckziehen(parsed, env);
      case "status":
        return cmdStatus(parsed, env);
      default:
        return fehler("Unbekannter Unterbefehl.");
    }
  });
}

const direkt = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (direkt) {
  ausfuehren(process.argv.slice(2))
    .then((r) => {
      (r.ok ? process.stdout : process.stderr).write(r.text);
      process.exit(r.ok ? 0 : 1);
    })
    .catch((e) => {
      process.stderr.write(`FEHLER: ${bereinigtKurz(e && e.message ? e.message : e, 160)}\n`);
      process.exit(1);
    });
}
