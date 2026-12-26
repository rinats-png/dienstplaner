/* ==========================================================================
   W94: Nachträge nach Art. 16 (CENTRIC_BERICHTIGUNG_NACHTRAG) in der Engine — Schalter am Rand, Wert in die Kette.

   R1  nachtraegeAmRand: ohne Schalter undefined, mit Schalter berichtigungenWirken.
   R2  hindernisBefunde, ersatzVorschlaege und ersatzKandidaten reichen `nachtraege` bis zu branchenBefunde durch; ohne Option
       wird nichts angewandt.
   R3  Die Serveraufrufer der Ersatzsuche (Klärung, Ausfallvorschlag) geben den Wert vom Rand mit; die Engine-Kette und
       branchenbefunde.mjs lesen den Schalter nicht.
   Nur erfundene Daten; der Schalter wird nur im Prozess des Tests gesetzt.
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";

const SCHALTER = "CENTRIC_BERICHTIGUNG_NACHTRAG";
const quelle = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
afterEach(() => { delete process.env[SCHALTER]; });

const betrieb = () => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB 1" }], einstellungen: { ruhezeit: 11 },
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
  personen: ["a1", "a2"].map((id) => ({ id, vorname: "Testperson", nachname: id.toUpperCase(), rolle: "mitarbeiter", bereich: "e1",
    status: "aktiv", qualifikationen: [], wochenstunden: 39, eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] })),
  abweichungen: { "a1|2027-04-07": "F" }, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], nachrichten: [] });

describe("W94 Nachträge in der Engine", () => {
  it("R1 nachtraegeAmRand: ohne Schalter undefined, mit Schalter berichtigungenWirken", async () => {
    const { nachtraegeAmRand } = await import("../server/lib/berichtigung-rand.mjs");
    const MB = await import("../server/lib/modul-berichtigung.mjs");
    expect(nachtraegeAmRand()).toBeUndefined();
    process.env[SCHALTER] = "1";
    expect(nachtraegeAmRand()).toBeUndefined();
    process.env[SCHALTER] = "true";
    expect(nachtraegeAmRand()).toBe(MB.berichtigungenWirken);
  });
  it("R2 hindernisBefunde, ersatzVorschlaege, ersatzKandidaten reichen `nachtraege` bis zu den Branchenbefunden durch", async () => {
    const E = await import("../server/lib/engine/einsatz.mjs");
    const EF = await import("../server/lib/engine/ersatzfakten.mjs");
    const m = betrieb();
    const da = m.dienstarten[0];
    const gesehen = [];
    const nachtraege = (x) => { gesehen.push(x); return x; };
    E.hindernisBefunde(m, m.personen[1], "2027-04-07", da, { nachtraege });
    expect(gesehen.length, "hindernisBefunde").toBeGreaterThan(0);
    expect(gesehen.every((x) => x === m)).toBe(true);
    gesehen.length = 0;
    E.ersatzVorschlaege(m, "2027-04-07", "F", undefined, { nachtraege });
    expect(gesehen.length, "ersatzVorschlaege").toBeGreaterThan(0);
    gesehen.length = 0;
    EF.ersatzKandidaten(m, "2027-04-07", "F", { nachtraege });
    expect(gesehen.length, "ersatzKandidaten").toBeGreaterThan(0);
    gesehen.length = 0;
    process.env[SCHALTER] = "true";   // die Kette liest den Schalter nicht: ohne Option nichts angewandt
    E.hindernisBefunde(m, m.personen[1], "2027-04-07", da, {});
    EF.ersatzKandidaten(m, "2027-04-07", "F", {});
    expect(gesehen).toEqual([]);
  });
  it("R3 Klärung und Ausfallvorschlag geben den Wert vom Rand mit; Kette und branchenbefunde.mjs lesen den Schalter nicht", () => {
    for (const rel of ["server/lib/klaerung.mjs", "server/lib/intelligence/funktionen/ausfallvorschlag.mjs"]) {
      const q = quelle(rel);
      expect(q, rel).toMatch(/import \{ nachtraegeAmRand \} from "[./]+berichtigung-rand\.mjs";/);
      expect(q, rel).toMatch(/ersatzKandidaten\(.*\{ vorgabenBudget, nachtraege: nachtraegeAmRand\(\) \}\)/);
    }
    for (const rel of ["server/lib/branchenbefunde.mjs", "server/lib/engine/einsatz.mjs", "server/lib/engine/ersatzfakten.mjs"]) {
      const q = quelle(rel);
      expect(q, rel).not.toMatch(/from "[^"]*(schalter|berichtigung-rand|modul-berichtigung)\.mjs"|modulBerichtigungAn\(|process\.env/);
    }
  });
});
