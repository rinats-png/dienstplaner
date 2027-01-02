/* ==========================================================================
   W85 F2 [S] (Betreiberentscheidung: „Ausdrückliche Zustimmung erforderlich. Keine rückwirkenden Änderungen bestehender
   Abrechnungen.“; Lücken aus docs/acc45/W84-F2-F5-PRUEFUNG.md): Tarifwechsel nur über einen eigenen Weg, dunkel hinter
   CENTRIC_TARIFWECHSEL_ZUSTIMMUNG (nur genau true).

     L  rein (server/lib/preise.mjs): Tarif im Monat aus dem Verlauf (Altbestand ohne Verlauf „seit jeher“), Wechsel nur mit
        Zustimmung (Bezug), nur bekannter Tarif, frühestens ab dem Folgemonat, kein zweiter vorgemerkter Wechsel, nur unter
        der aktuellen Preisversion; neuer Betrieb ohne Verlauf
     S  Schreib- und Lesewege: Schalter aus = heutiges Verhalten; mit Schalter kein Tarifwechsel über PUT (422), unbekannter
        Tarif 422; Verlauf gehört dem Server (PUT, Teilweg-Kernfeld, neuer Betrieb); Rechnungen und Vorgabengrenze lesen den
        Tarif des Monats; erstellte Rechnungen bleiben; der Rechner der Oberfläche ebenso
     H  echter Handler POST /api/tarifwechsel: dunkel 404; nur Betreiber mit zweitem Faktor und frischem Code; Angaben zuerst
        (422 kostet keinen Code); Erfolg mit Verlauf; Replay; vorgemerkter Wechsel 409; Protokoll ohne Bezugstext
   Wegwerfablage, synthetische Daten. Aufruf: npm run pruefung:g9
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-12-10T09:00:00Z";          // Servertag 2026-12-10, Folgemonat 2027-01
const PFEFFER = "pfeffer-w85-nur-zum-pruefen-0123456789";
const SCHALTER = "CENTRIC_TARIFWECHSEL_ZUSTIMMUNG";
const kopie = (x) => JSON.parse(JSON.stringify(x));

let wurzel, zustand, laden, daten, B, sitzungAnlegen, K, ZF, BZ, P, R, RA, schutz, VERSION, branchenbestand, SITZUNGEN, preis, preisAnteilig, TZ;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w85-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w85-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  P = await import("../server/lib/preise.mjs");
  R = await import("../server/lib/rechte.mjs");
  RA = await import("../server/lib/rechnungsausgang.mjs");
  ({ VERSION } = await import("../src/migration.js"));
  ({ branchenbestand, SITZUNGEN } = await import("./hilfen/branchenbetrieb.mjs"));
  ({ preis, preisAnteilig } = await import("../src/lib/fachlogik.js"));
  TZ = await import("../server/lib/tarifzugriff.mjs");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});
afterEach(() => { delete process.env[SCHALTER]; process.env.CENTRIC_PFEFFER = PFEFFER; vi.setSystemTime(new Date(JETZT)); });
const an = () => { process.env[SCHALTER] = "true"; };

const HEUTE = "2026-12-10";
const EINTRAG = (extra = {}) => ({ ab: "2027-01", von_tarif: "enterprise", zu_tarif: "basis", datum: "2026-12-10", von: "Betreiber (synthetisch)",
  zustimmung: "Kundenschreiben AZ-SYN-1", preisversion: P.AKTUELLE_PREISVERSION, zweiterFaktor: true, ...extra });
const vertrag = (extra = {}) => ({ id: "m1", name: "Synth Betrieb", status: "aktiv", tarif: "pro", pakete: [], paketZustimmungen: [],
  preisversion: P.AKTUELLE_PREISVERSION, preisversionZustimmungen: [], ...extra });
const ANGABE = (extra = {}) => ({ zu: "basis", zustimmung: "Kundenschreiben vom 09.12.2026, AZ-SYN-7", ...extra });

/* ======================================================================== */
describe("L — rein: Tarif im Monat und Wechsel mit Zustimmung", () => {
  it("Altbestand ohne Verlauf gilt „seit jeher“; mit Verlauf vor dem Wirkungsbeginn der alte, ab dann der neue Tarif", () => {
    expect(P.tarifImMonat(vertrag(), "2020-01")).toBe("pro");
    expect(P.tarifImMonat(vertrag(), "2030-12")).toBe("pro");
    const m = vertrag({ tarif: "basis", tarifVerlauf: [EINTRAG()] });
    expect(P.tarifImMonat(m, "2026-06")).toBe("enterprise");
    expect(P.tarifImMonat(m, "2026-12")).toBe("enterprise");
    expect(P.tarifImMonat(m, "2027-01")).toBe("basis");
    expect(P.tarifImMonat(m, "2028-05")).toBe("basis");
    /* zwei Wechsel nacheinander */
    const zwei = vertrag({ tarif: "pro", tarifVerlauf: [EINTRAG(), EINTRAG({ ab: "2027-04", von_tarif: "basis", zu_tarif: "pro" })] });
    expect([P.tarifImMonat(zwei, "2026-12"), P.tarifImMonat(zwei, "2027-02"), P.tarifImMonat(zwei, "2027-04")]).toEqual(["enterprise", "basis", "pro"]);
    expect(() => P.tarifImMonat(m, "2027-13")).toThrow(/Monat/);
  });
  it("Wechsel: Folgemonat, Verlauf mit Zustimmung, Datum vom Server, Preisversion; der laufende Tarif bleibt bis zum Wirkungsbeginn unverändert", () => {
    const w = P.tarifWechseln(vertrag(), ANGABE(), { heute: HEUTE, von: "Betreiber (synthetisch)" });
    expect(w.ok).toBe(true);
    expect(w.felder.tarif).toBe("pro");
    expect(w.felder.tarifVerlauf).toEqual([{ ab: "2027-01", von_tarif: "pro", zu_tarif: "basis", datum: HEUTE, von: "Betreiber (synthetisch)",
      zustimmung: "Kundenschreiben vom 09.12.2026, AZ-SYN-7", preisversion: P.AKTUELLE_PREISVERSION, zweiterFaktor: true }]);
    const nachher = { ...vertrag(), ...w.felder };
    expect(P.tarifImMonat(nachher, "2026-12")).toBe("pro");        // nie rückwirkend, auch nicht im laufenden Monat
    expect(P.tarifImMonat(nachher, "2027-01")).toBe("basis");
    /* ein späterer Monatserster geht, der laufende oder ein vergangener nie */
    expect(P.tarifWechseln(vertrag(), ANGABE({ ab: "2027-03" }), { heute: HEUTE, von: "B" }).felder.tarifVerlauf[0].ab).toBe("2027-03");
    for (const ab of ["2026-12", "2026-01", "2027-1", "2029-01", 202701]) {
      const f = P.tarifWechseln(vertrag(), ANGABE({ ab }), { heute: HEUTE, von: "B" });
      expect(f, String(ab)).toMatchObject({ ok: false, status: 422 });
    }
  });
  it("ohne Zustimmung, mit leerer, zu langer oder unsauberer Angabe, ohne Ziel: 422", () => {
    for (const r of [ANGABE({ zustimmung: undefined }), ANGABE({ zustimmung: "  " }), ANGABE({ zustimmung: "x".repeat(121) }),
      ANGABE({ zustimmung: "AZ\u0000-1" }), ANGABE({ zustimmung: "<b>AZ</b>" }), ANGABE({ zu: undefined }), ANGABE({ extra: 1 }), null, []]) {
      const f = P.tarifWechseln(vertrag(), r, { heute: HEUTE, von: "B" });
      expect(f, JSON.stringify(r)).toMatchObject({ ok: false, status: 422, code: P.TARIFWECHSEL_CODE.ANGABEN });
    }
    expect(P.tarifWechseln(vertrag(), ANGABE(), { heute: HEUTE, von: "" })).toMatchObject({ ok: false, status: 422 });
  });
  it("unbekannter Tarif 422; derselbe Tarif 422; ein vorgemerkter Wechsel sperrt einen zweiten (409); alte Preisversion 422", () => {
    expect(P.tarifWechseln(vertrag(), ANGABE({ zu: "phantasie" }), { heute: HEUTE, von: "B" }))
      .toMatchObject({ ok: false, status: 422, code: P.TARIFWECHSEL_CODE.UNBEKANNT });
    expect(P.tarifWechseln(vertrag(), ANGABE({ zu: "pro" }), { heute: HEUTE, von: "B" }))
      .toMatchObject({ ok: false, status: 422, code: P.TARIFWECHSEL_CODE.UNVERAENDERT });
    const vorgemerkt = vertrag({ tarif: "basis", tarifVerlauf: [EINTRAG({ von_tarif: "pro" })] });
    expect(P.tarifWechseln(vorgemerkt, ANGABE({ zu: "enterprise" }), { heute: HEUTE, von: "B" }))
      .toMatchObject({ ok: false, status: 409, code: P.TARIFWECHSEL_CODE.VORGEMERKT });
    /* im Januar ist der Wechsel wirksam: der nächste geht */
    expect(P.tarifWechseln(vorgemerkt, ANGABE({ zu: "enterprise" }), { heute: "2027-01-05", von: "B" }).felder.tarifVerlauf)
      .toHaveLength(2);
    const alt = vertrag({ preisversion: undefined, preisversionZustimmungen: undefined });
    expect(P.tarifWechseln(alt, ANGABE(), { heute: HEUTE, von: "B" })).toMatchObject({ ok: false, status: 422, code: P.PREISVERSION_CODE });
    /* ein unlesbarer Verlauf wird nicht fortgeschrieben (fail-closed) */
    expect(P.tarifWechseln(vertrag({ tarifVerlauf: "kaputt" }), ANGABE(), { heute: HEUTE, von: "B" })).toMatchObject({ ok: false, status: 409 });
  });
  it("neuer Betrieb: kein Verlauf aus dem Client (preisfelderNeu)", () => {
    expect(P.preisfelderNeu(vertrag({ tarifVerlauf: [EINTRAG()] }))).not.toHaveProperty("tarifVerlauf");
  });
  it("W18-01: Erst-Tarifzuweisung bei tarif null/undefined/\"\" erzeugt gültigen String-Verlauf (kein 409 TARIFVERLAUF_UNLESBAR)", () => {
    for (const leer of [null, undefined, ""]) {
      const m0 = vertrag({ tarif: leer });
      const w = P.tarifWechseln(m0, ANGABE({ zu: "pro" }), { heute: HEUTE, von: "Betreiber (synthetisch)" });
      expect(w.ok, String(leer)).toBe(true);
      expect(typeof w.eintrag.von_tarif, `von_tarif Typ bei ${String(leer)}`).toBe("string");
      expect(w.eintrag.von_tarif).toBe("");
      expect(w.eintrag.zu_tarif).toBe("pro");
      expect(w.felder.tarif).toBe("");
      const nachher = { ...m0, ...w.felder };
      expect(P.tarifImMonat(nachher, "2026-12")).toBe("");
      expect(P.tarifImMonat(nachher, "2027-01")).toBe("pro");
      const zugriffVorher = TZ.pruefeTarifZugriff({ betrieb: nachher, funktionsNr: "S6", stichtag: "2026-12-15", rolle: "leitung", durchsetzung: "strikt" });
      expect(zugriffVorher.blockiert).toBe(true);
      expect(zugriffVorher.status).toBe(403);
      const w2 = P.tarifWechseln(nachher, ANGABE({ zu: "enterprise" }), { heute: "2027-01-05", von: "Betreiber (synthetisch)" });
      expect(w2.ok, `Folgewechsel bei ${String(leer)}`).toBe(true);
      expect(w2.eintrag.von_tarif).toBe("pro");
      expect(w2.eintrag.zu_tarif).toBe("enterprise");
      expect(w2.felder.tarifVerlauf).toHaveLength(2);
    }
  });
});

