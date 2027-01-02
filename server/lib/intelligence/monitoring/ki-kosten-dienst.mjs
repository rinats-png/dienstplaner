/* ==========================================================================
   INTELLIGENCE-MONITORING — ZENTRALER DIENST-ADAPTER (W-KIM-08 Integration)

   Verbindet die reinen Strang-C-Monitoringmodule unter `server/lib/intelligence/monitoring/`
   mit der Betreiber-API (`server/funktionen/ki-kosten.mjs`) und den Vertragsdaten
   der Oberfläche (`src/ansichten/betreiber-ki-kosten.jsx`).

   STRANG-C-, DATENSCHUTZ- & EHRLICHKEITS-INVARIANTEN:
   - Keine Importe aus `gateway/`, `anbieter-live.mjs`, `http-transport.mjs`,
     `gemini-laufzeit.mjs`, `gemini-katalog.mjs` oder `gemini-status.mjs`.
   - Kein `process.env`, kein `fetch`, kein `node:fs`/`node:net`/`node:http`.
   - Keine Beschäftigten-PII: aus `kern:*` werden ausschließlich abrechnungs-
     und vertragsbezogene Mandanten-Metadaten extrahiert (nie `personen`,
     `plan`, `abwesenheiten`, `notizen`, `schichten`, `email` oder Klarnamen).
   - Keine erfundenen Live-Guthaben oder Google-Kosten: nicht synchronisierte
     Werte bleiben ehrlich `null` („Noch nicht synchronisiert“).
   - Keine Preis-, Budget- oder Auto-Auflade-Änderungen.
   ========================================================================== */

import { erzeugeVerbrauchSpeicher, aufrufEreignisPruefen } from "./verbrauch-speicher.mjs";
import {
  zuordnungErstellen,
  berlinTagAusMs,
  berlinMonatAusMs,
  betriebHashFuer,
  auditBetriebKennungFuer,
} from "./kunden-zuordnung.mjs";
import { analysiereWirtschaftlichkeit } from "./wirtschaftlichkeit.mjs";
import {
  vorschauGoogleImport,
  uebernehmeGoogleImport,
  speichereGoogleVorschau,
  pruefeGoogleVorschauBindung,
  ladeGoogleImportStand,
  datenWahrheitBerechnen,
  googleAbgleichBerechnen,
  ZEITZONEN_HINWEIS,
} from "./google-abgleich.mjs";
import {
  berechneGuthabenStatus,
  speichereGuthabenSnapshot,
  ladeGuthabenStatus,
} from "./guthaben-status.mjs";
import {
  achtEbenenBewerten,
  betreiberWarnungenBerechnen,
  kapazitaetsAnalyse,
  kapazitaetsSimulation,
  buchungsDeckungPruefen,
  alarmNachrichtenErzeugen,
  pilotBudgetBewerten,
} from "./budget-ueberwachung.mjs";
import {
  ladePraxistestStatus,
  praxistestVorbereiten,
  praxistestAktivieren,
  praxistestPhaseWechseln,
  praxistestAbschliessen,
} from "./praxistest-budget.mjs";
import { MIKRO_JE_EURO } from "../credits-vorgaben.mjs";
import { bestandKernLesenStreng } from "../../bestand.mjs";
import { eintragPasstZuRaum } from "../../qa-raum.mjs";
import { kalendertagEcht } from "../../betriebszeit.mjs";
import { getStore } from "../../ablage.mjs";

const ABRECHNUNG_ZUSTAND_KEY = "abrechnung:buchhaltung:zustand";
const KI_ZAEHLER_ROLL_KEY = "ki:zaehler:roll";
const MONAT_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const PRAXISTEST_HARD_STOP_DEFAULT_MIKRO = 40_000_000;
const PRAXISTEST_RESERVE_SCHUTZ_DEFAULT_MIKRO = 14_750_000;

const WARN_CODE_UI_MAP = Object.freeze({
  KOSTENANSTIEG_UNGEWOEHNLICH: "KOSTEN_SPIKE",
  AUFRUFE_SPRUNG: "KOSTEN_SPIKE",
  WIEDERHOLUNGSSCHLEIFE: "FEHLERQUOTE_HOCH",
  FEHLERQUOTE_HOCH: "FEHLERQUOTE_HOCH",
  MODELLWAHL_UNWIRTSCHAFTLICH: "CREDIT_ERREICHBARKEIT_P1",
  ERSCHOEPFUNG_VOR_MONATSENDE: "BUDGET_90",
  DECKUNGSBEITRAG_NEGATIV: "CREDIT_ERREICHBARKEIT_P1",
  GOOGLE_ABWEICHUNG_ERHEBLICH: "ABWEICHUNG_GOOGLE",
  PROJEKTBUDGET_UNZUREICHEND: "BUDGET_100",
  ABRECHNUNGSDATEN_FEHLEN_ODER_ALT: "SYNC_VERALTET",
  GUTHABENDECKUNG_UNZUREICHEND: "GUTHABEN_NIEDRIG",
});

const ANRECHENBARKEIT_UI_ZU_INTERN = Object.freeze({
  ungeprueft: "ungeprueft",
  anrechenbar: "anrechenbar",
  nicht_anrechenbar: "nicht_anrechenbar",
  eingeschraenkt: "teilweise",
  teilweise: "teilweise",
});

const WARNSTATUS_RANG = Object.freeze({
  ok: 0,
  gruen: 0,
  hinweis: 1,
  info: 1,
  warnung: 2,
  gelb: 2,
  kritisch: 3,
  rot: 3,
  gesperrt: 4,
  ueberschritten: 4,
});

const istObjekt = (v) => Boolean(v && typeof v === "object" && !Array.isArray(v));
const mikroZuEuro = (m) => (typeof m === "number" && Number.isFinite(m) ? Math.round(m) / MIKRO_JE_EURO : null);
const euroZuMikro = (e) => (typeof e === "number" && Number.isFinite(e) && e >= 0 ? Math.round(e * MIKRO_JE_EURO) : null);

function jetztMs(jetzt) {
  if (typeof jetzt === "function") {
    const r = jetzt();
    if (typeof r === "number" && Number.isFinite(r)) return r;
    if (r instanceof Date && Number.isFinite(r.getTime())) return r.getTime();
  }
  if (typeof jetzt === "number" && Number.isFinite(jetzt)) return jetzt;
  return Date.now();
}

function tagVerschieben(tagIso, deltaTage) {
  const [y, m, d] = tagIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaTage));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

function vormonatAus(monat) {
  const [y, m] = monat.split("-").map(Number);
  if (m === 1) return `${y - 1}-12`;
  return `${y}-${String(m - 1).padStart(2, "0")}`;
}

function quartalsStart(monat) {
  const [y, m] = monat.split("-").map(Number);
  const qm = Math.floor((m - 1) / 3) * 3 + 1;
  return `${y}-${String(qm).padStart(2, "0")}-01`;
}

/**
 * Löst alle von API und UI unterstützten Zeitraum-IDs in konkrete
 * Europe/Berlin-Grenzen (`YYYY-MM-DD` / `YYYY-MM`) auf.
 */
export function zeitraumAufloesen(zeitraum = "monat", von = null, bis = null, ms = Date.now()) {
  const heute = berlinTagAusMs(ms);
  const monat = berlinMonatAusMs(ms);
  const zr = typeof zeitraum === "string" && zeitraum.trim() ? zeitraum.trim() : "monat";

  if (MONAT_RE.test(zr)) return { zeitraum: zr, monat: zr, von: zr, bis: zr, heute };
  if (zr === "heute") return { zeitraum: zr, monat, von: heute, bis: heute, heute };
  if (zr === "gestern") {
    const g = tagVerschieben(heute, -1);
    return { zeitraum: zr, monat: g.slice(0, 7), von: g, bis: g, heute };
  }
  if (zr === "7d" || zr === "7tage") {
    return { zeitraum: zr, monat, von: tagVerschieben(heute, -6), bis: heute, heute };
  }
  if (zr === "30d" || zr === "30tage") {
    return { zeitraum: zr, monat, von: tagVerschieben(heute, -29), bis: heute, heute };
  }
  if (zr === "vormonat") {
    const vm = vormonatAus(monat);
    return { zeitraum: zr, monat: vm, von: vm, bis: vm, heute };
  }
  if (zr === "quartal") {
    return { zeitraum: zr, monat, von: quartalsStart(monat), bis: heute, heute };
  }
  if (zr === "jahr") {
    return { zeitraum: zr, monat, von: `${heute.slice(0, 4)}-01-01`, bis: heute, heute };
  }
  if (zr === "alle") {
    return { zeitraum: zr, monat, von: null, bis: null, heute };
  }
  if (zr === "individuell" || zr === "benutzerdefiniert") {
    const v = typeof von === "string" && kalendertagEcht(von) ? von : null;
    const b = typeof bis === "string" && kalendertagEcht(bis) ? bis : null;
    return { zeitraum: zr, monat: (b || v || heute).slice(0, 7), von: v, bis: b, heute };
  }
  return { zeitraum: "monat", monat, von: monat, bis: monat, heute };
}

function noOpSperre(_raum, fn) {
  return Promise.resolve().then(() => fn());
}

function speicherBauen(store, unterSperre, jetzt) {
  return erzeugeVerbrauchSpeicher({
    store,
    unterSperre: typeof unterSperre === "function" ? unterSperre : noOpSperre,
    jetzt: typeof jetzt === "function" ? jetzt : () => Date.now(),
  });
}

/**
 * Entfernt alle Beschäftigten-, Plan- und Klarnamensfelder strikt vor jeder
 * Weiterverarbeitung (nur Vertrags-, Tarif- und Buchungsmetadaten bleiben).
 */
export function mandantMetadatenStrippen(m, raum = "", betriebIndex = null) {
  if (!istObjekt(m)) return null;
  const id = typeof m.id === "string" && m.id.trim() ? m.id.trim() : "";
  if (!id) return null;
  const hash = (typeof m.betriebHash === "string" && /^[0-9a-f]{16}$/.test(m.betriebHash))
    ? m.betriebHash
    : (typeof m.kiBetriebSchluessel === "string" && /^[0-9a-f]{16}$/.test(m.kiBetriebSchluessel)
      ? m.kiBetriebSchluessel
      : betriebHashFuer(raum ? `${raum}:${id}` : id));

  const idxEff = Number.isInteger(betriebIndex) && betriebIndex >= 0
    ? betriebIndex
    : (Number.isInteger(m.betriebIndex) && m.betriebIndex >= 0 ? m.betriebIndex : null);

  const aus = {
    id,
    raum: typeof raum === "string" ? raum : "",
    betriebHash: hash,
    ...(idxEff !== null ? { betriebIndex: idxEff } : {}),
  };
  const erlaubteFelder = [
    "seit",
    "kundennummer",
    "kundeId",
    "preisversion",
    "preisgestaltung",
    "tarif",
    "vertrag",
    "vertragsStatus",
    "intelligence",
    "gebucht",
    "gesperrt",
    "intelligenceGesperrt",
    "istTest",
    "testbetrieb",
    "istDemo",
    "demobetrieb",
    "istPilot",
    "pilotbetrieb",
    "istEntwicklung",
    "entwicklungsbetrieb",
    "kategorie",
    "mandantTyp",
    "typ",
    "kostenpflichtig",
    "istNeukunde",
    "demo",
    "test",
    "pilot",
    "grosskundeId",
    "konzernId",
    "kundenGruppeId",
    "gekuendigtZum",
    "kiBetriebSchluessel",
    "gleichzeitigeNutzer",
    "aktiveNutzer",
    "status",
    "tarifHistorie",
    "vertragHistorie",
  ];
  for (const k of erlaubteFelder) {
    if (Object.hasOwn(m, k) && m[k] !== undefined) aus[k] = m[k];
  }
  return aus;
}

async function hauptStoreOptional(hauptStore) {
  if (hauptStore) return hauptStore;
  try {
    return getStore({ name: "centric", consistency: "strong" });
  } catch {
    return null;
  }
}

async function mandantenUndRechnungenLaden({ kiStore, hauptStore, qaRaum = null }) {
  let mandanten = [];
  let rechnungen = [];
  let zaehlerStand = null;
  let grosskunden = [];
  let lesefehlerRaeume = 0;
  let zaehlerStandFehler = false;
  let rechnungenFehler = false;

  if (!qaRaum && kiStore && typeof kiStore.get === "function") {
    try {
      const z = await kiStore.get(KI_ZAEHLER_ROLL_KEY, { type: "json" });
      if (istObjekt(z)) zaehlerStand = z;
    } catch { zaehlerStandFehler = true; }
  }

  const hStore = await hauptStoreOptional(hauptStore);
  if (hStore) {
    if (qaRaum) {
      try {
        const gelesen = await bestandKernLesenStreng(hStore, qaRaum);
        const listeM = gelesen && gelesen.bestand && Array.isArray(gelesen.bestand.mandanten)
          ? gelesen.bestand.mandanten
          : [];
        for (let idx = 0; idx < listeM.length; idx += 1) {
          const bereinigt = mandantMetadatenStrippen(listeM[idx], qaRaum, idx);
          if (bereinigt) mandanten.push(bereinigt);
        }
      } catch {
        return { mandanten: [], rechnungen: [], zaehlerStand: null, grosskunden: [], lesefehlerRaeume: 1, zaehlerStandFehler, rechnungenFehler };
      }
      const allowedIds = new Set(mandanten.map((m) => m.id));
      try {
        const abr = await hStore.get(ABRECHNUNG_ZUSTAND_KEY, { type: "json" });
        if (istObjekt(abr) && Array.isArray(abr.rechnungen)) {
          rechnungen = abr.rechnungen.filter((r) => istObjekt(r) && allowedIds.has(String(r.mandantId || "")) && eintragPasstZuRaum(r, qaRaum, String(r.mandantId), false));
        }
      } catch { rechnungenFehler = true; }
      return { mandanten, rechnungen, zaehlerStand, grosskunden, lesefehlerRaeume, zaehlerStandFehler, rechnungenFehler };
    }

    if (typeof hStore.list === "function") {
      try {
        const liste = await hStore.list({ prefix: "kern:" });
        const blobs = (liste && Array.isArray(liste.blobs)) ? liste.blobs : [];
        for (const b of blobs) {
          if (!b || typeof b.key !== "string" || !b.key.startsWith("kern:")) continue;
          const raum = b.key.slice("kern:".length);
          try {
            const gelesen = await bestandKernLesenStreng(hStore, raum);
            const listeM = gelesen && gelesen.bestand && Array.isArray(gelesen.bestand.mandanten)
              ? gelesen.bestand.mandanten
              : [];
            for (let idx = 0; idx < listeM.length; idx += 1) {
              const bereinigt = mandantMetadatenStrippen(listeM[idx], raum, idx);
              if (bereinigt) mandanten.push(bereinigt);
            }
          } catch {
            lesefehlerRaeume += 1;
          }
        }
      } catch { lesefehlerRaeume += 1; }

      try {
        const abr = await hStore.get(ABRECHNUNG_ZUSTAND_KEY, { type: "json" });
        if (istObjekt(abr) && Array.isArray(abr.rechnungen)) rechnungen = abr.rechnungen;
      } catch { rechnungenFehler = true; }
    }
  }

  return { mandanten, rechnungen, zaehlerStand, grosskunden, lesefehlerRaeume, zaehlerStandFehler, rechnungenFehler };
}

