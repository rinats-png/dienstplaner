/* ==========================================================================
   QA-ABNAHME-LÜCKEN-MATRIX (Abschnitt 10 — Interne Abnahme)
   Synthetische Regressionstests für identifizierte Risikolücken auf c826ae54e:
     1. Standortverwaltung (Mehrstandort-Feiertage, Einheitenwechsel, jeStandort/standortAm)
     2. Qualifikationen (qualMatrix, nachweisLage, nachweisVerlauf, Pool-Einheiten, UI-SSR)
     3. Schichttausch (Qualifikations-/Schutzsperre, beidseitige Konflikte, Mitteilungen)
     4. Änderungsverfolgung & Jahreswechsel (aenderungsstand, plan-nachtrag, Urlaub/Stundenkonto)
     5. Offline-Verhalten & Fehler-/Ausnahmebehandlung (offlineCacheLeeren, stempelpuffer, fehlertext)
   Nur synthetische Daten, feste Zeitpunkte (`vi.setSystemTime`), kein Netz.
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { standortAm, jeStandort, standortzuschlaege } from "../src/standorte.js";
import { feiertagFuer, istEinfrieren } from "../server/lib/isteinfrieren.mjs";
import { sollMonat, vertragsstundenMonat } from "../server/lib/monatssoll.mjs";
import {
  qualMatrix,
  nachweisLage,
  nachweisVerlauf,
  qualGueltig,
  nachweisStand,
  sollStunden,
  zuschlagStunden,
  stundenkonto,
} from "../src/lib/fachlogik.js";
import { Qualifikationsmatrix } from "../src/ansichten/qualifikationsmatrix.jsx";
import { tauschKonflikte, tauschVorwarnung } from "../src/lib/tausch-konflikte.js";
import { tauschEntscheidungMitteilungen } from "../src/lib/tauschgesuche.js";
import { aktionenPlan } from "../src/app/aktionen/plan.js";
import {
  standLesen,
  standSchreiben,
  standBereinigen,
  standEntfernen,
  standSchluessel,
  STAND_FRIST_TAGE,
} from "../server/lib/aenderungsstand.mjs";
import { AENDERUNGEN_VERSION } from "../server/lib/engine/aenderungen.mjs";
import { nachtragLage, nachtragGruende, NACHTRAG_ZELLEN_MAX } from "../src/lib/plan-nachtrag.js";
import { urlaubsBerechnung } from "../server/lib/urlaubsanspruch.mjs";
import { einstellungVon, urlaubsfristenRechnen, verfallPruefen } from "../server/lib/urlaubsfristen.mjs";
import * as PUF from "../src/stempelpuffer.js";
import { offlineCacheLeeren } from "../src/speicher.js";
import { kuerze, grundUndHinweis, satzBei503, satzDerZugangsabsage } from "../src/lib/fehlertext.js";
import { fehlerBereinigen, vermerkBereinigen } from "../server/lib/fehlertext.mjs";

const HEUTE = "2026-12-18";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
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
  wochenstunden: 40,
  imSchichtdienst: true,
  qualifikationen: [],
  qualNachweise: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId }],
  ...mehr,
});

const mehrstandortBetrieb = () => ({
  id: "m-standorte",
  name: "Verbund Test",
  bundesland: "HE",
  standorte: [
    { id: "st-he", name: "Frankfurt", bundesland: "HE" },
    { id: "st-by", name: "München", bundesland: "BY" },
    { id: "st-sn", name: "Dresden", bundesland: "SN" },
  ],
  einheiten: [
    { id: "e-he", name: "Team HE", standortId: "st-he" },
    { id: "e-by", name: "Team BY", standortId: "st-by" },
    { id: "e-sn", name: "Team SN", standortId: "st-sn" },
    { id: "e-ohne", name: "Team Ohne" },
  ],
  dienstarten: [
    { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 0, form: "regel", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
  ],
  zyklus: { tage: ["-"] },
  anker: "2026-01-01",
  qualifikationen: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 },
  personen: [
    personBasis("pHE", "e-he"),
    personBasis("pBY", "e-by"),
    personBasis("pSN", "e-sn"),
    personBasis("pWechsel", "e-he", {
      zugehoerigkeit: [
        { ab: "2026-01-01", einheitId: "e-he" },
        { ab: "2026-01-05", einheitId: "e-by" },
      ],
    }),
  ],
  abweichungen: {
    "pHE|2026-01-06": "F",
    "pBY|2026-01-06": "F",
  },
  erfassung: {
    "pHE|2026-01-06": { start: "06:00", ende: "14:00", pause: 0, bestaetigt: true },
    "pBY|2026-01-06": { start: "06:00", ende: "14:00", pause: 0, bestaetigt: true },
  },
  einstempeln: {},
  abwesenheiten: [],
  nachrichten: [],
  anfragen: [],
  aenderungen: [],
  monatsabschluss: {},
});

describe("Bereich 5 — Standortverwaltung: Mehrstandort-Feiertage, Einheitenwechsel & Zuordnung", () => {
  it("unterscheidet regionale Feiertage je Standort (HE vs. BY am 06.01.2026 und SN am 18.11.2026) in Soll und Zuschlägen", () => {
    const m = mehrstandortBetrieb();
    const pHE = m.personen.find((p) => p.id === "pHE");
    const pBY = m.personen.find((p) => p.id === "pBY");
    const pSN = m.personen.find((p) => p.id === "pSN");
    const pWechsel = m.personen.find((p) => p.id === "pWechsel");

    expect(feiertagFuer(m, "2026-01-06", pHE)).toBeNull();
    expect(feiertagFuer(m, "2026-01-06", pBY)).toBe("Heilige Drei Könige");
    expect(feiertagFuer(m, "2026-11-18", pHE)).toBeNull();
    expect(feiertagFuer(m, "2026-11-18", pSN)).toBe("Buß- und Bettag");

    /* Januar 2026: 22 Mo-Fr-Tage, 01.01. überall Feiertag -> HE 21 Werktage (168 h), BY 20 Werktage (160 h). */
    expect(sollMonat(m, pHE, "2026-01")).toBe(168);
    expect(sollMonat(m, pBY, "2026-01")).toBe(160);
    expect(sollStunden(m, pHE, "2026-01")).toBe(168);
    expect(sollStunden(m, pBY, "2026-01")).toBe(160);
    expect(vertragsstundenMonat(m, pHE, "2026-01")).toBe(168);
    expect(vertragsstundenMonat(m, pBY, "2026-01")).toBe(160);

    /* Unterjähriger Einheitenwechsel vor 2026-01-06 (ab 05.01. in BY) senkt das Monats-Soll auf 160 h. */
    expect(sollMonat(m, pWechsel, "2026-01")).toBe(160);
    expect(vertragsstundenMonat(m, pWechsel, "2026-01")).toBe(160);

    /* November 2026: Buß- und Bettag (Mi 18.11.) nur in Sachsen -> SN 160 h statt 168 h. */
    expect(sollMonat(m, pHE, "2026-11")).toBe(168);
    expect(sollMonat(m, pSN, "2026-11")).toBe(160);

    /* Arbeit am 06.01.2026 bringt Feiertagszuschlag nur am Standort BY, nicht in HE; Einfrieren konserviert exakt. */
    const zHE = zuschlagStunden(m, pHE, "2026-01");
    const zBY = zuschlagStunden(m, pBY, "2026-01");
    expect(zHE.feiertag).toBe(0);
    expect(zBY.feiertag).toBe(8);

    const freeze = istEinfrieren(m, "2026-01");
    expect(freeze["pHE|2026-01"].s).toBe(168);
    expect(freeze["pBY|2026-01"].s).toBe(160);
    expect(freeze["pHE|2026-01"].z[2]).toBe(0);
    expect(freeze["pBY|2026-01"].z[2]).toBe(8);
  });

  it("standortAm, jeStandort und standortzuschlaege behandeln Eintritts-/Austrittsgrenzen und fehlende standortId konsistent", () => {
    const m = mehrstandortBetrieb();
    m.personen = [
      personBasis("einHeute", "e-he", { eintritt: "2026-06-01" }),
      personBasis("ausHeute", "e-by", { austritt: "2026-06-01" }),
      personBasis("ohneSt", "e-ohne"),
      personBasis("unbekannteE", "e-gibts-nicht"),
    ];
    expect(standortAm(m, m.personen[2], "2026-06-01")).toBe("st-he");
    expect(standortAm(m, m.personen[3], "2026-06-01")).toBeNull();

    /* Am Eintrittstag selbst zählt die Person mit; am Austrittstag nicht mehr (austritt > datum). */
    const st = jeStandort(m, "2026-06-01");
    expect(st.find((x) => x.standort.id === "st-he").personen).toBe(2);
    expect(st.find((x) => x.standort.id === "st-by").personen).toBe(0);

    const amVortag = jeStandort(m, "2026-05-31");
    expect(amVortag.find((x) => x.standort.id === "st-he").personen).toBe(1);
    expect(amVortag.find((x) => x.standort.id === "st-by").personen).toBe(1);

    /* Kontingent >= Standortzahl => 0 Zuschlag; Kontingent 0 => jeder Standort zuschlagspflichtig. */
    expect(standortzuschlaege([20, 5], 5).summe).toBe(0);
    expect(standortzuschlaege([20, 5], 0).posten).toHaveLength(2);
  });
});

