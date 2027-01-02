/* ==========================================================================
   TARIF- & RABATT-TAKT (FB2-15)

   Idempotenter, stoppbarer Server-Takt für:
     1. Rabatte-Ablaufprüfung (`ablaufBenachrichtigungenPruefen`, nur interne
        Benachrichtigungen in der App, kein E-Mail-Versand)
     2. Tarifwechsel-Stichtagsprüfung (`tarifwechselStichtagPruefen`),
        AUSSCHLIESSLICH solange `CENTRIC_TARIFWECHSEL_ZUSTIMMUNG` aus ist
        (`tarifwechselAn() === false`). Bei aktivem Zustimmungsschalter
        überspringt der Takt den Tarifwechsel vollständig (fail-closed).
     3. Tägliche idempotente Wachstumsschutz-/Tarifevaluation
        (`wachstumsschutzTagesLauf` / `tarifEvaluationTagesLauf`), höchstens
        einmal je `betriebstag(jetzt)` (persistierter `letzterEvaluationsTag`
        unter `tarif-rabatt-takt:zustand`, fail-closed je Raum, ohne Blockierung
        des Serverstarts).

   Schutzmaßnahmen:
     - Beide Timer (`setTimeout` + `setInterval`) sind `.unref()`'d und über
       `tarifRabattTaktStoppen()` beim Herunterfahren sofort stoppbar.
     - Keine doppelte/überlappende Ausführung (`TAKT_LAEUFT`-Merker + die
       Modul-Mutexe in `rabatte.mjs`, `tarifwechsel.mjs`, `preisverwaltung.mjs`
       und dieser Datei).
     - Fehler eines Schritts lassen den Server weiterlaufen und werden
       fail-closed protokolliert (keine Teil-/Blindänderung).
     - Gekoppelt an `CENTRIC_AUFRAEUMEN` (Vorgabe `an`, `aus` schaltet ab),
       damit bestehende Prüfserver mit `CENTRIC_AUFRAEUMEN=aus` ruhig bleiben.
   ========================================================================== */

import { bestandKernLesenStreng, unterRaumsperre } from "./bestand.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { fremdeKlaerraeume, KLAERRAEUME_MAX } from "./klaerraeume.mjs";
import { mitarbeiterZaehlen } from "./mitarbeiter-zaehlung.mjs";
import {
  AKTUELLE_PREISVERSION,
  datumGueltig,
  preisversion,
  preisversionBekannt,
  preisversionImMonat,
  tarifImMonat,
} from "./preise.mjs";
import { preisverwaltungSerialisiert } from "./preisverwaltung.mjs";
import { tarifwechselAn } from "./schalter.mjs";
import { vertragLaufendFuerHintergrund } from "./vertragsstatus-ablage.mjs";
import {
  wachstumsschutzBewerten,
  wachstumsschutzSchluessel,
  wachstumsschutzZustandPruefen,
} from "./wachstumsschutz.mjs";

export const TARIF_RABATT_START_MS = 60_000;
export const TARIF_RABATT_TAKT_MS = 60 * 60 * 1000;
export const TARIF_EVALUATION_TAKT_KEY = "tarif-rabatt-takt:zustand";

const LOESCHMARKE_PRAEFIX = "loeschung:";
const TARIFWECHSEL_KEY = "tarifwechsel:zustand";
const RAEUME_LIMIT = KLAERRAEUME_MAX + 50;
const RAUM_MUSTER = /^[A-Za-z0-9_.-]{1,120}$/;

const istDemoRaum = (raum) => /^demo-/i.test(raum);
const raumGueltig = (raum) => typeof raum === "string"
  && RAUM_MUSTER.test(raum)
  && !raum.includes("..")
  && !istDemoRaum(raum);
