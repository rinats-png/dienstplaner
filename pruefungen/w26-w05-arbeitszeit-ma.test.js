/* ==========================================================================
   W26-W05 (Arbeitszeit & Mitarbeiterverwaltung): 05.01, 07.03, 22.02, PB-32, PB-33.

   Schwerpunkte:
     - PB-33: JArbSchG § 13 (12 h ununterbrochene Freizeit nach Schichtende für
       Jugendliche) wird vom Server unter CENTRIC_JARBSCHG13_HINWEIS geprüft und
       erscheint in src/ansichten/pruefung.jsx explizit in der Regelaufzählung
       (nur wenn jugendfreizeitAn() aktiv ist — kein Fehlversprechen bei AUS).
     - PB-32: Überstunden/Mehrarbeit/Lohnart 1200 (Startwert, Validierung,
       startwert-Schutz, Zuwachs-Schalter, datevSaetze/lohnausgabeText/Editor).
     - 07.03: Betriebsmittel je Person & Bestand (Positivliste, Sichtschutz, UI).
     - 22.02: Verfügbarkeit & Einsatz-Nachweise (Validierung, Vier-Augen, Mounts).
   Alle Daten synthetisch.
   ========================================================================== */
// zeit-ok: feste Testtage.
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { demobestand, pruefen, datevSaetze, mehrarbeitNr, mehrarbeitForm, mehrarbeitText, lohnausgabeText } from "../src/lib/fachlogik.js";
import { Pruefung } from "../src/ansichten/pruefung.jsx";
import { LohnartenEditor } from "../src/komponenten/lohnvorbereitung.jsx";
import { lohnSchalterSetzen } from "../src/lib/lohn-schalter.js";
import { jugendfreizeitAn, jugendfreizeitSetzen, JUGEND_FREIZEIT_STUNDEN } from "../server/lib/jarbschg13.mjs";
import { abs2PersonAusgeschlossen } from "../server/lib/ruhezeit-ausnahme.mjs";
import * as LA from "../server/lib/lohnarten.mjs";
import { LOHNARTEN_STD } from "../server/lib/lohnrechnung.mjs";
import { BETRIEBSMITTEL_FELDER_SICHT, betriebsmittelSicht, betriebsmittelGekuerzt, betriebSicht } from "../server/lib/sicht.mjs";
import { nachweisErfassen, nachweisEntscheiden } from "../server/lib/einsatz-nachweis.mjs";

const lies = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
const vollLohnarten = (ueber = {}) => Object.fromEntries(
  Object.entries(LOHNARTEN_STD).map(([k, v]) => [
    k,
    { nr: v.nr, text: v.text, quelle: "Lohnartenschlüssel Testbetrieb", ...(ueber[k] || {}) },
  ]),
);
const aktNoop = new Proxy({}, { get: () => () => undefined });
const textAusHtml = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

function jugendBetrieb(start, geburtstag = "2010-06-01") {
  const m = structuredClone(demobestand().mandanten[0]);
  m.dienstarten.push(
    { ...m.dienstarten[0], id: "J1", name: "Jugend lang", kurz: "J1", start: "08:00", ende: "18:30", pause: 60 },
    { ...m.dienstarten[0], id: "J2", name: "Jugend früh", kurz: "J2", start, ende: "12:00", pause: 30 },
  );
  const p = m.personen[1];
  p.geburtstag = geburtstag;
  for (const d of ["2026-12-05", "2026-12-06", "2026-12-09"]) m.abweichungen[`${p.id}|${d}`] = "-";
  m.abweichungen[`${p.id}|2026-12-07`] = "J1";
  m.abweichungen[`${p.id}|2026-12-08`] = "J2";
  return { m, p };
}

function sitzVon(m, rolle = "leitung") {
  const person = m.personen.find((p) => p.rolle === rolle) || { ...m.personen[0], rolle };
  return { rolle: "kunde", db: { mandanten: [m], session: { mandantId: m.id, personId: person.id, rolle } }, mandant: m, person };
}

const ALT_J13 = process.env.CENTRIC_JARBSCHG13_HINWEIS;
afterEach(() => {
  if (ALT_J13 === undefined) delete process.env.CENTRIC_JARBSCHG13_HINWEIS;
  else process.env.CENTRIC_JARBSCHG13_HINWEIS = ALT_J13;
  jugendfreizeitSetzen(undefined);
  lohnSchalterSetzen(undefined);
});

