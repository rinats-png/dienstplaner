/* ==========================================================================
   Nr. 67 / WP-I35: Selbstbuchung der Leitung (lib/selbstbuchung.mjs, GET/POST /api/selbstbuchung), dunkel.
   Echte Handler, Wegwerfablage.
   ========================================================================== */
// zeit-ok: Uhr fest (fake timers, nur Date).
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { VERSION } from "../src/migration.js";
import { AKTUELLE_PREISVERSION, PREISVERSION_2027 } from "../server/lib/preise.mjs";

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-12-12T09:00:00Z";
let wurzel, zustand, laden, daten, B, sitzungAnlegen, A, VS, VA, VA_M, VAA, SB, IB, FL;
const FREI_SB = Object.freeze({
  fassung: "SB-1",
  dokumente: [{ id: "agb", sha256: "a".repeat(64) }, { id: "avv", sha256: "b".repeat(64) }],
});

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-sb-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-sb-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-selbstbuchung-nur-zum-pruefen-012345";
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
  SB = await import("../server/lib/selbstbuchung.mjs");
  IB = await import("../server/lib/intelligence-buchung.mjs");
  FL = await import("../src/ansichten/lohnfreigabe-freigaben.jsx");
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});
afterEach(async () => {
  delete process.env.CENTRIC_VERTRAGSDATEN;
  delete process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG;
  delete process.env.CENTRIC_SELBSTBUCHUNG_FREIGABE;
  VA_M.unterlagenFuerPruefungen(null);
  SB.selbstbuchungFuerPruefungen(false);
  vi.setSystemTime(new Date(JETZT));
  for (const praefix of ["vertrag", "vertragsannahme:", "selbstbuchung:"])
    for (const b of (await laden().list({ prefix: praefix })).blobs) await laden().delete(b.key);
  await rm(path.join(zustand, VA.VERTRAG_ANKER_DATEI), { force: true });
  await rm(path.join(zustand, VAA.ANNAHME_ANKER_DATEI), { force: true });
});

let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.216.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
/* Die wirksame Rolle folgt der Person im Bestand. */
const ANDERE = { planer: "p1", betriebsrat: "b1", mitarbeiter: "a1" };
const sitzung = async (raum, rolle = "leitung", zweifaktor = true) => {
  nr += 1;
  return (await sitzungAnlegen({ bestand: raum, name: "Lena Leitung", rolle, person: ANDERE[rolle] || "l1", betrieb: 0, mandantId: "m1", einheit: null,
    konto: `pruef-sb-${nr}`, zweifaktor }, 3600000)).token;
};
const haus = async (raum, aendern = {}, { vertrag = true } = {}) => {
  const m = A.leererMandant("Haus (erfunden)", "pflege");
  Object.assign(m, { id: "m1", status: "aktiv", tarif: "basis", preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [], pakete: [],
    personen: [{ id: "l1", name: "Lena Leitung", rolle: "leitung", personalnummer: "L-1" }] }, aendern);
  if (!aendern.personen) m.personen.push(...Object.entries(ANDERE).map(([rolle, id]) => ({ id, name: id, rolle, personalnummer: id })));
  await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" });
  if (vertrag) {
    let v = VS.vertragAnlegen({ raum, mandantId: "m1", heute: "2026-11-01", durch: "betreiber-x" }).vertrag;
    v = VS.statusWechseln(v, { nach: "aktiv", am: "2026-11-01", heute: "2026-11-01", durch: "betreiber-x", vertragsbeginn: "2026-11-01" }).vertrag;
    await VA.vertragSchreiben(laden(), v, { mitAnker: true });
    if (VA_M.freigegebeneUnterlagen()) {
      const aK = VA_M.annehmen([], { person: "l1", am: new Date().toISOString(), fassung: FREI_SB.fassung, dokumente: FREI_SB.dokumente, vertretungsberechtigt: true });
      if (!aK.ok) throw new Error(`Annahme-Seed fehlgeschlagen: ${aK.code}`);
      await VAA.annahmeSchreibenVerankert(laden(), raum, "m1", aK.kette, { mitAnker: true });
    }
  }
};
const gespeichert = async (raum) => (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0];
const offen = () => { process.env.CENTRIC_VERTRAGSDATEN = "true"; process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG = "true"; VA_M.unterlagenFuerPruefungen(FREI_SB); SB.selbstbuchungFuerPruefungen(true); };
const holen = (t) => anfrage("/api/selbstbuchung", { methode: "GET", token: t });
const senden = (t, rumpf) => anfrage("/api/selbstbuchung", { token: t, rumpf });
const option = (r, bereich, zu) => r.optionen.find((o) => o.bereich === bereich && o.zu === zu);
const KI_DS_OK = Object.freeze({ version: "2026-12-28-gemini-v1", zugestimmt: true });
const buchen = async (t, bereich, zu, extra = {}) => {
  const o = option(await holen(t), bereich, zu);
  const ki = bereich === "intelligence" && zu !== null ? { kiDatenschutzZustimmung: KI_DS_OK } : {};
  return senden(t, { bereich, zu, gesamtpreis: o.preisNeu, zugestimmt: true, ...ki, ...extra });
};

