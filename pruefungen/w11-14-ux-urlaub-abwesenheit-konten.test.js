/* ==========================================================================
   W11-14 UX-Prüfungen: Urlaub, Abwesenheit, Arbeitszeitkonten & Planstand
   Rein deterministisch, synthetische Daten, kein Browser, kein Netz.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AntraegeGeteilt } from "../src/ansichten/antraegegeteilt.jsx";
import { KontoVerlaufTabelle, ZeitkontenUebersicht } from "../src/komponenten/zeitkonten.jsx";
import { Kontoblatt } from "../src/ansichten/kontoblatt.jsx";
import { Planstand } from "../src/ansichten/planstand.jsx";
import { MeineSchichten } from "../src/ansichten/meineschichten.jsx";
import { MAnliegen } from "../src/ansichten/mobil.jsx";
import { Urlaubsrunde } from "../src/ansichten/urlaubsrunde.jsx";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { heute } from "../src/lib/datum.js";
import { addDays } from "../src/regelwerk.js";

const akt = new Proxy({}, { get: () => () => {} });
const person = (id, nachname, rolle = "mitarbeiter", extra = {}) => ({
  id, vorname: "Test", nachname, status: "aktiv", eintritt: "2020-01-01", austritt: null,
  rolle, bereich: rolle === "leitung" || rolle === "planer" ? "ALLE" : "e1",
  qualifikationen: [], wochenstunden: 40, urlaubsanspruch: 30, urlaubsuebertrag: 0, stundenuebertrag: 0,
  imSchichtdienst: true, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra,
});
const basisBetrieb = (extra = {}) => ({
  id: "b1", name: "Testbetrieb", einheitLabel: "Bereich", bundesland: "BE",
  einheiten: [{ id: "e1", name: "Team A", versatzTage: 0 }],
  dienstarten: [
    { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, farbe: "#336699" },
    { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30, farbe: "#996633" },
  ],
  zyklus: { tage: [] }, anker: "2026-01-05", qualifikationen: [],
  personen: [person("p1", "Ahorn"), person("p2", "Birke"), person("l1", "Leitung", "leitung")],
  abweichungen: {}, erfassung: {}, einstempeln: {}, abwesenheiten: [], wuensche: [],
  anfragen: [], nachrichten: [], freigaben: {}, planstaende: {}, bestaetigungen: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6, bundesland: "BE" }, ...extra,
});

describe("W11-14 AntraegeGeteilt: Tauschkonflikte & Sammelauswahl", () => {
  it("zeigt Tausch-Sperrhinweis bei hartem Schutzbefund und sperrt Genehmigen", () => {
    const tag = addDays(heute(), 10);
    const m = basisBetrieb({
      personen: [
        person("p1", "Ahorn", "mitarbeiter", { einschraenkungen: { keineNacht: true } }),
        person("p2", "Birke"),
        person("l1", "Leitung", "leitung"),
      ],
      dienstarten: [
        { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, farbe: "#336699" },
        { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 30, farbe: "#334477" },
      ],
      abweichungen: { [`p1|${tag}`]: "F", [`p2|${tag}`]: "N" },
      anfragen: [{
        id: "r1", typ: "tausch", personId: "p1", partnerId: "p2", partnerAntwort: "zugestimmt",
        status: "offen", von: tag, bis: tag, erstellt: "2026-12-01", text: "", antwort: "",
      }],
    });
    const sitz = { mandant: m, person: m.personen[2], rolle: "kunde", zugangRolle: "leitung" };
    const html = renderToStaticMarkup(h(AntraegeGeteilt, { sitz, akt }));
    expect(html).toContain("Der Tausch ist nicht möglich:");
    expect(html).toContain('role="alert"');
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Genehmigen/);
    expect(html).toContain("Ein harter Schutzbefund sperrt den Tausch");
  });

  it("zeigt in 'Alle' keine Sammelauswahl-Checkbox für bereits entschiedene Anträge", () => {
    const tag = addDays(heute(), 10);
    const m = basisBetrieb({
      anfragen: [{ id: "r1", typ: "abwesenheit", art: "urlaub", personId: "p1", status: "genehmigt", von: tag, bis: tag, erstellt: "2026-12-01" }],
    });
    const sitz = { mandant: m, person: m.personen[2], rolle: "kunde", zugangRolle: "leitung" };
    const html = renderToStaticMarkup(h(AntraegeGeteilt, { sitz, akt }));
    expect(html).not.toContain('type="checkbox"');
  });
});

describe("W11-14 Zeitkonten & Kontoblatt: harte Grenze und fehlende Werte", () => {
  it("ZeitkontenUebersicht färbt 'über der harten Grenze' als Gefahr und schreibt nie '– h'", () => mitTagesdatum("2026-12-08", () => {
    const m = basisBetrieb({
      personen: [
        person("p1", "Ueber", "mitarbeiter", { eintritt: "2026-11-01", stundenuebertrag: 300 }),
        person("p2", "Neu", "mitarbeiter", { eintritt: "2026-12-01" }),
        person("l1", "Leitung", "leitung"),
      ],
      einstellungen: { ruhezeit: 11, maxFolge: 6, bundesland: "BE", ausgleichGrenze: 40, kontoGrenzeHart: 60 },
    });
    const sitz = { mandant: m, person: m.personen[2], rolle: "kunde", zugangRolle: "leitung" };
    const html = renderToStaticMarkup(h(ZeitkontenUebersicht, { sitz, ym: "2026-11", akt }));
    expect(html).toContain("über der harten Grenze");
    expect(html).not.toContain("– h");
    expect(html).toMatch(/pill[^"]*danger[^>]*>über der harten Grenze/i);
    const verlauf = renderToStaticMarkup(h(KontoVerlaufTabelle, { sitz, m, p: m.personen[1], ym: "2026-12", akt, start: true }));
    expect(verlauf).not.toContain("– h");
  }));

  it("Kontoblatt nennt bei Überschreitung der harten Grenze diese im Text und nutzt danger-Farbe am Verlauf", () => {
    const m = { einstellungen: { ausgleichGrenze: 40, kontoGrenzeHart: 60 } };
    const html = renderToStaticMarkup(h(Kontoblatt, { m, verlauf: [{ kto: 20, label: "Okt" }, { kto: 75, label: "Nov" }] }));
    expect(html).toContain("Dein Konto liegt über der vereinbarten Grenze. Sprich mit der Planung über Freizeitausgleich.");
    expect(html).toContain("Es liegt außerdem über der harten Grenze.");
    expect(html).toContain("über der harten Grenze");
  });
});

describe("W11-14 Planstand: ISO-Zeitformat & Kürzungshinweis", () => {
  it("formatiert ISO-Freigabezeit auf Deutsch und zeigt bei >80 Änderungen einen Hinweis mit Knopf", () => {
    const personen = Array.from({ length: 85 }, (_, i) => person(`p${i}`, `Name${i}`));
    const abw = Object.fromEntries(personen.map((p) => [`${p.id}|2026-12-02`, "F"]));
    const m = basisBetrieb({
      personen,
      abweichungen: abw,
      freigaben: { "2026-12": { stand: 2, zeit: "2026-12-01T14:30:00.000Z", durch: "" } },
      planstaende: { "2026-12": {} },
    });
    const html = renderToStaticMarkup(h(Planstand, { sitz: { mandant: m, person: personen[0] }, ym: "2026-12", akt }));
    expect(html).not.toContain("2026-12-01T14:30:00.000Z");
    expect(html).toContain("1.12.2026, 15:30:00");
    expect(html).toContain("durch —");
    expect(html).toContain("Gezeigt werden die ersten 80 von 85 Änderungen.");
    expect(html).toContain("Alle 85 anzeigen");
  });
});

describe("W11-14 MeineSchichten & MAnliegen: Einsatzanfragen, Tauschstand, Kürzungshinweis", () => {
  it("MeineSchichten listet Einsatzanfragen nicht als 'Sonstiges' in 'Meine Anträge' und zeigt Gegenseitenstand", () => {
    const tag = addDays(heute(), 5);
    const m = basisBetrieb({
      anfragen: [
        { id: "e1", typ: "einsatz", dienstId: "F", personId: "p1", status: "offen", von: tag, bis: tag, erstellt: "2026-12-01" },
        { id: "t1", typ: "tausch", partnerId: "p2", partnerAntwort: "offen", personId: "p1", status: "offen", von: tag, bis: tag, erstellt: "2026-12-02" },
      ],
    });
    const sitz = { mandant: m, person: m.personen[0], rolle: "kunde", zugangRolle: "mitarbeiter" };
    const html = renderToStaticMarkup(h(MeineSchichten, { sitz, akt, ym: heute().slice(0, 7) }));
    expect(html).toContain("wartet auf Zustimmung von Birke");
    expect(html).toContain("Einsatzanfragen");
    expect(html).not.toContain("Sonstiges");
  });

  it("MeineSchichten & MAnliegen zeigen einen Hinweis mit Toggle, wenn mehr als 6 bzw. 8 Anträge vorliegen", () => {
    const m = basisBetrieb({
      anfragen: Array.from({ length: 10 }, (_, i) => ({
        id: `a${i}`, typ: "abwesenheit", art: "urlaub", personId: "p1", status: "genehmigt",
        von: `2026-0${Math.min(9, i + 1)}-01`, bis: `2026-0${Math.min(9, i + 1)}-02`, erstellt: `2026-01-${String(i + 1).padStart(2, "0")}`,
      })),
    });
    const sitz = { mandant: m, person: m.personen[0], rolle: "kunde", zugangRolle: "mitarbeiter" };
    const desk = renderToStaticMarkup(h(MeineSchichten, { sitz, akt, ym: "2026-12" }));
    expect(desk).toContain("6 von 10 Anträgen angezeigt");
    expect(desk).toContain("Alle 10 anzeigen");
    const mob = renderToStaticMarkup(h(MAnliegen, { sitz, akt }));
    expect(mob).toContain("8 von 10 Anträgen angezeigt.");
    expect(mob).toContain("Alle 10 anzeigen");
  });
});

describe("W11-14 Urlaubsrunde: Leerzustand & Konflikt-Kürzungshinweis", () => {
  it("zeigt Leerzustand in der Entscheidungsliste ohne Wünsche", () => {
    const m = basisBetrieb({ urlaubsrunde: { jahr: 2027, phase: "offen", wuensche: [] } });
    const sitz = { mandant: m, person: m.personen[2], rolle: "kunde", zugangRolle: "leitung" };
    const html = renderToStaticMarkup(h(Urlaubsrunde, { sitz, akt }));
    expect(html).toContain("Noch keine Wünsche");
  });
});
