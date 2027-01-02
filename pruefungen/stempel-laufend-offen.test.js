/* Bediendurchgang Stempeln (12.12.2026): Ein gestempelter Tag wird nicht mehr unter „Zeiten bestätigen“ angeboten (der Server
   lehnt die Selbstauskunft dort ab), und ein gerade laufender Stempel zählt für die Leitung nicht als Korrekturfall. */
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { offeneErfassung } from "../src/lib/fachlogik.js";
import { KorrekturOffene } from "../src/ansichten/korrekturoffene.jsx";

const person = { id: "a1", vorname: "Ada", nachname: "Probe", rolle: "mitarbeiter", bereich: "e1", eintritt: "2020-01-01",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] };
const betrieb = (einstempeln) => ({ id: "m1", einheiten: [{ id: "e1", name: "Einheit 1" }], personen: [person],
  dienstarten: [{ id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 45 }], abwesenheiten: [], erfassung: {}, einstellungen: {},
  abweichungen: { "a1|2026-11-06": "N", "a1|2026-11-09": "N" }, einstempeln });

afterEach(() => vi.useRealTimers());

describe("„Zeiten bestätigen“ und gestempelte Tage", () => {
  it("ohne Stempel werden beide Diensttage angeboten", () => {
    expect(offeneErfassung(betrieb({}), person, "2026-11-09")).toEqual(["2026-11-06", "2026-11-09"]);
  });
  it("laufender Nachtdienst und vergessenes Gehen werden nicht angeboten", () => {
    const m = betrieb({ "a1|2026-11-06": { start: "21:55" }, "a1|2026-11-09": { start: "21:55" } });
    expect(offeneErfassung(m, person, "2026-11-09")).toEqual([]);
  });
});

describe("Leitung: laufender Stempel ist kein Korrekturfall", () => {
  const html = (einstempeln) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-09T23:30:00Z"));
    return renderToStaticMarkup(React.createElement(KorrekturOffene,
      { sitz: { mandant: betrieb(einstempeln), person: { id: "l", rolle: "leitung" } }, ym: "2026-11", akt: {} }));
  };
  const laeuft = { "a1|2026-11-09": { start: "21:55", startAm: "2026-11-09T20:55:00.000Z" } };

  it("gerade eingestempelt: „läuft noch“, nicht „braucht eine Korrektur“", () => {
    const s = html(laeuft);
    expect(s).toContain("1 Stempel läuft noch");
    expect(s).not.toContain("braucht eine Korrektur");
  });
  it("Ende seit über 20 Stunden offen oder Konflikt: weiterhin Korrekturfall", () => {
    const alt = html({ "a1|2026-11-06": { start: "21:55", startAm: "2026-11-06T20:55:00.000Z" },
      "a1|2026-11-09": { ...laeuft["a1|2026-11-09"], markierungen: ["KONFLIKT"] } });
    expect(alt).toContain("2 Stempel brauchen eine Korrektur");
    expect(alt).not.toContain("läuft noch");
  });
});
