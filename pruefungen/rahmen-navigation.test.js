/* ==========================================================================
   W3 (2026-12-03): App-Rahmen und Navigation nach der verbindlichen Designreferenz (design/referenz/README.md)

   - Obere Pillen-Navigation mit sechs Bereichen: Heute, Planen, Entscheiden, Team, Prüfung, Verwaltung. Die Zuordnung der
     Ansichten liest dieser Test direkt aus den Referenzbildern (ansichten/hell/NN_Name_BxH.png, README: 00–07 Heute, 08–14
     Planen, 15–21 Entscheiden, 22–28 Team, 29–36 Prüfung, 37–42 Verwaltung, 43–46 Telefon).
   - Telefon-Reiter Heute, Plan, Anliegen, Mehr (43–46).
   - Rechte je Rolle exakt wie vorher: Stand vor dem Umbau (35e335f1) an der echten Serversicht festgehalten.
   - Farben, Schrift und Radien legt W4 fest: die Rahmenschicht (src/app/rahmen-stil.js) nutzt nur vorhandene Tokens und
     benannte Platzhalter (--rahmen-…), keine Literale.
   - Doppelung im Telefonblatt behoben: Blatt „Wachbuch“ ohne zweite Überschrift „Branchenmodule“.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { branchenbestand, SITZUNGEN } from "./hilfen/branchenbetrieb.mjs";
import { BEREICHE, NAV_KUNDE, ansichtErlaubt, modulArbeitBeschriftung } from "../src/app/navigation.js";
import { ICON_NAMEN } from "../src/gestalt/icons.jsx";
import { M_TABS } from "../src/ansichten/mobil.jsx";
import { ModulArbeitsplatz } from "../src/module/arbeitsplatz.js";
import { rahmenStil, RAHMEN_PLATZHALTER } from "../src/app/rahmen-stil.js";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

/** Referenzbilder → { nr, name } (Name mit Leerzeichen, wie die Beschriftung in der App). */
const REFERENZ = readdirSync(new URL("../design/referenz/ansichten/hell", import.meta.url))
  .map((f) => /^(\d\d)_(.+)_\d+x\d+\.png$/.exec(f)).filter(Boolean)
  .map((m) => ({ nr: Number(m[1]), name: m[2].replace(/_/g, " ") }))
  .sort((a, b) => a.nr - b.nr);
/** README: Bereich je Nummernband. */
const BAENDER = [["heute", "Heute", 0, 7], ["planung", "Planen", 8, 14], ["anliegen", "Entscheiden", 15, 21],
  ["team", "Team", 22, 28], ["auswertung", "Prüfung", 29, 36], ["verwaltung", "Verwaltung", 37, 42]];

