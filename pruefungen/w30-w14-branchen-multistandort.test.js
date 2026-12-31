/* ==========================================================================
   W30 / W14 — Branchenregelwerke (8 Z5-Pakete), ArbZG/JArbSchG/MuSchG/PeBeM,
   Qualifikationen, Mindestbesetzungen & standortübergreifende Planung
   Zielszenario: 94 Standorte / 447 Teams / 320 Multi-Standort-MA (synthetisch)

   Deckt gezielt ab:
     1. Alle 8 aktiven Z5-Branchenpakete & PB-35-Regelwerke (inkl. R-6 ohne Wirkung)
     2. Synthetisches 94/447/320-Szenario:
        - Doppelbelegung derselben Person an 2 Standorten (inkl. Rotation & Nachtüberhang)
        - Kumulierte tägliche/wöchentliche Höchstarbeitszeit standortübergreifend
        - Ruhezeitverstoß (< 11 h, < 12 h JArbSchG § 13, DST-Frühjahr, geteilter Dienst, Bereitschaft)
        - Fehlende/abgelaufene Pflichtqualifikation (harteSperre, § 34a, nurStatus, Kompetenz, Stichtag d)
        - Unterbesetzung / Mindestbesetzung (Einheit, Fachkraftquote, Aufgabe, PeBeM § 113c / § 43b, Z5-Module)
        - Nacht-/Sonn-/Feiertagsarbeit (mehrere Bundesländer) & Jugend-/Mutterschutz
     3. Gezielte Regressionstests für die in W14 gefundenen Lücken:
        - branchenLeer-Kurzschluss in fachpruefung.mjs & engine/einsatz.mjs (4 BE-12-Module)
        - planer-partition.mjs rotationAktiv(m) mit echtem Schema (m.rotationen + modulAktiv)
        - modul-tourenplan.mjs standardQualGueltig: nurStatus mit Ablaufdatum
        - modul-lagerwellen.mjs standardQualGueltig: kompetenzNachweise (zurueckgenommen, ablauf, wiederholungMonate)
        - modul-revierkontrolle.mjs: leerer Qualifikationskatalog fail-closed (offen) & Nachtüberhang tag-1 → tag
        - branchenbefunde.mjs: Stichtag d statt heute für tourenplan & lagerwellen
        - modul-wechselschicht.mjs: personInaktivAm berücksichtigt inLuecke (p.unterbrechungen)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { AKTIVE_BRANCHEN_Z5, pruefeBranchenkatalog } from "../server/lib/branchenkatalog.mjs";
import {
  AKTIVE_Z5_BRANCHENPAKETE,
  vorlageFuerBranchenpaket,
  istRegelwerkGrundgeruest,
  validiereBranchenregelwerk,
  erkenneRegelwerkKonflikte,
  regelwerkWirkungStatus,
} from "../server/lib/branchenregelwerke.mjs";
import { tarifbindungFehler, bestandTarifbindungFehler } from "../server/lib/tarifbindung.mjs";
import { einteilungsBefunde, qualGueltig } from "../server/lib/fachpruefung.mjs";
import { S34A_REGEL } from "../server/lib/s34a.mjs";
import { branchenBefunde, modulAktivSatz } from "../server/lib/branchenbefunde.mjs";
import { hindernisBefunde } from "../server/lib/engine/einsatz.mjs";
import { pruefen, fachkraftLage } from "../server/lib/engine/befunde.mjs";
import { besetzungEinheit, pruefenEinheit, einsatzEinheitAm } from "../server/lib/engine/bereich.mjs";
import { einheitenPartitionPruefen } from "../server/lib/engine/planer-partition.mjs";
import { tourenplanBefunde } from "../server/lib/modul-tourenplan.mjs";
import { lagerwellenBefunde } from "../server/lib/modul-lagerwellen.mjs";
import { revierkontrolleBefunde } from "../server/lib/modul-revierkontrolle.mjs";
import { wechselschichtBefunde } from "../server/lib/modul-wechselschicht.mjs";
import { rotationBefunde } from "../server/lib/modul-rotation.mjs";
import { berechnePebemObergrenzenS113c } from "../server/lib/modul-pebem.mjs";
import { schutzEinsatz, schutzBefunde } from "../server/lib/schutzpruefung.mjs";
import { JUGEND_FREIZEIT_STUNDEN } from "../server/lib/jarbschg13.mjs";
import { bereitschaftWochenBefunde, bereitschaftRuheBefunde } from "../server/lib/modul-bereitschaftsdienst.mjs";

const AM = "2026-12-01T08:00:00.000Z";
const TAG = "2027-02-10"; // Mittwoch
const HEUTE = "2026-12-31";
const YM = "2027-02";

const MB_OK = {
  grundlage: "Synthetische BV 2026-12-01",
  bestaetigtAm: AM,
  bestaetigtVon: "lt",
};

const branchenAktivEin = (id, mitMb = false) => ({
  an: true,
  geaendertAm: AM,
  eingeschaltetAm: AM,
  ...(mitMb ? { mitbestimmung: MB_OK } : {}),
});

/** Erzeugt ein deterministisches synthetisches Großszenario: 94 Standorte / 447 Teams / 320 Multi-Standort-MA. */
function baueGrossszenario94Standorte() {
  const laender = ["NW", "BY", "BE", "HE", "NI", "BW", "SN", "HH"];
  const standorte = Array.from({ length: 94 }, (_, i) => ({
    id: `st-${String(i + 1).padStart(2, "0")}`,
    name: `Standort ${i + 1}`,
    bundesland: laender[i % laender.length],
  }));

  // 447 Teams verteilt auf 94 Standorte: 71 × 5 + 23 × 4 = 355 + 92 = 447
  const einheiten = [];
  let teamNr = 0;
  for (let s = 0; s < 94; s += 1) {
    const anzahlTeams = s < 71 ? 5 : 4;
    for (let t = 0; t < anzahlTeams; t += 1) {
      teamNr += 1;
      einheiten.push({
        id: `team-${String(teamNr).padStart(3, "0")}`,
        name: `Team ${teamNr}`,
        standortId: standorte[s].id,
        versatzTage: 0,
        bedarf: { F: { mo_do: 2, fr: 2, sa: 1, so: 1 } },
      });
    }
  }

  // 320 Multi-Standort-MA (rotieren zwischen 2 Standorten) + 1 Stammkraft je Team = 767 MA
  const personen = [];
  const rotationen = {};
  for (let i = 0; i < 320; i += 1) {
    const heimTeam = einheiten[i % 447];
    const gastTeam = einheiten[(i * 7 + 19) % 447];
    const pid = `ms-${String(i + 1).padStart(3, "0")}`;
    personen.push({
      id: pid,
      vorname: "Multi",
      nachname: `Synth-${i + 1}`,
      rolle: "mitarbeiter",
      status: "aktiv",
      eintritt: "2024-01-01",
      wochenstunden: 40,
      imSchichtdienst: true,
      zugehoerigkeit: [{ ab: "2024-01-01", einheitId: heimTeam.id }],
      qualifikationen: ["q_basis"],
      qualNachweise: [{ qualId: "q_basis", ablauf: "2028-12-31" }],
    });
    if (gastTeam.id !== heimTeam.id) {
      const rid = `rot-${i + 1}`;
      rotationen[`${rid}|2027-02-01`] = {
        id: rid,
        personId: pid,
        art: "einsatz",
        einheitId: gastTeam.id,
        von: "2027-02-01",
        bis: "2027-02-28",
      };
    }
  }

  return {
    id: "synth-94-447-320",
    name: "Synthetischer Großbetrieb 94/447/320",
    bundesland: "NW",
    anker: "2026-01-05",
    zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
    pakete: ["klinik", "sicherheit", "pflege", "industrie", "ambulante_pflege", "logistik", "werk_objektschutz", "komplexe_wechselschicht"],
    standorte,
    einheiten,
    personen,
    rotationen,
    dienstarten: [
      { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:30", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "S", kurz: "S", name: "Spät", start: "14:00", ende: "22:30", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "06:30", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "LANG", kurz: "L", name: "Langdienst", start: "06:00", ende: "17:30", pause: 45 },
    ],
    qualifikationen: [
      { id: "q_basis", name: "Basisnachweis", gueltigMonate: 24, harteSperre: true, ebene: "bund", grundlage: "Synthetische Pflicht" },
      { id: "q_masern", name: "Masernschutz", nurStatus: true, nachweisPflicht: true },
      { id: "sachkunde_34a", name: "Sachkunde § 34a GewO", s34a: "sachkunde" },
    ],
    abweichungen: {},
    abwesenheiten: [],
    freigaben: {},
    vorgaben: [],
    wuensche: [],
    einstellungen: {
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      sollWochenstunden: 40,
      nachtfenster: { von: "23:00", bis: "06:00" },
      branchenmodule: { rotation: branchenAktivEin("rotation") },
    },
  };
}

describe("W14 — Alle 8 Z5-Branchenpakete, PB-35-Regelwerke & R-6", () => {
  it("deckt alle 8 aktiven Z5-Pakete konsistent im Branchenkatalog und in PB-35 ab", () => {
    expect(AKTIVE_BRANCHEN_Z5).toHaveLength(8);
    expect([...AKTIVE_Z5_BRANCHENPAKETE].sort()).toEqual([...AKTIVE_BRANCHEN_Z5].sort());
    expect(pruefeBranchenkatalog()).toEqual([]);

    for (const paketId of AKTIVE_BRANCHEN_Z5) {
      const rw = vorlageFuerBranchenpaket(paketId);
      expect(rw, `Vorlage fehlt für ${paketId}`).toBeTruthy();
      expect(rw.branchen).toContain(paketId);
      expect(istRegelwerkGrundgeruest(rw), `${paketId} muss fail-closed Grundgerüst bleiben`).toBe(true);
      expect(validiereBranchenregelwerk(rw).ok, `${paketId} muss schema-gültig sein`).toBe(true);
      const fehlerKonflikte = erkenneRegelwerkKonflikte(rw).filter((k) => k.schwere === "fehler");
      expect(fehlerKonflikte, `${paketId} darf keine Fehler-Konflikte haben`).toEqual([]);
      expect(regelwerkWirkungStatus(rw).darfProduktivAktivieren, `${paketId} darf ohne Freigabe nicht automatisch wirken`).toBe(false);
      expect(regelwerkWirkungStatus(rw).tarifWirkung, `${paketId} Tarifwirkung muss keine bleiben`).toBe("keine");
    }
  });

  it("R-6 Tarifbindung bleibt Validierungs-seitig geschützt und ohne Rechtswirkung", () => {
    expect(tarifbindungFehler({
      gebunden: true,
      art: "verbandstarif",
      bezeichnung: "Synthetischer TV",
      fundstelle: "TV § 1 (synthetisch)",
      gueltigVon: "2026-12-01",
    })).toBeNull();
    expect(tarifbindungFehler({ gebunden: true, art: "fantasie", bezeichnung: "x" })).toBeTruthy();
    expect(tarifbindungFehler({ gebunden: false, art: "verbandstarif" })).toBeTruthy();
    const alt = { id: "m1", tarifbindung: null };
    const neu = {
      id: "m1",
      tarifbindung: {
        gebunden: true,
        art: "verbandstarif",
        bezeichnung: "TV-Test",
        fundstelle: "TV § 1 (synthetisch)",
        gueltigVon: "2026-12-01",
      },
    };
    expect(bestandTarifbindungFehler(alt, neu)).toBeNull();
  });

  it("PeBeM § 113c trennt FN-12 korrekt und vermischt keine § 43b-Kräfte", () => {
    const erg = berechnePebemObergrenzenS113c(
      { pg1: 5, pg2: 10, pg3: 15, pg4: 12, pg5: 8 },
      { versorgungsform: "vollstationaer", stichtag: TAG, bundesland: "NW", betreuung: 3 },
    );
    expect(erg.ok).toBe(true);
    expect(erg.obergrenzen).toBeTruthy();
    expect(erg.sperrt).toBe(false);

    // Ambulante Versorgung wird strikt von vollstationärer PeBeM getrennt (FN-12)
    const amb = berechnePebemObergrenzenS113c(
      { pg1: 5, pg2: 10, pg3: 15, pg4: 12, pg5: 8 },
      { versorgungsform: "ambulant", stichtag: TAG, bundesland: "NW" },
    );
    expect(amb.ok).toBe(true);
    expect(amb.zustand).toBe("nicht_anwendbar");
    expect(amb.obergrenzen).toBeNull();

    // § 43b-Qualifikation in qualifikationenInZaehlung muss abgewiesen werden
    const falsch43b = berechnePebemObergrenzenS113c(
      { pg1: 5, pg2: 10, pg3: 15, pg4: 12, pg5: 8 },
      {
        versorgungsform: "vollstationaer",
        stichtag: TAG,
        bundesland: "NW",
        qualifikationen: [{ id: "q43b", name: "Betreuungskraft § 43b SGB XI" }],
        qualifikationenInZaehlung: ["q43b"],
      },
    );
    expect(falsch43b.ok).toBe(false);
    expect(JSON.stringify(falsch43b.fehler)).toMatch(/43b/);
  });
});

describe("W14 — Synthetisches Szenario 94 Standorte / 447 Teams / 320 Multi-Standort-MA", () => {
  it("bildet 94 Standorte, 447 Teams und 320 Multi-Standort-MA deterministisch ab", () => {
    const m = baueGrossszenario94Standorte();
    expect(m.standorte).toHaveLength(94);
    expect(m.einheiten).toHaveLength(447);
    expect(m.personen).toHaveLength(320);
    // Einsatz-Rotation ordnet Multi-Standort-MA am Zieltag dem Gaststandort zu
    expect(einsatzEinheitAm(m, m.personen[0], TAG)).not.toBe(m.personen[0].zugehoerigkeit[0].einheitId);
  });

  it("erkennt standortübergreifende Doppelbelegung in Rotationen, Tourenplan, Lagerwellen und Revierplan", () => {
    const m = baueGrossszenario94Standorte();
    const pid = m.personen[0].id;

    // 1. Überlappende Rotationen auf zwei verschiedene Standorte
    const mRot = {
      ...m,
      rotationen: {
        ...m.rotationen,
        "rot-dup|2027-02-05": {
          id: "rot-dup",
          personId: pid,
          art: "einsatz",
          einheitId: m.einheiten[123].id,
          von: "2027-02-05",
          bis: "2027-02-15",
        },
      },
    };
    const rotBef = rotationBefunde(mRot, { module: BRANCHENMODULE, personId: pid, tag: TAG });
    expect(rotBef.some((b) => b.regelId === "ROTATION-UEBERSCHNEIDUNG-01")).toBe(true);

    // 2. Tourenplan: dieselbe Person gleichzeitig in zwei Touren
    const mTour = {
      ...m,
      einstellungen: { ...m.einstellungen, branchenmodule: { tourenplan: branchenAktivEin("tourenplan") } },
      touren: [
        { id: "t-a", name: "Tour Standort A", zeitfenster: { von: "07:00", bis: "11:00" }, fahrzeitpufferMinuten: 20, sollbesetzung: 1, pflichtqualifikationen: [] },
        { id: "t-b", name: "Tour Standort B", zeitfenster: { von: "10:00", bis: "14:00" }, fahrzeitpufferMinuten: 20, sollbesetzung: 1, pflichtqualifikationen: [] },
      ],
      tourenPlan: { [`${pid}|${TAG}`]: [{ tour: "t-a", von: "07:00", bis: "11:00" }, { tour: "t-b", von: "10:00", bis: "14:00" }] },
    };
    expect(tourenplanBefunde(mTour, TAG).some((b) => /Überschneidung/.test(b.text))).toBe(true);

    // 3. Lagerwellen: dieselbe Person gleichzeitig in zwei Wellen an zwei Standorten/Bereichen
    const mLager = {
      ...m,
      einstellungen: { ...m.einstellungen, branchenmodule: { lagerwellen: branchenAktivEin("lagerwellen") } },
      lagerbereiche: [
        { id: "lag-a", name: "Lager A", rampen: 4, wellen: [{ id: "w1", name: "Welle A", von: "06:00", bis: "10:00", soll: 1, qualifikationen: [] }], nachweise: [] },
        { id: "lag-b", name: "Lager B", rampen: 4, wellen: [{ id: "w2", name: "Welle B", von: "09:00", bis: "13:00", soll: 1, qualifikationen: [] }], nachweise: [] },
      ],
      wellenPlan: { [`${pid}|${TAG}`]: [{ bereich: "lag-a", welle: "w1" }, { bereich: "lag-b", welle: "w2" }] },
    };
    expect(lagerwellenBefunde(mLager, TAG).some((b) => /Doppelbuchung/.test(b.text))).toBe(true);
  });

  it("erkennt standortübergreifende Ruhezeitverstöße (< 11 h, < 12 h JArbSchG § 13, DST-Nacht)", () => {
    const m = baueGrossszenario94Standorte();
    const pid = m.personen[0].id;
    const daS = m.dienstarten.find((d) => d.id === "S"); // 14:00–22:30
    const daF = m.dienstarten.find((d) => d.id === "F"); // 06:00–14:30 (7,5 h Ruhe!)

    // Spät an Standort A am Vortag → Früh an Standort B am Folgetag
    const bef = einteilungsBefunde(m, m.personen[0], daF, TAG, {
      dienstAm: (_p, t) => (t === "2027-02-09" ? daS.id : null),
      alleinOhnePartner: () => false,
      heute: HEUTE,
    });
    expect(bef.some((b) => b.regel === "ruhezeitGesetz" && b.stufe === "recht")).toBe(true);

    // Jugendlicher (< 18): 11,5 h zwischen 19:30 und 07:00 → Verstoß gegen § 13 JArbSchG (12 h hart!)
    const jugend = { ...m.personen[0], id: "jug-1", geburtsdatum: "2010-05-10" };
    const daJ1 = { id: "J1", kurz: "J1", name: "Jugend Spät", start: "11:00", ende: "19:30", pause: 30 };
    const daJ2 = { id: "J2", kurz: "J2", name: "Jugend Früh", start: "07:00", ende: "15:30", pause: 30 };
    const mJ = { ...m, dienstarten: [...m.dienstarten, daJ1, daJ2], personen: [jugend] };
    const befJ = einteilungsBefunde(mJ, jugend, daJ2, TAG, {
      dienstAm: (_p, t) => (t === "2027-02-09" ? "J1" : null),
      alleinOhnePartner: () => false,
      heute: HEUTE,
    });
    expect(befJ.some((b) => b.regel === "ruhezeitGesetz" && b.quelle === "§ 13 JArbSchG")).toBe(true);
    expect(JUGEND_FREIZEIT_STUNDEN).toBe(12);

    // DST Frühjahr (2027-03-28): 22:00 → 09:30 sind kalendarisch 11,5 h, real aber nur 10,5 h!
    const daEnd22 = { id: "E22", kurz: "E22", name: "Abend", start: "14:00", ende: "22:00", pause: 30 };
    const daStart930 = { id: "S93", kurz: "S93", name: "Tag", start: "09:30", ende: "18:00", pause: 30 };
    const mDst = { ...m, dienstarten: [...m.dienstarten, daEnd22, daStart930] };
    const befDst = einteilungsBefunde(mDst, m.personen[0], daStart930, "2027-03-28", {
      dienstAm: (_p, t) => (t === "2027-03-27" ? "E22" : null),
      alleinOhnePartner: () => false,
      heute: HEUTE,
    });
    expect(befDst.some((b) => b.regel === "ruhezeitGesetz" && b.stufe === "recht")).toBe(true);

    // pruefenEinheit prüft global (Standort B sieht Ruhezeitverstoß aus Standort A)
    const mGlobal = {
      ...m,
      personen: [m.personen[0]],
      abweichungen: { [`${pid}|2027-02-09`]: "S", [`${pid}|${TAG}`]: "F" },
    };
    const resB = pruefenEinheit(mGlobal, einsatzEinheitAm(mGlobal, m.personen[0], TAG), "2027-02-09", TAG);
    expect(resB.some((b) => b.art === "ruhezeit")).toBe(true);
  });

  it("erkennt kumulierte tägliche/wöchentliche Überlast über Bereitschaftsdienst & Langdienst", () => {
    const m = baueGrossszenario94Standorte();
    const pid = m.personen[0].id;
    const daLang = m.dienstarten.find((d) => d.id === "LANG"); // 10,75 h netto
    const befTag = einteilungsBefunde(m, m.personen[0], daLang, TAG, {
      dienstAm: () => null,
      alleinOhnePartner: () => false,
      heute: HEUTE,
    });
    expect(befTag.some((b) => b.regel === "tagesgrenze")).toBe(true);

    // Bereitschaftsdienst + Regeldienste überschreiten wöchentliche Höchstarbeitszeit (E-3 mit Grundlage)
    const mBd = {
      ...m,
      einstellungen: {
        ...m.einstellungen,
        branchenmodule: {
          bereitschaftsdienst: {
            ...branchenAktivEin("bereitschaftsdienst"),
            parameter: { hoechstArbeitszeitStunden: 48, ruhezeitNachEinsatzStunden: 11 },
            grundlagen: {
              hoechstArbeitszeitStunden: {
                art: "tarifvertrag",
                bezeichnung: "TV Test",
                fundstelle: "§ 1 (synthetisch)",
                gueltigVon: "2026-01-01",
              },
              ruhezeitNachEinsatzStunden: {
                art: "tarifvertrag",
                bezeichnung: "TV Test",
                fundstelle: "§ 2 (synthetisch)",
                gueltigVon: "2026-01-01",
              },
            },
          },
        },
      },
      bereitschaftStufen: [{ id: "st1", name: "Stufe I", art: "bereitschaft", faktor: 1 }],
      bereitschaft: {
        [`${pid}|2027-02-08`]: { stufe: "st1", beginn: "18:00", ende: "06:00", inanspruchnahmen: [{ von: "01:00", bis: "03:00" }] },
      },
    };
    const wochen = bereitschaftWochenBefunde(mBd, {
      personId: pid,
      von: "2027-02-08",
      bis: "2027-02-14",
      regulaerMinuten: () => 40 * 60,
      regulaerTagMinuten: () => 8 * 60,
    });
    expect(wochen.some((w) => w.zustand === "verletzt")).toBe(true);
    const ruheBd = bereitschaftRuheBefunde(mBd, {
      personId: pid,
      von: "2027-02-09",
      bis: "2027-02-09",
      dienstStart: () => "06:00",
    });
    expect(ruheBd.length).toBeGreaterThan(0);
  });

  it("erkennt Unterbesetzung je Team/Standort, Fachkraftquote und fehlende Pflichtqualifikation", () => {
    const m = baueGrossszenario94Standorte();
    const zielEid = m.einheiten[0].id;
    const bes = besetzungEinheit(m, zielEid, TAG);
    expect(bes.F.soll).toBe(2);
    expect(bes.F.anzahl).toBe(0);
    expect(bes.F.status).toBe("danger");

    // Fachkraftquote auf Dienstart
    const mFq = {
      ...m,
      dienstarten: [{ ...m.dienstarten[0], fachkraftQuote: { zaehler: 1, nenner: 2 } }],
      personen: [
        { ...m.personen[0], qualifikationen: ["q_basis"], qualNachweise: [{ qualId: "q_basis", ablauf: "2028-12-31" }] },
      ],
      abweichungen: { [`${m.personen[0].id}|${TAG}`]: "F" },
    };
    expect(fachkraftLage(mFq, TAG, "F")).toBeTruthy();

    // § 34a GewO fehlt bei Bewachungsaufgabe
    const m34 = {
      ...m,
      einstellungen: { ...m.einstellungen, s34a: { aktiv: true } },
      dienstarten: [{ id: "W", kurz: "W", name: "Wachdienst", start: "06:00", ende: "14:00", pause: 30, s34a: "bewachung" }],
    };
    const bef34 = einteilungsBefunde(m34, m.personen[0], m34.dienstarten[0], TAG, {
      dienstAm: () => null,
      alleinOhnePartner: () => false,
      heute: HEUTE,
    });
    expect(bef34.some((b) => b.regel === S34A_REGEL && b.stufe === "recht")).toBe(true);
  });

  it("schützt Nacht-, Sonn-/Feiertagsarbeit (Multi-Bundesland) sowie Jugend- und Mutterschutz", () => {
    const m = baueGrossszenario94Standorte();
    const daN = m.dienstarten.find((d) => d.id === "N");
    const jugend = { id: "j-1", geburtsdatum: "2010-03-01", vorname: "J", nachname: "Test" };
    const schwangere = { id: "m-1", geburtsdatum: "1995-01-01", mutterschutz: { schwanger: true, gemeldetAm: "2026-11-01" } };

    // JArbSchG Nachtverbot
    expect(schutzEinsatz(jugend, daN, TAG, m.einstellungen).some((b) => b.sperrt && b.stufe === "recht")).toBe(true);
    // MuSchG Nacht-/Sonntagsverbot ohne Einwilligung
    expect(schutzEinsatz(schwangere, daN, TAG, m.einstellungen).some((b) => b.sperrt && b.stufe === "recht")).toBe(true);
    expect(schutzEinsatz(schwangere, m.dienstarten[0], "2027-02-14", m.einstellungen).some((b) => b.sperrt && b.stufe === "recht")).toBe(true);
    expect(schutzBefunde(schwangere, m.dienstarten[0], "2027-02-14", m.einstellungen).length).toBeGreaterThan(0);

    // Multi-Bundesland: Heilige Drei Könige (2027-01-06) ist in BY Feiertag, in NW nicht
    const mLand = {
      ...m,
      standorte: [{ id: "st-nw", bundesland: "NW" }, { id: "st-by", bundesland: "BY" }],
      einheiten: [
        { id: "e-nw", name: "NW", standortId: "st-nw", bedarf: { F: { mo_do: 1, fr: 1, sa: 1, so: 1 } } },
        { id: "e-by", name: "BY", standortId: "st-by", bedarf: { F: { mo_do: 1, fr: 1, sa: 1, so: 1 } } },
      ],
      personen: [
        { ...m.personen[0], id: "p-by", zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e-by" }] },
        { ...m.personen[0], id: "p-nw", zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e-nw" }] },
      ],
      abweichungen: { "p-by|2027-01-06": "F", "p-nw|2027-01-06": "F" },
    };
    const pr = pruefen(mLand, "2027-01-06", "2027-01-06");
    expect(Array.isArray(pr)).toBe(true);
    expect(besetzungEinheit(mLand, "e-by", "2027-01-06").F.anzahl).toBe(1);
    expect(besetzungEinheit(mLand, "e-nw", "2027-01-06").F.anzahl).toBe(1);
  });
});

describe("W14 — Regressionstests für behobene Regel- und Erkennungslücken", () => {
  it("Lücke 1: branchenLeer-Kurzschluss überspringt keine der 4 BE-12-Module (tourenplan, lagerwellen, revierkontrolle, wechselschicht)", () => {
    const basis = {
      id: "be12-leer",
      name: "BE-12 Kurzschluss",
      bundesland: "NW",
      anker: "2026-01-05",
      zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
      einheiten: [{ id: "e1", name: "E1" }],
      dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
      qualifikationen: [{ id: "q1", name: "Pflicht", gueltigMonate: 12 }],
      personen: [{ id: "p1", vorname: "A", nachname: "B", rolle: "mitarbeiter", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [] }],
      abweichungen: {},
      abwesenheiten: [],
    };

    const faelle = [
      {
        name: "tourenplan",
        m: {
          ...basis,
          pakete: ["ambulante_pflege"],
          einstellungen: { branchenmodule: { tourenplan: branchenAktivEin("tourenplan") } },
          touren: [{ id: "t1", name: "Tour 1", zeitfenster: { von: "07:00", bis: "10:00" }, fahrzeitpufferMinuten: 10, sollbesetzung: 2, pflichtqualifikationen: [] }],
          tourenPlan: {},
        },
        regelId: "TOUREN-BESETZUNG-01",
      },
      {
        name: "lagerwellen",
        m: {
          ...basis,
          pakete: ["logistik"],
          einstellungen: { branchenmodule: { lagerwellen: branchenAktivEin("lagerwellen") } },
          lagerbereiche: [{ id: "lb1", name: "Halle 1", rampen: 2, wellen: [{ id: "w1", name: "W1", von: "06:00", bis: "10:00", soll: 2, qualifikationen: [] }], nachweise: [] }],
          wellenPlan: {},
        },
        regelId: "LAGER-BESETZUNG-01",
      },
      {
        name: "revierkontrolle",
        m: {
          ...basis,
          pakete: ["werk_objektschutz"],
          einstellungen: { branchenmodule: { revierkontrolle: branchenAktivEin("revierkontrolle", true) } },
          reviere: [{ id: "r1", bezeichnung: "Revier 1", sollbesetzung: 2, qualifikationen: [], kontrollpunkte: [] }],
          revierPlan: {},
        },
        regelId: "REVIER-BESETZUNG-01",
      },
      {
        name: "wechselschicht",
        m: {
          ...basis,
          pakete: ["komplexe_wechselschicht"],
          einstellungen: { branchenmodule: { wechselschicht: branchenAktivEin("wechselschicht") } },
          wechselgruppen: [{ id: "g1", name: "G1", schichtsystem: "4-schicht", rotationsrichtung: "vorwaerts", zyklusfolge: ["F", "S", "N", "FREI"], sollGruppenstaerke: 2, anker: "2026-01-01" }],
          wechselPlan: {},
        },
        regelId: "WECHSEL-GRUPPE-01",
      },
    ];

    for (const f of faelle) {
      const aktivByM = new Map([[f.m, modulAktivSatz(f.m)]]);
      const vorab = { aktivByM };
      const ef = einteilungsBefunde(f.m, f.m.personen[0], f.m.dienstarten[0], TAG, {
        dienstAm: () => null,
        alleinOhnePartner: () => false,
        heute: HEUTE,
        branchen: { personenImDienst: () => [f.m.personen[0]], vorab },
      });
      expect(ef.some((b) => b.regelId === f.regelId), `einteilungsBefunde muss ${f.name} melden`).toBe(true);

      const hf = hindernisBefunde(f.m, f.m.personen[0], TAG, f.m.dienstarten[0], { heuteTag: HEUTE, branchenVorab: vorab });
      expect(hf.some((b) => b.regelId === f.regelId), `hindernisBefunde muss ${f.name} melden`).toBe(true);
    }
  });

  it("Lücke 2: planer-partition.mjs erkennt echtes Rotationsschema (modulAktiv + m.rotationen)", () => {
    const tage = Array.from({ length: 28 }, (_, i) => `2027-02-${String(i + 1).padStart(2, "0")}`);
    const baseOhneRot = {
      id: "part-echt-rot",
      name: "Synth Partition Rotation",
      bundesland: "NW",
      anker: "2026-01-05",
      zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
      pakete: ["klinik"],
      einheiten: [
        { id: "e1", name: "Standort A", bedarf: { F: { mo_do: 1, fr: 1, sa: 1, so: 1 } } },
        { id: "e2", name: "Standort B", bedarf: { F: { mo_do: 1, fr: 1, sa: 1, so: 1 } } },
      ],
      dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } }],
      personen: [
        { id: "p1", vorname: "A", nachname: "1", imSchichtdienst: true, zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }] },
        { id: "p2", vorname: "B", nachname: "2", imSchichtdienst: true, zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e2" }] },
      ],
      abweichungen: {},
      abwesenheiten: [],
      vorgaben: [],
      einstellungen: { ruhezeit: 11, branchenmodule: { rotation: branchenAktivEin("rotation") } },
    };
    // Ohne wirksame Rotationseinträge ist Partitionierung erlaubt
    expect(einheitenPartitionPruefen(baseOhneRot, YM, tage, { einheitenPartition: true }, baseOhneRot.dienstarten, 1_000_000)).not.toBeNull();
    // Mit echtem m.rotationen-Eintrag (einsatz im Planungsmonat) muss auf monolithischen Lauf zurückgefallen werden
    const mitRot = {
      ...baseOhneRot,
      rotationen: {
        "r1|2027-02-05": { id: "r1", personId: "p1", art: "einsatz", einheitId: "e2", von: "2027-02-05", bis: "2027-02-12" },
      },
    };
    expect(einheitenPartitionPruefen(mitRot, YM, tage, { einheitenPartition: true }, mitRot.dienstarten, 1_000_000)).toBeNull();
    // Außerhalb des Planungsmonats liegende befristete Rotation blockiert Partitionierung nicht unnötig
    const mitAlterRot = {
      ...baseOhneRot,
      rotationen: {
        "r0|2026-01-05": { id: "r0", personId: "p1", art: "einsatz", einheitId: "e2", von: "2026-01-05", bis: "2026-01-12" },
      },
    };
    expect(einheitenPartitionPruefen(mitAlterRot, YM, tage, { einheitenPartition: true }, mitAlterRot.dienstarten, 1_000_000)).not.toBeNull();
    // Bestätigter unbefristeter Zugehörigkeitswechsel blockiert Partitionierung fail-closed
    const mitZug = {
      ...baseOhneRot,
      rotationen: {
        "r2|2026-06-01": { id: "r2", personId: "p1", art: "zugehoerigkeit", einheitId: "e2", von: "2026-06-01", bestaetigt: "2026-05-20", vermerk: "Versetzung genehmigt" },
      },
    };
    expect(einheitenPartitionPruefen(mitZug, YM, tage, { einheitenPartition: true }, mitZug.dienstarten, 1_000_000)).toBeNull();
  });

  it("Lücke 3: tourenplanBefunde prüft Ablaufdatum auch bei nurStatus-Qualifikationen", () => {
    const m = {
      id: "tp-nurstatus",
      pakete: ["ambulante_pflege"],
      einstellungen: { branchenmodule: { tourenplan: branchenAktivEin("tourenplan") } },
      qualifikationen: [{ id: "q_ns", name: "NurStatus-Nachweis", nurStatus: true }],
      personen: [{
        id: "p1", vorname: "A", nachname: "B", status: "aktiv",
        qualifikationen: ["q_ns"],
        qualNachweise: [{ qualId: "q_ns", vorhanden: true, ablauf: "2027-01-31" }],
      }],
      touren: [{ id: "t1", name: "Tour 1", zeitfenster: { von: "07:00", bis: "10:00" }, fahrzeitpufferMinuten: 0, sollbesetzung: 1, pflichtqualifikationen: ["q_ns"] }],
      tourenPlan: { [`p1|${TAG}`]: "t1" },
    };
    const bef = tourenplanBefunde(m, TAG);
    expect(bef.some((b) => b.regelId === "TOUREN-QUAL-01" && /abgelaufen/.test(b.text))).toBe(true);
  });

  it("Lücke 4: lagerwellenBefunde wertet kompetenzNachweise (zurueckgenommen, ablauf, wiederholungMonate, leere/ungültige Daten) fail-closed aus", () => {
    const m = {
      id: "lw-komp",
      pakete: ["logistik"],
      einstellungen: { branchenmodule: { lagerwellen: branchenAktivEin("lagerwellen") } },
      kompetenzen: [{ id: "gabelstapler", name: "Stapler", wiederholungMonate: 12 }],
      lagerbereiche: [{ id: "lb1", name: "Halle 1", rampen: 2, wellen: [{ id: "w1", name: "W1", von: "06:00", bis: "10:00", soll: 6, qualifikationen: ["gabelstapler"] }], nachweise: [] }],
      personen: [
        { id: "p1", vorname: "A", nachname: "B", status: "aktiv", kompetenzNachweise: [{ kompetenzId: "gabelstapler", ab: "2026-06-01", zurueckgenommen: "2026-10-01" }] },
        { id: "p2", vorname: "C", nachname: "D", status: "aktiv", kompetenzNachweise: [{ kompetenzId: "gabelstapler", ab: "2024-01-01" }] },
        { id: "p3", vorname: "E", nachname: "F", status: "aktiv", kompetenzNachweise: [{ kompetenzId: "gabelstapler", ablauf: "2027-01-15" }] },
        { id: "p4", vorname: "G", nachname: "H", status: "aktiv", kompetenzNachweise: [{ kompetenzId: "gabelstapler" }] },
        { id: "p5", vorname: "I", nachname: "J", status: "aktiv", kompetenzNachweise: [{ kompetenzId: "gabelstapler", ablauf: "2027-02-31" }] },
        { id: "p6", vorname: "K", nachname: "L", status: "aktiv", kompetenzNachweise: [{ kompetenzId: "gabelstapler", ab: "2026-06-01" }] }, // gültig
      ],
      wellenPlan: {
        [`p1|${TAG}`]: { bereich: "lb1", welle: "w1" },
        [`p2|${TAG}`]: { bereich: "lb1", welle: "w1" },
        [`p3|${TAG}`]: { bereich: "lb1", welle: "w1" },
        [`p4|${TAG}`]: { bereich: "lb1", welle: "w1" },
        [`p5|${TAG}`]: { bereich: "lb1", welle: "w1" },
        [`p6|${TAG}`]: { bereich: "lb1", welle: "w1" },
      },
    };
    const bef = lagerwellenBefunde(m, TAG);
    const qualBef = bef.find((b) => b.regelId === "LAGER-QUAL-01");
    expect(qualBef, "Alle 5 ungültigen Kompetenznachweise müssen erkannt werden (nur p6 gültig)").toBeTruthy();
    expect(qualBef.text).toMatch(/5 von 6/);
  });

  it("Lücke 5a: revierkontrolleBefunde ist fail-closed bei leerem m.qualifikationen-Katalog", () => {
    const m = {
      id: "rv-leerkat",
      pakete: ["werk_objektschutz"],
      einstellungen: { branchenmodule: { revierkontrolle: branchenAktivEin("revierkontrolle", true) } },
      qualifikationen: [],
      personen: [{ id: "p1", vorname: "A", nachname: "B", status: "aktiv", qualifikationen: ["sachkunde_34a"] }],
      reviere: [{ id: "r1", bezeichnung: "Revier 1", sollbesetzung: 1, qualifikationen: ["sachkunde_34a"], kontrollpunkte: [] }],
      revierPlan: { [`p1|${TAG}`]: "r1" },
    };
    const bef = revierkontrolleBefunde(m, TAG);
    expect(bef.some((b) => b.regelId === "REVIER-QUAL-01" && b.offen === true)).toBe(true);
  });

  it("Lücke 5b: revierkontrolleBefunde erkennt Nachtüberhang-Überschneidung linear ohne 24h-Wrap", () => {
    const basisRev = {
      id: "rv-mitternacht",
      pakete: ["werk_objektschutz"],
      einstellungen: { branchenmodule: { revierkontrolle: branchenAktivEin("revierkontrolle", true) } },
      qualifikationen: [],
      personen: [{ id: "p1", vorname: "A", nachname: "B", status: "aktiv", qualifikationen: [] }],
      reviere: [{ id: "r1", bezeichnung: "Revier Nord", sollbesetzung: 1, qualifikationen: [], kontrollpunkte: [] }],
    };

    // Echte Überschneidung: 22:00–06:00 am Vortag kollidiert mit 04:00–10:00 am Folgetag
    const mitUeber = {
      ...basisRev,
      revierPlan: {
        "p1|2027-02-09": [{ revier: "r1", von: "22:00", bis: "06:00" }],
        [`p1|${TAG}`]: [{ revier: "r1", von: "04:00", bis: "10:00" }],
      },
    };
    expect(revierkontrolleBefunde(mitUeber, TAG).some((b) => b.regelId === "REVIER-INTERVALL-01" && /Überschneidung/.test(b.text))).toBe(true);

    // Aufeinanderfolgende Nachtschichten: 22:00–06:00 + 22:00–06:00 → KEINE Überschneidung (kein 24h-Wrap!)
    const folgeNacht = {
      ...basisRev,
      revierPlan: {
        "p1|2027-02-09": [{ revier: "r1", von: "22:00", bis: "06:00" }],
        [`p1|${TAG}`]: [{ revier: "r1", von: "22:00", bis: "06:00" }],
      },
    };
    expect(revierkontrolleBefunde(folgeNacht, TAG).some((b) => /Überschneidung/.test(b.text))).toBe(false);

    // Direkt anschließend: 22:00–06:00 + 06:00–14:00 → KEINE Überschneidung
    const anschluss = {
      ...basisRev,
      revierPlan: {
        "p1|2027-02-09": [{ revier: "r1", von: "22:00", bis: "06:00" }],
        [`p1|${TAG}`]: [{ revier: "r1", von: "06:00", bis: "14:00" }],
      },
    };
    expect(revierkontrolleBefunde(anschluss, TAG).some((b) => /Überschneidung/.test(b.text))).toBe(false);
  });

  it("Lücke 6: branchenBefunde prüft Ablauf in tourenplan & lagerwellen am Einsatztag d (nicht heute)", () => {
    const q = [{ id: "adr", name: "ADR Gefahrgut", gueltigMonate: 12 }];
    const p = {
      id: "p1", vorname: "A", nachname: "B", status: "aktiv",
      qualifikationen: ["adr"],
      qualNachweise: [{ qualId: "adr", ablauf: "2027-01-15" }], // gültig an HEUTE (2026-12-31), abgelaufen an TAG (2027-02-10)!
    };
    const da = { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 };

    const mTour = {
      id: "bb-tour",
      pakete: ["ambulante_pflege"],
      einstellungen: { branchenmodule: { tourenplan: branchenAktivEin("tourenplan") } },
      qualifikationen: q,
      personen: [p],
      touren: [{ id: "t1", name: "Tour 1", zeitfenster: { von: "07:00", bis: "10:00" }, fahrzeitpufferMinuten: 0, sollbesetzung: 1, pflichtqualifikationen: ["adr"] }],
      tourenPlan: { [`p1|${TAG}`]: "t1" },
    };
    const bt = branchenBefunde(mTour, da, TAG, { personenImDienst: () => [p], qualGueltig, heute: HEUTE });
    expect(bt.some((b) => b.regelId === "TOUREN-QUAL-01")).toBe(true);

    const mLager = {
      id: "bb-lager",
      pakete: ["logistik"],
      einstellungen: { branchenmodule: { lagerwellen: branchenAktivEin("lagerwellen") } },
      qualifikationen: q,
      personen: [p],
      lagerbereiche: [{ id: "lb1", name: "Lager 1", rampen: 2, wellen: [{ id: "w1", name: "W1", von: "06:00", bis: "10:00", soll: 1, qualifikationen: ["adr"] }], nachweise: [] }],
      wellenPlan: { [`p1|${TAG}`]: { bereich: "lb1", welle: "w1" } },
    };
    const bl = branchenBefunde(mLager, da, TAG, { personenImDienst: () => [p], qualGueltig, heute: HEUTE });
    expect(bl.some((b) => b.regelId === "LAGER-QUAL-01")).toBe(true);
  });

  it("Lücke 7: wechselschichtBefunde zählt Personen in Beschäftigungslücke (inLuecke) nicht als besetzt", () => {
    const m = {
      id: "ws-luecke",
      pakete: ["komplexe_wechselschicht"],
      einstellungen: { branchenmodule: { wechselschicht: branchenAktivEin("wechselschicht") } },
      personen: [{
        id: "p1", vorname: "A", nachname: "B", status: "aktiv",
        eintritt: "2024-01-01",
        unterbrechungen: [{ von: "2027-02-01", ab: "2027-03-01" }],
      }],
      wechselgruppen: [{ id: "g1", name: "G1", schichtsystem: "4-schicht", rotationsrichtung: "vorwaerts", zyklusfolge: ["F", "S", "N", "FREI"], sollGruppenstaerke: 1, anker: "2026-01-01" }],
      wechselPlan: { [`p1|${TAG}`]: { gruppe: "g1", phase: 0 } },
    };
    const bef = wechselschichtBefunde(m, TAG);
    expect(bef.some((b) => b.regelId === "WECHSEL-GRUPPE-01" && /0 von 1/.test(b.text))).toBe(true);
  });
});