describe("Bereich 6 — Qualifikationen: qualMatrix, nachweisLage, nachweisVerlauf & UI", () => {
  const qualBetrieb = (extra = {}) => ({
    id: "m-qual",
    name: "Qual Haus",
    einheitLabel: "Wohnbereich",
    einheiten: [
      { id: "e1", name: "WB Nord", farbe: "#2563eb" },
      { id: "e2", name: "WB Süd", farbe: "#059669" },
      { id: "e-pool", name: "Springerpool", pool: true, farbe: "#6b7280" },
    ],
    dienstarten: [
      { id: "F", name: "Früh", kurz: "F", mindestQual: { q1: 1, q2: 1 }, archiviert: false },
    ],
    qualifikationen: [
      { id: "q1", name: "Erste Hilfe", farbe: "#ef4444", nachweisPflicht: true, gueltigMonate: 24 },
      { id: "q2", name: "Brandschutz", farbe: "#f59e0b", nachweisPflicht: false },
    ],
    personen: [
      /* e1: p1 gültig, p2 abgelaufen -> nur 1 gültig (Engpass genau == Bedarf 1) */
      personBasis("p1", "e1", {
        qualifikationen: ["q1", "q2"],
        qualNachweise: [{ qualId: "q1", ablauf: "2027-01-10" }],
      }),
      personBasis("p2", "e1", {
        qualifikationen: ["q1"],
        qualNachweise: [{ qualId: "q1", ablauf: "2026-12-01" }],
      }),
      /* e2: p3 ohne Pflichtnachweis -> q1 ungültig (0 < Bedarf 1 -> kritisch!), q2 ohne Pflicht gültig */
      personBasis("p3", "e2", {
        qualifikationen: ["q1", "q2"],
        qualNachweise: [],
      }),
      /* Nicht im Schichtdienst / Ausgetreten / Zukunft -> nicht in qualMatrix gezählt */
      personBasis("pNoShift", "e2", {
        imSchichtdienst: false,
        qualifikationen: ["q1"],
        qualNachweise: [{ qualId: "q1", ablauf: "2027-01-10" }],
      }),
      personBasis("pEx", "e2", {
        austritt: "2026-12-17",
        qualifikationen: ["q1"],
        qualNachweise: [{ qualId: "q1", ablauf: "2027-01-15" }],
      }),
      personBasis("pZuk", "e2", {
        eintritt: "2027-01-01",
        qualifikationen: ["q1"],
        qualNachweise: [{ qualId: "q1", ablauf: "2027-01-20" }],
      }),
    ],
    ...extra,
  });

  it("qualMatrix erkennt abgelaufene/fehlende Pflichtnachweise als kritisch, ignoriert Pool/Austritt/Nicht-Schichtdienst", () => {
    const m = qualBetrieb();
    const p2 = m.personen.find((p) => p.id === "p2");
    const p3 = m.personen.find((p) => p.id === "p3");

    expect(qualGueltig(m, p2, "q1")).toBe(false);
    expect(nachweisStand(m, p2, "q1").stand).toBe("abgelaufen");
    expect(qualGueltig(m, p3, "q1")).toBe(false);
    expect(nachweisStand(m, p3, "q1").stand).toBe("fehlt");
    expect(qualGueltig(m, p3, "q2")).toBe(true);

    const qm = qualMatrix(m);
    expect(qm.personen.map((p) => p.id)).toEqual(["p1", "p2", "p3"]);

    const sQ1 = qm.spalten.find((s) => s.qual.id === "q1");
    expect(sQ1.anzahl).toBe(1);
    expect(sQ1.jeEinheit).toEqual({ e1: 1, e2: 0 });
    expect(sQ1.schwaechsteEinheit.id).toBe("e2");
    expect(sQ1.schwaechsteAnzahl).toBe(0);
    expect(sQ1.kritisch).toBe(true);
    expect(sQ1.engpass).toBe(true);
    expect(sQ1.bedarfArt).toBe("betriebsweites_max");

    const sQ2 = qm.spalten.find((s) => s.qual.id === "q2");
    expect(sQ2.anzahl).toBe(2);
    expect(sQ2.jeEinheit).toEqual({ e1: 1, e2: 1 });
    expect(sQ2.kritisch).toBe(false);
    expect(sQ2.engpass).toBe(true);
    expect(qm.kritische).toBe(1);
    expect(qm.engpaesse).toBe(2);

    /* Nur Pool-Einheiten -> kein Absturz bei leerem jeEinheit. */
    const nurPool = qualBetrieb({ einheiten: [{ id: "e-pool", name: "Pool", pool: true }] });
    const qmPool = qualMatrix(nurPool);
    expect(qmPool.engpaesse).toBe(0);
    expect(qmPool.kritische).toBe(0);
  });

  it("nachweisLage sortiert abgelaufene/baldige Nachweise aufsteigend nach Tagen; nachweisVerlauf zählt über Jahreswechsel", () => {
    const m = qualBetrieb();
    m.personen.push(
      personBasis("pBald", "e2", {
        qualifikationen: ["q1"],
        qualNachweise: [{ qualId: "q1", ablauf: "2026-12-28" }],
      }),
    );

    const nl = nachweisLage(m);
    expect(nl.abgelaufen.map((x) => x.person.id)).toEqual(["p2"]);
    expect(nl.bald.map((x) => x.person.id)).toEqual(["pBald", "p1", "pNoShift"]);
    expect(nl.bald[0].tage).toBeLessThan(nl.bald[1].tage);
    expect(nl.fehlt.map((x) => x.person.id)).toEqual(["p3"]);
    expect(nl.gesamt).toBe(nl.abgelaufen.length + nl.bald.length + nl.fehlt.length);

    /* 12 Monate ab 2026-12 -> reicht über Jahreswechsel 2026-12 .. 2027-11; pEx/pZuk zählen nicht mit. */
    const verlauf = nachweisVerlauf(m, 12);
    expect(verlauf).toHaveLength(12);
    expect(verlauf[0].ym).toBe("2026-12");
    expect(verlauf[1].ym).toBe("2027-01");
    expect(verlauf[11].ym).toBe("2027-11");
    expect(verlauf[0].anzahl).toBe(2); // p2 (2026-12-01) + pBald (2026-12-28)
    expect(verlauf[1].anzahl).toBe(2); // p1 (2027-01-10) + pNoShift (2027-01-10), nicht pEx/pZuk

    const html = renderToStaticMarkup(h(Qualifikationsmatrix, { sitz: { mandant: qualBetrieb() }, akt: {} }));
    expect(html).toContain("Erste Hilfe");
    expect(html).toContain("WB Süd hat nur 0");
    expect(html).toContain("Wann laufen Nachweise ab");
  });
});

