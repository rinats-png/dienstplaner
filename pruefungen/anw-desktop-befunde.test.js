/* ==========================================================================
   Anwenderabnahme T03/T04, Desktop-Befunde (09.12.2026):
   künftiger Eintritt in der Personalliste und Bestätigung, Importvorschau mit
   Eintritt/Stunden/Funktion, Personalnummer im Zuschlagsexport, Fazit ohne
   Bedarf, leerer Eintritt, Planexport am Monatsplan, Zeilenpfeil, Zähler,
   Hinweis nach dem Selbststart ohne E-Mail.
   ========================================================================== */
// zeit-ok: „künftig“ ist ein Eintritt im Jahr 2099; geprüft wird nur Anwesenheit und Text, keine datumsabhängige Zahl.
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const DOWNLOADS = [];
vi.mock("../src/lib/download.js", async (original) => ({ ...(await original()),
  lade: (name, inhalt) => { DOWNLOADS.push({ name, inhalt: String(inhalt) }); return true; } }));

import { Personal } from "../src/ansichten/personal.jsx";
import { Tagesfazit } from "../src/ansichten/tagesfazit.jsx";
import { monatsLage } from "../src/lib/planhilfen.js";
import { besetzung } from "../src/lib/fachlogik.js";
import { aktionenAusgaben } from "../src/app/aktionen/ausgaben.js";
import { aktionenPlan } from "../src/app/aktionen/plan.js";
import { ImportDateiAnsicht } from "../src/ansichten/import-datei.jsx";
import { vorgabeWochenstunden, FUNKTION_VORGABE } from "../server/lib/import/personen.mjs";

const quelle = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const text = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const person = (id, nachname, mehr = {}) => ({ id, vorname: "Test", nachname, funktion: "", eintritt: "2020-01-01", austritt: null,
  wochenstunden: 40, urlaubsanspruch: 30, urlaubsuebertrag: 0, stundenuebertrag: 0, status: "aktiv", rolle: "mitarbeiter",
  bereich: "e1", qualifikationen: [], qualNachweise: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...mehr });
const betrieb = (personen, mindest = 1) => ({ id: "b1", name: "Haus", bundesland: "HE", einheitLabel: "Gruppe",
  dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", mindest: { mo_do: mindest, fr: mindest, sa: mindest, so: mindest } }],
  einheiten: [{ id: "e1", name: "Gruppe A", versatz: 0, versatzTage: 0, farbe: "#336699" }], personen,
  qualifikationen: [], einspruenge: [], zyklus: { tage: ["F"], wochen: 1 }, anker: "2026-01-05", abweichungen: {}, abwesenheiten: [],
  anfragen: [], erfassung: {}, einstellungen: { ruhezeit: 11, sollWochenstunden: 38.5 }, freigaben: {}, planstaende: {}, aenderungen: [], zuschlaege: [] });
const KUENFTIG = () => person("p_neu", "Spaeter", { eintritt: "2099-01-01", zugehoerigkeit: [{ ab: "2099-01-01", einheitId: "e1" }] });

