/* ==========================================================================
   W41-KERN-KANTEN-UI — Kanten-Fixes aus W40-KERNABLAEUFE-AUDIT
   1. Tauschbörse: String()-Normalisierung bei ID-Vergleichen, korrigierter
      Sichtkommentar, Desktop-Sheet mit TauschVorwarnung (Parität zu Mobil).
   2. Ausgaben (ausgaben.js): BOM + CRLF über csvDatei in exportZuschlaege und exportCSV.
   3. Abwesenheit / Einteilungen: String()-Normalisierung für pid und Europe/Berlin
      im Protokollzeitstempel.
   4. Rollenvergabe: String(p.id)-Normalisierung im Map-Lookup und Duplikat-ID-Prüfung.
   ========================================================================== */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const DOWNLOADS = [];
vi.mock("../src/lib/download.js", async (original) => ({
  ...(await original()),
  lade: (name, inhalt) => { DOWNLOADS.push({ name, inhalt: String(inhalt) }); return true; },
}));
vi.mock("../src/lib/entwurfsweg.js", async (orig) => ({ ...(await orig()), ENTWURFSMODELL_AN: false }));

import { Tauschboerse } from "../src/ansichten/tauschboerse.jsx";
import { aktionenAusgaben } from "../src/app/aktionen/ausgaben.js";
import { einteilungenImZeitraum, mitFreigabeSchreiben } from "../src/lib/abwesenheit-einteilungen.js";
import { pruefeRollenwechsel } from "../server/lib/rollenvergabe.mjs";
import { heute } from "../src/lib/datum.js";
import { addDays } from "../src/regelwerk.js";

const lies = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
const TAG = addDays(heute(), 10);

describe("1. Tauschbörse: ID-Normalisierung, Kommentar und Desktop-Vorwarnung", () => {
  const person = (id, nachname, rolle = "mitarbeiter", einheit = "e1") => ({
    id, vorname: "V", nachname, status: "aktiv", eintritt: "2020-01-01", rolle,
    qualifikationen: [], wochenstunden: 40, imSchichtdienst: true,
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }],
  });
  const arten = [
    { id: "F", name: "Frueh", kurz: "F", farbe: "#336699", pause: 30, start: "06:00", ende: "14:00" },
    { id: "S", name: "Spaet", kurz: "S", farbe: "#336699", pause: 30, start: "14:00", ende: "22:00" },
  ];
  const basisBetrieb = (extra = {}) => ({
    id: "b1", name: "Haus", bundesland: "BY", einheitLabel: "Bereich",
    einheiten: [{ id: "e1", name: "E1" }], dienstarten: arten,
    zyklus: { tage: [] }, anker: TAG, qualifikationen: [],
    einstellungen: {}, erfassung: {}, abwesenheiten: [], nachrichten: [],
    abweichungen: { [`1|${TAG}`]: "F", [`2|${TAG}`]: "S" },
    freigaben: { [TAG.slice(0, 7)]: { stand: 1 } },
    personen: [person("1", "Ahorn"), person(2, "Birke"), person("3", "Planer", "planer")],
    anfragen: [],
    ...extra,
  });

  it("schonGemeldet erkennt gemischte ID-Typen (Zahl vs. String)", () => {
    const m = basisBetrieb({
      anfragen: [{ id: "g1", typ: "tausch", status: "offen", personId: "1", partnerId: null, von: TAG, bis: TAG, erstellt: "x", interessenten: ["2"] }],
    });
    const html = renderToStaticMarkup(h(Tauschboerse, {
      sitz: { mandant: m, person: m.personen.find((p) => p.id === 2), rolle: "kunde", zugangRolle: "mitarbeiter" },
      akt: {},
    }));
    expect(html).toContain("Meldung zurücknehmen");
    expect(html).not.toContain("Ich übernehme");
  });

  it("imUmfang findet die Person bei Zahl/String-Abweichung in a.personId für Planungs-Einsicht", () => {
    const m = basisBetrieb({
      anfragen: [{ id: "g2", typ: "tausch", status: "offen", personId: 1, partnerId: null, von: TAG, bis: TAG, erstellt: "x", interessenten: [] }],
    });
    const html = renderToStaticMarkup(h(Tauschboerse, {
      sitz: { mandant: m, person: m.personen.find((p) => p.id === "3"), rolle: "kunde", zugangRolle: "planer" },
      akt: {},
    }));
    expect(html).toContain("Tauschvorgänge");
    expect(html).toContain("V Ahorn");
  });

  it("Quelle: Desktop-Sheet bindet TauschVorwarnung ein, schließt eigene ID über String() aus, Kommentar ist aktuell", () => {
    const src = lies("src/ansichten/tauschboerse.jsx");
    expect(src).toContain("String(p.id) !== String(ich.id) && imDienst(p, tag)");
    expect(src).toContain("tauschPartnerKandidaten(m, ich, f.datum || heute())");
    expect(src).toContain("f.datum && hatId(f.partnerId)");
    expect(src).toContain('<TauschVorwarnung m={m} ich={ich} a={{ typ: "tausch", personId: ich.id, partnerId: f.partnerId, von: f.datum }} />');
    expect(src).not.toContain("vollständig aus (bestandFuerRolle filtert Personen und Abwesenheiten");
    expect(src).toContain("server/lib/sicht.mjs");
  });
});

