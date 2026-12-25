/* ==========================================================================
   MODUL PEBEM — § 113c SGB XI Pflege-Personalbemessung (rein, client- & serverfähig)

   Grundsätze:
     - Strikte Versorgungstrennung:
         "vollstationaer" → bewertbar (sofern Daten valide)
         "ambulant" | "gemischt" | "beides" | null | unbekannt
           → ausdrücklich zustand: "nicht_anwendbar" mit Hinweis auf den
             Landesrahmenvertrag (FN-12); keine Vermischung!
     - Versionierte Rechtsquellen-Konfiguration (append-only versionen[]).
       Standard-Gerüst enthält KEINE erfundenen Zahlen: anhaltswerte = null,
       fachkraftAnteilZiel = null, pruefstatus = "vorlaeufig" (fail-closed über
       server/lib/regelstatus.mjs).
     - Harte Ablehnung bei negativen Zahlen, NaN/Infinity oder Betreuungskräften
       (§ 43b SGB XI über istBetreuungsQualifikation aus modul-pflegequal.mjs)
       in Pflege-/Fachkraftzählungen.
     - Warnungen bei fehlenden Pflegegraden, veraltetem stand, vorläufigem/
       abgelaufenem/zurückgezogenem pruefstatus sowie ambulanter Versorgung.
     - Nur Hinweis/Achtung — NIE eine harte Besetzungssperre (sperrt: false).
     - Historisierung: jedes Ergebnis trägt pebemVersion, stand, quelle und
       pruefstatus.
   ========================================================================== */
import { kanonischerStatus, regelWirkung, zeitpunktIso } from "./regelstatus.mjs";
import { istBetreuungsQualifikation } from "./modul-pflegequal.mjs";

export const PEBEM_VERSORGUNGSFORMEN = Object.freeze(["vollstationaer", "ambulant"]);
export const PEBEM_PFLEGEGRADE = Object.freeze(["pg1", "pg2", "pg3", "pg4", "pg5"]);
export const PEBEM_STAND_WARN_TAGE = 365;

const TAG = /^\d{4}-\d{2}-\d{2}$/;
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const voll = (s) => typeof s === "string" && s.trim().length > 0;
const tagGueltig = (t) => typeof t === "string" && TAG.test(t)
  && !Number.isNaN(Date.parse(`${t}T00:00:00Z`))
  && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;
const urlOk = (u) => u === null || (typeof u === "string" && /^https:\/\/[^\s]+$/.test(u));
const tageZwischen = (altTag, neuTag) => Math.floor((Date.parse(`${neuTag}T00:00:00Z`) - Date.parse(`${altTag}T00:00:00Z`)) / 86400000);

/**
 * Initiales, unveränderliches Vorlagen-Gerüst (append-only versionen[]).
 * Bewusst ohne hartcodierte § 113c-Anhaltswerte oder Fachkraftquoten.
 */
export const PEBEM_STANDARD_VERSIONEN = Object.freeze([
  Object.freeze({
    version: "113c-vorlaeufig-1",
    gueltigVon: null,
    gueltigBis: null,
    bundesland: null,
    quelle: "§ 113c SGB XI (PeBeM)",
    fundstelle: "Bundesweite Personalbemessung — konkrete Anhaltswerte und Landesrahmenvertrag extern zu prüfen",
    quellenUrl: "https://www.gesetze-im-internet.de/sgb_11/__113c.html",
    stand: null,
    pruefstatus: "vorlaeufig",
    geprueftAm: null,
    mappingNiveaus: Object.freeze({}),
    anhaltswerte: null,
    fachkraftAnteilZiel: null,
  }),
]);

/**
 * Prüft eine einzelne versionierte § 113c-Fassung.
 * @param {any} fassung
 * @param {{ heute?: string }} [opt]
 */
