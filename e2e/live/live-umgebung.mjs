/* ==========================================================================
   LIVE-PRÜFSUITE gegen die echte Produktion — Umgebung und Hilfen (ohne Playwright-Fixtures)

   Betreiberauftrag (docs/CENTRIC-AUFTRAG.md, Abschnitt Live-Prüfung): die Anwendung auf der realen öffentlichen Adresse mit
   eigenen, klar erkennbaren Prüfbetrieben prüfen. Diese Suite ist ausdrücklich opt-in und NIE Teil eines CI-Pflichtlaufs:
     - eigene Konfiguration (e2e/live/playwright.live.config.mjs), Dateiendung .live.mjs (die Hauptsuite sammelt nur
       *.spec.mjs), kein package.json-Skript, kein Workflow;
     - CENTRIC_LIVE_BESTAETIGT muss GENAU der Hostname der Basis sein (kein stiller Produktionslauf);
     - CENTRIC_LIVE_AUSGABE: absoluter Ordner AUSSERHALB des Repositorys für Bilder, Befunde und die Zugangsdatei.

   Prüfdaten entstehen NUR über den öffentlichen Selbststart (POST /starten bzw. „Eigenen Betrieb anlegen“). Jeder Prüfbetrieb
   heißt „PRUEFBETRIEB CENTRIC <Datum> …“; geschrieben wird nur in Betriebe mit diesem Präfix (betriebGeprueft). Zugangscodes
   stehen nur im Prozess und in <AUSGABE>/zugaenge.json (Modus 600), nie in Ausgaben, Befunden oder Bildern (Bilder entstehen
   erst nach der Anmeldung; Texte werden über maskieren() geschwärzt). Selbst angelegte Betriebe laufen nach 30 Tagen ab.
   ========================================================================== */
import { mkdirSync, existsSync, readFileSync, writeFileSync, appendFileSync, chmodSync } from "node:fs";
import path from "node:path";

export const BASIS = (process.env.CENTRIC_LIVE_BASIS || "https://app.centric-dienstplanung.de").replace(/\/+$/, "");
export const PRAEFIX = "PRUEFBETRIEB CENTRIC";
/** Zwischengespeicherte Prüfbetriebe gelten so viele Tage (Testzeitraum 30 Tage, Puffer). */
const WIEDERVERWENDUNG_TAGE = 25;
export const ROLLEN = Object.freeze(["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"]);
export const VIEWPORTS = Object.freeze([{ id: "1440", width: 1440, height: 900 }, { id: "390", width: 390, height: 844 }]);
/** Abstand zwischen Anmeldungen und Schreibvorgängen (Bremsen respektieren). */
export const ABSTAND_MS = Number(process.env.CENTRIC_LIVE_ABSTAND_MS || 1500);

/* ----------------------------- Vorbedingungen ----------------------------- */
export function vorbedingungen() {
  const u = new URL(BASIS);
  if (u.protocol !== "https:" && u.hostname !== "127.0.0.1") throw new Error("CENTRIC_LIVE_BASIS: nur https (oder 127.0.0.1).");
  if (u.username || u.password || (u.pathname && u.pathname !== "/")) throw new Error("CENTRIC_LIVE_BASIS: nur Ursprung, ohne Pfad und Zugangsdaten.");
  if (process.env.CENTRIC_LIVE_BESTAETIGT !== u.hostname)
    throw new Error(`CENTRIC_LIVE_BESTAETIGT muss genau „${u.hostname}“ sein (Lauf gegen einen echten Server, ausdrücklich bestätigen).`);
  const a = process.env.CENTRIC_LIVE_AUSGABE;
  if (!a || !path.isAbsolute(a)) throw new Error("CENTRIC_LIVE_AUSGABE: absoluten Ordner außerhalb des Repositorys angeben.");
  const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "..");
  if (path.resolve(a).startsWith(repo + path.sep)) throw new Error("CENTRIC_LIVE_AUSGABE liegt im Repository — Bilder und Zugänge gehören nicht dorthin.");
  mkdirSync(path.join(a, "bilder"), { recursive: true, mode: 0o700 });
  return a;
}
export const AUSGABE = () => process.env.CENTRIC_LIVE_AUSGABE;
const ZUGANGSDATEI = () => path.join(AUSGABE(), "zugaenge.json");
const BEFUNDDATEI = () => path.join(AUSGABE(), "befunde.jsonl");

