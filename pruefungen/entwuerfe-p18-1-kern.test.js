/* ==========================================================================
   P18-1 — ENTWURFSMODELL: SCHALTER UND REINER KERN (WP-23 Option C, T1 Teil 1)

   docs/acc45/P18-SCHNITT.md, Paket P18-1. Geprüft wird server/lib/entwurfsmodell.mjs:
   - Schalter: allein die Code-Konstante ENTWURFSMODELL_AN (false). Keine Umgebung,
     keine Betriebseinstellung allein, kein Kopf schaltet ein (Pflicht-Mutation
     „Schalter über Umgebung umgehbar“, Vorlage 5.4).
   - Formprüfung der drei neuen Strukturen (Vorlage 2.2), ohne Klarnamen.
   - aufgelöster Monatsplan, Inhalts-Hash, Überlagerung, Differenz (nur Person, Tag,
     vorher, nachher; keine Gründe, keine Herkunft).
   - Verhaltensneutral: Kein Modul außer dieser Datei und den P18-Tests liest den Kern;
     die Konstante steht in RELEASE-UNFERTIG.json mit Sollwert false.
   Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import {
  ENTWURFSMODELL_AN, entwurfsmodellAktiv, pruefeEntwurfsmodell, aufgeloesterMonat, planInhaltHash,
  entwurfUeberlagert, planDifferenz, ENTWURF_HERKUNFT, VEROEFFENTLICHUNG_ARTEN,
} from "../server/lib/entwurfsmodell.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const QUELLE = readFileSync(path.join(WURZEL, "server/lib/entwurfsmodell.mjs"), "utf8");

const person = (id, extra = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle: "mitarbeiter", bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
/* Schichtfolge F F S frei ab 2027-01-01; a1 hat am 03. eine Abweichung „frei“, b1 am 02. Urlaub. */
const betrieb = (extra = {}) => ({
  id: "m1", einheiten: [{ id: "e1", name: "WB" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "14:00", ende: "22:00" }],
  zyklus: { tage: ["F", "F", "S", "-"] }, anker: "2027-01-01",
  personen: [person("a1"), person("b1"), person("c1", { austritt: "2027-01-10" })],
  abweichungen: { "a1|2027-01-03": "-", "b1|2027-02-01": "S" },
  abwesenheiten: [{ personId: "b1", von: "2027-01-02", bis: "2027-01-02", art: "krank" }],
  einstellungen: {}, ...extra });

const HASH = `sha256:${"a".repeat(64)}`;
const version = (extra = {}) => ({ version: 2, inhalt: HASH, am: "2027-01-04T09:12:00Z", von: "p-a1", rolle: "planer",
  art: "veroeffentlichung", basisStand: 18, verlauf: [
    { version: 1, art: "migration", am: "2027-01-01T08:00:00Z", von: "p-a1", inhalt: HASH, geaendert: 0 },
    { version: 2, art: "veroeffentlichung", am: "2027-01-04T09:12:00Z", von: "p-a1", inhalt: HASH, geaendert: 3, empfaenger: 2 }],
  ...extra });
const zelle = (extra = {}) => ({ wert: "S", basis: "F", herkunft: "mensch", am: "2027-01-04T09:00:00Z", von: "p-a1", ...extra });

