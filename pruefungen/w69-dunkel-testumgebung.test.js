/* ==========================================================================
   W69 (Koordinator 04.12.2026): Vertrag der isolierten Testumgebung e2e/dunkel-testumgebung.mjs, ihres Seeds e2e/dunkel-seed.mjs
   und der Spec e2e/dunkel-flaechen.spec.mjs — ohne Browser, ohne Server.
   1. Genau ein Schalter, nur im sechsten Testserver: CENTRIC_LOHN_FREIGABE_PERSON=true; nichts aus dem Aufrufer (auch nicht
      CENTRIC_KONTOWIEDERHERSTELLUNG); Zustandsablage neben der Wegwerfablage; eigener Port. Der reguläre Testserver setzt ihn nicht.
   2. Der Seed erzeugt die Lagen der fünf Flächen mit den Serverfunktionen (rein geprüft, mit den echten Funktionen).
   3. Produktion erreicht die Testumgebung nicht.
   4. Die Spec prüft den echten Server (keine gestellten Antworten) und je Fläche positiv und negativ; global-setup verdrahtet nur lokal.
   Aufruf: TZ=UTC npx vitest run pruefungen/w69-dunkel-testumgebung.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dunkelServerUmgebung, dunkelServerArgumente, dunkelUmgebung, DUNKEL_SCHALTER, DUNKEL_UMGEBUNG_VAR, DUNKEL_PROJEKT, DUNKEL_PORT,
  DUNKEL_BASIS } from "../e2e/dunkel-testumgebung.mjs";
import { w73Bestand, W73_RAUM, W73_LEITUNG, dunkelBestand, DUNKEL_ZUGAENGE, LF_WARTET, LF_VERFALLEN, LF_FREIGABE, GETEILT_PRUEF_TAG, GETEILT_OK_TAG, DUNKEL_ABSCHLUSS_YM } from "../e2e/dunkel-seed.mjs";
import { planerServerUmgebung, PLANER_PORT } from "../e2e/planer-testumgebung.mjs";
import { TEILWEG_PORT } from "../e2e/teilweg-testumgebung.mjs";
import { MODULE_PORT } from "../e2e/module-testumgebung.mjs";
import { ENTWURF_PORT } from "../e2e/entwurf-testumgebung.mjs";
import { PORT, VIEWPORTS } from "../e2e/umgebung.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { korrekturAnhaengen } from "../server/lib/stempelintegritaet.mjs";
import { abschliessen, selbstfreigabenImMonat } from "../server/lib/monatsabschluss.mjs";
import { gleicheIdentitaet } from "../server/lib/lohnfreigabe-vergabe.mjs";
import { erfassungZweiterAbschnitt } from "../server/lib/modul-stempelabschnitt.mjs";
import { uebergangMeldungen, uebergangTag, UEBERGANG_ART } from "../server/lib/b3-uebergang.mjs";
import { einzelrechtStand, widerrufeSetzen } from "../server/lib/lohnfreigabe-person.mjs";
import { erfassungenZurPruefung } from "../server/lib/istdaten.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");
const dateien = (d) => readdirSync(path.join(WURZEL, d), { recursive: true }).map((n) => path.join(WURZEL, d, String(n)))
  .filter((p) => statSync(p).isFile() && /\.(m?js|jsx|json|ya?ml|sh|md)$/.test(p));
const FREMD = { PATH: "/bin", TZ: "UTC", CENTRIC_DEMO: "true", CENTRIC_SELBSTSTART: "true", CENTRIC_IMPORT_AKTIV: "true", CENTRIC_TEILSPEICHERUNG: "true",
  CENTRIC_KONTOWIEDERHERSTELLUNG: "1", CENTRIC_ZWEIFAKTOR_PFLICHT: "1", CENTRIC_PUBLIC_REGISTRATION: "true", NODE_OPTIONS: "--inspect" };
const O = { daten: "/tmp/centric-e2e-planer-x", dist: "/tmp/bau", admin: "a", pfeffer: "p", versatz: 5 };

describe("1. Genau die Schalter der dunklen Flächen (W69 ein, W73 drei dazu), nur im sechsten Testserver", () => {
  it("CENTRIC_LOHN_FREIGABE_PERSON=true, sonst die Werte des Planer-Testservers, Zustand neben der Ablage, eigener Port", () => {
    const d = dunkelServerUmgebung({ ...O, basis: FREMD });
    const p = planerServerUmgebung({ ...O, basis: FREMD });
    /* W73: Regeleditor der Zuschläge (S6) und Planwirkung mit Stichtag (P6 (3)) — weiter nur hier. */
    expect(DUNKEL_SCHALTER).toEqual({ CENTRIC_LOHN_FREIGABE_PERSON: "true", CENTRIC_LOHNARTEN_EDITOR: "true",
      CENTRIC_SCHICHTMODELL_WIRKUNG: "true", CENTRIC_SCHICHTMODELL_WIRKUNG_AB: "2027-01-01",
      /* W235: Freigabe je Betrieb (W71 P6 (1)) genau für die zwei Betriebe der Probe P6 (3). */
      CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE: "e2e-dunkel-w73/m-w73=2027-01-01 e2e-dunkel/m-a=2027-01-01" });
    const { CENTRIC_LOHN_FREIGABE_PERSON: s, CENTRIC_LOHNARTEN_EDITOR: le, CENTRIC_SCHICHTMODELL_WIRKUNG: sw, CENTRIC_SCHICHTMODELL_WIRKUNG_AB: swAb,
      CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE: swB, PORT: dp, CENTRIC_ZUSTAND: z, ...rest } = d;
    expect([le, sw, swAb, swB]).toEqual(["true", "true", "2027-01-01", "e2e-dunkel-w73/m-w73=2027-01-01 e2e-dunkel/m-a=2027-01-01"]);
    const { PORT: _pp, ...restP } = p;
    expect(s).toBe("true");
    expect(rest, "bis auf Schalter, Port und Zustand gleich dem Planer-Testserver").toEqual(restP);
    expect(z).toBe(`${O.daten}-zustand`);
    expect(dp).toBe(String(DUNKEL_PORT));
    expect(DUNKEL_PORT).toBe(PORT + 5);
    expect(new Set([PORT, PLANER_PORT, TEILWEG_PORT, MODULE_PORT, ENTWURF_PORT, DUNKEL_PORT]).size, "sechs verschiedene Ports").toBe(6);
    expect(DUNKEL_BASIS).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    for (const k of ["CENTRIC_DEMO", "CENTRIC_SELBSTSTART", "CENTRIC_IMPORT_AKTIV", "CENTRIC_TEILSPEICHERUNG", "CENTRIC_KONTOWIEDERHERSTELLUNG",
      "CENTRIC_ZWEIFAKTOR_PFLICHT", "CENTRIC_PUBLIC_REGISTRATION", "NODE_OPTIONS"]) expect(d[k], k).toBeUndefined();
    expect(d.NODE_ENV).toBe("development");
  });
  it("der reguläre und der Planer-Testserver bekommen den Schalter nicht", () => {
    for (const k of Object.keys(DUNKEL_SCHALTER))
      expect(planerServerUmgebung({ ...O, basis: { ...FREMD, [k]: DUNKEL_SCHALTER[k] } })[k], k).toBeUndefined();
    const gs = lies("e2e/global-setup.mjs");
    const start = gs.indexOf("if (!extern) srv = spawn(");
    expect(start).toBeGreaterThan(0);
    expect(gs.slice(start, gs.indexOf("});", start))).not.toMatch(/LOHN_FREIGABE_PERSON|LOHNARTEN_EDITOR|SCHICHTMODELL_WIRKUNG|DUNKEL_SCHALTER/);
  });
  it("Startargumente: nur der Uhr-Vorlauf, dann server.mjs; Umgebung im Testprozess nur mit basis und codes", () => {
    expect(dunkelServerArgumente().slice(-1)).toEqual(["server.mjs"]);
    expect(dunkelServerArgumente()[1]).toMatch(/e2e\/uhr-vorlauf\.mjs$/);
    expect(dunkelUmgebung({})).toBeNull();
    expect(dunkelUmgebung({ [DUNKEL_UMGEBUNG_VAR]: "{kaputt" })).toBeNull();
    expect(dunkelUmgebung({ [DUNKEL_UMGEBUNG_VAR]: JSON.stringify({ basis: "x" }) })).toBeNull();
    expect(VIEWPORTS.map((v) => v.id)).toContain(DUNKEL_PROJEKT);
  });
});

