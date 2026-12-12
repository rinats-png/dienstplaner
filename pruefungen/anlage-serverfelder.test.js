/* Anlegewege eines Betriebs (Betreiber-Speichern, /api/bestand-anlegen mit eigenem Inhalt): Serverfelder setzt der Server.
   § 34a GewO (Betreiberentscheidung 12.12.2026, Abschnitt 4): Stand und Beginn der Prüfung kommen nie aus der Übermittlung. */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { zusammenfuehren } from "../server/lib/rechte.mjs";
import { betriebstag as betriebstagHeute } from "../server/lib/betriebszeit.mjs";

const WIRT = "127.0.0.1:3000";
const ALT = "1999-01-01T00:00:00.000Z";
const marke = { id: "q-sk", name: "Sachkunde §34a", s34a: "sachkunde", harteSperre: true };
const betrieb = (id, extra = {}) => ({
  id, name: id, branche: "sicherheit", status: "aktiv", einheiten: [{ id: "e1", name: "E" }], abweichungen: {}, einstempeln: {},
  erfassung: {}, anfragen: [], abwesenheiten: [], qualifikationen: [marke],
  einsatzorteGeaendertAm: ALT, einsatzorteGeaendertVon: "x",
  dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 },
    ortGeaendertAm: ALT, ortGeaendertVon: "x" }],
  einstellungen: {
    s34a: { aktiv: true, seit: "2099-01-01", von: "x", bestaetigt: true },
    geoPruefung: true, geoPruefungAktiviertAm: ALT, geoPruefungAktiviertVon: "x", geoModus: "pflicht",
    geoModusGeaendertAm: ALT, geoModusGeaendertVon: "x",
    offlineStempelVertrauen: true, offlineStempelVertrauenAm: ALT, offlineStempelVertrauenVon: "x",
    stundenkontoUebertrag: { 2027: { art: "voll", am: ALT, von: "x" } },
    planFreigabePflicht: true, planFreigabePflichtGeaendertAm: ALT, planFreigabePflichtGeaendertVon: "x",
    resturlaubHinweise: "aus", resturlaubHinweiseAm: ALT, resturlaubHinweiseVon: "x",
  },
  personen: [{ id: "p1", vorname: "A", nachname: "B", rolle: "leitung", bereich: "ALLE", status: "aktiv",
    zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }], qualifikationen: ["q-sk"], imSchichtdienst: false,
    s34aRuht: true, schichtdienstAb: "2099-01-01", urlaubshinweis: "2099-01-01",
    qualNachweise: [{ qualId: "q-sk", ablauf: null, datei: null, vorhanden: true, erfasstAm: ALT, erfasstVon: "x" }] }],
  ...extra,
});

