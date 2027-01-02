/* ==========================================================================
   DATENSCHUTZ DER SCHUTZMERKMALE

   Schwangerschaft (Mutterschutz) und Schwerbehinderung sind Gesundheits-
   angaben nach Artikel 9 DSGVO. Sie gehören in die Planung der Leitung, nicht
   zu Kolleginnen, und nicht erkennbar in das Protokoll des Betriebsrats.

   WP-11: Kette A brachte diese Prüfung mit eigener Neutralisierung in
   rechte.mjs (bestaetigungFuerBetriebsrat, SCHUTZ_NEUTRAL). Maßgeblich sind
   die Positivkataloge von Kette B (server/lib/sicht.mjs), und die sind an
   drei Stellen strenger — die Erwartungen folgen ihnen, keine wurde gelockert:
   - Die eigene Person bekommt die Rohfelder mutterschutz/schwerbehindert
     nicht über GET /api/bestand (EIGENE_PERSON: „keine Ansicht der Person
     braucht sie"); Auskunft nach Art. 15 DSGVO läuft über die Vollausgabe.
   - Die Schichtverantwortung bekommt keine Rohfelder, nur neutrale
     Einsatzregeln (planungsregeln, Commit S1).
   - Der Betriebsrat bekommt das Bestätigungsprotokoll nur als Zählwerte je
     Monat, Regel und Stufe (Nachprüfung WP-10, M1-Rest); jede Schutzregel,
     auch der Jugendarbeitsschutz, heißt dort „schutz", ohne Gesetz, ohne
     Text, ohne Freitext.

   Aufruf: npm run pruefung:schutzdaten
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { bestaetigungenBetriebsrat, SCHUTZ_NEUTRAL } from "../server/lib/sicht.mjs";

const person = (id, extra = {}) => ({ id, vorname: "V" + id, nachname: "N" + id, bereich: "e1",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const bestand = (extra = {}) => ({
  mandanten: [{
    name: "Betrieb", einheiten: [{ id: "e1" }],
    personen: [
      person("p1", { mutterschutz: true, geburtstag: "1995-05-05" }),
      person("p2", { schwerbehindert: true, geburtstag: "1980-01-01" }),
      person("p3", {}),
      person("pl", { rolle: "planer" }),
      person("sv", { rolle: "subplaner" }),
    ],
    abwesenheiten: [], bestaetigungen: [], ...extra,
  }],
});
const sicht = (rolle, ich, b = bestand()) => bestandFuerRolle(b, { rolle, person: ich, betrieb: 0 }).mandanten[0];
const nach = (m, id) => m.personen.find((p) => p.id === id);

describe("Mutterschutz und Schwerbehinderung bei fremden Personen", () => {
  it("Mitarbeiter sehen sie bei Kolleginnen nicht", () => {
    const m = sicht("mitarbeiter", "p3");
    expect(nach(m, "p1")).not.toHaveProperty("mutterschutz");
    expect(nach(m, "p2")).not.toHaveProperty("schwerbehindert");
    expect(nach(m, "p1").nachname).toBe("Np1");
  });
  it("die eigene Person bekommt die Rohfelder nicht über die Planungsansicht (Kette B, EIGENE_PERSON)", () => {
    expect(nach(sicht("mitarbeiter", "p1"), "p1")).not.toHaveProperty("mutterschutz");
    expect(nach(sicht("mitarbeiter", "p2"), "p2")).not.toHaveProperty("schwerbehindert");
    // … und erst recht nicht den der anderen
    expect(nach(sicht("mitarbeiter", "p1"), "p2")).not.toHaveProperty("schwerbehindert");
  });
  it("der Betriebsrat sieht sie bei niemandem", () => {
    /* W186 (F32): ohne Person nur mit ausdrücklich betriebsweiter Einräumung („ALLE“) der ganze Betrieb — sonst stünden p1/p2
       gar nicht in der Antwort, und der Test prüfte nichts mehr. */
    const m = bestandFuerRolle(bestand(), { rolle: "betriebsrat", person: null, betrieb: 0, einheit: "ALLE" }).mandanten[0];
    expect(nach(m, "p1")).not.toHaveProperty("mutterschutz");
    expect(nach(m, "p2")).not.toHaveProperty("schwerbehindert");
  });
  it("Leitung und Planung sehen sie; die Schichtverantwortung nur als neutrale Einsatzregel", () => {
    for (const rolle of ["leitung", "planer"]) {
      const m = sicht(rolle, "pl");
      expect(nach(m, "p1").mutterschutz, rolle).toBe(true);
      expect(nach(m, "p2").schwerbehindert, rolle).toBe(true);
    }
    const sv = sicht("subplaner", "sv");
    expect(nach(sv, "p1")).not.toHaveProperty("mutterschutz");
    expect(nach(sv, "p2")).not.toHaveProperty("schwerbehindert");
    expect(nach(sv, "p1").planungsregeln.map((r) => r.regel)).toContain("nachtNichtZulaessig");
    expect(nach(sv, "p2").planungsregeln.map((r) => r.regel)).toContain("ueber8hNurAbsprache");
    expect(JSON.stringify(sv)).not.toMatch(/MuSchG|SGB IX|Mutterschutz|Schwerbehind/);
  });
  it("die Quelldaten werden nicht verändert", () => {
    const b = bestand();
    sicht("mitarbeiter", "p3", b);
    expect(b.mandanten[0].personen[0].mutterschutz).toBe(true);
  });
});

