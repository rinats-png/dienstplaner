/* ==========================================================================
   Z10 nur mit WIRKSAMER, GEPRÜFTER Widerrufbuch-Sicherung (W51; Betreiberentscheidung 04.12. nach 09:00, Nr. 3)

   „Schutz gegen fehlende oder widersprüchliche Sicherungsnachweise. Fehlt ein Status oder widerspricht er sich,
   gilt das fail-closed für Z10. Z10 erst nach wirksamer, geprüfter Widerrufbuch-Sicherung.“

   Bisher prüfte der Verlustweg (Z10) nur das Ablösebuch und die Kopie `widerrufbuch-letzte/` neben der Statusdatei.
   Die Statusdatei des Sicherungsjobs selbst und die Probe der Wiederherstellbarkeit (widerrufbuch-probe.sh) las
   niemand: ohne jede Statusdatei war Z10 „bereit“.

   Zugesagt wird hier (nachweisLage ist rein, mit fester Uhr):
     N1  bestanden nur mit beiden Nachweisen: Sicherung (art widerrufbuch, ergebnis ok, letzte_erfolgreiche = zeit,
         höchstens SICHERUNG_WARNUNG_STUNDEN alt, nicht in der Zukunft, Snapshot-ID, ≥ 1 Snapshot, ≥ 1 Buch,
         fehlend 0, vollständiger Nachweis check+liste+rueckholung+siegel) UND Probe (art widerrufbuch-probe, ergebnis
         ok, höchstens PROBE_HOECHSTALTER_TAGE alt, nicht in der Zukunft, ≥ 1 Snapshot, neuester als ID, live_fehlend 0,
         Rollback-Gegenprobe „erkannt“ mit gegenprobe_fehlend ≥ 1).
     N2  fehlt eine Datei → „…-fehlt“; ist ein Lauf nicht ok → „…-nicht-ok“; zu alt → „…-alt“; jeder innere
         Widerspruch → „…-widerspruch“. Nie bestanden ohne beide.
     N3  z10Sicherungsnachweis liest die Statusdatei aus CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS und die Probe daneben
         (widerrufbuch-probe-status.json); ohne Variable: „status-fehlt“.
     N4  Verdrahtung: der Verlustweg und /einrichten fragen den Nachweis (Verhalten: z10-nachweis.test.js).
     N5  (Opus-Review W51) Job und Probe gehören zum selben Repository (Feld `repo`, Prüfsumme von RESTIC_REPOSITORY,
         in beiden Statusdateien); lief die Probe nach dem letzten Job, ist ihr neuester Snapshot der des Jobs.
         Abweichung oder fehlendes Feld: widersprüchlich (fail-closed). Echte Skripte: be3-widerrufbuch-sicherung.test.js.
     N6  Ein ersetzter Leser (Prüfhilfe) gilt nur unter NODE_ENV=test — im Betrieb liest der Nachweis immer die Dateien.
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { nachweisLage, nachweisLeser, z10Sicherungsnachweis, PROBE_HOECHSTALTER_TAGE, PROBE_STATUS_DATEI, SICHERUNG_WARNUNG_STUNDEN }
  from "../server/lib/widerrufbuchsicherung.mjs";

const JETZT = Date.UTC(2026, 11, 4, 12, 0, 0);
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
const H = 3600000;
const sicherung = (x = {}) => ({ art: "widerrufbuch", zeit: iso(JETZT - H), ergebnis: "ok", schritt: "fertig", code: 0,
  host: "centric", letzte_erfolgreiche: iso(JETZT - H), snapshot_id: "a".repeat(64), snapshots: 12, buecher: 2,
  eintraege_codes: 3, eintraege_konten: 4, fehlend: 0, nachweis: "check+liste+rueckholung+siegel", dauer_s: 5, bild: "sha256:x",
  repo: "0123456789abcdef", getrennt: "repo+passwort", ...x });
const probe = (x = {}) => ({ art: "widerrufbuch-probe", zeit: iso(JETZT - 3 * 24 * H), ergebnis: "ok", schritt: "fertig",
  code: 0, snapshots: 12, neuester: "b".repeat(64), vergleich: "c".repeat(64), live_fehlend: 0, gegenprobe: "erkannt",
  gegenprobe_fehlend: 2, pruefsummen: "", dauer_s: 9, bild: "sha256:x", repo: "0123456789abcdef",
  getrennt: "repo+passwort", check: "read-data", ...x });
const lage = (s, p) => nachweisLage(s, p, { jetzt: JETZT });

describe("N1/N2 nachweisLage", () => {
  it("N1: beide Nachweise frisch und stimmig → bestanden", () => {
    expect(lage(sicherung(), probe())).toEqual({ ok: true });
  });

  it.each([
    ["Statusdatei fehlt", null, probe(), "status-fehlt"],
    ["Probe fehlt", sicherung(), null, "probe-fehlt"],
    ["beide fehlen", null, null, "status-fehlt"],
    ["Sicherung gescheitert", sicherung({ ergebnis: "fehler", code: 4 }), probe(), "status-nicht-ok"],
    ["Rücksprung", sicherung({ ergebnis: "ruecksprung", code: 3 }), probe(), "status-nicht-ok"],
    ["Sicherung zu alt", sicherung({ zeit: iso(JETZT - (SICHERUNG_WARNUNG_STUNDEN + 1) * H),
      letzte_erfolgreiche: iso(JETZT - (SICHERUNG_WARNUNG_STUNDEN + 1) * H) }), probe(), "status-alt"],
    ["falsche Art", sicherung({ art: "sicherung" }), probe(), "status-widerspruch"],
    ["ok, aber letzte_erfolgreiche ≠ zeit", sicherung({ letzte_erfolgreiche: iso(JETZT - 2 * H) }), probe(), "status-widerspruch"],
    ["ok, aber letzte_erfolgreiche leer", sicherung({ letzte_erfolgreiche: "" }), probe(), "status-widerspruch"],
    ["Zeit in der Zukunft", sicherung({ zeit: iso(JETZT + H), letzte_erfolgreiche: iso(JETZT + H) }), probe(), "status-widerspruch"],
    ["ok, aber fehlend > 0", sicherung({ fehlend: 1 }), probe(), "status-widerspruch"],
    ["ok, aber ohne Snapshot-ID", sicherung({ snapshot_id: "" }), probe(), "status-widerspruch"],
    ["ok, aber 0 Snapshots", sicherung({ snapshots: 0 }), probe(), "status-widerspruch"],
    ["ok, aber 0 Bücher", sicherung({ buecher: 0 }), probe(), "status-widerspruch"],
    ["ok, aber Nachweis unvollständig", sicherung({ nachweis: "check+liste" }), probe(), "status-widerspruch"],
    ["Feld mit falschem Typ", sicherung({ fehlend: "0" }), probe(), "status-widerspruch"],
    ["Probe gescheitert", sicherung(), probe({ ergebnis: "fehler", code: 1 }), "probe-nicht-ok"],
    ["Probe zu alt", sicherung(), probe({ zeit: iso(JETZT - (PROBE_HOECHSTALTER_TAGE + 1) * 24 * H) }), "probe-alt"],
    ["Probe falsche Art", sicherung(), probe({ art: "wiederherstellungsprobe" }), "probe-widerspruch"],
    ["Probe ok, aber live_fehlend", sicherung(), probe({ live_fehlend: 2 }), "probe-widerspruch"],
    /* Gegenprobe (Rollback-Erkennung): nur „erkannt“ mit mindestens einem im älteren Stand fehlenden Eintrag gilt. */
    ["Gegenprobe nicht möglich (nur ein Snapshot)", sicherung(), probe({ gegenprobe: "nicht-moeglich", gegenprobe_fehlend: 0 }), "probe-widerspruch"],
    ["Gegenprobe „erkannt“, aber 0 fehlend", sicherung(), probe({ gegenprobe_fehlend: 0 }), "probe-widerspruch"],
    ["Gegenprobe unbekannt", sicherung(), probe({ gegenprobe: "ok" }), "probe-widerspruch"],
    ["Probe ok, aber ohne neuesten Snapshot", sicherung(), probe({ neuester: "" }), "probe-widerspruch"],
    ["Probe in der Zukunft", sicherung(), probe({ zeit: iso(JETZT + 2 * H) }), "probe-widerspruch"],
    ["Probe kein Objekt", sicherung(), [], "probe-widerspruch"],
    ["N5: Status ohne repo", sicherung({ repo: undefined }), probe(), "status-widerspruch"],
    ["N5: Probe ohne repo", sicherung(), probe({ repo: undefined }), "probe-widerspruch"],
    ["N5: anderes Repository", sicherung(), probe({ repo: "fedcba9876543210" }), "probe-widerspruch"],
    ["N5: Probe nach dem Job, neuester ≠ Snapshot des Jobs", sicherung(), probe({ zeit: iso(JETZT - 10 * 60000) }), "probe-widerspruch"],
  ])("N2: %s → %s", (_, s, p, grund) => {
    expect(lage(s, p)).toEqual({ ok: false, grund });
  });
});

