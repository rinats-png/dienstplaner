/* ==========================================================================
   Wave 30 · Worker 10 — Planer & Rechenkern (19.02, 20.01, 20.03, 22.02)

   Geprüfte Invarianten & Regressionen:
   - 19.02: RECHENPOOL_FREIGABE bleibt bis R14/Betreiberfreigabe unverändert
     "vorläufig, FREIGABE OFFEN"; rechenpoolFreigabeBericht bleibt bei
     abgeschlossenen B-4a/B-4b-Messungen aber fehlender Betreiberfreigabe
     fail-closed; einreihen() weist einzelne übergroße Bestände
     (bestandByte === Infinity) VOR structuredClone/vorschlagBasis mit
     planer-ausgelastet (grund: "speicher") ab.
   - 19.02 / 20.01: aufbewahrenBis/rueckgaengigFaellig/rueckgaengigRaeumen
     (Schaltjahr, Jahreswechsel, Monatsabschluss) sowie
     verbesserungNachrechnen (Fail-Closed bei unerlaubtem Wirkung-Feld).
   - 20.03: einsatzUebersicht bei leerem Bestand, offenem zweitem
     Stempelabschnitt ohne Erfassung (kein Crash, Ruhezeit unbekannt) und
     Prüfzustand "automatisch".
   - 22.02: verfuegbarFuer (21-Fenster-Grenzen), nachweisErfassen /
     nachweisEntscheiden (Vier-Augen, Alleinleitung, >= 72 h, Überlappung
     mit abgelehntem Eintrag) und konsistente sitzRolle in
     EinsatzNachweisKarte bei abweichender zugangRolle.
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  RECHENPOOL_FREIGABE,
  RECHENPOOL_CODES as C,
  rechenpoolErzeugen,
  rechenpoolFreigabeBericht,
} from "../server/lib/planer-rechenpool.mjs";
import { PLANER_POOL_STANDARD, SPEICHER_BUDGET, speicherBedarfMb } from "../server/lib/planer-auftrag.mjs";
import {
  RUECKGAENGIG_FELD,
  aufbewahrenBis,
  rueckgaengigFaellig,
  rueckgaengigRaeumen,
} from "../server/lib/planer-rueckgaengig.mjs";
import { verbesserungNachrechnen } from "../server/lib/engine/planer-verbessern.mjs";
import { verfuegbarFuer } from "../server/lib/engine/einsatz.mjs";
import { einsatzUebersicht } from "../server/lib/einsatz-uebersicht.mjs";
import {
  nachweisErfassen,
  nachweisEntscheiden,
  nachweiseFuerAuskunft,
} from "../server/lib/einsatz-nachweis.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { auswertungSchalterSetzen } from "../src/lib/auswertung-schalter.js";
import { VERHALTEN as V } from "./hilfen/rechenpool-testworker.mjs";
import { EinsatzNachweisKarte } from "../src/komponenten/einsatz-auswertung.jsx";

const TESTFADEN = new URL("./hilfen/rechenpool-testworker.mjs", import.meta.url);
const ARTEN = { test: ["verhalten", "wert"] };
const YM = "2026-12";
const HEUTE = "2026-11-30";

/** @type {ReturnType<typeof rechenpoolErzeugen>[]} */
let pools = [];
afterEach(async () => {
  for (const p of pools) await p.schliessen();
  pools = [];
});

