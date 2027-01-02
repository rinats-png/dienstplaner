/* ==========================================================================
   W11-11 — UX-Nachbesserungen Onboarding, Standorte, Personal, Rollen

   Prüft die konkreten Nutzbarkeitsfixes ohne Redesign (Crystal 1.5 erhalten):
   1. Betrieb → Einheiten: Standort-Auswahl ab 2 Standorten (ohne stilles
      Maskieren fehlender standortId); neue Einheiten tragen standortId des
      ersten Standorts.
   2. Betrieb → Rollen und Rechte: gesperrte Zellen tragen aria-disabled="true".
   3. setzeRolle: meldet den tatsächlichen (ggf. eigenen) Rollennamen ohne
      irreführende Aussage „Die Kosten wurden angepasst.“.
   4. Personal: Leerzustand bei leerem Standort-Filter (mit „Filter
      zurücksetzen“), leerem Gesamtbestand (ohne „An diesem Standort…“),
      Fußleiste trennt Treffer/Bestand, Wochenstunden/Urlaubsanspruch prüfen
      auch null/undefined/negativ vor Number().
   5. Personalakte: Versetzen bei nur einer Einheit deaktiviert inkl. <select>
      und „Wirksam ab“; akteEntwurfOffen erkennt leeren/negativen/abweichenden
      wochenstundenEntwurf; Feld nutzt Field fehler={wochenstundenFehler}.
   6. Standorte & Einsatzorte: Anlegen über <form> (type="submit") mit Hinweis
      bei 1 Zeichen.
   7. Einrichtungszugriff: rolleAnzeige nutzt Object.hasOwn (schützt vor
      „constructor“ / „__proto__“), liefert deutsche Labels inkl. „Betreiber“.
   8. Registrierung & Demo-Registrierung: E-Mail-Prüfung wie PasswortVergessen
      und Löschen alter Serverfehler bei fehlender Einwilligung.
   ========================================================================== */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { personenAngleichen } from "../server/lib/gestalt.mjs";
import { migriere } from "../src/migration.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");

let A, Personal, Personalakte, akteEntwurfOffen, Standorte, Einsatzorte, rolleAnzeige, aktionenBetrieb, aktionenPlan;
beforeAll(async () => {
  A = await import("../src/App.jsx");
  ({ Personal } = await import("../src/ansichten/personal.jsx"));
  ({ Personalakte, akteEntwurfOffen } = await import("../src/ansichten/personalakte.jsx"));
  ({ Standorte } = await import("../src/ansichten/standorte.jsx"));
  ({ Einsatzorte } = await import("../src/ansichten/einsatzorte.jsx"));
  ({ rolleAnzeige } = await import("../src/ansichten/einrichtungszugriff.jsx"));
  ({ aktionenBetrieb } = await import("../src/app/aktionen/betrieb.js"));
  ({ aktionenPlan } = await import("../src/app/aktionen/plan.js"));
}, 120000);

function baueSitz({ extraStandort = false, mitPersonal = true, ohnePersonen = false } = {}) {
  const m = A.leererMandant("UX-Prüfbetrieb", "pflege");
  if (extraStandort) {
    m.standorte = [
      { id: "st1", name: "Nord", bundesland: "HE", radius: 200 },
      { id: "st2", name: "Süd", bundesland: "BY", radius: 200 },
    ];
    m.einheiten[0].standortId = "st1";
  }
  const e = m.einheiten[0].id;
  m.personen = (mitPersonal
    ? [["leitung", "Lea", "Leitung"], ["planer", "Pia", "Planung"], ["mitarbeiter", "Mara", "Muster"]]
    : [["leitung", "Lea", "Leitung"]])
    .map(([rolle, vorname, nachname], i) => ({ ...A.zugangsPerson(rolle, e, i + 1), id: rolle, vorname, nachname }));
  const mig = migriere({ version: 5, stand: 1, mandanten: [m] });
  if (!mig.ok) throw new Error(`Migration: ${mig.grund}`);
  const ms = bestandFuerRolle(personenAngleichen(mig.bestand), { rolle: "leitung", person: "leitung", betrieb: 0 }).mandanten[0];
  const mandant = ohnePersonen ? { ...ms, personen: [] } : ms;
  return {
    rolle: "leitung",
    db: { mandanten: [mandant], session: { mandantId: mandant.id, personId: "leitung", rolle: "leitung" } },
    mandant,
    person: ms.personen.find((p) => p.id === "leitung"),
  };
}
const aktDummy = new Proxy({}, { get: () => () => {} });

