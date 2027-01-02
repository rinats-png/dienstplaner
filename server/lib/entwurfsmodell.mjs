/* ==========================================================================
   ENTWURFSMODELL — SCHALTER UND REINER KERN (WP-23 Option C, P18-1)

   Betreiberentscheidung 2026-11-29 (docs/acc45/ENTSCHEIDUNGSVORLAGE-VEROEFFENTLICHUNG-ENTWURF.md,
   ENTSCHIEDEN Nr. 1): veröffentlichter Dienstplan und interner Bearbeitungsentwurf getrennt.
   Schnitt: docs/acc45/P18-SCHNITT.md. Dieses Paket baut nur den Schalter und reine
   Funktionen; keine Route, keine Ablage, kein Leser. Mit dem Schalter aus
   ändert sich nichts (pruefungen/entwuerfe-p18-1-kern.test.js belegt, dass kein Modul
   diese Datei liest).

   Schalter     ENTWURFSMODELL_AN — ausschließlich die Konstante im Code (Muster PLANER_AN), seit 17.12.2026 true.
                Keine Umgebungsvariable, kein Kopf, keine Betriebseinstellung allein.
                Je Betrieb zusätzlich einstellungen.entwurfsmodell.aktiv === true, gesetzt
                nur über den Aktivierungsweg mit Mitbestimmungsnachweis (A-4); die Migration (P18-11) folgt danach.
                Eintrag in RELEASE-UNFERTIG.json (Sollwert true).
   Strukturen   (Vorlage 2.2) Kern: veroeffentlichung[JJJJ-MM], entwuerfe[JJJJ-MM];
                Monatsscherbe: entwurfAbweichungen["Person|JJJJ-MM-TT"]. Personen nur als
                Kennung (`von`), nie Klarnamen; keine Gründe.
   Inhalt       Der veröffentlichte Inhalt ist der aufgelöste Plan je Person und Tag im
                Dienst: Dienstkennung oder "-" (frei). Abwesenheiten gehören NICHT dazu:
                Sie wirken wie heute über Sicht und Planrechnung; eine Krankmeldung ändert
                weder Inhalt noch Hash, und das Abbild verrät keine Abwesenheit.
   ========================================================================== */
import { personTag } from "./engine/plan.mjs";
import { imDienst } from "./fachpruefung.mjs";
import { sha256Hex } from "./monatsabschluss.mjs";
import { betriebstag, zeitpunktAusWanduhr } from "./betriebszeit.mjs";

/** Globaler Produktschalter des Entwurfsmodells. Nur hier; Gate G3 (werkzeug/release-pruefung.mjs) prüft den Sollwert true
    (AN seit 17.12.2026, Betreiberfreigabe zur Aktivierung). Er wirkt nur als globaler Notaus: je Betrieb bleibt das Modell AUS, bis die Leitung
    mit zweitem Faktor den Mitbestimmungsnachweis erfasst und das Modell mit dokumentierter Rechtsgrundlage aktiviert hat
    (einstellungen.entwurfsmodell.aktiv, entwurfsmodell-aktivierung.mjs). */
export const ENTWURFSMODELL_AN = true;

/** Arten einer Version (Vorlage 2.2). */
export const VEROEFFENTLICHUNG_ARTEN = Object.freeze(["migration", "veroeffentlichung", "sofortaenderung", "wiederherstellung"]);
/** Herkunft einer Entwurfszelle. */
export const ENTWURF_HERKUNFT = Object.freeze(["mensch", "centric-vorschlag", "centric-verbessern", "wiederherstellung"]);
/** Zustände eines Entwurfs (Vorlage 2.3). */
export const ENTWURF_STATUS = Object.freeze(["offen", "zur-pruefung"]);
/** Monate, die ein Betrieb höchstens mit Entwurfszellen führt (Mengengrenze je Person × 31 Tage). */
export const ENTWURF_MONATE_HOECHSTENS = 13;
/** Einträge im Verlauf je Monat. */
export const VERLAUF_HOECHSTENS = 1000;
/** Review W10 L-5: höchstens so viele Einträge `nachtrag` je Monat; die ältesten fallen zuerst weg, Versionseinträge nie. */
export const NACHTRAG_HOECHSTENS = 100;

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const ganz = (x, min) => Number.isInteger(x) && x >= min;
const MONAT = /^(\d{4})-(0[1-9]|1[0-2])$/;
const TAG = /^(\d{4})-(0[1-9]|1[0-2])-(\d{2})$/;
const ZEIT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?Z$/;
const HASH = /^sha256:[0-9a-f]{64}$/;
/** Kennung einer Person: kein Leerzeichen, also nie ein Klarname „Vorname Nachname“. */
const KENNUNG = /^[A-Za-z0-9_.-]{1,64}$/;
/** Wert einer Zelle: Dienstkennung oder "-" (frei). */
const DIENST = /^(-|[A-Za-z0-9_.-]{1,40})$/;
const ROLLE = /^[a-z]{1,20}$/;
const UHR = /^([01]\d|2[0-3]):[0-5]\d$/;
const UHR_ENDE = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;   // „24:00“ wie in der Zeiterfassung (uebernacht)

const tageImMonat = (y, mo) => new Date(Date.UTC(y, mo, 0)).getUTCDate();
const gueltigerTag = (d) => {
  const t = typeof d === "string" ? TAG.exec(d) : null;
  return !!t && Number(t[3]) >= 1 && Number(t[3]) <= tageImMonat(Number(t[1]), Number(t[2]));
};
const gueltigeZeitstempel = (s) => typeof s === "string" && ZEIT.test(s) && gueltigerTag(s.slice(0, 10)) && Number.isFinite(Date.parse(s));
/** Kennungen der Dienstarten des Betriebs. @param {any} m */
const dienstartenVon = (m) => new Set((istObjekt(m) && Array.isArray(m.dienstarten) ? m.dienstarten : [])
  .filter((d) => istObjekt(d) && typeof d.id === "string" && DIENST.test(d.id) && d.id !== "-").map((d) => d.id));
