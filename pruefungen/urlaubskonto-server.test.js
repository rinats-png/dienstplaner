/* Urlaubskonto (Betreiberauftrag 13.12.2026, 13 Uhr): Rechte je Ereignistyp, Sicht, Schutz des allgemeinen Speicherns,
   Wiederherstellung und POST /api/urlaubskonto über den echten Serverweg. Feste Uhr, Wegwerfablage, erfundene Daten. */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { urlaubskontoAktion, urlaubskontenAusGespeichert, VERFALL_FESTSTELLUNG_AN } from "../server/lib/urlaubskonto.mjs";
import { bestandFuerRolle, zusammenfuehren, darf } from "../server/lib/rechte.mjs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { urlaubshinweiseFaellig } from "../src/lib/zustellung.js";
import { ResturlaubSchalter, NUR_BEI_LEITUNG } from "../src/ansichten/resturlaub-hinweise.jsx";
import { urlaubskontenBereinigen } from "../server/lib/urlaubsfristen.mjs";
import { raeumen } from "../server/lib/aufbewahrung.mjs";
import { urlaubskonto, urlaubsfristen, halbtagLage } from "../src/lib/fachlogik.js";

const JETZT = new Date("2028-01-15T09:00:00Z");
const HEUTE = "2028-01-15";
const person = (id, rolle, extra = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], urlaubsanspruch: 30, urlaubsuebertrag: 0, ...extra });
const betrieb = () => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1" }], dienstarten: [], einstellungen: { urlaubsfristen: { ab: 2027 } },
  abwesenheiten: [], abweichungen: {}, nachrichten: [], anfragen: [],
  personen: [person("l1", "leitung"), person("pl", "planer"), person("r1", "betriebsrat"), person("ma", "mitarbeiter"), person("x", "mitarbeiter")] });
const wer = (rolle, pid) => ({ personId: pid, name: `V${pid}`, rolle });
const aktion = (m, rolle, pid, rumpf) => urlaubskontoAktion(m, rumpf, wer(rolle, pid), (r) => darf(rolle, r), { jetzt: JETZT, heute: HEUTE, fristen: urlaubsfristen, arbeitstag: halbtagLage });
const ereignis = (m, rolle, pid, personId, e) => aktion(m, rolle, pid, { aktion: "ereignis", personId, ereignis: e });
const hinweis = { typ: "hinweis", posten: [{ jahr: 2027, art: null, tage: 30, fristEnde: "2028-12-31" }], aufforderung: true, belehrung: true, kanal: "mitteilung" };

