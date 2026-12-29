/* ==========================================================================
   E-10 KONTAKTFORMULAR DER WEBSITE — Serverweg POST /api/kontakt

   Betreiberentscheidung E-10 (docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md): Kontaktanfrage und Anfrage einer
   Produktvorführung, Prüfung im Client und am Server, Missbrauchsschutz ohne Drittdienst (Honigtopf, Zeitmarke,
   Bremse), datensparsam (nichts gespeichert außer einer Protokollzeile ohne Inhalt), Zustellung über den
   vorhandenen Mailweg (server/lib/post.mjs) an das Postfach aus CENTRIC_KONTAKT_POSTFACH.

   Keine echte Mail: Der Handler bekommt einen Prüfversand (kontaktHandler({ senden })), der nur mitschreibt;
   ohne Mailkonfiguration liefe der vorhandene Weg ohnehin trocken. Alle Adressen sind synthetisch (example.org).
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

let wurzel, getStore, K, handler;
const gesendet = [];
let versandErgebnis = { ok: true, id: "pruef-1" };

const WEBSITE = "https://centric-dienstplanung.de";
const POSTFACH = "anfragen@example.org";

beforeAll(async () => {
  /* QS-2/QS-4: Marken sind relativ zur Uhr (Mindest- und Höchstalter) — feste Uhr (nur Date) für Test und Server im selben Prozess. */
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-03T10:00:00Z"));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-kontakt-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  delete process.env.RESEND_API_KEY;
  delete process.env.CENTRIC_MAIL_WEG;
  delete process.env.CENTRIC_KONTAKT_HERKUNFT;
  process.env.CENTRIC_KONTAKTFORMULAR = "true";
  process.env.CENTRIC_KONTAKT_POSTFACH = POSTFACH;
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  K = await import("../server/lib/kontakt.mjs");
  const F = await import("../server/funktionen/kontakt.mjs");
  handler = F.kontaktHandler({ senden: async (an, betreff, text, opt) => { gesendet.push({ an, betreff, text, opt }); return versandErgebnis; } });
});

afterAll(async () => { vi.useRealTimers(); await rm(wurzel, { recursive: true, force: true }); });

beforeEach(async () => {
  gesendet.length = 0;
  versandErgebnis = { ok: true, id: "pruef-1" };
  process.env.CENTRIC_KONTAKTFORMULAR = "true";
  process.env.CENTRIC_KONTAKT_POSTFACH = POSTFACH;
  delete process.env.CENTRIC_KONTAKT_HERKUNFT;
  const s = getStore({ name: "centric-takt", consistency: "strong" });
  const { blobs } = await s.list({});
  for (const b of blobs) await s.delete(b.key).catch(() => {});
});

let zaehler = 0;
const eigeneHerkunft = () => `10.7.${Math.floor(++zaehler / 250) + 1}.${(zaehler % 250) + 1}`;

/** Eine Zeitmarke, wie GET /api/kontakt/marke sie ausgibt, aber `vorMs` alt. */
const marke = (vorMs = 10_000) => K.markeAusstellen(Date.now() - vorMs);

const KONTAKT = { anliegen: "kontakt", name: "Rina Probe", mail: "rina@example.org",
  nachricht: "Wir planen 40 Personen im Wechseldienst und hätten Fragen.", einwilligung: true };
const VORFUEHRUNG = { anliegen: "vorfuehrung", name: "Rina Probe", betrieb: "Wachdienst Probe", mail: "rina@example.org",
  tel: "+49 170 0000000", branche: "Sicherheitsdienst", standorte: 3, termin: "Dienstags vormittags",
  nachricht: "Wir möchten die Planung mit sechs Gruppen sehen.", einwilligung: true };