describe("Obere Navigation: sechs Bereiche nach der Designreferenz", () => {
  it("die README nennt die Bänder, die der Test benutzt", () => {
    const readme = lies("design/referenz/README.md");
    expect(readme).toContain("00–07 Heute, 08–14 Planen, 15–21 Entscheiden, 22–28 Team, 29–36 Prüfung, 37–42 Verwaltung, 43–46 Telefon");
    expect(REFERENZ.map((r) => r.nr)).toEqual([...Array(47).keys()]);
  });
  it("Beschriftung und Reihenfolge: Heute, Planen, Entscheiden, Team, Prüfung, Verwaltung (Kennungen unverändert)", () => {
    expect(BEREICHE.map((b) => b.label)).toEqual(BAENDER.map((b) => b[1]));
    expect(BEREICHE.map((b) => b.id)).toEqual(BAENDER.map((b) => b[0]));
  });
  it("jede Referenzansicht 00–42 steht in ihrem Bereich, in der Reihenfolge der Referenz", () => {
    for (const [id, label, von, bis] of BAENDER) {
      const soll = REFERENZ.filter((r) => r.nr >= von && r.nr <= bis).map((r) => r.name);
      const ist = BEREICHE.find((b) => b.id === id).views.map((v) => v[1]);
      expect(ist.filter((n) => soll.includes(n)), label).toEqual(soll);
    }
  });
  /* W7 (Koordinator 2026-12-03): dazu die Betriebsrat-Modulsicht „brmodule“ (nur lesen, src/module/betriebsrat-sicht.js). */
  /* 17.12.2026: dazu „modulplan“ (Branchenmodule in „Planen“ für Leitung und Planung, src/module/planung-ansicht.js; nur mit wirkendem Modul). */
  /* W62-W65 (19.12.2026): dazu „einrichtung“ (kundengenehmigter Einrichtungszugriff, Verwaltung, org.edit). */
  it("über die Referenz hinaus nur die vier rollengebundenen Ansichten (Branchenmodule, Branchenmodule der Planung, Auswertung Betriebsrat, Branchenmodule Betriebsrat)", () => {
    const referenz = new Set(REFERENZ.filter((r) => r.nr <= 42).map((r) => r.name));
    expect(NAV_KUNDE.filter((v) => !referenz.has(v[1])).map((v) => v[0])).toEqual(["module", "modulplan", "brauswertung", "brmodule", "einrichtung"]);
  });
  it("Symbole der Pillen nach Tabler-Outline-Standard (§ 5): layout-dashboard, calendar-week, checks, users, clipboard-check, settings", () => {
    for (const n of ["haus", "regler"]) expect(ICON_NAMEN).toContain(n);
    expect(lies("src/gestalt/rahmen.jsx")).toContain(
      'const BEREICH_ICON = { heute: "layout-dashboard", planung: "calendar-week", anliegen: "checks", team: "users",\n'
      + '  auswertung: "clipboard-check", verwaltung: "settings", betreiber: "settings" };');
  });
});

/* Stand vor dem Umbau (35e335f1), an der echten Serversicht (bestandFuerRolle) erhoben: welche Ansichten jede Rolle
   öffnen darf — mit gebuchten und eingeschalteten Branchenmodulen („mit“) und ohne Pakete („ohne“). Der Umbau ändert
   nur Beschriftungen und Gestalt; diese Listen dürfen sich nicht bewegen. Einzige Ergänzungen: „brmodule“ für den
   Betriebsrat mit wirksamen Branchenmodulen (W7-Sicht, nur lesen; ohne Pakete unsichtbar) und „modulplan“ für Leitung und Planung
   mit wirksamen Branchenmodulen (17.12.2026; ohne wirkendes Modul unsichtbar). */
