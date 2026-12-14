/* ==========================================================================
   W250: Austritt prüfen und protokollieren, Namen in der Rückfrage des Löschlaufs
   A1 Regeln (lib/austritt.mjs): nur geänderte Werte, gültiger Tag, nicht vor Eintritt, Altwerte blockieren nie
   A2 Voll-PUT: 422 AUSTRITT_UNGUELTIG ohne Zeile; Änderung 200 mit alt/neu, Person und handelndem Zugang
   A3 Teilweg: dieselbe Prüfung und dieselbe Zeile
   A4 Betreiber-Lage ohne Inhalt; Auskunft: betroffene Person sieht die Zeile, die handelnde keine fremden Daten
   A5 Löschlauf-Vorschau nennt Namen mit Austritt; Protokoll ohne Namen
   A6 Oberfläche: prüft, fragt bei mehr als 12 Monaten, Rückfrage des Löschlaufs mit Namen
   A7/A8 Die letzte Organisationsleitung ohne Austritt bekommt keinen Austritt (Regel und Voll-PUT, serverseitig)
   Synthetische Daten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { aufbauen } from "./hilfen/szenario.mjs";
import { austrittFehler, letzteLeitungFehler, austrittProtokollZeilen, austrittWeitZurueck, faelligeText, NAMEN_MAX } from "../server/lib/austritt.mjs";
import { spurFuerBetreiber } from "../server/lib/schutz.mjs";
import { protokollZurPerson } from "../server/lib/auskunft.mjs";
import { aktionenPlan } from "../src/app/aktionen/plan.js";

const LIMIT = 180000;
const kopie = (x) => JSON.parse(JSON.stringify(x));
const stand = (...personen) => ({ mandanten: [{ id: "m1", personen }] });
const P = (austritt, eintritt = "2022-01-01", id = "p1") => ({ id, eintritt, austritt });

let Z;
beforeAll(async () => { process.env.CENTRIC_TEILSPEICHERUNG = "true"; Z = await aufbauen("w250"); }, LIMIT);
afterAll(async () => { delete process.env.CENTRIC_TEILSPEICHERUNG; await Z.abbauen(); });
afterEach(() => { vi.unstubAllGlobals(); });

const spur = async (ausgang = "austritt") => {
  const s = Z.ablageSpur();
  const aus = [];
  for (const b of (await s.list({})).blobs) {
    const z = await s.get(b.key, { type: "json" }).catch(() => null);
    for (const r of Array.isArray(z) ? z : z ? [z] : []) aus.push(r);
  }
  return aus.filter((r) => r && r.ausgang === ausgang).sort((a, b) => a.zeit.localeCompare(b.zeit));
};
const lesen = (t) => Z.bearer(Z.daten, "/api/bestand", t);
const speichern = (t, bestand, etag) => Z.bearer(Z.daten, "/api/bestand", t, { methode: "PUT", rumpf: { bestand, etag } });
const gespeichert = async (raum) => (await Z.B.bestandLesenStreng(Z.laden(), raum)).bestand.mandanten[0];

/** Arbeitsbereich mit einer zusätzlichen Person „ziel“. */
async function raum(name, extra = {}) {
  const l = await Z.arbeitsbereich(name, { rolle: "leitung" });
  const mit = await Z.B.bestandLesenStreng(Z.laden(), l.raum);
  const b = kopie(mit.bestand);
  const ich = b.mandanten[0].personen[0];
  b.mandanten[0].personen.push({ ...kopie(ich), id: "ziel", vorname: "Vera", nachname: "Probe", rolle: "mitarbeiter", eintritt: "2022-01-01", austritt: null, ...extra });
  const w = await Z.B.bestandSchreiben(Z.laden(), l.raum, b, { erwarteterStand: mit.stand, durch: "Pruefung" });
  expect(w.ok).toBe(true);
  return l;
}
const mit = (g, austritt) => {
  const b = kopie(g.daten.bestand);
  b.mandanten[0].personen.find((p) => p.id === "ziel").austritt = austritt;
  return b;
};

