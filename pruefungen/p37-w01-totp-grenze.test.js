/* ==========================================================================
   P37-W01 — TOTP-Fenstergrenze (RFC 6238 ±1) in p1-abnahme-*.test.js
   // zeit-ok: prüft TOTP-Fenstergrenz-Quellcode statisch (Date.now nur als String-Assertion, alle Zeitstempel sind fest).

   Prüft die Schrittwahl-Logik über 30-s-Fenstergrenzen hinweg (insb. 29,9 s,
   0,15 s, mehrere aufeinanderfolgende Aufrufe im selben Slot und nach
   Slot-Wechsel) sowie den statischen Vertrag aller sechs p1-abnahme-Suiten.
   c09-totp-preis-rabatt.test.js bleibt unberührt (prüft abgelaufenen Code).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { schrittZu } from "../server/lib/zweifaktor.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");

const SECHS_SUITE_DATEIEN = [
  "pruefungen/p1-abnahme-integration-kern-2.test.js",
  "pruefungen/p1-abnahme-integration-kern.test.js",
  "pruefungen/p1-abnahme-ausgeliefert.test.js",
  "pruefungen/p1-abnahme-ausgeliefert-2.test.js",
  "pruefungen/p1-abnahme-rest-a.test.js",
  "pruefungen/p1-abnahme-rest-b.test.js",
];

function waehleTotpSchritt(konto, jetztMs) {
  const jetzt = schrittZu(jetztMs);
  const boden = konto.letzterSchritt >= 0 ? jetzt : jetzt - 1;
  const s = Math.max(konto.letzterSchritt + 1, boden);
  konto.letzterSchritt = s;
  return s;
}

describe("P37-W01 — TOTP-Schrittwahl an 30-s-Fenstergrenzen", () => {
  it("liefert für bestätigen (jetzt-1) und login (jetzt) gültige RFC-6238-±1-Schritte", () => {
    const k = { letzterSchritt: -1 };
    const t0 = 1_766_700_000_000; // exakt auf 30-s-Grenze (restMs = 30_000)
    const sBasis = schrittZu(t0);

    const s1 = waehleTotpSchritt(k, t0 + 150);
    const s2 = waehleTotpSchritt(k, t0 + 200);
    expect(s1).toBe(sBasis - 1);
    expect(s2).toBe(sBasis);
    expect(Math.abs(s1 - sBasis)).toBeLessThanOrEqual(1);
    expect(Math.abs(s2 - sBasis)).toBeLessThanOrEqual(1);
  });

  it("hält 3. Aufruf im selben Slot auf sBasis+1 und springt bei +1/+2 Slots sauber weiter", () => {
    const t0 = 1_766_700_000_000;
    const sBasis = schrittZu(t0);

    // 3. Aufruf im selben Slot -> sBasis + 1 (weiterhin innerhalb ±1)
    const kSelber = { letzterSchritt: -1 };
    expect(waehleTotpSchritt(kSelber, t0 + 150)).toBe(sBasis - 1);
    expect(waehleTotpSchritt(kSelber, t0 + 250)).toBe(sBasis);
    expect(waehleTotpSchritt(kSelber, t0 + 400)).toBe(sBasis + 1);

    // 3. Aufruf im nächsten Slot (+1) -> sBasis + 1 (= neuer jetzt-Schritt)
    const kNaechster = { letzterSchritt: -1 };
    expect(waehleTotpSchritt(kNaechster, t0 + 150)).toBe(sBasis - 1);
    expect(waehleTotpSchritt(kNaechster, t0 + 250)).toBe(sBasis);
    expect(waehleTotpSchritt(kNaechster, t0 + 30_150)).toBe(sBasis + 1);

    // 3. Aufruf zwei Slots später (+2) -> sBasis + 2 (= neuer jetzt-Schritt)
    const kPlus2 = { letzterSchritt: -1 };
    expect(waehleTotpSchritt(kPlus2, t0 + 150)).toBe(sBasis - 1);
    expect(waehleTotpSchritt(kPlus2, t0 + 250)).toBe(sBasis);
    expect(waehleTotpSchritt(kPlus2, t0 + 60_150)).toBe(sBasis + 2);
  });

  it("berechnet Wartezeit nahe der 30-s-Grenze (29_900 ms) korrekt über die Grenze hinaus", () => {
    const tGrenz = 1_766_700_000_000 + 29_900;
    const restMs = 30_000 - (tGrenz % 30_000);
    expect(restMs).toBe(100);
    expect(restMs < 6_000).toBe(true);
    const nachWarten = tGrenz + restMs + 150;
    expect(schrittZu(nachWarten)).toBe(schrittZu(tGrenz) + 1);
    expect(nachWarten % 30_000).toBe(150);

    const k = { letzterSchritt: -1 };
    const s1 = waehleTotpSchritt(k, nachWarten);
    expect(s1).toBe(schrittZu(nachWarten) - 1);
  });

  it("verifiziert Boundary-Guard in allen 6 p1-abnahme-*.test.js ohne altes letzterSchritt = schrittZu - 2", () => {
    for (const rel of SECHS_SUITE_DATEIEN) {
      const txt = readFileSync(path.join(WURZEL, rel), "utf8");
      expect(txt, rel).not.toContain("konto.letzterSchritt = schrittZu(Date.now()) - 2;");
      expect(txt, rel).toContain("const boden = konto.letzterSchritt >= 0 ? jetzt : jetzt - 1;");
      expect(txt, rel).toContain("const restMs = 30_000 - (Date.now() % 30_000);");
      expect(txt, rel).toContain("if (restMs < 6_000)");
      expect(txt, rel).toContain("konto.letzterSchritt = -1;");
    }
  });
});
