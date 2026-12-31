/* ==========================================================================
   W28-PB35-UI — Regressionstest für alle PB-35-UI/SPA-Lücken (#2, #3, #4,
   #6-UI, #7, #9, #10, #14) ohne Design-/CSS-Änderungen.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  berechneRegelwerkPruefsumme,
  exportiereBranchenregelwerk,
  validiereBranchenregelwerk,
  vorlageFuerBranchenpaket,
} from "../server/lib/branchenregelwerke.mjs";
import { PEBEM_BUNDESANHALTSWERTE_S113C } from "../server/lib/modul-pebem.mjs";
import {
  erstelleNachfolgefassung,
  extrahiereServerDiagnose,
  feldFehlerText,
  feldGrenzen,
  importBestaetigungsText,
  pruefeGespeicherteIntegritaet,
  regelwerkGueltigAbAnzeige,
  setzeGueltigAbNormalisiert,
} from "../src/lib/branchenregelwerk-ui-hilfen.js";
import { BranchenregelwerkeEditor } from "../src/ansichten/BranchenregelwerkeEditor.jsx";
import { betriebAnsichtErlaubt } from "../src/app/navigation.js";
import { heute, fDatum } from "../src/lib/datum.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function regelwerkFuerJahr(paketId, jahr, zusatz = {}) {
  const rw = vorlageFuerBranchenpaket(paketId);
  rw.id = `paket-${paketId.replace(/_/g, "-")}-${jahr}`;
  rw.name = `${rw.name} ${jahr}`;
  rw.version = `${jahr}-entwurf-1`;
  rw.gueltigAb = `${jahr}-01-01`;
  rw.gueltigBis = `${jahr}-12-31`;
  return { ...rw, ...zusatz };
}

function eintragVon(rw, overrides = {}) {
  return {
    id: rw.id,
    name: rw.name,
    familie: rw.familie,
    gueltigAb: rw.gueltigAb || rw.gueltigVon || null,
    gueltigBis: rw.gueltigBis || null,
    pruefsumme: berechneRegelwerkPruefsumme(rw),
    regelwerk: rw,
    ...overrides,
  };
}

describe("W28-PB35-UI — Gap #2: Stichtag-Standard, Versionskette & Integritätswarnung", () => {
  it("nutzt heute() als Standard-Stichtag, übergibt ?stichtag= und rendert Versionskette + Integritätswarnung", async () => {
    const appQuelle = await readFile(path.join(WURZEL, "src/App.jsx"), "utf8");
    const editorQuelle = await readFile(path.join(WURZEL, "src/ansichten/BranchenregelwerkeEditor.jsx"), "utf8");
    const mounts = appQuelle.match(/<BranchenregelwerkeEditor\b[^>]*>/g) || [];
    expect(mounts.length).toBeGreaterThanOrEqual(3);
    for (const m of mounts) expect(m).toContain("stichtag={heute()}");

    expect(editorQuelle).toContain("const url = `${ENDPOINT}?stichtag=${encodeURIComponent(effektiverStichtag)}`;");
    for (const feld of ["d.versionsKette", "d.versionsAuswahl", "d.pebem", "d.arbzgGrenzen", "d.paketProfile"]) {
      expect(editorQuelle).toContain(feld);
    }
    expect(editorQuelle).toContain("setServerIntegritaetsWarnungen(pruefeGespeicherteIntegritaet(");

    const f26 = regelwerkFuerJahr("sicherheit", 2026);
    const sitz = {
      rolle: "leitung",
      person: { id: "l1", rolle: "leitung" },
      mandant: { id: "m-si", branche: "sicherheit", pakete: ["sicherheit"], einstellungen: { ruhezeit: 11 } },
    };

    const defaultHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      sitz,
      initialRegelwerk: f26,
      eingebettet: true,
    }));
    expect(defaultHtml).toContain(`Stichtag: ${fDatum(heute())}`);

    // Geltungslücke + vorherige/nächste Fassung + abgelaufen + manipulierte Prüfsumme
    const f27Spaet = regelwerkFuerJahr("sicherheit", 2027, { gueltigAb: "2027-01-05" });
    const lueckeHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      sitz,
      initialRegelwerk: f26,
      initialRegelwerke: [
        eintragVon(f26, { pruefsumme: "0".repeat(64) }),
        eintragVon(f27Spaet),
      ],
      stichtag: "2027-01-02",
      eingebettet: true,
    }));
    expect(lueckeHtml).toContain("abgelaufen");
    expect(lueckeHtml).toContain("Geltungslücke");
    expect(lueckeHtml).toContain("Vorherige Fassung:");
    expect(lueckeHtml).toContain("Nächste Fassung:");
    expect(lueckeHtml).toContain("Integritätswarnung (Prüfsumme)");
    expect(lueckeHtml).toContain("Prüfsummenabweichung");

    // Noch nicht gültig + Überlappung
    const f26Lang = regelwerkFuerJahr("sicherheit", 2026, { gueltigBis: "2027-01-10" });
    const f27Neu = regelwerkFuerJahr("sicherheit", 2027);
    const nochNichtHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      sitz,
      initialRegelwerk: f27Neu,
      initialRegelwerke: [eintragVon(f26Lang), eintragVon(f27Neu)],
      stichtag: "2025-12-31",
      eingebettet: true,
    }));
    expect(nochNichtHtml).toContain("noch nicht gültig");
    expect(nochNichtHtml).toContain("Überlappung");
  });

  it("pruefeGespeicherteIntegritaet erkennt Server-Flags und Prüfsummenabweichungen ohne Fehlalarm", () => {
    const f26 = regelwerkFuerJahr("sicherheit", 2026);
    expect(pruefeGespeicherteIntegritaet([eintragVon(f26)])).toEqual([]);
    expect(pruefeGespeicherteIntegritaet([{ id: f26.id, name: f26.name, regelwerk: f26 }])).toEqual([]);
    expect(pruefeGespeicherteIntegritaet([], { integritaetOk: false })).toHaveLength(1);
    expect(pruefeGespeicherteIntegritaet([], { integritaetsWarnungen: ["Prüfsumme beschädigt"] })).toEqual(["Prüfsumme beschädigt"]);
    expect(pruefeGespeicherteIntegritaet([], { integritaet: { ok: false, fehlerAnzahl: 1, warnungen: [{ id: f26.id, code: "PRUEFSUMME_ABWEICHUNG", warnung: "Abweichung erkannt" }] } })).toEqual(["Abweichung erkannt"]);
    expect(pruefeGespeicherteIntegritaet([], { integritaet: { ok: false, fehlerAnzahl: 1, warnungen: [] } })).toHaveLength(1);
    expect(pruefeGespeicherteIntegritaet([eintragVon(f26, { integritaetOk: false, integritaetWarnung: "Detailwarnung" })])[0]).toContain("Detailwarnung");
    expect(pruefeGespeicherteIntegritaet([eintragVon(f26, { pruefsummeOk: false })])).toHaveLength(1);
    expect(pruefeGespeicherteIntegritaet([eintragVon(f26, { pruefsumme: "f".repeat(64) })])).toHaveLength(1);
  });
});

describe("W28-PB35-UI — Gap #3: Nachfolgefassung anlegen & Löschen", () => {
  it("klont auf kollisionsfreie ID, übernimmt Legacy-gueltigVon als Jahresbasis und setzt Prüfstatus zurück", () => {
    const alt = regelwerkFuerJahr("pflege", 2026);
    delete alt.gueltigAb;
    alt.gueltigVon = "2026-01-01";
    alt.gueltigBis = null;
    alt.pruefstatus = "geprueft";
    alt.grundgeruest = false;

    const folge = erstelleNachfolgefassung(alt, [alt], "2026-06-01");
    expect(folge.id).toBe("paket-pflege-2027");
    expect(folge.vorgaengerId).toBe(alt.id);
    expect(folge.vorgaengerVersion).toBe(alt.version);
    expect(folge.gueltigAb).toBe("2027-01-01");
    expect("gueltigVon" in folge).toBe(false);
    expect(folge.gueltigBis).toBe("2027-12-31");
    expect(folge.pruefstatus).toBe("vorlaeufig");
    expect(folge.grundgeruest).toBe(true);
    expect(validiereBranchenregelwerk(folge).ok).toBe(true);

    const kollision = erstelleNachfolgefassung(alt, [alt, folge], "2026-06-01");
    expect(kollision.id).toBe("paket-pflege-2027-2");
    expect(validiereBranchenregelwerk(kollision).ok).toBe(true);
  });

  it("verdrahtet Nachfolge- und Löschknopf mit Bestätigung und aktion: loeschen", async () => {
    const f26 = regelwerkFuerJahr("sicherheit", 2026);
    const html = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      sitz: { rolle: "leitung", person: { id: "l1", rolle: "leitung" }, mandant: { id: "m-si", branche: "sicherheit", pakete: ["sicherheit"], einstellungen: {} } },
      initialRegelwerk: f26,
      initialRegelwerke: [eintragVon(f26)],
      stichtag: "2026-12-31",
      eingebettet: true,
    }));
    expect(html).toContain("Nachfolgefassung anlegen");
    expect(html).toContain("Regelwerk löschen");

    const editorQuelle = await readFile(path.join(WURZEL, "src/ansichten/BranchenregelwerkeEditor.jsx"), "utf8");
    expect(editorQuelle).toContain('serverAktion("loeschen", { id: zielId, stichtag: effektiverStichtag })');
  });
});

describe("W28-PB35-UI — Gap #4: Betriebsrat Nur-Lesen-Pfad", () => {
  it("erlaubt betriebsrat in navigation.js nur konsistent und rendert in App.jsx/Editor strikt read-only & PII-frei", async () => {
    expect(betriebAnsichtErlaubt({ rolle: "kunde", zugangRolle: "betriebsrat", person: { id: "br1", rolle: "betriebsrat" }, mandant: { personen: [] } })).toBe(true);
    expect(betriebAnsichtErlaubt({ rolle: "kunde", zugangRolle: "planer", person: { id: "br1", rolle: "betriebsrat" }, mandant: { personen: [] } })).toBe(false);
    expect(betriebAnsichtErlaubt({ rolle: "kunde", zugangRolle: "betriebsrat", person: { id: "p1", rolle: "planer" }, mandant: { personen: [] } })).toBe(false);

    const appQuelle = await readFile(path.join(WURZEL, "src/App.jsx"), "utf8");
    const betriebIdx = appQuelle.indexOf("function Betrieb({ sitz, akt })");
    const orgEditEnde = appQuelle.indexOf("const p = preis(sitz.db, m);", betriebIdx);
    const nichtOrgEditBlock = appQuelle.slice(betriebIdx, orgEditEnde);
    expect(nichtOrgEditBlock).toContain('sitz.person?.rolle === "betriebsrat"');
    expect(nichtOrgEditBlock).toContain("BranchenregelwerkeEditor");
    expect(appQuelle.slice(orgEditEnde, orgEditEnde + 6000)).not.toContain('["leitung", "planer", "betriebsrat"]');

    const f26 = regelwerkFuerJahr("klinik", 2026);
    const brHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      sitz: {
        rolle: "kunde",
        zugangRolle: "betriebsrat",
        person: { id: "br1", rolle: "betriebsrat", vorname: "BrGeheimVor", nachname: "BrGeheimNach" },
        mandant: {
          id: "m-kl",
          branche: "klinik",
          pakete: ["klinik"],
          einstellungen: { ruhezeit: 11 },
          personen: [{ id: "p1", vorname: "ErikaGeheim", nachname: "Testperson", personalnummer: "PN-88888" }],
        },
      },
      initialRegelwerk: f26,
      initialRegelwerke: [eintragVon(f26)],
      stichtag: "2026-06-01",
      eingebettet: true,
    }));
    expect(brHtml).toContain("Betriebsrat, ohne personenbezogene Daten");
    for (const verboten of ["Gegen Server prüfen", "Speichern", "Nachfolgefassung anlegen", "Regelwerk löschen", "Auf Grundgerüst zurücksetzen", "JSON-Text importieren", "JSON-Datei wählen"]) {
      expect(brHtml).not.toMatch(new RegExp(`<button\\b[^>]*>[^<]*${verboten}[^<]*</button>`));
    }
    for (const pii of ["BrGeheimVor", "BrGeheimNach", "ErikaGeheim", "Testperson", "PN-88888"]) {
      expect(brHtml).not.toContain(pii);
    }
  });
});

describe("W28-PB35-UI — Gap #6 (UI): Importvorschau (uebernehmen: false) & Überschreibschutz", () => {
  it("formuliert Überschreib-, Verwerfen- und Befund-Bestätigung deterministisch und ruft zuerst uebernehmen: false auf", async () => {
    const rw = regelwerkFuerJahr("sicherheit", 2026);
    const exp = exportiereBranchenregelwerk(rw, { exportiertAm: "2026-12-27T00:00:00Z" });
    expect(exp.ok).toBe(true);

    const serverUeberschreibt = importBestaetigungsText({
      regelwerk: rw,
      ueberschreibt: true,
      ungespeichert: true,
      offeneAnzahl: 12,
      konfliktAnzahl: 2,
      ueberlappungsAnzahl: 1,
      istLokal: false,
    });
    expect(serverUeberschreibt).toContain("übernehmen und speichern");
    expect(serverUeberschreibt).toContain("wird dabei überschrieben");
    expect(serverUeberschreibt).toContain("Ungespeicherte Änderungen im Editor werden verworfen");
    expect(serverUeberschreibt).toContain("12 offene Pflegefelder");
    expect(serverUeberschreibt).toContain("2 Konflikt(e)");
    expect(serverUeberschreibt).toContain("1 Überlappung(en)");

    const lokalText = importBestaetigungsText({ regelwerk: rw, ueberschreibt: false, ungespeichert: false, offeneAnzahl: 5, istLokal: true });
    expect(lokalText).toContain("lokal in den Editor übernehmen");
    expect(lokalText).not.toContain("überschrieben");

    const editorQuelle = await readFile(path.join(WURZEL, "src/ansichten/BranchenregelwerkeEditor.jsx"), "utf8");
    const importBlock = editorQuelle.slice(editorQuelle.indexOf("const importAusText"), editorQuelle.indexOf("const dateiGewaehlt"));
    expect(importBlock).toContain("uebernehmen: false");
    expect(importBlock).toContain("uebernehmen: true");
    expect(importBlock).toContain("setBestaetigung(");
    expect(importBlock).toContain("mitVerwerfenSchutz(");
    expect(importBlock.indexOf("uebernehmen: false")).toBeLessThan(importBlock.indexOf("uebernehmen: true"));
  });
});

describe("W28-PB35-UI — Gap #7: gueltigAb / gueltigVon Normalisierung", () => {
  it("zeigt gueltigVon als Fallback im Gültig-ab-Feld und entfernt gueltigVon beim Ändern", () => {
    const rw = regelwerkFuerJahr("sicherheit", 2026);
    delete rw.gueltigAb;
    rw.gueltigVon = "2026-01-01";

    expect(regelwerkGueltigAbAnzeige(rw)).toBe("2026-01-01");
    const html = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      initialRegelwerk: rw,
      darfSchreibenOverride: true,
      eingebettet: true,
    }));
    expect(html).toMatch(/aria-label="Gültig ab"[^>]*value="2026-01-01"|value="2026-01-01"[^>]*aria-label="Gültig ab"/);

    const aktualisiert = setzeGueltigAbNormalisiert(rw, "2026-02-01");
    expect(aktualisiert.gueltigAb).toBe("2026-02-01");
    expect("gueltigVon" in aktualisiert).toBe(false);
    expect(aktualisiert.pruefstatus).toBe("vorlaeufig");
    expect(aktualisiert.grundgeruest).toBe(true);
    expect(validiereBranchenregelwerk(aktualisiert).ok).toBe(true);

    const geleert = setzeGueltigAbNormalisiert(rw, "");
    expect(geleert.gueltigAb).toBeNull();
    expect("gueltigVon" in geleert).toBe(false);
    expect(validiereBranchenregelwerk(geleert).ok).toBe(true);
  });
});

describe("W28-PB35-UI — Gap #9: Ganzzahl-Validierung in feldGrenzen & feldFehlerText", () => {
  it("lehnt Dezimalwerte für maxNachtschichtenFolge und gesetzliche Ganzzahlfelder ab", () => {
    expect(feldGrenzen("schichtKorridore", "maxNachtschichtenFolge").ganzzahl).toBe(true);
    expect(feldGrenzen("schichtKorridore", "gesetzlichAusgleichWochenMax").ganzzahl).toBe(true);
    expect(feldGrenzen("ausgleich", "ersatzruhetagSonntagTage").ganzzahl).toBe(true);
    expect(feldGrenzen("ausgleich", "ersatzruhetagFeiertagWochen").ganzzahl).toBe(true);
    expect(feldGrenzen("ausgleich", "mindestSonntageFreiImJahr").ganzzahl).toBe(true);

    expect(feldFehlerText({ wert: 3.5, einheit: "tage", quelle: "tarif_oder_betrieb" }, "schichtKorridore", "maxNachtschichtenFolge"))
      .toBe("Bitte eine ganze Zahl zwischen 1 und 31 eingeben.");
    expect(feldFehlerText({ wert: 3, einheit: "tage", quelle: "tarif_oder_betrieb" }, "schichtKorridore", "maxNachtschichtenFolge"))
      .toBe("");
    expect(feldFehlerText({ wert: null, einheit: "tage", quelle: "tarif_oder_betrieb" }, "schichtKorridore", "maxNachtschichtenFolge"))
      .toBe("");
    expect(feldFehlerText({ wert: 0.5, einheit: "tage", quelle: "tarif_oder_betrieb" }, "schichtKorridore", "maxNachtschichtenFolge"))
      .toBe("Der Wert muss mindestens 1 sein.");

    const dezimalRw = regelwerkFuerJahr("sicherheit", 2026);
    dezimalRw.schichtKorridore.maxNachtschichtenFolge.wert = 3.5;
    const html = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      initialRegelwerk: dezimalRw,
      darfSchreibenOverride: true,
      eingebettet: true,
    }));
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain("Bitte eine ganze Zahl zwischen 1 und 31 eingeben.");
  });
});

describe("W28-PB35-UI — Gap #10: Roheingabe-Sperre & Server-Diagnosen", () => {
  it("normalisiert alle Server-Diagnosen (validierung.fehler, arbzgVerstoesse, konfliktErklaerung, planpruefung, ueberlappungen)", () => {
    const diag = extrahiereServerDiagnose({
      ok: false,
      code: "ARBZG_VERLETZUNG",
      validierung: {
        fehler: ["Schemafehler A"],
        arbzgVerstoesse: ["Ruhezeit unter 11 h"],
        offenePflegefelder: { anzahl: 4 },
      },
      fehlerListe: ["Importfehler X"],
      konfliktErklaerung: {
        zusammenfassung: "Gesetzlicher Vorrang.",
        konflikte: [{ text: "Ruhezeit-Konflikt", schwere: "fehler", erklaerung: "ArbZG gilt.", rechtsgrundlage: "§ 5 ArbZG" }],
      },
      planpruefung: {
        status: "verletzt",
        sperrt: true,
        befunde: [{ bezeichnung: "Ruhezeit", text: "Nur 9 Std.", stufe: "recht", sperrt: true }],
      },
      ueberlappungen: [{ text: "Überlappung 2026/2027" }],
    }, { aktion: "pruefen", ok: false });

    expect(diag.ok).toBe(false);
    expect(diag.code).toBe("ARBZG_VERLETZUNG");
    expect(diag.validierungFehler).toEqual(["Schemafehler A"]);
    expect(diag.arbzgVerstoesse).toEqual(["Ruhezeit unter 11 h"]);
    expect(diag.fehlerListe).toEqual(["Importfehler X"]);
    expect(diag.konfliktErklaerung.konflikte).toHaveLength(1);
    expect(diag.planpruefung.status).toBe("verletzt");
    expect(diag.planpruefung.sperrt).toBe(true);
    expect(diag.ueberlappungen).toHaveLength(1);
    expect(diag.offeneAnzahl).toBe(4);
  });

  it("sperrt Gegen Server prüfen bei ungültiger Roheingabe und rendert Server-Diagnose-Felder", async () => {
    const editorQuelle = await readFile(path.join(WURZEL, "src/ansichten/BranchenregelwerkeEditor.jsx"), "utf8");
    expect(editorQuelle).toContain("const hatUngueltigeRoheingabe = Object.keys(roheingaben).length > 0;");
    expect(editorQuelle).toContain("disabled={laeuft || !darfSchreiben || hatUngueltigeRoheingabe}");
    expect(editorQuelle).toContain("Server-Diagnose");
    expect(editorQuelle).toContain("ArbZG-Verstöße");
    expect(editorQuelle).toContain("Validierungsfehler vom Server");
    expect(editorQuelle).toContain("serverPruefErgebnis.konfliktErklaerung");
    expect(editorQuelle).toContain("serverPruefErgebnis.planpruefung.befunde");
  });
});

describe("W28-PB35-UI — Gap #14: pebemEingabe.versorgungsform Re-Sync & Crystal-Schranken", () => {
  it("nutzt setzeZustand konsistent nach Server-Speichern/Import, lokaler Vorschau und Nachfolgefassung", async () => {
    const editorQuelle = await readFile(path.join(WURZEL, "src/ansichten/BranchenregelwerkeEditor.jsx"), "utf8");
    expect(editorQuelle).toContain("const { basisBehalten = false, exportSumme: neueSumme = \"\", serverDiagnose = null } = optionen;");
    expect(editorQuelle).toContain("setzeZustand(d.regelwerk, hinweisText,");
    expect(editorQuelle).toContain("{ basisBehalten: true, exportSumme: imp.pruefsumme }");
    expect(editorQuelle).toContain("{ basisBehalten: true }");

    // Crystal 1.5 Guard: 0 Inline-Stile, 0 Farb-Literale, 0 window.confirm/prompt, 0 Versionslabels
    const ohneKommentar = editorQuelle.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(ohneKommentar).not.toMatch(/style\s*=\s*\{\{/);
    expect(ohneKommentar).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(ohneKommentar).not.toMatch(/window\.(?:confirm|prompt)\s*\(/);

    const html = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      initialVorlageId: "ambulante_pflege",
      darfSchreibenOverride: true,
      eingebettet: true,
    }));
    expect(html).toContain('value="ambulant"');
    expect(html).not.toMatch(/\b(?:PB-35|W12|P31|Crystal\s+1\.\d|Version\s+\d|v\d+\.\d+)\b/i);
  });

  it("zeigt im Demo-Modus ein dauerhaftes schreibgeschütztes Hinweisfeld und blendet es sonst aus", () => {
    const f26 = regelwerkFuerJahr("sicherheit", 2026);
    const demoHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      sitz: {
        demo: true,
        rolle: "leitung",
        person: { id: "l1", rolle: "leitung" },
        mandant: { id: "m-si", branche: "sicherheit", pakete: ["sicherheit"], einstellungen: { ruhezeit: 11 } },
      },
      initialRegelwerk: f26,
      eingebettet: true,
    }));
    expect(demoHtml).toContain("Demo · schreibgeschützt");
    expect(demoHtml).toContain("Vorführbetrieb (schreibgeschützt)");
    expect(demoHtml).toContain("nicht gespeichert oder aktiviert werden.");

    const normalHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      sitz: {
        demo: false,
        rolle: "leitung",
        person: { id: "l1", rolle: "leitung" },
        mandant: { id: "m-si", branche: "sicherheit", pakete: ["sicherheit"], einstellungen: { ruhezeit: 11 } },
      },
      initialRegelwerk: f26,
      eingebettet: true,
    }));
    expect(normalHtml).not.toContain("Vorführbetrieb (schreibgeschützt)");
    expect(normalHtml).not.toContain("Demo · schreibgeschützt");
  });
});

describe("W18-02 PB-35 Editor-Regressionen (7 W17-06-Bugs)", () => {
  it("rendert Bewohner-Felder PG 1–5, alle 15 § 113c-VZÄ-Obergrenzen und step=0.0001 nur für vollstationäre Pflege", () => {
    const pflegeHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      initialVorlageId: "pflege",
      darfSchreibenOverride: true,
      eingebettet: true,
    }));
    for (let pg = 1; pg <= 5; pg += 1) {
      expect(pflegeHtml).toContain(`Bewohner PG ${pg}`);
      expect(pflegeHtml).toMatch(new RegExp(`id="[^"]*-pebem-bewohner-pg${pg}"[^>]*step="1"|step="1"[^>]*id="[^"]*-pebem-bewohner-pg${pg}"`));
      expect(pflegeHtml).toMatch(new RegExp(`id="[^"]*-pebem-ah-pg${pg}"[^>]*step="0\\.0001"|step="0\\.0001"[^>]*id="[^"]*-pebem-ah-pg${pg}"`));
    }
    expect(pflegeHtml).toMatch(/id="[^"]*-pebem-ziel"[^>]*step="0\.0001"|step="0\.0001"[^>]*id="[^"]*-pebem-ziel"/);
    expect(pflegeHtml).not.toMatch(/bundesanhaltswerte|0 null-Felder/i);
    expect(pflegeHtml).toContain("15 gesetzliche Richtwerte");

    // Alle 15 gesetzlichen VZÄ-Obergrenzen (3 Qualifikationsstufen × PG 1–5) im deutschen Dezimalformat sichtbar
    for (const gruppe of ["hilfskraftOhneAusbildung", "assistenzMinEinJahr", "fachkraft"]) {
      for (const pg of ["pg1", "pg2", "pg3", "pg4", "pg5"]) {
        const formatiert = PEBEM_BUNDESANHALTSWERTE_S113C[gruppe][pg].toFixed(4).replace(".", ",");
        expect(pflegeHtml, `${gruppe}.${pg}`).toContain(formatiert);
      }
    }

    // Gemischte Basisvorlage avr-diakonie-rahmen startet im Prüfkontext "ambulant" -> Bewohner PG 1–5 bleiben verborgen
    const avrHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      initialVorlageId: "avr-diakonie-rahmen",
      darfSchreibenOverride: true,
      eingebettet: true,
    }));
    expect(avrHtml).not.toContain("Bewohner PG 1");
    expect(avrHtml).not.toContain("-pebem-bewohner-pg1");

    // Ambulante Pflege (FN-12): weder PG-Bewohnerfelder noch § 113c-VZÄ-Obergrenzen
    const ambHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      initialVorlageId: "ambulante_pflege",
      darfSchreibenOverride: true,
      eingebettet: true,
    }));
    expect(ambHtml).not.toContain("15 gesetzliche Richtwerte");
    expect(ambHtml).not.toContain("Erfasste Bewohner gesamt");
    expect(ambHtml).not.toMatch(/bundesanhaltswerte|0 null-Felder/i);
    for (let pg = 1; pg <= 5; pg += 1) {
      expect(ambHtml).not.toContain(`Bewohner PG ${pg}`);
      expect(ambHtml).not.toContain(`-pebem-bewohner-pg${pg}`);
    }

    // Auch andere nicht-vollstationäre Formen (gemischt, teilstationaer, etc.) dürfen pebemKonfigAktiv nicht öffnen
    for (const form of ["teilstationaer", "tagespflege", "nachtpflege", "gemischt", "beides"]) {
      const rw = vorlageFuerBranchenpaket("pflege");
      rw.pflegePersonalbemessungS113c.versorgungsform = form;
      const nichtStatHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
        initialRegelwerk: rw,
        darfSchreibenOverride: true,
        eingebettet: true,
      }));
      expect(nichtStatHtml, form).not.toContain("15 gesetzliche Richtwerte");
      expect(nichtStatHtml, form).not.toContain("Bewohner PG 1");
      expect(nichtStatHtml, form).not.toContain("-pebem-bewohner-pg1");
    }

    // Frische Vorlage mit gleicher ID wie gespeichertes Regelwerk warnt vor Überschreiben
    const vorlageAvr = vorlageFuerBranchenpaket("pflege");
    const kollHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      initialRegelwerk: vorlageAvr,
      initialRegelwerke: [eintragVon(vorlageAvr)],
      darfSchreibenOverride: true,
      eingebettet: true,
    }));
    expect(kollHtml).toContain("Speichern erfordert eine Überschreib-Bestätigung.");
  });

  it("verdrahtet ID-Kollisionswarnung vor Speichern, Reset von serverPruefErgebnis/pebemEingabe und stabile useEffect-Abhängigkeiten", async () => {
    const quelle = await readFile(path.join(WURZEL, "src/ansichten/BranchenregelwerkeEditor.jsx"), "utf8");

    // (2) Überschreibschutz beim Speichern auf kollidierende fremde Regelwerks-ID oder ungespeicherte Vorlage
    expect(quelle).toContain("const [basisAusGespeichert, setBasisAusGespeichert] = useState(false);");
    expect(quelle).toContain("const speichernAnfragen = () => {");
    expect(quelle).toContain("const fremdeIdKollision = Boolean(kollision && (!basisAusGespeichert || String(basisRegelwerk?.id || \"\").trim() !== zielId));");
    expect(quelle).toContain('aktionLabel: "Ja, überschreiben und speichern"');
    expect(quelle).toContain("onClick={speichernAnfragen}");
    expect(quelle).toContain("Speichern erfordert eine Überschreib-Bestätigung.");

    // (3) Veraltetes serverPruefErgebnis bei Formular- und ID-Änderungen leeren
    expect(quelle).toContain("const leereServerDiagnose = () => {");
    expect(quelle).toContain("const aktualisiereRegelwerk = (updater) => {");
    expect(quelle.match(/\bsetRegelwerk\(/g) || []).toHaveLength(2);

    // (6) pebemEingabe beim Vorlagenwechsel vollständig zurücksetzen
    expect(quelle).toContain("function leerePebemEingabe(");
    expect(quelle).toContain("setPebemEingabe(leerePebemEingabe(");

    // (7) useEffect hängt an stabilen Primitiva statt an Objektreferenz sitz / Arrayreferenz initialRegelwerke
    expect(quelle).toContain("typeof sitz.mandant.id === \"number\"");
    expect(quelle).toContain("typeof sitz.person.id === \"number\"");
    const fetchEffectStart = quelle.indexOf("useEffect(() => {\n    if (!fetcher");
    expect(fetchEffectStart).toBeGreaterThan(-1);
    const effectBlock = quelle.slice(fetchEffectStart, quelle.indexOf("const validierung = useMemo("));
    expect(effectBlock).toContain("sitzMandantId");
    expect(effectBlock).toContain("sitzPersonId");
    expect(effectBlock).toContain("sitzDemoFlag");
    expect(effectBlock).toContain("hatInitialRegelwerke");
    expect(effectBlock).not.toMatch(/\bArray\.isArray\(initialRegelwerke\)/);
    expect(effectBlock).not.toMatch(/\bsitz\b/);
  });
});
