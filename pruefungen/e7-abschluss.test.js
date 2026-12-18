/* ==========================================================================
   Betreiberentscheidung 2026-12-03 (ENTSCHEIDUNG-ABSCHLUSS-2026-12-03.md, Abschnitt 1) — Nachweis über /api/anmelden.

     G-1  Je Zugang höchstens drei Eröffnungen je Stunde. Auch erfolgreiche zählen, ein Rückzug entlastet nicht. Die
          Sperre steigt bis 24 h. Fällt der Zähler aus, wird kein Fall eröffnet (fail-closed).
     G-2  Je Herkunft drei Eröffnungen je Stunde, auch nach einem Rückzug.
     G-3  Ist der Träger nicht über einen bestätigten Weg benachrichtigt (zugestellt, nicht nur ein Kanal bekannt;
          Trockenlauf und SMTP-Fehler zählen nicht), verlangt die Freigabe „persönlich“ oder „Rückruf“. „Schriftlich“
          allein wird abgewiesen (4xx). Protokolliert wird die Prüfart, ohne Personendaten (kein Aktenzeichen).
     E7-1 Abgelöste und widerrufene Faktoren und Wiederherstellungscodes leben nach einem Rücksprung der Ablage nicht
          wieder auf (Ablösebuch im Konto-Widerrufbuch unter CENTRIC_ZUSTAND). Der Ablauf des Betreibers lautet:
          einrichten → sichern → ersetzen und widerrufen → alte Sicherung in einer isolierten Ablage zurückspielen →
          alter Faktor abgelehnt → der sichere Weg (Verlustfall) funktioniert. Fehlt das Buch: kein Zugang (503).
   Alle Daten synthetisch. Der Schalter wird nur in diesem Prozess gesetzt.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { mkdtemp, rm, cp, rename, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { abloesebuchWirksam } from "./hilfen/abloesebuch-wirksam.mjs";

const { stoerung } = vi.hoisted(() => ({ stoerung: { wirft: null, bremseFehler: null } }));
/* L-1 (W14): Die Bremse meldet einen Zählerfehler, lässt aber durch ({frei: true, fehler}) — der Verlustweg muss dann
   selbst fail-closed sein (503), nicht die Bremse für ihn. */
vi.mock("../server/lib/schutz.mjs", async (original) => {
  const m = await original();
  return { ...m, bremse: async (art, ...rest) => (stoerung.bremseFehler === art
    ? { frei: true, fehler: "zaehler-gestoert" } : m.bremse(art, ...rest)) };
});
vi.mock("../server/lib/ablage.mjs", async (original) => {
  const echt = await original();
  return {
    ...echt,
    getStore: (angabe) => {
      const s = echt.getStore(angabe);
      const ablage = typeof angabe === "string" ? angabe : angabe && angabe.name;
      return new Proxy(s, {
        get(ziel, name) {
          const wert = ziel[name];
          if (typeof wert !== "function") return wert;
          return (...args) => {
            const key = typeof args[0] === "string" ? args[0]
              : args[0] && args[0].prefix !== undefined ? args[0].prefix : "";
            if (stoerung.wirft && stoerung.wirft(String(name), key, ablage)) {
              const e = new Error(`EIO: gestört (${String(name)} ${key})`);
              /** @type {any} */ (e).code = "EIO";
              return Promise.reject(e);
            }
            return wert.apply(ziel, args);
          };
        },
      });
    },
  };
});
vi.mock("../server/lib/post.mjs", async (original) => {
  const m = await original();
  return { ...m, sendeMail: (...a) => globalThis.__e7aPost("mail", ...a) };
});
vi.mock("../server/lib/webpush.mjs", async (original) => {
  const m = await original();
  return { ...m, sendePush: (...a) => globalThis.__e7aPost("push", ...a) };
});

const WIRT = "127.0.0.1:3000";
const T0 = Date.UTC(2026, 11, 3, 9, 0, 15);
const RAUM = "e7-abschluss";
const PFEFFER = "pfeffer-e7-abschluss-0123456789abcdef";

