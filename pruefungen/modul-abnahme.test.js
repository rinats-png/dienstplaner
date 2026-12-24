/* WP-19.13 (Teil): Abnahmematrix der zwoelf Branchenmodule, Server-Seite.
   Rechnet je Modul, Feld und Rolle (pruefungen/hilfen/modulabnahme.mjs) und prueft:
     (a) Echte Registry (seit der Betreiberentscheidung 2026-12-02 „vorlaeufig“ mit Abnahme): Schreiben wie im Pruefmodus,
         je Rolle begrenzt (R-9); die Zeilen „schreiben-geplant“ der Testhilfe rechnen mit der echten Registry und heissen aus
         Altlast so. Der Status „geplant“ bleibt als fail-closed-Pfad ueber eine Fixture-Liste (Registerwache
         server/lib/modul-altwege.mjs, auch die fuenf aelteren Module) geprueft: nichts gespeichert, keine Rolle.
     (b) Pruefmodus (Registry nur in der Testhilfe „vorlaeufig“): genau die dokumentierte vorlaeufige Rechtematrix
         (wp19-offene-fragen-agent.md R-1 bis R-4, R-8), wo offen: das strengste heutige Verhalten.
     (c) Lesen je Rolle (R-3), kein Leck in einen anderen Betrieb, Betreiber ohne Moduldaten.
     (d) Die Tabelle in docs/acc45/WP-19-MODULABNAHME.md ist genau diese Rechnung (kein Abweichen). Neu erzeugen:
         MODULABNAHME_SCHREIBEN=1 npx vitest run pruefungen/modul-abnahme.test.js pruefungen/modul-abnahme-oberflaeche.test.js
   Die Registry in server/lib/branchenmodule.mjs wird nie veraendert. Aufruf: npm run pruefung:modulabnahme */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { BRANCHENMODULE, pruefeModulStatus } from "../server/lib/branchenmodule.mjs";
import { MODUL_OBERFLAECHEN } from "../src/module/index.js";
import { berechneMatrix, matrixMarkdown, zugriffMarkdown, ROLLEN, FELDER, PRUEF_LISTE, blockPruefen, blockLesen } from "./hilfen/modulabnahme.mjs";
import { branchenbestand, schreibeAls } from "./hilfen/branchenbetrieb.mjs";

