/* ==========================================================================
   W213 Teil 1 (N-04): Inventur der Geltungsbereiche der Vertretung (lesend, ohne Wirkung; server/lib/br-inventur.mjs).
   Je Betrieb: die eingeräumten Zuständigkeiten der Betriebsratszugänge ohne Person, die effektiven Zugriffsrechte HEUTE (Umfang der Sicht ohne
   Begrenzung), mehrdeutige Zuordnungen klar gekennzeichnet, und der Vorher-/Nachher-Vergleich bei Aktivierung der serverseitigen Begrenzung
   (CENTRIC_BR_GELTUNG_SERVER). Die Aktivierung bleibt ausgeschlossen; die Inventur ändert nichts am Bestand und nicht an den Konten.
   I1 Vergleich je Zugang: Einheit E1 verliert die Personen/Einträge anderer Einheiten, „ALLE“ bleibt, ohne Einräumung wird minimal
   I2 Mehrdeutiges ist gekennzeichnet: keine Einräumung, unbekannte Einheit, „ALLE“ als Einheit, mehrdeutige Einheitskennung
   I3 Personengebundene Betriebsratszugänge stehen getrennt und bleiben unberührt (die Begrenzung gilt nur ohne Person)
   I4 Ändert nichts: Eingaben unverändert (tief eingefroren), Ergebnis unabhängig vom Schalter außer `begrenzungAktiv`
   I5 Keine Codes, keine Prüfsummen, keine Namen von Personen in der Ausgabe
   Synthetische Daten.
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { vertretungInventur } from "../server/lib/br-inventur.mjs";

const raum = "w213";
const person = (id, rolle, einheit, extra = {}) => ({ id, vorname: `V${id}`, nachname: `Nachname${id}`, rolle, bereich: einheit, status: "aktiv",
  ...(einheit ? { zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }] } : {}), ...extra });
const betrieb = (extra = {}) => ({ id: "m-a", name: "Betrieb A", einheiten: [{ id: "e1", name: "E1" }, { id: "e2", name: "E2" }],
  dienstarten: [{ id: "F", name: "Frueh", start: "06:00", ende: "14:00", pause: 30 }],
  personen: [person("l1", "leitung", "e1"), person("a1", "mitarbeiter", "e1"), person("a2", "mitarbeiter", "e1"), person("b1", "mitarbeiter", "e2"),
    person("b2", "mitarbeiter", "e2"), person("b3", "mitarbeiter", "e2"), person("r1", "betriebsrat", "e1")],
  einstellungen: {}, abweichungen: { "a1|2026-12-01": { dienst: "F" }, "b1|2026-12-01": { dienst: "F" }, "b2|2026-12-02": { dienst: "F" } },
  abwesenheiten: [], ...extra });
const konto = (felder) => ({ bestand: raum, rolle: "betriebsrat", person: null, betrieb: 0, mandantId: "m-a", demo: false, angelegt: "2026-12-01T10:00:00.000Z", ...felder });
const konten = (extra = {}) => ({
  "p1:aaaaaaaa": konto({ gruppe: "e1" }),
  "p1:bbbbbbbb": konto({ gruppe: "ALLE" }),
  "p1:cccccccc": konto({}),
  "p1:dddddddd": konto({ gruppe: "gibtesnicht" }),
  "p1:eeeeeeee": konto({ person: "r1" }),
  "p1:ffffffff": konto({ gruppe: "e2", mandantId: "m-fremd" }),
  ...extra });
const tief = (x) => { Object.freeze(x); for (const v of Object.values(x)) if (v && typeof v === "object" && !Object.isFrozen(v)) tief(v); return x; };
const lauf = (b = betrieb(), k = konten()) => vertretungInventur(k, raum, { betrieb: b, index: 0 }, Date.parse("2026-12-06T10:00:00Z"));
const zugang = (r, kurz) => r.zugaenge.find((z) => z.kennung === kurz);
const alt = process.env.CENTRIC_BR_GELTUNG_SERVER;
afterEach(() => { if (alt === undefined) delete process.env.CENTRIC_BR_GELTUNG_SERVER; else process.env.CENTRIC_BR_GELTUNG_SERVER = alt; });

describe("W213 N-04: Inventur der Geltungsbereiche (lesend)", () => {
  it("I1 Vorher/Nachher je Zugang", () => {
    const r = lauf();
    const e1 = zugang(r, "aaaaaaaa"), alle = zugang(r, "bbbbbbbb"), keine = zugang(r, "cccccccc");
    expect(e1.art).toBe("einheit");
    expect(e1.heute.umfang).toBe("betriebsweit");
    expect(e1.nachherEingeraeumt.umfang).toBe("einheit:e1");
    expect(e1.heute.felder.personen).toBeGreaterThan(e1.nachherEingeraeumt.felder.personen);
    expect(e1.aenderung.personen.nachher).toBeLessThan(e1.aenderung.personen.vorher);
    expect(e1.aenderung.abweichungen.nachher).toBeLessThan(e1.aenderung.abweichungen.vorher);   // die Einträge der Einheit e2 entfallen
    expect(alle.nachherEingeraeumt.umfang).toBe("betriebsweit");
    expect(alle.aenderung).toEqual({});                                      // „ALLE“ bleibt wie heute
    expect(keine.nachherEingeraeumt.umfang).toBe("minimal");                            // nie automatisch erweitert
    expect(keine.nachherEingeraeumt.felder.abweichungen).toBe(0);
    expect(keine.nachherEingeraeumt.felder.personen).toBeLessThanOrEqual(1);            // höchstens die Mitglieder des Betriebsrats
  });
  it("I6 (Opus 1) Schwärzung innerhalb von Einträgen wird erkannt, nicht nur die Anzahl", () => {
    const b = betrieb({ unterschreitungen: [{ datum: "2026-12-01", dienst: "F", durch: "Leitung", grund: "Frau Nachname b1 ist krank" }],
      kompetenzen: [{ id: "k1", name: "Kasse", personIds: ["a1", "b1"] }] });
    const e1 = zugang(lauf(b), "aaaaaaaa");
    expect(Object.keys(e1.aenderung)).toEqual(expect.arrayContaining(["unterschreitungen", "kompetenzen"]));
    expect(e1.aenderung.unterschreitungen).toEqual({ vorher: 1, nachher: 1 });          // gleiche Anzahl, anderer Inhalt
    expect(e1.aenderung.kompetenzen).toEqual({ vorher: 1, nachher: 1 });
    expect(zugang(lauf(b), "bbbbbbbb").aenderung).toEqual({});                         // „ALLE“: nichts
  });
  it("I7 (Opus 2) die Vorbereitung ist nicht die Wirkung: gruppe ALLE mit Vorbereitung e1 bleibt bei Aktivierung betriebsweit", () => {
    const k = konten({ "p1:99999999": konto({ gruppe: "ALLE", zustaendigkeitVorbereitet: { einheit: "e1", am: "2026-12-06T08:00:00.000Z", durch: "Leitung" } }),
      "p1:88888888": konto({ gruppe: "e1", zustaendigkeitVorbereitet: { einheit: "e1", am: "2026-12-06T08:00:00.000Z", durch: "Leitung" } }) });
    const r = lauf(betrieb(), k);
    const z = zugang(r, "99999999");
    expect(z.nachherEingeraeumt.umfang).toBe("betriebsweit");
    expect(z.nachherVorbereitet.umfang).toBe("einheit:e1");
    expect(z.abweichung).toBe(true);
    expect(z.aenderung).toEqual({});                                                       // die echte Wirkung: nichts ändert sich
    const gleich = zugang(r, "88888888");
    expect(gleich.abweichung).toBe(false);
    expect(gleich.nachherEingeraeumt.umfang).toBe("einheit:e1");
    expect(r.offen).toBe(3);                                                              // keine, unbekannt und die Abweichung
    expect(zugang(r, "aaaaaaaa").nachherVorbereitet).toBeNull();
  });
  it("I8 (Opus 5) veraltete Vorbereitung (gelöschte oder mehrdeutige Einheit) ist mehrdeutig und offen", () => {
    const vb = (einheit) => ({ einheit, am: "2026-12-06T08:00:00.000Z", durch: "Leitung" });
    const k = { "p1:77777777": konto({ gruppe: "e1", zustaendigkeitVorbereitet: vb("e9") }), "p1:66666666": konto({ gruppe: "e1", zustaendigkeitVorbereitet: vb("e2") }) };
    const r = lauf(betrieb(), k);
    expect(zugang(r, "77777777")).toMatchObject({ vorbereitetUngueltig: true, mehrdeutig: true });
    expect(zugang(r, "77777777").nachherVorbereitet.umfang).toBe("minimal");
    expect(zugang(r, "66666666")).toMatchObject({ vorbereitetUngueltig: false, mehrdeutig: false, abweichung: true });
    expect(r.offen).toBe(2);                                                              // veraltet plus Abweichung
    const alleEinheit = lauf(betrieb({ einheiten: [{ id: "e1", name: "E1" }, { id: "ALLE", name: "Alle" }] }), { "p1:55555555": konto({ gruppe: "e1", zustaendigkeitVorbereitet: vb("ALLE") }) });
    expect(zugang(alleEinheit, "55555555").vorbereitetUngueltig).toBe(true);
  });
  it("I9 (Opus 6) personengebunden: die aktuelle Zugehörigkeit zählt; mehrere aktuelle Einheiten sind mehrdeutig", () => {
    const br = (zugehoerigkeit, extra = {}) => lauf(betrieb({ personen: [{ ...person("r1", "betriebsrat", null), zugehoerigkeit, ...extra }, person("a1", "mitarbeiter", "e1")] }), konten()).personengebunden[0];
    expect(br([{ ab: "2020-01-01", einheitId: "e1" }, { ab: "2026-01-01", einheitId: "e2" }])).toMatchObject({ einheit: "e2", einheitFehlt: false, mehrdeutig: false });
    expect(br([{ ab: "2020-01-01", einheitId: "e1" }, { ab: "2027-01-01", einheitId: "e2" }])).toMatchObject({ einheit: "e1", mehrdeutig: false });   // künftiger Wechsel zählt noch nicht
    expect(br([{ ab: "2026-01-01", einheitId: "e1" }, { ab: "2026-01-01", einheitId: "e2" }])).toMatchObject({ einheit: null, mehrdeutig: true });
    expect(br([{ ab: "2027-01-01", einheitId: "e1" }])).toMatchObject({ einheit: null, einheitFehlt: true });   // noch keine aktuelle Zuordnung
    const r = lauf(betrieb({ personen: [{ ...person("r1", "betriebsrat", null), zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }, { ab: "2026-01-01", einheitId: "e2" }] }] }), konten());
    expect(r.offen).toBe(3);                                                              // keine, unbekannt und die mehrdeutige Person
  });
  it("I2 Mehrdeutiges ist gekennzeichnet", () => {
    const r = lauf();
    expect(zugang(r, "cccccccc").art).toBe("keine");
    expect(zugang(r, "dddddddd").art).toBe("unbekannt");
    expect(zugang(r, "cccccccc").mehrdeutig).toBe(true);
    expect(zugang(r, "dddddddd").mehrdeutig).toBe(true);
    expect(zugang(r, "aaaaaaaa").mehrdeutig).toBe(false);
    expect(r.offen).toBe(2);
    expect(r.zugaenge.map((z) => z.kennung)).not.toContain("ffffffff");     // fremder Betrieb
    const mitAlleEinheit = lauf(betrieb({ einheiten: [{ id: "e1", name: "E1" }, { id: "ALLE", name: "Alle" }] }));
    expect(zugang(mitAlleEinheit, "bbbbbbbb").art).toBe("mehrdeutig");
    expect(zugang(mitAlleEinheit, "bbbbbbbb").nachherEingeraeumt.umfang).toBe("minimal");
    const doppelt = lauf(betrieb({ einheiten: [{ id: "e1", name: "E1" }, { id: "e1", name: "E1 doppelt" }] }));
    expect(zugang(doppelt, "aaaaaaaa").mehrdeutig).toBe(true);
  });
  it("I3 Personengebundene Zugänge stehen getrennt und bleiben unberührt", () => {
    const r = lauf();
    expect(r.zugaenge.map((z) => z.kennung)).not.toContain("eeeeeeee");
    expect(r.personengebunden).toEqual([{ kennung: "eeeeeeee", personId: "r1", einheit: "e1", wirkung: "unberuehrt", einheitFehlt: false, mehrdeutig: false }]);
    const ohneEinheit = lauf(betrieb({ personen: [person("r1", "betriebsrat", null), person("a1", "mitarbeiter", "e1")] }));
    expect(ohneEinheit.personengebunden[0].einheitFehlt).toBe(true);
    expect(ohneEinheit.offen).toBe(3);                                      // zwei Zugänge ohne eindeutige Einräumung plus die fehlende Einheit
  });
  it("I4 ändert nichts; die Grundlage ohne Begrenzung hängt nicht vom Schalter ab", () => {
    const b = tief(betrieb()), k = tief(konten());
    const davor = JSON.stringify([b, k]);
    delete process.env.CENTRIC_BR_GELTUNG_SERVER;
    const aus = lauf(b, k);
    process.env.CENTRIC_BR_GELTUNG_SERVER = "true";
    const an = lauf(b, k);
    expect(JSON.stringify([b, k])).toBe(davor);
    expect(aus.begrenzungAktiv).toBe(false);
    expect(an.begrenzungAktiv).toBe(true);
    for (const z of aus.zugaenge) {
      const y = zugang(an, z.kennung);
      expect(y.ohneBegrenzung, z.kennung).toEqual(z.ohneBegrenzung);
      expect(y.nachherEingeraeumt, z.kennung).toEqual(z.nachherEingeraeumt);       // die Wirkung bei Aktivierung bleibt dieselbe
    }
  });
  it("I10 (Opus 7) heute stimmt auch bei schon aktiver Begrenzung: heute gleich nachher, nichts ändert sich mehr", () => {
    process.env.CENTRIC_BR_GELTUNG_SERVER = "true";
    const r = lauf();
    const e1 = zugang(r, "aaaaaaaa"), alle = zugang(r, "bbbbbbbb"), keine = zugang(r, "cccccccc");
    expect(e1.heute.umfang).toBe("einheit:e1");
    expect(e1.heute).toEqual(e1.nachherEingeraeumt);
    expect(e1.ohneBegrenzung.umfang).toBe("betriebsweit");
    expect(e1.aenderung).toEqual({});
    expect(alle.heute.umfang).toBe("betriebsweit");
    expect(keine.heute.umfang).toBe("minimal");
    delete process.env.CENTRIC_BR_GELTUNG_SERVER;
    expect(zugang(lauf(), "aaaaaaaa").heute.umfang).toBe("betriebsweit");               // noch nicht aktiv: heute betriebsweit
  });
  it("I5 keine Codes, keine Prüfsummen, keine Personennamen", () => {
    const text = JSON.stringify(lauf());
    expect(text).not.toContain("p1:"); // kollision-ok: feste Testkennung der Person, kommt im Text nur als Personenbezug vor
    expect(text).not.toContain("Nachname");
    expect(text).not.toContain("Vl1"); // kollision-ok: feste Testkennung der Person, kommt im Text nur als Personenbezug vor
  });
});
