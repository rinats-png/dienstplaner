/* ==========================================================================
   E7W-LISTE: POST /api/vertretung/liste — die Benennungen für die Leitung (lesend, dunkel)

   Über den echten Anmeldeweg. Geprüft: Stände; keine Codes, Personenkennungen, Rückrufwege; Rechte; Trennung zwischen
   Räumen und Betrieben; Zuordnung über die Betriebskennung (Umsortieren, Entfernen und Wiedereinfügen); Schalter aus.
   Nur Testdaten; die Uhr läuft nur vorwärts.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { abloesebuchWirksam } from "./hilfen/abloesebuch-wirksam.mjs";

const WIRT = "127.0.0.1:3000";
const T0 = Date.UTC(2026, 10, 10, 9, 0, 15);
const H = 60 * 60 * 1000;

let wurzel, laden, daten, vertretungWeg, B, K, CODES, V, abloesebuchProbe;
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

let codeNr = 0;
/** Ein Zugangscode im Raum; Antwort { code }. */
async function zugang(raum, rolle, personId, { betrieb = 0, mandantId = "m1", bestand = raum } = {}) {
  codeNr += 1;
  const z = { code: `E7W-Z${String(codeNr).padStart(3, "0")}-${String(codeNr).padStart(4, "0")}` };
  await K.kontoSchreiben(laden(), CODES.ablageSchluessel(z.code), { name: "Probe", bestand, rolle,
    person: personId, betrieb, mandantId, angelegt: "2026-01-01T00:00:00.000Z" });
  return z;
}
async function einrichten(z) {
  weiter();
  const b = await anmelden({ zugangscode: z.code, zweifaktorAktion: "beginnen" });
  expect(b.status, b.roh).toBe(200);
  const f = await anmelden({ zugangscode: z.code, zweifaktorAktion: "bestaetigen", zweifaktor: totp(b.geheimnis) });
  expect(f.status, f.roh).toBe(200);
  z.geheimnis = b.geheimnis;
}
async function sitzung(z) {
  weiter();
  const a = await anmelden({ zugangscode: z.code, zweifaktor: totp(z.geheimnis) });
  expect(a.status, a.roh).toBe(200);
  return a.token;
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  uhr(T0);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-e7w-liste-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-e7w-liste-0123456789abcdef";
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
  V = await import("../server/lib/kontowiederherstellung-vertretung.mjs");
  /* Z10 (W27, nach dem Zusammenführen in W46): Der Verlustweg öffnet nur mit wirksamem Ablösebuch — hier wie im Betrieb
     hergestellt (Vorbedingung, keine Assertion gelockert). */
  abloesebuchProbe = await abloesebuchWirksam({ laden, wurzel });
}, 300000);
afterAll(async () => {
  if (abloesebuchProbe) await abloesebuchProbe.aufraeumen();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG;
  delete process.env.RESEND_API_KEY;
  await rm(wurzel, { recursive: true, force: true });
});

const liste = async (z, token = null, rumpf = {}) => weg("/api/vertretung/liste", rumpf, token ?? await sitzung(z));
const schreiben = (raum, mandanten) => { weiter(); return B.bestandSchreiben(laden(), raum, { version: 9, mandanten }, { durch: "E7-W" }); };
const haus = (id) => mandant(id, [person("t", "leitung"), person("l1", "leitung"), person("ma", "mitarbeiter")]);

let raumNr = 0;
/** Ein Raum mit zwei Betrieben m1 und m2, je eine Leitung mit Faktor. */
async function raum2() {
  raumNr += 1;
  const raum = `e7w-liste-${raumNr}`;
  await schreiben(raum, [haus("m1"), haus("m2")]);
  const A = await zugang(raum, "leitung", "t", { betrieb: 0, mandantId: "m1" });
  const Z = await zugang(raum, "leitung", "t", { betrieb: 1, mandantId: "m2" });
  await einrichten(A);
  await einrichten(Z);
  return { raum, A, Z };
}
/** Eine Benennung über die Bibliothek, mit geeignetem Rückrufweg. */
async function benannt(raum, mandantId, betrieb, { von = "t" } = {}) {
  weiter();
  const w = await V.rueckrufwegHinterlegen(laden(), { raum, mandantId, betrieb, art: "telefon", bezug: "VERTRAG-LISTE",
    person: "vertragspartner-gf", von: "betreiber:b1", ms: jetzt - 9 * 24 * H });
  await V.rueckrufwegBestaetigen(laden(), { id: w.id, von: "leitung-extern", ms: jetzt - 8 * 24 * H });
  const b = await V.benennungAnlegen(laden(), { raum, mandantId, betrieb, kennung: `kennung-geheim-${w.id}`, von, ms: jetzt });
  expect(b.ok, JSON.stringify(b)).toBe(true);
  return { id: b.id, weg: w.id, ms: jetzt };
}
const ids = (r) => r.benennungen.map((b) => b.id);

