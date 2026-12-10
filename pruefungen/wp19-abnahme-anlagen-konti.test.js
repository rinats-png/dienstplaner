/* ==========================================================================
   WP-19.13 — Abnahme der Module Anlagen (WP-19.10) und Kontinuierliche Schichtmodelle (WP-19.12)
   gegen die Akzeptanztests (f) in docs/acc45/WP19-MODULPLAN.md (Abschnitte 10 und 12). Nur synthetische Daten.

   Eine Prüfung je Kriterium, im Namen die Kennung des Nachweises (docs/acc45/wp19-modul-rest-nachweis.md, Abschnitt
   „Abnahme Anlagen und Kontimodelle 2026-12-09“). Die Bedienwege im Browser stehen in
   e2e/wp19-abnahme-anlagen-konti.spec.mjs.

   AN  Anlagen
     AN-1  Linie 2 unterbesetzt: Hinweis mit Grundlage (oder „Grundlage nicht hinterlegt“), sperrt nie, Plan speicherbar
     AN-2  Feiertagsausnahme „läuft nicht“: kein Bedarf, kein Hinweis
     AN-3  ohne Laufzeit: „nicht bewertbar“, nie „erfüllt“
     AN-4  Rollen: Pflege nur Leitung und Planung; Sicht je Rolle; Beschäftigte sehen die Moduloberfläche nicht
     AN-5  parallele Bearbeitung des Kalenders: zweiter Schreiber mit altem Stand bekommt 409, nichts geht verloren
   KO  Kontimodelle
     KO-1  Vollkonti, fünf Gruppen, Folge FFSSNN----: Kennzahlen und Versatzvorschlag
     KO-2  ohne Sollzeit kein Jahresabgleich („Sollzeit nicht hinterlegt“)
     KO-3  mit Sollzeit: Abweichung und Freischicht-Vorschlag, nie eingetragen
     KO-4  Sonn-/Feiertag: neutraler Hinweis (K3 a), Richtwerte nur als Hinweis (K1 a)
     KO-5  eine Rechnung: Modul und modellPruefen liefern dieselben Kennzahlen für alle Modellvorlagen
     KO-6  Rollen: Übernehmen nur mit Recht zum Pflegen der Schichtmodelle; Einstellungen nur org.edit
     KO-7  vorläufige Vorgaben 40 h / 8 h sind gekennzeichnet (K2 c)
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { hindernisBefunde } from "../server/lib/engine/einsatz.mjs";
import { anlagenBefunde, anlageLaeuft, pruefeAnlage, ANLAGEN_GRENZEN } from "../server/lib/modul-anlagen.mjs";
import { branchenBefunde } from "../server/lib/branchenbefunde.mjs";
import { kontiKennzahlen, versatzVorschlag, jahresabgleich, kontiHinweise, KONTI_RICHTWERTE } from "../server/lib/modul-kontimodelle.mjs";
import { BRANCHENMODULE, modulVon, modulParameter } from "../server/lib/branchenmodule.mjs";
import { branchenbestand, schalterAn } from "./hilfen/branchenbetrieb.mjs";
import { AnlagenUebersicht } from "../src/module/anlagen.jsx";
import { AnlagenPflege, anlagenFehler } from "../src/module/anlagen-pflege.js";
import { KontiAssistent } from "../src/module/kontimodelle.jsx";
import { vorlaeufigeVorgaben, darfKontiUebernehmen, kontiAlsSchichtmodell } from "../src/module/kontimodelle-uebernehmen.js";
import { arbeitsplatzModule, modulPflegeFuer } from "../src/module/zugriff.js";
import { MODELLE, DIENST_VORLAGEN, modellPruefen } from "../src/lib/fachlogik.js";
import { darf } from "../src/lib/berechtigung.js";

/* Tage: 2026-12-23 ist ein Mittwoch, 2026-12-25 ein Freitag (1. Weihnachtstag), 2026-12-26 ein Samstag. */
const MI = "2026-12-23", FEIERTAG = "2026-12-25", SA = "2026-12-26";
const WOCHE = [true, true, true, true, true, false, false];
const LINIE2 = { id: "anl2", art: "anlage", name: "Linie 2", mindestBesetzung: { N: 3 }, laufzeit: { wochentage: WOCHE, ausnahmen: [{ datum: FEIERTAG, laeuft: false }] } };
const NACHT = { id: "N", name: "Nacht", start: "22:00", ende: "06:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } };

/** Betrieb mit Modul Anlagen eingeschaltet (echte Registry: „vorlaeufig“), Paket Industrie gebucht. */
function betrieb(anlagen, { an = true } = {}) {
  const m = branchenbestand({ pakete: ["industrie"], branchenmodule: an ? schalterAn("anlagen") : {} }).mandanten[0];
  m.dienstarten = [NACHT];
  m.zyklus = { tage: ["-", "-", "-", "-", "-", "-", "-"] };
  m.betriebsmittel = anlagen;
  return m;
}
const MA1 = (m) => m.personen.find((p) => p.id === "a1");
const hinweise = (m, tag, p = MA1(m)) => hindernisBefunde(m, p, tag, NACHT, {}).filter((b) => b.regelId === "ANLAGEN-BESETZUNG-01");

describe("AN-1 Linie 2 unterbesetzt (A3 a): Hinweis mit Grundlage, Plan speicherbar", () => {
  it("Mittwoch, Nacht, Mindestbesetzung 3, nur eine Person im Dienst: Hinweis (nicht sperrend), Quelle „Grundlage nicht hinterlegt“", () => {
    const b = hinweise(betrieb([LINIE2]), MI);
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ stufe: "hinweis", art: "branche", regel: "branche", sperrt: false });
    expect(b[0].text).toMatch(/1 von mindestens 3/);
    expect(b[0].quelle).toBe("Vorgabe des Betriebs, Grundlage nicht hinterlegt (vorläufig)");
  });
  it("mit eingetragener Grundlage nennt der Hinweis sie", () => {
    const b = hinweise(betrieb([{ ...LINIE2, grundlage: "Gefährdungsbeurteilung GB-2026-04 vom 2026-03-01" }]), MI);
    expect(b).toHaveLength(1);
    expect(b[0].quelle).toBe("Vorgabe des Betriebs, Grundlage: Gefährdungsbeurteilung GB-2026-04 vom 2026-03-01 (vorläufig)");
    expect(b[0].sperrt).toBe(false);
  });
  it("Grundlage nur aus Leerzeichen oder mit Rand: zählt als nicht hinterlegt bzw. wird getrimmt in der Quelle", () => {
    expect(hinweise(betrieb([{ ...LINIE2, grundlage: "   " }]), MI)[0].quelle).toBe("Vorgabe des Betriebs, Grundlage nicht hinterlegt (vorläufig)");
    expect(hinweise(betrieb([{ ...LINIE2, grundlage: "  GB-9  " }]), MI)[0].quelle).toBe("Vorgabe des Betriebs, Grundlage: GB-9 (vorläufig)");
  });
  it("mehrere Anlagen: fehlt bei einer die Grundlage, sagt der Hinweis es (nie eine erfundene Grundlage)", () => {
    const m = betrieb([{ ...LINIE2, grundlage: "GB-1" }, { id: "anl3", art: "anlage", name: "Ofen", mindestBesetzung: { N: 1 }, laufzeit: { wochentage: WOCHE } }]);
    const b = hinweise(m, MI);
    expect(b).toHaveLength(1);
    expect(b[0].quelle).toContain("Grundlage nicht hinterlegt");
    expect(b[0].quelle).not.toContain("GB-1");
  });
  it("drei Personen im Dienst: kein Hinweis (genau erreicht)", () => {
    const m = betrieb([LINIE2]);
    const personen = ["a1", "p1", "l1"].map((id) => m.personen.find((p) => p.id === id));
    expect(anlagenBefunde(m, MI, "N", personen.map((p) => ({ id: p.id, merkmale: [] })),
      { auswerten: (r, k) => ({ status: k.personen.length >= r.parameter.anforderungen[0].min ? "erfuellt" : "verletzt", text: "x" }) })).toEqual([]);
  });
  it("Grundlage: Form wird am Server geprüft (Text bis 200 Zeichen), die Pflegemaske meldet es vorab", () => {
    expect(pruefeAnlage({ ...LINIE2, grundlage: "x".repeat(ANLAGEN_GRENZEN.grundlageMax) })).toBeNull();
    expect(pruefeAnlage({ ...LINIE2, grundlage: "x".repeat(ANLAGEN_GRENZEN.grundlageMax + 1) })).toMatch(/Grundlage/);
    expect(pruefeAnlage({ ...LINIE2, grundlage: 5 })).toMatch(/Grundlage/);
    expect(anlagenFehler([{ ...LINIE2, grundlage: 5 }])).toMatch(/Grundlage/);
    expect(pruefeAnlage({ ...LINIE2, grundlage: null })).toBeNull();
    /* nach dem Trimmen 3 bis 200 Zeichen oder leer (wie die Freitexte der Lohnarten und Zuschlagsbasis) */
    expect(pruefeAnlage({ ...LINIE2, grundlage: "" })).toBeNull();
    expect(pruefeAnlage({ ...LINIE2, grundlage: "   " })).toBeNull();
    expect(pruefeAnlage({ ...LINIE2, grundlage: "ab" })).toMatch(/Grundlage/);
    expect(pruefeAnlage({ ...LINIE2, grundlage: "  ab  " })).toMatch(/Grundlage/);
    expect(pruefeAnlage({ ...LINIE2, grundlage: "abc" })).toBeNull();
    expect(pruefeAnlage({ ...LINIE2, grundlage: ` ${"x".repeat(ANLAGEN_GRENZEN.grundlageMax)} ` }), "Länge nach dem Trimmen").toBeNull();
  });
  it("Pflegemaske: Feld „Grundlage der Mindestbesetzung“ je Anlage, mit Hinweis auf die Folge ohne Angabe", () => {
    const m = betrieb([LINIE2]);
    const html = renderToStaticMarkup(h(AnlagenPflege, { m, datum: MI, schreibe: () => {} }));
    expect(html).toContain("Grundlage der Mindestbesetzung von Linie 2");
    expect(html).toContain("Grundlage nicht hinterlegt");
  });
});