let wurzel, laden, daten, A, KB, ZR, SCHUTZ, ZF, KW, K;
let nr = 0;
let jetzt = T0;
const uhr = (ms) => { jetzt = ms; vi.setSystemTime(ms); };
const weiter = (s = 30) => uhr(jetzt + s * 1000);
const totp = (b32, d = 0) => hotp(base32Dekodieren(b32), schrittZu(jetzt) + d);
let post = [];
let postVerhalten = "trocken";
let GRENZEN_VORHER;

const anfrage = async (rumpf, ip) => {
  nr += 1;
  const a = await daten(new Request(`http://${WIRT}/api/anmelden`, { method: "POST",
    headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json",
      "x-forwarded-for": ip || `10.74.${Math.floor(nr / 250) % 250}.${nr % 250}` },
    body: JSON.stringify(rumpf) }), {});
  const roh = await a.text();
  let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: a.status, roh, ...d };
};

const person = (id, rolle, einheitId = "e1") => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: "ALLE",
  status: "aktiv", geburtstag: "1980-01-01", personalnummer: `PN-${id}`,
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId }] });
const mandant = (id, personen) => ({ id, name: `Haus ${id}`, status: "aktiv",
  einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }, { id: "e2", name: "WB 2", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }], qualifikationen: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6 }, personen,
  abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], nachrichten: [], bestaetigungen: [] });

const Z = {};
const F = {};
const WH = {};

async function einrichten(name) {
  const b = await anfrage({ zugangscode: Z[name].code, zweifaktorAktion: "beginnen" });
  expect(b.status, b.roh).toBe(200);
  const f = await anfrage({ zugangscode: Z[name].code, zweifaktorAktion: "bestaetigen", zweifaktor: totp(b.geheimnis) });
  expect(f.status, f.roh).toBe(200);
  F[name] = b.geheimnis;
  WH[name] = f.wiederherstellung;
}

async function spur() {
  const texte = [];
  const gehe = async (d) => { for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
    const q = path.join(d, e.name); if (e.isDirectory()) await gehe(q); else if (/centric-spur/.test(q)) texte.push(await readFile(q, "utf8")); } };
  await gehe(wurzel);
  return texte.join("\n");
}

const melden = (n, ip) => anfrage({ zugangscode: Z[n].code, zweifaktorAktion: "verlust-melden" }, ip);
const zurueck = (n, ip) => anfrage({ zugangscode: Z[n].code, zweifaktorAktion: "verlust-zurueckziehen" }, ip);
const freigeben = (n, fall, verfahren, extra = {}) => {
  weiter(30);
  return anfrage({ zugangscode: Z[n].code, zweifaktorAktion: "verlust-freigeben", zweifaktor: totp(F[n]), fall,
    verfahren, personalnummer: "PN-p1", ...extra });
};
const anmelden = (n, zweifaktor) => anfrage({ zugangscode: Z[n].code, zweifaktor });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  uhr(T0);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-e7a-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = `${wurzel}-zustand`;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
  process.env.CENTRIC_KONTOWIEDERHERSTELLUNG = "1";
  globalThis.__e7aPost = async (kanal, an, titel, text) => {
    post.push({ kanal, an, titel, text });
    if (postVerhalten === "fehler") return { ok: false, fehler: "smtp" };
    if (postVerhalten === "zugestellt") return { ok: true };
    return { ok: true, trocken: true };
  };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  SCHUTZ = await import("../server/lib/schutz.mjs");
  GRENZEN_VORHER = structuredClone(SCHUTZ.GRENZEN);
  for (const art of Object.keys(SCHUTZ.GRENZEN)) SCHUTZ.GRENZEN[art] = { ...SCHUTZ.GRENZEN[art], versuche: 100000 };
  SCHUTZ.WEITERE.anmelden = { ziel: { versuche: 100000, fenster: 300 }, gesamt: { versuche: 100000, fenster: 300 } };
  SCHUTZ.NOTGRENZEN.anmelden = { versuche: 100000, fenster: 300, gesamt: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  const B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  const CODES = await import("../server/lib/codes.mjs");
  A = await import("../server/lib/accounts.mjs");
  KB = await import("../server/lib/kontowiderrufbuch.mjs");
  ZR = await import("../server/lib/passwortzuruecksetzen.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  KW = await import("../server/lib/kontowiederherstellung.mjs");
  /* E7-1: In Entwicklung und Prüfung ist das Ablösebuch (wie die Schlüsselepoche) nur auf Wunsch gebunden — hier
     gebunden wie im Betrieb. Dass die Vorgabe außerhalb von development/test bindet, prüft ein eigener Fall unten. */
  ZF.abloesebuchQuelle(ZF.ABLOESEBUCH_VORGABE);

  await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [
    mandant("m1", [person("p1", "leitung"), person("q1", "leitung"), person("q2", "leitung", "e2"), person("q3", "leitung"),
      person("q4", "leitung")]) ] }, { durch: "E7A" });
  let i = 0;
  for (const [n, p] of [["P1", "p1"], ["Q1", "q1"], ["Q2", "q2"], ["Q3", "q3"], ["Q4", "q4"]]) {
    Z[n] = { code: `E7AB-${n.padEnd(4, "X")}-${String(++i).padStart(4, "0")}`, person: p };
    await K.kontoSchreiben(laden(), CODES.ablageSchluessel(Z[n].code), { name: "Probe", bestand: RAUM, rolle: "leitung",
      person: p, betrieb: 0, mandantId: "m1", angelegt: "2026-01-01T00:00:00.000Z" });
  }
  for (const n of Object.keys(Z)) await einrichten(n);
  weiter(300);
  /* Die beiden Freigebenden Q1 (e1) und Q2 (e2) sind unabhängig (verschiedene Einheiten). */
  /* Bestätigtes Konto der Person p1: der Kanal, über den der Träger benachrichtigt wird (G-3). */
  const k = await A.accountAnlegen(laden(), { email: "e7a-traeger@example.org" });
  await A.emailBestaetigen(laden(), k.account.id);
  await A.accountAendern(laden(), k.account.id, { status: "aktiv" });
  await A.mitgliedschaftAnlegen(laden(), { accountId: k.account.id, raum: RAUM, betrieb: 0, mandantId: "m1", person: "p1",
    rolle: "leitung", status: "aktiv" });
  await KB.kontobuchGeprueft(laden());
}, 300000);