/* Rollendurchgang 13.12.: Der Betriebsrat hat „wuensche“ nicht mehr (der Server speichert seine Wünsche nicht). */
/* R-03: „belastung“ und „nachweis“ erst ab plan.edit.unit (ohne Beschäftigte und Betriebsrat). */
const VORHER = {
  mit: {
    LT: "start ablauf handbuch hilfe uebergabe meine lage zeitachse plan einsatz jahr bereitschaft selbstplan sonder folge modulplan notrufe offene antraege boerse wuensche aushang buch personal quals nachweise kompetenzen einarbeitung verteilung mittel pruef untergrenzen lenkzeiten belastung belastbarkeit planstand nachweis abrechnung betrieb dienste einstellungen einrichtung mitnahme datenschutz rechtliches",
    KD: "start ablauf handbuch hilfe meine offene wuensche aushang einstellungen rechtliches",
    PL: "start ablauf handbuch hilfe uebergabe meine lage zeitachse plan einsatz jahr bereitschaft selbstplan sonder folge modulplan notrufe offene antraege boerse wuensche aushang buch personal quals nachweise kompetenzen einarbeitung verteilung mittel pruef untergrenzen lenkzeiten belastung belastbarkeit planstand nachweis abrechnung betrieb einstellungen rechtliches",
    SV: "start ablauf handbuch hilfe uebergabe meine lage zeitachse module einsatz jahr bereitschaft selbstplan sonder notrufe offene antraege boerse wuensche aushang buch personal quals nachweise kompetenzen einarbeitung verteilung mittel untergrenzen lenkzeiten belastung belastbarkeit planstand nachweis abrechnung einstellungen rechtliches",
    MA: "start ablauf handbuch hilfe meine lage zeitachse module einsatz jahr bereitschaft sonder notrufe offene boerse wuensche aushang mittel untergrenzen lenkzeiten planstand einstellungen rechtliches",
    BR: "start ablauf handbuch hilfe meine lage zeitachse plan einsatz jahr bereitschaft notrufe offene aushang personal quals nachweise kompetenzen einarbeitung pruef brauswertung brmodule untergrenzen planstand betrieb einstellungen rechtliches",
  },
  ohne: {
    LT: "start ablauf handbuch hilfe meine lage zeitachse plan einsatz jahr bereitschaft selbstplan sonder folge notrufe offene antraege boerse wuensche aushang buch personal quals nachweise kompetenzen einarbeitung verteilung mittel pruef untergrenzen lenkzeiten belastung belastbarkeit planstand nachweis abrechnung betrieb dienste einstellungen einrichtung mitnahme datenschutz rechtliches",
    KD: "start ablauf handbuch hilfe meine offene wuensche aushang einstellungen rechtliches",
    PL: "start ablauf handbuch hilfe meine lage zeitachse plan einsatz jahr bereitschaft selbstplan sonder folge notrufe offene antraege boerse wuensche aushang buch personal quals nachweise kompetenzen einarbeitung verteilung mittel pruef untergrenzen lenkzeiten belastung belastbarkeit planstand nachweis abrechnung betrieb einstellungen rechtliches",
    SV: "start ablauf handbuch hilfe meine lage zeitachse einsatz jahr bereitschaft selbstplan sonder notrufe offene antraege boerse wuensche aushang buch personal quals nachweise kompetenzen einarbeitung verteilung mittel untergrenzen lenkzeiten belastung belastbarkeit planstand nachweis abrechnung einstellungen rechtliches",
    MA: "start ablauf handbuch hilfe meine lage zeitachse einsatz jahr bereitschaft sonder notrufe offene boerse wuensche aushang mittel untergrenzen lenkzeiten planstand einstellungen rechtliches",
    BR: "start ablauf handbuch hilfe meine lage zeitachse plan einsatz jahr bereitschaft notrufe offene aushang personal quals nachweise kompetenzen einarbeitung pruef brauswertung untergrenzen planstand betrieb einstellungen rechtliches",
  },
};
function erlaubt(fall) {
  const g = branchenbestand({ pakete: fall === "mit" ? ["sicherheit", "pflege"] : [] });
  if (fall === "mit") g.mandanten[0].einstellungen.branchenmodule = { posten: { an: true }, bereichsplan: { an: true },
    wachbuch: { an: true, mitbestimmung: { grundlage: "BV", bestaetigtAm: "2026-12-01T08:00:00.000Z", bestaetigtVon: "l1" } } };
  const aus = {};
  for (const r of Object.keys(SITZUNGEN)) {
    const m = bestandFuerRolle(g, SITZUNGEN[r]).mandanten[0];
    const sitz = { rolle: "kunde", zugangRolle: SITZUNGEN[r].rolle, person: m.personen.find((p) => p.id === SITZUNGEN[r].person), mandant: m };
    aus[r] = NAV_KUNDE.filter(([, , recht]) => ansichtErlaubt(sitz, recht)).map(([id]) => id).join(" ");
  }
  return aus;
}