describe("Bereich 10 — Schichttausch: Qualifikations-/Schutzsperren & beidseitige Konflikte", () => {
  const TAG = "2026-12-22";
  const VORTAG = "2026-12-21";

  const tauschBetrieb = (extra = {}) => ({
    id: "m-tausch",
    name: "Tausch Haus",
    bundesland: "HE",
    einheiten: [{ id: "e1", name: "Station 1" }],
    dienstarten: [
      { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindestQual: { qFach: 1 } },
      { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30, mindestQual: { qSpaet: 1 } },
    ],
    qualifikationen: [
      { id: "qFach", name: "Fachkraft", harteSperre: true, ebene: "bund", nachweisPflicht: true },
      { id: "qSpaet", name: "Spät-Qual", harteSperre: true, ebene: "betrieb", nachweisPflicht: true },
    ],
    zyklus: { tage: ["-"] },
    anker: "2026-12-01",
    personen: [
      personBasis("a", "e1", {
        qualifikationen: ["qFach"],
        qualNachweise: [{ qualId: "qFach", ablauf: "2027-06-01" }],
      }),
      personBasis("b", "e1", {
        qualifikationen: ["qSpaet"],
        qualNachweise: [],
      }),
      personBasis("l1", "e1", { rolle: "leitung", bereich: "ALLE" }),
    ],
    abweichungen: {
      [`a|${TAG}`]: "F",
      [`b|${TAG}`]: "S",
      [`b|${VORTAG}`]: "S",
    },
    abwesenheiten: [],
    erfassung: {},
    einstempeln: {},
    aenderungen: [],
    nachrichten: [],
    bestaetigungen: [],
    freigaben: {},
    einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 },
    anfragen: [
      {
        id: "t1",
        typ: "tausch",
        personId: "a",
        partnerId: "b",
        partnerAntwort: "zugestimmt",
        von: TAG,
        bis: TAG,
        status: "offen",
        dienstId: "F",
        interessenten: [],
        erstellt: "2026-12-18",
      },
    ],
    ...extra,
  });

  it("meldet beidseitige Konflikte, sperrt bei harter Schutzsperre (Ruhezeit/Qualifikation) und schützt Abwesenheitsgründe", () => {
    const m = tauschBetrieb();
    const k = tauschKonflikte(m, m.anfragen[0]);
    expect(k.hinweise).toHaveLength(2);
    expect(k.hinweise.map((x) => x.personId)).toEqual(["a", "b"]);
    expect(k.sperre).toMatch(/^Vor_b Nach_b: /);

    /* Vorwarnung anonymisiert Abwesenheit der Gegenseite; für a fehlt zusätzlich qSpaet -> auch dort Hinweis. */
    const mAbw = tauschBetrieb({
      abwesenheiten: [{ id: "abw1", personId: "a", art: "urlaub", von: TAG, bis: TAG }],
      abweichungen: { [`a|${TAG}`]: "F", [`b|${TAG}`]: "S" },
    });
    /* Wenn a am TAG abwesend ist, hat a laut personTag keinen Dienst -> testen mit Abwesenheit am gleichen Tag auf a bei Tausch zu b. */
    const vwB = tauschVorwarnung(mAbw, mAbw.anfragen[0], "b");
    const hinweisFuerA = vwB.hinweise.find((x) => x.wer === "Vor_a Nach_a");
    expect(hinweisFuerA.eigen).toBe(false);
    expect(hinweisFuerA.texte).toContain("an diesem Tag nicht verfügbar");
    expect(hinweisFuerA.texte.join(" ")).not.toContain("urlaub");

    /* Qualifikationssperre (ebene: "bund", harteSperre: true) blockiert entscheideAntrag auch ohne Ruhezeitkonflikt. */
    const mNurQual = tauschBetrieb({
      abwesenheiten: [],
      abweichungen: { [`a|${TAG}`]: "F", [`b|${TAG}`]: "S" },
    });
    const kQual = tauschKonflikte(mNurQual, mNurQual.anfragen[0]);
    expect(kQual.sperre).toMatch(/Fachkraft|gesetzlich verbindliche Qualifikation/);

    let stand = mNurQual;
    const meldungen = [];
    const ctx = {
      stand,
      melde: (t) => meldungen.push(t),
      wer: () => "Leitung",
      sitz: { mandant: mNurQual, person: mNurQual.personen[2], rolle: "leitung" },
      ref: { current: { mandanten: [mNurQual], session: { mandantId: "m-tausch" } } },
      mUpd: (fn) => { stand = fn(stand); },
      akt: {},
    };
    aktionenPlan(ctx).entscheideAntrag("t1", true, "");
    expect(stand).toBe(mNurQual);
    expect(meldungen[0]).toMatch(/^Nicht möglich: Vor_b Nach_b: /);
  });

  it("tauschEntscheidungMitteilungen verhindert doppelte Mitteilung bei identischer Person und nutzt Fallback bei unbekanntem Partner", () => {
    const m = tauschBetrieb();
    const baue = (_m, personId, art, titel, text, ziel, tag) => ({ personId, art, titel, text, ziel, tag });
    const kurz = (d) => `${d.slice(8, 10)}.${d.slice(5, 7)}.`;

    const selbst = tauschEntscheidungMitteilungen(
      m,
      { personId: "a", partnerId: "a", von: TAG },
      true,
      "",
      baue,
      kurz,
    );
    expect(selbst).toHaveLength(1);

    const unbekannt = tauschEntscheidungMitteilungen(
      m,
      { personId: "a", partnerId: "unbekannt", von: TAG },
      false,
      "Besetzung fehlt",
      baue,
      kurz,
    );
    expect(unbekannt).toHaveLength(2);
    expect(unbekannt[0].text).toContain("der anderen Person");
    expect(unbekannt[0].text).toContain("abgelehnt");
    expect(unbekannt[0].text).toContain("Besetzung fehlt");
    expect(unbekannt[1].text).not.toContain("Besetzung fehlt");
  });
});