describe("Rechte je Ereignistyp", () => {
  it("Korrektur nur die Leitung; Planung und Beschäftigte 403", () => {
    const k = { typ: "korrektur", jahr: 2027, art: "mindest", tage: 2, grund: "Nachberechnung" };
    expect(ereignis(betrieb(), "planer", "pl", "x", k)).toMatchObject({ status: 403 });
    expect(ereignis(betrieb(), "mitarbeiter", "x", "x", k)).toMatchObject({ status: 403 });
    const r = ereignis(betrieb(), "leitung", "l1", "x", k);
    expect(r.ereignisse[0]).toMatchObject({ typ: "korrektur", tage: 2, am: JETZT.toISOString(), von: { personId: "l1", rolle: "leitung" } });
  });
  it("Hinweis: Leitung und Planung; Kenntnisnahme in der App nur die Person selbst, einmal", () => {
    expect(ereignis(betrieb(), "mitarbeiter", "x", "x", hinweis)).toMatchObject({ status: 403 });
    const h = ereignis(betrieb(), "planer", "pl", "x", { ...hinweis, id: "fremd", am: "1999-01-01" });
    expect(h.ereignisse[0].id).not.toBe("fremd");
    expect(h.ereignisse[0].am).toBe(JETZT.toISOString());
    const hid = h.ereignisse[0].id;
    expect(ereignis(h.mandant, "mitarbeiter", "ma", "x", { typ: "kenntnisnahme", hinweisId: hid, weg: "app" })).toMatchObject({ status: 403 });
    expect(ereignis(h.mandant, "leitung", "l1", "x", { typ: "kenntnisnahme", hinweisId: hid, weg: "app" })).toMatchObject({ status: 403 });
    const k = ereignis(h.mandant, "mitarbeiter", "x", "x", { typ: "kenntnisnahme", hinweisId: hid, weg: "app", datum: "2020-01-01" });
    expect(k.ereignisse[0]).toMatchObject({ weg: "app", datum: HEUTE });
    expect(ereignis(k.mandant, "mitarbeiter", "x", "x", { typ: "kenntnisnahme", hinweisId: hid, weg: "app" }).ereignisse).toEqual([]);
    expect(ereignis(k.mandant, "planer", "pl", "x", { typ: "kenntnisnahme", hinweisId: hid, weg: "unterschrift", nachweis: "Empfangsbestätigung", datum: "2028-02-01" })).toMatchObject({ status: 422 });
    expect(ereignis(k.mandant, "mitarbeiter", "x", "x", { typ: "kenntnisnahme", hinweisId: "gibtsnicht", weg: "app" })).toMatchObject({ status: 404 });
  });
  it("Hinweis erzeugt eine Mitteilung an genau diese Person; ausgeschaltet keine; die Mitteilung ist kein Nachweis", () => {
    const h = ereignis(betrieb(), "planer", "pl", "x", { ...hinweis, nachrichtId: "fremd" });
    const id = h.ereignisse[0].nachrichtId;
    expect(h.zustellen).toEqual([id]);
    expect(h.mandant.nachrichten).toHaveLength(1);
    expect(h.mandant.nachrichten[0]).toMatchObject({ id, personId: "x", art: "urlaubVerfaellt", ziel: "meine" });
    expect(h.mandant.urlaubskonten.x.ereignisse.map((e) => e.typ)).toEqual(["hinweis"]);
    const m = betrieb();
    m.einstellungen.resturlaubHinweise = "aus";
    const aus = ereignis(m, "planer", "pl", "x", { ...hinweis, nachrichtId: "fremd" });
    expect(aus.ereignisse[0].nachrichtId).toBeUndefined();
    expect(aus.zustellen).toBeUndefined();
    expect(aus.mandant.nachrichten).toEqual([]);
  });
  it("Verfall: seit 17.12.2026 freigegeben, aber nur die Leitung und nur nach der Prüfung der Voraussetzungen (Frist, Hinweis, Kenntnisnahme, Prüfpunkte, Umfang)", () => {
    expect(VERFALL_FESTSTELLUNG_AN).toBe(true);
    const verfall = { typ: "verfall", jahr: 2027, art: "mindest", fristEnde: "2027-12-31", tage: 20, begruendung: "Hinweis vom 01.09.2027, bestätigt" };
    const evt = (id, typ, am, f) => ({ id, typ, am: `${am}T09:00:00.000Z`, von: { personId: "l1", rolle: "leitung" }, ...f });
    const aufteilung = evt("a1", "aufteilung", "2027-01-02", { jahr: 2027, tage: { mindest: 20, vertrag: 10 } });
    const hin = evt("h1", "hinweis", "2027-09-01", { posten: [{ jahr: 2027, art: null, tage: 20, fristEnde: "2027-12-31" }], aufforderung: true, belehrung: true, kanal: "mitteilung" });
    const kenntnis = evt("k1", "kenntnisnahme", "2027-09-02", { hinweisId: "h1", weg: "app", datum: "2027-09-02" });
    const mit = (ereignisse) => { const m = betrieb(); m.einstellungen.urlaubsfristen = { ab: 2027, tilgung: "fruehesteFrist", hinweisVorlaufTage: 92, regeln: {} }; m.urlaubskonten = { x: { ereignisse } };
      m.personen = m.personen.map((q) => (q.id === "x" ? { ...q, arbeitszeitverteilung: [{ ab: "2020-01-01", tage: [1, 2, 3, 4, 5] }] } : q)); return m; };
    /* ohne dokumentierten Hinweis und ohne Kenntnisnahme: nie ein Verfall, auch nicht für die Leitung */
    const ohne = ereignis(mit([aufteilung]), "leitung", "l1", "x", verfall);
    expect(ohne).toMatchObject({ status: 409 });
    expect(ohne.grund).toMatch(/Anspruch bleibt erhalten/);
    expect(ereignis(betrieb(), "leitung", "l1", "x", verfall)).toMatchObject({ status: 409 });
    /* Hinweis ohne Kenntnisnahme genügt nicht */
    expect(ereignis(mit([aufteilung, hin]), "leitung", "l1", "x", verfall)).toMatchObject({ status: 409 });
    /* Rechte: Planung und Beschäftigte nie (auch bei erfüllten Voraussetzungen) */
    const voll = mit([aufteilung, hin, kenntnis]);
    expect(ereignis(voll, "planer", "pl", "x", verfall)).toMatchObject({ status: 403 });
    expect(ereignis(voll, "mitarbeiter", "x", "x", verfall)).toMatchObject({ status: 403 });
    expect(ereignis(voll, "betriebsrat", "r1", "x", verfall)).toMatchObject({ status: 403 });
    /* mehr als die abgedeckten Tage: abgewiesen */
    expect(ereignis(voll, "leitung", "l1", "x", { ...verfall, tage: 21 })).toMatchObject({ status: 409 });
    /* Frist noch nicht abgelaufen: abgewiesen */
    expect(ereignis(voll, "leitung", "l1", "x", { ...verfall, fristEnde: "2028-12-31" })).toMatchObject({ status: 409 });
    /* alle Voraussetzungen erfüllt: die Leitung stellt fest; der Server setzt Zeit und Person; ein Storno hebt auf */
    const ok = ereignis(voll, "leitung", "l1", "x", verfall);
    expect(ok.grund).toBeUndefined();
    expect(ok.ereignisse[0]).toMatchObject({ typ: "verfall", tage: 20, am: JETZT.toISOString(), von: { personId: "l1", rolle: "leitung" } });
    /* nicht zweimal für dieselbe Frist */
    expect(ereignis(ok.mandant, "leitung", "l1", "x", verfall)).toMatchObject({ status: 409 });
    const zurueck = ereignis(ok.mandant, "leitung", "l1", "x", { typ: "storno", bezug: ok.ereignisse[0].id, grund: "irrtümlich" });
    expect(zurueck.status).toBeUndefined();
    expect(ereignis(zurueck.mandant, "leitung", "l1", "x", verfall).status).toBeUndefined();
  });
  it("doppelte Übernahme abgewiesen; Storno nur für stornierbare und nur einmal", () => {
    const u = { typ: "uebernahme", jahr: 2026, art: "mindest", tage: 3, grund: "Altsystem" };
    const a = ereignis(betrieb(), "leitung", "l1", "x", u);
    expect(ereignis(a.mandant, "leitung", "l1", "x", u)).toMatchObject({ status: 409 });
    const s = ereignis(a.mandant, "leitung", "l1", "x", { typ: "storno", bezug: a.ereignisse[0].id, grund: "falsch" });
    expect(s.mandant.urlaubskonten.x.ereignisse).toHaveLength(2);   // nichts gelöscht
    expect(ereignis(s.mandant, "leitung", "l1", "x", { typ: "storno", bezug: a.ereignisse[0].id, grund: "nochmal" })).toMatchObject({ status: 409 });
    const h = ereignis(s.mandant, "leitung", "l1", "x", hinweis);
    expect(ereignis(h.mandant, "leitung", "l1", "x", { typ: "storno", bezug: h.ereignisse[0].id, grund: "x" })).toMatchObject({ status: 422 });
  });
  it("Einstellung nur die Leitung; erstes Fristenjahr fest, sobald Einträge bestehen", () => {
    expect(aktion(betrieb(), "planer", "pl", { aktion: "einstellung", einstellung: { ab: 2027 } })).toMatchObject({ status: 403 });
    const a = ereignis(betrieb(), "leitung", "l1", "x", hinweis);
    expect(aktion(a.mandant, "leitung", "l1", { aktion: "einstellung", einstellung: { ab: 2028 } })).toMatchObject({ status: 409 });
    const b = aktion(a.mandant, "leitung", "l1", { aktion: "einstellung", einstellung: { ab: 2027, tilgung: "gesetzlichZuerst" } });
    expect(b.mandant.einstellungen.urlaubsfristen).toMatchObject({ ab: 2027, tilgung: "gesetzlichZuerst" });
    expect(b.mandant.einstellungen.urlaubsfristen.verlauf).toHaveLength(1);
  });
  it("Jahreswechsel hält den Stand einmal je Jahr fest (keine doppelte Gutschrift)", () => {
    const a = aktion(betrieb(), "planer", "pl", { aktion: "jahreswechsel" });
    expect(a.ereignisse.length).toBe(5);
    expect(a.ereignisse[0]).toMatchObject({ typ: "jahresstand", jahr: 2027, rest: 30 });
    expect(aktion(a.mandant, "planer", "pl", { aktion: "jahreswechsel" }).ereignisse).toEqual([]);
    expect(aktion(betrieb(), "mitarbeiter", "x", { aktion: "jahreswechsel" })).toMatchObject({ status: 403 });
  });
});

