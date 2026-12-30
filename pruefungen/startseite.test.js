/* ==========================================================================
   STARTSEITEN NACH DER DESIGNREFERENZ — Ansicht 00 „Start“ (Rechner) und 43 „Telefon Heute“

   Geprüft wird, was React rendert (wie oberflaeche-render.test.js: Betrieb aus leererMandant, Sicht der Rolle aus
   bestandFuerRolle), nicht der Quelltext:
     - Kacheln je Recht: „Heute im Dienst“, „Diese Woche“, „Prüfung“ nur mit plan.view.unit; „Heute zu erledigen“ immer;
     - keine erfundene Zahl: Ring, Prüfungszahl und Stunden stimmen mit besetzung, pruefen, istStunden/sollStunden;
     - Datenschutz: fremde Stempel nur mit allen Ist-Daten, sonst „Eingeteilt“; ohne Ist-Daten nur das Soll;
     - Schnellwege nur mit Recht;
     - Telefon: Heldenkachel des Dienstes, Wochenleiste, Stunden- und Tauschkachel; Stempeln bleibt.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { berlinZeitpunkt } from "../server/lib/zeiterfassung.mjs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { migriere } from "../src/migration.js";
import { personenAngleichen } from "../server/lib/gestalt.mjs";
import { besetzung, pruefen, istStunden, sollStunden, ersatzVorschlaege, eigeneEinheitVon } from "../src/lib/fachlogik.js";
import { pruefenEinheit } from "../server/lib/engine/bereich.mjs";
import * as S from "../src/komponenten/startkacheln.jsx";
import { darf } from "../src/lib/berechtigung.js";
import { einheitAm } from "../server/lib/fachpruefung.mjs";
import { n1 } from "../src/lib/format.js";
import { startStil } from "../src/app/start-stil.js";
import { ansichtErlaubt } from "../src/app/navigation.js";
import { readFileSync } from "node:fs";

const HEUTE = "2026-11-04";
const uhr = (datum, zeit) => new Date(berlinZeitpunkt(datum, zeit));
let A;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(uhr(HEUTE, "11:00"));
  A = await import("../src/App.jsx");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const ROLLEN = ["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"];
function betrieb() {
  const m = A.leererMandant("Start-Prüfung", "pflege");
  const e = m.einheiten[0].id;
  m.personen = ROLLEN.map((rolle, i) => ({ ...A.zugangsPerson(rolle, e, i + 1), id: rolle, vorname: "Test", nachname: rolle }));
  m.abweichungen = { [`mitarbeiter|${HEUTE}`]: "F", [`subplaner|${HEUTE}`]: "F" };
  m.erfassung = {};
  m.einstempeln = { [`mitarbeiter|${HEUTE}`]: { start: "06:02", startAm: uhr(HEUTE, "06:02").toISOString() } };
  return m;
}
function sitzFuer(m, rolle) {
  const mig = migriere({ version: 5, stand: 1, mandanten: [m] });
  if (!mig.ok) throw new Error(`Migration: ${mig.grund}`);
  const ms = bestandFuerRolle(personenAngleichen(mig.bestand), { rolle, person: rolle, betrieb: 0 }).mandanten[0];
  return { rolle: "kunde", db: { mandanten: [ms], session: { mandantId: ms.id, personId: rolle, rolle } }, mandant: ms,
    person: ms.personen.find((p) => p.id === rolle) };
}
const akt = new Proxy({}, { get: () => () => {} });
const text = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const start = (s) => text(h(A.Prioritaeten, { sitz: s, akt, gehZu: () => {}, oeffneTag: () => {} }));
const startHtml = (s) => renderToStaticMarkup(h(A.Prioritaeten, { sitz: s, akt, gehZu: () => {}, oeffneTag: () => {} }));
const telefonHtml = (s) => renderToStaticMarkup(h(A.MHeute, { sitz: s, akt, setTab: () => {}, oeffnen: () => {} }));

describe("Startseite (Rechner, Referenz 00)", () => {
  /* W60: Der Gruß folgt der betrieblichen Uhr (Europe/Berlin, ZEIT-C), nicht der Zeitzone des Geräts oder Prozesses —
     auf der CI (TZ=UTC) war 11:00 Berlin sonst 10:00 und „Guten Morgen“ neben dem Berliner Datum. */
  it("Gruß nach Berliner Uhr, unabhängig von der Zeitzone des Prozesses", () => {
    try {
      for (const [zeit, soll] of [["04:59", "Gute Nacht"], ["10:59", "Guten Morgen"], ["11:00", "Guten Tag"], ["17:59", "Guten Tag"], ["18:00", "Guten Abend"]]) {
        vi.setSystemTime(uhr(HEUTE, zeit));
        expect(S.gruss(), `${zeit} Berlin`).toBe(soll);
      }
      /* Review Opus: auch in der Sommerzeit (MESZ, UTC+2) — unter TZ=UTC liegen die Grenzen dann zwei Stunden früher. */
      for (const [zeit, soll] of [["04:59", "Gute Nacht"], ["10:59", "Guten Morgen"], ["11:00", "Guten Tag"], ["18:00", "Guten Abend"]]) {
        vi.setSystemTime(uhr("2026-07-15", zeit));
        expect(S.gruss(), `${zeit} Berlin (MESZ)`).toBe(soll);
      }
    } finally { vi.setSystemTime(uhr(HEUTE, "11:00")); }
    expect(S.gruss(5)).toBe("Guten Morgen");
  });

  it("offene Krankmeldung steht in „Heute zu erledigen“, nicht nur unter „Alles Weitere“; wer nicht bestätigen darf, sieht sie dort nicht", () => {
    const m = betrieb();
    m.krankmeldungen = [{ id: "km1", personId: "mitarbeiter", von: HEUTE, bis: HEUTE, status: "eingegangen", verlauf: [] }];
    const kachel = (rolle) => startHtml(sitzFuer(m, rolle)).split('aria-label="Heute zu erledigen"')[1].split("</section>")[0];
    for (const rolle of ["leitung", "planer", "subplaner"]) expect(kachel(rolle), rolle).toContain("Krankmeldung zu bestätigen");
    expect(kachel("mitarbeiter")).not.toContain("Krankmeldung zu bestätigen");
  });

  it("Gruß wie in der Referenz, Kacheln je Recht", () => {
    const m = betrieb();
    for (const rolle of ROLLEN) {
      const s = sitzFuer(m, rolle);
      const t = start(s), html = startHtml(s);
      expect(t, rolle).toContain("Guten Tag, Test");
      expect(html, rolle).toContain('class="st-k st-erledigen" aria-label="Heute zu erledigen"');
      const lage = darf(s, "plan.view.unit");
      for (const k of ['class="st-k st-held" aria-label="Heute im Dienst"', 'class="st-k st-woche" aria-label="Diese Woche"',
        'class="st-k st-pruefung" aria-label="Prüfung"']) expect(html.includes(k), `${rolle}: ${k}`).toBe(lage);
    }
    expect(darf(sitzFuer(m, "leitung"), "plan.view.unit")).toBe(true);
    /* Ohne plan.view.unit (betriebseigene Rechtetabelle) nur „Heute zu erledigen“ — gleiche Bedingung wie zuvor die Kennzahlen. */
    const ohne = sitzFuer(betrieb(), "mitarbeiter");
    ohne.mandant.matrix = { ...(ohne.mandant.matrix || {}), mitarbeiter: ["plan.view.own", "req.create", "account.view.own"] };
    expect(darf(ohne, "plan.view.unit")).toBe(false);
    const html = startHtml(ohne);
    expect(html).toContain('aria-label="Heute zu erledigen"');
    expect(html).not.toContain('aria-label="Heute im Dienst"');
    expect(html).toContain("st-bento ohne-held");
  });
  it("Keine erfundene Zahl: Ring aus besetzung, Prüfung aus pruefen", () => {
    const s = sitzFuer(betrieb(), "leitung");
    const bes = Object.values(besetzung(s.mandant, HEUTE)).filter((b) => b.soll > 0);
    const soll = bes.reduce((a, b) => a + b.soll, 0), ist = bes.reduce((a, b) => a + Math.min(b.anzahl, b.soll), 0);
    const html = startHtml(s);
    if (soll > 0) expect(html).toContain(`aria-label="${ist} von ${soll} Plätzen besetzt"`);
    else expect(html).toContain("Heute ist kein Bedarf festgelegt.");
    const befunde = pruefen(s.mandant, "2026-11-01", HEUTE);
    const t = text(h("div", { dangerouslySetInnerHTML: { __html: html } }));
    /* Halbkreis des Ausgleichszeitraums aus ausgleichPruefen (höchster Durchschnitt je Werktag × 6), Pillen aus pruefen. */
    const ausgl = S.ausgleichSpitze(s.mandant, HEUTE);
    expect(ausgl).not.toBeNull();
    expect(html).toContain(`aria-label="${n1(ausgl.woche)} Stunden im Schnitt pro Woche, Grenze 48 Stunden"`);
    const v = befunde.filter((x) => x.schwere === "danger").length, w = befunde.filter((x) => x.schwere === "warn" || x.schwere === "info").length;
    if (v) expect(t).toMatch(new RegExp(`${v} (Verstoß|Verstöße)`));
    if (w) expect(t).toMatch(new RegExp(`${w} (Hinweis|Hinweise)`));
  });
  it("Prüfung ohne Ist-Daten: kein Halbkreis, Zahl der Befunde", () => {
    const sv = sitzFuer(betrieb(), "subplaner");
    if (!darf(sv, "plan.view.unit")) return;
    expect(S.ausgleichSpitze(sv.mandant, HEUTE)).toBeNull();
    /* E-15 (Betreiberentscheidung 2026-12-03): Die Schichtverantwortung sieht auf der Startseite nur ihre Einheit —
       die Zahl kommt jetzt aus der Bereichsprüfung ihrer Einheit (pruefenEinheit), nicht mehr betriebsweit. */
    const eid = S.bereichsAuswahl(sv).einheiten[0].id;
    expect(eid).toBe(eigeneEinheitVon(sv));
    const befunde = pruefenEinheit(sv.mandant, eid, "2026-11-01", HEUTE).length;
    expect(start(sv)).toMatch(new RegExp(`Prüfung Dieser Monat bis heute ${befunde} Befund`));
  });
  it("Intelligence nur bei wirksamem Planer; Personen aus ersatzVorschlaege", () => {
    const s = sitzFuer(betrieb(), "leitung");
    const an = S.intelligenceSichtbar(s);
    expect(startHtml(s).includes('aria-label="Intelligence"')).toBe(an);
    const v = S.naechsterVorschlag(s.mandant, HEUTE);
    if (v) {
      const erwartet = ersatzVorschlaege(s.mandant, v.d, v.da.id).filter((x) => x.moeglich).slice(0, 2).map((x) => x.person.id);
      expect(v.personen.map((x) => x.person.id)).toEqual(erwartet);
      const html = renderToStaticMarkup(h(S.IntelligenceKachel, { sitz: s, d0: HEUTE, oeffneTag: () => {}, gehZu: () => {} }));
      for (const x of v.personen) expect(html).toContain(`${x.person.vorname} ${x.person.nachname}`);
    }
  });
  /* I-1 (W6b-Review 0ed91cc): Schichtverantwortung ohne plan.edit.all sucht Ersatz nur in der eigenen Einheit — der Server
     nähme das Eintragen woanders ohnehin nicht an. Leitung und Planung: betriebsweit. */
  it("Intelligence: Schichtverantwortung schlägt nur Personen der eigenen Einheit vor", () => {
    const leitung = sitzFuer(betrieb(), "leitung"), sv = sitzFuer(betrieb(), "subplaner");
    expect(S.vorschlagEinheit(leitung)).toBeNull();
    expect(darf(sv, "plan.edit.all")).toBe(false);
    const eid = S.vorschlagEinheit(sv);
    expect(eid).toBeTruthy();
    const m = leitung.mandant;
    const v = S.naechsterVorschlag(m, HEUTE, eid);
    if (v) for (const x of v.personen) expect(einheitAm(x.person, v.d)).toBe(eid);
    const fremd = S.naechsterVorschlag(m, HEUTE, "gibt-es-nicht");
    if (fremd) expect(fremd.personen).toEqual([]);
    if (fremd) expect(renderToStaticMarkup(h(S.IntelligenceKachel, { sitz: { ...leitung, person: { ...leitung.person } }, d0: HEUTE, oeffneTag: () => {}, gehZu: () => {}, einheit: "gibt-es-nicht" })))
      .toContain("Niemand aus deiner Einheit verfügbar");
  });
  /* I-2: Der Halbkreis rechnet über die Sitzungssicht, nicht zwingend über das ganze Team. */
  it("Prüfung: Unterzeile „höchster Wert in deiner Sicht“", () => {
    const t = start(sitzFuer(betrieb(), "leitung"));
    expect(t).toContain("Ausgleichszeitraum, höchster Wert in deiner Sicht");
    expect(t).not.toContain("höchster Wert im Team");
  });
  it("Datenschutz: fremde Stempel nur mit allen Ist-Daten", () => {
    const m = betrieb();
    const leitung = start(sitzFuer(m, "leitung"));
    expect(leitung).toMatch(/Eingestempelt 1 von \d+/);
    const sv = sitzFuer(m, "subplaner");
    expect(sv.mandant.sichtIstDaten).toBeTruthy();
    if (darf(sv, "plan.view.unit")) {
      const t = start(sv);
      expect(t).not.toMatch(/Eingestempelt \d+ von/);
      expect(t).toMatch(/Eingeteilt \d+/);
    }
  });
  it("Schnellwege nur mit Recht; „Mein Dienst heute“ bleibt für Beschäftigte", () => {
    const m = betrieb();
    const lt = start(sitzFuer(m, "leitung"));
    expect(lt).toContain("Anträge entscheiden");
    expect(lt).not.toContain("Mein Dienst heute");
    const ma = start(sitzFuer(m, "mitarbeiter"));
    expect(ma).not.toContain("Anträge entscheiden");
    expect(ma).not.toContain("Daten importieren");
    expect(ma).toContain("Krank melden");
    expect(ma).toContain("Mein Dienst heute");
    expect(ma).toContain("Eingestempelt 06:02");
  });
});

