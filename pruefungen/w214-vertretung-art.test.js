/* ==========================================================================
   W214 Teil 1 (N-09, Betreiberentscheidung 06.12.2026): Betriebseinstellung „Art der Vertretung“ (Betriebsrat, Personalrat,
   Mitarbeitervertretung) hinter dem dunklen Schalter CENTRIC_VERTRETUNG_ART (Vorgabe aus, nur genau "true").
   Gespeichert: einstellungen.vertretungArt = { art, geaendertAm, geaendertVon } (Muster jugendschutz, W209); nur die Leitung (org.edit) setzt sie.
   Die Texte der Anwendung folgen der Art (rollen.js, nur Anzeige); wo keine Art feststeht, heißt die Vertretung neutral
   „Arbeitnehmer-/Mitarbeitervertretung“. Kennung `betriebsrat`, Rechte und Preis bleiben; Normzitate bleiben „fachlich zu prüfen“.
   A1 Schalter aus: Schreiben wirkungslos (auch für die Leitung), gespeicherter Wert wird nicht ausgegeben, Sicht byte-gleich
   A2 an: nur die Leitung setzt und entfernt; Planung, Beschäftigte, Betriebsrat, Subplanung ohne Wirkung; Herkunft setzt der Server
   A3 ungültige Werte werden abgewiesen
   A4 neuer Betrieb bringt keine Einstellung mit; Protokollzeilen nur bei Änderung
   A5 Anzeige: Art, neutral ohne Art (nur mit Kennzeichen), ohne Kennzeichen byte-gleich zu vorher
   A6 Antwortkennzeichen `sichtVertretungArt` wird nie gespeichert
   Synthetische Daten.
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { zusammenfuehren, bestandFuerRolle, abgeleiteteEntfernen, vertretungArtVerwerfen, vertretungArtProtokollZeilen } from "../server/lib/rechte.mjs";
import { vertretungArtAn } from "../server/lib/schalter.mjs";
import { rollenName, vertretungText, vertretungsBezeichnung } from "../src/lib/rollen.js";

const kopie = (x) => JSON.parse(JSON.stringify(x));
const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const basis = (einstellungen = {}) => ({ version: 1, stand: 1, mandanten: [{ id: "m1", einheiten: [{ id: "e1", name: "E1" }], dienstarten: [],
  personen: [person("l1", "leitung"), person("p1", "planer"), person("s1", "subplaner"), person("m1", "mitarbeiter"), person("b1", "betriebsrat")],
  einstellungen: { ruhezeit: 11, maxFolge: 6, ...einstellungen }, abweichungen: {} }] });
const SITZ = { leitung: { rolle: "leitung", person: "l1", betrieb: 0 }, planer: { rolle: "planer", person: "p1", betrieb: 0 },
  subplaner: { rolle: "subplaner", person: "s1", betrieb: 0 }, mitarbeiter: { rolle: "mitarbeiter", person: "m1", betrieb: 0 },
  betriebsrat: { rolle: "betriebsrat", person: "b1", betrieb: 0 }, betreiber: { rolle: "betreiber", person: null, betrieb: 0 } };
const mit = (b, art) => { const x = kopie(b); x.mandanten[0].einstellungen.vertretungArt = art; return x; };
const schreiben = (alt, neu, rolle) => zusammenfuehren(alt, neu, SITZ[rolle]);
const gesetzt = (e) => e && e.mandanten ? e.mandanten[0].einstellungen.vertretungArt : undefined;
const N = "CENTRIC_VERTRETUNG_ART";
const alt0 = process.env[N];
afterEach(() => { if (alt0 === undefined) delete process.env[N]; else process.env[N] = alt0; });

describe("W214 N-09: Art der Vertretung (dunkel)", () => {
  it("A1 Schalter aus: Schreiben wirkungslos, gespeicherter Wert nicht in der Sicht, Sicht byte-gleich", () => {
    delete process.env[N];
    expect(vertretungArtAn()).toBe(false);
    for (const w of ["1", "TRUE", " true", "an"]) { process.env[N] = w; expect(vertretungArtAn(), w).toBe(false); }
    delete process.env[N];
    const b = basis();
    const e = schreiben(b, mit(b, { art: "personalrat" }), "leitung");
    expect(e && !e.verweigert, e && e.verweigert).toBe(true);
    expect(gesetzt(e)).toBeUndefined();                                          // auch die Leitung ändert nichts
    const gespeichert = mit(b, { art: "mav", geaendertAm: "2026-12-06T08:00:00.000Z", geaendertVon: "l1" });
    for (const rolle of ["leitung", "planer", "betriebsrat", "mitarbeiter"]) {
      const sicht = JSON.stringify(bestandFuerRolle(gespeichert, SITZ[rolle]));
      expect(sicht, rolle).toBe(JSON.stringify(bestandFuerRolle(b, SITZ[rolle])));       // byte-gleich zum Betrieb ohne Wert
      expect(sicht).not.toContain("vertretungArt");
    }
    const back = schreiben(gespeichert, kopie(basis()), "leitung");                // Client kennt den Wert nicht: der gespeicherte bleibt
    expect(gesetzt(back)).toMatchObject({ art: "mav" });
  });
  it("A2 an: nur die Leitung setzt und entfernt; die Herkunft setzt der Server", () => {
    process.env[N] = "true";
    const b = basis();
    const e = schreiben(b, mit(b, { art: "personalrat", geaendertVon: "fremd", geaendertAm: "2020-01-01T00:00:00.000Z" }), "leitung");
    expect(gesetzt(e)).toMatchObject({ art: "personalrat", geaendertVon: "l1" });
    expect(gesetzt(e).geaendertAm).not.toBe("2020-01-01T00:00:00.000Z");
    expect(JSON.stringify(e)).not.toContain("fremd");
    for (const rolle of ["planer", "subplaner", "mitarbeiter", "betriebsrat"]) {
      const x = schreiben(b, mit(b, { art: "mav" }), rolle);
      expect(x && !x.verweigert ? gesetzt(x) : undefined, rolle).toBeUndefined();     // ohne Wirkung (oder der Schreibweg wird für die Rolle ganz abgewiesen: null)
      const y = schreiben(e, mit(e, { art: "mav" }), rolle);
      if (y && !y.verweigert) expect(gesetzt(y), rolle).toMatchObject({ art: "personalrat" });   // der gespeicherte Wert bleibt
    }
    const ge = schreiben(e, mit(e, null), "leitung");
    expect(gesetzt(ge)).toBeUndefined();                                           // die Leitung entfernt: wieder neutral
    expect(gesetzt(schreiben(e, mit(e, { art: "personalrat" }), "leitung"))).toMatchObject({ geaendertAm: gesetzt(e).geaendertAm });   // unverändert: kein neuer Stempel
  });
  it("A3 ungültige Werte werden abgewiesen", () => {
    process.env[N] = "true";
    const b = basis();
    for (const w of [{ art: "gewerkschaft" }, { art: "" }, { art: 1 }, "personalrat", [], { art: "mav", extra: 1 }, { }]) {
      const x = schreiben(b, mit(b, w), "leitung");
      expect(x && x.verweigert, JSON.stringify(w)).toBeTruthy();
    }
  });
  it("A4 neuer Betrieb bringt keine Einstellung mit; Protokollzeilen nur bei Änderung", () => {
    const m = { id: "m2", einstellungen: { vertretungArt: { art: "mav", geaendertVon: "fremd" }, ruhezeit: 11 } };
    expect(vertretungArtVerwerfen(m).einstellungen).toEqual({ ruhezeit: 11 });
    const a = basis(), n = mit(a, { art: "personalrat", geaendertAm: "x", geaendertVon: "l1" });
    expect(vertretungArtProtokollZeilen(a, n)).toEqual(["Art der Vertretung: personalrat (Betrieb m1)"]);
    expect(vertretungArtProtokollZeilen(n, n)).toEqual([]);
    expect(vertretungArtProtokollZeilen(n, a)).toEqual(["Art der Vertretung: keine (Betrieb m1)"]);
  });
  it("A5 Anzeige: die Art, neutral ohne Art, byte-gleich ohne Kennzeichen", () => {
    const m = (kennzeichen, art, nachweis) => ({ ...(kennzeichen ? { sichtVertretungArt: true } : {}),
      einstellungen: { ...(art ? { vertretungArt: { art } } : {}), ...(nachweis ? { mitbestimmungsnachweis: { vertretung: nachweis } } : {}) } });
    expect(rollenName(m(true, "personalrat"), "betriebsrat")).toBe("Personalrat");
    expect(rollenName(m(true, "mav"), "betriebsrat")).toBe("Mitarbeitervertretung");
    expect(rollenName(m(true, "betriebsrat"), "betriebsrat")).toBe("Betriebsrat");
    expect(rollenName(m(true, null), "betriebsrat")).toBe("Arbeitnehmer-/Mitarbeitervertretung");           // keine Art: neutral
    expect(rollenName(m(true, null, "personalrat"), "betriebsrat")).toBe("Personalrat");                     // der Nachweis bleibt maßgeblich, wenn keine Einstellung
    expect(rollenName(m(true, "mav", "personalrat"), "betriebsrat")).toBe("Mitarbeitervertretung");          // die Einstellung geht vor
    expect(vertretungText("Auswertung (Betriebsrat)", m(true, "personalrat"))).toBe("Auswertung (Personalrat)");
    expect(vertretungText("Auswertung (Betriebsrat), Sicht des Betriebsrats", m(true, null))).toBe("Auswertung (Arbeitnehmer-/Mitarbeitervertretung), Sicht der Arbeitnehmer-/Mitarbeitervertretung");
    /* ohne Kennzeichen (Schalter aus): wie vor W214, auch mit gespeicherter Einstellung */
    expect(rollenName(m(false, "personalrat"), "betriebsrat")).toBe("Betriebsrat");
    expect(rollenName(m(false, null), "betriebsrat")).toBe("Betriebsrat");
    expect(rollenName(m(false, null, "mav"), "betriebsrat")).toBe("Mitarbeitervertretung");
    expect(vertretungsBezeichnung(m(false, "personalrat"))).toBeNull();
    expect(vertretungText("Auswertung (Betriebsrat)", m(false, "personalrat"))).toBe("Auswertung (Betriebsrat)");
    expect(rollenName({ ...m(true, "personalrat"), rollennamen: { betriebsrat: "Interessenvertretung" } }, "betriebsrat")).toBe("Interessenvertretung");   // eigener Name geht vor
  });
  it("A6 das Antwortkennzeichen wird nie gespeichert; die Sicht trägt es nur mit Schalter", () => {
    process.env[N] = "true";
    const b = mit(basis(), { art: "mav", geaendertAm: "2026-12-06T08:00:00.000Z", geaendertVon: "l1" });
    for (const rolle of ["leitung", "planer", "betriebsrat", "mitarbeiter"]) {
      const s = bestandFuerRolle(b, SITZ[rolle]).mandanten[0];
      expect(s.sichtVertretungArt, rolle).toBe(true);
      expect(s.einstellungen.vertretungArt, rolle).toMatchObject({ art: "mav" });
    }
    const roh = { mandanten: [{ id: "m1", sichtVertretungArt: true, personen: [] }] };
    expect(abgeleiteteEntfernen(roh)).toEqual({ mandanten: [{ id: "m1", personen: [] }] });
    delete process.env[N];
    expect(bestandFuerRolle(b, SITZ.leitung).mandanten[0].sichtVertretungArt).toBeUndefined();
  });
});