const serverfelder = (m) => {
  expect(m.einstellungen.s34a).toEqual({ aktiv: true, seit: betriebstagHeute(), von: "anlage" });
  for (const f of ["geoPruefung", "geoPruefungAktiviertAm", "geoPruefungAktiviertVon", "geoModus", "geoModusGeaendertAm",
    "geoModusGeaendertVon", "offlineStempelVertrauen", "offlineStempelVertrauenAm", "offlineStempelVertrauenVon",
    "stundenkontoUebertrag", "planFreigabePflichtGeaendertAm", "planFreigabePflichtGeaendertVon", "resturlaubHinweiseAm",
    "resturlaubHinweiseVon"]) expect(m.einstellungen, f).not.toHaveProperty(f);
  /* Die Werte, die nichts lockern, bleiben. */
  expect(m.einstellungen).toMatchObject({ planFreigabePflicht: true, resturlaubHinweise: "aus" });
  expect(m).not.toHaveProperty("einsatzorteGeaendertAm");
  expect(m).not.toHaveProperty("einsatzorteGeaendertVon");
  expect(m.dienstarten[0]).not.toHaveProperty("ortGeaendertAm");
  expect(m.dienstarten[0]).not.toHaveProperty("ortGeaendertVon");
  const p = m.personen[0];
  for (const f of ["s34aRuht", "schichtdienstAb", "urlaubshinweis"]) expect(p, f).not.toHaveProperty(f);
  expect(p.qualNachweise[0]).toMatchObject({ qualId: "q-sk", vorhanden: true, erfasstVon: null });
  expect(p.qualNachweise[0].erfasstAm.slice(0, 4)).not.toBe("1999");
  expect(m.qualifikationen.find((q) => q.id === "q-sk").harteSperre).toBe(false);
};
const weitere = () => [
  /* Sicherheit/Leitstelle ohne jede Angabe: die Prüfung entsteht trotzdem. */
  betrieb("m-leit", { branche: "leitstelle", einstellungen: {}, qualifikationen: [], personen: [] }),
  /* Andere Branche: keine Pflicht; eine wirkungslose Angabe entfällt, eine eingeschaltete bleibt mit Serverstand. */
  betrieb("m-aus", { branche: "handel", einstellungen: { s34a: { aktiv: false, seit: "2099-01-01" } }, personen: [] }),
  betrieb("m-vorgabe", { branche: "pflege", einstellungen: { geoPruefung: false, offlineStempelVertrauen: false }, personen: [] }),
  betrieb("m-an", { branche: "handel", einstellungen: { s34a: { aktiv: true, seit: "2099-01-01", von: "x" } }, personen: [] }),
];
const uebrige = (liste) => {
  const von = (id) => liste.find((m) => m.id === id);
  expect(von("m-leit").einstellungen.s34a).toEqual({ aktiv: true, seit: betriebstagHeute(), von: "anlage" });
  expect(von("m-leit").qualifikationen.filter((q) => q.s34a)).toHaveLength(5);
  expect(von("m-aus").einstellungen).not.toHaveProperty("s34a");
  expect(von("m-vorgabe").einstellungen).toMatchObject({ geoPruefung: false, offlineStempelVertrauen: false });
  expect(von("m-an").einstellungen.s34a).toEqual({ aktiv: true, seit: betriebstagHeute(), von: "anlage" });
};

describe("Betreiber-Speichern: neu angelegter Betrieb", () => {
  it("Serverfelder aus der Übermittlung zählen nicht", () => {
    const r = zusammenfuehren({ version: 9, mandanten: [] }, { version: 9, mandanten: [betrieb("m-neu"), ...weitere()] },
      { rolle: "betreiber", person: null });
    expect(r.verweigert).toBeUndefined();
    serverfelder(r.mandanten[0]);
    uebrige(r.mandanten);
  });
});

describe("/api/bestand-anlegen mit eigenem Inhalt", () => {
  let wurzel, laden, daten, B, token;
  let nr = 0;
  const anfrage = async (pfad, rumpf, t) => {
    nr += 1;
    const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: "POST", headers: { host: WIRT, origin: `http://${WIRT}`,
      "x-forwarded-for": `10.34.0.${nr}`, "content-type": "application/json", ...(t ? { authorization: `Bearer ${t}` } : {}) },
    body: JSON.stringify(rumpf) }), {});
    return { status: a.status, ...(await a.json().catch(() => ({}))) };
  };
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-anlage-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    daten = (await import("../server/funktionen/daten.mjs")).default;
    B = await import("../server/lib/bestand.mjs");
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    const code = "ANL1-AAAA-0001";
    await kontoSchreiben(laden(), ablageSchluessel(code), { name: "betr", bestand: "anl-betreiber", rolle: "betreiber",
      person: null, betrieb: 0, angelegt: "2026-01-01T00:00:00.000Z" });
    token = (await anfrage("/api/anmelden", { zugangscode: code })).token;
    expect(token).toBeTruthy();
  }, 120000);
  afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

  it("Serverfelder aus dem Inhalt zählen nicht", async () => {
    const a = await anfrage("/api/bestand-anlegen", { bestand: "anl-neu",
      inhalt: { version: 9, stand: 1, session: null, mandanten: [betrieb("m-neu"), ...weitere()] } }, token);
    expect(a.status, JSON.stringify(a)).toBe(200);
    const liste = (await B.bestandLesen(laden(), "anl-neu")).bestand.mandanten;
    serverfelder(liste[0]);
    uebrige(liste);
  });
});
