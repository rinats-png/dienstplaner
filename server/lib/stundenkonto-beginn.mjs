/* ==========================================================================
   STUNDENKONTO — KONTOBEGINN UND STICHTAG (Anwenderabnahme ANW-T01-1)

   Das Konto rechnete „Übertrag + Σ (Ist − Soll) ab Januar“, und zwar bis zum Monatsende:
   - Ein Betrieb, der im Dezember einführt, bekam für Januar bis November Soll ohne Ist
     (Bestandsbeschäftigte: über −1800 h).
   - Künftige Tage des laufenden Monats zählten als Soll; für Beschäftigte, denen nicht
     freigegebene Tage fehlen, auch ohne jedes Ist.

   Seitdem gilt:
   - Kontobeginn (einstellungen.kontobeginn, JJJJ-MM-TT): Vor diesem Tag gibt es kein Konto.
     Ohne Kontobeginn rechnet das Konto wie bisher ab dem 1. Januar des Jahres.
     Neue Betriebe bekommen den Tag ihrer Anlage. Bestehende Betriebe ändert niemand still;
     die Leitung setzt den Tag ausdrücklich (rechte.mjs kontobeginnZusammen).
   - Stichtag: Die Anzeige rechnet Soll und Ist nur bis heute (plan.mjs stundenkonto).
     Die Planung (Ausgleich, Reihung, Planer) rechnet bis zum Monatsende (kontoPrognose).
   - Jahreswechsel (E-KONTO-3 A): Ab 2027 beginnt das Jahr mit dem Endsaldo des Vorjahres nach der Regel des Betriebs,
     der Stundenübertrag der Person wirkt nur noch im ersten Kontojahr (stundenkonto-uebertrag.mjs).

   Rein und ohne Importe: Die Datei liegt unter isteinfrieren.mjs und plan.mjs.
   ========================================================================== */

const TAG = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** Ein echter Kalendertag JJJJ-MM-TT (kein 31.02.). */
export function istKalendertag(x) {
  if (typeof x !== "string") return false;
  const t = TAG.exec(x);
  if (!t) return false;
  const d = new Date(Date.UTC(Number(t[1]), Number(t[2]) - 1, Number(t[3])));
  return d.getUTCMonth() === Number(t[2]) - 1 && d.getUTCDate() === Number(t[3]);
}

/** Der festgelegte Kontobeginn des Betriebs — oder null (dann: 1. Januar). */
export function kontobeginn(m) {
  const v = m && m.einstellungen && typeof m.einstellungen === "object" ? m.einstellungen.kontobeginn : undefined;
  return istKalendertag(v) ? v : null;
}

/** Der erste Tag, ab dem das Konto im Jahr `jahr` rechnet: der Kontobeginn, frühestens der 1. Januar (auch später als das Jahr). */
export function kontoAb(m, jahr) { return kontoAbAus(kontobeginn(m), jahr); }
/** Wie kontoAb, mit einem gegebenen Kontobeginn (null: 1. Januar) — für Monate mit eigener Grundlage (kontobasis). */
export function kontoAbAus(kb, jahr) {
  const j1 = `${String(jahr)}-01-01`;
  return istKalendertag(kb) && kb > j1 ? kb : j1;
}

const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
/**
 * Hat der Monat eine Abschlussgeschichte (abgeschlossen, je abgeschlossen und wiedergeöffnet, Lohnexport, Revision,
 * Korrektur)? Dann bleibt seine Kontogrundlage die seines ersten Abschlusses (Review F1): Ein später gesetzter
 * Kontobeginn ändert weder sein Konto noch seine Mehrarbeit, auch nicht bei Korrektur und erneutem Abschluss.
 */
export function abschlussGeschichte(m, monat) {
  const a = m && objekt(m.monatsabschluss) ? m.monatsabschluss[monat] : null;
  if (!objekt(a)) return false;
  return a.abgeschlossen === true || objekt(a.lohnexport) || a.lohnexportiert === true || objekt(a.korrektur)
    || (Array.isArray(a.revisionen) && a.revisionen.length > 0) || (Array.isArray(a.verlauf) && a.verlauf.length > 0);
}
/** Alle Monate mit Abschlussgeschichte, aufsteigend. */
export function monateMitAbschlussGeschichte(m) {
  const a = m && objekt(m.monatsabschluss) ? m.monatsabschluss : {};
  return Object.keys(a).filter((x) => /^\d{4}-(0[1-9]|1[0-2])$/.test(x) && abschlussGeschichte(m, x)).sort();
}
/**
 * Der Kontobeginn, mit dem ein Monat abgeschlossen wird bzw. wurde: mit Abschlussgeschichte der beim ersten Abschluss
 * festgehaltene (`kb` am Abschlusseintrag; fehlt er, galt keiner — 1. Januar), sonst der heutige des Betriebs.
 */
