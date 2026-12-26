/* ==========================================================================
   S24-07: Sicherheits- und Rollenprüfung Einladung & Stapeleinladung

   Prüft über die echten Handler (`server/funktionen/einladung.mjs`,
   `server/funktionen/einladung-stapel.mjs`, `server/funktionen/daten.mjs`)
   und Bibliotheken (`einladungen.mjs`, `einladung-stapel.mjs`):
     1. B-06-Sperre (unbestätigte E-Mail-Adressen, auch bei Wechsel/Wiederholung/ersetzen)
     2. Token-Wiederverwendung, Ablauf, Widerruf, Ersetzen, Zweckbindung & Form
     3. Cross-Tenant-Isolation (Ausstellen, Widerrufen, Liste, Zugänge, Faktorcode, Stapel, Annehmen)
     4. Rechteeskalation (Rollenmatrix, kein Selbst-/Leitungs-Faktorcode, Rollenwechsel,
        M1 unter 2FA-Pflicht, herabgestufte & ruhende Leitung stoppt laufenden Stapel)
   ========================================================================== */

import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });

const WIRT = "127.0.0.1:3000";
const RAUM = "s24-07-einladung";
const START = Date.parse("2026-12-20T10:00:00Z");

let wurzel, laden, daten, einladung, stapel, E, S, MB, B, schutz, kontoSchreiben, alleKonten, ablageSchluessel, tokenAusstellen;
let nr = 0;

const anfrage = async (handler, pfad, { methode = "POST", rumpf, token, origin = `http://${WIRT}` } = {}) => {
  nr += 1;
  const kopf = {
    host: WIRT, origin, "content-type": "application/json",
    "x-forwarded-for": `10.24.${Math.floor(nr / 250)}.${(nr % 250) + 1}`,
  };
  if (token) kopf.authorization = `Bearer ${token}`;
  const res = await handler(new Request(`http://${WIRT}${pfad}`, {
    method: methode, headers: kopf, body: methode === "GET" ? undefined : JSON.stringify(rumpf ?? {}),
  }), {});
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, roh: text, ...json };
};

const apiEinl = (pfad, token, rumpf) => anfrage(einladung, pfad, { token, rumpf });
const apiStapel = (token, rumpf) => anfrage(stapel, "/api/einladung/stapel", { token, rumpf });
const annehmen = (rumpf) => anfrage(einladung, "/api/einladung/annehmen", { rumpf });

const person = (id, rolle, extra = {}) => ({
  id, vorname: `Vor${id}`, nachname: `Nach${id}`, rolle, bereich: "e1",
  status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra,
});
const betrieb = (id, name, personen) => ({
  id, name, status: "aktiv", tarif: "pro", einheiten: [{ id: "e1" }],
  standorte: [], dienstarten: [{ id: "F", name: "F" }], personen,
  abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [],
});

const basisBestand = () => ({
  version: 9, stand: 1, session: null,
  mandanten: [
    betrieb("m-a", "Betrieb A", [
      person("al", "leitung"),
      person("al2", "leitung"),
      person("ap", "planer"),
      person("as", "subplaner"),
      person("am", "mitarbeiter"),
      person("abr", "betriebsrat"),
      person("m_best", "mitarbeiter", { email: "best@example.invalid" }),
      person("m_unbest", "mitarbeiter", { email: "unbest@example.invalid" }),
      person("m_wechsel", "mitarbeiter", { email: "wechsel@example.invalid" }),
      person("m_ersetz", "mitarbeiter", { email: "ersetz@example.invalid" }),
      person("m_tok", "mitarbeiter", { email: "tok@example.invalid" }),
      person("m_tok2", "mitarbeiter", { email: "tok2@example.invalid" }),
      person("m_race", "mitarbeiter", { email: "race@example.invalid" }),
      person("m_exp", "mitarbeiter", { email: "exp@example.invalid" }),
      person("m_rev", "mitarbeiter", { email: "rev@example.invalid" }),
      person("m_sup", "mitarbeiter", { email: "sup@example.invalid" }),
      person("m_rw", "mitarbeiter", { email: "rw@example.invalid" }),
      person("m_m1", "mitarbeiter"),
      person("m_m1z", "mitarbeiter"),
      person("m_ruht_l", "leitung"),
      person("m_ruht_z", "mitarbeiter", { email: "ruhtz@example.invalid" }),
      person("m_dem_l", "leitung"),
      person("m_dem_z", "mitarbeiter", { email: "demz@example.invalid" }),
      person("m_spoof", "mitarbeiter", { email: "spoof@example.invalid" }),
    ]),
    betrieb("m-b", "Betrieb B", [
      person("bl", "leitung"),
      person("bm", "mitarbeiter", { email: "shared@example.invalid" }),
      person("bm_rev", "mitarbeiter", { email: "bmrev@example.invalid" }),
    ]),
  ],
});

