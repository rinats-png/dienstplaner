/* ==========================================================================
   W29-MAIN-Z5-COPY:
   1. src/main.jsx (BRANCHEN): dynamischer Status anhand paketBuchbar
      - Zustand 5 (pflege, industrie): „– als Branchenpaket zubuchbar (im Selbststart nicht automatisch gebucht)“
      - Zustand 3 (sicherheit, klinik): „im Pilot nach Freischaltung durch den Betreiber“
      - sonstige unverändert; SELBSTSTART_BUCHT_PAKET bleibt false
   2. server/lib/einladung-stapel.mjs:
      - Bug 1: aktion === "wiederholen" aktualisiert e.sitzung (analog zu "fortsetzen"),
        damit nach Ausscheiden der Erstleitung kein fälschlicher Halt an "leitung-weg" entsteht
      - Bug 2: In Test-/Demoräumen mit CENTRIC_TESTRAUM_MAIL=ja wird die testraum-grenze
        VOR einladungAusstellen geprüft, damit bei erschöpfter Quote keine verwaiste Einladung entsteht
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PAKET_FREIGABEN, SELBSTSTART_BUCHT_PAKET, paketZustand, paketBuchbar } from "../server/lib/paketstand.mjs";

vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });

const quelle = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const WIRT = "127.0.0.1:3000";
const T0 = Date.parse("2026-12-19T10:00:00Z");

describe("1. src/main.jsx: BRANCHEN folgt dynamisch paketBuchbar (Z5 vs Z3)", () => {
  const main = quelle("../src/main.jsx");

  it("importiert paketBuchbar aus ./stufen.js und ergänzt den Hinweis dynamisch ohne neue Stil-Literale", () => {
    expect(main).toMatch(/import \{[^}]*\bpaketBuchbar\b[^}]*\} from "\.\/stufen\.js";/);
    const start = main.indexOf("const paketHinweis =");
    const ende = main.indexOf("const ROLLENNAMEN =", start);
    expect(start).toBeGreaterThan(-1);
    expect(ende).toBeGreaterThan(start);
    const block = main.slice(start, ende);

    expect(block).toMatch(/const paketHinweis = \(id\) => \(paketBuchbar\(id\)/);
    expect(block).toContain("– als Branchenpaket zubuchbar (im Selbststart nicht automatisch gebucht)");
    expect(block).toContain("im Pilot nach Freischaltung durch den Betreiber");
    expect(block).toMatch(/\.map\(\(\[id, titel, text\]\) => \[id, titel, id === "sonstige" \? text : `\$\{text\} \$\{paketHinweis\(id\)\}`\]\);/);

    /* 0 neue Inline-Stile / Farb- / Form- / Shadow- / Transition-Literale im Block. */
    expect(block).not.toMatch(/style=|#[0-9a-fA-F]{3,8}\b|rgba?\(|borderRadius|boxShadow|transition/);

    /* Alle fünf Einträge als reine Tupel erhalten (sonstige ohne Zusatz). */
    const zeilen = block.split("\n").filter((z) => /^\s*\["(sicherheit|pflege|klinik|industrie|sonstige)", "/.test(z));
    expect(zeilen).toHaveLength(5);
    expect(zeilen.find((z) => /"sonstige"/.test(z))).toContain("Die Grundfunktionen ohne Branchenzusatz");
  });

  it("ergibt für den heutigen Stand (pflege/industrie Z5, sicherheit/klinik Z3) die ehrlichen Texte", () => {
    expect(SELBSTSTART_BUCHT_PAKET).toBe(false);
    expect(Object.keys(PAKET_FREIGABEN).sort()).toEqual(["industrie", "pflege"]);

    const paketHinweis = (id) => (paketBuchbar(id)
      ? "– als Branchenpaket zubuchbar (im Selbststart nicht automatisch gebucht)"
      : "im Pilot nach Freischaltung durch den Betreiber");

    for (const id of ["pflege", "industrie"]) {
      expect(paketZustand(id), id).toBe(5);
      expect(paketBuchbar(id), id).toBe(true);
      expect(paketHinweis(id), id).toBe("– als Branchenpaket zubuchbar (im Selbststart nicht automatisch gebucht)");
    }
    for (const id of ["sicherheit", "klinik"]) {
      expect(paketZustand(id), id).toBe(3);
      expect(paketBuchbar(id), id).toBe(false);
      expect(paketHinweis(id), id).toBe("im Pilot nach Freischaltung durch den Betreiber");
    }
  });
});

