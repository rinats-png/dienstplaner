/* ==========================================================================
   INTELLIGENCE-BUCHUNG JE BETRIEB — Datenmodell, Preis und Grenzen (Betreiberbeschluss 11.12.2026, Teil L Nr. 56)

   Rein: kein Speicher, keine Umgebung, keine externe API, keine Aktivierung. Dieses Modul beschreibt, WAS ein Betrieb
   gebucht hat und was daraus folgt; es bucht nichts. Die Selbstbuchung (selbstbuchung.mjs) ist gesperrt, bis die
   rechtliche und kommerzielle Freigabe vorliegt.

   Datenmodell (nur der Betreiber schreibt die Preisgestaltung; der Betrieb sieht sie nur lesend):
     m.preisgestaltung.intelligence = {
       tarif: "intelligence" | "plus" | "max",          // Kennung der Preisversion
       ab: "JJJJ-MM", bis?: "JJJJ-MM",                  // Monate, in denen der Tarif gilt (bis einschließlich)
       zustimmung: { von: "Name", datum: "JJJJ-MM-TT" }, // ausdrückliche Zustimmung des Kunden, Pflicht
       zusatzpakete: [ { monat: "JJJJ-MM", anzahl: n, zustimmung: { von, datum } } ]  // je Monat ausdrücklich gebucht
       frueher?: [ { tarif, ab, bis, zustimmung } ]     // abgelöste Zeiträume, damit ein Wechsel nie rückwirkt
     }

   Regeln:
   - Keine kostenpflichtige Buchung ohne ausdrückliche Zustimmung: ohne gültige Zustimmung (Name, echtes Datum, nicht nach
     dem Beginnmonat) gilt die Buchung nicht — kein Tarif, keine Credits, keine Rechnungsposition (fail closed).
   - Credits und internes API-Budget gelten je Betrieb und Kalendermonat; kein Übertrag.
   - Ein Zusatzpaket (500 Credits, 15 € netto, 4 € API-Budget) gilt nur für den Monat, für den es gebucht wurde, nur zu einem
     aktiven Intelligence-Tarif und nur in einer Preisversion, die es mit bestätigter Budgeterhöhung kennt (ab 2026-12-11).
     Es gibt keine automatische kostenpflichtige Nachbuchung: ein verbrauchtes Kontingent endet in der festen Absage des
     Gateways (limits.mjs), nie in einer neuen Buchung.
   - Tarif und Zusatzpaket sind nicht rabattfähig (preise.mjs rabattfaehig).
   ========================================================================== */
import { preisversion, preisversionFuer, preisversionBekannt, datumGueltig, aktivePreisversionId } from "./preise.mjs";

