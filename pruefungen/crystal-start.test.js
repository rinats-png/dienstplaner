/* ==========================================================================
   CRYSTAL 1.5, Paket „Start und Planung“ — Startseite ohne Besetzungsring (Betreiberauftrag 16.12.2026, Punkt 7)

   Der Ring der Kachel „Heute im Dienst“ ist durch Zahl, Balken und Statusbaustein ersetzt. Geprüft wird, dass dabei keine
   Information verloren geht und der Zustand nie nur über die Farbe läuft:
     - die drei Zustände (Unterbesetzt = rot, Prüfbedarf = gelb, Erfüllt = grün) haben je ein eigenes Wort und Zeichen;
     - ist/soll stehen als Text („2/3“), als Balken mit Beschriftung (role=meter) und im Status-Satz; die Beschriftung des
       alten Rings („2 von 3 Plätzen besetzt“) bleibt;
     - je Rolle: ohne plan.view.unit keine Besetzungsanzeige, ohne Bedarf („kein Bedarf hinterlegt“) keine 0/0 und kein Balken;
     - Aussehen: kein Ring mehr im Quelltext und in den Stilen; Glas mit Rückfällen (Erhöhter Kontrast, reduzierte
       Transparenz, forced-colors, Druck), Dichte; nur Variablen, Signalfarben getrennt von Marke und Schicht.
   Keine Uhr, kein Netz.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { berlinZeitpunkt } from "../server/lib/zeiterfassung.mjs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { migriere } from "../src/migration.js";
import { personenAngleichen } from "../server/lib/gestalt.mjs";
import { darf } from "../src/lib/berechtigung.js";
import { startStil } from "../src/app/start-stil.js";
import { V4_FARBEN } from "../src/v4/tokens.js";
import { kontrastVon } from "../src/gestalt/lesbar.js";

const HEUTE = "2026-11-04";
const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
const text = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/ ([:,.;])/g, "$1").trim();
let A, SK;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(berlinZeitpunkt(HEUTE, "11:00")));
  A = await import("../src/App.jsx");
  SK = await import("../src/komponenten/startkacheln.jsx");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const ROLLEN = ["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"];
const S2 = (n) => ({ mo_do: n, fr: n, sa: n, so: n });
function betrieb() {
  const m = A.leererMandant("Crystal-Start", "pflege");
  const e0 = m.einheiten[0];
  const DA = m.dienstarten[0].id;
  const { bedarf: _b, ...ohne } = e0;
  m.einheiten = [{ ...ohne, name: "WB Eins", bedarf: { [DA]: S2(3) } }, { ...ohne, id: "e2", name: "WB Zwei" },
    { ...ohne, id: "pool", name: "Springer", pool: true }];
  const e = m.einheiten[0].id;
  m.personen = [...ROLLEN.map((rolle, i) => ({ ...A.zugangsPerson(rolle, e, i + 1), id: rolle, vorname: "Test", nachname: rolle })),
    { ...A.zugangsPerson("mitarbeiter", "e2", 9), id: "b1", vorname: "Bea", nachname: "Zwei" },
    { ...A.zugangsPerson("mitarbeiter", "pool", 10), id: "sp", vorname: "Sam", nachname: "Springer", springer: true }];
  m.abweichungen = { [`mitarbeiter|${HEUTE}`]: DA, [`b1|${HEUTE}`]: DA, [`sp|${HEUTE}`]: DA };
  m.einsatzbereiche = { [`sp|${HEUTE}`]: e };
  m.erfassung = {}; m.einstempeln = {};
  return m;
}
function sitzFuer(m, rolle) {
  const mig = migriere({ version: 5, stand: 1, mandanten: [m] });
  if (!mig.ok) throw new Error(`Migration: ${mig.grund}`);
  const ms = bestandFuerRolle(personenAngleichen(mig.bestand), { rolle, person: rolle, betrieb: 0 }).mandanten[0];
  return { rolle: "kunde", db: { mandanten: [ms], session: { mandantId: ms.id, personId: rolle, rolle } }, mandant: ms,
    person: ms.personen.find((p) => p.id === rolle) };
}
const bento = (s, einheit = null) => renderToStaticMarkup(h(SK.StartBento,
  { sitz: s, oben: [], d0: HEUTE, gehZu: () => {}, oeffneTag: () => {}, einheit }));
const held = (lage) => renderToStaticMarkup(h(SK.HeuteImDienst,
  { sitz: sitzFuer(betrieb(), "leitung"), d0: HEUTE, oeffneTag: () => {},
    lage: { luecken: [], zeilen: [], eingeteilt: 0, eingestempelt: 0, stempelSicht: false, abwesend: 0, kommend: 0, kommendOhneBedarf: 0, ...lage } }));

describe("Besetzung im Absatz der Heute-Karte (Referenz: Einschnitt oben rechts an „19 / 21 besetzt“)", () => {
  it("mit Bedarf: Zahl, Balken und Statusbaustein stehen in der Stufe (derselben wie im Plan), die Karte folgt darunter", () => {
    const html = held({ soll: 3, ist: 2, offen: 1, luecken: [{ da: { name: "Früh" }, anzahl: 2, soll: 3 }] });
    expect(html).toMatch(/^<div class="c15-plan c15-kompakt st-held-wrap">[\s\S]*<div class="c15-stufe"><div class="c15-stufe-inhalt" role="group" aria-label="Besetzung heute">[\s\S]*role="meter"[\s\S]*<\/svg><\/div><section class="st-k st-held"/);
    const karte = html.slice(html.indexOf('<section class="st-k st-held"'));
    expect(karte).not.toContain('role="meter"');          // die Zahl steht nicht doppelt
    expect(text(karte)).toContain("Ein Platz im Früh ist noch offen");   // Status-Text bleibt in der Karte
    expect(text(html.slice(0, html.indexOf('<section class="st-k st-held"')))).toContain("1 Platz offen");
    expect(text(html)).toContain("2/3 besetzt");
  });
  it("ohne Bedarf: keine Besetzungsanzeige, kein Absatz (nichts erfinden)", () => {
    const html = held({ soll: 0, ist: 0, offen: 0 });
    expect(html).not.toContain("c15-stufe\"");
    expect(html).toMatch(/^<section class="st-k st-held"/);
  });
  it("Rasterplatz liegt an der Hülle, schmal unter 1180 px volle Breite", () => {
    const css = startStil();
    expect(css).toMatch(/\.st-held-wrap\{grid-column:span 5; grid-row:span 2;/);
    expect(css).toMatch(/\.st-bento > \.st-k, \.st-bento > \.st-held-wrap\{grid-column:1 \/ -1;/);
  });
});

describe("Zustand der Besetzung: Wort und Zeichen, nicht nur Farbe", () => {
  it("Unterbesetzt (rot), Prüfbedarf (gelb), Erfüllt (grün)", () => {
    expect(SK.besetzungStatus({ ist: 2, soll: 3, offen: 1 })).toMatchObject({ ton: "danger", klasse: "rot", wort: "Unterbesetzt", detail: "1 Platz offen" });
    expect(SK.besetzungStatus({ ist: 1, soll: 5, offen: 4 }).detail).toBe("4 Plätze offen");
    expect(SK.besetzungStatus({ ist: 3, soll: 3, ohneBedarf: 1 })).toMatchObject({ ton: "warn", klasse: "gelb", wort: "Prüfbedarf" });
    expect(SK.besetzungStatus({ ist: 3, soll: 3, ohneBedarf: 2 }).detail).toBe("2 Dienste ohne festgelegten Bedarf");
    expect(SK.besetzungStatus({ ist: 3, soll: 3 })).toMatchObject({ ton: "ok", klasse: "gruen", wort: "Erfüllt" });
  });
  it("Unterbesetzung geht vor Prüfbedarf; die drei Zustände unterscheiden sich in Wort UND Zeichen", () => {
    expect(SK.besetzungStatus({ ist: 2, soll: 3, offen: 1, ohneBedarf: 1 }).ton).toBe("danger");
    const z = [{ offen: 1 }, { ohneBedarf: 1 }, {}].map((x) => SK.besetzungStatus({ ist: 2, soll: 3, ...x }));
    expect(new Set(z.map((x) => x.wort)).size).toBe(3);
    expect(new Set(z.map((x) => x.zeichen ?? x.icon)).size).toBe(3);
  });
  it("Baustein: Zahl, Balken (role=meter, beschriftet), Wort im Text; Zeichen verborgen", () => {
    const html = renderToStaticMarkup(h(SK.BesetzungStand, { ist: 2, soll: 3, offen: 1 }));
    expect(html).toContain('data-ton="danger"');
    expect(html).toContain('role="meter"');
    expect(html).toContain('aria-label="2 von 3 Plätzen besetzt"');
    expect(html).toMatch(/aria-valuemin="0"[^>]*aria-valuemax="3"[^>]*aria-valuenow="2"/);
    expect(html).toContain("width:67%");
    expect(text(html)).toContain("2/3 besetzt");
    expect(text(html)).toContain("Unterbesetzt: 1 Platz offen");
    expect(html).toMatch(/<span aria-hidden="true" class="zeichen">▲<\/span>/);
    expect(html).not.toContain("<svg");
  });
  it("Überbesetzung füllt den Balken höchstens ganz", () => {
    expect(renderToStaticMarkup(h(SK.BesetzungStand, { ist: 5, soll: 3 }))).toContain("width:100%");
  });
});

describe("Heute im Dienst: keine Information geht mit dem Ring verloren", () => {
  it("unterbesetzt: Zahl, Status-Satz, Lücken, Wort und Balken", () => {
    const html = held({ soll: 3, ist: 2, offen: 1, luecken: [{ da: { name: "Früh" }, anzahl: 2, soll: 3, diff: -1 }], eingeteilt: 2 });
    const t = text(html);
    expect(t).toContain("2/3 besetzt");
    expect(t).toContain("Unterbesetzt");
    expect(t).toContain("Ein Platz im Früh ist noch offen.");
    expect(t).toContain("Früh 2/3");
    expect(html).toContain('aria-label="2 von 3 Plätzen besetzt"');
    expect(html).not.toContain("st-ring");
  });
  it("erfüllt: Wort „Erfüllt“, grün; Prüfbedarf bei Dienst ohne festgelegten Bedarf: gelb", () => {
    const ok = held({ soll: 3, ist: 3, offen: 0, eingeteilt: 3 });
    expect(ok).toContain('data-ton="ok"'); expect(text(ok)).toContain("Erfüllt"); expect(text(ok)).toContain("Alle Dienste sind besetzt.");
    const gelb = held({ soll: 3, ist: 3, offen: 0, ohneBedarf: 1, eingeteilt: 3 });
    expect(gelb).toContain('data-ton="warn"'); expect(text(gelb)).toContain("Prüfbedarf");
    expect(text(gelb)).toContain("ohne festgelegten Bedarf");
  });
  it("ohne Bedarf: kein Balken, keine 0/0, Status-Satz bleibt", () => {
    const html = held({ soll: null, ist: 0, offen: 0 });
    expect(html).not.toContain('role="meter"');
    expect(text(html)).toContain("Für diesen Bereich ist kein Bedarf hinterlegt.");
    expect(text(html)).not.toMatch(/\b0\/0\b/);
    const null0 = held({ soll: 0, ist: 0, offen: 0 });
    expect(null0).not.toContain('role="meter"'); expect(text(null0)).toContain("Heute ist kein Bedarf festgelegt.");
  });
});

describe("je Rolle und Daten (Bereichsumschalter)", () => {
  it("Besetzung nur mit plan.view.unit; Zahl aus den Daten; Einheit ohne Bedarf zeigt keinen Balken", () => {
    const m = betrieb();
    for (const rolle of ROLLEN) {
      const s = sitzFuer(m, rolle);
      const html = bento(s, null);
      if (!darf(s, "plan.view.unit")) { expect(html, rolle).not.toContain('role="meter"'); continue; }
      expect(html, rolle).toContain('role="meter"');
      expect(html, rolle).not.toContain("st-ring");
      expect(text(html), rolle).toMatch(/\d+\/\d+ besetzt/);
    }
    const s = sitzFuer(m, "leitung");
    const e1 = bento(s, m.einheiten[0].id);
    expect(e1).toContain('aria-label="2 von 3 Plätzen besetzt"');
    expect(e1).toContain('data-ton="danger"');
    expect(text(e1)).toContain("Unterbesetzt: 1 Platz offen");
    const e2 = bento(s, "e2");
    expect(e2).not.toContain('role="meter"');
    expect(text(e2)).toMatch(/kein Bedarf hinterlegt/i);
  });
  it("Startseite: Priorisierung „Heute zu erledigen“ und der Plan-Verweis bleiben", () => {
    const html = renderToStaticMarkup(h(A.Prioritaeten, { sitz: sitzFuer(betrieb(), "leitung"), akt: new Proxy({}, { get: () => () => {} }),
      gehZu: () => {}, oeffneTag: () => {} }));
    expect(html).toContain('aria-label="Heute zu erledigen"');
    expect(html).toContain("Heute fehlt Besetzung");
    expect(html).toContain('class="st-k st-held" aria-label="Heute im Dienst"');
  });
});

describe("Aussehen: Crystal-Glas ohne Ring, nur Variablen", () => {
  const css = startStil().replace(/\/\*[\s\S]*?\*\//g, " ");
  it("kein Ring in Quelltext und Stil", () => {
    expect(css).not.toMatch(/\.st-ring/);
    const q = lies("src/komponenten/startkacheln.jsx").replace(/\/\*[\s\S]*?\*\//g, " ");
    expect(q).not.toMatch(/function Ring\b|<Ring\b|st-ring/);
    expect(q).not.toMatch(/<circle/);
  });
  it("Signalfarben je Zustand aus den Signalvariablen, getrennt von Marke (accent) und Schicht", () => {
    expect(css).toMatch(/\.st-bes\[data-ton="danger"\] \.st-bes-balken i\{background:var\(--v4-danger/);
    expect(css).toMatch(/\.st-bes\[data-ton="warn"\] \.st-bes-balken i\{background:var\(--v4-warn/);
    expect(css).toMatch(/\.st-bes-balken i\{[^}]*background:var\(--v4-ok/);
    expect(css).not.toMatch(/\.st-bes[^{]*\{[^}]*(--v4-accent|--v4-frueh|--v4-spaet|--v4-nacht)/);
  });
  it("Signalpillen tragen je Stufe ein eigenes Zeichen (Betreiberentscheidung 16.12.: Gelb nie nur Farbe)", () => {
    expect(css).toMatch(/\.st-pill\.gruen::before\{display:none;\}/);   /* Grün: Haken-Icon im Baustein, kein Textzeichen (P7) */
    const gruen = renderToStaticMarkup(h(SK.BesetzungStand, { ist: 3, soll: 3 }));
    expect(gruen).toMatch(/<svg[^>]*class="[^"]*\bzeichen\b[^"]*"[^>]*aria-hidden="true"|<svg[^>]*aria-hidden="true"[^>]*class="[^"]*\bzeichen\b/);
    expect(gruen).not.toMatch(/[✓✕]/);
    expect(css).toMatch(/\.st-pill\.rot::before\{content:"\\25B2"; content:"\\25B2" \/ "";\}/);   /* Vorleser: leerer Alternativtext (QS-Opus B7) */
    expect(css).toMatch(/\.st-pill\.gelb::before\{content:"\\25C6"; content:"\\25C6" \/ "";\}/);
    /* „Vorschlag 1“ ist eine Rangfolge, kein Erfüllt-Zustand: keine grüne Pille mit Haken */
    expect(lies("src/komponenten/startkacheln.jsx")).toContain('<span className="st-pill">Vorschlag {i + 1}</span>');
    expect(lies("src/komponenten/startkacheln.jsx")).not.toMatch(/st-pill\$\{i === 0/);
  });
  it("Wochenband: der heutige Tag trägt Zeichen (Icon) und Text, nicht nur Farbe und Zahl", () => {
    const html = renderToStaticMarkup(h(SK.DieseWoche, { sitz: sitzFuer(betrieb(), "leitung"), d0: HEUTE, gehZu() {} }));
    expect(html).toMatch(/class="tag heute"><svg[^>]*class="[^"]*\bst-heute-zeichen\b[\s\S]*<span class="nurLeser">heute <\/span>4<\/span>/);
    expect((html.match(/class="tag heute"/g) || []).length).toBe(1);
    expect(css).toMatch(/\.st-wgrid \.tag\.heute\{[^}]*text-decoration:underline/);
  });
  it("Glaskacheln: echte Transparenz im Normalmodus, opake Flächenfarbe als Rückfall (Crystal 1.5, Befund 01/04)", () => {
    expect(css).toMatch(/\.sw-root:not\(\.feldmodus\) :is\(\.st-k, \.st-aktion, \.mk-k\)\{[^}]*background-color:\s*transparent;/);
    expect(css).toMatch(/\.sw-root:not\(\.feldmodus\) \.st-held\{--st-hero:transparent;\}/);
    expect(css).toMatch(/\.st-k\{background:var\(--st-kachel\)/);   /* opake Rückfallfläche = Variable; Normalmodus hebt sie unter Glas auf */
    expect(lies("src/crystal15/PlanGlas.jsx")).toMatch(/\.sw-root:not\(\.feldmodus\) \.c15-stufe\{background-color:transparent;/);
  });
  it("Glas mit Rückfällen: Erhöhter Kontrast, reduzierte Transparenz, forced-colors, Druck; Dichte", () => {
    expect(css).toMatch(/\.sw-root:not\(\.feldmodus\) :is\(\.st-k, \.st-aktion, \.mk-k\)\{[^}]*var\(--c15-glas(?:-stark)?\)/);
    expect(css).toMatch(/\.feldmodus :is\(\.st-k, \.st-aktion, \.mk-k\)\{background:var\(--v4-flaeche\); border-color:var\(--v4-line-stark\)/);
    expect(css).toContain("prefers-reduced-transparency:reduce");
    expect(css).toContain("prefers-contrast:more");
    expect(css).toMatch(/@media \(forced-colors:active\), print\{[^}]*Canvas/);
    expect(css).toMatch(/\.dicht :is\(\.st-k, \.mk-k\)\{padding:var\(--pad-x/);
    expect(css).toContain("@supports ((backdrop-filter:blur(1px))");
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
  });
  it("Signalfarben auf der Kartenfläche mindestens 3:1 (Balken, Grafik) in beiden Themen; Pillentext mindestens 4,5:1", () => {
    for (const t of Object.keys(V4_FARBEN)) {
      const f = V4_FARBEN[t];
      for (const s of ["ok", "warn", "danger"]) {
        expect(kontrastVon(f[s], f.flaeche), `${t} ${s} auf Fläche`).toBeGreaterThanOrEqual(3);
        expect(kontrastVon(f[s], f[`${s}Light`]), `${t} ${s} auf ${s}Light (Pille)`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
