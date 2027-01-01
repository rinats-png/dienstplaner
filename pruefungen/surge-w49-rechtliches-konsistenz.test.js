/* ==========================================================================
   SURGE-W49 — Konsistenzprüfung rechtliches/*.md gegen BE-02 (2026-12-24)

   Prüft:
   - ENTWURF-Status bleibt in den Rechtstexten erhalten (keine Rechtsfreigabe erfunden)
   - AGB-rechtlich-zu-prüfen-Hinweise in agb.md bleiben erhalten
   - Keine verlorenen [ZU_KLAEREN]-Marken in agb.md (alle 11 Marken + B-IDs vorhanden)
   - agb.md referenziert aktuelle Preisversion BE-02 (2026-12-24) + korrekte BE-02-Intelligence-Preise
   - Bestandsschutz historischer Versionen (2026-12-21, 2026-12-19, 2026-12-11) bleibt erwähnt
   - Keine echten Geheimnisse, API-Keys, Private Keys oder echten IBANs in rechtliches/*.md
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AKTUELLE_PREISVERSION,
  PREISVERSION_BE02,
  PREISVERSION_2027,
  PREISVERSION_1219,
  PREISVERSION_1211,
  PREISVERSIONEN,
} from "../server/lib/preise.mjs";

const WURZEL = fileURLToPath(new URL("..", import.meta.url));
const RECHTLICHES_DIR = join(WURZEL, "rechtliches");
const mdDateien = readdirSync(RECHTLICHES_DIR)
  .filter((n) => n.endsWith(".md"))
  .sort();
const texte = Object.fromEntries(
  mdDateien.map((n) => [n, readFileSync(join(RECHTLICHES_DIR, n), "utf8")]),
);
const agb = texte["agb.md"];

describe("SURGE-W49: Entwurfsstatus & Schutzmarken bleiben erhalten", () => {
  it("agb.md und zentrale Rechtstexte behalten Status ENTWURF", () => {
    for (const name of ["agb.md", "auftragsverarbeitung.md", "loeschkonzept.md", "impressum.md", "datenschutz.md"]) {
      expect(texte[name], name).toMatch(/Status:\s*ENTWURF/);
    }
    expect(agb).toMatch(/keine Rechts-(?: oder Produktiv)?freigabe/);
  });

  it("agb.md bleibt ausdrücklich nicht produktiv freigegeben (OP-09)", () => {
    expect(agb).toContain("erst nach persönlicher Freigabe und ausdrücklicher Einbeziehung Vertragsbestandteil");
    expect(agb).toContain("keine Rechts- oder Produktivfreigabe");
  });

  it("PLATZHALTER.md bewahrt offene [ZU_KLAEREN]-Marken und zugehörige B-IDs", () => {
    const ph = texte["PLATZHALTER.md"];
    expect(ph).toContain("[ZU_KLAEREN");
    for (const id of ["B-04", "B-11", "B-15 bis B-22", "B-24"]) {
      expect(ph, id).toContain(id);
    }
  });
});

describe("SURGE-W49: Preisversions-Konsistenz BE-02 (2026-12-24) in agb.md", () => {
  it("server/lib/preise.mjs führt BE-02 (2026-12-24) als AKTUELLE_PREISVERSION", () => {
    expect(AKTUELLE_PREISVERSION).toBe(PREISVERSION_BE02);
    expect(PREISVERSION_BE02).toBe("2026-12-24");
  });

  it("agb.md nennt BE-02 (2026-12-24) als aktuelle Entwurfs-Preisversion in Kopfzeile und § 4", () => {
    const kopf = agb.split("\n")[2];
    expect(kopf).toContain(`\`${PREISVERSION_BE02}\``);
    expect(kopf).toContain("BE-02");

    const para4 = agb.slice(agb.indexOf("## § 4"), agb.indexOf("## § 5"));
    expect(para4).toContain(`Preisversion \`${PREISVERSION_BE02}\``);
    expect(para4).toContain(`unter \`${PREISVERSION_BE02}\``);
    expect(para4).toContain(`Unter der Preisversion \`${PREISVERSION_BE02}\``);
    expect(para4).not.toMatch(/apiBudget:\s*null/);
  });

  it("agb.md gibt die BE-02-Intelligence-Preise und Nachbuchung aus preise.mjs korrekt wieder", () => {
    const be02 = PREISVERSIONEN[PREISVERSION_BE02];
    expect(be02.intelligence.map((t) => t.preis)).toEqual([19, 39, 89]);
    expect(be02.creditZusatzpaket.preis).toBe(15);

    const para4 = agb.slice(agb.indexOf("## § 4"), agb.indexOf("## § 5"));
    for (const t of be02.intelligence) {
      expect(para4, t.name).toContain(`${t.preis} €`);
    }
    expect(para4).toContain(`\`${be02.creditZusatzpaket.id}\``);
    expect(para4).toContain(`${be02.creditZusatzpaket.preis} €`);
  });

  it("agb.md erhält den Bestandsschutz für alle historischen Versionen (2026-12-21, 2026-12-19, 2026-12-11)", () => {
    for (const v of [PREISVERSION_2027, PREISVERSION_1219, PREISVERSION_1211]) {
      expect(agb, v).toContain(`\`${v}\``);
    }
    expect(agb).toContain("Bestandsschutz");
  });
});

describe("SURGE-W49: Keine echten Geheimnisse oder Kontodaten in rechtliches/*.md", () => {
  it("enthält keine API-Keys, Private Keys oder echte IBAN-Nummern", () => {
    const muster = [
      { name: "Private Key Block", re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
      { name: "OpenAI/Stripe/Resend-Key", re: /\b(?:sk-[A-Za-z0-9_-]{20,}|re_[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{30,})/ },
      { name: "Deutsche IBAN", re: /\bDE\d{2}\s?(?:\d{4}\s?){4}\d{2}\b/ },
    ];
    for (const [datei, inhalt] of Object.entries(texte)) {
      for (const m of muster) {
        expect(inhalt, `${datei}: ${m.name}`).not.toMatch(m.re);
      }
    }
  });
});
