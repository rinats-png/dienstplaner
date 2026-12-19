/* ==========================================================================
   W69-A11Y-DIALOGE-UND-TASTATUR: Gezielte Tastatur-/A11y-Vertrags- und
   Render-Prüfungen für die 7 neuen P1–P3/QA-Oberflächen (WCAG 2.1 AA).
   Rein deterministisch: kein Browser, kein Netz.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BetreiberGrosskunden } from "../src/ansichten/betreibergrosskunden.jsx";
import { BetreiberRabatte } from "../src/ansichten/betreiberrabatte.jsx";
import { Einrichtungszugriff } from "../src/ansichten/einrichtungszugriff.jsx";
import { ZahlungsstatusKarte } from "../src/komponenten/zahlungsstatus-karte.jsx";
import { TarifwechselKarte } from "../src/komponenten/tarifwechsel-karte.jsx";
import { QaTestausgangKarte } from "../src/komponenten/qa-testausgang-karte.jsx";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("W69 A11y & Tastatur: Dialoge, Escape & Fokusführung", () => {
  it("betreibergrosskunden.jsx: DruckModal nutzt aria-labelledby, Escape, initialen Fokus & Fokus-Rückgabe", () => {
    const q = lies("src/ansichten/betreibergrosskunden.jsx");
    expect(q).toContain('role="dialog"');
    expect(q).toContain('aria-modal="true"');
    expect(q).toContain("aria-labelledby={titelId}");
    expect(q).toContain('id={titelId}');
    expect(q).toContain('if (e.key === "Escape") onSchliessen();');
    expect(q).toContain("vorherRef.current = document.activeElement;");
    expect(q).toContain('button[data-modal-schliessen="1"]');
    expect(q).toContain("vorherRef.current.focus()");
    expect(q).toContain('aria-label="Position aus Preisliste wählen"');
  });

  it("zahlungsstatus-karte.jsx: Rücklastschrift-Bereich hat Escape, role=region, aria-expanded & Fokus-Rückgabe", () => {
    const q = lies("src/komponenten/zahlungsstatus-karte.jsx");
    expect(q).toContain('role="region"');
    expect(q).toContain("aria-label={`Rücklastschrift erfassen für ${r.rechnungsNummer}`}");
    expect(q).toContain("aria-expanded={rlOffenId === r.id}");
    expect(q).toContain('if (e.key === "Escape")');
    expect(q).toContain("rlSchliessen()");
    expect(q).toContain("rlAusloeserRef.current");
    expect(q).toContain('role="status" aria-live="polite"');
  });

  it("Live-Regionen (role=status + aria-live=polite), scope=col & Scrollbereich in den übrigen Ansichten", () => {
    const rab = lies("src/ansichten/betreiberrabatte.jsx");
    expect(rab).toContain('role="status" aria-live="polite"');
    expect(rab).toContain('role="alert"');

    const ez = lies("src/ansichten/einrichtungszugriff.jsx");
    expect(ez).toContain('role="status" aria-live="polite"');
    expect(ez).toContain('role="alert"');
    expect(ez.match(/<Scrollbereich /g)).toHaveLength(4);
    const ezTh = ez.match(/<th\b[^>]*>/g) || [];
    expect(ezTh.length).toBeGreaterThanOrEqual(20);
    for (const th of ezTh) expect(th).toContain('scope="col"');

    const qa = lies("src/komponenten/qa-testausgang-karte.jsx");
    expect(qa).toContain('role="status"');
    expect(qa).toContain('aria-live="polite"');
    expect(qa).toContain("<Scrollbereich ");
    const qaTh = qa.match(/<th\b[^>]*>/g) || [];
    expect(qaTh).toHaveLength(5);
    for (const th of qaTh) expect(th).toContain('scope="col"');

    const tw = lies("src/komponenten/tarifwechsel-karte.jsx");
    expect(tw).toContain('role="progressbar"');
    expect(tw).toContain("aria-valuetext=");
    expect(tw).toContain('role="status" aria-live="polite"');
  });

  it("kundenkonditionen-karte.jsx bleibt lesend, ohne unbeschriftete Eingaben oder Dialoge", () => {
    const q = lies("src/komponenten/kundenkonditionen-karte.jsx");
    expect(q).not.toMatch(/<(input|select|textarea|button)\b/i);
    expect(q).toContain("c15-rab-card-kunde");
  });
});

describe("W69 A11y & Mobil-Struktur: SSR-Render der Oberflächen", () => {
  it("QaTestausgangKarte rendert Gruppe, aria-pressed, scope=col und Scrollbereich", () => {
    const html = renderToStaticMarkup(h(QaTestausgangKarte, {
      initialState: {
        sichtbar: true,
        filter: "alle",
        maxEintraege: 200,
        eintraege: [
          { id: "e1", zeitpunkt: "2026-12-19T12:00:00Z", art: "mail", empfaenger: "test@example.invalid", betreff: "Testmail", raum: "global" },
        ],
      },
    }));
    expect(html).toContain("c15-qa-karte");
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="Ereignisart filtern"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('class="scrollbereich"');
    expect(html.match(/<th scope="col"/g)).toHaveLength(5);
  });

  it("TarifwechselKarte rendert progressbar, aria-live und responsive Grid-Klassen", () => {
    const html = renderToStaticMarkup(h(TarifwechselKarte, {
      mandant: { id: "m1", tarif: "basis" },
      kennzahlen: { aktiveMitarbeiter: 10, standorte: 1, planer: 1 },
      stichtag: "2026-12-19",
    }));
    expect(html).toContain("c15-tw-karte");
    expect(html).toContain("c15-tw-grid-ausl");
    expect(html).toContain("c15-tw-grid-jahr");
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
  });

  it("BetreiberGrosskunden, BetreiberRabatte, Einrichtungszugriff & ZahlungsstatusKarte rendern sauber", () => {
    const gk = renderToStaticMarkup(h(BetreiberGrosskunden));
    expect(gk).toContain("c15-gk-seite");
    expect(gk).toContain("c15-gk-seg-wrap");
    expect(gk).toContain('role="tablist"');

    const rab = renderToStaticMarkup(h(BetreiberRabatte, { db: { mandanten: [] } }));
    expect(rab).toContain("c15-rab-seite");
    expect(rab).toContain('aria-label="Mandant filtern"');

    const ezB = renderToStaticMarkup(h(Einrichtungszugriff, { modus: "betreiber", db: { mandanten: [] } }));
    expect(ezB).toContain("c15-einr-seite");
    expect(ezB).toContain("c15-einr-schritte");
    expect(ezB).toContain("c15-einr-anfrage-grid");

    const ezK = renderToStaticMarkup(h(Einrichtungszugriff, { modus: "kunde", sitz: { mandant: { name: "Testbetrieb" } } }));
    expect(ezK).toContain("Einrichtung &amp; Freigabe");

    const zahl = renderToStaticMarkup(h(ZahlungsstatusKarte, { modus: "betreiber", mandanten: [] }));
    expect(zahl).toContain("c15-zahl-karte");
    expect(zahl).toContain('aria-label="Zahlungsstatus filtern"');
  });
});
