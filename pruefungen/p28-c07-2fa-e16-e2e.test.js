/* ==========================================================================
   P28-C07: E-16 Zwei-Faktor-Pflicht — End-to-End & Audit-Regressionen
   (`leitung`, `planer`, `subplaner`, `kunde`)

   Deckt alle Einrichtungs- und Wiederherstellungswege sowie die in der
   Prüfung behobenen Lücken ab:
     1. Zugangscode allein (alle vier Rollen unter Pflicht): kein Durchlass
        ohne Faktor, Einrichtung mit dem Code allein, kein Abschalten unter
        Pflicht, danach Anmeldung mit Code + TOTP.
     2. Offener Ersteinrichtungscode: genaue Bindung (accountId, raum,
        mandantId, person, rolle), Ablehnung nach Rollenänderung im Bestand
        (ersteinrichtungFuerKonto) und keine Scheindeckung bei fehlendem
        Prüfwert, Doppelvermerk oder fremder Rolle/Person/Mandantenkennung.
     3. /api/einladung/faktorcode durch Leitung mit Faktor: planer & subplaner
        funktionieren Ende-zu-Ende; weicht die Mitgliedschaftsrolle ab oder
        ist es die eigene Person: klare Absage. Herabgestufte, abweichende,
        inaktive oder rücksprunggesperrte Leitungen sowie die Altrolle
        „kunde“ (nicht durch Leitung vergebbar) geben in
        zweifaktorBereitschaft keinen falschen Einrichtungsweg.
     4. Offline-Tool werkzeug/ersteinrichtungscode-neu.mjs: verweigert
        gesperrte Konten, BE-2-A1-Pflichtkonten (Verweis auf Übergabe-Tool)
        und abweichende Mitgliedschaftsrollen (ohne Altcode zu verbrennen);
        beim Ersetzen wird der Altcode auch in der Ablage verbraucht.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";

vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });

const WIRT = "127.0.0.1:3000";
const EIGEN = `http://${WIRT}`;
const PASSWORT = ["Wachdienst", "Sonne", "1984"].join("-");
const T0 = Date.UTC(2026, 11, 10, 9, 0, 15);
const P_AN = "/api/account/anmelden";
const P_WAHL = "/api/account/betrieb";
const P_FC = "/api/einladung/faktorcode";
const P_CODE = "/api/anmelden";
const CODE_MUSTER = /^ {2}([A-Z0-9]{4}(?:-[A-Z0-9]{4}){3})$/m;

let wurzel, getStore, kontoHandler, datenHandler, einladungHandler, KEKS;
let A, B, P, REG, PROV, ZE, ZB, BZ, K, KF, KB;
let W_NEU;
let jetzt = T0;
let zaehler = 0;

const uhr = (ms) => { jetzt = ms; vi.setSystemTime(ms); };
const weiter = (s = 30) => uhr(jetzt + s * 1000);
const totp = (b32) => hotp(base32Dekodieren(b32), schrittZu(jetzt));
const herkunft = () => `10.88.${Math.floor(++zaehler / 250) + 1}.${(zaehler % 250) + 1}`;
const laden = () => getStore({ name: "centric", consistency: "strong" });
const arbeitAblage = () => getStore({ name: "centric-sitzungen", consistency: "strong" });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  uhr(T0);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p28-c07-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = ["pfeffer", "p28", "c07", "2fa", "e16", "0123456789abcdef"].join("-");
  process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
  delete process.env.REDIS_REST_URL;
  delete process.env.REDIS_REST_TOKEN;
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of [
    "anmelden", "anmelden-konto", "zweifaktor", "konto-sitzung", "betrieb-waehlen",
    "einladung", "einladung-nachweis", "einladung-nachweis-person",
    "einladung-ausstellen", "einladung-betrieb", "schreiben", "lesen",
  ]) {
    if (schutz.GRENZEN[art]) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  }
  schutz.WEITERE["anmelden-konto"] = { ziel: { versuche: 100000, fenster: 300 }, gesamt: { versuche: 100000, fenster: 300 } };
  schutz.NOTGRENZEN["anmelden-konto"] = { versuche: 100000, fenster: 300, gesamt: 100000 };
  const anmModul = await import("../server/funktionen/anmeldung.mjs");
  kontoHandler = anmModul.default;
  KEKS = anmModul.COOKIE;
  datenHandler = (await import("../server/funktionen/daten.mjs")).default;
  einladungHandler = (await import("../server/funktionen/einladung.mjs")).default;
  A = await import("../server/lib/accounts.mjs");
  B = await import("../server/lib/bestand.mjs");
  P = await import("../server/lib/passwoerter.mjs");
  REG = await import("../server/lib/registrierung.mjs");
  PROV = await import("../server/lib/provisionierung.mjs");
  ZE = await import("../server/lib/zugangscode-ersteinrichtung.mjs");
  ZB = await import("../server/lib/zweifaktor-bereitschaft.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  K = await import("../server/lib/konten.mjs");
  KF = await import("../server/lib/kontofaktor.mjs");
  KB = await import("../server/lib/kontowiderrufbuch.mjs");
  W_NEU = await import("../werkzeug/ersteinrichtungscode-neu.mjs");
});

afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  await rm(wurzel, { recursive: true, force: true });
});

async function anfrage({ pfad = P_AN, rumpf = {}, keks = null, token = null, h = kontoHandler } = {}) {
  const kopf = { "x-forwarded-for": herkunft(), host: WIRT, origin: EIGEN, "content-type": "application/json" };
  if (keks) kopf.cookie = `${KEKS}=${keks}`;
  if (token) kopf.authorization = `Bearer ${token}`;
  const antwort = await h(new Request(`${EIGEN}${pfad}`, { method: "POST", headers: kopf, body: JSON.stringify(rumpf) }), {});
  const text = await antwort.clone().text();
  let daten = {};
  try { daten = JSON.parse(text); } catch { /* leer */ }
  return { antwort, status: antwort.status, daten, text };
}

