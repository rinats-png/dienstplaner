/* ==========================================================================
   W6 — Tarifvorlagen-Gerüste (BDSW, AVR Diakonie), ArbZG-Schranken,
        Monatsabschluss-Schutz, SHA-256-Historie & UI-Vorschau
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  TARIF_FAMILIEN,
  BEZUGSBASEN,
  ARBZG_UNTERGRENZE,
  GRUNDGERUEST_LABEL,
  TARIFVORLAGEN_GERUESTE,
  TARIFVORLAGEN_REGIONAL_ENTWUERFE,
  istGrundgeruest,
  tarifvorlagenFiltern,
  pruefeTarifvorlage,
  tarifvorlageSnapshotHash,
  tarifvorlageAnwendenVorschau,
  tarifvorlageHistorieAnhaengen,
  pruefeTarifvorlagenHistorie,
} from "../server/lib/tarifvorlagen.mjs";
import { Tarifwerk } from "../src/ansichten/tarifwerk.jsx";

const HEUTE = "2026-12-22";

function mandantBasis(extra = {}) {
  return {
    id: "m-w6",
    name: "Testbetrieb",
    branche: "pflege",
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
    zuschlaege: [{ id: "z1", name: "Nacht", art: "nacht", prozent: 25, aktiv: true }],
    bereitschaftStufen: [{ id: "st-1", name: "Stufe I", faktor: 0.25 }],
    monatsabschluss: {},
    ...extra,
  };
}

describe("W6 Tarifvorlagen-Gerüste: BDSW & AVR Diakonie", () => {
  it("enthält BDSW und AVR Diakonie ohne erfundene Werte, fail-closed auf vorlaeufig", () => {
    const bdsw = TARIFVORLAGEN_GERUESTE.find((v) => v.familie === "bdsw");
    const avr = TARIFVORLAGEN_GERUESTE.find((v) => v.familie === "avr-diakonie");
    expect(bdsw).toBeTruthy();
    expect(avr).toBeTruthy();

    for (const v of [bdsw, avr]) {
      expect(TARIF_FAMILIEN).toContain(v.familie);
      expect(v.pruefstatus).toBe("vorlaeufig");
      expect(v.grundgeruest).toBe(true);
      expect(v.grundgeruestHinweis).toBe(GRUNDGERUEST_LABEL);
      expect(istGrundgeruest(v)).toBe(true);
      expect(v.offeneFreigaben.length).toBeGreaterThan(0);
      expect(v.zuschlagssaetze.length).toBeGreaterThan(0);
      for (const z of v.zuschlagssaetze) {
        expect(z.berechnungsart).toBe("unbekannt");
        expect(z.wert).toBeNull();
        expect(z.aktiv).toBe(false);
      }
      for (const val of Object.values(v.einstellungenVorlage)) {
        expect(val).toBeNull();
      }
      expect(v.pausenVorlage).toEqual({ ab6h: null, ab9h: null });
      const pr = pruefeTarifvorlage(v, { heute: HEUTE });
      expect(pr.ok, pr.fehler.join("; ")).toBe(true);
      expect(pr.pruefstatus).toBe("vorlaeufig");
      expect(pr.wirkung).toBe("hinweis");
      expect(pr.grundgeruest).toBe(true);
      expect(pr.grundgeruestHinweis).toBe(GRUNDGERUEST_LABEL);
    }
    expect(avr.bereitschaftsVorlage.every((b) => b.faktor === null)).toBe(true);
    expect(bdsw.offeneFreigaben.join(" ")).toMatch(/Bundesland|Tarifgebiet/);
    expect(avr.offeneFreigaben.join(" ")).toMatch(/Träger|Regionalverband|Anlage/);
  });

  it("filtert nach Familie, Bundesland, Tarifgebiet, Träger, Anlage und Regionalverband", () => {
    const liste = [
      { ...TARIFVORLAGEN_GERUESTE[0], id: "b1", geltung: { bundesland: "BY", tarifgebiet: "Sued", traeger: null, anlage: null, regionalverband: null } },
      { ...TARIFVORLAGEN_GERUESTE[1], id: "a1", geltung: { bundesland: "NW", tarifgebiet: null, traeger: "Diakonie Beispiel", anlage: "Anlage 3", regionalverband: "RWL" } },
    ];
    expect(tarifvorlagenFiltern(liste, { familie: "bdsw" }).map((x) => x.id)).toEqual(["b1"]);
    expect(tarifvorlagenFiltern(liste, { bundesland: "by" }).map((x) => x.id)).toEqual(["b1"]);
    expect(tarifvorlagenFiltern(liste, { tarifgebiet: "Sued" }).map((x) => x.id)).toEqual(["b1"]);
    expect(tarifvorlagenFiltern(liste, { traeger: "Diakonie Beispiel", anlage: "Anlage 3", regionalverband: "RWL" }).map((x) => x.id)).toEqual(["a1"]);
    expect(tarifvorlagenFiltern(liste, { bundesland: "BE" })).toEqual([]);
  });

  it("stuft unvollständiges geprueft fail-closed auf vorlaeufig und erkennt abgelaufen", () => {
    const unvollstaendig = { ...TARIFVORLAGEN_GERUESTE[0], pruefstatus: "geprueft" };
    const pr1 = pruefeTarifvorlage(unvollstaendig, { heute: HEUTE });
    expect(pr1.pruefstatus).toBe("vorlaeufig");
    expect(pr1.warnungen.join(" ")).toMatch(/fail-closed/i);

    const abgelaufen = {
      ...TARIFVORLAGEN_GERUESTE[0],
      pruefstatus: "geprueft",
      quelle: "Testquelle",
      fundstelle: "Testfundstelle",
      gueltigVon: "2025-01-01",
      gueltigBis: "2025-12-31",
      geprueftAm: "2025-02-01",
    };
    const pr2 = pruefeTarifvorlage(abgelaufen, { heute: HEUTE });
    expect(pr2.pruefstatus).toBe("abgelaufen");
    expect(pr2.wirkung).toBe("hinweis");
  });

  it("verweigert widersprüchliche/negative/NaN Zuschlagswerte", () => {
    const widerspruch = {
      ...TARIFVORLAGEN_GERUESTE[0],
      zuschlagssaetze: [{ name: "Nacht", art: "nacht", berechnungsart: "unbekannt", wert: 25, aktiv: false }],
    };
    expect(pruefeTarifvorlage(widerspruch, { heute: HEUTE }).ok).toBe(false);

    const negativ = {
      ...TARIFVORLAGEN_GERUESTE[0],
      zuschlagssaetze: [{ name: "Nacht", art: "nacht", berechnungsart: "prozent", wert: -5, aktiv: false }],
    };
    expect(pruefeTarifvorlage(negativ, { heute: HEUTE }).ok).toBe(false);

    const nanWert = {
      ...TARIFVORLAGEN_GERUESTE[0],
      zuschlagssaetze: [{ name: "Nacht", art: "nacht", berechnungsart: "festbetrag_je_std", wert: Number.NaN, aktiv: false }],
    };
    expect(pruefeTarifvorlage(nanWert, { heute: HEUTE }).ok).toBe(false);

    const aktivOhneWert = {
      ...TARIFVORLAGEN_GERUESTE[0],
      zuschlagssaetze: [{ name: "Nacht", art: "nacht", berechnungsart: "prozent", wert: null, aktiv: true }],
    };
    expect(pruefeTarifvorlage(aktivOhneWert, { heute: HEUTE }).ok).toBe(false);

    const falscherStand = { ...TARIFVORLAGEN_GERUESTE[0], stand: "2026-02-31" };
    expect(pruefeTarifvorlage(falscherStand, { heute: HEUTE }).ok).toBe(false);
  });
});

describe("W6 ArbZG-Untergrenzen, Diff-Vorschau & Monatsabschluss-Schutz", () => {
  it("verweigert Unterschreitung der ArbZG §§ 3–5 Untergrenzen", () => {
    expect(ARBZG_UNTERGRENZE).toMatchObject({
      ruhezeitMinStunden: 11,
      maxTagesstundenMitAusgleich: 10,
      ausgleichWochenMax: 24,
      pauseAb6hMin: 30,
      pauseAb9hMin: 45,
    });
    const m = mandantBasis();
    const faelle = [
      { ...TARIFVORLAGEN_GERUESTE[0], einstellungenVorlage: { ...TARIFVORLAGEN_GERUESTE[0].einstellungenVorlage, ruhezeit: 10 } },
      { ...TARIFVORLAGEN_GERUESTE[0], einstellungenVorlage: { ...TARIFVORLAGEN_GERUESTE[0].einstellungenVorlage, maxTagesstunden: 11 } },
      { ...TARIFVORLAGEN_GERUESTE[0], einstellungenVorlage: { ...TARIFVORLAGEN_GERUESTE[0].einstellungenVorlage, ausgleichWochen: 26 } },
      { ...TARIFVORLAGEN_GERUESTE[0], einstellungenVorlage: { ...TARIFVORLAGEN_GERUESTE[0].einstellungenVorlage, maxTagesstunden: 10, ausgleichWochen: 0 } },
      { ...TARIFVORLAGEN_GERUESTE[0], einstellungenVorlage: { ...TARIFVORLAGEN_GERUESTE[0].einstellungenVorlage, maxTagesstunden: 10, ausgleichWochen: 0.5 } },
      { ...TARIFVORLAGEN_GERUESTE[0], pausenVorlage: { ab6h: 25, ab9h: 45 } },
      { ...TARIFVORLAGEN_GERUESTE[0], pausenVorlage: { ab6h: 30, ab9h: 40 } },
    ];
    for (const v of faelle) {
      const erg = tarifvorlageAnwendenVorschau(m, v, { heute: HEUTE, wirksamAb: "2027-01-01" });
      expect(erg.ok).toBe(false);
      expect(erg.code).toBe("ARBZG_UNTERGRENZE");
      expect(erg.arbzgVerstoesse.length).toBeGreaterThan(0);
    }
  });

  it("schützt abgeschlossene Monate vor rückwirkender Änderung", () => {
    const m = mandantBasis({
      monatsabschluss: {
        "2026-11": { abgeschlossen: true, am: "2026-12-01T10:00:00.000Z" },
      },
    });
    const rueck = tarifvorlageAnwendenVorschau(m, TARIFVORLAGEN_GERUESTE[0], { heute: HEUTE, wirksamAb: "2026-11-15" });
    expect(rueck.ok).toBe(false);
    expect(rueck.code).toBe("MONAT_ABGESCHLOSSEN");

    const nochFrueher = tarifvorlageAnwendenVorschau(m, TARIFVORLAGEN_GERUESTE[0], { heute: HEUTE, wirksamAb: "2026-10-01" });
    expect(nochFrueher.ok).toBe(false);
    expect(nochFrueher.code).toBe("MONAT_ABGESCHLOSSEN");

    const zukunft = tarifvorlageAnwendenVorschau(m, TARIFVORLAGEN_GERUESTE[0], { heute: HEUTE, wirksamAb: "2026-12-01" });
    expect(zukunft.ok).toBe(true);

    // Ohne Stichtag (kein wirksamAb, gueltigVon, heute): fail-closed, kein Überspringen des Monatsabschluss-Schutzes
    const ohneDatum = tarifvorlageAnwendenVorschau(m, TARIFVORLAGEN_GERUESTE[0], {});
    expect(ohneDatum.ok).toBe(false);
    expect(ohneDatum.code).toBe("DATUM_FEHLT");

    // Ungültiger Kalendertag ("2026-02-31"): fail-closed abgewiesen
    expect(tarifvorlageAnwendenVorschau(m, TARIFVORLAGEN_GERUESTE[0], { wirksamAb: "2026-02-31", heute: HEUTE }).code).toBe("DATUM_UNGUELTIG");
    expect(tarifvorlageAnwendenVorschau(m, TARIFVORLAGEN_GERUESTE[0], { wirksamAb: "2027-01-01", heute: "2026-02-31" }).code).toBe("DATUM_UNGUELTIG");
  });

  it("erstellt Diff-Vorschau ohne Überschreiben von null-Werten oder aktiven Bereitschaftsstufen", () => {
    const m = mandantBasis();
    const vorher = JSON.stringify(m);
    const avr = TARIFVORLAGEN_GERUESTE.find((v) => v.familie === "avr-diakonie");
    const vorschau = tarifvorlageAnwendenVorschau(m, avr, { heute: HEUTE, wirksamAb: "2027-01-01" });
    expect(vorschau.ok).toBe(true);
    expect(vorschau.ueberschreibtAktiveStufen).toBe(false);
    expect(vorschau.anwendbar).toBe(false);
    expect(vorschau.nurHinweis).toBe(true);
    expect(vorschau.geaendertAnzahl).toBe(0);
    expect(vorschau.diff.some((d) => d.bereich === "bereitschaftsVorlage" && d.aktion === "schablone")).toBe(true);
    expect(vorschau.diff.filter((d) => d.bereich === "einstellungen").every((d) => d.aktion === "uebersprungen_null")).toBe(true);
    expect(JSON.stringify(m)).toBe(vorher);
  });
});

describe("W6 Append-only SHA-256-Historie & UI", () => {
  it("erzeugt deterministische Hashes und erkennt jede Manipulation in historie[]", () => {
    const v = TARIFVORLAGEN_GERUESTE[0];
    const h1 = tarifvorlageSnapshotHash(v);
    const h2 = tarifvorlageSnapshotHash({ ...v });
    expect(h1).toBe(h2);
    expect(h1).toMatch(/^[0-9a-f]{64}$/);

    const r1 = tarifvorlageHistorieAnhaengen([], { vorlage: v, wirksamAb: "2027-01", am: "2026-12-22T10:00:00.000Z", durch: "l1", aktion: "vorschau", heute: HEUTE });
    expect(r1.ok).toBe(true);
    const r2 = tarifvorlageHistorieAnhaengen(r1.historie, { vorlage: TARIFVORLAGEN_GERUESTE[1], wirksamAb: "2027-01", am: "2026-12-22T11:00:00.000Z", durch: "l1", aktion: "vorschau", heute: HEUTE });
    expect(r2.ok).toBe(true);
    expect(r2.historie).toHaveLength(2);
    expect(pruefeTarifvorlagenHistorie(r2.historie)).toEqual({ ok: true });

    const manipuliert = [{ ...r2.historie[0], durch: "fremd" }, r2.historie[1]];
    expect(pruefeTarifvorlagenHistorie(manipuliert).ok).toBe(false);
    expect(tarifvorlageHistorieAnhaengen(manipuliert, { vorlage: v, am: "2026-12-22T12:00:00.000Z", durch: "l1" }).code).toBe("HISTORIE_UNGUELTIG");
    expect(pruefeTarifvorlagenHistorie([r2.historie[1]]).ok).toBe(false);

    // Nicht-Array-Historie: fail-closed, niemals stiller Rückfall auf []
    for (const bad of [null, undefined, {}, "historie", 42]) {
      const r = tarifvorlageHistorieAnhaengen(bad, { vorlage: v, am: "2026-12-22T12:00:00.000Z", durch: "l1" });
      expect(r.ok, String(bad)).toBe(false);
      expect(r.code, String(bad)).toBe("HISTORIE_UNGUELTIG");
    }
  });

  it("rendert BDSW-/AVR-Diakonie-Bereich in src/ansichten/tarifwerk.jsx mit Grundgerüst-Kennzeichnung", () => {
    const html = renderToStaticMarkup(h(Tarifwerk, { sitz: { mandant: mandantBasis() }, akt: { tarifwerkAnwenden() {} } }));
    expect(html).toContain("data-tarifvorlagen-gerueste");
    expect(html).toContain("BDSW Sicherheitsdienst");
    expect(html).toContain("AVR Diakonie");
    expect(html).toContain("vorläufig");
    expect(html).toContain("Grundgerüst");
    expect(html).toContain(GRUNDGERUEST_LABEL);
    expect(html).toContain("Tariffamilie filtern");
    expect(html).toContain("Bundesland filtern");
    expect(html).toContain("Tarifgebiet filtern");
    expect(html).toContain("Träger filtern");
    expect(html).toContain("Anlage filtern");
  });
});

describe("W6 Regionale Entwürfe (BDSW & AVR.DD): Provenienz, Null-Disziplin & verschärftes istGrundgeruest", () => {
  function sammelNullRegelfelder(v) {
    let n = 0;
    for (const val of Object.values(v.einstellungenVorlage)) {
      if (val === null) n += 1;
    }
    for (const val of Object.values(v.pausenVorlage)) {
      if (val === null) n += 1;
    }
    for (const z of v.zuschlagssaetze) {
      if (z.wert === null) n += 1;
    }
    for (const b of v.bereitschaftsVorlage) {
      if (b.faktor === null) n += 1;
    }
    return n;
  }

  it("hält TARIFVORLAGEN_GERUESTE unverändert bei exakt 31 null-Regelfeldern", () => {
    expect(TARIFVORLAGEN_GERUESTE).toHaveLength(2);
    const [bdsw, avr] = TARIFVORLAGEN_GERUESTE;
    expect(sammelNullRegelfelder(bdsw)).toBe(15);
    expect(sammelNullRegelfelder(avr)).toBe(16);
    expect(sammelNullRegelfelder(bdsw) + sammelNullRegelfelder(avr)).toBe(31);
  });

  it("bildet exakt die primärquellenbelegten BDSW- und AVR.DD-Entwürfe tief gefroren und fail-closed ab", () => {
    expect(TARIFVORLAGEN_REGIONAL_ENTWUERFE).toHaveLength(5);
    expect(Object.isFrozen(TARIFVORLAGEN_REGIONAL_ENTWUERFE)).toBe(true);

    const nachId = new Map(TARIFVORLAGEN_REGIONAL_ENTWUERFE.map((v) => [v.id, v]));
    expect([...nachId.keys()].sort()).toEqual([
      "avr-dd-bundesrahmen-2026",
      "bdsw-be-bb-2026",
      "bdsw-bw-2026",
      "bdsw-by-2025",
      "bdsw-nw-2025",
    ]);

    const rohText = JSON.stringify(TARIFVORLAGEN_REGIONAL_ENTWUERFE).toLowerCase();
    expect(rohText).not.toContain("wachflow");

    let belegteZuschlaegeBdswReg = 0;
    let belegteZuschlaegeBdswAusnahme = 0;
    let belegteZuschlaegeAvr = 0;
    let belegteBereitschaft = 0;
    let nachtfenster = 0;
    let nullBdsw = 0;
    let nullAvr = 0;

    for (const v of TARIFVORLAGEN_REGIONAL_ENTWUERFE) {
      expect(Object.isFrozen(v)).toBe(true);
      expect(Object.isFrozen(v.geltung)).toBe(true);
      expect(Object.isFrozen(v.einstellungenVorlage)).toBe(true);
      expect(Object.isFrozen(v.einstellungsProvenienz)).toBe(true);
      expect(Object.isFrozen(v.pausenVorlage)).toBe(true);
      expect(Object.isFrozen(v.zuschlagssaetze)).toBe(true);
      expect(Object.isFrozen(v.bereitschaftsVorlage)).toBe(true);
      expect(v.pruefstatus).toBe("vorlaeufig");
      expect(v.grundgeruest).toBe(true);
      expect(v.fundstelle).toBeNull();
      expect(v.quellenUrl).toBeNull();
      expect(v.geprueftAm).toBeNull();
      expect(istGrundgeruest(v, { heute: HEUTE })).toBe(true);

      const pr = pruefeTarifvorlage(v, { heute: HEUTE });
      expect(pr.ok, `${v.id}: ${pr.fehler.join("; ")}`).toBe(true);
      expect(pr.pruefstatus).toBe("vorlaeufig");
      expect(pr.wirkung).toBe("hinweis");
      expect(pr.grundgeruest).toBe(true);

      if (v.einstellungenVorlage.nachtVon !== null && v.einstellungenVorlage.nachtBis !== null) nachtfenster += 1;
      for (const k of ["wochenstunden", "urlaubsanspruch", "ruhezeit", "maxTagesstunden", "ausgleichWochen", "nachtschichtAbStunden", "zusatzurlaub"]) {
        expect(v.einstellungenVorlage[k], `${v.id}.${k}`).toBeNull();
      }
      expect(v.pausenVorlage).toEqual({ ab6h: null, ab9h: null });

      const ids = new Set();
      for (const z of v.zuschlagssaetze) {
        expect(Object.isFrozen(z)).toBe(true);
        expect(typeof z.id).toBe("string");
        expect(ids.has(z.id), `${v.id}: doppelte ID ${z.id}`).toBe(false);
        ids.add(z.id);
        expect(BEZUGSBASEN).toContain(z.bezugsbasis);
        expect(z.pruefstatus).toBe("vorlaeufig");
        expect(z.fundstelle).toBeNull();
        expect(z.quellenUrl).toBeNull();
        expect(z.geprueftAm).toBeNull();
        if (z.wert === null) {
          expect(z.berechnungsart).toBe("unbekannt");
          expect(z.aktiv).toBe(false);
        } else if (v.familie === "bdsw") {
          if (z.art === "ausnahme") belegteZuschlaegeBdswAusnahme += 1;
          else belegteZuschlaegeBdswReg += 1;
        } else {
          belegteZuschlaegeAvr += 1;
        }
      }
      for (const b of v.bereitschaftsVorlage) {
        expect(Object.isFrozen(b)).toBe(true);
        expect(b.pruefstatus).toBe("vorlaeufig");
        expect(b.fundstelle).toBeNull();
        expect(b.quellenUrl).toBeNull();
        expect(b.geprueftAm).toBeNull();
        if (b.faktor !== null) belegteBereitschaft += 1;
      }

      if (v.familie === "bdsw") {
        nullBdsw += sammelNullRegelfelder(v);
        const sa = v.zuschlagssaetze.find((z) => z.id === "samstag");
        expect(sa?.wert).toBeNull();
        expect(sa?.aktiv).toBe(false);
      } else {
        nullAvr += sammelNullRegelfelder(v);
      }
    }

    expect(belegteZuschlaegeBdswReg).toBe(12);
    expect(belegteZuschlaegeBdswAusnahme).toBe(1);
    expect(belegteZuschlaegeAvr).toBe(6);
    expect(belegteBereitschaft).toBe(4);
    expect(nachtfenster).toBe(5);
    expect(nullBdsw).toBe(42);
    expect(nullAvr).toBe(9);

    // Stichprobenwerte exakt gegen Delta-Bericht (inkl. Bayern-Split und null für unbestätigte Sonntagssätze)
    const bb = nachId.get("bdsw-be-bb-2026");
    expect(bb.zuschlagssaetze.map((z) => [z.id, z.wert])).toEqual([
      ["nacht", 15],
      ["sonntag", 25],
      ["feiertag", 50],
      ["samstag", null],
      ["ausnahme-veranstaltung-eg2", 10],
    ]);
    expect(bb.gueltigVon).toBe("2026-01-01");
    expect(bb.gueltigBis).toBeNull();

    const bw = nachId.get("bdsw-bw-2026");
    expect(bw.zuschlagssaetze.map((z) => [z.id, z.wert])).toEqual([
      ["nacht", 15],
      ["sonntag", 35],
      ["feiertag", 100],
      ["samstag", null],
    ]);
    expect(bw.gueltigVon).toBe("2026-01-01");
    expect(bw.gueltigBis).toBe("2027-12-31");

    const nw = nachId.get("bdsw-nw-2025");
    expect(nw.zuschlagssaetze.map((z) => [z.id, z.wert])).toEqual([
      ["nacht", 10],
      ["sonntag", 50],
      ["feiertag", 100],
      ["samstag", null],
    ]);
    expect(nw.zuschlagssaetze.find((z) => z.id === "nacht").bezugsbasis).toBe("lg1_stundenlohn");
    expect(nw.gueltigVon).toBe("2025-04-01");
    expect(nw.gueltigBis).toBe("2026-12-31");

    const by = nachId.get("bdsw-by-2025");
    expect(by.zuschlagssaetze.map((z) => [z.id, z.wert])).toEqual([
      ["nacht", 23],
      ["sonntag-tag", null],
      ["sonntag-nacht", null],
      ["feiertag-tag", 100],
      ["feiertag-nacht", 77],
      ["samstag", null],
    ]);
    expect(by.zuschlagssaetze.find((z) => z.id === "nacht").bezugsbasis).toBe("stundenlohn");
    expect(by.zuschlagssaetze.find((z) => z.id === "feiertag-nacht").kumulativMitNacht).toBe(true);

    const avr = nachId.get("avr-dd-bundesrahmen-2026");
    expect(avr.zuschlagssaetze.map((z) => [z.id, z.wert])).toEqual([
      ["nacht", 25],
      ["sonntag", 35],
      ["feiertag-werktag", 35],
      ["feiertag-sonntag", 50],
      ["samstag", 15],
      ["bereitschaftsdienst-nacht", 15],
    ]);
    expect(avr.zuschlagssaetze.find((z) => z.id === "nacht").bezugsbasis).toBe("anlage9_104pct");
    expect(avr.bereitschaftsVorlage.map((b) => [b.stufe, b.faktor])).toEqual([
      ["A", 0.15],
      ["B", 0.25],
      ["C", 0.40],
      ["D", 0.55],
    ]);
    expect(avr.entgeltrunde.wirksamAb).toBe("2026-09-01");
    expect(avr.entgeltrunde.prozent).toBe(3.0);
    expect(avr.entgeltrunde.pruefstatus).toBe("vorlaeufig");
  });

  it("verhindert ID-Kollisionen im Diff und markiert vorläufige Teilregeln als nurHinweis", () => {
    const m = mandantBasis();
    const by = TARIFVORLAGEN_REGIONAL_ENTWUERFE.find((v) => v.id === "bdsw-by-2025");
    const vBy = tarifvorlageAnwendenVorschau(m, by, { heute: HEUTE, wirksamAb: "2027-01-01" });
    expect(vBy.ok).toBe(true);
    expect(vBy.anwendbar).toBe(false);
    expect(vBy.nurHinweis).toBe(true);
    const byKeys = vBy.diff.filter((d) => d.bereich === "zuschlagssaetze").map((d) => d.feld);
    expect(new Set(byKeys).size).toBe(byKeys.length);
    expect(byKeys).toContain("zuschlag.feiertag-tag");
    expect(byKeys).toContain("zuschlag.feiertag-nacht");
    expect(byKeys).toContain("zuschlag.sonntag-tag");
    expect(byKeys).toContain("zuschlag.sonntag-nacht");
    expect(vBy.diff.filter((d) => d.bereich === "zuschlagssaetze").every((d) => d.nurHinweis === true && d.pruefstatus === "vorlaeufig")).toBe(true);

    const avr = TARIFVORLAGEN_REGIONAL_ENTWUERFE.find((v) => v.id === "avr-dd-bundesrahmen-2026");
    const vAvr = tarifvorlageAnwendenVorschau(m, avr, { heute: HEUTE, wirksamAb: "2027-01-01" });
    expect(vAvr.ok).toBe(true);
    expect(vAvr.anwendbar).toBe(false);
    expect(vAvr.ueberschreibtAktiveStufen).toBe(false);
    const avrKeys = vAvr.diff.filter((d) => d.bereich === "zuschlagssaetze").map((d) => d.feld);
    expect(new Set(avrKeys).size).toBe(avrKeys.length);
    expect(avrKeys).toContain("zuschlag.feiertag-werktag");
    expect(avrKeys).toContain("zuschlag.feiertag-sonntag");
    expect(vAvr.diff.some((d) => d.bereich === "bereitschaftsVorlage" && d.aktion === "schablone")).toBe(true);

    // Doppelte Zuschlags-ID wird als Schemafehler abgewiesen
    const doppelId = {
      ...by,
      zuschlagssaetze: [by.zuschlagssaetze[0], { ...by.zuschlagssaetze[3], id: "nacht" }],
    };
    expect(pruefeTarifvorlage(doppelId, { heute: HEUTE }).ok).toBe(false);

    // Ungültige quellenUrl auf Teilregel wird abgewiesen
    const schlechteUrl = {
      ...by,
      zuschlagssaetze: [{ ...by.zuschlagssaetze[0], quellenUrl: "http://unsicher.example" }],
    };
    expect(pruefeTarifvorlage(schlechteUrl, { heute: HEUTE }).ok).toBe(false);
  });

  it("verschärft istGrundgeruest() für null-Faktoren, Teil-pruefstatus, fehlende Pflicht-geltung und vorlaeufig", () => {
    const vollstaendigGeprueft = {
      id: "test-geprueft",
      familie: "bdsw",
      name: "Test Geprüft",
      branchen: ["sicherheit"],
      geltung: { bundesland: "BW", tarifgebiet: "Baden-Württemberg", traeger: null, anlage: null, regionalverband: null },
      version: "2026-1",
      gueltigVon: "2026-01-01",
      gueltigBis: "2027-12-31",
      stand: "2026-12-22",
      quelle: "Synthetische Testquelle",
      fundstelle: "Testvertrag § 1",
      quellenUrl: "https://example.org/test-tarif.pdf",
      pruefstatus: "geprueft",
      geprueftAm: "2026-12-22",
      grundgeruest: false,
      einstellungenVorlage: {
        wochenstunden: 40,
        urlaubsanspruch: 24,
        ruhezeit: 11,
        maxTagesstunden: 10,
        ausgleichWochen: 24,
        nachtVon: "22:00",
        nachtBis: "06:00",
        nachtschichtAbStunden: null,
        zusatzurlaub: null,
      },
      pausenVorlage: { ab6h: 30, ab9h: 45 },
      zuschlagssaetze: [
        {
          id: "nacht",
          name: "Nacht",
          art: "nacht",
          berechnungsart: "prozent",
          wert: 20,
          aktiv: true,
          quelle: "Synthetische Testquelle",
          fundstelle: "Testvertrag § 2",
          quellenUrl: "https://example.org/test-tarif.pdf",
          gueltigAb: "2026-01-01",
          gueltigBis: "2027-12-31",
          geprueftAm: "2026-12-22",
          pruefstatus: "geprueft",
        },
      ],
      bereitschaftsVorlage: [
        {
          stufe: "A",
          bezeichnung: "Stufe A",
          faktor: 0.15,
          quelle: "Synthetische Testquelle",
          fundstelle: "Testvertrag Anlage 1",
          quellenUrl: "https://example.org/test-tarif.pdf",
          gueltigAb: "2026-01-01",
          gueltigBis: "2027-12-31",
          geprueftAm: "2026-12-22",
          pruefstatus: "geprueft",
        },
      ],
      hinweise: [],
      offeneFreigaben: [],
    };
    expect(istGrundgeruest(vollstaendigGeprueft, { heute: HEUTE })).toBe(false);

    // 1. Wurzel-pruefstatus "vorlaeufig"
    expect(istGrundgeruest({ ...vollstaendigGeprueft, pruefstatus: "vorlaeufig" }, { heute: HEUTE })).toBe(true);
    // 2. Abgelaufen am Stichtag
    expect(istGrundgeruest({ ...vollstaendigGeprueft, gueltigBis: "2026-12-01" }, { heute: HEUTE })).toBe(true);
    // 3. null-Faktor in bereitschaftsVorlage
    expect(istGrundgeruest({
      ...vollstaendigGeprueft,
      bereitschaftsVorlage: [{ ...vollstaendigGeprueft.bereitschaftsVorlage[0], faktor: null }],
    }, { heute: HEUTE })).toBe(true);
    // 4. Teilregel-pruefstatus "vorlaeufig"
    expect(istGrundgeruest({
      ...vollstaendigGeprueft,
      zuschlagssaetze: [{ ...vollstaendigGeprueft.zuschlagssaetze[0], pruefstatus: "vorlaeufig" }],
    }, { heute: HEUTE })).toBe(true);
    // 5. Teilregel behauptet "geprueft", aber fundstelle fehlt (fail-closed)
    expect(istGrundgeruest({
      ...vollstaendigGeprueft,
      zuschlagssaetze: [{ ...vollstaendigGeprueft.zuschlagssaetze[0], fundstelle: null }],
    }, { heute: HEUTE })).toBe(true);
    // 6. Bereitschaftsstufe mit unvollständiger Teil-Provenienz
    expect(istGrundgeruest({
      ...vollstaendigGeprueft,
      bereitschaftsVorlage: [{ ...vollstaendigGeprueft.bereitschaftsVorlage[0], geprueftAm: null }],
    }, { heute: HEUTE })).toBe(true);
    // 7. BDSW ohne tarifgebiet / AVR Diakonie ohne regionalverband oder anlage
    expect(istGrundgeruest({
      ...vollstaendigGeprueft,
      geltung: { ...vollstaendigGeprueft.geltung, tarifgebiet: null },
    }, { heute: HEUTE })).toBe(true);
    expect(istGrundgeruest({
      ...vollstaendigGeprueft,
      familie: "avr-diakonie",
      geltung: { bundesland: null, tarifgebiet: null, traeger: null, anlage: "Anlage 8", regionalverband: null },
    }, { heute: HEUTE })).toBe(true);
    expect(istGrundgeruest({
      ...vollstaendigGeprueft,
      familie: "avr-diakonie",
      geltung: { bundesland: null, tarifgebiet: null, traeger: null, anlage: null, regionalverband: "RWL" },
    }, { heute: HEUTE })).toBe(true);
    // 8. einstellungsProvenienz mit vorläufigem Block
    expect(istGrundgeruest({
      ...vollstaendigGeprueft,
      einstellungsProvenienz: { nachtfenster: { pruefstatus: "vorlaeufig" } },
    }, { heute: HEUTE })).toBe(true);
    // 9. Vollständige Vorlage mit ausdrücklicher AVR-Geltung gilt nicht als Grundgerüst
    expect(istGrundgeruest({
      ...vollstaendigGeprueft,
      familie: "avr-diakonie",
      geltung: { bundesland: null, tarifgebiet: null, traeger: null, anlage: "Anlage 8", regionalverband: "RWL" },
    }, { heute: HEUTE })).toBe(false);
    // 10. Fehlende/nicht-Array Listen, NaN-Werte, ungültiges heute oder berechnungsart "unbekannt" -> fail-closed true
    expect(istGrundgeruest({ ...vollstaendigGeprueft, zuschlagssaetze: null }, { heute: HEUTE })).toBe(true);
    expect(istGrundgeruest({ ...vollstaendigGeprueft, bereitschaftsVorlage: null }, { heute: HEUTE })).toBe(true);
    expect(istGrundgeruest({
      ...vollstaendigGeprueft,
      einstellungenVorlage: { ...vollstaendigGeprueft.einstellungenVorlage, wochenstunden: Number.NaN },
    }, { heute: HEUTE })).toBe(true);
    expect(istGrundgeruest({
      ...vollstaendigGeprueft,
      einstellungenVorlage: { ...vollstaendigGeprueft.einstellungenVorlage, nachtVon: "25:00" },
    }, { heute: HEUTE })).toBe(true);
    expect(istGrundgeruest({
      ...vollstaendigGeprueft,
      zuschlagssaetze: [{ ...vollstaendigGeprueft.zuschlagssaetze[0], wert: Number.NaN }],
    }, { heute: HEUTE })).toBe(true);
    expect(istGrundgeruest({
      ...vollstaendigGeprueft,
      bereitschaftsVorlage: [{ ...vollstaendigGeprueft.bereitschaftsVorlage[0], faktor: Number.NaN }],
    }, { heute: HEUTE })).toBe(true);
    expect(istGrundgeruest(vollstaendigGeprueft, { heute: "2026-02-31" })).toBe(true);
  });

  it("schließt Validierungs-, Gültigkeits- und Historien-Lücken fail-closed (B-09)", () => {
    const geprueft = {
      id: "test-b09-geprueft",
      familie: "bdsw",
      name: "Synthetisch Geprüft",
      branchen: ["sicherheit"],
      geltung: { bundesland: "BW", tarifgebiet: "Testgebiet", traeger: null, anlage: null, regionalverband: null },
      version: "2026-1",
      gueltigVon: "2026-01-01",
      gueltigBis: "2026-12-31",
      stand: "2026-12-22",
      quelle: "Synthetische Testquelle",
      fundstelle: "Testvertrag § 1",
      quellenUrl: "https://example.org/test.pdf",
      pruefstatus: "geprueft",
      geprueftAm: "2026-12-22",
      grundgeruest: false,
      einstellungenVorlage: {
        wochenstunden: 40, urlaubsanspruch: 24, ruhezeit: 11, maxTagesstunden: 10, ausgleichWochen: 24,
        nachtVon: "22:00", nachtBis: "06:00", nachtschichtAbStunden: null, zusatzurlaub: null,
      },
      pausenVorlage: { ab6h: 30, ab9h: 45 },
      zuschlagssaetze: [
        {
          id: "nacht", name: "Nacht", art: "nacht", berechnungsart: "prozent", wert: 20, aktiv: true,
          quelle: "Synthetische Testquelle", fundstelle: "§ 2", quellenUrl: "https://example.org/test.pdf",
          gueltigAb: "2026-01-01", gueltigBis: "2026-12-31", geprueftAm: "2026-12-22", pruefstatus: "geprueft",
        },
      ],
      bereitschaftsVorlage: [{ stufe: "A", bezeichnung: "Stufe A", faktor: 0.2, abProzent: 0, bisProzent: 10 }],
      hinweise: [],
      offeneFreigaben: [],
    };

    // 1. pruefeTarifvorlage weist ungültiges heute, grundgeruest-Typfehler, nicht-boolean aktiv und Kollisionen ab
    expect(pruefeTarifvorlage(geprueft, { heute: "2026-02-31" }).ok).toBe(false);
    expect(pruefeTarifvorlage({ ...geprueft, grundgeruest: "false" }, { heute: HEUTE }).ok).toBe(false);
    expect(pruefeTarifvorlage({ ...geprueft, geprueftAm: "kein-datum" }, { heute: HEUTE }).ok).toBe(false);
    expect(pruefeTarifvorlage({
      ...geprueft,
      zuschlagssaetze: [{ ...geprueft.zuschlagssaetze[0], wert: null, aktiv: "true" }],
    }, { heute: HEUTE }).ok).toBe(false);
    expect(pruefeTarifvorlage({
      ...geprueft,
      zuschlagssaetze: [
        { name: "Feiertag Tag", art: "feiertag", berechnungsart: "unbekannt", wert: null, aktiv: false },
        { name: "Feiertag Nacht", art: "feiertag", berechnungsart: "unbekannt", wert: null, aktiv: false },
      ],
    }, { heute: HEUTE }).ok).toBe(false);
    expect(pruefeTarifvorlage({
      ...geprueft,
      zuschlagssaetze: [
        geprueft.zuschlagssaetze[0],
        { ...geprueft.zuschlagssaetze[0], id: " nacht " },
      ],
    }, { heute: HEUTE }).ok).toBe(false);
    expect(pruefeTarifvorlage({
      ...geprueft,
      bereitschaftsVorlage: [
        { stufe: "A", bezeichnung: "Eins", faktor: 0.2 },
        { stufe: " A ", bezeichnung: "Zwei", faktor: 0.3 },
      ],
    }, { heute: HEUTE }).ok).toBe(false);
    expect(pruefeTarifvorlage({
      ...geprueft,
      bereitschaftsVorlage: [{ stufe: "A", bezeichnung: "Falsch", faktor: 0.2, abProzent: 30, bisProzent: 10 }],
    }, { heute: HEUTE }).ok).toBe(false);

    // 2. wirksamAb außerhalb des Gültigkeitszeitraums: niemals anwendbar: true
    const m = mandantBasis();
    const nachAblauf = tarifvorlageAnwendenVorschau(m, geprueft, { heute: HEUTE, wirksamAb: "2027-01-01" });
    expect(nachAblauf.ok).toBe(true);
    expect(nachAblauf.anwendbar).toBe(false);
    expect(nachAblauf.nurHinweis).toBe(true);
    expect(nachAblauf.freigabeOffen).toBe(true);
    expect(nachAblauf.warnungen.join(" ")).toMatch(/außerhalb des Gültigkeitszeitraums/);

    // 3. Historie lehnt ungültige Daten/Vorlagen-Metadaten ab
    expect(tarifvorlageHistorieAnhaengen([], {
      vorlage: { ...geprueft, familie: "unbekannt" }, am: "2026-12-22T10:00:00.000Z", durch: "l1", heute: HEUTE,
    }).code).toBe("VORLAGE_UNGUELTIG");
    expect(tarifvorlageHistorieAnhaengen([], {
      vorlage: geprueft, am: "2026-12-22T10:00:00.000Z", durch: "l1", heute: "2026-02-31",
    }).code).toBe("DATUM_UNGUELTIG");
    expect(tarifvorlageHistorieAnhaengen([], {
      vorlage: geprueft, am: "2026-12-22T10:00:00.000Z", durch: "l1", wirksamAb: "2026-13", heute: HEUTE,
    }).code).toBe("DATUM_UNGUELTIG");
    // Manipulierter Eintrag mit leeren Pflichtfeldern (selbst bei passendem Hash) wird von pruefeTarifvorlagenHistorie abgewiesen
    const kaputt = tarifvorlageHistorieAnhaengen([], {
      vorlage: { ...geprueft, id: "x" }, am: "2026-12-22T10:00:00.000Z", durch: "l1", heute: HEUTE,
    });
    expect(kaputt.ok).toBe(true);
    expect(pruefeTarifvorlagenHistorie([{ ...kaputt.historie[0], pruefstatus: "verified" }]).ok).toBe(false);
    expect(pruefeTarifvorlagenHistorie([{ ...kaputt.historie[0], diffAnzahl: -1 }]).ok).toBe(false);

    // 4. Review-Fixes: gueltigVon/gueltigAb-Konflikt, grundgeruest-String und getrimmte z.id beim Diff
    const konflikt = { ...geprueft, gueltigVon: null, gueltigAb: "2026-01-01" };
    expect(pruefeTarifvorlage(konflikt, { heute: HEUTE }).ok).toBe(false);
    expect(istGrundgeruest(konflikt, { heute: HEUTE })).toBe(true);
    expect(tarifvorlageHistorieAnhaengen([], {
      vorlage: konflikt, am: "2026-12-22T10:00:00.000Z", durch: "l1", heute: HEUTE,
    }).eintrag.pruefstatus).toBe("vorlaeufig");
    const konflikt2 = { ...geprueft, gueltigVon: "2026-01-01", gueltigAb: "2026-02-01" };
    expect(pruefeTarifvorlage(konflikt2, { heute: HEUTE }).ok).toBe(false);
    expect(istGrundgeruest(konflikt2, { heute: HEUTE })).toBe(true);
    expect(istGrundgeruest({ ...geprueft, grundgeruest: "true" }, { heute: HEUTE })).toBe(true);
    expect(istGrundgeruest({ ...geprueft, grundgeruest: "false" }, { heute: HEUTE })).toBe(true);

    const mitWhitespaceId = {
      ...geprueft,
      zuschlagssaetze: [{ ...geprueft.zuschlagssaetze[0], id: " nacht " }],
    };
    const diffTrim = tarifvorlageAnwendenVorschau(
      mandantBasis({ zuschlaege: [{ id: "nacht", name: "Nacht", art: "nacht", berechnungsart: "prozent", wert: 20, aktiv: true }] }),
      mitWhitespaceId,
      { heute: HEUTE, wirksamAb: "2026-12-01" },
    );
    expect(diffTrim.ok).toBe(true);
    const zDiff = diffTrim.diff.find((d) => d.bereich === "zuschlagssaetze");
    expect(zDiff.feld).toBe("zuschlag.nacht");
    expect(zDiff.von?.id).toBe("nacht");
  });
});
