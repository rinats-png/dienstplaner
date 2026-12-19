/* ==========================================================================
   WP-23 OPTION C — Entwürfe verlassen den Server nie in der Sicht dieser Rollen

   Beschäftigte: jeder Weg, auf dem eine Einteilung eines Entwurfstags (nach heute, Monat nicht
   freigegeben) hinausginge, ist zu — Bestand (Plan, Posten, Bereiche, Tageszuordnung, Vergabe einer
   Ausschreibung, Sondereinsatz, Mitteilungen), Kalender-Feed, vom Server gerechneter Dienst.
   Betriebsrat: bis zur Rechtsentscheidung „Betriebsratsrechte“ sieht er den Plan wie bisher
   (BR_ENTWURF_VERBERGEN = false). Mit der Konstante wirkt dieselbe Regel in Sicht, Kalender-Feed und
   Auswertung — hier mit dem Parameter für Prüfungen belegt.
   Die Altrolle „kunde“ plant selbst (Vollschreibweg) und sieht den Entwurf.
   Feste Uhr; die Monate liegen ohnehin weit in der Zukunft (2099) bzw. Vergangenheit (2020).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { betriebSicht, bestandSicht } from "../server/lib/sicht.mjs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { entwurfVerbergenFuer, BR_ENTWURF_VERBERGEN } from "../server/lib/planfreigabe.mjs";
import { feedTermine } from "../server/lib/kalenderfeed.mjs";
import { betriebsratAuswertung } from "../server/lib/br-auswertung.mjs";

const HEUTE = "2026-12-12";
const ENTW = "2099-05", FREI = "2099-06";
const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const betrieb = () => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
  personen: [person("a1"), person("b1"), person("r1", "betriebsrat"), person("p1", "planer"), person("l1", "leitung")],
  abweichungen: { [`a1|${ENTW}-10`]: "F", [`b1|${ENTW}-11`]: "F", [`a1|${FREI}-10`]: "F", "a1|2020-03-10": "F" },
  freigaben: { [FREI]: { stand: 1 } }, einstellungen: { planFreigabePflicht: true },
  einsatzbereiche: { [`a1|${ENTW}-10`]: "e1", [`b1|${ENTW}-11`]: "e1", [`a1|${FREI}-10`]: "e1" },
  ausschreibungen: [
    { id: "as-e", datum: `${ENTW}-12`, dienstId: "F", status: "vergeben", bewerbungen: [], vergebenAn: "a1", vergebenZeit: "MK-VERG-ENTW" },
    { id: "as-f", datum: `${FREI}-12`, dienstId: "F", status: "vergeben", bewerbungen: [], vergebenAn: "a1", vergebenZeit: "MK-VERG-FREI" }],
  sondereinsaetze: [
    { id: "se-e", datum: `${ENTW}-13`, name: "Sonder", zugeteilt: [{ personId: "a1" }] },
    { id: "se-f", datum: `${FREI}-13`, name: "Sonder", zugeteilt: [{ personId: "a1" }] }],
  unterschreitungen: [{ id: "u-e", datum: `${ENTW}-14`, dienstId: "F", grund: "MK-UNTER-ENTW" }, { id: "u-f", datum: `${FREI}-14`, dienstId: "F", grund: "MK-UNTER-FREI" }],
  aenderungen: [{ id: "c-e", personId: "a1", datum: `${ENTW}-10`, von: "-", nach: "F", zeit: "x", regelstand: 1, vorlauf: 9 },
    { id: "c-f", personId: "a1", datum: `${FREI}-10`, von: "-", nach: "F", zeit: "x", regelstand: 1, vorlauf: 9 }],
  nachrichten: [
    { id: "n-e", personId: "a1", art: "planGeaendert", titel: "MK-NACHR-ENTW", text: "t", tag: `${ENTW}-10` },
    { id: "n-f", personId: "a1", art: "planGeaendert", titel: "MK-NACHR-FREI", text: "t", tag: `${FREI}-10` },
    { id: "n-o", personId: "a1", art: "info", titel: "MK-NACHR-OHNE", text: "t" }],
  abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [] });
const roh = (m = betrieb()) => ({ version: 9, mandanten: [m] });
const sitz = (rolle, person) => ({ rolle, person, betrieb: 0 });
const maSicht = (m) => bestandFuerRolle(roh(m), sitz("mitarbeiter", "a1")).mandanten[0];
const text = (x) => JSON.stringify(x);
const brSicht = (m, verbergen) => bestandSicht(roh(m), sitz("betriebsrat", "r1"), m, { betriebsratEntwurfVerbergen: verbergen }).mandanten[0];

beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); });
afterAll(() => { vi.useRealTimers(); });
beforeEach(() => { vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`)); });

describe("Beschäftigte: kein Weg zum Entwurf in der Bestandsantwort", () => {
  it("Tageszuordnung (einsatzbereiche): Entwurfstag fehlt, freigegebener Monat bleibt", () => {
    expect(Object.keys(maSicht(betrieb()).einsatzbereiche)).toEqual([`a1|${FREI}-10`]);
  });
  it("Ausschreibung: Vergabe am Entwurfstag auch an die eigene Person nicht, im freigegebenen Monat schon", () => {
    const a = maSicht(betrieb()).ausschreibungen;
    expect(a.find((x) => x.id === "as-e")).toMatchObject({ vergebenAn: null, vergebenZeit: null });
    expect(a.find((x) => x.id === "as-f")).toMatchObject({ vergebenAn: "a1", vergebenZeit: "MK-VERG-FREI" });
  });
  it("Sondereinsatz: nur der im freigegebenen Monat", () => {
    expect(maSicht(betrieb()).sondereinsaetze.map((s) => s.id)).toEqual(["se-f"]);
  });
  it("Mitteilungen: eine zum Entwurfstag geht nicht in die Sicht, die übrigen schon", () => {
    expect(maSicht(betrieb()).nachrichten.map((n) => n.id)).toEqual(["n-f", "n-o"]);
  });
  it("Filter aus (Betrieb ohne Freigabe, ohne Pflicht): alles wie bisher", () => {
    const m = betrieb(); m.freigaben = {}; m.einstellungen = {};
    const s = maSicht(m);
    expect(Object.keys(s.einsatzbereiche)).toHaveLength(2);   // die eigenen
    expect(s.nachrichten).toHaveLength(3);
    expect(s.sondereinsaetze).toHaveLength(2);
    expect(s.ausschreibungen[0].vergebenAn).toBe("a1");
  });
  it("Planung, Leitung und die Altrolle „kunde“ planen selbst und sehen alles", () => {
    for (const [rolle, pid] of [["planer", "p1"], ["leitung", "l1"], ["kunde", "l1"]]) {
      const s = bestandFuerRolle(roh(), sitz(rolle, pid)).mandanten[0];
      expect(Object.keys(s.einsatzbereiche), rolle).toHaveLength(3);
      expect(s.sondereinsaetze, rolle).toHaveLength(2);
      expect(s.ausschreibungen[0].vergebenAn, rolle).toBe("a1");
      expect(s.sichtEntwuerfe, rolle).toBeUndefined();
    }
  });
  it("die Eingabe bleibt unverändert", () => {
    const m = betrieb(); const vorher = text(m);
    maSicht(m);
    expect(text(m)).toBe(vorher);
  });
});

describe("Kalender-Feed der Beschäftigten", () => {
  it("am Entwurfstag nur der Hinweis, nie der Dienst; der freigegebene Monat mit Dienst", () => {
    const m = betrieb();
    m.abweichungen = { [`a1|${ENTW}-10`]: "F", [`a1|${FREI}-10`]: "F" };
    const t = feedTermine(m, "a1", `${ENTW}-08`, 60);
    expect(t.filter((x) => x.datum.startsWith(ENTW)).map((x) => x.titel)).toEqual(["Plan noch nicht veröffentlicht"]);   // einmal je Monat, am ersten verborgenen Tag
    expect(t.some((x) => x.datum === `${FREI}-10` && x.titel === "Früh")).toBe(true);
  });
});

describe("Betriebsrat: bis zur Rechtsentscheidung wie bisher, mit BR_ENTWURF_VERBERGEN dieselbe Regel", () => {
  it("die Konstante ist aus (Rechtsfrage offen) und die Entscheidung folgt ihr", () => {
    expect(BR_ENTWURF_VERBERGEN).toBe(false);
    const m = betrieb();
    expect(entwurfVerbergenFuer(m, "betriebsrat")).toBe(false);
    expect(entwurfVerbergenFuer(m, "betriebsrat", true)).toBe(true);
    expect(entwurfVerbergenFuer(m, "mitarbeiter")).toBe(true);
    for (const r of ["planer", "leitung", "subplaner", "kunde", "betreiber", undefined]) expect(entwurfVerbergenFuer(m, r, true), String(r)).toBe(false);
    m.freigaben = {}; m.einstellungen = {};
    expect(entwurfVerbergenFuer(m, "betriebsrat", true)).toBe(false);
    /* Betriebsbezogenes Opt-in (19.12.2026, § 6.4 br-rechte=JA): nur genau boolean true, Standard bleibt false. */
    const opt = betrieb();
    opt.einstellungen = { ...opt.einstellungen, brEntwurfVerbergen: true };
    expect(entwurfVerbergenFuer(opt, "betriebsrat")).toBe(true);
    expect(entwurfVerbergenFuer(opt, "betriebsrat", false)).toBe(true);
    for (const r of ["planer", "leitung", "subplaner", "kunde", "betreiber", undefined]) expect(entwurfVerbergenFuer(opt, r), String(r)).toBe(false);
    for (const w of [false, "true", 1, null]) {
      const x = betrieb();
      x.einstellungen = { ...x.einstellungen, brEntwurfVerbergen: w };
      expect(entwurfVerbergenFuer(x, "betriebsrat"), String(w)).toBe(false);
    }
    const sOpt = bestandSicht({ version: 9, stand: 1, mandanten: [opt] }, { rolle: "betriebsrat", person: "r1" }, opt).mandanten[0];
    expect(sOpt.sichtEntwuerfe).toBeTruthy();
    expect(Object.keys(sOpt.abweichungen)).not.toContain(`a1|${ENTW}-10`);
  });
  it("aus: der Betriebsrat sieht Plan, Tageszuordnung, Unterdeckung und Planänderungen ganz", () => {
    const s = brSicht(betrieb(), false);
    expect(Object.keys(s.abweichungen)).toHaveLength(4);
    expect(Object.keys(s.einsatzbereiche)).toHaveLength(3);
    expect(s.unterschreitungen).toHaveLength(2);
    expect(s.aenderungen).toHaveLength(2);
    expect(s.sichtEntwuerfe).toBeUndefined();
  });
  it("an: Plan, Tageszuordnung, Unterdeckung, Planänderungen und Vergabe ohne Entwurfstage, mit Marke für die Oberfläche", () => {
    const s = brSicht(betrieb(), true);
    expect(Object.keys(s.abweichungen).sort()).toEqual([`a1|${FREI}-10`, "a1|2020-03-10"].sort());
    expect(Object.keys(s.einsatzbereiche)).toEqual([`a1|${FREI}-10`]);
    expect(s.unterschreitungen.map((u) => u.id)).toEqual(["u-f"]);
    expect(s.aenderungen.map((c) => c.id)).toEqual(["c-f"]);
    expect(s.ausschreibungen.find((x) => x.id === "as-e")).toMatchObject({ vergebenAn: null, vergebenZeit: null });
    expect(s.ausschreibungen.find((x) => x.id === "as-f").vergebenAn).toBe("a1");
    expect(s.sichtEntwuerfe).toEqual({ heute: HEUTE });
    expect(text(s)).not.toContain("MK-UNTER-ENTW");
  });
  it("an: Kalender-Feed einer Person mit Betriebsratsrolle zeigt nur den Hinweis", () => {
    const m = betrieb();
    m.personen = m.personen.map((p) => (p.id === "r1" ? { ...p, zugehoerigkeit: person("r1").zugehoerigkeit } : p));
    m.abweichungen = { [`r1|${ENTW}-10`]: "F" };
    const titel = (v) => feedTermine(m, "r1", `${ENTW}-08`, 5, v).filter((x) => x.datum.startsWith(ENTW)).map((x) => x.titel);
    expect(titel(false)).toEqual(["Früh"]);
    expect(titel(true)).toEqual(["Plan noch nicht veröffentlicht"]);
  });
  it("an: die Auswertung zählt keinen Entwurfstag (Dienste und Personen im Entwurfsmonat fehlen)", () => {
    const m = betrieb();
    m.personen = [...Array.from({ length: 8 }, (_, i) => person(`x${i}`)), person("r1", "betriebsrat")];
    m.abweichungen = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`x${i}|2027-02-10`, "F"]));
    m.freigaben = { "2027-03": { stand: 1 } };
    const zeile = (a) => a.zeilen.find((z) => z.monat === "2027-02" && z.einheitId === null);
    vi.setSystemTime(new Date("2027-01-20T10:00:00Z"));
    const offen = betriebsratAuswertung(m, "2027-01-20", false);
    const zu = betriebsratAuswertung(m, "2027-01-20", true);
    expect(zeile(offen).dienste).toBeGreaterThanOrEqual(8);
    expect(zeile(zu)?.dienste ?? 0).toBe(0);
  });
});

