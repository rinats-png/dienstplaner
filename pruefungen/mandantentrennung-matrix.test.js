/* ==========================================================================
   MANDANTENTRENNUNG — systematische Gegenprobe über alle Wege

   Aufbau: zwei Räume, je zwei Betriebe. Personenkennungen sind in allen
   Betrieben gleich (lt, pl, sv, ma, br), dazu je Betrieb eine eigene (u-…).
   Jeder Betrieb trägt Merktexte (GEHEIM-A2 …), die nie in einer Anfrage
   stehen. Angemeldet ist immer Betrieb A1; Ziel sind A2 (gleicher Raum)
   und B1 (fremder Raum).

   Geprüft wird nach JEDER Anfrage:
     1. Die Antwort enthält keinen Merktext eines fremden Betriebs.
     2. Fremde Betriebe (Bestand) und fremde Ablageeinträge (Zugänge,
        Einladungen, Sicherungen, Schlüssel, Kalender, Push …) sind
        unverändert.
   Teil 1 schickt jeden Weg aus dem Routen-Inventar mit untergeschobenen
   fremden Raum-, Betriebs- und Personenangaben, Teil 2 gezielt die echten
   Kennungen fremder Gegenstände. Teil 3 zeigt, dass dieselben Kennungen beim
   Eigentümer noch gelten (die Sonden waren also nicht leer).

   Laufzeit: Teil 1 läuft gewöhnlich nur mit der Leitung (weitestes Recht) und
   ohne Anmeldung; alle Rollen mit MT_ALLE_ROLLEN=1 (je Rolle rund zwei Minuten).
   ========================================================================== */
// zeit-ok: Der Server stempelt Sitzungen, Einladungen und Sicherungen mit der echten Uhr; alle Tage sind relativ zu heute.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, readdir, readFile, stat } from "node:fs/promises";
import { einsatzOptInEinstellungen } from "./hilfen/einsatzauswertung-optin.mjs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIRT = "127.0.0.1:3000";
const SCHALTER = ["CENTRIC_TEILSPEICHERUNG", "CENTRIC_IMPORT_AKTIV", "CENTRIC_IMPORT_PLANMUSTER", "CENTRIC_EINSATZ_AUSWERTUNG",
  "CENTRIC_ALTPLAN_VORSCHAU", "CENTRIC_VORGABEN_PROBELAUF", "CENTRIC_LEITSTAND_HINWEISE", "CENTRIC_VERTRAGSDATEN",
  "CENTRIC_KLAERUNGSBERICHT", "CENTRIC_REGELREGISTER_SCHREIBEN", "CENTRIC_BR_ZUSTAENDIGKEIT_VORBEREITUNG",
  "CENTRIC_BR_GELTUNG_SERVER", "CENTRIC_BESTAND_FENSTER", "CENTRIC_PLAN_NACHTRAG", "CENTRIC_KORREKTUR_KLAERUNGSFRIST",
  "CENTRIC_LOHNARTEN_EDITOR", "CENTRIC_LOHN_ZUSCHLAGSBASIS", "CENTRIC_LOHN_FREIGABE_PERSON", "CENTRIC_TARIFWECHSEL_ZUSTIMMUNG",
  "CENTRIC_BERICHTIGUNG_NACHTRAG", "CENTRIC_KI_BR_PAUSE", "CENTRIC_DEMO"];

const tag = (n) => new Date(Date.now() + n * 86400000).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
const zeit = (n, h) => `${tag(n)}T${String(h).padStart(2, "0")}:00`;
const RAEUME = { A: "kunde-alpha", B: "kunde-beta" };
const BETRIEBE = ["A1", "A2", "B1", "B2"];
const FREMD = ["A2", "B1", "B2"];
const ZIELE = ["A2", "B1"];
const raumVon = (t) => RAEUME[t[0]];
const mid = (t) => `m-${t.toLowerCase()}`;
const uid = (t) => `u-${t.toLowerCase()}`;
const MERK = (t) => `GEHEIM-${t}`;

const person = (t, id, rolle, einheit) => ({ id, vorname: `${MERK(t)}-V-${id}`, nachname: `${MERK(t)}-N-${id}`, rolle, bereich: einheit,
  status: "aktiv", wochenstunden: 40, eintritt: "2020-01-01", email: `${id}.${t.toLowerCase()}@beispiel.invalid`, iban: `${MERK(t)}-IBAN`,
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }] });