describe("P18-1 Schalter: nur die Code-Konstante", () => {
  const gemerkt = { ...process.env };
  afterEach(() => { for (const k of Object.keys(process.env)) if (!(k in gemerkt)) delete process.env[k]; Object.assign(process.env, gemerkt); });

  it("die Konstante ist true (seit 17.12.2026, Betreiberfreigabe) und steht wörtlich so im Quelltext (Gate G3 liest diese Zeile)", () => {
    expect(ENTWURFSMODELL_AN).toBe(true);
    expect(/\bENTWURFSMODELL_AN\s*=\s*([^;\n]+)/.exec(QUELLE)?.[1].trim()).toBe("true");
  });

  it("Konstante an wirkt nur mit der Marke des Betriebs: ohne aktiv = true nichts; mit dem Schalterparameter false (Notaus) wirkt auch die Marke nicht", () => {
    const m = betrieb({ einstellungen: { entwurfsmodell: { aktiv: true, am: "2027-01-01T00:00:00Z", von: "p-l1" } } });
    expect(entwurfsmodellAktiv(m)).toBe(true);
    expect(entwurfsmodellAktiv(m, false)).toBe(false);
    expect(entwurfsmodellAktiv(betrieb({ einstellungen: {} }))).toBe(false);
    expect(entwurfsmodellAktiv(betrieb({ einstellungen: { entwurfsmodell: { aktiv: false } } }))).toBe(false);
  });

  it("Pflicht-Mutation: Umgebung ändert nichts (keine Variable, kein Wert) — weder ein noch aus", () => {
    const m = betrieb({ einstellungen: { entwurfsmodell: { aktiv: true } } });
    for (const k of ["CENTRIC_ENTWURFSMODELL", "CENTRIC_ENTWURFSMODELL_AN", "ENTWURFSMODELL_AN", "CENTRIC_ENTWURF", "CENTRIC_WP23"])
      for (const w of ["true", "1", "an", "false", "0", "aus"]) { process.env[k] = w; expect(entwurfsmodellAktiv(m)).toBe(true); expect(entwurfsmodellAktiv(m, false)).toBe(false); }
    expect(QUELLE).not.toMatch(/process\.env|import\.meta\.env|globalThis|process\.argv/);
  });

  it("nur ein echtes true als Schalterwert, und nur zusammen mit aktiv === true am Betrieb", () => {
    const an = betrieb({ einstellungen: { entwurfsmodell: { aktiv: true } } });
    expect(entwurfsmodellAktiv(an, true)).toBe(true);
    expect(entwurfsmodellAktiv(an, undefined)).toBe(true);   // ohne Parameter gilt die Konstante (true)
    for (const s of ["true", 1, "1", {}, [], null, false]) expect(entwurfsmodellAktiv(an, s)).toBe(false);
    for (const a of ["true", 1, null, undefined, false]) expect(entwurfsmodellAktiv(betrieb({ einstellungen: { entwurfsmodell: { aktiv: a } } }), true)).toBe(false);
    expect(entwurfsmodellAktiv(betrieb({ einstellungen: undefined }), true)).toBe(false);
    expect(entwurfsmodellAktiv(null, true)).toBe(false);
  });

  it("RELEASE-UNFERTIG.json führt die Konstante mit Sollwert true", () => {
    const u = JSON.parse(readFileSync(path.join(WURZEL, "docs/acc45/RELEASE-UNFERTIG.json"), "utf8"));
    const k = u.funktionen.flatMap((f) => f.quelltextKonstanten || []).find((x) => x.name === "ENTWURFSMODELL_AN");
    expect(k).toEqual({ datei: "server/lib/entwurfsmodell.mjs", name: "ENTWURFSMODELL_AN", sollWert: "true" });
  });
});