describe("N5 Probe nach dem letzten Job", () => {
  it("neuester = Snapshot des Jobs (auch als Kurzkennung) → bestanden; Probe vor dem Job → andere ID zulässig", () => {
    const spaet = iso(JETZT - 10 * 60000);
    expect(lage(sicherung(), probe({ zeit: spaet, neuester: "a".repeat(64) }))).toEqual({ ok: true });
    expect(lage(sicherung(), probe({ zeit: spaet, neuester: "a".repeat(8) }))).toEqual({ ok: true });
    expect(lage(sicherung(), probe())).toEqual({ ok: true });
  });
});

describe("N6 Leser nur in Prüfungen", () => {
  const vorher = { env: process.env.NODE_ENV, st: process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS };
  afterEach(() => {
    nachweisLeser(undefined);
    process.env.NODE_ENV = vorher.env;
    if (vorher.st === undefined) delete process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS;
    else process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS = vorher.st;
  });
  it("NODE_ENV=test: Leser gilt; production: Dateien (hier fehlend) → status-fehlt", async () => {
    process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS = path.join(tmpdir(), "centric-gibt-es-nicht", "widerrufbuch-status.json");
    nachweisLeser(async (p) => (p.endsWith(PROBE_STATUS_DATEI) ? probe() : sicherung()));
    process.env.NODE_ENV = "test";
    expect(await z10Sicherungsnachweis({ jetzt: JETZT })).toEqual({ ok: true });
    process.env.NODE_ENV = "production";
    expect(await z10Sicherungsnachweis({ jetzt: JETZT })).toEqual({ ok: false, grund: "status-fehlt" });
  });
});