describe("W250 Regeln", () => {
  it("A1 nur Änderungen zählen; ungültig und vor Eintritt abgewiesen", () => {
    for (const wert of ["2026-02-30", "31.12.2026", "morgen", "2026-1-5", "1900-01-01", 5])
      expect(austrittFehler(stand(P(null)), stand(P(wert))), String(wert)).toMatchObject({ code: "AUSTRITT_UNGUELTIG" });
    expect(austrittFehler(stand(P(null)), stand(P("2021-12-31"))).grund).toContain("vor dem Eintritt");
    expect(austrittFehler(stand(P(null)), stand(P("2022-01-01")))).toBeNull();
    expect(austrittFehler(stand(P("2026-05-01")), stand(P(null)))).toBeNull();
    /* Altwerte: unverändert nie ein Fehler, auch nicht nach geändertem Eintritt; Rücknahme immer möglich. */
    for (const alt of ["irgendwann", "2021-01-01"]) {
      expect(austrittFehler(stand(P(alt)), stand(P(alt, "2023-01-01")))).toBeNull();
      expect(austrittFehler(stand(P(alt)), stand(P(null)))).toBeNull();
    }
    expect(austrittFehler(null, stand(P("x")))).toBeNull();
    expect(austrittProtokollZeilen(stand(P("Vera geht", null)), stand(P("2026-05-01")))).toEqual(
      [{ mandantId: "m1", zusatz: "Austritt ungültig → 2026-05-01 · Person p1" }]);
    expect(austrittProtokollZeilen(stand(P(undefined)), stand(P(null)))).toEqual([]);
    expect(austrittWeitZurueck("2025-12-06", "2026-12-07")).toBe(true);
    expect(austrittWeitZurueck("2025-12-07", "2026-12-07")).toBe(false);
    const viele = Array.from({ length: NAMEN_MAX + 3 }, (_, i) => ({ name: `N${i}`, austritt: "2020-01-02" }));
    expect(faelligeText(viele)).toContain("und 3 weitere");
    expect(faelligeText([])).toBe("");
  });
});

