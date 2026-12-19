/* ==========================================================================
   W69-P4-VERTRAGSFLUSS-AUDIT — Regressionstests für echte Restfehler und
   Randfälle im Vertrags-, Selbstbuchungs-, Kündigungs-, Aufbewahrungs-
   und Zahlungsstatusfluss.
   ========================================================================== */
// zeit-ok: feste Stichtage und synthetische Testdaten.
import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { FREIGEGEBENER_STAND } from "../server/lib/einwilligung.mjs";
import { LOESCHWIRKUNG_FREIGEGEBEN } from "../server/lib/regelregister.mjs";
import { GENEHMIGT_DURCH_ZEITABLAUF } from "../server/lib/klaerungsbericht.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { FREIGEGEBENE_UNTERLAGEN } from "../server/lib/vertragsannahme.mjs";
import { aufbewahrungFehler, minusMonate, bestaetigungenFaellig, kalenderTagGueltig } from "../server/lib/aufbewahrung.mjs";
import { paketKuendigungEintragGueltig, paketGekuendigtZum } from "../server/lib/paketstand.mjs";
import { rechtstexteStandPruefen } from "../server/lib/registrierung-bereit.mjs";
import { testrechnungHtmlErzeugen, testrechnungPositionenNormalisieren, testrechnungSummenBerechnen } from "../server/lib/testrechnung-html.mjs";
import { rechnungValidieren } from "../server/funktionen/zahlungsstatus.mjs";
import { SelbstbuchungKarte } from "../src/ansichten/lohnfreigabe-freigaben.jsx";

describe("W69-P4: Go-Live-Sperren bleiben geschlossen", () => {
  it("alle zentralen Freigabeschalter stehen auf geschlossen", () => {
    expect(FREIGEGEBENER_STAND).toBeNull();
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(GENEHMIGT_DURCH_ZEITABLAUF).toBe(false);
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(FREIGEGEBENE_UNTERLAGEN).toBeNull();
  });
});

describe("W69-P4: SelbstbuchungKarte — Rücknahme vs. Wiederbuchung", () => {
  const basisDaten = (monat, zum, bis) => ({
    hinweis: "Entwurf",
    stand: {
      monat,
      tarif: "Basis",
      intelligence: null,
      pakete: ["pflege"],
      paketKuendigungen: { pflege: { bis, zum, von: "Leitung", datum: `${bis}-15` } },
    },
    optionen: [{
      bereich: "paket",
      zu: "pflege",
      aktion: "buchen",
      name: "Branchenpaket Pflege buchen",
      ab: "2027-02",
      preisAlt: 69,
      preisNeu: 108,
    }],
    historie: [],
  });

  it("vorgemerkte Kündigung (zum > stand.monat) zeigt „Kündigung zurücknehmen“", () => {
    const html = renderToStaticMarkup(h(SelbstbuchungKarte, { vorgabe: basisDaten("2026-12", "2027-01", "2026-12") }));
    expect(html).toContain("Kündigung zurücknehmen");
  });

  it("bereits wirksame Kündigung (zum <= stand.monat) zeigt „Preis prüfen“ statt „Kündigung zurücknehmen“", () => {
    const html = renderToStaticMarkup(h(SelbstbuchungKarte, { vorgabe: basisDaten("2027-01", "2027-01", "2026-12") }));
    expect(html).toContain("Preis prüfen");
    expect(html).not.toContain("Kündigung zurücknehmen");
  });
});

describe("W69-P4: testrechnung-html & zahlungsstatus Parität / Escaping", () => {
  it("Prototyp-Schlüssel in status/anbieter/mahnstatus liefern kein [native code]", () => {
    const html = testrechnungHtmlErzeugen({
      istTestrechnung: true,
      rechnungsNummer: "TR-PROTO-1",
      mandantId: "m1",
      status: "constructor",
      anbieter: "toString",
      mahnstatus: "constructor",
      letzteRuecklastschrift: { datum: "2026-12-19", grundcode: "AC01", mahnstatus: "toString", hinweis: "Test" },
      positionen: [{ text: "Basis", betragEuro: 79 }],
    });
    expect(html).not.toContain("[native code]");
    expect(html).not.toContain("function Object");
    expect(html).toContain("constructor");
    expect(html).toContain("toString");
  });

  it("XSS-Payloads werden in allen Feldern escaped", () => {
    const xss = `<script>alert("x")</script>`;
    const html = testrechnungHtmlErzeugen({
      istTestrechnung: true,
      rechnungsNummer: `RE-${xss}`,
      mandantName: xss,
      mandantAnschrift: `Zeile 1\n${xss}`,
      rabattText: xss,
      letzteRuecklastschrift: { datum: "2026-12-19", grundcode: "AC04", mahnstatus: "hinweis_entwurf", hinweis: xss },
      positionen: [{ text: xss, betragEuro: 79, hinweise: [xss] }],
    });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(html).toContain("TESTRECHNUNG — KEINE ZAHLUNGSFORDERUNG");
  });

  it("Klinik inkl. Pflege vermeidet Doppelberechnung unabhängig von der Reihenfolge", () => {
    const pos = testrechnungPositionenNormalisieren([
      { text: "Branchenpaket Pflege", paketId: "pflege", betragEuro: 39 },
      { text: "Branchenpaket Klinik", paketId: "klinik", betragEuro: 129 },
    ]);
    const pflege = pos.find((p) => p.paketId === "pflege");
    expect(pflege.betragEuro).toBe(0);
    expect(pflege.inklusiv).toBe(true);
    const summen = testrechnungSummenBerechnen({ positionen: pos, steuersatz: 19 });
    expect(summen.nettoEuro).toBe(129);
  });

  it("rechnungValidieren weist Fälligkeitsdatum vor Rechnungsdatum ab und hält Summen-Parität", () => {
    const bad = rechnungValidieren({
      mandantId: "m1",
      datum: "2026-12-19",
      faelligAm: "2026-12-18",
      positionen: [{ text: "Basis", betragEuro: 79 }],
    }, { jetztIso: "2026-12-19T10:00:00.000Z" });
    expect(bad.ok).toBe(false);
    expect(bad.fehler).toMatch(/vor dem Rechnungsdatum/);

    const ok = rechnungValidieren({
      mandantId: "m1",
      datum: "2026-12-19",
      faelligAm: "2026-12-19",
      istTestrechnung: true,
      rabattBetragEuro: 10,
      positionen: [
        { text: "Branchenpaket Klinik", paketId: "klinik", betragEuro: 129 },
        { text: "Branchenpaket Pflege", paketId: "pflege", betragEuro: 39 },
      ],
    }, { jetztIso: "2026-12-19T10:00:00.000Z" });
    expect(ok.ok).toBe(true);
    expect(ok.rechnung.zwischensummeEuro).toBe(129);
    expect(ok.rechnung.nettoEuro).toBe(119);
    expect(ok.rechnung.steuerEuro).toBe(22.61);
    expect(ok.rechnung.bruttoEuro).toBe(141.61);
  });
});

