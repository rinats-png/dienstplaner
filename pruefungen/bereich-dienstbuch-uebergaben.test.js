/* ==========================================================================
   DIENSTBUCH UND ÜBERGABEN — Einheitsbezug (Commit C2)

   Bis Commit C2 bekam die Schichtverantwortung Dienstbuch und Übergaben des
   ganzen Betriebs; schreiben durfte sie beides nicht (403), obwohl ihre
   Oberfläche es anbot. Übergaben waren eindeutig je Tag und Dienstart —
   betriebsweit, eine für alle Einheiten. Ein über die Betreiberkonsole
   angelegter Betrieb trug `uebergaben: {}` statt einer Liste.

   Jetzt tragen beide `einheitId` (bekannte Einheit oder null =
   betriebsweit). Die Schichtverantwortung sieht und schreibt nur ihre
   eigene Einheit; Altbestand ohne einheitId, null, Pool und fremde Einheiten
   bleiben ihr verborgen (fail-closed, nichts abgeleitet). Planung und
   Leitung arbeiten betriebsweit. Eine Übergabe ist eindeutig je Tag,
   Dienstart und Einheit.
   ========================================================================== */

import { describe, it, expect, vi, afterAll } from "vitest";
import { appQuelle } from "./app-quelle.js";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { bestandFuerRolle, zusammenfuehren, fehlendeFelderAusGespeichert } from "../server/lib/rechte.mjs";
import { pruefeGestalt, uebergabenAngleichen } from "../server/lib/gestalt.mjs";
import { betriebWiederherstellen } from "../server/lib/sicherungen.mjs";
import { teileAnwenden, teileVersionen } from "../server/lib/teilweg.mjs";

const D = "2026-10-15";
/* QS-2/QS-4: Das Dienstbuchfenster (M-8: heute bis 7 Tage zurück) hängt am heutigen Tag — feste Uhr für die ganze Datei,
   gesetzt vor H (Modulebene); der Server rechnet im selben Prozess mit derselben Uhr. */
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-12-03T10:00:00Z"));
afterAll(() => { vi.useRealTimers(); });
/* M-8: neue Dienstbucheinträge im Vollweg nur von heute bis 7 Tage zurück (Europe/Berlin). */
const tagBerlin = (minus = 0) => new Date(Date.now() - minus * 864e5).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
const H = tagBerlin();
const person = (id, rolle, einheit) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: einheit,
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }] });
const db = (id, einheitId) => ({ id, datum: D, art: "hinweis", text: `DB-${id}`, zeit: "07:00", durch: "Planung",
  ...(einheitId === undefined ? {} : { einheitId }) });
const ue = (id, dienstId, einheitId) => ({ id, datum: D, dienstId, ...(einheitId === undefined ? {} : { einheitId }),
  lage: `UE-${id}`, offen: "", vorkommnis: `VK-${id}`, material: "", von: "Planung", an: null, zeit: "x", personen: [], ergaenzungen: [] });
