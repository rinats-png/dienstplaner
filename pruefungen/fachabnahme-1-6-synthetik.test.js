/* ==========================================================================
   FACHLICHE ABNAHMEN #1–#6 (M1–M6) — SYNTHETISCHE AUTOMATISIERTE VORPRÜFUNG

   Abgedeckt (ausschließlich synthetische Daten, feste Uhrzeit, kein Netz):
     M1  posten              (Sicherheit: Objekte, Posten, Wechsel, Alleinarbeit, § 34a)
     M2  wachbuch            (Sicherheit: Unveränderlichkeit, 7-Tage-Nachtrag, Einheit, W5-DST)
     M3  objektbericht       (Sicherheit: Ist-Dienstzeit, ungeklärt, Kleine-Zahlen-Hinweis, CSV)
     M4  bereichsplan        (Pflege/Klinik: Wohnbereiche, Einheitenbindung, SV-Schreibgrenze)
     M5  pflegequal + pebem  (Pflege/Klinik: Niveaus, § 43b-Trennung, § 113c-PeBeM)
     M6  bereitschaftsdienst (Klinik: Stufen, Inanspruchnahme, E-3-Grenzen, DST, M-BD2)

   Prüfdimensionen:
     - Klein- (~6), Mittel- (~48) und Großbetriebe (~240 Personen)
     - Mehrstandort (HE, BY, SN) & mehrere Dienstgruppen (Einheiten)
     - Rollen/Rechte (Leitung, Planung, Schichtverantwortung, Beschäftigte, Betriebsrat, Demo)
     - Kurzfristige Ausfälle, Qualifikationskonflikte, Mitbestimmungs-Workflow
     - Monats-/Jahreswechsel, Schaltjahr 2028 (2028-02-29), DST (März/Oktober), Nachtarbeit
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { BRANCHENMODULE, modulAktiv, modulVon, modulParameter } from "../server/lib/branchenmodule.mjs";
import { REGELN_BRANCHEN } from "../server/lib/branchenkatalog.mjs";
import { pruefeRegel } from "../server/lib/regelbaukasten.mjs";
import { einteilungsBefunde, qualGueltig } from "../server/lib/fachpruefung.mjs";
import { branchenBefunde } from "../server/lib/branchenbefunde.mjs";
import { feiertagFuer } from "../server/lib/isteinfrieren.mjs";
import { sollMonat } from "../server/lib/monatssoll.mjs";
import { s34aFehlt, s34aEinrichten } from "../server/lib/s34a.mjs";

import {
  postenAbschnitte,
  postenZeitraeume,
  postenBesetzung,
  postenLage,
  postenBefunde,
  alleinarbeitHinweis,
} from "../server/lib/modul-posten.mjs";
import {
  pruefeWachbuchEintrag,
  wachbuchEinheit,
  wachbuchTagGrund,
  wachbuchZusammen,
  wachbuchSicht,
  wachbuchAusgabe,
  kontrollgangLuecken,
  WACHBUCH_ZUGRIFF,
} from "../server/lib/modul-wachbuch.mjs";
import { wachbuchAnhaengen, WB } from "../server/lib/modul-wachbuchweg.mjs";
import {
  objektberichtDaten,
  objektberichtCsv,
  objektberichtVerdichtung,
  OBJEKTBERICHT_MINDESTZAHL,
} from "../server/lib/modul-objektbericht.mjs";
import { objektberichtErzeugen, objektberichtAbfrage, OB } from "../server/lib/modul-objektberichtweg.mjs";
import { dienstzeitImBetrieb, DIENSTZEIT_GRUND } from "../server/lib/modul-objektbericht-dienstzeit.mjs";
import {
  bereichsLage,
  bereichsplanBefunde,
  bereichsplanZusammen,
  bereichsPlanSchicht,
  funktionsBesetzung,
} from "../server/lib/modul-bereichsplan.mjs";
import {
  istBetreuungsQualifikation,
  pruefePflegeNiveaus,
  pflegeVerteilung,
  pflegeQualAenderung,
  pflegequalBefunde,
  pflegequalIndex,
} from "../server/lib/modul-pflegequal.mjs";
import {
  PEBEM_STANDARD_VERSIONEN,
  pruefePebemFassung,
  bewertePebemEinheit,
} from "../server/lib/modul-pebem.mjs";
import {
  bereitschaftIndex,
  bereitschaftAnrechnung,
  bereitschaftTagesMinuten,
  bereitschaftMonatsMinuten,
  bereitschaftWochenBefunde,
  bereitschaftKontoTage,
  bereitschaftRuheBefunde,
  bereitschaftZusammen,
  gebundeneStufen,
} from "../server/lib/modul-bereitschaftsdienst.mjs";
import {
  vorgangErstellen,
  workflowUebergang,
  auflageErfuellen,
  gegenstandSnapshotHash,
} from "../server/lib/mitbestimmung-workflow.mjs";
import { istGrundgeruest, TARIFVORLAGEN_GERUESTE } from "../server/lib/tarifvorlagen.mjs";
import { branchenbestand, schreibeAls } from "./hilfen/branchenbetrieb.mjs";

const HEUTE = "2026-12-23";
const auswerten = (r, kontext) => pruefeRegel(r, kontext);
const regelVon = (id) => REGELN_BRANCHEN.find((r) => r.id === id);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
});

afterEach(() => {
  vi.useRealTimers();
});

const personBasis = (id, einheitId, mehr = {}) => ({
  id,
  vorname: `Vor_${id}`,
  nachname: `Nach_${id}`,
  rolle: "mitarbeiter",
  bereich: einheitId,
  status: "aktiv",
  eintritt: "2020-01-01",
  austritt: null,
  geburtstag: "1985-05-10",
  wochenstunden: 40,
  imSchichtdienst: true,
  qualifikationen: [],
  qualNachweise: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId }],
  ...mehr,
});

const schalterMitGrundlage = (...ids) => Object.fromEntries(ids.map((id) => {
  const mod = modulVon(id);
  return [id, {
    an: true,
    ...(mod && mod.mitbestimmung
      ? {
        mitbestimmung: {
          bestaetigt: true,
          grundlage: "BV Nr. 12/2026 (synthetisch)",
          bestaetigtAm: "2026-12-20T08:00:00Z",
          bestaetigtVon: "l1",
        },
      }
      : {}),
  }];
}));

describe("M1 — Objektbezogene Posten (Sicherheit: Kleinbetrieb, Nachtarbeit, Wechsel, § 34a, Ausfall)", () => {
  const kleinSicherheitsbetrieb = () => {
    const basis = {
      id: "m-sich-klein",
      name: "Objektschutz Klein (synthetisch)",
      branche: "sicherheit",
      bundesland: "NW",
      pakete: ["sicherheit"],
      einheiten: [
        { id: "e-pforte", name: "Pforte", standortId: "st-1" },
        { id: "e-streife", name: "Streife", standortId: "st-2" },
      ],
      standorte: [
        { id: "st-1", name: "Werk Nord", bundesland: "NW" },
        { id: "st-2", name: "Werk Süd", bundesland: "BY" },
      ],
      dienstarten: [
        { id: "N", name: "Nachtdienst", kurz: "N", start: "22:00", ende: "06:00", pause: 0, form: "regel", s34a: "sachkunde", mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } },
        { id: "T", name: "Tagesdienst", kurz: "T", start: "06:00", ende: "14:00", pause: 30, form: "regel", s34a: "bewachung", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      ],
      zyklus: { tage: ["-"] },
      anker: "2026-01-01",
      qualifikationen: [
        { id: "q-zuv", name: "Zuverlässigkeit geprüft (§ 34a)", s34a: "zuverlaessigkeit", nachweisPflicht: true },
        { id: "q-sk", name: "Sachkundeprüfung § 34a GewO", s34a: "sachkunde", nachweisPflicht: true },
        { id: "q-unt", name: "Unterrichtung § 34a GewO", s34a: "unterrichtung", nachweisPflicht: true },
        { id: "q-gls", name: "Gleichwertig Sachkunde (§ 34a)", s34a: "gleichSachkunde", nachweisPflicht: true },
      ],
      objekte: [
        {
          id: "obj-nord",
          name: "Werk Nord",
          standortId: "st-1",
          einheitId: "e-pforte",
          posten: [
            {
              id: "po-pforte",
              name: "Hauptpforte 24/7",
              soll: { N: 2, T: 1 },
              qualifikationen: ["q-zuv", "q-sk"],
              alleinarbeit: true,
              gefaehrdungsbeurteilung: "GBU-2026-Pforte",
              einheitId: "e-pforte",
            },
            {
              id: "po-streife",
              name: "City-Streife",
              soll: { N: 1 },
              qualifikationen: ["q-zuv", "q-sk"],
              alleinarbeit: true,
              gefaehrdungsbeurteilung: "GBU-2026-Streife",
              einheitId: "e-streife",
            },
          ],
        },
      ],
      einstellungen: {
        ruhezeit: 11,
        s34a: { aktiv: true, seit: "2026-01-01", von: "l1" },
        branchenmodule: schalterMitGrundlage("posten", "wachbuch", "objektbericht"),
      },
      personen: [
        personBasis("p1", "e-pforte", {
          qualifikationen: ["q-zuv", "q-sk"],
          qualNachweise: [{ qualId: "q-zuv", ablauf: "2028-12-31" }, { qualId: "q-sk", ablauf: "2030-12-31" }],
        }),
        personBasis("p2", "e-pforte", {
          qualifikationen: ["q-zuv", "q-gls"],
          qualNachweise: [{ qualId: "q-zuv", ablauf: "2028-12-31" }, { qualId: "q-gls", datei: "IHK-Bescheid-2025", vorhanden: true }],
        }),
        personBasis("p3", "e-streife", {
          qualifikationen: ["q-zuv", "q-unt"],
          qualNachweise: [{ qualId: "q-zuv", ablauf: "2028-12-31" }, { qualId: "q-unt", ablauf: "2026-12-22" }],
        }),
        personBasis("p4", "e-streife", {
          qualifikationen: ["q-zuv", "q-gls"],
          qualNachweise: [{ qualId: "q-zuv", ablauf: "2028-12-31" }], // gleichSachkunde ohne Fundstelle!
        }),
      ],
      postenPlan: {
        "p1|2026-12-31": [{ posten: "po-pforte" }, { ab: "02:00", posten: "po-streife" }],
        "p2|2026-12-31": "po-pforte",
        "p3|2026-12-31": "po-streife",
      },
      abweichungen: {
        "p1|2026-12-31": "N",
        "p2|2026-12-31": "N",
        "p3|2026-12-31": "N",
      },
      erfassung: {},
      abwesenheiten: [],
    };
    return s34aEinrichten(basis, { seit: "2026-01-01", von: "l1" });
  };

  it("Postenwechsel über Mitternacht (Silvester 2026-12-31) zählt zeitanteilig ohne Doppelzählung und meldet knappen Zeitpunkt sowie Alleinarbeit", () => {
    const m = kleinSicherheitsbetrieb();
    expect(modulAktiv(m, "posten")).toBe(true);
    const da = m.dienstarten[0]; // N: 22:00-06:00
    const abschnitte = postenAbschnitte(m.postenPlan["p1|2026-12-31"]);
    expect(abschnitte).toEqual([{ posten: "po-pforte", ab: null }, { posten: "po-streife", ab: "02:00" }]);
    const zr = postenZeitraeume(m.postenPlan["p1|2026-12-31"], da);
    expect(zr).toEqual([{ posten: "po-pforte", von: 0, bis: 240 }, { posten: "po-streife", von: 240, bis: 480 }]);

    const imDienst = [m.personen[0], m.personen[1], m.personen[2]];
    const lage = postenLage(m, "2026-12-31", "N", imDienst);
    const pforte = lage.find((x) => x.posten === "po-pforte");
    const streife = lage.find((x) => x.posten === "po-streife");

    // po-pforte: ab 02:00 nur noch p2 -> min=1 < soll=2 (fehlt 1), Einzelbesetzung löst Alleinarbeitshinweis aus
    expect(pforte.soll).toBe(2);
    expect(pforte.ist).toEqual(["p2"]);
    expect(pforte.fehlt).toBe(1);
    expect(pforte.alleinarbeitHinweis).toContain("GBU-2026-Pforte");

    // po-streife: 22:00-02:00 nur p3 (min=1), 02:00-06:00 p1+p3 -> einzeln=true wegen erstem Teilabschnitt!
    expect(streife.soll).toBe(1);
    expect(streife.ist).toEqual(["p3"]);
    expect(streife.alleinarbeitHinweis).toContain("GBU-2026-Streife");

    const befundeP1 = postenBefunde(m, da, "2026-12-31", m.personen[0], imDienst, { auswerten, qualGueltig, heute: "2026-12-31" });
    expect(befundeP1.some((b) => b.regelId === "POSTEN-BESETZUNG-01" && b.stufe === "hinweis" && b.text.includes("knappster Zeitpunkt"))).toBe(true);
    expect(befundeP1.some((b) => b.sperrt === true)).toBe(false);
  });

  it("§ 34a-Qualifikationskonflikte: fehlende Sachkunde, gleichwertig ohne Fundstelle und abgelaufene Unterrichtung werden erkannt", () => {
    const m = kleinSicherheitsbetrieb();
    const da = m.dienstarten[0]; // s34a: "sachkunde"
    // p2 hat gleichSachkunde mit datei -> gültig
    expect(s34aFehlt(m, m.personen[1], da, (qid) => qualGueltig(m, m.personen[1], qid, "2026-12-31"))).toBeNull();
    // p3 hat nur abgelaufene Unterrichtung (2026-12-22 < 2026-12-31) -> fehlt Sachkunde
    const f3 = s34aFehlt(m, m.personen[2], da, (qid) => qualGueltig(m, m.personen[2], qid, "2026-12-31"));
    expect(f3).not.toBeNull();
    expect(f3.fehlt[0]).toContain("Sachkunde");
    // p4 hat gleichSachkunde OHNE Fundstelle (datei/vorhanden fehlt) -> nicht anerkannt!
    const f4 = s34aFehlt(m, m.personen[3], da, (qid) => qualGueltig(m, m.personen[3], qid, "2026-12-31"));
    expect(f4).not.toBeNull();

    // POSTEN-QUAL-01 für p3 (hat q-sk nicht) bleibt Hinweis ohne Sperre
    const qb = postenBefunde(m, da, "2026-12-31", m.personen[2], [m.personen[2]], { auswerten, qualGueltig, heute: "2026-12-31" });
    expect(qb.some((b) => b.regelId === "POSTEN-QUAL-01" && b.stufe === "hinweis")).toBe(true);
    expect(qb.every((b) => !b.sperrt)).toBe(true);
  });

  it("Kurzfristiger Ausfall eines Wächters reduziert Posten-Ist und erzeugt Alleinarbeit- + Besetzungshinweis, bleibt speicherbar", () => {
    const m = kleinSicherheitsbetrieb();
    m.postenPlan["p1|2026-12-31"] = "po-pforte";
    m.postenPlan["p2|2026-12-31"] = "po-pforte";
    // p2 fällt kurzfristig krank aus -> nur p1 steht in personenImDienst
    const lageVorAusfall = postenLage(m, "2026-12-31", "N", [m.personen[0], m.personen[1]]);
    expect(lageVorAusfall.find((x) => x.posten === "po-pforte").fehlt).toBe(0);
    expect(lageVorAusfall.find((x) => x.posten === "po-pforte").alleinarbeitHinweis).toBeNull();

    const lageNachAusfall = postenLage(m, "2026-12-31", "N", [m.personen[0]]);
    const pf = lageNachAusfall.find((x) => x.posten === "po-pforte");
    expect(pf.ist).toEqual(["p1"]);
    expect(pf.fehlt).toBe(1);
    expect(pf.alleinarbeitHinweis).toContain("eine Person allein");
    expect(alleinarbeitHinweis(m.objekte[0].posten[0], 2)).toBeNull();
  });

  it("Schaltjahr 2028-02-29 und Mehrstandort-Feiertage (NW vs. BY) bleiben in Soll und Modulschreibung konsistent", () => {
    const m = kleinSicherheitsbetrieb();
    const p1 = m.personen[0];
    const p3 = m.personen[2];
    expect(feiertagFuer(m, "2026-01-06", p1)).toBeNull(); // NW
    expect(feiertagFuer(m, "2026-01-06", p3)).toBe("Heilige Drei Könige"); // BY
    expect(sollMonat(m, p1, "2028-02")).toBe(168); // Feb 2028: 21 Mo-Fr inkl. Di 29.02.2028 = 168 h

    const g = branchenbestand({ pakete: ["sicherheit"] });
    g.mandanten[0].objekte = m.objekte;
    g.mandanten[0].einstellungen.branchenmodule = schalterMitGrundlage("posten");
    const ok2028 = schreibeAls(g, "LT", (x) => { x.postenPlan = { "a1|2028-02-29": "po-pforte" }; });
    expect(ok2028.verweigert).toBeFalsy();
    const bad2027 = schreibeAls(g, "LT", (x) => { x.postenPlan = { "a1|2027-02-29": "po-pforte" }; });
    expect(bad2027.verweigert).toMatch(/Person\|JJJJ-MM-TT/);
  });
});

describe("M2 — Wachbuch (Unveränderlichkeit, 7-Tage-Nachtragsgrenze, Einheit, Rollen, W5-DST-Kontrollgänge)", () => {
  const wachbuchBetrieb = () => ({
    id: "m-wb",
    name: "Wachbuch Betrieb (synthetisch)",
    pakete: ["sicherheit"],
    einheiten: [
      { id: "e-nord", name: "Nord" },
      { id: "e-sued", name: "Süd" },
    ],
    dienstarten: [{ id: "N", name: "Nacht", start: "22:00", ende: "06:00" }],
    zyklus: { tage: ["N"] },
    anker: "2026-12-01",
    objekte: [
      {
        id: "obj-1",
        name: "Werk Ost",
        einheitId: "e-nord",
        posten: [
          { id: "po-1", name: "Tor 1", einheitId: "e-nord", soll: { N: 1 } },
          { id: "po-2", name: "Tor 2", einheitId: "e-sued", soll: { N: 1 } },
        ],
      },
    ],
    personen: [
      personBasis("l1", "e-nord", { rolle: "leitung" }),
      personBasis("s1", "e-nord", { rolle: "subplaner" }),
      personBasis("a1", "e-nord", { rolle: "mitarbeiter" }),
      personBasis("a2", "e-sued", { rolle: "mitarbeiter" }),
      personBasis("b1", "e-nord", { rolle: "betriebsrat" }),
    ],
    abweichungen: {},
    postenPlan: {
      "a1|2026-12-16": "po-1", // Am 16.12. auf po-1 (e-nord) -> Nachtrag Tag 7 am 23.12. zulässig mit e-nord
      "a1|2026-12-23": "po-2", // Springer in fremder Einheit e-sued -> Einheit kommt vom Posten po-2!
      "a2|2026-12-23": "po-1",
    },
    einstellungen: {
      branchenmodule: {
        posten: { an: true },
        wachbuch: {
          an: true,
          mitbestimmung: {
            bestaetigt: true,
            grundlage: "BV Wachbuch § 87",
            bestaetigtAm: "2026-12-20T08:00:00Z",
            bestaetigtVon: "l1",
          },
          parameter: { kontrollIntervallMinuten: 120 },
        },
      },
    },
    wachbuch: {
      "wb-alt7|2026-12-16": {
        id: "wb-alt7", datum: "2026-12-16", uhrzeit: "23:10", objektId: "obj-1", art: "vorkommnis",
        text: "Tor verschlossen", einheitId: "e-nord", vonId: "a1", erfasst: "2026-12-16T23:12:00Z",
      },
      "wb-alt8|2026-12-15": {
        id: "wb-alt8", datum: "2026-12-15", uhrzeit: "22:30", objektId: "obj-1", art: "vorkommnis",
        text: "Rundgang Start", einheitId: "e-nord", vonId: "a1", erfasst: "2026-12-15T22:31:00Z",
      },
    },
  });

  it("Unveränderlichkeit, serverseitige Einheitsableitung & Idempotenz über POST /api/wachbuch und PUT-Zusammenführer", () => {
    const m = wachbuchBetrieb();
    // 1. SV darf über POST /api/wachbuch nicht eintragen (WACHBUCH_ROLLE)
    const sv = wachbuchAnhaengen(m, { personId: "s1", rolle: "subplaner" }, {
      datum: "2026-12-23", uhrzeit: "22:15", objektId: "obj-1", art: "kontrollgang", text: "Kontrolle",
    }, { jetzt: "2026-12-23T22:15:00Z", id: "wb-neu001", heute: "2026-12-23" });
    expect(sv.status).toBe(403);
    expect(sv.code).toBe(WB.ROLLE);

    // 2. Demo-Leitung wird abgelehnt
    const demo = wachbuchAnhaengen(m, { personId: "l1", rolle: "leitung", demo: true }, {
      datum: "2026-12-23", uhrzeit: "22:15", objektId: "obj-1", art: "hinweis", text: "Demo",
    }, { jetzt: "2026-12-23T22:15:00Z", id: "wb-neu002", heute: "2026-12-23" });
    expect(demo.status).toBe(403);

    // 3. Client darf vonId/erfasst/einheitId nicht mitschleusen
    const spoof = wachbuchAnhaengen(m, { personId: "a1", rolle: "mitarbeiter" }, {
      datum: "2026-12-23", uhrzeit: "22:15", objektId: "obj-1", art: "kontrollgang", text: "OK", einheitId: "e-nord",
    }, { jetzt: "2026-12-23T22:15:00Z", id: "wb-neu003", heute: "2026-12-23" });
    expect(spoof.status).toBe(400);
    expect(spoof.code).toBe(WB.SERVERFELD);

    // 4. Eingeteilte MA a1 auf po-2 -> Einheit wird serverseitig aus Posten po-2 ("e-sued") abgeleitet; Idempotenzschlüssel verhindert Duplikat
    const ok1 = wachbuchAnhaengen(m, { personId: "a1", rolle: "mitarbeiter" }, {
      id: "wb-client01", datum: "2026-12-23", uhrzeit: "22:30", objektId: "obj-1", art: "kontrollgang", text: "Tor 2 geprüft",
    }, { jetzt: "2026-12-23T22:31:00Z", id: "wb-fallback01", heute: "2026-12-23" });
    expect(ok1.wiederholt).toBe(false);
    expect(ok1.eintrag.einheitId).toBe("e-sued");
    expect(ok1.eintrag.vonId).toBe("a1");

    const okDup = wachbuchAnhaengen(ok1.mandant, { personId: "a1", rolle: "mitarbeiter" }, {
      id: "wb-client01", datum: "2026-12-23", uhrzeit: "22:30", objektId: "obj-1", art: "kontrollgang", text: "Tor 2 geprüft",
    }, { jetzt: "2026-12-23T22:32:00Z", id: "wb-fallback02", heute: "2026-12-23" });
    expect(okDup.wiederholt).toBe(true);
    expect(Object.keys(okDup.mandant.wachbuch)).toHaveLength(3);

    // 5. Manipulation gespeicherter Einträge im PUT-Weg scheitert (W2 a)
    const manip = wachbuchZusammen(m, {
      ...m,
      wachbuch: { ...m.wachbuch, "wb-alt7|2026-12-16": { ...m.wachbuch["wb-alt7|2026-12-16"], text: "Geändert" } },
    }, { person: "l1", jetzt: "2026-12-23T10:00:00Z", darfEintragen: () => true, heute: "2026-12-23", rolle: "leitung", personAktiv: true });
    expect(manip.grund).toContain("nicht geändert oder entfernt");
  });

  it("Nachtragsfrist exakt 7 Kalendertage (MA ohne Begründung) vs. Tag 8 (nur Leitung mit >= 20 Zeichen Begründung) inkl. Jahreswechsel & Sicht", () => {
    const m = wachbuchBetrieb();
    // Tag 7 (2026-12-16 am 2026-12-23): MA darf Nachtrag ohne Begründung schreiben
    const tag7 = wachbuchAnhaengen(m, { personId: "a1", rolle: "mitarbeiter" }, {
      datum: "2026-12-16", uhrzeit: "23:15", objektId: "obj-1", art: "vorkommnis", text: "Nachmeldung Schlüssel", nachtragZu: "wb-alt7",
    }, { jetzt: "2026-12-23T10:00:00Z", id: "wb-nachtrag07", heute: "2026-12-23" });
    expect(tag7.wiederholt).toBe(false);
    expect(tag7.eintrag.einheitId).toBe("e-nord");

    // Tag 8 (2026-12-15 am 2026-12-23): MA abgelehnt, Leitung ohne/zu kurzer Begründung abgelehnt, Leitung mit >=20 Zeichen OK
    const tag8Ma = wachbuchTagGrund({ datum: "2026-12-15", nachtragZu: "wb-alt8" }, { heute: "2026-12-23", rolle: "mitarbeiter" });
    expect(tag8Ma).toContain("7 Tage");
    const tag8Kurz = wachbuchTagGrund({ datum: "2026-12-15", nachtragZu: "wb-alt8", begruendung: "Zu kurz" }, { heute: "2026-12-23", rolle: "leitung" });
    expect(tag8Kurz).toContain("20 bis 500");
    const tag8Lt = wachbuchAnhaengen(m, { personId: "l1", rolle: "leitung" }, {
      datum: "2026-12-15", uhrzeit: "22:35", objektId: "obj-1", art: "vorkommnis",
      text: "Nachtrag nach Klärung", nachtragZu: "wb-alt8", begruendung: "Schriftliche Rückmeldung der Objektleitung liegt vor.",
    }, { jetzt: "2026-12-23T10:05:00Z", id: "wb-nachtrag08", heute: "2026-12-23" });
    expect(tag8Lt.wiederholt).toBe(false);

    // Jahreswechsel: 2026-12-28 am 2027-01-04 = exakt 7 Tage -> innerhalb Frist; 2027-01-05 -> Tag 8!
    expect(wachbuchTagGrund({ datum: "2026-12-28", nachtragZu: "wb-x" }, { heute: "2027-01-04", rolle: "mitarbeiter" })).toBeNull();
    expect(wachbuchTagGrund({ datum: "2026-12-28", nachtragZu: "wb-x" }, { heute: "2027-01-05", rolle: "mitarbeiter" })).toContain("7 Tage");

    // Rollensicht: SV nur eigene Einheit, MA nur eigene, BR und Auftraggeber nichts
    expect(wachbuchSicht(tag8Lt.mandant.wachbuch, { zugriff: WACHBUCH_ZUGRIFF.BR })).toEqual([]);
    expect(wachbuchSicht(tag8Lt.mandant.wachbuch, { zugriff: WACHBUCH_ZUGRIFF.MA, person: "a2" })).toEqual([]);
    expect(wachbuchSicht(tag8Lt.mandant.wachbuch, { zugriff: WACHBUCH_ZUGRIFF.SV, eigeneEinheit: "e-sued" })).toEqual([]);
    const aus = wachbuchAusgabe(tag8Lt.mandant.wachbuch, { objektId: "obj-1", von: "2026-12-15", bis: "2026-12-16", zugriff: "voll" });
    expect(aus.eintraege).toHaveLength(2);
    expect(aus.eintraege[0].nachtraege).toHaveLength(1);

    // pruefeWachbuchEintrag + wachbuchEinheit direkt prüfen (Schaltjahr 2028-02-29)
    expect(wachbuchEinheit(m, { objektId: "obj-1", datum: "2026-12-23", person: "a1" })).toBe("e-sued");
    expect(pruefeWachbuchEintrag({
      id: "wb-sj28", datum: "2028-02-29", uhrzeit: "03:00", objektId: "obj-1", art: "kontrollgang",
      text: "Schalttag ok", vonId: "a1", erfasst: "2028-02-29T03:01:00Z",
    }, { objekte: m.objekte })).toBeNull();
  });

  it("W5-Kontrollgang-Lücken berücksichtigen Sommer-/Winterzeit (März 23h vs. Oktober 25h)", () => {
    // Frühjahr: Nacht vom 2027-03-27 auf Sonntag 2027-03-28 (02:00 -> 03:00 fehlt): 01:30 bis 03:30 sind real 60 min (<= 120), KEINE Lücke!
    const wFrueh = {
      "k1|2027-03-27": { id: "k1", datum: "2027-03-27", uhrzeit: "23:45", objektId: "obj-1", art: "kontrollgang" },
      "k2|2027-03-28": { id: "k2", datum: "2027-03-28", uhrzeit: "01:30", objektId: "obj-1", art: "kontrollgang" },
      "k3|2027-03-28": { id: "k3", datum: "2027-03-28", uhrzeit: "03:30", objektId: "obj-1", art: "kontrollgang" },
      "k4|2027-03-28": { id: "k4", datum: "2027-03-28", uhrzeit: "05:15", objektId: "obj-1", art: "kontrollgang" },
    };
    expect(kontrollgangLuecken(wFrueh, { objektId: "obj-1", datum: "2027-03-27", intervallMinuten: 120, von: "22:00", bis: "06:00" })).toEqual([]);

    // Herbst: Nacht vom 2027-10-30 auf Sonntag 2027-10-31 (03:00 -> 02:00 doppelt): 01:45 (MESZ) bis 03:15 (MEZ) sind real 150 min (> 120 -> Lücke 150 min!)
    const wHerbst = {
      "h1|2027-10-30": { id: "h1", datum: "2027-10-30", uhrzeit: "23:45", objektId: "obj-1", art: "kontrollgang" },
      "h2|2027-10-31": { id: "h2", datum: "2027-10-31", uhrzeit: "01:45", objektId: "obj-1", art: "kontrollgang" },
      "h3|2027-10-31": { id: "h3", datum: "2027-10-31", uhrzeit: "03:15", objektId: "obj-1", art: "kontrollgang" },
      "h4|2027-10-31": { id: "h4", datum: "2027-10-31", uhrzeit: "05:00", objektId: "obj-1", art: "kontrollgang" },
    };
    const luecken = kontrollgangLuecken(wHerbst, { objektId: "obj-1", datum: "2027-10-30", intervallMinuten: 120, von: "22:00", bis: "06:00" });
    expect(luecken).toEqual([{ von: "01:45", bis: "03:15", minuten: 150 }]);
  });
});

describe("M3 — Objektbericht (Reproduzierbarkeit, Ist-Verifikation, Kleine-Zahlen-Hinweis, CSV-Schutz, Rollen)", () => {
  const berichtBetrieb = () => ({
    id: "m-ob",
    name: "=SUMME(A1); Werk Mitte",
    pakete: ["sicherheit"],
    einheiten: [{ id: "e1", name: "Objektteam" }],
    dienstarten: [{ id: "N", name: "Nacht", start: "22:00", ende: "06:00" }],
    zyklus: { tage: ["-"] },
    anker: "2026-12-01",
    objekte: [
      {
        id: "obj-m",
        name: "+Werk Mitte",
        einheitId: "e1",
        posten: [
          { id: "po-einzel", name: "Empfang", soll: { N: 2 } }, // Soll 2 < OBJEKTBERICHT_MINDESTZAHL (3) -> kleine Zahl!
          { id: "po-gross", name: "Torhalle", soll: { N: 3 } },
        ],
      },
    ],
    personen: [
      personBasis("p1", "e1", { vorname: "Anna", nachname: "Klara", rolle: "mitarbeiter" }),
      personBasis("p2", "e1", { vorname: "Bernd", nachname: "Geheim", rolle: "mitarbeiter" }),
      personBasis("l1", "e1", { vorname: "Lea", nachname: "Leitung", rolle: "leitung" }),
    ],
    abweichungen: {
      "p1|2027-12-31": "N",
      "p2|2027-12-31": "N",
      "p1|2028-01-01": "N",
    },
    postenPlan: {
      "p1|2027-12-31": "po-einzel",
      "p2|2027-12-31": "po-einzel",
      "p1|2028-01-01": "po-einzel",
    },
    erfassung: {
      "p1|2027-12-31": { start: "22:00", ende: "06:00", bestaetigt: true },
      "p2|2027-12-31": { start: "22:00", ende: "06:00", bestaetigt: false }, // unbestätigt -> 2027-12-31 ungeklärt!
      "p1|2028-01-01": { start: "22:00", ende: "06:00", bestaetigt: true },
    },
    einstellungen: { branchenmodule: schalterMitGrundlage("posten", "wachbuch", "objektbericht") },
    wachbuch: {
      "wb-1|2027-12-31": {
        id: "wb-1", datum: "2027-12-31", uhrzeit: "23:55", objektId: "obj-m", art: "vorkommnis",
        text: "KLARNAME Anna Klara intern", vonId: "p1", erfasst: "2027-12-31T23:56:00Z",
      },
      "wb-1n|2027-12-31": {
        id: "wb-1n", datum: "2027-12-31", uhrzeit: "23:59", objektId: "obj-m", art: "vorkommnis",
        text: "Nachtrag zählt nicht doppelt", nachtragZu: "wb-1", vonId: "l1", erfasst: "2028-01-02T09:00:00Z",
      },
    },
  });

  it("liefert über Jahreswechsel nur aggregierte Werte, markiert unbestätigte Ist-Zeit als ungeklärt, warnt bei kleinen Zahlen und entschärft CSV", () => {
    const m = berichtBetrieb();
    const abfrage = objektberichtAbfrage(new URLSearchParams("objekt=obj-m&von=2027-12-31&bis=2028-01-01&format=csv"));
    expect(abfrage.fehler).toBeUndefined();

    // SV, MA, BR bekommen 403 OBJEKTBERICHT_ROLLE
    for (const r of ["subplaner", "mitarbeiter", "betriebsrat"]) {
      const nein = objektberichtErzeugen({ rolle: r, roh: m, sicht: m, abfrage });
      expect(nein.status).toBe(403);
      expect(nein.code).toBe(OB.ROLLE);
    }

    // Leitung erhält CSV (BOM + Formel-Entschärfung + keine Klarnamen + kein Freitext + nur 1 Wachbuchereignis)
    const res = objektberichtErzeugen({ rolle: "leitung", roh: m, sicht: m, abfrage });
    expect(res.status).toBe(200);
    expect(res.csv.inhalt.startsWith("\uFEFF")).toBe(true);
    expect(res.csv.inhalt).toContain("'+Werk Mitte"); // CSV-Injection geschützt
    expect(res.csv.inhalt).toContain(";ungeklärt;"); // 2027-12-31 wegen unbestätigtem p2
    expect(res.csv.inhalt).toContain(";1;1;ok;ja"); // 2028-01-01 mit kleiner Zahl (soll 2 < 3)
    expect(res.csv.inhalt).not.toContain("KLARNAME");
    expect(res.csv.inhalt).not.toContain("Geheim");
    expect(res.hinweise[0]).toContain(String(OBJEKTBERICHT_MINDESTZAHL));

    // Reproduzierbarkeit: JSON-Lauf zweimal identisch, 1 Ereignis (Nachtrag nicht doppelt), Dienstzeit-Grundcode für p2
    const dz31 = dienstzeitImBetrieb(m, "2027-12-31", "N", undefined, "obj-m");
    expect(dz31).toEqual({ personen: null, grund: DIENSTZEIT_GRUND.NICHT_BESTAETIGT });
    const j1 = objektberichtErzeugen({ rolle: "planer", roh: m, sicht: m, abfrage: { ...abfrage, format: "json" } });
    const j2 = objektberichtErzeugen({ rolle: "planer", roh: m, sicht: m, abfrage: { ...abfrage, format: "json" } });
    expect(JSON.stringify(j1)).toBe(JSON.stringify(j2));
    expect(j1.bericht.ereignisse).toEqual([{ datum: "2027-12-31", uhrzeit: "23:55", art: "vorkommnis" }]);
    expect(objektberichtVerdichtung(j1.bericht).kleineZahl).toBe(true);
  });

  it("Abhängigkeit: ohne aktives Modul posten wirkt objektbericht nicht (403); Schaltjahr-Zeitraum zählt 2028-02-29 korrekt", () => {
    const m = berichtBetrieb();
    delete m.einstellungen.branchenmodule.posten;
    expect(modulAktiv(m, "objektbericht")).toBe(false);
    const aus = objektberichtErzeugen({
      rolle: "leitung", roh: m, sicht: m, abfrage: { objekt: "obj-m", von: "2028-02-28", bis: "2028-03-01", format: "json" },
    });
    expect(aus.status).toBe(403);
    expect(aus.code).toBe(OB.MODUL);

    const d = objektberichtDaten(m, { objektId: "obj-m", von: "2028-02-28", bis: "2028-03-01", zugriff: "voll", dienstzeit: () => [] });
    expect(d.tage.map((t) => t.datum)).toEqual(["2028-02-28", "2028-02-29", "2028-03-01"]);
  });
});

describe("M4 — Bereichsplan (Mittelbetrieb Mehrstandort, Einheitenbindung, SV-Grenze, Ausfall & Rettung)", () => {
  const mittelPflegebetrieb = () => {
    const einheiten = [
      {
        id: "e-rose",
        name: "Haus Rose (HE)",
        standortId: "st-he",
        bereiche: [
          { id: "wb-1", name: "WB Erdgeschoss", soll: { F: 3, S: 2 } },
          { id: "wb-2", name: "WB Obergeschoss", soll: { F: 2 } },
        ],
      },
      {
        id: "e-lilie",
        name: "Haus Lilie (SN)",
        standortId: "st-sn",
        bereiche: [{ id: "wb-3", name: "WB Lilie", soll: { F: 2 } }],
      },
    ];
    const personen = [
      personBasis("lt", "ALLE", { rolle: "leitung" }),
      personBasis("sv1", "e-rose", { rolle: "subplaner" }),
    ];
    const plan = {};
    for (let i = 1; i <= 46; i++) {
      const pid = `pf-${i}`;
      const eid = i <= 24 ? "e-rose" : "e-lilie";
      personen.push(personBasis(pid, eid, {
        qualifikationen: i % 5 === 0 ? ["q-bk"] : (i % 2 === 0 ? ["q-pfk"] : ["q-pa"]),
        qualNachweise: [{ qualId: "q-masern", ablauf: "2035-01-01", vorhanden: true }],
      }));
      plan[`${pid}|2028-02-29`] = eid === "e-rose" ? (i <= 12 ? "wb-1" : "wb-2") : "wb-3";
    }
    return {
      id: "m-mittel-pflege",
      name: "Pflegeverbund Mittel (synthetisch)",
      branche: "pflege",
      bundesland: "HE",
      pakete: ["pflege"],
      standorte: [
        { id: "st-he", name: "Kassel", bundesland: "HE" },
        { id: "st-sn", name: "Leipzig", bundesland: "SN" },
      ],
      einheiten,
      dienstarten: [
        { id: "F", name: "Früh", start: "06:00", ende: "14:00" },
        { id: "S", name: "Spät", start: "14:00", ende: "22:00" },
      ],
      qualifikationen: [
        { id: "q-pfk", name: "Pflegefachkraft", fachkraft: true },
        { id: "q-pa", name: "Pflegeassistenz", fachkraft: false },
        { id: "q-bk", name: "Betreuungskraft § 43b SGB XI", fachkraft: false, grundlage: "§ 43b SGB XI" },
        { id: "q-masern", name: "Masernschutzstatus", nurStatus: true },
      ],
      personen,
      bereichsPlan: plan,
      einstellungen: {
        branchenmodule: {
          bereichsplan: { an: true },
          pflegequal: { an: true, parameter: { mindestFachkraefte: 2, mindestPflegekraefte: 4 } },
        },
      },
    };
  };

  it("erkennt Unterbesetzung im Wohnbereich nach kurzfristigem Ausfall und weist fremde Einheit als nicht bewertbar ab", () => {
    const m = mittelPflegebetrieb();
    expect(modulAktiv(m, "bereichsplan")).toBe(true);
    // Kurzfristiger Ausfall: in wb-1 stehen statt 3 nur noch 2 Personen im Frühdienst am Schalttag 2028-02-29
    const imDienst = [m.personen[2], m.personen[3], m.personen[14]]; // pf-1, pf-2 (wb-1), pf-13 (wb-2)
    const lage = bereichsLage(m, "e-rose", "2028-02-29", "F", imDienst);
    expect(lage.bereiche.find((b) => b.bereich === "wb-1").fehlt).toBe(1);

    const befunde = bereichsplanBefunde(m, m.dienstarten[0], "2028-02-29", m.personen[2], imDienst, {
      auswerten, einheitAm: (p) => p.bereich,
    });
    expect(befunde).toHaveLength(1);
    expect(befunde[0].regelId).toBe("BEREICH-BESETZUNG-01");
    expect(befunde[0].stufe).toBe("hinweis");

    // Fremde Einheit: Person aus e-lilie auf wb-1 -> „nicht bewertbar“
    const fremd = bereichsplanBefunde(m, m.dienstarten[0], "2028-02-29", m.personen[2], imDienst, {
      auswerten, einheitAm: () => "e-lilie",
    });
    expect(fremd[0].offen).toBe(true);
    expect(fremd[0].text).toContain("nicht bewertbar");
  });

  it("Schichtverantwortung darf nur eigene Bereiche/Personen ändern; Entfernen mit Zuordnungen wird geblockt; Rettungsdienst-Funktionen werden maximal gematcht", () => {
    const m = mittelPflegebetrieb();
    const svResult = bereichsPlanSchicht(m.bereichsPlan, { ...m.bereichsPlan, "pf-1|2028-02-29": "wb-3" }, {
      imBereich: (pid) => Number(pid.slice(3)) <= 24,
      eigeneBereiche: new Set(["wb-1", "wb-2"]),
    });
    expect(svResult.ok).toBe(false);

    const svOk = bereichsPlanSchicht(m.bereichsPlan, { ...m.bereichsPlan, "pf-1|2028-02-29": "wb-2" }, {
      imBereich: (pid) => Number(pid.slice(3)) <= 24,
      eigeneBereiche: new Set(["wb-1", "wb-2"]),
    });
    expect(svOk.ok).toBe(true);

    // Entfernen eines Bereichs mit bestehenden Zuordnungen ist blockiert
    const ohneWb1 = {
      ...m,
      einheiten: m.einheiten.map((e) => (e.id === "e-rose" ? { ...e, bereiche: e.bereiche.filter((b) => b.id !== "wb-1") } : e)),
    };
    expect(bereichsplanZusammen(ohneWb1, m).grund).toContain("Zuordnungen");

    // Bipartites Matching für Bereichsfunktionen (z. B. Rettungsmittel): Vielseitige blockiert nicht Spezialisten
    const bes = funktionsBesetzung(
      [{ id: "f1", name: "Notfallsanitäter", qualifikationen: ["q-nfs"] }, { id: "f2", name: "Fahrer", qualifikationen: ["q-c1", "q-nfs"] }],
      [{ id: "a", q: ["q-nfs", "q-c1"] }, { id: "b", q: ["q-c1"] }],
      (p, qid) => p.q.includes(qid),
    );
    expect(bes.every((x) => x.person !== null)).toBe(true);
  });
});

describe("M5 — Pflegequalifikationen & § 113c SGB XI PeBeM (§ 43b-Trennung, Versorgungstrennung, Großbetrieb)", () => {
  it("trennt § 43b-Betreuungskräfte strikt im Schreibweg, in pflegeVerteilung und in pflegequalBefunde", () => {
    const quals = [
      { id: "q-pfk", name: "Pflegefachkraft", fachkraft: true },
      { id: "q-pa", name: "Pflegeassistenz", fachkraft: false },
      { id: "q-bk", name: "Betreuungskraft § 43b SGB XI", fachkraft: false, grundlage: "§ 43b SGB XI" },
    ];
    // Versuch, § 43b in Assistenz zu speichern -> abgewiesen
    expect(pruefePflegeNiveaus([
      { id: "n-ass", name: "Assistenz", gruppe: "assistenz", versorgung: "vollstationaer", qualifikationen: ["q-pa", "q-bk"] },
    ], quals)).toContain("Betreuungsqualifikation");

    // Versuch, § 43b-Qualifikation durch Umbenennen still zur Pflegekraft zu machen -> abgewiesen
    const altM = {
      qualifikationen: quals,
      pflegeNiveaus: [{ id: "n-ass", name: "Assistenz", gruppe: "assistenz", qualifikationen: ["q-bk"] }],
    };
    const neuM = {
      ...altM,
      qualifikationen: [quals[0], quals[1], { id: "q-bk", name: "Hilfskraft", fachkraft: false, grundlage: "Betrieb" }],
    };
    expect(pflegeQualAenderung(neuM, altM).grund).toContain("still als Pflegekraft");

    // Im Dienst mit 1 PFK + 1 PA + 2 BK -> pflegekraefte = 2 (nicht 4!), betreuung = 2; mindestPflegekraefte=3 erzeugt Hinweis!
    const m = {
      id: "m-pq",
      pakete: ["pflege"],
      qualifikationen: quals,
      pflegeNiveaus: [
        { id: "n1", name: "Fachkräfte", gruppe: "fachkraft", versorgung: "vollstationaer", qualifikationen: ["q-pfk"] },
        { id: "n2", name: "Assistenz", gruppe: "assistenz", versorgung: "vollstationaer", qualifikationen: ["q-pa"] },
        { id: "n3", name: "Betreuung", gruppe: "betreuung", versorgung: "vollstationaer", qualifikationen: ["q-bk"] },
      ],
      einstellungen: { branchenmodule: { pflegequal: { an: true, parameter: { mindestFachkraefte: 1, mindestPflegekraefte: 3 } } } },
    };
    const schicht = [
      personBasis("p1", "e1", { qualifikationen: ["q-pfk"] }),
      personBasis("p2", "e1", { qualifikationen: ["q-pa"] }),
      personBasis("p3", "e1", { qualifikationen: ["q-bk"] }),
      personBasis("p4", "e1", { qualifikationen: ["q-bk"] }),
    ];
    const vert = pflegeVerteilung(m, schicht, { qualGueltig, heute: HEUTE });
    expect(vert.fachkraefte).toBe(1);
    expect(vert.pflegekraefte).toBe(2);
    expect(vert.betreuung).toBe(2);
    expect(istBetreuungsQualifikation(quals[2])).toBe(true);

    const idx = pflegequalIndex(m);
    const bef = pflegequalBefunde(m, { id: "F", name: "Früh" }, HEUTE, schicht[0], schicht, { auswerten, qualGueltig, heute: HEUTE, index: idx });
    expect(bef).toHaveLength(1);
    expect(bef[0].regelId).toBe("PFLEGEQUAL-BESETZUNG-01");
    expect(bef[0].text).toContain("2 von 3 Pflegekräften");
  });

  it("§ 113c SGB XI PeBeM: Grundgerüst bleibt vorläufig ohne erfundene Werte, sperrt ambulant/gemischt als nicht_anwendbar und blockiert § 43b-Einrechnung", () => {
    const std = PEBEM_STANDARD_VERSIONEN[0];
    expect(std.anhaltswerte).toBeNull();
    expect(std.fachkraftAnteilZiel).toBeNull();
    expect(pruefePebemFassung(std, { heute: HEUTE }).pruefstatus).toBe("vorlaeufig");

    // Ambulant & gemischt -> nicht_anwendbar (FN-12)
    for (const form of ["ambulant", "gemischt", "beides"]) {
      const r = bewertePebemEinheit({ versorgungsform: form, fachkraefte: 4, pflegekraefte: 8 }, { heute: HEUTE });
      expect(r.zustand).toBe("nicht_anwendbar");
      expect(r.sperrt).toBe(false);
    }

    // Vollstationär mit § 43b-Qualifikation in qualifikationenInZaehlung -> abgelehnt (ungueltig, sperrt: false)
    const quals = [{ id: "q-bk", name: "Betreuungskraft § 43b SGB XI", grundlage: "§ 43b SGB XI" }];
    const vermischt = bewertePebemEinheit({
      versorgungsform: "vollstationaer",
      fachkraefte: 2,
      pflegekraefte: 5,
      bewohnerNachPflegegrad: { pg1: 2, pg2: 5, pg3: 6, pg4: 4, pg5: 3 },
      qualifikationenInZaehlung: ["q-bk"],
    }, { qualifikationen: quals, heute: HEUTE });
    expect(vermischt.ok).toBe(false);
    expect(vermischt.sperrt).toBe(false);

    // Sauber vollstationär -> vorlaeufig, sperrt: false
    const sauber = bewertePebemEinheit({
      versorgungsform: "vollstationaer",
      fachkraefte: 3,
      assistenten: 4,
      pflegekraefte: 7,
      betreuung: 2,
      bewohnerNachPflegegrad: { pg1: 2, pg2: 5, pg3: 6, pg4: 4, pg5: 3 },
    }, { heute: HEUTE });
    expect(sauber.ok).toBe(true);
    expect(sauber.zustand).toBe("vorlaeufig");
    expect(sauber.sperrt).toBe(false);
    expect(sauber.kennzahlen.bewohnerGesamt).toBe(20);
  });
});

describe("M6 — Bereitschaftsdienst & Rufbereitschaft (Klinik-Großbetrieb, DST, Schaltjahr 2028, M-BD2, E-3, R2/R4)", () => {
  const grossKlinikBetrieb = () => {
    const personen = [];
    for (let i = 1; i <= 240; i++) {
      personen.push(personBasis(`doc-${i}`, i <= 120 ? "e-chir" : "e-inn", {
        rolle: i === 1 ? "leitung" : "mitarbeiter",
      }));
    }
    const bereitschaft = {};
    for (let i = 1; i <= 120; i++) {
      bereitschaft[`doc-${i}|2027-03-27`] = { stufe: "st-bd1", beginn: "22:00", ende: "06:00", inanspruchnahmen: [] };
    }
    bereitschaft["doc-1|2027-10-30"] = {
      stufe: "st-ruf", beginn: "22:00", ende: "06:00",
      inanspruchnahmen: [{ von: "00:30", bis: "02:30" }, { von: "01:30", bis: "03:30" }], // Überlappung über DST-Nacht auf 2027-10-31!
    };
    bereitschaft["doc-2|2028-02-28"] = { stufe: "st-bd1", beginn: "20:00", ende: "08:00", inanspruchnahmen: [] };
    bereitschaft["doc-2|2028-02-29"] = { stufe: "st-bd1", beginn: "20:00", ende: "08:00", inanspruchnahmen: [] };
    bereitschaft["doc-3|2026-12-31"] = { stufe: "st-bd-offen", beginn: "22:00", ende: "06:00", inanspruchnahmen: [] };
    return {
      id: "m-klinik-gross",
      name: "Klinikum Groß (synthetisch)",
      branche: "klinik",
      pakete: ["klinik"], // enthält Pflege ohne Doppelberechnung!
      einheiten: [
        { id: "e-chir", name: "Chirurgie" },
        { id: "e-inn", name: "Innere" },
      ],
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
      bereitschaftStufen: [
        { id: "st-bd1", name: "BD Stufe I", art: "bereitschaft", faktor: 0.75, quelle: "Haustarif (synthetisch)" },
        { id: "st-ruf", name: "Rufbereitschaft", art: "rufbereitschaft", faktor: 0.25, quelle: "Haustarif (synthetisch)" },
        { id: "st-bd-offen", name: "BD ungeklärt", art: "bereitschaft", faktor: null, quelle: null },
      ],
      bereitschaft,
      monatsabschluss: { "2026-12": { abgeschlossen: true, am: "2027-01-05T10:00:00Z" } },
      einstellungen: {
        ruhezeit: 11,
        branchenmodule: {
          bereitschaftsdienst: {
            an: true,
            parameter: {
              hoechstArbeitszeitStunden: 48,
              ausgleichsKalendermonate: 1,
              kontoModus: "faktor",
              ruhezeitNachEinsatzStunden: 11,
            },
            grundlagen: {
              hoechstArbeitszeitStunden: {
                art: "tarifvertrag", bezeichnung: "TV-Klinik", fundstelle: "§ 7 Abs. 8 ArbZG",
                gueltigVon: "2026-01-01", gueltigBis: "2028-12-31",
              },
              ausgleichsKalendermonate: {
                art: "tarifvertrag", bezeichnung: "TV-Klinik", fundstelle: "§ 7 Abs. 8 ArbZG",
                gueltigVon: "2026-01-01", gueltigBis: "2028-12-31", rechtsgrundlage: "abs8",
              },
              kontoModus: {
                art: "betriebsvereinbarung", bezeichnung: "BV Bereitschaftskonto", fundstelle: "BV § 4",
                gueltigVon: "2026-01-01", gueltigBis: "2028-12-31",
              },
            },
          },
          bereichsplan: { an: true },
          pflegequal: { an: true },
        },
      },
      personen,
    };
  };

  it("Klinik enthält Pflegemodule ohne Doppelbuchung; Großbetrieb-Index bleibt schnell; R2/R4 trennen Arbeitszeit vs. Vergütungsfaktor", () => {
    const m = grossKlinikBetrieb();
    expect(modulAktiv(m, "bereitschaftsdienst")).toBe(true);
    expect(modulAktiv(m, "bereichsplan")).toBe(true);
    expect(modulAktiv(m, "pflegequal")).toBe(true);
    expect(modulParameter(m, "bereitschaftsdienst").kontoModus).toBe("faktor");

    // Stufenfaktor null bleibt „ungeklaert“, Arbeitszeit bleibt dennoch voll!
    const anrOffen = bereitschaftAnrechnung(m.bereitschaft["doc-3|2026-12-31"], m.bereitschaftStufen[2]);
    expect(anrOffen).toEqual({ dauerMinuten: 480, arbeitszeitMinuten: 480, verguetungsMinuten: null, status: "ungeklaert" });

    // Überlappende Inanspruchnahmen in Rufbereitschaft: Vereinigung (nicht doppelte Summe!)
    const anrRuf = bereitschaftAnrechnung(m.bereitschaft["doc-1|2027-10-30"], m.bereitschaftStufen[1]);
    expect(anrRuf.arbeitszeitMinuten).toBe(180); // 00:30..03:30 ohne DST-Korrektur (ohne Tagbezug)
    expect(anrRuf.verguetungsMinuten).toBe(120); // 480 * 0.25

    // DST Frühjahr Nacht 2027-03-27 -> 2027-03-28 (22:00-06:00 = 420 real min): Großbetriebs-Index über 120 Ärzte
    const idx = bereitschaftIndex(m);
    const monMar = bereitschaftMonatsMinuten(m, "doc-10", "2027-03", { index: idx });
    expect(monMar.minuten).toBe(420); // 2027-03-27 22:00..24:00 (120) + 2027-03-28 00:00..06:00 mit -60 DST (300) = 420 min

    // DST Herbst Nacht 2027-10-30 -> 2027-10-31 Rufbereitschaft Inanspruchnahme 00:30..03:30 (+60 min = 240 min real!)
    const tagesHerbst = bereitschaftTagesMinuten("2027-10-30", m.bereitschaft["doc-1|2027-10-30"], m.bereitschaftStufen[1], "arbeitszeit");
    expect(tagesHerbst.get("2027-10-31")).toBe(240);

    // Ruhezeit nach nächtlicher Inanspruchnahme vor Frühdienst 06:00 am 2027-10-31: 03:30->06:00 = 2.5 h < 11 h -> BEREITSCHAFT-RUHE-01
    const ruhe = bereitschaftRuheBefunde(m, {
      personId: "doc-1", von: "2027-10-31", bis: "2027-10-31", dienstStart: () => "06:00", index: idx,
    });
    expect(ruhe).toHaveLength(1);
    expect(ruhe[0].text).toContain("2.5 Stunden");

    // Jahreswechsel 2026-12-31 -> 2027-01-01 teilt 22:00-06:00 exakt in 120 min (2026-12) und 360 min (2027-01)
    expect(bereitschaftMonatsMinuten(m, "doc-3", "2026-12", { index: idx }).minuten).toBe(120);
    expect(bereitschaftMonatsMinuten(m, "doc-3", "2027-01", { index: idx }).minuten).toBe(360);

    // Schaltjahr 2028-02 (29 Tage): am 2028-02-29 fallen 00:00..08:00 aus 28.02. (480*0.75=360) + 20:00..24:00 (240*0.75=180) = 540 min an!
    const kontoFeb28 = bereitschaftKontoTage(m, "doc-2", "2028-02-01", "2028-02-29", { index: idx });
    expect(kontoFeb28.tage["2028-02-29"]).toBe(540);
  });

  it("Schutzmechanismen: M-BD2 Monatsabschluss-Sperre, gebundene Stufen, Höchstarbeitszeit E-3 und branchenBefunde-Integration", () => {
    const m = grossKlinikBetrieb();
    const idx = bereitschaftIndex(m);
    const feb = bereitschaftTagesMinuten("2028-02-28", m.bereitschaft["doc-2|2028-02-28"], m.bereitschaftStufen[0], "faktor");
    expect(feb.get("2028-02-28")).toBe(180); // 4h * 0.75 = 180 min
    expect(feb.get("2028-02-29")).toBe(360); // 8h * 0.75 = 360 min

    // M-BD2: Abgeschlossener Monat 2026-12 ist unveränderlich
    const aendAbg = bereitschaftZusammen(m, {
      ...m,
      bereitschaft: { ...m.bereitschaft, "doc-3|2026-12-31": { stufe: "st-bd1", beginn: "22:00", ende: "06:00" } },
    }, { heute: "2027-01-10" });
    expect(aendAbg.grund).toContain("abgeschlossen");

    // Gebundene Stufe st-bd-offen darf nachträglich nicht still auf faktor: 0.6 gesetzt werden
    expect(gebundeneStufen(m, "2027-01-10").has("st-bd-offen")).toBe(true);
    const stufenAend = bereitschaftZusammen(m, {
      ...m,
      bereitschaftStufen: m.bereitschaftStufen.map((s) => (s.id === "st-bd-offen" ? { ...s, faktor: 0.6 } : s)),
    }, { heute: "2027-01-10" });
    expect(stufenAend.grund).toContain("nicht mehr änderbar");

    // E-3 Höchstarbeitszeit über 48h/Woche im 1-Kalendermonat-Ausgleich (mit regulären Diensten)
    const verletzt = bereitschaftWochenBefunde(m, {
      personId: "doc-2",
      von: "2028-02-01",
      bis: "2028-02-29",
      regulaerTagMinuten: () => 500, // 29 * 500 = 14.500 min > 48h/Woche!
      index: idx,
    });
    expect(verletzt.some((v) => v.zustand === "verletzt" && v.tage === 29)).toBe(true);

    // branchenBefunde-Integration + Einteilungsbefund bleiben höchstens hinweis (sperren nie!)
    const bf = branchenBefunde(m, m.dienstarten[0], "2027-10-31", {
      personenImDienst: () => [m.personen[0]],
      person: m.personen[0],
      dienstAm: () => "F",
    });
    expect(bf.some((b) => b.regelId === "BEREITSCHAFT-RUHE-01" && b.stufe === "hinweis")).toBe(true);
    const eb = einteilungsBefunde(m, m.personen[0], m.dienstarten[0], "2027-10-31", {
      dienstAm: () => "F",
      alleinOhnePartner: () => false,
      heute: "2027-10-31",
      branchen: { personenImDienst: () => [m.personen[0]] },
    });
    expect(eb.find((b) => b.regelId === "BEREITSCHAFT-RUHE-01").stufe).toBe("hinweis");
    expect(regelVon("BEREITSCHAFT-RUHE-01").hoechsteStufe).toBe("hinweis");
  });
});

describe("Querschnitt M1–M6 — Echte Handler-Probe, Mitbestimmungs-Workflow & Tarif-Grundgerüste", () => {
  let wurzel;
  afterEach(async () => {
    if (wurzel) {
      await rm(wurzel, { recursive: true, force: true });
      wurzel = null;
    }
  });

  it("Mitbestimmungs-Workflow (BR/MAV) trennt Rollen strikt, erzwingt Auflagenerfüllung und verhindert Frist-Fiktion", () => {
    const snap = { modul: "wachbuch", kontrollIntervallMinuten: 120 };
    const snapHash = gegenstandSnapshotHash(snap);
    const ltAkteur = { rolle: "leitung", person: "l1", rechte: ["org.edit"], einheit: "e-nord" };
    const brAkteur = { rolle: "betriebsrat", person: "b1", einheit: "e-nord" };

    const antrag = vorgangErstellen({
      id: "mb-wb-1",
      gegenstand: "branchenmodul",
      titel: "Einführung Wachbuch + Objektbericht",
      geltungsbereich: "einheit:e-nord",
      snapshot: snap,
      akteur: ltAkteur,
      am: "2026-12-23T10:00:00Z",
    }, { aktiviert: true });
    expect(antrag.ok, antrag.grund).toBe(true);
    const vorgelegt = workflowUebergang(antrag.vorgang, {
      zielStatus: "vorgelegt",
      akteur: ltAkteur,
      am: "2026-12-23T10:05:00Z",
      aktuellerSnapshotHash: snapHash,
    }, { aktiviert: true });
    expect(vorgelegt.ok, vorgelegt.grund).toBe(true);

    // Leitung darf keine BR-Stellungnahme abgeben (Rollentrennung)
    const ltAlsBr = workflowUebergang(vorgelegt.vorgang, {
      zielStatus: "stellungnahme",
      akteur: ltAkteur,
      am: "2026-12-23T10:10:00Z",
      begruendung: "Unzulässiger Selbstbeschluss",
      aktuellerSnapshotHash: snapHash,
    }, { aktiviert: true });
    expect(ltAlsBr.ok).toBe(false);

    // BR gibt Stellungnahme -> mit_auflagen -> Auflage erfüllen -> wirksam
    const stellung = workflowUebergang(vorgelegt.vorgang, {
      zielStatus: "stellungnahme",
      akteur: brAkteur,
      am: "2026-12-23T10:15:00Z",
      begruendung: "Prüfung durch Betriebsrat erfolgt",
      aktuellerSnapshotHash: snapHash,
    }, { aktiviert: true });
    expect(stellung.ok, stellung.grund).toBe(true);
    const mitAufl = workflowUebergang(stellung.vorgang, {
      zielStatus: "mit_auflagen",
      akteur: brAkteur,
      am: "2026-12-23T10:20:00Z",
      auflagen: [{ id: "aufl-1", text: "Kein automatischer Kontrollgang-Alarm" }],
      aktuellerSnapshotHash: snapHash,
    }, { aktiviert: true });
    expect(mitAufl.ok, mitAufl.grund).toBe(true);

    const zuFrueh = workflowUebergang(mitAufl.vorgang, {
      zielStatus: "wirksam",
      akteur: brAkteur,
      am: "2026-12-23T10:25:00Z",
      aktuellerSnapshotHash: snapHash,
    }, { aktiviert: true });
    expect(zuFrueh.ok).toBe(false);

    const erfuellt = auflageErfuellen(mitAufl.vorgang, {
      auflageId: "aufl-1",
      nachweis: "kontrollIntervallMinuten = 0 gesetzt",
      akteur: ltAkteur,
      am: "2026-12-23T10:30:00Z",
      aktuellerSnapshotHash: snapHash,
    }, { aktiviert: true });
    expect(erfuellt.ok, erfuellt.grund).toBe(true);
    const wirksam = workflowUebergang(erfuellt.vorgang, {
      zielStatus: "wirksam",
      akteur: brAkteur,
      am: "2026-12-23T10:35:00Z",
      aktuellerSnapshotHash: snapHash,
    }, { aktiviert: true });
    expect(wirksam.ok, wirksam.grund).toBe(true);
  });

  it("BDSW- und AVR-Diakonie-Vorlagen bleiben ausdrücklich Grundgerüst mit wert: null", () => {
    for (const id of ["bdsw-sicherheit-geruest", "avr-diakonie-geruest"]) {
      const v = TARIFVORLAGEN_GERUESTE.find((x) => x.id === id);
      expect(v, id).toBeTruthy();
      expect(v.grundgeruest).toBe(true);
      expect(istGrundgeruest(v, { heute: HEUTE })).toBe(true);
      expect(v.zuschlagssaetze.every((z) => z.wert === null)).toBe(true);
    }
  });

  it("Echter Handler-Lauf (POST /api/wachbuch + GET /api/objektbericht) verifiziert M1–M3 End-to-End im isolierten Testraum", async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-fa16-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-fachabnahme-1-6-synthetik-0123456789";

    const { getStore } = await import("../server/lib/ablage.mjs");
    const laden = () => getStore({ name: "centric", consistency: "strong" });
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    const daten = (await import("../server/funktionen/daten.mjs")).default;
    const B = await import("../server/lib/bestand.mjs");
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");

    const raum = "fa16sich01";
    const m = {
      id: "m-http",
      name: "Sicherheitsverbund HTTP (synthetisch)",
      status: "aktiv",
      pakete: ["sicherheit"],
      einheiten: [{ id: "e1", name: "Einheit Nord" }],
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
      zyklus: { tage: ["F", "F", "F", "F", "F", "-", "-"] },
      anker: "2026-12-21",
      objekte: [{ id: "obj-h", name: "Werk HTTP", einheitId: "e1", posten: [{ id: "po-h", name: "Tor HTTP", soll: { F: 1 } }] }],
      postenPlan: { [`a1|${HEUTE}`]: "po-h" },
      erfassung: { [`a1|${HEUTE}`]: { start: "06:00", ende: "14:00", bestaetigt: true } },
      einstellungen: {
        ruhezeit: 11,
        branchenmodule: {
          posten: { an: true },
          wachbuch: { an: true, mitbestimmung: { bestaetigt: true, grundlage: "BV HTTP", bestaetigtAm: "2026-12-20T08:00:00Z", bestaetigtVon: "l1" } },
          objektbericht: { an: true, mitbestimmung: { bestaetigt: true, grundlage: "BV HTTP", bestaetigtAm: "2026-12-20T08:00:00Z", bestaetigtVon: "l1" } },
        },
      },
      personen: [
        personBasis("l1", "e1", { rolle: "leitung" }),
        personBasis("a1", "e1", { rolle: "mitarbeiter" }),
      ],
      abweichungen: {},
      einstempeln: {},
      anfragen: [],
      nachrichten: [],
      abwesenheiten: [],
    };
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [m] }, { durch: "Test" });

    const req = async (pfad, { methode = "POST", rumpf, token } = {}) => {
      const kopf = { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "x-forwarded-for": "10.62.1.1" };
      if (methode !== "GET") kopf["content-type"] = "application/json";
      if (token) kopf.authorization = `Bearer ${token}`;
      const r = await daten(new Request(`http://127.0.0.1:3000${pfad}`, {
        method: methode,
        headers: kopf,
        ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
      }), {});
      return { status: r.status, text: await r.text() };
    };

    const tokenFuer = async (code, rolle, pid) => {
      await kontoSchreiben(laden(), ablageSchluessel(code), {
        name: pid, bestand: raum, rolle, person: pid, betrieb: 0, mandantId: "m-http", angelegt: "2026-01-01T00:00:00.000Z",
      });
      const res = await req("/api/anmelden", { rumpf: { zugangscode: code } });
      return JSON.parse(res.text).token;
    };
    const tokMa = await tokenFuer("FA16-0001-0001", "mitarbeiter", "a1");
    const tokLt = await tokenFuer("FA16-0002-0001", "leitung", "l1");

    const wbRes = await req("/api/wachbuch", {
      token: tokMa,
      rumpf: { datum: HEUTE, uhrzeit: "08:15", objektId: "obj-h", art: "kontrollgang", text: "Geheimer Text im Wachbuch" },
    });
    expect(wbRes.status, wbRes.text).toBe(200);

    const obMa = await req(`/api/objektbericht?objekt=obj-h&von=${HEUTE}&bis=${HEUTE}`, { methode: "GET", token: tokMa });
    expect(obMa.status).toBe(403);

    const obLt = await req(`/api/objektbericht?objekt=obj-h&von=${HEUTE}&bis=${HEUTE}`, { methode: "GET", token: tokLt });
    expect(obLt.status, obLt.text).toBe(200);
    const body = JSON.parse(obLt.text);
    expect(body.bericht.ereignisse).toEqual([{ datum: HEUTE, uhrzeit: "08:15", art: "kontrollgang" }]);
    expect(obLt.text).not.toContain("Geheimer Text");
    expect(body.bericht.tage[0].zeilen[0].ist).toBe(1);
  });

  it("BRANCHENMODULE enthält exakt die 6 geprüften Module M1–M6 im Status vorlaeufig", () => {
    expect(BRANCHENMODULE.slice(0, 6).map((x) => x.id)).toEqual([
      "posten",
      "wachbuch",
      "objektbericht",
      "bereichsplan",
      "pflegequal",
      "bereitschaftsdienst",
    ]);
    for (const m of BRANCHENMODULE.slice(0, 6)) expect(m.status).toBe("vorlaeufig");
  });
});
