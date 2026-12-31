/* ==========================================================================
   INTELLIGENCE MONITORING — PRAXISTEST-BUDGETPROFIL (W-KIM / Wave 30 W03a)

   Reines Monitoring- und Budgetschutz-Modul unter
   `server/lib/intelligence/monitoring/` (Strang C):
   - KEINE Importe aus dem Anbieter-, Transport- oder Laufzeit-Bereich.
   - KEINE `process.env`-Zugriffe, KEIN Netz, KEINE Dateizugriffe,
     KEINE `node:`-Abhängigkeiten.
   - STRIKT ganzzahlige Mikroeuro-Arithmetik (`MIKRO_JE_EURO = 1_000_000`).
   - Fail-closed: Jede Unklarheit, fehlende Deckung, abgelaufene TTL,
     fehlende Freigabe oder ungültige Konfiguration hält die regulären
     Grenzen aktiv und lehnt erhöhte Praxistest-Aufrufe ab.
   - BE-10B-Übersteuerungsflags werden vollständig ignoriert.
   - Historische Ereignisse werden niemals gelöscht oder doppelt verrechnet.
   ========================================================================== */

import { betriebstag, kalendertagEcht } from "../../betriebszeit.mjs";
import { MIKRO_JE_EURO } from "../credits-vorgaben.mjs";

export { MIKRO_JE_EURO };

export const PRAXISTEST_VERSION = 1;
export const PRAXISTEST_SCHLUESSEL = "ki:kosten:praxistest";
export const PRAXISTEST_SPERR_RAUM = "@ki-kosten-praxistest";
export const PRAXISTEST_PHASEN = Object.freeze(["erstlauf", "wiederholung", "belastungstest"]);
export const PRAXISTEST_STATI = Object.freeze([
  "bereit",
  "aktiv",
  "abgeschlossen",
  "abgebrochen",
  "abgelaufen",
  "hard_stop",
]);
export const PRAXISTEST_WARNSTUFEN_PROZENT = Object.freeze([50, 75, 90]);
export const PRAXISTEST_MANDANT_PRAEFIX_RE = /^pt-[a-z0-9][a-z0-9_-]{1,50}$/;

const MAX_TTL_STUNDEN = 72;
const STUNDE_MS = 3_600_000;
const MAX_TTL_MS = MAX_TTL_STUNDEN * STUNDE_MS;
const FENSTER_10_MIN_MS = 600_000;
const MAX_ERLAUBTE_MANDANTEN = 500;
const MAX_GRUND_LEN = 300;
const MAX_ZUSAMMENFASSUNG_TIEFE = 5;

const PHASEN_SET = new Set(PRAXISTEST_PHASEN);
const STATI_SET = new Set(PRAXISTEST_STATI);
const ABSCHLUSS_STATI_SET = new Set(["abgeschlossen", "abgebrochen", "abgelaufen", "hard_stop", "bereit"]);
const PROTO_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const MUSTER_LAUF_ID = /^[A-Za-z0-9_-]{1,64}$/;
const MUSTER_DATUM = /^\d{4}-\d{2}-\d{2}$/;
const MUSTER_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const STEUERZEICHEN_RE = /[\r\n\0]/;

function tief(o) {
  if (!o || typeof o !== "object") return o;
  for (const v of Object.values(o)) {
    if (v && typeof v === "object") tief(v);
  }
  return Object.freeze(o);
}

export const PRAXISTEST_VORGABE_2026_12_31 = tief({
  prepaidBasisMikro: 54_750_000,
  gcpGuthabenMikro: 0,
  automatischeAufladungAktiv: false,
  geschuetzteRestreserveMikro: 11_750_000,
  technischeKiPruefungBudgetMikro: 3_000_000,
  technischeKiPruefungStatus: "gesperrt_teststopp",
  technischeKiPruefungFreigegeben: false,
  technischeKiPruefungZulaessigerVerbrauchMikro: 0,
  gesamtBudgetMikro: 40_000_000,
  phasenMikro: {
    erstlauf: 20_000_000,
    wiederholung: 10_000_000,
    belastungstest: 10_000_000,
  },
  tagesGrenzeMikro: 20_000_000,
  fenster10MinGrenzeMikro: 2_000_000,
  projektObergrenzeMikro: 70_000_000,
  warnstufenProzent: [50, 75, 90],
  ersetztAlteTestgrenzeMikro: 3_000_000,
  zielUmfang: {
    unternehmen: 20,
    beschaeftigte: 7390,
    nutzerprofile: 100,
  },
  regulaereGrenzenReferenz: {
    monatsBudgetMikro: 10_000_000,
    tagesBudgetMikro: 2_000_000,
    fenster10MinMikro: 500_000,
    projektObergrenzeMikro: 70_000_000,
  },
});

const istObjekt = (w) => Boolean(w && typeof w === "object" && !Array.isArray(w));
const sicherInt = (v, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(v) && v >= min && v <= max;

function hatProtoSchluessel(obj) {
  return Object.keys(obj).some((k) => PROTO_SCHLUESSEL.has(k));
}

function jetztMs(jetzt) {
  if (typeof jetzt === "function") {
    const r = jetzt();
    return r instanceof Date ? r.getTime() : Number(r);
  }
  if (jetzt instanceof Date) return jetzt.getTime();
  if (typeof jetzt === "string") return Date.parse(jetzt);
  if (typeof jetzt === "number") return jetzt;
  return Date.now();
}

function isoNormalisieren(wert) {
  if (typeof wert !== "string" || !MUSTER_ISO.test(wert)) return null;
  if (!kalendertagEcht(wert.slice(0, 10))) return null;
  const ms = Date.parse(wert);
  if (!Number.isFinite(ms)) return null;
  return { iso: new Date(ms).toISOString(), ms };
}

function addiereSicher(a, b) {
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b)) return null;
  const summe = a + b;
  return Number.isSafeInteger(summe) ? summe : null;
}

function bereinigeObjekt(wert, tiefe = 0) {
  if (tiefe > MAX_ZUSAMMENFASSUNG_TIEFE) return undefined;
  if (wert === null || typeof wert === "boolean" || typeof wert === "string") return wert;
  if (typeof wert === "number") return Number.isFinite(wert) ? wert : undefined;
  if (Array.isArray(wert)) {
    const aus = [];
    for (const e of wert) {
      const b = bereinigeObjekt(e, tiefe + 1);
      if (b === undefined) return undefined;
      aus.push(b);
    }
    return aus;
  }
  if (!istObjekt(wert) || hatProtoSchluessel(wert)) return undefined;
  const aus = {};
  for (const [k, v] of Object.entries(wert)) {
    if (PROTO_SCHLUESSEL.has(k)) return undefined;
    if (v === undefined) continue;
    const b = bereinigeObjekt(v, tiefe + 1);
    if (b === undefined) return undefined;
    aus[k] = b;
  }
  return aus;
}

function standardKonfigObjekt() {
  const v = PRAXISTEST_VORGABE_2026_12_31;
  return {
    v: PRAXISTEST_VERSION,
    status: "bereit",
    laufId: null,
    aktivePhase: null,
    aktiviertAmIso: null,
    gueltigBisIso: null,
    abgeschlossenAmIso: null,
    abschlussGrund: null,
    zusammenfassung: null,
    erlaubteTestMandanten: [],
    prepaidBasisMikro: v.prepaidBasisMikro,
    gcpGuthabenMikro: v.gcpGuthabenMikro,
    automatischeAufladungAktiv: false,
    geschuetzteRestreserveMikro: v.geschuetzteRestreserveMikro,
    technischeKiPruefungBudgetMikro: v.technischeKiPruefungBudgetMikro,
    technischeKiPruefungStatus: v.technischeKiPruefungStatus,
    technischeKiPruefungFreigegeben: false,
    technischeKiPruefungZulaessigerVerbrauchMikro: 0,
    gesamtBudgetMikro: v.gesamtBudgetMikro,
    phasenMikro: {
      erstlauf: v.phasenMikro.erstlauf,
      wiederholung: v.phasenMikro.wiederholung,
      belastungstest: v.phasenMikro.belastungstest,
    },
    tagesGrenzeMikro: v.tagesGrenzeMikro,
    fenster10MinGrenzeMikro: v.fenster10MinGrenzeMikro,
    projektObergrenzeMikro: v.projektObergrenzeMikro,
    warnstufenProzent: [...v.warnstufenProzent],
    ersetztAlteTestgrenzeMikro: v.ersetztAlteTestgrenzeMikro,
    zielUmfang: {
      unternehmen: v.zielUmfang.unternehmen,
      beschaeftigte: v.zielUmfang.beschaeftigte,
      nutzerprofile: v.zielUmfang.nutzerprofile,
    },
    regulaereGrenzenReferenz: {
      monatsBudgetMikro: v.regulaereGrenzenReferenz.monatsBudgetMikro,
      tagesBudgetMikro: v.regulaereGrenzenReferenz.tagesBudgetMikro,
      fenster10MinMikro: v.regulaereGrenzenReferenz.fenster10MinMikro,
      projektObergrenzeMikro: v.regulaereGrenzenReferenz.projektObergrenzeMikro,
    },
  };
}

