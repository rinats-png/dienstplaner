/* ==========================================================================
   W63-ZAHLUNG-RECHNUNG — Unit- und HTTP-Integrationstests

   Prüft:
     - Alle erlaubten Zahlungsstatus-Übergänge & unerlaubte Übergänge (fail-closed 409)
     - Rücklastschrift mit Grundcode (AC01/AC04/AM04/MD01/sonstige) & Mahnstatus
     - TESTRECHNUNG-Banner bei istTestrechnung: true (nicht bei false)
     - XSS-Escaping in sämtlichen HTML-Feldern
     - Klinik enthält Pflege — 0,00 € (keine Doppelberechnung) + Rabatt-Kompatibilität
     - Rollen- & Mandantenschutz (401/403), HTML-Download-Autorisierung
     - Persistenz über Reload (erneutes Lesen aus Dateiablage)
     - 0 Farb-Literale in src/crystal15/zahlungsstatus.css
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  statusUebergangErlaubt,
  zahlungLesen,
  zahlungsstatusBehandeln,
} from "../server/funktionen/zahlungsstatus.mjs";
import {
  testrechnungPositionenNormalisieren,
  testrechnungSummenBerechnen,
  testrechnungHtmlErzeugen,
} from "../src/lib/testrechnung-html.js";
import { steuersatzPruefen } from "../src/komponenten/zahlungsstatus-karte.jsx";

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-12-19T14:00:00.000Z";

function req(pfad, { method = "GET", token = null, body = undefined } = {}) {
  const headers = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": "10.63.0.1",
  };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`http://${WIRT}${pfad}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe("W63 Zahlung & Testrechnung — Pure Logik, XSS & Klinik-Pflege", () => {
  it("erlaubt gültige Statusübergänge und weist unerlaubte fail-closed ab", () => {
    expect(statusUebergangErlaubt("entwurf", "offen")).toBe(true);
    expect(statusUebergangErlaubt("entwurf", "storniert")).toBe(true);
    expect(statusUebergangErlaubt("offen", "bezahlt")).toBe(true);
    expect(statusUebergangErlaubt("offen", "ueberfaellig")).toBe(true);
    expect(statusUebergangErlaubt("offen", "ruecklastschrift")).toBe(true);
    expect(statusUebergangErlaubt("offen", "storniert")).toBe(true);
    expect(statusUebergangErlaubt("ueberfaellig", "bezahlt")).toBe(true);
    expect(statusUebergangErlaubt("ueberfaellig", "ruecklastschrift")).toBe(true);
    expect(statusUebergangErlaubt("ruecklastschrift", "offen")).toBe(true);
    expect(statusUebergangErlaubt("ruecklastschrift", "bezahlt")).toBe(true);
    expect(statusUebergangErlaubt("bezahlt", "ruecklastschrift")).toBe(true);
    expect(statusUebergangErlaubt("bezahlt", "storniert")).toBe(true);

    /* Unerlaubte / terminale Übergänge */
    expect(statusUebergangErlaubt("entwurf", "bezahlt")).toBe(false);
    expect(statusUebergangErlaubt("entwurf", "ruecklastschrift")).toBe(false);
    expect(statusUebergangErlaubt("offen", "entwurf")).toBe(false);
    expect(statusUebergangErlaubt("storniert", "offen")).toBe(false);
    expect(statusUebergangErlaubt("storniert", "bezahlt")).toBe(false);
    expect(statusUebergangErlaubt("storniert", "ruecklastschrift")).toBe(false);
    expect(statusUebergangErlaubt("offen", "offen")).toBe(false);
  });

  it("verhindert Doppelberechnung: Klinik enthält Pflege — 0,00 €", () => {
    const pos = testrechnungPositionenNormalisieren([
      { text: "Enterprise", art: "grundtarif", betragEuro: 299 },
      { text: "Branchenpaket Klinik", art: "paket", paketId: "klinik", betragEuro: 129 },
      { text: "Branchenpaket Pflege", art: "paket", paketId: "pflege", betragEuro: 39 },
    ]);
    const pflege = pos.find((p) => p.paketId === "pflege");
    expect(pflege.betragEuro).toBe(0);
    expect(pflege.inklusiv).toBe(true);
    expect(pflege.hinweise.some((h) => h.includes("Klinik enthält Pflege"))).toBe(true);

    const summen = testrechnungSummenBerechnen({
      positionen: pos,
      rabattBetragEuro: 28,
      steuersatz: 19,
    });
    expect(summen.zwischensummeEuro).toBe(428);
    expect(summen.rabattBetragEuro).toBe(28);
    expect(summen.nettoEuro).toBe(400);
    expect(summen.steuerEuro).toBe(76);
    expect(summen.bruttoEuro).toBe(476);

    /* Wenn Klinik ohne Pflege-Zeile übergeben wird, wird 0,00 € automatisch ergänzt */
    const auto = testrechnungPositionenNormalisieren([
      { text: "Branchenpaket Klinik", art: "paket", paketId: "klinik", betragEuro: 129 },
    ]);
    expect(auto.some((p) => p.paketId === "pflege" && p.betragEuro === 0 && p.inklusiv === true)).toBe(true);
  });

  it("rendert TESTRECHNUNG-Banner nur bei istTestrechnung: true und escaped alle Felder gegen XSS", () => {
    const testHtml = testrechnungHtmlErzeugen({
      rechnungsNummer: 'TR-1"><script>alert(1)</script>',
      mandantName: "<img src=x onerror=alert(2)>",
      mandantAnschrift: "Zeile 1\n<b>bold</b>",
      istTestrechnung: true,
      anbieter: "testausgang",
      status: "ruecklastschrift",
      steuersatz: 19,
      rabattText: "<svg onload=alert(3)>",
      rabattBetragEuro: 10,
      letzteRuecklastschrift: { datum: "2026-12-19", grundcode: "AM04", hinweis: "<script>evil()</script>", mahnstatus: "hinweis_entwurf" },
      positionen: [{ text: "Grundtarif <a href=javascript:1>x</a>", art: "grundtarif", betragEuro: 159 }],
    });

    expect(testHtml).toContain("TESTRECHNUNG — KEINE ZAHLUNGSFORDERUNG");
    expect(testHtml).not.toContain("<script>");
    expect(testHtml).not.toContain("<img src=x");
    const imgs = testHtml.match(/<img\b[^>]*>/gi) || [];
    expect(imgs).toHaveLength(1);
    expect(imgs[0]).toContain('src="data:image/svg+xml;base64,');
    expect(imgs[0]).toContain('alt="CENTRIC"');
    expect(testHtml).not.toContain("<svg ");
    expect(testHtml).not.toContain("<a href=");
    expect(testHtml).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(testHtml).toContain("&lt;img src=x onerror=alert(2)&gt;");
    expect(testHtml).toContain("AM04");

    const echtHtml = testrechnungHtmlErzeugen({
      rechnungsNummer: "RE-2026-001",
      mandantName: "Muster GmbH",
      istTestrechnung: false,
      anbieter: "rechnung",
      status: "offen",
      positionen: [{ text: "Basis", art: "grundtarif", betragEuro: 69 }],
    });
    expect(echtHtml).not.toContain("TESTRECHNUNG — KEINE ZAHLUNGSFORDERUNG");
    expect(echtHtml).toContain("Rechnung RE-2026-001");
  });
});

