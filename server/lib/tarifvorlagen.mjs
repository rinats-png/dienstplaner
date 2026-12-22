/* ==========================================================================
   TARIFVORLAGEN — Versionierte Vorlagen-Gerüste (BDSW, AVR Diakonie, Basis)

   Rein, client- und serverfähig (kein node:crypto, keine Ablage, keine Uhr:
   Stichtag kommt über `heute` herein).

   Grundsätze:
     - Keine erfundenen Tarifwerte: fehlende Prozentsätze, Beträge oder
       tarifliche Kenngrößen bleiben ausdrücklich `null` (berechnungsart
       "unbekannt") und werden niemals stillschweigend gesetzt oder geschätzt.
     - Prüfstatus kommt ausschließlich über `server/lib/regelstatus.mjs`
       (Vorgabe fail-closed: "vorlaeufig").
     - ArbZG §§ 3–5 sind harte Untergrenzen: keine Vorlage darf Ruhezeit
       (< 11 h), Pausen (< 30 min ab 6 h / < 45 min ab 9 h), Tageshöchstzeit
       (> 10 h) oder Ausgleichszeitraum (> 24 Wochen) absenken.
     - Bereitschaftsstufen sind reine Schablonen und überschreiben niemals
       aktive Stufen eines Betriebs.
     - Monatsabschluss-Schutz: keine rückwirkende Anwendung in abgeschlossene
       Monate (`monatAbgeschlossen` / `monatsabschluss`).
     - Append-only `historie[]` mit SHA-256-Snapshot-Hash und Vorgängerlink.
   ========================================================================== */
import { kanonischerStatus, regelWirkung } from "./regelstatus.mjs";
import { monatAbgeschlossen, monatVon, ABSCHLUSS_FELD } from "./monatsabschluss-stand.mjs";
import { sha256Hex } from "./monatsabschluss.mjs";

export const TARIF_FAMILIEN = Object.freeze(["bdsw", "avr-diakonie", "tvoed", "avr-caritas", "gesetzlich"]);
export const BERECHNUNGSARTEN = Object.freeze(["prozent", "festbetrag_je_std", "unbekannt"]);
export const GELTUNG_FELDER = Object.freeze(["bundesland", "tarifgebiet", "traeger", "anlage", "regionalverband"]);
export const GRUNDGERUEST_LABEL = "Grundgerüst (Tarifwerte kundenspezifisch / nach Verifizierung einzutragen)";

const PFLICHT_EINSTELLUNGEN = Object.freeze(["wochenstunden", "urlaubsanspruch", "ruhezeit", "maxTagesstunden", "ausgleichWochen", "nachtVon", "nachtBis"]);

/** Ist die Vorlage ein unvollständiges Grundgerüst (explizit markiert oder mit offenen null-Pflichtwerten)? */
export function istGrundgeruest(vorlage) {
  if (!istObjekt(vorlage)) return true;
  if (vorlage.grundgeruest === true) return true;
  const ev = istObjekt(vorlage.einstellungenVorlage) ? vorlage.einstellungenVorlage : {};
  if (PFLICHT_EINSTELLUNGEN.some((k) => ev[k] === null || ev[k] === undefined)) return true;
  const pv = istObjekt(vorlage.pausenVorlage) ? vorlage.pausenVorlage : {};
  if (pv.ab6h === null || pv.ab6h === undefined || pv.ab9h === null || pv.ab9h === undefined) return true;
  if (Array.isArray(vorlage.zuschlagssaetze) && vorlage.zuschlagssaetze.some((z) => istObjekt(z) && z.wert === null)) return true;
  return false;
}

/** Gesetzliche Schranken nach ArbZG §§ 3–5 (nicht unterschreitbar durch Vorlagen). */
export const ARBZG_UNTERGRENZE = Object.freeze({
  ruhezeitMinStunden: 11,
  maxTagesstundenOhneAusgleich: 8,
  maxTagesstundenMitAusgleich: 10,
  ausgleichWochenMax: 24,
  pauseAb6hMin: 30,
  pauseAb9hMin: 45,
});

const NULL_HASH = "0".repeat(64);
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
const STAND_MUSTER = /^\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$/;
const ZEIT = /^([01]\d|2[0-3]):[0-5]\d$/;

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const voll = (s) => typeof s === "string" && s.trim().length > 0;
const tagGueltig = (t) => typeof t === "string" && TAG.test(t)
  && !Number.isNaN(Date.parse(`${t}T00:00:00Z`))
  && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;
const standGueltig = (s) => typeof s === "string" && STAND_MUSTER.test(s) && (s.length === 7 || tagGueltig(s));
const monatOderTagGueltig = (w) => typeof w === "string" && (MONAT.test(w) || tagGueltig(w));
const urlOk = (u) => u === null || (typeof u === "string" && /^https:\/\/[^\s]+$/.test(u));

