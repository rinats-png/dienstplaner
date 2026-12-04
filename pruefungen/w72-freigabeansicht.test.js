/* ==========================================================================
   W72 (Koordinator 04.12.2026): Betreiberkonsole — Oberfläche für die Betreiberfreigabe des Lohnfreigaberechts.
   Server: GET /api/lohnfreigabe-wartend — die wartenden (und verfallenen) Vergaben des eigenen Raums, OHNE Namen der Person,
   nur für den Betreiber mit zweitem Faktor, dunkel hinter CENTRIC_LOHN_FREIGABE_PERSON (sonst 404), Antwort no-store.
   Oberfläche: src/ansichten/lohnfreigabe-freigaben.jsx (in „Selbststarts“) — Liste ohne Namen; Öffnen nur „wartet“ (Name und
   Kontakt aus der Freigabeansicht); Freigeben mit Kontoadresse und Ausweis; Ablehnen; verfallen: keine Daten, nur Ablehnen.
   Echte Handler, Wegwerfablage, synthetische Daten. Browserprobe: e2e/dunkel-flaechen.spec.mjs (W72).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { VERSION } from "../src/migration.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIRT = "127.0.0.1:3000";
const JETZT = "2027-04-10T09:00:00Z";
const PFEFFER = "pfeffer-w72-nur-zum-pruefen-0123456789";
const SCHALTER = ["CENTRIC_LOHN_FREIGABE_STANDARD_AB", "CENTRIC_LOHN_FREIGABE_PERSON"];
let wurzel, zustand, laden, daten, B, sitzungAnlegen, A, LP, K, ZF, BZ, AC, V, E;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w72-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w72-zustand-"));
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
  A = await import("../src/App.jsx");
  LP = await import("../server/lib/lohnfreigabe-person.mjs");
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  AC = await import("../server/lib/accounts.mjs");
  V = await import("../server/lib/lohnfreigabe-vergabe.mjs");
  E = await import("../server/lib/lohnfreigabe-eigenkontakt.mjs");
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});
afterEach(() => { for (const k of SCHALTER) delete process.env[k]; process.env.CENTRIC_PFEFFER = PFEFFER; vi.setSystemTime(new Date(JETZT)); });

const ROLLEN = { l1: "leitung", p1: "planer", p2: "planer", a1: "mitarbeiter" };
function betrieb(extra = {}) {
  const m = A.leererMandant("W72 Lohnrecht (erfunden)", "pflege");
  const e1 = m.einheiten[0].id;
  m.id = "m1";
  m.personen = Object.keys(ROLLEN).map((id, i) => ({ ...A.zugangsPerson(ROLLEN[id], e1, i + 1), id, vorname: "Vera", nachname: `Muster-${id.toUpperCase()}`,
    personalnummer: `P${i + 1}`, rolle: ROLLEN[id], eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e1 }],
    wochenstunden: 39, geburtstag: "1985-01-01", angelegtAm: "2020-01-01T00:00:00.000Z" }));
  m.einstellungen = { ...m.einstellungen, lohnFreigabeStandard: { ab: "2027-02", eingefuehrtAm: "2026-12-01T09:00:00.000Z", von: "betreiber" } };
  m.nachrichten = [];
  return { ...m, ...extra };
}
let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.72.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const zugangAnlegen = async (id, raum, { alterTage = 60 } = {}) => {
  nr += 1;
  const schluessel = `pruef-${raum}-${id}-${nr}`;
  await K.kontoSchreiben(laden(), schluessel, { bestand: raum, rolle: ROLLEN[id], person: id, betrieb: 0, mandantId: "m1",
    name: `V ${id.toUpperCase()}`, angelegt: new Date(Date.now() - alterTage * 86400000).toISOString() });
  const fid = BZ.rollenZweifaktorId(schluessel);
  await laden().setJSON(`zweifaktor:${fid}`, { stand: "aktiv", geheimnis: ZF.verschluesseln(Buffer.from(`g-${schluessel}`), fid), generation: 1,
    aktiviert: new Date(Date.now() - alterTage * 86400000).toISOString() });
  return schluessel;
};
const token = async (id, raum) => {
  const konto = await zugangAnlegen(id, raum);
  return (await sitzungAnlegen({ bestand: raum, name: `V ${id.toUpperCase()}`, rolle: ROLLEN[id], person: id, betrieb: 0, mandantId: "m1",
    einheit: null, konto, zweifaktor: true }, 24 * 3600 * 1000)).token;
};
const betreiberMitFaktor = async (raum) => {
  nr += 1;
  const schluessel = `pruef-betreiber-${raum}-${nr}`;
  await K.kontoSchreiben(laden(), schluessel, { bestand: raum, rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    name: "Betreiber", angelegt: "2026-01-01T00:00:00.000Z" });
  const id = BZ.betreiberZweifaktorId(schluessel);
  const ein = await ZF.zweifaktorBeginnen(laden(), id, { name: "Betreiber" });
  const geheim = ZF.base32Dekodieren(ein.geheimnis);
  let ms = Date.now();
  await ZF.zweifaktorBestaetigen(laden(), id, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
  const code = () => { ms += 30_000; vi.setSystemTime(new Date(ms)); return ZF.hotp(geheim, ZF.schrittZu(ms)); };
  const t = (await sitzungAnlegen({ bestand: raum, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    einheit: null, konto: schluessel, zweifaktor: true }, 24 * 3600 * 1000)).token;
  return { t, code };
};
const an = () => { process.env.CENTRIC_LOHN_FREIGABE_PERSON = "true"; process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = "2027-02"; };
const mandant = async (raum) => (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
const schreiben = async (raum, m) => { await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" }); };
const wartendeVergabe = async (raum, extra = {}) => {
  await schreiben(raum, betrieb(extra));
  const tL1 = await token("l1", raum);
  await zugangAnlegen("p1", raum);
  const r = await anfrage("/api/lohnfreigabe-recht", { token: tL1, rumpf: { personId: "p1", erteilen: true } });
  expect(r.status, r.roh).toBe(200);
  expect(r.ereignis.betreiberFreigabe).toBe("ausstehend");
  return { tL1, kennung: r.ereignis.kennung };
};
const ansicht = (t, rumpf) => anfrage("/api/lohnfreigabe-freigabeansicht", { token: t, rumpf: { mandantId: "m1", ...rumpf } });
const freigabe = (t, rumpf) => anfrage("/api/lohnfreigabe-betreiberfreigabe", { token: t, rumpf: { mandantId: "m1", ...rumpf } });
const BEZUG = "Rückfrage 10.04.2027 an die bestätigte Kontoadresse der Person, Antwort aus ihrem Konto";
const AUSWEIS = { art: "ausweis", bezug: "Personalausweis am 10.04.2027 per Videogespräch vorgezeigt, Lichtbild und Name passen" };
const voll = (kontakt) => ({ art: "kontoadresse", bezug: BEZUG, kontakt, ausweis: AUSWEIS });

const liste = (t) => anfrage("/api/lohnfreigabe-wartend", { methode: "GET", token: t });

describe("W72 Server: Liste der wartenden Vergaben (ohne Namen)", { timeout: 240000 }, () => {
  it("dunkel: ohne Schalter 404", async () => {
    const raum = "w72-aus";
    await schreiben(raum, betrieb());
    const { t } = await betreiberMitFaktor(raum);
    expect((await liste(t)).status).toBe(404);
  });
  it("nur der Betreiber mit zweitem Faktor: Leitung 403, Betreiber ohne Faktor 403", async () => {
    an();
    const raum = "w72-rechte";
    const { tL1 } = await wartendeVergabe(raum);
    expect((await liste(tL1)).status).toBe(403);
    const ohne = (await sitzungAnlegen({ bestand: raum, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
      einheit: null, konto: "pruef-betreiber-ohne", zweifaktor: false }, 3600000)).token;
    expect((await liste(ohne)).status).toBe(403);
  });
  it("wartend: Betrieb, Kennung, seit, Stand — kein Name, keine Personenkennung, kein Kontakt; no-store", async () => {
    an();
    const raum = "w72-liste";
    const { kennung } = await wartendeVergabe(raum);
    const { t } = await betreiberMitFaktor(raum);
    const r = await liste(t);
    expect(r.status, r.roh).toBe(200);
    expect(r.vergaben).toEqual([{ mandantId: "m1", betrieb: "W72 Lohnrecht (erfunden)", kennung, seit: expect.any(String), stand: "wartet" }]);
    expect(r.roh).not.toMatch(/Muster|"p1"|@/);
    const kopf = await daten(new Request(`http://${WIRT}/api/lohnfreigabe-wartend`, { method: "GET",
      headers: { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": "10.72.250.250", authorization: `Bearer ${t}` } }), {});
    expect(kopf.headers.get("cache-control")).toBe("no-store");
  });
  it("nach 30 Tagen: Stand „verfallen“ in der Liste; die Ansicht bleibt 409 ohne Daten", async () => {
    an();
    const raum = "w72-verfallen";
    const { kennung } = await wartendeVergabe(raum);
    vi.setSystemTime(new Date(Date.parse(JETZT) + 31 * 86400000));
    const { t, code } = await betreiberMitFaktor(raum);
    const r = await liste(t);
    expect(r.vergaben.map((v) => [v.kennung, v.stand])).toEqual([[kennung, "verfallen"]]);
    const a = await ansicht(t, { kennung, zweifaktor: code() });
    expect(a.status).toBe(409);
    expect(a.person).toBeUndefined();
  });
  it("freigegeben oder abgelehnt: nicht mehr in der Liste", async () => {
    an();
    const raum = "w72-erledigt";
    const { kennung } = await wartendeVergabe(raum);
    const { t, code } = await betreiberMitFaktor(raum);
    expect((await freigabe(t, { kennung, entscheidung: "ablehnen", zweifaktor: code() })).status).toBe(200);
    expect((await liste(t)).vergaben).toEqual([]);
  });
});

describe("W72 Oberfläche: Liste ohne Namen, Ansicht nur nach dem Öffnen", () => {
  const vorgabe = { vergaben: [
    { mandantId: "m1", betrieb: "Testhaus", kennung: `lf-${"a".repeat(24)}`, seit: "2026-11-10T08:00:00.000Z", stand: "wartet" },
    { mandantId: "m1", betrieb: "Testhaus", kennung: `lf-${"b".repeat(24)}`, seit: "2026-10-01T08:00:00.000Z", stand: "verfallen" }] };
  it("Liste: Betrieb, gekürzte Kennung, Stand; Öffnen nur bei „wartet“, Ablehnen bei beiden; kein Freigabeformular", async () => {
    const { LohnfreigabeFreigaben } = await import("../src/ansichten/lohnfreigabe-freigaben.jsx");
    const html = renderToStaticMarkup(h(LohnfreigabeFreigaben, { vorgabe }));
    expect(html).toContain("data-lohnfreigabe-freigaben");
    expect(html).toContain("Testhaus");
    expect(html).toContain("wartet");
    expect(html).toContain("verfallen");
    expect((html.match(/>Öffnen</g) || []).length).toBe(1);
    expect((html.match(/>Ablehnen</g) || []).length).toBe(2);
    expect(html).not.toContain(">Freigeben<");
    expect(html).not.toContain("Freigabeansicht");
    expect(html).toContain("Code aus der Authenticator-App");
  });
  it("Ansicht (geöffnet): Name, Kontakte zur Auswahl, Nachweisfelder; ohne Kontakt die Meldung und kein Freigeben", async () => {
    const { LohnfreigabeFreigaben } = await import("../src/ansichten/lohnfreigabe-freigaben.jsx");
    const offen = { kennung: vorgabe.vergaben[0].kennung, mandantId: "m1", person: { name: "Probeperson Wartend" },
      kontakte: [{ art: "mail", adresse: "pw@example.org", kontakt: `kw-${"c".repeat(24)}` }, { art: "mail", adresse: "alt@example.org", kontakt: `kw-${"d".repeat(24)}`, sperre: "jung" }] };
    const html = renderToStaticMarkup(h(LohnfreigabeFreigaben, { vorgabe, offenVorgabe: offen }));
    expect(html).toContain("Probeperson Wartend");
    expect(html).toContain("pw@example.org");
    expect(html).toMatch(/alt@example\.org[^<]*<\/[^>]+>[\s\S]*?jung|gesperrt/);
    expect(html).toContain("Nachweis über die Kontoadresse");
    expect(html).toContain("Nachweis über den Ausweis");
    expect(html).toContain(">Freigeben<");
    const ohne = renderToStaticMarkup(h(LohnfreigabeFreigaben, { vorgabe, offenVorgabe: { ...offen, kontakte: [],
      meldung: "Person muss zuerst einen eigenen bestätigten Kontakt hinterlegen." } }));
    expect(ohne).toContain("Person muss zuerst einen eigenen bestätigten Kontakt hinterlegen.");
    expect(ohne).not.toContain(">Freigeben<");
  });
  it("Einbindung in „Selbststarts“ und Speicherweg (Quelltext)", () => {
    const s = readFileSync(path.join(WURZEL, "src/ansichten/selbststarts.jsx"), "utf8");
    expect(s).toContain("<LohnfreigabeFreigaben />");
    const sp = readFileSync(path.join(WURZEL, "src/speicher.js"), "utf8");
    for (const w of ["/api/lohnfreigabe-wartend", "/api/lohnfreigabe-freigabeansicht", "/api/lohnfreigabe-betreiberfreigabe"]) expect(sp).toContain(w);
  });
});

/* ------------------------------------------------------------------------------------------------------------------------------
   W72 Nacharbeit (Opus-Review, Koordinator 04.12.2026): Frische wie Ansicht und Freigabe; unbrauchbares Widerrufbuch → 503 statt
   stiller leerer Liste; fremder Raum, Demo; Liste nach einem Neustart (Buch ungeladen) ohne vorherigen Aufruf von
   /api/lohnfreigabe-recht (Reihenfolge wie 13bc8bd5).
   ------------------------------------------------------------------------------------------------------------------------------ */