export function pruefePebemFassung(fassung, { heute } = {}) {
  const fehler = [];
  const warnungen = [];

  if (!istObjekt(fassung)) {
    return {
      ok: false,
      fehler: ["PeBeM-Fassung muss ein Objekt sein."],
      warnungen,
      pruefstatus: "vorlaeufig",
      wirkung: "hinweis",
      veraltet: true,
      nochNichtGueltig: false,
    };
  }

  if (heute !== undefined && heute !== null && !tagGueltig(heute))
    fehler.push("heute ist kein gültiges Datum (JJJJ-MM-TT).");
  if (!voll(fassung.version)) fehler.push("version fehlt.");
  if (fassung.gueltigVon !== null && fassung.gueltigVon !== undefined && !tagGueltig(fassung.gueltigVon))
    fehler.push("gueltigVon ist kein gültiges Datum (JJJJ-MM-TT).");
  if (fassung.gueltigBis !== null && fassung.gueltigBis !== undefined && !tagGueltig(fassung.gueltigBis))
    fehler.push("gueltigBis ist kein gültiges Datum (JJJJ-MM-TT).");
  if (tagGueltig(fassung.gueltigVon) && tagGueltig(fassung.gueltigBis) && fassung.gueltigBis < fassung.gueltigVon)
    fehler.push("gueltigBis liegt vor gueltigVon.");
  if (fassung.geprueftAm !== null && fassung.geprueftAm !== undefined && zeitpunktIso(fassung.geprueftAm) === null)
    fehler.push("geprueftAm ist kein gültiges Datum (JJJJ-MM-TT oder ISO-Zeitstempel).");
  if (fassung.bundesland !== null && fassung.bundesland !== undefined && typeof fassung.bundesland !== "string")
    fehler.push("bundesland muss Zeichenkette oder null sein.");
  if (fassung.quelle !== null && fassung.quelle !== undefined && typeof fassung.quelle !== "string")
    fehler.push("quelle muss Zeichenkette oder null sein.");
  if (fassung.fundstelle !== null && fassung.fundstelle !== undefined && typeof fassung.fundstelle !== "string")
    fehler.push("fundstelle muss Zeichenkette oder null sein.");
  if (!urlOk(fassung.quellenUrl ?? null))
    fehler.push("quellenUrl muss eine https://-URL oder null sein.");
  if (fassung.stand !== null && fassung.stand !== undefined && !tagGueltig(fassung.stand))
    fehler.push("stand muss JJJJ-MM-TT oder null sein.");

  if (!istObjekt(fassung.mappingNiveaus)) {
    fehler.push("mappingNiveaus muss ein Objekt sein.");
  }

  if (fassung.anhaltswerte !== null && fassung.anhaltswerte !== undefined) {
    if (!istObjekt(fassung.anhaltswerte)) {
      fehler.push("anhaltswerte muss null oder ein Objekt mit nicht-negativen Zahlen sein.");
    } else {
      for (const [k, v] of Object.entries(fassung.anhaltswerte)) {
        if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
          fehler.push(`anhaltswerte.${k} muss eine nicht-negative, endliche Zahl sein.`);
        }
      }
    }
  }

  if (fassung.fachkraftAnteilZiel !== null && fassung.fachkraftAnteilZiel !== undefined) {
    if (typeof fassung.fachkraftAnteilZiel !== "number" || !Number.isFinite(fassung.fachkraftAnteilZiel)
      || fassung.fachkraftAnteilZiel < 0 || fassung.fachkraftAnteilZiel > 1) {
      fehler.push("fachkraftAnteilZiel muss zwischen 0 und 1 liegen oder null sein.");
    }
  }

  const heuteOk = heute === undefined || heute === null || tagGueltig(heute);
  const pruefstatus = heuteOk
    ? kanonischerStatus({
      pruefstatus: fassung.pruefstatus,
      quelle: fassung.quelle,
      fundstelle: fassung.fundstelle,
      version: fassung.version,
      gueltigAb: fassung.gueltigVon,
      gueltigBis: fassung.gueltigBis,
      geprueftAm: fassung.geprueftAm,
    }, { herkunft: "kanonisch", heute })
    : "vorlaeufig";
  const nochNichtGueltig = !!(heuteOk && tagGueltig(heute) && tagGueltig(fassung.gueltigVon) && heute < fassung.gueltigVon);
  const wirkung = nochNichtGueltig && pruefstatus === "geprueft" ? "hinweis" : regelWirkung(pruefstatus);

  if (nochNichtGueltig && pruefstatus === "geprueft") {
    warnungen.push(`PeBeM-Fassung gilt erst ab ${fassung.gueltigVon} — am Stichtag ${heute} noch nicht gültig (höchstens Hinweis).`);
  }
  if (fassung.pruefstatus === "geprueft" && pruefstatus !== "geprueft") {
    warnungen.push(pruefstatus === "abgelaufen"
      ? "PeBeM-Fassung ist abgelaufen (gueltigBis überschritten) — höchstens Hinweis."
      : "PeBeM-Fassung als „geprueft“ markiert, Metadaten unvollständig — fail-closed als „vorlaeufig“ behandelt.");
  }
  if (pruefstatus === "vorlaeufig") warnungen.push("Rechtsquellen-Prüfstatus ist vorläufig — Ergebnisse dienen nur zur Orientierung.");
  if (pruefstatus === "abgelaufen") warnungen.push("PeBeM-Fassung ist abgelaufen — bitte aktuelle Fassung prüfen.");
  if (pruefstatus === "zurueckgezogen") warnungen.push("PeBeM-Fassung ist zurückgezogen — keine Wirkung.");

  let veraltet = false;
  if (!tagGueltig(fassung.stand) || !heuteOk) {
    veraltet = true;
    if (!tagGueltig(fassung.stand)) warnungen.push("Stand der PeBeM-Fassung fehlt — Aktualität nicht belegt.");
  } else if (tagGueltig(heute)) {
    const alterTage = tageZwischen(fassung.stand, heute);
    if (alterTage > PEBEM_STAND_WARN_TAGE) {
      veraltet = true;
      warnungen.push(`Stand der PeBeM-Fassung (${fassung.stand}) ist älter als ${PEBEM_STAND_WARN_TAGE} Tage.`);
    } else if (alterTage < 0) {
      warnungen.push(`Stand der PeBeM-Fassung (${fassung.stand}) liegt in der Zukunft — Aktualität prüfen.`);
    }
  }

  if (fassung.anhaltswerte === null || fassung.anhaltswerte === undefined) {
    warnungen.push("Keine Anhaltswerte hinterlegt (null) — es werden keine gesetzlichen Richtwerte unterstellt.");
  }
  if (fassung.fachkraftAnteilZiel === null || fassung.fachkraftAnteilZiel === undefined) {
    warnungen.push("Kein Fachkraft-Zielanteil hinterlegt (null) — kein Soll-Abgleich möglich.");
  }

  return { ok: fehler.length === 0, fehler, warnungen, pruefstatus, wirkung, veraltet, nochNichtGueltig };
}