describe("Personalliste (ANW-T03-2, T04-4, T03-7)", () => {
  const m = betrieb([person("a1", "Heute"), KUENFTIG(), person("a3", "Offen", { eintritt: null })]);
  const aus = () => renderToStaticMarkup(h(Personal, { sitz: { mandant: m, person: m.personen[0], rolle: "leitung", db: { mandanten: [m] } },
    ym: "2026-12", akt: {}, oeffnePerson() {} }));
  it("künftiger Eintritt steht in der Liste, mit Datum und Einheit", () => {
    const t = aus().replace(/<[^>]+>/g, " ");
    expect(t).toContain("Spaeter");
    expect(t).toContain("Eintritt am 01.01.2099");
  });
  it("Zähler: Angezeigte nie größer als die Gesamtzahl", () => {
    const q = quelle("../src/ansichten/personal.jsx");
    expect(q).toContain("const gelistetePersonen = useMemo(() => m.personen.filter(gelistet)");
    expect(q).toContain("`${zeilen.length} von ${gelistetePersonen.length} angezeigt`");
    expect(q).toContain("`${zeilen.length} von ${gefiltert.length} Treffern (${gelistetePersonen.length} im Bestand) angezeigt`");
    const leitungHtml = text(h(Personal, { sitz: { mandant: m, person: { ...m.personen[0], rolle: "leitung" }, rolle: "kunde", db: { mandanten: [m] } },
      ym: "2026-12", akt: {}, oeffnePerson() {} }));
    expect(leitungHtml).toContain("3 von 3 angezeigt");
  });
  it("Zeilenpfeil öffnet die Person", () => {
    expect(quelle("../src/ansichten/personal.jsx")).toMatch(/<td aria-hidden="true" onClick=\{\(\) => oeffnePerson\(p\.id\)\}/);
  });
  it("leerer Eintritt: Folge wird genannt, Datum nur durch ausdrücklichen Klick, Vorgabe bleibt leer", () => {
    const q = quelle("../src/ansichten/personal.jsx");
    expect(q).toContain("Ohne Eintritt wird die Person angelegt, aber noch nicht eingeplant.");
    expect(q).toContain("Heute als Eintritt eintragen");
    /* Entscheidung 2026-12-12 Nr. 2: Vorgabe des Anspruchs ist der Referenzwert des Betriebs (sonst 30), Eintritt bleibt leer. */
    expect(q).toContain('urlaubsanspruch: urlaubsReferenz(m), eintritt: "", rolle');
  });
});

describe("Bestätigung nach dem Anlegen", () => {
  const anlegen = (eintritt) => {
    const meldungen = []; let m = betrieb([person("a1", "Heute")]);
    const k = { ref: { current: { mandanten: [m], session: { mandantId: m.id } } }, ym: "2026-12", sitz: { mandant: m },
      mUpd: (fn) => { m = fn(m); }, melde: (t) => meldungen.push(t) };
    const akt = aktionenPlan(k);
    akt.neuePerson({ vorname: "Neu", nachname: "Person", einheitId: "e1", wochenstunden: 40, urlaubsanspruch: 30, eintritt, rolle: "mitarbeiter" });
    return { meldungen, m };
  };
  it("meldet Erfolg und die Folge für die Planung", () => {
    expect(anlegen("").meldungen).toEqual(["Neu Person wurde angelegt. Eintritt fehlt: noch nicht planbar."]);
    expect(anlegen("2099-01-01").meldungen).toEqual(["Neu Person wurde angelegt. Planbar ab 01.01.2099."]);
    expect(anlegen("2020-01-01").meldungen).toEqual(["Neu Person wurde angelegt."]);
    expect(anlegen("").m.personen.at(-1).eintritt).toBeNull();
  });
  it("ungültiges Datum: nur der Fehler, keine Erfolgsmeldung", () => {
    const r = anlegen("2026-02-31");
    expect(r.m.personen).toHaveLength(1);
    expect(r.meldungen.join(" ")).not.toContain("wurde angelegt");
  });
});

describe("Importvorschau (ANW-T03-3)", () => {
  it("zeigt Eintritt, Stunden und Funktion; Vorgaben sind gekennzeichnet", () => {
    const neu = [{ datensatz: 1, nachname: "A", vorname: "B", einheit: "E", eintrittAnzeige: "15.01.2027", wochenstunden: 38.5, funktion: "Pflegefachkraft" },
      { datensatz: 2, nachname: "C", vorname: "D", einheit: "E", eintrittAnzeige: "nicht angegeben", wochenstunden: 40, wochenstundenVorgabe: true,
        funktion: "Fachkraft", funktionVorgabe: true }];
    const t = text(h(ImportDateiAnsicht, { z: { schritt: "vorschau", vorschau: { neu }, datensaetze: [], bereit: true }, a: {}, onClose() {} }));
    expect(t).toContain("Eintritt: 15.01.2027 · Wochenstunden: 38,5 · Funktion: Pflegefachkraft");
    expect(t).toContain("Eintritt: nicht angegeben · Wochenstunden: 40 (Vorgabe des Betriebs) · Funktion: Fachkraft (Vorgabe)");
  });
  it("Vorschau und Übernahme rechnen dieselben Vorgaben", () => {
    expect(vorgabeWochenstunden(betrieb([]))).toBe(38.5);
    expect(vorgabeWochenstunden({})).toBe(40);
    expect(FUNKTION_VORGABE).toBe("Fachkraft");
    const s = quelle("../server/funktionen/import.mjs");
    expect(s).toContain("n.werte.funktion || FUNKTION_VORGABE");
    expect(s).toContain("n.werte.wochenstunden ?? vorgabeWochenstunden(mandant)");
  });
});

