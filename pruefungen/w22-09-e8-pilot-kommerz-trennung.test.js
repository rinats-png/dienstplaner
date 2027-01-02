/* ==========================================================================
   W22-09 — E8 Option 8A: Freier Pilotbetrieb vs. Kommerz-/Rechtssperren

   Prüft:
     1. Alle 13 harten Quelltext-Sperren bleiben geschlossen (false / null).
     2. /einrichten/umgebung trennt Registrierung (inkl. Demo-Stand) sauber
        vom Selbststart (/starten), sodass ein aktiver Demo-Stand einen weiter
        geschlossenen Selbststart (FREIGEGEBENER_STAND=null) niemals verdeckt.
     3. Track B laufFn (vorschau/test/einzelkunde) klammert flache Pilotverträge
        (istPilot: true) und bereits gekündigte Verträge (gekuendigtZum <= Monat)
        fail-closed aus — reguläre aktive Nicht-Pilot-Verträge laufen im Testlauf
        weiter; modus: "produktiv" bleibt 403 LIVE_GESPERRT.
     4. src/ansichten/pakete.jsx dokumentiert die D-07-Pilotkostenfreiheit ab
        Preisversion 2026-12-21, ohne den historischen Altversions-Wortlaut zu brechen.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { LIVE_ZAHLUNG_FREIGEGEBEN, BUCHUNG_AKTIV } from "../server/lib/zahlungsadapter.mjs";
import { SEPA_AUTO_EINZUG_ERLAUBT } from "../server/lib/sepa-mandat.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { SELBSTSTART_BUCHT_PAKET } from "../server/lib/paketstand.mjs";
import { FREIGEGEBENE_UNTERLAGEN } from "../server/lib/vertragsannahme.mjs";
import { FREIGEGEBENER_STAND, freigegebenerStand, standFuerPruefungen } from "../server/lib/einwilligung.mjs";
import { LOESCHWIRKUNG_FREIGEGEBEN, REGELREGISTER_WIRKSAM } from "../server/lib/regelregister.mjs";
import { ALTPLAN_UPLOAD_AN } from "../server/funktionen/altplan-upload.mjs";
import {
  abrechnungBehandeln,
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN,
  AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN,
  AUTO_MAHNUNG_LIVE_FREIGEGEBEN,
} from "../server/funktionen/abrechnung.mjs";
import { AKTUELLE_PREISVERSION } from "../server/lib/preise.mjs";
import {
  vertragStandAm,
  vertragsAenderungPlanen,
  vertragsLebenszyklusAnlegen,
} from "../server/lib/abrechnung/vertrags-lebenszyklus.mjs";

const WIRT = "127.0.0.1:3000";
const ORIGIN = `http://${WIRT}`;
const PFEFFER = "pfeffer-w22-09-synthetisch-0123456789abcdef";
const ADMIN = "admin-w22-09-synthetisch-nur-test";
const FESTER_ZEITPUNKT = "2027-01-15T09:00:00.000Z";

function erstelleStore(initial = {}) {
  const map = new Map(Object.entries(initial).map(([k, v]) => [k, structuredClone(v)]));
  return {
    map,
    async get(key, opt) {
      if (!map.has(key)) return null;
      const val = map.get(key);
      if (opt && opt.type === "json") return structuredClone(val);
      return typeof val === "string" ? val : structuredClone(val);
    },
    async setJSON(key, val) {
      map.set(key, structuredClone(val));
    },
    async setJSONWennNeu(key, val) {
      if (map.has(key)) return false;
      map.set(key, structuredClone(val));
      return true;
    },
    async delete(key) {
      map.delete(key);
    },
    async list({ prefix = "" } = {}) {
      const blobs = [];
      for (const k of map.keys()) {
        if (k.startsWith(prefix)) blobs.push({ key: k });
      }
      return { blobs };
    },
  };
}

function baueAbrReq(pfad, { methode = "GET", body = undefined } = {}) {
  const headers = {
    origin: "https://app.example.test",
    host: "app.example.test",
  };
  const init = { method: methode, headers };
  if (body !== undefined) {
    headers["content-type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  return new Request(`https://app.example.test${pfad}`, init);
}

async function mitEnv(vars, fn) {
  const alt = {};
  for (const [k, v] of Object.entries(vars)) {
    alt[k] = Object.hasOwn(process.env, k) ? process.env[k] : undefined;
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return await fn();
  } finally {
    for (const [k, v] of Object.entries(alt)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

describe("W22-09 E8 Option 8A: Harte Sperren & Entkopplung", () => {
  let wurzel;
  let einrichtenHandler;
  let vorherStand;
  let vorherEnv;

  beforeAll(async () => {
    vorherStand = freigegebenerStand();
    vorherEnv = {
      CENTRIC_DATEN: Object.hasOwn(process.env, "CENTRIC_DATEN") ? process.env.CENTRIC_DATEN : undefined,
      CENTRIC_PFEFFER: Object.hasOwn(process.env, "CENTRIC_PFEFFER") ? process.env.CENTRIC_PFEFFER : undefined,
      CENTRIC_ADMIN: Object.hasOwn(process.env, "CENTRIC_ADMIN") ? process.env.CENTRIC_ADMIN : undefined,
    };
    wurzel = await mkdtemp(path.join(tmpdir(), "dp-w22-09-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_PFEFFER = PFEFFER;
    process.env.CENTRIC_ADMIN = ADMIN;
    einrichtenHandler = (await import("../server/funktionen/einrichten.mjs")).default;
  });

  afterAll(async () => {
    standFuerPruefungen(vorherStand);
    for (const [k, v] of Object.entries(vorherEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  it("hält alle 13 harten Quelltext-Sperren strikt geschlossen", () => {
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_AUTO_EINZUG_ERLAUBT).toBe(false);
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(SELBSTSTART_BUCHT_PAKET).toBe(false);
    expect(AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN).toBe(false);
    expect(AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN).toBe(false);
    expect(AUTO_MAHNUNG_LIVE_FREIGEGEBEN).toBe(false);
    expect(FREIGEGEBENE_UNTERLAGEN).toBeNull();
    expect(FREIGEGEBENER_STAND).toBeNull();
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(REGELREGISTER_WIRKSAM).toBe(false);
    expect(ALTPLAN_UPLOAD_AN).toBe(false);
  });

  it("/einrichten/umgebung warnt bei aktivem Demo-Stand weiterhin ehrlich vor geschlossenem /starten", async () => {
    const vorher = freigegebenerStand();
    standFuerPruefungen(FREIGEGEBENER_STAND);
    try {
      const rDemo = await mitEnv({
        CENTRIC_PUBLIC_REGISTRATION: "true",
        CENTRIC_DEMO_REGISTRIERUNG: "true",
        CENTRIC_SELBSTSTART: "true",
      }, () => einrichtenHandler(new Request(`${ORIGIN}/einrichten/umgebung`, {
        headers: { host: WIRT, authorization: `Bearer ${ADMIN}` },
      })));
      expect(rDemo.status).toBe(200);
      const jDemo = await rDemo.json();
      expect(jDemo.warnungen.some((w) => w.includes("vorläufigen Demo-Stand"))).toBe(true);
      expect(jDemo.warnungen.some((w) => w.includes("/starten bleibt geschlossen"))).toBe(true);
      expect(jDemo.betriebsbereit).toMatchObject({
        mailweg: false,
        registrierung: { schalterAn: true, betriebsbereit: false },
      });

      const rOhneDemo = await mitEnv({
        CENTRIC_PUBLIC_REGISTRATION: "true",
        CENTRIC_DEMO_REGISTRIERUNG: undefined,
        CENTRIC_SELBSTSTART: undefined,
      }, () => einrichtenHandler(new Request(`${ORIGIN}/einrichten/umgebung`, {
        headers: { host: WIRT, authorization: `Bearer ${ADMIN}` },
      })));
      expect(rOhneDemo.status).toBe(200);
      const jOhneDemo = await rOhneDemo.json();
      expect(jOhneDemo.warnungen.some((w) => w.includes("Registrierung bleibt geschlossen"))).toBe(true);
      expect(jOhneDemo.warnungen.some((w) => w.includes("/starten bleibt geschlossen"))).toBe(false);
    } finally {
      standFuerPruefungen(vorher);
    }
  });

  it("Track B laufFn klammert flache Pilot- und gekündigte Verträge aus, ohne reguläre Testläufe oder LIVE_GESPERRT zu brechen", async () => {
    const store = erstelleStore({
      "zahlung:zustand": {
        version: 1,
        rechnungen: [],
        audit: [],
        betreiberdaten: {
          firma: "Testbetrieb Betreiber",
          anschrift: "Musterstraße 1, 12345 Musterstadt",
          steuersatz: 19,
          zahlungsziel: 14,
        },
      },
      "abrechnung:kunden:zustand": [
        { raum: "r-pilot", mandantId: "m-pilot", firma: "Pilot GmbH" },
        { raum: "r-gek", mandantId: "m-gek", firma: "Gekündigt GmbH" },
        { raum: "r-dual", mandantId: "m-dual", firma: "Dual-Termin GmbH" },
        { raum: "r-inv", mandantId: "m-inv", firma: "Ungültig-Datum GmbH" },
        { raum: "r-mid", mandantId: "m-mid", firma: "Untermonatlich GmbH" },
        { raum: "r-mid-pos", mandantId: "m-mid-pos", firma: "Untermonatlich-Positionen GmbH" },
        { raum: "r-reg", mandantId: "m-reg", firma: "Regulär GmbH" },
      ],
      "abrechnung:vertraege:zustand": [
        {
          vertragsId: "v-pilot",
          raum: "r-pilot",
          mandantId: "m-pilot",
          status: "aktiv",
          istPilot: true,
          beginnAm: "2026-12-20",
          pilotEndetAm: "2027-02-18",
          preisversion: AKTUELLE_PREISVERSION,
          tarifId: "basis",
          standorte: 1,
          planer: 1,
        },
        {
          vertragsId: "v-gek",
          raum: "r-gek",
          mandantId: "m-gek",
          status: "aktiv",
          beginnAm: "2026-10-01",
          gekuendigtZum: "2027-01-01",
          preisversion: AKTUELLE_PREISVERSION,
          tarifId: "basis",
          standorte: 1,
          planer: 1,
        },
        {
          vertragsId: "v-dual",
          raum: "r-dual",
          mandantId: "m-dual",
          status: "aktiv",
          beginnAm: "2026-10-01",
          gekuendigtZum: "2027-02-01",
          kuendigungZum: "2027-01-01",
          preisversion: AKTUELLE_PREISVERSION,
          tarifId: "basis",
          standorte: 1,
          planer: 1,
        },
        {
          vertragsId: "v-inv",
          raum: "r-inv",
          mandantId: "m-inv",
          status: "aktiv",
          beginnAm: "2026-10-01",
          gekuendigtZum: "2027-02-30",
          preisversion: AKTUELLE_PREISVERSION,
          tarifId: "basis",
          standorte: 1,
          planer: 1,
        },
        {
          vertragsId: "v-mid",
          raum: "r-mid",
          mandantId: "m-mid",
          status: "aktiv",
          beginnAm: "2026-10-01",
          gekuendigtZum: "2027-01-16",
          preisversion: AKTUELLE_PREISVERSION,
          tarifId: "basis",
          standorte: 1,
          planer: 1,
        },
        {
          vertragsId: "v-mid-pos",
          raum: "r-mid-pos",
          mandantId: "m-mid-pos",
          status: "aktiv",
          beginnAm: "2026-10-01",
          kuendigungZum: "2027-01-16",
          positionen: [{ bezeichnung: "Pauschale", menge: 1, einzelpreisCent: 10000, intervall: "monatlich" }],
        },
        {
          vertragsId: "v-reg",
          raum: "r-reg",
          mandantId: "m-reg",
          status: "aktiv",
          beginnAm: "2026-12-01",
          preisversion: AKTUELLE_PREISVERSION,
          tarifId: "basis",
          standorte: 1,
          planer: 1,
        },
      ],
    });
    const deps = {
      store,
      jetztIso: FESTER_ZEITPUNKT,
      sitzungLesenFn: async () => ({
        sitzung: {
          rolle: "betreiber",
          konto: "k-w22-09-betreiber",
          akteur: "betreiber:w22-09-test",
          zweifaktor: true,
        },
      }),
      sitzungBeendenFn: async () => {},
      merkmalAusFn: () => "merkmal-w22-09",
      betreiberPflichtFn: () => true,
      faktorPruefFn: async () => ({ aktiv: true }),
      herkunftFn: () => true,
      bremseFn: async () => ({ frei: true, wartet: 0 }),
      protokollFn: async () => {},
    };

    const rVorschau = await abrechnungBehandeln(baueAbrReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: { modus: "vorschau", monat: "2027-01" },
    }), deps);
    expect(rVorschau.status).toBe(200);
    const jVorschau = await rVorschau.json();
    const idsVorschau = (jVorschau.daten?.monate?.[0]?.eintraege || []).map((e) => e.mandantId).sort();
    expect(idsVorschau).toEqual(["m-mid", "m-mid-pos", "m-reg"]);

    const rTest = await abrechnungBehandeln(baueAbrReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: { modus: "test", monat: "2027-01" },
    }), deps);
    expect(rTest.status).toBe(200);
    const jTest = await rTest.json();
    const eintraegeTest = jTest.daten?.monate?.[0]?.eintraege || [];
    const nachId = Object.fromEntries(eintraegeTest.map((e) => [e.mandantId, e]));
    expect(Object.keys(nachId).sort()).toEqual(["m-mid", "m-mid-pos", "m-reg"]);
    expect(nachId["m-reg"].status).toBe("erstellt");
    expect(String(nachId["m-reg"].rechnungsNr || "")).toMatch(/^TEST-/);
    expect(nachId["m-mid"].status).toBe("erstellt");
    expect(String(nachId["m-mid"].rechnungsNr || "")).toMatch(/^TEST-/);
    expect(nachId["m-mid-pos"].status).toBe("fehler");
    expect(nachId["m-mid-pos"].fehlerCode).toBe("VERTRAG_TEILMONAT_POSITIONEN_MANUELL");

    // Direkte Einzelkunden-Aufrufe umgehen laufKundenAusStoreLaden -> müssen in abrechnungsDatenAusVertrag fail-closed greifen.
    const rEinzelPilot = await abrechnungBehandeln(baueAbrReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: {
        aktion: "einzelkunde",
        modus: "test",
        monat: "2027-01",
        kunde: {
          raum: "r-pilot",
          mandantId: "m-pilot",
          vertragDaten: {
            vertragsId: "v-pilot",
            status: "aktiv",
            istPilot: true,
            beginnAm: "2026-12-20",
            preisversion: AKTUELLE_PREISVERSION,
            tarifId: "basis",
            standorte: 1,
            planer: 1,
          },
        },
      },
    }), deps);
    expect(rEinzelPilot.status).toBe(422);
    const jEinzelPilot = await rEinzelPilot.json();
    expect(jEinzelPilot.ok).toBe(false);
    expect(jEinzelPilot.code).toBe("PILOT_KEINE_ABRECHNUNG");

    const rEinzelGekDual = await abrechnungBehandeln(baueAbrReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: {
        aktion: "einzelkunde",
        modus: "test",
        monat: "2027-01",
        kunde: {
          raum: "r-dual",
          mandantId: "m-dual",
          vertragDaten: {
            vertragsId: "v-dual",
            status: "aktiv",
            beginnAm: "2026-10-01",
            gekuendigtZum: "2027-02-01",
            kuendigungZum: "2027-01-01",
            preisversion: AKTUELLE_PREISVERSION,
            tarifId: "basis",
            standorte: 1,
            planer: 1,
          },
        },
      },
    }), deps);
    expect(rEinzelGekDual.status).toBe(422);
    expect((await rEinzelGekDual.json()).code).toBe("VERTRAG_NICHT_AKTIV");

    const rEinzelInaktiv = await abrechnungBehandeln(baueAbrReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: {
        aktion: "einzelkunde",
        modus: "test",
        monat: "2027-01",
        kunde: {
          raum: "r-inaktiv",
          mandantId: "m-inaktiv",
          vertragDaten: {
            vertragsId: "v-inaktiv",
            status: "gekuendigt",
            beginnAm: "2026-10-01",
            preisversion: AKTUELLE_PREISVERSION,
            tarifId: "basis",
            standorte: 1,
            planer: 1,
          },
        },
      },
    }), deps);
    expect(rEinzelInaktiv.status).toBe(422);
    expect((await rEinzelInaktiv.json()).code).toBe("VERTRAG_NICHT_AKTIV");

    const rEinzelInv = await abrechnungBehandeln(baueAbrReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: {
        aktion: "einzelkunde",
        modus: "test",
        monat: "2027-01",
        kunde: {
          raum: "r-inv",
          mandantId: "m-inv",
          vertragDaten: {
            vertragsId: "v-inv",
            status: "aktiv",
            beginnAm: "2026-10-01",
            gekuendigtZum: "2027-02-30",
            preisversion: AKTUELLE_PREISVERSION,
            tarifId: "basis",
            standorte: 1,
            planer: 1,
          },
        },
      },
    }), deps);
    expect(rEinzelInv.status).toBe(422);
    expect((await rEinzelInv.json()).code).toBe("VERTRAG_PREISDATEN_UNGUELTIG");

    const rProd = await abrechnungBehandeln(baueAbrReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: { modus: "produktiv", monat: "2027-01" },
    }), deps);
    expect(rProd.status).toBe(403);
    expect((await rProd.json()).code).toBe("LIVE_GESPERRT");
  });

  it("pakete.jsx nennt D-07-Pilotkostenfreiheit ab 2026-12-21 zusätzlich zum historischen Altversions-Hinweis", async () => {
    const src = await readFile(path.resolve("src/ansichten/pakete.jsx"), "utf8");
    const norm = src.replace(/\s+/g, " ");
    expect(norm).toMatch(/Branchenpakete werden im Pilot nicht berechnet; alle übrigen Positionen laufen laut Vertrag weiter/);
    expect(norm).toMatch(/Ab Preisversion 2026-12-21 \(D-07\) sind im Pilotzeitraum zusätzlich Grundtarif, Intelligence-Paket, Zusatzplaner, Zusatzbetriebsleiter und Zusatzstandorte auf 0 € gesetzt/);
  });

  it("W23-04: versionierter Zweig von abrechnungsDatenAusVertrag & vertragStandAm sperren Pilot-/Nicht-Aktiv-Verträge fail-closed", async () => {
    const NACHWEIS_OK = {
      art: "angebot_bestaetigung",
      referenz: "ANG-BEST-W23-04",
      bestaetigtAm: "2026-12-20",
      bestaetigtDurch: "betriebsleitung-w23",
      vermerk: "Synthetischer Nachweis W23-04",
    };
    const basisFelder = {
      erstelltAm: "2026-12-20",
      gueltigAb: "2027-01-01",
      durch: "betreiber-w23-04",
      preisversion: AKTUELLE_PREISVERSION,
      tarifId: "basis",
      standorte: 1,
      planer: 1,
    };

    const lzAktiv = vertragsLebenszyklusAnlegen({
      ...basisFelder,
      erstelltAm: "2027-01-01",
      raum: "r-v-aktiv",
      mandantId: "m-v-aktiv",
      vertragsId: "v-v-aktiv",
      startStatus: "aktiv",
      vertraglicheGrundlage: NACHWEIS_OK,
    });
    expect(lzAktiv.ok).toBe(true);
    expect(vertragStandAm(lzAktiv.lebenszyklus, "2027-01-15").version.vertragBasis.status).toBe("aktiv");

    const lzPilotTest = vertragsLebenszyklusAnlegen({
      ...basisFelder,
      raum: "r-v-pilot-tb",
      mandantId: "m-v-pilot-tb",
      vertragsId: "v-v-pilot-tb",
      startStatus: "testbetrieb",
      phase: { modus: "pilot", startDatum: "2027-01-01" },
    });
    expect(lzPilotTest.ok).toBe(true);

    // Kritischer Bypass-Fall A: geplanterStatus: "aktiv" + vertraglicheGrundlage + aktive Pilotphase
    const lzPilotAktiv = vertragsLebenszyklusAnlegen({
      ...basisFelder,
      raum: "r-v-pilot-akt",
      mandantId: "m-v-pilot-akt",
      vertragsId: "v-v-pilot-akt",
      startStatus: "aktiv",
      phase: { modus: "pilot", startDatum: "2027-01-01" },
      vertraglicheGrundlage: NACHWEIS_OK,
    });
    expect(lzPilotAktiv.ok).toBe(true);
    expect(vertragStandAm(lzPilotAktiv.lebenszyklus, "2027-01-15").version.geplanterStatus).toBe("aktiv");
    expect(vertragStandAm(lzPilotAktiv.lebenszyklus, "2027-01-15").abrechnungErlaubt).toBe(false);
    // Tag 64 ohne pilot_umwandlung: ebenfalls false
    expect(vertragStandAm(lzPilotAktiv.lebenszyklus, "2027-03-05").abrechnungErlaubt).toBe(false);

    // Kritischer Bypass-Fall B: vertragBasis.status === "aktiv" + aktive Pilotphase (abrechnungPruefen().ok === true!)
    const lzPilotAktivSofort = vertragsLebenszyklusAnlegen({
      ...basisFelder,
      erstelltAm: "2027-01-01",
      raum: "r-v-pilot-akt-sof",
      mandantId: "m-v-pilot-akt-sof",
      vertragsId: "v-v-pilot-akt-sof",
      startStatus: "aktiv",
      phase: { modus: "pilot", startDatum: "2027-01-01" },
      vertraglicheGrundlage: NACHWEIS_OK,
    });
    expect(lzPilotAktivSofort.ok).toBe(true);
    expect(vertragStandAm(lzPilotAktivSofort.lebenszyklus, "2027-01-15").version.vertragBasis.status).toBe("aktiv");
    expect(vertragStandAm(lzPilotAktivSofort.lebenszyklus, "2027-01-15").abrechnungErlaubt).toBe(false);
    expect(vertragStandAm(lzPilotAktivSofort.lebenszyklus, "2027-03-05").abrechnungErlaubt).toBe(false);

    // Pilotphase startet erst am 2027-01-10 -> auch am 2027-01-01 vor Phasenbeginn nicht abrechenbar
    const lzPilotVorStart = vertragsLebenszyklusAnlegen({
      ...basisFelder,
      raum: "r-v-pilot-vor",
      mandantId: "m-v-pilot-vor",
      vertragsId: "v-v-pilot-vor",
      startStatus: "aktiv",
      phase: { modus: "pilot", startDatum: "2027-01-10" },
      vertraglicheGrundlage: NACHWEIS_OK,
    });
    expect(lzPilotVorStart.ok).toBe(true);
    expect(vertragStandAm(lzPilotVorStart.lebenszyklus, "2027-01-01").abrechnungErlaubt).toBe(false);

    // Ausdrückliche Pilotumwandlung mit vertraglicheGrundlage erlaubt Abrechnung ab Umwandlungsmonat
    const lzPilotUmgewandelt = vertragsAenderungPlanen(lzPilotTest.lebenszyklus, {
      heute: "2027-03-02",
      gueltigAb: "2027-03-02",
      durch: "betreiber-w23-04",
      grund: "pilot_umwandlung",
      vertraglicheGrundlage: NACHWEIS_OK,
    });
    expect(lzPilotUmgewandelt.ok).toBe(true);
    expect(vertragStandAm(lzPilotUmgewandelt.lebenszyklus, "2027-04-01").abrechnungErlaubt).toBe(true);

    // Geplante zukünftige Pilotumwandlung (vertragBasis.status === "testbetrieb", geplanterStatus === "aktiv")
    const lzPilotGeplant = vertragsAenderungPlanen(lzPilotTest.lebenszyklus, {
      heute: "2027-01-20",
      gueltigAb: "2027-03-01",
      durch: "betreiber-w23-04",
      grund: "pilot_umwandlung",
      vertraglicheGrundlage: NACHWEIS_OK,
    });
    expect(lzPilotGeplant.ok).toBe(true);
    expect(vertragStandAm(lzPilotGeplant.lebenszyklus, "2027-03-01").abrechnungErlaubt).toBe(true);
    expect(vertragStandAm(lzPilotGeplant.lebenszyklus, "2027-03-01").version.vertragBasis.status).toBe("testbetrieb");
    expect(vertragStandAm(lzPilotGeplant.lebenszyklus, "2027-03-01").version.geplanterStatus).toBe("aktiv");

    const lzEntwurf = vertragsLebenszyklusAnlegen({
      ...basisFelder,
      raum: "r-v-entwurf",
      mandantId: "m-v-entwurf",
      vertragsId: "v-v-entwurf",
      startStatus: "entwurf",
    });
    expect(lzEntwurf.ok).toBe(true);

    const lzTestbetrieb = vertragsLebenszyklusAnlegen({
      ...basisFelder,
      raum: "r-v-testbetrieb",
      mandantId: "m-v-testbetrieb",
      vertragsId: "v-v-testbetrieb",
      startStatus: "testbetrieb",
    });
    expect(lzTestbetrieb.ok).toBe(true);

    const lzGekuendigt = vertragsAenderungPlanen(lzAktiv.lebenszyklus, {
      heute: "2027-02-01",
      gueltigAb: "2027-02-01",
      vertragsendeAm: "2027-02-28",
      durch: "betreiber-w23-04",
      grund: "kuendigung",
    });
    expect(lzGekuendigt.ok).toBe(true);
    expect(vertragStandAm(lzGekuendigt.lebenszyklus, "2027-02-01").version.vertragBasis.status).toBe("gekuendigt");
    expect(vertragStandAm(lzGekuendigt.lebenszyklus, "2027-02-01").abrechnungErlaubt).toBe(false);

    const store = erstelleStore({
      "zahlung:zustand": {
        version: 1,
        rechnungen: [],
        audit: [],
        betreiberdaten: {
          firma: "Testbetrieb Betreiber",
          anschrift: "Musterstraße 1, 12345 Musterstadt",
          steuersatz: 19,
          zahlungsziel: 14,
        },
      },
      "abrechnung:kunden:zustand": [
        { raum: "r-v-aktiv", mandantId: "m-v-aktiv", firma: "Versioniert Aktiv GmbH" },
        { raum: "r-v-pilot-akt", mandantId: "m-v-pilot-akt", firma: "Versioniert Pilot Aktiv GmbH" },
      ],
      "abrechnung:vertraege:zustand": [
        lzAktiv.lebenszyklus,
        lzPilotAktiv.lebenszyklus,
      ],
    });
    const deps = {
      store,
      jetztIso: FESTER_ZEITPUNKT,
      sitzungLesenFn: async () => ({
        sitzung: {
          rolle: "betreiber",
          konto: "k-w23-04-betreiber",
          akteur: "betreiber:w23-04-test",
          zweifaktor: true,
        },
      }),
      sitzungBeendenFn: async () => {},
      merkmalAusFn: () => "merkmal-w23-04",
      betreiberPflichtFn: () => true,
      faktorPruefFn: async () => ({ aktiv: true }),
      herkunftFn: () => true,
      bremseFn: async () => ({ frei: true, wartet: 0 }),
      protokollFn: async () => {},
    };

    // Vorschau über laufKundenAusStoreLaden muss lzPilotAktiv ebenfalls ausschließen
    const rVorschau = await abrechnungBehandeln(baueAbrReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: { modus: "vorschau", monat: "2027-01" },
    }), deps);
    expect(rVorschau.status).toBe(200);
    const jVorschau = await rVorschau.json();
    expect((jVorschau.daten?.monate?.[0]?.eintraege || []).map((e) => e.mandantId)).toEqual(["m-v-aktiv"]);

    const aufrufen = (aktion, monat, raum, mandantId, vertragDaten) => abrechnungBehandeln(
      baueAbrReq("/api/abrechnung/rechnungslauf", {
        methode: "POST",
        body: {
          aktion,
          modus: "test",
          monat,
          kunde: { raum, mandantId, vertragId: vertragDaten.vertragsId, vertragDaten },
        },
      }),
      deps,
    );

    // Positivfall: regulärer aktiver versionierter Vertrag -> 200 erstellt
    const rAktiv = await aufrufen("einzelkunde", "2027-01", "r-v-aktiv", "m-v-aktiv", lzAktiv.lebenszyklus);
    expect(rAktiv.status).toBe(200);
    const jAktiv = await rAktiv.json();
    expect(jAktiv.daten?.status).toBe("erstellt");
    expect(String(jAktiv.daten?.rechnungsNr || "")).toMatch(/^TEST-/);

    // Aktiver Pilot (testbetrieb) -> 422 PILOT_KEINE_ABRECHNUNG
    const rPilotTb = await aufrufen("einzelkunde", "2027-01", "r-v-pilot-tb", "m-v-pilot-tb", lzPilotTest.lebenszyklus);
    expect(rPilotTb.status).toBe(422);
    expect((await rPilotTb.json()).code).toBe("PILOT_KEINE_ABRECHNUNG");

    // Aktiver Pilot (trotz startStatus: "aktiv" + vertraglicheGrundlage) -> 422 PILOT_KEINE_ABRECHNUNG
    const rPilotAkt = await aufrufen("einzelkunde", "2027-01", "r-v-pilot-akt", "m-v-pilot-akt", lzPilotAktiv.lebenszyklus);
    expect(rPilotAkt.status).toBe(422);
    expect((await rPilotAkt.json()).code).toBe("PILOT_KEINE_ABRECHNUNG");

    // Aktiver Pilot (trotz vertragBasis.status === "aktiv"!) -> 422 PILOT_KEINE_ABRECHNUNG
    const rPilotAktSof = await aufrufen("einzelkunde", "2027-01", "r-v-pilot-akt-sof", "m-v-pilot-akt-sof", lzPilotAktivSofort.lebenszyklus);
    expect(rPilotAktSof.status).toBe(422);
    expect((await rPilotAktSof.json()).code).toBe("PILOT_KEINE_ABRECHNUNG");

    // Tag 60 (2027-03-01, da 2027 kein Schaltjahr) -> noch aktiver letzter Pilottag -> 422 PILOT_KEINE_ABRECHNUNG
    const rPilotAktSofTag60 = await aufrufen("wiederholen", "2027-03", "r-v-pilot-akt-sof", "m-v-pilot-akt-sof", lzPilotAktivSofort.lebenszyklus);
    expect(rPilotAktSofTag60.status).toBe(422);
    expect((await rPilotAktSofTag60.json()).code).toBe("PILOT_KEINE_ABRECHNUNG");

    // Abgelaufener, nicht umgewandelter Pilot in 2027-04 (trotz vertragBasis.status === "aktiv") -> 422 VERTRAG_NICHT_AKTIV
    const rPilotAktSofAbg = await aufrufen("wiederholen", "2027-04", "r-v-pilot-akt-sof", "m-v-pilot-akt-sof", lzPilotAktivSofort.lebenszyklus);
    expect(rPilotAktSofAbg.status).toBe(422);
    expect((await rPilotAktSofAbg.json()).code).toBe("VERTRAG_NICHT_AKTIV");

    // Abgelaufener, nicht umgewandelter Pilot in 2027-04 (trotz geplanterStatus: "aktiv") -> 422 VERTRAG_NICHT_AKTIV
    const rPilotAbg = await aufrufen("wiederholen", "2027-04", "r-v-pilot-akt", "m-v-pilot-akt", lzPilotAktiv.lebenszyklus);
    expect(rPilotAbg.status).toBe(422);
    expect((await rPilotAbg.json()).code).toBe("VERTRAG_NICHT_AKTIV");

    // Pilot vor Phasenstart (ohne Umwandlung) -> 422 VERTRAG_NICHT_AKTIV
    const rPilotVor = await aufrufen("einzelkunde", "2027-01", "r-v-pilot-vor", "m-v-pilot-vor", lzPilotVorStart.lebenszyklus);
    expect(rPilotVor.status).toBe(422);
    expect((await rPilotVor.json()).code).toBe("VERTRAG_NICHT_AKTIV");

    // Ausdrücklich umgewandelter Pilot -> 200 erstellt
    const rPilotUmw = await aufrufen("einzelkunde", "2027-04", "r-v-pilot-tb", "m-v-pilot-tb-umw", lzPilotUmgewandelt.lebenszyklus);
    expect(rPilotUmw.status).toBe(200);
    expect((await rPilotUmw.json()).daten?.status).toBe("erstellt");

    // Geplante Pilotumwandlung ab Stichtag (vertragBasis=testbetrieb, geplanterStatus=aktiv) -> 200 erstellt
    const rPilotGepl = await aufrufen("einzelkunde", "2027-03", "r-v-pilot-tb", "m-v-pilot-tb-gepl", lzPilotGeplant.lebenszyklus);
    expect(rPilotGepl.status).toBe(200);
    expect((await rPilotGepl.json()).daten?.status).toBe("erstellt");

    // Nicht-aktive Status (entwurf, testbetrieb ohne Umwandlung, gekuendigt) -> 422 VERTRAG_NICHT_AKTIV
    const rEntwurf = await aufrufen("wiederholen", "2027-01", "r-v-entwurf", "m-v-entwurf", lzEntwurf.lebenszyklus);
    expect(rEntwurf.status).toBe(422);
    expect((await rEntwurf.json()).code).toBe("VERTRAG_NICHT_AKTIV");

    const rTestbetrieb = await aufrufen("wiederholen", "2027-01", "r-v-testbetrieb", "m-v-testbetrieb", lzTestbetrieb.lebenszyklus);
    expect(rTestbetrieb.status).toBe(422);
    expect((await rTestbetrieb.json()).code).toBe("VERTRAG_NICHT_AKTIV");

    const rGek = await aufrufen("einzelkunde", "2027-02", "r-v-aktiv", "m-v-gek", lzGekuendigt.lebenszyklus);
    expect(rGek.status).toBe(422);
    expect((await rGek.json()).code).toBe("VERTRAG_NICHT_AKTIV");
  });
});