describe("W250 Schreibwege", () => {
  it("A2 Voll-PUT: ungültig 422 ohne Zeile, Änderung mit alt/neu und Zugang", async () => {
    const l = await raum("a2");
    let g = await lesen(l.token);
    for (const wert of ["2021-06-30", "2026-02-30"]) {
      const r = await speichern(l.token, mit(g, wert), g.daten.etag);
      expect(r.status, JSON.stringify(r.daten).slice(0, 200)).toBe(422);
    }
    expect((await gespeichert(l.raum)).personen.find((p) => p.id === "ziel").austritt).toBeNull();
    expect((await spur()).length).toBe(0);
    expect((await speichern(l.token, mit(g, "2026-05-31"), g.daten.etag)).status).toBe(200);
    g = await lesen(l.token);
    expect((await speichern(l.token, mit(g, null), g.daten.etag)).status).toBe(200);
    const z = await spur();
    expect(z.map((x) => x.zusatz)).toEqual(["Austritt keiner → 2026-05-31 · Person ziel", "Austritt 2026-05-31 → keiner · Person ziel"]);
    expect(z[0]).toMatchObject({ art: "schreiben", rolle: "leitung", mandantId: g.daten.bestand.mandanten[0].id });
    expect(z[0].person).toBeTruthy();
    /* Altwert vor dem Eintritt: Speichern anderer Änderungen bleibt möglich, ohne neue Zeile. */
    const alt = await raum("a2alt", { austritt: "2019-01-01" });
    const ga = await lesen(alt.token);
    const b = kopie(ga.daten.bestand);
    b.mandanten[0].personen.find((p) => p.id === "ziel").nachname = "Neu";
    expect((await speichern(alt.token, b, ga.daten.etag)).status).toBe(200);
    expect((await spur()).length).toBe(2);
  }, LIMIT);

  it("A3 Teilweg: gleiche Prüfung, gleiche Zeile", async () => {
    const l = await raum("a3");
    const vorher = (await spur()).length;
    const teil = async (austritt) => {
      const g = await lesen(l.token);
      return Z.bearer(Z.daten, "/api/bestand/teile", l.token, { methode: "POST", rumpf: { format: 1, epoche: g.daten.teile.epoche, durch: "Pruefung",
        kern: { personen: { basis: g.daten.teile.versionen["kern:personen"], wert: mit(g, austritt).mandanten[0].personen } } } });
    };
    const nein = await teil("2021-06-30");
    expect(nein.status, JSON.stringify(nein.daten).slice(0, 200)).toBe(422);
    expect(nein.daten.code).toBe("AUSTRITT_UNGUELTIG");
    const ja = await teil("2026-05-31");
    expect(ja.status, JSON.stringify(ja.daten).slice(0, 200)).toBe(200);
    const z = (await spur()).slice(vorher);
    expect(z.map((x) => x.zusatz)).toEqual(["Austritt keiner → 2026-05-31 · Person ziel"]);
  }, LIMIT);

  it("A4 Betreiber ohne Inhalt, Auskunft ohne fremde Daten", async () => {
    // zeit-ok: Die Auskunft listet Protokolltage ab heute; die Zeile braucht den heutigen Tag, keine Erwartung hängt an der Uhrzeit.
    const zeile = { zeit: new Date().toISOString(), art: "schreiben", ausgang: "austritt", kennung: "r1", mandantId: "m1", person: "chef",
      rolle: "leitung", zusatz: "Austritt keiner → 2026-05-31 · Person ziel" };
    expect(spurFuerBetreiber(zeile).zusatz).toBe("Austritt geändert");
    const speicher = { list: async ({ prefix }) => ({ blobs: zeile.zeit.startsWith(prefix.slice(0, 10)) ? [{ key: "k" }] : [] }), get: async () => zeile };
    const fuer = (personId) => protokollZurPerson(speicher, { raumKennung: "r1", mandantId: "m1", personId, einBetrieb: true,
      personen: [{ id: "chef", rolle: "leitung" }, { id: "ziel", rolle: "mitarbeiter" }] });
    expect(await fuer("ziel")).toEqual([{ zeit: zeile.zeit, art: "schreiben", zusatz: zeile.zusatz, rolle: "leitung" }]);
    expect((await fuer("chef"))[0].zusatz).toBe("Austritt geändert · Person (Rolle mitarbeiter)");
    expect(await fuer("andere")).toEqual([]);
  });

  it("A5 Löschlauf-Vorschau nennt Namen mit Austritt, Protokoll nicht", async () => {
    const l = await raum("a5", { eintritt: "2015-01-01", austritt: "2016-03-31" });
    await lesen(l.token);
    const v = await Z.bearer(Z.daten, "/api/loeschlauf", l.token, { methode: "POST", rumpf: { vorschau: true } });
    expect(v.status, JSON.stringify(v.daten).slice(0, 200)).toBe(200);
    expect(v.daten.personen).toEqual([{ name: "Probe, Vera", austritt: "2016-03-31" }]);
    expect(JSON.stringify(await spur("vorschau"))).not.toContain("Probe");
  }, LIMIT);
});

describe("W250 Oberfläche", () => {
  const bau = (antwort) => {
    const m = { id: "m1", personen: [P(null)] };
    const mUpd = vi.fn(); const melde = vi.fn(); const confirm = vi.fn(() => antwort);
    vi.stubGlobal("window", { confirm });
    const akt = aktionenPlan({ mUpd, melde, ref: { current: { session: { mandantId: "m1" }, mandanten: [m] } } });
    return { akt, mUpd, melde, confirm };
  };
  it("A6 ungültig wird nicht gespeichert; weite Rückdatierung nur nach Bestätigung", () => {
    const a = bau(false);
    a.akt.setzeAustritt("p1", "2021-01-01");
    a.akt.setzeAustritt("p1", "31.05.2026");
    expect(a.melde).toHaveBeenCalledTimes(2);
    a.akt.setzeAustritt("p1", "2023-01-01");
    expect(a.confirm).toHaveBeenCalledTimes(1);
    expect(a.mUpd).not.toHaveBeenCalled();
    a.akt.setzeAustritt("p1", null);
    expect(a.mUpd).toHaveBeenCalledTimes(1);
    const b = bau(true);
    b.akt.setzeAustritt("p1", "2023-01-01");
    expect(b.mUpd).toHaveBeenCalledTimes(1);
    const c = bau(false);
    c.akt.setzeAustritt("p1", "2099-12-31");
    expect(c.confirm).not.toHaveBeenCalled();
    expect(c.mUpd).toHaveBeenCalledTimes(1);
  });

  it("A7 die Rückfrage des Löschlaufs nennt die Namen aus der Antwort des Servers", async () => {
    vi.resetModules();
    vi.doMock("../src/speicher.js", () => ({ teilwegAktiv: () => true, zugangsdaten: () => ({ rolle: "leitung" }),
      schreibenAbschliessen: async () => {}, schreibenAusstehend: () => false, ausstehend: () => false,
      loeschlaufServer: async () => ({ status: 200, daten: { faellig: true, bericht: "1 Person anonymisiert", kennung: "k", zahlen: {},
        personen: [{ name: "Probe, Vera", austritt: "2016-03-31" }] } }) }));
    const { aktionenAusgaben } = await import("../src/app/aktionen/ausgaben.js");
    const confirm = vi.fn(() => false);
    vi.stubGlobal("window", { confirm });
    expect(await aktionenAusgaben({ melde: () => {} }).loeschlauf()).toEqual({ ergebnis: "abgebrochen" });
    expect(confirm.mock.calls[0][0]).toContain("• Probe, Vera (Austritt 31.03.2016)");
    vi.doUnmock("../src/speicher.js");
  });
});

