import { describe, it, expect } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  ERLAUBTE_STATUS,
  MATRIX_DATEI,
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
    status: { stand: "2026-12-19T15:28+01:00", crystal_1_5: { w60_w61_nachzug: "PR #752 offen" } },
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
  });

  it("erkennt Geheimnismuster fail-closed", () => {
    expect(pruefeKeineGeheimnisse("Alles sauber mit <QA_URL>", "Probe")).toBe(true);
    expect(() => pruefeKeineGeheimnisse("Authorization: Bearer abcdefghijklmnopqrstuvwxyz", "Probe")).toThrow(/bearer-token/);
    expect(() => pruefeKeineGeheimnisse(["key=sk", "1234567890abcdefghijklmnop"].join("-"), "Probe")).toThrow(/openai-key/);
    expect(() => pruefeKeineGeheimnisse(["token=ghp", "1234567890abcdefghijklmnop"].join("_"), "Probe")).toThrow(/github-token/);
    expect(() => pruefeKeineGeheimnisse(["-----BEGIN", "RSA PRIVATE KEY-----"].join(" "), "Probe")).toThrow(/private-key/);
    expect(() => pruefeKeineGeheimnisse("passwort=GeheimWert123", "Probe")).toThrow(/hardcoded-secret/);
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