describe("AN-1b Plan bleibt speicherbar: der Hinweis sperrt nie", () => {
  it("Befundart „branche“ ist laut Warnstufen und Befundkatalog nicht sperrend; höchste Stufe der Regel ist „hinweis“", async () => {
    const { sperrtArt } = await import("../src/warnstufen.js");
    const { BEFUND_KATALOG } = await import("../server/lib/bestaetigungen.mjs");
    const { REGELN_BRANCHEN } = await import("../server/lib/branchenkatalog.mjs");
    expect(REGELN_BRANCHEN.find((x) => x.id === "ANLAGEN-BESETZUNG-01").hoechsteStufe).toBe("hinweis");
    expect(sperrtArt("branche")).toBe(false);
    expect(BEFUND_KATALOG.branche).toBeTruthy();
    expect(hinweise(betrieb([LINIE2]), MI)[0].sperrt).toBe(false);
  });
});

describe("AN-2 Feiertagsausnahme „läuft nicht“", () => {
  it("am Feiertag (Freitag, Wochenmuster „läuft“) kein Bedarf, kein Hinweis; am Mittwoch derselbe Dienst mit Hinweis", () => {
    const m = betrieb([LINIE2]);
    expect(anlageLaeuft(LINIE2, FEIERTAG)).toEqual({ laeuft: false, offen: false });
    expect(hinweise(m, FEIERTAG)).toEqual([]);
    expect(hinweise(m, MI)).toHaveLength(1);
  });
  it("Gegenprobe ohne Ausnahme: derselbe Freitag meldet den Hinweis", () => {
    const ohne = { ...LINIE2, laufzeit: { wochentage: WOCHE } };
    expect(hinweise(betrieb([ohne]), FEIERTAG)).toHaveLength(1);
  });
  it("Wochenende laut Muster: steht, kein Hinweis", () => {
    expect(hinweise(betrieb([LINIE2]), SA)).toEqual([]);
  });
});

