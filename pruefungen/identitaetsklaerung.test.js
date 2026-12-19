/* ==========================================================================
   IDENTITÄTSKLÄRUNG DER LEITUNGSPERSONEN (Entscheidung 12.12.2026 19:00 Nr. 6, Nachtrag: Variante A)

   Echte Bibliothek (identitaetsklaerung.mjs, einladungen.mjs) und echter Betreiberweg (daten.mjs), Wegwerfablage,
   erfundene Daten.
     1. Zweite Leitungsfreigabe zählt nur zwischen vom Betreiber geklärten Personen (auslösend und zustimmend);
        Klartext, was fehlt; zwei Einträge derselben Person mit zwei Nummern zählen nicht.
     2. Verfall: Name, neuer Zugang, Zurücknahme — nicht: Personalnummer ändern oder entfernen.
     3. Nicht setzbar oder übertragbar über Bestand (Rumpf, Rücksicherung, Import) oder Kopie eines Betriebs.
     4. Einpersonenbetrieb: Ausnahme bleibt, am Vorgang sichtbar.
     5. Betreiberweg: nur Betreiber mit Faktor, feste Auswahl, kein Freitext; Zugangsliste der Leitung zeigt den Stand.

   Aufruf: npx vitest run pruefungen/identitaetsklaerung.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.setConfig({ testTimeout: 60000, hookTimeout: 120000 });

const WIRT = "127.0.0.1:3000";
const PFEFFER = "pfeffer-identitaetsklaerung-0123456789abcdef";
let wurzel, zustand, laden, daten, B, K, ZF, BZ, IK, L, sitzungAnlegen;
let ms = Date.UTC(2026, 11, 12, 10, 0, 15);
const weiter = () => { ms += 30_000; vi.setSystemTime(new Date(ms)); };

const ROLLE = { p1: "planer" };
const person = (id, extra = {}) => ({ id, vorname: "Vera", nachname: `Muster-${id}`, rolle: ROLLE[id] || "leitung",
  bereich: "e1", status: "aktiv", personalnummer: `PN-${id}`, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const betrieb = (id, personen) => ({ id, name: `Haus ${id}`, status: "aktiv", einheiten: [{ id: "e1" }], standorte: [],
  dienstarten: [{ id: "F", name: "F" }], personen, abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [],
  dienstbuch: [], abwesenheiten: [] });

let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.81.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};

/** Code-Zugang mit eingerichtetem Faktor; liefert Schlüssel und Erzeuger frischer Codes. */
const zugang = async (raum, mandantId, id, extra = {}) => {
  nr += 1;
  const schl = `pruef-ik-${raum}-${id}-${nr}`;
  await K.kontoSchreiben(laden(), schl, { bestand: raum, rolle: ROLLE[id] || "leitung", person: id, betrieb: 0, mandantId,
    name: `V ${id}`, angelegt: "2026-01-01T00:00:00.000Z", ...extra });
  const fid = BZ.rollenZweifaktorId(schl);
  const geheim = Buffer.from(`g-${schl}`);
  await laden().setJSON(`zweifaktor:${fid}`, { stand: "aktiv", geheimnis: ZF.verschluesseln(geheim, fid), generation: 1,
    aktiviert: "2026-01-01T00:00:00.000Z" });
  return { schl, code: () => { weiter(); return ZF.hotp(geheim, ZF.schrittZu(ms)); } };
};
const bestandVon = async (raum) => (await B.bestandLesenStreng(laden(), raum, { merken: false })).bestand;
const schreiben = (raum, mandanten) => B.bestandSchreiben(laden(), raum, { version: 9, mandanten }, { durch: "Pruefung" });
const mVon = async (raum, id = "m1") => (await bestandVon(raum)).mandanten.find((x) => x.id === id);
const klaeren = async (raum, person, mandantId = "m1") => {
  const bestand = await bestandVon(raum);
  const r = await IK.klaerungBestaetigen(laden(), { raum, bestand, m: bestand.mandanten.find((x) => x.id === mandantId), person,
    art: "ausweis-video", von: "pruefung" });
  expect(r.ok, JSON.stringify(r)).toBe(true);
};
const stand = async (raum, person, mandantId = "m1") => {
  const bestand = await bestandVon(raum);
  return IK.klaerungStand(laden(), { raum, bestand, m: bestand.mandanten.find((x) => x.id === mandantId), person });
};
const sitzung = (raum, id, schl, mandantId = "m1") => ({ bestand: raum, rolle: "leitung", person: id, betrieb: 0, mandantId,
  konto: schl, name: `V ${id}` });
const einladen = async (raum, s, zweite) => L.einladungAusstellen(laden(), { sitzung: s, bestand: await bestandVon(raum),
  personId: "p1", zweiteLeitung: zweite, jetzt: () => ms });

