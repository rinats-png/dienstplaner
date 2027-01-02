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
import { einsatzOptInEinstellungen } from "./hilfen/einsatzauswertung-optin.mjs";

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
const fuellen = async (raum, mitOptIn = true) => {
  const g = await Z.B.bestandLesenStreng(Z.laden(), raum);
  const b = JSON.parse(JSON.stringify(g.bestand));
  Object.assign(b.mandanten[0], JSON.parse(JSON.stringify(daten)));
  if (mitOptIn) b.mandanten[0].einstellungen = { ...(b.mandanten[0].einstellungen || {}), ...einsatzOptInEinstellungen() };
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
    expect((await ruf(l.token, undefined, { methode: "PUT" })).status).toBe(405);
    expect((await spur()).length).toBe(1);
    const ohne = await Z.arbeitsbereich("r-ohne-optin");
    await fuellen(ohne.raum, false);
    const gesperrt = await ruf(ohne.token);
    expect([gesperrt.status, gesperrt.daten.code]).toEqual([403, "EINSATZAUSWERTUNG_NICHT_AKTIVIERT"]);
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

describe("W19-02 Hardening: Sperren, aktive Leitung, beschädigte Ablage, UTF-8-Rumpfgrenze", () => {
  it("Demo-/Support-/Sicherung-/Intelligence-/Platzhalter-Sitzungen sowie leere/NaN-person -> 403; config.rumpfMax gesetzt", async () => {
    an();
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    const l = await Z.arbeitsbereich("w19-flags");
    await fuellen(l.raum);
    const mandantId = JSON.parse(await bestand(l.raum)).mandanten[0].id;
    const personId = JSON.parse(await bestand(l.raum)).mandanten[0].personen.find((x) => x.rolle === "leitung").id;
    expect(modul.config.rumpfMax).toBe(4000);

    for (const flag of ["demo", "nurSicherung", "intelligence", "platzhalter", "support"]) {
      const { token } = await sitzungAnlegen({
        bestand: l.raum, name: `Test ${flag}`, rolle: "leitung", person: personId, betrieb: 0, mandantId, [flag]: true,
      }, 3600 * 1000);
      const erwartet = flag === "nurSicherung" ? 401 : 403;
      expect((await ruf(token)).status, `GET auswertung ${flag}`).toBe(erwartet);
      expect((await ruf(token, "nachweise=1")).status, `GET nachweise ${flag}`).toBe(erwartet);
    }
    for (const badPerson of ["", "   ", Number.NaN, Number.POSITIVE_INFINITY]) {
      const { token } = await sitzungAnlegen({
        bestand: l.raum, name: "Bad Person", rolle: "leitung", person: badPerson, betrieb: 0, mandantId,
      }, 3600 * 1000);
      expect([401, 403], String(badPerson)).toContain((await ruf(token)).status);
    }
    // Fehlender `person`-Query-Parameter -> 400
    expect((await ruf(l.token, "monat=2026-12")).status).toBe(400);
    expect((await ruf(l.token, "person=%20&monat=2026-12")).status).toBe(400);
    // Mehrbytiger UTF-8-Rumpf über 4000 Bytes (aber < 4000 UTF-16-Zeichen) -> 400
    const umlautRumpf = JSON.stringify({ aktion: "erfassen", begruendung: "ä".repeat(2500) });
    expect(umlautRumpf.length).toBeLessThan(4000);
    expect(Buffer.byteLength(umlautRumpf, "utf8")).toBeGreaterThan(4000);
    const req = new Request("http://127.0.0.1:3000/api/einsatzauswertung", {
      method: "POST",
      headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "content-type": "application/json", authorization: `Bearer ${l.token}` },
      body: umlautRumpf,
    });
    expect((await modul.default(req)).status).toBe(400);
  }, LIMIT);

  it("deaktivierte/ausgetretene Leitung und fehlender Mandant -> 403 auf GET ?person=&monat=", async () => {
    an();
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    const l = await Z.arbeitsbereich("w19-inaktiv");
    await fuellen(l.raum);
    const g = await Z.B.bestandLesenStreng(Z.laden(), l.raum);
    const b = JSON.parse(JSON.stringify(g.bestand));
    const lt = b.mandanten[0].personen.find((x) => x.rolle === "leitung");
    lt.status = "inaktiv";
    expect((await Z.B.bestandSchreiben(Z.laden(), l.raum, b, { durch: "Pruefung" })).ok).toBe(true);
    expect([401, 403]).toContain((await ruf(l.token)).status);

    const { token: fremdMandantTok } = await sitzungAnlegen({
      bestand: l.raum, name: "Fremd", rolle: "leitung", person: lt.id, betrieb: 0, mandantId: "m-nicht-da",
    }, 3600 * 1000);
    expect([401, 403]).toContain((await ruf(fremdMandantTok)).status);
  }, LIMIT);

  it("beschädigte oder mandantenfremde Nachweis-Ablage -> 503 ABLAGE_BESCHAEDIGT ohne Überschreiben", async () => {
    an();
    const { nachweisSchluessel } = await import("../server/lib/einsatz-nachweis.mjs");
    const l = await Z.arbeitsbereich("w19-corrupt");
    await fuellen(l.raum);
    const mandantId = JSON.parse(await bestand(l.raum)).mandanten[0].id;
    const key = nachweisSchluessel(l.raum, mandantId);
    const faelle = [
      { v: 1, mandantId, eintraege: "nicht-ein-array" },
      { v: 1, mandantId: "fremd-mandant", eintraege: [] },
      { v: 1, mandantId, eintraege: [null] },
    ];
    for (const defekt of faelle) {
      await Z.laden().setJSON(key, defekt);
      const getRes = await ruf(l.token, "nachweise=1");
      expect([getRes.status, getRes.daten.code], JSON.stringify(defekt)).toEqual([503, "ABLAGE_BESCHAEDIGT"]);
      const postRes = await Z.bearer(modul.default, "/api/einsatzauswertung", l.token, {
        methode: "POST",
        rumpf: { aktion: "erfassen", person: "p_2", beginn: "2026-12-05T06:00", ende: "2026-12-05T16:00", pauseMin: 30, anlass: "sonstiges", begruendung: "Testgrund ausreichend lang" },
      });
      expect([postRes.status, postRes.daten.code], JSON.stringify(defekt)).toEqual([503, "ABLAGE_BESCHAEDIGT"]);
      // Gespeicherter Inhalt bleibt unberührt (kein stilles Überschreiben)
      expect(await Z.laden().get(key, { type: "json" })).toEqual(defekt);
    }
    // Nicht-JSON / unlesbarer Rohwert -> 503 ABLAGE_BESCHAEDIGT
    await Z.laden().set(key, "{kaputt");
    const rohRes = await ruf(l.token, "nachweise=1");
    expect([rohRes.status, rohRes.daten.code]).toEqual([503, "ABLAGE_BESCHAEDIGT"]);
  }, LIMIT);

  it("W21-01: Bremsen-Ausfall liefert 503 statt 429; numerische IDs in Nachweis-Ablage werden als String indiziert", async () => {
    an();
    const { vi } = await import("vitest");
    const l = await Z.arbeitsbereich("w21-bremse-id");
    await fuellen(l.raum);
    vi.resetModules();
    vi.doMock("../server/lib/schutz.mjs", async (orig) => {
      const m = /** @type {any} */ (await orig());
      return { ...m, bremse: async () => ({ frei: false, fehler: "ablage-ausfall", wartet: 60 }) };
    });
    try {
      const freshMod = await import("../server/funktionen/einsatzauswertung.mjs");
      const r503 = await Z.bearer(freshMod.default, "/api/einsatzauswertung?person=p_2&monat=2026-12", l.token);
      expect(r503.status).toBe(503);
    } finally {
      vi.doUnmock("../server/lib/schutz.mjs");
      vi.resetModules();
    }

    // Numerische erfasstVon-ID im Altbestand wird über String(id) in gruppe abgelegt (kein doppelter Lookup / kein Miss)
    const { nachweisSchluessel } = await import("../server/lib/einsatz-nachweis.mjs");
    const g = await Z.B.bestandLesenStreng(Z.laden(), l.raum);
    const b = JSON.parse(JSON.stringify(g.bestand));
    const lt = b.mandanten[0].personen.find((x) => x.rolle === "leitung");
    const mandantId = b.mandanten[0].id;
    const key = nachweisSchluessel(l.raum, mandantId);
    const { id: ltId } = lt;
    const verknuepftKey = `verknuepft:${l.raum}:${mandantId}`;
    await Z.laden().setJSON(verknuepftKey, {});
    await Z.laden().setJSON(key, {
      v: 1,
      mandantId,
      eintraege: [{
        id: "nw-num-1",
        personId: "p_2",
        erfasstVon: Number.isFinite(Number(ltId)) ? Number(ltId) : 42,
        startAm: "2026-12-05T05:00:00.000Z",
        endeAm: "2026-12-05T15:00:00.000Z",
        pauseMin: 30,
        anlass: "sonstiges",
        begruendung: "Verlängerung numerisch",
        status: "erfasst",
      }],
    });
    const listRes = await ruf(l.token, "nachweise=1");
    expect(listRes.status).toBe(200);
    expect(listRes.daten.nachweise).toHaveLength(1);
    const numId = Number.isFinite(Number(ltId)) ? Number(ltId) : 42;
    const { vi: vi2 } = await import("vitest");
    const gesammelt = [];
    vi2.resetModules();
    vi2.doMock("../server/lib/personenverknuepfung.mjs", async (orig) => {
      const m = /** @type {any} */ (await orig());
      return {
        ...m,
        verknuepfteImBetrieb: async (_st, _raum, _m, id) => {
          gesammelt.push(id);
          return String(id) === String(numId) ? new Set([String(lt.id)]) : new Set();
        },
      };
    });
    try {
      const modStr = await import("../server/funktionen/einsatzauswertung.mjs");
      const rStr = await Z.bearer(modStr.default, "/api/einsatzauswertung?nachweise=1", l.token);
      expect(rStr.status).toBe(200);
      expect(rStr.daten.nachweise[0].weg).toBe("selbst");
      // Wenn numId und String(numId) dieselbe Person sind, bleibt die Map-Schlüsselung eindeutig (String)
      const countNum = gesammelt.filter((x) => String(x) === String(numId)).length;
      expect(countNum).toBe(1);
    } finally {
      vi2.doUnmock("../server/lib/personenverknuepfung.mjs");
      vi2.resetModules();
    }
  }, LIMIT);
});
