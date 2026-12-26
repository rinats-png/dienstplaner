/* ==========================================================================
   W215 Teil 1 (N-07 c): Betreiberwege für das Vertragsdatenmodell, dunkel hinter CENTRIC_VERTRAGSDATEN (Vorgabe aus).
     GET  /api/vertraege                 Liste (Kennungen, Status) oder mit ?raum=&mandantId= ein Datensatz samt Historie
     POST /api/vertrag-aendern           aktion „anlegen“ und „wechseln“ (frischer Code, Pflichtvermerk beim Übergang)
   Betreiberablage; das Vertragsende löst keine Löschung aus (Betriebsbestand bleibt byte-gleich). Echte Handler, Wegwerfablage.
   ========================================================================== */
// zeit-ok: Uhr fest (fake timers, nur Date).
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { VERSION } from "../src/migration.js";

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-12-06T09:00:00Z";
const PFEFFER = "pfeffer-w215-nur-zum-pruefen-0123456789";
const VERMERK = "Kündigung zum Jahresende eingegangen.";
let wurzel, zustand, laden, daten, B, sitzungAnlegen, A, K, ZF, BZ, VS, VA;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w215-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w215-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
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
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  VS = await import("../server/lib/vertragsstatus.mjs");
  VA = await import("../server/lib/vertragsstatus-ablage.mjs");
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});
afterEach(async () => {
  delete process.env.CENTRIC_VERTRAGSDATEN;
  vi.setSystemTime(new Date(JETZT));
  for (const b of (await laden().list({ prefix: "vertrag:" })).blobs) await laden().delete(b.key);
  await rm(path.join(zustand, VA.VERTRAG_ANKER_DATEI), { force: true });
});