async function anfrage(rumpf, { methode = "POST", pfad = "/api/kontakt", origin = WEBSITE, herkunft = null, roh = null } = {}) {
  const kopf = { "content-type": "application/json", "x-forwarded-for": herkunft || eigeneHerkunft() };
  if (origin) kopf.origin = origin;
  const req = new Request(`http://127.0.0.1:3000${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" || methode === "OPTIONS" ? {} : { body: roh !== null ? roh : JSON.stringify(rumpf) }) });
  const a = await handler(req);
  let daten = null;
  try { daten = await a.clone().json(); } catch { /* 204 */ }
  return { a, status: a.status, daten };
}

const senden = (felder, o) => anfrage({ ...felder, marke: marke(), website: "" }, o);

describe("E-10 Kontakt: Schalter, Herkunft, CORS", () => {
  it("Schalter aus (Vorgabe): 404 auf allen Wegen, keine Mail", async () => {
    for (const w of [undefined, "1", "TRUE", "yes", ""]) {
      if (w === undefined) delete process.env.CENTRIC_KONTAKTFORMULAR; else process.env.CENTRIC_KONTAKTFORMULAR = w;
      expect((await senden(KONTAKT)).status, String(w)).toBe(404);
      expect((await anfrage(null, { methode: "GET", pfad: "/api/kontakt/marke" })).status).toBe(404);
    }
    expect(gesendet).toHaveLength(0);
  });

  it("ohne Postfach in der Umgebung: keine Mail; seit 18.12.2026 (B2) liegt die Anfrage in der internen Ablage, die Antwort sagt es ehrlich", async () => {
    /* Früher 503 „derzeit nicht verfügbar“ (die Anfrage ging verloren). Jetzt: gespeichert, keine E-Mail-Zustellung
       (pruefungen/kontakt-eingang.test.js prüft Ablage, Betreiberansicht und Frist). */
    delete process.env.CENTRIC_KONTAKT_POSTFACH;
    const r = await senden(KONTAKT);
    expect(r.status).toBe(200);
    expect(r.daten).toEqual({
      ok: true,
      zustellung: "gespeichert",
      anliegen: "kontakt",
      quittung: expect.stringMatching(/^[0-9a-f]{32}$/),
      hinweis: K.HINWEIS_GESPEICHERT,
    });
    expect(r.daten.hinweis).toMatch(/E-Mail-Zustellung ist derzeit nicht eingerichtet/);
    expect(gesendet).toHaveLength(0);
  });

  it("fremde oder fehlende Herkunft: 403, kein CORS-Kopf", async () => {
    for (const origin of ["https://boese.example", "https://centric-dienstplanung.de.boese.example", "null", null]) {
      const r = await senden(KONTAKT, { origin });
      expect(r.status, String(origin)).toBe(403);
      expect(r.a.headers.get("access-control-allow-origin")).toBeNull();
    }
    expect(gesendet).toHaveLength(0);
  });

  it("Website-Herkunft: CORS genau für diese Herkunft, Vorabanfrage 204 ohne Cookies", async () => {
    const r = await senden(KONTAKT);
    expect(r.status).toBe(200);
    expect(r.a.headers.get("access-control-allow-origin")).toBe(WEBSITE);
    expect(r.a.headers.get("vary")).toMatch(/Origin/);
    expect(r.a.headers.get("access-control-allow-credentials")).toBeNull();
    const v = await anfrage(null, { methode: "OPTIONS" });
    expect(v.status).toBe(204);
    expect(v.a.headers.get("access-control-allow-origin")).toBe(WEBSITE);
    expect(v.a.headers.get("access-control-allow-methods")).toBe("GET, POST");
    expect(v.a.headers.get("access-control-allow-headers")).toBe("content-type");
    const f = await anfrage(null, { methode: "OPTIONS", origin: "https://boese.example" });
    expect(f.a.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("CENTRIC_KONTAKT_HERKUNFT ersetzt die Vorgabe (kommagetrennt, ohne Schrägstrich am Ende)", async () => {
    process.env.CENTRIC_KONTAKT_HERKUNFT = "https://staging.example.org/, https://www.example.org";
    expect((await senden(KONTAKT, { origin: "https://staging.example.org" })).status).toBe(200);
    expect((await senden(KONTAKT)).status).toBe(403);
  });

  it("nur GET /api/kontakt/marke, POST /api/kontakt und POST /api/kontakt/quittung", async () => {
    expect((await anfrage(null, { methode: "GET" })).status).toBe(405);
    expect((await anfrage(KONTAKT, { pfad: "/api/kontakt/marke" })).status).toBe(405);
    expect((await anfrage(null, { methode: "GET", pfad: "/api/kontakt/quittung" })).status).toBe(405);
    expect((await anfrage(KONTAKT, { pfad: "/api/kontakt/anders" })).status).toBe(404);
  });

  it("M02 Einmal-Quittung: 1. Einlösung ok, 2. abgelehnt, Ablauf, kaputt/Origin, Kapazitätsgrenze & 0 PII", async () => {
    K.quittungenLeeren();
    const r = await senden(VORFUEHRUNG);
    expect(r.status).toBe(200);
    const q = r.daten.quittung;
    expect(q).toMatch(/^[0-9a-f]{32}$/);
    /* Kein Klartext-Token und keine PII im internen Speicher */
    expect(K.quittungenAnzahl()).toBe(1);
    expect(K.quittungSchluesselListe()).not.toContain(q);
    expect(K.quittungSchluesselListe()[0]).toMatch(/^[0-9a-f]{64}$/);

    /* Fremde Herkunft & falscher Medientyp */
    expect((await anfrage({ quittung: q }, { pfad: "/api/kontakt/quittung", origin: "https://boese.example" })).status).toBe(403);
    const plain = await handler(new Request("http://127.0.0.1:3000/api/kontakt/quittung", {
      method: "POST",
      headers: { origin: WEBSITE, "content-type": "text/plain", "x-forwarded-for": eigeneHerkunft() },
      body: JSON.stringify({ quittung: q }),
    }));
    expect(plain.status).toBe(415);

    /* Unbekannt / fehlerhaft */
    expect((await anfrage({ quittung: "kurz" }, { pfad: "/api/kontakt/quittung" })).status).toBe(404);
    expect((await anfrage({ quittung: "0".repeat(32) }, { pfad: "/api/kontakt/quittung" })).status).toBe(404);

    /* 1. gültige Einlösung -> 200 consumed:true, 2. Versuch -> 404 consumed:false */
    const e1 = await anfrage({ quittung: q }, { pfad: "/api/kontakt/quittung" });
    expect(e1.status).toBe(200);
    expect(e1.daten).toEqual({ ok: true, consumed: true, anliegen: "vorfuehrung", zustellung: "zugestellt" });
    const e2 = await anfrage({ quittung: q }, { pfad: "/api/kontakt/quittung" });
    expect(e2.status).toBe(404);
    expect(e2.daten.consumed).toBe(false);
    expect(K.quittungenAnzahl()).toBe(0);

    /* Ablauf nach exakt 5 Min. (QUITTUNG_TTL_MS) */
    const t0 = 1_700_000_000_000;
    const alt = K.quittungAusstellen("kontakt", "gespeichert", t0);
    expect(K.quittungEinloesen(alt, t0 + K.QUITTUNG_TTL_MS)).toBeNull();
    expect(K.quittungenAnzahl()).toBe(0);
    expect(K.quittungAusstellen("unbekannt", "zugestellt", t0)).toBeNull();
    expect(K.quittungAusstellen("kontakt", "unbekannt", t0)).toBeNull();

    /* Harte Kapazitätsgrenze (DoS-Schutz: älteste FIFO verdrängt) */
    K.quittungenLeeren();
    const tokens = [];
    for (let i = 0; i < K.QUITTUNG_MAX_EINTRAEGE + 5; i++) {
      tokens.push(K.quittungAusstellen("kontakt", "zugestellt", t0 + i));
    }
    expect(K.quittungenAnzahl()).toBe(K.QUITTUNG_MAX_EINTRAEGE);
    expect(K.quittungEinloesen(tokens[0], t0 + 1000)).toBeNull();
    expect(K.quittungEinloesen(tokens[4], t0 + 1000)).toBeNull();
    expect(K.quittungEinloesen(tokens.at(-1), t0 + 1000)).toEqual({ anliegen: "kontakt", zustellung: "zugestellt" });
    K.quittungenLeeren();

    /* 0 PII in Map-Werten & keine Cleanup-Arbeit bei ungültigem Token-Format */
    const tVal = K.quittungAusstellen("kontakt", "zugestellt", t0);
    expect(K.quittungEintragWerte()).toEqual([{ anliegen: "kontakt", zustellung: "zugestellt", bis: t0 + K.QUITTUNG_TTL_MS }]);
    expect(K.quittungEinloesen("ungueltig", t0 + K.QUITTUNG_TTL_MS + 1)).toBeNull();
    expect(K.quittungenAnzahl()).toBe(1); // Format-Check vor Cleanup!
    expect(K.quittungEinloesen(tVal, t0 + K.QUITTUNG_TTL_MS + 1)).toBeNull();
    expect(K.quittungenAnzahl()).toBe(0);

    /* Schalter aus -> 404 auf /api/kontakt/quittung */
    process.env.CENTRIC_KONTAKTFORMULAR = "false";
    expect((await anfrage({ quittung: "0".repeat(32) }, { pfad: "/api/kontakt/quittung" })).status).toBe(404);
    process.env.CENTRIC_KONTAKTFORMULAR = "true";

    /* Fehlender Origin & Origin "null" -> 403 ohne CORS */
    const noOrig = await anfrage({ quittung: "0".repeat(32) }, { pfad: "/api/kontakt/quittung", origin: null });
    expect(noOrig.status).toBe(403);
    expect(noOrig.a.headers.get("access-control-allow-origin")).toBeNull();
    const nullOrig = await anfrage({ quittung: "0".repeat(32) }, { pfad: "/api/kontakt/quittung", origin: "null" });
    expect(nullOrig.status).toBe(403);
    expect(nullOrig.a.headers.get("access-control-allow-origin")).toBeNull();

    /* 400 (kaputtes JSON) & 413 (zu großer Rumpf) + no-store/CORS-Kopfzeilen */
    const badJson = await anfrage(null, { pfad: "/api/kontakt/quittung", roh: "{kaputt" });
    expect(badJson.status).toBe(400);
    expect(badJson.a.headers.get("cache-control")).toBe("no-store");
    expect(badJson.a.headers.get("access-control-allow-origin")).toBe(WEBSITE);
    expect(badJson.a.headers.get("vary")).toMatch(/Origin/);
    const big = await anfrage(null, { pfad: "/api/kontakt/quittung", roh: JSON.stringify({ quittung: "a".repeat(17000) }) });
    expect(big.status).toBe(413);
    expect(big.a.headers.get("cache-control")).toBe("no-store");

    /* Parallele Doppeleinlösung (Promise.all): exakt 1× 200 consumed:true, 1× 404 consumed:false */
    const rp = await senden(VORFUEHRUNG);
    const qp = rp.daten.quittung;
    const [p1, p2] = await Promise.all([
      anfrage({ quittung: qp }, { pfad: "/api/kontakt/quittung" }),
      anfrage({ quittung: qp }, { pfad: "/api/kontakt/quittung" }),
    ]);
    expect([p1.status, p2.status].sort((a, b) => a - b)).toEqual([200, 404]);
    const okResp = p1.status === 200 ? p1 : p2;
    const failResp = p1.status === 404 ? p1 : p2;
    expect(okResp.daten).toEqual({ ok: true, consumed: true, anliegen: "vorfuehrung", zustellung: "zugestellt" });
    expect(okResp.a.headers.get("cache-control")).toBe("no-store");
    expect(okResp.a.headers.get("access-control-allow-origin")).toBe(WEBSITE);
    expect(failResp.daten.consumed).toBe(false);

    /* zustellung: "gespeichert" (ohne Postfach) wird unverfälscht zurückgegeben */
    const altPostfach = process.env.CENTRIC_KONTAKT_POSTFACH;
    delete process.env.CENTRIC_KONTAKT_POSTFACH;
    const rs = await senden(KONTAKT);
    expect(rs.status).toBe(200);
    expect(rs.daten.zustellung).toBe("gespeichert");
    const es = await anfrage({ quittung: rs.daten.quittung }, { pfad: "/api/kontakt/quittung" });
    expect(es.status).toBe(200);
    expect(es.daten).toEqual({ ok: true, consumed: true, anliegen: "kontakt", zustellung: "gespeichert" });
    process.env.CENTRIC_KONTAKT_POSTFACH = altPostfach;

    /* 429-Isolation: kontakt-quittung (30/10min) blockiert weder POST /api/kontakt noch verifizieren */
    const { bremse } = await import("../server/lib/schutz.mjs");
    const isoIp = eigeneHerkunft();
    const { kennung } = await import("../server/lib/schutz.mjs");
    for (let i = 0; i < 30; i++) {
      expect((await anfrage({ quittung: "0".repeat(32) }, { pfad: "/api/kontakt/quittung", herkunft: isoIp })).status).toBe(404);
    }
    const q429 = await anfrage({ quittung: "0".repeat(32) }, { pfad: "/api/kontakt/quittung", herkunft: isoIp });
    expect(q429.status).toBe(429);
    expect(q429.a.headers.get("cache-control")).toBe("no-store");
    expect(q429.a.headers.get("access-control-allow-origin")).toBe(WEBSITE);
    expect((await senden(KONTAKT, { herkunft: isoIp })).status).toBe(200);
    const kIso = kennung(new Request("http://127.0.0.1:3000/x", { headers: { "x-forwarded-for": isoIp } }), null);
    expect((await bremse("verifizieren", kIso, null, { nurHerkunft: true })).frei).toBe(true);
  });
});

describe("E-10 Kontakt: Prüfung der Eingaben", () => {
  it("Kontaktanfrage und Vorführung gehen an das Postfach, Antwort ohne Inhalt", async () => {
    const r1 = await senden(KONTAKT);
    expect(r1.status).toBe(200);
    expect(r1.daten).toEqual({
      ok: true,
      zustellung: "zugestellt",
      anliegen: "kontakt",
      quittung: expect.stringMatching(/^[0-9a-f]{32}$/),
      hinweis: K.HINWEIS_ERFOLG,
    });
    const r2 = await senden(VORFUEHRUNG);
    expect(r2.status).toBe(200);
    expect(r2.daten).toEqual({
      ok: true,
      zustellung: "zugestellt",
      anliegen: "vorfuehrung",
      quittung: expect.stringMatching(/^[0-9a-f]{32}$/),
      hinweis: K.HINWEIS_ERFOLG,
    });
    expect(r2.daten.quittung).not.toBe(r1.daten.quittung);
    expect(gesendet.map((g) => g.an)).toEqual([POSTFACH, POSTFACH]);
    expect(gesendet[0].betreff).toBe("Website: Kontaktanfrage von Rina Probe");
    expect(gesendet[1].betreff).toBe("Website: Produktvorführung für Wachdienst Probe");
    expect(gesendet[1].text).toContain("Telefon: +49 170 0000000");
    expect(gesendet[1].text).toContain("Standorte: 3");
    expect(gesendet[1].text).toContain("Terminwunsch: Dienstags vormittags");
    expect(gesendet[0].text).toContain("Antwortadresse: rina@example.org");
    expect(gesendet[0].opt?.replyTo).toBe("rina@example.org");
  });

  it("§9 Pflichtfelder: Name, E-Mail und Anliegen genügen für beide Arten; alles Weitere ist freiwillig", async () => {
    const knapp = { name: "Rina Probe", mail: "rina@example.org", nachricht: "Bitte um eine kurze Vorführung.", einwilligung: true };
    const v = K.pruefen({ ...knapp, anliegen: "vorfuehrung" });
    expect(v.ok).toBe(true);
    const mail = K.nachrichtBauen(v.daten);
    expect(mail.betreff).toBe("Website: Produktvorführung für Rina Probe");
    expect(mail.text).toContain("Bitte nach Abschluss des Vorgangs löschen");
    expect(mail.text).toContain("soweit keine Aufbewahrungspflicht besteht.");
    expect(mail.text).not.toContain("DATENSCHUTZ-ENTWURF");
    expect(mail.text).not.toContain("docs/legal/");
    expect(mail.text).not.toContain(".md"); // kollision-ok: Dateiendung .md darf in E-Mail-Fußzeile nicht erscheinen
    expect(K.pruefen({ ...knapp, anliegen: "kontakt" }).ok).toBe(true);
    /* je ein Pflichtfeld weg: genau dieses Feld wird gemeldet */
    for (const feld of ["name", "mail", "nachricht", "anliegen"]) {
      const roh = { ...knapp, anliegen: "kontakt" };
      delete roh[feld];
      expect(Object.keys(K.pruefen(roh).felder), feld).toEqual([feld]);
    }
  });

  it("fehlende oder falsche Felder: 400 mit Feldhinweisen, keine Mail", async () => {
    const r = await senden({ anliegen: "kontakt", name: "R", mail: "kein-at", nachricht: "kurz", einwilligung: false });
    expect(r.status).toBe(400);
    expect(Object.keys(r.daten.felder).sort()).toEqual(["einwilligung", "mail", "nachricht", "name"]);
    for (const t of Object.values(r.daten.felder)) expect(typeof t).toBe("string");
    /* Betreiberentscheidung 03.12. §9: Pflicht sind nur Name, E-Mail und Anliegen (Art und Beschreibung), auch bei der
       Vorführung. Der Betrieb ist freiwillig; ohne Beschreibung des Anliegens geht auch eine Vorführungsanfrage nicht. */
    const v = await senden({ ...VORFUEHRUNG, betrieb: "", nachricht: "", standorte: 0 });
    expect(Object.keys(v.daten.felder).sort()).toEqual(["nachricht", "standorte"]);
    const a = await senden({ ...KONTAKT, anliegen: "werbung" });
    expect(Object.keys(a.daten.felder)).toEqual(["anliegen"]);
    expect(gesendet).toHaveLength(0);
  });

  it("FC-WEB-08: alle 5 mailto-Anliegen (vorfuehrung, testzugang, angebot, av, support) werden akzeptiert", async () => {
    for (const [id, label, erwarteterBetreff] of [
      ["vorfuehrung", "Produktvorführung", "Website: Produktvorführung für Rina Probe"],
      ["testzugang", "Testzugang anfordern", "Website: Testzugang anfordern von Rina Probe"],
      ["angebot", "Angebot anfordern", "Website: Angebot anfordern von Rina Probe"],
      ["av", "AV-Unterlagen anfordern", "Website: AV-Unterlagen anfordern von Rina Probe"],
      ["support", "Support", "Website: Support von Rina Probe"],
    ]) {
      gesendet.length = 0;
      const r = await senden({ ...KONTAKT, anliegen: id });
      expect(r.status, id).toBe(200);
      expect(gesendet).toHaveLength(1);
      expect(gesendet[0].betreff, id).toBe(erwarteterBetreff);
      expect(gesendet[0].text, id).toContain(`Anliegen: ${label}`);
    }
  });

  it("Zeilenumbrüche und Steuerzeichen im Betreff sind unmöglich; Längen gedeckelt", async () => {
    expect(K.pruefen({ ...KONTAKT, name: "Rina\r\nBcc: x@example.org" }).felder.name).toBeTruthy();
    expect(K.pruefen({ ...KONTAKT, nachricht: "x".repeat(K.GRENZEN.nachricht + 1) }).felder.nachricht).toBeTruthy();
    expect(K.pruefen({ ...KONTAKT, tel: "<script>" }).felder.tel).toBeTruthy();
    expect(K.pruefen({ ...VORFUEHRUNG, branche: "Erfunden" }).felder.branche).toBeTruthy();
    expect(K.pruefen({ ...KONTAKT, name: 42 }).felder.name).toBeTruthy();
  });

  it("kaputter oder zu großer Rumpf: 400/413", async () => {
    expect((await anfrage(null, { roh: "{kaputt" })).status).toBe(400);
    expect((await anfrage(null, { roh: "[]" })).status).toBe(400);
    expect((await anfrage(null, { roh: JSON.stringify({ ...KONTAKT, nachricht: "x".repeat(20_000) }) })).status).toBe(413);
  });
});

describe("E-10 Kontakt: Missbrauchsschutz ohne Drittdienst", () => {
  it("Honigtopf gefüllt: dieselbe Erfolgsantwort, aber keine Mail", async () => {
    const r = await anfrage({ ...KONTAKT, marke: marke(), website: "https://spam.example" });
    expect(r.status).toBe(200);
    expect(r.daten).toEqual({ ok: true, hinweis: K.HINWEIS_ERFOLG });
    expect(gesendet).toHaveLength(0);
  });

  it("Zeitmarke: zu schnell, zu alt, gefälscht oder fehlend → still verworfen", async () => {
    for (const m of [marke(500), marke(K.MARKE_HOECHST_MS + 60_000), "123.abc", `${Date.now() - 10_000}.${"0".repeat(64)}`, undefined]) {
      const r = await anfrage({ ...KONTAKT, marke: m, website: "" });
      expect(r.status, String(m)).toBe(200);
      expect(r.daten).toEqual({ ok: true, hinweis: K.HINWEIS_ERFOLG });
    }
    expect(gesendet).toHaveLength(0);
  });

  it("GET /api/kontakt/marke gibt eine prüfbare Marke aus, die erst nach der Mindestzeit gilt", async () => {
    const r = await anfrage(null, { methode: "GET", pfad: "/api/kontakt/marke" });
    expect(r.status).toBe(200);
    expect(r.a.headers.get("cache-control")).toBe("no-store");
    expect(K.markePruefen(r.daten.marke, Date.now())).toBe("zu-schnell");
    expect(K.markePruefen(r.daten.marke, Date.now() + K.MARKE_MINDEST_MS + 10)).toBe("gut");
  });

  it("Bremse je Herkunft: nach der Grenze 429 mit CORS-Kopf, keine weitere Mail", async () => {
    const herkunft = "10.9.9.9";
    const grenze = (await import("../server/lib/schutz.mjs")).GRENZEN.kontakt.versuche;
    for (let i = 0; i < grenze; i++) expect((await senden(KONTAKT, { herkunft })).status).toBe(200);
    const r = await senden(KONTAKT, { herkunft });
    expect(r.status).toBe(429);
    expect(r.a.headers.get("access-control-allow-origin")).toBe(WEBSITE);
    expect(r.a.headers.get("retry-after")).toMatch(/^\d+$/);
    expect(gesendet).toHaveLength(grenze);
  });

  it("Versandfehler: 502 mit verständlichem Hinweis und Ausweichweg", async () => {
    versandErgebnis = { ok: false, klasse: "temporaer", fehler: "x" };
    const r = await senden(KONTAKT);
    expect(r.status).toBe(502);
    expect(r.daten.hinweis).toMatch(/nicht zugestellt/);
  });
});

/* Review W13 (2026-12-03): M-1 Gesamtgrenze, L-1 Marke einmalig, L-2 Schalter vor dem Rumpf. */
describe("E-10 Kontakt: Befunde W13", () => {
  it("M-1: Müllanfragen (Honigtopf, ohne Marke, falsche Eingabe) füllen die Gesamtgrenze nicht", async () => {
    const S = await import("../server/lib/schutz.mjs");
    const gesamt = S.WEITERE.kontakt.gesamt.versuche;
    for (let i = 0; i <= gesamt; i++) {
      const art = i % 3;
      const rumpf = art === 0 ? { ...KONTAKT, marke: marke(), website: "https://spam.example" }
        : art === 1 ? { ...KONTAKT, website: "" } : { ...KONTAKT, mail: "kaputt", marke: marke(), website: "" };
      await anfrage(rumpf);
    }
    const r = await senden(KONTAKT);
    expect(r.status).toBe(200);
    expect(gesendet).toHaveLength(1);
  });

  it("M-1: erschöpfte Gesamtgrenze → neutraler Hinweis mit info@, nicht „mehrere Anfragen“, keine Mail", async () => {
    const S = await import("../server/lib/schutz.mjs");
    const gesamt = S.WEITERE.kontakt.gesamt.versuche;
    for (let i = 0; i < gesamt; i++) expect((await senden(KONTAKT)).status).toBe(200);
    expect(gesendet).toHaveLength(gesamt);
    const r = await senden(KONTAKT);
    expect(r.status).toBe(503);
    expect(r.daten.hinweis).toMatch(/info@centric-dienstplanung\.de/);
    expect(r.daten.hinweis).not.toMatch(/mehrere Anfragen/);
    expect(r.a.headers.get("retry-after")).toMatch(/^\d+$/);
    expect(r.a.headers.get("access-control-allow-origin")).toBe(WEBSITE);
    expect(gesendet).toHaveLength(gesamt);
  });

  it("M-1: die Grenze je Herkunft zählt weiter jede Anfrage, auch verworfene", async () => {
    const herkunft = "10.9.8.7";
    const grenze = (await import("../server/lib/schutz.mjs")).GRENZEN.kontakt.versuche;
    for (let i = 0; i < grenze; i++) await anfrage({ ...KONTAKT, marke: marke(), website: "spam" }, { herkunft });
    expect((await senden(KONTAKT, { herkunft })).status).toBe(429);
    expect(gesendet).toHaveLength(0);
  });

  it("L-1: eine Marke trägt genau eine Mail; die zweite Anfrage mit ihr wird still verworfen", async () => {
    const m = marke();
    expect((await anfrage({ ...KONTAKT, marke: m, website: "" })).status).toBe(200);
    const r = await anfrage({ ...KONTAKT, marke: m, website: "" });
    expect(r.status).toBe(200);
    expect(r.daten).toEqual({ ok: true, hinweis: K.HINWEIS_ERFOLG });
    expect(gesendet).toHaveLength(1);
  });

  it("M-1 (Nachprüfung): parallele Wiederholung EINER Marke zählt global höchstens einmal", async () => {
    const S = await import("../server/lib/schutz.mjs");
    const gesamt = S.WEITERE.kontakt.gesamt.versuche;
    const m = marke();
    const antworten = await Promise.all(Array.from({ length: gesamt + 10 }, () => anfrage({ ...KONTAKT, marke: m, website: "" })));
    for (const r of antworten) expect(r.status).toBe(200);
    expect(gesendet).toHaveLength(1);
    const s = getStore({ name: "centric-takt", consistency: "strong" });
    const { blobs } = await s.list({ prefix: "v:kontakt:gesamt:" });
    expect(blobs.length).toBe(1);
    expect((await senden(KONTAKT)).status).toBe(200);
    expect(gesendet).toHaveLength(2);
  });

  it("M-1 (Nachprüfung): erschöpfte Gesamtgrenze gibt die Marke wieder frei", async () => {
    const S = await import("../server/lib/schutz.mjs");
    const gesamt = S.WEITERE.kontakt.gesamt.versuche;
    for (let i = 0; i < gesamt; i++) await senden(KONTAKT);
    const m = marke();
    expect((await anfrage({ ...KONTAKT, marke: m, website: "" })).status).toBe(503);
    expect(K.markePruefen(m)).toBe("gut");
  });

  it("L-1: zwei Marken aus derselben Millisekunde sind verschieden", () => {
    const t = Date.now() - 10_000;
    expect(K.markeAusstellen(t)).not.toBe(K.markeAusstellen(t));
  });

  it("L-1: ein Versandfehler verbraucht die Marke nicht (die Person darf erneut senden)", async () => {
    const m = marke();
    versandErgebnis = { ok: false, klasse: "temporaer" };
    expect((await anfrage({ ...KONTAKT, marke: m, website: "" })).status).toBe(502);
    versandErgebnis = { ok: true, id: "pruef-2" };
    expect((await anfrage({ ...KONTAKT, marke: m, website: "" })).status).toBe(200);
    expect(gesendet).toHaveLength(2);
  });

  it("L-1: der Einmalvermerk räumt abgelaufene Marken", () => {
    const jetzt = Date.now();
    const alt = K.markeAusstellen(jetzt - K.MARKE_HOECHST_MS + 1000);
    expect(K.markeEinloesen(alt, jetzt)).toBe(true);
    expect(K.markeEinloesen(alt, jetzt)).toBe(false);
    const vorher = K.markenVermerke();
    K.markeEinloesen(K.markeAusstellen(jetzt), jetzt + 5000);
    expect(K.markenVermerke()).toBe(vorher);
  });

  it("L-2: config.aktiv ist der Schalter (404 im Server, bevor der Rumpf gelesen wird)", async () => {
    const F = await import("../server/funktionen/kontakt.mjs");
    expect(F.config.aktiv).toBe(F.kontaktFormularAn);
    process.env.CENTRIC_KONTAKTFORMULAR = "1";
    expect(F.config.aktiv()).toBe(false);
    process.env.CENTRIC_KONTAKTFORMULAR = "true";
    expect(F.config.aktiv()).toBe(true);
  });
});

describe("E-10 Kontakt: Datensparsamkeit", () => {
  it("nichts mit Inhalt auf der Platte: nur Protokollzeilen ohne Name, Adresse, Text", async () => {
    await senden({ ...VORFUEHRUNG, name: "Unverwechselbar Namensprobe", mail: "spurprobe@example.org", termin: "Spurtext-Termin" });
    const dateien = [];
    const gehe = async (d) => { for (const e of await readdir(d, { withFileTypes: true })) {
      const p = path.join(d, e.name); if (e.isDirectory()) await gehe(p); else dateien.push(p); } };
    await gehe(wurzel);
    let protokoll = 0;
    for (const p of dateien) {
      const t = await readFile(p, "utf8").catch(() => "");
      expect(t, p).not.toMatch(/Unverwechselbar|spurprobe|Spurtext|Wachdienst Probe|170 0000000/);
      if (t.includes('"art":"kontakt"') && t.includes('"ausgang":"zugestellt"')) protokoll++;
    }
    expect(protokoll).toBeGreaterThanOrEqual(1);
  });

  it("der Mailtext nennt Herkunft und Löschregel, aber keine Kennung der Herkunft", async () => {
    await senden(KONTAKT);
    expect(gesendet[0].text).toMatch(/Kontaktformular der Website/);
    expect(gesendet[0].text).not.toMatch(/10\.7\./);
  });
});

describe("E-10 Kontakt: Einmal-Quittung nur bei echter Annahme", () => {
  it("echte Zustellung erzeugt eindeutige 32-Hex-quittung, anliegen und zustellung", async () => {
    const r1 = await senden(KONTAKT);
    const r2 = await senden({ ...KONTAKT, anliegen: "angebot" });
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r1.daten.quittung).toMatch(/^[0-9a-f]{32}$/);
    expect(r2.daten.quittung).toMatch(/^[0-9a-f]{32}$/);
    expect(r1.daten.quittung).not.toBe(r2.daten.quittung);
    expect(r1.daten.zustellung).toBe("zugestellt");
    expect(r1.daten.anliegen).toBe("kontakt");
    expect(r2.daten.zustellung).toBe("zugestellt");
    expect(r2.daten.anliegen).toBe("angebot");
  });

  it("echte Ablage (ohne Postfach) erzeugt eindeutige 32-Hex-quittung, anliegen und zustellung", async () => {
    delete process.env.CENTRIC_KONTAKT_POSTFACH;
    const r1 = await senden(KONTAKT);
    const r2 = await senden(VORFUEHRUNG);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r1.daten.quittung).toMatch(/^[0-9a-f]{32}$/);
    expect(r2.daten.quittung).toMatch(/^[0-9a-f]{32}$/);
    expect(r1.daten.quittung).not.toBe(r2.daten.quittung);
    expect(r1.daten.zustellung).toBe("gespeichert");
    expect(r1.daten.anliegen).toBe("kontakt");
    expect(r2.daten.zustellung).toBe("gespeichert");
    expect(r2.daten.anliegen).toBe("vorfuehrung");
  });

  it("Honigtopf, ungültige/verbrauchte Marke und Fehler (400/429/502/503) liefern niemals eine quittung", async () => {
    const honig = await anfrage({ ...KONTAKT, marke: marke(), website: "https://spam.example" });
    expect(honig.status).toBe(200);
    expect(honig.daten).toEqual({ ok: true, hinweis: K.HINWEIS_ERFOLG });

    const ungueltig = await anfrage({ ...KONTAKT, marke: "123.abc", website: "" });
    expect(ungueltig.status).toBe(200);
    expect(ungueltig.daten).toEqual({ ok: true, hinweis: K.HINWEIS_ERFOLG });

    const m = marke();
    const erst = await anfrage({ ...KONTAKT, marke: m, website: "" });
    const replay = await anfrage({ ...KONTAKT, marke: m, website: "" });
    expect(erst.daten.quittung).toMatch(/^[0-9a-f]{32}$/);
    expect(replay.status).toBe(200);
    expect(replay.daten).toEqual({ ok: true, hinweis: K.HINWEIS_ERFOLG });

    const fehler400 = await senden({ ...KONTAKT, mail: "kein-at" });
    expect(fehler400.status).toBe(400);
    expect(fehler400.daten).not.toHaveProperty("quittung");

    const herkunft = "10.9.10.10";
    const S = await import("../server/lib/schutz.mjs");
    for (let i = 0; i < S.GRENZEN.kontakt.versuche; i++) expect((await senden(KONTAKT, { herkunft })).status).toBe(200);
    const fehler429 = await senden(KONTAKT, { herkunft });
    expect(fehler429.status).toBe(429);
    expect(fehler429.daten).not.toHaveProperty("quittung");

    versandErgebnis = { ok: false, klasse: "temporaer" };
    const fehler502 = await senden(KONTAKT);
    expect(fehler502.status).toBe(502);
    expect(fehler502.daten).not.toHaveProperty("quittung");
    versandErgebnis = { ok: true, id: "pruef-1" };

    const s = getStore({ name: "centric-takt", consistency: "strong" });
    for (const b of (await s.list({})).blobs) await s.delete(b.key).catch(() => {});
    for (let i = 0; i < S.WEITERE.kontakt.gesamt.versuche; i++) expect((await senden(KONTAKT)).status).toBe(200);
    const fehler503 = await senden(KONTAKT);
    expect(fehler503.status).toBe(503);
    expect(fehler503.daten).not.toHaveProperty("quittung");
  });

  it("setzt Idempotenzschlüssel bei interner Kontaktmail und gibt Einmal-Marke bei unsicher: true nicht wieder frei", async () => {
    gesendet.length = 0;
    versandErgebnis = { ok: false, klasse: "temporaer", unsicher: true };
    const m = marke();
    const erst = await anfrage({ ...KONTAKT, marke: m, website: "" });
    expect(erst.status).toBe(502);
    expect(erst.daten).not.toHaveProperty("quittung");
    expect(gesendet).toHaveLength(1);
    expect(gesendet[0].opt?.idempotenz).toMatch(/^intern-kontakt-ack-[0-9a-f]{24}$/);

    // Dieselbe Marke darf nach unsicherem Ausgang nicht erneut versenden (still verworfen, keine Quittung, keine Doppelmail)
    versandErgebnis = { ok: true, id: "pruef-ok" };
    const zweit = await anfrage({ ...KONTAKT, marke: m, website: "" });
    expect(zweit.status).toBe(200);
    expect(zweit.daten).toEqual({ ok: true, hinweis: K.HINWEIS_ERFOLG });
    expect(zweit.daten).not.toHaveProperty("quittung");
    expect(gesendet).toHaveLength(1);
  });
});
