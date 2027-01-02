/* ==========================================================================
   Browserbeleg der fünf noch nicht produktiv geschalteten Funktionen (e2e/schalter-b-fachablauf.spec.mjs, e2e/schalter-b-lauf.mjs):
   Vertrag ohne Browser.

   Geprüft: Die Schalter des Laufs sind klassifiziert (RELEASE-SCHALTER.json) und in der Härtungs-Sollliste benannt (haertung-soll.json);
   der Lauf setzt sie (Alarm, Stempeln, Erstleitung genau „true“, Mailbestätigung „angebot“), setzt das Ablösebuch NICHT (im Wegwerfserver nicht
   gebunden; dort würde der Schalter /gesund auf „kritisch“ stellen) und geht über werkzeug/isoliert.sh; die Spec überspringt sich ohne Lauf,
   deckt beide Projekte ab und führt die Anmeldeflut zuletzt und nur im Tischprojekt (das Telefonprojekt läuft vorher) aus. Die Schalterfunktionen lesen nur genau „true“
   (Mailbestätigung: aus, angebot, pflicht). Rein deterministisch: kein Browser, kein Netz, keine Uhr.
   Aufruf: npx vitest run pruefungen/e2e-schalter-b.test.js
   ========================================================================== */
import { describe, it, expect, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { VIEWPORTS } from "../e2e/umgebung.mjs";
import { anmeldebremseAlarmAn, stempelSegmentweiseAn } from "../server/lib/schalter.mjs";
import { erstleitungStrengAn } from "../server/lib/erstleitung.mjs";
import { mailbestaetigungEingestellt } from "../server/lib/mailbestaetigung.mjs";

const lies = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
const SPEC = lies("e2e/schalter-b-fachablauf.spec.mjs");
const LAUF = lies("e2e/schalter-b-lauf.mjs");
const RELEASE = JSON.parse(lies("docs/acc45/RELEASE-SCHALTER.json")).variablen;
const SOLL = JSON.parse(lies("deploy/haertung-soll.json")).umgebung;
const PAKET = JSON.parse(lies("package.json"));

const BOOLESCH = ["CENTRIC_ALARM_ANMELDEBREMSE", "CENTRIC_STEMPEL_SEGMENTWEISE", "CENTRIC_ERSTLEITUNG_STRENG"];
const ALLE = [...BOOLESCH, "CENTRIC_MAILBESTAETIGUNG", "CENTRIC_ABLOESEBUCH"];

afterEach(() => vi.unstubAllEnvs());

describe("Schalter B: Klassifikation und Sollliste", () => {
  it.each(ALLE)("%s ist klassifiziert und für den Betrieb benannt", (n) => {
    expect(RELEASE[n], n).toBeTruthy();
    expect(["schalter-aus", "freigabepflichtig"], n).toContain(RELEASE[n].klasse);
    expect(SOLL, n).toContain(n);
  });
  it("die Erstleitung ist freigabepflichtig, die übrigen sind Schalter mit Vorgabe aus", () => {
    expect(RELEASE.CENTRIC_ERSTLEITUNG_STRENG.klasse).toBe("freigabepflichtig");
    for (const n of ["CENTRIC_ALARM_ANMELDEBREMSE", "CENTRIC_STEMPEL_SEGMENTWEISE", "CENTRIC_MAILBESTAETIGUNG", "CENTRIC_ABLOESEBUCH"]) expect(RELEASE[n].klasse, n).toBe("schalter-aus");
  });
});

describe("Schalter B: nur die dokumentierten Werte schalten ein", () => {
  it.each([["CENTRIC_ALARM_ANMELDEBREMSE", anmeldebremseAlarmAn], ["CENTRIC_STEMPEL_SEGMENTWEISE", stempelSegmentweiseAn], ["CENTRIC_ERSTLEITUNG_STRENG", erstleitungStrengAn]])(
    "%s: nur genau „true“", (n, f) => {
      for (const w of ["", "1", "TRUE", "True", "ja", " true", "true "]) { vi.stubEnv(n, w); expect(f(), `${n}=${JSON.stringify(w)}`).toBe(false); }
      vi.stubEnv(n, "true"); expect(f()).toBe(true);
    });
  it("CENTRIC_MAILBESTAETIGUNG: aus, angebot, pflicht (getrimmt, klein); alles andere aus", () => {
    for (const [w, soll] of [["", "aus"], ["ja", "aus"], ["true", "aus"], ["angebot", "angebot"], [" Angebot ", "angebot"], ["PFLICHT", "pflicht"]]) {
      vi.stubEnv("CENTRIC_MAILBESTAETIGUNG", w);
      expect(mailbestaetigungEingestellt(), JSON.stringify(w)).toBe(soll);
    }
  });
});

describe("Schalter B: Lauf und Spec", () => {
  it("der Lauf setzt die Schalter, nicht das Ablösebuch, und geht über die Isolation", () => {
    for (const n of BOOLESCH) expect(LAUF, n).toContain(`${n}: "true"`);
    expect(LAUF).toContain('CENTRIC_MAILBESTAETIGUNG: "angebot"');
    expect(LAUF, "Ablösebuch im Wegwerfserver nicht gebunden").not.toMatch(/CENTRIC_ABLOESEBUCH\s*:/);
    expect(LAUF).toContain("werkzeug/isoliert.sh");
    expect(LAUF).toContain("NODE_ENV");                 // Abweisung unter production
    expect(LAUF).toContain("schalter-b-fachablauf.spec.mjs");
    expect(LAUF).not.toMatch(new RegExp(["ssh ", ["centric", "-vps"].join(""), "docker "].join("|")));
  });
  it("die Spec überspringt sich ohne den Lauf und verlangt jeden Schalter", () => {
    expect(SPEC).toContain("E2E_SCHALTER_B");
    for (const n of BOOLESCH) expect(SPEC, n).toContain(`"${n}"`);
    expect(SPEC).toContain("CENTRIC_MAILBESTAETIGUNG");
    expect(SPEC).toContain("test.skip(!AN");
  });
  it("beide Projekte sind abgedeckt; die Anmeldeflut läuft zuletzt und nur im Tischprojekt", () => {
    expect(VIEWPORTS.map((v) => v.id)).toEqual(expect.arrayContaining(["1024x768", "390x844"]));
    expect(SPEC).toContain('"1024x768"');
    expect(SPEC).toContain('"390x844"');
    const letzter = SPEC.lastIndexOf("test.describe.serial(");
    expect(SPEC.slice(letzter, letzter + 80)).toContain("A Alarm anmeldebremse");
    expect(SPEC.slice(letzter)).toMatch(/A2[^\n]*\n\s*nurTisch\(testInfo\)/);
  });
  it("kein echtes Ziel, keine Zugangswerte im Klartext, keine Geheimnisse", () => {
    for (const q of [SPEC, LAUF]) {
      expect(q).not.toMatch(/centric-dienstplanung\.de\/(?!")/);
      expect(q).not.toMatch(/Bearer [A-Za-z0-9]{16,}/);
      expect(q).not.toMatch(/CENTRIC_PFEFFER\s*[:=]/);
    }
  });
  it("die Läufe sind in package.json verdrahtet", () => {
    expect(PAKET.scripts["e2e:schalter-b"]).toContain("e2e/schalter-b-lauf.mjs");
    expect(PAKET.scripts["e2e:schalter-b"]).toContain("werkzeug/isoliert.sh");
    expect(PAKET.scripts["pruefung:schalter-b"]).toContain("pruefungen/e2e-schalter-b.test.js");
  });
});