describe("Sicht und allgemeines Speichern", () => {
  const mitKonto = () => {
    let m = betrieb();
    m = ereignis(m, "leitung", "l1", "x", hinweis).mandant;
    m = ereignis(m, "leitung", "l1", "x", { typ: "arbeitsunfaehigkeit", vonTag: "2027-03-01", bisTag: "2027-03-02", nachweis: true, langandauernd: false }).mandant;
    m = ereignis(m, "leitung", "l1", "ma", hinweis).mandant;
    return { version: 9, stand: 1, session: null, mandanten: [m] };
  };
  const sitz = (rolle, p) => ({ rolle, person: p, betrieb: 0 });
  const konten = (b) => b.mandanten[0].urlaubskonten;
  it("Leitung alles, Planung einheitlich nur den Vermerk, Beschäftigte und Schichtverantwortung nur das eigene, Betriebsrat nichts", () => {
    expect(konten(bestandFuerRolle(mitKonto(), sitz("leitung", "l1"))).x.ereignisse.map((e) => e.typ)).toEqual(["hinweis", "arbeitsunfaehigkeit"]);
    /* Planung: jedes fremde Konto gleich — mit Arbeitsunfähigkeit, ohne, oder ganz ohne Einträge. */
    const pl = bestandFuerRolle(mitKonto(), sitz("planer", "pl"));
    const mp = pl.mandanten[0];
    const fremd = mp.personen.filter((q) => q.id !== "pl");
    expect(fremd.length).toBeGreaterThan(2);
    for (const q of fremd) {
      expect(konten(pl)[q.id]).toEqual({ beiLeitung: true });
      expect(urlaubsfristen(mp, q, HEUTE)).toEqual({ beiLeitung: true, vermerk: "Urlaubskonto liegt bei der Leitung" });
      expect(urlaubskonto(mp, q, 2027)).toMatchObject({ anspruch: null, rest: null, beiLeitung: true });
    }
    expect(konten(pl).pl).toBeUndefined();   // eigenes Konto ohne Einträge: gerechnet wie für alle Beschäftigten
    const text = JSON.stringify(konten(pl));
    for (const f of ["arbeitsunfaehigkeit", "2027-03-01", "langandauernd", "nachweis", "hinweis"]) expect(text).not.toContain(f);
    /* Ohne jeden Eintrag sieht die Sicht genauso aus. */
    const leer = { version: 9, stand: 1, session: null, mandanten: [betrieb()] };
    expect(konten(bestandFuerRolle(leer, sitz("planer", "pl")))).toEqual(konten(pl));
    /* Ohne Fristenführung kommt nichts hinzu. */
    const ohne = JSON.parse(JSON.stringify(leer)); delete ohne.mandanten[0].einstellungen.urlaubsfristen;
    expect(konten(bestandFuerRolle(ohne, sitz("planer", "pl")))).toBeUndefined();
    const b = mitKonto();
    b.mandanten[0].personen.push(person("s1", "subplaner"));
    b.mandanten[0] = ereignis(b.mandanten[0], "leitung", "l1", "s1", hinweis).mandant;
    expect(Object.keys(konten(bestandFuerRolle(b, sitz("subplaner", "s1"))))).toEqual(["s1"]);
    expect(Object.keys(konten(bestandFuerRolle(mitKonto(), sitz("mitarbeiter", "x"))))).toEqual(["x"]);
    expect(konten(bestandFuerRolle(mitKonto(), sitz("mitarbeiter", "r9")) || {})).toEqual({});
    expect(konten(bestandFuerRolle(mitKonto(), sitz("betriebsrat", "r1")))).toBeUndefined();
  });
  it("das allgemeine Speichern ändert weder Konten noch Fristeinstellung", () => {
    for (const s of [sitz("leitung", "l1"), sitz("planer", "pl")]) {
      const geschickt = bestandFuerRolle(mitKonto(), s);
      geschickt.mandanten[0].urlaubskonten = { x: { ereignisse: [] } };
      geschickt.mandanten[0].einstellungen = { ...geschickt.mandanten[0].einstellungen, urlaubsfristen: { ab: 2030 } };
      const aus = zusammenfuehren(mitKonto(), geschickt, s);
      expect(aus.verweigert).toBeUndefined();
      expect(aus.mandanten[0].urlaubskonten.x.ereignisse).toHaveLength(2);
      expect(aus.mandanten[0].einstellungen.urlaubsfristen).toEqual({ ab: 2027 });
    }
    expect(urlaubskontenAusGespeichert(null, { urlaubskonten: {}, einstellungen: { urlaubsfristen: { ab: 2027 }, a: 1 } })).toEqual({ einstellungen: { a: 1 } });
  });
  it("mit Fristen bleibt der bisherige Urlaubsübertrag beim Speichern wie gespeichert; ohne Fristen unverändert schreibbar", () => {
    const alt = mitKonto();
    alt.mandanten[0].personen.find((p) => p.id === "x").urlaubsuebertrag = 3;
    for (const s of [sitz("leitung", "l1"), sitz("planer", "pl")]) {
      const geschickt = bestandFuerRolle(alt, s);
      geschickt.mandanten[0].personen.find((p) => p.id === "x").urlaubsuebertrag = 20;
      geschickt.mandanten[0].personen.push(person("neu", "mitarbeiter", { urlaubsuebertrag: 9 }));
      const aus = zusammenfuehren(alt, geschickt, s);
      expect(aus.verweigert).toBeUndefined();
      const wert = (id) => aus.mandanten[0].personen.find((p) => p.id === id).urlaubsuebertrag;
      expect([wert("x"), wert("neu")]).toEqual([3, 0]);
      const ohne = JSON.parse(JSON.stringify(alt));
      delete ohne.mandanten[0].einstellungen.urlaubsfristen;
      const frei = bestandFuerRolle(ohne, s);
      frei.mandanten[0].personen.find((p) => p.id === "x").urlaubsuebertrag = 20;
      expect(zusammenfuehren(ohne, frei, s).mandanten[0].personen.find((p) => p.id === "x").urlaubsuebertrag).toBe(20);
    }
    const [vorher, zurueck] = [alt.mandanten[0], { ...alt.mandanten[0], personen: [person("x", "mitarbeiter", { urlaubsuebertrag: 7 }), person("weg", "mitarbeiter", { urlaubsuebertrag: 4 })] }];
    expect(urlaubskontenAusGespeichert(vorher, zurueck, { neueBehalten: true }).personen.map((p) => p.urlaubsuebertrag)).toEqual([3, 4]);
  });
  it("Betreiber-PUT: neuer Betrieb ohne Konten und Fristen, bestehender unverändert", () => {
    const alt = mitKonto();
    const s = { rolle: "betreiber", person: null, betrieb: 0 };
    const u = JSON.parse(JSON.stringify(alt));
    u.mandanten[0].urlaubskonten = {};
    u.mandanten.push({ ...JSON.parse(JSON.stringify(alt.mandanten[0])), id: "m2", name: "Neu" });
    const aus = zusammenfuehren(alt, u, s);
    const neu = aus.mandanten.find((m) => m.id === "m2");
    expect(neu.urlaubskonten).toBeUndefined();
    expect(neu.einstellungen.urlaubsfristen).toBeUndefined();
    expect(aus.mandanten.find((m) => m.id === "m1").urlaubskonten.x.ereignisse).toHaveLength(2);
  });
  it("Anonymisieren über das Speichern nimmt das Konto mit; Löschlauf leert alte Freitexte und anonymisierte Konten", () => {
    const s = sitz("leitung", "l1");
    const geschickt = bestandFuerRolle(mitKonto(), s);
    const px = geschickt.mandanten[0].personen.find((p) => p.id === "x");
    Object.assign(px, { anonym: true, vorname: "", nachname: "" });
    const aus = zusammenfuehren(mitKonto(), geschickt, s);
    expect(aus.verweigert).toBeUndefined();
    expect(aus.mandanten[0].urlaubskonten.x).toBeUndefined();
    let m = mitKonto().mandanten[0];
    m = ereignis(m, "leitung", "l1", "ma", { typ: "pruefvermerk", text: "Gespräch geführt" }).mandant;
    const r = urlaubskontenBereinigen(m, { grundStichtag: "2028-02-01", heute: "2030-01-01" });
    expect(r.urlaubskonten.ma.ereignisse.find((e) => e.typ === "pruefvermerk")).toMatchObject({ text: "", textGeloescht: "2030-01-01" });
    expect(urlaubskontenBereinigen(m, { grundStichtag: "2028-01-01" })).toBe(m);
    const anon = { ...m, personen: m.personen.map((p) => (p.id === "x" ? { ...p, anonym: true } : p)) };
    expect(Object.keys(urlaubskontenBereinigen(anon).urlaubskonten)).toEqual(["ma"]);
    const lauf = raeumen({ ...anon, aufbewahrung: {} }, "2028-01-15").mandant;
    expect(Object.keys(lauf.urlaubskonten)).toEqual(["ma"]);
  });
  it("Einrichten: Bezugsjahr des Altbestands setzt der Server und behält es", () => {
    const m = betrieb(); delete m.einstellungen.urlaubsfristen;
    const a = aktion(m, "leitung", "l1", { aktion: "einstellung", einstellung: { ab: 2029, altbestandJahr: 2001 } });
    expect(a.mandant.einstellungen.urlaubsfristen.altbestandJahr).toBe(2028);
    const b = aktion(a.mandant, "leitung", "l1", { aktion: "einstellung", einstellung: { ab: 2029 } });
    expect(b.mandant.einstellungen.urlaubsfristen.altbestandJahr).toBe(2028);
  });
});

