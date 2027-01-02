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
import { tarifShadowAuswertung, tarifShadowErfassen, tarifShadowZuruecksetzen, tarifShadowZaehler } from "../server/lib/tarif-weg.mjs";
import { BetriebszustandKarte, ProtokollInhalt, RegistrierungKarte, ZugangsinventurKarte, BetreiberLageInhalt, filterOptionen, pruefDetail, artName, pruefName } from "../src/komponenten/betreiber-lage.jsx";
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

  it("08.03 tarifShadowAuswertung aggregiert PII-/mandantenfrei mit Default protokoll", () => {
    tarifShadowZuruecksetzen();
    const leer = tarifShadowAuswertung([]);
    expect(leer).toMatchObject({
      durchsetzung: "protokoll",
      befundeImFenster: false,
      gesamt: 0,
      nachFunktion: [],
      nachCode: [],
      nachWeg: [],
      nachRolle: [],
      letztesEreignis: null,
      prozessZaehler: { gesamt: 0, nachFunktion: [], nachCode: [], nachTarif: [] },
    });
    expect(leer.hinweis).toContain("W170/F18");

    const zeilen = [
      { zeit: "2026-12-20T09:00:00.000Z", art: "schreiben", kennung: "tarif-shadow", ausgang: "waere-blockiert",
        zusatz: "Tarifzugriff T6 (TARIF_FUNKTION_NICHT_ENTHALTEN) [shadow]", weg: "/api/bestand", rolle: "leitung",
        person: "p-geheim", mandantId: "m-geheim" },
      { zeit: "2026-12-20T10:00:00.000Z", art: "schreiben", kennung: "tarif-shadow", ausgang: "waere-blockiert",
        zusatz: "Tarifzugriff T6 (TARIF_FUNKTION_NICHT_ENTHALTEN) [shadow]", weg: "/api/bestand?token=SECRET", rolle: "INVALID!",
        person: "p-geheim-2", mandantId: "m-geheim-2" },
      { zeit: "2026-12-20T11:00:00.000Z", art: "schreiben", kennung: "tarif-shadow", ausgang: "waere-blockiert",
        zusatz: "Freitext geheim-kunde", weg: "/api/kalender/feed/AbCdEfGhIj123456", rolle: "planer" },
      { zeit: "2026-12-20T12:00:00.000Z", art: "anmelden", kennung: "abcdef0123456789", ausgang: "erfolg", zusatz: "ignorieren" },
    ];
    const erg = tarifShadowAuswertung(zeilen, {
      zaehler: {
        "T6|TARIF_FUNKTION_NICHT_ENTHALTEN|basis": 4,
        "M2|FREITEXT_SECRET|geheimtarif": 2,
        "kaputt": 9,
        "S4|PAKET_NICHT_GEBUCHT|pro": -1,
      },
    });
    expect(erg.durchsetzung).toBe("protokoll");
    expect(erg.befundeImFenster).toBe(true);
    expect(erg.gesamt).toBe(3);
    expect(erg.letztesEreignis).toBe("2026-12-20T11:00:00.000Z");
    expect(erg.nachFunktion).toEqual([{ funktionsNr: "T6", anzahl: 2 }, { funktionsNr: "unbekannt", anzahl: 1 }]);
    expect(erg.nachCode).toEqual([{ code: "TARIF_FUNKTION_NICHT_ENTHALTEN", anzahl: 2 }, { code: "SONSTIGER_CODE", anzahl: 1 }]);
    expect(erg.nachWeg).toEqual([{ weg: "unbekannt", anzahl: 2 }, { weg: "/api/bestand", anzahl: 1 }]);
    expect(erg.nachRolle).toEqual([{ rolle: "leitung", anzahl: 1 }, { rolle: "planer", anzahl: 1 }, { rolle: "unbekannt", anzahl: 1 }]);
    expect(erg.prozessZaehler).toEqual({
      gesamt: 15,
      nachFunktion: [{ funktionsNr: "unbekannt", anzahl: 9 }, { funktionsNr: "T6", anzahl: 4 }, { funktionsNr: "M2", anzahl: 2 }],
      nachCode: [{ code: "SONSTIGER_CODE", anzahl: 11 }, { code: "TARIF_FUNKTION_NICHT_ENTHALTEN", anzahl: 4 }],
      nachTarif: [{ tarif: "unbekannt", anzahl: 11 }, { tarif: "basis", anzahl: 4 }],
    });
    const json = JSON.stringify(erg);
    expect(json).not.toMatch(/p-geheim|m-geheim|SECRET|geheim-kunde|AbCdEfGhIj|geheimtarif/);
  });

  it("W19-01: unterscheidet tarif null/undefined/\"\" als kein_tarif von unbekannten Tarif-IDs (unbekannt)", async () => {
    tarifShadowZuruecksetzen();
    const basis = { waereBlockiert: true, blockiert: false, funktionsNr: "T6", code: "TARIF_FUNKTION_NICHT_ENTHALTEN", stufe: 2, durchsetzung: "protokoll" };
    await tarifShadowErfassen({ ...basis, tarif: null }, { protokollFn: null });
    await tarifShadowErfassen({ ...basis, tarif: undefined }, { protokollFn: null });
    await tarifShadowErfassen({ ...basis, tarif: "" }, { protokollFn: null });
    await tarifShadowErfassen({ ...basis, tarif: "geheim-tarif-xyz" }, { protokollFn: null });
    await tarifShadowErfassen({ ...basis, tarif: "basis" }, { protokollFn: null });
    const z = tarifShadowZaehler();
    expect(z).toEqual({
      "T6|TARIF_FUNKTION_NICHT_ENTHALTEN|kein_tarif": 3,
      "T6|TARIF_FUNKTION_NICHT_ENTHALTEN|unbekannt": 1,
      "T6|TARIF_FUNKTION_NICHT_ENTHALTEN|basis": 1,
    });
    const ausw = tarifShadowAuswertung([], {
      zaehler: z,
      striktZaehler: {
        "S6|TARIF_FUNKTION_NICHT_ENTHALTEN|kein_tarif": 2,
        "S6|TARIF_FUNKTION_NICHT_ENTHALTEN|fremd": 1,
      },
      durchsetzung: "strikt",
    });
    expect(ausw.prozessZaehler.nachTarif).toEqual([
      { tarif: "kein_tarif", anzahl: 3 },
      { tarif: "basis", anzahl: 1 },
      { tarif: "unbekannt", anzahl: 1 },
    ]);
    expect(ausw.striktAbgewiesen.prozessZaehler.nachTarif).toEqual([
      { tarif: "kein_tarif", anzahl: 2 },
      { tarif: "unbekannt", anzahl: 1 },
    ]);
    expect(JSON.stringify(ausw)).not.toContain("geheim-tarif-xyz");
    tarifShadowZuruecksetzen();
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

  it("liefert registrierung (2 UTC-Tage) und zugangsinventur ohne Geheimnisse oder Personenbezug", async () => {
    const g = await ruf(tokens.betreiber, "tage=1");
    expect(Array.isArray(g.registrierung)).toBe(true);
    expect(g.registrierung).toHaveLength(2);
    for (const e of g.registrierung) {
      expect(e.tag).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(e.fehler).toBeUndefined();
      expect(typeof e.gedeckelt).toBe("boolean");
      expect(Array.isArray(e.warnungen)).toBe(true);
    }
    expect(g.zugangsinventur && g.zugangsinventur.fehler).toBeUndefined();
    expect(g.zugangsinventur.summe).toEqual({ ohnePerson: 0, mitPerson: 0, mitPlatzhalter: 0, erstanmeldung: 0 });
    expect(Array.isArray(g.zugangsinventur.betriebe)).toBe(true);
    expect(JSON.stringify(g.registrierung)).not.toMatch(/pfeffer-nur-zum-pruefen|"person"|"herkunft"|abcdef0123456789/);
    expect(JSON.stringify(g.zugangsinventur)).not.toMatch(/pfeffer-nur-zum-pruefen|"person"|"code"|"hash"/);
  });

  it("08.03 GET /lage liefert aggregierte, PII-/mandantenfreie tarifShadow-Auswertung", async () => {
    tarifShadowZuruecksetzen();
    const { protokoll } = await import("../server/lib/schutz.mjs");
    await tarifShadowErfassen({
      waereBlockiert: true,
      blockiert: false,
      funktionsNr: "T6",
      code: "TARIF_FUNKTION_NICHT_ENTHALTEN",
      tarif: "basis",
      stufe: 5,
      durchsetzung: "protokoll",
    }, {
      art: "schreiben",
      pfad: "/api/bestand",
      rolle: "leitung",
      protokollFn: protokoll,
    });
    expect(tarifShadowZaehler()["T6|TARIF_FUNKTION_NICHT_ENTHALTEN|basis"]).toBe(1);
    const g = await ruf(tokens.betreiber, "tage=1");
    expect(g.status).toBe(200);
    expect(g.tarifShadow).toMatchObject({
      durchsetzung: "protokoll",
      befundeImFenster: true,
      gesamt: 1,
      nachFunktion: [{ funktionsNr: "T6", anzahl: 1 }],
      nachCode: [{ code: "TARIF_FUNKTION_NICHT_ENTHALTEN", anzahl: 1 }],
      nachWeg: [{ weg: "/api/bestand", anzahl: 1 }],
      nachRolle: [{ rolle: "leitung", anzahl: 1 }],
      prozessZaehler: {
        gesamt: 1,
        nachFunktion: [{ funktionsNr: "T6", anzahl: 1 }],
        nachCode: [{ code: "TARIF_FUNKTION_NICHT_ENTHALTEN", anzahl: 1 }],
        nachTarif: [{ tarif: "basis", anzahl: 1 }],
      },
    });
    expect(JSON.stringify(g.tarifShadow)).not.toMatch(/"person"|"mandantId"|p-geheim/);
    tarifShadowZuruecksetzen();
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

  it("Öffentliche Registrierung: Tageszahlen, Warnungen, Deckel; fail-closed bei fehlenden oder kaputten Feldern und ohne Leckage", () => {
    const voll = [
      {
        tag: "2026-12-20",
        registrierung: { erfolg: 3, gebremst: 25, fehler: 1 },
        verifizieren: { erfolg: 2, gebremst: 0, abgewiesen: 1 },
        testbetriebe: { angelegt: 4, grenze: 5, tagesgrenzeAbgewiesen: 2 },
        gedeckelt: true,
        warnungen: ["testbetriebe-nahe-grenze", "registrierung-viele-gebremst", "unbekannt-secret-abc"],
        email: "geheim@example.invalid",
        code: "CODE-GEHEIM-1",
      },
      {
        tag: "2026-12-19",
        registrierung: { erfolg: 1, gebremst: 0, fehler: 0 },
        verifizieren: { erfolg: 1, gebremst: 0, abgewiesen: 0 },
        testbetriebe: { angelegt: 1, grenze: 5, tagesgrenzeAbgewiesen: 0 },
        gedeckelt: false,
        warnungen: [],
      },
    ];
    const html = renderToStaticMarkup(React.createElement(RegistrierungKarte, { eintraege: voll }));
    expect(html).toContain("Öffentliche Registrierung");
    expect(html).toContain("2026-12-20");
    expect(html).toContain("Registrierungen: 3 ok, 25 gebremst (429), 1 Fehler");
    expect(html).toContain("Bestätigungen: 2 ok, 0 gebremst, 1 abgewiesen");
    expect(html).toContain("Konto-Testbetriebe: 4/5, 2 an der Grenze abgewiesen");
    expect(html).toContain("gezählt bis zum Deckel");
    expect(html).toContain("Konto-Testbetriebe nahe Tagesgrenze");
    expect(html).toContain("Viele gebremste Registrierungen (429)");
    expect(html).toContain("Weitere Warnung");
    expect(html).toContain(">ok<");
    expect(html).not.toMatch(/geheim@example\.invalid|CODE-GEHEIM-1|unbekannt-secret-abc/);

    for (const leer of [undefined, null, [], "kaputt"]) {
      const h = renderToStaticMarkup(React.createElement(RegistrierungKarte, { eintraege: leer }));
      expect(h).toContain("nicht lesbar");
      expect(h).toContain("Registrierungsdaten nicht verfügbar.");
      expect(h).not.toContain("Registrierungen: 0");
    }
    const fehlerTag = renderToStaticMarkup(React.createElement(RegistrierungKarte, { eintraege: [{ tag: "2026-12-20", fehler: "nicht lesbar" }] }));
    expect(fehlerTag).toContain("2026-12-20");
    expect(fehlerTag).toContain("Tageswerte konnten nicht gelesen werden.");
    expect(fehlerTag).not.toContain("Registrierungen: 0");

    const unvollstaendig = renderToStaticMarkup(React.createElement(RegistrierungKarte, {
      eintraege: [{ tag: "2026-12-20", registrierung: { erfolg: 1, gebremst: 0 } }],
    }));
    expect(unvollstaendig).toContain("unvollständig");
    expect(unvollstaendig).not.toContain("Registrierungen:");

    const fehlendeWarnungen = renderToStaticMarkup(React.createElement(RegistrierungKarte, {
      eintraege: [{
        tag: "2026-12-20",
        registrierung: { erfolg: 1, gebremst: 0, fehler: 0 },
        verifizieren: { erfolg: 1, gebremst: 0, abgewiesen: 0 },
        testbetriebe: { angelegt: 0, grenze: 5, tagesgrenzeAbgewiesen: 0 },
        gedeckelt: false,
      }],
    }));
    expect(fehlendeWarnungen).toContain("unvollständig");
    expect(fehlendeWarnungen).not.toContain(">ok<");
  });

  it("Zugangsinventur: Summen, Ausgenommen, Betriebe, Rollen, Übergang; fail-closed und ohne Geheimnis-/PII-Lecks", () => {
    const inv = {
      stand: "2026-12-20T10:00:00.000Z",
      summe: { ohnePerson: 2, mitPerson: 1, mitPlatzhalter: 1, erstanmeldung: 1, uebergangFaellig: 1 },
      ausgenommen: { demo: 1, gesperrt: 2, abgelaufen: 0, betreiber: 1, sicherung: 1, unlesbar: 0 },
      betriebe: [
        {
          raum: "raum-a",
          betrieb: "m-a",
          ohnePerson: 2,
          mitPerson: 1,
          mitPlatzhalter: 1,
          erstanmeldung: 0,
          rollen: {
            planer: { ohnePerson: 2, mitPerson: 0, mitPlatzhalter: 1 },
            mitarbeiter: { ohnePerson: 0, mitPerson: 1, mitPlatzhalter: 0 },
            sonderrolle: { ohnePerson: 0, mitPerson: 0, mitPlatzhalter: 0 },
          },
          uebergang: { tag: 65, faellig: true },
          code: "PRUEF-CODE-LEAK",
          hash: "HASH-LEAK-9999",
          name: "Max Mustermann",
          person: "p_geheim",
        },
        {
          raum: "raum-b",
          betrieb: "#1",
          ohnePerson: 0,
          mitPerson: 0,
          mitPlatzhalter: 0,
          erstanmeldung: 1,
          rollen: {},
        },
        {
          raum: "leak@example.invalid",
          betrieb: "m-x",
          ohnePerson: 1,
          mitPerson: 0,
          mitPlatzhalter: 0,
          erstanmeldung: 0,
          rollen: {},
        },
      ],
    };
    const html = renderToStaticMarkup(React.createElement(ZugangsinventurKarte, { inventur: inv }));
    expect(html).toContain("Zugangsinventur");
    expect(html).toContain("1 Übergang fällig");
    expect(html).toContain("Ohne Person: 2, Platzhalter: 1, mit Person: 1, Erstanmeldung offen: 1");
    expect(html).toContain("Ausgenommen: Demo 1, gesperrt 2, abgelaufen 0, Betreiber 1, Sicherung 1, unlesbar 0");
    expect(html).toContain("raum-a / m-a");
    expect(html).toContain("Übergang Tag 65 (fällig)");
    expect(html).toContain("Planung: 2 ohne, 1 Platzhalter");
    expect(html).toContain("Beschäftigte: 1 mit");
    expect(html).toContain("raum-b / #1");
    expect(html).toContain("Betriebseintrag unvollständig oder nicht lesbar.");
    expect(html).not.toMatch(/PRUEF-CODE-LEAK|HASH-LEAK-9999|Max Mustermann|p_geheim|leak@example\.invalid/);

    for (const bad of [undefined, null, { fehler: "nicht lesbar" }]) {
      const h = renderToStaticMarkup(React.createElement(ZugangsinventurKarte, { inventur: bad }));
      expect(h).toContain("nicht lesbar");
      expect(h).toContain("Zugangsinventur nicht verfügbar.");
      expect(h).not.toContain("Ohne Person: 0");
    }
    const unvollst = renderToStaticMarkup(React.createElement(ZugangsinventurKarte, {
      inventur: { stand: "2026-12-20T10:00:00.000Z", summe: { ohnePerson: 0 }, ausgenommen: {}, betriebe: [] },
    }));
    expect(unvollst).toContain("unvollständig");
    expect(unvollst).not.toContain("Ohne Person: 0");

    const fehlerUebergang = renderToStaticMarkup(React.createElement(ZugangsinventurKarte, {
      inventur: {
        ...inv,
        summe: { ohnePerson: 1, mitPerson: 0, mitPlatzhalter: 0, erstanmeldung: 0 },
        betriebe: [{ raum: "raum-c", betrieb: "m-c", ohnePerson: 1, mitPerson: 0, mitPlatzhalter: 0, erstanmeldung: 0, rollen: {}, uebergang: { tag: -1 } }],
      },
    }));
    expect(fehlerUebergang).toContain("Übergang unvollständig");

    const sauber = renderToStaticMarkup(React.createElement(ZugangsinventurKarte, {
      inventur: {
        stand: "2026-12-20T10:00:00.000Z",
        summe: { ohnePerson: 0, mitPerson: 2, mitPlatzhalter: 0, erstanmeldung: 0 },
        ausgenommen: { demo: 0, gesperrt: 0, abgelaufen: 0, betreiber: 1, sicherung: 0, unlesbar: 0 },
        betriebe: [],
      },
    }));
    expect(sauber).toContain(">ok<");
    expect(sauber).toContain("Keine aktiven Betriebszugänge gezählt.");
  });

  it("BetreiberLageInhalt bindet Registrierung, Zugangsinventur und Protokoll zusammen (fail-closed bei fehlenden Feldern)", () => {
    const html = renderToStaticMarkup(React.createElement(BetreiberLageInhalt, {
      d: { zaehl: {}, protokoll: { treffer: 0, zeilen: [] } },
      tage: 7,
      art: "",
      ausgang: "",
      setze: () => {},
      laeuft: false,
    }));
    expect(html).toContain("Öffentliche Registrierung");
    expect(html).toContain("Registrierungsdaten nicht verfügbar.");
    expect(html).toContain("Zugangsinventur");
    expect(html).toContain("Zugangsinventur nicht verfügbar.");
    expect(html).toContain("Protokoll-Einsicht");
    expect(html).toContain("Keine Zeilen im gewählten Zeitraum.");
  });
});