const RAUM = "ik-vier-augen";
const Z = {};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-ik-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-ik-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  delete process.env.CENTRIC_ZUGANG_ZWEITE_LEITUNG;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(ms));
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  IK = await import("../server/lib/identitaetsklaerung.mjs");
  L = await import("../server/lib/einladungen.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  /* l2b: dieselbe Person wie l2, zweiter Eintrag mit anderer Personalnummer (die Nummern verraten es nicht). */
  await schreiben(RAUM, [betrieb("m1", [person("l1"), person("l2"), person("l2b", { vorname: "Anna", nachname: "Zweit" }),
    person("p1")])]);
  for (const id of ["l1", "l2", "l2b"]) Z[id] = await zugang(RAUM, "m1", id);
  /* p1 hatte einen Zugang mit Faktor, inzwischen gesperrt: ein neuer braucht die zweite Leitung. */
  Z.p1 = await zugang(RAUM, "m1", "p1", { gesperrt: true, gesperrtAm: "2026-06-01T00:00:00.000Z" });
});
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

describe("1. Zweite Leitung nur zwischen geklärten Personen", () => {
  it("ohne Klärung: Pflicht bleibt, Klartext nennt eigene und offene Klärungen, kein Code nötig", async () => {
    const r = await einladen(RAUM, sitzung(RAUM, "l1", Z.l1.schl));
    expect(r.ok).toBe(false);
    expect(r.status).toBe(403);
    expect(r.zweiteLeitung).toBe("klaerung");
    expect(r.fehler).toContain("Deine eigene Identität: Noch nicht vom Betreiber bestätigt");
    expect(r.fehler).toContain("Vera Muster-l2");
    expect(r.fehler).toContain("Personalnummern klären das nicht");
    /* Auch mit gültiger Zustimmung von l2: nein. */
    const z = await einladen(RAUM, sitzung(RAUM, "l1", Z.l1.schl), { zugangscode: "x", zweifaktor: Z.l2.code() });
    expect(z.ok).toBe(false);
  });

  it("nur die auslösende geklärt: weiterhin nein, offen sind die anderen Leitungen", async () => {
    await klaeren(RAUM, "l1");
    const r = await einladen(RAUM, sitzung(RAUM, "l1", Z.l1.schl));
    expect(r.status).toBe(403);
    expect(r.klaerung.eigene).toBeUndefined();
    expect(r.klaerung.offen.map((x) => x.name).sort()).toEqual(["Anna Zweit", "Vera Muster-l2"]);
  });

  it("beide geklärt: mit Code und frischem App-Code der zweiten Leitung entsteht die Einladung", async () => {
    await klaeren(RAUM, "l2");
    const schl = Z.l2.schl;
    /* Der Zugangscode im Rumpf: hier der Ablageschlüssel selbst, darum direkt über die Kontenablage gesucht. */
    const r = await zustimmungMitSchluessel(sitzung(RAUM, "l1", Z.l1.schl), schl, Z.l2.code());
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(r.zweiteLeitung).toBe(true);
  });

  it("zweiter Eintrag derselben Person (andere Nummer, ungeklärt) stimmt nicht wirksam zu", async () => {
    const r = await zustimmungMitSchluessel(sitzung(RAUM, "l1", Z.l1.schl), Z.l2b.schl, Z.l2b.code());
    expect(r.ok).toBe(false);
    expect(r.status).toBe(403);
    expect(r.fehler).toContain("nicht bestätigt");
  });

  it("ungeklärte auslösende Person: auch mit geklärter Zustimmung nein", async () => {
    const r = await zustimmungMitSchluessel(sitzung(RAUM, "l2b", Z.l2b.schl), Z.l2.schl, Z.l2.code());
    expect(r.ok).toBe(false);
    expect(r.fehler).toContain("Deine eigene Identität");
  });
});

/* Der Code-Zugang wird im Rumpf als Zugangscode gesucht (ablageSchluessel(code)). Hier legen die Prüfungen Konten unter
   frei gewählten Schlüsseln an; deshalb ein zweiter Code-Zugang, dessen Ablageschlüssel aus einem echten Code entsteht. */
let CODES;
const KLAR = {};
async function zustimmungMitSchluessel(s, schl, app) {
  if (!CODES) CODES = await import("../server/lib/codes.mjs");
  if (!KLAR[schl]) {
    const roh = await K.kontoLesenStreng(laden(), schl);
    const code = `IK${Object.keys(KLAR).length + 1}0-PRUE-0001`;
    const neu = CODES.ablageSchluessel(code);
    /* Umschlüsselung wie im Betrieb: Altkonto verweist auf das neue (dieselbe Klärung, ersetztDurch). */
    await K.kontoSchreiben(laden(), neu, { ...roh });
    await K.kontoSchreiben(laden(), schl, { ...roh, ersetztDurch: neu });
    const alt = await laden().get(`zweifaktor:${BZ.rollenZweifaktorId(schl)}`, { type: "json" });
    await laden().setJSON(`zweifaktor:${BZ.rollenZweifaktorId(neu)}`, { ...alt,
      geheimnis: ZF.verschluesseln(ZF.entschluesseln(alt.geheimnis, BZ.rollenZweifaktorId(schl)), BZ.rollenZweifaktorId(neu)) });
    KLAR[schl] = code;
  }
  return einladen(RAUM, s, { zugangscode: KLAR[schl], zweifaktor: app });
}