describe("W250 letzte Organisationsleitung", () => {
  const L = (id, austritt = null, extra = {}) => ({ id, rolle: "leitung", status: "aktiv", eintritt: "2022-01-01", austritt, ...extra });
  it("A7 Regel: nur ein neuer Austritt der letzten Leitung ohne Austritt wird abgewiesen", () => {
    expect(letzteLeitungFehler(stand(L("a")), stand(L("a", "2027-01-31")))).toMatchObject({ code: "LETZTE_LEITUNG" });
    for (const zweite of [L("b", "2027-06-30"), L("b", null, { status: "gesperrt" }), L("b", null, { anonym: true }), L("b", null, { rolle: "planer" })])
      expect(letzteLeitungFehler(stand(L("a"), zweite), stand(L("a", "2027-01-31"), zweite)), JSON.stringify(zweite)).not.toBeNull();
    expect(letzteLeitungFehler(stand(L("a"), L("b")), stand(L("a", "2027-01-31"), L("b")))).toBeNull();
    expect(letzteLeitungFehler(stand(L("a"), L("b")), stand(L("a", "2027-01-31"), L("b", "2027-01-31")))).not.toBeNull();
    expect(letzteLeitungFehler(stand(L("a", "2027-01-31")), stand(L("a", "2027-02-28")))).toBeNull();
    expect(letzteLeitungFehler(stand(L("a", "2027-01-31")), stand(L("a")))).toBeNull();
    /* Rolle und Entfernen: je die passende Meldung; mit Nachfolge geht beides. */
    expect(letzteLeitungFehler(stand(L("a")), stand(L("a", null, { rolle: "planer" }))).grund).toContain("in eine andere Rolle versetzen");
    expect(letzteLeitungFehler(stand(L("a"), L("p", null, { rolle: "planer" })), stand(L("p", null, { rolle: "planer" }))).grund).toContain("entfernen");
    expect(letzteLeitungFehler(stand(L("a")), stand(L("a", null, { status: "gesperrt" }))).grund).toContain("stilllegen");
    expect(letzteLeitungFehler(stand(L("a"), L("b")), stand(L("b")))).toBeNull();
  });

  it("A8 Voll-PUT: die einzige Leitung 422 ohne Änderung, mit Nachfolge 200", async () => {
    const l = await raum("a8");
    let g = await lesen(l.token);
    const austreten = (b0) => { const b = kopie(b0); b.mandanten[0].personen.find((p) => p.rolle === "leitung").austritt = "2027-12-31"; return b; };
    const r = await speichern(l.token, austreten(g.daten.bestand), g.daten.etag);
    expect([r.status, r.daten.code], JSON.stringify(r.daten).slice(0, 200)).toEqual([422, "LETZTE_LEITUNG"]);
    expect((await gespeichert(l.raum)).personen.find((p) => p.rolle === "leitung").austritt || null).toBeNull();
    const zwei = await raum("a9", { rolle: "leitung" });
    g = await lesen(zwei.token);
    const b = kopie(g.daten.bestand);
    b.mandanten[0].personen.find((p) => p.rolle === "leitung" && p.id !== "ziel").austritt = "2027-12-31";
    const ok = await speichern(zwei.token, b, g.daten.etag);
    expect(ok.status, JSON.stringify(ok.daten).slice(0, 200)).toBe(200);
  });
});