/** Friert ein Objekt oder Array rekursiv ein (verhindert nachträgliche Mutation verschachtelter Felder). */
function tiefEinfrieren(x) {
  if (x === null || typeof x !== "object" || Object.isFrozen(x)) return x;
  if (Array.isArray(x)) {
    const kopie = x.map((item) => tiefEinfrieren(item));
    return Object.freeze(kopie);
  }
  const kopie = {};
  for (const [k, v] of Object.entries(x)) kopie[k] = tiefEinfrieren(v);
  return Object.freeze(kopie);
}

/**
 * Hängt eine neue PeBeM-Fassung unveränderlich (append-only) an `versionen[]` an.
 * @param {readonly any[]} versionen
 * @param {any} neueFassung
 * @param {{ heute?: string }} [opt]
 */
export function pebemVersionAnhaengen(versionen, neueFassung, { heute } = {}) {
  if (!Array.isArray(versionen)) return { ok: false, fehler: ["versionen muss eine Liste sein."] };
  const pr = pruefePebemFassung(neueFassung, { heute });
  if (!pr.ok) return { ok: false, fehler: pr.fehler, warnungen: pr.warnungen };
  const neuVersion = neueFassung.version.trim();
  if (versionen.some((v) => istObjekt(v) && typeof v.version === "string" && v.version.trim() === neuVersion)) {
    return { ok: false, fehler: [`Version „${neuVersion}“ existiert bereits (append-only).`] };
  }
  if (tagGueltig(neueFassung.gueltigVon)) {
    for (const v of versionen) {
      if (istObjekt(v) && tagGueltig(v.gueltigVon) && neueFassung.gueltigVon <= v.gueltigVon) {
        return { ok: false, fehler: [`Neue Fassung (${neueFassung.gueltigVon}) muss zeitlich nach allen Vorgängern gelten (konfligiert mit ${v.version}: ${v.gueltigVon}).`] };
      }
    }
  }
  const eingefroren = tiefEinfrieren({ ...neueFassung, version: neuVersion, pruefstatus: pr.pruefstatus });
  return { ok: true, versionen: Object.freeze([...versionen, eingefroren]), fassung: eingefroren, warnungen: pr.warnungen };
}

