/* ==========================================================================
   WAVE-30 — Mobile, Tablet, PWA, A11y (B3-B8) & i18n F5 (ID 74,75,77,78,79,81,82)

   Absicherung der Worker-13-Prüfpunkte (Crystal 1.5 bleibt unverändert):
   - ID 82 (F5): FREMDSPRACHEN_HINWEISE (pl/tr Terminologie- & Lehnübersetzungs-
     korrektur: kein „uprawnioną osobę“-Fehlgriff in pl, kein „ana dili konuşan“-
     Lehnübersetzungskalque in tr), Platzhalter-Parität, NFC, 2026/2028
     sprachenStrukturPruefen, sowie strikt ehrliches geprueft: false und
     muttersprachlichFreigegeben: false (KI-Review ersetzt keinen Muttersprachler!).
   - ID 81 (B3-B8): Struktur-Pins für den aktuellen technischen Ist-Stand
     (B3 Planzellen 34px Desktop / 44px <=560px, B4 Field aria-invalid/describedby,
     B5 Seg gruppe-Option, B6 main.jsx role="group" + aria-labelledby,
     B8 abrechnungsdaten.jsx Scrollbereich + raster-stapel).
   - ID 74/77: SwUpdateBanner & AnwendungsFehlerSchutz weiter vorhanden.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  NACHRICHTEN_SPRACHEN,
  UEBERSETZUNG_PRUEFSTAND,
  sprachenStrukturPruefen,
  enthaeltSteuerOderHtml,
} from "../server/lib/intelligence/funktionen/nachrichten-sprachen.mjs";
import { NACHRICHTEN_VORLAGEN } from "../server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs";
import { FREMDSPRACHEN_HINWEISE } from "../src/ansichten/intelligence/NachrichtenWerkstatt.jsx";
import { SwUpdateBanner, AnwendungsFehlerSchutz } from "../src/komponenten/sw-update-banner.jsx";

const lies = (rel) => readFileSync(resolve(process.cwd(), rel), "utf8");

describe("Wave-30 / ID 82: FREMDSPRACHEN_HINWEISE KI-Review-Korrekturen & ehrliches geprueft: false", () => {
  it("pl und tr nutzen präzise, idiomatische Formulierungen ohne Fehlübersetzung oder Kalque", () => {
    // Polnisch: kein „native speakera“, kein „uprawnioną osobę“ (rechtlich befugt statt qualifiziert)
    for (const feld of ["hinweis", "modellHinweis"]) {
      const plText = FREMDSPRACHEN_HINWEISE.pl[feld];
      expect(plText, `pl.${feld}`).not.toContain("native speakera");
      expect(plText, `pl.${feld}`).not.toContain("uprawnioną osobę");
      expect(plText, `pl.${feld}`).toContain("osobę biegle władającą językiem ani przez inną wykwalifikowaną osobę");
    }

    // Türkisch: kein unvollständiger Lehnausdruck „ve ana dili konuşan“
    for (const feld of ["hinweis", "modellHinweis"]) {
      const trText = FREMDSPRACHEN_HINWEISE.tr[feld];
      expect(trText, `tr.${feld}`).not.toContain("ve ana dili konuşan");
      expect(trText, `tr.${feld}`).toContain("bu dili ana dili olarak konuşan veya yetkin bir kişi");
    }
  });

  it("alle en/pl/tr UI-Hinweise bleiben NFC-sauber, frei von HTML/Steuerzeichen und verbotenen Begriffen", () => {
    expect(NACHRICHTEN_SPRACHEN).toEqual(["de", "en", "pl", "tr"]);
    for (const sprache of ["en", "pl", "tr"]) {
      const ui = FREMDSPRACHEN_HINWEISE[sprache];
      expect(Object.isFrozen(ui), sprache).toBe(true);
      for (const feld of ["label", "entwurfLabel", "hinweis", "modellHinweis"]) {
        const w = ui[feld];
        expect(w.trim(), `${sprache}.${feld}`).toBe(w);
        expect(w, `${sprache}.${feld}:NFC`).toBe(w.normalize("NFC"));
        expect(enthaeltSteuerOderHtml(w), `${sprache}.${feld}:sauber`).toBe(false);
        expect(w, `${sprache}.${feld}:doppelleer`).not.toMatch(/ {2,}/);
      }
      expect(ui.hinweis, `${sprache}.hinweis`).not.toMatch(/\bKI\b|Intelligence|Senden|Versenden|Abschicken/);
      expect(ui.modellHinweis, `${sprache}.modellHinweis`).not.toMatch(/\bKI\b|Intelligence|Senden|Versenden|Abschicken/);
    }
  });

  it("sprachenStrukturPruefen bleibt für 2026 & 2028 grün und hält geprueft/muttersprachlichFreigegeben ehrlich auf false", () => {
    expect(UEBERSETZUNG_PRUEFSTAND.strukturGeprueft).toBe(true);
    expect(UEBERSETZUNG_PRUEFSTAND.geprueft).toBe(false);
    expect(UEBERSETZUNG_PRUEFSTAND.muttersprachlichFreigegeben).toBe(false);
    for (const jahr of [2026, 2028]) {
      const r = sprachenStrukturPruefen(NACHRICHTEN_VORLAGEN, { jahr });
      expect(r.ok, String(jahr)).toBe(true);
      expect(r.fehler, String(jahr)).toEqual([]);
      expect(r.geprueft, String(jahr)).toBe(false);
      expect(r.muttersprachlichFreigegeben, String(jahr)).toBe(false);
    }
  });
});

describe("Wave-30 / ID 81 (B3-B8) & ID 74/77: Technische Ist-Stands-Pins ohne Crystal-1.5-Regression", () => {
  it("B3/B4/B5/B6/B8 entsprechen dem dokumentierten Code-Stand", () => {
    const appCss = lies("src/App.jsx");
    expect(appCss).toContain(".planzelle{min-height:44px !important;}");

    const bausteine = lies("src/ui/bausteine.jsx");
    expect(bausteine).toContain('...(fehler ? { "aria-invalid": "true" } : {})');
    expect(bausteine).toContain('"aria-describedby": [children.props["aria-describedby"], hinweisId, fehlerId]');
    expect(bausteine).toContain('? { "aria-pressed": aktiv }');

    const main = lies("src/main.jsx");
    expect(main).toContain('<div id="zugaenge-titel"');
    expect(main).toContain('role="group" aria-labelledby="zugaenge-titel" aria-describedby="zugaenge-hinweis"');

    const abr = lies("src/ansichten/abrechnungsdaten.jsx");
    expect(abr).toContain('<Scrollbereich label="Abrechnungsdaten, Zuschläge je Person">');
    expect(abr).toContain('className="raster raster-stapel"');
  });

  it("ID 74/77 PWA-Schutzkomponenten (SwUpdateBanner, AnwendungsFehlerSchutz) bleiben exportiert", () => {
    expect(typeof SwUpdateBanner).toBe("function");
    expect(typeof AnwendungsFehlerSchutz).toBe("function");
  });
});
