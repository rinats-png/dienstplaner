/* ==========================================================================
   WP-I9 PR-C — VERBESSERN, Oberfläche: src/komponenten/planer-verbessern.jsx (Behälter PlanerVerbessern, Darstellung PlanerVerbessernAnsicht)

   Wie intelligence-planer-lauf-ui.test.js: Im Repository gibt es keinen Browser und kein jsdom. Die ECHTE Behälter-Komponente läuft mit einem kleinen Ersatz
   für die Hooks (Aufräumfunktionen der Effekte beim Wechsel der Abhängigkeiten und beim Verlassen); die Darstellung wird mit renderToStaticMarkup und über den
   Baum der Elemente geprüft. Aktionen sind ersetzt (vi.fn). Nur synthetische Daten, kein Netz, keine Uhr.
   1. Darstellung: Zustände (zu, Leerzustand, Liste, geprüft, Ergebnis, Rücknahme), role/aria, keine Inline-Stile, keine Farbwerte, keine Rohkennungen.
   2. Rechte: nur Leitung und Planung, nie Demo, nie ohne Aktionen.
   3. Ablauf: Begutachten → Auswahl → Prüfen → Bestätigung des Nicht-Bewerteten → Übernahme; jede Änderung der Auswahl nimmt Prüfung und Bestätigung zurück.
   4. Fehler und Absagen: Text der Kennung, Folge bei veröffentlichtem Monat, Liste verbraucht.
   5. Ablehnen und Rücknahme (Liste, Sperre, Prüfung mit Warnung, Bestätigung, Fokus).
   6. Monatswechsel, Verlassen, Mehrfachklick.
   Aufruf: TZ=UTC npx vitest run pruefungen/intelligence-planer-verbessern-ui.test.js --maxWorkers=1 --testTimeout=180000
   ========================================================================== */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RT = vi.hoisted(() => ({ aktiv: false, i: 0, slots: [], wartend: [], dirty: false }));
vi.mock("react", async (original) => {
  const R = /** @type {any} */ (await original());
  const slot = (neu) => { const i = RT.i++; if (!(i in RT.slots)) RT.slots[i] = neu(); return RT.slots[i]; };
  const gleich = (a, b) => !!a && !!b && a.length === b.length && a.every((x, k) => Object.is(x, b[k]));
  const useState = (init) => {
    if (!RT.aktiv) return R.useState(init);
    const s = slot(() => ({ w: typeof init === "function" ? init() : init }));
    return [s.w, (x) => { s.w = typeof x === "function" ? x(s.w) : x; RT.dirty = true; }];
  };
  const useRef = (init) => (RT.aktiv ? slot(() => ({ current: init })) : R.useRef(init));
  const useMemo = (fn, deps) => {
    if (!RT.aktiv) return R.useMemo(fn, deps);
    const s = slot(() => ({ deps: null, w: undefined }));
    if (!gleich(s.deps, deps)) { s.w = fn(); s.deps = deps; }
    return s.w;
  };
  const useEffect = (fn, deps) => {
    if (!RT.aktiv) return R.useEffect(fn, deps);
    const s = slot(() => ({ deps: null, aufraeumen: null }));
    if (!gleich(s.deps, deps)) { s.deps = deps; RT.wartend.push(() => { if (typeof s.aufraeumen === "function") s.aufraeumen(); s.aufraeumen = fn() || null; }); }
  };
  return { ...R, useState, useRef, useMemo, useEffect, default: { ...(R.default || R), useState, useRef, useMemo, useEffect } };
});
const ZUGANG = vi.hoisted(() => ({ demo: false }));
vi.mock("../src/speicher.js", () => ({ zugangsdaten: () => ({ demo: ZUGANG.demo }) }));

import { PlanerVerbessern, PlanerVerbessernAnsicht, VERBESSERN_TEXTE } from "../src/komponenten/planer-verbessern.jsx";
import { VORSCHLAG_FEHLER, PLANER_LAUF_TEXT } from "../src/lib/planer-oberflaeche.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEZ = "2026-12", JAN = "2027-01";
const st = { am: "2026-11-27T10:00:00.000Z", vonRolle: "leitung" };
const FREI = { betrieb: { an: true, ...st }, betriebsratFrage: { antwort: "nein", ...st }, planerSchalter: { an: true, ...st } };
const m = { id: "m-a", einstellungen: { kiSteuerung: FREI },
  personen: [{ id: "zq-person-7", vorname: "Anna", nachname: "Alt", rolle: "mitarbeiter" }, { id: "zq-person-9", vorname: "Bert", nachname: "Bau", rolle: "mitarbeiter" }],
  dienstarten: [{ id: "zq-dienst-F", name: "Frühdienst" }, { id: "zq-dienst-N", name: "Nachtdienst" }], abweichungen: {} };
const sitzFuer = (rolle) => ({ rolle: "kunde", zugangRolle: rolle, mandant: m, person: { id: "x1", rolle, vorname: "V", nachname: "N" } });
const sitz = sitzFuer("leitung");
const VV = `vv-${"a".repeat(32)}`, PU = `pu-${"b".repeat(32)}`, PU2 = `pu-${"c".repeat(32)}`;
const W = (g, n) => ({ vorher: { gesetz: g, qualifikation: 0, besetzung: 0, muss: 0, soll: null, verteilung: null }, nachher: { gesetz: n, qualifikation: 0, besetzung: 0, muss: 0, soll: null, verteilung: null } });
const AENDERUNGEN = [
  { index: 0, typ: "ersetzen", datum: "2026-12-10", dienstId: "zq-dienst-F", vonPersonId: "zq-person-7", nachPersonId: "zq-person-9", grund: "ruhezeit", wirkung: W(1, 0) },
  { index: 1, typ: "ersetzen", datum: "2026-12-11", dienstId: "zq-dienst-N", vonPersonId: "zq-person-9", nachPersonId: "zq-person-7", grund: "nachtfolge", wirkung: W(0, 0) }];
const ERZEUGT = { ok: true, text: "", status: 201, daten: { ok: true, vorschlag: VV, aenderungen: AENDERUNGEN, ym: DEZ, konflikte: 3, unveraendert: 1, mitgeloest: 0, ungeprueft: 0, konflikteAbgeschnitten: 0,
  nichtBewertet: ["ausgleichszeitraum", "wunsch"], aufwand: { grenze: 10, verbraucht: 1, ausgeschoepft: false }, mitteilungen: { versandt: false } } };
const GEPRUEFT = { ok: true, text: "", status: 200, daten: { ok: true, geprueft: true, geschrieben: false, anzahl: 2, nichtBewertet: ["ausgleichszeitraum", "wunsch", "soll"] } };
const UEBERNOMMEN = { ok: true, text: "", status: 200, daten: { ok: true, geschrieben: true, anzahl: 2, zeitraum: { von: "2026-12-10", bis: "2026-12-11" }, rueckgaengigBis: "2027-01-07",
  rueckgaengigVerdraengt: 0, mitteilungen: { versandt: false, planFreigegeben: false } } };
const WARNUNG = { befunde: { gesetz: 1, qualifikation: 0, muss: 0, sonstige: 0, nichtBewertbar: 0 }, unterbesetzt: [{ datum: "2026-12-10", dienstId: "zq-dienst-F", fehlt: 1, qualFehlt: false }],
  vollstaendigBewertbar: false, nichtBewertet: ["ausgleichszeitraum", "wunsch"] };
const EINTRAG = (id, extra = {}) => ({ uebernahme: id, ym: DEZ, anzahl: 2, von: "2026-12-10", bis: "2026-12-11", rueckgaengigBis: "2027-01-07", gesperrt: null, ...extra });
const nachlauf = () => new Promise((r) => setTimeout(r, 0));
const aufschub = () => { let los; const p = new Promise((r) => { los = r; }); return { p, los }; };

