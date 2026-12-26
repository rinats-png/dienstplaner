/* ==========================================================================
   SURGE-W67: Fail-Closed-Fix für die 2 NaN-Bugs aus W54
   - Bug 1 (server/lib/fachpruefung.mjs): ruhezeitStufe(NaN, …) -> "recht" statt "achtung",
     einteilungsBefunde ohne "Ruhezeit NaN h"-Text bei ungültiger Dienstzeit.
   - Bug 2 (server/lib/schutzpruefung.mjs): dauer({ …, pause: NaN }) -> NaN statt still 0,
     inkl. Fail-Closed-Folge in tagesgrenzeVerletzt / schutzBefunde / regelBefunde;
     fehlendes oder leeres pause (undefined, null, "") bleibt 0.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { einteilungsBefunde, ruhezeitStufe } from "../server/lib/fachpruefung.mjs";
import {
  dauer,
  schutzBefunde,
  schutzEinsatz,
  regelBefunde,
} from "../server/lib/schutzpruefung.mjs";
import {
  dauerAm,
  pauseGenuegt,
  ruhezeitStunden,
  tagesgrenzeVerletzt,
} from "../server/lib/regelwerk.mjs";
import { BEFUND_KATALOG } from "../server/lib/bestaetigungen.mjs";
import { hindernisBefunde } from "../server/lib/engine/einsatz.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";

const HEUTE = "2026-12-15";
const TAG = "2026-12-15";
const FOLGETAG = "2026-12-16";

function basisBetrieb(ruhezeit = 11) {
  const frueh = { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30 };
  const spaet = { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30 };
  const person = {
    id: "p1",
    vorname: "Anna",
    nachname: "Muster",
    status: "aktiv",
    eintritt: "2022-01-01",
    geburtstag: "1990-05-10",
    wochenstunden: 40,
    imSchichtdienst: true,
    zugehoerigkeit: [{ ab: "2022-01-01", einheitId: "e1" }],
    qualifikationen: [],
    einschraenkungen: {},
  };
  return {
    id: "w67-b1",
    name: "W67 Testbetrieb",
    bundesland: "NW",
    anker: "2026-12-14",
    zyklus: { tage: [] },
    einheiten: [{ id: "e1", name: "Station 1" }],
    dienstarten: [frueh, spaet],
    qualifikationen: [],
    kompetenzen: [],
    personen: [person],
    abweichungen: { [`p1|${FOLGETAG}`]: "F" },
    abwesenheiten: [],
    einstellungen: { ruhezeit, maxFolge: 6, maxNachtFolge: 4 },
  };
}

describe("SURGE-W67 Bug 1 — ruhezeitStufe & einteilungsBefunde Fail-Closed bei NaN", () => {
  it("ruhezeitStufe gibt für NaN, -Infinity und Nicht-Zahlen fail-closed 'recht' zurück", () => {
    expect(ruhezeitStufe(NaN, 11)).toBe("recht");
    expect(ruhezeitStufe(NaN, 12)).toBe("recht");
    expect(ruhezeitStufe(NaN, undefined)).toBe("recht");
    expect(ruhezeitStufe(-Infinity, 11)).toBe("recht");
    for (const bad of [undefined, null, "", "12", {}, []]) {
      expect(ruhezeitStufe(/** @type {any} */ (bad), 11), String(bad)).toBe("recht");
    }
  });

  it("ruhezeitStufe bewahrt gültige Grenzen sowie den ohneZeiten-Vertrag (Infinity -> null)", () => {
    expect(ruhezeitStufe(10.99, 11)).toBe("recht");
    expect(ruhezeitStufe(11, 11)).toBeNull();
    expect(ruhezeitStufe(11.5, 12)).toBe("achtung");
    expect(ruhezeitStufe(12, 12)).toBeNull();
    expect(ruhezeitStunden("2026-12-14", { start: "14:00", ende: "22:00" }, {}, 1)).toBe(Infinity);
    expect(ruhezeitStufe(Infinity, 11)).toBeNull();
  });

  it("einteilungsBefunde mit ungültiger Uhrzeit sperrt als ruhezeitGesetz ('recht') ohne 'NaN' im Text", () => {
    const m = basisBetrieb(11);
    const p = m.personen[0];
    const daUngueltig = { id: "X", name: "Kaputt", kurz: "KP", start: "25:99", ende: "21:59", pause: 45 };

    const befunde = einteilungsBefunde(m, p, daUngueltig, TAG, {
      dienstAm: (_pers, d) => (d === FOLGETAG ? "F" : null),
      alleinOhnePartner: () => false,
      heute: HEUTE,
    });

    const ruhe = befunde.find((b) => b.art === "ruhezeit");
    expect(ruhe).toBeDefined();
    expect(ruhe).toMatchObject({
      regel: "ruhezeitGesetz",
      stufe: "recht",
      quelle: "§ 5 ArbZG",
    });
    expect(BEFUND_KATALOG[ruhe.regel].sperrt).toBe(true);
    expect(ruhe.text).toContain("nicht berechenbar");
    expect(ruhe.text).toContain("16.12.");
    for (const b of befunde) {
      expect(/\bNaN\b/.test(b.text), JSON.stringify(b)).toBe(false);
    }

    // Ebenso über hindernisBefunde (sperrt === true, kein NaN-Text) und bei ungültigem Nachbardienst
    const hb = mitTagesdatum(HEUTE, () => hindernisBefunde(m, p, TAG, daUngueltig));
    expect(hb.some((b) => b.regel === "ruhezeitGesetz" && b.stufe === "recht" && b.sperrt === true)).toBe(true);
    for (const b of hb) {
      expect(/\bNaN\b/.test(b.text), JSON.stringify(b)).toBe(false);
    }

    // Umgekehrte Richtung: gültiger Dienst trifft auf Nachbardienst mit ungültiger Zeit (inkl. Einstellungs-Zusatz)
    const m2 = basisBetrieb(9); // unter 11 -> Zusatzhinweis aus ruhezeitLage
    m2.dienstarten.push(daUngueltig);
    const befundeNachbar = einteilungsBefunde(m2, p, m2.dienstarten[0], FOLGETAG, {
      dienstAm: (_pers, d) => (d === TAG ? "X" : null),
      alleinOhnePartner: () => false,
      heute: HEUTE,
    });
    const ruheNachbar = befundeNachbar.find((b) => b.art === "ruhezeit");
    expect(ruheNachbar).toMatchObject({ regel: "ruhezeitGesetz", stufe: "recht" });
    expect(ruheNachbar.text).toContain("nicht berechenbar");
    expect(ruheNachbar.text).toContain("Einstellung Ruhezeit");
    expect(/\bNaN\b/.test(ruheNachbar.text)).toBe(false);
  });
});