describe("2. Ausgaben (ausgaben.js): BOM und CRLF über csvDatei", () => {
  beforeEach(() => { DOWNLOADS.length = 0; });

  const betrieb = () => ({
    id: "b1", name: "Haus", bundesland: "BY", einheitLabel: "Gruppe",
    einheiten: [{ id: "e1", name: "Nord" }],
    dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00" }],
    zyklus: { tage: ["F"], wochen: 1 }, anker: "2026-01-05",
    personen: [{
      id: "p1", vorname: "Anna", nachname: "Berg", personalnummer: "101",
      eintritt: "2020-01-01", status: "aktiv", rolle: "mitarbeiter",
      wochenstunden: 40, qualifikationen: [],
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
    }],
    zuschlaege: [{ id: "z1", name: "Nacht", art: "nacht", prozent: 25, aktiv: true }],
    abweichungen: {}, abwesenheiten: [], anfragen: [], erfassung: {}, einstellungen: {}, freigaben: {},
  });

  it("exportCSV und exportZuschlaege nutzen BOM + CRLF ohne einsame LF", () => {
    const m = betrieb();
    const sitz = { mandant: m, person: { id: "l1", rolle: "leitung" }, rolle: "kunde", zugangRolle: "leitung" };
    const k = { sitz, ym: "2026-01", ref: { current: { mandanten: [m], session: { mandantId: "b1" } } }, melde: () => {}, setAusgabe: () => {} };
    globalThis.window = { confirm: () => true };

    aktionenAusgaben(k).exportCSV();
    const csvPlan = DOWNLOADS.at(-1).inhalt;
    expect(csvPlan.startsWith("\uFEFF")).toBe(true);
    expect(csvPlan).toContain("\r\n");
    expect(csvPlan.replace(/\r\n/g, "")).not.toContain("\n"); // kollision-ok: prueft Abwesenheit nackter LF nach CRLF-Bereinigung

    aktionenAusgaben(k).exportZuschlaege("2026-01");
    const csvZuschlag = DOWNLOADS.findLast((d) => d.name.startsWith("zuschlaege_")).inhalt;
    expect(csvZuschlag.startsWith("\uFEFF")).toBe(true);
    expect(csvZuschlag).toContain("\r\n");
    expect(csvZuschlag.replace(/\r\n/g, "")).not.toContain("\n"); // kollision-ok: prueft Abwesenheit nackter LF nach CRLF-Bereinigung
  });
});