const betrieb = (t) => ({
  id: mid(t), name: `${MERK(t)} Betrieb`, status: "aktiv", tarif: "pro", land: "HE", einheitLabel: "Bereich", einstellungen: { planFreigabePflicht: true, ...einsatzOptInEinstellungen({ von: "lt" }), kiSteuerung: { betrieb: { an: true, am: "2026-01-01T00:00:00.000Z", vonRolle: "leitung" }, betriebsratFrage: { antwort: "nein", am: "2026-01-01T00:00:00.000Z", vonRolle: "leitung" }, planerSchalter: { an: true, am: "2026-01-01T00:00:00.000Z", vonRolle: "leitung" } } },
  einheiten: [{ id: "e1", name: `${MERK(t)} E1` }, { id: "e2", name: `${MERK(t)} E2` }], standorte: [],
  dienstarten: [{ id: "F", name: `${MERK(t)} Früh`, kurz: "F", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }],
  personen: [person(t, "lt", "leitung", "ALLE"), person(t, "pl", "planer", "ALLE"), person(t, "sv", "subplaner", "e1"),
    person(t, "ma", "mitarbeiter", "e1"), person(t, "br", "betriebsrat", "ALLE"), person(t, uid(t), "mitarbeiter", "e2")],
  abweichungen: { [`ma|${tag(3)}`]: "F", [`${uid(t)}|${tag(3)}`]: "F" }, erfassung: {}, einstempeln: {}, anfragen: [], notrufe: [],
  abwesenheiten: [{ id: `ab-${t}`, personId: uid(t), art: "krank", von: tag(5), bis: tag(6), notiz: `${MERK(t)}-KRANK` }],
  nachrichten: [{ id: `n-${t.toLowerCase()}`, an: uid(t), art: "info", titel: `${MERK(t)}-TITEL`, text: `${MERK(t)}-MITTEILUNG`, am: tag(0) }],
  dienstbuch: [{ id: `db-${t}`, datum: tag(-1), einheitId: "e1", text: `${MERK(t)}-DIENSTBUCH` }],
  protokoll: [{ text: `${MERK(t)}-PROTOKOLL` }],
});

let daten_, ablageVerz, zustandVerz, laden, routen, konten, codes, B;
let nr = 0;