describe("W72 Nacharbeit: Liste der wartenden Vergaben", { timeout: 240000 }, () => {
  it("Frische: Anmeldung älter als zwanzig Minuten → 403 neu anmelden, ohne Daten", async () => {
    an();
    const raum = "w72-frisch";
    await wartendeVergabe(raum);
    const { t } = await betreiberMitFaktor(raum);
    vi.setSystemTime(new Date(Date.now() + 21 * 60000));
    const r = await liste(t);
    expect(r.status, r.roh).toBe(403);
    expect(r.neuAnmelden).toBe(true);
    expect(r.vergaben).toBeUndefined();
  });
  it("Demo-Sitzung des Betreibers: 403, ohne Daten", async () => {
    an();
    const raum = "w72-demo";
    await wartendeVergabe(raum);
    const demo = (await sitzungAnlegen({ bestand: raum, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
      einheit: null, konto: "pruef-betreiber-demo", zweifaktor: true, demo: true }, 3600000)).token;
    const r = await liste(demo);
    expect(r.status, r.roh).toBe(403);
    expect(r.vergaben).toBeUndefined();
  });
  it("fremder Raum: der Betreiber eines anderen Raums sieht die Vergabe nicht", async () => {
    an();
    const { kennung } = await wartendeVergabe("w72-raum-a");
    await schreiben("w72-raum-b", betrieb());
    const { t } = await betreiberMitFaktor("w72-raum-b");
    const r = await liste(t);
    expect(r.status, r.roh).toBe(200);
    expect(r.vergaben).toEqual([]);
    expect(r.roh).not.toContain(kennung);
  });
  it("nach einem Neustart (Buch ungeladen), ohne vorherigen Aufruf von /api/lohnfreigabe-recht: die Vergabe wartet weiter", async () => {
    an();
    const LZ = await import("../server/lib/lohnfreigabe-zugang.mjs");
    await LZ.widerrufbuchLaden();
    const gen = LZ.buchStand().generation;
    const kennung = `lf-${"7".repeat(24)}`;
    const m = betrieb();
    const p1 = m.personen.find((p) => p.id === "p1");
    p1.lohnfreigabe = { am: "2027-04-08T09:00:00.000Z", von: "l1", rolle: "planer", kennung, buch: gen,
      betreiberFreigabe: { status: "ausstehend", seit: "2027-04-08T09:00:00.000Z" } };
    await schreiben("w72-neustart", m);
    const { t } = await betreiberMitFaktor("w72-neustart");
    LZ.widerrufbuchVergessen();
    LP.widerrufeSetzen(null);
    const r = await liste(t);
    expect(r.status, r.roh).toBe(200);
    expect(r.vergaben.map((v) => [v.kennung, v.stand])).toEqual([[kennung, "wartet"]]);
  });
  it("Widerrufbuch nicht lesbar: 503 mit Code, keine stille leere Liste", async () => {
    an();
    const LZ = await import("../server/lib/lohnfreigabe-zugang.mjs");
    const raum = "w72-buchfehler";
    await wartendeVergabe(raum);
    const { t } = await betreiberMitFaktor(raum);
    const datei = path.join(zustand, "lohnfreigabe-widerruf.json");
    const vorher = readFileSync(datei, "utf8");
    try {
      writeFileSync(datei, "{ kaputt");
      LZ.widerrufbuchVergessen();
      const r = await liste(t);
      expect(r.status, r.roh).toBe(503);
      expect(r.code).toBe("EINZELRECHT_BUCH");
      expect(r.vergaben).toBeUndefined();
    } finally {
      writeFileSync(datei, vorher);
      LZ.widerrufbuchVergessen();
    }
  });
});

describe("W72 Nacharbeit: Oberfläche bei Fehlern der Liste", () => {
  it("Fehler beim Laden (503): Hinweis im vorhandenen Fehlermuster (role=alert), keine Liste", async () => {
    const { LohnfreigabeFreigaben } = await import("../src/ansichten/lohnfreigabe-freigaben.jsx");
    const html = renderToStaticMarkup(h(LohnfreigabeFreigaben, { vorgabe: { vergaben: [] },
      fehlerVorgabe: "Das Widerrufbuch ist gerade nicht prüfbar. Keine Liste — bitte später erneut laden." }));
    expect(html).toContain('role="alert"');
    expect(html).toContain("Das Widerrufbuch ist gerade nicht prüfbar.");
    expect(html).not.toContain("Keine wartende Vergabe");
  });
});