describe("2. Seed: die Lagen der fünf Flächen, mit den Serverfunktionen", () => {
  const GEN = "g-0123456789abcdef";
  const g = dunkelBestand(baueLeerenBetrieb, { korrekturAnhaengen, abschliessen, gleicheIdentitaet, erfassungZweiterAbschnitt, uebergangMeldungen, buchGeneration: GEN });
  const [a, b] = g.mandanten;
  it("zwei Betriebe, Zugänge je Rolle, zwei gemeinsame Codes ohne Person", () => {
    expect(g.mandanten.map((m) => m.id)).toEqual(["m-a", "m-b"]);
    expect(Object.values(DUNKEL_ZUGAENGE).filter(([pid, rolle]) => pid === null && rolle !== "betreiber").map(([, , i]) => i)).toEqual([0, 1]);
    expect(JSON.stringify(g)).not.toMatch(/@(?!example\.invalid)[a-z0-9-]+\.[a-z]/i);   // nur erfundene Adressen
  });
  it("1: Abschluss 2026-10 mit zwei Selbstfreigaben im Verlauf", () => {
    expect(a.monatsabschluss[DUNKEL_ABSCHLUSS_YM].verlauf.at(-1)).toMatchObject({ art: "abschluss", selbstfreigaben: 2 });
    expect(selbstfreigabenImMonat(a, DUNKEL_ABSCHLUSS_YM)).toBe(2);
  });
  it("2: wartende Vergabe „wartet“, alte „verfallen“ am Abnahmetag (Widerrufbuch derselben Generation)", () => {
    widerrufeSetzen(new Set(), GEN);
    try {
      expect(einzelrechtStand(b, LF_WARTET.person, "2026-11-14")).toBe("wartet");
      expect(einzelrechtStand(b, LF_VERFALLEN.person, "2026-11-14")).toBe("verfallen");
      /* W72: dritte Vergabe (pf3) wartet; Eigenkontakt und alter Zugang mit Faktor legt der Kindprozess an (e2e/dunkel-seed.mjs). */
      expect(einzelrechtStand(b, LF_FREIGABE.person, "2026-11-14")).toBe("wartet");
      expect(b.personen.filter((p) => p.rolle === "leitung")).toHaveLength(1);
    } finally { widerrufeSetzen(null, null); }
  });
  it("3: Übergang nur in Betrieb A, Tag 75, Mitteilung an beide Leitungen", () => {
    const ms = Date.parse("2026-11-14T09:00:00.000Z");
    expect([uebergangTag(a, ms), uebergangTag(b, ms)]).toEqual([75, null]);
    expect(a.nachrichten.filter((n) => n.art === UEBERGANG_ART).map((n) => n.personId).sort()).toEqual(["l1", "l3"]);
    expect((b.nachrichten || []).filter((n) => n.art === UEBERGANG_ART)).toEqual([]);
  });
  it("5: genau ein geteilter Prüffall im Abnahmemonat; der gültige zweite Abschnitt ist bestätigt", () => {
    const f = erfassungenZurPruefung(a, "2026-11");
    expect(f.map((x) => `${x.personId}|${x.datum}`)).toEqual([`a1|${GETEILT_PRUEF_TAG}`]);
    expect(f[0].erfassung.grund).toMatch(/^GETEILT_PRUEFEN/);
    expect(a.erfassung[`a1|${GETEILT_OK_TAG}`]).toMatchObject({ bestaetigt: true, zweiterAbschnitt: { start: "15:00", ende: "19:00" } });
    expect(a.pakete).toEqual(["klinik"]);
  });
});

