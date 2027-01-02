/* ==========================================================================
   Wave 13B — Regressionsprüfungen Dienstplananalyse (F1/F2, F8, F10/F14, F16)

   1. F1/F2: Ungültige Kalenderdaten („2026-99-99“, „2026-13-01“, „2026-00-10“,
      „2026-01-32“, „2026-02-30“) liefern KI_EINGABE / HTTP 400 statt RangeError / 500.
   2. F8:    `versatzTage` nutzt `versatzTageVon` (sowohl `versatzTage` in Tagen
      als auch `versatz` in Wochen × 7).
   3. F8:    Leeres/ungültiges `m.anker` liefert `{ ok: false, grund: "kein-zyklus" }`
      statt scheinbar gültiger 0-%-Deckung.
   4. F16:   Akkusativ Singular („Mindestens 1 freien Tag in der Woche“,
      „Höchstens 1 freien Tag pro Monat“) wird als `vorschlag` erkannt.
   5. F10/F14: `zeitraum()` weist ungültige Kalenderdaten im Direktaufruf ab.
   ========================================================================== */
// zeit-ok: HTTP-Route prüft Sitzungsablauf gegen echte Server-Zeit
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { erklaeren } from "../server/lib/intelligence/funktionen/erklaerer.mjs";
import { schichtmodellAnalyse } from "../server/lib/schichtmodell-analyse.mjs";
import { satzUebersetzen } from "../server/lib/regel-satz.mjs";
import { personalansatz, szenarioVergleich } from "../server/lib/personalansatz.mjs";

const AM = "2026-12-01T08:00:00.000Z";
const WIRT = "127.0.0.1:3000";
const KI_AN = {
  betrieb: { an: true, am: AM },
  funktionen: { F1: { an: true, am: AM }, F2: { an: true, am: AM } },
  betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
};

const da = (id, kurz, name, start, ende, pause, mindest) => ({
  id, kurz, name, start, ende, pause,
  mindest: { mo_do: mindest, fr: mindest, sa: mindest, so: mindest },
});

function basisBetrieb(extra = {}) {
  const personen = [
    { id: "lt", vorname: "LeitTest", nachname: "Analyse", rolle: "leitung", bereich: "e1", wochenstunden: 38, imSchichtdienst: false, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    ...Array.from({ length: 6 }, (_, i) => ({
      id: `p${i + 1}`, vorname: `Vor${i}`, nachname: `Nach${i}`, rolle: "mitarbeiter",
      bereich: i < 3 ? "e1" : "e2", wochenstunden: 38, imSchichtdienst: true, qualifikationen: [],
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: i < 3 ? "e1" : "e2" }],
    })),
  ];
  return {
    id: "m-w13", name: "Testbetrieb W13", bundesland: "BY", tarif: "enterprise",
    anker: "2026-01-05", zyklus: { tage: ["F", "F", "S", "S", "-", "-", "-"] },
    einheiten: [
      { id: "e1", name: "Gruppe A", versatzTage: 0 },
      { id: "e2", name: "Gruppe B", versatzTage: 2 },
    ],
    qualifikationen: [],
    dienstarten: [
      da("F", "F", "Frühdienst", "06:00", "14:00", 30, 1),
      da("S", "S", "Spätdienst", "14:00", "22:00", 30, 1),
      da("N", "N", "Nachtdienst", "22:00", "06:00", 30, 1),
    ],
    personen, abweichungen: {}, abwesenheiten: [], einspruenge: [], vorgaben: [],
    einstellungen: { ruhezeit: 11, maxFolge: 6, kiSteuerung: structuredClone(KI_AN) },
    ...extra,
  };
}

