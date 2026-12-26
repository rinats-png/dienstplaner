/* ==========================================================================
   MODUL ANLAGEN — Anlagenbindung (WP-19, Strang C)

   Nach der Entscheidungsmatrix (Empfehlungen): A1 a — eine Anlage ist ein
   Betriebsmittel der Art „anlage" mit Mindestbesetzung je Dienstart und
   Laufzeitkalender; A2 a — Wochenmuster plus Ausnahmen; A3 a — Unterbesetzung
   ist ein Hinweis (vorläufige Registerregel), nie eine Sperre. Das Modul
   bleibt „geplant"; ein inaktives Modul erzeugt keine Befunde.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ANLAGE_ART, istAnlage, pruefeAnlage, anlageLaeuft, anlagenBedarf, anlagenRegel, anlagenBefunde, anlagenZusammen,
} from "../server/lib/modul-anlagen.mjs";
import { BRANCHENMODULE, modulVon, pruefeModulRegistry } from "../server/lib/branchenmodule.mjs";
import { REGELN_BRANCHEN, pruefeBranchenkatalog } from "../server/lib/branchenkatalog.mjs";
import { REGELN, pruefeRegister } from "../src/regelregister.js";
import { pruefeRegel } from "../src/regelbaukasten.js";
import { branchenbestand, schreibeAls, vorlaeufigListe, schalterAn } from "./hilfen/branchenbetrieb.mjs";
import { AnlagenUebersicht } from "../src/module/anlagen.jsx";
import { pruefen, rechtsquelle } from "../src/lib/fachlogik.js";
import { pruefenEinheit } from "../server/lib/engine/bereich.mjs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { Pruefung, pruefBefunde } from "../src/ansichten/pruefung.jsx";

const MO = "2026-11-02", SA = "2026-11-07", SO = "2026-11-08";
const PRESSE = { id: "bm1", art: ANLAGE_ART, name: "Presse 1", personId: null,
  mindestBesetzung: { F: 2, S: 1 },
  laufzeit: { wochentage: [true, true, true, true, true, false, false], ausnahmen: [{ datum: SA, laeuft: true }] } };
const OFEN = { id: "bm2", art: ANLAGE_ART, name: "Ofen", personId: null, mindestBesetzung: { F: 1, N: 1 } };   // ohne Laufzeit
const SCHLUESSEL = { id: "bm3", art: "schluessel", name: "Tor", personId: null };

/* Das Modul im Test eingeschaltet: dieselbe Registry, nur der Status „vorläufig". */
const AKTIV_LISTE = BRANCHENMODULE.map((x) => (x.id === "anlagen" ? { ...x, status: "vorlaeufig" } : x));
/* Der inerte Fall: Registry-Kopie, in der das Modul „geplant“ steht (der Codepfad bleibt; echt ist es seit 2026-12-02 „vorlaeufig“). */
const GEPLANT_LISTE = BRANCHENMODULE.map((x) => (x.id === "anlagen" ? { ...x, status: "geplant" } : x));
const betrieb = ({ an = true, pakete = ["industrie"] } = {}) => ({ ...branchenbestand({ pakete,
  branchenmodule: an ? { anlagen: { an: true } } : {} }).mandanten[0], betriebsmittel: [PRESSE, OFEN, SCHLUESSEL] });
const leute = (n) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, merkmale: [] }));

describe("Registry und Katalog", () => {
  it("Modul registriert, Industrie, „vorlaeufig“ (Live-Aktivierung 2026-12-02), mit seiner vorläufigen Registerregel", () => {
    const mod = modulVon("anlagen");
    expect(mod).toMatchObject({ pakete: ["industrie", "logistik"], status: "vorlaeufig", abnahme: { datum: "2026-12-02" }, regelIds: ["ANLAGEN-BESETZUNG-01"] });
    expect(pruefeModulRegistry()).toEqual([]);
    const r = REGELN_BRANCHEN.find((x) => x.id === "ANLAGEN-BESETZUNG-01");
    expect(r).toMatchObject({ modul: "anlagen", typ: "besetzungsregel", pruefstatus: "provisional", hoechsteStufe: "hinweis", regelstand: null });
    expect(r.scope.branche).toEqual(expect.arrayContaining(["produktion"]));
    expect(REGELN.some((x) => x.id === r.id)).toBe(true);
    expect(pruefeRegister()).toEqual([]);
    expect(pruefeBranchenkatalog()).toEqual([]);
  });
});