describe("Urlaubskonto mit Fristen (Adapter)", () => {
  it("Übertrag abgeleitet statt Urlaubsübertrag je Jahr; vor dem Fristenjahr wie bisher", () => {
    const m = betrieb();
    const p = m.personen.find((q) => q.id === "x");
    p.urlaubsuebertrag = 3;
    const k26 = urlaubskonto(m, p, 2026), k27 = urlaubskonto(m, p, 2027), k28 = urlaubskonto(m, p, 2028);
    expect(k26.anspruch).toBe(33);
    expect(k27).toMatchObject({ anspruch: 33, uebertrag: 3, rest: 33 });
    expect(k28).toMatchObject({ anspruch: 63, uebertrag: 33, rest: 63 });
  });
});

/* ------------------------------ echter Serverweg ------------------------------ */
const WIRT = "127.0.0.1:3000";
let wurzel, laden, daten, B, sitzungAnlegen;
describe("POST /api/urlaubskonto", { timeout: 120000 }, () => {
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-urlaubskonto-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    daten = (await import("../server/funktionen/daten.mjs")).default;
    B = await import("../server/lib/bestand.mjs");
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(JETZT);
  }, 120000);
  afterAll(async () => {
    vi.useRealTimers();
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });
  let nr = 0;
  const anfrage = async (rumpf, token) => {
    nr += 1;
    const a = await daten(new Request(`http://${WIRT}/api/urlaubskonto`, { method: "POST", headers: { host: WIRT, origin: `http://${WIRT}`,
      "x-forwarded-for": `10.31.0.${nr % 250}`, "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(rumpf) }), {});
    return { status: a.status, ...(await a.json().catch(() => ({}))) };
  };
  const token = async (id, rolle, raum) => (await sitzungAnlegen({ bestand: raum, name: `V${id}`, rolle, person: id, betrieb: 0, mandantId: "m1", einheit: null }, 3600000)).token;
  it("Leitung schreibt, Planung darf keine Korrektur, Beschäftigte bestätigen den eigenen Hinweis", async () => {
    const raum = "urlaubskonto-1";
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [betrieb()] }, { durch: "Pruefung" });
    const tl = await token("l1", "leitung", raum), tp = await token("pl", "planer", raum), tx = await token("x", "mitarbeiter", raum);
    const k = { aktion: "ereignis", personId: "x", ereignis: { typ: "korrektur", jahr: 2027, art: "mindest", tage: 1, grund: "Test" } };
    expect((await anfrage(k, tp)).status).toBe(403);
    expect((await anfrage(k, tl)).status).toBe(200);
    const h = await anfrage({ aktion: "ereignis", personId: "x", ereignis: hinweis }, tp);
    expect(h.status).toBe(200);
    expect((await anfrage({ aktion: "ereignis", personId: "x", ereignis: { typ: "kenntnisnahme", hinweisId: h.ereignisse[0].id, weg: "app" } }, tx)).status).toBe(200);
    expect((await anfrage({ aktion: "ereignis", personId: "x", ereignis: { typ: "verfall", jahr: 2027, art: "mindest", fristEnde: "2027-12-31", tage: 1, begruendung: "x" } }, tl)).status).toBe(409);
    expect((await anfrage({ aktion: "unbekannt" }, tl)).status).toBe(400);
    const m = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    expect(m.urlaubskonten.x.ereignisse.map((e) => e.typ)).toEqual(["korrektur", "hinweis", "kenntnisnahme"]);
  });
});

