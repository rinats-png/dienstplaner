/* ==========================================================================
   B2 (Betreiberauftrag 18.12.2026) KONTAKTFORMULAR OHNE MAILZUSTELLUNG: interne Ablage für den Betreiber

   Ohne Postfach oder ohne Mailweg geht keine E-Mail hinaus. Die Anfrage landet dann in der internen Ablage
   (server/lib/kontakt-eingang.mjs), die nur der Betreiber in „Rückmeldungen“ liest; die Antwort an die Person sagt ehrlich,
   was geschah. Geprüft: Handler (ehrliche Antwort, kein Versand, fail-closed, Obergrenze), Betreiberansicht (nur Betreiber,
   Status, Löschen), Frist (30 Tage, feste Uhr), Oberfläche der Karte, Datenschutztexte der Website, Caddy-Variante.
   Nur synthetische Angaben (example.org), feste Uhr.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { KontaktEingang } from "../src/komponenten/kontakt-eingang.jsx";

const JETZT = "2026-12-18T10:00:00Z";
const WEBSITE = "https://centric-dienstplanung.de";
const WIRT = "127.0.0.1:3000";
let wurzel, getStore, K, E, handler, rueckmeldung, sitzungAnlegen, B;
const gesendet = [];
let versand = { ok: true, id: "pruef" };
let nr = 0;

const KONTAKT = { anliegen: "kontakt", name: "Rina Probe", mail: "rina@example.org",
  nachricht: "Wir planen im Wechseldienst und hätten Fragen zur Einführung.", einwilligung: true };

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-kontakt-eingang-"));
  Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ABLAGE: "dateien", CENTRIC_ZUSTAND: `${wurzel}-zustand`,
    CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0123456789", CENTRIC_KONTAKTFORMULAR: "true" });
  delete process.env.CENTRIC_KONTAKT_POSTFACH; delete process.env.CENTRIC_KONTAKT_HERKUNFT;
  delete process.env.RESEND_API_KEY; delete process.env.CENTRIC_MAIL_WEG;
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  K = await import("../server/lib/kontakt.mjs");
  E = await import("../server/lib/kontakt-eingang.mjs");
  handler = (await import("../server/funktionen/kontakt.mjs")).kontaktHandler({
    senden: async (an, betreff, text) => { gesendet.push({ an, betreff, text }); return versand; } });
  rueckmeldung = (await import("../server/funktionen/rueckmeldung.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
});
afterAll(async () => {
  vi.useRealTimers();
  for (const d of [wurzel, `${wurzel}-zustand`]) await rm(d, { recursive: true, force: true });
});
const laden = () => getStore({ name: "centric", consistency: "strong" });
beforeEach(async () => {
  gesendet.length = 0; versand = { ok: true, id: "pruef" };
  delete process.env.CENTRIC_KONTAKT_POSTFACH;
  const s = getStore({ name: "centric-takt", consistency: "strong" });
  for (const b of (await s.list({})).blobs) await s.delete(b.key).catch(() => {});
  await laden().delete(E.EINGANG_SCHLUESSEL).catch(() => {});
});

const herkunft = () => { nr += 1; return `10.18.${Math.floor(nr / 250) + 1}.${(nr % 250) + 1}`; };
async function senden(felder, { origin = WEBSITE } = {}) {
  const rumpf = { ...felder, marke: K.markeAusstellen(Date.now() - 10_000), website: "" };
  const a = await handler(new Request(`http://${WIRT}/api/kontakt`, { method: "POST",
    headers: { "content-type": "application/json", origin, "x-forwarded-for": herkunft() }, body: JSON.stringify(rumpf) }));
  return { status: a.status, daten: await a.json().catch(() => null) };
}

describe("Handler ohne Mailzustellung", () => {
  it("ohne Postfach: gespeichert, ehrliche Antwort, keine Mail, kein Versprechen einer Antwortfrist", async () => {
    const r = await senden(KONTAKT);
    expect(r.status).toBe(200);
    expect(r.daten).toEqual({
      ok: true,
      zustellung: "gespeichert",
      anliegen: "kontakt",
      quittung: expect.stringMatching(/^[0-9a-f]{32}$/),
      hinweis: K.HINWEIS_GESPEICHERT,
    });
    expect(K.HINWEIS_GESPEICHERT).toMatch(/gespeichert/);
    expect(K.HINWEIS_GESPEICHERT).toMatch(/E-Mail-Zustellung ist derzeit nicht eingerichtet/);
    expect(K.HINWEIS_GESPEICHERT).not.toMatch(/Stunden|Werktag|melden uns|antworten Sie|zugestellt|gesendet/i);
    expect(gesendet).toHaveLength(0);
    const l = await E.eingaengeLesen(laden());
    expect(l.eintraege).toHaveLength(1);
    expect(r.daten.quittung).not.toBe(l.eintraege[0].id);
    expect(l.eintraege[0]).toMatchObject({ anliegen: "kontakt", name: "Rina Probe", mail: "rina@example.org", status: "neu",
      zustellung: "gespeichert-ohne-mail", am: "2026-12-18T10:00:00.000Z" });
    expect(Object.keys(l.eintraege[0]).sort()).toEqual(["am", "anliegen", "id", "mail", "nachricht", "name", "status", "zustellung"]);
  });

  it("Postfach gesetzt, aber nur Trockenlauf (kein Mailweg): ebenfalls gespeichert, keine Zustellung behauptet", async () => {
    process.env.CENTRIC_KONTAKT_POSTFACH = "anfragen@example.org";
    versand = { ok: true, trocken: true };
    const r = await senden(KONTAKT);
    expect(r.status).toBe(200);
    expect(r.daten).toEqual({
      ok: true,
      zustellung: "gespeichert",
      anliegen: "kontakt",
      quittung: expect.stringMatching(/^[0-9a-f]{32}$/),
      hinweis: K.HINWEIS_GESPEICHERT,
    });
    const eintraege = (await E.eingaengeLesen(laden())).eintraege;
    expect(eintraege).toHaveLength(1);
    expect(r.daten.quittung).not.toBe(eintraege[0].id);
  });

  it("Postfach gesetzt und Mailweg arbeitet: Mail geht hinaus, nichts wird gespeichert, Antwort wie bisher", async () => {
    process.env.CENTRIC_KONTAKT_POSTFACH = "anfragen@example.org";
    const r = await senden(KONTAKT);
    expect(r.status).toBe(200);
    expect(r.daten).toEqual({
      ok: true,
      zustellung: "zugestellt",
      anliegen: "kontakt",
      quittung: expect.stringMatching(/^[0-9a-f]{32}$/),
      hinweis: K.HINWEIS_ERFOLG,
    });
    expect(gesendet).toHaveLength(1);
    expect((await E.eingaengeLesen(laden())).eintraege).toHaveLength(0);
  });

  it("Postfach gesetzt, Versand scheitert: 502, nichts gespeichert (bisheriges Verhalten bleibt)", async () => {
    process.env.CENTRIC_KONTAKT_POSTFACH = "anfragen@example.org";
    versand = { ok: false, klasse: "temporaer" };
    const r = await senden(KONTAKT);
    expect(r.status).toBe(502);
    expect(r.daten).not.toHaveProperty("quittung");
    expect((await E.eingaengeLesen(laden())).eintraege).toHaveLength(0);
  });

  it("Prüfung bleibt davor: ungültige Angaben und fremde Herkunft speichern nichts", async () => {
    expect((await senden({ ...KONTAKT, mail: "keine-adresse" })).status).toBe(400);
    expect((await senden(KONTAKT, { origin: "https://boese.example" })).status).toBe(403);
    expect((await E.eingaengeLesen(laden())).eintraege).toHaveLength(0);
  });

  it("Obergrenze: bei voller Ablage 503 „ausgelastet“, nichts wird verdrängt", async () => {
    await laden().setJSON(E.EINGANG_SCHLUESSEL, Array.from({ length: E.EINGANG_MAX }, (_, i) => ({
      id: String(i).padStart(24, "0"), am: new Date(Date.now() - 1000).toISOString(), status: "neu", anliegen: "kontakt", name: "Voll" })));
    const r = await senden(KONTAKT);
    expect(r.status).toBe(503);
    expect(r.daten.fehler).toBe("ausgelastet");
    expect(r.daten).not.toHaveProperty("quittung");
    expect((await E.eingaengeLesen(laden())).eintraege).toHaveLength(E.EINGANG_MAX);
  });

  it("Ablage nicht lesbar: keine Bestätigung (fail-closed), 502, Marke wieder frei", async () => {
    await laden().set(E.EINGANG_SCHLUESSEL, "{kaputt");
    const r = await senden(KONTAKT);
    expect(r.status).toBe(502);
    expect(r.daten.ok).toBe(false);
    expect(r.daten).not.toHaveProperty("quittung");
    expect(r.daten.hinweis).toBe(K.HINWEIS_VERSAND);
  });

  it("die Marke gibt es auch ohne Postfach (für das Formular); Schalter aus bleibt 404", async () => {
    const get = (kopf) => handler(new Request(`http://${WIRT}/api/kontakt/marke`, { headers: { "x-forwarded-for": herkunft(), ...kopf } }));
    expect((await get({ origin: WEBSITE })).status).toBe(200);
    process.env.CENTRIC_KONTAKTFORMULAR = "false";
    expect((await get({ origin: WEBSITE })).status).toBe(404);
    process.env.CENTRIC_KONTAKTFORMULAR = "true";
  });

  it("GET der Marke vom eigenen Ursprung (kein Origin, Sec-Fetch-Site same-origin, Host der Website) wird bedient, fremd nicht", async () => {
    const get = (kopf) => handler(new Request(`http://${WIRT}/api/kontakt/marke`, { headers: { "x-forwarded-for": herkunft(), ...kopf } }));
    const gut = await get({ "sec-fetch-site": "same-origin", host: "centric-dienstplanung.de" });
    expect(gut.status).toBe(200);
    expect(gut.headers.get("access-control-allow-origin")).toBe(WEBSITE);
    const fremd = await get({ "sec-fetch-site": "same-origin", host: "boese.example" });
    expect(fremd.headers.get("access-control-allow-origin")).toBeNull();
    const ohne = await get({ host: "centric-dienstplanung.de" });
    expect(ohne.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("Ablage: Frist, Reihenfolge, Ändern", () => {
  it("30 Tage: ältere Einträge fallen beim Schreiben, Lesen und im Tageslauf weg; jüngere bleiben", async () => {
    const tag = 86400000;
    const jetzt = Date.parse(JETZT);
    const eintrag = (id, alter) => ({ id: id.repeat(24).slice(0, 24), am: new Date(jetzt - alter * tag).toISOString(), status: "neu", anliegen: "kontakt", name: "X" });
    await laden().setJSON(E.EINGANG_SCHLUESSEL, [eintrag("a", 31), eintrag("b", 29), eintrag("c", 1)]);
    expect((await E.eingangFristLauf(laden(), { jetzt })).entfernt).toBe(1);
    expect((await E.eingangFristLauf(laden(), { jetzt })).entfernt).toBe(0);
    const l = await E.eingaengeLesen(laden(), { jetzt });
    expect(l.eintraege.map((e) => e.id[0])).toEqual(["c", "b"]);                       // neueste zuerst
    expect((await E.eingaengeLesen(laden(), { jetzt: jetzt + 2 * tag })).eintraege.map((e) => e.id[0])).toEqual(["c"]);
    await E.eingangSpeichern(laden(), KONTAKT, { jetzt: jetzt + 40 * tag });
    expect((await laden().get(E.EINGANG_SCHLUESSEL, { type: "json" }))).toHaveLength(1);
  });

  it("Status setzen und Löschen nur über eine bekannte Kennung; fremde Schlüssel im Rumpf gelangen nicht in den Eintrag", async () => {
    const s = await E.eingangSpeichern(laden(), { ...KONTAKT, herkunft: "10.0.0.1", marke: "x", website: "", id: "böse" });
    expect(s.ok).toBe(true);
    const roh = (await laden().get(E.EINGANG_SCHLUESSEL, { type: "json" }))[0];
    expect(roh).not.toHaveProperty("herkunft"); expect(roh).not.toHaveProperty("marke"); expect(roh.id).toBe(s.id);
    expect(await E.eingangAendern(laden(), { id: "nicht-da", status: "erledigt" })).toBe(false);
    expect(await E.eingangAendern(laden(), { id: s.id, status: "weg" })).toBe(false);
    expect(await E.eingangAendern(laden(), { id: "0".repeat(24), status: "erledigt" })).toBe(false);
    expect(await E.eingangAendern(laden(), { id: s.id, status: "erledigt" })).toBe(true);
    expect((await E.eingaengeLesen(laden())).eintraege[0].status).toBe("erledigt");
    expect(await E.eingangAendern(laden(), { id: s.id, loeschen: true })).toBe(true);
    expect((await E.eingaengeLesen(laden())).eintraege).toEqual([]);
  });

  it("gleichzeitige Anfragen gehen nicht verloren (Raumsperre)", async () => {
    const r = await Promise.all(Array.from({ length: 8 }, (_, i) => E.eingangSpeichern(laden(), { ...KONTAKT, name: `Person ${i}` })));
    expect(r.every((x) => x.ok)).toBe(true);
    expect((await E.eingaengeLesen(laden())).eintraege).toHaveLength(8);
  });
});

describe("Betreiberansicht in Rückmeldungen", () => {
  const api = async (token, rumpf, extra = {}) => {
    nr += 1;
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.19.${Math.floor(nr / 250) % 250}.${nr % 250}`,
      ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra };
    const a = await rueckmeldung(new Request(`http://${WIRT}/api/rueckmeldungen`, rumpf
      ? { method: "POST", headers: { ...kopf, "content-type": "application/json" }, body: JSON.stringify(rumpf) } : { headers: kopf }), {});
    let d = {}; try { d = await a.json(); } catch { /* leer */ }
    return { http: a.status, ...d };
  };
  async function sitzungen() {
    const raum = "ke-1";
    const person = { id: "l1", vorname: "Test", nachname: "Leitung", rolle: "leitung", bereich: "ALLE", status: "aktiv", email: "", funktion: "Leitung",
      eintritt: "2020-01-01", wochenstunden: 38.5, urlaubsanspruch: 30, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] };
    const m = { id: "m1", name: "Haus m1", status: "aktiv", einheiten: [{ id: "e1", name: "B", versatz: 0 }], standorte: [],
      zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] }, dienstarten: [], qualifikationen: [], einstellungen: {}, personen: [person],
      abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], nachrichten: [], bestaetigungen: [] };
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [m] }, { durch: "Prüfung" });
    const betreiber = (await sitzungAnlegen({ bestand: raum, name: "Betreiber", rolle: "betreiber", person: null, konto: "kontakt-eingang-bt" }, 3600 * 1000)).token;
    const leitung = (await sitzungAnlegen({ bestand: raum, name: "Leitung", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" }, 3600 * 1000)).token;
    return { betreiber, leitung };
  }

  it("nur der Betreiber sieht und ändert den Eingang; Leitung eines Betriebs weder noch", async () => {
    const { betreiber, leitung } = await sitzungen();
    await senden({ ...KONTAKT, name: "Zweite Person" });
    const sicht = await api(betreiber);
    expect(sicht.kontakt.tage).toBe(30);
    expect(sicht.kontakt.fehler).toBe(false);
    expect(sicht.kontakt.eintraege).toHaveLength(1);
    const id = sicht.kontakt.eintraege[0].id;
    expect(JSON.stringify(await api(leitung))).not.toMatch(/Zweite Person|kontakt"/);
    expect((await api(leitung, { aktion: "kontakt", id, status: "erledigt" })).http).not.toBe(200);
    expect((await E.eingaengeLesen(laden())).eintraege[0].status).toBe("neu");
    expect((await api(null)).http).toBe(401);
    expect((await api(betreiber, { aktion: "kontakt", id, status: "weg" })).http).toBe(400);
    expect((await api(betreiber, { aktion: "kontakt", id: "nicht-da", status: "erledigt" })).http).toBe(404);
    expect((await api(betreiber, { aktion: "kontakt", id, status: "erledigt" })).http).toBe(200);
    expect((await api(betreiber)).kontakt.eintraege[0].status).toBe("erledigt");
    expect((await api(betreiber, { aktion: "kontakt", id, loeschen: true })).http).toBe(200);
    expect((await api(betreiber)).kontakt.eintraege).toEqual([]);
  });

  it("die Betreiberansicht trägt keine Herkunft und keine IP der Absender", async () => {
    const { betreiber } = await sitzungen();
    await senden(KONTAKT);
    expect(JSON.stringify((await api(betreiber)).kontakt)).not.toMatch(/10\.18\.|herkunft|x-forwarded/i);
  });
});

describe("Karte „Eingang über die Website“", () => {
  const html = (kontakt) => renderToStaticMarkup(React.createElement(KontaktEingang, { kontakt, senden: async () => ({ status: 200 }), neu: async () => {} }));
  it("zeigt Anfrage, Antwortadresse und Handgriffe; ohne Angabe des Servers nichts", () => {
    expect(html(undefined)).toBe("");
    const h = html({ tage: 30, fehler: false, eintraege: [{ id: "a".repeat(24), am: "2026-12-18T09:00:00Z", status: "neu", anliegen: "vorfuehrung",
      name: "Rina Probe", mail: "rina@example.org", nachricht: "Bitte um Vorführung.", termin: "Dienstags" }] });
    expect(h).toContain("Eingang über die Website");
    expect(h).toContain("Rina Probe"); expect(h).toContain("rina@example.org"); expect(h).toContain("Produktvorführung");
    expect(h).toContain("Als erledigt markieren"); expect(h).toContain("Löschen"); expect(h).toContain("nach 30 Tagen");
    expect(h).toContain("Eine Antwort an die Person geht nicht von hier aus");
  });
  it("leer und bei nicht lesbarer Ablage ehrlich", () => {
    expect(html({ tage: 30, fehler: false, eintraege: [] })).toContain("Keine Anfragen gespeichert.");
    expect(html({ tage: 30, fehler: true, eintraege: [] })).toContain("Ablage nicht lesbar");
  });
  it("Text der Anfrage wird als Text gesetzt (kein HTML)", () => {
    const h = html({ tage: 30, fehler: false, eintraege: [{ id: "b".repeat(24), am: "2026-12-18T09:00:00Z", status: "neu", anliegen: "kontakt",
      name: "<img src=x onerror=alert(1)>", nachricht: "<script>1</script>" }] });
    expect(h).not.toContain("<img"); expect(h).not.toContain("<script>");
  });
});

describe("Website und Betriebsunterlagen", () => {
  const lies = (p) => readFile(path.join(import.meta.dirname, "..", p), "utf8");
  it("Datenschutztext und Formularhinweis der Server-Variante behaupten nicht mehr, nichts werde gespeichert", async () => {
    const b = await lies("website/build.py");
    expect(b).not.toContain("Weder die Website noch der\nServer speichern den Inhalt Ihrer Anfrage");
    expect(b).not.toContain("auf der Website und im Server wird sie nicht gespeichert");
    expect(b).toMatch(/höchstens 30 Tage/);
    expect(b).toMatch(/Ist keine E-Mail-Zustellung eingerichtet/);
    const d = await lies("docs/legal/KONTAKTFORMULAR-DATENSCHUTZ-ENTWURF.md");
    expect(d).toMatch(/Ist keine E-Mail-Zustellung eingerichtet/);
    expect(d).toMatch(/höchstens 30 Tage/);
  });
  it("Caddy-Variante mit Kontaktweg: genau drei Pfade, Größengrenze, eine Adresse als X-Forwarded-For, Rest statisch, nur Vorlage", async () => {
    const c = await lies("deploy/website/centric-dienstplanung.de.kontakt.caddy");
    const code = c.split("\n").filter((z) => !z.trim().startsWith("#")).join("\n");
    expect(code).toMatch(/@kontakt path \/api\/kontakt \/api\/kontakt\/marke \/api\/kontakt\/quittung\s*$/m);
    expect((code.match(/reverse_proxy/g) || [])).toHaveLength(1);
    expect(code).toMatch(/reverse_proxy centric-dp-web:3000/);
    expect(code).toMatch(/max_size 16KB/);
    expect(code).toMatch(/header_up X-Forwarded-For \{remote_host\}/);
    expect(code).toMatch(/Cache-Control "no-store"/);
    expect(code).toMatch(/file_server/);
    expect(code).not.toMatch(/\bbrowse\b/);
    expect(code).not.toMatch(/app\.centric-dienstplanung\.de/);
    expect(code).not.toMatch(/^\s*log\b/m);
    const basis = await lies("deploy/website/centric-dienstplanung.de.caddy");
    const snip = (t) => t.slice(t.indexOf("(centric_website_kopf)"), t.indexOf("\ncentric-dienstplanung.de {"));
    expect(snip(c).replace(/#[^\n]*\n/g, "")).toBe(snip(basis).replace(/#[^\n]*\n/g, ""));   // derselbe Website-Kopf
  });
});
