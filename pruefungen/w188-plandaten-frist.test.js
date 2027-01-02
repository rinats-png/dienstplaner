/* ==========================================================================
   W188 = F36 (Betreiberentscheidung 2026-12-05 11:00; Befund B-W177-1): Plandaten jenseits der Plandatenfrist, die
   gespeichert nicht (mehr) da sind, kommen auf keinem Schreibweg zurück (server/lib/plandaten-frist.mjs, aufgerufen in
   bestandSchreiben — Voll-PUT, Teilweg, Import, Stapel, Gestalt und Serverwege laufen dort durch). Gespeichertes vor dem
   Stichtag (Löschlauf noch nicht gelaufen, Aufbewahrungssperre) bleibt, wie die Übermittlung es bringt. Das
   Wiederherstellen (neue Epoche) ist der Datenrettungsweg und bleibt unberührt (Löschbuch mit CENTRIC_LOESCHBUCH bereinigt).
   Voll-PUT und Teilweg gegeneinander: pruefungen/w177-variante-c-netz.test.js (Pin B-W177-1 umgestellt).
   Nur synthetische Daten (Temp-Ordner), feste Uhr.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { plandatenFristSichern, planFristZaehler } from "../server/lib/plandaten-frist.mjs";
import { readFileSync } from "node:fs";
import { demobestand, personTag } from "../src/lib/fachlogik.js";
import { imWirkungsRaum } from "../server/lib/wirkungsraum.mjs";

const HEUTE = "2026-12-03";                                  // Stichtag der Plandaten (24 Monate): 2024-12-03
const kopie = (x) => JSON.parse(JSON.stringify(x));
beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`)); });
afterAll(() => { vi.useRealTimers(); });

const FRISTEN = { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 };
const betrieb = (x = {}) => ({ id: "m1", name: "Synthetisch", aufbewahrung: { ...FRISTEN }, personen: [], abweichungen: {}, ...x });
const ohneScherben = async () => null;

describe("W188 F36: Regel (rein)", () => {
  const alt = { mandanten: [betrieb({ einsatzbereiche: { "a1|2024-11-01": "x" }, veroeffentlichung: { "2024-10": { v: 1 } },
    aenderungen: [{ id: "c1", datum: "2024-10-01" }] })] };
  const scherbe = (inhalt) => async (k) => (k.endsWith(":2024-10") ? { felder: { abweichungen: inhalt } } : null);

  it("vor dem Stichtag, gespeichert nicht da: nicht übernommen; ab dem Stichtag und Gespeichertes: übernommen (auch geändert)", async () => {
    const neu = { mandanten: [betrieb({ abweichungen: { "a1|2024-10-03": "F", "a1|2024-10-04": "S", "a1|2024-12-02": "F",
      "a1|2024-12-03": "F", "a1|2025-03-01": "N" } })] };
    const r = await plandatenFristSichern(scherbe({ "a1|2024-10-04": "F" }), "r", alt, kopie(neu), HEUTE);
    expect(r.verworfen).toBe(2);
    expect(r.bestand.mandanten[0].abweichungen).toEqual({ "a1|2024-10-04": "S", "a1|2024-12-03": "F", "a1|2025-03-01": "N" });
  });
  it("Kernfelder, Monatsfelder des Entwurfsmodells und Änderungsverlauf: dieselbe Regel", async () => {
    const neu = { mandanten: [betrieb({
      einsatzbereiche: { "a1|2024-11-01": "x", "a1|2024-11-02": "y", "a1|2025-01-01": "z" },
      veroeffentlichung: { "2024-10": { v: 1 }, "2024-11": { v: 2 }, "2024-12": { v: 3 } },
      aenderungen: [{ id: "c1", datum: "2024-10-01" }, { id: "c2", datum: "2024-10-02" }, { id: "c3", datum: "2025-01-01" }] })] };
    const r = await plandatenFristSichern(ohneScherben, "r", alt, kopie(neu), HEUTE);
    const m = r.bestand.mandanten[0];
    expect(m.einsatzbereiche).toEqual({ "a1|2024-11-01": "x", "a1|2025-01-01": "z" });
    expect(m.veroeffentlichung).toEqual({ "2024-10": { v: 1 }, "2024-12": { v: 3 } });   // 2024-12: Monat nicht ganz vor dem Stichtag
    expect(m.aenderungen.map((c) => c.id)).toEqual(["c1", "c3"]);
    expect(r.verworfen).toBe(3);
  });
  /* Opus-Prüfung W188, X3: Der Änderungsverlauf wurde über JSON.stringify verglichen — ein gespeicherter Eintrag mit anderer
     Schlüsselreihenfolge oder mit geändertem Inhalt galt als „nicht gespeichert“ und wurde verworfen. Jetzt: über die Kennung
     (`id`), ohne Kennung schlüsselgeordnet. */
  it("X3: Änderungsverlauf — gespeicherter Eintrag bleibt bei anderer Schlüsselreihenfolge und bei geändertem Inhalt (gleiche id)", async () => {
    const gespeichert = { mandanten: [betrieb({ aenderungen: [
      { id: "c1", personId: "a1", datum: "2024-10-01", von: "-", nach: "F" },
      { personId: "a1", datum: "2024-10-02", von: "F", nach: "S", wer: { rolle: "planung", person: "p1" } }] })] };
    const neu = { mandanten: [betrieb({ aenderungen: [
      { nach: "F", von: "-", datum: "2024-10-01", personId: "a1", id: "c1" },                                  // Reihenfolge anders
      { wer: { person: "p1", rolle: "planung" }, nach: "S", von: "F", datum: "2024-10-02", personId: "a1" },   // ohne id, Reihenfolge anders
      { id: "c1", personId: "a1", datum: "2024-10-01", von: "-", nach: "N" },                                  // gleiche id, Inhalt geändert
      { id: "c9", personId: "a1", datum: "2024-10-05", von: "-", nach: "F" },                                  // nicht gespeichert
      { personId: "a1", datum: "2024-10-06", von: "-", nach: "F" }] })] };                                     // nicht gespeichert, ohne id
    const r = await plandatenFristSichern(ohneScherben, "r", gespeichert, kopie(neu), HEUTE);
    expect(r.verworfen).toBe(2);
    expect(r.bestand.mandanten[0].aenderungen).toEqual(neu.mandanten[0].aenderungen.slice(0, 3));
  });
  it("ungültige Fristangabe, neuer Betrieb, nichts vor dem Stichtag: unverändert (dasselbe Objekt)", async () => {
    const zuAlt = { abweichungen: { "a1|2020-01-01": "F" } };
    const ungueltig = { mandanten: [betrieb({ aufbewahrung: { plandatenMonate: "x" } })] };
    const n1 = { mandanten: [betrieb({ aufbewahrung: { plandatenMonate: "x" }, ...zuAlt })] };
    expect((await plandatenFristSichern(ohneScherben, "r", ungueltig, n1, HEUTE)).bestand).toBe(n1);
    const n2 = { mandanten: [betrieb({ id: "m2", ...zuAlt })] };
    expect((await plandatenFristSichern(ohneScherben, "r", alt, n2, HEUTE)).bestand).toBe(n2);
    const n3 = { mandanten: [betrieb({ abweichungen: { "a1|2025-01-01": "F" } })] };
    expect((await plandatenFristSichern(ohneScherben, "r", alt, n3, HEUTE))).toEqual({ bestand: n3, verworfen: 0 });
  });
  it("Frist des Betriebs gilt (36 Monate: 2024-10 liegt innerhalb)", async () => {
    const lang = { mandanten: [betrieb({ aufbewahrung: { ...FRISTEN, plandatenMonate: 36 } })] };
    const neu = { mandanten: [betrieb({ aufbewahrung: { ...FRISTEN, plandatenMonate: 36 }, abweichungen: { "a1|2024-10-03": "F" } })] };
    expect((await plandatenFristSichern(ohneScherben, "r", lang, neu, HEUTE)).verworfen).toBe(0);
  });
});

