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
let wurzel, zustand, laden, daten, B, sitzungAnlegen, A, VS, VA, SB, IB, FL;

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
  SB.selbstbuchungFuerPruefungen(false);
  vi.setSystemTime(new Date(JETZT));
  for (const praefix of ["vertrag", "selbstbuchung:"])
    for (const b of (await laden().list({ prefix: praefix })).blobs) await laden().delete(b.key);
  await rm(path.join(zustand, VA.VERTRAG_ANKER_DATEI), { force: true });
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
  }
};
const gespeichert = async (raum) => (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0];
const offen = () => { process.env.CENTRIC_VERTRAGSDATEN = "true"; process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG = "true"; SB.selbstbuchungFuerPruefungen(true); };
const holen = (t) => anfrage("/api/selbstbuchung", { methode: "GET", token: t });
const senden = (t, rumpf) => anfrage("/api/selbstbuchung", { token: t, rumpf });
const option = (r, bereich, zu) => r.optionen.find((o) => o.bereich === bereich && o.zu === zu);
const buchen = async (t, bereich, zu) => {
  const o = option(await holen(t), bereich, zu);
  return senden(t, { bereich, zu, gesamtpreis: o.preisNeu, zugestimmt: true });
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
  it("Tarifwechsel: Preis vorab, Zustimmung Pflicht, ab Folgemonat, mit Historie", async () => {
    offen(); await haus("sb-c");
    const t = await sitzung("sb-c");
    const o = option(await holen(t), "tarif", "pro");
    expect(o).toMatchObject({ ab: "2027-01", preisAlt: 89, preisNeu: 249 });
    expect((await senden(t, { bereich: "tarif", zu: "pro", gesamtpreis: 249 })).code).toBe("ZUSTIMMUNG_FEHLT");
    expect((await senden(t, { bereich: "tarif", zu: "pro", gesamtpreis: 89, zugestimmt: true })).code).toBe("PREIS_GEAENDERT");
    expect((await gespeichert("sb-c")).tarif).toBe("basis");
    const r = await buchen(t, "tarif", "pro");
    expect(r.status, r.roh).toBe(200);
    expect(r.historie).toMatchObject([{ art: "tarif", von: "basis", zu: "pro", ab: "2027-01", preisNeu: 249 }]);
    const m = await gespeichert("sb-c");
    expect(m.tarif).toBe("basis");
    expect(m.tarifVerlauf).toMatchObject([{ von_tarif: "basis", zu_tarif: "pro", ab: "2027-01" }]);
    expect(option(r, "tarif", "enterprise").code).toBe("TARIFWECHSEL_VORGEMERKT");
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
        body: JSON.stringify({ bereich: "intelligence", zu: "intelligence", gesamtpreis: 108, zugestimmt: true }),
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
      origSB.selbstbuchungFuerPruefungen(false);
    } finally {
      vi.doUnmock("../server/lib/bestand.mjs");
      vi.doUnmock("../server/lib/selbstbuchung.mjs");
      errSpy.mockRestore();
    }
  });
});