describe("Anlage als Betriebsmittel (A1)", () => {
  it("erkennt Anlagen und prüft ihre Felder streng", () => {
    expect(istAnlage(PRESSE)).toBe(true);
    expect(istAnlage(SCHLUESSEL)).toBe(false);
    expect(pruefeAnlage(PRESSE)).toBeNull();
    expect(pruefeAnlage(OFEN)).toBeNull();
    expect(pruefeAnlage(SCHLUESSEL)).toBeNull();          // keine Anlage: nichts zu prüfen
    for (const kaputt of [
      { ...PRESSE, mindestBesetzung: { F: -1 } }, { ...PRESSE, mindestBesetzung: { F: 1.5 } }, { ...PRESSE, mindestBesetzung: { F: 1000 } },
      { ...PRESSE, mindestBesetzung: [] }, { ...PRESSE, laufzeit: { wochentage: [true] } },
      { ...PRESSE, laufzeit: { wochentage: [1, 1, 1, 1, 1, 0, 0] } },
      { ...PRESSE, laufzeit: { wochentage: PRESSE.laufzeit.wochentage, ausnahmen: [{ datum: "morgen", laeuft: true }] } },
      { ...PRESSE, laufzeit: { wochentage: PRESSE.laufzeit.wochentage, ausnahmen: new Array(400).fill({ datum: MO, laeuft: true }) } },
      { ...PRESSE, laufzeit: { wochentage: PRESSE.laufzeit.wochentage, extra: 1 } },
    ]) expect(pruefeAnlage(kaputt), JSON.stringify(kaputt).slice(0, 120)).toBeTruthy();
  });
});

describe("Laufzeitkalender (A2)", () => {
  it("Wochenmuster und Ausnahmen; ohne Kalender nicht bewertbar", () => {
    expect(anlageLaeuft(PRESSE, MO)).toEqual({ laeuft: true, offen: false });
    expect(anlageLaeuft(PRESSE, SO)).toEqual({ laeuft: false, offen: false });
    expect(anlageLaeuft(PRESSE, SA)).toEqual({ laeuft: true, offen: false });   // Ausnahme
    expect(anlageLaeuft(OFEN, MO)).toEqual({ laeuft: null, offen: true });
  });
  it("Bedarf je Dienst: laufende Anlagen zählen, ruhende nicht, unbekannte zählen und sind „offen“", () => {
    const m = betrieb();
    expect(anlagenBedarf(m, MO, "F")).toMatchObject({ summe: 3, offen: true });
    expect(anlagenBedarf(m, SO, "F")).toMatchObject({ summe: 1, offen: true });
    expect(anlagenBedarf(m, MO, "S")).toMatchObject({ summe: 1, offen: false });
    expect(anlagenBedarf(m, MO, "X")).toMatchObject({ summe: 0, anlagen: [] });
  });
});