describe("Rechte je Rolle unverändert", () => {
  it("mit Branchenmodulen: dieselben Ansichten je Rolle wie vor dem Umbau", () => expect(erlaubt("mit")).toEqual(VORHER.mit));
  it("ohne Pakete: dieselben Ansichten je Rolle wie vor dem Umbau", () => expect(erlaubt("ohne")).toEqual(VORHER.ohne));
  it("die dritte Spalte (Recht) jeder Ansicht ist unverändert", () => {
    expect(NAV_KUNDE.map((v) => `${v[0]}=${v[2]}`).join(" ")).toBe(
      "start=null ablauf=null handbuch=null hilfe=null uebergabe=PAKET:uebergabe|plan.edit.unit meine=SCHICHT lage=plan.view.unit"
      + " zeitachse=plan.view.unit module=MODULARBEIT plan=plan.view.all einsatz=plan.view.unit jahr=plan.view.unit"
      + " bereitschaft=plan.view.unit selbstplan=plan.edit.unit sonder=OHNE_BR:plan.view.unit folge=pattern.edit modulplan=MODULPLAN"
      + " notrufe=plan.view.unit offene=null antraege=req.approve.unit boerse=req.create wuensche=SCHICHT_WUNSCH aushang=null"
      + " buch=plan.edit.unit personal=staff.view quals=staff.view nachweise=staff.view kompetenzen=staff.view"
      + " einarbeitung=staff.view verteilung=OHNE_BR_KUNDE:staff.view mittel=OHNE_BR:plan.view.unit pruef=plan.view.all"
      + " brauswertung=BR:audit.view brmodule=BR_MODULE untergrenzen=plan.view.unit lenkzeiten=OHNE_BR:plan.view.unit belastung=plan.edit.unit"
      + " belastbarkeit=plan.edit.unit planstand=plan.view.unit nachweis=plan.edit.unit abrechnung=account.view.all"
      + " betrieb=BETRIEB dienste=org.edit einstellungen=null einrichtung=org.edit mitnahme=org.edit datenschutz=org.edit rechtliches=null");
  });
});

describe("Telefon-Reiter nach der Referenz (43–46)", () => {
  it("sichtbar Heute, Plan, Anliegen, Mehr; Symbole Haus, Kalender, Tausch, Punkte", () => {
    const namen = REFERENZ.filter((r) => r.nr >= 43).map((r) => r.name);
    expect(namen).toEqual(["Telefon Heute", "Telefon Mein Plan", "Telefon Anliegen", "Telefon Mehr"]);
    expect(M_TABS.map((t) => t.label)).toEqual(["Heute", "Plan", "Anliegen", "Mehr"]);
    expect(M_TABS.map((t) => t.icon)).toEqual(["haus", "kalender", "tausch", "mehr"]);
  });
  it("„Plan“ heißt für Bildschirmleser weiter „Mein Plan“ (sichtbarer Text steckt im Namen, WCAG 2.5.3)", () => {
    expect(M_TABS.find((t) => t.id === "plan").vor).toBe("Mein ");
    /* Als Name am Reiter (aria-label), nicht als versteckter Span: die Wache „abgeschnitten“ (e2e/v4-visuell) misst jedes
       Element mit overflow:hidden und breiterem Inhalt — ein .nurLeser-Span ist genau das. „Plan“ steckt im Namen. */
    const q = lies("src/ansichten/mobil.jsx");
    expect(q).toContain('aria-label={t.vor ? `${t.vor}${t.label}` : undefined}>\n            <Icon n={t.icon} size={22} />{t.label}');
    expect(q).not.toContain('<span className="nurLeser">{t.vor}</span>');
  });
});