describe("E7W-LISTE", () => {
  it("zeigt Kennung und Stand, ohne Code, Personenkennung und Rückrufweg", async () => {
    const { raum, A } = await raum2();
    const eins = await benannt(raum, "m1", 0);
    const zwei = await benannt(raum, "m1", 0, { von: "l1" });
    const r = await liste(A);
    expect(r.status, r.roh).toBe(200);
    expect(ids(r)).toEqual([zwei.id, eins.id]);
    expect(r.benennungen[1]).toEqual({ id: eins.id, stand: "wartet-auf-rueckruf", benannt: new Date(eins.ms).toISOString(),
      wirksamFruehestens: new Date(eins.ms + 72 * H).toISOString(), widersprochen: null, vonMir: true });
    expect(r.benennungen[0].vonMir).toBe(false);
    for (const geheim of ["kennung-geheim", eins.weg, "VERTRAG-LISTE", "vertragspartner-gf", "betreiber:", '"von"', '"l1"'])
      expect(r.roh).not.toContain(geheim);
  });

  it("Stände: Gegenzeichnung offen, Frist läuft, wirksam, widersprochen, Weg widerrufen, verfallen", async () => {
    const { raum, A } = await raum2();
    const a = await benannt(raum, "m1", 0);
    const b = await benannt(raum, "m1", 0);
    const stand = async (id) => (await liste(A)).benennungen.find((x) => x.id === id).stand;
    weiter();
    expect(await V.benennungRueckrufVormerken(laden(), { id: a.id, rueckrufweg: a.weg, von: "betreiber:b1", ms: jetzt }))
      .toMatchObject({ ok: true });
    expect(await stand(a.id)).toBe("wartet-auf-gegenzeichnung");
    weiter();
    expect(await V.benennungGegenzeichnen(laden(), { id: a.id, von: "l1", ms: jetzt })).toMatchObject({ ok: true });
    expect(await stand(a.id)).toBe("wartet-auf-frist");
    uhr(jetzt + 73 * H);
    expect(await stand(a.id)).toBe("wirksam");
    expect(await stand(b.id)).toBe("verfallen");
    await V.rueckrufwegWiderrufen(laden(), { id: a.weg, von: "betreiber:b1", ms: jetzt });
    expect(await stand(a.id)).toBe("ungueltig");
    const t = await sitzung(A);
    expect(await weg("/api/vertretung/widersprechen", { id: a.id }, t)).toMatchObject({ status: 200, widersprochen: 1 });
    expect(await stand(a.id)).toBe("widersprochen");
  });

  it("Mandantentrennung: nie ein anderer Betrieb oder Raum, auch nicht über Angaben im Rumpf", async () => {
    const x = await raum2();
    const y = await raum2();
    const m1 = await benannt(x.raum, "m1", 0);
    const m2 = await benannt(x.raum, "m2", 1);
    const fremd = await benannt(y.raum, "m1", 0);
    const rumpf = { bestand: y.raum, mandantId: "m2", betrieb: 1, id: fremd.id };
    expect(ids(await liste(x.A, null, rumpf))).toEqual([m1.id]);
    expect(ids(await liste(x.Z))).toEqual([m2.id]);
    expect(ids(await liste(y.A))).toEqual([fremd.id]);
    expect(ids(await liste(y.Z))).toEqual([]);
  });

  it("Zuordnung nach der Betriebskennung, nicht nach der Stelle (Umsortieren)", async () => {
    const { raum, A, Z } = await raum2();
    const m1 = await benannt(raum, "m1", 0);
    const m2 = await benannt(raum, "m2", 1);
    await schreiben(raum, [haus("m2"), haus("m1")]);
    expect(ids(await liste(A))).toEqual([m1.id]);
    expect(ids(await liste(Z))).toEqual([m2.id]);
  });

  it("entfernt und wieder eingefügt: ein neuer Zugang erbt keine alte Benennung", async () => {
    const { raum } = await raum2();
    await benannt(raum, "m2", 1);
    await schreiben(raum, [haus("m1")]);
    await schreiben(raum, [haus("m1"), haus("m2")]);
    weiter();
    const neu = await zugang(raum, "leitung", "t", { betrieb: 1, mandantId: "m2" });
    await K.kontoAendern(laden(), CODES.ablageSchluessel(neu.code), (alt) => ({ ...alt, angelegt: new Date(jetzt).toISOString() }));
    await einrichten(neu);
    const r = await liste(neu);
    expect(r.status, r.roh).toBe(200);
    expect(r.benennungen).toEqual([]);
    /* W246: auch der Rückrufweg muss nach dem Wiedereinfügen entstanden sein (benannt() legt ihn 9 Tage zurück an). */
    uhr(jetzt + 10 * 24 * H);
    const nachher = await benannt(raum, "m2", 1);
    expect(ids(await liste(neu))).toEqual([nachher.id]);
  });

  it("nur die Leitung: ohne Sitzung 401, Planung, Beschäftigte und Betreiber 403; nur POST", async () => {
    const { raum } = await raum2();
    await benannt(raum, "m1", 0);
    expect(await weg("/api/vertretung/liste", {})).toMatchObject({ status: 401 });
    for (const [rolle, p] of [["planer", "ma"], ["mitarbeiter", "ma"], ["betreiber", null]]) {
      const z = await zugang(rolle === "betreiber" ? "betreiber-liste" : raum, rolle, p,
        rolle === "betreiber" ? { mandantId: null } : {});
      weiter();
      const a = await anmelden({ zugangscode: z.code });
      expect(a.status, a.roh).toBe(200);
      const r = await weg("/api/vertretung/liste", {}, a.token);
      expect(r.status, `${rolle}: ${r.roh}`).toBe(403);
      expect(r.benennungen).toBeUndefined();
    }
    const get = await vertretungWeg(new Request(`http://${WIRT}/api/vertretung/liste`, { headers: kopf() }));
    expect(get.status).toBe(405);
  });

  for (const wert of [undefined, "1", "TRUE"]) {
    it(`Schalter ${JSON.stringify(wert)}: 404`, async () => {
      const { A } = await raum2();
      const t = await sitzung(A);
      if (wert === undefined) delete process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG;
      else process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG = wert;
      try {
        expect(await weg("/api/vertretung/liste", {}, t)).toMatchObject({ status: 404, fehler: "Unbekannter Weg." });
      } finally { process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG = "true"; }
    });
  }

  /* Oberfläche (pruefungen/e7w-liste-ui.test.js): Die Karte erscheint nur mit diesem Kennzeichen, nie ohne Schalter. */
  it("Kennzeichen vertretungListe in GET /api/zugaenge-gemeinsam nur mit Schalter (genau `true`)", async () => {
    const { A } = await raum2();
    const t = await sitzung(A);
    const lesen = async () => { nr += 1; return lies(await daten(new Request(`http://${WIRT}/api/zugaenge-gemeinsam`,
      { headers: kopf({ authorization: `Bearer ${t}` }) }), {})); };
    const an = await lesen();
    expect(an.status, an.roh).toBe(200);
    expect(an.vertretungListe).toBe(true);
    expect(an.roh).not.toContain("benennungen");
    for (const wert of [undefined, "1", "TRUE"]) {
      if (wert === undefined) delete process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG;
      else process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG = wert;
      try {
        const aus = await lesen();
        expect(aus.status, aus.roh).toBe(200);
        expect(aus.vertretungListe).toBeUndefined();
      } finally { process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG = "true"; }
    }
  });
});
