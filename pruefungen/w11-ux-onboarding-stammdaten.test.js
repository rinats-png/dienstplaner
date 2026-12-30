/* ==========================================================================
   W11-11 — UX-Nachbesserungen Onboarding, Standorte, Personal, Rollen

   Prüft die konkreten Nutzbarkeitsfixes ohne Redesign (Crystal 1.5 erhalten):
   1. Betrieb → Einheiten: Standort-Auswahl erscheint ab 2 Standorten (passend
      zum serverseitigen Löschschutz „erst umhängen oder entfernen“); neue
      Einheiten tragen standortId des ersten Standorts.
   2. Betrieb → Rollen und Rechte: gesperrte Zellen tragen aria-disabled="true".
   3. setzeRolle: meldet den tatsächlichen (ggf. eigenen) Rollennamen ohne
      irreführende Aussage „Die Kosten wurden angepasst.“.
   4. Personal: Leerzustand bei 0 Treffern mit Filter-Rücksetzen; Fußleiste
      trennt Treffer und Bestand; Wochenstunden/Urlaubsanspruch springen beim
      Leeren nicht sofort auf 0.
   5. Personalakte: Versetzen bei nur einer Einheit sauber deaktiviert mit
      Hinweis; leere Auswahl zeigt Fehler statt stummem No-op; Wochenstunden
      schreiben beim Leeren nicht 0.
   6. Standorte & Einsatzorte: Anlegen über <form> (Enter-Taste) mit Hinweis
      bei 1 Zeichen.
   7. Einrichtungszugriff (Kunde, übernommen): deutsche Rollenbezeichnung
      statt interner Kennung.
   8. Registrierung & Demo-Registrierung: E-Mail-Prüfung wie bei
      PasswortVergessen und Zurücksetzen alter Serverfehler bei fehlender
      Einwilligung.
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

let A, Personal, Personalakte, Standorte, Einsatzorte, aktionenBetrieb, aktionenPlan;
beforeAll(async () => {
  A = await import("../src/App.jsx");
  ({ Personal } = await import("../src/ansichten/personal.jsx"));
  ({ Personalakte } = await import("../src/ansichten/personalakte.jsx"));
  ({ Standorte } = await import("../src/ansichten/standorte.jsx"));
  ({ Einsatzorte } = await import("../src/ansichten/einsatzorte.jsx"));
  ({ aktionenBetrieb } = await import("../src/app/aktionen/betrieb.js"));
  ({ aktionenPlan } = await import("../src/app/aktionen/plan.js"));
}, 120000);

function baueSitz({ extraStandort = false, mitPersonal = true } = {}) {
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
  return {
    rolle: "leitung",
    db: { mandanten: [ms], session: { mandantId: ms.id, personId: "leitung", rolle: "leitung" } },
    mandant: ms,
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

  it("App.jsx bietet Standort-Auswahl je Einheit ab 2 Standorten und aria-disabled an festen Rechten", () => {
    const app = lies("src/App.jsx");
    expect(app).toContain('(m.standorte || []).length > 1 && (');
    expect(app).toContain('aria-label={`Standort von ${e.name || m.einheitLabel}`}');
    expect(app).toContain('akt.setzeEinheit(e.id, "standortId", ev.target.value)');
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

  it("Personal zeigt bei leerem Standort-Filter einen klaren Leerzustand statt leerer Tabelle", () => {
    const sitz = baueSitz({ extraStandort: true, mitPersonal: true });
    const html = renderToStaticMarkup(h(Personal, {
      sitz, ym: "2026-11", akt: aktDummy, oeffnePerson: () => {}, standortId: "st2",
    }));
    expect(html).toContain("Keine Personen gefunden");
    expect(html).toContain("An diesem Standort sind derzeit keine Personen zugeordnet.");
    expect(html).toContain("0 von 0 Treffern (3 im Bestand) angezeigt");
  });

  it("Personalakte deaktiviert Versetzen mit Hinweis bei nur einer Einheit", () => {
    const sitz = baueSitz();
    expect(sitz.mandant.einheiten).toHaveLength(1);
    const html = renderToStaticMarkup(h(Personalakte, {
      sitz, personId: "mitarbeiter", ym: "2026-11", onClose: () => {}, akt: aktDummy,
    }));
    expect(html).toContain("Keine weitere Einheit vorhanden. Weitere Einheiten werden unter Betrieb angelegt.");
    expect(html).toMatch(/disabled=""[^>]*>Versetzen<\/button>/);
  });

  it("Personalakte hält Wochenstunden-Entwurf lokal und meldet fehlende Versetzungseinheit", () => {
    const akte = lies("src/ansichten/personalakte.jsx");
    expect(akte).toContain('if (roh === "") return;');
    expect(akte).toContain('if (!vers.einheitId) return setVersFehler(`Bitte eine neue ${m.einheitLabel || "Einheit"} wählen.`);');
    expect(akte).toContain('setVers({ einheitId: "", ab: "" });');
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

  it("Einrichtungszugriff nutzt deutsche Rollenbezeichnung statt Roh-Kennung", () => {
    const ez = lies("src/ansichten/einrichtungszugriff.jsx");
    expect(ez).toContain("const ROLLEN_LABEL = Object.fromEntries(ROLLEN_OPTIONEN);");
    expect(ez).toContain("<Pill size=\"sm\">{ROLLEN_LABEL[p.rolle] || p.rolle}</Pill>");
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
