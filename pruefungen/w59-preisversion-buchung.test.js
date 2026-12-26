/* ==========================================================================
   W59 — Betreiberentscheidung 04.12.2026 11:00 Nr. 2 (docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-04-1100.md):
   Die Preisversion 24.11.2026 bleibt unverändert historisch. Neue Buchungen technisch nur unter der jeweils aktuell
   freigegebenen Preisversion; ein Versuch mit einer älteren Version wird mit klarer Meldung abgewiesen. Keine rückwirkende
   Preisänderung, keine Änderung historischer Abrechnungsnachweise. Klinik enthält Pflege ohne Doppelberechnung (P-4).

   Wege: Betreiber-PUT (Paketbuchung und Betreiber-Buchungsweg: paketZustimmungen, paketGrundlage), eigener Inhalt bei
   POST /api/bestand-anlegen, Selbststart (/starten). Echte Handler, Wegwerfablage, synthetische Daten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import path from "node:path";
import { mitEinw } from "./hilfen/einwilligung.mjs";

const WIRT = "127.0.0.1:3000";
const RAUM = "w59-preis";
const ALT_SHA256 = "5cfe8706e98aec680abfcdb5614077aba6acbb50daac1b9356389771a9ded60e";
const ALT_BYTES = 1122;
let wurzel, laden, daten, starten, B, P, PS, R;
let TB, tbCode;
let nr = 0;
const umgebung = {};

const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.59.${Math.floor(nr / 250) % 250 + 100}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const gespeichert = async (raum = RAUM) => (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "ALLE",
  status: "aktiv", geburtstag: "1980-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const PILOT = { seit: "2026-11-03", von: "Betreiber", grund: "Pilotkunde (synthetisch)" };
/* Ein Vertrag aus der Zeit vor dem 03.12.2026: ohne Versionsangabe (rechnet mit 2026-11-24), Pflege zu 89 € gebucht. */
const ALTBUCHUNG = { paket: "pflege", datum: "2026-11-10", preis: 89, intervall: "monatlich", von: "Kunde" };
const betrieb = (extra = {}) => ({ id: "m1", name: "Testbetrieb (synthetisch)", status: "aktiv", tarif: "pro",
  pakete: ["pflege", "industrie"], preisgestaltung: { pilot: PILOT }, paketZustimmungen: [ALTBUCHUNG],
  einstellungen: { ruhezeit: 11 }, einheiten: [{ id: "e1", name: "WB 1" }], dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } }],
  personen: [person("l1", "leitung")], abweichungen: {}, einstempeln: {}, erfassung: {}, anfragen: [], nachrichten: [], abwesenheiten: [], ...extra });
