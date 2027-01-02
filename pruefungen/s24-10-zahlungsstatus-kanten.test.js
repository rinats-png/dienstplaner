/* ==========================================================================
   S24-10 — Zahlungsstatus & Abrechnungskanten (Verhaltenstests)

   Prüft:
     1. Rechnungsunveränderlichkeit (eindeutige rechnungsNummer, keine
        Überschreibung über id/Statuswechsel, storniert terminal, append-only
        Verlauf & Rücklastschriften, 405 auf PUT/PATCH/DELETE, null != "null",
        rechnung-html bevorzugt exakte id vor rechnungsNummer)
     2. Gutschriften & Betragskanten (negative / nicht-finite Positionen und
        Rabatte -> 422, Überrabattierung deckelt sauber auf 0,00 €, USt.-Grenzen,
        max. 60 Positionen, Klinik inkl. Pflege ohne Doppelberechnung)
     3. Kündigungs-/Verlängerungsgrenzen (Monatsende, Schaltjahr, Jahreswechsel,
        kein rückwirkendes Kündigungsende)
     4. 0 Rückwirkung (keine Rücklastschrift vor Rechnungsdatum, kein Rücksprung
        nach entwurf, keine doppelte Rücklastschrift ohne Zwischenstatus,
        abrechnungsGrund nur bei datum < stichtag)
     5. Cross-Tenant- & Rollen-Schutz (401/403, demo/nurSicherung/intelligence/
        platzhalter, Kunden-GET ohne erfasstVon/verlauf/ruecklastschriften,
        CENTRIC_QA_MODUS=1 Raumtrennung)
     6. buchungAktiv=false & Go-Live-Sperren (ANBIETER, optInBereitschaft,
        SELBSTBUCHUNG_FREIGEGEBEN, vorgangFristBerechnen)
   ========================================================================== */
// zeit-ok: feste synthetische Stichtage für deterministische Verhaltenstests.
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  ANBIETER,
  ZAHLUNG_STATUS,
  ERLAUBTE_UEBERGAENGE,
  statusUebergangErlaubt,
  rechnungValidieren,
  zahlungLesen,
  zahlungsstatusBehandeln,
} from "../server/funktionen/zahlungsstatus.mjs";
import { vorgangFristBerechnen } from "../server/funktionen/grosskunden.mjs";
import { optInBereitschaft } from "../server/lib/schalter.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import {
  abrechnungsGrund,
  paketGekuendigtZum,
  paketKuendigungenFehler,
  paketKuendigungenNachServerregel,
} from "../server/lib/paketstand.mjs";

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-12-20T12:00:00.000Z";
const RAUM_A = "s24-10-raum-a";
const RAUM_B = "s24-10-raum-b";