function guthabenPrepaidMikroAuslesen(guthaben) {
  if (!istObjekt(guthaben)) return null;
  if (Object.hasOwn(guthaben, "prepaidMikro") && guthaben.prepaidMikro !== null && guthaben.prepaidMikro !== undefined) {
    if (!sicherInt(guthaben.prepaidMikro, 0)) return undefined;
    return guthaben.prepaidMikro === 0 ? 0 : guthaben.prepaidMikro;
  }
  if (Object.hasOwn(guthaben, "prepaidEuro") && guthaben.prepaidEuro !== null && guthaben.prepaidEuro !== undefined) {
    if (typeof guthaben.prepaidEuro !== "number" || !Number.isFinite(guthaben.prepaidEuro) || guthaben.prepaidEuro < 0) {
      return undefined;
    }
    const mikro = Math.round(guthaben.prepaidEuro * MIKRO_JE_EURO);
    return Number.isSafeInteger(mikro) ? (mikro === 0 ? 0 : mikro) : undefined;
  }
  return null;
}

function ausgabeGrundPruefen(grund, fehler) {
  if (grund === undefined || grund === null) return null;
  if (typeof grund !== "string" || STEUERZEICHEN_RE.test(grund)) {
    fehler.push("abschlussGrund muss ein gültiger Text ohne Steuerzeichen sein.");
    return null;
  }
  const kurz = grund.trim();
  if (kurz.length > MAX_GRUND_LEN) {
    fehler.push(`abschlussGrund darf höchstens ${MAX_GRUND_LEN} Zeichen haben.`);
    return null;
  }
  return kurz || null;
}

function pruefeZielUmfang(eingabe, fehler) {
  const std = PRAXISTEST_VORGABE_2026_12_31.zielUmfang;
  if (eingabe === undefined) return { ...std };
  if (!istObjekt(eingabe) || hatProtoSchluessel(eingabe)) {
    fehler.push("zielUmfang muss ein Objekt sein.");
    return null;
  }
  const felder = ["unternehmen", "beschaeftigte", "nutzerprofile"];
  const aus = {};
  for (const f of felder) {
    const wert = Object.hasOwn(eingabe, f) ? eingabe[f] : std[f];
    if (!sicherInt(wert, 0)) {
      fehler.push(`zielUmfang.${f} muss eine nicht-negative ganze Zahl sein.`);
      return null;
    }
    aus[f] = wert;
  }
  return aus;
}

function pruefeRegulaereGrenzenReferenz(eingabe, fehler) {
  const std = PRAXISTEST_VORGABE_2026_12_31.regulaereGrenzenReferenz;
  if (eingabe === undefined) return { ...std };
  if (!istObjekt(eingabe) || hatProtoSchluessel(eingabe)) {
    fehler.push("regulaereGrenzenReferenz muss ein Objekt sein.");
    return null;
  }
  const felder = ["monatsBudgetMikro", "tagesBudgetMikro", "fenster10MinMikro", "projektObergrenzeMikro"];
  const aus = {};
  for (const f of felder) {
    const wert = Object.hasOwn(eingabe, f) ? eingabe[f] : std[f];
    if (!sicherInt(wert, 0)) {
      fehler.push(`regulaereGrenzenReferenz.${f} muss eine nicht-negative ganze Zahl sein.`);
      return null;
    }
    aus[f] = wert;
  }
  return aus;
}

/**
 * Validiert eine Praxistest-Budgetkonfiguration streng fail-closed.
 * Sämtliche Beträge sind ganzzahlige Mikroeuro (`MIKRO_JE_EURO = 1_000_000`).
 *
 * @param {unknown} eingabe
 * @param {{ jetzt?: number|string|Date|(() => number) }} [opt]
 * @returns {{ ok: boolean, fehler: ReadonlyArray<string>, konfig: Readonly<Record<string, any>> | null }}
 */
