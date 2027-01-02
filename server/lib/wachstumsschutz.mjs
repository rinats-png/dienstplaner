/* ==========================================================================
   WACHSTUMSSCHUTZ — 14 Tage, 10 % Toleranz, rollierendes 12-Monatsfenster
   (PREISARCHITEKTUR 2027 § 11, § 25)

   Rein, deterministisch, ohne Systemuhr (`stichtag` JJJJ-MM-TT injiziert).
   Verbote (unverletzlich):
     - Keine rückwirkenden Mitarbeitergebühren
     - Keine automatische kostenpflichtige Tarifumstellung
     - Keine automatische Mitarbeiterlöschung
     - Keine Sperrung vorhandener Dienstpläne
     - Keine Unterbrechung laufender Zeiterfassung
     - Kein Datenverlust
   ========================================================================== */

import { PREISVERSION_BE02, datumGueltig, preisversion, tarifVon } from "./preise.mjs";

const istAbBe02 = (versionId) => typeof versionId === "string"
  && /^\d{4}-\d{2}-\d{2}$/.test(versionId)
  && versionId >= PREISVERSION_BE02;

export const WACHSTUMSSCHUTZ_STANDARD = Object.freeze({
  tage: 14,
  toleranzProzent: 10,
  rollierendeMonate: 12,
  hinweisTage: Object.freeze([1, 14, 15]),
});

export const TOLERANZ_GRENZEN_2027 = Object.freeze({
  basis: Object.freeze({ regulaer: 50, max: 55 }),
  pro: Object.freeze({ regulaer: 150, max: 165 }),
  enterprise: Object.freeze({ regulaer: 300, max: 330 }),
  corporate: Object.freeze({ regulaer: 500, max: 550 }),
});

export const WACHSTUMSSCHUTZ_VERBOTE = Object.freeze({
  rueckwirkendeMaGebuehren: false,
  autoTarifumstellung: false,
  autoMitarbeiterLoeschung: false,
  planSperrung: false,
  zeiterfassungUnterbrechung: false,
  datenverlust: false,
});

