/* ==========================================================================
   W11-UI — Betreiber Bank-/SEPA-/Abgleich-API & UI (§ 5.6)

   Deckt ab:
     1. Strikte Betreiber-RBAC (401 unauth, 403 fremde Rolle/Demo/nurSicherung,
        2FA-Pflichtsitzung -> 401 + Sitzungsende, CSRF -> 403, Rate-Limit -> 429).
     2. Frischer 2FA-Code auf allen Schreibrouten (lauf-vorbereiten, import, klaeren).
     3. Harte Sperren geschlossen (LIVE_ZAHLUNG_FREIGEGEBEN, SEPA_AUTO_EINZUG_ERLAUBT,
        BUCHUNG_AKTIV, SELBSTBUCHUNG_FREIGEGEBEN alle false) + 403 LIVE_GESPERRT.
     4. JSON-Schutz: ungültiges JSON, Tiefen-Wächter, Prototype-Pollution, Übergröße.
     5. Lesende Aggregation von `zahlung:zustand` (offen/bezahlt/überfällig/RL-R-Codes,
        nächste Fälligkeiten, monatliche Summen) ohne paralleles Rechnungssystem.
     6. Vorschau-Zahlungslauf (nurVorschau: true, gesperrt: true).
     7. Manueller XML-Import: fail-closed (503) ohne Parser, XXE-/Übergröße-Ablehnung
        (422/413), Import-Persistenz + Audit mit injiziertem Parser, IBAN-Redaktion.
     8. Manuelle Zuordnung (`klaeren`): Mindestbegründung, unbekannte IDs, Konflikt
        bei Doppelzuordnung, vollständiger Audit-Eintrag (`manuellZuordnen`).
     9. SSR-Rendering von BankAbgleichKarte + BetreiberRechnungen (alle 12 § 5.6 Punkte),
        Demo-Schutz sowie Crystal-1.5-Token-Hygiene (keine Inline-Stile, keine Farb-Literale).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  BANK_ABGLEICH_SCHLUESSEL,
  BANK_SPERREN,
  XML_MAX_BYTES,
  erzeugeBankAbgleichHandler,
  bankAbgleichBehandeln,
  config,
} from "../server/funktionen/bank-abgleich.mjs";
import {
  EBICS_AUFTRAGSARTEN,
  GRENKE_BANK_PROFIL,
  bankProfilErstellen,
  protokollNameNormalisieren,
} from "../server/lib/bank/grenke-profil.mjs";
import { erzeugeSepaMandatVerwaltung } from "../server/lib/sepa-mandat.mjs";
import { bankImportVerarbeiten } from "../server/lib/bank/bank-abgleich.mjs";
import { ZAHLUNG_SCHLUESSEL } from "../server/funktionen/zahlungsstatus.mjs";
import { BankAbgleichKarte } from "../src/komponenten/bank-abgleich-karte.jsx";
import { BetreiberRechnungen } from "../src/ansichten/betreiberrechnungen.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");
const FESTE_ZEIT = "2026-12-28T09:00:00.000Z";
const ORIGIN = "https://app.centric.example";

function speicherMock(start = {}) {
  const map = new Map(Object.entries(start).map(([k, v]) => [k, structuredClone(v)]));
  return {
    async get(schl) {
      return map.has(schl) ? structuredClone(map.get(schl)) : null;
    },
    async getWithMetadata(schl) {
      if (!map.has(schl)) return null;
      return { data: structuredClone(map.get(schl)), metadata: {} };
    },
    async getMetadata(schl) {
      return map.has(schl) ? { metadata: {} } : null;
    },
    async setJSON(schl, wert) {
      map.set(schl, structuredClone(wert));
    },
    async list({ prefix = "" } = {}) {
      return { blobs: [...map.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) };
    },
    daten() {
      return Object.fromEntries([...map.entries()].map(([k, v]) => [k, structuredClone(v)]));
    },
  };
}

function beispielZahlungen() {
  return {
    version: 1,
    rechnungen: [
      {
        id: "re-offen-1",
        rechnungsNummer: "RE-202612-001",
        mandantId: "m-alpha",
        mandantName: "Klinik Alpha",
        abrechnungsMonat: "2026-12",
        datum: "2026-12-01",
        faelligAm: "2027-01-10",
        status: "offen",
        bruttoEuro: 119,
        mahnstatus: "keine",
      },
      {
        id: "re-bezahlt-1",
        rechnungsNummer: "RE-202611-002",
        mandantId: "m-beta",
        mandantName: "Praxis Beta",
        abrechnungsMonat: "2026-11",
        datum: "2026-11-01",
        faelligAm: "2026-11-15",
        status: "bezahlt",
        bruttoEuro: 238,
        mahnstatus: "keine",
      },
      {
        id: "re-rl-1",
        rechnungsNummer: "RE-202612-003",
        mandantId: "m-gamma",
        mandantName: "Zentrum Gamma",
        abrechnungsMonat: "2026-12",
        datum: "2026-12-02",
        faelligAm: "2026-12-16",
        status: "ruecklastschrift",
        bruttoEuro: 357,
        mahnstatus: "hinweis_entwurf",
        letzteRuecklastschrift: {
          datum: "2026-12-20",
          grundcode: "AM04",
          hinweis: "Keine Deckung auf Konto",
        },
      },
      {
        id: "re-ueber-1",
        rechnungsNummer: "RE-202611-004",
        mandantId: "m-delta",
        mandantName: "Haus Delta",
        abrechnungsMonat: "2026-11",
        datum: "2026-11-03",
        faelligAm: "2026-11-17",
        status: "ueberfaellig",
        bruttoEuro: 59.5,
        mahnstatus: "mahnung_1_entwurf",
      },
    ],
    audit: [],
  };
}

function anfrage(pfad, { method = "GET", body = null, roh = null, origin = ORIGIN } = {}) {
  const headers = { origin };
  let payload;
  if (roh !== null) {
    headers["content-type"] = "application/json";
    payload = roh;
  } else if (body !== null) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(body);
  }
  return new Request(`${ORIGIN}${pfad}`, { method, headers, body: payload });
}

function handlerErstellen(optionen = {}) {
  const store = optionen.store || speicherMock({ [ZAHLUNG_SCHLUESSEL]: beispielZahlungen() });
  const beendet = [];
  const protokolle = [];
  const sitzung = "sitzung" in optionen
    ? optionen.sitzung
    : { rolle: "betreiber", zweifaktor: true, konto: "betreiber-test-konto" };

  const handler = erzeugeBankAbgleichHandler({
    store,
    jetztIso: FESTE_ZEIT,
    betreiberPflichtFn: () => optionen.pflicht !== false,
    sitzungLesenFn: async () => ({ sitzung }),
    sitzungBeendenFn: async () => { beendet.push(true); },
    merkmalAusFn: () => "merkmal-test",
    herkunftFn: optionen.herkunftFn || ((req) => req.headers.get("origin") === ORIGIN),
    bremseFn: optionen.bremseFn || (async () => ({ frei: true })),
    protokollFn: async (...args) => { protokolle.push(args); },
    faktorPruefFn: optionen.faktorPruefFn || (async ({ code }) => {
      if (code === "123456") return { aktiv: true };
      return {
        antwort: new Response(JSON.stringify({ ok: false, fehler: "Frischer 2FA-Code erforderlich.", zweifaktor: "erforderlich" }), {
          status: 401,
          headers: { "content-type": "application/json" },
        }),
      };
    }),
    ...(optionen.extraDeps || {}),
  });

  return { handler, store, beendet, protokolle };
}

describe("bank-abgleich.mjs: Route-Konfiguration & harte Sperren", () => {
  it("meldet alle 11 erwarteten Pfade mit lesegrenze: true", () => {
    expect(config.lesegrenze).toBe(true);
    expect(config.path).toEqual([
      "/api/bank-abgleich/uebersicht",
      "/api/bank-abgleich/lauf-vorbereiten",
      "/api/bank-abgleich/import",
      "/api/bank-abgleich/klaeren",
      "/api/bank-abgleich/status",
      "/api/bank-abgleich/mandate",
      "/api/bank-abgleich/mandate/detail",
      "/api/bank-abgleich/mandate/status",
      "/api/bank-abgleich/vorankuendigungen",
      "/api/bank-abgleich/vorankuendigungen/status",
      "/api/bank-abgleich/einreichung",
    ]);
  });

  it("hält alle 4 Zahlungs- und Buchungssperren strikt geschlossen", () => {
    expect(BANK_SPERREN).toEqual({
      LIVE_ZAHLUNG_FREIGEGEBEN: false,
      SEPA_AUTO_EINZUG_ERLAUBT: false,
      BUCHUNG_AKTIV: false,
      SELBSTBUCHUNG_FREIGEGEBEN: false,
    });
  });

  it("weist unautorisierte, fremde, Demo-, nurSicherung- und 2FA-lose Sitzungen ab", async () => {
    const fUnauth = handlerErstellen({ sitzung: null });
    expect((await fUnauth.handler(anfrage("/api/bank-abgleich/status"))).status).toBe(401);

    for (const sitzung of [
      { rolle: "leitung", zweifaktor: true, konto: "leitung-test" },
      { rolle: "betreiber", zweifaktor: true, demo: true, konto: "demo-test" },
      { rolle: "betreiber", zweifaktor: true, nurSicherung: true, konto: "sicherung-test" },
      { rolle: "betreiber", zweifaktor: true, intelligence: true, konto: "intel-test" },
      { rolle: "betreiber", zweifaktor: true, platzhalter: true, konto: "platz-test" },
    ]) {
      const f = handlerErstellen({ sitzung });
      expect((await f.handler(anfrage("/api/bank-abgleich/uebersicht"))).status).toBe(403);
    }

    const fOhne2fa = handlerErstellen({ sitzung: { rolle: "betreiber", zweifaktor: false, konto: "betr-ohne" } });
    const res = await fOhne2fa.handler(anfrage("/api/bank-abgleich/status"));
    expect(res.status).toBe(401);
    expect(fOhne2fa.beendet).toHaveLength(1);
  });

  it("prüft CSRF-Herkunft, HTTP-Methode, Rate-Limit und frischen 2FA-Code", async () => {
    const { handler } = handlerErstellen();
    expect((await handler(anfrage("/api/bank-abgleich/status", { method: "POST" }))).status).toBe(405);
    expect((await handler(anfrage("/api/bank-abgleich/lauf-vorbereiten", { method: "GET" }))).status).toBe(405);
    expect((await handler(anfrage("/api/bank-abgleich/lauf-vorbereiten", {
      method: "POST",
      origin: "https://fremd.example",
      body: { zweifaktorCode: "123456" },
    }))).status).toBe(403);

    const ohneCode = await handler(anfrage("/api/bank-abgleich/lauf-vorbereiten", {
      method: "POST",
      body: { monat: "2026-12" },
    }));
    expect(ohneCode.status).toBe(401);

    const gebremst = handlerErstellen({ bremseFn: async () => ({ frei: false, wartet: 30 }) });
    expect((await gebremst.handler(anfrage("/api/bank-abgleich/status"))).status).toBe(429);
  });

  it("blockiert ungültiges JSON, übermäßige Verschachtelungstiefe und verbotene Schlüssel", async () => {
    const { handler } = handlerErstellen();
    expect((await handler(anfrage("/api/bank-abgleich/lauf-vorbereiten", { method: "POST", roh: "{" }))).status).toBe(400);
    expect((await handler(anfrage("/api/bank-abgleich/lauf-vorbereiten", {
      method: "POST",
      roh: '{"__proto__":{"polluted":true},"zweifaktorCode":"123456"}',
    }))).status).toBe(400);

    let tief = { wert: 1 };
    for (let i = 0; i < 70; i++) tief = { a: tief };
    const resTief = await handler(anfrage("/api/bank-abgleich/lauf-vorbereiten", {
      method: "POST",
      body: { daten: tief, zweifaktorCode: "123456" },
    }));
    expect(resTief.status).toBe(400);
  });
});

describe("bank-abgleich.mjs: Fachfunktionen (§ 5.6)", () => {
  it("aggregiert zahlung:zustand lesend inkl. R-Codes, Fälligkeiten, Monatssummen & Sperrstatus", async () => {
    const { handler } = handlerErstellen({
      extraDeps: { modus: "live" }, // darf niemals zu "live" werden
    });
    const res = await handler(anfrage("/api/bank-abgleich/uebersicht"));
    expect(res.status).toBe(200);
    const json = await res.json();

    expect(json.ok).toBe(true);
    expect(json.rechnungen.zusammenfassung.anzahlGesamt).toBe(4);
    expect(json.rechnungen.zusammenfassung.anzahlOffen).toBe(3); // offen + überfällig + RL
    expect(json.rechnungen.zusammenfassung.anzahlBezahlt).toBe(1);
    expect(json.rechnungen.zusammenfassung.anzahlRuecklastschrift).toBe(1);
    expect(json.ruecklastschriften[0].grundcode).toBe("AM04");
    expect(json.naechsteFaelligkeiten.map((f) => f.rechnungId)).toEqual(["re-ueber-1", "re-rl-1", "re-offen-1"]);
    expect(json.monatlicheSummen.map((m) => m.monat)).toEqual(["2026-12", "2026-11"]);
    expect(json.letzterBankabruf).toBeNull();
    expect(json.bankanbindung.bank).toBe("GRENKE Business");
    expect(json.bankanbindung.protokoll).toBe("EBICS 3.0");
    expect(json.bankanbindung.verifizierungsstatus).toBe("unbestaetigt");
    expect(json.bankanbindung.modus).toBe("aus");
    expect(json.bankanbindung.liveUebertragungErlaubt).toBe(false);
    expect(json.freigaben.technisch.length).toBeGreaterThan(0);
    expect(json.freigaben.persoenlich.length).toBeGreaterThan(0);
    expect(json.freigaben.bankseitig.length).toBeGreaterThan(0);
  });

  it("verweigert Live-Übertragung (403 LIVE_GESPERRT) und erstellt nur gesperrte Vorschau-Läufe", async () => {
    const { handler, store } = handlerErstellen();

    for (const bad of [
      { modus: "live", zweifaktorCode: "123456" },
      { einreichen: true, zweifaktorCode: "123456" },
      { uebertragen: true, zweifaktorCode: "123456" },
      { autoEinzug: true, zweifaktorCode: "123456" },
    ]) {
      const r = await handler(anfrage("/api/bank-abgleich/lauf-vorbereiten", { method: "POST", body: bad }));
      expect(r.status).toBe(403);
      expect((await r.json()).code).toBe("LIVE_GESPERRT");
    }

    const okRes = await handler(anfrage("/api/bank-abgleich/lauf-vorbereiten", {
      method: "POST",
      body: { monat: "2026-12", zweifaktorCode: "123456" },
    }));
    expect(okRes.status).toBe(201);
    const json = await okRes.json();
    expect(json.lauf.nurVorschau).toBe(true);
    expect(json.lauf.gesperrt).toBe(true);
    expect(json.lauf.status).toBe("vorschau_gesperrt");
    expect(json.lauf.rechnungIds).toEqual(["re-offen-1"]);
    expect(store.daten()[BANK_ABGLEICH_SCHLUESSEL].zahlungslaeufe).toHaveLength(1);
    expect(store.daten()[ZAHLUNG_SCHLUESSEL].rechnungen).toHaveLength(4); // unberührt
  });

  it("lehnt manuellen XML-Import ohne Parser (503), bei XXE (422) und Übergröße (413) fail-closed ab", async () => {
    const { handler } = handlerErstellen({ extraDeps: { xmlParser: null } });
    const xml = '<?xml version="1.0"?><Document><BkToCstmrStmt/></Document>';

    const ohneParser = await handler(anfrage("/api/bank-abgleich/import", {
      method: "POST",
      body: { format: "camt.053", dateiname: "auszug.xml", xml, zweifaktorCode: "123456" },
    }));
    expect(ohneParser.status).toBe(503);
    expect((await ohneParser.json()).code).toBe("PARSER_NICHT_VERFUEGBAR");

    const xxe = await handler(anfrage("/api/bank-abgleich/import", {
      method: "POST",
      body: {
        format: "camt.053",
        xml: '<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><Document>&xxe;</Document>',
        zweifaktorCode: "123456",
      },
    }));
    expect(xxe.status).toBe(422);
    expect((await xxe.json()).code).toBe("XML_UNZULAESSIG");

    const zuGross = await handler(anfrage("/api/bank-abgleich/import", {
      method: "POST",
      body: { format: "camt.053", xml: `<Document>${"A".repeat(XML_MAX_BYTES + 16)}</Document>`, zweifaktorCode: "123456" },
    }));
    expect(zuGross.status).toBe(413);
  });

  it("übernimmt geparste XML-Einträge mit injiziertem Parser, kürzt IBANs und dokumentiert manuelle Zuordnung", async () => {
    const { handler, store } = handlerErstellen({
      extraDeps: {
        xmlParser: async () => ({
          ok: true,
          zahlungseingaenge: [{ id: "ze-1", datum: "2026-12-27", betragEuro: 238, referenz: "RE-202611-002" }],
          ruecklastschriften: [{ id: "rl-1", datum: "2026-12-27", betragEuro: 119, grundcode: "MD01", hinweis: "Mandat fehlt" }],
          ungeklaerte: [{
            id: "uk-1",
            datum: "2026-12-27",
            betragEuro: 119,
            referenz: "Zahlung DE89370400440532013000 ohne Nummer",
            grund: "Keine Rechnungsnummer",
            art: "crdt_eur_gebucht",
            waehrung: "EUR",
            cdtDbtInd: "CRDT",
            gebucht: true,
          }],
        }),
      },
    });

    const impRes = await handler(anfrage("/api/bank-abgleich/import", {
      method: "POST",
      body: {
        format: "camt.053",
        dateiname: "../ordner/dezember.xml",
        xml: '<?xml version="1.0"?><Document><BkToCstmrStmt/></Document>',
        zweifaktorCode: "123456",
      },
    }));
    expect(impRes.status).toBe(200);
    const impJson = await impRes.json();
    expect(impJson.import.dateiname).toBe("dezember.xml");

    const stand = store.daten()[BANK_ABGLEICH_SCHLUESSEL];
    expect(stand.zahlungseingaenge).toHaveLength(1);
    expect(stand.ungeklaerte[0].referenz).not.toContain("DE89370400440532013000");
    expect(stand.ungeklaerte[0].referenz).toContain("DE**...3000");
    expect(stand.letzterBankabruf.zeitpunkt).toBe(FESTE_ZEIT);

    // Zu kurze Begründung -> 400
    const kurz = await handler(anfrage("/api/bank-abgleich/klaeren", {
      method: "POST",
      body: { vorgangId: "uk-1", rechnungId: "re-offen-1", begruendung: "zu kurz", zweifaktorCode: "123456" },
    }));
    expect(kurz.status).toBe(400);

    // Unbekannte Rechnung -> 404
    const fehltRe = await handler(anfrage("/api/bank-abgleich/klaeren", {
      method: "POST",
      body: { vorgangId: "uk-1", rechnungId: "re-unbekannt", begruendung: "Abgeglichen per Beleg", zweifaktorCode: "123456" },
    }));
    expect(fehltRe.status).toBe(404);

    // Gültige Zuordnung -> 200 + Audit
    const klaerRes = await handler(anfrage("/api/bank-abgleich/klaeren", {
      method: "POST",
      body: {
        vorgangId: "uk-1",
        rechnungId: "re-offen-1",
        begruendung: "Überweisung per Kontoauszug eindeutig Klinik Alpha zugeordnet.",
        zweifaktorCode: "123456",
      },
    }));
    expect(klaerRes.status).toBe(200);
    const klaerJson = await klaerRes.json();
    expect(klaerJson.vorgang.status).toBe("zugeordnet");
    expect(klaerJson.vorgang.zuordnung.rechnungId).toBe("re-offen-1");
    expect(klaerJson.vorgang.zuordnung.zugeordnetAm).toBe(FESTE_ZEIT);
    const audit = store.daten()[BANK_ABGLEICH_SCHLUESSEL].audit;
    expect(audit.some((e) => e.aktion === "manuellZuordnen" && e.id === klaerJson.auditId && e.vorgangId === "uk-1" && e.details?.begruendung)).toBe(true);

    // Doppelzuordnung -> 409
    const doppelt = await handler(anfrage("/api/bank-abgleich/klaeren", {
      method: "POST",
      body: {
        vorgangId: "uk-1",
        rechnungId: "re-offen-1",
        begruendung: "Noch einmal zuordnen versuchen",
        zweifaktorCode: "123456",
      },
    }));
    expect(doppelt.status).toBe(409);
  });

  it("deckt Review-Runde-1-Wächter ab: modus LIVE, unbekannter Modus, Parser-Fehler, Duplikat-SHA, storniert, 2FA-Einrichten, QA-Raum, IBAN-Separatoren & abrechnungsMonat-Fallback", async () => {
    // 1. modus: "LIVE" -> 403 LIVE_GESPERRT, unbekannter Modus -> 400
    const basis = handlerErstellen();
    for (const m of ["LIVE", " Live ", "live"]) {
      const r = await basis.handler(anfrage("/api/bank-abgleich/lauf-vorbereiten", {
        method: "POST",
        body: { modus: m, zweifaktorCode: "123456" },
      }));
      expect(r.status).toBe(403);
      expect((await r.json()).code).toBe("LIVE_GESPERRT");
    }
    const falscherModus = await basis.handler(anfrage("/api/bank-abgleich/lauf-vorbereiten", {
      method: "POST",
      body: { modus: "sandbox", zweifaktorCode: "123456" },
    }));
    expect(falscherModus.status).toBe(400);
    expect((await falscherModus.json()).code).toBe("MODUS_UNGUELTIG");

    // 2. faktorPruefFn -> { aktiv: false } => 403 ZWEIFAKTOR_EINRICHTEN
    const ohneAktiv = handlerErstellen({ faktorPruefFn: async () => ({ aktiv: false }) });
    const zfRes = await ohneAktiv.handler(anfrage("/api/bank-abgleich/lauf-vorbereiten", {
      method: "POST",
      body: { monat: "2026-12" },
    }));
    expect(zfRes.status).toBe(403);
    expect((await zfRes.json()).code).toBe("ZWEIFAKTOR_EINRICHTEN");

    // 3. xmlParser wirft Ausnahme => 422 XML_UNGUELTIG ohne Rohdaten-Leak
    const werfend = handlerErstellen({
      extraDeps: {
        xmlParser: async () => { throw new Error("Geheimer Stack DE89370400440532013000"); },
      },
    });
    const errRes = await werfend.handler(anfrage("/api/bank-abgleich/import", {
      method: "POST",
      body: {
        format: "camt.053",
        xml: '<?xml version="1.0"?><Document><BkToCstmrStmt/></Document>',
        zweifaktorCode: "123456",
      },
    }));
    expect(errRes.status).toBe(422);
    const errText = await errRes.text();
    expect(JSON.parse(errText).code).toBe("XML_UNGUELTIG");
    expect(errText).not.toContain("Geheimer Stack");

    // 4. Duplikat-SHA-256 => 409 IMPORT_DUPLIKAT + deterministische ID + IBAN-Bindestrich/NBSP/Tab + SYSTEM-Text erlaubt + <!ELEMENT abgelehnt
    const doppel = handlerErstellen({
      extraDeps: {
        xmlParser: async () => ({
          ok: true,
          zahlungseingaenge: [{ datum: "2026-12-27", betragEuro: 99, referenz: "IBAN DE89-3704\u00A00044\t0532-0130-00" }],
          ungeklaerte: [{ datum: "2026-12-27", betragEuro: 50, referenz: "SYSTEM 'foo'", grund: "Test" }],
        }),
      },
    });
    const xmlMitSystem = '<?xml version="1.0"?><Document><Ustrd>SYSTEM \'foo\'</Ustrd></Document>';
    const imp1 = await doppel.handler(anfrage("/api/bank-abgleich/import", {
      method: "POST",
      body: { format: "camt.053", dateiname: "eins.xml", xml: xmlMitSystem, zweifaktorCode: "123456" },
    }));
    expect(imp1.status).toBe(200);
    const stand1 = doppel.store.daten()[BANK_ABGLEICH_SCHLUESSEL];
    expect(stand1.zahlungseingaenge[0].id).toMatch(/^ze_[0-9a-f]{16}$/);
    expect(stand1.zahlungseingaenge[0].referenz).not.toContain("0532-0130-00");
    expect(stand1.zahlungseingaenge[0].referenz).toContain("DE**...3000");

    const imp2 = await doppel.handler(anfrage("/api/bank-abgleich/import", {
      method: "POST",
      body: { format: "camt.053", dateiname: "zwei.xml", xml: xmlMitSystem, zweifaktorCode: "123456" },
    }));
    expect(imp2.status).toBe(409);
    expect((await imp2.json()).code).toBe("IMPORT_DUPLIKAT");
    expect(doppel.store.daten()[BANK_ABGLEICH_SCHLUESSEL].importHistorie).toHaveLength(1);

    const dtdElem = await doppel.handler(anfrage("/api/bank-abgleich/import", {
      method: "POST",
      body: { format: "camt.053", xml: "<!ELEMENT foo ANY><Document/>", zweifaktorCode: "123456" },
    }));
    expect(dtdElem.status).toBe(422);
    expect((await dtdElem.json()).code).toBe("XML_UNZULAESSIG");

    // 5. klaeren auf stornierte Rechnung => 409 RECHNUNG_STORNIERT
    const stornoStore = speicherMock({
      [ZAHLUNG_SCHLUESSEL]: {
        version: 1,
        rechnungen: [
          { id: "re-storno", rechnungsNummer: "RE-STORNO", status: "storniert", bruttoEuro: 50, datum: "2026-12-01", mandantId: "m-a" },
          { id: "re-ohne-mon", rechnungsNummer: "RE-FB", status: "offen", bruttoEuro: 77, datum: "2026-10-15", mandantId: "m-a" },
        ],
        audit: [],
      },
      [BANK_ABGLEICH_SCHLUESSEL]: {
        version: 1,
        ungeklaerte: [{ id: "uk-storno", datum: "2026-12-20", betragEuro: 50, status: "offen", zuordnung: null }],
        zahlungslaeufe: [],
        einzuege: [],
        zahlungseingaenge: [],
        ruecklastschriften: [],
        importHistorie: [],
        letzterBankabruf: null,
        audit: [],
      },
    });
    const stornoFx = handlerErstellen({ store: stornoStore });
    const stornoRes = await stornoFx.handler(anfrage("/api/bank-abgleich/klaeren", {
      method: "POST",
      body: { vorgangId: "uk-storno", rechnungId: "re-storno", begruendung: "Test auf stornierter Rechnung", zweifaktorCode: "123456" },
    }));
    expect(stornoRes.status).toBe(409);
    expect((await stornoRes.json()).code).toBe("RECHNUNG_STORNIERT");

    // 6. abrechnungsMonat-Fallback aus datum in lauf-vorbereiten
    const fbLauf = await stornoFx.handler(anfrage("/api/bank-abgleich/lauf-vorbereiten", {
      method: "POST",
      body: { monat: "2026-10", zweifaktorCode: "123456" },
    }));
    expect(fbLauf.status).toBe(201);
    expect((await fbLauf.json()).lauf.rechnungIds).toEqual(["re-ohne-mon"]);

    // 7. QA-Raum-Isolation (CENTRIC_QA_MODUS=1 + s.bestand)
    const vorherQa = process.env.CENTRIC_QA_MODUS;
    process.env.CENTRIC_QA_MODUS = "1";
    try {
      const qaStore = speicherMock({
        "bestand:qa-abnahme": { mandanten: [{ id: "m-qa", name: "QA Haus" }] },
        "bestand:prod-raum": { mandanten: [{ id: "m-fremd", name: "Fremd Haus" }] },
        [ZAHLUNG_SCHLUESSEL]: {
          version: 1,
          rechnungen: [
            { id: "re-qa", raum: "qa-abnahme", mandantId: "m-qa", mandantName: "QA Haus", status: "offen", bruttoEuro: 100, datum: "2026-12-01", abrechnungsMonat: "2026-12" },
            { id: "re-fremd", raum: "prod-raum", mandantId: "m-fremd", mandantName: "Fremd Haus", status: "offen", bruttoEuro: 999, datum: "2026-12-01", abrechnungsMonat: "2026-12" },
          ],
          audit: [],
        },
        [BANK_ABGLEICH_SCHLUESSEL]: {
          version: 1,
          zahlungslaeufe: [{ id: "lauf-global", monat: "2026-12", anzahl: 1, summeEuro: 999 }],
          einzuege: [],
          zahlungseingaenge: [],
          ruecklastschriften: [],
          ungeklaerte: [{ id: "uk-global", datum: "2026-12-10", betragEuro: 999, status: "offen" }],
          importHistorie: [{ id: "imp-global", format: "camt.053", sha256: "abc" }],
          letzterBankabruf: { zeitpunkt: FESTE_ZEIT, quelle: "global" },
          audit: [],
        },
      });
      const qaFx = handlerErstellen({
        store: qaStore,
        sitzung: { rolle: "betreiber", zweifaktor: true, bestand: "qa-abnahme", konto: "qa-betreiber" },
      });

      const qaUebersicht = await qaFx.handler(anfrage("/api/bank-abgleich/uebersicht"));
      expect(qaUebersicht.status).toBe(200);
      const qaJson = await qaUebersicht.json();
      expect(qaJson.rechnungen.zusammenfassung.anzahlGesamt).toBe(1);
      expect(qaJson.rechnungen.offen[0].id).toBe("re-qa");
      expect(qaJson.zahlungslaeufe).toEqual([]);
      expect(qaJson.ungeklaerte).toEqual([]);
      expect(qaJson.importHistorie).toEqual([]);
      expect(qaJson.letzterBankabruf).toBeNull();

      const qaStatus = await qaFx.handler(anfrage("/api/bank-abgleich/status"));
      expect((await qaStatus.json()).letzterBankabruf).toBeNull();

      const qaPost = await qaFx.handler(anfrage("/api/bank-abgleich/lauf-vorbereiten", {
        method: "POST",
        body: { monat: "2026-12", zweifaktorCode: "123456" },
      }));
      expect(qaPost.status).toBe(403);
      expect((await qaPost.json()).code).toBe("QA_RAUM_SCHREIBGESPERRT");
    } finally {
      if (vorherQa === undefined) delete process.env.CENTRIC_QA_MODUS;
      else process.env.CENTRIC_QA_MODUS = vorherQa;
    }
  });

  it("E2E mit echtem Default-iso20022XmlParsen & bankKonfigAusUmgebung + W-R14 Alignments (CD1, protokollNameNormalisieren, '|' verboten)", async () => {
    // 1. W-R14: CD1 (unbestaetigt: true) & protokollNameNormalisieren
    expect(EBICS_AUFTRAGSARTEN.CD1).toBeDefined();
    expect(EBICS_AUFTRAGSARTEN.CD1.unbestaetigt).toBe(true);
    expect(protokollNameNormalisieren("ebics_3_0")).toBe("ebics_3_0");
    expect(protokollNameNormalisieren("ebics30")).toBe("ebics_3_0");
    expect(protokollNameNormalisieren("fints_hbci")).toBe("fints_hbci");
    expect(protokollNameNormalisieren("fints")).toBe("fints_hbci");
    expect(protokollNameNormalisieren("unbekannt")).toBeNull();

    // 2. Default-Deps über bankAbgleichBehandeln (OHNE xmlParser / statusFn Override!)
    const store = speicherMock({ [ZAHLUNG_SCHLUESSEL]: beispielZahlungen() });
    const realDeps = {
      store,
      jetztIso: FESTE_ZEIT,
      betreiberPflichtFn: () => true,
      sitzungLesenFn: async () => ({ sitzung: { rolle: "betreiber", zweifaktor: true, konto: "betreiber-e2e" } }),
      sitzungBeendenFn: async () => {},
      merkmalAusFn: () => "merkmal-e2e",
      herkunftFn: (req) => req.headers.get("origin") === ORIGIN,
      bremseFn: async () => ({ frei: true }),
      protokollFn: async () => {},
      faktorPruefFn: async ({ code }) => (code === "123456" ? { aktiv: true } : { aktiv: false }),
    };

    const statusRes = await bankAbgleichBehandeln(anfrage("/api/bank-abgleich/status"), realDeps);
    expect(statusRes.status).toBe(200);
    const statusJson = await statusRes.json();
    expect(statusJson.bankanbindung.parserVerfuegbar).toBe(true);
    expect(statusJson.bankanbindung.unbestaetigt).toBe(true);
    expect(statusJson.bankanbindung.verifizierungsstatus).toBe("unbestaetigt");
    expect(statusJson.bankanbindung.liveUebertragungErlaubt).toBe(false);
    expect(statusJson.bankanbindung.protokollNorm).toBe("ebics_3_0");
    expect(statusJson.sperren).toEqual({
      LIVE_ZAHLUNG_FREIGEGEBEN: false,
      SEPA_AUTO_EINZUG_ERLAUBT: false,
      BUCHUNG_AKTIV: false,
      SELBSTBUCHUNG_FREIGEGEBEN: false,
    });

    // 3. Synthetisches camt.053: Einzelgutschrift EUR + Sammler ohne TxDtls + USD-Konflikt + Rücklastschrift MD01
    const camt053Xml = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08">
  <BkToCstmrStmt>
    <GrpHdr><MsgId>MSG-E2E-1</MsgId><CreDtTm>2026-12-28T08:00:00Z</CreDtTm></GrpHdr>
    <Stmt>
      <Id>STMT-1</Id>
      <Acct><Ccy>EUR</Ccy></Acct>
      <Ntry>
        <AcctSvcrRef>REF-SINGLE-1</AcctSvcrRef>
        <Amt Ccy="EUR">119.00</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><TxDtls>
          <Refs><EndToEndId>RE-202612-001</EndToEndId></Refs>
          <Amt Ccy="EUR">119.00</Amt>
          <CdtDbtInd>CRDT</CdtDbtInd>
        </TxDtls></NtryDtls>
      </Ntry>
      <Ntry>
        <AcctSvcrRef>REF-BATCH-NO-TX</AcctSvcrRef>
        <Amt Ccy="EUR">500.00</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><Btch><NbOfTxs>2</NbOfTxs></Btch></NtryDtls>
      </Ntry>
      <Ntry>
        <AcctSvcrRef>REF-USD-1</AcctSvcrRef>
        <Amt Ccy="USD">50.00</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2026-12-28</Dt></BookgDt>
      </Ntry>
      <Ntry>
        <AcctSvcrRef>REF-RL-MD01</AcctSvcrRef>
        <Amt Ccy="EUR">89.00</Amt>
        <CdtDbtInd>DBIT</CdtDbtInd>
        <RvslInd>true</RvslInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><TxDtls>
          <Refs><EndToEndId>E2E-RL-1</EndToEndId></Refs>
          <Amt Ccy="EUR">89.00</Amt>
          <CdtDbtInd>DBIT</CdtDbtInd>
          <RtrInf><Rsn><Cd>MD01</Cd></Rsn><AddtlInf>Kein Mandat</AddtlInf></RtrInf>
        </TxDtls></NtryDtls>
      </Ntry>
      <Ntry>
        <AcctSvcrRef>REF-RL-USD</AcctSvcrRef>
        <Amt Ccy="USD">42.00</Amt>
        <CdtDbtInd>DBIT</CdtDbtInd>
        <RvslInd>true</RvslInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><TxDtls>
          <Refs><EndToEndId>E2E-RL-USD</EndToEndId></Refs>
          <Amt Ccy="USD">42.00</Amt>
          <CdtDbtInd>DBIT</CdtDbtInd>
          <RtrInf><Rsn><Cd>AM04</Cd></Rsn></RtrInf>
        </TxDtls></NtryDtls>
      </Ntry>
    </Stmt>
  </BkToCstmrStmt>
</Document>`;

    const impCamt = await bankAbgleichBehandeln(anfrage("/api/bank-abgleich/import", {
      method: "POST",
      body: { format: "camt.053", dateiname: "e2e-camt053.xml", xml: camt053Xml, zweifaktorCode: "123456" },
    }), realDeps);
    expect(impCamt.status).toBe(200);
    const impCamtJson = await impCamt.json();
    expect(impCamtJson.import.buchungenAnzahl).toBe(1);
    expect(impCamtJson.import.ungeklaertAnzahl).toBe(3); // Sammler ohne TxDtls + USD-Gutschrift + USD-Rücklastschrift
    expect(impCamtJson.import.ruecklastschriftenAnzahl).toBe(1);

    const zustand1 = store.daten()[BANK_ABGLEICH_SCHLUESSEL];
    expect(zustand1.zahlungseingaenge[0].id).toMatch(/^ze_[0-9a-f]{16}$/);
    expect(zustand1.zahlungseingaenge[0].betragEuro).toBe(119);
    expect(zustand1.ungeklaerte.some((u) => u.grund.includes("camt.054"))).toBe(true);
    expect(zustand1.ungeklaerte.some((u) => u.grund.includes("Währung"))).toBe(true);
    expect(zustand1.ungeklaerte.some((u) => u.referenz === "REF-RL-USD" && u.grund === "Währungskonflikt")).toBe(true);
    expect(zustand1.ruecklastschriften[0]).toMatchObject({
      grundcode: "MD01",
      mandatPruefenEmpfohlen: true,
      gebuehrCent: null,
    });

    // 3b. USD-Kontoauszug mit Rücklastschrift AM04 trifft direkt den DBIT/Rücklast-Währungscheck
    const camtUsdRlXml = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08">
  <BkToCstmrStmt>
    <GrpHdr><MsgId>MSG-E2E-USD-RL</MsgId><CreDtTm>2026-12-28T08:05:00Z</CreDtTm></GrpHdr>
    <Stmt>
      <Id>STMT-USD-1</Id>
      <Acct><Ccy>USD</Ccy></Acct>
      <Ntry>
        <AcctSvcrRef>REF-RL-USD-DIRECT</AcctSvcrRef>
        <Amt Ccy="USD">42.00</Amt>
        <CdtDbtInd>DBIT</CdtDbtInd>
        <RvslInd>true</RvslInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><TxDtls>
          <Refs><EndToEndId>E2E-RL-USD-DIRECT</EndToEndId></Refs>
          <Amt Ccy="USD">42.00</Amt>
          <CdtDbtInd>DBIT</CdtDbtInd>
          <RtrInf><Rsn><Cd>AM04</Cd></Rsn></RtrInf>
        </TxDtls></NtryDtls>
      </Ntry>
    </Stmt>
  </BkToCstmrStmt>
</Document>`;
    const impUsdRl = await bankAbgleichBehandeln(anfrage("/api/bank-abgleich/import", {
      method: "POST",
      body: { format: "camt.053", dateiname: "e2e-usd-rl.xml", xml: camtUsdRlXml, zweifaktorCode: "123456" },
    }), realDeps);
    expect(impUsdRl.status).toBe(200);
    const impUsdRlJson = await impUsdRl.json();
    expect(impUsdRlJson.import.ruecklastschriftenAnzahl).toBe(0);
    expect(impUsdRlJson.import.ungeklaertAnzahl).toBe(1);
    const zustandUsd = store.daten()[BANK_ABGLEICH_SCHLUESSEL];
    expect(zustandUsd.ungeklaerte.some((u) => u.referenz === "E2E-RL-USD-DIRECT" && u.grund === "Währungskonflikt (USD)")).toBe(true);

    // 4. Synthetisches pain.002: NIEMALS zahlungseingaenge (Invariante 1!)
    const pain002Xml = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.002.001.10">
  <CstmrPmtStsRpt>
    <GrpHdr><MsgId>MSG-P002-1</MsgId><CreDtTm>2026-12-28T08:15:00Z</CreDtTm></GrpHdr>
    <OrgnlPmtInfAndSts>
      <OrgnlPmtInfId>PMT-1</OrgnlPmtInfId>
      <TxInfAndSts>
        <OrgnlEndToEndId>E2E-ACCP</OrgnlEndToEndId>
        <TxSts>ACCP</TxSts>
        <OrgnlTxRef><Amt><InstdAmt Ccy="EUR">119.00</InstdAmt></Amt></OrgnlTxRef>
      </TxInfAndSts>
      <TxInfAndSts>
        <OrgnlEndToEndId>E2E-RJCT</OrgnlEndToEndId>
        <TxSts>RJCT</TxSts>
        <StsRsnInf><Rsn><Cd>AC04</Cd></Rsn></StsRsnInf>
        <OrgnlTxRef><Amt><InstdAmt Ccy="EUR">249.00</InstdAmt></Amt></OrgnlTxRef>
      </TxInfAndSts>
    </OrgnlPmtInfAndSts>
  </CstmrPmtStsRpt>
</Document>`;

    const impPain = await bankAbgleichBehandeln(anfrage("/api/bank-abgleich/import", {
      method: "POST",
      body: { format: "pain.002", dateiname: "e2e-pain002.xml", xml: pain002Xml, zweifaktorCode: "123456" },
    }), realDeps);
    expect(impPain.status).toBe(200);
    const impPainJson = await impPain.json();
    expect(impPainJson.import.buchungenAnzahl).toBe(0);
    expect(impPainJson.import.einzuegeAnzahl).toBe(1);
    expect(impPainJson.import.ungeklaertAnzahl).toBe(1);

    // 5. Format-Abweichung -> 422
    const mismatch = await bankAbgleichBehandeln(anfrage("/api/bank-abgleich/import", {
      method: "POST",
      body: { format: "camt.053", dateiname: "falsch.xml", xml: pain002Xml, zweifaktorCode: "123456" },
    }), realDeps);
    expect(mismatch.status).toBe(422);

    // 6. '|' in mandantId wird abgewiesen (HTTP 400 + Core-Lib Fehler)
    const pipeHttp = await bankAbgleichBehandeln(anfrage("/api/bank-abgleich/import", {
      method: "POST",
      body: { format: "camt.053", mandantId: "m-a|b", xml: camt053Xml, zweifaktorCode: "123456" },
    }), realDeps);
    expect(pipeHttp.status).toBe(400);
    expect((await pipeHttp.json()).code).toBe("MANDANT_UNGUELTIG");

    await expect(bankImportVerarbeiten({
      store: speicherMock(),
      xml: camt053Xml,
      mandantId: "m-a|b",
      jetzt: FESTE_ZEIT,
    })).rejects.toThrow(/mandantId/);
  });
});

describe("BankAbgleichKarte & BetreiberRechnungen: SSR & Crystal 1.5", () => {
  it("rendert alle 12 § 5.6 Bereiche im Demo-Modus ohne Fehler", () => {
    const html = renderToStaticMarkup(h(BankAbgleichKarte, { demo: true, standardMonat: "2026-12" }));
    for (const text of [
      "Offene &amp; bezahlte Posten",
      "Vorbereitete Zahlungsläufe (nur Vorschau / gesperrt)",
      "Eingereichte &amp; ausstehende Einzüge",
      "Erfolgreiche Zahlungseingänge",
      "Rücklastschriften (inkl. R-Code)",
      "Ungeklärte Zahlungsvorgänge &amp; manuelle Zuordnung",
      "Nächste Fälligkeiten",
      "Monatliche Zahlungssummen",
      "Letzter erfolgreicher Bankdatenabruf",
      "GRENKE Business",
      "EBICS 3.0",
      "Unbestätigt",
      "LIVE_ZAHLUNG_FREIGEGEBEN: geschlossen",
      "SEPA_AUTO_EINZUG_ERLAUBT: geschlossen",
      "BUCHUNG_AKTIV: geschlossen",
      "SELBSTBUCHUNG_FREIGEGEBEN: geschlossen",
      "Erforderliche Freigaben (technisch / persönlich / bankseitig)",
      "Manueller XML-Dateiimport (camt.052/053/054, pain.002)",
    ]) {
      expect(html).toContain(text);
    }
  });

  it("ist direkt im zahlungenSlot von BetreiberRechnungen eingebettet (ohne Duplikat oder statische Hinweiskarte)", () => {
    const props = {
      db: { mandanten: [], rechnungen: [], betreiber: null },
      akt: { setzeBetreiber: () => {}, rechnungslauf: () => {}, rechnungPDF: () => {}, rechnungWord: () => {} },
    };
    const standardHtml = renderToStaticMarkup(h(BetreiberRechnungen, props));
    expect(standardHtml).toContain('role="tab"');
    expect(standardHtml).toContain(">Zahlungen</button>");
    expect(standardHtml).not.toContain("GRENKE-/EBICS-Status, Rücklastschriften und XML-Import werden in der Zahlungsstatus- und Bankabgleichskarte verwaltet.");
    expect(standardHtml).not.toContain("Bank, SEPA &amp; Abgleich (gesperrt / Testmodus)");

    const zahlungenHtml = renderToStaticMarkup(h(BetreiberRechnungen, { ...props, initialHubTab: "zahlungen" }));
    expect(zahlungenHtml).toContain("Bank, SEPA &amp; Abgleich (gesperrt / Testmodus)");
    expect(zahlungenHtml).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*>Zahlungen<\/button>/);
    expect(zahlungenHtml).toContain("LIVE_ZAHLUNG_FREIGEGEBEN: geschlossen");
    expect(zahlungenHtml).toContain("SEPA_AUTO_EINZUG_ERLAUBT: geschlossen");
    expect(zahlungenHtml).toContain("BUCHUNG_AKTIV: geschlossen");
    expect(zahlungenHtml).toContain("SELBSTBUCHUNG_FREIGEGEBEN: geschlossen");
    expect(zahlungenHtml).not.toContain("GRENKE-/EBICS-Status, Rücklastschriften und XML-Import werden in der Zahlungsstatus- und Bankabgleichskarte verwaltet.");
  });

  it("hält Crystal-1.5-Regeln ein: keine Inline-Stile und keine Farb-Literale", () => {
    const jsx = lies("src/komponenten/bank-abgleich-karte.jsx").replace(/PR\s+#\d+(?:\s*\/\s*#\d+)?/g, "");
    expect(jsx).not.toMatch(/style\s*=\s*\{\{/);
    expect(jsx).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/i);

    const css = lies("src/crystal15/zahlungsstatus.css");
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/i);
    expect(css).not.toMatch(/transition\s*:\s*all\b/i);
    expect(css).not.toContain("--v4-surface");
    expect(css).toContain(".c15-bank-karte .inp");
    expect(css).toContain(".c15-bank-karte .sel");
  });

  it("wertet Live-Freigaben und persistentes Mandat auf lauf-vorbereiten dynamisch aus (§ 16)", async () => {
    const bestaetigtRes = bankProfilErstellen({
      hostUrl: "https://ebics.example/host",
      hostId: "GRKTEST",
      customerId: "CUST1",
      partnerId: "PART1",
      userId: "USER1",
      glaeubigerId: "DE98ZZZ09999999999",
      iban: "DE89370400440532013000",
      bic: "COBADEFFXXX",
      tageslimitCent: 500000,
      einzellimitCent: 100000,
      sammlerMaxTransaktionen: 100,
      cutOffZeit: "16:00",
      auftragsarten: ["CD1", "CDD", "C53", "CRZ"],
      fintsAlternative: { endpoint: "https://fints.example/hbci", blz: "12345678", tanVerfahren: "App" },
      veuFreigabeVerfahren: "getrennt_persoenlich",
      bestaetigungsRef: "GRK-DOC-2026-99",
      bestaetigteFelder: [...GRENKE_BANK_PROFIL.unbestaetigteFelder],
    });
    expect(bestaetigtRes.ok).toBe(true);

    const fx = handlerErstellen({
      extraDeps: { modus: "produktiv", profil: bestaetigtRes.profil },
    });

    const vorherSnap = globalThis.__CENTRIC_BETREIBER_FREIGABEN__;
    try {
      globalThis.__CENTRIC_BETREIBER_FREIGABEN__ = {
        integritaetOk: true,
        notAus: false,
        schalter: {
          LIVE_ZAHLUNG_FREIGEGEBEN: { wert: true },
          SEPA_AUTO_EINZUG_ERLAUBT: { wert: true },
          BUCHUNG_AKTIV: { wert: true },
          SELBSTBUCHUNG_FREIGEGEBEN: { wert: true },
        },
      };

      const statusRes = await fx.handler(anfrage("/api/bank-abgleich/status"));
      expect(statusRes.status).toBe(200);
      const statusJson = await statusRes.json();
      expect(statusJson.bankanbindung.liveUebertragungErlaubt).toBe(true);
      expect(statusJson.autoSperren).toEqual({
        AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN: false,
        AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN: false,
        AUTO_MAHNUNG_LIVE_FREIGEGEBEN: false,
      });

      // Ohne dauerhaft gespeichertes aktives Mandat blockiert der Produktiv-Lauf fail-closed
      const ohneMandat = await fx.handler(anfrage("/api/bank-abgleich/lauf-vorbereiten", {
        method: "POST",
        body: { modus: "live", rechnungIds: ["re-offen-1"], zweifaktorCode: "123456" },
      }));
      expect(ohneMandat.status).toBe(409);
      expect((await ohneMandat.json()).code).toBe("MANDAT_NICHT_AKTIV");

      const verw = erzeugeSepaMandatVerwaltung({ store: fx.store, raum: "standard", jetzt: () => FESTE_ZEIT });
      await verw.mandatAnlegen({
        mandantId: "m-alpha",
        mandatReferenz: "CENTRIC-LIVE-001",
        schema: "CORE",
        unterschriftsDatum: "2026-12-10",
        kontoinhaber: "Klinik Alpha",
        iban: "DE89370400440532013000",
        bic: "COBADEFFXXX",
        glaeubigerId: "DE98ZZZ09999999999",
        idempotenzSchluessel: "idem-live-mndt-create-1",
        jetztIso: FESTE_ZEIT,
      });
      await verw.mandatStatusWechseln({
        mandantId: "m-alpha",
        mandatReferenz: "CENTRIC-LIVE-001",
        zielStatus: "aktiv",
        ereignisDatum: "2026-12-12",
        pruefungBestaetigt: true,
        nachweis: { art: "digital_signiert", referenz: "SIG-LIVE-01", datum: "2026-12-10" },
        idempotenzSchluessel: "idem-live-mndt-aktiv-1",
        jetztIso: FESTE_ZEIT,
      });

      // Ohne Pre-Notification blockiert der Produktiv-Lauf fail-closed
      const ohnePn = await fx.handler(anfrage("/api/bank-abgleich/lauf-vorbereiten", {
        method: "POST",
        body: { modus: "live", rechnungIds: ["re-offen-1"], zweifaktorCode: "123456" },
      }));
      expect(ohnePn.status).toBe(409);
      expect((await ohnePn.json()).code).toBe("VORANKUENDIGUNG_FEHLT");

      // Mit Pre-Notification im Status entwurf bleibt es blockiert
      await verw.preNotificationVorbereiten({
        mandantId: "m-alpha",
        mandatReferenz: "CENTRIC-LIVE-001",
        rechnungsNummer: "RE-202612-001",
        rechnungId: "re-offen-1",
        betragCent: 11900,
        versandDatum: "2026-12-20",
        faelligkeitsDatum: "2027-01-10",
        idempotenzSchluessel: "idem-live-pn-w11-01",
        jetztIso: FESTE_ZEIT,
      });
      const entwurfPn = await fx.handler(anfrage("/api/bank-abgleich/lauf-vorbereiten", {
        method: "POST",
        body: { modus: "live", rechnungIds: ["re-offen-1"], zweifaktorCode: "123456" },
      }));
      expect(entwurfPn.status).toBe(409);
      expect((await entwurfPn.json()).code).toBe("VORANKUENDIGUNG_NICHT_VERSENDET");

      await verw.preNotificationStatusWechseln({
        mandantId: "m-alpha",
        idempotenzSchluessel: "idem-live-pn-w11-01",
        zielStatus: "versendet",
        zustellnachweis: { kanal: "email", referenz: "mail-ref-w11-01" },
        jetztIso: FESTE_ZEIT,
      });

      const mitMandat = await fx.handler(anfrage("/api/bank-abgleich/lauf-vorbereiten", {
        method: "POST",
        body: { modus: "live", rechnungIds: ["re-offen-1"], zweifaktorCode: "123456" },
      }));
      expect(mitMandat.status).toBe(201);
      const mitMandatJson = await mitMandat.json();
      expect(mitMandatJson.liveUebertragungErlaubt).toBe(true);
      expect(mitMandatJson.lauf).toMatchObject({
        modus: "live",
        nurVorschau: false,
        gesperrt: false,
        status: "freigabebereit_produktiv",
      });
    } finally {
      if (vorherSnap === undefined) delete globalThis.__CENTRIC_BETREIBER_FREIGABEN__;
      else globalThis.__CENTRIC_BETREIBER_FREIGABEN__ = vorherSnap;
    }
  });
});