describe("2b. W73: Raum für den Nachweis des Wirkungsbeginns", () => {
  it("deterministisch (die Spec schreibt ohne Lesen denselben Stand), ein Betrieb, eine Leitung, ohne Wirkungsbeginn und Nachweis", async () => {
    const { baueLeerenBetrieb } = await import("../server/lib/leerbetrieb.mjs");
    const { personenAngleichen } = await import("../server/lib/gestalt.mjs");
    const a = w73Bestand(baueLeerenBetrieb, personenAngleichen);
    expect(JSON.stringify(w73Bestand(baueLeerenBetrieb, personenAngleichen))).toBe(JSON.stringify(a));
    expect(a.mandanten.map((m) => m.id)).toEqual(["m-w73"]);
    expect(a.mandanten[0].personen.map((p) => [p.id, p.rolle])).toEqual([[W73_LEITUNG.person, "leitung"]]);
    expect("schichtmodellWirkungAb" in a.mandanten[0]).toBe(false);
    expect("schichtmodellWirkungNachweis" in a.mandanten[0]).toBe(false);
    expect(W73_RAUM).not.toBe("e2e-dunkel");
  });
});

describe("3. Produktion erreicht die Testumgebung nicht", () => {
  it("Produktionscode, Image, Deploy, Workflows nennen sie nicht", () => {
    const pfade = [path.join(WURZEL, "server.mjs"), path.join(WURZEL, "Dockerfile"), path.join(WURZEL, "vite.config.js"),
      ...dateien("server"), ...dateien("src"), ...dateien("deploy"), ...dateien(".github/workflows")];
    const funde = [];
    for (const p of pfade) if (existsSync(p)) { const t = readFileSync(p, "utf8"); for (const v of ["dunkel-testumgebung", "dunkel-seed", "dunkel-flaechen", "CENTRIC_E2E_DUNKEL"]) if (t.includes(v)) funde.push(`${path.relative(WURZEL, p)}: ${v}`); }
    expect(funde).toEqual([]);
    expect(lies(".dockerignore").split("\n").map((z) => z.trim())).toContain("e2e");
  });
});

