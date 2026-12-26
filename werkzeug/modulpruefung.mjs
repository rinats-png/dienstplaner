/* ==========================================================================
   W64 — MODULPRÜFUNG DER ZWÖLF BRANCHENMODULE IN SYNTHETISCHEN PRÜFBETRIEBEN
   (Betreiberentscheidung 04.12.2026 11:00 Nr. 3; Ablauf: docs/acc45/MODULPRUEFUNG-ABLAUF.md)

   Läuft über die öffentliche HTTP-API gegen eine Basis-URL (lokal: node server.mjs; nach E-8: Staging bzw. Produktion,
   nur durch den Betreiber). Legt fünf synthetische Prüfbetriebe an — je Paket einer (Sicherheit, Pflege, Klinik,
   Industrie) und einer ohne Paket für Isolation und Paketgrenze — und prüft je Modul:
     Paket        gebucht nur im eigenen Paket (Klinik ⊇ Pflege ohne zweites Paket), wirkt im Betrieb ohne Paket nicht
     Aus vorher   vor dem Einschalten: Moduldaten → 403, Modul steht auf aus
     Rollen       Planung und Beschäftigte schalten nicht (gespeicherter Schalter unverändert)
     Einschalten  Leitung schaltet ein (200, Zeit vom Server; Mitbestimmung nur mit Grundlage, bestätigt von der Leitung)
     Daten        bei wirkendem Modul gespeichert (Wachbuch über POST /api/wachbuch)
     Sicht        Beschäftigte lesen 200, ohne Mitbestimmungsgrundlage
     Isolation    andere Prüfbetriebe sehen nichts davon
     Ausschalten  Leitung schaltet aus → Moduldaten wieder 403
     Maske        Oberfläche registriert (Quelltext dieses Stands); App-Hülle unter der Basis-URL erreichbar
   Ausgabe: Tabelle Modul × Prüfung mit bestanden / fehlgeschlagen / übersprungen. Exitcode 0 nur ohne „fehlgeschlagen“.

   FREISCHALTUNG OHNE BUCHUNG (E-6, W12/W13): Die Pakete stehen in Zustand 3, PAKET_FREIGABEN ist leer. Zubuchen geht nur
   mit Pilot (preisgestaltung.pilot mit Grund, nur der Betreiber): „freigeschaltet, nicht berechnet“. Dieses Werkzeug
   setzt beim Anlegen des Prüfbetriebs `pakete: [paket]` und den Pilot — dieselbe Paketregel wie der Betreiber-PUT
   (paketfelderGeprueft, G9). KEINE paketZustimmungen, KEINE paketGrundlage, KEIN Preisversionswechsel, keine Rechnung.

   Aufruf (Einzelheiten im Ablaufdokument):
     node werkzeug/modulpruefung.mjs --basis http://127.0.0.1:8888 [--zustand datei.json] [--behalten]
     node werkzeug/modulpruefung.mjs --basis URL --aufraeumen datei.json
     --quelle <Verzeichnis> (nur lokale Basis, W236): Masken, Preisquelle und Buchbarkeit werden am Quellstand in diesem
     Verzeichnis geprüft (Kandidat), die Erwartungen bleiben die dieses Werkzeugs.
   Verwalterschlüssel (für den Betreiberzugang über /einrichten), W88 F14b (Entscheidung 04.12.2026 19:00) und W191 F34
   (Entscheidung 05.12.2026 11:00):
     --schluessel-stdin  fragt verdeckt (werkzeug/verdeckte-eingabe.mjs) erst den Verwalterschlüssel, dann den aktuellen
                         Code seines zweiten Faktors ab — am Terminal im Rohmodus ohne Echo, sonst die ersten zwei Zeilen
                         einer Pipe bzw. eines Dateideskriptors. Der Code geht mit dem EINEN Aufruf von /einrichten hinaus
                         (kein Nachweis, kein zweiter Aufruf). Beide bleiben nur im Speicher dieses Prozesses (Puffer
                         überschrieben): nie Argument, URL, Umgebungsvariable, Ausgabe oder Zustandsdatei.
     Gegen eine fremde Basis ist das der EINZIGE Weg; CENTRIC_ADMIN aus der Umgebung gilt nur lokal (127.0.0.1), ebenso
     CENTRIC_ZWEIFAKTOR_NACHWEIS. Fremde Basis (nicht 127.0.0.1/localhost): MODULPRUEFUNG_BESTAETIGT=<Host der Basis-URL>.
   Aufräumen: --zugang-stdin fragt Betreibercode und TOTP-Code verdeckt ab; MODULPRUEFUNG_BETREIBERCODE und
   MODULPRUEFUNG_ZWEIFAKTOR aus der Umgebung nur lokal.
   Am Ende sperrt der Lauf seinen eigenen Betreiberzugang und alle Zugänge in dessen Raum (F34: keine dauerhaft gültigen
   privilegierten Zugangsdaten).
   Keine Codes, Token oder Schlüssel in Ausgabe oder Zustandsdatei — dort stehen nur Raumkennungen.
   ========================================================================== */
import "./betreiber-faktor-vorlauf.mjs";
import { verdecktLesen, ueberschreiben } from "./verdeckte-eingabe.mjs";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { PAKET_MERKMALE, PAKET_FREIGABEN, paketBuchbar } from "../server/lib/paketstand.mjs";
import { preisRechnen, AKTUELLE_PREISVERSION } from "../server/lib/preise.mjs";
import { laufenderTag } from "../server/lib/planfreigabe.mjs";

const NAME = "MODULPRUEFUNG";
const MARKE = "ZZ-MODULPRUEFUNG";
const GRUND = "Autorisierter synthetischer Prüfbetrieb W64 (Entscheidung 04.12.2026 11:00 Nr. 3) – keine Buchung, keine Rechnung";
const GRUNDLAGE = `${MARKE} Betriebsvereinbarung (synthetisch)`;
const WURZEL = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const PAKETE = Object.freeze(["sicherheit", "pflege", "klinik", "industrie",
  "ambulante_pflege", "logistik", "werk_objektschutz", "komplexe_wechselschicht"]);
export const PRUEFUNGEN = Object.freeze(["Paket", "Aus vorher", "Rollen", "Einschalten", "Daten", "Sicht", "Isolation", "Ausschalten", "Maske"]);

/* ----------------------------- Geheimnisse ------------------------------ */

const geheim = new Set([process.env.CENTRIC_ADMIN, process.env.CENTRIC_ZWEIFAKTOR_NACHWEIS,
  process.env.MODULPRUEFUNG_BETREIBERCODE, process.env.MODULPRUEFUNG_ZWEIFAKTOR].filter((x) => typeof x === "string" && x.length >= 4));
