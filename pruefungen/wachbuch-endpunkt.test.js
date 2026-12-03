/* ==========================================================================
   WB-1 — EIGENER WACHBUCH-SCHREIBWEG (POST /api/wachbuch)

   Betreiberentscheidung 2026-11-30. Geprüft (synthetische Daten):
   A  Kern (server/lib/modul-wachbuchweg.mjs): Rollen, Serverfelder, Tag, Posten-Bindung,
      Nachtrag nur zu Sichtbarem, Wiederholung, Modul wirkt / Mitbestimmung.
   B  HTTP über den Handler (server/funktionen/daten.mjs): alle Rollen (Leitung, Planung,
      Schichtverantwortung, Beschäftigte, Betriebsrat, Betreiber, Kundenrolle, Demo), fremder
      Betrieb, Zeit-/Verfasserfälschung im Rumpf, Überlänge, Modul aus, ohne Mitbestimmungs-
      grundlage, zwei gleichzeitige Anhänge, gespeicherte Einträge byte-gleich, Protokoll ohne Text.

   Die Registry führt das Wachbuch „geplant“ (dort wirkt es nie). NUR in dieser Datei hebt
   vi.mock den Status des Wachbuchs auf „vorlaeufig“ — dasselbe Muster wie der Lade-Haken der
   Browser-E2E (e2e/module-testfreigabe-haken.mjs): kein Prüfmodus im Produktionscode, keine
   Abnahme, die Mitbestimmungspflicht bleibt. Der echte Zustand (geplant → 403 für jede Rolle)
   steht in pruefungen/wachbuch-endpunkt-registry.test.js.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.mock("../server/lib/branchenmodule.mjs", async (original) => {
  const echt = await original();
  return { ...echt, BRANCHENMODULE: Object.freeze(echt.BRANCHENMODULE.map((x) => (x.id === "wachbuch" ? Object.freeze({ ...x, status: "vorlaeufig" }) : x))) };
});

const { wachbuchAnhaengen, wachbuchEintragRolle, wachbuchKennungAus, WB, WACHBUCH_RUMPF_MAX, WACHBUCH_EINTRAG_ROLLEN } = await import("../server/lib/modul-wachbuchweg.mjs");
const { BRANCHENMODULE } = await import("../server/lib/branchenmodule.mjs");
const { heuteBerlin, tagePlus } = await import("../server/lib/zeiterfassung.mjs");

/* Feste Uhr (QS-2/QS-4, prozess-wachen): nur Date ist gefälscht (Raumsperre, Bremse und Ablage laufen mit echten Timern).
   Server und Prüfung lesen denselben Instant — die Regel „heute oder gestern (Europe/Berlin)“ hängt nicht am Laufdatum. */
const FEST = Date.parse("2026-12-02T10:00:00.000Z");
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(FEST);

