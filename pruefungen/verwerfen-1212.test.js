/* Blätter mit getippten Eingaben: Escape und Hintergrundklick fragen erst „Eingaben verwerfen?“.
   Ohne DOM geprüft: die Merk-Regel, das Markup unberührter Blätter und die Verdrahtung im Quelltext. */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { verwerfMerker } from "../src/ui/dialogfokus.js";
import { Sheet } from "../src/ui/leisten.jsx";
import { VerwerfFrage } from "../src/ansichten/fenster.jsx";

const SRC = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

describe("Eingaben verwerfen", () => {
  it("unberührt wird nicht gefragt, nach einer Eingabe schon, nach dem Zurücksetzen wieder nicht", () => {
    const m = verwerfMerker();
    expect(m.fragt()).toBe(false);
    m.merke();
    expect(m.fragt()).toBe(true);
    m.zuruecksetzen();
    expect(m.fragt()).toBe(false);
  });

  it("sofort speicherndes Blatt (Personalakte): nur Entwurfsfelder lösen die Rückfrage aus", () => {
    const ziel = (entwurf) => ({ target: { closest: (s) => (entwurf && s === "[data-entwurf]" ? {} : null) } });
    const m = verwerfMerker(true);
    m.merke(ziel(false));
    expect(m.fragt()).toBe(false);
    m.merke(ziel(true));
    expect(m.fragt()).toBe(true);
    const akte = SRC("ansichten/personalakte.jsx");
    expect(akte).toContain("width={800} sofort\n");
    expect(akte.match(/data-entwurf=""/g)).toHaveLength(4);   // Eintritt, Abwesenheit, Versetzung, Wiedereintritt
  });

  it("die Rückfrage ist ein Dialog mit beiden Wegen; ein unberührtes Blatt zeigt sie nicht", () => {
    const frage = renderToStaticMarkup(h(VerwerfFrage, { onWeiter() {}, onVerwerfen() {} }));
    expect(frage).toContain('role="dialog" aria-modal="true" aria-label="Eingaben verwerfen?"');
    expect(frage).toContain(">Weiter bearbeiten</button>");
    expect(frage).toContain(">Verwerfen</button>");
    const blatt = renderToStaticMarkup(h(Sheet, { open: true, onClose() {}, titel: "Tag" }, h("input")));
    expect(blatt).not.toContain("Eingaben verwerfen?");
    expect(blatt).toContain(">Fertig</button>");
  });

  it("Blatt: Escape und Hintergrund gehen über den Schutz, „Fertig“ schließt unmittelbar", () => {
    const blatt = SRC("ui/leisten.jsx");
    expect(blatt).toContain("schliessen.current = nurKnopf ? () => {} : schutz.schliessen;");
    expect(blatt).toContain('className="sheet-back" onClick={nurKnopf ? undefined : schutz.schliessen}');
    expect(blatt).toContain("onChange={schutz.merke}");
    expect(blatt).toContain('schliessLabel = "Fertig"');
    expect(blatt).toContain("onClick={onClose}>{schliessLabel}</Btn>");
  });

  it("Telefon: „Frei beantragen“ ist geschützt; nach dem Absenden fragt die Krankmeldung nicht", () => {
    expect(SRC("ansichten/mobil.jsx")).toContain('titel="Frei beantragen" schutz>');
    expect(SRC("ansichten/krankmeldung.jsx")).toContain("erledigt={schritt > 2}");
  });
});