describe("2. Verfall und Bestand der Klärung", () => {
  it("Personalnummer ändern oder entfernen lässt die Klärung stehen", async () => {
    const b = await bestandVon(RAUM);
    const m = b.mandanten[0];
    m.personen = m.personen.map((p) => (p.id === "l2" ? { ...p, personalnummer: "PN-l2b" } : p.id === "l1" ? { ...p, personalnummer: "" } : p));
    await schreiben(RAUM, b.mandanten);
    expect((await stand(RAUM, "l2")).stand).toBe("geklaert");
    expect((await stand(RAUM, "l1")).stand).toBe("geklaert");
  });

  it("Name geändert: offen mit Grund", async () => {
    const b = await bestandVon(RAUM);
    b.mandanten[0].personen = b.mandanten[0].personen.map((p) => (p.id === "l2" ? { ...p, nachname: "Anders" } : p));
    await schreiben(RAUM, b.mandanten);
    expect(await stand(RAUM, "l2")).toEqual({ stand: "offen", grund: IK.GRUND.name });
    const r = await einladen(RAUM, sitzung(RAUM, "l1", Z.l1.schl));
    expect(r.zweiteLeitung).toBe("klaerung");
    expect(r.fehler).toContain("Name seit der Bestätigung geändert");
    await klaeren(RAUM, "l2");
    expect((await stand(RAUM, "l2")).stand).toBe("geklaert");
  });

  it("neuer Zugang der Person: offen (sonst stimmte die einladende Leitung unter fremdem Namen selbst zu)", async () => {
    await zugang(RAUM, "m1", "l2");
    expect(await stand(RAUM, "l2")).toEqual({ stand: "offen", grund: IK.GRUND.zugang });
    await klaeren(RAUM, "l2");
  });

  it("gesperrter Zugang lässt die Klärung stehen; Zurücknahme durch den Betreiber macht sie offen", async () => {
    const roh = await K.kontoLesenStreng(laden(), Z.l2.schl);
    await K.kontoSchreiben(laden(), Z.l2.schl, { ...roh, gesperrt: true });
    expect((await stand(RAUM, "l2")).stand).toBe("geklaert");
    await K.kontoSchreiben(laden(), Z.l2.schl, roh);
    const m = await mVon(RAUM);
    expect((await IK.klaerungZuruecknehmen(laden(), { raum: RAUM, m, person: "l2", von: "pruefung" })).ok).toBe(true);
    expect(await stand(RAUM, "l2")).toEqual({ stand: "offen", grund: IK.GRUND.zurueck });
    await klaeren(RAUM, "l2");
  });
});

describe("3. Nicht über Bestand, Rücksicherung, Import oder Kopie", () => {
  it("Felder am Personeneintrag oder Betrieb klären nichts", async () => {
    const b = await bestandVon(RAUM);
    b.mandanten[0].personen = b.mandanten[0].personen.map((p) => (p.id === "l2b"
      ? { ...p, identitaet: { stand: "geklaert" }, identitaetsklaerung: { stand: "bestaetigt", art: "ausweis-video" } } : p));
    b.mandanten[0].identitaetsklaerungen = { l2b: { stand: "bestaetigt" } };
    await schreiben(RAUM, b.mandanten);
    expect((await stand(RAUM, "l2b")).stand).toBe("offen");
  });

  it("eine Kopie des Betriebs (neue Kennung, auch im selben Raum) übernimmt keine Klärung", async () => {
    const b = await bestandVon(RAUM);
    const kopie = { ...structuredClone(b.mandanten[0]), id: "m9", name: "Kopie" };
    await schreiben(RAUM, [...b.mandanten, kopie]);
    await K.kontoSchreiben(laden(), "pruef-ik-kopie-l1", { bestand: RAUM, rolle: "leitung", person: "l1", betrieb: 1, mandantId: "m9",
      name: "V l1", angelegt: "2026-01-01T00:00:00.000Z" });
    expect((await stand(RAUM, "l1", "m9")).stand).toBe("offen");
    expect((await stand(RAUM, "l1", "m1")).stand).toBe("geklaert");
    await schreiben(RAUM, b.mandanten);
  });
});

describe("4. Einpersonenbetrieb", () => {
  it("ohne weitere Leitung bleibt die Ausnahme, auch ungeklärt; der Grund steht am Vorgang", async () => {
    const R = "ik-allein";
    await schreiben(R, [betrieb("m1", [person("l1"), person("p1")])]);
    const l1 = await zugang(R, "m1", "l1");
    await zugang(R, "m1", "p1", { gesperrt: true });
    const r = await L.einladungAusstellen(laden(), { sitzung: sitzung(R, "l1", l1.schl), bestand: await bestandVon(R),
      personId: "p1", jetzt: () => ms });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(r.ohneZweiteLeitung).toBe(true);
    expect(r.ohneZweiteLeitungGrund).toBe(L.GRUND_KEINE_WEITERE);
  });
});

