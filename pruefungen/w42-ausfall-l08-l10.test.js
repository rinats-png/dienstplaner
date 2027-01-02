/* ==========================================================================
   W42 — Technische Schließung Ausfallkette / Zustellung / BR-Sicht (L-08, L-09, L-10)

   Deckt ab (strikt offline, synthetische Daten, 0 Live-Mails/Push/KI):
   - L-08 (21.01): `akt.setzeAutomatisierung` schreibt `einstellungen.ausfallkette`
     im Server-Kontext über `schreibenBestaetigt` (sofortiges `PUT /api/bestand` +
     Rücklese-Bestätigung `liesZumVergleich`). Bei `422 AUSFALLKETTE_ZUSTELLPRUEFUNG_FEHLT`
     rollt der lokale Stand sauber zurück, der Ausstand wird bereinigt und die
     tatsächliche Server-Fehlermeldung zurückgegeben; mit echten `:mail`- & `:push`-
     Zustellbelegen wird der Serverstand inkl. `geaendertAm`/`geaendertVon` bestätigt.
   - L-09 (21.01): `zustellpruefungImStoreBelegt` begrenzt `durchsicht` getrennt je
     Kanal (`:mail` vs. `:push`), sodass `>= 5.000` `:mail`-Belege vor `:push`-
     Schlüsseln nicht mehr zu falsch-negativem `pushOk: false` führen.
   - L-10 (20.03 / 22.02): `einstellungenPositiv` in `server/lib/sicht.mjs` projiziert
     `einsatzAuswertung.aktiv` für `betriebsrat` (und Nicht-Leitungsrollen) über
     `einsatzAuswertungFreigegeben({ einstellungen: w }, true)` statt roh `v.aktiv === true`,
     sodass eine Erhöhung von `mitbestimmungsnachweis.stand` sofort konsistent als
     `aktiv: false` erscheint.
   zeit-ok: feste Zeitstempel (JETZT_ISO / JETZT_MS), keine Systemuhr.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const SPM = vi.hoisted(() => ({
  schreib: null,
  liesZumVergleich: null,
  zugangsdaten: () => ({}),
  ausstehendWert: null,
  verworfenAnzahl: 0,
}));

vi.mock("../src/speicher.js", async (importOriginal) => {
  const orig = await importOriginal();
  return {
    ...orig,
    schreib: (...a) => (SPM.schreib ? SPM.schreib(...a) : orig.schreib(...a)),
    liesZumVergleich: (...a) => (SPM.liesZumVergleich ? SPM.liesZumVergleich(...a) : orig.liesZumVergleich(...a)),
    zugangsdaten: () => SPM.zugangsdaten(),
    schreibenAusstehend: () => false,
    ausstehend: () => SPM.ausstehendWert,
    allesAusstehendeVerwerfen: () => {
      SPM.verworfenAnzahl += 1;
      SPM.ausstehendWert = null;
    },
  };
});

import { aktionenEinstellungen } from "../src/app/aktionen/einstellungen.js";
import { ausfallketteBestaetigt } from "../src/lib/ausfallkette-bestaetigt.js";
import { zustellpruefungImStoreBelegt, statusSchluessel } from "../server/lib/versand.mjs";
import { betriebSicht, betriebSichtSchicht } from "../server/lib/sicht.mjs";
import { einsatzAuswertungFreigegeben } from "../server/lib/entwurfsmodell-aktivierung.mjs";
import { einsatzOptInEinstellungen } from "./hilfen/einsatzauswertung-optin.mjs";

const WIRT = "127.0.0.1:3000";
const RAUM = "w42-l08-l10";
const JETZT_ISO = "2026-12-20T10:00:00.000Z";
const JETZT_MS = Date.parse(JETZT_ISO);

let wurzel;
let laden;
let daten;
let kontoSchreiben;
let ablageSchluessel;
let B;
let anfrageNr = 0;
let aktuell = null;
const T = {};

const person = (id, rolle) => ({
  id,
  vorname: `V${id}`,
  nachname: `N${id}`,
  rolle,
  bereich: "e1",
  status: "aktiv",
  eintritt: "2020-01-01",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
});

const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  anfrageNr += 1;
  const kopf = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.42.${Math.floor(anfrageNr / 250)}.${anfrageNr % 250}`,
  };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const res = await daten(
    new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers: kopf,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
    }),
    {},
  );
  const roh = await res.text();
  let parsed = {};
  try { parsed = JSON.parse(roh); } catch { /* leer */ }
  return { status: res.status, roh, ...parsed };
};

