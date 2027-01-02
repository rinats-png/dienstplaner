/* ==========================================================================
   PERFORMANCE 2027 — Phase 1 Auftrag d:
   Alle 12 konkurrierenden Konflikt- & Integritätsszenarien (§ 16)

   Prüft echte Server-Handler & Bibliotheken auf Wegwerfablage (127.0.0.1,
   keine Produktion, keine Mocks für Nebenläufigkeit):
     1. Selbe Schicht (2× parallel PUT /api/bestand mit demselben ETag)
     2. Verschiedene Schichten (2× parallel Stempeln vs. 2× parallel PUT)
     3. Selber Monat (parallele Stempel im selben Monat ohne Verlust)
     4. Urlaub + Planänderung (2× parallel PUT mit demselben ETag)
     5. Tausch + Schichtänderung (2× parallel PUT mit demselben ETag)
     6. Veröffentlichen + Entwurf (2× parallel PUT mit demselben ETag)
     7. 2× Vertragsdaten (Hashkette + externer Anker gegen Rückrollen/Verlust)
     8. Import + Personalbearbeitung (2× parallel PUT mit demselben ETag)
     9. Widerruf Einrichtungszugriff während Betreiber-Aktion (0 Schreiben danach)
    10. Archivieren (planhistorieAendern) während Planung (getrennte Schlüssel + Sperre)
    11. Rabattablauf + Abrechnung (atomarer paralleler Verbrauch, 0 Doppelrabatt)
    12. Tarifwechsel + Rechnung (serialisierte Vormerkung, Klinik enthält Pflege 0,00 €)
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const HEUTE = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date()); // zeit-ok: echte Kalendertage nur für parallele API-Schreibkonflikte (ETag/Stempel/Freigabe), Preis- & Rabattprüfungen nutzen feste Stichtage
const MONAT = HEUTE.slice(0, 7);

let wurzel;
let zustand;
let store;
let datenHandler;
let ezHandler;
let rabatteHandler;
let tarifHandler;
let B;
let K;
let sitzungAnlegen;
let VS;
let VSA;
let PH;
let RAB;
let ZAHL;
let TR;
let ipNr = 0;

function nextIp() {
  ipNr += 1;
  return `10.207.${Math.floor(ipNr / 250) % 250}.${(ipNr % 250) + 1}`;
}

async function call(handler, pfad, { method = "GET", token = null, body = undefined, headers = {} } = {}) {
  const h = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": nextIp(),
    ...headers,
  };
  if (token) h.authorization = `Bearer ${token}`;
  if (body !== undefined) h["content-type"] = "application/json";
  const res = await handler(
    new Request(`http://${WIRT}${pfad}`, {
      method,
      headers: h,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }),
    {},
  );
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* nicht JSON */ }
  return { status: res.status, headers: res.headers, json, text };
}

