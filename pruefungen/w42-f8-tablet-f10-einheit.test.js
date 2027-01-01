/* ==========================================================================
   Wave 42 — T1-6 (54-F10) & T1-7 (54-F8 / 79):
   1. T1-6 (54-F10): Explizite & konsistente `einheit: "h" | "%"` auf
      `kennzahl.wert`-Fakten in `personalansatz-fakten.mjs`, Schema-Durchstich
      über `faktenpaketBilden` ("h" / "prozent"), `ausgabePruefen` (P-02)
      und `personalansatzGegenrechnung` / `rechenkernGegenrechnungErzeugen` (P-10).
   2. T1-7 (54-F8 / 79): Vollständige Anbindung von `TabletModellvergleich.jsx`
      an `POST /api/schichtmodell-analyse` inkl. Lade-/Fehler-/Recovery-/
      Deterministik-Darstellung (4 Ebenen + Kleingruppenschutz + KI-Entwurf),
      Rollen-/Tarifbeachtung (`F8_ROLLEN` + `f8ImTarif`), Crystal 1.5 Tokens.
   Rein synthetische Daten, 0 Netzaufrufe, 0,00 € API-Kosten.
   // zeit-ok: feste Systemzeit (fake timers) bzw. feste ISO-Stichtage für deterministische Prüfungen.
   ========================================================================== */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";

const PRUEFMERKMAL = "w42-tablet-f8-bearer-token";

const speicherState = vi.hoisted(() => ({
  zugang: null,
  token: null,
}));

vi.mock("../src/speicher.js", () => ({
  zugangsdaten: () => speicherState.zugang,
  sitzungsKopf: (extra = null) => ({
    "content-type": "application/json",
    ...(speicherState.token ? { authorization: `Bearer ${speicherState.token}` } : {}),
    ...(extra || {}),
  }),
}));

const hookState = vi.hoisted(() => ({
  slots: [],
  cursor: 0,
  effects: [],
}));

function resetHooks() {
  for (const slot of hookState.slots) {
    if (slot && typeof slot.cleanup === "function") {
      slot.cleanup();
      slot.cleanup = null;
    }
  }
  hookState.slots = [];
  hookState.cursor = 0;
  hookState.effects = [];
}

function depsGleich(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (!Object.is(a[i], b[i])) return false;
  }
  return true;
}

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    useState(init) {
      const idx = hookState.cursor++;
      if (!(idx in hookState.slots)) {
        hookState.slots[idx] = { value: typeof init === "function" ? init() : init };
      }
      const slot = hookState.slots[idx];
      const setState = (next) => {
        slot.value = typeof next === "function" ? next(slot.value) : next;
      };
      return [slot.value, setState];
    },
    useRef(init) {
      const idx = hookState.cursor++;
      if (!(idx in hookState.slots)) {
        hookState.slots[idx] = { current: init };
      }
      return hookState.slots[idx];
    },
    useMemo(fn, deps) {
      const idx = hookState.cursor++;
      const prev = hookState.slots[idx];
      if (!prev || !depsGleich(prev.deps, deps)) {
        hookState.slots[idx] = { value: fn(), deps };
      }
      return hookState.slots[idx].value;
    },
    useCallback(fn, deps) {
      const idx = hookState.cursor++;
      const prev = hookState.slots[idx];
      if (!prev || !depsGleich(prev.deps, deps)) {
        hookState.slots[idx] = { value: fn, deps };
      }
      return hookState.slots[idx].value;
    },
    useEffect(fn, deps) {
      const idx = hookState.cursor++;
      const prev = hookState.slots[idx];
      if (!prev || !depsGleich(prev.deps, deps)) {
        const oldCleanup = prev && typeof prev.cleanup === "function" ? prev.cleanup : null;
        hookState.slots[idx] = { deps, cleanup: null };
        hookState.effects.push({ idx, fn, oldCleanup });
      }
    },
  };
});

import {
  TabletModellvergleich,
  f8ZustandTon,
  istGueltigerF8Stichtag,
  istValideF8Antwort,
  istValideF8Erklaerung,
  pruefeF8Berechtigung,
} from "../src/tablet/TabletModellvergleich.jsx";
import { HINWEIS_SCHICHTMODELL } from "../server/lib/schichtmodell-analyse.mjs";
import { TARIF_FEHLERCODES } from "../server/lib/tarifzugriff.mjs";
import { PERSONALANSATZ_KENNZAHLEN, SZENARIO_KENNZAHLEN } from "../server/lib/personalansatz.mjs";
import {
  personalansatzFaktenquelle,
  personalansatzGegenrechnung,
  personalansatzKennzahlenGeprueft,
} from "../server/lib/intelligence/funktionen/personalansatz-fakten.mjs";
import { rechenkernGegenrechnungErzeugen } from "../server/lib/intelligence/funktionen/rechenkern-gegenrechnung.mjs";
import { faktenpaketBilden } from "../server/lib/intelligence/faktenpaket.mjs";
import { pruefeFaktenpaket } from "../server/lib/intelligence/schemas.mjs";
import { ausgabePruefen } from "../server/lib/intelligence/gateway/pruefer.mjs";
import { sperrlisteBilden } from "../server/lib/intelligence/leckpruefung.mjs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";