describe("AN-3 ohne Laufzeitkalender: „nicht bewertbar“, nie „erfüllt“", () => {
  const OFEN = { id: "anl3", art: "anlage", name: "Ofen 7", mindestBesetzung: { N: 1 } };
  it("auch mit reichlich Personen im Dienst kommt ein Hinweis „nicht bewertbar“ (offen), kein stilles Erfüllt", () => {
    const m = betrieb([OFEN]);
    const personen = m.personen.slice(0, 5);
    const b = branchenBefunde(m, NACHT, MI, { personenImDienst: () => personen }).filter((x) => x.modul === "anlagen");
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ stufe: "hinweis", offen: true });
    expect(b[0].text).toMatch(/nicht bewertbar/);
    expect(b[0].quelle, "Quelle auch im Zweig „nicht bewertbar“").toBe("Vorgabe des Betriebs, Grundlage nicht hinterlegt (vorläufig)");
    const mitG = betrieb([{ ...OFEN, grundlage: "BA-7 vom 2026-02-01" }]);
    const c = branchenBefunde(mitG, NACHT, MI, { personenImDienst: () => personen }).filter((x) => x.modul === "anlagen");
    expect(c[0].quelle).toBe("Vorgabe des Betriebs, Grundlage: BA-7 vom 2026-02-01 (vorläufig)");
  });
  it("Übersicht: „Laufzeit nicht hinterlegt — nicht bewertbar“, weder „läuft“ noch „steht“", () => {
    const html = renderToStaticMarkup(h(AnlagenUebersicht, { m: betrieb([OFEN]), datum: MI }));
    expect(html).toContain("nicht bewertbar");
    expect(html).not.toMatch(/>läuft</);
    expect(html).not.toMatch(/>steht</);
  });
});

/* ------------------------------ Server (HTTP-Handler, Ablage in Wegwerfordner) ------------------------------ */
const WIRT = "127.0.0.1:3000", RAUM = "wp19abnahme", ADMIN = "wp19-abnahme-verwaltung-0123456789";
const CODES = { LT: "ABNA-LEIT-0001", PL: "ABNA-PLAN-0002", SV: "ABNA-SVER-0003", MA: "ABNA-BESC-0004", BR: "ABNA-BETR-0005", PL2: "ABNA-PLAN-0006" };
const ROLLE = { LT: ["leitung", "el"], PL: ["planer", "ep"], PL2: ["planer", "ep"], SV: ["subplaner", "es"], MA: ["mitarbeiter", "em"], BR: ["betriebsrat", "eb"] };
let wurzel, laden, daten, kontoSchreiben, ablageSchluessel, B, nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.47.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf, ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text(); let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: rolle === "mitarbeiter" || rolle === "subplaner" ? "e1" : "ALLE", status: "aktiv",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const startBestand = () => ({ version: 9, stand: 1, session: null, mandanten: [{ id: "m-a", name: "Testwerk Abnahme", status: "aktiv", tarif: "pro", branche: "produktion",
  pakete: ["industrie"], einstellungen: { ruhezeit: 11, maxFolge: 6, branchenmodule: { anlagen: { an: true }, kontimodelle: { an: true } } },
  einheiten: [{ id: "e1" }], standorte: [], dienstarten: [NACHT], zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"] }, anker: "2026-01-05",
  betriebsmittel: [{ ...LINIE2, laufzeit: { wochentage: WOCHE } }], kompetenzen: [],
  personen: [person("el", "leitung"), person("ep", "planer"), person("es", "subplaner"), person("em", "mitarbeiter"), person("eb", "betriebsrat")],
  abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [] }] });
const sitzung = async (k) => {
  const [rolle, personId] = ROLLE[k];
  await kontoSchreiben(laden(), ablageSchluessel(CODES[k]), { name: `Test ${k}`, bestand: RAUM, rolle, person: personId, betrieb: 0, mandantId: "m-a", angelegt: "2026-01-01T00:00:00.000Z" });
  const a = await anfrage("/api/anmelden", { rumpf: { zugangscode: CODES[k] } });
  expect(a.token, a.roh).toBeTruthy();
  return a.token;
};
const lesen = (t) => anfrage("/api/bestand", { methode: "GET", token: t });
const anlageIn = (d, id = "anl2") => ((d.bestand.mandanten[0].betriebsmittel || []).find((x) => x.id === id));
const aendern = (d, fn) => { const b = JSON.parse(JSON.stringify(d.bestand)); fn(b.mandanten[0]); return b; };
const speichern = (t, d, fn) => anfrage("/api/bestand", { methode: "PUT", token: t, rumpf: { bestand: aendern(d, fn), etag: d.etag } });
const T = {};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-wp19-abnahme-"));
  Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0123456789", CENTRIC_ADMIN: ADMIN });
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  await B.bestandSchreiben(laden(), RAUM, startBestand(), { durch: "Pruefung" });
  for (const k of Object.keys(CODES)) T[k] = await sitzung(k);
});
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

describe("AN-1c Plan speicherbar bei Unterbesetzung (Server)", () => {
  it("Planung teilt eine Person in die Nacht von Linie 2 ein (Mindestbesetzung 3, danach eine Person): 200, die Einteilung steht im Stand", async () => {
    const g = await lesen(T.PL);
    const w = await speichern(T.PL, g, (m) => { m.abweichungen = { ...(m.abweichungen || {}), [`em|${MI}`]: "N" }; });
    expect(w.status, w.roh).toBe(200);
    const danach = await lesen(T.LT);
    expect(danach.bestand.mandanten[0].abweichungen[`em|${MI}`]).toBe("N");
    const m = danach.bestand.mandanten[0];
    expect(hindernisBefunde(m, m.personen.find((p) => p.id === "em"), MI, NACHT, {}).some((b) => b.regelId === "ANLAGEN-BESETZUNG-01"),
      "der Hinweis wird gerechnet, sperrt aber nicht").toBe(true);
  });
});