describe("2. server/lib/einladung-stapel.mjs: wiederholen (sitzung) und testraum-grenze (vor Ausstellen)", () => {
  let wurzel, getStore, laden, B, ES, MB, EINL, schutz, V, ZR, K, ablageSchluessel, daten, stapelHandler;
  const envBackup = {};
  const ENV_KEYS = [
    "CENTRIC_DATEN", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", "CENTRIC_BASIS",
    "CENTRIC_EINLADUNG_STAPEL", "CENTRIC_TESTRAUM_MAIL",
    "CENTRIC_TESTRAUM_MAIL_TAG_MAX", "CENTRIC_TESTRAUM_MAIL_GESAMT_MAX",
  ];
  let nr = 0;

  const anfrage = async (handler, pfad, { rumpf, token } = {}) => {
    nr += 1;
    const kopf = {
      host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json",
      "x-forwarded-for": `10.29.${Math.floor(nr / 250)}.${(nr % 250) + 1}`,
    };
    if (token) kopf.authorization = `Bearer ${token}`;
    const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: "POST", headers: kopf, body: JSON.stringify(rumpf || {}) }), {});
    const text = await a.text();
    let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
    return { status: a.status, roh: text, ...d };
  };

  const person = (id, rolle, extra = {}) => ({
    id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
    status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra,
  });

  async function raumAnlegen(raum, mandantId, personen) {
    const store = laden();
    await B.bestandSchreiben(store, raum, {
      version: 9, stand: 1, session: null,
      mandanten: [{
        id: mandantId, name: `Betrieb ${raum}`, status: "aktiv", tarif: "pro",
        einheiten: [{ id: "e1" }], standorte: [], dienstarten: [{ id: "F", name: "F" }],
        personen, abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [],
      }],
    }, { durch: "Pruefung" });
    for (const p of personen) {
      const an = MB.personAdresse(p);
      if (an) {
        await store.setJSON(MB.bestaetigtSchluessel(raum, mandantId, p.id), { adresse: MB.adressWert(an), am: new Date().toISOString() });
      }
    }
  }

  async function anmeldenAls(code, raum, mandantId, personId, rolle = "leitung") {
    await K.kontoSchreiben(laden(), ablageSchluessel(code), {
      name: `Test ${personId}`, bestand: raum, rolle, person: personId,
      betrieb: 0, mandantId, demo: false, angelegt: "2026-01-01T00:00:00.000Z",
    });
    const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
    expect(a.token, a.roh).toBeTruthy();
    return a.token;
  }

  beforeAll(async () => {
    for (const k of ENV_KEYS) envBackup[k] = process.env[k];
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w29-stapel-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-w29-main-z5-einladung-0123456789";
    process.env.CENTRIC_BASIS = "https://app.example.invalid";
    process.env.CENTRIC_EINLADUNG_STAPEL = "true";

    ({ getStore } = await import("../server/lib/ablage.mjs"));
    laden = () => getStore({ name: "centric", consistency: "strong" });
    B = await import("../server/lib/bestand.mjs");
    ES = await import("../server/lib/einladung-stapel.mjs");
    MB = await import("../server/lib/mailbestaetigung.mjs");
    EINL = await import("../server/lib/einladungen.mjs");
    schutz = await import("../server/lib/schutz.mjs");
    V = await import("../server/lib/versand.mjs");
    ZR = await import("../server/lib/zustellregeln.mjs");
    K = await import("../server/lib/konten.mjs");
    ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
    daten = (await import("../server/funktionen/daten.mjs")).default;
    stapelHandler = (await import("../server/funktionen/einladung-stapel.mjs")).default;

    for (const art of Object.keys(schutz.GRENZEN)) {
      if (art === "einladung" || art === "einladung-nachweis") continue;
      schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    }
  });

  afterAll(async () => {
    vi.useRealTimers();
    ES.stapelMailWeg();
    for (const [k, v] of Object.entries(envBackup)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
    await rm(wurzel, { recursive: true, force: true });
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    ES._tokenLeeren();
    V.kontingentCacheLeeren();
    delete process.env.CENTRIC_TESTRAUM_MAIL;
    delete process.env.CENTRIC_TESTRAUM_MAIL_TAG_MAX;
    delete process.env.CENTRIC_TESTRAUM_MAIL_GESAMT_MAX;
  });

  it("wiederholen übernimmt e.sitzung der wiederholenden Leitung, sodass nach Ausscheiden der Erstleitung kein leitung-weg-Halt eintritt", async () => {
    const raum = "w29-wiederholen";
    const mid = "m-w29-w";
    const gesendet = [];
    ES.stapelMailWeg(async (an) => { gesendet.push(an); return { ok: true }; }, () => true);

    await raumAnlegen(raum, mid, [
      person("l1", "leitung"),
      person("l2", "leitung"),
      person("p1", "mitarbeiter"), // anfangs ohne Adresse → Fehler „keine-adresse“
    ]);

    const t1 = await anmeldenAls("W29L-1111-0001", raum, mid, "l1");
    const t2 = await anmeldenAls("W29L-2222-0002", raum, mid, "l2");

    const start = await anfrage(stapelHandler, "/api/einladung/stapel", {
      token: t1,
      rumpf: { aktion: "start", bestaetigung: { zugangscode: "W29L-1111-0001" }, personIds: ["p1"] },
    });
    expect(start.ok, start.roh).toBe(true);

    const store = laden();
    const schluessel = ES.stapelSchluessel(raum, mid);
    const nachStart = await store.get(schluessel, { type: "json" });
    expect(nachStart.sitzung.person).toBe("l1");
    expect(nachStart.posten[0]).toMatchObject({ person: "p1", stand: "fehler", grund: "keine-adresse" });

    /* Erstleitung l1 scheidet aus; p1 bekommt eine bestätigte Adresse. */
    const g = await B.bestandLesen(store, raum);
    const neu = structuredClone(g.bestand);
    neu.mandanten[0].personen = neu.mandanten[0].personen.map((p) => {
      if (p.id === "l1") return { ...p, status: "ausgetreten" };
      if (p.id === "p1") return { ...p, email: "p1@example.invalid" };
      return p;
    });
    await B.bestandSchreiben(store, raum, neu, { durch: "Pruefung" });
    await store.setJSON(MB.bestaetigtSchluessel(raum, mid, "p1"), {
      adresse: MB.adressWert("p1@example.invalid"), am: new Date().toISOString(),
    });

    /* Erst ohne Fehler nichts tun: negativer Pfad bleibt unverändert. */
    const stNoop = await anfrage(stapelHandler, "/api/einladung/stapel", {
      token: t2, rumpf: { aktion: "wiederholen" },
    });
    expect(stNoop).toMatchObject({ ok: true, geaendert: 1 });

    /* e.sitzung muss jetzt auf l2 stehen! */
    const nachWiederholen = await store.get(schluessel, { type: "json" });
    expect(nachWiederholen.sitzung.person).toBe("l2");
    expect(nachWiederholen.status).toBe("laeuft");

    /* Lauf darf NICHT an leitung-weg hängen bleiben und stellt die Mail zu. */
    await ES.stapelLauf(store, { mail: async (an) => { gesendet.push(an); return { ok: true }; } });
    const nachLauf = await store.get(schluessel, { type: "json" });
    expect(nachLauf.status).toBe("fertig");
    expect(nachLauf.anhaltGrund).toBeUndefined();
    expect(nachLauf.posten[0]).toMatchObject({ person: "p1", stand: "gesendet" });
    expect(gesendet).toEqual(["p1@example.invalid"]);

    /* Wiederholen ohne verbleibende Fehler ändert nichts. */
    const nochmal = await anfrage(stapelHandler, "/api/einladung/stapel", {
      token: t2, rumpf: { aktion: "wiederholen" },
    });
    expect(nochmal).toMatchObject({ ok: true, geaendert: 0 });
  });

  it("Testraum mit CENTRIC_TESTRAUM_MAIL=ja: erschöpfte Raum-Quote stoppt VOR einladungAusstellen (keine verwaiste Einladung)", async () => {
    const raum = "t-w29-quote-raum";
    const mid = "m-w29-qr";
    process.env.CENTRIC_TESTRAUM_MAIL = "ja";
    process.env.CENTRIC_TESTRAUM_MAIL_TAG_MAX = "1";
    process.env.CENTRIC_TESTRAUM_MAIL_GESAMT_MAX = "10";
    const gesendet = [];
    ES.stapelMailWeg(async (an) => { gesendet.push(an); return { ok: true }; }, () => true);

    await raumAnlegen(raum, mid, [
      person("l1", "leitung"),
      person("p1", "mitarbeiter", { email: "p1@example.invalid" }),
    ]);

    const t1 = await anmeldenAls("W29Q-1111-0001", raum, mid, "l1");
    const store = laden();
    const tag = ZR.kontingentTag(Date.now());
    /* Raum-Quote bereits ausgeschöpft (1/1). */
    await store.setJSON(`zustellquote:${raum}:raum:${tag}:mail:testraum:1`, { k: 1 });

    const start = await anfrage(stapelHandler, "/api/einladung/stapel", {
      token: t1,
      rumpf: { aktion: "start", bestaetigung: { zugangscode: "W29Q-1111-0001" }, personIds: ["p1"] },
    });
    expect(start.ok, start.roh).toBe(true);

    const vorVorschau = await schutz.bremseVorschau("einladung", schutz.kennung(null, { bestand: raum }), { reserve: ES.RESERVE });
    await ES.stapelLauf(store, { mail: async (an) => { gesendet.push(an); return { ok: true }; } });
    const nachVorschau = await schutz.bremseVorschau("einladung", schutz.kennung(null, { bestand: raum }), { reserve: ES.RESERVE });

    const eintrag = await store.get(ES.stapelSchluessel(raum, mid), { type: "json" });
    expect(eintrag.status).toBe("fertig");
    expect(eintrag.posten[0]).toMatchObject({ person: "p1", stand: "fehler", grund: "testraum-grenze" });
    /* Keine Mail, keine verwaiste Einladung, kein Verbrauch der Einladungsbremse! */
    expect(gesendet).toEqual([]);
    expect(await EINL.personenMitOffenerEinladung(store, { raum, mandantId: mid, personen: ["p1"] })).toEqual([]);
    expect(nachVorschau.uebrig).toBe(vorVorschau.uebrig);
  });

  it("Testraum mit CENTRIC_TESTRAUM_MAIL=ja: erschöpfte Gesamt-Quote stoppt VOR einladungAusstellen und gibt Raumplatz frei", async () => {
    const raum = "t-w29-quote-gesamt";
    const mid = "m-w29-qg";
    process.env.CENTRIC_TESTRAUM_MAIL = "ja";
    process.env.CENTRIC_TESTRAUM_MAIL_TAG_MAX = "5";
    process.env.CENTRIC_TESTRAUM_MAIL_GESAMT_MAX = "1";
    const gesendet = [];
    ES.stapelMailWeg(async (an) => { gesendet.push(an); return { ok: true }; }, () => true);

    await raumAnlegen(raum, mid, [
      person("l1", "leitung"),
      person("p1", "mitarbeiter", { email: "p1@example.invalid" }),
    ]);

    const t1 = await anmeldenAls("W29G-1111-0001", raum, mid, "l1");
    const store = laden();
    const tag = ZR.kontingentTag(Date.now());
    /* Gesamt-Quote bereits ausgeschöpft (1/1), Raum-Quote noch frei (0/5). */
    await store.setJSON(`zustellquote:_testraeume:alle:${tag}:mail:testraum:1`, { k: 1 });

    const start = await anfrage(stapelHandler, "/api/einladung/stapel", {
      token: t1,
      rumpf: { aktion: "start", bestaetigung: { zugangscode: "W29G-1111-0001" }, personIds: ["p1"] },
    });
    expect(start.ok, start.roh).toBe(true);

    await ES.stapelLauf(store, { mail: async (an) => { gesendet.push(an); return { ok: true }; } });

    const eintrag = await store.get(ES.stapelSchluessel(raum, mid), { type: "json" });
    expect(eintrag.status).toBe("fertig");
    expect(eintrag.posten[0]).toMatchObject({ person: "p1", stand: "fehler", grund: "testraum-grenze" });
    expect(gesendet).toEqual([]);
    expect(await EINL.personenMitOffenerEinladung(store, { raum, mandantId: mid, personen: ["p1"] })).toEqual([]);
    /* Raumplatz wurde wieder gelöscht. */
    const raumReste = (await store.list({ prefix: `zustellquote:${raum}:raum:${tag}:mail:testraum:` })).blobs;
    expect(raumReste).toEqual([]);
  });

  it("Testraum mit CENTRIC_TESTRAUM_MAIL=ja: bei freier Quote wird Einladung ausgestellt und Mail gesendet", async () => {
    const raum = "t-w29-quote-frei";
    const mid = "m-w29-qf";
    process.env.CENTRIC_TESTRAUM_MAIL = "ja";
    process.env.CENTRIC_TESTRAUM_MAIL_TAG_MAX = "2";
    process.env.CENTRIC_TESTRAUM_MAIL_GESAMT_MAX = "10";
    const gesendet = [];
    ES.stapelMailWeg(async (an) => { gesendet.push(an); return { ok: true }; }, () => true);

    await raumAnlegen(raum, mid, [
      person("l1", "leitung"),
      person("p1", "mitarbeiter", { email: "p1@example.invalid" }),
    ]);

    const t1 = await anmeldenAls("W29F-1111-0001", raum, mid, "l1");
    const store = laden();

    const start = await anfrage(stapelHandler, "/api/einladung/stapel", {
      token: t1,
      rumpf: { aktion: "start", bestaetigung: { zugangscode: "W29F-1111-0001" }, personIds: ["p1"] },
    });
    expect(start.ok, start.roh).toBe(true);

    await ES.stapelLauf(store, { mail: async (an) => { gesendet.push(an); return { ok: true }; } });

    const eintrag = await store.get(ES.stapelSchluessel(raum, mid), { type: "json" });
    expect(eintrag.status).toBe("fertig");
    expect(eintrag.posten[0]).toMatchObject({ person: "p1", stand: "gesendet" });
    expect(gesendet).toEqual(["p1@example.invalid"]);
    expect(await EINL.personenMitOffenerEinladung(store, { raum, mandantId: mid, personen: ["p1"] })).toEqual(["p1"]);
  });
});