describe("Wave 30 · 19.02 Rechenpool Fail-Closed & B-4/R14-Gate", () => {
  it("hält RECHENPOOL_FREIGABE offen und bewertet B-4a/B-4b ohne Betreiberfreigabe fail-closed", () => {
    expect(RECHENPOOL_FREIGABE).toBe("vorläufig, FREIGABE OFFEN");
    expect(speicherBedarfMb(PLANER_POOL_STANDARD)).toBeLessThanOrEqual(SPEICHER_BUDGET.containerMb);

    const bericht = rechenpoolFreigabeBericht(PLANER_POOL_STANDARD, {
      szenarioVieleFaden2048m: true,
      paralleleAnfragelatenz: true,
      betreiberFreigabe: false,
    });
    expect(bericht.freigabeOffen).toBe(true);
    expect(bericht.bereitFuerFreigabe).toBe(false);
    expect(bericht.restNachweise).toEqual(["BETREIBERFREIGABE_ENDWERTE"]);
  });

  it("weist einzelnen übergroßen Bestand (bestandByte === Infinity) vor structuredClone ab", () => {
    const p = rechenpoolErzeugen({
      workerDatei: TESTFADEN,
      arten: ARTEN,
      grenzen: { warteschlangeMb: 1, laufzeitMs: 60_000 },
      umgebung: () => ({}),
    });
    pools.push(p);

    // Dünn besetztes Array (> 1 MB) + nicht klonbare Funktion: würde structuredClone aufgerufen,
    // käme C.ungueltig (grund: "bestand") statt C.ausgelastet (grund: "speicher").
    const duenn = [];
    duenn[1_000_000] = 1;
    const r = p.einreihen({
      art: "test",
      besitz: { raum: "r-w30", mandantId: "m1", wer: "p:1" },
      bestand: { abweichungen: {}, duenn, nichtKlonbar: () => 1 },
      ym: YM,
      heute: HEUTE,
      optionen: { verhalten: V.echo, wert: 1 },
    });
    expect(r).toEqual({ ok: false, code: C.ausgelastet, grund: "speicher" });
    expect(p.status().zaehler.abgelehnt).toBe(1);
    expect(p.status().zaehler.abgelehntSpeicher).toBe(1);
    expect(p.status().faeden.gesamt).toBe(0);
  });
});

describe("Wave 30 · 19.02 / 20.01 Rückgängig-Fristen & Nachrechnung", () => {
  const gueltigeId = (n) => `pu-${String(n).padStart(32, "0")}`;

  it("berechnet aufbewahrenBis über Schaltjahr und Jahreswechsel korrekt und räumt fällige Sätze", () => {
    expect(aufbewahrenBis("2028-02")).toBe("2028-03-07");
    expect(aufbewahrenBis("2026-12")).toBe("2027-01-07");
    expect(aufbewahrenBis("2026-13")).toBeNull();
    expect(aufbewahrenBis("ungueltig")).toBeNull();

    const m = {
      id: "m1",
      [RUECKGAENGIG_FELD]: [
        { id: gueltigeId(1), ym: "2026-11" }, // abgelaufen am 2026-12-08
        { id: gueltigeId(2), ym: "2026-12" }, // gültig, aber Monat abgeschlossen
        { id: gueltigeId(3), ym: "2027-01" }, // gültig
        { id: "kaputt", ym: "2027-01" },      // ungültige Kennung
      ],
    };
    const f = rueckgaengigFaellig(m, "2026-12-08", { abgeschlossen: (ym) => ym === "2026-12" });
    expect(f.faellig).toBe(3);
    expect(f.rest).toEqual([{ id: gueltigeId(3), ym: "2027-01" }]);

    const leerGer = rueckgaengigRaeumen({ id: "m2", [RUECKGAENGIG_FELD]: [{ id: gueltigeId(1), ym: "2026-10" }] }, "2026-12-01");
    expect(Object.hasOwn(leerGer, RUECKGAENGIG_FELD)).toBe(false);
    const unveraendert = { id: "m3" };
    expect(rueckgaengigRaeumen(unveraendert, "2026-12-01")).toBe(unveraendert);
  });

  it("weist bei verbesserungNachrechnen vom Client mitgelieferte wirkung fail-closed ab", () => {
    const m = baueLeerenBetrieb({
      name: "W30-Test",
      branche: "pflege",
      email: "w30@example.invalid",
      land: "HE",
      raum: "r-w30",
    }).mandanten[0];
    m.personen = [{ id: "p1", status: "aktiv", eintritt: "2020-01-01", qualifikationen: [], zugehoerigkeit: [{ einheitId: m.einheiten[0].id, ab: "2020-01-01" }] }];
    m.abweichungen = { "p1|2026-12-10": m.dienstarten[0].id };
    const r = /** @type {any} */ (verbesserungNachrechnen(m, "2026-12", [
      {
        typ: "ersetzen",
        datum: "2026-12-10",
        dienstId: m.dienstarten[0].id,
        vonPersonId: "p1",
        nachPersonId: "p1",
        grund: "ruhezeit",
        wirkung: { vorher: {}, nachher: {} },
      },
    ], { heute: "2026-12-01" }));
    expect(r.ok).toBe(false);
    expect(r.grund).toBe("ergebnis_passt_nicht");
    expect(r.pruefung).toBe("form");
  });
});