afterAll(async () => {
  if (GRENZEN_VORHER) for (const k of Object.keys(GRENZEN_VORHER)) SCHUTZ.GRENZEN[k] = GRENZEN_VORHER[k];
  delete process.env.CENTRIC_KONTOWIEDERHERSTELLUNG;
  ZF.abloesebuchQuelle(undefined);
  vi.useRealTimers();
  await rm(wurzel, { recursive: true, force: true });
  await rm(`${wurzel}-zustand`, { recursive: true, force: true });
  await rm(`${wurzel}-sicherung`, { recursive: true, force: true });
});
beforeEach(async () => { await ZR.hintergrundAbwarten(); post = []; postVerhalten = "trocken"; stoerung.wirft = null;
  stoerung.bremseFehler = null; });

/* --------------------------------------------------------------------------
   G-1 / G-2
   -------------------------------------------------------------------------- */
/* Z10 (W27): Der Verlustweg öffnet nur mit wirksamem Ablösebuch (CENTRIC_ABLOESEBUCH=true, gebunden, prüfbar) —
   hier wie im Betrieb hergestellt (hilfen/abloesebuch-wirksam.mjs). */
let abloesebuchProbe;
beforeAll(async () => { abloesebuchProbe = await abloesebuchWirksam({ laden, wurzel }); });
afterAll(async () => { if (abloesebuchProbe) await abloesebuchProbe.aufraeumen(); });

