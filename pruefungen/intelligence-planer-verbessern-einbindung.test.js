/* ==========================================================================
   WP-I9 PR-C — Verbessern-Oberfläche im Monatsplan eingehängt (Betreiber-Pin-Freigabe 2026-11-30 13:13: monatsplan.jsx 225 → 227 Zeilen)

   Geprüft (kein Browser; die Browserprobe steht in e2e/intelligence-planer-verbessern.spec.mjs):
   1. Quelltext: genau ein Import und genau eine Einsatzzeile, beide hinter PLANER_AN; Zeilenzahlen der Pins (monatsplan.jsx 227,
      planer-vorschlag.jsx 419 unverändert); die Komponente bleibt unter src/komponenten/ (Kennzahlen der V4-Wächter unberührt).
   2. Gerenderter Monatsplan: Leitung und Planung sehen die Fläche (geschlossen, nach dem Planvorschlag); Betriebsrat, Schichtverantwortung,
      Beschäftigte, Demo und eine Verdrahtung ohne die Aktion sehen sie nicht; der Planvorschlag bleibt.
   3. Flächennamen der Browserprobe eindeutig, keine axe-Ausnahmen für sie.
   Aufruf: TZ=UTC npx vitest run pruefungen/intelligence-planer-verbessern-einbindung.test.js --maxWorkers=1
   ========================================================================== */
import { describe, it, expect, beforeAll } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");
const zeilen = (d) => lies(d).split("\n").length - (lies(d).endsWith("\n") ? 1 : 0);

