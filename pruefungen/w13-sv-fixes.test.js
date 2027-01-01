/* ==========================================================================
   WAVE 13 SV-FIXES — gezielte Regressionsprüfungen für die 3 Audit-Befunde:
     1. [P1] SV-Session-Write-Poisoning durch `freigaben`-Zeitstempel-Drift
        (einheitZusammen, PUT /api/bestand in 2 Schritten + Fälschungsabwehr)
     2. [P2] Offene Schichten: Fremdeinheiten ohne irreführenden Zähler /
        ohne „Zurückziehen“-Knopf; Duplikatprüfung nach `einheitId`
     3. [P2] GET /api/klaerungsbericht: Berechtigungsprüfung (403) vor
        Eingabeprüfung (400) und Schalterprüfung (409 KLAERUNGSFRIST_AUS)
   Ausschließlich synthetische Daten, Wegwerfablage.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { einheitZusammen } from "../server/lib/rechte.mjs";
import { VERSION } from "../src/migration.js";
import { OffeneSchichten } from "../src/ansichten/offeneschichten.jsx";
import { aktionenAusschreibung } from "../src/app/aktionen/ausschreibung.js";
import { addDays } from "../src/regelwerk.js";

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-12-30T16:20:46Z";
const PFEFFER = "pfeffer-w13-sv-fixes-nur-zum-pruefen-0123456789";

let wurzel, zustand, laden, daten, B, sitzungAnlegen;
let nr = 0;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w13-sv-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w13-sv-z-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
}, 120000);

afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

afterEach(() => {
  delete process.env.CENTRIC_KLAERUNGSBERICHT;
  delete process.env.CENTRIC_KORREKTUR_KLAERUNGSFRIST;
  delete process.env.CENTRIC_LOHN_FREIGABE_PERSON;
});

const reqApi = async (pfad, token, methode = "GET", body) => {
  nr += 1;
  const headers = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.13.${Math.floor(nr / 250) % 250}.${nr % 250}`,
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...(body !== undefined ? { "content-type": "application/json" } : {}),
  };
  const res = await daten(new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }), {});
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, text, ...json };
};

const sitzung = async (raum, rolle, person) => {
  nr += 1;
  return (await sitzungAnlegen({
    bestand: raum,
    name: `Pruef-${rolle}`,
    rolle,
    person,
    betrieb: 0,
    mandantId: "m1",
    einheit: rolle === "subplaner" || rolle === "mitarbeiter" ? "e1" : null,
  }, { store: laden() })).token;
};

const basisMandant = (extra = {}) => ({
  id: "m1",
  name: "Klinik Synth",
  branche: "pflege",
  bundesland: "HE",
  anker: "2026-12-28",
  zyklus: { wochen: 1, tage: Array(7).fill("-"), vorlage: null },
  einstellungen: { sollWochenstunden: 38.5, ausgleichGrenze: 40, stufenGenehmigung: 1 },
  einheiten: [
    { id: "e1", name: "Station Nord", pool: false, bedarf: { F: { mo_do: 2, fr: 2, sa: 2, so: 2 } } },
    { id: "e2", name: "Station Süd", pool: false, bedarf: { F: { mo_do: 2, fr: 2, sa: 2, so: 2 } } },
  ],
  dienstarten: [
    { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, farbe: "#2a6f97", mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } },
  ],
  personen: [
    { id: "l1", vorname: "Lea", nachname: "Leitung", rolle: "leitung", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "ALLE" }], eintritt: "2020-01-01" },
    { id: "p1", vorname: "Paul", nachname: "Plan", rolle: "planer", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "ALLE" }], eintritt: "2020-01-01" },
    { id: "s1", vorname: "Sven", nachname: "Schicht", rolle: "subplaner", bereich: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: ["PFK"], eintritt: "2020-01-01" },
    { id: "a1", vorname: "Ada", nachname: "Alpha", rolle: "mitarbeiter", bereich: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: ["PFK"], eintritt: "2020-01-01" },
    { id: "b1", vorname: "Berta", nachname: "Beta", rolle: "mitarbeiter", bereich: "e2", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }], qualifikationen: ["PFK"], eintritt: "2020-01-01" },
    { id: "br1", vorname: "Bruno", nachname: "Rat", rolle: "betriebsrat", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "ALLE" }], eintritt: "2020-01-01" },
  ],
  abweichungen: {},
  abwesenheiten: [],
  anfragen: [],
  ausschreibungen: [],
  dienstbuch: [],
  uebergaben: [],
  erfassung: {},
  einstempeln: {},
  notrufe: [],
  nachrichten: [],
  protokoll: [],
  ...extra,
});

const raumAnlegen = async (raum, mandant) => {
  await B.bestandSchreiben(laden(), raum, { version: VERSION, stand: 1, session: null, mandanten: [mandant] });
};

describe("W13 Fix 1 (P1): freigaben-Zeitstempel-Drift blockiert Folgesaves der SV nicht", () => {
  it("2-Schritt PUT /api/bestand: Genehmigen mit 1s-Client-Drift, danach Dienstbuch-Save → beide 200 und Server-Zeitstempel bleibt erhalten", async () => {
    const tag = "2027-01-09";
    await raumAnlegen("w13-sv-fg1", basisMandant({
      anfragen: [{ id: "an-1", personId: "a1", typ: "abwesenheit", art: "urlaub", status: "offen", von: tag, bis: tag, erstellt: "2026-12-30T06:00:00Z" }],
    }));
    const tS = await sitzung("w13-sv-fg1", "subplaner", "s1");

    const g1 = await reqApi("/api/bestand", tS);
    expect(g1.status).toBe(200);
    const clientTs = "30.12.2026, 17:20:45"; // 1 Sekunde vor Server-Uhr (17:20:46)
    const c1 = structuredClone(g1.bestand);
    c1.mandanten[0].anfragen[0] = {
      ...c1.mandanten[0].anfragen[0],
      status: "genehmigt",
      freigaben: [{ von: "Sven Schicht", zeit: clientTs }],
      entschieden: clientTs,
      durch: "Sven Schicht",
      antwort: "",
    };

    const p1 = await reqApi("/api/bestand", tS, "PUT", { bestand: c1, etag: g1.etag, durch: "Sven Schicht" });
    expect(p1.status).toBe(200);

    // Unabhängiger Folgesave mit der unveränderten Client-Kopie (alter Zeitstempel clientTs)
    const c2 = structuredClone(c1);
    c2.mandanten[0].dienstbuch.push({ id: "db-1", einheitId: "e1", datum: "2026-12-30", art: "hinweis", text: "Folgesave klappt" });
    const p2 = await reqApi("/api/bestand", tS, "PUT", { bestand: c2, etag: p1.etag, durch: "Sven Schicht" });
    expect(p2.status).toBe(200);

    const gespeichert = (await B.bestandLesen(laden(), "w13-sv-fg1")).bestand.mandanten[0];
    expect(gespeichert.dienstbuch.some((d) => d.id === "db-1")).toBe(true);
    expect(gespeichert.anfragen[0].freigaben).toEqual([{ von: "Sven Schicht", zeit: "30.12.2026, 17:20:46" }]);
  });

  it("einheitZusammen: toleriert nur de-DE-Zeitstempel-Drift (auch bei zweiter Stufe), lehnt geändertes von, Zusatzfelder, Löschung, Nicht-Zeitstempel und +2 ab", () => {
    const serverZeit = "30.12.2026, 17:20:46";
    const altM = basisMandant({
      anfragen: [{
        id: "an-1", personId: "a1", typ: "abwesenheit", art: "urlaub", status: "offen", von: "2027-01-09", bis: "2027-01-09",
        freigaben: [{ von: "Sven Schicht", zeit: serverZeit }],
      }],
    });
    const sitz = { rolle: "subplaner", person: "s1" };
    const mitFreigaben = (fg) => ({ ...altM, anfragen: [{ ...altM.anfragen[0], freigaben: fg }] });

    // Zweite Stufe durch eine andere Person mit veralteter Zeit in [0] → erlaubt, [0] bleibt unverändert
    const altM2 = basisMandant({
      anfragen: [{
        id: "an-1", personId: "a1", typ: "abwesenheit", art: "schulung", status: "offen", von: "2027-01-09", bis: "2027-01-09",
        freigaben: [{ von: "Erst Pruefer", zeit: serverZeit }],
      }],
    });
    const ok2 = einheitZusammen(altM2, {
      ...altM2,
      anfragen: [{ ...altM2.anfragen[0], freigaben: [{ von: "Erst Pruefer", zeit: "30.12.2026, 17:20:40" }, { von: "Sven Schicht", zeit: "30.12.2026, 17:20:47" }] }],
    }, sitz);
    expect(ok2.ok).toBe(true);
    expect(ok2.mandant.anfragen[0].freigaben[0]).toEqual({ von: "Erst Pruefer", zeit: serverZeit });

    // S2-04: dieselbe Person darf keine zweite Genehmigungsstufe erteilen
    const doppelt = einheitZusammen(altM, mitFreigaben([{ von: "Sven Schicht", zeit: "30.12.2026, 17:20:40" }, { von: "Sven Schicht", zeit: "30.12.2026, 17:20:47" }]), sitz);
    expect(doppelt.ok).toBe(false);

    // NBSP, einstellige Felder und fehlendes Komma bleiben als gültige de-DE-Zeitstempel zulässig
    for (const z of ["30.12.2026,\u00a017:20:40", "1.1.2027, 9:05:00", "30.12.2026 00:00", "31.12.2026, 23:59:59"]) {
      const rOk = einheitZusammen(altM, mitFreigaben([{ von: "Sven Schicht", zeit: z }]), sitz);
      expect(rOk.ok, z).toBe(true);
      expect(rOk.mandant.anfragen[0].freigaben[0]).toEqual({ von: "Sven Schicht", zeit: serverZeit });
    }

    // Manipulationsfälle inkl. Whitespace- und Feldgrenzen-Verletzungen (W14-12) → alle abgewiesen
    const faelle = [
      [{ von: "Andere Person", zeit: serverZeit }],
      [{ von: "Sven Schicht", zeit: "gefälscht" }],
      [{ von: "Sven Schicht", zeit: "30.12.2026,\n17:20:46" }],
      [{ von: "Sven Schicht", zeit: "30.12.2026,\t17:20:46" }],
      [{ von: "Sven Schicht", zeit: "30.12.2026,  17:20:46" }],
      [{ von: "Sven Schicht", zeit: "00.12.2026, 17:20:46" }],
      [{ von: "Sven Schicht", zeit: "32.12.2026, 17:20:46" }],
      [{ von: "Sven Schicht", zeit: "30.00.2026, 17:20:46" }],
      [{ von: "Sven Schicht", zeit: "30.13.2026, 17:20:46" }],
      [{ von: "Sven Schicht", zeit: "30.12.2026, 24:00:00" }],
      [{ von: "Sven Schicht", zeit: "30.12.2026, 17:60:00" }],
      [{ von: "Sven Schicht", zeit: "30.12.2026, 17:20:60" }],
      [{ von: "Sven Schicht", zeit: serverZeit, extra: true }],
      [],
      [{ von: "Sven Schicht", zeit: serverZeit }, { von: "Sven Schicht", zeit: serverZeit }, { von: "Sven Schicht", zeit: serverZeit }],
    ];
    for (const fg of faelle) {
      const r = einheitZusammen(altM, mitFreigaben(fg), sitz);
      expect(r.ok, JSON.stringify(fg)).toBe(false);
      expect(r.grund).toBe("Bestehende Freigaben eines Antrags sind nicht änderbar.");
    }
  });
});

describe("W13 Fix 2 (P2): Offene Schichten trennt eigene und fremde Einheit", () => {
  const tag = addDays(JETZT.slice(0, 10), 5);
  const macheMandant = () => basisMandant({
    ausschreibungen: [
      { id: "au-e2", einheitId: "e2", datum: tag, dienstId: "F", status: "offen", hinweis: "Fremde Station", bewerbungen: [], vergebenAn: null },
      { id: "au-e1", einheitId: "e1", datum: addDays(JETZT.slice(0, 10), 6), dienstId: "F", status: "offen", hinweis: "Eigene Station", bewerbungen: [{ personId: "a1", zeit: "2026-12-30T07:00:00Z", text: "Übernehme" }], vergebenAn: null },
    ],
  });
  const aktStub = {
    schreibeAus: () => {}, bewirbDich: () => {}, ziehBewerbungZurueck: () => {},
    ziehAusschreibungZurueck: () => {}, vergibSchicht: () => {}, mitWarnung: () => {},
  };

  it("SV sieht für fremde Ausschreibung weder „noch niemand“ noch „Zurückziehen“ noch „0 Meldungen“", () => {
    const m = macheMandant();
    const sitzSv = { rolle: "kunde", zugangRolle: "subplaner", mandant: m, person: m.personen.find((p) => p.id === "s1") };
    const html = renderToStaticMarkup(React.createElement(OffeneSchichten, { sitz: sitzSv, akt: aktStub, gehZu: () => {} }));
    expect(html).toContain("Fremde Station");
    expect(html).not.toContain("noch niemand");
    expect(html).not.toContain("Noch niemand hat sich gemeldet");
    expect(html).not.toContain("0 Meldungen");
    expect(html).not.toContain(">Zurückziehen<");
    expect(html).toContain("1 Meldung");
  });

  it("Planung (plan.edit.all) sieht weiterhin „Zurückziehen“ und Zähler auf der fremden Ausschreibung", () => {
    const m = macheMandant();
    const sitzPl = { rolle: "kunde", zugangRolle: "planer", mandant: m, person: m.personen.find((p) => p.id === "p1") };
    const html = renderToStaticMarkup(React.createElement(OffeneSchichten, { sitz: sitzPl, akt: aktStub, gehZu: () => {} }));
    expect(html).toContain("noch niemand");
    expect(html).toContain(">Zurückziehen<");
  });

  it("schreibeAus: offene Ausschreibung in e2 blockiert e1 nicht; Duplikat in e1 und bei Planung bleibt blockiert", () => {
    const meldungen = [];
    const baseM = macheMandant();
    const erstelleKontext = (rolle, pid) => {
      let stand = baseM;
      const sitz = { rolle: "kunde", zugangRolle: rolle, mandant: stand, person: stand.personen.find((p) => p.id === pid) };
      return {
        sitz,
        ref: { current: { session: { mandantId: "m1", personId: pid }, mandanten: [stand] } },
        wer: () => "Test",
        melde: (t) => meldungen.push(t),
        mUpd: (fn) => { stand = fn(stand); },
        getStand: () => stand,
      };
    };

    // SV (e1) darf für denselben Tag/Dienst ausschreiben, obwohl e2 bereits offen ist
    const kSv = erstelleKontext("subplaner", "s1");
    aktionenAusschreibung(kSv).schreibeAus(tag, "F", "Eigene Lücke");
    const offenAmTag = kSv.getStand().ausschreibungen.filter((a) => a.datum === tag && a.dienstId === "F" && a.status === "offen");
    expect(offenAmTag).toHaveLength(2);
    expect(offenAmTag.find((a) => a.hinweis === "Eigene Lücke")?.einheitId).toBe("e1");

    // Zweiter Aufruf auf kSv gegen die soeben neu angelegte Ausschreibung wird blockiert
    meldungen.length = 0;
    aktionenAusschreibung(kSv).schreibeAus(tag, "F", "Zweimal");
    expect(meldungen.some((t) => t.includes("bereits ausgeschrieben"))).toBe(true);
    expect(kSv.getStand().ausschreibungen.filter((a) => a.datum === tag && a.dienstId === "F" && a.status === "offen")).toHaveLength(2);

    // Ein zweites Mal in e1 (selbe Einheit) wird blockiert
    meldungen.length = 0;
    const kSv2 = erstelleKontext("subplaner", "s1");
    aktionenAusschreibung(kSv2).schreibeAus(addDays(JETZT.slice(0, 10), 6), "F", "Nochmal");
    expect(meldungen.some((t) => t.includes("bereits ausgeschrieben"))).toBe(true);

    // Planung (plan.edit.all) behält betriebsweite Duplikatsperre
    meldungen.length = 0;
    const kPl = erstelleKontext("planer", "p1");
    aktionenAusschreibung(kPl).schreibeAus(tag, "F", "Doppelt");
    expect(meldungen.some((t) => t.includes("bereits ausgeschrieben"))).toBe(true);
  });
});

describe("W13 Fix 3 (P2): GET /api/klaerungsbericht prüft Berechtigung (403) vor 400 und 409", () => {
  it("SV, MA und BR bekommen ohne ?monat und bei abgeschalteter Klärungsfrist immer 403; Leitung behält 400/409", async () => {
    await raumAnlegen("w13-sv-kb1", basisMandant());
    process.env.CENTRIC_KLAERUNGSBERICHT = "true";
    process.env.CENTRIC_KORREKTUR_KLAERUNGSFRIST = "aus";

    for (const [rolle, pid] of [["subplaner", "s1"], ["mitarbeiter", "a1"], ["betriebsrat", "br1"]]) {
      const t = await sitzung("w13-sv-kb1", rolle, pid);
      for (const q of ["", "?monat=falsch", "?monat=2026-11"]) {
        const r = await reqApi(`/api/klaerungsbericht${q}`, t);
        expect(r.status, `${rolle} ${q}`).toBe(403);
        expect(r.code).not.toBe("KLAERUNGSFRIST_AUS");
      }
    }

    const tL = await sitzung("w13-sv-kb1", "leitung", "l1");
    expect((await reqApi("/api/klaerungsbericht", tL)).status).toBe(400);
    const rFrist = await reqApi("/api/klaerungsbericht?monat=2026-11", tL);
    expect(rFrist.status).toBe(409);
    expect(rFrist.code).toBe("KLAERUNGSFRIST_AUS");
  });
});
