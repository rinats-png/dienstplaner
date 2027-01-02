/* ==========================================================================
   INTELLIGENCE-MONITORING — KUNDEN-, VERTRAGS- & TARIFZUORDNUNG (W-KIM-02)

   Reines Analyse- und Gate-Modul unterhalb von `server/lib/intelligence/monitoring/`.
   STRANG C: KEINE Importe aus `gateway/`, `anbieter-live.mjs`,
   `http-transport.mjs`, `gemini-laufzeit.mjs`, `gemini-katalog.mjs` oder
   `gemini-status.mjs`. Kein Netz, kein Dateisystem, kein `process.env`.

   Grundsätze:
   - Wiederverwendung ausschließlich von `intelligence-buchung.mjs`, `preise.mjs`
     und `credits-vorgaben.mjs` — keine zweite Preistabelle, keine erfundenen
     API-Budgets für nicht freigegebene 2027-Tarife (fail-closed `null`).
   - Strikt ganzzahlige Mikroeuro-Arithmetik (`MIKRO_JE_EURO = 1_000_000`).
   - Keine personenbezogenen Daten, keine Klarnamen, keine Prompts, keine
     Zugangsdaten in irgendeiner Ausgabe.
   - Strikte Trennung von zahlenden Kunden (`kunde`) und Test-/Pilot-/Demo-/
     Entwicklungs-Betrieben.
   - Ehrliche Lücken: fehlende Rechnungen -> `null`; fehlende Einzelaufrufe bei
     `zaehlerStand > 0` -> `historischeLuecken`; zu wenig Historie ->
     Prognose/ETA `null`.
   ========================================================================== */

import { createHash } from "node:crypto";
import {
  intelligenceImMonat,
  intelligenceBuchung,
  kiBuchungAuswerten,
} from "../../intelligence-buchung.mjs";
import {
  preisversion,
  preisversionFuer,
  preisversionBekannt,
} from "../../preise.mjs";
import {
  MIKRO_JE_EURO,
  WARNSTUFEN_2027,
} from "../credits-vorgaben.mjs";
import { PRAXISTEST_MANDANT_PRAEFIX_RE } from "./praxistest-budget.mjs";

export const BERLIN_ZEITZONE = "Europe/Berlin";
export const KATEGORIEN = Object.freeze(["kunde", "pilot", "test", "demo", "entwicklung"]);
export const NICHT_KUNDEN_PFADE = Object.freeze(["test", "pilot", "entwicklung"]);
export const WARNSTATUS_LISTE = Object.freeze([
  "ok",
  "75",
  "90",
  "100",
  "negativ_db",
  "nicht_gebucht",
  "gesperrt",
]);

const MUSTER_MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
const MUSTER_TAG = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MUSTER_HASH16 = /^[0-9a-f]{16}$/;
const INTEL_POSITIONS_ARTEN = new Set([
  "intelligence",
  "creditZusatzpaket",
  "creditNachbuchung",
  "nachbuchung",
]);

const istObjekt = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x);
const ganzNichtNegativ = (x) => Number.isSafeInteger(x) && x >= 0;

const bereinigeId = (x, fallback = null) => {
  if (typeof x !== "string") return fallback;
  const s = x.trim();
  if (!s || s.length > 160) return fallback;
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i);
    if (code < 32 || code === 127) return fallback;
  }
  return s;
};

const euroZuMikro = (euro) => {
  if (typeof euro !== "number" || !Number.isFinite(euro)) return null;
  const mikro = Math.round(euro * MIKRO_JE_EURO);
  return Number.isSafeInteger(mikro) ? mikro : null;
};

const centZuMikro = (cent) => {
  if (!Number.isSafeInteger(cent)) return null;
  const mikro = cent * 10_000;
  return Number.isSafeInteger(mikro) ? mikro : null;
};

const divRundenBig = (zaehler, nenner) => {
  const n = BigInt(nenner);
  if (n <= 0n) return null;
  const z = BigInt(zaehler);
  const negativ = z < 0n;
  const abs = negativ ? -z : z;
  const erg = (abs + n / 2n) / n;
  const num = Number(negativ ? -erg : erg);
  return Number.isSafeInteger(num) ? num : null;
};

const divAufrundenBig = (zaehler, nenner) => {
  const n = BigInt(nenner);
  if (n <= 0n) return null;
  const z = BigInt(zaehler);
  if (z <= 0n) return 0;
  const erg = (z + n - 1n) / n;
  const num = Number(erg);
  return Number.isSafeInteger(num) ? num : null;
};

const prozentZwei = (teil, gesamt) => {
  if (typeof teil !== "number" || typeof gesamt !== "number" || !Number.isFinite(teil) || !Number.isFinite(gesamt) || gesamt <= 0) {
    return null;
  }
  return Math.round((teil / gesamt) * 10_000) / 100;
};

const tiefFreeze = (wert) => {
  if (wert && typeof wert === "object") {
    for (const v of Object.values(wert)) tiefFreeze(v);
    Object.freeze(wert);
  }
  return wert;
};

/**
 * Erzeugt den 16-stelligen SHA-256-Betriebsschlüssel passend zu `ki:zaehler:roll`
 * (identisch zur Hash-Ableitung in der Zählerperspektive, ohne `gateway/`-Import).
 * @param {string} betriebId
 * @returns {string}
 */
export function betriebHashFuer(betriebId) {
  if (typeof betriebId !== "string" || !betriebId) {
    throw new TypeError("betriebId muss eine nicht-leere Zeichenkette sein.");
  }
  return createHash("sha256").update(["b", betriebId].join("\u0001")).digest("hex").slice(0, 16);
}

/**
 * Erzeugt die 12-stellige SHA-256-Betriebskennung passend zu `ev.betriebHash`
 * aus `gateway/audit.mjs` (lokal berechnet, ohne `gateway/`-Import).
 * @param {string} raum
 * @param {number} betriebIndex
 * @returns {string | null}
 */
export function auditBetriebKennungFuer(raum, betriebIndex) {
  if (typeof raum !== "string" || !raum || !Number.isInteger(betriebIndex) || betriebIndex < 0) {
    return null;
  }
  return createHash("sha256").update(`centric-ki-audit|${raum}|${betriebIndex}`).digest("hex").slice(0, 12);
}

