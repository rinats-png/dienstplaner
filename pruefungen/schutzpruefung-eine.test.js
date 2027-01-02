/* ==========================================================================
   EINE SCHUTZPRÜFUNG — und der Server setzt sie durch (WP-11)

   1. Im Code gibt es genau eine Schutzprüfung: schutzEinsatz in
      server/lib/schutzpruefung.mjs. schutzBefunde (Rohdaten) und
      regelBefunde (Einsatzregeln) sind ihre Datenwege und werden nur dort
      aufgerufen; Oberfläche (Planprüfung, Warndialog, Ersatzsuche) und
      Server lesen schutzEinsatz. src/regelwerk.js reicht nur weiter.
   2. Der Server weist eine neue oder geänderte Einteilung in abweichungen
      ab, die schutzEinsatz sperrt (Nachprüfung WP-10, B2) — für Planung,
      Leitung und Schichtverantwortung; bestehende bleiben unberührt.
   3. Eine Bestätigung hilft nicht: Auch wenn der Client nur warnende
      Befunde nennt, prüft der Server die Einteilung selbst.

   Aufruf: npx vitest run pruefungen/schutzpruefung-eine.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { appQuelle } from "./app-quelle.js";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { bestandFuerRolle, zusammenfuehren } from "../server/lib/rechte.mjs";
import { heuteBerlin, tagePlus } from "../server/lib/zeiterfassung.mjs";
import { addDays, dow, tagUTC, imNachtfenster20bis6, imNachtfenster22bis6, imNachtfenster23bis6, schutzEinsatz } from "../server/lib/schutzpruefung.mjs";

const WURZEL = process.cwd();
const quellen = () => {
  const aus = [];
  const gehe = (dir) => { for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) gehe(p); else if (/\.(js|jsx|mjs)$/.test(e.name)) aus.push(p); } };
  gehe(path.join(WURZEL, "src")); gehe(path.join(WURZEL, "server"));
  return aus.map((p) => [path.relative(WURZEL, p).replace(/\\/g, "/"), readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")]);
};

describe("genau eine Schutzprüfung im Code", () => {
  const alle = quellen();
  const wo = (re) => alle.filter(([, s]) => re.test(s)).map(([p]) => p);
  it("definiert nur in server/lib/schutzpruefung.mjs", () => {
    for (const f of ["schutzEinsatz", "schutzBefunde", "regelBefunde", "schutzBefundeFuer"])
      expect(wo(new RegExp(`function ${f}\\(`)), f).toEqual(["server/lib/schutzpruefung.mjs"]);
  });
  it("schutzBefunde und regelBefunde werden nur dort aufgerufen", () => {
    for (const f of ["schutzBefunde", "regelBefunde"])
      expect(wo(new RegExp(`(?<!function )\\b${f}\\(`)), f).toEqual(["server/lib/schutzpruefung.mjs"]);
  });
  it("Oberfläche und Server lesen schutzEinsatz", () => {
    const app = appQuelle();
    const fn = (kopf) => app.slice(app.indexOf(kopf), app.indexOf("\n}\n", app.indexOf(kopf)));
    /* WP-22: hindernisBefunde → einteilungsBefunde (server/lib/fachpruefung.mjs) → schutzEinsatz. */
    expect(fn("function hindernisBefunde(")).toContain("einteilungsBefunde(m, p, da, d, {");
    expect(alle.find(([p]) => p === "server/lib/fachpruefung.mjs")[1]).toContain("schutzEinsatz(p, da, d, einst)");
    expect(fn("function pruefen(")).toContain("schutzEinsatz(p, da, d, m.einstellungen)");
    expect(app).not.toMatch(/einsatzSchutz\(/);                           // keine zweite Abfrage daneben
    expect(alle.find(([p]) => p === "server/lib/schutzdurchsetzung.mjs")[1]).toContain("schutzEinsatz(person, dienstart, datum, einst)");
  });
  it("das Regelwerk definiert keine eigene Fassung, sondern reicht weiter", () => {
    /* Seit WP-22 steht das Regelwerk in server/lib/regelwerk.mjs; src/regelwerk.js reicht es weiter. */
    const src = alle.find(([p]) => p === "src/regelwerk.js")[1];
    expect(src).toMatch(/export \* from "\.\.\/server\/lib\/regelwerk\.mjs"/);
    const rw = alle.find(([p]) => p === "server/lib/regelwerk.mjs")[1];
    expect(rw).toMatch(/from "\.\/schutzpruefung\.mjs"/);
    for (const q of [src, rw]) expect(q).not.toMatch(/function (schutzEinsatz|schutzBefunde|regelBefunde)\(/);
  });
});

