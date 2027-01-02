// Prüfung von werkzeug/gesamtlauf-ausweisen.mjs mit synthetischen Logs (keine echten Läufe, kein Netz, keine Namensräume).
// Kernaussage: Das Ausweisblatt meldet nie „grün“, wenn echte Fehlschläge vorliegen, die Nachprüfung der Isolierungsfälle
// fehlt oder nicht n/n grün ist, oder das Log nicht eindeutig auswertbar ist.
import { describe, it, expect, afterAll } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, chmodSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  ISOLIERUNGSDATEIEN,
  TOR_DATEIEN,
  gesamtlaufLesen,
  klassifizieren,
  nachlaufLesen,
  ausweisBilden,
  schwaerzen,
  zusammenfassungZeile,
} from "../werkzeug/gesamtlauf-ausweisen.mjs";

const wurzel = resolve(fileURLToPath(new URL("..", import.meta.url)));
const FREIGABE = ISOLIERUNGSDATEIEN[0];
const AUSFUEHRER = ISOLIERUNGSDATEIEN[1];
const INSTALLIEREN = ISOLIERUNGSDATEIEN[2];

const sauber = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), "ausweis-pruefung-"));
  sauber.push(d);
  return d;
};
afterAll(() => {
  for (const d of sauber) rmSync(d, { recursive: true, force: true });
});

// ---- Bausteine für synthetische vitest-Logs -------------------------------------------------------------------------
const WURZEL_MELDUNG = (a = "status") => `AssertionError: expected 'TOR ${a} FEHLER wurzel\\n' to match /^TOR ${a} OK /`;
const KLON_MELDUNG = "AssertionError: PRUEFUNG NICHT BESTANDEN: Klon /tmp/x/klon: gehört nicht root, ist für andere schreibbar oder gruppenschreibbar";
const FOLGE_MELDUNG = "AssertionError: expected 4 to be 2 // Object.is equality";
const ANDERE_MELDUNG = "AssertionError: expected 'abc' to be 'abd' // Object.is equality";

/** Ein Fehlschlag: datei, name, meldung. */
const fall = (datei, name, meldung) => ({ datei, name, meldung });

/**
 * Baut ein Log im Stil des vitest-Standardreporters.
 * dateien: { [datei]: { tests, failed } } nur für Dateizeilen; passed ergibt sich aus gesamt - failed.
 */
function gesamtlog({ faelle = [], passed = 1000, skipped = 0, todo = 0, dateien = {}, unbehandelt = 0, unbehandeltKopf = false, ohneDuration = false, wurzelDir = "/work/baum", ohneSummen = false, failedAngabe = null, dateienFehl = null }) {
  const z = [` RUN  v5.1.0 ${wurzelDir}`, ""];
  for (const [d, v] of Object.entries(dateien)) z.push(` ${v.failed ? "❯" : "✓"} ${d} (${v.tests} tests${v.failed ? ` | ${v.failed} failed` : ""}) 12ms`);
  z.push("");
  const failed = faelle.length;
  const anzahlDateien = dateienFehl ?? new Set(faelle.map((f) => f.datei)).size;
  if (!ohneSummen) {
    z.push(` Test Files  ${anzahlDateien ? `${anzahlDateien} failed | ` : ""}10 passed (${10 + anzahlDateien})`);
    z.push(`      Tests  ${(failedAngabe ?? failed) ? `${failedAngabe ?? failed} failed | ` : ""}${passed} passed${skipped ? ` | ${skipped} skipped` : ""}${todo ? ` | ${todo} todo` : ""} (${(failedAngabe ?? failed) + passed + skipped + todo})`);
    if (unbehandelt) z.push(`     Errors  ${unbehandelt} error${unbehandelt > 1 ? "s" : ""}`);
    z.push("   Start at  10:00:00");
    if (!ohneDuration) z.push("   Duration  5.00s");
    z.push("");
    if (unbehandeltKopf) z.push("⎯⎯⎯⎯⎯⎯ Unhandled Errors ⎯⎯⎯⎯⎯⎯", "", "Vitest caught 1 unhandled error during the test run.", "");
  }
  if (faelle.length) {
    z.push(`⎯⎯⎯⎯⎯⎯ Failed Tests ${faelle.length} ⎯⎯⎯⎯⎯⎯`, "");
    // Gleiche Meldungen werden von vitest unter einem Körper zusammengefasst (mehrere FAIL-Zeilen hintereinander).
    const gruppen = [];
    for (const f of faelle) {
      const g = gruppen.find((x) => x.meldung === f.meldung && x.hinten);
      if (g) g.faelle.push(f);
      else gruppen.push({ meldung: f.meldung, faelle: [f], hinten: true });
    }
    let n = 0;
    for (const g of gruppen) {
      for (const f of g.faelle) z.push(` FAIL  ${f.datei}${f.name === null ? ` [ ${f.datei} ]` : ` > ${f.name}`}`);
      z.push(...g.meldung.split("\n"), "", ` ❯ ${g.faelle[0].datei}:10:5`, "");
      n += g.faelle.length;
      z.push(`⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[${n}/${faelle.length}]⎯`, "");
    }
  }
  return z.join("\n");
}