describe("Befunde (A3 a: Hinweis, sperrt nie; inaktives Modul: keine)", () => {
  const auswerten = (regel, kontext) => pruefeRegel(regel, kontext);
  it("Unterbesetzung ergibt einen Hinweis in der Form von einteilungsBefunde", () => {
    const b = anlagenBefunde(betrieb(), MO, "S", leute(0), { auswerten, module: AKTIV_LISTE });
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ regel: "branche", regelId: "ANLAGEN-BESETZUNG-01", modul: "anlagen", stufe: "hinweis", art: "branche" });
  });
  it("genau erreicht und darüber: kein Befund; knapp darunter: Befund", () => {
    expect(anlagenBefunde(betrieb(), MO, "S", leute(1), { auswerten, module: AKTIV_LISTE })).toEqual([]);
    expect(anlagenBefunde(betrieb(), MO, "S", leute(2), { auswerten, module: AKTIV_LISTE })).toEqual([]);
    expect(anlagenBefunde(betrieb(), MO, "F", leute(2), { auswerten, module: AKTIV_LISTE })).toHaveLength(1);
  });
  it("Laufzeit unbekannt, Besetzung reicht: Hinweis „nicht bewertbar“, nie still erfüllt", () => {
    const b = anlagenBefunde(betrieb(), MO, "F", leute(3), { auswerten, module: AKTIV_LISTE });
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ stufe: "hinweis", offen: true });
  });
  it("kein Bedarf: kein Befund", () => {
    expect(anlagenBefunde(betrieb(), SO, "S", leute(0), { auswerten, module: AKTIV_LISTE })).toEqual([]);
  });
  it("inaktives Modul erzeugt keine Befunde — geplant, ausgeschaltet oder ohne Paket", () => {
    expect(anlagenBefunde(betrieb(), MO, "S", leute(0), { auswerten, module: GEPLANT_LISTE })).toEqual([]);   // Status geplant (Fixture)
    expect(anlagenBefunde(betrieb(), MO, "S", leute(0), { auswerten }).length).toBeGreaterThan(0);          // echte Registry: wirkt
    expect(anlagenBefunde(betrieb({ an: false }), MO, "S", leute(0), { auswerten, module: AKTIV_LISTE })).toEqual([]);
    expect(anlagenBefunde(betrieb({ pakete: [] }), MO, "S", leute(0), { auswerten, module: AKTIV_LISTE })).toEqual([]);
  });
  it("die Regelinstanz trägt den Bedarf und bleibt vorläufig", () => {
    const r = anlagenRegel(3);
    expect(r.parameter.anforderungen).toEqual([{ art: "anzahl", min: 3 }]);
    expect(r).toMatchObject({ pruefstatus: "provisional", hoechsteStufe: "hinweis" });
  });
  it("Grundlage mehrerer Anlagen über 240 Zeichen wird sicher gekürzt; nicht-ganzzahlige Mindestbesetzung zählt nicht", () => {
    const m = betrieb();
    m.betriebsmittel = [
      { ...PRESSE, id: "a1", mindestBesetzung: { S: 1 }, grundlage: "G".repeat(160) },
      { ...PRESSE, id: "a2", mindestBesetzung: { S: 1 }, grundlage: "H".repeat(160) },
      { ...PRESSE, id: "a3", mindestBesetzung: { S: 1.5 }, grundlage: "I".repeat(20) },
    ];
    expect(anlagenBedarf(m, MO, "S").summe).toBe(2);
    const b = anlagenBefunde(m, MO, "S", leute(0), { auswerten, module: AKTIV_LISTE });
    expect(b).toHaveLength(1);
    expect(b[0].quelle.endsWith(" (vorläufig)")).toBe(true);
    expect(b[0].quelle.length).toBeLessThanOrEqual(240 + " (vorläufig)".length);
  });
});