let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.215.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const betreiber = async (raum, { faktor = true } = {}) => {
  nr += 1;
  const schluessel = `pruef-betreiber-${raum}-${nr}`;
  await K.kontoSchreiben(laden(), schluessel, { bestand: raum, rolle: "betreiber", person: null, betrieb: 0, mandantId: null, name: "Betreiber", angelegt: "2026-01-01T00:00:00.000Z" });
  const id = BZ.betreiberZweifaktorId(schluessel);
  const ein = await ZF.zweifaktorBeginnen(laden(), id, { name: "Betreiber" });
  const geheim = ZF.base32Dekodieren(ein.geheimnis);
  let ms = Date.now();
  await ZF.zweifaktorBestaetigen(laden(), id, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
  const code = () => { ms += 30_000; vi.setSystemTime(new Date(ms)); return ZF.hotp(geheim, ZF.schrittZu(ms)); };
  const t = (await sitzungAnlegen({ bestand: raum, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    einheit: null, konto: schluessel, zweifaktor: faktor }, 24 * 3600 * 1000)).token;
  return { t, code };
};
const leitung = async (raum) => {
  nr += 1;
  return (await sitzungAnlegen({ bestand: raum, name: "Leitung", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", einheit: null,
    konto: `pruef-leitung-${nr}`, zweifaktor: true }, 3600000)).token;
};
const raumAnlegen = async (raum) => {
  const m = A.leererMandant("W215 Haus (erfunden)", "pflege");
  m.id = "m1"; m.personen = [{ id: "l1", name: "Lena Leitung", rolle: "leitung", personalnummer: "L-1" }];
  await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" });
};
const an = () => { process.env.CENTRIC_VERTRAGSDATEN = "true"; };
const liste = (t, q = "") => anfrage(`/api/vertraege${q}`, { methode: "GET", token: t });
const aendern = (b, rumpf, code) => anfrage("/api/vertrag-aendern", { token: b.t, rumpf: { raum: "w215-r", mandantId: "m1", ...rumpf, ...(code === false ? {} : { zweifaktor: code ?? b.code() }) } });
const bestandText = async (raum) => JSON.stringify((await B.bestandLesenStreng(laden(), raum)).bestand);

describe("W215 Vertragsdaten: Zugang", () => {
  it("V1 Schalter aus: beide Wege 404, auch für den Betreiber; nichts geschrieben", async () => {
    await raumAnlegen("w215-r");
    const b = await betreiber("w215-r");
    expect((await liste(b.t)).status).toBe(404);
    expect((await aendern(b, { aktion: "anlegen" })).status).toBe(404);
    expect((await laden().list({ prefix: "vertrag:" })).blobs).toHaveLength(0);
  });
  it("V2 nur der Betreiber mit zweitem Faktor: Leitung 403, ohne Anmeldung 401, Betreiber ohne Faktor 403", async () => {
    an(); await raumAnlegen("w215-r");
    expect((await liste(await leitung("w215-r"))).status).toBe(403);
    expect((await anfrage("/api/vertrag-aendern", { token: await leitung("w215-r"), rumpf: { raum: "w215-r", mandantId: "m1", aktion: "anlegen" } })).status).toBe(403);
    expect((await liste(undefined)).status).toBe(401);
    const ohne = await betreiber("w215-r", { faktor: false });
    expect((await liste(ohne.t)).status).toBe(403);
    expect((await laden().list({ prefix: "vertrag:" })).blobs).toHaveLength(0);
  });
});

describe("W215 Vertragsdaten: Lesen und Schreiben", () => {
  it("V3 Liste leer; Anlegen mit frischem Code; Liste und Einzelansicht mit Historie und Folge (keine Löschung)", async () => {
    an(); await raumAnlegen("w215-r");
    const b = await betreiber("w215-r");
    expect((await liste(b.t)).vertraege).toEqual([]);
    const r = await aendern(b, { aktion: "anlegen", kaufmaennischeRef: "K-2026-17" });
    expect(r.status, r.roh).toBe(200);
    expect(r.vertrag.status).toBe("testbetrieb");
    const l = await liste(b.t);
    expect(l.vertraege).toEqual([{ raum: "w215-r", mandantId: "m1", status: "testbetrieb" }]);
    const e = await liste(b.t, "?raum=w215-r&mandantId=m1");
    expect(e.status).toBe(200);
    expect(e.vertrag.historie).toHaveLength(1);
    expect(e.folge.loeschung).toBe(false);
    expect(e.folge.hinweis).toMatch(/S-9/);
    expect(VS.vertragPruefen((await VA.vertragLesen(laden(), "w215-r", "m1", { mitAnker: true })).vertrag).ok).toBe(true);
  });
  it("V4 Angaben zuerst, Code danach: Fehler in den Angaben verbrauchen keinen Code; ohne Code oder mit altem Code kein Schreiben", async () => {
    an(); await raumAnlegen("w215-r");
    const b = await betreiber("w215-r");
    const c = b.code();
    expect((await aendern(b, { aktion: "unbekannt" }, c)).status).toBe(400);
    expect((await aendern(b, { aktion: "anlegen", raum: "../x" }, c)).status).toBe(400);
    expect((await aendern(b, { aktion: "anlegen" }, false)).status).toBeGreaterThanOrEqual(400);
    expect((await laden().list({ prefix: "vertrag:" })).blobs).toHaveLength(0);
    expect((await aendern(b, { aktion: "anlegen" }, c)).status).toBe(200);      // derselbe Code, nichts verbraucht
    expect((await aendern(b, { aktion: "wechseln", nach: "aktiv", am: "2026-12-06", vertragsbeginn: "2026-12-06", vermerk: VERMERK }, c)).status).toBeGreaterThanOrEqual(400);   // einmal benutzt
  });
  it("V5 Übergänge: Pflichtvermerk, nur erlaubte Folge, Zukunftsdatum abgewiesen, Historie als Kette", async () => {
    an(); await raumAnlegen("w215-r");
    const b = await betreiber("w215-r");
    await aendern(b, { aktion: "anlegen" });
    const a = { aktion: "wechseln", nach: "aktiv", am: "2026-12-06", vertragsbeginn: "2026-12-06" };
    const ohneV = await aendern(b, a);
    expect(ohneV.status).toBe(422);
    expect(ohneV.code).toBe("VERMERK");
    expect((await aendern(b, { ...a, vermerk: VERMERK, am: "2027-01-01" })).status).toBe(422);
    expect((await aendern(b, { aktion: "wechseln", nach: "abgeschlossen", am: "2026-12-06", vermerk: VERMERK })).status).toBe(409);
    expect((await aendern(b, { ...a, vermerk: "a@b.de wurde informiert" })).status).toBe(422);
    const ok = await aendern(b, { ...a, vermerk: VERMERK });
    expect(ok.status, ok.roh).toBe(200);
    expect(ok.vertrag.status).toBe("aktiv");
    const k = await aendern(b, { aktion: "wechseln", nach: "gekuendigt", am: "2026-12-06", vertragsendeAm: "2026-12-31", vermerk: VERMERK });
    expect(k.status, k.roh).toBe(200);
    const e = await liste(b.t, "?raum=w215-r&mandantId=m1");
    expect(e.vertrag.historie.map((x) => x.nach)).toEqual(["testbetrieb", "aktiv", "gekuendigt"]);
    expect(VS.vertragPruefen(e.vertrag).ok).toBe(true);
  });
  it("V6 Vertragsende löst keine Löschung aus: der Betriebsbestand bleibt über die ganze Kette byte-gleich", async () => {
    an(); await raumAnlegen("w215-r");
    const vorher = await bestandText("w215-r");
    const b = await betreiber("w215-r");
    await aendern(b, { aktion: "anlegen" });
    const kette = [
      { nach: "aktiv", am: "2026-12-06", vertragsbeginn: "2026-01-02" },
      { nach: "gekuendigt", am: "2026-12-06", vertragsendeAm: "2026-12-06" },
      { nach: "vertragsende", am: "2026-12-06" }, { nach: "abwicklung", am: "2026-12-06" }, { nach: "pruefung", am: "2026-12-06" },
      { nach: "abgeschlossen", am: "2026-12-06" },
    ];
    for (const s of kette) { const r = await aendern(b, { aktion: "wechseln", vermerk: VERMERK, ...s }); expect(r.status, `${s.nach} ${r.roh}`).toBe(200); }
    expect((await liste(b.t)).vertraege[0].status).toBe("abgeschlossen");
    expect(await bestandText("w215-r")).toBe(vorher);
    expect((await aendern(b, { aktion: "wechseln", nach: "aktiv", am: "2026-12-06", vertragsbeginn: "2026-12-06", vermerk: VERMERK })).status).toBe(409);
  });
  it("V7 beschädigter Datensatz: 503, nichts überschrieben; keine Personendaten in der Antwort", async () => {
    an(); await raumAnlegen("w215-r");
    const b = await betreiber("w215-r");
    await aendern(b, { aktion: "anlegen" });
    const roh = await laden().get("vertrag:w215-r:m1", { type: "json" });
    const kaputt = { ...roh, status: "abgeschlossen" };
    await laden().setJSON("vertrag:w215-r:m1", kaputt);
    const r = await aendern(b, { aktion: "wechseln", nach: "aktiv", am: "2026-12-06", vertragsbeginn: "2026-12-06", vermerk: VERMERK });
    expect(r.status).toBe(503);
    expect(await laden().get("vertrag:w215-r:m1", { type: "json" })).toEqual(kaputt);
    const e = await liste(b.t, "?raum=w215-r&mandantId=m1");
    expect(e.status).toBe(503);
    expect(e.roh).not.toContain("Lena");
  });
});

describe("W215 Review G1/G2: Rollen, Frische, Herkunft, Replay, keine Unterscheidung vorhanden/fehlend", () => {
  const leer = async () => (await laden().list({ prefix: "vertrag:" })).blobs.length;
  const sitz = async (raum, extra = {}) => {
    nr += 1;
    return (await sitzungAnlegen({ bestand: raum, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null, einheit: null,
      konto: `pruef-g2-${nr}`, zweifaktor: true, ...extra }, 3600000)).token;
  };
  const roh = (r) => ({ status: r.status, roh: r.roh });
  it("G1 Leitung, Demo, Sicherungsschlüssel und Betreiber ohne Code: dieselbe Antwort für vorhandenen und fehlenden Betrieb", async () => {
    an(); await raumAnlegen("w215-r");
    const b = await betreiber("w215-r");
    const sitzungen = { leitung: await leitung("w215-r"), demo: await sitz("w215-r", { demo: true }), sicherung: await sitz("w215-r", { nurSicherung: true }), ohneCode: b.t };
    for (const [name, t] of Object.entries(sitzungen)) {
      const da = await anfrage("/api/vertrag-aendern", { token: t, rumpf: { aktion: "anlegen", raum: "w215-r", mandantId: "m1" } });
      const weg = await anfrage("/api/vertrag-aendern", { token: t, rumpf: { aktion: "anlegen", raum: "w215-r", mandantId: "gibt-es-nicht" } });
      expect(roh(weg), name).toEqual(roh(da));
      expect(da.status, name).toBeGreaterThanOrEqual(400);
    }
    expect(await leer()).toBe(0);
    // mit gültigem frischem Code erst danach der Unterschied: fehlender Betrieb 404, nichts geschrieben
    expect((await aendern(b, { aktion: "anlegen", mandantId: "gibt-es-nicht" })).status).toBe(404);
    expect(await leer()).toBe(0);
  });
  it("G2 Demo-Betreiber und Sicherungsschlüssel: beide Wege abgewiesen, nichts geschrieben", async () => {
    an(); await raumAnlegen("w215-r");
    const demo = await sitz("w215-r", { demo: true });
    const sich = await sitz("w215-r", { nurSicherung: true });
    for (const t of [demo, sich]) {
      expect([401, 403]).toContain((await liste(t)).status);
      expect([401, 403]).toContain((await anfrage("/api/vertrag-aendern", { token: t, rumpf: { aktion: "anlegen", raum: "w215-r", mandantId: "m1", zweifaktor: "123456" } })).status);
    }
    expect(await leer()).toBe(0);
  });
  it("G2 nicht frische Sitzung (älter als 20 Minuten): neu anmelden, nichts geschrieben", async () => {
    an(); await raumAnlegen("w215-r");
    const b = await betreiber("w215-r");
    const c = b.code();
    vi.setSystemTime(new Date(Date.parse(JETZT) + 21 * 60000));
    for (const r of [await liste(b.t), await anfrage("/api/vertrag-aendern", { token: b.t, rumpf: { aktion: "anlegen", raum: "w215-r", mandantId: "m1", zweifaktor: c } })]) {
      expect(r.status).toBe(403);
      expect(r.neuAnmelden).toBe(true);
    }
    expect(await leer()).toBe(0);
  });
  it("G2 fremde Herkunft (Konto-Sitzung ohne Konto): nicht zugelassen, nichts geschrieben", async () => {
    an(); await raumAnlegen("w215-r");
    const t = await sitz("w215-r", { herkunft: { art: "account", accountId: "a_gibtesnicht", epoche: 1, generation: 1 } });
    expect([401, 403]).toContain((await liste(t)).status);
    expect([401, 403]).toContain((await anfrage("/api/vertrag-aendern", { token: t, rumpf: { aktion: "anlegen", raum: "w215-r", mandantId: "m1", zweifaktor: "123456" } })).status);
    expect(await leer()).toBe(0);
  });
  it("G2 Replay: derselbe Rumpf mit verbrauchtem Code wird abgewiesen, es entsteht kein zweiter Eintrag", async () => {
    an(); await raumAnlegen("w215-r");
    const b = await betreiber("w215-r");
    const c = b.code();
    const rumpf = { aktion: "anlegen", raum: "w215-r", mandantId: "m1", zweifaktor: c };
    expect((await anfrage("/api/vertrag-aendern", { token: b.t, rumpf })).status).toBe(200);
    const wieder = await anfrage("/api/vertrag-aendern", { token: b.t, rumpf });
    expect(wieder.status).toBe(409);        // Angaben zuerst: der Datensatz besteht schon (kein Code nötig, nichts geändert)
    const e = await liste(b.t, "?raum=w215-r&mandantId=m1");
    expect(e.vertrag.historie).toHaveLength(1);
    const uebergang = { aktion: "wechseln", raum: "w215-r", mandantId: "m1", nach: "aktiv", am: "2026-12-06", vertragsbeginn: "2026-12-06", vermerk: VERMERK, zweifaktor: b.code() };
    expect((await anfrage("/api/vertrag-aendern", { token: b.t, rumpf: uebergang })).status).toBe(200);
    const z = await anfrage("/api/vertrag-aendern", { token: b.t, rumpf: uebergang });
    expect(z.status).toBe(409);             // ganzer Rumpf wieder: der Zustand hat sich geändert (Angaben vor dem Code), nichts geschrieben
    const altCode = await anfrage("/api/vertrag-aendern", { token: b.t, rumpf: { aktion: "wechseln", raum: "w215-r", mandantId: "m1", nach: "gekuendigt",
      am: "2026-12-06", vertragsendeAm: "2026-12-31", vermerk: VERMERK, zweifaktor: uebergang.zweifaktor } });
    expect(altCode.status).toBe(401);       // gültiger neuer Übergang, aber verbrauchter Code
    expect((await liste(b.t, "?raum=w215-r&mandantId=m1")).vertrag.historie).toHaveLength(2);
  });
});

describe("Nr. 65/66: Laufzeit in der Einzelansicht", () => {
  it("L1 nur beim aktiven Vertrag; Jahresvorauszahlung aus der Preisgestaltung; Betriebsbestand unverändert", async () => {
    an(); await raumAnlegen("w215-r");
    const b = await betreiber("w215-r");
    await aendern(b, { aktion: "anlegen" });
    expect((await liste(b.t, "?raum=w215-r&mandantId=m1")).laufzeit).toBe(null);
    await aendern(b, { aktion: "wechseln", nach: "aktiv", am: "2026-12-06", vertragsbeginn: "2026-12-06", vermerk: VERMERK });
    const monatlich = await liste(b.t, "?raum=w215-r&mandantId=m1");
    expect(monatlich.laufzeit.abschnitt).toMatchObject({ art: "monat", von: "2026-12-06", bis: "2027-01-05" });
    expect(monatlich.laufzeit.hinweis).toMatch(/Ungeprüfter Entwurf/);
    expect(monatlich.preisankuendigung.stufen.map((x) => x.tageVorher)).toEqual([90, 60, 30, 7]);   // Nr. 69, nur Anzeige
    const g = (await B.bestandLesenStreng(laden(), "w215-r")).bestand;
    g.mandanten[0].preisgestaltung = { jahresvorauszahlung: { ab: "2026-12-06" } };
    await B.bestandSchreiben(laden(), "w215-r", g, { durch: "Pruefung" });
    const vorher = await bestandText("w215-r");
    const jaehrlich = await liste(b.t, "?raum=w215-r&mandantId=m1");
    expect(jaehrlich.laufzeit.kuendigung.wirksamZum).toBe("2027-12-05");
    expect(await bestandText("w215-r")).toBe(vorher);
  });
  it("L3 Nr. 70: Termine erst mit Vertragsende; auch nach Tag 60 nur Anzeige, Betriebsbestand unverändert", async () => {
    an(); await raumAnlegen("w215-r");
    const b = await betreiber("w215-r");
    await aendern(b, { aktion: "anlegen" });
    await aendern(b, { aktion: "wechseln", nach: "aktiv", am: "2026-12-06", vertragsbeginn: "2026-12-06", vermerk: VERMERK });
    expect((await liste(b.t, "?raum=w215-r&mandantId=m1")).fristen).toBe(null);
    await aendern(b, { aktion: "wechseln", nach: "gekuendigt", am: "2026-12-06", vertragsendeAm: "2026-12-06", vermerk: VERMERK });
    const vorher = await bestandText("w215-r");
    vi.setSystemTime(new Date("2027-03-01T09:00:00Z"));
    const b2 = await betreiber("w215-r");
    const r = await liste(b2.t, "?raum=w215-r&mandantId=m1");
    expect(r.fristen.lage).toBe("loeschpruefung");
    expect(r.fristen.termine.map((t) => t.tag)).toEqual([0, 14, 25, 30, 55, 60]);
    expect(await bestandText("w215-r")).toBe(vorher);
  });
});
