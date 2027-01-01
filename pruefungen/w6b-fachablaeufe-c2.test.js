/* ==========================================================================
   W6-B FACHABLÄUFE C2 — gezielte Fachablaufprüfungen für:
     1. governance-gutachten (GOVERNANCE_AN, GUTACHTEN_AN, NACHRICHTENWERKSTATT_AN)
     2. hilfe (Suche & Anzeige; Gateway/Antwortdienst bleibt aus)
     3. rechtliches (Anzeige, Entwurfskennzeichnung; B-03 bleibt geschlossen)
     4. werkzeug/branchschutz-pruefen.mjs & docs/CENTRIC-STAND.md
   zeit-ok: festes Datum HEUTE für deterministische Fachablaufproben; keine Uhr.
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { GOVERNANCE_AN } from "../server/funktionen/governance.mjs";
import { GUTACHTEN_AN } from "../server/funktionen/gutachten.mjs";
import { NACHRICHTENWERKSTATT_AN } from "../server/funktionen/nachrichtenwerkstatt.mjs";
import { governanceBlaetter } from "../server/lib/intelligence/governance.mjs";
import { kiSteuerungLesen } from "../server/lib/ki-steuerung.mjs";
import { RANGFOLGE } from "../server/lib/engine/planer.mjs";
import { nachrichtenEntwurf, UEBERSETZUNG_FREIGABE_HINWEIS, UEBERSETZUNG_HINWEIS } from "../server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs";
import { herkunftKennzeichnung, herkunftAusAntwort } from "../server/lib/intelligence/herkunft.mjs";
import { WerkstattEntwurf, WERKSTATT_TEXTE } from "../src/ansichten/intelligence/NachrichtenWerkstatt.jsx";
import { verbesserungHolen } from "../src/ansichten/intelligence/Gutachten.jsx";
import { hilfeBeantworten, HILFE_ART } from "../server/lib/intelligence/hilfe/assistent.mjs";
import { korpusFuerRolle } from "../server/lib/intelligence/hilfe/korpus.mjs";
import { hilfeGateway } from "../server/lib/intelligence/hilfe/gateway.mjs";
import { HilfeWege } from "../src/komponenten/uebersichten-3.jsx";
import { FREIGEGEBENER_STAND } from "../server/lib/einwilligung.mjs";
import { RECHTSTEXTE_ANGEZEIGT } from "../src/rechtstexte-anzeige.js";
import { Rechtliches, RechtFenster, RECHTSTEXTE, RECHTSTEXTE_ZURUECKGEHALTEN } from "../src/rechtstexte.jsx";
import { zweigeAusArgs, ZWEIGE } from "../werkzeug/branchschutz-pruefen.mjs";
import { betrieb, bestand, S } from "./intelligence-gateway-fixture.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");
const AN = { prozess: () => "an", laufzeit: () => "an" };
const HEUTE = "2026-11-02";

describe("1. governance-gutachten", () => {
  it("alle drei C-Konstanten sind aktiv; jedes Protokollereignis aus ki-steuerung hat einen Klartext in governance", () => {
    expect([GOVERNANCE_AN, GUTACHTEN_AN, NACHRICHTENWERKSTATT_AN]).toEqual([true, true, true]);
    const quelle = lies("server/lib/ki-steuerung.mjs");
    const arten = new Set([
      "pause-verlangen-pausiert",
      "pause-verlangen-abgelehnt",
      ...[...quelle.matchAll(/art:\s*"([a-z-]+)"/g)].map((m) => m[1]),
      ...[...quelle.matchAll(/art:\s*[a-z.]+\s*\?\s*"([a-z-]+)"\s*:\s*"([a-z-]+)"/g)].flatMap((m) => [m[1], m[2]]),
    ]);
    expect(arten.size).toBeGreaterThanOrEqual(16);
    const protokoll = [...arten].map((art) => ({ art, ziel: "betrieb", wert: true, am: "2026-11-10T10:00:00.000Z", vonRolle: "leitung" }));
    const blaetter = governanceBlaetter(kiSteuerungLesen({ kiSteuerung: { protokoll } }), "betriebsrat", RANGFOLGE);
    expect(blaetter).not.toBeNull();
    const unbekannt = blaetter.aenderungsblatt.filter((e) => e.text === "Sonstige Änderung der Steuerung");
    expect(unbekannt).toEqual([]);
  });

  it("PlanGutachten beendet laufende Auftragsabfragen beim Verlassen (Cleanup setzt nr weiter)", async () => {
    const q = lies("src/ansichten/intelligence/Gutachten.jsx");
    expect(q).toMatch(/useEffect\(\(\) => \{ const z = nr; z\.current\+\+; setS\([^)]+\); return \(\) => \{ z\.current\+\+; \}; \}, \[ym\]\);/);
    let aktiv = true;
    const abfragen = vi.fn(async () => ({ status: 200, daten: { zustand: "laeuft" } }));
    const warte = vi.fn(async () => { aktiv = false; });
    const ergebnis = await verbesserungHolen("pa-123", { abfragen, warte, gilt: () => aktiv });
    expect(ergebnis).toBeNull();
    expect(abfragen).toHaveBeenCalledTimes(1);
    expect(warte).toHaveBeenCalledTimes(1);
  });

  it("Nachrichten-Werkstatt: freitext in Fremdsprache ohne Gateway zeigt Hinweis auf fehlende Übersetzung statt vorformuliert", async () => {
    const mitHerkunft = (r) => ({ ...r, herkunft: herkunftKennzeichnung({ herkunft: herkunftAusAntwort(r) }) });
    const freiEn = mitHerkunft(await nachrichtenEntwurf({
      sitzung: S.leitung, anfrage: { vorlage: "freitext", stichworte: "Teamsitzung am Freitag um 15 Uhr", sprache: "en" },
      heute: HEUTE, ladeBestand: async () => bestand(betrieb()), schalter: AN, funktionenFreigegeben: ["F5"],
    }));
    expect(freiEn.status).toBe("ok");
    expect(freiEn.uebersetzung.status).toBe("nicht_verfuegbar");
    const htmlFrei = renderToStaticMarkup(h(WerkstattEntwurf, { rolle: "leitung", ergebnis: freiEn }));
    expect(htmlFrei).toContain(WERKSTATT_TEXTE.uebersetzungFehlt);
    expect(htmlFrei).not.toContain(UEBERSETZUNG_HINWEIS);
    expect(htmlFrei).not.toContain(UEBERSETZUNG_FREIGABE_HINWEIS);

    const vorlageEn = mitHerkunft(await nachrichtenEntwurf({
      sitzung: S.leitung, anfrage: { vorlage: "planaenderung", datum: "2026-11-04", einheit: "e1", sprache: "en" },
      heute: HEUTE, ladeBestand: async () => bestand(betrieb()), schalter: AN, funktionenFreigegeben: ["F5"],
    }));
    expect(vorlageEn.uebersetzung.status).toBe("vorformuliert");
    const htmlVorlage = renderToStaticMarkup(h(WerkstattEntwurf, { rolle: "leitung", ergebnis: vorlageEn }));
    expect(htmlVorlage).toContain(UEBERSETZUNG_FREIGABE_HINWEIS);
    expect(htmlVorlage).not.toContain(UEBERSETZUNG_HINWEIS);
    expect(htmlVorlage).not.toContain(WERKSTATT_TEXTE.uebersetzungFehlt);
  });
});

describe("2. hilfe (Suche & Anzeige; Antwortdienst bleibt aus)", () => {
  it("HilfeWege nennt nur die aktuell freigegebenen Rechtstexte (kein AVV, solange zurückgehalten)", () => {
    const html = renderToStaticMarkup(h(HilfeWege, { gehZu() {} }));
    expect(html).toContain("Impressum, Datenschutz");
    if (!RECHTSTEXTE_ANGEZEIGT.includes("avv")) expect(html).not.toContain("AVV"); // kollision-ok: fester Rechtstext-Titel
    if (!RECHTSTEXTE_ANGEZEIGT.includes("agb")) expect(html).not.toContain("AGB"); // kollision-ok: fester Rechtstext-Titel
  });

  it("hilfeBeantworten im Modus suche: regelbasiert, ohne Gateway, rollengefiltert und ohne wiederholte Kontaktdaten", async () => {
    expect(hilfeGateway()).toBeNull();
    for (const rolle of ["mitarbeiter", "subplaner", "planer", "leitung", "betriebsrat"]) {
      const erlaubt = new Set(korpusFuerRolle(rolle).map((t) => t.id));
      const r = await hilfeBeantworten({
        rolle, frage: "Wie lege ich Personal an? test@example.invalid 0171 1234567 DE89 3704 0044 0532 0130 00",
        modus: "suche", gateway: null,
      });
      expect(r.ok, rolle).toBe(true);
      expect(r.art, rolle).toBe(HILFE_ART);
      expect(r.modell, rolle).toEqual({ status: "aus" });
      expect(JSON.stringify(r), rolle).not.toMatch(/example\.invalid|1234567|DE89/);
      for (const p of r.passagen) expect(erlaubt.has(p.id), `${rolle}: ${p.id}`).toBe(true);
    }
  });
});

describe("3. rechtliches (Anzeige/Entwurfskennzeichnung; B-03 bleibt geschlossen)", () => {
  it("B-03 bleibt geschlossen; Rechtliches und RechtFenster zeigen Entwurfshinweis und halten unveröffentlichte Texte zurück", () => {
    expect(FREIGEGEBENER_STAND).toBeNull();
    expect(RECHTSTEXTE.map((t) => t.id)).toEqual(["impressum", "datenschutz"]);
    const ansicht = renderToStaticMarkup(h(Rechtliches, { flaeche: true }));
    expect(ansicht).toContain('role="note"');
    expect(ansicht).toContain("Entwurf — öffentlich einsehbar, nicht rechtlich geprüft.");
    for (const t of RECHTSTEXTE_ZURUECKGEHALTEN) {
      expect(ansicht).toContain(t.titel);
      const fenster = renderToStaticMarkup(h(RechtFenster, { start: t.id, onClose() {} }));
      expect(fenster).toContain("Entwurf — öffentlich einsehbar, nicht rechtlich geprüft.");
      const ueberschriftTreffer = /^##\s+(.+)$/m.exec(t.text);
      if (ueberschriftTreffer) {
        expect(fenster, t.id).not.toContain(ueberschriftTreffer[1]);
      } else {
        expect(t.text, t.id).toBe("");
      }
    }
  });
});

describe("4. branchschutz-pruefen.mjs & docs/CENTRIC-STAND.md", () => {
  it("zweigeAusArgs prüft --zweig streng (fail-closed bei fehlendem Wert oder Flag)", () => {
    expect(zweigeAusArgs([])).toEqual({ ok: true, zweige: ZWEIGE });
    expect(zweigeAusArgs(["--zweig", "main"])).toEqual({ ok: true, zweige: ["main"] });
    for (const bad of [["--zweig"], ["--zweig", "--json"], ["--zweig", "  "]]) {
      expect(zweigeAusArgs(bad).ok, JSON.stringify(bad)).toBe(false);
    }
    let code = 0;
    let stderr = "";
    try {
      execFileSync(process.execPath, [path.join(WURZEL, "werkzeug/branchschutz-pruefen.mjs"), "--zweig"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    } catch (e) {
      code = e.status;
      stderr = String(e.stderr || "");
    }
    expect(code).toBe(2);
    expect(stderr).toContain("--zweig");
  });

  it("docs/CENTRIC-STAND.md verweist auf wcag-matrix, Welle 3–5 und den aktuellen Schalter-/B-03-Stand", () => {
    const stand = lies("docs/CENTRIC-STAND.md");
    for (const begriff of [
      "e2e/wcag-matrix.spec.mjs",
      "wcag-matrix",
      "Welle 3",
      "Welle 4",
      "Welle 5",
      "GOVERNANCE_AN",
      "GUTACHTEN_AN",
      "NACHRICHTENWERKSTATT_AN",
      "CENTRIC_HILFE_ASSISTENT=suche",
      "FREIGEGEBENER_STAND = null",
      "werkzeug/branchschutz-pruefen.mjs",
    ]) expect(stand, begriff).toContain(begriff);
  });
});