const BERLIN_TAG_FORMAT = new Intl.DateTimeFormat("en-CA", {
  timeZone: BERLIN_ZEITZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * Formatiert einen Unix-Zeitstempel (ms) als Kalendertag `JJJJ-MM-TT` in `Europe/Berlin`.
 * @param {number} [ms]
 * @returns {string}
 */
export function berlinTagAusMs(ms = Date.now()) {
  if (typeof ms !== "number" || !Number.isFinite(ms)) {
    throw new TypeError("Zeitstempel muss eine endliche Zahl sein.");
  }
  const teile = BERLIN_TAG_FORMAT.formatToParts(new Date(ms));
  const jahr = teile.find((t) => t.type === "year")?.value;
  const monat = teile.find((t) => t.type === "month")?.value;
  const tag = teile.find((t) => t.type === "day")?.value;
  const iso = `${jahr}-${monat}-${tag}`;
  if (!MUSTER_TAG.test(iso)) throw new Error("Europe/Berlin-Datum konnte nicht ermittelt werden.");
  return iso;
}

/**
 * Formatiert einen Unix-Zeitstempel (ms) als Monat `JJJJ-MM` in `Europe/Berlin`.
 * @param {number} [ms]
 * @returns {string}
 */
export function berlinMonatAusMs(ms = Date.now()) {
  return berlinTagAusMs(ms).slice(0, 7);
}

const tageImMonat = (monat) => {
  const j = Number(monat.slice(0, 4));
  const m = Number(monat.slice(5, 7));
  return new Date(Date.UTC(j, m, 0)).getUTCDate();
};

const vormonatVon = (monat) => {
  const j = Number(monat.slice(0, 4));
  const m = Number(monat.slice(5, 7));
  const d = new Date(Date.UTC(j, m - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

const vortagVon = (tag) => {
  const [j, m, t] = tag.split("-").map(Number);
  const d = new Date(Date.UTC(j, m - 1, t - 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
};

const datumGueltigIso = (tag) => {
  if (typeof tag !== "string" || !MUSTER_TAG.test(tag)) return false;
  const [j, m, t] = tag.split("-").map(Number);
  const d = new Date(Date.UTC(j, m - 1, t));
  return d.getUTCFullYear() === j && d.getUTCMonth() === m - 1 && d.getUTCDate() === t;
};

function hatAktivenBezahltTarifLokal(mandant, monat = null) {
  if (!istObjekt(mandant)) return false;
  const zielMonat = typeof monat === "string" && MUSTER_MONAT.test(monat) ? monat : berlinMonatAusMs(Date.now());
  const aus = kiBuchungAuswerten(mandant, zielMonat);
  if (aus.quelle === "preisgestaltung") {
    return Number.isSafeInteger(aus.creditsGesamt) && aus.creditsGesamt > 0
      && Number.isSafeInteger(aus.budgetMikroEuro) && aus.budgetMikroEuro > 0;
  }
  return false;
}

/**
 * Klassifiziert einen Betrieb strikt und konservativ (`kunde` als Fail-Closed-Standard).
 * @param {any} mandant
 * @param {string | null} [monat]
 * @returns {"kunde"|"pilot"|"test"|"demo"|"entwicklung"}
 */
export function ermittleKategorie(mandant, monat = null) {
  if (!istObjekt(mandant)) return "kunde";
  let explizitKunde = false;
  for (const feld of [mandant.kategorie, mandant.mandantTyp, mandant.typ]) {
    if (typeof feld === "string") {
      const n = feld.trim().toLowerCase();
      if (KATEGORIEN.includes(n)) {
        if (n === "kunde") {
          explizitKunde = true;
          break;
        }
        return /** @type {any} */ (n);
      }
    }
  }
  const idRoh = typeof mandant.id === "string"
    ? mandant.id.trim()
    : (typeof mandant.mandantId === "string" ? mandant.mandantId.trim() : "");
  if (idRoh && PRAXISTEST_MANDANT_PRAEFIX_RE.test(idRoh)) return "test";
  if (mandant.istEntwicklung === true || mandant.entwicklungsbetrieb === true) return "entwicklung";
  if (mandant.istDemo === true || mandant.demobetrieb === true || mandant.demo === true) return "demo";
  if (mandant.istTest === true) return "test";
  if (mandant.testbetrieb === true) return "test";
  if (mandant.istPilot === true || mandant.pilotbetrieb === true || mandant.pilot === true) return "pilot";
  const hatPgPilot = istObjekt(mandant.preisgestaltung)
    && istObjekt(mandant.preisgestaltung.pilot)
    && datumGueltigIso(mandant.preisgestaltung.pilot.seit)
    && typeof mandant.preisgestaltung.pilot.von === "string" && mandant.preisgestaltung.pilot.von.trim() !== ""
    && typeof mandant.preisgestaltung.pilot.grund === "string" && mandant.preisgestaltung.pilot.grund.trim() !== "";
  if (hatPgPilot && !hatAktivenBezahltTarifLokal(mandant, monat)) return "pilot";
  if (explizitKunde) return "kunde";
  return "kunde";
}

const istVertragGesperrt = (m) => {
  if (!istObjekt(m)) return false;
  if (m.gesperrt === true || m.intelligenceGesperrt === true) return true;
  if (typeof m.status === "string" && m.status.trim().toLowerCase() === "gesperrt") return true;
  if (typeof m.vertragsStatus === "string" && m.vertragsStatus.trim().toLowerCase() === "gesperrt") return true;
  const b = intelligenceBuchung(m);
  if (b && b.gesperrt === true) return true;
  return false;
};

function pruefeBuchungDetail(mandant, monat) {
  if (!istObjekt(mandant) || typeof monat !== "string" || !MUSTER_MONAT.test(monat)) {
    return {
      status: "ungueltig",
      grund: "eingabe_ungueltig",
      versionId: null,
      g: null,
      zeitraum: null,
      hatFrueher: false,
      tarifwechselImMonat: false,
      gekuendigtZum: null,
      erwarteterUmsatzMikro: 0,
    };
  }
  if (istVertragGesperrt(mandant)) {
    const versionKandidat = (() => {
      try {
        const vid = preisversionFuer(mandant, monat);
        return preisversionBekannt(vid) ? vid : null;
      } catch {
        return null;
      }
    })();
    return {
      status: "gesperrt",
      grund: "vertrag_gesperrt",
      versionId: versionKandidat,
      g: null,
      zeitraum: null,
      hatFrueher: false,
      tarifwechselImMonat: false,
      gekuendigtZum: null,
      erwarteterUmsatzMikro: 0,
    };
  }

  const b = intelligenceBuchung(mandant);
  const frueher = b && Array.isArray(b.frueher) ? b.frueher.filter(istObjekt) : [];
  const hatFrueher = frueher.length > 0;
  const auswertung = kiBuchungAuswerten(mandant, monat);

  if (auswertung.quelle === "keine") {
    return {
      status: "nicht_gebucht",
      grund: "nicht_gebucht",
      versionId: null,
      g: null,
      zeitraum: null,
      hatFrueher,
      tarifwechselImMonat: false,
      gekuendigtZum: null,
      erwarteterUmsatzMikro: 0,
    };
  }
  if (auswertung.quelle === "legacy") {
    return {
      status: "nicht_gebucht",
      grund: "legacy_ohne_budget_freigabe",
      versionId: null,
      g: null,
      zeitraum: null,
      hatFrueher,
      tarifwechselImMonat: false,
      gekuendigtZum: null,
      erwarteterUmsatzMikro: 0,
    };
  }

  let versionId = null;
  let g = null;
  let v = null;
  try {
    if (mandant.preisversion !== undefined && mandant.preisversion !== null && !preisversionBekannt(mandant.preisversion)) {
      return {
        status: "nicht_gebucht",
        grund: "preisversion_unbekannt",
        versionId: null,
        g: null,
        zeitraum: null,
        hatFrueher,
        tarifwechselImMonat: false,
        gekuendigtZum: null,
        erwarteterUmsatzMikro: 0,
      };
    }
    versionId = preisversionFuer(mandant, monat);
    if (!preisversionBekannt(versionId)) {
      return {
        status: "nicht_gebucht",
        grund: "preisversion_unbekannt",
        versionId: null,
        g: null,
        zeitraum: null,
        hatFrueher,
        tarifwechselImMonat: false,
        gekuendigtZum: null,
        erwarteterUmsatzMikro: 0,
      };
    }
    v = preisversion(versionId);
    g = intelligenceImMonat(versionId, mandant, monat);
  } catch {
    return {
      status: "ungueltig",
      grund: "buchung_ungueltig",
      versionId: null,
      g: null,
      zeitraum: null,
      hatFrueher,
      tarifwechselImMonat: false,
      gekuendigtZum: null,
      erwarteterUmsatzMikro: 0,
    };
  }

  if (!g) {
    // Ursache exakt unterscheiden (abgelaufen / noch nicht gestartet / ungültig)
    const zeitraeume = b ? [b, ...frueher] : [];
    const hatZukunft = zeitraeume.some((z) => typeof z.ab === "string" && MUSTER_MONAT.test(z.ab) && z.ab > monat);
    const hatVergangen = zeitraeume.some((z) => typeof z.bis === "string" && MUSTER_MONAT.test(z.bis) && z.bis < monat);
    if (hatVergangen && !hatZukunft) {
      return {
        status: "abgelaufen",
        grund: "buchung_abgelaufen",
        versionId,
        g: null,
        zeitraum: null,
        hatFrueher,
        tarifwechselImMonat: false,
        gekuendigtZum: null,
        erwarteterUmsatzMikro: 0,
      };
    }
    if (hatZukunft && !hatVergangen) {
      return {
        status: "nicht_gestartet",
        grund: "buchung_nicht_gestartet",
        versionId,
        g: null,
        zeitraum: null,
        hatFrueher,
        tarifwechselImMonat: false,
        gekuendigtZum: null,
        erwarteterUmsatzMikro: 0,
      };
    }
    return {
      status: "nicht_gebucht",
      grund: "buchung_ungueltig",
      versionId,
      g: null,
      zeitraum: null,
      hatFrueher,
      tarifwechselImMonat: false,
      gekuendigtZum: null,
      erwarteterUmsatzMikro: 0,
    };
  }

  const zeitraum = [b, ...frueher].find((z) => istObjekt(z) && typeof z.ab === "string" && MUSTER_MONAT.test(z.ab)
    && monat >= z.ab && (z.bis === undefined || monat <= z.bis)) || null;
  const vormonat = vormonatVon(monat);
  const tarifwechselImMonat = Boolean(zeitraum && zeitraum.ab === monat && frueher.some((z) =>
    typeof z.bis === "string" && z.bis === vormonat && z.tarif !== zeitraum.tarif));
  const gekuendigtZum = zeitraum && typeof zeitraum.bis === "string" && MUSTER_MONAT.test(zeitraum.bis)
    ? zeitraum.bis
    : null;

  if (auswertung.gesperrt || g.creditsGesamt === null || g.creditsGesamt <= 0 || g.budgetMikroEuro === null || g.budgetMikroEuro <= 0) {
    return {
      status: "nicht_gebucht",
      grund: g.budgetMikroEuro === null ? "budget_nicht_freigegeben" : "buchung_ungueltig",
      versionId,
      g,
      zeitraum,
      hatFrueher,
      tarifwechselImMonat,
      gekuendigtZum,
      erwarteterUmsatzMikro: 0,
    };
  }

  // Vertraglicher Intelligence-Nettoumsatz in Ganzzahl-Mikroeuro (nicht rabattfähig!)
  let erwarteterUmsatzMikro = euroZuMikro(g.preis) ?? 0;
  if (g.zusatzpakete > 0 && v && v.creditZusatzpaket) {
    erwarteterUmsatzMikro += g.zusatzpakete * (euroZuMikro(v.creditZusatzpaket.preis) ?? 0);
  }
  if (Array.isArray(g.nachbuchungen) && v && Array.isArray(v.creditNachbuchungen)) {
    for (const nb of g.nachbuchungen) {
      const kat = v.creditNachbuchungen.find((k) => k.id === nb.id);
      if (kat) erwarteterUmsatzMikro += nb.menge * (euroZuMikro(kat.preis) ?? 0);
    }
  }

  const status = gekuendigtZum === monat ? "gekuendigt_zum_monat" : "aktiv";
  return {
    status,
    grund: "gebucht",
    versionId,
    g,
    zeitraum,
    hatFrueher,
    tarifwechselImMonat,
    gekuendigtZum,
    erwarteterUmsatzMikro,
  };
}

/**
 * Fail-closed-Prüfung, ob ein Betrieb im Monat kostenpflichtig Intelligence
 * aufrufen darf. Ungebuchte Kunden werden immer abgelehnt — auch wenn der
 * Aufrufer `kategorie: "test" | "pilot" | "entwicklung"` angibt. Nur Betriebe,
 * die selbst ausdrücklich als `test | pilot | entwicklung` geführt werden UND
 * über denselben expliziten Pfad angefragt werden, sind ohne Buchung zulässig.
 *
 * @param {any} mandant
 * @param {string} monat `JJJJ-MM`
 * @param {{ kategorie?: string, verbrauchCredits?: number, kostenIstMikro?: number, kostenReserviertMikro?: number }} [opt]
 */
export function darfKostenpflichtigAufrufen(mandant, monat, opt = {}) {
  if (!istObjekt(mandant) || typeof monat !== "string" || !MUSTER_MONAT.test(monat)) {
    return Object.freeze({
      erlaubt: false,
      grund: "eingabe_ungueltig",
      zuordnungStatus: "ungueltig",
      kategorie: null,
      kostenpflichtig: false,
      tarif: null,
      preisversion: null,
      creditsGebucht: null,
      apiBudgetMikro: null,
    });
  }
  const o = istObjekt(opt) ? opt : {};
  const tenantKat = ermittleKategorie(mandant);
  if (o.kategorie !== undefined) {
    if (typeof o.kategorie !== "string" || !KATEGORIEN.includes(o.kategorie)) {
      return Object.freeze({
        erlaubt: false,
        grund: "kategorie_ungueltig",
        zuordnungStatus: "ungueltig",
        kategorie: tenantKat,
        kostenpflichtig: tenantKat === "kunde",
        tarif: null,
        preisversion: null,
        creditsGebucht: null,
        apiBudgetMikro: null,
      });
    }
    if (o.kategorie !== tenantKat) {
      return Object.freeze({
        erlaubt: false,
        grund: "kategorie_konflikt",
        zuordnungStatus: istVertragGesperrt(mandant) ? "gesperrt" : "nicht_gebucht",
        kategorie: tenantKat,
        kostenpflichtig: tenantKat === "kunde",
        tarif: null,
        preisversion: null,
        creditsGebucht: null,
        apiBudgetMikro: null,
      });
    }
  }

  const detail = pruefeBuchungDetail(mandant, monat);
  if (detail.status === "gesperrt") {
    return Object.freeze({
      erlaubt: false,
      grund: "vertrag_gesperrt",
      zuordnungStatus: "gesperrt",
      kategorie: tenantKat,
      kostenpflichtig: false,
      tarif: null,
      preisversion: detail.versionId,
      creditsGebucht: null,
      apiBudgetMikro: null,
    });
  }

  const buchungAktiv = detail.status === "aktiv" || detail.status === "gekuendigt_zum_monat";
  if (buchungAktiv && detail.g) {
    const crCheck = o.verbrauchCredits === undefined ? 0 : o.verbrauchCredits;
    const istCheck = o.kostenIstMikro === undefined ? 0 : o.kostenIstMikro;
    const resCheck = o.kostenReserviertMikro === undefined ? 0 : o.kostenReserviertMikro;
    if (!ganzNichtNegativ(crCheck) || !ganzNichtNegativ(istCheck) || !ganzNichtNegativ(resCheck)) {
      return Object.freeze({
        erlaubt: false,
        grund: "verbrauch_ungueltig",
        zuordnungStatus: detail.status,
        kategorie: tenantKat,
        kostenpflichtig: tenantKat === "kunde",
        tarif: detail.g.tarif,
        preisversion: detail.versionId,
        creditsGebucht: detail.g.creditsGesamt,
        apiBudgetMikro: detail.g.budgetMikroEuro,
      });
    }
    if (crCheck >= detail.g.creditsGesamt) {
      return Object.freeze({
        erlaubt: false,
        grund: "credits_erschoepft",
        zuordnungStatus: detail.status,
        kategorie: tenantKat,
        kostenpflichtig: tenantKat === "kunde",
        tarif: detail.g.tarif,
        preisversion: detail.versionId,
        creditsGebucht: detail.g.creditsGesamt,
        apiBudgetMikro: detail.g.budgetMikroEuro,
      });
    }
    if (istCheck + resCheck >= detail.g.budgetMikroEuro) {
      return Object.freeze({
        erlaubt: false,
        grund: "budget_erschoepft",
        zuordnungStatus: detail.status,
        kategorie: tenantKat,
        kostenpflichtig: tenantKat === "kunde",
        tarif: detail.g.tarif,
        preisversion: detail.versionId,
        creditsGebucht: detail.g.creditsGesamt,
        apiBudgetMikro: detail.g.budgetMikroEuro,
      });
    }
    return Object.freeze({
      erlaubt: true,
      grund: "gebucht",
      zuordnungStatus: detail.status,
      kategorie: tenantKat,
      kostenpflichtig: tenantKat === "kunde",
      tarif: detail.g.tarif,
      preisversion: detail.versionId,
      creditsGebucht: detail.g.creditsGesamt,
      apiBudgetMikro: detail.g.budgetMikroEuro,
    });
  }

  // Ungebucht / Budget nicht freigegeben: nur ausdrücklicher passender Test-/Pilot-/Entwicklungspfad
  if (NICHT_KUNDEN_PFADE.includes(tenantKat)) {
    if (o.kategorie === tenantKat) {
      return Object.freeze({
        erlaubt: true,
        grund: "ausdruecklicher_nicht_kunden_pfad",
        zuordnungStatus: tenantKat,
        kategorie: tenantKat,
        kostenpflichtig: false,
        tarif: null,
        preisversion: detail.versionId,
        creditsGebucht: null,
        apiBudgetMikro: null,
      });
    }
    return Object.freeze({
      erlaubt: false,
      grund: "expliziter_pfad_erforderlich",
      zuordnungStatus: detail.status,
      kategorie: tenantKat,
      kostenpflichtig: false,
      tarif: null,
      preisversion: detail.versionId,
      creditsGebucht: null,
      apiBudgetMikro: null,
    });
  }

  return Object.freeze({
    erlaubt: false,
    grund: detail.grund,
    zuordnungStatus: detail.status,
    kategorie: tenantKat,
    kostenpflichtig: false,
    tarif: null,
    preisversion: detail.versionId,
    creditsGebucht: null,
    apiBudgetMikro: detail.g ? detail.g.budgetMikroEuro : null,
  });
}

/* --------------------------------------------------------------------------
   HILFSFUNKTIONEN FÜR ROLLUP, ZÄHLER, RECHNUNGEN & GRUPPEN
   -------------------------------------------------------------------------- */

function rollupNormalisieren(eingabe, fallbackMonat = null) {
  if (!eingabe || typeof eingabe !== "object") return { monat: fallbackMonat, betriebe: null };
  if (eingabe instanceof Map) {
    const obj = {};
    for (const [k, v] of eingabe.entries()) obj[k] = v;
    return { monat: fallbackMonat, betriebe: obj };
  }
  if (istObjekt(eingabe.betriebe)) {
    const m = typeof eingabe.monat === "string" && MUSTER_MONAT.test(eingabe.monat)
      ? eingabe.monat
      : fallbackMonat;
    return { monat: m, betriebe: eingabe.betriebe };
  }
  if (Array.isArray(eingabe)) {
    const obj = {};
    for (const e of eingabe) {
      if (!istObjekt(e)) continue;
      const key = bereinigeId(e.betriebHash) || bereinigeId(e.key) || (e.raum && e.mandantId ? `${e.raum}:${e.mandantId}` : bereinigeId(e.mandantId));
      if (key) obj[key] = e;
    }
    return { monat: fallbackMonat, betriebe: obj };
  }
  return { monat: fallbackMonat, betriebe: eingabe };
}

function findeEintrag(mapObj, kandidaten, nurEindeutig) {
  if (!mapObj || !istObjekt(mapObj)) return null;
  for (const k of kandidaten) {
    if (!k) continue;
    if (Object.hasOwn(mapObj, k) && istObjekt(mapObj[k])) return mapObj[k];
  }
  if (nurEindeutig && Object.hasOwn(mapObj, nurEindeutig) && istObjekt(mapObj[nurEindeutig])) {
    return mapObj[nurEindeutig];
  }
  return null;
}

function rollupEintragLesen(eintrag, zielMonat, containerMonat) {
  if (!istObjekt(eintrag)) return null;
  const effMonat = typeof eintrag.monat === "string" && MUSTER_MONAT.test(eintrag.monat)
    ? eintrag.monat
    : containerMonat;
  if (effMonat && effMonat !== zielMonat) return { andererMonat: effMonat };

  const fehler = [];
  const leseGanz = (feldnamen, optional = false) => {
    for (const name of feldnamen) {
      if (eintrag[name] !== undefined && eintrag[name] !== null) {
        if (!ganzNichtNegativ(eintrag[name])) {
          fehler.push(`kosten_rollup_ungueltig:${name}`);
          return null;
        }
        return eintrag[name];
      }
    }
    return optional ? null : 0;
  };

  const kostenIstMikro = leseGanz(["kostenIstMikro", "kostenMikroEuro", "kMonat", "istMikroEuro", "gesamtKostenMikroEuro"]) ?? 0;
  const kostenReserviertMikro = leseGanz(["kostenReserviertMikro", "reserviertMikroEuro"]) ?? 0;
  const kostenUnbekanntAnzahl = leseGanz(["kostenUnbekanntAnzahl", "unbekannteKostenAnzahl"], true) ?? 0;
  const kostenReserviertBeiUnbekanntMikro = leseGanz(["kostenReserviertBeiUnbekanntMikro"], true) ?? 0;
  const creditsVerbraucht = leseGanz(["creditsVerbraucht", "creditsMonat", "crMonat", "credits"]) ?? 0;
  const aufrufe = leseGanz(["aufrufe", "einzelaufrufe", "anzahlAufrufe"], true);
  const gleichzeitigeNutzer = leseGanz(["gleichzeitigeNutzer", "aktiveNutzer", "maxGleichzeitigeNutzer"], true);

  /** @type {Record<string, { kostenIstMikro: number, credits: number, aufrufe: number }>} */
  const tageswerte = {};
  if (istObjekt(eintrag.tageswerte)) {
    for (const [tag, tw] of Object.entries(eintrag.tageswerte)) {
      if (!datumGueltigIso(tag) || !tag.startsWith(zielMonat) || !istObjekt(tw)) continue;
      const tk = tw.kostenIstMikro ?? tw.kostenMikroEuro ?? tw.kosten ?? 0;
      const tc = tw.credits ?? tw.creditsVerbraucht ?? 0;
      const ta = tw.aufrufe ?? tw.anzahl ?? 0;
      if (!ganzNichtNegativ(tk) || !ganzNichtNegativ(tc) || !ganzNichtNegativ(ta)) {
        fehler.push("kosten_rollup_tageswert_ungueltig");
        continue;
      }
      tageswerte[tag] = { kostenIstMikro: tk, credits: tc, aufrufe: ta };
    }
  }

  return {
    andererMonat: null,
    kostenIstMikro,
    kostenReserviertMikro,
    kostenUnbekanntAnzahl,
    kostenReserviertBeiUnbekanntMikro,
    creditsVerbraucht,
    aufrufe: aufrufe ?? 0,
    hatExpliziteAufrufe: aufrufe !== null,
    gleichzeitigeNutzer,
    tageswerte,
    fehler,
  };
}

function zaehlerEintragLesen(zaehlerStand, kandidaten, zielMonat, nurEindeutig) {
  if (!istObjekt(zaehlerStand) || !istObjekt(zaehlerStand.betriebe)) return null;
  const raw = findeEintrag(zaehlerStand.betriebe, kandidaten, nurEindeutig);
  if (!raw) return null;
  const istV1 = zaehlerStand.v === 1 || ("ieMonat" in raw && !("crMonat" in raw));
  const monat = typeof raw.monat === "string" && MUSTER_MONAT.test(raw.monat) ? raw.monat : null;
  if (!monat) return { fehler: "zaehler_monat_fehlt" };
  if (monat !== zielMonat) return { andererMonat: monat };
  const creditsRoh = istV1 ? raw.ieMonat : raw.crMonat;
  const kostenRoh = istV1 ? 0 : (raw.kMonat ?? 0);
  const aufrufeRoh = raw.aufrufe ?? 0;
  if (!Number.isSafeInteger(creditsRoh) || !Number.isSafeInteger(kostenRoh) || !Number.isSafeInteger(aufrufeRoh)) {
    return { fehler: "zaehler_wert_ungueltig" };
  }
  return {
    andererMonat: null,
    fehler: null,
    istV1,
    credits: Math.max(0, creditsRoh),
    kostenMikro: Math.max(0, kostenRoh),
    aufrufe: Math.max(0, aufrufeRoh),
  };
}

function betragMikroAusObj(obj, felder) {
  for (const [key, typ] of felder) {
    if (obj[key] !== undefined && obj[key] !== null) {
      if (typ === "mikro" && Number.isSafeInteger(obj[key])) return obj[key];
      if (typ === "cent" && Number.isSafeInteger(obj[key])) return centZuMikro(obj[key]);
      if (typ === "euro" && typeof obj[key] === "number" && Number.isFinite(obj[key])) return euroZuMikro(obj[key]);
      return undefined;
    }
  }
  return null;
}

function rechnungsDatenAufbereiten(rechnungen, korrekturBelege, monat) {
  if (!Array.isArray(rechnungen)) {
    return { vorhanden: false, jeSchluessel: new Map(), jeMandantFallback: new Map() };
  }
  /** @type {Map<string, { nettoMikro: number, gutschriftenMikro: number, anzahl: number }>} */
  const jeSchluessel = new Map();
  /** @type {Map<string, { nettoMikro: number, gutschriftenMikro: number, anzahl: number }>} */
  const jeMandantFallback = new Map();
  /** @type {Map<string, { schluessel: string, nurMandant: boolean, monat: string }>} */
  const rechIdZuZiel = new Map();

  const holeKonto = (map, key) => {
    if (!map.has(key)) map.set(key, { nettoMikro: 0, gutschriftenMikro: 0, anzahl: 0 });
    return map.get(key);
  };

  for (const r of rechnungen) {
    if (!istObjekt(r) || r.istEntwurf === true || r.istTestrechnung === true) continue;
    const waehrung = r.waehrung === undefined || r.waehrung === null ? "EUR" : String(r.waehrung).toUpperCase();
    if (waehrung !== "EUR") continue;
    const rMonat = typeof r.monat === "string" && MUSTER_MONAT.test(r.monat)
      ? r.monat
      : (typeof r.abrechnungsMonat === "string" && MUSTER_MONAT.test(r.abrechnungsMonat)
        ? r.abrechnungsMonat
        : (typeof r.leistungsZeitraumVon === "string" && r.leistungsZeitraumVon.length >= 7
          ? r.leistungsZeitraumVon.slice(0, 7)
          : (typeof r.ausgestelltAm === "string" && r.ausgestelltAm.length >= 7
            ? r.ausgestelltAm.slice(0, 7)
            : null)));
    if (rMonat !== monat) continue;

    let intelMikro = null;
    if (Number.isSafeInteger(r.intelligenceNettoMikroEuro)) {
      intelMikro = r.intelligenceNettoMikroEuro;
    } else if (Number.isSafeInteger(r.intelligenceNettoCent)) {
      intelMikro = centZuMikro(r.intelligenceNettoCent);
    } else if (Array.isArray(r.positionen)) {
      let summe = 0;
      let gefunden = false;
      for (const pos of r.positionen) {
        if (!istObjekt(pos)) continue;
        const posArt = pos.art ?? pos.bereich;
        if (typeof posArt !== "string" || !INTEL_POSITIONS_ARTEN.has(posArt)) continue;
        const betrag = betragMikroAusObj(pos, [
          ["nettoMikroEuro", "mikro"],
          ["nettoCent", "cent"],
          ["betragNettoCent", "cent"],
          ["nettoEuro", "euro"],
        ]);
        if (typeof betrag === "number") {
          summe += betrag;
          gefunden = true;
        }
      }
      if (!gefunden) continue;
      intelMikro = summe;
    } else if (r.bereich === "intelligence" || r.art === "intelligence" || r.istIntelligenceRechnung === true) {
      const betrag = betragMikroAusObj(r, [
        ["nettoMikroEuro", "mikro"],
        ["nettoCent", "cent"],
        ["nettoEuro", "euro"],
      ]);
      if (typeof betrag !== "number") continue;
      intelMikro = betrag;
    } else if (r.art === "gutschrift" || r.art === "storno") {
      // Nur wenn ausdrücklich Intelligence-Gutschrift oder Ursprungsrechnung bekannt
      if (r.bereich !== "intelligence" && r.istIntelligenceRechnung !== true) continue;
      const betrag = betragMikroAusObj(r, [
        ["nettoMikroEuro", "mikro"],
        ["betragNettoMikroEuro", "mikro"],
        ["nettoCent", "cent"],
        ["betragNettoCent", "cent"],
        ["nettoEuro", "euro"],
      ]);
      if (typeof betrag !== "number") continue;
      intelMikro = -Math.abs(betrag);
    } else {
      // Gemischte oder nicht-Intelligence-Rechnung ohne Einzelaufschlüsselung: nicht erfinden
      continue;
    }

    const mandantId = bereinigeId(r.mandantId);
    if (!mandantId) continue;
    const raum = bereinigeId(r.raum, "");
    const mitRaum = Boolean(raum);
    const key = mitRaum ? `${raum}\u0001${mandantId}` : mandantId;
    const konto = holeKonto(mitRaum ? jeSchluessel : jeMandantFallback, key);
    if (r.art === "gutschrift" || r.art === "storno") {
      const abzug = Math.abs(intelMikro);
      konto.nettoMikro -= abzug;
      konto.gutschriftenMikro += abzug;
    } else {
      konto.nettoMikro += intelMikro;
    }
    konto.anzahl += 1;
    const rechId = bereinigeId(r.id);
    if (rechId) rechIdZuZiel.set(rechId, { schluessel: key, nurMandant: !mitRaum, monat: rMonat });
  }

  for (const kb of Array.isArray(korrekturBelege) ? korrekturBelege : []) {
    if (!istObjekt(kb)) continue;
    const waehrung = kb.waehrung === undefined || kb.waehrung === null ? "EUR" : String(kb.waehrung).toUpperCase();
    if (waehrung !== "EUR") continue;
    const ursprungsId = bereinigeId(kb.ursprungsRechnungId);
    const ziel = ursprungsId ? rechIdZuZiel.get(ursprungsId) : null;
    const kbMonat = typeof kb.monat === "string" && MUSTER_MONAT.test(kb.monat)
      ? kb.monat
      : (typeof kb.datum === "string" && kb.datum.length >= 7 ? kb.datum.slice(0, 7) : null);

    if (kbMonat && kbMonat !== monat) continue;
    if (!ziel) {
      if (kb.bereich !== "intelligence" && kb.istIntelligenceKorrektur !== true) continue;
      if (!kbMonat) continue;
      const mandantId = bereinigeId(kb.mandantId);
      if (!mandantId) continue;
      const raum = bereinigeId(kb.raum, "");
      const betrag = betragMikroAusObj(kb, [
        ["betragNettoMikroEuro", "mikro"],
        ["nettoMikroEuro", "mikro"],
        ["betragNettoCent", "cent"],
        ["nettoCent", "cent"],
        ["betragNettoEuro", "euro"],
      ]);
      if (typeof betrag !== "number") continue;
      const abs = Math.abs(betrag);
      const konto = holeKonto(raum ? jeSchluessel : jeMandantFallback, raum ? `${raum}\u0001${mandantId}` : mandantId);
      konto.nettoMikro -= abs;
      konto.gutschriftenMikro += abs;
      continue;
    }

    const betrag = betragMikroAusObj(kb, [
      ["betragNettoMikroEuro", "mikro"],
      ["nettoMikroEuro", "mikro"],
      ["betragNettoCent", "cent"],
      ["nettoCent", "cent"],
      ["betragNettoEuro", "euro"],
    ]);
    if (typeof betrag !== "number") continue;
    const abs = Math.abs(betrag);
    const konto = holeKonto(ziel.nurMandant ? jeMandantFallback : jeSchluessel, ziel.schluessel);
    konto.nettoMikro -= abs;
    konto.gutschriftenMikro += abs;
  }

  return { vorhanden: true, jeSchluessel, jeMandantFallback };
}

function grosskundenMapBauen(grosskunden) {
  /** @type {Map<string, { gruppenId: string, typ: string }>} */
  const nachRaumMandant = new Map();
  /** @type {Map<string, { gruppenId: string, typ: string }>} */
  const nachMandant = new Map();
  const eintraege = Array.isArray(grosskunden)
    ? grosskunden
    : (istObjekt(grosskunden) ? Object.entries(grosskunden).map(([id, g]) => ({ ...(istObjekt(g) ? g : {}), id })) : []);

  for (const g of eintraege) {
    if (!istObjekt(g)) continue;
    const gruppenId = bereinigeId(g.id) || bereinigeId(g.gruppenId);
    if (!gruppenId) continue;
    const typ = typeof g.typ === "string" && ["konzern", "grosskunde", "kunde"].includes(g.typ) ? g.typ : "grosskunde";
    for (const b of Array.isArray(g.betriebe) ? g.betriebe : []) {
      if (!istObjekt(b)) continue;
      const mid = bereinigeId(b.mandantId) || bereinigeId(b.id);
      if (!mid) continue;
      const raum = bereinigeId(b.raum, "");
      if (raum) nachRaumMandant.set(`${raum}\u0001${mid}`, { gruppenId, typ });
      else nachMandant.set(mid, { gruppenId, typ });
    }
    for (const midRaw of Array.isArray(g.mandantIds) ? g.mandantIds : []) {
      const mid = bereinigeId(midRaw);
      if (!mid) continue;
      const raum = bereinigeId(g.raum, "");
      if (raum) nachRaumMandant.set(`${raum}\u0001${mid}`, { gruppenId, typ });
      else nachMandant.set(mid, { gruppenId, typ });
    }
  }
  return { nachRaumMandant, nachMandant };
}

function aggregiereZeilen(zeilen, extras = {}) {
  let erwarteterNettoUmsatzMikro = 0;
  let fakturierterNettoUmsatzMikroSumme = 0;
  let betriebeMitRechnung = 0;
  let betriebeOhneRechnung = 0;
  let gutschriftenNettoSumme = 0;
  let creditsGebucht = 0;
  let creditsVerbraucht = 0;
  let apiBudgetMikro = 0;
  let betriebeMitBudget = 0;
  let kostenIstMikro = 0;
  let kostenReserviertMikro = 0;
  let kostenUnbekanntAnzahl = 0;
  let kostenReserviertBeiUnbekanntMikro = 0;
  let prognoseSumme = 0;
  let betriebeMitPrognose = 0;
  let gleichzeitigeNutzerGesamt = 0;
  let gleichzeitigeNutzerBetriebeBekannt = 0;
  let gesperrteBetriebe = 0;
  let nichtGebuchteBetriebe = 0;
  let warnung75 = 0;
  let warnung90 = 0;
  let warnung100 = 0;
  let warnungNegativDb = 0;

  for (const z of zeilen) {
    erwarteterNettoUmsatzMikro += z.erwarteterNettoUmsatzMikro;
    if (z.fakturierterNettoUmsatzMikro !== null) {
      fakturierterNettoUmsatzMikroSumme += z.fakturierterNettoUmsatzMikro;
      gutschriftenNettoSumme += z.gutschriftenNettoMikro ?? 0;
      betriebeMitRechnung += 1;
    } else {
      betriebeOhneRechnung += 1;
    }
    if (typeof z.creditsGebucht === "number") creditsGebucht += z.creditsGebucht;
    creditsVerbraucht += z.creditsVerbraucht;
    if (typeof z.apiBudgetMikro === "number") {
      apiBudgetMikro += z.apiBudgetMikro;
      betriebeMitBudget += 1;
    }
    kostenIstMikro += z.kostenIstMikro;
    kostenReserviertMikro += z.kostenReserviertMikro;
    kostenUnbekanntAnzahl += z.kostenUnbekanntAnzahl ?? 0;
    kostenReserviertBeiUnbekanntMikro += z.kostenReserviertBeiUnbekanntMikro ?? 0;
    if (typeof z.prognoseMonatsendeMikro === "number") {
      prognoseSumme += z.prognoseMonatsendeMikro;
      betriebeMitPrognose += 1;
    }
    if (typeof z.gleichzeitigeNutzer === "number") {
      gleichzeitigeNutzerGesamt += z.gleichzeitigeNutzer;
      gleichzeitigeNutzerBetriebeBekannt += 1;
    }
    if (z.zuordnungStatus === "gesperrt") gesperrteBetriebe += 1;
    else if (z.zuordnungStatus !== "aktiv" && z.zuordnungStatus !== "gekuendigt_zum_monat") nichtGebuchteBetriebe += 1;
    if (z.warnstatus === "75") warnung75 += 1;
    else if (z.warnstatus === "90") warnung90 += 1;
    else if (z.warnstatus === "100") warnung100 += 1;
    else if (z.warnstatus === "negativ_db") warnungNegativDb += 1;
  }

  const budgetBelegtMikro = kostenIstMikro + kostenReserviertMikro;
  const fakturierterNettoUmsatzMikro = betriebeMitRechnung > 0 ? fakturierterNettoUmsatzMikroSumme : null;
  const kostenUnvollstaendig = kostenUnbekanntAnzahl > 0 || zeilen.some((z) => z.kostenUnvollstaendig === true);
  const deckungsbeitragMikro = kostenUnvollstaendig ? null : erwarteterNettoUmsatzMikro - kostenIstMikro;
  const deckungsbeitragFakturiertMikro = kostenUnvollstaendig || fakturierterNettoUmsatzMikro === null
    ? null
    : fakturierterNettoUmsatzMikro - kostenIstMikro;

  return {
    ...extras,
    anzahlBetriebe: zeilen.length,
    erwarteterNettoUmsatzMikro,
    fakturierterNettoUmsatzMikro,
    umsatzDifferenzMikro: fakturierterNettoUmsatzMikro === null
      ? null
      : fakturierterNettoUmsatzMikro - erwarteterNettoUmsatzMikro,
    gutschriftenNettoMikro: betriebeMitRechnung > 0 ? gutschriftenNettoSumme : null,
    umsatzAbdeckung: { betriebeMitRechnung, betriebeOhneRechnung },
    creditsGebucht,
    creditsVerbraucht,
    creditsRest: Math.max(0, creditsGebucht - creditsVerbraucht),
    creditsAuslastungProzent: prozentZwei(creditsVerbraucht, creditsGebucht),
    apiBudgetMikro: betriebeMitBudget > 0 ? apiBudgetMikro : null,
    kostenIstMikro,
    kostenReserviertMikro,
    kostenUnbekanntAnzahl,
    kostenReserviertBeiUnbekanntMikro,
    kostenUnvollstaendig,
    budgetBelegtMikro,
    budgetRestMikro: betriebeMitBudget > 0 ? Math.max(0, apiBudgetMikro - budgetBelegtMikro) : null,
    budgetAuslastungProzent: betriebeMitBudget > 0 ? prozentZwei(budgetBelegtMikro, apiBudgetMikro) : null,
    deckungsbeitragMikro,
    deckungsbeitragFakturiertMikro,
    apiKostenQuoteProzent: kostenUnvollstaendig
      ? null
      : (erwarteterNettoUmsatzMikro > 0
        ? prozentZwei(kostenIstMikro, erwarteterNettoUmsatzMikro)
        : (kostenIstMikro > 0 ? null : 0)),
    prognoseMonatsendeMikro: betriebeMitPrognose > 0 ? prognoseSumme : null,
    gleichzeitigeNutzerGesamt: gleichzeitigeNutzerBetriebeBekannt > 0 ? gleichzeitigeNutzerGesamt : null,
    gleichzeitigeNutzerBetriebeBekannt,
    gesperrteBetriebe,
    nichtGebuchteBetriebe,
    warnstufenAnzahl: {
      "75": warnung75,
      "90": warnung90,
      "100": warnung100,
      negativ_db: warnungNegativDb,
    },
  };
}

function berechneWarnstatus({ status, deckungsbeitragMikro, deckungsbeitragFakturiertMikro, creditsAuslastungProzent, budgetAuslastungProzent }) {
  if (status === "gesperrt") return "gesperrt";
  if (status !== "aktiv" && status !== "gekuendigt_zum_monat") return "nicht_gebucht";
  if (deckungsbeitragMikro < 0 || (deckungsbeitragFakturiertMikro !== null && deckungsbeitragFakturiertMikro < 0)) {
    return "negativ_db";
  }
  const maxAuslastung = Math.max(creditsAuslastungProzent ?? 0, budgetAuslastungProzent ?? 0);
  const stufen = [...WARNSTUFEN_2027].sort((a, b) => b - a);
  for (const s of stufen) {
    if (maxAuslastung >= s - 1e-9) return /** @type {"75"|"90"|"100"} */ (String(s));
  }
  return "ok";
}

/**
 * Erstellt die vollständige, personenfreie Kunden-/Vertrags-/Tarif- & Kosten-
 * zuordnung für einen Kalendermonat in `Europe/Berlin`.
 *
 * @param {{
 *   monat?: string,
 *   jetztMs?: number,
 *   heuteTagBerlin?: string,
 *   mandanten?: any[],
 *   grosskunden?: any[] | Record<string, any>,
 *   zaehlerStand?: any,
 *   kostenRollup?: any,
 *   vorMonatRollup?: any,
 *   rechnungen?: any[],
 *   korrekturBelege?: any[],
 *   gutschriften?: any[],
 * }} [eingabe]
 */
export function zuordnungErstellen(eingabe = {}) {
  const e = istObjekt(eingabe) ? eingabe : {};
  const heuteTagBerlin = typeof e.heuteTagBerlin === "string" && datumGueltigIso(e.heuteTagBerlin)
    ? e.heuteTagBerlin
    : berlinTagAusMs(typeof e.jetztMs === "number" ? e.jetztMs : Date.now());
  const monat = typeof e.monat === "string" && MUSTER_MONAT.test(e.monat)
    ? e.monat
    : heuteTagBerlin.slice(0, 7);
  if (!MUSTER_MONAT.test(monat)) throw new TypeError("monat muss JJJJ-MM sein.");

  const heuteMonatBerlin = heuteTagBerlin.slice(0, 7);
  const anzahlTage = tageImMonat(monat);
  const vormonat = vormonatVon(monat);
  const mandanten = Array.isArray(e.mandanten) ? e.mandanten : [];

  // Prüfe, ob mandantIds über Räume hinweg mehrfach vorkommen (verhindert Cross-Tenant-Kollision!)
  const mandantIdZaehler = new Map();
  for (const m of mandanten) {
    if (!istObjekt(m)) continue;
    const mid = bereinigeId(m.id);
    if (mid) mandantIdZaehler.set(mid, (mandantIdZaehler.get(mid) || 0) + 1);
  }

  const gkMaps = grosskundenMapBauen(e.grosskunden);
  const kostenNorm = rollupNormalisieren(e.kostenRollup, monat);
  const vorMonatNorm = rollupNormalisieren(e.vorMonatRollup, vormonat);
  const korrekturListe = [
    ...(Array.isArray(e.korrekturBelege) ? e.korrekturBelege : []),
    ...(Array.isArray(e.gutschriften) ? e.gutschriften : []),
  ];
  const rechDaten = rechnungsDatenAufbereiten(e.rechnungen, korrekturListe, monat);

  const historischeLuecken = [];
  const zeilen = [];

  for (const m of mandanten) {
    if (!istObjekt(m)) continue;
    const mandantId = bereinigeId(m.id, "unbekannt");
    const raum = bereinigeId(m.raum, "");
    const eindeutig = mandantId !== "unbekannt" && mandantIdZaehler.get(mandantId) === 1;
    const schluesselRoh = raum ? `${raum}:${mandantId}` : mandantId;
    const explizitHash = [m.betriebHash, m.kiBetriebSchluessel].find((h) => typeof h === "string" && MUSTER_HASH16.test(h)) || null;
    const betriebHash = explizitHash || betriebHashFuer(schluesselRoh);

    const betriebIndex = Number.isInteger(m.betriebIndex) && m.betriebIndex >= 0 ? m.betriebIndex : null;
    const kandidatenHash = [...new Set([
      explizitHash,
      raum && betriebIndex !== null ? betriebHashFuer(`${raum}|${betriebIndex}`) : null,
      raum && betriebIndex !== null ? auditBetriebKennungFuer(raum, betriebIndex) : null,
      raum ? betriebHashFuer(`${raum}|${mandantId}`) : null,
      raum ? betriebHashFuer(`${raum}:${mandantId}`) : null,
      eindeutig ? betriebHashFuer(mandantId) : null,
      raum ? `${raum}:${mandantId}` : null,
    ].filter(Boolean))];
    const nurEindeutigKey = eindeutig ? mandantId : null;

    const kategorie = ermittleKategorie(m);
    const detail = pruefeBuchungDetail(m, monat);
    const datenQualitaetFehler = [];

    // Zähler & Kosten-Rollup (strikt ohne Monatsübertrag!)
    const zaehlerRoh = zaehlerEintragLesen(e.zaehlerStand, kandidatenHash, monat, eindeutig ? betriebHashFuer(mandantId) : null);
    if (zaehlerRoh && zaehlerRoh.fehler) datenQualitaetFehler.push(zaehlerRoh.fehler);
    const zaehler = zaehlerRoh && !zaehlerRoh.fehler && !zaehlerRoh.andererMonat ? zaehlerRoh : null;

    const rollupEintrag = kostenNorm.betriebe
      ? findeEintrag(kostenNorm.betriebe, kandidatenHash, nurEindeutigKey)
      : null;
    const rollupLes = rollupEintrag ? rollupEintragLesen(rollupEintrag, monat, kostenNorm.monat) : null;
    const rollup = rollupLes && !rollupLes.andererMonat ? rollupLes : null;
    if (rollup && rollup.fehler.length) datenQualitaetFehler.push(...rollup.fehler);

    const vorEintrag = vorMonatNorm.betriebe
      ? findeEintrag(vorMonatNorm.betriebe, kandidatenHash, nurEindeutigKey)
      : null;
    const vorLes = vorEintrag ? rollupEintragLesen(vorEintrag, vormonat, vorMonatNorm.monat) : null;
    const vorRollup = vorLes && !vorLes.andererMonat ? vorLes : null;

    // Verbrauchsabgleich ohne Doppelzählung (konservatives Maximum bei Abweichung)
    let creditsVerbraucht = 0;
    let kostenIstMikro = 0;
    const kostenReserviertMikro = rollup ? rollup.kostenReserviertMikro : 0;
    const kostenUnbekanntAnzahl = rollup ? rollup.kostenUnbekanntAnzahl : 0;
    const kostenReserviertBeiUnbekanntMikro = rollup ? rollup.kostenReserviertBeiUnbekanntMikro : 0;
    const KOSTEN_UNVOLLSTAENDIG_FEHLER = new Set([
      "kosten_rollup_ungueltig:kostenIstMikro",
      "kosten_rollup_ungueltig:kostenMikroEuro",
      "kosten_rollup_ungueltig:kMonat",
      "kosten_rollup_ungueltig:istMikroEuro",
      "kosten_rollup_ungueltig:gesamtKostenMikroEuro",
      "kosten_rollup_ungueltig:kostenReserviertMikro",
      "kosten_rollup_ungueltig:reserviertMikroEuro",
      "kosten_rollup_ungueltig:kostenUnbekanntAnzahl",
      "kosten_rollup_ungueltig:unbekannteKostenAnzahl",
      "kosten_rollup_ungueltig:kostenReserviertBeiUnbekanntMikro",
    ]);
    const kostenUnvollstaendig = kostenUnbekanntAnzahl > 0
      || datenQualitaetFehler.some((f) => KOSTEN_UNVOLLSTAENDIG_FEHLER.has(f));
    let quelleVerbrauch = "keine";
    let abweichungZaehlerZuRollup = null;

    if (zaehler && rollup) {
      creditsVerbraucht = Math.max(zaehler.credits, rollup.creditsVerbraucht);
      kostenIstMikro = Math.max(zaehler.kostenMikro, rollup.kostenIstMikro);
      quelleVerbrauch = "abgeglichen";
      if (zaehler.credits !== rollup.creditsVerbraucht || zaehler.kostenMikro !== rollup.kostenIstMikro) {
        abweichungZaehlerZuRollup = {
          credits: zaehler.credits - rollup.creditsVerbraucht,
          kostenMikroEuro: zaehler.kostenMikro - rollup.kostenIstMikro,
        };
      }
    } else if (rollup) {
      creditsVerbraucht = rollup.creditsVerbraucht;
      kostenIstMikro = rollup.kostenIstMikro;
      quelleVerbrauch = "kosten_rollup";
    } else if (zaehler) {
      creditsVerbraucht = zaehler.credits;
      kostenIstMikro = zaehler.kostenMikro;
      quelleVerbrauch = "zaehler_roll";
    }

    // Historische Lücken (niemals Einzelaufrufe erfinden!)
    let historischeLuecke = null;
    const hatEinzelaufrufe = Boolean(rollup && (rollup.aufrufe > 0 || rollup.kostenIstMikro > 0 || rollup.creditsVerbraucht > 0));
    if (zaehler && (zaehler.credits > 0 || zaehler.kostenMikro > 0) && !hatEinzelaufrufe) {
      historischeLuecke = {
        grund: zaehler.istV1 ? "legacy_zaehler_v1_ohne_einzelaufrufe" : "zaehler_ohne_einzelaufrufe",
        monat,
        raum,
        mandantId,
        betriebHash,
        zaehlerCredits: zaehler.credits,
        zaehlerKostenMikro: zaehler.kostenMikro,
        rollupAufrufe: rollup ? rollup.aufrufe : 0,
        hinweis: "Zählerstand vorhanden, aber keine Einzelaufruf-Datensätze in ki:kosten. Es wurden keine Aufrufe nachgebildet.",
      };
      historischeLuecken.push(historischeLuecke);
    }

    const buchungAktiv = detail.status === "aktiv" || detail.status === "gekuendigt_zum_monat";
    const creditsGebucht = buchungAktiv && detail.g ? detail.g.creditsGesamt : 0;
    const apiBudgetMikro = buchungAktiv && detail.g ? detail.g.budgetMikroEuro : null;
    const budgetBelegtMikro = kostenIstMikro + kostenReserviertMikro;
    const creditsRest = buchungAktiv && detail.g ? Math.max(0, creditsGebucht - creditsVerbraucht) : 0;
    const creditsAuslastungProzent = buchungAktiv && creditsGebucht > 0
      ? prozentZwei(creditsVerbraucht, creditsGebucht)
      : null;
    const budgetRestMikro = apiBudgetMikro !== null ? Math.max(0, apiBudgetMikro - budgetBelegtMikro) : null;
    const budgetAuslastungProzent = apiBudgetMikro !== null && apiBudgetMikro > 0
      ? prozentZwei(budgetBelegtMikro, apiBudgetMikro)
      : null;

    // Erwarteter Nettoumsatz: Test/Demo/Entwicklung & kostenfreier Pilot = 0
    let erwarteterNettoUmsatzMikro = 0;
    if (buchungAktiv) {
      if (kategorie === "kunde") erwarteterNettoUmsatzMikro = detail.erwarteterUmsatzMikro;
      else if (kategorie === "pilot" && m.kostenpflichtig === true && m.testbetrieb !== true) {
        erwarteterNettoUmsatzMikro = detail.erwarteterUmsatzMikro;
      }
    }

    // Fakturierter Nettoumsatz (ehrlich null, falls keine Rechnungsdaten vorliegen)
    let fakturierterNettoUmsatzMikro = null;
    let gutschriftenNettoMikro = null;
    if (rechDaten.vorhanden) {
      const raumKey = raum ? `${raum}\u0001${mandantId}` : null;
      const treffer = (raumKey && rechDaten.jeSchluessel.get(raumKey))
        || (eindeutig ? rechDaten.jeMandantFallback.get(mandantId) : null)
        || null;
      if (treffer && treffer.anzahl > 0) {
        fakturierterNettoUmsatzMikro = treffer.nettoMikro;
        gutschriftenNettoMikro = treffer.gutschriftenMikro;
      }
    }

    const deckungsbeitragMikro = kostenUnvollstaendig ? null : erwarteterNettoUmsatzMikro - kostenIstMikro;
    const deckungsbeitragFakturiertMikro = kostenUnvollstaendig || fakturierterNettoUmsatzMikro === null
      ? null
      : fakturierterNettoUmsatzMikro - kostenIstMikro;
    const apiKostenQuoteProzent = kostenUnvollstaendig
      ? null
      : (erwarteterNettoUmsatzMikro > 0
        ? prozentZwei(kostenIstMikro, erwarteterNettoUmsatzMikro)
        : (kostenIstMikro > 0 ? null : 0));

    // Prognose & ETA (ehrlich null bei unzureichender Historie!)
    let tagesrateMikro = null;
    let prognoseMonatsendeMikro = null;
    let erschoepfungDatumBerlin = null;
    let voraussichtlicheRestlaufzeitTage = null;
    const aufrufeGesamt = rollup && rollup.hatExpliziteAufrufe ? rollup.aufrufe : (zaehler ? zaehler.aufrufe : 0);
    const tageswerte = rollup ? rollup.tageswerte : {};
    const aktiveTage = Object.entries(tageswerte).filter(([tag, tw]) =>
      (monat !== heuteMonatBerlin || tag <= heuteTagBerlin) && (tw.kostenIstMikro > 0 || tw.aufrufe > 0)).length;

    if (monat < heuteMonatBerlin) {
      if (kostenIstMikro > 0) {
        tagesrateMikro = divRundenBig(kostenIstMikro, anzahlTage);
        prognoseMonatsendeMikro = kostenIstMikro;
      }
    } else if (monat === heuteMonatBerlin) {
      const verstricheneTage = Number(heuteTagBerlin.slice(8, 10));
      const historieGenug = kostenIstMikro > 0 && verstricheneTage >= 2 && (aktiveTage >= 2 || aufrufeGesamt >= 3);
      if (historieGenug) {
        tagesrateMikro = divRundenBig(kostenIstMikro, verstricheneTage);
        prognoseMonatsendeMikro = divRundenBig(BigInt(kostenIstMikro) * BigInt(anzahlTage), verstricheneTage);
        if (apiBudgetMikro !== null && apiBudgetMikro > 0 && tagesrateMikro !== null && tagesrateMikro > 0) {
          if (budgetBelegtMikro >= apiBudgetMikro) {
            erschoepfungDatumBerlin = heuteTagBerlin;
            voraussichtlicheRestlaufzeitTage = 0;
          } else {
            const restTage = divAufrundenBig(apiBudgetMikro - budgetBelegtMikro, tagesrateMikro);
            voraussichtlicheRestlaufzeitTage = restTage;
            if (restTage !== null && verstricheneTage + restTage <= anzahlTage) {
              erschoepfungDatumBerlin = `${monat}-${String(verstricheneTage + restTage).padStart(2, "0")}`;
            }
          }
        }
      }
    }

    // Kostenentwicklung (Vormonat & Vortag in Europe/Berlin)
    let vormonatTrend = null;
    if (vorRollup) {
      const deltaMikro = kostenIstMikro - vorRollup.kostenIstMikro;
      vormonatTrend = {
        monat: vormonat,
        kostenIstMikro: vorRollup.kostenIstMikro,
        deltaMikro,
        deltaProzent: vorRollup.kostenIstMikro > 0 ? prozentZwei(deltaMikro, vorRollup.kostenIstMikro) : null,
      };
    }

    let vortagTrend = null;
    if (monat === heuteMonatBerlin) {
      const vortag = vortagVon(heuteTagBerlin);
      if (Object.hasOwn(tageswerte, heuteTagBerlin) && Object.hasOwn(tageswerte, vortag)) {
        const heuteKosten = tageswerte[heuteTagBerlin].kostenIstMikro;
        const vortagKosten = tageswerte[vortag].kostenIstMikro;
        const deltaMikro = heuteKosten - vortagKosten;
        vortagTrend = {
          tag: vortag,
          kostenIstMikro: vortagKosten,
          aktuellerTag: heuteTagBerlin,
          aktuellerTagKostenMikro: heuteKosten,
          deltaMikro,
          deltaProzent: vortagKosten > 0 ? prozentZwei(deltaMikro, vortagKosten) : null,
        };
      }
    }

    const warnstatus = berechneWarnstatus({
      status: detail.status,
      deckungsbeitragMikro,
      deckungsbeitragFakturiertMikro,
      creditsAuslastungProzent,
      budgetAuslastungProzent,
    });

    const gate = darfKostenpflichtigAufrufen(m, monat, {
      ...(NICHT_KUNDEN_PFADE.includes(kategorie) ? { kategorie } : {}),
      verbrauchCredits: creditsVerbraucht,
      kostenIstMikro,
      kostenReserviertMikro,
    });

    // Gruppenzuordnung (Großkunde / Konzern / Mehrbetrieb)
    const explizitGruppe = bereinigeId(m.grosskundeId) || bereinigeId(m.konzernId) || bereinigeId(m.kundeId);
    const gkTreffer = (raum ? gkMaps.nachRaumMandant.get(`${raum}\u0001${mandantId}`) : null)
      || (eindeutig ? gkMaps.nachMandant.get(mandantId) : null)
      || null;
    const grosskundeId = gkTreffer ? gkTreffer.gruppenId : explizitGruppe;
    const kundenGruppeId = grosskundeId || (raum ? `mandant:${raum}:${mandantId}` : `mandant:${mandantId}`);
    const kundenGruppeTyp = gkTreffer ? gkTreffer.typ : (m.konzernId ? "konzern" : (grosskundeId ? "grosskunde" : "einzelbetrieb"));

    // Neu- vs. Bestandskunde
    const istNeukunde = m.istNeukunde === true
      ? true
      : (m.istNeukunde === false
        ? false
        : Boolean((detail.zeitraum && detail.zeitraum.ab === monat && !detail.hatFrueher)
          || (typeof m.seit === "string" && m.seit.slice(0, 7) === monat && !detail.hatFrueher)));
    const bestandskunde = !istNeukunde;

    // Gleichzeitige Benutzer (anonymisierte Ganzzahl)
    const gleichzeitigeNutzer = rollup && rollup.gleichzeitigeNutzer !== null
      ? rollup.gleichzeitigeNutzer
      : (ganzNichtNegativ(m.gleichzeitigeNutzer)
        ? m.gleichzeitigeNutzer
        : (ganzNichtNegativ(m.aktiveNutzer) ? m.aktiveNutzer : null));

    zeilen.push({
      mandantId,
      raum,
      betriebHash,
      kundenGruppeId,
      kundenGruppeTyp,
      grosskundeId,
      kategorie,
      preisversion: detail.versionId,
      zuordnungStatus: detail.status,
      kostenpflichtigerAufrufErlaubt: gate.erlaubt && !datenQualitaetFehler.length,
      aufrufGrund: datenQualitaetFehler.length ? "datenqualitaet_fehler" : gate.grund,
      istNeukunde,
      bestandskunde,
      hatTarifwechselHistorie: detail.hatFrueher,
      tarifwechselImMonat: detail.tarifwechselImMonat,
      gekuendigtZum: detail.gekuendigtZum,
      tarif: detail.g ? detail.g.tarif : null,
      tarifName: detail.g ? detail.g.name : null,
      zusatzpakete: detail.g ? detail.g.zusatzpakete : 0,
      zusatzCredits: detail.g ? detail.g.zusatzCredits : 0,
      nachbuchungen: detail.g ? detail.g.nachbuchungen : [],
      nachbuchungEinheiten: detail.g ? detail.g.nachbuchungEinheiten : 0,
      kostenfreieEinheiten: detail.g ? detail.g.kostenfreieEinheiten : 0,
      gleichzeitigeNutzer,
      erwarteterNettoUmsatzMikro,
      fakturierterNettoUmsatzMikro,
      umsatzDifferenzMikro: fakturierterNettoUmsatzMikro === null
        ? null
        : fakturierterNettoUmsatzMikro - erwarteterNettoUmsatzMikro,
      gutschriftenNettoMikro,
      creditsGebucht,
      creditsVerbraucht,
      creditsRest,
      creditsAuslastungProzent,
      apiBudgetMikro,
      kostenIstMikro,
      kostenReserviertMikro,
      kostenUnbekanntAnzahl,
      kostenReserviertBeiUnbekanntMikro,
      kostenUnvollstaendig,
      budgetBelegtMikro,
      budgetRestMikro,
      budgetAuslastungProzent,
      deckungsbeitragMikro,
      deckungsbeitragFakturiertMikro,
      apiKostenQuoteProzent,
      prognoseMonatsendeMikro,
      tagesrateMikro,
      erschoepfungDatumBerlin,
      voraussichtlicheRestlaufzeitTage,
      warnstatus,
      ungebuchterVerbrauch: !buchungAktiv && (creditsVerbraucht > 0 || kostenIstMikro > 0),
      quelleVerbrauch,
      abweichungZaehlerZuRollup,
      zaehlerAndererMonat: zaehlerRoh && zaehlerRoh.andererMonat ? zaehlerRoh.andererMonat : null,
      kostenEntwicklung: {
        vormonat: vormonatTrend,
        vortag: vortagTrend,
        tagesDurchschnittMikro: tagesrateMikro,
      },
      historischeLuecke,
      datenQualitaetFehler,
    });
  }

  zeilen.sort((a, b) => a.raum.localeCompare(b.raum) || a.mandantId.localeCompare(b.mandantId));

  // Konzern-/Großkunden- & Mehrbetriebs-Aggregation (strikt ohne Budget-Pooling!)
  /** @type {Map<string, { typ: string, zeilen: any[] }>} */
  const gruppenMap = new Map();
  for (const z of zeilen) {
    if (!gruppenMap.has(z.kundenGruppeId)) {
      gruppenMap.set(z.kundenGruppeId, { typ: z.kundenGruppeTyp, zeilen: [] });
    }
    gruppenMap.get(z.kundenGruppeId).zeilen.push(z);
  }
  const kundengruppen = [...gruppenMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([gruppenId, g]) => aggregiereZeilen(g.zeilen, {
      gruppenId,
      typ: g.typ,
      budgetsGepoolt: false,
      betriebe: g.zeilen.map((z) => ({ raum: z.raum, mandantId: z.mandantId, betriebHash: z.betriebHash, kategorie: z.kategorie })),
    }));

  /** @type {Record<string, any>} */
  const gesamtNachKategorie = {};
  for (const kat of KATEGORIEN) {
    gesamtNachKategorie[kat] = aggregiereZeilen(
      zeilen.filter((z) => z.kategorie === kat),
      { kategorie: kat },
    );
  }

  const gesamt = aggregiereZeilen(
    zeilen.filter((z) => z.kategorie === "kunde"),
    { enthaeltNurKunden: true },
  );
  const gesamtAlle = aggregiereZeilen(zeilen, { enthaeltNurKunden: false });

  return tiefFreeze({
    monat,
    zeitzone: BERLIN_ZEITZONE,
    heuteTagBerlin,
    enthaeltPersonenDaten: false,
    rechnungenDatenVorhanden: rechDaten.vorhanden,
    betriebe: zeilen,
    kundengruppen,
    historischeLuecken,
    gesamt,
    gesamtNachKategorie,
    gesamtAlle,
    gesperrteBetriebe: gesamtAlle.gesperrteBetriebe,
    nichtGebuchteBetriebe: gesamtAlle.nichtGebuchteBetriebe,
  });
}
