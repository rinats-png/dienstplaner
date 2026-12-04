/* ==========================================================================
   W67 R13 (WP-I9, PR-C Rest): Weg „eigenen Plan trotzdem übernehmen“
   (docs/intelligence/PLAN-WARNEN-VORGABEN-PLANVORSCHLAG.md Abschn. 4.3 und
   „Eigenen Plan trotzdem übernehmen“: jederzeit möglich, auch gegen das
   Gutachten; offene Befunde über die Sammelbestätigung, Grund freiwillig).
   Gebaut ist der Weg schon: „Alle ablehnen“ lässt den Plan unverändert, das
   Speichern und Freigeben läuft über die Bestätigungsfrage mit
   Sammelbestätigung (src/App.jsx, Bestaetigungsfrage, gesammelt).
   Es fehlte, dass die Fläche diesen Weg nennt. Keine neue Komponente, nur Text.
   ========================================================================== */
// zeit-ok: reine Darstellung, keine Uhr
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { PlanerVerbessernAnsicht, VERBESSERN_TEXTE } from "../src/komponenten/planer-verbessern.jsx";

const LISTE = { id: "vl-test", zaehler: "", grenze: false, zeilen: [{ index: 0, datum: "2026-12-07", dienstName: "Frühdienst", vonName: "Testperson Amsel",
  nachName: "Testperson Birke", grundText: "Folge zu lang", wirkung: [] }] };
const html = (p) => renderToStaticMarkup(h(PlanerVerbessernAnsicht, { ym: "2026-12", offen: true, ...p }));
const absatz = (t) => renderToStaticMarkup(h("p", null, t));

describe("W67 R13: „eigenen Plan trotzdem übernehmen“ in der Fläche „Plan verbessern“", () => {
  it("der Text nennt den Weg: ablehnen, wie gewohnt freigeben, offene Befunde gesammelt bestätigen, Grund freiwillig, Freigabe immer möglich", () => {
    expect(VERBESSERN_TEXTE.trotzdem).toBe("Eigenen Plan trotzdem übernehmen: „Alle ablehnen“ wählen und den Plan wie gewohnt freigeben. "
      + "Offene Befunde bestätigen Sie dort im Warndialog, auf Wunsch gesammelt; ein Grund ist freiwillig. Die Freigabe ist immer möglich.");
  });
  it("steht bei einer Änderungsliste direkt unter dem Hinweis zur Ablehnung", () => {
    expect(html({ liste: LISTE })).toContain(absatz(VERBESSERN_TEXTE.ablehnenHinweis) + absatz(VERBESSERN_TEXTE.trotzdem));
  });
  it("nur ein Absatz in der Darstellung, kein zusätzlicher Knopf (Zahl der Knöpfe bei einer Liste unverändert 8)", () => {
    const quelle = readFileSync(new URL("../src/komponenten/planer-verbessern.jsx", import.meta.url), "utf8");
    expect((quelle.match(/<p>\{T\.trotzdem\}<\/p>/g) || []).length).toBe(1);
    /* 8 = Ein-/Ausblenden, Begutachten, Alle, Keine, eine Auswahl, Prüfen, Ablehnen, Verwerfen (Stand vor W67, gezählt). */
    expect((html({ liste: LISTE }).match(/<button/g) || []).length).toBe(8);
  });
});
