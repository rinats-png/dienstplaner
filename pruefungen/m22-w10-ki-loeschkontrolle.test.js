/* ==========================================================================
   M22 W10 — 7-TAGE-KI-LÖSCHKONTROLLE, HANDLER, UI (Crystal 1.5) & GUTACHTEN-ENV

   Geprüft:
   - Strenge Weißliste (lehnt Klarnamen, Prompts, E-Mail, personId, Freitext ab)
   - Tag-0 fail-closed (`erfasseUebermittlung`)
   - ZDR (`fristTage: 0`) mit und ohne geprüften Vertragsnachweis
   - Tag-6-Erinnerung idempotent (0 Klarnamen/Prompts im Alarm-Payload)
   - Tag-7-Auto-Pause via `pruefeFristen` UND live via `pruefeFreigabe` ohne Cron
   - `"angefragt"` gilt ausdrücklich NICHT als Löschbestätigung
   - Lesefehler / beschädigter Store → fail-closed Pause
   - Kontrollierte Wiederfreigabe (`nachweisPruefen`, `wiederfreigabe`, CAS auf `nr`)
   - Append-only Prüfprotokoll + SHA-256-Hash-Kette + JSON/CSV-Export (0 Leaks, Formelschutz)
   - 5 Betreiber-Handler mit unbedingter 2FA-Pflicht, Herkunft, `no-store`, `zuTief`
   - SSR-Render `BetreiberKiLoeschkontrolle` & Crystal-1.5-Statik (0 Hex, 0 Inline-Radien)
   - `GUTACHTEN_AN` env-schaltbar über `CENTRIC_GUTACHTEN_AN=aus` (Default `true`)
   ========================================================================== */

import { describe, it, expect, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  TAG_MS,
  MAX_LOESCHFRIST_TAGE,
  GOOGLE_GEMINI_ANBIETER_ID,
  MAX_MISSBRAUCHS_UEBERWACHUNG_TAGE,
  MISSBRAUCHS_AUSNAHME_ZWECK,
  MISSBRAUCHS_AUSNAHME_HINWEIS,
  LOESCH_HINWEIS,
  LOESCH_PRAEFIX_LOG,
  LOESCH_LOG_KOPF_SCHLUESSEL,
  loeschScopeHash,
  pruefeProtokollKette,
  erzeugeKiLoeschkontrolle,
  erzeugeKlarnamenGateAdapter,
  istGoogleMissbrauchsAusnahmeAktiv,
  istVorgangAbgeschlossen,
  effektiverFristAblauf,
  vorgangGueltig,
  sperreGueltig,
} from "../server/lib/ki-loeschkontrolle.mjs";
import { unterRaumsperre } from "../server/lib/raumsperre.mjs";
import { erzeugeGateway } from "../server/lib/intelligence/gateway/gateway.mjs";
import { erzeugeAttrappe } from "../server/lib/intelligence/gateway/attrappe.mjs";
import { erzeugeAudit, betriebKennung } from "../server/lib/intelligence/gateway/audit.mjs";
import {
  VERSIONEN,
  ZR,
  bestand as gwBestand,
  S as gwS,
  vollQuelle,
  schluesselbundTest,
  registryTest,
  KOSTEN_TEST,
  testLimits,
  NAMENSPOLITIK_TEST,
} from "./intelligence-gateway-fixture.mjs";
import {
  KI_LOESCHKONTROLLE_BASIS,
  kiLoeschkontrolleBehandeln,
} from "../server/funktionen/ki-loeschkontrolle.mjs";
import {
  BetreiberKiLoeschkontrolle,
  BetreiberKiLoeschkontrolleAnsicht,
  KI_LOESCHKONTROLLE_TITEL,
  KI_LOESCHKONTROLLE_HINWEIS,
  KI_LOESCHKONTROLLE_AUSNAHME_HINWEIS,
} from "../src/ansichten/betreiber-ki-loeschkontrolle.jsx";
import { GUTACHTEN_AN, gutachtenBehandeln, config as gutachtenConfig } from "../server/funktionen/gutachten.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BETRIEB_HASH = "a".repeat(32);
const BETRIEB_HASH_B = "b".repeat(32);
const RAUM_REF = "raum-ref-0001";
const T0 = Date.UTC(2026, 11, 1, 8, 0, 0);

function mkStore() {
  const m = new Map();
  let failGet = false;
  let failList = false;
  return {
    m,
    setFailGet(v) { failGet = v; },
    setFailList(v) { failList = v; },
    async get(k) {
      if (failGet) throw new Error("E/A-Lesefehler");
      return m.has(k) ? structuredClone(m.get(k)) : null;
    },
    async setJSON(k, v) { m.set(k, structuredClone(v)); },
    async list({ prefix = "" } = {}) {
      if (failList) throw new Error("E/A-Listenfehler");
      return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) };
    },
  };
}

function setup(opts = {}) {
  const store = mkStore();
  let now = T0;
  let seq = 0;
  const alarme = [];
  const dienst = erzeugeKiLoeschkontrolle({
    store,
    jetzt: () => now,
    zufallId: () => `lk-vorgang-${String(++seq).padStart(4, "0")}`,
    alarmHaken: (a) => alarme.push(...a),
    ...opts,
  });
  return {
    store,
    dienst,
    alarme,
    get now() { return now; },
    setNow(t) { now = t; },
    advanceTage(d) { now += d * TAG_MS; },
  };
}

const basisUebermittlung = (extra = {}) => ({
  anbieter: "extern-a",
  modell: "modell-1",
  betriebHash: BETRIEB_HASH,
  raumRef: RAUM_REF,
  vorgangsRef: "vg-2026-0001",
  enthaeltKlarnamen: true,
  fristTage: 7,
  ...extra,
});

const fehlerCode = async (p) => { try { await p; return "ok"; } catch (e) { return e.code || String(e); } };

describe("KI-Löschkontrolle — Weißliste & Tag-0 fail-closed", () => {
  it("lehnt Klarnamen, Prompts, E-Mail, personId, Freitext und unbekannte Keys ausnahmslos ab", async () => {
    const { dienst, store } = setup();
    const verboten = [
      { vorname: "Anna" },
      { nachname: "Weberknecht" },
      { name: "Anna Weberknecht" },
      { prompt: "Plane Anna fuer Fruehschicht" },
      { text: "Vertraulicher Dienstplan" },
      { fremdtext: "Notiz mit Krankengrund" },
      { antwort: "Ergebnis fuer Anna" },
      { payload: { geheim: true } },
      { email: "anna@example.org" },
      { personId: "p-123" },
      { freitext: "Bitte loeschen" },
      { unbekannt: "x" },
      JSON.parse('{"__proto__":{"x":1}}'),
      { vorgangsRef: "Anna Weberknecht" },
      { nachweisRef: "anna@example.org" },
    ];
    for (const extra of verboten) {
      expect(await fehlerCode(dienst.erfasseUebermittlung(basisUebermittlung(extra))), JSON.stringify(extra))
        .toBe("KI_LK_EINGABE");
    }
    expect(store.m.size).toBe(0);
  });

  it("lehnt fristTage > 7, < 0 oder nicht ganzzahlig sowie falschen Startstatus ab", async () => {
    const { dienst } = setup();
    for (const bad of [-1, 8, 30, 3.5, "7", null]) {
      expect(await fehlerCode(dienst.erfasseUebermittlung(basisUebermittlung({ fristTage: bad }))), String(bad))
        .toBe("KI_LK_EINGABE");
    }
    for (const st of ["angefragt", "bestaetigt", "fehlgeschlagen"]) {
      expect(await fehlerCode(dienst.erfasseUebermittlung(basisUebermittlung({ loeschStatus: st }))), st)
        .toBe("KI_LK_EINGABE");
    }
  });

  it("ZDR (fristTage: 0): mit geprüftem Vertragsnachweis frei, ohne Nachweis sofort pausiert (fail-closed)", async () => {
    const { dienst } = setup();
    await dienst.erfasseUebermittlung(basisUebermittlung({
      id: "lk-zdr-ok-01",
      fristTage: 0,
      loeschStatus: "zdr_vertraglich",
      nachweisStatus: "geprueft_ok",
      nachweisRef: "zdr-avv-2026-01",
    }));
    expect((await dienst.pruefeFreigabe({ raumRef: RAUM_REF, betriebHash: BETRIEB_HASH })).erlaubt).toBe(true);

    const ohne = setup();
    await ohne.dienst.erfasseUebermittlung(basisUebermittlung({
      id: "lk-zdr-offen",
      fristTage: 0,
      loeschStatus: "zdr_vertraglich",
      nachweisStatus: "ausstehend",
    }));
    const fg = await ohne.dienst.pruefeFreigabe({ raumRef: RAUM_REF, betriebHash: BETRIEB_HASH });
    expect(fg).toMatchObject({ erlaubt: false, klarnamenPausiert: true, grund: "tag7_ueberfaellig" });
  });
});