const vonOk = (v) => v === null || (typeof v === "string" && KENNUNG.test(v));
const nurFelder = (o, erlaubt) => Object.keys(o).every((k) => erlaubt.includes(k));

/**
 * Wirkt das Entwurfsmodell im Betrieb? Nur mit Schalter genau `true` UND einstellungen.entwurfsmodell.aktiv === true.
 * Der zweite Parameter ist für Prüfungen; Aufrufer im Server übergeben ihn nicht.
 * @param {any} m Betrieb (Mandant)
 * @param {any} [an]
 */
export function entwurfsmodellAktiv(m, an = ENTWURFSMODELL_AN) {
  return an === true && betriebMarkiert(m);
}

/**
 * Trägt der Betrieb die Marke einstellungen.entwurfsmodell.aktiv === true? Ohne Schalter — Aufrufer prüfen
 * ENTWURFSMODELL_AN selbst vorher (plan-veroeffentlichen.mjs).
 * @param {any} m
 */
/**
 * Review W10 M-3 (Koordinator 2026-12-03): Läuft der Dienst `dienstId` des Tages `tag` zum Zeitpunkt `jetzt` noch, weil er
 * über Mitternacht geht und `tag` der Vortag des Betriebstags ist? Genaue Dienstzeit (Ende ≤ Beginn: Ende am Folgetag),
 * Betriebszone. Solange er läuft, zählt der Tag wie heute (Sofortweg mit Mitteilung, PUT gesperrt).
 * @param {any} m Betrieb (Dienstarten) @param {any} dienstId @param {string} tag JJJJ-MM-TT @param {Date} jetzt
 */
