/* ==========================================================================
   DAS PREISMODELL — die eine Fassung

   Diese Zahlen stehen an zwei Orten: hier in stufen.js und, als
   Python-Fassung, im Erzeuger der Website. Ein Preis, den die Website
   nennt und die Abrechnung nicht einhält, ist schlimmer als ein zu hoher
   Preis. Die Prüfung hier hält deshalb nicht nur die Rechenwege fest,
   sondern auch die Zahlen selbst — wer sie ändert, muss hier vorbei und
   erinnert sich an die zweite Fassung.

   Seit der Betreiberentscheidung 03.12.2026 (P-2, P-4) stehen die Zahlen in
   der versionierten Preisquelle server/lib/preise.mjs; STUFEN und PAKETE
   zeigen die aktuelle Version 2026-12-03 (69/159/299, Enterprise 1 Paket,
   Pflege 39). Die bisherigen Werte bleiben als Version 2026-11-24 für
   Bestände ohne Versionsangabe gepinnt (unten, stufenFuer).
   ========================================================================== */

import { describe, it, expect } from "vitest";
import { STUFEN, stufeVon, stufenFuer, ZUSATZ_PLANER, KONTAKT_AB_PLANER,
  KONTAKT_AB_ZUSCHLAGSSTANDORTE, PAKETE, paketkosten, preisFuer, passendeStufe }
  from "../src/stufen.js";
import { ALTE_PREISVERSION, PREISVERSION_1219 } from "../server/lib/preise.mjs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";

describe("Die Zahlen selbst", () => {
  it("nennt fünf Stufen (2026-12-21) mit den vereinbarten Grundgebühren sowie historische Versionen", () => {
    expect(STUFEN.map((s) => [s.id, s.name, s.grund])).toEqual([
      ["basis", "Basis", 89],
      ["pro", "Business", 249],
      ["enterprise", "Enterprise", 599],
      ["corporate", "Corporate", 999],
      ["individual", "Individual", 1299],
    ]);
    expect(stufenFuer(PREISVERSION_1219).map((s) => [s.id, s.grund])).toEqual([["basis", 79], ["pro", 199], ["enterprise", 379]]);
    /* Version 2026-11-24 (Bestände ohne Versionsangabe) unverändert */
    expect(stufenFuer(ALTE_PREISVERSION).map((s) => [s.id, s.grund])).toEqual([["basis", 89], ["pro", 159], ["enterprise", 279]]);
  });

  it("hält die Kontingente fest", () => {
    expect(STUFEN.map((s) => [s.planerInklusive, s.standorteInklusive, s.paketeFrei]))
      .toEqual([[2, 1, 0], [3, 2, 0], [6, 4, 2], [10, 6, 3], [null, null, null]]);
    expect(stufenFuer(PREISVERSION_1219).map((s) => [s.planerInklusive, s.standorteInklusive, s.paketeFrei]))
      .toEqual([[2, 1, 0], [3, 2, 0], [6, 4, 2]]);
    expect(stufenFuer(ALTE_PREISVERSION).map((s) => [s.planerInklusive, s.standorteInklusive, s.paketeFrei]))
      .toEqual([[1, 1, 0], [3, 2, 0], [8, 4, 2]]);
  });

  it("hält Pauschale und Kontaktschwellen fest", () => {
    expect(ZUSATZ_PLANER).toBe(29);
    expect(KONTAKT_AB_PLANER).toBe(16);
    expect(KONTAKT_AB_ZUSCHLAGSSTANDORTE).toBeNull();
  });

  it("nennt acht aktive nicht-Pflicht-Branchenpakete (4 Z5 + 4 BE-12 Z3, Angebotspreise 2026-12-21)", () => {
    expect(PAKETE.filter((p) => !p.pflicht).map((p) => [p.id, p.aufpreis])).toEqual([
      ["sicherheit", 99], ["pflege", 49], ["klinik", 149], ["industrie", 99],
      ["ambulante_pflege", 49], ["logistik", 99], ["werk_objektschutz", 99], ["komplexe_wechselschicht", 99],
    ]);
  });

  it("gibt für eine unbekannte Kennung die kleinste Stufe zurück", () => {
    expect(stufeVon("gibtsnicht").id).toBe("basis");
  });
});

