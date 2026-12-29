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
} from "./budget-ueberwachung.mjs";
import { MIKRO_JE_EURO } from "../credits-vorgaben.mjs";
import { bestandKernLesenStreng } from "../../bestand.mjs";
import { kalendertagEcht } from "../../betriebszeit.mjs";
import { getStore } from "../../ablage.mjs";

const ABRECHNUNG_ZUSTAND_KEY = "abrechnung:buchhaltung:zustand";
const KI_ZAEHLER_ROLL_KEY = "ki:zaehler:roll";
const MONAT_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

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

async function mandantenUndRechnungenLaden({ kiStore, hauptStore }) {
  let mandanten = [];
  let rechnungen = [];
  let zaehlerStand = null;
  let grosskunden = [];

  if (kiStore && typeof kiStore.get === "function") {
    try {
      const z = await kiStore.get(KI_ZAEHLER_ROLL_KEY, { type: "json" });
      if (istObjekt(z)) zaehlerStand = z;
    } catch { /* optional */ }
  }

  const hStore = await hauptStoreOptional(hauptStore);
  if (hStore && typeof hStore.list === "function") {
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
          // Einzelner unlesbarer Raum darf das gesamte Monitoring nicht blockieren;
          // fehlende Mandanten werden im Abgleich über das Ledger sichtbar.
        }
      }
    } catch { /* optional */ }

    try {
      const abr = await hStore.get(ABRECHNUNG_ZUSTAND_KEY, { type: "json" });
      if (istObjekt(abr) && Array.isArray(abr.rechnungen)) rechnungen = abr.rechnungen;
    } catch { /* optional */ }
  }

  return { mandanten, rechnungen, zaehlerStand, grosskunden };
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

async function ereignisseFuerMonatLesen(store, monat, mandantId = null) {
  if (!store || typeof store.list !== "function" || typeof store.get !== "function") return [];
  const praefix = monat && MONAT_RE.test(monat) ? `ki:kosten:ev:${monat}:` : "ki:kosten:ev:";
  let blobs = [];
  try {
    const res = await store.list({ prefix: praefix });
    blobs = res && Array.isArray(res.blobs) ? res.blobs : [];
  } catch {
    return [];
  }
  const eintraege = [];
  const gesehen = new Set();
  for (const b of blobs) {
    if (!b || typeof b.key !== "string") continue;
    try {
      const rohEv = await store.get(b.key, { type: "json" });
      const geprueft = aufrufEreignisPruefen(rohEv);
      if (!geprueft.ok) continue;
      const ev = geprueft.ereignis;
      if (gesehen.has(ev.aufrufId)) continue;
      gesehen.add(ev.aufrufId);
      if (mandantId && ev.mandantId !== mandantId && ev.betriebHash !== mandantId) continue;
      eintraege.push(ev);
    } catch { /* kaputtes Ereignis ignorieren; Rollup zählt Lücken */ }
  }
  return eintraege;
}