/* ------------------------------- Schwärzen -------------------------------- */
const geheim = new Set();
/** Codes, Tokens und Merkmale, die nie in einer Ausgabe stehen dürfen. */
export function merkeGeheim(...w) { for (const x of w) if (typeof x === "string" && x.length >= 8) geheim.add(x); }
export function maskieren(text) {
  let t = String(text ?? "");
  for (const g of geheim) t = t.split(g).join("****");
  return t.replace(/\b[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}\b/g, "****-****-****").replace(/Bearer\s+\S+/gi, "Bearer ****");
}

/* ---------------------------------- API ----------------------------------- */
export async function api(pfad, { methode = "GET", rumpf, token, roh } = {}) {
  const kopf = { origin: BASIS, ...(token ? { authorization: `Bearer ${token}` } : {}) };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  const a = await fetch(BASIS + pfad, { method: methode, headers: kopf, redirect: "manual", signal: AbortSignal.timeout(30000),
    body: methode === "GET" ? undefined : (roh !== undefined ? roh : JSON.stringify(rumpf || {})) });
  const text = await a.text();
  let daten = {}; try { daten = JSON.parse(text); } catch { daten = { _text: text.slice(0, 200) }; }
  /* HTTP-Status zuletzt: ein Feld „status“ im Rumpf (etwa /gesund) überschreibt ihn nicht. */
  return { ...daten, status: a.status, kopf: a.headers };
}
export const warte = (ms = ABSTAND_MS) => new Promise((r) => setTimeout(r, ms));

/** Anmelden über die API; merkt Code und Token als geheim. */
export async function token(code) {
  merkeGeheim(code);
  await warte();
  const a = await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
  if (a.status !== 200 || !a.token) throw new Error(`API-Anmeldung: Status ${a.status} ${maskieren(a.fehler || "")}`);
  merkeGeheim(a.token);
  return a.token;
}

/* ------------------------------ Prüfbetriebe ------------------------------ */
export const heuteIso = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
export const tagPlus = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const betriebName = (kennung) => `${PRAEFIX} ${heuteIso()} ${kennung}`;

/** Zwischengespeicherte Prüfbetriebe (A, B) oder {}. CENTRIC_LIVE_NEU=1 verwirft sie. */
export function zugaengeLesen() {
  if (!existsSync(ZUGANGSDATEI())) return {};
  /* CENTRIC_LIVE_NEU=1: nur, was in DIESEM Lauf angelegt wurde (Beginn aus der Konfiguration); ohne Beginn nichts. */
  const neu = process.env.CENTRIC_LIVE_NEU === "1";
  const ab = Date.parse(process.env.CENTRIC_LIVE_LAUFSTART || "");
  if (neu && !Number.isFinite(ab)) return {};
  try {
    const z = JSON.parse(readFileSync(ZUGANGSDATEI(), "utf8"));
    const frisch = {};
    for (const [k, v] of Object.entries(z)) {
      const t = v && v.angelegt ? Date.parse(v.angelegt) : NaN;
      if (!Number.isFinite(t) || (Date.now() - t) >= WIEDERVERWENDUNG_TAGE * 86400000) continue;
      if (neu && t < ab) continue;
      frisch[k] = v;
    }
    for (const v of Object.values(frisch)) for (const c of [...Object.values(v.codes || {}), ...Object.values(v.personen || {})]) merkeGeheim(c);
    return frisch;
  } catch { return {}; }
}
export function zugangSpeichern(schluessel, eintrag) {
  const z = existsSync(ZUGANGSDATEI()) ? JSON.parse(readFileSync(ZUGANGSDATEI(), "utf8")) : {};
  z[schluessel] = eintrag;
  writeFileSync(ZUGANGSDATEI(), JSON.stringify(z, null, 1), { mode: 0o600 });
  chmodSync(ZUGANGSDATEI(), 0o600);
}
/** Antwort von POST /starten → Eintrag (Codes je Rolle). */
export function ausStartAntwort(d, name) {
  const codes = {};
  for (const z of d.zugaenge || []) { codes[z.rolle] = z.code; merkeGeheim(z.code); }
  return { name, raum: d.raum, laeuftAb: d.laeuftAb, angelegt: new Date().toISOString(), codes };
}
/** Schreibschutz: nur Betriebe mit dem Prüfpräfix. */
export function betriebGeprueft(bestand) {
  const m = bestand && Array.isArray(bestand.mandanten) ? bestand.mandanten : [];
  return m.length > 0 && m.every((x) => typeof x.name === "string" && x.name.startsWith(PRAEFIX));
}

