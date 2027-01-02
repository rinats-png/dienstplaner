/* ==========================================================================
   W33-KI-PARITY — Parität aller 19 CENTRIC-Intelligence-Funktionen (0 Netz)

   Prüft mit rein synthetischen Daten und 0 Netzaufrufen:
   1. Einheitliches `quelle: "gemini"` in F4/F11/F12, F10/F14, F13, F15 & F18
      sowie deterministischen Rückfall bei geschlossenem Gate/Dispatcher.
   2. 54-F5-Randfälle in `leckPruefen` & `nachrichtenEntwurf` (`person.id` =
      en/pl/tr/EN/PL/TR vs. de, Leerzeichen-/Groß-/Kleinschreibung, Nutztext,
      Klarname) — ohne jede Lockerung des PII-/KENNUNG_ROH-Schutzes.
   3. Konfigurierbares `parallelJeBetrieb` (Default 2, optional 1..6) in
      `limits.mjs` und `gemini-server.mjs` (fail-closed `null` außerhalb 1..6).
   4. Einheitliches Fehlermapping (402 Budget vs. 429 Gründe vs. 503/504,
      GATE_GESCHLOSSEN, AbortError/TimeoutError) in F10/F14, F13, F16 & F17.
   5. 19-Funktions-Katalogparität und strikte Sicherheitsvorgaben
      (`klarnamenGesperrt: true`, `zdrClaim: false`, AVV ungesetzt, LIVE=aus).
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { aenderungsuebersicht, aenderungsstandErzeugen } from "../server/lib/intelligence/funktionen/aenderungsuebersicht.mjs";
import { leitstandMitDispatcher } from "../server/lib/intelligence/funktionen/leitstand-fakten.mjs";
import { personalansatzMitDispatcher } from "../server/lib/intelligence/funktionen/personalansatz-fakten.mjs";
import { planvorschlagMitDispatcher } from "../server/lib/intelligence/funktionen/planvorschlag-fakten.mjs";
import { begutachten } from "../server/lib/intelligence/funktionen/gutachten.mjs";
import { nachrichtenEntwurf } from "../server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs";
import { sperrlisteBilden, leckPruefen } from "../server/lib/intelligence/leckpruefung.mjs";
import { fremdtextBloecke } from "../server/lib/intelligence/kapsel.mjs";
import {
  PARALLEL_JE_BETRIEB_STANDARD,
  PARALLEL_JE_BETRIEB_OPTION_BEREICH,
  parallelJeBetriebAufloesen,
} from "../server/lib/intelligence/gateway/limits.mjs";
import {
  GEMINI_FUNKTIONS_KATALOG_19,
  geminiGatePruefen,
  geminiLaufzeitFuerServer,
  erzeugeProduktivesGeminiGateway,
  geminiBetreiberUebersicht,
} from "../server/lib/intelligence/transport/gemini-server.mjs";
import { geminiKatalogParitaetPruefen } from "../server/lib/intelligence/transport/gemini-dispatcher.mjs";
import { GEMINI_ENV_NAMEN } from "../server/lib/intelligence/transport/gemini-status.mjs";
import { erzeugeSchluesselbund, SCHLUESSEL_NAMEN } from "../server/lib/intelligence/gateway/schluessel.mjs";
import { FEHLER_GRUENDE_TEXTE } from "../src/ansichten/intelligence/fehler-meldungen.js";
import { personalansatzVomServer, PERSONALANSATZ_SERVER_TEXTE } from "../src/ansichten/personalansatz.jsx";
import { planvorschlagErklaerungHolen, VORSCHLAG_TEXTE } from "../src/ansichten/planer-vorschlag.jsx";
import { regelUebersetzenVomServer, regelKonflikteVomServer, REGEL_SERVER_TEXTE } from "../src/komponenten/vorgaben-hilfen.jsx";

const HEUTE = "2026-11-16";
const YM = "2099-03";
const ZR = { von: "2099-03-01", bis: "2099-03-31" };
const TAG = "2099-03-04";
const AM = "2026-12-01T08:00:00.000Z";
const AN = { prozess: () => "an", laufzeit: () => "an" };

const BUND_ENV = {
  [SCHLUESSEL_NAMEN.alias]: randomBytes(32).toString("hex"),
  [SCHLUESSEL_NAMEN.mac]: randomBytes(32).toString("hex"),
};

const md = (n) => ({ mo_do: n, fr: n, sa: n, so: n });
const person = (id, rolle = "mitarbeiter", extra = {}) => ({
  id,
  vorname: `Vor${id}`,
  nachname: `Nach${id}`,
  rolle,
  bereich: "e1",
  wochenstunden: 35,
  imSchichtdienst: rolle === "mitarbeiter",
  qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  ...extra,
});

const betrieb = (extra = {}) => ({
  id: "m-w33",
  name: "Synth Betrieb",
  bundesland: "HB",
  einheiten: [{ id: "e1", name: "Station Eins", bedarf: { F: md(2) } }],
  dienstarten: [{ id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", pause: 0, mindest: md(2) }],
  qualifikationen: [],
  personen: [
    person("lt", "leitung"),
    person("pl", "planer"),
    person("m1", "mitarbeiter"),
    person("m2", "mitarbeiter"),
  ],
  zyklus: { tage: ["F"] },
  anker: HEUTE,
  abweichungen: { [`m1|${TAG}`]: "F", [`m2|${TAG}`]: "F" },
  abwesenheiten: [],
  anfragen: [{ id: "a1", personId: "m1", typ: "tausch", status: "offen", datum: HEUTE }],
  nachrichten: [],
  einstellungen: {
    ruhezeit: 11,
    maxFolge: 6,
    kiSteuerung: {
      betrieb: { an: true, am: AM },
      betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
      funktionen: Object.fromEntries(["F4", "F10", "F11", "F12", "F13", "F14", "F15", "F18"].map((f) => [f, { an: true, am: AM }])),
    },
  },
  ...extra,
});

const fertigGateway = (text) => ({
  ausfuehren: vi.fn(async () => ({
    status: "fertig",
    auftragId: "w33synth01",
    ergebnis: { text },
    kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
  })),
});

const fertigDispatcher = (text, bereit = true) => ({
  status: vi.fn(() => ({ bereit })),
  ausfuehren: vi.fn(async () => ({
    ok: true,
    modus: "gemini_gateway",
    ergebnis: {
      status: "fertig",
      auftragId: "w33synth02",
      ergebnis: { text },
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    },
  })),
});

const berichtF13 = {
  ok: true,
  ym: YM,
  zusammenfassung: {
    eigeneEinteilungen: 6,
    stellen: { gesamt: 6, voll: 6, unterbesetzt: 0 },
    konflikte: { gesamt: 0 },
  },
  kategorien: [{ kategorie: "gesetz", status: "erfuellt", anzahl: 0, vorgaben: [] }],
  konflikte: [],
};

const mkErr = (name) => Object.assign(new Error(name), { name });

describe("W33-KI-PARITY 1: Einheitliches quelle: \"gemini\" (F4/F10/F11/F12/F13/F14/F15/F18)", () => {
  it("kennzeichnet erfolgreiche KI-Zusammenfassungen konsistent mit quelle: \"gemini\"", async () => {
    const m = betrieb();
    const sitzung = { rolle: "leitung", person: "lt", bestand: "raum-w33", betrieb: 0, mandantId: "m-w33" };

    // F4, F11, F12
    const mLeitstand = betrieb({
      dienstarten: [{ id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", pause: 0, mindest: md(5) }],
    });
    for (const fn of ["F4", "F11", "F12"]) {
      const d = fertigDispatcher("Hinweis ohne Zusatzwerte.");
      const zr = fn === "F12" ? { von: "2026-11-01", bis: "2026-11-30" } : { von: HEUTE, bis: "2026-11-22" };
      const r = await leitstandMitDispatcher({ dispatcher: d, sitzung, funktion: fn, sicht: mLeitstand, rohMandant: mLeitstand, zeitraum: zr, heute: HEUTE });
      expect(r.zusammenfassung, fn).toMatchObject({
        verfuegbar: true,
        quelle: "gemini",
        kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
      });
    }

    // F10, F14
    for (const [fn, parameter] of [["F10", undefined], ["F14", { personalansatz: 1 }]]) {
      const d = fertigDispatcher("Aktuell ohne Zusatzwerte.");
      const r = await personalansatzMitDispatcher({
        dispatcher: d,
        sitzung,
        funktion: fn,
        sicht: m,
        rohMandant: m,
        zeitraum: { von: HEUTE, bis: "2026-11-22" },
        heute: HEUTE,
        ...(parameter ? { parameter } : {}),
        imTarif: true,
      });
      expect(r.zusammenfassung, fn).toMatchObject({
        verfuegbar: true,
        quelle: "gemini",
        kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
      });
    }

    // F13
    const d13 = fertigDispatcher("Neue Einteilungen: 6.");
    const r13 = await planvorschlagMitDispatcher({
      dispatcher: d13,
      sitzung,
      bericht: berichtF13,
      ym: YM,
      heute: HEUTE,
      rohMandant: m,
      freigegeben: true,
      planertextFreigegeben: true,
    });
    expect(r13.zusammenfassung).toMatchObject({
      verfuegbar: true,
      quelle: "gemini",
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });

    // F15
    const alt = betrieb({ zyklus: undefined, abweichungen: {} });
    const vorStand = await aenderungsstandErzeugen({
      sitzung,
      anfrage: { zeitraum: ZR },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [alt] }),
      schalter: AN,
      funktionenFreigegeben: ["F15"],
    });
    const gw15 = fertigGateway("Es gibt Planänderungen.");
    const r15 = await aenderungsuebersicht({
      sitzung,
      anfrage: { zeitraum: ZR },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [m] }),
      ladeStand: async () => ({ zellen: vorStand.zellen, am: "2026-11-01T00:00:00.000Z" }),
      gateway: gw15,
      schalter: AN,
      funktionenFreigegeben: ["F15"],
    });
    expect(r15.quelle).toBe("berechnet");
    expect(r15.zusammenfassung).toEqual({
      verfuegbar: true,
      quelle: "gemini",
      text: "Es gibt Planänderungen.",
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });

    // F18
    const d18 = fertigDispatcher("Zusammenfassung ohne neue Kennzahlen.");
    const r18 = await begutachten({
      sitzung,
      anfrage: { ym: YM },
      heute: HEUTE,
      ladeBestand: async () => ({ version: 9, mandanten: [m] }),
      freigegeben: true,
      dispatcher: d18,
      rohMandant: m,
    });
    expect(r18.quelle).toBe("berechnet");
    expect(r18.zusammenfassung).toEqual({
      verfuegbar: true,
      quelle: "gemini",
      text: "Zusammenfassung ohne neue Kennzahlen.",
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });
  });

  it("liefert bei geschlossenem Dispatcher deterministische Rückfälle mit 0 Aufrufen", async () => {
    const m = betrieb();
    const sitzung = { rolle: "leitung", person: "lt", bestand: "raum-w33", betrieb: 0, mandantId: "m-w33" };
    const dZu = fertigDispatcher("darf nicht kommen", false);

    expect((await leitstandMitDispatcher({ dispatcher: dZu, sitzung, funktion: "F4", sicht: m, zeitraum: { von: HEUTE, bis: "2026-11-22" }, heute: HEUTE })).zusammenfassung).toBeNull();
    expect((await personalansatzMitDispatcher({ dispatcher: dZu, sitzung, funktion: "F10", sicht: m, zeitraum: { von: HEUTE, bis: "2026-11-22" }, heute: HEUTE, imTarif: true })).zusammenfassung).toBeNull();
    expect((await planvorschlagMitDispatcher({ dispatcher: dZu, sitzung, bericht: berichtF13, ym: YM, heute: HEUTE, rohMandant: m, freigegeben: true, planertextFreigegeben: true })).zusammenfassung).toBeNull();
    expect((await begutachten({ sitzung, anfrage: { ym: YM }, heute: HEUTE, ladeBestand: async () => ({ version: 9, mandanten: [m] }), freigegeben: true, dispatcher: dZu })).zusammenfassung).toBeUndefined();
    expect(dZu.ausfuehren).not.toHaveBeenCalled();
  });
});

describe("W33-KI-PARITY 2: 54-F5 Sprache-Header & KENNUNG_ROH-Randfälle", () => {
  const sp = sperrlisteBilden({
    id: "b-f5",
    name: "F5 Randfall",
    personen: [
      { id: "en", vorname: "QxvorE", nachname: "QxnachE" },
      { id: "pl", vorname: "QxvorP", nachname: "QxnachP" },
      { id: "tr", vorname: "QxvorT", nachname: "QxnachT" },
      { id: "de", vorname: "QxvorD", nachname: "QxnachD" },
      { id: "EN", vorname: "QxvorEG", nachname: "QxnachEG" },
      { id: "PL", vorname: "QxvorPG", nachname: "QxnachPG" },
      { id: "TR", vorname: "QxvorTG", nachname: "QxnachTG" },
    ],
  }, { raum: "raum-f5" });

  it("erlaubt exakte Transport-Header Sprache: en|pl|tr auch bei Groß-/Kleinschreibungs-IDs", () => {
    for (const lang of ["en", "pl", "tr"]) {
      const paket = {
        funktion: "F5",
        fakten: [],
        fremdtext: fremdtextBloecke(["Stichworte: Teamsitzung morgen", `Sprache: ${lang}`]),
      };
      expect(leckPruefen(paket, sp), lang).toEqual({ ok: true, befunde: [] });
    }
  });

  it("blockiert Sprache: de, Leerzeichen-/Case-/Newline-Varianten, Nutztext-IDs und Klarnamen fail-closed", () => {
    const gesperrt = [
      ["Sprache: de", "de"],
      ["Sprache: en ", "trailing space en"],
      ["Sprache:  tr", "double space tr"],
      ["Sprache: EN", "uppercase EN"],
      ["sprache: tr", "lowercase key tr"],
      ["Sprache: tr\n", "newline tr"],
      ["Sprache: en\nextra", "suffix en"],
    ];
    for (const [header, label] of gesperrt) {
      const r = leckPruefen({
        funktion: "F5",
        fakten: [],
        fremdtext: [
          { kapselId: "k0", text: "Stichworte: Teamsitzung" },
          { kapselId: "k1", text: header },
        ],
      }, sp);
      expect(r.ok, label).toBe(false);
      expect(r.befunde.map((b) => b.kategorie), label).toContain("KENNUNG_ROH");
    }

    for (const lang of ["en", "pl", "tr"]) {
      const nutztext = leckPruefen({
        funktion: "F5",
        fakten: [],
        fremdtext: fremdtextBloecke([`Stichworte: Info an ${lang} morgen`, `Sprache: ${lang}`]),
      }, sp);
      expect(nutztext.ok, lang).toBe(false);
      expect(nutztext.befunde, lang).toEqual(expect.arrayContaining([
        expect.objectContaining({ kategorie: "KENNUNG_ROH", pfad: "$.fremdtext[0].text" }),
      ]));
    }

    for (const [vorname, lang] of [["En", "en"], ["Tr", "tr"]]) {
      const spKlar = sperrlisteBilden({ id: "b-k", name: "Test", personen: [{ id: lang, vorname, nachname: "Qxnach" }] }, { raum: "r-k" });
      const rKlar = leckPruefen({
        funktion: "F5",
        fakten: [],
        fremdtext: fremdtextBloecke(["Stichworte: Teamsitzung", `Sprache: ${lang}`]),
      }, spKlar);
      expect(rKlar.ok, lang).toBe(false);
      expect(rKlar.befunde.map((b) => b.kategorie), lang).toContain("KLARNAME");
    }
  });

  it("nachrichtenEntwurf weist Großschreibung und Leerraum im Sprachparameter mit KI_EINGABE ab", async () => {
    const m = betrieb();
    const sitzung = { rolle: "leitung", person: "lt", bestand: "raum-w33", betrieb: 0 };
    for (const sprache of ["EN", " en", "de ", "tr\n", "PL"]) {
      await expect(nachrichtenEntwurf({
        sitzung,
        anfrage: { vorlage: "freitext", stichworte: "Teamsitzung morgen", sprache },
        heute: HEUTE,
        ladeBestand: async () => ({ version: 9, mandanten: [m] }),
        schalter: AN,
        funktionenFreigegeben: ["F5"],
      }), JSON.stringify(sprache)).rejects.toMatchObject({ code: "KI_EINGABE" });
    }
  });
});

describe("W33-KI-PARITY 3: parallelJeBetrieb (Default 2, optional 1..6)", () => {
  const envOffen = {
    [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
    [GEMINI_ENV_NAMEN.schluessel]: "AIzaSyW33TestKey_0123456789abcdef",
    [GEMINI_ENV_NAMEN.endpunkt]: "vertex_gemini",
    [GEMINI_ENV_NAMEN.projekt]: "centric-w33-test",
    [GEMINI_ENV_NAMEN.region]: "europe-west3",
    [GEMINI_ENV_NAMEN.avvDatum]: "2026-12-01",
    [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "100",
  };
  const basisOpts = (extra = {}) => ({
    env: envOffen,
    jetzt: () => Date.UTC(2026, 11, 31, 12),
    ladeBestand: async () => ({ version: 9, mandanten: [] }),
    schluesselbund: erzeugeSchluesselbund({ env: BUND_ENV }),
    audit: { pflicht: async () => true, melden: async () => true },
    tarifFuer: () => "intelligence",
    senke: async () => {},
    startStand: { betriebe: {}, gesamt: { tag: "2026-12-31", credits: 0, kostenTag: 0 } },
    fetchFn: vi.fn(),
    ...extra,
  });

  it("validiert parallelJeBetriebAufloesen strikt auf undefined -> 2 und Ganzzahl 1..6", () => {
    expect(PARALLEL_JE_BETRIEB_STANDARD).toBe(2);
    expect(PARALLEL_JE_BETRIEB_OPTION_BEREICH).toEqual({ min: 1, max: 6 });
    expect(parallelJeBetriebAufloesen(undefined)).toBe(2);
    for (const n of [1, 2, 3, 4, 5, 6]) expect(parallelJeBetriebAufloesen(n)).toBe(n);
    for (const bad of [0, -1, 7, 100, 1.5, "3", Number.NaN, Number.POSITIVE_INFINITY, null, {}]) {
      expect(() => parallelJeBetriebAufloesen(bad), String(bad)).toThrow(/1\.\.6/);
    }
  });

  it("erzeugeProduktivesGeminiGateway & geminiLaufzeitFuerServer setzen Default 2, erlauben 1..6 und sperren Ungültiges fail-closed", () => {
    const defGw = erzeugeProduktivesGeminiGateway(basisOpts());
    expect(defGw).not.toBeNull();
    expect(defGw.limits.k.parallelJeBetrieb).toBe(2);

    const sechsGw = erzeugeProduktivesGeminiGateway(basisOpts({ parallelJeBetrieb: 6 }));
    expect(sechsGw).not.toBeNull();
    expect(sechsGw.limits.k.parallelJeBetrieb).toBe(6);

    const fetchFn = vi.fn();
    for (const bad of [0, 7, 1.5, "4", Number.NaN]) {
      expect(erzeugeProduktivesGeminiGateway(basisOpts({ parallelJeBetrieb: bad, fetchFn })), String(bad)).toBeNull();
      expect(geminiLaufzeitFuerServer({
        ...basisOpts({ parallelJeBetrieb: bad, fetchFn }),
        versionen: { engine: "1.0", regelstand: "1.0", tarifstand: "2026-12" },
        erlaubeTrockenlauf: true,
      }), `laufzeit:${bad}`).toBeNull();
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("W33-KI-PARITY 4: Fehlermapping (F10/F14, F13, F16, F17) & 19-Funktions-Gate", () => {
  const bericht = { ok: true, ym: "2026-11", kategorien: [] };
  const HELFER = [
    {
      name: "F10/F14 personalansatzVomServer",
      run: (fn) => personalansatzVomServer({ funktion: "F10" }, fn).then((r) => r.meldung),
      texte: PERSONALANSATZ_SERVER_TEXTE,
    },
    {
      name: "F13 planvorschlagErklaerungHolen",
      run: (fn) => planvorschlagErklaerungHolen({ bericht }, fn).then((r) => r.meldung),
      texte: {
        aus: VORSCHLAG_TEXTE.erklaerungAus,
        verboten: VORSCHLAG_TEXTE.erklaerungVerboten,
        kontingent: VORSCHLAG_TEXTE.erklaerungKontingent,
        zuViele: VORSCHLAG_TEXTE.erklaerungZuViele,
        voruebergehend: VORSCHLAG_TEXTE.erklaerungVoruebergehend,
      },
    },
    {
      name: "F16 regelUebersetzenVomServer",
      run: (fn) => regelUebersetzenVomServer("Nach N kein F", "vg-1", fn).then((r) => r.meldung),
      texte: REGEL_SERVER_TEXTE,
    },
    {
      name: "F17 regelKonflikteVomServer",
      run: (fn) => regelKonflikteVomServer(fn).then((r) => r.meldung),
      texte: REGEL_SERVER_TEXTE,
    },
  ];

  for (const h of HELFER) {
    it(`${h.name}: unterscheidet 402 Budget, 429 Rate-Limit-Gründe, GATE_GESCHLOSSEN und 503/504/Timeout`, async () => {
      expect(await h.run(async () => ({ status: 402 }))).toBe(FEHLER_GRUENDE_TEXTE.kontingent);
      expect(await h.run(async () => ({ status: 429, daten: { code: "KI_KONTINGENT" } }))).toBe(FEHLER_GRUENDE_TEXTE.kontingent);
      expect(await h.run(async () => ({ status: 429, daten: { grund: "parallel" } }))).toBe(FEHLER_GRUENDE_TEXTE.parallel);
      expect(await h.run(async () => ({ status: 429, daten: { grund: "kostenfenster" } }))).toBe(FEHLER_GRUENDE_TEXTE.kostenfenster);
      expect(await h.run(async () => ({ status: 429, daten: { grund: "tageslimit" } }))).toBe(FEHLER_GRUENDE_TEXTE.tageslimit);
      expect(await h.run(async () => ({ status: 429 }))).toBe(h.texte.zuViele);
      expect(await h.run(async () => ({ status: 403, daten: { code: "GATE_GESCHLOSSEN" } }))).toBe(FEHLER_GRUENDE_TEXTE.gateGeschlossen);
      expect(await h.run(async () => ({ status: 503, daten: { code: "GATE_GESCHLOSSEN" } }))).toBe(FEHLER_GRUENDE_TEXTE.gateGeschlossen);
      expect(await h.run(async () => ({ status: 503 }))).toBe(h.texte.voruebergehend);
      expect(await h.run(async () => ({ status: 504 }))).toBe(h.texte.voruebergehend);
      expect(await h.run(async () => { throw mkErr("AbortError"); })).toBe(h.texte.voruebergehend);
      expect(await h.run(async () => { throw mkErr("TimeoutError"); })).toBe(h.texte.voruebergehend);
    });
  }

  it("19-Funktions-Katalog hat Parität; Gate bleibt mit LIVE=aus und ohne AVV geschlossen (klarnamenGesperrt, zdrClaim=false)", () => {
    expect(GEMINI_FUNKTIONS_KATALOG_19).toHaveLength(19);
    expect(geminiKatalogParitaetPruefen().ok).toBe(true);
    const gate = geminiGatePruefen({ [GEMINI_ENV_NAMEN.liveSchalter]: "aus" });
    expect(gate.offen).toBe(false);
    expect(gate.fehlend).toEqual(expect.arrayContaining(["LIVE_SCHALTER_AUS", "AVV_DATUM_FEHLT"]));
    expect(gate.status.klarnamenGesperrt).toBe(true);
    const uebersicht = geminiBetreiberUebersicht({ env: { [GEMINI_ENV_NAMEN.liveSchalter]: "aus" } });
    expect(uebersicht.zdrClaim).toBe(false);
  });
});
