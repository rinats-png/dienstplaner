/* ==========================================================================
   WP-19.7 — Oberfläche zu GD-B1 und GD-B2 (Nachweis 6.2). Nur synthetische Daten.
   GD-B1  Das Pausenfeld beim zweiten „Ausstempeln“ ist die Pause des ganzen Tages und wird mit der schon erfassten Pause vorbelegt
          (Ist-Zeit, sonst Stempel des ersten Paars, sonst Dienstart) — ein unberührter Vorgabewert überschreibt keine abweichende Angabe.
   GD-B2  Die Liste der Leitung („Stempel brauchen eine Korrektur“) nennt den Tag mit fehlendem zweiten Paar wie der Monatsabschluss.
   ========================================================================== */
import { describe, it, expect, beforeAll } from "vitest";
import { pauseZuLang } from "../server/lib/zeitregeln.mjs";
import { erfassungPauseFehler } from "../server/lib/gestalt.mjs";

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
  it("Offline-Puffer: das noch wartende erste „Gehen“ trägt seine Pause — das zweite Ausstempeln ersetzt sie nicht still durch die der Dienstart", () => {
    const wartend = (art, uhr, extra = {}) => ({ id: `e-${art}-${uhr}`, zustand: "wartet", art, datum: TAG, erfasstAm: `${TAG}T${uhr}Z`, ...extra });
    const m = betrieb({ einstempeln: { [`a1|${TAG}`]: { start: "07:00", startAm: `${TAG}T06:00:00Z` } } });   // der Server kennt nur den Beginn
    const puffer = [wartend("ende", "10:00:00", { pause: 15 }), wartend("start", "15:00:00", { pause: null })];
    expect(pauseVorgabe(m, p, TAG, 2, puffer)).toBe("15");
    expect(pauseVorgabe(m, p, TAG, 2, [wartend("ende", "10:00:00", { pause: null }), wartend("start", "15:00:00")])).toBe("30");   // ohne Angabe: Dienstart
    expect(pauseVorgabe(m, p, TAG, 1, puffer)).toBe("30");                                                                      // erstes Paar wie bisher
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
  it("Korrekturformular beim fehlenden zweiten Paar: leere Felder für den zweiten Abschnitt; beide leer ergibt null („nur ein Paar gewollt“)", async () => {
    const t = await import("../src/ansichten/korrekturoffene.jsx");
    const K = await import("../src/ansichten/korrekturen.jsx");
    expect(t.zweiterVorgabe(erstes, { ...erstes, bestaetigt: true }, true)).toEqual({ start: "", ende: "" });
    expect(t.zweiterVorgabe(erstes, { ...erstes, bestaetigt: true }, false)).toBeUndefined();
    expect(t.zweiterVorgabe(erstes, { zweiterAbschnitt: { start: "16:00", ende: "20:00" } }, true)).toEqual({ start: "16:00", ende: "20:00" });
    const html = render(h(K.ZeitFormular, { start: "07:00", ende: "11:00", zweiter: t.zweiterVorgabe(erstes, null, true), knopf: "Korrektur speichern", onSenden() {} }));
    expect(html).toContain('aria-label="2. Abschnitt Beginn"');
    expect(K.zweiterAusFormular({ z2start: "", z2ende: "" }, true)).toBeNull();
    expect(K.zweiterAusFormular({ z2start: "16:00", z2ende: "20:00" }, true)).toEqual({ start: "16:00", ende: "20:00" });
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

describe("GD-B1 Pausengrenze mit beiden Abschnitten (pauseZuLang, Bestandsprüfung)", () => {
  const zweiter = { start: "10:00", ende: "10:30" };
  it("die Anwesenheit sind beide Abschnitte (20 + 30 min): 49 zu kurz für die Grenze, 50 erreicht sie; ein unpassender zweiter Abschnitt zählt nicht", () => {
    expect(pauseZuLang("06:00", "06:20", 49, TAG)).toBe(true);                  // nur das erste Paar
    expect(pauseZuLang("06:00", "06:20", 49, TAG, zweiter)).toBe(false);
    expect(pauseZuLang("06:00", "06:20", 50, TAG, zweiter)).toBe(true);
    expect(pauseZuLang("06:00", "06:20", 49, TAG, { start: "06:10", ende: "10:30" })).toBe(true);   // überschneidet: außer Betracht
    expect(pauseZuLang("06:00", "06:20", 49, TAG, null)).toBe(true);
  });
  it("Bestandsprüfung einer Ist-Zeit mit zweitem Abschnitt und Pause 49: gültig; ohne den Abschnitt ungültig", () => {
    const mit = (e) => ({ mandanten: [{ id: "m1", erfassung: { [`a1|${TAG}`]: e } }] });
    const erf = { start: "06:00", ende: "06:20", bestaetigt: true, pause: 49 };
    expect(erfassungPauseFehler(mit({ ...erf, zweiterAbschnitt: zweiter }))).toBeNull();
    expect(erfassungPauseFehler(mit(erf))).toMatchObject({ code: "PAUSE_UNGUELTIG" });
  });
});
