/* ==========================================================================
   WP-19.7 — Oberfläche zu GD-B1 und GD-B2 (Nachweis 6.2). Nur synthetische Daten.
   GD-B1  Das Pausenfeld beim zweiten „Ausstempeln“ ist die Pause des ganzen Tages und wird mit der schon erfassten Pause vorbelegt
          (Ist-Zeit, sonst Stempel des ersten Paars, sonst Dienstart) — ein unberührter Vorgabewert überschreibt keine abweichende Angabe.
   GD-B2  Die Liste der Leitung („Stempel brauchen eine Korrektur“) nennt den Tag mit fehlendem zweiten Paar wie der Monatsabschluss.
   ========================================================================== */
import { describe, it, expect, beforeAll } from "vitest";

const TAG = "2026-11-03";
const GET = { id: "G", name: "Geteilt", start: "07:00", ende: "11:00", pause: 30, zweiterAbschnitt: { start: "16:00", ende: "20:00" } };
const FRUEH = { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 };
const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv", wochenstunden: 40,
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const betrieb = (extra = {}, modul = true) => ({ id: "m1", name: "Klinik", status: "aktiv", tarif: "pro", branche: "klinik", pakete: ["klinik"],
  einstellungen: { ruhezeit: 11, maxFolge: 6, ...(modul ? { branchenmodule: { geteilterdienst: { an: true } } } : {}) },
  einheiten: [{ id: "e1", name: "Station 1", versatzTage: 0 }], standorte: [], dienstarten: [GET, FRUEH], zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"] },
  anker: "2026-01-05", qualifikationen: [], kompetenzen: [], betriebsmittel: [], personen: [person("l1", "leitung"), person("a1"), person("a2")],
  abweichungen: { [`a1|${TAG}`]: "G", [`a2|${TAG}`]: "F" }, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [],
  erfassung: {}, einstempeln: {}, ...extra });

describe("GD-B1 Pausenfeld beim zweiten Ausstempeln", () => {
  let pauseVorgabe, PauseFeld, h, render;
  beforeAll(async () => {
    ({ pauseVorgabe, PauseFeld } = await import("../src/ansichten/stempeluhr.jsx"));
    ({ createElement: h } = await import("react"));
    ({ renderToStaticMarkup: render } = await import("react-dom/server"));
  }, 120000);
  const p = { id: "a1" };
  it("erstes Paar: wie bisher die Pause der Dienstart", () => {
    expect(pauseVorgabe(betrieb({ erfassung: { [`a1|${TAG}`]: { pause: 15 } } }), p, TAG)).toBe("30");
    expect(pauseVorgabe(betrieb({ erfassung: { [`a1|${TAG}`]: { pause: 15 } } }), p, TAG, 1)).toBe("30");
  });
  it("zweites Paar: die schon erfasste Tagespause (Ist-Zeit vor Stempel des ersten Paars), sonst die der Dienstart", () => {
    expect(pauseVorgabe(betrieb({ erfassung: { [`a1|${TAG}`]: { pause: 15 } }, einstempeln: { [`a1|${TAG}`]: { pause: 20 } } }), p, TAG, 2)).toBe("15");
    expect(pauseVorgabe(betrieb({ erfassung: { [`a1|${TAG}`]: { pause: 0 } } }), p, TAG, 2)).toBe("0");
    expect(pauseVorgabe(betrieb({ einstempeln: { [`a1|${TAG}`]: { pause: 20 } } }), p, TAG, 2)).toBe("20");
    expect(pauseVorgabe(betrieb(), p, TAG, 2)).toBe("30");
  });
  it("das Feld heißt beim zweiten Paar „Pause des Tages“; beim ersten unverändert (Beschriftung bleibt „Pause in Minuten“)", () => {
    expect(render(h(PauseFeld, { wert: "30", setWert() {} }))).toContain('aria-label="Pause in Minuten"');
    const z = render(h(PauseFeld, { wert: "30", setWert() {}, tag: true }));
    expect(z).toContain('aria-label="Pause des Tages in Minuten"');
    expect(z).toContain("Pause des Tages (min)");
  });
});

describe("GD-B2 Liste der Leitung", () => {
  let h, render, KO;
  beforeAll(async () => {
    ({ createElement: h } = await import("react"));
    ({ renderToStaticMarkup: render } = await import("react-dom/server"));
    KO = await import("../src/ansichten/korrekturoffene.jsx");
  }, 120000);
  const text = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const liste = (m) => text(render(h(KO.KorrekturOffene, { sitz: { mandant: m, rolle: "leitung", session: { rolle: "leitung" }, person: { id: "l1" } }, ym: "2026-11",
    akt: new Proxy({}, { get: () => () => {} }) })));
  const erstes = { start: "07:00", ende: "11:00" };
  it("nur das erste Paar eines geplanten geteilten Dienstes: gelistet mit „zweites Stempelpaar fehlt“", () => {
    const t = liste(betrieb({ einstempeln: { [`a1|${TAG}`]: erstes }, erfassung: { [`a1|${TAG}`]: { ...erstes, bestaetigt: true, grund: "" } } }));
    expect(t).toContain("1 Stempel braucht eine Korrektur");
    expect(t).toContain("zweites Stempelpaar fehlt");
  });
  it("nicht gelistet: ungeteilter Dienst, vollständige Paare, korrigierte Ist-Zeit, Modul aus", () => {
    const frueh = { start: "06:00", ende: "14:00" };
    expect(liste(betrieb({ einstempeln: { [`a2|${TAG}`]: frueh }, erfassung: { [`a2|${TAG}`]: { ...frueh, bestaetigt: true } } }))).toBe("");
    expect(liste(betrieb({ einstempeln: { [`a1|${TAG}`]: { ...erstes, abschnitt2: { start: "16:00", ende: "20:00" } } },
      erfassung: { [`a1|${TAG}`]: { ...erstes, bestaetigt: true, zweiterAbschnitt: { start: "16:00", ende: "20:00" } } } }))).toBe("");
    expect(liste(betrieb({ einstempeln: { [`a1|${TAG}`]: erstes }, erfassung: { [`a1|${TAG}`]: { ...erstes, bestaetigt: true, korrigiert: true } } }))).toBe("");
    expect(liste(betrieb({ einstempeln: { [`a1|${TAG}`]: erstes }, erfassung: { [`a1|${TAG}`]: { ...erstes, bestaetigt: true } } }, false))).toBe("");
  });
});