describe("Bereiche 12 & 15 — Änderungsverfolgung & Jahreswechsel (Urlaub/Stundenkonto)", () => {
  it("aenderungsstand verwirft Zukunfts-Manipulation, bereinigt korrupte/abgelaufene Stände und isoliert Betriebe beim Löschen", async () => {
    const map = new Map();
    const store = {
      async get(k, o) {
        if (!map.has(k)) return null;
        const v = map.get(k);
        if (o?.type === "json" && typeof v === "string") return JSON.parse(v);
        return structuredClone(v);
      },
      async setJSON(k, v) { map.set(k, JSON.stringify(v)); },
      async delete(k) { map.delete(k); },
      async list({ prefix }) {
        return { blobs: [...map.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) };
      },
    };
    const zellen = {
      version: AENDERUNGEN_VERSION,
      von: "2026-12-01",
      bis: "2026-12-02",
      personen: ["p1"],
      zellen: { p1: ["F", "-"] },
      dienste: { F: { kurz: "F", beginn: "06:00", ende: "14:00" } },
    };
    const jetzt = Date.parse("2026-12-18T10:00:00Z");
    const kopf = { raum: "r1", person: "p1", betrieb: "m1", art: "eigen" };
    expect(await standSchreiben(store, kopf, zellen, jetzt)).toBe(true);

    /* Manipuliertes Zukunftsdatum > jetzt + 1 Tag wird beim Lesen abgewiesen. */
    const schluessel = standSchluessel("r1", "p1");
    const alt = JSON.parse(map.get(schluessel));
    map.set(schluessel, JSON.stringify({ ...alt, am: "2026-12-25T00:00:00.000Z" }));
    expect(await standLesen(store, kopf, jetzt)).toBeNull();

    /* Bereinigung löscht abgelaufene (> 60 Tage) & kaputte JSON-Einträge, lässt frischen Eintrag im selben Raum stehen. */
    map.set(schluessel, JSON.stringify({ ...alt, am: new Date(jetzt - (STAND_FRIST_TAGE + 1) * 86400_000).toISOString() }));
    await standSchreiben(store, { ...kopf, person: "p2" }, { ...zellen, personen: ["p2"], zellen: { p2: ["F", "-"] } }, jetzt);
    map.set(standSchluessel("r1", "kaputt"), "{nicht-json");
    const erg = await standBereinigen(store, "r1", jetzt + 1000);
    expect(erg).toEqual({ geprueft: 3, geloescht: 2, fehler: 0 });
    expect(map.has(standSchluessel("r1", "p2"))).toBe(true);

    /* standEntfernen für fremden Betrieb (m2) löscht den Stand von m1 mit gleicher personId nicht. */
    expect(await standEntfernen(store, "r1", "p2", "m2")).toBe(true);
    expect(map.has(standSchluessel("r1", "p2"))).toBe(true);
    expect(await standEntfernen(store, "r1", "p2", "m1")).toBe(true);
    expect(map.has(standSchluessel("r1", "p2"))).toBe(false);

    /* STAND_FRIST_TAGE-Grenze exakt geprüft. */
    await standSchreiben(store, kopf, zellen, jetzt);
    expect(await standLesen(store, kopf, jetzt + STAND_FRIST_TAGE * 86400_000)).not.toBeNull();
    expect(await standLesen(store, kopf, jetzt + STAND_FRIST_TAGE * 86400_000 + 1)).toBeNull();
  });

  it("plan-nachtrag hält Zellenlimit und Fallback-Texte bei Nachtragspflicht ein", () => {
    const viele = Array.from({ length: NACHTRAG_ZELLEN_MAX + 25 }, (_, i) => `p${i}|2026-12-01`);
    const lage = nachtragLage({
      code: "ABWEICHUNG_VERGANGEN",
      fehler: "Vergangener Plan",
      tag: "2026-12-01T00:00:00Z",
      zellen: viele,
    });
    expect(lage.zellen).toHaveLength(NACHTRAG_ZELLEN_MAX);
    expect(lage.tag).toBe("2026-12-01");
    expect(lage.text).toBe("Vergangener Plan");
    expect(nachtragGruende(["p1|2026-12-01"], { "p1|2026-12-01": "   " })).toBeNull();
  });

  it("Jahreswechsel Urlaub + Stundenkonto: Teilanspruch bei Eintritt, Resturlaubsfrist 31.03./01.04. und Dezember-Übertrag", () => {
    /* Eintritt 01.09.2026 -> 4 volle Monate -> 20 * 4/12 = 6,67 -> aufgerundet 7 Tage (§ 5 Abs. 2 BUrlG). */
    const a26 = urlaubsBerechnung({
      jahr: 2026,
      eintritt: "2026-09-01",
      arbeitstage: 5,
      referenz: 30,
    });
    expect(a26.mindest).toBe(7);

    /* Übertrag 2026 -> 2027 mit 3-Monats-Vertragsklausel: am 31.03. noch offen, ab 01.04. verfallReif. */
    const ein = einstellungVon({
      einstellungen: {
        urlaubsfristen: {
          ab: 2026,
          regeln: { vertrag: { verfallMonate: 3, mitwirkung: false, fundstelle: "AV § 8" } },
        },
      },
    });
    const basisFrist = {
      einstellung: ein,
      bisJahr: 2027,
      eintritt: "2024-01-01",
      ansprueche: { 2026: 30, 2027: 30 },
      verbrauch: [{ datum: "2026-07-01", tage: 20 }],
      ereignisse: [{ id: "e-auf-26", typ: "aufteilung", jahr: 2026, tage: { mindest: 20, vertrag: 10 }, am: "2026-01-02T00:00:00Z" }],
    };
    const amFristTag = urlaubsfristenRechnen({ ...basisFrist, stichtag: "2027-03-31" });
    const nachFrist = urlaubsfristenRechnen({ ...basisFrist, stichtag: "2027-04-01" });
    const p26Vor = amFristTag.posten.find((x) => x.jahr === 2026 && x.art === "vertrag");
    const p26Nach = nachFrist.posten.find((x) => x.jahr === 2026 && x.art === "vertrag");
    expect(p26Vor.verfallReif).toEqual([]);
    expect(p26Nach.verfallReif).toEqual([{ frist: "2027-03-31", tage: 10, regel: "regel" }]);
    expect(verfallPruefen(amFristTag, { jahr: 2026, art: "vertrag", fristEnde: "2027-03-31", tage: 10 }, "2027-03-31")).toMatch(/nicht abgelaufen/);

    /* Stundenkonto am 31.12.2026: 2026 in HE hat 253 Werktage à 8 h = 2024 h Soll, 0 h Ist, +5 h Übertrag => -2019 h;
       derselbe Stand gilt auch am 02.01.2027 (Neujahr + Samstag ohne weiteres Soll) inklusive Übertrag ins neue Jahr. */
    const mKto = mehrstandortBetrieb();
    mKto.personen = [personBasis("pHE", "e-he", { stundenuebertrag: 5 })];
    mKto.abweichungen = {};
    mKto.erfassung = {};
    const mKtoOhne = { ...mKto, personen: [personBasis("pHE", "e-he", { stundenuebertrag: 0 })] };
    vi.setSystemTime(new Date("2026-12-31T10:00:00Z"));
    const jahresSoll2026 = Array.from({ length: 12 }, (_, i) =>
      sollStunden(mKto, mKto.personen[0], `2026-${String(i + 1).padStart(2, "0")}`),
    ).reduce((sum, x) => sum + x, 0);
    expect(jahresSoll2026).toBe(2024);
    const dez = stundenkonto(mKto, mKto.personen[0], "2026-12");
    const dezOhne = stundenkonto(mKtoOhne, mKtoOhne.personen[0], "2026-12");
    expect(dez).toBe(Math.round((5 - jahresSoll2026) * 10) / 10);
    expect(dez).toBe(-2019);
    expect(dez - dezOhne).toBe(5);
    vi.setSystemTime(new Date("2027-01-02T10:00:00Z"));
    expect(stundenkonto(mKto, mKto.personen[0], "2026-12")).toBe(-2019);
    expect(stundenkonto(mKto, mKto.personen[0], "2027-01")).toBe(-2019);
  });
});

