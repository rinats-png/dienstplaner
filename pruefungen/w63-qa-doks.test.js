import { describe, it, expect } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  ERLAUBTE_STATUS,
  KONSOLIDIERTE_REVISION,
  MATRIX_DATEI,
  NEUE_ROUTEN_W62_W68,
  NEUE_UI_BEREICHE_W62_W68,
  baueFunktionsmatrix,
  klasseZuStatus,
  pruefeKeineGeheimnisse,
} from "../werkzeug/qa-doks/funktionsmatrix.mjs";
import {
  UEBERGABE_DATEI,
  PRUEFERGEBNISSE_DATEI,
  baueUebergabeMd,
  bauePruefergebnisseMd,
} from "../werkzeug/qa-doks/uebergabe-schreiben.mjs";

function beispielDaten() {
  return {
    inventar: {
      meta: { stand: "2026-12-19T05:03+01:00", gesamt_eintraege: 4 },
      einteilung: {
        A: [{ id: "anmeldung-2fa", name: "Anmeldung", kategorie: "Kern", klasse_1217: "A", deploy: "prod", grund: "live" }],
        B: [{ id: "erstleitung-streng", name: "Erstleitung", kategorie: "Betrieb", klasse_1217: "B", deploy: "prod", grund: "aus" }],
        C: [{ id: "rechtliches", name: "Rechtliches", kategorie: "Recht", klasse_1217: "C", deploy: "prod", grund: "teilweise" }],
        D: [],
        E: [],
        F: [],
        G: [{ id: "selbststart", name: "Selbststart", kategorie: "Recht", klasse_1217: "G", deploy: "prod", grund: "gate" }],
        H: [],
      },
    },
    status: {
      stand: "2026-12-19T19:19+01:00",
      crystal_1_5: { w60_w61_nachzug: "PR #753 offen" },
      qualitaetssteuerung: {
        inventar_139_sechs_kennzahlen: {
          vollstaendig_live: "125 von 139",
          tatsaechlich_kundenseitig_nutzbar: "121 von 139 (erweitert 124/135 = 91,85 % streng)",
          teilweise_nutzbar: "4 von 139",
          deaktiviert: "6 von 139",
          unvollstaendig: "2 von 139",
        },
      },
    },
    produktion: {
      gemessen_am: "2026-12-19T19:10+01:00",
      app: {
        revision: "354a2f67580af250b81b19a58506f4e479fca18c",
        deploy_nr: 28,
        design: "CENTRIC Crystal 1.5",
        restore_probe: "2630/2630 gleich",
        rollbacks: 0,
        live_check_crystal15: "OK 4/4",
        live_check_w32: "OK",
      },
      website: { revision: "49301903feb307d41b59ccbba8c8ce7f930e38ca" },
    },
  };
}

