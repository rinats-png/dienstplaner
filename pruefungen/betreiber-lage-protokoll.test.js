/* Betreiberkonsole: Sicherungsstatus (meldungen.betrieb) und Protokoll-Einsicht (protokoll) aus GET /lage — nur Betreiber,
   über den echten Handler mit Wegwerfablage; dazu die Anzeige ohne Server. Synthetische Daten, kein Netz. */
// zeit-ok: Zeitpunkte nur als „jetzt“ des Handlers und für die Statusdatei der Sicherung; keine datumsabhängige Erwartung.
import React from "react";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { betriebZustand, protokollAuswahl, filterWert, protokollMenge, PROTOKOLL_HOECHST } from "../server/lib/betrieb-lage.mjs";
import { BetriebszustandKarte, ProtokollInhalt, filterOptionen, pruefDetail, artName, pruefName } from "../src/komponenten/betreiber-lage.jsx";
import { MeldungenInhalt } from "../src/ansichten/betreibermeldungen.jsx";

const WIRT = "pruef.invalid";
let wurzel, lage;
const tokens = {};
const ruf = async (token, abfrage = "tage=1") => {
  const headers = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": "10.33.0.1", ...(token ? { authorization: `Bearer ${token}` } : {}) };
  const a = await lage(new Request(`http://${WIRT}/lage?${abfrage}`, { headers }), {});
  return { status: a.status, ...(await a.json()) };
};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-lage-prot-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const status = path.join(wurzel, "sicherung-status.json");
  await writeFile(status, JSON.stringify({ zeit: new Date(Date.now() - 3 * 3600000).toISOString() }));
  process.env.CENTRIC_SICHERUNG_STATUS = status;
  lage = (await import("../server/funktionen/lage.mjs")).default;
  const { protokoll } = await import("../server/lib/schutz.mjs");
  await protokoll("fehler", "abcdef0123456789", "fehler", "Speichern gescheitert", { rolle: "leitung", person: "p7", weg: "bestand" });
  await protokoll("anmelden", "fedcba9876543210", "abgewiesen", "Code unbekannt", { rolle: "leitung", person: "p9" });
  await protokoll("anmelden", "1111111122222222", "erfolg", "", { rolle: "planer", person: "p3" });
  const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
  const sitz = (rolle, extra = {}) => sitzungAnlegen({ bestand: "raum-lage-prot", name: rolle, rolle, person: `p_${rolle}`,
    betrieb: 0, mandantId: "m-a", ...extra }, 600000).then((x) => x.token);
  tokens.betreiber = await sitz("betreiber", { person: null, mandantId: null });
  tokens.leitung = await sitz("leitung");
}, 120000);
afterAll(async () => { delete process.env.CENTRIC_SICHERUNG_STATUS; if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

describe("Betrieb-Lage: reine Hilfen", () => {
  it("betriebZustand lässt nur Stufe, freigegebene Zahlen und feste Texte durch", () => {
    const b = betriebZustand({ stufe: "warnung", zeit: "2026-12-17T10:00:00.000Z", pruefungen: {
      sicherung: { stufe: "warnung", alterStunden: 30.5, text: "Statusdatei nicht lesbar", pfad: "/geheim/pfad" },
      platz: { stufe: "ok", freiMb: 900, freiProzent: 40.2 },
      umgebung: { stufe: "warnung", text: "NODE_ENV=development auf einer produktiven Ablage", token: "geheim-token" },
      "Ungültig!": { stufe: "ok" } } });
    expect(b.stufe).toBe("warnung");
    expect(b.pruefungen.map((p) => p.kennung)).toEqual(["sicherung", "platz", "umgebung"]);
    expect(b.pruefungen[0]).toEqual({ kennung: "sicherung", stufe: "warnung", alterStunden: 30.5, text: "Statusdatei nicht lesbar" });
    expect(b.pruefungen[2]).toEqual({ kennung: "umgebung", stufe: "warnung" });
    expect(JSON.stringify(b)).not.toMatch(/geheim|\/pfad/);
    expect(betriebZustand(null)).toBeNull();
    expect(betriebZustand({ stufe: "boese", pruefungen: { ablage: { stufe: "x" } } })).toMatchObject({ stufe: "warnung", pruefungen: [{ stufe: "warnung" }] });
  });

  it("protokollAuswahl filtert vor dem Kürzen, kürzt die Kennung und lässt nur Anzeigefelder durch", () => {
    const spur = [
      { zeit: "t3", art: "anmelden", ausgang: "erfolg", kennung: "abcdef0123456789", herkunft: "h1", mandantId: "m-x", person: "p1" },
      { zeit: "t2", art: "fehler", ausgang: "fehler", zusatz: "Z", rolle: "leitung" },
      { zeit: "t1", art: "anmelden", ausgang: "abgewiesen" }];
    const alle = protokollAuswahl(spur);
    expect(alle.treffer).toBe(3);
    expect(alle.zeilen[0]).toEqual({ zeit: "t3", art: "anmelden", ausgang: "erfolg", kennung: "abcdef01" });
    expect(protokollAuswahl(spur, { art: "anmelden", max: 1 })).toMatchObject({ treffer: 2, zeilen: [{ zeit: "t3" }] });
    expect(protokollAuswahl(spur, { art: "anmelden", ausgang: "abgewiesen" }).zeilen).toEqual([{ zeit: "t1", art: "anmelden", ausgang: "abgewiesen" }]);
    expect(protokollAuswahl(null)).toEqual({ treffer: 0, zeilen: [] });
  });

  it("Filterwerte und Menge werden begrenzt", () => {
    expect(filterWert("anmelden")).toBe("anmelden");
    for (const schlecht of ["../x", "A", "", "a b", "x".repeat(31), null, undefined]) expect(filterWert(schlecht)).toBeNull();
    expect(protokollMenge("5")).toBe(5);
    expect(protokollMenge("100000")).toBe(PROTOKOLL_HOECHST);
    expect(protokollMenge("-3")).toBe(100);
    expect(protokollMenge("abc")).toBe(100);
  });
});

describe("GET /lage: Sicherungsstatus und Protokoll-Einsicht", { timeout: 120000 }, () => {
  it("ohne Sitzung 401, andere Rollen 403", async () => {
    expect((await ruf(null, "art=fehler")).status).toBe(401);
    expect((await ruf(tokens.leitung, "art=fehler")).status).toBe(403);
  });

  it("meldet das Alter der letzten Sicherung ohne Pfad und ohne Umgebungswerte", async () => {
    const g = await ruf(tokens.betreiber);
    const s = g.meldungen.betrieb.pruefungen.find((p) => p.kennung === "sicherung");
    expect(s.stufe).toBe("ok");
    expect(s.alterStunden).toBeGreaterThan(2.5);
    expect(s.alterStunden).toBeLessThan(3.6);
    expect(JSON.stringify(g.meldungen.betrieb)).not.toContain("sicherung-status.json");
    expect(JSON.stringify(g.meldungen.betrieb)).not.toContain("pfeffer-nur-zum-pruefen");
  });

  it("filtert das Protokoll nach Art und Ausgang, liefert keinen Personenbezug", async () => {
    const alle = await ruf(tokens.betreiber, "tage=1");
    expect(alle.protokoll.treffer).toBeGreaterThanOrEqual(3);
    const fehler = await ruf(tokens.betreiber, "tage=1&art=fehler");
    expect(fehler.protokoll.treffer).toBe(1);
    expect(fehler.protokoll.zeilen[0]).toMatchObject({ art: "fehler", ausgang: "fehler", rolle: "leitung", weg: "bestand", kennung: "abcdef01" });
    const abgewiesen = await ruf(tokens.betreiber, "tage=1&art=anmelden&ausgang=abgewiesen");
    expect(abgewiesen.protokoll.zeilen.map((z) => z.zusatz)).toEqual(["Code unbekannt"]);
    expect(abgewiesen.zaehl["anmelden:erfolg"]).toBe(1);   // Zähler bleiben ungefiltert: sie speisen die Auswahllisten
    const text = JSON.stringify(alle.protokoll);
    expect(text).not.toMatch(/"person"|"herkunft"|p7|p9|abcdef0123456789/);
    expect((await ruf(tokens.betreiber, "tage=1&art=gibtesnicht")).protokoll).toEqual({ treffer: 0, zeilen: [] });
    expect((await ruf(tokens.betreiber, "tage=1&art=..%2F..%2Fx")).protokoll.treffer).toBeGreaterThanOrEqual(3);   // ungültiger Filter = kein Filter
    expect((await ruf(tokens.betreiber, "tage=1&zeilen=1")).protokoll.zeilen).toHaveLength(1);
  });

  it("FB5-02: zeigt die ergänzten produktiven Audit-Ereignisarten ohne Personenbezug; lesen/auskunft bleiben ausgeschlossen", async () => {
    const { protokoll } = await import("../server/lib/schutz.mjs");
    const sichtbar = ["zweifaktor", "loeschlauf", "loeschbuch", "loeschen", "sicherungsschluessel",
      "passwort-zuruecksetzen", "passwort-vergessen", "passwort-setzen", "vollausgabe", "anmelden-konto",
      "konto-sitzung", "betrieb-waehlen", "einladung", "vertretung", "verwalter", "zugang",
      "import", "moduldaten", "planhistorie", "rueckmeldung", "widerrufstand"];
    for (const art of sichtbar) {
      await protokoll(art, "1234567890abcdef", "erfolg", `FB5-02 ${art}`, { rolle: "leitung", person: "p-geheim", tag: "2025-07-14" });
    }
    await protokoll("lesen", "1234567890abcdef", "abgewiesen", "FB5-02 lesen", { rolle: "leitung", person: "p-geheim" });
    await protokoll("auskunft", "1234567890abcdef", "erfolg", "FB5-02 auskunft", { rolle: "mitarbeiter", person: "p-geheim" });
    const g = await ruf(tokens.betreiber, "tage=1&zeilen=200");
    expect(g.status).toBe(200);
    for (const art of sichtbar) expect(g.zaehl[`${art}:erfolg`], `Art fehlt in /lage: ${art}`).toBeGreaterThanOrEqual(1);
    expect(g.zaehl["lesen:abgewiesen"]).toBeUndefined();
    expect(g.zaehl["auskunft:erfolg"]).toBeUndefined();
    const text = JSON.stringify(g.protokoll);
    expect(text).not.toMatch(/"person"|p-geheim/);
    expect(text).not.toMatch(/"tag"|2025-07-14/);
    expect(text).not.toContain("FB5-02 lesen");
    expect(text).not.toContain("FB5-02 auskunft");
  });
});

describe("Anzeige", () => {
  const d = { zaehl: { "anmelden:erfolg": 4, "anmelden:abgewiesen": 2, "fehler:fehler": 1 },
    protokoll: { treffer: 150, zeilen: [
      { zeit: "2026-12-17T08:00:00.000Z", art: "anmelden", ausgang: "abgewiesen", rolle: "leitung", zusatz: "Code unbekannt", kennung: "abcdef01" },
      { zeit: "2026-12-17T07:00:00.000Z", art: "fehler", ausgang: "fehler" }] } };
  const zeig = (p) => renderToStaticMarkup(React.createElement(ProtokollInhalt, { d, tage: 7, art: "", ausgang: "", setze: () => {}, laeuft: false, ...p }));

  it("Protokoll: Filter, Treffer, Zeilen; Hinweis bei Kürzung und bei leerem Ergebnis", () => {
    const b = zeig();
    expect(b).toContain("Protokoll-Einsicht");
    expect(b).toContain("Letzte 7 Tage");
    expect(b).toContain("Alle Arten");
    expect(b).toContain("150 Zeilen, die neuesten 2 werden gezeigt");
    expect(b).toContain("Code unbekannt");
    expect(b).toContain("Kennung abcdef01");
    expect(b).not.toContain("Filter zurücksetzen");
    expect(zeig({ art: "anmelden" })).toContain("Filter zurücksetzen");
    expect(zeig({ d: { zaehl: {}, protokoll: { treffer: 0, zeilen: [] } } })).toContain("Keine Zeilen im gewählten Zeitraum.");
    expect(filterOptionen(d.zaehl, "anmelden")).toEqual({ arten: ["anmelden", "fehler"], ausgaenge: ["abgewiesen", "erfolg"] });
    expect(artName("anmelden")).toBe("Anmeldung");
  });

  it("Betriebszustand: Sicherung zuerst mit Alter, Meldungen vor Unauffälligem; ohne Daten keine Karte", () => {
    const b = { stufe: "warnung", zeit: "2026-12-17T08:00:00.000Z", pruefungen: [
      { kennung: "ablage", stufe: "ok" }, { kennung: "platz", stufe: "warnung", freiProzent: 12.5, freiMb: 800 },
      { kennung: "sicherung", stufe: "warnung", alterStunden: 30.5 }] };
    const bild = renderToStaticMarkup(React.createElement(BetriebszustandKarte, { b }));
    expect(bild).toContain("Betriebszustand und Sicherung");
    expect(bild).toContain("Letzte erfolgreiche Sicherung vor 30,5 Stunden");
    expect(bild.indexOf("Sicherung</span>")).toBeLessThan(bild.indexOf("Plattenplatz"));
    expect(bild.indexOf("Plattenplatz")).toBeLessThan(bild.indexOf("Ablage"));
    expect(bild).toContain("12,5 % frei, 800 MB frei");
    expect(renderToStaticMarkup(React.createElement(BetriebszustandKarte, { b: null }))).toBe("");
    expect(pruefDetail({ kennung: "sicherung", stufe: "warnung" })).toBe("Kein Sicherungsstand bekannt");
    expect(pruefName("loeschbuch")).toBe("Löschbuch");
  });

  it("die Meldungen zeigen den Betriebszustand, auch ohne das neue Feld", () => {
    const m = { ereignisse: [], vorfaelle: [], kapazitaet: null, kanaele: { mail: null, webhook: false, pushGeraete: 0, vapid: null } };
    const mit = renderToStaticMarkup(React.createElement(MeldungenInhalt, { m: { ...m, betrieb: { stufe: "ok", zeit: null, pruefungen: [{ kennung: "sicherung", stufe: "ok", alterStunden: 2 }] } },
      handeln: () => {}, pushAn: () => {}, laeuft: false }));
    expect(mit).toContain("Letzte erfolgreiche Sicherung vor 2 Stunden");
    expect(renderToStaticMarkup(React.createElement(MeldungenInhalt, { m, handeln: () => {}, pushAn: () => {}, laeuft: false }))).not.toContain("Betriebszustand");
  });
});
