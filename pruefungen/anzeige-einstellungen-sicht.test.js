/* ==========================================================================
   Persönliche Anzeige- und Benachrichtigungseinstellungen: Sicht und Schreibrecht je Rolle

   Betreiberentscheidung 2026-12-01 (docs/acc45/WP48-KONFLIKT-ARCHITEKTUR.md 12.2 Option B und 12.4; RECHTEMATRIX.md ³³):
   - Die Felder sicht.mjs EIGENE_EINSTELLUNGEN gehören nur der Person selbst. Planung, Leitung, Kundenrolle (auch als Demo)
     bekommen sie an fremden Personen nicht mehr und können sie dort weder setzen noch entfernen (vollRueckfuellen).
   - Jede Rolle mit Schreibweg setzt sie an der eigenen Person (rechte.mjs SELBST_FELDER, seit 2026-12-01 auch weckzeit und
     benachrichtigung). Der Betriebsrat schreibt weiterhin nirgends (unverändert, keine Rechteausweitung); der Betreiber
     bekommt Personen nur als Abrechnungsgerüst.
   - Datenexport der Leitung ohne diese Felder, Vollausgabe mit Sicherungsschlüssel mit ihnen; die Wiederherstellung
     durch die Leitung dreht sie an fremden Personen nicht zurück. Mandantentrennung unverändert.
   - Die Planer-Projektion liest sie nie (BASIS_OHNE_PERSONENFELDER, nicht in PLANER_PERSONENFELDER).
   Ohne Uhr: feste Kalenderdaten nur als Datenwerte.
   Aufruf: TZ=UTC npx vitest run pruefungen/anzeige-einstellungen-sicht.test.js
   ========================================================================== */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { bestandFuerRolle, zusammenfuehren } from "../server/lib/rechte.mjs";
import { EIGENE_EINSTELLUNGEN, VOLL_PERSON, VOLL_PERSON_WEG, PERSONENFELDER } from "../server/lib/sicht.mjs";
import { EXPORT_PERSON, vollausgabeBetrieb, betriebWiederherstellen, betriebsSicherung, eigenerBetrieb } from "../server/lib/sicherungen.mjs";
import { BASIS_OHNE_PERSONENFELDER, PLANER_PERSONENFELDER, PLANER_NIE_PERSONENFELDER } from "../server/lib/engine/planer-uebernahme.mjs";

const kopie = (x) => JSON.parse(JSON.stringify(x));
/** Werte je Person unterscheidbar, damit jede Sonde genau eine Person meint. */
const einstellungen = (pid) => ({
  kontrastmodus: `K-${pid}`, feldmodus: `F-${pid}`, thema: `T-${pid}`, glasIntensitaet: `G-${pid}`, dichte: `D-${pid}`, tour: { schritt: `TOUR-${pid}` },
  einfuehrung: { schritt: `EINF-${pid}` }, handbuch: [`HB-${pid}`], startansicht: `S-${pid}`, wenigerBewegung: `W-${pid}`,
  weckzeit: { aktiv: `WECK-${pid}` }, benachrichtigung: { briefingZeit: `BN-${pid}` },
});
const person = (id, rolle, einheit) => ({ id, vorname: "V", nachname: `N-${id}`, rolle, bereich: einheit, status: "aktiv",
  eintritt: "2020-01-01", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }], ...einstellungen(id) });
const betrieb = (id, personen) => ({ id, name: `Haus ${id}`, branche: "pflege", bundesland: "BE", status: "aktiv",
  einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }, { id: "e2", name: "WB 2", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
  zyklus: ["-"], anker: "2026-01-05", zyklusLaenge: 1, gruppen: [], einstellungen: { ruhezeit: 11, maxFolge: 6 },
  personen, abweichungen: {}, erfassung: {}, einstempeln: {}, wuensche: [], anfragen: [], nachrichten: [], abwesenheiten: [],
  freigaben: {}, bestaetigungen: [], protokoll: [] });
