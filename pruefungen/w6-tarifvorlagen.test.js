/* ==========================================================================
   W6 — Tarifvorlagen-Gerüste (BDSW, AVR Diakonie), ArbZG-Schranken,
        Monatsabschluss-Schutz, SHA-256-Historie & UI-Vorschau
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  TARIF_FAMILIEN,
  ARBZG_UNTERGRENZE,
  GRUNDGERUEST_LABEL,
  TARIFVORLAGEN_GERUESTE,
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