describe("G-1/G-2: Bremse des Eröffnens", () => {
  const echt = () => { SCHUTZ.GRENZEN.verlust = { ...GRENZEN_VORHER.verlust }; };
  const hoch = () => { SCHUTZ.GRENZEN.verlust = { ...GRENZEN_VORHER.verlust, versuche: 100000 }; };

  it("Grenzwerte wie entschieden: 3 je Stunde, Sperre ab 1 h steigend bis 24 h, fail-closed", () => {
    expect(GRENZEN_VORHER.verlust).toMatchObject({ versuche: 3, fenster: 3600, sperre: 3600, steigend: true, max: 86400,
      failClosed: true });
  });

  it("G-1: je Zugang zählen auch erfolgreiche Eröffnungen; der Rückzug entlastet nicht; die vierte ist 429", async () => {
    echt();
    try {
      for (let i = 0; i < 3; i++) {
        const m = await melden("Q3");
        expect(m.status, m.roh).toBe(200);
        const z = await zurueck("Q3");
        expect(z.status, z.roh).toBe(200);
      }
      const vierte = await melden("Q3");
      expect(vierte.status, vierte.roh).toBe(429);
      expect(vierte.fall).toBeUndefined();
      /* Eine Stunde später noch gesperrt (nicht nur das Fenster, die Sperre); danach wieder frei. */
      weiter(3590);
      expect((await melden("Q3")).status).toBe(429);
      weiter(20);
      const wieder = await melden("Q3");
      expect(wieder.status, wieder.roh).toBe(200);
      expect((await zurueck("Q3")).status).toBe(200);
    } finally { hoch(); }
  });

  it("G-1: die Sperre je Zugang steigt bei jedem neuen Anlauf und endet bei 24 h", async () => {
    echt();
    try {
      const kennung = "vl:g1-steigend-probe";
      const dauern = [];
      for (let runde = 0; runde < 7; runde++) {
        let b;
        for (let i = 0; i < 10; i++) { b = await SCHUTZ.bremse("verlust", kennung); if (!b.frei) break; }
        expect(b.frei).toBe(false);
        dauern.push(b.wartet);
        weiter(b.wartet + 1);
      }
      expect(dauern).toEqual([3600, 7200, 14400, 28800, 57600, 86400, 86400]);
    } finally { hoch(); }
  });

  it("G-1: fällt der Zähler aus, wird kein Fall eröffnet und keine Sitzung beendet (fail-closed)", async () => {
    echt();
    try {
      stoerung.wirft = (methode, key, ablage) => ablage === "centric-takt" && key.includes("verlust");
      const r = await melden("Q4");
      expect([429, 503], r.roh).toContain(r.status);
      expect(r.fall).toBeUndefined();
      stoerung.wirft = null;
      const ein = await anmelden("Q4", (weiter(30), totp(F.Q4)));
      expect(ein.status, ein.roh).toBe(200);
    } finally { stoerung.wirft = null; hoch(); }
  });

  it("L-1: meldet die Bremse einen Fehler und lässt durch, antwortet der Verlustweg 503; eine bestehende Sitzung gilt weiter", async () => {
    weiter(30);
    const ein = await anmelden("Q4", totp(F.Q4));
    expect(ein.status, ein.roh).toBe(200);
    expect(typeof ein.token).toBe("string");
    const lesen = () => daten(new Request(`http://${WIRT}/api/bestand`, { method: "GET",
      headers: { host: WIRT, origin: `http://${WIRT}`, authorization: `Bearer ${ein.token}` } }), {});
    expect((await lesen()).status).toBe(200);
    try {
      stoerung.bremseFehler = "verlust";
      const r = await melden("Q4");
      expect(r.status, r.roh).toBe(503);
      expect(r.fall).toBeUndefined();
    } finally { stoerung.bremseFehler = null; }
    const nach = await lesen();
    expect(nach.status, await nach.clone().text()).toBe(200);
  });

  it("G-2: je Herkunft drei Eröffnungen je Stunde — ein Rückzug entlastet die Herkunft nicht", async () => {
    echt();
    try {
      weiter(7200);
      const ip = "10.98.0.9";
      const st = [];
      for (const n of ["Q1", "Q2", "Q4"]) {
        st.push((await melden(n, ip)).status);
        expect((await zurueck(n, ip)).status).toBe(200);
      }
      expect(st).toEqual([200, 200, 200]);
      const vierte = await melden("P1", ip);
      expect(vierte.status, vierte.roh).toBe(429);
      /* Aus einer anderen Herkunft geht es (Zugang P1 hat sein eigenes Budget). */
      const anders = await melden("P1", "10.98.0.10");
      expect(anders.status, anders.roh).toBe(200);
      expect((await zurueck("P1")).status).toBe(200);
    } finally { hoch(); }
  });
});

/* --------------------------------------------------------------------------
   G-3
   -------------------------------------------------------------------------- */
