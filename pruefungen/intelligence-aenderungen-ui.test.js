/* WP-I24: Oberfläche der Änderungsübersicht — Sicht für Beschäftigte, Karte, Einhängepunkt. Darstellend geprüft (kein Browser). */
import { describe, it, expect, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MeineAenderungen, MEINE_AENDERUNG_TEXTE, Aenderungsuebersicht, AenderungenKarte, aenderungenAbfragen, gesehenAusfuehren, GESEHEN_TEXTE, AENDERUNG_TEXTE, AENDERUNG_FILTER_TEXTE, aenderungenFiltern, zaehlerBerechnen, diffArtKlasse } from "../src/ansichten/intelligence/Aenderungsuebersicht.jsx";

import { F15_ZUSAMMENFASSUNG_TEXT, meineAenderungen, aenderungsstandErzeugen } from "../server/lib/intelligence/funktionen/aenderungsuebersicht.mjs";
import { betrieb, bestand, S } from "./intelligence-gateway-fixture.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (p) => readFileSync(path.join(WURZEL, p), "utf8");
const AN = { prozess: () => "an", laufzeit: () => "an" };
const ZR = { von: "2026-11-01", bis: "2026-11-30" };

describe("MeineAenderungen (Beschäftigte)", () => {
  it("nur für die Rolle mitarbeiter; jede andere Rolle bekommt nichts (kein Platzhalter)", () => {
    const u = { status: "ok", ereignisse: [], zaehler: {} };
    expect(renderToStaticMarkup(h(MeineAenderungen, { rolle: "mitarbeiter", uebersicht: u }))).toContain(MEINE_AENDERUNG_TEXTE.leer);
    for (const rolle of ["leitung", "planer", "subplaner", "betriebsrat", "betreiber", "kunde", "", undefined])
      expect(renderToStaticMarkup(h(MeineAenderungen, { rolle, uebersicht: u })), String(rolle)).toBe("");
    expect(renderToStaticMarkup(h(Aenderungsuebersicht, { rolle: "mitarbeiter", uebersicht: u }))).toBe("");
  });
  it("zeigt Tag und Dienste, nie einen Namen; Fehler, kein Vergleich und Schadtext werden sicher dargestellt", () => {
    const u = { status: "ok", ereignisse: [{ personId: "x", name: "Fremde Person", datum: "2026-11-03", art: "geaendert", von: { id: "F", kurz: "F" }, nach: { id: "S", kurz: "S" }, entwurf: false }] };
    const m = renderToStaticMarkup(h(MeineAenderungen, { rolle: "mitarbeiter", uebersicht: u }));
    expect(m).toContain("03.11.2026");
    expect(m).toContain("geändert");
    expect(m).not.toContain("Fremde Person");
    expect(renderToStaticMarkup(h(MeineAenderungen, { rolle: "mitarbeiter", uebersicht: { status: "kein_vergleich", ereignisse: [] } }))).toContain("Gesehen");
    expect(renderToStaticMarkup(h(MeineAenderungen, { rolle: "mitarbeiter", uebersicht: { fehler: true } }))).toContain(MEINE_AENDERUNG_TEXTE.fehler);
    const x = renderToStaticMarkup(h(MeineAenderungen, { rolle: "mitarbeiter", uebersicht: { status: "ok", ereignisse: [{ datum: "2026-11-03", art: "<b>x</b>", von: { kurz: "<img src=x>" }, nach: null }] } }));
    expect(x).not.toContain("<img");
    expect(x).not.toContain("<b>x</b>");
  });
  it("mit der echten Ausgabe des Servers (Beschäftigte a1): kein fremder Name und keine fremde Kennung im Markup", async () => {
    const neu = () => { const b = betrieb(); b.abweichungen = { ...b.abweichungen, "a1|2026-11-03": "S", "a2|2026-11-03": "-" }; return b; };
    const a = { sitzung: S.mitarbeiter, anfrage: { zeitraum: ZR }, heute: "2026-11-02", schalter: AN, funktionenFreigegeben: ["F15"] };
    const stand = await aenderungsstandErzeugen({ ...a, ladeBestand: async () => bestand(betrieb()) });
    const u = await meineAenderungen({ ...a, ladeBestand: async () => bestand(neu()), ladeStand: async () => ({ zellen: stand.zellen }) });
    const m = renderToStaticMarkup(h(MeineAenderungen, { rolle: "mitarbeiter", uebersicht: u }));
    expect(m).toContain("03.11.2026");
    for (const n of ["Weberknecht", "Anna", "Lena", "a2", "a3"]) expect(m, n).not.toContain(n);
  });
});