describe("Anzeige, Hinweise und Einrichtung mit Korrekturen", () => {
  const korrigiert = (jahr, t, extra = {}) => {
    const m = betrieb();
    Object.assign(m.personen.find((p) => p.id === "x"), extra);
    return ereignis(m, "leitung", "l1", "x", { typ: "korrektur", jahr, art: "mindest", tage: t, grund: "Nachberechnung" }).mandant;
  };
  const x = (m) => m.personen.find((p) => p.id === "x");
  it("Korrektur für ein Vorjahr steht im Übertrag: Anspruch − genommen = Rest", () => {
    const k = urlaubskonto(korrigiert(2027, 2), x(korrigiert(2027, 2)), 2028);
    expect(k).toMatchObject({ anspruch: 62, genommen: 0, rest: 62, uebertrag: 32 });
  });
  it("Korrektur für das laufende Jahr zählt zum Anspruch, nicht zum Übertrag", () => {
    const m = korrigiert(2028, -3);
    expect(urlaubskonto(m, x(m), 2028)).toMatchObject({ anspruch: 57, rest: 57, uebertrag: 30 });
  });
  it("im Jahr nach dem Austritt entsteht in der Anzeige kein neuer Anspruch", () => {
    const m = betrieb();
    x(m).austritt = "2027-12-31";
    const k = urlaubskonto(m, x(m), 2028);
    expect(k).toMatchObject({ anspruch: 30, rest: 30, uebertrag: 30 });
    x(m).austritt = "2026-12-31";
    const n = { ...m, personen: [...m.personen] };
    expect(urlaubskonto(n, x(n), 2028)).toMatchObject({ anspruch: 0, rest: 0 });
  });
  it("Resturlaub-Hinweise rechnen Korrekturen mit", () => {
    const offen = (m) => urlaubshinweiseFaellig(m, "2028-11-01").find((f) => f.person.id === "x");
    expect(offen(betrieb()).offen).toBe(60);
    expect(offen(korrigiert(2027, 2)).offen).toBe(62);
    expect(offen(korrigiert(2028, -60))).toBeUndefined();
  });
  it("erstes Fristenjahr vor dem Bezugsjahr: abgewiesen, solange ein Übertrag sonst wegfiele", () => {
    const m = betrieb(); delete m.einstellungen.urlaubsfristen;
    x(m).urlaubsuebertrag = 4;
    const ein = (mm, ab) => aktion(mm, "leitung", "l1", { aktion: "einstellung", einstellung: { ab } });
    expect(ein(m, 2027)).toMatchObject({ status: 422, grund: expect.stringMatching(/erst ab 2028.*1 Person /) });
    const ab28 = ein(m, 2028);
    expect(ab28.mandant.einstellungen.urlaubsfristen.ab).toBe(2028);
    expect(ein(ab28.mandant, 2027)).toMatchObject({ status: 422 });
    x(m).austritt = "2026-06-30";
    expect(ein(m, 2027).mandant).toBeDefined();
    delete x(m).austritt; x(m).urlaubsuebertrag = 0;
    expect(ein(m, 2027).mandant).toBeDefined();
  });
});