describe("W63 Zahlung & Testrechnung — API, Rollen, Mandantentrennung & Persistenz", () => {
  let wurzel, store, betreiberToken, betreiberOhne2faToken, betreiberAltToken, leitungAToken, leitungBToken, mitarbeiterAToken, betreiberCode, betreiberAltCode;

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w63-zahlung-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-w63-nur-fuer-pruefung-0123456789";
    vi.useFakeTimers({ toFake: ["Date"] });
    let btMs = Date.parse(JETZT);
    vi.setSystemTime(new Date(btMs));

    const { getStore } = await import("../server/lib/ablage.mjs");
    const B = await import("../server/lib/bestand.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    const ZF = await import("../server/lib/zweifaktor.mjs");
    const BZ = await import("../server/lib/betreiber-zweifaktor.mjs");

    store = getStore({ name: "centric", consistency: "strong" });

    await B.bestandSchreiben(store, "w63-raum", {
      version: 9,
      mandanten: [
        {
          id: "m-a",
          name: "Klinik Alpha",
          einheiten: [{ id: "e1" }],
          personen: [
            { id: "la", vorname: "Anna", nachname: "Alpha", rolle: "leitung", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
            { id: "ma", vorname: "Max", nachname: "Mitarbeiter", rolle: "mitarbeiter", bereich: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
          ],
          nachrichten: [],
          notrufe: [],
          anfragen: [],
        },
        {
          id: "m-b",
          name: "Objekt Beta",
          einheiten: [{ id: "e2" }],
          personen: [
            { id: "lb", vorname: "Berta", nachname: "Beta", rolle: "leitung", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] },
          ],
          nachrichten: [],
          notrufe: [],
          anfragen: [],
        },
      ],
    }, { durch: "W63-Test" });

    const btSchluessel = ablageSchluessel("W63B-BBBB-0001");
    await kontoSchreiben(store, btSchluessel, {
      name: "Betreiber-Test", bestand: "w63-raum", rolle: "betreiber", person: null, betrieb: 0,
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    const btFid = BZ.betreiberZweifaktorId(btSchluessel);
    const btEin = await ZF.zweifaktorBeginnen(store, btFid, { name: "Betreiber-Test" });
    const btGeheim = ZF.base32Dekodieren(btEin.geheimnis);
    await ZF.zweifaktorBestaetigen(store, btFid, ZF.hotp(btGeheim, ZF.schrittZu(btMs)), btMs);
    betreiberCode = () => { btMs += 30_000; vi.setSystemTime(new Date(btMs)); return ZF.hotp(btGeheim, ZF.schrittZu(btMs)); };
    betreiberAltCode = () => ZF.hotp(btGeheim, ZF.schrittZu(btMs));

    betreiberToken = (await sitzungAnlegen({
      bestand: "w63-raum", name: "Betreiber-Test", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
      konto: btSchluessel, zweifaktor: true,
    }, 24 * 3600 * 1000)).token;
    betreiberOhne2faToken = (await sitzungAnlegen({
      bestand: "w63-raum", name: "Betreiber-Ohne2FA", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
      konto: btSchluessel, zweifaktor: false,
    }, 24 * 3600 * 1000)).token;
    vi.setSystemTime(new Date(btMs - 25 * 60 * 1000));
    betreiberAltToken = (await sitzungAnlegen({
      bestand: "w63-raum", name: "Betreiber-Alt", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
      konto: btSchluessel, zweifaktor: true,
    }, 24 * 3600 * 1000)).token;
    vi.setSystemTime(new Date(btMs));
    leitungAToken = (await sitzungAnlegen({
      bestand: "w63-raum", name: "Anna Alpha", rolle: "leitung", person: "la", betrieb: 0, mandantId: "m-a",
    })).token;
    leitungBToken = (await sitzungAnlegen({
      bestand: "w63-raum", name: "Berta Beta", rolle: "leitung", person: "lb", betrieb: 1, mandantId: "m-b",
    })).token;
    mitarbeiterAToken = (await sitzungAnlegen({
      bestand: "w63-raum", name: "Max Mitarbeiter", rolle: "mitarbeiter", person: "ma", betrieb: 0, mandantId: "m-a",
    })).token;
  });

  afterAll(async () => {
    vi.useRealTimers();
    await rm(wurzel, { recursive: true, force: true });
  });

  it("erzwingt 401/403 für unauth, Mitarbeiter und schreibende Kunden", async () => {
    expect((await zahlungsstatusBehandeln(req("/api/zahlungsstatus"), { store, jetztIso: JETZT })).status).toBe(401);
    expect((await zahlungsstatusBehandeln(req("/api/zahlungsstatus", { token: mitarbeiterAToken }), { store, jetztIso: JETZT })).status).toBe(403);
    expect((await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
      method: "POST",
      token: leitungAToken,
      body: { aktion: "anlegen", mandantId: "m-a", positionen: [] },
    }), { store, jetztIso: JETZT })).status).toBe(403);
    expect((await zahlungsstatusBehandeln(req("/api/zahlungsstatus/ruecklastschrift", {
      method: "POST",
      token: leitungAToken,
      body: { id: "zr_1", datum: "2026-12-19", grundcode: "AM04" },
    }), { store, jetztIso: JETZT })).status).toBe(403);
  });

  it("durchläuft Lebenszyklus, blockt unerlaubte Übergänge (409), erfasst Rücklastschrift und persistiert", async () => {
    /* Fail-closed: ohne 2FA-Flag (403), abgelaufene Sitzung (401), fehlender Code (401) */
    expect((await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
      method: "POST", token: betreiberOhne2faToken, body: { aktion: "verzug_pruefen" },
    }), { store, jetztIso: JETZT })).status).toBe(403);
    const altRes = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
      method: "POST", token: betreiberAltToken, body: { aktion: "verzug_pruefen" },
    }), { store, jetztIso: JETZT });
    expect(altRes.status).toBe(401);
    expect((await altRes.json()).code).toBe("SITZUNG_NICHT_FRISCH");
    expect((await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
      method: "POST", token: betreiberToken, body: { aktion: "verzug_pruefen" },
    }), { store, jetztIso: JETZT })).status).toBe(401);

    /* Testrechnung anlegen (entwurf) mit echtem frischem TOTP-Code */
    const createRes = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
      method: "POST",
      token: betreiberToken,
      body: {
        aktion: "anlegen",
        mandantId: "m-a",
        mandantName: "Klinik Alpha",
        rechnungsNummer: "TR-2026-100",
        istTestrechnung: true,
        anbieter: "testausgang",
        rabattBetragEuro: 20,
        rabattText: "Pilotnachlass",
        steuersatz: 19,
        zweifaktor: betreiberCode(),
        positionen: [
          { text: "Enterprise", art: "grundtarif", betragEuro: 299 },
          { text: "Klinik", art: "paket", paketId: "klinik", betragEuro: 129 },
          { text: "Pflege", art: "paket", paketId: "pflege", betragEuro: 39 },
        ],
      },
    }), { store, jetztIso: JETZT });
    expect(createRes.status).toBe(201);
    const rechnung = (await createRes.json()).rechnung;
    expect(rechnung.status).toBe("entwurf");
    expect(rechnung.nettoEuro).toBe(408); // 299 + 129 + 0 (Pflege inkl.) - 20
    expect(rechnung.anbieter).toBe("testausgang");

    /* Replay desselben TOTP-Codes wird abgewiesen (401) */
    expect((await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
      method: "POST", token: betreiberToken, body: { aktion: "status", id: rechnung.id, status: "offen", zweifaktor: betreiberAltCode() },
    }), { store, jetztIso: JETZT })).status).toBe(401);

    /* Unerlaubt: entwurf → bezahlt → 409 */
    const bad = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
      method: "POST",
      token: betreiberToken,
      body: { aktion: "status", id: rechnung.id, status: "bezahlt", zweifaktor: betreiberCode() },
    }), { store, jetztIso: JETZT });
    expect(bad.status).toBe(409);

    /* Erlaubt: entwurf → offen */
    const offen = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
      method: "POST",
      token: betreiberToken,
      body: { aktion: "status", id: rechnung.id, status: "offen", zweifaktor: betreiberCode() },
    }), { store, jetztIso: JETZT });
    expect(offen.status).toBe(200);

    /* Ungültiger Rücklastschrift-Code → 422 */
    const badRl = await zahlungsstatusBehandeln(req("/api/zahlungsstatus/ruecklastschrift", {
      method: "POST",
      token: betreiberToken,
      body: { id: rechnung.id, datum: "2026-12-19", grundcode: "FALSCH" },
    }), { store, jetztIso: JETZT });
    expect(badRl.status).toBe(422);

    /* Gültige Rücklastschrift mit AM04 */
    const rl = await zahlungsstatusBehandeln(req("/api/zahlungsstatus/ruecklastschrift", {
      method: "POST",
      token: betreiberToken,
      body: { id: rechnung.id, datum: "2026-12-19", grundcode: "AM04", hinweis: "Deckung fehlt", mahnstatus: "mahnung_1_entwurf", zweifaktor: betreiberCode() },
    }), { store, jetztIso: JETZT });
    expect(rl.status).toBe(200);
    const rlData = await rl.json();
    expect(rlData.rechnung.status).toBe("ruecklastschrift");
    expect(rlData.rechnung.letzteRuecklastschrift.grundcode).toBe("AM04");
    expect(rlData.rechnung.mahnstatus).toBe("mahnung_1_entwurf");

    /* Persistenz nach erneutem Lesen aus Store */
    const reloaded = await zahlungLesen(store);
    const saved = reloaded.rechnungen.find((r) => r.id === rechnung.id);
    expect(saved.status).toBe("ruecklastschrift");
    expect(saved.ruecklastschriften).toHaveLength(1);

    /* Filter nach Status=ruecklastschrift */
    const filterRes = await zahlungsstatusBehandeln(
      req("/api/zahlungsstatus?status=ruecklastschrift", { token: betreiberToken }),
      { store, jetztIso: JETZT },
    );
    expect((await filterRes.json()).rechnungen.some((r) => r.id === rechnung.id)).toBe(true);

    /* Kunde A sieht eigene Rechnung & kann HTML herunterladen */
    const getA = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", { token: leitungAToken }), { store, jetztIso: JETZT });
    expect((await getA.json()).rechnungen).toHaveLength(1);
    const dlA = await zahlungsstatusBehandeln(req(`/api/zahlungsstatus/rechnung-html?id=${rechnung.id}`, { token: leitungAToken }), { store, jetztIso: JETZT });
    expect(dlA.status).toBe(200);
    expect(dlA.headers.get("content-type")).toContain("text/html");
    expect(dlA.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await dlA.text()).toContain("TESTRECHNUNG — KEINE ZAHLUNGSFORDERUNG");

    /* Kunde B darf weder Liste noch HTML-Download von m-a sehen */
    const getB = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", { token: leitungBToken }), { store, jetztIso: JETZT });
    expect((await getB.json()).rechnungen).toHaveLength(0);
    const getBFremd = await zahlungsstatusBehandeln(req("/api/zahlungsstatus?mandantId=m-a", { token: leitungBToken }), { store, jetztIso: JETZT });
    expect(getBFremd.status).toBe(403);
    const dlB = await zahlungsstatusBehandeln(req(`/api/zahlungsstatus/rechnung-html?id=${rechnung.id}`, { token: leitungBToken }), { store, jetztIso: JETZT });
    expect(dlB.status).toBe(403);

    /* Storniert ist terminal (fail-closed) */
    const storno = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
      method: "POST",
      token: betreiberToken,
      body: { aktion: "status", id: rechnung.id, status: "storniert", zweifaktor: betreiberCode() },
    }), { store, jetztIso: JETZT });
    expect(storno.status).toBe(200);
    const nachStorno = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
      method: "POST",
      token: betreiberToken,
      body: { aktion: "status", id: rechnung.id, status: "offen", zweifaktor: betreiberCode() },
    }), { store, jetztIso: JETZT });
    expect(nachStorno.status).toBe(409);
  });
});

