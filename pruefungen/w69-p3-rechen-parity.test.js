/* ==========================================================================
   W69-P3-RECHEN-PARITY — Invarianten- & Zusammenspiel-Tests für:
     - server/funktionen/grosskunden.mjs
     - server/funktionen/rabatte.mjs
     - server/funktionen/zahlungsstatus.mjs
     - server/lib/preise.mjs

   Prüft u. a.:
     - Aktionspaket verdrängt niemals Enterprise-Inklusivplätze (2026-12-19)
     - Rabatte/Freimonate nie negativ & nie rückwirkend auf abgeschlossene Monate
     - kiGuthaben atomarer paralleler Verbrauch (nie < 0)
     - ablaufBenachrichtigungenPruefen idempotent über 14/7/1/0 Tage (dedupKey)
     - Großkunden-Angebote: Zustandsübergänge, XSS-escaping, parallele Nummernvergabe (Mutex)
     - zahlungsstatus: terminaler Zustand storniert, Rücklastschrift, Cent-Genauigkeit, Auth/422-Härtung
   ========================================================================== */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { PREISVERSION_1219, preisRechnen } from "../server/lib/preise.mjs";
import {
  konditionValidieren,
  rabatteAufPostenAnwenden,
  ablaufBenachrichtigungenPruefen,
  kiGuthabenVerbrauchen,
  rabatteBehandeln,
  rabatteLesen,
} from "../server/funktionen/rabatte.mjs";
import {
  ANGEBOT_UEBERGAENGE,
  angebotRechnen,
  angebotHtmlRendern,
} from "../server/funktionen/grosskunden.mjs";
import {
  ERLAUBTE_UEBERGAENGE,
  statusUebergangErlaubt,
  zahlungsstatusBehandeln,
} from "../server/funktionen/zahlungsstatus.mjs";
import { testrechnungSummenBerechnen } from "../src/lib/testrechnung-html.js";

function speicher() {
  const map = new Map();
  return {
    async get(k, o) {
      const v = map.get(k);
      if (v === undefined) return null;
      return o && o.type === "json" ? structuredClone(v) : v;
    },
    async setJSON(k, v) {
      map.set(k, structuredClone(v));
    },
  };
}

const mockStore = speicher();
const mockSitzung = { rolle: "betreiber", bestand: "raum-a", personId: "bt-1", name: "Admin", demo: false };

vi.mock("../server/lib/ablage.mjs", async (importOriginal) => {
  const orig = await importOriginal();
  return { ...orig, getStore: () => mockStore };
});
vi.mock("../server/lib/arbeitssitzung.mjs", () => ({
  arbeitssitzungLesen: async () => ({ sitzung: { ...mockSitzung } }),
}));
vi.mock("../server/lib/betreiber-zweifaktor.mjs", async (importOriginal) => {
  const orig = await importOriginal();
  return {
    ...orig,
    rollenSitzungOhneFaktor: () => false,
    betreiberPflicht: () => false,
  };
});
vi.mock("../server/lib/schutz.mjs", async (importOriginal) => {
  const orig = await importOriginal();
  return {
    ...orig,
    herkunftErlaubt: () => true,
    bremse: async () => ({ frei: true, wartet: 0 }),
    protokoll: async () => {},
  };
});