describe("3. Abwesenheit / Einteilungen: String()-pid und Zeitzone Europe/Berlin", () => {
  it("einteilungenImZeitraum findet Person bei Zahl/String-ID-Unterschied", () => {
    const m = {
      personen: [{ id: "7", vorname: "Max", nachname: "Test", rolle: "mitarbeiter", eintritt: "2020-01-01",
        zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
      abweichungen: { [`7|${TAG}`]: "F" },
      zyklus: { tage: [] }, einheiten: [{ id: "e1", name: "E1" }],
      abwesenheiten: [], freigaben: {},
    };
    const sitz = { mandant: m, person: { id: "l1", rolle: "leitung" }, rolle: "kunde", zugangRolle: "leitung" };
    expect(einteilungenImZeitraum(sitz, m, 7, TAG, TAG).map((z) => z.tag)).toEqual([TAG]);
  });

  it("freigebenMitProtokoll formatiert Protokollzeit mit Europe/Berlin", () => {
    const src = lies("src/lib/abwesenheit-einteilungen.js");
    expect(src).toContain('protokoll: [{ id: uid("l"), zeit: new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" }), text: eintrag }'); // zeit-ok: Quelltext-String-Assertion, kein Laufzeit-Date

    let m = {
      personen: [{ id: "7", vorname: "Max", nachname: "Test", rolle: "mitarbeiter", eintritt: "2020-01-01",
        zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
      abweichungen: { [`7|${TAG}`]: "F" },
      zyklus: { tage: [] }, einheiten: [{ id: "e1", name: "E1" }],
      abwesenheiten: [], freigaben: {}, protokoll: [], aenderungen: [],
    };
    const sitz = { mandant: m, person: { id: "l1", rolle: "leitung" }, rolle: "kunde", zugangRolle: "leitung" };
    const k = { sitz, mUpd: (fn) => { m = fn(m); } };
    const zellen = einteilungenImZeitraum(sitz, m, "7", TAG, TAG);
    const spy = vi.spyOn(Date.prototype, "toLocaleString");
    try {
      mitFreigabeSchreiben(k, null, zellen, "Dienst freigegeben", false);
      expect(spy.mock.calls.length).toBeGreaterThanOrEqual(2);
      for (const call of spy.mock.calls) {
        expect(call[0]).toBe("de-DE");
        expect(call[1]).toEqual({ timeZone: "Europe/Berlin" });
      }
      expect(m.protokoll[0].text).toBe("Dienst freigegeben");
    } finally {
      spy.mockRestore();
    }
  });
});

describe("4. Rollenvergabe: String(p.id)-Normalisierung und Duplikat-ID-Prüfung", () => {
  it("erkennt dieselbe Person über Zahl- und String-ID beim Rollenwechsel und beim Entfernen", () => {
    const alt = [{ id: 1, rolle: "leitung" }, { id: "2", rolle: "mitarbeiter" }];
    // Unverändert mit String statt Zahl -> kein falsches "gelöscht"
    expect(pruefeRollenwechsel(alt, [{ id: "1", rolle: "leitung" }, { id: 2, rolle: "mitarbeiter" }], "planer").ok).toBe(true);
    // Herabstufung einer Leitung über String statt Zahl -> blockiert
    const runter = pruefeRollenwechsel(alt, [{ id: "1", rolle: "mitarbeiter" }, { id: "2", rolle: "mitarbeiter" }], "planer");
    expect(runter.ok).toBe(false);
    // Löschen einer Leitung mit String-ID im alt-Bestand -> blockiert
    const weg = pruefeRollenwechsel([{ id: 1, rolle: "leitung" }], [], "planer");
    expect(weg.ok).toBe(false);
    expect(weg.person).toBe("1");
  });

  it("lehnt doppelte Personenkennungen in neu ab (exakt und nach String-Normalisierung)", () => {
    const alt = [{ id: "p1", rolle: "leitung" }, { id: "p2", rolle: "mitarbeiter" }];
    const doppelt = pruefeRollenwechsel(alt, [
      { id: "p1", rolle: "leitung" },
      { id: "p1", rolle: "mitarbeiter" },
    ], "leitung");
    expect(doppelt.ok).toBe(false);
    expect(doppelt.grund).toMatch(/Doppelte Personenkennung/);

    const doppeltTyp = pruefeRollenwechsel([{ id: 1, rolle: "leitung" }], [
      { id: 1, rolle: "leitung" },
      { id: "1", rolle: "mitarbeiter" },
    ], "leitung");
    expect(doppeltTyp.ok).toBe(false);
    expect(doppeltTyp.grund).toMatch(/Doppelte Personenkennung/);
  });
});