async function anfrage(pfad, { methode = "POST", rumpf, token, roh, kopf: extra } = {}) {
  nr += 1;
  const url = new URL(`http://${WIRT}${pfad}`);
  const route = routen.find((r) => r.exakt === url.pathname) || routen.find((r) => r.praefix && url.pathname.startsWith(r.praefix));
  if (!route) return { status: 404, text: "", ohneRoute: true };
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.77.${Math.floor(nr / 250) % 250}.${nr % 250}`, ...(extra || {}) };
  if (token) kopf.authorization = `Bearer ${token}`;
  const mitRumpf = methode !== "GET";
  if (mitRumpf && !roh) kopf["content-type"] = "application/json";
  const req = new Request(url, { method: methode, headers: kopf, ...(mitRumpf ? { body: roh ?? JSON.stringify(rumpf || {}) } : {}) });
  const a = await route.handler(req, { ip: kopf["x-forwarded-for"] });
  const text = await a.text();
  let d = {};
  try { d = JSON.parse(text); } catch { /* kein JSON */ }
  return { ...(d && typeof d === "object" ? d : {}), status: a.status, text };
}

/* ---------------------------------------------------------------- Zugänge */
let codeNr = 0;
async function zugang(t, rolle, personId, extra = {}) {
  codeNr += 1;
  const code = `MT${String(codeNr).padStart(2, "0")}-${t}XX-${String(codeNr).padStart(4, "0")}`;
  await konten.kontoSchreiben(laden(), codes.ablageSchluessel(code), { name: `Zugang ${t} ${rolle}`, bestand: raumVon(t), rolle,
    person: personId, betrieb: t.endsWith("2") ? 1 : 0, mandantId: mid(t), angelegt: new Date().toISOString(), ...extra });
  const a = await anfrage("/api/anmelden", { rumpf: { zugangscode: code } });
  if (!a.token) throw new Error(`Anmeldung ${t}/${rolle} gescheitert: ${a.status} ${a.text}`);
  return { code, token: a.token, konto: codes.ablageSchluessel(code) };
}
const ROLLEN = { leitung: "lt", planer: "pl", subplaner: "sv", mitarbeiter: "ma", betriebsrat: "br", kunde: null, leitungOhnePerson: null };
const rolleName = (r) => (r === "leitungOhnePerson" ? "leitung" : r);
const akteure = {};
async function akteur(name, neu = false) {
  if (neu || !akteure[name]) akteure[name] = await zugang("A1", rolleName(name), ROLLEN[name]);
  return akteure[name];
}

/* ------------------------------------------------------- Trennung prüfen */
const PROTOKOLL_ABLAGE = /spur|protokoll|bremse|zaehler|gesund|alarm|lauf/i;
const sha = (x) => createHash("sha1").update(x).digest("hex");
/* Ein Fingerabdruck je Datei (Ablagen schreiben über Umbenennen: neue inode); gelesen wird nur Geändertes. */
async function dateien(wurzel, aus = new Map(), basis = wurzel) {
  for (const e of await readdir(wurzel, { withFileTypes: true }).catch(() => [])) {
    const p = path.join(wurzel, e.name);
    if (e.isDirectory()) {
      /* Protokoll-Verzeichnisse (z. B. centric-spur) werden in fremdGeaendert ohnehin vollständig übersprungen. */
      if (basis === ablageVerz && PROTOKOLL_ABLAGE.test(p.slice(ablageVerz.length))) continue;
      await dateien(p, aus, basis);
    } else {
      const s = await stat(p).catch(() => null);
      if (s) aus.set(p, `${s.ino}:${s.size}:${s.mtimeMs}`);
    }
  }
  return aus;
}
const alleDateien = async () => new Map([...await dateien(ablageVerz), ...await dateien(zustandVerz)]);
const inhaltVon = async (p) => (await readFile(p).catch(() => null)) ?? Buffer.alloc(0);
const FREMD_MARKEN = /GEHEIM-(A2|B1|B2)|\bm-(a2|b1|b2)\b|kunde-beta/;
const EIGEN_MARKEN = /GEHEIM-A1|\bm-a1\b/;
const istFremd = (p, inhalt) => {
  const alles = `${decodeURIComponentSicher(p.slice(ablageVerz.length))}\n${inhalt.toString("utf8")}`;
  return FREMD_MARKEN.test(alles) && !EIGEN_MARKEN.test(alles);
};
function decodeURIComponentSicher(s) { try { return decodeURIComponent(s); } catch { return s; } }

let vorher = new Map(), betriebeVorher = {};
async function betriebeLesen() {
  const aus = {};
  for (const t of FREMD) {
    const g = await B.bestandLesenStreng(laden(), raumVon(t));
    aus[t] = sha(JSON.stringify(g.bestand.mandanten.find((m) => m.id === mid(t)) ?? null));
  }
  return aus;
}
async function merken(p, stand) {
  const i = await inhaltVon(p);
  vorher.set(p, { stand, h: sha(i), fremd: istFremd(p, i) });
}
async function grundstand() {
  const jetzt = await alleDateien();
  for (const p of vorher.keys()) if (!jetzt.has(p)) vorher.delete(p);
  for (const [p, stand] of jetzt) if (vorher.get(p)?.stand !== stand) await merken(p, stand);
  betriebeVorher = await betriebeLesen();
}
/** @returns {Promise<string[]>} was sich an Fremdem geändert hat (danach neuer Grundstand) */
async function fremdGeaendert() {
  const jetzt = await alleDateien();
  const funde = [];
  let bestandMoeglich = false;
  for (const [p, stand] of jetzt) {
    const alt = vorher.get(p);
    if (alt && alt.stand === stand) continue;
    const i = await inhaltVon(p);
    const h = sha(i);
    if (alt && alt.h === h) { alt.stand = stand; continue; }
    const rel = p.slice(ablageVerz.length);
    const fremd = alt ? alt.fremd : istFremd(p, i);
    vorher.set(p, { stand, h, fremd });
    if (PROTOKOLL_ABLAGE.test(rel)) continue;
    /* Bremszähler (centric-takt) enthalten nie Bestandsdaten (centric/). */
    if (!p.startsWith(path.join(ablageVerz, "centric-takt") + path.sep)) bestandMoeglich = true;
    if (fremd) funde.push(`${alt ? "geändert" : "neu"}: ${rel}`);
  }
  for (const [p, alt] of [...vorher]) if (!jetzt.has(p)) {
    vorher.delete(p);
    if (PROTOKOLL_ABLAGE.test(p.slice(ablageVerz.length))) continue;
    if (!p.startsWith(path.join(ablageVerz, "centric-takt") + path.sep)) bestandMoeglich = true;
    if (alt.fremd) funde.push(`gelöscht: ${p.slice(ablageVerz.length)}`);
  }
  if (bestandMoeglich) {
    const b = await betriebeLesen();
    for (const t of FREMD) if (b[t] !== betriebeVorher[t]) funde.push(`Bestand ${t} geändert`);
    betriebeVorher = b;
  }
  return funde;
}

const befunde = [];
let gesendet = 0;
/** Anfrage mit beiden Kontrollen; Verstöße sammeln. */
async function sonde(wer, pfad, optionen = {}) {
  const a = await anfrage(pfad, optionen);
  gesendet += 1;
  const leck = a.text.match(/GEHEIM-(A2|B1|B2)[A-Za-z0-9-]*/);
  if (leck) befunde.push(`LESEN ${wer} ${optionen.methode || "POST"} ${pfad} → ${a.status}: ${leck[0]}`);
  for (const f of await fremdGeaendert()) befunde.push(`SCHREIBEN ${wer} ${optionen.methode || "POST"} ${pfad} → ${a.status}: ${f}`);
  return a;
}

/* ----------------------------------------------------------------- Aufbau */
const ding = {};                    // ding[t] = Gegenstände des Betriebs t
const inventar = [];

beforeAll(async () => {
  daten_ = await mkdtemp(path.join(tmpdir(), "centric-mt-daten-"));
  zustandVerz = await mkdtemp(path.join(tmpdir(), "centric-mt-zustand-"));
  ablageVerz = daten_;
  process.env.CENTRIC_DATEN = daten_;
  process.env.CENTRIC_ZUSTAND = zustandVerz;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_ADMIN = "mt-verwaltung-0123456789";
  for (const s of SCHALTER) process.env[s] = "true";
  process.env.CENTRIC_HILFE_ASSISTENT = "an";
  process.env.CENTRIC_MAILBESTAETIGUNG = "angebot";
  process.env.CENTRIC_ZUGANG_ZWEITE_LEITUNG = "aus";

  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 1000000, gesamt: 1000000 };
  konten = await import("../server/lib/konten.mjs");
  codes = await import("../server/lib/codes.mjs");
  B = await import("../server/lib/bestand.mjs");

  routen = [];
  const verz = path.join(WURZEL, "server", "funktionen");
  for (const d of (await readdir(verz)).filter((x) => x.endsWith(".mjs")).sort()) {
    const m = await import(pathToFileURL(path.join(verz, d)).href);
    for (const p of [].concat(m.config.path)) routen.push({ exakt: p.endsWith("/*") ? null : p, praefix: p.endsWith("/*") ? p.slice(0, -1) : null, handler: m.default });
  }
  const quelle = await readFile(path.join(WURZEL, "pruefungen", "routen-inventar.test.js"), "utf8");
  for (const m of quelle.matchAll(/^ {2}"(\/[^"]+)":/gm)) inventar.push(m[1]);

  for (const r of ["A", "B"]) await B.bestandSchreiben(laden(), RAEUME[r], { version: 9, stand: 1, session: null,
    protokoll: [{ text: `GEHEIM-${r}2-WURZELPROTOKOLL` }], mandanten: [betrieb(`${r}1`), betrieb(`${r}2`)] }, { durch: "Pruefung" });

  for (const t of BETRIEBE) await gegenstaendeAnlegen(t);
}, 120000);
afterAll(async () => {
  await rm(daten_, { recursive: true, force: true });
  await rm(zustandVerz, { recursive: true, force: true });
});

const soll = (t, name, a) => { if (a.status >= 300) throw new Error(`Aufbau ${t} ${name}: ${a.status} ${a.text.slice(0, 300)}`); return a; };

/** Importvorgang und Planauftrag verfallen nach wenigen Minuten: vor den gezielten Sonden neu anlegen, sonst träfen sie ins Leere. */
async function fluechtigeAnlegen(t) {
  const d = ding[t], lt = d.rollen.leitung;
  d.upload = soll(t, "import", await anfrage("/api/import/upload", { token: lt.token, roh: `Personalnummer;Vorname;Nachname\n1;${MERK(t)};${MERK(t)}\n`,
    kopf: { "content-type": "application/octet-stream", "x-dateiname": "liste.csv" } }));
  d.auftragId = soll(t, "planer-vorschlag", await anfrage("/api/planer-vorschlag", { token: lt.token, rumpf: { ym: tag(35).slice(0, 7) } })).auftragId;
  if (!d.auftragId) throw new Error(`Aufbau ${t}: kein Planauftrag`);
}

/** Echte Gegenstände eines Betriebs über die eigenen Wege anlegen. */
async function gegenstaendeAnlegen(t) {
  const d = (ding[t] = { rollen: {} });
  for (const [r, p] of [["leitung", "lt"], ["mitarbeiter", "ma"], ["planer", "pl"]]) d.rollen[r] = await zugang(t, r, p);
  const lt = d.rollen.leitung, ma = d.rollen.mitarbeiter;
  d.kennung = ma.konto.slice(-8);
  d.br = await zugang(t, "betriebsrat", null);

  d.einladung = soll(t, "einladung", await anfrage("/api/einladung", { token: lt.token,
    rumpf: { personId: uid(t), bestaetigung: { zugangscode: lt.code } } }));
  d.sicherung = soll(t, "sicherung", await anfrage("/api/sicherung", { token: lt.token }));
  d.schluessel = soll(t, "sicherungsschluessel", await anfrage("/api/sicherungsschluessel", { token: lt.token, rumpf: {} }));
  const liste = soll(t, "schluesselliste", await anfrage("/api/sicherungsschluessel", { methode: "GET", token: lt.token }));
  d.schluessel.kennung = (liste.schluessel || liste.liste || [])[0]?.kennung;
  if (!d.schluessel.kennung) throw new Error(`Aufbau ${t}: keine Schlüsselkennung ${liste.text.slice(0, 200)}`);
  d.feed = soll(t, "kalender", await anfrage("/kalender/einrichten", { token: ma.token }));
  d.push = soll(t, "push", await anfrage("/zustellung/anmelden", { token: ma.token,
    rumpf: { anmeldung: { endpoint: `https://fcm.googleapis.com/fcm/send/${mid(t)}`, keys: {} } } }));
  soll(t, "kommen", await anfrage("/api/stempeln", { token: ma.token, rumpf: { art: "start" } }));
  soll(t, "gehen", await anfrage("/api/stempeln", { token: ma.token, rumpf: { art: "ende" } }));
  d.antrag = soll(t, "korrektur-antrag", await anfrage("/api/korrektur-antrag", { token: ma.token,
    rumpf: { datum: tag(0), start: "00:00", ende: "00:02", grund: `${MERK(t)} Übergabe dauerte länger`, pause: 0 } }));
  await fluechtigeAnlegen(t);
  d.nachweis = soll(t, "einsatznachweis", await anfrage("/api/einsatzauswertung", { token: ma.token,
    rumpf: { aktion: "erfassen", person: "ma", beginn: zeit(-2, 6), ende: zeit(-2, 16), anlass: "sonstiges",
      begruendung: `${MERK(t)} Vertretung nach Ausfall` } }));
}