async function baueOberflaeche(personId, rolle, { mitStandZuruecknehmen = false } = {}) {
  const r = await anfrage("/api/bestand", { methode: "GET", token: T[personId] });
  expect(r.status).toBe(200);
  const ref = { current: { ...JSON.parse(JSON.stringify(r.bestand)), session: { mandantId: "m1" } } };
  const o = {
    ref,
    etag: r.etag,
    token: T[personId],
    meldungen: [],
    zurueckgenommen: [],
  };
  const k = {
    ref,
    melde: (t, s) => o.meldungen.push([t, s]),
    upd: (fn) => { ref.current = fn(ref.current); },
    mUpd: (fn) => {
      ref.current = {
        ...ref.current,
        mandanten: ref.current.mandanten.map((m) => (m.id === "m1" ? fn(m) : m)),
      };
    },
    get sitz() {
      return {
        rolle: "kunde",
        zugangRolle: rolle,
        mandant: ref.current.mandanten[0],
        person: { id: personId, rolle, vorname: `V${personId}`, nachname: `N${personId}` },
      };
    },
    ...(mitStandZuruecknehmen
      ? {
        standZuruecknehmen: (alt) => {
          o.zurueckgenommen.push(alt);
          SPM.verworfenAnzahl += 1;
          SPM.ausstehendWert = null;
          ref.current = { ...alt, session: ref.current.session };
        },
      }
      : {}),
  };
  o.akt = aktionenEinstellungen(k);
  o.lokal = () => ref.current.mandanten[0];
  return o;
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w42-l08-l10-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  }
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");

  await B.bestandSchreiben(
    laden(),
    RAUM,
    {
      version: 9,
      mandanten: [{
        id: "m1",
        name: "Synthetischer Betrieb W42",
        status: "aktiv",
        einstellungen: { ausfallkette: { an: false, notfallParallel: false } },
        einheiten: [{ id: "e1", name: "Station 1" }],
        dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
        personen: [
          person("l1", "leitung"),
          person("p1", "planer"),
          person("s1", "subplaner"),
          person("a1", "mitarbeiter"),
          person("br1", "betriebsrat"),
        ],
        abweichungen: {},
        einstempeln: {},
        erfassung: {},
        anfragen: [],
        notrufe: [],
        nachrichten: [],
        abwesenheiten: [],
      }],
    },
    { durch: "Pruefung" },
  );

  const konten = [
    ["l1", "leitung", "W42L-AAAA-0001"],
    ["p1", "planer", "W42P-AAAA-0002"],
  ];
  for (const [id, rolle, code] of konten) {
    await kontoSchreiben(laden(), ablageSchluessel(code), {
      name: id,
      bestand: RAUM,
      rolle,
      person: id,
      betrieb: 0,
      mandantId: "m1",
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    T[id] = (await anfrage("/api/anmelden", { rumpf: { zugangscode: code } })).token;
  }

  SPM.schreib = (bestand, opt) => (async () => {
    const { session: _s, ...rest } = bestand;
    const e = await anfrage("/api/bestand", {
      methode: "PUT",
      token: aktuell.token,
      rumpf: { bestand: rest, etag: aktuell.etag, durch: opt.durch },
    });
    if (e.status === 200) {
      aktuell.etag = e.etag;
      SPM.ausstehendWert = null;
      opt.onGespeichert(bestand);
    } else if (e.status === 409) {
      opt.onKonflikt(e);
    } else {
      const lage = { status: e.status, art: "abgewiesen", text: e.text || e.fehler };
      SPM.ausstehendWert = lage;
      opt.onFehler(lage);
    }
  })();

  SPM.liesZumVergleich = async () => {
    const r = await anfrage("/api/bestand", { methode: "GET", token: aktuell.token });
    if (r.status !== 200) throw new Error("Lesen fehlgeschlagen.");
    return r.bestand;
  };
});

