/* ==========================================================================
   B1 (Betreiberauftrag 18.12.2026) DEMO-REGISTRIERUNG

   Kontrollierter, ausdrücklich als Demo gekennzeichneter Ablauf: Registrierung (E-Mail, Name, Betrieb) → Bestätigung per
   Mail → Passwort → Anmeldung → Demo-Betrieb mit gewählter Branche. Statt der Rechtstexte gelten zwei vorläufige Demotexte
   (src/lib/demo-rechtstexte.js) — nur mit dem Schalter CENTRIC_DEMO_REGISTRIERUNG=true UND ohne freigegebenen Rechtstextstand.
   Geprüft: Texte (platzhalterfrei, ehrlich, ohne erfundene Firmenangaben, Prüfsumme, Gleichlauf mit dem Server), Schalter,
   Missbrauchsschutz (Honigtopf, Zeitmarke je Zweck, Mailweg, Tagesgrenze), der ganze Weg bis zum Betrieb mit Branche,
   Kennzeichnung in der Betreiberliste, und dass der alte Selbststart `/starten` dadurch nicht aufgeht.
   Synthetische Angaben (example.org), feste Uhr, keine echte Mail.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DEMO_TEXTE, DEMO_PRUEFSUMME, DEMO_STAND, DEMO_PFLICHT, DEMO_HINWEIS, DEMO_KONTAKT, DEMO_REVISION } from "../src/lib/demo-rechtstexte.js";
import { hatPlatzhalter } from "../src/rechtstexte.jsx";
import { DemoRegistrieren, DemoKennzeichen } from "../src/komponenten/demo-registrierung.jsx";
import { branchenListe, BRANCHEN } from "../server/lib/branchen.mjs";

const WIRT = "127.0.0.1:3000";
const EIGEN = `http://${WIRT}`;
const GUT = "Nordwind und Sonne 1846";
let wurzel, getStore, E, Reg, Anm, A, R, K, D, KEKS, stand0;
let nr = 0;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-18T10:00:00Z"));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-demo-reg-"));
  Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ABLAGE: "dateien", CENTRIC_ZUSTAND: `${wurzel}-zustand`,
    CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0123456789", CENTRIC_BASIS: "https://app.centric-dienstplanung.de" });
  delete process.env.RESEND_API_KEY; delete process.env.CENTRIC_MAIL_WEG; delete process.env.CENTRIC_PRUEFLINK;
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  E = await import("../server/lib/einwilligung.mjs");
  Reg = (await import("../server/funktionen/registrierung.mjs")).default;
  const am = await import("../server/funktionen/anmeldung.mjs");
  Anm = am.default; KEKS = am.COOKIE;
  A = await import("../server/lib/accounts.mjs");
  R = await import("../server/lib/registrierung.mjs");
  K = await import("../server/lib/kontakt.mjs");
  D = await import("../server/lib/demo-registrierung.mjs");
  stand0 = E.rechtstextStand();                 // der Teststand des Vorlaufs (R3-test)
  E.standFuerPruefungen(null);                  // wie in der Auslieferung: kein freigegebener Rechtstextstand
});
afterAll(async () => {
  vi.useRealTimers();
  E.standFuerPruefungen(stand0);
  for (const v of ["CENTRIC_PUBLIC_REGISTRATION", "CENTRIC_DEMO_REGISTRIERUNG", "CENTRIC_PRUEFLINK", "CENTRIC_SELBSTSTART"]) delete process.env[v];
  for (const d of [wurzel, `${wurzel}-zustand`]) await rm(d, { recursive: true, force: true });
});
const laden = () => getStore({ name: "centric", consistency: "strong" });
beforeEach(async () => {
  Object.assign(process.env, { CENTRIC_PUBLIC_REGISTRATION: "true", CENTRIC_DEMO_REGISTRIERUNG: "true", CENTRIC_PRUEFLINK: "ja" });
  E.standFuerPruefungen(null);
  vi.setSystemTime(new Date("2026-12-18T10:00:00Z"));
  const s = getStore({ name: "centric-takt", consistency: "strong" });
  for (const b of (await s.list({})).blobs) await s.delete(b.key).catch(() => {});
  await laden().delete("demo-registrierung-tag").catch(() => {});
});

const herkunft = () => { nr += 1; return `10.31.${Math.floor(nr / 250) + 1}.${(nr % 250) + 1}`; };
async function reg(pfad, { methode = "POST", rumpf = {}, xff = null } = {}) {
  const a = await Reg(new Request(`${EIGEN}${pfad}`, { method: methode, headers: { "content-type": "application/json",
    "x-forwarded-for": xff || herkunft(), host: WIRT, origin: EIGEN },
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf) }) }));
  let d = null; try { d = await a.clone().json(); } catch { /* */ }
  return { status: a.status, daten: d, text: JSON.stringify(d) };
}
async function konto(pfad, { methode = "POST", rumpf = {}, keks = null } = {}) {
  const kopf = { "x-forwarded-for": herkunft(), host: WIRT, origin: EIGEN };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (keks) kopf.cookie = `${KEKS}=${keks}`;
  const a = await Anm(new Request(`${EIGEN}${pfad}`, { method: methode, headers: kopf, ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf) }) }));
  let d = null; try { d = await a.clone().json(); } catch { /* */ }
  return { status: a.status, daten: d, setKeks: a.headers.get("set-cookie") };
}
const EINW = { stand: DEMO_STAND, texte: [...DEMO_PFLICHT] };
const PROFIL = { vorname: "Rina", nachname: "Probe", betriebsname: "Demo Wachdienst" };
/** Eine frische Marke aus dem Angebot, "reif" (mehr als drei Sekunden alt). */
async function reifeMarke() {
  const a = await reg("/api/registrierung/angebot", { methode: "GET" });
  expect(a.status, a.text).toBe(200);
  vi.setSystemTime(Date.now() + 5000);
  return a.daten.marke;
}
const starten = async (extra = {}, o = {}) => reg("/api/registrierung", { ...o, rumpf: { ...PROFIL, email: "demo@example.org", einwilligung: EINW,
  marke: await reifeMarke(), ...extra } });