describe("Telefonblatt „Wachbuch“ ohne doppelte Überschrift", () => {
  /* Beschäftigte mit wirkendem Wachbuch, an der echten Serversicht (wie erlaubt("mit")). */
  const g = branchenbestand({ pakete: ["sicherheit", "pflege"] });
  g.mandanten[0].einstellungen.branchenmodule = { posten: { an: true },
    wachbuch: { an: true, mitbestimmung: { grundlage: "BV", bestaetigtAm: "2026-12-01T08:00:00.000Z", bestaetigtVon: "l1" } } };
  const m = bestandFuerRolle(g, SITZUNGEN.MA).mandanten[0];
  const sitz = { rolle: "kunde", zugangRolle: "mitarbeiter", person: m.personen.find((p) => p.id === SITZUNGEN.MA.person), mandant: m };
  it("eingebettet (ohneTitel): weder „Branchenmodule“ noch ein zweites „Wachbuch“ als Überschrift; eigenständig beide", () => {
    const mit = renderToStaticMarkup(h(ModulArbeitsplatz, { sitz, akt: {} }));
    const ohne = renderToStaticMarkup(h(ModulArbeitsplatz, { sitz, akt: {}, ohneTitel: true }));
    expect(mit).toMatch(/<h2[^>]*>Branchenmodule<\/h2>/);
    expect(mit).toMatch(/<h3[^>]*>Wachbuch<\/h3>/);
    expect(ohne).not.toMatch(/<h[23]/);
    expect(ohne).toContain('aria-label="Branchenmodule"');
    expect(ohne).toContain('aria-label="Wachbuch"');
  });
  it("das Blatt bettet ohne Titel ein", () => {
    expect(lies("src/ansichten/mobil.jsx")).toContain('titel={modulArbeitBeschriftung(sitz).titel}><ModulArbeitsplatz sitz={sitz} akt={akt} ohneTitel /></MBlatt>');
  });
  it("Beschriftung aus arbeitsplatzModule: Wachbuch, Bereiche oder beides; Zeile und Blatt gleich (W7)", () => {
    expect(modulArbeitBeschriftung(sitz)).toEqual({ titel: "Wachbuch", unten: "Deine Einträge, Eintragen am eingeteilten Posten" });
    const sv = (module) => {
      const g2 = branchenbestand({ pakete: ["sicherheit", "pflege"] });
      g2.mandanten[0].einstellungen.branchenmodule = module;
      const m2 = bestandFuerRolle(g2, SITZUNGEN.SV).mandanten[0];
      return modulArbeitBeschriftung({ rolle: "kunde", zugangRolle: "subplaner", person: m2.personen.find((p) => p.id === SITZUNGEN.SV.person), mandant: m2 });
    };
    const wb = { an: true, mitbestimmung: { grundlage: "BV", bestaetigtAm: "2026-12-01T08:00:00.000Z", bestaetigtVon: "l1" } };
    expect(sv({ posten: { an: true }, bereichsplan: { an: true }, wachbuch: wb }).titel).toBe("Wachbuch und Bereiche");
    expect(sv({ posten: { an: true }, bereichsplan: { an: true } })).toEqual({ titel: "Bereiche", unten: "Zuordnung deiner Einheit" });
    expect(sv({ posten: { an: true }, wachbuch: wb })).toEqual({ titel: "Wachbuch", unten: "Einträge deiner Einheit (nur lesen)" });
    expect(lies("src/ansichten/mobil.jsx")).toContain("titel: modulArbeitBeschriftung(sitz).titel,\n            unten: modulArbeitBeschriftung(sitz).unten, onClick: () => oeffnen(\"module\")");
  });
});

