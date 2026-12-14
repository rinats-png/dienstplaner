/* ==========================================================================
   LOHNEXPORT VERFÜGBAR (Betreiberanweisung 2026-11-29 abends; hebt den V4.0-Schnitt #647 auf)
   (früher v40-schnitt-lohnexport-aus.test.js: dort war der Lohnexport hart AUS)

   Belegt (nur synthetische Daten, feste Uhr, Ablage im Temp-Verzeichnis):
   1. LOHNEXPORT_AN ist eine harte Konstante (true), nicht über die Umgebung schaltbar; G3 prüft ihren Sollwert
      (RELEASE-UNFERTIG.json: LOHNEXPORT_AN true; PLANER_AN und PLANER_AGGREGATE_AN seit 30.11.2026 ebenfalls true).
   2. Rollen: lohnexport, korrektur-beginnen, -freigeben, -verwerfen nur für die Leitung (org.edit); Planung, Schichtverantwortung,
      Beschäftigte und Betriebsrat 403 mit Spur, Bestand byte-gleich. Abschließen und Wiederöffnen laufen wie zuvor.
   3. Die Leitung bestätigt den Lohnexport (Marke im Bestand nur über die Route); danach Wiederöffnen 409 KORREKTUR_ERFORDERLICH
      mit Verweis auf korrektur-beginnen; Korrektur beginnen/verwerfen erreichbar; Altbestand mit Exportmarke genauso.
   4. Mandantentrennung: der Export eines Betriebs ändert den Bestand eines anderen nicht; ein PUT kann keine Exportmarke setzen.
   5. Mutationen: Rollenprüfung entfernt ⇒ Planung käme durch (die Rollenfälle wären rot); Notschalter (LOHNEXPORT_AN false) ⇒ 409
      LOHNEXPORT_NICHT_FREIGEGEBEN, Rolle davor, Bestand unverändert.
   6. Oberfläche: „Als CSV ausgeben“, „Lohnexport bestätigen“, „Korrektur beginnen“ für die Leitung; Zuschlagsbasis als vorläufig
      gekennzeichnet (Lohnausgabe, Blatt zum Gegenlesen, Rückmeldung), CSV-Spalten unverändert; Planvorschlag nur mit PLANER_AN.
   7. Lohnart 1200 (A-6): Konto und Monatsabschluss-Salden rechnen ohne Lohnarten — andere Lohnartennummern ändern das Konto nicht.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/* Nur Prüf-Haken in dieser Datei (nie im Produktionsimage): ohne gesetzte Schalter gilt der echte Code.
   __v40Notschalter: LOHNEXPORT_AN liest false (Notschalter-Mutation); __v40RolleOffen: die Rollenprüfung des Monatsabschlusses
   lässt jeden durch (Mutation „Rollenprüfung entfernt“). */
vi.mock("../server/lib/monatsabschluss.mjs", async (original) => {
  const o = /** @type {any} */ (await original());
  return { ...o, get LOHNEXPORT_AN() { return globalThis.__v40Notschalter === true ? false : o.LOHNEXPORT_AN; } };
});
vi.mock("../server/lib/rechte.mjs", async (original) => {
  const o = /** @type {any} */ (await original());
  return { ...o, abschlussRecht: (/** @type {any[]} */ ...a) => (globalThis.__v40RolleOffen === true ? true : o.abschlussRecht(...a)) };
});

