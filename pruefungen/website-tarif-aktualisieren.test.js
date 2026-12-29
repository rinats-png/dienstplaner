import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import {
  cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pythonFinden } from "../e2e/website.mjs";
import {
  BESTAETIGT_KERN,
  OFFENE_DRIVE_FELDER,
  pruefeDistSauber,
  validiereTarifUebergabe,
} from "../werkzeug/website-tarif-aktualisieren.mjs";

const WURZEL = resolve(import.meta.dirname, "..");
const SKRIPT = join(WURZEL, "werkzeug", "website-tarif-aktualisieren.mjs");
const WEBSITE = join(WURZEL, "website");
const PY = pythonFinden();

/** Synthetischer Prüf-Datensatz (nur im Temp-Test verwendet, kein echter Tarifwert). */
function gueltigeTestEingabe(ueberschreiben = {}) {
  return {
    quelle: "CENTRIC-Betreiberauftrag-2026-12-19.md",
    bestaetigtAm: "2026-12-19",
    buchungAktiv: false,
    pro: {
      grund: 199,
      standorte: 2,
      aktiveMaMax: 250,
      planerInklusive: 4,
      betriebsleiterInklusive: 1,
      paketeInklusive: 0,
      hinweis: "Planung & Lohnübergabe <Test>",
    },
    zusatzPlanerNetto: 29,
    standortStaffel: [
      { bis: 14, zuschlag: 0, label: "bis 14 Personen" },
      { bis: 50, zuschlag: 39, label: "15 – 50 Personen" },
      { bis: null, zuschlag: 89, label: "über 50 Personen" },
    ],
    jahresvorauszahlungProzent: 12,
    ...ueberschreiben,
  };
}

describe("website-tarif-aktualisieren: Validierung", () => {
  it("akzeptiert vollständigen bestätigten Datensatz und übernimmt bestätigten Basis/Enterprise-Kern", () => {
    const r = validiereTarifUebergabe(gueltigeTestEingabe());
    expect(r.ok, r.fehler.join("; ")).toBe(true);
    expect(r.normalisiert.buchungAktiv).toBe(false);
    expect(r.normalisiert.status).toBe("bestaetigt");
    expect(r.normalisiert.tarife[0].grund).toBe(BESTAETIGT_KERN.basis.grund);
    expect(r.normalisiert.tarife[1].preisStatus).toBe("bestaetigt");
    expect(r.normalisiert.tarife[2].grund).toBe(BESTAETIGT_KERN.enterprise.grund);
    expect(r.normalisiert.tarife[2].paketeInklusive).toBe(2);
    expect(r.normalisiert.jahresvorauszahlungProzent).toBe(12);
    expect(r.normalisiert.jahresvorauszahlungHinweis).toContain("12 %");
  });

  it("erkennt explizit bestätigte 0 % Jahresvorauszahlung ohne Rabatt zu erfinden", () => {
    const r = validiereTarifUebergabe(gueltigeTestEingabe({ jahresvorauszahlungProzent: 0 }));
    expect(r.ok).toBe(true);
    expect(r.normalisiert.jahresvorauszahlungHinweis).toContain("0 %");
  });

  it("weist fehlende, null-wertige oder Platzhalter-Felder fail-closed ab", () => {
    const ohnePro = gueltigeTestEingabe();
    delete ohnePro.pro;
    expect(validiereTarifUebergabe(ohnePro).ok).toBe(false);

    expect(validiereTarifUebergabe(gueltigeTestEingabe({
      pro: { ...gueltigeTestEingabe().pro, aktiveMaMax: null },
    })).ok).toBe(false);

    expect(validiereTarifUebergabe(gueltigeTestEingabe({
      quelle: "TODO_BETREIBERAUFTRAG_2026_12_19",
    })).ok).toBe(false);

    expect(validiereTarifUebergabe(gueltigeTestEingabe({
      jahresvorauszahlungProzent: null,
    })).ok).toBe(false);

    expect(validiereTarifUebergabe(gueltigeTestEingabe({
      jahresvorauszahlungProzent: "15",
    })).ok).toBe(false);

    expect(validiereTarifUebergabe(gueltigeTestEingabe({
      jahresvorauszahlungProzent: 55,
    })).ok).toBe(false);

    expect(validiereTarifUebergabe(gueltigeTestEingabe({
      pro: { ...gueltigeTestEingabe().pro, hinweis: "offen bis Freigabe" },
    })).ok).toBe(false);
  });

  it("weist aktivierte Online-Buchung, verletzte Monotonie und fehlerhafte Standortstaffel ab", () => {
    expect(validiereTarifUebergabe(gueltigeTestEingabe({ buchungAktiv: true })).ok).toBe(false);
    expect(validiereTarifUebergabe(gueltigeTestEingabe({
      pro: { ...gueltigeTestEingabe().pro, grund: 600 },
    })).ok).toBe(false);
    expect(validiereTarifUebergabe(gueltigeTestEingabe({
      pro: { ...gueltigeTestEingabe().pro, aktiveMaMax: 300 },
    })).ok).toBe(false);
    expect(validiereTarifUebergabe(gueltigeTestEingabe({
      standortStaffel: [
        { bis: 40, zuschlag: 29, label: "bis 40" },
        { bis: 20, zuschlag: 49, label: "falsch sortiert" },
        { bis: null, zuschlag: 79, label: "darüber" },
      ],
    })).ok).toBe(false);
    expect(validiereTarifUebergabe(gueltigeTestEingabe({
      standortStaffel: [{ bis: 40, zuschlag: 29, label: "ohne null-Ende" }],
    })).ok).toBe(false);
    expect(validiereTarifUebergabe(gueltigeTestEingabe({
      standortStaffel: [{ bis: null, zuschlag: -5, label: "negativ" }],
    })).ok).toBe(false);
  });

  it("schützt bestätigte Basis/Enterprise-Werte ohne ausdrückliche Freigabe-Option", () => {
    const geaendert = gueltigeTestEingabe({
      basis: { ...BESTAETIGT_KERN.basis, grund: 69 },
    });
    expect(validiereTarifUebergabe(geaendert).ok).toBe(false);
    expect(validiereTarifUebergabe(geaendert, { basisEnterpriseUeberschreiben: true }).ok).toBe(true);
  });
});