function kundenRowZuUi(z) {
  const preisNettoEuro = mikroZuEuro(z.erwarteterNettoUmsatzMikro);
  const apiBudgetEuro = mikroZuEuro(z.apiBudgetMikro);
  const kalkulierteKostenEuro = mikroZuEuro(z.kostenIstMikro);
  const reserviertEuro = mikroZuEuro(z.kostenReserviertMikro);
  const budgetRestEuro = mikroZuEuro(z.budgetRestMikro);
  const deckungsbeitragEuro = mikroZuEuro(z.deckungsbeitragMikro);
  const prognoseEuro = mikroZuEuro(z.prognoseMonatsendeMikro);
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
    margeProzent: (typeof z.erwarteterNettoUmsatzMikro === "number" && z.erwarteterNettoUmsatzMikro > 0 && typeof z.deckungsbeitragMikro === "number")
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
  let latenzSumme = 0;
  let latenzAnzahl = 0;
  const nachFunktion = new Map();
  const nachModell = new Map();
  const nachTag = new Map();
  const nachMonat = new Map();
  const nachKategorie = new Map();
  const nachMandant = new Map();
  const nachBetriebHash = new Map();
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
    creditsVerbraucht += Number.isFinite(ev.creditsVerbraucht) ? ev.creditsVerbraucht : 0;
    const km = Number.isFinite(ev.kostenIstMikro) ? ev.kostenIstMikro : (Number.isFinite(ev.kostenMikro) ? ev.kostenMikro : 0);
    const kr = Number.isFinite(ev.kostenReserviertMikro) ? ev.kostenReserviertMikro : 0;
    kostenIstMikro += km;
    kostenReserviertMikro += kr;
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
    const f = nachFunktion.get(fk) || { id: fk, funktion: ev.funktionTitel || fk, aufrufe: 0, credits: 0, kostenMikro: 0 };
    f.aufrufe += 1;
    f.credits += Number.isFinite(ev.creditsVerbraucht) ? ev.creditsVerbraucht : 0;
    f.kostenMikro += km;
    nachFunktion.set(fk, f);

    const mk = ev.modell || "unbekannt";
    const mod = nachModell.get(mk) || { modell: mk, aufrufe: 0, inputTokens: 0, outputTokens: 0, kostenMikro: 0 };
    mod.aufrufe += 1;
    mod.inputTokens += evEin;
    mod.outputTokens += evAus;
    mod.kostenMikro += km;
    nachModell.set(mk, mod);

    const tag = ev.datumBerlin || (typeof ev.zeitpunktIso === "string" ? ev.zeitpunktIso.slice(0, 10) : null);
    if (tag) {
      const t = nachTag.get(tag) || { datum: tag, kostenMikro: 0, aufrufe: 0, credits: 0 };
      t.kostenMikro += km;
      t.aufrufe += 1;
      t.credits += Number.isFinite(ev.creditsVerbraucht) ? ev.creditsVerbraucht : 0;
      nachTag.set(tag, t);
    }

    const mon = ev.abrechnungsMonat || (tag ? tag.slice(0, 7) : null);
    if (mon) {
      const mo = nachMonat.get(mon) || { monat: mon, kostenMikro: 0, aufrufe: 0, credits: 0 };
      mo.kostenMikro += km;
      mo.aufrufe += 1;
      mo.credits += Number.isFinite(ev.creditsVerbraucht) ? ev.creditsVerbraucht : 0;
      nachMonat.set(mon, mo);
    }

    const kat = ev.kategorie || "kunde";
    nachKategorie.set(kat, (nachKategorie.get(kat) || 0) + km);

    const mid = ev.mandantId || ev.betriebHash || "unbekannt";
    const mE = nachMandant.get(mid) || { aufrufe: 0, letzteNutzung: null, creditsVerbraucht: 0, kostenIstMikro: 0, kostenReserviertMikro: 0 };
    mE.aufrufe += 1;
    mE.creditsVerbraucht += Number.isFinite(ev.creditsVerbraucht) ? ev.creditsVerbraucht : 0;
    mE.kostenIstMikro += km;
    mE.kostenReserviertMikro += kr;
    if (typeof ev.zeitpunktIso === "string" && (!mE.letzteNutzung || ev.zeitpunktIso > mE.letzteNutzung)) {
      mE.letzteNutzung = ev.zeitpunktIso;
    }
    nachMandant.set(mid, mE);

    if (typeof ev.betriebHash === "string" && ev.betriebHash) {
      const bE = nachBetriebHash.get(ev.betriebHash) || { aufrufe: 0, letzteNutzung: null, creditsVerbraucht: 0, kostenIstMikro: 0, kostenReserviertMikro: 0 };
      bE.aufrufe += 1;
      bE.creditsVerbraucht += Number.isFinite(ev.creditsVerbraucht) ? ev.creditsVerbraucht : 0;
      bE.kostenIstMikro += km;
      bE.kostenReserviertMikro += kr;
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
    durchschnittLatenzMs: latenzAnzahl > 0 ? Math.round(latenzSumme / latenzAnzahl) : null,
    tokens: { eingabeToken, ausgabeToken, cacheToken, thinkingToken, toolUseToken, gesamt: eingabeToken + ausgabeToken },
    nachFunktion: [...nachFunktion.values()],
    nachModell: [...nachModell.values()],
    nachTag: [...nachTag.values()].sort((a, b) => a.datum.localeCompare(b.datum)),
    nachMonat: [...nachMonat.values()].sort((a, b) => a.monat.localeCompare(b.monat)),
    nachKategorie: Object.fromEntries(nachKategorie.entries()),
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
    async verbrauchsUebersichtLesen({ store, zeitraum, von, bis, kategorie, jetzt }) {
      const ms = jetztMs(jetzt);
      const zr = zeitraumAufloesen(zeitraum, von, bis, ms);
      const sp = speicherBauen(store, standardOpts.unterSperre, () => ms);
      const filter = kategorie && kategorie !== "alle" ? { kategorie } : undefined;
      const auswertung = await sp.zeitraumAuswerten({ von: zr.von, bis: zr.bis, filter });
      const rohEreignisse = await ereignisseFuerMonatLesen(
        store,
        zr.von && zr.bis && zr.von.slice(0, 7) === zr.bis.slice(0, 7) ? zr.von.slice(0, 7) : null,
      );
      const gefiltert = rohEreignisse.filter((ev) => ereignisInZeitraum(ev, zr, kategorie));
      const detail = summenAusEreignissen(gefiltert);
      const aufrufeGesamt = Math.max(auswertung.summen?.aufrufe || 0, detail.aufrufe);
      const kostenIstMikro = Math.max(auswertung.summen?.kostenIstMikro || 0, detail.kostenIstMikro);
      const kostenReserviertMikro = Math.max(auswertung.summen?.kostenReserviertMikro || 0, detail.kostenReserviertMikro);
      const creditsGesamt = Math.max(auswertung.summen?.creditsVerbraucht || 0, detail.creditsVerbraucht);

      return {
        monat: zr.monat,
        zeitraum: zr,
        aufrufeGesamt,
        erfolgreicheAufrufe: detail.erfolgreich,
        fehlgeschlageneAufrufe: detail.fehler,
        creditsGesamt,
        kostenIstMikro,
        kostenReserviertMikro,
        kostenGesamtEuro: mikroZuEuro(kostenIstMikro),
        durchschnittLatenzMs: detail.durchschnittLatenzMs,
        tokens: detail.tokens,
        nachMonat: detail.nachMonat,
        nachTag: detail.nachTag,
        nachFunktion: detail.nachFunktion,
        nachModell: detail.nachModell,
        nachKategorie: detail.nachKategorie,
        nachMandant: Object.fromEntries(detail.nachMandant.entries()),
        nachBetriebHash: Object.fromEntries(detail.nachBetriebHash.entries()),
        historischeLuecken: auswertung.historischeLuecken || [],
      };
    },

    async verbrauchsEintraegeFuerMandant({ store, mandantId, zeitraum, von, bis, jetzt }) {
      const ms = jetztMs(jetzt);
      const zr = zeitraumAufloesen(zeitraum, von, bis, ms);
      const mon = zr.von && zr.bis && zr.von.slice(0, 7) === zr.bis.slice(0, 7) ? zr.von.slice(0, 7) : null;
      const roh = (await ereignisseFuerMonatLesen(store, mon, mandantId)).filter((ev) => ereignisInZeitraum(ev, zr));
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
        kostenEuro: mikroZuEuro(summen.kostenIstMikro),
        letzteNutzung: summen.nachMandant.get(mandantId)?.letzteNutzung
          || roh.reduce((max, ev) => (typeof ev.zeitpunktIso === "string" && (!max || ev.zeitpunktIso > max) ? ev.zeitpunktIso : max), null),
        nachBetriebHash: Object.fromEntries(summen.nachBetriebHash.entries()),
        nachTag: summen.nachTag,
        nachMonat: summen.nachMonat,
        nachFunktion: summen.nachFunktion,
        nachModell: summen.nachModell,
      };
    },

    async verbrauchsExportLesen({ store, zeitraum, von, bis, kategorie = null, jetzt }) {
      const ms = jetztMs(jetzt);
      const zr = zeitraumAufloesen(zeitraum, von, bis, ms);
      const mon = zr.von && zr.bis && zr.von.slice(0, 7) === zr.bis.slice(0, 7) ? zr.von.slice(0, 7) : null;
      const roh = (await ereignisseFuerMonatLesen(store, mon)).filter((ev) => ereignisInZeitraum(ev, zr, kategorie));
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
          kostenEuro: mikroZuEuro(ev.kostenIstMikro ?? 0),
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
    async kundenKostenListe({ store, verbrauch, zeitraum, von = null, bis = null, suche = "", tarif = "", warnstatus = "", sort = "kosten", richtung = "desc", jetzt, hauptStore = null }) {
      const ms = jetztMs(jetzt);
      const zr = zeitraumAufloesen(zeitraum, von, bis, ms);
      const { mandanten, rechnungen, zaehlerStand, grosskunden } = await mandantenUndRechnungenLaden({
        kiStore: store,
        hauptStore: hauptStore || standardOpts.hauptStore || null,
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

      // Auch Ledger-Einträge ohne passenden Mandanten-Stamm transparent ausweisen
      for (const [mid, extra] of Object.entries(aufrufeJeMandant)) {
        if (bekannte.has(mid)) continue;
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
          kalkulierteKostenEuro: mikroZuEuro(extra.kostenIstMikro ?? 0),
          kostenEuro: mikroZuEuro(extra.kostenIstMikro ?? 0),
          reserviertEuro: null,
          budgetRestEuro: null,
          budgetProzent: null,
          trend: "—",
          deckungsbeitragEuro: null,
          aufrufe: extra.aufrufe ?? 0,
          letzteNutzung: extra.letzteNutzung || null,
          prognoseEuro: null,
          warnstatus: "hinweis",
          kategorie: "kunde",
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

    async kundenKostenDetail({ store, mandantId, verbrauch, zeitraum, von, bis, jetzt, hauptStore = null }) {
      const ms = jetztMs(jetzt);
      const zr = zeitraumAufloesen(zeitraum, von, bis, ms);
      const nachBetriebHash = istObjekt(verbrauch?.nachBetriebHash) ? verbrauch.nachBetriebHash : {};
      const hatBetriebHash = Object.keys(nachBetriebHash).length > 0;
      const letzteNutzung = verbrauch?.letzteNutzung
        ?? Object.values(nachBetriebHash).reduce(
          (max, e) => (istObjekt(e) && typeof e.letzteNutzung === "string" && (!max || e.letzteNutzung > max) ? e.letzteNutzung : max),
          null,
        );
      const liste = await kundenZuordnung.kundenKostenListe({
        store,
        verbrauch: {
          nachMandant: hatBetriebHash
            ? {}
            : {
              [mandantId]: {
                aufrufe: verbrauch?.aufrufe || 0,
                creditsVerbraucht: verbrauch?.creditsVerbraucht || 0,
                kostenIstMikro: verbrauch?.kostenIstMikro || 0,
                letzteNutzung,
              },
            },
          nachBetriebHash,
        },
        zeitraum: zr.monat,
        jetzt: () => ms,
        hauptStore,
      });
      const treffer = liste.kunden.filter((k) => k.mandantId === mandantId || k.betriebHash === mandantId);
      const kunde = treffer.find((k) => (k.aufrufe || 0) > 0) || treffer[0] || null;
      if (!kunde && (!verbrauch || !verbrauch.aufrufe)) return null;

      const taeglich = (verbrauch?.nachTag || []).map((t) => ({
        datum: t.datum,
        label: t.datum.slice(5),
        kostenEuro: mikroZuEuro(t.kostenMikro),
        aufrufe: t.aufrufe,
      }));
      const monatlich = (verbrauch?.nachMonat || []).map((m) => ({
        monat: m.monat,
        label: m.monat,
        kostenEuro: mikroZuEuro(m.kostenMikro),
        aufrufe: m.aufrufe,
      }));
      const funktionen = (verbrauch?.nachFunktion || []).map((f) => ({
        id: f.id,
        funktion: f.funktion,
        aufrufe: f.aufrufe,
        credits: f.credits,
        kostenEuro: mikroZuEuro(f.kostenMikro),
      }));
      const modelle = (verbrauch?.nachModell || []).map((m) => ({
        modell: m.modell,
        aufrufe: m.aufrufe,
        inputTokens: m.inputTokens,
        outputTokens: m.outputTokens,
        kostenEuro: mikroZuEuro(m.kostenMikro),
      }));

      return {
        kunde: kunde || {
          mandantId,
          name: mandantId,
          tarif: "—",
          warnstatus: "hinweis",
          aufrufe: verbrauch?.aufrufe ?? 0,
          creditsVerbraucht: verbrauch?.creditsVerbraucht ?? 0,
          kalkulierteKostenEuro: mikroZuEuro(verbrauch?.kostenIstMikro ?? 0),
          kostenEuro: mikroZuEuro(verbrauch?.kostenIstMikro ?? 0),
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
      const kalkulierteApiKostenEuro = typeof uebersicht?.kostenGesamtEuro === "number"
        ? uebersicht.kostenGesamtEuro
        : mikroZuEuro(uebersicht?.kostenIstMikro ?? 0);
      const aufrufe = uebersicht?.aufrufeGesamt ?? 0;
      const erfolgreich = uebersicht?.erfolgreicheAufrufe ?? 0;
      const fehler = uebersicht?.fehlgeschlageneAufrufe ?? 0;
      const fehlerquoteProzent = aufrufe > 0 ? Math.round((fehler / aufrufe) * 1000) / 10 : null;
      const kostenProAufrufEuro = aufrufe > 0 && kalkulierteApiKostenEuro !== null
        ? Math.round((kalkulierteApiKostenEuro / aufrufe) * 1_000_000) / 1_000_000
        : null;
      const kostenProKundeEuro = aktiveKunden.length > 0 && kalkulierteApiKostenEuro !== null
        ? Math.round((kalkulierteApiKostenEuro / aktiveKunden.length) * 100) / 100
        : null;
      const bs = budgetSchutzAus(budgetStatus);
      const monatsBudget = typeof bs.effektivesMonatsBudgetEuro === "number" && bs.effektivesMonatsBudgetEuro > 0
        ? bs.effektivesMonatsBudgetEuro
        : null;
      const globalBudgetRestEuro = monatsBudget !== null && kalkulierteApiKostenEuro !== null
        ? Math.round((monatsBudget - kalkulierteApiKostenEuro) * 100) / 100
        : null;
      const deckungsbeitragEuro = erwarteterMonatsumsatzNettoEuro !== null && kalkulierteApiKostenEuro !== null
        ? Math.round((erwarteterMonatsumsatzNettoEuro - kalkulierteApiKostenEuro) * 100) / 100
        : null;
      const apiKostenQuoteProzent = erwarteterMonatsumsatzNettoEuro !== null && erwarteterMonatsumsatzNettoEuro > 0 && kalkulierteApiKostenEuro !== null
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
      const monatsendPrognoseEuro = istLaufenderMonat && kalkulierteApiKostenEuro !== null && tagNr > 0
        ? Math.round(((kalkulierteApiKostenEuro / tagNr) * tageImMon) * 100) / 100
        : null;

      const kostenNachTarifMap = new Map();
      const topKosten = [];
      const margListe = [];
      for (const k of liste) {
        if (k.tarif && k.tarif !== "—") {
          kostenNachTarifMap.set(k.tarif, (kostenNachTarifMap.get(k.tarif) || 0) + (k.kalkulierteKostenEuro || 0));
        }
        if (typeof k.kalkulierteKostenEuro === "number") topKosten.push({ label: k.mandantId, kostenEuro: k.kalkulierteKostenEuro });
        if (typeof k.deckungsbeitragEuro === "number") margListe.push({ label: k.mandantId, margeEuro: k.deckungsbeitragEuro });
      }

      const diagramme = {
        umsatzVsApi: erwarteterMonatsumsatzNettoEuro !== null || kalkulierteApiKostenEuro !== null
          ? [{ label: uebersicht?.monat || berlinMonatAusMs(ms), umsatzEuro: erwarteterMonatsumsatzNettoEuro ?? 0, apiKostenEuro: kalkulierteApiKostenEuro ?? 0 }]
          : [],
        taeglicheKosten: (uebersicht?.nachTag || []).map((t) => ({ label: t.datum.slice(5), datum: t.datum, kostenEuro: mikroZuEuro(t.kostenMikro) })),
        monatlicheKosten: (uebersicht?.nachMonat || []).map((m) => ({ label: m.monat, monat: m.monat, kostenEuro: mikroZuEuro(m.kostenMikro) })),
        creditsVsKontingent: creditsGebuchtGesamt !== null
          ? [{ label: uebersicht?.monat || berlinMonatAusMs(ms), verbraucht: creditsVerbrauchtGesamt, kontingent: creditsGebuchtGesamt }]
          : [],
        kostenNachTarif: [...kostenNachTarifMap.entries()].map(([t, w]) => ({ label: t, tarif: t, kostenEuro: Math.round(w * 10000) / 10000 })),
        kostenNachFunktion: (uebersicht?.nachFunktion || []).map((f) => ({ label: f.funktion, funktion: f.id, kostenEuro: mikroZuEuro(f.kostenMikro) })),
        kostenNachModell: (uebersicht?.nachModell || []).map((m) => ({ label: m.modell, modell: m.modell, kostenEuro: mikroZuEuro(m.kostenMikro) })),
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
          kostenEuro: mikroZuEuro(mikro),
        })),
        centricVsGoogle: googleSync && bestaetigteGoogleKostenEuro !== null
          ? [{ label: uebersicht?.monat || berlinMonatAusMs(ms), centricEuro: kalkulierteApiKostenEuro ?? 0, googleEuro: bestaetigteGoogleKostenEuro }]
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
      const zusatzKunden = Math.max(0, Math.min(10_000, Math.round(Number(eingabe?.zusatzKunden) || 0)));
      const mix = istObjekt(eingabe?.mix) ? eingabe.mix : { intelligence: 50, plus: 35, max: 15 };
      const bs = budgetSchutzAus(basisDaten);
      const basisEingabe = {
        globalesMonatsbudgetMikroEuro: euroZuMikro(bs.effektivesMonatsBudgetEuro),
        googleProjektobergrenzeMikroEuro: euroZuMikro(bs.projektObergrenzeEuro),
        fensterBudgetMikroEuro: euroZuMikro(bs.fensterBudgetEuro) ?? 0,
        verfuegbaresGuthabenMikroEuro: euroZuMikro(basisDaten?.guthaben?.verfuegbarGesichertEuro ?? basisDaten?.verfuegbaresGuthabenEuro),
        guthabenBestaetigt: Boolean(basisDaten?.guthaben && typeof basisDaten.guthaben.verfuegbarGesichertMikro === "number"),
        entwicklungsReserveMikroEuro: euroZuMikro(basisDaten?.guthaben?.entwicklungsReserveEuro ?? basisDaten?.entwicklungsReserveEuro),
        kunden: Array.isArray(basisDaten?.kundenListe) ? basisDaten.kundenListe : [],
      };
      const sim = kapazitaetsSimulation(basisEingabe, [{
        id: "betreiber_eingabe",
        name: "Betreibersimulation",
        mix,
        schritte: [zusatzKunden > 0 ? zusatzKunden : 1],
      }]);
      const sz = Array.isArray(sim?.szenarien) ? sim.szenarien[0] : (Array.isArray(sim) ? sim[0] : null);
      const stufe = sz && sz.gueltig && sz.stufen[0] ? sz.stufen[0] : null;
      const zusatzApiBudgetEuro = stufe ? mikroZuEuro(stufe.zusaetzlichesBudgetMikroEuro) : null;
      const zusatzUmsatzNettoEuro = stufe ? mikroZuEuro(stufe.zusaetzlicherUmsatzNettoMikroEuro) : null;
      const zusatzDeckungsbeitragEuro = zusatzUmsatzNettoEuro !== null && zusatzApiBudgetEuro !== null
        ? Math.round((zusatzUmsatzNettoEuro - zusatzApiBudgetEuro) * 100) / 100
        : null;
      const deckung = stufe && zusatzKunden > 0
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
      const erg = await uebernehmeGoogleImport(
        store,
        typeof unterSperre === "function" ? unterSperre : (standardOpts.unterSperre || noOpSperre),
        csv,
        {
          format: format === "json" ? "json" : (format === "csv" ? "csv" : "auto"),
          dateiname: dateiname || undefined,
          erwarteteImportId: importId || undefined,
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
      return {
        ...erg,
        uebernommen: !erg.idempotentUebersprungen,
        zeilenAnzahl: erg.neueZeilenAnzahl ?? 0,
      };
    },

    async googleAbgleichStatusLesen({ store, zeitraum, von, bis, verbrauch = null, jetzt }) {
      const ms = jetztMs(jetzt);
      const zr = zeitraumAufloesen(zeitraum, von, bis, ms);
      const stand = await ladeGoogleImportStand(store, { zeitraum: zr });
      const internMikro = typeof verbrauch?.kostenIstMikro === "number" ? verbrauch.kostenIstMikro : null;
      const reserviertMikro = typeof verbrauch?.kostenReserviertMikro === "number" ? verbrauch.kostenReserviertMikro : null;
      const normTokens = verbrauch?.tokens
        ? {
          eingabe: verbrauch.tokens.eingabeToken ?? verbrauch.tokens.eingabe ?? 0,
          ausgabe: verbrauch.tokens.ausgabeToken ?? verbrauch.tokens.ausgabe ?? 0,
          thinking: verbrauch.tokens.thinkingToken ?? verbrauch.tokens.thinking ?? 0,
          gecacht: verbrauch.tokens.cacheToken ?? verbrauch.tokens.gecacht ?? 0,
          gesamt: verbrauch.tokens.gesamt ?? ((verbrauch.tokens.eingabeToken ?? 0) + (verbrauch.tokens.ausgabeToken ?? 0)),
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
            ? Math.max(0, Number(eingabe.gesamtGuthabenEuro) - Number(eingabe.verbrauchBisherEuro))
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
      verbrauch,
      kunden,
      guthaben,
      budgetStatus,
      googleAbgleich = null,
      wirtschaftlichkeit = null,
      p1Warnung = null,
      jetzt,
    }) {
      const ms = jetztMs(jetzt);
      const standIso = new Date(ms).toISOString();
      const istMikro = typeof verbrauch?.kostenIstMikro === "number" ? verbrauch.kostenIstMikro : 0;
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
        verbrauchtMikroEuro: euroZuMikro(k.kalkulierteKostenEuro) ?? 0,
      }));
      const summeGebuchteBudgetsMikroEuro = kundenFuerAnalyse.reduce((s, k) => s + (k.budgetMikroEuro || 0), 0);
      const maxRestRisikoMikroEuro = kundenFuerAnalyse.reduce(
        (s, k) => s + Math.max(0, (k.budgetMikroEuro || 0) - k.verbrauchtMikroEuro),
        0,
      );

      const bewertung = achtEbenenBewerten({
        kundencredits: kunden?.gesamt
          ? { verbraucht: kunden.gesamt.creditsVerbraucht, limit: kunden.gesamt.creditsGebucht, quelle: "zuordnung" }
          : null,
        kundenApiBudget: kunden?.gesamt
          ? { verbrauchtMikroEuro: kunden.gesamt.kostenIstMikro, limitMikroEuro: kunden.gesamt.apiBudgetMikro, quelle: "zuordnung" }
          : null,
        globalesTagesbudget: tagesLimitMikro !== null
          ? { verbrauchtMikroEuro: null, limitMikroEuro: tagesLimitMikro, quelle: "env" }
          : null,
        globalesMonatsbudget: monatsLimitMikro !== null
          ? { verbrauchtMikroEuro: istMikro, limitMikroEuro: monatsLimitMikro, quelle: "env" }
          : null,
        rollierendes10MinBudget: fensterLimitMikro !== null
          ? { verbrauchtMikroEuro: null, limitMikroEuro: fensterLimitMikro, quelle: "env" }
          : null,
        googleProjektobergrenze: projektLimitMikro !== null
          ? { verbrauchtMikroEuro: istMikro, limitMikroEuro: projektLimitMikro, quelle: "env" }
          : null,
        verfuegbaresGuthaben: guthabenMikro !== null
          ? { verfuegbarMikroEuro: guthabenMikro, benoetigtMikroEuro: summeGebuchteBudgetsMikroEuro, bestaetigt: true, quelle: guthaben?.quelle || "snapshot" }
          : null,
        entwicklungsreserve: reserveLimitMikro !== null
          ? { verbrauchtMikroEuro: 0, limitMikroEuro: reserveLimitMikro, getrenntVonKundenpool: true, quelle: guthaben?.quelle || "snapshot" }
          : null,
        standIso,
      });

      const kapazitaet = kapazitaetsAnalyse({
        kunden: kundenFuerAnalyse,
        globalesMonatsbudgetMikroEuro: monatsLimitMikro,
        googleProjektobergrenzeMikroEuro: projektLimitMikro,
        fensterBudgetMikroEuro: fensterLimitMikro ?? 0,
        verfuegbaresGuthabenMikroEuro: guthabenMikro,
        guthabenBestaetigt: guthabenMikro !== null,
        entwicklungsReserveMikroEuro: reserveLimitMikro,
        offeneReservierungenMikroEuro: typeof verbrauch?.kostenReserviertMikro === "number" ? verbrauch.kostenReserviertMikro : 0,
        jetztMs: ms,
      });

      const rohWarnungen = betreiberWarnungenBerechnen({
        jetztMs: ms,
        fehler: {
          gesamtAufrufe: verbrauch?.aufrufeGesamt ?? 0,
          fehlerAufrufe: verbrauch?.fehlgeschlageneAufrufe ?? 0,
        },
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
            maxRestRisikoMikroEuro,
            entwicklungsReserveMikroEuro: reserveLimitMikro ?? 0,
            entwicklungsReserveVerbrauchtMikroEuro: 0,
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
        text: w.beschreibung || w.empfehlung || "",
        empfehlung: w.empfehlung || "",
        zeitpunkt: standIso,
      }));
      const effektiveP1Warnung = p1Warnung !== null
        ? p1Warnung
        : (wirtschaftlichkeit !== null
          ? (wirtschaftlichkeit.p1Warnung || null)
          : p1WarnungAusAnalyse(analysiereWirtschaftlichkeit({})));
      if (effektiveP1Warnung && !warnungen.some((w) => w.code === "CREDIT_ERREICHBARKEIT_P1")) {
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

      return {
        ebenenBewertung: bewertung,
        budgetEbenen: budgetEbenenZuUi(bewertung, budgetStatus),
        kapazitaet: {
          ...kapazitaet,
          restKunden: kapazitaet?.nochBuchbareTarife?.intelligence ?? null,
        },
        warnungen,
        alarmNachrichten,
      };
    },
  };

  return {
    verbrauchSpeicher,
    kundenZuordnung,
    wirtschaftlichkeit,
    googleAbgleich,
    guthabenStatus,
    budgetUeberwachung,
  };
}

const standardDienst = erzeugeAdapter();

export const verbrauchSpeicher = standardDienst.verbrauchSpeicher;
export const kundenZuordnung = standardDienst.kundenZuordnung;
export const wirtschaftlichkeit = standardDienst.wirtschaftlichkeit;
export const googleAbgleich = standardDienst.googleAbgleich;
export const guthabenStatus = standardDienst.guthabenStatus;
export const budgetUeberwachung = standardDienst.budgetUeberwachung;
export const erzeugeKiKostenDienst = erzeugeAdapter;
