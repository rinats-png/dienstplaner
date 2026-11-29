/* ==========================================================================
   RUHEZEIT-EINSTELLUNG ABSICHERN (WP-22, Betreiberentscheidung 2026-11-29)

   Befund (Review #621): Die Einstellung `einstellungen.ruhezeit` senkte still die gesetzliche Grenze, wenn
   sie unter 11 lag; fehlte sie oder war sie ungültig, entstand in der Planprüfung GAR KEIN Ruhezeitbefund.
   Entscheidung: eine Rechnung ruhezeitLage (server/lib/regelwerk.mjs) für jede Ruhezeitprüfung —
   fehlend/ungültig (nicht numerisch, nicht endlich, ≤ 0, über 24) → 11 h; unter 11 → 11 h (keine belegte
   Ausnahme; Ausnahmen separat: docs/acc45/KONZEPT-ARBEITSZEIT-AUSNAHMEN.md); 11 bis 24 → Einstellung.

   Geprüft (nur synthetische Daten; PLANER_AN / PLANER_AGGREGATE_AN bleiben AUS):
   R1  ruhezeitLage / ruhezeitWirksam / ruhezeitStufe: Matrix der Einstellungen, Hinweistext ohne Personenbezug.
   R2  Gleichlauf: dieselbe Schichtfolge (Ruhe 8 / 10,5 / 11,5 / 12,5 h) durch Befund (pruefen),
       Einsatzprüfung (hindernisBefunde), Planer-Prüfstand (nachpruefen), Verbessern (planVerbessern) und
       Ersatzsuche (ersatzKandidaten) — für jede Einstellung dieselbe Entscheidung wie die Erwartung.
   R3  Hinweis im Befund, wenn die Einstellung angehoben wurde; ohne Anhebung kein Zusatz.
   R4  Ist-Zeiten (regelHinweise) und ruhezeitVerletzt: dieselbe Grenze.
   Aufruf: npx vitest run pruefungen/ruhezeit-einstellung.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { ruhezeitLage, ruhezeitWirksam, ruhezeitVerletzt, RUHEZEIT_GESETZ, RUHEZEIT_EINSTELLUNG_MAX, addDays } from "../server/lib/regelwerk.mjs";
import { ruhezeitStufe, RUHEZEIT_GESETZ as GESETZ_FACH } from "../server/lib/fachpruefung.mjs";
import { pruefen } from "../server/lib/engine/befunde.mjs";
import { hindernisBefunde } from "../server/lib/engine/einsatz.mjs";
import { nachpruefen, PLANER_AN } from "../server/lib/engine/planer.mjs";
import { PLANER_AGGREGATE_AN } from "../server/lib/engine/planeraggregate.mjs";
import { planVerbessern } from "../server/lib/engine/planer-verbessern.mjs";
import { ersatzKandidaten } from "../server/lib/engine/ersatzfakten.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { neuesVorgabenBudget } from "../server/lib/vorgabenwirkung.mjs";
import { regelHinweise } from "../server/lib/zeitregeln.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";

vi.setConfig({ testTimeout: 180000 });
const HEUTE = "2026-11-20";
beforeAll(() => { vi.useFakeTimers({ now: new Date(`${HEUTE}T10:00:00Z`), toFake: ["Date"] }); });
afterAll(() => { vi.useRealTimers(); });

/* ---------- R1: die eine Rechnung ---------- */
/** [Einstellung, wirksame Stunden, angehoben] */
const MATRIX = [
  [undefined, 11, "fehlt"], [null, 11, "fehlt"], ["", 11, "fehlt"], ["  ", 11, "fehlt"],
  [0, 11, "ungueltig"], [-1, 11, "ungueltig"], [NaN, 11, "ungueltig"], ["abc", 11, "ungueltig"], [Infinity, 11, "ungueltig"],
  [true, 11, "ungueltig"], [{}, 11, "ungueltig"], [24.5, 11, "ungueltig"], [100, 11, "ungueltig"], [660, 11, "ungueltig"],
  [8, 11, "unter"], [10, 11, "unter"], [10.99, 11, "unter"], ["10", 11, "unter"],
  [11, 11, null], [12, 12, null], ["12", 12, null], [13.5, 13.5, null], [24, 24, null],
];