describe("GET /api/bestand über den Handler", () => {
  const WIRT = "127.0.0.1:3000", R = "wp23c-raum";
  let wurzel, daten, sitzungAnlegen, laden, B, nr = 0;
  const anfrage = async (token) => {
    nr += 1;
    const a = await daten(new Request(`http://${WIRT}/api/bestand`, { headers: { host: WIRT, origin: `http://${WIRT}`,
      "x-forwarded-for": `10.24.${Math.floor(nr / 250)}.${nr % 250}`, authorization: `Bearer ${token}` } }), {});
    return a.json();
  };
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-wp23c-"));
    process.env.CENTRIC_DATEN = wurzel; process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    daten = (await import("../server/funktionen/daten.mjs")).default;
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
    B = await import("../server/lib/bestand.mjs");
    await B.bestandSchreiben(laden(), R, roh(), { durch: "Pruefung" });
  }, 60000);
  afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });
  const token = async (rolle, pid) => (await sitzungAnlegen({ bestand: R, name: pid, rolle, person: pid, betrieb: 0, mandantId: "m1", einheit: null }, 3600000)).token;

  it("Beschäftigte: ohne Entwurf in Plan, Tageszuordnung, Vergabe, Sondereinsatz, Mitteilung", async () => {
    const d = await anfrage(await token("mitarbeiter", "a1"));
    const m = d.bestand.mandanten[0];
    expect(Object.keys(m.abweichungen).sort()).toEqual([`a1|${FREI}-10`, "a1|2020-03-10"].sort());
    expect(Object.keys(m.einsatzbereiche)).toEqual([`a1|${FREI}-10`]);
    expect(m.sondereinsaetze.map((s) => s.id)).toEqual(["se-f"]);
    expect(m.nachrichten.map((n) => n.id)).toEqual(["n-f", "n-o"]);
    expect(text(m)).not.toContain("MK-VERG-ENTW");
    expect(text(m)).not.toContain("MK-NACHR-ENTW");
    expect(m.sichtEntwuerfe).toEqual({ heute: HEUTE });
  });
  it("Planung: unverändert der ganze Plan", async () => {
    const d = await anfrage(await token("planer", "p1"));
    const m = d.bestand.mandanten[0];
    expect(Object.keys(m.abweichungen)).toHaveLength(4);
    expect(m.nachrichten.length).toBeGreaterThan(0);
  });
});