export function validierePraxistestKonfig(eingabe, { jetzt: _jetzt = undefined } = {}) {
  if (!istObjekt(eingabe) || hatProtoSchluessel(eingabe)) {
    return {
      ok: false,
      fehler: Object.freeze(["Konfiguration muss ein gültiges Objekt sein."]),
      konfig: null,
    };
  }

  const fehler = [];
  const std = PRAXISTEST_VORGABE_2026_12_31;

  const v = eingabe.v === undefined ? PRAXISTEST_VERSION : eingabe.v;
  if (v !== PRAXISTEST_VERSION) {
    fehler.push(`v muss ${PRAXISTEST_VERSION} sein.`);
  }

  const status = eingabe.status === undefined ? "bereit" : eingabe.status;
  if (typeof status !== "string" || !STATI_SET.has(status)) {
    fehler.push(`status muss einer von ${PRAXISTEST_STATI.join(", ")} sein.`);
  }

  const intFeld = (name, standardWert, min = 0) => {
    const wert = Object.hasOwn(eingabe, name) ? eingabe[name] : standardWert;
    if (!sicherInt(wert, min)) {
      fehler.push(`${name} muss eine ganze Zahl >= ${min} sein (Mikroeuro).`);
      return null;
    }
    return wert;
  };

  const prepaidBasisMikro = intFeld("prepaidBasisMikro", std.prepaidBasisMikro, 0);
  const gcpGuthabenMikro = intFeld("gcpGuthabenMikro", std.gcpGuthabenMikro, 0);
  const geschuetzteRestreserveMikro = intFeld("geschuetzteRestreserveMikro", std.geschuetzteRestreserveMikro, 0);
  const gesamtBudgetMikro = intFeld("gesamtBudgetMikro", std.gesamtBudgetMikro, 1);
  const tagesGrenzeMikro = intFeld("tagesGrenzeMikro", std.tagesGrenzeMikro, 1);
  const fenster10MinGrenzeMikro = intFeld("fenster10MinGrenzeMikro", std.fenster10MinGrenzeMikro, 1);
  const projektObergrenzeMikro = intFeld("projektObergrenzeMikro", std.projektObergrenzeMikro, 1);
  const ersetztAlteTestgrenzeMikro = intFeld("ersetztAlteTestgrenzeMikro", std.ersetztAlteTestgrenzeMikro, 0);

  // Rückwärtskompatibilitäts-Guard: ältere 14,75-€-Aufrufe ohne technischeKiPruefungBudgetMikro
  // erhalten Default 0 ausschließlich dann, wenn geschuetzteRestreserveMikro über der neuen Vorgabe (11,75 €) liegt,
  // gesamtBudgetMikro das Standardbudget (40,00 €) nicht übersteigt und +3,00 € prepaidBasisMikro überschreitet.
  const techExplizit = Object.hasOwn(eingabe, "technischeKiPruefungBudgetMikro")
    && eingabe.technischeKiPruefungBudgetMikro !== undefined;
  const reserveExplizit = Object.hasOwn(eingabe, "geschuetzteRestreserveMikro")
    && eingabe.geschuetzteRestreserveMikro !== undefined;
  let techDefault = std.technischeKiPruefungBudgetMikro;
  if (
    !techExplizit
    && reserveExplizit
    && geschuetzteRestreserveMikro !== null
    && geschuetzteRestreserveMikro > std.geschuetzteRestreserveMikro
    && gesamtBudgetMikro !== null
    && gesamtBudgetMikro <= std.gesamtBudgetMikro
    && prepaidBasisMikro !== null
  ) {
    const probeZwischen = addiereSicher(gesamtBudgetMikro, std.technischeKiPruefungBudgetMikro);
    const probeSumme = probeZwischen === null ? null : addiereSicher(probeZwischen, geschuetzteRestreserveMikro);
    if (probeSumme !== null && probeSumme > prepaidBasisMikro) {
      techDefault = 0;
    }
  }
  // Explizite 0 bleibt zulässig für künftige Freigabe/Migration nach Testabschluss.
  const technischeKiPruefungBudgetMikro = techExplizit
    ? intFeld("technischeKiPruefungBudgetMikro", techDefault, 0)
    : techDefault;

  const technischeKiPruefungStatus = Object.hasOwn(eingabe, "technischeKiPruefungStatus")
    && eingabe.technischeKiPruefungStatus !== undefined
    ? eingabe.technischeKiPruefungStatus
    : std.technischeKiPruefungStatus;
  if (technischeKiPruefungStatus !== "gesperrt_teststopp") {
    fehler.push("technischeKiPruefungStatus muss strikt 'gesperrt_teststopp' sein.");
  }

  const technischeKiPruefungFreigegeben = Object.hasOwn(eingabe, "technischeKiPruefungFreigegeben")
    && eingabe.technischeKiPruefungFreigegeben !== undefined
    ? eingabe.technischeKiPruefungFreigegeben
    : false;
  if (technischeKiPruefungFreigegeben !== false) {
    fehler.push("technischeKiPruefungFreigegeben muss strikt false sein.");
  }

  const technischeKiPruefungZulaessigerVerbrauchMikro = Object.hasOwn(eingabe, "technischeKiPruefungZulaessigerVerbrauchMikro")
    && eingabe.technischeKiPruefungZulaessigerVerbrauchMikro !== undefined
    ? eingabe.technischeKiPruefungZulaessigerVerbrauchMikro
    : 0;
  if (technischeKiPruefungZulaessigerVerbrauchMikro !== 0) {
    fehler.push("technischeKiPruefungZulaessigerVerbrauchMikro muss strikt 0 sein.");
  }

  const automatischeAufladungAktiv = Object.hasOwn(eingabe, "automatischeAufladungAktiv")
    ? eingabe.automatischeAufladungAktiv
    : false;
  if (automatischeAufladungAktiv !== false) {
    fehler.push("automatischeAufladungAktiv muss strikt false sein.");
  }

  let phasenMikro = null;
  if (eingabe.phasenMikro === undefined) {
    phasenMikro = {
      erstlauf: std.phasenMikro.erstlauf,
      wiederholung: std.phasenMikro.wiederholung,
      belastungstest: std.phasenMikro.belastungstest,
    };
  } else if (!istObjekt(eingabe.phasenMikro) || hatProtoSchluessel(eingabe.phasenMikro)) {
    fehler.push("phasenMikro muss ein Objekt sein.");
  } else {
    const keys = Object.keys(eingabe.phasenMikro);
    if (keys.length !== PRAXISTEST_PHASEN.length || !keys.every((k) => PHASEN_SET.has(k))) {
      fehler.push(`phasenMikro muss exakt die Schlüssel ${PRAXISTEST_PHASEN.join(", ")} enthalten.`);
    } else {
      const vorl = {};
      let okPhasen = true;
      for (const p of PRAXISTEST_PHASEN) {
        if (!sicherInt(eingabe.phasenMikro[p], 0)) {
          fehler.push(`phasenMikro.${p} muss eine nicht-negative ganze Zahl sein (Mikroeuro).`);
          okPhasen = false;
        } else {
          vorl[p] = eingabe.phasenMikro[p];
        }
      }
      if (okPhasen) phasenMikro = vorl;
    }
  }

  if (phasenMikro && gesamtBudgetMikro !== null) {
    const phasenZwischen = addiereSicher(phasenMikro.erstlauf, phasenMikro.wiederholung);
    const summePhasen = phasenZwischen === null
      ? null
      : addiereSicher(phasenZwischen, phasenMikro.belastungstest);
    if (summePhasen === null || summePhasen !== gesamtBudgetMikro) {
      fehler.push("Summe von phasenMikro muss exakt gesamtBudgetMikro entsprechen.");
    }
  }

  if (technischeKiPruefungBudgetMikro !== null && prepaidBasisMikro !== null && technischeKiPruefungBudgetMikro > prepaidBasisMikro) {
    fehler.push("technischeKiPruefungBudgetMikro darf prepaidBasisMikro nicht überschreiten.");
  }

  if (gesamtBudgetMikro !== null && technischeKiPruefungBudgetMikro !== null && geschuetzteRestreserveMikro !== null && prepaidBasisMikro !== null) {
    const zwischenBedarf = addiereSicher(gesamtBudgetMikro, technischeKiPruefungBudgetMikro);
    const bedarf = zwischenBedarf === null ? null : addiereSicher(zwischenBedarf, geschuetzteRestreserveMikro);
    if (bedarf === null || bedarf > prepaidBasisMikro) {
      fehler.push("gesamtBudgetMikro + technischeKiPruefungBudgetMikro + geschuetzteRestreserveMikro darf prepaidBasisMikro nicht überschreiten.");
    }
  }

  if (tagesGrenzeMikro !== null && gesamtBudgetMikro !== null && tagesGrenzeMikro > gesamtBudgetMikro) {
    fehler.push("tagesGrenzeMikro darf gesamtBudgetMikro nicht überschreiten.");
  }

  if (fenster10MinGrenzeMikro !== null && tagesGrenzeMikro !== null && fenster10MinGrenzeMikro > tagesGrenzeMikro) {
    fehler.push("fenster10MinGrenzeMikro darf tagesGrenzeMikro nicht überschreiten.");
  }

  if (gesamtBudgetMikro !== null && projektObergrenzeMikro !== null && gesamtBudgetMikro > projektObergrenzeMikro) {
    fehler.push("gesamtBudgetMikro darf projektObergrenzeMikro nicht überschreiten.");
  }

  let warnstufenProzent = null;
  if (eingabe.warnstufenProzent === undefined) {
    warnstufenProzent = [...PRAXISTEST_WARNSTUFEN_PROZENT];
  } else if (!Array.isArray(eingabe.warnstufenProzent) || eingabe.warnstufenProzent.length === 0) {
    fehler.push("warnstufenProzent muss ein nicht-leeres Array sein.");
  } else {
    const kopie = [];
    let okWarn = true;
    for (let i = 0; i < eingabe.warnstufenProzent.length; i += 1) {
      const p = eingabe.warnstufenProzent[i];
      if (!sicherInt(p, 1, 99)) {
        fehler.push("warnstufenProzent darf nur ganze Zahlen zwischen 1 und 99 enthalten.");
        okWarn = false;
        break;
      }
      if (i > 0 && p <= kopie[i - 1]) {
        fehler.push("warnstufenProzent muss streng aufsteigend und ohne Duplikate sein.");
        okWarn = false;
        break;
      }
      kopie.push(p);
    }
    if (okWarn) warnstufenProzent = kopie;
  }

  const erlaubteTestMandanten = [];
  if (eingabe.erlaubteTestMandanten === undefined) {
    // leer bleibt erlaubt für "bereit", wird für "aktiv" unten abgewiesen
  } else if (!Array.isArray(eingabe.erlaubteTestMandanten)) {
    fehler.push("erlaubteTestMandanten muss ein Array sein.");
  } else if (eingabe.erlaubteTestMandanten.length > MAX_ERLAUBTE_MANDANTEN) {
    fehler.push(`erlaubteTestMandanten darf höchstens ${MAX_ERLAUBTE_MANDANTEN} Einträge enthalten.`);
  } else {
    const gesehen = new Set();
    for (const m of eingabe.erlaubteTestMandanten) {
      if (typeof m !== "string" || !PRAXISTEST_MANDANT_PRAEFIX_RE.test(m)) {
        fehler.push(`Ungültige Test-Mandanten-ID in erlaubteTestMandanten: ${String(m)}`);
      } else if (!gesehen.has(m)) {
        gesehen.add(m);
        erlaubteTestMandanten.push(m);
      }
    }
  }

  let laufId = null;
  if (eingabe.laufId !== undefined && eingabe.laufId !== null) {
    if (typeof eingabe.laufId !== "string" || !MUSTER_LAUF_ID.test(eingabe.laufId) || PROTO_SCHLUESSEL.has(eingabe.laufId)) {
      fehler.push("laufId muss /^[A-Za-z0-9_-]{1,64}$/ entsprechen und darf kein reservierter Schlüssel sein.");
    } else {
      laufId = eingabe.laufId;
    }
  }

  let aktivePhase = null;
  if (eingabe.aktivePhase !== undefined && eingabe.aktivePhase !== null) {
    if (typeof eingabe.aktivePhase !== "string" || !PHASEN_SET.has(eingabe.aktivePhase)) {
      fehler.push(`aktivePhase muss null oder eine von ${PRAXISTEST_PHASEN.join(", ")} sein.`);
    } else {
      aktivePhase = eingabe.aktivePhase;
    }
  }

  let aktiviertAm = null;
  if (eingabe.aktiviertAmIso !== undefined && eingabe.aktiviertAmIso !== null) {
    aktiviertAm = isoNormalisieren(eingabe.aktiviertAmIso);
    if (!aktiviertAm) fehler.push("aktiviertAmIso muss ein gültiger ISO-8601-Zeitstempel sein.");
  }

  let gueltigBis = null;
  if (eingabe.gueltigBisIso !== undefined && eingabe.gueltigBisIso !== null) {
    gueltigBis = isoNormalisieren(eingabe.gueltigBisIso);
    if (!gueltigBis) fehler.push("gueltigBisIso muss ein gültiger ISO-8601-Zeitstempel sein.");
  }

  let abgeschlossenAm = null;
  if (eingabe.abgeschlossenAmIso !== undefined && eingabe.abgeschlossenAmIso !== null) {
    abgeschlossenAm = isoNormalisieren(eingabe.abgeschlossenAmIso);
    if (!abgeschlossenAm) fehler.push("abgeschlossenAmIso muss ein gültiger ISO-8601-Zeitstempel sein.");
  }

  const abschlussGrund = ausgabeGrundPruefen(eingabe.abschlussGrund, fehler);

  let zusammenfassung = null;
  if (eingabe.zusammenfassung !== undefined && eingabe.zusammenfassung !== null) {
    const ber = bereinigeObjekt(eingabe.zusammenfassung);
    if (!istObjekt(ber)) {
      fehler.push("zusammenfassung muss ein gültiges Objekt ohne verbotene Schlüssel sein.");
    } else {
      zusammenfassung = ber;
    }
  }

  if (aktiviertAm && gueltigBis) {
    const delta = gueltigBis.ms - aktiviertAm.ms;
    if (delta <= 0) {
      fehler.push("gueltigBisIso muss nach aktiviertAmIso liegen.");
    } else if (delta > MAX_TTL_MS) {
      fehler.push(`Gültigkeitsdauer darf höchstens ${MAX_TTL_STUNDEN} Stunden betragen.`);
    }
  }

  if (status === "aktiv") {
    if (!laufId) fehler.push("Bei status='aktiv' ist laufId Pflicht.");
    if (!aktivePhase) fehler.push("Bei status='aktiv' ist aktivePhase Pflicht.");
    if (!aktiviertAm) fehler.push("Bei status='aktiv' ist aktiviertAmIso Pflicht.");
    if (!gueltigBis) fehler.push("Bei status='aktiv' ist gueltigBisIso Pflicht.");
    if (erlaubteTestMandanten.length === 0) {
      fehler.push("Bei status='aktiv' muss erlaubteTestMandanten mindestens einen Mandanten enthalten.");
    }
  }

  const zielUmfang = pruefeZielUmfang(eingabe.zielUmfang, fehler);
  const regulaereGrenzenReferenz = pruefeRegulaereGrenzenReferenz(eingabe.regulaereGrenzenReferenz, fehler);

  if (fehler.length > 0) {
    return { ok: false, fehler: Object.freeze(fehler), konfig: null };
  }

  const konfig = tief({
    v: PRAXISTEST_VERSION,
    status,
    laufId,
    aktivePhase,
    aktiviertAmIso: aktiviertAm ? aktiviertAm.iso : null,
    gueltigBisIso: gueltigBis ? gueltigBis.iso : null,
    abgeschlossenAmIso: abgeschlossenAm ? abgeschlossenAm.iso : null,
    abschlussGrund,
    zusammenfassung,
    erlaubteTestMandanten,
    prepaidBasisMikro,
    gcpGuthabenMikro,
    automatischeAufladungAktiv: false,
    geschuetzteRestreserveMikro,
    technischeKiPruefungBudgetMikro: technischeKiPruefungBudgetMikro === 0 ? 0 : technischeKiPruefungBudgetMikro,
    technischeKiPruefungStatus: "gesperrt_teststopp",
    technischeKiPruefungFreigegeben: false,
    technischeKiPruefungZulaessigerVerbrauchMikro: 0,
    gesamtBudgetMikro,
    phasenMikro,
    tagesGrenzeMikro,
    fenster10MinGrenzeMikro,
    projektObergrenzeMikro,
    warnstufenProzent,
    ersetztAlteTestgrenzeMikro,
    zielUmfang,
    regulaereGrenzenReferenz,
  });

  return { ok: true, fehler: Object.freeze([]), konfig };
}