const bestand = (ich = person("s1", "subplaner", "eA")) => ({
  version: 9, stand: 1, session: null,
  mandanten: [{
    id: "m1", name: "Haus", einheiten: [{ id: "eA", name: "A" }, { id: "eB", name: "B" }, { id: "ePool", name: "Pool", pool: true }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00" }, { id: "S", name: "Spät", start: "14:00" }],
    personen: [ich, person("a1", "mitarbeiter", "eA"), person("b1", "mitarbeiter", "eB"), person("p1", "mitarbeiter", "ePool"),
      person("pl", "planer", "ALLE"), person("l1", "leitung", "ALLE"), person("r1", "betriebsrat", "ALLE")],
    abweichungen: {}, aenderungen: [], nachrichten: [], anfragen: [],
    dienstbuch: [db("db-A", "eA"), db("db-B", "eB"), db("db-P", "ePool"), db("db-N", null), db("db-L", undefined)],
    uebergaben: [ue("u-A", "F", "eA"), ue("u-B", "F", "eB"), ue("u-P", "F", "ePool"), ue("u-N", "F", null), ue("u-L", "S", undefined)],
  }],
});
const SUB = { rolle: "subplaner", person: "s1", betrieb: 0 };
const MA = { rolle: "mitarbeiter", person: "a1", betrieb: 0 };
const BR = { rolle: "betriebsrat", person: "r1", betrieb: 0 };
const PL = { rolle: "planer", person: "pl", betrieb: 0 };
const LT = { rolle: "leitung", person: "l1", betrieb: 0 };
const KD = { rolle: "kunde", person: null, betrieb: 0 };

const sicht = (s, g = bestand()) => bestandFuerRolle(g, s).mandanten[0];
const ids = (l) => (l || []).map((e) => e.id);
const finde = (l, id) => (l || []).find((e) => e.id === id);
function schreibe(s, aendern, g = bestand()) {
  const gelesen = JSON.parse(JSON.stringify(bestandFuerRolle(g, s)));
  aendern(gelesen.mandanten[0]);
  const e = zusammenfuehren(g, gelesen, s);
  return { g, e, m: e && e.mandanten ? e.mandanten[0] : null };
}
const roh = () => bestand().mandanten[0];
/* Folgepaket #361 (Existenzorakel): Ein verändert eingeschleuster VERBORGENER Eintrag bekam bis dahin 403 „Bestehende
   Einträge sind nicht änderbar", eine unbekannte Kennung mit denselben Angaben aber 200 oder einen anderen Text. Jetzt
   dieselbe Antwort wie für die unbekannte Kennung — und gespeichert bleibt das Feld byte-gleich (geändert, übernommen
   oder angelegt wird weiterhin nichts; die Prüfung ist nicht gelockert, sie prüft jetzt den Zustand statt des Status). */
const wieUnbekannt = (s, feld, eintrag) => {
  const v = schreibe(s, (mm) => { mm[feld].push(eintrag); });
  const u = schreibe(s, (mm) => { mm[feld].push({ ...eintrag, id: `${eintrag.id}-unbekannt` }); });
  expect(v.e.verweigert, eintrag.id).toBe(u.e.verweigert);
  if (!v.e.verweigert) expect(v.m[feld], eintrag.id).toEqual(roh()[feld]);
};

describe("Sicht", () => {
  it("Schichtverantwortung A: nur Dienstbuch und Übergabe der Einheit A", () => {
    const m = sicht(SUB);
    expect(ids(m.dienstbuch)).toEqual(["db-A"]);
    expect(ids(m.uebergaben)).toEqual(["u-A"]);
    const text = JSON.stringify(m);
    for (const s of ["DB-db-B", "DB-db-P", "DB-db-N", "DB-db-L", "VK-u-B", "VK-u-P", "VK-u-N", "VK-u-L"]) expect(text).not.toContain(s);
  });
  it("Schichtverantwortung, deren eigene Einheit der Pool ist: nichts gilt als eigen", () => {
    const g = bestand(person("s1", "subplaner", "ePool"));
    const m = sicht(SUB, g);
    expect(m.dienstbuch).toEqual([]);
    expect(m.uebergaben).toEqual([]);
  });
  it("Planung und Leitung: vollständig, auch Altbestand", () => {
    for (const s of [PL, LT]) {
      expect(sicht(s).dienstbuch).toEqual(roh().dienstbuch);
      expect(sicht(s).uebergaben).toEqual(roh().uebergaben);
    }
  });
  it("Beschäftigte und Betriebsrat: unverändert nichts", () => {
    for (const s of [MA, BR]) {
      const m = sicht(s);
      expect((m.dienstbuch || []).length).toBe(0);
      expect((m.uebergaben || []).length).toBe(0);
    }
  });
});

describe("Dienstbuch schreiben", () => {
  it("SV: neuer Eintrag — Einheit, Autor und Zeit vom Server, fremde einheitId aus dem Client zählt nicht", () => {
    const { e, m } = schreibe(SUB, (mm) => {
      mm.dienstbuch.unshift({ id: "db-neu", datum: H, art: "vorkommnis", text: "Sturz im Flur", einheitId: "eB", vonId: "b1", durch: "Fremd", zeit: "99:99" });
    });
    expect(e.verweigert).toBeFalsy();
    expect(finde(m.dienstbuch, "db-neu")).toMatchObject({ einheitId: "eA", vonId: "s1", durch: "Vs1 Ns1", art: "vorkommnis", text: "Sturz im Flur" });
    expect(finde(m.dienstbuch, "db-neu").zeit).not.toBe("99:99");
  });
  it("L-21 (W10): SV — dasselbe Datumsfenster wie im Vollweg (heute bis 7 Tage zurück)", () => {
    const neu = (datum) => schreibe(SUB, (mm) => { mm.dienstbuch.unshift({ id: "db-neu", datum, art: "hinweis", text: "t" }); }).e.verweigert;
    expect(neu(H)).toBeFalsy();
    expect(neu(tagBerlin(7))).toBeFalsy();
    expect(neu(tagBerlin(8))).toBeTruthy();
    expect(neu(tagBerlin(-1))).toBeTruthy();
    expect(neu(D)).toBeTruthy();
  });
  it("SV: Berichtigung nur mit Bezug auf einen Eintrag der eigenen Einheit", () => {
    const ber = (bezug) => schreibe(SUB, (mm) => { mm.dienstbuch.unshift({ id: "db-ber", datum: H, art: "berichtigung", bezug, text: "t" }); });
    const r = ber("db-A");
    expect(r.e.verweigert).toBeFalsy();
    expect(finde(r.m.dienstbuch, "db-ber")).toMatchObject({ bezug: "db-A", einheitId: "eA", vonId: "s1" });
    expect(ber("db-B").e.verweigert).toBeTruthy();
    expect(ber(undefined).e.verweigert).toBeTruthy();
  });
  it("SV: ungültige Einträge (Art, leerer Text, Tag): abgewiesen", () => {
    for (const x of [{ art: "frei" }, { text: " " }, { datum: "morgen" }])
      expect(schreibe(SUB, (mm) => { mm.dienstbuch.unshift({ id: "db-x", datum: D, art: "hinweis", text: "t", ...x }); }).e.verweigert, JSON.stringify(x)).toBeTruthy();
  });
  it("SV: eigenen Eintrag ändern oder löschen: abgewiesen (nur anhängen)", () => {
    expect(schreibe(SUB, (mm) => { finde(mm.dienstbuch, "db-A").text = "anders"; }).e.verweigert).toBeTruthy();
    expect(schreibe(SUB, (mm) => { mm.dienstbuch = mm.dienstbuch.filter((x) => x.id !== "db-A"); }).e.verweigert).toBeTruthy();
  });
  it("SV: fremden Eintrag einschleusen/ändern, Altbestand mit einheitId A übernehmen: wie unbekannte Kennung, nichts geändert; eigenen umhängen: abgewiesen", () => {
    wieUnbekannt(SUB, "dienstbuch", { ...db("db-B", "eB"), text: "FAKE" });
    wieUnbekannt(SUB, "dienstbuch", { ...db("db-L", undefined), einheitId: "eA" });
    wieUnbekannt(SUB, "dienstbuch", { ...db("db-N", null), einheitId: "eA" });
    expect(schreibe(SUB, (mm) => { finde(mm.dienstbuch, "db-A").einheitId = "eB"; }).e.verweigert).toBeTruthy();
  });
  it("SV mit Pool als eigener Einheit: kein Eintrag", () => {
    const g = bestand(person("s1", "subplaner", "ePool"));
    expect(schreibe(SUB, (mm) => { mm.dienstbuch.unshift({ id: "db-x", datum: D, art: "hinweis", text: "t" }); }, g).e.verweigert).toBeTruthy();
  });
  it("Planung: Einheit B oder betriebsweit — unbekannte Einheit abgewiesen; vonId vom Server", () => {
    const b = schreibe(PL, (mm) => { mm.dienstbuch.unshift({ id: "db-pl", datum: H, art: "hinweis", text: "t", einheitId: "eB", vonId: "s1" }); });
    expect(b.e.verweigert).toBeFalsy();
    expect(finde(b.m.dienstbuch, "db-pl")).toMatchObject({ einheitId: "eB", vonId: "pl" });
    const n = schreibe(LT, (mm) => { mm.dienstbuch.unshift({ id: "db-lt", datum: H, art: "hinweis", text: "t", einheitId: null }); });
    expect(finde(n.m.dienstbuch, "db-lt").einheitId).toBeNull();
    expect(schreibe(PL, (mm) => { mm.dienstbuch.unshift({ id: "db-x", datum: H, art: "hinweis", text: "t", einheitId: "eX" }); }).e.verweigert).toBeTruthy();
    expect(schreibe(PL, (mm) => { finde(mm.dienstbuch, "db-L").einheitId = "eFremd"; }).e.verweigert).toBeTruthy();
  });
});

describe("Übergaben schreiben", () => {
  const neu = (x = {}) => ({ id: "u-neu", datum: D, dienstId: "S", lage: "ruhig", offen: "", vorkommnis: "", material: "", personen: ["a1", "b1", "gibt-es-nicht"], ...x });
  it("SV: neue Übergabe für die eigene Einheit — Einheit, Autor, Zeit vom Server", () => {
    const { e, m } = schreibe(SUB, (mm) => { mm.uebergaben.unshift(neu({ einheitId: "eB", von: "Fremd", ergaenzungen: [{ text: "x" }] })); });
    expect(e.verweigert).toBeFalsy();
    expect(finde(m.uebergaben, "u-neu")).toMatchObject({ einheitId: "eA", von: "Vs1 Ns1", lage: "ruhig", ergaenzungen: [], personen: ["a1", "b1"] });
  });
  it("Eindeutigkeit: A, B, Pool und null am selben Tag und Dienst nebeneinander; zweite Übergabe A abgewiesen", () => {
    expect(roh().uebergaben.filter((u) => u.datum === D && u.dienstId === "F")).toHaveLength(4);
    expect(schreibe(SUB, (mm) => { mm.uebergaben.unshift(neu({ id: "u-A2", dienstId: "F" })); }).e.verweigert).toBeTruthy();
    expect(schreibe(PL, (mm) => { mm.uebergaben.unshift({ ...neu({ id: "u-A3", dienstId: "F" }), einheitId: "eA" }); }).e.verweigert).toBeTruthy();
    expect(schreibe(PL, (mm) => { mm.uebergaben.unshift({ ...neu({ id: "u-N2", dienstId: "F" }), einheitId: null }); }).e.verweigert).toBeTruthy();
    /* Altbestand ohne einheitId zählt wie null */
    expect(schreibe(PL, (mm) => { mm.uebergaben.unshift({ ...neu({ id: "u-L2" }), einheitId: null }); }).e.verweigert).toBeTruthy();
    const b = schreibe(PL, (mm) => { mm.uebergaben.unshift({ ...neu({ id: "u-SB" }), einheitId: "eB" }); });
    expect(b.e.verweigert).toBeFalsy();
    expect(finde(b.m.uebergaben, "u-SB").einheitId).toBe("eB");
    expect(schreibe(PL, (mm) => { mm.uebergaben.unshift({ ...neu({ id: "u-X" }), einheitId: "eX" }); }).e.verweigert).toBeTruthy();
  });
  it("SV: eigene Übergabe ergänzen (anhängen) — von und Zeit vom Server", () => {
    const { e, m } = schreibe(SUB, (mm) => { finde(mm.uebergaben, "u-A").ergaenzungen.push({ text: "Nachtrag", von: "Fremd", zeit: "x" }); });
    expect(e.verweigert).toBeFalsy();
    expect(finde(m.uebergaben, "u-A").ergaenzungen).toEqual([{ zeit: expect.any(String), von: "Vs1 Ns1", text: "Nachtrag" }]);
    expect(finde(m.uebergaben, "u-A").ergaenzungen[0].zeit).not.toBe("x");
  });
  it("SV: Ergänzungen sind append-only, der Inhalt ist unveränderlich", () => {
    const g = bestand(); finde(g.mandanten[0].uebergaben, "u-A").ergaenzungen = [{ zeit: "z", von: "Vl1 Nl1", text: "alt" }];
    expect(schreibe(SUB, (mm) => { finde(mm.uebergaben, "u-A").ergaenzungen = []; }, g).e.verweigert).toBeTruthy();
    expect(schreibe(SUB, (mm) => { finde(mm.uebergaben, "u-A").ergaenzungen[0].text = "anders"; }, g).e.verweigert).toBeTruthy();
    expect(schreibe(SUB, (mm) => { finde(mm.uebergaben, "u-A").lage = "anders"; }).e.verweigert).toBeTruthy();
    expect(schreibe(SUB, (mm) => { finde(mm.uebergaben, "u-A").einheitId = "eB"; }).e.verweigert).toBeTruthy();
  });
  it("SV: Ergänzung an fremde Übergabe, Altbestand/null/Pool übernehmen: wie unbekannte Kennung, nichts geändert; fremde löschen: wirkungslos", () => {
    wieUnbekannt(SUB, "uebergaben", { ...ue("u-B", "F", "eB"), ergaenzungen: [{ text: "FAKE" }] });
    wieUnbekannt(SUB, "uebergaben", { ...ue("u-L", "S", undefined), einheitId: "eA" });
    wieUnbekannt(SUB, "uebergaben", { ...ue("u-N", "F", null), einheitId: "eA" });
    wieUnbekannt(SUB, "uebergaben", { ...ue("u-P", "F", "ePool"), einheitId: "eA" });
    const weg = schreibe(SUB, (mm) => { mm.uebergaben = mm.uebergaben.filter((u) => u.id === "u-A"); mm.abweichungen[`a1|${D}`] = "F"; });
    expect(weg.e.verweigert).toBeFalsy();
    expect(weg.m.uebergaben).toEqual(roh().uebergaben);
  });
});

describe("Rundweg", () => {
  it("gekürzte Sicht lesen, unverändert zurückschreiben: B, Pool, null und Altbestand exakt gespeichert", () => {
    const { e, m } = schreibe(SUB, (mm) => { mm.abweichungen[`a1|${D}`] = "S"; });
    expect(e.verweigert).toBeFalsy();
    expect(m.dienstbuch).toEqual(roh().dienstbuch);
    expect(m.uebergaben).toEqual(roh().uebergaben);
  });
  it("nach neuem eigenem Eintrag: alles Verborgene unverändert", () => {
    const { m } = schreibe(SUB, (mm) => { mm.dienstbuch.unshift({ id: "db-neu", datum: H, art: "hinweis", text: "t" }); });
    expect(m.dienstbuch.slice(1)).toEqual(roh().dienstbuch);
  });
});

describe("Leerer Betrieb: uebergaben ist eine Liste", () => {
  it("leererMandant legt uebergaben als Liste an", async () => {
    const app = (appQuelle()).replace(/\r\n/g, "\n");
    const start = app.indexOf("function leererMandant(");
    const ende = app.indexOf("\n}\n", start);
    expect(start > 0 && ende > start && ende - start < 5000).toBe(true);
    const block = app.slice(start, ende);
    expect(block).toContain("uebergaben: []");
    expect(block).not.toContain("uebergaben: {}");
  });
  it("die Gestaltprüfung erkennt den falschen Typ; ein leeres Altobjekt wird vorher angeglichen", () => {
    const b = bestand(); b.mandanten[0].uebergaben = { x: 1 };
    expect(pruefeGestalt(b)).toMatchObject({ ok: false, feld: "uebergaben" });
    const alt = bestand(); alt.mandanten[0].uebergaben = {};
    expect(pruefeGestalt(alt).ok).toBe(false);
    const angeglichen = uebergabenAngleichen(alt);
    expect(angeglichen.mandanten[0].uebergaben).toEqual([]);
    expect(pruefeGestalt(angeglichen).ok).toBe(true);
    expect(uebergabenAngleichen(b).mandanten[0].uebergaben).toEqual({ x: 1 });         // Inhalt wird nicht verworfen
  });
});

/* ==========================================================================
   E-11 (Betreiberentscheidung 2026-12-03): Abgeschlossene Übergaben sind unveränderlich — auf allen Wegen (PUT voll und
   Einheit, Teilweg, Wiederherstellen, Rückgängig, Import). Ergänzungen nur anhängen, Wer und Wann vom Server. Die
   empfangende Dienstart („an") ist die tatsächlich folgende Schicht. Löschen nur über den Löschlauf.
   ========================================================================== */
describe("E-11: Übergaben unveränderlich", () => {
  const UNV = /unveränderlich/;
  it("PUT voll (Planung, Leitung): Inhalt ändern, Einheit umhängen, löschen, Feld ersetzen — abgewiesen", () => {
    for (const s of [PL, LT]) {
      expect(schreibe(s, (mm) => { finde(mm.uebergaben, "u-N").lage = "anders"; }).e.verweigert).toMatch(UNV);
      expect(schreibe(s, (mm) => { finde(mm.uebergaben, "u-B").einheitId = "eA"; }).e.verweigert).toMatch(UNV);
      expect(schreibe(s, (mm) => { finde(mm.uebergaben, "u-L").an = "Nacht"; }).e.verweigert).toMatch(UNV);
      expect(schreibe(s, (mm) => { mm.uebergaben = mm.uebergaben.filter((u) => u.id !== "u-B"); }).e.verweigert).toMatch(UNV);
      expect(schreibe(s, (mm) => { mm.uebergaben = []; }).e.verweigert).toMatch(UNV);
      expect(schreibe(s, (mm) => { mm.uebergaben = {}; }).e.verweigert).toMatch(UNV);
    }
  });
  it("PUT voll: Ergänzung anhängen — Wer und Wann vom Server, frühere Ergänzungen bleiben byte-gleich", () => {
    const g = bestand(); finde(g.mandanten[0].uebergaben, "u-B").ergaenzungen = [{ zeit: "z", von: "Vl1 Nl1", text: "alt" }];
    const { e, m } = schreibe(PL, (mm) => { finde(mm.uebergaben, "u-B").ergaenzungen.push({ text: "Nachtrag", von: "Fremd", zeit: "x" }); }, g);
    expect(e.verweigert).toBeFalsy();
    const u = finde(m.uebergaben, "u-B");
    expect(u.ergaenzungen).toEqual([{ zeit: "z", von: "Vl1 Nl1", text: "alt" }, { zeit: expect.any(String), von: "Vpl Npl", text: "Nachtrag" }]);
    expect(u.ergaenzungen[1].zeit).not.toBe("x");
    expect({ ...u, ergaenzungen: [] }).toEqual({ ...finde(roh().uebergaben, "u-B"), ergaenzungen: [] });
    /* frühere Ergänzung ändern oder entfernen: abgewiesen */
    expect(schreibe(PL, (mm) => { finde(mm.uebergaben, "u-B").ergaenzungen[0].text = "anders"; }, g).e.verweigert).toMatch(UNV);
    expect(schreibe(PL, (mm) => { finde(mm.uebergaben, "u-B").ergaenzungen = []; }, g).e.verweigert).toMatch(UNV);
    expect(schreibe(PL, (mm) => { finde(mm.uebergaben, "u-B").ergaenzungen.push({ text: "  " }); }, g).e.verweigert).toBeTruthy();
  });
  it("neue Übergabe: \"an\" ist die folgende Schicht (nicht die Angabe des Absenders), ohne Ergänzungen", () => {
    const p = schreibe(PL, (mm) => { mm.uebergaben.unshift({ ...ue("u-neu", "S", "eB"), an: "Quatsch", ergaenzungen: [{ text: "vorab" }] }); });
    expect(p.e.verweigert).toBeFalsy();
    expect(finde(p.m.uebergaben, "u-neu")).toMatchObject({ an: "Früh", ergaenzungen: [] });
    const s = schreibe(SUB, (mm) => { mm.uebergaben.unshift({ ...ue("u-neu2", "S", "eA"), an: "Quatsch" }); });
    expect(s.e.verweigert).toBeFalsy();
    expect(finde(s.m.uebergaben, "u-neu2").an).toBe("Früh");
    const g = bestand(); g.mandanten[0].dienstarten = [{ id: "F", name: "Früh", start: "06:00" }, { id: "S", name: "Spät", start: "14:00" },
      { id: "N", name: "Nacht", start: "22:00" }, { id: "R", name: "Ruf", start: "07:00", form: "ruf" }, { id: "P", name: "Posten", start: "08:00", posten: true }];
    const n = schreibe(PL, (mm) => { mm.uebergaben.unshift({ ...ue("u-neu3", "S", "eB"), an: null }); }, g);
    expect(finde(n.m.uebergaben, "u-neu3").an).toBe("Nacht");
    const n2 = schreibe(PL, (mm) => { mm.uebergaben.unshift({ ...ue("u-neu4", "S", "eB"), dienstId: "N", an: null }); }, g);
    expect(finde(n2.m.uebergaben, "u-neu4").an).toBe("Früh");
  });
  it("PUT Einheit (Schichtverantwortung): eigene Übergabe löschen — auch die älteste am Listenende — abgewiesen", () => {
    const g = bestand(); g.mandanten[0].uebergaben.push(ue("u-A0", "S", "eA"));
    expect(schreibe(SUB, (mm) => { mm.uebergaben = mm.uebergaben.filter((u) => u.id !== "u-A0"); }, g).e.verweigert).toBeTruthy();
    expect(schreibe(SUB, (mm) => { mm.uebergaben = []; }, g).e.verweigert).toBeTruthy();
  });
  it("Rückgängig nach dem Abschluss: der frühere Stand ohne die neue Übergabe wird abgewiesen", () => {
    const erst = schreibe(PL, (mm) => { mm.uebergaben.unshift({ ...ue("u-neu", "S", "eB") }); });
    expect(erst.e.verweigert).toBeFalsy();
    const vorher = JSON.parse(JSON.stringify(bestandFuerRolle(bestand(), PL)));
    const z = zusammenfuehren(erst.e, vorher, PL);
    expect(z.verweigert).toMatch(UNV);
  });
  it("Löschlauf (kontrolliertes Verfahren): darf entfernen", () => {
    const gelesen = JSON.parse(JSON.stringify(bestandFuerRolle(bestand(), LT)));
    gelesen.mandanten[0].uebergaben = gelesen.mandanten[0].uebergaben.filter((u) => u.id !== "u-B");
    const e = zusammenfuehren(bestand(), gelesen, LT, { loeschlauf: true });
    expect(e.verweigert).toBeFalsy();
    expect(ids(e.mandanten[0].uebergaben)).not.toContain("u-B"); // kollision-ok: fester Wert, Vergleich je Element einer Kennungsliste (keine Teilzeichenkette)
  });
  it("Teilweg: dasselbe wie der Voll-PUT", () => {
    const g = bestand();
    const sichtPL = bestandFuerRolle(g, PL);
    const basis = teileVersionen(sichtPL, "m1")["kern:uebergaben"];
    const wert = JSON.parse(JSON.stringify(sichtPL.mandanten[0].uebergaben));
    finde(wert, "u-N").lage = "anders";
    const t = teileAnwenden(sichtPL, "m1", { kern: { uebergaben: { basis, wert } } });
    expect(t.virtuell).toBeTruthy();
    expect(zusammenfuehren(g, t.virtuell, PL).verweigert).toMatch(UNV);
  });
  it("Wiederherstellen: Übergaben bleiben, wie sie heute sind (keine geänderte, keine entfernte, keine zurückgeholte)", () => {
    const jetzt = bestand();
    finde(jetzt.mandanten[0].uebergaben, "u-A").ergaenzungen = [{ zeit: "z", von: "V", text: "heute" }];
    const sicherung = bestand();
    const ms = sicherung.mandanten[0];
    finde(ms.uebergaben, "u-A").lage = "aus der Sicherung";
    ms.uebergaben = ms.uebergaben.filter((u) => u.id !== "u-B");
    ms.uebergaben.push(ue("u-geloescht", "S", "eB"));
    const w = betriebWiederherstellen(jetzt, sicherung, LT, { marke: "t1", datenschutz: "aus" });
    expect(w.verweigert).toBeFalsy();
    expect(w.bestand.mandanten[0].uebergaben).toEqual(jetzt.mandanten[0].uebergaben);
  });
  /* H-2 (W10, W13): fehlend heißt nicht leer — für JEDES Feld des Betriebs im Vollweg. */
  const vollerBetrieb = () => {
    const g = bestand();
    const m0 = g.mandanten[0];
    m0.abweichungen = { [`a1|${D}`]: "F", [`b1|${D}`]: "S" };
    m0.bestaetigungen = [{ id: "b1", personId: "a1", datum: D, dienstId: "F", aktion: "einteilen", stufe: "achtung", befunde: [], gelesen: false }];
    m0.notrufe = [{ id: "nr1", datum: D, text: "x" }];
    m0.protokoll = [{ id: "p1", zeit: "z", text: "x" }];
    m0.aenderungen = [{ id: "c1", text: "x" }];
    m0.nachrichten = [{ id: "n1", text: "x", an: "a1" }];
    m0.anfragen = [{ id: "an1", typ: "urlaub", personId: "a1", status: "offen", von: D, bis: D }];
    m0.notizen = { [`tag|${D}`]: [{ id: "t1", text: "x", einheitId: null }] };
    m0.wuensche = [{ id: "w1", personId: "a1", datum: D }];
    return g;
  };
  it("H-2 (W10, W13): voller PUT ohne ein Feld — je Feld und Rolle bleibt der gespeicherte Stand (auch alle zugleich)", () => {
    const g = vollerBetrieb();
    for (const s of [PL, LT, KD]) {
      const felder = Object.keys(bestandFuerRolle(g, s).mandanten[0]).filter((f) => f !== "id");
      expect(felder).toEqual(expect.arrayContaining(["abweichungen", "uebergaben", "dienstbuch", "bestaetigungen", "anfragen", "nachrichten", "dienstarten", "einheiten"]));
      for (const f of felder) {
        const r = schreibe(s, (mm) => { delete mm[f]; }, JSON.parse(JSON.stringify(g)));
        expect(r.e.verweigert, `${s.rolle} ${f}`).toBeFalsy();
        expect(r.m[f], `${s.rolle} ${f}`).toEqual(g.mandanten[0][f]);
        expect(Object.keys(r.m), `${s.rolle} ${f}: Reihenfolge der Felder`).toEqual(Object.keys(schreibe(s, () => {}, JSON.parse(JSON.stringify(g))).m));
      }
      const alle = schreibe(s, (mm) => { for (const f of felder) if (f !== "personen") delete mm[f]; }, JSON.parse(JSON.stringify(g)));
      expect(alle.e.verweigert, s.rolle).toBeFalsy();
      for (const f of felder) expect(alle.m[f], `${s.rolle} alle: ${f}`).toEqual(g.mandanten[0][f]);
    }
  });
  /* W13 zu aebd42e8: Ein gespeichertes Alt-moduldatenAusnahme darf H-2 nicht zurückkopieren — es gälte sonst wieder als
     Angabe der Anfrage (jedes volle Speichern in solchen Räumen 403). Die Angabe gilt nur aus der rohen Übermittlung. */
  it("H-2: moduldatenAusnahme kommt nie aus dem gespeicherten Stand", () => {
    const alt = { id: "m1", name: "Haus", moduldatenAusnahme: { modul: "posten", grund: "alt" }, abweichungen: { x: 1 } };
    const aus = fehlendeFelderAusGespeichert(alt, { id: "m1" });
    expect(aus).toEqual({ id: "m1", name: "Haus", abweichungen: { x: 1 } });
    expect(Object.keys(aus)).not.toContain("moduldatenAusnahme");
    const mit = fehlendeFelderAusGespeichert(alt, { id: "m1", moduldatenAusnahme: { modul: "anlagen" } });
    expect(mit.moduldatenAusnahme).toEqual({ modul: "anlagen" });
    /* Nur das ausgenommene Feld fehlt: nichts zu ergänzen, die Übermittlung bleibt, wie sie ist. */
    const nur = { id: "m1", name: "Haus", abweichungen: { x: 1 } };
    expect(fehlendeFelderAusGespeichert(alt, nur)).toBe(nur);
  });
  it("H-2: ausdrückliches Leeren wirkt weiter, wo es erlaubt ist; die wachsenden Felder bleiben streng", () => {
    const g = vollerBetrieb();
    const ab = schreibe(PL, (mm) => { mm.abweichungen = {}; }, JSON.parse(JSON.stringify(g)));
    expect(ab.e.verweigert).toBeFalsy();
    expect(ab.m.abweichungen).toEqual({});
    const an = schreibe(PL, (mm) => { mm.anfragen = []; mm.nachrichten = []; mm.wuensche = []; }, JSON.parse(JSON.stringify(g)));
    expect(an.e.verweigert).toBeFalsy();
    expect([an.m.anfragen, an.m.nachrichten, an.m.wuensche]).toEqual([[], [], []]);
    expect(schreibe(PL, (mm) => { mm.uebergaben = []; }, JSON.parse(JSON.stringify(g))).e.verweigert).toMatch(/unveränderlich/);
    /* Löschlauf: die Regel greift nicht (er entfernt nach Frist). */
    const gelesen = JSON.parse(JSON.stringify(bestandFuerRolle(g, LT)));
    delete gelesen.mandanten[0].wuensche;
    const l = zusammenfuehren(JSON.parse(JSON.stringify(g)), gelesen, LT, { loeschlauf: true });
    expect(l.verweigert).toBeFalsy();
    expect(l.mandanten[0].wuensche).toBeUndefined();
  });
  it("L-15 (W10): ohne Person in der Sitzung zeichnet die Rolle — nie `von` des Absenders, nie die Autorin der Übergabe", () => {
    const g = bestand(); finde(g.mandanten[0].uebergaben, "u-B").von = "Autorin A";
    const r = schreibe(KD, (mm) => { finde(mm.uebergaben, "u-B").ergaenzungen.push({ text: "Nachtrag", von: "Fremd" }); }, g);
    expect(r.e.verweigert).toBeFalsy();
    expect(finde(r.m.uebergaben, "u-B").ergaenzungen[0].von).toBe("Kundenrolle");
    const n = schreibe(KD, (mm) => { mm.uebergaben.unshift({ ...ue("u-kd", "S", "eB"), von: "Fremd" }); });
    expect(finde(n.m.uebergaben, "u-kd").von).toBe("Kundenrolle");
    const l = schreibe({ ...LT, person: null }, (mm) => { finde(mm.uebergaben, "u-B").ergaenzungen.push({ text: "N", von: "Fremd" }); }, bestand());
    expect(finde(l.m.uebergaben, "u-B").ergaenzungen[0].von).toBe("Leitung");
  });
  it("Import: läuft über denselben Schreibweg (zusammenfuehren) und schreibt keine Übergaben selbst", async () => {
    for (const f of ["server/lib/import/uebernahme.mjs", "server/lib/import/schichtuebernahme.mjs"]) {
      const q = await readFile(path.join(process.cwd(), f), "utf8");
      expect(q, f).toMatch(/zusammenfuehren\(/);
      expect(q.replace(/uebergabenAngleichen/g, ""), f).not.toMatch(/uebergaben/);
    }
  });
});

/* M-8 (Review W10, Entscheidung Koordinator 2026-12-03): Das Dienstbuch ist auf dem Vollweg append-only — nach dem Muster
   uebergabenVoll. Bestehende Einträge bleiben byte-gleich; Korrekturen nur als angehängte „Berichtigung“ mit Bezug;
   durch, vonId und zeit vom Server (ohne Person neutral die Rolle, wie L-15); Datum von heute bis 7 Tage zurück;
   Entfernen nur im Löschlauf (und im Datenschutzlauf, eigener Weg). */
describe("M-8: Dienstbuch append-only auf dem Vollweg", () => {
  const ROLLEN = [[PL, "Vpl Npl", "pl"], [LT, "Vl1 Nl1", "l1"], [KD, "Kundenrolle", null]];
  it("bestehende Einträge ändern oder entfernen: je Rolle abgewiesen, gespeichert bleibt alles byte-gleich", () => {
    for (const [s] of ROLLEN) {
      for (const f of [(mm) => { finde(mm.dienstbuch, "db-B").text = "anders"; },
        (mm) => { finde(mm.dienstbuch, "db-N").durch = "Gefälscht"; },
        (mm) => { finde(mm.dienstbuch, "db-A").datum = "2026-10-01"; },
        (mm) => { mm.dienstbuch = mm.dienstbuch.filter((x) => x.id !== "db-B"); },
        (mm) => { mm.dienstbuch = mm.dienstbuch.filter((x) => x.id !== "db-L"); },
        (mm) => { mm.dienstbuch = []; },
        (mm) => { mm.dienstbuch = {}; }]) {
        const r = schreibe(s, f);
        expect(r.e.verweigert, `${s.rolle} ${f}`).toMatch(/Dienstbuch/);
      }
    }
  });
  it("neuer Eintrag: durch, vonId und zeit setzt der Server (Kundenrolle ohne Person: Rolle, nie vonId des Absenders)", () => {
    for (const [s, name, von] of ROLLEN) {
      const r = schreibe(s, (mm) => { mm.dienstbuch.unshift({ id: "db-neu", datum: H, art: "vorkommnis", text: "Sturz",
        einheitId: "eA", durch: "Gefälscht", vonId: "a1", zeit: "99:99", extra: "x" }); });
      expect(r.e.verweigert, s.rolle).toBeFalsy();
      const e = finde(r.m.dienstbuch, "db-neu");
      expect(e, s.rolle).toMatchObject({ datum: H, art: "vorkommnis", text: "Sturz", einheitId: "eA", durch: name, vonId: von });
      expect(e.zeit, s.rolle).toMatch(/^\d{2}:\d{2}$/);
      expect(e.zeit).not.toBe("99:99");
      expect(e.extra).toBeUndefined();
      expect(r.m.dienstbuch.slice(1), s.rolle).toEqual(roh().dienstbuch);
    }
  });
  it("Datum nur von heute bis 7 Tage zurück; Art und Text geprüft", () => {
    for (const [s] of ROLLEN) {
      const neu = (x) => schreibe(s, (mm) => { mm.dienstbuch.unshift({ id: "db-neu", art: "hinweis", text: "t", datum: H, ...x }); }).e.verweigert;
      expect(neu({ datum: tagBerlin(7) }), s.rolle).toBeFalsy();
      expect(neu({ datum: tagBerlin(8) }), s.rolle).toMatch(/Dienstbuch/);
      expect(neu({ datum: tagBerlin(-1) }), s.rolle).toMatch(/Dienstbuch/);
      expect(neu({ datum: "gestern" }), s.rolle).toMatch(/Dienstbuch/);
      expect(neu({ art: "erfunden" }), s.rolle).toMatch(/Dienstbuch/);
      expect(neu({ text: "  " }), s.rolle).toMatch(/Dienstbuch/);
    }
  });
  it("Berichtigung: angehängt mit Bezug auf einen bestehenden Eintrag; das Original bleibt", () => {
    for (const [s, name] of ROLLEN) {
      const r = schreibe(s, (mm) => { mm.dienstbuch.unshift({ id: "db-ber", datum: H, art: "berichtigung", bezug: "db-B",
        text: "Richtig ist: Flur 2", einheitId: "eB" }); });
      expect(r.e.verweigert, s.rolle).toBeFalsy();
      expect(finde(r.m.dienstbuch, "db-ber"), s.rolle).toMatchObject({ art: "berichtigung", bezug: "db-B", durch: name });
      expect(finde(r.m.dienstbuch, "db-B")).toEqual(finde(roh().dienstbuch, "db-B"));
      const ohneBezug = schreibe(s, (mm) => { mm.dienstbuch.unshift({ id: "db-ber", datum: H, art: "berichtigung", text: "t" }); });
      expect(ohneBezug.e.verweigert, s.rolle).toMatch(/Dienstbuch/);
      const fremd = schreibe(s, (mm) => { mm.dienstbuch.unshift({ id: "db-ber", datum: H, art: "berichtigung", bezug: "db-gibtsnicht", text: "t" }); });
      expect(fremd.e.verweigert, s.rolle).toMatch(/Dienstbuch/);
    }
  });
  it("W-OP-65: Minutengrenze bei `zeit` (1,2 s Debounce) blockiert weder Berichtigung noch Folgespeichern; Server-`zeit` bleibt byte-gleich", async () => {
    try {
      /* 1. Client legt Eintrag um 10:00:59 an, Server speichert ihn um 10:01:00 (wie im Echtlauf mit WARTE=1200ms). */
      vi.setSystemTime(new Date("2026-12-03T09:00:59.500Z")); // 10:00:59 Europe/Berlin
      const clientEintrag = { id: "db-min", datum: H, art: "vorkommnis", text: "Aufzug B", zeit: "10:00", durch: "Vl1 Nl1", vonId: "l1", einheitId: "eA" };
      vi.setSystemTime(new Date("2026-12-03T09:01:00.700Z")); // 10:01:00 Europe/Berlin
      const put1 = schreibe(LT, (mm) => { mm.dienstbuch.unshift({ ...clientEintrag }); });
      expect(put1.e.verweigert).toBeFalsy();
      const gespeichert1 = finde(put1.m.dienstbuch, "db-min");
      expect(gespeichert1.zeit).toBe("10:01");

      /* 2. Browser hält weiter `zeit: "10:00"` und hängt Berichtigung an (PUT #2) — Vollweg. */
      const clientStand = JSON.parse(JSON.stringify(put1.e));
      finde(clientStand.mandanten[0].dienstbuch, "db-min").zeit = "10:00";
      const berEintrag = { id: "db-min-ber", datum: H, art: "berichtigung", text: "Haus A", zeit: "10:01", durch: "Vl1 Nl1", vonId: "l1", einheitId: "eA", bezug: "db-min" };
      const put2 = zusammenfuehren(put1.e, { ...clientStand, mandanten: [{ ...clientStand.mandanten[0], dienstbuch: [berEintrag, ...clientStand.mandanten[0].dienstbuch] }] }, LT);
      expect(put2.verweigert).toBeFalsy();
      expect(finde(put2.mandanten[0].dienstbuch, "db-min")).toEqual(gespeichert1);
      expect(finde(put2.mandanten[0].dienstbuch, "db-min-ber")).toMatchObject({ art: "berichtigung", bezug: "db-min" });

      /* 3. Auch ein Folgespeichern ohne neuen Eintrag (z. B. Planänderung) bleibt mit alter Client-`zeit` gültig, Server-`zeit` bleibt "10:01". */
      const nurZeitAlt = zusammenfuehren(put1.e, { ...clientStand, mandanten: [{ ...clientStand.mandanten[0], abweichungen: { "a1|2026-12-03": "F" } }] }, LT);
      expect(nurZeitAlt.verweigert).toBeFalsy();
      expect(finde(nurZeitAlt.mandanten[0].dienstbuch, "db-min")).toEqual(gespeichert1);

      /* 4. SV-Weg ebenso; andere Einheiten bleiben abgewiesen. */
      vi.setSystemTime(new Date("2026-12-03T09:01:59.500Z"));
      const svClient = { id: "db-sv-min", datum: H, art: "vorkommnis", text: "SV-Notiz", zeit: "10:01", durch: "Vs1 Ns1", vonId: "s1", einheitId: "eA" };
      vi.setSystemTime(new Date("2026-12-03T09:02:00.800Z"));
      const svPut1 = schreibe(SUB, (mm) => { mm.dienstbuch.unshift({ ...svClient }); });
      expect(svPut1.e.verweigert).toBeFalsy();
      const svStand = JSON.parse(JSON.stringify(bestandFuerRolle(svPut1.e, SUB)));
      finde(svStand.mandanten[0].dienstbuch, "db-sv-min").zeit = "10:01";
      const svBer = { id: "db-sv-ber", datum: H, art: "berichtigung", text: "Korrektur", zeit: "10:02", durch: "Vs1 Ns1", vonId: "s1", einheitId: "eA", bezug: "db-sv-min" };
      const svPut2 = zusammenfuehren(svPut1.e, { ...svStand, mandanten: [{ ...svStand.mandanten[0], dienstbuch: [svBer, ...svStand.mandanten[0].dienstbuch] }] }, SUB);
      expect(svPut2.verweigert).toBeFalsy();
      expect(finde(svPut2.mandanten[0].dienstbuch, "db-sv-min").zeit).toBe("10:02");

      /* 5. Ungültige `zeit` oder Änderungen an Inhalt/Autor/Datum bleiben abgewiesen. */
      for (const patch of [{ zeit: "99:99" }, { zeit: undefined }, { text: "manipuliert" }, { durch: "Fremd" }, { vonId: "a1" }, { datum: tagBerlin(1) }, { extra: 1 }]) {
        const b = JSON.parse(JSON.stringify(put1.e));
        Object.assign(finde(b.mandanten[0].dienstbuch, "db-min"), patch);
        if ("zeit" in patch && patch.zeit === undefined) delete finde(b.mandanten[0].dienstbuch, "db-min").zeit;
        expect(zusammenfuehren(put1.e, b, LT).verweigert, JSON.stringify(patch)).toMatch(/Dienstbuch/);
      }

      /* 6. `bezug`-Schlüsselreihenfolge in stammdaten.js entspricht der des Servers (kein Folgespeicher-403 nach Berichtigung). */
      const stammdatenQuelle = await readFile(path.resolve("src/app/aktionen/stammdaten.js"), "utf8");
      const dbZeile = stammdatenQuelle.match(/dienstbuchEintrag:[\s\S]*?"Dienstbucheintrag"\)/);
      expect(dbZeile && dbZeile[0]).toBeTruthy();
      expect(dbZeile[0].indexOf("einheitId:")).toBeLessThan(dbZeile[0].indexOf("bezug:"));
    } finally {
      vi.setSystemTime(new Date("2026-12-03T10:00:00Z"));
    }
  });
  it("ein früherer Stand („Rückgängig“) ohne den neuesten Eintrag wird abgewiesen", () => {
    const g = bestand();
    const r = schreibe(PL, (mm) => { mm.dienstbuch = mm.dienstbuch.slice(1); }, g);
    expect(r.e.verweigert).toMatch(/Dienstbuch/);
  });
  it("Oberfläche: „Berichtigen“ je Eintrag, Berichtigung unter dem Original; Rückgängig endet nach einem Eintrag", async () => {
    const { createElement: h } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { Dienstbuch } = await import("../src/ansichten/dienstbuch.jsx");
    const { uebergabenGeaendert } = await import("../src/app/verlauf-grenze.js");
    const m = { ...roh(), dienstbuch: [{ id: "db-ber", datum: H, art: "berichtigung", bezug: "db-A", text: "Richtig: Flur 2", zeit: "10:00", durch: "Planung" },
      { ...db("db-A", "eA"), datum: H }] };
    const p = m.personen.find((x) => x.id === "pl");
    const html = renderToStaticMarkup(h(Dienstbuch, { sitz: { rolle: "planer", mandant: m, person: p }, akt: {} }));
    expect(html).toContain("Berichtigen");
    expect(html).toContain("Berichtigt ");
    expect(html).toContain("Richtig: Flur 2");
    const vorher = { mandanten: [m] };
    expect(uebergabenGeaendert(vorher, { mandanten: [{ ...m, dienstbuch: [...m.dienstbuch] }] })).toBe(true);
    expect(uebergabenGeaendert(vorher, { mandanten: [{ ...m, name: "x" }] })).toBe(false);
    const quelle = await readFile(path.resolve("src/ansichten/dienstbuch.jsx"), "utf8");
    expect(quelle).toMatch(/akt\.dienstbuchEintrag\(heute\(\), "berichtigung", text, [^)]*, bezug\.id\)/);
  });
  it("M-8b Wiederherstellen: das Dienstbuch bleibt, wie es heute ist (neuer Eintrag bleibt, geänderter unverändert, gelöschter kommt nicht zurück)", () => {
    const jetzt = bestand();
    const mj = jetzt.mandanten[0];
    mj.dienstbuch.unshift({ ...db("db-neu", "eA"), datum: H }, { id: "db-ber", datum: H, art: "berichtigung", bezug: "db-A", text: "b", zeit: "10:00", durch: "Planung" });
    const sicherung = bestand();
    const ms = sicherung.mandanten[0];
    finde(ms.dienstbuch, "db-A").text = "aus der Sicherung";
    ms.dienstbuch.push({ ...db("db-geloescht", "eB") });               // im Löschlauf entfernt: kommt nicht zurück
    const w = betriebWiederherstellen(jetzt, sicherung, LT, { marke: "t1", datenschutz: "aus" });
    expect(w.verweigert).toBeFalsy();
    expect(w.bestand.mandanten[0].dienstbuch).toEqual(mj.dienstbuch);
    delete mj.dienstbuch;
    expect("dienstbuch" in betriebWiederherstellen(jetzt, sicherung, LT, { marke: "t2", datenschutz: "aus" }).bestand.mandanten[0]).toBe(false);
  });
  it("Ausnahme Löschlauf: entfernt Einträge nach Frist", () => {
    const g = bestand();
    const gelesen = JSON.parse(JSON.stringify(bestandFuerRolle(g, LT)));
    gelesen.mandanten[0].dienstbuch = gelesen.mandanten[0].dienstbuch.filter((x) => x.id !== "db-B");
    const l = zusammenfuehren(JSON.parse(JSON.stringify(g)), gelesen, LT, { loeschlauf: true });
    expect(l.verweigert).toBeFalsy();
    expect(ids(l.mandanten[0].dienstbuch)).not.toContain("db-B");
  });
});

