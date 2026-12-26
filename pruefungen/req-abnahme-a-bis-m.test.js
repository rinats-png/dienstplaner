/* ==========================================================================
   W6-REQ-ABNAHME — Automatisierte Abnahmesuite TEST A–F, TEST M & REQ-042

   Abgedeckte Master-Restliste-IDs:
     - TEST A  (REQ-043): Autonome Erstplanung ohne Knopfdruck (Reife→Trigger→Entwurf)
     - TEST B  (REQ-044): Unlösbare Schicht → bestmöglicher zulässiger Teilplan + Ursache + Alternativen
     - TEST C  (REQ-045): Schutz veröffentlichter Pläne & manueller Fixierungen bei Auto-Trigger
     - TEST D  (REQ-046): Automatischer Modellvergleich über volle Rotationszyklen mit Rangfolge
     - TEST E  (REQ-047): Seeded Stresstest 0/5/10/20/30 % + Schlüsselqualifikationsausfall
     - TEST F  (REQ-048): Direkte Modellübernahme mit Stichtag-Auswirkungsvorschau (inkl. vorschauHash)
     - TEST M  (REQ-055): Alle 12 Branchenmodule als echte Constraints in P0-A/B/C
     - REQ-042          : Reproduzierbare Kalt-Cache-Latenzmessung 10/100/500/1.000/5.000 MA

   Regeln: 100 % synthetische Daten, deterministische Seeds, feste Uhrzeiten
   (keine freie Systemuhr, keine kurzen Zufalls-Ausschlüsse).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";

import { planungsreife } from "../server/lib/engine/planungsreife.mjs";
import { planerEinstieg, planerModusWirksam } from "../server/lib/engine/planer.mjs";
import { erfuellungsbericht } from "../server/lib/engine/erfuellungsbericht.mjs";
import { lueckenUrsache } from "../server/lib/engine/luckenursache.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { ersatzVorschlaege } from "../server/lib/engine/einsatz.mjs";
import {
  AUTO_HERKUNFT,
  AUTO_STATE_KEY,
  planerAutoErholen,
  planerAutoLauf,
  planerAutoNachSpeichern,
  planerAutoStatusAbrufen,
  planerAutoSweep,
  planerAutoUebernehmen,
  planerAutoVormerken,
} from "../server/lib/planer-auto.mjs";
import { aufgeloesterMonat, entwurfZellenHash, planInhaltHash } from "../server/lib/entwurfsmodell.mjs";
import { bestandLesenStreng, bestandSchreiben } from "../server/lib/bestand.mjs";
import {
  DIENSTMODELL_BIBLIOTHEK,
  bestandAlsModell,
  modellById,
} from "../server/lib/engine/dienstmodell-bibliothek.mjs";
import {
  AUSFALL_STUFEN,
  ausfallSzenarioSeeded,
  horizontTage,
  simuliereDienstmodell,
} from "../server/lib/engine/dienstmodell-simulator.mjs";
import { vergleicheKandidaten } from "../server/lib/engine/dienstmodell-bewertung.mjs";
import { dienstmodellBehandeln } from "../server/funktionen/dienstmodell.mjs";
import { BRANCHENMODULE, branchenmoduleZusammen, modulAktiv } from "../server/lib/branchenmodule.mjs";
import {
  branchenBefunde,
  hatVerbindlicheModulregeln,
  modulQualScore,
  verbindlicheBranchenBefunde,
} from "../server/lib/branchenbefunde.mjs";
import { schichtmodellAnalyse } from "../server/lib/schichtmodell-analyse.mjs";
import { berechneKandidatenRangliste, erkenneUnterbesetzungen } from "../server/lib/ausfallkette.mjs";
import {
  QA_ALLE_MODULE,
  baueIndustrie1000Mandant,
  baueKlinik499Mandant,
  bauePflege199Mandant,
  baueReferenz75Mandant,
  baueSicherheit99Mandant,
} from "../werkzeug/qa-abnahme/seed-qa.mjs";
import { branchenbestand } from "./hilfen/branchenbetrieb.mjs";

const HEUTE = "2026-12-20";
const MORGEN = "2026-12-21";
const YM = "2027-02";
const SEED = 20261220;
const FIX_ISO = "2026-12-20T10:00:00.000Z";
const FIX_DATE = new Date(FIX_ISO);
const FIX_MS = FIX_DATE.getTime();
const EIN = "2026-10-01T08:00:00.000Z";

const sha256 = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex");
const modulCfg = (an = true, extra = {}) => ({ an, eingeschaltetAm: EIN, geaendertAm: EIN, geaendertVon: "l1", ...extra });
const geprueftesRegelwert = (quelle, fundstelle) => ({
  pruefstatus: "geprueft",
  stufe: "achtung",
  quelle,
  fundstelle,
  version: "2026.1",
  gueltigAb: "2026-01-01",
  geprueftAm: EIN,
  geprueftVon: "l1",
});

function memoryStore() {
  const map = new Map();
  const meta = new Map();
  return {
    async get(k, opt) {
      if (!map.has(k)) return null;
      const raw = map.get(k);
      if (opt && opt.type === "json") return JSON.parse(raw);
      return raw;
    },
    async getMetadata(k) {
      if (!map.has(k)) return null;
      return { etag: meta.get(k)?.etag || `"v1"`, metadata: meta.get(k)?.metadata || {} };
    },
    async getWithMetadata(k, opt) {
      if (!map.has(k)) return null;
      const raw = map.get(k);
      return { data: opt && opt.type === "json" ? JSON.parse(raw) : raw, etag: meta.get(k)?.etag || `"v1"`, metadata: meta.get(k)?.metadata || {} };
    },
    async set(k, v, opt) {
      map.set(k, typeof v === "string" ? v : JSON.stringify(v));
      const n = (meta.get(k)?.n || 0) + 1;
      meta.set(k, { n, etag: `"v${n}"`, metadata: opt?.metadata || {} });
    },
    async setJSON(k, v, opt) {
      map.set(k, JSON.stringify(v));
      const n = (meta.get(k)?.n || 0) + 1;
      meta.set(k, { n, etag: `"v${n}"`, metadata: opt?.metadata || {} });
    },
    async delete(k) { map.delete(k); meta.delete(k); },
    async list({ prefix = "" } = {}) {
      return { blobs: [...map.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) };
    },
  };
}

function basisBetrieb({
  modus = "automatisch",
  mitLueckePerson = false,
  bedarfProTag = 1,
  personenAnzahl = 4,
  freigabe = false,
  angeheftet = null,
  dienstarten = null,
  qualifikationen = [],
  abwesenheiten = [],
} = {}) {
  const personen = [];
  for (let i = 1; i <= personenAnzahl; i++) {
    personen.push({
      id: `p${i}`,
      vorname: `Vor${i}`,
      nachname: `Nach${i}`,
      bereich: "e1",
      einheit: "e1",
      zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
      eintritt: "2025-01-01",
      wochenstunden: mitLueckePerson && i === personenAnzahl ? 0 : 40,
      qualifikationen: [],
      imSchichtdienst: true,
    });
  }
  const stempel = { am: "2026-12-01T08:00:00.000Z", vonRolle: "leitung", vonPerson: "p1" };
  return {
    id: "b1",
    name: "Synthetischer Abnahmebetrieb",
    bundesland: "NW",
    personen,
    einheiten: [{ id: "e1", name: "Bereich 1" }],
    dienstarten: dienstarten !== null ? dienstarten : [{
      id: "F",
      name: "Früh",
      kurz: "F",
      start: "06:00",
      ende: "14:00",
      pause: 30,
      mindest: { mo_do: bedarfProTag, fr: bedarfProTag, sa: bedarfProTag, so: bedarfProTag },
    }],
    qualifikationen,
    abwesenheiten,
    abweichungen: {},
    ...(angeheftet ? { angeheftet } : {}),
    freigaben: freigabe ? { [YM]: { am: "2026-12-01T09:00:00.000Z", durch: "p1" } } : {},
    vorgaben: [],
    wuensche: [],
    einstellungen: {
      planFreigabe: true,
      planFreigabePflicht: true,
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      sollWochenstunden: 40,
      kiSteuerung: {
        betrieb: { an: true, ...stempel },
        betriebsratFrage: { antwort: "nein", ...stempel },
        pause: { aktiv: false, nr: 1, ...stempel },
        planerSchalter: { an: true, ...stempel },
        ...(modus ? { planerModus: { modus, ...stempel } } : {}),
      },
    },
  };
}

function synthetischerSkalierBetrieb(n) {
  const gruppen = Math.max(2, Math.ceil(n / 25));
  const einheiten = Array.from({ length: gruppen }, (_, i) => ({ id: `e${i + 1}`, name: `Einheit ${i + 1}` }));
  const personen = Array.from({ length: n }, (_, i) => {
    const g = (i % gruppen) + 1;
    return {
      id: `p${String(i + 1).padStart(4, "0")}`,
      vorname: `V${i + 1}`,
      nachname: `N${i + 1}`,
      bereich: `e${g}`,
      einheit: `e${g}`,
      zugehoerigkeit: [{ ab: "2024-01-01", einheitId: `e${g}` }],
      eintritt: "2024-01-01",
      wochenstunden: i % 5 === 0 ? 30 : 40,
      qualifikationen: i % 3 === 0 ? ["fk"] : [],
      imSchichtdienst: true,
      rolle: "mitarbeiter",
    };
  });
  const bedarf = Math.max(1, Math.floor(n / 12));
  const stempel = { am: "2026-12-01T08:00:00.000Z", vonRolle: "leitung", vonPerson: "p0001" };
  return {
    id: `bench-${n}`,
    name: `Bench ${n} MA`,
    bundesland: "NW",
    anker: "2026-01-05",
    zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
    einheiten,
    personen,
    dienstarten: [
      { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: bedarf, fr: bedarf, sa: Math.max(1, Math.floor(bedarf * 0.7)), so: Math.max(1, Math.floor(bedarf * 0.7)) } },
      { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: Math.max(1, Math.floor(bedarf * 0.8)), fr: Math.max(1, Math.floor(bedarf * 0.8)), sa: Math.max(1, Math.floor(bedarf * 0.5)), so: Math.max(1, Math.floor(bedarf * 0.5)) } },
      { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: Math.max(1, Math.floor(bedarf * 0.4)), fr: Math.max(1, Math.floor(bedarf * 0.4)), sa: Math.max(1, Math.floor(bedarf * 0.3)), so: Math.max(1, Math.floor(bedarf * 0.3)) } },
    ],
    qualifikationen: [{ id: "fk", name: "Fachkraft" }],
    abwesenheiten: [],
    abweichungen: {},
    freigaben: {},
    vorgaben: [],
    wuensche: [],
    einstellungen: {
      planFreigabe: true,
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      sollWochenstunden: 40,
      kiSteuerung: {
        betrieb: { an: true, ...stempel },
        betriebsratFrage: { antwort: "nein", ...stempel },
        pause: { aktiv: false, nr: 1, ...stempel },
        planerSchalter: { an: true, ...stempel },
        planerModus: { modus: "automatisch", ...stempel },
      },
    },
  };
}

describe("TEST A (REQ-043) — Autonome Erstplanung ohne Knopfdruck (Reife→Trigger→Entwurf)", () => {
  it("erzeugt nach Reifeübergang über planerAutoNachSpeichern ohne Knopfdruck einen isolierten Entwurf mit Loop-Schutz", async () => {
    const store = memoryStore();
    const mDefault = basisBetrieb({ modus: null });
    expect(planerModusWirksam(mDefault.einstellungen, true)).toBe("knopfdruck");
    await bestandSchreiben(store, "req-a-default", { version: 9, mandanten: [mDefault] }, { durch: "Pruefung" });
    expect((await planerAutoSweep(store, { raeume: ["req-a-default"], jetzt: FIX_DATE })).vorgemerkt).toBe(0);
    expect((await planerAutoNachSpeichern(store, { raum: "req-a-default", nachherBestand: { mandanten: [mDefault] }, jetzt: FIX_DATE, env: {} })).vorgemerkt).toBe(0);

    // Phase 1: Noch nicht planungsreif (fehlende Vertragsstunden bei p4)
    const mUnreif = basisBetrieb({ modus: "automatisch", personenAnzahl: 4, bedarfProTag: 1, mitLueckePerson: true });
    const reifeVor = planungsreife(mUnreif, { von: `${YM}-01`, bis: `${YM}-28`, heute: HEUTE });
    expect(reifeVor.bereit).toBe(false);
    expect(reifeVor.luecken.some((l) => l.punkt === "vertragsstunden" && l.prioritaet === "kritisch")).toBe(true);
    await bestandSchreiben(store, "req-a-auto", { version: 9, mandanten: [mUnreif] }, { durch: "Pruefung" });

    // Phase 2: Daten vervollständigt -> Reife erreicht -> automatischer Trigger über Speicher-Hook (kein Knopfdruck)
    const mReif = structuredClone(mUnreif);
    mReif.personen[3].wochenstunden = 40;
    const reifeNach = planungsreife(mReif, { von: `${YM}-01`, bis: `${YM}-28`, heute: HEUTE });
    expect(reifeNach.bereit).toBe(true);
    const akt = await bestandLesenStreng(store, "req-a-auto");
    await bestandSchreiben(store, "req-a-auto", { version: 9, mandanten: [mReif] }, { erwarteterStand: akt.stand, durch: "Pruefung" });
    const trigger = await planerAutoNachSpeichern(store, {
      raum: "req-a-auto",
      vorherBestand: { mandanten: [mUnreif] },
      nachherBestand: { mandanten: [mReif] },
      jetzt: FIX_DATE,
      horizontMonate: 3, // 2026-12, 2027-01, 2027-02
      env: {},
    });
    expect(trigger.vorgemerkt).toBeGreaterThanOrEqual(1);

    // Debounce aktiv: vor Frist noch kein Lauf
    expect((await planerAutoLauf(store, { jetzt: new Date(FIX_MS + 5_000), direkt: true })).verarbeitet).toBe(0);

    // Simulierter Prozessneustart während laufender Aufgabe -> Recovery
    const state = await store.get(AUTO_STATE_KEY, { type: "json" });
    const kFeb = Object.keys(state.aufgaben).find((k) => k.endsWith(`|${YM}`));
    expect(kFeb).toBeTruthy();
    state.aufgaben[kFeb].zustand = "laeuft";
    await store.setJSON(AUTO_STATE_KEY, state);
    expect((await planerAutoErholen(store, FIX_MS + 35_000)).erholt).toBe(1);

    // Autonomer Lauf erzeugt Entwurf (ohne Browser, ohne Knopfdruck)
    const lauf = await planerAutoLauf(store, { jetzt: new Date(FIX_MS + 35_000), direkt: true });
    const ergFeb = lauf.ergebnisse.find((e) => e.key === kFeb);
    expect(ergFeb?.status).toBe("entwurf_bereit");
    expect(ergFeb?.ergebnis?.status).toBe("ok");
    expect(ergFeb?.ergebnis?.gesetzt.length).toBeGreaterThan(0);
    expect(ergFeb?.ergebnis?.rang.gesetz).toBe(0);
    expect(ergFeb?.ergebnis?.rang.muss).toBe(0);

    const status = await planerAutoStatusAbrufen({
      store,
      sitzung: { bestand: "req-a-auto", betrieb: 0, mandantId: "b1", rolle: "leitung", person: "p1" },
      ym: YM,
      jetzt: new Date(FIX_MS + 36_000),
    });
    expect(status.status).toBe(200);
    expect(status.daten.entwurf.herkunft).toBe(AUTO_HERKUNFT);
    expect(status.daten.entwurf.uebernommen).toBe(false);
    expect(status.daten.entwurf.veroeffentlicht).toBe(false);
    expect(status.daten.entwurf.aktuell).toBe(true);

    // Rohbestand bleibt bis zur expliziten Übernahme vollständig unverändert
    const nach = (await bestandLesenStreng(store, "req-a-auto")).bestand.mandanten[0];
    expect(Object.keys(nach.abweichungen)).toHaveLength(0);

    // Loop-Schutz: unveränderte Basis wird nicht erneut gerechnet
    await planerAutoVormerken(store, { raum: "req-a-auto", mandantId: "b1", monate: [YM], jetztMs: FIX_MS + 60_000, debounceMs: 0 });
    const lauf2 = await planerAutoLauf(store, { jetzt: new Date(FIX_MS + 60_000), direkt: true });
    expect(lauf2.ergebnisse[0].status).toBe("uebersprungen");
    expect(lauf2.ergebnisse[0].grund).toBe("basis-unveraendert");
  });
});

describe("TEST B (REQ-044) — Unlösbare Schicht → bestmöglicher zulässiger Teilplan + Ursache + Alternativen", () => {
  it("erstellt bei lokal blockierter Person einen zulässigen Teilplan mit Alternativen und benennt Ursachen bei Unterdeckung", () => {
    // 1. Lokal fehlende Vertragsstunden (p4 = 0 h)
    const mLokal = basisBetrieb({ modus: "automatisch", mitLueckePerson: true, personenAnzahl: 4, bedarfProTag: 1 });
    const ohneTp = planerEinstieg(mLokal, YM, { knopf: false, heute: HEUTE });
    expect(ohneTp.status).toBe("nicht_planungsreif");

    const mitTp = planerEinstieg(mLokal, YM, { knopf: false, heute: HEUTE, teilplan: true, alternativen: true, sollOrientiert: true });
    expect(mitTp.status).toBe("teilplan");
    expect(mitTp.teilplan).toBe(true);
    expect(mitTp.ausgeschlosseneIds.personen).toEqual(["p4"]);
    expect(mitTp.gesetzt.some((g) => g.personId === "p4")).toBe(false);
    expect(mitTp.gesetzt.length).toBeGreaterThan(0);
    expect(mitTp.rang.gesetz).toBe(0);
    expect(mitTp.rang.muss).toBe(0);
    expect(mitTp.voraussetzungen.length).toBeGreaterThan(0);
    expect(Array.isArray(mitTp.alternativen)).toBe(true);
    expect(mitTp.alternativen.length).toBeGreaterThanOrEqual(1);
    expect(mitTp.alternativen.map((a) => a.profil)).toContain("wunschfreundlich");

    // 2. Unlösbarer Personalbedarf (2 Personen für Bedarf 4/Tag)
    const mUnloesbar = basisBetrieb({ modus: "automatisch", personenAnzahl: 2, bedarfProTag: 4 });
    const r = planerEinstieg(mUnloesbar, YM, { knopf: false, heute: HEUTE, sollOrientiert: true, alternativen: true });
    expect(r.status).toBe("ok");
    expect(r.gesetzt.length).toBeGreaterThan(0);
    expect(r.offen.length).toBeGreaterThan(0);
    expect(r.rang.gesetz).toBe(0);
    expect(r.rang.muss).toBe(0);
    expect(r.offen.every((o) => (typeof o.ursache === "string" && o.ursache.length > 0 && Array.isArray(o.regeln)) || (typeof o.grund === "string" && o.grund.length > 0))).toBe(true);
    expect(r.offen.some((o) => o.ursache === "keinPersonal")).toBe(true);
    expect(r.offen.some((o) => o.grund === "hoechstzahl")).toBe(true);
    const bericht = mitTagesdatum(HEUTE, () => erfuellungsbericht(mUnloesbar, r));
    expect(bericht.ok).toBe(true);

    // 3. Direkte Ursachenermittlung bei fehlender Pflichtqualifikation
    const mQual = basisBetrieb({
      modus: "automatisch",
      personenAnzahl: 2,
      qualifikationen: [{ id: "q_spez", name: "Spezialqual", nachweisPflicht: true }],
      dienstarten: [{
        id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30,
        mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 },
        mindestQual: { q_spez: 1 },
      }],
    });
    const urs = mitTagesdatum(HEUTE, () => lueckenUrsache(mQual, `${YM}-10`, "F", { nurSchichtdienst: true }));
    expect(urs.ursache).toBe("qualifikationFehlt");
    expect(urs.ohneQualifikation).toBe(2);

    // 4. Globale Unmöglichkeit bleibt auch mit teilplan: true gesperrt
    const mKeineDa = basisBetrieb({ modus: "automatisch", dienstarten: [] });
    expect(planerEinstieg(mKeineDa, YM, { knopf: false, heute: HEUTE, teilplan: true }).status).toBe("nicht_planungsreif");
    const mFrei = basisBetrieb({ modus: "automatisch", freigabe: true });
    expect(planerEinstieg(mFrei, YM, { knopf: false, heute: HEUTE, teilplan: true }).status).toBe("nicht_planungsreif");
  });
});

describe("TEST C (REQ-045) — Schutz veröffentlichter Pläne & manueller Fixierungen bei Auto-Trigger", () => {
  it("tastet veröffentlichte Monate und angeheftete Zellen (besetzt & frei) nie an und isoliert Entwürfe in entwurfAbweichungen", async () => {
    // 1. Veröffentlichter Monat ohne Entwurfsmodell -> Auto-Trigger blockiert
    const storeV = memoryStore();
    const mV = basisBetrieb({ modus: "automatisch", freigabe: true });
    mV.abweichungen = { "p1|2027-02-03": "F" };
    await bestandSchreiben(storeV, "req-c-veroeff", { version: 9, mandanten: [mV] }, { durch: "Pruefung" });
    const trigV = await planerAutoNachSpeichern(storeV, {
      raum: "req-c-veroeff", nachherBestand: { mandanten: [mV] }, jetzt: FIX_DATE, horizontMonate: 3, env: {},
    });
    expect(trigV.vorgemerkt).toBe(2); // 2026-12 und 2027-01 (NICHT 2027-02!)
    await planerAutoVormerken(storeV, { raum: "req-c-veroeff", mandantId: "b1", monate: [YM], jetztMs: FIX_MS, debounceMs: 0 });
    const laufV = await planerAutoLauf(storeV, { jetzt: FIX_DATE, direkt: true });
    expect(laufV.ergebnisse[0].status).toBe("nicht_bereit");
    expect(laufV.ergebnisse[0].code).toBe("monat-veroeffentlicht");
    const mVNach = (await bestandLesenStreng(storeV, "req-c-veroeff")).bestand.mandanten[0];
    expect(mVNach.abweichungen).toEqual({ "p1|2027-02-03": "F" });

    // 2. Manuelle Fixierungen (angeheftet: einmal belegt, einmal bewusst frei)
    const storeP = memoryStore();
    const mP = basisBetrieb({
      modus: "automatisch",
      personenAnzahl: 4,
      bedarfProTag: 1,
      angeheftet: {
        "p1|2027-02-02": { am: "2026-12-01T10:00:00.000Z", vonRolle: "leitung" }, // frei fixiert
        "p2|2027-02-03": { am: "2026-12-01T10:00:00.000Z", vonRolle: "leitung" }, // belegt fixiert
      },
    });
    mP.abweichungen = { "p2|2027-02-03": "F" };
    const anhVor = JSON.stringify(mP.angeheftet);
    const abwVor = JSON.stringify(mP.abweichungen);
    await bestandSchreiben(storeP, "req-c-pin", { version: 9, mandanten: [mP] }, { durch: "Pruefung" });
    await planerAutoVormerken(storeP, { raum: "req-c-pin", mandantId: "b1", monate: [YM], jetztMs: FIX_MS, debounceMs: 0 });
    const laufP = await planerAutoLauf(storeP, { jetzt: FIX_DATE, direkt: true });
    expect(laufP.ergebnisse[0].status).toBe("entwurf_bereit");
    const gesetztP = laufP.ergebnisse[0].ergebnis.gesetzt;
    expect(gesetztP.some((g) => g.personId === "p1" && g.datum === "2027-02-02")).toBe(false);
    expect(gesetztP.some((g) => g.personId === "p2" && g.datum === "2027-02-03")).toBe(false);
    const mPNach = (await bestandLesenStreng(storeP, "req-c-pin")).bestand.mandanten[0];
    expect(JSON.stringify(mPNach.angeheftet)).toBe(anhVor);
    expect(JSON.stringify(mPNach.abweichungen)).toBe(abwVor);

    // 3. Veröffentlichter Monat MIT aktivem Entwurfsmodell (ENTWURFSMODELL_AN === true, ohne Testhaken!)
    const storeE = memoryStore();
    const mE = basisBetrieb({ modus: "automatisch", personenAnzahl: 4, bedarfProTag: 1 });
    mE.einstellungen.entwurfsmodell = { aktiv: true, aktiviertAm: "2026-12-01T08:00:00.000Z" };
    mE.abweichungen = { "p1|2027-02-04": "F" };
    const inhalt = planInhaltHash(aufgeloesterMonat(mE, YM));
    mE.veroeffentlichung = {
      [YM]: {
        version: 1,
        inhalt,
        am: "2026-12-01T09:00:00.000Z",
        von: "p1",
        art: "veroeffentlichung",
        verlauf: [{ version: 1, art: "veroeffentlichung", am: "2026-12-01T09:00:00.000Z", von: "p1", inhalt, geaendert: 0 }],
      },
    };
    mE.freigaben = { [YM]: { am: "2026-12-01T09:00:00.000Z", durch: "p1" } };
    mE.entwurfAbweichungen = {};
    mE.entwuerfe = { [YM]: { status: "offen", basisVersion: 1, entwurf: entwurfZellenHash(mE, YM), geaendertAm: "2026-12-01T09:00:00.000Z", zurPruefung: null } };
    await bestandSchreiben(storeE, "req-c-entwurf", { version: 9, mandanten: [mE] }, { durch: "Pruefung" });
    await planerAutoVormerken(storeE, { raum: "req-c-entwurf", mandantId: "b1", monate: [YM], jetztMs: FIX_MS, debounceMs: 0 });
    const laufE = await planerAutoLauf(storeE, { jetzt: FIX_DATE, direkt: true });
    expect(laufE.ergebnisse[0].status).toBe("entwurf_bereit");

    const sitzungE = { bestand: "req-c-entwurf", betrieb: 0, mandantId: "b1", rolle: "leitung", person: "p1", demo: false };
    const stE = await planerAutoStatusAbrufen({ store: storeE, sitzung: sitzungE, ym: YM, jetzt: FIX_DATE });
    expect(stE.daten.entwurfZiel).toBe("entwurf");
    const ueE = await planerAutoUebernehmen({
      store: storeE,
      sitzung: sitzungE,
      rumpf: { ym: YM, aufgabeId: stE.daten.entwurf.aufgabeId, basis: stE.daten.entwurf.basis, entwurfHash: stE.daten.entwurf.entwurfHash, bestaetigt: true },
      jetzt: FIX_DATE,
    });
    expect(ueE.status).toBe(200);
    expect(ueE.daten.ziel).toBe("entwurf");
    const mENach = (await bestandLesenStreng(storeE, "req-c-entwurf")).bestand.mandanten[0];
    expect(mENach.abweichungen).toEqual({ "p1|2027-02-04": "F" });
    expect(Object.keys(mENach.entwurfAbweichungen).length).toBeGreaterThan(0);
  });
});

describe("TEST D (REQ-046) — Automatischer Modellvergleich über volle Rotationszyklen mit Rangfolge", () => {
  it("berechnet volle Rotationszyklen (kgV mit 7), liefert deterministische Rangfolge, Kosten-Nichtbewertbarkeit und Rechtsblocker", async () => {
    expect(DIENSTMODELL_BIBLIOTHEK).toHaveLength(15);
    expect(horizontTage("vollzyklus", modellById("fuenf-schicht").tage.length, MORGEN)).toBe(35);
    expect(horizontTage("vollzyklus", modellById("vier-x-vier-entzerrt").tage.length, MORGEN)).toBe(112);
    expect(horizontTage("vollzyklus", modellById("panama").tage.length, MORGEN)).toBe(28);
    expect(horizontTage("vollzyklus", modellById("drei-teilkonti").tage.length, MORGEN)).toBe(21);

    const m = baueReferenz75Mandant({ stichtag: HEUTE });
    m.dienstarten.push(
      { id: "T12", name: "Tagdienst 12h", kurz: "T", start: "06:00", ende: "18:00", mindest: { mo_do: 10, fr: 10, sa: 10, so: 10 } },
      { id: "N12", name: "Nachtdienst 12h", kurz: "N", start: "18:00", ende: "06:00", mindest: { mo_do: 8, fr: 8, sa: 8, so: 8 } },
    );

    const deps = {
      heute: HEUTE,
      store: {},
      sitzungLesenFn: async () => ({ rolle: "leitung", mandantId: m.id, raum: "req-d", name: "Leitung" }),
      bestandLesenFn: async () => ({ version: 9, stand: 1, mandanten: [m] }),
      bestandSchreibenFn: async () => {},
      protokollFn: async () => {},
    };
    const body = {
      kandidatIds: ["bestand", "fuenf-schicht", "vier-x-vier-entzerrt", "vier-x-vier", "panama"],
      horizont: "vollzyklus",
      seed: SEED,
      stichtag: MORGEN,
    };
    const mkReq = () => new Request("https://app.example.invalid/api/dienstmodell/vergleichen", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://app.example.invalid" },
      body: JSON.stringify(body),
    });

    const r1 = await (await dienstmodellBehandeln(mkReq(), deps)).json();
    const r2 = await (await dienstmodellBehandeln(mkReq(), deps)).json();
    expect(r1.ok).toBe(true);
    expect(r1.rangfolge).toHaveLength(5);
    expect(r1.rangfolge.map((x) => x.rang)).toEqual([1, 2, 3, 4, 5]);
    expect(sha256(r1.rangfolge)).toBe(sha256(r2.rangfolge));

    const panama = r1.rangfolge.find((x) => x.modellId === "panama");
    expect(panama.status).toBe("nicht_ohne_ausnahme_zulaessig");
    expect(panama.harteBlocker.length).toBeGreaterThan(0);

    const vierXvier = r1.rangfolge.find((x) => x.modellId === "vier-x-vier-entzerrt");
    expect(vierXvier.simulation.tage).toBe(112);

    for (const e of r1.rangfolge) {
      expect(e.kategorien.kostenindikation.status).toBe("nicht_bewertbar");
      expect(e.kategorien.kostenindikation.gewichtWirksam).toBe(0);
      const summe = Object.values(e.kategorien).reduce((s, k) => s + k.gewichtWirksam, 0);
      expect(Math.round(summe)).toBe(100);
      expect(e.erklaerSaetze.length).toBeGreaterThan(0);
    }
    const empfohlene = r1.rangfolge.filter((x) => x.status === "empfohlen");
    const gesperrte = r1.rangfolge.filter((x) => x.status === "nicht_ohne_ausnahme_zulaessig");
    if (empfohlene.length && gesperrte.length) {
      expect(Math.max(...empfohlene.map((x) => x.rang))).toBeLessThan(Math.min(...gesperrte.map((x) => x.rang)));
    }
    console.info("TESTD_RANGFOLGE=" + JSON.stringify(r1.rangfolge.map((x) => ({ rang: x.rang, modellId: x.modellId, status: x.status, score: x.gesamtScore, tage: x.simulation.tage, blocker: x.harteBlocker.length }))));
  });
});

describe("TEST E (REQ-047) — Seeded Stresstest 0/5/10/20/30 % + Schlüsselqualifikationsausfall", () => {
  it("prüft alle 15 Szenarien deterministisch, monoton, PII-frei und mit Kleingruppenschutz", () => {
    expect(AUSFALL_STUFEN).toEqual([0, 0.05, 0.1, 0.2, 0.3]);
    const m = baueReferenz75Mandant({ stichtag: HEUTE });
    const simA = simuliereDienstmodell(m, modellById("fuenf-schicht"), {
      stichtag: MORGEN, horizont: "vollzyklus", seed: SEED, subSeeds: 20,
    });
    const simB = simuliereDienstmodell(m, modellById("fuenf-schicht"), {
      stichtag: MORGEN, horizont: "vollzyklus", seed: SEED, subSeeds: 20,
    });
    expect(simA.stresstest).toHaveLength(15);
    expect(sha256(simA.stresstest)).toBe(sha256(simB.stresstest));

    const dump = JSON.stringify(simA.stresstest);
    for (const p of m.personen) {
      expect(dump).not.toContain(p.nachname);
      expect(dump).not.toContain(p.id);
    }

    for (const modus of ["gleichmaessig", "seeded_welle", "kritische_quals"]) {
      const zeilen = simA.stresstest.filter((x) => x.modus === modus).sort((a, b) => a.anteil - b.anteil);
      expect(zeilen.map((z) => z.anteil)).toEqual([0, 0.05, 0.1, 0.2, 0.3]);
      for (let i = 1; i < zeilen.length; i++) {
        expect(zeilen[i].betroffenAnzahl).toBeGreaterThanOrEqual(zeilen[i - 1].betroffenAnzahl);
        if (zeilen[i].unterdeckteSchichten !== null && zeilen[i - 1].unterdeckteSchichten !== null) {
          expect(zeilen[i].unterdeckteSchichten).toBeGreaterThanOrEqual(zeilen[i - 1].unterdeckteSchichten);
        }
      }
      if (modus === "seeded_welle") {
        for (const z of zeilen.filter((x) => x.anteil > 0)) {
          expect(z.p95Unterdeckung).toBeGreaterThanOrEqual(z.p50Unterdeckung);
        }
      }
    }

    // Schlüsselqualifikationsausfall bei >= k Trägern (fk) muss real wirksam sein
    const kqGross = simA.stresstest.find((x) => x.modus === "kritische_quals" && x.anteil === 0.3);
    expect(kqGross.betroffenAnzahl).toBeGreaterThan(0);
    expect(kqGross.qualLuecken).toBeGreaterThan(0);

    // Kleingruppenschutz bei < k Trägern einer kritischen Qualifikation (Einzelträger niemals ausfallen lassen)
    const mKlein = baueReferenz75Mandant({ stichtag: HEUTE });
    mKlein.qualifikationen = [{ id: "spezial", name: "Spezial", nachweisPflicht: true }];
    mKlein.dienstarten = mKlein.dienstarten.map((d) => ({ ...d, mindestQual: d.id === "F9" ? { spezial: 1 } : {} }));
    mKlein.personen = mKlein.personen.map((p, idx) => ({
      ...p,
      qualifikationen: idx === 10 ? ["spezial"] : [],
      qualNachweise: idx === 10 ? [{ qualId: "spezial", vorhanden: true, ablauf: "2028-12-20" }] : [],
    }));
    const simKlein = ausfallSzenarioSeeded(
      mKlein,
      modellById("fuenf-schicht"),
      Object.fromEntries(mKlein.dienstarten.map((d) => [d.id, d])),
      { F9: "F9", S9: "S9", N9: "N9" },
      [mKlein.personen.slice(0, 14), mKlein.personen.slice(14, 28), mKlein.personen.slice(28, 42), mKlein.personen.slice(42, 56), mKlein.personen.slice(56, 70)],
      [0, 7, 14, 21, 28],
      Array.from({ length: 14 }, (_, i) => `2027-01-${String(i + 1).padStart(2, "0")}`),
      new Map(),
      { seed: SEED, modi: ["kritische_quals"], stufen: [0, 0.3], pruefTage: ["2027-01-01"] },
    );
    const kq30 = simKlein.find((x) => x.anteil === 0.3);
    expect(kq30.hinweisKleingruppe).toBe(true);
    expect(kq30.betroffenAnzahl).toBe(0);
    expect(kq30.haltbar).toBeNull();
    console.info("TESTE_STRESS=" + JSON.stringify(simA.stresstest.map((x) => ({ modus: x.modus, anteil: x.anteil, betroffen: x.betroffenAnzahl, unter: x.unterdeckteSchichten, leer: x.leereSchichten, qual: x.qualLuecken, p50: x.p50Unterdeckung ?? null, p95: x.p95Unterdeckung ?? null, haltbar: x.haltbar }))));
  });
});

describe("TEST F (REQ-048) — Direkte Modellübernahme mit Stichtag-Auswirkungsvorschau (inkl. vorschauHash)", () => {
  it("erzwingt Zukunftstermin, Checkliste, aktuellen vorschauHash, Rollen-/Mandantengrenze und prüft Persistenz", async () => {
    const wurzel = await mkdtemp(path.join(tmpdir(), "centric-req-f-"));
    const altDaten = process.env.CENTRIC_DATEN;
    const altAblage = process.env.CENTRIC_ABLAGE;
    const altPfeffer = process.env.CENTRIC_PFEFFER;
    try {
      process.env.CENTRIC_DATEN = wurzel;
      process.env.CENTRIC_ABLAGE = "dateien";
      process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
      const store = getStore({ name: "centric", consistency: "strong" });

      const m = baueReferenz75Mandant({ stichtag: HEUTE });
      m.abweichungen = { "r-p001|2027-01-05": "F9" };
      const mFremd = { ...baueReferenz75Mandant({ stichtag: HEUTE }), id: "m-fremd", name: "Fremder Betrieb" };
      await bestandSchreiben(store, "req-f-raum", { version: 9, mandanten: [m, mFremd] }, { durch: "Pruefung" });

      const leitung = await sitzungAnlegen({ bestand: "req-f-raum", name: "Leitung", rolle: "leitung", person: "r-p001", betrieb: 0, mandantId: m.id, faktor: true }, 3600 * 1000);
      const planer = await sitzungAnlegen({ bestand: "req-f-raum", name: "Planer", rolle: "planer", person: "r-p002", betrieb: 0, mandantId: m.id }, 3600 * 1000);
      const req = (pfad, token, body) => new Request(`http://localhost:3000${pfad}`, {
        method: "POST",
        headers: { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });

      // Rückwirkend (heute) abgelehnt
      const rRueck = await dienstmodellBehandeln(req("/api/dienstmodell/uebernehmen-vorschau", leitung.token, {
        modellId: "fuenf-schicht", abDatum: HEUTE, horizont: "monat",
      }), { store, heute: HEUTE });
      expect(rRueck.status).toBe(422);
      expect((await rRueck.json()).code).toBe("RUECKWIRKEND_VERBOTEN");

      // Planer darf keine Übernahme-Vorschau / Übernahme ausführen
      const rPlaner = await dienstmodellBehandeln(req("/api/dienstmodell/uebernehmen-vorschau", planer.token, {
        modellId: "fuenf-schicht", abDatum: MORGEN, horizont: "monat",
      }), { store, heute: HEUTE });
      expect(rPlaner.status).toBe(403);

      // Fremdmandant gesperrt
      const rFremd = await dienstmodellBehandeln(req("/api/dienstmodell/uebernehmen-vorschau", leitung.token, {
        mandantId: "m-fremd", modellId: "fuenf-schicht", abDatum: MORGEN, horizont: "monat",
      }), { store, heute: HEUTE });
      expect(rFremd.status).toBe(403);

      // Reguläre Vorschau ab morgen inkl. vorschauHash
      const rV = await dienstmodellBehandeln(req("/api/dienstmodell/uebernehmen-vorschau", leitung.token, {
        modellId: "fuenf-schicht", abDatum: MORGEN, horizont: "monat", seed: SEED,
      }), { store, heute: HEUTE });
      expect(rV.status).toBe(200);
      const { vorschau } = await rV.json();
      expect(vorschau.vorschauHash).toMatch(/^[0-9a-f]{16}$/);
      // baueReferenz75Mandant: 75 MA = 68 regulär im Schichtdienst + 5 Reserve + 2 (Leitung, Betriebsrat) nicht im Schichtdienst
      expect(vorschau.betroffenePersonen).toBe(68);
      expect(vorschau.reservePoolUnveraendert).toBe(5);
      expect(vorschau.bestehendeAbweichungenImZeitraum).toBe(1);
      expect(vorschau.checklisteRecht.length).toBeGreaterThanOrEqual(1);

      // Ohne Checkliste -> 422 CHECKLISTE_OFFEN
      const rOhneCheck = await dienstmodellBehandeln(req("/api/dienstmodell/uebernehmen", leitung.token, {
        modellId: "fuenf-schicht", abDatum: MORGEN, horizont: "monat", seed: SEED,
        checklisteBestaetigt: false, vorschauHash: vorschau.vorschauHash,
      }), { store, heute: HEUTE });
      expect(rOhneCheck.status).toBe(422);
      expect((await rOhneCheck.json()).code).toBe("CHECKLISTE_OFFEN");

      // Mit falschem vorschauHash -> 422 VORSCHAU_VERALTET
      const rFalschHash = await dienstmodellBehandeln(req("/api/dienstmodell/uebernehmen", leitung.token, {
        modellId: "fuenf-schicht", abDatum: MORGEN, horizont: "monat", seed: SEED,
        checklisteBestaetigt: true, vorschauHash: "0000000000000000",
      }), { store, heute: HEUTE });
      expect(rFalschHash.status).toBe(422);
      expect((await rFalschHash.json()).code).toBe("VORSCHAU_VERALTET");

      // Gültige Übernahme -> 200, altes Abweichungsfeld unangetastet, Rückweg vorhanden
      const rOk = await dienstmodellBehandeln(req("/api/dienstmodell/uebernehmen", leitung.token, {
        modellId: "fuenf-schicht", abDatum: MORGEN, horizont: "monat", seed: SEED,
        checklisteBestaetigt: true, vorschauHash: vorschau.vorschauHash,
      }), { store, heute: HEUTE });
      expect(rOk.status).toBe(200);
      const okJson = await rOk.json();
      expect(okJson.uebernommen.vorschauHash).toBe(vorschau.vorschauHash);
      expect(okJson.uebernommen.gueltigAb).toBe(MORGEN);
      expect(okJson.rueckweg.modellId).toBe(okJson.uebernommen.id);

      const nach = (await bestandLesenStreng(store, "req-f-raum")).bestand.mandanten[0];
      expect(nach.abweichungen["r-p001|2027-01-05"]).toBe("F9");
      const gespeichert = nach.schichtmodelle.find((s) => s.id === okJson.uebernommen.id);
      expect(gespeichert).toBeTruthy();
      expect(gespeichert.tage).toHaveLength(35);
      // Dokumentierter Befund: gespeicherter Eintrag folgt MODELL_FELDER_ERLAUBT (ohne gueltigAb/aktiv/gruppen)
      console.info("TESTF_BEFUND=" + JSON.stringify({
        gespeicherteFelder: Object.keys(gespeichert).sort(),
        hatGueltigAbImSpeicher: "gueltigAb" in gespeichert,
        hatGruppenImSpeicher: "gruppen" in gespeichert,
        hatZuordnungenAngelegt: nach.personen.some((p) => Array.isArray(p.schichtmodellZuordnungen) && p.schichtmodellZuordnungen.length > 0),
      }));
    } finally {
      if (altDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = altDaten;
      if (altAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = altAblage;
      if (altPfeffer === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = altPfeffer;
      await rm(wurzel, { recursive: true, force: true });
    }
  });
});

describe("TEST M (REQ-055) — Alle 12 Branchenmodule als echte Constraints in P0-A/B/C", () => {
  it("prüft jedes der 12 Branchenmodule ehrlich auf Aktivierung, Befunde/Sperre in P0-A/C und Auswertung in P0-B", () => {
    const TAG = "2026-12-07";
    expect(BRANCHENMODULE).toHaveLength(16);
    expect(QA_ALLE_MODULE).toHaveLength(12);

    // Paketgrenzen & Alle-12-Module-Gesamtbild (Klinik 499 MA)
    const klinik = baueKlinik499Mandant({ stichtag: HEUTE });
    for (const id of QA_ALLE_MODULE) expect(modulAktiv(klinik, id), id).toBe(true);
    const analyse12 = schichtmodellAnalyse(klinik, { stichtag: HEUTE });
    expect(analyse12.ok).toBe(true);
    expect(Object.keys(analyse12.ebenen.branchenmodule).sort()).toEqual([...QA_ALLE_MODULE].sort());

    // Paket-Isolation (Sicherheit 99, Pflege 199, Industrie 1000)
    expect(modulAktiv(baueSicherheit99Mandant({ stichtag: HEUTE }), "posten")).toBe(true);
    expect(modulAktiv(baueSicherheit99Mandant({ stichtag: HEUTE }), "anlagen")).toBe(false);
    expect(modulAktiv(bauePflege199Mandant({ stichtag: HEUTE }), "pflegequal")).toBe(true);
    expect(modulAktiv(bauePflege199Mandant({ stichtag: HEUTE }), "posten")).toBe(false);
    expect(modulAktiv(baueIndustrie1000Mandant({ stichtag: HEUTE }), "maschinenqual")).toBe(true);
    expect(modulAktiv(baueIndustrie1000Mandant({ stichtag: HEUTE }), "pflegequal")).toBe(false);

    const matrix = [];
    const eintrag = (id, p0a, p0b, p0c, hinweis) => matrix.push({ id, p0a, p0b, p0c, hinweis });

    // 1. posten (Sicherheit)
    {
      const m = branchenbestand({ pakete: ["sicherheit"], branchenmodule: { posten: modulCfg(true) } }).mandanten[0];
      m.qualifikationen = [{ id: "q34a", name: "Sachkunde § 34a", kurz: "34a" }];
      m.objekte = [{ id: "ob1", name: "Tor", posten: [{ id: "po1", name: "Pforte", soll: { F: 2 }, qualifikationen: ["q34a"] }] }];
      m.postenPlan = { [`${m.personen[0].id}|${TAG}`]: "po1" };
      const rw = geprueftesRegelwert("DA Tor", "§ 2");
      m.einstellungen.regelwerte = { "POSTEN-QUAL-01": rw };
      expect(hatVerbindlicheModulregeln(m, undefined, TAG)).toBe(true);
      const bef = verbindlicheBranchenBefunde(m, { id: "F", name: "Früh", start: "06:00", ende: "14:00" }, TAG, {
        personenImDienst: () => [m.personen[0]], person: m.personen[0], qualGueltig: () => false, heute: TAG,
      });
      expect(bef.find((b) => b.regelId === "POSTEN-QUAL-01")?.stufe).toBe("achtung");
      expect(modulQualScore(m, m.personen[0], TAG, { id: "F" }, { qualGueltig: () => false, heute: TAG }).punkte).toBeLessThan(0);
      const mSim = structuredClone(m);
      mSim.dienstarten.push({ id: "PO1", name: "Posten", kurz: "PT", start: "06:00", ende: "14:00", posten: true });
      const sim = simuliereDienstmodell(mSim, bestandAlsModell(mSim), { stichtag: MORGEN, horizont: "monat", seed: SEED, subSeeds: 2 });
      expect(sim.besetzung.postenNichtSimuliert).toBe(1);
      expect(sim.besetzung.objektPostenNichtSimuliert).toBe(1);
      expect(sim.besetzung.postenNichtSimuliertGrund).toMatch(/1 Posten-Dienstart\(en\) .* 1 objektbezogene\(r\) Posten/);
      eintrag("posten", "constraint_bei_regelwert", "nicht_simuliert_ausgewiesen", "constraint_und_score", "P0-B weist postenNichtSimuliert=1, objektPostenNichtSimuliert=1 und Ausschlussgrund explizit aus");
    }

    // 2. wachbuch (Sicherheit — Dokumentationsmodul)
    {
      const m = branchenbestand({ pakete: ["sicherheit"], branchenmodule: { wachbuch: modulCfg(true, { mitbestimmung: { grundlage: "BV", bestaetigtAm: EIN, bestaetigtVon: "l1" }, parameter: { kontrollIntervallMinuten: 60 } }) } }).mandanten[0];
      m.objekte = [{ id: "ob1", name: "Nord", posten: [] }];
      m.wachbuch = {
        [`w1|${TAG}`]: { id: "w1", datum: TAG, uhrzeit: "08:00", objektId: "ob1", art: "kontrollgang", text: "A" },
        [`w2|${TAG}`]: { id: "w2", datum: TAG, uhrzeit: "10:00", objektId: "ob1", art: "kontrollgang", text: "B" },
      };
      const an = schichtmodellAnalyse(m, { stichtag: TAG });
      expect(an.ebenen.branchenmodule.wachbuch.kontrollgangLuecken).toBe(1);
      const modInfo = BRANCHENMODULE.find((x) => x.id === "wachbuch");
      expect(modInfo.regelIds).toEqual([]);
      eintrag("wachbuch", "kein_constraint_doku", "analyse_kontrollgangluecken", "kein_constraint_doku", "Dokumentationsmodul (regelIds=[])");
    }

    // 3. objektbericht (Sicherheit — Berichtsmodul)
    {
      const modInfo = BRANCHENMODULE.find((x) => x.id === "objektbericht");
      expect(modInfo.regelIds).toEqual([]);
      expect(analyse12.ebenen.branchenmodule.objektbericht.aktiv).toBe(true);
      eintrag("objektbericht", "kein_constraint_bericht", "nur_aktiv_flag", "kein_constraint_bericht", "Berichtsmodul (regelIds=[])");
    }

    // 4. bereichsplan (Pflege)
    {
      const m = branchenbestand({ pakete: ["pflege"], branchenmodule: { bereichsplan: modulCfg(true) } }).mandanten[0];
      const eid = m.einheiten[0].id;
      m.einheiten[0].bereiche = [{ id: "wb1", name: "Wohnbereich 1", soll: { [m.dienstarten[0].id]: 2 } }];
      m.bereichsPlan = { [`${m.personen[0].id}|${TAG}`]: "wb1" };
      m.einstellungen.regelwerte = { "BEREICH-BESETZUNG-01": geprueftesRegelwert("Pflegekonzept", "§ 1") };
      const bef = branchenBefunde(m, m.dienstarten[0], TAG, {
        personenImDienst: () => [m.personen[0]], person: m.personen[0], einheitAm: () => eid, heute: TAG,
      });
      const bBer = bef.find((b) => b.regelId === "BEREICH-BESETZUNG-01");
      expect(bBer?.stufe).toBe("achtung");
      eintrag("bereichsplan", "constraint_bei_regelwert", "nur_zaehler_bereiche", "constraint_bei_regelwert", "BEREICH-BESETZUNG-01 -> achtung bei geprüftem Regelwert");
    }

    // 5. pflegequal (Pflege)
    {
      const m = branchenbestand({ pakete: ["pflege"], branchenmodule: { pflegequal: modulCfg(true, { parameter: { mindestFachkraefte: 1 } }) } }).mandanten[0];
      m.qualifikationen = [{ id: "ex_pflege", name: "Pflegefachkraft", fachkraft: true }];
      m.pflegeNiveaus = [{ id: "n1", niveau: "fachkraft", qualifikationen: ["ex_pflege"] }];
      m.einstellungen.regelwerte = { "PFLEGEQUAL-BESETZUNG-01": geprueftesRegelwert("Pflegequote", "§ 1") };
      const bef = branchenBefunde(m, m.dienstarten[0], TAG, {
        personenImDienst: () => [m.personen[0]], person: m.personen[0], qualGueltig: () => false, heute: TAG,
      });
      expect(bef.find((b) => b.regelId === "PFLEGEQUAL-BESETZUNG-01")?.stufe).toBe("achtung");
      expect(modulQualScore(m, { id: "pf" }, TAG, { id: "F" }, { qualGueltig: (_m, _p, q) => q === "ex_pflege", heute: TAG }).punkte).toBe(18);
      eintrag("pflegequal", "constraint_bei_regelwert", "nur_zaehler_niveaus", "constraint_und_score", "PFLEGEQUAL-BESETZUNG-01 -> achtung + Score +18");
    }

    // 6. bereitschaftsdienst (Klinik) — blockiert real in ersatzVorschlaege & berechneKandidatenRangliste
    {
      const m0 = branchenbestand({
        pakete: ["klinik"],
        branchenmodule: { bereitschaftsdienst: modulCfg(true, { parameter: { ruhezeitNachEinsatzStunden: 11 } }) },
      }).mandanten[0];
      const p = m0.personen[0];
      m0.abweichungen = { [`${p.id}|${TAG}`]: "-" };
      m0.bereitschaftStufen = [{ id: "s1", name: "BD I", art: "bereitschaft", faktor: 0.7 }];
      m0.bereitschaft = { [`${p.id}|2026-12-06`]: { stufe: "s1", beginn: "16:00", ende: "06:00", inanspruchnahmen: [{ von: "23:00", bis: "02:00" }] } };
      const gespeichert = branchenmoduleZusammen(m0, {
        ...m0, einstellungen: { ...m0.einstellungen, regelwerte: { "BEREITSCHAFT-RUHE-01": geprueftesRegelwert("BV BD", "§ 3") } },
      }, { person: "l1" }, true);
      expect(gespeichert.grund).toBeUndefined();
      const ev = mitTagesdatum(TAG, () => ersatzVorschlaege(gespeichert.mandant, TAG, gespeichert.mandant.dienstarten[0].id));
      expect(ev.find((x) => x.person.id === p.id)?.moeglich).toBe(false);
      const rang = mitTagesdatum(TAG, () => berechneKandidatenRangliste(gespeichert.mandant, TAG, gespeichert.mandant.dienstarten[0].id, { heute: TAG }));
      expect(rang.some((x) => x.personId === String(p.id))).toBe(false);
      eintrag("bereitschaftsdienst", "constraint_bei_regelwert", "para7_und_wochenverletzungen", "blockiert_real_p0c", "BEREITSCHAFT-RUHE-01 blockiert ersatzVorschlaege + berechneKandidatenRangliste");
    }

    // 7. geteilterdienst (Klinik) — RUHE_GETEILT sperrt Vorschläge auch ohne Regelwert
    {
      const m = branchenbestand({ pakete: ["klinik"], branchenmodule: { geteilterdienst: modulCfg(true) } }).mandanten[0];
      const gd = { id: "GD", name: "Geteilt", kurz: "GD", start: "07:00", ende: "11:00", form: "geteilt", zweiterAbschnitt: { start: "16:00", ende: "21:00" } };
      const f = { id: "FG", name: "Früh", kurz: "FG", start: "06:00", ende: "14:00" };
      m.dienstarten.push(gd, f);
      m.abweichungen = { [`${m.personen[0].id}|2026-12-06`]: "GD", [`${m.personen[0].id}|${TAG}`]: "-" };
      const ev = mitTagesdatum(TAG, () => ersatzVorschlaege(m, TAG, "FG"));
      expect(ev.find((x) => x.person.id === m.personen[0].id)?.moeglich).toBe(false);
      eintrag("geteilterdienst", "blockiert_ruhe_geteilt", "zweiter_abschnitt_und_spannenbefund", "blockiert_ruhe_geteilt", "RUHE_GETEILT sperrt Vorschläge automatisch");
    }

    // 8. funktionsdienst (Klinik)
    {
      const m = branchenbestand({ pakete: ["klinik"], branchenmodule: { funktionsdienst: modulCfg(true) } }).mandanten[0];
      m.qualifikationen = [{ id: "op_fach", name: "OP Fachkraft" }];
      m.funktionsbereiche = [{ id: "op1", name: "OP 1", soll: { [m.dienstarten[0].id]: 1 }, qualifikationen: ["op_fach"] }];
      m.funktionsPlan = { [`${m.personen[0].id}|${TAG}`]: "op1" };
      m.einstellungen.regelwerte = { "FUNKTION-QUAL-01": geprueftesRegelwert("OP-Ordnung", "§ 4") };
      const bef = branchenBefunde(m, m.dienstarten[0], TAG, {
        personenImDienst: () => [m.personen[0]], person: m.personen[0], qualGueltig: () => false, heute: TAG,
      });
      expect(bef.find((b) => b.regelId === "FUNKTION-QUAL-01")?.stufe).toBe("achtung");
      expect(modulQualScore(m, m.personen[0], TAG, m.dienstarten[0], { qualGueltig: () => false, heute: TAG }).punkte).toBe(-20);
      eintrag("funktionsdienst", "constraint_bei_regelwert", "nur_zaehler_bereiche", "constraint_und_score", "FUNKTION-QUAL-01 -> achtung + Score -20 (setzt soll[daId] > 0 voraus)");
    }

    // 9. rotation (Klinik)
    {
      const m = branchenbestand({ pakete: ["klinik"], branchenmodule: { rotation: modulCfg(true) } }).mandanten[0];
      const pid = m.personen[0].id;
      const e1 = m.einheiten[0].id;
      const e2 = m.einheiten[1]?.id || "e2";
      m.rotationen = {
        "r1|2026-12-01": { id: "r1", personId: pid, art: "einsatz", einheitId: e1, von: "2026-12-01", bis: "2026-12-15" },
        "r2|2026-12-05": { id: "r2", personId: pid, art: "einsatz", einheitId: e2, von: "2026-12-05", bis: "2026-12-20" },
      };
      m.einstellungen.regelwerte = { "ROTATION-UEBERSCHNEIDUNG-01": geprueftesRegelwert("Rotationsplan", "§ 2") };
      const bef = branchenBefunde(m, m.dienstarten[0], TAG, {
        personenImDienst: () => [m.personen[0]], person: m.personen[0], heute: TAG,
      });
      expect(bef.find((b) => b.regelId === "ROTATION-UEBERSCHNEIDUNG-01")?.stufe).toBe("achtung");
      eintrag("rotation", "constraint_bei_regelwert", "analyse_ueberschneidungen", "constraint_bei_regelwert", "ROTATION-UEBERSCHNEIDUNG-01 -> achtung");
    }

    // 10. anlagen (Industrie)
    {
      const m = branchenbestand({ pakete: ["industrie"], branchenmodule: { anlagen: modulCfg(true) } }).mandanten[0];
      const daId = m.dienstarten[0].id;
      m.betriebsmittel = [{ id: "an1", art: "anlage", name: "Presse 1", mindestBesetzung: { [daId]: 2 }, laufzeit: { wochentage: [true, true, true, true, true, true, true] } }];
      m.einstellungen.regelwerte = { "ANLAGEN-BESETZUNG-01": geprueftesRegelwert("Anlagenordnung", "§ 1") };
      const bef = branchenBefunde(m, m.dienstarten[0], TAG, {
        personenImDienst: () => [m.personen[0]], person: m.personen[0], heute: TAG,
      });
      expect(bef.find((b) => b.regelId === "ANLAGEN-BESETZUNG-01")?.stufe).toBe("achtung");
      eintrag("anlagen", "constraint_bei_regelwert", "analyse_unterdeckung", "constraint_bei_regelwert", "ANLAGEN-BESETZUNG-01 -> achtung (mindestBesetzung + laufzeit)");
    }

    // 11. maschinenqual (Industrie)
    {
      const m = branchenbestand({ pakete: ["industrie"], branchenmodule: { anlagen: modulCfg(true), maschinenqual: modulCfg(true) } }).mandanten[0];
      const daId = m.dienstarten[0].id;
      m.betriebsmittel = [{ id: "an1", art: "anlage", name: "CNC 1", mindestBesetzung: { [daId]: 1 }, laufzeit: { wochentage: [true, true, true, true, true, true, true] } }];
      m.kompetenzen = [{ id: "k1", art: "geraet", betriebsmittelId: "an1", name: "CNC", wiederholungMonate: 12 }];
      m.einstellungen.regelwerte = { "MASCHQUAL-BESETZUNG-01": geprueftesRegelwert("Qualifikationsmatrix", "§ 1") };
      const pOhne = { ...m.personen[0], kompetenzNachweise: [] };
      const bef = branchenBefunde(m, m.dienstarten[0], TAG, {
        personenImDienst: () => [pOhne], person: pOhne, heute: TAG,
      });
      expect(bef.find((b) => b.regelId === "MASCHQUAL-BESETZUNG-01")?.stufe).toBe("achtung");
      // W7-REQ055-ENGINE behoben: modulQualScore liest kanonisches k.art === "geraet" + k.betriebsmittelId -> -16 bei fehlendem Nachweis
      const scoreKanonisch = modulQualScore(m, pOhne, TAG, m.dienstarten[0], { heute: TAG }).punkte;
      expect(scoreKanonisch).toBe(-16);
      eintrag("maschinenqual", "constraint_bei_regelwert", "nur_zaehler_kompetenzen", "constraint_bei_regelwert", "MASCHQUAL-BESETZUNG-01 -> achtung; modulQualScore bewertet kanonisches k.betriebsmittelId (-16 ohne Nachweis)");
    }

    // 12. kontimodelle (Industrie — reines Modell-/Analysemodul)
    {
      const modInfo = BRANCHENMODULE.find((x) => x.id === "kontimodelle");
      expect(modInfo.regelIds).toEqual([]);
      const sim = simuliereDienstmodell(klinik, modellById("vier-x-vier-entzerrt"), { stichtag: MORGEN, horizont: "monat", seed: SEED, subSeeds: 2 });
      expect(sim.ergonomie.maxSerie).toBeGreaterThan(0);
      eintrag("kontimodelle", "kein_constraint_modell", "konti_kennzahlen_und_versatz", "kein_constraint_modell", "In P0-B via kontiKennzahlen/versatzVorschlag integriert (regelIds=[])");
    }

    expect(matrix).toHaveLength(12);
    console.info("TESTM_MATRIX=" + JSON.stringify(matrix));
  });
});

describe("REQ-042 — Reproduzierbare Kalt-Cache-Latenzmessung (10/100/500/1.000/5.000 MA)", () => {
  it("misst Kandidatenermittlung, Ausfallberechnung, Erstplanung und Modellvergleich kalt pro Stufe", () => {
    const DATUM = `${YM}-10`;
    const messungen = [];

    for (const n of [10, 100, 500, 1000, 5000]) {
      // Frischer Bestand je Teilmessung (kein WeakMap-Warmcache-Effekt!)
      const mKand = synthetischerSkalierBetrieb(n);
      const tK0 = performance.now();
      const ev = mitTagesdatum(HEUTE, () => ersatzVorschlaege(mKand, DATUM, "F"));
      const msKand = Number((performance.now() - tK0).toFixed(1));

      const mAus = synthetischerSkalierBetrieb(n);
      const tA0 = performance.now();
      const luecken = erkenneUnterbesetzungen(mAus, { heute: DATUM, tage: 1 });
      const rang = mitTagesdatum(HEUTE, () => berechneKandidatenRangliste(mAus, DATUM, "F", { heute: HEUTE }));
      const msAusfall = Number((performance.now() - tA0).toFixed(1));

      const mPlan = synthetischerSkalierBetrieb(n);
      const tP0 = performance.now();
      const pl = planerEinstieg(mPlan, YM, { knopf: false, heute: HEUTE, sollOrientiert: true });
      const msPlan = Number((performance.now() - tP0).toFixed(1));

      const mVerg = synthetischerSkalierBetrieb(n);
      const tV0 = performance.now();
      const s1 = simuliereDienstmodell(mVerg, bestandAlsModell(mVerg), { stichtag: MORGEN, horizont: "monat", seed: SEED, subSeeds: 3 });
      const s2 = simuliereDienstmodell(mVerg, modellById("vier-x-vier-entzerrt"), { stichtag: MORGEN, horizont: "monat", seed: SEED, subSeeds: 3 });
      const s3 = simuliereDienstmodell(mVerg, modellById("fuenf-schicht"), { stichtag: MORGEN, horizont: "monat", seed: SEED, subSeeds: 3 });
      const verg = vergleicheKandidaten([s1, s2, s3]);
      const msVerg = Number((performance.now() - tV0).toFixed(1));

      expect(ev).toHaveLength(n);
      expect(luecken.length).toBeGreaterThanOrEqual(1);
      expect(rang.length).toBeGreaterThanOrEqual(1);
      expect(pl.status).toBe("ok");
      expect(pl.aufwand.ausgeschoepft).toBe(false);
      expect(pl.rang.gesetz).toBe(0);
      expect(pl.rang.muss).toBe(0);
      expect(verg).toHaveLength(3);
      for (const v of [msKand, msAusfall, msPlan, msVerg]) expect(Number.isFinite(v) && v >= 0).toBe(true);

      messungen.push({
        ma: n,
        kandidatenMs: msKand,
        kandidatenAnzahl: ev.length,
        ausfallMs: msAusfall,
        ausfallLuecken: luecken.length,
        ausfallRangAnzahl: rang.length,
        erstplanungMs: msPlan,
        erstplanungGesetzt: pl.gesetzt.length,
        erstplanungAusgeschoepft: pl.aufwand.ausgeschoepft,
        erstvergleichMs: msVerg,
      });
    }
    console.info("REQ042_MESSUNG=" + JSON.stringify(messungen));
  }, 120_000);
});