async function raumBindungAufloesen({ hauptStore, qaRaum = null, mandantId = null }) {
  const hStore = await hauptStoreOptional(hauptStore);
  if (!hStore) {
    if (qaRaum) {
      return {
        qaRaum,
        allowedMandantIds: new Set(),
        allowedHashes: new Set(),
        hashesFuerMandant: new Map(),
        eindeutigeMandanten: new Set(),
        erzwingen: true,
      };
    }
    return null;
  }

  if (qaRaum) {
    const allowedMandantIds = new Set();
    const allowedHashes = new Set();
    const hashesFuerMandant = new Map();
    const fremdeMandanten = new Set();
    let alleRaeumeLesbar = true;

    try {
      const gelesen = await bestandKernLesenStreng(hStore, qaRaum);
      const listeM = gelesen && gelesen.bestand && Array.isArray(gelesen.bestand.mandanten)
        ? gelesen.bestand.mandanten
        : [];
      for (let idx = 0; idx < listeM.length; idx += 1) {
        const m = mandantMetadatenStrippen(listeM[idx], qaRaum, idx);
        if (!m) continue;
        allowedMandantIds.add(m.id);
        const aHash = auditBetriebKennungFuer(qaRaum, idx);
        const set = hashesFuerMandant.get(m.id) || new Set();
        set.add(m.betriebHash);
        allowedHashes.add(m.betriebHash);
        if (aHash) {
          set.add(aHash);
          allowedHashes.add(aHash);
        }
        hashesFuerMandant.set(m.id, set);
      }
    } catch {
      return {
        qaRaum,
        allowedMandantIds,
        allowedHashes,
        hashesFuerMandant,
        eindeutigeMandanten: new Set(),
        erzwingen: true,
      };
    }

    if (typeof hStore.list === "function") {
      try {
        const liste = await hStore.list({ prefix: "kern:" });
        const blobs = (liste && Array.isArray(liste.blobs)) ? liste.blobs : [];
        for (const b of blobs) {
          if (!b || typeof b.key !== "string" || !b.key.startsWith("kern:")) continue;
          const r = b.key.slice("kern:".length);
          if (r === qaRaum) continue;
          try {
            const g = await bestandKernLesenStreng(hStore, r);
            const lm = g && g.bestand && Array.isArray(g.bestand.mandanten) ? g.bestand.mandanten : [];
            for (const item of lm) {
              if (item && typeof item.id === "string" && item.id.trim()) fremdeMandanten.add(item.id.trim());
            }
          } catch {
            alleRaeumeLesbar = false;
          }
        }
      } catch {
        alleRaeumeLesbar = false;
      }
    } else {
      alleRaeumeLesbar = false;
    }

    const eindeutigeMandanten = new Set();
    if (alleRaeumeLesbar) {
      for (const mid of allowedMandantIds) {
        if (!fremdeMandanten.has(mid)) eindeutigeMandanten.add(mid);
      }
    }
    return {
      qaRaum,
      allowedMandantIds,
      allowedHashes,
      hashesFuerMandant,
      eindeutigeMandanten,
      erzwingen: true,
    };
  }

  // Regulärer Betrieb mit mandantId: wenn Mandant im Kernbestand existiert,
  // binden wir zusätzlich über (raum, mandantId) / betriebHash, damit kollidierende
  // IDs aus fremden Räumen nicht zusammengeführt werden. Verwaiste Mandanten (0 Räume)
  // bleiben für die bestehende Orphan-Diagnose weiter auslesbar.
  if (mandantId && typeof hStore.list === "function") {
    const hashesFuerMandant = new Map();
    const gefundeneRaeume = [];
    try {
      const liste = await hStore.list({ prefix: "kern:" });
      const blobs = (liste && Array.isArray(liste.blobs)) ? liste.blobs : [];
      for (const b of blobs) {
        if (!b || typeof b.key !== "string" || !b.key.startsWith("kern:")) continue;
        const r = b.key.slice("kern:".length);
        try {
          const g = await bestandKernLesenStreng(hStore, r);
          const lm = g && g.bestand && Array.isArray(g.bestand.mandanten) ? g.bestand.mandanten : [];
          for (let idx = 0; idx < lm.length; idx += 1) {
            const m = mandantMetadatenStrippen(lm[idx], r, idx);
            if (!m) continue;
            if (m.id === mandantId || m.betriebHash === mandantId || auditBetriebKennungFuer(r, idx) === mandantId) {
              gefundeneRaeume.push(r);
              const set = hashesFuerMandant.get(m.id) || new Set();
              set.add(m.betriebHash);
              const aHash = auditBetriebKennungFuer(r, idx);
              if (aHash) set.add(aHash);
              hashesFuerMandant.set(m.id, set);
            }
          }
        } catch { /* unlesbarer Raum */ }
      }
    } catch { /* optional */ }
    if (gefundeneRaeume.length > 0) {
      const alleHashes = new Set();
      for (const s of hashesFuerMandant.values()) {
        for (const h of s) alleHashes.add(h);
      }
      return {
        qaRaum: null,
        allowedMandantIds: new Set(hashesFuerMandant.keys()),
        allowedHashes: alleHashes,
        hashesFuerMandant,
        eindeutigeMandanten: gefundeneRaeume.length === 1 ? new Set(hashesFuerMandant.keys()) : new Set(),
        erzwingen: false,
      };
    }
  }
  return null;
}

function ereignisPasstBindung(ev, bindung, mandantId = null) {
  if (!bindung) return true;
  if (bindung.erzwingen) {
    if (mandantId) {
      const zielHashes = bindung.hashesFuerMandant.get(mandantId) || new Set();
      if (ev.betriebHash) return zielHashes.has(ev.betriebHash);
      return bindung.eindeutigeMandanten.has(mandantId) && ev.mandantId === mandantId;
    }
    if (ev.betriebHash) return bindung.allowedHashes.has(ev.betriebHash);
    return typeof ev.mandantId === "string" && bindung.eindeutigeMandanten.has(ev.mandantId);
  }
  if (mandantId) {
    const zielHashes = bindung.hashesFuerMandant.get(mandantId) || bindung.allowedHashes;
    if (ev.betriebHash) return zielHashes.has(ev.betriebHash) || ev.betriebHash === mandantId;
    return ev.mandantId === mandantId && bindung.eindeutigeMandanten.has(mandantId);
  }
  return true;
}

function rollupAusVerbrauchBauen(verbrauch, monat) {
  if (!istObjekt(verbrauch)) return null;
  const roh = verbrauch.nachBetrieb || verbrauch.betriebe;
  if (istObjekt(roh)) return { monat, betriebe: roh };
  const verboten = new Set(["__proto__", "constructor", "prototype"]);
  const betriebe = Object.create(null);
  if (istObjekt(verbrauch.nachBetriebHash)) {
    for (const [k, v] of Object.entries(verbrauch.nachBetriebHash)) {
      if (!verboten.has(k) && istObjekt(v)) betriebe[k] = v;
    }
  }
  if (istObjekt(verbrauch.nachMandant)) {
    for (const [k, v] of Object.entries(verbrauch.nachMandant)) {
      if (!verboten.has(k) && istObjekt(v) && !Object.hasOwn(betriebe, k)) betriebe[k] = v;
    }
  }
  return Object.keys(betriebe).length > 0 ? { monat, betriebe } : null;
}

async function ereignisseFuerMonatLesenStreng(store, monat, mandantId = null, bindung = null) {
  if (!store || typeof store.list !== "function" || typeof store.get !== "function") {
    return { verfuegbar: false, ereignisse: [], lesefehlerAnzahl: 1 };
  }
  const praefix = monat && MONAT_RE.test(monat) ? `ki:kosten:ev:${monat}:` : "ki:kosten:ev:";
  let blobs = [];
  try {
    const res = await store.list({ prefix: praefix });
    blobs = res && Array.isArray(res.blobs) ? res.blobs : [];
  } catch {
    return { verfuegbar: false, ereignisse: [], lesefehlerAnzahl: 1 };
  }
  const eintraege = [];
  const gesehen = new Set();
  let lesefehlerAnzahl = 0;
  for (const b of blobs) {
    if (!b || typeof b.key !== "string") continue;
    try {
      const rohEv = await store.get(b.key, { type: "json" });
      const geprueft = aufrufEreignisPruefen(rohEv);
      if (!geprueft.ok) { lesefehlerAnzahl += 1; continue; }
      const ev = geprueft.ereignis;
      if (gesehen.has(ev.aufrufId)) continue;
      gesehen.add(ev.aufrufId);
      if (bindung) {
        if (!ereignisPasstBindung(ev, bindung, mandantId)) continue;
      } else if (mandantId && ev.mandantId !== mandantId && ev.betriebHash !== mandantId) {
        continue;
      }
      eintraege.push(ev);
    } catch { lesefehlerAnzahl += 1; }
  }
  return { verfuegbar: true, ereignisse: eintraege, lesefehlerAnzahl };
}

async function ereignisseFuerMonatLesen(store, monat, mandantId = null, bindung = null) {
  const res = await ereignisseFuerMonatLesenStreng(store, monat, mandantId, bindung);
  return res.ereignisse;
}

async function monitoringEreignisseLaden(store, ms, bindung = null) {
  if (!store || typeof store.list !== "function" || typeof store.get !== "function") {
    return { verfuegbar: false, ereignisse: [], lesefehlerAnzahl: 1 };
  }
  const aktuellerMonat = berlinMonatAusMs(ms);
  const monate = new Set([
    aktuellerMonat,
    berlinMonatAusMs(ms - 10 * 60_000),
    vormonatAus(aktuellerMonat),
  ]);
  const gesehen = new Set();
  const ereignisse = [];
  let lesefehlerAnzahl = 0;
  for (const monat of monate) {
    if (!MONAT_RE.test(monat)) continue;
    let blobs = [];
    try {
      const res = await store.list({ prefix: `ki:kosten:ev:${monat}:` });
      blobs = res && Array.isArray(res.blobs) ? res.blobs : [];
    } catch {
      return { verfuegbar: false, ereignisse: [], lesefehlerAnzahl: lesefehlerAnzahl + 1 };
    }
    for (const b of blobs) {
      if (!b || typeof b.key !== "string") continue;
      try {
        const rohEv = await store.get(b.key, { type: "json" });
        const geprueft = aufrufEreignisPruefen(rohEv);
        if (!geprueft.ok) { lesefehlerAnzahl += 1; continue; }
        const ev = geprueft.ereignis;
        if (gesehen.has(ev.aufrufId)) continue;
        gesehen.add(ev.aufrufId);
        if (bindung && !ereignisPasstBindung(ev, bindung, null)) continue;
        ereignisse.push(ev);
      } catch { lesefehlerAnzahl += 1; }
    }
  }
  return { verfuegbar: true, ereignisse, lesefehlerAnzahl };
}

function kostenMikroAusEreignis(ev) {
  return Number.isSafeInteger(ev?.kostenIstMikro) && ev.kostenIstMikro >= 0 ? ev.kostenIstMikro : null;
}

function mikroeuroTextZuEuro(text) {
  if (typeof text !== "string" || !text) return "";
  return text
    .replace(/(-?\d+)\s*Mikroeuro\b/gi, (_treffer, raw) => {
      const euro = Number(raw) / MIKRO_JE_EURO;
      if (!Number.isFinite(euro)) return _treffer;
      const stellen = euro !== 0 && Math.abs(euro) < 0.1 ? 4 : 2;
      return `${euro.toLocaleString("de-DE", { minimumFractionDigits: stellen, maximumFractionDigits: stellen })} €`;
    })
    .replace(/(-?\d+)\.(\d+)\s*%/g, (_treffer, ganz, bruch) => {
      const wert = Number(`${ganz}.${bruch}`);
      if (!Number.isFinite(wert)) return _treffer;
      return `${wert.toLocaleString("de-DE", { minimumFractionDigits: bruch.length, maximumFractionDigits: bruch.length })} %`;
    });
}

function eindeutigeMandanten(liste) {
  const s = new Set();
  for (const ev of liste) {
    if (typeof ev?.mandantId === "string" && ev.mandantId) s.add(ev.mandantId);
  }
  return [...s];
}

function berechneMonitoringKennzahlen(ereignisse, ms) {
  const heuteTag = berlinTagAusMs(ms);
  const aktuellerMonat = berlinMonatAusMs(ms);
  const fensterStartMs = ms - 10 * 60_000;

  let tagesKostenMikro = 0;
  let tagesUnbekannt = 0;
  let tagesAufrufe = 0;
  let fenster10MinMikro = 0;
  let fenster10MinUnbekannt = 0;
  let reserveVerbrauchtMikro = 0;
  let reserveUnbekannt = 0;
  let monatKostenMikro = 0;
  let monatUnbekannt = 0;
  let monatAufrufe = 0;
  let monatStufe23KostenMikro = 0;
  let monatWiederholungen = 0;
  let monatDuplikate = 0;
  const wiederholungsSchluessel = new Map();
  const vortageKosten = new Map();
  const vortageUnbekannt = new Map();
  const vortageAufrufe = new Map();
  const heuteEreignisse = [];
  const stufe23Ereignisse = [];
  const wiederholungsEreignisse = [];

  for (const ev of ereignisse) {
    const kmRaw = kostenMikroAusEreignis(ev);
    const istUnbekannt = kmRaw === null;
    const km = kmRaw ?? 0;
    const evMs = Date.parse(ev.zeitpunktIso);
    if (Number.isFinite(evMs) && evMs >= fensterStartMs && evMs <= ms) {
      if (istUnbekannt) fenster10MinUnbekannt += 1;
      else fenster10MinMikro += km;
    }
    if (ev.datumBerlin === heuteTag) {
      if (istUnbekannt) tagesUnbekannt += 1;
      else tagesKostenMikro += km;
      tagesAufrufe += 1;
      heuteEreignisse.push(ev);
    } else if (typeof ev.datumBerlin === "string" && ev.datumBerlin < heuteTag) {
      if (istUnbekannt) vortageUnbekannt.set(ev.datumBerlin, (vortageUnbekannt.get(ev.datumBerlin) || 0) + 1);
      else vortageKosten.set(ev.datumBerlin, (vortageKosten.get(ev.datumBerlin) || 0) + km);
      vortageAufrufe.set(ev.datumBerlin, (vortageAufrufe.get(ev.datumBerlin) || 0) + 1);
    }
    if (ev.abrechnungsMonat === aktuellerMonat) {
      if (istUnbekannt) monatUnbekannt += 1;
      else monatKostenMikro += km;
      monatAufrufe += 1;
      if (ev.kategorie === "entwicklung" || ev.kategorie === "test") {
        if (istUnbekannt) reserveUnbekannt += 1;
        else reserveVerbrauchtMikro += km;
      }
      if (ev.stufe === 2 || ev.stufe === 3) {
        monatStufe23KostenMikro += km;
        stufe23Ereignisse.push(ev);
      }
      const w = Number.isSafeInteger(ev.wiederholungen) && ev.wiederholungen > 0 ? ev.wiederholungen : 0;
      const istRetry = (Number.isSafeInteger(ev.versuchNr) && ev.versuchNr > 1) || w > 0;
      monatWiederholungen += w;
      if (Number.isSafeInteger(ev.versuchNr) && ev.versuchNr > 1) {
        monatDuplikate += 1;
      }
      if (istRetry) {
        const schluessel = `${ev.vorgangId}:${ev.funktionCode}`;
        wiederholungsSchluessel.set(schluessel, (wiederholungsSchluessel.get(schluessel) || 0) + 1);
        wiederholungsEreignisse.push(ev);
      }
    }
  }

  const basisKostenTage = vortageKosten.size;
  const basisAufrufeTage = vortageAufrufe.size;
  const basisKostenSumme = [...vortageKosten.values()].reduce((a, b) => a + b, 0);
  const basisAufrufeSumme = [...vortageAufrufe.values()].reduce((a, b) => a + b, 0);
  const maxProSchluessel = [...wiederholungsSchluessel.values()].reduce((a, b) => Math.max(a, b), 0);
  const heuteMandanten = eindeutigeMandanten(heuteEreignisse);
  const tagesKostenWert = tagesUnbekannt > 0 && tagesKostenMikro === 0 ? null : tagesKostenMikro;
  const fenster10MinWert = fenster10MinUnbekannt > 0 && fenster10MinMikro === 0 ? null : fenster10MinMikro;
  const reserveVerbrauchtWert = reserveUnbekannt > 0 && reserveVerbrauchtMikro === 0 ? null : reserveVerbrauchtMikro;
  const monatKostenWert = monatUnbekannt > 0 && monatKostenMikro === 0 ? null : monatKostenMikro;

  return {
    tagesKostenMikro: tagesKostenWert,
    fenster10MinMikro: fenster10MinWert,
    reserveVerbrauchtMikro: reserveVerbrauchtWert,
    monatKostenMikro: monatKostenWert,
    vortageUnbekanntTage: [...vortageUnbekannt.keys()].filter((tag) => !vortageKosten.has(tag)).length,
    kostenTrend: basisKostenTage >= 3 && basisKostenSumme > 0 && tagesKostenWert !== null
      ? {
        aktuellMikroEuro: tagesKostenWert,
        basisMittelMikroEuro: Math.round(basisKostenSumme / basisKostenTage),
        basisTage: basisKostenTage,
        betroffeneMandanten: heuteMandanten,
      }
      : null,
    aufrufeTrend: basisAufrufeTage >= 3 && basisAufrufeSumme > 0
      ? {
        aktuell: tagesAufrufe,
        basisMittel: Math.round(basisAufrufeSumme / basisAufrufeTage),
        basisTage: basisAufrufeTage,
        betroffeneMandanten: heuteMandanten,
      }
      : null,
    wiederholungen: monatAufrufe > 0
      ? {
        gesamtAufrufe: monatAufrufe,
        wiederholungen: monatWiederholungen,
        duplikate: monatDuplikate,
        maxProSchluessel,
        betroffeneMandanten: eindeutigeMandanten(wiederholungsEreignisse),
      }
      : null,
    modellwahl: monatAufrufe > 0 && monatKostenWert !== null && monatKostenWert > 0
      ? {
        gesamtKostenMikroEuro: monatKostenWert,
        stufe2Und3KostenMikroEuro: monatStufe23KostenMikro,
        aufrufe: monatAufrufe,
        betroffeneMandanten: eindeutigeMandanten(stufe23Ereignisse),
      }
      : null,
  };
}