describe("Wave 30 · 20.03 Einsatzauswertung-Randfälle", () => {
  it("verarbeitet leere Bestände, offene zweite Stempelabschnitte ohne Erfassung und Prüfzustand automatisch", () => {
    const p = { id: "p1", vorname: "Test", nachname: "Person", geburtstag: "1990-01-01", status: "aktiv" };
    const mLeer = { id: "m1", personen: [p], dienstarten: [], einheiten: [], einstellungen: {}, erfassung: {}, einstempeln: {} };
    expect(einsatzUebersicht(mLeer, p, "2026-12")).toMatchObject({
      person: "p1",
      monat: "2026-12",
      einsaetze: [],
      ausgelassen: 0,
      vorschlaege: [],
      ruhe: [],
      schatten: { einsaetze: 0, abweichung: { nacht: 0, sonntag: 0, feiertag: 0, samstag: 0 } },
    });
    expect(einsatzUebersicht({ ...mLeer, monatsabschluss: { "2026-12": { abgeschlossen: true } } }, p, "2026-12").schatten).toBeNull();

    const mOffen = {
      ...mLeer,
      einstempeln: {
        "p1|2026-12-05": {
          startAm: "2026-12-05T05:00:00.000Z",
          endeAm: "2026-12-05T09:00:00.000Z",
          abschnitt2: { start: "12:00", startAm: "2026-12-05T11:00:00.000Z" },
        },
      },
    };
    const resOffen = einsatzUebersicht(mOffen, p, "2026-12");
    expect(resOffen.ausgelassen).toBe(1);
    expect(resOffen.einsaetze).toEqual([]);

    const mAuto = {
      ...mLeer,
      erfassung: {
        "p1|2026-12-06": {
          bestaetigt: true,
          pruefstand: "automatisch",
          start: "06:00",
          ende: "14:00",
          pause: 30,
        },
      },
    };
    const resAuto = einsatzUebersicht(mAuto, p, "2026-12");
    expect(resAuto.einsaetze).toHaveLength(1);
    expect(resAuto.einsaetze[0].pruefstand).toBe("automatisch");
    expect(resAuto.einsaetze[0].bestaetigt).toBe(true);
  });
});

