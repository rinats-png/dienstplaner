/* ==========================================================================
   W9-B7: Fachliche Ablehnung im Personaleinsatz am betroffenen Eintrag (W9-Befunde 2026-12-03)

   Befund: Eine Einteilung, die eine sperrende Regel verletzt (etwa Ruhezeit unter 11 Stunden), erschien als „mit deiner
   Rolle nicht zulässig“ mit dem Rat „Seite neu laden“ — damit gingen alle anderen, gültigen Eingaben seit dem letzten
   Speichern verloren. W2 hat Code (REGEL_SPERRE) und Lage „regel“ eingeführt (w2-regelsperre-meldung.test.js).

   Hier (W9-B7):
     - Server: Die Regelsperre nennt neben dem Text den betroffenen Eintrag (`ziel`: Person und Tag) — nur die Person
       der eigenen Änderung; die Bereichsgrenze der Schichtverantwortung bleibt ohne Code und ohne Ziel.
     - Speichermodell Variante 2 (PUT /api/bestand und der Teilweg sind atomar): nichts gespeichert, aber die Eingaben
       bleiben erhalten (kein Neuladen, kein Verwerfen von selbst). Nach der Korrektur nimmt das nächste Speichern
       alle Änderungen mit.
     - Personaleinsatz: Grund am betroffenen Eintrag (markierte Zelle, Name der Zelle, Hinweis über der Tabelle).
     - 403 ohne Code bleibt „keinRecht“ (Recht ≠ Fachsperre).

   Nur synthetische Daten. Aufruf: TZ=UTC npx vitest run pruefungen/regelsperre-eintrag-w9.test.js
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { demobestand } from "../src/lib/fachlogik.js";
import { fachpruefungUebermittlung, sperreAntwort } from "../server/lib/schutzdurchsetzung.mjs";
import { REGEL_SPERRE_CODE, REGEL_SPERRE_FEHLER } from "../server/lib/regelwerk.mjs";
import { SPEICHERLAGE } from "../src/ansichten/speicherlage.jsx";
import * as SP from "../src/speicher.js";
import { Einsatzplan } from "../src/ansichten/einsatzplan.jsx";

afterEach(() => { vi.useRealTimers(); SP.ausstehendVerwerfen(); });

const RUHEZEIT = (tag) => `Einteilung am ${tag} nicht möglich: Ruhezeit unter 11 Stunden. Sperrende Regeln lassen sich nicht bestätigen.`;

describe("Server: die Regelsperre nennt den betroffenen Eintrag", () => {
  it("Ruhezeit: Ziel ist Person und Tag der eigenen Änderung", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-15T09:00:00.000Z"));   // zeit-ok: feste Uhr der Prüfung
    const m = demobestand().mandanten[0];
    const ma = m.personen.filter((x) => x.rolle === "mitarbeiter" && x.status !== "inaktiv" && x.imSchichtdienst !== false)[0];
    const neu = JSON.parse(JSON.stringify(m));
    neu.abweichungen = { ...(neu.abweichungen || {}), [`${ma.id}|2026-11-18`]: "F" };
    expect(fachpruefungUebermittlung(m, neu, "2026-11-15")).toStrictEqual({ sperre: RUHEZEIT("2026-11-18"),
      code: REGEL_SPERRE_CODE, ziel: { personId: ma.id, datum: "2026-11-18" } });
  });

  it("Antwortrumpf trägt das Ziel nur bei REGEL_SPERRE", () => {
    const ziel = { personId: "p-7", datum: "2026-11-18" };
    expect(sperreAntwort({ sperre: RUHEZEIT("2026-11-18"), code: REGEL_SPERRE_CODE, ziel }))
      .toStrictEqual({ fehler: REGEL_SPERRE_FEHLER, code: REGEL_SPERRE_CODE, text: RUHEZEIT("2026-11-18"), ziel });
    const bereich = "Diese Änderung wirkt auf Einteilungen außerhalb deines Bereichs. Bitte mit der Planung klären.";
    expect(sperreAntwort({ sperre: bereich, ziel })).toStrictEqual({ fehler: "Keine Schreibberechtigung.", text: bereich });
  });
});

/* Synthetischer Bestand: eine gültige Änderung (A) und eine gesperrte (B) seit dem letzten Speichern. */
const bestandMit = (abweichungen) => ({ version: 9, mandanten: [{ id: "m1", abweichungen }] });
const A = { "p-1|2026-11-10": "F" };

