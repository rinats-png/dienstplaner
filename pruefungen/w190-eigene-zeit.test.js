/* W190 Nachtrag (Opus): eigeneVermerkeZuruecknehmen nimmt genau den Zeitstempel zurück, den DIESER Aufruf beim Zählen
   gesetzt hat — nicht den jüngsten, der bei parallelen Anfragen derselben Herkunft einem fremden Aufruf gehören kann.
   Prüfung: zehn parallele Aufrufe derselben Herkunft mit je eigener Uhrzeit; nehmen alle ihre Vermerke zurück, steht der
   Zähler wieder bei null (vorher blieben fremde Stempel stehen, eigene wurden doppelt „gefunden“). */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

let wurzel, SCH;
const ART = "w190-pruefart";
beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w190-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  SCH = await import("../server/lib/schutz.mjs");
  SCH.GRENZEN[ART] = { versuche: 100, fenster: 300, sperre: 60 };
});
afterAll(async () => {
  vi.restoreAllMocks();
  delete SCH.GRENZEN[ART];
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("W190: eigener Zeitstempel beim Zählen gemerkt", () => {
  it("zehn parallele Aufrufe derselben Herkunft: jeder nimmt genau seinen Stempel zurück, der Zähler steht wieder bei null", async () => {
    let t = Date.now(); // zeit-ok: nur Startwert, danach liefert der Spion streng steigende Zeiten (+3 ms je Aufruf)
    const echt = Date.now.bind(Date);
    const spion = vi.spyOn(Date, "now").mockImplementation(() => { t += 3; return t; });
    const ergebnisse = await Promise.all(Array.from({ length: 10 }, () => SCH.bremse(ART, "herkunft-1")));
    expect(ergebnisse.every((b) => b.frei)).toBe(true);
    const zeiten = ergebnisse.map((b) => b.eigen && b.eigen.zeit);
    expect(new Set(zeiten).size, "jeder Aufruf merkt einen eigenen Stempel").toBe(10);
    for (const b of ergebnisse) await SCH.eigeneVermerkeZuruecknehmen(b);
    const danach = await SCH.bremse(ART, "herkunft-1");
    spion.mockImplementation(echt);
    expect(danach.uebrig, "nur der neue Aufruf zählt").toBe(99);
  });
  it("eine fremde parallele Anfrage derselben Herkunft bleibt gezählt", async () => {
    const a = SCH.bremse(ART, "herkunft-2");
    const b = SCH.bremse(ART, "herkunft-2");
    const [ra] = await Promise.all([a, b]);
    await SCH.eigeneVermerkeZuruecknehmen(ra);
    const danach = await SCH.bremse(ART, "herkunft-2");
    expect(danach.uebrig, "fremder Versuch und der neue zählen").toBe(98);
  });
});