describe("Einbindung im Quelltext", () => {
  const q = lies("src/ansichten/monatsplan.jsx");
  it("ein Import, eine Einsatzzeile hinter PLANER_AN, neben dem Planvorschlag", () => {
    expect(q.match(/import \{ PlanerVerbessern \} from "\.\.\/komponenten\/planer-verbessern\.jsx";/g)).toHaveLength(1);
    expect(q.match(/<PlanerVerbessern /g)).toHaveLength(1);
    expect(q).toContain("{PLANER_AN && <PlanerVerbessern m={m} ym={ym} sitz={sitz} akt={akt} />}");
    const a = q.indexOf("<PlanerVorschlag "), b = q.indexOf("<PlanerVerbessern ");
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    expect(q.slice(a, b).split("\n").length, "die beiden Zeilen stehen untereinander").toBe(2);
  });
  /* W3 Design-Abgleich 08 (Koordinator 2026-12-03): +10 Zeilen monatsplan.jsx — Personenzeilen unter den Gruppenzeilen
     (Import, Schalter „Personen zeigen“, Spalte „Std.“, Gruppe mit Personen). Paare: fixtures/monatsplan-w3-personen.json. */
  /* Anwenderabnahme ANW-T03-9 (09.12.2026): +2 Zeilen — Knopf „Plan als CSV“ (bestehender Export, org.edit) mit Kommentar. */
  /* ANW-T03-1 (Abnahme T03): +2 Zeilen — Import und Einhängung RegelsperreHinweis. */
  /* W19-A (6cf1c8d04): +9 Zeilen — memoisiertes Filtern, Leer-Zustand und Schutz vor fehlendem bes[d]. */
  /* P2027/Crystal 1.5: 250 → 338 Zeilen (Glasschichten, Aktionsleiste, kompakte Darstellung). */
  /* P0-A (e723794b8, e8052e1ea): +2 Zeilen — Import und Einhängung PlanungsreifeKarte (mit gehZu). */
  /* TAB / TAB-FIX-2: 340 → 463 Zeilen — Tablet-MonatsplanWerkzeugleiste + useTouchPlanung + abgeleitete Filter (Unit-Klick öffnet weiter Tagesdetail). */
  /* 54-F13: planer-vorschlag.jsx 419 → 430 Zeilen (+11) — optionale Variantenvergleichs-Schaltfläche, VorgabenMonat und PlanerVariantenVergleich. */
  /* W-B13 (PR #927, F10/F14): planer-vorschlag.jsx 430 → 570 Zeilen (+140) — PlanvorschlagErklaerungBereich & Server-Aktionen. */
  /* W11-04 (PR #1052): planer-vorschlag.jsx 570 → 585 Zeilen (+15) — KI-Rückfall-/Fehlertexte (400/503) und `hatKi`-Prüfung. */
  /* W-C05/W-C06 (Crystal 1.6): 463 → 571 Zeilen — synchronisierter Wochenanker, Heute-Reset, bedingte Popovers „Weitere Aktionen“/„Tastaturkürzel“, kompakte Status-Pills. */
  /* C16-V-01..V-05 (Crystal 1.6 Polish): 571 → 584 Zeilen — Nacharbeiten im Monatsplan. */
  /* W11-13 (PR #1066): monatsplan.jsx 584 → 588 Zeilen (+4, konsistente Std.-Abschlusszellen); planer-vorschlag.jsx 585 → 589 Zeilen (+4, erklaerungZurueck & disabled-Schutz). */
  /* W26-03 (PR #1121): planer-vorschlag.jsx 589 → 590 Zeilen (+1, 504/AbortError/TimeoutError-Rückfallmeldung). */
  /* Codex W3 (e132e4d51 + 79-ui.patch): monatsplan.jsx 588 → 716 Zeilen (+128, Tabletsuche & Touch-Verschiebung). */
  it("Pins: monatsplan.jsx 716 (vorher 588; davor 584; davor 571; davor 463; davor 340; davor 338; davor 250; davor 241; davor 239; davor 237; davor 227, davor 225, vom Betreiber genehmigt), planer-vorschlag.jsx 590 (vorher 589; davor 585; davor 570; davor 430; davor 419)", () => {
    expect(zeilen("src/ansichten/monatsplan.jsx")).toBe(716);
    expect(zeilen("src/ansichten/planer-vorschlag.jsx")).toBe(590);
  });
  it("die Komponente liegt weiter unter src/komponenten/ und hat keine Inline-Stile und keine Farbwerte", () => {
    const k = lies("src/komponenten/planer-verbessern.jsx");
    expect(k).not.toMatch(/style=\{\{/);
    expect(k).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    expect(k).not.toContain("NOCH NICHT EINGEHÄNGT");
  });
});

describe("Gerenderter Monatsplan", () => {
  let A, V = {};
  beforeAll(async () => {
    A = await import("../src/App.jsx");
    ({ Monatsplan: V.Monatsplan } = await import("../src/ansichten/monatsplan.jsx"));
  }, 240000);
  const zu = () => {};
  const mitAktion = new Proxy({}, { get: () => () => {} });                 // jede Aktion vorhanden, auch planerVerbessernErzeugen
  const ohneAktion = new Proxy({}, { get: (_, k) => (k === "planerVerbessernErzeugen" ? undefined : () => {}) });
  const betrieb = () => {
    const m = A.leererMandant("Einbindung", "pflege");
    const e = m.einheiten[0].id;
    m.personen = ["leitung", "planer", "subplaner", "betriebsrat", "mitarbeiter"].map((rolle, i) => ({ ...A.zugangsPerson(rolle, e, i + 1), id: rolle, vorname: "T", nachname: rolle }));
    return m;
  };
  const zeig = (rolle, akt, extra = {}) => {
    const m = betrieb();
    const person = m.personen.find((p) => p.id === rolle);
    const sitz = { rolle: "kunde", zugangRolle: rolle, db: { mandanten: [m], session: { mandantId: m.id, personId: rolle, rolle } }, mandant: m, person, ...extra };
    return renderToStaticMarkup(h(V.Monatsplan, { sitz, ym: "2026-12", setYm: zu, oeffneTag: zu, akt }));
  };
  const FLAECHE = 'data-testid="planer-verbessern"';
  it("Leitung und Planung: Fläche da, geschlossen, nach dem Planvorschlag", () => {
    for (const rolle of ["leitung", "planer"]) {
      const html = zeig(rolle, mitAktion);
      expect(html, rolle).toContain(FLAECHE);
      expect(html.match(/data-testid="planer-verbessern"/g), rolle).toHaveLength(1);
      expect(html).toContain('aria-label="Plan verbessern, 12/2026"');
      expect(html).toContain("Verbessern anzeigen");
      expect(html).not.toContain(`id="planer-verbessern-inhalt"`);   // geschlossen: kein Inhalt, keine Anfrage
      expect(html.indexOf('data-testid="planer-vorschlag"'), "Planvorschlag bleibt und steht davor").toBeGreaterThan(-1);
      expect(html.indexOf(FLAECHE)).toBeGreaterThan(html.indexOf('data-testid="planer-vorschlag"'));
    }
  });
  it("andere Rollen, Demo und fehlende Aktion: keine Fläche; der Planvorschlag verhält sich unverändert", () => {
    for (const rolle of ["subplaner", "betriebsrat", "mitarbeiter"]) expect(zeig(rolle, mitAktion), rolle).not.toContain(FLAECHE);
    expect(zeig("leitung", mitAktion, { demo: true })).not.toContain(FLAECHE);
    const ohne = zeig("leitung", ohneAktion);
    expect(ohne).not.toContain(FLAECHE);
    expect(ohne).toContain('data-testid="planer-vorschlag"');
  });
});

describe("Browserprobe (Quelltext)", () => {
  it("Flächennamen eindeutig und neu, über axePruefen, keine Ausnahmen, nur die Testumgebung", () => {
    const spec = lies("e2e/intelligence-planer-verbessern.spec.mjs");
    expect(spec).not.toMatch(/test\.only|\.fixme\(/);
    expect(spec).toContain('from "./hilfen.mjs"');
    expect(spec).toMatch(/test\.use\(\{ baseURL: U \? U\.basis : undefined \}\)/);
    const liste = spec.match(/export const VERBESSERN_FLAECHEN = Object\.freeze\(\[([^\]]*)\]\)/);
    expect(liste).not.toBe(null);
    const flaechen = [...liste[1].matchAll(/"([a-z-]+)"/g)].map((m) => m[1]);
    expect(flaechen.length).toBeGreaterThanOrEqual(3);
    expect(new Set(flaechen).size).toBe(flaechen.length);
    const genutzt = [...spec.matchAll(/axePruefen\(page, testInfo, "([a-z-]+)"\)/g)].map((m) => m[1]);
    expect([...new Set(genutzt)].sort()).toEqual([...flaechen].sort());
    const ausnahmen = JSON.parse(lies("e2e/axe-ausnahmen.json")).ausnahmen;
    expect(ausnahmen.filter((x) => flaechen.includes(x.flaeche))).toEqual([]);
    for (const f of flaechen) {
      expect(lies("e2e/barrierefreiheit.spec.mjs").includes(`"${f}"`), f).toBe(false);
      expect(lies("e2e/intelligence-planer.spec.mjs").includes(`"${f}"`), f).toBe(false);
    }
  });
});