describe("Telefon „Heute“ (Referenz 43)", () => {
  it("Heldenkachel des Dienstes mit Stempeln, Wochenleiste, Stunden aus istStunden/sollStunden", () => {
    const m = betrieb();
    const s = sitzFuer(m, "mitarbeiter");
    const html = telefonHtml(s);
    expect(html).toContain('class="th-held"');
    expect(html).toContain("Dein Dienst heute");
    expect(html).toContain("Ausstempeln");
    expect(html).toContain('aria-label="Diese Woche"');
    expect(html).toContain('aria-current="date"');
    const ist = istStunden(s.mandant, s.person, "2026-11"), soll = sollStunden(s.mandant, s.person, "2026-11");
    expect(ist.nichtVerfuegbar).toBeFalsy();
    /* WCAG 2.5.3 (axe label-content-name-mismatch, abnahme-b): Namen aus dem sichtbaren Inhalt, kein abweichendes aria-label. */
    const ohneTags = html.replace(/<[^>]+>/g, "");
    expect(ohneTags).toContain(`${n1(ist.gesamt)} von ${n1(soll)} Stunden im Monat`);
    expect(html).not.toMatch(/class="th-k mitte"[^>]*aria-label/);
    const tage = html.match(/<button[^>]*class="th-tag[^"]*"[^>]*>[\s\S]*?<\/button>/g);
    expect(tage).toHaveLength(7);
    for (const t of tage) {
      expect(t).not.toContain("aria-label");
      expect(t.replace(/<[^>]+>/g, "")).toMatch(/^(Mo|Di|Mi|Do|Fr|Sa|So) \d{1,2}\. – .+$/);
    }
  });
  it("Ohne Ist-Daten (Betriebsrat) nur das Soll, keine 0", () => {
    const s = sitzFuer(betrieb(), "betriebsrat");
    const html = telefonHtml(s);
    expect(html).toContain("Soll-Stunden im Monat");
    expect(html.replace(/<[^>]+>/g, "")).toMatch(/[\d,]+ Soll-Stunden im Monat/);
    expect(html).not.toContain('class="th-ring"');
  });
  it("Tauschkachel zählt offene Anfragen anderer ohne Partner", () => {
    const m = betrieb();
    m.anfragen = [{ id: "t1", typ: "tausch", status: "offen", personId: "planer", von: HEUTE, bis: HEUTE, erstellt: "2026-11-01" }];
    const t = text(h(A.MHeute, { sitz: sitzFuer(m, "mitarbeiter"), akt, setTab: () => {}, oeffnen: () => {} }));
    expect(t).toContain("1 Kollegin oder Kollege sucht Tausch");
  });
});