const storeVerfuegbar = (store) => !!store && typeof store.get === "function" && typeof store.setJSON === "function";
const taktZustandPruefen = (doc) => {
  if (doc === null || doc === undefined) return { ok: true, doc: {} };
  if (typeof doc !== "object" || Array.isArray(doc)) {
    return { ok: false, grund: "takt_zustand_beschaedigt" };
  }
  if (doc.letzterEvaluationsTag !== undefined && doc.letzterEvaluationsTag !== null
    && (typeof doc.letzterEvaluationsTag !== "string" || !datumGueltig(doc.letzterEvaluationsTag))) {
    return { ok: false, grund: "takt_zustand_beschaedigt" };
  }
  return { ok: true, doc };
};

let TAKT_START_TIMER = null;
let TAKT_INTERVALL_TIMER = null;
let TAKT_LAEUFT = false;
let TAKT_GESTOPPT = false;
/** @type {Promise<void> | null} */
let TAKT_AKTIVER_LAUF = null;
let EVALUATION_KETTE = Promise.resolve();

function evaluationSerialisiert(fn) {
  const lauf = EVALUATION_KETTE.then(fn, fn);
  EVALUATION_KETTE = lauf.then(() => {}, () => {});
  return lauf;
}

async function evaluationsRaeumeErmitteln(store, optionen, fehlerRaeume) {
  const gesehen = new Set();
  const liste = [];
  const aufnehmen = (raum) => {
    if (!raumGueltig(raum) || gesehen.has(raum) || liste.length >= RAEUME_LIMIT) return;
    gesehen.add(raum);
    liste.push(raum);
  };

  if (Array.isArray(optionen.raeume)) {
    for (const r of optionen.raeume) aufnehmen(r);
    return liste;
  }

  try {
    const fremde = await fremdeKlaerraeume(store, "");
    for (const r of fremde) {
      if (r && typeof r.raum === "string") aufnehmen(r.raum);
    }
  } catch {
    fehlerRaeume.push({ raum: "*", grund: "raumliste_unlesbar" });
  }

  try {
    const tw = await store.get(TARIFWECHSEL_KEY, { type: "json" });
    if (tw && typeof tw === "object" && tw.mandanten && typeof tw.mandanten === "object") {
      for (const e of Object.values(tw.mandanten)) {
        if (e && typeof e === "object" && typeof e.bestand === "string") aufnehmen(e.bestand);
      }
    }
  } catch {
    fehlerRaeume.push({ raum: "*", grund: "tarifwechsel_liste_unlesbar" });
  }

  aufnehmen("default");
  return liste;
}

const wachstumsschutzGeaendert = (altDoc, neuZustand) => {
  if (!neuZustand) return false;
  const altTage = Array.isArray(altDoc?.ueberschreitungsTage) ? altDoc.ueberschreitungsTage : [];
  const altHinweise = Array.isArray(altDoc?.ausgeloesteHinweise) ? altDoc.ausgeloesteHinweise : [];
  return JSON.stringify(altTage) !== JSON.stringify(neuZustand.ueberschreitungsTage || [])
    || JSON.stringify(altHinweise) !== JSON.stringify(neuZustand.ausgeloesteHinweise || []);
};

/**
 * Tägliche idempotente Wachstumsschutz-/Tarifevaluation.
 * Läuft höchstens einmal je `betriebstag(jetzt)` (persistierter
 * `letzterEvaluationsTag` unter `tarif-rabatt-takt:zustand`), seriell und
 * ohne Überlappung. Fehler einzelner Räume sind fail-closed und blockieren
 * weder andere Räume noch den Serverstart.
 *
 * @param {any} store
 * @param {{
 *   jetzt?: Date,
 *   stichtag?: string,
 *   abbruch?: () => boolean,
 *   raeume?: string[],
 *   bestandLesenFn?: Function,
 *   logger?: { log?: Function, error?: Function },
 * }} [optionen]
 */