describe("AN-4 Rollen: Pflege nur Leitung und Planung, Sicht je Rolle", () => {
  it("Leitung und Planung speichern eine Anlage (Name, Mindestbesetzung, Grundlage) — 200 und im Stand", async () => {
    for (const [k, grundlage] of [["LT", "GB Leitung"], ["PL", "GB Planung"]]) {
      const g = await lesen(T[k]);
      const w = await speichern(T[k], g, (m) => { anlageIn({ bestand: { mandanten: [m] } }).grundlage = grundlage; });
      expect(w.status, `${k}: ${w.roh}`).toBe(200);
      expect(anlageIn(await lesen(T.LT)).grundlage).toBe(grundlage);
    }
  });
  const statuswerte = {};
  it("Schichtverantwortung, Beschäftigte, Betriebsrat: die Änderung an der Anlage kommt nie in den Stand (403 oder verworfen)", async () => {
    for (const k of ["SV", "MA", "BR"]) {
      const vorher = anlageIn(await lesen(T.LT));
      const g = await lesen(T[k]);
      const w = await anfrage("/api/bestand", { methode: "PUT", token: T[k], rumpf: { bestand: aendern(g, (m) => {
        const a = (m.betriebsmittel || []).find((x) => x.id === "anl2");
        if (a) a.mindestBesetzung = { N: 0 }; else (m.betriebsmittel = m.betriebsmittel || []).push({ ...LINIE2, mindestBesetzung: { N: 0 } });
      }), etag: g.etag } });
      expect([200, 403], `${k}: ${w.roh.slice(0, 120)}`).toContain(w.status);
      statuswerte[k] = w.status;
      const nachher = anlageIn(await lesen(T.LT));
      expect(nachher, `${k} (Antwort ${w.status})`).toEqual(vorher);
      if (k === "BR") expect(statuswerte, "Betriebsrat abgewiesen; SV und MA: Anlagenfelder außerhalb ihrer Sicht werden still verworfen (B-A2)").toEqual({ SV: 200, MA: 200, BR: 403 });
    }
  });
  it("falsche Form (Mindestbesetzung -1, Laufzeit mit sechs Tagen, Grundlage als Zahl) weist der Server auch der Leitung ab", async () => {
    for (const aend of [(a) => { a.mindestBesetzung = { N: -1 }; }, (a) => { a.laufzeit = { wochentage: [true, true] }; }, (a) => { a.grundlage = 5; }]) {
      const g = await lesen(T.LT);
      const w = await speichern(T.LT, g, (m) => aend(m.betriebsmittel.find((x) => x.id === "anl2")));
      expect(w.status, w.roh).toBe(403);
    }
  });
  it("Sicht: Leitung und Planung erhalten die Anlage vollständig; Schichtverantwortung und Beschäftigte nur Kennung, Art und Name (B-A2); der Betriebsrat nichts", async () => {
    const sicht = {};
    for (const k of ["LT", "PL", "SV", "MA", "BR"]) sicht[k] = Object.keys(anlageIn(await lesen(T[k])) || {}).includes("mindestBesetzung");
    expect(sicht).toEqual({ LT: true, PL: true, SV: false, MA: false, BR: false });
    for (const k of ["SV", "MA"]) expect(Object.keys(anlageIn(await lesen(T[k]))).sort(), k).toEqual(["art", "id", "name"]);
    expect(anlageIn(await lesen(T.BR))).toBeUndefined();
  });
  it("Moduloberfläche der Anlagen: nur Leitung und Planung pflegen; Beschäftigte und Schichtverantwortung haben sie am Arbeitsplatz nicht", () => {
    expect(modulPflegeFuer("leitung")).toBe("leitung");
    expect(modulPflegeFuer("planer")).toBe("planung");
    for (const r of ["subplaner", "mitarbeiter", "betriebsrat", "kunde"]) expect(modulPflegeFuer(r), r).toBeNull();
    const m = startBestand().mandanten[0];
    for (const r of ["mitarbeiter", "subplaner"]) {
      const sitz = { rolle: "kunde", zugangRolle: r, person: person("x", r), mandant: m };
      expect(arbeitsplatzModule(sitz), r).not.toContain("anlagen");
    }
  });
});

describe("AN-5 parallele Bearbeitung des Laufzeitkalenders", () => {
  it("zwei Sitzungen lesen denselben Stand; die zweite mit altem Stand bekommt 409, die erste Änderung bleibt, nach Neuladen geht die zweite durch", async () => {
    const g1 = await lesen(T.LT), g2 = await lesen(T.PL);
    expect(g2.etag).toBe(g1.etag);
    const w1 = await speichern(T.LT, g1, (m) => { m.betriebsmittel.find((x) => x.id === "anl2").laufzeit.ausnahmen = [{ datum: "2026-12-24", laeuft: false }]; });
    expect(w1.status, w1.roh).toBe(200);
    const w2 = await speichern(T.PL, g2, (m) => { m.betriebsmittel.find((x) => x.id === "anl2").laufzeit.ausnahmen = [{ datum: "2026-12-31", laeuft: false }]; });
    expect(w2.status, w2.roh).toBe(409);
    expect(w2.etag).toBe(w1.etag);
    const nach = anlageIn(await lesen(T.LT));
    expect(nach.laufzeit.ausnahmen).toEqual([{ datum: "2026-12-24", laeuft: false }]);
    /* Neuladen (Stand der Antwort) und erneut speichern: beide Ausnahmen stehen. */
    const g3 = await lesen(T.PL);
    const w3 = await speichern(T.PL, g3, (m) => { const l = m.betriebsmittel.find((x) => x.id === "anl2").laufzeit; l.ausnahmen = [...l.ausnahmen, { datum: "2026-12-31", laeuft: false }]; });
    expect(w3.status, w3.roh).toBe(200);
    expect(anlageIn(await lesen(T.LT)).laufzeit.ausnahmen.map((x) => x.datum)).toEqual(["2026-12-24", "2026-12-31"]);
  });
  it("dieselbe Rolle in zwei Sitzungen (Leitung zweimal): ebenso 409 beim zweiten Speichern", async () => {
    const a = await lesen(T.LT), b = await lesen(T.LT);
    const w1 = await speichern(T.LT, a, (m) => { m.betriebsmittel.find((x) => x.id === "anl2").mindestBesetzung = { N: 4 }; });
    expect(w1.status).toBe(200);
    const w2 = await speichern(T.LT, b, (m) => { m.betriebsmittel.find((x) => x.id === "anl2").mindestBesetzung = { N: 5 }; });
    expect(w2.status).toBe(409);
    expect(anlageIn(await lesen(T.LT)).mindestBesetzung).toEqual({ N: 4 });
  });
});

