/* ==========================================================================
   W11-10: Altplan-Review-UX — Mehrdeutigkeiten, niedrige Erkennungssicherheit,
   Unvollständigkeit und explizite Freigabesperre (fail-closed, Crystal 1.5).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AltplanUploadPanel } from "../src/ansichten/AltplanUploadPanel.jsx";
import { AltplanUploadKarte, uploadBewertungsHinweis } from "../src/komponenten/AltplanUploadKarte.jsx";
import { ALTPLAN_UPLOAD_AN } from "../server/funktionen/altplan-upload.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");

const AKTIVER_STATUS = {
  aktiviert: true,
  bereit: true,
  uploadBereit: true,
  lokalBereit: true,
  ocrBereit: false,
  pruefart: "lokal_struktur",
  clamavAktiv: false,
  offeneTore: [],
};

const ID = "W11RevUxObj000000001";

describe("W11-10: AltplanUploadPanel.jsx — keine falsche Sicherheit & explizite Prüfpflicht", () => {
  it("markiert nach Abwesenheit in Zeile 1 alle Folgzeilen bei Dokumentfehlern als Prüfung nötig und sperrt Freigeben", () => {
    const html = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: AKTIVER_STATUS,
      initialErgebnis: {
        id: ID,
        typ: "csv",
        groesse: 320,
        zustand: "geprueft",
        lokaleAuswertung: {
          plausibel: false,
          zuordnungenAnzahl: 2,
          unbekanntePersonenAnzahl: 1,
          unbekannteDiensteAnzahl: 1,
          schwaerzung: {
            ersatzAnzahl: 3,
            vorschauZeilen: [
              "[PERSON-1];01.01.2027;Urlaub",
              "[PERSON-2];01.01.2027;F",
              "[PERSON-3];01.01.2027;X9",
            ],
          },
          plausibilitaet: {
            plausibel: false,
            fehlerAnzahl: 3,
            warnungenAnzahl: 0,
            fehlerCodes: ["MEHRDEUTIGE_PERSON", "UNBEKANNTE_PERSON", "UNBEKANNTER_DIENST"],
            warnungCodes: [],
            unsichereZellen: 0,
          },
        },
      },
    }));

    expect(html).not.toMatch(/\bUrlaub\b/i);
    expect(html).toContain("data-altplan-fehler-hinweis");
    expect(html).toContain('role="alert"');
    expect(html).toContain("Mehrdeutige Namenszuordnung(en)");
    expect(html).toContain("Unbekannte Person(en) in der Tabelle");
    expect(html).toContain("Unbekannte(r) Dienstcode(s)");
    expect(html).toContain("Freigabe gesperrt");
    expect(html).toContain("Prüfung nötig");
    expect(html).not.toContain(">Geprüft<");
    expect(html).not.toContain("Geschwärzte Zeile plausibel");
    // KPI Eindeutige Treffer = 0, Konflikte = 2
    expect(html).toMatch(/<span class="apv-kpi-zahl">0<\/span><span class="apv-kpi-label">Eindeutige Treffer<\/span>/);
    expect(html).toMatch(/<span class="apv-kpi-zahl">2<\/span><span class="apv-kpi-label">Konflikte<\/span>/);
    // Checkbox & Buttons fail-closed gesperrt
    expect(html).toMatch(/<input[^>]*type="checkbox"[^>]*disabled=""/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Freigeben für die bestätigte Übernahme"/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Zuordnungsvorschau ausdrücklich bestätigen"/);
  });

  it("zeigt Warnungen inkl. OCR-/Lesbarkeits-Codes klar im Klartext und verlangt zweite Bestätigung", () => {
    const html = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: AKTIVER_STATUS,
      initialErgebnis: {
        id: ID,
        typ: "png",
        groesse: 512,
        zustand: "geprueft",
        lokaleAuswertung: {
          plausibel: true,
          zuordnungenAnzahl: 2,
          unbekanntePersonenAnzahl: 0,
          unbekannteDiensteAnzahl: 0,
          schwaerzung: {
            ersatzAnzahl: 1,
            vorschauZeilen: [
              "[PERSON-1];01.01.2027;krank",
              "[PERSON-2];01.01.2027;F",
              "[PERSON-3];01.01.2027;S",
            ],
          },
          plausibilitaet: {
            plausibel: true,
            fehlerAnzahl: 0,
            warnungenAnzahl: 3,
            fehlerCodes: [],
            warnungCodes: ["NIEDRIGE_KONFIDENZ", "OCR_VERWECHSLUNG_PERSONALNUMMER", "NICHT_LESBARE_ZELLEN"],
            unsichereZellen: 3,
          },
        },
      },
    }));

    expect(html).not.toMatch(/\bkrank\b/i);
    expect(html).toContain("data-altplan-warnung-hinweis");
    expect(html).toContain("Zellen mit niedriger Erkennungssicherheit prüfen");
    expect(html).toContain("Mögliche OCR-Verwechslung in Personalnummer");
    expect(html).toContain("Nicht lesbare Zelle(n) gefunden");
    expect(html).toContain("3 unsichere Zelle(n)");
    expect(html).not.toContain("OCR_VERWECHSLUNG_PERSONALNUMMER");
    expect(html).not.toContain("NICHT_LESBARE_ZELLEN");
    expect(html).toContain("data-altplan-hinweise-bestaetigung");
    expect(html).not.toContain(">Geprüft<");
    expect(html).toMatch(/<span class="apv-kpi-zahl">0<\/span><span class="apv-kpi-label">Eindeutige Treffer<\/span>/);
    expect(html).toMatch(/<span class="apv-kpi-zahl">2<\/span><span class="apv-kpi-label">Offene Unklarheiten<\/span>/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Freigeben für die bestätigte Übernahme"/);
  });

  it("versteckt Dokumentfehler bei leerer oder reiner Abwesenheits-Vorschau niemals und verlangt Bestätigung bei gekürzter Vorschau", () => {
    const htmlLeer = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: AKTIVER_STATUS,
      initialErgebnis: {
        id: ID,
        typ: "pdf",
        groesse: 1024,
        zustand: "geprueft",
        lokaleAuswertung: {
          plausibel: false,
          schwaerzung: { ersatzAnzahl: 0, vorschauZeilen: [] },
          plausibilitaet: { fehlerCodes: ["ENTWURF_UNGUELTIG"], warnungCodes: [] },
        },
      },
    }));
    expect(htmlLeer).toContain("data-altplan-zeile-id=\"up-befund-1\"");
    expect(htmlLeer).toMatch(/<span class="apv-kpi-zahl">1<\/span><span class="apv-kpi-label">Konflikte<\/span>/);

    const htmlGekuerzt = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: AKTIVER_STATUS,
      initialErgebnis: {
        id: ID,
        typ: "xlsx",
        groesse: 2048,
        zustand: "geprueft",
        lokaleAuswertung: {
          plausibel: true,
          schwaerzung: { ersatzAnzahl: 0, gekuerzt: true, vorschauZeilen: ["[PERSON-1];01.01.2027;F"] },
          plausibilitaet: { fehlerCodes: [], warnungCodes: [] },
        },
      },
    }));
    expect(htmlGekuerzt).toContain("data-altplan-unvollstaendig");
    expect(htmlGekuerzt).toContain("data-altplan-hinweise-bestaetigung");

    const htmlFreigegebenFehler = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: AKTIVER_STATUS,
      initialErgebnis: {
        id: ID,
        typ: "csv",
        groesse: 120,
        zustand: "freigegeben",
        lokaleAuswertung: { plausibel: false, plausibilitaet: { fehlerCodes: ["UNBEKANNTE_PERSON"], warnungCodes: [] } },
      },
    }));
    expect(htmlFreigegebenFehler).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Übernahme bestätigen und Originaldatei sofort löschen"/);
  });

  it("wahrt ALTPLAN_UPLOAD_AN=false, Art.-9-Hinweise, Bestätigungs-Reset bei Sammelkorrektur und Crystal-1.5-Grenzen", () => {
    expect(ALTPLAN_UPLOAD_AN).toBe(false);
    const panelSrc = lies("src/ansichten/AltplanUploadPanel.jsx");
    expect(panelSrc).toContain("Art. 9 DSGVO");
    expect(panelSrc).toContain("onSammelZuruecksetzen");
    expect(panelSrc).toContain("sammelZuordnung={sammelZuordnung}");
    expect(panelSrc).toContain("setHinweiseGeprueft(false)");
    expect(panelSrc).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(panelSrc).not.toMatch(/transition\s*:\s*all/i);
    expect(panelSrc).not.toMatch(/window\.(confirm|alert|prompt)\s*\(/);

    const serverSrc = lies("server/funktionen/altplan.mjs");
    expect(serverSrc).toContain("s.support === true");
    expect(serverSrc).toContain("vorschau.vollstaendigkeit?.abgeschnitten === true");
  });
});

describe("W11-10: AltplanUploadKarte.jsx — ausdrücklicher Kein-Auto-Import- & Prüfbefund-Hinweis", () => {
  it("rendert Crystal-1.5-Hinweise bei Fehlern, Warnungen und garantiert keine automatische Übernahme", () => {
    const karteSrc = lies("src/komponenten/AltplanUploadKarte.jsx");
    expect(karteSrc).toContain("Es erfolgt keine automatische Übernahme in den Dienstplan.");
    expect(karteSrc).toContain("data-altplan-karte-befund");
    expect(karteSrc).toContain("uploadBewertungsHinweis");
    expect(karteSrc).toContain("Gesundheitsangaben");
    expect(karteSrc).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(karteSrc).not.toMatch(/transition\s*:\s*all/i);
    expect(karteSrc).not.toMatch(/window\.(confirm|alert|prompt)\s*\(/);

    expect(uploadBewertungsHinweis({
      lokaleAuswertung: { plausibel: true, plausibilitaet: { plausibel: true, fehlerCodes: [], warnungCodes: [] } },
    })).toBeNull();

    expect(uploadBewertungsHinweis({
      lokaleAuswertung: {
        plausibel: false,
        unbekanntePersonenAnzahl: 2,
        plausibilitaet: { fehlerCodes: ["MEHRDEUTIGE_PERSON"], warnungCodes: [] },
      },
    })).toEqual({
      hatFehler: true,
      texte: ["Mehrdeutige Namenszuordnung(en)", "2 unbekannte Person(en)"],
    });

    expect(uploadBewertungsHinweis({
      lokaleAuswertung: {
        plausibel: true,
        schwaerzung: { gekuerzt: true },
        plausibilitaet: { fehlerCodes: [], warnungCodes: ["NIEDRIGE_KONFIDENZ"], unsichereZellen: 2 },
      },
    })).toEqual({
      hatFehler: false,
      texte: ["Niedrige Erkennungssicherheit", "2 unsichere Zelle(n)", "Vorschau unvollständig (abgeschnitten)"],
    });
  });
});