function kundenRowZuUi(z) {
  const preisNettoEuro = mikroZuEuro(z.erwarteterNettoUmsatzMikro);
  const apiBudgetEuro = mikroZuEuro(z.apiBudgetMikro);
  const kostenUnbekanntAnzahl = Number.isInteger(z.kostenUnbekanntAnzahl) && z.kostenUnbekanntAnzahl > 0
    ? z.kostenUnbekanntAnzahl
    : 0;
  const kostenReserviertBeiUnbekanntMikro = Number.isInteger(z.kostenReserviertBeiUnbekanntMikro) && z.kostenReserviertBeiUnbekanntMikro > 0
    ? z.kostenReserviertBeiUnbekanntMikro
    : 0;
  const kostenUnvollstaendig = Boolean(z.kostenUnvollstaendig) || kostenUnbekanntAnzahl > 0;
  const kalkulierteKostenEuro = kostenUnvollstaendig && z.kostenIstMikro === 0
    ? null
    : mikroZuEuro(z.kostenIstMikro);
  const reserviertEuro = mikroZuEuro(z.kostenReserviertMikro);
  const budgetRestEuro = mikroZuEuro(z.budgetRestMikro);
  const deckungsbeitragEuro = kostenUnvollstaendig ? null : mikroZuEuro(z.deckungsbeitragMikro);
  const prognoseEuro = kostenUnvollstaendig ? null : mikroZuEuro(z.prognoseMonatsendeMikro);
  const trendWert = z.kostenEntwicklung?.vormonat?.richtung || z.kostenEntwicklung?.vortag?.richtung || "—";
  const addOns = [];
  if (z.zusatzpakete > 0) addOns.push(`${z.zusatzpakete}× Zusatzpaket`);
  if (z.nachbuchungEinheiten > 0) addOns.push(`${z.nachbuchungEinheiten}× Nachbuchung`);

  return {
    mandantId: z.mandantId,
    name: z.mandantId,
    kundennummer: z.kundenGruppeId || z.mandantId,
    betrieb: z.betriebHash ? `Betrieb ${z.betriebHash.slice(0, 8)}` : z.mandantId,
    vertrag: z.zuordnungStatus || "—",
    tarif: z.tarif || "—",
    tarifName: z.tarifName || z.tarif || "—",
    preisNettoEuro,
    addOns,
    creditsGebucht: z.creditsGebucht,
    creditsVerbraucht: z.creditsVerbraucht,
    creditsRest: z.creditsRest,
    creditsProzent: z.creditsAuslastungProzent,
    apiBudgetEuro,
    kalkulierteKostenEuro,
    kostenEuro: kalkulierteKostenEuro,
    kostenUnbekanntAnzahl,
    kostenReserviertBeiUnbekanntMikro,
    kostenUnvollstaendig,
    reserviertEuro,
    budgetRestEuro,
    budgetProzent: z.budgetAuslastungProzent,
    trend: trendWert,
    deckungsbeitragEuro,
    aufrufe: typeof z.aufrufe === "number" ? z.aufrufe : null,
    letzteNutzung: z.letzteNutzung || null,
    prognoseEuro,
    warnstatus: z.warnstatus || "ok",
    kategorie: z.kategorie || "kunde",
    betriebHash: z.betriebHash,
    istNeukunde: z.istNeukunde === true,
    margeProzent: (!kostenUnvollstaendig && typeof z.erwarteterNettoUmsatzMikro === "number" && z.erwarteterNettoUmsatzMikro > 0 && typeof z.deckungsbeitragMikro === "number")
      ? Math.round((z.deckungsbeitragMikro / z.erwarteterNettoUmsatzMikro) * 1000) / 10
      : null,
    erschoepfungEta: z.erschoepfungDatumBerlin || null,
    restNutzbarkeit: z.voraussichtlicheRestlaufzeitTage !== null && z.voraussichtlicheRestlaufzeitTage !== undefined
      ? `ca. ${z.voraussichtlicheRestlaufzeitTage} Tage`
      : null,
    raw: z,
  };
}

function sortierWert(row, feld) {
  switch (feld) {
    case "kosten":
    case "kalkulierteKostenEuro":
      return row.kalkulierteKostenEuro;
    case "umsatz":
    case "preisNettoEuro":
      return row.preisNettoEuro;
    case "deckungsbeitrag":
    case "marge":
    case "deckungsbeitragEuro":
      return row.deckungsbeitragEuro;
    case "credits":
    case "creditsVerbraucht":
      return row.creditsVerbraucht;
    case "creditsGebucht":
      return row.creditsGebucht;
    case "creditsRest":
      return row.creditsRest;
    case "creditsProzent":
      return row.creditsProzent;
    case "apiBudgetEuro":
      return row.apiBudgetEuro;
    case "reserviertEuro":
      return row.reserviertEuro;
    case "budgetRestEuro":
      return row.budgetRestEuro;
    case "auslastung":
    case "budgetProzent":
      return row.budgetProzent;
    case "aufrufe":
      return row.aufrufe;
    case "prognoseEuro":
      return row.prognoseEuro;
    case "warnstatus":
      return WARNSTATUS_RANG[String(row.warnstatus || "").toLowerCase()] ?? -1;
    case "mandantId":
    case "name":
      return String(row.mandantId || "");
    case "kundennummer":
      return String(row.kundennummer || "");
    case "betrieb":
      return String(row.betrieb || "");
    case "vertrag":
      return String(row.vertrag || "");
    case "tarif":
      return String(row.tarif || "");
    case "trend":
      return String(row.trend || "");
    case "letzteNutzung":
      return String(row.letzteNutzung || "");
    default:
      return row.kalkulierteKostenEuro;
  }
}

function summenAusEreignissen(ereignisse) {
  let aufrufe = 0;
  let erfolgreich = 0;
  let fehler = 0;
  let creditsVerbraucht = 0;
  let kostenIstMikro = 0;
  let kostenReserviertMikro = 0;
  let kostenUnbekanntAnzahl = 0;
  let kostenReserviertBeiUnbekanntMikro = 0;
  let latenzSumme = 0;
  let latenzAnzahl = 0;
  const nachFunktion = new Map();
  const nachModell = new Map();
  const nachTag = new Map();
  const nachMonat = new Map();
  const nachKategorie = new Map();
  const nachKategorieUnbekannt = new Map();
  const nachMandant = new Map();
  const nachBetriebHash = new Map();
  const nachStatus = new Map();
  let eingabeToken = 0;
  let ausgabeToken = 0;
  let cacheToken = 0;
  let thinkingToken = 0;
  let toolUseToken = 0;

  for (const ev of ereignisse) {
    if (!istObjekt(ev)) continue;
    aufrufe += 1;
    if (ev.status === "ok") erfolgreich += 1;
    else if (ev.status && ev.status !== "vor_transport" && ev.status !== "abgebrochen_vor_anbieter") fehler += 1;
    const statusRoh = typeof ev.status === "string" ? ev.status.trim().toLowerCase() : "";
    const statusKey = (statusRoh && statusRoh !== "__proto__" && statusRoh !== "constructor" && statusRoh !== "prototype" && /^[a-z0-9_-]{1,48}$/.test(statusRoh))
      ? statusRoh
      : "unbekannt";
    const stE = nachStatus.get(statusKey) || {
      status: statusKey,
      aufrufe: 0,
      creditsVerbraucht: 0,
      kostenIstMikro: 0,
      kostenUnbekanntAnzahl: 0,
    };
    stE.aufrufe += 1;
    stE.creditsVerbraucht += Number.isFinite(ev.creditsVerbraucht) ? ev.creditsVerbraucht : 0;
    const istKostenBekannt = Number.isFinite(ev.kostenIstMikro) || Number.isFinite(ev.kostenMikro);
    const km = Number.isFinite(ev.kostenIstMikro) ? ev.kostenIstMikro : (Number.isFinite(ev.kostenMikro) ? ev.kostenMikro : 0);
    stE.kostenIstMikro += km;
    if (!istKostenBekannt) stE.kostenUnbekanntAnzahl += 1;
    nachStatus.set(statusKey, stE);
    creditsVerbraucht += Number.isFinite(ev.creditsVerbraucht) ? ev.creditsVerbraucht : 0;
    const kr = Number.isFinite(ev.kostenReserviertMikro) ? ev.kostenReserviertMikro : 0;
    kostenIstMikro += km;
    kostenReserviertMikro += kr;
    if (!istKostenBekannt) {
      kostenUnbekanntAnzahl += 1;
      kostenReserviertBeiUnbekanntMikro += kr;
    }
    if (Number.isFinite(ev.antwortzeitMs) && ev.antwortzeitMs >= 0) {
      latenzSumme += ev.antwortzeitMs;
      latenzAnzahl += 1;
    }
    const tok = istObjekt(ev.tokens) ? ev.tokens : {};
    const evEin = Number.isFinite(tok.eingabeGesamt) ? tok.eingabeGesamt : (Number.isFinite(ev.eingabeToken) ? ev.eingabeToken : 0);
    const evAus = Number.isFinite(tok.ausgabeGesamt) ? tok.ausgabeGesamt : (Number.isFinite(ev.ausgabeToken) ? ev.ausgabeToken : 0);
    const evCache = Number.isFinite(tok.cache) ? tok.cache : (Number.isFinite(ev.cacheToken) ? ev.cacheToken : 0);
    const evThink = Number.isFinite(tok.thinking) ? tok.thinking : (Number.isFinite(ev.thinkingToken) ? ev.thinkingToken : 0);
    const evTool = Number.isFinite(tok.toolUse) ? tok.toolUse : 0;
    eingabeToken += evEin;
    ausgabeToken += evAus;
    cacheToken += evCache;
    thinkingToken += evThink;
    toolUseToken += evTool;

    const fk = ev.funktionCode || ev.funktionId || "unbekannt";
    const f = nachFunktion.get(fk) || { id: fk, funktion: ev.funktionTitel || fk, aufrufe: 0, credits: 0, kostenMikro: 0, kostenUnbekanntAnzahl: 0 };
    f.aufrufe += 1;
    f.credits += Number.isFinite(ev.creditsVerbraucht) ? ev.creditsVerbraucht : 0;
    f.kostenMikro += km;
    if (!istKostenBekannt) f.kostenUnbekanntAnzahl += 1;
    nachFunktion.set(fk, f);

    const mk = ev.modell || "unbekannt";
    const mod = nachModell.get(mk) || { modell: mk, aufrufe: 0, inputTokens: 0, outputTokens: 0, kostenMikro: 0, kostenUnbekanntAnzahl: 0 };
    mod.aufrufe += 1;
    mod.inputTokens += evEin;
    mod.outputTokens += evAus;
    mod.kostenMikro += km;
    if (!istKostenBekannt) mod.kostenUnbekanntAnzahl += 1;
    nachModell.set(mk, mod);

    const tag = ev.datumBerlin || (typeof ev.zeitpunktIso === "string" ? ev.zeitpunktIso.slice(0, 10) : null);
    if (tag) {
      const t = nachTag.get(tag) || { datum: tag, kostenMikro: 0, kostenUnbekanntAnzahl: 0, aufrufe: 0, credits: 0 };
      t.kostenMikro += km;
      if (!istKostenBekannt) t.kostenUnbekanntAnzahl += 1;
      t.aufrufe += 1;
      t.credits += Number.isFinite(ev.creditsVerbraucht) ? ev.creditsVerbraucht : 0;
      nachTag.set(tag, t);
    }

    const mon = ev.abrechnungsMonat || (tag ? tag.slice(0, 7) : null);
    if (mon) {
      const mo = nachMonat.get(mon) || { monat: mon, kostenMikro: 0, kostenUnbekanntAnzahl: 0, aufrufe: 0, credits: 0 };
      mo.kostenMikro += km;
      if (!istKostenBekannt) mo.kostenUnbekanntAnzahl += 1;
      mo.aufrufe += 1;
      mo.credits += Number.isFinite(ev.creditsVerbraucht) ? ev.creditsVerbraucht : 0;
      nachMonat.set(mon, mo);
    }

    const kat = ev.kategorie || "kunde";
    nachKategorie.set(kat, (nachKategorie.get(kat) || 0) + km);
    if (!istKostenBekannt) nachKategorieUnbekannt.set(kat, (nachKategorieUnbekannt.get(kat) || 0) + 1);

    const mid = ev.mandantId || ev.betriebHash || "unbekannt";
    const mE = nachMandant.get(mid) || {
      aufrufe: 0,
      letzteNutzung: null,
      creditsVerbraucht: 0,
      kostenIstMikro: 0,
      kostenReserviertMikro: 0,
      kostenUnbekanntAnzahl: 0,
      kostenReserviertBeiUnbekanntMikro: 0,
      kategorie: kat,
    };
    mE.aufrufe += 1;
    mE.creditsVerbraucht += Number.isFinite(ev.creditsVerbraucht) ? ev.creditsVerbraucht : 0;
    mE.kostenIstMikro += km;
    mE.kostenReserviertMikro += kr;
    if (!istKostenBekannt) {
      mE.kostenUnbekanntAnzahl += 1;
      mE.kostenReserviertBeiUnbekanntMikro += kr;
    }
    if (typeof ev.zeitpunktIso === "string" && (!mE.letzteNutzung || ev.zeitpunktIso > mE.letzteNutzung)) {
      mE.letzteNutzung = ev.zeitpunktIso;
    }
    nachMandant.set(mid, mE);

    if (typeof ev.betriebHash === "string" && ev.betriebHash) {
      const bE = nachBetriebHash.get(ev.betriebHash) || {
        aufrufe: 0,
        letzteNutzung: null,
        creditsVerbraucht: 0,
        kostenIstMikro: 0,
        kostenReserviertMikro: 0,
        kostenUnbekanntAnzahl: 0,
        kostenReserviertBeiUnbekanntMikro: 0,
      };
      bE.aufrufe += 1;
      bE.creditsVerbraucht += Number.isFinite(ev.creditsVerbraucht) ? ev.creditsVerbraucht : 0;
      bE.kostenIstMikro += km;
      bE.kostenReserviertMikro += kr;
      if (!istKostenBekannt) {
        bE.kostenUnbekanntAnzahl += 1;
        bE.kostenReserviertBeiUnbekanntMikro += kr;
      }
      if (typeof ev.zeitpunktIso === "string" && (!bE.letzteNutzung || ev.zeitpunktIso > bE.letzteNutzung)) {
        bE.letzteNutzung = ev.zeitpunktIso;
      }
      nachBetriebHash.set(ev.betriebHash, bE);
    }
  }

  return {
    aufrufe,
    erfolgreich,
    fehler,
    creditsVerbraucht,
    kostenIstMikro,
    kostenReserviertMikro,
    kostenUnbekanntAnzahl,
    kostenReserviertBeiUnbekanntMikro,
    durchschnittLatenzMs: latenzAnzahl > 0 ? Math.round(latenzSumme / latenzAnzahl) : null,
    tokens: { eingabeToken, ausgabeToken, cacheToken, thinkingToken, toolUseToken, gesamt: eingabeToken + ausgabeToken },
    nachFunktion: [...nachFunktion.values()],
    nachModell: [...nachModell.values()],
    nachTag: [...nachTag.values()].sort((a, b) => a.datum.localeCompare(b.datum)),
    nachMonat: [...nachMonat.values()].sort((a, b) => a.monat.localeCompare(b.monat)),
    nachKategorie: Object.fromEntries(nachKategorie.entries()),
    nachKategorieUnbekannt: Object.fromEntries(nachKategorieUnbekannt.entries()),
    nachStatus: Object.fromEntries([...nachStatus.entries()].sort((a, b) => a[0].localeCompare(b[0]))),
    nachMandant,
    nachBetriebHash,
  };
}