/* W4-Abnahme 24–46 (Zusatz des Koordinators an W3): Telefon 43/44/45 und Titel 27 näher an der Referenz. */
describe("Telefon nach W4-Abnahme (Referenzen 43, 44, 45) und Titel 27", () => {
  let M, V;
  beforeAll(async () => { M = await import("../src/ansichten/mobil.jsx"); V = await import("../src/ansichten/verteilung.jsx"); });
  const plan = (s) => renderToStaticMarkup(h(M.MPlan, { sitz: s, akt, oeffnen: () => {} }));
  const anliegen = (s) => renderToStaticMarkup(h(M.MAnliegen, { sitz: s, akt, oeffnen: () => {} }));
  it("43: Gruß „Hallo, Vorname“ halbfett wie die Referenz", () => {
    const html = telefonHtml(sitzFuer(betrieb(), "mitarbeiter"));
    expect(html).toMatch(/<h1>Hallo, Test<\/h1>/);
    expect(startStil()).toMatch(/\.th-kopf h1\{[^}]*font-weight:600/);
  });
  it("43: ohne Dienst heute zeigt die dunkle Karte den nächsten Dienst, ohne Stempelknopf", () => {
    const m = betrieb();
    m.abweichungen = { "mitarbeiter|2026-11-06": "F" };
    m.einstempeln = {};
    m.freigaben = { "2026-11": { stand: 1 } };
    const html = telefonHtml(sitzFuer(m, "mitarbeiter"));
    expect(html).toContain('class="th-held"');
    expect(html).toContain("Nächster Dienst");
    expect(html).not.toContain("Einstempeln");
    expect(html.indexOf('class="th-held"')).toBeLessThan(html.indexOf('aria-label="Diese Woche"'));
  });
  it("43: offener Dienst von gestern steht unter der dunklen Karte, Stempeln nur dort", () => {
    const m = betrieb();
    m.einstempeln = { "mitarbeiter|2026-11-03": { start: "21:30", startAm: uhr("2026-11-03", "21:30").toISOString() } };
    const html = telefonHtml(sitzFuer(m, "mitarbeiter"));
    const held = html.indexOf('class="th-held"'), gestern = html.indexOf("Offener Dienst von gestern");
    expect(held).toBeGreaterThanOrEqual(0);
    expect(gestern).toBeGreaterThan(held);
    expect(html.slice(held, gestern)).not.toContain("stempeln");
  });
  it("44: Mein Plan beginnt mit der Woche (KW-Tageskarten), Filterpillen klein", () => {
    const html = plan(sitzFuer(betrieb(), "mitarbeiter"));
    expect(html).toMatch(/aria-selected="true"[^>]*>Woche</);
    expect(html).toContain("KW");
    expect(html).toContain('class="m-filter');
    expect(startStil()).toMatch(/\.m-filter\{[^}]*font-size:13px/);
  });
  it("45: „Frei beantragen“ dunkel, „Krank melden“ neutral", () => {
    const html = anliegen(sitzFuer(betrieb(), "mitarbeiter"));
    expect(html).toMatch(/class="btn btn-plain m-tinte[^"]*"[^>]*>Frei beantragen/);
    expect(html).toMatch(/class="btn btn-plain m-neutral[^"]*"[^>]*>(?:(?!<\/button>)[\s\S])*?Krank melden<\/button>/);
    expect(html).not.toMatch(/btn-danger[^>]*>Krank melden/);
    expect(startStil()).toMatch(/\.m-tinte\{[^}]*background:var\(--v4-text\)[^}]*color:var\(--v4-flaeche\)/);
  });
  it("Telefon-Seitentitel halbfett (MTitel)", () => {
    const html = anliegen(sitzFuer(betrieb(), "mitarbeiter"));
    expect(html).toMatch(/<h1 style="[^"]*font-weight:600/);
  });
  it("27: Titel „Verteilung“", () => {
    const html = renderToStaticMarkup(h(V.Verteilung, { sitz: sitzFuer(betrieb(), "leitung"), ym: HEUTE.slice(0, 7) }));
    expect(html).toMatch(/<h1[^>]*>Verteilung<\/h1>/);
  });
});