export function kontobasis(m, monat) {
  if (abschlussGeschichte(m, monat)) {
    const kb = m.monatsabschluss[monat].kb;
    return istKalendertag(kb) ? kb : null;
  }
  return kontobeginn(m);
}

/** Letzter Tag eines Monats JJJJ-MM. */
const MONATSENDE_CACHE = new Map();
const MONATSTAGE = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const ziff = (c) => c >= 48 && c <= 57;
export function monatsende(ym) {
  const s = typeof ym === "string" ? ym : String(ym);
  let hit = MONATSENDE_CACHE.get(s);
  if (hit !== undefined) return hit;
  if (s.length === 7 && s.charCodeAt(4) === 45
    && ziff(s.charCodeAt(0)) && ziff(s.charCodeAt(1)) && ziff(s.charCodeAt(2)) && ziff(s.charCodeAt(3))
    && ziff(s.charCodeAt(5)) && ziff(s.charCodeAt(6))) {
    const j = (s.charCodeAt(0) - 48) * 1000 + (s.charCodeAt(1) - 48) * 100 + (s.charCodeAt(2) - 48) * 10 + (s.charCodeAt(3) - 48);
    const mo = (s.charCodeAt(5) - 48) * 10 + (s.charCodeAt(6) - 48);
    if (j >= 1000 && j <= 9999 && mo >= 1 && mo <= 12) {
      const dm = mo === 2 && ((j % 4 === 0 && j % 100 !== 0) || j % 400 === 0) ? 29 : MONATSTAGE[mo];
      hit = `${s}-${dm < 10 ? `0${dm}` : dm}`;
      if (MONATSENDE_CACHE.size > 4096) MONATSENDE_CACHE.clear();
      MONATSENDE_CACHE.set(s, hit);
      return hit;
    }
  }
  const [j, mo] = s.split("-").map(Number);
  return `${s}-${String(new Date(Date.UTC(j, mo, 0)).getUTCDate()).padStart(2, "0")}`;
}

/* Mit dem Kontobeginn auch die Regeln zum Jahreswechsel (E-KONTO-3 A, stundenkonto-uebertrag.mjs UEBERTRAG_FELD). */
const KONTOBEGINN_FELDER = ["kontobeginn", "kontobeginnGeaendertAm", "kontobeginnGeaendertVon", "stundenkontoUebertrag"];
/**
 * Ein neuer Betrieb aus einem Inhalt (Betreiber-Neuanlage, /api/bestand-anlegen) bringt keinen Kontobeginn und keine
 * Regeln zum Jahreswechsel mit (Review F6):
 * Er entsteht nur in der Bereitstellung (provisionierung.mjs, Tag der Anlage) oder über den Schreibweg der Leitung
 * (rechte.mjs kontobeginnZusammen) — nie ungeprüft aus dem Client.
 */
export function kontobeginnVerwerfen(m) {
  if (!m || typeof m !== "object") return m;
  /* E-KONTO-2 B: Auch ein Startsaldo an einer Person gilt nur zum Kontobeginn dieses Betriebs — ein neuer Betrieb bringt keinen mit,
     sonst wirkte er, sobald die Leitung später einen Kontobeginn im selben Jahr setzt. */
  /* Ebenso Buchungen von Hand (stundenkonto-buchungen.mjs): Sie tragen Wann/Wer eines anderen Betriebs. */
  const eigen = (k) => k === "startsaldo" || k === "kontobuchungen";
  const personenMitSa = Array.isArray(m.personen) && m.personen.some((p) => objekt(p) && Object.keys(p).some(eigen));
  const mitFeldern = objekt(m.einstellungen) && KONTOBEGINN_FELDER.some((f) => f in m.einstellungen);
  if (!personenMitSa && !mitFeldern) return m;
  const aus = { ...m };
  if (mitFeldern) {
    const e = { ...m.einstellungen };
    for (const f of KONTOBEGINN_FELDER) delete e[f];
    aus.einstellungen = e;
  }
  if (personenMitSa) aus.personen = m.personen.map((p) => (objekt(p) && Object.keys(p).some(eigen) ? Object.fromEntries(Object.entries(p).filter(([k]) => !eigen(k))) : p));
  return aus;
}
