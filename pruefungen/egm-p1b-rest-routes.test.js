/* ==========================================================================
   EGM-P1b — Cold-Start-Preiscache auf den 3 verbliebenen Routen:
     1. server/funktionen/starten.mjs (POST /api/starten mit rumpf.preisversion)
     2. server/funktionen/zahlungsstatus.mjs (POST /api/zahlungsstatus aktion:"anlegen")
     3. server/funktionen/einrichtungszugriff.mjs (preisAuswirkungBerechnen + HTTP-Handler)

   Rein synthetische Testdaten, Wegwerfablage, echter Cold-Start per
   vi.resetModules() ohne direkten Aufruf von preisCacheAktualisieren().
   ========================================================================== */
// zeit-ok: Uhr fest (fake timers, nur Date).
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-12-06T09:00:00Z";
const PFEFFER = "pfeffer-egm-p1b-nur-zum-pruefen-0123456789";
const DYN_ID = "2027-07-01-egm-p1b";
const RAUM = "egm-p1b-raum";

import { mitEinw } from "./hilfen/einwilligung.mjs";
const ENV_KEYS = [
  "CENTRIC_DATEN",
  "CENTRIC_ZUSTAND",
  "CENTRIC_ABLAGE",
  "CENTRIC_PFEFFER",
  "CENTRIC_SELBSTSTART",
];
const umgebungAlt = {};
let wurzel, zustand, nr = 0;

async function kaltstart() {
  vi.resetModules();
  await import("./hilfen/anlage-offen.mjs");
  const ablage = await import("../server/lib/ablage.mjs");
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  }
  const P = await import("../server/lib/preise.mjs");
  const PV = await import("../server/lib/preisverwaltung.mjs");
  const B = await import("../server/lib/bestand.mjs");
  const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
  const { baueLeerenBetrieb } = await import("../server/lib/leerbetrieb.mjs");
  const { VERSION } = await import("../src/migration.js");
  const starten = (await import("../server/funktionen/starten.mjs")).default;
  const { zahlungsstatusBehandeln: zahlungsstatus } = await import("../server/funktionen/zahlungsstatus.mjs");
  const einrichtungszugriff = (await import("../server/funktionen/einrichtungszugriff.mjs")).default;
  const store = () => ablage.getStore({ name: "centric", consistency: "strong" });

  // Dynamische aktive Preisversion direkt in den Store schreiben (Cache bleibt kalt).
  const dynDaten = JSON.parse(JSON.stringify(P.preisversion(P.PREISVERSION_2027)));
  dynDaten.tarife = dynDaten.tarife.map((t) =>
    t.id === "basis" ? { ...t, grund: 99, grundCent: 9900 } : t
  );
  await store().setJSON(PV.PREISVERWALTUNG_VERSIONEN_KEY, {
    [DYN_ID]: { status: "aktiv", gueltigAb: "2027-07-01", daten: dynDaten },
  });
  await store().setJSON(PV.PREISVERWALTUNG_AKTIV_KEY, {
    versionId: DYN_ID, aktiviertAm: JETZT,
  });

  expect(P.aktivePreisversionId()).toBe(P.AKTUELLE_PREISVERSION);
  expect(P.preisversionBekannt(DYN_ID)).toBe(false);

  const reqBauen = (pfad, { methode = "POST", rumpf, token } = {}) => {
    nr += 1;
    const headers = {
      host: WIRT,
      origin: `http://${WIRT}`,
      "x-forwarded-for": `10.222.${Math.floor(nr / 250) % 250}.${nr % 250}`,
    };
    if (methode !== "GET") headers["content-type"] = "application/json";
    if (token) headers.authorization = `Bearer ${token}`;
    return new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }),
    });
  };

  return { P, PV, B, sitzungAnlegen, baueLeerenBetrieb, VERSION, starten, zahlungsstatus, einrichtungszugriff, store, reqBauen };
}

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date(JETZT), toFake: ["Date"] });
  for (const k of ENV_KEYS) umgebungAlt[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-egm-p1b-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-egm-p1b-z-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  process.env.CENTRIC_SELBSTSTART = "true";
});