const keksWert = (kopf) => {
  const m = new RegExp(`${KEKS.replace(/[-$]/g, "\\$&")}=([^;]*)`).exec(String(kopf || ""));
  return m ? m[1] : null;
};

async function angemeldet(email, rumpf = {}) {
  const r = await anfrage({ rumpf: { email, passwort: PASSWORT, ...rumpf } });
  expect(r.status, r.text).toBe(200);
  weiter();
  return keksWert(r.antwort.headers.get("set-cookie"));
}

const waehlen = (keks, raum) => anfrage({ pfad: P_WAHL, rumpf: { raum }, keks });
const faktorcode = (token, personId, bestaetigung) => anfrage({
  pfad: P_FC, h: einladungHandler, token,
  rumpf: { personId, ...(bestaetigung ? { bestaetigung } : {}) },
});

const personObj = (id, rolle, zusatz = {}) => ({
  id, vorname: "Alex", nachname: `Test${id}`, rolle, status: "aktiv",
  zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }], bereich: "ALLE", ...zusatz,
});

async function betriebErstellen(name) {
  const raum = `t-p28c07-${name}-${++zaehler}`;
  const mandantId = `m-${name}-${zaehler}`;
  const bestand = {
    version: 9,
    stand: 1,
    mandanten: [{
      id: mandantId,
      name: `Betrieb ${name}`,
      einheiten: [{ id: "e1", name: "Einheit 1" }],
      dienstarten: [{ id: "F", name: "Früh" }],
      personen: [
        personObj("p_leitung", "leitung"),
        personObj("p_planer", "planer"),
        personObj("p_sub", "subplaner"),
        personObj("p_kunde", "kunde"),
      ],
    }],
  };
  const w = await B.bestandSchreiben(laden(), raum, bestand, { durch: "p28-c07" });
  expect(w.ok, JSON.stringify(w)).toBe(true);
  return { raum, mandantId };
}

