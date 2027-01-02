/* ==========================================================================
   E-2 Vorbereitung: endgültige Entfernung aus dem Änderungsprotokoll mit Vier-Augen-Bestätigung (Betreiberentscheidung 2026-12-03)

   Ausgeliefert DUNKEL: ARCHIV_ENTFERNEN_FREIGEGEBEN = false, die 423-Sperre der Route bleibt vor jedem Schritt. Hier wird die Freigabe
   nur in den reinen Funktionen ausdrücklich übergeben (`freigegeben: true`), um den vorbereiteten Ablauf zu prüfen.
     V1  Gesperrt: Antrag und Bestätigung → 423, nichts geändert.
     V2  Antrag (Leitung): nur mit Begründung aus der festen Liste (kein Freitext), Export bestätigt und passend (Anzahl, Bytes,
         Prüfsumme); der Antrag trägt nur Zahlen, Prüfsumme, Begründungsart, Aktenzeichen, Person und Zeit — keinen Inhalt.
         Ein zweiter offener Antrag → 409.
     V3  Bestätigung durch DIESELBE Person → 403 (Vier Augen), nichts entfernt, Antrag bleibt.
     V4  Bestätigung durch eine zweite Person: Einträge entfernt, Antrag weg, Nachweisvermerk ohne Inhalt (beide Personen, Zeiten,
         Begründungsart, Zahlen, Prüfsumme, vierAugen) — kein Eintrag, keine Zuordnung, keine Person|Tag.
     V5  Stand geändert seit dem Antrag (Prüfsumme passt nicht mehr) → 409, nichts entfernt.
     V6  Abgelaufener Antrag → 409, nichts entfernt; falsche Antragskennung → 409.
     V7  Zurückziehen entfernt nur den Antrag.
     V8  Schutz: Der Antrag ist ein Serverfeld (voller Weg und Sicherung nehmen ihn nie vom Client), eingeschränkte Rollen sehen ihn nicht.
     V9  Route: Die 423-Sperre steht vor der Verzweigung nach `schritt` (Quelltextreihenfolge); ohne `schritt` gilt nach der Freigabe
         Vier-Augen-Pflicht (ARCHIV_VIER_AUGEN_PFLICHT).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  bereichsprotokollExport, bereichsprotokollPruefsumme, bereichsArchivBeantragen, bereichsArchivBestaetigen, bereichsArchivZurueckziehen,
  BEREICH_PROTOKOLL_ART, BEREICH_ARCHIV_ART, ARCHIV_ENTFERNEN_GRUENDE, ARCHIV_ANTRAG_FELD, ARCHIV_ANTRAG_GUELTIG_STUNDEN, ARCHIV_VIER_AUGEN_PFLICHT,
  ARCHIV_ENTFERNEN_GESPERRT,
} from "../server/lib/modul-bereichsplan.mjs";
import { MODULEINSTELLUNGEN_FELDER, moduleinstellungenSicht, branchenmoduleZusammen } from "../server/lib/branchenmodule.mjs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { bereichsArchivAntragStellen, bereichsArchivAntragBestaetigen, BereichsArchivVierAugen } from "../src/module/bereichsplan-archiv.js";

const kopie = (x) => JSON.parse(JSON.stringify(x));
const zuordnung = (i) => ({ art: BEREICH_PROTOKOLL_ART, modul: "bereichsplan", am: `2026-10-${String(10 + i).padStart(2, "0")}T08:00:00.000Z`,
  von: "s1", einheit: "e1", anzahl: 1, zuordnungen: [{ person: "a1", tag: "2026-11-02", vorher: null, nachher: "b1" }] });
const ALT = Object.freeze({ art: "eingeschaltet", modul: "bereichsplan", am: "2026-10-01T08:00:00.000Z", von: "l1" });
const E = () => ({ modulprotokoll: [ALT, zuordnung(0), zuordnung(1), zuordnung(2)] });
const AM = "2026-12-03T10:00:00.000Z";
const SPAETER = "2026-12-03T11:00:00.000Z";
const GRUND = Object.keys(ARCHIV_ENTFERNEN_GRUENDE)[0];
async function angabe(e, extra = {}) {
  const ex = bereichsprotokollExport(e, { anzahl: 2 });
  return { anzahl: ex.anzahl, bytes: ex.bytes, pruefsumme: await bereichsprotokollPruefsumme(ex.text), exportGespeichert: true, grund: GRUND, ...extra };
}
const antrag = async (e, extra = {}) => bereichsArchivBeantragen(e, await angabe(e, extra), { am: AM, von: "l1", id: "aa-0001", freigegeben: true });

describe("E-2: endgültige Entfernung mit Vier-Augen-Bestätigung (vorbereitet, dunkel)", () => {
  it("V1: gesperrt — Antrag und Bestätigung 423, nichts geändert", async () => {
    const e = E();
    const vorher = kopie(e);
    const a = await bereichsArchivBeantragen(e, await angabe(e), { am: AM, von: "l1", id: "aa-0001" });
    expect(a).toMatchObject({ status: 423, code: ARCHIV_ENTFERNEN_GESPERRT });
    const b = await bereichsArchivBestaetigen({ ...e, [ARCHIV_ANTRAG_FELD]: { id: "aa-0001" } }, { antragId: "aa-0001" }, { am: AM, von: "l2" });
    expect(b).toMatchObject({ status: 423, code: ARCHIV_ENTFERNEN_GESPERRT });
    expect(e).toEqual(vorher);
  });

  it("V2: Antrag nur mit Begründung aus der Liste und passendem Export; ohne Inhalt; ein zweiter offener → 409", async () => {
    const e = E();
    expect((await antrag(e, { grund: "frei formuliert" })).status).toBe(400);
    expect((await antrag(e, { grund: undefined })).status).toBe(400);
    expect((await antrag(e, { exportGespeichert: false })).status).toBe(400);
    expect((await antrag(e, { pruefsumme: "0".repeat(64) })).status).toBe(409);
    expect((await antrag(e, { aktenzeichen: "Herr Müller" })).status).toBe(400);
    const r = await antrag(e, { aktenzeichen: "DS-2026-014" });
    expect(r.status, r.grund).toBeUndefined();
    const a = r.einstellungen[ARCHIV_ANTRAG_FELD];
    expect(Object.keys(a).sort()).toEqual(["aktenzeichen", "am", "anzahl", "bytes", "grund", "id", "pruefsumme", "von"]);
    expect(a).toMatchObject({ id: "aa-0001", am: AM, von: "l1", anzahl: 2, grund: GRUND, aktenzeichen: "DS-2026-014" });
    expect(JSON.stringify(a)).not.toMatch(/zuordnungen|a1|b1|2026-11-02/);
    expect(r.einstellungen.modulprotokoll).toEqual(e.modulprotokoll);           // der Antrag entfernt nichts
    const zweit = await bereichsArchivBeantragen(r.einstellungen, await angabe(r.einstellungen), { am: SPAETER, von: "l2", id: "aa-0002", freigegeben: true });
    expect(zweit.status).toBe(409);
  });

  it("V3: Bestätigung durch dieselbe Person → 403, nichts entfernt, Antrag bleibt", async () => {
    const r = await antrag(E());
    const b = await bereichsArchivBestaetigen(r.einstellungen, { antragId: "aa-0001" }, { am: SPAETER, von: "l1", freigegeben: true });
    expect(b.status).toBe(403);
    expect(b.grund).toMatch(/zweite Person|Vier-Augen/);
  });

  it("V4: zweite Person bestätigt — entfernt, Antrag weg, Nachweisvermerk ohne Inhalt", async () => {
    const r = await antrag(E(), { aktenzeichen: "DS-2026-014" });
    const b = await bereichsArchivBestaetigen(r.einstellungen, { antragId: "aa-0001" }, { am: SPAETER, von: "l2", freigegeben: true });
    expect(b.status, b.grund).toBeUndefined();
    const liste = b.einstellungen.modulprotokoll;
    expect(liste.slice(0, 2)).toEqual([ALT, zuordnung(2)]);
    expect(ARCHIV_ANTRAG_FELD in b.einstellungen).toBe(false);
    const v = liste.at(-1);
    expect(v).toMatchObject({ art: BEREICH_ARCHIV_ART, von: "l1", bestaetigtVon: "l2", beantragtAm: AM, am: SPAETER, anzahl: 2, grund: GRUND,
      aktenzeichen: "DS-2026-014", vierAugen: true });
    expect(JSON.stringify(v)).not.toMatch(/zuordnungen|"a1"|b1|2026-11-02/);
  });

  it("V5: Stand seit dem Antrag geändert → 409, nichts entfernt", async () => {
    const r = await antrag(E());
    const anders = { ...r.einstellungen, modulprotokoll: [ALT, { ...zuordnung(0), anzahl: 9 }, zuordnung(1), zuordnung(2)] };
    const b = await bereichsArchivBestaetigen(anders, { antragId: "aa-0001" }, { am: SPAETER, von: "l2", freigegeben: true });
    expect(b.status).toBe(409);
  });

  it("V6: abgelaufener Antrag oder falsche Kennung → 409", async () => {
    const r = await antrag(E());
    const spaet = new Date(Date.parse(AM) + (ARCHIV_ANTRAG_GUELTIG_STUNDEN + 1) * 3600000).toISOString();
    expect((await bereichsArchivBestaetigen(r.einstellungen, { antragId: "aa-0001" }, { am: spaet, von: "l2", freigegeben: true })).status).toBe(409);
    expect((await bereichsArchivBestaetigen(r.einstellungen, { antragId: "aa-9999" }, { am: SPAETER, von: "l2", freigegeben: true })).status).toBe(409);
    expect((await bereichsArchivBestaetigen(E(), { antragId: "aa-0001" }, { am: SPAETER, von: "l2", freigegeben: true })).status).toBe(409);
  });

  it("V7: Zurückziehen entfernt nur den Antrag", async () => {
    const r = await antrag(E());
    const z = bereichsArchivZurueckziehen(r.einstellungen, { antragId: "aa-0001" });
    expect(z.status).toBeUndefined();
    expect(z.einstellungen).toEqual(E());
    expect(bereichsArchivZurueckziehen(E(), { antragId: "aa-0001" }).status).toBe(409);
  });

  it("V8: Serverfeld — voller Weg und Sicherung nehmen den Antrag nie vom Client; eingeschränkte Rollen sehen ihn nicht", async () => {
    expect(MODULEINSTELLUNGEN_FELDER).toContain(ARCHIV_ANTRAG_FELD);
    const alt = { id: "m1", einstellungen: { modulprotokoll: E().modulprotokoll } };
    const gefaelscht = { id: "m1", einstellungen: { modulprotokoll: E().modulprotokoll, [ARCHIV_ANTRAG_FELD]: { id: "aa-x", von: "l9" } } };
    expect(ARCHIV_ANTRAG_FELD in branchenmoduleZusammen(alt, gefaelscht, { person: "l1" }, true).mandant.einstellungen).toBe(false);
    const r = await antrag(E());
    for (const rolle of ["planer", "subplaner", "mitarbeiter", "betriebsrat"])
      expect(ARCHIV_ANTRAG_FELD in moduleinstellungenSicht(r.einstellungen, rolle), rolle).toBe(false);
  });

  it("V9: Route — 423-Sperre vor der Verzweigung nach `schritt`; ohne `schritt` gilt Vier-Augen-Pflicht", () => {
    expect(ARCHIV_VIER_AUGEN_PFLICHT).toBe(true);
    const q = readFileSync("server/funktionen/daten.mjs", "utf8");
    const route = q.slice(q.indexOf('pfad === "bereichsprotokoll-archivieren"'));
    const sperre = route.indexOf("ARCHIV_ENTFERNEN_FREIGEGEBEN !== true");
    expect(sperre).toBeGreaterThan(0);
    for (const s of ["bereichsArchivBeantragen(", "bereichsArchivBestaetigen(", "bereichsArchivZurueckziehen(", "ARCHIV_VIER_AUGEN_PFLICHT"])
      expect(route.indexOf(s), s).toBeGreaterThan(sperre);
  });
});

/* ---- Oberfläche (Dialog-Entwurf, dunkel): U-V1..U-V4 ---- */
describe("E-2 Oberfläche: Vier-Augen-Dialog (Entwurf, hinter der Sperre)", () => {
  const paket = { anzahl: 2, bytes: 100, pruefsumme: "a".repeat(64), aktenzeichen: "DS-1" };
  const antragGespeichert = { id: "aa-0001", am: AM, von: "l1", anzahl: 2, bytes: 100, pruefsumme: "a".repeat(64), grund: GRUND };

  it("U-V1: gesperrt — weder Antrag noch Bestätigung schicken eine Anfrage; der Dialog erscheint nicht", async () => {
    const senden = async () => { throw new Error("darf nicht gerufen werden"); };
    expect((await bereichsArchivAntragStellen(paket, { grund: GRUND, bestaetigt: true, senden })).gesperrt).toBe(true);
    expect((await bereichsArchivAntragBestaetigen(antragGespeichert, { bestaetigt: true, senden })).gesperrt).toBe(true);
    expect(renderToStaticMarkup(h(BereichsArchivVierAugen, { m: { einstellungen: { [ARCHIV_ANTRAG_FELD]: antragGespeichert } }, ich: "l2", paket }))).toBe("");
  });

  it("U-V2: Antrag nur mit Begründung aus der Liste, Bestätigung der Ablage und Paket; sendet schritt antrag ohne Freitext", async () => {
    const gesendet = [];
    const senden = async (a) => { gesendet.push(a); return { ok: true, antrag: { ...antragGespeichert } }; };
    expect((await bereichsArchivAntragStellen(paket, { freigegeben: true, grund: "frei", bestaetigt: true, senden })).ok).toBe(false);
    expect((await bereichsArchivAntragStellen(paket, { freigegeben: true, grund: GRUND, bestaetigt: false, senden })).ok).toBe(false);
    expect((await bereichsArchivAntragStellen(null, { freigegeben: true, grund: GRUND, bestaetigt: true, senden })).ok).toBe(false);
    expect(gesendet).toHaveLength(0);
    const r = await bereichsArchivAntragStellen(paket, { freigegeben: true, grund: GRUND, bestaetigt: true, senden });
    expect(r.ok).toBe(true);
    expect(gesendet).toEqual([{ schritt: "antrag", anzahl: 2, bytes: 100, pruefsumme: "a".repeat(64), exportGespeichert: true, grund: GRUND, aktenzeichen: "DS-1" }]);
  });

  it("U-V3: Bestätigung sendet nur schritt und Antragskennung; ohne ausdrückliches Häkchen nichts", async () => {
    const gesendet = [];
    const senden = async (a) => { gesendet.push(a); return { ok: true, archiviert: 2 }; };
    expect((await bereichsArchivAntragBestaetigen(antragGespeichert, { freigegeben: true, bestaetigt: false, senden })).ok).toBe(false);
    expect((await bereichsArchivAntragBestaetigen(antragGespeichert, { freigegeben: true, bestaetigt: true, senden })).ok).toBe(true);
    expect(gesendet).toEqual([{ schritt: "bestaetigung", antragId: "aa-0001" }]);
    expect((await bereichsArchivAntragBestaetigen(antragGespeichert, { freigegeben: true, bestaetigt: true, senden: async () => ({ ok: true }) })).ok).toBe(false);
  });

  it("U-V4: Dialog (freigegeben): Begründungsliste, offener Antrag; die antragstellende Person kann nicht selbst bestätigen", () => {
    const m = { personen: [{ id: "l1", vorname: "Lena", nachname: "Muster" }], einstellungen: { [ARCHIV_ANTRAG_FELD]: antragGespeichert } };
    const ohne = renderToStaticMarkup(h(BereichsArchivVierAugen, { m: { einstellungen: {} }, ich: "l1", paket, freigegeben: true }));
    for (const t of Object.values(ARCHIV_ENTFERNEN_GRUENDE)) expect(ohne).toContain(t);
    expect(ohne).toContain("Antrag stellen");
    const selbst = renderToStaticMarkup(h(BereichsArchivVierAugen, { m, ich: "l1", paket, freigegeben: true, pruefungBestaetigt: true }));
    expect(selbst).toContain("Lena Muster");
    expect(selbst).toMatch(/zweite Person/);
    expect(selbst).toMatch(/<button[^>]*disabled[^>]*>Entfernen bestätigen/);
    const zweitOhne = renderToStaticMarkup(h(BereichsArchivVierAugen, { m, ich: "l2", paket, freigegeben: true }));
    expect(zweitOhne).toMatch(/<button[^>]*disabled[^>]*>Entfernen bestätigen/);       // erst nach ausdrücklicher Prüfung
    const zweit = renderToStaticMarkup(h(BereichsArchivVierAugen, { m, ich: "l2", paket, freigegeben: true, pruefungBestaetigt: true }));
    expect(zweit).not.toMatch(/<button[^>]*disabled[^>]*>Entfernen bestätigen/);
  });
});
