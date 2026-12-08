/* RECHT-1a (R-05, 2026-12-08): Die Anwendung zeigt keine Rechtstext-Entwürfe mehr, sondern verweist auf die
   veröffentlichte Fassung der Website. Geprüft: kein Entwurf und kein Platzhalter im Bündel, jeder Eintrag mit
   unmittelbarem Verweis auf eine Seite, die die Website wirklich baut (website/build.py), und das Rechtsfenster der
   Anmeldeseite (ohne Anmeldung erreichbar) zeigt den Verweis. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RECHTSTEXTE, RechtFenster, RechtLeiste, Rechtliches, hatPlatzhalter, DIREKT } from "../src/rechtstexte.jsx";
import { WEBSITE_URL } from "../src/kontakt.js";

const WURZEL = fileURLToPath(new URL("..", import.meta.url));
const lies = (p) => readFileSync(join(WURZEL, p), "utf8");

describe("RECHT-1a: Verweise statt Entwürfe", () => {
  it("die Quelle holt keine Datei aus rechtliches/ mehr in das Bündel", () => {
    expect(lies("src/rechtstexte.jsx")).not.toMatch(/rechtliches\/[^"']*\.md\?raw/);
  });

  it("kein gezeigter Text ist Entwurf oder enthält Platzhalter", () => {
    for (const t of RECHTSTEXTE) {
      expect(hatPlatzhalter(t.text), t.id).toBe(false);
      expect(t.text, t.id).not.toMatch(/ENTWURF|ZU_KLAEREN|BEISPIEL-/);
    }
  });

  it("Impressum, Datenschutz, AGB und AV-Unterlagen verweisen auf vorhandene Seiten der Website", () => {
    expect(WEBSITE_URL).toBe("https://centric-dienstplanung.de");
    const soll = { impressum: "impressum.html", datenschutz: "datenschutz.html", agb: "agb.html", avv: "kontakt.html#av" };
    expect(RECHTSTEXTE.map((t) => t.id)).toEqual(Object.keys(soll));
    const bau = lies("website/build.py");
    for (const t of RECHTSTEXTE) {
      expect(t.adresse, t.id).toBe(`${WEBSITE_URL}/${soll[t.id]}`);
      expect(t.verweis, t.id).toBeTruthy();
      const [seite, anker] = soll[t.id].split("#");
      expect(bau, seite).toContain(`seiten["${seite}"]`);
      if (anker) expect(bau, anker).toContain(`id="${anker}"`);
    }
  });

  it("das Rechtsfenster der Anmeldeseite zeigt den Verweis je Text, ohne Entwurfshinweis", () => {
    for (const t of RECHTSTEXTE) {
      const x = renderToStaticMarkup(h(RechtFenster, { start: t.id, onClose() {} }));
      expect(x, t.id).toContain(`href="${t.adresse}"`);
      expect(x, t.id).toContain('rel="noopener noreferrer"');
      expect(x, t.id).not.toContain("Entwurf — nicht veröffentlicht");
    }
    const app = renderToStaticMarkup(h(Rechtliches, { flaeche: true }));
    expect(app).toContain(`href="${WEBSITE_URL}/impressum.html"`);
  });

  it("die Zeile unter der Anmeldung verweist direkt auf Impressum und Datenschutzerklärung; AGB und AV öffnen das Fenster", () => {
    expect(DIREKT).toEqual(["impressum", "datenschutz"]);
    const x = renderToStaticMarkup(h(RechtLeiste, { onOeffnen() {} }));
    for (const t of RECHTSTEXTE) {
      const verweis = new RegExp(`<a href="${t.adresse.replace(/[.#/]/g, "\\$&")}" target="_blank" rel="noopener noreferrer" style="[^"]*min-height:24px[^"]*display:inline-block[^"]*">${t.titel}</a>`);
      if (DIREKT.includes(t.id)) expect(x, t.id).toMatch(verweis);
      else {
        expect(x, t.id).not.toMatch(verweis);
        expect(x, t.id).toMatch(new RegExp(`<button type="button" style="[^"]*">${t.titel}</button>`));
      }
    }
  });
});