describe("P18-1 verhaltensneutral: niemand liest den Kern", () => {
  const dateien = (dir) => readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? (n === "node_modules" ? [] : dateien(p)) : /\.(m?js|jsx)$/.test(n) ? [p] : [];
  });
  /* Seit P18-3 die dunkle Route, seit P18-6 die Wiederherstellung: daten.mjs (Pfad nur mit ENTWURFSMODELL_AN === true) und ihre Aktion. Jeder weitere Leser
     braucht ein eigenes Paket mit Beleg, dass er bei aus nichts ändert. */
  it("nur dunkle Route und Wiederherstellung importieren entwurfsmodell.mjs (server/, src/, server.mjs, public/)", () => {
    const leser = [...dateien(path.join(WURZEL, "server")), ...dateien(path.join(WURZEL, "src")), ...dateien(path.join(WURZEL, "public")),
      path.join(WURZEL, "server.mjs")]
      .filter((p) => !p.endsWith(path.join("server", "lib", "entwurfsmodell.mjs")))
      /* Nur echte Importe zählen (statisch oder dynamisch); ein Verweis im Kommentar (scherben.mjs seit P18-2) liest nichts. */
      .filter((p) => /(from\s*|import\s*\(\s*)["'][^"']*entwurfsmodell\.mjs["']/.test(readFileSync(p, "utf8")));
    /* P18-6: sicherungen.mjs (versionNachWiederherstellung) — wirkt nur auf Betriebe mit Version; ohne Felder unverändert (Test p18-6). */
    /* P18-9a: src/lib/sofortweg.js — ohne ENTWURFSMODELL_AN nur der bisherige Weg (Test p18-9a, dunkel). */
    /* P18-9b-2: src/lib/entwurfsweg.js — ebenso (Test p18-9a, dunkel: zelleSetzen ohne Schalter liest nichts). */
    /* P18-8a: plan-sofort.mjs (dunkle Route). P18-7: plan-entwurf.mjs (dunkle Route und PUT-Sperre, beide nur mit der Konstante). */
    /* P18-10a: sicht.mjs (entwurfLesesicht) und rechte.mjs (Antwort, Schreibsperre) — die Lesesicht nur mit der Konstante
       und der Marke (Test p18-10a); die Sperre nimmt nur die gespeicherten Felder, die ohne Schalter nie entstehen. */
    /* P18-10b: src/lib/entwurfsansicht.js — ohne ENTWURFSMODELL_AN leer (Test p18-10b, dunkel; Komponente seit 17399e55 im Monatsplan eingehängt, selbst dunkel). */
    /* Entscheidung 4: einsatz-zusagen.mjs (dunkle Route, Test p18-11). A-4: entwurfsmodell-aktivierung.mjs (dunkle Routen, Test p18-14). */
    /* P18-11 (W33): entwurfsmodell-migration.mjs (dunkle Routen Migration und Rückweg, nur mit der Konstante; Test p18-11m). */
    /* P18-12: planer-entwurfsziel.mjs — Intelligence schreibt im Monat mit Version in den Entwurf; nur mit der Konstante und der Marke (Test p18-12). */
    /* P18 Nr. 4 (W48): entwurfsmitteilung.mjs (aus zustellregeln.mjs herausgelöst) — Planmitteilungen ohne Tages- oder Veröffentlichungsbezug zurückhalten; nur mit der
       Konstante und der Marke (betriebMarkiert), ohne Schalter unverändert (Test entwuerfe-p18-nr4). */
    /* E-26: altplan-upload.mjs — Tagesplan-Entwurfsübernahme nur bei ENTWURFSMODELL_AN === true && betriebMarkiert(m),
       ohne Direkt-PUT und ohne Auto-Veröffentlichung (über plan-entwurf.mjs). */
    expect(leser.map((p) => path.relative(WURZEL, p)).sort()).toEqual(["server/funktionen/altplan-upload.mjs", "server/funktionen/daten.mjs", "server/lib/einsatz-zusagen.mjs",
      "server/lib/entwurfsmitteilung.mjs", "server/lib/entwurfsmodell-aktivierung.mjs", "server/lib/entwurfsmodell-migration.mjs", "server/lib/plan-entwurf.mjs",
      "server/lib/plan-sofort.mjs", "server/lib/plan-veroeffentlichen.mjs", "server/lib/planer-entwurfsziel.mjs", "server/lib/rechte.mjs", "server/lib/sicherungen.mjs",
      "server/lib/sicht.mjs", "src/lib/entwurfsansicht.js", "src/lib/entwurfsweg.js", "src/lib/sofortweg.js"]);
  });
});

