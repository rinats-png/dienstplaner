/* ==========================================================================
   N08C-EINSAETZE — interne zeitabschnittsbezogene Auswertung für die Leitung (GET /api/einsatzauswertung), echte Handler.
   S Schalter CENTRIC_EINSATZ_AUSWERTUNG: nur genau „true“; aus = Weg nicht eingehängt und 404 wie ein unbekannter Weg.
   R Nur die Leitung persönlich, eigener Betrieb; Protokollzeile je Abruf.
   F Langer Einsatz über den Monatswechsel bleibt einer; bestätigte Ist-Zeit geht vor; geteilte Dienste gezählt ausgelassen;
     nichts wird geschrieben. Synthetische Daten.
   zeit-ok: nur feste Kalendertage in Daten und Abfrage; der Weg liest keine Uhr.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { aufbauen } from "./hilfen/szenario.mjs";
import { einsatzUebersicht } from "../server/lib/einsatz-uebersicht.mjs";
import { kennung } from "../server/lib/schutz.mjs";
import { protokollZurPerson } from "../server/lib/auskunft.mjs";
import { ABSCHLUSS_FELD } from "../server/lib/monatsabschluss.mjs";

const LIMIT = 180000;
const SCHALTER = "CENTRIC_EINSATZ_AUSWERTUNG";
let Z, modul;
beforeAll(async () => {
  delete process.env[SCHALTER];
  Z = await aufbauen("n08causwertung");
  modul = await import("../server/funktionen/einsatzauswertung.mjs");
}, LIMIT);
afterAll(async () => { delete process.env[SCHALTER]; await Z.abbauen(); });
afterEach(() => { delete process.env[SCHALTER]; });

const an = () => { process.env[SCHALTER] = "true"; };
const ruf = (token, q = "person=p_2&monat=2026-12", opt) => Z.bearer(modul.default, `/api/einsatzauswertung?${q}`, token, opt);
const lang = { start: "06:00", startAm: "2026-11-30T05:00:00.000Z", ende: "08:00", endeAm: "2026-12-01T07:00:00.000Z" };
const daten = {
  einstempeln: {
    "p_2|2026-11-30": lang,
    "p_2|2026-12-03": { start: "05:00", startAm: "2026-12-03T04:00:00.000Z", ende: "18:00", endeAm: "2026-12-03T17:00:00.000Z" },
    "p_2|2026-12-07": { start: "06:00", startAm: "2026-12-07T05:00:00.000Z", ende: "10:00", endeAm: "2026-12-07T09:00:00.000Z",
      abschnitt2: { start: "14:00" } },
  },
  erfassung: { "p_2|2026-12-03": { start: "06:00", ende: "14:30", pause: 30, bestaetigt: true } },
};
const fuellen = async (raum) => {
  const g = await Z.B.bestandLesenStreng(Z.laden(), raum);
  const b = JSON.parse(JSON.stringify(g.bestand));
  Object.assign(b.mandanten[0], JSON.parse(JSON.stringify(daten)));
  const e = await Z.B.bestandSchreiben(Z.laden(), raum, b, { durch: "Pruefung" });
  expect(e.ok, JSON.stringify(e)).toBe(true);
};
const bestand = async (raum) => JSON.stringify((await Z.B.bestandLesenStreng(Z.laden(), raum)).bestand);
const spur = async () => {
  const s = Z.ablageSpur();
  const aus = [];
  for (const b of (await s.list({})).blobs) {
    const z = await s.get(b.key, { type: "json" }).catch(() => null);
    for (const r of Array.isArray(z) ? z : z ? [z] : []) aus.push(r);
  }
  return aus.filter((r) => r && r.ausgang === "einsatzauswertung");
};

describe("S Schalter", () => {
  it("aus, leer und jeder andere Wert: nicht eingehängt, 404 auch für die Leitung, keine Protokollzeile", async () => {
    const l = await Z.arbeitsbereich("s1");
    await fuellen(l.raum);
    for (const wert of [undefined, "", "1", "TRUE", " true", "an"]) {
      if (wert === undefined) delete process.env[SCHALTER]; else process.env[SCHALTER] = wert;
      expect(modul.config.aktiv(), String(wert)).toBe(false);
      const r = await ruf(l.token);
      expect([r.status, r.daten], String(wert)).toEqual([404, { fehler: "Gibt es nicht." }]);
    }
    expect(await spur()).toHaveLength(0);
    an();
    expect(modul.config.aktiv()).toBe(true);
  }, LIMIT);
});

describe("R Rechte", () => {
  it("Leitung 200 (no-store, Protokoll ohne Zeiten); Planung und Beschäftigte 403; ohne Sitzung 401", async () => {
    an();
    const l = await Z.arbeitsbereich("r1");
    await fuellen(l.raum);
    const vorher = await bestand(l.raum);
    const r = await ruf(l.token);
    expect(r.status, JSON.stringify(r.daten)).toBe(200);
    const zeilen = await spur();
    expect(zeilen).toHaveLength(1);
    expect(zeilen[0].zusatz).toBe("Person p_2, Monat 2026-12");
    expect(await bestand(l.raum)).toBe(vorher);
    for (const rolle of ["planer", "mitarbeiter"]) {
      const x = await Z.arbeitsbereich(`r-${rolle}`, { rolle });
      expect((await ruf(x.token)).status, rolle).toBe(403);
    }
    expect((await ruf(null)).status).toBe(401);
    expect((await ruf(l.token, "person=p_9&monat=2026-12")).status).toBe(404);
    expect((await ruf(l.token, "person=p_2&monat=2026-13")).status).toBe(400);
    expect((await ruf(l.token, undefined, { methode: "POST" })).status).toBe(405);
    expect((await spur()).length).toBe(1);
  }, LIMIT);

  it("Protokollzeile: Raumkennung als Prüfwert, mit Betrieb; steht in der eigenen Auskunft der Leitung", async () => {
    an();
    const l = await Z.arbeitsbereich("r2");
    await fuellen(l.raum);
    expect((await ruf(l.token)).status).toBe(200);
    const raumKennung = kennung(null, { bestand: l.raum });
    const mandantId = JSON.parse(await bestand(l.raum)).mandanten[0].id;
    const zeile = (await spur()).at(-1);
    const eigene = (await spur()).filter((r) => r.kennung === raumKennung);
    expect(eigene, JSON.stringify(zeile)).toHaveLength(1);
    expect(JSON.stringify(eigene[0])).not.toContain(l.raum);
    expect(eigene[0].mandantId).toBe(mandantId);
    /* Raum mit mehreren Betrieben: Zeilen ohne Betrieb zählten dort nicht. */
    const auskunft = await protokollZurPerson(Z.ablageSpur(), { raumKennung, mandantId, personId: eigene[0].person, einBetrieb: false });
    expect(auskunft.filter((r) => r.ausgang === "einsatzauswertung")).toHaveLength(1);
  }, LIMIT);
});