/* ---- Baum der Elemente ---- */
const finde = (n, test, aus = []) => {
  if (!n || typeof n !== "object") return aus;
  if (Array.isArray(n)) { n.forEach((x) => finde(x, test, aus)); return aus; }
  if (n.props) { if (test(n)) aus.push(n); finde(n.props.children, test, aus); }
  return aus;
};
const textVon = (c) => (Array.isArray(c) ? c.map(textVon).join("") : typeof c === "string" || typeof c === "number" ? String(c) : "");
const baum = (p) => PlanerVerbessernAnsicht(p);
const markup = (p) => renderToStaticMarkup(h(PlanerVerbessernAnsicht, p));
const knoepfe = (b) => finde(b, (n) => typeof n.props.onClick === "function");
const knopf = (b, text) => knoepfe(b).find((n) => textVon(n.props.children).trim() === text) || null;
const knoepfeMit = (b, text) => knoepfe(b).filter((n) => textVon(n.props.children).trim() === text);
const ROHKENNUNG = /vv-[0-9a-f]{8}|pu-[0-9a-f]{8}|pa-[0-9a-f]{8}|zq-person|zq-dienst/;

/** Ein Aufbau: Hook-Ersatz mit Aufräumfunktionen, Rendern wie React, Verlassen der Ansicht. */
function aufbau(extra = {}, eig = {}) {
  const akt = { planerVerbessernErzeugen: vi.fn(async () => ERZEUGT), planerVerbessernPruefen: vi.fn(async () => GEPRUEFT), planerVerbessernUebernehmen: vi.fn(async () => UEBERNOMMEN),
    planerVerbessernAblehnen: vi.fn(async () => ({ ok: true, text: "", status: 200, daten: { ok: true, geschrieben: true, abgelehnt: 2 } })),
    planerVerbessernRueckgaengigListe: vi.fn(async () => ({ ok: true, daten: { eintraege: [] } })),
    planerVerbessernRueckgaengigPruefen: vi.fn(async () => ({ ok: true, daten: { ok: true, geprueft: true, anzahl: 2, warnung: WARNUNG } })),
    planerVerbessernRueckgaengigAusfuehren: vi.fn(async () => ({ ok: true, daten: { ok: true, geschrieben: true, anzahl: 2, zeitraum: { von: "2026-12-10", bis: "2026-12-11" }, warnung: WARNUNG } })),
    planerBerechnungAbbrechen: vi.fn(), ...extra };
  let eigenschaften = { m, ym: DEZ, sitz, akt, startOffen: true, freigegeben: true, ...eig };
  let eingehaengt = true;
  const rendere = (neu = {}) => {
    eigenschaften = { ...eigenschaften, ...neu };
    let ansicht = null;
    for (let n = 0; n < 12; n++) {
      RT.aktiv = true; RT.i = 0; RT.dirty = false;
      try { ansicht = PlanerVerbessern(eigenschaften); } finally { RT.aktiv = false; }
      RT.wartend.splice(0).forEach((f) => f());
      if (!RT.dirty) break;
    }
    return ansicht && ansicht.props ? ansicht.props : ansicht;
  };
  const sicht = async (neu) => { await nachlauf(); return rendere(neu); };
  const verlassen = () => { if (!eingehaengt) return; eingehaengt = false; RT.slots.forEach((s) => { if (s && typeof s.aufraeumen === "function") { s.aufraeumen(); s.aufraeumen = null; } }); };
  /** Führt `fn(props)` aus, wartet ab und gibt die neuen Eigenschaften zurück. */
  const tu = async (fn) => { await fn(rendere()); return sicht(); };
  return { akt, rendere, sicht, verlassen, tu };
}
beforeEach(() => { RT.slots = []; RT.wartend = []; RT.i = 0; RT.dirty = false; RT.aktiv = false; ZUGANG.demo = false; });

/** Bis zur Liste: Begutachten, alle auswählen. */
async function biszurListe(a) {
  await a.sicht();
  let p = await a.tu((x) => x.onErstellen());
  expect(p.liste, "Liste da").not.toBeNull();
  return p;
}

