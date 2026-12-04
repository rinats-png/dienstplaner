/* W88: Ablaufblatt E-8/Deploy nach der Entscheidung 04.12.2026 19:00 (F14a, F14c, F14d, F14e, F14b). Nur Dokumentprüfung. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const WURZEL = path.resolve(import.meta.dirname, "..");
const blatt = readFileSync(path.join(WURZEL, "docs", "acc45", "ABLAUF-E8-DEPLOY.md"), "utf8");
const bh = readFileSync(path.join(WURZEL, "docs", "BETRIEBSHANDBUCH.md"), "utf8");
const ENTSCHEIDUNG = "ENTSCHEIDUNG-BETREIBER-2026-12-04-1900.md";
const abschnitt = (titel) => {
  const i = blatt.indexOf(titel);
  expect(i, titel).toBeGreaterThanOrEqual(0);
  const rest = blatt.slice(i + titel.length);
  const j = rest.search(/^## /m);
  return j < 0 ? rest : rest.slice(0, j);
};

describe("F14a Digest-Vorgabe vorläufig ausgesetzt, Protokollvorlage", () => {
  it("Blatt und Betriebshandbuch nennen die Aussetzung mit Verweis auf die Entscheidung", () => {
    for (const t of [blatt, bh]) {
      expect(t).toMatch(/vorläufig ausgesetzt/);
      expect(t).toContain(ENTSCHEIDUNG);
      expect(t).toMatch(/F14a/);
    }
  });

  it("Vorlage enthält Quellcommit, Basisimage aus dem Dockerfile, Image-ID, Registry-Digest keiner, Prüfergebnisse, Rückweg", () => {
    const v = abschnitt("## 11. Deploy-Protokoll (Vorlage, F14a)");
    for (const muss of [/Quellcommit/, /Basisimage/, /Dockerfile/, /Image-ID/, /Registry-Digest: keiner \(lokal gebaut\)/,
      /Prüfergebnisse/, /haertung-pruefen\.sh config/, /haertung-pruefen\.sh container/, /Rückweg/])
      expect(v, String(muss)).toMatch(muss);
    /* die Vorlage selbst (eingerückter Block) enthält das Wort nicht; davor steht nur das Verbot */
    const vorlage = v.split("\n").filter((z) => /^ {4}/.test(z)).join("\n");
    expect(vorlage).toMatch(/^ {4}Deploy-Protokoll/m);
    expect(vorlage).not.toMatch(/Registry-verifiziert/i);
  });

  it("„Registry-verifiziert“ steht im Blatt nur als Verbot", () => {
    for (const z of blatt.split("\n").filter((x) => /registry-verifiziert/i.test(x))) expect(z).toMatch(/\bnie\b/i);
  });
});

describe("F14e im Blatt verankert", () => {
  it("Prüfschritt vor der Umschaltung und nach dem Start, Abbruch bei Abweichung", () => {
    const s4 = abschnitt("## 4. Gebündeltes Deploy (KO)");
    expect(s4).toMatch(/haertung-pruefen\.sh config/);
    expect(s4).toMatch(/haertung-pruefen\.sh container/);
    expect(s4).toMatch(/keine Umschaltung/);
    expect(abschnitt("## 3. `CENTRIC_ADMIN` entfernen")).toMatch(/haertung-pruefen\.sh (config|container)/);
  });

  it("W-2: die offene Dateiliste von freigabe-lib.sh ist bereinigt", () => {
    const w2 = blatt.slice(blatt.indexOf("- **W-2"), blatt.indexOf("- **W-3"));
    expect(w2).toMatch(/F14e/);
    expect(w2).not.toMatch(/geändert\s+ist nichts/);
  });
});

describe("F14c/F14d Sicherungen und Klartext-Rückwegsatz", () => {
  const s = () => abschnitt("## 12. Sicherungen und Rückwegsatz (F14c, F14d)");

  it("je Sicherung Zwecke mit den fünf Nachweisen", () => {
    for (const muss of [/Vollständigkeit/, /Wiederherstellbarkeit/, /Aufbewahrung/, /Verschlüsselung/, /Gültigkeit/, /F14c/]) expect(s()).toMatch(muss);
  });

  it(".vor-…: zeitlich begrenzt, 700/600, nicht öffentlich; verschlüsselte Ersatzsicherung mit Probe; keine Löschung ohne Nachweis und Freigabe", () => {
    for (const muss of [/\.vor-<ST>/, /700/, /600/, /zeitlich begrenzt/, /nicht öffentlich/, /rueckweg-sichern\.sh/,
      /pruefen --gegen/, /Wiederherstellungsprobe/, /Keine Löschung ohne/, /Freigabe des Betreibers/, /F14d/])
      expect(s(), String(muss)).toMatch(muss);
  });

  it("W-7 und W-8 verweisen auf die Entscheidung", () => {
    const w7 = blatt.slice(blatt.indexOf("- **W-7"), blatt.indexOf("- **W-8"));
    const w8 = blatt.slice(blatt.indexOf("- **W-8"));
    expect(w7).toMatch(/F14c/);
    expect(w8).toMatch(/F14d/);
  });
});

describe("F14b im Blatt", () => {
  it("Schritt 7 und W-4 nennen den verdeckten Eingabeweg", () => {
    expect(abschnitt("## 7. W64-Modulprüfung (BE)")).toMatch(/--schluessel-stdin/);
    const w4 = blatt.slice(blatt.indexOf("- **W-4"), blatt.indexOf("- **W-5"));
    expect(w4).toMatch(/F14b/);
  });

  it("keine Codes oder Schlüsselwerte im Blatt", () => {
    expect(blatt).not.toMatch(/\b[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}\b/);
    expect(blatt).not.toMatch(/CENTRIC_ADMIN=\S/);
  });
});