describe("W69-P4: Aufbewahrung / A32 / Schaltjahr / Monatsende", () => {
  it("aufbewahrungFehler prüft zuletztGeraeumt kalendarisch statt nur per Regex", () => {
    expect(kalenderTagGueltig("2024-02-29")).toBe(true);
    expect(kalenderTagGueltig("2025-02-29")).toBe(false);
    expect(aufbewahrungFehler({ zuletztGeraeumt: "2024-02-29" })).toBeNull();
    expect(aufbewahrungFehler({ zuletztGeraeumt: "2025-02-29" })).not.toBeNull();
    expect(aufbewahrungFehler({ zuletztGeraeumt: "2026-13-45" })).not.toBeNull();
  });

  it("minusMonate kappt Schaltjahr- und Monatsendgrenzen exakt", () => {
    expect(minusMonate("2024-03-31", 1)).toBe("2024-02-29");
    expect(minusMonate("2025-03-31", 1)).toBe("2025-02-28");
    expect(minusMonate("2024-02-29", 12)).toBe("2023-02-28");
    expect(minusMonate("2024-02-29", 48)).toBe("2020-02-29");
    expect(minusMonate("2026-01-31", 1)).toBe("2025-12-31");
  });

  it("bestaetigungenFaellig ist fail-closed bei ungültigem Schaltjahr/Nachsatz", () => {
    const m = {
      aufbewahrung: { plandatenMonate: 24 },
      bestaetigungen: [
        { zeit: "2022-02-27T10:00:00.000Z" },
        { zeit: "2022-02-28T10:00:00.000Z" },
        { datum: "2021-01-01abc" },
      ],
    };
    expect(bestaetigungenFaellig(m, "2024-02-29")).toBe(1);
    expect(bestaetigungenFaellig(m, "2025-02-29")).toBe(0);
    expect(bestaetigungenFaellig(m, "2024-02-29xyz")).toBe(0);
  });

  it("paketKuendigungen am Monatsende (31.12.) wirkt exakt ab Folgemonat (01.01.)", () => {
    const e = { bis: "2026-12", zum: "2027-01", von: "Leitung", datum: "2026-12-31" };
    expect(paketKuendigungEintragGueltig(e)).toBe(true);
    const m = { pakete: ["pflege"], preisgestaltung: { paketKuendigungen: { pflege: e } } };
    expect(paketGekuendigtZum(m, "pflege", "2026-12-31")).toBe(false);
    expect(paketGekuendigtZum(m, "pflege", "2027-01-01")).toBe(true);
  });
});

describe("W69-P4: rechtstexteStandPruefen", () => {
  const sha8 = (texte) => {
    const hash = createHash("sha256");
    for (const t of texte) hash.update(t.text);
    return hash.digest("hex").slice(0, 8);
  };

  it("weist null, Standabweichung, Entwurf, Platzhalter und Prüfsummen-Drift ab", () => {
    const texte = [{ id: "agb", text: "Finaler Text." }, { id: "datenschutz", text: "Finale Erklärung." }];
    const summe = sha8(texte);
    const stand = `R9-${summe}`;

    expect(rechtstexteStandPruefen(null, { erwarteterStand: stand, erwartetePruefsumme: summe, texte }).ok).toBe(false);
    expect(rechtstexteStandPruefen("R9-00000000", { erwarteterStand: stand, erwartetePruefsumme: summe, texte }).ok).toBe(false);
    expect(rechtstexteStandPruefen(stand, { erwarteterStand: stand, erwartetePruefsumme: "deadbeef", texte }).ok).toBe(false);

    const mitEntwurf = [{ id: "agb", text: "Status: ENTWURF" }, { id: "datenschutz", text: "Ok" }];
    expect(rechtstexteStandPruefen(stand, { erwarteterStand: stand, erwartetePruefsumme: sha8(mitEntwurf), texte: mitEntwurf }).ok).toBe(false);

    const mitPlatz = [{ id: "agb", text: "Ok" }, { id: "datenschutz", text: "[ZU_KLAEREN: B-01]" }];
    expect(rechtstexteStandPruefen(stand, { erwarteterStand: stand, erwartetePruefsumme: sha8(mitPlatz), texte: mitPlatz }).ok).toBe(false);

    expect(rechtstexteStandPruefen(stand, { erwarteterStand: stand, erwartetePruefsumme: summe, texte })).toEqual({ ok: true, grund: null });
  });
});
