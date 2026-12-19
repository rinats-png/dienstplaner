/* ==========================================================================
   ABWESENHEIT TRIFFT AUSDRÜCKLICHE EINTEILUNGEN
   Vorher blieben sie ohne Rückfrage gespeichert, die Prüfung meldete „Dienst trotz …“ ohne Aktion, und beim Löschen der
   Abwesenheit lebte die Einteilung wieder auf. Geprüft mit den echten Aktionen (src/app/aktionen/plan.js).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { berlinZeitpunkt } from "../server/lib/zeiterfassung.mjs";

/* Gegenstand ist der bisherige Weg ohne Entwurfsmodell; der Weg mit Entwurfsmodell hat unten und in entwurfsweg.test.js eigene Prüfungen (Schalter dort als Parameter). */
vi.mock("../src/lib/entwurfsweg.js", async (orig) => ({ ...(await orig()), ENTWURFSMODELL_AN: false }));

let A, aktionenPlan, E, Frage, Pruefung;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(berlinZeitpunkt("2026-11-04", "11:00")));
  A = await import("../src/App.jsx");
  ({ aktionenPlan } = await import("../src/app/aktionen/plan.js"));
  E = await import("../src/lib/abwesenheit-einteilungen.js");
  Frage = await import("../src/app/einteilungsfrage.jsx");
  ({ Pruefung } = await import("../src/ansichten/pruefung.jsx"));
}, 120000);
afterAll(() => { vi.useRealTimers(); });

function aufbau({ rolle = "leitung", aendern = () => {} } = {}) {
  const m = A.leererMandant("Einteilungs-Prüfung", "pflege");
  const e = m.einheiten[0].id;
  m.personen = [rolle, "mitarbeiter"].map((r, i) => ({ ...A.zugangsPerson(r, e, i + 1), id: i ? "ma" : "ich", vorname: "Test", nachname: i ? "Ziel" : "Ich", eintritt: "2020-01-01" }));
  m.abweichungen = { "ma|2026-12-19": "F", "ma|2026-12-20": "F", "ma|2026-12-21": "-", "ma|2026-12-22": "S", "ich|2026-12-20": "F" };
  m.anfragen = [{ id: "a1", typ: "abwesenheit", art: "urlaub", personId: "ma", von: "2026-12-20", bis: "2026-12-22", status: "offen", freigaben: [] }];
  m.abwesenheiten = []; m.nachrichten = []; m.aenderungen = []; m.freigaben = { "2026-12": { stand: 1 } };
  aendern(m);
  const z = { m, fragen: [], meldungen: [], texte: [] };
  const k = {
    mUpd: (f, text) => { const n = f(z.m); if (n !== z.m) z.texte.push(text); z.m = n; k.sitz.mandant = n; },
    melde: (t) => z.meldungen.push(t),
    setEinteilungsfragen: (f) => { z.fragen = f(z.fragen); },
    sitz: { rolle: "kunde", person: m.personen[0], mandant: m },
    akt: {},
  };
  z.k = k; z.akt = aktionenPlan(k);
  return z;
}
const tage = (zellen) => zellen.map((c) => c.tag);