describe("W188 F36: jeder Schreibweg über bestandSchreiben; Wiederherstellen ausgenommen", () => {
  let wurzel, B, laden, raumNr = 0;
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w188a-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    B = await import("../server/lib/bestand.mjs");
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
  });
  afterAll(async () => { if (wurzel) await rm(wurzel, { recursive: true, force: true }); });
  const lesen = async (raum) => (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0];
  const anlegen = async (abw) => {
    const raum = `w188-${++raumNr}`;
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [betrieb({ abweichungen: abw }), betrieb({ id: "m2", abweichungen: abw })] }, { durch: "Pruefung" });
    return raum;
  };

  it("nach dem Löschen: eine alte Kopie bringt die Einteilung nicht zurück; Neues jenseits der Frist entsteht nicht", async () => {
    const raum = await anlegen({ "a1|2024-10-03": "F", "a1|2025-01-10": "F" });
    const geloescht = { version: 9, mandanten: [betrieb({ abweichungen: { "a1|2025-01-10": "F" } }), betrieb({ id: "m2", abweichungen: { "a1|2025-01-10": "F" } })] };
    expect((await B.bestandSchreiben(laden(), raum, geloescht, { durch: "Pruefung" })).ok).toBe(true);
    const alteKopie = { version: 9, mandanten: [betrieb({ abweichungen: { "a1|2024-10-03": "F", "a1|2024-11-01": "S", "a1|2025-01-10": "F", "a1|2025-02-01": "N" } }),
      betrieb({ id: "m2", abweichungen: { "a1|2025-01-10": "F" } })] };
    const r = await B.bestandSchreiben(laden(), raum, alteKopie, { durch: "Pruefung" });
    expect(r.ok).toBe(true);
    expect(r.planVerworfen).toBe(2);
    expect((await lesen(raum)).abweichungen).toEqual({ "a1|2025-01-10": "F", "a1|2025-02-01": "N" });
  });
  it("gespeichert vor dem Stichtag (Löschlauf noch nicht gelaufen): bleibt, ändern und löschen gehen wie bisher", async () => {
    const raum = await anlegen({ "a1|2024-10-03": "F" });
    const aendern = { version: 9, mandanten: [betrieb({ abweichungen: { "a1|2024-10-03": "S" } }), betrieb({ id: "m2", abweichungen: { "a1|2024-10-03": "F" } })] };
    const r = await B.bestandSchreiben(laden(), raum, aendern, { durch: "Pruefung" });
    expect(r.ok && !r.planVerworfen).toBe(true);
    expect((await lesen(raum)).abweichungen).toEqual({ "a1|2024-10-03": "S" });
    await B.bestandSchreiben(laden(), raum, { ...aendern, mandanten: [betrieb(), aendern.mandanten[1]] }, { durch: "Pruefung" });
    expect((await lesen(raum)).abweichungen).toEqual({});
  });
  it("Wiederherstellen (neue Epoche, Datenrettung): unberührt — bereinigt wird über das Löschbuch (CENTRIC_LOESCHBUCH) oder den nächsten Löschlauf", async () => {
    const raum = await anlegen({ "a1|2025-01-10": "F" });
    const sicherung = { version: 9, mandanten: [betrieb({ abweichungen: { "a1|2024-10-03": "F", "a1|2025-01-10": "F" } }), betrieb({ id: "m2" })] };
    const r = await B.bestandSchreiben(laden(), raum, sicherung, { durch: "Pruefung", neueEpoche: true });
    expect(r.ok && !r.planVerworfen).toBe(true);
    expect((await lesen(raum)).abweichungen).toHaveProperty("a1|2024-10-03");
  });
  it("erster Schreibvorgang eines Raums (Anlegen, Rücksicherung in einen leeren Raum): unberührt", async () => {
    const raum = await anlegen({ "a1|2024-10-03": "F" });
    expect((await lesen(raum)).abweichungen).toEqual({ "a1|2024-10-03": "F" });
  });
  /* Opus-Prüfung W188, X2: Jeder Weg außer dem Voll-PUT (Serverwege, Import, Stapel …) schreibt die Protokollzeile
     `plan-verworfen` — zentral in bestandSchreiben, nur die Anzahl und der Weg, keine Person|Tag-Schlüssel. */
  it("X2: ein Serverweg (hier „Stapel“) schreibt genau eine Protokollzeile plan-verworfen mit Anzahl und Weg", async () => {
    const { spurLesen } = await import("../server/lib/schutz.mjs");
    const raum = await anlegen({ "a1|2025-01-10": "F" });
    const vorher = (await spurLesen(1)).filter((z) => z.ausgang === "plan-verworfen").length;
    const alteKopie = { version: 9, mandanten: [betrieb({ abweichungen: { "a1|2024-10-03": "F", "a1|2024-10-04": "S", "a1|2025-01-10": "F" } }), betrieb({ id: "m2", abweichungen: { "a1|2025-01-10": "F" } })] };
    const r = await B.bestandSchreiben(laden(), raum, alteKopie, { durch: "Stapel" });
    expect(r.planVerworfen).toBe(2);
    const zeilen = (await spurLesen(1)).filter((z) => z.ausgang === "plan-verworfen");
    expect(zeilen.length - vorher).toBe(1);
    const z = zeilen.find((x) => String(x.zusatz).includes(raum));
    expect(z).toMatchObject({ art: "schreiben", weg: "Stapel" });
    expect(z.zusatz).toMatch(/\b2 Plandaten jenseits der Aufbewahrungsfrist nicht übernommen/);
    expect(z.zusatz).not.toMatch(/a1\|/);
    /* Nichts verworfen (der gespeicherte Stand noch einmal): keine weitere Zeile. */
    await B.bestandSchreiben(laden(), raum, (await B.bestandLesenStreng(laden(), raum)).bestand, { durch: "Stapel" });
    expect((await spurLesen(1)).filter((x) => x.ausgang === "plan-verworfen").length - vorher).toBe(1);
  });
});