const HEUTE_ISO = "2026-12-20";
const AM_ISO = "2026-12-01T08:00:00.000Z";
const ALIAS_SCHLUESSEL = Buffer.from("5b0e9c1d7a3f48e26c1b9d0a4e7f3c2b8a6d1e9f0c3b7a5d2e8f1c4b6a9d0e3f", "hex");
const VERSIONEN = { engine: "1.0.0", regelstand: "2026-12", tarifstand: "2026-12" };

const KI_F8_AN = {
  betrieb: { an: true, am: AM_ISO },
  funktionen: { F8: { an: true, am: AM_ISO } },
  betriebsratFrage: { antwort: "nein", am: AM_ISO, vonRolle: "leitung" },
};

function renderMitHooks(Komponente, props) {
  hookState.cursor = 0;
  hookState.effects = [];
  const tree = Komponente(props);
  for (const eff of hookState.effects.splice(0)) {
    if (eff.oldCleanup) eff.oldCleanup();
    const cleanup = eff.fn();
    if (typeof cleanup === "function" && hookState.slots[eff.idx]) {
      hookState.slots[eff.idx].cleanup = cleanup;
    }
  }
  return tree;
}

function findeAlle(node, pruefe, acc = []) {
  if (!node || typeof node !== "object") return acc;
  if (Array.isArray(node)) {
    for (const kind of node) findeAlle(kind, pruefe, acc);
    return acc;
  }
  if (node.props) {
    if (pruefe(node)) acc.push(node);
    findeAlle(node.props.children, pruefe, acc);
  }
  return acc;
}

function knotenText(node) {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(knotenText).join("");
  if (typeof node === "object" && node.props) return knotenText(node.props.children);
  return "";
}

async function flushMikrotasks(runden = 6) {
  for (let i = 0; i < runden; i += 1) {
    await Promise.resolve();
  }
}

function mockResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => "2026-12-20T12:00:00.000Z" },
    json: async () => body,
  };
}

function synthPersonalansatzBetrieb() {
  const mindest = { mo_do: 2, fr: 2, sa: 2, so: 2 };
  const personen = [
    { id: "lt1", vorname: "Klara", nachname: "Synthetik", rolle: "leitung", bereich: "e1", wochenstunden: 40, imSchichtdienst: false },
    ...Array.from({ length: 6 }, (_, i) => ({
      id: `ma${i + 1}`,
      vorname: `Kraft${i + 1}`,
      nachname: `Nord${i + 1}`,
      rolle: "mitarbeiter",
      bereich: "e1",
      zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
      wochenstunden: 38.5,
      imSchichtdienst: true,
      qualifikationen: ["q1"],
    })),
  ];
  return {
    id: "m-f10-w42",
    name: "Synthetikhaus Nord",
    bundesland: "HB",
    anker: "2026-01-05",
    einheiten: [{ id: "e1", name: "Station Eins", pool: false, bedarf: { F: mindest, S: mindest } }],
    qualifikationen: [{ id: "q1", name: "Fachkraft" }],
    dienstarten: [
      { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 0, mindest, mindestQual: { q1: 1 } },
      { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 0, mindest },
    ],
    zyklus: { tage: ["F", "F", "S", "S", "-", "-", "-"] },
    personen,
    abweichungen: { "ma1|2026-12-20": "F", "ma2|2026-12-20": "F", "ma3|2026-12-20": "S", "ma4|2026-12-20": "S" },
    abwesenheiten: [],
    anfragen: [],
    nachrichten: [],
    einstellungen: { ruhezeit: 11, maxFolge: 6, maxUrlaubJeEinheit: 2 },
  };
}

function beispielRangfolge() {
  return [
    {
      rang: 1,
      modellId: "fuenf-schicht",
      modellName: "5-Schicht-System",
      status: "empfohlen",
      gesamtScore: 91.4,
      harteBlocker: [],
      erklaerSaetze: ["Deckungsgrad 96,5 %."],
      simulation: {
        tageFolge: ["F", "F", "S", "S", "N", "-", "-"],
        besetzung: { status: "gemessen", deckungsgradPct: 96.5, slotsGesamt: 40, unterdeckteSchichten: 0, leereSchichten: 0, qualifikationsLuecken: 0 },
        zuordnung: { regulaerAnzahl: 10, reserveAnzahl: 2 },
        legalitaet: { ruhezeitVerletzungen: 0, tageUeberZehnStunden: 0, wochenstundenUeberschritten: 0, serieUeberschritten: 0 },
        sollzeit: { modellWochenstunden: 38.5, sollWochenstunden: 38.5, abweichungWochenstunden: 0, freischichtenVorschlagJahr: 0 },
        stresstest: [{ anteil: 0, modus: "gleichmaessig", betroffenAnzahl: 0, unterdeckteSchichten: 0, leereSchichten: 0, qualLuecken: 0, haltbar: true }],
      },
    },
  ];
}

