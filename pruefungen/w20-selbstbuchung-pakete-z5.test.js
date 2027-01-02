/* ==========================================================================
   W20-A2 — Selbstbuchung für reguläre Zustand-5-Branchenpakete:
   monatsRechnung identisch zu preis(), sonderfall ohne pauschale Sperre für
   Zustand 5 (fail-closed bei unbekannten Paketen & sonstigen Sonderfällen),
   Bereich „paket“ (zubuchen/abbestellen) inkl. Server-Endpunkt /api/selbstbuchung.
   Schutzgrenzen bleiben unangetastet geschlossen.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { PAKET_FREIGABEN, SELBSTSTART_BUCHT_PAKET } from "../server/lib/paketstand.mjs";
import { FREIGEGEBENE_UNTERLAGEN, freigegebeneUnterlagen } from "../server/lib/vertragsannahme.mjs";
import { FREIGEGEBENER_STAND } from "../server/lib/einwilligung.mjs";
import { preisversion, AKTUELLE_PREISVERSION, PREISVERSION_1203, PREISVERSION_1219, ALTE_PREISVERSION } from "../server/lib/preise.mjs";
import { mandantPaketkosten } from "../src/paketlogik.js";
import {
  SELBSTBUCHUNG_FREIGEGEBEN, selbstbuchungFreigegeben, selbstbuchungFuerPruefungen,
  monatsRechnung, sonderfall, buchungRechnen, buchungsAngebot,
} from "../server/lib/selbstbuchung.mjs";
import { VERSION } from "../src/migration.js";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SelbstbuchungKarte, selbstbuchungAnfrage, buchungText } from "../src/ansichten/lohnfreigabe-freigaben.jsx";

const ABNAHME = { datum: "2026-12-01", nachweis: "docs/acc45/abnahme-test.md" };
const LISTE = BRANCHENMODULE.map((m) => ({ ...m, status: "vorlaeufig", abnahme: ABNAHME, ausnahmeUi: true }));
const frei = (stufe, ...ids) => Object.fromEntries(ids.map((id) => [id, { stufe, datum: "2026-12-15", von: "Betreiber", nachweis: "docs/acc45/freigabe-test.md" }]));
const Z4 = frei("kunden", "klinik", "pflege", "sicherheit", "industrie");
const Z5 = frei("buchbar", "klinik", "pflege", "sicherheit", "industrie");
const HEUTE = "2026-12-12";
const PREIS = (id, v = PREISVERSION_1219) => preisversion(v).pakete[id];
const zust = (id, datum = "2026-11-15", v = PREISVERSION_1219) => ({
  paket: id, datum, preis: PREIS(id, v), intervall: "monatlich", von: "Leitung Test",
});
const vertrag = (extra = {}) => ({
  id: "m1", status: "aktiv", tarif: "basis", preisversion: PREISVERSION_1219, preisversionZustimmungen: [],
  personen: [], standorte: [{ id: "s1" }], einheiten: [{ id: "e1", standortId: "s1" }], pakete: [], ...extra,
});
const k = (extra = {}) => ({ heute: HEUTE, von: "Lena Leitung", tarifwechsel: true, freigaben: Z5, registry: LISTE, ...extra });

describe("Schutzgrenzen bleiben unangetastet geschlossen", () => {
  it("alle harten Sperrkonstanten sind weiter zu", () => {
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(selbstbuchungFreigegeben()).toBe(false);
    expect(SELBSTSTART_BUCHT_PAKET).toBe(false);
    expect(FREIGEGEBENE_UNTERLAGEN).toBeNull();
    expect(freigegebeneUnterlagen()).toBeNull();
    expect(FREIGEGEBENER_STAND).toBeNull();
    expect(Object.keys(PAKET_FREIGABEN).sort()).toEqual(["ambulante_pflege", "industrie", "klinik", "komplexe_wechselschicht", "logistik", "pflege", "sicherheit", "werk_objektschutz"]);
    expect(Object.isFrozen(PAKET_FREIGABEN)).toBe(true);
  });
});

describe("monatsRechnung — Preisparität mit mandantPaketkosten / preis()", () => {
  it("Zustand 5 mit Zustimmung berechnet exakt; ohne Zustimmung oder Zustand 4 bleibt 0", () => {
    const mit = vertrag({ pakete: ["sicherheit"], paketZustimmungen: [zust("sicherheit")] });
    const r = monatsRechnung(mit, "2027-01", HEUTE, { freigaben: Z5, registry: LISTE });
    expect(r.gesamt).toBe(79 + PREIS("sicherheit"));
    expect(mandantPaketkosten(mit, 0, LISTE, Z5, "2027-01-01").summe).toBe(PREIS("sicherheit"));

    const ohneZust = vertrag({ pakete: ["sicherheit"] });
    expect(monatsRechnung(ohneZust, "2027-01", HEUTE, { freigaben: Z5, registry: LISTE }).gesamt).toBe(79);
    expect(monatsRechnung(mit, "2027-01", HEUTE, { freigaben: Z4, registry: LISTE }).gesamt).toBe(79);
  });

  it("klinik enthält pflege ohne Doppelberechnung", () => {
    const m = vertrag({ pakete: ["klinik", "pflege"], paketZustimmungen: [zust("klinik"), zust("pflege")] });
    const r = monatsRechnung(m, "2027-01", HEUTE, { freigaben: Z5, registry: LISTE });
    expect(r.gesamt).toBe(79 + PREIS("klinik"));
    expect(r.posten.find((p) => p.art === "paket" && p.id === "pflege")).toMatchObject({ status: "in Klinik enthalten", betrag: 0 });
  });

  it("enterprise enthält 2 Pakete inklusive (teuerste zuerst oder inklusivPaket; 3. Paket berechnet)", () => {
    const m2 = vertrag({ tarif: "enterprise", pakete: ["sicherheit", "industrie"], paketZustimmungen: [zust("sicherheit"), zust("industrie")] });
    const r2 = monatsRechnung(m2, "2027-01", HEUTE, { freigaben: Z5, registry: LISTE });
    expect(r2.gesamt).toBe(379);   // sicherheit (79) + industrie (59) beide inklusive
    expect(r2.posten.find((p) => p.art === "paket" && p.id === "sicherheit")).toMatchObject({ status: "inklusive", betrag: 0 });
    expect(r2.posten.find((p) => p.art === "paket" && p.id === "industrie")).toMatchObject({ status: "inklusive", betrag: 0 });

    const m3 = vertrag({ tarif: "enterprise", pakete: ["klinik", "sicherheit", "industrie"], paketZustimmungen: [zust("klinik"), zust("sicherheit"), zust("industrie")] });
    const r3 = monatsRechnung(m3, "2027-01", HEUTE, { freigaben: Z5, registry: LISTE });
    expect(r3.gesamt).toBe(379 + PREIS("industrie"));   // klinik (129) + sicherheit (79) inkl., industrie (59) berechnet
    expect(r3.posten.find((p) => p.art === "paket" && p.id === "klinik")).toMatchObject({ status: "inklusive", betrag: 0 });
    expect(r3.posten.find((p) => p.art === "paket" && p.id === "sicherheit")).toMatchObject({ status: "inklusive", betrag: 0 });

    const mWahl = vertrag({ tarif: "enterprise", inklusivPaket: "industrie", pakete: ["klinik", "sicherheit", "industrie"], paketZustimmungen: [zust("klinik"), zust("sicherheit"), zust("industrie")] });
    expect(monatsRechnung(mWahl, "2027-01", HEUTE, { freigaben: Z5, registry: LISTE }).gesamt).toBe(379 + PREIS("sicherheit"));
  });

  it("Pilotzeitraum (pilotHistorie) berechnet nie Pakete", () => {
    const m = vertrag({
      pakete: ["klinik"], paketZustimmungen: [zust("klinik")],
      preisgestaltung: { pilotHistorie: [{ seit: "2026-12-01", bis: "2027-01-15", von: "Betreiber", grund: "Pilot" }] },
    });
    expect(monatsRechnung(m, "2027-01", HEUTE, { freigaben: Z5, registry: LISTE }).gesamt).toBe(79);
    expect(monatsRechnung(m, "2027-02", HEUTE, { freigaben: Z5, registry: LISTE }).gesamt).toBe(79 + PREIS("klinik"));
  });

  it("historische Preisversionen behalten ihre Paketpreise", () => {
    const mAlt = vertrag({ preisversion: ALTE_PREISVERSION, pakete: ["pflege"], paketZustimmungen: [zust("pflege", "2026-11-15", ALTE_PREISVERSION)] });
    expect(monatsRechnung(mAlt, "2027-01", HEUTE, { freigaben: Z5, registry: LISTE }).gesamt).toBe(89 + PREIS("pflege", ALTE_PREISVERSION));
    const m1203 = vertrag({ preisversion: PREISVERSION_1203, pakete: ["pflege"], paketZustimmungen: [zust("pflege", "2026-11-15", PREISVERSION_1203)] });
    expect(monatsRechnung(m1203, "2027-01", HEUTE, { freigaben: Z5, registry: LISTE }).gesamt).toBe(69 + PREIS("pflege", PREISVERSION_1203));
  });
});

describe("sonderfall — Zustand 5 entsperrt, übrige Grenzen fail-closed", () => {
  it("reguläre Zustand-5-Pakete sind kein Sonderfall mehr; unbekannte Kennung immer gesperrt", () => {
    expect(sonderfall(vertrag({ pakete: ["klinik", "sicherheit"] }), HEUTE, Z5, LISTE)).toBeNull();
    expect(sonderfall(vertrag({ pakete: ["unbekannt"] }), HEUTE, Z5, LISTE)).toMatch(/unbekannten Branchenpaketen/);
    expect(sonderfall(vertrag({ pakete: ["unbekannt"] }), HEUTE, {}, LISTE)).toMatch(/unbekannten Branchenpaketen/);
  });

  it("bestehende Sonderfälle bleiben alle gesperrt", () => {
    expect(sonderfall(vertrag({ preisgestaltung: { sonderpreis: true } }), HEUTE, Z5, LISTE)).toMatch(/individuell/);
    expect(sonderfall(vertrag({ rabattGrund: 0.1 }), HEUTE, Z5, LISTE)).toMatch(/Rabatt/);
    expect(sonderfall(vertrag({ preisgestaltung: { freiBis: "2026-12-31" } }), HEUTE, Z5, LISTE)).toMatch(/Kulanz/);
    expect(sonderfall(vertrag({ preisgestaltung: { pilot: { seit: "2026-12-01", von: "B", grund: "Test" } } }), HEUTE, Z5, LISTE)).toMatch(/Pilot/);
    expect(buchungRechnen(vertrag({ preisversion: ALTE_PREISVERSION }), { bereich: "paket", zu: "klinik" }, k()).code).toBe("BETREIBERFREIGABE");
    const planer16 = Array.from({ length: 16 }, (_, i) => ({ id: `p${i}`, rolle: "planer", status: "aktiv" }));
    expect(buchungRechnen(vertrag({ personen: planer16 }), { bereich: "paket", zu: "klinik" }, k()).code).toBe("BETREIBERFREIGABE");
  });
});

describe("buchungRechnen & buchungsAngebot — Bereich „paket“", () => {
  it("zubuchen ab Folgemonat mit gültigem paketZustimmungen-Eintrag; Zustand 4 abgewiesen", () => {
    const p27 = (id) => preisversion(AKTUELLE_PREISVERSION).pakete[id];
    const v27 = (extra = {}) => vertrag({ preisversion: AKTUELLE_PREISVERSION, ...extra });
    const r = buchungRechnen(v27(), { bereich: "paket", zu: "klinik" }, k());
    expect(r.ok).toBe(true);
    expect(r).toMatchObject({ ab: "2027-01", von: null, zu: "klinik", preisAlt: 89, preisNeu: 89 + p27("klinik") });
    expect(r.felder.pakete).toEqual(["klinik"]);
    expect(r.felder.paketZustimmungen).toEqual([{
      paket: "klinik", datum: HEUTE, preis: p27("klinik"), intervall: "monatlich", von: "Lena Leitung",
    }]);

    expect(buchungRechnen(v27(), { bereich: "paket", zu: "klinik" }, k({ freigaben: Z4 })).code).toBe("NICHT_FREIGEGEBEN");
    expect(buchungRechnen(v27(), { bereich: "paket", zu: "kern" }, k()).code).toBe("PAKET_UNBEKANNT");
    expect(buchungRechnen(v27(), { bereich: "paket", zu: "klinik", aktion: "buchen" }, k({ freigaben: Z5 })).ok).toBe(true);
    expect(buchungRechnen(v27({ pakete: ["klinik"] }), { bereich: "paket", zu: "klinik", aktion: "buchen" }, k()).code).toBe("UNVERAENDERT");
  });

  it("abbestellen merkt Kündigung zum Monatsende vor und lässt Paket im laufenden Monat aktiv", () => {
    const p27 = (id) => preisversion(AKTUELLE_PREISVERSION).pakete[id];
    const m = vertrag({
      preisversion: AKTUELLE_PREISVERSION,
      pakete: ["klinik", "sicherheit"],
      paketZustimmungen: [zust("klinik", "2026-11-15", AKTUELLE_PREISVERSION), zust("sicherheit", "2026-11-15", AKTUELLE_PREISVERSION)],
      paketGrundlage: [{ ...zust("klinik", "2026-11-15", AKTUELLE_PREISVERSION), notiz: "Anhang A" }, { ...zust("sicherheit", "2026-11-15", AKTUELLE_PREISVERSION), notiz: "Anhang B" }],
    });
    const r = buchungRechnen(m, { bereich: "paket", zu: "klinik", aktion: "abbestellen" }, k());
    expect(r.ok).toBe(true);
    expect(r).toMatchObject({ ab: "2027-01", von: "klinik", zu: null, preisAlt: 89 + p27("klinik") + p27("sicherheit"), preisNeu: 89 + p27("sicherheit") });
    expect(r.felder.pakete).toBeUndefined();
    expect(r.felder.paketZustimmungen).toBeUndefined();
    expect(r.felder.paketGrundlage).toBeUndefined();
    expect(r.felder.preisgestaltung.paketKuendigungen).toEqual({
      klinik: { bis: "2026-12", zum: "2027-01", von: "Lena Leitung", datum: HEUTE },
    });
    expect(monatsRechnung({ ...m, ...r.felder }, "2026-12", HEUTE, { freigaben: Z5, registry: LISTE }).gesamt).toBe(89 + p27("klinik") + p27("sicherheit"));
    expect(monatsRechnung({ ...m, ...r.felder }, "2027-01", HEUTE, { freigaben: Z5, registry: LISTE }).gesamt).toBe(89 + p27("sicherheit"));

    // Doppelte Kündigungsvormerkung desselben Pakets wird abgewiesen
    const mVorgemerkt = { ...m, preisgestaltung: r.felder.preisgestaltung };
    expect(buchungRechnen(mVorgemerkt, { bereich: "paket", zu: "klinik", aktion: "abbestellen" }, k()).code).toBe("VORGEMERKT");

    // Abbestellen in der Jahresvorauszahlung geht an den Betreiber
    const mJahr = { ...m, preisgestaltung: { jahresvorauszahlung: { ab: "2026-12-01" } } };
    expect(buchungRechnen(mJahr, { bereich: "paket", zu: "klinik", aktion: "abbestellen" }, k()).code).toBe("BETREIBERFREIGABE");
  });

  it("buchungsAngebot listet alle paketBuchbar-Pakete (und gebuchte zum Abbestellen); heute leer", () => {
    const angebotZ5 = buchungsAngebot(vertrag({ preisversion: AKTUELLE_PREISVERSION, pakete: ["pflege"] }), k());
    const paketOpt = angebotZ5.optionen.filter((o) => o.bereich === "paket");
    expect(paketOpt.filter((o) => o.aktion === "buchen").map((o) => o.zu).sort()).toEqual(["industrie", "klinik", "sicherheit"]);
    expect(paketOpt.filter((o) => o.aktion === "abbestellen").map((o) => o.zu)).toEqual(["pflege"]);
    expect(angebotZ5.stand.pakete).toEqual(["pflege"]);

    const angebotHeute = buchungsAngebot(vertrag(), k({ freigaben: PAKET_FREIGABEN }));
    expect(angebotHeute.optionen.filter((o) => o.bereich === "paket" && o.aktion === "buchen").map((o) => o.zu).sort()).toEqual(["ambulante_pflege", "industrie", "klinik", "komplexe_wechselschicht", "logistik", "pflege", "sicherheit", "werk_objektschutz"]);
    const angebotLeer = buchungsAngebot(vertrag(), k({ freigaben: {} }));
    expect(angebotLeer.optionen.filter((o) => o.bereich === "paket")).toEqual([]);
  });
});

describe("Server-Endpunkt /api/selbstbuchung akzeptiert Bereich „paket“", () => {
  const WIRT = "127.0.0.1:3000";
  const JETZT = "2026-12-12T09:00:00Z";
  let wurzel, zustand, laden, daten, B, sitzungAnlegen, A, VS, VA, VA_M, VAA;
  let nr = 0;

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-sbp-"));
    zustand = await mkdtemp(path.join(tmpdir(), "centric-sbp-zustand-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ZUSTAND = zustand;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-selbstbuchung-paket-test-012345";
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
    VS = await import("../server/lib/vertragsstatus.mjs");
    VA = await import("../server/lib/vertragsstatus-ablage.mjs");
    VA_M = await import("../server/lib/vertragsannahme.mjs");
    VAA = await import("../server/lib/vertragsannahme-anker.mjs");
  }, 120000);
  afterAll(async () => {
    vi.useRealTimers();
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
    if (zustand) await rm(zustand, { recursive: true, force: true });
  });
  afterEach(async () => {
    delete process.env.CENTRIC_VERTRAGSDATEN;
    VA_M.unterlagenFuerPruefungen(null);
    selbstbuchungFuerPruefungen(false);
    for (const b of (await laden().list({ prefix: "vertragsannahme:" })).blobs) await laden().delete(b.key);
    await rm(path.join(zustand, VAA.ANNAHME_ANKER_DATEI), { force: true });
  });

  const senden = async (token, rumpf) => {
    nr += 1;
    const res = await daten(new Request(`http://${WIRT}/api/selbstbuchung`, {
      method: "POST",
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${token}`, "x-forwarded-for": `10.219.0.${nr}` },
      body: JSON.stringify(rumpf),
    }), {});
    return { status: res.status, ...(await res.json()) };
  };

  it("lässt bereich paket passieren (klinik auf Zustand 5 buchbar; weist unbekannte aktion ab (400))", async () => {
    process.env.CENTRIC_VERTRAGSDATEN = "true";
    const FREI_SBP = { fassung: "SBP-1", dokumente: [{ id: "agb", sha256: "a".repeat(64) }, { id: "avv", sha256: "b".repeat(64) }] };
    VA_M.unterlagenFuerPruefungen(FREI_SBP);
    selbstbuchungFuerPruefungen(true);
    const m = A.leererMandant("Klinik (erfunden)", "klinik");
    Object.assign(m, { id: "m1", status: "aktiv", tarif: "basis", preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [], pakete: [],
      personen: [{ id: "l1", name: "Lena Leitung", rolle: "leitung", personalnummer: "L-1" }] });
    await B.bestandSchreiben(laden(), "sbp-1", { version: VERSION, mandanten: [m] }, { durch: "Pruefung" });
    let v = VS.vertragAnlegen({ raum: "sbp-1", mandantId: "m1", heute: "2026-11-01", durch: "betreiber-x" }).vertrag;
    v = VS.statusWechseln(v, { nach: "aktiv", am: "2026-11-01", heute: "2026-11-01", durch: "betreiber-x", vertragsbeginn: "2026-11-01" }).vertrag;
    await VA.vertragSchreiben(laden(), v, { mitAnker: true });
    const aK = VA_M.annehmen([], { person: "l1", am: new Date().toISOString(), fassung: FREI_SBP.fassung, dokumente: FREI_SBP.dokumente, vertretungsberechtigt: true });
    if (!aK.ok) throw new Error(`Annahme-Seed fehlgeschlagen: ${aK.code}`);
    await VAA.annahmeSchreibenVerankert(laden(), "sbp-1", "m1", aK.kette, { mitAnker: true });
    const token = (await sitzungAnlegen({ bestand: "sbp-1", name: "Lena Leitung", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", einheit: null, konto: "k-sbp-1", zweifaktor: true }, 3600000)).token;

    expect((await senden(token, { bereich: "paket", zu: "klinik", aktion: "buchen", gesamtpreis: 238, zugestimmt: true })).status).toBe(200);
    expect((await senden(token, { bereich: "paket", zu: "klinik", aktion: "falsch" })).status).toBe(400);
  });
});

describe("SelbstbuchungKarte — aktion-Durchreichung und Zustand-5-Paketoptionen (W23-UI)", () => {
  it("reicht aktion buchen/abbestellen explizit durch und rendert Zustand-5-Paketoptionen sauber", () => {
    expect(selbstbuchungAnfrage({ bereich: "paket", zu: "klinik", aktion: "buchen" }, { gesamtpreis: 198, zugestimmt: true }))
      .toEqual({ bereich: "paket", zu: "klinik", aktion: "buchen", gesamtpreis: 198, zugestimmt: true });
    expect(selbstbuchungAnfrage({ bereich: "paket", zu: "pflege", aktion: "abbestellen" }, { gesamtpreis: 69, zugestimmt: true }))
      .toEqual({ bereich: "paket", zu: "pflege", aktion: "abbestellen", gesamtpreis: 69, zugestimmt: true });
    expect(selbstbuchungAnfrage({ bereich: "tarif", zu: "pro", aktion: "buchen" }, { gesamtpreis: 159, zugestimmt: true }))
      .toEqual({ bereich: "tarif", zu: "pro", gesamtpreis: 159, zugestimmt: true });
    expect(selbstbuchungAnfrage({ bereich: "paket", zu: "klinik", aktion: "falsch" }))
      .toEqual({ bereich: "paket", zu: "klinik" });

    expect(buchungText({ art: "paket", am: "2026-12-12T09:00:00Z", zu: "klinik", ab: "2027-01", preisNeu: 198 }))
      .toBe("2026-12-12, Branchenpaket, klinik, ab 2027-01, 198,00 € netto je Monat");
    expect(buchungText({ art: "paket", am: "2026-12-12T09:00:00Z", von: "pflege", zu: null, ab: "2027-01", preisNeu: 69 }))
      .toBe("2026-12-12, Branchenpaket, Abbestellung pflege, ab 2027-01, 69,00 € netto je Monat");

    const angebotZ5 = buchungsAngebot(vertrag({ preisversion: AKTUELLE_PREISVERSION, pakete: ["pflege"] }), k());
    const html = renderToStaticMarkup(h(SelbstbuchungKarte, { vorgabe: { ...angebotZ5, historie: [] } }));
    expect(html).toContain("Branchenpakete: pflege.");
    expect(html).toContain("Branchenpaket Klinik buchen");
    expect(html).toContain("Branchenpaket Pflege abbestellen");
    expect(html).toContain("Preis prüfen");
    expect(html).toContain("Abbestellung prüfen");
  });
});