describe("1. Darstellung", () => {
  it("zu: Titel, Hinweis, Knopf „Verbessern anzeigen“ mit aria-expanded; Region mit Namen; eine Ansage-Region (role=status), zuerst leer; keine Inline-Stile, keine Farbwerte", () => {
    const html = markup({ ym: DEZ });
    expect(html).toContain('role="region"');
    expect(html).toContain('aria-label="Plan verbessern, 12/2026"');
    expect(html).toMatch(/<div class="nurLeser" role="status" aria-live="polite" aria-atomic="true" data-testid="planer-verbessern-ansage"><\/div>/);
    expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*aria-controls="planer-verbessern-inhalt"[^>]*>Verbessern anzeigen<\/button>/);
    expect(html).not.toContain("planer-verbessern-inhalt\">");
    expect(html).not.toMatch(/ style="|#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(/);
  });
  it("offen ohne Liste: Knopf „Plan begutachten“, Rücknahme-Abschnitt mit Lade-, Fehler- und Leerzustand", () => {
    const laden = markup({ ym: DEZ, offen: true });
    expect(laden).toContain("Plan begutachten");
    expect(laden).toContain(VERBESSERN_TEXTE.rueckLaden);
    const leer = markup({ ym: DEZ, offen: true, rueckListe: { zustand: "fertig", eintraege: [], text: "" } });
    expect(leer).toContain(VERBESSERN_TEXTE.rueckLeer);
    const fehler = markup({ ym: DEZ, offen: true, rueckListe: { zustand: "fehler", eintraege: [], text: "Das hat nicht geklappt." } });
    expect(fehler).toContain("Das hat nicht geklappt.");
    expect(fehler).toContain("Liste neu laden");
  });
  it("Liste: jede Änderung mit Tag, Dienst, Namen, Grund und Wirkung (details), Auswahl-Knopf mit aria-pressed und vollständigem Namen; Zähler; keine Rohkennungen", () => {
    const zeilen = [{ index: 0, datum: "2026-12-10", dienstName: "Frühdienst", vonName: "Anna Alt", nachName: "Bert Bau", grundText: "Die Ruhezeit wird unterschritten.",
      wirkung: [{ stufe: "gesetz", name: "Gesetzliche Vorgaben", vorher: 1, nachher: 0 }, { stufe: "soll", name: "Sollregeln", vorher: null, nachher: null }] }];
    const html = markup({ ym: DEZ, offen: true, liste: { zeilen, zaehler: "Gefundene Konflikte: 3.", grenze: false }, auswahl: [0] });
    expect(html).toContain("Do 10.12. · Frühdienst: Anna Alt wird durch Bert Bau ersetzt.");
    expect(html).toContain("Grund: Die Ruhezeit wird unterschritten.");
    expect(html).toMatch(/<details><summary>Wirkung auf die Regelprüfung \(ein kleinerer Wert ist besser\)<\/summary>/);
    expect(html).toContain("Gesetzliche Vorgaben: 1 → 0");
    expect(html).toContain("Sollregeln: nicht bewertet");
    expect(html).toMatch(/aria-pressed="true"[^>]*aria-label="Ausgewählt \(Änderung übernehmen\): Anna Alt durch Bert Bau, Do 10.12., Frühdienst"/);
    expect(html).toContain("1 von 1 ausgewählt");
    expect(html).toContain("Gefundene Konflikte: 3.");
    expect(html).not.toMatch(ROHKENNUNG);
    expect(html).not.toMatch(/ style=/);
  });
  it("geprüft: Abschnitt „Das wird nicht bewertet“ mit Liste und Kontrollkästchen mit sichtbarer Beschriftung; „Übernahme bestätigen“ ist aus, bis das Kontrollkästchen gesetzt ist", () => {
    const zeilen = [{ index: 0, datum: "2026-12-10", dienstName: "Frühdienst", vonName: "A", nachName: "B", grundText: "x.", wirkung: [] }];
    const eig = { ym: DEZ, offen: true, liste: { zeilen, zaehler: "", grenze: false }, auswahl: [0], geprueft: { anzahl: 1, nichtBewertet: ["Wünsche der Beschäftigten"] } };
    const ohne = markup({ ...eig, nbBestaetigt: false });
    expect(ohne).toContain("Das wird nicht bewertet");
    expect(ohne).toContain("<li>Wünsche der Beschäftigten</li>");
    expect(ohne).toMatch(/<label><input type="checkbox"[^>]*\/> Ich habe gelesen, dass die genannten Punkte nicht bewertet wurden\.<\/label>/);
    expect(ohne).toMatch(/<button[^>]*disabled[^>]*>Übernahme bestätigen<\/button>/);
    const mit = markup({ ...eig, nbBestaetigt: true });
    expect(mit).toMatch(/<input type="checkbox" checked/);
    expect(mit).not.toMatch(/<button[^>]*disabled[^>]*>Übernahme bestätigen<\/button>/);
  });
  it("Rücknahme: Eintrag mit Zahl, Zeitraum und Frist; gesperrter Eintrag aus, mit Grund und Folge; Prüfung zeigt Warnung mit Vorbehalt, nie „unbedenklich“", () => {
    const eintraege = [EINTRAG(PU), EINTRAG(PU2, { gesperrt: "monat-veroeffentlicht", gesperrtText: VORSCHLAG_FEHLER["monat-veroeffentlicht"], folgeText: VERBESSERN_TEXTE.folge["monat-veroeffentlicht"] })];
    const warnung = { befunde: { zeilen: [{ name: "Gesetzliche Vorgaben", anzahl: 1 }], gesamt: 1 }, unterbesetzt: { zustand: "luecken", zeilen: [{ datum: "2026-12-10", dienstName: "Frühdienst", fehlt: 1, qualFehlt: false }] },
      nichtBewertet: ["Wünsche der Beschäftigten"] };
    const html = markup({ ym: DEZ, offen: true, rueckListe: { zustand: "fertig", eintraege, text: "" }, rueck: { uebernahme: PU, anzahl: 2, warnung } });
    expect(html).toContain("2 Änderungen, Do 10.12. bis Fr 11.12.; zurücknehmbar bis 07.01.2027");
    expect(html).toMatch(/<button[^>]*disabled[^>]*aria-label="Rückgängig: 2 Änderungen, Do 10.12. bis Fr 11.12\."[^>]*>Rückgängig<\/button>/);
    expect(html).toContain("Nicht zurücknehmbar: " + VORSCHLAG_FEHLER["monat-veroeffentlicht"]);
    expect(html).toContain(VERBESSERN_TEXTE.folge["monat-veroeffentlicht"]);
    expect(html).toContain("Warnung zur Rücknahme");
    expect(html).toContain("Nach der Rücknahme neu entstehende Befunde: 1");
    expect(html).toContain("Do 10.12. · Frühdienst: 1 fehlt");
    expect(html).toContain("Rücknahme bestätigen");
    expect(html).not.toMatch(/unbedenklich(?!\.)|alles in Ordnung(?!:)/);
    expect(html).not.toMatch(ROHKENNUNG);
  });
  it("Warnung ohne bewertbare Befunde: „nicht bewertbar“, nie „keine Verstöße“; mit 0 Befunden der Vorbehalt zu Ausgleichszeitraum und Wünschen", () => {
    const w0 = (befunde) => ({ befunde, unterbesetzt: { zustand: "nicht_bewertbar", zeilen: [] }, nichtBewertet: ["Wünsche der Beschäftigten"] });
    const u = markup({ ym: DEZ, offen: true, rueckErgebnis: { anzahl: 1, zeitraum: null, warnung: w0(null) } });
    expect(u).toContain(VERBESSERN_TEXTE.warnungUnbekannt);
    expect(u).toContain(VERBESSERN_TEXTE.nichtBewertbar);
    const n = markup({ ym: DEZ, offen: true, rueckErgebnis: { anzahl: 1, zeitraum: null, warnung: w0({ zeilen: [], gesamt: 0 }) } });
    expect(n).toContain(VERBESSERN_TEXTE.warnungKeine);
    expect(n).toContain("Der Ausgleichszeitraum und die Wünsche werden nicht bewertet");
  });
  it("Texte: deutsch, keine Rohkennungen und keine Farbwerte im Quelltext der Komponente", async () => {
    const q = await readFile(path.join(WURZEL, "src/komponenten/planer-verbessern.jsx"), "utf8");
    expect(q).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    expect(q).not.toMatch(/style=\{|style="/);
    for (const [k, t] of Object.entries(VERBESSERN_TEXTE)) if (typeof t === "string") expect(t, k).not.toMatch(/\b[a-z]+(?:-[a-z]+)+\b(?!\s*(?:Datensatz|Datensätze))/);
  });
});

describe("2. Rechte", () => {
  it("nur Leitung und Planung mit Aktionen; Schichtverantwortung, Beschäftigte, Betriebsrat, Demo, ohne Betrieb oder ohne Aktion: nichts", async () => {
    for (const rolle of ["leitung", "planer"]) { const a = aufbau({}, { sitz: sitzFuer(rolle) }); expect(await a.sicht(), rolle).not.toBeNull(); }
    RT.slots = [];
    for (const rolle of ["subplaner", "mitarbeiter", "betriebsrat", "kunde", "betreiber"]) {
      RT.slots = []; RT.wartend = [];
      const a = aufbau({}, { sitz: sitzFuer(rolle) });
      expect(await a.sicht(), rolle).toBeNull();
    }
    RT.slots = []; RT.wartend = [];
    ZUGANG.demo = true;
    expect(await aufbau().sicht(), "Demo über Zugangsdaten").toBeNull();
    ZUGANG.demo = false; RT.slots = []; RT.wartend = [];
    expect(await aufbau({}, { sitz: { ...sitz, demo: true } }).sicht(), "Demo in der Sitzung").toBeNull();
    RT.slots = []; RT.wartend = [];
    expect(await aufbau({}, { m: null }).sicht()).toBeNull();
    RT.slots = []; RT.wartend = [];
    expect(await aufbau({ planerVerbessernErzeugen: undefined }).sicht()).toBeNull();
  });
  it("Planer nicht freigegeben: der Knopf „Plan begutachten“ ist aus und sagt warum; es wird nichts gefragt außer der Rücknahme-Liste (geht auch bei ausgeschaltetem Planer)", async () => {
    const a = aufbau({}, { freigegeben: false });
    const p = await a.sicht();
    expect(p.erstellenGrund).toContain("nicht freigegeben");
    expect(markup(p)).toMatch(/<button[^>]*disabled[^>]*>Plan begutachten<\/button>/);
    expect(a.akt.planerVerbessernErzeugen).not.toHaveBeenCalled();
    expect(a.akt.planerVerbessernRueckgaengigListe).toHaveBeenCalledTimes(1);
  });
  it("zu: es wird nichts gerechnet und nichts gefragt", async () => {
    const a = aufbau({}, { startOffen: false });
    await a.sicht();
    expect(a.akt.planerVerbessernErzeugen).not.toHaveBeenCalled();
    expect(a.akt.planerVerbessernRueckgaengigListe).not.toHaveBeenCalled();
  });
});

describe("3. Ablauf: Begutachten → Auswahl → Prüfen → Nicht-Bewertetes bestätigen → Übernahme", () => {
  it("Begutachten zeigt die Liste mit Namen aus dem Bestand; anfangs ist nichts ausgewählt; Zähler und Ansage", async () => {
    const a = aufbau();
    const p = await biszurListe(a);
    expect(p.liste.zeilen.map((z) => [z.vonName, z.nachName, z.dienstName])).toEqual([["Anna Alt", "Bert Bau", "Frühdienst"], ["Bert Bau", "Anna Alt", "Nachtdienst"]]);
    expect(p.auswahl).toEqual([]);
    expect(p.liste.zaehler).toContain("Gefundene Konflikte: 3");
    expect(a.akt.planerVerbessernErzeugen).toHaveBeenCalledWith(DEZ, expect.objectContaining({ fortschritt: expect.any(Function) }));
    expect(markup(p)).toContain("2 Änderungen vorgeschlagen.");
    expect(textVon(finde(baum(p), (n) => n.props["data-testid"] === "planer-verbessern-ansage")[0].props.children)).toBe("2 Änderungen vorgeschlagen.");
    expect(p.ansageArt).toBe("liste");
    expect(markup(p)).toMatch(/data-testid="planer-verbessern-ansage">2 Änderungen vorgeschlagen\.<\/div>/);
  });
  it("ohne Auswahl ist „Auswahl prüfen“ aus und nennt den Grund; der Server wird nicht gefragt", async () => {
    const a = aufbau();
    const p = await biszurListe(a);
    expect(markup(p)).toMatch(/<button[^>]*disabled[^>]*>Auswahl prüfen<\/button>/);
    expect(markup(p)).toContain(VERBESSERN_TEXTE.pruefenKeine);
    await p.onPruefen();
    expect(a.akt.planerVerbessernPruefen).not.toHaveBeenCalled();
  });
  it("Prüfen sendet die sortierte Auswahl; danach nicht-bewertet-Liste (Servertexte, Unbekanntes allgemein); „Übernahme bestätigen“ bleibt aus, bis bestätigt ist; ohne Bestätigung geht keine Anfrage hinaus", async () => {
    const a = aufbau();
    let p = await biszurListe(a);
    p = await a.tu((x) => x.onToggle(1)); p = await a.tu((x) => x.onToggle(0));
    expect(p.auswahl).toEqual([1, 0]);
    p = await a.tu((x) => x.onPruefen());
    expect(a.akt.planerVerbessernPruefen).toHaveBeenCalledWith(VV, [0, 1]);
    expect(p.geprueft.anzahl).toBe(2);
    expect(p.geprueft.nichtBewertet).toEqual(["Der Ausgleichszeitraum nach dem Arbeitszeitgesetz (Durchschnitt über mehrere Monate)", "Wünsche der Beschäftigten", "Sollregeln (nicht vollständig)"]);
    expect(p.nbBestaetigt).toBe(false);
    expect(markup(p)).toMatch(/<button[^>]*disabled[^>]*>Übernahme bestätigen<\/button>/);
    await p.onBestaetigen();   // auch ein erzwungener Aufruf sendet ohne Bestätigung nichts
    expect(a.akt.planerVerbessernUebernehmen).not.toHaveBeenCalled();
    expect(p.ansageArt).toBe("geprueft");
  });
  it("Übernahme: nach der Bestätigung geht die Auswahl samt nichtBewertetBestaetigt hinaus; Ergebnisüberschrift mit Fokus, Frist, keine Mitteilung; Liste verworfen; Rücknahme-Liste neu geladen", async () => {
    const a = aufbau();
    await biszurListe(a);
    let p = await a.tu((x) => x.onAlle());
    p = await a.tu((x) => x.onPruefen());
    p = await a.tu((x) => x.onNbBestaetigt(true));
    expect(p.nbBestaetigt).toBe(true);
    expect(markup(p)).not.toMatch(/<button[^>]*disabled[^>]*>Übernahme bestätigen<\/button>/);
    const ladenVorher = a.akt.planerVerbessernRueckgaengigListe.mock.calls.length;
    p = await a.tu((x) => x.onBestaetigen());
    expect(a.akt.planerVerbessernUebernehmen).toHaveBeenCalledTimes(1);
    expect(a.akt.planerVerbessernUebernehmen).toHaveBeenCalledWith(VV, [0, 1], { nichtBewertetBestaetigt: true });
    expect(p.liste).toBeNull();
    expect(p.ergebnis).toMatchObject({ anzahl: 2, rueckgaengigBis: "2027-01-07", versandt: false, planFreigegeben: false });
    expect(a.akt.planerVerbessernRueckgaengigListe.mock.calls.length).toBe(ladenVorher + 1);
    const html = markup(p);
    expect(html).toContain("Übernahme gespeichert: 2 Änderungen (Do 10.12. bis Fr 11.12.).");
    expect(html).toContain("Zurücknehmen ist möglich bis 07.01.2027.");
    expect(html).toContain(VERBESSERN_TEXTE.keineMitteilung);
    expect(html).toMatch(/<h3 tabindex="-1">Übernahme gespeichert/);
    expect(p.ansageArt).toBe("ergebnis");
    expect(finde(baum(p), (n) => n.type === "h3" && n.props.tabIndex === -1)[0].ref ?? finde(baum(p), (n) => n.type === "h3" && n.props.tabIndex === -1)[0].props.ref).toBe(p.ergebnisRef);
  });
  it("jede Änderung der Auswahl nimmt Prüfung UND Bestätigung zurück; nach „Keine“ und „Alle“ ebenso", async () => {
    const a = aufbau();
    await biszurListe(a);
    for (const aender of [(x) => x.onToggle(0), (x) => x.onKeine(), (x) => x.onAlle()]) {
      await a.tu((x) => x.onAlle());
      await a.tu((x) => x.onPruefen());
      let p = await a.tu((x) => x.onNbBestaetigt(true));
      expect(p.geprueft).not.toBeNull();
      expect(p.nbBestaetigt).toBe(true);
      p = await a.tu(aender);
      expect([p.geprueft, p.nbBestaetigt]).toEqual([null, false]);
    }
  });
  it("Prüfung neu: das Kontrollkästchen steht wieder auf „nicht bestätigt“ (nie ein alter Haken für eine neue Prüfung)", async () => {
    const a = aufbau();
    await biszurListe(a);
    await a.tu((x) => x.onAlle());
    await a.tu((x) => x.onPruefen());
    await a.tu((x) => x.onNbBestaetigt(true));
    const p = await a.tu((x) => x.onPruefen());
    expect(p.nbBestaetigt).toBe(false);
  });
  it("Begutachten ohne Änderungen: freundlicher Leerzustand, keine Liste, Ansage", async () => {
    const a = aufbau({ planerVerbessernErzeugen: vi.fn(async () => ({ ok: true, text: "", status: 200, daten: { ok: true, vorschlag: null, aenderungen: [], ym: DEZ } })) });
    await a.sicht();
    const p = await a.tu((x) => x.onErstellen());
    expect(p.liste).toBeNull();
    expect(p.status).toMatchObject({ ok: true, text: VERBESSERN_TEXTE.keiner });
    expect(markup(p)).toContain(VERBESSERN_TEXTE.keiner);
    expect(p.ansageArt).toBe("status");
  });
  it("Grenze des Aufwands: die Liste sagt, dass es weitere Verbesserungen geben kann", async () => {
    const e = { ...ERZEUGT, daten: { ...ERZEUGT.daten, aufwand: { grenze: 10, verbraucht: 10, ausgeschoepft: true } } };
    const a = aufbau({ planerVerbessernErzeugen: vi.fn(async () => e) });
    const p = await biszurListe(a);
    expect(markup(p)).toContain(VERBESSERN_TEXTE.grenze);
  });
});

describe("4. Fehler und Absagen: Text der Kennung, nie der Servertext", () => {
  const fehler = (code, extra = {}) => ({ ok: false, text: VORSCHLAG_FEHLER[code], status: 409, daten: { ok: false, code }, code, ...extra });
  it("Begutachten abgelehnt (Planer aus): Text der Kennung als Fehler, keine Liste", async () => {
    const a = aufbau({ planerVerbessernErzeugen: vi.fn(async () => fehler("planer-nicht-freigegeben")) });
    await a.sicht();
    const p = await a.tu((x) => x.onErstellen());
    expect(p.liste).toBeNull();
    expect(p.status).toMatchObject({ ok: false, text: VORSCHLAG_FEHLER["planer-nicht-freigegeben"] });
    expect(markup(p)).toContain(VORSCHLAG_FEHLER["planer-nicht-freigegeben"]);
  });
  it("veröffentlichter Monat und Betrieb ohne Planfreigabe: Text und die FOLGE des nächsten Schritts stehen dabei", async () => {
    for (const code of ["monat-veroeffentlicht", "plan-sichtbar"]) {
      RT.slots = []; RT.wartend = [];
      const a = aufbau({ planerVerbessernErzeugen: vi.fn(async () => fehler(code)) });
      await a.sicht();
      const html = markup(await a.tu((x) => x.onErstellen()));
      expect(html, code).toContain(VORSCHLAG_FEHLER[code]);
      expect(html, code).toContain(VERBESSERN_TEXTE.folge[code]);
    }
    const a = aufbau({ planerVerbessernErzeugen: vi.fn(async () => fehler("planer-ausgelastet")) });
    await a.sicht();
    expect(markup(await a.tu((x) => x.onErstellen()))).not.toContain("Folge:");
  });
  it("Prüfung abgelehnt (verbesserung-abgelehnt): Text, die Prüfung bleibt weg, die Liste bleibt stehen; Liste verbraucht (seit-vorschlag-geaendert): Liste und Auswahl weg", async () => {
    const a = aufbau({ planerVerbessernPruefen: vi.fn(async () => fehler("verbesserung-abgelehnt")) });
    await biszurListe(a);
    await a.tu((x) => x.onAlle());
    let p = await a.tu((x) => x.onPruefen());
    expect([p.geprueft, p.liste === null, p.status.text]).toEqual([null, false, VORSCHLAG_FEHLER["verbesserung-abgelehnt"]]);
    RT.slots = []; RT.wartend = [];
    const b = aufbau({ planerVerbessernPruefen: vi.fn(async () => fehler("seit-vorschlag-geaendert", { verbraucht: true })) });
    await biszurListe(b);
    await b.tu((x) => x.onAlle());
    p = await b.tu((x) => x.onPruefen());
    expect([p.liste, p.auswahl]).toEqual([null, []]);
    expect(p.status.text).toBe(VORSCHLAG_FEHLER["seit-vorschlag-geaendert"]);
  });
  it("Übernahme abgelehnt: Fehlertext, keine Ergebnisüberschrift; bei „schreiben-fehlgeschlagen“ bleibt die Prüfung stehen, sonst weg; bei unklarem Ausgang wird die Liste neu geladen", async () => {
    const a = aufbau({ planerVerbessernUebernehmen: vi.fn(async () => fehler("schreiben-fehlgeschlagen")) });
    await biszurListe(a);
    await a.tu((x) => x.onAlle()); await a.tu((x) => x.onPruefen()); await a.tu((x) => x.onNbBestaetigt(true));
    let p = await a.tu((x) => x.onBestaetigen());
    expect([p.ergebnis, p.geprueft === null, p.status.text]).toEqual([null, false, VORSCHLAG_FEHLER["schreiben-fehlgeschlagen"]]);
    RT.slots = []; RT.wartend = [];
    const b = aufbau({ planerVerbessernUebernehmen: vi.fn(async () => fehler("schreiben-unklar", { unklar: true, verbraucht: true })) });
    await biszurListe(b);
    await b.tu((x) => x.onAlle()); await b.tu((x) => x.onPruefen()); await b.tu((x) => x.onNbBestaetigt(true));
    const geladen = b.akt.planerVerbessernRueckgaengigListe.mock.calls.length;
    p = await b.tu((x) => x.onBestaetigen());
    expect([p.ergebnis, p.liste, p.status.text]).toEqual([null, null, VORSCHLAG_FEHLER["schreiben-unklar"]]);
    expect(b.akt.planerVerbessernRueckgaengigListe.mock.calls.length).toBe(geladen + 1);
  });
  it("Pause des Raums (pruefung-kurz-warten): Warten, kein Fehler — kein role=alert, Ansage über die Status-Region; Liste, Auswahl und bei der Bestätigung die Prüfung bleiben", async () => {
    const a = aufbau({ planerVerbessernPruefen: vi.fn(async () => fehler("pruefung-kurz-warten")) });
    await biszurListe(a);
    await a.tu((x) => x.onAlle());
    let p = await a.tu((x) => x.onPruefen());
    let html = markup(p);
    expect([p.liste === null, p.auswahl.length]).toEqual([false, 2]);
    expect(html).toContain('data-testid="planer-verbessern-warten"');
    expect(html).not.toContain('role="alert"');
    expect(html).toMatch(/data-testid="planer-verbessern-ansage">[^<]*Bitte kurz warten/);
    RT.slots = []; RT.wartend = [];
    const b = aufbau({ planerVerbessernUebernehmen: vi.fn(async () => fehler("pruefung-kurz-warten")) });
    await biszurListe(b);
    await b.tu((x) => x.onAlle()); await b.tu((x) => x.onPruefen()); await b.tu((x) => x.onNbBestaetigt(true));
    p = await b.tu((x) => x.onBestaetigen());
    html = markup(p);
    expect([p.ergebnis, p.geprueft === null, p.nbBestaetigt]).toEqual([null, false, true]);
    expect(html).not.toContain('role="alert"');
  });
  it("eine Ausnahme der Aktion wird ein Fehler mit Allgemeintext (nie ein Absturz); die Rücknahme-Liste fehlgeschlagen: Fehlerzustand mit Neu-Laden", async () => {
    const a = aufbau({ planerVerbessernErzeugen: vi.fn(async () => { throw new Error("Netz weg"); }) });
    await a.sicht();
    const p = await a.tu((x) => x.onErstellen());
    expect(p.status).toMatchObject({ ok: false, text: VERBESSERN_TEXTE.fehlerAllgemein });
    RT.slots = []; RT.wartend = [];
    const b = aufbau({ planerVerbessernRueckgaengigListe: vi.fn(async () => ({ ok: false, text: "Die Liste konnte nicht geladen werden." })) });
    await b.sicht();
    const q = await b.sicht();
    expect(q.rueckListe).toMatchObject({ zustand: "fehler", text: "Die Liste konnte nicht geladen werden." });
    expect(markup(q)).toContain("Liste neu laden");
  });
});

describe("5. Ablehnen und Rücknahme", () => {
  it("Alle ablehnen: ruft die Ablehnung auf, verwirft die Liste, sagt ehrlich „Plan bleibt unverändert“; bei Absage Text und Liste weg, wenn verbraucht", async () => {
    const a = aufbau();
    await biszurListe(a);
    const p = await a.tu((x) => x.onAblehnen());
    expect(a.akt.planerVerbessernAblehnen).toHaveBeenCalledWith(VV);
    expect([p.liste, p.status.ok, p.status.text]).toEqual([null, true, VERBESSERN_TEXTE.abgelehntText]);
    RT.slots = []; RT.wartend = [];
    const b = aufbau({ planerVerbessernAblehnen: vi.fn(async () => ({ ok: false, text: VORSCHLAG_FEHLER["vorschlag-abgelaufen"], status: 410, daten: { code: "vorschlag-abgelaufen" }, code: "vorschlag-abgelaufen", verbraucht: true })) });
    await biszurListe(b);
    const q = await b.tu((x) => x.onAblehnen());
    expect([q.liste, q.status.ok, q.status.text]).toEqual([null, false, VORSCHLAG_FEHLER["vorschlag-abgelaufen"]]);
  });
  const mitRueckListe = (eintraege, extra = {}) => ({ planerVerbessernRueckgaengigListe: vi.fn(async () => ({ ok: true, daten: { eintraege } })), ...extra });
  it("die Liste der Rücknahmen lädt beim Öffnen; ein gesperrter Eintrag zeigt Grund und Folge und der Knopf ist aus", async () => {
    const a = aufbau(mitRueckListe([EINTRAG(PU), EINTRAG(PU2, { gesperrt: "plan-sichtbar" }), { kaputt: true }]));
    await a.sicht();
    const p = await a.sicht();
    expect(a.akt.planerVerbessernRueckgaengigListe).toHaveBeenCalledWith(DEZ);
    expect(p.rueckListe.eintraege.map((e) => [e.uebernahme, !!e.gesperrtText])).toEqual([[PU, false], [PU2, true]]);
    const html = markup(p);
    expect(html).toContain(VORSCHLAG_FEHLER["plan-sichtbar"]);
    expect(html).toContain(VERBESSERN_TEXTE.folge["plan-sichtbar"]);
    expect(html).not.toMatch(/plan-sichtbar|monat-veroeffentlicht|vv-|pu-/);
    expect(knoepfeMit(baum(p), "Rückgängig")).toHaveLength(2);
    expect(markup(p).match(/<button[^>]*disabled[^>]*>Rückgängig<\/button>/g)).toHaveLength(1);
  });
  it("eine unbekannte Sperre: allgemeiner Text, nie die Rohkennung", async () => {
    const a = aufbau(mitRueckListe([EINTRAG(PU, { gesperrt: "neue-sperre-des-servers" })]));
    await a.sicht();
    const html = markup(await a.sicht());
    expect(html).toContain("Die Rücknahme ist derzeit gesperrt.");
    expect(html).not.toContain("neue-sperre-des-servers");
  });
  it("Rückgängig prüft zuerst (Warnung samt Besetzung), erst „Rücknahme bestätigen“ schreibt; danach Ergebnis mit Fokus, Warnung, Liste neu; Abbrechen verwirft die Prüfung", async () => {
    const a = aufbau(mitRueckListe([EINTRAG(PU)]));
    await a.sicht();
    let p = await a.tu((x) => x.onRueckPruefen(PU));
    expect(a.akt.planerVerbessernRueckgaengigPruefen).toHaveBeenCalledWith(PU);
    expect(a.akt.planerVerbessernRueckgaengigAusfuehren).not.toHaveBeenCalled();
    expect(p.rueck).toMatchObject({ uebernahme: PU, anzahl: 2 });
    expect(p.rueck.warnung.befunde.gesamt).toBe(1);
    expect(p.rueck.warnung.unterbesetzt.zustand).toBe("luecken");
    expect(p.ansageArt).toBe("rueckPruefung");
    p = await a.tu((x) => x.onRueckAbbrechen());
    expect(p.rueck).toBeNull();
    await a.tu((x) => x.onRueckPruefen(PU));
    const geladen = a.akt.planerVerbessernRueckgaengigListe.mock.calls.length;
    p = await a.tu((x) => x.onRueckBestaetigen());
    expect(a.akt.planerVerbessernRueckgaengigAusfuehren).toHaveBeenCalledTimes(1);
    expect(a.akt.planerVerbessernRueckgaengigAusfuehren).toHaveBeenCalledWith(PU);
    expect(p.rueck).toBeNull();
    expect(p.rueckErgebnis).toMatchObject({ anzahl: 2 });
    expect(a.akt.planerVerbessernRueckgaengigListe.mock.calls.length).toBe(geladen + 1);
    const html = markup(p);
    expect(html).toContain("Rücknahme gespeichert: 2 Änderungen (Do 10.12. bis Fr 11.12.).");
    expect(html).toContain("Beschäftigte wurden dabei nicht benachrichtigt.");
    expect(html).toContain("Warnung zur Rücknahme");
    expect(finde(baum(p), (n) => n.type === "h4" && n.props.tabIndex === -1)[0].ref ?? finde(baum(p), (n) => n.type === "h4" && n.props.tabIndex === -1)[0].props.ref).toBe(p.rueckRef);
    expect(p.ansageArt).toBe("rueckErgebnis");
  });
  it("Rücknahme abgelehnt (seit-uebernahme-geaendert): Text der Kennung, kein Ergebnis, die Prüfung ist weg", async () => {
    const f = { ok: false, text: VORSCHLAG_FEHLER["seit-uebernahme-geaendert"], status: 409, daten: { code: "seit-uebernahme-geaendert" }, code: "seit-uebernahme-geaendert" };
    const a = aufbau(mitRueckListe([EINTRAG(PU)], { planerVerbessernRueckgaengigAusfuehren: vi.fn(async () => f) }));
    await a.sicht();
    await a.tu((x) => x.onRueckPruefen(PU));
    const p = await a.tu((x) => x.onRueckBestaetigen());
    expect([p.rueck, p.rueckErgebnis, p.status.text]).toEqual([null, null, f.text]);
  });
  it("Prüfung der Rücknahme abgelehnt (gesperrt): Text und Folge, keine Bestätigung", async () => {
    const f = { ok: false, text: VORSCHLAG_FEHLER["monat-veroeffentlicht"], status: 409, daten: { code: "monat-veroeffentlicht" }, code: "monat-veroeffentlicht" };
    const a = aufbau(mitRueckListe([EINTRAG(PU)], { planerVerbessernRueckgaengigPruefen: vi.fn(async () => f) }));
    await a.sicht();
    const p = await a.tu((x) => x.onRueckPruefen(PU));
    expect(p.rueck).toBeNull();
    expect(markup(p)).toContain(VERBESSERN_TEXTE.folge["monat-veroeffentlicht"]);
  });
});

describe("6. Monatswechsel, Verlassen, Mehrfachklick", () => {
  it("Monatswechsel verwirft Liste, Auswahl und Prüfung; die Liste der Rücknahmen wird für den neuen Monat geladen", async () => {
    const a = aufbau();
    await biszurListe(a);
    await a.tu((x) => x.onAlle());
    const p = await a.sicht(); void p;
    const q = a.rendere({ ym: JAN });
    expect([q.liste, q.auswahl, q.geprueft]).toEqual([null, [], null]);
    await a.sicht();
    expect(a.akt.planerVerbessernRueckgaengigListe).toHaveBeenLastCalledWith(JAN);
  });
  it("eine Berechnung, die erst nach dem Monatswechsel antwortet, schreibt nichts in die neue Fläche", async () => {
    const auf = aufschub();
    const a = aufbau({ planerVerbessernErzeugen: vi.fn(() => auf.p) });
    await a.sicht();
    const laeuft = a.rendere().onErstellen();
    await nachlauf();
    a.rendere({ ym: JAN });
    auf.los(ERZEUGT); await laeuft;
    const p = await a.sicht();
    expect([p.liste, p.status]).toEqual([null, null]);
  });
  it("eine bestätigte Übernahme, die erst nach dem Monatswechsel antwortet, wird ehrlich gemeldet (nie still verworfen, nie dem neuen Monat zugeschrieben)", async () => {
    const auf = aufschub();
    const a = aufbau({ planerVerbessernUebernehmen: vi.fn(() => auf.p) });
    await biszurListe(a);
    await a.tu((x) => x.onAlle()); await a.tu((x) => x.onPruefen()); await a.tu((x) => x.onNbBestaetigt(true));
    const laeuft = a.rendere().onBestaetigen();
    await nachlauf();
    a.rendere({ ym: JAN });
    auf.los(UEBERNOMMEN); await laeuft;
    const p = await a.sicht();
    expect(p.ergebnis).toBeNull();
    expect(p.status.ok).toBe(true);
    expect(p.status.text).toContain("Die Übernahme für 12/2026 wurde ausgeführt, während der Monat gewechselt wurde.");
  });
  it("„Alle ablehnen“, das erst nach dem Monatswechsel antwortet (Monatswechsel-Ablauf L-4): ehrlich gemeldet mit Monat, Plan unverändert; Absage mit Text — nie still verworfen", async () => {
    const auf = aufschub();
    const a = aufbau({ planerVerbessernAblehnen: vi.fn(() => auf.p) });
    await biszurListe(a);
    const laeuft = a.rendere().onAblehnen();
    await nachlauf();
    a.rendere({ ym: JAN });
    auf.los({ ok: true, text: "", status: 200, daten: { ok: true, geschrieben: true, abgelehnt: 2 } }); await laeuft;
    let p = await a.sicht();
    expect([p.liste, p.ergebnis]).toEqual([null, null]);
    expect(p.status.ok).toBe(true);
    expect(p.status.text).toBe("Die Änderungsliste für 12/2026 wurde abgelehnt und protokolliert, während der Monat gewechselt wurde. Der Plan bleibt unverändert.");
    expect(p.ansageArt).toBe("status");
    expect(markup(p)).not.toMatch(ROHKENNUNG);
    RT.slots = []; RT.wartend = [];
    const f = aufschub();
    const b = aufbau({ planerVerbessernAblehnen: vi.fn(() => f.p) });
    await biszurListe(b);
    const l2 = b.rendere().onAblehnen();
    await nachlauf();
    b.rendere({ ym: JAN });
    f.los({ ok: false, text: VORSCHLAG_FEHLER["vorschlag-abgelaufen"], status: 410, daten: { code: "vorschlag-abgelaufen" }, code: "vorschlag-abgelaufen", verbraucht: true }); await l2;
    p = await b.sicht();
    expect(p.status).toMatchObject({ ok: false, text: `Zur Ablehnung für 12/2026: ${VORSCHLAG_FEHLER["vorschlag-abgelaufen"]}` });
    expect(p.ansageArt).toBeNull();
  });
  it("Monatswechsel und Verlassen der Ansicht während der Berechnung brechen ab (je einmal); ohne eigene Berechnung nicht", async () => {
    const auf = aufschub();
    const a = aufbau({ planerVerbessernErzeugen: vi.fn(() => auf.p) });
    await a.sicht();
    const laeuft = a.rendere().onErstellen();
    await nachlauf();
    a.rendere({ ym: JAN });
    expect(a.akt.planerBerechnungAbbrechen).toHaveBeenCalledTimes(1);
    auf.los(ERZEUGT); await laeuft;
    RT.slots = []; RT.wartend = [];
    const b = aufbau();
    await b.sicht();
    b.rendere({ ym: JAN });
    b.verlassen();
    expect(b.akt.planerBerechnungAbbrechen).not.toHaveBeenCalled();
    RT.slots = []; RT.wartend = [];
    const auf2 = aufschub();
    const c = aufbau({ planerVerbessernErzeugen: vi.fn(() => auf2.p) });
    await c.sicht();
    const l2 = c.rendere().onErstellen();
    await nachlauf();
    c.verlassen();
    expect(c.akt.planerBerechnungAbbrechen).toHaveBeenCalledTimes(1);
    auf2.los(ERZEUGT); await l2;
  });
  it("während des Begutachtens: Fortschrittstext und Knopf „Berechnung abbrechen“ (ruft planerBerechnungAbbrechen); danach verschwinden beide", async () => {
    const auf = aufschub();
    let melde = null;
    const a = aufbau({ planerVerbessernErzeugen: vi.fn(async (monat, o) => { melde = o.fortschritt; return auf.p; }) });
    await a.sicht();
    const laeuft = a.rendere().onErstellen();
    await nachlauf();
    melde({ zustand: "wartet", position: 2 });
    let p = a.rendere();
    expect(p.lauf).toBe(`${PLANER_LAUF_TEXT.wartet} (Platz 2)`);
    expect(markup(p)).toMatch(/<p role="status" data-testid="planer-verbessern-lauf">Wartet auf einen freien Rechenplatz \(Platz 2\) <button[^>]*>Berechnung abbrechen<\/button><\/p>/);
    knopf(baum(p), "Berechnung abbrechen").props.onClick();
    expect(a.akt.planerBerechnungAbbrechen).toHaveBeenCalledTimes(1);
    auf.los(ERZEUGT); await laeuft;
    p = await a.sicht();
    expect(p.lauf).toBeNull();
    expect(knopf(baum(p), "Berechnung abbrechen")).toBeNull();
  });
  it("Mehrfachklick: ein zweiter Klick auf „Auswahl prüfen“ oder „Übernahme bestätigen“ während der Anfrage sendet nichts; die Knöpfe sind währenddessen aus", async () => {
    const auf = aufschub();
    const a = aufbau({ planerVerbessernUebernehmen: vi.fn(() => auf.p) });
    await biszurListe(a);
    await a.tu((x) => x.onAlle()); await a.tu((x) => x.onPruefen()); await a.tu((x) => x.onNbBestaetigt(true));
    const erste = a.rendere().onBestaetigen();
    await nachlauf();
    const mitten = a.rendere();
    expect(mitten.beschaeftigt).toBe(true);
    expect(markup(mitten)).toMatch(/<button[^>]*disabled[^>]*>Übernahme bestätigen<\/button>/);
    await mitten.onBestaetigen();
    await mitten.onPruefen();
    expect(a.akt.planerVerbessernUebernehmen).toHaveBeenCalledTimes(1);
    expect(a.akt.planerVerbessernPruefen).toHaveBeenCalledTimes(1);
    auf.los(UEBERNOMMEN); await erste;
  });
});

describe("7. Ziel der Übernahme (Entwurfsmodell): der Server nennt es, die Oberfläche nimmt nichts an", () => {
  const erzeugt = (ziel) => ({ ...ERZEUGT, daten: { ...ERZEUGT.daten, ...(ziel === undefined ? {} : { ziel }) } });
  const uebernommen = (ziel, extra = {}) => ({ ...UEBERNOMMEN, daten: { ...UEBERNOMMEN.daten, ziel, ...extra } });
  const bisPruefen = async (a) => { await biszurListe(a); let p = await a.tu((x) => x.onAlle()); p = await a.tu((x) => x.onPruefen()); return a.tu((x) => x.onNbBestaetigt(true)); };

  it("Entwurf: Liste nennt das Ziel (nichts Automatisches, Veröffentlichen ist ein eigener Schritt); Bestätigungshinweis und Weg „eigenen Plan behalten“ sprechen vom Entwurf", async () => {
    const a = aufbau({ planerVerbessernErzeugen: vi.fn(async () => erzeugt("entwurf")) });
    const p = await bisPruefen(a);
    expect(p.liste.ziel).toBe("entwurf");
    const html = markup(p);
    expect(html).toContain(VERBESSERN_TEXTE.zielEntwurf);
    expect(html).toContain(VERBESSERN_TEXTE.bestaetigenHinweisEntwurf);
    expect(html).not.toContain(VERBESSERN_TEXTE.bestaetigenHinweis);
    expect(html).toContain(VERBESSERN_TEXTE.trotzdemEntwurf);
    expect(html).toContain(VERBESSERN_TEXTE.trotzdem);   // der bisherige Satz (W67) bleibt unverändert stehen
    expect(html).not.toContain(VERBESSERN_TEXTE.zielPlan);
    expect(VERBESSERN_TEXTE.zielEntwurf).toMatch(/nichts automatisch veröffentlicht/);
    expect(html).toMatch(/data-testid="planer-verbessern-ziel"/);
  });
  it("Entwurf: das Ergebnis sagt „im Entwurf gespeichert“, der veröffentlichte Plan sei unverändert; auch bei planFreigegeben des Servers kein Satz „Beschäftigte sehen die Änderung“; Ansage nennt es", async () => {
    const a = aufbau({ planerVerbessernErzeugen: vi.fn(async () => erzeugt("entwurf")), planerVerbessernUebernehmen: vi.fn(async () => uebernommen("entwurf", { mitteilungen: { versandt: false, planFreigegeben: true } })) });
    await bisPruefen(a);
    const p = await a.tu((x) => x.onBestaetigen());
    expect(p.ergebnis).toMatchObject({ ziel: "entwurf", versandt: false });
    const html = markup(p);
    expect(html).toContain("Übernahme im Entwurf gespeichert: 2 Änderungen");
    expect(html).toContain(VERBESSERN_TEXTE.ergebnisEntwurfText);
    expect(html).toContain(VERBESSERN_TEXTE.keineMitteilung);
    expect(html).not.toContain("Sie sehen die Änderung, ohne darüber benachrichtigt worden zu sein");
    expect(textVon(finde(baum(p), (n) => n.props["data-testid"] === "planer-verbessern-ansage")[0].props.children)).toContain(VERBESSERN_TEXTE.ergebnisEntwurfText);
  });
  it("Plan (bisheriger Weg): Liste nennt das Ziel „Plan“, keine Entwurfstexte; das Ergebnis bleibt wie bisher", async () => {
    const a = aufbau({ planerVerbessernErzeugen: vi.fn(async () => erzeugt("plan")), planerVerbessernUebernehmen: vi.fn(async () => uebernommen("plan")) });
    let p = await bisPruefen(a);
    let html = markup(p);
    expect(html).toContain(VERBESSERN_TEXTE.zielPlan);
    expect(html).toContain(VERBESSERN_TEXTE.bestaetigenHinweis);
    for (const t of [VERBESSERN_TEXTE.zielEntwurf, VERBESSERN_TEXTE.trotzdemEntwurf, VERBESSERN_TEXTE.bestaetigenHinweisEntwurf]) expect(html).not.toContain(t);
    p = await a.tu((x) => x.onBestaetigen());
    html = markup(p);
    expect(html).toContain("Übernahme gespeichert: 2 Änderungen");
    expect(html).not.toContain(VERBESSERN_TEXTE.ergebnisEntwurfText);
  });
  it("kein oder ein unbekanntes Ziel vom Server: keine Aussage zum Ziel und nie die Behauptung „Entwurf“ (fail closed in der Anzeige)", async () => {
    for (const ziel of [undefined, null, "veroeffentlicht", 7, "ENTWURF", { x: 1 }]) {
      RT.slots = []; RT.wartend = []; RT.i = 0;
      const a = aufbau({ planerVerbessernErzeugen: vi.fn(async () => erzeugt(ziel)), planerVerbessernUebernehmen: vi.fn(async () => uebernommen(ziel)) });
      let p = await bisPruefen(a);
      let html = markup(p);
      expect(p.liste.ziel, String(ziel)).toBeNull();
      expect(html, String(ziel)).not.toMatch(/data-testid="planer-verbessern-ziel"/);
      for (const t of [VERBESSERN_TEXTE.zielEntwurf, VERBESSERN_TEXTE.zielPlan, VERBESSERN_TEXTE.trotzdemEntwurf, VERBESSERN_TEXTE.bestaetigenHinweisEntwurf]) expect(html, String(ziel)).not.toContain(t);
      p = await a.tu((x) => x.onBestaetigen());
      html = markup(p);
      expect(html, String(ziel)).toContain("Übernahme gespeichert: 2 Änderungen");
      expect(html, String(ziel)).not.toContain(VERBESSERN_TEXTE.ergebnisEntwurfText);
    }
  });
  it("B1: das frische Ziel der Prüfantwort geht dem Ziel der Liste vor (Bestätigungshinweis); ohne Ziel in der Prüfantwort gilt das der Liste", async () => {
    const gepr = (ziel) => ({ ...GEPRUEFT, daten: { ...GEPRUEFT.daten, ...(ziel === undefined ? {} : { ziel }) } });
    for (const [listeZiel, prueffZiel, entwurf] of [["plan", "entwurf", true], ["entwurf", "plan", false], ["entwurf", undefined, true], ["plan", undefined, false], ["entwurf", "x", true]]) {
      RT.slots = []; RT.wartend = []; RT.i = 0;
      const a = aufbau({ planerVerbessernErzeugen: vi.fn(async () => erzeugt(listeZiel)), planerVerbessernPruefen: vi.fn(async () => gepr(prueffZiel)) });
      const p = await bisPruefen(a);
      expect(p.geprueft.ziel, `${listeZiel}/${prueffZiel}`).toBe(prueffZiel === "entwurf" || prueffZiel === "plan" ? prueffZiel : null);
      const html = markup(p);
      expect(html.includes(VERBESSERN_TEXTE.bestaetigenHinweisEntwurf), `${listeZiel}/${prueffZiel}`).toBe(entwurf);
      expect(html.includes(VERBESSERN_TEXTE.bestaetigenHinweis), `${listeZiel}/${prueffZiel}`).toBe(!entwurf);
    }
  });
  it("Rücknahme: Einträge im Entwurf sind gekennzeichnet; die Prüfung einer Entwurfs-Rücknahme sagt, der veröffentlichte Plan bleibe unverändert; sonst der bisherige Hinweis", async () => {
    const a = aufbau({ planerVerbessernRueckgaengigListe: vi.fn(async () => ({ ok: true, daten: { eintraege: [EINTRAG(PU, { ziel: "entwurf" }), EINTRAG(PU2, { ziel: "plan" })] } })),
      planerVerbessernRueckgaengigPruefen: vi.fn(async (id) => ({ ok: true, daten: { ok: true, geprueft: true, anzahl: 2, ziel: id === PU ? "entwurf" : "plan", warnung: WARNUNG } })) });
    await a.sicht();
    let p = await a.sicht();
    let html = markup(p);
    expect(html.match(new RegExp(`; ${VERBESSERN_TEXTE.imEntwurf}; zurücknehmbar bis`, "g"))).toHaveLength(1);
    p = await a.tu((x) => x.onRueckPruefen(PU));
    expect(p.rueck.ziel).toBe("entwurf");
    html = markup(p);
    expect(html).toContain(VERBESSERN_TEXTE.rueckBestaetigenHinweisEntwurf);
    expect(html).not.toContain(VERBESSERN_TEXTE.rueckBestaetigenHinweis);
    p = await a.tu((x) => x.onRueckPruefen(PU2));
    html = markup(p);
    expect(html).toContain(VERBESSERN_TEXTE.rueckBestaetigenHinweis);
    expect(html).not.toContain(VERBESSERN_TEXTE.rueckBestaetigenHinweisEntwurf);
  });
  it("Texte: keine Rohkennung; die Hinweise sagen immer „nichts automatisch“ bzw. „nicht benachrichtigt“", () => {
    for (const k of ["zielEntwurf", "zielPlan", "bestaetigenHinweisEntwurf", "trotzdemEntwurf", "ergebnisEntwurfText", "rueckBestaetigenHinweisEntwurf"]) {
      expect(VERBESSERN_TEXTE[k], k).not.toMatch(ROHKENNUNG);
      expect(VERBESSERN_TEXTE[k], k).not.toMatch(/entwurf-unstimmig|monat-veroeffentlicht|ziel:/);
    }
    expect(VERBESSERN_TEXTE.zielPlan).toMatch(/nichts automatisch veröffentlicht/);
    expect(VERBESSERN_TEXTE.bestaetigenHinweisEntwurf).toMatch(/Veröffentlicht wird nichts, Beschäftigte werden nicht benachrichtigt/);
    expect(VERBESSERN_TEXTE.rueckBestaetigenHinweisEntwurf).toMatch(/nicht benachrichtigt/);
  });
});

describe("Zeilentext je Änderungstyp", () => {
  it("Ersetzen unverändert; Tausch nennt beide Dienste; Verschieben nennt den Zieltag", async () => {
    const { verbessernZeilen, verbessernZeilenText } = await import("../src/lib/planer-oberflaeche.js");
    const m = { personen: [{ id: "a", vorname: "A", nachname: "Eins" }, { id: "b", vorname: "B", nachname: "Zwei" }], dienstarten: [{ id: "F", name: "Früh" }, { id: "N", name: "Nacht" }] };
    const roh = { datum: "2026-12-09", dienstId: "F", vonPersonId: "a", nachPersonId: "b", grund: "ruhezeit" };
    const z = verbessernZeilen(m, [{ ...roh, index: 0, typ: "ersetzen" }, { ...roh, index: 1, typ: "tauschen", gegenDienstId: "N" },
      { ...roh, index: 2, typ: "verschieben", nachPersonId: "a", zielDatum: "2026-12-10" }]);
    const [e, t, v] = [0, 1, 2].map((i) => z.find((x) => x.index === i));
    const tag = (d) => d;
    expect(verbessernZeilenText(e, tag).satz).toBe(`${e.vonName} wird durch ${e.nachName} ersetzt.`);
    expect(verbessernZeilenText(t, tag).satz).toBe(`${t.vonName} und ${t.nachName} tauschen: ${t.vonName} übernimmt Nacht, ${t.nachName} übernimmt Früh.`);
    expect(verbessernZeilenText(v, tag).satz).toBe(`Der Dienst von ${v.vonName} wird auf 2026-12-10 verschoben.`);
  });
});