describe("Rückfrage vor dem Schreiben", () => {
  for (const [name, los] of [
    ["Eintragen", (z) => z.akt.neueAbwesenheit("ma", "urlaub", "2026-12-20", "2026-12-22")],
    ["Genehmigen", (z) => z.akt.entscheideAntrag("a1", true)],
  ]) {
    it(`${name}: nennt nur die Einteilungen der Person im Zeitraum und ändert vorher nichts`, () => {
      const z = aufbau();
      const vorher = z.m;
      los(z); los(z);                                   // zweimal geklickt: eine Frage
      expect(z.m).toBe(vorher);
      expect(z.fragen).toHaveLength(1);
      expect(tage(z.fragen[0].zellen)).toEqual(["2026-12-20", "2026-12-22"]);
    });

    it(`${name} und stehen lassen: Abwesenheit eingetragen, Einteilungen unverändert`, () => {
      const z = aufbau();
      los(z);
      const ab = z.m.abweichungen;
      Frage.einteilungsfrageAntworten(z.akt, z.fragen[0], []);
      expect(z.m.abwesenheiten).toHaveLength(1);
      expect(z.m.abweichungen).toEqual(ab);
      expect(z.m.aenderungen).toEqual([]);
    });

    it(`${name} und freigeben: in einem Schritt, protokolliert, Mitteilung im freigegebenen Monat`, () => {
      const z = aufbau();
      los(z);
      Frage.einteilungsfrageAntworten(z.akt, z.fragen[0], z.fragen[0].zellen);
      expect(z.texte).toHaveLength(1);                   // ein Speichervorgang
      expect(z.m.protokoll[0].text).toContain("2 Einteilungen freigegeben");
      expect(z.m.abwesenheiten).toHaveLength(1);
      expect(Object.keys(z.m.abweichungen).sort()).toEqual(["ich|2026-12-20", "ma|2026-12-19", "ma|2026-12-21"]);
      expect(z.m.aenderungen.map((c) => [c.personId, c.datum, c.von])).toEqual([["ma", "2026-12-20", "F"], ["ma", "2026-12-22", "S"]]);
      expect(z.m.nachrichten.filter((n) => n.art === "planGeaendert" && n.personId === "ma")).toHaveLength(1);
      if (name === "Genehmigen") expect(z.m.anfragen[0].status).toBe("genehmigt");
    });
  }

  it("ohne Einteilung im Zeitraum bleibt es beim direkten Eintragen", () => {
    const z = aufbau();
    z.akt.neueAbwesenheit("ma", "urlaub", "2027-01-04", "2027-01-08");
    expect(z.fragen).toEqual([]);
    expect(z.m.abwesenheiten).toHaveLength(1);
    expect(z.texte).toEqual(["Abwesenheit eingetragen"]);
  });

  it("Ablehnen und eine nicht letzte Genehmigungsstufe fragen nicht", () => {
    const ab = aufbau();
    ab.akt.entscheideAntrag("a1", false);
    expect(ab.fragen).toEqual([]);
    const zwei = aufbau({ aendern: (m) => { m.genehmigungsstufen = { urlaub: 2 }; } });
    zwei.akt.entscheideAntrag("a1", true);
    expect([zwei.fragen, zwei.m.anfragen[0].status, zwei.m.anfragen[0].freigaben.length]).toEqual([[], "offen", 1]);
    zwei.akt.entscheideAntrag("a1", true);              // letzte Stufe
    expect(zwei.fragen).toHaveLength(1);
  });

  it("wurde der Antrag inzwischen abgelehnt, ändert die offene Frage nichts mehr", () => {
    const z = aufbau();
    z.akt.entscheideAntrag("a1", true);
    z.akt.entscheideAntrag("a1", false);
    const vorher = z.m;
    Frage.einteilungsfrageAntworten(z.akt, z.fragen[0], z.fragen[0].zellen);
    expect(z.m).toBe(vorher);
  });

  it("abgeschlossener Monat: genannt, aber nicht freigegeben", () => {
    const z = aufbau({ aendern: (m) => { m.monatsabschluss = { "2026-10": { abgeschlossen: true, revision: 1 } };
      m.abweichungen = { "ma|2026-10-30": "F", "ma|2026-11-02": "S" }; } });
    z.akt.neueAbwesenheit("ma", "urlaub", "2026-10-29", "2026-11-03");
    const [alt, neu] = z.fragen[0].zellen;
    expect([alt.hindernis, neu.hindernis]).toEqual(["abgeschlossen", "vergangen"]);
    Frage.einteilungsfrageAntworten(z.akt, z.fragen[0], z.fragen[0].zellen);   // selbst wenn alle übergeben würden
    expect(z.m.abweichungen).toEqual({ "ma|2026-10-30": "F", "ma|2026-11-02": "S" });   // beides bleibt
    z.akt.dienstFreigeben("ma", "2026-10-30");
    expect(z.m.abweichungen["ma|2026-10-30"]).toBe("F");
    expect(z.meldungen.at(-1)).toContain("Monat abgeschlossen");
  });

  it("mit Entwurfsmodell: erst die Abwesenheit, die Zellen dann über zellenSetzen (hier nicht aktivierter Betrieb)", () => {
    const z = aufbau();
    z.k.ref = { current: { session: { mandantId: z.m.id }, get mandanten() { return [z.m]; } } };
    const zellen = E.einteilungenImZeitraum(z.k.sitz, z.m, "ma", "2026-12-20", "2026-12-22");
    E.mitFreigabeSchreiben(z.k, (m) => ({ ...m, abwesenheiten: [{ id: "u" }] }), zellen, "Abwesenheit eingetragen", true);
    expect(z.texte[0]).toBe("Abwesenheit eingetragen");
    expect(z.m.protokoll[0].text).toBe("2 Einteilungen freigegeben");
    expect(z.m.abweichungen["ma|2026-12-22"]).toBeUndefined();
  });

  it("vor gestern: in der Rückfrage nicht freigebbar, am Befund schon — ohne Erfolgsmeldung vorab", () => {
    const z = aufbau({ aendern: (m) => { m.abweichungen = { "ma|2026-11-02": "S", "ma|2026-11-03": "F" }; } });   // heute 04.11.
    z.akt.neueAbwesenheit("ma", "urlaub", "2026-11-02", "2026-11-03");
    expect(z.fragen[0].zellen.map((c) => c.hindernis)).toEqual(["vergangen", null]);
    z.akt.dienstFreigeben("ma", "2026-11-02");
    expect(z.m.abweichungen["ma|2026-11-02"]).toBeUndefined();
    expect(z.meldungen).toEqual([]);
  });

  it("Protokoll nennt nur die wirklich entfernten Einteilungen", () => {
    const z = aufbau();
    z.akt.neueAbwesenheit("ma", "urlaub", "2026-12-20", "2026-12-22");
    z.k.mUpd((m) => ({ ...m, abweichungen: { ...m.abweichungen, "ma|2026-12-20": "N" } }));
    Frage.einteilungsfrageAntworten(z.akt, z.fragen[0], z.fragen[0].zellen);
    expect(z.m.protokoll[0].text).toBe("Abwesenheit eingetragen · 1 Einteilung freigegeben");
  });

  it("Entwurfsmodell: ändert die Genehmigung nichts, wird nichts freigegeben — auch bei aufgeschobenem Updater", async () => {
    const z = aufbau();
    z.k.ref = { current: { session: { mandantId: z.m.id }, get mandanten() { return [z.m]; } } };
    const zellen = E.einteilungenImZeitraum(z.k.sitz, z.m, "ma", "2026-12-20", "2026-12-22");
    const vorher = z.m;
    E.mitFreigabeSchreiben(z.k, (m) => m, zellen, "Antrag entschieden", true);
    expect(z.m).toBe(vorher);
    const sofort = z.k.mUpd;
    z.k.mUpd = (f, t) => { queueMicrotask(() => sofort(f, t)); };
    await E.mitFreigabeSchreiben(z.k, (m) => m, zellen, "Antrag entschieden", true);
    expect(z.m).toBe(vorher);
  });

  it("Entwurfsmodell: verzögerter Macrotask-Updater — Freigabe läuft erst nach Änderung", async () => {
    const z = aufbau();
    z.k.ref = { current: { session: { mandantId: z.m.id }, get mandanten() { return [z.m]; } } };
    const zellen = E.einteilungenImZeitraum(z.k.sitz, z.m, "ma", "2026-12-20", "2026-12-22");
    const reihenfolge = [];
    const sofort = z.k.mUpd;
    let freigabeAufrufe = 0;
    z.k.mUpd = (f, t) => {
      if (t === "Abwesenheit eingetragen") {
        setTimeout(() => {
          reihenfolge.push("davor");
          sofort(f, t);
        }, 25);
        return;
      }
      freigabeAufrufe += 1;
      reihenfolge.push("freigabe");
      sofort(f, t);
    };
    const p = E.mitFreigabeSchreiben(z.k, (m) => ({ ...m, abwesenheiten: [{ id: "u" }] }), zellen, "Abwesenheit eingetragen", true);
    await new Promise((ok) => setTimeout(ok, 5));
    expect(reihenfolge).toEqual([]);
    expect(z.m.abwesenheiten).toEqual([]);
    expect(z.m.abweichungen["ma|2026-12-22"]).toBe("S");
    await p;
    expect(reihenfolge).toEqual(["davor", "freigabe"]);
    expect(freigabeAufrufe).toBe(1);
    expect(z.m.abwesenheiten).toEqual([{ id: "u" }]);
    expect(z.m.protokoll[0].text).toBe("2 Einteilungen freigegeben");
    expect(z.m.abweichungen["ma|2026-12-22"]).toBeUndefined();
  });

  it("Entwurfsmodell: Macrotask-Updater ohne Änderung oder ohne Stand (!s) — kein Senden, kein Hängen", async () => {
    const z = aufbau();
    z.k.ref = { current: { session: { mandantId: z.m.id }, get mandanten() { return [z.m]; } } };
    const zellen = E.einteilungenImZeitraum(z.k.sitz, z.m, "ma", "2026-12-20", "2026-12-22");
    const vorher = z.m;
    let aufrufe = 0;
    const sofort = z.k.mUpd;
    z.k.mUpd = (f, t) => { aufrufe += 1; setTimeout(() => sofort(f, t), 20); };
    expect(await E.mitFreigabeSchreiben(z.k, (m) => m, zellen, "Antrag entschieden", true)).toBeUndefined();
    expect(aufrufe).toBe(1);
    expect(z.m).toBe(vorher);

    /* Updater bekommt falsy Mandant (!m) */
    let davorGelaufen = false;
    z.k.mUpd = (f) => { aufrufe += 1; setTimeout(() => f(null), 10); };
    expect(await E.mitFreigabeSchreiben(z.k, (m) => { davorGelaufen = true; return m; }, zellen, "Abwesenheit eingetragen", true)).toBeUndefined();
    expect(davorGelaufen).toBe(false);
    expect(aufrufe).toBe(2);

    /* Fehlender Sitzungsstand in ref (!s) */
    z.k.ref = { current: null };
    z.k.mUpd = () => { throw new Error("darf bei !s nicht aufgerufen werden"); };
    expect(await E.mitFreigabeSchreiben(z.k, (m) => ({ ...m, abwesenheiten: [{ id: "u" }] }), zellen, "Abwesenheit eingetragen", true)).toBeUndefined();
  });

  it("Entwurfsmodell: Exception in davor wird nicht still verschluckt und blockiert keine Freigabe", async () => {
    const z = aufbau();
    z.k.ref = { current: { session: { mandantId: z.m.id }, get mandanten() { return [z.m]; } } };
    const zellen = E.einteilungenImZeitraum(z.k.sitz, z.m, "ma", "2026-12-20", "2026-12-22");
    const vorher = z.m;
    const boom = new Error("kaputt");
    expect(() => E.mitFreigabeSchreiben(z.k, () => { throw boom; }, zellen, "Abwesenheit eingetragen", true)).toThrow(boom);
    expect(z.m).toBe(vorher);

    let freigabe = 0;
    const sofort = z.k.mUpd;
    z.k.mUpd = (f, t) => {
      if (t === "Abwesenheit eingetragen") { setTimeout(() => sofort(f, t), 10); return; }
      freigabe += 1;
      sofort(f, t);
    };
    await expect(E.mitFreigabeSchreiben(z.k, () => { throw boom; }, zellen, "Abwesenheit eingetragen", true)).rejects.toThrow(boom);
    expect(freigabe).toBe(0);
    expect(z.m).toBe(vorher);
  });

  it("Entwurfsmodell: StrictMode-Doppelaufruf des Updaters ist idempotent und verliert die Änderung nicht", async () => {
    const z = aufbau();
    z.k.ref = { current: { session: { mandantId: z.m.id }, get mandanten() { return [z.m]; } } };
    const zellen = E.einteilungenImZeitraum(z.k.sitz, z.m, "ma", "2026-12-20", "2026-12-22");
    const ausgang = z.m;
    const ergebnisse = [];
    let freigabeAufrufe = 0;
    const sofort = z.k.mUpd;
    z.k.mUpd = (f, t) => {
      if (t === "Abwesenheit eingetragen") {
        setTimeout(() => {
          const r1 = f(ausgang);
          const r2 = f(ausgang);
          ergebnisse.push(r1, r2);
          z.m = r2;
          z.k.sitz.mandant = r2;
          z.texte.push(t);
        }, 15);
        return;
      }
      freigabeAufrufe += 1;
      sofort(f, t);
    };
    await E.mitFreigabeSchreiben(z.k, (m) => ({ ...m, abwesenheiten: [{ id: "u" }] }), zellen, "Abwesenheit eingetragen", true);
    expect(ergebnisse).toHaveLength(2);
    expect(ergebnisse[0]).not.toBe(ausgang);
    expect(ergebnisse[1]).not.toBe(ausgang);
    expect(freigabeAufrufe).toBe(1);
    expect(z.m.abwesenheiten).toEqual([{ id: "u" }]);
    expect(z.m.protokoll[0].text).toBe("2 Einteilungen freigegeben");
    expect(z.m.abweichungen["ma|2026-12-22"]).toBeUndefined();
  });

  it("die Warteschlange zeigt keine Frage eines anderen Betriebs", () => {
    const z = aufbau();
    z.akt.neueAbwesenheit("ma", "urlaub", "2026-12-20", "2026-12-22");
    const fremd = renderToStaticMarkup(React.createElement(Frage.Einteilungsfragen, { fragen: z.fragen, setFragen: () => {}, m: { ...z.m, id: "anderer" }, akt: z.akt }));
    expect(fremd).toBe("");
  });

  it("ohne Planungsrecht wird Freigeben nicht angeboten", () => {
    const z = aufbau({ rolle: "betriebsrat" });
    expect(E.einteilungenImZeitraum(z.k.sitz, z.m, "ma", "2026-12-20", "2026-12-22").map((c) => c.hindernis)).toEqual(["recht", "recht"]);
  });

  it("eine inzwischen geänderte Einteilung bleibt", () => {
    const z = aufbau();
    z.akt.neueAbwesenheit("ma", "urlaub", "2026-12-20", "2026-12-22");
    z.k.mUpd((m) => ({ ...m, abweichungen: { ...m.abweichungen, "ma|2026-12-20": "N" } }));
    Frage.einteilungsfrageAntworten(z.akt, z.fragen[0], z.fragen[0].zellen);
    expect(z.m.abweichungen["ma|2026-12-20"]).toBe("N");
    expect(z.m.abweichungen["ma|2026-12-22"]).toBeUndefined();
  });
});