/** Hilfsprüfung für Zahlenfelder: lehnt negative Werte, NaN, Infinity und falsche Typen ab. */
function zahlPruefen(wert, feld, fehler) {
  if (wert === null || wert === undefined) return null;
  if (typeof wert !== "number" || !Number.isFinite(wert) || Number.isNaN(wert) || wert < 0) {
    fehler.push(`${feld}: negative, NaN-, Infinity- oder nicht-numerische Werte sind nicht zulässig.`);
    return undefined;
  }
  return wert;
}

/**
 * Normalisiert den Schlüssel eines Pflegegrads (1..5 oder pg1..pg5 → "pg1".."pg5").
 * @param {string} k
 */
const normalPflegegrad = (k) => {
  const s = String(k || "").trim().toLowerCase();
  if (/^pg[1-5]$/.test(s)) return s;
  if (/^[1-5]$/.test(s)) return `pg${s}`;
  return null;
};

/**
 * Bewertet eine Pflegeeinheit nach § 113c SGB XI (PeBeM) rein hinweisgebend.
 * Niemals eine harte Besetzungssperre (`sperrt: false`).
 *
 * @param {any} einheit `{ id?, name?, versorgungsform, bewohnerNachPflegegrad?, fachkraefte?, pflegekraefte?, assistenten?, betreuung?, qualifikationenInZaehlung? }`
 * @param {{ fassung?: any, qualifikationen?: any[], pflegeNiveaus?: any[], heute?: string }} [opt]
 */
