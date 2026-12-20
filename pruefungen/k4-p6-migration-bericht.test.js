/* ==========================================================================
   K4-P6: Berichtsvorlage migration.bericht (Schema, Markdown, Fail-Closed-Prüfer) — Tests
   Nur synthetische Daten und Lockvogel-Muster.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as P from "../werkzeug/migration-bericht-pruefen.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCHEMA_PFAD = path.join(WURZEL, "docs/acc45/vorlagen/migration-bericht.schema.json");
const MD_PFAD = path.join(WURZEL, "docs/acc45/vorlagen/migration-bericht.md");
const CLI = path.join(WURZEL, "werkzeug/migration-bericht-pruefen.mjs");

let T;
const digest = `sha256:${"c".repeat(64)}`;
const basis = "274bfa0baca5681f383eea334aab69875f31d5c1";

const alleSchritte = (status = "bestanden", befundCode = "OK") =>
  Object.fromEntries(P.SCHRITT_IDS.map((id) => [id, {
    status,
    exitErwartet: status === "nicht_ausgefuehrt" ? 0 : 0,
    exitTatsaechlich: status === "bestanden" ? 0 : null,
    dauerSekunden: status === "bestanden" ? 2 : null,
    befundCode,
  }]));

const musterKunden = () => ({
  schema: 1,
  art: "migration.bericht",
  releaseId: "v4-r1",
  pfad: "kundenmigration-k0-k11",
  modus: "lokal-docker",
  basisCommit: basis,
  kandidatCommit: "ec47db332",
  kandidatDigest: digest,
  datum: "2026-12-20T12:00:00Z",
  prueferRolle: "betreiber",
  ergebnis: "bestanden",
  abgebrochenIn: null,
  schwaerzungWrapper: { fassung: 1, angewandt: true, entferntZeilen: 0, entferntMitStufenwort: 0, raeumeGezaehlt: 2 },
  schritte: alleSchritte("bestanden", "OK"),
  startschreibvorgaenge: {
    STARTBLOCK: "schreibt", "W-1": "schreibt", "W-2": "schreibt", "W-3": "schreibt_nicht",
    "W-4": "schreibt", "W-5": "schreibt", "W-6": "schreibt_nicht", "W-7": "schreibt",
    "W-8": "schreibt", "W-9": "schreibt_nicht",
  },
  k4Ergebnisse: {
    betriebskennungenExit: 0,
    abgleichOk: true,
    abgleich: { gleich: 10, abweichend: 0, fehlend: 0, nachStart: 2, ausgelassen: 1 },
    migrationsprobeExit: 0,
    k6Notbetrieb: "unzulaessig",
    k3DauerSekunden: 4,
    k7DauerSekunden: 6,
    k7EpocheErneuert: true,
  },
  sicherheit: {
    netzGetrennt: true,
    keineMailPushSchluessel: true,
    datenschutzlaufNichtAn: true,
    keineKlarnamenBestaetigt: true,
    echtdatenVerwendet: false,
    kopieGeloescht: true,
  },
  bemerkungsCodes: ["K6_2FA_NICHT_ABGEFRAGT"],
});

const musterPfad0 = () => {
  const b = musterKunden();
  b.pfad = "pfad-0-neustart";
  b.modus = "synthetisch";
  b.prueferRolle = "ci-synthetisch";
  b.kandidatDigest = null;
  b.k4Ergebnisse.k6Notbetrieb = "entfaellt_pfad_0";
  b.k4Ergebnisse.abgleichOk = null;
  b.k4Ergebnisse.abgleich = null;
  b.bemerkungsCodes = ["NEUSTART_LEERER_BESTAND_NACH_SICHERUNG", "SYNTHETISCH_KEIN_ECHTDATENBELEG", "DAUER_AUS_N3_RICHTWERT"];
  b.schritte.K6 = { status: "entfaellt", exitErwartet: null, exitTatsaechlich: null, dauerSekunden: null, befundCode: "ENTFAELLT_PFAD_0" };
  return b;
};

const musterMarkdown = () => [
  "# Migrationsbericht `migration.bericht` (K4-P6)",
  "",
  "## 0. Kopf",
  "- schema: `1`",
  "- art: `migration.bericht`",
  "- releaseId: `v4-r1`",
  "- pfad: `pfad-0-neustart`",
  "- modus: `synthetisch`",
  `- basisCommit: \`${basis}\``,
  "- kandidatCommit: `ec47db332`",
  "- kandidatDigest: `null`",
  "- datum: `2026-12-20T12:00:00Z`",
  "- prueferRolle: `ci-synthetisch`",
  "- ergebnis: `bestanden`",
  "- abgebrochenIn: `null`",
  "",
  "## 1. Ablauf K0–K11",
  "| Schritt | Status | Exit erwartet | Exit tatsächlich | Dauer (s) | Befundcode |",
  "|---|---|---|---|---|---|",
  ...P.SCHRITT_IDS.map((id) => `| ${id} | bestanden | 0 | 0 | 1 | OK |`),
  "",
  "## 2. Startschreibvorgänge (W-1…W-9, STARTBLOCK)",
  "| Eintrag | Verhalten |",
  "|---|---|",
  "| STARTBLOCK | schreibt |",
  "| W-1 | schreibt |",
  "| W-2 | schreibt |",
  "| W-3 | schreibt_nicht |",
  "| W-4 | schreibt |",
  "| W-5 | schreibt |",
  "| W-6 | schreibt_nicht |",
  "| W-7 | schreibt |",
  "| W-8 | schreibt |",
  "| W-9 | schreibt_nicht |",
  "",
  "## 3. K4-Ergebnisse (über K4-P1 geschwärzt)",
  "- wrapperFassung: `1`",
  "- wrapperAngewandt: `true`",
  "- entferntZeilen: `0`",
  "- entferntMitStufenwort: `0`",
  "- raeumeGezaehlt: `2`",
  "- betriebskennungenExit: `0`",
  "- abgleichOk: `null`",
  "- abgleichGleich: `null`",
  "- abgleichAbweichend: `null`",
  "- abgleichFehlend: `null`",
  "- abgleichNachStart: `null`",
  "- abgleichAusgelassen: `null`",
  "- migrationsprobeExit: `0`",
  "- k6Notbetrieb: `entfaellt_pfad_0`",
  "- k3DauerSekunden: `3`",
  "- k7DauerSekunden: `4`",
  "- k7EpocheErneuert: `true`",
  "",
  "## 4. Sicherheitsbestätigungen",
  "- netzGetrennt: `true`",
  "- keineMailPushSchluessel: `true`",
  "- datenschutzlaufNichtAn: `true`",
  "- keineKlarnamenBestaetigt: `true`",
  "- echtdatenVerwendet: `false`",
  "- kopieGeloescht: `true`",
  "",
  "## 5. Abschluss",
  "- bemerkungsCodes: `NEUSTART_LEERER_BESTAND_NACH_SICHERUNG, SYNTHETISCH_KEIN_ECHTDATENBELEG`",
].join("\n") + "\n";

beforeAll(() => { T = mkdtempSync(path.join(tmpdir(), "k4-p6-test-")); });
afterAll(() => { if (T) rmSync(T, { recursive: true, force: true }); });

describe("K4-P6: Schema und Markdown-Vorlage", () => {
  it("JSON-Schema ist gültiges Draft 2020-12, ohne additionalProperties, synchron mit dem Prüfer", () => {
    const schema = JSON.parse(readFileSync(SCHEMA_PFAD, "utf8"));
    expect(schema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
    expect(schema.additionalProperties).toBe(false);
    expect(schema.required).toEqual([...P.TOP_KEYS]);
    expect(schema.properties.pfad.enum).toEqual([...P.PFADE]);
    expect(schema.properties.modus.enum).toEqual([...P.MODI]);
    expect(schema.properties.prueferRolle.enum).toEqual([...P.ROLLEN]);
    expect(schema.properties.ergebnis.enum).toEqual([...P.ERGEBNISSE]);
    expect(schema.properties.schritte.required).toEqual([...P.SCHRITT_IDS]);
    expect(schema.properties.startschreibvorgaenge.required).toEqual([...P.START_IDS]);
    expect(schema.$defs.schritt.properties.status.enum).toEqual([...P.SCHRITT_STATUS]);
    expect(schema.$defs.schritt.properties.befundCode.enum).toEqual([...P.BEFUND_CODES]);
    expect(schema.properties.bemerkungsCodes.items.enum).toEqual([...P.BEMERKUNGS_CODES]);
  });

  it("Markdown-Vorlage besteht im Vorlagenmodus, verweist auf vorhandene Dateien, enthält keine Klartext-Geheimnisse", () => {
    const md = readFileSync(MD_PFAD, "utf8");
    const r = P.pruefeBerichtMarkdown(md, { vorlage: true });
    expect(r.ok, r.fehler.join("; ")).toBe(true);
    // Ohne --vorlage muss die leere Vorlage abgelehnt werden (offene Platzhalter!)
    expect(P.pruefeBerichtMarkdown(md).ok).toBe(false);
    for (const [, ziel] of md.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^(https?:|mailto:|#)/.test(ziel)) continue;
      expect(existsSync(path.join(WURZEL, "docs/acc45/vorlagen", ziel.split("#")[0])), ziel).toBe(true);
    }
    expect(md).not.toMatch(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/);
    expect(md).not.toMatch(/sha256:[0-9a-f]{64}/);
    expect(md).not.toMatch(/\b[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}\b/);
    expect(md).toMatch(/W-1, W-2, W-4, W-5, W-7, W-8/);
    expect(md).toMatch(/W-3, W-6 und W-9/);
  });
});

describe("K4-P6: JSON-Prüfer (positiv + strikt fail-closed)", () => {
  it("akzeptiert gültige Berichte (Kundenmigration, Pfad 0, abgebrochen, trocken)", () => {
    expect(P.pruefeBerichtJson(JSON.stringify(musterKunden()))).toEqual({ ok: true, fehler: [] });
    expect(P.pruefeBerichtJson(JSON.stringify(musterPfad0()))).toEqual({ ok: true, fehler: [] });

    const abg = musterKunden();
    abg.ergebnis = "abgebrochen";
    abg.abgebrochenIn = "K4";
    abg.schritte.K4 = { status: "abgebrochen", exitErwartet: 0, exitTatsaechlich: 1, dauerSekunden: 2, befundCode: "PROBE_FEHLGESCHLAGEN" };
    for (const id of ["K5", "K6", "K7", "K8", "K9", "K10", "K11"]) {
      abg.schritte[id] = { status: "nicht_ausgefuehrt", exitErwartet: 0, exitTatsaechlich: null, dauerSekunden: null, befundCode: "NICHT_AUSGEFUEHRT" };
    }
    expect(P.pruefeBerichtJson(JSON.stringify(abg))).toEqual({ ok: true, fehler: [] });

    const tr = musterPfad0();
    tr.modus = "trocken";
    tr.ergebnis = "nicht_ausgefuehrt";
    tr.schritte = alleSchritte("nicht_ausgefuehrt", "NICHT_AUSGEFUEHRT");
    expect(P.pruefeBerichtJson(JSON.stringify(tr))).toEqual({ ok: true, fehler: [] });
  });

  it("lehnt jedes fehlende Pflichtfeld ab", () => {
    for (const k of P.TOP_KEYS) {
      const b = /** @type {Record<string, unknown>} */ (musterKunden());
      delete b[k];
      expect(P.pruefeBerichtJson(JSON.stringify(b)).ok, `fehlt: ${k}`).toBe(false);
    }
    const ohneK7 = musterKunden();
    delete ohneK7.schritte.K7;
    expect(P.pruefeBerichtJson(JSON.stringify(ohneK7)).ok).toBe(false);
    const ohneW9 = musterKunden();
    delete ohneW9.startschreibvorgaenge["W-9"];
    expect(P.pruefeBerichtJson(JSON.stringify(ohneW9)).ok).toBe(false);
  });

  it("lehnt Zusatzfelder, doppelte Schlüssel, Prototyp-Schlüssel und ungültige Werte ab", () => {
    const extra = { ...musterKunden(), notiz: "Max Mustermann" };
    expect(P.pruefeBerichtJson(JSON.stringify(extra)).ok).toBe(false);

    const k0Extra = musterKunden();
    k0Extra.schritte.K0 = /** @type {any} */ ({ ...k0Extra.schritte.K0, kommentar: "Anna Beispiel GmbH" });
    expect(P.pruefeBerichtJson(JSON.stringify(k0Extra)).ok).toBe(false);

    const k12 = musterKunden();
    k12.schritte.K12 = k12.schritte.K0;
    expect(P.pruefeBerichtJson(JSON.stringify(k12)).ok).toBe(false);

    const w10 = musterKunden();
    w10.startschreibvorgaenge["W-10"] = "schreibt";
    expect(P.pruefeBerichtJson(JSON.stringify(w10)).ok).toBe(false);

    const doppelt = JSON.stringify(musterKunden()).replace('"ergebnis":"bestanden"', '"ergebnis":"fehlgeschlagen","ergebnis":"bestanden"');
    expect(P.pruefeBerichtJson(doppelt).fehler).toContain("$: SCHLUESSEL_DOPPELT");

    const proto = JSON.stringify(musterKunden()).replace('"schema":1,', '"__proto__":{"polluted":true},"schema":1,');
    expect(P.pruefeBerichtJson(proto).fehler).toContain("$: SCHLUESSEL_VERBOTEN");

    const schlecht = [
      ["schema", 2], ["art", "anderer.bericht"], ["releaseId", "v4 r1!"], ["pfad", "sonst"], ["modus", "prod"],
      ["basisCommit", "nicht-hex"], ["kandidatDigest", "ghcr.io/x/y:latest"], ["datum", "2026-02-30T12:00:00Z"],
      ["prueferRolle", "Max Mustermann"], ["ergebnis", "ok"], ["abgebrochenIn", "K99"],
    ];
    for (const [k, v] of schlecht) {
      const b = /** @type {Record<string, unknown>} */ (musterKunden());
      b[k] = v;
      expect(P.pruefeBerichtJson(JSON.stringify(b)).ok, `${k}=${v}`).toBe(false);
    }
  });

  it("lehnt Klarnamen-, Mail-, Pfad-, IP-, Code-, Telefon- und Geheimnis-Muster ab ohne sie zu wiederholen", () => {
    const lockvoegel = [
      "max.mustermann@example.invalid",
      "49170123456789",
      "192.0.2.10",
      "https://example.invalid/daten",
      "/home/max/daten-geheim",
      "C:\\Users\\max\\daten",
      "Anna Beispiel GmbH",
      "Dr. Mustermann",
      "ABCD-EFGH-JKLM",
      "V-12345-67890",
      "CENTRIC_PFEFFER=supergeheim",
      ["-----BEGIN ", "PRIVATE KEY-----"].join(""),
    ];
    for (const l of lockvoegel) {
      expect(P.pruefeKlartextFrei(l).length, l).toBeGreaterThan(0);
      const b = musterKunden();
      b.bemerkungsCodes = [l];
      const f = path.join(T, "bad-pii.json");
      writeFileSync(f, JSON.stringify(b));
      const cli = spawnSync(process.execPath, [CLI, "--json", f], { encoding: "utf8" });
      expect(cli.status, l).toBe(1);
      expect(cli.stdout + cli.stderr, l).not.toContain(l);
    }

    // Unbekannter verschachtelter Schlüsselname darf nicht im Fehlerpfad/stderr landen
    const bKey = /** @type {Record<string, unknown>} */ (musterKunden());
    bKey.geheimSchluessel123 = { a: "max.mustermann@example.invalid" };
    const fKey = path.join(T, "bad-key.json");
    writeFileSync(fKey, JSON.stringify(bKey));
    const rObj = P.pruefeBerichtJson(JSON.stringify(bKey));
    expect(rObj.ok).toBe(false);
    expect(rObj.fehler.join(" ")).not.toContain("geheimSchluessel123");
    expect(rObj.fehler.join(" ")).not.toContain("max.mustermann@example.invalid");
    const rCli = spawnSync(process.execPath, [CLI, "--json", fKey], { encoding: "utf8" });
    expect(rCli.status).toBe(1);
    expect(rCli.stdout + rCli.stderr).not.toContain("geheimSchluessel123");
    expect(rCli.stdout + rCli.stderr).not.toContain("max.mustermann@example.invalid");
  });

  it("lehnt fachliche Widersprüche strikt fail-closed ab", () => {
    const faelle = [
      (b) => { b.modus = "trocken"; },
      (b) => { b.abgebrochenIn = "K4"; },
      (b) => { b.schwaerzungWrapper.angewandt = false; },
      (b) => { b.schwaerzungWrapper.entferntMitStufenwort = 1; b.schwaerzungWrapper.entferntZeilen = 1; },
      (b) => { b.sicherheit.netzGetrennt = false; },
      (b) => { b.sicherheit.datenschutzlaufNichtAn = false; },
      (b) => { b.sicherheit.keineKlarnamenBestaetigt = false; },
      (b) => { b.k4Ergebnisse.abgleich.abweichend = 1; },
      (b) => { b.k4Ergebnisse.abgleich = { gleich: 0, abweichend: 0, fehlend: 0, nachStart: 0, ausgelassen: 1 }; },
      (b) => { b.k4Ergebnisse.betriebskennungenExit = 1; },
      (b) => { b.k4Ergebnisse.migrationsprobeExit = 1; },
      (b) => { b.kandidatDigest = null; },
      (b) => { b.schritte.K4.status = "fehlgeschlagen"; },
      (b) => { b.schritte.K4.exitTatsaechlich = 1; },
      (b) => { b.ergebnis = "abgebrochen"; b.abgebrochenIn = null; },
      (b) => { b.ergebnis = "abgebrochen"; b.abgebrochenIn = "K4"; b.schritte.K4.status = "abgebrochen"; }, // K5 noch bestanden!
      (b) => { b.pfad = "pfad-0-neustart"; b.k4Ergebnisse.k6Notbetrieb = "zulaessig"; },
      (b) => { b.modus = "synthetisch"; b.sicherheit.echtdatenVerwendet = true; },
      (b) => { b.ergebnis = "nicht_ausgefuehrt"; },
    ];
    faelle.forEach((mutate, i) => {
      const b = musterKunden();
      mutate(b);
      expect(P.pruefeBerichtJson(JSON.stringify(b)).ok, `Fall ${i}`).toBe(false);
    });

    expect(P.pruefeBerichtJson("").ok).toBe(false);
    expect(P.pruefeBerichtJson("[]").ok).toBe(false);
    expect(P.pruefeBerichtJson("{").ok).toBe(false);
    expect(P.pruefeBerichtJson("x".repeat(P.MAX_BYTES + 1)).ok).toBe(false);
  });
});