export function wachstumsschutzTagesLauf(store, optionen = {}) {
  return evaluationSerialisiert(async () => {
    const logger = optionen.logger || console;
    const abbruch = typeof optionen.abbruch === "function" ? optionen.abbruch : () => false;
    const jetzt = optionen.jetzt instanceof Date ? optionen.jetzt : new Date();
    const stichtag = typeof optionen.stichtag === "string" && optionen.stichtag ? optionen.stichtag : betriebstag(jetzt);

    if (!datumGueltig(stichtag)) {
      return {
        ok: false,
        uebersprungen: true,
        abgebrochen: false,
        abgeschlossen: false,
        grund: "ungueltiger_stichtag",
        stichtag,
        letzterEvaluationsTag: null,
        geprueft: 0,
        aktualisiert: 0,
        hinweise: 0,
        ueberschritten: 0,
        fehlerRaeume: [],
      };
    }

    if (abbruch()) {
      return {
        ok: true,
        uebersprungen: true,
        abgebrochen: true,
        abgeschlossen: false,
        grund: "abgebrochen",
        stichtag,
        letzterEvaluationsTag: null,
        geprueft: 0,
        aktualisiert: 0,
        hinweise: 0,
        ueberschritten: 0,
        fehlerRaeume: [],
      };
    }

    if (!storeVerfuegbar(store)) {
      return {
        ok: true,
        uebersprungen: true,
        abgebrochen: false,
        abgeschlossen: false,
        grund: "store_nicht_verfuegbar",
        stichtag,
        letzterEvaluationsTag: null,
        geprueft: 0,
        aktualisiert: 0,
        hinweise: 0,
        ueberschritten: 0,
        fehlerRaeume: [],
      };
    }

    let taktRoh;
    try {
      taktRoh = await store.get(TARIF_EVALUATION_TAKT_KEY, { type: "json" });
    } catch {
      return {
        ok: false,
        uebersprungen: true,
        abgebrochen: false,
        abgeschlossen: false,
        grund: "takt_zustand_unlesbar",
        stichtag,
        letzterEvaluationsTag: null,
        geprueft: 0,
        aktualisiert: 0,
        hinweise: 0,
        ueberschritten: 0,
        fehlerRaeume: [],
      };
    }

    const taktPr = taktZustandPruefen(taktRoh);
    if (!taktPr.ok) {
      return {
        ok: false,
        uebersprungen: true,
        abgebrochen: false,
        abgeschlossen: false,
        grund: taktPr.grund,
        stichtag,
        letzterEvaluationsTag: null,
        geprueft: 0,
        aktualisiert: 0,
        hinweise: 0,
        ueberschritten: 0,
        fehlerRaeume: [],
      };
    }

    const taktDoc = taktPr.doc;
    if (taktDoc.letzterEvaluationsTag === stichtag) {
      return {
        ok: true,
        uebersprungen: true,
        abgebrochen: false,
        abgeschlossen: true,
        grund: "heute_bereits_evaluiert",
        stichtag,
        letzterEvaluationsTag: stichtag,
        geprueft: 0,
        aktualisiert: 0,
        hinweise: 0,
        ueberschritten: 0,
        fehlerRaeume: [],
      };
    }

    const hatBestandLesen = typeof optionen.bestandLesenFn === "function"
      || (typeof store.getWithMetadata === "function" && typeof store.getMetadata === "function");
    if (!hatBestandLesen) {
      return {
        ok: true,
        uebersprungen: true,
        abgebrochen: false,
        abgeschlossen: false,
        grund: "store_nicht_verfuegbar",
        stichtag,
        letzterEvaluationsTag: taktDoc.letzterEvaluationsTag || null,
        geprueft: 0,
        aktualisiert: 0,
        hinweise: 0,
        ueberschritten: 0,
        fehlerRaeume: [],
      };
    }

    const erledigtSet = new Set(
      taktDoc.teilStand && taktDoc.teilStand.tag === stichtag && Array.isArray(taktDoc.teilStand.erledigteRaeume)
        ? taktDoc.teilStand.erledigteRaeume.filter((r) => typeof r === "string")
        : [],
    );

    const fehlerRaeume = [];
    const raeume = await evaluationsRaeumeErmitteln(store, optionen, fehlerRaeume);
    const lesenFn = typeof optionen.bestandLesenFn === "function" ? optionen.bestandLesenFn : bestandKernLesenStreng;
    const monat = stichtag.slice(0, 7);

    let geprueft = 0;
    let aktualisiert = 0;
    let hinweise = 0;
    let ueberschritten = 0;
    let abgebrochen = false;

    for (const raum of raeume) {
      if (abbruch()) {
        abgebrochen = true;
        break;
      }
      if (erledigtSet.has(raum)) continue;

      try {
        if ((await store.get(`${LOESCHMARKE_PRAEFIX}${raum}`, { type: "json" })) != null) {
          erledigtSet.add(raum);
          continue;
        }
        const gelesen = await lesenFn(store, raum);
        const mandanten = gelesen && gelesen.bestand && Array.isArray(gelesen.bestand.mandanten)
          ? gelesen.bestand.mandanten
          : [];
        if (!mandanten.length) {
          erledigtSet.add(raum);
          continue;
        }

        let raumFehler = false;
        for (const m of mandanten) {
          if (abbruch()) {
            abgebrochen = true;
            break;
          }
          if (!m || typeof m !== "object" || typeof m.id !== "string") continue;
          if (!(await vertragLaufendFuerHintergrund(store, raum, m.id, stichtag))) continue;
          let key;
          try {
            key = wachstumsschutzSchluessel(raum, m.id);
          } catch {
            fehlerRaeume.push({ raum, mandantId: m.id, grund: "ungueltiger_schluessel" });
            raumFehler = true;
            continue;
          }

          let wsDocVor;
          try {
            wsDocVor = await store.get(key, { type: "json" });
          } catch {
            fehlerRaeume.push({ raum, mandantId: m.id, grund: "wachstumsschutz_unlesbar" });
            raumFehler = true;
            continue;
          }
          const vorCheck = wachstumsschutzZustandPruefen(wsDocVor);
          if (!vorCheck.ok) {
            fehlerRaeume.push({ raum, mandantId: m.id, grund: "wachstumsschutz_beschaedigt" });
            raumFehler = true;
            continue;
          }

          const mz = Array.isArray(m.personen) ? mitarbeiterZaehlen(m, stichtag) : { aktiveGesamt: 0, antiUmgehungFlags: [] };
          const rohVer = preisversionImMonat(m, monat);
          const effVer = typeof rohVer === "string" && preisversionBekannt(rohVer)
            ? rohVer
            : AKTUELLE_PREISVERSION;
          const rohTarif = tarifImMonat(m, monat);
          const evalTarif = typeof rohTarif === "string" && preisversion(effVer).tarife.some((t) => t.id === rohTarif)
            ? rohTarif
            : "basis";

          const bewertungVor = wachstumsschutzBewerten(wsDocVor || null, {
            versionId: effVer,
            tarifId: evalTarif,
            aktiveMitarbeiter: mz.aktiveGesamt,
            stichtag,
            override: wsDocVor && wsDocVor.override ? wsDocVor.override : null,
            antiUmgehungFlags: mz.antiUmgehungFlags || [],
          });
          geprueft += 1;
          if (bewertungVor.sofortKlaerung) ueberschritten += 1;

          if (wachstumsschutzGeaendert(wsDocVor, bewertungVor.zustand)) {
            const schreibErg = await preisverwaltungSerialisiert(() => unterRaumsperre(raum, async () => {
              const aktuellRoh = await store.get(key, { type: "json" });
              const aktCheck = wachstumsschutzZustandPruefen(aktuellRoh);
              if (!aktCheck.ok) return { ok: false, grund: "wachstumsschutz_beschaedigt" };
              const frisch = wachstumsschutzBewerten(aktuellRoh || null, {
                versionId: effVer,
                tarifId: evalTarif,
                aktiveMitarbeiter: mz.aktiveGesamt,
                stichtag,
                override: aktuellRoh && aktuellRoh.override ? aktuellRoh.override : null,
                antiUmgehungFlags: mz.antiUmgehungFlags || [],
              });
              if (!wachstumsschutzGeaendert(aktuellRoh, frisch.zustand)) {
                return { ok: true, geschrieben: false, neueHinweise: 0 };
              }
              const altHinweise = Array.isArray(aktuellRoh?.ausgeloesteHinweise) ? aktuellRoh.ausgeloesteHinweise.length : 0;
              const neuHinweise = Array.isArray(frisch.zustand.ausgeloesteHinweise) ? frisch.zustand.ausgeloesteHinweise.length : 0;
              const basis = aktuellRoh && typeof aktuellRoh === "object" ? aktuellRoh : {};
              await store.setJSON(key, {
                ...basis,
                tarif: frisch.zustand.tarif,
                ueberschreitungsTage: frisch.zustand.ueberschreitungsTage,
                ausgeloesteHinweise: frisch.zustand.ausgeloesteHinweise,
                letzterTarifWechselAm: frisch.zustand.letzterTarifWechselAm ?? basis.letzterTarifWechselAm ?? null,
                aktualisiertAm: stichtag,
              });
              return { ok: true, geschrieben: true, neueHinweise: Math.max(0, neuHinweise - altHinweise) };
            }));
            if (!schreibErg.ok) {
              fehlerRaeume.push({ raum, mandantId: m.id, grund: schreibErg.grund });
              raumFehler = true;
            } else if (schreibErg.geschrieben) {
              aktualisiert += 1;
              hinweise += schreibErg.neueHinweise;
            }
          }
        }
        if (abgebrochen) break;
        if (!raumFehler) erledigtSet.add(raum);
      } catch {
        fehlerRaeume.push({ raum, grund: "bestand_unlesbar" });
      }
    }

    const abgeschlossen = !abgebrochen && fehlerRaeume.length === 0;
    if (abgeschlossen) {
      await store.setJSON(TARIF_EVALUATION_TAKT_KEY, {
        ...taktDoc,
        letzterEvaluationsTag: stichtag,
        letzterLauf: {
          stichtag,
          geprueft,
          aktualisiert,
          hinweise,
          ueberschritten,
        },
        teilStand: null,
      });
      if (aktualisiert || hinweise || ueberschritten) {
        logger.log?.(
          `Wachstumsschutz-Tageslauf (${stichtag}): ${geprueft} geprüft, ${aktualisiert} aktualisiert, ${hinweise} Hinweise, ${ueberschritten} Klärungen`,
        );
      }
    } else if (!abgebrochen && erledigtSet.size > 0) {
      await store.setJSON(TARIF_EVALUATION_TAKT_KEY, {
        ...taktDoc,
        teilStand: {
          tag: stichtag,
          erledigteRaeume: [...erledigtSet].sort(),
        },
      });
    }
    if (fehlerRaeume.length > 0) {
      logger.log?.(`Wachstumsschutz-Tageslauf (${stichtag}): ${fehlerRaeume.length} Raum-/Mandantenfehler zurückgestellt`);
    }

    return {
      ok: true,
      uebersprungen: false,
      abgebrochen,
      abgeschlossen,
      grund: abgebrochen ? "abgebrochen" : (fehlerRaeume.length ? "teilweise_fehlerhaft" : "abgeschlossen"),
      stichtag,
      letzterEvaluationsTag: abgeschlossen ? stichtag : (taktDoc.letzterEvaluationsTag || null),
      geprueft,
      aktualisiert,
      hinweise,
      ueberschritten,
      fehlerRaeume,
    };
  });
}