const merken = (x) => { if (typeof x === "string" && x.length >= 6) geheim.add(x); return x; };
function sauber(s) {
  let t = String(s);
  for (const g of geheim) t = t.split(g).join("[geschwärzt]");
  return t.replace(/\b[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}\b/g, "[code]").replace(/[A-Za-z0-9_-]{40,}/g, "[merkmal]").slice(0, 300);
}

/* ------------------------------ Aufruf ---------------------------------- */

/* F34 (W191, Korrektur nach Review): Ist der Betreiberzugang der Prüfung einmal angelegt, sperrt ihn JEDER Ausgang —
   regulär am Ende, bei einem Abbruch, einer Ausnahme, einem Netzfehler und bei Strg-C/SIGTERM. Genau ein Versuch, ohne
   Schleife; misslingt er (oder gibt es noch keine Sitzung), sagt das Werkzeug ehrlich, dass der Zugang offen ist und
   welcher Raum in der Betreiberkonsole zu sperren ist, und endet nicht mit 0. */
const NOTSPERRE = { code: null, token: null, raum: null, /** @type {Promise<boolean>|null} */ ergebnis: null };
/** @returns {Promise<boolean|null>} null: nichts angelegt; sonst ob die Sperre griff (einmalig, Ergebnis gemerkt) */
function eigenenZugangSperren() {
  if (!NOTSPERRE.code) return Promise.resolve(null);
  if (!NOTSPERRE.ergebnis) NOTSPERRE.ergebnis = (async () => {
    if (!NOTSPERRE.token) return false;
    try {
      const a = await fetch(new URL("/api/zugang-sperren", BASIS), { method: "POST", redirect: "manual",
        headers: { authorization: `Bearer ${NOTSPERRE.token}`, "content-type": "application/json" },
        body: JSON.stringify({ code: NOTSPERRE.code, alleDesBetriebs: true }), signal: AbortSignal.timeout(30000) });
      await a.text().catch(() => "");
      return a.status === 200;
    } catch { return false; }
  })();
  return NOTSPERRE.ergebnis;
}
const sperrMeldung = (ok) => (ok
  ? "Betreiberzugang der Prüfung gesperrt (samt den Zugängen seines Raums)."
  : `FEHLGESCHLAGEN: Zugang offen — Raum ${NOTSPERRE.raum} in der Betreiberkonsole sperren (oder --aufraeumen).`);
let ausgang = false;
/** Einziger Ausgang außer dem regulären Ende: Sperre versuchen, melden, mit `code` (≠ 0) enden. */
async function notausgang(code, text) {
  if (ausgang) return new Promise(() => {});
  ausgang = true;
  if (text) console.error(`${NAME}: ABBRUCH — ${sauber(text)}`);
  const ok = await eigenenZugangSperren();
  if (ok !== null) console.error(`  ${sperrMeldung(ok)}`);
  return new Promise(() => setTimeout(() => process.exit(code || 1), 100));
}
function abbruch(code, text) { return notausgang(code, text); }
process.on("SIGINT", () => { void notausgang(130, "abgebrochen (Strg-C)"); });
process.on("SIGTERM", () => { void notausgang(143, "beendet (SIGTERM)"); });
process.on("uncaughtException", (f) => { void notausgang(1, `unerwarteter Fehler: ${(f && /** @type {any} */ (f).message) || f}`); });
const argv = process.argv.slice(2);
const arg = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const bekannt = new Set(["--basis", "--zustand", "--aufraeumen", "--behalten", "--schluessel-stdin", "--zugang-stdin", "--quelle"]);
const OHNE_WERT = new Set(["--behalten", "--schluessel-stdin", "--zugang-stdin"]);
for (let i = 0; i < argv.length; i++) {
  /* Den Wert eines unbekannten Arguments nie wiederholen: es könnte ein versehentlich übergebener Schlüssel sein (F14b). */
  if (!bekannt.has(argv[i])) await abbruch(2, `Unbekanntes Argument ${/^--[a-z-]{1,30}$/.test(argv[i]) ? argv[i] : "(Wert ausgeblendet)"}`);
  if (!OHNE_WERT.has(argv[i])) i++;
}
let BASIS;
try { BASIS = new URL(arg("--basis") || "").origin; } catch { await abbruch(2, "--basis <URL> fehlt oder ist ungültig."); }
const HOST = new URL(BASIS).hostname;
const LOKAL = ["127.0.0.1", "localhost", "::1", "[::1]"].includes(HOST);
if (!LOKAL && process.env.MODULPRUEFUNG_BESTAETIGT !== HOST)
  await abbruch(2, `Fremde Basis ${HOST}: nur mit MODULPRUEFUNG_BESTAETIGT=${HOST} (Betreiber, nach E-8).`);
/* W236: Quellstand des Kandidaten (sonst der eigene). */
if (argv.includes("--quelle") && (!LOKAL || !arg("--quelle"))) await abbruch(2, "--quelle <Verzeichnis> gilt nur gegen eine lokale Basis.");
const QUELLE = arg("--quelle") ? path.resolve(arg("--quelle")) : WURZEL;
/* F34 (W191): Gegen eine fremde Basis kommen Nachweis, Betreibercode und TOTP-Code nie aus der Umgebung — nur verdeckt. */
if (!LOKAL && process.env.CENTRIC_ZWEIFAKTOR_NACHWEIS)
  await abbruch(2, "Gegen eine fremde Basis gilt kein Nachweis aus der Umgebung (F34). Erst unset CENTRIC_ZWEIFAKTOR_NACHWEIS; "
    + "der Code des Verwalterfaktors wird mit --schluessel-stdin verdeckt abgefragt.");
if (!LOKAL && (process.env.MODULPRUEFUNG_BETREIBERCODE || process.env.MODULPRUEFUNG_ZWEIFAKTOR))
  await abbruch(2, "Gegen eine fremde Basis kommen Betreibercode und TOTP-Code nur verdeckt über --zugang-stdin (F34). "
    + "Erst unset MODULPRUEFUNG_BETREIBERCODE MODULPRUEFUNG_ZWEIFAKTOR.");

/** Verdeckt abfragen (F34); Strg-C bricht mit 130 ab. @param {string[]} fragen @returns {Promise<Buffer[]>} */
async function verdeckt(fragen) {
  try { return await verdecktLesen(fragen); }
  catch (e) { if (e && e.code === 130) process.exit(130); throw e; }
}

/* -------------------------------- HTTP ---------------------------------- */

