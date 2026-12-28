/* ==========================================================================
   W-B21 (Journey B UX/A11y Polish):
     1. DEF-B-02: Personalakte zeigt einen Crystal-1.5-Abschnitt „Verfügbarkeit“
        mit ehrlicher Zusammenfassung des 7×3-Rasters (server/lib/engine/einsatz.mjs)
        und RBAC-konformer Bearbeitung:
          - leitung / planer / kunde (SCHREIBEN_VOLL + staff.edit): bearbeiten
          - mitarbeiter / subplaner (SELBST_FELDER, eigene Person): bearbeiten
          - subplaner (fremde Person) / betriebsrat (Prüfzugang): nur lesend
          - fehlende Sicht auf fremde Person: kein irreführendes „Uneingeschränkt“
     2. DEF-B-03: Unterleiste (.utab) in src/gestalt/rahmen.jsx trennt {label} und
        <Zaehler /> durch ein Leerzeichen, sodass textContent „Prüfung 18“ statt
        „Prüfung18“ lautet (ohne nachlaufendes Leerzeichen bei n === 0).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Personalakte } from "../src/ansichten/personalakte.jsx";
import { Kopfblock } from "../src/gestalt/rahmen.jsx";
import { BEREICHE } from "../src/app/navigation.js";
import { demobestand } from "../src/lib/fachlogik.js";
import { zusammenfuehren } from "../server/lib/rechte.mjs";
import { aktionenZeiterfassung } from "../src/app/aktionen/zeiterfassung.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");
const nurText = (html) => html.replace(/<[^>]+>/g, "");
const leerAkt = new Proxy({}, { get: () => () => {} });

const sitzFuer = (m, akteur, zugangRolle = akteur.rolle) => ({
  rolle: "kunde",
  zugangRolle,
  mandant: m,
  person: akteur,
  db: { mandanten: [m], session: { mandantId: m.id, personId: akteur.id, rolle: zugangRolle } },
});

const akteHtml = (m, akteur, zielId, zugangRolle = akteur.rolle) => renderToStaticMarkup(h(Personalakte, {
  sitz: sitzFuer(m, akteur, zugangRolle),
  personId: zielId,
  ym: "2026-11",
  onClose: () => {},
  akt: leerAkt,
}));

describe("DEF-B-02: Personalakte Abschnitt Verfügbarkeit (Crystal 1.5 & RBAC)", () => {
  it("zeigt für leitung/planer/kunde bei fremder Person Zusammenfassung + Bearbeiten-Knopf", () => {
    const m = structuredClone(demobestand().mandanten[0]);
    const ziel = m.personen.find((p) => p.rolle === "mitarbeiter" && !p.springer);
    ziel.verfuegbarkeit = {
      aktiv: true,
      raster: Array.from({ length: 21 }, (_, i) => i !== 0 && i !== 17), // Mo Vormittag & Sa Nacht gesperrt
    };
    const leitung = m.personen.find((p) => p.rolle === "leitung");
    const planer = m.personen.find((p) => p.rolle === "planer");
    expect(leitung && planer && ziel).toBeTruthy();

    for (const [akteur, zr] of [[leitung, "leitung"], [planer, "planer"], [leitung, "kunde"]]) {
      const html = akteHtml(m, akteur, ziel.id, zr);
      expect(html, zr).toContain('data-testid="personalakte-verfuegbarkeit"');
      expect(html, zr).toContain("19 von 21 frei");
      expect(html, zr).toContain("Mo Vormittag, Sa Nacht");
      expect(html, zr).toContain("Verfügbarkeit bearbeiten");
    }
  });

  it("meldet uneingeschränkte, knappe (< 8) und komplett gesperrte (0) Raster ehrlich", () => {
    const m = structuredClone(demobestand().mandanten[0]);
    const leitung = m.personen.find((p) => p.rolle === "leitung");
    const ziel = m.personen.find((p) => p.rolle === "mitarbeiter" && !p.springer);

    ziel.verfuegbarkeit = { aktiv: false, raster: Array(21).fill(true) };
    const freiHtml = akteHtml(m, leitung, ziel.id);
    expect(freiHtml).toContain("Uneingeschränkt");
    expect(freiHtml).toContain("Jederzeit einsetzbar");

    ziel.verfuegbarkeit = { aktiv: true, raster: Array.from({ length: 21 }, (_, i) => i < 5) };
    const knappHtml = akteHtml(m, leitung, ziel.id);
    expect(knappHtml).toContain("5 von 21 frei");
    expect(knappHtml).toContain("Einplanung kaum möglich");

    ziel.verfuegbarkeit = { aktiv: true, raster: Array(21).fill(false) };
    const nullHtml = akteHtml(m, leitung, ziel.id);
    expect(nullHtml).toContain("0 von 21 frei");
    expect(nullHtml).toContain("Alle 21 wöchentlichen Zeitfenster sind gesperrt.");
  });

  it("respektiert RBAC: eigene Person bearbeitbar (außer BR), subplaner-fremd & BR nur lesend, verborgen bleibt aus", () => {
    const m = structuredClone(demobestand().mandanten[0]);
    const ma = m.personen.find((p) => p.rolle === "mitarbeiter" && !p.springer);
    const andere = m.personen.find((p) => p.rolle === "mitarbeiter" && p.id !== ma.id);
    const sub = m.personen.find((p) => p.rolle === "subplaner");
    const br = m.personen.find((p) => p.rolle === "betriebsrat");
    expect(ma && andere && sub && br).toBeTruthy();

    ma.imSchichtdienst = true;
    const eigenMa = akteHtml(m, ma, ma.id);
    expect(eigenMa).toContain('data-testid="personalakte-verfuegbarkeit"');
    expect(eigenMa).toContain("Verfügbarkeit bearbeiten");

    const brEigen = akteHtml(m, br, br.id);
    expect(brEigen).toContain('data-testid="personalakte-verfuegbarkeit"');
    expect(brEigen).not.toContain("Verfügbarkeit bearbeiten");
    expect(brEigen).toContain("Nur lesend (Prüfzugang).");

    const fremdOhne = structuredClone(m);
    const andereOhne = fremdOhne.personen.find((p) => p.id === andere.id);
    delete andereOhne.verfuegbarkeit;
    const brFremd = akteHtml(fremdOhne, br, andere.id);
    expect(brFremd).not.toContain('data-testid="personalakte-verfuegbarkeit"');

    const subKollege = m.personen.find((p) => p.id !== sub.id && p.bereich === sub.bereich && p.rolle === "mitarbeiter");
    expect(subKollege).toBeTruthy();
    const subFremd = akteHtml(m, sub, subKollege.id);
    expect(subFremd).toContain('data-testid="personalakte-verfuegbarkeit"');
    expect(subFremd).not.toContain("Verfügbarkeit bearbeiten");
    expect(subFremd).toContain("Nur lesend");
  });

  it("Persistenz über zusammenfuehren: leitung/planer fremd OK, mitarbeiter eigen OK, subplaner fremd & BR abgewiesen", () => {
    const db0 = structuredClone(demobestand());
    const m0 = db0.mandanten[0];
    const leitung = m0.personen.find((p) => p.rolle === "leitung");
    const planer = m0.personen.find((p) => p.rolle === "planer");
    const ma = m0.personen.find((p) => p.rolle === "mitarbeiter" && !p.springer);
    const sub = m0.personen.find((p) => p.rolle === "subplaner");
    const br = m0.personen.find((p) => p.rolle === "betriebsrat");
    const neuRaster = { aktiv: true, raster: Array.from({ length: 21 }, (_, i) => i !== 2) };

    const anwenden = (akteur, zielId, v) => {
      let stand = structuredClone(m0);
      const akt = aktionenZeiterfassung({
        mUpd: (fn) => { stand = fn(stand); },
        sitz: { person: akteur, mandant: stand },
        setVerfDlg: () => {},
        setNwDlg: () => {},
        ref: { current: null },
        k: "",
        SP: {},
        melde: () => {},
        betriebJetzt: () => stand,
        serverstandNachladen: async () => {},
      });
      akt.setzeVerfuegbarkeit(zielId, v);
      return zusammenfuehren({ mandanten: [m0] }, { mandanten: [stand] }, {
        rolle: akteur.rolle, person: akteur.id, mandant: m0.id,
      });
    };

    for (const akteur of [leitung, planer]) {
      const r = anwenden(akteur, ma.id, neuRaster);
      expect(r.verweigert, akteur.rolle).toBeUndefined();
      expect(r.mandanten[0].personen.find((p) => p.id === ma.id).verfuegbarkeit, akteur.rolle).toEqual(neuRaster);
    }

    const rEigen = anwenden(ma, ma.id, neuRaster);
    expect(rEigen.verweigert).toBeUndefined();
    expect(rEigen.mandanten[0].personen.find((p) => p.id === ma.id).verfuegbarkeit).toEqual(neuRaster);

    const rSubFremd = anwenden(sub, ma.id, neuRaster);
    expect(rSubFremd.verweigert).toBeTruthy();

    const rBrEigen = anwenden(br, br.id, neuRaster);
    expect(rBrEigen).toBeNull();
  });

  it("enthält keine literalen ✓/✕ in den geänderten Quelldateien", () => {
    for (const rel of ["src/ansichten/personalakte.jsx", "src/gestalt/rahmen.jsx"]) {
      const s = lies(rel);
      expect(s, rel).not.toMatch(/✓/);
      expect(s, rel).not.toMatch(/✕/);
    }
  });
});

describe("DEF-B-03: Unterleiste (.utab) trennt Label und Zähler durch Leerzeichen", () => {
  const bereichPruefung = BEREICHE.filter((b) => b.id === "auswertung");
  const kopf = (zaehler) => renderToStaticMarkup(h(Kopfblock, {
    betrieb: "Betrieb",
    bereiche: bereichPruefung,
    aktiveView: "pruef",
    zaehler,
    zaehlerWarn: {},
    konto: { name: "A B", kurz: "AB", rolle: "Leitung" },
    breit: true,
    onAnsicht: () => {},
  }));

  it("rendert „Prüfung 18“ statt „Prüfung18“ bei Zähler > 0", () => {
    const html = kopf({ pruef: 18 });
    expect(html).toContain('Prüfung <span class="uzahl">18</span>');
    const match = html.match(/<button type="button" class="utab on"[^>]*>([\s\S]*?)<\/button>/);
    expect(match).toBeTruthy();
    expect(nurText(match[1])).toBe("Prüfung 18");
  });

  it("fügt kein nachlaufendes Leerzeichen ein, wenn Zähler 0 ist", () => {
    const html = kopf({});
    expect(html).toContain('>Prüfung</button>');
    expect(html).not.toContain('>Prüfung </button>');
  });
});