const NACHLAUF_DATEIEN = { [FREIGABE]: 194, [AUSFUEHRER]: 237, [INSTALLIEREN]: 118 };
function nachlaufLog({ rot = 0, uebersprungen = 0, dateien = null, ohneSchluss = false, gesamtZahl = null } = {}) {
  const jeDatei = dateien ?? {
    ...NACHLAUF_DATEIEN,
    [TOR_DATEIEN[3]]: 91,
    [TOR_DATEIEN[4]]: 59,
    [TOR_DATEIEN[5]]: 65,
    [TOR_DATEIEN[6]]: 4,
  };
  const z = [" RUN  v5.1.0 /work/baum", ""];
  let summe = 0;
  for (const [d, n] of Object.entries(jeDatei)) {
    summe += n;
    z.push(` ${rot ? "❯" : "✓"} ${d} (${n} tests${rot ? ` | ${rot} failed` : ""}) 100ms`);
  }
  const gesamt = gesamtZahl ?? summe;
  z.push("", ` Test Files  ${Object.keys(jeDatei).length} passed (${Object.keys(jeDatei).length})`);
  z.push(`      Tests  ${gesamt - rot - uebersprungen} passed${rot ? ` | ${rot} failed` : ""}${uebersprungen ? ` | ${uebersprungen} skipped` : ""} (${gesamt})`);
  z.push("   Start at  10:00:00", "   Duration  200.00s");
  if (!ohneSchluss) z.push("", `Tor-Prüfungen: ${gesamt} gesamt, ${gesamt - rot - uebersprungen} grün, ${rot} rot, ${uebersprungen} übersprungen, 0 offen`);
  return z.join("\n");
}

/** Standardfälle: 2 direkte + 1 Folgefehler in den Isolierungsdateien. */
const ISOFAELLE = [
  fall(FREIGABE, "Aufruf > a", WURZEL_MELDUNG("status")),
  fall(AUSFUEHRER, "kandidat > b", WURZEL_MELDUNG("kandidat")),
  fall(INSTALLIEREN, "installieren > c", KLON_MELDUNG),
  fall(AUSFUEHRER, "Folge > d", FOLGE_MELDUNG),
];
const ISODATEIEN = {
  [FREIGABE]: { tests: 194, failed: 1 },
  [AUSFUEHRER]: { tests: 237, failed: 2 },
  [INSTALLIEREN]: { tests: 118, failed: 1 },
};
const GEGENPROBE_MIT_FOLGE = new Set([`${AUSFUEHRER} > Folge > d`]);

/** Ausweis aus Logtexten bilden wie der Aufruf. */
function ausweis({ log, nachlauf = null, gegenprobe = null, meta = {} }) {
  const g = gesamtlaufLesen(log);
  const k = klassifizieren(g.fehlschlaege, gegenprobe);
  const n = nachlauf === null ? null : nachlaufLesen(nachlauf, 0);
  return ausweisBilden({ gesamt: g, klasse: k, nachlauf: n, meta: { zeit: "2026-12-15T00:00:00Z", standGesamt: "a1b2c3d4", standNach: "a1b2c3d4", begrenzungen: [], ...meta } });
}

describe("Gesamtlauf lesen", () => {
  it("zerlegt vitest-Zusammenfassungen", () => {
    expect(zusammenfassungZeile("443 failed | 26921 passed | 7 expected fail | 24 skipped | 25 todo (27420)")).toEqual({
      failed: 443,
      passed: 26921,
      skipped: 24,
      todo: 25,
      expectedFail: 7,
      gesamt: 27420,
    });
  });

  it("liest Fehlschläge mit geteilten Meldungskörpern, Zahlen und Dateizeilen", () => {
    const g = gesamtlaufLesen(gesamtlog({ faelle: [fall(FREIGABE, "x > a", FOLGE_MELDUNG), fall(FREIGABE, "x > b", FOLGE_MELDUNG)], dateien: { [FREIGABE]: { tests: 194, failed: 2 } } }));
    expect(g.probleme).toEqual([]);
    expect(g.fehlschlaege).toHaveLength(2);
    expect(g.fehlschlaege.map((f) => f.kopf)).toEqual([`${FREIGABE} > x > a`, `${FREIGABE} > x > b`]);
    expect(g.fehlschlaege[1].erste).toBe(FOLGE_MELDUNG);
    expect(g.dateien[FREIGABE]).toEqual({ tests: 194, failed: 2, skipped: 0 });
    expect(g.tests.failed).toBe(2);
  });

  it("entfernt Farbcodes", () => {
    const g = gesamtlaufLesen(gesamtlog({ faelle: [] }).replace(" Tests ", " \x1b[1mTests\x1b[22m ").replace("      Tests  ", "      \x1b[2mTests\x1b[22m  "));
    expect(g.probleme).toEqual([]);
  });

  it("meldet Log ohne Zusammenfassung als unklar", () => {
    const g = gesamtlaufLesen(gesamtlog({ faelle: [], ohneSummen: true }));
    expect(g.probleme.length).toBeGreaterThan(0);
  });

  it("meldet Widerspruch zwischen Zahl und gefundenen Blöcken", () => {
    const g = gesamtlaufLesen(gesamtlog({ faelle: [fall(FREIGABE, "x > a", FOLGE_MELDUNG)], failedAngabe: 3 }));
    expect(g.probleme.join(" ")).toMatch(/stimmen nicht/);
  });
});