/* W1-Livelauf 2026-12-03 (wie W2-Befund 5): Die Absage für eine abgeschlossene Übergabe (E-11) und für das Dienstbuch
   (M-8) trug `fehler` „Keine Schreibberechtigung.“ — die Oberfläche zeigte einen Rechtefehler. Jetzt ein eigener Code. */
describe("Eigener Code für feste Einträge statt Rechtefehler", () => {
  it("Server: UEBERGABE_UNVERAENDERLICH, DIENSTBUCH_UNVERAENDERLICH, DIENSTBUCH_EINTRAG_UNGUELTIG mit eigenem `fehler`", async () => {
    const { EINTRAG_FEST_CODES, eintragFestFehler } = await import("../server/lib/regelwerk.mjs");
    const ue1 = schreibe(PL, (mm) => { finde(mm.uebergaben, "u-A").lage = "anders"; }).e;
    expect(ue1.code).toBe("UEBERGABE_UNVERAENDERLICH");
    const db1 = schreibe(LT, (mm) => { finde(mm.dienstbuch, "db-B").text = "anders"; }).e;
    expect(db1.code).toBe("DIENSTBUCH_UNVERAENDERLICH");
    const db2 = schreibe(KD, (mm) => { mm.dienstbuch.unshift({ id: "x", datum: tagBerlin(9), art: "hinweis", text: "t" }); }).e;
    expect(db2.code).toBe("DIENSTBUCH_EINTRAG_UNGUELTIG");
    const sv = schreibe(SUB, (mm) => { finde(mm.uebergaben, "u-A").lage = "anders"; }).e;
    expect(sv.code).toBe("UEBERGABE_UNVERAENDERLICH");
    for (const c of ["UEBERGABE_UNVERAENDERLICH", "DIENSTBUCH_UNVERAENDERLICH", "DIENSTBUCH_EINTRAG_UNGUELTIG"]) {
      expect(eintragFestFehler(c)).toBe(EINTRAG_FEST_CODES[c]);
      expect(eintragFestFehler(c)).not.toMatch(/Schreibberechtigung/);
    }
    expect(eintragFestFehler("constructor")).toBeNull();
    const q = await readFile(path.resolve("server/funktionen/daten.mjs"), "utf8");
    expect(q).toMatch(/eintragFestFehler\(zuSchreiben\.code\) \|\| "Keine Schreibberechtigung\."/);
  });
  it("I-1 (W14): auch auf dem SV-Weg tragen Dienstbuch-Absagen die festen Codes (nicht „keinRecht“)", async () => {
    const { DIENSTBUCH_UNVERAENDERLICH } = await import("../server/lib/rechte.mjs");
    const geaendert = schreibe(SUB, (mm) => { finde(mm.dienstbuch, "db-A").text = "anders"; }).e;
    expect(geaendert.code).toBe("DIENSTBUCH_UNVERAENDERLICH");
    expect(geaendert.verweigert).toBe(DIENSTBUCH_UNVERAENDERLICH);
    const geloescht = schreibe(SUB, (mm) => { mm.dienstbuch = mm.dienstbuch.filter((x) => x.id !== "db-A"); }).e;
    expect(geloescht.code).toBe("DIENSTBUCH_UNVERAENDERLICH");
    const alt = schreibe(SUB, (mm) => { mm.dienstbuch.unshift({ id: "db-neu", datum: tagBerlin(8), art: "hinweis", text: "t" }); }).e;
    expect(alt.code).toBe("DIENSTBUCH_EINTRAG_UNGUELTIG");
    const fremd = schreibe(SUB, (mm) => { mm.dienstbuch.unshift({ id: "db-ber", datum: H, art: "berichtigung", bezug: "db-B", text: "t" }); }).e;
    expect(fremd.code).toBe("DIENSTBUCH_EINTRAG_UNGUELTIG");
  });
  it("Oberfläche: Lage „eintragFest“ statt „keinRecht“; ohne Code bleibt es „keinRecht“", async () => {
    const SP = await import("../src/speicher.js");
    const L = await import("../src/ansichten/speicherlage.jsx");
    const lageZu = async (status, d) => {
      const vorher = globalThis.fetch;
      globalThis.fetch = async () => ({ status, headers: { get: () => null }, json: async () => d });
      try {
        let lage = null;
        await SP.schreib({ version: 9, mandanten: [] }, { durch: "Test", sofort: true, onFehler: (l) => { lage = l; } });
        return lage;
      } finally { SP.ausstehendVerwerfen(); globalThis.fetch = vorher; }
    };
    const t = "Dienstbucheinträge sind unveränderlich. Eine Korrektur geht nur als angehängte Berichtigung.";
    const a = await lageZu(403, { fehler: "Dienstbucheinträge sind unveränderlich.", code: "DIENSTBUCH_UNVERAENDERLICH", text: t });
    expect(a.art).toBe("eintragFest");
    expect(a.text).toBe(t);
    expect((await lageZu(403, { fehler: "x", code: "UEBERGABE_UNVERAENDERLICH", text: "y" })).art).toBe("eintragFest");
    expect((await lageZu(403, { fehler: "Keine Schreibberechtigung.", text: t })).art).toBe("keinRecht");
    expect(L.SPEICHERLAGE.eintragFest).toMatchObject({ verwerfen: true });
    const { createElement: h } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const html = renderToStaticMarkup(h(L.NichtGespeichert, { lage: { art: "eintragFest", text: t, status: 403, zeit: "2026-12-03T10:00:00Z" },
      melde: () => {}, aufGeloest: () => {} }));
    expect(html).toContain("Ein abgeschlossener Eintrag lässt sich nicht ändern");
    expect(html).not.toMatch(/mit deiner Rolle nicht zulässig/);
    expect(html).toContain(t);
  });
});