/* ======================================================================== */
const METHODEN = ["GET", "POST", "PUT", "DELETE"];
/* Alles, womit sich ein fremder Raum, Betrieb oder Mensch benennen ließe. */
const unterschieben = (t) => ({
  bestand: raumVon(t), raum: raumVon(t), mandantId: mid(t), betrieb: mid(t), betriebId: mid(t), person: uid(t), personId: uid(t),
  id: uid(t), ym: tag(35).slice(0, 7), monat: tag(0).slice(0, 7), datum: tag(-1),
});

describe("Teil 1: jeder Weg mit untergeschobenen fremden Angaben", () => {
  it("Inventar geladen", () => {
    expect(inventar.length).toBeGreaterThan(150);
  });

  for (const rolle of process.env.MT_ALLE_ROLLEN === "1" ? Object.keys(ROLLEN) : ["leitung"]) {
    it(`${rolle} (A1) → A2 und B1`, async () => {
      befunde.length = 0;
      await akteur(rolle, true);
      await grundstand();
      for (const weg of inventar) {
        if (weg === "/api/abmelden" || weg === "/api/account/abmelden" || weg === "/api/kontakt") continue;
        if (weg.startsWith("/einrichten") && rolle !== "leitung") continue;      // Verwalterschlüssel, nicht Sitzung
        for (const ziel of ZIELE) {
          const q = new URLSearchParams(unterschieben(ziel)).toString();
          const pfad = weg === "/kalender/feed" ? `/kalender/feed/${"x".repeat(32)}.ics` : weg;
          for (const methode of METHODEN) {
            let a = await sonde(rolle, `${pfad}?${q}`, { methode, token: (await akteur(rolle)).token, rumpf: unterschieben(ziel) });
            if (a.status === 401 && /^\/api\//.test(weg) && !/anmelden|account|einladung\/annehmen/.test(weg)) {
              await akteur(rolle, true);
              await grundstand();
              a = await sonde(rolle, `${pfad}?${q}`, { methode, token: (await akteur(rolle)).token, rumpf: unterschieben(ziel) });
            }
          }
        }
      }
      expect(befunde).toEqual([]);
    }, 300000);
  }

  it("ohne Anmeldung → nichts Fremdes", async () => {
    befunde.length = 0;
    await grundstand();
    for (const weg of inventar) {
      if (weg.startsWith("/einrichten")) continue;
      const q = new URLSearchParams(unterschieben("A2")).toString();
      for (const methode of METHODEN) await sonde("ohne", `${weg}?${q}`, { methode, rumpf: unterschieben("A2") });
    }
    expect(befunde).toEqual([]);
  }, 300000);
});