/** Kanonische Serialisierung (Schlüssel sortiert) für deterministische SHA-256-Hashes. */
function kanonisch(x) {
  if (x === undefined) return "null";
  if (x === null || typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map(kanonisch).join(",")}]`;
  return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${kanonisch(x[k])}`).join(",")}}`;
}

/** SHA-256-Prüfsumme eines Objekts in kanonischer Form (rein, client- & serverfähig). */
export function tarifvorlageSnapshotHash(vorlage) {
  return sha256Hex(kanonisch(vorlage));
}

/**
 * Konfigurierbare Vorlagen-Gerüste für BDSW (Sicherheitsdienst) und AVR Diakonie.
 * Bewusst ohne erfundene Zahlenwerte: alle unbestätigten Tarifgrößen sind `null`,
 * `pruefstatus` steht fail-closed auf `"vorlaeufig"`, offene Freigaben sind gelistet.
 */
export const TARIFVORLAGEN_GERUESTE = Object.freeze([
  Object.freeze({
    id: "bdsw-sicherheit-geruest",
    familie: "bdsw",
    name: "BDSW Sicherheitsdienst (Vorlagen-Gerüst)",
    branchen: Object.freeze(["sicherheit"]),
    geltung: Object.freeze({
      bundesland: null,
      tarifgebiet: null,
      traeger: null,
      anlage: null,
      regionalverband: null,
    }),
    version: "2026-geruest-1",
    gueltigVon: null,
    gueltigBis: null,
    stand: null,
    quelle: "BDSW-Tarifverträge (Landes-/Tarifgebietsebene, Primärquelle offen)",
    fundstelle: null,
    quellenUrl: null,
    pruefstatus: "vorlaeufig",
    geprueftAm: null,
    grundgeruest: true,
    grundgeruestHinweis: GRUNDGERUEST_LABEL,
    einstellungenVorlage: Object.freeze({
      wochenstunden: null,
      urlaubsanspruch: null,
      ruhezeit: null,
      maxTagesstunden: null,
      ausgleichWochen: null,
      nachtVon: null,
      nachtBis: null,
      nachtschichtAbStunden: null,
      zusatzurlaub: null,
    }),
    zuschlagssaetze: Object.freeze([
      Object.freeze({ name: "Nachtarbeit", art: "nacht", berechnungsart: "unbekannt", wert: null, aktiv: false }),
      Object.freeze({ name: "Sonntagsarbeit", art: "sonntag", berechnungsart: "unbekannt", wert: null, aktiv: false }),
      Object.freeze({ name: "Feiertagsarbeit", art: "feiertag", berechnungsart: "unbekannt", wert: null, aktiv: false }),
      Object.freeze({ name: "Samstagsarbeit", art: "samstag", berechnungsart: "unbekannt", wert: null, aktiv: false }),
    ]),
    pausenVorlage: Object.freeze({ ab6h: null, ab9h: null }),
    bereitschaftsVorlage: Object.freeze([]),
    ruhezeitHinweis: "Gesetzliche Mindestruhezeit nach § 5 ArbZG (11 h) darf durch keine Vorlage unterschritten werden. Etwaige tarifliche Sonderregeln nach § 7 ArbZG sind gesondert zu prüfen und freizugeben.",
    hinweise: Object.freeze([
      "Dieses Gerüst enthält bewusst keine BDSW-Zahlenwerte — Sätze, Zuschläge und Arbeitszeiten unterscheiden sich je Bundesland und Tarifgebiet.",
      "Werte dürfen erst nach Prüfung des einschlägigen Landes-/Entgelttarifvertrags bzw. Manteltarifvertrags und dokumentierter Freigabe eingetragen werden.",
      "Bestehende Bereitschaftsstufen werden nie überschrieben.",
    ]),
    offeneFreigaben: Object.freeze([
      "Bundesland und Tarifgebiet eindeutig zuordnen",
      "Gültige Fassung von Manteltarifvertrag und Lohntarifvertrag (inkl. Gültig-von/bis und Fundstelle) belegen",
      "Zuschlagsarten, Berechnungsart (prozent oder festbetrag_je_std) und Werte je Tarifgebiet fachlich freigeben",
      "Nachtzeitfenster und eventuelle § 7 ArbZG-Öffnungsklauseln arbeitsrechtlich prüfen",
      "Urlaubsanspruch, Wochenarbeitszeit und Ausgleichszeitraum je Tarifgebiet hinterlegen",
    ]),
  }),
  Object.freeze({
    id: "avr-diakonie-geruest",
    familie: "avr-diakonie",
    name: "AVR Diakonie (Vorlagen-Gerüst)",
    branchen: Object.freeze(["pflege", "klinik"]),
    geltung: Object.freeze({
      bundesland: null,
      tarifgebiet: null,
      traeger: null,
      anlage: null,
      regionalverband: null,
    }),
    version: "2026-geruest-1",
    gueltigVon: null,
    gueltigBis: null,
    stand: null,
    quelle: "AVR Diakonie (Träger-/Regionalverband-/Anlagenstruktur, Primärquelle offen)",
    fundstelle: null,
    quellenUrl: null,
    pruefstatus: "vorlaeufig",
    geprueftAm: null,
    grundgeruest: true,
    grundgeruestHinweis: GRUNDGERUEST_LABEL,
    einstellungenVorlage: Object.freeze({
      wochenstunden: null,
      urlaubsanspruch: null,
      ruhezeit: null,
      maxTagesstunden: null,
      ausgleichWochen: null,
      nachtVon: null,
      nachtBis: null,
      nachtschichtAbStunden: null,
      zusatzurlaub: null,
    }),
    zuschlagssaetze: Object.freeze([
      Object.freeze({ name: "Nachtarbeit", art: "nacht", berechnungsart: "unbekannt", wert: null, aktiv: false }),
      Object.freeze({ name: "Sonntagsarbeit", art: "sonntag", berechnungsart: "unbekannt", wert: null, aktiv: false }),
      Object.freeze({ name: "Feiertagsarbeit", art: "feiertag", berechnungsart: "unbekannt", wert: null, aktiv: false }),
      Object.freeze({ name: "Samstagsarbeit", art: "samstag", berechnungsart: "unbekannt", wert: null, aktiv: false }),
    ]),
    pausenVorlage: Object.freeze({ ab6h: null, ab9h: null }),
    bereitschaftsVorlage: Object.freeze([
      Object.freeze({ stufe: "schablone-a", bezeichnung: "Bereitschaftsdienst-Schablone (Stufe/Faktor offen)", faktor: null }),
    ]),
    ruhezeitHinweis: "Gesetzliche Mindestruhezeit nach § 5 ArbZG (11 h) darf durch keine Vorlage unterschritten werden. Etwaige kirchlich-arbeitsrechtliche Anlagen und § 7 ArbZG-Regeln sind gesondert zu prüfen.",
    hinweise: Object.freeze([
      "Dieses Gerüst bildet die Struktur Träger, Regionalverband und Anlage ab und enthält bewusst keine AVR-Diakonie-Zahlenwerte.",
      "Die konkreten Werte richten sich nach dem jeweiligen Regionalverband, Träger und den geltenden Anlagenbeschlüssen.",
      "Bereitschaftsstufen dienen nur als Schablone — aktive Stufen des Betriebs werden niemals überschrieben.",
    ]),
    offeneFreigaben: Object.freeze([
      "Träger, Regionalverband und zutreffende Anlage eindeutig festlegen",
      "Arbeitsrechtskommissionsbeschluss, Fassung, Stand und Quellen-URL belegen",
      "Wochenarbeitszeit, Urlaubsanspruch und ggf. Zusatzurlaub je Regionalverband prüfen",
      "Zeitzuschläge (prozent vs. festbetrag_je_std) und Nachtfenster freigeben",
      "Bereitschaftsdienst-Stufenbewertung fachlich prüfen (Schablone ohne Faktor)",
      "Beteiligung der Mitarbeitervertretung dokumentieren",
    ]),
  }),
]);

/**
 * Filtert Vorlagen nach Familie, Bundesland, Tarifgebiet, Träger oder Anlage.
 * Ein leerer Filterwert lässt alles passieren; gesetzte Filter verlangen exakten Treffer (ohne Groß-/Kleinschreibung).
 * @param {readonly any[]} vorlagen
 * @param {{ familie?: string, bundesland?: string, tarifgebiet?: string, traeger?: string, anlage?: string, regionalverband?: string }} [filter]
 */
export function tarifvorlagenFiltern(vorlagen, filter = {}) {
  const liste = Array.isArray(vorlagen) ? vorlagen : [];
  if (!istObjekt(filter)) return [...liste];
  const norm = (s) => (typeof s === "string" ? s.trim().toLowerCase() : "");
  const fFam = norm(filter.familie);
  const feldFilter = GELTUNG_FELDER.map((k) => [k, norm(filter[k])]).filter(([, v]) => !!v);
  return liste.filter((v) => {
    if (!istObjekt(v)) return false;
    if (fFam && norm(v.familie) !== fFam) return false;
    const g = istObjekt(v.geltung) ? v.geltung : {};
    for (const [k, soll] of feldFilter) {
      if (norm(g[k]) !== soll) return false;
    }
    return true;
  });
}

/**
 * Prüft eine Tarifvorlage gegen Schema, Prüfstatus (fail-closed) und ArbZG §§ 3–5.
 * @param {any} vorlage
 * @param {{ heute?: string }} [opt]
 * @returns {{ ok: boolean, fehler: string[], warnungen: string[], arbzgVerstoesse: string[], pruefstatus: "geprueft"|"vorlaeufig"|"abgelaufen"|"zurueckgezogen", wirkung: string, grundgeruest: boolean, grundgeruestHinweis: string | null }}
 */
export function pruefeTarifvorlage(vorlage, { heute } = {}) {
  const fehler = [];
  const warnungen = [];
  const arbzgVerstoesse = [];

  if (!istObjekt(vorlage)) {
    return { ok: false, fehler: ["Tarifvorlage muss ein Objekt sein."], warnungen, arbzgVerstoesse, pruefstatus: "vorlaeufig", wirkung: "hinweis", grundgeruest: true, grundgeruestHinweis: GRUNDGERUEST_LABEL };
  }

  if (!voll(vorlage.id)) fehler.push("Kennung (id) fehlt.");
  if (!TARIF_FAMILIEN.includes(vorlage.familie)) fehler.push(`Unbekannte Familie (erwartet: ${TARIF_FAMILIEN.join(", ")}).`);
  if (!voll(vorlage.name)) fehler.push("Name fehlt.");
  if (!Array.isArray(vorlage.branchen) || vorlage.branchen.some((b) => !voll(b))) fehler.push("branchen muss eine Liste nicht-leerer Zeichenketten sein.");
  if (!voll(vorlage.version)) fehler.push("version fehlt.");

  if (!istObjekt(vorlage.geltung)) {
    fehler.push("geltung muss ein Objekt sein.");
  } else {
    for (const k of GELTUNG_FELDER) {
      const val = vorlage.geltung[k];
      if (val !== null && val !== undefined && typeof val !== "string") fehler.push(`geltung.${k} muss Zeichenkette oder null sein.`);
    }
  }

  if (vorlage.gueltigVon !== null && vorlage.gueltigVon !== undefined && !tagGueltig(vorlage.gueltigVon))
    fehler.push("gueltigVon ist kein gültiges Datum (JJJJ-MM-TT).");
  if (vorlage.gueltigBis !== null && vorlage.gueltigBis !== undefined && !tagGueltig(vorlage.gueltigBis))
    fehler.push("gueltigBis ist kein gültiges Datum (JJJJ-MM-TT).");
  if (tagGueltig(vorlage.gueltigVon) && tagGueltig(vorlage.gueltigBis) && vorlage.gueltigBis < vorlage.gueltigVon)
    fehler.push("gueltigBis liegt vor gueltigVon.");
  if (vorlage.stand !== null && vorlage.stand !== undefined && !standGueltig(vorlage.stand))
    fehler.push("stand muss gültiges JJJJ-MM, JJJJ-MM-TT oder null sein.");
  if (vorlage.quelle !== null && vorlage.quelle !== undefined && typeof vorlage.quelle !== "string")
    fehler.push("quelle muss Zeichenkette oder null sein.");
  if (vorlage.fundstelle !== null && vorlage.fundstelle !== undefined && typeof vorlage.fundstelle !== "string")
    fehler.push("fundstelle muss Zeichenkette oder null sein.");
  if (!urlOk(vorlage.quellenUrl ?? null))
    fehler.push("quellenUrl muss eine https://-URL oder null sein.");

  // Kanonischer Prüfstatus (fail-closed über regelstatus.mjs)
  const statusEingabe = {
    pruefstatus: vorlage.pruefstatus,
    quelle: vorlage.quelle,
    fundstelle: vorlage.fundstelle,
    version: vorlage.version,
    gueltigAb: vorlage.gueltigVon,
    gueltigBis: vorlage.gueltigBis,
    geprueftAm: vorlage.geprueftAm,
  };
  const pruefstatus = kanonischerStatus(statusEingabe, { herkunft: "kanonisch", heute });
  const wirkung = regelWirkung(pruefstatus);
  if (vorlage.pruefstatus === "geprueft" && pruefstatus !== "geprueft") {
    warnungen.push(pruefstatus === "abgelaufen"
      ? "Vorlage ist abgelaufen (gueltigBis überschritten) — wirkt höchstens als Hinweis."
      : "Vorlage als „geprueft“ markiert, Metadaten unvollständig — fail-closed als „vorlaeufig“ eingestuft.");
  }
  if (pruefstatus === "vorlaeufig") warnungen.push("Prüfstatus vorläufig — vor produktiver Anwendung fachliche Freigabe erforderlich.");
  if (pruefstatus === "abgelaufen") warnungen.push("Prüfstatus abgelaufen — bitte aktuelle Fassung prüfen.");
  if (pruefstatus === "zurueckgezogen") warnungen.push("Prüfstatus zurückgezogen — Vorlage wirkt nicht.");

  // Einstellungen + ArbZG §§ 3–5 Schranken
  const ev = vorlage.einstellungenVorlage;
  if (!istObjekt(ev)) {
    fehler.push("einstellungenVorlage muss ein Objekt sein.");
  } else {
    for (const k of ["wochenstunden", "urlaubsanspruch", "ruhezeit", "maxTagesstunden", "ausgleichWochen", "nachtschichtAbStunden"]) {
      const val = ev[k];
      if (val === null || val === undefined) continue;
      if (typeof val !== "number" || !Number.isFinite(val) || val < 0) fehler.push(`einstellungenVorlage.${k} muss eine nicht-negative Zahl oder null sein.`);
    }
    if (ev.nachtVon !== null && ev.nachtVon !== undefined && !ZEIT.test(ev.nachtVon)) fehler.push("einstellungenVorlage.nachtVon muss HH:MM oder null sein.");
    if (ev.nachtBis !== null && ev.nachtBis !== undefined && !ZEIT.test(ev.nachtBis)) fehler.push("einstellungenVorlage.nachtBis muss HH:MM oder null sein.");
    if (typeof ev.ruhezeit === "number" && Number.isFinite(ev.ruhezeit) && ev.ruhezeit < ARBZG_UNTERGRENZE.ruhezeitMinStunden) {
      arbzgVerstoesse.push(`Ruhezeit (${ev.ruhezeit} h) unterschreitet die gesetzliche Mindestgrenze nach § 5 ArbZG (${ARBZG_UNTERGRENZE.ruhezeitMinStunden} h).`);
    }
    if (typeof ev.maxTagesstunden === "number" && Number.isFinite(ev.maxTagesstunden) && ev.maxTagesstunden > ARBZG_UNTERGRENZE.maxTagesstundenMitAusgleich) {
      arbzgVerstoesse.push(`Höchstarbeitszeit je Tag (${ev.maxTagesstunden} h) überschreitet die gesetzliche Grenze nach § 3 ArbZG (${ARBZG_UNTERGRENZE.maxTagesstundenMitAusgleich} h).`);
    }
    if (typeof ev.ausgleichWochen === "number" && Number.isFinite(ev.ausgleichWochen) && ev.ausgleichWochen > ARBZG_UNTERGRENZE.ausgleichWochenMax) {
      arbzgVerstoesse.push(`Ausgleichszeitraum (${ev.ausgleichWochen} Wochen) überschreitet die gesetzliche Grenze nach § 3 ArbZG (${ARBZG_UNTERGRENZE.ausgleichWochenMax} Wochen).`);
    }
    if (typeof ev.maxTagesstunden === "number" && Number.isFinite(ev.maxTagesstunden)
      && ev.maxTagesstunden > ARBZG_UNTERGRENZE.maxTagesstundenOhneAusgleich
      && typeof ev.ausgleichWochen === "number" && Number.isFinite(ev.ausgleichWochen) && ev.ausgleichWochen < 1) {
      arbzgVerstoesse.push(`Verlängerte Tageshöchstzeit (${ev.maxTagesstunden} h > ${ARBZG_UNTERGRENZE.maxTagesstundenOhneAusgleich} h) erfordert nach § 3 ArbZG einen Ausgleichszeitraum (mindestens 1 Woche, höchstens ${ARBZG_UNTERGRENZE.ausgleichWochenMax} Wochen).`);
    }
    if (typeof ev.maxTagesstunden === "number" && Number.isFinite(ev.maxTagesstunden)
      && ev.maxTagesstunden > ARBZG_UNTERGRENZE.maxTagesstundenOhneAusgleich
      && (ev.ausgleichWochen === null || ev.ausgleichWochen === undefined)) {
      warnungen.push(`Tageshöchstzeit (${ev.maxTagesstunden} h > ${ARBZG_UNTERGRENZE.maxTagesstundenOhneAusgleich} h) ohne angegebenen Ausgleichszeitraum — § 3 ArbZG prüfen.`);
    }
  }

  // Pausen + ArbZG § 4
  const pv = vorlage.pausenVorlage;
  if (!istObjekt(pv)) {
    fehler.push("pausenVorlage muss ein Objekt sein.");
  } else {
    /** @type {Array<[string, number]>} */
    const pausenRegeln = [["ab6h", ARBZG_UNTERGRENZE.pauseAb6hMin], ["ab9h", ARBZG_UNTERGRENZE.pauseAb9hMin]];
    for (const [k, min] of pausenRegeln) {
      const val = pv[k];
      if (val === null || val === undefined) continue;
      if (typeof val !== "number" || !Number.isFinite(val) || val < 0) {
        fehler.push(`pausenVorlage.${k} muss eine nicht-negative Zahl oder null sein.`);
      } else if (val < min) {
        arbzgVerstoesse.push(`Pause ${k} (${val} min) unterschreitet die gesetzliche Mindestgrenze nach § 4 ArbZG (${min} min).`);
      }
    }
  }

  // Zuschlagssätze: keine erfundenen Werte zulassen, unbekannt + Wert widersprüchlich abweisen
  if (!Array.isArray(vorlage.zuschlagssaetze)) {
    fehler.push("zuschlagssaetze muss eine Liste sein.");
  } else {
    vorlage.zuschlagssaetze.forEach((z, idx) => {
      const wo = `zuschlagssaetze[${idx}]`;
      if (!istObjekt(z)) { fehler.push(`${wo} muss ein Objekt sein.`); return; }
      if (!voll(z.name)) fehler.push(`${wo}.name fehlt.`);
      if (!voll(z.art)) fehler.push(`${wo}.art fehlt.`);
      if (!BERECHNUNGSARTEN.includes(z.berechnungsart)) {
        fehler.push(`${wo}.berechnungsart ungültig (erwartet: ${BERECHNUNGSARTEN.join(", ")}).`);
      }
      if (z.wert !== null && (typeof z.wert !== "number" || !Number.isFinite(z.wert) || z.wert < 0)) {
        fehler.push(`${wo}.wert muss eine nicht-negative Zahl oder null sein.`);
      }
      if (z.berechnungsart === "unbekannt" && z.wert !== null) {
        fehler.push(`${wo}: berechnungsart „unbekannt“ darf keinen numerischen wert tragen.`);
      }
      if (z.wert === null && z.aktiv === true) {
        fehler.push(`${wo} (${z.name}): aktiv ohne festgelegten Wert (null) ist nicht zulässig — bitte erst nach Verifizierung aktivieren.`);
      }
      if (z.wert === null) {
        warnungen.push(`${wo} (${z.name}): Wert ist nicht festgelegt (null).`);
      }
    });
  }

  // Bereitschaftsvorlage (Schablone)
  if (!Array.isArray(vorlage.bereitschaftsVorlage)) {
    fehler.push("bereitschaftsVorlage muss eine Liste sein.");
  } else {
    vorlage.bereitschaftsVorlage.forEach((b, idx) => {
      const wo = `bereitschaftsVorlage[${idx}]`;
      if (!istObjekt(b)) { fehler.push(`${wo} muss ein Objekt sein.`); return; }
      if (!voll(b.stufe) || !voll(b.bezeichnung)) fehler.push(`${wo}: stufe und bezeichnung sind Pflicht.`);
      if (b.faktor !== null && (typeof b.faktor !== "number" || !Number.isFinite(b.faktor) || b.faktor < 0 || b.faktor > 1)) {
        fehler.push(`${wo}.faktor muss zwischen 0 und 1 liegen oder null sein.`);
      }
    });
  }

  if (vorlage.ruhezeitHinweis !== null && vorlage.ruhezeitHinweis !== undefined && typeof vorlage.ruhezeitHinweis !== "string")
    fehler.push("ruhezeitHinweis muss Zeichenkette oder null sein.");
  if (!Array.isArray(vorlage.hinweise) || vorlage.hinweise.some((h) => typeof h !== "string"))
    fehler.push("hinweise muss eine Liste von Zeichenketten sein.");
  if (!Array.isArray(vorlage.offeneFreigaben) || vorlage.offeneFreigaben.some((h) => typeof h !== "string"))
    fehler.push("offeneFreigaben muss eine Liste von Zeichenketten sein.");
  if (Array.isArray(vorlage.offeneFreigaben) && vorlage.offeneFreigaben.length > 0) {
    warnungen.push(`${vorlage.offeneFreigaben.length} offene Freigabepunkt(e) vorhanden.`);
  }

  const grundgeruest = istGrundgeruest(vorlage);
  const grundgeruestHinweis = grundgeruest ? GRUNDGERUEST_LABEL : null;
  if (grundgeruest) warnungen.push(GRUNDGERUEST_LABEL);

  fehler.push(...arbzgVerstoesse);
  return { ok: fehler.length === 0, fehler, warnungen, arbzgVerstoesse, pruefstatus, wirkung, grundgeruest, grundgeruestHinweis };
}

/** Liste aller abgeschlossenen Monate (JJJJ-MM) am Betrieb. */
function abgeschlosseneMonateVon(mandant) {
  const ma = istObjekt(mandant) && istObjekt(mandant[ABSCHLUSS_FELD]) ? mandant[ABSCHLUSS_FELD] : {};
  return Object.keys(ma).filter((ym) => monatAbgeschlossen(mandant, ym)).sort();
}

/**
 * Erzeugt eine unveränderliche Vorschau (Alt → Neu Diff) für die Anwendung einer Tarifvorlage.
 * Verweigert fail-closed bei:
 *   - Schemaverstoß oder ArbZG §§ 3–5 Unterschreitung (`ARBZG_UNTERGRENZE` / `VORLAGE_UNGUELTIG`)
 *   - Rückwirkung in abgeschlossene Monate (`MONAT_ABGESCHLOSSEN`)
 * Überschreibt niemals `null`-Felder oder aktive Bereitschaftsstufen.
 * @param {any} mandant
 * @param {any} vorlage
 * @param {{ wirksamAb?: string, heute?: string }} [opt]
 */
export function tarifvorlageAnwendenVorschau(mandant, vorlage, { wirksamAb, heute } = {}) {
  const pr = pruefeTarifvorlage(vorlage, { heute });
  if (pr.arbzgVerstoesse.length > 0) {
    return {
      ok: false,
      code: "ARBZG_UNTERGRENZE",
      grund: pr.arbzgVerstoesse[0],
      fehler: pr.fehler,
      arbzgVerstoesse: pr.arbzgVerstoesse,
      warnungen: pr.warnungen,
      pruefstatus: pr.pruefstatus,
      wirkung: pr.wirkung,
      grundgeruest: pr.grundgeruest,
      grundgeruestHinweis: pr.grundgeruestHinweis,
      diff: [],
      ueberschreibtAktiveStufen: false,
      snapshotHash: tarifvorlageSnapshotHash(vorlage),
    };
  }
  if (!pr.ok) {
    return {
      ok: false,
      code: "VORLAGE_UNGUELTIG",
      grund: pr.fehler[0] || "Tarifvorlage ungültig.",
      fehler: pr.fehler,
      arbzgVerstoesse: [],
      warnungen: pr.warnungen,
      pruefstatus: pr.pruefstatus,
      wirkung: pr.wirkung,
      grundgeruest: pr.grundgeruest,
      grundgeruestHinweis: pr.grundgeruestHinweis,
      diff: [],
      ueberschreibtAktiveStufen: false,
      snapshotHash: tarifvorlageSnapshotHash(vorlage),
    };
  }

  // Monatsabschluss-Schutz: reale Kalenderdaten prüfen; fehlender Stichtag fail-closed abweisen!
  if (heute !== undefined && heute !== null && !tagGueltig(heute)) {
    return {
      ok: false,
      code: "DATUM_UNGUELTIG",
      grund: "heute ist kein gültiges Kalenderdatum (JJJJ-MM-TT).",
      fehler: ["heute ungültig."],
      arbzgVerstoesse: [],
      warnungen: pr.warnungen,
      pruefstatus: pr.pruefstatus,
      wirkung: pr.wirkung,
      grundgeruest: pr.grundgeruest,
      grundgeruestHinweis: pr.grundgeruestHinweis,
      diff: [],
      ueberschreibtAktiveStufen: false,
      snapshotHash: tarifvorlageSnapshotHash(vorlage),
    };
  }
  if (wirksamAb !== undefined && wirksamAb !== null && !monatOderTagGueltig(wirksamAb)) {
    return {
      ok: false,
      code: "DATUM_UNGUELTIG",
      grund: "wirksamAb ist kein gültiges Kalenderdatum (JJJJ-MM oder JJJJ-MM-TT).",
      fehler: ["wirksamAb ungültig."],
      arbzgVerstoesse: [],
      warnungen: pr.warnungen,
      pruefstatus: pr.pruefstatus,
      wirkung: pr.wirkung,
      grundgeruest: pr.grundgeruest,
      grundgeruestHinweis: pr.grundgeruestHinweis,
      diff: [],
      ueberschreibtAktiveStufen: false,
      snapshotHash: tarifvorlageSnapshotHash(vorlage),
    };
  }
  const zielRoh = wirksamAb ?? vorlage.gueltigVon ?? heute ?? null;
  const zielMonat = zielRoh && monatOderTagGueltig(zielRoh) ? monatVon(zielRoh) : null;
  if (!zielMonat) {
    return {
      ok: false,
      code: "DATUM_FEHLT",
      grund: "Stichtag fehlt (wirksamAb, gueltigVon oder heute erforderlich) — Monatsabschluss-Schutz kann nicht übersprungen werden.",
      fehler: ["Stichtag fehlt."],
      arbzgVerstoesse: [],
      warnungen: pr.warnungen,
      pruefstatus: pr.pruefstatus,
      wirkung: pr.wirkung,
      grundgeruest: pr.grundgeruest,
      grundgeruestHinweis: pr.grundgeruestHinweis,
      diff: [],
      ueberschreibtAktiveStufen: false,
      snapshotHash: tarifvorlageSnapshotHash(vorlage),
    };
  }
  const gesperrt = abgeschlosseneMonateVon(mandant).filter((ym) => ym >= zielMonat);
  if (monatAbgeschlossen(mandant, zielMonat) || gesperrt.length > 0) {
    const betroffen = gesperrt.length ? gesperrt : [zielMonat];
    return {
      ok: false,
      code: "MONAT_ABGESCHLOSSEN",
      grund: `Rückwirkende Änderung nicht erlaubt: abgeschlossene(r) Monat(e) betroffen (${betroffen.join(", ")}).`,
      fehler: [`Abgeschlossener Monat betroffen: ${betroffen.join(", ")}.`],
      betroffeneMonate: betroffen,
      arbzgVerstoesse: [],
      warnungen: pr.warnungen,
      pruefstatus: pr.pruefstatus,
      wirkung: pr.wirkung,
      grundgeruest: pr.grundgeruest,
      grundgeruestHinweis: pr.grundgeruestHinweis,
      diff: [],
      ueberschreibtAktiveStufen: false,
      snapshotHash: tarifvorlageSnapshotHash(vorlage),
    };
  }

  const m = istObjekt(mandant) ? mandant : {};
  const altE = istObjekt(m.einstellungen) ? m.einstellungen : {};
  const altP = istObjekt(altE.pausen) ? altE.pausen : {};
  const diff = [];

  for (const [k, nach] of Object.entries(vorlage.einstellungenVorlage)) {
    const von = Object.prototype.hasOwnProperty.call(altE, k) ? altE[k] : null;
    if (nach === null || nach === undefined) {
      diff.push({ bereich: "einstellungen", feld: k, von, nach: null, aktion: "uebersprungen_null" });
    } else if (kanonisch(von) !== kanonisch(nach)) {
      diff.push({ bereich: "einstellungen", feld: k, von, nach, aktion: "aendern" });
    } else {
      diff.push({ bereich: "einstellungen", feld: k, von, nach, aktion: "unveraendert" });
    }
  }

  for (const k of ["ab6h", "ab9h"]) {
    const von = Object.prototype.hasOwnProperty.call(altP, k) ? altP[k] : null;
    const nach = vorlage.pausenVorlage[k];
    if (nach === null || nach === undefined) {
      diff.push({ bereich: "pausen", feld: `pausen.${k}`, von, nach: null, aktion: "uebersprungen_null" });
    } else if (von !== nach) {
      diff.push({ bereich: "pausen", feld: `pausen.${k}`, von, nach, aktion: "aendern" });
    } else {
      diff.push({ bereich: "pausen", feld: `pausen.${k}`, von, nach, aktion: "unveraendert" });
    }
  }

  const altZ = Array.isArray(m.zuschlaege) ? m.zuschlaege : [];
  for (const z of vorlage.zuschlagssaetze) {
    const bisher = altZ.find((x) => istObjekt(x) && x.art === z.art) || null;
    if (z.wert === null) {
      diff.push({ bereich: "zuschlagssaetze", feld: `zuschlag.${z.art}`, von: bisher, nach: { ...z }, aktion: "uebersprungen_null" });
    } else if (!bisher || kanonisch(bisher) !== kanonisch({ ...bisher, name: z.name, art: z.art, berechnungsart: z.berechnungsart, wert: z.wert, aktiv: z.aktiv })) {
      diff.push({ bereich: "zuschlagssaetze", feld: `zuschlag.${z.art}`, von: bisher, nach: { ...z }, aktion: "aendern" });
    } else {
      diff.push({ bereich: "zuschlagssaetze", feld: `zuschlag.${z.art}`, von: bisher, nach: { ...z }, aktion: "unveraendert" });
    }
  }

  // Bereitschaftsvorlage: nur als Schablone, niemals Überschreiben aktiver Stufen!
  const aktiveStufen = Array.isArray(m.bereitschaftStufen) ? m.bereitschaftStufen : [];
  if (vorlage.bereitschaftsVorlage.length > 0) {
    diff.push({
      bereich: "bereitschaftsVorlage",
      feld: "bereitschaftStufen",
      von: `${aktiveStufen.length} aktive Stufe(n)`,
      nach: `${vorlage.bereitschaftsVorlage.length} Schablone(n) — keine Überschreibung`,
      aktion: "schablone",
    });
  }

  const geaendert = diff.filter((d) => d.aktion === "aendern");
  const snapshotHash = tarifvorlageSnapshotHash(vorlage);
  const vorherHash = sha256Hex(kanonisch({
    einstellungen: altE,
    zuschlaege: altZ,
    bereitschaftStufen: aktiveStufen,
  }));
  const freigabeOffen = pr.pruefstatus !== "geprueft" || vorlage.offeneFreigaben.length > 0;

  return {
    ok: true,
    vorlageId: vorlage.id,
    version: vorlage.version,
    wirksamAb: zielMonat,
    pruefstatus: pr.pruefstatus,
    wirkung: pr.wirkung,
    grundgeruest: pr.grundgeruest,
    grundgeruestHinweis: pr.grundgeruestHinweis,
    freigabeOffen,
    anwendbar: !freigabeOffen && !pr.grundgeruest && pr.pruefstatus === "geprueft",
    nurHinweis: pr.pruefstatus !== "geprueft" || pr.grundgeruest,
    warnungen: pr.warnungen,
    fehler: [],
    arbzgVerstoesse: [],
    offeneFreigaben: [...vorlage.offeneFreigaben],
    hinweise: [...vorlage.hinweise],
    ruhezeitHinweis: vorlage.ruhezeitHinweis ?? null,
    bereitschaftsSchablone: vorlage.bereitschaftsVorlage.map((b) => ({ ...b })),
    bereitschaftsHinweis: "Bereitschaftsstufen werden nur als Schablone bereitgestellt — aktive Stufen bleiben unverändert.",
    ueberschreibtAktiveStufen: false,
    diff,
    geaendertAnzahl: geaendert.length,
    snapshotHash,
    vorherHash,
  };
}

const hashHistorienEintrag = (e) => {
  const { hash: _h, ...rest } = e;
  void _h;
  return sha256Hex(kanonisch(rest));
};

/**
 * Hängt einen unveränderlichen Historieneintrag (append-only, SHA-256-verkettet) an.
 * Verweigert bei defekter bestehender Kette (fail-closed).
 * @param {readonly any[]} historie
 * @param {{ vorlage: any, wirksamAb?: string|null, am: string, durch: string, aktion?: string, diff?: any[], heute?: string }} angaben
 */
export function tarifvorlageHistorieAnhaengen(historie, angaben) {
  if (!Array.isArray(historie)) return { ok: false, code: "HISTORIE_UNGUELTIG", grund: "Historie muss eine Liste sein." };
  const pr = pruefeTarifvorlagenHistorie(historie);
  if (pr.ok === false) return { ok: false, code: "HISTORIE_UNGUELTIG", grund: pr.grund };
  if (!angaben || !istObjekt(angaben.vorlage)) return { ok: false, code: "VORLAGE_FEHLT", grund: "Vorlage fehlt." };
  if (!voll(angaben.am) || !voll(angaben.durch)) return { ok: false, code: "HERKUNFT_FEHLT", grund: "Zeitpunkt (am) und Person/Stelle (durch) sind Pflicht." };

  const v = angaben.vorlage;
  const status = kanonischerStatus({
    pruefstatus: v.pruefstatus,
    quelle: v.quelle,
    fundstelle: v.fundstelle,
    version: v.version,
    gueltigAb: v.gueltigVon,
    gueltigBis: v.gueltigBis,
    geprueftAm: v.geprueftAm,
  }, { herkunft: "kanonisch", heute: angaben.heute });

  const vorher = historie.length ? historie[historie.length - 1].hash : NULL_HASH;
  const kern = {
    nr: historie.length + 1,
    aktion: voll(angaben.aktion) ? angaben.aktion.trim() : "vorschau",
    vorlageId: v.id,
    familie: v.familie,
    version: v.version,
    pruefstatus: status,
    stand: v.stand ?? null,
    quelle: v.quelle ?? null,
    wirksamAb: angaben.wirksamAb ?? null,
    am: angaben.am.trim(),
    durch: angaben.durch.trim(),
    snapshotHash: tarifvorlageSnapshotHash(v),
    diffAnzahl: Array.isArray(angaben.diff) ? angaben.diff.filter((d) => d && d.aktion === "aendern").length : 0,
    vorher,
  };
  const eintrag = Object.freeze({ ...kern, hash: hashHistorienEintrag(kern) });
  return { ok: true, historie: Object.freeze([...historie, eintrag]), eintrag };
}

/**
 * Prüft Integrität der append-only Tarifvorlagen-Historie (Reihenfolge, Vorgängerlink, SHA-256).
 * @param {any} historie
 * @returns {{ ok: true } | { ok: false, grund: string }}
 */
export function pruefeTarifvorlagenHistorie(historie) {
  if (!Array.isArray(historie)) return { ok: false, grund: "Historie muss eine Liste sein." };
  let vorher = NULL_HASH;
  for (let i = 0; i < historie.length; i++) {
    const e = historie[i];
    if (!istObjekt(e)) return { ok: false, grund: `Eintrag ${i + 1} ist kein Objekt.` };
    if (e.nr !== i + 1) return { ok: false, grund: `Eintrag ${i + 1}: unerwartete Nummer ${String(e.nr)}.` };
    if (e.vorher !== vorher) return { ok: false, grund: `Eintrag ${i + 1}: Vorgänger-Hash stimmt nicht.` };
    if (typeof e.snapshotHash !== "string" || !/^[0-9a-f]{64}$/.test(e.snapshotHash)) {
      return { ok: false, grund: `Eintrag ${i + 1}: snapshotHash ungültig.` };
    }
    if (typeof e.hash !== "string" || e.hash !== hashHistorienEintrag(e)) {
      return { ok: false, grund: `Eintrag ${i + 1}: Prüfsumme (hash) weicht ab.` };
    }
    vorher = e.hash;
  }
  return { ok: true };
}
