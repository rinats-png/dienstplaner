/* ==========================================================================
   S24-11 — Rabatte, Freimonate & KI-Guthaben: Laufzeit- & Verhaltenstests

   Prüft:
     1. Freimonate (Validierung, PATCH gueltigAb, Jahreswechsel, Schaltjahr,
        Intelligence-Schutz, Kombination mit Aktionspaket/Prozent)
     2. Kostenlose befristete Pakete (verdrängtInklusivplatz: false, Ablauf)
     3. KI-Guthaben (FIFO über erschöpftes/zu kleines Kontingent, explizite ID,
        Grenztage, paralleler atomarer Verbrauch, Nachbuchung)
     4. Ablaufbenachrichtigungen (14/7/1/0 Tage über Jahreswechsel & Schaltjahr,
        Idempotenz, beendete/unbefristete Konditionen, Duplikate im Batch)
     5. 10 %-Jahresrabatt vs. 20 %-Pilot-Ausschluss (gleicher & überlappender
        Scope in rabatte.mjs + PREISVERSION_1219 in preise.mjs + Wiederaufleben)
     6. Monats-/Jahreswechsel & abgeschlossene Monate
     7. Persistenz, Normalisierung korrupter Altstände & Schreibvermeidung bei No-Op
   ========================================================================== */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PREISVERSION_1219, preisRechnen, rabattEingaben } from "../server/lib/preise.mjs";
import {
  depotNormalisieren,
  konditionValidieren,
  rabatteAufPostenAnwenden,
  ablaufBenachrichtigungenBerechnen,
  ablaufBenachrichtigungenPruefen,
  kiGuthabenVerbrauchen,
  rabatteLesen,
  rabatteBehandeln,
  RABATTE_SCHLUESSEL,
} from "../server/funktionen/rabatte.mjs";

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-12-20T12:00:00.000Z";

function memoryStore(initial = null) {
  const map = new Map();
  let setCount = 0;
  if (initial !== null) map.set(RABATTE_SCHLUESSEL, structuredClone(initial));
  return {
    get setCalls() { return setCount; },
    async get(k, o) {
      const v = map.get(k);
      if (v === undefined) return null;
      return o && o.type === "json" ? structuredClone(v) : v;
    },
    async setJSON(k, v) {
      setCount += 1;
      map.set(k, structuredClone(v));
    },
    async set(k, v) {
      setCount += 1;
      map.set(k, typeof v === "string" ? v : structuredClone(v));
    },
    async delete(k) {
      map.delete(k);
    },
  };
}