describe("w63-qa-doks: Funktionsmatrix und Übergabepaket", () => {
  it("mappt alle Inventarklassen A–H auf den erlaubten Status-Enum", () => {
    for (const k of ["A", "B", "C", "D", "E", "F", "G", "H"]) {
      expect(ERLAUBTE_STATUS).toContain(klasseZuStatus(k));
    }
    expect(() => klasseZuStatus("Z")).toThrow(/Unbekannte Inventarklasse/);
  });

  it("trennt historische Inventarbasis strikt von neuen P1–P4-Paketen und hält Schema ein", () => {
    const { inventar, status, produktion } = beispielDaten();
    const m = baueFunktionsmatrix({ inventar, status, produktion, erzeugtAm: "2026-12-20T00:00:00Z" });
    expect(m.schema_version).toBe("1.0.0");
    expect(m.basis_inventar).toHaveLength(4);
    expect(m.zusammenfassung.basis_gesamt).toBe(4);
    expect(m.zusammenfassung.basis_nach_status.produktiv).toBe(2);
    expect(m.zusammenfassung.basis_nach_status.deaktiviert).toBe(1);
    expect(m.zusammenfassung.basis_nach_status.blockiert_extern).toBe(1);
    expect(m.neue_funktionen_p1_bis_p4.length).toBeGreaterThan(5);
    const basisIds = new Set(m.basis_inventar.map((e) => e.id));
    for (const p of m.neue_funktionen_p1_bis_p4) {
      expect(basisIds.has(p.id), `Doppelte ID zwischen Basis und Neu: ${p.id}`).toBe(false);
      expect(ERLAUBTE_STATUS).toContain(p.status);
    }
    expect(m.basis_inventar.find((e) => e.id === "rechtliches")?.teilweise_nutzbar).toBe(true);
    expect(m.quellen.referenz_revision).toBe(KONSOLIDIERTE_REVISION);
    expect(m.zusammenfassung.altbasis_135_139_status_json?.tatsaechlich_kundenseitig_nutzbar).toContain("124/135");
  });

  it("führt alle 36 neuen W62–W68-Routen, 5 UI-Bereiche + QA-Testausgang und Performance-Sprünge auf", () => {
    const { inventar, status, produktion } = beispielDaten();
    const m = baueFunktionsmatrix({ inventar, status, produktion, erzeugtAm: "2026-12-20T00:00:00Z" });
    expect(NEUE_ROUTEN_W62_W68).toHaveLength(36);
    expect(new Set(NEUE_ROUTEN_W62_W68.map((r) => r.pfad)).size).toBe(36);
    const paketIds = new Set(m.neue_funktionen_p1_bis_p4.map((p) => p.id));
    for (const r of NEUE_ROUTEN_W62_W68) {
      expect(paketIds.has(r.paket_id), `Unbekannte paket_id ${r.paket_id} für ${r.pfad}`).toBe(true);
      expect(r.methoden.length).toBeGreaterThan(0);
    }
    expect(NEUE_UI_BEREICHE_W62_W68).toHaveLength(6);
    const summeRouten = NEUE_UI_BEREICHE_W62_W68.reduce((s, u) => s + u.routen_anzahl, 0);
    expect(summeRouten).toBe(36);
    const pflege = m.performance_messwerte_w66_w67.module.find((x) => x.modul === "modul-pflegequal.mjs");
    const bereit = m.performance_messwerte_w66_w67.module.find((x) => x.modul === "modul-bereitschaftsdienst.mjs");
    expect(pflege?.faktor).toBe(100.61);
    expect(bereit?.faktor).toBe(37.95);
    expect(m.performance_messwerte_w66_w67.enterprise_499ma_browser_start.warm_nachher_ms).toBe(5592);
    const blockerIds = m.externe_blocker.map((b) => b.id);
    expect(blockerIds).toContain("drive-tarifdokument");
    expect(blockerIds).toContain("dns-qa-subdomain");
  });

  it("erkennt Geheimnismuster und lokale Pfade fail-closed", () => {
    expect(pruefeKeineGeheimnisse("Alles sauber mit <QA_URL>", "Probe")).toBe(true);
    expect(() => pruefeKeineGeheimnisse("Authorization: Bearer abcdefghijklmnopqrstuvwxyz", "Probe")).toThrow(/bearer-token/);
    expect(() => pruefeKeineGeheimnisse(["key=sk", "1234567890abcdefghijklmnop"].join("-"), "Probe")).toThrow(/openai-key/);
    expect(() => pruefeKeineGeheimnisse(["token=ghp", "1234567890abcdefghijklmnop"].join("_"), "Probe")).toThrow(/github-token/);
    expect(() => pruefeKeineGeheimnisse(["-----BEGIN", "RSA PRIVATE KEY-----"].join(" "), "Probe")).toThrow(/private-key/);
    expect(() => pruefeKeineGeheimnisse(["passwort", "GeheimWert123"].join("="), "Probe")).toThrow(/hardcoded-secret/);
    expect(() => pruefeKeineGeheimnisse(["totp", "seed=JBSWY3DPEHPK3PXP"].join("_"), "Probe")).toThrow(/totp-seed/);
    expect(() => pruefeKeineGeheimnisse("Pfad: " + ["", "home", "beispiel", "datei.txt"].join("/"), "Probe")).toThrow(/lokaler-pfad/);
  });

  it("erzeugt beide Markdown-Entwürfe mit expliziten Platzhaltern, ohne Geheimnisse und ohne erfundene Werte", () => {
    const { inventar, status, produktion } = beispielDaten();
    const matrix = baueFunktionsmatrix({ inventar, status, produktion, erzeugtAm: "2026-12-20T00:00:00Z" });
    const uebergabe = baueUebergabeMd({ matrix, produktion });
    const ergebnisse = bauePruefergebnisseMd({ matrix, produktion });

    for (const p of ["<QA_URL>", "<QA_TESTREVISION>", "<TEST_VS_PROD_ABWEICHUNGEN>", "<PREISRECHNER_VERSION>", "<NAVIGATIONSWEGE_OFFEN>"]) {
      expect(uebergabe, `Platzhalter ${p}`).toContain(p);
      expect(ergebnisse, `Platzhalter ${p}`).toContain(p);
    }
    expect(uebergabe).toContain("Offen bis vollständiges Tarif-/Drive-Dokument vorliegt");
    expect(uebergabe).toContain("deaktiviert");
    expect(uebergabe).toContain("2d8f6051d");
    expect(uebergabe).toContain("100.61×");
    expect(uebergabe).toContain("37.95×");
    expect(uebergabe).toContain("5592 ms");
    expect(uebergabe).toContain("qa.centric-dienstplanung.de");
    expect(uebergabe).toContain("CENTRIC-Betreiberauftrag-2026-12-19.md");
    expect(ergebnisse).toContain("36 neue Routen");
    expect(pruefeKeineGeheimnisse(uebergabe, UEBERGABE_DATEI)).toBe(true);
    expect(pruefeKeineGeheimnisse(ergebnisse, PRUEFERGEBNISSE_DATEI)).toBe(true);
  });

  it("CLI schreibt alle drei Dateien deterministisch in ein Zielverzeichnis", () => {
    const dir = mkdtempSync(join(tmpdir(), "w63-qa-doks-"));
    try {
      const quelle = join(dir, "q");
      const ziel = join(dir, "z");
      const { inventar, status, produktion } = beispielDaten();
      spawnSync("mkdir", ["-p", quelle]);
      writeFileSync(join(quelle, "INVENTAR-139-AKTUELL.json"), JSON.stringify(inventar));
      writeFileSync(join(quelle, "STATUS.json"), JSON.stringify(status));
      writeFileSync(join(quelle, "PRODUKTION.json"), JSON.stringify(produktion));
      const r = spawnSync(process.execPath, ["werkzeug/qa-doks/uebergabe-schreiben.mjs", "--quelle", quelle, "--ziel", ziel], { encoding: "utf8" });
      expect(r.status, r.stderr).toBe(0);
      const parsed = JSON.parse(readFileSync(join(ziel, MATRIX_DATEI), "utf8"));
      expect(parsed.zusammenfassung.basis_gesamt).toBe(4);
      expect(readFileSync(join(ziel, UEBERGABE_DATEI), "utf8")).toContain("QA-Übergabe");
      expect(readFileSync(join(ziel, PRUEFERGEBNISSE_DATEI), "utf8")).toContain("QA-Prüfergebnisse");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