describe("5. Betreiberweg und Zugangsliste", () => {
  const R = "ik-betreiber";
  let tB, codeB, tL;
  beforeAll(async () => {
    await schreiben(R, [betrieb("m1", [person("l1"), person("l2"), person("p1")])]);
    await zugang(R, "m1", "l1");
    await zugang(R, "m1", "l2");
    nr += 1;
    const schl = `pruef-ik-betreiber-${nr}`;
    await K.kontoSchreiben(laden(), schl, { bestand: R, rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
      name: "Betreiber", angelegt: "2026-01-01T00:00:00.000Z" });
    const id = BZ.betreiberZweifaktorId(schl);
    const ein = await ZF.zweifaktorBeginnen(laden(), id, { name: "Betreiber" });
    const geheim = ZF.base32Dekodieren(ein.geheimnis);
    await ZF.zweifaktorBestaetigen(laden(), id, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
    codeB = () => { weiter(); return ZF.hotp(geheim, ZF.schrittZu(ms)); };
    tB = (await sitzungAnlegen({ bestand: R, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
      einheit: null, konto: schl, zweifaktor: true }, 24 * 3600 * 1000)).token;
    const lk = await zugang(R, "m1", "l1");
    tL = (await sitzungAnlegen({ bestand: R, name: "V l1", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1",
      einheit: null, konto: lk.schl, zweifaktor: true }, 24 * 3600 * 1000)).token;
  });

  it("Leitung und Betreiber ohne Faktor: 403; ohne Sitzung 401", async () => {
    expect((await anfrage("/api/identitaetsklaerungen", { methode: "GET", token: tL })).status).toBe(403);
    expect((await anfrage("/api/identitaetsklaerung", { token: tL, rumpf: { mandantId: "m1", person: "l1", aktion: "bestaetigen",
      art: "ausweis-video", zweifaktor: "000000" } })).status).toBe(403);
    const tOhne = (await sitzungAnlegen({ bestand: R, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
      einheit: null, konto: "pruef-ik-ohne", zweifaktor: false }, 3600 * 1000)).token;
    expect((await anfrage("/api/identitaetsklaerungen", { methode: "GET", token: tOhne })).status).toBe(403);
    expect((await anfrage("/api/identitaetsklaerungen", { methode: "GET" })).status).toBe(401);
  });

  it("Liste zeigt offene Klärungen je Betrieb ohne Namen und Zugangskennungen; Namen erst nach Öffnen mit Code", async () => {
    const l = await anfrage("/api/identitaetsklaerungen", { methode: "GET", token: tB });
    expect(l.status, l.roh).toBe(200);
    expect(l.betriebe[0]).toEqual({ mandantId: "m1", betrieb: "Haus m1", offen: 2 });
    expect(l.roh).not.toContain("Vera");
    expect(Object.keys(l.arten)).toContain("ausweis-video");
    expect(l.roh).not.toContain("pruef-ik");
    expect([401, 403]).toContain((await anfrage("/api/identitaetsklaerung-oeffnen", { token: tB,
      rumpf: { mandantId: "m1", zweifaktor: "123456" } })).status);
    expect((await anfrage("/api/identitaetsklaerung-oeffnen", { token: tL, rumpf: { mandantId: "m1", zweifaktor: "123456" } })).status)
      .toBe(403);
    expect((await anfrage("/api/identitaetsklaerung-oeffnen", { token: tB, rumpf: { mandantId: "m1", person: "l1",
      zweifaktor: codeB() } })).status).toBe(400);
    const o = await anfrage("/api/identitaetsklaerung-oeffnen", { token: tB, rumpf: { mandantId: "m1", zweifaktor: codeB() } });
    expect(o.status, o.roh).toBe(200);
    expect(o.betrieb.leitungen.map((x) => x.stand)).toEqual(["offen", "offen"]);
    expect(o.roh).not.toContain("pruef-ik");
  });

  it("feste Auswahl, kein Freitext; Bestätigen und Zurücknehmen nur mit frischem Code", async () => {
    const senden = (rumpf) => anfrage("/api/identitaetsklaerung", { token: tB, rumpf: { mandantId: "m1", person: "l1", ...rumpf } });
    expect((await senden({ aktion: "bestaetigen", art: "frei", zweifaktor: codeB() })).status).toBe(400);
    expect((await senden({ aktion: "bestaetigen", art: "ausweis-video", ausweisnummer: "L01X", zweifaktor: codeB() })).status).toBe(400);
    expect([401, 403]).toContain((await senden({ aktion: "bestaetigen", art: "ausweis-video", zweifaktor: "123456" })).status);
    expect((await senden({ aktion: "bestaetigen", art: "ausweis-video", person: "p1", zweifaktor: codeB() })).status).toBe(404);
    const ok = await senden({ aktion: "bestaetigen", art: "ausweis-video", zweifaktor: codeB() });
    expect(ok.status, ok.roh).toBe(200);
    /* Die Antwort bringt die geöffnete Ansicht mit: kein zweites Öffnen mit weiterem Code. */
    const e = ok.betrieb.leitungen.find((x) => x.person === "l1");
    expect(e).toMatchObject({ stand: "geklaert", art: "ausweis-video" });
    expect(ok.betrieb.offen).toBe(1);
    expect((await anfrage("/api/identitaetsklaerungen", { methode: "GET", token: tB })).betriebe[0].offen).toBe(1);
    /* Gespeichert: nur Art, Datum, wer und Prüfwerte. */
    const { blobs } = await laden().list({ prefix: "identitaetsklaerung:" });
    for (const b of blobs) {
      const v = await laden().get(b.key, { type: "json" });
      for (const f of Object.keys(v)) expect(["v", "raum", "mandantId", "person", "stand", "art", "am", "von", "name", "zugaenge", "vorher"]).toContain(f);
      expect(JSON.stringify(v)).not.toContain("Muster");
    }
    const zurueck = await senden({ aktion: "zuruecknehmen", zweifaktor: codeB() });
    expect(zurueck.status, zurueck.roh).toBe(200);
    expect((await stand(R, "l1")).grund).toBe(IK.GRUND.zurueck);
    await senden({ aktion: "bestaetigen", art: "persoenlich-bekannt", zweifaktor: codeB() });
  });

  it("Zugangsliste der Leitung zeigt den Stand je Leitungsperson und die offenen Klärungen", async () => {
    const z = await L.zugangsliste(laden(), { sitzung: { bestand: R, rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" },
      bestand: await bestandVon(R), jetzt: () => ms });
    expect(z.ok).toBe(true);
    const k = Object.fromEntries(z.klaerungen.map((x) => [x.person.id, x]));
    expect(k.l1).toMatchObject({ stand: "geklaert", art: "persoenlich-bekannt" });
    expect(k.l2).toMatchObject({ stand: "offen", grund: IK.GRUND.nie });
    expect(z.zugaenge.find((x) => x.person && x.person.id === "l2").identitaet).toEqual({ stand: "offen", grund: IK.GRUND.nie });
  });
});

describe("6. Personalnummer ändern oder entfernen hebt die Zustimmungspflicht nicht auf", () => {
  const R = "ik-nummer";
  let l1, l2b;
  const ohneNummer = async (id, neu = "") => {
    const b = await bestandVon(R);
    b.mandanten[0].personen = b.mandanten[0].personen.map((p) => (p.id === id ? { ...p, personalnummer: neu } : p));
    await schreiben(R, b.mandanten);
  };
  const pflicht = async (personId = "p1") => {
    const r = await L.einladungAusstellen(laden(), { sitzung: sitzung(R, "l1", l1.schl), bestand: await bestandVon(R),
      personId, jetzt: () => ms });
    return r;
  };
  beforeAll(async () => {
    ROLLE.p1alt = "planer";
    /* p1alt: früherer Eintrag derselben Person (gleiche Nummer) mit gesperrtem Zugang mit Faktor; p1 hat noch keinen. */
    await schreiben(R, [betrieb("m1", [person("l1"), person("l2"), person("l1b", { personalnummer: "PN-l1" }),
      person("p1", { personalnummer: "PN-X" }), person("p1alt", { personalnummer: "PN-X" })])]);
    l1 = await zugang(R, "m1", "l1");
    await zugang(R, "m1", "l2");
    l2b = await zugang(R, "m1", "l1b");
    await zugang(R, "m1", "p1alt", { gesperrt: true });
    for (const id of ["l1", "l2", "l1b"]) await klaeren(R, id);
  });

  it("Ausgang: gleiche Nummer — p1 braucht die Zustimmung", async () => {
    const r = await pflicht();
    expect(r.ok).toBe(false);
    expect(r.zweiteLeitung).toBe("erforderlich");
  });

  it("Nummer bei der eingeladenen und der früheren Person entfernt bzw. geändert: Pflicht bleibt", async () => {
    await ohneNummer("p1");
    expect((await pflicht()).zweiteLeitung).toBe("erforderlich");
    await ohneNummer("p1alt", "PN-ANDERS");
    expect((await pflicht()).zweiteLeitung).toBe("erforderlich");
  });

  it("Person neu gespeichert bzw. importiert (ganzer Eintrag ersetzt, ohne Nummer): Pflicht bleibt", async () => {
    const b = await bestandVon(R);
    b.mandanten[0].personen = b.mandanten[0].personen.map((p) => (p.id === "p1"
      ? { id: "p1", vorname: "Vera", nachname: "Muster-p1", rolle: "planer", bereich: "e1", status: "aktiv",
        zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] } : p));
    await B.bestandSchreiben(laden(), R, { version: 9, mandanten: b.mandanten }, { durch: "Import" });
    expect((await pflicht()).zweiteLeitung).toBe("erforderlich");
  });

  it("zweiter Eintrag der handelnden Leitung: auch nach Entfernen der Nummer (und Klärung) keine Zustimmung", async () => {
    await ohneNummer("l1b");
    await klaeren(R, "l1b");
    const r = await L.einladungAusstellen(laden(), { sitzung: sitzung(R, "l1", l1.schl), bestand: await bestandVon(R),
      personId: "p1", zweiteLeitung: { zugangscode: "IRRELEVANT-0000", zweifaktor: l2b.code() }, jetzt: () => ms });
    expect(r.ok).toBe(false);
    /* l1b ist keine weitere Leitung; zählt auch nicht in der Klärungsliste der Kandidaten. */
    const p = await import("../server/lib/personenverknuepfung.mjs");
    expect([...(await p.verknuepfte(laden(), R, "m1", ["l1"]))].sort()).toEqual(["l1", "l1b"]);
  });

  it("Bestandsfall ab Auslieferung: ohne Vermerk hält die erste Prüfung den heutigen Stand fest", async () => {
    const R2 = "ik-bestandsfall";
    await schreiben(R2, [betrieb("m1", [person("l1"), person("l2"), person("p1", { personalnummer: "PN-Y" }),
      person("p1alt", { personalnummer: "PN-Y" })])]);
    const a = await zugang(R2, "m1", "l1");
    await zugang(R2, "m1", "l2");
    await zugang(R2, "m1", "p1alt", { gesperrt: true });
    for (const id of ["l1", "l2"]) await klaeren(R2, id);
    /* Wie vor der Auslieferung: kein Vermerk. */
    for (const b of (await laden().list({ prefix: "personenverknuepfung:" })).blobs) await laden().delete(b.key);
    const erst = await L.einladungAusstellen(laden(), { sitzung: sitzung(R2, "l1", a.schl), bestand: await bestandVon(R2),
      personId: "p1", jetzt: () => ms });
    expect(erst.zweiteLeitung).toBe("erforderlich");
    const b = await bestandVon(R2);
    b.mandanten[0].personen = b.mandanten[0].personen.map((p) => (p.id === "p1" ? { ...p, personalnummer: "" } : p));
    await schreiben(R2, b.mandanten);
    const dann = await L.einladungAusstellen(laden(), { sitzung: sitzung(R2, "l1", a.schl), bestand: await bestandVon(R2),
      personId: "p1", jetzt: () => ms });
    expect(dann.zweiteLeitung).toBe("erforderlich");
  });

  it("Bestandsfall ohne vorherige Prüfung: das Schreiben selbst hält den alten Stand fest", async () => {
    const R3 = "ik-bestandsfall-2";
    await schreiben(R3, [betrieb("m1", [person("l1"), person("l2"), person("p1", { personalnummer: "PN-Z" }),
      person("p1alt", { personalnummer: "PN-Z" })])]);
    const a = await zugang(R3, "m1", "l1");
    await zugang(R3, "m1", "l2");
    await zugang(R3, "m1", "p1alt", { gesperrt: true });
    for (const id of ["l1", "l2"]) await klaeren(R3, id);
    for (const b of (await laden().list({ prefix: "personenverknuepfung:" })).blobs) await laden().delete(b.key);
    const b = await bestandVon(R3);
    b.mandanten[0].personen = b.mandanten[0].personen.map((p) => (p.id === "p1" ? { ...p, personalnummer: "" } : p));
    await schreiben(R3, b.mandanten);
    const r = await L.einladungAusstellen(laden(), { sitzung: sitzung(R3, "l1", a.schl), bestand: await bestandVon(R3),
      personId: "p1", jetzt: () => ms });
    expect(r.zweiteLeitung).toBe("erforderlich");
  });
});


describe("7. Trennung verknüpfter Einträge durch den Betreiber; Platzhalternummern", () => {
  const R = "ik-trennung";
  let tB, codeB, tL, l1, l2, l2code;
  const nummerSetzen = async (id, neu) => {
    const b = await bestandVon(R);
    b.mandanten[0].personen = b.mandanten[0].personen.map((p) => (p.id === id ? { ...p, personalnummer: neu } : p));
    await schreiben(R, b.mandanten);
  };
  const versuch = async () => L.einladungAusstellen(laden(), { sitzung: sitzung(R, "l1", l1.schl), bestand: await bestandVon(R),
    personId: "p1", zweiteLeitung: { zugangscode: l2code, zweifaktor: l2.code() }, jetzt: () => ms });
  const senden = (rumpf) => anfrage("/api/personentrennung", { token: tB, rumpf: { mandantId: "m1", a: "l1", b: "l2", ...rumpf } });
  beforeAll(async () => {
    /* l1 und l2: verschiedene Personen, die einmal dieselbe (doppelt vergebene) Nummer trugen. */
    await schreiben(R, [betrieb("m1", [person("l1", { personalnummer: "DOPPELT" }), person("l2", { personalnummer: "DOPPELT" }),
      person("p1", { personalnummer: "PN-p1" }), person("p1alt", { personalnummer: "PN-p1" })])]);
    l1 = await zugang(R, "m1", "l1");
    l2 = await zugang(R, "m1", "l2");
    {
      /* Echter Code für l2 (Umschlüsselung wie im Betrieb, siehe zustimmungMitSchluessel). */
      const CODESm = await import("../server/lib/codes.mjs");
      const roh = await K.kontoLesenStreng(laden(), l2.schl);
      l2code = "IKT0-PRUE-0002";
      const neu = CODESm.ablageSchluessel(l2code);
      await K.kontoSchreiben(laden(), neu, { ...roh });
      await K.kontoSchreiben(laden(), l2.schl, { ...roh, ersetztDurch: neu });
      const alt = await laden().get(`zweifaktor:${BZ.rollenZweifaktorId(l2.schl)}`, { type: "json" });
      await laden().setJSON(`zweifaktor:${BZ.rollenZweifaktorId(neu)}`, { ...alt,
        geheimnis: ZF.verschluesseln(ZF.entschluesseln(alt.geheimnis, BZ.rollenZweifaktorId(l2.schl)), BZ.rollenZweifaktorId(neu)) });
    }
    await zugang(R, "m1", "p1alt", { gesperrt: true });
    await klaeren(R, "l1");
    await klaeren(R, "l2");
    await nummerSetzen("l2", "PN-l2");
    nr += 1;
    const schl = `pruef-ik-tbetreiber-${nr}`;
    await K.kontoSchreiben(laden(), schl, { bestand: R, rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
      name: "Betreiber", angelegt: "2026-01-01T00:00:00.000Z" });
    const id = BZ.betreiberZweifaktorId(schl);
    const ein = await ZF.zweifaktorBeginnen(laden(), id, { name: "Betreiber" });
    const geheim = ZF.base32Dekodieren(ein.geheimnis);
    await ZF.zweifaktorBestaetigen(laden(), id, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
    codeB = () => { weiter(); return ZF.hotp(geheim, ZF.schrittZu(ms)); };
    tB = (await sitzungAnlegen({ bestand: R, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
      einheit: null, konto: schl, zweifaktor: true }, 24 * 3600 * 1000)).token;
    tL = (await sitzungAnlegen({ bestand: R, name: "V l1", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1",
      einheit: null, konto: l1.schl, zweifaktor: true }, 24 * 3600 * 1000)).token;
  });

  it("ohne Trennung: festgehaltene Verknüpfung sperrt die Zustimmung trotz geänderter Nummer", async () => {
    /* l2 kann nicht zustimmen, hält die Pflicht aber — nie Einpersonenausnahme; Klartext mit den Auswegen. */
    const r = await versuch();
    expect(r.ok, JSON.stringify(r)).toBe(false);
    expect(r.zweiteLeitung).toBe("verknuepft");
    expect(r.fehler).toContain("Betreiber");
    expect(r.fehler).toContain("ausgeschieden");
    const ohne = await L.einladungAusstellen(laden(), { sitzung: sitzung(R, "l1", l1.schl), bestand: await bestandVon(R),
      personId: "p1", jetzt: () => ms });
    expect(ohne.ok).toBe(false);
    expect(ohne.zweiteLeitung).toBe("verknuepft");
  });

  it("niemand außer dem Betreiber mit Faktor und frischem Code; feste Auswahl; nur verknüpfte Paare", async () => {
    expect((await anfrage("/api/personentrennung", { token: tL, rumpf: { mandantId: "m1", a: "l1", b: "l2", aktion: "trennen",
      art: "ausweis-video", zweifaktor: "000000" } })).status).toBe(403);
    expect((await anfrage("/api/personentrennung", { rumpf: { mandantId: "m1", a: "l1", b: "l2", aktion: "trennen" } })).status).toBe(401);
    expect((await senden({ aktion: "trennen", art: "frei", zweifaktor: codeB() })).status).toBe(400);
    expect((await senden({ aktion: "trennen", art: "ausweis-video", grund: "x", zweifaktor: codeB() })).status).toBe(400);
    expect([401, 403]).toContain((await senden({ aktion: "trennen", art: "ausweis-video", zweifaktor: "123456" })).status);
    expect((await senden({ aktion: "trennen", art: "ausweis-video", b: "p1", zweifaktor: codeB() })).status).toBe(409);
    const l = await anfrage("/api/identitaetsklaerung-oeffnen", { token: tB, rumpf: { mandantId: "m1", zweifaktor: codeB() } });
    expect(l.betrieb.verknuepfungen).toEqual([expect.objectContaining({ a: "l1", b: "l2", stand: "verknuepft" })]);
    expect(l.roh).not.toContain("pruef-ik");
  });

  it("Trennung: Zustimmung zählt; gilt auch bei erneut gespeicherter gleicher Nummer; nur für das Paar", async () => {
    const t = await senden({ aktion: "trennen", art: "ausweis-vor-ort", zweifaktor: codeB() });
    expect(t.status, t.roh).toBe(200);
    expect(t.betrieb.verknuepfungen[0]).toMatchObject({ stand: "getrennt", art: "ausweis-vor-ort" });
    await nummerSetzen("l2", "DOPPELT");
    const r = await versuch();
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(r.zweiteLeitung).toBe(true);
    /* Die Verknüpfung p1/p1alt bleibt: Pflicht weiterhin erforderlich (eben erfüllt durch l2). */
    const p = await import("../server/lib/personenverknuepfung.mjs");
    expect([...(await p.verknuepfte(laden(), R, "m1", ["p1"]))].sort()).toEqual(["p1", "p1alt"]);
  });

  it("Verfall: neuer Zugang eines der beiden; Name geändert; Zurücknahme", async () => {
    const IKm = IK;
    const st = async () => IKm.trennungStand(laden(), { raum: R, bestand: await bestandVon(R), m: await mVon(R), a: "l1", b: "l2" });
    expect((await st()).stand).toBe("getrennt");
    const neu = await zugang(R, "m1", "l2");
    expect(await st()).toEqual({ stand: "verknuepft", grund: IKm.GRUND.zugang });
    await K.kontoSchreiben(laden(), neu.schl, null).catch(() => {});
    expect((await senden({ aktion: "trennen", art: "ausweis-video", zweifaktor: codeB() })).status).toBe(200);
    const b = await bestandVon(R);
    b.mandanten[0].personen = b.mandanten[0].personen.map((p) => (p.id === "l1" ? { ...p, nachname: "Anders" } : p));
    await schreiben(R, b.mandanten);
    expect(await st()).toEqual({ stand: "verknuepft", grund: IKm.GRUND.name });
    expect((await senden({ aktion: "trennen", art: "ausweis-video", zweifaktor: codeB() })).status).toBe(200);
    expect((await senden({ aktion: "zuruecknehmen", zweifaktor: codeB() })).status).toBe(200);
    expect(await st()).toEqual({ stand: "verknuepft", grund: IKm.GRUND.zurueck });
    expect((await senden({ aktion: "zuruecknehmen", zweifaktor: codeB() })).status).toBe(404);
  });

  it("Platzhalternummern (leer, Nullen, Striche) verknüpfen nicht", async () => {
    const R2 = "ik-platzhalter";
    await schreiben(R2, [betrieb("m1", [person("a", { personalnummer: "0000" }), person("b", { personalnummer: "0000" }),
      person("c", { personalnummer: " - " }), person("d", { personalnummer: "--" }), person("e", { personalnummer: "0" }),
      person("f", { personalnummer: "0" }), person("g", { personalnummer: "X1" }), person("h", { personalnummer: "X1" })])]);
    const p = await import("../server/lib/personenverknuepfung.mjs");
    for (const id of ["a", "c", "e"]) expect([...(await p.verknuepfte(laden(), R2, "m1", [id]))]).toEqual([id]);
    expect([...(await p.verknuepfte(laden(), R2, "m1", ["g"]))].sort()).toEqual(["g", "h"]);
  });
});

describe("8. Umgehung über Nummernänderungen: verknüpfte Leitung hält die Pflicht", () => {
  const ROH = (extra = {}) => [betrieb("m1", [person("l1", { personalnummer: "N-1" }), person("l2", { personalnummer: "N-2" }),
    person("p1", { personalnummer: "N-P" }), person("p1alt", { personalnummer: "N-P" }), ...(extra.mehr || [])])];
  const setze = async (R, id, neu) => {
    const b = await bestandVon(R);
    b.mandanten[0].personen = b.mandanten[0].personen.map((p) => (p.id === id ? { ...p, personalnummer: neu } : p));
    await schreiben(R, b.mandanten);
  };
  const aufbau = async (R) => {
    await schreiben(R, ROH());
    const a = await zugang(R, "m1", "l1");
    await zugang(R, "m1", "l2");
    await zugang(R, "m1", "p1alt", { gesperrt: true });
    return a;
  };
  const ohne = async (R, a) => L.einladungAusstellen(laden(), { sitzung: sitzung(R, "l1", a.schl), bestand: await bestandVon(R),
    personId: "p1", jetzt: () => ms });

  it("l1 verknüpft l2 mit sich (Nummer gleich, dann zurück, dann entfernt) — keine Einladung ohne Zustimmung", async () => {
    const R = "ik-umgehung-1";
    const a = await aufbau(R);
    expect((await ohne(R, a)).ok).toBe(false);
    await setze(R, "l2", "N-1");
    expect((await ohne(R, a)).zweiteLeitung).toBe("verknuepft");
    await setze(R, "l2", "N-2");
    expect((await ohne(R, a)).zweiteLeitung).toBe("verknuepft");
    await setze(R, "l2", "");
    await setze(R, "l1", "");
    const r = await ohne(R, a);
    expect(r.ok).toBe(false);
    expect(r.zweiteLeitung).toBe("verknuepft");
  });

  it("eingeladene Person mit l2 verknüpft (über Zwischenschritte) — ebenso keine Ausnahme", async () => {
    const R = "ik-umgehung-2";
    const a = await aufbau(R);
    await setze(R, "p1", "N-2");
    await setze(R, "p1", "N-P");
    const r = await ohne(R, a);
    expect(r.ok).toBe(false);
    expect(r.zweiteLeitung).toBe("verknuepft");
  });

  it("Ausweg: verknüpfter Doppeleintrag als ausgeschieden geführt — dann Einpersonenausnahme wie bisher", async () => {
    const R = "ik-umgehung-3";
    const a = await aufbau(R);
    await setze(R, "l2", "N-1");
    const b = await bestandVon(R);
    b.mandanten[0].personen = b.mandanten[0].personen.map((p) => (p.id === "l2" ? { ...p, status: "ausgeschieden",
      austritt: "2026-01-01", zugehoerigkeit: [{ ab: "2020-01-01", bis: "2026-01-01", einheitId: "e1" }] } : p));
    await schreiben(R, b.mandanten);
    const r = await ohne(R, a);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(r.ohneZweiteLeitung).toBe(true);
  });
});