describe("Schreibweg (Server)", () => {
  it("anlagenZusammen weist fehlerhafte Anlagen ab und lässt anderes durch", () => {
    expect(anlagenZusammen({ betriebsmittel: [PRESSE, SCHLUESSEL] }).grund).toBeUndefined();
    expect(anlagenZusammen({}).grund).toBeUndefined();
    expect(anlagenZusammen({ betriebsmittel: [{ ...PRESSE, mindestBesetzung: { F: -2 } }] }).grund).toMatch(/Presse 1/);
  });
  it("WP-19 B1: bei Status „geplant“ (Fixture-Liste) speichert auch eine gültige Anlage nicht (Register geschlossen, jede Rolle)", () => {
    const g = branchenbestand({ pakete: ["industrie"], branchenmodule: schalterAn("anlagen") });
    for (const r of ["PL", "LT", "KD"]) expect(schreibeAls(g, r, (m) => { m.betriebsmittel = [PRESSE]; }, { liste: GEPLANT_LISTE }).verweigert, r).toMatch(/wirkt in diesem Betrieb nicht/);
    /* Ein Betriebsmittel ohne Anlage (Kern) bleibt frei. */
    expect(schreibeAls(g, "PL", (m) => { m.betriebsmittel = [SCHLUESSEL]; }, { liste: GEPLANT_LISTE }).verweigert).toBeFalsy();
  });
  it("echte Registry (vorlaeufig): Modul an → gültige Anlage wird gespeichert; Schalter aus oder Paket nicht gebucht → Register geschlossen", () => {
    const an = branchenbestand({ pakete: ["industrie"], branchenmodule: schalterAn("anlagen") });
    expect(schreibeAls(an, "PL", (m) => { m.betriebsmittel = [PRESSE]; }).verweigert).toBeFalsy();
    const aus = branchenbestand({ pakete: ["industrie"], branchenmodule: {} });
    expect(schreibeAls(aus, "PL", (m) => { m.betriebsmittel = [PRESSE]; }).verweigert).toMatch(/wirkt in diesem Betrieb nicht/);
    const ungebucht = branchenbestand({ pakete: [], branchenmodule: schalterAn("anlagen") });
    expect(schreibeAls(ungebucht, "PL", (m) => { m.betriebsmittel = [PRESSE]; }).verweigert).toMatch(/wirkt in diesem Betrieb nicht/);
  });
  it("über den Serverweg (Prüfmodus „vorlaeufig“, Modul an): fehlerhafte Anlage wird abgewiesen, eine gültige gespeichert", () => {
    const g = branchenbestand({ pakete: ["industrie"], branchenmodule: schalterAn("anlagen") });
    const liste = vorlaeufigListe("anlagen");
    const falsch = schreibeAls(g, "PL", (m) => { m.betriebsmittel = [{ ...PRESSE, laufzeit: { wochentage: "immer" } }]; }, { liste });
    expect(falsch.verweigert).toMatch(/Anlage/);
    const gut = schreibeAls(g, "PL", (m) => { m.betriebsmittel = [PRESSE]; }, { liste });
    expect(gut.verweigert).toBeFalsy();
    expect(gut.mandanten[0].betriebsmittel[0]).toMatchObject({ art: "anlage", mindestBesetzung: { F: 2, S: 1 } });
  });
});

describe("Review-Auflage 2: Altbestand blockiert nicht", () => {
  it("ein unveränderter fehlerhafter Eintrag wird toleriert, ein geänderter oder neuer streng geprüft", () => {
    const alt = { betriebsmittel: [{ ...PRESSE, mindestBesetzung: { F: -1 } }] };
    expect(anlagenZusammen(alt, alt).grund).toBeUndefined();
    expect(anlagenZusammen({ betriebsmittel: [{ ...PRESSE, mindestBesetzung: { F: -2 } }] }, alt).grund).toMatch(/Presse 1/);
    expect(anlagenZusammen({ betriebsmittel: [...alt.betriebsmittel, { ...PRESSE, id: "bm7", laufzeit: { wochentage: "x" } }] }, alt).grund).toMatch(/Anlage/);
    expect(anlagenZusammen({ betriebsmittel: [PRESSE] }, alt).grund).toBeUndefined();
  });
});

describe("Oberfläche", () => {
  it("zeigt je Anlage Laufzeit und Bedarf, Unbekanntes als nicht bewertbar", () => {
    const html = renderToStaticMarkup(h(AnlagenUebersicht, { m: betrieb(), datum: MO }));
    expect(html).toContain("Presse 1");
    expect(html).toContain("Ofen");
    expect(html).toContain("nicht bewertbar");
    expect(html).not.toContain("Tor");
  });
});