/** Alias für den täglichen idempotenten Tarifevaluations-Lauf. */
export const tarifEvaluationTagesLauf = wachstumsschutzTagesLauf;

/**
 * Führt genau einen idempotenten Durchgang für Rabatte-Ablaufprüfung,
 * (nur bei ausgeschaltetem `CENTRIC_TARIFWECHSEL_ZUSTIMMUNG`) Tarifwechsel-
 * Stichtagsprüfung sowie den täglichen Wachstumsschutz-/Tarifevaluations-Takt
 * aus. Wirft niemals; Fehler stehen getrennt im Ergebnis.
 *
 * @param {any} store
 * @param {{
 *   jetzt?: Date,
 *   jetztIso?: string,
 *   stichtag?: string,
 *   abbruch?: () => boolean,
 *   raeume?: string[],
 *   tarifwechselAnFn?: () => boolean,
 *   ablaufPruefenFn?: Function,
 *   stichtagPruefenFn?: Function,
 *   wachstumsschutzTagesLaufFn?: Function,
 *   auditFn?: Function,
 *   bestandLesenFn?: Function,
 *   bestandSchreibenFn?: Function,
 *   logger?: { log?: Function, error?: Function },
 * }} [optionen]
 */
export async function tarifRabattLauf(store, optionen = {}) {
  const logger = optionen.logger || console;
  const abbruch = typeof optionen.abbruch === "function" ? optionen.abbruch : () => false;
  const jetzt = optionen.jetzt instanceof Date ? optionen.jetzt : new Date();
  const jetztIso = typeof optionen.jetztIso === "string" && optionen.jetztIso ? optionen.jetztIso : jetzt.toISOString();
  const stichtag = typeof optionen.stichtag === "string" && optionen.stichtag ? optionen.stichtag : betriebstag(jetzt);
  const twAktivFn = typeof optionen.tarifwechselAnFn === "function" ? optionen.tarifwechselAnFn : tarifwechselAn;

  /** @type {{ ok: boolean, abgebrochen: boolean, rabatte: any, tarifwechsel: any, wachstumsschutz: any, evaluationUebersprungen: boolean, rabatteFehler: string|null, tarifwechselFehler: string|null, wachstumsschutzFehler: string|null }} */
  const ergebnis = {
    ok: true,
    abgebrochen: false,
    rabatte: null,
    tarifwechsel: null,
    wachstumsschutz: null,
    evaluationUebersprungen: false,
    rabatteFehler: null,
    tarifwechselFehler: null,
    wachstumsschutzFehler: null,
  };

  if (abbruch()) {
    ergebnis.abgebrochen = true;
    return ergebnis;
  }

  /* 1. Rabatte-Ablaufprüfung (nur interne App-Benachrichtigungen, idempotent via dedupKey). */
  try {
    const ablaufFn = typeof optionen.ablaufPruefenFn === "function"
      ? optionen.ablaufPruefenFn
      : (await import("../funktionen/rabatte.mjs")).ablaufBenachrichtigungenPruefen;
    const r = await ablaufFn(jetztIso, { store, urheber: "system-takt" });
    ergebnis.rabatte = r;
    if (r && r.neuErzeugt > 0) {
      logger.log?.(`Rabatte-Ablaufprüfung: ${r.neuErzeugt} neue Hinweise (${r.gesamt} gesamt)`);
    }
  } catch (e) {
    ergebnis.ok = false;
    ergebnis.rabatteFehler = e && e.message ? e.message : String(e);
    logger.error?.(`Rabatte-Ablaufprüfung fehlgeschlagen: ${ergebnis.rabatteFehler}`);
  }

  if (abbruch()) {
    ergebnis.abgebrochen = true;
    return ergebnis;
  }

  /* 2. Tarifwechsel-Stichtagsprüfung (respektiert CENTRIC_TARIFWECHSEL_ZUSTIMMUNG strikt). */
  if (twAktivFn()) {
    ergebnis.tarifwechsel = {
      ok: true,
      uebersprungen: true,
      grund: "tarifwechsel_zustimmung_aktiv",
      stichtag,
      angewendet: [],
      klaerungErforderlich: [],
      verworfen: [],
      unveraendert: [],
    };
  } else {
    try {
      const stichtagFn = typeof optionen.stichtagPruefenFn === "function"
        ? optionen.stichtagPruefenFn
        : (await import("../funktionen/tarifwechsel.mjs")).tarifwechselStichtagPruefen;
      const t = await stichtagFn(store, {
        stichtag,
        systemLauf: true,
        ...(optionen.auditFn ? { auditFn: optionen.auditFn } : {}),
        ...(optionen.bestandLesenFn ? { bestandLesenFn: optionen.bestandLesenFn } : {}),
        ...(optionen.bestandSchreibenFn ? { bestandSchreibenFn: optionen.bestandSchreibenFn } : {}),
      });
      ergebnis.tarifwechsel = t;
      if (t && t.ok === false) {
        ergebnis.ok = false;
        ergebnis.tarifwechselFehler = t.fehler || "Stichtagsprüfung fehlgeschlagen";
        logger.error?.(`Tarifwechsel-Stichtagsprüfung fehlgeschlagen: ${ergebnis.tarifwechselFehler}`);
      } else if (t && !t.uebersprungen) {
        const angewendet = Array.isArray(t.angewendet) ? t.angewendet.length : 0;
        const klaerung = Array.isArray(t.klaerungErforderlich) ? t.klaerungErforderlich.length : 0;
        const verworfen = Array.isArray(t.verworfen) ? t.verworfen.length : 0;
        const fehler = Array.isArray(t.unveraendert)
          ? t.unveraendert.filter((u) => u && (u.grund === "bestand_unlesbar" || u.grund === "bestand_konflikt" || u.grund === "tarifverlauf_unlesbar")).length
          : 0;
        if (angewendet || klaerung || verworfen || fehler) {
          logger.log?.(
            `Tarifwechsel-Stichtag (${stichtag}): ${angewendet} angewendet, ${klaerung} Klärung, ${verworfen} verworfen`
            + `${fehler ? `, ${fehler} zurückgestellt` : ""}`,
          );
        }
      }
    } catch (e) {
      ergebnis.ok = false;
      ergebnis.tarifwechselFehler = e && e.message ? e.message : String(e);
      logger.error?.(`Tarifwechsel-Stichtagsprüfung fehlgeschlagen: ${ergebnis.tarifwechselFehler}`);
    }
  }

  if (abbruch()) {
    ergebnis.abgebrochen = true;
    return ergebnis;
  }

  /* 3. Tägliche idempotente Wachstumsschutz-/Tarifevaluation (höchstens 1x je Betriebstag). */
  try {
    const evalFn = typeof optionen.wachstumsschutzTagesLaufFn === "function"
      ? optionen.wachstumsschutzTagesLaufFn
      : wachstumsschutzTagesLauf;
    const w = await evalFn(store, {
      jetzt,
      stichtag,
      abbruch,
      ...(Array.isArray(optionen.raeume) ? { raeume: optionen.raeume } : {}),
      ...(optionen.bestandLesenFn ? { bestandLesenFn: optionen.bestandLesenFn } : {}),
      ...(optionen.logger ? { logger: optionen.logger } : {}),
    });
    ergebnis.wachstumsschutz = w;
    ergebnis.evaluationUebersprungen = Boolean(w && w.uebersprungen === true);
    if (w && w.abgebrochen) {
      ergebnis.abgebrochen = true;
    }
    if (w && w.ok === false) {
      ergebnis.ok = false;
      ergebnis.wachstumsschutzFehler = w.grund || "Wachstumsschutz-Tageslauf fehlgeschlagen";
      logger.error?.(`Wachstumsschutz-Tageslauf fehlgeschlagen: ${ergebnis.wachstumsschutzFehler}`);
    }
  } catch (e) {
    ergebnis.ok = false;
    ergebnis.wachstumsschutzFehler = e && e.message ? e.message : String(e);
    logger.error?.(`Wachstumsschutz-Tageslauf fehlgeschlagen: ${ergebnis.wachstumsschutzFehler}`);
  }

  return ergebnis;
}