describe("G-3: Prüfart, wenn der Träger nicht über einen bestätigten Weg benachrichtigt ist", () => {
  /* Jeder Fall endet mit dem Rückzug — auch wenn eine Erwartung scheitert (sonst sperrt „offen“ den nächsten Fall). */
  afterEach(async () => { await ZR.hintergrundAbwarten(); await zurueck("P1"); });
  for (const art of ["trocken", "fehler"]) {
    it(`Versand ${art === "trocken" ? "nur im Trockenlauf" : "mit SMTP-Fehler"}: „schriftlich“ 403, „persönlich“ und Rückruf gehen`, async () => {
      weiter(7200);
      postVerhalten = art;
      const m = await melden("P1");
      expect(m.status, m.roh).toBe(200);
      await ZR.hintergrundAbwarten();
      expect(post.some((p) => p.an === "e7a-traeger@example.org")).toBe(true);
      const nein = await freigeben("Q1", m.fall, "schriftlich");
      expect(nein.status, nein.roh).toBe(403);
      expect(nein.verlust).toBe("verfahren");
      /* I-1: „zugestellt“ heißt „vom Anbieter angenommen“; ein neuer Fall ist kein Altfall. */
      expect(nein.fehler).toMatch(/Anbieter hat die Nachricht angenommen/);
      expect(nein.altfall).toBeUndefined();
      const a = await freigeben("Q1", m.fall, "persoenlich");
      expect(a.status, a.roh).toBe(200);
      expect(a.traegerBenachrichtigt).toBe(false);
      const b = await freigeben("Q2", m.fall, "rueckruf");
      expect(b.status, b.roh).toBe(200);
      expect(b.stand).toBe("freigegeben");
      expect((await zurueck("P1")).status).toBe(200);
    });
  }

  it("zugestellt über das bestätigte Konto: „schriftlich“ zulässig", async () => {
    weiter(7200);
    postVerhalten = "zugestellt";
    const m = await melden("P1");
    expect(m.status, m.roh).toBe(200);
    await ZR.hintergrundAbwarten();
    const f = await laden().get(`verlustfall:${m.fall}`, { type: "json" });
    expect(f.benachrichtigung).toMatchObject({ eroeffnet: ["mail"], zugestellt: ["mail"] });
    const a = await freigeben("Q1", m.fall, "schriftlich");
    expect(a.status, a.roh).toBe(200);
    expect(a.traegerBenachrichtigt).toBe(true);
    expect((await zurueck("P1")).status).toBe(200);
  });

  it("I-2: Altfall ohne Vermerk (vor G-3 eröffnet): „schriftlich“ 403 mit Hinweis an die Leitung, persönlich geht", async () => {
    weiter(7200);
    postVerhalten = "zugestellt";
    const m = await melden("P1");
    expect(m.status, m.roh).toBe(200);
    await ZR.hintergrundAbwarten();
    /* Altfall nachbilden: der Fall trägt nur `eroeffnet`, kein Feld `zugestellt` (so lagen Fälle vor G-3). */
    const f = await laden().get(`verlustfall:${m.fall}`, { type: "json" });
    await laden().setJSON(`verlustfall:${m.fall}`, { ...f, benachrichtigung: { eroeffnet: f.benachrichtigung.eroeffnet } });
    const nein = await freigeben("Q1", m.fall, "schriftlich");
    expect(nein.status, nein.roh).toBe(403);
    expect(nein.altfall).toBe(true);
    expect(nein.fehler).toMatch(/„schriftlich“ nicht mehr möglich/);
    const a = await freigeben("Q1", m.fall, "persoenlich");
    expect(a.status, a.roh).toBe(200);
    expect(a.altfall).toBe(true);
    expect(a.hinweis).toMatch(/„schriftlich“ nicht mehr möglich/);
  });

  it("Protokoll: Prüfart steht drin, das Aktenzeichen nicht (keine Personendaten)", async () => {
    weiter(7200);
    const m = await melden("P1");
    await ZR.hintergrundAbwarten();
    const AZ = "Akte-Muster-Name-4711";
    const a = await freigeben("Q1", m.fall, "rueckruf", { aktenzeichen: AZ });
    expect(a.status, a.roh).toBe(200);
    const s = await spur();
    expect(s).toMatch(new RegExp(`Verlust · Fall teilfreigegeben ${m.fall} · r:[0-9a-f]+ · Prüfart rueckruf`));
    expect(s).not.toContain(AZ);
    expect(s).not.toContain("PN-p1");
    expect((await zurueck("P1")).status).toBe(200);
  });
});