describe("4. Spec und global-setup", () => {
  const code = lies("e2e/dunkel-flaechen.spec.mjs").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  it("keine gestellten Antworten; je Fläche positiv und negativ; axe bei vier Breiten, hell und dunkel", () => {
    expect(code).not.toMatch(/\.route\(|route\.fulfill|routeFromHAR|route\.abort/);
    for (const s of ['test.describe("W69-1', 'test.describe("W69-2', 'test.describe("W69-3', 'test.describe("W69-4', 'test.describe("W69-5',
      "toHaveCount(0)", "toBe(403)", "EINZELRECHT_FREIGABE_VERFALLEN", "EIGENKONTAKT_MELDUNG", "Erneuerung fällig", "axeMatrix(", '"dunkel"']) expect(code.includes(s), s).toBe(true);
    /* W72: zwei weitere Flächen (Liste der Vergaben, geöffnete Freigabeansicht) in der Betreiberkonsole. */
    expect(code.includes('test.describe("W72 Betreiberkonsole')).toBe(true);
    /* W73: Regeleditor der Zuschläge und Warnung zu den Betreibercodes. */
    for (const t of ['test.describe("W73 S6', 'test.describe("W73 P6 (3)', 'test.describe("W73 Z11']) expect(code.includes(t), t).toBe(true);
    expect(code.match(/await axeMatrix\(page/g) || []).toHaveLength(9);
  });
  it("global-setup startet die Umgebung nur lokal und räumt sie ab", () => {
    const gs = lies("e2e/global-setup.mjs");
    expect(gs).toMatch(/if \(!extern\) dunkelZu = \(await dunkelTestumgebungStarten\(/);
    expect(gs).toMatch(/if \(dunkelZu\) dunkelZu\(\)/);
    expect(gs.indexOf('if (E2E_MODUS === "echtserver") return echtserverEinrichten();')).toBeLessThan(gs.indexOf("dunkelTestumgebungStarten({"));
  });
});
