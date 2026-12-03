/* ==========================================================================
   VERWALTUNG OHNE OPTIONALE LISTEN (W5, Befund aus dem Push-Browsernachweis)

   Ein Betrieb, dem optionale Listen fehlen (Altbestand, über die
   Schnittstelle oder von Hand angelegt — z. B. ohne `protokoll`), brachte
   „Verwaltung → Betrieb“ zum Absturz: „Cannot read properties of undefined
   (reading 'length')“ (App.jsx: m.protokoll.length).

   Die Listen werden NICHT beim Laden ergänzt: Ein mitgeschicktes
   `protokoll: []` überschriebe beim Speichern einer Rolle, der der Server es
   nicht ausliefert, den gespeicherten Stand (rechte.mjs, verlorenesZurueck
   ergänzt nur FEHLENDE Felder). Deshalb liest die Anzeige fehlende Listen
   als leer, ohne sie zu schreiben.

   Geprüft wird, was React rendert: echte Ansichten der Verwaltung mit einem
   Betrieb aus leererMandant, dem jede optionale Liste fehlt.
   ========================================================================== */
import { describe, it, expect, beforeAll } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

let A, D;
beforeAll(async () => {
  A = await import("../src/App.jsx");
  D = {
    Dienstarten: (await import("../src/ansichten/dienstarten.jsx")).Dienstarten,
    Datenmitnahme: (await import("../src/ansichten/datenmitnahme.jsx")).Datenmitnahme,
    Datenschutz: (await import("../src/ansichten/datenschutz.jsx")).Datenschutz,
  };
}, 120000);

/** Listen, die leererMandant anlegt, ohne die der Betrieb aber noch einer ist. Nicht darunter: die Kernlisten, mit denen
    jede Planungsrechnung arbeitet (personen, einheiten, dienstarten, qualifikationen, abwesenheiten, anfragen —
    server/lib/gestalt.mjs LISTEN); ohne sie ist der Betrieb kein planbarer Betrieb. */
const OPTIONAL = ["pakete", "standorte", "nachrichten", "aenderungen", "aushaenge", "uebergaben",
  "ausschreibungen", "checklisten", "betriebsmittel", "protokoll", "adressAenderungen"];

/** Aktionen als stille Attrappe: jede Aktion ist eine Funktion, die nichts tut. */
const akt = new Proxy({}, { get: () => () => undefined });

function sitzOhne(listen) {
  const m = A.leererMandant("Robust", "pflege");
  const e = m.einheiten[0].id;
  const p = { ...A.zugangsPerson("leitung", e, 1), id: "l1", vorname: "Lea", nachname: "Leitung" };
  m.personen = [p];
  for (const l of listen) delete m[l];
  return { rolle: "kunde", db: { mandanten: [m] }, mandant: m, person: p, zugangRolle: "leitung" };
}

const ANSICHTEN = () => [
  ["Betrieb", (s) => h(A.Betrieb, { sitz: s, akt })],
  ["Einstellungen", (s) => h(A.Einstellungen, { sitz: s, akt, gehZu: () => {} })],
  ["Dienstarten", (s) => h(D.Dienstarten, { sitz: s, akt })],
  ["Datenmitnahme", (s) => h(D.Datenmitnahme, { sitz: s, akt })],
  ["Datenschutz", (s) => h(D.Datenschutz, { sitz: s, akt })],
];

describe("Verwaltung: kein Absturz bei fehlenden optionalen Listen", () => {
  it("Gegenprobe: mit vollständigem Betrieb rendern alle Ansichten", () => {
    for (const [name, el] of ANSICHTEN()) expect(() => renderToStaticMarkup(el(sitzOhne([]))), name).not.toThrow();
  });

  it("ohne alle optionalen Listen zugleich", () => {
    for (const [name, el] of ANSICHTEN()) expect(() => renderToStaticMarkup(el(sitzOhne(OPTIONAL))), name).not.toThrow();
  });

  it.each(OPTIONAL)("ohne „%s“ allein", (liste) => {
    for (const [name, el] of ANSICHTEN()) expect(() => renderToStaticMarkup(el(sitzOhne([liste]))), `${name} ohne ${liste}`).not.toThrow();
  });

  it("Betrieb ohne Protokoll zeigt „Noch keine Änderungen.“", () => {
    expect(renderToStaticMarkup(h(A.Betrieb, { sitz: sitzOhne(["protokoll"]), akt }))).toContain("Noch keine Änderungen.");
  });

  it("die Übersicht für die Betreiberkonsole rechnet ohne Protokoll (letzteAenderung null)", async () => {
    const { betreiberSicht } = await import("../src/lib/fachlogik.js");
    const s = sitzOhne(["protokoll"]);
    expect(() => betreiberSicht(s.db, s.mandant)).not.toThrow();
    expect(betreiberSicht(s.db, s.mandant).letzteAenderung).toBeNull();
  });
});
