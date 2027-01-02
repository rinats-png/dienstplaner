/* ==========================================================================
   W80 F7-Reste — überall unterscheiden: ausreichend · Unterbesetzung · fehlende Bewertungsgrundlage
   (Betreiberentscheidung 04.12.2026 15:00, F7; Folge von W79, pruefungen/w79-f7-bedarf-offen.test.js)

   - Startkachel „Nächste 7 Tage“: Tage ohne festgelegten Bedarf gelten nie als gedeckt („gedeckt · 2 Tage ohne Bedarf“).
   - src/pruefung.jsx (Selbsttest-Fassung) hat eine eigene besetzung(): urteilt über besetzungUrteil, Status „offen“,
     und stürzt bei fehlendem Bedarf nicht ab.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { berlinZeitpunkt } from "../server/lib/zeiterfassung.mjs";

const HEUTE = "2026-11-04";
let A, SK, PJ, PL;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(berlinZeitpunkt(HEUTE, "11:00")));
  A = await import("../src/App.jsx");
  SK = await import("../src/komponenten/startkacheln.jsx");
  PJ = await import("../src/pruefung.jsx");
  PL = await import("../server/lib/engine/plan.mjs");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

function betrieb(wie) {
  const m = A.leererMandant("F7-Rest", "pflege");
  const e = m.einheiten[0].id;
  m.personen = ["leitung", "planer", "mitarbeiter"].map((rolle, i) => ({ ...A.zugangsPerson(rolle, e, i + 1), id: rolle }));
  m.abweichungen = {}; m.einstempeln = {};
  for (const d of m.dienstarten) d.mindest = { mo_do: 0, fr: 0, sa: 0, so: 0 };
  if (wie === "fehlt") delete m.dienstarten[0].mindest;
  /* nur Mo–Do festgelegt: Fr, Sa, So ohne Bedarf (Do 05.11. bis Mi 11.11. → 06., 07., 08.11.) */
  if (wie === "teil") m.dienstarten[0].mindest = { mo_do: 0 };
  return m;
}
const sitzFuer = (m) => ({ mandant: m, db: { session: { rolle: "leitung" } }, rolle: "leitung" });

describe("Startkachel „Nächste 7 Tage“", () => {
  it("alle Tage festgelegt: gedeckt, keine Tage ohne Bedarf", () => {
    const l = SK.tageslage(betrieb("voll"), HEUTE);
    expect([l.kommend, l.kommendOhneBedarf]).toEqual([0, 0]);
    expect(SK.naechsteTageText(l)).toBe("gedeckt");
  });
  it("ein Dienst ohne Bedarf: alle 7 Tage ohne Bewertungsgrundlage, nie „gedeckt“", () => {
    const l = SK.tageslage(betrieb("fehlt"), HEUTE);
    expect([l.kommend, l.kommendOhneBedarf]).toEqual([0, 7]);
    expect(SK.naechsteTageText(l)).toBe("Bedarf nicht festgelegt");
  });
  it("teilweise festgelegt: „gedeckt · 3 Tage ohne Bedarf“", () => {
    const l = SK.tageslage(betrieb("teil"), HEUTE);
    expect([l.kommend, l.kommendOhneBedarf]).toEqual([0, 3]);
    expect(SK.naechsteTageText(l)).toBe("gedeckt · 3 Tage ohne Bedarf");
    expect(SK.naechsteTageText({ kommend: 2, kommendOhneBedarf: 1 })).toBe("2 Lücken · 1 Tag ohne Bedarf");
    expect(SK.naechsteTageText({ kommend: 1, kommendOhneBedarf: 0 })).toBe("1 Lücken");
  });
  it("Einheit: Tage mit eingeteiltem Dienst ohne Bereichsbedarf zählen als ohne Bedarf", () => {
    const m = betrieb("voll"); const e = m.einheiten[0].id, da = m.dienstarten[0].id;
    m.einheiten[0].bedarf = { [da]: { mo_do: 0 } };
    const l = SK.einheitsLage(m, e, HEUTE);
    expect(l.kommendOhneBedarf).toBe(3);
    expect(SK.naechsteTageText(l)).toBe("gedeckt · 3 Tage ohne Bedarf");
  });
  it("HeuteImDienst zeigt den Text", () => {
    const m = betrieb("teil");
    const html = renderToStaticMarkup(h(SK.HeuteImDienst, { sitz: sitzFuer(m), lage: SK.tageslage(m, HEUTE), d0: HEUTE, oeffneTag: () => {} }));
    expect(html).toContain("gedeckt · 3 Tage ohne Bedarf");
  });
});

describe("src/pruefung.jsx: eigene besetzung() urteilt über besetzungUrteil", () => {
  it("ohne Bedarf: kein Absturz, bedarfOffen, status „offen“; mit Bedarf wie bisher", () => {
    const m = betrieb("fehlt"); const id = m.dienstarten[0].id;
    const b = PJ.besetzungSelbsttest(m, "2026-11-06")[id];
    expect(b.bedarfOffen).toBe(true);
    expect(b.status).toBe("offen");
    expect(PL.besetzungUrteil(b)).toBe("ohne-grundlage");
    const t = betrieb("teil");
    expect(PJ.besetzungSelbsttest(t, "2026-11-06")[id].status).toBe("offen");
    const g = PJ.besetzungSelbsttest(t, HEUTE)[id];
    expect(g).not.toHaveProperty("bedarfOffen");
    expect(g.status).toBe("ok");
    expect(PL.besetzungUrteil(g)).toBe("ausreichend");
  });
});