describe("K4-P6: Markdown-Prüfer (ausgefüllt, fail-closed)", () => {
  it("akzeptiert einen gültig ausgefüllten Markdown-Bericht über CLI", () => {
    const f = path.join(T, "gueltig.md");
    writeFileSync(f, musterMarkdown());
    const cli = spawnSync(process.execPath, [CLI, "--markdown", f], { encoding: "utf8" });
    expect(cli.status, cli.stderr).toBe(0);
    expect(cli.stdout).toContain("OK migration.bericht (markdown)");
  });

  it("lehnt offene Platzhalter, fehlende Abschnitte, Klartext-Abweichungen und Klarnamen ab", () => {
    const bad = [
      musterMarkdown().replace("`v4-r1`", "`[release-id]`"),
      musterMarkdown().replace("## 3. K4-Ergebnisse (über K4-P1 geschwärzt)\n", ""),
      musterMarkdown().replace("| K6 | bestanden | 0 | 0 | 1 | OK |\n", ""),
      musterMarkdown() + "\nNotiz: Herr Max Mustermann hat angerufen\n",
      musterMarkdown().replace("`v4-r1`", "`max.mustermann@example.invalid`"),
      musterMarkdown().replace("`v4-r1`", "`192.0.2.1`"),
      musterMarkdown().replace("`bestanden`", "`ok`"),
      musterMarkdown().replace("`ci-synthetisch`", "`Anna Beispiel GmbH`"),
      musterMarkdown() + "\u202e\n",
      musterMarkdown().replace("| W-9 | schreibt_nicht |", "| W-9 | unbekannt |"),
      musterMarkdown().replace("`true`", "`false`"), // netzGetrennt / wrapperAngewandt
    ];
    bad.forEach((txt, i) => {
      const f = path.join(T, `bad-${i}.md`);
      writeFileSync(f, txt);
      const cli = spawnSync(process.execPath, [CLI, "--markdown", f], { encoding: "utf8" });
      expect(cli.status, `bad-${i}`).toBe(1);
      expect(cli.stdout + cli.stderr).not.toContain("Max Mustermann");
      expect(cli.stdout + cli.stderr).not.toContain("max.mustermann@example.invalid");
    });
  });
});