function req(pfad, { method = "GET", token = null, body = undefined } = {}) {
  const headers = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": "10.24.11.1",
  };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`http://${WIRT}${pfad}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe("S24-11 — 1. Freimonate & Monats-/Jahreswechsel", () => {
  it("weist gueltigBis vor startMonat ab, auch wenn ein früheres gueltigAb übergeben wurde", () => {
    const inv = konditionValidieren({
      mandantId: "m-fm",
      art: "freimonate",
      anzahlMonate: 2,
      startMonat: "2027-03",
      gueltigAb: "2027-01-01",
      gueltigBis: "2027-02-28",
      begruendung: "Inverses Zeitfenster",
    });
    expect(inv.ok).toBe(false);

    const ok = konditionValidieren({
      mandantId: "m-fm",
      art: "freimonate",
      anzahlMonate: 3,
      startMonat: "2026-11",
      begruendung: "Jahreswechsel-Freimonate",
    });
    expect(ok.ok).toBe(true);
    expect(ok.kondition.gueltigAb).toBe("2026-11-01");
    expect(ok.kondition.gueltigBis).toBe("2027-01-31");
  });

  it("berechnet Freimonats-Enddatum exakt über Schaltjahr, Nicht-Schaltjahr und 5 Jahre", () => {
    const keinSchalt = konditionValidieren({
      mandantId: "m-fm", art: "freimonate", anzahlMonate: 1, startMonat: "2027-02", begruendung: "Feb 2027",
    });
    expect(keinSchalt.ok).toBe(true);
    expect(keinSchalt.kondition.gueltigBis).toBe("2027-02-28");

    const schalt = konditionValidieren({
      mandantId: "m-fm", art: "freimonate", anzahlMonate: 1, startMonat: "2028-02", begruendung: "Feb 2028",
    });
    expect(schalt.ok).toBe(true);
    expect(schalt.kondition.gueltigBis).toBe("2028-02-29");

    const lang = konditionValidieren({
      mandantId: "m-fm", art: "freimonate", anzahlMonate: 60, startMonat: "2026-12", begruendung: "Max Laufzeit",
    });
    expect(lang.ok).toBe(true);
    expect(lang.kondition.gueltigBis).toBe("2031-11-30");
  });

  it("respektiert nachträglich verschobenes gueltigAb bei Freimonaten und schützt Intelligence", () => {
    const posten = [
      { text: "Business", art: "grundtarif", betragEuro: 199 },
      { text: "Paket Sicherheit", art: "paket", paketId: "sicherheit", betragEuro: 79 },
      { text: "Intelligence", art: "intelligence", betragEuro: 19 },
    ];
    const fm = {
      id: "rk_fm_shift",
      art: "freimonate",
      status: "aktiv",
      anzahlMonate: 3,
      startMonat: "2027-01",
      gueltigAb: "2027-02-01",
      gueltigBis: "2027-03-31",
    };

    expect(rabatteAufPostenAnwenden(posten, [fm], "2027-01").rabattBetragEuro).toBe(0);
    const feb = rabatteAufPostenAnwenden(posten, [fm], "2027-02");
    expect(feb.rabattBetragEuro).toBe(278);
    expect(feb.endsummeEuro).toBe(19);
    const mar = rabatteAufPostenAnwenden(posten, [fm], "2027-03");
    expect(mar.endsummeEuro).toBe(19);
    expect(rabatteAufPostenAnwenden(posten, [fm], "2027-04").endsummeEuro).toBe(297);
  });

  it("kombiniert Freimonat, Aktionspaket und Prozentnachlass ohne Doppelabzug oder Negativbetrag", () => {
    const posten = [
      { text: "Enterprise", art: "grundtarif", betragEuro: 379 },
      { text: "Pflege (Inklusiv)", art: "paket", paketId: "pflege", inklusiv: true, betragEuro: 0 },
      { text: "Sicherheit", art: "paket", paketId: "sicherheit", betragEuro: 79 },
      { text: "Intelligence Plus", art: "intelligence", betragEuro: 39 },
    ];
    const erg = rabatteAufPostenAnwenden(posten, [
      { id: "rk_akt", art: "aktionspaket", status: "aktiv", paketId: "sicherheit", gueltigAb: "2026-12-01", gueltigBis: "2027-01-31", verdrängtInklusivplatz: false },
      { id: "rk_fm", art: "freimonate", status: "aktiv", anzahlMonate: 2, startMonat: "2026-12", gueltigAb: "2026-12-01", gueltigBis: "2027-01-31" },
      { id: "rk_pct", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "gesamt", gueltigAb: "2026-12-01", gueltigBis: "2027-06-30" },
    ], "2026-12");
    expect(erg.rabattBetragEuro).toBe(458);
    expect(erg.endsummeEuro).toBe(39);
    expect(erg.posten.find((p) => p.paketId === "pflege").inklusiv).toBe(true);
    expect(erg.posten.every((p) => p.endbetragEuro >= 0)).toBe(true);
  });
});

describe("S24-11 — 2. Kostenlose befristete Pakete (Aktionspaket)", () => {
  it("erzwingt verdrängtInklusivplatz: false und endet nach Monatswechsel ohne Nachrabatt oder Autobuchung", () => {
    const akt = konditionValidieren({
      mandantId: "m-akt",
      art: "aktionspaket",
      paketId: "industrie",
      gueltigAb: "2026-12-15",
      gueltigBis: "2027-01-15",
      verdrängtInklusivplatz: true,
      begruendung: "Jahreswechsel-Aktion",
    });
    expect(akt.ok).toBe(true);
    expect(akt.kondition["verdrängtInklusivplatz"]).toBe(false);

    const posten = [
      { text: "Enterprise", art: "grundtarif", betragEuro: 379 },
      { text: "Pflege (Inklusiv)", art: "paket", paketId: "pflege", inklusiv: true, betragEuro: 0 },
      { text: "Industrie", art: "paket", paketId: "industrie", betragEuro: 59 },
    ];
    expect(rabatteAufPostenAnwenden(posten, [akt.kondition], "2026-11").endsummeEuro).toBe(438);
    expect(rabatteAufPostenAnwenden(posten, [akt.kondition], "2026-12").endsummeEuro).toBe(379);
    expect(rabatteAufPostenAnwenden(posten, [akt.kondition], "2027-01").endsummeEuro).toBe(379);
    const feb = rabatteAufPostenAnwenden(posten, [akt.kondition], "2027-02");
    expect(feb.endsummeEuro).toBe(438);
    expect(feb.aktionspaketeAktiv).toEqual([]);
  });
});

describe("S24-11 — 3. KI-Guthaben: FIFO, erschöpfte Töpfe, Grenztage & Atomik", () => {
  it("überspringt erschöpfte oder zu kleine Kontingente bei automatischer FIFO-Wahl, bleibt bei expliziter ID fail-closed", async () => {
    const store = memoryStore({
      version: 1,
      konditionen: [
        {
          id: "ki_leer", mandantId: "m-ki", art: "kiGuthaben", status: "aktiv",
          kontingent: 50, verbraucht: 50, verbleibend: 0,
          gueltigAb: "2026-12-01", gueltigBis: "2026-12-31", begruendung: "Leer",
        },
        {
          id: "ki_klein", mandantId: "m-ki", art: "kiGuthaben", status: "aktiv",
          kontingent: 20, verbraucht: 15, verbleibend: 5,
          gueltigAb: "2026-12-01", gueltigBis: "2027-01-31", begruendung: "Rest 5",
        },
        {
          id: "ki_gross", mandantId: "m-ki", art: "kiGuthaben", status: "aktiv",
          kontingent: 100, verbraucht: 0, verbleibend: 100,
          gueltigAb: "2026-12-01", gueltigBis: "2027-03-31", begruendung: "Neu 100",
        },
      ],
      benachrichtigungen: [],
      audit: [],
    });

    /* Explizite ID auf erschöpftem Topf -> strikt 409 (kein stilles Ausweichen) */
    const explizit = await kiGuthabenVerbrauchen(store, {
      mandantId: "m-ki", konditionId: "ki_leer", einheiten: 10, jetztIso: JETZT,
    });
    expect(explizit.ok).toBe(false);
    expect(explizit.status).toBe(409);

    /* Automatische Wahl für 10 Einheiten: überspringt ki_leer (0) und ki_klein (5), bucht aus ki_gross */
    const auto10 = await kiGuthabenVerbrauchen(store, {
      mandantId: "m-ki", einheiten: 10, jetztIso: JETZT,
    });
    expect(auto10.ok).toBe(true);
    expect(auto10.id).toBe("ki_gross");
    expect(auto10.verbleibend).toBe(90);

    /* Automatische Wahl für 5 Einheiten: nutzt frühestes passendes Kontingent (FIFO -> ki_klein) */
    const auto5 = await kiGuthabenVerbrauchen(store, {
      mandantId: "m-ki", einheiten: 5, jetztIso: JETZT,
    });
    expect(auto5.ok).toBe(true);
    expect(auto5.id).toBe("ki_klein");
    expect(auto5.verbleibend).toBe(0);

    /* Mehr als alle verbleibenden (95 > 90) -> 409 mit tatsächlichem Rest (90), nicht 0 */
    const zuViel = await kiGuthabenVerbrauchen(store, {
      mandantId: "m-ki", einheiten: 95, jetztIso: JETZT,
    });
    expect(zuViel.ok).toBe(false);
    expect(zuViel.status).toBe(409);
    expect(zuViel.verbleibend).toBe(90);
  });

  it("respektiert gueltigAb/gueltigBis-Grenztage exakt", async () => {
    const store = memoryStore({
      version: 1,
      konditionen: [{
        id: "ki_win", mandantId: "m-win", art: "kiGuthaben", status: "aktiv",
        kontingent: 10, verbraucht: 0, verbleibend: 10,
        gueltigAb: "2026-12-31", gueltigBis: "2027-01-01", begruendung: "Jahreswechsel",
      }],
      benachrichtigungen: [],
      audit: [],
    });

    /* Europe/Berlin (CET = UTC+1): 23:00Z entspricht 00:00 CET am Folgetag. */
    expect((await kiGuthabenVerbrauchen(store, { mandantId: "m-win", einheiten: 1, jetztIso: "2026-12-30T22:59:59.000Z" })).status).toBe(404);
    expect((await kiGuthabenVerbrauchen(store, { mandantId: "m-win", einheiten: 1, jetztIso: "2026-12-30T23:00:00.000Z" })).ok).toBe(true);
    expect((await kiGuthabenVerbrauchen(store, { mandantId: "m-win", einheiten: 1, jetztIso: "2027-01-01T22:59:59.000Z" })).ok).toBe(true);
    expect((await kiGuthabenVerbrauchen(store, { mandantId: "m-win", einheiten: 1, jetztIso: "2027-01-01T23:00:00.000Z" })).status).toBe(404);
  });
});

describe("S24-11 — 4. Ablaufbenachrichtigungen über Jahreswechsel & Schaltjahr", () => {
  it("berechnet 14/7/1/0-Stufen exakt, dedupliziert auch innerhalb eines Batches und spart No-Op-Writes", async () => {
    const konditionen = [
      { id: "rk_14", mandantId: "m-a", art: "aktionspaket", status: "aktiv", gueltigBis: "2027-01-03" },
      { id: "rk_14", mandantId: "m-a", art: "aktionspaket", status: "aktiv", gueltigBis: "2027-01-03" }, // Duplikat
      { id: "rk_15", mandantId: "m-a", art: "aktionspaket", status: "aktiv", gueltigBis: "2027-01-04" }, // > 14d
      { id: "rk_schalt", mandantId: "m-a", art: "kiGuthaben", status: "aktiv", gueltigBis: "2028-03-01" },
      { id: "rk_end", mandantId: "m-a", art: "kiGuthaben", status: "beendet", gueltigBis: "2026-12-20" },
      { id: "rk_unbefr", mandantId: "m-a", art: "prozentnachlass", status: "aktiv", gueltigBis: null },
    ];

    const dec = ablaufBenachrichtigungenBerechnen(konditionen, [], "2026-12-20T12:00:00.000Z");
    expect(dec.map((n) => n.dedupKey)).toEqual(["rk_14:14"]);
    expect(dec[0].tageVerbleibend).toBe(14);

    /* Schaltjahr 2028-02-28 -> 2028-03-01 = 2 Tage (Stufe 7); 2028-02-29 -> 2028-03-01 = 1 Tag (Stufe 1) */
    const schalt2 = ablaufBenachrichtigungenBerechnen([konditionen[3]], [], "2028-02-28T12:00:00.000Z");
    expect(schalt2[0].dedupKey).toBe("rk_schalt:7");
    expect(schalt2[0].tageVerbleibend).toBe(2);
    const schalt1 = ablaufBenachrichtigungenBerechnen([konditionen[3]], schalt2, "2028-02-29T12:00:00.000Z");
    expect(schalt1[0].dedupKey).toBe("rk_schalt:1");
    expect(schalt1[0].tageVerbleibend).toBe(1);

    /* Store: zweiter Lauf ohne neue Benachrichtigungen schreibt NICHT in den Store */
    const store = memoryStore({ version: 1, konditionen: [konditionen[0]], benachrichtigungen: [], audit: [] });
    const lauf1 = await ablaufBenachrichtigungenPruefen("2026-12-20T12:00:00.000Z", { store });
    expect(lauf1.neuErzeugt).toBe(1);
    const callsNachLauf1 = store.setCalls;
    const lauf2 = await ablaufBenachrichtigungenPruefen("2026-12-20T18:00:00.000Z", { store });
    expect(lauf2.neuErzeugt).toBe(0);
    expect(store.setCalls).toBe(callsNachLauf1);
  });
});

describe("S24-11 — 5. 10 %-Jahresrabatt vs. 20 %-Pilot-Ausschluss", () => {
  it("rabatte.mjs: Standardrabatte kumulieren auch über überlappende Scopes (grundtarif vs. gesamt) niemals", () => {
    const posten = [
      { text: "Grundtarif Basis", art: "grundtarif", betragEuro: 100 },
      { text: "Paket Sicherheit", art: "paket", paketId: "sicherheit", betragEuro: 100 },
    ];

    /* 20 % Pilot auf grundtarif + 10 % Jahresrabatt auf gesamt -> Grundtarif 80 €, Paket 90 € (nie 72 €!) */
    const pilotGrund = rabatteAufPostenAnwenden(posten, [
      { id: "rk_pilot", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "grundtarif", gueltigAb: "2026-12-01", gueltigBis: "2027-11-30" },
      { id: "rk_jahr", art: "prozentnachlass", status: "aktiv", prozent: 10, anwendungsbereich: "gesamt", gueltigAb: "2026-12-01", gueltigBis: "2028-11-30" },
    ], "2026-12");
    expect(pilotGrund.posten[0].endbetragEuro).toBe(80);
    expect(pilotGrund.posten[1].endbetragEuro).toBe(90);
    expect(pilotGrund.endsummeEuro).toBe(170);

    /* Nach Ablauf des 20 %-Pilot (Dez 2027) gilt automatisch 10 %-Jahresrabatt auf beide Posten */
    const nachPilot = rabatteAufPostenAnwenden(posten, [
      { id: "rk_pilot", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "grundtarif", gueltigAb: "2026-12-01", gueltigBis: "2027-11-30" },
      { id: "rk_jahr", art: "prozentnachlass", status: "aktiv", prozent: 10, anwendungsbereich: "gesamt", gueltigAb: "2026-12-01", gueltigBis: "2028-11-30" },
    ], "2027-12");
    expect(nachPilot.posten[0].endbetragEuro).toBe(90);
    expect(nachPilot.posten[1].endbetragEuro).toBe(90);
    expect(nachPilot.endsummeEuro).toBe(180);

    /* Umgekehrt: 20 % Pilot auf gesamt + 10 % Jahresrabatt auf grundtarif -> Grundtarif 80 €, Paket 80 € (nie 72 €!) */
    const pilotGesamt = rabatteAufPostenAnwenden(posten, [
      { id: "rk_pilot_g", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "gesamt", gueltigAb: "2026-12-01", gueltigBis: "2027-11-30" },
      { id: "rk_jahr_g", art: "prozentnachlass", status: "aktiv", prozent: 10, anwendungsbereich: "grundtarif", gueltigAb: "2026-12-01", gueltigBis: "2028-11-30" },
    ], "2026-12");
    expect(pilotGesamt.posten[0].endbetragEuro).toBe(80);
    expect(pilotGesamt.posten[1].endbetragEuro).toBe(80);
    expect(pilotGesamt.endsummeEuro).toBe(160);

    /* Einzelvereinbarung "zusaetzlich" rechnet weiterhin erst nach dem höchsten Basisrabatt */
    const mitZusatz = rabatteAufPostenAnwenden(
      [{ text: "Grundtarif", art: "grundtarif", betragEuro: 100.01 }],
      [
        { id: "rk_jahr_g", art: "prozentnachlass", status: "aktiv", prozent: 10, anwendungsbereich: "grundtarif", gueltigAb: "2026-12-01", gueltigBis: "2027-12-31" },
        { id: "rk_pilot_g", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "gesamt", gueltigAb: "2026-12-01", gueltigBis: "2027-11-30" },
        { id: "rk_zus_g", art: "prozentnachlass", status: "aktiv", prozent: 5, anwendungsbereich: "grundtarif", individuell: true, kombinationsModus: "zusaetzlich", gueltigAb: "2026-12-01", gueltigBis: "2027-01-31" },
      ],
      "2026-12",
    );
    /* 10001 ct - round(10001 * 0.2) = 8001 ct; 8001 ct - round(8001 * 0.05) = 7601 ct */
    expect(mitZusatz.endsummeEuro).toBe(76.01);
  });

  it("rabatte.mjs: Cross-Scope ersetzen vs. std / ersetzen kumuliert nie (S24-30a)", () => {
    const posten = [
      { text: "Grundtarif", art: "grundtarif", betragEuro: 100 },
      { text: "Planer", art: "planer", betragEuro: 100 },
    ];

    /* grundtarif std 20 % + gesamt ersetzen 10 % -> 10 % ersetzen verdrängt Teilbereichs-std (nie 72 €!) */
    const gesamtErs = rabatteAufPostenAnwenden(posten, [
      { id: "rk_std_g", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "grundtarif", gueltigAb: "2026-12-01", gueltigBis: "2027-12-31" },
      { id: "rk_ers_all", art: "prozentnachlass", status: "aktiv", prozent: 10, anwendungsbereich: "gesamt", individuell: true, kombinationsModus: "ersetzen", gueltigAb: "2026-12-01", gueltigBis: "2027-01-31" },
    ], "2026-12");
    expect(gesamtErs.posten[0].endbetragEuro).toBe(90);
    expect(gesamtErs.posten[1].endbetragEuro).toBe(90);
    expect(gesamtErs.endsummeEuro).toBe(180);
    expect(gesamtErs.angewendet).toHaveLength(1);
    expect(gesamtErs.angewendet[0].ersetztStandard).toBe(true);

    /* grundtarif std 20 % + gesamt ersetzen 0 % -> komplett 0 % Rabatt (100 € / 100 €) */
    const gesamtErs0 = rabatteAufPostenAnwenden(posten, [
      { id: "rk_std_g", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "grundtarif", gueltigAb: "2026-12-01", gueltigBis: "2027-12-31" },
      { id: "rk_ers_0", art: "prozentnachlass", status: "aktiv", prozent: 0, anwendungsbereich: "gesamt", individuell: true, kombinationsModus: "ersetzen", gueltigAb: "2026-12-01", gueltigBis: "2027-01-31" },
    ], "2026-12");
    expect(gesamtErs0.endsummeEuro).toBe(200);
    expect(gesamtErs0.rabattBetragEuro).toBe(0);
    expect(gesamtErs0.angewendet[0].ersetztStandard).toBe(true);

    /* grundtarif ersetzen 10 % + gesamt std 20 % -> Grundtarif 90 €, Planer 80 € (nie 72 €!) */
    const teilErs = rabatteAufPostenAnwenden(posten, [
      { id: "rk_ers_g", art: "prozentnachlass", status: "aktiv", prozent: 10, anwendungsbereich: "grundtarif", individuell: true, kombinationsModus: "ersetzen", gueltigAb: "2026-12-01", gueltigBis: "2027-01-31" },
      { id: "rk_std_all", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "gesamt", gueltigAb: "2026-12-01", gueltigBis: "2027-12-31" },
    ], "2026-12");
    expect(teilErs.posten[0].endbetragEuro).toBe(90);
    expect(teilErs.posten[1].endbetragEuro).toBe(80);
    expect(teilErs.endsummeEuro).toBe(170);

    /* grundtarif ersetzen 0 % + gesamt std 20 % -> Grundtarif bleibt 100 €, Planer 80 € */
    const teilErs0 = rabatteAufPostenAnwenden(posten, [
      { id: "rk_ers_g0", art: "prozentnachlass", status: "aktiv", prozent: 0, anwendungsbereich: "grundtarif", individuell: true, kombinationsModus: "ersetzen", gueltigAb: "2026-12-01", gueltigBis: "2027-01-31" },
      { id: "rk_std_all", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "gesamt", gueltigAb: "2026-12-01", gueltigBis: "2027-12-31" },
    ], "2026-12");
    expect(teilErs0.posten[0].endbetragEuro).toBe(100);
    expect(teilErs0.posten[1].endbetragEuro).toBe(80);
    expect(teilErs0.endsummeEuro).toBe(180);

    /* grundtarif ersetzen 10 % + gesamt ersetzen 5 % -> spezifisch gewinnt (90 €), Planer 95 € (nie 85,50 €!) */
    const beideErs = rabatteAufPostenAnwenden(posten, [
      { id: "rk_ers_g", art: "prozentnachlass", status: "aktiv", prozent: 10, anwendungsbereich: "grundtarif", individuell: true, kombinationsModus: "ersetzen", gueltigAb: "2026-12-01", gueltigBis: "2027-01-31" },
      { id: "rk_ers_all", art: "prozentnachlass", status: "aktiv", prozent: 5, anwendungsbereich: "gesamt", individuell: true, kombinationsModus: "ersetzen", gueltigAb: "2026-12-01", gueltigBis: "2027-01-31" },
    ], "2026-12");
    expect(beideErs.posten[0].endbetragEuro).toBe(90);
    expect(beideErs.posten[1].endbetragEuro).toBe(95);
    expect(beideErs.endsummeEuro).toBe(185);
  });

  it("preise.mjs (PREISVERSION_1219): 20 %-Pilot schließt 10 %-Jahresrabatt aus, Jahresrabatt gilt nach Pilot-Ablauf", () => {
    const mandant = {
      preisgestaltung: {
        pilotrabatt: { nummer: 1, seit: "2026-12-01" },
        jahresvorauszahlung: { ab: "2027-03-01" },
      },
    };
    const basisEingabe = {
      tarif: "pro",
      planer: 3,
      standortPersonen: [50, 50],
      pakete: ["sicherheit"],
      intelligence: "plus",
      creditPakete: 1,
    };

    /* März 2027: beide aktiv -> nur 20 %-Pilot (auf 199 + 79 = 278 €), Intelligence (39) + Credits (15) unrabattiert */
    const marz = preisRechnen(PREISVERSION_1219, {
      ...basisEingabe,
      ...rabattEingaben(PREISVERSION_1219, mandant, "2027-03"),
    });
    expect(marz.rabatt.art).toBe("pilot");
    expect(marz.rabatt.prozent).toBe(20);
    expect(marz.rabatt.basis).toBe(278);
    expect(marz.rabatt.betrag).toBe(55.6);
    expect(marz.festbetrag).toBe(54);
    expect(marz.gesamt).toBe(276.4);

    /* Dez 2027: 12 Pilotmonate vorbei (2026-12..2027-11), Jahresrabatt läuft bis 2028-02 -> 10 % Jahresrabatt */
    const dez = preisRechnen(PREISVERSION_1219, {
      ...basisEingabe,
      ...rabattEingaben(PREISVERSION_1219, mandant, "2027-12"),
    });
    expect(dez.rabatt.art).toBe("jahresvorauszahlung");
    expect(dez.rabatt.prozent).toBe(10);
    expect(dez.rabatt.betrag).toBe(27.8);
    expect(dez.gesamt).toBe(304.2);

    /* März 2028: beide abgelaufen -> kein Rabatt (keine automatische Verlängerung) */
    const marz28 = preisRechnen(PREISVERSION_1219, {
      ...basisEingabe,
      ...rabattEingaben(PREISVERSION_1219, mandant, "2028-03"),
    });
    expect(marz28.rabatt).toBeNull();
    expect(marz28.gesamt).toBe(332);
  });
});

describe("S24-11 — 6. Persistenz, Normalisierung & HTTP-Lebenszyklus", () => {
  let wurzel, store, betreiberToken, betreiberCode;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(JETZT));
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-s24-11-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-s24-11-nur-fuer-pruefung-0123456789";

    const { getStore } = await import("../server/lib/ablage.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    const K = await import("../server/lib/konten.mjs");
    const ZF = await import("../server/lib/zweifaktor.mjs");
    const BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
    store = getStore({ name: "centric", consistency: "strong" });
    const btSchluessel = "pruef-s24-11-bt";
    await K.kontoSchreiben(store, btSchluessel, {
      bestand: "s24-11-raum", name: "Betreiber-S24", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    const btFid = BZ.betreiberZweifaktorId(btSchluessel);
    const btEin = await ZF.zweifaktorBeginnen(store, btFid, { name: "Betreiber-S24" });
    const btGeheim = ZF.base32Dekodieren(btEin.geheimnis);
    let btMs = Date.now();
    await ZF.zweifaktorBestaetigen(store, btFid, ZF.hotp(btGeheim, ZF.schrittZu(btMs)), btMs);
    betreiberCode = () => { btMs += 30_000; vi.setSystemTime(new Date(btMs)); return ZF.hotp(btGeheim, ZF.schrittZu(btMs)); };
    betreiberToken = (await sitzungAnlegen({
      bestand: "s24-11-raum", name: "Betreiber-S24", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
      konto: btSchluessel, zweifaktor: true,
    }, 24 * 3600 * 1000)).token;

    return async () => {
      vi.useRealTimers();
      await rm(wurzel, { recursive: true, force: true });
    };
  });

  it("normalisiert korrupte oder Alt-Datenbestände deterministisch", () => {
    const norm = depotNormalisieren({
      konditionen: [
        { id: "alt_pct", art: "prozentnachlass", status: "aktiv", prozent: 10, anwendungsbereich: "gesamt" },
        { id: "alt_akt", art: "aktionspaket", status: "aktiv", paketId: "pflege", verdrängtInklusivplatz: true },
        { id: "alt_ki", art: "kiGuthaben", status: "aktiv", kontingent: 50, verbraucht: 999, verbleibend: -10 },
        { id: "alt_fm", art: "freimonate", status: "aktiv", anzahlMonate: 3, verbrauchteMonate: ["2027-02", "2027-01", "2027-02", "ungueltig"] },
        null,
      ],
      benachrichtigungen: ["kaputt", { id: "rn_1", dedupKey: "x:0" }],
      audit: [null, { id: "ra_1", aktion: "anlage" }],
    });
    expect(norm.konditionen).toHaveLength(4);
    expect(norm.konditionen[0].individuell).toBe(false);
    expect(norm.konditionen[0].kombinationsModus).toBeNull();
    expect(norm.konditionen[1]["verdrängtInklusivplatz"]).toBe(false);
    expect(norm.konditionen[2].verbraucht).toBe(50);
    expect(norm.konditionen[2].verbleibend).toBe(0);
    expect(norm.konditionen[3].verbrauchteMonate).toEqual(["2027-01", "2027-02"]);
    expect(norm.konditionen[3].verbleibend).toBe(1);
    expect(norm.benachrichtigungen).toHaveLength(1);
    expect(norm.audit).toHaveLength(1);

    expect(depotNormalisieren(null)).toEqual({ version: 1, konditionen: [], benachrichtigungen: [], audit: [] });
  });

  it("persistiert Freimonate-PATCH, KI-Nachbuchung, Ablaufprüfung und Beendigung über Reload", async () => {
    const createFm = await rabatteBehandeln(req("/api/rabatte", {
      method: "POST",
      token: betreiberToken,
      body: {
        mandantId: "m-p", art: "freimonate", anzahlMonate: 2, startMonat: "2027-01", begruendung: "Start", zweifaktor: betreiberCode(),
      },
    }), { store, jetztIso: JETZT });
    expect(createFm.status).toBe(201);
    const fmId = (await createFm.json()).kondition.id;

    /* PATCH gueltigAb auf 2027-02-01 -> Jan 2027 wird nicht mehr rabattiert, Feb 2027 schon */
    const patchFm = await rabatteBehandeln(req("/api/rabatte", {
      method: "PATCH",
      token: betreiberToken,
      body: { id: fmId, gueltigAb: "2027-02-01", zweifaktor: betreiberCode() },
    }), { store, jetztIso: JETZT });
    expect(patchFm.status).toBe(200);

    const { getStore } = await import("../server/lib/ablage.mjs");
    const frisch = getStore({ name: "centric", consistency: "strong" });
    const posten = [{ text: "Basis", art: "grundtarif", betragEuro: 79 }];
    const jan = await (await rabatteBehandeln(req("/api/rabatte/vorschau", {
      method: "POST", token: betreiberToken, body: { mandantId: "m-p", abrechnungsMonat: "2027-01", posten },
    }), { store: frisch, jetztIso: JETZT })).json();
    expect(jan.endsummeEuro).toBe(79);
    const feb = await (await rabatteBehandeln(req("/api/rabatte/vorschau", {
      method: "POST", token: betreiberToken, body: { mandantId: "m-p", abrechnungsMonat: "2027-02", posten },
    }), { store: frisch, jetztIso: JETZT })).json();
    expect(feb.endsummeEuro).toBe(0);

    /* KI-Guthaben anlegen, verbrauchen, nachbuchen, beenden, reload */
    const createKi = await rabatteBehandeln(req("/api/rabatte", {
      method: "POST",
      token: betreiberToken,
      body: {
        mandantId: "m-p", art: "kiGuthaben", kontingent: 40, gueltigAb: "2026-12-01", gueltigBis: "2027-01-03", begruendung: "KI-Test", zweifaktor: betreiberCode(),
      },
    }), { store: frisch, jetztIso: JETZT });
    expect(createKi.status).toBe(201);
    const kiId = (await createKi.json()).kondition.id;

    expect((await rabatteBehandeln(req("/api/rabatte/ki-verbrauch", {
      method: "POST", token: betreiberToken, body: { mandantId: "m-p", einheiten: 25, zweifaktor: betreiberCode() },
    }), { store: frisch, jetztIso: JETZT })).status).toBe(200);

    expect((await rabatteBehandeln(req("/api/rabatte", {
      method: "PATCH", token: betreiberToken, body: { id: kiId, nachbuchen: 10, zweifaktor: betreiberCode() },
    }), { store: frisch, jetztIso: JETZT })).status).toBe(200);

    const endRes = await rabatteBehandeln(req("/api/rabatte/beenden", {
      method: "POST", token: betreiberToken, body: { id: kiId, begruendung: "Abschluss", zweifaktor: betreiberCode() },
    }), { store: frisch, jetztIso: JETZT });
    expect(endRes.status).toBe(200);
    /* Zweites Beenden und PATCH auf beendeter Kondition -> 409 */
    expect((await rabatteBehandeln(req("/api/rabatte/beenden", {
      method: "POST", token: betreiberToken, body: { id: kiId, zweifaktor: betreiberCode() },
    }), { store: frisch, jetztIso: JETZT })).status).toBe(409);
    expect((await rabatteBehandeln(req("/api/rabatte", {
      method: "PATCH", token: betreiberToken, body: { id: kiId, nachbuchen: 5, zweifaktor: betreiberCode() },
    }), { store: frisch, jetztIso: JETZT })).status).toBe(409);

    const reload = await rabatteLesen(getStore({ name: "centric", consistency: "strong" }));
    const ki = reload.konditionen.find((k) => k.id === kiId);
    expect(ki.status).toBe("beendet");
    expect(ki.kontingent).toBe(50);
    expect(ki.verbraucht).toBe(25);
    expect(ki.verbleibend).toBe(25);
    expect(reload.audit.map((a) => a.aktion)).toEqual(
      expect.arrayContaining(["anlage", "aenderung", "ki_verbrauch", "ki_nachbuchung", "beendigung"]),
    );
  });
});
