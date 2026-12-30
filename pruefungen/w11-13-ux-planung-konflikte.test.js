/* Wave 11 (W11-13): gezielte Regressionstests für konkrete UX-Korrekturen in Planung, Raster & Konflikten. */
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import React, { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { demobestand, besetzung } from "../src/lib/fachlogik.js";
import { KONTOGRENZE_HART_FELD } from "../server/lib/kontogrenzen.mjs";
import { JahresUebersicht } from "../src/komponenten/jahresuebersicht.jsx";
import { Monatsplan } from "../src/ansichten/monatsplan.jsx";
import { Tagesdetail } from "../src/ansichten/tagesdetail.jsx";
import { AutoEntwurfBereich } from "../src/ansichten/automatisierung/PlanungsreifeKarte.jsx";
import { PlanerSteuerungAnsicht } from "../src/ansichten/planer-steuerung.jsx";
import { PlanvorschlagErklaerungBereich, VORSCHLAG_TEXTE } from "../src/ansichten/planer-vorschlag.jsx";
import { Mehrfach } from "../src/ansichten/mehrfach.jsx";
import { Pruefung } from "../src/ansichten/pruefung.jsx";
import { Schnellbesetzung } from "../src/ansichten/schnellbesetzung.jsx";
import { Warndialog } from "../src/ansichten/warndialog.jsx";
import { planerZustand } from "../src/lib/planer-oberflaeche.js";

const lies = (pfad) => readFileSync(new URL(`../${pfad}`, import.meta.url), "utf8");

afterEach(() => { vi.useRealTimers(); });

function basisSitz(rolle = "leitung") {
  const db = demobestand();
  const m = db.mandanten[0];
  const p = m.personen.find((x) => x.rolle === rolle) || m.personen[0];
  return { db, m, sitz: { rolle: "kunde", db, mandant: m, person: { ...p, bereich: "ALLE" } } };
}

describe("W11-13 UX Planung, Raster & Konflikte", () => {
  it("JahresUebersicht: über der harten Grenze nutzt Pill tone danger statt neutral", () => {
    const { m, sitz } = basisSitz("leitung");
    const e1 = m.einheiten[0];
    const ma = m.personen.find((x) => x.imSchichtdienst !== false && (x.zugehoerigkeit || []).some((z) => z.einheitId === e1.id));
    expect(ma).toBeTruthy();
    ma.stundenuebertrag = 250;
    m.einstellungen = { ...m.einstellungen, ausgleichGrenze: 10, [KONTOGRENZE_HART_FELD]: 20 };
    const html = renderToStaticMarkup(h(JahresUebersicht, { sitz, m, jahr: 2026, einheitId: e1.id }));
    expect(html).toContain("über der harten Grenze");
    expect(html).toMatch(/pille-danger[^>]*>über der harten Grenze/);
  });

  it("Monatsplan: Spaltenzahl mit aktiver Std.-Spalte ist in Kopf, Einheiten und Besetzungszeilen konsistent", () => {
    const altWindow = globalThis.window;
    globalThis.window = { matchMedia: (q) => ({ matches: q.includes("1440px"), media: q }) };
    try {
      const { m, sitz } = basisSitz("leitung");
      const html = renderToStaticMarkup(h(Monatsplan, {
        sitz, ym: "2026-11", setYm: () => {}, oeffneTag: () => {}, schmal: false,
        akt: { oeffneAssistent: () => {}, aushangPDF: () => {}, exportCSV: () => {}, oeffneMehrfach: () => {}, oeffneWizard: () => {}, freigeben: () => {} },
      }));
      expect(html).toContain(">Std.<");
      const trs = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((x) => x[1]);
      expect(trs.length).toBeGreaterThan(3);
      for (const tr of trs) {
        const zellen = (tr.match(/<(td|th)\b/g) || []).length;
        expect(zellen).toBe(32); // 1 sticky + 30 Tage + 1 Std.
      }
      expect(html).not.toMatch(/<(th|td)\b[^>]*aria-hidden="true"/);
    } finally {
      globalThis.window = altWindow;
    }
  });

  it("Tagesdetail: diff === 0 zeigt voll besetzt bzw. kein Bedarf statt 0 über Soll", () => {
    const { m, sitz } = basisSitz("leitung");
    const tag = "2026-11-18";
    const da = m.dienstarten[0];
    const akt = besetzung(m, tag)[da.id];
    const mVoll = { ...m, dienstarten: m.dienstarten.map((d) => (d.id === da.id ? { ...d, mindest: { mo_do: akt.anzahl, fr: akt.anzahl, sa: akt.anzahl, so: akt.anzahl }, mindestQual: {} } : d)) };
    const html = renderToStaticMarkup(h(Tagesdetail, {
      sitz: { ...sitz, mandant: mVoll }, datum: tag, onClose: () => {},
      akt: { setzeAbweichung: () => {}, mitWarnung: () => {}, oeffneNotizen: () => {}, zelleAufServerstand: () => {} },
    }));
    expect(html).not.toContain("0 über Soll");
    expect(html).toContain(akt.anzahl > 0 ? "voll besetzt" : "kein Bedarf");
    const mLeer = { ...m, personen: [], dienstarten: m.dienstarten.map((d) => (d.id === da.id ? { ...d, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} } : d)) };
    const leerHtml = renderToStaticMarkup(h(Tagesdetail, {
      sitz: { ...sitz, mandant: mLeer }, datum: tag, onClose: () => {},
      akt: { setzeAbweichung: () => {}, mitWarnung: () => {}, oeffneNotizen: () => {}, zelleAufServerstand: () => {} },
    }));
    expect(leerHtml).not.toContain("0 über Soll");
    expect(leerHtml).toContain("kein Bedarf");
  });

  it("AutoEntwurfBereich & PlanungsreifeKarte: übersetzt Planer-Gründe ohne Rohcode-Leaks, prüft d.ok strikt und sperrt Races", () => {
    const { m } = basisSitz("leitung");
    const da = m.dienstarten[0];
    const html = renderToStaticMarkup(h(AutoEntwurfBereich, {
      m,
      entwurf: {
        aufgabeId: "a1", basis: "b1", ym: "2027-02", status: "teilplan", teilplan: true,
        gesetzt: [], offen: [
          { datum: "2027-02-03", dienstId: da.id, grund: "fachkraftquote" },
          { datum: "2027-02-04", dienstId: da.id, grund: "ruhezeit" },
          { datum: "2027-02-05", dienstId: da.id, grund: "interner_rohcode" },
          { datum: "2027-02-06", dienstId: da.id, grund: { roh: 1 } },
        ],
      },
      darfUebernehmen: false,
    }));
    expect(html).toContain("Die Fachkraftquote ist nicht erreichbar");
    expect(html).not.toContain("(fachkraftquote)");
    expect(html).toContain("(Ruhezeit unterschritten)");
    expect(html).not.toContain("(ruhezeit)");
    expect(html).toContain("(Grund nicht näher bezeichnet)");
    expect(html).not.toContain("interner_rohcode");
    expect(html).not.toContain("[object Object]");
    const quelle = lies("src/ansichten/automatisierung/PlanungsreifeKarte.jsx");
    expect(quelle).toContain("wartet_debounce: \"wartet kurz auf weitere Änderungen\"");
    expect(quelle).not.toContain("d.zustand || \"wartet_debounce\"");
    expect(quelle).toContain("if (r.ok && d.ok === true)");
    expect(quelle).not.toContain("d.ok !== false");
    expect(quelle).toContain("sperreRef.current = true;");
    expect(quelle).toContain("epocheRef.current += 1;");
  });

  it("PlanerSteuerungAnsicht: Schalter ist während beschaeftigt deaktiviert", () => {
    const { m } = basisSitz("leitung");
    const z = planerZustand(m.einstellungen, { freigegeben: true });
    const html = renderToStaticMarkup(h(PlanerSteuerungAnsicht, { z, steuern: true, beschaeftigt: true }));
    const match = html.match(/<button[^>]*role="switch"[^>]*>/);
    expect(match).toBeTruthy();
    expect(match[0]).toContain("disabled");
  });

  it("Pruefung: Kritisch-Kachel sagt bei 0 keine kritischen Befunde statt sofort klären", () => {
    const { m, sitz } = basisSitz("leitung");
    m.dienstarten = m.dienstarten.map((d) => ({ ...d, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} }));
    m.abwesenheiten = [];
    m.personen = [];
    m.abweichungen = {};
    const html = renderToStaticMarkup(h(Pruefung, { sitz, ym: "2026-11", setYm: () => {}, oeffneTag: () => {}, akt: {} }));
    expect(html).toContain("keine kritischen Befunde");
    expect(html).not.toContain("sofort klären");
  });

  it("Mehrfach: Leerzustand, Einzahl-Grammatik und gefilterte Einheitsknöpfe", () => {
    const { m, sitz } = basisSitz("leitung");
    m.personen = [];
    const leerHtml = renderToStaticMarkup(h(Mehrfach, { sitz, akt: {}, onClose: () => {} }));
    expect(leerHtml).toContain("keine Personen wählbar");
    const quelle = lies("src/ansichten/mehrfach.jsx");
    expect(quelle).toContain("gewaehltePersonen = f.personen.filter((id) => waehlbareIds.has(id))");
    expect(quelle).toContain('eintraegeWort = betroffen === 1 ? "Eintrag" : "Einträge"');
  });

  it("Schnellbesetzung: kein Verweis auf Abweichungsliste ohne Abweichungskandidaten & Alle-Schalter bei >8", () => {
    const { m, sitz } = basisSitz("leitung");
    const tag = "2026-11-18";
    const da = m.dienstarten[0];
    const mLeer = { ...m, personen: [] };
    const leerHtml = renderToStaticMarkup(h(Schnellbesetzung, {
      sitz: { ...sitz, mandant: mLeer }, datum: tag, dienstId: da.id, akt: {}, onClose: () => {},
    }));
    expect(leerHtml).not.toContain("wähle unten jemanden mit Abweichung");
    expect(leerHtml).toContain("oder die Eskalation im Tagesdetail.");
    const vollHtml = renderToStaticMarkup(h(Schnellbesetzung, {
      sitz, datum: tag, dienstId: da.id, akt: {}, onClose: () => {},
    }));
    expect(vollHtml).toMatch(/Alle \d+ zeigen/);
  });

  it("Warndialog: allesBelegt nur bei nicht-leerer Liste; aria-describedby/-invalid für Restzeichen-Hinweis", () => {
    const { m, sitz } = basisSitz("leitung");
    const da = m.dienstarten[0];
    const p1 = m.personen[0];
    const p2 = m.personen[1];
    const html = renderToStaticMarkup(h(Warndialog, {
      sitz,
      onClose: () => {},
      vorgang: {
        titel: "Selbstplanung",
        knopf: "Übernehmen",
        ausfuehren: () => {},
        geprueft: [
          { personId: p1.id, person: p1, datum: "2026-11-18", dienstId: da.id, da, belegt: "Spätdienst", befunde: [] },
          { personId: p2.id, person: p2, datum: "2026-11-19", dienstId: da.id, da, belegt: "Frühdienst", befunde: [] },
        ],
      },
    }));
    expect(html).toContain(">Schließen<");
    expect(html).not.toContain("Übernehmen (0)");
    const leerHtml = renderToStaticMarkup(h(Warndialog, {
      sitz,
      onClose: () => {},
      vorgang: { titel: "Selbstplanung", knopf: "Übernehmen", ausfuehren: () => {}, geprueft: [] },
    }));
    expect(leerHtml).not.toContain(">Schließen<");
    expect(leerHtml).toMatch(/<button[^>]*disabled[^>]*>Übernehmen<\/button>/);
    const quelle = lies("src/ansichten/warndialog.jsx");
    expect(quelle).toContain("eintraege.length > 0 && eintraege.every((e) => e.belegt)");
    expect(quelle).toContain("aria-invalid={!begruendet && begruendung.trim().length > 0 ? true : undefined}");
    expect(quelle).toContain("aria-describedby={!begruendet && begruendung.trim().length > 0 ? \"warndialog-begruendung-hint\" : undefined}");
  });

  it("PlanvorschlagErklaerungBereich & PlanerVorschlag: deaktiviert während beschaeftigt ohne falschen Lade-Text & räumt Erklärung bei jedem Abschluss auf", () => {
    const html = renderToStaticMarkup(h(PlanvorschlagErklaerungBereich, {
      state: { busy: false, kiOffen: false, ergebnis: null, meldung: "" },
      disabled: true,
      onLaden: () => {},
      onKiOffen: () => {},
      onKiFreigeben: () => {},
    }));
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-testid="planvorschlag-erklaerung-laden"/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-testid="planvorschlag-ki-anfordern"/);
    expect(html).not.toContain(VORSCHLAG_TEXTE.erklaerungLaeuft);
    const quelle = lies("src/ansichten/planer-vorschlag.jsx");
    const aufrufe = quelle.match(/(?<!const )erklaerungZurueck\(\)/g) || [];
    expect(aufrufe.length).toBeGreaterThanOrEqual(7); // alleZurueck, erstellen (vor+nach await), pruefen verbraucht, bestaetigen Erfolg+verbraucht, onVerwerfen
    expect(quelle).toContain("disabled={beschaeftigt}");
    expect(quelle).toContain("if (sperre.current || !berichtRoh || !berichtRoh.bericht || demo) return;");
  });
});

// React genutzt für JSX-Transformation/Typenprüfung
void React;
