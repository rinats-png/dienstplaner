/* ==========================================================================
   Preisversion als Serverfelder (W14 M-2 zu Schritt 1, Koordinator 03.12.2026)

   `preisversion` und `preisversionZustimmungen` im Betrieb setzt nur der Server:
     - PUT (jede Rolle, auch der Betreiber), Teilweg, Wiederherstellen: aus dem gespeicherten Stand;
     - neuer Betrieb (Betreiber-PUT, Raum anlegen samt Import eigenen Inhalts, Selbstregistrierung): aktuelle Version, keine Wechsel;
     - Wechsel nur über den eigenen Weg POST /api/preisversion (nur Betreiber, mit Zustimmung; Datum vom Server).
   Lesen: Betreiber und Leitung (billing.view, Preisgrundlage); Planung, Beschäftigte, Betriebsrat nicht.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { AKTUELLE_PREISVERSION, ALTE_PREISVERSION } from "../server/lib/preise.mjs";
import { zusammenfuehren, bestandFuerRolle } from "../server/lib/rechte.mjs";
import { NUR_SERVER } from "../server/lib/teilweg.mjs";
import { betriebWiederherstellen } from "../server/lib/sicherungen.mjs";
import * as S from "../server/lib/sicht.mjs";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const Z = { von: "Leitung Haus (synthetisch)", datum: "2026-12-03", von_version: ALTE_PREISVERSION, zu_version: AKTUELLE_PREISVERSION };
const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: rolle === "mitarbeiter" ? "e1" : "ALLE",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: rolle === "mitarbeiter" ? "e1" : "ALLE" }], email: `${id}@x.de` });
const bestand = (m = {}) => ({ version: 9, stand: 1, session: null, betreiber: {}, tarife: [], rechnungen: [], protokoll: [],
  pakete: [], adressaenderungen: [], selbststarts: [],
  mandanten: [{ id: "m1", name: "Haus", einheiten: [{ id: "e1" }], dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
    personen: [person("l1", "leitung"), person("p1", "planer"), person("a1", "mitarbeiter")],
    abweichungen: {}, anfragen: [], nachrichten: [], notrufe: [], status: "aktiv", tarif: "pro",
    preisgestaltung: {}, pakete: [], selbstAngelegt: false, ...m }] });
const SITZ = {
  betreiber: { rolle: "betreiber", person: null, betrieb: 0 },
  leitung: { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" },
  planer: { rolle: "planer", person: "p1", betrieb: 0, mandantId: "m1" },
  mitarbeiter: { rolle: "mitarbeiter", person: "a1", betrieb: 0, mandantId: "m1" },
};
const put = (alt, wer, aendern) => {
  const u = JSON.parse(JSON.stringify(alt));
  aendern(u.mandanten[0], u);
  const r = zusammenfuehren(alt, u, SITZ[wer]);
  return r && r.mandanten ? r.mandanten.find((x) => x.id === "m1") : r;
};

describe("PUT: beide Felder aus dem gespeicherten Stand, für jede schreibende Rolle", () => {
  const MIT = { preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [Z] };
  for (const wer of ["betreiber", "leitung", "planer"]) {
    it(`${wer}: setzen, verändern, löschen — wirkungslos`, () => {
      const ohne = bestand();
      const a = put(ohne, wer, (m) => { m.preisversion = AKTUELLE_PREISVERSION; m.preisversionZustimmungen = [Z]; });
      expect(a.preisversion, "setzen").toBeUndefined();
      expect(a.preisversionZustimmungen, "setzen").toBeUndefined();
      const mit = bestand(MIT);
      const b = put(mit, wer, (m) => { m.preisversion = ALTE_PREISVERSION; m.preisversionZustimmungen = []; });
      expect([b.preisversion, b.preisversionZustimmungen], "verändern").toEqual([AKTUELLE_PREISVERSION, [Z]]);
      const c = put(mit, wer, (m) => { delete m.preisversion; delete m.preisversionZustimmungen; });
      expect([c.preisversion, c.preisversionZustimmungen], "löschen").toEqual([AKTUELLE_PREISVERSION, [Z]]);
    });
  }
  it("Betreiber legt einen neuen Betrieb an: aktuelle Version, keine Wechsel — auch wenn er etwas anderes schickt", () => {
    const alt = bestand();
    const u = JSON.parse(JSON.stringify(alt));
    u.mandanten.push({ ...JSON.parse(JSON.stringify(alt.mandanten[0])), id: "m2", name: "Neu",
      preisversion: ALTE_PREISVERSION, preisversionZustimmungen: [Z] });
    const neu = zusammenfuehren(alt, u, SITZ.betreiber).mandanten.find((x) => x.id === "m2");
    expect(neu.preisversion).toBe(AKTUELLE_PREISVERSION);
    expect(neu.preisversionZustimmungen).toEqual([]);
  });
});

describe("Teilweg, Wiederherstellen, Raum anlegen, Selbstregistrierung", () => {
  it("eingeschränktes Schreiben (Leitung, Planung): eigene Schutzzeile in rechte.mjs (Quelltext)", () => {
    /* Redundant zu Katalog und Rückfüllung (der PUT-Test oben bleibt auch ohne die Zeile grün, Mutationsprobe W14):
       bewusste zweite Sicherung wie bei entwurfsmodellAusGespeichert. Gepinnt, damit sie nicht still entfällt;
       die Funktion selbst prüft preise-quelle.test.js. */
    expect(lies("server/lib/rechte.mjs")).toMatch(/geschickt = entwurfsmodellAusGespeichert\(ort\.betrieb, geschickt\);[^\n]*\n(?:\s*\/\*[^\n]*\*\/\n)?\s*geschickt = preisfelderAusGespeichert\(ort\.betrieb, geschickt\);/);
  });
  it("Teilweg: beide Felder sind NUR_SERVER", () => {
    expect(NUR_SERVER).toEqual(expect.arrayContaining(["preisversion", "preisversionZustimmungen"]));
  });
  it("Wiederherstellen: beide Felder aus dem heutigen Stand, nicht aus der Sicherung", () => {
    expect(S.VOLL_BETRIEB).not.toContain("preisversion");
    expect(S.VOLL_BETRIEB).not.toContain("preisversionZustimmungen");
    expect(betriebWiederherstellen.length).toBeGreaterThan(0);
  });
  it("Raum anlegen (auch Import eigenen Inhalts und Demo) und Selbstregistrierung: aktuelle Version", () => {
    expect(lies("server/funktionen/daten.mjs")).toMatch(/preisfelderNeu/);
    expect(lies("server/lib/leerbetrieb.mjs")).toMatch(/preisversion: AKTUELLE_PREISVERSION,\s*preisversionZustimmungen: \[\]/);
  });
});

describe("Lesen", () => {
  const MIT = bestand({ preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [Z] });
  it("Betreiber und Leitung lesen beide Felder", () => {
    for (const wer of ["betreiber", "leitung"]) {
      const m = bestandFuerRolle(MIT, SITZ[wer]).mandanten.find((x) => x.id === "m1");
      expect([m.preisversion, m.preisversionZustimmungen], wer).toEqual([AKTUELLE_PREISVERSION, [Z]]);
    }
  });
  it("Planung und Beschäftigte nicht", () => {
    for (const wer of ["planer", "mitarbeiter"]) {
      const m = bestandFuerRolle(MIT, SITZ[wer]).mandanten.find((x) => x.id === "m1");
      /* Katalogregel WEG: leer statt Inhalt (Liste → [], Text → fehlt) — wie bei den übrigen Vertragsfeldern. */
      expect(m && m.preisversion, wer).toBeUndefined();
      expect((m && m.preisversionZustimmungen) || [], wer).toEqual([]);
    }
  });
});