/* ------------------------------ Kontimodelle ------------------------------ */
const ZEITEN = Object.fromEntries(Object.entries(DIENST_VORLAGEN).map(([k, v]) => [k, { start: v.start, ende: v.ende }]));
const FFSSNN = { tage: "F F S S N N - - - -".split(" "), gruppen: 5, versatzTage: 2, vollkonti: true };

describe("KO-1 Vollkonti, fünf Gruppen, Folge FFSSNN----", () => {
  it("Wochenstunden 33,6, längste Serie 6, Nachtserie 2, keine Lücke, kein Wechsel unter elf Stunden Ruhe", () => {
    expect(ZEITEN.F, "Vorlage Früh").toBeTruthy();
    const k = kontiKennzahlen(FFSSNN, ZEITEN);
    expect(k.zyklus).toBe(10);
    expect(k.wochenstunden).toBe(33.6);       // sechs Dienste zu je acht Stunden in zehn Tagen = 48 h / (10/7)
    expect(k.maxSerie).toBe(6);
    expect(k.maxNacht).toBe(2);
    expect(k.luecken).toBe(0);
    expect(k.mindestJeDienst).toEqual({ F: 1, S: 1, N: 1 });
    expect(k.ruheUnter11, "Wechsel F→S, S→N, N→frei: nie unter elf Stunden Ruhe (16 bis 24 h)").toBe(0);
  });
  it("Versatzvorschlag: zwei Tage (Zyklus 10 / 5 Gruppen), gleichmäßig, je Dienst eine Gruppe", () => {
    expect(versatzVorschlag(FFSSNN.tage, 5)).toEqual({ versatzTage: 2, gleichmaessig: true, besetzung: { F: 1, S: 1, N: 1 } });
  });
  it("Hinweise: Serie 6 über dem Richtwert 5 als Hinweis, nicht als Verbot", () => {
    const hw = kontiHinweise(kontiKennzahlen(FFSSNN, ZEITEN), FFSSNN);
    const serie = hw.find((x) => x.kennung === "serie");
    expect(serie.text).toMatch(/ungeprüfter Richtwert/);
    expect(serie.text).toMatch(/kein Gesetz/);
    expect(hw.some((x) => x.kennung === "luecken")).toBe(false);
  });
});

describe("KO-2 ohne Sollzeit kein Jahresabgleich", () => {
  const k = kontiKennzahlen(FFSSNN, ZEITEN);
  it("jahresabgleich ohne Sollzeit: offen, „Sollzeit nicht hinterlegt“, keine Zahl, nichts eingetragen", () => {
    for (const soll of [null, undefined, 0, NaN, -5]) {
      const j = jahresabgleich(k, soll, 8);
      expect(j, String(soll)).toMatchObject({ offen: true, eingetragen: false });
      expect(j.text).toMatch(/Sollzeit nicht hinterlegt/);
      expect(j).not.toHaveProperty("differenzJahr");
      expect(j).not.toHaveProperty("freischichtenVorschlag");
    }
  });
  it("Assistent ohne Sollzeit zeigt den Hinweis und keinen Freischicht-Vorschlag", () => {
    const html = renderToStaticMarkup(h(KontiAssistent, { dienstarten: ZEITEN, sollWochenstunden: null, start: FFSSNN }));
    expect(html).toContain("Sollzeit nicht hinterlegt");
    expect(html).not.toContain("Freischichten zum Ausgleich");
  });
});

describe("KO-3 mit Sollzeit: Abweichung und Freischicht-Vorschlag, nur als Vorschlag", () => {
  it("4x4-Modell (42 h) gegen 40 h: plus 104 Stunden im Jahr, 13 Freischichten zu 8 Stunden vorgeschlagen, nichts eingetragen", () => {
    const m = MODELLE.find((x) => x.id === "4x4") || MODELLE.find((x) => /4x4|4-4/i.test(x.name));
    const k = kontiKennzahlen({ tage: m.tage, gruppen: m.gruppen, versatzTage: m.versatzTage, vollkonti: m.vollkonti }, ZEITEN);
    expect(k.wochenstunden).toBe(42);
    const j = jahresabgleich(k, 40, 8);
    expect(j).toEqual({ offen: false, differenzJahr: 104, freischichtenVorschlag: 13, eingetragen: false });
  });
  it("Assistent: Text nennt „Vorschlag, nicht eingetragen“", () => {
    const html = renderToStaticMarkup(h(KontiAssistent, { dienstarten: ZEITEN, sollWochenstunden: 30, stundenJeFreischicht: 8, start: FFSSNN }));
    expect(html).toContain("Vorschlag, nicht eingetragen");
  });
  it("Übernehmen legt genau ein neues Schichtmodell an und ändert nichts Bestehendes; kein Freischichteintrag", () => {
    const bestehend = [{ id: "sm1", name: "Altmodell", tage: ["F", "-"] }];
    const m = { schichtmodelle: bestehend, personen: [], einheiten: [{ id: "e1" }], dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "14:00", ende: "22:00" }, { id: "N", name: "Nacht", start: "22:00", ende: "06:00" }] };
    const r = kontiAlsSchichtmodell(m, FFSSNN, "Konti Test", "2026-12-09", () => 0.5);
    if ("fehler" in r) throw new Error(r.fehler);
    expect(r.liste).toHaveLength(2);
    expect(r.liste[0]).toEqual(bestehend[0]);
    expect(r.neu).toMatchObject({ name: "Konti Test", tage: FFSSNN.tage });
    expect(JSON.stringify(r.neu)).not.toMatch(/freischicht/i);
  });
});

