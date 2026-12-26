/* ==========================================================================
   W69-MODULE-UI-HAERTUNG: Gezielte UI-Robustheits- & A11y-Tests für
   src/module/ (außerhalb der 13 SHA-256-gepinnten *.jsx-Basisdateien).
   Rein deterministisch: kein Browser, kein Netz.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { statusZeile, meldungZeile } from "../src/module/modul-pflege.js";
import { BereichsArchivAnsicht, BereichsArchivVierAugen } from "../src/module/bereichsplan-archiv.js";
import { MODUL_STIL } from "../src/module/stil.js";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("W69 Branchenmodule: A11y, Live-Regionen & Doppel-Submit-Schutz", () => {
  it("modul-pflege.js: statusZeile setzt role=status & aria-live=polite, meldungZeile role=alert", () => {
    const ok = renderToStaticMarkup(statusZeile("Gespeichert."));
    expect(ok).toContain('role="status"');
    expect(ok).toContain('aria-live="polite"');
    expect(ok).toContain("Gespeichert.");
    const err = renderToStaticMarkup(meldungZeile("Fehler."));
    expect(err).toContain('role="alert"');
    expect(err).toContain("Fehler.");
    expect(statusZeile("")).toBeNull();
    expect(meldungZeile("")).toBeNull();
  });

  it("bereichsplan-archiv.js: Doppel-Submit-Sperre (laeuft) & korrekte ARIA-Rollen", () => {
    const m = { einstellungen: { bereichsProtokoll: [] } };
    const busy = renderToStaticMarkup(h(BereichsArchivAnsicht, {
      m,
      laeuft: true,
      meldung: { fehler: false, text: "Export abgeschlossen." },
    }));
    expect(busy).toContain('role="status"');
    expect(busy).toContain('disabled=""');
    expect(busy).toContain("Wird ausgeführt …");

    const err = renderToStaticMarkup(h(BereichsArchivAnsicht, {
      m,
      meldung: { fehler: true, text: "Export fehlgeschlagen." },
    }));
    expect(err).toContain('role="alert" style="margin:0">Export fehlgeschlagen.');

    const vier = renderToStaticMarkup(h(BereichsArchivVierAugen, {
      m,
      ich: "p1",
      freigegeben: true,
      paket: { anzahl: 1, bytes: 10, pruefsumme: "abc" },
      grund: "dms",
      ablageBestaetigt: true,
      laeuft: true,
      meldung: { fehler: false, text: "Antrag gestellt." },
    }));
    expect(vier).toContain('role="status"');
    expect(vier).toContain('aria-live="polite"');
    expect(vier).toContain('button type="button" disabled=""');
  });

  it("wachbuch-eintrag.js: Doppel-Submit-Sperre (!laeuft) & aria-live=polite", () => {
    const q = lies("src/module/wachbuch-eintrag.js");
    expect(q).toContain("const bereit = !laeuft");
    expect(q).toContain("disabled: !bereit");
    expect(q).toContain('role: "status", "aria-live": "polite"');
  });

  it("bereichsplan-pflege.js & posten-pflege.js: Trennung alert (Fehler) vs. status/polite (Hinweis)", () => {
    for (const f of ["src/module/bereichsplan-pflege.js", "src/module/posten-pflege.js"]) {
      const q = lies(f);
      expect(q, f).toContain('(veraltet || fehler) ? h("p", { role: "alert", style: { margin: 0 } }, veraltet ? VERALTET : fehler)');
      expect(q, f).toContain(': meldung ? h("p", { role: "status", "aria-live": "polite", style: { margin: 0 } }, meldung) : null');
    }
  });
});

describe("W69 Branchenmodule: 320–390 px Überlaufschutz (stil.js)", () => {
  it("MODUL_STIL setzt overflow-wrap:anywhere, min-width:0 und max-width:100% für Tabellen/Abschnitte/Felder", () => {
    expect(MODUL_STIL).toContain("overflow-wrap:anywhere;");
    expect(MODUL_STIL).toContain("table{max-width:100%;}");
    expect(MODUL_STIL).toContain("fieldset{min-width:0; max-width:100%; box-sizing:border-box;}");
    expect(MODUL_STIL).toContain("max-width:100%; min-width:0;}");
  });
});