function f8BeispielAntwort(extra = {}) {
  return {
    ok: true,
    stichtag: "2026-12-20",
    zyklusTage: 7,
    betrachteteTage: 7,
    zustaende: ["regelkonform"],
    ebenen: {
      legalitaet: {
        ruhezeitVerletzungen: 0,
        tageUeberZehnStunden: 0,
        wochenstunden: 38.5,
        laengsteSerie: 5,
        serieGrenze: 6,
        serieUeberschritten: 0,
        wochenstundenUeberschritten: 0,
        nichtPruefbareDienste: 0,
      },
      machbarkeit: {
        deckungsgrad: 96.5,
        unterdeckteDienste: 0,
        bedarfStundenJeWoche: 224,
        kapazitaetStundenJeWoche: 231,
        fehlendeQualifikationsSlots: 0,
        qualifikationenNichtAusgewiesen: 0,
      },
      robustheit: {
        unterdecktBei1Ausfaellen: 0,
        unterdecktBei2Ausfaellen: 1,
        unterdecktBei3Ausfaellen: 3,
        unterdecktBeiUrlaubsspitze: 2,
        unterdecktBeiHoehererMindestbesetzung: 1,
        qualifikationsSlotsBeiEinemAusfall: 0,
      },
      wechselbelastung: {
        nachtserie: 2,
        dienstserie: 5,
        rueckwaertswechsel: 1,
        einzeldienste: 0,
        gruppen: 3,
        versatzTage: 2,
      },
      branchenmodule: null,
    },
    bewertung: [
      "Legalität: regelkonform bei Ruhezeit, Dienstlänge, Wochenstunden und Dienstserie.",
      "Machbarkeit: Deckungsgrad 96,5 %, Bedarf 224 h gegen Kapazität 231 h je Woche.",
      "Robustheit: unterdeckte Dienste bei einem, zwei, drei Ausfällen: 0, 1, 3; bei 20 % Urlaubsspitze: 2.",
      "Wechselbelastung: höchstens 2 Nächte und 5 Dienste am Stück, 1 Rückwärtswechsel je Zyklus.",
    ],
    hinweis: HINWEIS_SCHICHTMODELL,
    ...extra,
  };
}

function tabletSitz({ rolle = "leitung", zugangRolle = rolle, personRolle = rolle, kiSteuerung = KI_F8_AN, tarif, tarifVerlauf, extra = {} } = {}) {
  const mandant = {
    id: "m-tab-f8",
    name: "Testbetrieb Tablet F8",
    einheiten: [{ id: "e-1", name: "Team A", pool: false }],
    dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00" }],
    zyklus: { wochen: 1, tage: ["F", "F", "F", "F", "F", "-", "-"] },
    personen: [{ id: "p-lt", vorname: "Lina", nachname: "Leitung", rolle: personRolle || "leitung", einheit: "e-1" }],
    einstellungen: kiSteuerung ? { kiSteuerung: structuredClone(kiSteuerung) } : {},
    ...(tarif !== undefined ? { tarif } : {}),
    ...(tarifVerlauf !== undefined ? { tarifVerlauf } : {}),
  };
  return {
    mandant,
    rolle,
    zugangRolle,
    person: personRolle ? { id: "p-lt", rolle: personRolle } : undefined,
    ...extra,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime("2026-12-20T12:00:00.000Z");
  speicherState.token = PRUEFMERKMAL;
  speicherState.zugang = { rolle: "leitung", demo: false };
  resetHooks();
});