describe("KO-4 Sonn- und Feiertag neutral (K3 a), Richtwerte nur als Hinweis (K1 a)", () => {
  const sonntag = kontiHinweise(kontiKennzahlen(FFSSNN, ZEITEN), FFSSNN).find((x) => x.kennung === "sonntag");
  it("der Hinweis erscheint für ein Modell mit Sonntagsarbeit, behauptet weder Zulässigkeit noch Unzulässigkeit", () => {
    expect(sonntag, "Sonntagshinweis").toBeTruthy();
    expect(sonntag.text).toMatch(/kann eine Ausnahme oder Bewilligung/);
    expect(sonntag.text).toMatch(/im Einzelfall zu prüfen/);
    expect(sonntag.text).toMatch(/nichts über die Zulässigkeit/);
    expect(sonntag.text).not.toMatch(/nur mit einer Ausnahme|ist zulässig|ist unzulässig|unzulässig|verboten|rechtswidrig/);
  });
  it("Modell ohne Wochenende: kein Sonntagshinweis", () => {
    const zwei = { tage: ["F", "F", "F", "F", "F", "-", "-"], gruppen: 1, versatzTage: 0, vollkonti: false };
    expect(kontiHinweise(kontiKennzahlen(zwei, ZEITEN), zwei).map((x) => x.kennung)).not.toContain("sonntag");
  });
  it("K1 a: Richtwerte 5 und 3 sind Konstanten für Hinweise, als „ungeprüft“ gekennzeichnet; keine Registerregel", () => {
    const nacht = kontiHinweise({ ...kontiKennzahlen(FFSSNN, ZEITEN), maxNacht: 4 }, FFSSNN).find((x) => x.kennung === "nachtserie");
    expect(nacht.text).toMatch(/ungeprüfter Richtwert/);
    expect(nacht.text).toMatch(/nennt keine Zahl/);
    expect(KONTI_RICHTWERTE).toEqual({ serie: 5, nachtserie: 3 });
    expect(modulVon("kontimodelle").regelIds).toEqual([]);
  });
});