describe("Bereiche 16 & 23 — Offline-Verhalten & Fehler-/Ausnahmebehandlung", () => {
  it("offlineCacheLeeren löscht centric-daten-* Caches und benachrichtigt Service Worker auch bei Teilfehlern", async () => {
    const geloescht = [];
    const gesendet = [];
    vi.stubGlobal("navigator", {
      serviceWorker: {
        getRegistration: async () => ({ active: { postMessage: (msg) => gesendet.push(msg) } }),
      },
    });
    vi.stubGlobal("caches", {
      keys: async () => ["centric-daten-v1", "centric-schale-v1", "centric-daten-v2"],
      delete: async (k) => { geloescht.push(k); return true; },
    });

    await offlineCacheLeeren();
    expect(gesendet).toEqual([{ art: "daten-loeschen" }]);
    expect(geloescht).toEqual(["centric-daten-v1", "centric-daten-v2"]);

    /* Wenn getRegistration wirft, werden centric-daten-* Caches trotzdem gelöscht. */
    const geloescht2 = [];
    vi.stubGlobal("navigator", {
      serviceWorker: { getRegistration: async () => { throw new Error("SW blockiert"); } },
    });
    vi.stubGlobal("caches", {
      keys: async () => ["centric-daten-fallback"],
      delete: async (k) => { geloescht2.push(k); return true; },
    });
    await expect(offlineCacheLeeren()).resolves.toBeUndefined();
    expect(geloescht2).toEqual(["centric-daten-fallback"]);
  });

  it("stempelpuffer übersteht beschädigtes localStorage-JSON und bereinigt beim Abmelden nur Bestätigtes", async () => {
    const map = new Map([["centric:stempelpuffer:kaputt", "{ungueltig"]]);
    const ls = {
      get length() { return map.size; },
      key: (i) => [...map.keys()][i] ?? null,
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
      removeItem: (k) => map.delete(k),
    };
    const sp = PUF.speicherLokal(ls);
    const evWartet = await PUF.erfassen(sp, {
      art: "start",
      inhaber: "i1",
      koord: { lat: 50.11, lon: 8.68, accuracy: 12 },
    });
    const evBestaetigt = await PUF.erfassen(sp, { art: "ende", inhaber: "i1" });
    await sp.setzen({ ...evBestaetigt, zustand: "bestaetigt" });
    const evAbgelehnt = await PUF.erfassen(sp, {
      art: "start",
      inhaber: "i1",
      koord: { lat: 50.12, lon: 8.69, accuracy: 15 },
    });
    await sp.setzen({ ...evAbgelehnt, zustand: "abgelehnt" });

    const wartend = await PUF.abmeldenAufraeumen(sp, "i1");
    expect(wartend).toBe(1);
    const rest = await PUF.ereignisseVon(sp, "i1");
    expect(rest.map((e) => e.id)).toEqual([evWartet.id, evAbgelehnt.id]);
    expect(rest.find((e) => e.id === evAbgelehnt.id).koord).toBeNull();
    expect(rest.find((e) => e.id === evWartet.id).koord).not.toBeNull();
  });

  it("fehlertext (Client & Server): kuerze, grundUndHinweis, satzBei503, satzDerZugangsabsage und vermerkBereinigen", () => {
    expect(kuerze("Ein langer Satz ohne Satzzeichen am Ende weiter", 20)).toBe("Ein langer Satz…");
    expect(grundUndHinweis({ fehler: "Kurzer Grund.", text: "Kurzer Grund." })).toBe("Kurzer Grund.");

    /* Sehr langer Grund + langer Hinweis > 500 Zeichen -> Hinweis bleibt erhalten. */
    const sehrLangerHinweis = "H".repeat(295);
    const zusammengesetzt = grundUndHinweis({ fehler: "G".repeat(300), text: sehrLangerHinweis });
    expect(zusammengesetzt.length).toBeLessThanOrEqual(500);
    expect(zusammengesetzt).toContain(sehrLangerHinweis);

    /* Sehr langer Hinweis (auf 300 Zeichen gekürzt) lässt höchstens 199 Zeichen für den Grund (Summe <= 500). */
    const extremHinweis = "W".repeat(480);
    const gekuerzteSumme = grundUndHinweis({ fehler: "G".repeat(300), text: extremHinweis });
    expect(gekuerzteSumme.length).toBeLessThanOrEqual(500);
    expect(gekuerzteSumme).toContain("W".repeat(299) + "…");

    expect(satzBei503(500, { fehler: "Intern", text: "X" })).toBeNull();
    expect(satzBei503(503, { fehler: "Überlastet", text: "Später erneut." })).toBe("Überlastet — Später erneut.");
    expect(satzDerZugangsabsage(401, { fehler: "Falscher Code", text: "Ignoriert" })).toBe("Falscher Code");
    expect(satzDerZugangsabsage(403, { fehler: "Gesperrt", text: "Leitung fragen" })).toBe("Gesperrt — Leitung fragen");

    const kaputtMsg = `Unexpected token 'Z', ..."nachname":"GeheimName"... is not valid JSON`;
    const err = Object.assign(new Error("Lesefehler"), { cause: new SyntaxError(kaputtMsg) });
    const rein = fehlerBereinigen(err);
    expect(rein).not.toContain("GeheimName");
    expect(rein).toContain("JSON ungültig");

    const vermerk = vermerkBereinigen({
      fehler: [
        { schluessel: "k1", grund: `Kern: ${kaputtMsg}` },
        { schluessel: "k2", grund: "ENOENT" },
      ],
    });
    expect(vermerk.fehler[0].grund).not.toContain("GeheimName");
    expect(vermerk.fehler[1].grund).toBe("ENOENT");
  });
});
