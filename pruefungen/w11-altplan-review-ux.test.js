/* ==========================================================================
   W11-10: Altplan-Review-UX — Mehrdeutigkeiten, niedrige Erkennungssicherheit,
   Unvollständigkeit, flache Zähler, Live-Region-Trennung & Freigabesperre.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AltplanUploadPanel, berechneUploadPruefstatus } from "../src/ansichten/AltplanUploadPanel.jsx";
import { baueAltplanAnalyse } from "../server/funktionen/altplan.mjs";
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
  it("markiert nach Abwesenheit in Zeile 1 alle Folgzeilen bei offenen Zuordnungen als Unklar (nicht Geprüft) und verlangt manuelle Bestätigung ohne Freigabe-Deadlock", () => {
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
    expect(html).toContain("data-altplan-zuordnung-offen-hinweis");
    expect(html).not.toContain("data-altplan-fehler-hinweis");
    expect(html).toContain("Mehrdeutige Namenszuordnung(en)");
    expect(html).toContain("Unbekannte Person(en) in der Tabelle");
    expect(html).toContain("Unbekannte(r) Dienstcode(s)");
    expect(html).not.toContain("Freigabe gesperrt");
    expect(html).toContain("Unklar");
    expect(html).not.toContain(">Geprüft<");
    expect(html).not.toContain("Geschwärzte Zeile plausibel");
    expect(html).toMatch(/<span class="apv-kpi-zahl">0<\/span><span class="apv-kpi-label">Eindeutige Treffer<\/span>/);
    expect(html).toMatch(/<span class="apv-kpi-zahl">2<\/span><span class="apv-kpi-label">Offene Unklarheiten<\/span>/);
    expect(html).toContain("data-altplan-hinweise-bestaetigung");
    expect(html).not.toMatch(/<input id="[^"]+" type="checkbox" disabled=""/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Freigeben für die bestätigte Übernahme"/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Zuordnung bestätigen \(lokal vormerken, noch nicht serverseitig gespeichert\)"/);
  });

  it("zeigt alle Warnungscodes inkl. OCR-/Lesbarkeits- und Besetzungshinweisen im Klartext und verlangt zweite Bestätigung", () => {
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
            warnungenAnzahl: 7,
            fehlerCodes: [],
            warnungCodes: [
              "NIEDRIGE_KONFIDENZ",
              "TAG_OHNE_BESETZUNG",
              "NICHT_SICHTBARE_ZELLEN",
              "NICHT_LESBARE_ZELLEN",
              "OCR_VERWECHSLUNG_PERSONALNUMMER",
              "OCR_VERWECHSLUNG_UHRZEIT",
              "OCR_VERWECHSLUNG_KUERZEL",
            ],
            unsichereZellen: 3,
          },
        },
      },
    }));

    expect(html).not.toMatch(/\bkrank\b/i);
    expect(html).toContain("data-altplan-warnung-hinweis");
    expect(html).toContain("Zellen mit niedriger Erkennungssicherheit prüfen");
    expect(html).toContain("Tagesspalte(n) ohne erkannte Besetzung");
    expect(html).toContain("Nicht sichtbare Zelle(n) gefunden");
    expect(html).toContain("Nicht lesbare Zelle(n) gefunden");
    expect(html).toContain("Mögliche OCR-Verwechslung in Personalnummer");
    expect(html).toContain("Mögliche OCR-Verwechslung in Uhrzeit");
    expect(html).toContain("Mögliche OCR-Verwechslung in Schichtkürzel");
    expect(html).toContain("3 unsichere Zelle(n)");
    for (const roh of [
      "NIEDRIGE_KONFIDENZ",
      "TAG_OHNE_BESETZUNG",
      "NICHT_SICHTBARE_ZELLEN",
      "NICHT_LESBARE_ZELLEN",
      "OCR_VERWECHSLUNG_PERSONALNUMMER",
      "OCR_VERWECHSLUNG_UHRZEIT",
      "OCR_VERWECHSLUNG_KUERZEL",
    ]) {
      expect(html, roh).not.toContain(roh);
    }
    expect(html).toContain("data-altplan-hinweise-bestaetigung");
    expect(html).not.toContain(">Geprüft<");
    expect(html).toMatch(/<span class="apv-kpi-zahl">0<\/span><span class="apv-kpi-label">Eindeutige Treffer<\/span>/);
    expect(html).toMatch(/<span class="apv-kpi-zahl">2<\/span><span class="apv-kpi-label">Offene Unklarheiten<\/span>/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Freigeben für die bestätigte Übernahme"/);
  });

  it("erzeugt up-befund-1 bei leerer und reiner Abwesenheits-Vorschau (Fehler & Warnungen)", () => {
    const htmlLeerFehler = renderToStaticMarkup(h(AltplanUploadPanel, {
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
    expect(htmlLeerFehler).toContain('data-altplan-zeile-id="up-befund-1"');
    expect(htmlLeerFehler).toMatch(/<span class="apv-kpi-zahl">1<\/span><span class="apv-kpi-label">Konflikte<\/span>/);

    const htmlNurAbwesenheitFehler = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: AKTIVER_STATUS,
      initialErgebnis: {
        id: ID,
        typ: "csv",
        groesse: 256,
        zustand: "geprueft",
        lokaleAuswertung: {
          plausibel: false,
          schwaerzung: { ersatzAnzahl: 1, vorschauZeilen: ["[PERSON-1];01.01.2027;Urlaub"] },
          plausibilitaet: { fehlerCodes: ["UNBEKANNTE_PERSON"], warnungCodes: [] },
        },
      },
    }));
    expect(htmlNurAbwesenheitFehler).not.toMatch(/\bUrlaub\b/i);
    expect(htmlNurAbwesenheitFehler).toContain('data-altplan-zeile-id="up-befund-1"');
    expect(htmlNurAbwesenheitFehler).toMatch(/<span class="apv-kpi-zahl">1<\/span><span class="apv-kpi-label">Offene Unklarheiten<\/span>/);
    expect(htmlNurAbwesenheitFehler).toMatch(/<span class="apv-kpi-zahl">1<\/span><span class="apv-kpi-label">Abwesenheit \(geschützt\)<\/span>/);
    expect(htmlNurAbwesenheitFehler).toContain("data-altplan-hinweise-bestaetigung");
    expect(htmlNurAbwesenheitFehler).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Freigeben für die bestätigte Übernahme"/);

    const htmlLeerWarnung = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: AKTIVER_STATUS,
      initialErgebnis: {
        id: ID,
        typ: "png",
        groesse: 512,
        zustand: "geprueft",
        lokaleAuswertung: {
          plausibel: true,
          schwaerzung: { ersatzAnzahl: 0, vorschauZeilen: [] },
          plausibilitaet: { fehlerCodes: [], warnungCodes: ["TAG_OHNE_BESETZUNG"] },
        },
      },
    }));
    expect(htmlLeerWarnung).toContain('data-altplan-zeile-id="up-befund-1"');
    expect(htmlLeerWarnung).toMatch(/<span class="apv-kpi-zahl">1<\/span><span class="apv-kpi-label">Offene Unklarheiten<\/span>/);
    expect(htmlLeerWarnung).toContain("data-altplan-hinweise-bestaetigung");
  });

  it("wertet flache Top-Level-Zähler (fehlerAnzahl/warnungenAnzahl) und quellreferenzenGekuerzt aus", () => {
    const htmlFlachWarn = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: AKTIVER_STATUS,
      initialErgebnis: {
        id: ID,
        typ: "csv",
        groesse: 120,
        zustand: "geprueft",
        lokaleAuswertung: {
          plausibel: true,
          fehlerAnzahl: 0,
          warnungenAnzahl: 2,
        },
      },
    }));
    expect(htmlFlachWarn).toContain("data-altplan-warnung-hinweis");
    expect(htmlFlachWarn).toContain("data-altplan-hinweise-bestaetigung");

    const htmlFlachFehler = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: AKTIVER_STATUS,
      initialErgebnis: {
        id: ID,
        typ: "csv",
        groesse: 120,
        zustand: "geprueft",
        lokaleAuswertung: {
          plausibel: true,
          fehlerAnzahl: 1,
          warnungenAnzahl: 0,
        },
      },
    }));
    expect(htmlFlachFehler).toContain("data-altplan-fehler-hinweis");
    expect(htmlFlachFehler).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Freigeben für die bestätigte Übernahme"/);

    const htmlRefGekuerzt = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: AKTIVER_STATUS,
      initialErgebnis: {
        id: ID,
        typ: "xlsx",
        groesse: 2048,
        zustand: "geprueft",
        lokaleAuswertung: {
          plausibel: true,
          quellreferenzenGekuerzt: true,
          schwaerzung: { ersatzAnzahl: 0, vorschauZeilen: ["[PERSON-1];01.01.2027;F"] },
          plausibilitaet: { fehlerCodes: [], warnungCodes: [] },
        },
      },
    }));
    expect(htmlRefGekuerzt).toContain("data-altplan-unvollstaendig");
    expect(htmlRefGekuerzt).toContain("data-altplan-hinweise-bestaetigung");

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
    expect(htmlFreigegebenFehler).toContain("data-altplan-zuordnung-offen-hinweis");
    expect(htmlFreigegebenFehler).not.toMatch(/<button[^>]*disabled=""[^>]*aria-label="Entwurfsvorschau laden \(vollständige serverseitige Prüfung\)"/);
    expect(htmlFreigegebenFehler).toContain("Upload verwerfen");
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
  });
});

describe("W11-10: server/funktionen/altplan.mjs — baueAltplanAnalyse Vollständigkeitsgrenzen", () => {
  it("kennzeichnet abgeschnitten und kiZeitfensterAbgeschnitten explizit als nicht beurteilbar", () => {
    const mandant = {
      id: "m1",
      personen: [{ id: "p1", rolle: "mitarbeiter", status: "aktiv", wochenstunden: 40 }],
      dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00" }],
      abwesenheiten: [],
      abweichungen: {},
      einspruenge: [],
      qualifikationen: [],
      einheiten: [],
      einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 },
    };
    const vorschauBasis = {
      zeitraum: { von: "2027-06-07", bis: "2027-06-07" },
      zahlen: { abwesenheit: 0 },
      nichtZugeordnet: {},
      unterschied: { zeilen: [] },
      konflikteStatus: "ok",
    };

    const gekappt = baueAltplanAnalyse({
      mandant,
      vorschau: { ...vorschauBasis, vollstaendigkeit: { abgeschnitten: true, kiZeitfensterAbgeschnitten: true } },
      uebersprungen: [],
      heute: "2027-06-01",
    });
    expect(gekappt.nichtBeurteilbar).toEqual(expect.arrayContaining([
      {
        bereich: "vollstaendigkeit",
        status: "nicht beurteilbar",
        grund: "die vorschau wurde wegen mengen- oder zeitgrenzen abgeschnitten und ist nicht vollstaendig",
      },
      {
        bereich: "kiZeitfenster",
        status: "nicht beurteilbar",
        grund: "das ki-zusammenfassungsfenster wurde wegen zeitgrenzen abgeschnitten",
      },
    ]));

    const komplett = baueAltplanAnalyse({
      mandant,
      vorschau: { ...vorschauBasis, vollstaendigkeit: { abgeschnitten: false, kiZeitfensterAbgeschnitten: false } },
      uebersprungen: [],
      heute: "2027-06-01",
    });
    expect(komplett.nichtBeurteilbar.map((x) => x.bereich)).not.toContain("vollstaendigkeit");
    expect(komplett.nichtBeurteilbar.map((x) => x.bereich)).not.toContain("kiZeitfenster");
  });
});

describe("W11-10: AltplanUploadPanel.jsx — Render, Live-Region-Trennung & flache Zähler", () => {
  it("rendert fail-closed für leitung ohne verschachtelte Live-Region und bewertet flache Zähler/quellreferenzenGekuerzt", () => {
    const htmlGesperrt = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: { aktiviert: false, bereit: false, offeneTore: ["scanner_daemon", "E-26", "BE-02"] },
    }));
    expect(htmlGesperrt).toContain("Upload derzeit gesperrt");
    expect(htmlGesperrt).toContain("Gesundheitsangaben");
    expect(htmlGesperrt).toMatch(/<input[^>]*type="file"[^>]*disabled=""/);

    const htmlBereit = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: { aktiviert: true, bereit: true, offeneTore: [] },
    }));
    expect(htmlBereit).toContain("Lokal bereit — kein externer Dienst");
    expect(htmlBereit).not.toMatch(/<input[^>]*type="file"[^>]*disabled=""/);

    const panelSrc = lies("src/ansichten/AltplanUploadPanel.jsx");
    expect(panelSrc).toContain("Ein Produktivplan wird erst");
    expect(panelSrc).toContain("nach ausdrücklicher Prüfung und Übernahme geändert.");
    const ergebnisBlock = panelSrc.slice(panelSrc.indexOf("data-altplan-ergebnis"));
    const statusStart = ergebnisBlock.indexOf('role="status"');
    const ersterInnerClose = ergebnisBlock.indexOf("</div>", statusStart);
    const statusEnde = ergebnisBlock.indexOf("</div>", ersterInnerClose + 6);
    expect(statusStart).toBeGreaterThan(-1);
    expect(statusEnde).toBeLessThan(ergebnisBlock.indexOf("data-altplan-fehler-hinweis"));
    expect(statusEnde).toBeLessThan(ergebnisBlock.indexOf("data-altplan-warnung-hinweis"));
    expect(panelSrc).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(panelSrc).not.toMatch(/transition\s*:\s*all/i);
    expect(panelSrc).not.toMatch(/window\.(confirm|alert|prompt)\s*\(/);

    expect(berechneUploadPruefstatus(
      { plausibel: true },
      { plausibel: true, fehlerCodes: [], warnungCodes: [] },
      null,
      [],
      [],
    )).toMatchObject({
      hatFehler: false,
      hatWarnung: false,
      hatWarnungsPruefbedarf: false,
      fehlerTexte: [],
      warnungTexte: [],
    });

    expect(berechneUploadPruefstatus(
      { plausibel: true, fehlerAnzahl: 1, warnungenAnzahl: 0 },
      null,
      null,
      [],
      [],
    )).toMatchObject({
      hatFehler: true,
      hatWarnung: false,
      fehlerAnzahl: 1,
      fehlerTexte: ["Plausibilitätsprüfung nicht bestanden"],
    });

    expect(berechneUploadPruefstatus(
      { plausibel: true, fehlerAnzahl: 0, warnungenAnzahl: 2 },
      null,
      null,
      [],
      [],
    )).toMatchObject({
      hatFehler: false,
      hatWarnung: true,
      hatWarnungsPruefbedarf: true,
      warnungenAnzahl: 2,
      warnungTexte: ["Hinweise aus der Plausibilitätsprüfung bitte manuell prüfen"],
    });

    expect(berechneUploadPruefstatus(
      { plausibel: false, unbekanntePersonenAnzahl: 2 },
      { fehlerCodes: ["MEHRDEUTIGE_PERSON"], warnungCodes: [] },
      null,
      ["MEHRDEUTIGE_PERSON"],
      [],
    )).toMatchObject({
      hatFehler: false,
      hatAufloesbareZuordnungen: true,
      hatWarnungsPruefbedarf: true,
      zuordnungsHinweisTexte: ["Mehrdeutige Namenszuordnung(en)", "2 unbekannte Person(en)"],
    });

    expect(berechneUploadPruefstatus(
      { plausibel: true, quellreferenzenGekuerzt: true },
      { fehlerCodes: [], warnungCodes: ["NIEDRIGE_KONFIDENZ"], unsichereZellen: 2 },
      null,
      [],
      ["NIEDRIGE_KONFIDENZ"],
    )).toMatchObject({
      hatFehler: false,
      hatWarnung: true,
      hatWarnungsPruefbedarf: true,
      gekappt: true,
      warnungTexte: ["Zellen mit niedriger Erkennungssicherheit prüfen", "2 unsichere Zelle(n) zur manuellen Prüfung"],
    });
  });
});
