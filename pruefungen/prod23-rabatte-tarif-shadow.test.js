/* ==========================================================================
   PROD-23 — Rabatte (ID 62), Tarif-Enforcement, Shadow-Telemetrie &
   Betriebsmittel / Tarifverwaltung (IDs 59, 08.03, 07.03)

   Prüft:
     1. ID 62 (rabatte.mjs, rabatt-abrechnung.mjs, preise.mjs):
        - Verhindert +47,40 €/Monat Überberechnung für 2026-12-21, 2026-12-24
          (BE-02) und dynamische 2027-*-Preisversionen (alle 7 rabattfähigen
          Arten vs. 7 nicht rabattfähige Arten).
        - Explizites leeres rabatte.gilt: [] einer dynamischen 2027-*-Version
          fällt fail-closed auf leeres Set zurück (kein historischer Fallback).
        - POST /api/rabatte/vorschau löst Preisversion mandanten-/raumbezogen
          auch bei raumfremdem Betreiber (explizites `raum` & eindeutiger
          Raum-Fallback) sowie bei kaltem Preis-Cache mit dynamischer
          2027-*-Version autoritativ auf (Anti-Spoofing bei unbekannt/mehrdeutig
          bleibt fail-closed historisch).
        - Kombinationen: mehrfach-Standard (nicht kumulativ), ersetzen (inkl.
          0 %), zusaetzlich (multiplikative BigInt-Cent-Kaskade), freimonate
          (beide Varianten + Konflikt-Abweisung), aktionspaket (Enterprise/
          Corporate-Inklusivschutz + Aliase), kiGuthaben, erweiterung, Rundung.
     2. IDs 59, 08.03, 07.03 (tarifzugriff.mjs, tarif-weg.mjs, tarifwechsel.mjs):
        - Sauberer Wechsel protokoll -> strikt ohne Mandanten-Datenlecks und
          ohne Bruch von Free-Pilot-Funktionen, DSGVO/Art. 15–20, Entfernen
          oder Betriebsrat-Governance.
        - Shadow-Telemetrie (tarifShadowEreignis, tarifShadowErfassen,
          tarifShadowAuswertung, tarifDurchsetzungBereitschaft) filtert PII,
          Query-Strings, Mandanten-IDs, unbekannte Funktionsnamen/Codes/Tarife,
          Rollen, art und verfahren strikt per Positivliste.
        - 07.03 (Betriebsmittel / T6) & 59 (Tarifverwaltung) respektieren
          versionierte 2026-12-19 (Bestandsschutz) vs. 2026-12-21 / 2026-12-24 /
          dynamische Version ("v2027-sommer", gueltigAb: 2027-06-01).
        - tarifwechselStichtagPruefen lädt dynamische Preisversionen aus dem
          Store und führt "v2027-sommer" sauber in klaerungErforderlich statt
          Fehler oder stille Hochstufung.
        - Hard Gates bleiben geschlossen (protokoll, buchung_aktiv=false, etc.).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  AKTUELLE_PREISVERSION,
  ALTE_PREISVERSION,
  PREISVERSION_1203,
  PREISVERSION_1211,
  PREISVERSION_1219,
  PREISVERSION_2027,
  PREISVERSION_BE02,
  preisCacheAktualisieren,
  preisCacheInvalidieren,
  preisRechnen,
  preisversion,
  prozentKaskadeCent,
} from "../server/lib/preise.mjs";
import {
  TARIF_FEHLERCODES,
  pruefeTarifZugriff,
  tarifDurchsetzungModus,
  tarifShadowEreignis,
} from "../server/lib/tarifzugriff.mjs";
import {
  tarifDurchsetzungBereitschaft,
  tarifShadowAuswertung,
  tarifShadowErfassen,
  tarifShadowZaehler,
  tarifShadowZuruecksetzen,
  tarifWegPruefen,
} from "../server/lib/tarif-weg.mjs";
import {
  PREISVERWALTUNG_AKTIV_KEY,
  PREISVERWALTUNG_VERSIONEN_KEY,
} from "../server/lib/preisverwaltung.mjs";
import {
  basisKonditionenAusPreis,
  postenAusPreisRechnung,
} from "../server/lib/rabatt-abrechnung.mjs";
import {
  konditionValidieren,
  rabatteAufPostenAnwenden,
  rabatteBehandeln,
  rabattfaehigeArtenFuerPreisversion,
} from "../server/funktionen/rabatte.mjs";
import {
  TARIFWECHSEL_ZUSTAND_KEY,
  tarifwechselBehandeln,
  tarifwechselStichtagPruefen,
} from "../server/funktionen/tarifwechsel.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { LIVE_ZAHLUNG_FREIGEGEBEN } from "../server/lib/zahlungsadapter.mjs";

const WIRT = "127.0.0.1:3000";
const JETZT = "2027-03-15T10:00:00.000Z";
const STICHTAG = "2027-06-15";
const MONAT = "2027-06";
const DYN_2027_ID = "2027-06-01";
const DYN_BENANNT_ID = "v2027-sommer";
const DYN_LEER_GILT_ID = "2027-07-01";

function dynamischePreisdaten(id, gueltigAb, extra = {}) {
  const basis = JSON.parse(JSON.stringify(preisversion(PREISVERSION_BE02)));
  delete basis.intelligence;
  basis.id = id;
  basis.gueltigAb = gueltigAb;
  basis.intelligence = [
    { id: "intelligence", name: "Intelligence", preis: 19, einheiten: 1000, credits: 1000, apiBudget: 8 },
  ];
  basis.creditZusatzpaket = { id: "zusatz_500", einheiten: 500, credits: 500, preis: 15, apiBudgetErhoehung: 4 };
  basis.creditNachbuchungen = [{ id: "zusatz_500", einheiten: 500, credits: 500, preis: 15, apiBudget: 4 }];
  return { ...basis, ...extra };
}

function memStore(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    async get(k) {
      return map.has(k) ? structuredClone(map.get(k)) : null;
    },
    async setJSON(k, v) {
      map.set(k, structuredClone(v));
    },
    async list({ prefix = "" } = {}) {
      const blobs = [...map.keys()]
        .filter((k) => k.startsWith(prefix))
        .map((key) => ({ key }));
      return { blobs };
    },
  };
}

function reqJson(pfad, { method = "GET", token = null, body = undefined } = {}) {
  const headers = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": "10.23.0.1",
  };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`http://${WIRT}${pfad}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

afterEach(() => {
  delete process.env.CENTRIC_TARIFDURCHSETZUNG;
  tarifShadowZuruecksetzen();
  preisCacheInvalidieren();
  vi.useRealTimers();
});

describe("PROD-23 (1) ID 62: Rabatte — kein +47,40 €/Monat Overbilling auf 2026-12-21 / 2026-12-24 / 2027-*", () => {
  const posten326 = [
    { text: "Grundtarif Basis", art: "grundtarif", betragEuro: 89 },
    { text: "Zusätzliche Betriebsleiter (1×)", art: "betriebsleiter", betragEuro: 39 },
    { text: "Individuelles Unternehmensbranding", art: "addon", betragEuro: 49 },
    { text: "Support Premium", art: "support", betragEuro: 149 },
  ];
  const nichtRabattfaehig = [
    { text: "Intelligence", art: "intelligence", betragEuro: 19 },
    { text: "Zusatzcredits", art: "creditZusatzpaket", betragEuro: 15 },
    { text: "KI-Nachbuchung", art: "creditNachbuchung", betragEuro: 15 },
    { text: "Einrichtung", art: "einrichtung", betragEuro: 199 },
    { text: "Migration", art: "migration", betragEuro: 799 },
    { text: "Schulung", art: "services", betragEuro: 249 },
    { text: "Sonderposition", art: "sonderposition", betragEuro: 50 },
  ];
  const summeNichtRabatt = 19 + 15 + 15 + 199 + 799 + 249 + 50;

  it("liefert für 2026-12-21, 2026-12-24 (BE-02) und dynamisches 2027-06-01 alle 7 Arten; respektiert leeres gilt: [] fail-closed", () => {
    preisCacheAktualisieren({
      versionen: {
        [DYN_2027_ID]: { status: "aktiv", gueltigAb: "2027-06-01", daten: dynamischePreisdaten(DYN_2027_ID, "2027-06-01") },
        [DYN_LEER_GILT_ID]: {
          status: "abgeloest",
          gueltigAb: "2027-07-01",
          daten: dynamischePreisdaten(DYN_LEER_GILT_ID, "2027-07-01", {
            rabatte: { jahresvorauszahlungProzent: 0, pilot: null, kumulierbar: false, gilt: [] },
          }),
        },
      },
      aktivVersionId: DYN_2027_ID,
    });

    const erwartet7 = ["addon", "betriebsleiter", "grundtarif", "paket", "planer", "standort", "support"];
    for (const vid of [PREISVERSION_2027, PREISVERSION_BE02, DYN_2027_ID]) {
      expect([...rabattfaehigeArtenFuerPreisversion(vid)].sort(), vid).toEqual(erwartet7);
      const erg = rabatteAufPostenAnwenden(
        [...posten326, ...nichtRabattfaehig],
        [{ id: "rk_p20", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "gesamt", gueltigAb: "2027-01-01", gueltigBis: "2027-12-31" }],
        MONAT,
        { preisversion: vid },
      );
      expect(erg.rabattBetragEuro, `${vid} rabatt`).toBe(65.2);
      expect(erg.endsummeEuro, `${vid} endsumme`).toBe(260.8 + summeNichtRabatt);
      for (const nr of nichtRabattfaehig) {
        expect(erg.posten.find((p) => p.art === nr.art).rabattEuro, `${vid} ${nr.art}`).toBe(0);
      }
    }

    /* Historisch bleibt unverändert (nur 4 Arten: grundtarif, paket, planer, standort) */
    for (const vid of [ALTE_PREISVERSION, PREISVERSION_1203, PREISVERSION_1211, PREISVERSION_1219, undefined]) {
      expect([...rabattfaehigeArtenFuerPreisversion(vid)].sort(), String(vid)).toEqual([
        "grundtarif",
        "paket",
        "planer",
        "standort",
      ]);
    }

    /* Explizit leeres gilt: [] einer dynamischen 2027-*-Version darf NICHT auf historische 4 Arten zurückfallen */
    expect([...rabattfaehigeArtenFuerPreisversion(DYN_LEER_GILT_ID)]).toEqual([]);
    const ergLeer = rabatteAufPostenAnwenden(
      posten326,
      [{ id: "rk_p20", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "gesamt", gueltigAb: "2027-01-01", gueltigBis: "2027-12-31" }],
      MONAT,
      { preisversion: DYN_LEER_GILT_ID },
    );
    expect(ergLeer.rabattBetragEuro).toBe(0);
    expect(ergLeer.endsummeEuro).toBe(326);
  });

  it("deckt Mehrfachrabatte, ersetzen (0 %), zusaetzlich-Kaskade, freimonate, aktionspaket, kiGuthaben, erweiterung und Rundung ab", () => {
    const kStdGesamt10 = { id: "rk_std10", art: "prozentnachlass", status: "aktiv", prozent: 10, anwendungsbereich: "gesamt", gueltigAb: "2027-01-01", gueltigBis: "2027-12-31" };
    const kStdGrund20 = { id: "rk_grund20", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "grundtarif", gueltigAb: "2027-01-01", gueltigBis: "2027-12-31" };
    const kStdPaket15 = { id: "rk_pak15", art: "prozentnachlass", status: "aktiv", prozent: 15, anwendungsbereich: "paket", gueltigAb: "2027-01-01", gueltigBis: "2027-12-31" };
    const kZus5 = { id: "rk_zus5", art: "prozentnachlass", status: "aktiv", prozent: 5, anwendungsbereich: "gesamt", individuell: true, kombinationsModus: "zusaetzlich", gueltigAb: "2027-01-01", gueltigBis: "2027-12-31", erstelltAm: "2027-01-02T00:00:00.000Z" };
    const kErs0Grund = { id: "rk_ers0", art: "prozentnachlass", status: "aktiv", prozent: 0, anwendungsbereich: "grundtarif", individuell: true, kombinationsModus: "ersetzen", gueltigAb: "2027-01-01", gueltigBis: "2027-12-31", geaendertAm: "2027-01-03T00:00:00.000Z" };
    const kKi = { id: "rk_ki", art: "kiGuthaben", status: "aktiv", kontingent: 1000, verbraucht: 250, gueltigAb: "2027-01-01", gueltigBis: "2027-12-31" };
    const kErw = { id: "rk_erw", art: "erweiterung", status: "aktiv", zusatzPlaner: 2, zusatzStandorte: 1, gueltigAb: "2027-01-01", gueltigBis: "2027-12-31" };

    const zeilen = [
      ...posten326,
      { text: "Sicherheit", art: "paket", paketId: "sicherheit", betragEuro: 99 },
      { text: "Enterprise-Inklusiv", art: "paket", paketId: "industrie", inklusiv: true, betragEuro: 0 },
    ];

    /* 1. Standard (grundtarif 20 %, paket 15 %, gesamt 10 %) + zusaetzlich 5 % (multiplikativ!) + kiGuthaben + erweiterung */
    const ergMulti = rabatteAufPostenAnwenden(
      zeilen,
      [kStdGesamt10, kStdGrund20, kStdPaket15, kZus5, kKi, kErw],
      MONAT,
      { preisversion: PREISVERSION_BE02 },
    );
    const erwGrund = prozentKaskadeCent(8900, [20, 5]).restCent; // 7120 -> 6764
    const erwBl = prozentKaskadeCent(3900, [10, 5]).restCent;    // 3510 -> 3334 (3510*0.05 = 175.5 -> 176 -> 3334)
    const erwAddon = prozentKaskadeCent(4900, [10, 5]).restCent; // 4410 -> 4189 (4410*0.05 = 220.5 -> 221 -> 4189)
    const erwSup = prozentKaskadeCent(14900, [10, 5]).restCent;  // 13410 -> 12739 (13410*0.05 = 670.5 -> 671 -> 12739)
    const erwPak = prozentKaskadeCent(9900, [15, 5]).restCent;   // 8415 -> 7994 (8415*0.05 = 420.75 -> 421 -> 7994)
    const erwGesamt = erwGrund + erwBl + erwAddon + erwSup + erwPak;
    expect(Math.round(ergMulti.endsummeEuro * 100)).toBe(erwGesamt);
    expect(ergMulti.kiGuthabenAktiv).toEqual([{ id: "rk_ki", kontingent: 1000, verbraucht: 250, verbleibend: 750, gueltigBis: "2027-12-31" }]);
    expect(ergMulti.erweiterungenAktiv).toEqual([{ id: "rk_erw", zusatzPlaner: 2, zusatzStandorte: 1, gueltigAb: "2027-01-01", gueltigBis: "2027-12-31" }]);

    /* 2. ersetzen 0 % auf grundtarif unterdrückt grundtarif-Standardrabatt, lässt betriebsleiter/addon/support mit 10 % rabattiert */
    const ergErs0 = rabatteAufPostenAnwenden(
      posten326,
      [kStdGesamt10, kStdGrund20, kErs0Grund],
      MONAT,
      { preisversion: PREISVERSION_2027 },
    );
    expect(ergErs0.posten.find((p) => p.art === "grundtarif").endbetragEuro).toBe(89);
    expect(ergErs0.posten.find((p) => p.art === "betriebsleiter").endbetragEuro).toBe(35.1);
    expect(ergErs0.posten.find((p) => p.art === "addon").endbetragEuro).toBe(44.1);
    expect(ergErs0.posten.find((p) => p.art === "support").endbetragEuro).toBe(134.1);

    /* 3. freimonate: laufzeitverlaengerung nullt erst bei imVerlaengerungszeitraum: true; Mischkonflikt wird fail-closed abgewiesen */
    const fmPreis = { id: "rk_fm1", art: "freimonate", status: "aktiv", anzahlMonate: 1, startMonat: MONAT, freimonateVariante: "preisreduzierung", gueltigAb: "2027-06-01", gueltigBis: "2027-06-30" };
    const fmLauf = { id: "rk_fm2", art: "freimonate", status: "aktiv", anzahlMonate: 1, startMonat: MONAT, freimonateVariante: "laufzeitverlaengerung", gueltigAb: "2027-06-01", gueltigBis: "2027-06-30" };
    expect(rabatteAufPostenAnwenden(posten326, [fmLauf], MONAT, { preisversion: PREISVERSION_BE02 }).endsummeEuro).toBe(326);
    expect(rabatteAufPostenAnwenden(posten326, [fmLauf], MONAT, { preisversion: PREISVERSION_BE02, imVerlaengerungszeitraum: true }).endsummeEuro).toBe(0);
    const konflikt = rabatteAufPostenAnwenden(posten326, [fmPreis, fmLauf], MONAT, { preisversion: PREISVERSION_BE02 });
    expect(konflikt.doppelteVerguenstigungAbgelehnt).toBe(true);
    expect(konflikt.endsummeEuro).toBe(326);

    /* 4. aktionspaket verdrängt keinen Enterprise-Inklusivplatz und löst Aliase (pflegeeinrichtungen -> pflege) */
    const aktInd = konditionValidieren({ mandantId: "m1", art: "aktionspaket", paketId: "industrie", gueltigAb: "2027-06-01", gueltigBis: "2027-06-30", begruendung: "Inklusiv-Test" }).kondition;
    const aktPfl = konditionValidieren({ mandantId: "m1", art: "aktionspaket", paketId: "pflegeeinrichtungen", gueltigAb: "2027-06-01", gueltigBis: "2027-06-30", begruendung: "Alias-Test" }).kondition;
    const ergAkt = rabatteAufPostenAnwenden(
      [...zeilen, { text: "Pflegeeinrichtungen", art: "paket", paketId: "pflegeeinrichtungen", betragEuro: 49 }],
      [aktInd, aktPfl],
      MONAT,
      { preisversion: PREISVERSION_BE02 },
    );
    expect(ergAkt.posten.find((p) => p.paketId === "industrie").hinweise.some((h) => h.includes("unverdrängt"))).toBe(true);
    expect(ergAkt.posten.find((p) => p.paketId === "pflegeeinrichtungen").endbetragEuro).toBe(0);
    expect(ergAkt.posten.find((p) => p.paketId === "sicherheit").endbetragEuro).toBe(99);

    /* 5. Volle Parität preisRechnen <-> rabatteAufPostenAnwenden für BE-02 (alle 7 rabattfähigen + intelligence) */
    const pr = preisRechnen(PREISVERSION_BE02, {
      tarif: "basis",
      planer: 3,
      betriebsleiter: 2,
      standortPersonen: [10, 10],
      pakete: ["sicherheit"],
      addons: ["branding"],
      support: "premium",
      intelligence: "intelligence",
      zahlweise: "jahr",
      stichtag: STICHTAG,
    });
    const prPosten = postenAusPreisRechnung(pr);
    const prBasis = basisKonditionenAusPreis({ rechnung: pr, gestaltung: { herkunft: "tarif" } }, MONAT);
    const prErg = rabatteAufPostenAnwenden(prPosten, prBasis, MONAT, { preisversion: PREISVERSION_BE02 });
    expect(Math.round(prErg.rabattBetragEuro * 100)).toBe(Math.round(pr.rabatt.betrag * 100));
    expect(Math.round(prErg.endsummeEuro * 100)).toBe(Math.round(pr.gesamt * 100));
  });

  describe("POST /api/rabatte/vorschau — raumfremder Betreiber & kalter Preis-Cache (Bugfix ID 62)", () => {
    let wurzel, store, btToken, btCode;

    beforeAll(async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(JETZT));
      wurzel = await mkdtemp(path.join(tmpdir(), "centric-prod23-rab-"));
      process.env.CENTRIC_DATEN = wurzel;
      process.env.CENTRIC_ABLAGE = "dateien";
      process.env.CENTRIC_PFEFFER = ["nur-zum-pruefen", "prod23-rab", "0123456789abcdef"].join("-");
      const { getStore } = await import("../server/lib/ablage.mjs");
      const B = await import("../server/lib/bestand.mjs");
      const K = await import("../server/lib/konten.mjs");
      const ZF = await import("../server/lib/zweifaktor.mjs");
      const BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
      const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
      store = getStore({ name: "centric", consistency: "strong" });

      await B.bestandSchreiben(store, "betreiber-raum", { version: 9, mandanten: [] }, { durch: "PROD23" });
      await B.bestandSchreiben(store, "kunden-raum-27", {
        version: 9,
        mandanten: [
          { id: "m-2027-rem", name: "Kunde 2027 Remote", tarif: "basis", preisversion: PREISVERSION_2027, personen: [], einheiten: [], dienstarten: [] },
          { id: "m-dyn-rem", name: "Kunde Dynamisch 2027", tarif: "basis", preisversion: DYN_2027_ID, personen: [], einheiten: [], dienstarten: [] },
          { id: "m-doppelt", name: "Kunde Doppelt A", tarif: "basis", preisversion: PREISVERSION_2027, personen: [], einheiten: [], dienstarten: [] },
        ],
      }, { durch: "PROD23" });
      await B.bestandSchreiben(store, "kunden-raum-b", {
        version: 9,
        mandanten: [
          { id: "m-doppelt", name: "Kunde Doppelt B", tarif: "basis", preisversion: PREISVERSION_1219, personen: [], einheiten: [], dienstarten: [] },
        ],
      }, { durch: "PROD23" });
      await store.setJSON(PREISVERWALTUNG_VERSIONEN_KEY, {
        [DYN_2027_ID]: { status: "aktiv", gueltigAb: "2027-06-01", daten: dynamischePreisdaten(DYN_2027_ID, "2027-06-01") },
      });
      await store.setJSON(PREISVERWALTUNG_AKTIV_KEY, { versionId: DYN_2027_ID });

      const btKey = "prod23-bt";
      await K.kontoSchreiben(store, btKey, {
        bestand: "betreiber-raum", name: "Betreiber-P23", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
        angelegt: "2026-12-24T00:00:00.000Z",
      });
      const fid = BZ.betreiberZweifaktorId(btKey);
      const ein = await ZF.zweifaktorBeginnen(store, fid, { name: "Betreiber-P23" });
      const geheim = ZF.base32Dekodieren(ein.geheimnis);
      let ms = Date.now();
      await ZF.zweifaktorBestaetigen(store, fid, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
      btCode = () => { ms += 30_000; vi.setSystemTime(new Date(ms)); return ZF.hotp(geheim, ZF.schrittZu(ms)); };
      btToken = (await sitzungAnlegen({
        bestand: "betreiber-raum", name: "Betreiber-P23", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
        konto: btKey, zweifaktor: true,
      }, 24 * 3600 * 1000)).token;

      for (const [mandantId, raum] of [
        ["m-2027-rem", "kunden-raum-27"],
        ["m-dyn-rem", "kunden-raum-27"],
        ["m-doppelt", "kunden-raum-27"],
      ]) {
        const res = await rabatteBehandeln(reqJson("/api/rabatte", {
          method: "POST",
          token: btToken,
          body: {
            mandantId,
            raum,
            art: "prozentnachlass",
            prozent: 20,
            anwendungsbereich: "gesamt",
            gueltigAb: "2027-01-01",
            gueltigBis: "2027-12-31",
            begruendung: "PROD-23 Testrabatt",
            zweifaktor: btCode(),
          },
        }), { store, jetztIso: JETZT });
        expect(res.status, mandantId).toBe(201);
      }
    });

    afterAll(async () => {
      vi.useRealTimers();
      if (wurzel) await rm(wurzel, { recursive: true, force: true });
    });

    it("berechnet 65,20 € Rabatt (kein +47,40 € Overbilling) für Kunden in fremdem Raum & kaltem Cache; bleibt bei mehrdeutig/unbekannt fail-closed", async () => {
      /* Explizites raum: "kunden-raum-27" */
      const rExplizit = await (await rabatteBehandeln(reqJson("/api/rabatte/vorschau", {
        method: "POST",
        token: btToken,
        body: { mandantId: "m-2027-rem", raum: "kunden-raum-27", abrechnungsMonat: MONAT, posten: posten326 },
      }), { store, jetztIso: JETZT })).json();
      expect(rExplizit.rabattBetragEuro).toBe(65.2);
      expect(rExplizit.endsummeEuro).toBe(260.8);

      /* Ohne raum (eindeutiger Kunde in kunden-raum-27) */
      const rOhneRaum = await (await rabatteBehandeln(reqJson("/api/rabatte/vorschau", {
        method: "POST",
        token: btToken,
        body: { mandantId: "m-2027-rem", abrechnungsMonat: MONAT, posten: posten326 },
      }), { store, jetztIso: JETZT })).json();
      expect(rOhneRaum.rabattBetragEuro).toBe(65.2);
      expect(rOhneRaum.endsummeEuro).toBe(260.8);

      /* Kalter Preis-Cache + dynamische Version 2027-06-01 im Store */
      preisCacheInvalidieren();
      const rDyn = await rabatteBehandeln(reqJson("/api/rabatte/vorschau", {
        method: "POST",
        token: btToken,
        body: { mandantId: "m-dyn-rem", raum: "kunden-raum-27", abrechnungsMonat: MONAT, preisversion: DYN_2027_ID, posten: posten326 },
      }), { store, jetztIso: JETZT });
      expect(rDyn.status).toBe(200);
      const jDyn = await rDyn.json();
      expect(jDyn.rabattBetragEuro).toBe(65.2);
      expect(jDyn.endsummeEuro).toBe(260.8);

      /* Mehrdeutige mandantId ohne raum -> fail-closed historisch (kein Raten zwischen Räumen) */
      const rMehrdeutig = await (await rabatteBehandeln(reqJson("/api/rabatte/vorschau", {
        method: "POST",
        token: btToken,
        body: { mandantId: "m-doppelt", abrechnungsMonat: MONAT, preisversion: PREISVERSION_2027, posten: posten326 },
      }), { store, jetztIso: JETZT })).json();
      expect(rMehrdeutig.rabattBetragEuro).toBe(17.8);
      expect(rMehrdeutig.endsummeEuro).toBe(308.2);
    });

    it("schließt fail-closed bei Store-Fehler in preisverwaltung:versionen (rabatte /vorschau 503, tarifwechsel /vormerken 503, tarifwechselStichtagPruefen)", async () => {
      const writes = [];
      const fehlerStore = Object.assign(Object.create(store), {
        async get(k, opts) {
          if (k === PREISVERWALTUNG_VERSIONEN_KEY) {
            throw new Error("preisverwaltung store unavailable");
          }
          return store.get(k, opts);
        },
        async setJSON(k, v, opts) {
          writes.push({ k, v });
          return store.setJSON(k, v, opts);
        },
      });
      const vorherZustand = await store.get(TARIFWECHSEL_ZUSTAND_KEY);

      preisCacheInvalidieren();
      const rRab = await rabatteBehandeln(reqJson("/api/rabatte/vorschau", {
        method: "POST",
        token: btToken,
        body: { mandantId: "m-2027-rem", raum: "kunden-raum-27", abrechnungsMonat: MONAT, posten: posten326 },
      }), { store: fehlerStore, jetztIso: JETZT });
      expect(rRab.status).toBe(503);
      expect(await rRab.json()).toEqual({ fehler: "Preisverwaltung gerade nicht verfügbar." });

      preisCacheInvalidieren();
      const rTw = await tarifwechselBehandeln(reqJson("/api/tarifwechsel/vormerken", {
        method: "POST",
        token: btToken,
        body: {
          mandantId: "m-2027-rem",
          bestand: "kunden-raum-27",
          tarif: "basis",
          preisversion: PREISVERSION_2027,
          kennzahlen: { aktiveMitarbeiter: 60, standorte: 1 },
          stichtag: STICHTAG,
        },
      }), { store: fehlerStore });
      expect(rTw.status).toBe(503);
      expect(await rTw.json()).toEqual({ fehler: "Preisverwaltung gerade nicht verfügbar." });

      preisCacheInvalidieren();
      const stErg = await tarifwechselStichtagPruefen(fehlerStore, {
        stichtag: "2027-07-01",
        systemLauf: true,
        auditFn: async () => {},
        bestandLesenFn: async () => {
          throw new Error("darf bei Preis-Cache-Fehler nicht gelesen werden");
        },
      });
      expect(stErg).toEqual({
        ok: false,
        status: 503,
        fehler: "preisverwaltung_nicht_verfuegbar",
        angewendet: [],
        klaerungErforderlich: [],
        verworfen: [],
        unveraendert: [],
      });
      expect(writes).toEqual([]);
      expect(await store.get(TARIFWECHSEL_ZUSTAND_KEY)).toEqual(vorherZustand);
    });

    it("weist in findeVersionInRaum ungültige Raumnamen mit ':', Leerzeichen oder '.' fail-closed ab", async () => {
      const boeseRaeume = ["raum:boese", "raum leer", "."];
      const geleseneSchluessel = [];
      const gefaelschterBestand = {
        version: 9,
        mandanten: [
          { id: "m-bad-raum", name: "Bad Raum", tarif: "basis", preisversion: PREISVERSION_2027, personen: [] },
        ],
      };
      const spyStore = Object.assign(Object.create(store), {
        async get(k, opts) {
          geleseneSchluessel.push(k);
          for (const br of boeseRaeume) {
            if (k === `kern:${br}` || k === `bestand:${br}`) {
              return structuredClone(gefaelschterBestand);
            }
          }
          return store.get(k, opts);
        },
        async getWithMetadata(k, opts) {
          geleseneSchluessel.push(k);
          for (const br of boeseRaeume) {
            if (k === `kern:${br}` || k === `bestand:${br}`) {
              return { data: structuredClone(gefaelschterBestand), etag: "fake-etag", metadata: {} };
            }
          }
          return store.getWithMetadata(k, opts);
        },
        async getMetadata(k) {
          geleseneSchluessel.push(k);
          return store.getMetadata(k);
        },
      });

      for (const badRaum of boeseRaeume) {
        geleseneSchluessel.length = 0;
        const res = await rabatteBehandeln(reqJson("/api/rabatte/vorschau", {
          method: "POST",
          token: btToken,
          body: {
            mandantId: "m-bad-raum",
            raum: badRaum,
            abrechnungsMonat: MONAT,
            basisKonditionen: [{ id: "preismodell:rev05", art: "prozentnachlass", prozent: 20, anwendungsbereich: "gesamt" }],
            posten: posten326,
          },
        }), { store: spyStore, jetztIso: JETZT });
        expect(res.status, badRaum).toBe(200);
        const json = await res.json();
        expect(json.rabattBetragEuro, badRaum).toBe(17.8);
        expect(json.endsummeEuro, badRaum).toBe(308.2);
        expect(geleseneSchluessel, badRaum).not.toContain(`kern:${badRaum}`);
        expect(geleseneSchluessel, badRaum).not.toContain(`bestand:${badRaum}`);
        expect(geleseneSchluessel, badRaum).not.toContain(`stand:${badRaum}:aktuell`);
      }

      /* Kontrollprobe: regulärer Raumname bleibt auflösbar */
      const rOk = await (await rabatteBehandeln(reqJson("/api/rabatte/vorschau", {
        method: "POST",
        token: btToken,
        body: { mandantId: "m-2027-rem", raum: "kunden-raum-27", abrechnungsMonat: MONAT, posten: posten326 },
      }), { store: spyStore, jetztIso: JETZT })).json();
      expect(rOk.rabattBetragEuro).toBe(65.2);
    });
  });
});