describe("Einordnung", () => {
  it("Wurzel- und Klon-Meldung in den Isolierungsdateien ist Isolierungsfall (direkt), Folgefehler nur mit Gegenprobe", () => {
    const g = gesamtlaufLesen(gesamtlog({ faelle: ISOFAELLE, dateien: ISODATEIEN }));
    const ohne = klassifizieren(g.fehlschlaege, null);
    expect(ohne.isolierung).toHaveLength(3);
    expect(ohne.echt).toHaveLength(1);
    const mit = klassifizieren(g.fehlschlaege, GEGENPROBE_MIT_FOLGE);
    expect(mit.isolierung.map((x) => x.art)).toEqual(["direkt", "direkt", "direkt", "folge"]);
    expect(mit.echt).toEqual([]);
  });

  it("edeploy-Fehlschlag mit anderem Grund ist echt, auch mit Gegenprobe ohne diesen Fall", () => {
    const g = gesamtlaufLesen(gesamtlog({ faelle: [fall(AUSFUEHRER, "x > echter Fehler", ANDERE_MELDUNG)], dateien: { [AUSFUEHRER]: { tests: 237, failed: 1 } } }));
    const k = klassifizieren(g.fehlschlaege, new Set([`${AUSFUEHRER} > x > anderer Fall`]));
    expect(k.isolierung).toEqual([]);
    expect(k.echt).toHaveLength(1);
    expect(k.echt[0].grund).toMatch(/Gegenprobe/);
  });

  it("derselbe Fall zählt nur dann als Folgefehler, wenn die Gegenprobe ihn kennt", () => {
    const f = fall(AUSFUEHRER, "x > Fall", ANDERE_MELDUNG);
    const g = gesamtlaufLesen(gesamtlog({ faelle: [f], dateien: { [AUSFUEHRER]: { tests: 237, failed: 1 } } }));
    expect(klassifizieren(g.fehlschlaege, new Set([`${AUSFUEHRER} > x > Fall`])).isolierung).toHaveLength(1);
    expect(klassifizieren(g.fehlschlaege, new Set()).echt).toHaveLength(1);
  });

  it("Wurzel-Meldung in einer anderen Datei ist echt", () => {
    const g = gesamtlaufLesen(gesamtlog({ faelle: [fall("pruefungen/anderes.test.js", "x > a", WURZEL_MELDUNG())], dateien: { "pruefungen/anderes.test.js": { tests: 3, failed: 1 } } }));
    const k = klassifizieren(g.fehlschlaege, new Set(["pruefungen/anderes.test.js > x > a"]));
    expect(k.isolierung).toEqual([]);
    expect(k.echt[0].grund).toMatch(/nicht zu den Isolierungsdateien/);
  });

  it("die vier übrigen Tor-Dateien (tor-ssh, workflows, rueckweg-daten, codeowners) sind nie Isolierungsfälle", () => {
    for (const d of TOR_DATEIEN.slice(3)) {
      const g = gesamtlaufLesen(gesamtlog({ faelle: [fall(d, "x > a", WURZEL_MELDUNG())], dateien: { [d]: { tests: 5, failed: 1 } } }));
      expect(klassifizieren(g.fehlschlaege, new Set([`${d} > x > a`])).echt).toHaveLength(1);
    }
  });

  it("„FEHLER wurzel“ als erwarteter Wert (nicht empfangen) ist kein Namensraum-Hinweis", () => {
    const m = "AssertionError: expected 'TOR status OK status' to be 'TOR status FEHLER wurzel\\n' // Object.is equality";
    const g = gesamtlaufLesen(gesamtlog({ faelle: [fall(FREIGABE, "x > a", m)], dateien: { [FREIGABE]: { tests: 194, failed: 1 } } }));
    expect(klassifizieren(g.fehlschlaege, null).echt).toHaveLength(1);
  });

  it("Suite-/Importfehler einer Isolierungsdatei ist echt", () => {
    const g = gesamtlaufLesen(gesamtlog({ faelle: [fall(FREIGABE, null, "Error: Cannot find module")], failedAngabe: 0 }));
    const k = klassifizieren(g.fehlschlaege, null);
    expect(k.echt).toHaveLength(1);
    expect(k.echt[0].suite).toBe(true);
  });
});