describe("Gestalt: nur Tokens", () => {
  it("keine Farb- oder Schriftliterale, Radien nur als Stufe, Kachelradius 24 von W4", () => {
    const css = startStil().replace(/\/\*[\s\S]*?\*\//g, " ");
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    expect(css.replace(/font-family:inherit/g, "")).not.toMatch(/font-family/);
    for (const r of css.matchAll(/border-radius:([^;]+);/g))
      expect(r[1].trim()).toMatch(/^(var\(--(v4-r-(klein|mittel|gross|pille)|st-r)\)|50%)$/);
    expect(css).toContain("--st-r:var(--rahmen-r-kachel)");
  });
  it("Komponenten ohne Farbliterale", () => {
    for (const f of ["src/komponenten/startkacheln.jsx", "src/komponenten/telefon-heute.jsx", "src/komponenten/monatskopf.jsx"])
      expect(readFileSync(new URL(`../${f}`, import.meta.url), "utf8"), f).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  });
});

/* Monatsplan nach Referenz 08: Kennzahlen über dem Plan, Aktionsleiste mit Woche/Monat und der Freigabe rechts. */
describe("Monatsplan (Referenz 08)", () => {
  let MP; beforeAll(async () => { ({ Monatsplan: MP } = await import("../src/ansichten/monatsplan.jsx")); });
  const plan = (s, extra = {}) => renderToStaticMarkup(h(MP, { sitz: s, ym: "2026-11", setYm() {}, oeffneTag() {}, akt, ...extra }));
  it("Kennzahlen aus besetzung, planungssicherheit und pruefen; Prüfung nur mit plan.view.all", async () => {
    const { monatsBesetzung } = await import("../src/komponenten/monatskopf.jsx");
    for (const rolle of ROLLEN) {
      const s = sitzFuer(betrieb(), rolle);
      if (!darf(s, "plan.view.own")) continue;
      const html = plan(s);
      expect(html, rolle).toContain('aria-label="Kennzahlen des Monats"');
      expect(html, rolle).toContain('aria-label="Tage voll besetzt"');
      expect(html, rolle).toContain('aria-label="Änderungen im Monat"');
      expect(html.includes('aria-label="Prüfung"'), rolle).toBe(ansichtErlaubt(s, "plan.view.all"));
    }
    const s = sitzFuer(betrieb(), "leitung");
    const tage = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`);
    const mb = monatsBesetzung(s.mandant, tage, Object.fromEntries(tage.map((d) => [d, besetzung(s.mandant, d)])));
    const t = text(h("div", { dangerouslySetInnerHTML: { __html: plan(s) } }));
    if (mb.mitBedarf) expect(t).toContain(`Tage voll besetzt ${mb.voll} / ${mb.mitBedarf}`);
    else expect(t).toContain("Für diesen Monat ist kein Bedarf festgelegt.");
    const b = pruefen(s.mandant, "2026-11-01", "2026-11-30");
    const v = b.filter((x) => x.schwere === "danger").length, w = b.filter((x) => x.schwere === "warn").length;
    expect(t).toMatch(new RegExp(`Prüfung ${v || w} (Verstoß|Verstöße|Hinweis|Hinweise)`));
  });
  it("Freigabe genau einmal, rechts in der Aktionsleiste, nur mit plan.publish; Woche/Monat umschaltbar", () => {
    for (const rolle of ROLLEN) {
      const s = sitzFuer(betrieb(), rolle);
      const html = plan(s);
      const n = (html.match(/Plan freigeben|Erneut freigeben/g) || []).length;
      expect(n, rolle).toBe(darf(s, "plan.publish") ? 1 : 0);
      if (n) expect(html.indexOf("Plan freigeben"), rolle).toBeLessThan(html.indexOf('aria-label="Kennzahlen des Monats"'));
      expect(html, rolle).toContain('class="mk-umschalter"');
      expect(html, rolle).toMatch(/role="tab" aria-selected="true" tabindex="0" class="on">Monat</);
    }
    expect(plan(sitzFuer(betrieb(), "leitung"), { schmal: true })).not.toContain('class="mk-umschalter"');
  });
});

/* Betrieb nach Referenz 37 und Monatsknopf nach Referenz 34 (Auftrag des Koordinators, W3). */
describe("Betrieb (Referenz 37) und Planstand-Monatsknopf (Referenz 34)", () => {
  it("Betriebskarte und Einheiten nur aus dem Bestand; Tarifwerk als rechte Spalte", async () => {
    const { BetriebUeberblick, betriebKennzahlen } = await import("../src/komponenten/betrieb-ueberblick.jsx");
    const s = sitzFuer(betrieb(), "leitung");
    const m = s.mandant;
    const k = betriebKennzahlen(m, HEUTE);
    expect(k.personen).toBe(ROLLEN.length);
    expect(k.einheiten.map((e) => e.id)).toEqual(m.einheiten.map((e) => e.id));
    expect(k.einheiten.reduce((a, e) => a + e.personen, 0)).toBeLessThanOrEqual(k.personen);
    expect(k.hoechst).toBe(10);
    const html = renderToStaticMarkup(h(BetriebUeberblick, { m, tarifwerk: h("div", { id: "tw" }, "Tarifwerk") }));
    const t = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(t).toContain(m.name);
    expect(t).toMatch(new RegExp(`Personen ${k.personen}\\b`));
    if (k.woche !== null) expect(t).toContain(`Wochenarbeitszeit ${n1(k.woche)} h`);
    for (const e of m.einheiten) expect(t).toContain(e.name);
    expect(html).toContain('class="st-k bt-tarif-kurz"');
    expect(html).toContain('href="#betrieb-tarifwerk"');
    expect(html).toContain('<div id="betrieb-tarifwerk" class="bt-tarifwerk"><div id="tw">Tarifwerk</div></div>');
    expect(html).toBeTruthy();
    expect(html.indexOf('class="bt-rechts"')).toBeLessThan(html.indexOf('id="betrieb-tarifwerk"'));
    expect(html).not.toMatch(/<(input|select|textarea)\b/);
  });
  it("Monatsknopf: Monat zurück, laufender Monat, Monat vor; Jahreswechsel", async () => {
    const { MonatsKnopf, monatVersetzt } = await import("../src/komponenten/monatsknopf.jsx");
    expect(monatVersetzt("2026-01", -1)).toBe("2025-12");
    expect(monatVersetzt("2026-12", 1)).toBe("2027-01");
    expect(monatVersetzt("2026-10", 0)).toBe("2026-10");
    const html = renderToStaticMarkup(h(MonatsKnopf, { ym: "2026-10", setYm: () => {} }));
    expect(html).toContain("Oktober 2026");
    expect(html).toContain('aria-label="Monat zurück"');
    expect(html).toContain('aria-label="Monat vor"');
    const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
    expect(app).toContain('<H1 rubrik="Planung" right={<MonatsKnopf ym={ym} setYm={setYm} />}');
    expect(app).toContain("<BetriebUeberblick m={m} tarifwerk={<Tarifwerk sitz={sitz} akt={akt} />} />");
  });
  it("Komponenten ohne Farbliterale", () => {
    for (const f of ["src/komponenten/betrieb-ueberblick.jsx", "src/komponenten/monatsknopf.jsx"])
      expect(readFileSync(new URL(`../${f}`, import.meta.url), "utf8"), f).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  });
});