describe("Reihenfolge der Verrechnung: Grundlage in der Einstellung samt Historie (8B)", () => {
  const stelle = (m, einstellung) => aktion(m, "leitung", "l1", { aktion: "einstellung", einstellung });
  it("Pflichtangabe; der frühere Stand bleibt mit Grundlage im Verlauf", () => {
    expect(stelle(betrieb(), { ab: 2027, tilgung: "mehrurlaubZuerst" })).toMatchObject({ status: 422 });
    const a = stelle(betrieb(), { ab: 2027, tilgung: "mehrurlaubZuerst", tilgungGrundlage: " MTV § 9 " });
    expect(a.mandant.einstellungen.urlaubsfristen.tilgungGrundlage).toBe("MTV § 9");
    const b = stelle(a.mandant, { ab: 2027, tilgung: "gesetzlichZuerst", tilgungGrundlage: "überholt" });
    expect(b.mandant.einstellungen.urlaubsfristen.tilgungGrundlage).toBeUndefined();
    expect(b.mandant.einstellungen.urlaubsfristen.verlauf[1].vorher).toMatchObject({ tilgung: "mehrurlaubZuerst", tilgungGrundlage: "MTV § 9" });
  });
});

describe("Halbe Urlaubstage am Schreibweg (6B)", () => {
  const halbtag = { typ: "halbtag", datum: "2027-03-02" };
  const MO_FR = [{ ab: "2020-01-01", tage: [0, 1, 2, 3, 4] }];
  const an = (azv = MO_FR) => {
    const m = aktion(betrieb(), "leitung", "l1", { aktion: "einstellung", einstellung: { ab: 2027, halbeTage: { grundlage: "TV § 3" } } }).mandant;
    return { ...m, personen: m.personen.map((p) => (p.id === "x" && azv ? { ...p, arbeitszeitverteilung: azv } : p)) };
  };
  it("aus: 409; ein: nur Leitung und nur aus Mehrurlaub; Konto zählt 0,5 als genommen", () => {
    expect(ereignis(betrieb(), "leitung", "l1", "x", halbtag)).toMatchObject({ status: 409 });
    expect(ereignis(an(), "planer", "pl", "x", halbtag)).toMatchObject({ status: 403 });
    expect(ereignis(an(), "leitung", "l1", "x", halbtag)).toMatchObject({ status: 422 });
    const mit = ereignis(an(), "leitung", "l1", "x", { typ: "aufteilung", jahr: 2027, tage: { mindest: 20, vertrag: 10 } }).mandant;
    const a = ereignis(mit, "leitung", "l1", "x", halbtag);
    const p = a.mandant.personen.find((q) => q.id === "x");
    expect(urlaubskonto(a.mandant, p, 2027)).toMatchObject({ anspruch: 30, genommen: 0.5, rest: 29.5 });
    expect(ereignis(a.mandant, "leitung", "l1", "x", halbtag)).toMatchObject({ status: 422 });
  });
});

