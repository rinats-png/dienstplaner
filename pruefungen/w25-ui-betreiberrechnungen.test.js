/* ==========================================================================
   W25-UI — Regressionstest:
   1. BetreiberRechnungen crasht nicht bei fehlendem/ungueltigem db.rechnungen,
      db.mandanten oder db.betreiber (App-#112-Befund: reduce on undefined).
   2. BranchenregelwerkeEditor: eingebettet ohne doppeltes h1, Rollenpruefung
      und strikte Demo-Schreibsperre.
   3. Demo-403-Wächter in Erklaerer, Gutachten, NachrichtenWerkstatt, FragenAnDaten.
   4. Lagebild-Einhaengung von AltplanUploadPanel ist strikt fail-closed.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { BetreiberRechnungen } from "../src/ansichten/betreiberrechnungen.jsx";
import { BranchenregelwerkeEditor } from "../src/ansichten/BranchenregelwerkeEditor.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (p) => readFileSync(path.join(WURZEL, p), "utf8");
const AKT = { setzeBetreiber: () => {}, rechnungslauf: () => {}, rechnungPDF: () => {}, rechnungWord: () => {} };

describe("BetreiberRechnungen: fehlende/ungueltige Bestandslisten", () => {
  it("rendert ohne Absturz bei leerem db, undefined/null/nicht-Array db.rechnungen und fehlendem db.mandanten/db.betreiber", () => {
    for (const db of [
      {},
      { mandanten: undefined, rechnungen: undefined, betreiber: undefined },
      { mandanten: null, rechnungen: null, betreiber: null },
      { mandanten: "ungueltig", rechnungen: "ungueltig", betreiber: null },
      { mandanten: [], rechnungen: {} },
    ]) {
      const html = renderToStaticMarkup(h(BetreiberRechnungen, { db, akt: AKT }));
      expect(html).toContain("Noch keine Rechnungen");
      expect(html).toContain("Erzeugte Rechnungen");
      expect(html).toContain("0 %");
    }
  });

  it("summiert gueltige Rechnungen weiterhin korrekt und ignoriert nicht-numerische Betraege", () => {
    const html = renderToStaticMarkup(h(BetreiberRechnungen, {
      db: {
        mandanten: [{ id: "m1", name: "Haus Alpha", status: "aktiv" }],
        rechnungen: [
          { nummer: "R-1", mandant: "Haus Alpha", zeitraum: "2026-12", personen: 10, netto: 100, steuer: 19, brutto: 119, faellig: "2027-01-15" },
          { nummer: "R-2", mandant: "Haus Beta", zeitraum: "2026-12", personen: 5, netto: 50, steuer: 9.5, brutto: "kaputt", faellig: "2027-01-15" },
        ],
        betreiber: { firma: "Test GmbH", ustId: "", iban: "", steuersatz: 19, zahlungsziel: 14, anschrift: "" },
      },
      akt: AKT,
    }));
    expect(html).toContain("R-1");
    expect(html).toContain("119");
    expect(html).toContain("19 %");
  });
});

describe("BranchenregelwerkeEditor: Einbettung, Rollen- und Demoschutz", () => {
  it("rendert eingebettet mit h2 statt zweitem h1 und sperrt fremde Rollen", () => {
    const eingebettet = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      sitz: { person: { rolle: "leitung" }, demo: true },
      eingebettet: true,
    }));
    expect(eingebettet).toContain("<h2 class=\"p0-titel\">Branchenregelwerke</h2>");
    expect(eingebettet).not.toContain("<h1"); // kollision-ok: exakter HTML-Tag-Check auf Ueberschrift im eingebetteten Modus
    expect(eingebettet).toContain("Nur-Lesen-Ansicht");

    for (const rolle of ["mitarbeiter", "subplaner", "kunde", "betreiber"]) {
      expect(renderToStaticMarkup(h(BranchenregelwerkeEditor, {
        sitz: { person: { rolle } },
        eingebettet: true,
      })), rolle).toBe("");
    }
    expect(renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      sitz: { person: { rolle: "betriebsrat" } },
      eingebettet: true,
    }))).toContain("Nur-Lesen-Ansicht");
  });
});

describe("Demo-403-Waechter & fail-closed AltplanUploadPanel-Mount", () => {
  it("Erklaerer, Gutachten, NachrichtenWerkstatt und FragenAnDaten ueberspringen Statusabfragen im Demo-Modus", () => {
    for (const [datei, fn] of [
      ["src/ansichten/intelligence/Erklaerer.jsx", "istDemoErklaerer"],
      ["src/ansichten/intelligence/Gutachten.jsx", "istDemoGutachten"],
      ["src/ansichten/intelligence/NachrichtenWerkstatt.jsx", "istDemoWerkstatt"],
      ["src/ansichten/intelligence/FragenAnDaten.jsx", "istDemoFragen"],
    ]) {
      const q = lies(datei);
      expect(q, datei).toContain(`if (${fn}()) return`);
      expect(q, datei).toContain("zugangsdaten()?.demo === true");
    }
  });

  it("Lagebild haengt AltplanUploadPanel fail-closed und ohne Demo-/Rollen-403 direkt neben AltplanVorschau ein", () => {
    const q = lies("src/ansichten/lagebild.jsx");
    expect(q).toContain("<AltplanVorschau sitz={sitz} />");
    expect(q).toContain("<AltplanUploadPanel initialStatus={altplanUploadStatus}");
    expect(q).toContain("d.lokalBereit === true || d.bereit === true");
    expect(q).toContain("zugangsdaten()?.demo === true");
    expect(q).toContain('["leitung", "planer"].includes(sitz.person.rolle)');
  });
});