function datenWahrheitZuUi(dw, googleStand) {
  const b = (dw && dw.buckets) || {};
  const syncOk = Boolean(googleStand && googleStand.synchronisiert === true);
  const ts = (dw && dw.letzteAktualisierungIso) || null;
  const zrText = dw && dw.zeitraum
    ? `${dw.zeitraum.von || "—"} bis ${dw.zeitraum.bis || "—"}`
    : "—";

  const mapping = [
    ["A", "Interne KI-Aufrufprotokollierung", "CENTRIC Server-Ledger", false],
    ["B", "Intern kalkulierte API-Kosten", "CENTRIC Verbrauchsrechnung", false],
    ["C", "Reservierte, noch offene Kosten", "CENTRIC Gateway-Reservierung", false],
    ["D", "Von Google bestätigte Kosten", "Google Cloud Billing (CSV/JSON)", true],
    ["E", "Verrechnete Google-Gutschriften", "Google Cloud Billing (CSV/JSON)", true],
    ["F", "Zahlungswirksame Netto-Kosten (D + E)", "Abgeleitete Abgleichsrechnung", true],
    ["G", "Abgleichsdifferenz (CENTRIC vs. Google)", "Reconciliation-Engine", true],
  ];

  return mapping.map(([code, fallbackName, quelle, istGoogle]) => {
    const e = b[code] || {};
    const vorhanden = e.vorhanden === true;
    const statusLabel = istGoogle
      ? (syncOk && vorhanden ? "synchronisiert" : "Noch nicht synchronisiert")
      : (vorhanden ? "synchronisiert" : "keine Daten");
    const statusTone = istGoogle
      ? (syncOk && vorhanden ? (dw.abgleichStatus === "abweichung" ? "warn" : "ok") : "warn")
      : (vorhanden ? "ok" : "neutral");
    return {
      code,
      bezeichnung: e.bezeichnung || fallbackName,
      quelle,
      letzteSync: istGoogle ? (syncOk ? ts : null) : ts,
      zeitraum: zrText,
      statusLabel,
      statusTone,
      qualitaet: istGoogle ? (dw?.datenqualitaet || "unvollstaendig") : (vorhanden ? "verifiziert" : "offen"),
      fehlend: vorhanden ? "—" : (e.anzeige || (istGoogle ? "Export / Snapshot ausstehend" : "Noch keine Einträge im Zeitraum")),
      zeitzone: istGoogle ? "PST/PDT -> CET/CEST" : "Europe/Berlin (CET/CEST)",
      zeitzoneHinweis: istGoogle ? ZEITZONEN_HINWEIS : "Europe/Berlin (CET/CEST)",
    };
  });
}

function budgetSchutzAus(budgetStatus) {
  if (budgetStatus && istObjekt(budgetStatus.budgetSchutz)) return budgetStatus.budgetSchutz;
  return istObjekt(budgetStatus) ? budgetStatus : {};
}

function praxistestRegulaereGrenzenAus(budgetStatus) {
  const bs = budgetSchutzAus(budgetStatus);
  return {
    monatsBudgetMikro: euroZuMikro(bs.effektivesMonatsBudgetEuro),
    tagesBudgetMikro: euroZuMikro(bs.effektivesTagesBudgetEuro),
    fenster10MinMikro: euroZuMikro(bs.fensterBudgetEuro),
    projektObergrenzeMikro: euroZuMikro(bs.projektObergrenzeEuro),
  };
}