describe("Selbstbuchung", () => {
  it("Stand im Code: gesperrt; der Schalter allein öffnet nichts", async () => {
    expect(SB.SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    await haus("sb-a");
    const t = await sitzung("sb-a");
    process.env.CENTRIC_VERTRAGSDATEN = "true";
    process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG = "true";
    expect((await holen(t)).status).toBe(404);
    expect((await senden(t, { bereich: "tarif", zu: "pro", gesamtpreis: 199, zugestimmt: true })).status).toBe(404);
    expect((await gespeichert("sb-a")).tarif).toBe("basis");
  });
  it("nur die Leitung mit zweitem Faktor, nur mit laufendem Vertrag", async () => {
    offen(); await haus("sb-b", {}, { vertrag: false });
    for (const rolle of ["planer", "betriebsrat", "mitarbeiter"]) expect((await holen(await sitzung("sb-b", rolle))).status, rolle).toBe(403);
    expect((await holen(await sitzung("sb-b", "leitung", false))).status).toBe(403);
    expect((await holen(undefined)).status).toBe(401);
    expect((await holen(await sitzung("sb-b"))).code).toBe("KEIN_LAUFENDER_VERTRAG");
  });
  it("Tarifwechsel: Upgrade wirkt sofort mit Historie; Zustimmung und Preisabgleich bleiben Pflicht", async () => {
    offen(); await haus("sb-c");
    const t = await sitzung("sb-c");
    const o = option(await holen(t), "tarif", "pro");
    expect(o).toMatchObject({ ab: "2026-12", aktivAb: "2026-12-12", istUpgrade: true, sofort: true, preisAlt: 89, preisNeu: 249 });
    expect((await senden(t, { bereich: "tarif", zu: "pro", gesamtpreis: 249 })).code).toBe("ZUSTIMMUNG_FEHLT");
    expect((await senden(t, { bereich: "tarif", zu: "pro", gesamtpreis: 89, zugestimmt: true })).code).toBe("PREIS_GEAENDERT");
    expect((await gespeichert("sb-c")).tarif).toBe("basis");
    const r = await buchen(t, "tarif", "pro");
    expect(r.status, r.roh).toBe(200);
    expect(r.historie).toMatchObject([{ art: "tarif", von: "basis", zu: "pro", ab: "2026-12", aktivAb: "2026-12-12", preisNeu: 249 }]);
    const m = await gespeichert("sb-c");
    expect(m.tarif).toBe("pro");
    expect(m.tarifVerlauf).toMatchObject([{ von_tarif: "basis", zu_tarif: "pro", ab: "2026-12", abDatum: "2026-12-12", sofort: true }]);
    /* Herabstufung wirkt erst ab Folgemonat; ein sofort vollzogenes Upgrade blockiert keine spätere Buchung */
    expect(option(r, "tarif", "basis")).toMatchObject({ ab: "2027-01", aktivAb: "2027-01-01" });
    expect(option(r, "tarif", "enterprise")).toMatchObject({ ab: "2026-12", aktivAb: "2026-12-12", istUpgrade: true, sofort: true });
  });
  it("ohne Tarifwechsel-Schalter keine Tarifauswahl und keine Tarifbuchung", async () => {
    offen(); delete process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG; await haus("sb-d");
    const t = await sitzung("sb-d");
    expect((await holen(t)).optionen.some((o) => o.bereich === "tarif")).toBe(false);
    expect((await senden(t, { bereich: "tarif", zu: "pro", gesamtpreis: 199, zugestimmt: true })).code).toBe("NICHT_FREIGEGEBEN");
  });
  it("Intelligence: buchen, Credits, wechseln, kündigen — nie rückwirkend (BE-02)", async () => {
    offen(); await haus("sb-e");
    const t = await sitzung("sb-e");
    let r = await buchen(t, "intelligence", "intelligence");
    expect(r.status, r.roh).toBe(200);
    expect(r.historie[0]).toMatchObject({ preisAlt: 89, preisNeu: 108, ab: "2027-01" });
    expect(IB.intelligenceImMonat(AKTUELLE_PREISVERSION, await gespeichert("sb-e"), "2026-12")).toBe(null);

    vi.setSystemTime(new Date("2027-01-10T09:00:00Z"));
    const t2 = await sitzung("sb-e");
    r = await buchen(t2, "credits", undefined);
    // BE-02 (2026-12-24): zusatz_500 hat freigegebenes apiBudgetErhoehung = 4 -> 200
    expect(r.status, r.roh).toBe(200);
    r = await buchen(t2, "intelligence", "plus");
    expect(r.status, r.roh).toBe(200);
    let m = await gespeichert("sb-e");
    expect(IB.intelligenceImMonat(AKTUELLE_PREISVERSION, m, "2027-01")).toMatchObject({ tarif: "intelligence", creditsGesamt: 1500, zusatzpakete: 1 });
    expect(IB.intelligenceImMonat(AKTUELLE_PREISVERSION, m, "2027-02")).toMatchObject({ tarif: "plus", creditsGesamt: 2500 });
    expect(IB.intelligenceBuchungFehler(m.preisgestaltung.intelligence, AKTUELLE_PREISVERSION)).toBe(null);

    vi.setSystemTime(new Date("2027-02-03T09:00:00Z"));
    const t3 = await sitzung("sb-e");
    r = await buchen(t3, "intelligence", null);
    expect(r.status, r.roh).toBe(200);
    m = await gespeichert("sb-e");
    expect(IB.intelligenceImMonat(AKTUELLE_PREISVERSION, m, "2027-02")).toMatchObject({ tarif: "plus" });
    expect(IB.intelligenceImMonat(AKTUELLE_PREISVERSION, m, "2027-03")).toBe(null);
    expect(IB.intelligenceImMonat(AKTUELLE_PREISVERSION, m, "2027-01")).toMatchObject({ tarif: "intelligence", zusatzpakete: 1 });
  });
  it("Historischer Bestandsschutz 2026-12-21: apiBudgetErhoehung === null bleibt fail-closed", () => {
    const mAlt = {
      tarif: "basis",
      preisversion: PREISVERSION_2027,
      personen: [],
      preisgestaltung: {
        intelligence: {
          tarif: "assist",
          ab: "2027-01",
          zusatz: [{ monat: "2027-01", pakete: 1 }],
        },
      },
    };
    expect(IB.intelligenceBuchungFehler(mAlt.preisgestaltung.intelligence, PREISVERSION_2027)).toBeTruthy();
    const r = SB.buchungRechnen(mAlt, { bereich: "credits" }, { heute: "2027-01-10", von: "L", tarifwechsel: true });
    expect(r.ok).toBe(false);
    expect(r.code).toBe("BETREIBERFREIGABE");
  });
  it("Sonderfall: keine Buchung, nur eine Anfrage, die der Betreiber in der Historie sieht", async () => {
    offen(); await haus("sb-f", { preisgestaltung: { sonderpreis: { betrag: 10, bezeichnung: "vereinbart" } } });
    const t = await sitzung("sb-f");
    expect(option(await holen(t), "tarif", "pro")).toMatchObject({ code: "BETREIBERFREIGABE", sonderfall: true });
    expect((await senden(t, { bereich: "tarif", zu: "pro", gesamtpreis: 199, zugestimmt: true })).code).toBe("BETREIBERFREIGABE");
    const r = await senden(t, { bereich: "tarif", zu: "pro", anfrage: true });
    expect(r.status, r.roh).toBe(200);
    expect(r.historie).toMatchObject([{ art: "anfrage-tarif", zu: "pro", preisNeu: null }]);
    expect((await senden(t, { bereich: "tarif", zu: "pro", anfrage: true })).code).toBe("SCHON_ANGEFRAGT");
    expect((await gespeichert("sb-f")).tarif).toBe("basis");
  });
  it("Herabstufung in der Jahresvorauszahlung geht an den Betreiber", () => {
    const m = { tarif: "pro", preisversion: AKTUELLE_PREISVERSION, personen: [], preisgestaltung: { jahresvorauszahlung: { ab: "2026-12-01" } } };
    const k = { heute: "2026-12-12", von: "L", tarifwechsel: true };
    expect(SB.buchungRechnen(m, { bereich: "tarif", zu: "basis" }, k).code).toBe("BETREIBERFREIGABE");
    expect(SB.buchungRechnen(m, { bereich: "tarif", zu: "enterprise" }, k).ok).toBe(true);
  });
  it("veränderte Historie: 503, nichts gebucht", async () => {
    offen(); await haus("sb-g");
    const t = await sitzung("sb-g");
    await buchen(t, "intelligence", "max");
    const roh = await laden().get("selbstbuchung:sb-g:m1", { type: "json" });
    roh.eintraege[0].preisNeu = 1;
    await laden().setJSON("selbstbuchung:sb-g:m1", roh);
    expect((await holen(t)).status).toBe(503);
    expect((await senden(t, { bereich: "tarif", zu: "pro", gesamtpreis: 199, zugestimmt: true })).status).toBe(503);
    expect((await gespeichert("sb-g")).tarif).toBe("basis");
  });
  it("Karte: Stand, Auswahl, Grund und Historie; aus: nichts", () => {
    const html = renderToStaticMarkup(createElement(FL.SelbstbuchungKarte, { vorgabe: { hinweis: "H", stand: { monat: "2026-12", tarif: "Basis", intelligence: null },
      optionen: [{ bereich: "tarif", zu: "pro", name: "Tarif Business", ab: "2027-01", preisAlt: 69, preisNeu: 159 },
        { bereich: "intelligence", zu: "max", name: "Intelligence Max", code: "BETREIBERFREIGABE", grund: "Individuell.", sonderfall: true }],
      historie: [{ nr: 1, art: "intelligence", am: JETZT, zu: null, ab: "2027-01", preisNeu: 69 }] } }));
    for (const x of ["Preis prüfen", "Beim Betreiber anfragen", "Keine Intelligence gebucht.", "Kündigung, ab 2027-01, 69,00 € netto je Monat"]) expect(html).toContain(x);
    expect(renderToStaticMarkup(createElement(FL.SelbstbuchungKarte, {}))).toBe("");
  });
  it("W44: fehlgeschlagener Historie-Rollback nach bestandSchreiben-Fehler loggt kritischen Hashketten-Konflikt ohne PII/Token und liefert 409", async () => {
    offen(); await haus("sb-rb");
    const t = await sitzung("sb-rb");
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      vi.resetModules();
      const origBestand = await import("../server/lib/bestand.mjs");
      const origSB = await import("../server/lib/selbstbuchung.mjs");
      const origVA = await import("../server/lib/vertragsannahme.mjs");
      origVA.unterlagenFuerPruefungen(FREI_SB);
      origSB.selbstbuchungFuerPruefungen(true);
      vi.doMock("../server/lib/bestand.mjs", () => ({
        ...origBestand,
        bestandSchreiben: vi.fn().mockRejectedValue(new Error("DISK_WRITE_FAILED")),
      }));
      let histAufrufe = 0;
      vi.doMock("../server/lib/selbstbuchung.mjs", () => ({
        ...origSB,
        historieSchreiben: vi.fn(async (...args) => {
          histAufrufe += 1;
          if (histAufrufe === 1) return origSB.historieSchreiben(...args);
          throw new Error("ROLLBACK_IO_ERROR");
        }),
      }));
      const datenMock = (await import("../server/funktionen/daten.mjs")).default;
      const a = await datenMock(new Request(`http://${WIRT}/api/selbstbuchung`, {
        method: "POST",
        headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${t}`, "x-forwarded-for": "10.216.99.1" },
        body: JSON.stringify({ bereich: "intelligence", zu: "intelligence", gesamtpreis: 108, zugestimmt: true, kiDatenschutzZustimmung: KI_DS_OK }),
      }), {});
      expect(a.status).toBe(409);
      const body = await a.json();
      expect(body.fehler).toContain("Nichts gebucht");
      expect(histAufrufe).toBe(2);
      const logs = errSpy.mock.calls.map((c) => c.join(" ")).join("\n");
      expect(logs).toContain("Hashketten-Konflikt");
      expect(logs).toContain("sb-rb");
      expect(logs).toContain("bereich=intelligence");
      expect(logs).toContain("ROLLBACK_IO_ERROR");
      expect(logs).not.toContain(t);
      origVA.unterlagenFuerPruefungen(null);
      origSB.selbstbuchungFuerPruefungen(false);
    } finally {
      vi.doUnmock("../server/lib/bestand.mjs");
      vi.doUnmock("../server/lib/selbstbuchung.mjs");
      errSpy.mockRestore();
    }
  });

  it("W-KI-06: Env-Schalter CENTRIC_SELBSTBUCHUNG_FREIGABE wirkt nur bei striktem 'true' und meldet selbstbuchung in /api/bestand", async () => {
    expect(SB.SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(SB.SELBSTBUCHUNG_ENV).toBe("CENTRIC_SELBSTBUCHUNG_FREIGABE");
    for (const wert of [undefined, "", "false", "1", "TRUE", "yes", "true "]) {
      if (wert === undefined) delete process.env.CENTRIC_SELBSTBUCHUNG_FREIGABE;
      else process.env.CENTRIC_SELBSTBUCHUNG_FREIGABE = wert;
      expect(SB.selbstbuchungFreigegeben(), String(wert)).toBe(false);
    }
    await haus("sb-env");
    const t = await sitzung("sb-env");
    process.env.CENTRIC_VERTRAGSDATEN = "true";
    process.env.CENTRIC_SELBSTBUCHUNG_FREIGABE = "1";
    expect((await holen(t)).status).toBe(404);
    expect((await anfrage("/api/bestand", { methode: "GET", token: t })).selbstbuchung).toBeUndefined();

    process.env.CENTRIC_SELBSTBUCHUNG_FREIGABE = "true";
    expect(SB.selbstbuchungFreigegeben()).toBe(true);
    const bestand = await anfrage("/api/bestand", { methode: "GET", token: t });
    expect(bestand.status).toBe(200);
    expect(bestand.selbstbuchung).toBe(true);
    const ang = await holen(t);
    expect(ang.status).toBe(200);
    expect(ang.hinweis).not.toMatch(/Ungeprüfter Entwurf/i);
    expect(ang.hinweis).toMatch(/Rechnung\/Überweisung.*SEPA-Lastschrift/i);
    expect(ang.hinweis).not.toMatch(/Stripe/i);
    expect(option(ang, "intelligence", "intelligence")).toMatchObject({ ab: "2027-01", aktivAb: "2027-01-01", preisAlt: 89, preisNeu: 108 });
  });

  it("W-KI-06: kiDatenschutzZustimmung ist bei Intelligence-Buchung/-Wechsel serverseitig Pflicht, manipulationssicher und abwärtskompatibel", async () => {
    offen(); await haus("sb-kids");
    const t = await sitzung("sb-kids");
    const unzulaessig = [
      undefined,
      null,
      "true",
      { version: "2026-12-28-v1", zugestimmt: true },
      { version: "2026-12-28-gemini-v1", zugestimmt: false },
      { version: "2026-12-28-gemini-v1", zugestimmt: "true" },
      { version: "", zugestimmt: true },
      { version: "bad version!", zugestimmt: true },
      { version: "2026-12-28-gemini-v1", zugestimmt: true, datum: "2027-02-30" },
      { version: "2026-12-28-gemini-v1", zugestimmt: true, datum: "2026-12-13" },
      { version: "2026-12-28-gemini-v1", zugestimmt: true, von: "<script>" },
      { version: "2026-12-28-gemini-v1", zugestimmt: true, extra: 1 },
    ];
    for (const wert of unzulaessig) {
      const res = await senden(t, {
        bereich: "intelligence",
        zu: "intelligence",
        gesamtpreis: 108,
        zugestimmt: true,
        ...(wert === undefined ? {} : { kiDatenschutzZustimmung: wert }),
      });
      expect(res.status, JSON.stringify(wert)).toBe(422);
      expect(res.code, JSON.stringify(wert)).toBe("KI_DATENSCHUTZ_ZUSTIMMUNG_FEHLT");
    }
    expect((await gespeichert("sb-kids")).preisgestaltung).toBeUndefined();
    expect((await SB.historieLesen(laden(), "sb-kids", "m1")).kette).toEqual([]);
    // Tarif/Paket weisen kiDatenschutzZustimmung ab
    expect((await senden(t, { bereich: "tarif", zu: "pro", gesamtpreis: 249, zugestimmt: true, kiDatenschutzZustimmung: KI_DS_OK })).status).toBe(400);

    // Gültige Buchung speichert serverseitig gestempelte Zustimmung in Betrieb + Hashkette
    const ok = await buchen(t, "intelligence", "intelligence");
    expect(ok.status, ok.roh).toBe(200);
    expect(ok.aktivAb).toBe("2027-01-01");
    expect(ok.historie[0].kiDatenschutzZustimmung).toEqual({
      version: "2026-12-28-gemini-v1",
      zugestimmt: true,
      datum: "2026-12-12",
      von: "Lena Leitung",
    });
    expect((await gespeichert("sb-kids")).preisgestaltung.intelligence.kiDatenschutzZustimmung).toEqual({
      version: "2026-12-28-gemini-v1",
      zugestimmt: true,
      datum: "2026-12-12",
      von: "Lena Leitung",
    });

    // Manipulation der kiDatenschutzZustimmung in der Hashkette wird erkannt (503)
    const roh = await laden().get("selbstbuchung:sb-kids:m1", { type: "json" });
    roh.eintraege[0].kiDatenschutzZustimmung.version = "2025-01-01-fake";
    await laden().setJSON("selbstbuchung:sb-kids:m1", roh);
    expect((await holen(t)).status).toBe(503);

    // Abwärtskompatibilität: Alt-Historie ohne kiDatenschutzZustimmung und Alt-Buchung ohne Feld bleiben gültig
    const altKette = SB.historieAnhaengen([], { art: "intelligence", am: JETZT, person: "l1", zu: "intelligence", ab: "2027-01", preisAlt: 89, preisNeu: 108 });
    expect(SB.historieGueltig(altKette)).toBe(true);
    expect(IB.intelligenceBuchungFehler({ tarif: "intelligence", ab: "2027-01", zustimmung: { von: "Lena Leitung", datum: "2026-12-12" } }, AKTUELLE_PREISVERSION)).toBeNull();
    expect(IB.intelligenceBuchungFehler({
      tarif: "intelligence", ab: "2027-01", zustimmung: { von: "Lena Leitung", datum: "2026-12-12" },
      kiDatenschutzZustimmung: { version: "2026-12-28-gemini-v1", zugestimmt: false, datum: "2026-12-12", von: "Lena Leitung" },
    }, AKTUELLE_PREISVERSION)).toMatch(/KI-Datenschutz/);
    // Historische Version bleibt bei Althistorie gültig, Parität Server/Client
    expect(IB.kiDatenschutzZustimmungGueltig({ version: "2026-12-28-v1", zugestimmt: true, datum: "2026-12-12", von: "Lena Leitung" }, "2026-12")).toBe(true);
    const { KI_DATENSCHUTZ_HINWEIS_VERSION: CLIENT_KI_DS_VERSION } = await import("../src/lib/ki-datenschutz-hinweis.js");
    expect(SB.KI_DATENSCHUTZ_HINWEIS_VERSION).toBe(CLIENT_KI_DS_VERSION);
  });

  it("W-KI-06: Nachbuchungen (25/49/89/159 €), Erhalt bei Tarifwechsel, Reset beim Monatswechsel und Abrechnungsparität", async () => {
    const { berechnungErstellen } = await import("../server/lib/abrechnung/preis-rabatt-berechnung.mjs");
    offen(); await haus("sb-nach");
    const t0 = await sitzung("sb-nach");
    expect((await buchen(t0, "intelligence", "intelligence")).status).toBe(200);

    vi.setSystemTime(new Date("2027-01-10T09:00:00Z"));
    const t1 = await sitzung("sb-nach");
    const ang = await holen(t1);
    expect(option(ang, "credits", undefined)).toMatchObject({ ab: "2027-01", aktivAb: "2027-01-10", preisAlt: 108, preisNeu: 123 });
    expect(option(ang, "credits", "nach_1000")).toMatchObject({ ab: "2027-01", aktivAb: "2027-01-10", preisAlt: 108, preisNeu: 133 });
    expect(option(ang, "credits", "nach_2500")).toMatchObject({ preisNeu: 157 });
    expect(option(ang, "credits", "nach_5000")).toMatchObject({ preisNeu: 197 });
    expect(option(ang, "credits", "nach_10000")).toMatchObject({ preisNeu: 267 });

    expect((await buchen(t1, "credits", undefined)).status).toBe(200); // +500 Cr, +15 €
    const rNach = await buchen(t1, "credits", "nach_1000"); // +1000 Cr, +25 €
    expect(rNach.status, rNach.roh).toBe(200);
    expect(rNach.stand.intelligence).toMatchObject({ name: "Intelligence", credits: 2500, zusatzCredits: 500, nachbuchungCredits: 1000 });
    expect(FL.buchungText(rNach.historie[rNach.historie.length - 1])).toContain("1.000 Credits");
    expect(FL.buchungText(rNach.historie[rNach.historie.length - 1])).toContain("Monatsgesamtpreis: 148,00 € netto");

    // Tarifwechsel im selben Monat bewahrt Nachbuchungen + frueher[].kiDatenschutzZustimmung
    const rWechsel = await buchen(t1, "intelligence", "plus");
    expect(rWechsel.status, rWechsel.roh).toBe(200);
    const mJan = await gespeichert("sb-nach");
    expect(mJan.preisgestaltung.intelligence.frueher[0].kiDatenschutzZustimmung.version).toBe("2026-12-28-gemini-v1");
    expect(IB.intelligenceImMonat(AKTUELLE_PREISVERSION, mJan, "2027-01")).toMatchObject({
      tarif: "intelligence", creditsGesamt: 2500, zusatzCredits: 500, nachbuchungEinheiten: 1000, budgetMikroEuro: 20_000_000,
    });
    // Monatswechsel: automatischer Reset auf Plus (2500 Cr, 0 Übertrag!)
    expect(IB.intelligenceImMonat(AKTUELLE_PREISVERSION, mJan, "2027-02")).toMatchObject({
      tarif: "plus", creditsGesamt: 2500, zusatzCredits: 0, nachbuchungEinheiten: 0, budgetMikroEuro: 20_000_000,
    });

    // Abrechnung: berechnungErstellen übernimmt Intelligence, Zusatzpaket & Nachbuchung automatisch, nicht rabattfähig, keine Doppelzählung bei Segmenten
    const snap = berechnungErstellen({ abrechnungsMonat: "2027-01", mandant: mJan, zahlweise: "jahr" });
    expect(snap.nichtRabattfaehigBasisCent).toBe((19 + 15 + 25) * 100);
    const snapSeg = berechnungErstellen({
      abrechnungsMonat: "2027-01",
      mandant: mJan,
      segmente: [
        { von: "2027-01-01", bis: "2027-01-15", tarif: "basis" },
        { von: "2027-01-16", bis: "2027-01-31", tarif: "pro" },
      ],
    });
    expect(snapSeg.positionen.filter((p) => p.art === "creditZusatzpaket")).toHaveLength(1);
    expect(snapSeg.positionen.filter((p) => p.art === "creditZusatzpaket")[0].betragCent).toBe(1500);
    expect(snapSeg.positionen.filter((p) => p.art === "creditNachbuchung")).toHaveLength(1);
    expect(snapSeg.positionen.filter((p) => p.art === "creditNachbuchung")[0].betragCent).toBe(2500);

    // Kündigung ohne erneute KI-Datenschutz-Zustimmung möglich
    vi.setSystemTime(new Date("2027-02-05T09:00:00Z"));
    const t2 = await sitzung("sb-nach");
    const rKuend = await buchen(t2, "intelligence", null);
    expect(rKuend.status, rKuend.roh).toBe(200);
    expect(IB.intelligenceImMonat(AKTUELLE_PREISVERSION, await gespeichert("sb-nach"), "2027-03")).toBeNull();
  });

  it("W-KI-06: SelbstbuchungKarte enthält KI-Datenschutz-Fallback-Konstanten, keine Farbliterale und keine ✓/✕-Literale", async () => {
    const { readFileSync } = await import("node:fs");
    expect(FL.KI_DATENSCHUTZ_HINWEIS_VERSION_FALLBACK).toBe("2026-12-28-gemini-v1");
    expect(FL.KI_DATENSCHUTZ_HINWEIS_FALLBACK.anbieter).toMatch(/Google.*Gemini Developer API/i);
    expect(FL.KI_DATENSCHUTZ_HINWEIS_FALLBACK.speicherung).toMatch(/55 Tage/);
    expect(FL.KI_DATENSCHUTZ_HINWEIS_FALLBACK.zdr).toBe("Keine Zero-Data-Retention-Zusage (55 Tage Aufbewahrung ausschließlich zur Missbrauchskontrolle durch Google)");
    expect(FL.KI_DATENSCHUTZ_HINWEIS_FALLBACK.residenz).toMatch(/DPF|SCC/i);
    const src = readFileSync(path.resolve(import.meta.dirname, "../src/ansichten/lohnfreigabe-freigaben.jsx"), "utf8");
    const sbBlock = src.slice(src.indexOf("/* ---- Nr. 67 / WP-I35: Selbstbuchung"), src.indexOf("function Erklaerungen"));
    expect(sbBlock).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|✓|✕/i);
    expect(sbBlock).toContain("data-ki-datenschutz-hinweis");
    expect(sbBlock).toContain("kiHinweis.zdr ? <li><strong>Zero Data Retention:</strong> {kiHinweis.zdr}</li> : null");
    expect(sbBlock).toContain("data-ki-datenschutz-checkbox");
    expect(sbBlock).toContain("Abrechnungsbeginn");
    expect(sbBlock).toContain("Technische Aktivierung");
    expect(sbBlock).toContain("setKiDatenschutzZugestimmt(false)");
  });

  it("W-P1-KI-COPY-ZDR: buchungText & selbstbuchungMeldung formatieren Credit-Pakete ohne Doppelmonat und ohne falsches 'je Monat'", () => {
    const am = "2027-01-10T09:00:00Z";
    const faelle = [
      [{ art: "credits", am, von: "intelligence", zu: "intelligence", ab: "2027-01", preisNeu: 123 }, "Zusatzpaket 500 Credits"],
      [{ art: "credits", am, zu: "zusatz_500", ab: "2027-01", preisNeu: 123 }, "Zusatzpaket 500 Credits"],
      [{ art: "credits", am, zu: null, ab: "2027-01", preisNeu: 123 }, "Zusatzpaket 500 Credits"],
      [{ art: "credits", am, von: "intelligence", zu: "nach_1000", ab: "2027-01", preisNeu: 148 }, "Nachbuchung 1.000 Credits"],
      [{ art: "credits", am, von: "intelligence", zu: "nach_2500", ab: "2027-01", preisNeu: 157 }, "Nachbuchung 2.500 Credits"],
      [{ art: "credits", am, von: "intelligence", zu: "nach_5000", ab: "2027-01", preisNeu: 197 }, "Nachbuchung 5.000 Credits"],
      [{ art: "credits", am, von: "intelligence", zu: "nach_10000", ab: "2027-01", preisNeu: 267 }, "Nachbuchung 10.000 Credits"],
    ];
    for (const [eintrag, label] of faelle) {
      const text = FL.buchungText(eintrag);
      expect(text, JSON.stringify(eintrag)).toContain(label);
      expect(text, JSON.stringify(eintrag)).not.toMatch(/\bnach_\d+\b/);
      expect(text, JSON.stringify(eintrag)).toContain(`Monatsgesamtpreis: ${String(eintrag.preisNeu.toFixed(2)).replace(".", ",")} € netto`);
      expect(text, JSON.stringify(eintrag)).not.toContain("einmalig");
      expect(text, JSON.stringify(eintrag)).not.toContain("je Monat");
    }

    const mitMonat = FL.selbstbuchungMeldung({
      bereich: "credits",
      name: "1000 Credits Nachbuchung, einmalig 25 € für 2027-01",
      ab: "2027-01",
      preisNeu: 148,
    });
    expect(mitMonat).toBe(
      "Gebucht: 1000 Credits Nachbuchung, einmalig 25 € für 2027-01 (sofort aktiv, ohne Übertrag; Monatsgesamtpreis: 148,00 € netto). Bitte lade die Seite neu, bevor du weiterarbeitest.",
    );
    expect(mitMonat).not.toContain("sofort für 2027-01");
    expect(mitMonat).not.toContain("je Monat");
    expect(mitMonat.match(/für 2027-01/g)).toHaveLength(1);

    const ohneMonat = FL.selbstbuchungMeldung({
      bereich: "credits",
      name: "500 Zusatzcredits",
      ab: "2027-01",
      preisNeu: 123,
    });
    expect(ohneMonat).toBe(
      "Gebucht: 500 Zusatzcredits für 2027-01 (sofort aktiv, einmalig, ohne Übertrag; Monatsgesamtpreis: 123,00 € netto). Bitte lade die Seite neu, bevor du weiterarbeitest.",
    );
    expect(ohneMonat).not.toContain("je Monat");
  });
});