export function bewertePebemEinheit(einheit, {
  fassung = PEBEM_STANDARD_VERSIONEN[0],
  qualifikationen = [],
  pflegeNiveaus = [],
  heute,
} = {}) {
  const fPr = pruefePebemFassung(fassung, { heute });
  const meta = {
    pebemVersion: istObjekt(fassung) && voll(fassung.version) ? fassung.version : null,
    stand: istObjekt(fassung) && tagGueltig(fassung.stand) ? fassung.stand : null,
    quelle: istObjekt(fassung) && voll(fassung.quelle) ? fassung.quelle : null,
    fundstelle: istObjekt(fassung) && voll(fassung.fundstelle) ? fassung.fundstelle : null,
    quellenUrl: istObjekt(fassung) && typeof fassung.quellenUrl === "string" && urlOk(fassung.quellenUrl) ? fassung.quellenUrl : null,
    pruefstatus: fPr.pruefstatus,
    wirkung: fPr.wirkung,
    sperrt: false,
  };

  if (!istObjekt(einheit)) {
    return {
      ...meta,
      ok: false,
      zustand: "ungueltig",
      stufe: "achtung",
      fehler: ["Einheitsdaten fehlen oder sind kein Objekt."],
      warnungen: fPr.warnungen,
      kennzahlen: null,
    };
  }

  const fehler = [...fPr.fehler];
  const warnungen = [...fPr.warnungen];

  // Strikte Versorgungstrennung (FN-12): nur "vollstationaer" ist nach § 113c SGB XI anwendbar!
  const form = einheit.versorgungsform;
  if (form !== "vollstationaer") {
    const grund = form === "ambulant"
      ? "Ambulante Versorgung ist von § 113c SGB XI (vollstationäre PeBeM) getrennt — maßgeblich ist der jeweilige Landesrahmenvertrag (FN-12)."
      : form === "gemischt" || form === "beides"
        ? "Gemischte Versorgungsformen dürfen nicht vermischt werden — bitte vollstationär und ambulant getrennt erfassen (Landesrahmenvertrag FN-12)."
        : "Versorgungsform fehlt oder ist unbekannt — keine Vermischung mit vollstationärer Bemessung (Landesrahmenvertrag FN-12).";
    warnungen.push(grund);
    return {
      ...meta,
      ok: true,
      zustand: "nicht_anwendbar",
      stufe: "hinweis",
      versorgungsform: form ?? null,
      grund,
      fehler: [],
      warnungen,
      kennzahlen: null,
    };
  }

  // Betreuungskraft-Sperre (§ 43b SGB XI über istBetreuungsQualifikation aus modul-pflegequal.mjs) + unbekannte IDs abweisen
  const qListe = Array.isArray(qualifikationen) ? qualifikationen : [];
  const qMap = new Map(qListe.filter(istObjekt).map((q) => [q.id, q]));
  const inZaehlung = Array.isArray(einheit.qualifikationenInZaehlung) ? einheit.qualifikationenInZaehlung : [];
  for (const eintrag of inZaehlung) {
    if (istObjekt(eintrag)) {
      const qId = voll(eintrag.id) ? eintrag.id : null;
      const qRef = qId ? qMap.get(qId) : null;
      if (istBetreuungsQualifikation(eintrag)) {
        fehler.push(`Betreuungsqualifikation „${String(eintrag.name || qId || "§ 43b").slice(0, 50)}“ (§ 43b SGB XI) darf nicht als Pflege- oder Fachkraft in § 113c gezählt werden.`);
      } else if (qRef && istBetreuungsQualifikation(qRef)) {
        fehler.push(`Betreuungsqualifikation „${String(qRef.name || qRef.id || "§ 43b").slice(0, 50)}“ (§ 43b SGB XI) darf nicht als Pflege- oder Fachkraft in § 113c gezählt werden.`);
      } else if (qId && !qRef) {
        fehler.push(`Unbekannte Qualifikations-ID „${qId.slice(0, 40)}“ in qualifikationenInZaehlung.`);
      } else if (!qId && !voll(eintrag.name) && !voll(eintrag.grundlage) && !voll(eintrag.merkmal)) {
        fehler.push("qualifikationenInZaehlung enthält einen ungültigen Eintrag.");
      }
      continue;
    }
    if (typeof eintrag !== "string" || !eintrag.trim()) {
      fehler.push("qualifikationenInZaehlung enthält einen ungültigen Eintrag.");
      continue;
    }
    const qObj = qMap.get(eintrag);
    if (!qObj) {
      fehler.push(`Unbekannte Qualifikations-ID „${eintrag.slice(0, 40)}“ in qualifikationenInZaehlung.`);
      continue;
    }
    if (istBetreuungsQualifikation(qObj)) {
      fehler.push(`Betreuungsqualifikation „${String(qObj.name || qObj.id || "§ 43b").slice(0, 50)}“ (§ 43b SGB XI) darf nicht als Pflege- oder Fachkraft in § 113c gezählt werden.`);
    }
  }
  const niveaus = Array.isArray(pflegeNiveaus) ? pflegeNiveaus : [];
  for (const n of niveaus) {
    if (!istObjekt(n) || n.gruppe === "betreuung") continue;
    const nQuals = Array.isArray(n.qualifikationen) ? n.qualifikationen : [];
    for (const qId of nQuals) {
      if (istObjekt(qId)) {
        const refId = voll(qId.id) ? qId.id : null;
        const qRef = refId ? qMap.get(refId) : null;
        if (istBetreuungsQualifikation(qId)) {
          fehler.push(`Niveau „${String(n.name || n.id || "").slice(0, 40)}“ (Gruppe ${String(n.gruppe)}) enthält Betreuungsqualifikation (§ 43b SGB XI) „${String(qId.name || refId || "§ 43b").slice(0, 40)}“ — unzulässige Vermischung.`);
        } else if (qRef && istBetreuungsQualifikation(qRef)) {
          fehler.push(`Niveau „${String(n.name || n.id || "").slice(0, 40)}“ (Gruppe ${String(n.gruppe)}) enthält Betreuungsqualifikation (§ 43b SGB XI) „${String(qRef.name || qRef.id || "§ 43b").slice(0, 40)}“ — unzulässige Vermischung.`);
        } else if (refId && !qRef) {
          fehler.push(`Niveau „${String(n.name || n.id || "").slice(0, 40)}“ enthält unbekannte Qualifikations-ID „${refId.slice(0, 40)}“.`);
        } else if (!refId && !voll(qId.name) && !voll(qId.grundlage) && !voll(qId.merkmal)) {
          fehler.push(`Niveau „${String(n.name || n.id || "").slice(0, 40)}“ enthält einen ungültigen Qualifikationseintrag.`);
        }
        continue;
      }
      const qObj = qMap.get(qId);
      if (qObj && istBetreuungsQualifikation(qObj)) {
        fehler.push(`Niveau „${String(n.name || n.id || "").slice(0, 40)}“ (Gruppe ${String(n.gruppe)}) enthält Betreuungsqualifikation (§ 43b SGB XI) „${String(qObj.name || qObj.id || qId).slice(0, 40)}“ — unzulässige Vermischung.`);
      }
    }
    if (n.versorgung === "ambulant" || n.versorgung === "beides") {
      warnungen.push(`Pflegeniveau „${String(n.name || n.id || "").slice(0, 40)}“ trägt Versorgungsform „${n.versorgung}“ — bitte Versorgungstrennung (FN-12) prüfen.`);
    }
  }

  // Numerische Plausibilitätsprüfungen
  const fachkraefte = zahlPruefen(einheit.fachkraefte, "fachkraefte", fehler);
  const pflegekraefte = zahlPruefen(einheit.pflegekraefte, "pflegekraefte", fehler);
  const assistenten = zahlPruefen(einheit.assistenten, "assistenten", fehler);
  const betreuung = zahlPruefen(einheit.betreuung, "betreuung", fehler);

  if (typeof fachkraefte === "number" && typeof pflegekraefte === "number" && fachkraefte > pflegekraefte) {
    fehler.push("fachkraefte darf nicht größer als pflegekraefte sein.");
  }
  if (typeof assistenten === "number" && typeof pflegekraefte === "number" && assistenten > pflegekraefte) {
    fehler.push("assistenten darf nicht größer als pflegekraefte sein.");
  }
  if (typeof fachkraefte === "number" && typeof assistenten === "number" && typeof pflegekraefte === "number"
    && fachkraefte + assistenten > pflegekraefte) {
    fehler.push("fachkraefte + assistenten darf nicht größer als pflegekraefte sein.");
  }

  // Bewohner nach Pflegegrad
  let bewohnerGesamt = null;
  const fehlendeGrade = [];
  if (einheit.bewohnerNachPflegegrad === undefined || einheit.bewohnerNachPflegegrad === null) {
    warnungen.push("Pflegegrad-Verteilung fehlt — keine Einordnung je Pflegegrad möglich.");
    fehlendeGrade.push(...PEBEM_PFLEGEGRADE);
  } else if (!istObjekt(einheit.bewohnerNachPflegegrad)) {
    fehler.push("bewohnerNachPflegegrad muss ein Objekt (pg1–pg5) sein.");
  } else {
    const erfasst = new Map();
    for (const [k, v] of Object.entries(einheit.bewohnerNachPflegegrad)) {
      const nk = normalPflegegrad(k);
      if (!nk) {
        fehler.push(`Unbekannter Pflegegrad-Schlüssel „${k}“ (erwartet pg1–pg5).`);
        continue;
      }
      if (erfasst.has(nk)) {
        fehler.push(`Doppelter Pflegegrad-Schlüssel für „${nk}“ (z. B. pg1 und 1 zugleich).`);
        continue;
      }
      const n = zahlPruefen(v, `bewohnerNachPflegegrad.${k}`, fehler);
      if (typeof n === "number") erfasst.set(nk, n);
    }
    let sum = 0;
    for (const pg of PEBEM_PFLEGEGRADE) {
      if (!erfasst.has(pg)) fehlendeGrade.push(pg);
      else sum += erfasst.get(pg);
    }
    if (fehlendeGrade.length > 0) {
      warnungen.push(`Fehlende Pflegegrad-Angaben: ${fehlendeGrade.join(", ")}.`);
    }
    bewohnerGesamt = erfasst.size > 0 ? sum : null;
  }

  if (fehler.length > 0) {
    return {
      ...meta,
      ok: false,
      zustand: "ungueltig",
      stufe: "achtung",
      versorgungsform: form,
      fehler,
      warnungen,
      kennzahlen: null,
    };
  }

  const pflegeSumme = pflegekraefte !== null && pflegekraefte !== undefined
    ? pflegekraefte
    : (fachkraefte !== null && assistenten !== null ? fachkraefte + assistenten : null);
  const fachkraftAnteilIst = (typeof fachkraefte === "number" && typeof pflegeSumme === "number" && pflegeSumme > 0)
    ? fachkraefte / pflegeSumme
    : null;
  const ziel = fassung.fachkraftAnteilZiel;
  const aktivGeprueft = fPr.pruefstatus === "geprueft" && !fPr.nochNichtGueltig;
  const zielErreicht = (aktivGeprueft && typeof ziel === "number" && typeof fachkraftAnteilIst === "number")
    ? fachkraftAnteilIst >= ziel
    : null;

  const zustand = aktivGeprueft
    ? "bewertet"
    : (fPr.pruefstatus === "zurueckgezogen"
      ? "zurueckgezogen"
      : (fPr.pruefstatus === "abgelaufen" ? "abgelaufen" : "vorlaeufig"));
  const stufe = zielErreicht === false ? "achtung" : "hinweis";
  return {
    ...meta,
    ok: true,
    zustand,
    stufe,
    versorgungsform: form,
    fehler: [],
    warnungen,
    fehlendeGrade,
    kennzahlen: {
      bewohnerGesamt,
      fachkraefte: fachkraefte ?? null,
      pflegekraefte: pflegeSumme ?? null,
      assistenten: assistenten ?? null,
      betreuungGetrennt: betreuung ?? null,
      fachkraftAnteilIst,
      fachkraftAnteilZiel: typeof ziel === "number" ? ziel : null,
      zielErreicht,
      anhaltswerte: istObjekt(fassung.anhaltswerte) ? { ...fassung.anhaltswerte } : null,
    },
  };
}