function basisBestand(id = "m1", preisversion = "2026-12-11") {
  return {
    version: 9,
    mandanten: [{
      id,
      name: `Integrität ${id}`,
      branche: "pflege",
      tarif: "basis",
      preisversion,
      preisversionZustimmungen: [],
      pakete: ["klinik", "pflege"],
      standorte: [{ id: "s1", name: "Standort 1" }],
      einheiten: [{ id: "e1", name: "Station A", standortId: "s1" }],
      dienstarten: [
        { id: "F", name: "Früh", start: "06:00", ende: "14:00" },
        { id: "S", name: "Spät", start: "14:00", ende: "22:00" },
      ],
      personen: [
        { id: "l1", vorname: "Lena", nachname: "Leitung", rolle: "leitung", bereich: "e1", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "p1", vorname: "Max", nachname: "Muster", rolle: "mitarbeiter", bereich: "e1", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "p2", vorname: "Mia", nachname: "Muster", rolle: "mitarbeiter", bereich: "e1", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "p3", vorname: "Tom", nachname: "Tester", rolle: "mitarbeiter", bereich: "e1", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      ],
      abweichungen: {},
      abwesenheiten: [],
      anfragen: [],
      erfassung: {},
      einstempeln: {},
      freigaben: {},
    }],
  };
}

async function raumMitToken(raum, preisversion = "2026-12-11") {
  await B.bestandSchreiben(store, raum, basisBestand("m1", preisversion), { durch: "P2027-Setup" });
  const leitung = await sitzungAnlegen({ bestand: raum, name: "l1", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", einheit: null }, 3600_000);
  const planer = await sitzungAnlegen({ bestand: raum, name: "l1", rolle: "planer", person: "l1", betrieb: 0, mandantId: "m1", einheit: null }, 3600_000);
  const p1 = await sitzungAnlegen({ bestand: raum, name: "p1", rolle: "mitarbeiter", person: "p1", betrieb: 0, mandantId: "m1", einheit: null }, 3600_000);
  const p2 = await sitzungAnlegen({ bestand: raum, name: "p2", rolle: "mitarbeiter", person: "p2", betrieb: 0, mandantId: "m1", einheit: null }, 3600_000);
  const p3 = await sitzungAnlegen({ bestand: raum, name: "p3", rolle: "mitarbeiter", person: "p3", betrieb: 0, mandantId: "m1", einheit: null }, 3600_000);
  const ZF = await import("../server/lib/zweifaktor.mjs");
  const BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  const btSchluessel = `pruef-p2027-${raum}-bt`;
  await K.kontoSchreiben(store, btSchluessel, { bestand: raum, rolle: "betreiber", person: null, betrieb: 0, mandantId: null, name: "Betreiber", angelegt: "2026-01-01T00:00:00.000Z" });
  const btFid = BZ.betreiberZweifaktorId(btSchluessel);
  const btEin = await ZF.zweifaktorBeginnen(store, btFid, { name: "Betreiber" });
  const btGeheim = ZF.base32Dekodieren(btEin.geheimnis);
  const vorMs = Date.now() - 60_000;
  let btSchritt = ZF.schrittZu(vorMs);
  await ZF.zweifaktorBestaetigen(store, btFid, ZF.hotp(btGeheim, btSchritt), vorMs);
  const betreiberCode = () => {
    const minSchritt = ZF.schrittZu(Date.now()) - 1; // zeit-ok: monoton steigender TOTP-Schritt gegen 30s-Randtakt/Replay
    btSchritt = Math.max(btSchritt + 1, minSchritt);
    return ZF.hotp(btGeheim, btSchritt);
  };
  const betreiber = await sitzungAnlegen({ bestand: raum, name: "Betreiber", rolle: "betreiber", person: null, betrieb: null, mandantId: null, einheit: null, konto: btSchluessel, zweifaktor: true }, 3600_000);
  await K.kontoSchreiben(store, `k-${raum}-l1`, { bestand: raum, rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" });
  return { leitung: leitung.token, planer: planer.token, p1: p1.token, p2: p2.token, p3: p3.token, betreiber: betreiber.token, betreiberCode };
}

async function etagUndBestand(token) {
  const g = await call(datenHandler, "/api/bestand", { token });
  expect(g.status).toBe(200);
  return { etag: String(g.json.etag), bestand: g.json.bestand };
}

async function zweiPutKonflikt(token, mutA, mutB) {
  const { etag, bestand } = await etagUndBestand(token);
  const kopieA = structuredClone(bestand);
  const kopieB = structuredClone(bestand);
  mutA(kopieA.mandanten[0]);
  mutB(kopieB.mandanten[0]);
  const [a, b] = await Promise.all([
    call(datenHandler, "/api/bestand", { method: "PUT", token, headers: { "if-match": etag }, body: { bestand: kopieA, etag } }),
    call(datenHandler, "/api/bestand", { method: "PUT", token, headers: { "if-match": etag }, body: { bestand: kopieB, etag } }),
  ]);
  const stati = [a.status, b.status].sort((x, y) => x - y);
  expect(stati, `erwartet 1×200 + 1×409, erhalten ${a.status}/${b.status} (${a.text.slice(0, 120)} | ${b.text.slice(0, 120)})`).toEqual([200, 409]);
  return { gewinner: a.status === 200 ? "A" : "B", a, b };
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p2027-int-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-p2027-int-z-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "p2027-integritaet-test-pfeffer-0123456789abcdef";

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  datenHandler = (await import("../server/funktionen/daten.mjs")).default;
  ezHandler = (await import("../server/funktionen/einrichtungszugriff.mjs")).default;
  ({ rabatteBehandeln: rabatteHandler } = await import("../server/funktionen/rabatte.mjs"));
  tarifHandler = (await import("../server/funktionen/tarifwechsel.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  VS = await import("../server/lib/vertragsstatus.mjs");
  VSA = await import("../server/lib/vertragsstatus-ablage.mjs");
  PH = await import("../server/lib/planhistorie.mjs");
  RAB = await import("../server/funktionen/rabatte.mjs");
  ZAHL = await import("../server/funktionen/zahlungsstatus.mjs");
  TR = await import("../src/lib/testrechnung-html.js");
}, 60000);

afterAll(async () => {
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

describe("P2027 W7 — 12 konkurrierende Konflikt- & Integritätsszenarien (§ 16)", () => {
  it("1. Selbe Schicht: 2× parallel PUT liefert genau 1× 200 und 1× 409 (0 stilles Überschreiben)", async () => {
    const t = await raumMitToken("int-s1");
    const { gewinner } = await zweiPutKonflikt(
      t.leitung,
      (m) => { m.abweichungen[`p1|${HEUTE}`] = "F"; },
      (m) => { m.abweichungen[`p1|${HEUTE}`] = "S"; },
    );
    const saved = (await B.bestandLesenStreng(store, "int-s1")).bestand.mandanten[0];
    expect(saved.abweichungen[`p1|${HEUTE}`]).toBe(gewinner === "A" ? "F" : "S");
  });

  it("2. Verschiedene Schichten: paralleles Stempeln erhält beide Einträge; paralleles PUT mit altem ETag → 1×200/1×409", async () => {
    const t = await raumMitToken("int-s2");
    const [r1, r2] = await Promise.all([
      call(datenHandler, "/api/stempeln", { method: "POST", token: t.p1, body: { datum: HEUTE, art: "start" } }),
      call(datenHandler, "/api/stempeln", { method: "POST", token: t.p2, body: { datum: HEUTE, art: "start" } }),
    ]);
    expect([r1.status, r2.status]).toEqual([200, 200]);
    const m = (await B.bestandLesenStreng(store, "int-s2")).bestand.mandanten[0];
    expect(m.einstempeln[`p1|${HEUTE}`]).toBeTruthy();
    expect(m.einstempeln[`p2|${HEUTE}`]).toBeTruthy();

    await zweiPutKonflikt(
      t.leitung,
      (mm) => { mm.abweichungen[`p1|${HEUTE}`] = "F"; },
      (mm) => { mm.abweichungen[`p2|${HEUTE}`] = "S"; },
    );
  });

  it("3. Selber Monat: 3× parallele Stempel im selben Monat, 0 Verlust", async () => {
    const t = await raumMitToken("int-s3");
    const res = await Promise.all([
      call(datenHandler, "/api/stempeln", { method: "POST", token: t.p1, body: { datum: HEUTE, art: "start" } }),
      call(datenHandler, "/api/stempeln", { method: "POST", token: t.p2, body: { datum: HEUTE, art: "start" } }),
      call(datenHandler, "/api/stempeln", { method: "POST", token: t.p3, body: { datum: HEUTE, art: "start" } }),
    ]);
    expect(res.every((r) => r.status === 200)).toBe(true);
    const m = (await B.bestandLesenStreng(store, "int-s3")).bestand.mandanten[0];
    for (const id of ["p1", "p2", "p3"]) {
      expect(m.einstempeln[`${id}|${HEUTE}`], `${id} fehlt`).toBeTruthy();
    }
  });

  it("4. Urlaub + Planänderung: parallel mit selbem ETag → 1× 200, 1× 409", async () => {
    const t = await raumMitToken("int-s4");
    const { gewinner } = await zweiPutKonflikt(
      t.leitung,
      (m) => { m.abwesenheiten.push({ id: "abw-1", personId: "p1", art: "urlaub", von: HEUTE, bis: HEUTE, status: "genehmigt" }); },
      (m) => { m.abweichungen[`p1|${HEUTE}`] = "F"; },
    );
    const m = (await B.bestandLesenStreng(store, "int-s4")).bestand.mandanten[0];
    if (gewinner === "A") {
      expect(m.abwesenheiten.some((x) => x.id === "abw-1")).toBe(true);
      expect(m.abweichungen[`p1|${HEUTE}`]).toBeUndefined();
    } else {
      expect(m.abweichungen[`p1|${HEUTE}`]).toBe("F");
      expect(m.abwesenheiten.some((x) => x.id === "abw-1")).toBe(false);
    }
  });

  it("5. Tausch + Schichtänderung: parallel mit selbem ETag → kein Verlust (Scherben-Merge beide erhalten oder 1×200/1×409)", async () => {
    const t = await raumMitToken("int-s5");
    const { etag, bestand } = await etagUndBestand(t.leitung);
    const kopieA = structuredClone(bestand);
    const kopieB = structuredClone(bestand);
    kopieA.mandanten[0].anfragen = [...(kopieA.mandanten[0].anfragen || []), { id: "t-1", typ: "tausch", personId: "p1", partnerId: "p2", von: HEUTE, bis: HEUTE, status: "offen" }];
    kopieB.mandanten[0].abweichungen[`p1|${HEUTE}`] = "S";
    const [a, b] = await Promise.all([
      call(datenHandler, "/api/bestand", { method: "PUT", token: t.leitung, headers: { "if-match": etag }, body: { bestand: kopieA, etag } }),
      call(datenHandler, "/api/bestand", { method: "PUT", token: t.leitung, headers: { "if-match": etag }, body: { bestand: kopieB, etag } }),
    ]);
    const stati = [a.status, b.status].sort((x, y) => x - y);
    const m = (await B.bestandLesenStreng(store, "int-s5")).bestand.mandanten[0];
    if (stati[0] === 200 && stati[1] === 200) {
      expect(m.anfragen?.some((x) => x.id === "t-1")).toBe(true);
      expect(m.abweichungen[`p1|${HEUTE}`]).toBe("S");
    } else {
      expect(stati).toEqual([200, 409]);
      const hatT = Boolean(m.anfragen?.some((x) => x.id === "t-1"));
      const hatS = m.abweichungen[`p1|${HEUTE}`] === "S";
      expect(hatT !== hatS).toBe(true);
    }
  });

  it("6. Veröffentlichen + Entwurf: parallel mit selbem ETag → 1× 200, 1× 409", async () => {
    const t = await raumMitToken("int-s6");
    const { gewinner } = await zweiPutKonflikt(
      t.leitung,
      (m) => { m.freigaben[MONAT] = { stand: "veroeffentlicht", am: new Date().toISOString() }; }, // zeit-ok: Zeitstempel nur als Datenwert im PUT-Nutzlastobjekt
      (m) => { m.entwurfHinweis = "Entwurf B"; },
    );
    const m = (await B.bestandLesenStreng(store, "int-s6")).bestand.mandanten[0];
    expect(Boolean(m.freigaben[MONAT])).toBe(gewinner === "A");
  });

  it("7. 2× Vertragsdaten: Anker verhindert Rückrollen & paralleles stilles Überschreiben, Hashkette gültig", async () => {
    const ankerPfad = path.join(zustand, "s7-anker.json");
    const r0 = VS.vertragAnlegen({ raum: "int-s7", mandantId: "m1", durch: "betreiber-1", heute: "2026-11-30" });
    expect(r0.ok).toBe(true);
    const v0 = r0.vertrag;
    await VSA.vertragSchreiben(store, v0, { mitAnker: true, ankerPfad });

    const r1 = VS.statusWechseln(v0, { nach: "aktiv", durch: "betreiber-1", am: "2026-12-01", heute: "2026-12-02", vertragsbeginn: "2026-12-01" });
    expect(r1.ok).toBe(true);
    const v1 = r1.vertrag;
    await VSA.vertragSchreiben(store, v1, { mitAnker: true, ankerPfad });

    /* Versuch eines konkurrierenden alten Zweigs (ebenfalls auf Basis v0) muss vom Anker abgewiesen werden */
    const rAlt = VS.statusWechseln(v0, { nach: "aktiv", durch: "betreiber-2", am: "2026-12-02", heute: "2026-12-02", vertragsbeginn: "2026-12-02" });
    expect(rAlt.ok).toBe(true);
    await expect(VSA.vertragSchreiben(store, rAlt.vertrag, { mitAnker: true, ankerPfad })).rejects.toThrow();

    const gelesen = await VSA.vertragLesen(store, "int-s7", "m1", { mitAnker: true, ankerPfad });
    expect(gelesen.ok).toBe(true);
    expect(gelesen.verankert).toBe(true);
    expect(gelesen.vertrag.status).toBe("aktiv");
    expect(gelesen.vertrag.historie[gelesen.vertrag.historie.length - 1].durch).toBe("betreiber-1");
    expect(VS.vertragPruefen(gelesen.vertrag).ok).toBe(true);
  });

  it("8. Import + Personalbearbeitung: parallel mit selbem ETag → 1× 200, 1× 409 (0 verlorene Personen)", async () => {
    const t = await raumMitToken("int-s8");
    const { gewinner } = await zweiPutKonflikt(
      t.leitung,
      (m) => { m.personen.push({ id: "imp-1", vorname: "Eva", nachname: "Import", rolle: "mitarbeiter", bereich: "e1", status: "aktiv" }); },
      (m) => { m.personen.find((p) => p.id === "p1").nachname = "Bearbeitet"; },
    );
    const m = (await B.bestandLesenStreng(store, "int-s8")).bestand.mandanten[0];
    if (gewinner === "A") expect(m.personen.some((p) => p.id === "imp-1")).toBe(true);
    else expect(m.personen.find((p) => p.id === "p1").nachname).toBe("Bearbeitet");
    expect(m.personen.length).toBeGreaterThanOrEqual(4);
  });

  it("9. Widerruf Einrichtungszugriff während Aktion: sofort atomar 403, 0 Schreiben nach Widerruf", async () => {
    const t = await raumMitToken("int-s9");
    const anfrage = await call(ezHandler, "/api/einrichtungszugriff/anfragen", {
      method: "POST",
      token: t.betreiber,
      body: { raum: "int-s9", mandantId: "m1", grund: "Ersteinrichtung P2027", umfang: ["personal"], zweifaktor: t.betreiberCode() },
    });
    expect(anfrage.status).toBe(201);
    const id = anfrage.json.vorgang.id;

    const zust = await call(ezHandler, "/api/einrichtungszugriff/entscheiden", {
      method: "POST",
      token: t.leitung,
      body: { id, zustimmen: true },
    });
    expect(zust.status).toBe(200);

    /* Widerruf und paralleler Betreiber-Upload */
    const [wid, upload] = await Promise.all([
      call(ezHandler, "/api/einrichtungszugriff/widerrufen", { method: "POST", token: t.leitung, body: { id, grund: "Testwiderruf" } }),
      call(ezHandler, "/api/einrichtungszugriff/personal", {
        method: "POST",
        token: t.betreiber,
        body: { id, format: "csv", inhalt: "personalnummer;vorname;nachname;email;rolle\n9001;Neu;Nach;neu@test.example;mitarbeiter", zweifaktor: t.betreiberCode() },
      }),
    ]);
    expect(wid.status).toBe(200);
    expect([200, 403, 409]).toContain(upload.status);

    /* Nach Widerruf MUSS jeder weitere Betreiber-Schreibaufruf strikt 403 liefern */
    const danach = await call(ezHandler, "/api/einrichtungszugriff/personal", {
      method: "POST",
      token: t.betreiber,
      body: { id, format: "csv", inhalt: "personalnummer;vorname;nachname;email;rolle\n9002;Verboten;Test;v@test.example;mitarbeiter", zweifaktor: t.betreiberCode() },
    });
    expect(danach.status).toBe(403);
    const bestand = (await B.bestandLesenStreng(store, "int-s9")).bestand.mandanten[0];
    expect(bestand.personen.some((p) => p.personalnummer === "9002")).toBe(false);
  });

  it("10. Archivieren während Planung: getrennte Schlüssel unter Raumsperre, beide Stände konsistent", async () => {
    const t = await raumMitToken("int-s10");
    const [arch, plan] = await Promise.all([
      PH.planhistorieAendern(store, "int-s10", "m1", (vorher) => [
        ...vorher,
        { id: "arch-1", von: "2026-11-01", bis: "2026-11-30", angelegtAm: new Date().toISOString(), dienste: [["F", "Früh"]], personen: [{ personId: "p1", tage: [["2026-11-01", "F"]] }] }, // zeit-ok: Zeitstempel nur als Datenwert im Archiveintrag
      ]),
      call(datenHandler, "/api/stempeln", { method: "POST", token: t.p1, body: { datum: HEUTE, art: "start" } }),
    ]);
    expect(arch).toBe(true);
    expect(plan.status).toBe(200);
    const h = await PH.planhistorieLesen(store, "int-s10", "m1");
    expect(h.some((e) => e.id === "arch-1")).toBe(true);
    const m = (await B.bestandLesenStreng(store, "int-s10")).bestand.mandanten[0];
    expect(m.einstempeln[`p1|${HEUTE}`]).toBeTruthy();
  });

  it("11. Rabattablauf + Abrechnung: paralleler KI-Guthabenverbrauch atomar (nie < 0), 0 Doppelrabatt auf abgelaufenen Monat", async () => {
    const t = await raumMitToken("int-s11");
    const createRes = await rabatteHandler(new Request(`http://${WIRT}/api/rabatte`, {
      method: "POST",
      headers: { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": nextIp(), authorization: `Bearer ${t.betreiber}`, "content-type": "application/json" },
      body: JSON.stringify({
        mandantId: "m1",
        /* m1 liegt in allen int-s*-Räumen dieser Datei: ohne explizites raum wäre die Anlage mehrdeutig (409 MANDANT_MEHRDEUTIG, P0 Raumisolation). */
        raum: "int-s11",
        art: "kiGuthaben",
        kontingent: 100,
        begruendung: "P2027 Atomiktest",
        gueltigAb: "2026-12-01",
        gueltigBis: "2026-12-31",
        zweifaktor: t.betreiberCode(),
      }),
    }), { store, jetztIso: "2026-12-19T12:00:00.000Z" });
    expect(createRes.status).toBe(201);
    const kiId = (await createRes.json()).kondition.id;

    /* 5 parallele Abbuchungen à 30 Einheiten auf 100 -> exakt 3 OK (90 verbraucht, 10 Rest), 2× 409 */
    const erg = await Promise.all([1, 2, 3, 4, 5].map(() =>
      RAB.kiGuthabenVerbrauchen(store, { mandantId: "m1", konditionId: kiId, einheiten: 30, urheber: "p2027", jetztIso: "2026-12-19T12:00:00.000Z" }),
    ));
    expect(erg.filter((x) => x.ok).length).toBe(3);
    expect(erg.filter((x) => !x.ok && x.status === 409).length).toBe(2);
    const depot = await RAB.rabatteLesen(store);
    const k = depot.konditionen.find((x) => x.id === kiId);
    expect(k.verbraucht).toBe(90);
    expect(k.verbleibend).toBe(10);

    /* Abgelaufener Rabatt darf im Folgemonat 2027-01 nicht mehr angewendet werden */
    const posten = [{ text: "Grundtarif Basis", art: "grundtarif", betragEuro: 69 }];
    const folge = RAB.rabatteAufPostenAnwenden(
      posten,
      [{ id: "rk-exp", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "grundtarif", gueltigAb: "2026-12-01", gueltigBis: "2026-12-31" }],
      "2027-01",
    );
    expect(folge.rabattBetragEuro).toBe(0);
    expect(folge.endsummeEuro).toBe(69);
  });

  it("12. Tarifwechsel + Rechnung: parallele Vormerkungen serialisiert, Klinik enthält Pflege 0,00 € (0 Doppelabrechnung)", async () => {
    const t = await raumMitToken("int-s12", "2026-12-19");
    const [w1, w2] = await Promise.all([
      call(tarifHandler, "/api/tarifwechsel/vormerken", {
        method: "POST",
        token: t.leitung,
        body: { kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 }, stichtag: "2026-12-15" },
      }),
      call(tarifHandler, "/api/tarifwechsel/vormerken", {
        method: "POST",
        token: t.leitung,
        body: { kennzahlen: { aktiveMitarbeiter: 260, standorte: 1 }, stichtag: "2026-12-15" },
      }),
    ]);
    expect(w1.status).toBe(200);
    expect(w2.status).toBe(200);
    const st = await call(tarifHandler, "/api/tarifwechsel/status", { token: t.leitung });
    expect(st.status).toBe(200);
    expect(Array.isArray(st.json?.geplant)).toBe(true);
    expect(st.json.geplant.length, `w1=${JSON.stringify(w1.json)} w2=${JSON.stringify(w2.json)}`).toBe(1);
    expect(["pro", "enterprise"]).toContain(st.json.geplant[0].zielTarif);

    /* Klinik + Pflege in derselben Testrechnung -> Pflege 0,00 €, keine Doppelberechnung */
    const pos = TR.testrechnungPositionenNormalisieren([
      { text: "Enterprise", art: "grundtarif", betragEuro: 299 },
      { text: "Branchenpaket Klinik", art: "paket", paketId: "klinik", betragEuro: 129 },
      { text: "Branchenpaket Pflege", art: "paket", paketId: "pflege", betragEuro: 39 },
    ]);
    const pflege = pos.find((p) => p.paketId === "pflege");
    expect(pflege.betragEuro).toBe(0);
    expect(pflege.inklusiv).toBe(true);
    const summen = TR.testrechnungSummenBerechnen({ positionen: pos, rabattBetragEuro: 0, steuersatz: 19 });
    expect(summen.zwischensummeEuro).toBe(428);
    expect(ZAHL.statusUebergangErlaubt("storniert", "bezahlt")).toBe(false);
  });
});