/* --------------------------------------------------------------------------
   E7-1: Ablauf des Betreibers
   -------------------------------------------------------------------------- */
describe("E7-1: kein abgelöster Faktor und kein abgelöster Code lebt nach einem Rücksprung wieder auf", () => {
  it("einrichten → sichern → ersetzen und widerrufen → alte Sicherung zurückspielen → alt abgelehnt → sicherer Weg geht", async () => {
    weiter(7200);
    /* 1. eingerichtet (beforeAll): Faktor F1 und Codes C1 von P1. Gegenprobe: F1 gilt. */
    weiter(30);
    expect((await anmelden("P1", totp(F.P1))).status).toBe(200);
    const F1 = F.P1;
    const C1 = WH.P1;
    expect(C1.length).toBeGreaterThan(2);

    /* 2. sichern (Verzeichniskopie wie restic; CENTRIC_ZUSTAND liegt daneben und wird nicht gesichert). */
    const sicherung = `${wurzel}-sicherung`;
    await cp(wurzel, sicherung, { recursive: true });

    /* 3. ersetzen und widerrufen: neue Codes (C1 abgelöst), Faktor abgeschaltet (F1 widerrufen), neu eingerichtet (F2). */
    weiter(30);
    const neu = await anfrage({ zugangscode: Z.P1.code, zweifaktorAktion: "wiederherstellung-neu", zweifaktor: totp(F1) });
    expect(neu.status, neu.roh).toBe(200);
    weiter(30);
    const ab = await anfrage({ zugangscode: Z.P1.code, zweifaktorAktion: "abschalten", zweifaktor: totp(F1) });
    expect(ab.status, ab.roh).toBe(200);
    weiter(30);
    await einrichten("P1");
    const F2 = F.P1;
    weiter(30);
    expect((await anmelden("P1", totp(F1))).status).toBe(401);
    weiter(30);
    expect((await anmelden("P1", totp(F2))).status).toBe(200);

    /* 4. die alte Sicherung in die (isolierte, synthetische) Ablage zurückspielen. */
    await rm(wurzel, { recursive: true, force: true });
    await cp(sicherung, wurzel, { recursive: true });

    /* 5. alter Faktor und alte Codes abgelehnt — obwohl die Ablage sie wieder als gültig zeigt. */
    weiter(30);
    const alt = await anmelden("P1", totp(F1));
    expect(alt.status, alt.roh).toBe(401);
    expect(alt.sitzung).toBeUndefined();
    const altCode = await anmelden("P1", C1[0]);
    expect(altCode.status, altCode.roh).toBe(401);
    expect(altCode.sitzung).toBeUndefined();
    expect(await spur()).toMatch(/abgeloest/);

    /* 6. der sichere Weg: Verlustfall, zwei Freigaben, Einlösen, neue Einrichtung, Anmeldung mit dem neuen Faktor. */
    const m = await melden("P1");
    expect(m.status, m.roh).toBe(200);
    await ZR.hintergrundAbwarten();
    const a = await freigeben("Q1", m.fall, "persoenlich");
    expect(a.status, a.roh).toBe(200);
    const b = await freigeben("Q2", m.fall, "rueckruf");
    expect(b.stand, b.roh).toBe("freigegeben");
    const e = await anfrage({ zugangscode: Z.P1.code, zweifaktorAktion: "verlust-einloesen", freigabe: b.freigabe });
    expect(e.status, e.roh).toBe(200);
    weiter(30);
    const best = await anfrage({ zugangscode: Z.P1.code, zweifaktorAktion: "bestaetigen", zweifaktor: totp(e.geheimnis) });
    expect(best.status, best.roh).toBe(200);
    weiter(30);
    const gut = await anmelden("P1", totp(e.geheimnis));
    expect(gut.status, gut.roh).toBe(200);
    /* Der beim Einlösen ersetzte (zurückgespielte) Faktor F1 bleibt abgelehnt. */
    weiter(30);
    expect((await anmelden("P1", totp(F1))).status).toBe(401);
    F.P1 = e.geheimnis;
  }, 120000);

  /* O1 (CENTRIC-STAND Z10): genau der Weg „Sicherung VOR dem Verlustfall, Rücksprung NACH dem Einlösen“. Der Faktor
     des verlorenen Geräts wurde vorher nicht anderweitig abgelöst — allein das Einlösen muss ihn ins Ablösebuch tragen. */
  it("O1: sichern → Verlustfall einlösen → alte Sicherung zurückspielen → der ersetzte Faktor bleibt abgelehnt", async () => {
    weiter(7200);
    const ALT = F.Q3;
    weiter(30);
    expect((await anmelden("Q3", totp(ALT))).status).toBe(200);
    const sicherung = `${wurzel}-sicherung-o1`;
    await cp(wurzel, sicherung, { recursive: true });
    try {
      const m = await melden("Q3");
      expect(m.status, m.roh).toBe(200);
      await ZR.hintergrundAbwarten();
      const a = await freigeben("Q1", m.fall, "persoenlich", { personalnummer: "PN-q3" });
      expect(a.status, a.roh).toBe(200);
      const b = await freigeben("Q2", m.fall, "rueckruf", { personalnummer: "PN-q3" });
      expect(b.stand, b.roh).toBe("freigegeben");
      const e = await anfrage({ zugangscode: Z.Q3.code, zweifaktorAktion: "verlust-einloesen", freigabe: b.freigabe });
      expect(e.status, e.roh).toBe(200);
      weiter(30);
      const best = await anfrage({ zugangscode: Z.Q3.code, zweifaktorAktion: "bestaetigen", zweifaktor: totp(e.geheimnis) });
      expect(best.status, best.roh).toBe(200);
      weiter(30);
      expect((await anmelden("Q3", totp(ALT))).status).toBe(401);

      await rm(wurzel, { recursive: true, force: true });
      await cp(sicherung, wurzel, { recursive: true });

      weiter(30);
      const alt = await anmelden("Q3", totp(ALT));
      expect(alt.status, alt.roh).toBe(401);
      expect(alt.sitzung).toBeUndefined();
      expect(await spur()).toMatch(/abgeloest/);
    } finally { await rm(sicherung, { recursive: true, force: true }); }
  }, 120000);

  it("fehlt das Buch, gilt kein Faktor (503), mit Buch wieder", async () => {
    const datei = path.join(`${wurzel}-zustand`, KB.KONTOBUCH_DATEI);
    await rename(datei, `${datei}.weg`);
    try {
      weiter(30);
      const r = await anmelden("Q1", totp(F.Q1));
      expect(r.status, r.roh).toBe(503);
      expect(r.sitzung).toBeUndefined();
    } finally { await rename(`${datei}.weg`, datei); }
    weiter(30);
    expect((await anmelden("Q1", totp(F.Q1))).status).toBe(200);
  });

  it("Vorgabe: eingetragen wird außerhalb von development/test immer, geprüft nur mit CENTRIC_ABLOESEBUCH=true", () => {
    expect(ZF.abloesebuchGebunden({ NODE_ENV: "production" })).toBe(true);
    expect(ZF.abloesebuchGebunden({ NODE_ENV: "" })).toBe(true);
    expect(ZF.abloesebuchGebunden({})).toBe(true);
    expect(ZF.abloesebuchGebunden({ NODE_ENV: "test" })).toBe(false);
    expect(ZF.abloesebuchPrueftAn({ NODE_ENV: "production", CENTRIC_ABLOESEBUCH: "true" })).toBe(true);
    for (const w of [undefined, "", "1", "TRUE", "true ", "yes"])
      expect(ZF.abloesebuchPrueftAn({ NODE_ENV: "production", CENTRIC_ABLOESEBUCH: w }), String(w)).toBe(false);
    expect(ZF.abloesebuchPrueftAn({ NODE_ENV: "test", CENTRIC_ABLOESEBUCH: "true" })).toBe(false);
  });
});
