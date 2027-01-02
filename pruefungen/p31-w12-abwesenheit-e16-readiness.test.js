/* ==========================================================================
   P31-W12 — Readiness-Verifikation § 5 & § 7 (Abwesenheit, Krankmeldung,
   Einladung & E-16 Zwei-Faktor-Bereitschaft)

   Prüft end-to-end (Handler + reine Module + UI-Logik) mit isoliertem
   Temp-Store, fester Uhr und gemocktem Mailversand (kein Netz, kein Push):
     - 03.01  Bestätigung der E-Mail-Adresse (Z19 / E-9) + Versand-Guard
     - 03.07  Stapeleinladung (Z7 / Z14) + Adressbestätigungspflicht + Reserve
     - 24.04  Urlaubskonto, Urlaubsfristen, Verfall & Resturlaub-Hinweise
     - 25.01  Krankmeldung erfassen, Vier-Augen, Rückzug & Demo-Leerstand
     - 25.02  Offene Fälle, Klärungsmarkierung, Ersatzvorschlag & Lückenerkennung
     - PB-26  Abwesenheiten inkl. Mutterschutz-Schutzprüfung & Server-Hoheit
     - 69     E-16 2FA-Bereitschaft (zweifaktorBereitschaft) ohne Aussperrrisiko
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const postMock = vi.hoisted(() => ({ mails: [] }));
vi.mock("../server/lib/post.mjs", async (original) => ({
  ...(await original()),
  sendeMail: async (an, betreff, text) => {
    postMock.mails.push({ an, betreff, text });
    return { ok: true, trocken: true };
  },
}));

vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });

const WIRT = "127.0.0.1:3000";
const EIGEN = `http://${WIRT}`;
const PASSWORT = ["Wachdienst", "Sonne", "1984"].join("-");
const T0 = Date.UTC(2026, 11, 25, 9, 0, 15); // 2026-12-25T09:00:15Z

let wurzel;
let getStore;
let datenHandler;
let zustellungHandler;
let einladungHandler;
let stapelHandler;
let kontoHandler;
let KEKS;
let B;
let A;
let P;
let K;
let R;
let MB;
let ES;
let UK;
let UF;
let RU;
let KM;
let KL;
let AK;
let SP;
let ABW_WEITERE;
let BZ;
let ZF;
let KF;
let ZB;
let ZE;
let REG;
let PROV;
let demobestand;
let urlaubsfristen;
let halbtagLage;
let KrankmeldungenOffen;
let krankSchritteFuer;

let zaehler = 0;
let jetzt = T0;

const uhr = (ms) => {
  jetzt = ms;
  vi.setSystemTime(ms);
};
const weiter = (sek = 30) => uhr(jetzt + sek * 1000);
const laden = () => getStore({ name: "centric", consistency: "strong" });
const arbeitAblage = () => getStore({ name: "centric-sitzungen", consistency: "strong" });
const herkunft = () => `10.91.${Math.floor(++zaehler / 250) + 1}.${(zaehler % 250) + 1}`;
const totp = (b32) => ZF.hotp(ZF.base32Dekodieren(b32), ZF.schrittZu(jetzt));

async function anfrage(handler, pfad, { methode = "POST", rumpf, token = null, keks = null } = {}) {
  const kopf = { host: WIRT, origin: EIGEN, "x-forwarded-for": herkunft() };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  if (keks) kopf.cookie = `${KEKS}=${keks}`;
  const res = await handler(
    new Request(`${EIGEN}${pfad}`, {
      method: methode,
      headers: kopf,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }),
    }),
    {},
  );
  const text = await res.text();
  let daten = {};
  try { daten = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, headers: res.headers, text, daten };
}

const person = (id, rolle, einheit = "e1", extra = {}) => ({
  id,
  vorname: `Vor${id}`,
  nachname: `Nach${id}`,
  rolle,
  bereich: einheit,
  status: "aktiv",
  eintritt: "2020-01-01",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }],
  qualifikationen: [],
  urlaubsanspruch: 30,
  urlaubsuebertrag: 0,
  ...extra,
});

async function sitzungMitCode(raum, code, rolle, personId, mandantId, betrieb = 0) {
  await K.kontoSchreiben(laden(), R.ablageSchluessel(code), {
    name: `${rolle} ${personId}`,
    bestand: raum,
    rolle,
    person: personId,
    betrieb,
    mandantId,
    demo: false,
    angelegt: "2026-01-01T00:00:00.000Z",
  });
  const res = await anfrage(datenHandler, "/api/anmelden", { rumpf: { zugangscode: code } });
  expect(res.status, res.text).toBe(200);
  expect(res.daten.token).toBeTruthy();
  return res.daten.token;
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  uhr(T0);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p31-w12-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = ["pfeffer", "p31", "w12", "abwesenheit", "e16", "0123456789"].join("-");
  process.env.CENTRIC_ZUSTELL_BACKOFF = "0,0";
  delete process.env.REDIS_REST_URL;
  delete process.env.REDIS_REST_TOKEN;
  delete process.env.CENTRIC_MAILBESTAETIGUNG;
  delete process.env.CENTRIC_EINLADUNG_STAPEL;
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  delete process.env.CENTRIC_TESTRAUM_MAIL;

  ({ getStore } = await import("../server/lib/ablage.mjs"));
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    if (art === "einladung" || art === "einladung-nachweis") continue;
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  }
  schutz.WEITERE["anmelden-konto"] = { ziel: { versuche: 100000, fenster: 300 }, gesamt: { versuche: 100000, fenster: 300 } };
  schutz.NOTGRENZEN["anmelden-konto"] = { versuche: 100000, fenster: 300, gesamt: 100000 };

  datenHandler = (await import("../server/funktionen/daten.mjs")).default;
  zustellungHandler = (await import("../server/funktionen/zustellung.mjs")).default;
  einladungHandler = (await import("../server/funktionen/einladung.mjs")).default;
  stapelHandler = (await import("../server/funktionen/einladung-stapel.mjs")).default;
  const anmMod = await import("../server/funktionen/anmeldung.mjs");
  kontoHandler = anmMod.default;
  KEKS = anmMod.COOKIE;

  B = await import("../server/lib/bestand.mjs");
  A = await import("../server/lib/accounts.mjs");
  P = await import("../server/lib/passwoerter.mjs");
  K = await import("../server/lib/konten.mjs");
  R = await import("../server/lib/codes.mjs");
  MB = await import("../server/lib/mailbestaetigung.mjs");
  ES = await import("../server/lib/einladung-stapel.mjs");
  UK = await import("../server/lib/urlaubskonto.mjs");
  UF = await import("../server/lib/urlaubsfristen.mjs");
  RU = await import("../server/lib/resturlaub-hinweise.mjs");
  KM = await import("../server/lib/krankmeldung.mjs");
  KL = await import("../server/lib/klaerung.mjs");
  AK = await import("../server/lib/ausfallkette.mjs");
  SP = await import("../server/lib/schutzpruefung.mjs");
  ({ ABW_WEITERE } = await import("../server/lib/engine/abwesenheitsarten.mjs"));
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  KF = await import("../server/lib/kontofaktor.mjs");
  ZB = await import("../server/lib/zweifaktor-bereitschaft.mjs");
  ZE = await import("../server/lib/zugangscode-ersteinrichtung.mjs");
  REG = await import("../server/lib/registrierung.mjs");
  PROV = await import("../server/lib/provisionierung.mjs");
  ({ demobestand, urlaubsfristen, halbtagLage } = await import("../src/lib/fachlogik.js"));
  ({ KrankmeldungenOffen, krankSchritteFuer } = await import("../src/ansichten/krankmeldungen-offen.jsx"));
});

afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CENTRIC_MAILBESTAETIGUNG;
  delete process.env.CENTRIC_EINLADUNG_STAPEL;
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  delete process.env.CENTRIC_TESTRAUM_MAIL;
  ES.stapelMailWeg();
  await rm(wurzel, { recursive: true, force: true });
});

beforeEach(() => {
  postMock.mails.length = 0;
  uhr(T0);
});

describe("03.01 — E-Mail-Bestätigung (E-9 / Z19) & Versand-Guard", () => {
  it("Schalter 'aus' -> 404; 'angebot'/'pflicht' -> Anfordern, Bestätigen, Quote & Adresswechsel-Invalidierung", async () => {
    const raum = "r-0301";
    const mandantId = "m-0301";
    await B.bestandSchreiben(laden(), raum, {
      version: 9,
      stand: 1,
      mandanten: [{
        id: mandantId,
        name: "Betrieb 0301",
        einheiten: [{ id: "e1", name: "Bereich 1" }],
        dienstarten: [{ id: "F", name: "Früh" }],
        personen: [
          person("l1", "leitung", "ALLE", { email: "leitung@example.invalid" }),
          person("a1", "mitarbeiter", "e1", { email: "anna@example.invalid" }),
          person("a2", "mitarbeiter", "e1", { email: "bob@example.invalid" }),
        ],
        abweichungen: {},
        abwesenheiten: [],
        nachrichten: [],
      }],
    }, { durch: "p31-w12" });

    const tokA1 = await sitzungMitCode(raum, "W12M-AAAA-0001", "mitarbeiter", "a1", mandantId);
    const tokL1 = await sitzungMitCode(raum, "W12M-LLLL-0002", "leitung", "l1", mandantId);

    delete process.env.CENTRIC_MAILBESTAETIGUNG;
    expect(MB.mailbestaetigungModus()).toBe("aus");
    expect((await anfrage(zustellungHandler, "/zustellung/mailbestaetigung", { methode: "GET", token: tokA1 })).status).toBe(404);

    process.env.CENTRIC_MAILBESTAETIGUNG = "angebot";
    const st0 = await anfrage(zustellungHandler, "/zustellung/mailbestaetigung", { methode: "GET", token: tokA1 });
    expect(st0.status).toBe(200);
    expect(st0.daten).toMatchObject({ modus: "angebot", adresse: true, bestaetigt: false, ausstehend: false });

    const anf = await anfrage(zustellungHandler, "/zustellung/mailbestaetigung/anfordern", { token: tokA1 });
    expect(anf.status).toBe(200);
    expect(postMock.mails).toHaveLength(1);
    const code = (/Bestätigungscode: ([A-Z0-9-]+)/.exec(postMock.mails[0].text) || [])[1];
    expect(code).toBeTruthy();
    expect(anf.text).not.toContain(code);
    expect(postMock.mails[0].text).not.toContain("Betrieb 0301");

    const einl = await anfrage(zustellungHandler, "/zustellung/mailbestaetigung/bestaetigen", {
      token: tokA1,
      rumpf: { code },
    });
    expect(einl.status).toBe(200);

    const stL = await anfrage(zustellungHandler, "/zustellung/mailbestaetigung", { methode: "GET", token: tokL1 });
    expect(stL.status).toBe(200);
    expect(stL.daten.quote).toEqual({ mitAdresse: 3, unbestaetigt: 2 });

    expect(await MB.adresseBestaetigt(laden(), raum, mandantId, "a1", "anna@example.invalid")).toBe(true);
    expect(await MB.adresseBestaetigt(laden(), raum, mandantId, "a1", "anna-neu@example.invalid")).toBe(false);
  });

  it("CENTRIC_MAILBESTAETIGUNG=pflicht ohne Pfeffer in Produktion fällt sicher auf 'angebot' zurück; mit Pfeffer wird unbestätigte Mail übersprungen", async () => {
    const { zustellen, statusSchluessel } = await import("../server/lib/versand.mjs");
    const envAlt = process.env.NODE_ENV;
    const pfAlt = process.env.CENTRIC_PFEFFER;
    try {
      process.env.CENTRIC_MAILBESTAETIGUNG = "pflicht";
      process.env.NODE_ENV = "production";
      delete process.env.CENTRIC_PFEFFER;
      expect(MB.mailbestaetigungOhnePfeffer()).toBe(true);
      expect(MB.mailbestaetigungModus()).toBe("angebot");
      expect(MB.mailbestaetigungWarnung()).toMatch(/CENTRIC_PFEFFER fehlt/);
    } finally {
      if (envAlt === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = envAlt;
      process.env.CENTRIC_PFEFFER = pfAlt;
    }

    process.env.CENTRIC_MAILBESTAETIGUNG = "pflicht";
    process.env.RESEND_API_KEY = ["test", "resend", "p31w12"].join("-");
    process.env.CENTRIC_ABSENDER = "CENTRIC <noreply@example.invalid>";
    const raum = "r-0301-versand";
    const mandantId = "m-0301-v";
    const m = {
      id: mandantId,
      name: "Versand Test",
      einheiten: [{ id: "e1" }],
      personen: [
        person("p_ok", "mitarbeiter", "e1", { email: "ok@example.invalid" }),
        person("p_no", "mitarbeiter", "e1", { email: "no@example.invalid" }),
      ],
      nachrichten: [
        { id: "n-ok", personId: "p_ok", art: "krankmeldungEingegangen", titel: "T", text: "X", erstellt: new Date(jetzt).toISOString() },
        { id: "n-no", personId: "p_no", art: "krankmeldungEingegangen", titel: "T", text: "X", erstellt: new Date(jetzt).toISOString() },
      ],
    };
    await laden().setJSON(MB.bestaetigtSchluessel(raum, mandantId, "p_ok"), {
      adresse: MB.adressWert("ok@example.invalid"),
      am: new Date(jetzt).toISOString(),
    });
    await zustellen(laden(), { raum, bestand: { version: 9, stand: 1, mandanten: [m] }, m, ids: ["n-ok", "n-no"], jetzt });
    expect(await laden().get(statusSchluessel(raum, mandantId, "n-no", "mail"), { type: "json" }))
      .toMatchObject({ status: "uebersprungen", grund: "unbestaetigt" });
    expect(await laden().get(statusSchluessel(raum, mandantId, "n-ok", "mail"), { type: "json" }))
      .toMatchObject({ status: "gesendet" });
    delete process.env.RESEND_API_KEY;
    delete process.env.CENTRIC_ABSENDER;
  });
});

describe("03.07 — Stapeleinladung (Z7 / Z14)", () => {
  it("Schalter-Gate, RBAC, Adressbestätigungspflicht, Stapel-Lauf & Demo-Vorschau", async () => {
    delete process.env.CENTRIC_EINLADUNG_STAPEL;
    expect(ES.vorschauGrund("demo-1", { id: "m1" })).toBe("demo");

    process.env.CENTRIC_EINLADUNG_STAPEL = "true";
    delete process.env.CENTRIC_MAILBESTAETIGUNG; // Adressbestätigungspflicht gilt beim Stapel immer!

    const gesendet = [];
    ES.stapelMailWeg(async (an, betreff, text) => {
      gesendet.push({ an, betreff, text });
      return { ok: true };
    }, () => true);

    const raum = "r-stapel-0307";
    const mandantId = "m-a";
    await B.bestandSchreiben(laden(), raum, {
      version: 9,
      stand: 1,
      mandanten: [
        {
          id: mandantId,
          name: "Stapel Betrieb A",
          einheiten: [{ id: "e1" }],
          dienstarten: [{ id: "F", name: "F" }],
          personen: [
            person("l1", "leitung", "ALLE", { email: "l1@example.invalid" }),
            person("p1", "planer", "ALLE", { email: "p1@example.invalid" }),
            person("m_ok", "mitarbeiter", "e1", { email: "mok@example.invalid" }),
            person("m_unb", "mitarbeiter", "e1", { email: "munb@example.invalid" }),
            person("m_leer", "mitarbeiter", "e1", { email: null }),
          ],
        },
        {
          id: "m-b",
          name: "Stapel Betrieb B",
          einheiten: [{ id: "e1" }],
          dienstarten: [{ id: "F", name: "F" }],
          personen: [person("b_l1", "leitung", "ALLE")],
        },
      ],
    }, { durch: "p31-w12" });

    await laden().setJSON(MB.bestaetigtSchluessel(raum, mandantId, "m_ok"), {
      adresse: MB.adressWert("mok@example.invalid"),
      am: new Date(jetzt).toISOString(),
    });

    const tokL1 = await sitzungMitCode(raum, "W12S-LEIT-0001", "leitung", "l1", mandantId, 0);
    const tokP1 = await sitzungMitCode(raum, "W12S-PLAN-0002", "planer", "p1", mandantId, 0);

    // Planer darf keine Stapeleinladung ausführen (403 fail-closed)
    const rPlaner = await anfrage(stapelHandler, "/api/einladung/stapel", {
      token: tokP1,
      rumpf: { aktion: "vorschau" },
    });
    expect(rPlaner.status).toBe(403);

    // Vorschau der Leitung klassifiziert einladbar vs. adresse-unbestaetigt vs. keine-adresse
    const rVor = await anfrage(stapelHandler, "/api/einladung/stapel", {
      token: tokL1,
      rumpf: { aktion: "vorschau" },
    });
    expect(rVor.status).toBe(200);
    const staende = Object.fromEntries(rVor.daten.personen.map((p) => [p.id, p.stand]));
    expect(staende.m_ok).toBe("einladbar");
    expect(staende.m_unb).toBe("adresse-unbestaetigt");
    expect(staende.m_leer).toBe("keine-adresse");

    // Start mit frischer Bestätigung
    const rStart = await anfrage(stapelHandler, "/api/einladung/stapel", {
      token: tokL1,
      rumpf: {
        aktion: "start",
        personIds: ["m_ok", "m_unb", "m_leer"],
        bestaetigung: { zugangscode: "W12S-LEIT-0001" },
      },
    });
    expect(rStart.status, rStart.text).toBe(200);
    expect(rStart.daten.id).toBeTruthy();

    // Warteschlange abarbeiten
    for (let i = 0; i < 6; i++) {
      weiter(5);
      await ES.stapelLauf(laden());
    }

    const rStand = await anfrage(stapelHandler, "/api/einladung/stapel", {
      token: tokL1,
      rumpf: { aktion: "status" },
    });
    expect(rStand.status).toBe(200);
    expect(rStand.daten.stapel.status).toBe("fertig");
    expect(rStand.daten.stapel.zaehler).toMatchObject({ gesendet: 1, fehler: 2, wartet: 0 });
    expect(gesendet).toHaveLength(1);
    expect(gesendet[0].an).toBe("mok@example.invalid");
    expect(rStand.text).not.toContain("#einladung=");
  });
});

describe("24.04 — Urlaubskonto, Fristen, Verfall & Resturlaub-Hinweise", () => {
  it("VERFALL_FESTSTELLUNG_AN, Fristen-Rechte, Berliner Kenntnisnahme, Verfall & Resturlaub-Schutz", () => {
    expect(UK.VERFALL_FESTSTELLUNG_AN).toBe(true);

    const basis = {
      id: "m-2404",
      name: "Urlaub Haus",
      einheiten: [{ id: "e1", name: "E1" }],
      dienstarten: [{ id: "F", name: "Früh" }],
      personen: [
        person("l1", "leitung", "ALLE"),
        person("p1", "planer", "ALLE"),
        person("a1", "mitarbeiter", "e1"),
      ],
      abweichungen: {},
      abwesenheiten: [],
      nachrichten: [],
      einstellungen: {},
    };
    const darfRolle = (r) => (recht) => {
      if (r === "leitung") return true;
      if (r === "planer") return recht !== "org.edit";
      return false;
    };

    // Einstellung nur org.edit (Planer -> 403)
    const fPlaner = UK.urlaubskontoAktion(
      basis,
      { aktion: "einstellung", einstellung: { ab: 2026 } },
      { personId: "p1", name: "Plan", rolle: "planer" },
      darfRolle("planer"),
      { jetzt: new Date(jetzt), heute: "2026-12-25", fristen: urlaubsfristen, arbeitstag: halbtagLage },
    );
    expect(fPlaner).toMatchObject({ status: 403 });

    const ein = UK.urlaubskontoAktion(
      basis,
      { aktion: "einstellung", einstellung: { ab: 2026, tilgung: "gesetzlichZuerst", hinweisVorlaufTage: 92 } },
      { personId: "l1", name: "Leit", rolle: "leitung" },
      darfRolle("leitung"),
      { jetzt: new Date(jetzt), heute: "2026-12-25", fristen: urlaubsfristen, arbeitstag: halbtagLage },
    );
    expect(ein.mandant.einstellungen.urlaubsfristen.ab).toBe(2026);

    // Ohne Hinweis/Kenntnisnahme ist Verfall am 05.01.2027 gesperrt (409)
    const mFrist = {
      ...ein.mandant,
      urlaubskonten: {
        a1: {
          ereignisse: [
            { id: "auf-1", typ: "aufteilung", am: "2026-01-10T09:00:00.000Z", jahr: 2026, tage: { mindest: 20 } },
          ],
        },
      },
    };
    const verfallOhne = UK.urlaubskontoAktion(
      mFrist,
      { aktion: "ereignis", personId: "a1", ereignis: { typ: "verfall", jahr: 2026, art: "mindest", fristEnde: "2026-12-31", tage: 2, begruendung: "Test" } },
      { personId: "l1", name: "Leit", rolle: "leitung" },
      darfRolle("leitung"),
      { jetzt: new Date("2027-01-05T10:00:00.000Z"), heute: "2027-01-05", fristen: urlaubsfristen, arbeitstag: halbtagLage },
    );
    expect(verfallOhne).toMatchObject({ status: 409 });

    // Sicht der Planung verbirgt fremde Konten hinter BEI_LEITUNG
    const sichtPlaner = UK.urlaubskontenSichtVoll(mFrist, "planer", "p1");
    expect(sichtPlaner.urlaubskonten.a1).toEqual(UK.BEI_LEITUNG);

    // Resturlaub-Modus Standard 'bestaetigung' & Testraum-Sperre auch bei CENTRIC_TESTRAUM_MAIL=ja
    expect(RU.resturlaubModus(basis)).toBe("bestaetigung");
    process.env.CENTRIC_TESTRAUM_MAIL = "ja";
    expect(RU.resturlaubHinweisNieHinaus("demo-pflege", basis, { art: "urlaubVerfaellt" })).toBe(true);
    delete process.env.CENTRIC_TESTRAUM_MAIL;
  });
});

describe("25.01, 25.02 & PB-26 — Krankmeldung, Rückzug, Klärung, Lückenerkennung, Mutterschutz & Demo-Lücke", () => {
  it("Demo-Seed erklärt 0 offene Krankmeldungen / 0 Rückzug-Buttons / Mutterschutz=false im Demo-Zustand", () => {
    const demo = demobestand();
    for (const m of demo.mandanten) {
      expect(m.krankmeldungen).toBeUndefined();
      expect(m.personen.some((p) => p.mutterschutz === true)).toBe(false);
    }
    const sitzDemo = { person: demo.mandanten[0].personen[0], mandant: demo.mandanten[0], rolle: "leitung" };
    expect(renderToStaticMarkup(h(KrankmeldungenOffen, { sitz: sitzDemo, akt: {} }))).toBe("");
  });

  it("End-to-End Krankmeldung: Melden -> Klärung & Ersatzvorschlag -> Rückzug & Endgültig -> Lückenerkennung", async () => {
    const raum = "r-2501";
    const mandantId = "m-2501";
    const tag = "2026-12-28";
    await B.bestandSchreiben(laden(), raum, {
      version: 9,
      stand: 1,
      mandanten: [{
        id: mandantId,
        name: "Krankenhaus Test",
        einheiten: [{ id: "e1", name: "Station 1" }, { id: "e2", name: "Station 2" }],
        dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", mindest: { mo_do: 2, fr: 2, sa: 1, so: 1 } }],
        qualifikationen: [],
        personen: [
          person("l1", "leitung", "ALLE"),
          person("p1", "planer", "ALLE"),
          person("s1", "subplaner", "e1"),
          person("s2", "subplaner", "e2"),
          person("a1", "mitarbeiter", "e1"),
          person("a2", "mitarbeiter", "e1"),
          person("a3", "mitarbeiter", "e1"),
        ],
        abweichungen: {
          [`a1|${tag}`]: "F",
          [`a2|${tag}`]: "F",
        },
        abwesenheiten: [],
        krankmeldungen: [],
        anfragen: [],
        nachrichten: [],
        erfassung: {},
        einstempeln: {},
        einspruenge: [],
        einstellungen: { maxFolge: 6 },
      }],
    }, { durch: "p31-w12" });

    const tokA1 = await sitzungMitCode(raum, "W12K-MA01-0001", "mitarbeiter", "a1", mandantId);
    const tokA2 = await sitzungMitCode(raum, "W12K-MA02-0002", "mitarbeiter", "a2", mandantId);
    const tokS1 = await sitzungMitCode(raum, "W12K-SV01-0003", "subplaner", "s1", mandantId);
    const tokS2 = await sitzungMitCode(raum, "W12K-SV02-0004", "subplaner", "s2", mandantId);
    const tokL1 = await sitzungMitCode(raum, "W12K-LE01-0005", "leitung", "l1", mandantId);

    // 1. Diagnosehinweis warnt weich, ohne zu sperren
    expect(KM.diagnoseHinweis("Fieber und Grippe")).toBe(KM.DIAGNOSE_HINWEIS_TEXT);

    // 2. Mitarbeiter a1 meldet Krankheit -> eingegangen, Plan & Abwesenheiten noch unverändert
    const m1 = await anfrage(datenHandler, "/api/krankmeldung", {
      token: tokA1,
      rumpf: { aktion: "melden", personId: "a1", von: tag, bis: tag, notiz: "Falle heute aus" },
    });
    expect(m1.status, m1.text).toBe(200);
    expect(m1.daten.fall.status).toBe(KM.KRANK_STATUS.EINGEGANGEN);
    const fallId1 = m1.daten.fall.id;

    // GET /api/bestand für a1 trägt gemeldetVonMir: true -> Rückzug-Button in UI angeboten
    const bA1 = await anfrage(datenHandler, "/api/bestand", { methode: "GET", token: tokA1 });
    expect(bA1.status).toBe(200);
    const mA1 = bA1.daten.bestand.mandanten[0];
    expect(mA1.krankmeldungen[0]).toMatchObject({ id: fallId1, gemeldetVonMir: true });
    expect(krankSchritteFuer({ person: { id: "a1", rolle: "mitarbeiter" }, mandant: mA1 }, mA1.krankmeldungen[0]))
      .toContain("zurueckziehen");

    // GET /api/bestand für Leitung trägt Klärungsmarkierung (25.02) und Ausfallkette erkennt noch NICHTS (fail-closed)
    const bL1 = await anfrage(datenHandler, "/api/bestand", { methode: "GET", token: tokL1 });
    const mL1 = bL1.daten.bestand.mandanten[0];
    expect(mL1.abwesenheiten).toHaveLength(0);
    expect(mL1.klaerung).toHaveLength(1);
    expect(mL1.klaerung[0]).toMatchObject({ fallId: fallId1, datum: tag, dienstId: "F", hinweis: KL.KLAERUNG_HINWEIS });
    const ersatz = KL.ersatzVorbereiten(mL1, { fallId: fallId1 });
    expect(ersatz).toHaveLength(1);
    expect(ersatz[0].besetzung.fehlt).toBe(1);
    expect(ersatz[0].direkt.some((k) => String(k.personId) === "a3")).toBe(true);
    expect(AK.erkenneUnterbesetzungen(mL1, { heute: tag, tage: 1 })).toEqual([]);

    // Fremde Schichtverantwortung (s2, andere Einheit) bekommt 404 fail-closed
    const rS2 = await anfrage(datenHandler, "/api/krankmeldung", {
      token: tokS2,
      rumpf: { aktion: "vorlaeufig", id: fallId1 },
    });
    expect(rS2.status).toBe(404);

    // Zuständige Schichtverantwortung (s1) bestätigt vorläufig -> immer noch keine Abwesenheit
    const rS1 = await anfrage(datenHandler, "/api/krankmeldung", {
      token: tokS1,
      rumpf: { aktion: "vorlaeufig", id: fallId1 },
    });
    expect(rS1.status).toBe(200);
    expect(rS1.daten.fall.status).toBe(KM.KRANK_STATUS.VORLAEUFIG);

    // Fremder Mitarbeiter a2 darf Fall von a1 nicht zurückziehen (404)
    const rA2Z = await anfrage(datenHandler, "/api/krankmeldung", {
      token: tokA2,
      rumpf: { aktion: "zurueckziehen", id: fallId1 },
    });
    expect(rA2Z.status).toBe(404);

    // a1 zieht eigenen vorläufigen Fall zurück -> Endzustand ohne Wirkung, Klärung weg
    const rA1Z = await anfrage(datenHandler, "/api/krankmeldung", {
      token: tokA1,
      rumpf: { aktion: "zurueckziehen", id: fallId1 },
    });
    expect(rA1Z.status).toBe(200);
    expect(rA1Z.daten.fall.status).toBe(KM.KRANK_STATUS.ZURUECKGEZOGEN);

    const bL1NachZ = await anfrage(datenHandler, "/api/bestand", { methode: "GET", token: tokL1 });
    expect(bL1NachZ.daten.bestand.mandanten[0].abwesenheiten).toHaveLength(0);
    expect(bL1NachZ.daten.bestand.mandanten[0].klaerung).toEqual([]);

    // Zweiter Fall durch a2: Leitung bestätigt endgültig -> wirksame Abwesenheit + Lückenerkennung
    const m2 = await anfrage(datenHandler, "/api/krankmeldung", {
      token: tokA2,
      rumpf: { aktion: "melden", personId: "a2", von: tag, bis: tag },
    });
    expect(m2.status).toBe(200);
    const fallId2 = m2.daten.fall.id;
    const rEnd = await anfrage(datenHandler, "/api/krankmeldung", {
      token: tokL1,
      rumpf: { aktion: "endgueltig", id: fallId2 },
    });
    expect(rEnd.status).toBe(200);
    expect(rEnd.daten.fall.status).toBe(KM.KRANK_STATUS.ENDGUELTIG);

    const gNachEnd = await B.bestandLesen(laden(), raum);
    const mEnd = gNachEnd.bestand.mandanten[0];
    expect(mEnd.abwesenheiten).toHaveLength(1);
    expect(mEnd.abwesenheiten[0]).toMatchObject({ personId: "a2", art: "krank", von: tag, bis: tag });
    const funde = AK.erkenneUnterbesetzungen(mEnd, { heute: tag, tage: 1, ausloeser: "krankmeldung_endgueltig", personId: "a2" });
    expect(funde).toHaveLength(1);
    expect(funde[0]).toMatchObject({ datum: tag, dienstId: "F", fehlt: 1 });
    expect(AK.ausfallketteBereitschaft(mEnd, { env: {} }).fehlend)
      .toContain("MASTER_SCHALTER_AUS");
  });

  it("PB-26 Mutterschutz-Abwesenheitsart & MuSchG-Schutzprüfung mit/ohne Einwilligung", () => {
    expect(ABW_WEITERE.some((a) => a.id === "mutterschutz" && a.norm.includes("MuSchG"))).toBe(true);
    const pOhne = person("ms1", "mitarbeiter", "e1", { mutterschutz: true });
    const dienstNacht = { id: "N", name: "Nacht", start: "22:00", ende: "06:00" };
    const dienstSpaet = { id: "S", name: "Spät", start: "14:00", ende: "21:30" };
    const befOhne = SP.schutzBefunde(pOhne, dienstNacht, "2026-12-28");
    expect(befOhne.some((b) => b.hart === true && b.regel.startsWith("MuSchG"))).toBe(true);

    const pMit = {
      ...pOhne,
      mutterschutzEinwilligungen: [{ art: "nacht", ab: "2026-12-01", bis: "2026-12-31", genehmigung: true }],
    };
    const befAbend = SP.schutzBefunde(pMit, dienstSpaet, "2026-12-28");
    expect(befAbend.some((b) => b.hart === false && b.hinweis === true && b.regel === "MuSchG § 5 Abs. 2")).toBe(true);
  });
});

describe("69 — E-16 Zwei-Faktor-Pflicht & Lockout-Safety (zweifaktorBereitschaft)", () => {
  it("Schalter-Striktheit: nur getrimmtes '1' aktiviert CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT", () => {
    expect(BZ.rollenPflicht({ CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: "1" })).toBe(true);
    expect(BZ.rollenPflicht({ CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: " 1 " })).toBe(true);
    for (const val of ["true", "ja", "01", "0", ""]) {
      expect(BZ.rollenPflicht({ CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: val }), val).toBe(false);
    }
  });

  it("zweifaktorBereitschaft erkennt Aussperrrisiken (einschaltbar: false) und bestätigt sichere Betriebe (einschaltbar: true)", async () => {
    const store = getStore({ name: "centric-p31-e16-iso", consistency: "strong" });
    const raum = "t-e16-iso";
    const mandantId = "m-e16";
    await B.bestandSchreiben(store, raum, {
      version: 9,
      stand: 1,
      mandanten: [{
        id: mandantId,
        name: "E16 Haus",
        einheiten: [{ id: "e1", name: "E1" }],
        dienstarten: [{ id: "F", name: "Früh" }],
        personen: [
          person("p_l", "leitung", "ALLE"),
          person("p_p", "planer", "ALLE"),
          person("p_s", "subplaner", "e1"),
          person("p_m", "mitarbeiter", "e1"),
        ],
      }],
    }, { durch: "p31-w12" });

    // Konten anlegen: Leitung + Planer + Mitarbeiter (ohne Faktor, ohne Code)
    const accL = (await A.accountAnlegen(store, { email: "e16-l@example.org" })).account;
    const accP = (await A.accountAnlegen(store, { email: "e16-p@example.org" })).account;
    const accM = (await A.accountAnlegen(store, { email: "e16-m@example.org" })).account;
    await A.mitgliedschaftAnlegen(store, { accountId: accL.id, raum, betrieb: 0, mandantId, person: "p_l", rolle: "leitung", status: "aktiv" });
    await A.mitgliedschaftAnlegen(store, { accountId: accP.id, raum, betrieb: 0, mandantId, person: "p_p", rolle: "planer", status: "aktiv" });
    // Abweichende Mitgliedschaftsrolle bei Mitarbeiter (wirksam mitarbeiter vs mitglied planer -> rolleAbweichend)
    await A.mitgliedschaftAnlegen(store, { accountId: accM.id, raum, betrieb: 0, mandantId, person: "p_m", rolle: "planer", status: "aktiv" });

    const rBlock = await ZB.zweifaktorBereitschaft(store, { jetzt });
    expect(rBlock.einschaltbar).toBe(false);
    expect(rBlock.konten.ohneWeg.leitungOhneCode).toBe(1);
    expect(rBlock.konten.ohneWeg.ohneLeitungMitFaktor).toBe(1);
    expect(rBlock.konten.ohneWeg.rolleAbweichend).toBe(1);

    // Jetzt Risiko beheben:
    // 1. Leitung bekommt aktiven Faktor; 2. Planer hat Leitung mit Faktor (wegDurchLeitung);
    // 3. Abweichende Mitgliedschaft von p_m korrigieren; 4. Offenen Ersteinrichtungscode für p_s ausstellen.
    const begL = await KF.kontoFaktorBeginnen(store, accL.id);
    const bestL = await KF.kontoFaktorBestaetigen(store, accL.id, totp(begL.geheimnis));
    expect(bestL.ok).toBe(true);
    const msAlt = await A.mitgliedschaftLesen(store, accM.id, raum);
    await store.setJSON(A.mitgliedSchluessel(accM.id, raum), { ...msAlt, rolle: "mitarbeiter" });
    const accS = (await A.accountAnlegen(store, { email: "e16-s@example.org" })).account;
    await A.mitgliedschaftAnlegen(store, { accountId: accS.id, raum, betrieb: 0, mandantId, person: "p_s", rolle: "subplaner", status: "aktiv" });
    await ZE.ersteinrichtungscodeAnlegen(store, {
      accountId: accS.id,
      raum,
      betrieb: 0,
      mandantId,
      person: "p_s",
      rolle: "subplaner",
      name: "Sub",
      jetzt: () => jetzt,
    });

    const rOk = await ZB.zweifaktorBereitschaft(store, { jetzt });
    expect(rOk.unklar).toBe(0);
    expect(rOk.konten.ohneWeg).toEqual({ leitungOhneCode: 0, ohneLeitungMitFaktor: 0, rolleAbweichend: 0 });
    expect(rOk.konten.wegDurchLeitung).toBe(1);
    expect(rOk.konten.wegOffenerCode).toBe(1);
    expect(rOk.einschaltbar).toBe(true);
  });

  it("E-16 Produktivpfad unter CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1: Leitung vergibt Faktorcode an Planer ohne Lockout", async () => {
    process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
    const s = laden();
    const emailL = `e16-leitung-${++zaehler}@example.org`;
    const briefe = [];
    const reg = await REG.registrierungStarten(s, {
      vorname: "Lea",
      nachname: "Leit",
      betriebsname: "E16 Haus Live",
      email: emailL,
      versand: async (_an, _betreff, text) => { briefe.push(String(text)); return { ok: true, trocken: true }; },
    });
    expect(reg.ok).toBe(true);
    const link = (/#token=([A-Za-z0-9_-]+)/.exec(briefe.at(-1) || "") || [])[1];
    const ver = await REG.emailVerifizieren(s, { token: link });
    expect((await REG.passwortMitNachweisSetzen(s, { fortsetzung: ver.fortsetzung, passwort: PASSWORT })).ok).toBe(true);
    const prov = await PROV.testbetriebFuerAccountAnlegen(s, arbeitAblage(), { accountId: ver.accountId, ersteinrichtung: true });
    expect(prov.ok).toBe(true);

    // Leitung richtet 2FA via Ersteinrichtungscode ein
    const b1 = await anfrage(kontoHandler, "/api/account/anmelden", {
      rumpf: { email: emailL, passwort: PASSWORT, zweifaktorAktion: "beginnen", ersteinrichtungscode: prov.ersteinrichtung.code },
    });
    expect(b1.status).toBe(200);
    const c1 = await anfrage(kontoHandler, "/api/account/anmelden", {
      rumpf: {
        email: emailL,
        passwort: PASSWORT,
        zweifaktorAktion: "bestaetigen",
        ersteinrichtungscode: prov.ersteinrichtung.code,
        zweifaktor: totp(b1.daten.geheimnis),
      },
    });
    expect(c1.status).toBe(200);
    weiter(31);

    // Leitung meldet sich an und wählt Betrieb
    const anL = await anfrage(kontoHandler, "/api/account/anmelden", {
      rumpf: { email: emailL, passwort: PASSWORT, zweifaktor: totp(b1.daten.geheimnis) },
    });
    expect(anL.status).toBe(200);
    const keksL = (new RegExp(`${KEKS.replace(/[-$]/g, "\\$&")}=([^;]*)`).exec(anL.headers.get("set-cookie") || "") || [])[1];
    const wahlL = await anfrage(kontoHandler, "/api/account/betrieb", { rumpf: { raum: prov.raum }, keks: keksL });
    expect(wahlL.status).toBe(200);
    const tokL = wahlL.daten.token;

    // Planer-Person + Konto anlegen (noch ohne Faktor)
    const gBest = await B.bestandLesen(s, prov.raum);
    const neuB = structuredClone(gBest.bestand);
    const m = neuB.mandanten[0];
    m.personen.push(person("p_plan", "planer", m.einheiten[0].id));
    expect((await B.bestandSchreiben(s, prov.raum, neuB, { durch: "p31-w12" })).ok).toBe(true);
    const emailP = `e16-planer-${++zaehler}@example.org`;
    const accP = (await A.accountAnlegen(s, { email: emailP })).account;
    await A.emailBestaetigen(s, accP.id);
    await A.passwortSetzen(s, accP.id, await P.passwortAblegen(PASSWORT));
    await A.mitgliedschaftAnlegen(s, {
      accountId: accP.id, raum: prov.raum, betrieb: 0, mandantId: m.id, person: "p_plan", rolle: "planer", status: "aktiv",
    });

    // Vor Einrichtung: Planer wird sauber mit zweifaktor: "einrichten" abgewiesen (kein unkontrollierter Durchlass)
    const anP0 = await anfrage(kontoHandler, "/api/account/anmelden", { rumpf: { email: emailP, passwort: PASSWORT } });
    const keksP0 = (new RegExp(`${KEKS.replace(/[-$]/g, "\\$&")}=([^;]*)`).exec(anP0.headers.get("set-cookie") || "") || [])[1];
    const wahlP0 = await anfrage(kontoHandler, "/api/account/betrieb", { rumpf: { raum: prov.raum }, keks: keksP0 });
    expect(wahlP0.status).toBe(403);
    expect(wahlP0.daten.zweifaktor).toBe("einrichten");

    // Bereitschaftsprüfung meldet einschaltbar: true (Leitung mit Faktor kann Code ausstellen)
    expect((await ZB.zweifaktorBereitschaft(s, { jetzt })).einschaltbar).toBe(true);

    // Leitung stellt Faktorcode für Planer aus
    weiter(31);
    const fc = await anfrage(einladungHandler, "/api/einladung/faktorcode", {
      token: tokL,
      rumpf: { personId: "p_plan", bestaetigung: { zweifaktor: totp(b1.daten.geheimnis) } },
    });
    expect(fc.status, fc.text).toBe(200);
    expect(fc.daten.code).toBeTruthy();

    // Planer richtet 2FA mit dem Faktorcode ein und öffnet danach den Betrieb
    const bp = await anfrage(kontoHandler, "/api/account/anmelden", {
      rumpf: { email: emailP, passwort: PASSWORT, zweifaktorAktion: "beginnen", ersteinrichtungscode: fc.daten.code },
    });
    expect(bp.status).toBe(200);
    const cp = await anfrage(kontoHandler, "/api/account/anmelden", {
      rumpf: {
        email: emailP,
        passwort: PASSWORT,
        zweifaktorAktion: "bestaetigen",
        ersteinrichtungscode: fc.daten.code,
        zweifaktor: totp(bp.daten.geheimnis),
      },
    });
    expect(cp.status).toBe(200);
    weiter(31);

    const anP1 = await anfrage(kontoHandler, "/api/account/anmelden", {
      rumpf: { email: emailP, passwort: PASSWORT, zweifaktor: totp(bp.daten.geheimnis) },
    });
    expect(anP1.status).toBe(200);
    const keksP1 = (new RegExp(`${KEKS.replace(/[-$]/g, "\\$&")}=([^;]*)`).exec(anP1.headers.get("set-cookie") || "") || [])[1];
    const wahlP1 = await anfrage(kontoHandler, "/api/account/betrieb", { rumpf: { raum: prov.raum }, keks: keksP1 });
    expect(wahlP1.status, wahlP1.text).toBe(200);
    expect(wahlP1.daten.rolle).toBe("planer");
  });
});
