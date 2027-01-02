/* ==========================================================================
   P28-C13 — Härtung 07.03 (Betriebsmittel je Person & Bestand) und
   08.02 (Bereichsbindung Schichtverantwortung & Betriebsrats-Geltungsbereich)

   Prüft fail-closed-Verhalten ohne Geltungsbereich/ohne Person, Schutz vor
   unbefugter Bereichsüberschreitung (Pool-Einheit, doppelte Einheiten, „ALLE“,
   Leerraum-Kennungen), Kürzung und Rückschreiben von Betriebsmitteln sowie
   Filterung von `kompetenzen.zugedacht` und verwaisten Personenkennungen im
   Betriebsrats-Geltungsbereich. Nur synthetische Daten, feste Uhr.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import {
  betriebSicht,
  bestandSicht,
  betriebSichtSchicht,
  schichtKontext,
  umfangVon,
  betriebsmittelSicht,
  betriebsmittelGekuerzt,
  BETRIEBSMITTEL_FELDER_SICHT,
  brGeltung,
  brGeltungFiltern,
  brGeltungTagFuer,
  BR_BETRIEBSWEIT,
} from "../server/lib/sicht.mjs";
import {
  eigeneEinheit,
  schichtBereich,
  imEigenenBereich,
  einheitZusammen,
  eigenesZusammen,
} from "../server/lib/rechte.mjs";
import {
  brEinheitWert,
  brEinheitArt,
  brZugangsInventur,
} from "../server/lib/br-einheit.mjs";
import { vertretungInventur } from "../server/lib/br-inventur.mjs";
import { akteurAusSitzung, vorgaengeSichtbar } from "../server/lib/mitbestimmung-weg.mjs";
import { anlagenWaisenschutz } from "../server/lib/modul-anlagen.mjs";

const HEUTE = "2026-10-15";
const JETZT_MS = Date.parse(`${HEUTE}T09:00:00.000Z`);
const GEHEIM_C13 = "GEHEIM-C13-VERWEIS";
const BR_SCHALTER = "CENTRIC_BR_GELTUNG_SERVER";

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT_MS));
});
afterEach(() => {
  delete process.env[BR_SCHALTER];
});
afterAll(() => {
  vi.useRealTimers();
});

const person = (id, rolle, einheit, extra = {}) => ({
  id,
  vorname: `Vor-${id}`,
  nachname: `Nach-${id}`,
  rolle,
  bereich: einheit,
  status: "aktiv",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }],
  ...extra,
});

const basisBetrieb = (extra = {}) => ({
  id: "mand-c13",
  name: "Haus Synthetisch C13",
  einheiten: [
    { id: "einheit-nord", name: "Nord" },
    { id: "einheit-sued", name: "Sued" },
    { id: "einheit-pool", name: "Pool", pool: true },
  ],
  dienstarten: [{ id: "FRUEH", name: "Fruehdienst", start: "06:00", ende: "14:00" }],
  qualifikationen: [],
  personen: [
    person("sv-nord", "subplaner", "einheit-nord"),
    person("sv-pool", "subplaner", "einheit-pool"),
    person("ma-nord", "mitarbeiter", "einheit-nord"),
    person("ma-sued", "mitarbeiter", "einheit-sued"),
    person("ma-pool", "mitarbeiter", "einheit-pool"),
    person("br-gremium", "betriebsrat", "einheit-nord"),
  ],
  betriebsmittel: [
    { id: "bm-frei", art: "schluessel", name: "Lager", kennung: "K-FREI", personId: null, seit: null, notiz: GEHEIM_C13 },
    { id: "bm-eigen", art: "fahrzeug", name: "Bus Nord", kennung: "K-EIG", personId: "ma-nord", seit: "2026-09-01", grundlage: GEHEIM_C13 },
    { id: "bm-sv", art: "geraet", name: "Funk SV", kennung: "K-SV", personId: "sv-nord", seit: "2026-09-02", notiz: GEHEIM_C13 },
    { id: "bm-sued", art: "schluessel", name: "Tor Sued", kennung: "K-SUED", personId: "ma-sued", seit: "2026-09-03", notiz: GEHEIM_C13 },
    { id: "bm-pool", art: "geraet", name: "Funk Pool", kennung: "K-POOL", personId: "ma-pool", seit: "2026-09-04", notiz: GEHEIM_C13 },
  ],
  kompetenzen: [
    { id: "komp-1", name: "Anlage A", art: "geraet", betriebsmittelId: "anl-ref", zugedacht: ["ma-nord", "ma-sued", "geloescht-pers"], personIds: ["ma-nord", "ma-sued", "geloescht-pers"] },
    { id: "komp-2", name: "Nur Katalog", art: "geraet", betriebsmittelId: "bm-frei" },
  ],
  abweichungen: {
    "ma-nord|2026-10-15": "FRUEH",
    "ma-sued|2026-10-15": "FRUEH",
    "geloescht-pers|2026-10-15": "FRUEH",
    "geloescht-ohne-pipe": "FRUEH",
  },
  abwesenheiten: [
    { id: "abw-nord", personId: "ma-nord", von: "2026-10-10", bis: "2026-10-12", art: "urlaub" },
    { id: "abw-del", personId: "geloescht-pers", von: "2026-10-10", bis: "2026-10-12", art: "urlaub" },
  ],
  einarbeitung: [
    { personId: "ma-nord", mentorId: "ma-sued", von: "2026-10-01", bis: "2026-10-31" },
    { mentorId: "geloescht-pers", von: "2026-10-01", bis: "2026-10-31" },
  ],
  ausschreibungen: [
    { id: "as-1", datum: "2026-10-15", dienstId: "FRUEH", status: "vergeben", vergebenAn: "geloescht-pers", vergebenZeit: "10:00", bewerbungen: [{ personId: "geloescht-pers" }] },
  ],
  ...extra,
});

describe("07.03 Betriebsmittelverwaltung je Person & Bestand (fail-closed)", () => {
  it("betriebsmittelSicht filtert strikt auf Positivliste und verwirft Zusatzfelder", () => {
    const roh = { id: "bm-x", art: "anlage", name: "Presse", kennung: "P-1", personId: "ma-nord", seit: "2026-09-01", grundlage: GEHEIM_C13, mindestBesetzung: { FRUEH: 2 }, notiz: GEHEIM_C13 };
    const s = betriebsmittelSicht(roh);
    expect(Object.keys(s)).toEqual([...BETRIEBSMITTEL_FELDER_SICHT]);
    expect(JSON.stringify(s)).not.toContain(GEHEIM_C13);
  });

  it("betriebsmittelGekuerzt: Einträge ohne gültige Kennung kollidieren nicht mit gespeicherten Einträgen ohne Kennung", () => {
    const altOhneId = { art: "schluessel", name: "Altes Mittel", kennung: "ALT", personId: null, seit: null, notiz: GEHEIM_C13 };
    const neuOhneId = { art: "schluessel", name: "Neues Mittel", kennung: "NEU", personId: null, seit: null };
    const erg = betriebsmittelGekuerzt([altOhneId], [neuOhneId]);
    expect(erg).toEqual([neuOhneId]);
    expect(erg[0]).not.toBe(altOhneId);
  });

  it("Mitarbeiter-Sicht: ohne Person fail-closed leer; mit Person nur eigene + Bestand, ohne Nicht-Objekte und Zusatzfelder", () => {
    const m = basisBetrieb({ betriebsmittel: [...basisBetrieb().betriebsmittel, "ungueltig-eintrag", null] });
    for (const p of [null, undefined, "", "   "]) {
      const s = betriebSicht(m, { rolle: "mitarbeiter", person: p });
      expect(s.betriebsmittel, JSON.stringify(p)).toEqual([]);
    }
    const ma = betriebSicht(m, { rolle: "mitarbeiter", person: "ma-nord" });
    expect(ma.betriebsmittel.map((x) => x.id)).toEqual(["bm-frei", "bm-eigen"]);
    expect(JSON.stringify(ma.betriebsmittel)).not.toContain(GEHEIM_C13);
    expect(betriebSicht(m, { rolle: "betriebsrat", person: "br-gremium" }).betriebsmittel).toEqual([]);
  });

  it("SV-Sicht: ohne Person fail-closed leer; mit gültigem Bereich nur eigen + Bereich + Bestand (kein Pool/Fremd)", () => {
    const m = basisBetrieb({ betriebsmittel: [...basisBetrieb().betriebsmittel, "ungueltig-eintrag"] });
    for (const p of [null, undefined, "", "   "]) {
      const s = betriebSichtSchicht(m, schichtKontext(m, { rolle: "subplaner", person: p }, "einheit-nord", HEUTE));
      expect(s.betriebsmittel, JSON.stringify(p)).toEqual([]);
    }
    const sv = betriebSichtSchicht(m, schichtKontext(m, { rolle: "subplaner", person: "sv-nord" }, "einheit-nord", HEUTE));
    expect(sv.betriebsmittel.map((x) => x.id)).toEqual(["bm-frei", "bm-eigen", "bm-sv"]);
    expect(JSON.stringify(sv.betriebsmittel)).not.toContain("bm-sued");
    expect(JSON.stringify(sv.betriebsmittel)).not.toContain("bm-pool");
    expect(JSON.stringify(sv.betriebsmittel)).not.toContain(GEHEIM_C13);
  });

  it("Schreibschutz & Waisenschutz: Mitarbeiter/SV ändern keine Betriebsmittel; referenzierte Anlage bleibt geschützt", () => {
    const m = basisBetrieb({
      betriebsmittel: [{ id: "anl-ref", art: "anlage", name: "Presse Referenz" }],
    });
    expect(eigenesZusammen(m, { betriebsmittel: [] }, "ma-nord")).toEqual({});
    const svRes = einheitZusammen(m, { ...m, betriebsmittel: [] }, { rolle: "subplaner", person: "sv-nord" });
    expect(svRes.ok).toBe(false);
    expect(anlagenWaisenschutz({ ...m, betriebsmittel: [] }, m).grund).toContain("Anlage A");
  });
});

describe("08.02 Bereichsbindung Schichtverantwortung (fail-closed)", () => {
  it("eigeneEinheit weist fehlenden Betrieb, Leerraum und „ALLE“ fail-closed ab; Pool-Duplikate bleiben in schichtBereich/imEigenenBereich gesperrt", () => {
    const mPoolDoppelt = basisBetrieb({ einheiten: [{ id: "einheit-nord" }, { id: "einheit-nord", pool: true }] });
    expect(eigeneEinheit(null, person("sv-nord", "subplaner", "einheit-nord"))).toBeNull();
    expect(eigeneEinheit({ einheiten: null }, person("sv-nord", "subplaner", "einheit-nord"))).toBeNull();
    expect(eigeneEinheit(basisBetrieb(), person("sv-alle", "subplaner", "ALLE"))).toBeNull();
    expect(eigeneEinheit(basisBetrieb(), person("sv-leer", "subplaner", "   "))).toBeNull();
    expect(eigeneEinheit(basisBetrieb(), person("sv-nord", "subplaner", "einheit-nord"))).toBe("einheit-nord");
    /* Doppelte Einheit mit Pool-Eintrag: kein Bereichs-Ausbruch (schichtBereich & imEigenenBereich strikt false). */
    const svNord = { rolle: "subplaner", person: "sv-nord" };
    expect(schichtBereich(mPoolDoppelt, svNord)("ma-nord", HEUTE)).toBe(false);
    expect(imEigenenBereich(mPoolDoppelt, "sv-nord", "ma-nord")).toBe(false);
  });

  it("schichtKontext & umfangVon: „ALLE“, Leerraum, NaN, Pool-Einheit und fehlende Sitzung werden fail-closed abgewiesen", () => {
    const m = basisBetrieb();
    for (const e of [null, undefined, "", "   ", BR_BETRIEBSWEIT, "einheit-pool", Number.NaN, { id: "einheit-nord" }]) {
      const ctx = schichtKontext(m, { rolle: "subplaner", person: "sv-pool" }, e, HEUTE);
      expect(ctx.eigene, JSON.stringify(e)).toBeNull();
      expect(umfangVon(m.personen.find((p) => p.id === "ma-pool"), ctx)).toBe("fremd");
    }
    const ctxNull = schichtKontext(m, null, "einheit-nord", HEUTE);
    expect(ctxNull.ich).toBeNull();
    expect(umfangVon(m.personen.find((p) => p.id === "sv-nord"), ctxNull)).toBe("fremd");
    const ctxBlank = schichtKontext(m, { rolle: "subplaner", person: "   " }, "einheit-nord", HEUTE);
    expect(umfangVon({ id: "   " }, ctxBlank)).toBe("fremd");
  });

  it("Pool-Einheit als eigener Bereich: schichtBereich, imEigenenBereich und einheitZusammen sperren fremde Pool-Personen", () => {
    const m = basisBetrieb();
    const bereichFn = schichtBereich(m, { rolle: "subplaner", person: "sv-pool" });
    expect(bereichFn("sv-pool", HEUTE)).toBe(true);
    expect(bereichFn("ma-pool", HEUTE)).toBe(false);
    expect(imEigenenBereich(m, "sv-pool", "ma-pool")).toBe(false);
    const put = einheitZusammen(m, {
      ...m,
      abweichungen: { ...m.abweichungen, "ma-pool|2026-10-15": "FRUEH" },
    }, { rolle: "subplaner", person: "sv-pool" });
    expect(put.ok).toBe(false);
  });

  it("betriebSicht ohne Sitzungsobjekt gibt fail-closed leeres Objekt zurück", () => {
    expect(betriebSicht(basisBetrieb(), null)).toEqual({});
    expect(betriebSicht(basisBetrieb(), undefined)).toEqual({});
  });
});