/* -------------------------------- Befunde --------------------------------- */
/** Laufende Nummer aus der Befunddatei (überlebt den Neustart des Arbeiters nach einem Fehlschlag). */
const naechsteNr = () => (existsSync(BEFUNDDATEI()) ? readFileSync(BEFUNDDATEI(), "utf8").split("\n").filter(Boolean).length : 0) + 1;
/**
 * Ein Befund (auch bestandene Proben, ok=true). Alles läuft durch maskieren().
 * @param {{bereich:string, route:string, rolle?:string, viewport?:string, schema?:string, erwartet:string, tatsaechlich:string, ok:boolean, bild?:string|null, details?:string[]}} b
 */
export function befund(b) {
  const e = { nr: naechsteNr(), zeit: new Date().toISOString(), rolle: "-", viewport: "-", schema: "-", bild: null, details: [], ...b };
  const sauber = JSON.parse(maskieren(JSON.stringify(e)));
  appendFileSync(BEFUNDDATEI(), JSON.stringify(sauber) + "\n", { mode: 0o600 });
  return sauber;
}
export function bildPfad(name) {
  return path.join(AUSGABE(), "bilder", name.replace(/[^\p{L}\p{N}._-]+/gu, "_").slice(0, 150) + ".png");
}

/** Befunde als Markdown-Tabelle (nur Abweichungen oben, dann bestandene Proben gezählt). */
export function befundBericht() {
  if (!existsSync(BEFUNDDATEI())) return "";
  const alle = readFileSync(BEFUNDDATEI(), "utf8").trim().split("\n").filter(Boolean).map((z) => JSON.parse(z));
  const fehl = alle.filter((b) => !b.ok);
  const zeile = (b) => `| ${b.nr} | ${b.bereich} | ${b.route} | ${b.rolle} | ${b.viewport}/${b.schema} | ${b.erwartet} | ${b.tatsaechlich}${b.details.length ? "<br>" + b.details.slice(0, 4).join("<br>") : ""} | ${b.bild ? path.basename(b.bild) : "-"} |`;
  const kopf = "| Nr | Bereich | Route | Rolle | Ansicht | erwartet | tatsächlich | Bild |\n|---|---|---|---|---|---|---|---|";
  const md = [`# Live-Prüfung ${BASIS} — ${new Date().toISOString()}`, "",
    `Proben: ${alle.length}, Abweichungen: ${fehl.length}. Bilder: ${path.join(AUSGABE(), "bilder")}`, "",
    "## Abweichungen", "", kopf, ...fehl.map(zeile), "", "## Bestanden", "", kopf, ...alle.filter((b) => b.ok).map(zeile), ""].join("\n");
  writeFileSync(path.join(AUSGABE(), "befunde.md"), maskieren(md), { mode: 0o600 });
  return md;
}