afterEach(() => {
  resetHooks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Wave 42 T1-6 (54-F10): Explizite & konsistente einheit ('h' | '%') auf kennzahl.wert", () => {
  const ZR = { von: "2026-12-20", bis: "2026-12-26" };

  it("befüllt F10- und F14-Kennzahlen exakt und konsistent mit einheit: 'h' | '%' und lässt Zählkennzahlen einheitenlos", () => {
    const m = synthPersonalansatzBetrieb();
    const erwarteteEinheiten = new Map(SZENARIO_KENNZAHLEN.map((k) => [k.id, k.einheit]));

    const f10 = personalansatzKennzahlenGeprueft("F10", m, ZR, HEUTE_ISO, { imTarif: true });
    expect(Array.isArray(f10)).toBe(true);
    expect(f10.length).toBe(PERSONALANSATZ_KENNZAHLEN.length);

    for (const f of f10) {
      expect(f.feld).toBe("kennzahl.wert");
      const soll = erwarteteEinheiten.get(f.ref);
      if (soll === "h" || soll === "%") {
        expect(f.einheit, f.ref).toBe(soll);
      } else {
        expect("einheit" in f, f.ref).toBe(false);
      }
    }

    const f14 = personalansatzKennzahlenGeprueft("F14", m, ZR, HEUTE_ISO, {
      imTarif: true,
      parameter: { personalansatz: 1, abwesenheitsquote: 10 },
    });
    expect(Array.isArray(f14) && f14.length > 0).toBe(true);
    expect(f14.length).toBe(SZENARIO_KENNZAHLEN.length * 3);

    for (const f of f14) {
      const match = /^(basis|variante|differenz)_(.+)$/.exec(f.ref);
      expect(match, f.ref).toBeTruthy();
      const soll = erwarteteEinheiten.get(match[2]);
      if (soll === "h" || soll === "%") {
        expect(f.einheit, f.ref).toBe(soll);
      } else {
        expect("einheit" in f, f.ref).toBe(false);
      }
    }
  });

  it("transportiert 'h' und '%' -> 'prozent' verlustfrei durch faktenpaketBilden, pruefer.mjs (P-02) und P-10-Gegenrechnung", async () => {
    const m = synthPersonalansatzBetrieb();
    const sperrliste = sperrlisteBilden(m, { raum: "raum-w42" });
    const auditEreignisse = [];
    const quelle = personalansatzFaktenquelle(() => HEUTE_ISO, { imTarif: true });

    const { paket } = await faktenpaketBilden({
      sitzung: { rolle: "leitung", person: "lt1", bestand: "raum-w42", betrieb: 0 },
      ladeBestand: () => ({ version: 1, mandanten: [m] }),
      funktion: "F10",
      eingabe: { zeitraum: ZR },
      kontext: "w42-f10-1",
      aliasSchluessel: ALIAS_SCHLUESSEL,
      versionen: VERSIONEN,
      faktenquelle: quelle,
      audit: (e) => auditEreignisse.push(e),
    });

    expect(pruefeFaktenpaket(paket)).toEqual({ ok: true, fehler: [] });
    expect(auditEreignisse.at(-1)).toMatchObject({ art: "ki.faktenpaket.gebildet", verworfen: 0 });

    const kzFakten = paket.fakten.filter((f) => f.feld === "kennzahl.wert");
    expect(kzFakten).toHaveLength(PERSONALANSATZ_KENNZAHLEN.length);
    const nachRef = new Map(kzFakten.map((f) => [f.ref, f]));
    expect(nachRef.get("deckungsgrad").einheit).toBe("prozent");
    expect(nachRef.get("kapazitaetsgrad").einheit).toBe("prozent");
    expect(nachRef.get("bedarfStunden").einheit).toBe("h");
    expect(nachRef.get("kapazitaetStunden").einheit).toBe("h");
    expect(nachRef.get("unterbesetzt").einheit).toBeUndefined();
    expect(nachRef.get("qualOhneReserve").einheit).toBeUndefined();
    for (const f of kzFakten) {
      expect(f.alias).toBeUndefined();
      expect(f.bezugAlias).toBeUndefined();
    }

    // Fremde/unbekannte Maßeinheiten auf kennzahl.wert werden fail-closed verworfen
    const verworfenAudit = [];
    const { paket: paketOhneBoese } = await faktenpaketBilden({
      sitzung: { rolle: "leitung", person: "lt1", bestand: "raum-w42", betrieb: 0 },
      ladeBestand: () => ({ version: 1, mandanten: [m] }),
      funktion: "F10",
      eingabe: { zeitraum: ZR },
      kontext: "w42-f10-bad",
      aliasSchluessel: ALIAS_SCHLUESSEL,
      versionen: VERSIONEN,
      faktenquelle: () => [{ feld: "kennzahl.wert", ref: "kapazitaetStunden", wert: 100, einheit: "euro" }],
      audit: (e) => verworfenAudit.push(e),
    });
    expect(paketOhneBoese.fakten.filter((f) => f.feld === "kennzahl.wert")).toEqual([]);
    expect(verworfenAudit.at(-1)).toMatchObject({ verworfen: 1 });

    // P-02 + P-10 End-to-End: korrekte Einheiten erlaubt, falsche Einheiten auf Zählkennzahlen gesperrt
    const sitzungLt = { rolle: "leitung", person: "lt1", bestand: "raum-w42", betrieb: 0 };
    const sichtLt = bestandFuerRolle({ version: 1, mandanten: [m] }, sitzungLt).mandanten[0];
    const gegenrechnung = rechenkernGegenrechnungErzeugen({
      sichtFuer: () => sichtLt,
      heute: HEUTE_ISO,
      personalansatz: { imTarif: true },
    });
    const deck = String(nachRef.get("deckungsgrad").wert).replace(".", ",");
    const kap = String(nachRef.get("kapazitaetStunden").wert).replace(".", ",");
    const qual = String(nachRef.get("qualOhneReserve").wert);

    const okErg = ausgabePruefen({
      ausgabe: { text: `deckungsgrad beträgt ${deck} %. kapazitaetStunden betragen ${kap} h. qualOhneReserve beträgt ${qual}.` },
      paket,
      sperrliste,
      gegenrechnung,
    });
    expect(okErg.ok).toBe(true);

    const badEinheit = ausgabePruefen({
      ausgabe: { text: `qualOhneReserve beträgt ${qual} Stunden.` },
      paket,
      sperrliste,
      gegenrechnung,
    });
    expect(badEinheit.ok).toBe(false);
    expect(badEinheit.codes).toEqual(["P-02"]);
    expect(badEinheit.ursachen).toContain("einheit");

    // Auch direkte Rohfakten mit einheit: "%" funktionieren in ausgabePruefen und personalansatzGegenrechnung
    const rohMitArt = personalansatzKennzahlenGeprueft("F10", m, ZR, HEUTE_ISO, { imTarif: true })
      .map((f, i) => ({ id: `f.${i}`, art: "zahl", ...f }));
    expect(ausgabePruefen({
      ausgabe: { text: `deckungsgrad beträgt ${deck} %.` },
      paket: { schemaVersion: "1.0", funktion: "F10", zeitraum: ZR, fakten: rohMitArt },
      sperrliste,
    }).ok).toBe(true);

    // Widersprüchliche Einheit auf F10/F14 wird in personalansatzGegenrechnung fail-closed abgelehnt
    expect(personalansatzGegenrechnung({
      ausgabe: { text: "deckungsgrad: 100." },
      paket: { funktion: "F10", zeitraum: ZR, fakten: [{ feld: "kennzahl.wert", art: "zahl", ref: "deckungsgrad", wert: 100, einheit: "h" }] },
    })).toEqual({ ok: false });
    expect(personalansatzGegenrechnung({
      ausgabe: { text: "qualOhneReserve: 0." },
      paket: { funktion: "F10", zeitraum: ZR, fakten: [{ feld: "kennzahl.wert", art: "zahl", ref: "qualOhneReserve", wert: 0, einheit: "h" }] },
    })).toEqual({ ok: false });
  });
});