describe("W11-11 UX-Fixes Onboarding & Stammdaten", () => {
  it("neueEinheit verankert standortId am ersten Standort", () => {
    const m = {
      einheitLabel: "Station",
      zyklus: { wochen: 4 },
      standorte: [{ id: "st1", name: "Nord" }],
      einheiten: [{ id: "e1", name: "Station 1", standortId: "st1" }],
    };
    let ergebnis = m;
    const akt = aktionenBetrieb({
      mUpd: (fn) => { ergebnis = fn(ergebnis); },
      melde: () => {},
      ref: { current: { mandanten: [m], session: { mandantId: "m1" } } },
      sitz: { mandant: m },
    });
    akt.neueEinheit();
    expect(ergebnis.einheiten).toHaveLength(2);
    expect(ergebnis.einheiten[1].standortId).toBe("st1");
  });

  it("App.jsx bietet Standort-Auswahl ohne stilles Maskieren fehlender standortId und aria-disabled an festen Rechten", () => {
    const app = lies("src/App.jsx");
    expect(app).toContain("value={standortGueltig ? e.standortId : \"\"}");
    expect(app).toContain("— Standort wählen —");
    expect(app).toContain('style={{ width: "auto", flex: "0 1 180px", minWidth: 140 }}');
    expect(app).toContain("if (ev.target.value) akt.setzeEinheit(e.id, \"standortId\", ev.target.value);");
    expect(app).toContain('aria-disabled={fest ? "true" : undefined}');
  });

  it("setzeRolle meldet den Rollennamen (inkl. eigener Bezeichnung) ohne falsche Kosten-Aussage", () => {
    const sitz = baueSitz();
    sitz.mandant.rollennamen = { subplaner: "Stationsleitung" };
    let zustand = sitz.mandant;
    const meldungen = [];
    const akt = aktionenPlan({
      mUpd: (fn) => { zustand = fn(zustand); },
      melde: (t) => meldungen.push(t),
      ref: { current: { mandanten: [zustand], session: { mandantId: zustand.id } } },
      sitz,
    });
    akt.setzeRolle("mitarbeiter", "subplaner");
    expect(zustand.personen.find((p) => p.id === "mitarbeiter").rolle).toBe("subplaner");
    expect(meldungen).toEqual(["Mara Muster: Stationsleitung."]);
    expect(meldungen.join(" ")).not.toContain("Kosten wurden angepasst");
  });

  it("Personal zeigt bei leerem Standort-Filter Leerzustand mit Reset-Knopf", () => {
    const sitz = baueSitz({ extraStandort: true, mitPersonal: true });
    const html = renderToStaticMarkup(h(Personal, {
      sitz, ym: "2026-11", akt: aktDummy, oeffnePerson: () => {}, standortId: "st2", setStandortId: () => {},
    }));
    expect(html).toContain("Keine Personen gefunden");
    expect(html).toContain("An diesem Standort sind derzeit keine Personen zugeordnet.");
    expect(html).toContain("Filter zurücksetzen");
    expect(html).toContain("0 von 0 Treffern (3 im Bestand) angezeigt");
  });

  it("Personal unterscheidet komplett leeren Bestand vom Standort-Filter", () => {
    const sitz = baueSitz({ extraStandort: false, ohnePersonen: true });
    const html = renderToStaticMarkup(h(Personal, {
      sitz, ym: "2026-11", akt: aktDummy, oeffnePerson: () => {},
    }));
    expect(html).toContain("Keine Personen gefunden");
    expect(html).toContain("Im Bestand sind derzeit keine Personen vorhanden.");
    expect(html).not.toContain("An diesem Standort sind derzeit keine Personen zugeordnet.");
    expect(html).not.toContain("Filter zurücksetzen");
  });

  it("Personal prüft null/undefined vor Number() für Wochenstunden und Urlaubsanspruch", () => {
    const personal = lies("src/ansichten/personal.jsx");
    expect(personal).toContain("f.wochenstunden === \"\" || f.wochenstunden === null || f.wochenstunden === undefined || !Number.isFinite(Number(f.wochenstunden)) || Number(f.wochenstunden) < 0");
    expect(personal).toContain("f.urlaubsanspruch === \"\" || f.urlaubsanspruch === null || f.urlaubsanspruch === undefined || !Number.isFinite(Number(f.urlaubsanspruch)) || Number(f.urlaubsanspruch) < 0");
  });

  it("Personalakte deaktiviert Einheit, Datum und Knopf bei nur einer Einheit", () => {
    const sitz = baueSitz();
    expect(sitz.mandant.einheiten).toHaveLength(1);
    const html = renderToStaticMarkup(h(Personalakte, {
      sitz, personId: "mitarbeiter", ym: "2026-11", onClose: () => {}, akt: aktDummy,
    }));
    expect(html).toContain("Keine weitere Einheit vorhanden. Weitere Einheiten werden unter Betrieb angelegt.");
    expect(html).toMatch(/<select[^>]*disabled=""[^>]*><option value=""[^>]*>— wählen —<\/option>/);
    expect(html).toMatch(/<input type="date"[^>]*disabled=""[^>]*\/>/);
    expect(html).toMatch(/disabled=""[^>]*>Versetzen<\/button>/);
  });

  it("akteEntwurfOffen erkennt leeren, negativen und abweichenden wochenstundenEntwurf", () => {
    const sitz = baueSitz();
    const p = sitz.mandant.personen.find((x) => x.id === "mitarbeiter");
    const d0 = "2026-11-15";
    const basis = { form: { art: "urlaub", von: d0, bis: d0 }, vers: { einheitId: "", ab: "" }, eintrittRoh: p.eintritt || "" };
    expect(akteEntwurfOffen(sitz.mandant, p, { ...basis, wochenstundenEntwurf: null }, d0)).toBe(false);
    expect(akteEntwurfOffen(sitz.mandant, p, { ...basis, wochenstundenEntwurf: String(p.wochenstunden) }, d0)).toBe(false);
    expect(akteEntwurfOffen(sitz.mandant, p, { ...basis, wochenstundenEntwurf: "" }, d0)).toBe(true);
    expect(akteEntwurfOffen(sitz.mandant, p, { ...basis, wochenstundenEntwurf: "-5" }, d0)).toBe(true);
    expect(akteEntwurfOffen(sitz.mandant, p, { ...basis, wochenstundenEntwurf: String(Number(p.wochenstunden) + 1) }, d0)).toBe(true);
    const akte = lies("src/ansichten/personalakte.jsx");
    expect(akte).toContain("fehler={wochenstundenFehler}");
    expect(akte).toContain("onBlur={() => { if (!wochenstundenFehler) setWochenstundenEntwurf(null); }}");
  });

  it("Standorte und Einsatzorte nutzen <form> mit type=\"submit\" und 2-Zeichen-Hinweis", () => {
    const sitz = baueSitz();
    const stHtml = renderToStaticMarkup(h(Standorte, { sitz, akt: aktDummy }));
    const eoHtml = renderToStaticMarkup(h(Einsatzorte, { sitz, akt: aktDummy }));
    expect(stHtml).toContain("<form");
    expect(stHtml).toContain('type="submit"');
    expect(eoHtml).toContain("<form");
    expect(eoHtml).toContain('type="submit"');
    expect(lies("src/ansichten/standorte.jsx")).toContain("Mindestens 2 Zeichen.");
    expect(lies("src/ansichten/einsatzorte.jsx")).toContain("Mindestens 2 Zeichen.");
  });

  it("Einrichtungszugriff rolleAnzeige liefert deutsche Labels und ist prototyp-sicher", () => {
    expect(rolleAnzeige("leitung")).toBe("Leitung");
    expect(rolleAnzeige("planer")).toBe("Planer");
    expect(rolleAnzeige("subplaner")).toBe("Sub-Planer");
    expect(rolleAnzeige("mitarbeiter")).toBe("Mitarbeiter");
    expect(rolleAnzeige("betriebsrat")).toBe("Betriebsrat");
    expect(rolleAnzeige("betreiber")).toBe("Betreiber");
    expect(rolleAnzeige("constructor")).toBe("constructor");
    expect(rolleAnzeige("__proto__")).toBe("__proto__");
    expect(rolleAnzeige("toString")).toBe("toString");
    expect(rolleAnzeige("")).toBe("—");
    expect(rolleAnzeige(null)).toBe("—");
  });

  it("Registrieren und DemoRegistrieren prüfen E-Mail-Format wie PasswortVergessen und leeren stale Fehler", () => {
    const konto = lies("src/konto.jsx");
    const demo = lies("src/komponenten/demo-registrierung.jsx");
    expect(konto).toContain('if (!/^[^\\s@]+@[^\\s@]+$/.test(w.email.trim())) { setFehler("Bitte gib eine vollständige E-Mail-Adresse an."); return; }');
    expect(konto).toContain("if (!angenommen) { setFehler(null); setEinwFehler(EINWILLIGUNG_FEHLT); return; }");
    expect(demo).toContain('if (!/^[^\\s@]+@[^\\s@]+$/.test(w.email.trim())) { setFehler("Bitte gib eine vollständige E-Mail-Adresse an."); return; }');
    expect(demo).toContain("if (!angenommen) { setFehler(null); setEinwFehler(");
  });
});