describe("P18-1 Formprüfung (Vorlage 2.2)", () => {
  it("leere oder fehlende Strukturen sind in Ordnung", () => {
    expect(pruefeEntwurfsmodell(betrieb())).toBeNull();
    expect(pruefeEntwurfsmodell(betrieb({ veroeffentlichung: {}, entwuerfe: {}, entwurfAbweichungen: {} }))).toBeNull();
  });

  it("eine gültige Version, ein Entwurf und Entwurfszellen", () => {
    const m = betrieb({ veroeffentlichung: { "2027-01": version() },
      entwuerfe: { "2027-01": { status: "offen", basisVersion: 2, entwurf: HASH, geaendertAm: "2027-01-05T10:00:00Z", zurPruefung: null } },
      entwurfAbweichungen: { "a1|2027-01-12": zelle(), "c1|2027-01-09": zelle({ wert: null, basis: "-", herkunft: "centric-verbessern" }) } });
    expect(pruefeEntwurfsmodell(m)).toBeNull();
  });

  it("Arten und Herkunft sind abschließend", () => {
    expect([...VEROEFFENTLICHUNG_ARTEN].sort()).toEqual(["migration", "sofortaenderung", "veroeffentlichung", "wiederherstellung"]);
    /* P18-6 b (Koordinator E-1): zurückgespielte Plandaten mit sperrendem Befund kommen als Entwurf mit Herkunft wiederherstellung. */
    expect([...ENTWURF_HERKUNFT].sort()).toEqual(["centric-verbessern", "centric-vorschlag", "mensch", "wiederherstellung"]);
  });

  it.each([
    ["Monatsschlüssel", { veroeffentlichung: { "2027-1": version() } }],
    ["Version 0", { veroeffentlichung: { "2027-01": version({ version: 0 }) } }],
    ["Inhalt ohne sha256", { veroeffentlichung: { "2027-01": version({ inhalt: "abc" }) } }],
    ["unbekannte Art", { veroeffentlichung: { "2027-01": version({ art: "automatisch" }) } }],
    ["Klarname in von", { veroeffentlichung: { "2027-01": version({ von: "Lea Leitung" }) } }],
    ["Klarname im Verlauf", { veroeffentlichung: { "2027-01": version({ verlauf: [{ ...version().verlauf[0] }, { ...version().verlauf[1], von: "Lea Leitung" }] }) } }],
    ["Verlauf endet nicht bei der Version", { veroeffentlichung: { "2027-01": version({ version: 3 }) } }],
    ["Verlauf nicht aufsteigend", { veroeffentlichung: { "2027-01": version({ verlauf: [version().verlauf[1], version().verlauf[0]] }) } }],
    ["unbekanntes Feld", { veroeffentlichung: { "2027-01": version({ name: "Lea" }) } }],
    ["Entwurf ohne Basis", { entwuerfe: { "2027-01": { status: "offen", entwurf: HASH, geaendertAm: "2027-01-05T10:00:00Z", zurPruefung: null } } }],
    ["Entwurfsstatus", { entwuerfe: { "2027-01": { status: "fertig", basisVersion: 1, entwurf: HASH, geaendertAm: "2027-01-05T10:00:00Z", zurPruefung: null } } }],
    ["Zellschlüssel ohne Tag", { entwurfAbweichungen: { "a1|2027-01": zelle() } }],
    ["Zellschlüssel mit ungültigem Tag", { entwurfAbweichungen: { "a1|2027-02-30": zelle() } }],
    ["Zelle ohne Basis", { entwurfAbweichungen: { "a1|2027-01-12": { wert: "S", herkunft: "mensch", am: "x", von: "p-a1" } } }],
    ["Zelle mit unbekannter Herkunft", { entwurfAbweichungen: { "a1|2027-01-12": zelle({ herkunft: "ki" }) } }],
    ["Zelle mit Grund", { entwurfAbweichungen: { "a1|2027-01-12": zelle({ grund: "krank" }) } }],
    ["Zelle mit Klarname", { entwurfAbweichungen: { "a1|2027-01-12": zelle({ von: "Lea Leitung" }) } }],
    ["Zellwert keine Zeichenkette", { entwurfAbweichungen: { "a1|2027-01-12": zelle({ wert: 3 }) } }],
    ["Struktur als Liste", { entwurfAbweichungen: [] }],
  ])("weist ab: %s", (_n, extra) => {
    expect(pruefeEntwurfsmodell(betrieb(extra))).toEqual(expect.any(String));
  });

  it("Mengengrenze: höchstens Personen × 31 × 13 Entwurfszellen", () => {
    const viele = {};
    for (let i = 0; i < 3 * 31 * 13 + 1; i++) viele[`x${i}|2027-01-01`] = zelle();
    expect(pruefeEntwurfsmodell(betrieb({ entwurfAbweichungen: viele }))).toMatch(/höchstens/);
  });
});