describe("Wave 42 T1-7 (54-F8 / 79): TabletModellvergleich — vollständige F8-Anbindung & Crystal 1.5", () => {
  it("prüft F8-Stichtag, Antwort, Erklärung, Zustands-Töne und Rollen-/Tarifberechtigung deterministisch", () => {
    expect(istGueltigerF8Stichtag("2026-12-20", HEUTE_ISO)).toBe(true);
    expect(istGueltigerF8Stichtag("2024-02-29", HEUTE_ISO)).toBe(true);
    expect(istGueltigerF8Stichtag("2026-02-29", HEUTE_ISO)).toBe(false);
    expect(istGueltigerF8Stichtag("2019-12-31", HEUTE_ISO)).toBe(false);
    expect(istGueltigerF8Stichtag("2032-01-01", HEUTE_ISO)).toBe(false);
    expect(istGueltigerF8Stichtag("", HEUTE_ISO)).toBe(false);

    expect(istValideF8Antwort(f8BeispielAntwort())).toBe(true);
    expect(istValideF8Antwort({ ...f8BeispielAntwort(), ebenen: [] })).toBe(false);
    expect(f8ZustandTon("regelkonform")).toBe("ok");
    expect(f8ZustandTon("Regelbefunde")).toBe("danger");
    expect(f8ZustandTon("geringe Reserve")).toBe("warn");
    expect(f8ZustandTon("unbekannt")).toBe("neutral");

    expect(pruefeF8Berechtigung({ sitz: tabletSitz({ tarif: "enterprise" }), heuteIso: HEUTE_ISO })).toMatchObject({ aktiv: true, grund: "ok" });
    expect(pruefeF8Berechtigung({ sitz: tabletSitz({ tarif: "corporate" }), heuteIso: HEUTE_ISO })).toMatchObject({ aktiv: true, grund: "ok" });
    expect(pruefeF8Berechtigung({ sitz: tabletSitz({ tarif: "individual" }), heuteIso: HEUTE_ISO })).toMatchObject({ aktiv: true, grund: "ok" });
    expect(pruefeF8Berechtigung({ sitz: tabletSitz({ tarif: "pro" }), heuteIso: HEUTE_ISO })).toMatchObject({ aktiv: false, grund: "tarif" });
    expect(pruefeF8Berechtigung({ sitz: tabletSitz({ tarif: "basis" }), heuteIso: HEUTE_ISO })).toMatchObject({ aktiv: false, grund: "tarif" });
    expect(pruefeF8Berechtigung({ sitz: tabletSitz({ rolle: "planer" }), heuteIso: HEUTE_ISO })).toMatchObject({ aktiv: false, grund: "rolle" });
    expect(pruefeF8Berechtigung({ sitz: tabletSitz({ rolle: "betreiber", personRolle: null }), heuteIso: HEUTE_ISO })).toMatchObject({ aktiv: false, grund: "rolle" });
  });

  it("sendet 0 F8-Aufrufe bei nicht berechtigter Rolle, Sonder-/Demo-Zugang, ausgeschalteter Steuerung oder lokalem Nicht-Enterprise-Tarif", async () => {
    const fetchMock = vi.fn(async (url) => {
      if (url === "/api/dienstmodell/vergleichen") return mockResponse({ ok: true, rangfolge: beispielRangfolge() });
      return mockResponse(f8BeispielAntwort());
    });
    vi.stubGlobal("fetch", fetchMock);

    // 1. Lokaler Tarif 'pro' mit Leitung + F8=OK -> 0 F8-Fetches + Tarif-Hinweis im Tablet
    const sitzPro = tabletSitz({ tarif: "pro" });
    const treePro = renderMitHooks(TabletModellvergleich, { sitz: sitzPro, initialRangfolge: beispielRangfolge() });
    await flushMikrotasks();
    expect(fetchMock.mock.calls.filter(([u]) => u === "/api/schichtmodell-analyse")).toHaveLength(0);
    const tarifHinweis = findeAlle(treePro, (el) => el.props && el.props["data-f8-tarif-hinweis"] !== undefined)[0];
    expect(tarifHinweis).toBeTruthy();
    expect(knotenText(tarifHinweis)).toContain("Enterprise");
    resetHooks();

    // 2. Nicht berechtigte Rollen / Sonderzugänge / abgeschaltete KI-Steuerung -> 0 F8-Fetches
    const gesperrte = [
      [{ rolle: "planer" }, { rolle: "planer" }],
      [{ rolle: "mitarbeiter" }, { rolle: "mitarbeiter" }],
      [{ rolle: "subplaner" }, { rolle: "subplaner" }],
      [{ rolle: "betriebsrat" }, { rolle: "betriebsrat" }],
      [{ rolle: "betreiber", personRolle: null }, { rolle: "betreiber" }],
      [{ rolle: "leitung", extra: { demo: true } }, { rolle: "leitung" }],
      [{ rolle: "leitung", extra: { support: true } }, { rolle: "leitung" }],
      [{ rolle: "leitung", kiSteuerung: { ...KI_F8_AN, funktionen: { F8: { an: false, am: AM_ISO } } } }, { rolle: "leitung" }],
      [{ rolle: "leitung", kiSteuerung: { ...KI_F8_AN, pause: { aktiv: true, nr: 1, am: AM_ISO, vonRolle: "betriebsrat" } } }, { rolle: "leitung" }],
    ];
    for (const [cfg, zug] of gesperrte) {
      speicherState.zugang = zug;
      const tree = renderMitHooks(TabletModellvergleich, { sitz: tabletSitz(cfg), initialRangfolge: beispielRangfolge() });
      await flushMikrotasks();
      expect(findeAlle(tree, (el) => el.props && el.props["data-funktion"] === "F8")).toHaveLength(0);
      resetHooks();
    }
    expect(fetchMock.mock.calls.filter(([u]) => u === "/api/schichtmodell-analyse")).toHaveLength(0);
  });

  it("zeigt Ladezustand (aria-busy), alle 4 deterministischen Ebenen, Kleingruppenschutz, XSS-sicheren KI-Entwurf und Stichtag-Steuerung", async () => {
    let f8Aufloesen;
    const f8Antworten = [];
    const fetchMock = vi.fn((url) => {
      if (url === "/api/schichtmodell-analyse") {
        if (f8Antworten.length > 0) return Promise.resolve(f8Antworten.shift());
        return new Promise((res) => { f8Aufloesen = res; });
      }
      return Promise.resolve(mockResponse({ ok: true, rangfolge: beispielRangfolge() }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const sitz = tabletSitz({
      tarifVerlauf: [
        { ab: "2026-01", von_tarif: "pro", zu_tarif: "pro", datum: "2026-01-01", von: "lt", zustimmung: "bestaetigt" },
        { ab: "2026-10", von_tarif: "pro", zu_tarif: "enterprise", datum: "2026-09-15", von: "lt", zustimmung: "bestaetigt" },
      ],
    });
    let tree = renderMitHooks(TabletModellvergleich, { sitz, initialRangfolge: beispielRangfolge() });

    // Während des initialen Flugs: Lade-Karte mit aria-busy="true"
    tree = renderMitHooks(TabletModellvergleich, { sitz, initialRangfolge: beispielRangfolge() });
    const ladeKarte = findeAlle(tree, (el) => el.props && el.props["data-funktion"] === "F8-laden")[0];
    expect(ladeKarte).toBeTruthy();
    expect(ladeKarte.props["aria-busy"]).toBe("true");
    expect(knotenText(ladeKarte)).toContain("wird vom Server berechnet");

    const f8Call1 = fetchMock.mock.calls.find(([u]) => u === "/api/schichtmodell-analyse");
    expect(f8Call1[1].method).toBe("POST");
    expect(f8Call1[1].headers.authorization).toBe(`Bearer ${PRUEFMERKMAL}`);
    expect(f8Call1[1].body).toBe("{}");

    // Abschluss mit allen 4 Ebenen + validem Gemini-Entwurf (mit XSS-Probe)
    f8Aufloesen(mockResponse(f8BeispielAntwort({
      erklaerung: {
        verfuegbar: true,
        quelle: "gemini",
        text: "<script>void(0)</script> Zyklus zeigt 1 Rückwärtswechsel.",
        kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
      },
    })));
    await flushMikrotasks();

    tree = renderMitHooks(TabletModellvergleich, { sitz, initialRangfolge: beispielRangfolge() });
    const karte = findeAlle(tree, (el) => el.props && el.props["data-funktion"] === "F8")[0];
    expect(karte).toBeTruthy();
    expect(karte.props["aria-label"]).toBe("Schichtmodell-Analyse (deterministisch, mit KI-Entwurf)");

    const txt = knotenText(karte);
    expect(txt).toContain("38,50 h");
    expect(txt).toContain("5 / 6 Tage");
    expect(txt).toContain("96,50 %");
    expect(txt).toContain("224,0 h Bedarf · 231,0 h Kap./W");
    expect(txt).toContain("0 / 1 / 3");
    expect(txt).toContain("Urlaubsspitze (20 %): 2");
    expect(txt).toContain("max. 2 Nächte am Stück");
    expect(txt).toContain(HINWEIS_SCHICHTMODELL);

    const kiBlock = findeAlle(karte, (el) => el.props && el.props["data-f8-erklaerung"] === "gemini")[0];
    expect(kiBlock).toBeTruthy();
    const kiHtml = renderToStaticMarkup(kiBlock);
    expect(kiHtml).toContain("KI-Entwurf · nicht veröffentlicht");
    expect(kiHtml).toContain("geprüft");
    expect(kiHtml).toContain("&lt;script&gt;void(0)&lt;/script&gt;");
    expect(kiHtml).not.toContain("<script>");

    // Ungültiger Stichtag & Stichtag vor Enterprise-Tarif werden clientseitig abgefangen (0 Zusatz-Fetches)
    const stichtagInp = findeAlle(karte, (el) => el.props && el.props.id === "tmv-f8-stichtag")[0];
    expect(stichtagInp).toBeTruthy();
    stichtagInp.props.onChange({ target: { value: "2026-02-29" } });
    tree = renderMitHooks(TabletModellvergleich, { sitz, initialRangfolge: beispielRangfolge() });
    const aktBtn1 = findeAlle(tree, (el) => el.props && typeof el.props.onClick === "function" && knotenText(el).trim() === "Analyse aktualisieren")[0];
    aktBtn1.props.onClick();
    tree = renderMitHooks(TabletModellvergleich, { sitz, initialRangfolge: beispielRangfolge() });
    expect(findeAlle(tree, (el) => el.props && el.props["data-f8-stichtag-fehler"] !== undefined)).toHaveLength(1);
    expect(fetchMock.mock.calls.filter(([u]) => u === "/api/schichtmodell-analyse")).toHaveLength(1);

    // Historischer Stichtag im 'pro'-Monat 2026-05 -> Tarif-Hinweis am Feld, 0 Zusatz-Fetches
    const stichtagInp2 = findeAlle(tree, (el) => el.props && el.props.id === "tmv-f8-stichtag")[0];
    stichtagInp2.props.onChange({ target: { value: "2026-05-15" } });
    tree = renderMitHooks(TabletModellvergleich, { sitz, initialRangfolge: beispielRangfolge() });
    findeAlle(tree, (el) => el.props && typeof el.props.onClick === "function" && knotenText(el).trim() === "Analyse aktualisieren")[0].props.onClick();
    tree = renderMitHooks(TabletModellvergleich, { sitz, initialRangfolge: beispielRangfolge() });
    expect(knotenText(findeAlle(tree, (el) => el.props && el.props["data-f8-stichtag-fehler"] !== undefined)[0])).toContain("Enterprise");
    expect(fetchMock.mock.calls.filter(([u]) => u === "/api/schichtmodell-analyse")).toHaveLength(1);

    // Gültiger Stichtag 2026-12-15 -> POST mit { stichtag: "2026-12-15" } und Kleingruppenschutz + ungültiger KI-Erklärung (fail-closed verworfen)
    f8Antworten.push(mockResponse(f8BeispielAntwort({
      stichtag: "2026-12-15",
      ebenen: { ...f8BeispielAntwort().ebenen, machbarkeit: null, robustheit: null },
      erklaerung: { verfuegbar: true, quelle: "fremd", text: "Verboten", kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false } },
    })));
    findeAlle(tree, (el) => el.props && el.props.id === "tmv-f8-stichtag")[0].props.onChange({ target: { value: "2026-12-15" } });
    tree = renderMitHooks(TabletModellvergleich, { sitz, initialRangfolge: beispielRangfolge() });
    findeAlle(tree, (el) => el.props && typeof el.props.onClick === "function" && knotenText(el).trim() === "Analyse aktualisieren")[0].props.onClick();
    tree = renderMitHooks(TabletModellvergleich, { sitz, initialRangfolge: beispielRangfolge() });
    await flushMikrotasks();
    tree = renderMitHooks(TabletModellvergleich, { sitz, initialRangfolge: beispielRangfolge() });

    const f8Calls = fetchMock.mock.calls.filter(([u]) => u === "/api/schichtmodell-analyse");
    expect(f8Calls).toHaveLength(2);
    expect(JSON.parse(f8Calls[1][1].body)).toEqual({ stichtag: "2026-12-15" });

    const karteKlein = findeAlle(tree, (el) => el.props && el.props["data-funktion"] === "F8")[0];
    expect(karteKlein.props["aria-label"]).toBe("Schichtmodell-Analyse (ohne KI)");
    expect(knotenText(karteKlein)).toContain("Stichtag 2026-12-15");
    expect(knotenText(karteKlein)).toContain("nicht ausgewiesen");
    expect(knotenText(karteKlein)).not.toContain("Verboten");
    expect(istValideF8Erklaerung({ verfuegbar: true, quelle: "fremd", text: "x", kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false } })).toBe(false);
  });

  it("behandelt Serverfehler (401 2FA, 402 Kontingent, 403 Tarif, 422 Kein Zyklus, 503, Timeout) sauber und stellt per Recovery-Button wieder her", async () => {
    const antwortQueue = [
      mockResponse({ fehler: "Zweiter Faktor nötig.", zweifaktor: "neu-anmelden" }, 401),
      mockResponse({ ok: false, code: "KI_KONTINGENT", fehler: "Erschöpft" }, 402),
      mockResponse({ ok: false, code: TARIF_FEHLERCODES.NICHT_ENTHALTEN, fehler: "Nicht enthalten" }, 403),
      mockResponse({ fehler: "Keine Folge", code: "KEIN_ZYKLUS" }, 422),
      mockResponse({ fehler: "Wartung" }, 503),
      f8BeispielAntwort(),
    ];
    let wurfNaechstesMal = false;
    const fetchMock = vi.fn(async (url) => {
      if (url !== "/api/schichtmodell-analyse") return mockResponse({ ok: true, rangfolge: beispielRangfolge() });
      if (wurfNaechstesMal) {
        wurfNaechstesMal = false;
        const err = new Error("Abgebrochen");
        err.name = "TimeoutError";
        throw err;
      }
      const n = antwortQueue.shift();
      return n && n.status ? n : mockResponse(n);
    });
    vi.stubGlobal("fetch", fetchMock);

    // Mandant ohne lokales tarif-Feld (wie in der Kunden-Rollensicht aus sicht.mjs)
    const sitz = tabletSitz();

    const klickeErneut = async () => {
      let tree = renderMitHooks(TabletModellvergleich, { sitz, initialRangfolge: beispielRangfolge() });
      const btn = findeAlle(tree, (el) => el.props && typeof el.props.onClick === "function" && knotenText(el).trim() === "Erneut versuchen")[0];
      expect(btn).toBeTruthy();
      btn.props.onClick();
      tree = renderMitHooks(TabletModellvergleich, { sitz, initialRangfolge: beispielRangfolge() });
      await flushMikrotasks();
      return renderMitHooks(TabletModellvergleich, { sitz, initialRangfolge: beispielRangfolge() });
    };

    // 1) 401 mit zweifaktor: "neu-anmelden"
    renderMitHooks(TabletModellvergleich, { sitz, initialRangfolge: beispielRangfolge() });
    await flushMikrotasks();
    let tree = renderMitHooks(TabletModellvergleich, { sitz, initialRangfolge: beispielRangfolge() });
    expect(knotenText(findeAlle(tree, (el) => el.props && el.props["data-f8-fehler"] !== undefined)[0])).toContain("zweiter Faktor Pflicht");

    // 2) 402 Kontingent -> keine kostenpflichtige Nachbuchung
    tree = await klickeErneut();
    expect(knotenText(findeAlle(tree, (el) => el.props && el.props["data-f8-fehler"] !== undefined)[0])).toContain("keine automatische kostenpflichtige Nachbuchung");

    // 3) 403 TARIF_NICHT_ENTHALTEN -> ruhiger Tarif-Statushinweis statt roter Fehlermeldung
    tree = await klickeErneut();
    expect(findeAlle(tree, (el) => el.props && el.props["data-f8-fehler"] !== undefined)).toHaveLength(0);
    expect(knotenText(findeAlle(tree, (el) => el.props && el.props["data-f8-tarif-hinweis"] !== undefined)[0])).toContain("Enterprise");

    // 4) 422 KEIN_ZYKLUS (über Mandantenwechsel getriggert)
    const sitz2 = { ...sitz, mandant: { ...sitz.mandant, id: "m-tab-f8-b" } };
    renderMitHooks(TabletModellvergleich, { sitz: sitz2, initialRangfolge: beispielRangfolge() });
    tree = renderMitHooks(TabletModellvergleich, { sitz: sitz2, initialRangfolge: beispielRangfolge() });
    await flushMikrotasks();
    tree = renderMitHooks(TabletModellvergleich, { sitz: sitz2, initialRangfolge: beispielRangfolge() });
    expect(knotenText(findeAlle(tree, (el) => el.props && el.props["data-f8-fehler"] !== undefined)[0])).toContain("keine prüfbare Schichtfolge");

    // 5) 503 vorübergehend
    findeAlle(tree, (el) => el.props && typeof el.props.onClick === "function" && knotenText(el).trim() === "Erneut versuchen")[0].props.onClick();
    renderMitHooks(TabletModellvergleich, { sitz: sitz2, initialRangfolge: beispielRangfolge() });
    await flushMikrotasks();
    tree = renderMitHooks(TabletModellvergleich, { sitz: sitz2, initialRangfolge: beispielRangfolge() });
    expect(knotenText(findeAlle(tree, (el) => el.props && el.props["data-f8-fehler"] !== undefined)[0])).toContain("vorübergehend nicht verfügbar");

    // 6) TimeoutError
    wurfNaechstesMal = true;
    findeAlle(tree, (el) => el.props && typeof el.props.onClick === "function" && knotenText(el).trim() === "Erneut versuchen")[0].props.onClick();
    renderMitHooks(TabletModellvergleich, { sitz: sitz2, initialRangfolge: beispielRangfolge() });
    await flushMikrotasks();
    tree = renderMitHooks(TabletModellvergleich, { sitz: sitz2, initialRangfolge: beispielRangfolge() });
    expect(knotenText(findeAlle(tree, (el) => el.props && el.props["data-f8-fehler"] !== undefined)[0])).toContain("zu lange gedauert");

    // 7) Erfolgreiche Wiederherstellung auf 200 OK
    findeAlle(tree, (el) => el.props && typeof el.props.onClick === "function" && knotenText(el).trim() === "Erneut versuchen")[0].props.onClick();
    renderMitHooks(TabletModellvergleich, { sitz: sitz2, initialRangfolge: beispielRangfolge() });
    await flushMikrotasks();
    tree = renderMitHooks(TabletModellvergleich, { sitz: sitz2, initialRangfolge: beispielRangfolge() });
    expect(findeAlle(tree, (el) => el.props && el.props["data-f8-fehler"] !== undefined)).toHaveLength(0);
    expect(findeAlle(tree, (el) => el.props && el.props["data-funktion"] === "F8")).toHaveLength(1);
  });

  it("wahrt Crystal-1.5-Token-Disziplin, 44px-Touch-Ziele und opake Barrierefreiheits-Rückfälle in tablet-kernansichten.css", () => {
    const css = readFileSync(resolve(process.cwd(), "src/tablet/tablet-kernansichten.css"), "utf8");
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/\brgba?\s*\(/i);
    expect(css).not.toMatch(/\bhsla?\s*\(/i);
    expect(css).not.toMatch(/color-mix\s*\(/i);
    expect(css).not.toMatch(new RegExp(["--v4", "violet"].join("-"), "i"));
    expect(css).not.toMatch(/transition\s*:\s*all\b/i);
    expect(css).toContain(".tmv-f8-karte");
    expect(css).toContain(".tmv-f8-entwurf");
    expect(css).toContain(".tmv-f8-stichtag-aktionen .btn");
    expect(css).toContain(".feldmodus .tmv-f8-entwurf");
  });
});