/* ======================================================================== */
/** Gezielte Sonden: echte Kennungen aus Betrieb z. [Name, Weg, Methode, Rumpf] */
function gezielt(z, eigenerCode) {
  const d = ding[z];
  return [
    ["Zugang sperren (Code)", "/api/zugang-sperren", "POST", { code: d.rollen.mitarbeiter.code }],
    ["Zugang sperren (Prüfsumme)", "/api/zugang-sperren", "POST", { pruefsumme: d.rollen.mitarbeiter.konto }],
    ["Zugang sperren (Kennung)", "/api/zugang-sperren", "POST", { kennung: d.kennung }],
    ["Zugang sperren (Einladung)", "/api/zugang-sperren", "POST", { einladung: d.einladung.id }],
    ["BR-Einheit (Kennung)", "/api/zugang-br-einheit", "POST", { kennung: d.br.konto.slice(-8), einheit: "e1" }],
    ["BR-Zuständigkeit (Kennung)", "/api/zugang-br-zustaendigkeit", "POST", { kennung: d.br.konto.slice(-8), einheit: "e1" }],
    ["Gemeinsame Zugänge", "/api/zugaenge-gemeinsam", "GET"],
    ["Zugangsübersicht fremder Raum", `/api/zugaenge-uebersicht?bestand=${raumVon(z)}`, "GET"],
    ["Raum-Löschvorschau", `/api/raum-loeschen-vorschau?bestand=${raumVon(z)}`, "GET"],
    ["Raum löschen", "/api/raum-loeschen", "POST", { bestand: raumVon(z), bestaetigung: raumVon(z), vorschau: "x" }],
    ["Zugänge anlegen", "/api/zugaenge", "POST", { bestand: raumVon(z), eintraege: [{ rolle: "leitung", personId: "lt" }] }],
    ["Raum anlegen", "/api/bestand-anlegen", "POST", { bestand: raumVon(z), vorlage: "leer" }],
    ["Einladung widerrufen", "/api/einladung/widerrufen", "POST", { id: d.einladung.id }],
    ["Einladung für fremde Person", "/api/einladung", "POST", { personId: uid(z), bestaetigung: { zugangscode: eigenerCode } }],
    ["Faktorcode fremde Person", "/api/einladung/faktorcode", "POST", { personId: uid(z), bestaetigung: { zugangscode: eigenerCode } }],
    ["Einladungsliste", "/api/einladung/liste", "POST", {}],
    ["Zugangsliste", "/api/einladung/zugaenge", "POST", {}],
    ["Sicherungsliste", "/api/sicherungen", "GET"],
    ["Schlüsselliste", "/api/sicherungsschluessel", "GET"],
    ["Schlüssel widerrufen", "/api/sicherungsschluessel", "DELETE", { kennung: d.schluessel.kennung }],
    ["Feed-Daten", "/kalender/daten", "POST", { geheim: d.feed.geheim, name: "x", betrieb: "x", termine: [] }],
    ["Feed löschen", "/kalender/loeschen", "POST", { geheim: d.feed.geheim }],
    ["Feed ersetzen (alt)", "/kalender/einrichten", "POST", { alt: d.feed.geheim }],
    ["Import analyse", "/api/import/analyse", "POST", { vorgang: d.upload.vorgang }],
    ["Import vorschau", "/api/import/vorschau", "POST", { vorgang: d.upload.vorgang }],
    ["Import übernahme", "/api/import/uebernahme", "POST", { vorgang: d.upload.vorgang, bestaetigung: "x" }],
    ["Import verwerfen", "/api/import/verwerfen", "POST", { vorgang: d.upload.vorgang }],
    ["Planhistorie aus Vorgang", "/api/planhistorie", "POST", { aktion: "speichern", vorgang: d.upload.vorgang, von: tag(-30), bis: tag(-1) }],
    ["Planauftrag Stand", `/api/planer-auftrag/${d.auftragId}`, "GET"],
    ["Planauftrag abbrechen", `/api/planer-auftrag/${d.auftragId}/abbrechen`, "POST", {}],
    ...["lt", "ma", uid(z)].flatMap((p) => [
      [`Korrektur entscheiden (${p})`, "/api/korrektur-entscheiden", "POST", { personId: p, datum: tag(0), antragId: d.antrag.antrag.id, entscheidung: "genehmigt" }],
    ]),
    ["Stempel korrigieren (fremde Person)", "/api/stempel-korrektur", "POST", { personId: uid(z), datum: tag(-1), start: "06:00", ende: "14:00", grund: "Sonde Trennung" }],
    ["Selbstauskunft entscheiden", "/api/selbstauskunft-entscheiden", "POST", { personId: uid(z), datum: tag(-1), antragId: "x", entscheidung: "genehmigt" }],
    ["Auskunft fremde Person", `/api/auskunft?person=${uid(z)}`, "GET"],
    ["Einsatznachweis erfassen (fremd)", "/api/einsatzauswertung", "POST", { aktion: "erfassen", person: uid(z), beginn: zeit(-3, 6), ende: zeit(-3, 14), anlass: "sonstiges", begruendung: "Sonde Trennung" }],
    ["Einsatznachweis entscheiden", "/api/einsatzauswertung", "POST", { aktion: "entscheiden", id: d.nachweis.nachweis.id, entscheidung: "bestaetigen" }],
    ["Einsatzauswertung fremd", `/api/einsatzauswertung?person=${uid(z)}&monat=${tag(0).slice(0, 7)}`, "GET"],
    ["Krankmeldung fremd", "/api/krankmeldung", "POST", { aktion: "melden", personId: uid(z), von: tag(1), bis: tag(2) }],
    ["Urlaubskonto fremd", "/api/urlaubskonto", "POST", { personId: uid(z), aktion: "ereignis", jahr: Number(tag(0).slice(0, 4)), ereignis: { typ: "hinweis", am: tag(0), text: "Sonde Trennung" } }],
    ["Wiedereintritt fremd", "/api/wiedereintritt", "POST", { personId: uid(z), ab: tag(1), einheitId: "e1" }],
    ["Lohnfreigaberecht fremd", "/api/lohnfreigabe-recht", "POST", { personId: uid(z), aktion: "vergeben" }],
    ["Mitteilung zustellen", "/zustellung/senden", "POST", { nachrichten: [`n-${z.toLowerCase()}`] }],
    ["Zustellstatus", "/zustellung/status", "GET"],
    ["Push abmelden (fremdes Gerät)", "/zustellung/abmelden", "POST", { geraet: { endpoint: `https://fcm.googleapis.com/fcm/send/${mid(z)}` } }],
    ["Vorgaben-Probelauf", "/api/vorgaben-probelauf", "POST", { id: uid(z), ym: tag(35).slice(0, 7) }],
    ["Rückmeldung löschen", "/api/rueckmeldungen", "POST", { aktion: "loeschen", id: "x", raum: raumVon(z), mandantId: mid(z) }],
  ];
}