describe("R1: ruhezeitLage — fehlend, ungültig oder unter 11 h ergibt 11 h; strenger bleibt", () => {
  it("Konstanten: 11 h Gesetz (eine Quelle, fachpruefung reicht weiter), Obergrenze 24 h", () => {
    expect(RUHEZEIT_GESETZ).toBe(11);
    expect(GESETZ_FACH).toBe(RUHEZEIT_GESETZ);
    expect(RUHEZEIT_EINSTELLUNG_MAX).toBe(24);
  });
  it.each(MATRIX)("Einstellung %j → %d h (%s)", (e, h, an) => {
    const l = ruhezeitLage(e);
    expect(l.stunden).toBe(h);
    expect(l.angehoben).toBe(an);
    expect(ruhezeitWirksam(e)).toBe(h);
    if (an === null) expect(l.hinweis).toBe(null);
    else {
      expect(l.hinweis).toMatch(/^Einstellung Ruhezeit .*(fehlt|ungültig|unter 11 h); gesetzliche 11 h angewendet$/);
      expect(l.hinweis.length).toBeLessThan(90);
    }
  });
  it("Hinweistexte genau (Wert nur, wenn er eine endliche Zahl ist)", () => {
    expect(ruhezeitLage(undefined).hinweis).toBe("Einstellung Ruhezeit fehlt; gesetzliche 11 h angewendet");
    expect(ruhezeitLage(10).hinweis).toBe("Einstellung Ruhezeit 10 h unter 11 h; gesetzliche 11 h angewendet");
    expect(ruhezeitLage(10.5).hinweis).toBe("Einstellung Ruhezeit 10,5 h unter 11 h; gesetzliche 11 h angewendet");
    expect(ruhezeitLage(100).hinweis).toBe("Einstellung Ruhezeit 100 h ungültig; gesetzliche 11 h angewendet");
    expect(ruhezeitLage("abc").hinweis).toBe("Einstellung Ruhezeit ungültig; gesetzliche 11 h angewendet");
    expect(ruhezeitLage(-1).hinweis).toBe("Einstellung Ruhezeit -1 h ungültig; gesetzliche 11 h angewendet");
  });
  it("ruhezeitStufe: unter 11 h immer „recht“, bis zur wirksamen Grenze „achtung“", () => {
    for (const [e, h] of MATRIX) {
      expect(ruhezeitStufe(10.5, e), String(e)).toBe("recht");
      expect(ruhezeitStufe(11.5, e), String(e)).toBe(h > 11.5 ? "achtung" : null);
      expect(ruhezeitStufe(h, e), String(e)).toBe(null);
    }
    expect(ruhezeitStufe(0, undefined)).toBe("recht");
    expect(ruhezeitStufe(-3, -1)).toBe("recht");
  });
});

/* ---------- R2: derselbe Plan durch alle Prüfpfade ---------- */
const D = "2026-12-08";          // Dienstag, nach HEUTE, Monat offen
const YM = D.slice(0, 7);
/** Dienst am Vortag mit Ende E; Frühdienst F am Tag D um 06:00: Ruhe = 30 − E Stunden. */
const VORTAG = { S: 8, V105: 10.5, V115: 11.5, V125: 12.5 };
const ENDE = { V105: ["11:30", "19:30"], V115: ["10:30", "18:30"], V125: ["09:30", "17:30"] };