const kontoAnzahl = async () => (await laden().list({ prefix: "konto:" })).blobs.length;

describe("Demotexte", () => {
  it("Prüfsumme und Stand: der Stand der Oberfläche ist der des Servers, die Pflichtliste dieselbe", () => {
    const h = createHash("sha256");
    for (const t of DEMO_TEXTE) h.update(`${t.id}\n${t.text}\n`);
    expect(h.digest("hex").slice(0, 8)).toBe(DEMO_PRUEFSUMME);
    expect(DEMO_STAND).toBe(`${DEMO_REVISION}-${DEMO_PRUEFSUMME}`);
    expect(E.DEMO_STAND).toBe(DEMO_STAND);
    expect([...E.DEMO_RECHTSTEXTE_PFLICHT]).toEqual([...DEMO_PFLICHT]);
    expect(DEMO_TEXTE.map((t) => t.id)).toEqual([...DEMO_PFLICHT]);
  });
  it("platzhalterfrei, ausdrücklich vorläufig, ohne erfundene Firmen- oder Rechtsangaben", () => {
    for (const t of DEMO_TEXTE) {
      expect(hatPlatzhalter(t.text), t.id).toBe(false);
      expect(t.text, t.id).not.toMatch(/\[[A-ZÄÖÜ_-]{3,}/);
      expect(t.text, t.id).toContain(DEMO_HINWEIS);
      expect(t.text, t.id).not.toMatch(/GmbH|UG \(|e\.V\.|Handelsregister|HRB|USt-?Id|Geschäftsführer|Anschrift:|Straße|DSGVO-konform|rechtssicher|zertifiziert/i);
    }
    expect(DEMO_HINWEIS).toMatch(/Vorläufiger Demotext, keine Rechtsberatung, nicht rechtsverbindlich; die finale Fassung folgt/);
    const nutzung = DEMO_TEXTE[0].text;
    expect(nutzung).toMatch(/kostenlos/); expect(nutzung).toMatch(/kein Vertrag/); expect(nutzung).toMatch(/Beispieldaten/);
    expect(nutzung).toMatch(/30 Tage/); expect(nutzung).toMatch(/90 Tage/); expect(nutzung).toMatch(/7 Tage/);
    for (const t of DEMO_TEXTE) expect(t.text).toContain(DEMO_KONTAKT);
    expect(DEMO_KONTAKT).toBe("info@centric-dienstplanung.de");
  });
  it("die Fristen der Texte sind die Fristen des Servers", async () => {
    const { TESTTAGE } = await import("../server/lib/testbetrieb.mjs");
    const { AUFBEWAHRUNG_TAGE } = await import("../server/lib/aufraeumen.mjs");
    expect([TESTTAGE, AUFBEWAHRUNG_TAGE, A.UNBESTAETIGT_LOESCHEN_TAGE]).toEqual([30, 90, 7]);
  });
  it("die Rechtstexte aus rechtliches/*.md bleiben Entwürfe: Die Demotexte ersetzen sie nicht", async () => {
    const md = await readFile(path.join(import.meta.dirname, "..", "rechtliches", "agb.md"), "utf8").catch(() => "");
    expect(md === "" || /Status:\s*ENTWURF/.test(md)).toBe(true);
    expect(E.FREIGEGEBENER_STAND).toBe(null);
  });
});

describe("Schalter und Stand", () => {
  it("nur genau true öffnet den Demo-Stand; ein freigegebener Stand hat Vorrang", () => {
    for (const w of [undefined, "", "1", "TRUE", "yes", "false"]) {
      if (w === undefined) delete process.env.CENTRIC_DEMO_REGISTRIERUNG; else process.env.CENTRIC_DEMO_REGISTRIERUNG = w;
      expect(E.rechtstextStand(), String(w)).toBe(null);
      expect(E.demoStandAktiv()).toBe(false);
    }
    process.env.CENTRIC_DEMO_REGISTRIERUNG = "true";
    expect(E.rechtstextStand()).toBe(DEMO_STAND);
    expect(E.demoStandAktiv()).toBe(true);
    expect([...E.pflichtTexte()]).toEqual([...DEMO_PFLICHT]);
    E.standFuerPruefungen("R9-echt");
    expect(E.rechtstextStand()).toBe("R9-echt");
    expect(E.demoStandAktiv()).toBe(false);
    expect([...E.pflichtTexte()]).toEqual(["agb", "datenschutz"]);
  });
  it("ohne Registrierungsschalter bleibt alles zu, auch mit Demo-Schalter", async () => {
    delete process.env.CENTRIC_PUBLIC_REGISTRATION;
    expect((await reg("/api/registrierung/angebot", { methode: "GET" })).status).toBe(404);
    expect((await reg("/api/registrierung", { rumpf: { ...PROFIL, email: "x@example.org", einwilligung: EINW } })).status).toBe(404);
    expect(await kontoAnzahl()).toBe(0);
  });
  it("ohne Demo-Schalter und ohne freigegebenen Stand: zu (wie bisher)", async () => {
    delete process.env.CENTRIC_DEMO_REGISTRIERUNG;
    expect((await reg("/api/registrierung/angebot", { methode: "GET" })).status).toBe(404);
  });
  it("der alte Selbststart /starten geht durch den Demo-Stand nicht auf; seine Zustimmung nimmt den Demo-Stand nicht an", async () => {
    process.env.CENTRIC_SELBSTSTART = "true";
    const S = await import("../server/funktionen/starten.mjs");
    expect(S.selbststartOffen()).toBe(false);
    expect(E.einwilligungPruefen(EINW, { nurFreigegeben: true })).toEqual({ ok: false, grund: "geschlossen" });
    expect(E.einwilligungPruefen(EINW).ok).toBe(true);
    delete process.env.CENTRIC_SELBSTSTART;
  });
  it("die Auskunft des Betreibers nennt den Demo-Stand und lässt „Rechtstexte freigegeben“ nicht vortäuschen", async () => {
    const { registrierungBereit } = await import("../server/lib/registrierung-bereit.mjs");
    const r = await registrierungBereit(laden(), { env: process.env });
    expect(r.punkte.find((p) => p.id === "demo-stand").text).toMatch(/an: es gelten die vorläufigen Demotexte, keine Rechtsfreigabe/);
  });
});

describe("Angebot", () => {
  it("kennzeichnet die Demo, sagt ehrlich ob ein Mailweg da ist, gibt die Zeitmarke mit", async () => {
    const a = await reg("/api/registrierung/angebot", { methode: "GET" });
    expect(a.daten).toMatchObject({ ok: true, rechtstextStand: DEMO_STAND, rechtstexte: DEMO_PFLICHT, demo: true, mailweg: true });
    expect(typeof a.daten.marke).toBe("string");
    delete process.env.CENTRIC_PRUEFLINK;                          // kein Mailweg, kein Prüflauf
    expect((await reg("/api/registrierung/angebot", { methode: "GET" })).daten.mailweg).toBe(false);
  });
  it("mit freigegebenem Stand ist das Angebot das bisherige (keine Demo-Felder)", async () => {
    E.standFuerPruefungen("R9-echt");
    const a = await reg("/api/registrierung/angebot", { methode: "GET" });
    expect(a.daten).toEqual({ ok: true, rechtstextStand: "R9-echt", rechtstexte: ["agb", "datenschutz"] });
  });
});

describe("Missbrauchsschutz", () => {
  it("Honigtopf: ein gefülltes verstecktes Feld sieht aus wie Erfolg und legt nichts an", async () => {
    const r = await starten({ website: "http://spam.example" });
    expect(r.status).toBe(200);
    expect(r.daten).toEqual({ ok: true, hinweis: R.HINWEIS_GENERISCH });
    expect(await kontoAnzahl()).toBe(0);
  });
  it("Zeitmarke: fehlt, zu früh, fremd (Kontaktformular) und doppelt eingelöst werden abgewiesen, ohne Konto", async () => {
    const ohne = await reg("/api/registrierung", { rumpf: { ...PROFIL, email: "a@example.org", einwilligung: EINW } });
    expect([ohne.status, ohne.daten.fehler]).toEqual([400, "formular"]);
    const a = await reg("/api/registrierung/angebot", { methode: "GET" });
    const frueh = await reg("/api/registrierung", { rumpf: { ...PROFIL, email: "a@example.org", einwilligung: EINW, marke: a.daten.marke } });
    expect([frueh.status, frueh.daten.fehler]).toEqual([400, "formular"]);
    const fremd = K.markeAusstellen(Date.now() - 10_000);
    const f = await reg("/api/registrierung", { rumpf: { ...PROFIL, email: "a@example.org", einwilligung: EINW, marke: fremd } });
    expect([f.status, f.daten.fehler]).toEqual([400, "formular"]);
    expect(await kontoAnzahl()).toBe(0);
    const marke = await reifeMarke();
    const gut = await reg("/api/registrierung", { rumpf: { ...PROFIL, email: "a@example.org", einwilligung: EINW, marke } });
    expect(gut.status, gut.text).toBe(200);
    const zweimal = await reg("/api/registrierung", { rumpf: { ...PROFIL, email: "b@example.org", einwilligung: EINW, marke } });
    expect([zweimal.status, zweimal.daten.fehler]).toEqual([400, "formular"]);
  });
  it("Zustimmung: die Rechtstexte (AGB, Datenschutz) genügen im Demo-Stand nicht, ein fremder Stand ebenso wenig", async () => {
    const agb = await starten({ einwilligung: { stand: DEMO_STAND, texte: ["agb", "datenschutz"] } });
    expect([agb.status, agb.daten.fehler]).toEqual([400, "einwilligung"]);
    expect(agb.daten.hinweis).toMatch(/Demo-Nutzungsbedingungen/);
    const alt = await starten({ einwilligung: { stand: "R3-test", texte: ["agb", "datenschutz"] } });
    expect([alt.status, alt.daten.fehler]).toEqual([409, "einwilligung"]);
    const ohne = await starten({ einwilligung: undefined });
    expect([ohne.status, ohne.daten.fehler]).toEqual([400, "einwilligung"]);
    expect(await kontoAnzahl()).toBe(0);
  });
  it("kein Mailweg: ehrliche Absage 503, kein Konto, keine Zustellung vorgetäuscht", async () => {
    const marke = await reifeMarke();
    delete process.env.CENTRIC_PRUEFLINK;
    const r = await reg("/api/registrierung", { rumpf: { ...PROFIL, email: "c@example.org", einwilligung: EINW, marke } });
    expect([r.status, r.daten.fehler]).toEqual([503, "kein-mailweg"]);
    expect(r.daten.hinweis).toMatch(/kein E-Mail-Versand eingerichtet/);
    expect(r.daten.hinweis).not.toMatch(/unterwegs/);
    expect(await kontoAnzahl()).toBe(0);
  });
  it("Tagesgrenze: danach 429, am nächsten Tag wieder frei; ein Eingabefehler verbraucht keinen Platz", async () => {
    await laden().setJSON("demo-registrierung-tag", { tag: "2026-12-18", n: D.DEMO_REGISTRIERUNGEN_JE_TAG });
    const r = await starten({ email: "d@example.org" });
    expect([r.status, r.daten.fehler]).toEqual([429, "tagesgrenze"]);
    expect(r.daten.hinweis).toMatch(/morgen/);
    expect(await kontoAnzahl()).toBe(0);
    await laden().setJSON("demo-registrierung-tag", { tag: "2026-12-17", n: 9999 });
    expect((await starten({ email: "d@example.org" })).status).toBe(200);
    expect((await laden().get("demo-registrierung-tag", { type: "json" })).n).toBe(1);
    const schlecht = await starten({ vorname: "" });
    expect(schlecht.status).toBe(400);
    expect((await laden().get("demo-registrierung-tag", { type: "json" })).n).toBe(1);
  });
  it("Zähler nicht lesbar: fail-closed, keine Mail", async () => {
    await laden().set("demo-registrierung-tag", "{kaputt");
    const r = await starten({ email: "e@example.org" });
    expect(r.status).toBe(503);
    expect(await kontoAnzahl()).toBe(0);
  });
  it("die Bremsen je Herkunft und Adresse gelten unverändert (sechster Versuch derselben Herkunft: 429)", async () => {
    const xff = "10.77.7.7";
    const st = [];
    for (let i = 0; i < 6; i++) st.push((await starten({ email: `bremse${i}@example.org` }, { xff })).status);
    expect(st.slice(0, 5)).toEqual([200, 200, 200, 200, 200]);
    expect(st[5]).toBe(429);
  });
});

describe("Der ganze Weg bis zum Demo-Betrieb", () => {
  async function weg(email, wahl) {
    const s = await starten({ email });
    expect(s.status, s.text).toBe(200);
    /* Die Mail geht im Prüflauf trocken hinaus; den Link holt die Prüfung über den Prüfversand (wie registrierung-http.test.js). */
    const post = [];
    const e = await R.registrierungStarten(laden(), { ...PROFIL, email, versand: async (an, b, t) => { post.push({ an, t }); return { ok: true, trocken: true }; } });
    expect(e.ok, e.grund).toBe(true);
    const token = /#token=([A-Za-z0-9_-]+)/.exec(post[post.length - 1].t)[1];
    const v = await reg("/api/registrierung/verifizieren", { rumpf: { token } });
    expect(v.status, v.text).toBe(200);
    expect((await reg("/api/registrierung/passwort", { rumpf: { fortsetzung: v.daten.fortsetzung, passwort: GUT } })).status).toBe(200);
    const an = await konto("/api/account/anmelden", { rumpf: { email, passwort: GUT } });
    expect(an.status).toBe(200);
    const keks = (new RegExp(`${KEKS}=([^;]*)`).exec(an.setKeks) || [])[1];
    const tb = await konto("/api/account/testbetrieb", { keks, ...(wahl === null ? {} : { rumpf: wahl }) });
    expect(tb.status, JSON.stringify(tb.daten)).toBe(201);
    return { tb, keks, email };
  }
  const mandantVon = async (raum) => {
    const { bestandLesenStreng } = await import("../server/lib/bestand.mjs");
    const g = await bestandLesenStreng(laden(), raum);
    return g.bestand.mandanten[0];
  };

  it("Registrierung → Bestätigung → Passwort → Anmeldung → Demo-Betrieb mit gewählter Branche; Betreiberliste kennzeichnet Demo", async () => {
    const { tb } = await weg("flow-eins@example.org", { branche: "pflege" });
    expect(Object.keys(tb.daten).sort()).toEqual(["laeuftAb", "name", "ok", "raum"]);
    const m = await mandantVon(tb.daten.raum);
    expect(m.branche).toBe("pflege");
    expect(m.name).toBe("Demo Wachdienst");
    expect(m.status).toBe("test");
    expect(m.selbstAngelegt).toBe(true);
    const frist = Date.parse(tb.daten.laeuftAb) - Date.now();
    expect(Math.round(frist / 86400000)).toBe(30);                 // bestehende Demofrist: 30 Tage, danach Aufbewahrung und Löschung
    const liste = await laden().get("selbststarts", { type: "json" });
    expect(liste[0]).toMatchObject({ raum: tb.daten.raum, branche: "pflege", demo: true });
    expect(liste[0].email).toBe(null);
    const konto = (await A.accountLesenPerMail(laden(), "flow-eins@example.org"));
    expect(konto.einwilligung).toMatchObject({ stand: DEMO_STAND, texte: [...DEMO_PFLICHT] });
  });
  it("ohne Wahl oder mit unbekannter Branche: wie bisher „sonstige“", async () => {
    const a = await weg("flow-zwei@example.org", null);
    expect((await mandantVon(a.tb.daten.raum)).branche).toBe(BRANCHEN.find((b) => b.id === "sonstiges").id);
    const b = await weg("flow-drei@example.org", { branche: "<script>" });
    expect((await mandantVon(b.tb.daten.raum)).branche).toBe("sonstiges");
    expect((await laden().get("selbststarts", { type: "json" }))[0].demo).toBe(true);
  });
  it("jede Branche der Auswahl wird vom Server angenommen", () => {
    const ids = new Set(BRANCHEN.map((b) => b.id));
    for (const [id] of branchenListe()) expect(ids.has(id)).toBe(true);
    expect(branchenListe().length).toBeGreaterThanOrEqual(10);
  });
  it("ein Konto aus der Registrierung ohne Demo trägt kein Demo-Kennzeichen", async () => {
    E.standFuerPruefungen("R9-echt");
    process.env.CENTRIC_DEMO_REGISTRIERUNG = "false";
    const email = "echt@example.org";
    const mk = await reifeMarke().catch(() => null);
    const s = await reg("/api/registrierung", { rumpf: { ...PROFIL, email, einwilligung: { stand: "R9-echt", texte: ["agb", "datenschutz"] }, marke: mk } });
    expect(s.status, s.text).toBe(200);
    const konto = await A.accountLesenPerMail(laden(), email);
    expect(konto.einwilligung.stand).toBe("R9-echt");
    expect(E.istDemoStand(konto.einwilligung.stand)).toBe(false);
  });
});

describe("Oberfläche", () => {
  const html = (angebot) => renderToStaticMarkup(React.createElement(DemoRegistrieren, { angebot, api: {}, onAnmelden: () => {} }));
  const ANGEBOT = { rechtstextStand: DEMO_STAND, rechtstexte: [...DEMO_PFLICHT], demo: true, mailweg: true, marke: "x" };
  it("das Formular ist als Demo gekennzeichnet und nennt die Demotexte, nicht AGB und Datenschutzerklärung", () => {
    const h = html(ANGEBOT);
    expect(h).toContain("Demo-Konto, kostenlos, kein Vertrag.");
    expect(h).toContain("Demo-Nutzungsbedingungen");
    expect(h).toContain("Datenschutz bei der Demo lesen");
    expect(h).toContain(DEMO_HINWEIS);
    expect(h).toContain("Demo-Konto registrieren");
    expect(h).not.toMatch(/Allgemeinen Geschäftsbedingungen/);
    expect(h).toContain('name="website"');                         // Honigtopf, für Menschen unsichtbar
    expect(h).toMatch(/aria-hidden="true"[^>]*left:-10000px/);
  });
  it("ohne Mailweg: ehrliche Auskunft, kein Formular; bei anderem Stand: neu laden", () => {
    const h = html({ ...ANGEBOT, mailweg: false });
    expect(h).toContain("kein E-Mail-Versand eingerichtet");
    expect(h).not.toContain("<form");
    expect(h).toContain("Demo-Konto, kostenlos, kein Vertrag.");
    const alt = html({ ...ANGEBOT, rechtstextStand: "R3-alt" });
    expect(alt).toContain("Bitte lade die Seite neu");
    expect(alt).not.toContain("<form");
  });
  it("das Kennzeichen steht für sich", () => {
    expect(renderToStaticMarkup(React.createElement(DemoKennzeichen))).toContain("Bitte nur Beispieldaten eintragen");
  });
  it("die Anmeldeseite nimmt den Demo-Weg nur, wenn der Server das Angebot als Demo kennzeichnet; Branchenwahl und Betreiberkennzeichen sind eingebunden", async () => {
    const q = await readFile(path.join(import.meta.dirname, "..", "src", "konto.jsx"), "utf8");
    expect(q).toContain("angebot && angebot.demo === true ? <DemoRegistrieren");
    expect(q).toContain("<BrancheWahl F={F} api={api} /><button");
    const s = await readFile(path.join(import.meta.dirname, "..", "src", "ansichten", "selbststarts.jsx"), "utf8");
    expect(s).toContain('{s.demo === true && <Pill size="sm">Demo</Pill>}');
  });
});