describe("Oberfläche: Fachsperre statt Rolle, Eingaben bleiben, Variante 2", () => {
  async function mitAntworten(antworten, fn) {
    const vorher = globalThis.fetch;
    const koerper = [];
    globalThis.fetch = async (_url, init) => {
      if (init && init.body) koerper.push(JSON.parse(init.body));
      const [status, d] = antworten.shift();
      return { status, headers: { get: () => null }, json: async () => d };
    };
    try { return await fn(koerper); } finally { globalThis.fetch = vorher; }
  }

  it("403 REGEL_SPERRE: Lage „regel“ mit Ziel, nichts verworfen, kein Neuladen; nach der Korrektur geht alles hinaus", async () => {
    const ziel = { personId: "p-2", datum: "2026-11-18" };
    const gesperrt = bestandMit({ ...A, "p-2|2026-11-18": "F" });
    const korrigiert = bestandMit({ ...A, "p-2|2026-11-18": "S" });
    const gemeldet = [];
    const ab = SP.regelSperreBeobachten(() => gemeldet.push(SP.regelSperre()));
    try {
      await mitAntworten([[403, { fehler: REGEL_SPERRE_FEHLER, code: REGEL_SPERRE_CODE, text: RUHEZEIT("2026-11-18"), ziel }],
        [200, { ok: true, etag: "e2" }]], async (koerper) => {
        let lage = null, gespeichert = 0;
        await SP.schreib(gesperrt, { durch: "Test", sofort: true, onFehler: (l) => { lage = l; } });
        expect(lage.art).toBe("regel");
        expect(lage.text).toBe(RUHEZEIT("2026-11-18"));
        expect(lage.ziel).toStrictEqual(ziel);
        /* Variante 2: nichts gespeichert, Eingaben erhalten — kein Neuladen, keine Rolle. */
        expect(SPEICHERLAGE.regel.neuladen).toBeFalsy();
        expect(SPEICHERLAGE.regel.automatischNeuladen).toBeFalsy();
        expect(SPEICHERLAGE.regel.titel).not.toMatch(/Rolle/);
        expect(SP.ausstehenderBestand()).toBe(gesperrt);
        expect(SP.regelSperre()).toStrictEqual({ text: RUHEZEIT("2026-11-18"), ziel });
        expect(gemeldet.at(-1)).toStrictEqual({ text: RUHEZEIT("2026-11-18"), ziel });

        /* Korrigiert: das nächste Speichern nimmt die gültige Änderung A mit — nichts ging verloren. */
        await SP.schreib(korrigiert, { durch: "Test", sofort: true, onGespeichert: () => { gespeichert++; } });
        expect(gespeichert).toBe(1);
        expect(koerper).toHaveLength(2);
        expect(koerper[1].bestand.mandanten[0].abweichungen).toStrictEqual({ ...A, "p-2|2026-11-18": "S" });
        expect(SP.regelSperre()).toBe(null);
        expect(gemeldet.at(-1)).toBe(null);
      });
    } finally { ab(); }
  });

  it("403 ohne Code bleibt „keinRecht“ ohne Ziel und ohne Regelsperre", async () => {
    await mitAntworten([[403, { fehler: "Keine Schreibberechtigung.", text: "Keine Rechte für diese Einheit.",
      ziel: { personId: "p-2", datum: "2026-11-18" } }]], async () => {
      let lage = null;
      await SP.schreib(bestandMit(A), { durch: "Test", sofort: true, onFehler: (l) => { lage = l; } });
      expect(lage.art).toBe("keinRecht");
      expect(lage.ziel).toBeUndefined();
      expect(SP.regelSperre()).toBe(null);
    });
  });

  it("Ziel nur in gültiger Form (Tag JJJJ-MM-TT, Person kurz); sonst Lage ohne Ziel", async () => {
    for (const falsch of [{ personId: "p-2", datum: "18.11.2026" }, { personId: "x".repeat(200), datum: "2026-11-18" },
      { personId: { id: 1 }, datum: "2026-11-18" }, "p-2|2026-11-18", null]) {
      await mitAntworten([[403, { fehler: REGEL_SPERRE_FEHLER, code: REGEL_SPERRE_CODE, text: RUHEZEIT("2026-11-18"), ziel: falsch }]],
        async () => {
          let lage = null;
          await SP.schreib(bestandMit(A), { durch: "Test", sofort: true, onFehler: (l) => { lage = l; } });
          expect(lage.art).toBe("regel");
          expect(lage.ziel, JSON.stringify(falsch)).toBe(null);
          expect(SP.regelSperre()).toStrictEqual({ text: RUHEZEIT("2026-11-18"), ziel: null });
        });
      SP.ausstehendVerwerfen();
    }
  });
});