const HEUTE = heuteBerlin();
if (HEUTE !== "2026-12-02") throw new Error("feste Uhr greift nicht");
const GESTERN = tagePlus(HEUTE, -1);
const kopie = (x) => JSON.parse(JSON.stringify(x));
const person = (id, rolle, extra = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv", ...extra });
const MITBEST = { grundlage: "Betriebsvereinbarung 1/2026 (synthetisch)", bestaetigtAm: "2026-11-01T08:00:00.000Z", bestaetigtVon: "l1" };
const betrieb = (extra = {}) => ({
  id: "m1", name: "Wache Nord", pakete: ["sicherheit"],
  einheiten: [{ id: "e1", name: "Team 1" }],
  dienstarten: [{ id: "T", name: "Tag", start: "06:00", ende: "18:00" }],
  personen: [person("l1", "leitung"), person("p1", "planer"), person("s1", "subplaner"), person("a1", "mitarbeiter"),
    person("a2", "mitarbeiter"), person("r1", "betriebsrat"), person("x1", "mitarbeiter", { status: "inaktiv" })],
  objekte: [{ id: "o1", name: "Objekt Nord", posten: [{ id: "po1", name: "Tor" }] }, { id: "o2", name: "Objekt Süd", posten: [{ id: "po2", name: "Halle" }] }],
  postenPlan: Object.fromEntries(["l1", "p1", "s1", "a1", "r1", "x1"].map((p) => [`${p}|${HEUTE}`, "po1"]).concat([[`a2|${HEUTE}`, "po2"], [`a1|${GESTERN}`, "po1"]])),
  wachbuch: {},
  einstellungen: { branchenmodule: { wachbuch: { an: true, mitbestimmung: { ...MITBEST } } } },
  abweichungen: {}, abwesenheiten: [], anfragen: [], nachrichten: [], erfassung: {}, einstempeln: {},
  ...extra,
});
const fremderBetrieb = () => ({ ...betrieb(), id: "m2", name: "Wache Süd",
  objekte: [{ id: "o9", name: "Objekt Fremd", posten: [{ id: "po9", name: "Pforte" }] }],
  postenPlan: { [`a1|${HEUTE}`]: "po9" } });
const eintrag = (extra = {}) => ({ datum: HEUTE, uhrzeit: "08:15", objektId: "o1", art: "kontrollgang", text: "Rundgang ohne Befund (synthetisch)", ...extra });
const AK = (personId, rolle, demo = false) => ({ personId, rolle, demo });
const O = (extra = {}) => ({ jetzt: "2026-11-30T10:00:00.000Z", id: "wb-servererzeugt1", heute: HEUTE, liste: BRANCHENMODULE, ...extra });

/* ============================== A  Kern ============================== */
describe("A  Kern: wachbuchAnhaengen", () => {
  it("Rollen: Leitung, Planung, Beschäftigte — nie Schichtverantwortung, Betriebsrat, Kundenrolle, Betreiber, Demo", () => {
    expect([...WACHBUCH_EINTRAG_ROLLEN].sort()).toEqual(["leitung", "mitarbeiter", "planer"]);
    for (const r of ["leitung", "planer", "mitarbeiter"]) expect(wachbuchEintragRolle(r), r).toBe(true);
    for (const r of ["subplaner", "betriebsrat", "kunde", "betreiber", "", undefined, null, "gast"]) expect(wachbuchEintragRolle(r), String(r)).toBe(false);
    for (const r of ["leitung", "planer", "mitarbeiter"]) expect(wachbuchEintragRolle(r, { demo: true }), `${r} demo`).toBe(false);
  });
  it("Beschäftigte mit Posten am Tag: angehängt, vonId und erfasst vom Server, keine Einheit", () => {
    const r = wachbuchAnhaengen(betrieb(), AK("a1", "mitarbeiter"), eintrag(), O());
    expect(r.status, JSON.stringify(r)).toBeUndefined();
    expect(r.eintrag).toEqual({ id: "wb-servererzeugt1", ...eintrag(), vonId: "a1", erfasst: "2026-11-30T10:00:00.000Z" });
    expect(r.schluessel).toBe(`wb-servererzeugt1|${HEUTE}`);
    expect(r.mandant.wachbuch[r.schluessel]).toEqual(r.eintrag);
    expect("einheitId" in r.eintrag).toBe(false);
  });
  it("Verfasser-, Zeit- und Einheitsfälschung im Rumpf: 400, nie übernommen", () => {
    for (const f of [{ vonId: "l1" }, { erfasst: "1999-01-01T00:00:00.000Z" }, { einheitId: "e1" }]) {
      const r = wachbuchAnhaengen(betrieb(), AK("a1", "mitarbeiter"), eintrag(f), O());
      expect([r.status, r.code], JSON.stringify(f)).toEqual([400, WB.SERVERFELD]);
    }
    expect(wachbuchAnhaengen(betrieb(), AK("a1", "mitarbeiter"), eintrag({ mandantId: "m2" }), O()).status).toBe(400);
  });
  it("Posten-Bindung: nicht eingeteilt (anderes Objekt, anderer Tag, ohne Plan) → 403, auch für Leitung und Planung", () => {
    for (const [p, r, o] of [["a2", "mitarbeiter", "o1"], ["l1", "leitung", "o2"], ["p1", "planer", "o2"]])
      expect(wachbuchAnhaengen(betrieb(), AK(p, r), eintrag({ objektId: o }), O()).code, `${p} ${o}`).toBe(WB.POSTEN);
    expect(wachbuchAnhaengen(betrieb(), AK("l1", "leitung"), eintrag({ datum: GESTERN }), O()).code).toBe(WB.POSTEN);
    const ohne = betrieb({ postenPlan: {} });
    expect(wachbuchAnhaengen(ohne, AK("a1", "mitarbeiter"), eintrag(), O()).code).toBe(WB.POSTEN);
  });
  it("Posten im selben Aufruf mitgeschickt zählt nicht (nur der gespeicherte Plan)", () => {
    const r = wachbuchAnhaengen(betrieb(), AK("a2", "mitarbeiter"), { ...eintrag(), postenPlan: { [`a2|${HEUTE}`]: "po1" } }, O());
    expect(r.status).toBe(400);
  });
  it("Tag: heute und gestern; Zukunft und älter → 422", () => {
    expect(wachbuchAnhaengen(betrieb(), AK("a1", "mitarbeiter"), eintrag({ datum: GESTERN }), O()).status).toBeUndefined();
    for (const d of [tagePlus(HEUTE, 1), tagePlus(HEUTE, -2), "2026-13-01", "", 5])
      expect(wachbuchAnhaengen(betrieb(), AK("a1", "mitarbeiter"), eintrag({ datum: d }), O()).status, String(d)).toBe(422);
  });
  it("Modul: aus, ohne Mitbestimmungsgrundlage, Paket nicht gebucht, Registry „geplant“ → 403", () => {
    const aus = betrieb({ einstellungen: { branchenmodule: { wachbuch: { an: false, mitbestimmung: MITBEST } } } });
    const ohneMb = betrieb({ einstellungen: { branchenmodule: { wachbuch: { an: true } } } });
    const leereGrundlage = betrieb({ einstellungen: { branchenmodule: { wachbuch: { an: true, mitbestimmung: { ...MITBEST, grundlage: "  " } } } } });
    const ohnePaket = betrieb({ pakete: ["pflege"] });
    for (const m of [aus, ohneMb, leereGrundlage, ohnePaket])
      expect(wachbuchAnhaengen(m, AK("l1", "leitung"), eintrag(), O()).code).toBe(WB.MODUL);
    const geplant = BRANCHENMODULE.map((x) => (x.id === "wachbuch" ? { ...x, status: "geplant" } : x));
    expect(wachbuchAnhaengen(betrieb(), AK("l1", "leitung"), eintrag(), O({ liste: geplant })).code).toBe(WB.MODUL);
  });
  it("Person: inaktiv oder fremd → 403; Text zu lang, Art/Objekt unbekannt, Uhrzeit falsch → 422", () => {
    expect(wachbuchAnhaengen(betrieb(), AK("x1", "mitarbeiter"), eintrag(), O()).code).toBe(WB.PERSON);
    expect(wachbuchAnhaengen(betrieb(), AK("zz", "mitarbeiter"), eintrag(), O()).code).toBe(WB.PERSON);
    for (const f of [{ text: "x".repeat(1001) }, { text: "   " }, { art: "sonstwas" }, { objektId: "o9" }, { uhrzeit: "25:00" }])
      expect(wachbuchAnhaengen(betrieb(), AK("a1", "mitarbeiter"), eintrag(f), O()).status, JSON.stringify(f).slice(0, 40)).toBe(422);
    expect(wachbuchAnhaengen(betrieb(), AK("a1", "mitarbeiter"), eintrag({ id: "frei-gewaehlt" }), O()).status).toBe(400);
  });
  it("Gespeicherte Einträge bleiben byte-gleich; Wiederholung derselben Kennung", () => {
    const m = betrieb();
    const r1 = wachbuchAnhaengen(m, AK("a1", "mitarbeiter"), eintrag({ id: "wb-abcdef01" }), O());
    const vorher = kopie(r1.mandant.wachbuch);
    const r2 = wachbuchAnhaengen(r1.mandant, AK("l1", "leitung"), eintrag({ id: "wb-abcdef02", text: "Übergabe (synthetisch)", art: "uebergabe" }), O());
    for (const [k, v] of Object.entries(vorher)) expect(JSON.stringify(r2.mandant.wachbuch[k])).toBe(JSON.stringify(v));
    const gleich = wachbuchAnhaengen(r2.mandant, AK("a1", "mitarbeiter"), eintrag({ id: "wb-abcdef01" }), O({ jetzt: "2026-11-30T11:00:00.000Z" }));
    expect(gleich.wiederholt).toBe(true);
    expect(gleich.eintrag.erfasst).toBe("2026-11-30T10:00:00.000Z");
    expect(gleich.eintrag.id).toBe(r1.eintrag.id);
    /* W13 L / W14 L-1 (2026-12-03): Die Kennung vergibt immer der Server; die Wunschkennung des Clients ist nur Idempotenzschlüssel
       (abgeleitet aus Person und Wunsch). Sie kommt nie zurück — an Kennung und Schlüssel ist nicht abzulesen, ob sie vergeben war. */
    expect(r1.eintrag.id).toBe(wachbuchKennungAus("wb-abcdef01", "a1"));
    expect(r1.eintrag.id).not.toBe("wb-abcdef01");
    for (const [wer, rumpf] of [[AK("a1", "mitarbeiter"), eintrag({ id: "wb-abcdef01", text: "anders" })], [AK("p1", "planer"), eintrag({ id: "wb-abcdef01" })]]) {
      const r = wachbuchAnhaengen(r2.mandant, wer, rumpf, O({ id: "wb-servererzeugt2" }));
      expect(r.status, JSON.stringify(r)).toBeUndefined();
      expect(r.wiederholt).toBe(false);
      expect(r.eintrag.id).not.toBe("wb-abcdef01");
      expect(r.schluessel.startsWith("wb-abcdef01|")).toBe(false);
      expect(JSON.stringify(r.mandant.wachbuch[`${r1.eintrag.id}|${HEUTE}`])).toBe(JSON.stringify(r2.mandant.wachbuch[`${r1.eintrag.id}|${HEUTE}`]));
    }
  });
  it("W14 L-1: freie und von einer anderen Person genutzte Wunschkennung ergeben dieselbe Antwort", () => {
    const leer = betrieb();
    const belegt = wachbuchAnhaengen(betrieb(), AK("a1", "mitarbeiter"), eintrag({ id: "wb-wunsch0001", uhrzeit: "06:00" }), O()).mandant;
    const a = wachbuchAnhaengen(leer, AK("l1", "leitung"), eintrag({ id: "wb-wunsch0001" }), O({ id: "wb-servererzeugt2" }));
    const b = wachbuchAnhaengen(belegt, AK("l1", "leitung"), eintrag({ id: "wb-wunsch0001" }), O({ id: "wb-servererzeugt2" }));
    expect(a.status).toBeUndefined();
    expect(b.status).toBeUndefined();
    expect({ ...b, mandant: undefined }).toEqual({ ...a, mandant: undefined });
  });
  it("Nachtrag nur zu einem Eintrag, den die Rolle sieht (Beschäftigte: eigene)", () => {
    const rl = wachbuchAnhaengen(betrieb(), AK("l1", "leitung"), eintrag({ id: "wb-leitung01" }), O({ id: "wb-serverleitung1" }));
    const re = wachbuchAnhaengen(rl.mandant, AK("a1", "mitarbeiter"), eintrag({ id: "wb-eigener01" }), O({ id: "wb-servereigen01" }));
    const m = re.mandant;
    const fremd = wachbuchAnhaengen(m, AK("a1", "mitarbeiter"), eintrag({ id: "wb-nachtrag1", nachtragZu: rl.eintrag.id, text: "Nachtrag" }), O());
    expect([fremd.status, fremd.grund]).toEqual([422, expect.stringMatching(/unbekannt/)]);
    expect(wachbuchAnhaengen(m, AK("a1", "mitarbeiter"), eintrag({ id: "wb-nachtrag2", nachtragZu: re.eintrag.id, text: "Nachtrag" }), O()).status).toBeUndefined();
    expect(wachbuchAnhaengen(m, AK("l1", "leitung"), eintrag({ id: "wb-nachtrag3", nachtragZu: re.eintrag.id, text: "Nachtrag" }), O()).status).toBeUndefined();
  });
});

/* ============================== B  HTTP ============================== */
describe("B  HTTP: POST /api/wachbuch", () => {
  const WIRT = "127.0.0.1:3000", R = "wb1-raum";
  let wurzel, laden, daten, sitzungAnlegen, B, nr = 0;
  const anfrage = async (pfad, { methode = "POST", rumpf, roh, token } = {}) => {
    nr += 1;
    vi.setSystemTime(FEST + nr * 1000);   // fortschreitend, aber fest: jede Anfrage eine Sekunde später, nie über den Tag hinaus
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.73.${Math.floor(nr / 250) % 250}.${nr % 250}`, "content-type": "application/json" };
    if (token) kopf.authorization = `Bearer ${token}`;
    const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf, ...(methode === "GET" ? {} : { body: roh ?? JSON.stringify(rumpf || {}) }) }), {});
    let d = {}; try { d = await a.json(); } catch { /* leer */ }
    return { status: a.status, ...d };
  };
  const tok = async (pid, rolle, extra = {}) => (await sitzungAnlegen({ bestand: R, name: pid || "x", rolle, person: pid, betrieb: 0, mandantId: "m1", einheit: null, ...extra },
    60 * 60 * 1000)).token;
  const wb = async (pid, rolle, rumpf, extra) => anfrage("/api/wachbuch", { token: await tok(pid, rolle, extra), rumpf });
  const gespeichert = async (i = 0) => (await B.bestandLesen(laden(), R)).bestand.mandanten[i];
  const zuruecksetzen = (mandanten = [betrieb()]) => B.bestandSchreiben(laden(), R, { version: 9, stand: 1, mandanten }, { durch: "Pruefung" });
  const spurZeilen = async () => {
    const { getStore } = await import("../server/lib/ablage.mjs");
    const spur = getStore({ name: "centric-spur" });
    const aus = [];
    for (const b of (await spur.list({})).blobs) aus.push(await spur.get(b.key, { type: "json" }));
    return aus.filter((z) => z && typeof z.zusatz === "string" && z.zusatz.startsWith("Wachbuch"));
  };

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-wb1-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    daten = (await import("../server/funktionen/daten.mjs")).default;
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
    B = await import("../server/lib/bestand.mjs");
  }, 60000);
  afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); vi.useRealTimers(); });

  it("Beschäftigte, Leitung, Planung mit Posten am Tag: 200, Antwort = gespeicherter Eintrag mit Serverfeldern", async () => {
    await zuruecksetzen();
    for (const [pid, rolle] of [["a1", "mitarbeiter"], ["l1", "leitung"], ["p1", "planer"]]) {
      const vor = Date.now();
      const r = await wb(pid, rolle, eintrag({ text: `Rundgang ${pid} (synthetisch)` }));
      const nach = Date.now();
      expect(r.status, JSON.stringify(r)).toBe(200);
      expect(r.eintrag.vonId).toBe(pid);
      const t = Date.parse(r.eintrag.erfasst);
      expect(t >= vor && t <= nach, r.eintrag.erfasst).toBe(true);
      expect(r.eintrag.erfasst.slice(0, 10)).toBe("2026-12-02");
      expect(r.eintrag.id).toMatch(/^wb-[A-Za-z0-9_-]{12}$/);
      expect((await gespeichert()).wachbuch[r.schluessel]).toEqual(r.eintrag);
    }
    expect(Object.keys((await gespeichert()).wachbuch)).toHaveLength(3);
  });
  it("Schichtverantwortung, Betriebsrat (beide eingeteilt), Kundenrolle, Demo-Leitung: 403; Betreiber: 401/403; nichts gespeichert", async () => {
    await zuruecksetzen();
    for (const [pid, rolle] of [["s1", "subplaner"], ["r1", "betriebsrat"]]) {
      const r = await wb(pid, rolle, eintrag());
      expect([r.status, r.code], rolle).toEqual([403, WB.ROLLE]);
    }
    expect((await wb(null, "kunde", eintrag())).status).toBe(403);
    expect((await wb("l1", "leitung", eintrag(), { demo: true })).status).toBe(403);
    const bt = (await sitzungAnlegen({ bestand: R, name: "bt", rolle: "betreiber", person: null, betrieb: 0 }, 60 * 60 * 1000)).token;
    expect([401, 403]).toContain((await anfrage("/api/wachbuch", { token: bt, rumpf: eintrag() })).status);
    expect((await anfrage("/api/wachbuch", { rumpf: eintrag() })).status).toBe(401);
    expect((await gespeichert()).wachbuch).toEqual({});
  });
  it("Nicht eingeteilt (anderes Objekt): 403 für Beschäftigte, Leitung, Planung", async () => {
    await zuruecksetzen();
    for (const [pid, rolle, o] of [["a2", "mitarbeiter", "o1"], ["l1", "leitung", "o2"], ["p1", "planer", "o2"]])
      expect((await wb(pid, rolle, eintrag({ objektId: o }))).code, pid).toBe(WB.POSTEN);
    expect((await gespeichert()).wachbuch).toEqual({});
  });
  it("Zeit- und Verfasserfälschung im Rumpf: 400, nichts gespeichert", async () => {
    await zuruecksetzen();
    for (const f of [{ vonId: "l1" }, { erfasst: "2020-01-01T00:00:00.000Z" }, { einheitId: "e1" }, { vonId: "a1", erfasst: "2099-01-01T00:00:00.000Z" }])
      expect((await wb("a1", "mitarbeiter", eintrag(f))).code, JSON.stringify(f)).toBe(WB.SERVERFELD);
    expect((await wb("a1", "mitarbeiter", eintrag({ personId: "l1" }))).status).toBe(400);
    expect((await gespeichert()).wachbuch).toEqual({});
  });
  it("Überlänge: Text über 1000 Zeichen 422, Rumpf über 8 KB 413, kaputtes JSON 400", async () => {
    await zuruecksetzen();
    expect((await wb("a1", "mitarbeiter", eintrag({ text: "x".repeat(1001) }))).status).toBe(422);
    const gross = await wb("a1", "mitarbeiter", eintrag({ text: "x".repeat(WACHBUCH_RUMPF_MAX) }));
    expect([gross.status, gross.code]).toEqual([413, WB.GROESSE]);
    expect((await anfrage("/api/wachbuch", { token: await tok("a1", "mitarbeiter"), roh: "{kaputt" })).status).toBe(400);
    expect((await gespeichert()).wachbuch).toEqual({});
  });
  it("Modul aus und ohne Mitbestimmungsgrundlage: 403 für jede eintragende Rolle", async () => {
    for (const e of [{ an: false, mitbestimmung: MITBEST }, { an: true }]) {
      await zuruecksetzen([betrieb({ einstellungen: { branchenmodule: { wachbuch: e } } })]);
      for (const [pid, rolle] of [["a1", "mitarbeiter"], ["l1", "leitung"], ["p1", "planer"]])
        expect((await wb(pid, rolle, eintrag())).code, `${pid} ${JSON.stringify(e)}`).toBe(WB.MODUL);
      expect((await gespeichert()).wachbuch).toEqual({});
    }
  });
  it("Mandantentrennung: Sitzung im zweiten Betrieb schreibt nur dort; Objekt eines anderen Betriebs ist unbekannt", async () => {
    await zuruecksetzen([betrieb(), fremderBetrieb()]);
    const t2 = await tok("a1", "mitarbeiter", { betrieb: 1, mandantId: "m2" });
    expect((await anfrage("/api/wachbuch", { token: t2, rumpf: eintrag({ objektId: "o1" }) })).status).toBe(422);
    const ok = await anfrage("/api/wachbuch", { token: t2, rumpf: eintrag({ objektId: "o9" }) });
    expect(ok.status, JSON.stringify(ok)).toBe(200);
    expect(Object.keys((await gespeichert(1)).wachbuch)).toEqual([ok.schluessel]);
    expect((await gespeichert(0)).wachbuch).toEqual({});
    expect((await wb("a1", "mitarbeiter", eintrag({ objektId: "o9" }))).status).toBe(422);
    expect((await gespeichert(0)).wachbuch).toEqual({});
  });
  it("Nebenläufigkeit: zwei gleichzeitige Anhänge gehen beide durch; dieselbe Kennung gleichzeitig wird einmal gespeichert", async () => {
    await zuruecksetzen();
    const [ta, tl] = [await tok("a1", "mitarbeiter"), await tok("l1", "leitung")];
    const erg = await Promise.all([ta, tl].map((token, i) => anfrage("/api/wachbuch", { token, rumpf: eintrag({ uhrzeit: `0${i + 1}:00` }) })));
    expect(erg.map((x) => x.status)).toEqual([200, 200]);
    expect(Object.keys((await gespeichert()).wachbuch).sort()).toEqual(erg.map((x) => x.schluessel).sort());
    const doppelt = await Promise.all([1, 2].map(() => anfrage("/api/wachbuch", { token: ta, rumpf: eintrag({ id: "wb-doppelt001" }) })));
    expect(doppelt.map((x) => x.status)).toEqual([200, 200]);
    expect(doppelt.filter((x) => x.wiederholt === true)).toHaveLength(1);
    expect(Object.keys((await gespeichert()).wachbuch)).toHaveLength(3);
    /* Fremde Person, vergebene Kennung: kein 409 (Existenzorakel), sondern ein neuer Eintrag unter Serverkennung. */
    const fremd = await anfrage("/api/wachbuch", { token: tl, rumpf: eintrag({ id: "wb-doppelt001" }) });
    const neuFrei = await anfrage("/api/wachbuch", { token: tl, rumpf: eintrag({ id: "wb-frei0000001", uhrzeit: "05:00" }) });
    expect(fremd.status).toBe(200);
    expect(fremd.wiederholt).toBeUndefined();
    expect(Object.keys(fremd).sort()).toEqual(Object.keys(neuFrei).sort());
    expect(fremd.schluessel.startsWith("wb-doppelt001|")).toBe(false);
    expect(Object.keys((await gespeichert()).wachbuch)).toHaveLength(5);
  });
  it("Nur anhängen: Bestehende Einträge bleiben byte-gleich; der Ausnahmeweg ist nicht dieser Weg", async () => {
    await zuruecksetzen();
    const r1 = await wb("a1", "mitarbeiter", eintrag({ id: "wb-erster0001" }));
    const vorher = JSON.stringify((await gespeichert()).wachbuch[r1.schluessel]);
    await wb("l1", "leitung", eintrag({ id: "wb-zweiter001", nachtragZu: r1.eintrag.id, text: "Nachtrag (synthetisch)" }));
    expect(JSON.stringify((await gespeichert()).wachbuch[r1.schluessel])).toBe(vorher);
    expect((await wb("a1", "mitarbeiter", { ...eintrag({ id: "wb-erster0001" }), moduldatenAusnahme: { modul: "wachbuch", art: "loeschung" } })).status).toBe(400);
    expect(Object.keys((await gespeichert()).wachbuch)).toHaveLength(2);
  });
  it("Protokoll: Kennung und Rolle bzw. Absagecode — kein Text, keine Uhrzeit, kein Objekt", async () => {
    await zuruecksetzen();
    const vorher = (await spurZeilen()).length;
    const r = await wb("a1", "mitarbeiter", eintrag({ text: "GEHEIMTEXT-SYNTH", uhrzeit: "07:43" }));
    await wb("a2", "mitarbeiter", eintrag({ text: "GEHEIMTEXT-SYNTH" }));
    const z = (await spurZeilen()).slice(vorher);
    expect(z.map((x) => x.zusatz)).toEqual(expect.arrayContaining([`Wachbuch ${r.eintrag.id}: angehängt · Rolle mitarbeiter`, `Wachbuch: ${WB.POSTEN}`]));
    for (const x of z) expect(JSON.stringify(x)).not.toMatch(/GEHEIMTEXT|07:43|o1\b|Objekt Nord/);
  });
});
