/* ==========================================================================
   W183, F23 (a): Kontrollierter Löschweg für abgelaufene Ortsangaben (docs/acc45/F23-LOESCHWEG.md Abschnitt 2),
   dunkel hinter CENTRIC_LOESCHWEG_KONTROLLIERT.
   - Nur die Standortfelder gehen; Zeiten, Kennzeichen, Ist-Zeiten, eingefrorenes Ist bleiben (tief verglichen).
   - Prüfvermerk am Stempel (`standortGeloescht`, nur das Datum) und im abgeschlossenen Monat (Verlaufsereignis
     `loeschung`, ohne Werte); die Prüfsumme des Abschlusses wird nachvollziehbar neu gebunden, der Ergebnisprüfwert
     (Ist ohne Standort) bleibt gleich. Lohnexport-Freigabe und Bestätigung bleiben möglich.
   - Ist die Prüfsumme schon vorher abweichend oder läuft eine Korrektur: nichts gelöscht (fail-closed).
   - Ohne Schalter bytegleich wie bisher.
   Nur synthetische Daten; feste Uhr (nur Date gefälscht); Wegwerfablage.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const JETZT = "2027-02-15T09:00:00Z";
const HEUTE = "2027-02-15";
const OKT = "2026-10";
const SCHALTER = "CENTRIC_LOESCHWEG_KONTROLLIERT";
const ORTWERT = "Probeort-Sued-W183";
const KENN = "standortGeloescht";
const WIRT = "127.0.0.1:3000";
const WER_L1 = { personId: "l1", name: "L1", rolle: "leitung" };
const WER_L2 = { personId: "l2", name: "L2", rolle: "leitung" };
const TROTZ = { trotzVormonat: true, vormonatKategorie: "vor_inbetriebnahme", vormonatGrund: "Vormonate ohne Zeitdaten vor dem Start" };
let AUF, SL, MA, App, FL, G, B, daten, laden, sitzungAnlegen, wurzel;
let nr = 0;

const STEMPEL = () => ({ start: "06:00", startAm: `${OKT}-05T05:00:00.000Z`, ende: "14:00", endeAm: `${OKT}-05T13:00:00.000Z`,
  quelle: "app", ortStart: ORTWERT, ortEnde: ORTWERT, geoStart: { status: "INNERHALB", entfernungM: 41 },
  geprueftStart: true, innerhalbStart: true, markierungen: ["spaet"],
  abschnitt2: { start: "15:00", ende: "16:00", ortStart: ORTWERT, geoStart: { status: "INNERHALB", entfernungM: 42 } } });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w183-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-w183-0123456789";
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  AUF = await import("../server/lib/aufbewahrung.mjs");
  SL = await import("../server/lib/standortloeschung.mjs");
  MA = await import("../server/lib/monatsabschluss.mjs");
  App = await import("../src/App.jsx");
  FL = await import("../src/lib/fachlogik.js");
  G = await import("../server/lib/gestalt.mjs");
  B = await import("../server/lib/bestand.mjs");
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
}, 120000);
afterEach(() => { delete process.env[SCHALTER]; });
afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

/* ------------------------------ Betrieb ------------------------------ */
const ROLLEN = { l1: "leitung", l2: "leitung", a1: "mitarbeiter", a2: "mitarbeiter" };
function betrieb() {
  const m = App.leererMandant("Ortsprobe", "pflege");
  const e1 = m.einheiten[0].id;
  const F = { ...m.dienstarten[0], mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {}, id: "F", name: "Früh", kurz: "F",
    start: "06:00", ende: "14:00", pause: 30, form: "regel" };
  m.id = "m1"; m.bundesland = "BY"; m.dienstarten = [F];
  m.personen = Object.keys(ROLLEN).map((id, i) => ({ ...App.zugangsPerson(ROLLEN[id], e1, i + 1), id, vorname: "V", nachname: id.toUpperCase(),
    personalnummer: `P${i + 1}`, rolle: ROLLEN[id], eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e1 }],
    imSchichtdienst: false, wochenstunden: 39, geburtstag: "1985-01-01" }));
  m.abweichungen = {}; m.erfassung = {};
  for (const t of ["05", "06", "07"]) {
    m.abweichungen[`a1|${OKT}-${t}`] = "F";
    m.erfassung[`a1|${OKT}-${t}`] = { start: null, ende: null, bestaetigt: true, grund: "" };
  }
  m.einstempeln = { [`a1|${OKT}-05`]: STEMPEL() };
  m.abwesenheiten = []; m.anfragen = []; m.nachrichten = []; m.monatsabschluss = {};
  m.aufbewahrung = { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 };
  return m;
}
const zu = (m) => {
  const r = MA.abschliessen(m, { monat: OKT, trotzPrueffaellen: true }, WER_L1, new Date(JETZT), `ma-${OKT}`, HEUTE);
  if ("status" in r) throw new Error(r.grund);
  return r.mandant;
};
const K = `a1|${OKT}-05`;
const ohneKenn = (e) => { const { [KENN]: _k, ...rest } = e; void _k; return rest; };
/** Ergebnisprüfwert unabhängig gerechnet: Ist des Monats, Stempel ohne Standort und ohne Prüfvermerk. */
const ergebnisUnabhaengig = (m) => {
  const ist = MA.istDesMonats(m, OKT);
  const s = Object.fromEntries(Object.entries(ist.einstempeln).map(([k, v]) => [k, ohneKenn(AUF.ohneStandort(v))]));
  return JSON.stringify({ ...ist, einstempeln: s });
};