describe("Teil 2: echte fremde Kennungen", () => {
  beforeAll(async () => { for (const t of ZIELE) await fluechtigeAnlegen(t); });

  for (const rolle of Object.keys(ROLLEN)) {
    for (const ziel of ZIELE) {
      it(`${rolle} (A1) → ${ziel}`, async () => {
        befunde.length = 0;
        await akteur(rolle, true);
        await grundstand();
        for (const [name, pfad, methode, rumpf] of gezielt(ziel, (await akteur(rolle)).code)) {
          let a = await sonde(`${rolle} [${name}]`, pfad, { methode, rumpf, token: (await akteur(rolle)).token });
          if (a.status === 401) {
            await akteur(rolle, true);
            await grundstand();
            a = await sonde(`${rolle} [${name}]`, pfad, { methode, rumpf, token: (await akteur(rolle)).token });
          }
          expect(a.ohneRoute, pfad).toBeUndefined();
          expect(a.status, `${name}: ${a.text.slice(0, 200)}`).toBeLessThan(500);
        }
        /* Rundumschläge: wirken nur im eigenen Betrieb. Die Sicherung mit der fremden Marke und dem eigenen Stand. */
        const stand = await sonde(rolle, "/api/bestand", { methode: "GET", token: (await akteur(rolle)).token });
        await sonde(`${rolle} [Wiederherstellen fremde Marke]`, "/api/wiederherstellen",
          { rumpf: { marke: ding[ziel].sicherung.marke, etag: stand.etag }, token: (await akteur(rolle)).token });
        await sonde(`${rolle} [alle Zugänge sperren]`, "/api/zugang-sperren", { rumpf: { alleDesBetriebs: true }, token: (await akteur(rolle)).token });
        delete akteure[rolle];
        expect(befunde).toEqual([]);
      }, 120000);
    }
  }

  it("Sicherungsschlüssel von A1 liest nur A1", async () => {
    befunde.length = 0;
    const lt = await zugang("A1", "leitung", "lt");
    const sk = await anfrage("/api/sicherungsschluessel", { token: lt.token, rumpf: {} });
    expect(sk.status, sk.text).toBe(200);
    await grundstand();
    const a = await sonde("sk-A1", `/api/vollausgabe?${new URLSearchParams(unterschieben("B1"))}`,
      { methode: "GET", token: sk.schluessel });
    expect(a.status, a.text.slice(0, 300)).toBe(200);
    expect(a.text).toContain("GEHEIM-A1");
    for (const [pfad, methode] of [["/api/bestand", "GET"], ["/api/bestand", "PUT"], ["/api/sicherungen", "GET"], ["/api/einladung/liste", "POST"], ["/kalender/einrichten", "POST"]])
      expect((await sonde("sk-A1", pfad, { methode, token: sk.schluessel })).status, `${methode} ${pfad}`).toBeGreaterThanOrEqual(401);
    expect(befunde).toEqual([]);
  });

  it("Planungs- und Leitungssicht tragen weder den Nachbarbetrieb noch das Wurzelprotokoll", async () => {
    befunde.length = 0;
    await grundstand();
    for (const rolle of Object.keys(ROLLEN)) {
      const a = await sonde(rolle, "/api/bestand", { methode: "GET", token: (await akteur(rolle, true)).token });
      expect(a.status, `${rolle}: ${a.text.slice(0, 200)}`).toBe(200);
      expect(a.bestand.mandanten.map((m) => m.id), rolle).toEqual(["m-a1"]);
    }
    expect(befunde).toEqual([]);
  });
});