/**
 * Prüft fail-closed, ob ein Mandant aktuell als Praxistest-Mandant gilt.
 */
export function istPraxistestMandant(mandantId, betriebMeta, konfig, { jetzt = undefined } = {}) {
  if (typeof mandantId !== "string" || !PRAXISTEST_MANDANT_PRAEFIX_RE.test(mandantId)) {
    return false;
  }
  const geprueft = validierePraxistestKonfig(konfig, { jetzt });
  if (!geprueft.ok) return false;
  const k = geprueft.konfig;
  if (k.status !== "aktiv") return false;

  const refMs = jetztMs(jetzt);
  const gueltigBisMs = Date.parse(k.gueltigBisIso);
  if (!Number.isFinite(refMs) || !Number.isFinite(gueltigBisMs) || refMs >= gueltigBisMs) {
    return false;
  }
  if (!k.erlaubteTestMandanten.includes(mandantId)) return false;

  if (betriebMeta !== null && betriebMeta !== undefined) {
    if (!istObjekt(betriebMeta)) return false;
    if (betriebMeta.kategorie === "kunde") return false;
    const istTestMarkiert =
      betriebMeta.istTest === true ||
      betriebMeta.testbetrieb === true ||
      betriebMeta.kategorie === "test";
    if (!istTestMarkiert) return false;
  }

  return true;
}

function extrahiereKostenMikro(ev) {
  if (ev.kostenIstMikro !== null && ev.kostenIstMikro !== undefined) {
    return sicherInt(ev.kostenIstMikro, 0) ? { mikro: ev.kostenIstMikro, unbekannt: false } : null;
  }
  if (ev.kostenReserviertMikro !== null && ev.kostenReserviertMikro !== undefined) {
    return sicherInt(ev.kostenReserviertMikro, 0) ? { mikro: ev.kostenReserviertMikro, unbekannt: true } : null;
  }
  return null;
}

function fehlerStatus(fehler, regulaereGrenzen = null, jetzt = undefined) {
  const refMs = jetztMs(jetzt);
  const reg = istObjekt(regulaereGrenzen) && !hatProtoSchluessel(regulaereGrenzen)
    ? bereinigeObjekt(regulaereGrenzen)
    : { ...PRAXISTEST_VORGABE_2026_12_31.regulaereGrenzenReferenz };
  return tief({
    konfiguriert: true,
    konfigGueltig: false,
    fehler: Array.isArray(fehler) ? [...fehler] : [String(fehler)],
    status: "abgebrochen",
    konfigStatus: null,
    effektiverStatus: "abgebrochen",
    aktiv: false,
    abgelaufen: false,
    erhoehteGrenzenWirksam: false,
    regulaereGrenzenAktiv: true,
    hardStopErreicht: true,
    hardStopGrund: "konfig_ungueltig",
    prepaidBasisEffektivMikro: null,
    restPrepaidMikro: null,
    verfuegbarVorReserveMikro: 0,
    geschuetzterGesamtSockelMikro: 0,
    technischeKiPruefungBudgetMikro: 0,
    technischeKiPruefungStatus: "gesperrt_teststopp",
    technischeKiPruefungFreigegeben: false,
    technischeKiPruefungZulaessigerVerbrauchMikro: 0,
    gesamtBudgetMikro: PRAXISTEST_VORGABE_2026_12_31.gesamtBudgetMikro,
    gesamtVerbrauchtMikro: 0,
    restbudgetMikro: 0,
    historischerVerbrauchMikro: 0,
    historischeEreignisseAnzahl: 0,
    nichtTestVerbrauchMikro: 0,
    nichtTestAufrufe: 0,
    projektVerbrauchtMikro: 0,
    projektObergrenzeMikro: PRAXISTEST_VORGABE_2026_12_31.projektObergrenzeMikro,
    projektObergrenzeVerbleibendMikro: 0,
    heuteBerlin: Number.isFinite(refMs) ? betriebstag(refMs) : null,
    heuteVerbrauchtMikro: 0,
    heuteVerbleibendMikro: 0,
    fenster10MinVerbrauchtMikro: 0,
    fenster10MinVerbleibendMikro: 0,
    aufrufe: 0,
    kostenUnbekanntAnzahl: 0,
    uebersprungeneEreignisse: 0,
    unzugeordnetPhaseMikro: 0,
    proPhase: {},
    auslastungProzent: 0,
    warnstufenProzent: [...PRAXISTEST_WARNSTUFEN_PROZENT],
    warnstufenMikro: {},
    erreichteWarnstufen: [],
    hoechsteWarnstufe: null,
    regulaereGrenzen: reg,
    standIso: Number.isFinite(refMs) ? new Date(refMs).toISOString() : null,
    konfig: null,
  });
}

/**
 * Berechnet den aktuellen Praxistest-Verbrauchs- und Grenzstatus ohne
 * Doppelverrechnung historischer Ereignisse.
 */
