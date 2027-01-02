/* W68 — Auslieferungsbereitschaft, Teil Schalter (gebündeltes Deploy nach E-8, live 5a1dca7b).
   1. Jeder CENTRIC_-Name in server/, server.mjs und src/ steht in docs/acc45/RELEASE-SCHALTER.json (fail-closed, wie G3).
   2. Die seit 5a1dca7b neuen Namen (festgehalten, siehe docs/acc45/AUSLIEFERUNG-2026-12-04.md) sind als schalter-aus
      klassifiziert und wirken nur bei genau „true“ — unbelegt, „1“, „TRUE“, „ true“, „ja“: aus.
   3. Alle Getter der Form …An() in server/lib/schalter.mjs liefern ohne jede CENTRIC_-Variable false.
   4. Kein Schalter der Klasse schalter-aus steht in den Vorlagen der Auslieferung (deploy/compose.yml, Dockerfile,
      .env.example unkommentiert) auf einem Wert, der ihn einschaltet. */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const REGISTER = JSON.parse(readFileSync(path.join(WURZEL, "docs/acc45/RELEASE-SCHALTER.json"), "utf8")).variablen;

/** Seit live 5a1dca7b neu im Code (git log 5a1dca7b..w68/auslieferung, W68 Teil 1). */
const NEU_SEIT_LIVE = Object.freeze(["CENTRIC_LOHN_FREIGABE_PERSON", "CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG",
  /* W71 P6 (1): Freigabe der Planwirkung je Betrieb — eine Liste, kein true/false; Vorgabe leer = kein Betrieb (Test unten). */
  "CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE"]);

function dateien(ordner, aus = []) {
  for (const n of readdirSync(ordner)) {
    const p = path.join(ordner, n);
    if (statSync(p).isDirectory()) dateien(p, aus);
    else if (/\.(mjs|js|jsx)$/.test(n)) aus.push(p);
  }
  return aus;
}
const NAMEN_IM_CODE = new Set();
for (const d of [...dateien(path.join(WURZEL, "server")), path.join(WURZEL, "server.mjs"), ...dateien(path.join(WURZEL, "src"))])
  for (const m of readFileSync(d, "utf8").matchAll(/(?<![A-Za-z0-9_])CENTRIC_[A-Z0-9_]+/g)) NAMEN_IM_CODE.add(m[0]);

/** Alle CENTRIC_-Variablen aus der Umgebung nehmen; nachher zurücklegen. */
let gesichert = {};
beforeEach(() => {
  gesichert = {};
  for (const k of Object.keys(process.env)) if (k.startsWith("CENTRIC_")) { gesichert[k] = process.env[k]; delete process.env[k]; }
});
afterEach(() => {
  for (const k of Object.keys(process.env)) if (k.startsWith("CENTRIC_")) delete process.env[k];
  Object.assign(process.env, gesichert);
});