describe("Zuschlagsexport (ANW-T03-10)", () => {
  it("Spalte trägt die Personalnummer, ohne Nummer leer; nie die interne Kennung", () => {
    const m = betrieb([person("p_intern1", "Mit", { personalnummer: "SEED-1" }), person("p_intern2", "Ohne")]);
    const meldungen = [];
    aktionenAusgaben({ ref: { current: { mandanten: [m], session: { mandantId: "b1" } } }, ym: "2026-01",
      sitz: { mandant: m, person: { id: "p_leitung", rolle: "leitung" } },
      melde: (t) => meldungen.push(t), setAusgabe() {}, mUpd() {} }).exportZuschlaege("2026-01");
    const zeilen = DOWNLOADS.at(-1).inhalt.split("\n").map((z) => z.split(";"));
    expect(zeilen[1].slice(0, 3)).toEqual(["Mit", "Test", "SEED-1"]);
    expect(zeilen[2].slice(0, 3)).toEqual(["Ohne", "Test", ""]);
    expect(DOWNLOADS.at(-1).inhalt).not.toContain("p_intern");
    expect(meldungen.at(-1)).toContain("Ohne Personalnummer: 1 (Spalte bleibt leer).");
  });
});

describe("Tagesfazit (ANW-T04-2)", () => {
  const fazit = (m) => {
    const tage = ["2026-12-07", "2026-12-08"];
    return text(h(Tagesfazit, { lage: monatsLage(m, tage, Object.fromEntries(tage.map((d) => [d, besetzung(m, d)]))), onTag() {} }));
  };
  it("ohne festgelegten Bedarf nie „durchgehend besetzt“", () => {
    const t = fazit(betrieb([person("a1", "Heute")], 0));
    expect(t).toContain("Für diesen Monat ist kein Bedarf festgelegt.");
    expect(t).not.toContain("durchgehend besetzt");
    const ohne = betrieb([person("a1", "Heute")]); delete ohne.dienstarten[0].mindest;
    expect(fazit(ohne)).toContain("kein Bedarf festgelegt");
  });
  it("teils offen: keine Aussage über den ganzen Monat", () => {
    const m = betrieb([person("a1", "Heute")]);
    m.dienstarten.push({ id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00" });
    const t = fazit(m);
    expect(t).toContain("wo ein Bedarf festgelegt ist");
    expect(t).not.toContain("durchgehend besetzt");
  });
  it("mit erfülltem Bedarf wie bisher", () => {
    expect(fazit(betrieb([person("a1", "Heute")]))).toContain("Der Monat ist durchgehend besetzt.");
  });
});

describe("Verweise und Texte", () => {
  it("Planexport am Monatsplan nur mit demselben Recht wie unter Betrieb; Handbuch nennt ihn", () => {
    expect(quelle("../src/ansichten/monatsplan.jsx")).toContain('{darf(sitz, "org.edit") && <Btn onClick={() => { setAktionenOffen(false); akt.exportCSV(); }}>Plan als CSV</Btn>}');
    expect(quelle("../src/handbuch-inhalt.js")).toContain("Plan als Datei für Excel: „Plan als CSV“ im Monatsplan");
  });
  it("Selbststart ohne E-Mail verspricht keine Rückmeldung", () => {
    expect(quelle("../src/main.jsx")).toMatch(/\{email\.trim\(\) \? "Danach melden wir uns[^"]*"\s*: "Du hast keine E-Mail-Adresse angegeben/);
  });
});