describe("website-tarif-aktualisieren: CLI, Dry-Run und build.py --tarifvorschau", () => {
  it("--pruefen läuft sauber auf aktuellem website/-Stand und meldet offene Drive-Felder", () => {
    const r = spawnSync(process.execPath, [SKRIPT, "--pruefen", "--json"], { encoding: "utf8" });
    expect(r.status, r.stderr).toBe(0);
    const daten = JSON.parse(r.stdout);
    expect(daten.ok).toBe(true);
    /* W-WEB-03: 39 Dateien (+danke.html, +assets/ads-config.js, +assets/consent-ads.js). */
    expect(daten.dateienStd).toBe(39);
    expect(daten.dateienVor).toBe(39);
    expect(daten.distShaStdGleich).toBe(true);
    expect(daten.vorschauAktivImHtml).toBe(true);
    expect(daten.buchungAktiv).toBe(false);
    expect(daten.funde).toEqual([]);
    expect(daten.offeneFelder).toEqual([]);
  });

  it("--dry-run prüft Übergabe ohne Dateien zu ändern; --anwenden aktualisiert Kopie + DIST-SHA256 atomar", () => {
    const tmp = mkdtempSync(join(tmpdir(), "tarif-handoff-"));
    try {
      const webKopie = join(tmp, "website");
      cpSync(WEBSITE, webKopie, { recursive: true });
      const eingabePfad = join(tmp, "eingabe.json");
      writeFileSync(eingabePfad, JSON.stringify(gueltigeTestEingabe()), "utf8");

      const vorherVorschau = readFileSync(join(webKopie, "tarife-vorschau.json"), "utf8");
      const vorherSha = readFileSync(join(webKopie, "DIST-SHA256"), "utf8");

      const dry = spawnSync(
        process.execPath,
        [SKRIPT, "--eingabe", eingabePfad, "--ziel-website", webKopie, "--dry-run", "--json"],
        { encoding: "utf8" },
      );
      expect(dry.status, dry.stderr).toBe(0);
      expect(readFileSync(join(webKopie, "tarife-vorschau.json"), "utf8")).toBe(vorherVorschau);
      expect(readFileSync(join(webKopie, "DIST-SHA256"), "utf8")).toBe(vorherSha);

      const apply = spawnSync(
        process.execPath,
        [SKRIPT, "--eingabe", eingabePfad, "--ziel-website", webKopie, "--anwenden", "--dist-modus=vorschau", "--json"],
        { encoding: "utf8" },
      );
      expect(apply.status, apply.stderr).toBe(0);
      const applyOut = JSON.parse(apply.stdout);
      expect(applyOut.ok).toBe(true);
      expect(applyOut.dateien).toBe(39);

      const nachherVorschau = JSON.parse(readFileSync(join(webKopie, "tarife-vorschau.json"), "utf8"));
      expect(nachherVorschau.status).toBe("bestaetigt");
      expect(nachherVorschau.buchungAktiv).toBe(false);
      expect(nachherVorschau.tarife.find((t) => t.id === "pro").grund).toBe(199);

      const nachherSha = readFileSync(join(webKopie, "DIST-SHA256"), "utf8");
      expect(nachherSha.includes("\r")).toBe(false);
      expect(nachherSha.trim().split("\n").length).toBe(39);
      expect(nachherSha).not.toBe(vorherSha);

      const check = spawnSync(
        process.execPath,
        [SKRIPT, "--pruefen", "--ziel-website", webKopie, "--json"],
        { encoding: "utf8" },
      );
      const checkOut = JSON.parse(check.stdout);
      expect(checkOut.offeneFelder).toEqual([]);
      expect(checkOut.funde).toEqual([]);

      // build.py --tarifvorschau escapt Sonderzeichen und zeigt neue Zusatzfelder
      const dist = join(tmp, "dist");
      const b = spawnSync(PY, ["-B", "-I", join(webKopie, "build.py"), "--tarifvorschau"], {
        env: { ...process.env, CENTRIC_OUT: dist, PYTHONDONTWRITEBYTECODE: "1" },
        encoding: "utf8",
      });
      expect(b.status, b.stderr).toBe(0);
      const html = readFileSync(join(dist, "preise.html"), "utf8");
      expect(html).toContain("Planung &amp; Lohnübergabe &lt;Test&gt;");
      expect(html).toContain("29 € netto je zusätzlichem Planer und Monat");
      expect(html).toContain("15 – 50 Personen: 39 €");
      expect(html).toContain("12 % Nachlass bei Jahresvorauszahlung (bestätigt).");
      expect(html).toContain("89 € <span>netto je Monat (bestätigt)</span>");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("build.py --tarifvorschau stimmt byte-gleich mit CENTRIC_TARIFVORSCHAU=1 überein und bricht bei buchungAktiv=true ab", () => {
    const tmp = mkdtempSync(join(tmpdir(), "tarif-build-"));
    try {
      const outEnv = join(tmp, "env");
      const outFlag = join(tmp, "flag");
      const rEnv = spawnSync(PY, ["-B", "-I", join(WEBSITE, "build.py")], {
        env: { ...process.env, CENTRIC_OUT: outEnv, CENTRIC_TARIFVORSCHAU: "1", PYTHONDONTWRITEBYTECODE: "1" },
        encoding: "utf8",
      });
      const rFlag = spawnSync(PY, ["-B", "-I", join(WEBSITE, "build.py"), "--tarifvorschau"], {
        env: { ...process.env, CENTRIC_OUT: outFlag, PYTHONDONTWRITEBYTECODE: "1" },
        encoding: "utf8",
      });
      expect(rEnv.status, rEnv.stderr).toBe(0);
      expect(rFlag.status, rFlag.stderr).toBe(0);
      expect(readFileSync(join(outFlag, "preise.html"), "utf8")).toBe(readFileSync(join(outEnv, "preise.html"), "utf8"));

      // Negativprobe: buchungAktiv=true -> fail-closed
      const webKopie = join(tmp, "web-bad");
      cpSync(WEBSITE, webKopie, { recursive: true });
      const badJson = JSON.parse(readFileSync(join(webKopie, "tarife-vorschau.json"), "utf8"));
      badJson.buchungAktiv = true;
      writeFileSync(join(webKopie, "tarife-vorschau.json"), JSON.stringify(badJson), "utf8");
      const rBad = spawnSync(PY, ["-B", "-I", join(webKopie, "build.py"), "--tarifvorschau"], {
        env: { ...process.env, CENTRIC_OUT: join(tmp, "dist-bad"), PYTHONDONTWRITEBYTECODE: "1" },
        encoding: "utf8",
      });
      expect(rBad.status).not.toBe(0);
      expect(rBad.stderr).toContain("buchungAktiv muss false sein");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("pruefeDistSauber erkennt sk-[_-], AIza, github_pat_, AKIA/ASIA, Bearer und PRIVATE KEY", () => {
    const tmp = mkdtempSync(join(tmpdir(), "tarif-secret-"));
    try {
      const muster = [
        ["sk-proj", "-", "FakeKey0123456789abcdef"].join(""),
        ["sk-ant", "-", "FakeKey0123456789abcdef"].join(""),
        ["AIza", "SyFakeTestKey0123456789abcdef"].join(""),
        ["ghp", "_", "FakeToken0123456789abcdef"].join(""),
        ["github_pat", "_", "FakeToken0123456789abcdef"].join(""),
        ["AK", "IA", "0123456789ABCDEF"].join(""),
        ["AS", "IA", "0123456789ABCDEF"].join(""),
        ["Bearer", " ", "abc123def456ghi+/="].join(""),
        ["-----BEGIN ", "PRIVATE KEY-----"].join(""),
      ];
      writeFileSync(join(tmp, "ok.html"), "<p>ticket-2026-1234</p>", "utf8");
      expect(pruefeDistSauber(tmp).funde).toEqual([]);
      for (let i = 0; i < muster.length; i += 1) {
        const d = mkdtempSync(join(tmp, `case-${i}-`));
        writeFileSync(join(d, "test.txt"), `wert ${muster[i]} ende`, "utf8");
        expect(pruefeDistSauber(d).funde.length, `case-${i}`).toBeGreaterThan(0);
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