describe("Wave 30 · 22.02 Verfügbarkeit, Einsatz-Nachweise & EinsatzNachweisKarte", () => {
  it("prüft 21-Fenster-Verfügbarkeit an Tages- und Fenstergrenzen", () => {
    const raster = Array(21).fill(true);
    raster[0] = false;  // Mo Früh
    raster[20] = false; // So Nacht
    const p = { verfuegbarkeit: { aktiv: true, raster } };
    expect(verfuegbarFuer(p, "2026-12-07", { start: "06:00", ende: "14:00" })).toBe(false); // Mo Früh
    expect(verfuegbarFuer(p, "2026-12-07", { start: "12:00", ende: "20:00" })).toBe(true);  // Mo Spät
    expect(verfuegbarFuer(p, "2026-12-06", { start: "18:00", ende: "02:00" })).toBe(false); // So Nacht
    expect(verfuegbarFuer({ verfuegbarkeit: { aktiv: false, raster } }, "2026-12-07", { start: "06:00", ende: "14:00" })).toBe(true);
  });

  it("erzwingt Vier-Augen, Alleinleitungs-Selbstbestätigung, >= 72 h-Begründung, Überlappungsprüfung und Art.-15-Schwärzung", () => {
    const jetzt = new Date("2026-12-10T10:00:00.000Z");
    const mZwei = {
      id: "m1",
      personen: [
        { id: "lt1", rolle: "leitung", status: "aktiv", eintritt: "2020-01-01", geburtstag: "1980-01-01" },
        { id: "lt2", rolle: "leitung", status: "aktiv", eintritt: "2020-01-01", geburtstag: "1982-01-01" },
        { id: "ma1", rolle: "mitarbeiter", status: "aktiv", eintritt: "2020-01-01", geburtstag: "1992-01-01" },
      ],
      monatsabschluss: {},
    };
    const gleich = (a, b) => String(a) === String(b);

    // Fremder MA darf nicht für andere Person erfassen
    expect(nachweisErfassen([], mZwei, {
      wer: "ma1", leitung: false, id: "n0", jetzt,
      rumpf: { person: "lt1", beginn: "2026-12-01T06:00", ende: "2026-12-01T20:00", pauseMin: 30, anlass: "sonstiges", begruendung: "Testgrund ausreichend lang" },
    })).toMatchObject({ ok: false, status: 403, code: "NICHT_BERECHTIGT" });

    // Pause >= Dauer abgewiesen
    expect(nachweisErfassen([], mZwei, {
      wer: "ma1", leitung: false, id: "n1", jetzt,
      rumpf: { person: "ma1", beginn: "2026-12-01T06:00", ende: "2026-12-01T07:00", pauseMin: 60, anlass: "sonstiges", begruendung: "Testgrund ausreichend lang" },
    })).toMatchObject({ ok: false, status: 422, code: "PAUSE" });

    // Zukünftiges Ende abgewiesen
    expect(nachweisErfassen([], mZwei, {
      wer: "ma1", leitung: false, id: "n2", jetzt,
      rumpf: { person: "ma1", beginn: "2026-12-10T06:00", ende: "2026-12-10T20:00", pauseMin: 30, anlass: "sonstiges", begruendung: "Testgrund ausreichend lang" },
    })).toMatchObject({ ok: false, status: 422, code: "ZEIT" });

    // > 72 h Einsatz erfassen (lt1)
    const erf = /** @type {any} */ (nachweisErfassen([], mZwei, {
      wer: "lt1", leitung: true, id: "n-lang", jetzt,
      rumpf: { person: "ma1", beginn: "2026-12-01T06:00", ende: "2026-12-04T08:00", pauseMin: 60, anlass: "notlage", begruendung: "Langer Notfalleinsatz zur Sicherung" },
    }));
    expect(erf.ok).toBe(true);

    // Überlappung mit aktivem Eintrag -> 409
    expect(nachweisErfassen(erf.liste, mZwei, {
      wer: "ma1", leitung: false, id: "n-dup", jetzt,
      rumpf: { person: "ma1", beginn: "2026-12-02T06:00", ende: "2026-12-02T14:00", pauseMin: 30, anlass: "sonstiges", begruendung: "Überlappender Nachweisversuch" },
    })).toMatchObject({ ok: false, status: 409, code: "UEBERSCHNEIDUNG" });

    // Selbstentscheidung bei zweiter aktiver Leitung -> 409 VIER_AUGEN
    expect(nachweisEntscheiden(erf.liste, mZwei, {
      wer: "lt1", jetzt, gleich,
      rumpf: { id: "n-lang", entscheidung: "bestaetigen", begruendung: "Geprüft und dokumentiert" },
    })).toMatchObject({ ok: false, status: 409, code: "VIER_AUGEN" });

    // >= 72 h schwerwiegender Befund erfordert Prüfergebnis >= 10 Zeichen
    expect(nachweisEntscheiden(erf.liste, mZwei, {
      wer: "lt2", jetzt, gleich,
      rumpf: { id: "n-lang", entscheidung: "bestaetigen", begruendung: "kurz" },
    })).toMatchObject({ ok: false, status: 422, code: "BEGRUENDUNG" });

    // Vier-Augen-Ablehnung durch lt2 erlaubt anschließende Neuerfassung im selben Zeitraum
    const abg = /** @type {any} */ (nachweisEntscheiden(erf.liste, mZwei, {
      wer: "lt2", jetzt, gleich,
      rumpf: { id: "n-lang", entscheidung: "ablehnen", begruendung: "Zeiten stimmen nicht überein" },
    }));
    expect(abg.ok).toBe(true);
    expect(abg.eintrag.status).toBe("abgelehnt");
    expect(nachweisErfassen(abg.liste, mZwei, {
      wer: "ma1", leitung: false, id: "n-neu", jetzt,
      rumpf: { person: "ma1", beginn: "2026-12-02T06:00", ende: "2026-12-02T14:00", pauseMin: 30, anlass: "sonstiges", begruendung: "Korrigierter Nachweis nach Ablehnung" },
    }).ok).toBe(true);

    // Art.-15-Auskunft schwärzt fremde Begründungen und Entscheidungsgründe
    const ausk = nachweiseFuerAuskunft(abg.liste, "ma1", new Map([["lt1", "leitung"], ["lt2", "leitung"]]));
    expect(ausk).toHaveLength(1);
    expect(ausk[0].erfasstVon).toBe("leitung");
    expect(ausk[0].entschiedenVon).toBe("leitung");
    expect(ausk[0].begruendung).toBeUndefined();
    expect(ausk[0].entscheidungsgrund).toBeUndefined();
    expect(ausk[0].id).toBeUndefined();
    expect(ausk[0].personId).toBeUndefined();

    // Alleinige Leitung darf nur mit ausdrücklicher Selbstbestätigung entscheiden
    const mEine = { ...mZwei, personen: [mZwei.personen[0], mZwei.personen[2]] };
    expect(nachweisEntscheiden(erf.liste, mEine, {
      wer: "lt1", jetzt, gleich,
      rumpf: { id: "n-lang", entscheidung: "bestaetigen", begruendung: "Alleine geprüft und belegt" },
    })).toMatchObject({ ok: false, status: 409, code: "SELBSTBESTAETIGUNG" });
    const selbst = /** @type {any} */ (nachweisEntscheiden(erf.liste, mEine, {
      wer: "lt1", jetzt, gleich,
      rumpf: { id: "n-lang", entscheidung: "bestaetigen", selbstbestaetigung: true, begruendung: "Alleine geprüft und belegt" },
    }));
    expect(selbst.ok).toBe(true);
    expect(selbst.eintrag.selbstbestaetigt).toBe(true);
  });

  it("verwendet in EinsatzNachweisKarte konsistent sitzRolle statt person.rolle", () => {
    auswertungSchalterSetzen({ einsatzNachweis: true });
    try {
      const m = {
        id: "m1",
        personen: [
          { id: "p1", vorname: "Alex", nachname: "Eins", rolle: "mitarbeiter" },
          { id: "p2", vorname: "Berta", nachname: "Zwei", rolle: "leitung" },
        ],
      };
      const eintrag = {
        id: "nw-1",
        personId: "p1",
        erfasstVon: "p1",
        startAm: "2026-12-01T06:00:00.000Z",
        endeAm: "2026-12-01T14:00:00.000Z",
        pauseMin: 30,
        anlass: "sonstiges",
        begruendung: "Langer Einsatz",
        status: "erfasst",
        befunde: [],
        weg: null,
      };
      // zugangRolle=mitarbeiter übersteuert person.rolle=leitung -> kein Leitungs-Hinweis
      const htmlMa = renderToStaticMarkup(createElement(EinsatzNachweisKarte, {
        sitz: { zugangRolle: "mitarbeiter", person: m.personen[1] },
        m,
        personId: "p2",
        start: [{ ...eintrag, personId: "p2", erfasstVon: "p2" }],
      }));
      expect(htmlMa).toContain("data-einsatz-nachweis");
      expect(htmlMa).not.toContain("Darüber muss eine andere Leitungsperson entscheiden.");

      // zugangRolle=leitung übersteuert person.rolle=mitarbeiter -> Leitungs-Hinweis sichtbar
      const htmlLt = renderToStaticMarkup(createElement(EinsatzNachweisKarte, {
        sitz: { zugangRolle: "leitung", person: m.personen[0] },
        m,
        personId: "p1",
        start: [eintrag],
      }));
      expect(htmlLt).toContain("Darüber muss eine andere Leitungsperson entscheiden.");
    } finally {
      auswertungSchalterSetzen({});
    }
  });
});