export function laeuftNochVomVortag(m, dienstId, tag, jetzt) {
  if (typeof dienstId !== "string" || dienstId === "-" || typeof tag !== "string" || !gueltigerTag(tag)) return false;
  if (!(jetzt instanceof Date) || Number.isNaN(jetzt.getTime())) return false;
  const heute = betriebstag(jetzt);
  const vortag = new Date(Date.parse(`${heute}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);
  if (tag !== vortag) return false;
  /* Review W10 L-4: Die Dienstzeit kommt aus der Version des Monats (Stand bei ihrer Entstehung), nicht aus den jetzigen
     Dienstarten — sonst ließe sich die Sperre durch Kürzen der Dienstart umgehen. Fehlt sie: fail-closed bis 12:00. */
  const v = istObjekt(m) && istObjekt(m.veroeffentlichung) ? m.veroeffentlichung[tag.slice(0, 7)] : null;
  const z = istObjekt(v) && istObjekt(v.dienstzeiten) && hat(v.dienstzeiten, dienstId) ? v.dienstzeiten[dienstId] : null;
  if (!istObjekt(z) || typeof z.start !== "string" || typeof z.ende !== "string" || !UHR.test(z.start) || !UHR_ENDE.test(z.ende))
    return jetzt.getTime() < zeitpunktAusWanduhr(heute, 12 * 60);
  if (z.ende === "24:00") return false;                        // endet um Mitternacht: nach 00:00 vorbei
  if (z.ende > z.start) return false;                          // endet am selben Tag
  const [h, mi] = z.ende.split(":").map(Number);
  return jetzt.getTime() < zeitpunktAusWanduhr(heute, h * 60 + mi);
}

/** Dienstzeiten des Betriebs für eine Version (L-4): { id: { start, ende } }, nur gültige Angaben. @param {any} m */
export function dienstzeitenVon(m) {
  /** @type {Record<string, { start: string, ende: string }>} */
  const out = {};
  for (const d of istObjekt(m) && Array.isArray(m.dienstarten) ? m.dienstarten : [])
    if (istObjekt(d) && typeof d.id === "string" && DIENST.test(d.id) && d.id !== "-" && typeof d.start === "string" && typeof d.ende === "string"
      && UHR.test(d.start) && UHR_ENDE.test(d.ende)) out[d.id] = { start: d.start, ende: d.ende };
  return out;
}

/* Länge einer Dienstzeit für den Vergleich (L-7): über Mitternacht (Ende ≤ Beginn, nicht „24:00“) schlägt gleichtägig,
   sonst das spätere Ende. */
const gueltigeZeit = (z) => istObjekt(z) && typeof z.start === "string" && typeof z.ende === "string" && UHR.test(z.start) && UHR_ENDE.test(z.ende);
const minuten = (u) => (u === "24:00" ? 1440 : Number(u.slice(0, 2)) * 60 + Number(u.slice(3)));
const reichweite = (z) => (z.ende !== "24:00" && z.ende <= z.start ? 10000 : 0) + minuten(z.ende);

/**
 * Dienstzeiten einer neuen Version (Review W10 L-7): je Kennung die länger laufende Fassung aus den jetzigen Dienstarten
 * und der Vorversion des Monats — sonst übernähme eine Version gekürzte Dienstzeiten (Dienstart per PUT kürzen, dann eine
 * Sofortänderung) und der PUT auf die laufende Nacht wäre frei. Kennungen nur der Vorversion bleiben; Ungültiges nie.
 * @param {any} m Betrieb @param {any} vorVersion veroeffentlichung[ym] vor der neuen Version (oder null)
 */
export function dienstzeitenFuerVersion(m, vorVersion) {
  const out = dienstzeitenVon(m);
  const vor = istObjekt(vorVersion) && istObjekt(vorVersion.dienstzeiten) ? vorVersion.dienstzeiten : {};
  for (const [id, z] of Object.entries(vor)) {
    if (!DIENST.test(id) || id === "-" || !gueltigeZeit(z)) continue;
    if (!hat(out, id) || reichweite(z) > reichweite(out[id])) out[id] = { start: z.start, ende: z.ende };
  }
  return out;
}

/**
 * Review W10 I-m: Baustein der Migration (P18-11 b). Hat der Monat schon eine Veröffentlichung, bleibt sie unverändert —
 * nie ersetzt durch ein Objekt, dessen Verlauf nur aus der Migration besteht (sonst gälte die nächste Veröffentlichung
 * wieder als „erste“ und benachrichtigte alle, P18-5 b). Sonst Version 1 `migration` (keine Mitteilung), Freigabe
 * gespiegelt. Rein.
 * @param {any} m @param {string} ym @param {{ am: string, von: string|null, rolle: string|null }} o
 */
export function migrationVermerken(m, ym, { am, von, rolle }) {
  if (!istObjekt(m) || !MONAT.test(ym)) return m;
  const alt = istObjekt(m.veroeffentlichung) ? m.veroeffentlichung : {};
  if (hat(alt, ym)) return m;
  const inhalt = planInhaltHash(aufgeloesterMonat(m, ym));
  /* Review W10 I-p: Eine Freigabe des alten Modells bleibt, wie sie ist; die Version übernimmt ihren Stand. */
  const freigaben = { ...(istObjekt(m.freigaben) ? m.freigaben : {}) };
  const bisher = istObjekt(freigaben[ym]) && ganz(freigaben[ym].stand, 1) ? freigaben[ym] : null;
  const version = bisher ? bisher.stand : 1;
  const v = { version, inhalt, am, von, rolle, art: "migration", dienstzeiten: dienstzeitenFuerVersion(m, null),
    verlauf: [{ version, art: "migration", am, von, inhalt, geaendert: 0 }] };
  if (!bisher) freigaben[ym] = { stand: 1, zeit: am, durch: null };
  return { ...m, veroeffentlichung: { ...alt, [ym]: v }, freigaben };
}

/** Verlauf begrenzen (L-5): höchstens NACHTRAG_HOECHSTENS `nachtrag` (die ältesten fallen zuerst weg); über
    VERLAUF_HOECHSTENS fallen weitere Nachträge vor den Versionseinträgen. Der älteste verbliebene Nachtrag zählt in
    `verdraengt`, wie viele vor ihm wegfielen (mit den Zählern der weggefallenen). @param {any[]} verlauf */
export function verlaufBegrenzen(verlauf) {
  let nt = verlauf.filter((z) => istObjekt(z) && z.art === NACHTRAG).length;
  let ueber = Math.max(nt - NACHTRAG_HOECHSTENS, verlauf.length - VERLAUF_HOECHSTENS, 0);
  let verdraengt = 0;
  const out = [];
  for (const z of verlauf) {
    if (ueber > 0 && nt > 0 && istObjekt(z) && z.art === NACHTRAG) {
      ueber--; nt--;
      verdraengt += 1 + (Number.isInteger(z.verdraengt) && z.verdraengt > 0 ? z.verdraengt : 0);
      continue;
    }
    if (verdraengt > 0 && istObjekt(z) && z.art === NACHTRAG) {
      out.push({ ...z, verdraengt: verdraengt + (Number.isInteger(z.verdraengt) && z.verdraengt > 0 ? z.verdraengt : 0) });
      verdraengt = 0;
      continue;
    }
    out.push(z);
  }
  return out.slice(-VERLAUF_HOECHSTENS);
}

export function betriebMarkiert(m) {
  if (!istObjekt(m) || !istObjekt(m.einstellungen)) return false;
  const e = m.einstellungen.entwurfsmodell;
  return istObjekt(e) && e.aktiv === true;
}

const VERSION_FELDER = ["version", "inhalt", "am", "von", "rolle", "art", "basisStand", "verlauf", "dienstzeiten"];
/* P18-5 c: `mitwirkung` — Zahl der wirksamen Zellen mit Herkunft centric-* (docs/acc45/P18-KI-KENNZEICHNUNG-RECHTSPRUEFUNG.md). */
const VERLAUF_FELDER = ["version", "art", "am", "von", "inhalt", "geaendert", "empfaenger", "tage", "verdraengt", "mitwirkung", "befunde"];
/** Verlaufsart ohne eigene Version (Review W10 I-3, Koordinator 2026-12-03): rückwirkende PUT-Änderung an veröffentlichten
    Tagen — gleiche Version, keine Mitteilung, nur Zahl (`geaendert`) und Tage (`tage`). Nie die Art einer Version. */
export const NACHTRAG = "nachtrag";
const ENTWURF_FELDER = ["status", "basisVersion", "entwurf", "geaendertAm", "zurPruefung"];
/* `einheit` (wahlweise): Tageszuordnung des Diensts dieser Zelle zu einer Einheit (Springer, `einsatzbereiche`). Sie gilt erst mit der Veröffentlichung
   des Entwurfs — im veröffentlichten Stand ändert sich vorher nichts — und fällt mit der Zelle weg. */
const ZELLE_FELDER = ["wert", "basis", "herkunft", "am", "von", "einheit"];

function pruefeVersion(ym, v) {
  const wo = `Veröffentlichung ${ym}`;
  if (!istObjekt(v) || !nurFelder(v, VERSION_FELDER)) return `${wo}: unbekannte Felder oder keine Angabe.`;
  if (!ganz(v.version, 1)) return `${wo}: Version ab 1.`;
  if (typeof v.inhalt !== "string" || !HASH.test(v.inhalt)) return `${wo}: Inhalt als sha256.`;
  if (!gueltigeZeitstempel(v.am)) return `${wo}: Zeitpunkt ungültig.`;
  if (!vonOk(v.von)) return `${wo}: nur eine Personenkennung, kein Name.`;
  if (v.rolle !== undefined && v.rolle !== null && !(typeof v.rolle === "string" && ROLLE.test(v.rolle))) return `${wo}: Rolle ungültig.`;
  if (!VEROEFFENTLICHUNG_ARTEN.includes(v.art)) return `${wo}: Art unbekannt.`;
  if (v.basisStand !== undefined && v.basisStand !== null && !ganz(v.basisStand, 0)) return `${wo}: Basisstand ungültig.`;
  if (v.dienstzeiten !== undefined) {
    if (!istObjekt(v.dienstzeiten) || Object.keys(v.dienstzeiten).length > 500) return `${wo}: Dienstzeiten ungültig.`;
    for (const [id, z] of Object.entries(v.dienstzeiten))
      if (!DIENST.test(id) || id === "-" || !istObjekt(z) || !nurFelder(z, ["start", "ende"]) || !UHR.test(z.start) || !UHR_ENDE.test(z.ende))
        return `${wo}: Dienstzeiten ungültig.`;
  }
  if (!Array.isArray(v.verlauf) || v.verlauf.length < 1 || v.verlauf.length > VERLAUF_HOECHSTENS)
    return `${wo}: Verlauf mit 1 bis ${VERLAUF_HOECHSTENS} Einträgen.`;
  let vorher = 0;
  for (const z of v.verlauf) {
    if (!istObjekt(z) || !nurFelder(z, VERLAUF_FELDER)) return `${wo}: Verlaufseintrag mit unbekannten Feldern.`;
    if (z.art === NACHTRAG) {
      if (!ganz(z.version, 1) || (vorher !== 0 && z.version !== vorher)) return `${wo}: Nachtrag nur zur selben Version.`;
      if (!Array.isArray(z.tage) || z.tage.length < 1 || z.tage.length > 31 || !z.tage.every((t) => typeof t === "string" && gueltigerTag(t)))
        return `${wo}: Nachtrag mit ungültigen Tagen.`;
      if (z.verdraengt !== undefined && !ganz(z.verdraengt, 1)) return `${wo}: Nachtrag mit ungültiger Zahl der verdrängten.`;
    } else {
      if (!ganz(z.version, 1) || z.version <= vorher) return `${wo}: Verlauf nicht aufsteigend.`;
      if (!VEROEFFENTLICHUNG_ARTEN.includes(z.art)) return `${wo}: Verlauf mit unbekannter Art.`;
      if (z.tage !== undefined || z.verdraengt !== undefined) return `${wo}: Tage und Zähler nur beim Nachtrag.`;
    }
    if (!gueltigeZeitstempel(z.am)) return `${wo}: Verlauf mit ungültigem Zeitpunkt.`;
    if (!vonOk(z.von)) return `${wo}: Verlauf nur mit Personenkennung, kein Name.`;
    if (typeof z.inhalt !== "string" || !HASH.test(z.inhalt)) return `${wo}: Verlauf mit ungültigem Inhalt.`;
    if (!ganz(z.geaendert, 0)) return `${wo}: Verlauf mit ungültiger Zahl der Änderungen.`;
    if (z.empfaenger !== undefined && !ganz(z.empfaenger, 0)) return `${wo}: Verlauf mit ungültiger Zahl der Empfänger.`;
    if (z.mitwirkung !== undefined && !ganz(z.mitwirkung, 0)) return `${wo}: Verlauf mit ungültiger Zahl der Mitwirkung.`;
    /* P18-6 b: Ergebnis der Prüfung einer wiederhergestellten Fassung. */
    if (z.befunde !== undefined && (z.art !== "wiederherstellung" || !istObjekt(z.befunde) || !nurFelder(z.befunde, ["sperrend", "warnend"])
      || !ganz(z.befunde.sperrend, 0) || !ganz(z.befunde.warnend, 0))) return `${wo}: Verlauf mit ungültigen Befunden.`;
    vorher = z.version;
  }
  if (vorher !== v.version) return `${wo}: Verlauf endet nicht bei Version ${v.version}.`;
  return null;
}

function pruefeEntwurf(ym, e, hatVeroeffentlichung = true) {
  const wo = `Entwurf ${ym}`;
  if (!istObjekt(e) || !nurFelder(e, ENTWURF_FELDER)) return `${wo}: unbekannte Felder oder keine Angabe.`;
  if (!ENTWURF_STATUS.includes(e.status)) return `${wo}: Status unbekannt.`;
  if (!ganz(e.basisVersion, hatVeroeffentlichung ? 1 : 0)) return hatVeroeffentlichung ? `${wo}: Basisversion ab 1.` : `${wo}: Basisversion ab 0.`;
  if (typeof e.entwurf !== "string" || !HASH.test(e.entwurf)) return `${wo}: Entwurf als sha256.`;
  if (!gueltigeZeitstempel(e.geaendertAm)) return `${wo}: Zeitpunkt ungültig.`;
  if (e.zurPruefung !== null && e.zurPruefung !== undefined) {
    const z = e.zurPruefung;
    if (!istObjekt(z) || !nurFelder(z, ["am", "von"]) || !gueltigeZeitstempel(z.am) || !vonOk(z.von))
      return `${wo}: Prüfvermerk ungültig.`;
  }
  return null;
}

function pruefeZelle(k, z, dienste) {
  const wo = `Entwurfszelle ${String(k).slice(0, 40)}`;
  const teile = String(k).split("|");
  if (teile.length !== 2 || !KENNUNG.test(teile[0]) || !gueltigerTag(teile[1])) return `${wo}: Schlüssel „Person|JJJJ-MM-TT“.`;
  if (!istObjekt(z) || !nurFelder(z, ZELLE_FELDER) || !hat(z, "wert") || !hat(z, "basis")) return `${wo}: Felder wert, basis, herkunft, am, von.`;
  /* Nur eine Dienstart des Betriebs oder "-" (frei), nie eine Abwesenheitsart (Review W6b L-1): sonst stünde eine
     Abwesenheit im veröffentlichten Inhalt, den der Kopf ausdrücklich ohne Abwesenheiten bestimmt. */
  for (const f of ["wert", "basis"])
    if (z[f] !== null && !(typeof z[f] === "string" && (z[f] === "-" || dienste.has(z[f])))) return `${wo}: ${f} ist keine Dienstart des Betriebs.`;
  if (!ENTWURF_HERKUNFT.includes(z.herkunft)) return `${wo}: Herkunft unbekannt.`;
  if (hat(z, "einheit")) {
    if (typeof z.einheit !== "string" || z.einheit.length < 1 || z.einheit.length > 120 || z.einheit.startsWith("~")) return `${wo}: Einheit ungültig.`;
    if (typeof z.wert !== "string" || z.wert === "-") return `${wo}: Einheit nur zu einem Dienst.`;
  }
  if (!gueltigeZeitstempel(z.am)) return `${wo}: Zeitpunkt ungültig.`;
  if (!vonOk(z.von)) return `${wo}: nur eine Personenkennung, kein Name.`;
  return null;
}

/**
 * Formprüfung der drei Strukturen des Entwurfsmodells. Fehlende Strukturen sind in Ordnung.
 * @param {any} m Betrieb
 * @returns {string | null} Grund oder null
 */
export function pruefeEntwurfsmodell(m) {
  if (!istObjekt(m)) return "Entwurfsmodell: kein Betrieb.";
  for (const [feld, pruef] of /** @type {const} */ ([["veroeffentlichung", pruefeVersion], ["entwuerfe", pruefeEntwurf]])) {
    if (m[feld] === undefined) continue;
    if (!istObjekt(m[feld])) return `Entwurfsmodell: ${feld} ist kein Objekt.`;
    for (const [ym, v] of Object.entries(m[feld])) {
      if (!MONAT.test(ym)) return `Entwurfsmodell: ${feld} mit Monat „${String(ym).slice(0, 12)}“ (JJJJ-MM).`;
      const hatVeroeffentlichung = feld !== "entwuerfe"
        || (istObjekt(m.veroeffentlichung) && hat(m.veroeffentlichung, ym));
      const g = pruef(ym, v, hatVeroeffentlichung);
      if (g) return g;
    }
  }
  if (m.entwurfAbweichungen !== undefined) {
    if (!istObjekt(m.entwurfAbweichungen)) return "Entwurfsmodell: entwurfAbweichungen ist kein Objekt.";
    const eintraege = Object.entries(m.entwurfAbweichungen);
    const grenze = Math.max(1, Array.isArray(m.personen) ? m.personen.length : 0) * 31 * ENTWURF_MONATE_HOECHSTENS;
    if (eintraege.length > grenze) return `Entwurfsmodell: höchstens ${grenze} Entwurfszellen.`;
    const dienste = dienstartenVon(m);
    for (const [k, z] of eintraege) { const g = pruefeZelle(k, z, dienste); if (g) return g; }
  }
  return null;
}

/**
 * Der aufgelöste Monatsplan: je Person und Tag im Dienst die Dienstkennung oder "-" (frei).
 * Gerechnet auf dem vollen Stand (ohne sichtEntwuerfe) und ohne Abwesenheiten. Die Eingabe bleibt unverändert.
 * @param {any} m Betrieb
 * @param {string} ym JJJJ-MM
 * @returns {Record<string, string>}
 */
export function aufgeloesterMonat(m, ym) {
  const t = typeof ym === "string" ? MONAT.exec(ym) : null;
  if (!t || !istObjekt(m)) return {};
  const basis = { ...m, sichtEntwuerfe: undefined, abwesenheiten: [],
    abweichungen: istObjekt(m.abweichungen) ? m.abweichungen : {},
    personen: Array.isArray(m.personen) ? m.personen.filter(istObjekt) : [],
    dienstarten: Array.isArray(m.dienstarten) ? m.dienstarten : [],
    einheiten: Array.isArray(m.einheiten) ? m.einheiten : [] };
  /** @type {Record<string, string>} */
  const out = {};
  const n = tageImMonat(Number(t[1]), Number(t[2]));
  for (const p of basis.personen) {
    for (let i = 1; i <= n; i++) {
      const d = `${ym}-${String(i).padStart(2, "0")}`;
      if (!imDienst(p, d)) continue;
      const pt = personTag(basis, p, d);
      out[`${p.id}|${d}`] = typeof pt.dienstId === "string" && pt.dienstId ? pt.dienstId : "-";
    }
  }
  return out;
}

/**
 * Inhalts-Hash eines aufgelösten Plans: SHA-256 über die kanonisch sortierten Paare.
 * @param {Record<string, any>} aufgeloest
 */
export function planInhaltHash(aufgeloest) {
  const paare = Object.keys(istObjekt(aufgeloest) ? aufgeloest : {}).sort()
    .map((k) => [k, typeof aufgeloest[k] === "string" ? aufgeloest[k] : null]);
  return `sha256:${sha256Hex(JSON.stringify(paare))}`;
}

/**
 * Entwurf-Hash eines Monats: SHA-256 über die kanonisch sortierten Entwurfszellen des Monats (Schlüssel, wert, basis, wahlweise einheit).
 * Herkunft, Zeit und Urheber zählen nicht — sie ändern nicht, was veröffentlicht würde. Ohne Zellen: Hash der leeren Liste.
 * @param {any} m
 * @param {string} ym
 */
export function entwurfZellenHash(m, ym) {
  const zellen = istObjekt(m) && istObjekt(m.entwurfAbweichungen) ? m.entwurfAbweichungen : {};
  const wert = (x) => (typeof x === "string" ? x : null);
  const paare = typeof ym === "string" && MONAT.test(ym)
    ? Object.keys(zellen).filter((k) => (String(k).split("|")[1] || "").startsWith(`${ym}-`)).sort()
      .map((k) => [k, istObjekt(zellen[k]) ? wert(zellen[k].wert) : null, istObjekt(zellen[k]) ? wert(zellen[k].basis) : null,
        /* Die Tageszuordnung wird mit veröffentlicht und gehört deshalb zum Hash — nur, wenn die Zelle eine trägt (alle übrigen Hashes bleiben gleich). */
        ...(istObjekt(zellen[k]) && typeof zellen[k].einheit === "string" ? [zellen[k].einheit] : [])])
    : [];
  return `sha256:${sha256Hex(JSON.stringify(paare))}`;
}

/**
 * Veröffentlicht ⊕ Entwurf: ein neuer Betrieb, dessen `abweichungen` die Entwurfszellen des Monats tragen
 * (wert null → Abweichung entfernt, die Schichtfolge greift); trägt eine Zelle eine Tageszuordnung (`einheit`), steht sie in `einsatzbereiche`. Andere Monate bleiben unberührt; die Eingabe bleibt unverändert.
 * @param {any} m
 * @param {string} ym
 */
export function entwurfUeberlagert(m, ym) {
  const abw = { ...(istObjekt(m) && istObjekt(m.abweichungen) ? m.abweichungen : {}) };
  const zellen = istObjekt(m) && istObjekt(m.entwurfAbweichungen) ? m.entwurfAbweichungen : {};
  /** @type {Record<string, any> | null} Tageszuordnungen der Zellen (`einheit`) auf einer Kopie von `einsatzbereiche`; ohne solche Zelle bleibt das Feld unberührt */
  let zuordnung = null;
  if (typeof ym === "string" && MONAT.test(ym)) {
    const dienste = dienstartenVon(m);
    const einheiten = new Set((istObjekt(m) && Array.isArray(m.einheiten) ? m.einheiten : []).filter((e) => istObjekt(e) && e.pool !== true).map((e) => String(e.id)));
    for (const [k, z] of Object.entries(zellen)) {
      const tag = String(k).split("|")[1] || "";
      if (!tag.startsWith(`${ym}-`) || !istObjekt(z)) continue;
      if (z.wert === null) delete abw[k];
      else if (typeof z.wert === "string" && (z.wert === "-" || dienste.has(z.wert))) abw[k] = z.wert;
      if (typeof z.einheit === "string" && typeof z.wert === "string" && z.wert !== "-" && dienste.has(z.wert) && einheiten.has(z.einheit)) {
        zuordnung ||= { ...(istObjekt(m.einsatzbereiche) ? m.einsatzbereiche : {}) };
        Object.defineProperty(zuordnung, k, { value: z.einheit, enumerable: true, writable: true, configurable: true });
      }
    }
  }
  return { ...(istObjekt(m) ? m : {}), abweichungen: abw, ...(zuordnung ? { einsatzbereiche: zuordnung } : {}) };
}

/**
 * Differenz zweier aufgelöster Pläne: nur Person, Tag, vorher, nachher (null = nicht im Plan). Keine Gründe, keine Herkunft.
 * Werte, die keine Zeichenkette sind, gelten als null. Sortiert nach Person, dann Tag.
 * @param {Record<string, any>} vorher
 * @param {Record<string, any>} nachher
 * @param {{ nachTag?: string }} [o] nur Tage nach diesem Tag
 */
export function planDifferenz(vorher, nachher, { nachTag } = {}) {
  const a = istObjekt(vorher) ? vorher : {}, b = istObjekt(nachher) ? nachher : {};
  const wert = (o, k) => (typeof o[k] === "string" ? o[k] : null);
  const out = [];
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const [person, tag] = String(k).split("|");
    if (!person || !gueltigerTag(tag) || (typeof nachTag === "string" && tag <= nachTag)) continue;
    const v = wert(a, k), n = wert(b, k);
    if (v !== n) out.push({ person, tag, vorher: v, nachher: n });
  }
  return out.sort((x, y) => (x.person < y.person ? -1 : x.person > y.person ? 1 : x.tag < y.tag ? -1 : x.tag > y.tag ? 1 : 0));
}

/**
 * Wiederherstellung (P18-6, Vorlage 2.2): Version, Entwürfe und Entwurfszellen kommen aus dem jetzigen Stand — die
 * veröffentlichte Version läuft nie zurück, und eine Sicherung bringt keinen Entwurf an `plan.publish` vorbei. Für Monate
 * mit Version gilt auch freigaben[ym] wie heute. Ändert das Zurückspielen den veröffentlichten Inhalt eines Monats mit
 * künftigen Tagen, entsteht die Version `wiederherstellung` (ohne Empfänger — keine Mitteilung, MITTEILUNG-E-2), mit der
 * Zahl der geänderten künftigen Einteilungen; freigaben[ym] gespiegelt. Ohne die Felder im jetzigen Stand: unverändert.
 * @param {any} alt jetziger Betrieb @param {any} neu zurückgespielter Betrieb
 * @param {{ am: string, heute: string, sitzung: any }} o
 */
/** P18-6 b (E-1): Hinweis an die Leitung, wenn zurückgespielte Plandaten als Entwurf kamen. */
export const NACHARBEIT_HINWEIS = "Die Wiederherstellung hat sperrende Befunde. Die zurückgespielten künftigen Einteilungen stehen "
  + "als Entwurf im Monat; veröffentlicht bleibt der bisherige Plan. Bitte die Befunde beheben und den Entwurf auf dem "
  + "normalen Weg veröffentlichen.";
/** Review W10 I-r: Befunde, die über heute hinaus wirken. */
export const WEITERWIRKEN_HINWEIS = "Befunde, die über heute hinaus wirken (z. B. Ruhezeit), bitte prüfen.";
/** Review W10 L-36: sperrende Befunde auf dem veröffentlichten Plan (Stammdaten kommen als Notweg zurück). */
export const SOFORT_HINWEIS = "Sperrende Befunde auf dem veröffentlichten Plan — wirkt sofort, bitte über den Sofortweg auflösen";
const ORTE_HOECHSTENS = 50;
const datumText = (t) => `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}`;
/** Schlüssel des nicht aufzählbaren Prüfergebnisses am Ergebnis von versionNachWiederherstellung. */
export const PRUEFUNG = Symbol("wiederherstellungPruefung");
/**
 * @param {any} alt @param {any} neu
 * @param {{ am: string, heute: string, sitzung: any, befunde?: ({ sperrend: number, warnend: number, orte?: any[] }|null) }} o
 */
export function versionNachWiederherstellung(alt, neu, { am, heute, sitzung, befunde = null }) {
  if (!istObjekt(neu)) return neu;
  /* P18-6 b / Koordinator E-1: Mit sperrenden Befunden der (vorher, budgetiert gerechneten) Prüfung kommen die künftigen
     Plandaten eines Monats im Entwurfsmodell als Entwurf zurück; veröffentlicht bleibt der heutige Plan. */
  const mitBefunden = istObjekt(befunde) && ganz(befunde.sperrend, 0) && ganz(befunde.warnend, 0)
    ? { sperrend: befunde.sperrend, warnend: befunde.warnend } : null;
  const alsEntwurf = !!mitBefunden && mitBefunden.sperrend > 0;
  /* L-36: Orte sperrender Befunde (Person, Tag) aus der Prüfung der Route — nur gültige, höchstens ORTE_HOECHSTENS. */
  const orte = (istObjekt(befunde) && Array.isArray(befunde.orte) ? befunde.orte : [])
    .filter((o) => istObjekt(o) && typeof o.person === "string" && KENNUNG.test(o.person) && typeof o.tag === "string" && gueltigerTag(o.tag))
    .slice(0, ORTE_HOECHSTENS);
  /** @type {Set<string>} */
  const zurueckgehalten = new Set();
  let heuteGepinnt = 0;
  /** @type {string[]} */
  const ersetzt = [];
  const out = { ...neu };
  for (const f of ["veroeffentlichung", "entwuerfe", "entwurfAbweichungen"]) {
    if (istObjekt(alt) && hat(alt, f)) out[f] = alt[f]; else delete out[f];
  }
  if (!istObjekt(out.veroeffentlichung)) return out;
  const altF = istObjekt(alt.freigaben) ? alt.freigaben : {};
  const freigaben = { ...(istObjekt(out.freigaben) ? out.freigaben : {}) };
  const veroeffentlichung = { ...out.veroeffentlichung };
  const entwurfZellen = { ...(istObjekt(out.entwurfAbweichungen) ? out.entwurfAbweichungen : {}) };
  const entwuerfe = { ...(istObjekt(out.entwuerfe) ? out.entwuerfe : {}) };
  let abweichungen = istObjekt(out.abweichungen) ? { ...out.abweichungen } : {};
  const altAbw = istObjekt(alt.abweichungen) ? alt.abweichungen : {};
  const dienste = new Set((Array.isArray(out.dienstarten) ? out.dienstarten : []).map((d) => istObjekt(d) && d.id).filter(Boolean));
  let zuEntwurf = 0;
  const von = istObjekt(sitzung) && typeof sitzung.person === "string" && KENNUNG.test(sitzung.person) ? sitzung.person : null;
  const rolle = istObjekt(sitzung) && typeof sitzung.rolle === "string" && ROLLE.test(sitzung.rolle) ? sitzung.rolle : null;
  for (const [ym, v] of Object.entries(veroeffentlichung)) {
    if (!MONAT.test(ym) || !istObjekt(v) || !ganz(v.version, 1)) continue;
    if (hat(altF, ym)) freigaben[ym] = altF[ym]; else delete freigaben[ym];
    const [j, mo] = ym.split("-").map(Number);
    /* Review W10 M-16: ist heute der Monatsletzte, zählt der Monat noch (heute wird gepinnt, sonst neue Version). */
    if (`${ym}-${String(tageImMonat(j, mo)).padStart(2, "0")}` < heute) continue;
    const vorher = aufgeloesterMonat(alt, ym);
    let nachher = aufgeloesterMonat({ ...out, abweichungen }, ym);
    if (planInhaltHash(vorher) === planInhaltHash(nachher)) continue;
    let neueZellen = 0;
    if (alsEntwurf) {
      /* Künftige Tage: zurück auf den veröffentlichten Stand, der zurückgespielte Wert als Entwurfszelle. */
      /** @type {Record<string, string>} */
      const zurueck = {};
      for (const k of Object.keys({ ...vorher, ...nachher })) {
        const tag = k.split("|")[1] || "";
        /* L-35: auch heute bleibt veröffentlicht (Änderungen am heutigen Tag nur über den Sofortweg). */
        if (tag < heute || vorher[k] === nachher[k]) continue;
        zurueck[k] = nachher[k];
        if (hat(altAbw, k)) abweichungen[k] = altAbw[k]; else delete abweichungen[k];
      }
      nachher = aufgeloesterMonat({ ...out, abweichungen }, ym);
      for (const [k, wert] of Object.entries(zurueck)) {
        /* Ändern geänderte Stammdaten den Tag trotzdem, hält eine Abweichung den veröffentlichten Wert fest. */
        if (nachher[k] !== vorher[k] && typeof vorher[k] === "string") abweichungen[k] = vorher[k];
        zurueckgehalten.add(k);
        if ((k.split("|")[1] || "") === heute) { heuteGepinnt++; continue; }
        if (typeof wert !== "string" || !(wert === "-" || dienste.has(wert)) || !hat(vorher, k)) continue;
        entwurfZellen[k] = { wert, basis: vorher[k], herkunft: "wiederherstellung", am, von };
        neueZellen++;
      }
      nachher = aufgeloesterMonat({ ...out, abweichungen }, ym);
    }
    let basisVersion = v.version;
    if (planInhaltHash(vorher) !== planInhaltHash(nachher)) {
      const version = v.version + 1, inhalt = planInhaltHash(nachher);
      const geaendert = planDifferenz(vorher, nachher, { nachTag: heute }).length;
      const eintrag = { version, art: "wiederherstellung", am, von, inhalt, geaendert, ...(mitBefunden ? { befunde: { ...mitBefunden } } : {}) };
      const verlauf = verlaufBegrenzen([...(Array.isArray(v.verlauf) ? v.verlauf : []), eintrag]);
      veroeffentlichung[ym] = { version, inhalt, am, von, rolle, art: "wiederherstellung", dienstzeiten: dienstzeitenFuerVersion(out, v), verlauf };
      freigaben[ym] = { stand: version, zeit: am, durch: null };
      basisVersion = version;
    }
    if (neueZellen > 0) {
      zuEntwurf += neueZellen;
      /* Info (Review W10): eine laufende Vorlage „zur Prüfung“ geht nicht still verloren — der Hinweis nennt sie. */
      const vorige = entwuerfe[ym];
      if (istObjekt(vorige) && (vorige.status === "zur-pruefung" || istObjekt(vorige.zurPruefung))) ersetzt.push(ym);
      entwuerfe[ym] = { status: "offen", basisVersion, entwurf: null, geaendertAm: am, zurPruefung: null };
    }
  }
  /** @type {any} */
  const erg = { ...out, abweichungen, veroeffentlichung, freigaben };
  if (hat(out, "entwurfAbweichungen") || zuEntwurf) erg.entwurfAbweichungen = entwurfZellen;
  if (hat(out, "entwuerfe") || zuEntwurf) erg.entwuerfe = entwuerfe;
  for (const [ym, e] of Object.entries(entwuerfe)) if (istObjekt(e) && e.entwurf === null) entwuerfe[ym] = { ...e, entwurf: entwurfZellenHash(erg, ym) };
  if (!mitBefunden) return erg;
  /* Die Antwort an die Leitung (nicht Teil des Bestands), bei Monaten im Entwurfsmodell immer (L-36). */
  const sofort = mitBefunden.sperrend > 0
    ? orte.filter((o) => o.tag >= heute && !zurueckgehalten.has(`${o.person}|${o.tag}`)).map((o) => ({ person: o.person, tag: o.tag })) : [];
  const personen = new Map((Array.isArray(out.personen) ? out.personen : []).filter(istObjekt).map((p) => [String(p.id), p]));
  const name = (id) => { const p = personen.get(id); return p ? `${p.vorname || ""} ${p.nachname || ""}`.trim() || id : id; };
  const saetze = [];
  if (zuEntwurf) saetze.push(NACHARBEIT_HINWEIS);
  if (heuteGepinnt) saetze.push(`Für heute (${datumText(heute)}) bleibt der veröffentlichte Plan; Änderungen am heutigen Tag bitte über den Sofortweg mit seiner Prüfung.`);
  if (sofort.length) saetze.push(`${SOFORT_HINWEIS}: ${sofort.map((o) => `${name(o.person)} am ${datumText(o.tag)}`).join(", ")}.`);
  for (const ym of ersetzt) saetze.push(`Der Entwurf für ${ym.slice(5)}/${ym.slice(0, 4)} war zur Prüfung vorgelegt; die Vorlage ist durch die Wiederherstellung ersetzt und muss neu vorgelegt werden.`);
  if (mitBefunden.sperrend > 0) saetze.push(WEITERWIRKEN_HINWEIS);
  Object.defineProperty(erg, PRUEFUNG, { value: { ...mitBefunden, entwurf: zuEntwurf, heute: heuteGepinnt, sofort, ersetzt,
    ...(saetze.length ? { hinweis: saetze.join(" ") } : {}) }, enumerable: false });
  return erg;
}
