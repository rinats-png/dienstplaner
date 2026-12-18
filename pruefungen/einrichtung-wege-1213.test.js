/* ==========================================================================
   Durchgang „neuer, leerer Betrieb bis zum ersten Plan“ (13.12.2026): Fehler aus dem Browserdurchgang.
   ========================================================================== */
import { describe, it, expect, beforeAll, vi, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { pausePflicht } from "../src/regelwerk.js";
import { aktionenAssistenz } from "../src/app/aktionen/assistenz.js";
import { leererMandant, baueAusAnlage } from "../src/lib/mandant-anlage.js";
import { MODELLE, simulation } from "../src/lib/fachlogik.js";
import { ABLAUF } from "../src/ansichten/ablauf.jsx";
import { einheitAm } from "../server/lib/fachpruefung.mjs";
import { qualifikationenFuer } from "../server/lib/branchen.mjs";

beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-13T09:00:00Z")); });
afterAll(() => { vi.useRealTimers(); });

const stunden = (d) => { const min = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  return (((min(d.ende) - min(d.start)) + 1440) % 1440 || 1440) / 60; };
const zuKurz = (liste) => liste.filter((d) => (d.pause || 0) < pausePflicht(stunden(d))).map((d) => d.name);

describe("neu eingerichtete Dienstarten tragen die gesetzliche Mindestpause", () => {
  it("leerer Betrieb der Betreiberkonsole", () => {
    expect(zuKurz(leererMandant("Neu", "sicherheit").dienstarten)).toEqual([]);
  });
  it("Anlage aus jeder Modellvorlage", () => {
    for (const mo of MODELLE) {
      const m = baueAusAnlage({ name: "Neu", branche: "sonstige", modellId: mo.id, einheitLabel: "Team" });
      expect(zuKurz(m.dienstarten), mo.name).toEqual([]);
    }
  });
});

describe("neuer Betrieb der Betreiberkonsole bringt den Katalog seiner Branche mit", () => {
  it("Pflege: Fachkraft im Katalog, damit der Personalimport sie findet", () => {
    const m = leererMandant("Neu", "pflege");
    expect(m.qualifikationen).toEqual(qualifikationenFuer("pflege"));
    expect(m.qualifikationen.some((q) => q.fachkraft === true)).toBe(true);
  });
  it("jede Branche, auch ohne Angabe: der Katalog des Servers, je Betrieb eine eigene Kopie", () => {
    expect(leererMandant("Neu", undefined).qualifikationen).toEqual(qualifikationenFuer("sonstige"));
    const a = leererMandant("A", "pflege"), b = leererMandant("B", "pflege");
    a.qualifikationen[0].name = "geändert";
    expect(b.qualifikationen[0].name).not.toBe("geändert");
  });
});

describe("Einrichtungsassistent an einem vorhandenen Betrieb", () => {
  /* Die Übernahme wartet auf das eigene Speichern und auf die Antwort des Servers (hier: nichts steht aus). */
  const uebernehmen = async (m, e) => {
    let neu;
    await aktionenAssistenz({ mUpd: (fn) => { neu = fn(m); }, melde: () => {}, ref: { current: null },
      eigenesSpeichernAbschliessen: async () => true }).assistentUebernehmen(e);
    return neu;
  };
  const eingabe = (m) => ({ branche: "sicherheit", einheitLabel: "Schichtgruppe", anker: "2026-12-07", tage: ["F", "-"],
    gruppen: [{ id: "g1", name: "Schichtgruppe 1", versatzTage: 0, farbe: "#000000" }], personen: [],
    dienstarten: m.dienstarten.map((d) => ({ ...d, s34a: undefined })) });
  const vorhanden = () => {
    const m = leererMandant("Neu", "sicherheit");
    m.dienstarten[0] = { ...m.dienstarten[0], s34a: "keine" };
    m.personen = [{ id: "p1", vorname: "A", nachname: "B", eintritt: "2026-10-01", zugehoerigkeit: [{ ab: "2026-10-01", einheitId: m.einheiten[0].id }] },
      { id: "p2", vorname: "C", nachname: "D", eintritt: "2026-12-13", zugehoerigkeit: [{ ab: "2026-12-13", einheitId: m.einheiten[0].id }] }];
    return m;
  };
  it("behält die § 34a-Einordnung derselben Dienstart, nicht die einer umbenannten", async () => {
    const m = vorhanden();
    expect((await uebernehmen(m, eingabe(m))).dienstarten[0].s34a).toBe("keine");
    const e = eingabe(m);
    e.dienstarten[0] = { ...e.dienstarten[0], name: "Kontrollgang" };
    expect((await uebernehmen(m, e)).dienstarten[0].s34a).toBeUndefined();
  });
  it("lässt niemanden vor dem Zyklusbeginn ohne Gruppe", async () => {
    const m = vorhanden();
    const [alt, neu] = (await uebernehmen(m, eingabe(m))).personen;
    expect(einheitAm(alt, "2026-11-02")).toBe("g1");
    expect(einheitAm(neu, "2026-12-07")).toBe("g1");
  });
});

describe("Anzeigen", () => {
  it("Wochenarbeitszeit eines 16-Tage-Zyklus wird durch 16/7 Wochen geteilt, nicht durch 3", async () => {
    const m = leererMandant("Neu", "sicherheit");
    m.zyklus = { wochen: 3, vorlage: null, tage: ["F", "F", "F", "F", "-", "S", "S", "S", "S", "-", "N", "N", "N", "N", "-", "-"] };
    expect(simulation(m).wochenstunden).toBe(39.38);        // 12 × 7,5 h × 7 / 16
  });
  it("Meldungsstreifen: nutzt am Telefon die Breite (left:50% allein begrenzt sonst auf die halbe Breite)", async () => {
    expect(readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8")).toContain("width:max-content; max-width:92vw; animation:auf");
  });
  it("Ablauf: Einzahl bei einer Gruppe, einer Qualifikation, einer Person", async () => {
    const m = leererMandant("Neu", "sicherheit");
    const stand = (id) => ABLAUF.find((s) => s.id === id).stand(m);
    expect(stand("schichtfolge")).toBe("7 Zyklustage · 1 Schichtgruppe");
    m.qualifikationen = [{ id: "q1" }];
    m.personen = [{ id: "p1", qualifikationen: ["q1"] }];
    expect(stand("quals")).toBe("1 Qualifikation · 1 Person zugeordnet");
  });
});