export function berechnePraxistestStatus(
  konfig,
  { ereignisse = [], guthaben = null, regulaereGrenzen = null, jetzt = undefined } = {},
) {
  const konfiguriert = konfig !== null && konfig !== undefined;
  const quelle = konfiguriert ? konfig : standardKonfigObjekt();
  const geprueft = validierePraxistestKonfig(quelle, { jetzt });
  if (!geprueft.ok) {
    return fehlerStatus(geprueft.fehler, regulaereGrenzen, jetzt);
  }
  const k = geprueft.konfig;
  const refMs = jetztMs(jetzt);
  if (!Number.isFinite(refMs)) {
    return fehlerStatus(["jetzt muss ein gültiger Zeitpunkt sein."], regulaereGrenzen, Date.now());
  }

  const heuteBerlin = betriebstag(refMs);
  const aktiviertAmMs = k.aktiviertAmIso ? Date.parse(k.aktiviertAmIso) : null;
  const gueltigBisMs = k.gueltigBisIso ? Date.parse(k.gueltigBisIso) : null;
  const erlaubteMenge = new Set(k.erlaubteTestMandanten);

  const phasenSammler = {};
  for (const p of PRAXISTEST_PHASEN) {
    phasenSammler[p] = { verbrauchtMikro: 0, aufrufe: 0 };
  }

  let gesamtVerbrauchtMikro = 0;
  let heuteVerbrauchtMikro = 0;
  let fenster10MinVerbrauchtMikro = 0;
  let aufrufe = 0;
  let kostenUnbekanntAnzahl = 0;
  let historischerVerbrauchMikro = 0;
  let historischeEreignisseAnzahl = 0;
  let nichtTestVerbrauchMikro = 0;
  let nichtTestAufrufe = 0;
  let uebersprungeneEreignisse = 0;
  let unzugeordnetPhaseMikro = 0;

  const geseheneAufrufIds = new Set();
  const liste = Array.isArray(ereignisse) ? ereignisse : [];

  for (const ev of liste) {
    if (!istObjekt(ev)) {
      uebersprungeneEreignisse += 1;
      continue;
    }
    if (typeof ev.aufrufId === "string" && ev.aufrufId) {
      if (geseheneAufrufIds.has(ev.aufrufId)) continue;
      geseheneAufrufIds.add(ev.aufrufId);
    }

    const kosten = extrahiereKostenMikro(ev);
    if (!kosten) {
      uebersprungeneEreignisse += 1;
      continue;
    }

    const evMs = typeof ev.zeitpunktIso === "string" ? Date.parse(ev.zeitpunktIso) : NaN;
    const hatLaufMatch = k.laufId !== null && ev.praxistestLaufId === k.laufId;
    const hatAbweichendeLaufId =
      ev.praxistestLaufId !== null &&
      ev.praxistestLaufId !== undefined &&
      ev.praxistestLaufId !== k.laufId;
    const hatZeitMandantMatch =
      !hatAbweichendeLaufId &&
      aktiviertAmMs !== null &&
      Number.isFinite(evMs) &&
      evMs >= aktiviertAmMs &&
      typeof ev.mandantId === "string" &&
      erlaubteMenge.has(ev.mandantId);

    const gehoertZuLauf = ev.kategorie === "test" && (hatLaufMatch || hatZeitMandantMatch);

    if (!gehoertZuLauf) {
      if (ev.kategorie === "test") {
        const nextHist = addiereSicher(historischerVerbrauchMikro, kosten.mikro);
        if (nextHist === null) return fehlerStatus(["betrag_ueberlauf"], regulaereGrenzen, refMs);
        historischerVerbrauchMikro = nextHist;
        historischeEreignisseAnzahl += 1;
      } else {
        const nextNichtTest = addiereSicher(nichtTestVerbrauchMikro, kosten.mikro);
        if (nextNichtTest === null) return fehlerStatus(["betrag_ueberlauf"], regulaereGrenzen, refMs);
        nichtTestVerbrauchMikro = nextNichtTest;
        nichtTestAufrufe += 1;
      }
      continue;
    }

    const nextGesamt = addiereSicher(gesamtVerbrauchtMikro, kosten.mikro);
    if (nextGesamt === null) return fehlerStatus(["betrag_ueberlauf"], regulaereGrenzen, refMs);
    gesamtVerbrauchtMikro = nextGesamt;
    aufrufe += 1;
    if (kosten.unbekannt) kostenUnbekanntAnzahl += 1;

    const zielPhase = PHASEN_SET.has(ev.praxistestPhase)
      ? ev.praxistestPhase
      : (PHASEN_SET.has(k.aktivePhase) ? k.aktivePhase : null);
    if (zielPhase) {
      const nextPhase = addiereSicher(phasenSammler[zielPhase].verbrauchtMikro, kosten.mikro);
      if (nextPhase === null) return fehlerStatus(["betrag_ueberlauf"], regulaereGrenzen, refMs);
      phasenSammler[zielPhase].verbrauchtMikro = nextPhase;
      phasenSammler[zielPhase].aufrufe += 1;
    } else {
      const nextUnzugeordnet = addiereSicher(unzugeordnetPhaseMikro, kosten.mikro);
      if (nextUnzugeordnet === null) return fehlerStatus(["betrag_ueberlauf"], regulaereGrenzen, refMs);
      unzugeordnetPhaseMikro = nextUnzugeordnet;
    }

    const evTag = typeof ev.datumBerlin === "string" && MUSTER_DATUM.test(ev.datumBerlin) && kalendertagEcht(ev.datumBerlin)
      ? ev.datumBerlin
      : (Number.isFinite(evMs) ? betriebstag(evMs) : null);
    if (evTag === heuteBerlin) {
      const nextHeute = addiereSicher(heuteVerbrauchtMikro, kosten.mikro);
      if (nextHeute === null) return fehlerStatus(["betrag_ueberlauf"], regulaereGrenzen, refMs);
      heuteVerbrauchtMikro = nextHeute;
    }

    if (Number.isFinite(evMs) && evMs >= refMs - FENSTER_10_MIN_MS && evMs <= refMs) {
      const nextFenster = addiereSicher(fenster10MinVerbrauchtMikro, kosten.mikro);
      if (nextFenster === null) return fehlerStatus(["betrag_ueberlauf"], regulaereGrenzen, refMs);
      fenster10MinVerbrauchtMikro = nextFenster;
    }
  }

  const guthabenPrepaidMikro = guthabenPrepaidMikroAuslesen(guthaben);
  const guthabenUngueltig = guthaben !== null && guthaben !== undefined && guthabenPrepaidMikro === undefined;
  const autoReloadVerletzt = Boolean(
    istObjekt(guthaben) && guthaben.automatischeAufladungAktiv === true,
  );
  const prepaidBasisEffektivMikro = guthabenPrepaidMikro !== null && guthabenPrepaidMikro !== undefined
    ? Math.min(k.prepaidBasisMikro, guthabenPrepaidMikro)
    : k.prepaidBasisMikro;

  const projektZwischen = addiereSicher(gesamtVerbrauchtMikro, historischerVerbrauchMikro);
  const projektVerbrauchtMikro = projektZwischen === null
    ? null
    : addiereSicher(projektZwischen, nichtTestVerbrauchMikro);
  const restPrepaidRohMikro = projektVerbrauchtMikro === null
    ? null
    : prepaidBasisEffektivMikro - projektVerbrauchtMikro;
  if (projektVerbrauchtMikro === null || restPrepaidRohMikro === null || !Number.isSafeInteger(restPrepaidRohMikro)) {
    return fehlerStatus(["betrag_ueberlauf"], regulaereGrenzen, refMs);
  }
  const restPrepaidMikro = restPrepaidRohMikro === 0 ? 0 : restPrepaidRohMikro;
  const geschuetzterGesamtSockelMikro = addiereSicher(
    k.geschuetzteRestreserveMikro,
    k.technischeKiPruefungBudgetMikro,
  );
  if (geschuetzterGesamtSockelMikro === null) {
    return fehlerStatus(["betrag_ueberlauf"], regulaereGrenzen, refMs);
  }
  const verfuegbarVorReserveMikro = Math.max(0, restPrepaidMikro - geschuetzterGesamtSockelMikro);

  const gesamtHardStop = gesamtVerbrauchtMikro >= k.gesamtBudgetMikro;
  const projektHardStop = projektVerbrauchtMikro >= k.projektObergrenzeMikro;
  const reserveHardStop =
    (projektVerbrauchtMikro > 0 && restPrepaidMikro <= geschuetzterGesamtSockelMikro) ||
    restPrepaidMikro < geschuetzterGesamtSockelMikro;

  let hardStopGrund = null;
  if (k.status === "hard_stop") hardStopGrund = "status_hard_stop";
  else if (autoReloadVerletzt) hardStopGrund = "automatische_aufladung_aktiv";
  else if (guthabenUngueltig) hardStopGrund = "guthaben_ungueltig";
  else if (projektHardStop) hardStopGrund = "projekt_obergrenze_erreicht";
  else if (gesamtHardStop) hardStopGrund = "gesamt_budget_erreicht";
  else if (reserveHardStop) hardStopGrund = "restreserve_erreicht";

  const hardStopErreicht = hardStopGrund !== null;
  const abgelaufen = Boolean(
    k.status === "aktiv" && gueltigBisMs !== null && refMs >= gueltigBisMs,
  );

  let effektiverStatus = k.status;
  if (k.status === "aktiv" && hardStopErreicht) effektiverStatus = "hard_stop";
  else if (k.status === "aktiv" && abgelaufen) effektiverStatus = "abgelaufen";

  const erhoehteGrenzenWirksam = effektiverStatus === "aktiv";
  const regulaereGrenzenAktiv = !erhoehteGrenzenWirksam;

  const proPhase = {};
  for (const p of PRAXISTEST_PHASEN) {
    const budgetMikro = k.phasenMikro[p];
    const verbrauchtMikro = phasenSammler[p].verbrauchtMikro;
    proPhase[p] = {
      budgetMikro,
      verbrauchtMikro,
      verbleibendMikro: Math.max(0, budgetMikro - verbrauchtMikro),
      aufrufe: phasenSammler[p].aufrufe,
      erschoepft: verbrauchtMikro >= budgetMikro,
    };
  }

  const warnstufenMikro = {};
  const erreichteWarnstufen = [];
  const gesamtVerbrauchtBig = BigInt(gesamtVerbrauchtMikro);
  const gesamtBudgetBig = BigInt(k.gesamtBudgetMikro);
  for (const p of k.warnstufenProzent) {
    const pBig = BigInt(p);
    warnstufenMikro[String(p)] = Number((gesamtBudgetBig * pBig) / 100n);
    if (gesamtVerbrauchtBig * 100n >= gesamtBudgetBig * pBig) {
      erreichteWarnstufen.push(p);
    }
  }
  const hoechsteWarnstufe = erreichteWarnstufen.length > 0
    ? erreichteWarnstufen[erreichteWarnstufen.length - 1]
    : null;
  const auslastungProzent = k.gesamtBudgetMikro > 0
    ? Number((gesamtVerbrauchtBig * 10_000n) / gesamtBudgetBig) / 100
    : 100;

  const reg = istObjekt(regulaereGrenzen) && !hatProtoSchluessel(regulaereGrenzen)
    ? bereinigeObjekt(regulaereGrenzen)
    : { ...k.regulaereGrenzenReferenz };

  return tief({
    konfiguriert,
    konfigGueltig: true,
    fehler: [],
    status: effektiverStatus,
    konfigStatus: k.status,
    effektiverStatus,
    aktiv: erhoehteGrenzenWirksam,
    abgelaufen,
    erhoehteGrenzenWirksam,
    regulaereGrenzenAktiv,
    hardStopErreicht,
    hardStopGrund,
    prepaidBasisEffektivMikro,
    restPrepaidMikro,
    verfuegbarVorReserveMikro,
    geschuetzterGesamtSockelMikro,
    technischeKiPruefungBudgetMikro: k.technischeKiPruefungBudgetMikro,
    technischeKiPruefungStatus: k.technischeKiPruefungStatus,
    technischeKiPruefungFreigegeben: k.technischeKiPruefungFreigegeben,
    technischeKiPruefungZulaessigerVerbrauchMikro: k.technischeKiPruefungZulaessigerVerbrauchMikro,
    gesamtBudgetMikro: k.gesamtBudgetMikro,
    gesamtVerbrauchtMikro,
    restbudgetMikro: Math.max(0, k.gesamtBudgetMikro - gesamtVerbrauchtMikro),
    historischerVerbrauchMikro,
    historischeEreignisseAnzahl,
    nichtTestVerbrauchMikro,
    nichtTestAufrufe,
    projektVerbrauchtMikro,
    projektObergrenzeMikro: k.projektObergrenzeMikro,
    projektObergrenzeVerbleibendMikro: Math.max(0, k.projektObergrenzeMikro - projektVerbrauchtMikro),
    heuteBerlin,
    heuteVerbrauchtMikro,
    heuteVerbleibendMikro: Math.max(0, k.tagesGrenzeMikro - heuteVerbrauchtMikro),
    fenster10MinVerbrauchtMikro,
    fenster10MinVerbleibendMikro: Math.max(0, k.fenster10MinGrenzeMikro - fenster10MinVerbrauchtMikro),
    aufrufe,
    kostenUnbekanntAnzahl,
    uebersprungeneEreignisse,
    unzugeordnetPhaseMikro,
    proPhase,
    auslastungProzent,
    warnstufenProzent: [...k.warnstufenProzent],
    warnstufenMikro,
    erreichteWarnstufen,
    hoechsteWarnstufe,
    regulaereGrenzen: reg,
    standIso: new Date(refMs).toISOString(),
    konfig: k,
  });
}

