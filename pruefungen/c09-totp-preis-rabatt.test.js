/* ==========================================================================
   C09 + Rabatt-Schreibwege + Lohn-Standard — Fail-Closed TOTP (betreiberFaktorFrisch)

   Prüft echte Server-Handler (daten.mjs, rabatte.mjs) auf Wegwerfablage:
     - POST /api/preisversion (C09)
     - POST /api/lohnfreigabe-standard (klare Lücke in daten.mjs)
     - POST /api/rabatte
     - PATCH /api/rabatte
     - POST /api/rabatte/beenden
     - POST /api/rabatte/ablauf-pruefen
     - POST /api/rabatte/ki-verbrauch (Betreiber-Schreibpfad vs. eigener Mandant)
   Je Route: falsche Rolle, fehlendes zweifaktor-Flag (mit/ohne Pflicht),
   abgelaufene Sitzung (nicht frisch), fehlender eingerichteter TOTP-Faktor,
   fehlendes TOTP, abgelaufenes TOTP (Schritt - 2), falsches TOTP,
   frisches TOTP (Erfolg) und Replay-Sperre.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const RAUM = "c09-totp-raum";
const JETZT = "2026-12-20T10:00:00.000Z";
const PFEFFER = "pfeffer-c09-totp-nur-fuer-pruefung-0123456789";

let wurzel, zustand, store, daten, rabatteBehandeln, B, K, ZF, BZ, P, sitzungAnlegen, sitzungLesen, schutz;
let nr = 0;

function reqObj(pfad, { method = "POST", token = null, body = {} } = {}) {
  nr += 1;
  const headers = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.99.${Math.floor(nr / 250) % 250}.${(nr % 250) + 1}`,
  };
  if (token) headers.authorization = `Bearer ${token}`;
  if (method !== "GET") headers["content-type"] = "application/json";
  return new Request(`http://${WIRT}${pfad}`, {
    method,
    headers,
    ...(method === "GET" ? {} : { body: JSON.stringify(body) }),
  });
}

async function aufruf(handler, pfad, opts = {}) {
  const res = await handler(reqObj(pfad, opts), handler === rabatteBehandeln ? { store, jetztIso: JETZT } : {});
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, roh: text, ...json };
}

async function betreiberMitFaktor({ eingerichtet = true, zweifaktor = true, alterMs = 0 } = {}) {
  nr += 1;
  const konto = `pruef-c09-bt-${nr}`;
  await K.kontoSchreiben(store, konto, {
    bestand: RAUM, rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    name: "Betreiber-C09", angelegt: "2026-01-01T00:00:00.000Z",
  });
  let geheim = null;
  let letzter = 0;
  if (eingerichtet) {
    const fid = BZ.betreiberZweifaktorId(konto);
    const ein = await ZF.zweifaktorBeginnen(store, fid, { name: "Betreiber-C09" });
    geheim = ZF.base32Dekodieren(ein.geheimnis);
    const startMs = Date.now() - 120_000;
    letzter = ZF.schrittZu(startMs);
    await ZF.zweifaktorBestaetigen(store, fid, ZF.hotp(geheim, letzter), startMs);
  }
  const origNow = Date.now();
  if (alterMs > 0) vi.setSystemTime(new Date(origNow - alterMs));
  const token = (await sitzungAnlegen({
    bestand: RAUM, name: "Betreiber-C09", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    konto, zweifaktor,
  }, 24 * 3600 * 1000)).token;
  if (alterMs > 0) vi.setSystemTime(new Date(origNow));
  const freshCode = () => {
    const cur = ZF.schrittZu(Date.now());
    const next = Math.max(letzter + 1, cur);
    if (next > cur + 1) vi.setSystemTime(new Date(next * 30_000));
    letzter = next;
    return ZF.hotp(geheim, next);
  };
  const expiredCode = () => ZF.hotp(geheim, ZF.schrittZu(Date.now()) - 2);
  return { token, freshCode, expiredCode };
}

function grundBestand() {
  return {
    version: 9,
    mandanten: [{
      id: "m1",
      name: "C09 Testbetrieb (synthetisch)",
      status: "aktiv",
      tarif: "pro",
      pakete: [],
      einstellungen: { ruhezeit: 11 },
      einheiten: [{ id: "e1", name: "WB 1" }],
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
      personen: [
        { id: "l1", vorname: "Lena", nachname: "Leitung", rolle: "leitung", bereich: "ALLE", status: "aktiv", geburtstag: "1980-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "m1p", vorname: "Max", nachname: "Mitarbeiter", rolle: "mitarbeiter", bereich: "e1", status: "aktiv", geburtstag: "1985-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      ],
      abweichungen: {}, einstempeln: {}, erfassung: {}, anfragen: [], nachrichten: [], abwesenheiten: [],
    }],
  };
}

let leitungToken, mitarbeiterToken, rabattId, kiId;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-c09-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-c09-z-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = "2027-02";
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ rabatteBehandeln } = await import("../server/funktionen/rabatte.mjs"));
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  P = await import("../server/lib/preise.mjs");
  ({ sitzungAnlegen, sitzungLesen } = await import("../server/lib/sitzungen.mjs"));

  await B.bestandSchreiben(store, RAUM, grundBestand(), { durch: "C09-Test" });
  leitungToken = (await sitzungAnlegen({
    bestand: RAUM, name: "Lena Leitung", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1",
  }, 24 * 3600 * 1000)).token;
  mitarbeiterToken = (await sitzungAnlegen({
    bestand: RAUM, name: "Max Mitarbeiter", rolle: "mitarbeiter", person: "m1p", betrieb: 0, mandantId: "m1",
  }, 24 * 3600 * 1000)).token;
}, 120000);

afterEach(() => {
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
  vi.setSystemTime(new Date(JETZT));
});

afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB;
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

describe("C09: POST /api/preisversion und POST /api/lohnfreigabe-standard (fail-closed TOTP)", () => {
  it("POST /api/preisversion weist falsche Rolle, fehlendes Flag, veraltete Sitzung, fehlendes/abgelaufenes/falsches/wiederholtes TOTP ab", async () => {
    expect((await aufruf(daten, "/api/preisversion", { body: { mandantId: "m1", von: "Leitung" } })).status).toBe(401);
    expect((await aufruf(daten, "/api/preisversion", { token: leitungToken, body: { mandantId: "m1", von: "Leitung" } })).status).toBe(403);
    expect((await aufruf(daten, "/api/preisversion", { token: mitarbeiterToken, body: { mandantId: "m1", von: "Leitung" } })).status).toBe(403);

    const ohneFlag = await betreiberMitFaktor({ eingerichtet: true, zweifaktor: false });
    expect((await aufruf(daten, "/api/preisversion", { token: ohneFlag.token, body: { mandantId: "m1", von: "Leitung", zweifaktor: ohneFlag.freshCode() } })).status).toBe(403);

    process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = "1";
    const pflichtOhneFlag = await betreiberMitFaktor({ eingerichtet: true, zweifaktor: false });
    const rPflicht = await aufruf(daten, "/api/preisversion", { token: pflichtOhneFlag.token, body: { mandantId: "m1", von: "Leitung" } });
    expect(rPflicht.status).toBe(401);
    expect(await sitzungLesen(reqObj("/api/bestand", { method: "GET", token: pflichtOhneFlag.token }))).toBeNull();
    delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;

    const altSitzung = await betreiberMitFaktor({ eingerichtet: true, alterMs: 21 * 60 * 1000 });
    const rAlt = await aufruf(daten, "/api/preisversion", { token: altSitzung.token, body: { mandantId: "m1", von: "Leitung", zweifaktor: altSitzung.freshCode() } });
    expect(rAlt.status).toBe(403);
    expect(rAlt.neuAnmelden).toBe(true);

    const ohneFaktor = await betreiberMitFaktor({ eingerichtet: false, zweifaktor: true });
    const rOhneFaktor = await aufruf(daten, "/api/preisversion", { token: ohneFaktor.token, body: { mandantId: "m1", von: "Leitung" } });
    expect(rOhneFaktor.status).toBe(403);
    expect(rOhneFaktor.zweifaktor).toBe("einrichten");

    const bt = await betreiberMitFaktor();
    expect((await aufruf(daten, "/api/preisversion", { token: bt.token, body: { mandantId: "m1", von: "Leitung" } })).status).toBe(401);
    expect((await aufruf(daten, "/api/preisversion", { token: bt.token, body: { mandantId: "m1", von: "Leitung", zweifaktor: bt.expiredCode() } })).status).toBe(401);
    expect((await aufruf(daten, "/api/preisversion", { token: bt.token, body: { mandantId: "m1", von: "Leitung", zweifaktor: "000000" } })).status).toBe(401);
    expect((await B.bestandLesen(store, RAUM)).bestand.mandanten[0].preisversion).toBeUndefined();

    const code = bt.freshCode();
    const ok = await aufruf(daten, "/api/preisversion", { token: bt.token, body: { mandantId: "m1", von: "Leitung", zweifaktor: code } });
    expect(ok.status, ok.roh).toBe(200);
    expect(ok.preisversion).toBe(P.AKTUELLE_PREISVERSION);

    const replay = await aufruf(daten, "/api/preisversion", { token: bt.token, body: { mandantId: "m1", von: "Leitung", zweifaktor: code } });
    expect(replay.status).toBe(401);
  });

  it("POST /api/lohnfreigabe-standard erzwingt frisches TOTP fail-closed und lehnt Replay sowie abgelaufene Codes ab", async () => {
    const { quittungAusstellen } = await import("../server/lib/lohn-standard.mjs");
    const q = quittungAusstellen({ mandantId: "m1", raum: RAUM, ab: "2027-03", eingefuehrtAm: new Date().toISOString() });
    expect((await aufruf(daten, "/api/lohnfreigabe-standard", { token: leitungToken, body: { mandantId: "m1", wiederherstellen: q } })).status).toBe(403);
    const ohneFaktor = await betreiberMitFaktor({ eingerichtet: false, zweifaktor: true });
    expect((await aufruf(daten, "/api/lohnfreigabe-standard", { token: ohneFaktor.token, body: { mandantId: "m1", wiederherstellen: q } })).status).toBe(403);

    const bt = await betreiberMitFaktor();
    expect((await aufruf(daten, "/api/lohnfreigabe-standard", { token: bt.token, body: { mandantId: "m1", wiederherstellen: q } })).status).toBe(401);
    expect((await aufruf(daten, "/api/lohnfreigabe-standard", { token: bt.token, body: { mandantId: "m1", wiederherstellen: q, zweifaktor: bt.expiredCode() } })).status).toBe(401);
    expect((await B.bestandLesen(store, RAUM)).bestand.mandanten[0].einstellungen.lohnFreigabeStandard).toBeUndefined();

    const code1 = bt.freshCode();
    const kundenweg = await aufruf(daten, "/api/lohnfreigabe-standard", { token: bt.token, body: { mandantId: "m1", ab: "2027-03", zweifaktor: code1 } });
    expect([kundenweg.status, kundenweg.code]).toEqual([409, "STANDARD_KUNDENWEG"]);

    const ok = await aufruf(daten, "/api/lohnfreigabe-standard", { token: bt.token, body: { mandantId: "m1", wiederherstellen: q, bestaetigt: true, zweifaktor: code1 } });
    expect(ok.status, ok.roh).toBe(200);
    expect(ok.ereignis.aktion).toBe("eingefuehrt");

    const replay = await aufruf(daten, "/api/lohnfreigabe-standard", { token: bt.token, body: { mandantId: "m1", wiederherstellen: q, bestaetigt: true, zweifaktor: code1 } });
    expect(replay.status).toBe(401);

    const schon = await aufruf(daten, "/api/lohnfreigabe-standard", { token: bt.token, body: { mandantId: "m1", wiederherstellen: q, bestaetigt: true, zweifaktor: bt.freshCode() } });
    expect([schon.status, schon.code]).toEqual([409, "STANDARD_SCHON_EINGEFUEHRT"]);
  });
});

describe("Rabatte: alle Betreiber-Schreibrouten fail-closed mit frischem TOTP", () => {
  it("POST /api/rabatte (Anlage): Negativmatrix + frisches TOTP + Replay + kein zweifaktor-Feld im Datensatz", async () => {
    const body = {
      mandantId: "m1",
      art: "prozentnachlass",
      prozent: 10,
      anwendungsbereich: "grundtarif",
      gueltigAb: "2026-12-01",
      gueltigBis: "2027-01-03",
      begruendung: "C09 Rabatt",
    };
    expect((await aufruf(rabatteBehandeln, "/api/rabatte", { body })).status).toBe(401);
    expect((await aufruf(rabatteBehandeln, "/api/rabatte", { token: leitungToken, body })).status).toBe(403);
    expect((await aufruf(rabatteBehandeln, "/api/rabatte", { token: mitarbeiterToken, body })).status).toBe(403);

    const ohneFlag = await betreiberMitFaktor({ eingerichtet: true, zweifaktor: false });
    expect((await aufruf(rabatteBehandeln, "/api/rabatte", { token: ohneFlag.token, body: { ...body, zweifaktor: ohneFlag.freshCode() } })).status).toBe(403);

    process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = "1";
    const pflichtOhneFlag = await betreiberMitFaktor({ eingerichtet: true, zweifaktor: false });
    expect((await aufruf(rabatteBehandeln, "/api/rabatte", { token: pflichtOhneFlag.token, body })).status).toBe(401);
    expect(await sitzungLesen(reqObj("/api/bestand", { method: "GET", token: pflichtOhneFlag.token }))).toBeNull();
    delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;

    const altSitzung = await betreiberMitFaktor({ eingerichtet: true, alterMs: 21 * 60 * 1000 });
    expect((await aufruf(rabatteBehandeln, "/api/rabatte", { token: altSitzung.token, body: { ...body, zweifaktor: altSitzung.freshCode() } })).status).toBe(401);

    const ohneFaktor = await betreiberMitFaktor({ eingerichtet: false, zweifaktor: true });
    expect((await aufruf(rabatteBehandeln, "/api/rabatte", { token: ohneFaktor.token, body })).status).toBe(403);

    const bt = await betreiberMitFaktor();
    expect((await aufruf(rabatteBehandeln, "/api/rabatte", { token: bt.token, body })).status).toBe(401);
    expect((await aufruf(rabatteBehandeln, "/api/rabatte", { token: bt.token, body: { ...body, zweifaktor: bt.expiredCode() } })).status).toBe(401);
    expect((await aufruf(rabatteBehandeln, "/api/rabatte", { token: bt.token, body: { ...body, zweifaktor: "000000" } })).status).toBe(401);

    const code1 = bt.freshCode();
    const ok = await aufruf(rabatteBehandeln, "/api/rabatte", { token: bt.token, body: { ...body, zweifaktor: code1 } });
    expect(ok.status, ok.roh).toBe(201);
    expect(ok.kondition).not.toHaveProperty("zweifaktor");
    rabattId = ok.kondition.id;

    expect((await aufruf(rabatteBehandeln, "/api/rabatte", { token: bt.token, body: { ...body, zweifaktor: code1 } })).status).toBe(401);

    const ki = await aufruf(rabatteBehandeln, "/api/rabatte", {
      token: bt.token,
      body: { mandantId: "m1", art: "kiGuthaben", kontingent: 50, gueltigAb: "2026-12-01", gueltigBis: "2027-01-03", begruendung: "KI C09", zweifaktor: bt.freshCode() },
    });
    expect(ki.status, ki.roh).toBe(201);
    kiId = ki.kondition.id;
  });

  it("PATCH /api/rabatte, POST /api/rabatte/beenden, /ablauf-pruefen und /ki-verbrauch (Betreiber) erzwingen frisches TOTP; GET/vorschau & eigener KI-Verbrauch bleiben nutzbar", async () => {
    const bt = await betreiberMitFaktor();
    const ohneFaktor = await betreiberMitFaktor({ eingerichtet: false, zweifaktor: true });

    // PATCH /api/rabatte
    expect((await aufruf(rabatteBehandeln, "/api/rabatte", { method: "PATCH", token: leitungToken, body: { id: rabattId, prozent: 15 } })).status).toBe(403);
    expect((await aufruf(rabatteBehandeln, "/api/rabatte", { method: "PATCH", token: ohneFaktor.token, body: { id: rabattId, prozent: 15 } })).status).toBe(403);
    expect((await aufruf(rabatteBehandeln, "/api/rabatte", { method: "PATCH", token: bt.token, body: { id: rabattId, prozent: 15 } })).status).toBe(401);
    expect((await aufruf(rabatteBehandeln, "/api/rabatte", { method: "PATCH", token: bt.token, body: { id: rabattId, prozent: 15, zweifaktor: bt.expiredCode() } })).status).toBe(401);
    const patchCode = bt.freshCode();
    expect((await aufruf(rabatteBehandeln, "/api/rabatte", { method: "PATCH", token: bt.token, body: { id: rabattId, prozent: 15, zweifaktor: patchCode } })).status).toBe(200);
    expect((await aufruf(rabatteBehandeln, "/api/rabatte", { method: "PATCH", token: bt.token, body: { id: rabattId, prozent: 20, zweifaktor: patchCode } })).status).toBe(401);

    // POST /api/rabatte/ki-verbrauch (Betreiber: TOTP Pflicht; Leitung eigener Mandant: ohne Betreiber-TOTP erlaubt)
    expect((await aufruf(rabatteBehandeln, "/api/rabatte/ki-verbrauch", { token: ohneFaktor.token, body: { mandantId: "m1", konditionId: kiId, einheiten: 5 } })).status).toBe(403);
    expect((await aufruf(rabatteBehandeln, "/api/rabatte/ki-verbrauch", { token: bt.token, body: { mandantId: "m1", konditionId: kiId, einheiten: 5 } })).status).toBe(401);
    expect((await aufruf(rabatteBehandeln, "/api/rabatte/ki-verbrauch", { token: bt.token, body: { mandantId: "m1", konditionId: kiId, einheiten: 5, zweifaktor: bt.expiredCode() } })).status).toBe(401);
    expect((await aufruf(rabatteBehandeln, "/api/rabatte/ki-verbrauch", { token: bt.token, body: { mandantId: "m1", konditionId: kiId, einheiten: 5, zweifaktor: bt.freshCode() } })).status).toBe(200);
    expect((await aufruf(rabatteBehandeln, "/api/rabatte/ki-verbrauch", { token: leitungToken, body: { mandantId: "m1", konditionId: kiId, einheiten: 5 } })).status).toBe(200);

    // POST /api/rabatte/ablauf-pruefen
    expect((await aufruf(rabatteBehandeln, "/api/rabatte/ablauf-pruefen", { token: leitungToken, body: {} })).status).toBe(403);
    expect((await aufruf(rabatteBehandeln, "/api/rabatte/ablauf-pruefen", { token: ohneFaktor.token, body: {} })).status).toBe(403);
    expect((await aufruf(rabatteBehandeln, "/api/rabatte/ablauf-pruefen", { token: bt.token, body: {} })).status).toBe(401);
    expect((await aufruf(rabatteBehandeln, "/api/rabatte/ablauf-pruefen", { token: bt.token, body: { zweifaktor: bt.expiredCode() } })).status).toBe(401);
    expect((await aufruf(rabatteBehandeln, "/api/rabatte/ablauf-pruefen", { token: bt.token, body: { zweifaktor: bt.freshCode() } })).status).toBe(200);
    expect((await aufruf(rabatteBehandeln, "/api/rabatte/ablauf-pruefen", { token: bt.token, body: { zweifaktor: bt.freshCode(), jetztIso: "2027-01-15notadate" } })).status).toBe(422);
    expect((await aufruf(rabatteBehandeln, "/api/rabatte/ablauf-pruefen", { token: bt.token, body: { zweifaktor: bt.freshCode(), jetztIso: "2027-01-15" } })).status).toBe(200);

    // POST /api/rabatte/beenden
    expect((await aufruf(rabatteBehandeln, "/api/rabatte/beenden", { token: leitungToken, body: { id: rabattId } })).status).toBe(403);
    expect((await aufruf(rabatteBehandeln, "/api/rabatte/beenden", { token: ohneFaktor.token, body: { id: rabattId } })).status).toBe(403);
    expect((await aufruf(rabatteBehandeln, "/api/rabatte/beenden", { token: bt.token, body: { id: rabattId } })).status).toBe(401);
    expect((await aufruf(rabatteBehandeln, "/api/rabatte/beenden", { token: bt.token, body: { id: rabattId, zweifaktor: bt.expiredCode() } })).status).toBe(401);
    expect((await aufruf(rabatteBehandeln, "/api/rabatte/beenden", { token: bt.token, body: { id: rabattId, zweifaktor: bt.freshCode() } })).status).toBe(200);

    // Rein lesende Wege brauchen keinen frischen Einmalcode
    expect((await aufruf(rabatteBehandeln, "/api/rabatte", { method: "GET", token: bt.token })).status).toBe(200);
    expect((await aufruf(rabatteBehandeln, "/api/rabatte/vorschau", {
      token: bt.token,
      body: { mandantId: "m1", abrechnungsMonat: "2026-12", posten: [{ text: "Basis", art: "grundtarif", betragEuro: 69 }] },
    })).status).toBe(200);
  });
});