describe("Tag-6-Erinnerung, Tag-7-Auto-Pause (auch ohne Cron) & Lesefehler", () => {
  it("Tag-6-Erinnerung ist idempotent und enthält 0 Klarnamen/Prompts", async () => {
    const s = setup();
    const v = await s.dienst.erfasseUebermittlung(basisUebermittlung());
    s.advanceTage(6);
    const r1 = await s.dienst.pruefeFristen();
    expect(r1.tag6Warnungen).toBe(1);
    expect(r1.tag7Pausen).toBe(0);
    expect(s.alarme).toHaveLength(1);
    expect(s.alarme[0]).toMatchObject({ stufe: "tag6_warnung", vorgangId: v.id, eskalationStatus: "warnung_tag6" });
    expect(JSON.stringify(s.alarme)).not.toMatch(/vorname|nachname|prompt|text|email|personId|freitext/i);

    const ov = await s.dienst.uebersicht({ filter: "tag6" });
    expect(ov.vorgaenge[0]).toMatchObject({
      id: v.id,
      erinnerungStatus: "gesendet",
      eskalationStatus: "warnung_tag6",
      manuelleNachverfolgung: { erforderlich: true },
    });

    /* Zweiter Lauf am selben Tag: idempotent, keine zweite Warnung */
    const r2 = await s.dienst.pruefeFristen();
    expect(r2.tag6Warnungen).toBe(0);
    expect(s.alarme).toHaveLength(1);
  });

  it("loeschStatus „angefragt“ gilt ausdrücklich NICHT als Löschbestätigung → Tag-7-Auto-Pause", async () => {
    const s = setup();
    const v = await s.dienst.erfasseUebermittlung(basisUebermittlung());
    const angefragt = await s.dienst.anfrageDokumentieren({ vorgangId: v.id, erwarteteNr: v.nr, notizCode: "anfrage_gesendet" });
    expect(angefragt.loeschStatus).toBe("angefragt");
    expect(angefragt.nachweisStatus).toBe("erforderlich");

    /* Auch OHNE Cron-Lauf (`pruefeFristen`) greift die Auto-Pause synchron in `pruefeFreigabe`! */
    s.advanceTage(7);
    const fg = await s.dienst.pruefeFreigabe({ raumRef: RAUM_REF, betriebHash: BETRIEB_HASH });
    expect(fg).toMatchObject({ erlaubt: false, klarnamenPausiert: true, ueberfaelligIds: [v.id] });

    /* Neue Tag-0-Übermittlung mit Klarnamen wird sofort fail-closed blockiert */
    expect(await fehlerCode(s.dienst.erfasseUebermittlung(basisUebermittlung({ vorgangsRef: "vg-2026-0002" }))))
      .toBe("KI_LK_PAUSIERT");

    /* Anderer Betrieb bleibt unabhängig */
    expect((await s.dienst.pruefeFreigabe({ raumRef: RAUM_REF, betriebHash: BETRIEB_HASH_B })).erlaubt).toBe(true);
  });

  it("bestätigt OHNE nachweisStatus „geprueft_ok“ pausiert an Tag 7 ebenfalls", async () => {
    const s = setup();
    const v = await s.dienst.erfasseUebermittlung(basisUebermittlung());
    const schluessel = `ki:lk:v:${v.id}`;
    const roh = s.store.m.get(schluessel);
    s.store.m.set(schluessel, { ...roh, loeschStatus: "bestaetigt", nachweisStatus: "ausstehend" });
    s.advanceTage(7);
    expect((await s.dienst.pruefeFreigabe({ raumRef: RAUM_REF, betriebHash: BETRIEB_HASH })).klarnamenPausiert).toBe(true);
  });

  it("Lesefehler oder beschädigter Store → fail-closed Pause", async () => {
    const s = setup();
    await s.dienst.erfasseUebermittlung(basisUebermittlung());
    s.store.setFailGet(true);
    expect(await s.dienst.pruefeFreigabe({ raumRef: RAUM_REF, betriebHash: BETRIEB_HASH }))
      .toMatchObject({ erlaubt: false, klarnamenPausiert: true, lesefehler: true });
    s.store.setFailGet(false);
    s.store.setFailList(true);
    expect(await s.dienst.pruefeFreigabe({ raumRef: RAUM_REF, betriebHash: BETRIEB_HASH }))
      .toMatchObject({ erlaubt: false, klarnamenPausiert: true, lesefehler: true });
    s.store.setFailList(false);
    const scopeHash = loeschScopeHash(RAUM_REF, BETRIEB_HASH);
    s.store.m.set(`ki:lk:sperre:${scopeHash}`, { kaputt: true });
    expect(await s.dienst.pruefeFreigabe({ raumRef: RAUM_REF, betriebHash: BETRIEB_HASH }))
      .toMatchObject({ erlaubt: false, klarnamenPausiert: true, grund: "sperre_lesefehler", lesefehler: true });
  });
});