let post = [];
let mailAntwort = () => ({ ok: true });
const mailWeg = async (an, betreff, text) => {
  const a = mailAntwort(an);
  if (a.ok) post.push({ an, betreff, text });
  return a;
};
const lauf = (extra = {}) => S.stapelLauf(laden(), { mail: mailWeg, ...extra });
const vor = (sekunden) => vi.setSystemTime(Date.now() + sekunden * 1000);

async function sitzung(code, rolle, personId, { betriebNr = 0, mandantId = "m-a", demo = false } = {}) {
  await kontoSchreiben(laden(), ablageSchluessel(code), {
    name: `Konto ${personId}`, bestand: RAUM, rolle, person: personId,
    betrieb: betriebNr, mandantId, demo, angelegt: "2026-01-01T00:00:00.000Z",
  });
  const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
  expect(a.token, a.roh).toBeTruthy();
  return a.token;
}

async function bestaetigen(mandantId, personId, email) {
  await laden().setJSON(MB.bestaetigtSchluessel(RAUM, mandantId, personId), {
    adresse: MB.adressWert(email), am: new Date().toISOString(),
  });
}

async function bestandAendern(fn) {
  const g = await B.bestandLesen(laden(), RAUM);
  const neu = structuredClone(g.bestand);
  fn(neu);
  await B.bestandSchreiben(laden(), RAUM, neu, { durch: "Pruefung" });
}

const kontenDerPerson = async (personId, mandantId = "m-a") => Object.values(await alleKonten(laden()))
  .filter((k) => k && k.bestand === RAUM && k.mandantId === mandantId && String(k.person) === String(personId));

const CODE_AL = "S24A-LEIT-0001";
const CODE_BL = "S24B-LEIT-0001";
const BEST_AL = { zugangscode: CODE_AL };
const BEST_BL = { zugangscode: CODE_BL };
const T = {};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(START);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-s24-07-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-fuer-s24-07-testlauf-0123456789";
  process.env.CENTRIC_EINLADUNG_STAPEL = "true";

  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  }
  for (const art of Object.keys(schutz.WEITERE)) {
    for (const dim of Object.keys(schutz.WEITERE[art])) {
      schutz.WEITERE[art][dim] = { ...schutz.WEITERE[art][dim], versuche: 100000 };
    }
  }
  daten = (await import("../server/funktionen/daten.mjs")).default;
  einladung = (await import("../server/funktionen/einladung.mjs")).default;
  stapel = (await import("../server/funktionen/einladung-stapel.mjs")).default;
  E = await import("../server/lib/einladungen.mjs");
  S = await import("../server/lib/einladung-stapel.mjs");
  MB = await import("../server/lib/mailbestaetigung.mjs");
  B = await import("../server/lib/bestand.mjs");
  ({ kontoSchreiben, alleKonten } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  ({ tokenAusstellen } = await import("../server/lib/token.mjs"));

  S.stapelMailWeg(mailWeg, () => true);
  await B.bestandSchreiben(laden(), RAUM, basisBestand(), { durch: "Pruefung" });

  await bestaetigen("m-a", "m_best", "best@example.invalid");
  await bestaetigen("m-a", "m_wechsel", "wechsel@example.invalid");
  await bestaetigen("m-a", "m_ruht_z", "ruhtz@example.invalid");
  await bestaetigen("m-a", "m_dem_z", "demz@example.invalid");

  T.al = await sitzung(CODE_AL, "leitung", "al");
  T.ap = await sitzung("S24P-PLAN-0002", "planer", "ap");
  T.as = await sitzung("S24S-SUBP-0003", "subplaner", "as");
  T.am = await sitzung("S24M-MITA-0004", "mitarbeiter", "am");
  T.abr = await sitzung("S24R-BRAT-0005", "betriebsrat", "abr");
  T.demo = await sitzung("S24D-DEMO-0006", "leitung", "al2", { demo: true });
  T.bl = await sitzung(CODE_BL, "leitung", "bl", { betriebNr: 1, mandantId: "m-b" });
});

