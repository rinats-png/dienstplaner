/* ==========================================================================
   IST-ZEITEN: BEZEICHNUNGEN (Betreiberentscheidung 14.12.2026, „Ist-Zeiten“)

   Ungeprüfte Stempelungen zählen weiter als erfasste, vorläufige Ist-Zeit. „bestätigt“ heißt eine Zeit nur, wenn eine
   Person belegt ist; korrigiert und nicht übernommen bleiben erkennbar. Nur Bezeichnungen: keine Summe, keine Regel.
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { pufferZustandText } from "../src/stempelvorgang.js";
import { nachweisCsv, RETTUNG_TEXTE } from "../src/module/bereichsplan-rettung.js";
import { zuschlagHerkunftText, vollExport } from "../src/lib/fachlogik.js";
import { leererMandant, zugangsPerson } from "../src/lib/mandant-anlage.js";
import { IST_EINGEFROREN_LEGENDE } from "../server/lib/auskunft.mjs";
import { befundText } from "../server/lib/altfehler-hinweis.mjs";
import { einsatzUebersicht } from "../server/lib/einsatz-uebersicht.mjs";
import { auswertungSchalterSetzen } from "../src/lib/auswertung-schalter.js";
import { EinsatzAuswertungKarte } from "../src/komponenten/einsatz-auswertung.jsx";
import { UngeplantHinweis } from "../src/ansichten/ungeplanthinweis.jsx";

const lies = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const zeig = (C, props) => renderToStaticMarkup(h(C, props));
const ZEIT = { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" };

afterEach(() => auswertungSchalterSetzen(null));

describe("Stempeluhr: die Quittung des Servers ist keine Bestätigung der Zeit", () => {
  it("Puffer und Meldungen sagen „übertragen“", () => {
    expect(pufferZustandText({ zustand: "bestaetigt" })).toBe("übertragen");
    const app = lies("../src/App.jsx");
    expect(app).not.toContain("Stempel bestätigt");
    expect(app).not.toContain("\" · bestätigt\"");
  });

  it("Lockerung des Offline-Stempelns nennt die Übernahme ungeprüft", () => {
    const s = lies("../src/ansichten/offline-schalter.jsx");
    expect(s).not.toContain("gilt sie dann als bestätigt");
    expect(s).toContain("Gelockert wird sie dann automatisch übernommen, nicht geprüft;");
  });
});

describe("Auswertungen nennen gültige Ist-Zeiten nicht „bestätigt“", () => {
  it("Besetzungsnachweis (Branchenmodul Bereichsplan, Rettungsdienst)", () => {
    expect(nachweisCsv([])).toContain("Zugeordnet;Ist erfasst;");
    expect(RETTUNG_TEXTE.nachweisHinweis).not.toMatch(/bestätigt/);
  });

  it("Betriebsratsauswertung", () => {
    const app = lies("../src/App.jsx");
    expect(app).not.toContain("Personen bestätigt haben");
    expect(app).not.toContain("wurden bestätigte Zeiten korrigiert");
  });

  it("Ruhezeithinweis behauptet ohne „vorläufig“ keine Bestätigung", () => {
    expect(lies("../src/ansichten/korrekturoffene.jsx")).not.toContain("Mindestens eine der Zeiten ist noch nicht bestätigt");
  });

  it("Zuschlagsherkunft, Auskunftslegende und Prüfhinweis zu Altfehlern", () => {
    const t = zuschlagHerkunftText({ grundlage: "ist", plan: { nacht: 1 }, vorlaeufig: { nacht: 2 } });
    expect(t).toBe("nach Plan: Nacht 1 h; nach Plan, Ist-Eintrag nicht übernommen: Nacht 2 h");
    expect(IST_EINGEFROREN_LEGENDE.tag.e).not.toMatch(/bestätigt/);
    expect(IST_EINGEFROREN_LEGENDE.monat.zh).not.toMatch(/bestätigt/);
    const hinweis = befundText([{ monat: "2026-10", art: "unvollstaendig" }]);
    expect(hinweis).toContain("Ist-Zeit unvollständig (1)");
    expect(hinweis).not.toMatch(/bestätigt/);
  });
});

describe("Vollexport: korrigiert und nicht übernommen bleiben erkennbar", () => {
  it("Spalte status", () => {
    const m = leererMandant("IST", "pflege");
    m.personen = [{ ...zugangsPerson("mitarbeiter", m.einheiten[0].id, 1), id: "a1" }];
    const antrag = (status) => ({ start: null, ende: null, bestaetigt: false, selbstauskunft: { status } });
    m.erfassung = {
      "a1|2026-11-02": { ...ZEIT, korrigiert: true },
      "a1|2026-11-03": antrag("abgelehnt"),
      "a1|2026-11-04": antrag("zurueckgezogen"),
      "a1|2026-11-05": antrag("offen"),
      "a1|2026-11-06": { ...ZEIT, pruefstand: "person" },
    };
    expect(vollExport(m).erfassung.map((z) => z.status)).toEqual([
      "bestätigt, korrigiert", "abgelehnt, nicht übernommen", "zurückgezogen, nicht übernommen", "offen", "bestätigt"]);
  });
});

describe("Einsatzauswertung: die Zustände sind unterscheidbar", () => {
  const P = { id: "a1" };
  const erfassung = {
    "a1|2026-11-02": ZEIT,                                                   // Alteintrag
    "a1|2026-11-04": { ...ZEIT, pruefstand: "automatisch" },
    "a1|2026-11-06": { ...ZEIT, pruefstand: "person" },
    "a1|2026-11-10": { ...ZEIT, korrigiert: true, pruefstand: "person" },
  };
  const stand = () => einsatzUebersicht({ personen: [P], dienstarten: [], einstempeln: {}, abweichungen: {}, abwesenheiten: [],
    einstellungen: {}, erfassung }, P, "2026-11");

  it("Server: geprüft, ungeprüft, ohne Angabe und korrigiert", () => {
    expect(stand().einsaetze.map((e) => [e.pruefstand, e.korrigiert])).toEqual([
      [undefined, false], ["automatisch", false], ["person", false], ["person", true]]);
  });

  it("Karte: nur der Alteintrag heißt „ohne Prüfangabe“", () => {
    auswertungSchalterSetzen({ einsatzAuswertung: true });
    const html = zeig(EinsatzAuswertungKarte, { sitz: { person: { id: "l1", rolle: "leitung" }, mandant: {} },
      personId: "a1", ym: "2026-11", start: stand() });
    const zeile = (tag) => html.slice(html.indexOf(`data-einsatz="${tag}"`)).split("</tr>")[0];
    expect(zeile("2026-11-02")).toContain("ohne Prüfangabe");
    expect(zeile("2026-11-04")).toContain("automatisch übernommen, nicht geprüft");
    expect(zeile("2026-11-06")).not.toMatch(/Prüfangabe|nicht geprüft|korrigiert/);
    expect(zeile("2026-11-10")).toContain("korrigiert");
    expect(zeile("2026-11-10")).not.toContain("ohne Prüfangabe");
  });
});

describe("Ungeplanter Dienst", () => {
  it("automatisch übernommen heißt nicht „von der Leitung bestätigt“", () => {
    const m = leererMandant("IST", "pflege");
    const p = { ...zugangsPerson("mitarbeiter", m.einheiten[0].id, 1), id: "a1", eintritt: "2020-01-01" };
    m.personen = [p];
    m.erfassung = { "a1|2026-11-10": { ...ZEIT, ungeplant: true, pruefstand: "automatisch" } };
    const t = zeig(UngeplantHinweis, { m, p, d: "2026-11-10" });
    expect(t).not.toContain("Von der Leitung bestätigt");
    expect(t).toContain("Automatisch übernommen, nicht geprüft — ");
  });
});