describe("Halber Tag nur an einem Arbeitstag (6B)", () => {
  const vorbereitet = (azv) => {
    let m = aktion(betrieb(), "leitung", "l1", { aktion: "einstellung", einstellung: { ab: 2027, halbeTage: { grundlage: "TV § 3" } } }).mandant;
    if (azv) m = { ...m, personen: m.personen.map((p) => (p.id === "x" ? { ...p, arbeitszeitverteilung: azv } : p)) };
    return ereignis(m, "leitung", "l1", "x", { typ: "aufteilung", jahr: 2027, tage: { mindest: 20, vertrag: 10 } }).mandant;
  };
  const halb = (m, datum) => ereignis(m, "leitung", "l1", "x", { typ: "halbtag", datum });
  it("Sonntag, Feiertag und freier Tag ohne Dienst: abgewiesen; mit eingetragenem Dienst angenommen", () => {
    const m = vorbereitet([{ ab: "2020-01-01", tage: [0, 1, 2, 3, 4] }]);
    for (const d of ["2027-03-07", "2027-01-01", "2027-03-06"]) expect(halb(m, d), d).toMatchObject({ status: 422, grund: expect.stringMatching(/kein Dienst/) });
    expect(halb({ ...m, abweichungen: { "x|2027-03-07": "F" } }, "2027-03-07").ereignisse).toHaveLength(1);
  });
  it("ohne Plan und Verteilung nicht bestimmbar: Hinweis, kein Abzug", () => {
    expect(halb(vorbereitet(null), "2027-03-02")).toMatchObject({ status: 422, grund: expect.stringMatching(/nicht eindeutig/) });
  });
});

describe("Resturlaub-Hinweise bei Fristenführung", () => {
  it("unbekannter Rest wird nicht als 0 gewertet; die Einstellung sagt, dass Hinweise nur bei der Leitung entstehen", () => {
    const b = { version: 9, stand: 1, session: null, mandanten: [betrieb()] };
    const sicht = (rolle, pid) => bestandFuerRolle(b, { rolle, person: pid, betrieb: 0 }).mandanten[0];
    const faellig = (m) => urlaubshinweiseFaellig(m, "2027-11-15").map((x) => x.person.id);
    expect(faellig(sicht("leitung", "l1"))).toContain("x");
    expect(faellig(sicht("planer", "pl")).filter((id) => id !== "pl")).toEqual([]);
    const karte = (m) => renderToStaticMarkup(createElement(ResturlaubSchalter, { sitz: { mandant: m, person: { rolle: "leitung" } }, akt: {} }));
    expect(karte(betrieb())).toContain(NUR_BEI_LEITUNG);
    expect(karte({ ...betrieb(), einstellungen: {} })).not.toContain(NUR_BEI_LEITUNG);
  });
});
