/* ==========================================================================
   P12 E2E (synthetisch): 05.01, 08.04, PB-33, PB-35, 70, 72

   Prüft Ende-zu-Ende gegen echte Server-Handler und Domänenmodule in isolierten
   Wegwerfverzeichnissen (keine echten Kundendaten, keine externen Aufrufe):
     - Harte Sperren: LOESCHWIRKUNG_FREIGEGEBEN=false, REGELREGISTER_WIRKSAM=false
     - 05.01  tarifbindung: PUT /api/bestand (422 ungültig, Altstand blockiert nie,
              200 gültig/Entfernen, keine Wirkung auf pruefen())
     - 08.04  Lohnfreigabe: Einzelrecht 14-Tage-Karenz / 30-Tage-Mindestalter &
              30-Tage-Verfall + Widerrufbuch-Fail-Closed; Lohn-Standard >= 2027-02
              über POST /api/lohnfreigabe-standard (NEU-3B-Konstante 2027-01 dokumentiert,
              Stichtag 2027-02 über Vorankündigung und CENTRIC_LOHN_FREIGABE_STANDARD_AB)
     - PB-33  § 13 JArbSchG: Vorgabe aus, genau "true" aktiv, 12-h-Freizeit-Hinweis
              (info/schutz), keine Doppelung unter 11 h, GET /api/bestand-Flag
     - PB-35  Alle 8 Z5-Branchenpakete + AVR/BDSW/PeBeM schreibbar: false (tief
              gefroren, HTTP GET/POST /api/branchenregelwerke, Mandantentrennung,
              FN-12 ambulant vs. vollstationär)
     - 70/72  Datenschutzlauf vorschau vs. synthetisch an (Vorlaufsicherung,
              S-8-Zurückhaltung, Art. 17 Anonymisierung), Regelregister mit
              externem Hash-Ketten-Anker (0600, Rollback/Ankerverlust -> 503),
              Art. 15 GET /api/auskunft, Art. 16 POST /api/modul-berichtigung
              (Nachtrag bei byte-gleichem Original), Art. 17 Seiten-Blob-Bereinigung
   ========================================================================== */
// zeit-ok: Feste synthetische Prüfzeit (vi.useFakeTimers, nur Date).
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { demobestand, pruefen } from "../src/lib/fachlogik.js";
import { tarifbindungFehler, TARIFBINDUNG_UNGUELTIG_CODE } from "../server/lib/tarifbindung.mjs";
import { jugendfreizeitAn, jugendfreizeitSetzen, JUGEND_FREIZEIT_STUNDEN } from "../server/lib/jarbschg13.mjs";
import {
  AKTIVE_Z5_BRANCHENPAKETE,
  REGELREGISTER_WIRKSAM_STANDARD,
  vorlageFuerBranchenpaket,
} from "../server/lib/branchenregelwerke.mjs";
import {
  branchenTarifdatenReferenz,
  tarifdatenKatalogReferenz,
} from "../server/lib/tarifdaten/index.mjs";
import {
  KARENZ_TAGE,
  MINDESTALTER_TAGE,
  WARTEN_TAGE,
  einzelrechtStand,
  widerrufeSetzen,
} from "../server/lib/lohnfreigabe-person.mjs";
import { verfallAnwenden } from "../server/lib/lohnfreigabe-verfall.mjs";
import { einzelrechtAendern } from "../server/lib/lohnfreigabe-vergabe.mjs";
import { zugangAltGenug } from "../server/lib/lohnfreigabe-zugang.mjs";
import { fruehesterWirkungsmonat } from "../server/lib/lohn-standard.mjs";
import { LOHN_FREIGABE_STANDARD_FRUEHESTENS } from "../server/lib/schalter.mjs";
import {
  LOESCHWIRKUNG_FREIGEGEBEN,
  REGELREGISTER_WIRKSAM,
  REGISTER_ANKER_DATEI,
  registerAnkerLesen,
  registerLeer,
  wirksameRegeln,
} from "../server/lib/regelregister.mjs";
import { LOESCHREGELN } from "../server/lib/loeschregeln.mjs";
import { datenschutzLauf } from "../server/lib/datenschutzlauf.mjs";
import { VERSION } from "../src/migration.js";

const WIRT = "127.0.0.1:3000";
const FESTZEIT = "2026-12-27T09:00:00.000Z";
const PFEFFER = "pfeffer-p12-nur-synthetisch-0123456789";
const ACHT_PAKETE = Object.freeze([
  "industrie",
  "klinik",
  "pflege",
  "sicherheit",
  "ambulante_pflege",
  "logistik",
  "werk_objektschutz",
  "komplexe_wechselschicht",
]);
const TARIF_GUT = Object.freeze({
  gebunden: true,
  art: "verbandstarif",
  bezeichnung: "TV Musterbeispiel",
  fundstelle: "§ 3 Abs. 1, Fassung 2026",
  gueltigVon: "2026-01-01",
});

let wurzel;
let zustand;
let laden;
let daten;
let branchenregelwerke;
let B;
let S;
let K;
let ZF;
let BZ;
let LFZ;
let A;
let nr = 0;