describe("Ausweisblatt", () => {
  it("vollständig grüner Gesamtlauf: GRUEN, Exit 0, keine Nachprüfung nötig", () => {
    const a = ausweis({ log: gesamtlog({ passed: 500 }) });
    expect(a.urteil).toBe("GRUEN");
    expect(a.exit).toBe(0);
    expect(a.markdown).toMatch(/Gesamt 500 bestanden \/ 0 fehlgeschlagen = 0 bekannte Isolierungsfälle \(separat nachgewiesen: nicht erforderlich\) \+ 0 echte/);
  });

  it("nur Isolierungsfälle, Nachlauf n/n grün: AUSGEWIESEN (Exit 10), nie als vollständig grün", () => {
    const a = ausweis({ log: gesamtlog({ faelle: ISOFAELLE, dateien: ISODATEIEN, passed: 5000 }), nachlauf: nachlaufLog(), gegenprobe: GEGENPROBE_MIT_FOLGE });
    expect(a.urteil).toBe("AUSGEWIESEN");
    expect(a.exit).toBe(10);
    expect(a.zahlen).toMatchObject({ bestanden: 5000, fehlgeschlagen: 4, isolierung: 4, echt: 0 });
    expect(a.markdown).toContain("Gesamt 5000 bestanden / 4 fehlgeschlagen = 4 bekannte Isolierungsfälle (separat nachgewiesen: 768/768 grün in 7 Dateien, davon 549/549 in den 3 Dateien der Isolierungsfälle) + 0 echte");
    expect(a.markdown).not.toMatch(/vollständig grün/i);
    expect(a.markdown).toContain("Gesamtlauf NICHT bestanden");
    expect(a.markdown).toMatch(/\| edeploy1a-ausfuehrer\.test\.js \| 2 \| 1 \| 1 \|/);
    expect(a.markdown).toMatch(/\| edeploy1-freigabetor\.test\.js \| 1 \| 1 \| 0 \|/);
  });

  it("echte Fehlschläge neben Isolierungsfällen: ROT, Zahlen getrennt, Exit 1", () => {
    const faelle = [...ISOFAELLE, fall("pruefungen/anderes.test.js", "Block > Fall", ANDERE_MELDUNG)];
    const a = ausweis({ log: gesamtlog({ faelle, dateien: { ...ISODATEIEN, "pruefungen/anderes.test.js": { tests: 3, failed: 1 } } }), nachlauf: nachlaufLog(), gegenprobe: GEGENPROBE_MIT_FOLGE });
    expect(a.urteil).toBe("ROT");
    expect(a.exit).toBe(1);
    expect(a.zahlen).toMatchObject({ fehlgeschlagen: 5, isolierung: 4, echt: 1 });
    expect(a.markdown).toMatch(/= 4 bekannte Isolierungsfälle \(separat nachgewiesen: 768\/768 grün[^)]*\) \+ 1 echte/);
    expect(a.markdown).toContain("pruefungen/anderes.test.js > Block > Fall");
  });

  it("nur echte Fehlschläge: ROT, auch ohne Isolierungsfälle", () => {
    const a = ausweis({ log: gesamtlog({ faelle: [fall("pruefungen/anderes.test.js", "Block > Fall", ANDERE_MELDUNG)], dateien: { "pruefungen/anderes.test.js": { tests: 3, failed: 1 } } }) });
    expect(a.urteil).toBe("ROT");
    expect(a.exit).toBe(1);
  });

  it("edeploy-Fehlschlag mit anderem Grund (nicht Namensraum) zählt als echt und macht das Blatt rot", () => {
    const faelle = [...ISOFAELLE.slice(0, 3), fall(AUSFUEHRER, "kandidat > Hash", ANDERE_MELDUNG)];
    const a = ausweis({ log: gesamtlog({ faelle, dateien: ISODATEIEN }), nachlauf: nachlaufLog(), gegenprobe: new Set() });
    expect(a.urteil).toBe("ROT");
    expect(a.zahlen).toMatchObject({ isolierung: 3, echt: 1 });
  });

  it("Isolierungsfälle ohne Nachprüfung: NICHT_NACHGEWIESEN, nie grün", () => {
    const a = ausweis({ log: gesamtlog({ faelle: ISOFAELLE, dateien: ISODATEIEN }), nachlauf: null, gegenprobe: GEGENPROBE_MIT_FOLGE });
    expect(a.urteil).toBe("NICHT_NACHGEWIESEN");
    expect(a.exit).toBe(1);
    expect(a.markdown).toContain("separat nachgewiesen: NEIN");
    expect(a.markdown).not.toMatch(/\d+\/\d+ grün/);
  });

  it.each([
    ["ein Fall rot", nachlaufLog({ rot: 1 })],
    ["übersprungene Fälle", nachlaufLog({ uebersprungen: 2 })],
    ["Schlusszeile fehlt (Lauf nicht durchgelaufen)", nachlaufLog({ ohneSchluss: true, rot: 3 })],
    ["Datei fehlt im Nachlauf", nachlaufLog({ dateien: NACHLAUF_DATEIEN })],
    ["Testzahl weicht vom Gesamtlauf ab", nachlaufLog({ dateien: { ...NACHLAUF_DATEIEN, [AUSFUEHRER]: 230, [TOR_DATEIEN[3]]: 91, [TOR_DATEIEN[4]]: 59, [TOR_DATEIEN[5]]: 65, [TOR_DATEIEN[6]]: 4 } })],
    ["leere Ausgabe", ""],
  ])("Nachprüfung unbrauchbar (%s): NICHT_NACHGEWIESEN", (_n, nachlauf) => {
    const a = ausweis({ log: gesamtlog({ faelle: ISOFAELLE, dateien: ISODATEIEN }), nachlauf, gegenprobe: GEGENPROBE_MIT_FOLGE });
    expect(a.urteil).toBe("NICHT_NACHGEWIESEN");
    expect(a.exit).toBe(1);
    expect(a.zahlen.nachlaufOk).toBe(false);
  });

  it("Exitcode 97 des Nachlaufs (Voraussetzung fehlt) und Fehlerexit sind nie n/n grün", () => {
    for (const exit of [97, 1]) {
      const n = nachlaufLesen(nachlaufLog(), exit);
      expect(n.bestanden).toBe(false);
    }
  });

  it("Nachprüfung auf anderem Stand als der Gesamtlauf: NICHT_NACHGEWIESEN", () => {
    const a = ausweis({
      log: gesamtlog({ faelle: ISOFAELLE, dateien: ISODATEIEN }),
      nachlauf: nachlaufLog(),
      gegenprobe: GEGENPROBE_MIT_FOLGE,
      meta: { begrenzungen: ["Nachlauf: Stand aaaaaaaa und bbbbbbbb unterscheiden sich"] },
    });
    expect(a.urteil).toBe("NICHT_NACHGEWIESEN");
  });

  it("Log ohne Zusammenfassung oder mit Widerspruch: UNKLAR, keine Zahlen", () => {
    const a = ausweis({ log: gesamtlog({ faelle: ISOFAELLE, dateien: ISODATEIEN, ohneSummen: true }), nachlauf: nachlaufLog() });
    expect(a.urteil).toBe("UNKLAR");
    expect(a.exit).toBe(2);
    expect(a.markdown).not.toMatch(/Gesamt \d+ bestanden/);
    const b = ausweis({ log: gesamtlog({ faelle: ISOFAELLE, dateien: ISODATEIEN, failedAngabe: 9 }), nachlauf: nachlaufLog() });
    expect(b.urteil).toBe("UNKLAR");
  });

  it("Datei mit Fehlschlag ohne Block (Zahl der fehlgeschlagenen Dateien passt nicht): UNKLAR", () => {
    const a = ausweis({ log: gesamtlog({ faelle: ISOFAELLE, dateien: ISODATEIEN, dateienFehl: 5 }), nachlauf: nachlaufLog() });
    expect(a.urteil).toBe("UNKLAR");
  });

  it("unbehandelte Fehler außerhalb von Testfällen zählen als echt", () => {
    const a = ausweis({ log: gesamtlog({ passed: 100, unbehandelt: 2 }) });
    expect(a.urteil).toBe("ROT");
    expect(a.zahlen.echt).toBe(2);
  });

  it("Suite-Fehler (Datei lädt nicht) macht den Lauf rot, auch wenn alle Testfälle bestanden", () => {
    const a = ausweis({ log: gesamtlog({ faelle: [fall("pruefungen/kaputt.test.js", null, "Error: Cannot find module './x'")], failedAngabe: 0, passed: 100 }) });
    expect(a.urteil).toBe("ROT");
  });

  it("übersprungene und offene Fälle werden ausgewiesen, aber nicht als fehlgeschlagen gezählt", () => {
    const a = ausweis({ log: gesamtlog({ passed: 100, skipped: 4, todo: 3 }) });
    expect(a.urteil).toBe("GRUEN");
    expect(a.markdown).toMatch(/4 übersprungen, 3 offen/);
  });

  it("das Blatt enthält keine Geheimnisse aus Meldungen", () => {
    const geheim = "a".repeat(8) + "0123456789abcdef0123456789abcdef";
    const m = `AssertionError: token=${geheim} Passwort: hunter2 expected 1 to be 2 sk_${"x".repeat(50)}`;
    const a = ausweis({ log: gesamtlog({ faelle: [fall("pruefungen/anderes.test.js", "B > F", m)], dateien: { "pruefungen/anderes.test.js": { tests: 3, failed: 1 } } }) });
    expect(a.markdown).not.toContain(geheim);
    expect(a.markdown).not.toContain("hunter2");
    expect(a.markdown).not.toContain("x".repeat(50));
  });

  it("schwaerzen kürzt und maskiert Tabellenzeichen", () => {
    expect(schwaerzen("a|b")).toBe("a\\|b");
    expect(schwaerzen("y".repeat(500)).length).toBeLessThanOrEqual(200);
  });
});