function praxistestWarnungenErzeugen(pt, standIso) {
  if (!istObjekt(pt)) return [];
  const effektiverStatus = typeof pt.effektiverStatus === "string" ? pt.effektiverStatus : pt.status;
  const istAktiv = pt.aktiv === true || effektiverStatus === "aktiv";
  const hardStopMikro = Number.isSafeInteger(pt.gesamtBudgetMikro) && pt.gesamtBudgetMikro > 0
    ? pt.gesamtBudgetMikro
    : PRAXISTEST_HARD_STOP_DEFAULT_MIKRO;
  const verbrauchtMikro = Number.isSafeInteger(pt.gesamtVerbrauchtMikro) && pt.gesamtVerbrauchtMikro >= 0
    ? pt.gesamtVerbrauchtMikro
    : null;
  const istHardStop = pt.hardStopErreicht === true
    || effektiverStatus === "hard_stop"
    || (verbrauchtMikro !== null && verbrauchtMikro >= hardStopMikro);
  if (!istAktiv && !istHardStop) return [];

  const anteilProzent = typeof pt.auslastungProzent === "number" && Number.isFinite(pt.auslastungProzent)
    ? pt.auslastungProzent
    : (verbrauchtMikro !== null && hardStopMikro > 0 ? (verbrauchtMikro / hardStopMikro) * 100 : null);
  const stufen = new Set();
  if (Array.isArray(pt.erreichteWarnstufen)) {
    for (const w of pt.erreichteWarnstufen) {
      if (typeof w === "number" && Number.isFinite(w)) stufen.add(w);
    }
  }
  const reserveFloorMikro = Number.isSafeInteger(pt.geschuetzterGesamtSockelMikro)
    && pt.geschuetzterGesamtSockelMikro >= 0
    ? pt.geschuetzterGesamtSockelMikro
    : (() => {
      const rest = Number.isSafeInteger(pt.konfig?.geschuetzteRestreserveMikro)
        && pt.konfig.geschuetzteRestreserveMikro >= 0
        ? pt.konfig.geschuetzteRestreserveMikro
        : null;
      const tech = Number.isSafeInteger(pt.konfig?.technischeKiPruefungBudgetMikro)
        && pt.konfig.technischeKiPruefungBudgetMikro >= 0
        ? pt.konfig.technischeKiPruefungBudgetMikro
        : (Number.isSafeInteger(pt.technischeKiPruefungBudgetMikro) && pt.technischeKiPruefungBudgetMikro >= 0
          ? pt.technischeKiPruefungBudgetMikro
          : 0);
      if (rest !== null) {
        const summe = rest + tech;
        return Number.isSafeInteger(summe) ? summe : PRAXISTEST_RESERVE_SCHUTZ_DEFAULT_MIKRO;
      }
      return PRAXISTEST_RESERVE_SCHUTZ_DEFAULT_MIKRO;
    })();
  const restPrepaidMikro = Number.isSafeInteger(pt.restPrepaidMikro) ? pt.restPrepaidMikro : null;
  const reserveErreicht = pt.hardStopGrund === "restreserve_erreicht"
    || (restPrepaidMikro !== null
      && ((verbrauchtMikro !== null && verbrauchtMikro > 0 && restPrepaidMikro <= reserveFloorMikro)
        || restPrepaidMikro < reserveFloorMikro));

  const aus = [];
  const gesehen = new Set();
  const hinzufuegen = (code, schweregrad, tone, titel, text, empfehlung) => {
    if (gesehen.has(code)) return;
    gesehen.add(code);
    aus.push({
      id: code,
      code,
      originalCode: code,
      schweregrad,
      tone,
      titel,
      text,
      empfehlung,
      zeitpunkt: standIso,
    });
  };
  const deckelEuroText = (hardStopMikro / MIKRO_JE_EURO).toLocaleString("de-DE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const reserveEuroText = (reserveFloorMikro / MIKRO_JE_EURO).toLocaleString("de-DE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  if (istHardStop) {
    const grundHinweis = typeof pt.hardStopGrund === "string" && pt.hardStopGrund
      ? ` (Grund: ${pt.hardStopGrund})`
      : "";
    hinzufuegen(
      "PRAXISTEST_HARD_STOP",
      "kritisch",
      "danger",
      `Praxistest-Hard-Stop erreicht (${deckelEuroText} €)`,
      `Das Praxistest-Gesamtlimit von ${deckelEuroText} € ist erreicht${grundHinweis}; weitere Praxistest-Aufrufe sind gesperrt.`,
      "Praxistest geordnet beenden und Verbrauch vor weiteren Aktionen prüfen.",
    );
  }
  if (stufen.has(90) || (anteilProzent !== null && anteilProzent >= 90)) {
    hinzufuegen(
      "PRAXISTEST_WARN_90",
      "kritisch",
      "danger",
      "Praxistest-Budget zu 90 % erreicht",
      `Mindestens 90 % des Praxistest-Gesamtlimits (${deckelEuroText} €) wurden verbraucht.`,
      "Nur noch gezielte Abschlussprüfungen durchführen.",
    );
  }
  if (stufen.has(75) || (anteilProzent !== null && anteilProzent >= 75)) {
    hinzufuegen(
      "PRAXISTEST_WARN_75",
      "warnung",
      "warn",
      "Praxistest-Budget zu 75 % erreicht",
      `Mindestens 75 % des Praxistest-Gesamtlimits (${deckelEuroText} €) wurden verbraucht.`,
      "Verbleibende Testläufe eng priorisieren.",
    );
  }
  if (stufen.has(50) || (anteilProzent !== null && anteilProzent >= 50)) {
    hinzufuegen(
      "PRAXISTEST_WARN_50",
      "hinweis",
      "info",
      "Praxistest-Budget zu 50 % erreicht",
      `Mindestens 50 % des Praxistest-Gesamtlimits (${deckelEuroText} €) wurden verbraucht.`,
      "Verbrauchstempo im Dashboard beobachten.",
    );
  }
  if (reserveErreicht) {
    hinzufuegen(
      "PRAXISTEST_RESERVE_SCHUTZ",
      "kritisch",
      "danger",
      `Praxistest-Reserve-Schutz aktiv (${reserveEuroText} €)`,
      `Das geschützte Restguthaben hat die Sicherheitsgrenze von ${reserveEuroText} € erreicht oder unterschritten.`,
      "Keine weiteren Praxistest-Ausgaben aus der Reserve auslösen.",
    );
  }
  return aus;
}

function budgetEbenenZuUi(bewertung, budgetStatus) {
  const ebenen = Array.isArray(bewertung?.ebenen) ? bewertung.ebenen : [];
  const bs = budgetSchutzAus(budgetStatus);
  // Zuordnung von budget-ueberwachung.mjs (1..8) auf die 8 UI-Karten L1..L8
  const karten = [
    ["L1", ebenen[3], "Globales Monatsbudget", bs.effektivesMonatsBudgetEuro ?? null],
    ["L2", ebenen[2], "Globales Tagesbudget", bs.effektivesTagesBudgetEuro ?? null],
    ["L3", ebenen[4], "10-Minuten-Schutzfenster", bs.fensterBudgetEuro ?? null],
    ["L4", ebenen[5], "Projekt-Obergrenze (Google)", bs.projektObergrenzeEuro ?? null],
    ["L5", ebenen[1], "Kunden-API-Budget (Monat)", null],
    ["L6", ebenen[7], "Entwicklungs- & Test-Reserve", null],
    ["L7", ebenen[0], "Kundencredits (gesamt)", null],
    ["L8", ebenen[6], "Prepaid- / Guthaben-Untergrenze", null],
  ];
  return karten.map(([id, e, name, fallbackLimit]) => {
    const istCredits = id === "L7";
    const skaliere = (val) => (typeof val === "number" && Number.isFinite(val) ? (istCredits ? val : mikroZuEuro(val)) : null);
    const verbraucht = e ? skaliere(e.verbraucht ?? e.verbrauchtMikroEuro) : null;
    const limit = e && typeof (e.limit ?? e.limitMikroEuro) === "number"
      ? skaliere(e.limit ?? e.limitMikroEuro)
      : fallbackLimit;
    const rest = e && typeof e.rest === "number"
      ? skaliere(e.rest)
      : ((verbraucht !== null && limit !== null) ? Math.round((limit - verbraucht) * 100) / 100 : null);
    const prozent = e && typeof e.auslastungProzent === "number"
      ? e.auslastungProzent
      : (verbraucht !== null && limit !== null && limit > 0 ? Math.round((verbraucht / limit) * 1000) / 10 : null);
    return {
      id,
      name,
      einheit: istCredits ? "credits" : "EUR",
      verbrauchtEuro: istCredits ? null : verbraucht,
      limitEuro: istCredits ? null : limit,
      restEuro: istCredits ? null : rest,
      verbrauchtCredits: istCredits ? verbraucht : null,
      limitCredits: istCredits ? limit : null,
      restCredits: istCredits ? rest : null,
      prozent,
      hinweis: e && !e.verfuegbar ? (e.hinweis || "Noch keine bestätigte Quelle im Zeitraum") : null,
    };
  });
}

function ereignisInZeitraum(ev, zr, kategorie = null) {
  if (kategorie && kategorie !== "alle" && ev.kategorie !== kategorie) return false;
  const tag = ev.datumBerlin || (typeof ev.zeitpunktIso === "string" ? ev.zeitpunktIso.slice(0, 10) : null);
  if (tag && zr.von && zr.von.length === 10 && tag < zr.von) return false;
  if (tag && zr.bis && zr.bis.length === 10 && tag > zr.bis) return false;
  const mon = ev.abrechnungsMonat || (tag ? tag.slice(0, 7) : null);
  if (mon && zr.von && zr.von.length === 7 && mon < zr.von) return false;
  if (mon && zr.bis && zr.bis.length === 7 && mon > zr.bis) return false;
  return true;
}

function warnstatusPasst(wert, filter) {
  const f = String(filter || "").trim().toLowerCase();
  if (!f || f === "alle") return true;
  const w = String(wert || "").trim().toLowerCase();
  if (w === f) return true;
  if (f === "ok" || f === "gruen") return w === "ok" || w === "gruen";
  if (f === "hinweis") return w === "hinweis" || w === "75" || w === "nicht_gebucht";
  if (f === "warnung" || f === "gelb") return w === "warnung" || w === "gelb" || w === "90";
  if (f === "kritisch" || f === "rot") return w === "kritisch" || w === "rot" || w === "100" || w === "negativ_db" || w === "ueberschritten";
  return false;
}

function erzeugeAdapter(standardOpts = {}) {
  const verbrauchSpeicher = {
    async verbrauchsUebersichtLesen({ store, zeitraum, von, bis, kategorie, jetzt, qaRaum = null, hauptStore = null }) {
      const ms = jetztMs(jetzt);
      const zr = zeitraumAufloesen(zeitraum, von, bis, ms);
      const sp = speicherBauen(store, standardOpts.unterSperre, () => ms);
      const filter = kategorie && kategorie !== "alle" ? { kategorie } : undefined;
      const auswertung = qaRaum ? { summen: null, historischeLuecken: [] } : await sp.zeitraumAuswerten({ von: zr.von, bis: zr.bis, filter });
      const bindung = qaRaum
        ? await raumBindungAufloesen({ hauptStore: hauptStore || standardOpts.hauptStore || null, qaRaum })
        : null;
      const evErgebnis = await ereignisseFuerMonatLesenStreng(
        store,
        zr.von && zr.bis && zr.von.slice(0, 7) === zr.bis.slice(0, 7) ? zr.von.slice(0, 7) : null,
        null,
        bindung,
      );
      const gefiltert = evErgebnis.ereignisse.filter((ev) => ereignisInZeitraum(ev, zr, kategorie));
      const detail = summenAusEreignissen(gefiltert);
      const datenVerfuegbar = evErgebnis.verfuegbar || Boolean(auswertung.summen);
      const aufrufeGesamt = qaRaum ? detail.aufrufe : Math.max(auswertung.summen?.aufrufe || 0, detail.aufrufe);
      const kostenIstMikro = qaRaum ? detail.kostenIstMikro : Math.max(auswertung.summen?.kostenIstMikro || 0, detail.kostenIstMikro);
      const kostenReserviertMikro = qaRaum ? detail.kostenReserviertMikro : Math.max(auswertung.summen?.kostenReserviertMikro || 0, detail.kostenReserviertMikro);
      const kostenUnbekanntAnzahl = qaRaum
        ? detail.kostenUnbekanntAnzahl
        : Math.max(auswertung.summen?.kostenUnbekanntAnzahl || 0, detail.kostenUnbekanntAnzahl);
      const kostenReserviertBeiUnbekanntMikro = qaRaum
        ? detail.kostenReserviertBeiUnbekanntMikro
        : Math.max(auswertung.summen?.kostenReserviertBeiUnbekanntMikro || 0, detail.kostenReserviertBeiUnbekanntMikro);
      const kostenUnvollstaendig = kostenUnbekanntAnzahl > 0 || !datenVerfuegbar || evErgebnis.lesefehlerAnzahl > 0;
      const creditsGesamt = qaRaum ? detail.creditsVerbraucht : Math.max(auswertung.summen?.creditsVerbraucht || 0, detail.creditsVerbraucht);
      const auswNachStatus = (!qaRaum && istObjekt(auswertung.nachStatus)) ? auswertung.nachStatus : null;
      const statusKeys = new Set([
        ...Object.keys(detail.nachStatus || {}),
        ...(auswNachStatus ? Object.keys(auswNachStatus) : []),
      ]);
      const nachStatus = {};
      for (const rohKey of [...statusKeys].sort((a, b) => a.localeCompare(b))) {
        if (!rohKey || rohKey === "__proto__" || rohKey === "constructor" || rohKey === "prototype" || !/^[a-z0-9_-]{1,48}$/.test(rohKey)) {
          continue;
        }
        const dE = Object.hasOwn(detail.nachStatus, rohKey) && istObjekt(detail.nachStatus[rohKey])
          ? detail.nachStatus[rohKey]
          : null;
        const aE = auswNachStatus && Object.hasOwn(auswNachStatus, rohKey) && istObjekt(auswNachStatus[rohKey])
          ? auswNachStatus[rohKey]
          : null;
        const zahl = (o, k) => (o && Number.isFinite(o[k]) && o[k] >= 0 ? o[k] : 0);
        // Kein Summieren beider Quellen (0 Doppelzählung bei gefaltetem Rollup + Rohereignissen).
        nachStatus[rohKey] = {
          status: rohKey,
          aufrufe: qaRaum ? zahl(dE, "aufrufe") : Math.max(zahl(aE, "aufrufe"), zahl(dE, "aufrufe")),
          creditsVerbraucht: qaRaum
            ? zahl(dE, "creditsVerbraucht")
            : Math.max(zahl(aE, "creditsVerbraucht"), zahl(dE, "creditsVerbraucht")),
          kostenIstMikro: qaRaum
            ? zahl(dE, "kostenIstMikro")
            : Math.max(zahl(aE, "kostenIstMikro"), zahl(dE, "kostenIstMikro")),
          kostenUnbekanntAnzahl: qaRaum
            ? zahl(dE, "kostenUnbekanntAnzahl")
            : Math.max(zahl(aE, "kostenUnbekanntAnzahl"), zahl(dE, "kostenUnbekanntAnzahl")),
        };
      }

      return {
        monat: zr.monat,
        zeitraum: zr,
        aufrufeGesamt,
        erfolgreicheAufrufe: detail.erfolgreich,
        fehlgeschlageneAufrufe: detail.fehler,
        creditsGesamt,
        kostenIstMikro,
        kostenReserviertMikro,
        kostenUnbekanntAnzahl,
        kostenReserviertBeiUnbekanntMikro,
        kostenUnvollstaendig,
        kostenGesamtEuro: (!datenVerfuegbar || (kostenUnvollstaendig && kostenIstMikro === 0)) ? null : mikroZuEuro(kostenIstMikro),
        datenVerfuegbar,
        lesefehlerAnzahl: evErgebnis.lesefehlerAnzahl,
        durchschnittLatenzMs: detail.durchschnittLatenzMs,
        tokens: detail.tokens,
        nachMonat: detail.nachMonat,
        nachTag: detail.nachTag,
        nachFunktion: detail.nachFunktion,
        nachModell: detail.nachModell,
        nachKategorie: detail.nachKategorie,
        nachKategorieUnbekannt: detail.nachKategorieUnbekannt,
        nachStatus,
        nachMandant: Object.fromEntries(detail.nachMandant.entries()),
        nachBetriebHash: Object.fromEntries(detail.nachBetriebHash.entries()),
        historischeLuecken: auswertung.historischeLuecken || [],
      };
    },

    async verbrauchsEintraegeFuerMandant({ store, mandantId, zeitraum, von, bis, jetzt, qaRaum = null, hauptStore = null }) {
      const ms = jetztMs(jetzt);
      const zr = zeitraumAufloesen(zeitraum, von, bis, ms);
      const mon = zr.von && zr.bis && zr.von.slice(0, 7) === zr.bis.slice(0, 7) ? zr.von.slice(0, 7) : null;
      const bindung = await raumBindungAufloesen({
        hauptStore: hauptStore || standardOpts.hauptStore || null,
        qaRaum,
        mandantId,
      });
      const roh = (await ereignisseFuerMonatLesen(store, mon, mandantId, bindung)).filter((ev) => ereignisInZeitraum(ev, zr));
      const summen = summenAusEreignissen(roh);
      return {
        mandantId,
        monat: zr.monat,
        zeitraum: zr,
        aufrufe: summen.aufrufe,
        erfolgreich: summen.erfolgreich,
        fehlgeschlageneAufrufe: summen.fehler,
        ungeklaerteAufrufe: roh.filter((e) => e.status === "unklar" || e.abgleichStatus === "abweichung").length,
        creditsVerbraucht: summen.creditsVerbraucht,
        kostenIstMikro: summen.kostenIstMikro,
        kostenUnbekanntAnzahl: summen.kostenUnbekanntAnzahl,
        kostenReserviertBeiUnbekanntMikro: summen.kostenReserviertBeiUnbekanntMikro,
        kostenUnvollstaendig: summen.kostenUnbekanntAnzahl > 0,
        kostenEuro: summen.kostenUnbekanntAnzahl > 0 && summen.kostenIstMikro === 0 ? null : mikroZuEuro(summen.kostenIstMikro),
        letzteNutzung: summen.nachMandant.get(mandantId)?.letzteNutzung
          || roh.reduce((max, ev) => (typeof ev.zeitpunktIso === "string" && (!max || ev.zeitpunktIso > max) ? ev.zeitpunktIso : max), null),
        nachBetriebHash: Object.fromEntries(summen.nachBetriebHash.entries()),
        nachTag: summen.nachTag,
        nachMonat: summen.nachMonat,
        nachFunktion: summen.nachFunktion,
        nachModell: summen.nachModell,
      };
    },

    async verbrauchsExportLesen({ store, zeitraum, von, bis, kategorie = null, jetzt, qaRaum = null, hauptStore = null }) {
      const ms = jetztMs(jetzt);
      const zr = zeitraumAufloesen(zeitraum, von, bis, ms);
      const mon = zr.von && zr.bis && zr.von.slice(0, 7) === zr.bis.slice(0, 7) ? zr.von.slice(0, 7) : null;
      const bindung = qaRaum
        ? await raumBindungAufloesen({ hauptStore: hauptStore || standardOpts.hauptStore || null, qaRaum })
        : null;
      const roh = (await ereignisseFuerMonatLesen(store, mon, null, bindung)).filter((ev) => ereignisInZeitraum(ev, zr, kategorie));
      const zeilen = roh.map((ev) => {
        const tok = istObjekt(ev.tokens) ? ev.tokens : {};
        return {
          aufrufId: ev.aufrufId || "",
          mandantId: ev.mandantId || "",
          betriebHash: ev.betriebHash || "",
          kategorie: ev.kategorie || "kunde",
          tarifId: ev.tarifId || "",
          funktionCode: ev.funktionCode || "",
          modell: ev.modell || "",
          datumBerlin: ev.datumBerlin || "",
          status: ev.status || "",
          eingabeToken: tok.eingabeGesamt ?? ev.eingabeToken ?? 0,
          ausgabeToken: tok.ausgabeGesamt ?? ev.ausgabeToken ?? 0,
          cacheToken: tok.cache ?? ev.cacheToken ?? 0,
          thinkingToken: tok.thinking ?? ev.thinkingToken ?? 0,
          creditsVerbraucht: ev.creditsVerbraucht ?? 0,
          kostenEuro: ev.kostenIstMikro === null || ev.kostenIstMikro === undefined || !Number.isFinite(ev.kostenIstMikro)
            ? null
            : mikroZuEuro(ev.kostenIstMikro),
          abgleichStatus: ev.abgleichStatus || "offen",
        };
      });
      return {
        dateiname: `centric-ki-kosten-${zr.monat}.csv`,
        zeitraum: zr,
        spalten: [
          "aufrufId", "mandantId", "betriebHash", "kategorie", "tarifId",
          "funktionCode", "modell", "datumBerlin", "status", "eingabeToken",
          "ausgabeToken", "cacheToken", "thinkingToken", "creditsVerbraucht",
          "kostenEuro", "abgleichStatus",
        ],
        zeilen,
      };
    },
  };

  const kundenZuordnung = {
    async kundenKostenListe({ store, verbrauch, zeitraum, von = null, bis = null, kategorie = null, suche = "", tarif = "", warnstatus = "", sort = "kosten", richtung = "desc", jetzt, hauptStore = null, qaRaum = null }) {
      const ms = jetztMs(jetzt);
      const zr = zeitraumAufloesen(zeitraum, von, bis, ms);
      const { mandanten, rechnungen, zaehlerStand, grosskunden } = await mandantenUndRechnungenLaden({
        kiStore: store,
        hauptStore: hauptStore || standardOpts.hauptStore || null,
        qaRaum,
      });

      const zuordnung = zuordnungErstellen({
        monat: zr.monat,
        heuteTagBerlin: zr.heute,
        jetztMs: ms,
        mandanten,
        grosskunden,
        zaehlerStand,
        kostenRollup: rollupAusVerbrauchBauen(verbrauch, zr.monat),
        rechnungen,
      });

      const aufrufeJeMandant = verbrauch?.nachMandant || {};
      const aufrufeJeBetriebHash = verbrauch?.nachBetriebHash || {};
      const auditHashJeMandant = new Map();
      const mandantAnzahl = new Map();
      const bekannte = new Set();
      for (const m of mandanten) {
        if (!istObjekt(m)) continue;
        if (m.id) mandantAnzahl.set(m.id, (mandantAnzahl.get(m.id) || 0) + 1);
        const aHash = Number.isInteger(m.betriebIndex) && m.betriebIndex >= 0
          ? auditBetriebKennungFuer(m.raum, m.betriebIndex)
          : null;
        if (aHash) {
          auditHashJeMandant.set(`${m.raum || ""}\u0001${m.id}`, aHash);
          if (!m.raum && !auditHashJeMandant.has(m.id)) auditHashJeMandant.set(m.id, aHash);
          bekannte.add(aHash);
        }
      }
      let kunden = zuordnung.betriebe.map((z) => {
        const eindeutig = mandantAnzahl.get(z.mandantId) === 1;
        const auditHash = z.raum
          ? (auditHashJeMandant.get(`${z.raum}\u0001${z.mandantId}`) || null)
          : (eindeutig ? (auditHashJeMandant.get(z.mandantId) || null) : null);
        bekannte.add(z.mandantId);
        bekannte.add(z.betriebHash);
        if (auditHash) bekannte.add(auditHash);
        const extra = (auditHash ? aufrufeJeBetriebHash[auditHash] : null)
          || aufrufeJeBetriebHash[z.betriebHash]
          || (auditHash ? aufrufeJeMandant[auditHash] : null)
          || (eindeutig ? aufrufeJeMandant[z.mandantId] : null)
          || aufrufeJeMandant[z.betriebHash]
          || null;
        return kundenRowZuUi({
          ...z,
          aufrufe: extra ? extra.aufrufe : 0,
          letzteNutzung: extra ? extra.letzteNutzung : null,
        });
      });

      // Auch Ledger-Einträge ohne passenden Mandanten-Stamm transparent ausweisen (nicht im QA-Raum!)
      if (!qaRaum) for (const [mid, extra] of Object.entries(aufrufeJeMandant)) {
        if (bekannte.has(mid)) continue;
        const extraUnbekannt = Number.isInteger(extra.kostenUnbekanntAnzahl) && extra.kostenUnbekanntAnzahl > 0
          ? extra.kostenUnbekanntAnzahl
          : 0;
        const extraReserviertUnbekannt = Number.isInteger(extra.kostenReserviertBeiUnbekanntMikro) && extra.kostenReserviertBeiUnbekanntMikro > 0
          ? extra.kostenReserviertBeiUnbekanntMikro
          : 0;
        const extraUnvollstaendig = extraUnbekannt > 0;
        const extraKostenMikro = Number.isFinite(extra.kostenIstMikro) ? extra.kostenIstMikro : 0;
        const extraKostenEuro = extraUnvollstaendig && extraKostenMikro === 0 ? null : mikroZuEuro(extraKostenMikro);
        kunden.push({
          mandantId: mid,
          name: mid,
          kundennummer: "—",
          betrieb: mid,
          vertrag: "unzugeordnet",
          tarif: "—",
          tarifName: "—",
          preisNettoEuro: null,
          addOns: [],
          creditsGebucht: null,
          creditsVerbraucht: extra.creditsVerbraucht ?? 0,
          creditsRest: null,
          creditsProzent: null,
          apiBudgetEuro: null,
          kalkulierteKostenEuro: extraKostenEuro,
          kostenEuro: extraKostenEuro,
          kostenUnbekanntAnzahl: extraUnbekannt,
          kostenReserviertBeiUnbekanntMikro: extraReserviertUnbekannt,
          kostenUnvollstaendig: extraUnvollstaendig,
          reserviertEuro: null,
          budgetRestEuro: null,
          budgetProzent: null,
          trend: "—",
          deckungsbeitragEuro: null,
          aufrufe: extra.aufrufe ?? 0,
          letzteNutzung: extra.letzteNutzung || null,
          prognoseEuro: null,
          warnstatus: "hinweis",
          kategorie: extra.kategorie || "kunde",
          betriebHash: mid,
          istNeukunde: false,
          margeProzent: null,
          erschoepfungEta: null,
          restNutzbarkeit: null,
        });
      }

      const sucheN = String(suche || "").trim().toLowerCase();
      if (sucheN) {
        kunden = kunden.filter((k) => [k.mandantId, k.name, k.kundennummer, k.betrieb, k.tarif]
          .some((f) => String(f || "").toLowerCase().includes(sucheN)));
      }
      if (tarif && tarif !== "alle") {
        kunden = kunden.filter((k) => String(k.tarif || "").toLowerCase() === tarif.toLowerCase());
      }
      if (warnstatus && warnstatus !== "alle") {
        kunden = kunden.filter((k) => warnstatusPasst(k.warnstatus, warnstatus));
      }
      const katN = String(kategorie || "").trim().toLowerCase();
      if (katN && katN !== "alle") {
        kunden = kunden.filter((k) => String(k.kategorie || "").toLowerCase() === katN);
      }

      const faktor = richtung === "asc" ? 1 : -1;
      kunden.sort((a, b) => {
        const va = sortierWert(a, sort);
        const vb = sortierWert(b, sort);
        if (va === vb) return 0;
        if (va === null || va === undefined) return 1;
        if (vb === null || vb === undefined) return -1;
        if (typeof va === "number" && typeof vb === "number") return (va - vb) * faktor;
        return String(va).localeCompare(String(vb), "de") * faktor;
      });

      return {
        monat: zuordnung.monat,
        kunden: kunden.map(({ raw: _raw, ...rest }) => rest),
        gesamt: zuordnung.gesamt,
        gesamtAlle: zuordnung.gesamtAlle,
        kundengruppen: zuordnung.kundengruppen,
        historischeLuecken: zuordnung.historischeLuecken,
      };
    },

    async kundenKostenDetail({ store, mandantId, verbrauch, zeitraum, von, bis, jetzt, hauptStore = null, qaRaum = null }) {
      const ms = jetztMs(jetzt);
      const zr = zeitraumAufloesen(zeitraum, von, bis, ms);
      const nachBetriebHash = istObjekt(verbrauch?.nachBetriebHash) ? verbrauch.nachBetriebHash : {};
      const hatBetriebHash = Object.keys(nachBetriebHash).length > 0;
      const letzteNutzung = verbrauch?.letzteNutzung
        ?? Object.values(nachBetriebHash).reduce(
          (max, e) => (istObjekt(e) && typeof e.letzteNutzung === "string" && (!max || e.letzteNutzung > max) ? e.letzteNutzung : max),
          null,
        );
      const detUnbekannt = Number.isInteger(verbrauch?.kostenUnbekanntAnzahl) && verbrauch.kostenUnbekanntAnzahl > 0
        ? verbrauch.kostenUnbekanntAnzahl
        : 0;
      const detReserviertUnbekannt = Number.isInteger(verbrauch?.kostenReserviertBeiUnbekanntMikro) && verbrauch.kostenReserviertBeiUnbekanntMikro > 0
        ? verbrauch.kostenReserviertBeiUnbekanntMikro
        : 0;
      const detUnvollstaendig = Boolean(verbrauch?.kostenUnvollstaendig) || detUnbekannt > 0;
      const detKostenMikro = Number.isFinite(verbrauch?.kostenIstMikro) ? verbrauch.kostenIstMikro : 0;
      const detKostenEuro = detUnvollstaendig && detKostenMikro === 0 ? null : mikroZuEuro(detKostenMikro);
      const liste = await kundenZuordnung.kundenKostenListe({
        store,
        verbrauch: {
          nachMandant: hatBetriebHash
            ? {}
            : {
              [mandantId]: {
                aufrufe: verbrauch?.aufrufe || 0,
                creditsVerbraucht: verbrauch?.creditsVerbraucht || 0,
                kostenIstMikro: detKostenMikro,
                kostenUnbekanntAnzahl: detUnbekannt,
                kostenReserviertBeiUnbekanntMikro: detReserviertUnbekannt,
                letzteNutzung,
              },
            },
          nachBetriebHash,
        },
        zeitraum: zr.monat,
        jetzt: () => ms,
        hauptStore,
        qaRaum,
      });
      const treffer = liste.kunden.filter((k) => k.mandantId === mandantId || k.betriebHash === mandantId);
      const kunde = treffer.find((k) => (k.aufrufe || 0) > 0) || treffer[0] || null;
      if (qaRaum && !kunde) return null;
      if (!kunde && (!verbrauch || !verbrauch.aufrufe)) return null;

      const kostenEuroAusEimer = (eimer) => (
        eimer && eimer.kostenUnbekanntAnzahl > 0 && eimer.kostenMikro === 0 ? null : mikroZuEuro(eimer?.kostenMikro)
      );
      const taeglich = (verbrauch?.nachTag || []).map((t) => ({
        datum: t.datum,
        label: t.datum.slice(5),
        kostenEuro: kostenEuroAusEimer(t),
        aufrufe: t.aufrufe,
      }));
      const monatlich = (verbrauch?.nachMonat || []).map((m) => ({
        monat: m.monat,
        label: m.monat,
        kostenEuro: kostenEuroAusEimer(m),
        aufrufe: m.aufrufe,
      }));
      const funktionen = (verbrauch?.nachFunktion || []).map((f) => ({
        id: f.id,
        funktion: f.funktion,
        aufrufe: f.aufrufe,
        credits: f.credits,
        kostenEuro: kostenEuroAusEimer(f),
      }));
      const modelle = (verbrauch?.nachModell || []).map((m) => ({
        modell: m.modell,
        aufrufe: m.aufrufe,
        inputTokens: m.inputTokens,
        outputTokens: m.outputTokens,
        kostenEuro: kostenEuroAusEimer(m),
      }));

      return {
        kunde: kunde || {
          mandantId,
          name: mandantId,
          tarif: "—",
          warnstatus: "hinweis",
          aufrufe: verbrauch?.aufrufe ?? 0,
          creditsVerbraucht: verbrauch?.creditsVerbraucht ?? 0,
          kalkulierteKostenEuro: detKostenEuro,
          kostenEuro: detKostenEuro,
          kostenUnbekanntAnzahl: detUnbekannt,
          kostenReserviertBeiUnbekanntMikro: detReserviertUnbekannt,
          kostenUnvollstaendig: detUnvollstaendig,
          letzteNutzung: letzteNutzung || null,
        },
        vertragHistorie: [],
        addOnsListe: (kunde?.addOns || []).map((name, idx) => ({ id: `addon-${idx}`, name, credits: null, preisNettoEuro: null })),
        kostenVerlaufTaeglich: taeglich,
        kostenVerlaufMonatlich: monatlich,
        nachFunktion: funktionen,
        nachModell: modelle,
        prognose: {
          monatsendEuro: kunde?.prognoseEuro ?? null,
          deckungsbeitragEuro: kunde?.deckungsbeitragEuro ?? null,
          margeProzent: kunde?.margeProzent ?? null,
        },
        deckungsbeitragEuro: kunde?.deckungsbeitragEuro ?? null,
        margeProzent: kunde?.margeProzent ?? null,
        restNutzbarkeit: kunde?.restNutzbarkeit ?? null,
        erschoepfungEta: kunde?.erschoepfungEta ?? null,
        fehlgeschlageneAufrufe: verbrauch?.fehlgeschlageneAufrufe ?? 0,
        ungeklaerteAufrufe: verbrauch?.ungeklaerteAufrufe ?? 0,
        nachBetriebHash,
        letzteNutzung: kunde?.letzteNutzung ?? letzteNutzung ?? null,
      };
    },
  };

  function p1WarnungAusAnalyse(analyse) {
    const p1Anzahl = analyse && analyse.ok ? analyse.zusammenfassung.anzahlP1Befunde : 0;
    if (!(p1Anzahl > 0)) return null;
    return {
      code: "CREDIT_ERREICHBARKEIT_P1",
      prioritaet: "P1",
      schweregrad: "P1",
      titel: `${p1Anzahl} Tarif-/Prompt-Szenarien mit Budget-Deckelung vor 100 % Credits`,
      text: `Im Schwerlast-Profil (Qualität/EU) erreichen betroffene Pakete (${analyse.zusammenfassung.p1BetroffenePakete.join(", ")}) ihre Credits nicht vollständig im internen API-Budget. Keine automatische Budget-/Preisänderung.`,
    };
  }

  const wirtschaftlichkeit = {
    async wirtschaftlichkeitBerechnen({ uebersicht, kunden, budgetStatus, guthaben = null, googleAbgleich = null, jetzt }) {
      const ms = jetztMs(jetzt);
      const analyse = analysiereWirtschaftlichkeit({});
      const liste = Array.isArray(kunden?.kunden) ? kunden.kunden : (Array.isArray(kunden) ? kunden : []);
      const aktiveKunden = liste.filter((k) => k.kategorie === "kunde" && k.tarif && k.tarif !== "—");
      const tv = { intelligence: 0, plus: 0, max: 0 };
      for (const k of aktiveKunden) {
        if (k.tarif === "intelligence" || k.tarif === "plus" || k.tarif === "max") tv[k.tarif] += 1;
      }
      const erwarteterMonatsumsatzNettoEuro = kunden?.gesamt
        ? mikroZuEuro(kunden.gesamt.erwarteterNettoUmsatzMikro)
        : null;
      const fakturierterUmsatzNettoEuro = kunden?.gesamt && kunden.gesamt.fakturierterNettoUmsatzMikro !== null
        ? mikroZuEuro(kunden.gesamt.fakturierterNettoUmsatzMikro)
        : null;
      const kostenUnbekanntAnzahl = Number.isInteger(uebersicht?.kostenUnbekanntAnzahl) && uebersicht.kostenUnbekanntAnzahl > 0
        ? uebersicht.kostenUnbekanntAnzahl
        : 0;
      const kostenReserviertBeiUnbekanntMikro = Number.isInteger(uebersicht?.kostenReserviertBeiUnbekanntMikro) && uebersicht.kostenReserviertBeiUnbekanntMikro > 0
        ? uebersicht.kostenReserviertBeiUnbekanntMikro
        : 0;
      const kostenUnvollstaendig = Boolean(uebersicht?.kostenUnvollstaendig) || kostenUnbekanntAnzahl > 0;
      const hatNurUnbekannteKosten = kostenUnvollstaendig && (uebersicht?.kostenIstMikro ?? 0) === 0;
      const kalkulierteApiKostenEuro = hatNurUnbekannteKosten
        ? null
        : (typeof uebersicht?.kostenGesamtEuro === "number"
          ? uebersicht.kostenGesamtEuro
          : (typeof uebersicht?.kostenIstMikro === "number" ? mikroZuEuro(uebersicht.kostenIstMikro) : null));
      const aufrufe = uebersicht?.aufrufeGesamt ?? 0;
      const erfolgreich = uebersicht?.erfolgreicheAufrufe ?? 0;
      const fehler = uebersicht?.fehlgeschlageneAufrufe ?? 0;
      const fehlerquoteProzent = aufrufe > 0 ? Math.round((fehler / aufrufe) * 1000) / 10 : null;
      const kostenProAufrufEuro = !kostenUnvollstaendig && aufrufe > 0 && kalkulierteApiKostenEuro !== null
        ? Math.round((kalkulierteApiKostenEuro / aufrufe) * 1_000_000) / 1_000_000
        : null;
      const kostenProKundeEuro = !kostenUnvollstaendig && aktiveKunden.length > 0 && kalkulierteApiKostenEuro !== null
        ? Math.round((kalkulierteApiKostenEuro / aktiveKunden.length) * 100) / 100
        : null;
      const bs = budgetSchutzAus(budgetStatus);
      const monatsBudget = typeof bs.effektivesMonatsBudgetEuro === "number" && bs.effektivesMonatsBudgetEuro > 0
        ? bs.effektivesMonatsBudgetEuro
        : null;
      const globalBudgetRestEuro = !kostenUnvollstaendig && monatsBudget !== null && kalkulierteApiKostenEuro !== null
        ? Math.round((monatsBudget - kalkulierteApiKostenEuro) * 100) / 100
        : null;
      const deckungsbeitragEuro = !kostenUnvollstaendig && erwarteterMonatsumsatzNettoEuro !== null && kalkulierteApiKostenEuro !== null
        ? Math.round((erwarteterMonatsumsatzNettoEuro - kalkulierteApiKostenEuro) * 100) / 100
        : null;
      const apiKostenQuoteProzent = !kostenUnvollstaendig && erwarteterMonatsumsatzNettoEuro !== null && erwarteterMonatsumsatzNettoEuro > 0 && kalkulierteApiKostenEuro !== null
        ? Math.round((kalkulierteApiKostenEuro / erwarteterMonatsumsatzNettoEuro) * 1000) / 10
        : null;
      const creditsGebuchtGesamt = kunden?.gesamt ? kunden.gesamt.creditsGebucht : null;
      const creditsVerbrauchtGesamt = uebersicht?.creditsGesamt ?? 0;
      const creditsVerbleibend = creditsGebuchtGesamt !== null
        ? Math.max(0, creditsGebuchtGesamt - creditsVerbrauchtGesamt)
        : null;

      const googleSync = Boolean(googleAbgleich && googleAbgleich.googleSynchronisiert === true);
      const bestaetigteGoogleKostenEuro = googleSync && typeof googleAbgleich.googleKostenMikro === "number"
        ? mikroZuEuro(googleAbgleich.googleKostenMikro)
        : null;

      const tagNr = Number(berlinTagAusMs(ms).slice(8, 10)) || 1;
      const tageImMon = new Date(Date.UTC(Number(berlinTagAusMs(ms).slice(0, 4)), Number(berlinTagAusMs(ms).slice(5, 7)), 0)).getUTCDate();
      const istLaufenderMonat = !uebersicht?.monat || uebersicht.monat === berlinMonatAusMs(ms);
      const monatsendPrognoseEuro = !kostenUnvollstaendig && istLaufenderMonat && aufrufe > 0 && kalkulierteApiKostenEuro !== null && tagNr > 0
        ? Math.round(((kalkulierteApiKostenEuro / tagNr) * tageImMon) * 100) / 100
        : null;

      const kostenNachTarifMap = new Map();
      const topKosten = [];
      const margListe = [];
      for (const k of liste) {
        if (k.tarif && k.tarif !== "—") {
          const prev = kostenNachTarifMap.get(k.tarif) || { summe: 0, bekannt: 0, unbekannt: 0 };
          if (typeof k.kalkulierteKostenEuro === "number") {
            prev.summe += k.kalkulierteKostenEuro;
            prev.bekannt += 1;
          } else if (k.kostenUnvollstaendig) {
            prev.unbekannt += 1;
          }
          kostenNachTarifMap.set(k.tarif, prev);
        }
        if (typeof k.kalkulierteKostenEuro === "number") topKosten.push({ label: k.mandantId, kostenEuro: k.kalkulierteKostenEuro });
        if (typeof k.deckungsbeitragEuro === "number") margListe.push({ label: k.mandantId, margeEuro: k.deckungsbeitragEuro });
      }
      const kostenEuroAusEimer = (eimer) => (
        eimer && eimer.kostenUnbekanntAnzahl > 0 && eimer.kostenMikro === 0 ? null : mikroZuEuro(eimer?.kostenMikro)
      );

      const diagramme = {
        umsatzVsApi: erwarteterMonatsumsatzNettoEuro !== null || kalkulierteApiKostenEuro !== null
          ? [{ label: uebersicht?.monat || berlinMonatAusMs(ms), umsatzEuro: erwarteterMonatsumsatzNettoEuro, apiKostenEuro: kalkulierteApiKostenEuro }]
          : [],
        taeglicheKosten: (uebersicht?.nachTag || []).map((t) => ({ label: t.datum.slice(5), datum: t.datum, kostenEuro: kostenEuroAusEimer(t) })),
        monatlicheKosten: (uebersicht?.nachMonat || []).map((m) => ({ label: m.monat, monat: m.monat, kostenEuro: kostenEuroAusEimer(m) })),
        creditsVsKontingent: creditsGebuchtGesamt !== null
          ? [{ label: uebersicht?.monat || berlinMonatAusMs(ms), verbraucht: creditsVerbrauchtGesamt, kontingent: creditsGebuchtGesamt }]
          : [],
        kostenNachTarif: [...kostenNachTarifMap.entries()].map(([t, w]) => ({
          label: t,
          tarif: t,
          kostenEuro: w.unbekannt > 0 && w.bekannt === 0 ? null : Math.round(w.summe * 10000) / 10000,
        })),
        kostenNachFunktion: (uebersicht?.nachFunktion || []).map((f) => ({ label: f.funktion, funktion: f.id, kostenEuro: kostenEuroAusEimer(f) })),
        kostenNachModell: (uebersicht?.nachModell || []).map((m) => ({ label: m.modell, modell: m.modell, kostenEuro: kostenEuroAusEimer(m) })),
        kundenNachTarif: Object.entries(tv).filter(([, n]) => n > 0).map(([t, n]) => ({ label: t, tarif: t, anzahl: n })),
        topKostenKunden: topKosten.sort((a, b) => b.kostenEuro - a.kostenEuro).slice(0, 10),
        niedrigsteMarge: margListe.sort((a, b) => a.margeEuro - b.margeEuro).slice(0, 10),
        guthabenVerlauf: guthaben && typeof guthaben.verfuegbarGesichertEuro === "number" && guthaben.stichtagIso
          ? [{ label: guthaben.stichtagIso.slice(0, 10), datum: guthaben.stichtagIso.slice(0, 10), guthabenEuro: guthaben.verfuegbarGesichertEuro }]
          : [],
        prognoseMonatsende: kalkulierteApiKostenEuro !== null && monatsendPrognoseEuro !== null
          ? [{ label: uebersicht?.monat || berlinMonatAusMs(ms), istEuro: kalkulierteApiKostenEuro, prognoseEuro: monatsendPrognoseEuro }]
          : [],
        entwicklungVsKunden: Object.entries(uebersicht?.nachKategorie || {}).map(([kat, mikro]) => ({
          label: kat,
          kategorie: kat,
          kostenEuro: (uebersicht?.nachKategorieUnbekannt?.[kat] || 0) > 0 && mikro === 0 ? null : mikroZuEuro(mikro),
        })),
        centricVsGoogle: googleSync && bestaetigteGoogleKostenEuro !== null && kalkulierteApiKostenEuro !== null
          ? [{ label: uebersicht?.monat || berlinMonatAusMs(ms), centricEuro: kalkulierteApiKostenEuro, googleEuro: bestaetigteGoogleKostenEuro }]
          : [],
      };

      const p1Warnung = p1WarnungAusAnalyse(analyse);

      return {
        kpis: {
          aktiveKiKunden: aktiveKunden.length,
          aktiveBetriebe: liste.length,
          basisKunden: tv.intelligence,
          plusKunden: tv.plus,
          maxKunden: tv.max,
          tarifVerteilung: tv,
          zusatzpaketeAnzahl: liste.reduce((s, k) => s + (Array.isArray(k.addOns) ? k.addOns.length : 0), 0),
          erwarteterMonatsumsatzNettoEuro,
          fakturierterUmsatzNettoEuro,
          kalkulierteApiKostenEuro,
          kostenUnbekanntAnzahl,
          kostenReserviertBeiUnbekanntEuro: mikroZuEuro(kostenReserviertBeiUnbekanntMikro),
          kostenUnvollstaendig,
          bestaetigteGoogleKostenEuro,
          googleSynchronisiert: googleSync,
          creditsVerbraucht: creditsVerbrauchtGesamt,
          creditsVerbleibend,
          kiAufrufe: aufrufe,
          erfolgreicheAufrufe: erfolgreich,
          fehlerquoteProzent,
          durchschnittLatenzMs: uebersicht?.durchschnittLatenzMs ?? null,
          kostenProAufrufEuro,
          kostenProKundeEuro,
          globalBudgetRestEuro,
          monatsendPrognoseEuro,
          deckungsbeitragEuro,
          apiKostenQuoteProzent,
          verfuegbaresGuthabenEuro: guthaben && typeof guthaben.verfuegbarGesichertEuro === "number" ? guthaben.verfuegbarGesichertEuro : null,
          guthabenQuelle: guthaben?.quelle || null,
          entwicklungsReserveEuro: guthaben && typeof guthaben.entwicklungsReserveEuro === "number" ? guthaben.entwicklungsReserveEuro : null,
          buchungskapazitaetRest: null,
        },
        diagramme,
        p1Warnung,
        wirtschaftlichkeitAnalyse: analyse.ok ? analyse.zusammenfassung : null,
      };
    },

    async simulationBerechnen({ eingabe, basisDaten }) {
      const zusatzKunden = eingabe?.zusatzKunden;
      if (typeof zusatzKunden !== "number" || !Number.isInteger(zusatzKunden) || zusatzKunden < 0 || zusatzKunden > 10_000) {
        const err = new Error("zusatzKunden muss eine ganze Zahl zwischen 0 und 10000 sein.");
        err.status = 400;
        err.code = "KI_KOSTEN_EINGABE";
        throw err;
      }
      const mix = istObjekt(eingabe?.mix) ? eingabe.mix : { intelligence: 50, plus: 35, max: 15 };
      const g = basisDaten?.guthaben;
      const guthabenMikro = g && Number.isSafeInteger(g.verfuegbarGesichertMikro) && g.verfuegbarGesichertMikro >= 0
        ? g.verfuegbarGesichertMikro
        : null;
      if (zusatzKunden === 0) {
        const guthabenVerified = guthabenMikro !== null;
        return {
          zusatzKunden: 0,
          mix,
          zusatzApiBudgetEuro: 0,
          zusatzUmsatzNettoEuro: 0,
          zusatzDeckungsbeitragEuro: 0,
          gedeckt: guthabenVerified ? true : null,
          deckungStatus: "Kein Zusatzbedarf",
          deckungWarnung: null,
          deckungPruefung: null,
          stufen: [],
        };
      }
      const bs = budgetSchutzAus(basisDaten);
      const reserveQuelle = g ? g.entwicklungsReserveEuro : basisDaten?.entwicklungsReserveEuro;
      const basisEingabe = {
        globalesMonatsbudgetMikroEuro: euroZuMikro(bs.effektivesMonatsBudgetEuro),
        googleProjektobergrenzeMikroEuro: euroZuMikro(bs.projektObergrenzeEuro),
        fensterBudgetMikroEuro: euroZuMikro(bs.fensterBudgetEuro) ?? 0,
        verfuegbaresGuthabenMikroEuro: guthabenMikro,
        guthabenBereitsNachReserve: guthabenMikro !== null,
        guthabenBestaetigt: guthabenMikro !== null,
        entwicklungsReserveMikroEuro: euroZuMikro(reserveQuelle),
        kunden: Array.isArray(basisDaten?.kundenListe) ? basisDaten.kundenListe : [],
      };
      const sim = kapazitaetsSimulation(basisEingabe, [{
        id: "betreiber_eingabe",
        name: "Betreibersimulation",
        mix,
        schritte: [zusatzKunden],
      }]);
      const sz = Array.isArray(sim?.szenarien) ? sim.szenarien[0] : (Array.isArray(sim) ? sim[0] : null);
      const stufe = sz && sz.gueltig && sz.stufen[0] ? sz.stufen[0] : null;
      const zusatzApiBudgetEuro = stufe ? mikroZuEuro(stufe.zusaetzlichesBudgetMikroEuro) : null;
      const zusatzUmsatzNettoEuro = stufe ? mikroZuEuro(stufe.zusaetzlicherUmsatzNettoMikroEuro) : null;
      const zusatzDeckungsbeitragEuro = zusatzUmsatzNettoEuro !== null && zusatzApiBudgetEuro !== null
        ? Math.round((zusatzUmsatzNettoEuro - zusatzApiBudgetEuro) * 100) / 100
        : null;
      const deckung = stufe
        ? buchungsDeckungPruefen(basisEingabe, {
          budgetMikroEuro: stufe.zusaetzlichesBudgetMikroEuro,
          anzahl: 1,
        })
        : null;
      const gedeckt = stufe ? stufe.gedeckt : null;

      return {
        zusatzKunden,
        mix,
        zusatzApiBudgetEuro,
        zusatzUmsatzNettoEuro,
        zusatzDeckungsbeitragEuro,
        gedeckt,
        deckungStatus: gedeckt === true ? "Gedeckt" : (gedeckt === false ? "Nicht gedeckt" : "Unvollständig (Obergrenze/Guthaben fehlt)"),
        deckungWarnung: gedeckt === true
          ? null
          : "Simulation dient der Planung; Buchungsfreigabe erfordert verifizierten Guthabenstand (Eimer D) und geschlossene Grenzprüfung.",
        deckungPruefung: deckung,
        stufen: sz?.stufen || [],
      };
    },
  };

  const googleAbgleich = {
    async googleBillingImportVorschau({ store, csv, format = "csv", dateiname = null, zeitraum = null, jetzt }) {
      const ms = jetztMs(jetzt);
      const stand = await ladeGoogleImportStand(store, { zeitraum: zeitraum ? zeitraumAufloesen(zeitraum, null, null, ms) : null });
      const vorschau = vorschauGoogleImport(csv, {
        format: format === "json" ? "json" : (format === "csv" ? "csv" : "auto"),
        dateiname: dateiname || undefined,
        bekannteInhaltHashes: stand?.bekannteInhaltHashes || [],
        bekannteZeilenKeys: stand?.bekannteZeilenKeys || [],
        bekannteBezugsMap: stand?.bekannteBezugsMap || undefined,
      });
      if (!vorschau.ok) {
        const err = new Error(vorschau.fehler || "Google-Export konnte nicht geprüft werden.");
        err.status = 400;
        err.code = "KI_KOSTEN_IMPORT_UNGUELTIG";
        throw err;
      }
      const zrLabel = vorschau.zeitraumBerlin
        ? `${vorschau.zeitraumBerlin.von || "—"} bis ${vorschau.zeitraumBerlin.bis || "—"}`
        : (zeitraum || berlinMonatAusMs(ms));
      await speichereGoogleVorschau(store, vorschau, { jetzt: () => ms });
      return {
        ...vorschau,
        zeitraum: zrLabel,
        zeilenAnzahl: vorschau.neueZeilenAnzahl ?? vorschau.zeilenGesamt ?? 0,
        summeEuro: mikroZuEuro(vorschau.summen?.kostenMikro ?? null),
        differenzEuro: null,
        hinweise: vorschau.warnungen || [],
      };
    },

    async googleBillingImportUebernehmen({ store, importId, csv, format = "csv", dateiname = null, zeitraum = null, unterSperre, jetzt }) {
      const ms = jetztMs(jetzt);
      if (typeof importId !== "string" || !importId.trim()) {
        const err = new Error("Import-ID aus vorheriger Vorschau ist erforderlich.");
        err.status = 400;
        err.code = "KI_KOSTEN_IMPORT_ID_FEHLT";
        throw err;
      }
      const id = importId.trim();
      const stand = await ladeGoogleImportStand(store, { zeitraum: zeitraum ? zeitraumAufloesen(zeitraum, null, null, ms) : null });
      const vorab = vorschauGoogleImport(csv, {
        format: format === "json" ? "json" : (format === "csv" ? "csv" : "auto"),
        dateiname: dateiname || undefined,
        bekannteInhaltHashes: stand?.bekannteInhaltHashes || [],
        bekannteZeilenKeys: stand?.bekannteZeilenKeys || [],
        bekannteBezugsMap: stand?.bekannteBezugsMap || undefined,
      });
      if (!vorab.ok) {
        const err = new Error(vorab.fehler || "Google-Export konnte nicht geprüft werden.");
        err.status = 400;
        err.code = "KI_KOSTEN_IMPORT_UNGUELTIG";
        throw err;
      }
      const bindung = await pruefeGoogleVorschauBindung(store, {
        importId: id,
        inhaltSha256: vorab.inhaltSha256,
        jetzt: () => ms,
      });
      if (!bindung.ok) {
        const err = new Error(bindung.fehler);
        err.status = bindung.status;
        err.code = bindung.code;
        throw err;
      }
      const erg = await uebernehmeGoogleImport(
        store,
        typeof unterSperre === "function" ? unterSperre : (standardOpts.unterSperre || noOpSperre),
        csv,
        {
          format: format === "json" ? "json" : (format === "csv" ? "csv" : "auto"),
          dateiname: dateiname || undefined,
          erwarteteImportId: id,
          zeitraum: zeitraum || undefined,
          jetzt: () => ms,
        },
      );
      if (!erg || erg.ok !== true) {
        const err = new Error(erg?.fehler || "Google-Export konnte nicht übernommen werden.");
        err.status = 409;
        err.code = "KI_KOSTEN_IMPORT_KONFLIKT";
        throw err;
      }
      const neueZeilenAnzahl = Number.isInteger(erg.neueZeilenAnzahl) && erg.neueZeilenAnzahl > 0
        ? erg.neueZeilenAnzahl
        : 0;
      const idempotentUebersprungen = erg.idempotentUebersprungen === true || neueZeilenAnzahl === 0;
      const bereinigteZeilen = idempotentUebersprungen ? 0 : neueZeilenAnzahl;
      return {
        ...erg,
        idempotentUebersprungen,
        neueZeilenAnzahl: bereinigteZeilen,
        korrekturenAnzahl: idempotentUebersprungen
          ? 0
          : (Number.isInteger(erg.korrekturenAnzahl) && erg.korrekturenAnzahl > 0 ? erg.korrekturenAnzahl : 0),
        uebernommen: !idempotentUebersprungen,
        zeilenAnzahl: bereinigteZeilen,
      };
    },

    async googleAbgleichStatusLesen({ store, zeitraum, von, bis, verbrauch = null, jetzt }) {
      const ms = jetztMs(jetzt);
      const zr = zeitraumAufloesen(zeitraum, von, bis, ms);
      const stand = await ladeGoogleImportStand(store, { zeitraum: zr });
      const kostenUnbekannt = Number.isInteger(verbrauch?.kostenUnbekanntAnzahl) && verbrauch.kostenUnbekanntAnzahl > 0;
      const internMikro = typeof verbrauch?.kostenIstMikro === "number"
        && Number.isSafeInteger(verbrauch.kostenIstMikro)
        && !(kostenUnbekannt && verbrauch.kostenIstMikro === 0)
        && verbrauch?.kostenGesamtEuro !== null
        ? verbrauch.kostenIstMikro
        : null;
      const reserviertMikro = typeof verbrauch?.kostenReserviertMikro === "number" ? verbrauch.kostenReserviertMikro : null;
      const normTokens = verbrauch?.tokens
        ? {
          eingabe: verbrauch.tokens.eingabeToken ?? verbrauch.tokens.eingabe ?? 0,
          ausgabe: verbrauch.tokens.ausgabeToken ?? verbrauch.tokens.ausgabe ?? 0,
          thinking: verbrauch.tokens.thinkingToken ?? verbrauch.tokens.thinking ?? 0,
          gecacht: verbrauch.tokens.cacheToken ?? verbrauch.tokens.gecacht ?? 0,
          gesamt: verbrauch.tokens.gesamt,
        }
        : null;
      const dw = datenWahrheitBerechnen({
        waehrung: "EUR",
        zeitraum: { von: zr.von, bis: zr.bis },
        tokens: normTokens,
        internKalkuliertMikro: internMikro,
        reserviertMikro,
        googleStand: stand,
        jetzt: () => ms,
      });
      const abgleich = googleAbgleichBerechnen({
        googleZeilen: stand?.zeilen || [],
        interneKostenMikro: internMikro ?? undefined,
        waehrung: "EUR",
        letzteAktualisierungIso: stand?.letzteAktualisierungIso || null,
        jetzt: () => ms,
      });
      const historie = Array.isArray(stand?.importe)
        ? stand.importe.map((imp) => ({
          id: imp.importId || imp.id,
          zeitpunkt: imp.importiertAmIso || imp.uebernommenAmIso || null,
          dateiname: imp.dateiname || "Google-Export",
          format: imp.format || "csv",
          zeitraum: imp.zeitraumBerlin ? `${imp.zeitraumBerlin.von || "—"} bis ${imp.zeitraumBerlin.bis || "—"}` : zr.monat,
          zeilenAnzahl: imp.zeilenAnzahl ?? null,
          summeEuro: mikroZuEuro(imp.kostenMikro ?? null),
          status: "übernommen",
        }))
        : [];
      return {
        ...dw,
        abgleich,
        googleSynchronisiert: Boolean(stand && stand.synchronisiert === true),
        datenWahrheit: datenWahrheitZuUi(dw, stand),
        importHistorie: historie,
      };
    },
  };

  const guthabenStatus = {
    async guthabenStatusLesen({ store, jetzt }) {
      const ms = jetztMs(jetzt);
      const roh = await ladeGuthabenStatus(store, { jetzt: () => ms });
      return {
        ...roh,
        verfuegbarEuro: typeof roh.verfuegbarGesichertEuro === "number" ? roh.verfuegbarGesichertEuro : null,
      };
    },

    async guthabenStandAktualisieren({ store, eingabe, unterSperre, jetzt }) {
      const ms = jetztMs(jetzt);
      const quelle = typeof eingabe.quelle === "string" ? eingabe.quelle.trim() : "";
      if (!quelle) {
        const err = new Error("Quelle / Nachweisreferenz ist ein Pflichtfeld.");
        err.status = 400;
        err.code = "KI_KOSTEN_GUTHABEN_UNGUELTIG";
        throw err;
      }
      const anrRoh = typeof eingabe.anrechenbarkeitStatus === "string" ? eingabe.anrechenbarkeitStatus : "ungeprueft";
      const anrechenbarkeitStatus = ANRECHENBARKEIT_UI_ZU_INTERN[anrRoh] || "ungeprueft";
      const prepaidEuro = eingabe.prepaidEuro !== undefined
        ? eingabe.prepaidEuro
        : (eingabe.restguthabenEuro !== undefined
          ? eingabe.restguthabenEuro
          : (eingabe.gesamtGuthabenEuro !== undefined && eingabe.verbrauchBisherEuro !== undefined
            ? (typeof eingabe.gesamtGuthabenEuro === "number" && Number.isFinite(eingabe.gesamtGuthabenEuro) && eingabe.gesamtGuthabenEuro >= 0
              && typeof eingabe.verbrauchBisherEuro === "number" && Number.isFinite(eingabe.verbrauchBisherEuro) && eingabe.verbrauchBisherEuro >= 0
              ? Math.max(0, eingabe.gesamtGuthabenEuro - eingabe.verbrauchBisherEuro)
              : NaN)
            : null));
      const stichtagIso = typeof eingabe.stichtagIso === "string" && eingabe.stichtagIso.trim()
        ? eingabe.stichtagIso.trim()
        : (typeof eingabe.stichtag === "string" && kalendertagEcht(eingabe.stichtag)
          ? `${eingabe.stichtag}T00:00:00.000Z`
          : new Date(ms).toISOString());

      const snap = {
        prepaidEuro,
        gcpGuthabenEuro: eingabe.gcpGuthabenEuro ?? null,
        gcpGuthabenAnrechenbarEuro: eingabe.gcpGuthabenAnrechenbarEuro ?? null,
        anrechenbarkeitStatus,
        ablaufDatum: eingabe.ablaufDatum || null,
        entwicklungsReserveEuro: eingabe.entwicklungsReserveEuro ?? null,
        reserviertAnderweitigEuro: eingabe.reserviertAnderweitigEuro ?? null,
        projektObergrenzeEuro: eingabe.projektObergrenzeEuro ?? null,
        ...(typeof eingabe.automatischeAufladungAktiv === "boolean"
          ? { automatischeAufladungAktiv: eingabe.automatischeAufladungAktiv }
          : {}),
        quelle,
        stichtagIso,
      };
      const erg = await speichereGuthabenSnapshot(
        store,
        typeof unterSperre === "function" ? unterSperre : (standardOpts.unterSperre || noOpSperre),
        snap,
        { jetzt: () => ms },
      );
      if (!erg || !erg.ok) {
        const err = new Error(Array.isArray(erg?.fehler) ? erg.fehler.join(" ") : "Guthaben-Snapshot ungültig.");
        err.status = 400;
        err.code = "KI_KOSTEN_GUTHABEN_UNGUELTIG";
        throw err;
      }
      const status = berechneGuthabenStatus(erg.snapshot, { jetzt: () => ms });
      return {
        ...status,
        verfuegbarEuro: typeof status.verfuegbarGesichertEuro === "number" ? status.verfuegbarGesichertEuro : null,
      };
    },
  };

  const budgetUeberwachung = {
    async budgetUeberwachungAuswerten({
      store = null,
      verbrauch,
      kunden,
      guthaben,
      budgetStatus,
      googleAbgleich = null,
      wirtschaftlichkeit = null,
      p1Warnung = null,
      pilotBudget = null,
      qaRaum = null,
      hauptStore = null,
      jetzt,
    }) {
      const ms = jetztMs(jetzt);
      const standIso = new Date(ms).toISOString();
      const verbrauchUnbekannt = Number.isInteger(verbrauch?.kostenUnbekanntAnzahl) && verbrauch.kostenUnbekanntAnzahl > 0;
      const istMikro = typeof verbrauch?.kostenIstMikro === "number"
        && Number.isSafeInteger(verbrauch.kostenIstMikro)
        && verbrauch.kostenIstMikro >= 0
        && !(verbrauchUnbekannt && verbrauch.kostenIstMikro === 0)
        && verbrauch?.kostenGesamtEuro !== null
        ? verbrauch.kostenIstMikro
        : null;
      const bindung = qaRaum
        ? await raumBindungAufloesen({ hauptStore: hauptStore || standardOpts.hauptStore || null, qaRaum })
        : null;
      const geladen = await monitoringEreignisseLaden(store, ms, bindung);
      const kenn = geladen.verfuegbar ? berechneMonitoringKennzahlen(geladen.ereignisse, ms) : null;
      const tagesVerbrauchtMikro = kenn
        ? kenn.tagesKostenMikro
        : (Number.isSafeInteger(verbrauch?.tagesKostenMikro) && verbrauch.tagesKostenMikro >= 0 ? verbrauch.tagesKostenMikro : null);
      const fenster10MinVerbrauchtMikro = kenn
        ? kenn.fenster10MinMikro
        : (Number.isSafeInteger(verbrauch?.fenster10MinMikro) && verbrauch.fenster10MinMikro >= 0 ? verbrauch.fenster10MinMikro : null);
      const reserveVerbrauchtMikro = kenn
        ? kenn.reserveVerbrauchtMikro
        : (Number.isSafeInteger(verbrauch?.entwicklungsReserveVerbrauchtMikro) && verbrauch.entwicklungsReserveVerbrauchtMikro >= 0
          ? verbrauch.entwicklungsReserveVerbrauchtMikro
          : null);
      const bs = budgetSchutzAus(budgetStatus);
      const monatsLimitMikro = euroZuMikro(bs.effektivesMonatsBudgetEuro);
      const tagesLimitMikro = euroZuMikro(bs.effektivesTagesBudgetEuro);
      const fensterLimitMikro = euroZuMikro(bs.fensterBudgetEuro);
      const projektLimitMikro = euroZuMikro(bs.projektObergrenzeEuro);
      const guthabenMikro = guthaben && typeof guthaben.verfuegbarGesichertMikro === "number"
        ? guthaben.verfuegbarGesichertMikro
        : null;
      const reserveLimitMikro = guthaben && typeof guthaben.entwicklungsReserveEuro === "number"
        ? euroZuMikro(guthaben.entwicklungsReserveEuro)
        : null;

      const aktiveKunden = Array.isArray(kunden?.kunden)
        ? kunden.kunden.filter((k) => k.kategorie === "kunde" && k.tarif && k.tarif !== "—")
        : [];
      const kundenFuerAnalyse = aktiveKunden.map((k) => ({
        mandantId: k.mandantId,
        tarifId: k.tarif,
        budgetMikroEuro: euroZuMikro(k.apiBudgetEuro) ?? undefined,
        verbrauchtMikroEuro: euroZuMikro(k.kalkulierteKostenEuro),
      }));
      const deckungsbeitragKunden = aktiveKunden
        .map((k) => {
          const erloes = euroZuMikro(k.preisNettoEuro);
          const kosten = euroZuMikro(k.kalkulierteKostenEuro);
          if (erloes === null || kosten === null) return null;
          return { mandantId: k.mandantId, erloesMikroEuro: erloes, kostenMikroEuro: kosten };
        })
        .filter(Boolean);
      const summeGebuchteBudgetsMikroEuro = kundenFuerAnalyse.reduce((s, k) => s + (k.budgetMikroEuro || 0), 0);
      const maxRestRisikoMikroEuro = kundenFuerAnalyse.reduce(
        (s, k) => s + Math.max(0, (k.budgetMikroEuro || 0) - k.verbrauchtMikroEuro),
        0,
      );

      const kundenGesamtUnvollst = Boolean(kunden?.gesamt?.kostenUnvollstaendig) && kunden?.gesamt?.kostenIstMikro === 0;
      const bewertung = achtEbenenBewerten({
        kundencredits: kunden?.gesamt
          ? { verbraucht: kunden.gesamt.creditsVerbraucht, limit: kunden.gesamt.creditsGebucht, quelle: "zuordnung" }
          : null,
        kundenApiBudget: kunden?.gesamt
          ? { verbrauchtMikroEuro: kundenGesamtUnvollst ? null : kunden.gesamt.kostenIstMikro, limitMikroEuro: kunden.gesamt.apiBudgetMikro, quelle: "zuordnung" }
          : null,
        globalesTagesbudget: tagesLimitMikro !== null
          ? { verbrauchtMikroEuro: tagesVerbrauchtMikro, limitMikroEuro: tagesLimitMikro, quelle: geladen.verfuegbar ? "verbrauch_speicher" : "env" }
          : null,
        globalesMonatsbudget: monatsLimitMikro !== null
          ? { verbrauchtMikroEuro: istMikro, limitMikroEuro: monatsLimitMikro, quelle: "env" }
          : null,
        rollierendes10MinBudget: fensterLimitMikro !== null
          ? { verbrauchtMikroEuro: fenster10MinVerbrauchtMikro, limitMikroEuro: fensterLimitMikro, quelle: geladen.verfuegbar ? "verbrauch_speicher" : "env" }
          : null,
        googleProjektobergrenze: projektLimitMikro !== null
          ? { verbrauchtMikroEuro: istMikro, limitMikroEuro: projektLimitMikro, quelle: "env" }
          : null,
        verfuegbaresGuthaben: guthabenMikro !== null
          ? { verfuegbarMikroEuro: guthabenMikro, benoetigtMikroEuro: summeGebuchteBudgetsMikroEuro, bestaetigt: true, quelle: guthaben?.quelle || "snapshot" }
          : null,
        entwicklungsreserve: reserveLimitMikro !== null
          ? { verbrauchtMikroEuro: reserveVerbrauchtMikro, limitMikroEuro: reserveLimitMikro, getrenntVonKundenpool: true, quelle: geladen.verfuegbar ? "verbrauch_speicher" : (guthaben?.quelle || "snapshot") }
          : null,
        standIso,
      });

      const kapazitaet = kapazitaetsAnalyse({
        kunden: kundenFuerAnalyse,
        globalesMonatsbudgetMikroEuro: monatsLimitMikro,
        googleProjektobergrenzeMikroEuro: projektLimitMikro,
        fensterBudgetMikroEuro: fensterLimitMikro ?? 0,
        verfuegbaresGuthabenMikroEuro: guthabenMikro,
        guthabenBereitsNachReserve: guthabenMikro !== null,
        guthabenBestaetigt: guthabenMikro !== null,
        entwicklungsReserveMikroEuro: reserveLimitMikro,
        offeneReservierungenMikroEuro: typeof verbrauch?.kostenReserviertMikro === "number" ? verbrauch.kostenReserviertMikro : 0,
        jetztMs: ms,
      });

      const prognoseVerbrauchtMikro = kenn ? kenn.monatKostenMikro : istMikro;
      const rohWarnungen = betreiberWarnungenBerechnen({
        jetztMs: ms,
        kostenTrend: kenn?.kostenTrend ?? null,
        aufrufeTrend: kenn?.aufrufeTrend ?? null,
        wiederholungen: kenn?.wiederholungen ?? null,
        fehler: {
          gesamtAufrufe: verbrauch?.aufrufeGesamt ?? 0,
          fehlerAufrufe: verbrauch?.fehlgeschlageneAufrufe ?? 0,
        },
        modellwahl: kenn?.modellwahl ?? null,
        prognose: monatsLimitMikro !== null && monatsLimitMikro > 0 && prognoseVerbrauchtMikro !== null && prognoseVerbrauchtMikro > 0
          ? {
            verbrauchtMikroEuro: prognoseVerbrauchtMikro,
            limitMikroEuro: monatsLimitMikro,
            jetztMs: ms,
          }
          : null,
        deckungsbeitrag: deckungsbeitragKunden.length > 0
          ? { kunden: deckungsbeitragKunden }
          : null,
        projektDeckung: {
          summeGebuchteKundenBudgetsMikroEuro: summeGebuchteBudgetsMikroEuro,
          globalesMonatsbudgetMikroEuro: monatsLimitMikro,
          googleProjektobergrenzeMikroEuro: projektLimitMikro,
          fensterReserveMikroEuro: fensterLimitMikro ?? 0,
        },
        abrechnungsdaten: googleAbgleich && googleAbgleich.googleSynchronisiert === true
          ? { vorhanden: true, standIso: googleAbgleich.letzteAktualisierungIso, jetztMs: ms }
          : { vorhanden: false },
        googleAbgleich: googleAbgleich && googleAbgleich.googleSynchronisiert === true
          && istMikro !== null
          && typeof googleAbgleich.googleKostenMikro === "number"
          && googleAbgleich.googleKostenMikro >= 0
          ? {
            centricMikroEuro: istMikro,
            googleBestaetigtMikroEuro: Math.round(googleAbgleich.googleKostenMikro),
          }
          : null,
        guthabenDeckung: guthabenMikro !== null
          ? {
            bestaetigt: true,
            verfuegbarMikroEuro: guthabenMikro,
            guthabenBereitsNachReserve: true,
            deckungUnterReserve: Boolean(guthaben?.deckungUnterReserve),
            maxRestRisikoMikroEuro,
            entwicklungsReserveMikroEuro: reserveLimitMikro ?? 0,
            entwicklungsReserveVerbrauchtMikroEuro: reserveVerbrauchtMikro ?? 0,
          }
          : { bestaetigt: false },
      });

      const warnListe = Array.isArray(rohWarnungen) ? rohWarnungen : [];
      const alarmNachrichten = alarmNachrichtenErzeugen(warnListe, { zeitIso: standIso });
      const warnungen = warnListe.map((w) => ({
        id: w.code,
        code: WARN_CODE_UI_MAP[w.code] || w.code,
        originalCode: w.code,
        schweregrad: w.stufe,
        tone: w.stufe === "kritisch" ? "danger" : (w.stufe === "warnung" ? "warn" : "info"),
        titel: w.titel || w.code,
        text: mikroeuroTextZuEuro(w.beschreibung || w.empfehlung || ""),
        empfehlung: w.empfehlung || "",
        zeitpunkt: standIso,
      }));
      const effektiveP1Warnung = p1Warnung !== null
        ? p1Warnung
        : (wirtschaftlichkeit !== null
          ? (wirtschaftlichkeit.p1Warnung || null)
          : p1WarnungAusAnalyse(analysiereWirtschaftlichkeit({})));
      if (effektiveP1Warnung && !warnungen.some((w) => w.originalCode === "CREDIT_ERREICHBARKEIT_P1")) {
        warnungen.push({
          id: effektiveP1Warnung.code || "CREDIT_ERREICHBARKEIT_P1",
          code: "CREDIT_ERREICHBARKEIT_P1",
          originalCode: "CREDIT_ERREICHBARKEIT_P1",
          schweregrad: "kritisch",
          tone: "danger",
          titel: effektiveP1Warnung.titel || "P1 Credit-Erreichbarkeit / Tarifdeckung",
          text: effektiveP1Warnung.text || "",
          empfehlung: "Tarifdeckel, Credit-Versprechen und Schwerlast-Profil manuell prüfen; keine automatische Budget-/Preisänderung.",
          zeitpunkt: standIso,
        });
      }

      const praxistest = qaRaum
        ? null
        : ((await ladePraxistestStatus(store, {
          ereignisse: geladen.ereignisse,
          guthaben,
          regulaereGrenzen: praxistestRegulaereGrenzenAus(budgetStatus),
          jetzt: () => ms,
        })) ?? null);
      if (praxistest) {
        for (const pw of praxistestWarnungenErzeugen(praxistest, standIso)) {
          if (!warnungen.some((w) => w.originalCode === pw.originalCode)) warnungen.push(pw);
        }
      }

      const pilotBewertung = istObjekt(pilotBudget) ? pilotBudgetBewerten(pilotBudget) : null;
      return {
        ebenenBewertung: bewertung,
        budgetEbenen: budgetEbenenZuUi(bewertung, budgetStatus),
        kapazitaet: {
          ...kapazitaet,
          restKunden: kapazitaet?.nochBuchbareTarife?.intelligence ?? null,
        },
        warnungen,
        alarmNachrichten,
        praxistest,
        ...(pilotBewertung ? { pilotBudget: pilotBewertung } : {}),
      };
    },
  };

  const praxistestBudget = {
    async praxistestStatusLesen({
      store = null,
      guthaben = null,
      budgetStatus = null,
      qaRaum = null,
      ereignisse = null,
      jetzt,
    } = {}) {
      if (qaRaum) return null;
      const ms = jetztMs(jetzt);
      const evListe = Array.isArray(ereignisse)
        ? ereignisse
        : (await monitoringEreignisseLaden(store, ms, null)).ereignisse;
      const guthabenEff = guthaben ?? (store ? await ladeGuthabenStatus(store, { jetzt: () => ms }) : null);
      const stand = await ladePraxistestStatus(store, {
        ereignisse: evListe,
        guthaben: guthabenEff,
        regulaereGrenzen: praxistestRegulaereGrenzenAus(budgetStatus),
        jetzt: () => ms,
      });
      return stand ?? null;
    },

    async praxistestAktionAusfuehren({ store, aktion, eingabe = {}, unterSperre, jetzt } = {}) {
      const ms = jetztMs(jetzt);
      const sperre = typeof unterSperre === "function" ? unterSperre : standardOpts.unterSperre;
      if (typeof sperre !== "function") {
        const err = new Error("Schreibsperre für Praxistest-Budget fehlt.");
        err.status = 503;
        err.code = "SPERRE_FEHLT";
        throw err;
      }
      const guthabenEff = store ? await ladeGuthabenStatus(store, { jetzt: () => ms }) : null;
      let erg;
      switch (aktion) {
        case "vorbereiten":
          erg = await praxistestVorbereiten(store, sperre, eingabe, { jetzt: () => ms });
          break;
        case "aktivieren":
          erg = await praxistestAktivieren(store, sperre, {
            laufId: eingabe.laufId,
            ...(eingabe.phase !== undefined ? { phase: eingabe.phase } : {}),
            ...(eingabe.erlaubteTestMandanten !== undefined ? { erlaubteTestMandanten: eingabe.erlaubteTestMandanten } : {}),
            ...(eingabe.maxDauerStunden !== undefined ? { maxDauerStunden: eingabe.maxDauerStunden } : {}),
            guthabenStatus: guthabenEff,
            jetzt: () => ms,
          });
          break;
        case "phase":
          erg = await praxistestPhaseWechseln(store, sperre, {
            phase: eingabe.phase,
            jetzt: () => ms,
          });
          break;
        case "beenden":
          erg = await praxistestAbschliessen(store, sperre, {
            status: "abgeschlossen",
            grund: eingabe.abschlussGrund ?? null,
            jetzt: () => ms,
          });
          break;
        case "zuruecksetzen":
          erg = await praxistestAbschliessen(store, sperre, {
            status: "bereit",
            grund: eingabe.abschlussGrund ?? null,
            jetzt: () => ms,
          });
          break;
        default: {
          const err = new Error("Ungültige Praxistest-Aktion.");
          err.status = 400;
          err.code = "KI_KOSTEN_PRAXISTEST_AKTION_UNGUELTIG";
          throw err;
        }
      }
      if (!erg || erg.ok === false) {
        const err = new Error(
          Array.isArray(erg?.fehler)
            ? erg.fehler.join(" ")
            : (typeof erg?.fehler === "string" && erg.fehler ? erg.fehler : "Praxistest-Aktion abgelehnt."),
        );
        err.status = erg?.status === 409 ? 409 : 400;
        err.code = typeof erg?.code === "string" && /^[A-Z0-9_]{2,64}$/.test(erg.code)
          ? erg.code
          : "KI_KOSTEN_PRAXISTEST_UNGUELTIG";
        throw err;
      }
      return erg;
    },
  };

  return {
    verbrauchSpeicher,
    kundenZuordnung,
    wirtschaftlichkeit,
    googleAbgleich,
    guthabenStatus,
    budgetUeberwachung,
    praxistestBudget,
  };
}

const standardDienst = erzeugeAdapter();

export const verbrauchSpeicher = standardDienst.verbrauchSpeicher;
export const kundenZuordnung = standardDienst.kundenZuordnung;
export const wirtschaftlichkeit = standardDienst.wirtschaftlichkeit;
export const googleAbgleich = standardDienst.googleAbgleich;
export const guthabenStatus = standardDienst.guthabenStatus;
export const budgetUeberwachung = standardDienst.budgetUeberwachung;
export const praxistestBudget = standardDienst.praxistestBudget;
export const erzeugeKiKostenDienst = erzeugeAdapter;
