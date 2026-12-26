/* ==========================================================================
   W7-REQ048-PERSIST — Regressionstest BUG-REQ048-PERSISTENZ

   Prüft:
   1. Echte Datei-Ablage & Reload-Konsistenz: POST /api/dienstmodell/uebernehmen
      persistiert alle kanonischen Modellfelder identisch zur Antwort.
   2. person.schichtmodellZuordnungen werden konsistent zur Simulation angelegt
      (Reserve/Nicht-Schicht unberührt, implizites Betriebsmodell bis Vortag
      erhalten, gültiger Versatz gemäß Rotation, pruefeZuordnungen === null).
   3. Sicht-/Schreibschutz: Beschäftigte sehen nur id/name/tage; PUT /api/bestand
      nimmt keine gefälschten Übernahme-Stempel an und weist ungültige Felder ab.
   4. Folgewahl (späteres Datum & gleiches künftiges Datum), LIFO-Rollback über
      dienstmodellRueckwegAnwenden sowie Abweisung bei INTERVALL_INVERTIERT.
   5. Rückwärtskompatibilität für Legacy-Modelle (ohne Intervallfelder, mit wochen)
      und Personen mit bewusster Lücke.
   6. Strenge Ablehnung unbekannter und ungültiger Felder in pruefeModelle.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { dienstmodellBehandeln, dienstmodellRueckwegAnwenden } from "../server/funktionen/dienstmodell.mjs";
import {
  pruefeModelle,
  pruefeZuordnungen,
  modellVerzeichnis,
  anzuwendendesModell,
  modellDienstAm,
  schichtzuordnungZusammen,
} from "../server/lib/schichtzuordnung.mjs";
import { modellById } from "../server/lib/engine/dienstmodell-bibliothek.mjs";
import { berechneGruppenVersatz, personenVerteilen, simuliereDienstmodell } from "../server/lib/engine/dienstmodell-simulator.mjs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";

const HEUTE = "2026-12-20";
const T0 = Date.UTC(2026, 11, 20, 10, 0, 0);
const RAUM = "w7-req048-raum";

function baueMandant(extra = {}) {
  const personen = [];
  for (let i = 1; i <= 12; i++) {
    personen.push({
      id: `p-${String(i).padStart(2, "0")}`,
      vorname: `MA${i}`,
      nachname: `Test${i}`,
      einheit: `g-${((i - 1) % 4) + 1}`,
      rolle: "mitarbeiter",
      wochenstunden: 40,
      imSchichtdienst: true,
      springer: false,
      quals: i <= 4 ? ["fk"] : [],
      eintritt: "2024-01-01",
    });
  }
  personen.push(
    {
      id: "res-1",
      vorname: "Reserve",
      nachname: "Pool",
      einheit: "pool",
      rolle: "mitarbeiter",
      wochenstunden: 40,
      imSchichtdienst: true,
      springer: true,
      quals: ["fk"],
      eintritt: "2024-01-01",
    },
    {
      id: "l-001",
      vorname: "Leitung",
      nachname: "Test",
      einheit: "g-1",
      rolle: "leitung",
      wochenstunden: 40,
      imSchichtdienst: false,
      springer: false,
      quals: [],
      eintritt: "2024-01-01",
    },
  );
  return {
    id: "m-req048",
    name: "REQ048 Testbetrieb",
    branche: "industrie",
    bundesland: "NW",
    einstellungen: { sollWochenstunden: 40, ruhezeit: 11, maxFolge: 6 },
    einheiten: [
      { id: "g-1", name: "Gruppe 1" },
      { id: "g-2", name: "Gruppe 2" },
      { id: "g-3", name: "Gruppe 3" },
      { id: "g-4", name: "Gruppe 4" },
      { id: "pool", name: "Pool", pool: true },
    ],
    dienstarten: [
      { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", mindest: 2, mindestQual: { fk: 1 } },
      { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", mindest: 2, mindestQual: { fk: 1 } },
      { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", mindest: 2, mindestQual: { fk: 1 } },
      { id: "T12", name: "Tag 12", kurz: "T12", start: "06:00", ende: "18:00", mindest: 2 },
      { id: "N12", name: "Nacht 12", kurz: "N12", start: "18:00", ende: "06:00", mindest: 2 },
    ],
    qualifikationen: [{ id: "fk", name: "Fachkraft", nachweisPflicht: true }],
    zyklus: { wochen: 1, tage: ["F", "F", "S", "S", "N", "-", "-"] },
    personen,
    abweichungen: { "p-01|2027-01-12": "F" },
    abwesenheiten: [{ id: "abw-1", personId: "p-02", von: "2027-01-11", bis: "2027-01-13", art: "urlaub" }],
    schichtmodelle: [],
    ...extra,
  };
}

const mkAuthReq = (pfad, token, body) => new Request(`http://localhost:3000${pfad}`, {
  method: "POST",
  headers: {
    host: "localhost:3000",
    origin: "http://localhost:3000",
    "content-type": "application/json",
    authorization: `Bearer ${token}`,
  },
  body: JSON.stringify(body),
});

let wurzel;
let store;
let bestandLesen;
let bestandSchreiben;
let sitzungAnlegen;
let altDaten;
let altAblage;
let altPfeffer;

async function vorschauUndUebernehmen(token, { modellId, abDatum, horizont = "monat" }) {
  const pRes = await dienstmodellBehandeln(mkAuthReq("/api/dienstmodell/uebernehmen-vorschau", token, {
    modellId, abDatum, horizont,
  }), { store, heute: HEUTE });
  expect(pRes.status).toBe(200);
  const pJson = await pRes.json();
  const uRes = await dienstmodellBehandeln(mkAuthReq("/api/dienstmodell/uebernehmen", token, {
    modellId,
    abDatum,
    horizont,
    checklisteBestaetigt: true,
    vorschauHash: pJson.vorschau.vorschauHash,
  }), { store, heute: HEUTE });
  const uJson = await uRes.json();
  return { pJson, uRes, uJson };
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(T0));
  altDaten = process.env.CENTRIC_DATEN;
  altAblage = process.env.CENTRIC_ABLAGE;
  altPfeffer = process.env.CENTRIC_PFEFFER;
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w7-req048-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-req048-0123456789";
  const ablage = await import("../server/lib/ablage.mjs");
  const bestand = await import("../server/lib/bestand.mjs");
  const sitzungen = await import("../server/lib/sitzungen.mjs");
  store = ablage.getStore({ name: "centric", consistency: "strong" });
  bestandLesen = bestand.bestandLesen;
  bestandSchreiben = bestand.bestandSchreiben;
  sitzungAnlegen = sitzungen.sitzungAnlegen;
});

afterAll(async () => {
  vi.useRealTimers();
  if (altDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = altDaten;
  if (altAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = altAblage;
  if (altPfeffer === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = altPfeffer;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("W7-REQ048-PERSIST: Echte Datei-Persistenz, Zuordnungen & Rollback", () => {
  it("persistiert alle kanonischen Modellfelder & person.schichtmodellZuordnungen identisch und reversibel (LIFO)", async () => {
    const raum = `${RAUM}-main`;
    const mStart = baueMandant();
    await bestandSchreiben(store, raum, { version: 9, mandanten: [mStart] }, { durch: "Pruefung" });
    const leitungS = await sitzungAnlegen({
      bestand: raum, name: "Leitung", rolle: "leitung", person: "l-001", betrieb: 0, mandantId: mStart.id, faktor: true,
    }, 3600 * 1000);

    // 1. Erste Übernahme ab 2027-01-10
    const { pJson: p1, uRes: r1, uJson: u1 } = await vorschauUndUebernehmen(leitungS.token, {
      modellId: "vier-x-vier-entzerrt", abDatum: "2027-01-10",
    });
    expect(r1.status).toBe(200);
    expect(u1.ok).toBe(true);
    expect(p1.vorschau.betroffenePersonen).toBe(12);
    expect(p1.vorschau.reservePoolUnveraendert).toBe(1);

    // Reload direkt aus Datei-Ablage
    const gel1 = (await bestandLesen(store, raum)).bestand;
    const m1 = gel1.mandanten[0];
    expect(m1.schichtmodelle).toHaveLength(1);
    const gespeichertM1 = m1.schichtmodelle[0];
    expect(gespeichertM1).toEqual(u1.uebernommen);
    expect(gespeichertM1).toMatchObject({
      vorlageId: "vier-x-vier-entzerrt",
      gruppen: 4,
      versatzTage: 4,
      gueltigAb: "2027-01-10",
      gueltigBis: null,
      aktiv: true,
      vorschauHash: p1.vorschau.vorschauHash,
      uebernommenAm: new Date(T0).toISOString(),
      version: 1,
    });
    expect(typeof gespeichertM1.uebernommenVon).toBe("string");
    expect(pruefeModelle(m1.schichtmodelle, m1.dienstarten)).toBeNull();

    // Abweichungen und Abwesenheiten unberührt
    expect(m1.abweichungen["p-01|2027-01-12"]).toBe("F");
    expect(m1.abwesenheiten).toHaveLength(1);

    // person.schichtmodellZuordnungen konsistent zur Simulation
    const mod1 = modellById("vier-x-vier-entzerrt");
    const sim1 = simuliereDienstmodell(mStart, mod1, { stichtag: "2027-01-10", horizont: "monat" });
    const vert1 = personenVerteilen(mStart, mod1.gruppen, sim1.von, sim1.bis);
    const gv1 = berechneGruppenVersatz(mod1, mod1.gruppen);
    const verz1 = modellVerzeichnis(m1);

    for (let gi = 0; gi < vert1.gruppen.length; gi++) {
      const erwartetVersatz = (mod1.tage.length - (gv1[gi] % mod1.tage.length)) % mod1.tage.length;
      for (const origP of vert1.gruppen[gi]) {
        const pNach = m1.personen.find((x) => x.id === origP.id);
        expect(pruefeZuordnungen(pNach.schichtmodellZuordnungen, verz1), origP.id).toBeNull();
        expect(pNach.schichtmodellZuordnungen).toHaveLength(2);
        expect(pNach.schichtmodellZuordnungen[0]).toMatchObject({
          modellId: "betrieb", gueltigAb: null, gueltigBis: "2027-01-09",
        });
        expect(pNach.schichtmodellZuordnungen[1]).toMatchObject({
          modellId: u1.uebernommen.id, gueltigAb: "2027-01-10", gueltigBis: null, versatz: erwartetVersatz,
        });
        expect(anzuwendendesModell(m1, pNach, "2027-01-09")).toMatchObject({ art: "modell", modellId: "betrieb" });
        expect(anzuwendendesModell(m1, pNach, "2027-01-10")).toMatchObject({ art: "modell", modellId: u1.uebernommen.id, versatz: erwartetVersatz });
        const erwartetDienst = mod1.tage[((0 - gv1[gi]) % mod1.tage.length + mod1.tage.length) % mod1.tage.length];
        expect(modellDienstAm(m1, pNach, "2027-01-10").dienstId).toBe(erwartetDienst === "-" ? null : erwartetDienst);
      }
    }
    // Reserve & Nicht-Schicht bleiben ohne Zuordnung
    for (const unveraendertId of ["res-1", "l-001"]) {
      const pUnv = m1.personen.find((x) => x.id === unveraendertId);
      expect(Object.prototype.hasOwnProperty.call(pUnv, "schichtmodellZuordnungen"), unveraendertId).toBe(false);
    }

    // Sichtprüfung: Mitarbeiter sieht nur id/name/tage ohne Übernahme-Stempel
    const maSicht = bestandFuerRolle(gel1, { rolle: "mitarbeiter", person: "p-01", betrieb: 0, mandantId: mStart.id });
    expect(maSicht.mandanten[0].schichtmodelle).toEqual([{
      id: gespeichertM1.id, name: gespeichertM1.name, tage: gespeichertM1.tage,
    }]);
    expect(JSON.stringify(maSicht)).not.toContain(gespeichertM1.vorschauHash);
    expect(JSON.stringify(maSicht)).not.toContain("uebernommenVon");

    // 2. Zweite Übernahme ab 2027-01-15 -> befristet Vorgänger-Modell & -Zuordnungen zum 2027-01-14
    const { uRes: r2, uJson: u2 } = await vorschauUndUebernehmen(leitungS.token, {
      modellId: "panama", abDatum: "2027-01-15",
    });
    expect(r2.status).toBe(200);
    expect(u2.rueckweg.vorherigeModelle).toHaveLength(1);
    expect(u2.rueckweg.vorherigeModelle[0].id).toBe(u1.uebernommen.id);
    expect(u2.rueckweg.vorherigeZuordnungen).toHaveLength(12);

    const m2 = (await bestandLesen(store, raum)).bestand.mandanten[0];
    expect(m2.schichtmodelle).toHaveLength(2);
    expect(m2.schichtmodelle[0]).toMatchObject({
      id: u1.uebernommen.id, gueltigAb: "2027-01-10", gueltigBis: "2027-01-14", aktiv: true, version: 2,
    });
    expect(m2.schichtmodelle[1]).toEqual(u2.uebernommen);
    expect(pruefeModelle(m2.schichtmodelle, m2.dienstarten)).toBeNull();
    const verz2 = modellVerzeichnis(m2);
    const p01Nach2 = m2.personen.find((x) => x.id === "p-01");
    expect(pruefeZuordnungen(p01Nach2.schichtmodellZuordnungen, verz2)).toBeNull();
    expect(p01Nach2.schichtmodellZuordnungen).toHaveLength(3);
    expect(anzuwendendesModell(m2, p01Nach2, "2027-01-09").modellId).toBe("betrieb");
    expect(anzuwendendesModell(m2, p01Nach2, "2027-01-14").modellId).toBe(u1.uebernommen.id);
    expect(anzuwendendesModell(m2, p01Nach2, "2027-01-15").modellId).toBe(u2.uebernommen.id);

    // Out-of-order Rollback (rueckweg1 vor rueckweg2) wird fail-closed abgewiesen
    const falschRb = dienstmodellRueckwegAnwenden(m2, u1.rueckweg);
    expect(falschRb.ok).toBe(false);
    expect(falschRb.code).toBe("RUECKWEG_KONFLIKT");

    // LIFO-Rollback: erst u2, auf Ablage schreiben & neu laden
    const rb2 = dienstmodellRueckwegAnwenden(m2, u2.rueckweg);
    expect(rb2.ok).toBe(true);
    expect(rb2.entferntesModellId).toBe(u2.uebernommen.id);
    expect(rb2.wiederhergestellteModelle).toBe(1);
    expect(rb2.wiederhergestelltePersonen).toBe(12);
    await bestandSchreiben(store, raum, { version: 9, mandanten: [rb2.mandant] }, { durch: "Rollback 2" });
    const nachRb2 = (await bestandLesen(store, raum)).bestand.mandanten[0];
    expect(nachRb2.schichtmodelle).toEqual(m1.schichtmodelle);
    expect(nachRb2.personen).toEqual(m1.personen);

    // Dann u1 zurücknehmen -> Ausgangszustand ohne schichtmodelle & ohne schichtmodellZuordnungen
    const rb1 = dienstmodellRueckwegAnwenden(nachRb2, u1.rueckweg);
    expect(rb1.ok).toBe(true);
    expect(rb1.wiederhergestelltePersonen).toBe(12);
    await bestandSchreiben(store, raum, { version: 9, mandanten: [rb1.mandant] }, { durch: "Rollback 1" });
    const nachRb1 = (await bestandLesen(store, raum)).bestand.mandanten[0];
    expect(nachRb1.schichtmodelle).toEqual([]);
    for (const p of nachRb1.personen) {
      expect(Object.prototype.hasOwnProperty.call(p, "schichtmodellZuordnungen"), p.id).toBe(false);
    }
  });

  it("ersetzt ein noch nicht gestartetes Modell am selben künftigen Starttag sauber und lehnt spätere Modelle/Zuordnungen mit 422 ab", async () => {
    const raum = `${RAUM}-sameday`;
    const mStart = baueMandant();
    await bestandSchreiben(store, raum, { version: 9, mandanten: [mStart] }, { durch: "Pruefung" });
    const leitungS = await sitzungAnlegen({
      bestand: raum, name: "Leitung", rolle: "leitung", person: "l-001", betrieb: 0, mandantId: mStart.id, faktor: true,
    }, 3600 * 1000);

    const { uRes: r1, uJson: u1 } = await vorschauUndUebernehmen(leitungS.token, {
      modellId: "vier-x-vier", abDatum: "2027-01-10",
    });
    expect(r1.status).toBe(200);

    // Früheres Datum als bestehendes Modell (2027-01-05 < 2027-01-10) -> 422 INTERVALL_INVERTIERT
    const invRes = await dienstmodellBehandeln(mkAuthReq("/api/dienstmodell/uebernehmen-vorschau", leitungS.token, {
      modellId: "panama", abDatum: "2027-01-05", horizont: "monat",
    }), { store, heute: HEUTE });
    expect(invRes.status).toBe(422);
    expect((await invRes.json()).code).toBe("INTERVALL_INVERTIERT");

    // Gleiches künftiges Startdatum 2027-01-10 -> r1 wird deaktiviert (kein invertiertes gueltigBis) & Zuordnungen ersetzt
    const { uRes: r2, uJson: u2 } = await vorschauUndUebernehmen(leitungS.token, {
      modellId: "panama", abDatum: "2027-01-10",
    });
    expect(r2.status).toBe(200);
    const m2 = (await bestandLesen(store, raum)).bestand.mandanten[0];
    expect(m2.schichtmodelle[0]).toMatchObject({ id: u1.uebernommen.id, aktiv: false, gueltigAb: "2027-01-10", gueltigBis: null });
    expect(m2.schichtmodelle[1]).toMatchObject({ id: u2.uebernommen.id, aktiv: true, gueltigAb: "2027-01-10", gueltigBis: null });
    expect(pruefeModelle(m2.schichtmodelle, m2.dienstarten)).toBeNull();
    const verz2 = modellVerzeichnis(m2);
    const p01 = m2.personen.find((x) => x.id === "p-01");
    expect(pruefeZuordnungen(p01.schichtmodellZuordnungen, verz2)).toBeNull();
    expect(p01.schichtmodellZuordnungen).toHaveLength(2);
    expect(anzuwendendesModell(m2, p01, "2027-01-10").modellId).toBe(u2.uebernommen.id);

    // Rollback von r2 aktiviert r1 wieder und stellt r1-Zuordnungen her
    const rb2 = dienstmodellRueckwegAnwenden(m2, u2.rueckweg);
    expect(rb2.ok).toBe(true);
    expect(rb2.mandant.schichtmodelle).toHaveLength(1);
    expect(rb2.mandant.schichtmodelle[0]).toMatchObject({ id: u1.uebernommen.id, aktiv: true, gueltigBis: null });
    expect(anzuwendendesModell(rb2.mandant, rb2.mandant.personen.find((x) => x.id === "p-01"), "2027-01-10").modellId).toBe(u1.uebernommen.id);
  });

  it("wahrt Rückwärtskompatibilität für Legacy-Modelle (mit wochen, ohne Intervallfelder) und Lücken-Zuordnungen", async () => {
    const raum = `${RAUM}-legacy`;
    const mStart = baueMandant({
      schichtmodelle: [{ id: "legacy-1", name: "Altmodell", wochen: 1, tage: ["F", "F", "S", "S", "-", "-", "-"] }],
    });
    const pLuecke = mStart.personen.find((p) => p.id === "p-01");
    pLuecke.schichtmodellZuordnungen = [
      { id: "alt-gap", modellId: "legacy-1", gueltigAb: "2026-11-01", gueltigBis: "2027-01-05", versatz: 0 },
    ];
    await bestandSchreiben(store, raum, { version: 9, mandanten: [mStart] }, { durch: "Pruefung" });
    const leitungS = await sitzungAnlegen({
      bestand: raum, name: "Leitung", rolle: "leitung", person: "l-001", betrieb: 0, mandantId: mStart.id, faktor: true,
    }, 3600 * 1000);

    const { uRes, uJson } = await vorschauUndUebernehmen(leitungS.token, {
      modellId: "vier-x-vier", abDatum: "2027-01-10",
    });
    expect(uRes.status).toBe(200);
    const mNach = (await bestandLesen(store, raum)).bestand.mandanten[0];
    expect(mNach.schichtmodelle[0]).toEqual({ id: "legacy-1", name: "Altmodell", wochen: 1, tage: ["F", "F", "S", "S", "-", "-", "-"] });
    expect(mNach.schichtmodelle[1]).toEqual(uJson.uebernommen);
    const pNach = mNach.personen.find((p) => p.id === "p-01");
    expect(pNach.schichtmodellZuordnungen[0]).toEqual({ id: "alt-gap", modellId: "legacy-1", gueltigAb: "2026-11-01", gueltigBis: "2027-01-05", versatz: 0 });
    expect(anzuwendendesModell(mNach, pNach, "2027-01-07")).toEqual({ art: "keine" });
    expect(anzuwendendesModell(mNach, pNach, "2027-01-10").modellId).toBe(uJson.uebernommen.id);
  });

  it("blockiert gefälschte Übernahme-Stempel in schichtzuordnungZusammen und weist ungültige/unbekannte Modellfelder strikt ab", () => {
    const m = baueMandant();
    const basis = { id: "dm-valid", name: "Valid", tage: ["F", "-"] };
    // Minimaler Legacy-Eintrag bleibt gültig
    expect(pruefeModelle([basis], m.dienstarten)).toBeNull();

    // Vollständiger kanonischer Eintrag ist gültig
    const voll = {
      ...basis,
      vorlageId: "vier-x-vier",
      gruppen: 4,
      versatzTage: 4,
      gueltigAb: "2027-01-10",
      gueltigBis: "2027-12-31",
      aktiv: true,
      vorschauHash: "0123456789abcdef",
      uebernommenAm: "2026-12-20T10:00:00.000Z",
      uebernommenVon: "s:abcd1234:ef012345",
      geaendertAm: "2026-12-20T10:00:00.000Z",
      geaendertVon: "s:abcd1234:ef012345",
      version: 1,
    };
    expect(pruefeModelle([voll], m.dienstarten)).toBeNull();

    // Gefälschte Übernahme-Stempel über PUT /api/bestand (schichtzuordnungZusammen) werden verworfen
    const ktx = { darf: true, person: "l-001", jetzt: "2026-12-20T11:00:00.000Z", heute: HEUTE };
    const neuMitFaelschung = schichtzuordnungZusammen(
      { ...m, schichtmodelle: [] },
      { ...m, schichtmodelle: [{ ...voll, id: "dm-client" }] },
      ktx,
    );
    expect(neuMitFaelschung.grund).toBeUndefined();
    const gespeichertClient = neuMitFaelschung.mandant.schichtmodelle[0];
    expect(Object.prototype.hasOwnProperty.call(gespeichertClient, "vorschauHash")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(gespeichertClient, "uebernommenAm")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(gespeichertClient, "uebernommenVon")).toBe(false);

    // Bestehendes Übernahme-Modell behält Original-Stempel bei Umbenennung trotz Fälschungsversuch
    const altMitModell = { ...m, schichtmodelle: [voll] };
    const umbenannt = schichtzuordnungZusammen(
      altMitModell,
      { ...m, schichtmodelle: [{ ...voll, name: "Neu", vorschauHash: "fedcba9876543210", uebernommenVon: "angreifer" }] },
      ktx,
    );
    expect(umbenannt.grund).toBeUndefined();
    expect(umbenannt.mandant.schichtmodelle[0]).toMatchObject({
      name: "Neu",
      vorschauHash: voll.vorschauHash,
      uebernommenAm: voll.uebernommenAm,
      uebernommenVon: voll.uebernommenVon,
      version: 2,
    });

    // Unbekannte & ungültige Felder strikt abgewiesen
    const protoObj = JSON.parse('{"id":"dm-p","name":"P","tage":["F"],"__proto__":{"evil":true}}');
    expect(pruefeModelle([protoObj], m.dienstarten)).toMatchObject({ code: "FORM" });

    const ungueltige = [
      [{ ...basis, extra: 1 }, "FORM"],
      [{ ...basis, wochen: 2 }, "FORM"],
      [{ ...basis, fassungen: [] }, "FORM"],
      [{ ...basis, gueltigAb: "2027-02-30" }, "DATUM"],
      [{ ...basis, gueltigBis: "01.01.2027" }, "DATUM"],
      [{ ...basis, gueltigAb: undefined }, "DATUM"],
      [{ ...basis, gueltigAb: "2027-01-10", gueltigBis: "2027-01-09" }, "REIHENFOLGE"],
      [{ ...basis, aktiv: "true" }, "FORM"],
      [{ ...basis, aktiv: null }, "FORM"],
      [{ ...basis, gruppen: 0 }, "FORM"],
      [{ ...basis, gruppen: 1.5 }, "FORM"],
      [{ ...basis, gruppen: 101 }, "FORM"],
      [{ ...basis, gruppen: "4" }, "FORM"],
      [{ ...basis, versatzTage: -1 }, "VERSATZ"],
      [{ ...basis, versatzTage: 1001 }, "VERSATZ"],
      [{ ...basis, versatzTage: 1.5 }, "VERSATZ"],
      [{ ...basis, vorlageId: "bad id" }, "KENNUNG"],
      [{ ...basis, vorlageId: "x".repeat(41) }, "KENNUNG"],
      [{ ...basis, vorschauHash: "kurz" }, "FORM"],
      [{ ...basis, vorschauHash: "ZZZZZZZZZZZZZZZZ" }, "FORM"],
      [{ ...basis, uebernommenAm: "2027-02-30T00:00:00.000Z" }, "DATUM"],
      [{ ...basis, uebernommenAm: "2026-12-20T99:99:99Z" }, "DATUM"],
      [{ ...basis, uebernommenAm: "2026-12-20T24:00:00Z" }, "DATUM"],
      [{ ...basis, uebernommenAm: "2026-12-20T23:59:60Z" }, "DATUM"],
      [{ ...basis, uebernommenAm: "2026-12-20T10:00:00+01:00" }, "DATUM"],
      [{ ...basis, uebernommenAm: "2027-01-10" }, "DATUM"],
      [{ ...basis, uebernommenVon: "   " }, "FORM"],
      [{ ...basis, uebernommenVon: "x".repeat(81) }, "FORM"],
    ];
    for (const [obj, code] of ungueltige) {
      expect(pruefeModelle([obj], m.dienstarten), JSON.stringify(obj)).toMatchObject({ code });
    }
    // Gültige UTC-Zeitstempel ohne/mit Millisekunden bleiben zulässig
    expect(pruefeModelle([{ ...basis, uebernommenAm: "2026-12-20T10:00:00Z" }], m.dienstarten)).toBeNull();
    expect(pruefeModelle([{ ...basis, uebernommenAm: "2026-12-20T10:00:00.5Z" }], m.dienstarten)).toBeNull();

    // Rollback fail-closed bei ungültigen Eingaben / Prototype-Schlüsseln / manipulierten Rückwegen
    const protoRw = JSON.parse('{"modellId":"dm-x","beendenAb":"2027-01-10","__proto__":{"polluted":true}}');
    expect(dienstmodellRueckwegAnwenden(m, protoRw)).toMatchObject({ ok: false, code: "RUECKWEG_UNGUELTIG" });
    expect(dienstmodellRueckwegAnwenden(m, { modellId: "gibts-nicht", beendenAb: "2027-01-10" })).toMatchObject({ ok: false, code: "RUECKWEG_NICHT_GEFUNDEN" });
    expect(dienstmodellRueckwegAnwenden({ ...m, schichtmodelle: [{ ...voll, id: "dm-1" }] }, { modellId: "dm-1" }))
      .toMatchObject({ ok: false, code: "RUECKWEG_UNGUELTIG" });
  });

  it("bindet vorschauHash exakt an verteilungsModus, manuelleZuordnung, dienstMapping, name und seed", async () => {
    const raum = `${RAUM}-hash-bind`;
    const mStart = baueMandant();
    await bestandSchreiben(store, raum, { version: 9, mandanten: [mStart] }, { durch: "Pruefung" });
    const leitungS = await sitzungAnlegen({
      bestand: raum, name: "Leitung", rolle: "leitung", person: "l-001", betrieb: 0, mandantId: mStart.id, faktor: true,
    }, 3600 * 1000);

    const basisBody = {
      modellId: "vier-x-vier",
      abDatum: "2027-01-10",
      horizont: "monat",
      seed: 20261220,
      name: "Modell A",
      verteilungsModus: "manuell",
      manuelleZuordnung: { g1: ["p-01", "p-02"], g2: ["p-03"] },
      dienstMapping: { F: "F", S: "S", N: "N" },
    };
    const pRes = await dienstmodellBehandeln(mkAuthReq("/api/dienstmodell/uebernehmen-vorschau", leitungS.token, basisBody), {
      store, heute: HEUTE,
    });
    expect(pRes.status).toBe(200);
    const { vorschauHash } = (await pRes.json()).vorschau;

    const abweichungen = [
      ["verteilungsModus", { ...basisBody, verteilungsModus: "balanciert" }],
      ["manuelleZuordnung", { ...basisBody, manuelleZuordnung: { g1: ["p-01", "p-03"], g2: ["p-02"] } }],
      ["dienstMapping", { ...basisBody, dienstMapping: { F: "S", S: "S", N: "N" } }],
      ["name", { ...basisBody, name: "Modell B" }],
      ["seed", { ...basisBody, seed: 20261221 }],
    ];
    for (const [label, geaendert] of abweichungen) {
      const r = await dienstmodellBehandeln(mkAuthReq("/api/dienstmodell/uebernehmen", leitungS.token, {
        ...geaendert, checklisteBestaetigt: true, vorschauHash,
      }), { store, heute: HEUTE });
      expect(r.status, label).toBe(422);
      expect((await r.json()).code, label).toBe("VORSCHAU_VERALTET");
    }

    // Identische Daten mit anderer Schlüsselreihenfolge in manuelleZuordnung/dienstMapping -> 200 (kanonisch)
    const rOk = await dienstmodellBehandeln(mkAuthReq("/api/dienstmodell/uebernehmen", leitungS.token, {
      ...basisBody,
      manuelleZuordnung: { g2: ["p-03"], g1: ["p-01", "p-02"] },
      dienstMapping: { N: "N", F: "F", S: "S" },
      checklisteBestaetigt: true,
      vorschauHash,
    }), { store, heute: HEUTE });
    expect(rOk.status).toBe(200);
    const mNach = (await bestandLesen(store, raum)).bestand.mandanten[0];
    expect(mNach.schichtmodelle[0].name).toBe("Modell A");
  });

  it("dienstmodellRueckwegAnwenden weist alle Konflikt- und Manipulationsfälle fail-closed ab", async () => {
    const raum = `${RAUM}-rw-guards`;
    const mStart = baueMandant();
    await bestandSchreiben(store, raum, { version: 9, mandanten: [mStart] }, { durch: "Pruefung" });
    const leitungS = await sitzungAnlegen({
      bestand: raum, name: "Leitung", rolle: "leitung", person: "l-001", betrieb: 0, mandantId: mStart.id, faktor: true,
    }, 3600 * 1000);

    const { uJson: u1 } = await vorschauUndUebernehmen(leitungS.token, { modellId: "vier-x-vier", abDatum: "2027-01-10" });
    const m1 = (await bestandLesen(store, raum)).bestand.mandanten[0];

    // 1. Leere vorherigeZuordnungen, obwohl anderes Modell ab beendenAb existiert -> RUECKWEG_KONFLIKT
    const mMitSpaeterem = structuredClone(m1);
    mMitSpaeterem.schichtmodelle.push({ id: "dm-spaeter", name: "Später", tage: ["F"], gueltigAb: "2027-01-15", gueltigBis: null, aktiv: true });
    expect(dienstmodellRueckwegAnwenden(mMitSpaeterem, {
      modellId: u1.uebernommen.id, beendenAb: "2027-01-10", vorherigeModelle: [], vorherigeZuordnungen: [],
    })).toMatchObject({ ok: false, code: "RUECKWEG_KONFLIKT" });

    // 2. Leere vorherigeZuordnungen, aber Zuordnung verweist noch auf modellId -> RUECKWEG_KONFLIKT
    expect(dienstmodellRueckwegAnwenden(m1, {
      modellId: u1.uebernommen.id, beendenAb: "2027-01-10", vorherigeModelle: [], vorherigeZuordnungen: [],
    })).toMatchObject({ ok: false, code: "RUECKWEG_KONFLIKT" });

    // 3. Leere vorherigeZuordnungen, aber andere Zuordnung ab beendenAb vorhanden -> RUECKWEG_KONFLIKT
    const mNurFremdZuord = structuredClone(m1);
    for (const p of mNurFremdZuord.personen) delete p.schichtmodellZuordnungen;
    mNurFremdZuord.personen[0].schichtmodellZuordnungen = [
      { id: "z-fremd", modellId: "betrieb", gueltigAb: "2027-01-12", gueltigBis: null },
    ];
    expect(dienstmodellRueckwegAnwenden(mNurFremdZuord, {
      modellId: u1.uebernommen.id, beendenAb: "2027-01-10", vorherigeModelle: [], vorherigeZuordnungen: [],
    })).toMatchObject({ ok: false, code: "RUECKWEG_KONFLIKT" });

    // 4. Fehlende Person in vorherigeZuordnungen -> RUECKWEG_KONFLIKT
    const mOhneP01 = structuredClone(m1);
    mOhneP01.personen = mOhneP01.personen.filter((p) => p.id !== "p-01");
    expect(dienstmodellRueckwegAnwenden(mOhneP01, u1.rueckweg))
      .toMatchObject({ ok: false, code: "RUECKWEG_KONFLIKT" });

    // 5. Zweite Übernahme, dann Vorgängermodell gelöscht -> RUECKWEG_KONFLIKT
    const { uJson: u2 } = await vorschauUndUebernehmen(leitungS.token, { modellId: "panama", abDatum: "2027-01-15" });
    const m2 = (await bestandLesen(store, raum)).bestand.mandanten[0];
    const mOhneAltModell = structuredClone(m2);
    mOhneAltModell.schichtmodelle = mOhneAltModell.schichtmodelle.filter((x) => x.id !== u1.uebernommen.id);
    expect(dienstmodellRueckwegAnwenden(mOhneAltModell, u2.rueckweg))
      .toMatchObject({ ok: false, code: "RUECKWEG_KONFLIKT" });

    // 6. Manipulierter Modell-Snapshot (falsche ID / ungültiges Schema) -> RUECKWEG_UNGUELTIG
    const rwFalscheId = structuredClone(u2.rueckweg);
    rwFalscheId.vorherigeModelle[0].vorher.id = "andere-id";
    expect(dienstmodellRueckwegAnwenden(m2, rwFalscheId))
      .toMatchObject({ ok: false, code: "RUECKWEG_UNGUELTIG" });

    const rwUngueltigModell = structuredClone(u2.rueckweg);
    rwUngueltigModell.vorherigeModelle[0].vorher.aktiv = "ja";
    expect(dienstmodellRueckwegAnwenden(m2, rwUngueltigModell))
      .toMatchObject({ ok: false, code: "RUECKWEG_UNGUELTIG" });

    // 7. Manipulierter Zuordnungs-Snapshot (unbekanntes Modell / Überlappung) -> RUECKWEG_UNGUELTIG
    const rwUngueltigZuord = structuredClone(u2.rueckweg);
    rwUngueltigZuord.vorherigeZuordnungen[0].zuordnungenAlt.push({
      id: "z-kaputt", modellId: "gibts-nicht", gueltigAb: "2027-01-10", gueltigBis: null,
    });
    expect(dienstmodellRueckwegAnwenden(m2, rwUngueltigZuord))
      .toMatchObject({ ok: false, code: "RUECKWEG_UNGUELTIG" });
  });
});