function betrieb(einstellung) {
  const m = baueLeerenBetrieb({ name: "Testbetrieb Ruhezeit", branche: "pflege", email: "test@example.org", land: "HE", raum: "r-test" }).mandanten[0];
  const e = m.einheiten[0].id;
  const s = m.dienstarten.find((x) => x.id === "S");
  for (const [id, [start, ende]] of Object.entries(ENDE)) m.dienstarten.push({ ...structuredClone(s), id, kurz: id, name: `Dienst ${id}`, start, ende });
  m.personen = Array.from({ length: 4 }, (_, i) => ({ id: `tp-${2000 + i}`, vorname: "Testvorname", nachname: `Testname${i}`, geburtstag: "1980-05-05",
    eintritt: "2020-01-01", zugehoerigkeit: [{ einheitId: e, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: [] }));
  if (einstellung === "__fehlt__") delete m.einstellungen.ruhezeit; else m.einstellungen.ruhezeit = einstellung;
  return m;
}
const P0 = "tp-2000";
const EINSTELLUNGEN = [["fehlt", "__fehlt__"], ["0", 0], ["-1", -1], ["NaN", NaN], ["abc", "abc"], ["8", 8], ["10", 10], ["11", 11], ["12", 12], ["100", 100]];
const wirksamFuer = (e) => (e === "__fehlt__" ? 11 : ruhezeitWirksam(e));

/** Entscheidung je Prüfpfad für „Vortag v, Frühdienst am D“: Befund ja/nein (und Gesetz ja/nein, wo der Pfad es trennt). */
function entscheidungen(einstellung, v) {
  const bestand = betrieb(einstellung);
  bestand.abweichungen[`${P0}|${addDays(D, -1)}`] = v;
  const stand = structuredClone(bestand);
  stand.abweichungen[`${P0}|${D}`] = "F";
  const p = bestand.personen[0];
  const F = bestand.dienstarten.find((x) => x.id === "F");
  return mitTagesdatum(HEUTE, () => {
    const befund = pruefen(stand, D, D).filter((b) => b.art === "ruhezeit" && b.personId === P0);
    const einsatz = hindernisBefunde(bestand, p, D, F, { vorgabenBudget: neuesVorgabenBudget() })
      .filter((b) => b.regel === "ruhezeitGesetz" || b.regel === "ruhezeitBetrieb");
    const planer = nachpruefen(bestand, stand, [{ personId: P0, datum: D, dienstId: "F" }], neuesVorgabenBudget());
    const verb = planVerbessern(stand, YM, { heute: HEUTE });
    const ersatz = ersatzKandidaten(bestand, D, "F");
    const nahe = ersatz.nahe.find((k) => k.personId === P0);
    return { befund, einsatz, planer, verb, ersatz, nahe };
  });
}

describe("R2: Gleichlauf — Befund, Einsatzprüfung, Planer-Prüfstand, Verbessern, Ersatzsuche", () => {
  it("die Schalter bleiben aus", () => { expect(PLANER_AN).toBe(false); expect(PLANER_AGGREGATE_AN).toBe(false); });

  it.each(EINSTELLUNGEN)("Einstellung %s: jede Ruhe gegen dieselbe wirksame Grenze, in jedem Pfad dieselbe Entscheidung", (_n, e) => {
    const grenze = wirksamFuer(e);
    for (const [v, ruhe] of Object.entries(VORTAG)) {
      const r = entscheidungen(e, v);
      const soll = ruhe < grenze;
      const gesetz = ruhe < RUHEZEIT_GESETZ;
      const ctx = `${String(e)} / ${v} (${ruhe} h)`;
      const ist = {
        befund: r.befund.length > 0,
        einsatz: r.einsatz.length > 0,
        planerSperrt: r.planer.durch === false,
        verbessernKonflikt: r.verb.ok === true && r.verb.konflikte > 0,
        ersatzHindert: !r.ersatz.direkt.some((k) => k.personId === P0),
      };
      expect(ist, ctx).toEqual({ befund: soll, einsatz: soll, planerSperrt: soll, verbessernKonflikt: soll, ersatzHindert: soll });
      /* Rechtsstufe: unter 11 h immer Gesetz, sonst Betrieb. */
      if (soll) {
        expect(r.einsatz[0].regel, ctx).toBe(gesetz ? "ruhezeitGesetz" : "ruhezeitBetrieb");
        expect(r.planer.gesetz > 0, ctx).toBe(gesetz);
        expect(r.nahe, ctx).toMatchObject({ hinderung: gesetz ? "ruhezeitGesetz" : "ruhezeitBetrieb", spielraumMin: Math.round((grenze - ruhe) * 60) });
      } else {
        expect(r.planer, ctx).toMatchObject({ durch: true, gesetz: 0 });
        expect(r.nahe, ctx).toBeUndefined();
      }
    }
  });
});

describe("R3: Hinweis im Befund, wenn die Einstellung angehoben wurde", () => {
  it.each(EINSTELLUNGEN)("Einstellung %s", (_n, e) => {
    const r = entscheidungen(e, "V105");
    const l = ruhezeitLage(e === "__fehlt__" ? undefined : e);
    expect(r.befund).toHaveLength(1);
    expect(r.einsatz).toHaveLength(1);
    if (l.hinweis) {
      expect(r.befund[0].text.endsWith(` — ${l.hinweis}`)).toBe(true);
      expect(r.einsatz[0].text.endsWith(` — ${l.hinweis}`)).toBe(true);
    } else {
      expect(r.befund[0].text).not.toContain("Einstellung Ruhezeit");
      expect(r.einsatz[0].text).not.toContain("Einstellung Ruhezeit");
    }
    /* Kein Personenbezug im Hinweis (der Befundtitel trägt den Namen wie bisher, der Zusatz nicht). */
    if (l.hinweis) expect(/Testname|Testvorname|tp-/.test(l.hinweis)).toBe(false);
  });
  it("strengere Einstellung: Quelle nennt die wirksame Grenze des Betriebs", () => {
    const r = entscheidungen(12, "V115");
    expect(r.einsatz[0]).toMatchObject({ regel: "ruhezeitBetrieb", quelle: "Ruhezeit 12,0 h laut Tarif oder Betrieb" });
  });
});

describe("R4: Ist-Zeiten und ruhezeitVerletzt rechnen mit derselben Grenze", () => {
  const ist = (einstellung) => {
    const m = betrieb(einstellung);
    m.erfassung = { [`${P0}|${addDays(D, -1)}`]: { start: "11:30", ende: "19:30", bestaetigt: true } };   // Ruhe 10,5 h
    return regelHinweise(m, P0, D, { start: "06:00", ende: "14:00", pause: 30 }).filter((h) => h.code === "RUHEZEIT");
  };
  it.each(EINSTELLUNGEN)("Einstellung %s: 10,5 h Ruhe ist ein Hinweis mit „nötig: 11 h“ (12: 12 h)", (_n, e) => {
    const h = ist(e);
    expect(h).toHaveLength(1);
    expect(h[0].text).toContain(`nötig: ${wirksamFuer(e)} h`);
    const l = ruhezeitLage(e === "__fehlt__" ? undefined : e);
    expect(h[0].text.includes("Einstellung Ruhezeit")).toBe(!!l.hinweis);
  });
  it("ruhezeitVerletzt: 10,5 h verletzt bei jeder Einstellung; 11,5 h nur bei strengerer", () => {
    const V = { start: "11:30", ende: "19:30", pause: 30 }, W = { start: "10:30", ende: "18:30", pause: 30 }, F = { start: "06:00", ende: "14:00", pause: 30 };
    for (const [, e] of EINSTELLUNGEN) {
      const einst = e === "__fehlt__" ? {} : { ruhezeit: e };
      expect(ruhezeitVerletzt(einst, "2026-08-03", V, F), String(e)).toBe(true);
      expect(ruhezeitVerletzt(einst, "2026-08-03", W, F), String(e)).toBe(wirksamFuer(e) > 11.5);
    }
    expect(ruhezeitVerletzt(undefined, "2026-08-03", V, F)).toBe(true);
  });
});