import { VERSION } from "../src/migration.js";
import * as MA from "../server/lib/monatsabschluss.mjs";
import { spurLesen } from "../server/lib/schutz.mjs";
import { LOHNARTEN_STD } from "../server/lib/lohnrechnung.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (r) => readFile(path.join(WURZEL, r), "utf8");
const WIRT = "127.0.0.1:3000";
const JETZT = "2026-11-05T09:00:00Z";
const OKT = "2026-10";
const TROTZ = { trotzVormonat: true, vormonatKategorie: "vor_inbetriebnahme", vormonatGrund: "Vormonate ohne Zeitdaten vor dem Start" };
const WER_L1 = { personId: "l1", name: "L1", rolle: "leitung" };
const ROLLEN = { l1: "leitung", l2: "leitung", p1: "planer", a1: "mitarbeiter", s1: "subplaner", b1: "betriebsrat" };
const GRUND = "Samstagsdienst war länger als eingetragen";
let wurzel, laden, daten, B, sitzungAnlegen, A, FL;
const haken = (/** @type {{ notschalter?: boolean, rolleOffen?: boolean }} */ h = {}) => {
  globalThis.__v40Notschalter = h.notschalter === true; globalThis.__v40RolleOffen = h.rolleOffen === true; };

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-v40-schnitt-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  A = await import("../src/App.jsx");
  FL = await import("../src/lib/fachlogik.js");
}, 120000);
afterEach(() => haken());
afterAll(async () => {
  vi.useRealTimers();
  haken();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

function betrieb(id) {
  const m = A.leererMandant(`Betrieb ${id}`, "pflege");
  const e1 = m.einheiten[0].id;
  const F = { ...m.dienstarten[0], mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {}, id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel" };
  m.id = id;
  m.bundesland = "BY";
  m.dienstarten = [F];
  m.einstellungen = { ...m.einstellungen, nachtVon: "23:00", nachtBis: "06:00", ruhezeit: 11 };
  m.zuschlaege = [{ id: "z-sa", art: "samstag", name: "Samstag", prozent: 10, aktiv: true }];
  m.personen = Object.keys(ROLLEN).map((p, i) => ({ ...A.zugangsPerson(ROLLEN[p], e1, i + 1), id: p, vorname: "V", nachname: p.toUpperCase(),
    personalnummer: `P${i + 1}`, rolle: ROLLEN[p], eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e1 }],
    imSchichtdienst: false, wochenstunden: 39, geburtstag: "1985-01-01" }));
  m.abweichungen = {}; m.erfassung = {};
  for (const t of ["03", "04", "05", "06", "07", "31"]) {
    m.abweichungen[`a1|2026-10-${t}`] = "F";
    m.erfassung[`a1|2026-10-${t}`] = { start: null, ende: null, bestaetigt: true, grund: "" };
  }
  m.einstempeln = {}; m.abwesenheiten = []; m.anfragen = []; m.nachrichten = []; m.monatsabschluss = {};
  m.lohnarten = undefined;
  return m;
}
/** Altbestand (wie nach Wiederherstellung/Import eines Standes mit bestätigtem Export): direkt mit der Bibliothek erzeugt. */
function exportiert(id, { korrekturLaeuft = false } = {}) {
  const a = MA.abschliessen(betrieb(id), { monat: OKT, trotzPrueffaellen: true }, WER_L1, new Date(JETZT), "ma-a", "2026-11-05");
  const l = MA.lohnexportBestaetigen(a.mandant, { monat: OKT, ...FL.lohnexportStand(a.mandant, OKT), ...TROTZ }, WER_L1, new Date(JETZT), "le-a");
  if ("status" in l) throw new Error(`Export: ${l.grund}`);
  if (!korrekturLaeuft) return l.mandant;
  const k = MA.korrekturBeginnen(l.mandant, { monat: OKT, anlass: "fehler", grund: GRUND }, WER_L1, new Date(JETZT), "ma-k");
  if ("status" in k) throw new Error(`Korrektur: ${k.grund}`);
  return k.mandant;
}

let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.47.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const token = async (id, raum) => (await sitzungAnlegen({ bestand: raum, name: `V ${id.toUpperCase()}`, rolle: ROLLEN[id], person: id,
  betrieb: 0, mandantId: "m1", einheit: null }, 24 * 3600 * 1000)).token;
const roh = async (raum) => JSON.stringify((await B.bestandLesen(laden(), raum)).bestand);
const post = (t, rumpf) => anfrage("monatsabschluss", { token: t, rumpf: { monat: OKT, ...rumpf } });
const KORREKTUR = [
  { aktion: "korrektur-beginnen", anlass: "fehler", grund: GRUND },
  { aktion: "korrektur-freigeben" },
  { aktion: "korrektur-verwerfen", grund: GRUND },
];

describe("1. Konstante und Release-Prüfung", () => {
  it("LOHNEXPORT_AN ist im Code true, eine harte Konstante ohne Umgebungsvariable; die Aktionsliste ist vollständig", async () => {
    const echt = /** @type {any} */ (await vi.importActual("../server/lib/monatsabschluss.mjs"));
    expect(echt.LOHNEXPORT_AN).toBe(true);
    expect([...echt.LOHNEXPORT_AKTIONEN].sort()).toEqual(["korrektur-beginnen", "korrektur-freigeben", "korrektur-verwerfen", "lohnexport"]);
    const q = await lies("server/lib/monatsabschluss.mjs");
    expect(q.split("export const LOHNEXPORT_AN = true;").length).toBe(2);
    expect(q).not.toMatch(/process\.env/);
    expect(q).not.toMatch(/LOHNEXPORT_AN\s*=(?!\s*true;)/);
  });
  it("G3 kennt LOHNEXPORT_AN, PLANER_AN und PLANER_AGGREGATE_AN (Sollwert je true, Betreiberauftrag 29./30.11.) als Quelltext-Konstanten", async () => {
    const u = JSON.parse(await lies("docs/acc45/RELEASE-UNFERTIG.json"));
    const k = u.funktionen.flatMap((f) => (Array.isArray(f.quelltextKonstanten) ? f.quelltextKonstanten : []));
    const soll = { LOHNEXPORT_AN: ["server/lib/monatsabschluss.mjs", "true"], PLANER_AN: ["server/lib/engine/planer.mjs", "true"],
      PLANER_AGGREGATE_AN: ["server/lib/engine/planeraggregate.mjs", "true"] };
    for (const [name, [datei, wert]] of Object.entries(soll)) {
      expect(k.find((x) => x.name === name), name).toEqual({ datei, name, sollWert: wert });
      expect(new RegExp(`\\b${name}\\s*=\\s*([^;\\n]+)`).exec(await lies(datei))[1].trim(), name).toBe(wert);
    }
  });
});

describe("2.–5. Server: Rollen, Export, Korrektur, Mandantentrennung, Mutationen", { timeout: 240000 }, () => {
  it("Leitung bestätigt den Lohnexport (Marke nur über die Route); Planung, Schichtverantwortung, Beschäftigte, Betriebsrat 403 mit Spur, Bestand byte-gleich", async () => {
    const raum = "v40-frisch";
    await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [betrieb("m1")] }, { durch: "Pruefung" });
    const [tL, tP, tA, tS, tB] = [await token("l1", raum), await token("p1", raum), await token("a1", raum), await token("s1", raum), await token("b1", raum)];
    expect((await post(tL, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    const sicht = (await anfrage("bestand", { methode: "GET", token: tL })).bestand.mandanten[0];
    const exportRumpf = { aktion: "lohnexport", ...FL.lohnexportStand(sicht, OKT), ...TROTZ };
    const vorAbgelehnt = await roh(raum);
    expect(vorAbgelehnt).not.toMatch(/"lohnexport"/);
    /* Rollen: 403 vor allem anderen, nichts geschrieben, Spur „abgewiesen“ mit Rolle. */
    for (const t of [tP, tA, tS, tB]) {
      for (const r of [exportRumpf, ...KORREKTUR]) {
        const a = await post(t, r);
        expect(a.status, `${r.aktion}: ${a.roh}`).toBe(403);
        expect(a.roh, r.aktion).not.toMatch(/"eintrag"|"ok":true/);
      }
    }
    expect(await roh(raum)).toBe(vorAbgelehnt);
    const spur = (await spurLesen()).filter((z) => /Monatsabschluss (lohnexport|korrektur-)/.test(z.zusatz || "") && /Rolle (planer|mitarbeiter|subplaner|betriebsrat)/.test(z.zusatz || ""));
    expect(spur.length).toBeGreaterThanOrEqual(16);
    expect(spur.every((z) => z.ausgang === "abgewiesen")).toBe(true);
    /* Leitung: Lohnexport bestätigt; die Marke steht danach im Bestand — vorher nicht. */
    const e = await post(tL, exportRumpf);
    expect(e.status, e.roh).toBe(200);
    expect(await roh(raum)).toMatch(/"lohnexport"/);
    expect((await anfrage("bestand", { methode: "GET", token: tL })).bestand.mandanten[0].monatsabschluss[OKT].lohnexport).toBeTruthy();
    /* Danach: einfaches Wiederöffnen abgelehnt, Verweis auf den Korrekturweg. */
    const w = await post(tL, { aktion: "wiederoeffnen", grund: "Nachtrag eines vergessenen Dienstes" });
    expect(w.status, w.roh).toBe(409);
    expect(w.code).toBe("KORREKTUR_ERFORDERLICH");
    expect(w.roh).toMatch(/korrektur-beginnen/);
    expect(w.roh).not.toMatch(/nicht freigegeben/);
    /* Korrekturweg erreichbar: beginnen; dieselbe Person darf die Revision nicht freigeben (zweite Person); verwerfen. */
    const k = await post(tL, KORREKTUR[0]);
    expect(k.status, k.roh).toBe(200);
    expect(k.ereignis).toMatchObject({ art: "korrektur-beginn" });
    const selbst = await post(tL, KORREKTUR[1]);
    expect(selbst.status, selbst.roh).toBe(403);
    expect(selbst.code).toBe("KORREKTUR_ZWEITE_PERSON");
    const v = await post(tL, KORREKTUR[2]);
    expect(v.status, v.roh).toBe(200);
  });

  it("Rollen, Mandantentrennung: kein Lohnexport in einen fremden Betrieb; Altbestand mit Exportmarke: Wiederöffnen abgelehnt, Korrekturweg erreichbar", async () => {
    const raumA = "v40-alt-a", raumB = "v40-alt-b";
    await B.bestandSchreiben(laden(), raumA, { version: VERSION, mandanten: [exportiert("m1")] }, { durch: "Pruefung" });
    await B.bestandSchreiben(laden(), raumB, { version: VERSION, mandanten: [betrieb("m1")] }, { durch: "Pruefung" });
    const [tA, tB] = [await token("l1", raumA), await token("l1", raumB)];
    const vorB = await roh(raumB);
    /* Leitung A wirkt nur auf Raum A: Korrektur beginnen ändert A, B bleibt byte-gleich. */
    const w = await post(tA, { aktion: "wiederoeffnen", grund: "Nachtrag eines vergessenen Dienstes" });
    expect(w.status, w.roh).toBe(409);
    expect(w.code).toBe("KORREKTUR_ERFORDERLICH");
    expect(w.roh).toMatch(/korrektur-beginnen/);
    const vorA = await roh(raumA);
    const k = await post(tA, KORREKTUR[0]);
    expect(k.status, k.roh).toBe(200);
    expect(await roh(raumA)).not.toBe(vorA);
    expect(await roh(raumB)).toBe(vorB);
    /* Leitung B (Monat dort nicht abgeschlossen): kein Export, nichts geschrieben — die Fachprüfung bleibt. */
    const x = await post(tB, { aktion: "lohnexport", ...TROTZ });
    expect(x.status, x.roh).toBeGreaterThanOrEqual(400);
    expect(x.status).not.toBe(403);
    expect(await roh(raumB)).toBe(vorB);
    /* Marke und Revision schreibt nur die Route: ein PUT der Leitung mit selbstgesetzter Exportmarke kommt nicht durch. */
    const sichtB = (await anfrage("bestand", { methode: "GET", token: tB }));
    const gefaelscht = structuredClone(sichtB.bestand);
    gefaelscht.mandanten[0].monatsabschluss = { [OKT]: { abgeschlossen: true, revision: 1, revisionen: [], lohnexport: { am: "2026-11-05T09:00:00.000Z", n: 1 } } };
    const put = await anfrage("bestand", { methode: "PUT", token: tB, rumpf: { bestand: gefaelscht, etag: sichtB.etag } });
    /* Der Server nimmt den Rest an oder lehnt ab — die Marke übernimmt er in keinem Fall aus dem Rumpf. */
    expect(await roh(raumB), put.roh).not.toMatch(/"lohnexport"/);
  });

  it("Betreiber-PUT mit neuem Betrieb: erfundene Exportmarke und eingefrorenes Ist werden verworfen (kein Korrekturweg auf erfundener Grundlage)", async () => {
    const { zusammenfuehren } = await import("../server/lib/rechte.mjs");
    const alt = { version: VERSION, mandanten: [betrieb("m1")] };
    const neuer = exportiert("m9");
    neuer.istEingefroren = { [OKT]: { a1: { erfunden: true } } };
    expect(neuer.monatsabschluss[OKT].lohnexport, "Vorbedingung: die Marke ist gesetzt").toBeTruthy();
    const neu = { ...structuredClone(alt), mandanten: [...structuredClone(alt.mandanten), neuer] };
    const e = zusammenfuehren(alt, neu, { rolle: "betreiber", person: null });
    expect(e && !e.verweigert, "Betreiber legt den Betrieb an").toBe(true);
    const m9 = e.mandanten.find((x) => x.id === "m9");
    expect(m9, "neuer Betrieb vorhanden").toBeTruthy();
    expect(m9).not.toHaveProperty("monatsabschluss");
    expect(m9).not.toHaveProperty("istEingefroren");
    expect(JSON.stringify(m9)).not.toMatch(/"lohnexport"/);
    /* Bestehender Betrieb behält seinen Stand unverändert. */
    expect(e.mandanten.find((x) => x.id === "m1").monatsabschluss).toEqual(alt.mandanten[0].monatsabschluss);
  });

  it("Mutation „Rollenprüfung entfernt“: ohne sie käme die Planung durch (die Rollenfälle oben wären rot)", async () => {
    const raum = "v40-mutation-rolle";
    await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [exportiert("m1")] }, { durch: "Pruefung" });
    const tP = await token("p1", raum);
    expect((await post(tP, KORREKTUR[0])).status).toBe(403);
    haken({ rolleOffen: true });
    const k = await post(tP, KORREKTUR[0]);
    expect(k.status, k.roh).toBe(200);
    expect(k.ereignis).toMatchObject({ art: "korrektur-beginn" });
  });

  it("Notschalter: bei LOHNEXPORT_AN false 409 LOHNEXPORT_NICHT_FREIGEGEBEN, Rolle vor Sperre, Bestand byte-gleich, Spur", async () => {
    const raum = "v40-notschalter";
    await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [exportiert("m1")] }, { durch: "Pruefung" });
    const [tL, tP] = [await token("l1", raum), await token("p1", raum)];
    const vor = await roh(raum);
    haken({ notschalter: true });
    for (const r of [{ aktion: "lohnexport" }, ...KORREKTUR]) {
      const a = await post(tL, r);
      expect(a.status, `${r.aktion}: ${a.roh}`).toBe(409);
      expect(a.code, r.aktion).toBe(MA.LOHNEXPORT_NICHT_FREIGEGEBEN);
    }
    expect((await post(tP, { aktion: "lohnexport" })).status).toBe(403);
    expect(await roh(raum)).toBe(vor);
    const spur = (await spurLesen()).filter((z) => /nicht freigegeben/.test(z.zusatz || ""));
    expect(spur.length).toBeGreaterThanOrEqual(4);
    expect(spur.every((z) => z.ausgang === "abgewiesen")).toBe(true);
    haken();
    expect((await post(tL, KORREKTUR[0])).status).toBe(200);
  });
});