/* Festgehaltene Kennzahlen der Modellvorlagen (Stand acc45 6463140b, vor dem Zusammenführen von modellPruefen und kontiKennzahlen, B-K2). */
const KO5_FEST = {"2-Schicht, wöchentlich wechselnd":{"len":14,"wochenstunden":40,"dienste":10,"luecken":0,"maxSerie":5,"maxNacht":0,"ruhe":0,"einzel":0,"mind":{"F":1,"S":1},"proTag":[{"F":1,"S":1},{"F":1,"S":1},{"F":1,"S":1},{"F":1,"S":1},{"F":1,"S":1},{},{},{"S":1,"F":1},{"S":1,"F":1},{"S":1,"F":1},{"S":1,"F":1},{"S":1,"F":1},{},{}]},"3-Schicht teilkontinuierlich":{"len":21,"wochenstunden":40,"dienste":15,"luecken":0,"maxSerie":5,"maxNacht":5,"ruhe":0,"einzel":0,"mind":{"F":1,"S":1,"N":1},"proTag":[{"F":1,"N":1,"S":1},{"F":1,"N":1,"S":1},{"F":1,"N":1,"S":1},{"F":1,"N":1,"S":1},{"F":1,"N":1,"S":1},{},{},{"S":1,"F":1,"N":1},{"S":1,"F":1,"N":1},{"S":1,"F":1,"N":1},{"S":1,"F":1,"N":1},{"S":1,"F":1,"N":1},{},{},{"N":1,"S":1,"F":1},{"N":1,"S":1,"F":1},{"N":1,"S":1,"F":1},{"N":1,"S":1,"F":1},{"N":1,"S":1,"F":1},{},{}]},"4x4 Vollkonti, klassisch":{"len":16,"wochenstunden":42,"dienste":12,"luecken":0,"maxSerie":12,"maxNacht":4,"ruhe":0,"einzel":0,"mind":{"F":1,"S":1,"N":1},"proTag":[{"F":1,"N":1,"S":1},{"F":1,"N":1,"S":1},{"F":1,"N":1,"S":1},{"F":1,"N":1,"S":1},{"S":1,"F":1,"N":1},{"S":1,"F":1,"N":1},{"S":1,"F":1,"N":1},{"S":1,"F":1,"N":1},{"N":1,"S":1,"F":1},{"N":1,"S":1,"F":1},{"N":1,"S":1,"F":1},{"N":1,"S":1,"F":1},{"N":1,"S":1,"F":1},{"N":1,"S":1,"F":1},{"N":1,"S":1,"F":1},{"N":1,"S":1,"F":1}]},"4x4 Vollkonti, entzerrt":{"len":16,"wochenstunden":42,"dienste":12,"luecken":0,"maxSerie":4,"maxNacht":4,"ruhe":0,"einzel":0,"mind":{"F":1,"S":1,"N":1},"proTag":[{"F":1,"N":1,"S":1},{"F":1,"N":1,"S":1},{"F":1,"N":1,"S":1},{"F":1,"N":1,"S":1},{"F":1,"N":1,"S":1},{"S":1,"F":1,"N":1},{"S":1,"F":1,"N":1},{"S":1,"F":1,"N":1},{"S":1,"F":1,"N":1},{"S":1,"F":1,"N":1},{"N":1,"S":1,"F":1},{"N":1,"S":1,"F":1},{"N":1,"S":1,"F":1},{"N":1,"S":1,"F":1},{"N":1,"S":1,"F":1},{"N":1,"S":1,"F":1}]},"Panama, 2-2-3 mit 12-Stunden-Diensten":{"len":28,"wochenstunden":42,"dienste":14,"luecken":0,"maxSerie":3,"maxNacht":3,"ruhe":0,"einzel":0,"mind":{"T12":1,"N12":1},"proTag":[{"T12":1,"N12":1},{"T12":1,"N12":1},{"N12":1,"T12":1},{"N12":1,"T12":1},{"T12":1,"N12":1},{"T12":1,"N12":1},{"T12":1,"N12":1},{"T12":1,"N12":1},{"T12":1,"N12":1},{"T12":1,"N12":1},{"T12":1,"N12":1},{"T12":1,"N12":1},{"T12":1,"N12":1},{"T12":1,"N12":1},{"N12":1,"T12":1},{"N12":1,"T12":1},{"T12":1,"N12":1},{"T12":1,"N12":1},{"N12":1,"T12":1},{"N12":1,"T12":1},{"N12":1,"T12":1},{"N12":1,"T12":1},{"N12":1,"T12":1},{"N12":1,"T12":1},{"N12":1,"T12":1},{"N12":1,"T12":1},{"N12":1,"T12":1},{"N12":1,"T12":1}]},"5-Schicht Vollkonti, 9,75 Stunden":{"len":35,"wochenstunden":40.95,"dienste":21,"luecken":0,"maxSerie":4,"maxNacht":4,"ruhe":0,"einzel":0,"mind":{"F9":1,"S9":1,"N9":1},"proTag":[{"F9":1,"S9":1,"N9":1},{"N9":1,"F9":1,"S9":1},{"N9":1,"F9":1,"S9":1},{"N9":1,"F9":1,"S9":1},{"N9":1,"F9":1,"S9":1},{"F9":1,"S9":1,"N9":1},{"F9":1,"S9":1,"N9":1},{"F9":1,"S9":1,"N9":1},{"S9":1,"N9":1,"F9":1},{"S9":1,"N9":1,"F9":1},{"S9":1,"N9":1,"F9":1},{"N9":1,"F9":1,"S9":1},{"N9":1,"F9":1,"S9":1},{"N9":1,"F9":1,"S9":1},{"N9":1,"F9":1,"S9":1},{"S9":1,"N9":1,"F9":1},{"S9":1,"N9":1,"F9":1},{"S9":1,"N9":1,"F9":1},{"S9":1,"N9":1,"F9":1},{"S9":1,"N9":1,"F9":1},{"S9":1,"N9":1,"F9":1},{"S9":1,"N9":1,"F9":1},{"S9":1,"N9":1,"F9":1},{"S9":1,"N9":1,"F9":1},{"F9":1,"S9":1,"N9":1},{"F9":1,"S9":1,"N9":1},{"S9":1,"N9":1,"F9":1},{"S9":1,"N9":1,"F9":1},{"F9":1,"S9":1,"N9":1},{"F9":1,"S9":1,"N9":1},{"F9":1,"S9":1,"N9":1},{"F9":1,"S9":1,"N9":1},{"F9":1,"S9":1,"N9":1},{"F9":1,"S9":1,"N9":1},{"F9":1,"S9":1,"N9":1}]},"Stufenmodell F F S S N N frei frei":{"len":8,"wochenstunden":42,"dienste":6,"luecken":0,"maxSerie":6,"maxNacht":2,"ruhe":0,"einzel":0,"mind":{"F":2,"S":2,"N":2},"proTag":[{"F":2,"N":2,"S":2},{"F":2,"N":2,"S":2},{"S":2,"F":2,"N":2},{"S":2,"F":2,"N":2},{"N":2,"S":2,"F":2},{"N":2,"S":2,"F":2},{"N":2,"S":2,"F":2},{"N":2,"S":2,"F":2}]},"Stufenmodell drei Tage je Dienst":{"len":11,"wochenstunden":45.82,"dienste":9,"luecken":0,"maxSerie":9,"maxNacht":3,"ruhe":0,"einzel":0,"mind":{"F":3,"S":3,"N":3},"proTag":[{"F":3,"N":3,"S":3},{"F":3,"N":3,"S":3},{"F":3,"N":3,"S":3},{"S":3,"F":3,"N":3},{"S":3,"F":3,"N":3},{"S":3,"F":3,"N":3},{"N":3,"S":3,"F":3},{"N":3,"S":3,"F":3},{"N":3,"S":3,"F":3},{"N":3,"S":3,"F":3},{"N":3,"S":3,"F":3}]},"24-Stunden-Dienst mit 72 Stunden frei":{"len":4,"wochenstunden":42,"dienste":1,"luecken":0,"maxSerie":1,"maxNacht":1,"ruhe":0,"einzel":1,"mind":{"V24":1},"proTag":[{"V24":1},{"V24":1},{"V24":1},{"V24":1}]}};
describe("KO-5 eine Rechnung: modellPruefen und das Modul liefern die festgehaltenen Kennzahlen", () => {
  expect(MODELLE.length).toBe(Object.keys(KO5_FEST).length);
  for (const mo of MODELLE) {
    it(`Vorlage ${mo.name}`, () => {
      expect(modellPruefen(mo)).toEqual(KO5_FEST[mo.name]);
      const neu = kontiKennzahlen({ tage: mo.tage, gruppen: mo.gruppen, versatzTage: mo.versatzTage, vollkonti: mo.vollkonti, dienste: mo.dienste }, ZEITEN);
      expect({ wochenstunden: neu.wochenstunden, luecken: neu.luecken, maxSerie: neu.maxSerie, maxNacht: neu.maxNacht, ruhe: neu.ruheUnter11, einzel: neu.einzel, mind: neu.mindestJeDienst })
        .toEqual({ wochenstunden: KO5_FEST[mo.name].wochenstunden, luecken: KO5_FEST[mo.name].luecken, maxSerie: KO5_FEST[mo.name].maxSerie, maxNacht: KO5_FEST[mo.name].maxNacht,
          ruhe: KO5_FEST[mo.name].ruhe, einzel: KO5_FEST[mo.name].einzel, mind: KO5_FEST[mo.name].mind });
    });
  }
});