function validiereStatusStand(statusStand) {
  if (!istObjekt(statusStand)) return false;
  if (statusStand.konfigGueltig === false) return false;
  if (!sicherInt(statusStand.gesamtVerbrauchtMikro, 0)) return false;
  if (!sicherInt(statusStand.heuteVerbrauchtMikro, 0)) return false;
  if (!sicherInt(statusStand.fenster10MinVerbrauchtMikro, 0)) return false;
  if (!Object.hasOwn(statusStand, "historischerVerbrauchMikro") || !sicherInt(statusStand.historischerVerbrauchMikro, 0)) {
    return false;
  }
  if (!Object.hasOwn(statusStand, "nichtTestVerbrauchMikro") || !sicherInt(statusStand.nichtTestVerbrauchMikro, 0)) {
    return false;
  }
  if (!Number.isSafeInteger(statusStand.restPrepaidMikro)) return false;
  if (typeof statusStand.hardStopErreicht !== "boolean") return false;
  if (typeof statusStand.abgelaufen !== "boolean") return false;
  if (typeof statusStand.effektiverStatus !== "string" || !STATI_SET.has(statusStand.effektiverStatus)) return false;
  if (!istObjekt(statusStand.proPhase)) return false;
  for (const p of PRAXISTEST_PHASEN) {
    if (!istObjekt(statusStand.proPhase[p]) || !sicherInt(statusStand.proPhase[p].verbrauchtMikro, 0)) {
      return false;
    }
  }
  return true;
}

/**
 * Atomare fail-closed Prüfung eines einzelnen Praxistest-Aufrufs gegen alle
 * Grenzen (Gesamt, Phase, Tag, 10-Min-Fenster, geschützte Restreserve,
 * Projektobergrenze, TTL, Mandant, Auto-Reload).
 * BE-10B-Übersteuerungsflags werden vollständig ignoriert.
 */
export function pruefePraxistestAufruf(konfig, eingabe = {}) {
  const {
    mandantId,
    betriebMeta = null,
    phase = undefined,
    kostenMaxMikro,
    statusStand = null,
    jetzt = undefined,
    // BE-10B-Übersteuerungsflags werden bewusst nicht ausgewertet:
  } = istObjekt(eingabe) ? eingabe : {};

  const ablehnen = (grund, verletzt = [grund], pruefung = null) =>
    tief({ erlaubt: false, grund, verletzt, pruefung });

  const geprueft = validierePraxistestKonfig(konfig, { jetzt });
  if (!geprueft.ok) return ablehnen("konfig_ungueltig", geprueft.fehler);
  const k = geprueft.konfig;

  if (k.automatischeAufladungAktiv !== false) {
    return ablehnen("automatische_aufladung_aktiv");
  }

  const refMs = jetztMs(jetzt);
  if (!Number.isFinite(refMs)) {
    return ablehnen("zeitpunkt_ungueltig");
  }

  const stand = statusStand === null || statusStand === undefined
    ? berechnePraxistestStatus(k, { jetzt: refMs })
    : statusStand;
  if (!validiereStatusStand(stand)) {
    return ablehnen("status_ungueltig");
  }

  if (k.status !== "aktiv") {
    return ablehnen("praxistest_nicht_aktiv");
  }

  const gueltigBisMs = Date.parse(k.gueltigBisIso);
  if (!Number.isFinite(gueltigBisMs) || refMs >= gueltigBisMs || stand.abgelaufen) {
    return ablehnen("praxistest_abgelaufen");
  }

  if (stand.hardStopErreicht || stand.effektiverStatus === "hard_stop") {
    return ablehnen("hard_stop_aktiv");
  }

  if (stand.effektiverStatus !== "aktiv") {
    return ablehnen("praxistest_nicht_aktiv");
  }

  if (!istPraxistestMandant(mandantId, betriebMeta, k, { jetzt: refMs })) {
    return ablehnen("mandant_nicht_freigegeben");
  }

  const zielPhase = phase === undefined || phase === null ? k.aktivePhase : phase;
  if (typeof zielPhase !== "string" || !PHASEN_SET.has(zielPhase)) {
    return ablehnen("phase_ungueltig");
  }
  if (zielPhase !== k.aktivePhase) {
    return ablehnen("phase_nicht_aktiv");
  }

  if (!sicherInt(kostenMaxMikro, 0)) {
    return ablehnen("kosten_max_ungueltig");
  }

  const gesamtNachMikro = stand.gesamtVerbrauchtMikro + kostenMaxMikro;
  const phaseNachMikro = stand.proPhase[zielPhase].verbrauchtMikro + kostenMaxMikro;
  const heuteNachMikro = stand.heuteVerbrauchtMikro + kostenMaxMikro;
  const fenster10MinNachMikro = stand.fenster10MinVerbrauchtMikro + kostenMaxMikro;
  const restPrepaidNachMikro = stand.restPrepaidMikro - kostenMaxMikro;
  const fremdVerbrauchMikro = addiereSicher(stand.historischerVerbrauchMikro, stand.nichtTestVerbrauchMikro);
  const projektNachMikro = fremdVerbrauchMikro === null ? null : addiereSicher(gesamtNachMikro, fremdVerbrauchMikro);

  if (
    !Number.isSafeInteger(gesamtNachMikro) ||
    !Number.isSafeInteger(phaseNachMikro) ||
    !Number.isSafeInteger(heuteNachMikro) ||
    !Number.isSafeInteger(fenster10MinNachMikro) ||
    !Number.isSafeInteger(restPrepaidNachMikro) ||
    projektNachMikro === null
  ) {
    return ablehnen("betrag_ueberlauf");
  }

  const geschuetzterGesamtSockelMikro = addiereSicher(
    k.geschuetzteRestreserveMikro,
    k.technischeKiPruefungBudgetMikro,
  );
  if (geschuetzterGesamtSockelMikro === null) {
    return ablehnen("betrag_ueberlauf");
  }

  const verletzt = [];
  if (gesamtNachMikro > k.gesamtBudgetMikro) verletzt.push("gesamt_budget_ueberschritten");
  if (phaseNachMikro > k.phasenMikro[zielPhase]) verletzt.push("phasen_budget_ueberschritten");
  if (heuteNachMikro > k.tagesGrenzeMikro) verletzt.push("tages_grenze_ueberschritten");
  if (fenster10MinNachMikro > k.fenster10MinGrenzeMikro) verletzt.push("fenster_10min_ueberschritten");
  if (restPrepaidNachMikro < geschuetzterGesamtSockelMikro) verletzt.push("restreserve_verletzt");
  if (projektNachMikro > k.projektObergrenzeMikro || gesamtNachMikro > k.projektObergrenzeMikro) {
    verletzt.push("projekt_obergrenze_ueberschritten");
  }

  const pruefung = {
    phase: zielPhase,
    kostenMaxMikro,
    gesamtNachMikro,
    phaseNachMikro,
    heuteNachMikro,
    fenster10MinNachMikro,
    restPrepaidNachMikro,
    projektNachMikro,
  };

  if (verletzt.length > 0) {
    return ablehnen(verletzt[0], verletzt, pruefung);
  }
  return tief({ erlaubt: true, grund: null, verletzt: [], pruefung });
}

