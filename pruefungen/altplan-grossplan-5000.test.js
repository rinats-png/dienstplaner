/* ==========================================================================
   Altplanimport Großpläne (>= 250 Personen / 5.000+ Dienste, Chunking)

   Prüft:
   - ALTPLAN_GRENZEN.zeilen bleibt bewusst 1.500 (kein blindes Anheben);
     chunkweise Verarbeitung deckt 250 Personen × 22 Dienste (= 5.500 Dienste)
     vollständig ab: 0 still verlorene, 0 doppelte Dienste, Laufzeit/Speicher gemessen.
   - Globale Regeln über Abschnitts- (> 1.500 Zeilen), Monats- und Jahresgrenzen
     (2026-12-31 → 2027-01-01): Doppelbelegung, Ruhezeit und Dienstfolge.
   - Verlustfreie Chunk-Zusammenführung (fuehreTeilergebnisseZusammen): dedupliziert
     identische Quell-Einträge und identische Blatt-Metadaten, bewahrt Mehrfachschichten,
     markiert fehlgeschlagene/unvollständige Teilblöcke fail-closed (`komplett: false`).
   - Abgeschnittenes KI-Zeitfenster (> 62 Tage, Mock-Dispatcher, 0 Live-Calls):
     explizit in `vollstaendigkeit.kiZeitfensterAbgeschnitten` UND in
     `zusammenfassung.kennzeichnung` gekennzeichnet.
   - Obergrenze `gesamtZeilen` (20.001) bleibt fail-closed `KI_EINGABE`.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { altplanVorschau, ALTPLAN_GRENZEN } from "../server/lib/intelligence/funktionen/altplan.mjs";
import { altplanTabelleMaskieren } from "../server/lib/intelligence/funktionen/altplan-maskierung.mjs";
import { sperrlisteBilden } from "../server/lib/intelligence/leckpruefung.mjs";
import {
  erstelleZellEintrag,
  fuehreTeilergebnisseZusammen,
  gruppiereNachPersonDatum,
} from "../server/lib/import/altplan-modell.mjs";
import { bestand, S } from "./intelligence-gateway-fixture.mjs";

const AN = { prozess: () => "an", laufzeit: () => "an" };
const HEUTE = "2026-12-15";

function baueGrossbetrieb(anzahlPersonen = 250, extra = {}) {
  const personen = [];
  for (let i = 1; i <= anzahlPersonen; i++) {
    const id = `p${String(i).padStart(3, "0")}`;
    personen.push({
      id,
      personalnummer: String(200000 + i),
      vorname: `Vor${i}`,
      nachname: `Nach${i}`,
      rolle: i === 1 ? "leitung" : "mitarbeiter",
      bereich: "e1",
      wochenstunden: 38,
      imSchichtdienst: false,
      qualifikationen: [],
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
    });
  }
  return {
    id: "m1",
    name: "Grossklinik Synthetik",
    einheiten: [{ id: "e1", name: "Station" }],
    bundesland: "NW",
    einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 },
    qualifikationen: [],
    dienstarten: [
      { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
      { id: "S", kurz: "S", name: "Spät", start: "14:00", ende: "22:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
      { id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "06:00", nacht: true, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    ],
    personen,
    abweichungen: {},
    abwesenheiten: [],
    krankmeldungen: [],
    ...extra,
  };
}

function monatTage(jahr, monat, anzahl) {
  const tage = [];
  for (let d = 1; d <= anzahl; d++) {
    tage.push(`${jahr}-${String(monat).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  }
  return tage;
}

afterEach(() => { vi.restoreAllMocks(); });

describe("Altplan Großpläne (>= 250 Personen / 5.000+ Dienste, Chunking)", () => {
  it("verarbeitet 250 Personen × 22 Dienste (= 5.500 Dienste) chunkweise ohne stillen Verlust oder Duplikate", async () => {
    // Basisgrenze darf nicht blind hochgesetzt werden; Chunking trägt Großpläne.
    expect(ALTPLAN_GRENZEN.zeilen).toBe(1500);
    expect(ALTPLAN_GRENZEN.chunkZeilen).toBe(1500);
    expect(ALTPLAN_GRENZEN.gesamtZeilen).toBe(20_000);

    const b = baueGrossbetrieb(250);
    const tage = monatTage(2026, 12, 26);
    // 22 konfliktfreie Dienste je Person: 4 Blöcke à 5 Tage + 2 Tage (mit je 1 Ruhetag dazwischen), nur F -> keine Ruhezeit-/Folgekonflikte.
    const aktivTage = [
      ...tage.slice(0, 5),
      ...tage.slice(6, 11),
      ...tage.slice(12, 17),
      ...tage.slice(18, 23),
      tage[24],
      tage[25],
    ];
    expect(aktivTage).toHaveLength(22);

    const zeilen = [];
    for (let i = 1; i <= 250; i++) {
      const pnr = String(200000 + i);
      for (const datum of aktivTage) {
        zeilen.push({ personalnummer: pnr, datum, kuerzel: "F" });
      }
    }
    expect(zeilen).toHaveLength(5500);

    const heapVor = process.memoryUsage().heapUsed;
    const t0 = performance.now();
    const res = await altplanVorschau({
      sitzung: S.leitung,
      anfrage: { zeilen },
      heute: HEUTE,
      ladeBestand: async () => bestand(b),
      schalter: AN,
      funktionenFreigegeben: ["F7A"],
    });
    const dauerMs = performance.now() - t0;
    const heapDeltaMb = (process.memoryUsage().heapUsed - heapVor) / (1024 * 1024);

    console.info(`[ALTPLAN-5500] zeilen=${zeilen.length} dauerMs=${dauerMs.toFixed(1)} heapDeltaMb=${heapDeltaMb.toFixed(2)}`);

    expect(res.vollstaendigkeit).toEqual({
      verarbeitet: 5500,
      gesamt: 5500,
      komplett: true,
      abgeschnitten: false,
      kiZeitfensterAbgeschnitten: false,
    });
    expect(res.zahlen).toMatchObject({
      gesamt: 5500,
      zugeordnet: 5500,
      abwesenheit: 0,
      unbekanntKuerzel: 0,
      mehrdeutigKuerzel: 0,
      unbekanntePerson: 0,
      mehrdeutigePerson: 0,
      doppelt: 0,
    });
    expect(res.konflikteStatus).toBe("ok");
    expect(res.unterschied.zeilen).toHaveLength(5500);

    // Exakte Mengenprüfung: alle 5.500 (personId, datum)-Paare genau einmal vertreten.
    const gesehen = new Set(res.unterschied.zeilen.map((z) => `${z.personId}|${z.datum}`));
    expect(gesehen.size).toBe(5500);
    expect(res.einstufung.sicher.length + res.einstufung.bittePruefen.length).toBe(5500);
    expect(res.einstufung.nichtErkannt).toEqual([]);
    expect(dauerMs).toBeLessThan(30_000);
    expect(heapDeltaMb).toBeLessThan(256);
  }, 45_000);

  it("wendet globale Regeln über Chunk- (> 1.500), Monats- und Jahresgrenzen hinweg an", async () => {
    const b = baueGrossbetrieb(250);
    const zeilen = [];

    // 1.500 Füllzeilen in Chunk 1 + Cross-Chunk-Duplikat für p002 am 2026-12-20 (Zeile 1 in Chunk 1, Zeile 1501 in Chunk 2).
    zeilen.push({ personalnummer: "200002", datum: "2026-12-20", kuerzel: "F" });
    for (let i = 0; i < 1499; i++) {
      const pIdx = Math.floor(i / 10) + 10;
      const tag = `2026-12-${String((i % 10) * 2 + 1).padStart(2, "0")}`;
      zeilen.push({ personalnummer: String(200000 + pIdx), datum: tag, kuerzel: "F" });
    }
    // Chunk 2 (ab Zeile 1501): Duplikat zu Zeile 1
    zeilen.push({ personalnummer: "200002", datum: "2026-12-20", kuerzel: "S" });

    // Jahresgrenze: Spät am 2026-12-31 -> Früh am 2027-01-01 (nur 8 h Ruhezeit < 11 h) für p003.
    zeilen.push({ personalnummer: "200003", datum: "2026-12-31", kuerzel: "S" });
    zeilen.push({ personalnummer: "200003", datum: "2027-01-01", kuerzel: "F" });

    // Monats-/Jahresgrenze: 7 Tage Früh in Folge (2026-12-27..2027-01-02, maxFolge = 6) für p004.
    for (const d of ["2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]) {
      zeilen.push({ personalnummer: "200004", datum: d, kuerzel: "F" });
    }

    const res = await altplanVorschau({
      sitzung: S.leitung,
      anfrage: { zeilen },
      heute: HEUTE,
      ladeBestand: async () => bestand(b),
      schalter: AN,
      funktionenFreigegeben: ["F7A"],
    });

    expect(res.vollstaendigkeit.verarbeitet).toBe(zeilen.length);
    expect(res.vollstaendigkeit.komplett).toBe(true);
    expect(res.zahlen.doppelt).toBe(2);
    expect(res.nichtZugeordnet.zeilenDoppelt).toEqual([1, 1501]);
    expect(res.konflikteStatus).toBe("ok");
    expect(res.konflikte.some((k) => k.art === "ruhezeit" && k.personId === "p003" && k.datum === "2027-01-01")).toBe(true);
    expect(res.konflikte.some((k) => k.art === "folge" && k.personId === "p004")).toBe(true);
  }, 30_000);

  it("kennzeichnet ein abgeschnittenes KI-Zeitfenster (> 62 Tage) ausdrücklich auch in der Zusammenfassung", async () => {
    const b = baueGrossbetrieb(3);
    const sperrliste = sperrlisteBilden(b, { raum: S.leitung.bestand });
    const maskiert = altplanTabelleMaskieren({
      tabelle: [["Personalnummer", "Datum", "Dienst"], ["200001", "01.11.2026", "F"]],
      sperrliste,
      proben: 0,
    });
    expect(maskiert.ok).toBe(true);

    const dispatcher = {
      status: () => ({ bereit: true }),
      ausfuehren: vi.fn(async () => ({
        ok: true,
        modus: "gemini_gateway",
        ergebnis: {
          status: "fertig",
          ergebnis: { text: "Zusammenfassung für gekapptes Zeitfenster." },
          kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: false },
        },
      })),
    };

    const res = await altplanVorschau({
      sitzung: S.leitung,
      anfrage: {
        zeilen: [
          { personalnummer: "200002", datum: "2026-11-01", kuerzel: "F" },
          { personalnummer: "200002", datum: "2027-01-15", kuerzel: "F" },
        ],
      },
      heute: HEUTE,
      ladeBestand: async () => bestand(b),
      schalter: AN,
      funktionenFreigegeben: ["F7A"],
      dispatcher,
      maskiertesPaket: JSON.stringify(maskiert.paket),
      sperrliste,
    });

    expect(dispatcher.ausfuehren).toHaveBeenCalledTimes(1);
    expect(dispatcher.ausfuehren.mock.calls[0][0].anfrage.eingabe.zeitraum).toEqual({
      von: "2026-11-01",
      bis: "2027-01-01",
    });
    expect(res.vollstaendigkeit).toEqual({
      verarbeitet: 2,
      gesamt: 2,
      komplett: false,
      abgeschnitten: false,
      kiZeitfensterAbgeschnitten: true,
    });
    expect(res.zusammenfassung.kennzeichnung).toMatchObject({
      kiGestuetzt: true,
      entwurf: true,
      veroeffentlicht: false,
      zeitfensterAbgeschnitten: true,
      zeitfenster: {
        von: "2026-11-01",
        bis: "2027-01-01",
        angefordertBis: "2027-01-15",
        maxTage: 62,
      },
    });
  });

  it("führt Teilblöcke verlustfrei zusammen und markiert unvollständige/fehlgeschlagene Teilverarbeitung niemals als komplett", () => {
    const tage = monatTage(2026, 12, 22);
    const blatt = { name: "Dezember 2026", klassifikation: "aktiv" };
    const alleEintraege = [];
    for (let i = 1; i <= 250; i++) {
      for (let t = 0; t < tage.length; t++) {
        alleEintraege.push(erstelleZellEintrag({
          personId: `p${i}`,
          datum: tage[t],
          zustand: "dienst",
          kuerzel: "F",
          beginn: "06:00",
          ende: "14:00",
          quelle: {
            format: "xlsx",
            blatt: "Dezember 2026",
            zeile: i + 1,
            spalte: t + 2,
            erkannteRolle: "daten",
            zuordnungsgrund: "tabellenzelle",
            status: "eindeutig",
            originalText: "F",
          },
        }));
      }
    }
    expect(alleEintraege).toHaveLength(5500);

    const teile = [];
    for (let s = 0; s < alleEintraege.length; s += 1500) {
      const slice = alleEintraege.slice(s, s + 1500);
      teile.push({
        ok: true,
        blaetter: [s === 0 ? blatt : { klassifikation: "aktiv", name: "Dezember 2026" }],
        eintraege: slice,
        ausgelasseneBereiche: [],
        hinweise: [],
        vollstaendigkeit: { verarbeitet: slice.length, gesamt: slice.length, abgeschnitten: false, kiZeitfensterAbgeschnitten: false },
      });
    }
    const zusammen = fuehreTeilergebnisseZusammen(teile);
    expect(zusammen.ok).toBe(true);
    expect(zusammen.eintraege).toHaveLength(5500);
    expect(zusammen.blaetter).toHaveLength(1);
    expect(zusammen.vollstaendigkeit).toEqual({
      verarbeitet: 5500,
      gesamt: 5500,
      komplett: true,
      abgeschnitten: false,
      kiZeitfensterAbgeschnitten: false,
    });
    expect(gruppiereNachPersonDatum(zusammen.eintraege).size).toBe(5500);

    // Ein fehlgeschlagener Teilblock darf niemals komplett=true ergeben.
    const mitFehler = fuehreTeilergebnisseZusammen([
      teile[0],
      { ok: false, blaetter: [blatt], eintraege: [], ausgelasseneBereiche: [], hinweise: [], vollstaendigkeit: { verarbeitet: 0, gesamt: 0, abgeschnitten: false, kiZeitfensterAbgeschnitten: false } },
    ]);
    expect(mitFehler.ok).toBe(false);
    expect(mitFehler.vollstaendigkeit.komplett).toBe(false);

    // Ein Teilblock mit explizit komplett=false bleibt fail-closed komplett=false.
    const mitTeilflag = fuehreTeilergebnisseZusammen([
      {
        ok: true,
        blaetter: [blatt],
        eintraege: [alleEintraege[0]],
        ausgelasseneBereiche: [],
        hinweise: [],
        vollstaendigkeit: { verarbeitet: 1, gesamt: 1, komplett: false, abgeschnitten: false, kiZeitfensterAbgeschnitten: false },
      },
    ]);
    expect(mitTeilflag.vollstaendigkeit.komplett).toBe(false);

    // String-"false" bei ok, fehlende vollstaendigkeit+eintraege und ungültiges Blatt bleiben fail-closed.
    const mitStringFalse = fuehreTeilergebnisseZusammen([{ ok: "false", blaetter: [blatt], eintraege: [alleEintraege[0]] }]);
    expect(mitStringFalse.ok).toBe(false);
    expect(mitStringFalse.vollstaendigkeit.komplett).toBe(false);

    const ohneMetadaten = fuehreTeilergebnisseZusammen([{ ok: true }]);
    expect(ohneMetadaten.vollstaendigkeit.komplett).toBe(false);

    const mitKaputtemBlatt = fuehreTeilergebnisseZusammen([{ ok: true, blaetter: ["kaputt"], eintraege: [alleEintraege[0]] }]);
    expect(mitKaputtemBlatt.ok).toBe(false);
    expect(mitKaputtemBlatt.vollstaendigkeit.komplett).toBe(false);
    expect(mitKaputtemBlatt.blaetter).toHaveLength(0);
  });

  it("weist Pläne oberhalb von ALTPLAN_GRENZEN.gesamtZeilen (20.000) fail-closed mit KI_EINGABE ab", async () => {
    const b = baueGrossbetrieb(2);
    const zeilen = Array.from({ length: ALTPLAN_GRENZEN.gesamtZeilen + 1 }, () => ({
      personalnummer: "200002",
      datum: "2026-12-01",
      kuerzel: "F",
    }));
    let code = null;
    try {
      await altplanVorschau({
        sitzung: S.leitung,
        anfrage: { zeilen },
        heute: HEUTE,
        ladeBestand: async () => bestand(b),
        schalter: AN,
        funktionenFreigegeben: ["F7A"],
      });
    } catch (e) {
      code = e.code;
    }
    expect(code).toBe("KI_EINGABE");
  });
});
