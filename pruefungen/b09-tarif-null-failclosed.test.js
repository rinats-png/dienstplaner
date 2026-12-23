/* ==========================================================================
   B-09 — Fail-closed Validierung & Ausweis der 8× wert: null Platzhalter
          für BDSW & AVR Diakonie (rein technische Prüfung, keine erfundenen
          Tarif-/Rechtswerte, keine Aktivierung)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  GRUNDGERUEST_LABEL,
  UNBESTIMMT_WERT_LABEL,
  TARIFVORLAGEN_GERUESTE,
  TARIFVORLAGEN_REGIONAL_ENTWUERFE,
  istGrundgeruest,
  pruefeTarifvorlage,
  pruefeTarifvorlagenHistorie,
  tarifvorlageAnwendenVorschau,
  tarifvorlageParameterEintragen,
} from "../server/lib/tarifvorlagen.mjs";
import { zuschlagsregelnFehler, zuschlagsregelnSetzen, kern as zrKern } from "../server/lib/zuschlagsregeln.mjs";
import { TARIFWERKE, tarifwerk, anwenden } from "../src/tarifwerke.js";
import { zuschlagWert } from "../src/lib/fachlogik.js";
import { Tarifwerk, GeruestVorschau, vorlageWertText } from "../src/ansichten/tarifwerk.jsx";
import { Abrechnungsdaten } from "../src/ansichten/abrechnungsdaten.jsx";
import { ZuschlagsregelnEditor, zrEntwurfVon, zrKurz } from "../src/komponenten/lohnvorbereitung.jsx";
import { lohnSchalterSetzen } from "../src/lib/lohn-schalter.js";
import { aktionenAusgaben } from "../src/app/aktionen/ausgaben.js";

const HEUTE = "2026-12-23";
const WIRKSAM = "2027-01-01";

function mandantBasis(extra = {}) {
  const person = {
    id: "p1",
    vorname: "Test",
    nachname: "Person",
    rolle: "mitarbeiter",
    status: "aktiv",
    wochenstunden: 39,
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
    qualifikationen: [],
  };
  return {
    id: "m-b09-null",
    name: "Testbetrieb B-09",
    branche: "pflege",
    personen: [person],
    einheiten: [{ id: "e1", name: "Bereich 1" }],
    zyklus: [],
    anker: "2026-01-05",
    dienstarten: [{ id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 0 }],
    abweichungen: { "p1|2027-01-03": "N" },
    erfassung: {},
    einstempeln: {},
    abwesenheiten: [],
    einstellungen: {
      wochenstunden: 40,
      urlaubsanspruch: 24,
      ruhezeit: 11,
      maxTagesstunden: 10,
      ausgleichWochen: 24,
      pausen: { ab6h: 30, ab9h: 45 },
      nachtVon: "23:00",
      nachtBis: "06:00",
    },
    zuschlaege: [{ id: "nacht", name: "Nacht", art: "nacht", prozent: 25, aktiv: true }],
    bereitschaftStufen: [{ id: "st-1", name: "Stufe I", faktor: 0.25 }],
    monatsabschluss: {},
    ...extra,
  };
}

function synthetischGepruefteVorlage(zuschlagUeberschreibung) {
  return {
    id: "synthetisch-b09-test",
    familie: "bdsw",
    name: "Synthetischer Testfall",
    branchen: ["sicherheit"],
    geltung: {
      bundesland: "BW",
      tarifgebiet: "Testgebiet",
      traeger: null,
      anlage: null,
      regionalverband: null,
    },
    version: "2026-test-1",
    gueltigVon: "2026-01-01",
    gueltigBis: "2027-12-31",
    stand: "2026-12-23",
    quelle: "Synthetische Testquelle",
    fundstelle: "Test § 1",
    quellenUrl: "https://example.org/test.pdf",
    pruefstatus: "geprueft",
    geprueftAm: "2026-12-23",
    grundgeruest: false,
    einstellungenVorlage: {
      wochenstunden: 40,
      urlaubsanspruch: 24,
      ruhezeit: 11,
      maxTagesstunden: 10,
      ausgleichWochen: 24,
      nachtVon: "23:00",
      nachtBis: "06:00",
      nachtschichtAbStunden: null,
      zusatzurlaub: null,
    },
    pausenVorlage: { ab6h: 30, ab9h: 45 },
    zuschlagssaetze: [
      {
        id: "nacht",
        name: "Nachtarbeit",
        art: "nacht",
        berechnungsart: "unbekannt",
        wert: null,
        aktiv: false,
        quelle: "Synthetische Testquelle",
        fundstelle: "Test § 2",
        quellenUrl: "https://example.org/test.pdf",
        gueltigAb: "2026-01-01",
        gueltigBis: "2027-12-31",
        geprueftAm: "2026-12-23",
        pruefstatus: "geprueft",
        ...zuschlagUeberschreibung,
      },
    ],
    bereitschaftsVorlage: [],
    ruhezeitHinweis: null,
    hinweise: [],
    offeneFreigaben: [],
  };
}

describe("B-09 Bestandsprüfung der 8× wert: null Platzhalter (BDSW & AVR Diakonie)", () => {
  it("hält alle 8 wert: null Einträge in TARIFVORLAGEN_GERUESTE strikt null, gefroren und inaktiv", () => {
    expect(TARIFVORLAGEN_GERUESTE).toHaveLength(2);
    const nachFamilie = new Map(TARIFVORLAGEN_GERUESTE.map((v) => [v.familie, v]));
    const bdsw = nachFamilie.get("bdsw");
    const avr = nachFamilie.get("avr-diakonie");
    expect(bdsw?.id).toBe("bdsw-sicherheit-geruest");
    expect(avr?.id).toBe("avr-diakonie-geruest");

    let gesamtNull = 0;
    for (const v of [bdsw, avr]) {
      expect(Object.isFrozen(v)).toBe(true);
      expect(Object.isFrozen(v.zuschlagssaetze)).toBe(true);
      expect(v.pruefstatus).toBe("vorlaeufig");
      expect(v.grundgeruest).toBe(true);
      expect(v.zuschlagssaetze.map((z) => z.art)).toEqual(["nacht", "sonntag", "feiertag", "samstag"]);

      for (const z of v.zuschlagssaetze) {
        expect(Object.isFrozen(z)).toBe(true);
        expect(Object.is(z.wert, null)).toBe(true);
        expect(z.berechnungsart).toBe("unbekannt");
        expect(z.aktiv).toBe(false);
        gesamtNull += 1;
      }
    }
    expect(gesamtNull).toBe(8);
  });

  it("hält auch die 6 wert: null Einträge in TARIFVORLAGEN_REGIONAL_ENTWUERFE strikt null, gefroren und inaktiv", () => {
    const nullEintraege = TARIFVORLAGEN_REGIONAL_ENTWUERFE.flatMap((v) =>
      v.zuschlagssaetze.filter((z) => z.wert === null).map((z) => ({ v, z })),
    );
    expect(nullEintraege).toHaveLength(6);
    expect(nullEintraege.map(({ v, z }) => `${v.id}:${z.id}`).sort()).toEqual([
      "bdsw-be-bb-2026:samstag",
      "bdsw-bw-2026:samstag",
      "bdsw-by-2025:samstag",
      "bdsw-by-2025:sonntag-nacht",
      "bdsw-by-2025:sonntag-tag",
      "bdsw-nw-2025:samstag",
    ]);
    for (const { v, z } of nullEintraege) {
      expect(v.pruefstatus).toBe("vorlaeufig");
      expect(v.grundgeruest).toBe(true);
      expect(Object.isFrozen(z)).toBe(true);
      expect(Object.is(z.wert, null)).toBe(true);
      expect(z.berechnungsart).toBe("unbekannt");
      expect(z.aktiv).toBe(false);
    }
  });

  it("führt in src/tarifwerke.js weder BDSW noch AVR Diakonie noch null-Zuschläge und weist Gerüst-IDs fail-closed ab", () => {
    expect(TARIFWERKE.some((t) => /bdsw|diakonie/i.test(t.id) || /bdsw|diakonie/i.test(t.name))).toBe(false);
    for (const t of TARIFWERKE) {
      expect(t.zuschlaege.every((z) => typeof z.prozent === "number" && Number.isFinite(z.prozent))).toBe(true);
    }
    const m = mandantBasis();
    for (const id of ["bdsw-sicherheit-geruest", "avr-diakonie-geruest", "bdsw-by-2025", "avr-dd-bundesrahmen-2026"]) {
      expect(tarifwerk(id)).toBeNull();
      const erg = anwenden(m, id, HEUTE);
      expect(erg.mandant).toBe(m);
      expect(erg.geaendert).toEqual([]);
    }
  });
});

describe("B-09 Fail-closed Validierung: kein stiller Ersatz für wert: null", () => {
  it("weist unbestimmte Gerüst-Platzhalter in pruefeTarifvorlage() klar aus und blockiert Wirkung 'voll'", () => {
    for (const v of TARIFVORLAGEN_GERUESTE) {
      const pr = pruefeTarifvorlage(v, { heute: HEUTE });
      expect(pr.ok, pr.fehler.join("; ")).toBe(true);
      expect(pr.pruefstatus).toBe("vorlaeufig");
      expect(pr.wirkung).toBe("hinweis");
      expect(pr.grundgeruest).toBe(true);
      expect(pr.grundgeruestHinweis).toBe(GRUNDGERUEST_LABEL);
      const wertWarnungen = pr.warnungen.filter((w) => w.includes(UNBESTIMMT_WERT_LABEL));
      expect(wertWarnungen).toHaveLength(4);
    }
  });

  it("lehnt Ersatzwerte (0, -0, undefined, fehlendes Feld, NaN, Infinity, String, Boolean, negativ) strikt ab", () => {
    const basis = TARIFVORLAGEN_GERUESTE[0];
    const ungueltigeUnbekannt = [0, -0, undefined, Number.NaN, Number.POSITIVE_INFINITY, "", "0", false, -1];
    for (const schlechterWert of ungueltigeUnbekannt) {
      const v = {
        ...basis,
        zuschlagssaetze: [
          { name: "Nachtarbeit", art: "nacht", berechnungsart: "unbekannt", wert: schlechterWert, aktiv: false },
        ],
      };
      const pr = pruefeTarifvorlage(v, { heute: HEUTE });
      expect(pr.ok, `unbekannt mit wert=${String(schlechterWert)}`).toBe(false);
    }

    const ohneWertFeld = {
      ...basis,
      zuschlagssaetze: [
        { name: "Nachtarbeit", art: "nacht", berechnungsart: "prozent", aktiv: false },
      ],
    };
    expect(pruefeTarifvorlage(ohneWertFeld, { heute: HEUTE }).ok).toBe(false);

    for (const schlechterWert of [undefined, Number.NaN, Number.POSITIVE_INFINITY, "", "0", false, -5]) {
      const v = {
        ...basis,
        zuschlagssaetze: [
          { name: "Nachtarbeit", art: "nacht", berechnungsart: "prozent", wert: schlechterWert, aktiv: false },
        ],
      };
      expect(pruefeTarifvorlage(v, { heute: HEUTE }).ok, `prozent mit wert=${String(schlechterWert)}`).toBe(false);
    }
  });

  it("verbietet Aktivierung (aktiv: true) bei wert: null in jeder Berechnungsart", () => {
    const basis = TARIFVORLAGEN_GERUESTE[0];
    for (const berechnungsart of ["unbekannt", "prozent", "festbetrag_je_std"]) {
      const v = {
        ...basis,
        zuschlagssaetze: [
          { name: "Nachtarbeit", art: "nacht", berechnungsart, wert: null, aktiv: true },
        ],
      };
      const pr = pruefeTarifvorlage(v, { heute: HEUTE });
      expect(pr.ok, berechnungsart).toBe(false);
      expect(pr.fehler.join(" ")).toMatch(/aktiv ohne festgelegten Wert/i);
    }
  });

  it("stuft eine sonst voll geprüfte Vorlage mit einem einzelnen wert: null fail-closed auf grundgeruest + wirkung 'hinweis' zurück", () => {
    const m = mandantBasis();
    for (const berechnungsart of ["unbekannt", "prozent"]) {
      const v = synthetischGepruefteVorlage({ berechnungsart, wert: null, aktiv: false });
      expect(istGrundgeruest(v, { heute: HEUTE })).toBe(true);

      const pr = pruefeTarifvorlage(v, { heute: HEUTE });
      expect(pr.ok, pr.fehler.join("; ")).toBe(true);
      expect(pr.grundgeruest).toBe(true);
      expect(pr.wirkung).toBe("hinweis");
      expect(pr.warnungen.some((w) => w.includes(UNBESTIMMT_WERT_LABEL))).toBe(true);

      const vorschau = tarifvorlageAnwendenVorschau(m, v, { heute: HEUTE, wirksamAb: WIRKSAM });
      expect(vorschau.ok).toBe(true);
      expect(vorschau.grundgeruest).toBe(true);
      expect(vorschau.wirkung).toBe("hinweis");
      expect(vorschau.anwendbar).toBe(false);
      expect(vorschau.nurHinweis).toBe(true);
      expect(vorschau.geaendertAnzahl).toBe(0);

      const zd = vorschau.diff.find((d) => d.bereich === "zuschlagssaetze");
      expect(zd?.aktion).toBe("uebersprungen_null");
      expect(Object.is(zd?.nach?.wert, null)).toBe(true);
      expect(zd?.nurHinweis).toBe(true);
    }
  });

  it("bewahrt Mandantendaten und exaktes null in tarifvorlageAnwendenVorschau() für alle 8 Platzhalter", () => {
    const m = mandantBasis();
    const vorher = JSON.stringify(m);
    for (const v of TARIFVORLAGEN_GERUESTE) {
      const vorschau = tarifvorlageAnwendenVorschau(m, v, { heute: HEUTE, wirksamAb: WIRKSAM });
      expect(vorschau.ok).toBe(true);
      expect(vorschau.anwendbar).toBe(false);
      expect(vorschau.nurHinweis).toBe(true);
      expect(vorschau.wirkung).toBe("hinweis");
      expect(vorschau.geaendertAnzahl).toBe(0);
      const zDiff = vorschau.diff.filter((d) => d.bereich === "zuschlagssaetze");
      expect(zDiff).toHaveLength(4);
      for (const d of zDiff) {
        expect(d.aktion).toBe("uebersprungen_null");
        expect(Object.is(d.nach.wert, null)).toBe(true);
        expect(d.nurHinweis).toBe(true);
      }
    }
    expect(JSON.stringify(m)).toBe(vorher);
  });
});

describe("B-09 Fail-closed Berechnung in zuschlagWert()", () => {
  it("ersetzt fehlendes/null/NaN/nicht-numerisches prozent einer aktiven Regel niemals durch 0 oder NaN", () => {
    const mBasis = mandantBasis();
    const p = mBasis.personen[0];
    const regelnTestfaelle = [
      { id: "z-null", name: "Nacht null", art: "nacht", prozent: null, aktiv: true },
      { id: "z-undef", name: "Nacht undef", art: "nacht", prozent: undefined, aktiv: true },
      { id: "z-nan", name: "Nacht NaN", art: "nacht", prozent: Number.NaN, aktiv: true },
      { id: "z-inf", name: "Nacht Inf", art: "nacht", prozent: Number.POSITIVE_INFINITY, aktiv: true },
      { id: "z-str", name: "Nacht Str", art: "nacht", prozent: "20", aktiv: true },
      { name: "Nachtarbeit", art: "nacht", berechnungsart: "unbekannt", wert: null, aktiv: true },
    ];

    for (const regel of regelnTestfaelle) {
      const m = mandantBasis({ zuschlaege: [regel] });
      const w = zuschlagWert(m, p, "2027-01");
      expect(w.nichtVerfuegbar, regel.name).toBe(true);
      expect(Object.is(w.summe, null), regel.name).toBe(true);
      expect(w.zeilen).toHaveLength(1);
      expect(Object.is(w.zeilen[0].wert, null), regel.name).toBe(true);
      expect(w.zeilen[0].unbestimmt, regel.name).toBe(true);
    }
  });

  it("lässt inaktive wert: null Gerüstregeln ohne Einfluss und behandelt explizite Zahl 0 getrennt von null", () => {
    const m = mandantBasis({
      zuschlaege: [
        { id: "z0", name: "AVR Nacht (Betrag)", art: "nacht", prozent: 0, aktiv: true },
        { id: "z-inaktiv", name: "Sonntag", art: "sonntag", berechnungsart: "unbekannt", wert: null, aktiv: false },
      ],
    });
    const w = zuschlagWert(m, m.personen[0], "2027-01");
    expect(w.nichtVerfuegbar).toBeUndefined();
    expect(w.zeilen).toHaveLength(1);
    expect(Object.is(w.zeilen[0].wert, 0)).toBe(true);
    expect(Object.is(w.summe, 0)).toBe(true);
  });
});

describe("B-09 UI-Ausweis in src/ansichten/tarifwerk.jsx", () => {
  it("weist alle offenen Zuschlagswerte in Tarifwerk und GeruestVorschau als unbestimmt / amtliche Fassung ausstehend aus", () => {
    const m = mandantBasis();
    const uebersichtHtml = renderToStaticMarkup(h(Tarifwerk, { sitz: { mandant: m }, akt: { tarifwerkAnwenden() {} } }));
    expect(uebersichtHtml).toContain(`4 Zuschlagswerte ${UNBESTIMMT_WERT_LABEL}`);
    expect(uebersichtHtml.split(`4 Zuschlagswerte ${UNBESTIMMT_WERT_LABEL}`).length - 1).toBe(2);

    for (const v of TARIFVORLAGEN_GERUESTE) {
      const vorschauHtml = renderToStaticMarkup(h(GeruestVorschau, { m, geruest: v, heuteTag: HEUTE }));
      const treffer = vorschauHtml.split(`unverändert (${UNBESTIMMT_WERT_LABEL})`).length - 1;
      // 9 Einstellungen + 2 Pausen + 4 Zuschlagssätze = 15 uebersprungen_null je Gerüst
      expect(treffer, v.id).toBe(15);
      expect(vorschauHtml).not.toMatch(/NaN|undefined|null %|0 \(unbekannt\)/);
    }
  });

  it("formatiert null, undefined, NaN und unbestimmte Zuschläge in vorlageWertText() fail-closed", () => {
    expect(vorlageWertText(null)).toBe(UNBESTIMMT_WERT_LABEL);
    expect(vorlageWertText(undefined)).toBe(UNBESTIMMT_WERT_LABEL);
    expect(vorlageWertText({ berechnungsart: "unbekannt", wert: null })).toBe(UNBESTIMMT_WERT_LABEL);
    expect(vorlageWertText({ berechnungsart: "prozent", wert: Number.NaN })).toBe(UNBESTIMMT_WERT_LABEL);
    expect(vorlageWertText({ berechnungsart: "prozent", wert: undefined })).toBe(UNBESTIMMT_WERT_LABEL);
    expect(vorlageWertText({ name: "Nacht", art: "nacht", prozent: null, aktiv: false })).toBe(`Nacht: ${UNBESTIMMT_WERT_LABEL} (inaktiv)`);
    expect(vorlageWertText({ name: "Nacht", art: "nacht", prozent: Number.NaN, aktiv: true })).toBe(`Nacht: ${UNBESTIMMT_WERT_LABEL}`);
    expect(vorlageWertText({ name: "Nacht", art: "nacht", prozent: 0, aktiv: true })).toBe("Nacht: 0 %");
  });
});

describe("B-09 Validierter Konfigurations- & Audit-Weg (tarifvorlageParameterEintragen)", () => {
  const basisAngaben = {
    bereich: "zuschlagssaetze",
    schluessel: "nacht",
    berechnungsart: "prozent",
    wert: 20,
    aktiv: true,
    quelle: "Synthetischer Tarifvertrag Test § 4",
    fundstelle: "MTV Test, § 4 Abs. 2",
    quellenUrl: "https://example.org/test-mtv.pdf",
    gueltigAb: "2026-01-01",
    gueltigBis: "2027-12-31",
    geprueftAm: "2026-12-23",
    begruendung: "Synthetischer Testbeleg für Nachtzuschlag eingetragen.",
    durch: "tester-b09",
    am: "2026-12-23T10:00:00.000Z",
  };

  it("trägt einen Parameter unveränderlich mit Pflicht-Provenienz und SHA-256-Historie ein und bleibt fail-closed vorlaeufig", () => {
    const bdsw = TARIFVORLAGEN_GERUESTE.find((v) => v.familie === "bdsw");
    const vorher = JSON.stringify(bdsw);
    const erg = tarifvorlageParameterEintragen(bdsw, [], basisAngaben, { heute: HEUTE });
    expect(erg.ok).toBe(true);
    expect(Object.isFrozen(erg.vorlage)).toBe(true);
    expect(Object.isFrozen(erg.historie)).toBe(true);
    expect(JSON.stringify(bdsw)).toBe(vorher);
    expect(Object.is(bdsw.zuschlagssaetze[0].wert, null)).toBe(true);

    const nacht = erg.vorlage.zuschlagssaetze.find((z) => z.art === "nacht");
    expect(nacht.wert).toBe(20);
    expect(nacht.berechnungsart).toBe("prozent");
    expect(nacht.aktiv).toBe(true);
    expect(nacht.quelle).toBe(basisAngaben.quelle);
    expect(nacht.fundstelle).toBe(basisAngaben.fundstelle);
    expect(nacht.gueltigAb).toBe(basisAngaben.gueltigAb);
    expect(nacht.pruefstatus).toBe("geprueft");

    // Solange die übrigen 3 Zuschlagswerte & Einstellungsfelder null sind, bleibt die Vorlage fail-closed Grundgerüst!
    expect(erg.vorlage.pruefstatus).toBe("vorlaeufig");
    expect(erg.vorlage.grundgeruest).toBe(true);
    expect(istGrundgeruest(erg.vorlage, { heute: HEUTE })).toBe(true);

    expect(erg.historie).toHaveLength(1);
    expect(erg.historie[0].aktion).toBe("parameter-eingetragen");
    expect(pruefeTarifvorlagenHistorie(erg.historie).ok).toBe(true);
  });

  it("weist fehlende Provenienz, Zukunfts-geprueftAm, ungültige Kombinationen, ArbZG-Verstöße und defekte Historie fail-closed ab", () => {
    const bdsw = TARIFVORLAGEN_GERUESTE.find((v) => v.familie === "bdsw");
    expect(tarifvorlageParameterEintragen(bdsw, [], { ...basisAngaben, quelle: "" }, { heute: HEUTE }).ok).toBe(false);
    expect(tarifvorlageParameterEintragen(bdsw, [], { ...basisAngaben, fundstelle: "" }, { heute: HEUTE }).ok).toBe(false);
    expect(tarifvorlageParameterEintragen(bdsw, [], { ...basisAngaben, gueltigAb: null }, { heute: HEUTE }).ok).toBe(false);
    expect(tarifvorlageParameterEintragen(bdsw, [], { ...basisAngaben, gueltigBis: "2025-12-31" }, { heute: HEUTE }).ok).toBe(false);
    expect(tarifvorlageParameterEintragen(bdsw, [], { ...basisAngaben, geprueftAm: "2026-12-24" }, { heute: HEUTE }).ok).toBe(false);
    expect(tarifvorlageParameterEintragen(bdsw, [], { ...basisAngaben, begruendung: "zu kurz" }, { heute: HEUTE }).ok).toBe(false);
    expect(tarifvorlageParameterEintragen(bdsw, [], { ...basisAngaben, berechnungsart: "unbekannt", wert: 20 }, { heute: HEUTE }).ok).toBe(false);
    expect(tarifvorlageParameterEintragen(bdsw, [], { ...basisAngaben, wert: null, aktiv: true }, { heute: HEUTE }).ok).toBe(false);
    expect(tarifvorlageParameterEintragen(bdsw, [], { ...basisAngaben, quellenUrl: "http://example.org/a.pdf" }, { heute: HEUTE }).ok).toBe(false);
    expect(tarifvorlageParameterEintragen(bdsw, [], {
      ...basisAngaben,
      bereich: "einstellungenVorlage",
      schluessel: "ruhezeit",
      wert: 9,
    }, { heute: HEUTE }).code).toBe("ARBZG_UNTERGRENZE");
    expect(tarifvorlageParameterEintragen(bdsw, [{ nr: 99 }], basisAngaben, { heute: HEUTE }).code).toBe("HISTORIE_UNGUELTIG");
    expect(pruefeTarifvorlage({
      ...synthetischGepruefteVorlage({ berechnungsart: "prozent", wert: 20, aktiv: true }),
      geprueftAm: "2026-12-24",
    }, { heute: HEUTE }).ok).toBe(false);
    expect(pruefeTarifvorlage({
      ...synthetischGepruefteVorlage({ berechnungsart: "prozent", wert: 20, aktiv: true }),
      einstellungenVorlage: { ...synthetischGepruefteVorlage({}).einstellungenVorlage, zusatzurlaub: -1 },
    }, { heute: HEUTE }).ok).toBe(false);
  });

  it("erzwingt heute, lehnt undefined/null+geprueftAm/Steuerzeichen/Prototype-Schlüssel/ArbZG/Historien-Mismatch fail-closed ab", () => {
    const bdsw = TARIFVORLAGEN_GERUESTE.find((v) => v.familie === "bdsw");
    const avr = TARIFVORLAGEN_GERUESTE.find((v) => v.familie === "avr-diakonie");

    // P1-3: heute ist Pflicht
    expect(tarifvorlageParameterEintragen(bdsw, [], basisAngaben).code).toBe("DATUM_UNGUELTIG");
    expect(tarifvorlageParameterEintragen(bdsw, [], basisAngaben, { heute: null }).code).toBe("DATUM_UNGUELTIG");
    expect(tarifvorlageParameterEintragen(bdsw, [], basisAngaben, { heute: "2026-02-31" }).code).toBe("DATUM_UNGUELTIG");

    // P2-1: undefined in einstellungenVorlage & pausenVorlage abgewiesen
    expect(tarifvorlageParameterEintragen(bdsw, [], {
      ...basisAngaben,
      bereich: "einstellungenVorlage",
      schluessel: "wochenstunden",
      wert: undefined,
    }, { heute: HEUTE }).code).toBe("WERT_UNGUELTIG");
    expect(tarifvorlageParameterEintragen(bdsw, [], {
      ...basisAngaben,
      bereich: "pausenVorlage",
      schluessel: "ab6h",
      wert: undefined,
    }, { heute: HEUTE }).code).toBe("WERT_UNGUELTIG");

    // P2-2: wert: null darf niemals geprueftAm oder pruefstatus "geprueft" tragen
    expect(tarifvorlageParameterEintragen(bdsw, [], {
      ...basisAngaben,
      berechnungsart: "unbekannt",
      wert: null,
      aktiv: false,
      geprueftAm: "2026-12-23",
    }, { heute: HEUTE }).code).toBe("PROVENIENZ_UNGUELTIG");
    const nullOffen = tarifvorlageParameterEintragen(bdsw, [], {
      ...basisAngaben,
      berechnungsart: "unbekannt",
      wert: null,
      aktiv: false,
      geprueftAm: null,
    }, { heute: HEUTE });
    expect(nullOffen.ok).toBe(true);
    expect(nullOffen.vorlage.zuschlagssaetze.find((z) => z.art === "nacht").pruefstatus).toBe("vorlaeufig");

    // P2-3: Historienbindung (vorlageId & letzter snapshotHash) + erfolgreiche Verkettung
    const schritt1 = tarifvorlageParameterEintragen(bdsw, [], basisAngaben, { heute: HEUTE });
    expect(schritt1.ok).toBe(true);
    expect(tarifvorlageParameterEintragen(avr, schritt1.historie, basisAngaben, { heute: HEUTE }).code).toBe("HISTORIE_UNGUELTIG");
    expect(tarifvorlageParameterEintragen(bdsw, schritt1.historie, { ...basisAngaben, schluessel: "sonntag" }, { heute: HEUTE }).code).toBe("HISTORIE_UNGUELTIG");
    const schritt2 = tarifvorlageParameterEintragen(schritt1.vorlage, schritt1.historie, {
      ...basisAngaben,
      schluessel: "sonntag",
      wert: 25,
    }, { heute: HEUTE });
    expect(schritt2.ok).toBe(true);
    expect(schritt2.historie).toHaveLength(2);
    expect(pruefeTarifvorlagenHistorie(schritt2.historie).ok).toBe(true);

    // P3-1: Steuerzeichen/Bidi/Zeilentrenner & Längenlimit > 500
    for (const schlecht of ["Gute Quelle\nInject", "Null\u0000Byte", "Bidi\u202EMarke", "Sep\u2028Zeile"]) {
      expect(tarifvorlageParameterEintragen(bdsw, [], { ...basisAngaben, begruendung: schlecht }, { heute: HEUTE }).code).toBe("BEGRUENDUNG_UNGUELTIG");
    }
    expect(tarifvorlageParameterEintragen(bdsw, [], { ...basisAngaben, quelle: "Q".repeat(501) }, { heute: HEUTE }).code).toBe("PROVENIENZ_FEHLT");
    expect(tarifvorlageParameterEintragen(bdsw, [], { ...basisAngaben, fundstelle: "F".repeat(501) }, { heute: HEUTE }).code).toBe("PROVENIENZ_FEHLT");
    expect(tarifvorlageParameterEintragen(bdsw, [], { ...basisAngaben, durch: "D".repeat(501) }, { heute: HEUTE }).code).toBe("HERKUNFT_FEHLT");

    // P3-2: Prototype-Schlüssel & ArbZG §§ 3–4
    for (const bereich of ["zuschlagssaetze", "einstellungenVorlage", "pausenVorlage", "geltung"]) {
      for (const protoKey of ["__proto__", "constructor"]) {
        expect(tarifvorlageParameterEintragen(bdsw, [], {
          ...basisAngaben,
          bereich,
          schluessel: protoKey,
          wert: 10,
        }, { heute: HEUTE }).code).toBe("SCHLUESSEL_UNBEKANNT");
      }
    }
    expect(tarifvorlageParameterEintragen(bdsw, [], {
      ...basisAngaben,
      bereich: "pausenVorlage",
      schluessel: "ab6h",
      wert: 20,
    }, { heute: HEUTE }).code).toBe("ARBZG_UNTERGRENZE");
    expect(tarifvorlageParameterEintragen(bdsw, [], {
      ...basisAngaben,
      bereich: "pausenVorlage",
      schluessel: "ab9h",
      wert: 30,
    }, { heute: HEUTE }).code).toBe("ARBZG_UNTERGRENZE");
    expect(tarifvorlageParameterEintragen(bdsw, [], {
      ...basisAngaben,
      bereich: "einstellungenVorlage",
      schluessel: "maxTagesstunden",
      wert: 11,
    }, { heute: HEUTE }).code).toBe("ARBZG_UNTERGRENZE");
  });
});

describe("B-09 Kein stilles 0 / null % in Zuschlagsregeln, Abrechnungsdaten & CSV-Export", () => {
  const WER = { personId: "l1", name: "Test Leitung", rolle: "leitung" };
  const Q = "BDSW Testquelle § 3 (synthetisch)";

  it("erlaubt prozent: null nur bei aktiv: false in zuschlagsregeln.mjs und bewahrt null im Verlauf", () => {
    const inaktivNull = { id: "z-sa", art: "samstag", name: "Samstag", prozent: null, aktiv: false, quelle: Q };
    const aktivNull = { id: "z-na", art: "nacht", name: "Nacht", prozent: null, aktiv: true, quelle: Q };
    expect(zuschlagsregelnFehler([inaktivNull])).toBeNull();
    expect(Object.is(zrKern(inaktivNull).prozent, null)).toBe(true);
    expect(zuschlagsregelnFehler([aktivNull])).toMatch(/aktiv/i);
    expect(zuschlagsregelnFehler([{ ...inaktivNull, prozent: undefined }])).toMatch(/Prozent muss eine Zahl von 0 bis 1000 sein/);
    expect(zuschlagsregelnFehler([{ ...inaktivNull, prozent: Number.NaN }])).toMatch(/Prozent muss eine Zahl von 0 bis 1000 sein/);

    const erg = zuschlagsregelnSetzen({ id: "m1", zuschlaege: [] }, { zuschlaege: [inaktivNull] }, WER, new Date("2026-12-23T10:00:00Z"));
    expect(erg.mandant.zuschlaege).toEqual([inaktivNull]);
    expect(Object.is(erg.mandant.zuschlaegeVerlauf[0].neu.prozent, null)).toBe(true);
  });

  it("bewahrt null in zrEntwurfVon / zrKurz / ZuschlagsregelnEditor statt still 0 oder null % zu zeigen", () => {
    expect(zrEntwurfVon({ zuschlaege: [{ id: "z1", name: "Samstag", art: "samstag", prozent: null, aktiv: false }] })[0].prozent).toBeNull();
    expect(zrEntwurfVon({ zuschlaege: [{ id: "z2", name: "Nacht", art: "nacht", prozent: Number.NaN, aktiv: false }] })[0].prozent).toBeNull();
    expect(zrKurz({ name: "Samstag", prozent: null, aktiv: false })).toBe(`Samstag ${UNBESTIMMT_WERT_LABEL} (aus)`);
    expect(zrKurz({ name: "Nacht", prozent: Number.NaN, aktiv: true })).toBe(`Nacht ${UNBESTIMMT_WERT_LABEL}`);

    lohnSchalterSetzen({ lohnartenEditor: true });
    try {
      const m = mandantBasis({
        zuschlaege: [{ id: "z1", name: "Samstag", art: "samstag", prozent: null, aktiv: false, quelle: Q }],
        zuschlaegeVerlauf: [{ am: "2026-12-23T10:00:00.000Z", von: WER, id: "z1", alt: null, neu: { id: "z1", name: "Samstag", art: "samstag", prozent: null, aktiv: false, quelle: Q } }],
      });
      const html = renderToStaticMarkup(h(ZuschlagsregelnEditor, { m, akt: {}, darf: true }));
      expect(html).toContain(`placeholder="${UNBESTIMMT_WERT_LABEL}"`);
      expect(html).not.toContain("value=\"0\"");
      expect(html).not.toMatch(/null %|NaN %/);
    } finally {
      lohnSchalterSetzen({});
    }
  });

  it("weist prozent: null in Abrechnungsdaten klar aus statt ' %', 'NaN %' oder stillem '– h'", () => {
    const m = mandantBasis({
      zuschlaege: [
        { id: "z-null", name: "Nacht offen", art: "nacht", prozent: null, aktiv: true },
        { id: "z-nan", name: "Samstag offen", art: "samstag", prozent: Number.NaN, aktiv: false },
      ],
    });
    const sitz = { rolle: "kunde", mandant: m, person: m.personen[0] };
    const html = renderToStaticMarkup(h(Abrechnungsdaten, { sitz, ym: "2027-01", setYm: () => {}, akt: {} }));
    expect(html).toContain(UNBESTIMMT_WERT_LABEL);
    expect(html).toContain(`<td data-label="Zuschlagswert" style="text-align:right;font-size:14px;font-weight:600;font-variant-numeric:tabular-nums;font-feature-settings:&#x27;tnum&#x27;">${UNBESTIMMT_WERT_LABEL}</td>`);
    expect(html.split(`<span class="zuschlag-pille">${UNBESTIMMT_WERT_LABEL}</span>`).length - 1).toBe(2);
    expect(html).not.toMatch(/> %<|>null %<|>NaN %</);
  });

  it("schreibt im CSV-Export exportZuschlaege niemals '(null%)' oder '(NaN%)' und weist Datenzeile & Gesamtspalte als unbestimmt aus", () => {
    const m = mandantBasis({
      zuschlaege: [
        { id: "z-null", name: "Nacht offen", art: "nacht", prozent: null, aktiv: true },
        { id: "z-inaktiv", name: "Samstag offen", art: "samstag", prozent: null, aktiv: false },
      ],
    });
    let ausgabe = null;
    const akt = aktionenAusgaben({
      ref: { current: { mandanten: [m], session: { mandantId: m.id } } },
      sitz: { rolle: "kunde", mandant: m, person: m.personen[0] },
      ym: "2027-01",
      melde: () => {},
      setAusgabe: (x) => { ausgabe = x; },
    });
    akt.exportZuschlaege("2027-01");
    const zeilen = String(ausgabe?.inhalt || "").replace(/^\uFEFF/, "").trim().split(/\r?\n/);
    expect(zeilen.length).toBe(2);
    expect(zeilen[0]).toContain(`Nacht offen (${UNBESTIMMT_WERT_LABEL})`);
    expect(zeilen[0]).not.toContain("Samstag offen");
    expect(zeilen[0]).not.toMatch(/\(null%\)|\(NaN%\)/);
    const spalten = zeilen[1].split(";");
    expect(spalten[spalten.length - 2]).toBe(UNBESTIMMT_WERT_LABEL);
    expect(spalten[spalten.length - 1]).toBe(UNBESTIMMT_WERT_LABEL);
  });
});