describe("Bestätigtes Protokoll für den Betriebsrat", () => {
  /* W211 (G1): ohne Betrieb und Tag zählt der Zähler nicht (fail-closed); die Zählformate hier laufen für einen abgeschlossenen Monat mit abgelaufener Frist. */
  const GESCHLOSSEN = { betrieb: { einstellungen: {}, monatsabschluss: { "2026-11": { abgeschlossen: true, verlauf: [{ art: "abschluss" }] } } }, laufenderTag: "2026-12-20" };
  afterEach(() => { vi.useRealTimers(); });
  const eintrag = (befunde, extra = {}) => ({
    id: "b1", personId: "p1", datum: "2026-11-12", dienstId: "N", aktion: "einsprung", stufe: "recht",
    befunde, regelIds: [], grundArt: "dringend", grund: "Frau P1 ist schwanger, deshalb", ohneGrund: false,
    gelesen: true, durch: "Sandra", durchId: "s1", rolle: "subplaner", ...extra });
  /* Altbestand mit Wortlaut (vor dem Befundkatalog) und neue Einträge mit Kennung. */
  const muschg = { stufe: "recht", text: "Nachtarbeit zwischen 20 und 6 Uhr nur mit Einwilligung und behördlicher Genehmigung.", quelle: "MuSchG § 5" };
  const sgb = { stufe: "achtung", text: "Schwerbehinderte Menschen sind auf Verlangen von Mehrarbeit über acht Stunden freizustellen.", quelle: "SGB IX § 207" };
  const jug = { stufe: "recht", text: "Jugendliche dürfen nicht zwischen 20 und 6 Uhr beschäftigt werden.", quelle: "JArbSchG § 14" };
  const ruhe = { regel: "ruhezeitBetrieb", stufe: "achtung" };
  const VERRAT = ["MuSchG", "MUSCHG", "Mutterschutz", "schwanger", "Nachtarbeit", "SGB IX", "SGBIX", "Schwerbehind",
    "JArbSchG", "Jugend", "Sandra", "subplaner", "einsprung", "p1", "b1"];
  const sauber = (x) => { const t = JSON.stringify(x); for (const v of VERRAT) expect(t, v).not.toContain(v); };

  it("MuSchG wird neutral: keine Regel, keine Fundstelle, kein Text, kein Freitext, keine Person", () => {
    const b = bestaetigungenBetriebsrat([eintrag([muschg], { regelIds: ["MUSCHG-05"] })], GESCHLOSSEN);
    expect(b).toEqual([{ monat: "2026-11", regel: SCHUTZ_NEUTRAL, stufe: "recht", anzahl: "<5" }]);   // k = 5 seit 2026-11-29 (Betreiberentscheidung P1), vorher 3
    sauber(b);
  });
  it("SGB IX wird neutral", () => {
    const b = bestaetigungenBetriebsrat([eintrag([sgb], { regelIds: ["SGBIX-207-01"], stufe: "achtung", grund: "" })], GESCHLOSSEN);
    expect(b).toEqual([{ monat: "2026-11", regel: SCHUTZ_NEUTRAL, stufe: "achtung", anzahl: "<5" }]);   // k = 5 seit 2026-11-29 (Betreiberentscheidung P1), vorher 3
    sauber(b);
  });
  it("erhalten bleiben nur Monat, Regel, Stufe und die Anzahl; Tag, Dienst, Aktion, Zeit und Rolle fehlen", () => {
    const b = bestaetigungenBetriebsrat([eintrag([muschg], { zeit: "2026-11-12T08:00:00Z" })], GESCHLOSSEN);
    expect(Object.keys(b[0]).sort()).toEqual(["anzahl", "monat", "regel", "stufe"]);
  });
  it("in einem Eintrag mit mehreren Befunden wird nur der sensible neutralisiert", () => {
    const b = bestaetigungenBetriebsrat([eintrag([ruhe, muschg])], GESCHLOSSEN);
    expect(b.map((x) => x.regel)).toEqual(["ruhezeitBetrieb", SCHUTZ_NEUTRAL].sort());
    sauber(b);
  });
  it("auch der Jugendarbeitsschutz heißt nur „schutz“ (Kette B: Alter ist ein Schutzmerkmal, Commit S1)", () => {
    const b = bestaetigungenBetriebsrat([eintrag([ruhe, jug], { regelIds: ["AZ-RUHE-01", "JARBSCHG-14"], grund: "Engpass" })], GESCHLOSSEN);
    expect(b.map((x) => x.regel).sort()).toEqual(["ruhezeitBetrieb", SCHUTZ_NEUTRAL].sort());
    expect(JSON.stringify(b)).not.toContain("Engpass");                    // kein Freitext
    sauber(b);
  });
  it("auch ältere Einträge ohne regelIds werden an der Quelle erkannt", () => {
    const b = bestaetigungenBetriebsrat([{ ...eintrag([muschg]), regelIds: undefined }], GESCHLOSSEN);
    expect(b[0].regel).toBe(SCHUTZ_NEUTRAL);
  });
  it("zwei sensible Regeln in einem Eintrag zählen einmal als „schutz“", () => {
    const b = bestaetigungenBetriebsrat([eintrag([muschg, sgb], { regelIds: ["MUSCHG-05", "SGBIX-207-01", "AZ-RUHE-01"] })], GESCHLOSSEN);
    expect(b.filter((x) => x.regel === SCHUTZ_NEUTRAL)).toHaveLength(1);
  });
  /* k = 5 seit 2026-11-29 (Betreiberentscheidung P1), vorher 3. */
  const n = (k, ctx) => bestaetigungenBetriebsrat(Array.from({ length: k }, (_, i) => eintrag([ruhe], { id: `x${i}`, stufe: "achtung" })), ctx ? { ...GESCHLOSSEN, betrieb: { ...GESCHLOSSEN.betrieb, ...ctx.betrieb, einstellungen: { ...ctx.betrieb.einstellungen } , monatsabschluss: GESCHLOSSEN.betrieb.monatsabschluss } } : GESCHLOSSEN);
  it("ab fünf Bestätigungen steht die Zahl, darunter „<5“", () => {
    expect(n(4)).toEqual([{ monat: "2026-11", regel: "ruhezeitBetrieb", stufe: "achtung", anzahl: "<5" }]);
    expect(n(5)).toEqual([{ monat: "2026-11", regel: "ruhezeitBetrieb", stufe: "achtung", anzahl: 5 }]);
    expect(n(3)[0].anzahl).toBe("<5");                                     // die frühere Grenze 3 reicht nicht mehr
  });
  it("ein Betrieb kann die Mindestgruppe erhöhen (kleingruppeK 7: 6 ergibt „<7“, 7 die Zahl), nie unter 5 senken", () => {
    const sieben = { betrieb: { einstellungen: { kleingruppeK: 7 } } };
    expect(n(6, sieben)[0].anzahl).toBe("<7");
    expect(n(7, sieben)[0].anzahl).toBe(7);
    expect(n(4, { betrieb: { einstellungen: { kleingruppeK: 3 } } })[0].anzahl).toBe("<5");
  });

  it("Rollenschnitt über die Antwort des Servers: Betriebsrat Zählwerte, Planung detailliert, Beschäftigte ohne Protokoll", () => {
    const e = eintrag([muschg], { regelIds: ["MUSCHG-05"] });
    const b = bestand({ bestaetigungen: [e] });
    /* W211 (N-09 b/c, Betreiberentscheidung 06.12.2026): Der Betriebsrat bekommt Zähler nur für abschließende Monate (abgeschlossen,
       Nachbestätigungsfrist vorbei) — vorher live, mit Differenzlücke. Dieser Test pinnt weiter das Zählformat; der Monat ist dafür
       abgeschlossen und die Uhr steht nach der Frist. Ohne Abschluss: keine Zeile (pruefungen/w211-bestaetigungszaehler.test.js). */
    vi.useFakeTimers({ now: new Date("2026-12-20T10:00:00Z"), toFake: ["Date"] });
    expect(sicht("betriebsrat", null, b).bestaetigungen).toEqual([]);
    b.mandanten[0].monatsabschluss = { "2026-11": { abgeschlossen: true, am: "2026-12-01T08:00:00.000Z", verlauf: [{ art: "abschluss" }] } };
    const br = sicht("betriebsrat", null, b).bestaetigungen;
    expect(br).toEqual([{ monat: "2026-11", regel: SCHUTZ_NEUTRAL, stufe: "recht", anzahl: "<5" }]);   // k = 5 seit 2026-11-29 (Betreiberentscheidung P1), vorher 3
    for (const rolle of ["leitung", "planer"]) {
      const plan = sicht(rolle, "pl", b).bestaetigungen[0];
      expect(plan.befunde[0].quelle, rolle).toBe("MuSchG § 5");
      expect(plan.regelIds, rolle).toEqual(["MUSCHG-05"]);
      expect(plan.personId, rolle).toBe("p1");
    }
    expect(sicht("mitarbeiter", "p3", b).bestaetigungen || []).toEqual([]);
    expect(b.mandanten[0].bestaetigungen[0].befunde[0].quelle).toBe("MuSchG § 5");  // Quelle unverändert
  });
});