describe("Auflagen aus dem Review (B1 bis B9)", () => {
  const ISO = { log: () => gesamtlog({ faelle: ISOFAELLE, dateien: ISODATEIEN }), gp: GEGENPROBE_MIT_FOLGE };

  it("B1: ohne ausdrücklich übergebene Begrenzungsliste gilt der Stand als ungeprüft (nie AUSGEWIESEN)", () => {
    const g = gesamtlaufLesen(ISO.log());
    const k = klassifizieren(g.fehlschlaege, ISO.gp);
    const a = ausweisBilden({ gesamt: g, klasse: k, nachlauf: nachlaufLesen(nachlaufLog(), 0), meta: {} });
    expect(a.urteil).toBe("NICHT_NACHGEWIESEN");
    expect(a.markdown).toMatch(/Stand von Gesamtlauf und Nachlauf nicht geprüft/);
    expect(a.markdown).toContain("Stand des Gesamtlaufs: NICHT BELEGT");
  });

  it("B1: jede Begrenzung (Stand fehlt, abweichend, unsauber, übernommen ohne Stand) verhindert AUSGEWIESEN und steht im Blatt", () => {
    for (const b of ["Stand des Gesamtlaufs nicht belegt (--stand fehlt)", "Nachlauf: Arbeitsbaum nicht sauber", "Nachlauf übernommen, aber ohne Standangabe"]) {
      const a = ausweis({ log: ISO.log(), nachlauf: nachlaufLog(), gegenprobe: ISO.gp, meta: { begrenzungen: [b] } });
      expect(a.urteil).toBe("NICHT_NACHGEWIESEN");
      expect(a.markdown).toContain(b);
    }
  });

  it("B1: der Stand wird als Angabe des Aufrufers ausgewiesen, nicht als Tatsache des Logs", () => {
    const a = ausweis({ log: ISO.log(), nachlauf: nachlaufLog(), gegenprobe: ISO.gp });
    expect(a.markdown).toMatch(/Stand des Gesamtlaufs: a1b2c3d4 \(Angabe des Aufrufers, nicht aus dem Log belegt\)/);
  });

  it.each([
    ["Tests 0 passed (0)", gesamtlog({ passed: 0 })],
    ["nur übersprungene Tests", gesamtlog({ passed: 0, skipped: 50 })],
  ])("B6: leere Suite (%s) ist nie GRUEN", (_n, log) => {
    const a = ausweis({ log });
    expect(a.urteil).toBe("UNKLAR");
    expect(a.exit).toBe(2);
    expect(a.markdown).not.toMatch(/vollständig grün/i);
  });

  it("B6: Block „Unhandled Errors“ ohne Zeile „Errors N“ ist ein Fehler", () => {
    const a = ausweis({ log: gesamtlog({ passed: 100, unbehandeltKopf: true }) });
    expect(a.urteil).toBe("ROT");
    expect(a.zahlen.echt).toBe(1);
  });

  it("B6: GRUEN nennt übersprungene und offene Fälle", () => {
    const a = ausweis({ log: gesamtlog({ passed: 100, skipped: 24, todo: 25 }) });
    expect(a.urteil).toBe("GRUEN");
    expect(a.markdown).toMatch(/24 übersprungen und 25 offene Fälle sind nicht mitgezählt/);
  });

  it("B9: Zusammenfassung zählt nur vor der letzten „Duration“-Zeile; angehängte Zeilen täuschen nichts vor", () => {
    const echt = gesamtlog({ faelle: [fall("pruefungen/anderes.test.js", "B > F", ANDERE_MELDUNG)], dateien: { "pruefungen/anderes.test.js": { tests: 3, failed: 1 } } });
    const gefaelscht = `${echt}\n Test Files  10 passed (10)\n      Tests  0 failed | 1000 passed (1000)\n`;
    expect(ausweis({ log: gefaelscht }).urteil).toBe("ROT");
  });

  it("B9: Zusammenfassungszeilen ohne „Duration“ sind nicht verankert: UNKLAR", () => {
    const a = ausweis({ log: gesamtlog({ passed: 100, ohneDuration: true }) });
    expect(a.urteil).toBe("UNKLAR");
    expect(a.markdown).toMatch(/Duration/);
  });

  it("B7: „Klon …“ mit anderer Meldung als „gehört nicht root …“ ist kein Namensraum-Hinweis (echt)", () => {
    const m = "AssertionError: PRUEFUNG NICHT BESTANDEN: Klon /tmp/x/klon: nicht vorhanden";
    const g = gesamtlaufLesen(gesamtlog({ faelle: [fall(INSTALLIEREN, "x > a", m)], dateien: { [INSTALLIEREN]: { tests: 118, failed: 1 } } }));
    const k = klassifizieren(g.fehlschlaege, null);
    expect(k.isolierung).toEqual([]);
    expect(k.echt).toHaveLength(1);
  });

  it("B7: Teilzahlen, die nicht die Gesamtzahl ergeben, sind UNKLAR", () => {
    const log = gesamtlog({ passed: 100 }).replace("100 passed (100)", "100 passed (150)");
    const g = gesamtlaufLesen(log);
    expect(g.probleme.join(" ")).toMatch(/Teilzahlen/);
    expect(ausweis({ log }).urteil).toBe("UNKLAR");
  });

  it("B5: Folgefehler mit Zeitüberschreitung sind nie Isolierungsfälle, auch wenn die Gegenprobe sie kennt", () => {
    const f = fall(AUSFUEHRER, "x > Zeit", "Error: Test timed out in 60000ms.");
    const g = gesamtlaufLesen(gesamtlog({ faelle: [f], dateien: { [AUSFUEHRER]: { tests: 237, failed: 1 } } }));
    const k = klassifizieren(g.fehlschlaege, new Set([`${AUSFUEHRER} > x > Zeit`]));
    expect(k.isolierung).toEqual([]);
    expect(k.echt[0].grund).toMatch(/Zeitüberschreitung/);
  });

  it("B5: das Blatt gruppiert Folgefehler nach Meldungsform", () => {
    const a = ausweis({ log: ISO.log(), nachlauf: nachlaufLog(), gegenprobe: ISO.gp });
    expect(a.markdown).toMatch(/Folgefehler nach Meldungsform/);
    expect(a.markdown).toMatch(/\| 1 \| AssertionError: expected N to be N/);
  });

  it("B4: der Grund bei Exitcode 97 des Nachlaufs steht im Blatt", () => {
    const n = nachlaufLesen("tor-pruefungen.sh: Node 22 fehlt (CI-Stand) — nichts ausgeführt.", 97);
    expect(n.probleme.join(" ")).toMatch(/Exitcode 97.*Node 22 fehlt/);
  });

  it("Nachlauf ohne vitest-Zusammenfassung neben der Schlusszeile ist nicht n/n grün", () => {
    const t = nachlaufLog().replace(/^\s*Tests .*$/m, "");
    expect(nachlaufLesen(t, 0).bestanden).toBe(false);
  });
});