describe("W68 Schalter der Auslieferung", () => {
  it("jeder CENTRIC_-Name im Code ist klassifiziert", () => {
    expect(NAMEN_IM_CODE.size).toBeGreaterThan(50);
    const fehlend = [...NAMEN_IM_CODE].filter((n) => !Object.prototype.hasOwnProperty.call(REGISTER, n)).sort();
    expect(fehlend).toEqual([]);
  });

  it("FB1-03: CENTRIC_AUSFALLKETTE_AN (schalter-aus, Default false) und CENTRIC_AUSFALLKETTE_TAKT_MS (konfiguration) sind klassifiziert", async () => {
    expect(REGISTER.CENTRIC_AUSFALLKETTE_AN?.klasse).toBe("schalter-aus");
    expect(REGISTER.CENTRIC_AUSFALLKETTE_TAKT_MS?.klasse).toBe("konfiguration");
    expect(REGISTER.CENTRIC_AUSFALLKETTE_AN?.quelle).toContain("AUSFALLKETTE_AN");
    expect(REGISTER.CENTRIC_AUSFALLKETTE_TAKT_MS?.quelle).toContain("AUSFALLKETTE_TAKT_MS");
    const { AUSFALLKETTE_AN } = await import("../server/lib/ausfallkette.mjs");
    expect(AUSFALLKETTE_AN).toBe(false);
  });

  it("die seit live neuen Namen stehen im Code und sind schalter-aus", () => {
    for (const n of NEU_SEIT_LIVE) {
      expect(NAMEN_IM_CODE.has(n), n).toBe(true);
      expect(REGISTER[n] && REGISTER[n].klasse, n).toBe("schalter-aus");
    }
  });

  it("CENTRIC_LOHN_FREIGABE_PERSON wirkt nur bei genau „true“", async () => {
    const { lohnfreigabePersonAn } = await import("../server/lib/schalter.mjs");
    expect(lohnfreigabePersonAn()).toBe(false);
    for (const w of ["", "1", "TRUE", "True", " true", "true ", "ja", "an", "yes"]) {
      process.env.CENTRIC_LOHN_FREIGABE_PERSON = w;
      expect(lohnfreigabePersonAn(), JSON.stringify(w)).toBe(false);
    }
    process.env.CENTRIC_LOHN_FREIGABE_PERSON = "true";
    expect(lohnfreigabePersonAn()).toBe(true);
  });

  it("CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG wirkt nur bei genau „true“", async () => {
    const { kontowiederherstellungVertretungSchalter } = await import("../server/lib/schalter.mjs");
    expect(kontowiederherstellungVertretungSchalter({})).toBe(false);
    for (const w of ["", "1", "TRUE", " true", "ja", "an"])
      expect(kontowiederherstellungVertretungSchalter({ CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG: w }), JSON.stringify(w)).toBe(false);
    expect(kontowiederherstellungVertretungSchalter({ CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG: "true" })).toBe(true);
  });

  it("CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE: leer, unbelegt oder ungültig heißt kein Betrieb (fail-closed)", async () => {
    const S = await import("../server/lib/schalter.mjs");
    const SP = await import("../server/lib/schichtmodell-sperre.mjs");
    const m = { id: "b1", schichtmodellWirkungAb: "2027-02-01" };
    for (const w of [undefined, "", " ", "true", "1", "*", "raum-a/*=2027-02-01", "raum-a/b1", "raum-a/b1=2027-02-15", "raum-a/b1=2026-12-01",
      "raum-a/b1=2027-02-01,raum-a/b1=2027-03-01"]) {
      if (w === undefined) delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE; else process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = w;
      expect(S.schichtmodellWirkungBetriebe().eintraege.size, String(w)).toBe(0);
      expect(S.schichtmodellWirkungBetriebStichtag("raum-a", "b1"), String(w)).toBeNull();
      expect(SP.wirkungsbeginnServer(m, "2027-01-01", { raum: "raum-a" }), String(w)).toBe(false);
    }
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = "raum-a/b1=2027-02-01";
    expect(SP.wirkungsbeginnServer(m, "2027-01-01", { raum: "raum-a" })).toBe("2027-02-01");
    /* Opus W71: dieselbe Betriebskennung in einem anderen Raum, oder ohne Raum der Anfrage: gesperrt. */
    expect(SP.wirkungsbeginnServer(m, "2027-01-01", { raum: "raum-b" })).toBe(false);
    expect(SP.wirkungsbeginnServer(m, "2027-01-01")).toBe(false);
  });

  it("ohne Umgebung sind alle …An()-Getter aus", async () => {
    const s = await import("../server/lib/schalter.mjs");
    const getter = Object.entries(s).filter(([k, f]) => /An$/.test(k) && typeof f === "function" && f.length === 0);
    expect(getter.length).toBeGreaterThan(15);
    const an = getter.filter(([, f]) => f() !== false).map(([k]) => k);
    /* Ausnahmen (Betreiberentscheidungen 12.12.2026 & Final Release 19.12.2026, RELEASE-SCHALTER.json standard-an):
       nur explizites „aus“ schaltet ab; Stichtag-/Freigabelisten bleiben fail-closed. */
    expect(an).toEqual(["zugangZweiteLeitungAn", "kiBetriebsratPauseAn", "gutachtenSchalterAn", "klaerungsfristAn", "klaerungsberichtAn",
      "bestandFensterAn", "schichtmodellWirkungAn", "kalenderUmstellungAn"]);
    expect(s.lohnStichtagRoh).toBeUndefined();
    expect(s.LOHN_FREIGABE_STANDARD_FRUEHESTENS).toBeUndefined();
  });

  it("keine Vorlage der Auslieferung schaltet einen schalter-aus ein", () => {
    const aus = Object.entries(REGISTER).filter(([, v]) => v.klasse === "schalter-aus").map(([k]) => k);
    expect(aus.length).toBeGreaterThan(30);
    const vorlagen = ["deploy/compose.yml", "Dockerfile", ".env.example"];
    const funde = [];
    for (const v of vorlagen) {
      const zeilen = readFileSync(path.join(WURZEL, v), "utf8").split("\n");
      for (const z of zeilen) {
        const t = z.replace(/#.*$/, "").trim();
        if (t === "") continue;
        for (const n of aus) {
          const m = t.match(new RegExp(`(?:^|\\s|-\\s*|ENV\\s+)${n}\\s*[:=]\\s*["']?([^"'\\s]*)`));
          if (m && m[1] !== "" && m[1].toLowerCase() !== "false" && m[1].toLowerCase() !== "aus") funde.push(`${v}: ${n}=${m[1]}`);
        }
      }
    }
    expect(funde).toEqual([]);
  });

  it("Gegenprobe der Vorlagenprüfung: eine eingeschaltete Zeile würde gefunden", () => {
    const n = "CENTRIC_LOHN_FREIGABE_PERSON";
    const t = `      ${n}: "true"`.trim();
    const m = t.match(new RegExp(`(?:^|\\s|-\\s*|ENV\\s+)${n}\\s*[:=]\\s*["']?([^"'\\s]*)`));
    expect(m && m[1]).toBe("true");
  });

  it("RELEASE-SCHALTER.json enthält im Rohtext keine doppelten JSON-Schlüssel (inkl. Gegenprobe)", () => {
    const doppelteJsonSchluessel = (roh) => {
      const doppelt = [];
      const stapel = [];
      const tokens = roh.match(/"(?:\\.|[^"\\])*"|[{}\[\]:,]/g) || [];
      for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i];
        if (t === "{") stapel.push({ art: "obj", schluessel: new Set() });
        else if (t === "[") stapel.push({ art: "arr" });
        else if (t === "}" || t === "]") stapel.pop();
        else if (t.startsWith('"') && tokens[i + 1] === ":") {
          const top = stapel[stapel.length - 1];
          if (top && top.art === "obj") {
            const k = JSON.parse(t);
            if (top.schluessel.has(k)) doppelt.push(k);
            else top.schluessel.add(k);
          }
        }
      }
      return doppelt;
    };
    const roh = readFileSync(path.join(WURZEL, "docs/acc45/RELEASE-SCHALTER.json"), "utf8");
    expect(doppelteJsonSchluessel(roh)).toEqual([]);
    expect(doppelteJsonSchluessel('{"variablen":{"CENTRIC_LOESCHBUCH":{},"CENTRIC_LOESCHBUCH":{}}}')).toEqual(["CENTRIC_LOESCHBUCH"]);
    expect(doppelteJsonSchluessel('{"a":{"klasse":"x"},"b":{"klasse":"y"}}')).toEqual([]);
  });
});