/* W1-Livelauf 2026-12-03 (Muster „eintragFest“): Die Absage „Branchenmodul … wirkt in diesem Betrieb nicht“ kam ohne Code mit
   `fehler` „Keine Schreibberechtigung.“ — die Oberfläche zeigte einen Rechtefehler. Jetzt Code MODUL_WIRKT_NICHT und eine
   eigene Lage „modulAus“. Geprüft über den echten Schreibweg (zusammenfuehren) mit einem Branchenbetrieb, kein Orakel. */
describe("Modul wirkt nicht: eigener Code statt Rechtefehler", () => {
  it("Server: zusammenfuehren trägt MODUL_WIRKT_NICHT, `fehler` ist der Modultext, nicht „Schreibberechtigung“", async () => {
    const { branchenbestand, schreibeAls, schalterAn } = await import("./hilfen/branchenbetrieb.mjs");
    const { MODUL_WIRKT_NICHT_CODE, MODUL_WIRKT_NICHT_FEHLER, eintragFestFehler } = await import("../server/lib/regelwerk.mjs");
    const GET = { id: "G", name: "Geteilt", start: "06:00", ende: "10:00", zweiterAbschnitt: { start: "15:00", ende: "19:00" } };
    const neu = (m) => { m.dienstarten = [...m.dienstarten, GET]; };
    const aus = schreibeAls(branchenbestand({ pakete: ["klinik"], branchenmodule: {} }), "LT", neu);
    expect(aus.verweigert).toMatch(/wirkt in diesem Betrieb nicht/);
    expect(aus.code).toBe("MODUL_WIRKT_NICHT");
    expect(MODUL_WIRKT_NICHT_CODE).toBe("MODUL_WIRKT_NICHT");
    expect(eintragFestFehler("MODUL_WIRKT_NICHT")).toBeNull();   // eigener Code, kein „fester Eintrag“
    expect(MODUL_WIRKT_NICHT_FEHLER).toBe("Modul in diesem Betrieb nicht aktiv.");
    /* Ohne Paket ebenso; mit wirkendem Modul keine Absage, also kein Code. */
    expect(schreibeAls(branchenbestand({ pakete: [], branchenmodule: schalterAn("geteilterdienst") }), "LT", neu).code).toBe("MODUL_WIRKT_NICHT");
    const an = schreibeAls(branchenbestand({ pakete: ["klinik"], branchenmodule: schalterAn("geteilterdienst") }), "LT", neu);
    expect(an.verweigert).toBeFalsy();
    /* Eine Rechteabsage bleibt ohne diesen Code. */
    const recht = schreibe(KD, (mm) => { mm.uebergaben = mm.uebergaben.filter((x) => x.id !== "u-A"); }).e;
    expect(recht.code).not.toBe("MODUL_WIRKT_NICHT");
    const q = await readFile(path.resolve("server/funktionen/daten.mjs"), "utf8");
    expect(q).toMatch(/zuSchreiben\.code === MODUL_WIRKT_NICHT_CODE \? MODUL_WIRKT_NICHT_FEHLER/);
  });
  it("Oberfläche: 403 MODUL_WIRKT_NICHT → Lage „modulAus“ mit Hinweis „Modul in diesem Betrieb nicht aktiv“; ohne Code „keinRecht“", async () => {
    const SP = await import("../src/speicher.js");
    const L = await import("../src/ansichten/speicherlage.jsx");
    const lageZu = async (status, d) => {
      const vorher = globalThis.fetch;
      globalThis.fetch = async () => ({ status, headers: { get: () => null }, json: async () => d });
      try {
        let lage = null;
        await SP.schreib({ version: 9, mandanten: [] }, { durch: "Test", sofort: true, onFehler: (l) => { lage = l; } });
        return lage;
      } finally { SP.ausstehendVerwerfen(); globalThis.fetch = vorher; }
    };
    const t = "Branchenmodul geteilterdienst wirkt in diesem Betrieb nicht (nicht gebucht, aus, in Vorbereitung oder ohne Mitbestimmungsbestätigung) — seine Daten sind nicht änderbar.";
    const a = await lageZu(403, { fehler: "Modul in diesem Betrieb nicht aktiv.", code: "MODUL_WIRKT_NICHT", text: t });
    expect(a.art).toBe("modulAus");
    expect(a.text).toBe(t);
    expect((await lageZu(403, { fehler: "Keine Schreibberechtigung.", text: t })).art).toBe("keinRecht");
    expect(L.SPEICHERLAGE.modulAus).toMatchObject({ verwerfen: true });
    const { createElement: h } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const html = renderToStaticMarkup(h(L.NichtGespeichert, { lage: { art: "modulAus", text: t, status: 403, zeit: "2026-12-03T10:00:00Z" },
      melde: () => {}, aufGeloest: () => {} }));
    expect(html).toContain("Modul in diesem Betrieb nicht aktiv");
    expect(html).not.toMatch(/mit deiner Rolle nicht zulässig/);
    expect(html).toContain(t);
    expect(html).not.toContain("Noch einmal senden");
  });
});