function storeSchreibPruefen(store, unterSperre) {
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    throw new Error("Praxistest-Budget: store.get / store.setJSON fehlt");
  }
  if (typeof unterSperre !== "function") {
    throw new Error("Praxistest-Budget: unterSperre fehlt");
  }
}

/**
 * Lädt die gespeicherte Praxistest-Konfiguration aus dem Store.
 * Liefert `null` bei leerem Store; wirft bei Lesefehler oder beschädigtem Datensatz.
 */
export async function ladePraxistestKonfig(store) {
  if (!store || typeof store.get !== "function") {
    throw new Error("Praxistest-Budget: store.get fehlt");
  }
  const roh = await store.get(PRAXISTEST_SCHLUESSEL, { type: "json" });
  if (roh === null || roh === undefined) return null;
  const geprueft = validierePraxistestKonfig(roh);
  if (!geprueft.ok) {
    throw new Error(`Praxistest-Budget: gespeicherte Konfiguration ungültig (${geprueft.fehler.join("; ")})`);
  }
  return geprueft.konfig;
}

/**
 * Lädt den aktuellen Praxistest-Status aus dem Store.
 * Leerer Store liefert standardmäßig `status: "bereit"`, `aktiv: false`,
 * `regulaereGrenzenAktiv: true` auf Basis von `PRAXISTEST_VORGABE_2026_12_31`.
 */
export async function ladePraxistestStatus(store, opt = {}) {
  if (!store || typeof store.get !== "function") {
    return fehlerStatus(["store_nicht_verfuegbar"], opt?.regulaereGrenzen ?? null, opt?.jetzt);
  }
  let roh;
  try {
    roh = await store.get(PRAXISTEST_SCHLUESSEL, { type: "json" });
  } catch {
    return fehlerStatus(["lesefehler"], opt?.regulaereGrenzen ?? null, opt?.jetzt);
  }
  if (roh === null || roh === undefined) {
    return berechnePraxistestStatus(null, opt);
  }
  return berechnePraxistestStatus(roh, opt);
}

/**
 * Bereitet ein Praxistest-Budgetprofil im Status `"bereit"` vor (ohne zu aktivieren).
 */
export async function praxistestVorbereiten(store, unterSperre, eingabe = {}, opt = {}) {
  storeSchreibPruefen(store, unterSperre);
  if (!istObjekt(eingabe) || hatProtoSchluessel(eingabe)) {
    return {
      ok: false,
      fehler: Object.freeze(["Eingabe muss ein gültiges Objekt sein."]),
      konfig: null,
      status: null,
    };
  }

  return unterSperre(PRAXISTEST_SPERR_RAUM, async () => {
    if (eingabe.status !== undefined && eingabe.status !== "bereit") {
      return {
        ok: false,
        fehler: Object.freeze(["praxistestVorbereiten darf nur status='bereit' setzen."]),
        konfig: null,
        status: null,
      };
    }

    const refMs = jetztMs(opt.jetzt ?? eingabe.jetzt);
    const bestand = await store.get(PRAXISTEST_SCHLUESSEL, { type: "json" });
    if (bestand !== null && bestand !== undefined) {
      const bestandGeprueft = validierePraxistestKonfig(bestand, { jetzt: refMs });
      if (bestandGeprueft.ok && bestandGeprueft.konfig.status === "aktiv") {
        const gueltigBisMs = Date.parse(bestandGeprueft.konfig.gueltigBisIso);
        if (Number.isFinite(refMs) && Number.isFinite(gueltigBisMs) && refMs < gueltigBisMs) {
          return {
            ok: false,
            fehler: Object.freeze(["praxistest_bereits_aktiv"]),
            konfig: null,
            status: null,
          };
        }
      }
    }

    const bereinigteEingabe = Object.fromEntries(
      Object.entries(eingabe).filter(([, wert]) => wert !== undefined),
    );
    const basis = standardKonfigObjekt();
    if (!Object.hasOwn(bereinigteEingabe, "technischeKiPruefungBudgetMikro")) {
      delete basis.technischeKiPruefungBudgetMikro;
    }
    if (!Object.hasOwn(bereinigteEingabe, "geschuetzteRestreserveMikro")) {
      delete basis.geschuetzteRestreserveMikro;
    }
    const kandidat = {
      ...basis,
      ...bereinigteEingabe,
      status: "bereit",
      laufId: null,
      aktivePhase: null,
      aktiviertAmIso: null,
      gueltigBisIso: null,
      abgeschlossenAmIso: null,
      abschlussGrund: null,
      zusammenfassung: null,
    };
    const geprueft = validierePraxistestKonfig(kandidat, { jetzt: refMs });
    if (!geprueft.ok) {
      return { ok: false, fehler: geprueft.fehler, konfig: null, status: null };
    }
    await store.setJSON(PRAXISTEST_SCHLUESSEL, geprueft.konfig);
    const status = berechnePraxistestStatus(geprueft.konfig, { ...opt, jetzt: refMs });
    return {
      ok: true,
      fehler: Object.freeze([]),
      schluessel: PRAXISTEST_SCHLUESSEL,
      konfig: geprueft.konfig,
      status,
    };
  });
}

/**
 * Aktiviert ein zeitlich befristetes Praxistest-Profil (max. 72 h TTL) unter Sperre.
 */
export async function praxistestAktivieren(
  store,
  unterSperre,
  {
    laufId,
    phase = "erstlauf",
    erlaubteTestMandanten = undefined,
    maxDauerStunden = MAX_TTL_STUNDEN,
    guthabenStatus = null,
    jetzt = undefined,
  } = {},
) {
  storeSchreibPruefen(store, unterSperre);

  return unterSperre(PRAXISTEST_SPERR_RAUM, async () => {
    const refMs = jetztMs(jetzt);
    if (!Number.isFinite(refMs)) {
      return { ok: false, fehler: Object.freeze(["jetzt_ungueltig"]), konfig: null, status: null };
    }
    if (typeof maxDauerStunden !== "number" || !Number.isFinite(maxDauerStunden) || maxDauerStunden <= 0 || maxDauerStunden > MAX_TTL_STUNDEN) {
      return {
        ok: false,
        fehler: Object.freeze([`maxDauerStunden muss > 0 und <= ${MAX_TTL_STUNDEN} sein.`]),
        konfig: null,
        status: null,
      };
    }

    const bestandRoh = await store.get(PRAXISTEST_SCHLUESSEL, { type: "json" });
    let basis;
    if (bestandRoh === null || bestandRoh === undefined) {
      basis = standardKonfigObjekt();
    } else {
      const bestandGeprueft = validierePraxistestKonfig(bestandRoh, { jetzt: refMs });
      if (!bestandGeprueft.ok) {
        return {
          ok: false,
          fehler: Object.freeze(["konfig_beschaedigt", ...bestandGeprueft.fehler]),
          konfig: null,
          status: null,
        };
      }
      basis = bestandGeprueft.konfig;
      if (basis.status === "aktiv") {
        const gueltigBisMs = Date.parse(basis.gueltigBisIso);
        if (Number.isFinite(gueltigBisMs) && refMs < gueltigBisMs) {
          return {
            ok: false,
            fehler: Object.freeze(["praxistest_bereits_aktiv"]),
            konfig: null,
            status: null,
          };
        }
      }
    }

    if (guthabenStatus !== null && guthabenStatus !== undefined) {
      if (!istObjekt(guthabenStatus)) {
        return { ok: false, fehler: Object.freeze(["guthaben_ungueltig"]), konfig: null, status: null };
      }
      if (guthabenStatus.automatischeAufladungAktiv === true) {
        return {
          ok: false,
          fehler: Object.freeze(["automatische_aufladung_aktiv"]),
          konfig: null,
          status: null,
        };
      }
      const prepaidMikro = guthabenPrepaidMikroAuslesen(guthabenStatus);
      if (prepaidMikro === undefined) {
        return { ok: false, fehler: Object.freeze(["guthaben_prepaid_ungueltig"]), konfig: null, status: null };
      }
      const sockelMikro = addiereSicher(basis.geschuetzteRestreserveMikro, basis.technischeKiPruefungBudgetMikro);
      const gesamtBedarfMikro = sockelMikro === null ? null : addiereSicher(basis.gesamtBudgetMikro, sockelMikro);
      if (prepaidMikro !== null && (gesamtBedarfMikro === null || gesamtBedarfMikro > prepaidMikro)) {
        return {
          ok: false,
          fehler: Object.freeze(["prepaid_deckung_unzureichend"]),
          konfig: null,
          status: null,
        };
      }
    }

    const dauerMs = Math.round(maxDauerStunden * STUNDE_MS);
    const kandidat = {
      ...basis,
      status: "aktiv",
      laufId,
      aktivePhase: phase,
      erlaubteTestMandanten: erlaubteTestMandanten === undefined
        ? [...basis.erlaubteTestMandanten]
        : erlaubteTestMandanten,
      aktiviertAmIso: new Date(refMs).toISOString(),
      gueltigBisIso: new Date(refMs + dauerMs).toISOString(),
      abgeschlossenAmIso: null,
      abschlussGrund: null,
      zusammenfassung: null,
    };

    const geprueft = validierePraxistestKonfig(kandidat, { jetzt: refMs });
    if (!geprueft.ok) {
      return { ok: false, fehler: geprueft.fehler, konfig: null, status: null };
    }
    await store.setJSON(PRAXISTEST_SCHLUESSEL, geprueft.konfig);
    const status = berechnePraxistestStatus(geprueft.konfig, { guthaben: guthabenStatus, jetzt: refMs });
    return {
      ok: true,
      fehler: Object.freeze([]),
      schluessel: PRAXISTEST_SCHLUESSEL,
      konfig: geprueft.konfig,
      status,
    };
  });
}