describe("Personaleinsatz: der Grund steht am betroffenen Eintrag", () => {
  const akt = new Proxy({}, { get: () => () => {} });
  const aufbau = () => {
    const db = demobestand();
    const m = db.mandanten[0];
    const eid = m.einheiten[0].id;
    const leitung = m.personen.find((p) => p.rolle === "leitung");
    const ma = m.personen.find((p) => p.rolle === "mitarbeiter" && (p.zugehoerigkeit || []).some((z) => z.einheitId === eid));
    Object.assign(ma, { vorname: "Rita", nachname: "Ruhezeit", eintritt: "2020-01-01", austritt: null });
    return { ma, sitz: { rolle: "leitung", db, mandant: m, person: { ...leitung, bereich: "ALLE" } } };
  };
  async function sperreSetzen(ziel) {
    const vorher = globalThis.fetch;
    globalThis.fetch = async () => ({ status: 403, headers: { get: () => null },
      json: async () => ({ fehler: REGEL_SPERRE_FEHLER, code: REGEL_SPERRE_CODE, text: RUHEZEIT(ziel.datum), ziel }) });
    try { await SP.schreib(bestandMit(A), { durch: "Test", sofort: true }); } finally { globalThis.fetch = vorher; }
  }

  it("markierte Zelle mit Grund im Namen und Hinweis über der Tabelle (Person, Tag, Regel, was zu tun ist)", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-01T09:00:00.000Z"), toFake: ["Date"] });   // zeit-ok: feste Uhr der Prüfung
    const { ma, sitz } = aufbau();
    await sperreSetzen({ personId: ma.id, datum: "2026-11-18" });
    const html = renderToStaticMarkup(h(Einsatzplan, { sitz, ym: "2026-11", setYm() {}, akt, oeffnePerson() {} }));
    /* Hinweis: Person, Tag, Grund des Servers, Ausweg ohne Neuladen. */
    const hinweis = /<p id="einsatz-regelsperre"[^>]*>(.*?)<\/p>/s.exec(html);
    expect(hinweis, "Hinweis über der Tabelle").not.toBe(null);
    expect(hinweis[1]).toContain("Ruhezeit, Rita");
    expect(hinweis[1]).toContain("18.11.");
    expect(hinweis[1]).toContain("Ruhezeit unter 11 Stunden");
    expect(hinweis[1]).toMatch(/^<strong>Nicht gespeichert/);
    expect(hinweis[1]).toMatch(/bleiben erhalten/);
    expect(hinweis[1]).not.toMatch(/Rolle/);
    /* Genau die betroffene Zelle: Name nennt die Sperre, verweist auf den Hinweis. */
    const zellen = [...html.matchAll(/<td[^>]*aria-describedby="einsatz-regelsperre"[^>]*>/g)].map((x) => x[0]);
    expect(zellen).toHaveLength(1);
    expect(zellen[0]).toMatch(/aria-label="[^"]*Ruhezeit, Rita am 18\.11\.: [^"]*— nicht gespeichert, Regel verletzt"/);
    expect(zellen[0]).toMatch(/outline:2px solid/);
  });

  it("Sperre in einem anderen Monat: Hinweis mit Weg dorthin, keine Zelle markiert; ohne Sperre nichts davon", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-01T09:00:00.000Z"), toFake: ["Date"] });   // zeit-ok: feste Uhr der Prüfung
    const { ma, sitz } = aufbau();
    await sperreSetzen({ personId: ma.id, datum: "2026-12-03" });
    const html = renderToStaticMarkup(h(Einsatzplan, { sitz, ym: "2026-11", setYm() {}, akt, oeffnePerson() {} }));
    expect(html).toContain('id="einsatz-regelsperre"');
    expect(html).toContain("Zu Dezember 2026");
    expect(html).not.toContain('aria-describedby="einsatz-regelsperre"');
    SP.ausstehendVerwerfen();
    const ohne = renderToStaticMarkup(h(Einsatzplan, { sitz, ym: "2026-11", setYm() {}, akt, oeffnePerson() {} }));
    expect(ohne).not.toContain("einsatz-regelsperre");
  });
});