/* W14 L-1 (zu ee00dde7): Personenzeilen im Monatsplan nur, was die Server-Sicht der Rolle hergibt. Eine Person mit dem
   Servermerker sichtbereich „fremd“ (sicht.mjs, umfangVon) erscheint nicht — auch wenn ihre Zugehörigkeit im angezeigten
   Monat noch in der eigenen Einheit lag. plan.edit.unit ohne plan.view.all verlangt eine echte eigene Einheit („ALLE“ nur
   zusammen mit plan.view.all). Geprüft über die gerenderte Ansicht mit dem Bestand, den der Server der SV schickt. */
describe("L-1: Personenzeilen nach der Server-Sicht (sichtbereich „fremd“, eigene Einheit)", () => {
  const umzug = () => {
    const g = bestand();
    g.mandanten[0].abwesenheiten = [];
    g.mandanten[0].personen.push({ ...person("x1", "mitarbeiter", "eB"),
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "eA" }, { ab: "2026-07-01", einheitId: "eB" }] });
    return g;
  };
  const juni = Array.from({ length: 30 }, (_, i) => `2026-06-${String(i + 1).padStart(2, "0")}`);
  const rendere = async (m, sitz, e) => {
    const PZ = await import("../src/ansichten/monatsplan-personen.jsx");
    const { createElement: h } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const personen = PZ.personenDerEinheit(m, sitz, e, juni);
    const map = Object.fromEntries(m.dienstarten.map((d) => [d.id, d]));
    return renderToStaticMarkup(h("table", null, h("tbody", null, h(PZ.Personenzeilen, { m, e, personen, tage: juni, map,
      d0: H, oeffneTag() {}, ym: "2026-06", stunden: false }))));
  };
  it("SV: die Server-Sicht markiert x1 als „fremd“ — die Ansicht zeigt x1 nicht unter der eigenen Einheit, a1 und s1 schon", async () => {
    const m = sicht(SUB, umzug());
    expect(finde(m.personen, "x1").sichtbereich).toBe("fremd");
    const sitz = { rolle: "subplaner", mandant: m, person: finde(m.personen, "s1") };
    const html = await rendere(m, sitz, finde(m.einheiten, "eA"));
    expect(html).toContain("Va1 Na1");
    expect(html).toContain("Vs1 Ns1");
    expect(html).not.toContain("Vx1 Nx1");
    expect(await rendere(m, sitz, finde(m.einheiten, "eB"))).not.toContain("mk-person");
  });
  it("Planung (plan.view.all, kein Merker): x1 steht im Juni unter A", async () => {
    const m = sicht(PL, umzug());
    expect(finde(m.personen, "x1").sichtbereich).toBeUndefined();
    const html = await rendere(m, { rolle: "planer", mandant: m, person: finde(m.personen, "pl") }, finde(m.einheiten, "eA"));
    expect(html).toContain("Vx1 Nx1");
  });
  it("plan.edit.unit ohne plan.view.all: „ALLE“ oder kein Bereich gibt keine Personenzeilen; mit plan.view.all schon", async () => {
    const PZ = await import("../src/ansichten/monatsplan-personen.jsx");
    const m = sicht(SUB);
    const sv = (bereich) => ({ rolle: "subplaner", mandant: m, person: { ...finde(m.personen, "s1"), bereich } });
    for (const e of m.einheiten) {
      expect(PZ.personenSichtbar(sv("ALLE"), e.id), e.id).toBe(false);
      expect(PZ.personenSichtbar(sv(undefined), e.id), e.id).toBe(false);
      expect(PZ.personenSichtbar(sv(""), e.id), e.id).toBe(false);
    }
    expect(PZ.personenSichtbar(sv("eA"), "eA")).toBe(true);
    const mp = sicht(PL);
    expect(PZ.personenSichtbar({ rolle: "planer", mandant: mp, person: finde(mp.personen, "pl") }, "eB")).toBe(true);
  });
});

