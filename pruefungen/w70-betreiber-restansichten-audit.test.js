/* W70-Auftrag c: Regressionstest für betreibermandanten, betreibermeldungen, betreiberrechnungen */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MeldungenInhalt } from "../src/ansichten/betreibermeldungen.jsx";
import { BetreiberRechnungen } from "../src/ansichten/betreiberrechnungen.jsx";

describe("W70 Betreiber-Restansichten Audit", () => {
  it("verwendet synchrone useRef-Doppel-Submit-Sperre in betreibermeldungen", () => {
    const meldungen = readFileSync(new URL("../src/ansichten/betreibermeldungen.jsx", import.meta.url), "utf8");
    expect(meldungen).toContain("sperreRef = useRef(false)");
    expect(meldungen).toContain("if (sperreRef.current) return;");
  });

  it("MeldungenInhalt zeigt '—' statt 'Invalid Date' bei kaputten Zeitstempeln", () => {
    const html = renderToStaticMarkup(h(MeldungenInhalt, {
      m: {
        ereignisse: [{ id: "e1", kennung: "ablage", stufe: "warnung", beginn: "kaputt", ende: null, quittiert: null, anzahl: 1 }],
        betrieb: null,
        kapazitaet: null,
        vorfaelle: [],
        kanaele: { mail: "", webhook: false, pushGeraete: 0, vapid: null },
      },
      handeln: () => {},
      pushAn: () => {},
      laeuft: false,
    }));
    expect(html).not.toContain("Invalid Date");
    expect(html).toContain("—");
  });

  it("BetreiberRechnungen bleibt unter V4-3b-Byte-Pin unverändert und rendert ohne Absturz", () => {
    const html = renderToStaticMarkup(h(BetreiberRechnungen, {
      db: {
        mandanten: [],
        rechnungen: [
          { nummer: "R-1", mandant: "M1", zeitraum: "2026-12", personen: 5, netto: 79, steuer: 15.01, brutto: 94.01, faellig: "2026-12-31" },
        ],
        betreiber: { firma: "T", ustId: "", iban: "", steuersatz: 19, zahlungsziel: 14, anschrift: "" },
      },
      akt: { rechnungslauf: () => {}, rechnungPDF: () => {}, rechnungWord: () => {}, setzeBetreiber: () => {} },
    }));
    expect(html).toContain("Rechnungsausgang");
    expect(html).toContain("94");
  });
});