describe("W183 (a) rein: raeumen mit standortKontrolliert", () => {
  it("Schalter aus: ohne Option bytegleich wie bisher (Standort weg, kein Vermerk, Prüfsumme bricht wie T-a4)", () => {
    const m = zu(betrieb());
    const a = AUF.raeumen(m, HEUTE), b = SL.raeumen(m, HEUTE, { standortKontrolliert: false });
    expect(JSON.stringify(SL.raeumen(m, HEUTE))).toBe(JSON.stringify(a));
    expect(() => AUF.raeumen(m, HEUTE, { standortKontrolliert: true })).toThrow(/standortloeschung/);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    expect(a.mandant.einstempeln[K]).not.toHaveProperty(KENN);
    expect(a.mandant.monatsabschluss[OKT].verlauf.some((x) => x.art === "loeschung")).toBe(false);
  });

  it("T-a1: nur die Standortfelder gehen (oben und abschnitt2), alles andere gleich, Prüfvermerk am Stempel", () => {
    const m = betrieb();
    const neu = SL.raeumen(m, HEUTE, { standortKontrolliert: true }).mandant.einstempeln[K];
    expect(neu[KENN]).toBe(HEUTE);
    expect(ohneKenn(neu)).toEqual(AUF.ohneStandort(m.einstempeln[K]));
    expect(neu).toMatchObject({ start: "06:00", ende: "14:00", markierungen: ["spaet"], abschnitt2: { start: "15:00", ende: "16:00" } });
    expect(JSON.stringify(neu)).not.toContain(ORTWERT);
  });

  it("T-a2: Stempel nach dem Stichtag und gesperrte Gründe-Regel: unverändert, kein Vermerk", () => {
    const m = betrieb();
    m.einstempeln[`a1|${HEUTE.slice(0, 7)}-01`] = { ...STEMPEL(), startAm: `${HEUTE.slice(0, 7)}-01T05:00:00.000Z` };
    const r = SL.raeumen(m, HEUTE, { standortKontrolliert: true }).mandant;
    expect(r.einstempeln[`a1|${HEUTE.slice(0, 7)}-01`]).toEqual(m.einstempeln[`a1|${HEUTE.slice(0, 7)}-01`]);
    for (const g of ["grund", "standort"]) {
      const x = SL.raeumen(m, HEUTE, { standortKontrolliert: true, gesperrt: new Set([g]) }).mandant;
      expect(x.einstempeln[K], g).toEqual(m.einstempeln[K]);
    }
  });

  it("T-a4: abgeschlossener Monat — Prüfsumme neu gebunden, Ergebnisprüfwert gleich, Verlaufsereignis ohne Werte", () => {
    const m = zu(betrieb());
    const alt = m.monatsabschluss[OKT];
    const r = SL.raeumen(m, HEUTE, { standortKontrolliert: true });
    const e = r.mandant.monatsabschluss[OKT];
    expect(MA.istAbdruck(r.mandant, OKT)).toBe(e.abdruck);
    expect(e.abdruck).not.toBe(alt.abdruck);
    expect(ergebnisUnabhaengig(r.mandant)).toBe(ergebnisUnabhaengig(m));
    const ev = e.verlauf.filter((x) => x.art === "loeschung");
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ art: "loeschung", kategorie: "standort", regelId: "AUFB-GRUND-01", anzahl: 1, abdruck: e.abdruck });
    expect(ev[0].ergebnis).toMatch(/^[0-9a-f]{32}$/);
    expect(Object.keys(ev[0]).sort()).toEqual(["abdruck", "am", "anzahl", "art", "ergebnis", "grund", "id", "kategorie", "regelId", "wer"]);
    /* Abschlusseintrag sonst unverändert; das alte Abschlussereignis bleibt. */
    expect({ ...e, abdruck: alt.abdruck, verlauf: alt.verlauf }).toEqual(alt);
    expect(e.verlauf.slice(0, alt.verlauf.length)).toEqual(alt.verlauf);
    /* Ist-Zeiten und eingefrorenes Ist unverändert. */
    expect(r.mandant.erfassung).toEqual(m.erfassung);
    expect(r.mandant.istEingefroren).toEqual(m.istEingefroren);
    /* T-a5: kein Ortswert, keine Entfernung, kein Urteil im Abschluss oder Bericht. */
    for (const t of [JSON.stringify(e), JSON.stringify(r.bericht)])
      for (const w of [ORTWERT, "entfernungM", "INNERHALB", "geoStart", "ortStart"]) expect(t).not.toContain(w);
    expect(r.bericht.standort).toBe(1);
  });

  it("Lohnexport: Freigabe vor der Löschung, Bestätigung durch die zweite Person danach; Korrektur beginnbar", () => {
    const m = zu(betrieb());
    const f = MA.lohnexportFreigeben(m, { monat: OKT, ...FL.lohnexportStand(m, OKT) }, WER_L1, new Date(JETZT), "lf-1");
    expect("status" in f ? `${f.code} ${f.grund}` : "ok").toBe("ok");
    const nach = SL.raeumen(f.mandant, HEUTE, { standortKontrolliert: true }).mandant;
    expect(nach.monatsabschluss[OKT].exportFreigabe.abdruck).toBe(nach.monatsabschluss[OKT].abdruck);
    const b = MA.lohnexportBestaetigen(nach, { monat: OKT, ...FL.lohnexportStand(nach, OKT), ...TROTZ }, WER_L2, new Date(JETZT), "le-1",
      { zweiteFreigabe: true });
    expect("status" in b ? `${b.code} ${b.grund}` : "ok").toBe("ok");
    const k = MA.korrekturBeginnen(b.mandant, { monat: OKT, anlass: "fehler", grund: "Nachtrag zum Probebetrieb des Löschwegs" }, WER_L1, new Date(JETZT), "kb-1");
    expect("status" in k ? `${k.code} ${k.grund}` : "ok").toBe("ok");
  });

  it("nach bestätigtem Export: Löschung bindet die Prüfsumme neu, der Exportvermerk bleibt, Korrektur beginnbar", () => {
    const m = zu(betrieb());
    const b = MA.lohnexportBestaetigen(m, { monat: OKT, ...FL.lohnexportStand(m, OKT), ...TROTZ }, WER_L1, new Date(JETZT), "le-1");
    expect("status" in b ? `${b.code} ${b.grund}` : "ok").toBe("ok");
    const nach = SL.raeumen(b.mandant, HEUTE, { standortKontrolliert: true }).mandant;
    expect(nach.monatsabschluss[OKT].lohnexport).toEqual(b.mandant.monatsabschluss[OKT].lohnexport);
    expect(nach.einstempeln[K][KENN]).toBe(HEUTE);
    const k = MA.korrekturBeginnen(nach, { monat: OKT, anlass: "fehler", grund: "Nachtrag zum Probebetrieb des Löschwegs" }, WER_L1, new Date(JETZT), "kb-1");
    expect("status" in k ? `${k.code} ${k.grund}` : "ok").toBe("ok");
  });

  it("fail-closed: Prüfsumme schon vorher abweichend oder laufende Korrektur — Standort bleibt, kein Ereignis", () => {
    const m = zu(betrieb());
    const abw = { ...m, monatsabschluss: { ...m.monatsabschluss, [OKT]: { ...m.monatsabschluss[OKT], abdruck: "0".repeat(32) } } };
    const r = SL.raeumen(abw, HEUTE, { standortKontrolliert: true });
    expect(r.mandant.einstempeln[K]).toEqual(m.einstempeln[K]);
    expect(r.mandant.monatsabschluss[OKT]).toEqual(abw.monatsabschluss[OKT]);
    expect(r.bericht.standortZurueckgehalten).toBe(1);
    const b = MA.lohnexportBestaetigen(m, { monat: OKT, ...FL.lohnexportStand(m, OKT), ...TROTZ }, WER_L1, new Date(JETZT), "le-1");
    const k = MA.korrekturBeginnen(b.mandant, { monat: OKT, anlass: "fehler", grund: "Nachtrag zum Probebetrieb des Löschwegs" }, WER_L1, new Date(JETZT), "kb-1");
    const kr = SL.raeumen(k.mandant, HEUTE, { standortKontrolliert: true });
    expect(kr.mandant.einstempeln[K]).toEqual(m.einstempeln[K]);
  });

  it("deterministisch und idempotent: gleiche Eingabe, gleiches Ergebnis; zweiter Lauf am selben Tag ändert nichts", () => {
    const m = zu(betrieb());
    const a = SL.raeumen(m, HEUTE, { standortKontrolliert: true }).mandant;
    expect(SL.raeumen(m, HEUTE, { standortKontrolliert: true }).mandant).toEqual(a);
    const zweit = SL.raeumen(a, HEUTE, { standortKontrolliert: true }).mandant;
    expect(zweit.einstempeln).toEqual(a.einstempeln);
    expect(zweit.monatsabschluss).toEqual(a.monatsabschluss);
  });
});