describe("Wiederfreigabe (CAS), DSB-Eskalation & Prüfprotokoll-Export", () => {
  it("erzwingt CAS auf nr, 0 offene überfällige Tag-7-Vorgänge und gültige nachweisRef", async () => {
    const s = setup();
    const v1 = await s.dienst.erfasseUebermittlung(basisUebermittlung({ vorgangsRef: "vg-1001" }));
    const v2 = await s.dienst.erfasseUebermittlung(basisUebermittlung({ vorgangsRef: "vg-1002" }));
    s.advanceTage(7);
    const lauf = await s.dienst.pruefeFristen();
    expect(lauf.tag7Pausen).toBeGreaterThanOrEqual(1);

    const ov1 = await s.dienst.uebersicht();
    const sperre = ov1.sperren[0];
    expect(sperre.klarnamenPausiert).toBe(true);
    expect(sperre.offeneUeberfaellig).toBe(2);
    expect(ov1.ampel).toBe("rot");
    expect(ov1.hinweis).toBe(LOESCH_HINWEIS);

    /* Falsche CAS-Nummer */
    expect(await fehlerCode(s.dienst.wiederfreigabe({
      raumRef: RAUM_REF, betriebHash: BETRIEB_HASH, erwarteteNr: sperre.nr + 5,
      nachweisRef: "nw-2026-0001", bestaetigt: true,
    }))).toBe("KI_LK_KONFLIKT");

    /* Fehlende Bestätigung / fehlende nachweisRef */
    expect(await fehlerCode(s.dienst.wiederfreigabe({
      raumRef: RAUM_REF, betriebHash: BETRIEB_HASH, erwarteteNr: sperre.nr,
      nachweisRef: "nw-2026-0001", bestaetigt: false,
    }))).toBe("KI_LK_EINGABE");

    /* Nachweis nur für v1 → v2 noch offen → Wiederfreigabe blockiert */
    const v1Gepr = await s.dienst.nachweisPruefen({
      vorgangId: v1.id, erwarteteNr: (await s.dienst.uebersicht()).vorgaenge.find((x) => x.id === v1.id).nr,
      ergebnis: "geprueft_ok", nachweisRef: "nw-2026-0001",
    });
    expect(v1Gepr.loeschStatus).toBe("bestaetigt");
    expect(await fehlerCode(s.dienst.wiederfreigabe({
      raumRef: RAUM_REF, betriebHash: BETRIEB_HASH, erwarteteNr: sperre.nr,
      nachweisRef: "nw-2026-0001", bestaetigt: true,
    }))).toBe("KI_LK_OFFENE_UEBERFAELLIGE");

    /* Ablehnung mit DSB-Eskalation */
    const v2Nr = (await s.dienst.uebersicht()).vorgaenge.find((x) => x.id === v2.id).nr;
    const abg = await s.dienst.nachweisPruefen({
      vorgangId: v2.id, erwarteteNr: v2Nr, ergebnis: "abgelehnt", dsbEskalieren: true,
    });
    expect(abg).toMatchObject({ loeschStatus: "fehlgeschlagen", nachweisStatus: "abgelehnt", eskalationStatus: "dsb_eskaliert" });

    /* Erst nach Bestätigung auch von v2 gelingt die CAS-Wiederfreigabe */
    await s.dienst.nachweisPruefen({
      vorgangId: v2.id, erwarteteNr: abg.nr, ergebnis: "geprueft_ok", nachweisRef: "nw-2026-0002",
    });
    const frei = await s.dienst.wiederfreigabe({
      scopeHash: sperre.scopeHash, erwarteteNr: sperre.nr, nachweisRef: "freigabe-2026-0001", bestaetigt: true,
    });
    expect(frei).toMatchObject({ klarnamenPausiert: false, nr: sperre.nr + 1, nachweisRef: "freigabe-2026-0001" });
    expect((await s.dienst.pruefeFreigabe({ raumRef: RAUM_REF, betriebHash: BETRIEB_HASH })).erlaubt).toBe(true);
    expect((await s.dienst.uebersicht()).ampel).toBe("gruen");
  });

  it("Export JSON/CSV: SHA-256-Hash-Kette gültig, Manipulation erkannt, CSV-Formelschutz, 0 Leaks", async () => {
    const s = setup();
    await s.dienst.erfasseUebermittlung(basisUebermittlung());
    const expJson = await s.dienst.exportiereProtokoll({ format: "json" });
    expect(expJson.ketteOk).toBe(true);
    const parsed = JSON.parse(expJson.daten);
    expect(parsed.hashKette).toBe(true);
    expect(parsed.ketteOk).toBe(true);
    expect(pruefeProtokollKette(parsed.eintraege)).toEqual({ ok: true, fehlerIndex: null });
    expect(expJson.daten).not.toMatch(/vorname|nachname|prompt|fremdtext|email|personId|freitext/i);

    const expCsv = await s.dienst.exportiereProtokoll({ format: "csv" });
    expect(expCsv.contentType).toContain("text/csv");
    expect(expCsv.daten.split("\n").length).toBeGreaterThanOrEqual(2);

    /* CSV-Formelschutz & Hash-Ketten-Tampering */
    const logKeys = [...s.store.m.keys()].filter((k) => k.startsWith(LOESCH_PRAEFIX_LOG)).sort();
    const kopie = s.store.m.get(logKeys[0]);
    s.store.m.set(logKeys[0], { ...kopie, nachweisRef: "=CMD|calc" });
    const manipJson = await s.dienst.exportiereProtokoll({ format: "json" });
    expect(manipJson.ketteOk).toBe(false);
    const manipCsv = await s.dienst.exportiereProtokoll({ format: "csv" });
    expect(manipCsv.daten).toContain("'=CMD|calc");
  });
});

