/* ==========================================================================
   E7-W: HINTERLEGTE VERTRETUNG — ÜBER HTTP (/api/anmelden, /api/vertretung/*)

   docs/acc45/E7-W-EINE-LEITUNG-ENTWURF.md. Ende zu Ende mit dem echten Anmeldeweg (funktionen/daten.mjs) und den
   Wegen aus funktionen/vertretung.mjs:
     - Benennen (Leitung, frische Bestätigung) → Mail an die Vertragsadresse → Bestätigen ohne Sitzung → 72 h
     - der Code der Vertretung: nur Faktor einrichten und freigeben/ablehnen, NIE eine Sitzung, kein eigener Fall
     - Betrieb mit einer weiteren Leitung: Leitung + Vertretung, frühestens 24 h nach Eröffnung, nie schriftlich
     - Träger einzige Leitung: zwei Vertretungen
     - Widerspruch: die Vertretung zählt nie; ohne Vertragsadresse keine Benennung
     - Betreiber: kein Weg; Schalter aus (fehlt, „1", „TRUE"): Wege 404, Code unbekannt (403) wie vor E7-W
   Feste Uhr (vi.setSystemTime); Mail über einen abgefangenen Anbieteraufruf, kein Netz.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";

const WIRT = "127.0.0.1:3000";
const T0 = Date.UTC(2026, 10, 10, 9, 0, 15);
const RAUM = "e7w-probe";
const H = 60 * 60 * 1000;

let wurzel, laden, daten, vertretungWeg, B, K, CODES;
let nr = 0;
let jetzt = T0;
const uhr = (ms) => { jetzt = ms; vi.setSystemTime(ms); };
const weiter = (s = 30) => uhr(jetzt + s * 1000);
const totp = (b32) => hotp(base32Dekodieren(b32), schrittZu(jetzt));
const POST = [];
const kopf = (extra = {}) => ({ host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json",
  "x-forwarded-for": `10.71.${Math.floor(nr / 250) % 250}.${nr % 250}`, ...extra });
const lies = async (a) => { const roh = await a.text(); let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ } return { status: a.status, roh, ...d }; };

const anmelden = async (rumpf) => { nr += 1;
  return lies(await daten(new Request(`http://${WIRT}/api/anmelden`, { method: "POST", headers: kopf(), body: JSON.stringify(rumpf) }), {})); };
const weg = async (pfad, rumpf, token = null) => { nr += 1;
  return lies(await vertretungWeg(new Request(`http://${WIRT}${pfad}`, { method: "POST",
    headers: kopf(token ? { authorization: `Bearer ${token}` } : {}), body: JSON.stringify(rumpf) }))); };

const PN = (p) => `PN-${p}`;
const person = (id, rolle) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv",
  geburtstag: "1980-01-01", personalnummer: PN(id) });
const mandant = (id, personen, kontakt) => ({ id, name: `Haus ${id}`, status: "aktiv", ...(kontakt ? { kontakt } : {}),
  einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }], dienstarten: [], qualifikationen: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6 }, personen, abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {},
  anfragen: [], nachrichten: [], bestaetigungen: [] });

/** Zugänge: Name → { code, geheimnis } */
const Z = {};
async function einrichten(name) {
  const b = await anmelden({ zugangscode: Z[name].code, zweifaktorAktion: "beginnen" });
  expect(b.status, b.roh).toBe(200);
  const f = await anmelden({ zugangscode: Z[name].code, zweifaktorAktion: "bestaetigen", zweifaktor: totp(b.geheimnis) });
  expect(f.status, f.roh).toBe(200);
  Z[name].geheimnis = b.geheimnis;
}
async function sitzung(name) {
  weiter();
  const a = await anmelden({ zugangscode: Z[name].code, zweifaktor: totp(Z[name].geheimnis) });
  expect(a.status, a.roh).toBe(200);
  return a.token;
}
/** Benennen durch `leitungName`; die Mail an die Vertragsadresse wird abgefangen, das Token daraus gelesen. */
async function benennen(leitungName, vName) {
  const t = await sitzung(leitungName);
  weiter();
  const r = await weg("/api/vertretung/benennen", { bestaetigung: { zweifaktor: totp(Z[leitungName].geheimnis) } }, t);
  if (r.status !== 200) return r;
  Z[vName] = { code: r.zugangscode };
  await new Promise((x) => setTimeout(x, 20));
  const mail = POST.filter((p) => p.text.includes(r.id)).at(-1);
  Z[vName].bestaetigung = mail && /(B-[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{43})/.exec(mail.text)[1];
  Z[vName].an = mail && mail.to[0];
  Z[vName].id = r.id;
  return r;
}
const freigeben = (name, fall, traeger, extra = {}) => { weiter();
  return anmelden({ zugangscode: Z[name].code, zweifaktorAktion: "verlust-freigeben", zweifaktor: totp(Z[name].geheimnis),
    fall, verfahren: "persoenlich", personalnummer: PN(traeger), ...extra }); };

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  uhr(T0);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-e7w-http-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-e7w-http-0123456789abcdef";
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
  process.env.CENTRIC_KONTOWIEDERHERSTELLUNG = "1";
  process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG = "true";
  process.env.RESEND_API_KEY = "test-e7w";
  vi.stubGlobal("fetch", async (url, init) => {
    if (String(url).includes("resend")) POST.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ id: "m" }), { status: 200 });
  });
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const SCHUTZ = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(SCHUTZ.GRENZEN)) SCHUTZ.GRENZEN[art] = { ...SCHUTZ.GRENZEN[art], versuche: 100000 };
  SCHUTZ.WEITERE.anmelden = { ziel: { versuche: 100000, fenster: 300 }, gesamt: { versuche: 100000, fenster: 300 } };
  SCHUTZ.NOTGRENZEN.anmelden = { versuche: 100000, fenster: 300, gesamt: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  vertretungWeg = (await import("../server/funktionen/vertretung.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  CODES = await import("../server/lib/codes.mjs");
  await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [
    mandant("m1", [person("t1", "leitung"), person("l1", "leitung"), person("ma", "mitarbeiter")], "vertrag@m1.test"),
    mandant("m2", [person("t2", "leitung"), person("mb", "mitarbeiter")], "vertrag@m2.test"),
    mandant("m3", [person("t3", "leitung")], null),
    mandant("m4", [person("t4", "leitung"), person("l4a", "leitung"), person("l4b", "leitung"), person("p4", "planer")],
      "vertrag@m4.test"),
  ] }, { durch: "E7-W" });
  const zugang = async (name, rolle, personId, betrieb, mandantId, raum = RAUM) => {
    Z[name] = { code: `E7W-${name.padEnd(4, "X").slice(0, 4)}-${String(Object.keys(Z).length).padStart(4, "0")}` };
    await K.kontoSchreiben(laden(), CODES.ablageSchluessel(Z[name].code), { name: "Probe", bestand: raum, rolle,
      person: personId, betrieb, mandantId, angelegt: "2026-01-01T00:00:00.000Z" });
  };
  await zugang("T1", "leitung", "t1", 0, "m1");
  await zugang("L1", "leitung", "l1", 0, "m1");
  await zugang("T2", "leitung", "t2", 1, "m2");
  await zugang("T3", "leitung", "t3", 2, "m3");
  await zugang("T4", "leitung", "t4", 3, "m4");
  for (const n of ["T1", "L1", "T2", "T3", "T4"]) await einrichten(n);
}, 300000);
afterAll(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG;
  delete process.env.RESEND_API_KEY;
  await rm(wurzel, { recursive: true, force: true });
});