const bestand = () => ({ version: 9, stand: 1, mandanten: [
  betrieb("m1", [person("l1", "leitung", "ALLE"), person("p1", "planer", "ALLE"), person("ku1", "kunde", "ALLE"),
    person("d1", "leitung", "ALLE"), person("s1", "subplaner", "e1"), person("r1", "betriebsrat", "e1"),
    person("m0", "mitarbeiter", "e1"), person("a1", "mitarbeiter", "e1"), person("x1", "mitarbeiter", "e2")]),
  betrieb("m2", [person("z9", "leitung", "ALLE"), person("z8", "mitarbeiter", "e1")])] });

const ROLLEN = {
  Leitung: { rolle: "leitung", person: "l1", betrieb: 0 },
  Planung: { rolle: "planer", person: "p1", betrieb: 0 },
  Kundenrolle: { rolle: "kunde", person: "ku1", betrieb: 0 },
  Demo: { rolle: "leitung", person: "d1", betrieb: 0, demo: true },
  Schichtverantwortung: { rolle: "subplaner", person: "s1", betrieb: 0, einheit: "e1" },
  Betriebsrat: { rolle: "betriebsrat", person: "r1", betrieb: 0 },
  Beschaeftigte: { rolle: "mitarbeiter", person: "m0", betrieb: 0 },
  Betreiber: { rolle: "betreiber", person: null, betrieb: 0 },
};
const VOLL = ["Leitung", "Planung", "Kundenrolle", "Demo"];
const EIGENE_SCHREIBER = [...VOLL, "Schichtverantwortung", "Beschaeftigte"];
const m1 = (b) => (b && Array.isArray(b.mandanten) ? b.mandanten.find((m) => m && m.id === "m1") : null);
const pers = (m, id) => (m && Array.isArray(m.personen) ? m.personen.find((p) => p && p.id === id) : null);
const hat = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
const gesetzt = (p) => EIGENE_EINSTELLUNGEN.filter((f) => hat(p, f));