const PROTOTYP_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const SCHLUESSEL_TEIL = /^[A-Za-z0-9_.-]{1,120}$/;
const ERLAUBTE_OVERRIDE_FELDER = new Set([
  "tage",
  "toleranzProzent",
  "maxMitarbeiter",
  "kulanzBis",
  "sondervereinbarung",
  "verlaengerungTage",
  "ausnahmeAktiv",
]);
const HINWEIS_ARTEN = Object.freeze({
  1: "hinweis_1",
  30: "info_30",
  55: "tarifwechsel_55",
  62: "erinnerung_62",
  68: "letzte_68",
  69: "letzter_schutztag_69",
  70: "tarifklaerung_70",
});

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const sauberText = (s) => typeof s === "string"
  && s.length <= 500
  && [...s].every((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127 && c !== "<" && c !== ">");

/** Subtrahiert `monate` Kalendermonate UTC-stabil (Tage geklemmt auf Monatsende). */
function monateZurueck(tag, monate) {
  const j = Number(tag.slice(0, 4));
  const m = Number(tag.slice(5, 7));
  const t = Number(tag.slice(8, 10));
  const total = j * 12 + (m - 1) - monate;
  const nj = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const maxTag = new Date(Date.UTC(nj, nm, 0)).getUTCDate();
  const nt = Math.min(t, maxTag);
  return `${String(nj).padStart(4, "0")}-${String(nm).padStart(2, "0")}-${String(nt).padStart(2, "0")}`;
}

/**
 * Validiert einen Betreiber-Override für den Wachstumsschutz.
 * @param {any} override
 * @returns {{ ok: true, override: any } | { ok: false, grund: string }}
 */
export function wachstumsschutzOverridePruefen(override) {
  if (override === null || override === undefined) return { ok: true, override: null };
  if (!istObjekt(override)) return { ok: false, grund: "Wachstumsschutz-Override muss ein Objekt sein." };
  for (const k of Object.keys(override)) {
    if (PROTOTYP_SCHLUESSEL.has(k) || !ERLAUBTE_OVERRIDE_FELDER.has(k)) {
      return { ok: false, grund: `Unbekanntes oder unzulässiges Override-Feld: ${String(k).slice(0, 40)}.` };
    }
  }
  for (const feld of ["tage", "verlaengerungTage", "maxMitarbeiter"]) {
    if (override[feld] !== undefined && override[feld] !== null) {
      if (typeof override[feld] !== "number" || !Number.isInteger(override[feld]) || override[feld] < 0) {
        return { ok: false, grund: `${feld} muss eine ganze Zahl >= 0 sein.` };
      }
    }
  }
  if (override.toleranzProzent !== undefined && override.toleranzProzent !== null) {
    if (typeof override.toleranzProzent !== "number" || !Number.isFinite(override.toleranzProzent)
      || override.toleranzProzent < 0 || override.toleranzProzent > 1000) {
      return { ok: false, grund: "toleranzProzent muss zwischen 0 und 1000 liegen." };
    }
  }
  if (override.kulanzBis !== undefined && override.kulanzBis !== null && !datumGueltig(override.kulanzBis)) {
    return { ok: false, grund: "kulanzBis muss ein gültiges Datum JJJJ-MM-TT sein." };
  }
  if (override.sondervereinbarung !== undefined && override.sondervereinbarung !== null && !sauberText(override.sondervereinbarung)) {
    return { ok: false, grund: "sondervereinbarung ist ungültig (max. 500 Zeichen, keine Steuerzeichen oder spitzen Klammern)." };
  }
  if (override.ausnahmeAktiv !== undefined && typeof override.ausnahmeAktiv !== "boolean") {
    return { ok: false, grund: "ausnahmeAktiv muss ein Boolean sein." };
  }
  return { ok: true, override: { ...override } };
}

/**
 * Ermittelt reguläre Grenze, 10-%-Toleranzgrenze und Schutzfristdauer (inkl. Override).
 * @param {string} versionId
 * @param {string} tarifId
 * @param {any} [override]
 */
export function wachstumsschutzGrenzen(versionId, tarifId, override = null) {
  const v = preisversion(versionId);
  const t = tarifVon(v, tarifId);
  const ws = v.wachstumsschutz || WACHSTUMSSCHUTZ_STANDARD;
  const ov = override && istObjekt(override) ? override : {};
  const basisSchutz = typeof ov.tage === "number" ? ov.tage : (ws.tage ?? WACHSTUMSSCHUTZ_STANDARD.tage);
  const verlaengerung = typeof ov.verlaengerungTage === "number" ? ov.verlaengerungTage : 0;
  const schutzTage = basisSchutz + verlaengerung;
  const toleranzProzent = typeof ov.toleranzProzent === "number"
    ? ov.toleranzProzent
    : (t && typeof t.wachstumsschutzToleranzProzent === "number"
      ? t.wachstumsschutzToleranzProzent
      : WACHSTUMSSCHUTZ_STANDARD.toleranzProzent);

  const regulaerMax = typeof ov.maxMitarbeiter === "number"
    ? ov.maxMitarbeiter
    : (t && typeof t.maxMitarbeiter === "number" ? t.maxMitarbeiter : null);

  let toleranzMax = null;
  if (regulaerMax !== null) {
    if (typeof ov.maxMitarbeiter !== "number"
      && typeof ov.toleranzProzent !== "number"
      && t && typeof t.wachstumsschutzMaxMitarbeiter === "number") {
      toleranzMax = t.wachstumsschutzMaxMitarbeiter;
    } else {
      // Ganze Personen abrunden. Eine vertraglich bestimmte Quote hat Vorrang.
      const zusatz = Math.floor(regulaerMax * toleranzProzent / 100);
      toleranzMax = regulaerMax + (ov.toleranzProzent !== undefined || !istAbBe02(versionId)
        ? zusatz : Math.max(2, zusatz));
    }
  }

  return {
    regulaerMax,
    toleranzProzent,
    toleranzMax,
    schutzTage,
    rollierendeMonate: ws.rollierendeMonate ?? WACHSTUMSSCHUTZ_STANDARD.rollierendeMonate,
    kulanzBis: typeof ov.kulanzBis === "string" && datumGueltig(ov.kulanzBis) ? ov.kulanzBis : null,
    ausnahmeAktiv: ov.ausnahmeAktiv === true,
    sondervereinbarung: typeof ov.sondervereinbarung === "string" ? ov.sondervereinbarung : null,
  };
}

/**
 * Bewertet den Wachstumsschutz eines Kunden am Stichtag (rein, keine Systemuhr).
 * @param {any} zustand
 * @param {{
 *   versionId: string,
 *   tarifId: string,
 *   aktiveMitarbeiter: number,
 *   stichtag: string,
 *   override?: any,
 *   istNeukunde?: boolean,
 *   antiUmgehungFlags?: any[],
 * }} eingabe
 */
export function wachstumsschutzBewerten(zustand, eingabe) {
  const {
    versionId,
    tarifId,
    aktiveMitarbeiter,
    stichtag,
    override = null,
    istNeukunde = false,
    antiUmgehungFlags = [],
  } = eingabe;
  if (!datumGueltig(stichtag)) throw new Error(`Ungültiger Stichtag: ${String(stichtag)}`);
  if (typeof aktiveMitarbeiter !== "number" || !Number.isFinite(aktiveMitarbeiter) || aktiveMitarbeiter < 0) {
    throw new Error(`Ungültige Mitarbeiterzahl (fail-closed): ${String(aktiveMitarbeiter)}`);
  }
  const ma = Math.round(aktiveMitarbeiter);
  const effOverride = override !== null ? override : (zustand && zustand.override ? zustand.override : null);
  const ovPr = wachstumsschutzOverridePruefen(effOverride);
  if (!ovPr.ok) throw new Error(/** @type {{ ok: false, grund: string }} */ (ovPr).grund);
  const grenzen = wachstumsschutzGrenzen(versionId, tarifId, ovPr.override);

  const bisherTage = zustand && Array.isArray(zustand.ueberschreitungsTage)
    ? [...new Set(zustand.ueberschreitungsTage.filter((t) => datumGueltig(t)))].sort()
    : [];
  const bisherHinweise = zustand && Array.isArray(zustand.ausgeloesteHinweise)
    ? [...zustand.ausgeloesteHinweise]
    : [];
  const fensterStart = monateZurueck(stichtag, grenzen.rollierendeMonate);
  const tageImFensterVorher = bisherTage.filter((t) => t > fensterStart && t <= stichtag);
  const antiUmgehungAktiv = Array.isArray(antiUmgehungFlags) && antiUmgehungFlags.some((f) => f && f.zaehltTrotzdem === true);

  const basis = {
    stichtag,
    tarifId,
    aktiveMitarbeiter: ma,
    ...grenzen,
    rueckwirkendeGebuehr: 0,
    autoUmstellung: false,
    betriebEingeschraenkt: false,
    antiUmgehungAktiv,
    verbote: WACHSTUMSSCHUTZ_VERBOTE,
  };

  /* Kulanz / Sondervereinbarung geht vor Klärungszwang. */
  if (grenzen.ausnahmeAktiv || (grenzen.kulanzBis && grenzen.kulanzBis >= stichtag)) {
    return {
      ...basis,
      status: "kulanz_override",
      verbrauchtTage: tageImFensterVorher.length,
      restTage: Math.max(0, grenzen.schutzTage - tageImFensterVorher.length),
      sofortKlaerung: false,
      hinweisArt: null,
      zustand: {
        tarif: tarifId,
        ...(ovPr.override ? { override: ovPr.override } : {}),
        ueberschreitungsTage: bisherTage,
        ausgeloesteHinweise: bisherHinweise,
        letzterTarifWechselAm: (zustand && zustand.letzterTarifWechselAm) || null,
      },
    };
  }

  /* Fall #11: Neukunde mit > 500 Mitarbeitenden erhält direkt Individual (kein Wachstumsschutz). */
  if (istNeukunde && ma > 500) {
    return {
      ...basis,
      status: "individual_erforderlich",
      empfohlenerTarif: "individual",
      verbrauchtTage: 0,
      restTage: 0,
      sofortKlaerung: true,
      hinweisArt: "toleranz_ueberschritten",
      zustand: {
        tarif: tarifId,
        ...(ovPr.override ? { override: ovPr.override } : {}),
        ueberschreitungsTage: bisherTage,
        ausgeloesteHinweise: bisherHinweise,
        letzterTarifWechselAm: (zustand && zustand.letzterTarifWechselAm) || null,
      },
    };
  }

  /* Tarif ohne Obergrenze (Individual). */
  if (grenzen.regulaerMax === null || grenzen.toleranzMax === null) {
    return {
      ...basis,
      status: "im_tarif",
      verbrauchtTage: 0,
      restTage: grenzen.schutzTage,
      sofortKlaerung: false,
      hinweisArt: null,
      zustand: {
        tarif: tarifId,
        ...(ovPr.override ? { override: ovPr.override } : {}),
        ueberschreitungsTage: bisherTage,
        ausgeloesteHinweise: bisherHinweise,
        letzterTarifWechselAm: (zustand && zustand.letzterTarifWechselAm) || null,
      },
    };
  }

  /* Im regulären Tarif: verbrauchte Tage im rollierenden 12-Monatsfenster bleiben erhalten (KEIN Reset!). */
  if (ma <= grenzen.regulaerMax) {
    const warnung = ma >= grenzen.regulaerMax ? "grenze_100"
      : ma * 10 >= grenzen.regulaerMax * 9 ? "grenze_90" : null;
    const letzter = bisherHinweise.at(-1);
    if (warnung && letzter?.art !== warnung && !bisherHinweise.some(h => h.art === warnung && h.stichtag === stichtag)) {
      bisherHinweise.push({ art: warnung, stichtag, tagNr: tageImFensterVorher.length });
    }
    return {
      ...basis,
      status: "im_tarif",
      verbrauchtTage: tageImFensterVorher.length,
      restTage: Math.max(0, grenzen.schutzTage - tageImFensterVorher.length),
      sofortKlaerung: false,
      hinweisArt: warnung,
      zustand: {
        tarif: tarifId,
        ...(ovPr.override ? { override: ovPr.override } : {}),
        ueberschreitungsTage: bisherTage,
        ausgeloesteHinweise: bisherHinweise,
        letzterTarifWechselAm: (zustand && zustand.letzterTarifWechselAm) || null,
      },
    };
  }

  /* Oberhalb der 10-%-Toleranz: Tag mitzählen, unmittelbare Tarifklärung, keine Auto-Umstellung, keine Strafe. */
  if (ma > grenzen.toleranzMax) {
    const alleTage = bisherTage.includes(stichtag) ? bisherTage : [...bisherTage, stichtag].sort();
    const tageImFenster = alleTage.filter((t) => t > fensterStart && t <= stichtag);
    const verbrauchtTage = tageImFenster.length;
    const neuHinweise = bisherHinweise.some((h) => h.stichtag === stichtag && h.art === "toleranz_ueberschritten")
      ? bisherHinweise
      : [...bisherHinweise, { tagNr: verbrauchtTage, stichtag, art: "toleranz_ueberschritten" }];
    return {
      ...basis,
      status: "toleranz_ueberschritten",
      verbrauchtTage,
      restTage: Math.max(0, grenzen.schutzTage - verbrauchtTage),
      sofortKlaerung: true,
      hinweisArt: "toleranz_ueberschritten",
      zustand: {
        tarif: tarifId,
        ...(ovPr.override ? { override: ovPr.override } : {}),
        ueberschreitungsTage: alleTage,
        ausgeloesteHinweise: neuHinweise,
        letzterTarifWechselAm: (zustand && zustand.letzterTarifWechselAm) || null,
      },
    };
  }

  /* Innerhalb der Toleranz (regulaerMax < ma <= toleranzMax): tatsächlichen Überschreitungstag erfassen. */
  const alleTage = bisherTage.includes(stichtag) ? bisherTage : [...bisherTage, stichtag].sort();
  const tageImFenster = alleTage.filter((t) => t > fensterStart && t <= stichtag);
  const verbrauchtTage = tageImFenster.length;
  const restTage = Math.max(0, grenzen.schutzTage - verbrauchtTage);
  const hinweisArt = grenzen.schutzTage === 69
    ? (HINWEIS_ARTEN[verbrauchtTage] ?? (verbrauchtTage > 69 ? "tarifklaerung_70" : null))
    : verbrauchtTage > grenzen.schutzTage ? "tarifklaerung"
      : verbrauchtTage === grenzen.schutzTage ? "letzter_schutztag"
        : verbrauchtTage === 1 ? "hinweis_1" : null;
  const neuHinweise = [...bisherHinweise];
  if (hinweisArt && !neuHinweise.some((h) => h.stichtag === stichtag && h.art === hinweisArt)) {
    neuHinweise.push({ tagNr: verbrauchtTage, stichtag, art: hinweisArt });
  }

  const ueberFrist = verbrauchtTage > grenzen.schutzTage;
  return {
    ...basis,
    status: ueberFrist ? "tarifklaerung_erforderlich" : "wachstumsschutz_aktiv",
    verbrauchtTage,
    restTage,
    sofortKlaerung: ueberFrist,
    hinweisArt,
    zustand: {
      tarif: tarifId,
      ...(ovPr.override ? { override: ovPr.override } : {}),
      ueberschreitungsTage: alleTage,
      ausgeloesteHinweise: neuHinweise,
      letzterTarifWechselAm: (zustand && zustand.letzterTarifWechselAm) || null,
    },
  };
}

/**
 * Erzeugt ein kompaktes Anzeigeobjekt für Kundenleitung und Betreiber.
 * @param {ReturnType<typeof wachstumsschutzBewerten>} bewertung
 */
export function wachstumsschutzAnzeige(bewertung) {
  const hinweisListe = bewertung.schutzTage === WACHSTUMSSCHUTZ_STANDARD.tage
    ? WACHSTUMSSCHUTZ_STANDARD.hinweisTage
    : [...new Set([
        ...WACHSTUMSSCHUTZ_STANDARD.hinweisTage.filter((t) => t < bewertung.schutzTage),
        bewertung.schutzTage,
        bewertung.schutzTage + 1,
      ])].sort((a, b) => a - b);
  const naechsterHinweisTag = hinweisListe.find((t) => t > bewertung.verbrauchtTage) ?? null;
  let text = bewertung.hinweisArt === "grenze_100" ? "100 % der vereinbarten Mitarbeiterzahl erreicht."
    : bewertung.hinweisArt === "grenze_90" ? "Mindestens 90 % der vereinbarten Mitarbeiterzahl erreicht."
      : "Innerhalb der regulären Tarifgrenze.";
  if (bewertung.status === "kulanz_override") {
    text = bewertung.kulanzBis
      ? `Kulanz-/Sonderregelung aktiv bis ${bewertung.kulanzBis}.`
      : "Dauerhafte Sonderregelung für Wachstumsschutz aktiv.";
  } else if (bewertung.status === "individual_erforderlich") {
    text = "Über 500 aktive Mitarbeitende: Individuelles Angebot (CENTRIC Individual) erforderlich.";
  } else if (bewertung.status === "toleranz_ueberschritten") {
    text = `Toleranzgrenze (${bewertung.toleranzMax}) überschritten: unmittelbare Tarifklärung erforderlich. Der laufende Betrieb bleibt uneingeschränkt.`;
  } else if (bewertung.status === "tarifklaerung_erforderlich") {
    text = `Wachstumsschutz (${bewertung.schutzTage} Tage) ausgeschöpft: Tarifklärung erforderlich. Keine weitere Neuanlage über der Grenze. Bestehende Daten und Dienstpläne bleiben nutzbar.`;
  } else if (bewertung.status === "wachstumsschutz_aktiv") {
    text = `Wachstumsschutz aktiv: Tag ${bewertung.verbrauchtTage} von ${bewertung.schutzTage} (${bewertung.restTage} Resttage). Keine rückwirkenden Gebühren.`;
  }
  return {
    restTage: bewertung.restTage,
    schutzTage: bewertung.schutzTage,
    verbrauchtTage: bewertung.verbrauchtTage,
    regulaerMax: bewertung.regulaerMax,
    toleranzMax: bewertung.toleranzMax,
    status: bewertung.status,
    naechsterHinweisTag,
    text,
    verbote: WACHSTUMSSCHUTZ_VERBOTE,
  };
}

/**
 * Einheitlicher Ablageschlüssel für den Wachstumsschutz-Zustand eines Mandanten
 * (identisch zu `preisverwaltung.mjs`, lehnt `..` und unzulässige Zeichen ab).
 * @param {string} raum
 * @param {string} mandantId
 * @returns {string}
 */
export function wachstumsschutzSchluessel(raum, mandantId) {
  const r = String(raum || "");
  const m = String(mandantId || "");
  if (!SCHLUESSEL_TEIL.test(r) || !SCHLUESSEL_TEIL.test(m) || r.includes("..") || m.includes("..")) {
    throw new Error("Ungültiger Raum oder mandantId für Wachstumsschutz.");
  }
  return `preisverwaltung:wachstumsschutz:${r}:${m}`;
}

/**
 * Prüft einen persistierten Wachstumsschutz-Datensatz auf strukturelle Integrität (fail-closed).
 * @param {any} doc
 * @returns {{ ok: true } | { ok: false, grund: string }}
 */
export function wachstumsschutzZustandPruefen(doc) {
  if (doc === null || doc === undefined) return { ok: true };
  if (!istObjekt(doc)) {
    return { ok: false, grund: "Wachstumsschutz-Datensatz ist beschädigt (fail-closed)." };
  }
  if (doc.historie !== undefined && !Array.isArray(doc.historie)) {
    return { ok: false, grund: "Wachstumsschutz-Historie ist beschädigt (fail-closed)." };
  }
  if (doc.ueberschreitungsTage !== undefined && !Array.isArray(doc.ueberschreitungsTage)) {
    return { ok: false, grund: "Wachstumsschutz-Tage sind beschädigt (fail-closed)." };
  }
  if (doc.ausgeloesteHinweise !== undefined && !Array.isArray(doc.ausgeloesteHinweise)) {
    return { ok: false, grund: "Wachstumsschutz-Hinweise sind beschädigt (fail-closed)." };
  }
  return { ok: true };
}

/**
 * Aktualisiert `letzterTarifWechselAm` (und optional `tarif`) in einem bestehenden
 * Wachstumsschutz-Datensatz, ohne Override, Historie oder rollierende
 * Überschreitungstage zu verlieren oder zurückzusetzen (rein, fail-closed).
 * @param {any} doc
 * @param {{ datum: string, tarif?: string|null, aktualisiertAm?: string|null }} eingabe
 * @returns {{ ok: true, zustand: Record<string, any>, geaendert: boolean } | { ok: false, grund: string }}
 */
export function wachstumsschutzTarifwechselVermerken(doc, eingabe) {
  const pr = wachstumsschutzZustandPruefen(doc);
  if (!pr.ok) return { ok: false, grund: "grund" in pr ? pr.grund : "Wachstumsschutz-Zustand ungültig." };
  if (!eingabe || typeof eingabe.datum !== "string" || !datumGueltig(eingabe.datum)) {
    return { ok: false, grund: "Ungültiges Tarifwechsel-Datum (JJJJ-MM-TT erwartet)." };
  }
  const basis = doc ? { ...doc } : {};
  const bisherDatum = typeof basis.letzterTarifWechselAm === "string" && datumGueltig(basis.letzterTarifWechselAm)
    ? basis.letzterTarifWechselAm
    : null;
  const neuesDatum = !bisherDatum || eingabe.datum >= bisherDatum ? eingabe.datum : bisherDatum;
  const neuerTarif = typeof eingabe.tarif === "string" && eingabe.tarif.trim()
    ? eingabe.tarif.trim()
    : (typeof basis.tarif === "string" ? basis.tarif : null);
  const geaendert = neuesDatum !== basis.letzterTarifWechselAm
    || (neuerTarif !== null && neuerTarif !== basis.tarif);
  const zustand = {
    ...basis,
    ...(neuerTarif !== null ? { tarif: neuerTarif } : {}),
    ueberschreitungsTage: Array.isArray(basis.ueberschreitungsTage) ? [...basis.ueberschreitungsTage] : [],
    ausgeloesteHinweise: Array.isArray(basis.ausgeloesteHinweise) ? [...basis.ausgeloesteHinweise] : [],
    letzterTarifWechselAm: neuesDatum,
    ...(eingabe.aktualisiertAm ? { aktualisiertAm: eingabe.aktualisiertAm } : {}),
  };
  return { ok: true, zustand, geaendert };
}