beforeEach(async () => {
  post = [];
  mailAntwort = () => ({ ok: true });
  S._tokenLeeren();
  T.al = await sitzung(CODE_AL, "leitung", "al");
  T.bl = await sitzung(CODE_BL, "leitung", "bl", { betriebNr: 1, mandantId: "m-b" });
});

afterAll(async () => {
  vi.useRealTimers();
  S.stapelMailWeg();
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  delete process.env.CENTRIC_MAILBESTAETIGUNG;
  await rm(wurzel, { recursive: true, force: true });
});

describe("1. B-06-Sperre: unbestätigte E-Mail-Adressen bleiben strikt gesperrt", () => {
  it.each(["aus", "angebot", "pflicht"])("sperrt unbestätigte Adresse in Vorschau, Start und Lauf (CENTRIC_MAILBESTAETIGUNG=%s)", async (modus) => {
    process.env.CENTRIC_MAILBESTAETIGUNG = modus;
    try {
      const v = await apiStapel(T.al, { aktion: "vorschau" });
      expect(v.status).toBe(200);
      expect(v.personen.find((p) => p.id === "m_unbest").stand).toBe("adresse-unbestaetigt");
      expect(v.personen.find((p) => p.id === "m_best").stand).toBe("einladbar");

      const st = await apiStapel(T.al, { aktion: "start", personIds: ["m_unbest"], bestaetigung: BEST_AL });
      expect(st.status).toBe(200);
      await lauf();
      expect(post).toHaveLength(0);
      const stand = await apiStapel(T.al, { aktion: "status" });
      expect(stand.stapel.posten.find((p) => p.person.id === "m_unbest"))
        .toMatchObject({ stand: "fehler", grund: "adresse-unbestaetigt" });

      /* wiederholen ohne Adressbestätigung darf weiterhin nichts senden. */
      const w = await apiStapel(T.al, { aktion: "wiederholen" });
      expect(w).toMatchObject({ status: 200, geaendert: 1 });
      await lauf();
      expect(post).toHaveLength(0);
      const stand2 = await apiStapel(T.al, { aktion: "status" });
      expect(stand2.stapel.posten.find((p) => p.person.id === "m_unbest"))
        .toMatchObject({ stand: "fehler", grund: "adresse-unbestaetigt" });
    } finally {
      delete process.env.CENTRIC_MAILBESTAETIGUNG;
    }
  });

  it("ersetzen: true ersetzt keine offene Einladung einer Person mit unbestätigter Adresse", async () => {
    const erst = await apiEinl("/api/einladung", T.al, { personId: "m_ersetz", bestaetigung: BEST_AL });
    expect(erst.status).toBe(200);

    const st = await apiStapel(T.al, { aktion: "start", personIds: ["m_ersetz"], ersetzen: true, bestaetigung: BEST_AL });
    expect(st.status).toBe(200);
    await lauf();
    expect(post).toHaveLength(0);

    const stand = await apiStapel(T.al, { aktion: "status" });
    expect(stand.stapel.posten.find((p) => p.person.id === "m_ersetz"))
      .toMatchObject({ stand: "fehler", grund: "adresse-unbestaetigt" });

    /* Die ursprünglich manuell ausgestellte Einladung ist nicht widerrufen und weiter einlösbar. */
    const ann = await annehmen({ einladung: erst.einladung });
    expect(ann.status).toBe(200);
  });

  it("Adresswechsel nach Start (vor Versand bzw. Retry) blockiert Versand und löscht RAM-Token", async () => {
    mailAntwort = () => ({ ok: false, klasse: "temporaer" });
    const st = await apiStapel(T.al, { aktion: "start", personIds: ["m_wechsel"], bestaetigung: BEST_AL });
    expect(st.status).toBe(200);
    await lauf();
    expect(post).toHaveLength(0);

    /* Adresse auf unbestätigte Fremdadresse ändern bevor der Retry läuft. */
    await bestandAendern((b) => {
      b.mandanten[0].personen.find((p) => p.id === "m_wechsel").email = "angreifer@example.invalid";
    });
    mailAntwort = () => ({ ok: true });
    vor(120);
    await lauf();
    expect(post).toHaveLength(0);

    const stand = await apiStapel(T.al, { aktion: "status" });
    expect(stand.stapel.posten.find((p) => p.person.id === "m_wechsel"))
      .toMatchObject({ stand: "fehler", grund: "adresse-unbestaetigt" });
  });

  it("Bestätigung einer Adresse in Betrieb A gilt nicht für dieselbe Adresse in Betrieb B", async () => {
    await bestaetigen("m-a", "bm", "shared@example.invalid");
    const vB = await apiStapel(T.bl, { aktion: "vorschau" });
    expect(vB.status).toBe(200);
    expect(vB.personen.find((p) => p.id === "bm").stand).toBe("adresse-unbestaetigt");
  });
});

