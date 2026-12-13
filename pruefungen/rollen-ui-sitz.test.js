/* In der App trägt jede Betriebssitzung `rolle: "kunde"` (App.jsx, RB-3). Rechteabhängige Aktionen und Hinweise richten
   sich deshalb nach der Person (Zugang der Altrolle „kunde“: nach diesem). Erfundene Daten. */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Warndialog } from "../src/ansichten/warndialog.jsx";
import { Personalakte } from "../src/ansichten/personalakte.jsx";
import { Personal } from "../src/ansichten/personal.jsx";
import { aktionenPlan } from "../src/app/aktionen/plan.js";
import { HOECHSTZAHL_BETRIEB } from "../src/warnstufen.js";

const person = (id, rolle) => ({ id, rolle, vorname: "V", nachname: `N${id}`, status: "aktiv", eintritt: "2020-01-01", austritt: null,
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], bereich: "ALLE", wochenstunden: 40, urlaubsanspruch: 30, qualifikationen: [],
  einschraenkungen: { maxDiensteWoche: 3, maxDiensteWocheBetrieblich: true } });
const betrieb = () => ({ id: "m1", name: "Haus", branche: "pflege", bundesland: "BE", einheitLabel: "Bereich", matrix: null,
  einheiten: [{ id: "e1", name: "B1", versatzTage: 0 }], dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
  zyklus: { tage: ["F", "-"] }, anker: "2026-01-05", zyklusLaenge: 2, einstellungen: {}, rollennamen: {}, qualifikationen: [], kompetenzen: [],
  standorte: [], abwesenheiten: [], abweichungen: {}, anfragen: [], einarbeitung: [], protokoll: [], preisgestaltung: {}, tarif: "basis",
  personen: [person("l", "leitung"), person("p", "planer"), person("s", "subplaner"), person("a", "mitarbeiter")] });
/** Die Sitzung, wie App.jsx sie baut. */
const sitz = (rolle, zugangRolle = rolle, m = betrieb()) => ({ rolle: "kunde", zugangRolle, mandant: m, person: m.personen.find((p) => p.rolle === rolle) });

describe("Warndialog", () => {
  const vorgang = (befund) => ({ eintraege: [], geprueft: [{ personId: "a", datum: "2027-03-02", dienstId: "F", person: person("a", "mitarbeiter"), befunde: [befund] }] });
  const bild = (s, befund) => renderToStaticMarkup(h(Warndialog, { sitz: s, vorgang: vorgang(befund), onClose: () => {} }));
  const abwesend = { regel: "abwesend", art: "abwesend", stufe: "achtung", text: "abwesend" };
  const hoechst = { regel: HOECHSTZAHL_BETRIEB, stufe: "achtung", text: "Höchstzahl" };
  it("Abwesenheit hebt die Schichtverantwortung nicht auf", () => {
    expect(bild(sitz("subplaner"), abwesend)).toContain("kann nur die Planung oder die Leitung aufheben");
    for (const s of [sitz("planer"), sitz("leitung"), sitz("subplaner", "kunde")]) expect(bild(s, abwesend)).toContain("Die Abwesenheit wird für diesen Tag aufgehoben");
  });
  it("die betriebliche Höchstzahl überschreitet nur die Leitung", () => {
    expect(bild(sitz("planer"), hoechst)).toContain("Das darf nur die Leitung");
    for (const s of [sitz("leitung"), sitz("planer", "kunde")]) expect(bild(s, hoechst)).toContain("Begründung (Pflicht");
  });
});

describe("Personalakte: Kennzeichen „rein betrieblich“", () => {
  const haken = (s) => renderToStaticMarkup(h(Personalakte, { sitz: s, personId: "a", ym: "2026-11", onClose: () => {}, akt: {} }))
    .split("Rein betriebliche Höchstzahl")[0].split("<input").pop();
  it("ändern kann es nur die Leitung", () => {
    expect(haken(sitz("planer"))).toContain("disabled");
    expect(haken(sitz("leitung"))).not.toContain("disabled");
  });
  it("neue Zahl ohne Leitung: das Kennzeichen fällt weg (der Server wiese sie sonst ab)", () => {
    const nach = (s) => {
      let m = s.mandant;
      aktionenPlan({ sitz: s, mUpd: (fn) => { m = fn(m); }, melde: () => {} }).setzeEinschraenkung("a", "maxDiensteWoche", 2);
      return m.personen.find((p) => p.id === "a").einschraenkungen;
    };
    expect(nach(sitz("planer"))).toEqual({ maxDiensteWoche: 2 });
    expect(nach(sitz("leitung"))).toEqual({ maxDiensteWoche: 2, maxDiensteWocheBetrieblich: true });
  });
});

describe("Personal: Rollenwahl", () => {
  const liste = (s) => renderToStaticMarkup(h(Personal, { sitz: s, ym: "2026-11", akt: {}, oeffnePerson: () => {} }));
  const wahl = (html, id) => html.includes(`aria-label="Rolle von V N${id}"`);
  it("angeboten wird nur, was unter der eigenen Rolle liegt", () => {
    const planung = liste(sitz("planer"));
    expect([wahl(planung, "l"), wahl(planung, "p"), wahl(planung, "s")]).toEqual([false, false, true]);
    expect(planung).not.toContain('<option value="planer"');
    const leitung = liste(sitz("leitung"));
    expect([wahl(leitung, "p"), wahl(leitung, "s")]).toEqual([true, true]);
  });
});

/* Wächter gegen das Muster: `sitz.rolle` taugt nur, um den Betreiber zu erkennen. */
describe("Quelltext", () => {
  it("keine Oberflächenstelle prüft eine Kundenrolle an sitz.rolle", () => {
    const ordner = path.join(import.meta.dirname, "..", "src");
    const funde = readdirSync(ordner, { recursive: true }).map(String).filter((f) => /\.jsx?$/.test(f) && f !== "pruefung.jsx")
      .flatMap((f) => readFileSync(path.join(ordner, f), "utf8").split("\n")
        .filter((z) => /((?<!typeof )sitz\??\.rolle\s*[!=]==?\s*"(?!betreiber)|\(sitz\??\.rolle\)|rolle=\{sitz\??\.rolle\})/.test(z)).map((z) => `${f}: ${z.trim()}`));
    expect(funde).toEqual([]);
  });
});