let ipZaehler = 1;
function req(pfad, { method = "GET", token = null, body = undefined, origin = `http://${WIRT}` } = {}) {
  ipZaehler += 1;
  const headers = {
    host: WIRT,
    origin,
    "x-forwarded-for": `10.24.${Math.floor(ipZaehler / 250) % 250}.${ipZaehler % 250}`,
  };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`http://${WIRT}${pfad}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

function mandantBasis(id, name, personen) {
  return {
    id,
    name,
    einheiten: [{ id: "e1" }],
    personen,
    nachrichten: [],
    notrufe: [],
    anfragen: [],
  };
}

describe("S24-10 Zahlungsstatus & Abrechnungskanten", () => {
  let wurzel, store;
  let betreiberToken, qaBetreiberAToken, leitungAToken, kundeAToken, leitungBToken;
  let planungAToken, betriebsratAToken, schichtleitungAToken, mitarbeiterAToken;
  let betreiberDemoToken, betreiberNurSichToken, betreiberIntToken, betreiberPlatzToken;
  let leitungADemoToken;

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-s24-10-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-s24-10-nur-fuer-pruefung-0123456789";
    delete process.env.CENTRIC_QA_MODUS;

    const { getStore } = await import("../server/lib/ablage.mjs");
    const B = await import("../server/lib/bestand.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");

    store = getStore({ name: "centric", consistency: "strong" });

    await B.bestandSchreiben(store, RAUM_A, {
      version: 9,
      mandanten: [
        mandantBasis("m-a", "Klinik Alpha", [
          { id: "la", vorname: "Anna", nachname: "Alpha", rolle: "leitung", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
          { id: "ka", vorname: "Klara", nachname: "Kunde", rolle: "kunde", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
          { id: "pa", vorname: "Paul", nachname: "Planung", rolle: "planung", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
          { id: "bra", vorname: "Bea", nachname: "Rat", rolle: "betriebsrat", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
          { id: "sla", vorname: "Sven", nachname: "Schicht", rolle: "schichtleitung", bereich: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
          { id: "ma", vorname: "Max", nachname: "Mitarbeit", rolle: "mitarbeiter", bereich: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        ]),
      ],
    }, { durch: "S24-10" });

    await B.bestandSchreiben(store, RAUM_B, {
      version: 9,
      mandanten: [
        mandantBasis("m-b", "Pflege Beta", [
          { id: "lb", vorname: "Berta", nachname: "Beta", rolle: "leitung", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        ]),
      ],
    }, { durch: "S24-10" });

    const mk = async (o) => (await sitzungAnlegen({
      bestand: RAUM_A,
      name: "Test",
      rolle: "mitarbeiter",
      person: null,
      betrieb: 0,
      mandantId: null,
      ...o,
    })).token;

    betreiberToken = await mk({ name: "Betreiber-Haupt", rolle: "betreiber", bestand: RAUM_A, zweifaktor: true });
    qaBetreiberAToken = await mk({ name: "QA-Betreiber-A", rolle: "betreiber", bestand: RAUM_A, zweifaktor: true });
    betreiberDemoToken = await mk({ name: "B-Demo", rolle: "betreiber", demo: true });
    betreiberNurSichToken = await mk({ name: "B-Sich", rolle: "betreiber", nurSicherung: true });
    betreiberIntToken = await mk({ name: "B-Int", rolle: "betreiber", intelligence: true });
    betreiberPlatzToken = await mk({ name: "B-Platz", rolle: "betreiber", platzhalter: true });

    leitungAToken = await mk({ name: "Anna Alpha", rolle: "leitung", person: "la", mandantId: "m-a", zweifaktor: true });
    leitungADemoToken = await mk({ name: "Anna Demo", rolle: "leitung", person: "la", mandantId: "m-a", demo: true, zweifaktor: true });
    kundeAToken = await mk({ name: "Klara Kunde", rolle: "kunde", person: "ka", mandantId: "m-a", zweifaktor: true });
    planungAToken = await mk({ name: "Paul Planung", rolle: "planung", person: "pa", mandantId: "m-a", zweifaktor: true });
    betriebsratAToken = await mk({ name: "Bea Rat", rolle: "betriebsrat", person: "bra", mandantId: "m-a", zweifaktor: true });
    schichtleitungAToken = await mk({ name: "Sven Schicht", rolle: "schichtleitung", person: "sla", mandantId: "m-a", zweifaktor: true });
    mitarbeiterAToken = await mk({ name: "Max Mitarbeit", rolle: "mitarbeiter", person: "ma", mandantId: "m-a" });
    leitungBToken = await mk({ bestand: RAUM_B, name: "Berta Beta", rolle: "leitung", person: "lb", mandantId: "m-b", zweifaktor: true });
  });

  afterEach(() => {
    delete process.env.CENTRIC_QA_MODUS;
  });

  afterAll(async () => {
    delete process.env.CENTRIC_QA_MODUS;
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  const FAKTOR_OK = async () => ({ aktiv: true });
  const ZOPT = (s) => ({ store: s, jetztIso: JETZT, betreiberFaktorFrischFn: FAKTOR_OK });

  describe("1. Rechnungsunveränderlichkeit", () => {
    it("verweigert doppelte Rechnungsnummern (auch Groß-/Kleinschreibung und mandantenübergreifend) mit 409", async () => {
      const r1 = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
        method: "POST",
        token: betreiberToken,
        body: {
          aktion: "anlegen",
          mandantId: "m-a",
          rechnungsNummer: "RE-S24-UNIQ-1",
          datum: "2026-12-10",
          faelligAm: "2026-12-24",
          positionen: [{ text: "Basis", art: "grundtarif", betragEuro: 79 }],
        },
      }), ZOPT(store));
      expect(r1.status).toBe(201);
      const id1 = (await r1.json()).rechnung.id;

      // Gleicher Mandant, gleiche Nummer
      const dupSame = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
        method: "POST",
        token: betreiberToken,
        body: {
          aktion: "anlegen",
          mandantId: "m-a",
          rechnungsNummer: "RE-S24-UNIQ-1",
          positionen: [{ text: "Doppelt", betragEuro: 999 }],
        },
      }), ZOPT(store));
      expect(dupSame.status).toBe(409);

      // Fremder Mandant, andere Groß-/Kleinschreibung
      const dupCase = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
        method: "POST",
        token: betreiberToken,
        body: {
          aktion: "anlegen",
          mandantId: "m-b",
          rechnungsNummer: "re-s24-uniq-1",
          positionen: [{ text: "Kollision", betragEuro: 1 }],
        },
      }), ZOPT(store));
      expect(dupCase.status).toBe(409);

      // Originalrechnung bleibt unverändert und für m-a per Nummer abrufbar
      const dl = await zahlungsstatusBehandeln(
        req("/api/zahlungsstatus/rechnung-html?id=RE-S24-UNIQ-1", { token: leitungAToken }),
        { store, jetztIso: JETZT },
      );
      expect(dl.status).toBe(200);
      expect(await dl.text()).toContain("RE-S24-UNIQ-1");

      const depot = await zahlungLesen(store);
      const treffer = depot.rechnungen.filter((x) => x.rechnungsNummer.toLowerCase() === "re-s24-uniq-1");
      expect(treffer).toHaveLength(1);
      expect(treffer[0].id).toBe(id1);
      expect(treffer[0].nettoEuro).toBe(79);
    });

    it("bewahrt Beträge, Positionen, Daten und Mandanten bei Statuswechsel und verweigert Überschreibung via id", async () => {
      const r = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
        method: "POST",
        token: betreiberToken,
        body: {
          aktion: "anlegen",
          mandantId: "m-a",
          rechnungsNummer: "RE-S24-IMM-1",
          datum: "2026-12-01",
          faelligAm: "2026-12-15",
          abrechnungsMonat: "2026-12",
          positionen: [{ text: "Basis", art: "grundtarif", betragEuro: 100 }],
          steuersatz: 19,
        },
      }), ZOPT(store));
      expect(r.status).toBe(201);
      const orig = (await r.json()).rechnung;

      // Versuch, per aktion=anlegen mit bestehender id zu überschreiben
      const overwrite = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
        method: "POST",
        token: betreiberToken,
        body: {
          aktion: "anlegen",
          id: orig.id,
          mandantId: "m-b",
          rechnungsNummer: "RE-S24-IMM-2",
          positionen: [{ text: "Fake", betragEuro: 1 }],
        },
      }), ZOPT(store));
      expect(overwrite.status).toBe(201);
      const neueRechnung = (await overwrite.json()).rechnung;
      expect(neueRechnung.id).not.toBe(orig.id);

      // Statuswechsel mit eingeschmuggelten Betrags-/Feldänderungen und hinweis: null
      const statusRes = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
        method: "POST",
        token: betreiberToken,
        body: {
          aktion: "status",
          id: orig.id,
          status: "offen",
          hinweis: null,
          mandantId: "m-b",
          rechnungsNummer: "MANIPULIERT",
          datum: "2020-01-01",
          faelligAm: "2020-01-02",
          abrechnungsMonat: "2020-01",
          positionen: [],
          nettoEuro: 0,
          steuerEuro: 0,
          bruttoEuro: 0,
          rabattBetragEuro: 100,
          istTestrechnung: true,
          anbieter: "testausgang",
        },
      }), { store, jetztIso: "2026-12-20T12:05:00.000Z", betreiberFaktorFrischFn: FAKTOR_OK });
      expect(statusRes.status).toBe(200);
      const nach = (await statusRes.json()).rechnung;
      expect(nach).toMatchObject({
        id: orig.id,
        mandantId: "m-a",
        rechnungsNummer: "RE-S24-IMM-1",
        datum: "2026-12-01",
        faelligAm: "2026-12-15",
        abrechnungsMonat: "2026-12",
        nettoEuro: 100,
        steuerEuro: 19,
        bruttoEuro: 119,
        rabattBetragEuro: 0,
        istTestrechnung: false,
        anbieter: "rechnung",
        status: "offen",
      });
      expect(nach.positionen).toHaveLength(1);
      expect(nach.verlauf).toHaveLength(2);
      expect(nach.verlauf[1].hinweis).toBeUndefined();
      expect(nach.erstelltAm).toBe(orig.erstelltAm);
    });

    it("liefert 405 für PUT/PATCH/DELETE und behandelt null-Felder sauber ohne String 'null'", async () => {
      for (const method of ["PUT", "PATCH", "DELETE"]) {
        const res = await zahlungsstatusBehandeln(
          req("/api/zahlungsstatus", { method, token: betreiberToken }),
          { store, jetztIso: JETZT },
        );
        expect(res.status, method).toBe(405);
      }

      const v = rechnungValidieren({
        mandantId: "m-a",
        mandantName: null,
        rechnungsNummer: null,
        positionen: [{ text: "Basis", betragEuro: 79 }],
      }, { jetztIso: JETZT });
      expect(v.ok).toBe(true);
      expect(v.rechnung.mandantName).toBe("m-a");
      expect(v.rechnung.rechnungsNummer).toMatch(/^RE-202612-[0-9A-F]{4}$/);

      const proto = rechnungValidieren(JSON.parse('{"mandantId":"m-a","prototype":{"x":1}}'), { jetztIso: JETZT });
      expect(proto.ok).toBe(false);
    });

    it("hält storniert terminal gegen Statuswechsel und Rücklastschrift", async () => {
      const r = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
        method: "POST",
        token: betreiberToken,
        body: {
          aktion: "anlegen",
          mandantId: "m-a",
          rechnungsNummer: "RE-S24-TERM-1",
          status: "offen",
          positionen: [{ text: "Basis", betragEuro: 79 }],
        },
      }), ZOPT(store));
      const id = (await r.json()).rechnung.id;

      const storno = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
        method: "POST",
        token: betreiberToken,
        body: { aktion: "status", id, status: "storniert" },
      }), ZOPT(store));
      expect(storno.status).toBe(200);

      for (const ziel of ZAHLUNG_STATUS) {
        const res = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
          method: "POST",
          token: betreiberToken,
          body: { aktion: "status", id, status: ziel },
        }), ZOPT(store));
        expect(res.status, `storniert->${ziel}`).toBe(409);
      }

      const rlAfterStorno = await zahlungsstatusBehandeln(req("/api/zahlungsstatus/ruecklastschrift", {
        method: "POST",
        token: betreiberToken,
        body: { id, datum: "2026-12-20", grundcode: "AM04" },
      }), ZOPT(store));
      expect(rlAfterStorno.status).toBe(409);
    });

    it("rechnung-html bevorzugt exakte id vor fremder/anderer rechnungsNummer", async () => {
      const rA = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
        method: "POST",
        token: betreiberToken,
        body: {
          aktion: "anlegen",
          mandantId: "m-a",
          rechnungsNummer: "RE-S24-LOOKUP-A",
          positionen: [{ text: "A", betragEuro: 10 }],
        },
      }), ZOPT(store));
      const rechnungA = (await rA.json()).rechnung;

      // Zweite Rechnung mit rechnungsNummer == id der ersten Rechnung
      const rB = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
        method: "POST",
        token: betreiberToken,
        body: {
          aktion: "anlegen",
          mandantId: "m-b",
          rechnungsNummer: rechnungA.id,
          positionen: [{ text: "B", betragEuro: 20 }],
        },
      }), ZOPT(store));
      expect(rB.status).toBe(201);

      const dlA = await zahlungsstatusBehandeln(
        req(`/api/zahlungsstatus/rechnung-html?id=${rechnungA.id}`, { token: leitungAToken }),
        { store, jetztIso: JETZT },
      );
      expect(dlA.status).toBe(200);
      expect(await dlA.text()).toContain("RE-S24-LOOKUP-A");
    });
  });

  describe("2. Gutschriften & Betragskanten", () => {
    it("weist negative oder nicht-finite Positionsbeträge und Rabatte mit 422 ab (kein stilles 0,00 €)", async () => {
      const schlechtePositionen = [
        [{ text: "Gutschrift", betragEuro: -50 }],
        [{ text: "Gutschrift endbetrag", endbetragEuro: -1 }],
        [{ text: "NaN", betragEuro: Number.NaN }],
        [{ text: "Inf", betragEuro: Number.POSITIVE_INFINITY }],
        [{ text: "String", betragEuro: "50" }],
        ["keine-position"],
      ];
      for (const positionen of schlechtePositionen) {
        const v = rechnungValidieren({ mandantId: "m-a", positionen }, { jetztIso: JETZT });
        expect(v.ok, JSON.stringify(positionen)).toBe(false);
      }

      const httpNeg = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
        method: "POST",
        token: betreiberToken,
        body: {
          aktion: "anlegen",
          mandantId: "m-a",
          rechnungsNummer: "RE-S24-NEG-1",
          positionen: [{ text: "Grundtarif", betragEuro: 100 }, { text: "Gutschrift", betragEuro: -50 }],
        },
      }), { store, jetztIso: JETZT });
      expect(httpNeg.status).toBe(422);

      for (const rabattBetragEuro of [-0.01, -100, Number.NaN, Number.POSITIVE_INFINITY, "10", 1e307, 10000000.01, 10.005]) {
        const v = rechnungValidieren({ mandantId: "m-a", rabattBetragEuro }, { jetztIso: JETZT });
        expect(v.ok, String(rabattBetragEuro)).toBe(false);
      }

      // B-04: Overflow, >2 Nachkommastellen, verschachteltes __proto__ und ungültige Textfelder fail-closed abweisen
      for (const badPos of [
        [{ text: "Overflow", betragEuro: 1e307 }],
        [{ text: "Zu hoch", betragEuro: 10000000.01 }],
        [{ text: "Sub-Cent", betragEuro: 10.005 }],
        [JSON.parse('{"text":"Proto","betragEuro":10,"__proto__":{"x":1}}')],
      ]) {
        expect(rechnungValidieren({ mandantId: "m-a", positionen: badPos }, { jetztIso: JETZT }).ok).toBe(false);
      }
      expect(rechnungValidieren({ mandantId: "m-a", zahlungsreferenz: "x".repeat(121) }, { jetztIso: JETZT }).ok).toBe(false);
      expect(rechnungValidieren({ mandantId: "m-a", zahlungsreferenz: "bad\u0000ref" }, { jetztIso: JETZT }).ok).toBe(false);
      expect(rechnungValidieren({ mandantId: "m-a", rabattText: "r".repeat(161) }, { jetztIso: JETZT }).ok).toBe(false);
      expect(rechnungValidieren({ mandantId: "m-a", mandantAnschrift: "a".repeat(501) }, { jetztIso: JETZT }).ok).toBe(false);
    });

    it("serialisiert parallele HTTP-Schreibzugriffe über getStore() ohne verlorene Updates oder doppelte Nummern", async () => {
      const ergebnisse = await Promise.all(
        Array.from({ length: 8 }, (_, i) => zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
          method: "POST",
          token: betreiberToken,
          body: {
            aktion: "anlegen",
            mandantId: "m-a",
            rechnungsNummer: `RE-S24-RACE-${i}`,
            positionen: [{ text: "Basis", betragEuro: 79 }],
          },
        }), { jetztIso: JETZT, betreiberFaktorFrischFn: FAKTOR_OK })),
      );
      expect(ergebnisse.every((res) => res.status === 201)).toBe(true);
      const depot = await zahlungLesen(store);
      for (let i = 0; i < 8; i++) {
        expect(depot.rechnungen.some((x) => x.rechnungsNummer === `RE-S24-RACE-${i}`)).toBe(true);
      }

      const dupRace = await Promise.all(
        Array.from({ length: 5 }, () => zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
          method: "POST",
          token: betreiberToken,
          body: {
            aktion: "anlegen",
            mandantId: "m-a",
            rechnungsNummer: "RE-S24-RACE-DUP",
            positionen: [{ text: "Basis", betragEuro: 79 }],
          },
        }), { jetztIso: JETZT, betreiberFaktorFrischFn: FAKTOR_OK })),
      );
      expect(dupRace.map((res) => res.status).sort()).toEqual([201, 409, 409, 409, 409]);
    });

    it("deckelt Überrabattierung auf 0,00 € und prüft USt.- sowie Positionsgrenzen", () => {
      const ueberRabatt = rechnungValidieren({
        mandantId: "m-a",
        rabattBetragEuro: 500,
        steuersatz: 19,
        positionen: [{ text: "Basis", betragEuro: 79 }],
      }, { jetztIso: JETZT });
      expect(ueberRabatt.ok).toBe(true);
      expect(ueberRabatt.rechnung).toMatchObject({
        zwischensummeEuro: 79,
        rabattBetragEuro: 79,
        nettoEuro: 0,
        steuerEuro: 0,
        bruttoEuro: 0,
      });

      expect(rechnungValidieren({ mandantId: "m-a", steuersatz: 0, positionen: [{ text: "X", betragEuro: 10 }] }, { jetztIso: JETZT }).ok).toBe(true);
      expect(rechnungValidieren({ mandantId: "m-a", steuersatz: 100, positionen: [{ text: "X", betragEuro: 10 }] }, { jetztIso: JETZT }).ok).toBe(true);
      expect(rechnungValidieren({ mandantId: "m-a", steuersatz: -0.01 }, { jetztIso: JETZT }).ok).toBe(false);
      expect(rechnungValidieren({ mandantId: "m-a", steuersatz: 100.01 }, { jetztIso: JETZT }).ok).toBe(false);

      const zuViele = Array.from({ length: 61 }, (_, i) => ({ text: `P${i}`, betragEuro: 1 }));
      expect(rechnungValidieren({ mandantId: "m-a", positionen: zuViele }, { jetztIso: JETZT }).ok).toBe(false);
    });
  });

  describe("3. Kündigungs-/Verlängerungsgrenzen & Datumsgrenzen", () => {
    it("prüft Schaltjahr, Fälligkeit und Abrechnungsmonat in rechnungValidieren", () => {
      expect(rechnungValidieren({ mandantId: "m-a", datum: "2024-02-29", faelligAm: "2024-02-29" }, { jetztIso: JETZT }).ok).toBe(true);
      expect(rechnungValidieren({ mandantId: "m-a", datum: "2025-02-29", faelligAm: "2025-03-01" }, { jetztIso: JETZT }).ok).toBe(false);
      expect(rechnungValidieren({ mandantId: "m-a", datum: "2026-12-20", faelligAm: "2026-12-19" }, { jetztIso: JETZT }).ok).toBe(false);
      expect(rechnungValidieren({ mandantId: "m-a", datum: "2026-12-20", abrechnungsMonat: "2026-00" }, { jetztIso: JETZT }).ok).toBe(false);
      expect(rechnungValidieren({ mandantId: "m-a", datum: "2026-12-20", abrechnungsMonat: "2026-13" }, { jetztIso: JETZT }).ok).toBe(false);
    });

    it("trennt Kündigungsgrenzen exakt am Monats-, Schaltjahr- und Jahreswechsel ohne Rückwirkung", () => {
      const m = {
        pakete: ["pflege"],
        paketZustimmungen: [{ paket: "pflege", datum: "2026-01-01", preis: 39, intervall: "monatlich", von: "Leitung" }],
        preisgestaltung: {
          paketKuendigungen: {
            pflege: { bis: "2026-12", zum: "2027-01", von: "Leitung", datum: "2026-12-31" },
          },
        },
      };
      expect(paketGekuendigtZum(m, "pflege", "2026-12-31")).toBe(false);
      expect(abrechnungsGrund(m, "pflege", "2026-12-01", 39)).toBe("zustimmung");
      expect(paketGekuendigtZum(m, "pflege", "2027-01-01")).toBe(true);
      expect(abrechnungsGrund(m, "pflege", "2027-01-01", 39)).toBeNull();

      // Zustimmung am selben Tag oder in der Zukunft gilt nicht rückwirkend
      const mGleich = {
        pakete: ["pflege"],
        paketZustimmungen: [{ paket: "pflege", datum: "2026-12-01", preis: 39, intervall: "monatlich", von: "Leitung" }],
      };
      expect(abrechnungsGrund(mGleich, "pflege", "2026-12-01", 39)).toBeNull();
      expect(abrechnungsGrund(mGleich, "pflege", "2026-12-02", 39)).toBe("zustimmung");

      // Neue rückwirkende Kündigung vor dem laufenden Monat wird abgewiesen / verworfen
      const rueck = {
        pakete: ["pflege"],
        preisgestaltung: {
          paketKuendigungen: {
            pflege: { bis: "2026-11", zum: "2026-12", von: "Leitung", datum: "2026-11-15" },
          },
        },
      };
      expect(paketKuendigungenFehler(rueck, { pakete: ["pflege"] }, "2026-12-20")).not.toBeNull();
      const bereinigt = paketKuendigungenNachServerregel(rueck.preisgestaltung, {}, ["pflege"], "2026-12-20");
      expect(bereinigt.paketKuendigungen).toBeUndefined();
    });
  });

  describe("4. 0 Rückwirkung & Rücklastschrift-Verlauf", () => {
    it("verhindert Rücksprung nach entwurf und weist rückdatierte sowie doppelte Rücklastschriften ab", async () => {
      for (const von of ZAHLUNG_STATUS) {
        expect(ERLAUBTE_UEBERGAENGE[von]).not.toContain("entwurf");
        expect(statusUebergangErlaubt(von, "entwurf")).toBe(false);
      }

      const r = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
        method: "POST",
        token: betreiberToken,
        body: {
          aktion: "anlegen",
          mandantId: "m-a",
          rechnungsNummer: "RE-S24-RL-1",
          datum: "2026-12-15",
          faelligAm: "2026-12-29",
          positionen: [{ text: "Basis", betragEuro: 79 }],
        },
      }), ZOPT(store));
      const id = (await r.json()).rechnung.id;

      // Rücklastschrift im Entwurf -> 409
      const rlEntwurf = await zahlungsstatusBehandeln(req("/api/zahlungsstatus/ruecklastschrift", {
        method: "POST",
        token: betreiberToken,
        body: { id, datum: "2026-12-16", grundcode: "AM04" },
      }), ZOPT(store));
      expect(rlEntwurf.status).toBe(409);

      // Öffnen
      expect((await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
        method: "POST",
        token: betreiberToken,
        body: { aktion: "status", id, status: "offen" },
      }), ZOPT(store))).status).toBe(200);

      // Rückdatierte Rücklastschrift vor Rechnungsdatum -> 422
      const rlVorher = await zahlungsstatusBehandeln(req("/api/zahlungsstatus/ruecklastschrift", {
        method: "POST",
        token: betreiberToken,
        body: { id, datum: "2026-12-14", grundcode: "AC01" },
      }), ZOPT(store));
      expect(rlVorher.status).toBe(422);

      // Gültige erste Rücklastschrift mit hinweis: null
      const rl1 = await zahlungsstatusBehandeln(req("/api/zahlungsstatus/ruecklastschrift", {
        method: "POST",
        token: betreiberToken,
        body: { id, datum: "2026-12-16", grundcode: "AC01", hinweis: null },
      }), ZOPT(store));
      expect(rl1.status).toBe(200);
      expect((await rl1.json()).ruecklastschrift.hinweis).toBe("");

      // Zweite Rücklastschrift direkt aus status=ruecklastschrift -> 409
      const rlDup = await zahlungsstatusBehandeln(req("/api/zahlungsstatus/ruecklastschrift", {
        method: "POST",
        token: betreiberToken,
        body: { id, datum: "2026-12-18", grundcode: "MD01" },
      }), ZOPT(store));
      expect(rlDup.status).toBe(409);

      // Nach Wiederöffnung darf eine zweite Rücklastschrift erfasst werden (Verlauf bleibt vollständig)
      expect((await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
        method: "POST",
        token: betreiberToken,
        body: { aktion: "status", id, status: "offen" },
      }), ZOPT(store))).status).toBe(200);

      const rl2 = await zahlungsstatusBehandeln(req("/api/zahlungsstatus/ruecklastschrift", {
        method: "POST",
        token: betreiberToken,
        body: { id, datum: "2026-12-19", grundcode: "AM04", mahnstatus: "mahnung_1_entwurf" },
      }), ZOPT(store));
      expect(rl2.status).toBe(200);
      const data2 = await rl2.json();
      expect(data2.rechnung.ruecklastschriften).toHaveLength(2);
      expect(data2.rechnung.ruecklastschriften.map((x) => x.grundcode)).toEqual(["AM04", "AC01"]);

      // Kunden-GET darf interne Betreiberkennung erfasstVon, verlauf und ruecklastschriften nicht enthalten
      const kGet = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", { token: kundeAToken }), { store, jetztIso: JETZT });
      expect(kGet.status).toBe(200);
      const kRechnung = (await kGet.json()).rechnungen.find((x) => x.id === id);
      expect(kRechnung).toBeDefined();
      expect(kRechnung.verlauf).toBeUndefined();
      expect(kRechnung.ruecklastschriften).toBeUndefined();
      expect(kRechnung.mandantAnschrift).toBeUndefined();
      expect(kRechnung.zahlungsreferenz).toBeUndefined();
      expect(kRechnung.letzteRuecklastschrift.grundcode).toBe("AM04");
      expect(kRechnung.letzteRuecklastschrift.erfasstVon).toBeUndefined();
    });
  });

  describe("5. Cross-Tenant- & Rollen-Schutz", () => {
    it("sperrt unauth, Nicht-Leserollen und eingeschränkte Sitzungsflags fail-closed", async () => {
      expect((await zahlungsstatusBehandeln(req("/api/zahlungsstatus"), { store, jetztIso: JETZT })).status).toBe(401);
      expect((await zahlungsstatusBehandeln(req("/api/zahlungsstatus/unbekannt", { token: betreiberToken }), { store, jetztIso: JETZT })).status).toBe(404);
      expect((await zahlungsstatusBehandeln(
        req("/api/zahlungsstatus", { method: "POST", token: betreiberToken, origin: "https://evil.example", body: {} }),
        { store, jetztIso: JETZT },
      )).status).toBe(403);

      for (const [label, tok, erwartet] of [
        ["planung", planungAToken, 403],
        ["betriebsrat", betriebsratAToken, 403],
        ["schichtleitung", schichtleitungAToken, 403],
        ["mitarbeiter", mitarbeiterAToken, 403],
        ["betreiberDemo", betreiberDemoToken, 403],
        ["betreiberNurSich", betreiberNurSichToken, 401],
        ["betreiberInt", betreiberIntToken, 403],
        ["betreiberPlatz", betreiberPlatzToken, 403],
        ["leitungADemo", leitungADemoToken, 403],
      ]) {
        const res = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", { token: tok }), { store, jetztIso: JETZT });
        expect(res.status, label).toBe(erwartet);
      }

      // Leitung & Kunde dürfen lesen, aber nicht schreiben oder fremde Mandanten anfragen
      expect((await zahlungsstatusBehandeln(req("/api/zahlungsstatus", { token: leitungAToken }), { store, jetztIso: JETZT })).status).toBe(200);
      expect((await zahlungsstatusBehandeln(req("/api/zahlungsstatus", { token: kundeAToken }), { store, jetztIso: JETZT })).status).toBe(200);
      expect((await zahlungsstatusBehandeln(req("/api/zahlungsstatus?mandantId=m-b", { token: leitungAToken }), { store, jetztIso: JETZT })).status).toBe(403);
      expect((await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
        method: "POST",
        token: kundeAToken,
        body: { aktion: "anlegen", mandantId: "m-a", positionen: [] },
      }), { store, jetztIso: JETZT })).status).toBe(403);

      // Kunde B sieht keine Rechnungen von Mandant A und erhält 403 beim HTML-Download
      const bList = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", { token: leitungBToken }), { store, jetztIso: JETZT });
      expect((await bList.json()).rechnungen.some((x) => x.mandantId === "m-a")).toBe(false);
      expect((await zahlungsstatusBehandeln(
        req("/api/zahlungsstatus/rechnung-html?id=RE-S24-UNIQ-1", { token: leitungBToken }),
        { store, jetztIso: JETZT },
      )).status).toBe(403);
    });

    it("trennt gebundenen Betreiber unter CENTRIC_QA_MODUS=1 strikt vom Fremdmandanten", async () => {
      process.env.CENTRIC_QA_MODUS = "1";
      expect((await zahlungsstatusBehandeln(
        req("/api/zahlungsstatus?mandantId=m-b", { token: qaBetreiberAToken }),
        { store, jetztIso: JETZT },
      )).status).toBe(403);
      expect((await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
        method: "POST",
        token: betreiberToken,
        body: { aktion: "verzug_pruefen" },
      }), { store, jetztIso: JETZT })).status).toBe(403);
      expect((await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
        method: "POST",
        token: qaBetreiberAToken,
        body: { aktion: "anlegen", mandantId: "m-b", rechnungsNummer: "RE-S24-QA-FORB", positionen: [{ text: "X", betragEuro: 10 }] },
      }), ZOPT(store))).status).toBe(403);
      expect((await zahlungsstatusBehandeln(
        req("/api/zahlungsstatus/rechnung-html?id=RE-S24-IMM-2", { token: qaBetreiberAToken }),
        { store, jetztIso: JETZT },
      )).status).toBe(403);

      const listA = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", { token: qaBetreiberAToken }), { store, jetztIso: JETZT });
      expect(listA.status).toBe(200);
      const dataA = await listA.json();
      expect(dataA.rechnungen.every((x) => x.mandantId === "m-a")).toBe(true);
      expect(dataA.audit.every((a) => !a.mandantId || a.mandantId === "m-a")).toBe(true);
    });
  });

  describe("6. buchungAktiv=false & Go-Live-Sperren", () => {
    it("hält buchungAktiv=false, SELBSTBUCHUNG_FREIGEGEBEN=false und erlaubt keine externen PSP-Anbieter", () => {
      expect(ANBIETER).toEqual(["rechnung", "testausgang", "sepa_lastschrift", "ueberweisung"]);
      expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
      expect(optInBereitschaft().externBlockiert).toContain("buchungAktiv");
      expect(optInBereitschaft().externBlockiert).toContain("SELBSTBUCHUNG_FREIGEGEBEN");
      expect(vorgangFristBerechnen({ versandAm: "2026-12-01", zugangAm: "2026-12-02", heute: "2026-12-20" })).toMatchObject({
        buchungAktiv: false,
        weiterbetriebGarantiert: true,
        betriebsEinschraenkung: false,
      });

      const badProvider = rechnungValidieren({
        mandantId: "m-a",
        anbieter: "stripe",
        positionen: [{ text: "Basis", betragEuro: 79 }],
      }, { jetztIso: JETZT });
      expect(badProvider.ok).toBe(false);
    });
  });
});