const Z = (paket, preis) => ({ paket, datum: "2020-01-01", preis, intervall: "monatlich", von: "Kunde" });
const putMit = async (aendern) => {
  const g = await anfrage("/api/bestand", { methode: "GET", token: TB });
  expect(g.status, g.roh).toBe(200);
  const b = JSON.parse(JSON.stringify(g.bestand));
  aendern(b.mandanten[0]);
  return anfrage("/api/bestand", { methode: "PUT", token: TB, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
};

beforeAll(async () => {
  for (const k of ["CENTRIC_DATEN", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", "CENTRIC_SELBSTSTART"]) umgebung[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w59-preis-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w59-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_SELBSTSTART = "true";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  starten = (await import("../server/funktionen/starten.mjs")).default;
  vi.useFakeTimers({ toFake: ["Date"] });
  let ms = Date.now();
  const { kontoSchreiben } = await import("../server/lib/konten.mjs");
  const { ablageSchluessel } = await import("../server/lib/codes.mjs");
  const ZF = await import("../server/lib/zweifaktor.mjs");
  const BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  B = await import("../server/lib/bestand.mjs");
  P = await import("../server/lib/preise.mjs");
  PS = await import("../server/lib/paketstand.mjs");
  R = await import("../server/lib/rechte.mjs");
  await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [betrieb()] }, { durch: "Pruefung" });
  const code = "W59P-0001-0001";
  const schl = ablageSchluessel(code);
  await kontoSchreiben(laden(), schl, { name: "BE", bestand: RAUM, rolle: "betreiber", person: null, betrieb: 0,
    mandantId: null, angelegt: "2026-01-01T00:00:00.000Z" });
  const fid = BZ.betreiberZweifaktorId(schl);
  const ein = await ZF.zweifaktorBeginnen(laden(), fid, { name: "BE" });
  const geheim = ZF.base32Dekodieren(ein.geheimnis);
  await ZF.zweifaktorBestaetigen(laden(), fid, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
  tbCode = () => { ms += 30_000; vi.setSystemTime(new Date(ms)); return ZF.hotp(geheim, ZF.schrittZu(ms)); };
  const a = await anfrage("/api/anmelden", { rumpf: { zugangscode: code, zweifaktor: tbCode() } });
  expect(a.token, a.roh).toBeTruthy();
  TB = a.token;
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  for (const [k, v] of Object.entries(umgebung)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("W59 Nr. 2: die Preisversion 24.11.2026 bleibt unverändert historisch", () => {
  it("Hash und Bytes der alten Preisversion sind vor und nach der Änderung identisch (gepinnt), tief eingefroren", () => {
    const j = JSON.stringify(P.PREISVERSIONEN[P.ALTE_PREISVERSION]);
    expect(Buffer.byteLength(j)).toBe(ALT_BYTES);
    expect(createHash("sha256").update(j).digest("hex")).toBe(ALT_SHA256);
    expect(P.ALTE_PREISVERSION).toBe("2026-11-24");
    const v = P.PREISVERSIONEN[P.ALTE_PREISVERSION];
    expect(Object.isFrozen(v) && Object.isFrozen(v.pakete) && Object.isFrozen(v.tarife[0])).toBe(true);
    expect(v.pakete).toEqual({ sicherheit: 79, pflege: 89, klinik: 129, industrie: 59 });
    expect(v.paketEnthaelt).toEqual({});
  });

  it("P-4 gesichert: unter der aktuellen Version enthält Klinik Pflege ohne Doppelberechnung; die alte Version rückwirkend unverändert", () => {
    const aktuell = P.preisRechnen(P.PREISVERSION_1219, { tarif: "basis", planer: 1, standortPersonen: [10], pakete: ["pflege", "klinik"] });
    const pakete = aktuell.posten.filter((p) => p.art === "paket").map((p) => [p.id, p.status, p.betrag]);
    expect(pakete).toEqual([["klinik", "berechnet", 129], ["pflege", "in Klinik enthalten", 0]]);
    expect(aktuell.gesamt).toBe(79 + 129);
    expect(P.PREISVERSIONEN[P.PREISVERSION_1219].paketEnthaelt).toEqual({ klinik: ["pflege"] });
    /* keine Rückwirkung: die historische Version rechnet, wie sie am 24.11.2026 stand */
    const alt = P.preisRechnen(P.ALTE_PREISVERSION, { tarif: "basis", planer: 1, standortPersonen: [10], pakete: ["pflege", "klinik"] });
    expect(alt.gesamt).toBe(89 + 129 + 89);
  });

  it("historische Buchungen bleiben lesbar und zählen weiter zu ihrem Preis (Abrechnungsgrund unter der alten Version)", async () => {
    const m = await gespeichert();
    expect(m.paketZustimmungen).toEqual([ALTBUCHUNG]);
    expect(P.preisversionFuer(m, "2027-01")).toBe(P.ALTE_PREISVERSION);
    expect(PS.abrechnungsGrund(m, "pflege", "2027-01-01", P.preisversion(P.ALTE_PREISVERSION).pakete.pflege)).toBe("zustimmung");
  });
});

describe("W59 Nr. 2: rein — buchungPreisversionPruefen", () => {
  const HEUTE = "2026-12-04";
  it("unveränderte gespeicherte Buchungen sind keine neue Buchung (auch unter der alten Version)", () => {
    const alt = betrieb();
    expect(P.buchungPreisversionPruefen(alt, alt, HEUTE)).toBeNull();
    expect(P.buchungPreisversionPruefen({ ...alt, paketZustimmungen: [{ ...ALTBUCHUNG, datum: HEUTE }] }, alt, HEUTE)).toBeNull();
  });
  it("Vertrag unter der alten Version: jede neue Buchung abgewiesen, mit klarer Meldung", () => {
    const alt = betrieb();
    /* (Pflege zu 89 € wäre inhaltsgleich mit der gespeicherten Buchung — keine neue Buchung, siehe oben.) */
    for (const neu of [Z("industrie", 59), Z("pflege", 39), Z("sicherheit", 79)]) {
      const r = P.buchungPreisversionPruefen({ ...alt, paketZustimmungen: [ALTBUCHUNG, neu] }, alt, HEUTE);
      expect(r, JSON.stringify(neu)).toEqual({ code: "PREISVERSION_NICHT_AKTUELL", grund: expect.stringContaining(`Preisversion ${P.AKTUELLE_PREISVERSION}`) });
      expect(r.grund).toContain("2026-11-24");
    }
    const g = P.buchungPreisversionPruefen({ ...alt, paketGrundlage: [{ ...Z("industrie", 59), notiz: "Rahmenvertrag" }] }, alt, HEUTE);
    expect(g && g.code).toBe("PREISVERSION_NICHT_AKTUELL");
  });
  it("Vertrag unter der aktuellen Version (2026-12-21): nur zum Preis der aktuellen Version", () => {
    const alt = betrieb({ preisversion: P.AKTUELLE_PREISVERSION, preisversionZustimmungen: [], paketZustimmungen: [] });
    expect(P.buchungPreisversionPruefen({ ...alt, paketZustimmungen: [Z("pflege", 49)] }, alt, HEUTE)).toBeNull();
    const r = P.buchungPreisversionPruefen({ ...alt, paketZustimmungen: [Z("pflege", 89)] }, alt, HEUTE);
    expect(r && r.code).toBe("PREISVERSION_NICHT_AKTUELL");
    expect(r.grund).toMatch(new RegExp(`Paket pflege: Der Preis 89 € gehört nicht zur aktuell freigegebenen Preisversion ${P.AKTUELLE_PREISVERSION} \\(49 €\\)`));
    /* neuer Betrieb (kein gespeicherter Stand) ebenso */
    expect(P.buchungPreisversionPruefen({ ...alt, paketZustimmungen: [Z("pflege", 89)] }, null, HEUTE)).not.toBeNull();
  });
  it("Wechsel heute, wirksam ab dem Folgemonat: neue Buchung (gilt ab Folgemonat) unter der aktuellen Version zulässig", () => {
    const alt = betrieb({ preisversion: P.AKTUELLE_PREISVERSION,
      preisversionZustimmungen: [{ von: "Leitung", datum: HEUTE, von_version: "2026-11-24", zu_version: P.AKTUELLE_PREISVERSION }] });
    expect(P.buchungPreisversionPruefen({ ...alt, paketZustimmungen: [ALTBUCHUNG, Z("industrie", 99)] }, alt, HEUTE)).toBeNull();
  });
  it("Betreiber-Zusammenführung: Absage mit Code und Status 422; Betriebsrollen schreiben Buchungen ohnehin nie", () => {
    const alt = { version: 9, mandanten: [betrieb()] };
    const u = JSON.parse(JSON.stringify(alt));
    u.mandanten[0].paketZustimmungen.push(Z("industrie", 59));
    const r = R.zusammenfuehren(alt, u, { rolle: "betreiber", person: null, betrieb: 0 });
    expect(r).toMatchObject({ code: "PREISVERSION_NICHT_AKTUELL", status: 422 });
    expect(r.verweigert).toContain("Neue Buchungen nur unter der aktuell freigegebenen Preisversion");
  });
});

describe("W59 Nr. 2: Wege — Betreiber-PUT, Raumanlage mit eigenem Inhalt, Selbststart", { timeout: 120000 }, () => {
  it("Betreiber-PUT: neue Buchung unter der alten Version 422, nichts geschrieben; unverändertes Speichern bleibt möglich", async () => {
    const vorher = await B.bestandLesen(laden(), RAUM);
    for (const neu of [Z("industrie", 59), Z("industrie", 99)]) {
      const r = await putMit((m) => { m.paketZustimmungen = [...m.paketZustimmungen, neu]; });
      expect(r.status, r.roh).toBe(422);
      expect(r.code).toBe("PREISVERSION_NICHT_AKTUELL");
      expect(r.fehler).toBe("Neue Buchungen nur unter der aktuell freigegebenen Preisversion.");
      expect(r.text).toContain("2026-11-24");
    }
    const g = await putMit((m) => { m.paketGrundlage = [{ ...Z("pflege", 89), notiz: "Rahmenvertrag § 3" }]; });
    expect(g.status, g.roh).toBe(422);
    const nach = await B.bestandLesen(laden(), RAUM);
    expect(nach.stand).toBe(vorher.stand);
    expect(nach.bestand.mandanten[0].paketZustimmungen).toEqual([ALTBUCHUNG]);
    /* unverändert zurückgeschickt (auch mit anderem Datum): keine neue Buchung, 200, gespeicherter Eintrag bleibt */
    const ok = await putMit((m) => { m.paketZustimmungen = [{ ...ALTBUCHUNG, datum: "2020-01-01" }]; m.name = "Testbetrieb (synthetisch) 2"; });
    expect(ok.status, ok.roh).toBe(200);
    expect((await gespeichert()).paketZustimmungen).toEqual([ALTBUCHUNG]);
  });

  it("nach dem Wechsel auf die aktuelle Version: Buchung zum aktuellen Preis 200, zum alten Preis 422", async () => {
    const w = await anfrage("/api/preisversion", { token: TB, rumpf: { mandantId: "m1", von: "Leitung Haus (synthetisch)", zweifaktor: tbCode() } });
    expect(w.status, w.roh).toBe(200);
    const alt = await putMit((m) => { m.paketZustimmungen = [ALTBUCHUNG, Z("industrie", 59)]; });
    expect(alt.status, alt.roh).toBe(422);
    expect(alt.text).toMatch(/Paket industrie: Der Preis 59 €/);
    const ok = await putMit((m) => { m.paketZustimmungen = [ALTBUCHUNG, Z("industrie", 99)]; });
    expect(ok.status, ok.roh).toBe(200);
    const m = await gespeichert();
    expect(m.paketZustimmungen).toEqual([ALTBUCHUNG, { ...Z("industrie", 99), datum: PS.paketTag() }]);   // historische Buchung unverändert
  });

  it("POST /api/bestand-anlegen mit eigenem Inhalt: mitgebrachte Buchung zum alten Preis 422, zum aktuellen 200", async () => {
    const inhalt = (preis) => ({ version: 9, mandanten: [betrieb({ preisversion: "2026-11-24", paketZustimmungen: [Z("pflege", preis)] })] });
    const nein = await anfrage("/api/bestand-anlegen", { token: TB, rumpf: { bestand: "w59-neu-a", inhalt: inhalt(89) } });
    expect(nein.status, nein.roh).toBe(422);
    expect(nein.code).toBe("PREISVERSION_NICHT_AKTUELL");
    expect(await B.bestandLesen(laden(), "w59-neu-a")).toBeFalsy();
    const ja = await anfrage("/api/bestand-anlegen", { token: TB, rumpf: { bestand: "w59-neu-b", inhalt: inhalt(49) } });
    expect(ja.status, ja.roh).toBe(200);
    expect((await gespeichert("w59-neu-b")).preisversion).toBe(P.AKTUELLE_PREISVERSION);
  });

  it("Selbststart: ausdrücklich ältere Version 422 mit klarer Meldung; ohne Angabe oder mit der aktuellen wie bisher", async () => {
    const st = async (rumpf) => {
      nr += 1;
      const a = await starten(new Request(`http://${WIRT}/starten`, { method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": `10.59.250.${nr % 250}` }, body: JSON.stringify(mitEinw(rumpf)) }));
      return { status: a.status, ...(await a.json()) };
    };
    const nein = await st({ name: "Synthetischer Betrieb", branche: "pflege", preisversion: "2026-11-24" });
    expect(nein.status).toBe(422);
    expect(nein.code).toBe("PREISVERSION_NICHT_AKTUELL");
    expect(nein.fehler).toBe(`Neue Buchungen nur unter der aktuell freigegebenen Preisversion ${P.AKTUELLE_PREISVERSION}.`);
    const ja = await st({ name: "Synthetischer Betrieb", branche: "pflege", preisversion: P.AKTUELLE_PREISVERSION });
    expect(ja.status, JSON.stringify(ja)).toBe(200);
    const ohne = await st({ name: "Synthetischer Betrieb 2", branche: "pflege" });
    expect(ohne.status, JSON.stringify(ohne)).toBe(200);
  });
});