describe("Katalog und Gleichlauf", () => {
  it("EIGENE_EINSTELLUNGEN: genau die persönlichen Anzeige- und Benachrichtigungseinstellungen, alle in PERSONENFELDER", () => {
    expect([...EIGENE_EINSTELLUNGEN].sort()).toEqual(["benachrichtigung", "dichte", "einfuehrung", "feldmodus", "glasIntensitaet", "handbuch",
      "kontrastmodus", "startansicht", "thema", "tour", "weckzeit", "wenigerBewegung"]);
    for (const f of EIGENE_EINSTELLUNGEN) expect(PERSONENFELDER, f).toContain(f);
  });
  it("fremde Personen (VOLL_PERSON) ohne sie; VOLL_PERSON_WEG enthält sie", () => {
    expect(EIGENE_EINSTELLUNGEN.filter((f) => VOLL_PERSON.includes(f))).toEqual([]);
    expect(EIGENE_EINSTELLUNGEN.filter((f) => !VOLL_PERSON_WEG.includes(f))).toEqual([]);
  });
  it("rechte.mjs SELBST_FELDER enthält alle (die Person setzt sie selbst)", () => {
    const q = readFileSync(new URL("../server/lib/rechte.mjs", import.meta.url), "utf8");
    const block = /const SELBST_FELDER = \[([\s\S]*?)\];/.exec(q);
    const selbst = [...block[1].replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    expect(EIGENE_EINSTELLUNGEN.filter((f) => !selbst.includes(f))).toEqual([]);
  });
  it("Planer-Projektion: nie an den Planer (BASIS_OHNE_PERSONENFELDER, nicht auf der Positivliste)", () => {
    expect(EIGENE_EINSTELLUNGEN.filter((f) => !BASIS_OHNE_PERSONENFELDER.includes(f))).toEqual([]);
    expect(EIGENE_EINSTELLUNGEN.filter((f) => PLANER_PERSONENFELDER.includes(f))).toEqual([]);
    expect(EIGENE_EINSTELLUNGEN.filter((f) => PLANER_NIE_PERSONENFELDER.includes(f))).toEqual([]);   // Betreiberliste unverändert
  });
  it("kein Versandweg: der Server liest weckzeit und benachrichtigung nirgends außer in Sicht, Recht und Ersteinrichtung", () => {
    /* Mail/Push bleiben aus; die Aufnahme in SELBST_FELDER schaltet keinen Versand ein. */
    for (const f of ["server/lib/versand.mjs", "server/lib/mitteilungen.mjs"]) {
      let t = "";
      try { t = readFileSync(new URL(`../${f}`, import.meta.url), "utf8"); } catch { continue; }
      expect(/\bweckzeit\b|\bbenachrichtigung\b/.test(t), f).toBe(false);
    }
  });
});

describe("Lesen je Rolle (GET /api/bestand)", () => {
  for (const [name, s] of Object.entries(ROLLEN)) {
    it(`${name}: eigene Person mit allen Einstellungen, fremde Personen ohne`, () => {
      const sicht = m1(bestandFuerRolle(bestand(), s));
      if (name === "Betreiber") {
        for (const p of sicht.personen) expect(gesetzt(p), `Betreiber ${p.id}`).toEqual([]);
        return;
      }
      expect(gesetzt(pers(sicht, s.person)), "eigene").toEqual([...EIGENE_EINSTELLUNGEN]);
      for (const p of sicht.personen.filter((x) => x && x.id !== s.person)) expect(gesetzt(p), `${name} sieht ${p.id}`).toEqual([]);
    });
  }
  it("Mandantentrennung: keine Sicht aus m1 nennt m2 oder dessen Einstellungen", () => {
    for (const [name, s] of Object.entries(ROLLEN)) {
      if (name === "Betreiber") continue;
      expect(JSON.stringify(bestandFuerRolle(bestand(), s)), name).not.toMatch(/-z9|-z8|"m2"/);
    }
  });
});

describe("Schreiben je Rolle", () => {
  const neu = (pid) => Object.fromEntries(Object.entries(einstellungen(pid)).map(([k, v]) => [k, kopie(v)]).map(([k, v]) =>
    [k, typeof v === "string" ? `${v}-NEU` : { neu: true, ...(Array.isArray(v) ? { liste: v } : v) }]));
  const setzen = (sicht, pid, werte) => { const m = m1(sicht); m.personen = m.personen.map((p) => (p && p.id === pid ? { ...p, ...werte } : p)); };

  for (const name of EIGENE_SCHREIBER) {
    it(`${name}: setzt alle eigenen Einstellungen`, () => {
      const g = bestand();
      const s = ROLLEN[name];
      const sicht = kopie(bestandFuerRolle(g, s));
      setzen(sicht, s.person, neu(s.person));
      const e = zusammenfuehren(g, sicht, s);
      expect(e && e.verweigert, `${name}: ${e && e.verweigert}`).toBeFalsy();
      const p = pers(m1(e), s.person);
      for (const [k, v] of Object.entries(neu(s.person))) expect(p[k], `${name}.${k}`).toEqual(v);
      expect(e.mandanten[1], "m2 unverändert").toEqual(g.mandanten[1]);
    });
  }
  it("Betriebsrat: nur die eigene Darstellung (Betreiber 13.12., 4B) — Erinnerungen bleiben unverändert", () => {
    const g = bestand();
    const sicht = kopie(bestandFuerRolle(g, ROLLEN.Betriebsrat));
    setzen(sicht, "r1", neu("r1"));
    const e = zusammenfuehren(g, sicht, ROLLEN.Betriebsrat);
    const p = pers(m1(e), "r1");
    for (const k of EIGENE_EINSTELLUNGEN)
      expect(p[k], k).toEqual(["weckzeit", "benachrichtigung"].includes(k) ? einstellungen("r1")[k] : neu("r1")[k]);
    expect(e.mandanten[1], "m2 unverändert").toEqual(g.mandanten[1]);
  });

  for (const name of EIGENE_SCHREIBER) {
    it(`${name}: fremde Person a1 — setzen wirkungslos oder abgewiesen`, () => {
      const g = bestand();
      const s = ROLLEN[name];
      const sicht = kopie(bestandFuerRolle(g, s));
      setzen(sicht, "a1", { thema: "ANGRIFF", glasIntensitaet: "ANGRIFF", wenigerBewegung: "ANGRIFF", weckzeit: { aktiv: "ANGRIFF" }, benachrichtigung: { push: "ANGRIFF" } });
      const e = zusammenfuehren(g, sicht, s);
      if (e && e.verweigert) return;
      expect(JSON.stringify(e), name).not.toMatch(/ANGRIFF/);
      expect(pers(m1(e), "a1"), "a1 unverändert").toEqual(pers(m1(g), "a1"));
    });
  }
  for (const name of VOLL) {
    it(`${name}: fremde Einstellungen ausdrücklich leeren (null) und weglassen — gespeichert bleibt der alte Stand`, () => {
      const g = bestand();
      const s = ROLLEN[name];
      const sicht = kopie(bestandFuerRolle(g, s));
      setzen(sicht, "x1", Object.fromEntries(EIGENE_EINSTELLUNGEN.map((f) => [f, null])));
      const e = zusammenfuehren(g, sicht, s);
      expect(e && e.verweigert).toBeFalsy();
      expect(pers(m1(e), "x1"), "x1 unverändert").toEqual(pers(m1(g), "x1"));
      /* Rundreise: die gefilterte Sicht unverändert zurück — nichts verloren. */
      const r = zusammenfuehren(g, kopie(bestandFuerRolle(g, s)), s);
      for (const p of m1(g).personen) expect(gesetzt(pers(m1(r), p.id)), `${name} Rundreise ${p.id}`).toEqual([...EIGENE_EINSTELLUNGEN]);
    });
  }
  it("Planung legt eine Person mit Einstellungen an: angelegt, Einstellungen nicht übernommen (setzt die Person selbst)", () => {
    const g = bestand();
    const sicht = kopie(bestandFuerRolle(g, ROLLEN.Planung));
    m1(sicht).personen.push(person("n1", "mitarbeiter", "e1"));
    const e = zusammenfuehren(g, sicht, ROLLEN.Planung);
    expect(e && e.verweigert).toBeFalsy();
    const n1 = pers(m1(e), "n1");
    expect(n1 && n1.nachname).toBe("N-n1");
    expect(gesetzt(n1)).toEqual([]);
  });
});

describe("Export und Wiederherstellung", () => {
  it("Datenexport der Leitung ohne die Einstellungen (auch die eigene Person, Katalog für alle gleich); Sicherungsschlüssel mit", () => {
    expect(EIGENE_EINSTELLUNGEN.filter((f) => EXPORT_PERSON.leitung.includes(f))).toEqual([]);
    expect(EIGENE_EINSTELLUNGEN.filter((f) => !EXPORT_PERSON.sicherung.includes(f))).toEqual([]);
    const lt = vollausgabeBetrieb(bestand(), ROLLEN.Leitung, { freigabePflicht: false }).betrieb;
    for (const p of lt.personen) expect(gesetzt(p), `VA-LT ${p.id}`).toEqual([]);
    const sk = vollausgabeBetrieb(bestand(), { nurSicherung: true, mandantId: "m1" }, { freigabePflicht: false }).betrieb;
    for (const p of sk.personen) expect(gesetzt(p), `VA-SK ${p.id}`).toEqual([...EIGENE_EINSTELLUNGEN]);
  });
  it("Wiederherstellung durch die Leitung: fremde Einstellungen bleiben wie heute, eigene kommen aus der Sicherung", () => {
    const alt = bestand();
    const sicherung = betriebsSicherung(alt, eigenerBetrieb(alt, ROLLEN.Leitung), { jetzt: new Date("2026-06-01T08:00:00Z") });
    const jetzt = bestand();
    const m = m1(jetzt);
    m.personen = m.personen.map((p) => (p.id === "a1" ? { ...p, thema: "HEUTE-a1" } : p.id === "l1" ? { ...p, thema: "HEUTE-l1" } : p));
    const r = betriebWiederherstellen(jetzt, sicherung, ROLLEN.Leitung, { heute: new Date("2026-06-02T08:00:00Z") });
    expect(r && r.verweigert, r && r.verweigert).toBeFalsy();
    const b = r.bestand || r;
    expect(pers(m1(b), "a1").thema, "fremd: nicht zurückgedreht").toBe("HEUTE-a1");
    expect(pers(m1(b), "l1").thema, "eigene: aus der Sicherung").toBe("T-l1");
  });
});