/* ======================================================================== */
const BT = { rolle: "betreiber", person: null, betrieb: 0 };
const gesamt = (m) => ({ version: 9, mandanten: [{ einheiten: [], personen: [], dienstarten: [], ...m }] });

describe("S — Schreib- und Lesewege", () => {
  it("Schalter aus: Tarifwechsel per Betreiber-PUT wie heute (unter der aktuellen Version angenommen), Verlauf bleibt Serverfeld", () => {
    const g = gesamt(vertrag({ tarifVerlauf: [EINTRAG({ von_tarif: "enterprise", zu_tarif: "pro" })] }));
    const u = kopie(g); u.mandanten[0].tarif = "basis"; u.mandanten[0].tarifVerlauf = [];
    const r = R.zusammenfuehren(g, u, BT);
    expect(r.verweigert).toBeUndefined();
    expect(r.mandanten[0].tarif).toBe("basis");
    expect(r.mandanten[0].tarifVerlauf).toEqual(g.mandanten[0].tarifVerlauf);
  });
  it("Schalter an: Tarifwechsel per PUT 422 (eigener Weg), unveränderter Tarif wie bisher, unbekannter Tarif eines neuen Betriebs 422", () => {
    an();
    const g = gesamt(vertrag());
    const u = kopie(g); u.mandanten[0].tarif = "basis";
    expect(R.zusammenfuehren(g, u, BT)).toMatchObject({ code: P.TARIFWECHSEL_CODE.EIGENER_WEG, status: 422 });
    const n = kopie(g); n.mandanten[0].name = "Umbenannt (synthetisch)"; n.mandanten[0].tarifVerlauf = [EINTRAG()];
    const ok = R.zusammenfuehren(g, n, BT);
    expect(ok.verweigert).toBeUndefined();
    expect(ok.mandanten[0]).toMatchObject({ name: "Umbenannt (synthetisch)", tarif: "pro" });
    expect(ok.mandanten[0]).not.toHaveProperty("tarifVerlauf");
    const neu = kopie(g); neu.mandanten.push({ id: "m9", name: "Neu (synthetisch)", status: "test", tarif: "phantasie", einheiten: [], personen: [], dienstarten: [] });
    expect(R.zusammenfuehren(g, neu, BT)).toMatchObject({ code: P.TARIFWECHSEL_CODE.UNBEKANNT, status: 422 });
  });
  it("Leitung und Teilweg: der Verlauf ist kein Feld des Betriebs (mitgeschickt wirkungslos, kein Kernfeld)", async () => {
    an();
    const g = branchenbestand({ pakete: [] });
    g.mandanten[0].tarif = "basis";
    g.mandanten[0].tarifVerlauf = [EINTRAG()];
    const s = kopie(R.bestandFuerRolle(g, SITZUNGEN.LT));
    expect(s.mandanten[0].tarifVerlauf).toEqual([EINTRAG()]);                 // mit Schalter lesbar (billing.view), nie schreibbar
    s.mandanten[0].tarifVerlauf = [EINTRAG({ zu_tarif: "enterprise" })];
    const r = R.zusammenfuehren(g, s, SITZUNGEN.LT);
    expect(r.verweigert).toBeUndefined();
    expect(r.mandanten[0].tarifVerlauf).toEqual(g.mandanten[0].tarifVerlauf);
    const s2 = kopie(R.bestandFuerRolle(g, SITZUNGEN.LT));
    delete s2.mandanten[0].tarifVerlauf;
    expect(R.zusammenfuehren(g, s2, SITZUNGEN.LT).mandanten[0].tarifVerlauf).toEqual(g.mandanten[0].tarifVerlauf);
    const T = await import("../server/lib/teilweg.mjs");
    expect(T.KERNFELDER).not.toContain("tarifVerlauf");
  });
  it("Betreibersicht: der Verlauf nur mit Schalter (nur lesend); Leitung mit billing.view sieht ihn mit Schalter, die Planung nie", () => {
    const g = branchenbestand({ pakete: [] });
    g.mandanten[0].tarifVerlauf = [EINTRAG()];
    expect(R.bestandFuerRolle(g, BT).mandanten[0]).not.toHaveProperty("tarifVerlauf");
    expect(R.bestandFuerRolle(g, SITZUNGEN.LT).mandanten[0]).not.toHaveProperty("tarifVerlauf");
    an();
    expect(R.bestandFuerRolle(g, BT).mandanten[0].tarifVerlauf).toEqual([EINTRAG()]);
    expect(R.bestandFuerRolle(g, SITZUNGEN.LT).mandanten[0].tarifVerlauf).toEqual([EINTRAG()]);
    expect(R.bestandFuerRolle(g, SITZUNGEN.PL).mandanten[0]).not.toHaveProperty("tarifVerlauf");
    expect(R.bestandFuerRolle(g, SITZUNGEN.MA).mandanten[0]).not.toHaveProperty("tarifVerlauf");
  });
  it("Vorgabengrenze: es gilt der Tarif des laufenden Monats aus dem Verlauf (vor dem Wirkungsbeginn der alte)", () => {
    const vorgabe = (i) => ({ id: `v${i}`, name: `V${i}`, regelart: "grenzregel", parameter: { groesse: "Überstunden im Monat", hoechstens: 10 },
      geltung: { art: "betrieb" }, bezug: "monat", staerke: "muss", prioritaet: 1, grundlage: { art: "hausregel" }, status: "aktiv" });
    const sechs = Array.from({ length: 6 }, (_, i) => vorgabe(i));
    const mit = (verlauf) => {
      const g = branchenbestand({ pakete: [] });
      g.mandanten[0].tarif = "basis";
      if (verlauf) g.mandanten[0].tarifVerlauf = verlauf;
      const s = kopie(R.bestandFuerRolle(g, SITZUNGEN.LT));
      s.mandanten[0].vorgaben = kopie(sechs);
      return R.zusammenfuehren(g, s, SITZUNGEN.LT);
    };
    expect(mit(null).verweigert).toMatch(/höchstens 5/);                                    // Altbestand: basis seit jeher
    expect(mit([EINTRAG()]).verweigert).toBeUndefined();                                     // Dezember noch Enterprise
    vi.setSystemTime(new Date("2027-01-04T09:00:00Z"));
    expect(mit([EINTRAG()]).verweigert).toMatch(/höchstens 5/);                              // ab Januar Basis
  });
  it("Rechnungsausgang: Pakete der Stufe nach dem Tarif des Rechnungsmonats; gespeicherte Rechnungen bleiben unverändert", () => {
    const ABN = { datum: "2026-12-01", nachweis: "docs/acc45/abnahme-test.md" };
    const o = { liste: BRANCHENMODULE.map((m) => (m.pakete.some((p) => ["klinik", "pflege"].includes(p)) ? { ...m, status: "vorlaeufig", abnahme: ABN, ausnahmeUi: true } : m)),
      freigaben: Object.fromEntries(["klinik", "pflege"].map((id) => [id, { stufe: "buchbar", datum: "2026-12-01", von: "Betreiber", nachweis: "docs/acc45/freigabe-test.md" }])),
      heute: "2027-03-10", jetzt: "2027-03-10T10:00:00.000Z" };
    const grund = [{ paket: "pflege", datum: "2026-11-10", preis: 49, intervall: "monatlich", von: "Kunde (synthetisch)" }];
    const m = (verlauf) => ({ id: "m1", name: "Synth Klinik", status: "aktiv", tarif: "basis", preisversion: P.AKTUELLE_PREISVERSION, preisversionZustimmungen: [],
      pakete: ["klinik", "pflege"], paketZustimmungen: grund, ...(verlauf ? { tarifVerlauf: verlauf } : {}) });
    const rg = (nummer, monat) => ({ nummer, datum: "2027-03-10", faellig: "2027-03-24", zeitraum: monat, monat, mandantId: "m1", mandant: "Synth Klinik",
      anschrift: "Synthweg 1\n00000 Prüfstadt", betreiber: { firma: "Betreiber Synth", anschrift: "Musterweg 1\n00000 Ort", ustId: "DE000000000", iban: "DE00 0000",
        steuersatz: 19, zahlungsziel: 14 }, positionen: [{ text: "Branchenpaket Pflege", menge: "", einzel: "49,00 €", betrag: "49,00 €", paketId: "pflege" }],
      netto: 49, rabattBetrag: 0, rabattText: "", steuersatz: 19, steuer: 9.31, brutto: 58.31, standorte: 1, personen: 12, tarif: "Basis" });
    const code = (e) => ("fehler" in e ? e.fehler.code : "ok");
    const verlauf = [EINTRAG({ ab: "2027-02" })];                     // bis Januar Enterprise (Klinik in der Stufe, enthält Pflege)
    expect(code(RA.rechnungenPruefen([rg("R-1", "2027-01")], [], { ...o, mandanten: [m(verlauf)] }))).toBe(RA.RECHNUNG_CODE.PAKET);
    expect(code(RA.rechnungenPruefen([rg("R-2", "2027-02")], [], { ...o, mandanten: [m(verlauf)] }))).toBe("ok");
    expect(code(RA.rechnungenPruefen([rg("R-3", "2027-01")], [], { ...o, mandanten: [m(null)] }))).toBe("ok");   // ohne Verlauf: Basis seit jeher
    /* eine schon gespeicherte Rechnung bleibt, wie sie ist — auch nach einem Tarifwechsel */
    const gespeichert = RA.rechnungenPruefen([rg("R-4", "2027-02")], [], { ...o, mandanten: [m(null)] }).rechnungen;
    const danach = RA.rechnungenPruefen(kopie(gespeichert), gespeichert, { ...o, mandanten: [m(verlauf)] });
    expect(code(danach)).toBe("ok");
    expect(danach.rechnungen).toEqual(gespeichert);
  });
  it("Rechner der Oberfläche (fachlogik.preis): Stufe des berechneten Monats aus dem Verlauf, ohne Verlauf wie bisher", () => {
    const b = (x) => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1" }], dienstarten: [], personen: [], abweichungen: {}, status: "aktiv",
      preisgestaltung: {}, pakete: [], preisversion: P.AKTUELLE_PREISVERSION, preisversionZustimmungen: [], tarif: "basis", ...x });
    const db = (m) => ({ tarife: [], mandanten: [m] });
    const m = b({ tarifVerlauf: [EINTRAG()] });
    expect(preis(db(m), m, "2026-12").stufe.id).toBe("enterprise");
    expect(preis(db(m), m, "2027-01").stufe.id).toBe("basis");
    expect(preis(db(b()), b(), "2026-12").stufe.id).toBe("basis");
  });
  it("W18-01: fachlogik.preis() und preisAnteilig() fallen bei fehlendem/ungültigem Tarif nicht still auf Basis (89 €) zurück", () => {
    const basis = (tarif) => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1" }], dienstarten: [], personen: [], abweichungen: {}, status: "aktiv",
      preisgestaltung: {}, pakete: [], preisversion: P.AKTUELLE_PREISVERSION, preisversionZustimmungen: [], ...(tarif !== undefined ? { tarif } : {}) });
    const db = (m) => ({ tarife: [], mandanten: [m] });
    for (const leer of [null, undefined, "", "kein_tarif"]) {
      const m = basis(leer);
      const p = preis(db(m), m, "2026-12");
      expect(p.tarifFehlt, String(leer)).toBe(true);
      expect(p.t.name, String(leer)).toBe("Ohne Tarif");
      expect(p.stufe.id, String(leer)).toBeNull();
      expect(p.grund, String(leer)).toBe(0);
      expect(p.gesamt, String(leer)).toBe(0);
      expect(p.wirksam, String(leer)).toBe(0);
      expect(p.zahlt, String(leer)).toBe(false);
      expect(p.rechnung, String(leer)).toBeNull();
      expect(p.gestaltung.text, String(leer)).toBe("Kein gültiger Tarif hinterlegt");
      const pa = preisAnteilig(db(m), m, "2026-12");
      expect(pa.gesamt, String(leer)).toBe(0);
      expect(pa.wirksam, String(leer)).toBe(0);
    }
  });
});