function req(pfad, { method = "POST", body = undefined } = {}) {
  const headers = { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" };
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`http://127.0.0.1:3000${pfad}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe("W69 P3-Rechen-Parität: Rabatte × Enterprise 2026-12-19", () => {
  it("aktionspaket verdrängt niemals einen berechenbaren Enterprise-Inklusivplatz", () => {
    const basis = preisRechnen(PREISVERSION_1219, {
      tarif: "enterprise",
      planer: 6,
      standortPersonen: [100, 100, 100, 100],
      pakete: ["klinik", "pflege", "sicherheit", "industrie"],
    });
    expect(basis.gesamt).toBe(438);

    const posten = basis.posten.map((p) => ({
      text: p.text || p.id,
      art: p.art === "grund" ? "grundtarif" : p.art,
      ...(p.id ? { paketId: p.id } : {}),
      ...(p.status === "inklusive" ? { inklusiv: true } : {}),
      betragEuro: p.betrag,
    }));

    const aktKlinik = konditionValidieren({
      mandantId: "m-ent",
      art: "aktionspaket",
      paketId: "klinik",
      gueltigAb: "2026-12-01",
      gueltigBis: "2027-03-31",
      begruendung: "Aktion Klinik",
    }).kondition;
    const aktIndustrie = konditionValidieren({
      mandantId: "m-ent",
      art: "aktionspaket",
      paketId: "industrie",
      gueltigAb: "2026-12-01",
      gueltigBis: "2027-03-31",
      begruendung: "Aktion Industrie",
    }).kondition;

    expect(aktKlinik["verdrängtInklusivplatz"]).toBe(false);
    expect(aktIndustrie["verdrängtInklusivplatz"]).toBe(false);

    const erg = rabatteAufPostenAnwenden(posten, [aktKlinik, aktIndustrie], "2026-12");
    const klinikZeile = erg.posten.find((p) => p.paketId === "klinik");
    const sicherheitZeile = erg.posten.find((p) => p.paketId === "sicherheit");
    const industrieZeile = erg.posten.find((p) => p.paketId === "industrie");

    expect(klinikZeile).toMatchObject({ inklusiv: true, endbetragEuro: 0 });
    expect(klinikZeile.hinweise.some((h) => /unverdrängt/i.test(h))).toBe(true);
    expect(sicherheitZeile).toMatchObject({ inklusiv: true, endbetragEuro: 0 });
    expect(industrieZeile).toMatchObject({ rabattEuro: 59, endbetragEuro: 0 });
    expect(erg.endsummeEuro).toBe(379);
  });

  it("Rabatte & Freimonate sind niemals negativ und ändern abgeschlossene Monate nie rückwirkend", () => {
    const posten = [
      { text: "Enterprise", art: "grundtarif", betragEuro: 379 },
      { text: "Industrie", art: "paket", paketId: "industrie", betragEuro: 59 },
      { text: "Intelligence", art: "intelligence", betragEuro: 19 },
      { text: "Negativ-Probe", art: "sonstige", betragEuro: -50 },
    ];
    const fm = konditionValidieren({
      mandantId: "m-1",
      art: "freimonate",
      startMonat: "2026-12",
      anzahlMonate: 2,
      begruendung: "Startaktion",
    }).kondition;
    const p100 = konditionValidieren({
      mandantId: "m-1",
      art: "prozentnachlass",
      prozent: 100,
      anwendungsbereich: "gesamt",
      gueltigAb: "2026-12-01",
      gueltigBis: "2027-12-31",
      begruendung: "Vollrabatt",
    }).kondition;

    const offen = rabatteAufPostenAnwenden(posten, [fm, p100], "2026-12");
    expect(offen.endsummeEuro).toBe(19);
    expect(offen.posten.every((p) => p.endbetragEuro >= 0)).toBe(true);

    const gesperrt = rabatteAufPostenAnwenden(posten, [fm, p100], "2026-11", { abgeschlosseneMonate: ["2026-11"] });
    expect(gesperrt.rueckwirkendGesperrt).toBe(true);
    expect(gesperrt.rabattBetragEuro).toBe(0);
    expect(gesperrt.endsummeEuro).toBe(457);
  });

  it("kiGuthaben bleibt bei 20 parallelen Verbräuchen atomar (nie < 0)", async () => {
    const s = speicher();
    const ki = konditionValidieren({
      mandantId: "m-ki",
      art: "kiGuthaben",
      kontingent: 50,
      gueltigAb: "2026-12-01",
      gueltigBis: "2027-06-30",
      begruendung: "Testguthaben",
    }).kondition;
    await s.setJSON("rabatte:zustand", { version: 1, konditionen: [ki], benachrichtigungen: [], audit: [] });

    const ergebnisse = await Promise.all(
      Array.from({ length: 20 }, () =>
        kiGuthabenVerbrauchen(s, { mandantId: "m-ki", einheiten: 10, jetztIso: "2026-12-20T10:00:00.000Z" }),
      ),
    );
    expect(ergebnisse.filter((r) => r.ok)).toHaveLength(5);
    expect(ergebnisse.filter((r) => !r.ok && r.status === 409)).toHaveLength(15);
    const depot = await rabatteLesen(s);
    expect(depot.konditionen[0].verbraucht).toBe(50);
    expect(depot.konditionen[0].verbleibend).toBe(0);
  });

  it("ablaufBenachrichtigungenPruefen ist über 14/7/1/0 Tage exakt idempotent (dedupKey)", async () => {
    const s = speicher();
    const k = konditionValidieren({
      mandantId: "m-exp",
      art: "prozentnachlass",
      prozent: 10,
      anwendungsbereich: "grundtarif",
      gueltigAb: "2026-12-01",
      gueltigBis: "2027-01-14",
      begruendung: "Ablauf-Test",
    }).kondition;
    await s.setJSON("rabatte:zustand", { version: 1, konditionen: [k], benachrichtigungen: [], audit: [] });

    for (const [iso, erwartet] of [
      ["2026-12-31T08:00:00.000Z", 1], // 14 Tage
      ["2026-12-31T12:00:00.000Z", 0], // Doppellauf 14 Tage
      ["2027-01-07T08:00:00.000Z", 1], // 7 Tage
      ["2027-01-07T12:00:00.000Z", 0], // Doppellauf 7 Tage
      ["2027-01-13T08:00:00.000Z", 1], // 1 Tag
      ["2027-01-13T12:00:00.000Z", 0], // Doppellauf 1 Tag
      ["2027-01-14T08:00:00.000Z", 1], // 0 Tage
      ["2027-01-15T08:00:00.000Z", 0], // bereits emittiert (stufe 0)
    ]) {
      const r = await ablaufBenachrichtigungenPruefen(iso, { store: s });
      expect(r.neuErzeugt, iso).toBe(erwartet);
    }
    const depot = await rabatteLesen(s);
    expect(depot.benachrichtigungen.map((b) => b.dedupKey)).toEqual([
      `${k.id}:14`,
      `${k.id}:7`,
      `${k.id}:1`,
      `${k.id}:0`,
    ]);
  });
});

describe("W69 P3-Rechen-Parität: Großkunden, Mutex & XSS", () => {
  beforeEach(() => {
    mockSitzung.rolle = "betreiber";
    mockSitzung.demo = false;
    mockSitzung.nurSicherung = false;
    mockSitzung.intelligence = false;
    mockSitzung.platzhalter = false;
    mockSitzung.zweifaktor = true;
    mockSitzung.seit = Date.now(); // zeit-ok: relatives sitzung.seit gegen echte Server-Uhr (2FA-Frischeprüfung)
  });

  it("angebotRechnen vermeidet Doppelberechnung klinik→pflege und hält Zustandsübergänge terminal", () => {
    const res = angebotRechnen({
      preisversion: PREISVERSION_1219,
      tarif: "enterprise",
      planer: 6,
      standortPersonen: [200, 200, 100, 50],
      pakete: ["klinik", "pflege", "sicherheit", "industrie"],
      individuellerRabattProzent: 100,
      positionen: [
        { bezeichnung: "Onboarding", menge: 1, einzelpreis: 500, rabattfaehig: false },
      ],
    });
    expect(res.ok).toBe(true);
    expect(res.berechnung.doppelberechnungSchutz).toEqual([
      { paket: "pflege", enthaltenIn: "klinik", ersparnis: 39 },
    ]);
    expect(res.berechnung.gesamtNetto).toBe(500);

    expect(ANGEBOT_UEBERGAENGE.angenommen).toEqual(["archiviert"]);
    expect(ANGEBOT_UEBERGAENGE.abgelehnt).toEqual(["archiviert"]);
    expect(ANGEBOT_UEBERGAENGE.archiviert).toEqual([]);

    const html = angebotHtmlRendern({
      nummer: 'ANG-1"><script>alert(1)</script>',
      version: 1,
      titel: "<img src=x onerror=alert(2)>",
      mandantName: "<svg onload=alert(3)>",
      status: "entwurf",
      gueltigBis: "2027-01-31",
      notiz: "<b>test</b>",
      konfiguration: res.konfiguration,
      berechnung: res.berechnung,
      verlauf: [],
    });
    // Genau ein statisches Crystal-1.5-Markenlogo (data:image/svg+xml;base64,…); im Rest keine <img>-Tags
    const logoMatches = html.match(/<img class="marke-logo" src="data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+" alt="CENTRIC"[^>]*>/g) || [];
    expect(logoMatches).toHaveLength(1);
    const htmlOhneLogo = html.replace(logoMatches[0], "");

    expect(html).not.toContain("<script>");
    expect(htmlOhneLogo).not.toMatch(/<img/i);
    expect(html).not.toMatch(/<[a-z][^>]*\bon[a-z]+\s*=/i);
    expect(html).not.toContain("<svg ");
    expect(html).not.toContain("<b>test</b>");
  });

  it("verhindert doppelte Angebotsnummern bei parallelen POST /api/grosskunden/angebote (Mutex)", async () => {
    const { grosskundenBehandeln } = await import("../server/funktionen/grosskunden.mjs");
    await mockStore.setJSON("grosskunden:angebote", { jahr: 2026, laufendeNr: 0, items: [] });
    const faktorOk = async () => ({ aktiv: true });

    const antworten = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        grosskundenBehandeln(req("/api/grosskunden/angebote", {
          method: "POST",
          body: {
            mandantId: `gk-${i}`,
            mandantName: `Großkunde ${i}`,
            titel: `Angebot ${i}`,
            gueltigBis: "2027-01-31",
            tarif: "enterprise",
            preisversion: PREISVERSION_1219,
            planer: 6,
            standortPersonen: [200, 200, 200, 200, 100],
            pakete: ["klinik", "pflege"],
          },
        }), { betreiberFaktorFrischFn: faktorOk }),
      ),
    );

    const nummern = [];
    for (const res of antworten) {
      expect(res.status).toBe(201);
      const data = await res.json();
      nummern.push(data.angebot.nummer);
    }
    expect(new Set(nummern).size).toBe(5);
    const gespeichert = await mockStore.get("grosskunden:angebote", { type: "json" });
    expect(gespeichert.items).toHaveLength(5);
  });
});

describe("W69 P3-Rechen-Parität: Zahlungsstatus, Auth-Härtung & Cent-Genauigkeit", () => {
  beforeEach(() => {
    mockSitzung.rolle = "betreiber";
    mockSitzung.demo = false;
    mockSitzung.nurSicherung = false;
    mockSitzung.intelligence = false;
    mockSitzung.platzhalter = false;
    mockSitzung.zweifaktor = true;
    mockSitzung.seit = Date.now(); // zeit-ok: relatives sitzung.seit gegen echte Server-Uhr (2FA-Frischeprüfung)
  });

  it("hält storniert terminal und rechnet Rücklastschrift + Testrechnung centgenau", async () => {
    const s = speicher();
    expect(ERLAUBTE_UEBERGAENGE.storniert).toEqual([]);
    for (const ziel of ["entwurf", "offen", "bezahlt", "ueberfaellig", "ruecklastschrift", "storniert"]) {
      expect(statusUebergangErlaubt("storniert", ziel)).toBe(false);
    }

    const faktorOk = async () => ({ aktiv: true });
    const anlage = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
      method: "POST",
      body: {
        mandantId: "m-z",
        status: "offen",
        istTestrechnung: true,
        positionen: [
          { text: "Enterprise", art: "grundtarif", betragEuro: 379 },
          { text: "Klinik", art: "paket", paketId: "klinik", betragEuro: 0, inklusiv: true },
          { text: "Pflege", art: "paket", paketId: "pflege", betragEuro: 39 },
        ],
        steuersatz: 19,
      },
    }), { store: s, jetztIso: "2026-12-20T10:00:00.000Z", betreiberFaktorFrischFn: faktorOk });
    expect(anlage.status).toBe(201);
    const { rechnung } = await anlage.json();
    expect(rechnung).toMatchObject({ nettoEuro: 379, steuerEuro: 72.01, bruttoEuro: 451.01 });

    /* Ungültiger mahnstatus & überlanger hinweis → 422 statt stilles Verwerfen */
    const badMahn = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
      method: "POST",
      body: { aktion: "status", id: rechnung.id, status: "ueberfaellig", mahnstatus: "ungueltig" },
    }), { store: s, jetztIso: "2026-12-20T10:01:00.000Z", betreiberFaktorFrischFn: faktorOk });
    expect(badMahn.status).toBe(422);

    const badHinweis = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
      method: "POST",
      body: { aktion: "status", id: rechnung.id, status: "ueberfaellig", hinweis: "x".repeat(501) },
    }), { store: s, jetztIso: "2026-12-20T10:01:00.000Z", betreiberFaktorFrischFn: faktorOk });
    expect(badHinweis.status).toBe(422);

    /* Rücklastschrift + Storno → terminal */
    const rl = await zahlungsstatusBehandeln(req("/api/zahlungsstatus/ruecklastschrift", {
      method: "POST",
      body: { id: rechnung.id, datum: "2026-12-20", grundcode: "AM04", mahnstatus: "mahnung_1_entwurf" },
    }), { store: s, jetztIso: "2026-12-20T10:02:00.000Z", betreiberFaktorFrischFn: faktorOk });
    expect(rl.status).toBe(200);

    const st = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
      method: "POST",
      body: { aktion: "status", id: rechnung.id, status: "storniert" },
    }), { store: s, jetztIso: "2026-12-20T10:03:00.000Z", betreiberFaktorFrischFn: faktorOk });
    expect(st.status).toBe(200);

    const nachStorno = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
      method: "POST",
      body: { aktion: "status", id: rechnung.id, status: "offen" },
    }), { store: s, jetztIso: "2026-12-20T10:04:00.000Z", betreiberFaktorFrischFn: faktorOk });
    expect(nachStorno.status).toBe(409);

    expect(testrechnungSummenBerechnen({
      positionen: [{ text: "K", paketId: "klinik", betragEuro: 129 }, { text: "P", paketId: "pflege", betragEuro: 39 }],
      rabattBetragEuro: 29,
      steuersatz: 19,
    })).toMatchObject({ zwischensummeEuro: 129, nettoEuro: 100, steuerEuro: 19, bruttoEuro: 119 });
  });

  it("weist eingeschränkte Betreiber-Sitzungen (nurSicherung/intelligence/platzhalter/demo) in rabatte & zahlungsstatus fail-closed mit 403 ab", async () => {
    const s = speicher();
    for (const flag of ["demo", "nurSicherung", "intelligence", "platzhalter"]) {
      mockSitzung.demo = false;
      mockSitzung.nurSicherung = false;
      mockSitzung.intelligence = false;
      mockSitzung.platzhalter = false;
      mockSitzung[flag] = true;

      expect((await rabatteBehandeln(req("/api/rabatte", { method: "GET" }), { store: s })).status, `rabatte:${flag}`).toBe(403);
      expect((await zahlungsstatusBehandeln(req("/api/zahlungsstatus", { method: "GET" }), { store: s })).status, `zahlung:${flag}`).toBe(403);
    }
  });
});