describe("P18-1 aufgelöster Monat und Inhalts-Hash", () => {
  it("je Person und Tag im Dienst: Dienst oder frei; Abwesenheiten gehören nicht zum Inhalt", () => {
    const a = aufgeloesterMonat(betrieb(), "2027-01");
    expect(a["a1|2027-01-01"]).toBe("F");
    expect(a["a1|2027-01-03"]).toBe("-");          // Abweichung frei
    expect(a["a1|2027-01-04"]).toBe("-");          // Schichtfolge frei
    expect(a["b1|2027-01-02"]).toBe("F");          // krank: der veröffentlichte Dienst bleibt F
    expect(a["c1|2027-01-10"]).toBe("F");          // Folge F F S frei: der 10. ist F
    expect(a["a1|2027-01-07"]).toBe("S");
    expect("c1|2027-01-11" in a).toBe(false);      // nach Austritt nicht im Dienst
    expect(Object.keys(a).filter((k) => k.startsWith("a1|"))).toHaveLength(31);
    expect(JSON.stringify(a)).not.toMatch(/krank|urlaub/);
  });

  it("ignoriert sichtEntwuerfe (der Server rechnet immer auf dem vollen Stand)", () => {
    const m = betrieb({ sichtEntwuerfe: { heute: "2026-12-01" }, einstellungen: { planFreigabePflicht: true } });
    expect(aufgeloesterMonat(m, "2027-01")["a1|2027-01-01"]).toBe("F");
  });

  it("verändert die Eingabe nicht", () => {
    const m = betrieb(); const vorher = JSON.stringify(m);
    aufgeloesterMonat(m, "2027-01"); planInhaltHash(aufgeloesterMonat(m, "2027-01"));
    expect(JSON.stringify(m)).toBe(vorher);
  });

  it("Hash: gleich bei gleicher Bedeutung (Reihenfolge egal), anders bei einer Zelle", () => {
    const a = aufgeloesterMonat(betrieb(), "2027-01");
    const umgedreht = Object.fromEntries(Object.entries(a).reverse());
    expect(planInhaltHash(a)).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(planInhaltHash(umgedreht)).toBe(planInhaltHash(a));
    expect(planInhaltHash({ ...a, "a1|2027-01-01": "S" })).not.toBe(planInhaltHash(a));
    const krankOhne = aufgeloesterMonat(betrieb({ abwesenheiten: [] }), "2027-01");
    expect(planInhaltHash(krankOhne)).toBe(planInhaltHash(a));
  });

  it("ungültiger Monat: leer und fail-closed", () => {
    expect(aufgeloesterMonat(betrieb(), "2027-13")).toEqual({});
    expect(aufgeloesterMonat(null, "2027-01")).toEqual({});
  });
});

describe("P18-1 Überlagerung", () => {
  it("veröffentlicht ⊕ Entwurf, nur für den Monat; null hebt die Abweichung auf", () => {
    const m = betrieb({ entwurfAbweichungen: {
      "a1|2027-01-01": zelle({ wert: "S" }), "a1|2027-01-03": zelle({ wert: null, basis: "-" }),
      "b1|2027-02-01": zelle({ wert: "-", basis: "S" }) } });
    const e = entwurfUeberlagert(m, "2027-01");
    expect(e.abweichungen["a1|2027-01-01"]).toBe("S");
    expect("a1|2027-01-03" in e.abweichungen).toBe(false);
    expect(e.abweichungen["b1|2027-02-01"]).toBe("S");     // anderer Monat unberührt
    expect(m.abweichungen["a1|2027-01-03"]).toBe("-");     // Eingabe unverändert
    expect(aufgeloesterMonat(e, "2027-01")["a1|2027-01-03"]).toBe("S");  // Schichtfolge greift wieder
  });
});

describe("P18-1 Differenz (Grundlage für Mitteilung und Prüfung)", () => {
  const vorher = { "a1|2027-01-05": "F", "a1|2027-01-06": "F", "b1|2027-01-05": "S", "c1|2027-01-05": "F" };
  const nachher = { "a1|2027-01-05": "S", "a1|2027-01-06": "F", "b1|2027-01-05": "S", "d1|2027-01-05": "F" };

  it("nur geänderte Zellen, sortiert, mit genau vier Feldern", () => {
    const d = planDifferenz(vorher, nachher);
    expect(d).toEqual([
      { person: "a1", tag: "2027-01-05", vorher: "F", nachher: "S" },
      { person: "c1", tag: "2027-01-05", vorher: "F", nachher: null },
      { person: "d1", tag: "2027-01-05", vorher: null, nachher: "F" },
    ]);
    for (const z of d) expect(Object.keys(z).sort()).toEqual(["nachher", "person", "tag", "vorher"]);
  });

  it("nachTag: nur Tage danach (der laufende Tag zählt nicht)", () => {
    expect(planDifferenz({ "a1|2027-01-05": "F", "a1|2027-01-06": "F" }, { "a1|2027-01-05": "S", "a1|2027-01-06": "S" }, { nachTag: "2027-01-05" }))
      .toEqual([{ person: "a1", tag: "2027-01-06", vorher: "F", nachher: "S" }]);
  });

  it("trägt keine Gründe, keine Herkunft, keine Namen weiter, auch wenn die Eingabe welche hätte", () => {
    const d = planDifferenz({ "a1|2027-01-05": "F" }, { "a1|2027-01-05": { wert: "S", grund: "krank", herkunft: "centric-verbessern" } });
    expect(d).toEqual([{ person: "a1", tag: "2027-01-05", vorher: "F", nachher: null }]);
    expect(JSON.stringify(d)).not.toMatch(/krank|centric|grund|herkunft/);
  });
});