describe("E7-W über HTTP (Schalter an)", () => {
  it("Benennen: Code der Rolle freigabe, Bestätigung an die Vertragsadresse (nicht an die Leitung)", async () => {
    const r = await benennen("L1", "V1");
    expect(r.status, r.roh).toBe(200);
    expect(r.zugangscode).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(r.roh).not.toMatch(/B-[A-Za-z0-9_-]{16}\./);
    expect(Z.V1.an).toBe("vertrag@m1.test");
    expect(Z.V1.bestaetigung).toBeTruthy();
    const konto = await K.kontoLesen(laden(), CODES.ablageSchluessel(r.zugangscode));
    expect(konto).toMatchObject({ rolle: "freigabe", person: null, mandantId: "m1", vertretung: r.id });
    expect(await benennen("T2", "W1")).toMatchObject({ status: 200 });
    expect(await benennen("T2", "W2")).toMatchObject({ status: 200 });
    expect(await benennen("T2", "W3")).toMatchObject({ status: 409, vertretung: "hoechstzahl" });
    expect(await benennen("T3", "X1")).toMatchObject({ status: 409, vertretung: "keine-vertragsadresse" });
    /* Zweite Benennung für m1, der gleich widersprochen wird. */
    expect(await benennen("L1", "V2")).toMatchObject({ status: 200 });
  });

  it("Benennen ohne frische Bestätigung oder ohne Sitzung: nein", async () => {
    const t = await sitzung("L1");
    /* Eine Anmeldung mit Faktor gilt fünf Minuten als frische Bestätigung — danach nicht mehr. */
    weiter(6 * 60);
    expect(await weg("/api/vertretung/benennen", {}, t)).toMatchObject({ status: 403, bestaetigung: "zweifaktor" });
    expect((await weg("/api/vertretung/benennen", {})).status).toBe(401);
  });

  it("Bestätigen ohne Sitzung; falsch oder zweimal: 403; Widerspruch der Leitung trifft V2", async () => {
    for (const n of ["V1", "W1", "W2"]) {
      weiter();
      expect(await weg("/api/vertretung/bestaetigen", { bestaetigung: Z[n].bestaetigung })).toMatchObject({ status: 200, ok: true });
    }
    expect((await weg("/api/vertretung/bestaetigen", { bestaetigung: Z.V1.bestaetigung })).status).toBe(403);
    expect((await weg("/api/vertretung/bestaetigen", { bestaetigung: `${Z.V2.id}.${"A".repeat(43)}` })).status).toBe(403);
    const t = await sitzung("T1");
    expect(await weg("/api/vertretung/widersprechen", { id: Z.V2.id }, t)).toMatchObject({ status: 200, widersprochen: 1 });
    expect((await weg("/api/vertretung/bestaetigen", { bestaetigung: Z.V2.bestaetigung })).status).toBe(403);
  });

  it("der Code der Vertretung: Faktor einrichten ja, Sitzung nie, kein eigener Fall", async () => {
    for (const n of ["V1", "V2", "W1", "W2"]) await einrichten(n);
    weiter();
    const a = await anmelden({ zugangscode: Z.V1.code, zweifaktor: totp(Z.V1.geheimnis) });
    expect(a).toMatchObject({ status: 403, zweifaktor: "nur-freigabe" });
    expect(a.token).toBeUndefined();
    expect(await anmelden({ zugangscode: Z.V1.code })).toMatchObject({ status: 403 });
    expect(await anmelden({ zugangscode: Z.V1.code, zweifaktorAktion: "verlust-melden" })).toMatchObject({ status: 403 });
    expect(await anmelden({ zugangscode: Z.V1.code, zweifaktorAktion: "abschalten", zweifaktor: "123456" }))
      .toMatchObject({ status: 403 });
  });

  it("eine weitere Leitung: Leitung + Vertretung, frühestens 24 h nach Eröffnung, nie schriftlich", async () => {
    uhr(T0 + 73 * H);
    const m = await anmelden({ zugangscode: Z.T1.code, zweifaktorAktion: "verlust-melden" });
    expect(m).toMatchObject({ status: 200, vertretung: true });
    expect(Date.parse(m.gueltigBis)).toBe(jetzt + 48 * H);
    await new Promise((x) => setTimeout(x, 20));
    expect(POST.some((p) => p.to[0] === "vertrag@m1.test" && p.text.includes(m.fall))).toBe(true);
    expect(await freigeben("L1", m.fall, "t1", { verfahren: "schriftlich" })).toMatchObject({ status: 403, verlust: "verfahren" });
    expect(await freigeben("L1", m.fall, "t1")).toMatchObject({ status: 200, stand: "teilfreigegeben" });
    /* widersprochene Vertretung: zählt nie */
    expect(await freigeben("V2", m.fall, "t1")).toMatchObject({ status: 403, verlust: "nein" });
    uhr(T0 + 80 * H);
    expect(await freigeben("V1", m.fall, "t1")).toMatchObject({ status: 403, verlust: "wartefrist" });
    uhr(T0 + 97 * H + 60 * 1000);
    const r = await freigeben("V1", m.fall, "t1");
    expect(r).toMatchObject({ status: 200, stand: "freigegeben" });
    expect(r.freigabe).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const e = await anmelden({ zugangscode: Z.T1.code, zweifaktorAktion: "verlust-einloesen", freigabe: r.freigabe });
    expect(e).toMatchObject({ status: 200, ok: true });
  });

  it("Träger einzige Leitung: zwei Vertretungen; eine allein reicht nie", async () => {
    uhr(T0 + 100 * H);
    const m = await anmelden({ zugangscode: Z.T2.code, zweifaktorAktion: "verlust-melden" });
    expect(m).toMatchObject({ status: 200, vertretung: true });
    expect(await freigeben("W1", m.fall, "t2")).toMatchObject({ status: 200, stand: "teilfreigegeben" });
    uhr(T0 + 125 * H);
    expect(await freigeben("W1", m.fall, "t2")).toMatchObject({ status: 403 });
    expect(await freigeben("W2", m.fall, "t2")).toMatchObject({ status: 200, stand: "freigegeben" });
  });

  it("zwei weitere Leitungen: kein Vertretungsfall (24 h, ohne Vermerk), auch mit Schalter an", async () => {
    uhr(T0 + 130 * H);
    const m = await anmelden({ zugangscode: Z.T4.code, zweifaktorAktion: "verlust-melden" });
    expect(m.status, m.roh).toBe(200);
    expect(m.vertretung).toBeUndefined();
    expect(Date.parse(m.gueltigBis)).toBe(jetzt + 24 * H);
  });

  it("Betreiber: kein Weg zur Benennung", async () => {
    Z.BETR = { code: "E7W-BETR-9999" };
    await K.kontoSchreiben(laden(), CODES.ablageSchluessel(Z.BETR.code), { name: "Betrieb", bestand: "betreiber-e7w",
      rolle: "betreiber", person: null, betrieb: 0, mandantId: null, angelegt: "2026-01-01T00:00:00.000Z" });
    const a = await anmelden({ zugangscode: Z.BETR.code });
    expect(a.status, a.roh).toBe(200);
    expect((await weg("/api/vertretung/benennen", { bestaetigung: { zugangscode: Z.BETR.code } }, a.token)).status).toBe(403);
    expect((await weg("/api/vertretung/widersprechen", {}, a.token)).status).toBe(403);
  });
});