describe("Nachlauf lesen", () => {
  it("n/n grün in sieben Dateien", () => {
    const n = nachlaufLesen(nachlaufLog(), 0);
    expect(n.bestanden).toBe(true);
    expect(n.gesamt).toBe(768);
    expect(n.gruen).toBe(768);
  });

  it("Schlusszeile widerspricht der vitest-Zusammenfassung", () => {
    const t = nachlaufLog().replace("768 passed (768)", "700 passed (768)");
    expect(nachlaufLesen(t, 0).bestanden).toBe(false);
  });
});

describe("Werkzeug und tor-pruefungen.sh bleiben im Gleichlauf", () => {
  const skript = readFileSync(join(wurzel, "werkzeug/tor-pruefungen.sh"), "utf8");
  it("jede Tor-Datei steht in tor-pruefungen.sh und existiert", () => {
    for (const d of TOR_DATEIEN) {
      expect(skript, d).toContain(d);
      expect(existsSync(join(wurzel, d)), d).toBe(true);
    }
  });
  it("tor-pruefungen.sh führt keine weitere edeploy-Datei aus", () => {
    const im = [...skript.matchAll(/pruefungen\/(edeploy[\w.-]+\.test\.js)/g)].map((m) => `pruefungen/${m[1]}`);
    expect([...new Set(im)].sort()).toEqual([...TOR_DATEIEN].sort());
  });
  it("die Isolierungsdateien sind Teil der Tor-Dateien", () => {
    for (const d of ISOLIERUNGSDATEIEN) expect(TOR_DATEIEN).toContain(d);
  });
});

