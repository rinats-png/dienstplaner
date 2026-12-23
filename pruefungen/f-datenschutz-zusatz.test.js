/* ==========================================================================
   Datenschutz-Ansicht, Ergänzungen (Betreiberauftrag 18.12.2026): Löschlauf je Kategorie über die echte Aktion und den echten
   Client gegen den echten Handler, Anzeige der Auswahl, Löschprotokoll, historische Pläne (Ausgabe, Löschvorschau, Frist).
   Nur synthetische Daten, Wegwerfablage.
   // zeit-ok: Tagesangaben nur relativ zu heute (Kalenderrechnung des Servers), keine Zeitmessung
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const WIRT = "127.0.0.1:3000";
let wurzel, laden, daten, B, G, sitzungAnlegen, tag, nr = 0, raumNr = 0;
const person = (id, rolle, mehr = {}) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv",
  geburtstag: "1980-01-01", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], telefon: "0", email: `${id}@example.org`, ...mehr });
const bestand = () => ({ version: 9, stand: 1, mandanten: [{ id: "m1", name: "Demo-Haus", branche: "pflege", bundesland: "BE", status: "aktiv",
  einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
  zyklus: ["-"], anker: "2026-01-05", zyklusLaenge: 1, gruppen: [], versatzTageVon: {}, einstellungen: { ruhezeit: 11, maxFolge: 6 },
  personen: [person("a1", "mitarbeiter"), person("l1", "leitung", { bereich: "ALLE" }), person("a2", "mitarbeiter", { austritt: tag(-3000) })],
  abweichungen: { [`a1|${tag(20)}`]: "F", [`a1|${tag(-1000)}`]: "F", [`a1|${tag(-900)}`]: "F" }, erfassung: {}, einstempeln: {},
  wuensche: [], anfragen: [], nachrichten: [], abwesenheiten: [], aufbewahrung: {}, aenderungen: [], freigaben: {}, bestaetigungen: [], protokoll: [] }] });
async function raumMit() {
  const raum = `f23u-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen(bestand())), { durch: "Pruefung" });
  const token = (await sitzungAnlegen({ bestand: raum, name: "V Nl1", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", einheit: null }, 2 * 3600 * 1000)).token;
  return { raum, token };
}
const gespeichertM = async (raum) => (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0];
const speicherAttrappe = (vorab = {}) => { const m = new Map(Object.entries(vorab)); return { getItem: (k) => (m.has(k) ? m.get(k) : null),
  setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear() }; };
const aufrufe = [];
function fetchStub() {
  vi.stubGlobal("fetch", async (url, opt = {}) => {
    nr += 1;
    const methode = opt.method || "GET";
    const kopf = { ...(opt.headers || {}), host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.52.${Math.floor(nr / 250) % 250}.${nr % 250}` };
    aufrufe.push({ url, methode, rumpf: opt.body ? JSON.parse(opt.body) : null });
    return daten(new Request(`http://${WIRT}${url}`, { method: methode, headers: kopf, ...(opt.body ? { body: opt.body } : {}) }), {});
  });
}
async function oberflaeche(token) {
  vi.resetModules();
  vi.stubGlobal("window", undefined);
  vi.stubGlobal("sessionStorage", speicherAttrappe({ "centric:token": token }));
  vi.stubGlobal("localStorage", speicherAttrappe());
  const SP = await import("../src/speicher.js");
  const { aktionenAusgaben } = await import("../src/app/aktionen/ausgaben.js");
  const g = await SP.lies();
  SP.teilwegUebernehmen(g.teilAntwort);
  const o = { SP, g, meldungen: [], rueckfragen: [], ref: { current: { ...g.bestand, session: { mandantId: "m1", personId: "l1" } } } };
  o.akt = aktionenAusgaben({ melde: (t) => o.meldungen.push(t), ref: o.ref, setAusgabe: () => {}, ym: tag(0).slice(0, 7), mUpd: () => {},
    serverstandNachladen: async () => { const n = await SP.lies(); SP.teilwegUebernehmen(n.teilAntwort); o.ref.current = { ...n.bestand, session: o.ref.current.session }; } });
  vi.stubGlobal("window", { confirm: (t) => { o.rueckfragen.push(t); return true; } });
  return o;
}
const wege = () => aufrufe.map((a) => `${a.methode} ${a.url}`);

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-f23u-"));
  Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ZUSTAND: `${wurzel}-zustand`, CENTRIC_ABLAGE: "dateien",
    CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0123456789", CENTRIC_TEILSPEICHERUNG: "true", CENTRIC_BESTAND_FENSTER: "aus" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  const Z = await import("../server/lib/zeiterfassung.mjs");
  tag = (n) => Z.tagePlus(Z.heuteBerlin(), n);
}, 60000);
afterEach(() => { vi.unstubAllGlobals(); aufrufe.length = 0; delete process.env.CENTRIC_LOESCHWEG_KONTROLLIERT; });
afterAll(async () => {
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  delete process.env.CENTRIC_BESTAND_FENSTER;
  for (const d of [wurzel, `${wurzel}-zustand`]) if (d) await rm(d, { recursive: true, force: true });
});

describe("Löschlauf je Kategorie über Aktion und Client", { timeout: 60000 }, () => {
  it("mit Schalter: die Auswahl geht mit Vorschau und Bestätigung zum Server; nur diese Kategorie wird gelöscht", async () => {
    process.env.CENTRIC_LOESCHWEG_KONTROLLIERT = "true";
    fetchStub();
    const { raum, token } = await raumMit();
    const o = await oberflaeche(token);
    aufrufe.length = 0;
    expect(await o.akt.loeschlauf(["stamm"])).toEqual({ ergebnis: "ausgefuehrt" });
    expect(wege()).toEqual(["POST /api/loeschlauf", "POST /api/loeschlauf", "GET /api/bestand"]);
    expect(aufrufe[0].rumpf).toEqual({ vorschau: true, kategorien: ["stamm"] });
    expect(Object.keys(aufrufe[1].rumpf).sort()).toEqual(["bestaetigt", "kategorien"]);
    expect(o.rueckfragen[0]).toContain("Nur gewählt: Anonymisierung ausgeschiedener Personen");
    expect(o.meldungen.at(-1)).toContain("Das Protokoll steht unter Verwaltung > Datenschutz");
    const m = await gespeichertM(raum);
    expect(m.personen.find((x) => x.id === "a2").anonym).toBe(true);
    expect(m.abweichungen[`a1|${tag(-1000)}`]).toBe("F");               // Plan nicht berührt
    expect(m.protokoll[0].text).toContain("Nur gewählt: stamm.");
  });

  it("alle drei gewählt oder keine Auswahl: wie bisher (nur { vorschau: true })", async () => {
    process.env.CENTRIC_LOESCHWEG_KONTROLLIERT = "true";
    fetchStub();
    const { token } = await raumMit();
    const o = await oberflaeche(token);
    aufrufe.length = 0;
    await o.akt.loeschlauf(["plan", "stamm", "grund"]);
    expect(aufrufe[0].rumpf).toEqual({ vorschau: true });
  });

  it("ohne Schalter: der Server weist die Auswahl ab, nichts wird gelöscht (kein stilles Löschen von allem)", async () => {
    fetchStub();
    const { raum, token } = await raumMit();
    const o = await oberflaeche(token);
    aufrufe.length = 0;
    expect((await o.akt.loeschlauf(["plan"])).ergebnis).toBe("fehler");
    expect(wege()).toEqual(["POST /api/loeschlauf"]);
    expect((await gespeichertM(raum)).abweichungen[`a1|${tag(-1000)}`]).toBe("F");
  });

  it("Auswahl ohne Weg über den Server: Absage, nichts gelöscht", async () => {
    delete process.env.CENTRIC_TEILSPEICHERUNG;
    try {
      fetchStub();
      const { raum, token } = await raumMit();
      const o = await oberflaeche(token);
      aufrufe.length = 0;
      await o.akt.loeschlauf(["plan"]);
      expect(o.meldungen).toEqual(["Die Auswahl einzelner Kategorien ist hier nicht möglich. Es wurde nichts gelöscht."]);
      expect(wege()).toEqual([]);
      expect((await gespeichertM(raum)).abweichungen[`a1|${tag(-1000)}`]).toBe("F");
    } finally { process.env.CENTRIC_TEILSPEICHERUNG = "true"; }
  });
});

describe("Anzeige", () => {
  it("Kategorienauswahl nur mit dem Angebot des Servers; Löschprotokoll nur mit Einträgen; Planhistorie nur mit Angebot", async () => {
    const { auswertungSchalterSetzen } = await import("../src/lib/auswertung-schalter.js");
    const { LoeschKategorien, LoeschProtokoll, PlanhistorieVerwaltung } = await import("../src/komponenten/datenschutz-zusatz.jsx");
    const h = React.createElement;
    const v = { planSumme: 2, aenderungen: 0, personen: [{ id: "a2" }], gruende: 1, standort: 0 };
    auswertungSchalterSetzen({});
    expect(renderToStaticMarkup(h(LoeschKategorien, { v, wahl: ["plan"], setWahl: () => {} }))).toBe("");
    expect(renderToStaticMarkup(h(PlanhistorieVerwaltung, { m: { personen: [] }, akt: {}, dienst: async () => ({ eintraege: [] }) }))).toBe("");
    auswertungSchalterSetzen({ loeschlaufKategorien: true });
    const k = renderToStaticMarkup(h(LoeschKategorien, { v, wahl: ["plan", "grund"], setWahl: () => {} }));
    expect((k.match(/type="checkbox"/g) || []).length).toBe(3);
    expect((k.match(/checked=""/g) || []).length).toBe(2);
    expect(k).toContain("(2 fällig)");
    expect(k).not.toContain("style=");
    const kMitZusatz = renderToStaticMarkup(h(LoeschKategorien, {
      v: { ...v, planNachtraege: 3 },
      wahl: ["plan", "grund"],
      setWahl: () => {},
      standortServer: 1,
    }));
    expect(kMitZusatz).toContain("(5 fällig)");
    expect(kMitZusatz).toContain("(1 fällig; 1 Standort-Ergebnis im Server-Löschschritt)");
    expect(kMitZusatz).not.toContain("style=");
    expect(renderToStaticMarkup(h(LoeschProtokoll, { m: { protokoll: [{ id: "x", zeit: "t", text: "Anderes" }] } }))).toBe("");
    const p = renderToStaticMarkup(h(LoeschProtokoll, { m: { protokoll: [{ id: "x", zeit: "18.12.2026, 09:00:00", text: "Löschlauf: 2 Einträge. Nur gewählt: plan." }] } }));
    expect(p).toContain("Löschprotokoll");
    expect(p).toContain("Nur gewählt: plan.");
  });

  it("Prüftermin der Anzeige = Prüftermin des Servers; CSV maskiert Formeln und Trennzeichen", async () => {
    const { pruefTerminAnzeige, planhistorieCsv } = await import("../src/komponenten/datenschutz-zusatz.jsx");
    const { pruefTermin } = await import("../server/lib/planhistorie.mjs");
    for (const [bis, monate] of [["2025-03-31", 24], ["2025-01-31", 1], ["2024-02-29", 12], ["2026-12-18", 6], ["2025-08-31", 6]])
      expect(pruefTerminAnzeige(bis, monate), `${bis} + ${monate}`).toBe(pruefTermin(bis, monate));
    const csv = planhistorieCsv([{ dienste: [["F", "Früh"]], personen: [{ personId: "a1", tage: [["2025-03-01", "F"], ["2025-03-02", "?"], ["2025-03-03", "-"]] }] }],
      [{ id: "a1", nachname: "=HYPERLINK(\"x\")", vorname: "A;B", personalnummer: "PN-1" }]);
    const zeilen = csv.replace(/^﻿/, "").trim().split("\r\n");
    expect(zeilen[0]).toBe("Nachname;Vorname;Personalnummer;Datum;Dienst");
    expect(zeilen).toHaveLength(4);
    expect(zeilen[1]).not.toMatch(/^=/);
    expect(zeilen[1]).toContain("'=HYPERLINK");
    expect(zeilen[1].endsWith(";2025-03-01;Früh")).toBe(true);
    expect(zeilen[2].endsWith(";2025-03-02;nicht übernommen")).toBe(true);
    expect(zeilen[3].endsWith(";2025-03-03;frei")).toBe(true);
  });
});
