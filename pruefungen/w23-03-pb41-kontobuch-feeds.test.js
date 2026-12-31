/* ==========================================================================
   W23-03 — PB-41 (E-21): kontobuchNormalisieren-Passwortentfernung widerruft
   Kalender-Feeds (kontobuchStart & werkzeug/ablage-sicherung kontobuchVorbereiten)

   Wenn das Konto-Widerrufbuch nach einem Rücksprung `passwort: null` setzt und
   `epoche + 1` zählt, müssen bestehende ICS-Kalender-Feeds des Kontos (mit
   Epoche, ohne Epoche sowie herkunftslose Altfeeds) sofort widerrufen werden —
   genau wie bei den übrigen fünf Epochen-Pfaden. Fremde Feeds bleiben erhalten.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { cp, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { aufbauen, hash, WIRT } from "./hilfen/szenario.mjs";
import { dateiname } from "../server/lib/ablage.mjs";
import { accountSchluessel } from "../server/lib/accounts.mjs";
import {
  kontobuchNeu,
  kontobuchNormalisieren,
  kontobuchStart,
  kontowiderrufbuchVergessen,
  kontenEintragen,
  kontoKennung,
  kontoFaktorPflichtVermerken,
  abschnittEintragen,
  passwortKennung,
  PASSWOERTER,
} from "../server/lib/kontowiderrufbuch.mjs";
import { kontoFaktorUebergeben } from "../server/lib/kontofaktor.mjs";
import { passwortAblegen } from "../server/lib/passwoerter.mjs";
import { kontobuchVorbereiten } from "../werkzeug/ablage-sicherung.mjs";
import { ausfuehren as kontofaktorUebergebenCli } from "../werkzeug/kontofaktor-uebergeben.mjs";

const LIMIT = 60000;
const FEST = new Date("2026-12-31T08:00:00.000Z");
const FEST_ISO = FEST.toISOString();

let Z;
let kontoSchreiben;
let ablageSchluessel;
let nr = 0;

beforeAll(async () => {
  Z = await aufbauen("w23-03-pb41");
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
}, LIMIT);

afterAll(async () => {
  vi.restoreAllMocks();
  await Z.abbauen();
});

beforeEach(async () => {
  vi.restoreAllMocks();
  await Z.taktLeeren();
  kontowiderrufbuchVergessen();
});

const person = (id, vorname, nachname, rolle = "mitarbeiter") => ({
  id, vorname, nachname, rolle, status: "aktiv",
  zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }], bereich: "ALLE",
});
const betrieb = (personen) => ({
  version: 5,
  mandanten: [{
    id: "m1",
    name: "Haus PB41",
    einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
    dienstarten: [{ id: "F", name: "Frühdienst", start: "06:00", ende: "14:00", pause: 30 }],
    zyklus: { tage: ["F"] },
    anker: "2026-01-05",
    personen,
    abweichungen: {},
    abwesenheiten: [],
    standorte: [],
    einstellungen: {},
  }],
});

const aktiv = async (was, rolle = "leitung") => {
  const ich = await Z.arbeitsbereich(was, { rolle });
  const erg = await Z.B.bestandSchreiben(
    Z.laden(),
    ich.raum,
    betrieb([person("p_1", "Rina", "Schmitt", rolle), person("p_2", "Jan", "Weber")]),
    { durch: "Pruefung" },
  );
  expect(erg.ok, JSON.stringify(erg)).toBe(true);
  return ich;
};

const einrichten = async (token) => {
  const e = await Z.bearer(Z.kalender, "/kalender/einrichten", token, { methode: "POST", rumpf: {} });
  expect(e.status, JSON.stringify(e.daten)).toBe(200);
  return e.daten.geheim;
};

const codeAnlegen = async (raum, code) => {
  await kontoSchreiben(Z.laden(), ablageSchluessel(code), {
    name: "p_2", bestand: raum, mandantId: "m1", person: "p_2", betrieb: 0, rolle: "mitarbeiter",
    angelegt: "2026-01-01T00:00:00.000Z",
  });
};

const mitCode = async (code) => {
  const e = await Z.bearer(Z.daten, "/api/anmelden", null, {
    methode: "POST",
    rumpf: { zugangscode: code },
  });
  expect(e.status, JSON.stringify(e.daten)).toBe(200);
  return e.daten.token;
};

const feed = async (geheim) => {
  const antwort = await Z.kalender(
    new Request(`http://${WIRT}/kalender/feed/${geheim}.ics`, {
      headers: { host: WIRT, "x-forwarded-for": `198.51.100.${(++nr % 250) + 1}` },
    }),
    {},
  );
  return { status: antwort.status, text: await antwort.text() };
};

describe("W23-03 / PB-41: kontobuchNormalisieren und Feed-Widerruf bei passwort: null", () => {
  it("liefert passwortKonten nur für tatsächlich zurückgesetzte Konten (dedupliziert)", () => {
    const pf = "test-pfeffer-pb41-normal";
    const pwAlt = "s1$16384$8$1$eHh4eHh4eHh4eHh4eHh4eA$eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHg";
    const pwNeu = "s1$16384$8$1$eXl5eXl5eXl5eXl5eXl5eQ$eXl5eXl5eXl5eXl5eXl5eXl5eXl5eXl5eXl5eXl5eXk";
    const b = kontobuchNeu();
    kontenEintragen(b, [kontoKennung("acc-sperre", pf), kontoKennung("acc-beides", pf)], "konto-gesperrt", FEST_ISO);
    abschnittEintragen(b, PASSWOERTER, [
      passwortKennung("acc-pw", pwAlt, pf),
      passwortKennung("acc-beides", pwAlt, pf),
    ], "passwort-abgeloest", FEST_ISO);

    const n = kontobuchNormalisieren(b, {
      mitglieder: [],
      laeufe: [],
      konten: [
        { schluessel: "account:1", wert: { id: "acc-pw", status: "aktiv", passwort: pwAlt, epoche: 2 } },
        { schluessel: "account:1b", wert: { id: "acc-pw", status: "aktiv", passwort: pwAlt, epoche: 2 } },
        { schluessel: "account:2", wert: { id: "acc-beides", status: "aktiv", passwort: pwAlt, epoche: 1 } },
        { schluessel: "account:3", wert: { id: "acc-sperre", status: "aktiv", passwort: null, epoche: 1 } },
        { schluessel: "account:4", wert: { id: "acc-neu", status: "aktiv", passwort: pwNeu, epoche: 1 } },
      ],
    }, { pfeffer: pf, am: FEST_ISO });

    expect(n.passwortKonten).toEqual(["acc-pw", "acc-beides"]);
    expect(n.gesperrt).toBe(2);
    expect(n.passwoerter).toBe(3);
  });

  it("kontobuchStart widerruft Konto-Feed (mit Epoche), Konto-Feed (ohne Epoche) und herkunftslosen Altfeed nach Rücksprung", async () => {
    const store = Z.laden();
    const cases = [
      { name: "mit-epoche", modus: "mit-epoche" },
      { name: "ohne-epoche", modus: "ohne-epoche" },
      { name: "altfeed", modus: "altfeed" },
    ];

    for (const c of cases) {
      const ich = await aktiv(`kb-${c.name}`, "leitung");
      const g = await einrichten(ich.token);
      const h = hash(g);
      await store.setJSON(`feeddaten:${h}`, { alt: true });

      const eintrag = await store.get(`feed:${h}`, { type: "json" });
      if (c.modus === "ohne-epoche") {
        const ohneEpoche = { ...eintrag.herkunft };
        delete ohneEpoche.epoche;
        await store.setJSON(`feed:${h}`, { ...eintrag, herkunft: ohneEpoche });
      } else if (c.modus === "altfeed") {
        const alt = { ...eintrag };
        delete alt.herkunft;
        await store.setJSON(`feed:${h}`, alt);
      }

      // Fremder Zugangscode-Feed im selben Raum bleibt unangetastet.
      const code = `PB41-${c.name.toUpperCase()}-0001`;
      await codeAnlegen(ich.raum, code);
      const gCode = await einrichten(await mitCode(code));
      expect((await feed(g)).status, `${c.name} vor Rücksprung`).toBe(200);
      expect((await feed(gCode)).status, `${c.name} Code-Feed vor Rücksprung`).toBe(200);

      // Stand mit altem Prüfwert & alter Epoche sichern, dann Passwort wechseln (trägt alten Prüfwert ins Buch ein).
      const altKonto = await store.get(accountSchluessel(ich.k.email), { type: "json" });
      expect(typeof altKonto.passwort).toBe("string");
      const neuPruefwert = await passwortAblegen("Neues-Passwort-W23-03-Sicher!");
      const pwErg = await Z.A.passwortSetzen(store, ich.k.id, neuPruefwert);
      expect(pwErg.ok).toBe(true);
      expect(pwErg.kontobuch).toEqual({ geschrieben: true });

      // Rücksprung simulieren: Konto (altes Passwort, alte Epoche) + alter Feed + Indizes zurückschreiben.
      await store.setJSON(accountSchluessel(ich.k.email), altKonto);
      const zurueckEintrag = c.modus === "ohne-epoche"
        ? { ...eintrag, herkunft: { art: "account", accountId: ich.k.id, generation: eintrag.herkunft.generation } }
        : c.modus === "altfeed"
          ? Object.fromEntries(Object.entries(eintrag).filter(([k]) => k !== "herkunft"))
          : eintrag;
      await store.setJSON(`feed:${h}`, zurueckEintrag);
      await store.setJSON(`feeddaten:${h}`, { alt: true });
      await store.setJSON(`feedperson:${ich.raum}:m1:p_1`, { hash: h });

      kontowiderrufbuchVergessen();
      const startErg = await kontobuchStart(store);
      expect(startErg.passwoerterZurueckgesetzt).toBeGreaterThanOrEqual(1);

      const nachKonto = await store.get(accountSchluessel(ich.k.email), { type: "json" });
      expect(nachKonto.passwort).toBeNull();
      expect(nachKonto.epoche).toBe((Number(altKonto.epoche) || 1) + 1);

      expect(await store.get(`feed:${h}`, { type: "json" }), `${c.name} feed geloescht`).toBeNull();
      expect(await store.get(`feeddaten:${h}`, { type: "json" }), `${c.name} feeddaten geloescht`).toBeNull();
      expect(await store.get(`feedperson:${ich.raum}:m1:p_1`, { type: "json" }), `${c.name} feedperson geloescht`).toBeNull();
      expect((await feed(g)).status, `${c.name} HTTP 404`).toBe(404);
      expect((await feed(gCode)).status, `${c.name} fremder Code-Feed bleibt 200`).toBe(200);
    }
  }, LIMIT);

  it("kontobuchStart warnt PII-frei und bricht nicht ab, wenn Feed-Löschung fehlschlägt", async () => {
    const store = Z.laden();
    const ich = await aktiv("kb-warnung", "leitung");
    const g = await einrichten(ich.token);
    const h = hash(g);
    const altKonto = await store.get(accountSchluessel(ich.k.email), { type: "json" });
    const altFeed = await store.get(`feed:${h}`, { type: "json" });
    const neuPruefwert = await passwortAblegen("Neues-Passwort-W23-03-Warnung!");
    const pwErg = await Z.A.passwortSetzen(store, ich.k.id, neuPruefwert);
    expect(pwErg.kontobuch).toEqual({ geschrieben: true });

    await store.setJSON(accountSchluessel(ich.k.email), altKonto);
    await store.setJSON(`feed:${h}`, altFeed);
    await store.setJSON(`feedperson:${ich.raum}:m1:p_1`, { hash: h });

    const kaputterStore = {
      get: (...args) => store.get(...args),
      list: (...args) => store.list(...args),
      setJSON: (...args) => store.setJSON(...args),
      delete: async (key) => {
        if (String(key).startsWith("feed:")) throw new Error(`disk full ${g}`);
        return store.delete(key);
      },
    };
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    kontowiderrufbuchVergessen();
    const erg = await kontobuchStart(kaputterStore);
    expect(erg.passwoerterZurueckgesetzt).toBeGreaterThanOrEqual(1);
    expect((await store.get(accountSchluessel(ich.k.email), { type: "json" })).passwort).toBeNull();
    // Feed mit Epoche wird beim Abruf trotz Löschfehler durch feedHerkunftGilt abgewiesen (404).
    expect((await feed(g)).status).toBe(404);

    const meldungen = warnSpy.mock.calls.map((c) => String(c[0]));
    const feedWarn = meldungen.find((m) => m.includes("kalender_feed_widerruf_fehler"));
    expect(feedWarn, meldungen.join("\n")).toBeTruthy();
    expect(JSON.parse(feedWarn)).toEqual({
      ereignis: "kalender_feed_widerruf_fehler",
      anlass: "kontobuch-passwort-abgeloest",
      widerrufen: 0,
      fehler: 1,
    });
    expect(feedWarn).not.toContain(ich.k.email);
    expect(feedWarn).not.toContain(ich.k.id);
    expect(feedWarn).not.toContain(g);
  }, LIMIT);

  it("kontobuchVorbereiten (ablage-sicherung) widerruft Feeds in der Stufe vor dem Tausch", async () => {
    const store = Z.laden();
    const ich = await aktiv("kb-vorbereiten", "leitung");
    const g = await einrichten(ich.token);
    const h = hash(g);
    await store.setJSON(`feeddaten:${h}`, { alt: true });

    // Konto-Feed ohne Epoche (nur durch aktiven Widerruf erfassbar, nicht allein durch Epoche).
    const eintrag = await store.get(`feed:${h}`, { type: "json" });
    await store.setJSON(`feed:${h}`, {
      ...eintrag,
      herkunft: { art: "account", accountId: ich.k.id, generation: eintrag.herkunft.generation },
    });

    const code = "PB41-VORBEREITEN-0001";
    await codeAnlegen(ich.raum, code);
    const gCode = await einrichten(await mitCode(code));
    const hCode = hash(gCode);

    // Sicherungskopie ("vorher") des Datenordners anlegen.
    const tmp = await mkdtemp(path.join(tmpdir(), "w23-03-pb41-"));
    try {
      const stufe = path.join(tmp, "stufe");
      const ziel = path.join(tmp, "ziel");
      await mkdir(stufe, { recursive: true });
      await mkdir(ziel, { recursive: true });
      await cp(process.env.CENTRIC_DATEN, stufe, { recursive: true });
      await cp(process.env.CENTRIC_DATEN, ziel, { recursive: true });

      // Passwortwechsel im laufenden Bestand -> trägt alten Prüfwert ins Konto-Widerrufbuch ein.
      const altKonto = await store.get(accountSchluessel(ich.k.email), { type: "json" });
      const neuPruefwert = await passwortAblegen("Neues-Passwort-W23-03-Vorbereiten!");
      const pwErg = await Z.A.passwortSetzen(store, ich.k.id, neuPruefwert);
      expect(pwErg.kontobuch).toEqual({ geschrieben: true });
      await cp(process.env.CENTRIC_DATEN, ziel, { recursive: true });

      // Wiederherstellungsvorbereitung auf "stufe" (enthält altes Passwort + Feed ohne Epoche).
      const w = await kontobuchVorbereiten({
        zustandsVerz: process.env.CENTRIC_ZUSTAND || `${Z.wurzel}-zustand`,
        stufe,
        ziel,
        manifest: { erstellt: FEST_ISO },
        jetzt: FEST,
      });
      expect(w.passwoerterZurueckgesetzt).toBeGreaterThanOrEqual(1);

      const stufeCentric = path.join(stufe, "centric");
      const kontoUmschlag = JSON.parse(await readFile(path.join(stufeCentric, dateiname(accountSchluessel(ich.k.email))), "utf8"));
      expect(kontoUmschlag.daten.passwort).toBeNull();
      expect(kontoUmschlag.daten.epoche).toBe((Number(altKonto.epoche) || 1) + 1);

      // Betroffener Feed und Indizes in der Stufe sind gelöscht; fremder Code-Feed bleibt erhalten.
      await expect(readFile(path.join(stufeCentric, dateiname(`feed:${h}`)), "utf8")).rejects.toMatchObject({ code: "ENOENT" });
      await expect(readFile(path.join(stufeCentric, dateiname(`feeddaten:${h}`)), "utf8")).rejects.toMatchObject({ code: "ENOENT" });
      await expect(readFile(path.join(stufeCentric, dateiname(`feedperson:${ich.raum}:m1:p_1`)), "utf8")).rejects.toMatchObject({ code: "ENOENT" });
      await expect(readFile(path.join(stufeCentric, dateiname(`feed:${hCode}`)), "utf8")).resolves.toBeTruthy();
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  }, LIMIT);

  it("kontofaktor-uebergeben widerruft Konto-Feeds (mit/ohne Epoche) bei Epochenerhöhung und schont fremde Feeds", async () => {
    const store = Z.laden();
    for (const modus of ["mit-epoche", "ohne-epoche"]) {
      const ich = await aktiv(`kf-ue-${modus}`, "leitung");
      const g = await einrichten(ich.token);
      const h = hash(g);
      await store.setJSON(`feeddaten:${h}`, { alt: true });
      if (modus === "ohne-epoche") {
        const eintrag = await store.get(`feed:${h}`, { type: "json" });
        await store.setJSON(`feed:${h}`, {
          ...eintrag,
          herkunft: { art: "account", accountId: ich.k.id, generation: eintrag.herkunft.generation },
        });
      }

      const code = `PB41-KF-${modus.toUpperCase()}-0001`;
      await codeAnlegen(ich.raum, code);
      const gCode = await einrichten(await mitCode(code));

      const fErg = await kontoFaktorUebergeben(store, ich.k.id, "Konto");
      expect(fErg.ok).toBe(true);
      const pErg = await kontoFaktorPflichtVermerken(store, ich.k.id);
      expect(pErg.geschrieben).toBe(true);

      const altKonto = await store.get(accountSchluessel(ich.k.email), { type: "json" });
      const cli = await kontofaktorUebergebenCli(["--email", ich.k.email, "--ja"], { ...process.env });
      expect(cli.ok, cli.text).toBe(true);

      const nachKonto = await store.get(accountSchluessel(ich.k.email), { type: "json" });
      expect(nachKonto.epoche).toBe((Number(altKonto.epoche) || 1) + 1);
      expect(await store.get(`feed:${h}`, { type: "json" }), `${modus} feed geloescht`).toBeNull();
      expect(await store.get(`feeddaten:${h}`, { type: "json" }), `${modus} feeddaten geloescht`).toBeNull();
      expect(await store.get(`feedperson:${ich.raum}:m1:p_1`, { type: "json" }), `${modus} feedperson geloescht`).toBeNull();
      expect((await feed(g)).status, `${modus} HTTP 404`).toBe(404);
      expect((await feed(gCode)).status, `${modus} fremder Code-Feed bleibt 200`).toBe(200);
    }
  }, LIMIT);
});
