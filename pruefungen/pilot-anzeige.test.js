/* W3 (2026-12-03, offene Punkte 3–5 der Belegfahrt):
   3. Die Pilot-Anzeige nannte Merkmal-Kennungen („posten, wachbuch, sperreEigen …“) und stand bei Zustand 3 mit Pilot
      unter „Nicht buchbar“, obwohl das Paket im Pilot gebucht war.
   4. paketstand.mjs: Kommentar „(heute: Industrie)“ veraltet (alle Pakete haben nutzbare Merkmale).
   5. src/pruefung.jsx: alte Kopie des Schnellsuche-Befehls mit dem Ziel „pruefung“ (es gibt nur die Ansicht „pruef“). */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { PAKET_MERKMALE, paketAnzeige, merkmalName, paketZustandText, PAKET_ZUSTAENDE } from "../server/lib/paketstand.mjs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { NAV_KUNDE } from "../src/app/navigation.js";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("Merkmale mit Namen", () => {
  it("jedes Merkmal jedes Pakets hat einen lesbaren Namen (nie die Kennung)", () => {
    for (const [paket, liste] of Object.entries(PAKET_MERKMALE))
      for (const x of liste) {
        const n = merkmalName(x);
        expect(typeof n === "string" && n.length > 0 && n !== x, `${paket}: ${x}`).toBe(true);
      }
  });
  it("Merkmale eines Branchenmoduls heißen wie das Modul (eine Quelle, die Registry)", () => {
    for (const mod of BRANCHENMODULE) expect(merkmalName(mod.merkmal), mod.id).toBe(mod.name);
  });
  it("unbekanntes Merkmal: die Kennung (nichts erfunden)", () => {
    expect(merkmalName("gibtsnicht")).toBe("gibtsnicht");
  });
});

describe("Pilot-Anzeige", () => {
  it("nennt Namen statt Kennungen", () => {
    const t = paketAnzeige("sicherheit", { pilot: true });
    /* E-6 E6-2: „eingeschränkter Umfang“ nur, wenn etwas in Vorbereitung ist — heute nichts (modul-e6-paketstand.test.js). */
    expect(t).toMatch(/^Pilot – freigeschaltet, nicht berechnet: nutzbar: /);
    expect(t).toContain("Wachbuch");
    expect(t).toContain(merkmalName("posten"));
    expect(t).toContain(merkmalName("objektbericht"));   // Nachtrag 04.12.2026 (Nr. 13): „Eigene Vorgaben“ ist kein Paketmerkmal mehr
    expect(t).not.toContain(merkmalName("sperreEigen"));
    expect(t).not.toContain(merkmalName("geofence"));
    expect(t).not.toMatch(/\bsperreEigen\b|\bgeofence\b|: posten\b/);
  });
  it("Zustandstext: ohne Pilot „Nicht buchbar“; mit Pilot gebucht „Im Pilot gebucht“; im Pilot noch nicht gebucht „im Pilot zubuchbar“", () => {
    const ohne = paketZustandText(3, { an: false, pilot: false });
    /* E-6 E6-2: ab Zustand 3 nicht mehr „In Vorbereitung“, Preis sichtbar „nicht festgelegt“. */
    expect(ohne).toBe(`Zustand 3: ${PAKET_ZUSTAENDE[3]}. Preis nicht festgelegt. Nicht buchbar, wird nicht berechnet.`);
    const gebucht = paketZustandText(3, { an: true, pilot: true });
    expect(gebucht).toMatch(/^Im Pilot gebucht – Zustand 3: /);
    expect(gebucht).toMatch(/Wird nicht berechnet\.$/);
    expect(gebucht).not.toMatch(/Nicht buchbar/);
    const frei = paketZustandText(3, { an: false, pilot: true });
    expect(frei).toMatch(/Im Pilot zubuchbar, wird nicht berechnet\.$/);
    expect(frei).not.toMatch(/Nicht buchbar/);
    /* gebucht ohne Pilot (Pilot beendet, Bestand bleibt): ehrlich „nicht buchbar“, nicht berechnet */
    expect(paketZustandText(3, { an: true, pilot: false })).toMatch(/Nicht buchbar, wird nicht berechnet\.$/);
  });
  it("Betreiberansicht Pakete nutzt Zustandstext und Merkmalnamen", () => {
    const q = lies("src/ansichten/pakete.jsx");
    expect(q).toMatch(/paketZustandText\(zustand, \{ an, pilot \}\)/);
    expect(q).toMatch(/merkmalName\(x\)/);
    expect(q).not.toMatch(/Nicht buchbar, wird nicht berechnet/);
  });
});

describe("Berichtigungen", () => {
  it("paketstand.mjs: kein veralteter Hinweis „heute: Industrie“", () => {
    expect(lies("server/lib/paketstand.mjs")).not.toMatch(/heute: Industrie/);
  });
  it("src/pruefung.jsx: der Befehl „Prüfung öffnen“ zielt auf eine Ansicht, die es gibt", () => {
    const q = lies("src/pruefung.jsx");
    expect(q).not.toMatch(/titel: "Prüfung öffnen", ziel: "pruefung"/);
    expect(q).toMatch(/titel: "Prüfung öffnen", ziel: "pruef"/);
    expect(NAV_KUNDE.some(([id]) => id === "pruef")).toBe(true);
  });
});