describe("ANLAGEN-BESETZUNG-01 in Planprüfung und Prüfansicht", () => {
  const basisAnlagen = ({ an = true, pakete = ["industrie"], regelwert = null, mitLaufzeit = true, grundlage = undefined } = {}) => {
    const m = branchenbestand({ pakete, branchenmodule: an ? schalterAn("anlagen") : {} }).mandanten[0];
    m.dienstarten = [{ id: "F", name: "Frühdienst", kurz: "F", start: "06:00", ende: "14:00", pause: 30,
      mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} }];
    m.zyklus = { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] };
    m.qualifikationen = m.qualifikationen || [];
    m.personen = m.personen.map((p) => ({ ...p, qualifikationen: p.qualifikationen || [], geburtstag: p.geburtstag || "1990-01-01" }));
    m.abwesenheiten = [];
    m.abweichungen = {};
    m.betriebsmittel = [{ id: "anl1", art: ANLAGE_ART, name: "Presse 1", personId: null,
      mindestBesetzung: { F: 2 },
      ...(grundlage !== undefined ? { grundlage } : {}),
      ...(mitLaufzeit ? { laufzeit: { wochentage: [true, true, true, true, true, false, false] } } : {}) }];
    if (regelwert) m.einstellungen = { ...m.einstellungen, regelwerte: { "ANLAGEN-BESETZUNG-01": regelwert } };
    return m;
  };
  const sitzFuer = (m, rolle) => {
    const pid = { leitung: "l1", planer: "p1", subplaner: "s1", mitarbeiter: "a1", betriebsrat: "b1" }[rolle];
    const ms = bestandFuerRolle({ version: 9, stand: 1, mandanten: [m] }, { rolle, person: pid, betrieb: 0 }).mandanten[0];
    return { rolle: "kunde", zugangRolle: rolle, db: { mandanten: [ms], session: { mandantId: ms.id, personId: pid, rolle } },
      mandant: ms, person: ms.personen.find((p) => p.id === pid) || { id: pid, rolle, bereich: "e1", vorname: "T", nachname: rolle } };
  };

  it("aktives Modul + Unterbesetzung: Hinweis mit Regelkennung, Quelle (mit/ohne Grundlage) und Rechtsquelle", () => {
    const mOhne = basisAnlagen();
    const b = pruefen(mOhne, MO, MO).filter((x) => x.regelId === "ANLAGEN-BESETZUNG-01");
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ art: "branche", schwere: "info", datum: MO, regelId: "ANLAGEN-BESETZUNG-01", modul: "anlagen", ebene: "betrieb" });
    expect(b[0].quelle).toBe("Vorgabe des Betriebs, Grundlage nicht hinterlegt (vorläufig)");
    expect(b[0].personId).toBeUndefined();
    expect(rechtsquelle(b[0])).toMatchObject({ norm: b[0].quelle, betrieblich: true, regelId: "ANLAGEN-BESETZUNG-01" });

    const mMit = basisAnlagen({ grundlage: "GB-2026-04" });
    const bm = pruefen(mMit, MO, MO).filter((x) => x.regelId === "ANLAGEN-BESETZUNG-01");
    expect(bm[0].quelle).toBe("Vorgabe des Betriebs, Grundlage: GB-2026-04 (vorläufig)");
  });

  it("fehlende Laufzeit: auch bei genügender Besetzung als nicht bewertbar (offen) gemeldet", () => {
    const m = basisAnlagen({ mitLaufzeit: false });
    m.abweichungen = { [`a1|${MO}`]: "F", [`p1|${MO}`]: "F" };
    const b = pruefen(m, MO, MO).filter((x) => x.regelId === "ANLAGEN-BESETZUNG-01");
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ art: "branche", schwere: "info", offen: true, titel: "Frühdienst: Anlagenbesetzung nicht bewertbar" });
    expect(b[0].text).toMatch(/nicht bewertbar/);
  });

  it("genügende Besetzung mit Laufzeit und Wochenende ohne Laufzeit: kein Befund", () => {
    const m = basisAnlagen();
    m.abweichungen = { [`a1|${MO}`]: "F", [`p1|${MO}`]: "F" };
    expect(pruefen(m, MO, MO).filter((x) => x.regelId === "ANLAGEN-BESETZUNG-01")).toEqual([]);
    expect(pruefen(m, SO, SO).filter((x) => x.regelId === "ANLAGEN-BESETZUNG-01")).toEqual([]);
  });

  it("geprüfter Regelwert hebt den Hinweis auf warn (achtung), nie danger", () => {
    const m = basisAnlagen({ regelwert: { quelle: "Betriebsvereinbarung 2026", fundstelle: "Abschnitt 4.2", version: "2026-10",
      gueltigAb: "2026-01-01", gueltigBis: "2026-12-31", pruefstatus: "geprueft", stufe: "achtung",
      geprueftAm: "2026-10-01T00:00:00.000Z", geprueftVon: "l1", geaendertAm: "2026-10-01T00:00:00.000Z", geaendertVon: "l1" } });
    const b = pruefen(m, MO, MO).filter((x) => x.regelId === "ANLAGEN-BESETZUNG-01");
    expect(b).toHaveLength(1);
    expect(b[0].schwere).toBe("warn");
  });

  it("Bereichsprüfung (pruefenEinheit) enthält betriebsweite Anlagenbefunde nicht", () => {
    const m = basisAnlagen();
    expect(pruefenEinheit(m, "e1", MO, MO).filter((x) => x.regelId === "ANLAGEN-BESETZUNG-01")).toEqual([]);
  });

  it("Prüfansicht: Filter und Befund nur bei aktivem Modul und für berechtigte Rollen (Leitung/Planung)", () => {
    const aktiv = sitzFuer(basisAnlagen({ grundlage: "GB-9" }), "leitung");
    expect(pruefBefunde(aktiv, null, MO, MO).some((x) => x.regelId === "ANLAGEN-BESETZUNG-01")).toBe(true);
    const htmlAn = renderToStaticMarkup(h(Pruefung, { sitz: aktiv, ym: "2026-11", setYm: () => {}, oeffneTag: () => {} }));
    expect(htmlAn).toContain("Anlagenbesetzung");
    expect(htmlAn).toContain("ANLAGEN-BESETZUNG-01");
    expect(htmlAn).toContain("GB-9");

    for (const aus of [basisAnlagen({ an: false }), basisAnlagen({ pakete: [] })]) {
      const s = sitzFuer(aus, "leitung");
      expect(pruefBefunde(s, null, MO, MO).filter((x) => x.regelId === "ANLAGEN-BESETZUNG-01")).toEqual([]);
      const htmlAus = renderToStaticMarkup(h(Pruefung, { sitz: s, ym: "2026-11", setYm: () => {}, oeffneTag: () => {} }));
      expect(htmlAus).not.toContain("Anlagenbesetzung");
      expect(htmlAus).not.toContain("ANLAGEN-BESETZUNG-01");
    }

    for (const rolle of ["subplaner", "mitarbeiter", "betriebsrat"]) {
      const s = sitzFuer(basisAnlagen(), rolle);
      expect(pruefBefunde(s, null, MO, MO).filter((x) => x.regelId === "ANLAGEN-BESETZUNG-01"), rolle).toEqual([]);
      const htmlRolle = renderToStaticMarkup(h(Pruefung, { sitz: s, ym: "2026-11", setYm: () => {}, oeffneTag: () => {} }));
      expect(htmlRolle, rolle).not.toContain("Anlagenbesetzung");
    }
  });
});