const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
const MIKRO_JE_EURO = 1_000_000;
/** Obergrenze je Eintrag gegen Fehleingaben (keine fachliche Mengenbegrenzung). */
export const ZUSATZPAKETE_JE_EINTRAG_MAX = 1000;

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const nameGueltig = (x) => typeof x === "string" && x.trim() !== "" && x.length <= 200
  && [...x].every((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127 && c !== "<" && c !== ">");

/** Zustimmung gültig: Name, echtes Kalenderdatum, nicht später als der Monat, für den sie gilt. */
export const zustimmungGueltig = (z, monat) => istObjekt(z) && nameGueltig(z.von) && datumGueltig(z.datum) && z.datum.slice(0, 7) <= monat;

export const KI_DATENSCHUTZ_HINWEIS_VERSION = "2026-12-28-gemini-v1";
const KI_DS_VERSION = /^[A-Za-z0-9._-]+$/;
const KI_DS_SCHLUESSEL = new Set(["version", "zugestimmt", "datum", "von"]);

/**
 * Prüft eine vorvertragliche KI-Datenschutz-Zustimmung (`{ version, zugestimmt: true, datum, von }`).
 * Nur für explizite Prüfung; Bestandsdatensätze ohne das Feld bleiben abwärtskompatibel.
 * @param {any} z
 * @param {string|null} [monat]
 * @returns {boolean}
 */
export function kiDatenschutzZustimmungGueltig(z, monat = null) {
  if (!istObjekt(z)) return false;
  const proto = Object.getPrototypeOf(z);
  if (proto !== Object.prototype && proto !== null) return false;
  if (!Object.keys(z).every((k) => KI_DS_SCHLUESSEL.has(k))) return false;
  if (z.zugestimmt !== true) return false;
  if (typeof z.version !== "string") return false;
  const ver = z.version.trim();
  if (ver === "" || ver.length > 64 || !KI_DS_VERSION.test(ver)) return false;
  if (!nameGueltig(z.von)) return false;
  if (!datumGueltig(z.datum)) return false;
  if (monat !== null && (typeof monat !== "string" || !MONAT.test(monat) || z.datum.slice(0, 7) > monat)) return false;
  return true;
}

/** Die rohe Buchung eines Betriebs (oder null). */
export const intelligenceBuchung = (m) => {
  const b = m && istObjekt(m) && istObjekt(m.preisgestaltung) ? m.preisgestaltung.intelligence : null;
  return istObjekt(b) ? b : null;
};

/** Der laufende Zeitraum und die abgelösten davor. */
const zeitraeume = (b) => [b, ...(Array.isArray(b.frueher) ? b.frueher : [])];

/**
 * Was ein Betrieb im Monat gebucht hat, nach der Preisversion des Vertrags; null, wenn nichts Gültiges gebucht ist.
 * @param {string} versionId Preisversion des Vertrags im Monat @param {any} m Betrieb @param {string} monat JJJJ-MM
 * @returns {null | { tarif: string, name: string, preis: number, credits: number|null, apiBudget: number|null,
 *   zusatzpakete: number, zusatzCredits: number, nachbuchungen: Array<{ id: string, menge: number }>,
 *   nachbuchungEinheiten: number, kostenfreieEinheiten: number, creditsGesamt: number|null, budgetMikroEuro: number|null }}
 */
export function intelligenceImMonat(versionId, m, monat) {
  const b = intelligenceBuchung(m);
  if (!b || typeof monat !== "string" || !MONAT.test(monat)) return null;
  const v = preisversion(versionId);
  const p = zeitraeume(b).find((z) => istObjekt(z) && typeof z.ab === "string" && MONAT.test(z.ab) && monat >= z.ab
    && (z.bis === undefined || monat <= z.bis));
  if (!p) return null;
  const t = v.intelligence.find((x) => x.id === p.tarif);
  if (!t || !zustimmungGueltig(p.zustimmung, p.ab)) return null;
  if (p.bis !== undefined && (typeof p.bis !== "string" || !MONAT.test(p.bis) || p.bis < p.ab)) return null;

  const zp = v.creditZusatzpaket;
  const zusatzMoeglich = !!zp && Number.isFinite(zp.apiBudgetErhoehung) && zp.apiBudgetErhoehung > 0;
  const nachbuchungKatalog = Array.isArray(v.creditNachbuchungen) ? v.creditNachbuchungen : [];
  let n = 0;
  if (zusatzMoeglich)
    for (const e of Array.isArray(b.zusatzpakete) ? b.zusatzpakete : [])
      if (istObjekt(e) && e.monat === monat && Number.isInteger(e.anzahl) && e.anzahl >= 1 && e.anzahl <= ZUSATZPAKETE_JE_EINTRAG_MAX
        && zustimmungGueltig(e.zustimmung, monat)) n += e.anzahl;

  let nachbuchungEinheiten = 0;
  let nachbuchungBudget = 0;
  let nachbuchungBudgetFehlt = false;
  /** @type {Array<{ id: string, menge: number }>} */
  const nachbuchungen = [];
  if (nachbuchungKatalog.length && Array.isArray(b.nachbuchungen)) {
    for (const e of b.nachbuchungen) {
      if (!istObjekt(e) || e.monat !== monat || !Number.isInteger(e.anzahl) || e.anzahl < 1 || e.anzahl > ZUSATZPAKETE_JE_EINTRAG_MAX) continue;
      if (!zustimmungGueltig(e.zustimmung, monat)) continue;
      const kat = nachbuchungKatalog.find((k) => k.id === e.paketId);
      if (!kat) continue;
      nachbuchungEinheiten += e.anzahl * kat.einheiten;
      nachbuchungen.push({ id: kat.id, menge: e.anzahl });
      const katBudget = typeof kat.apiBudgetErhoehung === "number" ? kat.apiBudgetErhoehung : kat.apiBudget;
      if (typeof katBudget === "number" && Number.isFinite(katBudget) && katBudget > 0) {
        nachbuchungBudget += e.anzahl * katBudget;
      } else {
        nachbuchungBudgetFehlt = true;
      }
    }
  }

  const individuelleEinheiten = Number.isInteger(b.individuelleEinheiten) && b.individuelleEinheiten >= 0
    ? b.individuelleEinheiten
    : null;
  const kostenfreieEinheiten = Number.isInteger(b.kostenfreieEinheiten) && b.kostenfreieEinheiten >= 0
    ? b.kostenfreieEinheiten
    : 0;
  const basisEinheiten = individuelleEinheiten !== null ? individuelleEinheiten : (typeof t.credits === "number" ? t.credits : null);
  const zusatzCredits = zusatzMoeglich ? n * zp.credits : 0;
  const creditsGesamt = basisEinheiten === null ? null : basisEinheiten + zusatzCredits + nachbuchungEinheiten + kostenfreieEinheiten;
  const budgetMikroEuro = !nachbuchungBudgetFehlt && typeof t.apiBudget === "number" && Number.isFinite(t.apiBudget) && t.apiBudget > 0
    ? Math.round((t.apiBudget + (zusatzMoeglich ? n * zp.apiBudgetErhoehung : 0) + nachbuchungBudget) * MIKRO_JE_EURO)
    : null;
  return {
    tarif: t.id,
    name: t.name,
    preis: t.preis,
    credits: basisEinheiten,
    apiBudget: t.apiBudget,
    zusatzpakete: n,
    zusatzCredits,
    nachbuchungen,
    nachbuchungEinheiten,
    kostenfreieEinheiten,
    creditsGesamt,
    budgetMikroEuro,
  };
}

/**
 * Eingaben für preisRechnen: Intelligence-Tarif und Zahl der Zusatzpakete im Monat; leer, wenn nichts gebucht ist.
 * @returns {{ intelligence?: string, creditPakete?: number, creditNachbuchungen?: Array<{ id: string, menge: number }> }}
 */
export function intelligenceRechnungsEingaben(versionId, m, monat) {
  const g = intelligenceImMonat(versionId, m, monat);
  if (!g) return {};
  return {
    intelligence: g.tarif,
    ...(g.zusatzpakete ? { creditPakete: g.zusatzpakete } : {}),
    ...(g.nachbuchungen && g.nachbuchungen.length ? { creditNachbuchungen: g.nachbuchungen } : {}),
  };
}

/**
 * Credits und hartes API-Budget je Betrieb im Monat (Mikroeuro) für die serverseitige Durchsetzung im Gateway
 * (Limits `grenzenFuer`); null = keine gültige Buchung = kein Kontingent (nur lokale Funktionen bleiben frei).
 * @returns {null | { credits: number, budgetMikroEuro: number }}
 */
export function intelligenceGrenzen(versionId, m, monat) {
  const g = intelligenceImMonat(versionId, m, monat);
  if (!g || g.creditsGesamt === null || g.budgetMikroEuro === null) return null;
  return { credits: g.creditsGesamt, budgetMikroEuro: g.budgetMikroEuro };
}

function legacyBuchungAuswerten(b) {
  if (!istObjekt(b)) return { gesperrt: true, standEingabe: null };
  if (b.zusatzpakete !== undefined && (!Number.isInteger(b.zusatzpakete) || b.zusatzpakete < 0)) {
    return { gesperrt: true, standEingabe: null };
  }
  if (b.verbrauchCredits !== undefined && (typeof b.verbrauchCredits !== "number" || !Number.isFinite(b.verbrauchCredits) || b.verbrauchCredits < 0)) {
    return { gesperrt: true, standEingabe: null };
  }
  return {
    gesperrt: false,
    standEingabe: {
      tarifId: b.tarif,
      zusatzpakete: b.zusatzpakete === undefined ? 0 : b.zusatzpakete,
      verbrauchCredits: b.verbrauchCredits === undefined ? 0 : b.verbrauchCredits,
    },
  };
}

/**
 * Wertet die Intelligence-Buchung eines Betriebs für `monat` (JJJJ-MM) einheitlich für die KI-Routen aus.
 * Vorrang hat das kanonische Schema `m.preisgestaltung.intelligence` (fail closed bei fehlender Zustimmung,
 * Ablauf, ungültigem Tarif, fehlendem API-Budget oder Erschöpfung). Das Altschema `m.intelligenceBuchung`
 * wird nur geprüft, solange `m.preisgestaltung.intelligence` fehlt — oder zusätzlich fail-closed, falls beide
 * gesetzt sind.
 * @param {any} m Betrieb oder null
 * @param {string} monat JJJJ-MM
 * @returns {{ quelle: "keine" | "preisgestaltung" | "legacy", gesperrt: boolean, standEingabe: null | { tarifId: any, zusatzpakete: number, verbrauchCredits: number, creditsGesamt?: number }, creditsGesamt?: number, budgetMikroEuro?: number }}
 */
export function kiBuchungAuswerten(m, monat) {
  if (!m || typeof m !== "object") return { quelle: "keine", gesperrt: false, standEingabe: null };
  if (m.preisgestaltung !== undefined && m.preisgestaltung !== null && !istObjekt(m.preisgestaltung)) {
    return { quelle: "preisgestaltung", gesperrt: true, standEingabe: null };
  }
  const pgIntel = istObjekt(m.preisgestaltung) ? m.preisgestaltung.intelligence : undefined;
  const legacy = m.intelligenceBuchung;
  if (pgIntel !== undefined && pgIntel !== null) {
    if (!istObjekt(pgIntel) || typeof monat !== "string" || !MONAT.test(monat)) {
      return { quelle: "preisgestaltung", gesperrt: true, standEingabe: null };
    }
    let g;
    try {
      if (m.preisversion !== undefined && m.preisversion !== null && !preisversionBekannt(m.preisversion)) {
        return { quelle: "preisgestaltung", gesperrt: true, standEingabe: null };
      }
      const versionId = preisversionFuer(m, monat);
      if (!preisversionBekannt(versionId)) {
        return { quelle: "preisgestaltung", gesperrt: true, standEingabe: null };
      }
      g = intelligenceImMonat(versionId, m, monat);
    } catch {
      return { quelle: "preisgestaltung", gesperrt: true, standEingabe: null };
    }
    if (!g || !Number.isInteger(g.creditsGesamt) || g.creditsGesamt <= 0
      || !Number.isSafeInteger(g.budgetMikroEuro) || g.budgetMikroEuro <= 0) {
      return { quelle: "preisgestaltung", gesperrt: true, standEingabe: null };
    }
    if (pgIntel.verbrauchCredits !== undefined
      && (typeof pgIntel.verbrauchCredits !== "number" || !Number.isFinite(pgIntel.verbrauchCredits) || pgIntel.verbrauchCredits < 0)) {
      return { quelle: "preisgestaltung", gesperrt: true, standEingabe: null };
    }
    let verbrauchCredits = pgIntel.verbrauchCredits === undefined ? 0 : pgIntel.verbrauchCredits;
    if (legacy !== undefined && legacy !== null) {
      const leg = legacyBuchungAuswerten(legacy);
      if (leg.gesperrt || !leg.standEingabe) {
        return { quelle: "preisgestaltung", gesperrt: true, standEingabe: null };
      }
      if (leg.standEingabe.tarifId !== undefined && leg.standEingabe.tarifId !== g.tarif) {
        return { quelle: "preisgestaltung", gesperrt: true, standEingabe: null };
      }
      verbrauchCredits = Math.max(verbrauchCredits, leg.standEingabe.verbrauchCredits);
    }
    const standEingabe = {
      tarifId: g.tarif,
      zusatzpakete: g.zusatzpakete,
      verbrauchCredits,
      creditsGesamt: g.creditsGesamt,
    };
    const gesperrt = Math.round(verbrauchCredits) >= g.creditsGesamt;
    return {
      quelle: "preisgestaltung",
      gesperrt,
      standEingabe,
      creditsGesamt: g.creditsGesamt,
      budgetMikroEuro: g.budgetMikroEuro,
    };
  }
  if (legacy === undefined || legacy === null) {
    return { quelle: "keine", gesperrt: false, standEingabe: null };
  }
  return { quelle: "legacy", ...legacyBuchungAuswerten(legacy) };
}

/**
 * Prüft eine Buchung vor dem Speichern (für einen künftigen, freigegebenen Schreibweg des Betreibers); null = in Ordnung.
 * Schreibt nichts. @param {any} b @param {string} versionId
 */
export function intelligenceBuchungFehler(b, versionId) {
  if (!istObjekt(b)) return "Die Buchung fehlt.";
  const v = preisversion(versionId);
  if (!v.intelligence.some((x) => x.id === b.tarif)) return "Unbekannter Intelligence-Tarif.";
  if (typeof b.ab !== "string" || !MONAT.test(b.ab)) return "Der Beginnmonat fehlt oder ist ungültig.";
  if (!zustimmungGueltig(b.zustimmung, b.ab)) return "Ohne ausdrückliche Zustimmung (Name, Datum) gibt es keine kostenpflichtige Buchung.";
  if (b.kiDatenschutzZustimmung !== undefined && !kiDatenschutzZustimmungGueltig(b.kiDatenschutzZustimmung, b.ab))
    return "Die KI-Datenschutz-Zustimmung ist unvollständig oder ungültig (version, zugestimmt: true, datum, von).";
  if (b.aktivAb !== undefined && (typeof b.aktivAb !== "string" || !datumGueltig(b.aktivAb) || b.aktivAb > `${b.ab}-01`))
    return "Das technische Aktivierungsdatum ist ungültig.";
  if (b.bis !== undefined && (typeof b.bis !== "string" || !MONAT.test(b.bis) || b.bis < b.ab)) return "Das Ende liegt vor dem Beginn.";
  if (b.frueher !== undefined) {
    if (!Array.isArray(b.frueher)) return "Die früheren Zeiträume sind keine Liste.";
    for (const p of b.frueher) if (!istObjekt(p) || !v.intelligence.some((x) => x.id === p.tarif) || typeof p.ab !== "string" || !MONAT.test(p.ab)
      || typeof p.bis !== "string" || !MONAT.test(p.bis) || p.bis < p.ab || p.bis >= b.ab || !zustimmungGueltig(p.zustimmung, p.ab)
      || (p.kiDatenschutzZustimmung !== undefined && !kiDatenschutzZustimmungGueltig(p.kiDatenschutzZustimmung, p.ab)))
      return "Ein früherer Zeitraum ist ungültig.";
  }
  if (b.zusatzpakete !== undefined) {
    if (!Array.isArray(b.zusatzpakete)) return "Die Zusatzpakete sind keine Liste.";
    for (const e of b.zusatzpakete) {
      if (!istObjekt(e) || typeof e.monat !== "string" || !MONAT.test(e.monat)) return "Ein Zusatzpaket braucht den Monat.";
      if (!Number.isInteger(e.anzahl) || e.anzahl < 1 || e.anzahl > ZUSATZPAKETE_JE_EINTRAG_MAX) return "Ungültige Zahl von Zusatzpaketen.";
      if (!zustimmungGueltig(e.zustimmung, e.monat)) return "Ohne ausdrückliche Zustimmung gibt es kein Zusatzpaket.";
      if (e.kiDatenschutzZustimmung !== undefined && !kiDatenschutzZustimmungGueltig(e.kiDatenschutzZustimmung, e.monat))
        return "Die KI-Datenschutz-Zustimmung eines Zusatzpakets ist ungültig.";
      if (!zeitraeume(b).some((p) => e.monat >= p.ab && (p.bis === undefined || e.monat <= p.bis))) return "Ein Zusatzpaket gilt nur in einem Monat des Intelligence-Tarifs.";
    }
    if (b.zusatzpakete.length && !(v.creditZusatzpaket && v.creditZusatzpaket.apiBudgetErhoehung > 0))
      return `Die Preisversion ${v.id} kennt kein Zusatzpaket.`;
  }
  if (b.nachbuchungen !== undefined) {
    if (!Array.isArray(b.nachbuchungen)) return "Die Nachbuchungen sind keine Liste.";
    const katalog = Array.isArray(v.creditNachbuchungen) ? v.creditNachbuchungen : [];
    for (const e of b.nachbuchungen) {
      if (!istObjekt(e) || typeof e.monat !== "string" || !MONAT.test(e.monat)) return "Eine Nachbuchung braucht den Monat.";
      if (!katalog.some((k) => k.id === e.paketId)) return "Unbekanntes Nachbuchungspaket.";
      if (!Number.isInteger(e.anzahl) || e.anzahl < 1 || e.anzahl > ZUSATZPAKETE_JE_EINTRAG_MAX) return "Ungültige Zahl von Nachbuchungen.";
      if (!zustimmungGueltig(e.zustimmung, e.monat)) return "Ohne ausdrückliche Zustimmung gibt es keine Nachbuchung.";
      if (e.kiDatenschutzZustimmung !== undefined && !kiDatenschutzZustimmungGueltig(e.kiDatenschutzZustimmung, e.monat))
        return "Die KI-Datenschutz-Zustimmung einer Nachbuchung ist ungültig.";
      if (!zeitraeume(b).some((p) => e.monat >= p.ab && (p.bis === undefined || e.monat <= p.bis))) return "Eine Nachbuchung gilt nur in einem Monat des Intelligence-Tarifs.";
    }
    if (b.nachbuchungen.length && !katalog.length)
      return `Die Preisversion ${v.id} kennt keine Nachbuchungspakete.`;
  }
  return null;
}

/* --------------------------------------------------------------------------
   EINGABEPRÜFUNG DER VERTRAGSANGABEN IM BETREIBER-PUT (Review C-3)
   Schreiben darf nur der Betreiber; geprüft wird die Form, bevor etwas gespeichert wird. Unveränderte Angaben (gleich dem
   gespeicherten Stand) bleiben unberührt: bereits gespeicherte Daten blockieren keine Speicherung anderer Felder.
   -------------------------------------------------------------------------- */
export const PREISGESTALTUNG_UNGUELTIG_CODE = "PREISGESTALTUNG_UNGUELTIG";
const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const vorhanden = (x) => x !== undefined && x !== null;

/**
 * Prüft `preisgestaltung.jahresvorauszahlung`, `.pilotrabatt`, `.intelligence` und `.inklusivPaket` eines Betriebs
 * gegen den gespeicherten Stand.
 * @param {any} m Betrieb wie übermittelt @param {any} alt gespeicherter Betrieb oder null
 * @returns {string|null} verständliche Meldung oder null
 */
export function preisgestaltungVertragFehler(m, alt) {
  const pg = istObjekt(m) && istObjekt(m.preisgestaltung) ? m.preisgestaltung : null;
  if (!pg) return null;
  const apg = istObjekt(alt) && istObjekt(alt.preisgestaltung) ? alt.preisgestaltung : {};
  const neu = (feld) => vorhanden(pg[feld]) && !gleich(pg[feld], apg[feld]);
  if (neu("jahresvorauszahlung")) {
    const j = pg.jahresvorauszahlung;
    if (!istObjekt(j) || !datumGueltig(j.ab)) return "Jahresvorauszahlung: Der Beginn (ab) muss ein gültiges Datum JJJJ-MM-TT sein.";
  }
  if (neu("pilotrabatt")) {
    const p = pg.pilotrabatt;
    const vertragRabatte = preisversion(preisversionFuer(m)).rabatte;
    const aktivRabatte = preisversion(aktivePreisversionId()).rabatte;
    const pilotRegel = (vertragRabatte && vertragRabatte.pilot) || (aktivRabatte && aktivRabatte.pilot) || null;
    const hoechst = pilotRegel ? pilotRegel.hoechstKunden : null;
    if (!istObjekt(p)) return "Pilotrabatt: Die Angabe ist ungültig.";
    if (!Number.isInteger(hoechst) || hoechst < 1) return "Pilotrabatt: Für diese Preisversion ist kein gültiges Pilotkontingent festgelegt.";
    if (!Number.isInteger(p.nummer) || p.nummer < 1 || !(p.nummer <= hoechst)) return `Pilotrabatt: Die Pilotnummer muss eine ganze Zahl von 1 bis ${hoechst} sein.`;
    if (!datumGueltig(p.seit)) return "Pilotrabatt: Der Beginn (seit) muss ein gültiges Datum JJJJ-MM-TT sein.";
  }
  if (neu("intelligence")) {
    const f = intelligenceBuchungFehler(pg.intelligence, preisversionFuer(m));
    if (f) return `Intelligence-Buchung: ${f}`;
  }
  if (neu("inklusivPaket")) {
    const ip = pg.inklusivPaket;
    const v = preisversion(preisversionFuer(m));
    if (typeof ip !== "string" || ip === "kern" || !Object.hasOwn(v.pakete, ip)) {
      return `Inklusivpaket: Es muss ein bekanntes Branchenpaket (nicht „kern“) der Preisversion ${v.id} sein.`;
    }
  }
  if (neu("inklusivPakete")) {
    const ips = pg.inklusivPakete;
    const v = preisversion(preisversionFuer(m));
    const maxPakete = Object.keys(v.pakete).length;
    if (!Array.isArray(ips) || ips.length > maxPakete || ips.some((ip) => typeof ip !== "string" || ip === "kern" || !Object.hasOwn(v.pakete, ip))) {
      return `Inklusivpakete: Es müssen bekannte Branchenpakete (nicht „kern“) der Preisversion ${v.id} sein.`;
    }
  }
  return null;
}

/**
 * Prüft mandanten- und optional raumübergreifend, ob Pilotnummern doppelt vergeben sind.
 * Ohne `bereitsVergeben` prüft die Funktion nur `mandanten` (abwärtskompatibel);
 * mit `bereitsVergeben` (Betriebe anderer Räume, Nummernliste, `Set<number>` oder `Map<number, unknown>`)
 * wird jede Überschneidung über Mandanten- und Raumgrenzen hinweg erkannt.
 * @param {any[]} mandanten
 * @param {Set<number>|Map<number, unknown>|any[]|null} [bereitsVergeben]
 * @returns {number|null}
 */
export function pilotNummernDoppelt(mandanten, bereitsVergeben = null) {
  const gesehen = new Set();
  if (bereitsVergeben instanceof Set || bereitsVergeben instanceof Map) {
    for (const nr of bereitsVergeben.keys()) {
      if (Number.isInteger(nr)) gesehen.add(nr);
    }
  } else if (Array.isArray(bereitsVergeben)) {
    for (const m of bereitsVergeben) {
      if (Number.isInteger(m)) {
        gesehen.add(m);
        continue;
      }
      const p = istObjekt(m) && istObjekt(m.preisgestaltung) ? m.preisgestaltung.pilotrabatt : null;
      if (istObjekt(p) && Number.isInteger(p.nummer)) gesehen.add(p.nummer);
    }
  }
  for (const m of Array.isArray(mandanten) ? mandanten : []) {
    const p = istObjekt(m) && istObjekt(m.preisgestaltung) ? m.preisgestaltung.pilotrabatt : null;
    if (!istObjekt(p) || !Number.isInteger(p.nummer)) continue;
    if (gesehen.has(p.nummer)) return p.nummer;
    gesehen.add(p.nummer);
  }
  return null;
}

/**
 * Prüft mehrere Räume global (`{ [raumId]: mandanten[] }` oder `Array<{ raum?: string, mandanten: any[] }>`)
 * auf doppelt vergebene Pilotnummern — unabhängig von identischen `mandantId`-Werten in verschiedenen Räumen.
 * @param {Record<string, any[]> | Array<{ raum?: string, mandanten: any[] }> | null | undefined} raeume
 * @returns {null | { nummer: number, erst: { raum: string, mandantId: string|null }, zweit: { raum: string, mandantId: string|null } }}
 */
export function pilotNummernDoppeltGlobal(raeume) {
  const gesehen = new Map();
  /** @type {Array<[string, any[]]>} */
  const eintraege = Array.isArray(raeume)
    ? raeume.map((e) => [
      istObjekt(e) && typeof e.raum === "string" ? e.raum : "",
      istObjekt(e) && Array.isArray(e.mandanten) ? e.mandanten : [],
    ])
    : (istObjekt(raeume) ? Object.entries(raeume).filter(([, liste]) => Array.isArray(liste)) : []);
  for (const [raum, liste] of eintraege) {
    for (const m of liste) {
      const p = istObjekt(m) && istObjekt(m.preisgestaltung) ? m.preisgestaltung.pilotrabatt : null;
      if (!istObjekt(p) || !Number.isInteger(p.nummer)) continue;
      const fund = { raum, mandantId: istObjekt(m) && typeof m.id === "string" ? m.id : null };
      if (gesehen.has(p.nummer)) return { nummer: p.nummer, erst: gesehen.get(p.nummer), zweit: fund };
      gesehen.set(p.nummer, fund);
    }
  }
  return null;
}