/* W14 L-2 (zu a59fb1ee): MODUL_WIRKT_NICHT direkt an den vier Quellen gesetzt wie REGEL_SPERRE_CODE, ohne Textabgleich. */
describe("L-2: MODUL_WIRKT_NICHT an den Quellen", () => {
  it("modul-altwege (altmodulWache), modul-wege (über den Schreibweg), Regelwerte (branchenmodule), Wachbuchweg", async () => {
    const { MODUL_WIRKT_NICHT_CODE } = await import("../server/lib/regelwerk.mjs");
    const { altmodulWache } = await import("../server/lib/modul-altwege.mjs");
    const { WB } = await import("../server/lib/modul-wachbuchweg.mjs");
    const { branchenbestand, schreibeAls, schalterAn } = await import("./hilfen/branchenbetrieb.mjs");
    const w = altmodulWache({ pakete: [] }, { objekte: [{ id: "o1", name: "Objekt" }] });
    expect(w.grund).toMatch(/wirkt in diesem Betrieb nicht/);
    expect(w.code).toBe(MODUL_WIRKT_NICHT_CODE);
    expect(WB.MODUL).toBe(MODUL_WIRKT_NICHT_CODE);
    const GET = { id: "G", name: "Geteilt", start: "06:00", ende: "10:00", zweiterAbschnitt: { start: "15:00", ende: "19:00" } };
    expect(schreibeAls(branchenbestand({ pakete: ["klinik"], branchenmodule: {} }), "LT",
      (m) => { m.dienstarten = [...m.dienstarten, GET]; }).code).toBe(MODUL_WIRKT_NICHT_CODE);
    const RW = { quelle: "Betriebsvereinbarung", fundstelle: "§ 4", version: "2026-10", gueltigAb: "2026-01-01", gueltigBis: null,
      pruefstatus: "geprueft", stufe: "achtung" };
    const rw = schreibeAls(branchenbestand({ pakete: ["sicherheit"] }), "LT", (m) => { m.einstellungen.regelwerte = { "POSTEN-QUAL-01": { ...RW } }; });
    expect(rw.verweigert).toMatch(/Modul der Regel wirkt in diesem Betrieb nicht/);
    expect(rw.code).toBe(MODUL_WIRKT_NICHT_CODE);
    expect(schalterAn).toBeTypeOf("function");
  });
  it("kein Textabgleich mehr: rechte.mjs leitet den Code nicht aus dem Wortlaut ab", async () => {
    const q = await readFile(path.resolve("server/lib/rechte.mjs"), "utf8");
    expect(q).not.toMatch(/modulWirktNichtCode/);
    const r = await import("../server/lib/regelwerk.mjs");
    expect(r.modulWirktNichtCode).toBeUndefined();
    for (const [d, n] of [["server/lib/modul-wege.mjs", 1], ["server/lib/modul-altwege.mjs", 1], ["server/lib/branchenmodule.mjs", 1]])
      expect((await readFile(path.resolve(d), "utf8")).match(/code: MODUL_WIRKT_NICHT_CODE/g) || [], d).toHaveLength(n);
  });
});

