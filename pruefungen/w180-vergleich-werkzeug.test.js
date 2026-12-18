/* W180 (F28-Vorarbeit): Werkzeuge des reproduzierbaren Vergleichslaufs.
   - werkzeug/vergleich-bloecke.mjs paart fehlende und neue Einträge nur über Darstellung (Leerraum, Initialen,
     Namensfolge, Zahlen) und meldet Wörter, die nur auf der alten Seite stehen, als Verlustkandidaten.
   - werkzeug/vergleich-lauf.mjs hält die Eingaben mit SHA-256 fest. */
import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { zuordnen, wortbilanz } from "../werkzeug/vergleich-bloecke.mjs";
import { EINGABEN, pruefsummen, sha256 } from "../werkzeug/vergleich-lauf.mjs";

const WURZEL = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("W180 vergleich-bloecke: Zuordnung", () => {
  it("paart Initialen, Namensfolge und Zahlen, lässt echten Verlust ohne Gegenstück", () => {
    const alt = { text: { "IS Sommer, Ines · Frühdienst": 1, "3 offen": 1, "Genehmigen": 1 } };
    const neu = { text: { "Ines Sommer Frühdienst": 1, "4 offen": 1 } };
    const z = zuordnen(alt, neu);
    expect(z.paare.initialen + z.paare.namensfolge).toBe(1);
    expect(z.paare.zahlen).toBe(1);
    expect(z.ohne.fehlt).toEqual(["text: Genehmigen"]);
    expect(z.ohne.neu).toEqual([]);
    expect(z.woerter.nurFehlt).toEqual(["genehmigen"]);
  });

  it("gleiche Wörter auf beiden Seiten sind kein Verlustkandidat", () => {
    const w = wortbilanz({ fehlt: ["text: Bastian Nowak", "text: Funkgerät fällt aus."], neu: ["text: Bastian Nowak · „Funkgerät fällt aus.“"] });
    expect(w.nurFehlt).toEqual([]);
  });

  it("ein nicht erreichbarer Block ist ein ganzer Eintrag ohne Gegenstück", () => {
    const z = zuordnen({ text: { a: 1 } }, { nicht_erreichbar: true });
    expect(z.ohne.fehlt).toEqual(["<ganzer Eintrag>"]);
    expect(z.ohne.neu).toEqual(["<ganzer Eintrag>"]);
  });
});

describe("W180 vergleich-lauf: Prüfsummen der Eingaben", () => {
  it("nennt Basis, Vergleichsskript, Masken, Seed, Navigation, Uhr und Lockfile, alle vorhanden", () => {
    for (const p of ["pruefungen/basis/vergleich-2026-12-05.json", "pruefungen/vergleich.mjs", "pruefungen/vergleich-quelltext.mjs",
      "pruefungen/testdaten.mjs", "src/app/navigation.js", "e2e/uhr-vorlauf.mjs", "package-lock.json"]) expect(EINGABEN).toContain(p);
    for (const p of EINGABEN) expect(existsSync(join(WURZEL, p))).toBe(true);
  });

  it("ist stabil und SHA-256 (64 Hexzeichen)", () => {
    const a = pruefsummen(), b = pruefsummen();
    expect(a).toEqual(b);
    for (const v of Object.values(a)) expect(v).toMatch(/^[0-9a-f]{64}$/);
    expect(sha256("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});