/* ------------------------------------------------------------------------
   Server-Durchsetzung
   ------------------------------------------------------------------------ */
const HEUTE = heuteBerlin();
const tag = (n) => tagePlus(HEUTE, n);
const sonntag = (() => { for (let n = 2; n < 10; n++) { const t = tag(n); if (new Date(`${t}T12:00:00Z`).getUTCDay() === 0) return t; } return null; })();
const werktag = (() => { for (let n = 2; n < 10; n++) { const t = tag(n); const w = new Date(`${t}T12:00:00Z`).getUTCDay(); if (w >= 1 && w <= 5) return t; } return null; })();
const person = (id, rolle, einheit, extra = {}) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: einheit,
  status: "aktiv", geburtstag: "1980-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }], ...extra });
const bestand = () => ({ version: 9, stand: 1, mandanten: [{
  id: "m1", name: "Haus", einheiten: [{ id: "e1" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "N", name: "Nacht", start: "22:00", ende: "06:00" }],
  qualifikationen: [], einstellungen: { ruhezeit: 11, maxFolge: 6 },
  personen: [person("mu", "mitarbeiter", "e1", { mutterschutz: true }), person("ju", "mitarbeiter", "e1", { geburtstag: tag(-17 * 365) }),
    person("ok", "mitarbeiter", "e1"), person("weg", "mitarbeiter", "e1", { austritt: tag(1) }),
    person("s1", "subplaner", "e1"), person("p1", "planer", "ALLE"), person("l1", "leitung", "ALLE")],
  abweichungen: { [`mu|${tag(30)}`]: "N" },   // Altbestand: bleibt unberührt
  nachrichten: [], anfragen: [], abwesenheiten: [], bestaetigungen: [] }] });
const SITZ = { SV: { rolle: "subplaner", person: "s1", betrieb: 0 }, PL: { rolle: "planer", person: "p1", betrieb: 0 },
  LT: { rolle: "leitung", person: "l1", betrieb: 0 } };
const schreiben = (r, aendern, g = bestand()) => {
  const s = JSON.parse(JSON.stringify(bestandFuerRolle(g, SITZ[r])));
  aendern(s.mandanten[0]);
  return zusammenfuehren(g, s, SITZ[r]);
};

describe("der Server sperrt, was die Schutzprüfung sperrt (B2)", () => {
  for (const r of ["PL", "LT", "SV"]) {
    it(`${r}: Mutterschutz nachts, Jugendliche nachts, nach Austritt — abgewiesen`, () => {
      for (const [k, d] of [[`mu|${werktag}`, "N"], [`mu|${sonntag}`, "F"], [`ju|${werktag}`, "N"], [`weg|${tag(5)}`, "F"]]) {
        const e = schreiben(r, (m) => { m.abweichungen[k] = d; });
        expect(e && e.verweigert, `${r} ${k}`).toMatch(/nicht möglich/);
      }
    });
    it(`${r}: zulässige Einteilungen gehen durch, der Altbestand bleibt`, () => {
      const e = schreiben(r, (m) => { m.abweichungen[`mu|${werktag}`] = "F"; m.abweichungen[`ok|${werktag}`] = "N"; });
      expect(e && !e.verweigert, `${r}: ${e && e.verweigert}`).toBe(true);
      expect(e.mandanten[0].abweichungen[`mu|${tag(30)}`]).toBe("N");
    });
  }
  it("die Meldung nennt kein Merkmal und kein Gesetz", () => {
    const e = schreiben("SV", (m) => { m.abweichungen[`mu|${werktag}`] = "N"; });
    expect(e.verweigert).not.toMatch(/MuSchG|Mutterschutz|JArbSchG|schwanger|Jugend/);
  });
  it("eine Bestätigung mit nur warnenden Befunden hilft nicht", () => {
    const e = schreiben("PL", (m) => {
      m.bestaetigungen = [{ id: "b-x", personId: "mu", datum: werktag, dienstId: "N", aktion: "einsprung", stufe: "achtung",
        gelesen: true, befunde: [{ regel: "verfuegbarkeit", stufe: "achtung" }] }];
    });
    expect(e.verweigert).toMatch(/sperrender Befund/);
  });
});