/* ------------------------------ HTTP ------------------------------ */
async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.183.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}
let raumNr = 0;
async function raumMit({ abweichend = false } = {}) {
  const raum = `w183-${++raumNr}`;
  let m = zu(G.personenAngleichen(G.uebergabenAngleichen({ version: 9, mandanten: [betrieb()] })).mandanten[0]);
  if (abweichend) m = { ...m, monatsabschluss: { ...m.monatsabschluss, [OKT]: { ...m.monatsabschluss[OKT], abdruck: "0".repeat(32) } } };
  await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [m] }, { durch: "Pruefung" });
  const token = (await sitzungAnlegen({ bestand: raum, name: "V L1", rolle: "leitung", person: "l1", betrieb: 0,
    mandantId: "m1", einheit: null }, 4 * 3600 * 1000)).token;
  const g = await gespeichert(raum);
  expect(MA.istAbdruck(g, OKT) === g.monatsabschluss[OKT].abdruck).toBe(!abweichend);          // Vorbedingung
  return { raum, token, vorher: g };
}
const gespeichert = async (raum) => (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0];

describe("W183 (a) HTTP: Löschlauf der Leitung", { timeout: 180000 }, () => {
  it("mit Schalter: Vorschau ohne Sperre für Standort, Ausführung löscht, Prüfsumme passt, danach Speichern möglich", async () => {
    process.env[SCHALTER] = "true";
    const { raum, token, vorher } = await raumMit();
    const v = await anfrage("/api/loeschlauf", { methode: "POST", token, rumpf: { vorschau: true } });
    expect(v.status, JSON.stringify(v).slice(0, 300)).toBe(200);
    expect((v.gesperrt || []).map((g) => g.kategorie)).not.toContain("standort");
    expect(v.bericht).toContain("Standort-Ergebnis");
    const a = await anfrage("/api/loeschlauf", { methode: "POST", token, rumpf: { bestaetigt: v.kennung } });
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(200);
    expect(a.ausgefuehrt).toBe(true);
    const m = await gespeichert(raum);
    expect(m.einstempeln[K][KENN]).toBe(HEUTE);
    expect(ohneKenn(m.einstempeln[K])).toEqual(AUF.ohneStandort(vorher.einstempeln[K]));
    expect(MA.istAbdruck(m, OKT)).toBe(m.monatsabschluss[OKT].abdruck);
    expect(m.monatsabschluss[OKT].verlauf.filter((x) => x.art === "loeschung")).toHaveLength(1);
    expect(m.aufbewahrung.zuletztGesperrt ?? null).toBe(null);
    /* Stempelprüfung und abschlussWiderspruch: der eben gelesene Stand lässt sich unverändert speichern. */
    const g = await anfrage("/api/bestand", { token });
    const w = await anfrage("/api/bestand", { methode: "PUT", token, rumpf: { bestand: g.bestand, etag: g.etag, durch: "Pruefung" } });
    expect(w.status, JSON.stringify(w).slice(0, 300)).toBe(200);
  });

  it("mit Schalter, Prüfsumme schon abweichend: Standort bleibt, Antwort meldet die Zahl, Abschluss unverändert", async () => {
    process.env[SCHALTER] = "true";
    const { raum, token, vorher } = await raumMit({ abweichend: true });
    const v = await anfrage("/api/loeschlauf", { methode: "POST", token, rumpf: { vorschau: true } });
    const a = await anfrage("/api/loeschlauf", { methode: "POST", token, rumpf: { bestaetigt: v.kennung } });
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(200);
    expect(a.ausgefuehrt).toBe(false);                     // sonst ist nichts fällig: ohne Wirkung, nichts geschrieben
    expect(a.standortZurueckgehalten).toBe(1);
    const m = await gespeichert(raum);
    expect(m.einstempeln[K]).toEqual(vorher.einstempeln[K]);
    expect(m.monatsabschluss[OKT]).toEqual(vorher.monatsabschluss[OKT]);
  });

  /* W184 (Hinweis des Koordinators): Ohne Schalter scheitert die Bestätigung an 403 STEMPEL_UNVERAENDERLICH, wie die
     Vorschau ankündigt — unverändert wie heute. Mit Schalter löst sich das auf (Fall oben und der nächste). */
  it("ohne Schalter: Vorschau gesperrt, Bestätigung 403 STEMPEL_UNVERAENDERLICH, nichts geändert", async () => {
    const { raum, token, vorher } = await raumMit();
    const v = await anfrage("/api/loeschlauf", { methode: "POST", token, rumpf: { vorschau: true } });
    expect(v.status).toBe(200);
    expect(String(v.warnung)).toContain("Gesperrt");
    const a = await anfrage("/api/loeschlauf", { methode: "POST", token, rumpf: { bestaetigt: v.kennung } });
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(403);
    expect(a.code).toBe("STEMPEL_UNVERAENDERLICH");
    expect(await gespeichert(raum)).toEqual(vorher);
  });

  it("W184 mit Schalter: dieselbe Bestätigung gelingt, Standortfelder weg, Stempelzeiten und Ist-Zeiten unverändert", async () => {
    process.env[SCHALTER] = "true";
    const { raum, token, vorher } = await raumMit();
    const v = await anfrage("/api/loeschlauf", { methode: "POST", token, rumpf: { vorschau: true } });
    const a = await anfrage("/api/loeschlauf", { methode: "POST", token, rumpf: { bestaetigt: v.kennung } });
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(200);
    expect(a.code).toBeUndefined();
    const m = await gespeichert(raum);
    const alt = vorher.einstempeln[K], neu = m.einstempeln[K];
    for (const f of ["start", "startAm", "ende", "endeAm", "quelle", "markierungen"]) expect(neu[f], f).toEqual(alt[f]);
    expect({ start: neu.abschnitt2.start, ende: neu.abschnitt2.ende }).toEqual({ start: alt.abschnitt2.start, ende: alt.abschnitt2.ende });
    for (const f of AUF.STANDORT_FELDER) { expect(neu).not.toHaveProperty(f); expect(neu.abschnitt2).not.toHaveProperty(f); }
    expect(m.erfassung).toEqual(vorher.erfassung);
    expect(m.istEingefroren).toEqual(vorher.istEingefroren);
  });

  it("T-a6: über das Speichern lassen sich Standortfelder nicht löschen und der Prüfvermerk nicht setzen (403)", async () => {
    process.env[SCHALTER] = "true";
    const { raum, token, vorher } = await raumMit();
    const g = await anfrage("/api/bestand", { token });
    for (const neu of [AUF.ohneStandort(g.bestand.mandanten[0].einstempeln[K]),
      { ...g.bestand.mandanten[0].einstempeln[K], [KENN]: HEUTE },
      { ...AUF.ohneStandort(g.bestand.mandanten[0].einstempeln[K]), [KENN]: HEUTE }]) {
      const b = structuredClone(g.bestand);
      b.mandanten[0].einstempeln[K] = neu;
      const w = await anfrage("/api/bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
      expect(w.status, JSON.stringify(w).slice(0, 300)).toBe(403);
    }
    expect(await gespeichert(raum)).toEqual(vorher);
  });
});

describe("W183 (a): Datenschutzlauf und Nachspielen nach Wiederherstellung", { timeout: 180000 }, () => {
  it("Datenschutzlauf `an` mit Schalter: Standort gelöscht, Prüfsumme des abgeschlossenen Monats passt, Ereignis vorhanden", async () => {
    process.env[SCHALTER] = "true";
    const { raum } = await raumMit();
    const { datenschutzLauf } = await import("../server/lib/datenschutzlauf.mjs");
    const v = await datenschutzLauf(laden(), { jetzt: new Date(JETZT), spur: false, modus: "an" });
    expect(v.fehler.filter((f) => f.raum === raum)).toEqual([]);
    const m = await gespeichert(raum);
    expect(m.einstempeln[K][KENN]).toBe(HEUTE);
    expect(MA.istAbdruck(m, OKT)).toBe(m.monatsabschluss[OKT].abdruck);
    expect(m.monatsabschluss[OKT].verlauf.filter((x) => x.art === "loeschung")).toHaveLength(1);
    expect(JSON.stringify(m.monatsabschluss)).not.toContain(ORTWERT);
  });

  it("Nachspielen (Löschbuch) mit Schalter: derselbe Stempel, dieselbe Prüfsumme, dasselbe Ereignis wie der Lauf", async () => {
    const LB = await import("../server/lib/loeschbuch.mjs");
    const P = "pfeffer-nur-zum-pruefen-w183-0123456789";
    const m = zu(betrieb());
    const original = SL.raeumen(m, HEUTE, { standortKontrolliert: true }).mandant;
    const nachspielen = (ohne, sk) => {
      const b = LB.loeschbuchNeu();
      LB.eintragAnhaengen(b, { art: "loeschlauf", raum: "r-w183", mandantId: "m1", tag: HEUTE, ...(ohne ? { ohne, serverweg: true } : {}) }, HEUTE, P);
      return LB.bestandBereinigen(b, { version: 9, mandanten: [m] }, "r-w183",
        { raeumen: SL.raeumen, anonymisiere: AUF.anonymisiere, pfeffer: P, standortKontrolliert: sk }).bestand.mandanten[0];
    };
    const r = nachspielen(null, true);
    expect(r.einstempeln).toEqual(original.einstempeln);
    expect(r.monatsabschluss).toEqual(original.monatsabschluss);
    /* Zurückgehaltener Standort (`ohne`) bleibt auch beim Nachspielen; ohne Schalter wie bisher (raeumen ohne Option). */
    expect(nachspielen(["standort"], true).einstempeln[K]).toEqual(m.einstempeln[K]);
    expect(JSON.stringify(nachspielen(null, false))).toBe(JSON.stringify(SL.raeumen(m, HEUTE).mandant));
  });
});