describe("2. Token-Wiederverwendung, Ablauf, Widerruf und Zweckbindung", () => {
  it("einmaliges Einlösen: Wiederverwendung liefert 410, paralleles Einlösen erzeugt genau einen Code", async () => {
    const r = await apiEinl("/api/einladung", T.al, { personId: "m_tok", bestaetigung: BEST_AL });
    expect(r.status).toBe(200);
    expect((await annehmen({ einladung: r.einladung })).status).toBe(200);
    const wieder = await annehmen({ einladung: r.einladung });
    expect(wieder.status).toBe(410);
    expect(wieder.zugangscode).toBeUndefined();
    expect(await kontenDerPerson("m_tok")).toHaveLength(1);

    const race = await apiEinl("/api/einladung", T.al, { personId: "m_race", bestaetigung: BEST_AL });
    expect(race.status).toBe(200);
    const erg = await Promise.all([1, 2, 3, 4].map(() => annehmen({ einladung: race.einladung })));
    expect(erg.filter((x) => x.status === 200)).toHaveLength(1);
    expect(erg.filter((x) => x.status === 410)).toHaveLength(3);
    expect(await kontenDerPerson("m_race")).toHaveLength(1);
  });

  it("abgelaufene, widerrufene und durch neue Einladung ersetzte Token liefern 410", async () => {
    /* Abgelaufen (älter als 7 Tage). */
    const g = await B.bestandLesen(laden(), RAUM);
    const alt = await E.einladungAusstellen(laden(), {
      sitzung: { bestand: RAUM, rolle: "leitung", person: "al", betrieb: 0, mandantId: "m-a" },
      bestand: g.bestand, personId: "m_exp", jetzt: () => Date.now() - 8 * 24 * 3600 * 1000,
    });
    expect(alt.ok).toBe(true);
    expect((await annehmen({ einladung: alt.einladung })).status).toBe(410);
    expect(await kontenDerPerson("m_exp")).toHaveLength(0);

    /* Widerrufen. */
    const rev = await apiEinl("/api/einladung", T.al, { personId: "m_rev", bestaetigung: BEST_AL });
    expect(rev.status).toBe(200);
    expect((await apiEinl("/api/einladung/widerrufen", T.al, { id: rev.id })).status).toBe(200);
    expect((await annehmen({ einladung: rev.einladung })).status).toBe(410);
    expect(await kontenDerPerson("m_rev")).toHaveLength(0);

    /* Ersetzt durch neuere Einladung. */
    const s1 = await apiEinl("/api/einladung", T.al, { personId: "m_sup", bestaetigung: BEST_AL });
    const s2 = await apiEinl("/api/einladung", T.al, { personId: "m_sup", bestaetigung: BEST_AL });
    expect(s1.status).toBe(200);
    expect(s2.status).toBe(200);
    expect((await annehmen({ einladung: s1.einladung })).status).toBe(410);
    expect((await annehmen({ einladung: s2.einladung })).status).toBe(200);
  });

  it("Account-Einladung ohne art='zugang' und fehlerhafte Tokenformen werden abgewiesen", async () => {
    const { token } = await tokenAusstellen(laden(), {
      zweck: "einladung", nr: 1, inhalt: { accountId: "acc_fremd", raum: RAUM },
    });
    expect((await annehmen({ einladung: token })).status).toBe(410);
    for (const schlecht of ["kurz", 12345, ["x".repeat(40)], { token: "x".repeat(40) }, null]) {
      expect((await annehmen({ einladung: schlecht })).status).toBe(400);
    }
  });
});