/* ======================================================================== */
let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.85.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
async function betreiber(raum, { faktor = true } = {}) {
  nr += 1;
  const schluessel = `pruef-w85-betreiber-${raum}-${nr}`;
  await K.kontoSchreiben(laden(), schluessel, { bestand: raum, rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    name: "Betreiber", angelegt: "2026-01-01T00:00:00.000Z" });
  let code = () => "000000";
  if (faktor) {
    const id = BZ.betreiberZweifaktorId(schluessel);
    const ein = await ZF.zweifaktorBeginnen(laden(), id, { name: "Betreiber" });
    const geheim = ZF.base32Dekodieren(ein.geheimnis);
    let ms = Date.now();
    await ZF.zweifaktorBestaetigen(laden(), id, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
    code = () => { ms += 30_000; vi.setSystemTime(new Date(ms)); return ZF.hotp(geheim, ZF.schrittZu(ms)); };
  }
  const t = (await sitzungAnlegen({ bestand: raum, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    einheit: null, konto: schluessel, zweifaktor: faktor }, 24 * 3600 * 1000)).token;
  return { t, code };
}
async function leitung(raum) {
  return (await sitzungAnlegen({ bestand: raum, name: "Leitung", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", einheit: null },
    24 * 3600 * 1000)).token;
}
const schreiben = async (raum, extra = {}) => {
  const g = branchenbestand({ pakete: [] });
  g.version = VERSION;
  Object.assign(g.mandanten[0], { tarif: "pro", preisversion: P.AKTUELLE_PREISVERSION, preisversionZustimmungen: [], ...extra });
  await B.bestandSchreiben(laden(), raum, g, { durch: "Pruefung" });
};
const gespeichert = async (raum) => (await B.bestandLesen(laden(), raum)).bestand;
const wechseln = (t, rumpf) => anfrage("/api/tarifwechsel", { token: t, rumpf: { mandantId: "m1", ...ANGABE(), ...rumpf } });

describe("H — echter Handler POST /api/tarifwechsel", { timeout: 240000 }, () => {
  it("dunkel: ohne Schalter 404, nichts geschrieben", async () => {
    const raum = "w85-aus";
    await schreiben(raum);
    const b = await betreiber(raum);
    expect((await wechseln(b.t, { zweifaktor: b.code() })).status).toBe(404);
    expect((await gespeichert(raum)).mandanten[0]).toMatchObject({ tarif: "pro" });
    expect((await gespeichert(raum)).mandanten[0]).not.toHaveProperty("tarifVerlauf");
  });
  it("nur der Betreiber mit zweitem Faktor: Leitung 403, Betreiber ohne Faktor 403, ohne oder mit falschem Code 401 (betreiberFaktorFrisch)", async () => {
    an();
    const raum = "w85-rechte";
    await schreiben(raum);
    expect((await wechseln(await leitung(raum), {})).status).toBe(403);
    const ohne = await betreiber(raum, { faktor: false });
    expect((await wechseln(ohne.t, { zweifaktor: "123456" })).status).toBe(403);
    const b = await betreiber(raum);
    expect((await wechseln(b.t, {})).status).toBe(401);
    expect((await wechseln(b.t, { zweifaktor: "000000" })).status).toBe(401);
    expect((await gespeichert(raum)).mandanten[0]).not.toHaveProperty("tarifVerlauf");
  });
  it("Angaben zuerst: ohne Zustimmung oder mit unbekanntem Tarif 422, der Code bleibt gültig; fremder Betrieb 404, nichts geschrieben", async () => {
    an();
    const raum = "w85-angaben";
    await schreiben(raum);
    const b = await betreiber(raum);
    const c = b.code();
    const ohne = await wechseln(b.t, { zustimmung: undefined, zweifaktor: c });
    expect(ohne.status, ohne.roh).toBe(422);
    expect(ohne.code).toBe(P.TARIFWECHSEL_CODE.ANGABEN);
    const unbekannt = await wechseln(b.t, { zu: "phantasie", zweifaktor: c });
    expect(unbekannt.status).toBe(422);
    expect(unbekannt.code).toBe(P.TARIFWECHSEL_CODE.UNBEKANNT);
    const r = await wechseln(b.t, { mandantId: "m-fremd", zweifaktor: c });   // derselbe Code: von den 422 nicht verbraucht
    expect(r.status, r.roh).toBe(404);
    expect((await gespeichert(raum)).mandanten[0]).not.toHaveProperty("tarifVerlauf");
  });
  it("Erfolg: laufender Tarif bleibt bis zum Wirkungsbeginn, Verlauf mit Zustimmung ab Folgemonat, Rechnungen unverändert, Protokoll ohne Bezugstext; Replay 401; zweiter Wechsel 409", async () => {
    an();
    const raum = "w85-erfolg";
    await schreiben(raum);
    const vorher = await gespeichert(raum);
    const b = await betreiber(raum);
    const c = b.code();
    const r = await wechseln(b.t, { zweifaktor: c });
    expect(r.status, r.roh).toBe(200);
    expect(r).toMatchObject({ ok: true, tarif: "pro", ab: "2027-01" });
    const g = await gespeichert(raum);
    const m = g.mandanten[0];
    expect(m.tarif).toBe("pro");
    expect(m.tarifVerlauf).toEqual([expect.objectContaining({ ab: "2027-01", von_tarif: "pro", zu_tarif: "basis", von: "Betreiber",
      zustimmung: "Kundenschreiben vom 09.12.2026, AZ-SYN-7", preisversion: P.AKTUELLE_PREISVERSION, zweiterFaktor: true })]);
    expect(m.tarifVerlauf[0].datum).toMatch(/^2026-12-\d\d$/);
    expect(g.rechnungen).toEqual(vorher.rechnungen);
    expect(P.tarifImMonat(m, "2026-12")).toBe("pro");
    const spur = JSON.stringify(await schutz.spurLesen(1));
    expect(spur).toContain("Tarifwechsel");
    expect(spur).not.toContain("AZ-SYN-7");
    /* Replay desselben Codes */
    expect((await wechseln(b.t, { zu: "enterprise", zweifaktor: c })).status).toBe(401);
    /* ein zweiter Wechsel, solange der erste vorgemerkt ist */
    const zwei = await wechseln(b.t, { zu: "enterprise", zweifaktor: b.code() });
    expect(zwei.status, zwei.roh).toBe(409);
    expect((await gespeichert(raum)).mandanten[0].tarifVerlauf).toHaveLength(1);
    /* Betreiber-PUT kann den Tarif nicht mehr ändern (422), der Verlauf bleibt */
    const lese = await anfrage("/api/bestand", { methode: "GET", token: b.t });
    expect(lese.status).toBe(200);
    expect(lese.bestand.mandanten[0].tarifVerlauf).toHaveLength(1);
    const u = kopie(lese.bestand); u.mandanten[0].tarif = "enterprise";
    const put = await anfrage("/api/bestand", { methode: "PUT", token: b.t, rumpf: { bestand: u, etag: lese.etag } });
    expect(put.status, put.roh).toBe(422);
    expect(put.code).toBe(P.TARIFWECHSEL_CODE.EIGENER_WEG);
    expect((await gespeichert(raum)).mandanten[0]).toMatchObject({ tarif: "pro" });
  });
  it("W18-01: POST /api/tarifwechsel mit tarif: null erzeugt keinen korrupten Verlauf; Folgewechsel im Folgemonat gelingt (kein 409)", async () => {
    an();
    const raum = "w85-ersttarif-null";
    await schreiben(raum, { tarif: null });
    const b = await betreiber(raum);
    const r1 = await wechseln(b.t, { zu: "pro", zweifaktor: b.code() });
    expect(r1.status, r1.roh).toBe(200);
    expect(r1).toMatchObject({ ok: true, tarif: "", ab: "2027-01" });
    const m1 = (await gespeichert(raum)).mandanten[0];
    expect(m1.tarifVerlauf).toHaveLength(1);
    expect(typeof m1.tarifVerlauf[0].von_tarif).toBe("string");
    expect(m1.tarifVerlauf[0].von_tarif).toBe("");
    expect(P.tarifImMonat(m1, "2026-12")).toBe("");
    expect(P.tarifImMonat(m1, "2027-01")).toBe("pro");
    const spurErst = JSON.stringify(await schutz.spurLesen(1));
    expect(spurErst).toContain("Tarifwechsel ohne Tarif → pro ab 2027-01 · Betrieb m1");
    expect(spurErst).not.toContain("Tarifwechsel  →");
    vi.setSystemTime(new Date("2027-01-05T09:00:00Z"));
    const b2 = await betreiber(raum);
    const r2 = await wechseln(b2.t, { zu: "enterprise", zweifaktor: b2.code() });
    expect(r2.status, r2.roh).toBe(200);
    const m2 = (await gespeichert(raum)).mandanten[0];
    expect(m2.tarifVerlauf).toHaveLength(2);
    expect(m2.tarifVerlauf[1]).toMatchObject({ ab: "2027-02", von_tarif: "pro", zu_tarif: "enterprise" });
  });
});