const zeilen = berechneMatrix();
const zeile = (feld, art) => zeilen.find((x) => x.feld === feld && x.art === art);
const zelle = (feld, art, k) => zeile(feld, art).zellen[k];
const doc = () => readFileSync(new URL("../docs/acc45/WP-19-MODULABNAHME.md", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const lies = (n) => readFileSync(new URL(`../docs/acc45/${n}`, import.meta.url), "utf8");

const IDS = ["posten", "wachbuch", "objektbericht", "bereichsplan", "pflegequal", "bereitschaftsdienst", "geteilterdienst", "funktionsdienst", "rotation",
  "anlagen", "maschinenqual", "kontimodelle", "tourenplan", "lagerwellen", "revierkontrolle", "wechselschicht"];
const BE12_Z3_IDS = new Set(["tourenplan", "lagerwellen", "revierkontrolle", "wechselschicht"]);
const DEMO_GESPERRTE_FELDER = new Set(["touren", "tourenPlan", "reviere", "revierPlan", "wechselgruppen", "wechselPlan"]);
const OHNE_WIRKUNG = ["wirkungslos", "abgewiesen"];

/* Fixture „geplant“: dieselbe Registry mit Status „geplant“, alle Pakete gebucht, alle Schalter und Bestätigungen im Betrieb an —
   der echte Schreibweg (zusammenfuehren, liste) muss dennoch jedes Modulfeld abweisen (fail-closed, R-9). */
const GEPLANT = BRANCHENMODULE.map((x) => ({ ...x, status: "geplant" }));
const kopie = (x) => JSON.parse(JSON.stringify(x));
function schreibenGeplant(f, k) {
  const r = ROLLEN.find((x) => x.k === k);
  const schalter = Object.fromEntries(BRANCHENMODULE.map((x) => [x.id, { an: true, ...(x.mitbestimmung
    ? { mitbestimmung: { grundlage: "BV (synthetisch)", bestaetigtAm: "2026-11-01T00:00:00.000Z", bestaetigtVon: "l1" } } : {}) }]));
  const g = branchenbestand({ pakete: ["sicherheit", "pflege", "klinik", "industrie", "ambulante_pflege", "logistik", "werk_objektschutz", "komplexe_wechselschicht"], branchenmodule: schalter });
  g.mandanten[0].einheiten = [{ id: "e1", versatzTage: 0 }, { id: "e2", versatzTage: 0 }];
  f.vorab(g.mandanten[0], r);
  const wert = f.wert(r, g.mandanten[0]);
  const res = schreibeAls(g, k, (m) => { m[f.feld] = kopie(wert); }, { liste: GEPLANT });
  if (res.verweigert || res.grund) return "abgewiesen";
  return JSON.stringify(res.mandanten[0][f.feld]) === JSON.stringify(wert) ? "gespeichert" : "wirkungslos";
}

describe("Umfang und Status: alle zwölf „vorlaeufig“ mit Abnahme; wirksam nur je Betrieb", () => {
  it("die zwölf Module der Registry sind genau die der Matrix; alle „vorlaeufig“ mit Abnahme 2026-12-02 (Status ändert nur der Betreiber, G8)", () => {
    expect(BRANCHENMODULE.map((x) => x.id)).toEqual(IDS);
    for (const x of BRANCHENMODULE) {
      expect(x.status, x.id).toBe("vorlaeufig");
      expect(x.abnahme?.datum, x.id).toBe(BE12_Z3_IDS.has(x.id) ? "2026-12-24" : "2026-12-02");
      expect(x.abnahme?.nachweis.trim().length, x.id).toBeGreaterThan(0);
    }
    expect(pruefeModulStatus()).toEqual([]);
    expect(pruefeModulStatus(GEPLANT)).toEqual([]);                  // „geplant“ braucht keine Abnahme
    expect(new Set(FELDER.map((f) => f.modul))).toEqual(new Set(IDS));
    expect(new Set(MODUL_OBERFLAECHEN.map((o) => o.modul))).toEqual(new Set(IDS));
  });
  it("der Prüfmodus ist eine Kopie der Testhilfe: alle „vorlaeufig“, die Registry selbst bleibt eingefroren und unverändert", () => {
    expect(PRUEF_LISTE.every((x) => x.status === "vorlaeufig")).toBe(true);
    expect(PRUEF_LISTE).not.toBe(BRANCHENMODULE);
    expect(BRANCHENMODULE.every((x) => x.status === "vorlaeufig")).toBe(true);
    expect(Object.isFrozen(BRANCHENMODULE)).toBe(true);
  });
  it("die Matrix deckt jedes Betriebsfeld der Module und alle zehn Rollenspalten ab", () => {
    const felder = new Set(BRANCHENMODULE.flatMap((x) => x.datenfelder));
    for (const f of felder) expect(zeilen.some((z) => z.feld === f), `Feld ${f}`).toBe(true);
    expect(ROLLEN.map((r) => r.k)).toEqual(["LT", "PL", "SV", "MA", "BR", "KD", "BT", "DL", "DP", "AB"]);
    for (const z of zeilen) expect(Object.keys(z.zellen)).toEqual(ROLLEN.map((r) => r.k));
    expect(zeilen.length).toBe(FELDER.filter((f) => f.feld).length * 3 + 1);
  });
});

describe("(a) Echte Registry „vorlaeufig“: Schreiben wie im Prüfmodus, je Rolle begrenzt (R-9); Fixture „geplant“: geschlossen", () => {
  const echt = zeilen.filter((z) => z.art === "schreiben-geplant");       // Zeilenart der Testhilfe: echte Registry
  it("registergesteuerte Module (alle mit Betriebsfeld): die echte Registry schreibt genau wie der Prüfmodus — die Leitung speichert überall", () => {
    expect(echt.every((x) => x.register), "jede Zeile fragt das Register").toBe(true);
    for (const z of echt) expect(z.zellen, `${z.feld} echte Registry = Prüfmodus`).toEqual(zeile(z.feld, "schreiben-pruef").zellen);
    for (const feld of ["bereitschaftStufen", "bereitschaft", "funktionsbereiche", "funktionsPlan", "rotationen", "pflegeNiveaus", "wachbuch",
      "touren", "tourenPlan", "lagerbereiche", "wellenPlan", "reviere", "revierPlan", "wechselgruppen", "wechselPlan"])
      expect(zelle(feld, "schreiben-geplant", "LT")).toBe("gespeichert");
  });
  it("Fixture „geplant“: kein Modulfeld wird gespeichert — keine Rolle, auch nicht Leitung, Kundenrolle oder Planung, obwohl Paket, Schalter und Bestätigung stehen", () => {
    for (const f of FELDER.filter((x) => x.feld))
      for (const k of ["LT", "PL", "SV", "KD"]) expect(schreibenGeplant(f, k), `geplant ${f.feld} ${k}`).toBe("abgewiesen");
  });
  it("Befund B1 (behoben): die fünf älteren Module (Posten, Bereichsplan, geteilte Dienste, Anlagen, Maschinenqualifikation) fragen das Register — "
    + "echte Registry: Leitung, Planung, Kundenrolle und Demo speichern, die Schichtverantwortung nur im Bereichsplan; Fixture „geplant“: keine Rolle", () => {
    const betroffen = ["objekte", "postenPlan", "bereichsPlan", "dienstarten", "betriebsmittel", "kompetenzen"];
    for (const feld of betroffen) {
      for (const k of ["LT", "PL", "KD", "DL", "DP"]) expect(zelle(feld, "schreiben-geplant", k), `B1 ${feld} ${k}`).toBe("gespeichert");
      expect(zelle(feld, "schreiben-geplant", "SV"), `B1 ${feld} SV`).toBe(feld === "bereichsPlan" ? "gespeichert" : "abgewiesen");
      for (const k of ["MA", "BR", "BT", "AB"]) expect(OHNE_WIRKUNG, `B1 ${feld} ${k}`).toContain(zelle(feld, "schreiben-geplant", k));
      expect(zeile(feld, "schreiben-geplant").register, feld).toBe(true);
      /* Das Register wirkt: dieselbe Frage mit „geplant“ (Fixture) weist jede Rolle ab. */
      const f = FELDER.find((x) => x.feld === feld);
      for (const k of ["LT", "PL", "SV", "KD"]) expect(schreibenGeplant(f, k), `B1 geplant ${feld} ${k}`).toBe("abgewiesen");
    }
  });
  it("Rollen ohne Schreibrecht und fremde Betriebe speichern nirgends (auch bei den älteren Modulen)", () => {
    for (const z of echt) for (const k of ["MA", "BR", "BT", "AB"]) expect(OHNE_WIRKUNG, `${z.feld} ${k}`).toContain(z.zellen[k]);
  });
});

describe("(b) Prüfmodus: die dokumentierte vorläufige Rechtematrix (R-1, R-2, R-4, R-8)", () => {
  const P = "schreiben-pruef";
  it("R-1: Bereitschaft und Funktionsplan schreiben Planung und Leitung (und Kundenrolle, Demo); Stufen, Bereiche, Niveaus, Rotationen nur die Organisationsleitung (org.edit)", () => {
    for (const feld of ["bereitschaft", "funktionsPlan", "tourenPlan", "wellenPlan", "revierPlan", "wechselPlan"]) for (const k of ["LT", "PL", "KD", "DL", "DP"])
      expect(zelle(feld, P, k), `${feld} ${k}`).toBe((k === "DL" || k === "DP") && DEMO_GESPERRTE_FELDER.has(feld) ? "abgewiesen" : "gespeichert");
    for (const feld of ["bereitschaftStufen", "funktionsbereiche", "pflegeNiveaus", "rotationen", "touren", "lagerbereiche", "reviere", "wechselgruppen"]) {
      for (const k of ["LT", "KD", "DL"]) expect(zelle(feld, P, k), `${feld} ${k}`).toBe(k === "DL" && DEMO_GESPERRTE_FELDER.has(feld) ? "abgewiesen" : "gespeichert");
      for (const k of ["PL", "DP"]) expect(zelle(feld, P, k), `${feld} ${k}`).toBe("abgewiesen");
    }
  });
  it("R-1/R-2: Schichtverantwortung, Beschäftigte, Betriebsrat, Betreiber und fremde Betriebe schreiben kein Modul mit Register (Ausnahme B2 b: Bereichsplan der Schichtverantwortung)", () => {
    const sv = (z, k) => k === "SV" && z.feld === "bereichsPlan";
    for (const z of zeilen.filter((x) => x.art === P && x.register))
      for (const k of ["SV", "MA", "BR", "BT", "AB"]) if (!sv(z, k)) expect(z.zellen[k], `${z.feld} ${k}`).not.toBe("gespeichert");
    for (const z of zeilen.filter((x) => x.art === P && x.register))
      for (const k of ["SV", "BR", "AB"]) if (!sv(z, k)) expect(z.zellen[k], `${z.feld} ${k}`).toBe("abgewiesen");
  });
  it("R-2: Wachbuch — Planung und Leitung tragen nur ein, wenn sie am Tag auf einem Posten des Objekts stehen; ohne Mitbestätigung (G6) nichts", () => {
    for (const k of ["LT", "PL", "KD", "DL", "DP"]) expect(zelle("wachbuch", P, k), k).toBe("gespeichert");
    for (const k of ROLLEN.map((r) => r.k)) expect(zelle("wachbuch", "schreiben-pruef-ohne-bestaetigung", k), `ohne Bestätigung ${k}`).not.toBe("gespeichert");
    for (const k of ["LT", "PL", "KD", "DL", "DP", "SV", "BR", "AB"]) expect(zelle("wachbuch", "schreiben-pruef-ohne-bestaetigung", k), k).toBe("abgewiesen");
  });
  it("R-4/R-12: die Kundenrolle verhält sich in jeder Zeile wie die Leitung; Demo-Konten wie ihre Rolle (BE-12 Z3 Module weisen Demo beim Schreiben streng ab)", () => {
    for (const z of zeilen) {
      expect(z.zellen.KD, `KD ${z.feld} ${z.art}`).toBe(z.zellen.LT);
      const demoGesperrt = z.art.startsWith("schreiben") && DEMO_GESPERRTE_FELDER.has(z.feld);
      expect(z.zellen.DL, `DL ${z.feld} ${z.art}`).toBe(demoGesperrt ? "abgewiesen" : z.zellen.LT);
      expect(z.zellen.DP, `DP ${z.feld} ${z.art}`).toBe(demoGesperrt ? "abgewiesen" : z.zellen.PL);
    }
  });
  it("R-8: ein anderer Betrieb schreibt nichts in den Betrieb 0 (jede Zeile abgewiesen)", () => {
    for (const z of zeilen.filter((x) => x.art.startsWith("schreiben"))) expect(z.zellen.AB, `${z.feld} ${z.art}`).toBe("abgewiesen");
  });
  it("Schichtverantwortung im Bereichsplan: nur eigene Einheit (dokumentierter Weg bereichsPlanSchicht, B2) — im Prüfmodus und mit der echten Registry gespeichert, bei „geplant“ (Fixture) abgewiesen (B1 behoben)", () => {
    expect(zelle("bereichsPlan", P, "SV")).toBe("gespeichert");
    expect(zelle("bereichsPlan", "schreiben-geplant", "SV")).toBe("gespeichert");
    expect(schreibenGeplant(FELDER.find((x) => x.feld === "bereichsPlan"), "SV")).toBe("abgewiesen");
  });
});

describe("(c) Lesen je Rolle (R-3, R-8) und Betreiber", () => {
  const L = "lesen";
  it("Wachbuch: Beschäftigte nur Selbstverfasstes, Schichtverantwortung nur die eigene Einheit, Betriebsrat nichts, Leitung/Planung/Kundenrolle alles (R-3, R-4)", () => {
    expect(zeile("wachbuch", L).zellen).toMatchObject({ LT: "alles", PL: "alles", KD: "alles", SV: "teilweise 2/3", MA: "teilweise 1/3", BR: "nichts", BT: "nichts" });
  });
  it("Bereitschaft und Rotation: Beschäftigte und Schichtverantwortung nur die eigene Person (R-3)", () => {
    expect(zeile("bereitschaft", L).zellen).toMatchObject({ SV: "teilweise 1/4", MA: "teilweise 1/4", BR: "nichts", LT: "alles", PL: "alles" });
    expect(zeile("rotationen", L).zellen).toMatchObject({ SV: "teilweise 1/3", MA: "teilweise 1/3", BR: "nichts", LT: "alles", PL: "alles" });
  });
  it("Sachfelder (Stufen, Funktionsbereiche, Niveaus): nur Planung und Leitung (R-3, offen)", () => {
    for (const feld of ["bereitschaftStufen", "funktionsbereiche", "pflegeNiveaus"])
      expect(zeile(feld, L).zellen, feld).toMatchObject({ LT: "alles", PL: "alles", KD: "alles", SV: "nichts", MA: "nichts", BR: "nichts", BT: "nichts" });
  });
  it("Posten- und Bereichsplan: Beschäftigte nur die eigene Einteilung, Schichtverantwortung ihr Bereich, Betriebsrat nichts", () => {
    expect(zeile("postenPlan", L).zellen).toMatchObject({ MA: "teilweise 1/3", BR: "nichts", LT: "alles" });
    expect(zeile("bereichsPlan", L).zellen).toMatchObject({ SV: "teilweise 2/3", MA: "teilweise 1/3", BR: "nichts", LT: "alles" });
    expect(zeile("funktionsPlan", L).zellen).toMatchObject({ SV: "teilweise 2/3", MA: "teilweise 1/3", BR: "nichts" });
  });
  it("Betrieb 0 ist für einen anderen Betrieb unsichtbar, in jeder Zeile (kein LECK)", () => {
    for (const z of zeilen.filter((x) => x.art === L)) expect(z.zellen.AB, z.feld).toBe("nichts");
    for (const z of zeilen) for (const k of Object.keys(z.zellen)) expect(z.zellen[k], `${z.feld} ${z.art} ${k}`).not.toBe("LECK");
  });
  it("Betreiber: keine Moduldaten des Betriebs (nur Betriebskonfiguration: Dienstarten); Beobachtung: Betriebsrat sieht Dienstarten und Kompetenzen (staff.view, offen M3)", () => {
    for (const z of zeilen.filter((x) => x.art === L && x.feld !== "dienstarten")) expect(z.zellen.BT, z.feld).toBe("nichts");
    expect(zelle("dienstarten", L, "BT")).toBe("alles");
    expect(zelle("kompetenzen", L, "BR")).toBe("alles");
  });
});

describe("Verweise auf offene Fragen sind belegt, nicht erfunden", () => {
  it("jede Kennung (R-x, FN-xx, Matrixfrage) steht in den WP-19-Dokumenten", () => {
    const quellen = ["wp19-offene-fragen-agent.md", "WP19-MODULPLAN.md", "WP19-OFFENE-FACHNACHWEISE.md"].map(lies).join("\n");
    const tokens = new Set(FELDER.flatMap((f) => f.offen));
    expect(tokens.size).toBeGreaterThan(30);
    for (const t of tokens) expect(new RegExp(`(^|[^A-Za-z0-9-])${t}($|[^A-Za-z0-9-])`).test(quellen), t).toBe(true);
  });
});

describe("(d) Das Dokument ist die Rechnung (kein Abweichen)", () => {
  it("Server-Matrix: Tabelle in docs/acc45/WP-19-MODULABNAHME.md gleich der berechneten", () => {
    const soll = matrixMarkdown(zeilen);
    expect(blockPruefen("MATRIX-SERVER", soll)).toBe(soll);
  });
  it("Zugriffsstufen der Ansichten (Objektbericht, Wachbuch): Tabelle gleich der Funktionen der Oberfläche", () => {
    const soll = zugriffMarkdown();
    expect(blockPruefen("MATRIX-ZUGRIFF", soll)).toBe(soll);
  });
  it("Befunde und Grenzen der Prüfung stehen im Dokument (B1, B2, B3; nicht geprüft)", () => {
    const d = doc();
    for (const t of ["Befund B1", "Befund B2", "Befund B3", "Befund B4", "Befund B5", "Nicht geprüft", "geplant", "G8", "E-22"]) expect(d, t).toContain(t);
    expect(d).toContain("**Befund B1 (Rechte/Aktivität, kein Datenleck, behoben, dieser PR).**");
    expect(d).toContain("modul-altwege.mjs");
    expect(blockLesen("MATRIX-UI")).toBeTruthy();
  });
});