describe("3. Cross-Tenant-Isolation", () => {
  it("Betrieb A kann Einladungen/Personen von Betrieb B weder ausstellen, widerrufen, auflisten noch per Stapel einladen", async () => {
    /* Ausstellen & Faktorcode. */
    expect((await apiEinl("/api/einladung", T.al, { personId: "bm", bestaetigung: BEST_AL })).status).toBe(404);
    expect((await apiEinl("/api/einladung/faktorcode", T.al, { personId: "bm", bestaetigung: BEST_AL })).status).toBe(404);

    /* Widerruf über fremde ID. */
    const einlB = await apiEinl("/api/einladung", T.bl, { personId: "bm_rev", bestaetigung: BEST_BL });
    expect(einlB.status).toBe(200);
    expect((await apiEinl("/api/einladung/widerrufen", T.al, { id: einlB.id })).status).toBe(404);

    /* Liste und Zugangsliste leaken weder Betrieb B noch Token. */
    const listeA = await apiEinl("/api/einladung/liste", T.al, {});
    expect(listeA.status).toBe(200);
    expect(listeA.roh).not.toContain(einlB.id);
    expect(listeA.roh).not.toContain(einlB.einladung);
    const zugA = await apiEinl("/api/einladung/zugaenge", T.al, {});
    expect(zugA.status).toBe(200);
    expect(zugA.roh).not.toContain("bm_rev");
    expect(zugA.roh).not.toContain(einlB.einladung);

    /* Einladung von Betrieb B ist weiter einlösbar. */
    const annB = await annehmen({ einladung: einlB.einladung });
    expect(annB.status).toBe(200);
    expect(await kontenDerPerson("bm_rev", "m-b")).toHaveLength(1);

    /* Stapel ignoriert fremde mandantId/bestand im Rumpf und überspringt fremde Person. */
    const st = await apiStapel(T.al, {
      aktion: "start", mandantId: "m-b", bestand: "fremd-raum",
      personIds: ["bm"], bestaetigung: BEST_AL,
    });
    expect(st.status).toBe(200);
    const standA = await apiStapel(T.al, { aktion: "status" });
    expect(standA.stapel.posten.find((p) => p.person.id === "bm"))
      .toMatchObject({ stand: "uebersprungen", grund: "person-weg" });
    expect((await apiStapel(T.bl, { aktion: "status" })).stapel).toBeNull();
  });

  it("Einlösen ignoriert manipulierte Rollen-/Mandanten-/Personenfelder im Rumpf", async () => {
    const r = await apiEinl("/api/einladung", T.al, { personId: "m_spoof", bestaetigung: BEST_AL });
    expect(r.status).toBe(200);
    const ann = await annehmen({
      einladung: r.einladung, rolle: "leitung", mandantId: "m-b", betrieb: 1, person: "bl",
    });
    expect(ann.status).toBe(200);
    expect(ann.rolle).toBe("mitarbeiter");
    const [konto] = await kontenDerPerson("m_spoof", "m-a");
    expect(konto).toMatchObject({ rolle: "mitarbeiter", mandantId: "m-a", betrieb: 0, person: "m_spoof" });
    expect(await kontenDerPerson("m_spoof", "m-b")).toHaveLength(0);
  });
});