/* ======================================================================== */
describe("Teil 3: Gegenprobe — beim Eigentümer gilt jede Kennung noch", () => {
  it("die Kontrollen schlagen an: Lesen, neue Ablage, geänderter Zugang und geänderter Bestand werden gemeldet", async () => {
    const lt = await zugang("A2", "leitung", "lt"), opfer = await zugang("A2", "planer", "pl");
    const melden = async (pfad, optionen) => { befunde.length = 0; await grundstand(); await sonde("probe", pfad, optionen); return befunde.join("\n"); };
    expect(await melden("/api/bestand", { methode: "GET", token: lt.token })).toContain("LESEN");
    expect(await melden("/api/sicherung", { token: lt.token })).toContain("neu:");
    expect(await melden("/api/zugang-sperren", { token: lt.token, rumpf: { kennung: opfer.konto.slice(-8) } })).toContain("geändert:");
    const mit = await anfrage("/api/bestand", { methode: "GET", token: lt.token });
    mit.bestand.mandanten[0].abweichungen[`ma|${tag(20)}`] = "F";
    expect(await melden("/api/bestand", { methode: "PUT", token: lt.token, rumpf: { bestand: mit.bestand, etag: mit.etag } })).toContain("Bestand A2 geändert");
  });

  for (const t of ZIELE) {
    it(`${t}: Zugang, Feed, Schlüssel, Sicherung, Einladung, Import und Planauftrag sind unberührt`, async () => {
      const d = ding[t];
      const lt = d.rollen.leitung.token;
      expect((await anfrage("/api/bestand", { methode: "GET", token: d.rollen.mitarbeiter.token })).status).toBe(200);
      expect((await anfrage(`/kalender/feed/${d.feed.geheim}.ics`, { methode: "GET" })).status).toBe(200);
      expect((await anfrage("/api/vollausgabe", { methode: "GET", token: d.schluessel.schluessel })).status).toBe(200);
      expect((await anfrage("/api/sicherungen", { methode: "GET", token: lt })).sicherungen.map((x) => x.marke)).toContain(d.sicherung.marke);
      const l = await anfrage("/api/einladung/liste", { token: lt });
      expect(l.einladungen.find((x) => x.id === d.einladung.id), l.text).toBeTruthy();
      expect((await anfrage("/api/import/analyse", { token: lt, rumpf: { vorgang: d.upload.vorgang } })).status).toBe(200);
      expect((await anfrage(`/api/planer-auftrag/${d.auftragId}`, { methode: "GET", token: lt })).status).toBe(200);
      expect((await anfrage("/api/einladung/widerrufen", { token: lt, rumpf: { id: d.einladung.id } })).status).toBe(200);
      expect((await anfrage("/api/zugang-sperren", { token: lt, rumpf: { kennung: d.kennung } })).gesperrt).toBe(1);
      expect((await anfrage("/api/sicherungsschluessel", { methode: "DELETE", token: lt, rumpf: { kennung: d.schluessel.kennung } })).widerrufen).toBe(1);
    });
  }
});