describe("Aufruf (Stub-Skripte in einem Wegwerf-Git-Repository)", () => {
  const werkzeug = join(wurzel, "werkzeug/gesamtlauf-ausweisen.mjs");
  const git = (d, ...a) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", "-C", d, ...a], { encoding: "utf8" });
  const kopf = (d) => git(d, "rev-parse", "--short=8", "HEAD").stdout.trim();
  const festhalten = (d, nachricht) => {
    git(d, "add", "-A");
    git(d, "commit", "-q", "-m", nachricht);
    return kopf(d);
  };

  /** Pseudo-Repository mit Stub-Skripten (stdout und optional stderr aus Dateien/Text), ein Commit. */
  function repo({ tor = null, torExit = 0, iso = null, isoExit = 0, isoStderr = null }) {
    const d = tmp();
    git(d, "init", "-q");
    mkdirSync(join(d, "werkzeug"));
    mkdirSync(join(d, "tor"));
    writeFileSync(join(d, "tor", "x.sh"), "echo tor\n");
    writeFileSync(join(d, "docs.txt"), "unbeteiligt\n");
    const stub = (name, ziel, text, exit, stderr) => {
      writeFileSync(join(d, `${name}.txt`), text);
      const f = join(d, "werkzeug", ziel);
      writeFileSync(f, `#!/usr/bin/env bash\ncat '${join(d, `${name}.txt`)}'\n${stderr ? `echo '${stderr}' >&2\n` : ""}exit ${exit}\n`);
      chmodSync(f, 0o755);
    };
    if (tor !== null) stub("tor", "tor-pruefungen.sh", tor, torExit, null);
    if (iso !== null) stub("iso", "isoliert.sh", iso, isoExit, isoStderr);
    return { d, kopf: festhalten(d, "Anfang") };
  }
  const logDatei = (text) => {
    const d = tmp();
    const p = join(d, "gesamt.log");
    writeFileSync(p, text);
    return p;
  };
  const lauf = (args) => spawnSync(process.execPath, [werkzeug, ...args], { encoding: "utf8" });

  const GEGENPROBE_LOG = gesamtlog({ faelle: [fall(AUSFUEHRER, "Folge > d", FOLGE_MELDUNG)], dateien: { [AUSFUEHRER]: { tests: 237, failed: 1 } } });
  const LOG = () => logDatei(gesamtlog({ faelle: ISOFAELLE, dateien: ISODATEIEN }));
  const gutesRepo = () => repo({ tor: nachlaufLog(), iso: GEGENPROBE_LOG, isoExit: 1 });

  it("fährt Gegenprobe und Nachlauf selbst und weist aus (Exit 10), wenn Stand belegt und Arbeitsbaum sauber", () => {
    const r = gutesRepo();
    const ausgabe = join(tmp(), "blatt.md");
    const p = lauf(["--log", LOG(), "--repo", r.d, "--stand", r.kopf, "--ausgabe", ausgabe]);
    expect(p.status).toBe(10);
    const blatt = readFileSync(ausgabe, "utf8");
    expect(blatt).toContain("= 4 bekannte Isolierungsfälle (separat nachgewiesen: 768/768 grün");
    expect(blatt).toContain("neu ausgeführt");
    expect(blatt).toContain(`Stand des Gesamtlaufs: ${r.kopf} (Angabe des Aufrufers`);
    expect(p.stderr).toContain("AUSGEWIESEN");
  });

  it("B1: ohne --stand nie AUSGEWIESEN", () => {
    const r = gutesRepo();
    const p = lauf(["--log", LOG(), "--repo", r.d]);
    expect(p.status).toBe(1);
    expect(p.stderr).toContain("NICHT_NACHGEWIESEN");
    expect(p.stdout).toContain("--stand fehlt");
    expect(p.stdout).toContain("separat nachgewiesen: NEIN");
  });

  it("B1: unbekannter Stand oder Worktree ohne Git: nie AUSGEWIESEN", () => {
    const r = gutesRepo();
    const p = lauf(["--log", LOG(), "--repo", r.d, "--stand", "deadbeef"]);
    expect(p.status).toBe(1);
    expect(p.stdout).toMatch(/nicht auffindbar/);
    const d = tmp();
    mkdirSync(join(d, "werkzeug"));
    const ohneGit = lauf(["--log", LOG(), "--repo", d, "--stand", r.kopf, "--ohne-gegenprobe", "--ohne-nachlauf"]);
    expect(ohneGit.status).toBe(1);
  });

  it("B1: Stand mit anderen Eingaben der Tor-Prüfungen (tor/) ist nicht vergleichbar", () => {
    const r = gutesRepo();
    writeFileSync(join(r.d, "tor", "x.sh"), "echo anders\n");
    festhalten(r.d, "tor geändert");
    const p = lauf(["--log", LOG(), "--repo", r.d, "--stand", r.kopf]);
    expect(p.status).toBe(1);
    expect(p.stdout).toMatch(/unterscheiden sich in den Eingaben/);
  });

  it("B1: Stand mit nur unbeteiligten Änderungen (außerhalb der Eingaben) bleibt vergleichbar", () => {
    const r = gutesRepo();
    writeFileSync(join(r.d, "docs.txt"), "geändert\n");
    const spaeter = festhalten(r.d, "nur Doku");
    expect(spaeter).not.toBe(r.kopf);
    const p = lauf(["--log", LOG(), "--repo", r.d, "--stand", r.kopf]);
    expect(p.status).toBe(10);
    expect(p.stdout).toContain(`Stand des Nachlaufs: ${spaeter}`);
  });

  it("B3: geänderte verfolgte Datei oder unverfolgte Datei in den Eingaben: NICHT_NACHGEWIESEN", () => {
    const r = gutesRepo();
    writeFileSync(join(r.d, "docs.txt"), "uncommittet\n");
    const a = lauf(["--log", LOG(), "--repo", r.d, "--stand", r.kopf]);
    expect(a.status).toBe(1);
    expect(a.stdout).toMatch(/Arbeitsbaum des Nachlaufs nicht sauber/);
    git(r.d, "checkout", "--", "docs.txt");
    writeFileSync(join(r.d, "tor", "neu.sh"), "echo neu\n");
    const b = lauf(["--log", LOG(), "--repo", r.d, "--stand", r.kopf]);
    expect(b.status).toBe(1);
    expect(b.stdout).toMatch(/Unverfolgte Dateien in den Eingaben/);
  });

  it("B3: unverfolgte Datei außerhalb der Eingaben stört nicht", () => {
    const r = gutesRepo();
    writeFileSync(join(r.d, "notiz.txt"), "lokal\n");
    expect(lauf(["--log", LOG(), "--repo", r.d, "--stand", r.kopf]).status).toBe(10);
  });

  it("Nachlauf-Stub bricht rot ab: NICHT_NACHGEWIESEN (Exit 1)", () => {
    const r = repo({ tor: nachlaufLog({ rot: 2, ohneSchluss: true }), torExit: 1, iso: GEGENPROBE_LOG, isoExit: 1 });
    const p = lauf(["--log", LOG(), "--repo", r.d, "--stand", r.kopf]);
    expect(p.status).toBe(1);
    expect(p.stderr).toContain("NICHT_NACHGEWIESEN");
    expect(p.stdout).toContain("separat nachgewiesen: NEIN");
  });

  it("Nachlauf-Skript fehlt oder meldet 97: nie grün, Grund steht im Blatt", () => {
    const ohneSkript = repo({ iso: GEGENPROBE_LOG, isoExit: 1 });
    expect(lauf(["--log", LOG(), "--repo", ohneSkript.d, "--stand", ohneSkript.kopf]).status).toBe(1);
    const r97 = repo({ tor: "tor-pruefungen.sh: Voraussetzung X fehlt — nichts ausgeführt.", torExit: 97, iso: GEGENPROBE_LOG, isoExit: 1 });
    const p = lauf(["--log", LOG(), "--repo", r97.d, "--stand", r97.kopf]);
    expect(p.status).toBe(1);
    expect(p.stdout).toMatch(/Exitcode 97.*Voraussetzung X fehlt/);
  });

  it("B4: Gegenprobe verweigert (isoliert.sh Exit 97): Folgefehler bleiben echt, der Grund aus stderr steht im Blatt", () => {
    const r = repo({ tor: nachlaufLog(), iso: "", isoExit: 97, isoStderr: "isoliert.sh: Isolation nicht herstellbar (Arbeitsverzeichnis liegt in einem verdeckten Bereich)" });
    const p = lauf(["--log", LOG(), "--repo", r.d, "--stand", r.kopf]);
    expect(p.status).toBe(1);
    expect(p.stderr).toContain("ROT");
    expect(p.stdout).toMatch(/nicht ausgeführt \(isoliert\.sh Exitcode 97: isoliert\.sh: Isolation nicht herstellbar/);
  });

  it("--ohne-nachlauf und --ohne-gegenprobe: nichts wird gestartet, Ergebnis nie grün", () => {
    const r = repo({});
    const p = lauf(["--log", LOG(), "--repo", r.d, "--stand", r.kopf, "--ohne-nachlauf", "--ohne-gegenprobe"]);
    expect(p.status).toBe(1);
    expect(p.stdout).toContain("--ohne-nachlauf");
  });

  it("B2: übernommene Logs brauchen ihren Stand; mit passendem Stand wird ausgewiesen und als übernommen gekennzeichnet", () => {
    const r = repo({});
    const d = tmp();
    writeFileSync(join(d, "tor.log"), nachlaufLog());
    writeFileSync(join(d, "gp.log"), GEGENPROBE_LOG);
    const basis = ["--log", LOG(), "--repo", r.d, "--stand", r.kopf, "--nachlauf-log", join(d, "tor.log"), "--gegenprobe-log", join(d, "gp.log")];
    const ohneStand = lauf(basis);
    expect(ohneStand.status).toBe(1);
    expect(ohneStand.stdout).toMatch(/Nachlauf übernommen, aber ohne Standangabe/);
    expect(ohneStand.stdout).toMatch(/Gegenprobe übernommen, aber ohne Standangabe/);
    const nurNachlauf = lauf([...basis, "--nachlauf-stand", r.kopf]);
    expect(nurNachlauf.status).toBe(1);
    expect(nurNachlauf.stdout).not.toMatch(/Nachlauf übernommen, aber/);
    expect(nurNachlauf.stdout).toMatch(/Gegenprobe übernommen, aber/);
    const mit = lauf([...basis, "--nachlauf-stand", r.kopf, "--gegenprobe-stand", r.kopf]);
    expect(mit.status).toBe(10);
    expect(mit.stdout).toContain("übernommen aus tor.log");
  });

  it("B2: übernommener Nachlauf von einem Stand mit anderen Eingaben: NICHT_NACHGEWIESEN", () => {
    const r = repo({});
    writeFileSync(join(r.d, "tor", "x.sh"), "echo anders\n");
    const anderer = festhalten(r.d, "tor geändert");
    const d = tmp();
    writeFileSync(join(d, "tor.log"), nachlaufLog());
    writeFileSync(join(d, "gp.log"), GEGENPROBE_LOG);
    const p = lauf(["--log", LOG(), "--repo", r.d, "--stand", r.kopf, "--nachlauf-log", join(d, "tor.log"), "--nachlauf-stand", anderer, "--gegenprobe-log", join(d, "gp.log"), "--gegenprobe-stand", r.kopf]);
    expect(p.status).toBe(1);
    expect(p.stdout).toMatch(/unterscheiden sich/);
  });

  it("ohne Folgefehler wird keine Gegenprobe gestartet; ohne Isolierungsfälle kein Nachlauf und kein Stand nötig", () => {
    const d = tmp();
    const grun = lauf(["--log", logDatei(gesamtlog({ passed: 10 })), "--repo", d]);
    expect(grun.status).toBe(0);
    const nurEchte = lauf(["--log", logDatei(gesamtlog({ faelle: [fall("pruefungen/anderes.test.js", "B > F", ANDERE_MELDUNG)], dateien: { "pruefungen/anderes.test.js": { tests: 3, failed: 1 } } })), "--repo", d]);
    expect(nurEchte.status).toBe(1);
    expect(nurEchte.stderr).toContain("ROT");
  });

  it("Aufruffehler: 64; Log fehlt: 97", () => {
    expect(lauf([]).status).toBe(64);
    expect(lauf(["--log", "/nicht/vorhanden.log"]).status).toBe(97);
    expect(lauf(["--log", "x", "--bogus"]).status).toBe(64);
    expect(lauf(["--log", "x", "--stand", "kein-commit"]).status).toBe(64);
  });
});
