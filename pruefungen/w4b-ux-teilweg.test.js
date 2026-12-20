/* ==========================================================================
   W4-B — UX-Nachbesserungen und Subplaner-Teilweg

   1. Öffentliche Anmeldeseite ruft GET /starten/modus nicht auf, solange
      rechtstexteFreigegeben() false ist (B-03 geschlossen, kein 403-Fehler).
   2. Datei-Sicherung bei „neu laden“ (sicherungInhalt / ausstehendListe)
      listet Protokoll-Anhänge (Zeit/Text) und Personen-Einträge einzeln —
      sowohl aus der Delta-Liste als auch aus der Rumpf-Objektform.
   3. Wechsel auf den Zugangscode einer anderen Person nach Sitzungsende fragt
      vor dem Verwerfen ungespeicherter Änderungen nach (codeSitzungUebernehmen
      + speicherlage.jsx anmeldenUndSenden).
   4. Schichtverantwortung (subplaner) schickt auf dem Teilweg kein unnötiges
      protokoll-Feld mit (kein Rückfall auf Voll-PUT bei Antrag entscheiden),
      ohne ANHANG_ROLLEN auszuweiten.
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import * as T from "../src/app/teilkonflikt.js";
import * as W from "../src/app/teilweg-steuerung.js";
import { ausstehendListe } from "../src/ansichten/teilkonflikt.jsx";
import { rechtstexteFreigegeben } from "../src/konto.jsx";
import { ANHANG_ROLLEN } from "../server/lib/teilweg.mjs";

const lies = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const V = (c) => c.repeat(32);

describe("1. GET /starten/modus nur bei freigegebenen Rechtstexten", () => {
  const main = lies("../src/main.jsx");
  const vonSelbst = main.indexOf("function SelbstStarten(");
  const selbst = main.slice(vonSelbst, main.indexOf("\nfunction ", vonSelbst + 10));
  const einstieg = main.slice(main.indexOf("function Einstieg("));

  it("B-03 bleibt geschlossen und beide Effekte überspringen fetch ohne Freigabe", () => {
    expect(rechtstexteFreigegeben()).toBe(false);
    expect(main).toMatch(/import \{[^}]*rechtstexteFreigegeben[^}]*\} from "\.\/konto\.jsx";/);
    expect(selbst).toContain("useState(() => (rechtstexteFreigegeben() ? undefined : null))");
    expect(selbst).toMatch(/if \(!rechtstexteFreigegeben\(\)\) return undefined;\s+let weg = false;\s+fetch\("\/starten\/modus"\)/);
    expect(einstieg).toMatch(/if \(!rechtstexteFreigegeben\(\)\) return undefined;\s+let weg = false;\s+fetch\("\/starten\/modus"\)/);
  });
});

describe("2. Sicherung und ausstehendListe: Protokoll- und Personen-Einträge einzeln", () => {
  const p1 = { id: "p1", vorname: "Mia", nachname: "Muster" };
  const p2 = { id: "p2", vorname: "Ben", nachname: "Beispiel" };
  const p3 = { id: "p3", vorname: "Lea", nachname: "Lauf" };
  const lg1 = { id: "l_1", zeit: "18.12.2026, 09:15", text: "Antrag genehmigt" };
  const lg2 = { id: "l_2", zeit: "18.12.2026, 09:20", text: "Person angelegt" };
  const betrieb = () => ({ id: "m1", name: "Haus", personen: [p2, p3], abweichungen: {}, erfassung: {}, anfragen: [], protokoll: [] });
  const basisTeil = (aus) => ({ format: 1, epoche: "e0e0e0e0", mandantId: "m1", phase: "neuLaden", unklar: [], konflikte: [], wahl: {}, mischen: [],
    basis: betrieb(), versionen: {}, ausstehendBeiNeuLaden: aus });

  it("Delta-Liste (deltaBilden): einzeln in JSON-Sicherung und ausstehendListe", () => {
    const aus = {
      kern: {},
      zellen: [],
      anhaengen: [
        { feld: "protokoll", id: lg1.id, eintrag: lg1 },
        { feld: "protokoll", id: lg2.id, eintrag: lg2 },
      ],
      eintraege: [
        { feld: "personen", id: "p1", alt: null, neu: p1 },
        { feld: "personen", id: "p2", alt: p2, neu: { ...p2, funktion: "Pflege" } },
        { feld: "personen", id: "p3", alt: p3, neu: null },
      ],
    };
    const z = basisTeil(aus);
    const s = W.sicherungInhalt(z, { session: { mandantId: "m1" }, mandanten: [betrieb()] }, "2026-12-18T10:00:00.000Z");
    expect(s.ausstehend.anhaengen.protokoll).toEqual([lg1, lg2]);
    expect(s.ausstehend.eintraege.personen).toEqual([
      { id: "p1", alt: null, neu: p1 },
      { id: "p2", alt: p2, neu: { ...p2, funktion: "Pflege" } },
      { id: "p3", alt: p3, neu: null },
    ]);
    expect(JSON.stringify(s)).not.toContain("session");
    expect(ausstehendListe(z, betrieb())).toEqual([
      "Protokoll (18.12.2026, 09:15): Antrag genehmigt",
      "Protokoll (18.12.2026, 09:20): Person angelegt",
      "Person Mia Muster (angelegt)",
      "Person Ben Beispiel (geändert)",
      "Person Lea Lauf (entfernt)",
    ]);
  });

  it("Rumpf-Objektform (anhaengen.protokoll / eintraege.personen): ebenso einzeln aufgeführt", () => {
    const aus = {
      anhaengen: { protokoll: [lg1, lg2] },
      eintraege: { personen: [{ id: "p1", alt: null, neu: p1 }] },
    };
    const z = basisTeil(aus);
    const s = W.sicherungInhalt(z, { mandanten: [betrieb()] }, "2026-12-18T10:00:00.000Z");
    expect(s.ausstehend.anhaengen.protokoll).toEqual([lg1, lg2]);
    expect(s.ausstehend.eintraege.personen).toEqual([{ id: "p1", alt: null, neu: p1 }]);
    expect(ausstehendListe(z, betrieb())).toEqual([
      "Protokoll (18.12.2026, 09:15): Antrag genehmigt",
      "Protokoll (18.12.2026, 09:20): Person angelegt",
      "Person Mia Muster (angelegt)",
    ]);
  });
});

describe("3a. Sitzungswechsel mit anderem Zugangscode: erst Rückfrage, dann verwerfen", () => {
  const antwort = (status, daten) => ({ status, ok: status < 300, headers: { get: () => null }, json: async () => daten, text: async () => "" });
  const stand = (notiz = "a") => ({ mandanten: [{ id: "m1", personen: [], notiz }], session: { mandantId: "m1" } });
  let SP, aufrufe;

  beforeEach(async () => {
    vi.resetModules();
    aufrufe = [];
    const ablage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
    vi.stubGlobal("sessionStorage", ablage());
    vi.stubGlobal("localStorage", ablage());
    vi.stubGlobal("window", { addEventListener: () => {}, confirm: vi.fn(() => false), location: { reload: () => {} } });
    vi.stubGlobal("document", { addEventListener: () => {}, visibilityState: "visible" });
    SP = await import("../src/speicher.js");
  });
  afterEach(() => vi.unstubAllGlobals());

  async function sitzungAbgelaufen(inhaberNeu) {
    let tot = false;
    let tokNr = 0;
    vi.stubGlobal("fetch", vi.fn(async (url, opt = {}) => {
      aufrufe.push({ url, opt });
      const auth = (opt.headers || {}).authorization;
      if (url === "/api/anmelden") return antwort(200, { token: tokNr++ === 0 ? "alt-tok" : "neu-tok", rolle: "leitung", person: tokNr === 1 ? "p1" : "p2" });
      if (url === "/api/abmelden") return antwort(200, {});
      if (opt.method === "PUT") return tot ? antwort(401, {}) : antwort(200, { etag: "8" });
      return antwort(200, { etag: "7", bestand: stand(), inhaber: auth === "Bearer neu-tok" ? inhaberNeu : "inhaber-a", rolle: "leitung", person: "p1" });
    }));
    await SP.anmelden("ALT-CODE", false);
    await SP.lies();
    tot = true;
    await SP.schreib(stand("ungespeichert"), { sofort: true, onFehler: () => {} });
    expect(SP.ausstehend().art).toBe("abgemeldet");
    tot = false;
    aufrufe.length = 0;
  }

  it("anderer Inhaber + Abbrechen: nichts verworfen, nichts gesendet, neue Sitzung beendet", async () => {
    await sitzungAbgelaufen("inhaber-b");
    const bestaetige = vi.fn(() => false);
    const erg = await SP.codeSitzungUebernehmen("ANDERER-CODE", false, undefined, bestaetige);
    expect(erg).toBe("abgebrochen");
    expect(bestaetige).toHaveBeenCalledTimes(1);
    expect(SP.angemeldet()).toBe(false);
    expect(SP.ausstehenderBestand().mandanten[0].notiz).toBe("ungespeichert");
    expect(aufrufe.some((a) => a.url === "/api/abmelden" && a.opt.headers.authorization === "Bearer neu-tok")).toBe(true);
    expect(aufrufe.some((a) => a.opt.method === "PUT")).toBe(false);
  });

  it("anderer Inhaber + Bestätigen: altes verworfen, neue Sitzung übernommen, nichts Altes gesendet", async () => {
    await sitzungAbgelaufen("inhaber-b");
    const bestaetige = vi.fn(() => true);
    const erg = await SP.codeSitzungUebernehmen("ANDERER-CODE", false, undefined, bestaetige);
    expect(erg).toBe("fremd");
    expect(bestaetige).toHaveBeenCalledTimes(1);
    expect(SP.angemeldet()).toBe(true);
    expect(SP.ausstehenderBestand()).toBeNull();
    expect(aufrufe.some((a) => a.opt.method === "PUT")).toBe(false);
  });

  it("gleicher Inhaber: keine Rückfrage, anschließendes nochmalSchreiben speichert", async () => {
    await sitzungAbgelaufen("inhaber-a");
    const bestaetige = vi.fn(() => false);
    const erg = await SP.codeSitzungUebernehmen("GLEICHER-CODE", false, undefined, bestaetige);
    expect(erg).toBe("ok");
    expect(bestaetige).not.toHaveBeenCalled();
    expect(await SP.nochmalSchreiben()).toEqual({ ok: true });
    expect(aufrufe.filter((a) => a.opt.method === "PUT")).toHaveLength(1);
  });

  it("speicherlage.jsx nutzt codeSitzungUebernehmen mit Crystal-1.5-Bestätigungsdialog", () => {
    const q = lies("../src/ansichten/speicherlage.jsx");
    expect(q).toContain("SP.codeSitzungUebernehmen(");
    expect(q).toContain("bestaetigeDialog(");
    expect(q).not.toContain("window.confirm");
    expect(q).toContain('ergAn === "abgebrochen"');
    expect(q).not.toContain("SP.anmelden(");
  });
});

describe("3b. Subplaner-Protokollweg auf dem Teilweg (ohne Rechteausweitung)", () => {
  const antrag = (status) => ({ id: "r-1", personId: "a1", typ: "abwesenheit", status });
  const protokollEintrag = { id: "l-sv-1", zeit: "18.12.2026, 10:00:00", text: "Antrag entschieden" };
  const betrieb = (anfragen, protokoll = []) => ({
    id: "m1", name: "Haus", personen: [{ id: "a1", vorname: "Ana", nachname: "Alt" }],
    abweichungen: {}, erfassung: {}, anfragen, protokoll,
  });

  it("ANHANG_ROLLEN bleibt unverändert (keine Rechteausweitung für subplaner)", () => {
    expect([...ANHANG_ROLLEN]).toEqual(["leitung", "planer", "kunde"]);
  });

  it("subplaner (Antrag entscheiden mit lokalem protokoll-Eintrag): kein Rückfall feld:protokoll", () => {
    for (const eintraege of [undefined, ["anfragen"]]) {
      const z = T.teilwegStart({
        bestand: { session: { mandantId: "m1", rolle: "subplaner" }, mandanten: [betrieb([antrag("offen")], [])] },
        etag: 3,
        teile: { format: 1, epoche: "e0e0e0e0", versionen: { "kern:anfragen": V("a") }, ...(eintraege ? { eintraege } : {}) },
      }, "m1", "subplaner");
      const r = T.deltaBilden(z, betrieb([antrag("genehmigt")], [protokollEintrag]));
      expect(r.voll).toBeUndefined();
      expect(JSON.stringify(r.delta)).not.toContain("protokoll");
      if (eintraege) expect(r.delta.eintraege).toEqual([{ feld: "anfragen", id: "r-1", alt: antrag("offen"), neu: antrag("genehmigt") }]);
      else expect(r.delta.kern).toHaveProperty("anfragen");
    }
  });

  it("leitung ohne Fähigkeit teile.anhaengen bleibt unverändert beim Rückfall feld:protokoll", () => {
    const z = T.teilwegStart({
      bestand: { session: { mandantId: "m1", rolle: "leitung" }, mandanten: [betrieb([antrag("offen")], [])] },
      etag: 3,
      teile: { format: 1, epoche: "e0e0e0e0", versionen: { "kern:anfragen": V("a") } },
    }, "m1", "leitung");
    expect(T.deltaBilden(z, betrieb([antrag("offen")], [protokollEintrag]))).toEqual({ voll: "feld:protokoll" });
  });
});