describe("SURGE-W67 Bug 2 — dauer() Fail-Closed bei ungültiger Pause", () => {
  it("dauer liefert NaN für NaN, ±Infinity, negative und nicht-numerische Pausenwerte", () => {
    for (const badPause of [NaN, Infinity, -Infinity, -1, -30, "30", "abc", true, {}, []]) {
      const d = { start: "08:00", ende: "16:00", pause: badPause };
      const std = dauer(d);
      expect(Number.isNaN(std), `pause=${String(badPause)} -> ${String(std)}`).toBe(true);
      expect(Number.isNaN(dauerAm(TAG, d)), `dauerAm pause=${String(badPause)}`).toBe(true);
      expect(pauseGenuegt(d, false, TAG), `pauseGenuegt pause=${String(badPause)}`).toBe(false);
      expect(tagesgrenzeVerletzt(std), `tagesgrenzeVerletzt pause=${String(badPause)}`).toBe(true);
    }
  });

  it("fehlendes, leeres oder gültiges pause bedeutet weiterhin 0 bzw. Minutenabzug", () => {
    expect(dauer({ start: "08:00", ende: "16:00" })).toBe(8);
    expect(dauer({ start: "08:00", ende: "16:00", pause: undefined })).toBe(8);
    expect(dauer({ start: "08:00", ende: "16:00", pause: null })).toBe(8);
    expect(dauer({ start: "08:00", ende: "16:00", pause: "" })).toBe(8);
    expect(dauer({ start: "08:00", ende: "16:00", pause: 0 })).toBe(8);
    expect(dauer({ start: "08:00", ende: "16:00", pause: 30 })).toBe(7.5);
    expect(dauer({ start: "08:00", ende: "12:00", pause: 30, zweiterAbschnitt: { start: "13:00", ende: "17:00" } })).toBe(7.5);
    expect(dauer({})).toBe(0);
    expect(dauer({ start: "", ende: "" })).toBe(0);
  });

  it("Schutzprüfung (JArbSchG § 8 / SGB IX § 207 / Einsatzregeln) bleibt bei pause: NaN fail-closed", () => {
    const daNaN = { start: "08:00", ende: "16:00", pause: NaN };

    // Jugendliche (16 J.): NaN-Dauer darf JArbSchG § 8 nicht per (NaN > 8.5 === false) umgehen
    const jugendlich = { id: "j1", geburtstag: "2010-06-01" };
    expect(schutzBefunde(jugendlich, daNaN, TAG).some((b) => b.regel === "JArbSchG § 8" && b.hart)).toBe(true);
    expect(schutzEinsatz(jugendlich, daNaN, TAG).some((b) => b.regel === "JArbSchG § 8" && b.sperrt && b.stufe === "recht")).toBe(true);
    expect(regelBefunde([{ regel: "hoechstens8hTag", hart: true }], daNaN, TAG).some((b) => b.regel === "hoechstens8hTag" && b.hart)).toBe(true);

    // Schwerbehinderung & fehlendes Geburtsdatum inkl. Gleichlauf zu neutralen Einsatzregeln
    const schwerbehindert = { id: "sb1", geburtstag: "1985-04-01", schwerbehindert: true };
    expect(schutzBefunde(schwerbehindert, daNaN, TAG).some((b) => b.regel === "SGB IX § 207")).toBe(true);
    expect(regelBefunde([{ regel: "ueber8hNurAbsprache", hart: false }], daNaN, TAG).some((b) => b.regel === "ueber8hNurAbsprache")).toBe(true);

    const ohneGeb = { id: "u1" };
    expect(schutzBefunde(ohneGeb, daNaN, TAG).some((b) => b.regel === "JArbSchG (Geburtsdatum)" && b.offen)).toBe(true);
    expect(regelBefunde([{ regel: "alterNichtBewertbar", hart: false }], daNaN, TAG).some((b) => b.regel === "alterNichtBewertbar" && b.offen)).toBe(true);
  });
});