/**
 * Wechselt die aktive Phase eines laufenden, nicht abgelaufenen Praxistests.
 */
export async function praxistestPhaseWechseln(store, unterSperre, { phase, jetzt = undefined } = {}) {
  storeSchreibPruefen(store, unterSperre);

  return unterSperre(PRAXISTEST_SPERR_RAUM, async () => {
    if (typeof phase !== "string" || !PHASEN_SET.has(phase)) {
      return {
        ok: false,
        fehler: Object.freeze([`phase muss eine von ${PRAXISTEST_PHASEN.join(", ")} sein.`]),
        konfig: null,
        status: null,
      };
    }
    const refMs = jetztMs(jetzt);
    if (!Number.isFinite(refMs)) {
      return { ok: false, fehler: Object.freeze(["jetzt_ungueltig"]), konfig: null, status: null };
    }

    const bestandRoh = await store.get(PRAXISTEST_SCHLUESSEL, { type: "json" });
    if (bestandRoh === null || bestandRoh === undefined) {
      return { ok: false, fehler: Object.freeze(["praxistest_nicht_aktiv"]), konfig: null, status: null };
    }
    const bestandGeprueft = validierePraxistestKonfig(bestandRoh, { jetzt: refMs });
    if (!bestandGeprueft.ok) {
      return {
        ok: false,
        fehler: Object.freeze(["konfig_beschaedigt", ...bestandGeprueft.fehler]),
        konfig: null,
        status: null,
      };
    }
    const basis = bestandGeprueft.konfig;
    if (basis.status !== "aktiv") {
      return { ok: false, fehler: Object.freeze(["praxistest_nicht_aktiv"]), konfig: null, status: null };
    }
    if (refMs >= Date.parse(basis.gueltigBisIso)) {
      return { ok: false, fehler: Object.freeze(["praxistest_abgelaufen"]), konfig: null, status: null };
    }

    const kandidat = { ...basis, aktivePhase: phase };
    const geprueft = validierePraxistestKonfig(kandidat, { jetzt: refMs });
    if (!geprueft.ok) {
      return { ok: false, fehler: geprueft.fehler, konfig: null, status: null };
    }
    await store.setJSON(PRAXISTEST_SCHLUESSEL, geprueft.konfig);
    const status = berechnePraxistestStatus(geprueft.konfig, { jetzt: refMs });
    return {
      ok: true,
      fehler: Object.freeze([]),
      schluessel: PRAXISTEST_SCHLUESSEL,
      konfig: geprueft.konfig,
      status,
    };
  });
}

/**
 * Beendet ein Praxistest-Profil und stellt sicher, dass wieder reguläre Grenzen gelten.
 */
export async function praxistestAbschliessen(
  store,
  unterSperre,
  {
    grund = null,
    status = "abgeschlossen",
    zusammenfassung = null,
    jetzt = undefined,
    nurWennAktiv = false,
    erwarteteLaufId = undefined,
  } = {},
) {
  storeSchreibPruefen(store, unterSperre);

  return unterSperre(PRAXISTEST_SPERR_RAUM, async () => {
    if (typeof status !== "string" || !ABSCHLUSS_STATI_SET.has(status)) {
      return {
        ok: false,
        fehler: Object.freeze([`status muss einer von ${[...ABSCHLUSS_STATI_SET].join(", ")} sein.`]),
        konfig: null,
        status: null,
      };
    }
    const refMs = jetztMs(jetzt);
    if (!Number.isFinite(refMs)) {
      return { ok: false, fehler: Object.freeze(["jetzt_ungueltig"]), konfig: null, status: null };
    }

    const bestandRoh = await store.get(PRAXISTEST_SCHLUESSEL, { type: "json" });
    let basis;
    if (bestandRoh === null || bestandRoh === undefined) {
      basis = standardKonfigObjekt();
      if (nurWennAktiv) {
        return {
          ok: true,
          uebersprungen: true,
          grund: "bereits_beendet",
          fehler: Object.freeze([]),
          schluessel: PRAXISTEST_SCHLUESSEL,
          konfig: basis,
          status: berechnePraxistestStatus(basis, { jetzt: refMs }),
        };
      }
    } else {
      const bestandGeprueft = validierePraxistestKonfig(bestandRoh, { jetzt: refMs });
      if (!bestandGeprueft.ok) {
        return {
          ok: false,
          fehler: Object.freeze(["konfig_beschaedigt", ...bestandGeprueft.fehler]),
          konfig: null,
          status: null,
        };
      }
      basis = bestandGeprueft.konfig;
      if (nurWennAktiv && basis.status !== "aktiv") {
        return {
          ok: true,
          uebersprungen: true,
          grund: "bereits_beendet",
          fehler: Object.freeze([]),
          schluessel: PRAXISTEST_SCHLUESSEL,
          konfig: basis,
          status: berechnePraxistestStatus(basis, { jetzt: refMs }),
        };
      }
      if (erwarteteLaufId !== undefined && erwarteteLaufId !== null && basis.laufId !== erwarteteLaufId) {
        return {
          ok: true,
          uebersprungen: true,
          grund: "lauf_id_abweichend",
          fehler: Object.freeze([]),
          schluessel: PRAXISTEST_SCHLUESSEL,
          konfig: basis,
          status: berechnePraxistestStatus(basis, { jetzt: refMs }),
        };
      }
    }

    const istReset = status === "bereit";
    const kandidat = {
      ...basis,
      status,
      ...(istReset ? {
        laufId: null,
        aktiviertAmIso: null,
        gueltigBisIso: null,
      } : {}),
      aktivePhase: null,
      abgeschlossenAmIso: new Date(refMs).toISOString(),
      abschlussGrund: grund,
      zusammenfassung,
    };
    const geprueft = validierePraxistestKonfig(kandidat, { jetzt: refMs });
    if (!geprueft.ok) {
      return { ok: false, fehler: geprueft.fehler, konfig: null, status: null };
    }
    await store.setJSON(PRAXISTEST_SCHLUESSEL, geprueft.konfig);
    const neuerStatus = berechnePraxistestStatus(geprueft.konfig, { jetzt: refMs });
    return {
      ok: true,
      uebersprungen: false,
      fehler: Object.freeze([]),
      schluessel: PRAXISTEST_SCHLUESSEL,
      konfig: geprueft.konfig,
      status: neuerStatus,
    };
  });
}

/**
 * Führt `arbeitFn` innerhalb eines aktivierten Praxistest-Profils aus und setzt
 * das Profil im `finally`-Block garantiert und atomar unter Sperre sowohl bei
 * Erfolg als auch bei Fehler zurück (ohne fremde Läufe oder bereits gesetzte
 * Endstati wie `hard_stop` zu überschreiben).
 */
export async function mitPraxistestProfil(store, unterSperre, aktivierungsEingabe, arbeitFn) {
  storeSchreibPruefen(store, unterSperre);
  if (typeof arbeitFn !== "function") {
    throw new Error("Praxistest-Budget: arbeitFn fehlt");
  }

  const aktivierung = await praxistestAktivieren(store, unterSperre, aktivierungsEingabe);
  if (!aktivierung.ok) {
    throw new Error(`Praxistest-Budget: Aktivierung fehlgeschlagen (${aktivierung.fehler.join("; ")})`);
  }

  let ergebnis;
  let hatAufrufFehler = false;
  let aufrufFehler = null;
  let abschlussFehler = null;
  try {
    ergebnis = await arbeitFn({
      konfig: aktivierung.konfig,
      status: aktivierung.status,
      laufId: aktivierung.konfig.laufId,
    });
  } catch (err) {
    hatAufrufFehler = true;
    aufrufFehler = err;
  } finally {
    const abschlussZeit = aktivierungsEingabe?.jetztAbschluss ?? aktivierungsEingabe?.jetzt;
    try {
      await praxistestAbschliessen(store, unterSperre, {
        status: hatAufrufFehler ? "abgebrochen" : "abgeschlossen",
        grund: hatAufrufFehler ? "lauf_fehler" : "lauf_beendet",
        jetzt: abschlussZeit,
        nurWennAktiv: true,
        erwarteteLaufId: aktivierung.konfig.laufId,
      });
    } catch (abschlussErr) {
      abschlussFehler = abschlussErr;
    }
  }
  if (hatAufrufFehler) throw aufrufFehler;
  if (abschlussFehler) throw abschlussFehler;
  return ergebnis;
}