async function registrierteLeitung(tag) {
  const s = laden();
  const email = `${tag}-${++zaehler}@example.org`;
  const briefe = [];
  const start = await REG.registrierungStarten(s, {
    vorname: "Lea", nachname: "Leit", betriebsname: `Dienst ${tag}`, email,
    versand: async (_an, _betreff, text) => { briefe.push(String(text)); return { ok: true, trocken: true }; },
  });
  expect(start.ok, `Start: ${start.grund}`).toBe(true);
  const link = (/#token=([A-Za-z0-9_-]+)/.exec(briefe.at(-1) || "") || [])[1];
  const v = await REG.emailVerifizieren(s, { token: link });
  expect((await REG.passwortMitNachweisSetzen(s, { fortsetzung: v.fortsetzung, passwort: PASSWORT })).ok).toBe(true);
  const e = await PROV.testbetriebFuerAccountAnlegen(s, arbeitAblage(), { accountId: v.accountId, ersteinrichtung: true });
  expect(e.ok, `Provisionierung: ${e.grund}`).toBe(true);
  const m = await A.mitgliedschaftLesen(s, v.accountId, e.raum);
  return { email, accountId: v.accountId, raum: e.raum, mandantId: m.mandantId, person: String(m.person), code: e.ersteinrichtung.code };
}

async function faktorAmKontoEinrichten(konto, code = konto.code) {
  const b = await anfrage({ rumpf: { email: konto.email, passwort: PASSWORT, zweifaktorAktion: "beginnen", ersteinrichtungscode: code } });
  expect(b.status, b.text).toBe(200);
  const f = await anfrage({
    rumpf: {
      email: konto.email, passwort: PASSWORT, zweifaktorAktion: "bestaetigen",
      ersteinrichtungscode: code, zweifaktor: totp(b.daten.geheimnis),
    },
  });
  expect(f.status, f.text).toBe(200);
  weiter();
  return { geheimnis: b.daten.geheimnis, codes: f.daten.wiederherstellung };
}

async function kontoMitglied(L, personId, rolle, { mitgliedRolle = rolle } = {}) {
  const g = await B.bestandLesen(laden(), L.raum);
  const bestand = structuredClone(g.bestand);
  const m = bestand.mandanten.find((x) => x.id === L.mandantId);
  m.einheiten = Array.isArray(m.einheiten) && m.einheiten.length ? m.einheiten : [{ id: "e1", name: "Einheit 1" }];
  m.personen = [...(m.personen || []).filter((p) => p.id !== personId), personObj(personId, rolle)];
  expect((await B.bestandSchreiben(laden(), L.raum, bestand, { durch: "p28-c07" })).ok).toBe(true);
  const e = await A.accountAnlegen(laden(), { email: `${rolle}-${personId}-${++zaehler}@example.org` });
  expect(e.ok).toBe(true);
  await A.emailBestaetigen(laden(), e.account.id);
  expect((await A.passwortSetzen(laden(), e.account.id, await P.passwortAblegen(PASSWORT))).ok).toBe(true);
  const ms = await A.mitgliedschaftAnlegen(laden(), {
    accountId: e.account.id, raum: L.raum, betrieb: 0, mandantId: L.mandantId,
    person: personId, rolle: mitgliedRolle, status: "aktiv",
  });
  expect(ms.ok, JSON.stringify(ms)).toBe(true);
  return { email: e.account.email, accountId: e.account.id, raum: L.raum, mandantId: L.mandantId, person: personId };
}

async function leitungMitFaktor(tag) {
  const L = await registrierteLeitung(tag);
  const F = await faktorAmKontoEinrichten(L);
  const keks = await angemeldet(L.email, { zweifaktor: totp(F.geheimnis) });
  const w = await waehlen(keks, L.raum);
  expect(w.status, w.text).toBe(200);
  expect(w.daten.rolle).toBe("leitung");
  weiter();
  return { ...L, F, token: w.daten.token };
}

async function isolierterStore(name) {
  const store = getStore({ name: `centric-p28c07-${name}-${++zaehler}`, consistency: "strong" });
  const raum = `t-iso-${name}-${zaehler}`;
  const mandantId = `m-iso-${name}-${zaehler}`;
  await B.bestandSchreiben(store, raum, {
    version: 9,
    stand: 1,
    mandanten: [{
      id: mandantId,
      name: `Iso ${name}`,
      einheiten: [{ id: "e1", name: "E1" }],
      dienstarten: [{ id: "F", name: "Früh" }],
      personen: [
        personObj("p_l", "leitung"),
        personObj("p_p", "planer"),
        personObj("p_s", "subplaner"),
      ],
    }],
  }, { durch: "p28-c07" });
  return { store, raum, mandantId };
}

describe("P28-C07 1: Zugangscode allein (leitung, planer, subplaner, kunde)", () => {
  it("unter Pflicht: ohne Faktor 403 einrichten, mit Code allein einrichten, danach anmelden, kein Abschalten", async () => {
    const { neuHash } = await import("../server/lib/codes.mjs");
    const B0 = await betriebErstellen("codes");
    const fälle = [
      ["leitung", "p_leitung", "CODE-L001-2345-6789"],
      ["planer", "p_planer", "CODE-P001-2345-6789"],
      ["subplaner", "p_sub", "CODE-S001-2345-6789"],
      ["kunde", "p_kunde", "CODE-K001-2345-6789"],
    ];
    for (const [rolle, personId, zugangscode] of fälle) {
      await K.kontoSchreiben(laden(), neuHash(zugangscode), {
        name: `Test ${rolle}`, bestand: B0.raum, rolle, person: personId, betrieb: 0, mandantId: B0.mandantId, demo: false,
      });
      const ohne = await anfrage({ pfad: P_CODE, h: datenHandler, rumpf: { zugangscode } });
      expect(ohne.status, `${rolle}: ${ohne.text}`).toBe(403);
      expect(ohne.daten.zweifaktor).toBe("einrichten");
      expect(ohne.daten.token).toBeUndefined();

      const beg = await anfrage({ pfad: P_CODE, h: datenHandler, rumpf: { zugangscode, zweifaktorAktion: "beginnen" } });
      expect(beg.status, `${rolle} beginnen: ${beg.text}`).toBe(200);
      expect(beg.daten.geheimnis).toBeTruthy();

      const bst = await anfrage({
        pfad: P_CODE, h: datenHandler,
        rumpf: { zugangscode, zweifaktorAktion: "bestaetigen", zweifaktor: totp(beg.daten.geheimnis) },
      });
      expect(bst.status, `${rolle} bestaetigen: ${bst.text}`).toBe(200);
      expect(bst.daten.wiederherstellung.length).toBeGreaterThan(0);
      weiter();

      const aus = await anfrage({
        pfad: P_CODE, h: datenHandler,
        rumpf: { zugangscode, zweifaktorAktion: "abschalten", zweifaktor: totp(beg.daten.geheimnis) },
      });
      expect(aus.status, `${rolle} abschalten`).toBe(409);
      expect(aus.daten.zweifaktor).toBe("pflicht");
      weiter();

      const ok = await anfrage({ pfad: P_CODE, h: datenHandler, rumpf: { zugangscode, zweifaktor: totp(beg.daten.geheimnis) } });
      expect(ok.status, `${rolle} login: ${ok.text}`).toBe(200);
      expect(ok.daten.token).toBeTruthy();
      expect(ok.daten.rolle).toBe(rolle);
      weiter();
    }
    const erg = await ZB.zweifaktorBereitschaft(laden(), { jetzt });
    for (const r of BZ.ZWEIFAKTOR_ROLLEN) {
      expect(erg.zugangscodes.mitFaktor[r]).toBeGreaterThanOrEqual(1);
    }
  });
});

describe("P28-C07 2: Offener Ersteinrichtungscode & Rollenbindung", () => {
  it("ersteinrichtungFuerKonto weist einen Code ab, wenn sich die Personalrolle nach Ausstellung geändert hat", async () => {
    const L = await leitungMitFaktor("ec-rolle");
    const M = await kontoMitglied(L, "p_ec_esc", "planer");
    const fc = await faktorcode(L.token, M.person, { zweifaktor: totp(L.F.geheimnis) });
    expect(fc.status, fc.text).toBe(200);
    weiter();
    expect((await ZE.ersteinrichtungFuerKonto(laden(), { code: fc.daten.code, accountId: M.accountId, jetzt })).ok).toBe(true);

    /* Personalrolle im Bestand auf „leitung“ hochgestuft, Mitgliedschaft weiter „planer“. */
    const g = await B.bestandLesen(laden(), L.raum);
    const bestand = structuredClone(g.bestand);
    const m = bestand.mandanten.find((x) => x.id === L.mandantId);
    m.personen.find((p) => p.id === M.person).rolle = "leitung";
    expect((await B.bestandSchreiben(laden(), L.raum, bestand, { durch: "p28-c07" })).ok).toBe(true);

    expect(await ZE.ersteinrichtungFuerKonto(laden(), { code: fc.daten.code, accountId: M.accountId, jetzt }))
      .toEqual({ ok: false, grund: "ungueltig" });
  });

  it("zweifaktorBereitschaft wertet kaputte oder rollen-/person-/mandantenfremde Ersteinrichtungscodes nicht als offenen Weg", async () => {
    const { store, raum, mandantId } = await isolierterStore("codes");
    await store.setJSON(`mitglied:a_p28c07_lead01:${raum}`, {
      accountId: "a_p28c07_lead01", raum, mandantId, status: "aktiv", person: "p_l", rolle: "leitung",
    });
    const bis = new Date(jetzt + 3600_000).toISOString();
    const basis = { accountId: "a_p28c07_lead01", bestand: raum, mandantId, person: "p_l", rolle: "leitung", ersteinrichtung: { bis, pruefwert: "e1:abcd" } };

    for (const [label, eintrag] of [
      ["falscher-mandant", { ...basis, mandantId: "m-anderer" }],
      ["falsche-person", { ...basis, person: "p_p" }],
      ["falsche-rolle", { ...basis, rolle: "planer" }],
      ["ohne-pruefwert", { ...basis, ersteinrichtung: { bis } }],
      ["doppelt-verbraucht", { ...basis, ersteinrichtungVerbraucht: { am: new Date(jetzt).toISOString(), grund: "ersetzt" } }],
    ]) {
      const s2 = getStore({ name: `centric-p28c07-ec-${label}-${++zaehler}`, consistency: "strong" });
      await B.bestandSchreiben(s2, raum, (await B.bestandLesen(store, raum)).bestand, { durch: "p28-c07" });
      await s2.setJSON(`mitglied:a_p28c07_lead01:${raum}`, {
        accountId: "a_p28c07_lead01", raum, mandantId, status: "aktiv", person: "p_l", rolle: "leitung",
      });
      await K.kontoSchreiben(s2, `schl-${label}`, eintrag);
      const erg = await ZB.zweifaktorBereitschaft(s2, { jetzt });
      expect(erg.konten.wegOffenerCode, label).toBe(0);
      expect(erg.konten.ohneWeg.leitungOhneCode, label).toBe(1);
      expect(erg.einschaltbar, label).toBe(false);
    }

    /* Gegenprobe: exakt passender offener Code öffnet den Weg. */
    await K.kontoSchreiben(store, "schl-gueltig", basis);
    const ok = await ZB.zweifaktorBereitschaft(store, { jetzt });
    expect(ok.konten.wegOffenerCode).toBe(1);
    expect(ok.konten.ohneWeg.leitungOhneCode).toBe(0);
    expect(ok.einschaltbar).toBe(true);
  });
});

describe("P28-C07 3: /api/einladung/faktorcode & Bereitschafts-Grenzfälle", () => {
  it("Leitung mit Faktor stellt für planer und subplaner gültige Codes aus; Altrolle kunde und fehlerhafte Leitungen zählen nicht als Weg", async () => {
    const L = await leitungMitFaktor("fc-team");
    const P1 = await kontoMitglied(L, "p_fc_p", "planer");
    const S1 = await kontoMitglied(L, "p_fc_s", "subplaner");

    for (const M of [P1, S1]) {
      const fc = await faktorcode(L.token, M.person, { zweifaktor: totp(L.F.geheimnis) });
      expect(fc.status, fc.text).toBe(200);
      expect(fc.antwort.headers.get("cache-control")).toBe("no-store");
      weiter();
      const F = await faktorAmKontoEinrichten(M, fc.daten.code);
      const keks = await angemeldet(M.email, { zweifaktor: totp(F.geheimnis) });
      const w = await waehlen(keks, M.raum);
      expect(w.status, w.text).toBe(200);
    }

    /* Leitungs-Grenzfälle in isolierten Stores: dürfen planer/subplaner nicht als wegDurchLeitung freigeben. */
    for (const fall of ["herabgestuft", "hochgestuft", "ruecksprung", "inaktiv", "ausgetreten", "altrolle-kunde"]) {
      const { store, raum, mandantId } = await isolierterStore(fall);
      const g = await B.bestandLesen(store, raum);
      const b = structuredClone(g.bestand);
      if (fall === "herabgestuft") b.mandanten[0].personen.find((p) => p.id === "p_l").rolle = "mitarbeiter";
      if (fall === "inaktiv") b.mandanten[0].personen.find((p) => p.id === "p_l").status = "inaktiv";
      if (fall === "ausgetreten") b.mandanten[0].personen.find((p) => p.id === "p_l").austritt = "2026-01-01";
      await B.bestandSchreiben(store, raum, b, { durch: "p28-c07" });

      const leadId = "a_p28c07_lead99";
      const mitgRolle = fall === "hochgestuft" ? "mitarbeiter" : "leitung";
      await store.setJSON(`mitglied:${leadId}:${raum}`, {
        accountId: leadId, raum, mandantId, status: "aktiv", person: "p_l", rolle: mitgRolle,
      });
      await store.setJSON(`zweifaktor:${KF.kontoFaktorId(leadId)}`, {
        stand: "aktiv",
        aktiviert: new Date(jetzt - 60_000).toISOString(),
        ...(fall === "ruecksprung" ? { ruecksprungSperre: true } : {}),
        wiederherstellung: { v: 2, generation: 1, eintraege: [] },
      });
      const zielRolle = fall === "altrolle-kunde" ? "kunde" : "planer";
      await store.setJSON(`mitglied:a_p28c07_ziel01:${raum}`, {
        accountId: "a_p28c07_ziel01", raum, mandantId, status: "aktiv", person: "p_p", rolle: zielRolle,
      });
      if (fall === "altrolle-kunde") {
        b.mandanten[0].personen.find((p) => p.id === "p_p").rolle = "kunde";
        await B.bestandSchreiben(store, raum, b, { durch: "p28-c07" });
      }
      const erg = await ZB.zweifaktorBereitschaft(store, { jetzt });
      expect(erg.konten.wegDurchLeitung, fall).toBe(0);
      expect(erg.einschaltbar, fall).toBe(false);
    }
  });
});

describe("P28-C07 4: Offline-Tool werkzeug/ersteinrichtungscode-neu.mjs", () => {
  const env = () => ({ ...process.env });

  it("verweigert gesperrtes Konto, BE-2-A1-Pflichtkonto und abweichende Rolle (ohne Altcode zu verbrennen)", async () => {
    /* 1. Gesperrtes Konto */
    const K1 = await registrierteLeitung("off-gesperrt");
    await A.accountAendern(laden(), K1.accountId, { status: "gesperrt" });
    const r1 = await W_NEU.ausfuehren(["--email", K1.email, "--ja"], env());
    expect(r1.ok).toBe(false);
    expect(r1.text).toMatch(/nicht aktiv/);

    /* 2. BE-2 A1 Pflicht im Buch ohne Platzhalter in der Ablage */
    const K2 = await registrierteLeitung("off-buch");
    const pf = await KB.kontoFaktorPflichtVermerken(laden(), K2.accountId);
    expect(pf.geschrieben).toBe(true);
    const r2 = await W_NEU.ausfuehren(["--email", K2.email, "--ja"], env());
    expect(r2.ok).toBe(false);
    expect(r2.text).toMatch(/kontofaktor-uebergeben\.mjs/);

    /* 3. Abweichende Mitgliedschaftsrolle: klare Meldung, offener Altcode bleibt gültig */
    const K3 = await registrierteLeitung("off-abw");
    expect((await ZE.ersteinrichtungFuerKonto(laden(), { code: K3.code, accountId: K3.accountId, jetzt })).ok).toBe(true);
    const g = await B.bestandLesen(laden(), K3.raum);
    const b = structuredClone(g.bestand);
    b.mandanten[0].personen.find((p) => String(p.id) === K3.person).rolle = "planer";
    expect((await B.bestandSchreiben(laden(), K3.raum, b, { durch: "p28-c07" })).ok).toBe(true);
    const r3 = await W_NEU.ausfuehren(["--email", K3.email, "--ja"], env());
    expect(r3.ok).toBe(false);
    expect(r3.text).toMatch(/weicht/);
    /* Nach Rücknahme der Rollenabweichung ist der frühere Code weiter offen (nicht verbrannt). */
    b.mandanten[0].personen.find((p) => String(p.id) === K3.person).rolle = "leitung";
    expect((await B.bestandSchreiben(laden(), K3.raum, b, { durch: "p28-c07" })).ok).toBe(true);
    expect((await ZE.ersteinrichtungFuerKonto(laden(), { code: K3.code, accountId: K3.accountId, jetzt })).ok).toBe(true);

    /* 4. Ersetzen eines offenen Codes verbraucht den Altcode auch in der Ablage */
    const r4 = await W_NEU.ausfuehren(["--email", K3.email, "--ja"], env());
    expect(r4.ok, r4.text).toBe(true);
    const neuCode = (CODE_MUSTER.exec(r4.text) || [])[1];
    expect(neuCode).toBeTruthy();
    expect(neuCode).not.toBe(K3.code);
    const { neuHash } = await import("../server/lib/codes.mjs");
    const altEintrag = await K.kontoLesenStreng(laden(), neuHash(K3.code));
    expect(ZE.ersteinrichtungOffen(altEintrag)).toBe(false);
    expect(ZE.ersteinrichtungVerbraucht(altEintrag)).toBe(true);
    const F3 = await faktorAmKontoEinrichten(K3, neuCode);
    const keks3 = await angemeldet(K3.email, { zweifaktor: totp(F3.geheimnis) });
    expect((await waehlen(keks3, K3.raum)).status).toBe(200);
  });
});