describe("W188 F36: über HTTP (Voll-PUT der Leitung)", () => {
  const WIRT = "127.0.0.1:3000";
  let wurzel, daten, token, lesenGespeichert, ROH, M0, nr = 0;
  async function anfrage(pfad, methode = "GET", rumpf) {
    nr += 1;
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.88.1.${nr % 250}`, authorization: `Bearer ${token}`,
      ...(methode === "GET" ? {} : { "content-type": "application/json" }) };
    const a = await imWirkungsRaum(null, () => daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf) }) }), {}));
    let d = {}; try { d = await a.json(); } catch { /* leer */ }
    return { status: a.status, ...d };
  }
  beforeAll(async () => {
    ROH = demobestand();
    M0 = ROH.mandanten[0];
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w188b-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-w188-0123456789";
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    const { getStore } = await import("../server/lib/ablage.mjs");
    const B = await import("../server/lib/bestand.mjs");
    const G = await import("../server/lib/gestalt.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    daten = (await import("../server/funktionen/daten.mjs")).default;
    const raum = "w188-http";
    lesenGespeichert = async () => (await B.bestandLesenStreng(getStore({ name: "centric", consistency: "strong" }), raum)).bestand;
    await B.bestandSchreiben(getStore({ name: "centric", consistency: "strong" }), raum, G.personenAngleichen(kopie(ROH)), { durch: "Pruefung" });
    const leitung = M0.personen.find((p) => p.rolle === "leitung" && p.status === "aktiv").id;
    token = (await sitzungAnlegen({ bestand: raum, name: "LT", betrieb: 0, mandantId: M0.id, rolle: "leitung", person: leitung }, 2 * 3600 * 1000)).token;
  });
  afterAll(async () => { if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

  it("eine Einteilung jenseits der Frist: 200 mit Hinweis, nicht gespeichert; die übrige Änderung wirkt", async () => {
    const g = await anfrage("/api/bestand");
    expect(g.status).toBe(200);
    const bestand = kopie(g.bestand);
    const m = bestand.mandanten.find((x) => x.id === M0.id);
    const p = m.personen.find((x) => x.status === "aktiv" && x.rolle === "mitarbeiter");
    const alt = `${p.id}|2024-10-03`;
    expect((await lesenGespeichert()).mandanten[0].abweichungen).not.toHaveProperty(alt);
    /* Der Dienst laut Schichtfolge — keine Regel (Ruhezeit) steht dagegen; es geht allein um die Frist. */
    const soll = personTag(m, p, "2024-10-03").dienstId || m.dienstarten[0].id;
    m.abweichungen[alt] = soll;
    m.name = `${m.name} (W188)`;
    const a = await anfrage("/api/bestand", "PUT", { bestand, etag: g.etag, durch: "Pruefung" });
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(200);
    expect(String(a.hinweis)).toMatch(/jenseits der Aufbewahrungsfrist/);
    expect(a.fristVerworfen).toBe(1);                                  // X1: Zahl für die Oberfläche
    /* X2: genau eine Protokollzeile (nicht zentral und im PUT doppelt), mit der Rolle der Sitzung. */
    const { spurLesen } = await import("../server/lib/schutz.mjs");
    const pv = (await spurLesen(1)).filter((z) => z.ausgang === "plan-verworfen");
    expect(pv).toHaveLength(1);
    expect(pv[0]).toMatchObject({ art: "schreiben", rolle: "leitung" });
    const roh = (await lesenGespeichert()).mandanten.find((x) => x.id === M0.id);
    expect(roh.abweichungen).not.toHaveProperty(alt);
    expect(roh.name).toBe(m.name);
  });
});

describe("W188 F36 X2: Import meldet, was wegen der Plandatenfrist nicht übernommen wurde", () => {
  it("planFristZaehler: Anzahl als eigener Zähler; ohne Verworfenes unverändert", () => {
    expect(planFristZaehler({ modelleNeu: 1 }, { ok: true, planVerworfen: 2 })).toEqual({ modelleNeu: 1, planFristNichtUebernommen: 2 });
    const z = { neu: 3 };
    expect(planFristZaehler(z, { ok: true })).toBe(z);
    expect(planFristZaehler(z, { ok: true, planVerworfen: 0 })).toBe(z);
  });
  const quelle = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
  it("beide Übernahmen (Personen, Schichtmodelle) zählen über planFristZaehler; der Endpunkt nennt die Zahl im Protokoll", () => {
    for (const d of ["server/lib/import/uebernahme.mjs", "server/lib/import/schichtuebernahme.mjs"])
      expect(quelle(d), d).toMatch(/planFristZaehler\([^)]*, erg\)/);
    const imp = quelle("server/funktionen/import.mjs");
    expect(imp.match(/wegen Plandatenfrist nicht übernommen/g) || []).toHaveLength(2);
  });
  it("die Oberfläche zeigt die Zahl im Ergebnis beider Importe", () => {
    for (const d of ["src/ansichten/import-schicht.jsx", "src/ansichten/import-datei.jsx"])
      expect(quelle(d), d).toMatch(/planFristNichtUebernommen[\s\S]{0,200}wegen der Plandatenfrist nicht übernommen/);
  });
});