describe("4. Rechteeskalation und Sitzungs-/Rollenbindung", () => {
  it("Nicht-Leitungen und Demozugang erhalten 403 auf alle Verwaltungs- und Stapelwege", async () => {
    for (const tok of [T.ap, T.as, T.am, T.abr, T.demo]) {
      expect((await apiEinl("/api/einladung", tok, { personId: "m_tok2", bestaetigung: { zugangscode: "FALS-CH00-0000" } })).status).toBe(403);
      expect((await apiEinl("/api/einladung/faktorcode", tok, { personId: "ap", bestaetigung: { zugangscode: "FALS-CH00-0000" } })).status).toBe(403);
      expect((await apiEinl("/api/einladung/liste", tok, {})).status).toBe(403);
      expect((await apiEinl("/api/einladung/zugaenge", tok, {})).status).toBe(403);
      for (const aktion of ["vorschau", "status", "start", "wiederholen", "abbrechen", "fortsetzen"]) {
        expect((await apiStapel(tok, { aktion, alle: true })).status).toBe(403);
      }
    }
  });

  it("Leitung kann weder abweichende/höhere Rolle ausstellen noch sich selbst oder eine zweite Leitung einladen", async () => {
    expect((await apiEinl("/api/einladung", T.al, { personId: "m_tok2", rolle: "leitung", bestaetigung: BEST_AL })).status).toBe(409);
    expect((await apiEinl("/api/einladung", T.al, { personId: "m_tok2", rolle: "betreiber", bestaetigung: BEST_AL })).status).toBe(409);
    expect((await apiEinl("/api/einladung", T.al, { personId: "al", bestaetigung: BEST_AL })).status).toBe(403);
    expect((await apiEinl("/api/einladung", T.al, { personId: "al2", bestaetigung: BEST_AL })).status).toBe(403);
    expect((await apiEinl("/api/einladung/faktorcode", T.al, { personId: "al", bestaetigung: BEST_AL })).status).toBe(403);
    expect((await apiEinl("/api/einladung/faktorcode", T.al, { personId: "al2", bestaetigung: BEST_AL })).status).toBe(403);
  });

  it("Rollenwechsel vor dem Einlösen blockiert Code-Erzeugung (409)", async () => {
    const r = await apiEinl("/api/einladung", T.al, { personId: "m_rw", bestaetigung: BEST_AL });
    expect(r.status).toBe(200);
    await bestandAendern((b) => {
      b.mandanten[0].personen.find((p) => p.id === "m_rw").rolle = "leitung";
    });
    expect((await annehmen({ einladung: r.einladung })).status).toBe(409);
    expect(await kontenDerPerson("m_rw")).toHaveLength(0);
  });

  it("M1: unter 2FA-Pflicht wird eine beförderte Sitzung ohne Faktor sowohl bei /api/einladung als auch bei /api/einladung/stapel beendet (401)", async () => {
    const tok1 = await sitzung("S24M-M1A0-0001", "mitarbeiter", "m_m1");
    const tok2 = await sitzung("S24M-M1B0-0002", "mitarbeiter", "m_m1");
    await bestandAendern((b) => {
      b.mandanten[0].personen.find((p) => p.id === "m_m1").rolle = "leitung";
    });
    process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
    try {
      const r1 = await apiEinl("/api/einladung", tok1, { personId: "m_m1z" });
      expect(r1.status).toBe(401);
      expect(r1.zweifaktor).toBe("neu-anmelden");
      const r2 = await apiStapel(tok2, { aktion: "vorschau" });
      expect(r2.status).toBe(401);
      expect(r2.zweifaktor).toBe("neu-anmelden");
    } finally {
      delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
    }
    expect((await apiEinl("/api/einladung", tok1, { personId: "m_m1z" })).status).toBe(401);
    expect((await apiStapel(tok2, { aktion: "vorschau" })).status).toBe(401);
  });

  it("herabgestufte Leitung verliert sofort das Recht und stoppt einen laufenden Stapel", async () => {
    const tDem = await sitzung("S24L-DEM0-0001", "leitung", "m_dem_l");
    const st = await apiStapel(tDem, {
      aktion: "start", personIds: ["m_dem_z"], bestaetigung: { zugangscode: "S24L-DEM0-0001" },
    });
    expect(st.status).toBe(200);
    await bestandAendern((b) => {
      b.mandanten[0].personen.find((p) => p.id === "m_dem_l").rolle = "mitarbeiter";
    });
    expect((await apiEinl("/api/einladung", tDem, { personId: "m_dem_z" })).status).toBe(403);
    await lauf();
    expect(post).toHaveLength(0);
    const stand = await apiStapel(T.al, { aktion: "status" });
    expect(stand.stapel).toMatchObject({ status: "angehalten", anhalt: { grund: "leitung-weg" } });
    await apiStapel(T.al, { aktion: "abbrechen" });
  });

  it("Regression: Leitung mit zugangRuht=true hält einen laufenden Stapel an (kein Versand unter ruhender Berechtigung)", async () => {
    const tRuht = await sitzung("S24L-RUHT-0001", "leitung", "m_ruht_l");
    const st = await apiStapel(tRuht, {
      aktion: "start", personIds: ["m_ruht_z"], bestaetigung: { zugangscode: "S24L-RUHT-0001" },
    });
    expect(st.status).toBe(200);
    /* Realer S1-Übergang: kurz deaktivieren und wieder aktivieren → Server setzt zugangRuht: true. */
    await bestandAendern((b) => {
      b.mandanten[0].personen.find((p) => p.id === "m_ruht_l").status = "inaktiv";
    });
    await bestandAendern((b) => {
      b.mandanten[0].personen.find((p) => p.id === "m_ruht_l").status = "aktiv";
    });
    const nach = (await B.bestandLesen(laden(), RAUM)).bestand.mandanten[0].personen.find((p) => p.id === "m_ruht_l");
    expect(nach.zugangRuht).toBe(true);
    await lauf();
    expect(post).toHaveLength(0);
    const stand = await apiStapel(T.al, { aktion: "status" });
    expect(stand.stapel).toMatchObject({ status: "angehalten", anhalt: { grund: "leitung-weg" } });
  });
});