describe("F Auswertung", () => {
  const m = { bundesland: "NW", einheiten: [{ id: "e1" }], ...daten };
  const p = { id: "p_2", zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }] };

  it("26 Stunden über den Monatswechsel bleiben ein Einsatz; Anteile je Monat; Ruhezeit ab dem tatsächlichen Ende", () => {
    const u = einsatzUebersicht(m, p, "2026-12");
    expect(u.einsaetze.map((e) => [e.tag, e.quelle, e.bestaetigt])).toEqual([
      ["2026-11-30", "stempel", false], ["2026-12-03", "erfassung", true]]);
    const a = u.einsaetze[0].auswertung;
    expect(a.anwesenheitMin).toBe(26 * 60);
    expect(a.jeMonat["2026-11"].arbeitMin + a.jeMonat["2026-12"].arbeitMin).toBe(a.arbeitMin);
    expect(a.befunde.map((b) => b.code)).toContain("EINSATZ_TAGESGRENZE");
    expect(u.einsaetze[1].auswertung.arbeitMin).toBe(8 * 60);
    expect(u.ausgelassen).toBe(1);
    /* Der ausgelassene geteilte Tag (07.12.) begrenzt die Ruhezeit davor. */
    expect(u.ruhe.map((r) => r.vor)).toEqual(["2026-12-03T05:00:00.000Z", "2026-12-07T05:00:00.000Z"]);
    expect(u.ruhe[0].nach).toBe("2026-12-01T07:00:00.000Z");
    expect(u.schatten.monat).toBe("2026-12");
  });

  it("der Vormonat sieht denselben Einsatz; ein Monat ohne Bezug ist leer", () => {
    expect(einsatzUebersicht(m, p, "2026-11").einsaetze.map((e) => e.tag)).toEqual(["2026-11-30"]);
    expect(einsatzUebersicht(m, p, "2027-02").einsaetze).toEqual([]);
  });

  it("abgeschlossener Monat: Einsatz gekennzeichnet, kein Schattenvergleich", () => {
    const zu = { ...m, [ABSCHLUSS_FELD]: { "2026-12": { abgeschlossen: true } } };
    const u = einsatzUebersicht(zu, p, "2026-12");
    expect(u.einsaetze.every((e) => e.abgeschlossen)).toBe(true);
    expect(u.schatten).toBeNull();
  });
});