describe("KO-6 Rollen", () => {
  const sitz = (rolle) => ({ rolle: "kunde", zugangRolle: rolle, mandant: { personen: [] }, person: { id: "x", rolle, bereich: "ALLE" } });
  it("Übernehmen als Schichtmodell: Leitung und Planung ja; Schichtverantwortung, Beschäftigte, Betriebsrat nein (wie der Server: (org.edit oder pattern.edit) und staff.edit)", () => {
    const ergebnis = Object.fromEntries(["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"].map((r) => [r, darfKontiUebernehmen((recht) => darf(sitz(r), recht))]));
    expect(ergebnis).toEqual({ leitung: true, planer: true, subplaner: false, mitarbeiter: false, betriebsrat: false });
  });
  it("Moduleinstellungen (40 h / 8 h) ändert nur org.edit: Planung hat es nicht", () => {
    expect(darf(sitz("leitung"), "org.edit")).toBe(true);
    for (const r of ["planer", "subplaner", "mitarbeiter", "betriebsrat"]) expect(darf(sitz(r), "org.edit"), r).toBe(false);
  });
});

describe("KO-7 vorläufige Vorgaben 40 h / 8 h sind gekennzeichnet (K2 c)", () => {
  const liste = BRANCHENMODULE;
  it("ohne eigene Werte: Hinweis „Vorläufige Vorgabe, nicht vom Betrieb eingetragen“ mit beiden Werten", () => {
    const m = { einstellungen: { branchenmodule: { kontimodelle: { an: true } } } };
    const t = vorlaeufigeVorgaben(m, modulParameter(m, "kontimodelle", liste));
    expect(t).toContain("Vorläufige Vorgabe, nicht vom Betrieb eingetragen");
    expect(t).toContain("40 Stunden je Woche");
    expect(t).toContain("8 Stunden je Freischicht");
    expect(t).toContain("keine allgemeingültige Vorgabe");
  });
  it("mit beiden Werten vom Betrieb: kein Hinweis; mit einem: nur der andere", () => {
    const eigen = (parameter) => ({ einstellungen: { branchenmodule: { kontimodelle: { an: true, parameter } } } });
    const m1 = eigen({ sollWochenstunden: 38.5, stundenJeFreischicht: 7.7 });
    expect(vorlaeufigeVorgaben(m1, modulParameter(m1, "kontimodelle", liste))).toBe("");
    const m2 = eigen({ sollWochenstunden: 38.5 });
    const t = vorlaeufigeVorgaben(m2, modulParameter(m2, "kontimodelle", liste));
    expect(t).toContain("8 Stunden je Freischicht");
    expect(t).not.toContain("Stunden je Woche");
  });
});

describe("E2E-Spec der Abnahme: axe-Flächen und Räume", () => {
  const lies = async (datei) => (await import("node:fs")).readFileSync(path.join(path.resolve(import.meta.dirname, ".."), datei), "utf8");
  const flaechen = async (datei, konst) => {
    const q = await lies(datei);
    const block = new RegExp(`${konst} = Object\\.freeze\\(\\[([\\s\\S]*?)\\]\\)`).exec(q);
    expect(block, datei).not.toBeNull();
    const n = [...block[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    for (const x of n) expect(q, x).toContain(`"${x}")`);
    return n;
  };
  it("eindeutig, im Namensmuster, ohne Überschneidung mit den anderen Modul-Specs, keine Ausnahme in axe-ausnahmen.json", async () => {
    const a = await flaechen("e2e/wp19-abnahme-anlagen-konti.spec.mjs", "ABNAHME_FLAECHEN");
    const alt = [...await flaechen("e2e/branchenmodule-ablauf.spec.mjs", "MODULE_FLAECHEN"), ...await flaechen("e2e/branchenmodule-rest.spec.mjs", "MODULE_REST_FLAECHEN")];
    expect(a.length).toBeGreaterThanOrEqual(6);
    expect(new Set([...a, ...alt]).size).toBe(a.length + alt.length);
    for (const x of a) expect(x).toMatch(/^module-abnahme-[a-z0-9-]+$/);
    const ausnahmen = JSON.parse(await lies("e2e/axe-ausnahmen.json")).ausnahmen;
    for (const x of ausnahmen) expect(a).not.toContain(x.flaeche);
  });
  it("eigene Räume je Projekt, Beschäftigte nur dort als zusätzlicher Zugang (vorhandene Person, keine neue)", async () => {
    const T = await import("../e2e/module-testumgebung.mjs");
    const S = await import("../e2e/module-seed.mjs");
    expect([...T.ABNAHME_PROJEKTE]).toEqual(["360x740", "390x844", "768x1024", "1024x768"]);
    for (const p of T.ABNAHME_PROJEKTE) {
      expect(T.moduleRaum(p, "abnahme")).toBe(`e2e-module-abnahme-${p}`);
      expect(T.moduleRaum(p, "abnahme").startsWith(S.ABNAHME_PRAEFIX)).toBe(true);
      expect(T.moduleRaum(p, "abnahme")).not.toBe(T.moduleRaum(p, "rest"));
      expect(T.moduleRaum(p, "abnahme")).not.toBe(T.moduleRaum(p));
    }
    expect(S.MODULE_ZUGAENGE_ABNAHME).toEqual({ mitarbeiter: ["p1", "mitarbeiter"] });
    expect(S.MODULE_PERSONEN.map((x) => x.id)).toContain("p1");
    expect(Object.keys(S.MODULE_ZUGAENGE)).toEqual(["leitung", "planer", "betriebsrat"]);
  });
  it("Registry im Code unverändert „vorlaeufig“ (keine Statusänderung durch diese Abnahme)", () => {
    for (const id of ["anlagen", "kontimodelle"]) {
      const mod = modulVon(id);
      expect(mod.status, id).toBe("vorlaeufig");
      expect(mod.abnahme?.datum, id).toBe("2026-12-02");
    }
  });
});