describe("Der Preis eines Betriebs", () => {
  it("ist im Kontingent die nackte Grundgebühr", () => {
    expect(preisFuer(stufeVon("basis"), 1, [25]).gesamt).toBe(89);
    expect(preisFuer(stufeVon("pro"), 3, [75, 75]).gesamt).toBe(249);
  });

  it("zählt jeden Planer über dem Kontingent einzeln", () => {
    const p = preisFuer(stufeVon("basis"), 4, [10]);
    expect(p.zusatzPlaner).toBe(2);
    expect(p.summePlaner).toBe(58);
    expect(p.gesamt).toBe(89 + 58);
  });

  it("berechnet zusätzliche Standorte über dem Kontingent flach (49 € in 2026-12-21)", () => {
    const p = preisFuer(stufeVon("basis"), 1, [30, 200]);
    expect(p.zuschlaege.posten.length).toBe(1);
    expect(p.zuschlaege.summe).toBe(49);
  });

  it("berechnet auch bei mehreren Standorten in 2026-12-19 keine Standortstaffel", () => {
    const p = preisFuer(stufenFuer(PREISVERSION_1219).find((s) => s.id === "basis"), 1, [500, 200, 60, 10]);
    expect(p.zuschlaege.summe).toBe(0);
    expect(p.gesamt).toBe(79);
  });

  it("nimmt die Zahl der Beschäftigten innerhalb der Tarifgrenze nicht in die Rechnung auf", () => {
    const klein = preisFuer(stufeVon("pro"), 2, [20, 20]);
    const gross = preisFuer(stufeVon("pro"), 2, [75, 75]);
    expect(gross.gesamt).toBe(klein.gesamt);
  });

  it("rät ab 501 aktiven Mitarbeitenden zum individuellen Angebot", () => {
    expect(preisFuer(stufeVon("corporate"), 10, [501]).kontaktEmpfohlen).toBe(true);
    expect(preisFuer(stufeVon("corporate"), 10, [500]).kontaktEmpfohlen).toBe(false);
    expect(preisFuer(stufeVon("enterprise"), 8, [50, 50]).kontaktEmpfohlen).toBe(false);
  });
});

describe("Branchenpakete", () => {
  /* Der Rechenweg gilt für Pakete im Zustand 5 (buchbar und abrechenbar,
     G9). Solange alle Module „geplant" sind, rechnet kein Paket
     (pruefungen/g9-verkauf.test.js); hier steht eine Registry, in der alle
     vier Pakete abgenommen und freigegeben sind. */
  const ABN = { datum: "2026-12-01", nachweis: "docs/x.md" };
  const LISTE = BRANCHENMODULE.map((m) => ({ ...m, status: "vorlaeufig", abnahme: ABN, ausnahmeUi: true }));
  const FREI = Object.fromEntries(["sicherheit", "pflege", "klinik", "industrie"].map((id) =>
    [id, { stufe: "buchbar", datum: "2026-12-15", von: "Betreiber", nachweis: "docs/y.md" }]));

  it("werden je Betrieb aufgeschlagen", () => {
    const p = preisFuer(stufeVon("basis"), 1, [10], ["sicherheit", "klinik"], LISTE, FREI);
    expect(p.summePakete).toBe(99 + 149);
    expect(p.gesamt).toBe(89 + 99 + 149);
  });

  it("Klinik enthält Pflege ohne Doppelberechnung (P-4)", () => {
    const p = preisFuer(stufeVon("basis"), 1, [10], ["pflege", "klinik"], LISTE, FREI);
    expect(p.summePakete).toBe(149);
    expect(p.pakete.enthalten.map((x) => x.id)).toEqual(["pflege"]);
  });

  it("sind in Enterprise zweimal frei — Specialized mit 99-€-Anrechnung (50 € Rest)", () => {
    const k = paketkosten(["industrie", "sicherheit", "klinik"], stufeVon("enterprise").paketeFrei, LISTE, FREI);
    expect(k.frei.map((p) => p.id)).toEqual(["industrie"]);
    expect(k.zahlend.map((p) => [p.id, p.angerechnet ? p.restbetrag : p.aufpreis])).toEqual([["klinik", 50], ["sicherheit", 99]]);
    expect(k.summe).toBe(50 + 99);
  });

  it("sind in Enterprise der Version 2026-11-24 zweimal frei — und zwar die teuersten", () => {
    const k = paketkosten(["industrie", "pflege", "klinik"], 2, LISTE, FREI, false, undefined, ALTE_PREISVERSION);
    expect(k.frei.map((p) => p.id)).toEqual(["klinik", "pflege"]);
    expect(k.summe).toBe(59);
  });

  it("bestrafen kein zusätzliches Paket", () => {
    /* Wer Pflege und Klinik hat und Industrie dazunimmt, darf nicht
       schlechter dastehen als vorher (2026-12-21: Klinik 149 € − 99 € Anrechnung = 50 €). */
    const zwei = paketkosten(["pflege", "klinik"], 2, LISTE, FREI).summe;
    const drei = paketkosten(["pflege", "klinik", "industrie"], 2, LISTE, FREI).summe;
    expect(zwei).toBe(50);
    expect(drei).toBeGreaterThanOrEqual(zwei);
  });

  it("zählt die Kernplattform nie mit", () => {
    expect(paketkosten(["kern"], 0).summe).toBe(0);
  });
});

describe("Die vorgeschlagene Stufe", () => {
  it("ist die kleinste, die die Planer-Zugänge ohne Aufpreis trägt", () => {
    expect(passendeStufe(1).id).toBe("basis");
    expect(passendeStufe(2).id).toBe("basis");
    expect(passendeStufe(3).id).toBe("pro");
    expect(passendeStufe(4).id).toBe("enterprise");
  });

  it("bleibt jenseits aller Standardkontingente bei Corporate", () => {
    expect(passendeStufe(99).id).toBe("corporate");
  });
});