describe("Rahmenschicht: nur Tokens und Platzhalter, keine eigenen Farben, Schriften, Radien", () => {
  const css = rahmenStil();
  it("keine Farb-, Radius- oder Schriftliterale", () => {
    const ohne = css.replace(/\/\*[\s\S]*?\*\//g, " ");
    expect(ohne).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    /* Schrift nur geerbt (Knöpfe der Startkacheln übernehmen die Schrift von W4) */
    expect(ohne.replace(/font-family:inherit/g, "")).not.toMatch(/font-family/);
    for (const m of ohne.matchAll(/border-radius:([^;]+);/g))
      expect(m[1].trim()).toMatch(/^(var\(--(v4-r-(klein|mittel|gross|pille|kachel)|r|r-gross|r-pille|rahmen-r-kachel|st-r)\)|50%)$/);
  });
  it("Platzhalter für W4 sind benannt und zeigen auf vorhandene Variablen", () => {
    expect(Object.keys(RAHMEN_PLATZHALTER).length).toBeGreaterThan(0);
    for (const [k, v] of Object.entries(RAHMEN_PLATZHALTER)) {
      expect(k).toMatch(/^--rahmen-/);
      /* Token von W4, bei Farben mit der gleichwertigen Altvariable als Rückfall */
      expect(v).toMatch(/^var\(--v4-[a-z-]+(, var\(--c-[a-z-]+\))?\)$/);
      expect(css).toContain(`${k}:${v};`);
    }
  });
  it("keine Radius- oder Übergangsregel an Querschnittsklassen (.bpille, .bzahl, .uzahl)", () => {
    const ohne = css.replace(/\/\*[\s\S]*?\*\//g, " ");
    for (const m of ohne.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!/\.(bpille|bzahl|uzahl)\b/.test(m[1])) continue;
      expect(m[2], m[1]).not.toMatch(/border-radius|transition/);
    }
  });
  it("Rahmenwerte zeigen auf die Tokens von W4 (Kachel, aktive Pille Grund/Schrift, Kachelradius 24)", () => {
    expect(RAHMEN_PLATZHALTER).toEqual({
      "--rahmen-kachel": "var(--v4-flaeche, var(--c-flaeche))",
      "--rahmen-an-grund": "var(--v4-text, var(--c-text))",
      "--rahmen-an-schrift": "var(--v4-flaeche, var(--c-flaeche))",
      "--rahmen-r-kachel": "var(--v4-r-kachel)",
    });
  });
  it("Seitenkopf wie Referenz: keine Rubrik über h1.titel, Rubriken anderswo bleiben", () => {
    expect(css).toContain(".rubrik:has(+ h1.titel){display:none;}");
    /* H1 setzt die Rubrik unmittelbar vor die Überschrift — darauf beruht der Selektor. */
    expect(lies("src/ui/bausteine.jsx")).toContain('{rubrik && <Rubrik style={{ marginBottom: 10 }}>{rubrik}</Rubrik>}\n      <h1 className="titel">');
    expect(css).not.toMatch(/(^|[^:])\.rubrik\{[^}]*display:none/);
  });
  it("Pillen genau mittig: Marke und rechte Gruppe teilen sich den Platz zu gleichen Teilen", () => {
    expect(css).toContain(".kopf-marke, .kopf-rechts{flex:1 1 0;}");
    const r = lies("src/gestalt/rahmen.jsx");
    expect(r.split('<div className="kopf-rechts">').length).toBe(2);
    expect(r).not.toContain("<div style={{ flex: 1, minWidth: 0 }} />");
    /* Die Gruppe umschließt Suche bis Konto und endet unmittelbar vor dem Kopfende. */
    const kopf = r.slice(r.indexOf('<header className="kopfleiste">'), r.indexOf("</header>"));
    const rechts = kopf.slice(kopf.indexOf('<div className="kopf-rechts">'));
    for (const s of ['className="suchknopf"', 'title="Mitteilungen"', 'className="avatarknopf"'])
      expect(rechts, s).toContain(s);
    /* Rahmen-Auftrag: wie die Referenz rechts nur Suche, Glocke und Konto. Rückgängig und Ansicht stehen als Einträge im
       Konto-Menü (auch auf dem Telefon erreichbar, wo .kopf-werkzeuge ausgeblendet war); das Ansicht-Feld öffnet am
       Konto-Knopf und gibt den Fokus dorthin zurück. */
    expect(rechts).not.toContain('className="ikn" onClick={onZurueck}');
    expect(rechts).not.toContain('className="ansichtknopf"');
    expect(rechts).not.toContain("kopf-werkzeuge");
    expect(rechts).toContain('onClick={() => { setOffen(null); onZurueck(); }}>');
    expect(rechts).toMatch(/<Icon n="rueckgaengig" size=\{18\} \/><\/span>Rückgängig<\/button>/);
    expect(rechts).toMatch(/aria-haspopup="dialog" onClick=\{\(\) => setOffen\("ansicht"\)\}>[\s\S]{0,90}<\/span>Ansicht<\/button>/);
    expect(rechts).toContain('<Menue offen={offen === "ansicht"} onSchliessen={() => setOffen(null)} ausloeser={kontoKnopf}');
    expect(kopf.indexOf('<nav className="bereiche"')).toBeLessThan(kopf.indexOf('<div className="kopf-rechts">'));
    expect(kopf.trimEnd().endsWith("</Menue>\n        </div>\n        </div>")).toBe(true);
  });
  it("App.jsx setzt die Rahmenschicht zuletzt (nach geraeteStil), damit sie gilt", () => {
    expect(lies("src/App.jsx")).toContain("${geraeteStil()}\n${rahmenStil()}\n`;");
  });
});