describe("6. Oberfläche", () => {
  const sitzFuer = (m, rolle) => ({ rolle, mandant: m, person: m.personen.find((p) => p.rolle === rolle), db: { session: { rolle } } });
  const text = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  it("Lohnausgabe: „Als CSV ausgeben“, Summen, Blatt zum Gegenlesen und der Hinweis „Zuschlagsbasis vorläufig“; kein „nicht freigegeben“", async () => {
    const { Lohnausgabe } = await import("../src/ansichten/lohnausgabe.jsx");
    const t = text(h(Lohnausgabe, { sitz: sitzFuer(betrieb("m1"), "leitung"), ym: OKT, akt: {} }));
    expect(t).toContain("Als CSV ausgeben");
    expect(t).toContain("Blatt zum Gegenlesen");
    expect(t).toContain("Summen je Lohnart");
    expect(t).toContain(MA.ZUSCHLAGSBASIS_HINWEIS);
    expect(t).toContain("Zuschlagsbasis vorläufig: Prüfung durch das Lohnbüro steht aus");
    expect(t).not.toContain("nicht freigegeben");
    expect(t).not.toContain("keine Lohndatei");
  });
  it("Monatsabschluss: „Lohnexport bestätigen“ nur mit org.edit (Leitung), nicht für Planung; abgeschlossen, noch nicht exportiert", async () => {
    const { Monatsabschluss } = await import("../src/ansichten/monatsabschluss.jsx");
    const m = MA.abschliessen(betrieb("m1"), { monat: OKT, trotzPrueffaellen: true }, WER_L1, new Date(JETZT), "ma-u", "2026-11-05").mandant;
    const akt = { monatAbschliessen() {}, lohnexportBestaetigen() {} };
    expect(text(h(Monatsabschluss, { sitz: sitzFuer(m, "leitung"), ym: OKT, akt }))).toContain("Lohnexport bestätigen");
    expect(text(h(Monatsabschluss, { sitz: sitzFuer(m, "planer"), ym: OKT, akt }))).not.toContain("Lohnexport bestätigen");
  });
  it("Blatt zum Gegenlesen und Rückmeldung tragen den Hinweis; die CSV-Datei bleibt unverändert (Spalten, Dateiname, kein Hinweis in der Datei)", async () => {
    const m = betrieb("m1");
    expect(FL.lohnausgabeText(m, OKT)).toContain(MA.ZUSCHLAGSBASIS_HINWEIS);
    const csv = FL.datevCSV(m, OKT);
    expect(csv.split("\r\n")[0]).toBe("﻿Personalnummer;Nachname;Vorname;Lohnart;Bezeichnung;Stunden;Monat;Jahr");
    expect(csv).not.toContain("vorläufig");
    expect(FL.lohnausgabeDateiname(m, OKT, "csv")).toMatch(/\.csv$/);
    expect(await lies("src/app/aktionen/stammdaten.js")).toMatch(/Lohnartensätze ausgegeben\. \$\{ZUSCHLAGSBASIS_HINWEIS\}/);
  });
  it("Der Hinweis fehlt in der CSV-Datei, steht aber in der Rückfrage vor dem Download (immer) und in der Ersatzanzeige", async () => {
    const q = await lies("src/app/aktionen/stammdaten.js");
    const d = q.slice(q.indexOf("exportDATEV: (ym, wahl) => {"), q.indexOf("exportLohnBlatt: (ym) => {"));
    /* Die Rückfrage entsteht immer (nicht nur bei einer Prüfwarnung) und beginnt mit dem Hinweis. */
    expect(d).toMatch(/const warnung = `\$\{ZUSCHLAGSBASIS_HINWEIS\}[^`]*\$\{roh \|\| "Jetzt ausgeben\?"\}`;/);
    expect(d).not.toMatch(/if \(warnung && !window\.confirm/);
    expect(d.indexOf("if (!window.confirm(warnung)) return;")).toBeGreaterThan(-1);
    expect(d.indexOf("if (!window.confirm(warnung)) return;")).toBeLessThan(d.indexOf("datevCSV("));
    /* Ersatzanzeige (Download nicht möglich): der Hinweis steht im Titel, der Inhalt bleibt die reine CSV. */
    expect(d).toMatch(/setAusgabe\(\{ titel: `Lohnausgabe — \$\{ZUSCHLAGSBASIS_HINWEIS\}`, inhalt, begleit: b \? b\.inhalt : undefined \}\)/);
  });
  it("Aktionen der Oberfläche senden wieder (kein Sperrtext mehr); die Bedienelemente hängen nicht mehr an LOHNEXPORT_AN", async () => {
    for (const d of ["src/app/aktionen/plan.js", "src/app/aktionen/stammdaten.js", "src/ansichten/lohnausgabe.jsx",
      "src/ansichten/monatsabschluss.jsx", "src/ansichten/monatskorrektur.jsx"]) {
      const q = await lies(d);
      expect(q, d).not.toContain("LOHNEXPORT_AN");
      expect(q, d).not.toMatch(/nicht freigegeben/);
    }
    const plan = await lies("src/app/aktionen/plan.js");
    expect(plan).toMatch(/lohnexportBestaetigen: async/);
    expect(plan).toMatch(/monatKorrektur: async/);
    expect(await lies("src/app/aktionen/stammdaten.js")).toMatch(/exportDATEV: \(ym, wahl\) => \{/);
  });
  it("Monatsplan: die Planvorschlag-Fläche nur mit PLANER_AN; Anheftungen und Verteilung bleiben (Kernwirkung)", async () => {
    const q = await lies("src/ansichten/monatsplan.jsx");
    expect(q).toMatch(/\{PLANER_AN && <PlanerVorschlag m=\{m\} ym=\{ym\} sitz=\{sitz\} akt=\{akt\} \/>\}/);
    expect(q.match(/<PlanerVorschlag\b/g)).toHaveLength(1);
    expect(q).toMatch(/^ {6}<Anheftungen m=\{m\}/m);
    expect(q).toMatch(/^ {6}<PlanerVerteilung m=\{m\}/m);
    expect(q).toContain('import { PLANER_AN } from "../../server/lib/engine/planer.mjs";');
  });
});

describe("7. Lohnart 1200 (A-6) beeinflusst Konto und Abschluss-Salden nicht", () => {
  it("andere Lohnartennummern (auch Mehrarbeit) ändern Konto offen und abgeschlossen nicht; die Lohnzeile folgt dem Konto", () => {
    const normal = betrieb("m1");
    const gleich = { ...normal };
    const anders = { ...normal, lohnarten: { ...structuredClone(LOHNARTEN_STD), mehrarbeit: { nr: "2200", text: "MA" } } };
    for (const p of normal.personen) expect(FL.stundenkonto(anders, p, OKT), p.id).toEqual(FL.stundenkonto(gleich, p, OKT));
    const zu = (m) => MA.abschliessen(m, { monat: OKT, trotzPrueffaellen: true }, WER_L1, new Date(JETZT), "ma-z", "2026-11-05").mandant;
    const [zn, za] = [zu(normal), zu(anders)];
    for (const p of normal.personen) expect(FL.stundenkonto(za, p, OKT), p.id).toEqual(FL.stundenkonto(zn, p, OKT));
    expect(FL.mehrarbeitNr(za, OKT)).toBe("2200");
    expect(FL.mehrarbeitNr(zn, OKT)).toBe("1200");
  });
});