describe("08.02 Betriebsrats-Geltungsbereich (fail-closed)", () => {
  it("brGeltung weist Leerraum, NaN/Infinity, doppelte Einheit und „ALLE“-Kollision ab", () => {
    const m = basisBetrieb();
    for (const e of [null, undefined, "", "   ", Number.NaN, Number.POSITIVE_INFINITY, "unbekannte-einheit"]) {
      expect(brGeltung(m, { einheit: e }), String(e)).toEqual({ einheit: null });
    }
    const mAlle = basisBetrieb({ einheiten: [...m.einheiten, { id: "ALLE", name: "Alle-Einheit" }] });
    expect(brGeltung(mAlle, { einheit: "ALLE" })).toEqual({ einheit: null });
    expect(brGeltung(m, { einheit: "einheit-nord" })).toEqual({ einheit: "einheit-nord" });
  });

  it("Leerraum-Person in BR-Sitzung gilt als ohne Person und wird bei aktivem Schalter gefiltert", () => {
    process.env[BR_SCHALTER] = "true";
    const m = basisBetrieb();
    const erg = bestandSicht({ version: 9, stand: 1, mandanten: [m] }, { rolle: "betriebsrat", person: "   ", einheit: "einheit-nord" }, m).mandanten[0];
    expect(erg.sichtGeltung).toEqual({ einheit: "einheit-nord" });
    expect(erg.personen.map((p) => p.id)).toContain("ma-nord");
    expect(erg.personen.map((p) => p.id)).not.toContain("ma-sued");
    expect(typeof brGeltungTagFuer(m, { rolle: "betriebsrat", person: "   ", einheit: "einheit-nord" })).toBe("function");
  });

  it("BR_GELTUNG_REGELN.kompetenzen filtert zugedacht und personIds auf den Geltungsbereich", () => {
    process.env[BR_SCHALTER] = "true";
    const m = basisBetrieb();
    const sichtNord = bestandSicht({ version: 9, stand: 1, mandanten: [m] }, { rolle: "betriebsrat", person: null, einheit: "einheit-nord" }, m).mandanten[0];
    expect(sichtNord.kompetenzen[0].zugedacht).toEqual(["ma-nord", "geloescht-pers"]);
    expect(sichtNord.kompetenzen[0].personIds).toEqual(["ma-nord", "geloescht-pers"]);
    expect(sichtNord.kompetenzen[1].id).toBe("komp-2");

    const sichtOhne = bestandSicht({ version: 9, stand: 1, mandanten: [m] }, { rolle: "betriebsrat", person: null, einheit: null }, m).mandanten[0];
    expect(sichtOhne.kompetenzen[0].zugedacht).toEqual([]);
    expect(sichtOhne.kompetenzen[0].personIds).toEqual([]);
    expect(sichtOhne.kompetenzen[1].id).toBe("komp-2");
  });

  it("unklarer Geltungsbereich (auch „ALLE“ direkt an brGeltungFiltern) filtert auch gelöschte Personenkennungen und Nicht-Objekte", () => {
    const m = basisBetrieb();
    const brRoh = { ...betriebSicht(m, { rolle: "betriebsrat", person: null }), personen: [...m.personen, "fremder-string"] };
    for (const e of [null, BR_BETRIEBSWEIT]) {
      const gef = brGeltungFiltern(brRoh, m, e);
      expect(gef.personen.map((p) => p.id), String(e)).toEqual(["br-gremium"]);
      expect(gef.abweichungen, String(e)).toEqual({});
      expect(gef.abwesenheiten, String(e)).toEqual([]);
      expect(gef.einarbeitung[0].mentorId, String(e)).toBeNull();
      expect(gef.ausschreibungen[0].vergebenAn, String(e)).toBeNull();
      expect(gef.ausschreibungen[0].vergebenZeit, String(e)).toBeNull();
      expect(gef.ausschreibungen[0].bewerbungen, String(e)).toEqual([]);
    }
  });

  it("br-einheit, br-inventur und mitbestimmung-weg weisen Leerraum-Werte fail-closed zu/ab", () => {
    const m = basisBetrieb();
    expect(brEinheitWert("   ", m)).toBeNull();
    expect(brEinheitArt(m, { einheit: "   " })).toBe("keine");
    const konten = {
      "p1:11111111": { bestand: "raum-c13", mandantId: m.id, betrieb: 0, rolle: "betriebsrat", person: "   ", gruppe: null, angelegt: "2026-10-01T00:00:00.000Z" },
    };
    const ort = { betrieb: m, index: 0 };
    expect(brZugangsInventur(konten, "raum-c13", ort, JETZT_MS).codes).toHaveLength(1);
    const inv = vertretungInventur(konten, "raum-c13", ort, JETZT_MS);
    expect(inv.zugaenge).toHaveLength(1);
    expect(inv.personengebunden).toHaveLength(0);

    expect(akteurAusSitzung(null)).toEqual({ rolle: "", person: undefined, einheit: undefined });
    const brLeer = akteurAusSitzung({ rolle: "betriebsrat", person: null, einheit: "   " });
    expect(brLeer.einheit).toBeUndefined();
    expect(vorgaengeSichtbar([{ status: "vorgelegt", geltungsbereich: "einheit:einheit-nord" }], brLeer, HEUTE)).toEqual([]);
  });
});