describe("Befund „Dienst trotz Abwesenheit“", () => {
  const mitUrlaub = (m) => { m.abwesenheiten = [{ id: "u", personId: "ma", art: "urlaub", von: "2026-12-20", bis: "2026-12-22" }]; };
  const html = (z) => renderToStaticMarkup(React.createElement(Pruefung, { sitz: z.k.sitz, ym: "2026-12", oeffneTag: () => {}, akt: z.akt }));

  it("trägt die Aktion; „Dienst freigeben“ entfernt genau diese Einteilung", () => {
    const z = aufbau({ aendern: mitUrlaub });
    expect(html(z)).toContain("Dienst freigeben: Dienst trotz");
    z.akt.dienstFreigeben("ma", "2026-12-20");
    expect(z.m.abweichungen["ma|2026-12-20"]).toBeUndefined();
    expect(z.m.abweichungen["ma|2026-12-22"]).toBe("S");
    expect(z.m.protokoll[0].text).toBe("Dienst freigegeben");
    expect(z.m.abwesenheiten).toHaveLength(1);
  });

  it("die Rückfrage nennt Tage, Wege und Abbrechen", () => {
    const z = aufbau();
    z.akt.neueAbwesenheit("ma", "urlaub", "2026-12-20", "2026-12-22");
    const s = renderToStaticMarkup(React.createElement(Frage.Einteilungsfrage, { frage: z.fragen[0], m: z.m, akt: z.akt, onSchliessen: () => {} }));
    for (const t of ["stehen 2 Einteilungen", "Abbrechen: Die Abwesenheit wird nicht eingetragen", "Stehen lassen und eintragen", "Freigeben und eintragen"]) expect(s).toContain(t);
  });
});