describe("Validierung, echte Kalendertage und CSV/CRLF-Schutz (Übergaben & Dienstbuch)", () => {
  it("Vollweg (PL/LT): neue Übergabe prüft Datum, Dienst, Lage, Textgrenzen, Personen und verwirft Fremdfelder", () => {
    const basis = { id: "u-val", datum: D, dienstId: "S", einheitId: "eB", lage: "Alles ruhig", offen: "", vorkommnis: "", material: "", personen: ["a1", "fremd-id"] };
    expect(schreibe(PL, (mm) => { mm.uebergaben.unshift({ ...basis, id: "u-bad-date", datum: "2026-02-30" }); }).e.verweigert).toBeTruthy();
    expect(schreibe(PL, (mm) => { mm.uebergaben.unshift({ ...basis, id: "u-bad-dienst", dienstId: "unbekannt" }); }).e.verweigert).toBeTruthy();
    expect(schreibe(PL, (mm) => { mm.uebergaben.unshift({ ...basis, id: "u-bad-lage", lage: "   " }); }).e.verweigert).toBeTruthy();
    expect(schreibe(PL, (mm) => { mm.uebergaben.unshift({ ...basis, id: "u-bad-len", offen: "x".repeat(2001) }); }).e.verweigert).toBeTruthy();
    const ok = schreibe(PL, (mm) => { mm.uebergaben.unshift({ ...basis, extraFeld: "unbekannt" }); });
    expect(ok.e.verweigert).toBeFalsy();
    const neu = finde(ok.m.uebergaben, "u-val");
    expect(neu).toMatchObject({ einheitId: "eB", von: "Vpl Npl", an: "Früh", personen: ["a1"], ergaenzungen: [] });
    expect("extraFeld" in neu).toBe(false);
    const ohneEinheit = schreibe(LT, (mm) => { mm.uebergaben.unshift({ ...basis, id: "u-null", einheitId: undefined, dienstId: "S" }); });
    expect(ohneEinheit.e.verweigert).toBeTruthy(); // kollidiert mit u-L (Altbestand ohne einheitId)
  });

  it("Dienstbuch und Übergaben (Vollweg + SV): unmögliche Kalendertage wie 2026-02-30 werden abgewiesen", () => {
    expect(schreibe(PL, (mm) => { mm.dienstbuch.unshift({ id: "db-cal", datum: "2026-02-30", art: "hinweis", text: "Test" }); }).e.verweigert).toBeTruthy();
    expect(schreibe(SUB, (mm) => { mm.dienstbuch.unshift({ id: "db-cal-sv", datum: "2026-02-30", art: "hinweis", text: "Test" }); }).e.verweigert).toBeTruthy();
    expect(schreibe(SUB, (mm) => { mm.uebergaben.unshift({ id: "u-cal-sv", datum: "2026-02-30", dienstId: "S", lage: "Test" }); }).e.verweigert).toBeTruthy();
  });

  it("tabelleCSV neutralisiert Formel- und CRLF-Injektionen in Dienstbuch-/Übergabetexten", async () => {
    const { tabelleCSV } = await import("../src/lib/fachlogik.js");
    const csv = tabelleCSV([
      { text: "=SUM(A1:A2)", notiz: "\r\n+cmd|' /C calc'!A0", zeile: "a;\r\nb" },
    ]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=SUM(A1:A2)");
    expect(csv).toContain("\"\'\r\n+cmd|' /C calc'!A0\"");
    expect(csv).toContain("\"a;\r\nb\"");
  });
});