const anfrage = async (handler, pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.120.${Math.floor(nr / 250) % 250}.${nr % 250}`,
  };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const res = await handler(
    new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers: kopf,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }),
    }),
    {},
  );
  const roh = await res.text();
  let json = {};
  try {
    json = JSON.parse(roh);
  } catch {
    /* leer */
  }
  return { status: res.status, roh, kopf: res.headers, json };
};

const codeFuer = async (id, name, startMs) => {
  const ein = await ZF.zweifaktorBeginnen(laden(), id, { name });
  const geheim = ZF.base32Dekodieren(ein.geheimnis);
  let ms = startMs;
  await ZF.zweifaktorBestaetigen(laden(), id, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
  return () => {
    ms += 30_000;
    vi.setSystemTime(new Date(ms));
    return ZF.hotp(geheim, ZF.schrittZu(ms));
  };
};

const betreiberMitFaktor = async (raum) => {
  nr += 1;
  const schluessel = `p12-bt-${raum}-${nr}`;
  await K.kontoSchreiben(laden(), schluessel, {
    bestand: raum,
    rolle: "betreiber",
    person: null,
    betrieb: 0,
    mandantId: null,
    name: "Betreiber P12",
    angelegt: "2026-01-01T00:00:00.000Z",
  });
  const id = BZ.betreiberZweifaktorId(schluessel);
  const code = await codeFuer(id, "Betreiber P12", Date.now());
  const token = (await S.sitzungAnlegen({
    bestand: raum,
    name: "Betreiber P12",
    rolle: "betreiber",
    person: null,
    betrieb: 0,
    mandantId: null,
    einheit: null,
    konto: schluessel,
    zweifaktor: true,
  }, 24 * 3600 * 1000)).token;
  return { token, code };
};

const leitungMitFaktor = async (raum, mandantId, personId) => {
  nr += 1;
  const schluessel = `p12-lt-${raum}-${nr}`;
  await K.kontoSchreiben(laden(), schluessel, {
    bestand: raum,
    rolle: "leitung",
    person: personId,
    betrieb: 0,
    mandantId,
    name: `Leitung ${personId}`,
    angelegt: "2026-01-01T00:00:00.000Z",
  });
  const id = BZ.rollenZweifaktorId(schluessel);
  const code = await codeFuer(id, `Leitung ${personId}`, Date.now());
  const token = (await S.sitzungAnlegen({
    bestand: raum,
    name: `Leitung ${personId}`,
    rolle: "leitung",
    person: personId,
    betrieb: 0,
    mandantId,
    einheit: null,
    konto: schluessel,
    zweifaktor: true,
  }, 24 * 3600 * 1000)).token;
  return { token, code };
};

const maSitzung = async (raum, mandantId, personId) => {
  nr += 1;
  return (await S.sitzungAnlegen({
    bestand: raum,
    name: `MA ${personId}`,
    rolle: "mitarbeiter",
    person: personId,
    betrieb: 0,
    mandantId,
    einheit: "e1",
    konto: `p12-ma-${raum}-${nr}`,
  }, 3600 * 1000)).token;
};

const basisPerson = (id, rolle, extra = {}) => ({
  id,
  vorname: `V${id}`,
  nachname: `N${id}`,
  rolle,
  bereich: "ALLE",
  status: "aktiv",
  eintritt: "2020-01-01",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  ...extra,
});

const gesperrtKeys = [
  "CENTRIC_LOHN_FREIGABE_STANDARD_AB",
  "CENTRIC_JARBSCHG13_HINWEIS",
  "CENTRIC_REGELREGISTER_SCHREIBEN",
  "CENTRIC_BERICHTIGUNG_NACHTRAG",
  "CENTRIC_DATENSCHUTZLAUF",
];

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(FESTZEIT));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p12-daten-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-p12-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  for (const k of gesperrtKeys) delete process.env[k];
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  }
  daten = (await import("../server/funktionen/daten.mjs")).default;
  branchenregelwerke = (await import("../server/funktionen/branchenregelwerke.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  S = await import("../server/lib/sitzungen.mjs");
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  LFZ = await import("../server/lib/lohnfreigabe-zugang.mjs");
  A = await import("../src/App.jsx");
}, 180_000);

afterEach(async () => {
  for (const k of gesperrtKeys) delete process.env[k];
  jugendfreizeitSetzen(undefined);
  vi.setSystemTime(new Date(FESTZEIT));
  LFZ.widerrufbuchVergessen();
  await laden().delete("regelregister:stand");
  await rm(path.join(zustand, REGISTER_ANKER_DATEI), { force: true });
  await rm(path.join(zustand, "lohnfreigabe-widerruf.json"), { force: true });
});

afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

describe("P12 E2E — Harte Sperren & 05.01 / PB-33", () => {
  it("hält LOESCHWIRKUNG_FREIGEGEBEN=false und REGELREGISTER_WIRKSAM=false geschlossen", () => {
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(REGELREGISTER_WIRKSAM).toBe(false);
    expect(REGELREGISTER_WIRKSAM_STANDARD).toBe(false);
    expect(wirksameRegeln(LOESCHREGELN, registerLeer(), "2027-06-01")).toBe(LOESCHREGELN);
  });

  it("05.01 tarifbindung: Altstand blockiert nicht, ungültig 422, gültig & Entfernen 200, ohne Prüfwirkung", async () => {
    expect(tarifbindungFehler(TARIF_GUT)).toBeNull();
    expect(tarifbindungFehler({ gebunden: true, art: "haustarif", bezeichnung: "HT", fundstelle: "" })).toContain("Bezeichnung");

    const raum = "p12-tb";
    await B.bestandSchreiben(laden(), raum, {
      version: VERSION,
      mandanten: [{
        id: "m-tb",
        name: "TB Betrieb",
        status: "aktiv",
        tarif: "pro",
        einheiten: [{ id: "e1" }],
        standorte: [],
        dienstarten: [{ id: "F", name: "Früh" }],
        personen: [basisPerson("lt1", "leitung"), basisPerson("ma1", "mitarbeiter")],
        einstellungen: { ruhezeit: 11, tarifbindung: { gebunden: "alt" } },
        abweichungen: {},
        anfragen: [],
        notrufe: [],
        nachrichten: [],
        dienstbuch: [],
        abwesenheiten: [],
      }],
    }, { durch: "P12" });

    const { token } = await leitungMitFaktor(raum, "m-tb", "lt1");
    const putMit = async (mut) => {
      const g = await anfrage(daten, "/api/bestand", { methode: "GET", token });
      expect(g.status).toBe(200);
      const copy = structuredClone(g.json.bestand);
      mut(copy.mandanten[0]);
      return anfrage(daten, "/api/bestand", { methode: "PUT", token, rumpf: { bestand: copy, etag: g.json.etag } });
    };

    const rAlt = await putMit((m) => { m.personen[1].nachname = "Neu"; });
    expect(rAlt.status).toBe(200);

    const rUng = await putMit((m) => {
      m.einstellungen.tarifbindung = { gebunden: true, art: "haustarif", bezeichnung: "Haustarif", fundstelle: "", gueltigVon: "2026-01-01" };
    });
    expect(rUng.status).toBe(422);
    expect(rUng.json.code).toBe(TARIFBINDUNG_UNGUELTIG_CODE);

    const rGut = await putMit((m) => { m.einstellungen.tarifbindung = TARIF_GUT; });
    expect(rGut.status).toBe(200);
    expect((await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0].einstellungen.tarifbindung).toEqual(TARIF_GUT);

    const rWeg = await putMit((m) => { delete m.einstellungen.tarifbindung; });
    expect(rWeg.status).toBe(200);
    expect((await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0].einstellungen).not.toHaveProperty("tarifbindung");

    const m0 = structuredClone(demobestand().mandanten[0]);
    const m1 = structuredClone(m0);
    m1.einstellungen = { ...m1.einstellungen, tarifbindung: TARIF_GUT };
    expect(JSON.stringify(pruefen(m1, "2026-12-01", "2026-12-31"))).toBe(JSON.stringify(pruefen(m0, "2026-12-01", "2026-12-31")));
  }, 120_000);

  it("PB-33 § 13 JArbSchG: harte 12-h-Sperre (E7.2) unabhängig vom Alt-Schalter, ohne Doppelung und GET-Flag", async () => {
    expect(JUGEND_FREIZEIT_STUNDEN).toBe(12);
    expect(jugendfreizeitAn({})).toBe(false);
    expect(jugendfreizeitAn({ CENTRIC_JARBSCHG13_HINWEIS: "1" })).toBe(false);
    expect(jugendfreizeitAn({ CENTRIC_JARBSCHG13_HINWEIS: "true" })).toBe(true);

    const baueJugend = (start, geburtstag = "2010-06-01") => {
      const m = structuredClone(demobestand().mandanten[0]);
      m.dienstarten.push(
        { ...m.dienstarten[0], id: "J1", name: "Lang", kurz: "J1", start: "08:00", ende: "18:30", pause: 60 },
        { ...m.dienstarten[0], id: "J2", name: "Früh", kurz: "J2", start, ende: "12:00", pause: 30 },
      );
      const p = m.personen[1];
      p.geburtstag = geburtstag;
      for (const d of ["2026-12-05", "2026-12-06", "2026-12-09"]) m.abweichungen[`${p.id}|${d}`] = "-";
      m.abweichungen[`${p.id}|2026-12-07`] = "J1";
      m.abweichungen[`${p.id}|2026-12-08`] = "J2";
      return { m, p };
    };
    const finde = (m, p) => pruefen(m, "2026-12-07", "2026-12-08").filter((b) => b.personId === p.id && String(b.ref).includes("jarbschg13"));

    const kAus = baueJugend("06:00");
    const trefferAus = finde(kAus.m, kAus.p);
    expect(trefferAus).toHaveLength(1);
    expect(trefferAus[0]).toMatchObject({ art: "ruhezeit", schwere: "danger", datum: "2026-12-08" });
    process.env.CENTRIC_JARBSCHG13_HINWEIS = "true";
    const k1 = baueJugend("06:00");
    const treffer = finde(k1.m, k1.p);
    expect(treffer).toHaveLength(1);
    expect(treffer[0]).toMatchObject({ art: "ruhezeit", schwere: "danger", datum: "2026-12-08" });
    expect(treffer[0].titel).toContain("§ 13 JArbSchG");
    expect(treffer[0].text).toContain("11,5 h");
    expect(finde(...Object.values(baueJugend("06:30")))).toEqual([]);
    expect(finde(...Object.values(baueJugend("06:00", "1990-01-01")))).toEqual([]);
    const unter11 = baueJugend("05:00");
    const befundeUnter11 = pruefen(unter11.m, "2026-12-07", "2026-12-08").filter((b) => b.personId === unter11.p.id && b.art === "ruhezeit");
    expect(befundeUnter11).toHaveLength(1);
    expect(befundeUnter11[0]).toMatchObject({ art: "ruhezeit", schwere: "danger", ref: `${unter11.p.id}|jarbschg13` });

    const raum = "p12-jarb";
    await B.bestandSchreiben(laden(), raum, {
      version: VERSION,
      mandanten: [{
        id: "m-j",
        name: "JArb Betrieb",
        status: "aktiv",
        tarif: "pro",
        einheiten: [{ id: "e1" }],
        dienstarten: [{ id: "F", name: "Früh" }],
        personen: [basisPerson("lj1", "leitung")],
        einstellungen: { ruhezeit: 11 },
        abweichungen: {},
        anfragen: [],
        nachrichten: [],
        abwesenheiten: [],
      }],
    }, { durch: "P12" });
    const { token } = await leitungMitFaktor(raum, "m-j", "lj1");
    delete process.env.CENTRIC_JARBSCHG13_HINWEIS;
    expect((await anfrage(daten, "/api/bestand", { methode: "GET", token })).json.jugendFreizeitHinweis).toBeUndefined();
    process.env.CENTRIC_JARBSCHG13_HINWEIS = "true";
    expect((await anfrage(daten, "/api/bestand", { methode: "GET", token })).json.jugendFreizeitHinweis).toBe(true);
  }, 120_000);
});

const erwarteTiefGefroren = (x, gesehen = new WeakSet()) => {
  if (!x || typeof x !== "object" || gesehen.has(x)) return;
  gesehen.add(x);
  expect(Object.isFrozen(x)).toBe(true);
  for (const v of Object.values(x)) erwarteTiefGefroren(v, gesehen);
};
const erwarteNurLesenFlags = (obj, kontext) => {
  expect(obj, kontext).toMatchObject({
    schreibbar: false,
    pruefstatus: "vorlaeufig",
    grundgeruest: true,
    sperrt: false,
  });
};

describe("P12 E2E — 08.04 Lohnfreigabe (14d/30d & Standard >= 2027-02)", () => {
  it("erzwingt 14-Tage-Karenz, 30-Tage-Mindestalter/-Verfall, Widerrufbuch und Standard-Stichtag >= 2027-02", async () => {
    expect(KARENZ_TAGE).toBe(14);
    expect(MINDESTALTER_TAGE).toBe(30);
    expect(WARTEN_TAGE).toBe(30);
    /* NEU-3B hat die technische Untergrenze auf 2027-01 vorgezogen; Vorankündigung und Env-Untergrenze getrennt prüfen. */
    expect(LOHN_FREIGABE_STANDARD_FRUEHESTENS).toBe("2027-01");
    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = "2027-01";
    expect(fruehesterWirkungsmonat("2026-12-27")).toBe("2027-02");
    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = "2027-02";
    expect(fruehesterWirkungsmonat("2026-12-01")).toBe("2027-02");

    /* 30-Tage-Mindestalter Verhaltensgrenze (29 d vs 30 d) für Person und Zugang */
    const jetztTest = new Date("2026-12-27T09:00:00.000Z");
    const grenze30 = jetztTest.getTime() - MINDESTALTER_TAGE * 86_400_000;
    expect(zugangAltGenug({ gebundenMs: grenze30 + 86_400_000, faktorMs: grenze30 }, grenze30)).toBe(false);
    expect(zugangAltGenug({ gebundenMs: grenze30, faktorMs: grenze30 + 86_400_000 }, grenze30)).toBe(false);
    expect(zugangAltGenug({ gebundenMs: grenze30, faktorMs: grenze30 }, grenze30)).toBe(true);

    const gen = "g-0123456789abcdef";
    widerrufeSetzen(new Set(), gen);
    const mAlter = {
      id: "m-alter",
      personen: [
        basisPerson("l1", "leitung", { angelegtAm: "2026-01-01T00:00:00.000Z" }),
        basisPerson("l2", "leitung", { angelegtAm: "2026-01-01T00:00:00.000Z" }),
        basisPerson("p29", "planer", { angelegtAm: "2026-11-28T09:00:00.000Z" }),
        basisPerson("p30", "planer", { angelegtAm: "2026-11-27T09:00:00.000Z" }),
      ],
    };
    const r29 = einzelrechtAendern(mAlter, { personId: "p29", erteilen: true }, { personId: "l1" }, jetztTest, "2026-12-27");
    expect(r29).toMatchObject({ status: 409, code: "EINZELRECHT_ZU_FRUEH" });
    const r30 = einzelrechtAendern(mAlter, { personId: "p30", erteilen: true }, { personId: "l1" }, jetztTest, "2026-12-27");
    expect(r30.ereignis).toMatchObject({ aktion: "erteilt", person: "p30" });

    const mPlaner = {
      id: "m-lf",
      personen: [
        basisPerson("l1", "leitung"),
        basisPerson("p1", "planer", {
          lohnfreigabe: { am: "2026-12-20T09:00:00.000Z", rolle: "planer", kennung: "lf-0123456789abcdef012345", buch: gen },
        }),
        basisPerson("p2", "planer", {
          lohnfreigabe: {
            am: "2026-11-20T09:00:00.000Z",
            rolle: "planer",
            kennung: "lf-abcdef0123456789abcdef01",
            buch: gen,
            betreiberFreigabe: { status: "ausstehend", seit: "2026-11-25" },
          },
        }),
      ],
    };
    expect(einzelrechtStand(mPlaner, "p1", "2027-01-02")).toBe("karenz");
    expect(einzelrechtStand(mPlaner, "p1", "2027-01-03")).toBe("ok");
    expect(einzelrechtStand(mPlaner, "p2", "2026-12-24")).toBe("wartet");
    expect(einzelrechtStand(mPlaner, "p2", "2026-12-25")).toBe("verfallen");
    const verfallen = verfallAnwenden(mPlaner, new Date("2026-12-27T09:00:00.000Z"), "2026-12-27");
    expect(verfallen.anzahl).toBe(1);
    expect(verfallen.mandant.personen.find((p) => p.id === "p2").lohnfreigabe).toBeUndefined();
    expect(verfallen.mandant.lohnfreigabeVerlauf.at(-1)).toMatchObject({ aktion: "verfallen", person: "p2" });
    /* Falsche Generation -> fail-closed */
    widerrufeSetzen(new Set(), "g-fedcba9876543210");
    expect(einzelrechtStand(mPlaner, "p1", "2027-01-10")).toBe("fehlt");
    widerrufeSetzen(null, null);

    /* HTTP POST /api/lohnfreigabe-standard */
    const raum = "p12-lohnstd";
    await B.bestandSchreiben(laden(), raum, {
      version: VERSION,
      mandanten: [{
        id: "m-ls",
        name: "Lohnstd Betrieb",
        status: "aktiv",
        tarif: "pro",
        einheiten: [{ id: "e1" }],
        dienstarten: [{ id: "F", name: "Früh" }],
        personen: [basisPerson("l1", "leitung")],
        einstellungen: { ruhezeit: 11 },
        abweichungen: {},
        anfragen: [],
        nachrichten: [],
        abwesenheiten: [],
      }],
    }, { durch: "P12" });
    const bt = await betreiberMitFaktor(raum);

    /* Vorankündigung allein (Env = 2027-01, Stichtag = 2026-12-27) -> 2027-01 abgewiesen */
    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = "2027-01";
    const zuFruehFrist = await anfrage(daten, "/api/lohnfreigabe-standard", {
      token: bt.token,
      rumpf: { mandantId: "m-ls", ab: "2027-01", zweifaktor: bt.code() },
    });
    expect(zuFruehFrist.status).toBe(409);
    expect(zuFruehFrist.json.code).toBe("STANDARD_VORANKUENDIGUNG");

    /* Env-Untergrenze allein (Env = 2027-02, Stichtag = 2026-12-01 — 1 Monat Frist wäre erfüllt) -> 2027-01 abgewiesen */
    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = "2027-02";
    const msVorher = Date.now();
    vi.setSystemTime(new Date("2026-12-01T09:00:00.000Z"));
    const btDez01 = await betreiberMitFaktor(raum);
    const codeDez01 = btDez01.code();
    expect(new Date().toISOString().slice(0, 10)).toBe("2026-12-01");
    const zuFruehEnv = await anfrage(daten, "/api/lohnfreigabe-standard", {
      token: btDez01.token,
      rumpf: { mandantId: "m-ls", ab: "2027-01", zweifaktor: codeDez01 },
    });
    expect(zuFruehEnv.status).toBe(409);
    expect(zuFruehEnv.json.code).toBe("STANDARD_VORANKUENDIGUNG");
    vi.setSystemTime(new Date(msVorher));

    const ein = await anfrage(daten, "/api/lohnfreigabe-standard", {
      token: bt.token,
      rumpf: { mandantId: "m-ls", ab: "2027-02", zweifaktor: bt.code() },
    });
    expect(ein.status, ein.roh).toBe(200);
    expect(ein.json.quittung).toBeTruthy();
    const mNach = (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0];
    expect(mNach.einstellungen.lohnFreigabeStandard.ab).toBe("2027-02");
    expect(mNach.nachrichten.some((n) => n.art === "lohnStandardAngekuendigt")).toBe(true);

    const zurueck = await anfrage(daten, "/api/lohnfreigabe-standard", {
      token: bt.token,
      rumpf: { mandantId: "m-ls", zuruecknehmen: true, zweifaktor: bt.code() },
    });
    expect(zurueck.status, zurueck.roh).toBe(200);
    const replay = await anfrage(daten, "/api/lohnfreigabe-standard", {
      token: bt.token,
      rumpf: { mandantId: "m-ls", wiederherstellen: ein.json.quittung, zweifaktor: bt.code() },
    });
    expect(replay.status).toBe(409);
    expect(replay.json.code).toBe("STANDARD_ZURUECKGENOMMEN");
  }, 120_000);
});

describe("P12 E2E — PB-35 Alle 8 Branchenpakete & read-only AVR/BDSW/PeBeM-Katalog", () => {
  it("kennzeichnet alle 8 Pakete sowie AVR, BDSW und PeBeM strikt als schreibbar: false (tief gefroren & HTTP)", async () => {
    expect([...AKTIVE_Z5_BRANCHENPAKETE].sort()).toEqual([...ACHT_PAKETE].sort());
    const katalog = tarifdatenKatalogReferenz({ stichtag: "2026-12-27" });
    expect(katalog).not.toBeNull();
    erwarteTiefGefroren(katalog);
    erwarteNurLesenFlags(katalog, "katalog");
    erwarteNurLesenFlags(katalog.avr, "katalog.avr");
    expect(katalog.avr.regionenGesamt).toBeGreaterThan(0);
    erwarteNurLesenFlags(katalog.bdsw, "katalog.bdsw");
    expect(katalog.bdsw.laenderGesamt).toBe(16);
    erwarteNurLesenFlags(katalog.pebem, "katalog.pebem");
    expect(Object.keys(katalog.pakete).sort()).toEqual([...ACHT_PAKETE].sort());
    for (const pid of ACHT_PAKETE) {
      erwarteNurLesenFlags(katalog.pakete[pid], `katalog.pakete.${pid}`);
      const ref = branchenTarifdatenReferenz(pid, { stichtag: "2026-12-27" });
      erwarteTiefGefroren(ref);
      erwarteNurLesenFlags(ref, `ref.${pid}`);
      if (ref.avr) erwarteNurLesenFlags(ref.avr, `ref.${pid}.avr`);
      if (ref.bdsw) erwarteNurLesenFlags(ref.bdsw, `ref.${pid}.bdsw`);
      if (ref.pebem) erwarteNurLesenFlags(ref.pebem, `ref.${pid}.pebem`);
      expect(vorlageFuerBranchenpaket(pid).grundgeruest, `${pid}.vorlage`).toBe(true);
    }
    expect(katalog.pakete.ambulante_pflege.pebemAnwendbar).toBe(false);
    expect(katalog.pakete.pflege.pebemAnwendbar).toBe(true);
    expect(katalog.pakete.klinik.pebemAnwendbar).toBe(true);
    expect(branchenTarifdatenReferenz("ambulante_pflege", { stichtag: "2026-12-27" }).pebem.bundesanhaltswerte).toBeNull();

    const raum = "p12-pb35";
    await B.bestandSchreiben(laden(), raum, {
      version: VERSION,
      mandanten: [
        {
          id: "m-pb1",
          name: "Pflege Eins",
          status: "aktiv",
          tarif: "pro",
          einheiten: [{ id: "e1" }],
          dienstarten: [{ id: "F", name: "Früh" }],
          personen: [basisPerson("lp1", "leitung"), basisPerson("mp1", "mitarbeiter")],
          einstellungen: {},
          abweichungen: {},
          anfragen: [],
          nachrichten: [],
          abwesenheiten: [],
        },
        {
          id: "m-pb2",
          name: "Sicherheit Zwei",
          status: "aktiv",
          tarif: "pro",
          einheiten: [{ id: "e1" }],
          dienstarten: [{ id: "F", name: "Früh" }],
          personen: [basisPerson("lp2", "leitung")],
          einstellungen: {},
          abweichungen: {},
          anfragen: [],
          nachrichten: [],
          abwesenheiten: [],
        },
      ],
    }, { durch: "P12" });

    const { token: tokLeitung } = await leitungMitFaktor(raum, "m-pb1", "lp1");
    const tokMa = await maSitzung(raum, "m-pb1", "mp1");

    expect((await anfrage(branchenregelwerke, "/api/branchenregelwerke", { methode: "GET", token: tokMa })).status).toBe(403);
    expect((await anfrage(branchenregelwerke, "/api/branchenregelwerke?mandantId=m-pb2", { methode: "GET", token: tokLeitung })).status).toBe(404);

    const g = await anfrage(branchenregelwerke, "/api/branchenregelwerke?stichtag=2026-12-27", { methode: "GET", token: tokLeitung });
    expect(g.status, g.roh).toBe(200);
    expect([...g.json.branchenPakete].sort()).toEqual([...ACHT_PAKETE].sort());
    expect(g.json.pebem).toMatchObject({ schreibbar: false, pruefstatus: "vorlaeufig", sperrt: false });
    erwarteNurLesenFlags(g.json.tarifdatenKatalog, "http.tarifdatenKatalog");
    erwarteNurLesenFlags(g.json.tarifdatenKatalog.avr, "http.tarifdatenKatalog.avr");
    erwarteNurLesenFlags(g.json.tarifdatenKatalog.bdsw, "http.tarifdatenKatalog.bdsw");
    erwarteNurLesenFlags(g.json.tarifdatenKatalog.pebem, "http.tarifdatenKatalog.pebem");
    for (const pid of ACHT_PAKETE) {
      erwarteNurLesenFlags(g.json.tarifdatenKatalog.pakete[pid], `http.tarifdatenKatalog.pakete.${pid}`);
    }

    const rw = vorlageFuerBranchenpaket("sicherheit");
    rw.id = "p12-rw-sicherheit";
    const sp = await anfrage(branchenregelwerke, "/api/branchenregelwerke", {
      token: tokLeitung,
      rumpf: { aktion: "speichern", regelwerk: rw },
    });
    expect(sp.status, sp.roh).toBe(200);
    expect(sp.json.regelwerk.pruefstatus).toBe("vorlaeufig");
    const g2 = await anfrage(branchenregelwerke, "/api/branchenregelwerke?mandantId=m-pb1", { methode: "GET", token: tokLeitung });
    expect(g2.json.regelwerke).toHaveLength(1);
    expect(g2.json.tarifdatenKatalog.schreibbar).toBe(false);
  }, 120_000);
});

describe("P12 E2E — 70/72 Datenschutzlauf, Hash-Ketten-Anker & Art. 15/16/17", () => {
  it("Datenschutzlauf: vorschau schreibt nichts; synthetisch an anonymisiert Altperson, hält S-8 zurück und sichert vorab", async () => {
    const raum = "p12-dsl";
    const store = laden();
    await B.bestandSchreiben(store, raum, {
      version: VERSION,
      mandanten: [{
        id: "m-ds",
        name: "DS Betrieb",
        status: "aktiv",
        tarif: "pro",
        einheiten: [{ id: "e1" }],
        dienstarten: [{ id: "F", name: "Früh" }],
        aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
        personen: [
          basisPerson("l1", "leitung"),
          basisPerson("alt1", "mitarbeiter", { austritt: "2020-01-31", email: "alt1@example.invalid", telefon: "0000", notizen: "geheim" }),
        ],
        uebergaben: [{ id: "u1", datum: "2020-03-01", text: "synthetisch" }],
        abweichungen: {},
        anfragen: [],
        nachrichten: [],
        abwesenheiten: [],
      }],
    }, { durch: "P12" });
    await store.setJSON(`feeddaten:${raum}:alt1`, { eintraege: [] });
    await store.setJSON(`push:${raum}:m-ds:alt1`, { endpoint: "https://example.invalid/push" });

    const v = await datenschutzLauf(store, { jetzt: new Date(FESTZEIT), modus: "vorschau", spur: false });
    expect(v.modus).toBe("vorschau");
    expect(v.faellig.length).toBeGreaterThanOrEqual(1);
    expect(v.geaendert).toHaveLength(0);
    expect((await B.bestandLesenStreng(store, raum)).bestand.mandanten[0].personen.find((p) => p.id === "alt1").anonym).toBeFalsy();
    expect(await store.get(`feeddaten:${raum}:alt1`, { type: "json" })).not.toBeNull();

    const a = await datenschutzLauf(store, { jetzt: new Date(FESTZEIT), modus: "an", spur: false });
    expect(a.modus).toBe("an");
    expect(a.geaendert.length).toBe(1);
    expect(a.zurueckgehalten.some((z) => z.uebergaben === 1)).toBe(true);
    const nach = (await B.bestandLesenStreng(store, raum)).bestand.mandanten[0];
    const altNach = nach.personen.find((p) => p.id === "alt1");
    expect(altNach.anonym).toBe(true);
    expect(altNach.email).toBe("");
    expect(altNach.vorname).toBe("");
    expect(altNach.nachname).toBe("Ausgeschieden alt1");
    expect(altNach.notizen).toBeUndefined();
    expect(nach.uebergaben).toHaveLength(1);
    expect(nach.personen.find((p) => p.id === "l1").anonym).toBeFalsy();
    expect((await store.list({ prefix: `sicherung:${raum}:` })).blobs.length).toBeGreaterThanOrEqual(1);
    /* Automatische Seiten-Blob-Bereinigung direkt durch datenschutzLauf(modus: "an") ohne manuellen Voraufruf */
    expect(await store.get(`push:${raum}:m-ds:alt1`, { type: "json" })).toBeNull();
    expect(await store.get(`feeddaten:${raum}:alt1`, { type: "json" })).toBeNull();
  }, 120_000);

  it("Regelregister externer Hash-Ketten-Anker (0600, Rollback & Ankerverlust -> 503)", async () => {
    process.env.CENTRIC_REGELREGISTER_SCHREIBEN = "true";
    const raum = "p12-rr";
    const m = A.leererMandant("P12 RR Betrieb", "pflege");
    m.id = "m-rr";
    m.personen = [];
    m.uebergaben = [{ id: "u1", datum: "2020-03-01", text: "synthetisch" }];
    await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "P12" });
    const bt = await betreiberMitFaktor(raum);
    const antrag1 = {
      name: "uebergaben",
      status: "bestaetigt",
      begruendung: "Synthetische Prüfung der Datenschutzstelle abgeschlossen.",
      rechtsgrundlage: { quelle: "Interne Prüfstelle", fundstelle: "Vermerk P12-1", fassung: "1", geprueftAm: "2026-12-26" },
      gueltigAb: "2027-02-15",
    };

    const v1 = await anfrage(daten, "/api/regelregister-aendern", { token: bt.token, rumpf: { aktion: "vorschau", antrag: antrag1, zweifaktor: bt.code() } });
    expect(v1.status, v1.roh).toBe(200);
    const a1 = await anfrage(daten, "/api/regelregister-aendern", { token: bt.token, rumpf: { aktion: "aendern", antrag: antrag1, vorschauHash: v1.json.vorschau.hash, zweifaktor: bt.code() } });
    expect(a1.status, a1.roh).toBe(200);
    expect(a1.json.loeschwirkung.freigegeben).toBe(false);

    const reg1 = await laden().get("regelregister:stand", { type: "json" });
    const antrag2 = { ...antrag1, status: "vorlaeufig", rechtsgrundlage: undefined, gueltigAb: "2027-03-20" };
    const v2 = await anfrage(daten, "/api/regelregister-aendern", { token: bt.token, rumpf: { aktion: "vorschau", antrag: antrag2, zweifaktor: bt.code() } });
    expect(v2.status, v2.roh).toBe(200);
    const a2 = await anfrage(daten, "/api/regelregister-aendern", { token: bt.token, rumpf: { aktion: "aendern", antrag: antrag2, vorschauHash: v2.json.vorschau.hash, zweifaktor: bt.code() } });
    expect(a2.status, a2.roh).toBe(200);

    const anker = await registerAnkerLesen({ zustandVerz: zustand, pfeffer: PFEFFER });
    expect(anker.anzahl).toBe(2);
    if (process.platform !== "win32") {
      expect((await stat(path.join(zustand, REGISTER_ANKER_DATEI))).mode & 0o777).toBe(0o600);
    }

    await laden().setJSON("regelregister:stand", reg1);
    const rb = await anfrage(daten, "/api/regelregister", { methode: "GET", token: bt.token });
    expect(rb.status).toBe(503);
    expect(rb.json.code).toBe("REGISTER_UNGUELTIG");

    await rm(path.join(zustand, REGISTER_ANKER_DATEI), { force: true });
    const ohneAnker = await anfrage(daten, "/api/regelregister", { methode: "GET", token: bt.token });
    expect(ohneAnker.status).toBe(503);
    expect(ohneAnker.json.code).toBe("REGISTER_UNGUELTIG");
    expect(await readdir(zustand)).not.toContain(REGISTER_ANKER_DATEI);
  }, 120_000);

  it("Art. 15 Auskunft & Art. 16 Berichtigung als Nachtrag (Original byte-gleich, Fremdauskunft 403)", async () => {
    process.env.CENTRIC_BERICHTIGUNG_NACHTRAG = "true";
    const raum = "p12-art1516";
    const einIso = "2026-10-01T08:00:00.000Z";
    await B.bestandSchreiben(laden(), raum, {
      version: VERSION,
      mandanten: [{
        id: "m-a16",
        name: "Art1516 Betrieb",
        status: "aktiv",
        tarif: "pro",
        pakete: ["sicherheit"],
        einheiten: [{ id: "e1", name: "Objekt 1" }],
        objekte: [{ id: "ob1", name: "Werk", posten: [{ id: "po1", name: "Tor", soll: { F: 1 } }, { id: "po2", name: "Halle", soll: { F: 1 } }] }],
        dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
        postenPlan: { "ma1|2026-12-20": "po1" },
        personen: [basisPerson("l1", "leitung"), basisPerson("ma1", "mitarbeiter"), basisPerson("ma2", "mitarbeiter")],
        einstellungen: {
          ruhezeit: 11,
          branchenmodule: { posten: { an: false, eingeschaltetAm: einIso, geaendertAm: einIso, geaendertVon: "l1" } },
        },
        abweichungen: {},
        anfragen: [],
        nachrichten: [],
        abwesenheiten: [],
      }],
    }, { durch: "P12" });

    const lt = await leitungMitFaktor(raum, "m-a16", "l1");
    const tokMa1 = await maSitzung(raum, "m-a16", "ma1");

    expect((await anfrage(daten, "/api/auskunft?person=ma2", { methode: "GET", token: tokMa1 })).status).toBe(403);

    const art16 = await anfrage(daten, "/api/modul-berichtigung", {
      token: lt.token,
      rumpf: {
        mandantId: "m-a16",
        modul: "posten",
        feld: "postenPlan",
        schluessel: "ma1|2026-12-20",
        wert: "po2",
        grund: "art16",
        aktenzeichen: "DS-2026-012",
        zweifaktor: lt.code(),
      },
    });
    expect(art16.status, art16.roh).toBe(200);
    expect(art16.json.berichtigung.id).toBeTruthy();

    /* Original in Ablage bleibt byte-gleich */
    const rohM = (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0];
    expect(rohM.postenPlan["ma1|2026-12-20"]).toBe("po1");
    expect(rohM.modulBerichtigungen).toHaveLength(1);

    /* Art. 15 Selbstauskunft liefert maschinenlesbares JSON inkl. Berichtigungsverlauf */
    const art15 = await anfrage(daten, "/api/auskunft", { methode: "GET", token: tokMa1 });
    expect(art15.status, art15.roh).toBe(200);
    expect(art15.json.format).toBe("centric-auskunft");
    expect(art15.json.person.id).toBe("ma1");
    expect(art15.json.modulberichtigungen).toHaveLength(1);
    expect(art15.json.modulberichtigungen[0]).toMatchObject({
      modul: "posten",
      feld: "postenPlan",
      datum: "2026-12-20",
      original: "po1",
      berichtigt: "po2",
      grund: "Art. 16 DSGVO",
    });
    expect(art15.json.modulberichtigungHinweis).toContain("Art. 16 DSGVO");
  }, 120_000);
});