describe("PROD-23 (2) IDs 59, 08.03, 07.03: Tarif-Enforcement, Shadow-PII-Schutz & dynamische 2027-*-Regeln", () => {
  it("hält harte Produktions-Gates geschlossen und wechselt protokoll -> strikt sauber inkl. Free-Pilot-Schutz", async () => {
    expect(tarifDurchsetzungModus({})).toBe("protokoll");
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(AKTUELLE_PREISVERSION).toBe(PREISVERSION_BE02);

    const pilotBetrieb = {
      id: "m-pilot-p23",
      name: "Geheim Pilot GmbH",
      tarif: "basis",
      preisversion: PREISVERSION_BE02,
      pakete: ["sicherheit"],
      preisgestaltung: {
        pilot: { seit: "2027-05-01", von: "Betreiber", grund: "Pilotphase" },
      },
    };
    const store = memStore();
    const sitzung = { rolle: "leitung", bestand: "raum-p23" };

    /* Free-Pilot in strikt: gebuchtes Paket (M2), Intelligence (R16), DSGVO, Entfernen & BR-Governance bleiben frei */
    process.env.CENTRIC_TARIFDURCHSETZUNG = "strikt";
    for (const [nr, extra] of [
      ["M2", {}],
      ["R16", {}],
      ["dsgvo", {}],
      ["T6", { modus: "entfernen" }],
      ["R6", { rolle: "betriebsrat" }],
    ]) {
      const erg = await tarifWegPruefen({
        store,
        s: { ...sitzung, ...(extra.rolle ? { rolle: extra.rolle } : {}) },
        betrieb: pilotBetrieb,
        funktionsNr: nr,
        modus: extra.modus || "nutzen",
        stichtag: STICHTAG,
        protokollFn: null,
      });
      expect(erg.ok, `pilot strikt ${nr}`).toBe(true);
    }

    /* Priority-Support bleibt auch in strikt und für Pilot hart gesperrt */
    const prio = pruefeTarifZugriff({
      betrieb: { ...pilotBetrieb, tarif: "corporate" },
      funktionsNr: "priority",
      stichtag: STICHTAG,
      durchsetzung: "strikt",
    });
    expect(prio.blockiert).toBe(true);
    expect(prio.status).toBe(403);

    /* 403-Antwort leakt keine Mandantennamen oder IDs */
    const blockedT6 = await tarifWegPruefen({
      store,
      s: sitzung,
      betrieb: pilotBetrieb,
      funktionsNr: "T6",
      stichtag: STICHTAG,
      protokollFn: null,
    });
    expect(blockedT6.ok).toBe(false);
    expect(blockedT6.response.status).toBe(403);
    const bodyText = await blockedT6.response.text();
    expect(bodyText).not.toContain("m-pilot-p23");
    expect(bodyText).not.toContain("Geheim Pilot GmbH");
  });

  it("lässt keinerlei PII, Query-Strings, Mandanten-IDs oder Freitext in Shadow-Events, Zähler oder Protokollzeilen durch", async () => {
    const geheimnisse = [
      "max.mueller@beispiel.de",
      "m-geheim-kunde-99",
      "pers-id-4711",
      "FREITEXT_TOKEN_XYZ",
      "custom-verfahren-secret",
    ];
    const rohErgebnis = {
      waereBlockiert: true,
      blockiert: false,
      funktionsNr: "max.mueller@beispiel.de",
      code: "FREITEXT_TOKEN_XYZ",
      tarif: "m-geheim-kunde-99",
      versionId: "bad/version?secret=1",
      stufe: 7,
      durchsetzung: "ungueltig",
    };

    const ev = tarifShadowEreignis(rohErgebnis, {
      pfad: "/api/betriebsmittel?mandantId=m-geheim-kunde-99&email=max.mueller@beispiel.de",
      rolle: "pers-id-4711:admin",
    });
    expect(ev).toEqual({
      ereignis: "tarif-shadow-waere-blockiert",
      funktionsNr: null,
      code: "SONSTIGER_CODE",
      stufe: 7,
      versionId: null,
      tarif: null,
      durchsetzung: "protokoll",
      pfad: null,
      rolle: null,
    });

    const logs = [];
    const protokollFn = async (...args) => {
      logs.push({ art: args[0], kennung: args[1], ausgang: args[2], zusatz: args[3], ...args[4], zeit: JETZT });
    };
    await tarifShadowErfassen(rohErgebnis, {
      art: "max.mueller@beispiel.de",
      pfad: "/api/betriebsmittel?email=max.mueller@beispiel.de",
      rolle: "pers-id-4711:admin",
      verfahren: "custom-verfahren-secret",
      protokollFn,
    });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      art: "lesen",
      kennung: "tarif-shadow",
      ausgang: "waere-blockiert",
      zusatz: "Tarifzugriff unbekannt (SONSTIGER_CODE) [shadow]",
    });
    const zaehler = tarifShadowZaehler();
    expect(zaehler).toEqual({ "unbekannt|SONSTIGER_CODE|unbekannt": 1 });
    const ausw = tarifShadowAuswertung(logs, { zaehler, durchsetzung: "protokoll" });
    const ber = tarifDurchsetzungBereitschaft(logs, { zaehler, durchsetzung: "protokoll", beobachtungsTage: 20, betreiberFreigabe: true });
    expect(ber.bereit).toBe(false);
    expect(ber.fehlend).toContain("SHADOW_BEFUNDE_OFFEN");

    const gesamtJson = JSON.stringify({ ev, logs, zaehler, ausw, ber });
    for (const g of geheimnisse) {
      expect(gesamtJson, g).not.toContain(g);
    }
  });

  it("07.03 (Betriebsmittel / T6) & 59 (Tarifverwaltung): historische 2026-12-19 vs. 2026-12-21 / BE-02 / benannte dynamische Version v2027-sommer", async () => {
    const store = memStore({
      [PREISVERWALTUNG_VERSIONEN_KEY]: {
        [DYN_BENANNT_ID]: {
          status: "aktiv",
          gueltigAb: "2027-06-01",
          daten: dynamischePreisdaten(DYN_BENANNT_ID, "2027-06-01"),
        },
      },
      [PREISVERWALTUNG_AKTIV_KEY]: { versionId: DYN_BENANNT_ID },
      [TARIFWECHSEL_ZUSTAND_KEY]: {
        mandanten: {
          "raum-dyn::m-dyn-tw": {
            mandantId: "m-dyn-tw",
            bestand: "raum-dyn",
            tarif: "basis",
            preisversion: DYN_BENANNT_ID,
            vorgemerkt: {
              id: "vm1",
              vonTarif: "basis",
              zielTarif: "pro",
              grund: "ma_grenze",
              wirksamAb: "2027-07-01",
              version: DYN_BENANNT_ID,
              kennzahlen: { aktiveMitarbeiter: 60, standorte: 1 },
            },
            rueckgangHinweis: null,
            klaerungOffen: false,
            historie: [],
          },
        },
        audit: [],
      },
      "kern:raum-dyn": {
        version: 9,
        mandanten: [
          {
            id: "m-dyn-tw",
            tarif: "basis",
            preisversion: DYN_BENANNT_ID,
            personen: Array.from({ length: 60 }, (_, i) => ({
              id: `p${i}`,
              status: "aktiv",
              eintritt: "2026-01-01",
            })),
            standorte: [{ id: "s1", name: "S1" }],
            einheiten: [{ id: "e1", standortId: "s1" }],
          },
        ],
      },
    });

    /* 1. Historisches 2026-12-19 basis -> Bestandsschutz auf T6 / betriebsmittel */
    expect(pruefeTarifZugriff({
      betrieb: { id: "m-alt", tarif: "basis", preisversion: PREISVERSION_1219 },
      funktionsNr: "T6",
      stichtag: STICHTAG,
      durchsetzung: "strikt",
    })).toMatchObject({ erlaubt: true, grund: "bestandsschutz", stufe: 5 });

    /* 2. Ab 2026-12-21 / BE-02 / v2027-sommer -> T6 & betriebsmittel ab pro */
    preisCacheAktualisieren({
      versionen: {
        [DYN_BENANNT_ID]: { status: "aktiv", gueltigAb: "2027-06-01", daten: dynamischePreisdaten(DYN_BENANNT_ID, "2027-06-01") },
      },
      aktivVersionId: DYN_BENANNT_ID,
    });
    for (const vid of [PREISVERSION_2027, PREISVERSION_BE02, DYN_BENANNT_ID]) {
      for (const fn of ["T6", "betriebsmittel"]) {
        expect(pruefeTarifZugriff({
          betrieb: { id: "m-neu", tarif: "basis", preisversion: vid },
          funktionsNr: fn,
          stichtag: STICHTAG,
          durchsetzung: "protokoll",
        }), `${vid}/${fn} proto`).toMatchObject({ erlaubt: true, waereBlockiert: true, code: TARIF_FEHLERCODES.NICHT_ENTHALTEN });
        expect(pruefeTarifZugriff({
          betrieb: { id: "m-neu", tarif: "basis", preisversion: vid },
          funktionsNr: fn,
          stichtag: STICHTAG,
          durchsetzung: "strikt",
        }), `${vid}/${fn} strikt`).toMatchObject({ erlaubt: false, blockiert: true, status: 403 });
        expect(pruefeTarifZugriff({
          betrieb: { id: "m-neu", tarif: "pro", preisversion: vid },
          funktionsNr: fn,
          stichtag: STICHTAG,
          durchsetzung: "strikt",
        }), `${vid}/${fn} pro`).toMatchObject({ erlaubt: true, blockiert: false });
      }
    }

    /* 3. tarifwechselStichtagPruefen mit kaltem Preis-Cache & benannter dynamischer Version -> klaerungErforderlich */
    const dynBestand = {
      version: 9,
      mandanten: [
        {
          id: "m-dyn-tw",
          tarif: "basis",
          preisversion: DYN_BENANNT_ID,
          personen: Array.from({ length: 60 }, (_, i) => ({
            id: `p${i}`,
            status: "aktiv",
            eintritt: "2026-01-01",
          })),
          standorte: [{ id: "s1", name: "S1" }],
          einheiten: [{ id: "e1", standortId: "s1" }],
        },
      ],
    };
    preisCacheInvalidieren();
    const twErg = await tarifwechselStichtagPruefen(store, {
      stichtag: "2027-07-01",
      systemLauf: true,
      auditFn: async () => {},
      bestandLesenFn: async (_s, r) => (r === "raum-dyn" ? { bestand: dynBestand, stand: 1 } : null),
    });
    expect(twErg.ok).toBe(true);
    expect(twErg.angewendet).toEqual([]);
    expect(twErg.unveraendert).toEqual([]);
    expect(twErg.klaerungErforderlich).toHaveLength(1);
    expect(twErg.klaerungErforderlich[0]).toMatchObject({
      mandantId: "m-dyn-tw",
      tarif: "basis",
      zielTarif: "pro",
      grund: "ma_grenze",
    });
  });
});