const warte = (ms) => new Promise((r) => setTimeout(r, ms));
async function http(pfad, { methode = "GET", token = null, rumpf } = {}) {
  const url = new URL(pfad, BASIS);
  if (url.origin !== BASIS) await abbruch(2, "interner Fehler: fremdes Ziel");
  for (let versuch = 0; ; versuch++) {
    if (ausgang) await new Promise(() => {});   // Notausgang läuft: der Hauptlauf schickt nichts mehr
    const a = await fetch(url, { method: methode, redirect: "manual",
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(rumpf !== undefined ? { "content-type": "application/json" } : {}) },
      body: rumpf === undefined ? undefined : JSON.stringify(rumpf) });
    const text = await a.text();
    /* Bremse (429): warten wie angesagt (höchstens 3 Mal, je höchstens 120 s) — nie umgehen. */
    if (a.status === 429 && versuch < 3) {
      const s = Math.min(120, Math.max(1, Number(a.headers.get("retry-after")) || 30));
      console.log(`  (Bremse auf ${url.pathname}: ${s} s warten)`);
      await warte(s * 1000);
      continue;
    }
    let d = {}; try { d = JSON.parse(text); } catch { /* kein JSON */ }
    return { status: a.status, text, d: d && typeof d === "object" ? d : {} };
  }
}
const kopie = (x) => JSON.parse(JSON.stringify(x));

/* ---------------------------- Aufräumen --------------------------------- */

async function raumLoeschen(token, bestand) {
  /* W14: Löschen nur mit der Bestätigung genau der Vorschau; die Prüfräume sind hier keine Demoräume. */
  const v = await http(`/api/raum-loeschen-vorschau?bestand=${encodeURIComponent(bestand)}`, { token });
  if (v.status !== 200) return v.status;
  const r = await http("/api/raum-loeschen", { methode: "POST", token,
    rumpf: { bestand, bestaetigung: v.d.bestaetigung, vorschau: v.d.stand } });
  return r.status;
}