describe("Betreiber-Handler (5 Routen, 2FA-Pflicht, Herkunft, no-store)", () => {
  const HOST = "127.0.0.1:3000";
  const req = (pfad, { methode = "GET", body, origin = `http://${HOST}` } = {}) => new Request(
    `http://${HOST}${pfad}`,
    {
      method: methode,
      headers: {
        host: HOST,
        ...(origin ? { origin } : {}),
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    },
  );

  it("verweigert ohne Sitzung (401), falsche Rolle (403), Demo (403), ohne 2FA (401 + Sitzung aus), fremde Herkunft (403)", async () => {
    const s = setup();
    const beenden = vi.fn(async () => {});
    const basisDeps = { store: s.store, dienst: s.dienst, bremsePruefen: false, sitzungBeendenFn: beenden };

    expect((await kiLoeschkontrolleBehandeln(req(KI_LOESCHKONTROLLE_BASIS), { ...basisDeps, sitzungPruefen: async () => ({ sitzung: null }) })).status).toBe(401);
    expect((await kiLoeschkontrolleBehandeln(req(KI_LOESCHKONTROLLE_BASIS), { ...basisDeps, sitzungPruefen: async () => ({ sitzung: { rolle: "leitung", zweifaktor: true } }) })).status).toBe(403);
    expect((await kiLoeschkontrolleBehandeln(req(KI_LOESCHKONTROLLE_BASIS), { ...basisDeps, sitzungPruefen: async () => ({ sitzung: { rolle: "betreiber", demo: true, zweifaktor: true } }) })).status).toBe(403);

    const ohne2fa = await kiLoeschkontrolleBehandeln(req(KI_LOESCHKONTROLLE_BASIS), { ...basisDeps, sitzungPruefen: async () => ({ sitzung: { rolle: "betreiber", zweifaktor: false } }) });
    expect(ohne2fa.status).toBe(401);
    expect((await ohne2fa.json()).zweifaktor).toBe("neu-anmelden");
    expect(beenden).toHaveBeenCalledTimes(1);

    const fremdOrigin = await kiLoeschkontrolleBehandeln(
      req(`${KI_LOESCHKONTROLLE_BASIS}/anfrage-dokumentieren`, { methode: "POST", body: {}, origin: "https://evil.example" }),
      { ...basisDeps, sitzungPruefen: async () => ({ sitzung: { rolle: "betreiber", zweifaktor: true } }) },
    );
    expect(fremdOrigin.status).toBe(403);
  });

  it("alle 5 Handler funktionieren Ende-zu-Ende mit 2FA-Betreiber und liefern no-store", async () => {
    const s = setup();
    const v = await s.dienst.erfasseUebermittlung(basisUebermittlung());
    s.advanceTage(7);
    await s.dienst.pruefeFristen();
    const deps = {
      store: s.store,
      dienst: s.dienst,
      bremsePruefen: false,
      sitzungPruefen: async () => ({ sitzung: { rolle: "betreiber", zweifaktor: true, seit: Date.now() } }), // zeit-ok: relatives sitzung.seit gegen echte Server-Uhr (2FA-Frischeprüfung)
      betreiberFaktorFrischFn: async () => ({ aktiv: true }),
    };

    /* Abgelaufene Sitzung (nicht frisch) wird auf allen 3 Schreibwegen mit 401 abgewiesen */
    const staleDeps = {
      store: s.store,
      dienst: s.dienst,
      bremsePruefen: false,
      sitzungPruefen: async () => ({ sitzung: { rolle: "betreiber", zweifaktor: true, seit: Date.now() - 25 * 60 * 1000 } }), // zeit-ok: relatives sitzung.seit (-25 Min.) gegen echte Server-Uhr (2FA-Frischeprüfung)
      betreiberFaktorFrischFn: async () => ({ aktiv: true }),
    };
    for (const pfad of ["/anfrage-dokumentieren", "/nachweis-pruefen", "/wiederfreigabe"]) {
      const stale = await kiLoeschkontrolleBehandeln(req(`${KI_LOESCHKONTROLLE_BASIS}${pfad}`, { methode: "POST", body: {} }), staleDeps);
      expect(stale.status, `stale ${pfad}`).toBe(401);
      expect((await stale.json()).code).toBe("SITZUNG_NICHT_FRISCH");
    }
    /* Ohne eingerichteten Faktor fail-closed 403 auf wiederfreigabe */
    const ohneFaktor = await kiLoeschkontrolleBehandeln(
      req(`${KI_LOESCHKONTROLLE_BASIS}/wiederfreigabe`, { methode: "POST", body: { scopeHash: "x", erwarteteNr: 1, nachweisRef: "wf-1", bestaetigt: true } }),
      { ...deps, betreiberFaktorFrischFn: async () => ({ aktiv: false }) },
    );
    expect(ohneFaktor.status).toBe(403);
    expect((await ohneFaktor.json()).zweifaktor).toBe("einrichten");

    const r1 = await kiLoeschkontrolleBehandeln(req(`${KI_LOESCHKONTROLLE_BASIS}?filter=tag7_ueberfaellig`), deps);
    expect(r1.status).toBe(200);
    expect(r1.headers.get("cache-control")).toBe("no-store");
    const ov = await r1.json();
    expect(ov.vorgaenge).toHaveLength(1);

    const r2 = await kiLoeschkontrolleBehandeln(
      req(`${KI_LOESCHKONTROLLE_BASIS}/anfrage-dokumentieren`, { methode: "POST", body: { vorgangId: v.id, erwarteteNr: ov.vorgaenge[0].nr } }),
      deps,
    );
    expect(r2.status).toBe(200);
    const vAnf = await r2.json();
    expect(vAnf.loeschStatus).toBe("angefragt");

    const r3 = await kiLoeschkontrolleBehandeln(
      req(`${KI_LOESCHKONTROLLE_BASIS}/nachweis-pruefen`, { methode: "POST", body: { vorgangId: v.id, erwarteteNr: vAnf.nr, ergebnis: "geprueft_ok", nachweisRef: "nw-http-0001" } }),
      deps,
    );
    expect(r3.status).toBe(200);

    const r4 = await kiLoeschkontrolleBehandeln(
      req(`${KI_LOESCHKONTROLLE_BASIS}/wiederfreigabe`, { methode: "POST", body: { scopeHash: ov.sperren[0].scopeHash, erwarteteNr: ov.sperren[0].nr, nachweisRef: "wf-http-0001", bestaetigt: true } }),
      deps,
    );
    expect(r4.status).toBe(200);
    expect((await r4.json()).klarnamenPausiert).toBe(false);

    const r5Json = await kiLoeschkontrolleBehandeln(req(`${KI_LOESCHKONTROLLE_BASIS}/export?format=json`), deps);
    expect(r5Json.status).toBe(200);
    expect(r5Json.headers.get("cache-control")).toBe("no-store");
    expect((await r5Json.json()).ketteOk).toBe(true);

    const r5Csv = await kiLoeschkontrolleBehandeln(req(`${KI_LOESCHKONTROLLE_BASIS}/export?format=csv`), deps);
    expect(r5Csv.status).toBe(200);
    expect(r5Csv.headers.get("content-type")).toContain("text/csv");
    expect(r5Csv.headers.get("cache-control")).toBe("no-store");
  });
});

describe("SSR-Render BetreiberKiLoeschkontrolle & Crystal-1.5-Statik", () => {
  it("sperrt ohne Betreiberrolle oder ohne 2FA (fail-closed)", () => {
    for (const sitz of [null, { rolle: "leitung", zweifaktor: true }, { rolle: "betreiber", zweifaktor: false }, { rolle: "betreiber" }]) {
      const html = renderToStaticMarkup(h(BetreiberKiLoeschkontrolle, { sitz, vorgabeDaten: { ampel: "gruen", vorgaenge: [], sperren: [] } }));
      expect(html).toContain('role="alert"');
      expect(html).not.toContain("Export JSON");
    }
  });

  it("rendert Bereichstitel, Hinweis, Ampel, Filter, sortierte Liste, Zwei-Schritt-Dialog & Export-Knöpfe", () => {
    const scopeHash = loeschScopeHash(RAUM_REF, BETRIEB_HASH);
    const daten = {
      ampel: "rot",
      hinweis: KI_LOESCHKONTROLLE_HINWEIS,
      zusammenfassung: { gesamt: 2, offen: 1, angefragt: 1, fehlgeschlagen: 0, tag6: 0, tag7Ueberfaellig: 1, bestaetigt: 0, pausierteScopes: 1, lesefehler: false },
      sperren: [{ scopeHash, nr: 1, klarnamenPausiert: true, grund: "tag7_ueberfaellig", aktualisiertAm: T0, offeneUeberfaellig: 0 }],
      vorgaenge: [
        { id: "v-spaeter", scopeHash, vorgangsRef: "vg-spaet", anbieter: "ext", modell: "m1", fristTage: 7, fristAblaufAm: T0 + 2 * TAG_MS, loeschStatus: "offen", nachweisStatus: "ausstehend", eskalationStatus: "keine", nr: 1, abgeschlossen: false, tag6Warnung: false, tag7Ueberfaellig: false },
        { id: "v-frueher", scopeHash, vorgangsRef: "vg-frueh", anbieter: "ext", modell: "m1", fristTage: 7, fristAblaufAm: T0 + 1 * TAG_MS, loeschStatus: "angefragt", nachweisStatus: "erforderlich", eskalationStatus: "pausiert", nr: 2, abgeschlossen: false, tag6Warnung: false, tag7Ueberfaellig: true },
      ],
    };
    const html = renderToStaticMarkup(h(BetreiberKiLoeschkontrolleAnsicht, { daten, dialogSperre: daten.sperren[0] }));
    expect(html).toContain(KI_LOESCHKONTROLLE_TITEL);
    expect(html).toContain(KI_LOESCHKONTROLLE_HINWEIS);
    expect(html).toContain("Auto-Pause aktiv");
    expect(html).toContain("Export JSON");
    expect(html).toContain("Export CSV");
    expect(html).toContain("Tag-6-Erinnerung");
    expect(html).toContain("Tag 7 überfällig");
    expect(html).toContain("Zwei-Schritt-Wiederfreigabe");
    expect(html.indexOf("vg-frueh")).toBeLessThan(html.indexOf("vg-spaet"));
  });

  it("Crystal 1.5 Statik: 0 Hex-Farben, 0 Inline-Stile, 0 Inline-Radien in JSX und CSS", () => {
    const jsx = readFileSync(path.join(WURZEL, "src/ansichten/betreiber-ki-loeschkontrolle.jsx"), "utf8");
    const css = readFileSync(path.join(WURZEL, "src/crystal15/betreiber-ki-loeschkontrolle.css"), "utf8");
    for (const [name, q] of [["jsx", jsx], ["css", css]]) {
      expect(q, name).not.toMatch(/#[0-9a-f]{3,8}\b/i);
      expect(q, name).not.toMatch(/rgba?\(|hsla?\(/i);
    }
    expect(jsx).not.toMatch(/style=\{\{/);
    expect(jsx).not.toMatch(/borderRadius/);
    expect(css).not.toMatch(/border-radius\s*:/i);
  });
});

describe("GUTACHTEN_AN env-schaltbar (Default true, pausierbar über CENTRIC_GUTACHTEN_AN=aus)", () => {
  afterEach(() => { delete process.env.CENTRIC_GUTACHTEN_AN; });

  it("Default bleibt true; „aus“ schaltet config.aktiv() auf false und liefert 404 vor jeder Sitzungsprüfung", async () => {
    expect(GUTACHTEN_AN).toBe(true);
    expect(gutachtenConfig.aktiv()).toBe(true);
    process.env.CENTRIC_GUTACHTEN_AN = "aus";
    expect(gutachtenConfig.aktiv()).toBe(false);
    const r = await gutachtenBehandeln(new Request("http://127.0.0.1:3000/api/gutachten/status", { headers: { host: "127.0.0.1:3000" } }));
    expect(r.status).toBe(404);
  });
});

describe("Review-Fixes d0f4da09 (Blocker #2, Medium #3-#7, Minors)", () => {
  const KN_POLITIK = Object.freeze({
    version: "np-kn-1",
    modus: "klarnamen_mit_id",
    identitaet: "interne_id_pflicht",
    namensgleichheit: "nur_id_aufloesung",
    mandantentrennung: "raum_und_betrieb",
    gesundheit: "strikt_sperren",
    training: "verboten",
    loeschfristTageMax: 7,
  });

  it("Blocker #2: Integration gateway → klarnamenGate → erzeugeKlarnamenGateAdapter → loeschkontrolle.pruefeFreigabe (12-Hex betriebHash)", async () => {
    const s = setup();
    const raumRef = betriebKennung(gwS.leitung.bestand, "__raum__");
    const betriebHash = betriebKennung(gwS.leitung.bestand, String(gwS.leitung.betrieb ?? ""));
    expect(betriebHash).toMatch(/^[0-9a-f]{12}$/);
    expect(loeschScopeHash(raumRef, betriebHash)).toMatch(/^[0-9a-f]{64}$/);
    expect(() => loeschScopeHash(raumRef, "a".repeat(11))).toThrow();
    expect(() => loeschScopeHash(raumRef, "a".repeat(65))).toThrow();

    const makeGw = () => erzeugeGateway({
      ...KOSTEN_TEST,
      anbieter: erzeugeAttrappe({ modus: "ok" }),
      ladeBestand: () => gwBestand(),
      schluesselbund: schluesselbundTest(),
      registry: registryTest(),
      versionen: VERSIONEN,
      limits: testLimits({ tarifFuer: () => "intelligence", gesamtTagesCredits: 1000, gesamtHartTagesCredits: 2000 }),
      audit: erzeugeAudit({ senke: () => {} }),
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      betriebAktiv: () => true,
      funktionenFreigegeben: ["F2"],
      faktenquelle: vollQuelle,
      namenspolitik: NAMENSPOLITIK_TEST,
      klarnamenPolitik: KN_POLITIK,
      klarnamenGate: erzeugeKlarnamenGateAdapter(s.dienst),
      zeiten: { stufeMs: 5000, deadlineMs: 20000, maxWiederholungen: 0, minRestMs: 0 },
      schlafen: () => Promise.resolve(),
    });

    const okErg = await makeGw().ausfuehren(gwS.leitung, { funktion: "F2", eingabe: { zeitraum: ZR } });
    expect(okErg.status).toBe("fertig");

    await s.dienst.erfasseUebermittlung({
      anbieter: "extern-a",
      modell: "modell-1",
      betriebHash,
      raumRef,
      vorgangsRef: "vg-int-0001",
      enthaeltKlarnamen: true,
      fristTage: 7,
    });
    s.advanceTage(7);
    expect(await fehlerCode(makeGw().ausfuehren(gwS.leitung, { funktion: "F2", eingabe: { zeitraum: ZR } })))
      .toBe("KI_PAUSIERT");
  });

  it("Medium #3: alle 5 auto-geladenen Routen liefern strikt 401/403 ohne 2FA-Betreiber, lehnen fremde Rolle und leeres ?format= ab", async () => {
    const HOST = "127.0.0.1:3000";
    const mkReq = (pfad, methode = "GET", body) => new Request(`http://${HOST}${pfad}`, {
      method: methode,
      headers: { host: HOST, origin: `http://${HOST}`, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const s = setup();
    const routen = [
      [KI_LOESCHKONTROLLE_BASIS, "GET", undefined],
      [`${KI_LOESCHKONTROLLE_BASIS}/anfrage-dokumentieren`, "POST", {}],
      [`${KI_LOESCHKONTROLLE_BASIS}/nachweis-pruefen`, "POST", {}],
      [`${KI_LOESCHKONTROLLE_BASIS}/wiederfreigabe`, "POST", {}],
      [`${KI_LOESCHKONTROLLE_BASIS}/export?format=json`, "GET", undefined],
    ];
    for (const [pfad, methode, body] of routen) {
      const basis = { store: s.store, dienst: s.dienst, bremsePruefen: false, sitzungBeendenFn: async () => {} };
      expect((await kiLoeschkontrolleBehandeln(mkReq(pfad, methode, body), { ...basis, sitzungPruefen: async () => ({ sitzung: null }) })).status, pfad).toBe(401);
      expect((await kiLoeschkontrolleBehandeln(mkReq(pfad, methode, body), { ...basis, sitzungPruefen: async () => ({ sitzung: { rolle: "betreiber", zweifaktor: false } }) })).status, pfad).toBe(401);
      expect((await kiLoeschkontrolleBehandeln(mkReq(pfad, methode, body), { ...basis, sitzungPruefen: async () => ({ sitzung: { rolle: "betreiber" } }) })).status, pfad).toBe(401);
      expect((await kiLoeschkontrolleBehandeln(mkReq(pfad, methode, body), { ...basis, sitzungPruefen: async () => ({ sitzung: { rolle: "leitung", zweifaktor: true } }) })).status, pfad).toBe(403);
      expect((await kiLoeschkontrolleBehandeln(mkReq(pfad, methode, body), { ...basis, sitzungPruefen: async () => ({ sitzung: { rolle: "betreiber", nurSicherung: true, zweifaktor: true } }) })).status, pfad).toBe(403);
      expect((await kiLoeschkontrolleBehandeln(mkReq(pfad, methode, body), { ...basis, sitzungPruefen: async () => ({ sitzung: { rolle: "betreiber", intelligence: true, zweifaktor: true } }) })).status, pfad).toBe(403);
    }
    const adminDeps = {
      store: s.store,
      dienst: s.dienst,
      bremsePruefen: false,
      sitzungPruefen: async () => ({ sitzung: { rolle: "betreiber", zweifaktor: true, seit: Date.now() } }), // zeit-ok: relatives sitzung.seit gegen echte Server-Uhr (2FA-Frischeprüfung)
      betreiberFaktorFrischFn: async () => ({ aktiv: true }),
    };
    expect((await kiLoeschkontrolleBehandeln(mkReq(`${KI_LOESCHKONTROLLE_BASIS}/anfrage-dokumentieren`, "POST", { vorgangId: "lk-vorgang-0001", erwarteteNr: 1, rolle: "system" }), adminDeps)).status).toBe(400);
    expect((await kiLoeschkontrolleBehandeln(mkReq(`${KI_LOESCHKONTROLLE_BASIS}/export?format=`, "GET"), adminDeps)).status).toBe(400);
  });

  it("Medium #4: beschädigte store.list()-Antwort führt fail-closed zu KI_LK_SPEICHER / Pause", async () => {
    for (const kaputt of [undefined, null, { blobs: null }, { blobs: "kaputt" }]) {
      const s = setup();
      s.store.list = async () => kaputt;
      const fg = await s.dienst.pruefeFreigabe({ raumRef: RAUM_REF, betriebHash: BETRIEB_HASH });
      expect(fg, JSON.stringify(kaputt)).toMatchObject({ erlaubt: false, klarnamenPausiert: true, lesefehler: true });
      expect(await fehlerCode(s.dienst.exportiereProtokoll({ format: "json" }))).toBe("KI_LK_SPEICHER");
      const ov = await s.dienst.uebersicht();
      expect(ov.zusammenfassung.lesefehler).toBe(true);
      expect(ov.ampel).toBe("rot");
    }
  });

  it("Medium #5: strikte Schlüssel-Weißliste beim Lesen in vorgangGueltig, sperreGueltig und Prüfprotokoll", async () => {
    const s = setup();
    const v = await s.dienst.erfasseUebermittlung(basisUebermittlung());
    const vRoh = s.store.m.get(`ki:lk:v:${v.id}`);
    expect(vorgangGueltig(vRoh)).toBe(true);
    expect(vorgangGueltig({ ...vRoh, klarname: "Anna" })).toBe(false);
    expect(vorgangGueltig({ ...vRoh, mail: "a@b.de" })).toBe(false);
    expect(vorgangGueltig({ ...vRoh, notiz: "geheim" })).toBe(false);
    expect(vorgangGueltig({ ...vRoh, manuelleNachverfolgung: { ...vRoh.manuelleNachverfolgung, extra: 1 } })).toBe(false);

    s.advanceTage(7);
    await s.dienst.pruefeFristen();
    const spKey = `ki:lk:sperre:${v.scopeHash}`;
    const spRoh = s.store.m.get(spKey);
    expect(sperreGueltig(spRoh, v.scopeHash)).toBe(true);
    expect(sperreGueltig({ ...spRoh, klarname: "Anna" }, v.scopeHash)).toBe(false);
    expect(sperreGueltig({ ...spRoh, email: "x@y.de" }, v.scopeHash)).toBe(false);

    const logKeys = [...s.store.m.keys()].filter((k) => k.startsWith(LOESCH_PRAEFIX_LOG)).sort();
    s.store.m.set(logKeys[0], { ...s.store.m.get(logKeys[0]), schleichfeld: "x" });
    expect(await fehlerCode(s.dienst.exportiereProtokoll({ format: "json" }))).toBe("KI_LK_SPEICHER");
  });

  it("Medium #6 & Minor seq-Sort: Tail-Truncation erkannt & rückwärtslaufender NTP-Sprung hält Hash-Kette gültig", async () => {
    const s = setup();
    const v = await s.dienst.erfasseUebermittlung(basisUebermittlung());
    s.setNow(T0 - 5000); // simulierter Rückwärtssprung der Uhr
    await s.dienst.anfrageDokumentieren({ vorgangId: v.id, erwarteteNr: v.nr });
    const vor = await s.dienst.exportiereProtokoll({ format: "json" });
    expect(vor.ketteOk).toBe(true);

    /* Letzten Eintrag löschen (Tail-Truncation) → kopf stimmt nicht mehr → ketteOk: false */
    const logKeys = [...s.store.m.keys()].filter((k) => k.startsWith(LOESCH_PRAEFIX_LOG));
    const letzterKey = logKeys.find((k) => k.includes("-000002-"));
    s.store.m.delete(letzterKey);
    const nach = await s.dienst.exportiereProtokoll({ format: "json" });
    expect(nach.ketteOk).toBe(false);

    /* Alle Einträge bei vorhandenem Kopf löschen → ebenfalls ketteOk: false */
    for (const k of logKeys) s.store.m.delete(k);
    expect(s.store.m.has(LOESCH_LOG_KOPF_SCHLUESSEL)).toBe(true);
    expect((await s.dienst.exportiereProtokoll({ format: "json" })).ketteOk).toBe(false);
  });

  it("Medium #7 & Minors: Tag-6 erhält dsb_eskaliert, erwarteteNr Pflicht, SafeInteger-Frist, pruefeFristen sammelt Einzelfehler", async () => {
    const s = setup();
    const v1 = await s.dienst.erfasseUebermittlung(basisUebermittlung({ vorgangsRef: "vg-dsb-1" }));
    expect(await fehlerCode(s.dienst.anfrageDokumentieren({ vorgangId: v1.id }))).toBe("KI_LK_EINGABE");
    expect(await fehlerCode(s.dienst.erfasseUebermittlung(basisUebermittlung({ uebermitteltAm: Number.MAX_SAFE_INTEGER - 10, fristTage: 7 })))).toBe("KI_LK_EINGABE");

    await s.dienst.nachweisPruefen({ vorgangId: v1.id, erwarteteNr: v1.nr, ergebnis: "abgelehnt", dsbEskalieren: true });
    s.advanceTage(6);
    const lauf = await s.dienst.pruefeFristen();
    expect(lauf.tag6Warnungen).toBe(1);
    expect(s.alarme[0].eskalationStatus).toBe("dsb_eskaliert");
    expect((await s.dienst.uebersicht()).vorgaenge[0].eskalationStatus).toBe("dsb_eskaliert");

    /* pruefeFristen sammelt Einzelfehler statt bei erstem Schreibfehler abzubrechen */
    const s2 = setup();
    const a = await s2.dienst.erfasseUebermittlung(basisUebermittlung({ betriebHash: BETRIEB_HASH, vorgangsRef: "vg-e1" }));
    const b = await s2.dienst.erfasseUebermittlung(basisUebermittlung({ betriebHash: BETRIEB_HASH_B, vorgangsRef: "vg-e2" }));
    const origSet = s2.store.setJSON.bind(s2.store);
    s2.store.setJSON = async (k, val) => {
      if (k === `ki:lk:v:${a.id}`) throw new Error("Write fail");
      return origSet(k, val);
    };
    s2.advanceTage(7);
    const r = await s2.dienst.pruefeFristen();
    expect(r.fehler.length).toBeGreaterThanOrEqual(1);
    expect(r.pausierteScopes).toContain(b.scopeHash);
    expect(r.pausierteScopes).toContain(a.scopeHash);
  });

  it("M2 & Minors: zwei parallele Instanzen mit unterRaumsperre → ketteOk: true; beschädigte blobs/kopf erkannt; beenden()-Fehler → 503", async () => {
    const sharedStore = mkStore();
    const origGet = sharedStore.get.bind(sharedStore);
    sharedStore.get = async (k) => {
      await new Promise((r) => setTimeout(r, 5));
      return origGet(k);
    };
    const d1 = erzeugeKiLoeschkontrolle({ store: sharedStore, unterSperre: unterRaumsperre, jetzt: () => T0 });
    const d2 = erzeugeKiLoeschkontrolle({ store: sharedStore, unterSperre: unterRaumsperre, jetzt: () => T0 });
    await Promise.all([
      d1.erfasseUebermittlung(basisUebermittlung({ id: "lk-par-0001", vorgangsRef: "vg-par-1" })),
      d2.erfasseUebermittlung(basisUebermittlung({ id: "lk-par-0002", vorgangsRef: "vg-par-2" })),
      d1.erfasseUebermittlung(basisUebermittlung({ id: "lk-par-0003", vorgangsRef: "vg-par-3" })),
      d2.erfasseUebermittlung(basisUebermittlung({ id: "lk-par-0004", vorgangsRef: "vg-par-4" })),
    ]);
    const exp = await d1.exportiereProtokoll({ format: "json" });
    expect(exp.ketteOk).toBe(true);
    expect(JSON.parse(exp.daten).eintraege).toHaveLength(4);

    /* kopf mit unerlaubtem Zusatzfeld / falscher version → ketteOk: false */
    const kopf = sharedStore.m.get(LOESCH_LOG_KOPF_SCHLUESSEL);
    sharedStore.m.set(LOESCH_LOG_KOPF_SCHLUESSEL, { ...kopf, extra: 1 });
    expect((await d1.exportiereProtokoll({ format: "json" })).ketteOk).toBe(false);
    sharedStore.m.set(LOESCH_LOG_KOPF_SCHLUESSEL, { ...kopf, version: 2 });
    expect((await d1.exportiereProtokoll({ format: "json" })).ketteOk).toBe(false);

    /* Beschädigter Listeneintrag ohne gültigen key → KI_LK_SPEICHER */
    const badListStore = mkStore();
    badListStore.list = async () => ({ blobs: [{ key: null }] });
    const dBad = erzeugeKiLoeschkontrolle({ store: badListStore, unterSperre: unterRaumsperre });
    expect(await fehlerCode(dBad.exportiereProtokoll({ format: "json" }))).toBe("KI_LK_SPEICHER");
    expect(await dBad.pruefeFreigabe({ raumRef: RAUM_REF, betriebHash: BETRIEB_HASH }))
      .toMatchObject({ erlaubt: false, lesefehler: true });

    /* Fehler beim Beenden einer Nicht-2FA-Sitzung → sauber 503 */
    const r503 = await kiLoeschkontrolleBehandeln(
      new Request(`http://127.0.0.1:3000${KI_LOESCHKONTROLLE_BASIS}`, { headers: { host: "127.0.0.1:3000" } }),
      {
        store: sharedStore,
        dienst: d1,
        bremsePruefen: false,
        sitzungPruefen: async () => ({ sitzung: { rolle: "betreiber", zweifaktor: false } }),
        sitzungBeendenFn: async () => { throw new Error("Store down"); },
      },
    );
    expect(r503.status).toBe(503);
  });

  it("E22-B7-AUDIT: defekte Uhr sperrt fail-closed (kein Bypass von Tag 7) und unbekannte Keys spiegeln keinen Klarnamen", async () => {
    const kaputtUhr = erzeugeKiLoeschkontrolle({ store: mkStore(), jetzt: () => NaN });
    expect(await kaputtUhr.pruefeFreigabe({ raumRef: RAUM_REF, betriebHash: BETRIEB_HASH }))
      .toMatchObject({ erlaubt: false, klarnamenPausiert: true, grund: "uhr_ungueltig", lesefehler: true });
    expect(await kaputtUhr.pruefeFristen({ raumRef: RAUM_REF, betriebHash: BETRIEB_HASH }))
      .toMatchObject({ fehler: [{ grund: "uhr_ungueltig" }] });

    const s = setup();
    let msg = "";
    try {
      await s.dienst.erfasseUebermittlung(basisUebermittlung({ "Anna Weberknecht": "x" }));
    } catch (e) {
      msg = e.message;
    }
    expect(msg).not.toMatch(/Weberknecht|Anna/);
  });
});

describe("§ 1.3 Enge 55-Tage-Ausnahme Google-Missbrauchsüberwachung (Betreiberentscheidung 28.12.2026)", () => {
  const googleAusnahme = (extra = {}) => basisUebermittlung({
    anbieter: GOOGLE_GEMINI_ANBIETER_ID,
    modell: "gemini-2.5-flash",
    fristTage: 7,
    zeroTraining: true,
    optionaleLogsAus: true,
    optionaleFristTage: 0,
    missbrauchsUeberwachungTage: 55,
    missbrauchsUeberwachungZweck: MISSBRAUCHS_AUSNAHME_ZWECK,
    ...extra,
  });

  it("akzeptiert 55 Tage nur für google_gemini mit zeroTraining + optionaleLogsAus + optionaleFristTage <= 7 und unterdrückt Fehlalarme an Tag 6/7", async () => {
    expect(MAX_LOESCHFRIST_TAGE).toBe(7);
    expect(MAX_MISSBRAUCHS_UEBERWACHUNG_TAGE).toBe(55);
    const s = setup();
    const v = await s.dienst.erfasseUebermittlung(googleAusnahme());
    expect(v.fristTage).toBe(7);
    expect(v.missbrauchsUeberwachungTage).toBe(55);
    expect(v.missbrauchsUeberwachungZweck).toBe(MISSBRAUCHS_AUSNAHME_ZWECK);
    expect(istGoogleMissbrauchsAusnahmeAktiv(v)).toBe(true);
    expect(effektiverFristAblauf(v)).toBe(T0 + 55 * TAG_MS);

    /* Sortierung nutzt effektiverAblaufAm statt fristAblaufAm (REV-930 P3-1) */
    const sSort = setup();
    const v55 = await sSort.dienst.erfasseUebermittlung(googleAusnahme({ id: "vorgang-55", vorgangsRef: "ref-sort-55", fristTage: 1 }));
    const v7 = await sSort.dienst.erfasseUebermittlung(basisUebermittlung({ id: "vorgang-07", vorgangsRef: "ref-sort-07", fristTage: 7 }));
    expect(v55.fristAblaufAm).toBeLessThan(v7.fristAblaufAm);
    expect((await sSort.dienst.uebersicht()).vorgaenge.map((x) => x.id)).toEqual(["vorgang-07", "vorgang-55"]);

    /* Tag 6, Tag 7 und Tag 30: keine Fehl-Erinnerung und keine Fehl-Pause */
    for (const tag of [6, 7, 30]) {
      s.setNow(T0 + tag * TAG_MS);
      const fr = await s.dienst.pruefeFristen({ raumRef: RAUM_REF, betriebHash: BETRIEB_HASH });
      expect(fr.tag6Warnungen, `tag ${tag}`).toBe(0);
      expect(fr.tag7Pausen, `tag ${tag}`).toBe(0);
      expect(await s.dienst.pruefeFreigabe({ raumRef: RAUM_REF, betriebHash: BETRIEB_HASH }))
        .toMatchObject({ erlaubt: true, klarnamenPausiert: false, grund: "frei" });
      const ov = await s.dienst.uebersicht();
      expect(ov.ampel).toBe("gelb");
      expect(ov.vorgaenge[0].missbrauchsAusnahmeAktiv).toBe(true);
      expect(ov.vorgaenge[0].tag6Warnung).toBe(false);
      expect(ov.vorgaenge[0].tag7Ueberfaellig).toBe(false);
    }

    /* Tag 54: Erinnerung; Tag 55: automatische Pause */
    s.setNow(T0 + 54 * TAG_MS);
    expect((await s.dienst.pruefeFristen()).tag6Warnungen).toBe(1);
    s.setNow(T0 + 55 * TAG_MS);
    expect((await s.dienst.pruefeFristen()).tag7Pausen).toBe(1);
    expect(await s.dienst.pruefeFreigabe({ raumRef: RAUM_REF, betriebHash: BETRIEB_HASH }))
      .toMatchObject({ erlaubt: false, klarnamenPausiert: true });
  });

  it("nachweisPruefen nutzt effektiverFristAblauf (Tag 10 bei 55d-Ausnahme nicht vorzeitig ueberfaellig_tag7) & uebersicht liefert ausnahmeHinweis", async () => {
    const s = setup();
    const v = await s.dienst.erfasseUebermittlung(googleAusnahme());
    s.setNow(T0 + 10 * TAG_MS);
    const abgTag10 = await s.dienst.nachweisPruefen({
      vorgangId: v.id, erwarteteNr: v.nr, ergebnis: "abgelehnt",
    });
    expect(abgTag10.eskalationStatus).toBe("keine");

    s.setNow(T0 + 55 * TAG_MS);
    const abgTag55 = await s.dienst.nachweisPruefen({
      vorgangId: v.id, erwarteteNr: abgTag10.nr, ergebnis: "abgelehnt",
    });
    expect(abgTag55.eskalationStatus).toBe("ueberfaellig_tag7");

    const ov = await s.dienst.uebersicht();
    expect(ov.ausnahmeHinweis).toBe(MISSBRAUCHS_AUSNAHME_HINWEIS);
    expect(ov.ausnahmeHinweis).toContain("55 Tage");
    expect(ov.ausnahmeHinweis).toContain("kein ZDR");
    expect(ov.ausnahmeHinweis).toContain("keine EU-Datenresidenz");
  });

  it("UI BetreiberKiLoeschkontrolleAnsicht spiegelt KI § 1.3 (55d-Ausnahme, Sortierung nach effektiverAblaufAm, Tag-54-Label, ZDR-Hinweis)", () => {
    const scopeHash = loeschScopeHash(RAUM_REF, BETRIEB_HASH);
    const t55 = T0 + 55 * TAG_MS;
    const daten = {
      ampel: "gelb",
      hinweis: KI_LOESCHKONTROLLE_HINWEIS,
      ausnahmeHinweis: KI_LOESCHKONTROLLE_AUSNAHME_HINWEIS,
      zusammenfassung: { gesamt: 3, offen: 2, angefragt: 0, fehlgeschlagen: 0, tag6: 1, tag7Ueberfaellig: 0, bestaetigt: 1, pausierteScopes: 0, lesefehler: false },
      sperren: [],
      vorgaenge: [
        {
          id: "v-55d", scopeHash, vorgangsRef: "vg-google-55", anbieter: GOOGLE_GEMINI_ANBIETER_ID, modell: "gemini-2.5-flash",
          fristTage: 1, fristAblaufAm: T0 + 1 * TAG_MS, effektiverAblaufAm: t55,
          missbrauchsAusnahmeAktiv: true, missbrauchsUeberwachungTage: 55, optionaleFristTage: 0,
          loeschStatus: "offen", nachweisStatus: "ausstehend", eskalationStatus: "warnung_tag6",
          nr: 2, abgeschlossen: false, tag6Warnung: true, tag7Ueberfaellig: false,
        },
        {
          id: "v-7d", scopeHash, vorgangsRef: "vg-std-7", anbieter: "extern-a", modell: "m1",
          fristTage: 7, fristAblaufAm: T0 + 7 * TAG_MS, missbrauchsAusnahmeAktiv: false,
          loeschStatus: "offen", nachweisStatus: "ausstehend", eskalationStatus: "keine",
          nr: 1, abgeschlossen: false, tag6Warnung: false, tag7Ueberfaellig: false,
        },
        {
          id: "v-zdr", scopeHash, vorgangsRef: "vg-zdr-0", anbieter: "extern-zdr", modell: "m2",
          fristTage: 0, fristAblaufAm: T0, missbrauchsAusnahmeAktiv: false,
          loeschStatus: "zdr_vertraglich", nachweisStatus: "geprueft_ok", nachweisRef: "zdr-avv-1", eskalationStatus: "keine",
          nr: 1, abgeschlossen: true, tag6Warnung: false, tag7Ueberfaellig: false,
        },
      ],
    };
    const html = renderToStaticMarkup(h(BetreiberKiLoeschkontrolleAnsicht, { daten }));
    expect(html).toContain(KI_LOESCHKONTROLLE_AUSNAHME_HINWEIS);
    expect(html).not.toContain("maximal 7-tägigen KI-Löschfristen");
    expect(html).toContain("Missbrauchsüberwachung: 55 T. (opt. Logs aus, max. 0 T.)");
    expect(html).toContain("Vorwarnung (Tag 54 / Frist − 1 T.)");
    expect(html).toContain("Vertragl. ZDR (nur mit Nachweis)");
    expect(html).toContain(new Date(t55).toISOString().slice(0, 16).replace("T", " ") + " UTC");
    expect(html.indexOf("vg-std-7")).toBeLessThan(html.indexOf("vg-google-55"));
  });

  it("bleibt strikt fail-closed (7 Tage) bei anderem Anbieter, fehlendem zeroTraining, aktiven Logs, >7d opt. Frist, >7d fristTage, >55d oder Manipulation", async () => {
    const s = setup();
    const schlecht = [
      googleAusnahme({ anbieter: "extern-a" }),
      googleAusnahme({ zeroTraining: false }),
      googleAusnahme({ zeroTraining: undefined }),
      googleAusnahme({ optionaleLogsAus: false }),
      googleAusnahme({ optionaleLogsAus: undefined }),
      googleAusnahme({ optionaleFristTage: 8 }),
      googleAusnahme({ optionaleFristTage: undefined }),
      googleAusnahme({ fristTage: 8 }),
      googleAusnahme({ missbrauchsUeberwachungTage: 56 }),
      googleAusnahme({ missbrauchsUeberwachungTage: -1 }),
      googleAusnahme({ missbrauchsUeberwachungTage: 12.5 }),
      googleAusnahme({ missbrauchsUeberwachungZweck: "training" }),
      googleAusnahme({ missbrauchsUeberwachungZweck: undefined }),
      googleAusnahme({ loeschStatus: "zdr_vertraglich", fristTage: 0 }),
      basisUebermittlung({ optionaleLogsAus: false }),
      basisUebermittlung({ optionaleFristTage: 8 }),
    ];
    for (const bad of schlecht) {
      expect(await fehlerCode(s.dienst.erfasseUebermittlung(bad)), JSON.stringify(bad)).toBe("KI_LK_EINGABE");
    }

    /* Manipulierter Store-Eintrag → vorgangGueltig === false → fail-closed Pause */
    const vOk = await s.dienst.erfasseUebermittlung(googleAusnahme());
    expect(vorgangGueltig(vOk)).toBe(true);
    expect(vorgangGueltig({ ...vOk, anbieter: "extern-a" })).toBe(false);
    expect(vorgangGueltig({ ...vOk, zeroTraining: false })).toBe(false);
    expect(vorgangGueltig({ ...vOk, optionaleLogsAus: false })).toBe(false);
    expect(vorgangGueltig({ ...vOk, optionaleFristTage: 8 })).toBe(false);
    expect(vorgangGueltig({ ...vOk, missbrauchsUeberwachungTage: 56 })).toBe(false);
    expect(vorgangGueltig({ ...vOk, loeschStatus: "zdr_vertraglich", fristTage: 0, fristAblaufAm: vOk.uebermitteltAm })).toBe(false);
    expect(istVorgangAbgeschlossen({
      ...vOk,
      loeschStatus: "zdr_vertraglich",
      fristTage: 0,
      fristAblaufAm: vOk.uebermitteltAm,
      nachweisStatus: "geprueft_ok",
      nachweisRef: "zdr-avv-check",
    })).toBe(false);
    await s.store.setJSON(`ki:lk:v:${vOk.id}`, { ...vOk, optionaleLogsAus: false });
    expect(await s.dienst.pruefeFreigabe({ raumRef: RAUM_REF, betriebHash: BETRIEB_HASH }))
      .toMatchObject({ erlaubt: false, klarnamenPausiert: true, grund: "vorgang_lesefehler", lesefehler: true });
  });

  it("Abwärtskompatibilität: Standard-Vorgang ohne Ausnahme bleibt exakt bei 7 Tagen (Pause an Tag 7)", async () => {
    const s = setup();
    const v = await s.dienst.erfasseUebermittlung(basisUebermittlung({ anbieter: "extern-a", fristTage: 7 }));
    expect("missbrauchsUeberwachungTage" in v).toBe(false);
    expect(istGoogleMissbrauchsAusnahmeAktiv(v)).toBe(false);
    s.setNow(T0 + 7 * TAG_MS);
    expect(await s.dienst.pruefeFreigabe({ raumRef: RAUM_REF, betriebHash: BETRIEB_HASH }))
      .toMatchObject({ erlaubt: false, klarnamenPausiert: true, grund: "tag7_ueberfaellig" });
  });

  it("Edge-Cases: fristTage 0 (nicht_erforderlich) feuert keine Tag-6-Erinnerung; abgeschlossener Vorgang bleibt aus tag6-Filter; negative Zähler degradiert", async () => {
    const s = setup();
    const zukunft = await s.dienst.erfasseUebermittlung(basisUebermittlung({
      id: "v-zdr-fut01",
      loeschStatus: "zdr_vertraglich",
      fristTage: 0,
      uebermitteltAm: T0 + 2 * TAG_MS,
    }));
    expect(zukunft.erinnerungStatus).toBe("nicht_erforderlich");
    s.setNow(T0 + 2 * TAG_MS - 3_600_000);
    const fr = await s.dienst.pruefeFristen();
    expect(fr.tag6Warnungen).toBe(0);

    const v = await s.dienst.erfasseUebermittlung(basisUebermittlung({ id: "v-tag6-done1", fristTage: 7, uebermitteltAm: T0 }));
    await s.store.setJSON(`ki:lk:v:${v.id}`, {
      ...v,
      loeschStatus: "bestaetigt",
      nachweisStatus: "geprueft_ok",
      nachweisRef: "nachweis-done-1",
      eskalationStatus: "warnung_tag6",
    });
    const ov = await s.dienst.uebersicht({ filter: "tag6" });
    expect(ov.vorgaenge.some((e) => e.id === v.id)).toBe(false);

    const { zaehlerStandAusStore } = await import("../server/funktionen/ki-loeschkontrolle.mjs");
    const zStore = {
      async get() {
        return {
          betriebe: {
            "0123456789abcdef": { monat: "2026-12", credits: -3, aufrufe: 2 },
            "fedcba9876543210": { monat: "2026-12", credits: 4, aufrufe: -1 },
          },
        };
      },
    };
    const zs = await zaehlerStandAusStore(zStore, "2026-12", "2026-12-28");
    expect(zs.zaehlerStatus.status).toBe("degradiert");
    expect(zs.zaehlerStatus.uebersprungen).toBe(1);
    expect(zs.stand.betriebe["0123456789abcdef"]).toBeUndefined();
    expect(zs.stand.betriebe["fedcba9876543210"].aufrufe).toBe(0);
  });
});