afterEach(async () => {
  vi.useRealTimers();
  for (const k of ENV_KEYS) {
    if (umgebungAlt[k] === undefined) delete process.env[k];
    else process.env[k] = umgebungAlt[k];
  }
  await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

describe("EGM-P1b — Cold-Start-Preiscache in starten, zahlungsstatus und einrichtungszugriff", () => {
  it("POST /api/starten lädt den Preiscache und vergleicht gegen aktivePreisversionId()", async () => {
    const { P, starten, reqBauen } = await kaltstart();
    const resAlt = await starten(
      reqBauen("/starten", {
        rumpf: mitEinw({ name: "Synth Testbetrieb", branche: "pflege", land: "HE", preisversion: P.AKTUELLE_PREISVERSION }),
      }),
      {},
    );
    expect(resAlt.status).toBe(422);
    const bodyAlt = await resAlt.json();
    expect(bodyAlt.code).toBe(P.PREISVERSION_CODE);
    expect(bodyAlt.fehler).toContain(DYN_ID);

    // Dynamische aktive Version passiert die Preisversionsprüfung (kein PREISVERSION_CODE).
    const resDyn = await starten(
      reqBauen("/starten", {
        rumpf: mitEinw({ name: "Synth Testbetrieb", branche: "pflege", land: "HE", preisversion: DYN_ID }),
      }),
      {},
    );
    const bodyDyn = await resDyn.json();
    expect(bodyDyn.code).not.toBe(P.PREISVERSION_CODE);
  });

  it("POST /api/zahlungsstatus (anlegen) erkennt dynamische Preisversion nach Cold-Start", async () => {
    const { B, baueLeerenBetrieb, VERSION, sitzungAnlegen, zahlungsstatus, store, reqBauen } = await kaltstart();
    const g = baueLeerenBetrieb({ name: "BetreiberTest", branche: "pflege", email: "bt@example.invalid", land: "HE", raum: RAUM });
    g.version = VERSION;
    g.mandanten[0].personen.push({
      id: "bt1", vorname: "Synth", nachname: "Betreiber", rolle: "betreiber",
      email: "bt1@example.invalid", status: "aktiv",
    });
    await B.bestandSchreiben(store(), RAUM, g, { durch: "Pruefung" });
    const token = (await sitzungAnlegen({
      bestand: RAUM, name: "Synth Betreiber", rolle: "betreiber", person: "bt1", betrieb: 0,
      mandantId: g.mandanten[0].id, einheit: null, zweifaktor: true,
    }, 3600_000)).token;

    const rDyn = await zahlungsstatus(
      reqBauen("/api/zahlungsstatus", {
        token,
        rumpf: {
          aktion: "anlegen",
          rechnungsNummer: "TR-EGM-P1B-001",
          mandantId: g.mandanten[0].id,
          mandantName: "Synth Kunde",
          preisversion: DYN_ID,
          positionen: [{ bezeichnung: "Basis", betragEuro: 99 }],
        },
      }),
      { store: store(), betreiberFaktorFrischFn: async () => ({ aktiv: true }) },
    );
    expect([200, 201]).toContain(rDyn.status);
    const bodyDyn = await rDyn.json();
    expect(bodyDyn.rechnung.preisversion).toBe(DYN_ID);

    const rBad = await zahlungsstatus(
      reqBauen("/api/zahlungsstatus", {
        token,
        rumpf: {
          aktion: "anlegen",
          rechnungsNummer: "TR-EGM-P1B-002",
          mandantId: g.mandanten[0].id,
          mandantName: "Synth Kunde",
          preisversion: "2099-01-01-gibt-es-nicht",
          positionen: [{ bezeichnung: "Basis", betragEuro: 99 }],
        },
      }),
      { store: store(), betreiberFaktorFrischFn: async () => ({ aktiv: true }) },
    );
    expect(rBad.status).toBe(422);
    expect((await rBad.json()).fehler).toContain("Unbekannte Preisversion");
  });

  it("POST /api/einrichtungszugriff/anfrage lädt den Preiscache für dynamische Mandantenversion", async () => {
    const { B, baueLeerenBetrieb, VERSION, sitzungAnlegen, einrichtungszugriff, store, reqBauen } = await kaltstart();
    const g = baueLeerenBetrieb({ name: "EinrTest", branche: "pflege", email: "et@example.invalid", land: "HE", raum: RAUM });
    g.version = VERSION;
    g.mandanten[0].preisversion = DYN_ID;
    g.mandanten[0].tarif = "basis";
    g.mandanten[0].personen.push({
      id: "bt1", vorname: "Synth", nachname: "Betreiber", rolle: "betreiber",
      email: "bt1@example.invalid", status: "aktiv",
    });
    await B.bestandSchreiben(store(), RAUM, g, { durch: "Pruefung" });
    const K = await import("../server/lib/konten.mjs");
    const ZF = await import("../server/lib/zweifaktor.mjs");
    const BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
    const btSchluessel = "pruef-egm-p1b-bt";
    await K.kontoSchreiben(store(), btSchluessel, {
      bestand: RAUM, name: "Synth Betreiber", rolle: "betreiber", person: "bt1", betrieb: 0,
      mandantId: g.mandanten[0].id, angelegt: JETZT,
    });
    const btFid = BZ.betreiberZweifaktorId(btSchluessel);
    const btEin = await ZF.zweifaktorBeginnen(store(), btFid, { name: "Synth Betreiber" });
    const btGeheim = ZF.base32Dekodieren(btEin.geheimnis);
    const vorMs = Date.now() - 60_000;
    await ZF.zweifaktorBestaetigen(store(), btFid, ZF.hotp(btGeheim, ZF.schrittZu(vorMs)), vorMs);
    const btTotp = ZF.hotp(btGeheim, ZF.schrittZu(Date.now()));
    const token = (await sitzungAnlegen({
      bestand: RAUM, name: "Synth Betreiber", rolle: "betreiber", person: "bt1", betrieb: 0,
      mandantId: g.mandanten[0].id, einheit: null, konto: btSchluessel, zweifaktor: true,
    }, 3600_000)).token;

    const r = await einrichtungszugriff(
      reqBauen("/api/einrichtungszugriff/anfragen", {
        token,
        rumpf: {
          raum: RAUM,
          mandantId: g.mandanten[0].id,
          grund: "Synthetischer Preiscache-Test",
          umfang: "Personal",
          zweifaktor: btTotp,
        },
      }),
      { store: store() },
    );
    expect(r.status).toBe(201);
    const body = await r.json();
    const gespeichert = await store().get(`einrichtungszugriff:${body.vorgang.id}`, { type: "json" });
    expect(gespeichert?.preisVorschau?.version).toBe(DYN_ID);
    expect(gespeichert?.preisVorschau?.vorher?.gesamt).toBe(99);
    // Zweite Route (detail) lädt den Preiscache ebenfalls nach Invalidierung (Betreiber sieht bei !zugriffAktiv keine Rohdaten):
    const { preisCacheInvalidieren, preisversionBekannt } = await import("../server/lib/preise.mjs");
    preisCacheInvalidieren();
    expect(preisversionBekannt(DYN_ID)).toBe(false);
    const rDet = await einrichtungszugriff(
      reqBauen(`/api/einrichtungszugriff/detail?id=${encodeURIComponent(body.vorgang.id)}`, { methode: "GET", token }),
      { store: store() },
    );
    expect(rDet.status).toBe(200);
    expect(preisversionBekannt(DYN_ID)).toBe(true);
  });
});