if (arg("--aufraeumen")) {
  const datei = arg("--aufraeumen");
  if (!existsSync(datei)) await abbruch(2, "Zustandsdatei nicht gefunden.");
  const z = JSON.parse(readFileSync(datei, "utf8"));
  if (z.basis !== BASIS) await abbruch(2, `Die Zustandsdatei gehört zu ${z.basis}, nicht zu ${BASIS}.`);
  let code = process.env.MODULPRUEFUNG_BETREIBERCODE;
  let zf = process.env.MODULPRUEFUNG_ZWEIFAKTOR;
  if (argv.includes("--zugang-stdin")) {
    /* F34: verdeckt — am Terminal ohne Echo, sonst zwei Zeilen von stdin. */
    if (code || zf) await abbruch(2, "MODULPRUEFUNG_BETREIBERCODE/ZWEIFAKTOR gesetzt und --zugang-stdin angegeben: genau ein Weg.");
    const [cb, tb] = await verdeckt(["Betreibercode (verdeckt, Enter beendet)", "TOTP-Code des Betreiberzugangs (verdeckt)"]);
    code = cb.toString("utf8").trim(); zf = tb.toString("utf8").replace(/\s/g, "");
    ueberschreiben(cb, tb);
    merken(code); if (zf) geheim.add(zf);
    /* Ohne Code würde die Anmeldung einen NEUEN Faktor einrichten (Vorlauf) — das ist hier nie gewollt. */
    if (!zf) await abbruch(2, "TOTP-Code fehlt (zweite Abfrage bzw. zweite Zeile). Ohne ihn keine Anmeldung zum Aufräumen.");
  }
  if (!code) await abbruch(2, "Betreibercode fehlt (Betreiberzugang zum Aufräumen): verdeckt mit --zugang-stdin.");
  const a = await http("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code, ...(zf ? { zweifaktor: zf } : {}) } });
  code = null; zf = null;
  const token = merken(a.d.token);
  if (a.status !== 200 || !token || a.d.rolle !== "betreiber") await abbruch(1, `Anmeldung des Betreibers: Status ${a.status}`);
  let offen = 0;
  for (const r of z.raeume) {
    /* Nur Prüfräume (Review W191): Der Server muss bestätigen, dass ALLE Zugänge des Raums die Marke ZZ-MODULPRUEFUNG
       tragen. Eine Kennung in der Zustandsdatei allein reicht nicht — sie könnte vertippt oder vertauscht sein. */
    const u = await http(`/api/zugaenge-uebersicht?bestand=${encodeURIComponent(String(r.bestand))}`, { token });
    const zg = u.status === 200 && Array.isArray(u.d.zugaenge) ? u.d.zugaenge : null;
    if (zg && zg.length === 0) { console.log(`  gelöscht    ${r.bestand} (${r.paket}) — war schon weg (keine Zugänge)`); continue; }
    if (!zg || !zg.every((x) => typeof x.name === "string" && x.name.startsWith(`${MARKE} `))) {
      offen++;
      console.log(`  OFFEN       ${r.bestand} (${r.paket}) — ${zg ? "kein Prüfraum (Zugänge ohne Marke " + MARKE + "), nicht gelöscht" : `Übersicht: Status ${u.status}`}`);
      continue;
    }
    const s = await raumLoeschen(token, r.bestand);
    const ok = s === 200 || s === 404;
    if (!ok) offen++;
    console.log(`  ${ok ? "gelöscht " : "OFFEN    "}  ${r.bestand} (${r.paket})${s === 404 ? " — war schon weg" : ""}${ok ? "" : ` — Status ${s}`}`);
  }
  await http("/api/abmelden", { methode: "POST", token, rumpf: {} });
  if (!offen) { writeFileSync(datei, JSON.stringify({ ...z, raeume: [], aufgeraeumt: new Date().toISOString() }, null, 2)); }
  console.log(offen ? `${NAME}: ${offen} Raum/Räume offen.` : `${NAME}: aufgeräumt.`);
  process.exit(offen ? 1 : 0);
}

/* Verwalterschlüssel (W88, F14b) und Code seines zweiten Faktors (W191, F34): verdeckt (werkzeug/verdeckte-eingabe.mjs);
   CENTRIC_ADMIN aus der Umgebung nur gegen eine lokale Basis. */
let VERWALTUNG;
/** Code des Verwalterfaktors (F34): geht mit dem einen Aufruf von /einrichten hinaus, danach verworfen. */
let FAKTOR = "";
if (argv.includes("--schluessel-stdin")) {
  if (process.env.CENTRIC_ADMIN) await abbruch(2, "CENTRIC_ADMIN ist gesetzt und --schluessel-stdin angegeben: genau ein Weg. Erst unset CENTRIC_ADMIN.");
  const [kb, fb] = await verdeckt(["Verwalterschlüssel (verdeckt, Eingabe endet mit Enter)",
    "Code des Verwalterfaktors (6 Ziffern, verdeckt; leer nur ohne eingerichteten Faktor)"]);
  VERWALTUNG = kb.toString("utf8").trim();
  FAKTOR = fb.toString("utf8").replace(/\s/g, "");
  ueberschreiben(kb, fb);
  if (!VERWALTUNG) await abbruch(2, "Verwalterschlüssel leer (stdin).");
  geheim.add(VERWALTUNG);
  if (FAKTOR) geheim.add(FAKTOR);
  if (!LOKAL && !FAKTOR) await abbruch(2, "Code des Verwalterfaktors fehlt: gegen eine fremde Basis gehört er in die verdeckte Eingabe (zweite Abfrage bzw. zweite Zeile).");
} else {
  VERWALTUNG = process.env.CENTRIC_ADMIN;
  if (VERWALTUNG && !LOKAL) await abbruch(2, `Gegen die fremde Basis ${HOST} kommt der Verwalterschlüssel nur verdeckt über --schluessel-stdin, nie als Umgebungsvariable (F14b). Erst unset CENTRIC_ADMIN.`);
  if (!VERWALTUNG) await abbruch(2, "CENTRIC_ADMIN fehlt (Verwalterschlüssel für den Betreiberzugang der Prüfung); verdeckt: --schluessel-stdin.");
}
const ZUSTAND = arg("--zustand") || path.join(process.cwd(), `modulpruefung-zustand-${Date.now()}.json`);

/* ------------------------------ Ergebnisse ------------------------------ */

const MODULE = BRANCHENMODULE.map((x) => x.id);
/** modul → prüfung → { ok: boolean|null, gruende: string[] } (null = übersprungen) */
const tabelle = Object.fromEntries(MODULE.map((id) => [id, Object.fromEntries(PRUEFUNGEN.map((p) => [p, { ok: undefined, gruende: [] }]))]));
const vorbereitung = [];
function vermerk(modul, pruefung, ok, grund = "") {
  const z = tabelle[modul][pruefung];
  if (ok === null) { if (z.ok === undefined) z.ok = null; if (grund) z.gruende.push(grund); return; }
  z.ok = z.ok === false ? false : !!ok;
  if (!ok && grund) z.gruende.push(sauber(grund));
}
function vorab(name, ok, detail = "") {
  vorbereitung.push({ name, ok: !!ok });
  console.log(`  ${ok ? "BESTANDEN     " : "FEHLGESCHLAGEN"}  ${name}${!ok && detail ? ` — ${sauber(detail)}` : ""}`);
  return !!ok;
}

/* ------------------------------ Testdaten ------------------------------- */

const HEUTE = laufenderTag();
const JETZT_HM = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", hour12: false })
  .format(new Date()).replace(/^24/, "00");
const person = (id, rolle) => ({ id, vorname: "ZZ", nachname: `Pruefung-${id}`, rolle,
  bereich: rolle === "mitarbeiter" ? "e1" : "ALLE", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const QUALS = [{ id: "q-fk", name: "Fachkraft (synthetisch)", fachkraft: true }, { id: "q-op", name: "OP-Fortbildung (synthetisch)", fachkraft: false }];
const OHNE_PAKET = PAKETE.find((id) => !paketBuchbar(id)) || "unbekannt";
const betrieb = (paket, mitPilot) => ({
  id: `zzmp-${paket}`, name: `${MARKE} ${paket}`, status: "aktiv", einstellungen: { ruhezeit: 11 },
  pakete: paket === "ohne" ? [OHNE_PAKET] : [paket],   // „ohne“: nicht buchbares Paket ohne Pilot mitgeschickt → der Server bucht nichts
  ...(mitPilot ? { preisgestaltung: { pilot: { seit: HEUTE, von: "Betreiber", grund: GRUND } } } : {}),
  einheitLabel: "Bereich", einheiten: [{ id: "e1", name: `${MARKE} Einheit` }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
  qualifikationen: QUALS, betriebsmittel: [], kompetenzen: [],
  personen: [person("l1", "leitung"), person("p1", "planer"), person("a1", "mitarbeiter")],
  abweichungen: {}, einstempeln: {}, erfassung: {}, anfragen: [], nachrichten: [], protokoll: [] });

/** Je Modul eine Datenprobe über den Schreibweg (null: das Modul hat keine eigenen Daten). `setzen` ändert den Betrieb,
    `gespeichert` prüft am gelesenen Betrieb, ob die Probe steht. Die Marke `paket` trennt die Räume (Isolation). */
const MARKER = (paket, modul) => `${MARKE}-${modul}-${paket}`;
const PROBEN = {
  posten: { setzen: (m, p) => { m.objekte = [{ id: "ob1", name: MARKER(p, "posten"), posten: [{ id: "po1", name: "Tor", soll: { F: 1 } }] }];
    m.postenPlan = { [`a1|${HEUTE}`]: "po1" }; },
  gespeichert: (m, p) => Array.isArray(m.objekte) && m.objekte.some((o) => o.name === MARKER(p, "posten")) },
  wachbuch: "post",
  objektbericht: null,
  bereichsplan: { setzen: (m, p) => { m.einheiten = m.einheiten.map((e) => (e.id === "e1" ? { ...e, bereiche: [{ id: "b1", name: MARKER(p, "bereichsplan") }] } : e)); },
    gespeichert: (m, p) => (m.einheiten || []).some((e) => (e.bereiche || []).some((b) => b.name === MARKER(p, "bereichsplan"))) },
  pflegequal: { setzen: (m, p) => { m.pflegeNiveaus = [{ id: "n1", name: MARKER(p, "pflegequal"), gruppe: "fachkraft", versorgung: null, qualifikationen: ["q-fk"] }]; },
    gespeichert: (m, p) => (m.pflegeNiveaus || []).some((n) => n.name === MARKER(p, "pflegequal")) },
  bereitschaftsdienst: { setzen: (m, p) => { m.bereitschaftStufen = [{ id: "B", name: MARKER(p, "bereitschaftsdienst"), art: "bereitschaft", faktor: null }]; },
    gespeichert: (m, p) => (m.bereitschaftStufen || []).some((s) => s.name === MARKER(p, "bereitschaftsdienst")) },
  geteilterdienst: { setzen: (m, p, v) => { m.dienstarten = m.dienstarten.map((d) => (d.id === "F"
    ? { ...d, start: "06:00", ende: "10:00", zweiterAbschnitt: { start: "15:00", ende: v ? "20:00" : "19:00" } } : d)); },
    gespeichert: (m) => (m.dienstarten || []).some((d) => d.id === "F" && d.zweiterAbschnitt && d.zweiterAbschnitt.start === "15:00") },
  funktionsdienst: { setzen: (m, p) => { m.funktionsbereiche = [{ id: "fb1", name: MARKER(p, "funktionsdienst"), soll: { F: 1 }, qualifikationen: [] }]; },
    gespeichert: (m, p) => (m.funktionsbereiche || []).some((b) => b.name === MARKER(p, "funktionsdienst")) },
  rotation: { setzen: (m, p, v) => { const id = v ? "r2" : "r1";
    m.rotationen = { ...(m.rotationen || {}), [`${id}|${HEUTE}`]: { id, personId: "a1", art: "zugehoerigkeit", einheitId: "e1", von: HEUTE, bis: null } }; },
    gespeichert: (m) => !!(m.rotationen && m.rotationen[`r1|${HEUTE}`]) },
  anlagen: { setzen: (m, p) => { m.betriebsmittel = [...(m.betriebsmittel || []).filter((x) => x.id !== "bm1"),
    { id: "bm1", art: "anlage", name: MARKER(p, "anlagen"), personId: null, mindestBesetzung: { F: 1 } }]; },
  gespeichert: (m, p) => (m.betriebsmittel || []).some((b) => b.name === MARKER(p, "anlagen")) },
  maschinenqual: { setzen: (m, p) => {
    /* Ohne Anlage wäre die Kompetenz keine Maschinenkompetenz: die Anlage mitschicken, falls sie fehlt. */
    if (!(m.betriebsmittel || []).some((x) => x.id === "bm1")) PROBEN.anlagen.setzen(m, p);
    m.kompetenzen = [{ id: "k1", name: MARKER(p, "maschinenqual"), art: "geraet", betriebsmittelId: "bm1",
    wiederholungMonate: 12, pflichtFuer: [], zugedacht: [] }]; },
  gespeichert: (m, p) => (m.kompetenzen || []).some((k) => k.name === MARKER(p, "maschinenqual")) },
  kontimodelle: null,
  tourenplan: { setzen: (m, p, v) => { m.touren = [{ id: "t1", name: MARKER(p, "tourenplan") + (v ? "-neu" : ""), gebiet: "Nord",
    zeitfenster: { von: "07:00", bis: "10:00" }, fahrzeitpufferMinuten: 15, sollbesetzung: 1, pflichtqualifikationen: [] }];
    m.tourenPlan = { [`a1|${HEUTE}`]: "t1" }; },
  gespeichert: (m, p) => Array.isArray(m.touren) && m.touren.some((t) => t.name === MARKER(p, "tourenplan")) },
  lagerwellen: { setzen: (m, p, v) => { m.lagerbereiche = [{ id: "lb1", name: MARKER(p, "lagerwellen") + (v ? "-neu" : ""), rampen: 2, nachweise: [],
    wellen: [{ id: "w1", name: "Frühwelle", von: "06:00", bis: "10:00", soll: 1, qualifikationen: [], spitzenlast: false }] }];
    m.wellenPlan = { [`a1|${HEUTE}`]: [{ bereich: "lb1", welle: "w1" }] }; },
  gespeichert: (m, p) => Array.isArray(m.lagerbereiche) && m.lagerbereiche.some((b) => b.name === MARKER(p, "lagerwellen")) },
  revierkontrolle: { setzen: (m, p, v) => { m.reviere = [{ id: "rev1", bezeichnung: MARKER(p, "revierkontrolle") + (v ? "-neu" : ""),
    kontrollintervallMinuten: 60, sollbesetzung: 1, kontrollpunkte: [{ id: "kp1", bezeichnung: "Tor", pflicht: true }], qualifikationen: [] }];
    m.revierPlan = { [`a1|${HEUTE}`]: "rev1" }; },
  gespeichert: (m, p) => Array.isArray(m.reviere) && m.reviere.some((r) => r.bezeichnung === MARKER(p, "revierkontrolle")) },
  wechselschicht: { setzen: (m, p, v) => { m.wechselgruppen = [{ id: "wg1", name: MARKER(p, "wechselschicht") + (v ? "-neu" : ""),
    schichtsystem: "4-schicht", rotationsrichtung: "vorwaerts", zyklusfolge: ["F", "S", "N", "FREI"], maxNachtschichtfolge: 2,
    sollGruppenstaerke: 1, zielWochenendquote: null, anker: "2026-01-01" }];
    m.wechselPlan = { [`a1|${HEUTE}`]: "wg1" }; },
  gespeichert: (m, p) => Array.isArray(m.wechselgruppen) && m.wechselgruppen.some((g) => g.name === MARKER(p, "wechselschicht")) },
};
const modul = (id) => BRANCHENMODULE.find((x) => x.id === id);
const mitb = (id) => !!modul(id).mitbestimmung;
const schalter = (id, grundlage = true) => ({ an: true, ...(mitb(id) && grundlage ? { mitbestimmung: { bestaetigt: true, grundlage: GRUNDLAGE } } : {}) });
/** Module, die im Paket `p` gebucht sind (Klinik enthält Pflege, W54/P-4). */
const imPaket = (p) => BRANCHENMODULE.filter((x) => (PAKET_MERKMALE[p] || []).includes(x.merkmal)).map((x) => x.id);

/* ------------------------------- Lauf ----------------------------------- */

console.log(`${NAME} gegen ${BASIS} — synthetische Prüfbetriebe ${MARKE} (Tag ${HEUTE})`);
const gesund = await http("/gesund").catch(() => null);
if (!gesund || gesund.status !== 200) await abbruch(1, "/gesund antwortet nicht mit 200.");

console.log("\nVorbereitung");
const zustand = { basis: BASIS, angelegt: new Date().toISOString(), raeume: [], eigenerRaum: null };
const sichern = () => writeFileSync(ZUSTAND, JSON.stringify(zustand, null, 2));

const e = await http("/einrichten", { methode: "POST", rumpf: { verwaltung: VERWALTUNG, name: `${MARKE} Betreiber`, bestand: "neu",
  rolle: "betreiber", person: null, betrieb: 0, ...(FAKTOR ? { zweifaktor: FAKTOR } : {}) } });
/* F34: Schlüssel und Code werden nicht mehr gebraucht (nur die Schwärzungsliste behält sie bis zum Prozessende). */
VERWALTUNG = null; FAKTOR = "";
const EIGENER_CODE = merken(e.d.zugangscode);
/* Ab hier existiert ein gültiger Betreiberzugang: jeder Ausgang sperrt ihn (Notsperre oben). */
if (e.status === 200 && EIGENER_CODE) Object.assign(NOTSPERRE, { code: EIGENER_CODE, raum: e.d.bestand || "(unbekannt)" });
if (e.status === 401 && e.d && e.d.zweifaktor)
  await abbruch(1, "Der Code des Verwalterfaktors wurde nicht angenommen (falsch, abgelaufen oder schon verwendet). Mit dem nächsten Code neu starten.");
if (!vorab("Betreiberzugang der Prüfung angelegt (/einrichten, eigener neuer Raum)", e.status === 200 && !!e.d.zugangscode && !!e.d.bestand,
  `Status ${e.status} ${e.text}`)) await abbruch(1, "Ohne Betreiberzugang keine Prüfung.");
zustand.eigenerRaum = e.d.bestand;
zustand.raeume.push({ paket: "ohne", bestand: e.d.bestand });
sichern();
const an = await http("/api/anmelden", { methode: "POST", rumpf: { zugangscode: e.d.zugangscode } });
const BT = merken(an.d.token);
if (BT) NOTSPERRE.token = BT;
if (!vorab("Betreiber angemeldet (zweiter Faktor wie im Betrieb)", an.status === 200 && !!BT && an.d.rolle === "betreiber", `Status ${an.status}`))
  await abbruch(1, "Anmeldung des Betreibers gescheitert.");

/** paket → { bestand, T: { LT, PL, MA } } */
const R = {};
for (const p of [...PAKETE, "ohne"]) {
  const inhalt = { version: 9, stand: 1, session: null, mandanten: [betrieb(p, p !== "ohne")] };
  const r = p === "ohne"
    ? await http("/api/bestand-anlegen", { methode: "POST", token: BT, rumpf: { inhalt } })
    : await http("/api/bestand-anlegen", { methode: "POST", token: BT, rumpf: { neu: true, inhalt } });
  if (!vorab(`Prüfbetrieb ${p} angelegt${p === "ohne" ? " (eigener Raum des Prüfbetreibers)" : " (neue Raumkennung vom Server)"}`,
    r.status === 200 && !!r.d.bestand, `Status ${r.status} ${r.text}`)) continue;
  if (p !== "ohne") { zustand.raeume.push({ paket: p, bestand: r.d.bestand }); sichern(); }
  const z = await http("/api/zugaenge", { methode: "POST", token: BT, rumpf: { bestand: r.d.bestand, eintraege:
    [["leitung", "l1"], ["planer", "p1"], ["mitarbeiter", "a1"]].map(([rolle, personId]) => ({ rolle, personId, name: `${MARKE} ${p} ${rolle}` })) } });
  const codes = (z.d.zugaenge || []).map((x) => merken(x.code));
  if (!vorab(`Zugänge ${p}: Leitung, Planung, Beschäftigte`, z.status === 200 && codes.length === 3, `Status ${z.status} ${z.text}`)) continue;
  const T = {};
  for (const [k, c] of [["LT", codes[0]], ["PL", codes[1]], ["MA", codes[2]]]) {
    const a = await http("/api/anmelden", { methode: "POST", rumpf: { zugangscode: c } });
    T[k] = merken(a.d.token);
  }
  vorab(`Anmeldung ${p}: drei Rollen`, T.LT && T.PL && T.MA);
  R[p] = { bestand: r.d.bestand, T };
}
console.log(`  Zustandsdatei (nur Raumkennungen): ${ZUSTAND}`);

const lesen = (p, wer = "LT") => http("/api/bestand", { token: R[p].T[wer] });
const betriebVon = (r) => (r.d.bestand && Array.isArray(r.d.bestand.mandanten) ? r.d.bestand.mandanten[0] : null);
/** GET, ändern, PUT als `wer` im Raum `p`. */
async function schreiben(p, wer, aendern) {
  const r = await lesen(p, wer);
  if (r.status !== 200 || !betriebVon(r)) return { status: r.status, text: `lesen: ${r.text}`, d: {} };
  const b = kopie(r.d.bestand);
  aendern(b.mandanten[0]);
  return http("/api/bestand", { methode: "PUT", token: R[p].T[wer], rumpf: { bestand: b, etag: r.d.etag, durch: MARKE } });
}
const schalterVon = async (p) => { const m = betriebVon(await lesen(p)); return m && m.einstellungen ? (m.einstellungen.branchenmodule || {}) : {}; };
const setzeSchalter = (p, wer, id, wert) => schreiben(p, wer, (m) => {
  m.einstellungen = { ...(m.einstellungen || {}), branchenmodule: { ...((m.einstellungen || {}).branchenmodule || {}), [id]: wert } };
});

/** Datenprobe: true = gespeichert (200), false = abgewiesen und nicht gespeichert; sonst Text. */
async function probe(p, id) {
  const pr = PROBEN[id];
  if (pr === "post") {
    const r = await http("/api/wachbuch", { methode: "POST", token: R[p].T.MA,
      rumpf: { datum: HEUTE, uhrzeit: JETZT_HM, objektId: "ob1", art: "kontrollgang", text: MARKER(p, "wachbuch") } });
    if (r.status === 200) return { gespeichert: true, status: 200, text: r.text };
    return { gespeichert: false, status: r.status, text: r.text };
  }
  const r = await schreiben(p, "LT", (m) => pr.setzen(m, p));
  const m = betriebVon(await lesen(p));
  const steht = !!m && pr.gespeichert(m, p);
  return { gespeichert: r.status === 200 && steht, status: r.status, steht, text: r.text };
}
const wachbuchSteht = async (p) => JSON.stringify(betriebVon(await lesen(p)) || {}).includes(MARKER(p, "wachbuch"));

/* ---------------------------- Paketzuordnung ---------------------------- */

console.log("\nFreischaltung (Pilot, ohne Buchung)");
for (const p of Object.keys(R)) {
  const m = betriebVon(await lesen(p));
  const pakete = m && Array.isArray(m.pakete) ? m.pakete : null;
  const ohneGrund = !!m && !(Array.isArray(m.paketZustimmungen) && m.paketZustimmungen.length) && !(Array.isArray(m.paketGrundlage) && m.paketGrundlage.length);
  if (p === "ohne") vorab("ohne: Paket ohne Pilot mitgeschickt → nichts gebucht", !!pakete && pakete.length === 0, JSON.stringify(pakete));
  else vorab(`${p}: Paket freigeschaltet (pakete = [${p}]), ohne Zustimmung, Grundlage oder Rechnung`, JSON.stringify(pakete) === JSON.stringify([p]) && ohneGrund,
    JSON.stringify({ pakete, z: m && m.paketZustimmungen, g: m && m.paketGrundlage }));
}
vorab("Klinik-Betrieb bucht Pflege nicht zusätzlich (pakete ohne „pflege“)", R.klinik && !(betriebVon(await lesen("klinik")).pakete || []).includes("pflege"));
/** Preisquelle und Buchbarkeit: am eigenen Stand direkt, am Kandidaten (--quelle) in einem eigenen Prozess — dessen
    Code läuft nie in diesem. Fehlt dort eine Schnittstelle, sind beide Prüfungen rot. */
function preisUndFreigabe() {
  const rechne = (rechner, version, buchbar, freigaben) => {
    const pr = (pakete) => rechner(version, { tarif: "pro", planer: 1, standortPersonen: [10], pakete }).gesamt;
    const fVon = (p) => (freigaben && typeof freigaben === "object" && Object.hasOwn(freigaben, p) ? freigaben[p] : null);
    const freigabeKonsistent = !!freigaben && typeof freigaben === "object"
      && PAKETE.every((p) => buchbar(p) === (fVon(p)?.stufe === "buchbar"))
      && PAKETE.filter((p) => fVon(p)?.stufe !== "buchbar").every((p) => buchbar(p) === false);
    return { gleich: Number.isFinite(pr(["klinik"])) && pr(["klinik", "pflege"]) === pr(["klinik"]), freigabeKonsistent };
  };
  if (!arg("--quelle")) return rechne(preisRechnen, AKTUELLE_PREISVERSION, paketBuchbar, PAKET_FREIGABEN);
  const url = (n) => JSON.stringify(pathToFileURL(path.join(QUELLE, "server", "lib", n)).href);
  const programm = `import { preisRechnen, AKTUELLE_PREISVERSION } from ${url("preise.mjs")};
    import { paketBuchbar, PAKET_FREIGABEN } from ${url("paketstand.mjs")};
    const PAKETE = ${JSON.stringify(PAKETE)};
    console.log(JSON.stringify((${rechne.toString()})(preisRechnen, AKTUELLE_PREISVERSION, paketBuchbar, PAKET_FREIGABEN)));`;
  try {
    return JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", programm],
      { cwd: QUELLE, env: { PATH: process.env.PATH }, encoding: "utf8", timeout: 60000 }).trim().split("\n").pop() || "");
  } catch { return { gleich: false, freigabeKonsistent: false }; }
}
const quellpruefung = preisUndFreigabe();
vorab("Preisquelle: Klinik + Pflege kostet wie Klinik allein (keine Doppelberechnung)", quellpruefung.gleich === true);
vorab("Paketfreigaben konsistent: nur freigegebene Z5-Pakete buchbar, unfreigegebene gesperrt", quellpruefung.freigabeKonsistent === true);

/* -------------------------- Je Raum und Modul --------------------------- */

const raeumeMit = (id) => PAKETE.filter((p) => imPaket(p).includes(id) && R[p]);
for (const p of PAKETE.filter((x) => R[x])) {
  console.log(`\nPrüfbetrieb ${p}: ${imPaket(p).join(", ")}`);
  const ids = imPaket(p);
  /* Aus vorher und Rollen. */
  for (const id of ids) {
    const vor = await schalterVon(p);
    if (vor[id] && vor[id].an) vermerk(id, "Aus vorher", false, `${p}: Modul stand schon an`);
    if (PROBEN[id] && PROBEN[id] !== "post") {
      const pr = await probe(p, id);
      vermerk(id, "Aus vorher", !pr.gespeichert && pr.status === 403 && !pr.steht, `${p}: Status ${pr.status} ${pr.text}`);
    } else if (PROBEN[id] === "post") {
      const pr = await probe(p, id);
      vermerk(id, "Aus vorher", pr.status === 403 && !(await wachbuchSteht(p)), `${p}: Status ${pr.status} ${pr.text}`);
    } else vermerk(id, "Aus vorher", !(vor[id] && vor[id].an), `${p}: an`);
    for (const wer of ["PL", "MA"]) {
      const vorher = JSON.stringify(await schalterVon(p));
      await setzeSchalter(p, wer, id, schalter(id));
      vermerk(id, "Rollen", JSON.stringify(await schalterVon(p)) === vorher, `${p}: ${wer === "PL" ? "Planung" : "Beschäftigte"} hat den Schalter geändert`);
    }
  }
  /* Einschalten (Abhängigkeiten zuerst: Registerreihenfolge), Daten, Sicht. */
  for (const id of ids) {
    if (mitb(id)) {
      const vorher = JSON.stringify(await schalterVon(p));
      const r = await setzeSchalter(p, "LT", id, { an: true });
      vermerk(id, "Einschalten", r.status !== 200 && JSON.stringify(await schalterVon(p)) === vorher, `${p}: ohne Grundlage Status ${r.status}`);
    }
    const r = await setzeSchalter(p, "LT", id, schalter(id));
    const s = (await schalterVon(p))[id] || {};
    /* Paket (Server): im Betrieb seines Pakets nimmt der Server den Schalter an (sonst 403 „Das Paket ist nicht gebucht“). */
    vermerk(id, "Paket", r.status === 200, `${p}: Einschalten im eigenen Paket Status ${r.status} ${r.text}`);
    vermerk(id, "Einschalten", r.status === 200 && s.an === true && /^\d{4}-\d{2}-\d{2}T/.test(String(s.eingeschaltetAm || ""))
      && (!mitb(id) || (s.mitbestimmung && s.mitbestimmung.bestaetigtVon === "l1")), `${p}: Status ${r.status} ${r.text} ${JSON.stringify(s)}`);
    if (PROBEN[id]) {
      const pr = await probe(p, id);
      const ok = pr.gespeichert && (PROBEN[id] !== "post" || await wachbuchSteht(p));
      vermerk(id, "Daten", ok, `${p}: Status ${pr.status} ${pr.text}`);
    } else vermerk(id, "Daten", null, "keine eigenen Moduldaten (Rechnung/Ansicht über vorhandene Daten)");
    const ma = await lesen(p, "MA");
    vermerk(id, "Sicht", ma.status === 200 && !ma.text.includes(GRUNDLAGE), `${p}: Beschäftigte Status ${ma.status}${ma.text.includes(GRUNDLAGE) ? ", Grundlage sichtbar" : ""}`);
  }
}

/* Paketgrenzen: Klinik-Module im Pflege-Betrieb und alle Module im Betrieb ohne Paket wirken nicht — auch eingeschaltet. */
console.log("\nPaketgrenzen und Isolation");
for (const id of MODULE) {
  const fremd = [...(R.ohne ? ["ohne"] : []), ...PAKETE.filter((p) => R[p] && !imPaket(p).includes(id))];
  vermerk(id, "Paket", raeumeMit(id).length > 0, "in keinem Prüfbetrieb gebucht");
  if (modul(id).pakete.includes("pflege")) vermerk(id, "Paket", raeumeMit(id).includes("klinik") && raeumeMit(id).includes("pflege"), "nicht in Klinik und Pflege");
  for (const p of fremd) {
    for (const dep of [...modul(id).abhaengigVon, id]) await setzeSchalter(p, "LT", dep, schalter(dep));
    if (PROBEN[id] === "post") {
      const pr = await probe(p, id);
      vermerk(id, "Paket", pr.status === 403 && !(await wachbuchSteht(p)), `${p}: Status ${pr.status}`);
    } else if (PROBEN[id]) {
      const pr = await probe(p, id);
      vermerk(id, "Paket", pr.status === 403 && !pr.steht, `${p}: Status ${pr.status} ${pr.text}`);
    } else if (p === "ohne") vermerk(id, "Paket", true);
  }
  /* Isolation: kein anderer Prüfbetrieb sieht Marken dieses Moduls aus einem fremden Raum. */
  for (const p of Object.keys(R)) {
    const text = (await lesen(p)).text;
    const fremdeMarke = Object.keys(R).filter((q) => q !== p).find((q) => text.includes(MARKER(q, id)));
    const fremderName = Object.keys(R).filter((q) => q !== p).find((q) => text.includes(`"${MARKE} ${q}"`));
    vermerk(id, "Isolation", !fremdeMarke && !fremderName, `${p} sieht Daten aus ${fremdeMarke || fremderName}`);
  }
}

/* Ausschalten (umgekehrte Reihenfolge, damit abhängige Module zuerst ausgehen). */
console.log("\nAusschalten");
for (const p of PAKETE.filter((x) => R[x])) {
  for (const id of [...imPaket(p)].reverse()) {
    const r = await setzeSchalter(p, "LT", id, { an: false });
    const s = (await schalterVon(p))[id] || {};
    vermerk(id, "Ausschalten", r.status === 200 && s.an === false, `${p}: Status ${r.status} ${r.text}`);
    if (PROBEN[id] === "post") {
      const pr = await probe(p, id);
      vermerk(id, "Ausschalten", pr.status === 403, `${p}: Wachbuch nach Aus Status ${pr.status}`);
    } else if (PROBEN[id]) {
      /* Eine neue Änderung am Modulteil wird abgewiesen; was gespeichert ist, bleibt lesbar. */
      const r2 = await schreiben(p, "LT", (m) => PROBEN[id].setzen(m, `${p}-neu`, true));
      const m = betriebVon(await lesen(p));
      vermerk(id, "Ausschalten", r2.status === 403 && !!m && PROBEN[id].gespeichert(m, p), `${p}: Änderung nach Aus Status ${r2.status}`);
    }
  }
}

/* Maske: Oberfläche des Moduls im Quelltext dieses Stands registriert; App-Hülle unter der Basis erreichbar. */
const huelle = await http("/");
let quelle = "";
try { quelle = readFileSync(path.join(QUELLE, "src", "module", "index.js"), "utf8"); } catch { /* fehlt: alle Masken rot */ }
for (const id of MODULE) {
  vermerk(id, "Maske", huelle.status === 200 && new RegExp(`\\{ modul: "${id}", ort: "[a-z]+", titel: "`).test(quelle),
    `App-Hülle ${huelle.status} oder keine Oberfläche für ${id}`);
}

/* ------------------------------ Aufräumen ------------------------------- */

for (const p of Object.keys(R)) for (const k of ["LT", "PL", "MA"]) if (R[p].T[k]) await http("/api/abmelden", { methode: "POST", token: R[p].T[k], rumpf: {} });
if (!argv.includes("--behalten")) {
  console.log("\nAufräumen");
  const rest = [];
  for (const r of zustand.raeume) {
    if (r.bestand === zustand.eigenerRaum) { rest.push(r); continue; }
    const s = await raumLoeschen(BT, r.bestand);
    console.log(`  ${s === 200 ? "gelöscht " : "OFFEN    "}  ${r.bestand} (${r.paket})${s === 200 ? "" : ` — Status ${s}`}`);
    if (s !== 200) rest.push(r);
  }
  zustand.raeume = rest;
  sichern();
  console.log(`  Offen: ${rest.map((r) => `${r.bestand} (${r.paket})`).join(", ") || "nichts"} — der eigene Raum des Prüfbetreibers`
    + " samt Zugang wird mit --aufraeumen (Betreiberzugang) oder in der Betreiberkonsole gelöscht.");
}
/* F34 (W191): keine dauerhaft gültigen privilegierten Zugangsdaten. Der Lauf sperrt seinen eigenen Betreiberzugang und alle
   Zugänge in dessen Raum (Prüfbetrieb „ohne“) in EINEM Aufruf; die Sitzungen enden damit. Der Raum selbst bleibt bis zum
   Aufräumen (Betreiberkonsole oder --aufraeumen), ohne einen gültigen Zugang. */
const gesperrt = (await eigenenZugangSperren()) === true;
console.log(`\n  ${sperrMeldung(gesperrt)}`);
if (!gesperrt) await http("/api/abmelden", { methode: "POST", token: BT, rumpf: {} }).catch(() => null);

/* ------------------------------- Ausgabe -------------------------------- */

const zeichen = (z) => (z.ok === true ? "bestanden" : z.ok === false ? "FEHLGESCHLAGEN" : "übersprungen");
const breite = Math.max(...MODULE.map((x) => x.length), 6);
const spalten = PRUEFUNGEN.map((p) => Math.max(p.length, 14));
console.log(`\n${"Modul".padEnd(breite)}  ${PRUEFUNGEN.map((p, i) => p.padEnd(spalten[i])).join("  ")}`);
const zahl = { bestanden: 0, fehlgeschlagen: 0, uebersprungen: 0 };
const fehler = [];
for (const id of MODULE) {
  const zeile = PRUEFUNGEN.map((p, i) => {
    const z = tabelle[id][p];
    if (z.ok === undefined) { z.ok = false; z.gruende.push("nicht geprüft"); }
    if (z.ok === true) zahl.bestanden++; else if (z.ok === false) { zahl.fehlgeschlagen++; fehler.push(`${id} · ${p}: ${z.gruende.slice(0, 2).join(" | ")}`); } else zahl.uebersprungen++;
    return zeichen(z).padEnd(spalten[i]);
  });
  console.log(`${id.padEnd(breite)}  ${zeile.join("  ")}`);
}
const vorFehl = vorbereitung.filter((x) => !x.ok).length;
console.log(`\nVorbereitung: ${vorbereitung.length - vorFehl} bestanden · ${vorFehl} fehlgeschlagen`);
console.log(`Tabelle: bestanden ${zahl.bestanden} · fehlgeschlagen ${zahl.fehlgeschlagen} · übersprungen ${zahl.uebersprungen}`);
for (const id of MODULE) for (const p of PRUEFUNGEN) if (tabelle[id][p].ok === null) console.log(`  übersprungen: ${id} · ${p} — ${tabelle[id][p].gruende[0] || ""}`);
for (const f of fehler) console.log(`  FEHLGESCHLAGEN: ${sauber(f)}`);
console.log(`ERGEBNIS ${JSON.stringify({ bestanden: zahl.bestanden, fehlgeschlagen: zahl.fehlgeschlagen, uebersprungen: zahl.uebersprungen, vorbereitungFehlgeschlagen: vorFehl })}`);
process.exit(zahl.fehlgeschlagen || vorFehl || !gesperrt ? 1 : 0);