describe("FC-FIX-REQ042: addDays/dow ohne Cache-Poisoning bei ungültigen Daten", () => {
  it("ungültige Daten vergiften AUS_SPEICHER nicht und liefern Fallback-Parität zu Date.UTC", () => {
    const refAdd = (s, n) => new Date(tagUTC(s) + n * 86400000).toISOString().slice(0, 10);
    const refDow = (s) => (new Date(tagUTC(s)).getUTCDay() + 6) % 7;

    /* Zuerst ungültige Kalendertage durch dow() und addDays() jagen */
    for (const u of ["2026-02-29", "2026-04-31", "2100-02-29", "1900-02-29"]) {
      expect(dow(u), `dow(${u})`).toBe(refDow(u));
      expect(addDays(u, 0), `addDays(${u}, 0)`).toBe(refAdd(u, 0));
      expect(addDays(u, 1), `addDays(${u}, 1)`).toBe(refAdd(u, 1));
    }

    /* Danach müssen reguläre Monats- und Schaltjahrgrenzen exakt stimmen */
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(addDays("2026-04-30", 1)).toBe("2026-05-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2000-02-28", 1)).toBe("2000-02-29");
    expect(addDays("1900-02-28", 1)).toBe("1900-03-01");
    expect(addDays("2100-02-28", 1)).toBe("2100-03-01");
    expect(addDays("2026-02-29", 0)).toBe("2026-03-01");
    expect(addDays("2026-04-31", 0)).toBe("2026-05-01");
    expect(addDays("2100-02-29", 0)).toBe("2100-03-01");
  });

  it("geteilter Dienst: zweiter Abschnitt zählt in den Nachtfenstern für MuSchG und JArbSchG", () => {
    const spaetGeteilt = { start: "07:00", ende: "11:00", zweiterAbschnitt: { start: "19:30", ende: "23:30" } };
    const abendGeteilt = { start: "07:00", ende: "11:00", zweiterAbschnitt: { start: "17:00", ende: "21:30" } };
    const tagGeteilt = { start: "08:00", ende: "11:00", zweiterAbschnitt: { start: "14:00", ende: "19:00" } };
    const fruehFolgetag = { start: "08:00", ende: "11:00", zweiterAbschnitt: { start: "04:00", ende: "06:00" } };

    expect(imNachtfenster20bis6(spaetGeteilt)).toBe(true);
    expect(imNachtfenster22bis6(spaetGeteilt)).toBe(true);
    expect(imNachtfenster23bis6(spaetGeteilt)).toBe(true);

    expect(imNachtfenster20bis6(abendGeteilt)).toBe(true);
    expect(imNachtfenster22bis6(abendGeteilt)).toBe(false);
    expect(imNachtfenster23bis6(abendGeteilt)).toBe(false);

    expect(imNachtfenster20bis6(tagGeteilt)).toBe(false);
    expect(imNachtfenster22bis6(tagGeteilt)).toBe(false);
    expect(imNachtfenster23bis6(tagGeteilt)).toBe(false);

    expect(imNachtfenster20bis6(fruehFolgetag)).toBe(true);
    expect(imNachtfenster22bis6(fruehFolgetag)).toBe(true);
    expect(imNachtfenster23bis6(fruehFolgetag)).toBe(true);

    // Rohdaten-Weg (MuSchG § 5 / JArbSchG § 14) und neutraler Einsatzregel-Weg sperren beide
    const schwanger = { mutterschutz: true };
    const einw = { mutterschutz: true, mutterschutzEinwilligungen: [{ art: "nacht", ab: "2026-01-01", bis: "2026-12-31", genehmigung: true }] };
    const jugend16 = { geburtstag: "2010-01-01" };
    const neutral = { planungsregeln: [{ regel: "nachtAb23NichtZulaessig", hart: true }] };

    expect(schutzEinsatz(schwanger, spaetGeteilt, "2026-06-10").some((b) => b.regel === "MuSchG § 5" && b.sperrt)).toBe(true);
    expect(schutzEinsatz(einw, abendGeteilt, "2026-06-10").some((b) => b.regel === "MuSchG § 5 Abs. 2" && b.hinweis && !b.sperrt)).toBe(true);
    expect(schutzEinsatz(einw, spaetGeteilt, "2026-06-10").some((b) => b.regel === "MuSchG § 5" && b.sperrt)).toBe(true);
    expect(schutzEinsatz(jugend16, spaetGeteilt, "2026-06-10").some((b) => b.regel === "JArbSchG § 14" && b.sperrt)).toBe(true);
    expect(schutzEinsatz(jugend16, tagGeteilt, "2026-06-10").some((b) => b.regel.startsWith("JArbSchG § 14"))).toBe(false);
    expect(schutzEinsatz(neutral, spaetGeteilt, "2026-06-10").some((b) => b.regel === "nachtNichtZulaessig" && b.sperrt)).toBe(true);
  });
});