describe("W63 Crystal 1.5 CSS", () => {
  it("src/crystal15/zahlungsstatus.css enthält 0 Farb-Literale", async () => {
    const css = await readFile(path.join(import.meta.dirname, "..", "src/crystal15/zahlungsstatus.css"), "utf8");
    const ohne = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/"[^"]*"/g, '""');
    expect([...ohne.matchAll(/#[0-9a-fA-F]{3,8}\b/g)]).toEqual([]);
    expect([...ohne.matchAll(/\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix|color|light-dark)\(/gi)]).toEqual([]);
    const farbnamen = /(?<![-\w.])(black|white|red|green|blue|yellow|orange|purple|pink|gray|grey|silver|gold|cyan|magenta|navy|teal|olive|maroon|lime|aqua|fuchsia|coral|crimson|amber)(?![-\w(])/i;
    expect(farbnamen.test(ohne)).toBe(false);
  });
});

describe("FB6-06 Steuersatz 0 % (Reverse-Charge / Kleinunternehmer) & Validierung", () => {
  it("steuersatzPruefen erhält 0 % statt auf 19 % zurückzufallen und weist ungültige Eingaben ab", async () => {
    expect(steuersatzPruefen(0)).toEqual({ ok: true, wert: 0 });
    expect(steuersatzPruefen("0")).toEqual({ ok: true, wert: 0 });
    expect(steuersatzPruefen("0.0")).toEqual({ ok: true, wert: 0 });
    expect(steuersatzPruefen("0,0")).toEqual({ ok: true, wert: 0 });
    expect(steuersatzPruefen("7,5")).toEqual({ ok: true, wert: 7.5 });
    expect(steuersatzPruefen("19")).toEqual({ ok: true, wert: 19 });
    expect(steuersatzPruefen(19)).toEqual({ ok: true, wert: 19 });
    expect(steuersatzPruefen("100")).toEqual({ ok: true, wert: 100 });
    expect(steuersatzPruefen(100)).toEqual({ ok: true, wert: 100 });

    for (const ungueltig of ["", "   ", "abc", Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -1, "-0.1", 100.1, "150", null, undefined, false, true, []]) {
      expect(steuersatzPruefen(ungueltig).ok, String(ungueltig)).toBe(false);
    }

    const summen0 = testrechnungSummenBerechnen({
      positionen: [{ text: "Basis", art: "grundtarif", betragEuro: 79 }],
      steuersatz: steuersatzPruefen("0").wert,
    });
    expect(summen0).toMatchObject({ nettoEuro: 79, steuersatz: 0, steuerEuro: 0, bruttoEuro: 79 });

    // B-04: Exakte ganzzahlige USt.-Rundung auch bei Dezimalsteuersätzen (kein IEEE-754-Drift wie 34,49999999999999)
    const summenDezimal = testrechnungSummenBerechnen({
      positionen: [{ text: "Basis", art: "grundtarif", betragEuro: 30 }],
      steuersatz: 1.15,
    });
    expect(summenDezimal).toMatchObject({ nettoEuro: 30, steuersatz: 1.15, steuerEuro: 0.35, bruttoEuro: 30.35 });

    const quelle = await readFile(path.join(import.meta.dirname, "..", "src/komponenten/zahlungsstatus-karte.jsx"), "utf8");
    expect(quelle).not.toContain("|| 19");
    expect(quelle).toContain("steuersatz: steuerPruefung.wert");
  });
});