/**
 * Startet den periodischen Tarif-/Rabatt-Takt (beide Timer unref'd).
 * @param {any} store
 * @param {{
 *   startMs?: number,
 *   taktMs?: number,
 *   env?: NodeJS.ProcessEnv,
 *   jetztFn?: () => Date,
 *   raeume?: string[],
 *   tarifwechselAnFn?: () => boolean,
 *   ablaufPruefenFn?: Function,
 *   stichtagPruefenFn?: Function,
 *   wachstumsschutzTagesLaufFn?: Function,
 *   auditFn?: Function,
 *   bestandLesenFn?: Function,
 *   bestandSchreibenFn?: Function,
 *   logger?: { log?: Function, error?: Function },
 * }} [optionen]
 */
export function tarifRabattTaktStarten(store, optionen = {}) {
  const env = optionen.env || process.env;
  if (TAKT_START_TIMER || TAKT_INTERVALL_TIMER) return false;
  if (String(env.CENTRIC_AUFRAEUMEN || "an").trim().toLowerCase() === "aus") return false;

  const startMs = Number.isInteger(optionen.startMs) && optionen.startMs >= 0
    ? optionen.startMs
    : TARIF_RABATT_START_MS;
  const taktMs = Number.isInteger(optionen.taktMs) && optionen.taktMs >= 50
    ? optionen.taktMs
    : TARIF_RABATT_TAKT_MS;

  TAKT_GESTOPPT = false;

  const tick = () => {
    if (TAKT_LAEUFT || TAKT_GESTOPPT) return Promise.resolve();
    TAKT_LAEUFT = true;
    /** @type {Promise<void>} */
    let lauf;
    lauf = (async () => {
      try {
        const jetzt = typeof optionen.jetztFn === "function" ? optionen.jetztFn() : undefined;
        await tarifRabattLauf(store, {
          ...(jetzt instanceof Date ? { jetzt } : {}),
          abbruch: () => TAKT_GESTOPPT,
          ...(Array.isArray(optionen.raeume) ? { raeume: optionen.raeume } : {}),
          ...(optionen.tarifwechselAnFn ? { tarifwechselAnFn: optionen.tarifwechselAnFn } : {}),
          ...(optionen.ablaufPruefenFn ? { ablaufPruefenFn: optionen.ablaufPruefenFn } : {}),
          ...(optionen.stichtagPruefenFn ? { stichtagPruefenFn: optionen.stichtagPruefenFn } : {}),
          ...(optionen.wachstumsschutzTagesLaufFn ? { wachstumsschutzTagesLaufFn: optionen.wachstumsschutzTagesLaufFn } : {}),
          ...(optionen.auditFn ? { auditFn: optionen.auditFn } : {}),
          ...(optionen.bestandLesenFn ? { bestandLesenFn: optionen.bestandLesenFn } : {}),
          ...(optionen.bestandSchreibenFn ? { bestandSchreibenFn: optionen.bestandSchreibenFn } : {}),
          ...(optionen.logger ? { logger: optionen.logger } : {}),
        });
      } catch (e) {
        (optionen.logger || console).error?.(`Tarif-/Rabatt-Takt fehlgeschlagen: ${e && e.message ? e.message : String(e)}`);
      } finally {
        TAKT_LAEUFT = false;
        if (TAKT_AKTIVER_LAUF === lauf) TAKT_AKTIVER_LAUF = null;
      }
    })();
    TAKT_AKTIVER_LAUF = lauf;
    return lauf;
  };

  TAKT_START_TIMER = setTimeout(() => {
    TAKT_START_TIMER = null;
    tick();
  }, startMs);
  TAKT_START_TIMER.unref();

  TAKT_INTERVALL_TIMER = setInterval(tick, taktMs);
  TAKT_INTERVALL_TIMER.unref();

  return true;
}

/** Wartet auf einen ggf. noch laufenden Tarif-/Rabatt-Durchgang (wirft niemals). */
export function tarifRabattTaktDrain() {
  return TAKT_AKTIVER_LAUF ?? Promise.resolve();
}

/** Stoppt alle Timer des Tarif-/Rabatt-Takts sofort (idempotent) und liefert ein Drain-Promise auf einen laufenden Durchgang. */
export function tarifRabattTaktStoppen() {
  TAKT_GESTOPPT = true;
  if (TAKT_START_TIMER) {
    clearTimeout(TAKT_START_TIMER);
    TAKT_START_TIMER = null;
  }
  if (TAKT_INTERVALL_TIMER) {
    clearInterval(TAKT_INTERVALL_TIMER);
    TAKT_INTERVALL_TIMER = null;
  }
  return tarifRabattTaktDrain();
}