describe("E7-W Schalter aus — Verhalten wie vor E7-W", () => {
  for (const wert of [undefined, "1", "TRUE", "true "]) {
    it(`CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG=${JSON.stringify(wert)}: Wege 404, Code der Vertretung unbekannt`, async () => {
      if (wert === undefined) delete process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG;
      else process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG = wert;
      try {
        for (const p of ["/api/vertretung/benennen", "/api/vertretung/bestaetigen", "/api/vertretung/widersprechen"]) expect((await weg(p, {})).status).toBe(404);
        const a = await anmelden({ zugangscode: Z.W1.code, zweifaktorAktion: "verlust-freigeben" });
        expect(a.status).toBe(403);
        expect(a.fehler).toBe("Dieser Zugang ist nicht nutzbar.");
      } finally { process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG = "true"; }
    });
  }
  it("ohne den Verlustweg (CENTRIC_KONTOWIEDERHERSTELLUNG fehlt) ist auch die Vertretung aus", async () => {
    delete process.env.CENTRIC_KONTOWIEDERHERSTELLUNG;
    try {
      expect((await weg("/api/vertretung/benennen", {})).status).toBe(404);
      expect((await anmelden({ zugangscode: Z.W1.code })).fehler).toBe("Dieser Zugang ist nicht nutzbar.");
    } finally { process.env.CENTRIC_KONTOWIEDERHERSTELLUNG = "1"; }
  });
  it("ein gewöhnlicher Fall mit Schalter aus: 24 h, kein Vermerk „vertretung“", async () => {
    delete process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG;
    try {
      uhr(T0 + 200 * H);
      const m = await anmelden({ zugangscode: Z.T3.code, zweifaktorAktion: "verlust-melden" });
      expect(m.status, m.roh).toBe(200);
      expect(m.vertretung).toBeUndefined();
      expect(Date.parse(m.gueltigBis)).toBe(jetzt + 24 * H);
    } finally { process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG = "true"; }
  });
});

describe("E7-W Zählung der Leitungen (leitungenAusserTraeger)", () => {
  it("zählt Leitungen außer dem Träger, ohne anonymisierte; fremder oder unklarer Betrieb: NaN", async () => {
    const { leitungenAusserTraeger } = await import("../server/lib/kontowiederherstellung-zugang.mjs");
    const b = { mandanten: [{ id: "m1", personen: [person("t1", "leitung"), person("l1", "leitung"),
      { ...person("l2", "leitung"), anonym: true }, person("p1", "planer")] }] };
    expect(leitungenAusserTraeger(b, { mandantId: "m1", betrieb: 0, person: "t1" })).toBe(1);
    expect(leitungenAusserTraeger(b, { mandantId: "m1", betrieb: 0, person: "p1" })).toBe(2);
    expect(leitungenAusserTraeger(b, { mandantId: "mX", betrieb: 0, person: "t1" })).toBeNaN();
    expect(leitungenAusserTraeger(null, { mandantId: "m1", betrieb: 0, person: "t1" })).toBeNaN();
  });
});