describe("Wave 13B — Dienstplananalyse Regressionsprüfungen", () => {
  let wurzel;
  let erklaererHandler;
  let token;

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w13-analyse-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-w13-analyse-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    const { bestandSchreiben } = await import("../server/lib/bestand.mjs");
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    const daten = (await import("../server/funktionen/daten.mjs")).default;
    erklaererHandler = (await import("../server/funktionen/erklaerer.mjs")).default;
    const store = () => getStore({ name: "centric", consistency: "strong" });
    await bestandSchreiben(store(), "r-w13", { version: 1, mandanten: [basisBetrieb()] }, { durch: "Pruefung" });
    await kontoSchreiben(store(), ablageSchluessel("W13B-TEST-0001"), {
      name: "Leitung W13", bestand: "r-w13", rolle: "leitung", person: "lt", betrieb: 0, mandantId: "m-w13",
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    const login = await daten(new Request(`http://${WIRT}/api/anmelden`, {
      method: "POST",
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json" },
      body: JSON.stringify({ zugangscode: "W13B-TEST-0001" }),
    }), {});
    token = (await login.json()).token;
    expect(token).toBeTruthy();
  });

  afterAll(async () => {
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  it("F1/F2: ungültige Kalenderdaten liefern KI_EINGABE statt RangeError und HTTP 400 statt 500", async () => {
    const bestand = { version: 1, mandanten: [basisBetrieb()] };
    const sitzung = { rolle: "leitung", person: "lt", bestand: "r-w13", betrieb: 0 };
    for (const datum of ["2026-99-99", "2026-13-01", "2026-00-10", "2026-01-32", "2026-02-30"]) {
      await expect(erklaeren({
        sitzung,
        anfrage: { art: "zelle", personId: "p1", datum },
        heute: "2026-12-01",
        ladeBestand: async () => bestand,
        schalter: { prozess: () => "an", laufzeit: () => "an" },
        funktionenFreigegeben: ["F1", "F2"],
      })).rejects.toMatchObject({ code: "KI_EINGABE" });

      const res = await erklaererHandler(new Request(`http://${WIRT}/api/erklaerer`, {
        method: "POST",
        headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ art: "zelle", personId: "p1", datum }),
      }), {});
      expect(res.status, `datum=${datum}`).toBe(400);
    }

    for (const datum of ["2026-02-29"]) {
      await expect(erklaeren({
        sitzung,
        anfrage: { art: "zelle", personId: "p1", datum },
        heute: "2026-12-01",
        ladeBestand: async () => bestand,
        schalter: { prozess: () => "an", laufzeit: () => "an" },
        funktionenFreigegeben: ["F1", "F2"],
      })).rejects.toMatchObject({ code: "KI_EINGABE" });
    }
    for (const datum of ["2024-02-29", "2026-12-31"]) {
      const okRes = await erklaeren({
        sitzung,
        anfrage: { art: "zelle", personId: "p1", datum },
        heute: "2026-12-01",
        ladeBestand: async () => bestand,
        schalter: { prozess: () => "an", laufzeit: () => "an" },
        funktionenFreigegeben: ["F1", "F2"],
      });
      expect(okRes.datum).toBe(datum);
    }

    await expect(erklaeren({
      sitzung,
      anfrage: { art: "zelle", personId: "p1", datum: "2026-12-01" },
      heute: "2026-99-99",
      ladeBestand: async () => bestand,
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      funktionenFreigegeben: ["F1", "F2"],
    })).rejects.toMatchObject({ code: "KI_EINGABE" });
  });

  it("F8: versatzTage nutzt versatzTageVon (Tage direkt, Wochen × 7, absteigende Reihenfolge, Infinity/NaN)", () => {
    const rTage = schichtmodellAnalyse(basisBetrieb(), { stichtag: "2026-12-01" });
    expect(rTage.ok).toBe(true);
    expect(rTage.ebenen.wechselbelastung.versatzTage).toBe(2);

    const rTageAbsteigend = schichtmodellAnalyse(basisBetrieb({
      einheiten: [
        { id: "e1", name: "Gruppe A", versatzTage: 2 },
        { id: "e2", name: "Gruppe B", versatzTage: 0 },
      ],
    }), { stichtag: "2026-12-01" });
    expect(rTageAbsteigend.ok).toBe(true);
    expect(rTageAbsteigend.ebenen.wechselbelastung.versatzTage).toBe(2);

    const rWochen = schichtmodellAnalyse(basisBetrieb({
      einheiten: [
        { id: "e1", name: "Gruppe A", versatz: 0 },
        { id: "e2", name: "Gruppe B", versatz: 1 },
      ],
    }), { stichtag: "2026-12-01" });
    expect(rWochen.ok).toBe(true);
    expect(rWochen.ebenen.wechselbelastung.versatzTage).toBe(7);

    const rWochenAbsteigend = schichtmodellAnalyse(basisBetrieb({
      einheiten: [
        { id: "e1", name: "Gruppe A", versatz: 1 },
        { id: "e2", name: "Gruppe B", versatz: 0 },
      ],
    }), { stichtag: "2026-12-01" });
    expect(rWochenAbsteigend.ok).toBe(true);
    expect(rWochenAbsteigend.ebenen.wechselbelastung.versatzTage).toBe(7);

    for (const schlecht of [Infinity, -Infinity, NaN]) {
      const rSchlecht = schichtmodellAnalyse(basisBetrieb({
        einheiten: [
          { id: "e1", name: "Gruppe A", versatzTage: 0 },
          { id: "e2", name: "Gruppe B", versatzTage: schlecht },
        ],
      }), { stichtag: "2026-12-01" });
      expect(rSchlecht.ok).toBe(true);
      expect(rSchlecht.ebenen.wechselbelastung.versatzTage).toBe(0);
    }
  });

  it("F8: leeres oder ungültiges m.anker liefert kein-zyklus", () => {
    for (const anker of ["", "not-a-date", "2026-02-30", "2026-99-99", null]) {
      const r = schichtmodellAnalyse(basisBetrieb({ anker }), { stichtag: "2026-12-01" });
      expect(r, `anker=${String(anker)}`).toEqual({ ok: false, grund: "kein-zyklus" });
    }
  });

  it("F16: Akkusativ Singular „1 freien Tag“ liefert einen gültigen vorschlag", () => {
    const m = basisBetrieb();
    const r1 = satzUebersetzen("Mindestens 1 freien Tag in der Woche", m, "vg-w13-1");
    expect(r1.status).toBe("vorschlag");
    if (r1.status === "vorschlag") {
      expect(r1.vorgabe.regelart).toBe("zaehlregel");
      expect(r1.vorgabe.parameter).toEqual({
        ereignis: "frei",
        fenster: { art: "rollierend", laenge: 7, einheit: "tage" },
        richtung: "mindestens",
        grenze: 1,
      });
    }
    const r2 = satzUebersetzen("Höchstens 1 freien Tag pro Monat", m, "vg-w13-2");
    expect(r2.status).toBe("vorschlag");
    if (r2.status === "vorschlag") {
      expect(r2.vorgabe.parameter.ereignis).toBe("frei");
      expect(r2.vorgabe.parameter.richtung).toBe("hoechstens");
      expect(r2.vorgabe.parameter.grenze).toBe(1);
    }
    const r3 = satzUebersetzen("Mindestens 2 freien Tagen pro Monat", m, "vg-w13-3");
    expect(r3.status).toBe("vorschlag");
    if (r3.status === "vorschlag") {
      expect(r3.vorgabe.parameter.ereignis).toBe("frei");
      expect(r3.vorgabe.parameter.grenze).toBe(2);
    }
    const rUngramm1 = satzUebersetzen("Mindestens 1 freie Tag im Monat", m, "vg-w13-4");
    expect(rUngramm1.status).toBe("rueckfrage");
    const rUngramm2 = satzUebersetzen("Mindestens 2 freien Tage im Monat", m, "vg-w13-5");
    expect(rUngramm2.status).toBe("rueckfrage");
    const rFalsch = satzUebersetzen("Mindestens 1 freien Tagessatz im Monat", m, "vg-w13-6");
    expect(rFalsch.status).toBe("rueckfrage");
  });

  it("F10/F14: zeitraum() lehnt ungültige Kalenderdaten im Direktaufruf ab", () => {
    const m = basisBetrieb();
    for (const von of ["2026-99-99", "2026-02-30", "2026-02-29", "2026-13-01", "2026-00-10"]) {
      expect(personalansatz(m, { von, tage: 28 }), `F10 von=${von}`).toEqual({ ok: false, grund: "eingabe" });
      expect(szenarioVergleich(m, { mindestbesetzung: 1 }, { von, tage: 28 }), `F14 von=${von}`).toEqual({ ok: false, grund: "eingabe" });
    }
    for (const von of ["2024-02-29", "2026-12-31"]) {
      expect(personalansatz(m, { von, tage: 28 }).ok, `F10 von=${von}`).toBe(true);
    }
  });
});