describe("N3 z10Sicherungsnachweis (Dateien)", () => {
  let d;
  const vorher = process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS;
  afterEach(() => {
    if (vorher === undefined) delete process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS;
    else process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS = vorher;
    if (d) rmSync(d, { recursive: true, force: true });
  });
  it("ohne Variable: status-fehlt; mit beiden Dateien: bestanden; unlesbare Probe: probe-fehlt", async () => {
    delete process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS;
    expect(await z10Sicherungsnachweis({ jetzt: JETZT })).toEqual({ ok: false, grund: "status-fehlt" });
    d = mkdtempSync(path.join(tmpdir(), "centric-z10sn-"));
    process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS = path.join(d, "widerrufbuch-status.json");
    expect(await z10Sicherungsnachweis({ jetzt: JETZT })).toEqual({ ok: false, grund: "status-fehlt" });
    writeFileSync(path.join(d, "widerrufbuch-status.json"), JSON.stringify(sicherung()));
    expect(await z10Sicherungsnachweis({ jetzt: JETZT })).toEqual({ ok: false, grund: "probe-fehlt" });
    expect(PROBE_STATUS_DATEI).toBe("widerrufbuch-probe-status.json");
    writeFileSync(path.join(d, PROBE_STATUS_DATEI), JSON.stringify(probe()));
    expect(await z10Sicherungsnachweis({ jetzt: JETZT })).toEqual({ ok: true });
    writeFileSync(path.join(d, PROBE_STATUS_DATEI), "{kaputt");
    expect(await z10Sicherungsnachweis({ jetzt: JETZT })).toEqual({ ok: false, grund: "probe-fehlt" });
  });
  it("der Name der Probe-Statusdatei ist der von widerrufbuch-probe.sh", () => {
    expect(readFileSync(path.resolve("deploy/sicherung/widerrufbuch-probe.sh"), "utf8"))
      .toContain(`STATUS_DATEI="$STATUS_VERZEICHNIS/${PROBE_STATUS_DATEI}"`);
  });
});

describe("N4 Verdrahtung", () => {
  it("Verlustweg und /einrichten fragen den Nachweis", () => {
    const zugang = readFileSync(path.resolve("server/lib/kontowiederherstellung-zugang.mjs"), "utf8");
    expect(zugang).toMatch(/await z10Sicherungsnachweis\(\)/);
    const einrichten = readFileSync(path.resolve("server/funktionen/einrichten.mjs"), "utf8");
    expect(einrichten).toMatch(/await z10Sicherungsnachweis\(\)/);
  });
});