describe("AenderungenKarte und Einhängepunkt", () => {
  it("vor der Antwort des Servers wird nichts gezeigt (auch kein Platzhalter, kein Wort KI)", () => {
    for (const rolle of ["mitarbeiter", "leitung", "planer", "betriebsrat", "kunde"]) expect(renderToStaticMarkup(h(AenderungenKarte, { rolle, status: () => new Promise(() => {}) }))).toBe("");
  });
  it("in Prioritäten eingehängt, nur mit Person; die Dateien sprechen nicht von KI und rufen den Server nur über speicher.js", () => {
    expect(lies("src/ansichten/prioritaeten.jsx")).toMatch(/\{sitz\.person && <AenderungenKarte rolle=\{sitz\.person\.rolle\} \/>\}/);
    for (const p of ["src/ansichten/intelligence/Aenderungsuebersicht.jsx"]) {
      const q = lies(p).replace(/\/\*[\s\S]*?\*\//g, "");
      expect(q, p).not.toMatch(/\bKI\b|Intelligence|console\.|fetch\(|XMLHttpRequest|dangerouslySetInnerHTML/);
    }
    const sp = lies("src/speicher.js");
    for (const f of ["aenderungenStatus", "aenderungenLaden", "aenderungenGesehen"]) expect(sp).toContain(`export async function ${f}`);
    expect(sp).toContain('ruf("planaenderungen/status")');
  });
});

describe("„Gesehen“ (WP-I24 M3) und ehrliche Texte (N1)", () => {
  const ZRM = { von: "2026-11-02", bis: "2026-11-29" };
  const lauf = async (antwort) => {
    const merken = vi.fn(async () => { if (antwort instanceof Error) throw antwort; return antwort; });
    const lesen = vi.fn(async () => {});
    const text = await gesehenAusfuehren({ stand: "a".repeat(32) }, ZRM, merken, lesen);
    return { text, merken, lesen };
  };
  it("sendet den Abdruck der gezeigten Liste; bei 200 und 409 wird neu geladen, bei 422, 429 und Fehlern nicht; jede Antwort wird in Worten gesagt", async () => {
    const ok = await lauf({ status: 200 });
    expect(ok.merken).toHaveBeenCalledWith(ZRM, "a".repeat(32));
    expect([ok.text, ok.lesen.mock.calls.length]).toEqual([GESEHEN_TEXTE.ok, 1]);
    const k = await lauf({ status: 409 });
    expect([k.text, k.lesen.mock.calls.length]).toEqual([GESEHEN_TEXTE.geaendert, 1]);
    for (const [antwort, erwartet] of [[{ status: 422 }, GESEHEN_TEXTE.zuGross], [{ status: 429 }, GESEHEN_TEXTE.zuViele], [{ status: 500 }, GESEHEN_TEXTE.fehler],
      [{ status: 400 }, GESEHEN_TEXTE.fehler], [new Error("Netz"), GESEHEN_TEXTE.fehler]]) {
      const r = await lauf(antwort);
      expect(r.text).toBe(erwartet);
      expect(r.lesen).not.toHaveBeenCalled();
    }
    expect(new Set(Object.values(GESEHEN_TEXTE)).size).toBe(5);
  });
  it("ohne gezeigte Liste (kein Abdruck) wird nichts gesendet", async () => {
    const merken = vi.fn(); const lesen = vi.fn();
    for (const u of [null, {}, { stand: 5 }, { fehler: true }]) expect(await gesehenAusfuehren(u, ZRM, merken, lesen)).toBe(GESEHEN_TEXTE.fehler);
    expect(merken).not.toHaveBeenCalled();
  });
  it("die Karte sagt das Ergebnis über einen Statusbereich an (aria-live)", () => {
    const m = renderToStaticMarkup(h(AenderungenKarte, { rolle: "mitarbeiter", status: () => new Promise(() => {}) }));
    expect(m).toBe("");   // vor der Antwort nichts; der Statusbereich gehört zur sichtbaren Karte
    const q = lies("src/ansichten/intelligence/Aenderungsuebersicht.jsx");
    expect(q).toMatch(/<p role="status" aria-live="polite">\{meldung\}<\/p>/);
  });
  it("kein „vollständig“ neben gekürzter Liste oder Teilvergleich; der Vergleichsstand und -zeitraum werden genannt", () => {
    expect(F15_ZUSAMMENFASSUNG_TEXT).not.toMatch(/vollst/i);
    const u = { status: "ok", ereignisse: [], zaehler: {}, gekuerzt: true, seit: "2026-11-01", vergleichZeitraum: { von: "2026-11-03", bis: "2026-11-10" },
      zusammenfassung: { verfuegbar: false, text: F15_ZUSAMMENFASSUNG_TEXT } };
    for (const [K, props] of [[Aenderungsuebersicht, { rolle: "leitung" }], [MeineAenderungen, { rolle: "mitarbeiter" }]]) {
      const m = renderToStaticMarkup(h(K, { ...props, uebersicht: u }));
      expect(m).not.toMatch(/vollst/i);
      expect(m).toContain("01.11.2026");
      expect(m).toContain(`${AENDERUNG_TEXTE.teil} 03.11.2026 bis 10.11.2026`);
      expect(m).toContain("zuletzt als gesehen markiert");
    }
    expect(renderToStaticMarkup(h(MeineAenderungen, { rolle: "mitarbeiter", uebersicht: { status: "ok", ereignisse: [] } }))).not.toMatch(/letzten Besuch|letzter Besuch/);
    for (const p of ["src/ansichten/intelligence/Aenderungsuebersicht.jsx", "src/speicher.js"])
      expect(lies(p).replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/letzten Besuch|letzter Besuch/);
  });
});

describe("Rundlauf mit dem synthetischen Pflegebetrieb: keine Statusabfrage für Rollen ohne Karte", () => {
  /* Befund: Schichtverantwortung und Betriebsrat öffneten „Start“, die Karte fragte trotzdem GET /api/planaenderungen/status und bekam
     vom Server 403 (der Rolle ist keine Art zugeordnet); sichtbar wurde nur eine Antwort >= 400 im Netzwerkprotokoll des Browsers. */
  it("gefragt wird nur für Leitung, Planung und Beschäftigte; jede andere Rolle bekommt weder Karte noch Abfrage", () => {
    for (const rolle of ["leitung", "planer", "mitarbeiter"]) expect(aenderungenAbfragen(rolle), rolle).toBe(true);
    for (const rolle of ["subplaner", "betriebsrat", "betreiber", "kunde", "", null, undefined]) expect(aenderungenAbfragen(rolle), String(rolle)).toBe(false);
  });
  it("die Karte stellt die Abfrage erst nach dieser Prüfung (vor dem Aufruf von status)", () => {
    const q = lies("src/ansichten/intelligence/Aenderungsuebersicht.jsx").replace(/\/\*[\s\S]*?\*\//g, "");
    const wirkung = q.slice(q.indexOf("useEffect(() => {\n    aktiv.current = true;"));
    expect(wirkung.indexOf("if (!aenderungenAbfragen(rolle))")).toBeGreaterThan(0);
    expect(wirkung.indexOf("if (!aenderungenAbfragen(rolle))")).toBeLessThan(wirkung.indexOf("status().then"));
    expect(wirkung).toContain("[status, lesen, rolle]");
  });
  it("jede Rolle, die die Karte zeigen kann, wird auch gefragt (Karte und Abfrage laufen nicht auseinander)", () => {
    const u = { status: "ok", ereignisse: [], zaehler: {} };
    for (const rolle of ["leitung", "planer"]) expect(renderToStaticMarkup(h(Aenderungsuebersicht, { rolle, uebersicht: u })), rolle).not.toBe("");
    expect(renderToStaticMarkup(h(MeineAenderungen, { rolle: "mitarbeiter", uebersicht: u }))).not.toBe("");
    for (const rolle of ["subplaner", "betriebsrat"]) {
      expect(renderToStaticMarkup(h(Aenderungsuebersicht, { rolle, uebersicht: u })), rolle).toBe("");
      expect(renderToStaticMarkup(h(MeineAenderungen, { rolle, uebersicht: u })), rolle).toBe("");
    }
  });
});

describe("WP-I24 Crystal 1.5: Filter, Zähler-Fallback, Diff-Bausteine & CSS-Grenzen", () => {
  const EV = [
    { personId: "p1", name: "Anna Muster", datum: "2026-11-03", art: "neu", von: null, nach: { id: "F", kurz: "F" }, entwurf: false },
    { personId: "p2", name: "Ben Beispiel", datum: "2026-11-04", art: "geaendert", von: { id: "F", kurz: "F" }, nach: { id: "S", kurz: "S" }, entwurf: true },
    { personId: "p3", name: "Clara Test", datum: "2026-11-05", art: "entfernt", von: { id: "N", kurz: "N" }, nach: null, entwurf: false },
  ];

  it("zaehlerBerechnen nutzt gültige Server-Zahlen und fällt bei fehlenden/ungültigen sicher auf Ereigniszählung zurück", () => {
    expect(zaehlerBerechnen(EV, undefined)).toEqual({ neu: 1, geaendert: 1, entfernt: 1 });
    expect(zaehlerBerechnen(EV, { neu: 9, geaendert: -1, entfernt: "x" })).toEqual({ neu: 9, geaendert: 1, entfernt: 1 });
    expect(zaehlerBerechnen([], { neu: 0, geaendert: 0, entfernt: 0 })).toEqual({ neu: 0, geaendert: 0, entfernt: 0 });
  });

  it("aenderungenFiltern filtert nach Art, Entwurf und Suche (Name nur mit mitName=true)", () => {
    expect(aenderungenFiltern(EV, { art: "neu" }).map((e) => e.personId)).toEqual(["p1"]);
    expect(aenderungenFiltern(EV, { entwurf: "entwurf" }).map((e) => e.personId)).toEqual(["p2"]);
    expect(aenderungenFiltern(EV, { entwurf: "veroeffentlicht" }).map((e) => e.personId)).toEqual(["p1", "p3"]);
    expect(aenderungenFiltern(EV, { suche: "04.11.2026" }).map((e) => e.personId)).toEqual(["p2"]);
    expect(aenderungenFiltern(EV, { suche: "2026-11-05" }).map((e) => e.personId)).toEqual(["p3"]);
    expect(aenderungenFiltern(EV, { suche: "clara" }).map((e) => e.personId)).toEqual(["p3"]);
    expect(aenderungenFiltern(EV, { suche: "clara", mitName: false })).toEqual([]);
    expect(aenderungenFiltern(EV, { suche: " S ", mitName: false }).map((e) => e.personId)).toEqual(["p2"]);
    expect(aenderungenFiltern(EV, { suche: "frei" }).map((e) => e.personId)).toEqual(["p1", "p3"]);
  });

  it("diffArtKlasse, Crystal-1.5-Filterleiste, ohneVergleich-Hinweis und leerer Filterzustand", () => {
    expect(diffArtKlasse("neu")).toContain("c15a-pille--neu");
    expect(diffArtKlasse("geaendert")).toContain("c15a-pille--geaendert");
    expect(diffArtKlasse("entfernt")).toContain("c15a-pille--entfernt");
    const u = { status: "ok", ereignisse: EV, zaehler: undefined, ohneVergleich: 2 };
    const html = renderToStaticMarkup(h(Aenderungsuebersicht, { rolle: "leitung", uebersicht: u }));
    expect(html).toContain("c15f-karte c15a-karte");
    expect(html).toContain("1 neu eingeplant · 1 geändert · 1 nicht mehr eingeplant");
    expect(html).toContain(AENDERUNG_FILTER_TEXTE.artGruppe);
    expect(html).toContain(AENDERUNG_FILTER_TEXTE.entwurfGruppe);
    expect(html).toContain("2 Personen stehen nur in einem der beiden Stände und wurden nicht verglichen.");
    expect(html).not.toMatch(/\bKI\b|Intelligence/i);

    const gef = renderToStaticMarkup(h(Aenderungsuebersicht, { rolle: "planer", uebersicht: u, initialFilter: { art: "entfernt" } }));
    expect(gef).toContain("Clara Test");
    expect(gef).not.toContain("Anna Muster");
    expect(gef).toContain("1 von 3 angezeigt");

    const leer = renderToStaticMarkup(h(Aenderungsuebersicht, { rolle: "planer", uebersicht: u, initialFilter: { suche: "nichtvorhanden" } }));
    expect(leer).toContain(AENDERUNG_FILTER_TEXTE.keineTreffer);
    expect(leer).toContain(AENDERUNG_FILTER_TEXTE.zuruecksetzen);

    const eigen = renderToStaticMarkup(h(MeineAenderungen, { rolle: "mitarbeiter", uebersicht: u }));
    expect(eigen).toContain(AENDERUNG_FILTER_TEXTE.artGruppe);
    expect(eigen).not.toContain("Anna Muster");
    expect(eigen).not.toContain(AENDERUNG_TEXTE.entwurf);
  });

  it("aenderungen.css nutzt nur Tokens (keine Farbliterale, kein transition)", () => {
    const css = lies("src/crystal15/aenderungen.css").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|color-mix\(|transition/i);
  });
});