describe("W26-W05 Arbeitszeit & Mitarbeiterverwaltung", () => {
  it("PB-33 JArbSchG § 13: Serverprüfung, Schalter-Handlauf & sichtbare Regelaufzählung in Prüfung", () => {
    expect(JUGEND_FREIZEIT_STUNDEN).toBe(12);
    expect(jugendfreizeitAn(null)).toBe(false);
    expect(jugendfreizeitAn({ CENTRIC_JARBSCHG13_HINWEIS: "true" })).toBe(true);
    expect(abs2PersonAusgeschlossen({ geburtsdatum: "2010-06-01" }, "2026-12-08")).toMatch(/§ 13 JArbSchG/);

    // Seit E7.2 (2026-12-31): auch ohne Schalter (jugendfreizeitSetzen(false)) harte 12-h-Sperre und sichtbare §-13-Regel
    process.env.CENTRIC_JARBSCHG13_HINWEIS = "true";
    jugendfreizeitSetzen(false);
    const aus = jugendBetrieb("06:00");
    const sperreAus = pruefen(aus.m, "2026-12-07", "2026-12-08").filter((b) => b.personId === aus.p.id && String(b.ref).includes("jarbschg13"));
    expect(sperreAus).toHaveLength(1);
    expect(sperreAus[0]).toMatchObject({ art: "ruhezeit", schwere: "danger" });
    const htmlAus = textAusHtml(renderToStaticMarkup(h(Pruefung, { sitz: sitzVon(aus.m), ym: "2026-12", oeffneTag: () => {}, akt: aktNoop })));
    expect(htmlAus).toContain("JArbSchG § 13");
    expect(htmlAus).toContain("12 h ununterbrochene Freizeit nach Schichtende");

    // Eingeschaltet: identisches Verhalten (harte Sperre)
    jugendfreizeitSetzen(true);
    const an = jugendBetrieb("06:00");
    const hinweise = pruefen(an.m, "2026-12-07", "2026-12-08").filter((b) => b.personId === an.p.id && String(b.ref).includes("jarbschg13"));
    expect(hinweise).toHaveLength(1);
    expect(hinweise[0]).toMatchObject({ art: "ruhezeit", schwere: "danger" });
    expect(hinweise[0].titel).toContain("§ 13 JArbSchG");

    const htmlAn = textAusHtml(renderToStaticMarkup(h(Pruefung, { sitz: sitzVon(an.m), ym: "2026-12", oeffneTag: () => {}, akt: aktNoop })));
    expect(htmlAn).toContain("JArbSchG § 13");
    expect(htmlAn).toContain("12 h ununterbrochene Freizeit nach Schichtende");

    // Unter 11 h greift genau ein harter Ruhezeit-Verstoß (kein doppelter Befund)
    const kurz = jugendBetrieb("05:00");
    const bKurz = pruefen(kurz.m, "2026-12-07", "2026-12-08").filter((b) => b.personId === kurz.p.id && b.art === "ruhezeit");
    expect(bKurz).toHaveLength(1);
    expect(bKurz[0].schwere).toBe("danger");

    // Server -> Client Handlauf
    expect(lies("server/funktionen/daten.mjs")).toMatch(/\.\.\.\(jugendfreizeitAn\(\) \? \{ jugendFreizeitHinweis: true \} : \{\}\)/);
    expect(lies("src/speicher.js")).toContain("jugendfreizeitSetzen(daten.jugendFreizeitHinweis === true);");
  });

  it("PB-32 Lohnart 1200 (Mehrarbeit): Startwert, Zuwachs-Schalter, datevSaetze/Text & Editor-Verdrahtung", () => {
    const jetzt = new Date("2026-12-20T10:00:00.000Z");
    const wer = { personId: "p-leit", name: "Lea Leitung", rolle: "leitung" };
    const start = LA.lohnartenWirksam({});
    expect(start.mehrarbeit).toMatchObject({ nr: "1200", startwert: true });

    // Ohne Schalter: zuwachs abgelehnt; Client kann startwert nicht fälschen
    expect(LA.lohnartenSetzen({ id: "m1" }, { lohnarten: vollLohnarten({ mehrarbeit: { form: "zuwachs" } }) }, wer, jetzt).status).toBe(422);
    const spoof = LA.lohnartenSetzen({ id: "m1" }, { lohnarten: vollLohnarten({ grund: { startwert: true } }) }, wer, jetzt);
    expect(spoof.mandant.lohnarten.grund.startwert).toBeUndefined();

    // Mit Schalter: zuwachs speicherbar; mehrarbeitFormDunkel entfernt nur in der Rechnungskopie
    const zw = LA.lohnartenSetzen(spoof.mandant, { lohnarten: vollLohnarten({ mehrarbeit: { form: "zuwachs" } }) }, wer, jetzt, { mehrarbeitWahl: true });
    expect(zw.mandant.lohnarten.mehrarbeit).toMatchObject({ nr: "1200", form: "zuwachs" });
    expect(LA.mehrarbeitFormDunkel(zw.mandant).lohnarten.mehrarbeit.form).toBeUndefined();
    expect(zw.mandant.lohnarten.mehrarbeit.form).toBe("zuwachs");

    // FE-Rechnung & Texte für Lohnart 1200
    const m = structuredClone(demobestand().mandanten[0]);
    m.lohnarten = zw.mandant.lohnarten;
    const ym = "2026-10";
    m.personen = [m.personen[0]];
    m.personen[0].stundenuebertrag = 25;
    expect(mehrarbeitNr(m, ym)).toBe("1200");
    lohnSchalterSetzen({ lohnartenEditor: true });
    expect(mehrarbeitForm(m, ym)).toBe("kontostand");
    expect(mehrarbeitText(m, ym)).toContain("Stand des Stundenkontos");
    const htmlOffRaw = renderToStaticMarkup(h(LohnartenEditor, { m, akt: aktNoop, darf: true }));
    expect(htmlOffRaw).not.toContain("Mehrarbeit: Form");
    const htmlOff = textAusHtml(htmlOffRaw);
    expect(htmlOff).toContain("Lohnart 1200");
    expect(htmlOff).toContain("der Kontostand zum Monatsende");

    lohnSchalterSetzen({ lohnartenEditor: true, mehrarbeitWahl: true });
    expect(mehrarbeitForm(m, ym)).toBe("zuwachs");
    expect(mehrarbeitText(m, ym)).toContain("Zuwachs des Stundenkontos");
    const saetze = datevSaetze(m, ym);
    expect(Array.isArray(saetze)).toBe(true);
    expect(lohnausgabeText(m, ym)).toContain("Lohnausgabe");
    const htmlOnRaw = renderToStaticMarkup(h(LohnartenEditor, { m, akt: aktNoop, darf: true }));
    expect(htmlOnRaw).toContain('aria-label="Mehrarbeit: Form"');
    const htmlOn = textAusHtml(htmlOnRaw);
    expect(htmlOn).toContain("Lohnart 1200 (Mehrarbeit) ausgeben als");
    expect(htmlOn).toContain("Zuwachs im Monat");
    expect(htmlOn).toContain("der Zuwachs des Kontos im Monat");

    // FE/BE-Verdrahtung
    const datenJs = lies("server/funktionen/daten.mjs");
    expect(datenJs).toContain('pfad === "lohnarten" && req.method === "POST"');
    expect(datenJs).toContain("mehrarbeitWahlAn() ? m0 : mehrarbeitFormDunkel(m0)");
    expect(lies("src/speicher.js")).toContain('fetch("/api/lohnarten"');
    expect(lies("src/speicher.js")).toContain("lohnSchalterSetzen(daten.lohn)");
    expect(lies("src/ansichten/lohnausgabe.jsx")).toContain("<LohnartenEditor");
  });

  it("07.03 Betriebsmittel: Positivliste, Rollensicht, Rückschreibschutz & FE-Aktionen", () => {
    expect([...BETRIEBSMITTEL_FELDER_SICHT]).toEqual(["id", "art", "name", "kennung", "personId", "seit"]);
    const m = {
      id: "m1",
      einheiten: [{ id: "e1", name: "Bereich 1" }],
      personen: [
        { id: "p-a", rolle: "mitarbeiter", bereich: "e1", eintritt: "2020-01-01" },
        { id: "p-br", rolle: "betriebsrat", bereich: "e1", eintritt: "2020-01-01" },
      ],
      betriebsmittel: [
        { id: "bm-1", art: "schluessel", name: "Tor A", kennung: "S-1", personId: "p-a", seit: "2026-01-01", notiz: "INTERN" },
        { id: "bm-2", art: "anlage", name: "Linie 1", kennung: "L-1", mindestBesetzung: 2 },
      ],
    };
    expect(betriebsmittelSicht(m.betriebsmittel[0])).toEqual({
      id: "bm-1", art: "schluessel", name: "Tor A", kennung: "S-1", personId: "p-a", seit: "2026-01-01",
    });
    const gek = betriebsmittelGekuerzt(m.betriebsmittel, [
      { id: "bm-2", art: "anlage", name: "Linie 1", kennung: "L-1", mindestBesetzung: 99 },
      { id: "bm-1", art: "schluessel", name: "Tor A Neu", kennung: "S-1", personId: "p-a", seit: "2026-01-01", notiz: "FREMDFELD" },
    ]);
    expect(gek[0]).toBe(m.betriebsmittel[1]);
    expect(gek[1].notiz).toBeUndefined();

    const ma = betriebSicht(m, { rolle: "mitarbeiter", person: "p-a" });
    expect(JSON.stringify(ma.betriebsmittel)).not.toContain("INTERN");
    expect(betriebSicht(m, { rolle: "betriebsrat", person: "p-br" }).betriebsmittel || []).toEqual([]);
    expect(lies("src/app/aktionen/branchen.js")).toContain("neuesMittel");
    expect(lies("src/app/aktionen/branchen.js")).toContain("setzeMittel");
    expect(lies("src/app/aktionen/branchen.js")).toContain("loescheMittel");
    expect(lies("src/App.jsx")).toContain("import { Betriebsmittel } from \"./ansichten/betriebsmittel.jsx\";");
  });

  it("22.02 Verfügbarkeit & Einsatz-Nachweise: Validierung, Vier-Augen & FE/BE-Mounts", () => {
    const m = {
      id: "m1",
      personen: [
        { id: "p-ma", vorname: "Mia", nachname: "Muster", rolle: "mitarbeiter", status: "aktiv", eintritt: "2020-01-01" },
        { id: "p-l1", vorname: "Lea", nachname: "Leitung", rolle: "leitung", status: "aktiv", eintritt: "2020-01-01" },
      ],
      monatsabschluss: {},
    };
    const jetzt = new Date("2026-12-20T12:00:00.000Z");

    const zuKurz = nachweisErfassen([], m, {
      wer: "p-ma",
      leitung: false,
      jetzt,
      id: "nw-0",
      rumpf: { person: "p-ma", beginn: "2026-12-19T06:00", ende: "2026-12-19T15:00", pauseMin: 30, anlass: "notlage", begruendung: "kurz" },
    });
    expect(zuKurz).toMatchObject({ ok: false, status: 422, code: "BEGRUENDUNG" });

    const erf = nachweisErfassen([], m, {
      wer: "p-ma",
      leitung: false,
      jetzt,
      id: "nw-1",
      rumpf: { person: "p-ma", beginn: "2026-12-19T06:00", ende: "2026-12-19T16:30", pauseMin: 30, anlass: "notlage", begruendung: "Einsatz wegen Ausfall verlaengert" },
    });
    expect(erf.ok).toBe(true);

    const selbstOhneHaken = nachweisEntscheiden(erf.liste, m, {
      wer: "p-l1",
      jetzt,
      gleich: (a, b) => a === b,
      rumpf: { id: "nw-1", entscheidung: "bestaetigen", begruendung: "Geprueft durch Leitung" },
    });
    // p-l1 hat nicht erfasst und ist nicht betroffen -> unabhängiger Entscheidungsweg
    expect(selbstOhneHaken.ok).toBe(true);
    expect(selbstOhneHaken.eintrag.status).toBe("bestaetigt");

    const nochmals = nachweisEntscheiden(selbstOhneHaken.liste, m, {
      wer: "p-l1",
      jetzt,
      gleich: (a, b) => a === b,
      rumpf: { id: "nw-1", entscheidung: "ablehnen", begruendung: "Zweiter Versuch" },
    });
    expect(nochmals).toMatchObject({ ok: false, status: 409, code: "ENTSCHIEDEN" });

    expect(lies("src/app/aktionen/zeiterfassung.js")).toContain("setzeVerfuegbarkeit");
    expect(lies("src/App.jsx")).toContain("import { Verfuegbarkeit } from \"./ansichten/verfuegbarkeit.jsx\";");
    expect(lies("server/lib/rechte.mjs")).toContain('"verfuegbarkeit"');
    expect(lies("src/speicher.js")).toContain("/api/einsatzauswertung");
    expect(lies("src/ansichten/personalakte.jsx")).toContain("<EinsatzAuswertungKarte");
    expect(lies("src/ansichten/personalakte.jsx")).toContain("<EinsatzNachweisKarte");
    expect(lies("src/ansichten/datenschutz.jsx")).toContain("<LoeschlaufNachweise");
  });
});