afterAll(async () => {
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("W42 L-08: setzeAutomatisierung mit schreibenBestaetigt & 422-Rollback", () => {
  it("weist 422 AUSFALLKETTE_ZUSTELLPRUEFUNG_FEHLT sichtbar ab, rollt lokalen Stand zurück und bereinigt Ausstand", async () => {
    SPM.verworfenAnzahl = 0;
    const o = await baueOberflaeche("l1", "leitung", { mitStandZuruecknehmen: true });
    aktuell = o;

    const res = await o.akt.setzeAutomatisierung({
      ausfallketteAn: true,
      freigabeRef: "BR-2026-W42",
      zustellpruefungOk: true,
      zustellpruefungAm: JETZT_ISO,
      zustellpruefungRef: "ZP-2026-W42",
    });

    expect(res.ok).toBe(false);
    expect(res.text).toContain("reale, nicht-trockene Zustellung für E-Mail und Push nachgewiesen");
    expect(o.lokal().einstellungen.ausfallkette).toEqual({ an: false, notfallParallel: false });
    expect(o.zurueckgenommen).toHaveLength(1);
    expect(SPM.ausstehendWert).toBeNull();
    expect(o.meldungen.at(-1)?.[0]).toContain("E-Mail und Push");
    expect(o.meldungen.at(-1)?.[1]).toBeNull();

    // Nur Mail-Beleg hinterlegen -> Server-422 nennt präzise fehlenden Push-Beleg
    await laden().setJSON(statusSchluessel(RAUM, "m1", "zp-mail-1", "mail"), {
      status: "gesendet",
      zeit: "2026-12-20T09:55:00.000Z",
    });
    const oOhneStandCb = await baueOberflaeche("l1", "leitung", { mitStandZuruecknehmen: false });
    aktuell = oOhneStandCb;
    const resNurMail = await oOhneStandCb.akt.setzeAutomatisierung({
      ausfallketteAn: true,
      freigabeRef: "BR-2026-W42",
      zustellpruefungOk: true,
      zustellpruefungAm: JETZT_ISO,
      zustellpruefungRef: "ZP-2026-W42",
    });
    expect(resNurMail.ok).toBe(false);
    expect(resNurMail.text).toContain("Zustellung für Push nachgewiesen");
    expect(oOhneStandCb.lokal().einstellungen.ausfallkette).toEqual({ an: false, notfallParallel: false });
    expect(SPM.ausstehendWert).toBeNull();
  });

  it("meldet Nichtübernahme bei fehlendem org.edit-Recht (200 ohne Übernahme) und bestätigt Erfolg mit echten Mail- & Push-Belegen", async () => {
    await laden().setJSON(statusSchluessel(RAUM, "m1", "zp-push-1", "push"), {
      status: "gesendet",
      zeit: "2026-12-20T09:56:00.000Z",
    });

    // Planer ohne org.edit: Server ignoriert ausfallkette-Änderung (200), Rücklese-Prüfung erkennt Abweichung fail-closed
    const oPlaner = await baueOberflaeche("p1", "planer");
    aktuell = oPlaner;
    const resPlaner = await oPlaner.akt.setzeAutomatisierung({ notfallParallel: true });
    expect(resPlaner.ok).toBe(false);
    expect(oPlaner.lokal().einstellungen.ausfallkette).toEqual({ an: false, notfallParallel: false });

    // Leitung mit echten Mail- + Push-Belegen: Server akzeptiert & Rücklesung übernimmt geaendertAm/geaendertVon
    const oLeitung = await baueOberflaeche("l1", "leitung");
    aktuell = oLeitung;
    const resOk = await oLeitung.akt.setzeAutomatisierung({
      ausfallketteAn: true,
      freigabeRef: "  BR-2026-W42  ",
      zustellpruefungOk: true,
      zustellpruefungAm: JETZT_ISO,
      zustellpruefungRef: "  ZP-2026-W42  ",
      notfallParallel: true,
    });
    expect(resOk.ok).toBe(true);
    expect(oLeitung.lokal().einstellungen.ausfallkette).toMatchObject({
      an: true,
      freigabeRef: "BR-2026-W42",
      zustellpruefungOk: true,
      zustellpruefungAm: JETZT_ISO,
      zustellpruefungRef: "ZP-2026-W42",
      notfallParallel: true,
      geaendertVon: "l1",
    });
    expect(typeof oLeitung.lokal().einstellungen.ausfallkette.geaendertAm).toBe("string");
    expect(ausfallketteBestaetigt({ an: true, notfallParallel: true, freigabeRef: "BR-2026-W42" }, { an: false })).toBe(false);
  });
});

describe("W42 L-09: zustellpruefungImStoreBelegt ohne Kanal-Starvation ab >= 5.000 Mail-Belegen", () => {
  it("findet gültigen Push-Beleg hinter 5.500 lexikografisch vorangehenden Mail-Schlüsseln und begrenzt store.get pro Kanal", async () => {
    const praefix = "zustellung:r-skala:m1:";
    const mailBlobs = Array.from({ length: 5500 }, (_, i) => ({
      key: `${praefix}a-${String(i).padStart(5, "0")}:mail`,
    }));
    const pushBlobs = [
      { key: `${praefix}z-00001:push` },
    ];

    // Fall 1: Erster Mail-Beleg gültig, danach 5.499 weitere Mail-Schlüssel, am Ende 1 gültiger Push-Beleg
    let getAufrufe1 = 0;
    const store1 = {
      list: async () => ({ blobs: [...mailBlobs, ...pushBlobs] }),
      get: async (key) => {
        getAufrufe1 += 1;
        if (key === `${praefix}a-00000:mail` || key === `${praefix}z-00001:push`) {
          return { status: "gesendet", zeit: "2026-12-20T09:00:00.000Z" };
        }
        return { status: "gesendet", trocken: true, zeit: "2026-12-20T09:00:00.000Z" };
      },
    };
    const erg1 = await zustellpruefungImStoreBelegt(store1, "r-skala", "m1", { durchsicht: 5000, jetzt: JETZT_MS });
    expect(erg1).toEqual({ ok: true, mailOk: true, pushOk: true });
    expect(getAufrufe1).toBe(2);

    // Fall 2: Alle 5.500 Mail-Belege sind Trockenläufe -> Mail bricht nach genau 5.000 gets ab, Push dahinter wird trotzdem geprüft
    let mailGets = 0;
    let pushGets = 0;
    const store2 = {
      list: async () => ({ blobs: [...mailBlobs, ...pushBlobs] }),
      get: async (key) => {
        if (key.endsWith(":mail")) {
          mailGets += 1;
          return { status: "gesendet", trocken: true, zeit: "2026-12-20T09:00:00.000Z" };
        }
        pushGets += 1;
        return { status: "gesendet", zeit: "2026-12-20T09:00:00.000Z" };
      },
    };
    const erg2 = await zustellpruefungImStoreBelegt(store2, "r-skala", "m1", { durchsicht: 5000, jetzt: JETZT_MS });
    expect(erg2).toEqual({ ok: false, mailOk: false, pushOk: true });
    expect(mailGets).toBe(5000);
    expect(pushGets).toBe(1);
  });
});

describe("W42 L-10: einstellungenPositiv projiziert einsatzAuswertung.aktiv konsistent nach Mitbestimmungs-Stand", () => {
  const baueMandant = (einst) => ({
    id: "m1",
    name: "BR-Sicht Testbetrieb",
    einheiten: [{ id: "e1", name: "Station 1" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
    personen: [
      person("l1", "leitung"),
      person("s1", "subplaner"),
      person("a1", "mitarbeiter"),
      person("br1", "betriebsrat"),
    ],
    abweichungen: {},
    abwesenheiten: [],
    anfragen: [],
    nachrichten: [],
    einstellungen: einst,
  });

  it("zeigt einsatzAuswertung.aktiv === false für Betriebsrat, Beschäftigte und Schichtverantwortung sobald mitbestimmungsnachweis.stand erhöht wurde", () => {
    const optIn = einsatzOptInEinstellungen();
    const mGueltig = baueMandant(optIn);
    expect(einsatzAuswertungFreigegeben(mGueltig, true)).toBe(true);
    expect(betriebSicht(mGueltig, { rolle: "betriebsrat", ich: "br1" }).einstellungen.einsatzAuswertung).toEqual({
      aktiv: true,
      vertretungsModus: "mit_vertretung",
    });

    // Mitbestimmungsnachweis auf Stand 2 erhöht, während einsatzAuswertung noch nachweisStand: 1 und roh aktiv: true trägt
    const mNachStandErhoehung = baueMandant({
      ...optIn,
      mitbestimmungsnachweis: {
        ...optIn.mitbestimmungsnachweis,
        stand: 2,
      },
    });
    expect(mNachStandErhoehung.einstellungen.einsatzAuswertung.aktiv).toBe(true);
    expect(einsatzAuswertungFreigegeben(mNachStandErhoehung, true)).toBe(false);

    expect(betriebSicht(mNachStandErhoehung, { rolle: "betriebsrat", ich: "br1" }).einstellungen.einsatzAuswertung).toEqual({
      aktiv: false,
      vertretungsModus: "mit_vertretung",
    });
    expect(betriebSicht(mNachStandErhoehung, { rolle: "mitarbeiter", ich: "a1" }).einstellungen.einsatzAuswertung).toEqual({
      aktiv: false,
    });
    expect(
      betriebSichtSchicht(mNachStandErhoehung, {
        rolle: "subplaner",
        ich: "s1",
        eigene: new Set(["e1"]),
        pool: new Set(),
        heute: "2026-12-20",
      }).einstellungen.einsatzAuswertung,
    ).toEqual({ aktiv: false });

    // Auch ohne gültigen Mitbestimmungsnachweis bleibt roh eingetragenes aktiv: true fail-closed inaktiv
    const mOhneNachweis = baueMandant({
      einsatzAuswertung: { aktiv: true, vertretungsModus: "mit_vertretung", nachweisStand: 1 },
    });
    expect(betriebSicht(mOhneNachweis, { rolle: "betriebsrat", ich: "br1" }).einstellungen.einsatzAuswertung).toEqual({
      aktiv: false,
      vertretungsModus: "mit_vertretung",
    });
  });
});
