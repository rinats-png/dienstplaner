import { randomBytes } from "node:crypto";
import { getStore } from "../lib/ablage.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { bestandLesenStreng, bestandKernLesenStreng, bestandSchreiben, unterRaumsperre } from "../lib/bestand.mjs";
import { betreiberPflicht, betreiberFaktorFrisch } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { fremdeKlaerraeume, KLAERRAEUME_MAX } from "../lib/klaerraeume.mjs";
import { qaBetreiberRaum, qaRaumMandanten, raeumeMitMandant, eintragPasstZuRaum, istEinzelRaum } from "../lib/qa-raum.mjs";
import { bremse, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { heuteBerlin } from "../lib/zeiterfassung.mjs";
import {
  AKTUELLE_PREISVERSION,
  FREIMONATE_VARIANTEN,
  PREISVERSION_2027,
  istVersionAb2027,
  RABATT_ABLAUF_HINWEIS_TAGE,
  datumGueltig,
  passenderTarif,
  preisversion,
  preisversionBekannt,
  preisversionImMonat,
  prozentKaskadeCent,
  tarifImMonat,
  tarifVon,
  zuCent,
} from "../lib/preise.mjs";
import { personAktivAm, planerEingabenFuerTarif } from "../lib/planer-zaehlung.mjs";
import { kanonischesPaket, paketBuchbar, paketZustand } from "../lib/paketstand.mjs";
import { CRYSTAL_DRUCK_CSP_STRENG, CRYSTAL_DRUCK_FONT, crystalLogoImg } from "../lib/crystal-druckmarke.mjs";
import { angebotPDF } from "../lib/angebot-pdf.mjs";
import {
  effektiverPreisAufloesen,
  kundenOverrideLesen,
  kundenOverrideSpeichern,
  kundenOverrideValidieren,
  preisCacheAusStoreLaden,
  preisverwaltungSerialisiert,
} from "../lib/preisverwaltung.mjs";

/* ==========================================================================
   GROSSKUNDENVERWALTUNG, PREISLISTE, ANGEBOTSRECHNER, ANGEBOTE & WIEDERVORLAGEN

   Nur für den Betreiber (401 ohne gültige Sitzung, 403 für Nicht-Betreiber,
   Demo, Sicherung, Intelligence-Zugang oder Platzhalter; zweiter Faktor wird
   wie in anderen Betreiberfunktionen durchgesetzt).

   Schwellenwerte (streng größer als; maßgeblich ist `mandantGrenzpruefung` je Preisversion):
     - Ab Preisversion 2027 / BE-02: > 500 aktive Mitarbeitende (Bestandsschutz Corporate bis 550)
       ODER > 15 gezählte Planer (Standorte-Schwelle entfällt).
     - Altverträge (≤ 2026-12-19): > 500 aktive Mitarbeitende ODER > 4 Standorte
       ODER > 15 gezählte Planer.

   Preiskalkulation nutzt ausschließlich server/lib/preise.mjs als gemeinsame
   Basisquelle (inkl. Doppelberechnungsschutz klinik -> pflege). Individuelle
   Großkundenkonditionen/Positionen und Nachlässe pflegt der Betreiber selbst;
   es werden keine fehlenden Zahlen erfunden.

   Wege:
     GET    /api/grosskunden                Übersicht, Grenzhinweise, KPIs, Mandate
     POST   /api/grosskunden/status         Bearbeitungsstatus & Notiz je Mandant
     GET    /api/grosskunden/preisliste     Großkundenpreisliste + Versionsverlauf
     POST   /api/grosskunden/preisliste     Neue Position anlegen
     PUT    /api/grosskunden/preisliste     Bestehende Position aktualisieren
     DELETE /api/grosskunden/preisliste     Position entfernen (Query ?id= oder Body)
     POST   /api/grosskunden/rechner        Unverbindliche Live-Angebotsberechnung
     GET    /api/grosskunden/angebote       Liste der Angebote (optional ?id=)
     POST   /api/grosskunden/angebote       Neues Angebot (Status: entwurf) anlegen
     PUT    /api/grosskunden/angebote       Entwurf bearbeiten oder Statusübergang
     GET    /api/grosskunden/angebote/druck Sichere, HTML-escaped Druckvorschau
     GET    /api/grosskunden/wiedervorlagen Aufgaben inkl. Überfällig-Erkennung
     POST   /api/grosskunden/wiedervorlagen Neue Wiedervorlage anlegen
     PUT    /api/grosskunden/wiedervorlagen Wiedervorlage bearbeiten / erledigen
     DELETE /api/grosskunden/wiedervorlagen Wiedervorlage löschen (Query ?id= oder Body)
   ========================================================================== */

export const GROSSKUNDE_MA_SCHWELLE = 500;
export const GROSSKUNDE_STANDORT_SCHWELLE = 4;
export const GROSSKUNDE_PLANER_SCHWELLE = 15;
export const GROSSKUNDE_FRIST_TAGE = 14;
export const GROSSKUNDE_UNTERNEHMENSHINWEIS = "Ihr Betrieb hat eine Großkundengrenze erreicht. Der laufende Betrieb läuft ohne Einschränkung weiter. Die 14-tägige Klärungsfrist beginnt erst mit dem dokumentierten Zugang der schriftlichen Mitteilung.";

export const GROSSKUNDE_STATUS = Object.freeze([
  "neu",
  "in_bearbeitung",
  "angebot_erstellt",
  "abgeschlossen",
]);
const OFFENE_VORGANG_STATUS = new Set(["neu", "in_bearbeitung", "angebot_erstellt"]);
const TAG_MS = 86_400_000;

export const PREISLISTE_KATEGORIEN = Object.freeze([
  "staffel",
  "standort",
  "planer",
  "paket",
  "pauschale",
  "dienstleistung",
  "onboarding",
  "support",
  "addon",
  "intelligence",
  "sonstiges",
]);

export const ANGEBOT_STATUS = Object.freeze([
  "entwurf",
  "gesendet",
  "angenommen",
  "abgelehnt",
  "abgelaufen",
  "archiviert",
]);

export const ANGEBOT_UEBERGAENGE = Object.freeze({
  entwurf: Object.freeze(["gesendet", "abgelaufen", "archiviert"]),
  gesendet: Object.freeze(["angenommen", "abgelehnt", "abgelaufen", "archiviert"]),
  angenommen: Object.freeze(["archiviert"]),
  abgelehnt: Object.freeze(["archiviert"]),
  abgelaufen: Object.freeze(["entwurf", "archiviert"]),
  archiviert: Object.freeze([]),
});

export const WIEDERVORLAGE_PRIORITAETEN = Object.freeze([
  "niedrig",
  "normal",
  "hoch",
]);

const SCHLUESSEL_STATUS = "grosskunden:status";
const SCHLUESSEL_VORGAENGE = "grosskunden:vorgaenge";
/* Legacy-Altpfad (L-P2-02): bleibt ausschließlich für Großkunden-Sonderpositionsvorlagen
   lese-/abwärtskompatibel erhalten. Kanonische Preise & Versionen liegen in `preisverwaltung:versionen` / `preisverwaltung:aktiv`. */
const SCHLUESSEL_PREISLISTE = "grosskunden:preisliste";
const SCHLUESSEL_ANGEBOTE = "grosskunden:angebote";
const SCHLUESSEL_WIEDERVORLAGEN = "grosskunden:wiedervorlagen";
const LOESCHMARKE = "loeschung:";

const STANDARD_UST_PROZENT = 19;
const MAX_LISTEN_LAENGE = 500;
const MAX_VERLAUF_LAENGE = 200;
const MAX_BETRAG = 10_000_000;
const MAX_MENGE = 100_000;
const MAX_PLANER = 10_000;
const MAX_STANDORTE = 5_000;
export const RUMPF_MAX_BYTES = 128 * 1024;
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);

function hatVerbotenenSchluessel(wert) {
  if (!wert || typeof wert !== "object") return false;
  const stapel = [wert];
  while (stapel.length) {
    const x = stapel.pop();
    if (Array.isArray(x)) {
      for (const k of x) if (k && typeof k === "object") stapel.push(k);
    } else {
      for (const k of Object.keys(x)) {
        if (VERBOTENE_SCHLUESSEL.has(k)) return true;
        const v = x[k];
        if (v && typeof v === "object") stapel.push(v);
      }
    }
  }
  return false;
}

export const config = {
  path: [
    "/api/grosskunden",
    "/api/grosskunden/status",
    "/api/grosskunden/preisliste",
    "/api/grosskunden/rechner",
    "/api/grosskunden/angebote",
    "/api/grosskunden/angebote/druck",
    "/api/grosskunden/angebote/pdf",
    "/api/grosskunden/angebote/uebernehmen",
    "/api/grosskunden/wiedervorlagen",
  ],
  rumpfMax: RUMPF_MAX_BYTES,
  lesegrenze: true,
};

const FRISCH_MS = 20 * 60 * 1000;
const frisch = (s) => !!(s && s.seit && Date.now() - s.seit < FRISCH_MS);
const folgemonatErster = (tag) => {
  const j = Number(tag.slice(0, 4));
  const m = Number(tag.slice(5, 7));
  return m === 12 ? `${j + 1}-01-01` : `${j}-${String(m + 1).padStart(2, "0")}-01`;
};

const MAX_PILOT_MONATE = 120;

/**
 * Berechnet das inklusive Ablaufdatum (`JJJJ-MM-TT`) eines Pilotrabatt-Overrides ab Monatserstem `ab`.
 * Nutzt `pilotMonate` aus der Preisversion (fail-closed `null`, falls keine Ganzzahl in `1..120` vorliegt),
 * verkürzt auf `vertragsdauerMonate`, falls kürzer, und überschreibt ein kürzeres gültiges `gueltigBis` nie.
 */
export function pilotOverrideGueltigBis({ ab, pilotMonate, vertragsdauerMonate = null, gueltigBis = null } = {}) {
  if (!datumGueltig(ab) || ab.slice(8, 10) !== "01") return null;
  if (!Number.isInteger(pilotMonate) || pilotMonate < 1 || pilotMonate > MAX_PILOT_MONATE) return null;
  if (vertragsdauerMonate !== null && vertragsdauerMonate !== undefined) {
    if (!Number.isInteger(vertragsdauerMonate) || vertragsdauerMonate < 1 || vertragsdauerMonate > MAX_PILOT_MONATE) return null;
  }
  const effMonate = Number.isInteger(vertragsdauerMonate) && vertragsdauerMonate < pilotMonate
    ? vertragsdauerMonate
    : pilotMonate;
  const j = Number(ab.slice(0, 4));
  const m = Number(ab.slice(5, 7));
  const pilotEnde = new Date(Date.UTC(j, m - 1 + effMonate, 0)).toISOString().slice(0, 10);
  if (!datumGueltig(pilotEnde) || pilotEnde < ab) return null;
  if (gueltigBis !== null && gueltigBis !== undefined && gueltigBis !== "") {
    if (!datumGueltig(gueltigBis) || gueltigBis < ab) return null;
    return gueltigBis < pilotEnde ? gueltigBis : pilotEnde;
  }
  return pilotEnde;
}

const store = () => getStore({ name: "centric", consistency: "strong" });

const runde = (x) => zuCent(x) / 100;

const neueId = (praefix) =>
  `${praefix}_${Date.now().toString(36)}_${randomBytes(4).toString("hex")}`;

const antwort = (daten, status = 200) =>
  new Response(JSON.stringify(daten), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });

const fehler = (status, code, text) => antwort({ fehler: text, code }, status);

const saubererText = (v, max, { erlaubtLeer = true } = {}) => {
  if (v === undefined || v === null) return erlaubtLeer ? "" : null;
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (!erlaubtLeer && !t) return null;
  if (t.length > max) return null;
  return t;
};

/** Escaped jeden dynamischen Text für HTML-Ausgabe (XSS-Schutz). */
export function htmlEscape(wert) {
  return String(wert ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Zählt aktive Personen kanonisch zum Stichtag (ohne Namen zu lesen). */
export function aktivePersonenAnzahl(mandant, heute) {
  if (!mandant || !Array.isArray(mandant.personen)) return 0;
  let anzahl = 0;
  for (const p of mandant.personen) {
    if (personAktivAm(p, heute)) anzahl++;
  }
  return anzahl;
}

/** Zählt eigenständige Standorte eines Mandanten. */
export function standorteAnzahl(mandant) {
  if (!mandant || !Array.isArray(mandant.standorte)) return 0;
  return mandant.standorte.filter((x) => x && typeof x === "object").length;
}

/** Zählt gezählte Planer-Zugänge eines Mandanten kanonisch (inkl. 1. BL frei, 2.+ BL, SUB mit Planungsrecht). */
function aktivePlanerAnzahl(mandant, heute, versionIdOverride = null) {
  if (!mandant || !Array.isArray(mandant.personen)) return 0;
  const monat = typeof heute === "string" && heute.length >= 7 ? heute.slice(0, 7) : "";
  let tarifObj = null;
  try {
    const versionId = versionIdOverride || (monat ? preisversionImMonat(mandant, monat) : AKTUELLE_PREISVERSION);
    const v = preisversion(versionId);
    const tarifId = monat ? tarifImMonat(mandant, monat) : mandant.tarif;
    tarifObj = tarifVon(v, tarifId) || tarifVon(v, "enterprise");
  } catch {
    tarifObj = tarifVon(preisversion(AKTUELLE_PREISVERSION), "enterprise");
  }
  return planerEingabenFuerTarif(mandant, tarifObj, heute).gezaehltePlaner;
}

/**
 * Prüft Schwellenwerte für einen Mandanten (streng größer als):
 * > GROSSKUNDE_MA_SCHWELLE (500) aktive MA ODER > GROSSKUNDE_STANDORT_SCHWELLE (4) Standorte
 * ODER > GROSSKUNDE_PLANER_SCHWELLE (15) gezählte Planer.
 */
export function mandantGrenzpruefung(mandant, heute, opts = {}) {
  const monat = typeof heute === "string" && heute.length >= 7 ? heute.slice(0, 7) : "";
  let versionId = opts && typeof opts.versionId === "string" ? opts.versionId : null;
  if (!versionId) {
    try {
      versionId = mandant && mandant.preisversion && monat
        ? preisversionImMonat(mandant, monat)
        : AKTUELLE_PREISVERSION;
    } catch {
      versionId = AKTUELLE_PREISVERSION;
    }
  }
  const aktiveMa = aktivePersonenAnzahl(mandant, heute);
  const standorte = standorteAnzahl(mandant);
  const planer = aktivePlanerAnzahl(mandant, heute, versionId);
  const ist2027 = istVersionAb2027(versionId);
  if (ist2027) {
    const v = preisversion(versionId);
    const maSchwelle = typeof v.individuellAb.aktiveMitarbeiter === "number"
      ? v.individuellAb.aktiveMitarbeiter - 1
      : GROSSKUNDE_MA_SCHWELLE;
    const planerSchwelle = typeof v.individuellAb.planer === "number"
      ? v.individuellAb.planer - 1
      : null;
    const standortSchwelle = typeof v.individuellAb.standorte === "number"
      ? v.individuellAb.standorte - 1
      : null;
    const laufenderTarif = mandant
      ? (monat && /^\d{4}-(0[1-9]|1[0-2])$/.test(monat) ? tarifImMonat(mandant, monat) : mandant.tarif)
      : undefined;
    const bestandsschutzAktiv = opts.istNeukunde !== true
      && opts.wachstumsschutzAbgelaufen !== true
      && laufenderTarif === "corporate"
      && aktiveMa <= 550;
    const maUeberschritten = aktiveMa > maSchwelle && !bestandsschutzAktiv;
    const standorteUeberschritten = standortSchwelle !== null && standorte > standortSchwelle;
    const planerUeberschritten = planerSchwelle !== null && planer > planerSchwelle;
    /** @type {string[]} */
    const gruende = [];
    if (maUeberschritten) {
      gruende.push(`Mehr als ${maSchwelle} aktive Mitarbeitende (${aktiveMa})`);
    }
    if (standorteUeberschritten) {
      gruende.push(`Mehr als ${standortSchwelle} Standorte (${standorte})`);
    }
    if (planerUeberschritten) {
      gruende.push(`Mehr als ${planerSchwelle} gezählte Planer (${planer})`);
    }
    return {
      aktiveMa,
      standorte,
      planer,
      maUeberschritten,
      standorteUeberschritten,
      planerUeberschritten,
      schwellenUeberschritten: maUeberschritten || standorteUeberschritten || planerUeberschritten,
      gruende,
    };
  }
  const maUeberschritten = aktiveMa > GROSSKUNDE_MA_SCHWELLE;
  const standorteUeberschritten = standorte > GROSSKUNDE_STANDORT_SCHWELLE;
  const planerUeberschritten = planer > GROSSKUNDE_PLANER_SCHWELLE;
  /** @type {string[]} */
  const gruende = [];
  if (maUeberschritten) {
    gruende.push(
      `Mehr als ${GROSSKUNDE_MA_SCHWELLE} aktive Mitarbeitende (${aktiveMa})`
    );
  }
  if (standorteUeberschritten) {
    gruende.push(
      `Mehr als ${GROSSKUNDE_STANDORT_SCHWELLE} Standorte (${standorte})`
    );
  }
  if (planerUeberschritten) {
    gruende.push(
      `Mehr als ${GROSSKUNDE_PLANER_SCHWELLE} gezählte Planer (${planer})`
    );
  }
  return {
    aktiveMa,
    standorte,
    planer,
    maUeberschritten,
    standorteUeberschritten,
    planerUeberschritten,
    schwellenUeberschritten: maUeberschritten || standorteUeberschritten || planerUeberschritten,
    gruende,
  };
}

const mandantSchluessel = (raum, mandantId) => `${String(raum || "")}::${String(mandantId || "")}`;

const ketten = new Map();
function mutexFuer() {
  /* getStore() liefert je Aufruf ein neues Wrapper-Objekt; daher nach Ablage-Wurzel serialisieren. */
  const schluessel = `centric::${process.env.CENTRIC_DATEN || "/data"}`;
  let k = ketten.get(schluessel);
  if (!k) { k = { p: Promise.resolve() }; ketten.set(schluessel, k); }
  return k;
}
function serialisiert(_s, fn) {
  const k = mutexFuer();
  const lauf = k.p.then(fn);
  k.p = lauf.then(() => {}, () => {});
  return lauf;
}

async function jsonLesen(s, schluessel, vorgabe) {
  const wert = await s.get(schluessel, { type: "json" }).catch(() => null);
  return wert && typeof wert === "object" ? wert : vorgabe;
}

function zeitstempel() {
  return new Date().toISOString();
}

function betreiberKennung(sitzung) {
  const k = kennungPerson(sitzung);
  return typeof k === "string" && k ? k : "betreiber";
}

function audit(sitzung, pfad, ausgang, aktion, mandantId = null, zusatzInfo = "") {
  const detail = zusatzInfo ? `grosskunde:${aktion}:${zusatzInfo}` : `grosskunde:${aktion}`;
  return protokoll("schreiben", kennungPerson(sitzung), ausgang, detail, {
    rolle: "betreiber",
    weg: pfad,
    ...(mandantId ? { mandantId: String(mandantId).slice(0, 80) } : {}),
  });
}

function preislisteDatenNormalisieren(roh) {
  const items = Array.isArray(roh && roh.items) ? roh.items : [];
  const versionen = Array.isArray(roh && roh.versionen) ? roh.versionen : [];
  return { items, versionen };
}

function angeboteDatenNormalisieren(roh, jahr) {
  const items = Array.isArray(roh && roh.items) ? roh.items : [];
  const laufendeNr = Number.isInteger(roh && roh.laufendeNr) && roh.laufendeNr >= 0 ? roh.laufendeNr : 0;
  const gespeichertesJahr = Number.isInteger(roh && roh.jahr) ? roh.jahr : jahr;
  return { laufendeNr, jahr: gespeichertesJahr, items };
}

function wiedervorlagenDatenNormalisieren(roh) {
  const items = Array.isArray(roh && roh.items) ? roh.items : [];
  return { items };
}

function vorgaengeDatenNormalisieren(roh) {
  const items = Array.isArray(roh && roh.items)
    ? roh.items.filter((x) => x && typeof x === "object" && !Array.isArray(x))
    : [];
  return { items };
}

/** Addiert ganze Kalendertage UTC-stabil (ohne Sommerzeit-Drift) zu JJJJ-MM-TT. */
export function kalendertageAddieren(datum, tage) {
  if (!datumGueltig(datum) || !Number.isInteger(tage)) return null;
  const j = Number(datum.slice(0, 4));
  const m = Number(datum.slice(5, 7));
  const t = Number(datum.slice(8, 10));
  return new Date(Date.UTC(j, m - 1, t) + tage * TAG_MS).toISOString().slice(0, 10);
}

/**
 * Berechnet die 14-tägige Klärungsfrist ausschließlich ab dokumentiertem `zugangAm`
 * (niemals ab `versandAm` oder Erstellungsdatum). Garantiert Weiterbetrieb ohne Sperrung.
 */
export function vorgangFristBerechnen({ versandAm = null, zugangAm = null, heute = null } = {}) {
  const versand = typeof versandAm === "string" && datumGueltig(versandAm) ? versandAm : null;
  const zugang = typeof zugangAm === "string" && datumGueltig(zugangAm) ? zugangAm : null;
  const fristStart = zugang;
  const fristEnde = fristStart ? kalendertageAddieren(fristStart, GROSSKUNDE_FRIST_TAGE) : null;
  const fristAbgelaufen = Boolean(fristEnde && typeof heute === "string" && datumGueltig(heute) && heute > fristEnde);
  const fristStatus = !fristEnde
    ? (versand ? "wartet_auf_zugang" : "offen_ohne_versand")
    : (fristAbgelaufen ? "abgelaufen" : "laeuft");
  const unternehmensHinweis = !fristEnde
    ? GROSSKUNDE_UNTERNEHMENSHINWEIS
    : fristAbgelaufen
      ? `Die 14-tägige Klärungsfrist (Fristende ${fristEnde}, ab Zugang ${fristStart}) ist abgelaufen. Der Weiterbetrieb läuft ausdrücklich ohne Einschränkung weiter; es erfolgt keine automatische Sperrung oder Buchung.`
      : `Die 14-tägige Klärungsfrist läuft ab Zugang am ${fristStart} bis ${fristEnde}. Der Weiterbetrieb läuft ausdrücklich ohne Einschränkung weiter; es erfolgt keine automatische Sperrung oder Buchung.`;
  return {
    versandAm: versand,
    zugangAm: zugang,
    fristTage: GROSSKUNDE_FRIST_TAGE,
    fristStart,
    fristEnde,
    fristStatus,
    fristAbgelaufen,
    unternehmensHinweis,
    weiterbetriebGarantiert: true,
    betriebsEinschraenkung: false,
    buchungAktiv: false,
  };
}

function vorgangDatumPruefen(wert, feldName) {
  if (wert === undefined) return { ok: true, angegeben: false, wert: undefined };
  if (wert === null || (typeof wert === "string" && wert.trim() === "")) {
    return { ok: true, angegeben: true, wert: null };
  }
  if (typeof wert === "string" && datumGueltig(wert.trim())) {
    return { ok: true, angegeben: true, wert: wert.trim() };
  }
  return { ok: false, fehler: `${feldName} muss ein gültiges Datum (JJJJ-MM-TT) sein.` };
}

function vorgangInListeAbgleichen(items, eingabe) {
  const {
    raum,
    mandantId,
    status,
    notiz,
    gruende,
    kennzahlen,
    versandAm,
    zugangAm,
    heute,
    wer = "system",
    jetzt = zeitstempel(),
  } = eingabe;
  const key = mandantSchluessel(raum, mandantId);
  const offeneIdx = [];
  for (let i = 0; i < items.length; i++) {
    const v = items[i];
    if (v && v.key === key && OFFENE_VORGANG_STATUS.has(v.status)) offeneIdx.push(i);
  }

  let geaendert = false;
  if (offeneIdx.length > 0) {
    const zielIdx = offeneIdx[0];
    const ziel = items[zielIdx];

    const effVersand = versandAm !== undefined ? versandAm : (ziel.versandAm ?? null);
    const effZugang = zugangAm !== undefined ? zugangAm : (ziel.zugangAm ?? null);
    if (effVersand && effZugang && effZugang < effVersand) {
      return { ok: false, code: "ZUGANG_VOR_VERSAND", fehler: "zugangAm darf nicht vor versandAm liegen." };
    }

    /* Falls im Speicher Alt-Dubletten lagen, bleibt strikt 1 offener Vorgang aktiv (Historie bewahrt). */
    for (let k = 1; k < offeneIdx.length; k++) {
      const dupIdx = offeneIdx[k];
      items[dupIdx] = {
        ...items[dupIdx],
        status: "abgeschlossen",
        abschlussGrund: "zusammengefuehrt",
        aktualisiertAm: jetzt,
        aktualisiertVon: wer,
      };
      geaendert = true;
    }

    const zielStatus = status !== undefined ? status : ziel.status;
    const zielNotiz = notiz !== undefined ? notiz : (ziel.notiz || "");
    const zielGruende = Array.isArray(gruende) ? gruende : (Array.isArray(ziel.gruende) ? ziel.gruende : []);
    const zielKennzahlen = kennzahlen && typeof kennzahlen === "object"
      ? kennzahlen
      : (ziel.kennzahlen && typeof ziel.kennzahlen === "object" ? ziel.kennzahlen : null);
    const frist = vorgangFristBerechnen({ versandAm: effVersand, zugangAm: effZugang, heute });

    const aktualisiert = {
      ...ziel,
      status: zielStatus,
      notiz: zielNotiz,
      gruende: zielGruende,
      kennzahlen: zielKennzahlen,
      ...frist,
    };
    const vorherVergleich = JSON.stringify({
      status: ziel.status,
      notiz: ziel.notiz || "",
      gruende: Array.isArray(ziel.gruende) ? ziel.gruende : [],
      kennzahlen: ziel.kennzahlen || null,
      versandAm: ziel.versandAm ?? null,
      zugangAm: ziel.zugangAm ?? null,
      fristTage: ziel.fristTage,
      fristStart: ziel.fristStart ?? null,
      fristEnde: ziel.fristEnde ?? null,
      fristStatus: ziel.fristStatus,
      fristAbgelaufen: Boolean(ziel.fristAbgelaufen),
      unternehmensHinweis: ziel.unternehmensHinweis,
      weiterbetriebGarantiert: ziel.weiterbetriebGarantiert,
      betriebsEinschraenkung: ziel.betriebsEinschraenkung,
      buchungAktiv: ziel.buchungAktiv,
    });
    const nachherVergleich = JSON.stringify({
      status: aktualisiert.status,
      notiz: aktualisiert.notiz,
      gruende: aktualisiert.gruende,
      kennzahlen: aktualisiert.kennzahlen,
      versandAm: aktualisiert.versandAm,
      zugangAm: aktualisiert.zugangAm,
      fristTage: aktualisiert.fristTage,
      fristStart: aktualisiert.fristStart,
      fristEnde: aktualisiert.fristEnde,
      fristStatus: aktualisiert.fristStatus,
      fristAbgelaufen: aktualisiert.fristAbgelaufen,
      unternehmensHinweis: aktualisiert.unternehmensHinweis,
      weiterbetriebGarantiert: aktualisiert.weiterbetriebGarantiert,
      betriebsEinschraenkung: aktualisiert.betriebsEinschraenkung,
      buchungAktiv: aktualisiert.buchungAktiv,
    });
    if (nachherVergleich !== vorherVergleich) {
      aktualisiert.version = (ziel.version || 1) + 1;
      aktualisiert.aktualisiertAm = jetzt;
      aktualisiert.aktualisiertVon = wer;
      items[zielIdx] = aktualisiert;
      geaendert = true;
    }
    return { ok: true, erstellt: false, geaendert, vorgang: items[zielIdx] };
  }

  /* Kein offener Vorgang vorhanden. */
  const effVersand = versandAm !== undefined ? versandAm : null;
  const effZugang = zugangAm !== undefined ? zugangAm : null;
  if (effVersand && effZugang && effZugang < effVersand) {
    return { ok: false, code: "ZUGANG_VOR_VERSAND", fehler: "zugangAm darf nicht vor versandAm liegen." };
  }
  const zielStatus = status && GROSSKUNDE_STATUS.includes(status) ? status : "neu";
  const frist = vorgangFristBerechnen({ versandAm: effVersand, zugangAm: effZugang, heute });
  const vorgang = {
    id: neueId("gkv"),
    key,
    mandantId,
    raum,
    status: zielStatus,
    notiz: notiz !== undefined ? notiz : "",
    gruende: Array.isArray(gruende) ? gruende : [],
    kennzahlen: kennzahlen && typeof kennzahlen === "object" ? kennzahlen : null,
    ...frist,
    version: 1,
    erstelltAm: jetzt,
    aktualisiertAm: jetzt,
    aktualisiertVon: wer,
  };
  items.unshift(vorgang);
  return { ok: true, erstellt: true, geaendert: true, vorgang };
}

/**
 * Sichert unter Mutex strikt höchstens 1 offenen Großkunden-Vorgang je Mandant (idempotent).
 */
export async function grosskundenVorgangSicherstellen(s = store(), eingabe = {}) {
  const mandantId = saubererText(eingabe.mandantId, 120, { erlaubtLeer: false });
  if (!mandantId) return { ok: false, code: "MANDANT_FEHLT", fehler: "Mandanten-ID fehlt." };
  const raum = saubererText(eingabe.raum ?? "haupt", 120, { erlaubtLeer: false });
  if (!raum) return { ok: false, code: "RAUM_FEHLT", fehler: "Raum fehlt." };
  let status;
  if (eingabe.status !== undefined) {
    if (typeof eingabe.status !== "string" || !GROSSKUNDE_STATUS.includes(eingabe.status)) {
      return { ok: false, code: "STATUS_UNGUELTIG", fehler: `Status muss einer von ${GROSSKUNDE_STATUS.join(", ")} sein.` };
    }
    status = eingabe.status;
  }
  let notiz;
  if (eingabe.notiz !== undefined) {
    const geprüftNotiz = saubererText(eingabe.notiz, 1000, { erlaubtLeer: true });
    if (geprüftNotiz === null) return { ok: false, code: "NOTIZ_UNGUELTIG", fehler: "Notiz darf höchstens 1000 Zeichen lang sein." };
    notiz = geprüftNotiz;
  }
  const vPruef = vorgangDatumPruefen(eingabe.versandAm, "versandAm");
  if (!vPruef.ok) return { ok: false, code: "DATUM_UNGUELTIG", fehler: vPruef.fehler };
  const zPruef = vorgangDatumPruefen(eingabe.zugangAm, "zugangAm");
  if (!zPruef.ok) return { ok: false, code: "DATUM_UNGUELTIG", fehler: zPruef.fehler };
  const heute = typeof eingabe.heute === "string" && datumGueltig(eingabe.heute) ? eingabe.heute : heuteBerlin();

  return serialisiert(s, async () => {
    const daten = vorgaengeDatenNormalisieren(await jsonLesen(s, SCHLUESSEL_VORGAENGE, {}));
    const items = [...daten.items];
    const erg = vorgangInListeAbgleichen(items, {
      raum,
      mandantId,
      status,
      notiz,
      gruende: eingabe.gruende,
      kennzahlen: eingabe.kennzahlen,
      versandAm: vPruef.angegeben ? vPruef.wert : undefined,
      zugangAm: zPruef.angegeben ? zPruef.wert : undefined,
      heute,
      wer: typeof eingabe.wer === "string" && eingabe.wer ? eingabe.wer : "system",
      jetzt: eingabe.jetzt || zeitstempel(),
    });
    if (!erg.ok) return erg;
    if (erg.geaendert) {
      await s.setJSON(SCHLUESSEL_VORGAENGE, { items });
    }
    return { ok: true, erstellt: erg.erstellt, vorgang: erg.vorgang };
  });
}

function naechsteAngebotsnummer(daten, jahr) {
  const nr = daten.jahr === jahr ? daten.laufendeNr + 1 : 1;
  return {
    jahr,
    laufendeNr: nr,
    nummer: `ANG-${jahr}-${String(nr).padStart(4, "0")}`,
  };
}

function zahlPruefen(wert, { min = 0, max = MAX_BETRAG, ganzzahl = false } = {}) {
  const n = Number(wert);
  if (!Number.isFinite(n)) return null;
  if (ganzzahl && !Number.isInteger(n)) return null;
  if (n < min || n > max) return null;
  return ganzzahl ? n : runde(n);
}

/** Alle nicht buchbaren (Z1 / in Vorbereitung) Paket-IDs einer Angebotskonfiguration (inkl. Inklusivwahl). */
function geplantePaketeAusKonfig(k) {
  if (!k || typeof k !== "object") return [];
  return [
    ...new Set([
      ...(Array.isArray(k.pakete) ? k.pakete : []),
      ...(Array.isArray(k.geplantePakete) ? k.geplantePakete : []),
      ...(Array.isArray(k.inklusivPakete) ? k.inklusivPakete : []),
      ...(typeof k.inklusivPaket === "string" && k.inklusivPaket.trim() ? [k.inklusivPaket.trim()] : []),
    ].filter((pid) => typeof pid === "string" && !paketBuchbar(pid))),
  ];
}

/** Dedupliziert Alias-Duplikate (z. B. ["pflege", "pflegeeinrichtungen"] → eine ID) für Preisberechnung und
 *  Doppelberechnungsschutz; bei Duplikaten gewinnt die in `v.paketAliase` genannte 2027-Ziel-ID. */
function paketeDeduplizierenFuerVersion(liste, v) {
  if (!Array.isArray(liste)) return [];
  const nachGruppe = new Map();
  for (const pid of liste) {
    if (typeof pid !== "string") continue;
    const gruppe = kanonischesPaket(pid);
    if (!nachGruppe.has(gruppe)) {
      nachGruppe.set(gruppe, pid);
    } else {
      const aliasZiel = v && v.paketAliase && Object.hasOwn(v.paketAliase, gruppe) ? v.paketAliase[gruppe] : null;
      if (aliasZiel && pid === aliasZiel && v.pakete && Object.hasOwn(v.pakete, aliasZiel)) {
        nachGruppe.set(gruppe, pid);
      }
    }
  }
  return [...nachGruppe.values()];
}

/**
 * Validiert und normiert eine Konfiguration für den Angebotsrechner und
 * speicherbare Angebote.
 */
function konfigurationPruefen(eingabe, preislisteItems = []) {
  if (!eingabe || typeof eingabe !== "object" || Array.isArray(eingabe)) {
    return { ok: false, fehler: "Die Angebotskonfiguration fehlt oder ist ungültig." };
  }
  const versionId =
    eingabe.preisversion !== undefined && eingabe.preisversion !== null && eingabe.preisversion !== ""
      ? String(eingabe.preisversion)
      : AKTUELLE_PREISVERSION;
  if (!preisversionBekannt(versionId)) {
    return { ok: false, fehler: `Unbekannte Preisversion: ${versionId}.` };
  }
  const v = preisversion(versionId);
  const tarif = typeof eingabe.tarif === "string" ? eingabe.tarif : "";
  if (!v.tarife.some((t) => t.id === tarif)) {
    return { ok: false, fehler: `Unbekannter Tarif für Version ${versionId}.` };
  }
  const planer = zahlPruefen(eingabe.planer ?? 1, { min: 0, max: MAX_PLANER, ganzzahl: true });
  if (planer === null) {
    return { ok: false, fehler: `Planer-Anzahl muss eine ganze Zahl zwischen 0 und ${MAX_PLANER} sein.` };
  }
  const betriebsleiter = zahlPruefen(eingabe.betriebsleiter ?? 0, { min: 0, max: MAX_PLANER, ganzzahl: true });
  if (betriebsleiter === null) {
    return { ok: false, fehler: `Betriebsleiter-Anzahl muss eine ganze Zahl zwischen 0 und ${MAX_PLANER} sein.` };
  }
  const standorteRoh = Array.isArray(eingabe.standortPersonen) ? eingabe.standortPersonen : [];
  if (standorteRoh.length > MAX_STANDORTE) {
    return { ok: false, fehler: `Maximal ${MAX_STANDORTE} Standorte erlaubt.` };
  }
  /** @type {number[]} */
  const standortPersonen = [];
  for (const sp of standorteRoh) {
    const n = zahlPruefen(sp, { min: 0, max: 100_000, ganzzahl: true });
    if (n === null) {
      return { ok: false, fehler: "Jede Standortgröße muss eine ganze Zahl ≥ 0 sein." };
    }
    standortPersonen.push(n);
  }

  const paketeRoh = Array.isArray(eingabe.pakete) ? eingabe.pakete : [];
  /** @type {string[]} */
  const paketeGeprueft = [];
  for (const p of paketeRoh) {
    if (typeof p !== "string" || !Object.hasOwn(v.pakete, p)) {
      return { ok: false, fehler: `Unbekanntes Branchenpaket: ${String(p)}.` };
    }
    if (!paketeGeprueft.includes(p)) paketeGeprueft.push(p);
  }
  const pakete = paketeDeduplizierenFuerVersion(paketeGeprueft, v);

  let inklusivPaket = null;
  if (eingabe.inklusivPaket !== undefined && eingabe.inklusivPaket !== null && eingabe.inklusivPaket !== "") {
    if (typeof eingabe.inklusivPaket !== "string" || !Object.hasOwn(v.pakete, eingabe.inklusivPaket)) {
      return { ok: false, fehler: "Ungültiges Inklusivpaket." };
    }
    inklusivPaket = eingabe.inklusivPaket;
  }

  const hatInklusivPakete = Array.isArray(eingabe.inklusivPakete);
  /** @type {string[]} */
  const inklusivPaketeGeprueft = [];
  if (hatInklusivPakete) {
    for (const ip of eingabe.inklusivPakete) {
      if (typeof ip !== "string" || !Object.hasOwn(v.pakete, ip)) {
        return { ok: false, fehler: "Ungültiges Inklusivpaket in Auswahl." };
      }
      if (!inklusivPaketeGeprueft.includes(ip)) inklusivPaketeGeprueft.push(ip);
    }
  }
  const inklusivPakete = paketeDeduplizierenFuerVersion(inklusivPaketeGeprueft, v);
  const geplantePakete = geplantePaketeAusKonfig({ pakete, inklusivPaket, inklusivPakete });

  let intelligence = null;
  if (eingabe.intelligence !== undefined && eingabe.intelligence !== null && eingabe.intelligence !== "") {
    if (typeof eingabe.intelligence !== "string" || !v.intelligence.some((x) => x.id === eingabe.intelligence)) {
      return { ok: false, fehler: "Unbekannter Intelligence-Tarif." };
    }
    intelligence = eingabe.intelligence;
  }

  const creditPakete = zahlPruefen(eingabe.creditPakete ?? 0, { min: 0, max: 1000, ganzzahl: true });
  if (creditPakete === null) {
    return { ok: false, fehler: "Anzahl der Credit-Zusatzpakete ist ungültig." };
  }
  if (creditPakete > 0 && !intelligence) {
    return { ok: false, fehler: "Zusatzcredits sind nur mit einem Intelligence-Tarif buchbar." };
  }

  const zahlweise = eingabe.zahlweise === "jahr" ? "jahr" : "monat";
  const individuellerRabattProzent = zahlPruefen(eingabe.individuellerRabattProzent ?? 0, {
    min: 0,
    max: 100,
    ganzzahl: false,
  });
  if (individuellerRabattProzent === null) {
    return { ok: false, fehler: "Individueller Rabatt muss zwischen 0 % und 100 % liegen." };
  }

  const umsatzsteuerProzent = zahlPruefen(eingabe.umsatzsteuerProzent ?? STANDARD_UST_PROZENT, {
    min: 0,
    max: 30,
    ganzzahl: false,
  });
  if (umsatzsteuerProzent === null) {
    return { ok: false, fehler: "Umsatzsteuersatz muss zwischen 0 % und 30 % liegen." };
  }

  const rabattfaehigGlobal = (raw) => raw.rabattfaehig !== undefined ? Boolean(raw.rabattfaehig) : true;
  const posRoh = Array.isArray(eingabe.positionen) ? eingabe.positionen : [];
  if (posRoh.length > 100) {
    return { ok: false, fehler: "Maximal 100 individuelle Positionen je Angebot erlaubt." };
  }
  const preislisteMap = new Map(preislisteItems.map((it) => [it.id, it]));
  /** @type {Array<{ preislisteId: string|null, bezeichnung: string, einheit: string, menge: number, einzelpreis: number, rabattfaehig: boolean, einmalig: boolean }>} */
  const positionen = [];
  for (const raw of posRoh) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return { ok: false, fehler: "Eine individuelle Position ist ungültig." };
    }
    const preislisteId =
      typeof raw.preislisteId === "string" && raw.preislisteId.trim() ? raw.preislisteId.trim() : null;
    const vorlage = preislisteId ? preislisteMap.get(preislisteId) : null;
    const bezeichnung = saubererText(raw.bezeichnung ?? (vorlage && vorlage.name), 160, { erlaubtLeer: false });
    if (!bezeichnung) {
      return { ok: false, fehler: "Jede individuelle Position benötigt eine Bezeichnung (1–160 Zeichen)." };
    }
    const einheit = saubererText(raw.einheit ?? (vorlage && vorlage.einheit) ?? "Monat", 40, { erlaubtLeer: true }) ?? "Monat";
    const menge = zahlPruefen(raw.menge ?? 1, { min: 0.01, max: MAX_MENGE });
    if (menge === null) {
      return { ok: false, fehler: `Menge für "${bezeichnung}" muss zwischen 0,01 und ${MAX_MENGE} liegen.` };
    }
    const einzelpreis = zahlPruefen(raw.einzelpreis ?? (vorlage && vorlage.preis), { min: 0, max: MAX_BETRAG });
    if (einzelpreis === null) {
      return { ok: false, fehler: `Einzelpreis für "${bezeichnung}" ist ungültig (≥ 0).` };
    }
    const einmalig = raw.einmalig !== undefined
      ? Boolean(raw.einmalig)
      : /einmalig|pauschal|termin|stunde/i.test(einheit);
    positionen.push({ preislisteId, bezeichnung, einheit, menge, einzelpreis, rabattfaehig: rabattfaehigGlobal(raw), einmalig });
  }

  /* § 28 optionale Erweiterungsfelder (100 % abwärtskompatibel für W62). */
  const ansprechpartner = saubererText(eingabe.ansprechpartner ?? "", 160, { erlaubtLeer: true }) ?? "";
  const aktiveMitarbeiter = eingabe.aktiveMitarbeiter !== undefined && eingabe.aktiveMitarbeiter !== null && eingabe.aktiveMitarbeiter !== ""
    ? zahlPruefen(eingabe.aktiveMitarbeiter, { min: 0, max: 1_000_000, ganzzahl: true })
    : null;
  if (eingabe.aktiveMitarbeiter !== undefined && eingabe.aktiveMitarbeiter !== null && eingabe.aktiveMitarbeiter !== "" && aktiveMitarbeiter === null) {
    return { ok: false, fehler: "aktiveMitarbeiter muss eine ganze Zahl >= 0 sein." };
  }
  const addonsRoh = Array.isArray(eingabe.addons) ? eingabe.addons : [];
  const addons = [];
  if (v.addons && typeof v.addons === "object") {
    for (const aid of addonsRoh) {
      if (typeof aid === "string" && Object.hasOwn(v.addons, aid) && !addons.includes(aid)) addons.push(aid);
    }
  }
  let support = null;
  if (eingabe.support !== undefined && eingabe.support !== null && eingabe.support !== "") {
    if (Array.isArray(v.support) && v.support.some((sv) => sv.id === eingabe.support)) {
      support = eingabe.support;
    } else {
      return { ok: false, fehler: `Unbekanntes Supportpaket: ${String(eingabe.support)}.` };
    }
  }
  let einrichtung = null;
  if (eingabe.einrichtung !== undefined && eingabe.einrichtung !== null && eingabe.einrichtung !== "") {
    if (v.einrichtung && typeof v.einrichtung === "object" && Object.hasOwn(v.einrichtung, eingabe.einrichtung)) {
      einrichtung = eingabe.einrichtung;
    } else {
      return { ok: false, fehler: `Unbekanntes Einrichtungspaket: ${String(eingabe.einrichtung)}.` };
    }
  }
  const servicesRoh = Array.isArray(eingabe.services) ? eingabe.services : [];
  const services = [];
    if (Array.isArray(v.services)) {
      for (const sv of servicesRoh) {
        if (!sv || typeof sv !== "object") continue;
        const kat = v.services.find((x) => x.id === sv.id);
        if (!kat) return { ok: false, fehler: `Unbekannte Dienstleistung: ${String(sv.id)}.` };
        const menge = zahlPruefen(sv.menge ?? 1, { min: 0, max: 1000, ganzzahl: true });
        if (menge === null) return { ok: false, fehler: `Ungültige Menge für Dienstleistung ${kat.id}.` };
        if (menge > 0) services.push({ id: kat.id, menge });
      }
    }
  const nbRoh = Array.isArray(eingabe.creditNachbuchungen) ? eingabe.creditNachbuchungen : [];
  const creditNachbuchungen = [];
  if (Array.isArray(v.creditNachbuchungen)) {
    for (const nb of nbRoh) {
      if (!nb || typeof nb !== "object") continue;
      const kat = v.creditNachbuchungen.find((x) => x.id === nb.id);
      if (!kat) return { ok: false, fehler: `Unbekannte KI-Nachbuchung: ${String(nb.id)}.` };
      const menge = zahlPruefen(nb.menge ?? 0, { min: 0, max: 100, ganzzahl: true });
      if (menge === null) return { ok: false, fehler: "Ungültige Menge für KI-Nachbuchung." };
      if (menge > 0) creditNachbuchungen.push({ id: kat.id, menge });
    }
    if (creditNachbuchungen.length > 0 && !intelligence) {
      return { ok: false, fehler: "KI-Nachbuchungen sind nur mit einem Intelligence-Tarif möglich." };
    }
  }
  const individuelleEinheiten = eingabe.individuelleEinheiten !== undefined && eingabe.individuelleEinheiten !== null && eingabe.individuelleEinheiten !== ""
    ? zahlPruefen(eingabe.individuelleEinheiten, { min: 0, max: 10_000_000, ganzzahl: true })
    : null;
  const rabattArt = ["keiner", "jahr", "pilot", "individuell"].includes(eingabe.rabattArt)
    ? eingabe.rabattArt
    : null;
  const zusatzrabattProzent = zahlPruefen(eingabe.zusatzrabattProzent ?? 0, {
    min: 0,
    max: 100,
    ganzzahl: false,
  });
  if (zusatzrabattProzent === null) {
    return { ok: false, fehler: "zusatzrabattProzent muss zwischen 0 % und 100 % liegen." };
  }
  const zusatzrabattGueltigBis = typeof eingabe.zusatzrabattGueltigBis === "string" && eingabe.zusatzrabattGueltigBis.trim()
    ? (datumGueltig(eingabe.zusatzrabattGueltigBis.trim()) ? eingabe.zusatzrabattGueltigBis.trim() : null)
    : null;
  if (typeof eingabe.zusatzrabattGueltigBis === "string" && eingabe.zusatzrabattGueltigBis.trim() && !zusatzrabattGueltigBis) {
    return { ok: false, fehler: "zusatzrabattGueltigBis muss JJJJ-MM-TT sein." };
  }
  if (zusatzrabattProzent > 0 && !zusatzrabattGueltigBis) {
    return { ok: false, fehler: "Ein zusätzlicher Rabatt (zusatzrabattProzent > 0) erfordert ein festes Enddatum (zusatzrabattGueltigBis)." };
  }
  const ablaufHinweisTage = eingabe.ablaufHinweisTage !== undefined && eingabe.ablaufHinweisTage !== null && eingabe.ablaufHinweisTage !== ""
    ? zahlPruefen(eingabe.ablaufHinweisTage, { min: 0, max: 365, ganzzahl: true })
    : (zusatzrabattProzent > 0 ? RABATT_ABLAUF_HINWEIS_TAGE : null);
  if (eingabe.ablaufHinweisTage !== undefined && eingabe.ablaufHinweisTage !== null && eingabe.ablaufHinweisTage !== "" && ablaufHinweisTage === null) {
    return { ok: false, fehler: "ablaufHinweisTage muss eine ganze Zahl zwischen 0 und 365 sein." };
  }
  const freimonate = zahlPruefen(eingabe.freimonate ?? 0, { min: 0, max: 24, ganzzahl: true });
  if (freimonate === null) return { ok: false, fehler: "freimonate muss eine ganze Zahl zwischen 0 und 24 sein." };
  const hatFreimonateVariante = eingabe.freimonateVariante !== undefined && eingabe.freimonateVariante !== null && eingabe.freimonateVariante !== "";
  const freimonateVariante = hatFreimonateVariante
    ? (typeof eingabe.freimonateVariante === "string" ? eingabe.freimonateVariante.trim() : eingabe.freimonateVariante)
    : (freimonate > 0 ? "preisreduzierung" : null);
  if (hatFreimonateVariante && !FREIMONATE_VARIANTEN.includes(freimonateVariante)) {
    return { ok: false, fehler: `freimonateVariante muss eines von ${FREIMONATE_VARIANTEN.join(", ")} sein.` };
  }
  if (Array.isArray(eingabe.freimonateVarianten) && new Set(eingabe.freimonateVarianten).size > 1) {
    return { ok: false, fehler: "Doppelte Vergünstigung ausgeschlossen: Es darf nur eine Freimonat-Variante gewählt werden." };
  }
  if (freimonate > 0 && ((freimonateVariante === "preisreduzierung" && eingabe.laufzeitVerlaengern === true)
    || (freimonateVariante === "laufzeitverlaengerung" && eingabe.preisReduzieren === true))) {
    return { ok: false, fehler: "Doppelte Vergünstigung ausgeschlossen: Preisreduzierung und Laufzeitverlängerung dürfen nicht kombiniert werden." };
  }
  const vertragsdauerMonate = zahlPruefen(eingabe.vertragsdauerMonate ?? 12, { min: 1, max: 60, ganzzahl: true });
  if (vertragsdauerMonate === null) return { ok: false, fehler: "vertragsdauerMonate muss zwischen 1 und 60 liegen." };
  const vertragsbeginn = typeof eingabe.vertragsbeginn === "string" && eingabe.vertragsbeginn.trim()
    ? (datumGueltig(eingabe.vertragsbeginn.trim()) ? eingabe.vertragsbeginn.trim() : null)
    : null;
  if (typeof eingabe.vertragsbeginn === "string" && eingabe.vertragsbeginn.trim() && !vertragsbeginn) {
    return { ok: false, fehler: "vertragsbeginn muss JJJJ-MM-TT sein." };
  }
  const kuendigungsfrist = saubererText(eingabe.kuendigungsfrist ?? "", 120, { erlaubtLeer: true }) ?? "";
  const wachstumsschutzTage = eingabe.wachstumsschutzTage !== undefined && eingabe.wachstumsschutzTage !== null && eingabe.wachstumsschutzTage !== ""
    ? zahlPruefen(eingabe.wachstumsschutzTage, { min: 0, max: 365, ganzzahl: true })
    : (v.wachstumsschutz ? v.wachstumsschutz.tage : null);
  const manuellerFestpreis = eingabe.manuellerFestpreis !== undefined && eingabe.manuellerFestpreis !== null && eingabe.manuellerFestpreis !== ""
    ? zahlPruefen(eingabe.manuellerFestpreis, { min: 0, max: MAX_BETRAG })
    : null;
  if (eingabe.manuellerFestpreis !== undefined && eingabe.manuellerFestpreis !== null && eingabe.manuellerFestpreis !== "" && manuellerFestpreis === null) {
    return { ok: false, fehler: "manuellerFestpreis muss eine Zahl >= 0 sein." };
  }
  let kostendaten = null;
  if (eingabe.kostendaten && typeof eingabe.kostendaten === "object" && !Array.isArray(eingabe.kostendaten)) {
    const bk = zahlPruefen(eingabe.kostendaten.betriebskosten ?? 0, { min: 0, max: MAX_BETRAG });
    const kk = zahlPruefen(eingabe.kostendaten.kiKosten ?? 0, { min: 0, max: MAX_BETRAG });
    const ba = zahlPruefen(eingabe.kostendaten.betreuungsaufwand ?? 0, { min: 0, max: MAX_BETRAG });
    if (bk !== null && kk !== null && ba !== null && (bk > 0 || kk > 0 || ba > 0)) {
      kostendaten = { betriebskosten: bk, kiKosten: kk, betreuungsaufwand: ba };
    }
  }

  const tarifOverrideGrenzen = [
    ["maxMitarbeiterOverride", 1_000_000],
    ["planerInklusiveOverride", MAX_PLANER],
    ["betriebsleiterInklusiveOverride", MAX_PLANER],
    ["standorteInklusiveOverride", MAX_STANDORTE],
  ];
  /** @type {Record<string, number>} */
  const tarifOverrides = {};
  for (const [feld, max] of tarifOverrideGrenzen) {
    const roh = eingabe[feld];
    if (roh === undefined || roh === null || roh === "") continue;
    const wert = zahlPruefen(roh, { min: 0, max, ganzzahl: true });
    if (wert === null) {
      return { ok: false, fehler: `${feld} muss eine ganze Zahl zwischen 0 und ${max} sein.` };
    }
    tarifOverrides[feld] = wert;
  }

  return {
    ok: true,
    konfiguration: {
      preisversion: versionId,
      tarif,
      planer,
      betriebsleiter,
      standortPersonen,
      pakete,
      ...(geplantePakete.length ? { geplantePakete } : {}),
      inklusivPaket,
      ...(hatInklusivPakete ? { inklusivPakete } : {}),
      intelligence,
      creditPakete,
      zahlweise,
      individuellerRabattProzent,
      umsatzsteuerProzent,
      positionen,
      ...(ansprechpartner ? { ansprechpartner } : {}),
      ...(aktiveMitarbeiter !== null ? { aktiveMitarbeiter } : {}),
      ...(addons.length ? { addons } : {}),
      ...(support ? { support } : {}),
      ...(einrichtung ? { einrichtung } : {}),
      ...(services.length ? { services } : {}),
      ...(creditNachbuchungen.length ? { creditNachbuchungen } : {}),
      ...(individuelleEinheiten !== null ? { individuelleEinheiten } : {}),
      ...tarifOverrides,
      ...(rabattArt ? { rabattArt } : {}),
      ...(zusatzrabattProzent > 0 ? { zusatzrabattProzent, zusatzrabattGueltigBis, ablaufHinweisTage: ablaufHinweisTage ?? RABATT_ABLAUF_HINWEIS_TAGE } : {}),
      ...(freimonate > 0 ? { freimonate, freimonateVariante: freimonateVariante || "preisreduzierung" } : {}),
      ...(eingabe.vertragsdauerMonate !== undefined ? { vertragsdauerMonate } : {}),
      ...(vertragsbeginn ? { vertragsbeginn } : {}),
      ...(kuendigungsfrist ? { kuendigungsfrist } : {}),
      ...(wachstumsschutzTage !== null ? { wachstumsschutzTage } : {}),
      ...(manuellerFestpreis !== null ? { manuellerFestpreis } : {}),
      ...(kostendaten ? { kostendaten } : {}),
    },
  };
}

/**
 * Berechnet ein individuelles Angebot über server/lib/preise.mjs (eine gemeinsame Quelle,
 * keine Doppelberechnung klinik -> pflege, nicht kumulierbare Rabatte) plus explizite
 * Großkunden-Sonderpositionen.
 */
export function angebotRechnen(konfiguration, preislisteItems = [], opts = {}) {
  const geprueft = konfigurationPruefen(konfiguration, preislisteItems);
  if (!geprueft.ok) return geprueft;
  const k = geprueft.konfiguration;

  const v = preisversion(k.preisversion);
  const einmaligeAusKatalog = [];
  if (k.einrichtung && v.einrichtung && typeof v.einrichtung === "object") {
    const betrag = v.einrichtung[k.einrichtung];
    if (typeof betrag === "number" && Number.isFinite(betrag)) {
      einmaligeAusKatalog.push({ art: "einrichtung", id: k.einrichtung, text: `Einrichtung (${k.einrichtung})`, betrag });
    }
  }
  if (Array.isArray(k.services) && Array.isArray(v.services)) {
    for (const sv of k.services) {
      const kat = v.services.find((x) => x.id === sv.id);
      if (kat && typeof kat.preis === "number") {
        einmaligeAusKatalog.push({
          art: "services",
          id: kat.id,
          menge: sv.menge,
          text: `${kat.name}${sv.menge > 1 ? ` × ${sv.menge}` : ""}`,
          betrag: zuCent(kat.preis * sv.menge) / 100,
        });
      }
    }
  }
  const effRabattProzent = k.rabattArt === "pilot" && v.rabatte.pilot
    ? Math.max(k.individuellerRabattProzent, v.rabatte.pilot.prozent)
    : (k.rabattArt === "keiner" ? 0 : k.individuellerRabattProzent);
  const effZahlweise = k.rabattArt === "keiner" ? "monat" : (k.rabattArt === "jahr" ? "jahr" : k.zahlweise);

  const extOverride = opts && opts.kundenOverride && typeof opts.kundenOverride === "object" && !Array.isArray(opts.kundenOverride)
    ? opts.kundenOverride
    : null;
  const effOverride = extOverride || typeof k.manuellerFestpreis === "number"
    ? {
        ...(extOverride || {}),
        ...(typeof k.manuellerFestpreis === "number" ? { festpreis: k.manuellerFestpreis } : {}),
      }
    : null;
  const berechnungPakete = paketeDeduplizierenFuerVersion(k.pakete, v);
  const berechnungInklusiv = Array.isArray(k.inklusivPakete)
    ? paketeDeduplizierenFuerVersion(k.inklusivPakete, v)
    : k.inklusivPakete;
  const stichtagEff = opts && typeof opts.stichtag === "string" ? opts.stichtag : heuteBerlin();
  const standard = effektiverPreisAufloesen({
    versionId: k.preisversion,
    kundenOverride: effOverride,
    eingabe: {
      tarif: k.tarif,
      planer: k.planer,
      betriebsleiter: k.betriebsleiter,
      standortPersonen: k.standortPersonen,
      ...(typeof k.aktiveMitarbeiter === "number" ? { aktiveMitarbeiter: k.aktiveMitarbeiter } : {}),
      pakete: berechnungPakete,
      ...(Array.isArray(berechnungInklusiv)
        ? { inklusivPakete: berechnungInklusiv }
        : (k.inklusivPaket ? { inklusivPaket: k.inklusivPaket } : {})),
      ...(Array.isArray(k.addons) && k.addons.length ? { addons: k.addons } : {}),
      ...(k.support ? { support: k.support } : {}),
      intelligence: k.intelligence,
      ...(typeof k.individuelleEinheiten === "number" ? { individuelleEinheiten: k.individuelleEinheiten } : {}),
      creditPakete: k.creditPakete,
      ...(Array.isArray(k.creditNachbuchungen) && k.creditNachbuchungen.length ? { creditNachbuchungen: k.creditNachbuchungen } : {}),
      ...(einmaligeAusKatalog.length ? { einmalig: einmaligeAusKatalog } : {}),
      zahlweise: effZahlweise,
      individuellerRabattProzent: effRabattProzent,
      ...(k.rabattArt === "pilot" && v.rabatte.pilot
        ? { pilotrabatt: { seit: stichtagEff, nummer: 1 } }
        : {}),
      ...(k.zusatzrabattProzent > 0 && k.zusatzrabattGueltigBis
        ? {
            zusatzrabatt: {
              prozent: k.zusatzrabattProzent,
              gueltigBis: k.zusatzrabattGueltigBis,
              ablaufHinweisTage: k.ablaufHinweisTage ?? RABATT_ABLAUF_HINWEIS_TAGE,
            },
          }
        : {}),
      stichtag: stichtagEff,
    },
  });

  const geplantePakete = geplantePaketeAusKonfig({
    pakete: berechnungPakete,
    geplantePakete: k.geplantePakete,
    inklusivPaket: k.inklusivPaket,
    inklusivPakete: berechnungInklusiv,
  });
  const standardPostenMitStatus = standard.posten.map((p) => {
    if (p.art === "paket" && !paketBuchbar(p.id)) {
      const zustand = paketZustand(p.id);
      const zLabel = zustand === 3
        ? "Z3 · unverbindlicher Ausblick, technisch verfügbar, noch nicht buchbar"
        : `Z${zustand} · unverbindlicher Ausblick, in Vorbereitung`;
      return {
        ...p,
        zustand,
        buchbar: false,
        ausblick: true,
        status: p.status ? `${p.status} — ${zLabel}` : zLabel,
      };
    }
    return p;
  });

  const doppelberechnungSchutz = [];
  const gesehenEnthalten = new Set();
  for (const p of standardPostenMitStatus) {
    if (p.art === "paket" && typeof p.status === "string" && p.status.includes("enthalten")) {
      const kanonisch = kanonischesPaket(p.id);
      if (gesehenEnthalten.has(kanonisch)) continue;
      gesehenEnthalten.add(kanonisch);
      const quelle = (v.paketEnthaelt && Object.keys(v.paketEnthaelt).find((g) =>
        berechnungPakete.some((bp) => kanonischesPaket(bp) === kanonischesPaket(g))
        && (v.paketEnthaelt[g] || []).some((u) => kanonischesPaket(u) === kanonisch))) || null;
      const quelleAnzeige = quelle
        ? (berechnungPakete.find((bp) => kanonischesPaket(bp) === kanonischesPaket(quelle)) || quelle)
        : "klinik";
      doppelberechnungSchutz.push({
        paket: p.id,
        enthaltenIn: quelleAnzeige,
        ersparnis: p.preis,
      });
    }
  }

  const sonderPosten = k.positionen.map((pos) => ({
    art: "sonderposition",
    preislisteId: pos.preislisteId,
    text: pos.bezeichnung,
    einheit: pos.einheit,
    menge: pos.menge,
    einzel: pos.einzelpreis,
    rabattfaehig: pos.rabattfaehig,
    einmalig: pos.einmalig === true,
    betrag: zuCent(pos.menge * pos.einzelpreis) / 100,
  }));

  const sonderSummeCent = sonderPosten.reduce((a, p) => a + zuCent(p.betrag), 0);
  const sonderSumme = sonderSummeCent / 100;
  const sonderRabattBasisCent = sonderPosten.filter((p) => p.rabattfaehig && !p.einmalig).reduce((a, p) => a + zuCent(p.betrag), 0);
  const zwischensummeCent = zuCent(standard.zwischensumme) + sonderSummeCent;
  const zwischensumme = zwischensummeCent / 100;

  let rabatt = null;
  if (typeof k.manuellerFestpreis !== "number" && standard.rabatt && standard.rabatt.prozent > 0) {
    const basisCent = zuCent(standard.rabatt.basis) + sonderRabattBasisCent;
    const art = k.rabattArt === "pilot" && v.rabatte.pilot
      && (standard.rabatt.prozent === v.rabatte.pilot.prozent || standard.rabatt.basisProzent === v.rabatte.pilot.prozent)
      ? "pilot"
      : standard.rabatt.art;
    if (standard.rabatt.kaskade === true && standard.rabatt.basisProzent > 0 && standard.rabatt.zusatzrabattProzent > 0) {
      const kaskade = prozentKaskadeCent(basisCent, [standard.rabatt.basisProzent, standard.rabatt.zusatzrabattProzent]);
      const effProzent = basisCent > 0 ? Math.round((kaskade.rabattCent * 10_000) / basisCent) / 100 : 0;
      rabatt = {
        art,
        kaskade: true,
        basisProzent: standard.rabatt.basisProzent,
        zusatzrabattProzent: standard.rabatt.zusatzrabattProzent,
        schritte: kaskade.schritte,
        prozent: effProzent,
        basis: basisCent / 100,
        betrag: kaskade.rabattCent / 100,
        gueltigBis: standard.rabatt.gueltigBis,
        ablaufHinweisTage: standard.rabatt.ablaufHinweisTage,
        automatischeWeiterbuchung: false,
        hinweis: "Zusatzrabatt wird multiplikativ auf den bereits reduzierten Betrag angewendet (keine Addition der Prozentpunkte; keine automatische Weiterbuchung).",
      };
    } else {
      const betragCent = prozentKaskadeCent(basisCent, [standard.rabatt.prozent]).rabattCent;
      rabatt = {
        art,
        prozent: standard.rabatt.prozent,
        basis: basisCent / 100,
        betrag: betragCent / 100,
        ...(standard.rabatt.gueltigBis ? {
          gueltigBis: standard.rabatt.gueltigBis,
          ablaufHinweisTage: standard.rabatt.ablaufHinweisTage,
          automatischeWeiterbuchung: false,
        } : {}),
        hinweis: "Rabatte werden nicht kumuliert — es gilt der höchste Rabattsatz.",
      };
    }
  }

  const einmaligCent = standard.posten.filter((p) => p.einmalig).reduce((a, p) => a + zuCent(p.betrag), 0)
    + sonderPosten.filter((p) => p.einmalig).reduce((a, p) => a + zuCent(p.betrag), 0);
  const einmaligNetto = einmaligCent / 100;

  const rabattBetragCent = rabatt ? zuCent(rabatt.betrag) : 0;
  const gesamtNettoCent = typeof k.manuellerFestpreis === "number"
    ? zuCent(k.manuellerFestpreis) + zuCent(standard.festbetrag) + sonderPosten.filter((p) => p.einmalig || !p.rabattfaehig).reduce((a, p) => a + zuCent(p.betrag), 0)
    : Math.max(0, zwischensummeCent - rabattBetragCent);
  const gesamtNetto = gesamtNettoCent / 100;
  const steuerBetragCent = Math.round((gesamtNettoCent * k.umsatzsteuerProzent) / 100);
  const steuerBetrag = steuerBetragCent / 100;
  const gesamtBruttoCent = gesamtNettoCent + steuerBetragCent;
  const gesamtBrutto = gesamtBruttoCent / 100;

  const mrrCent = Math.max(0, gesamtNettoCent - einmaligCent);
  const mrr = mrrCent / 100;
  const arr = (mrrCent * 12) / 100;
  const freimonate = k.freimonate || 0;
  const freimonateVariante = freimonate > 0 ? (k.freimonateVariante || "preisreduzierung") : null;
  const laufzeit = k.vertragsdauerMonate || 12;
  const bezahlteLaufzeit = freimonateVariante === "laufzeitverlaengerung" ? laufzeit : Math.max(0, laufzeit - freimonate);
  const bezahlteErstesJahr = freimonateVariante === "laufzeitverlaengerung" ? Math.min(12, bezahlteLaufzeit) : Math.max(0, 12 - freimonate);
  const leistungszeitraumMonate = freimonateVariante === "laufzeitverlaengerung" ? laufzeit + freimonate : laufzeit;
  const erstesJahrUmsatzNetto = (mrrCent * bezahlteErstesJahr + einmaligCent) / 100;
  const gesamtvertragswertNetto = (mrrCent * bezahlteLaufzeit + einmaligCent) / 100;
  const jahreswertNetto = (gesamtNettoCent * 12) / 100;
  const jahreswertBrutto = (gesamtBruttoCent * 12) / 100;

  const listenpreisNetto = zwischensumme;
  const gesamtrabattEuro = Math.max(0, (zwischensummeCent - gesamtNettoCent) / 100);
  const gesamtrabattProzent = zwischensummeCent > 0
    ? Math.round((Math.max(0, zwischensummeCent - gesamtNettoCent) / zwischensummeCent) * 10000) / 100
    : 0;
  const empfohlen = passenderTarif(k.preisversion, {
    planer: k.planer,
    betriebsleiter: k.betriebsleiter,
    standortPersonen: k.standortPersonen,
    ...(typeof k.aktiveMitarbeiter === "number" ? { aktiveMitarbeiter: k.aktiveMitarbeiter } : {}),
  });
  let deckungsbeitrag = null;
  if (k.kostendaten) {
    const kostenCent = zuCent(k.kostendaten.betriebskosten) + zuCent(k.kostendaten.kiKosten) + zuCent(k.kostendaten.betreuungsaufwand);
    deckungsbeitrag = {
      ...k.kostendaten,
      gesamtkosten: kostenCent / 100,
      deckungsbeitrag: (mrrCent - kostenCent) / 100,
    };
  }
  const supportInfo = k.support && Array.isArray(v.support) ? v.support.find((sv) => sv.id === k.support) : null;
  const priorityVorbehalt = Boolean(supportInfo && supportInfo.aktiv === false);

  const effKonfig = {
    ...k,
    zahlweise: effZahlweise,
    individuellerRabattProzent: effRabattProzent,
  };

  return {
    ok: true,
    konfiguration: effKonfig,
    berechnung: {
      preisversion: k.preisversion,
      tarif: k.tarif,
      empfohlenerTarif: empfohlen.tarif,
      standardPosten: standardPostenMitStatus,
      sonderPosten,
      doppelberechnungSchutz,
      ...(geplantePakete.length ? {
        geplantePakete,
        geplantePaketeHinweis: `Unverbindlicher Ausblick (${geplantePakete.map((pid) => `${pid}: ${paketZustand(pid) === 3 ? "Z3 · technisch verfügbar" : `Z${paketZustand(pid)} · in Vorbereitung`}`).join(", ")}; noch nicht buchbar). Diese Pakete werden bei der Vertragsübernahme nicht als aktive Pakete freigeschaltet.`,
      } : {}),
      standardZwischensumme: standard.zwischensumme,
      sonderSumme,
      zwischensumme,
      listenpreisNetto,
      rabatt,
      gesamtrabattEuro,
      gesamtrabattProzent,
      festbetrag: standard.festbetrag,
      einmaligNetto,
      mrr,
      arr,
      erstesJahrUmsatzNetto,
      gesamtvertragswertNetto,
      leistungszeitraumMonate,
      ...(freimonateVariante ? { freimonateVariante } : {}),
      vergleichListenpreis: {
        liste: listenpreisNetto,
        angebot: gesamtNetto,
        differenz: (gesamtNettoCent - zwischensummeCent) / 100,
      },
      deckungsbeitrag,
      umsatzsteuerProzent: k.umsatzsteuerProzent,
      steuerBetrag,
      gesamtNetto,
      gesamtBrutto,
      jahreswertNetto,
      jahreswertBrutto,
      individuellesAngebotEmpfohlen: standard.individuellesAngebot,
      ...(priorityVorbehalt ? { prioritySupportVorbehalt: "Priority-Support ist organisatorisch noch nicht aktiviert (Gate geschlossen)." } : {}),
      buchungAktiv: false,
      quelleHinweis: `Grundpreise aus server/lib/preise.mjs (Version ${k.preisversion}); individuelle Großkundenkonditionen werden vom Betreiber gepflegt.`,
    },
  };
}

/** Formatiert EUR-Beträge sicher für die Druckvorschau. */
function eurDruck(betrag) {
  return `${Number(betrag || 0).toLocaleString("de-DE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} €`;
}

/**
 * Erzeugt ein eigenständiges, druckbares HTML-Angebot mit vollständigem XSS-Escape
 * für alle dynamischen Felder.
 */
export function angebotHtmlRendern(angebot) {
  const b = angebot.berechnung || {};
  const k = angebot.konfiguration || {};
  const standardZeilen = (Array.isArray(b.standardPosten) ? b.standardPosten : [])
    .map((p) => {
      const zusatz = p.status && p.status !== "berechnet" ? ` (${p.status})` : p.menge ? ` × ${p.menge}` : "";
      const bezeichnung = p.text || (p.art === "paket" ? `Branchenpaket ${p.id}` : p.art);
      return `<tr>
        <td>${htmlEscape(bezeichnung + zusatz)}</td>
        <td class="num">${htmlEscape(p.menge ?? 1)}</td>
        <td class="num">${htmlEscape(eurDruck(p.betrag))}</td>
      </tr>`;
    })
    .join("");

  const sonderZeilen = (Array.isArray(b.sonderPosten) ? b.sonderPosten : [])
    .map(
      (p) => `<tr>
        <td>${htmlEscape(p.text)}${p.rabattfaehig ? "" : ' <span class="muted">(nicht rabattfähig)</span>'}</td>
        <td class="num">${htmlEscape(`${p.menge} ${p.einheit || ""}`.trim())}</td>
        <td class="num">${htmlEscape(eurDruck(p.betrag))}</td>
      </tr>`
    )
    .join("");

  const doppelHinweis =
    Array.isArray(b.doppelberechnungSchutz) && b.doppelberechnungSchutz.length > 0
      ? `<p class="hinweis">Doppelberechnungsschutz aktiv: ${b.doppelberechnungSchutz
          .map(
            (d) =>
              `${htmlEscape(d.paket)} ist in ${htmlEscape(d.enthaltenIn)} enthalten (${htmlEscape(eurDruck(d.ersparnis))} Ersparnis)`
          )
          .join("; ")}.</p>`
      : "";

  const rabattZeile =
    b.rabatt && b.rabatt.betrag > 0
      ? `<tr>
          <td>Rabatt (${htmlEscape(b.rabatt.art)}, ${htmlEscape(b.rabatt.prozent)} % auf ${htmlEscape(eurDruck(b.rabatt.basis))})</td>
          <td class="num"></td>
          <td class="num">−${htmlEscape(eurDruck(b.rabatt.betrag))}</td>
        </tr>`
      : "";

  const konditionsZeilen = [
    k.ansprechpartner ? `Ansprechpartner: ${k.ansprechpartner}` : null,
    k.vertragsdauerMonate ? `Laufzeit: ${k.vertragsdauerMonate} Monate` : null,
    k.kuendigungsfrist ? `Kündigungsfrist: ${k.kuendigungsfrist}` : null,
    k.freimonate > 0
      ? (k.freimonateVariante === "laufzeitverlaengerung"
          ? `Freimonate: ${k.freimonate} (Laufzeitverlängerung, Leistungszeitraum ${b.leistungszeitraumMonate ?? ((k.vertragsdauerMonate || 12) + k.freimonate)} Monate)`
          : `Freimonate: ${k.freimonate} (Preisreduzierung)`)
      : null,
    typeof k.wachstumsschutzTage === "number" ? `Wachstumsschutz: ${k.wachstumsschutzTage} Tage` : null,
  ].filter(Boolean);
  const konditionsBlock = konditionsZeilen.length
    ? `<p class="hinweis">${konditionsZeilen.map((z) => htmlEscape(z)).join(" · ")}</p>`
    : "";
  const kpiBlock = (typeof b.mrr === "number" || typeof b.einmaligNetto === "number")
    ? `<p class="hinweis">MRR: ${htmlEscape(eurDruck(b.mrr ?? b.gesamtNetto))} · ARR: ${htmlEscape(eurDruck(b.arr ?? b.jahreswertNetto))}${b.einmaligNetto > 0 ? ` · Einmalig netto: ${htmlEscape(eurDruck(b.einmaligNetto))}` : ""}${typeof b.gesamtvertragswertNetto === "number" ? ` · Gesamtvertragswert netto: ${htmlEscape(eurDruck(b.gesamtvertragswertNetto))}` : ""}</p>`
    : "";

  const geplanteIds = geplantePaketeAusKonfig({
    ...k,
    geplantePakete: [
      ...(Array.isArray(b.geplantePakete) ? b.geplantePakete : []),
      ...(Array.isArray(k.geplantePakete) ? k.geplantePakete : []),
    ],
  });
  const geplanteHinweis = geplanteIds.length > 0
    ? (() => {
      const zustaende = [...new Set(geplanteIds.map((pid) => paketZustand(pid)))];
      const titel = zustaende.length === 1 && zustaende[0] === 3
        ? "Z3 · technisch verfügbar, noch nicht buchbar"
        : zustaende.length === 1 && zustaende[0] === 1
          ? "Z1 · in Vorbereitung, noch nicht buchbar"
          : "Z1/Z3 · noch nicht buchbar";
      return `<p class="hinweis">Unverbindlicher Ausblick (${titel}): ${geplanteIds.map((pid) => htmlEscape(pid)).join(", ")}. Diese Pakete werden bei der Vertragsübernahme nicht als aktive Pakete übernommen.</p>`;
    })()
    : "";

  const notizBlock = angebot.notiz
    ? `<section class="box"><h2>Hinweise &amp; Konditionen</h2><p style="white-space:pre-wrap">${htmlEscape(angebot.notiz)}</p></section>`
    : "";

  const verlaufZeilen = (Array.isArray(angebot.verlauf) ? angebot.verlauf : [])
    .map(
      (v) =>
        `<li>v${htmlEscape(v.version)} · ${htmlEscape(String(v.zeit || "").slice(0, 10))} · ${htmlEscape(v.aktion)} (${htmlEscape(v.status)}) — ${htmlEscape(eurDruck(v.gesamtNetto))} netto</li>`
    )
    .join("");

  return `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta http-equiv="Content-Security-Policy" content="${CRYSTAL_DRUCK_CSP_STRENG}" />
  <title>Angebot ${htmlEscape(angebot.nummer)} — ${htmlEscape(angebot.mandantName)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: ${CRYSTAL_DRUCK_FONT}; margin: 0; padding: 32px; color: #302721; background: #fffbf5; line-height: 1.5; }
    .blatt { max-width: 820px; margin: 0 auto; }
    .marke { margin-bottom: 10px; }
    header { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; border-bottom: 2px solid #8f412b; padding-bottom: 18px; margin-bottom: 24px; }
    h1 { font-size: 24px; margin: 0 0 4px; color: #302721; }
    h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .06em; color: #8f412b; margin: 24px 0 10px; }
    .meta { font-size: 13px; color: #625950; text-align: right; }
    .badge { display: inline-block; padding: 3px 10px; border: 1px solid #8f412b; background: #f7dece; color: #8f412b; border-radius: 999px; font-size: 12px; font-weight: 600; margin-top: 6px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td { text-align: left; padding: 9px 10px; border-bottom: 1px solid #e3dbd0; font-size: 13.5px; }
    th { font-size: 12px; text-transform: uppercase; letter-spacing: .04em; color: #625950; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .summe td { font-weight: 700; font-size: 15px; border-top: 2px solid #8f412b; border-bottom: none; color: #302721; }
    .muted { color: #625950; font-size: 12px; }
    .hinweis { font-size: 12.5px; color: #302721; background: #f5f1e9; border-left: 3px solid #8f412b; padding: 10px 14px; border-radius: 6px; margin-top: 12px; }
    .box { margin-top: 20px; padding: 14px 16px; border: 1px solid #d7cdc0; background: #ffffff; border-radius: 8px; }
    ul { margin: 8px 0 0; padding-left: 18px; font-size: 12.5px; color: #625950; }
    footer { margin-top: 32px; padding-top: 12px; border-top: 1px solid #e3dbd0; font-size: 12px; color: #625950; }
    @media print { body { background: #ffffff; padding: 0; } .noprint { display: none; } }
  </style>
</head>
<body>
  <div class="blatt">
    <header>
      <div>
        <div class="marke">${crystalLogoImg(26)}</div>
        <h1>Individuelles Angebot</h1>
        <div><strong>${htmlEscape(angebot.titel)}</strong></div>
        <div class="muted">Mandant: ${htmlEscape(angebot.mandantName)}</div>
        <span class="badge">Status: ${htmlEscape(angebot.status)}</span>
      </div>
      <div class="meta">
        <div><strong>${htmlEscape(angebot.nummer)}</strong> (Version ${htmlEscape(angebot.version)})</div>
        <div>Preisversion: ${htmlEscape(k.preisversion || b.preisversion)}</div>
        <div>Erstellt am: ${htmlEscape(String(angebot.erstelltAm || "").slice(0, 10))}</div>
        <div>Gültig bis: ${htmlEscape(angebot.gueltigBis)}</div>
        <div>Zahlweise: ${htmlEscape(k.zahlweise === "jahr" ? "Jahresvorauszahlung" : "monatlich")}</div>
      </div>
    </header>

    <h2>Leistungsübersicht (monatlich)</h2>
    <table>
      <thead>
        <tr><th>Position</th><th class="num">Menge</th><th class="num">Betrag netto</th></tr>
      </thead>
      <tbody>
        ${standardZeilen}
        ${sonderZeilen}
        <tr>
          <td>Zwischensumme netto</td>
          <td class="num"></td>
          <td class="num">${htmlEscape(eurDruck(b.zwischensumme))}</td>
        </tr>
        ${rabattZeile}
        <tr>
          <td>Umsatzsteuer (${htmlEscape(b.umsatzsteuerProzent ?? STANDARD_UST_PROZENT)} %)</td>
          <td class="num"></td>
          <td class="num">${htmlEscape(eurDruck(b.steuerBetrag))}</td>
        </tr>
        <tr class="summe">
          <td>Monatspreis netto / brutto</td>
          <td class="num">${htmlEscape(eurDruck(b.gesamtNetto))}</td>
          <td class="num">${htmlEscape(eurDruck(b.gesamtBrutto))}</td>
        </tr>
        <tr>
          <td class="muted">Jahreswert (12 Monate, netto / brutto)</td>
          <td class="num muted">${htmlEscape(eurDruck(b.jahreswertNetto))}</td>
          <td class="num muted">${htmlEscape(eurDruck(b.jahreswertBrutto))}</td>
        </tr>
      </tbody>
    </table>

    ${konditionsBlock}
    ${kpiBlock}
    ${doppelHinweis}
    ${geplanteHinweis}
    ${notizBlock}

    ${verlaufZeilen ? `<h2>Versionsverlauf</h2><ul>${verlaufZeilen}</ul>` : ""}

    <footer>
      <div>${htmlEscape(b.quelleHinweis || "")}</div>
      <div>Alle Beträge in Euro. Es werden keine automatischen Buchungen ausgelöst.</div>
    </footer>
  </div>
</body>
</html>`;
}

/**
 * Liest alle Mandate (eigener Raum + fremde Räume aus selbststarts) datensparsam
 * ohne Personennamen oder E-Mails — ausschließlich Kennzahlen & Schwellenstatus.
 */
async function mandantenUebersichtLesen(s, eigenRaum, heute, statusMap, qaRaum = null) {
  /** @type {Array<any>} */
  const alleMandanten = [];
  /** @type {Array<any>} */
  const nichtPruefbar = [];

  const raeume = [{ raum: eigenRaum, fremd: false, listenName: "" }];
  if (!qaRaum) {
    try {
      const fremde = await fremdeKlaerraeume(s, eigenRaum);
      for (const r of fremde.slice(0, KLAERRAEUME_MAX)) {
        raeume.push({ raum: r.raum, fremd: true, listenName: r.name });
      }
      if (fremde.length > KLAERRAEUME_MAX) {
        nichtPruefbar.push({ grund: `Weitere ${fremde.length - KLAERRAEUME_MAX} Räume nicht geprüft.` });
      }
    } catch {
      nichtPruefbar.push({ grund: "Liste eigener Räume (Selbststarts) derzeit nicht lesbar." });
    }
  }

  for (const r of raeume) {
    try {
      if (r.fremd && (await s.get(`${LOESCHMARKE}${r.raum}`, { type: "json" })) != null) continue;
      const gelesen = r.fremd
        ? await bestandKernLesenStreng(s, r.raum)
        : await bestandLesenStreng(s, r.raum);
      const bestand = gelesen && gelesen.bestand && Array.isArray(gelesen.bestand.mandanten)
        ? gelesen.bestand
        : null;
      if (!bestand) continue;

      for (const m of bestand.mandanten) {
        if (!m || typeof m !== "object" || typeof m.id !== "string") continue;
        const grenz = mandantGrenzpruefung(m, heute);
        const key = mandantSchluessel(r.raum, m.id);
        const statusEintrag = statusMap[key] || statusMap[m.id] || null;
        const status = statusEintrag && GROSSKUNDE_STATUS.includes(statusEintrag.status)
          ? statusEintrag.status
          : "neu";
        const name = r.fremd
          ? (r.listenName || m.id)
          : (typeof m.name === "string" && m.name.trim() ? m.name.trim() : m.id);

        alleMandanten.push({
          key,
          id: m.id,
          raum: r.raum,
          fremd: r.fremd,
          name,
          branche: typeof m.branche === "string" ? m.branche : "",
          tarif: typeof m.tarif === "string" ? m.tarif : "basis",
          pakete: Array.isArray(m.pakete) ? m.pakete.filter((x) => typeof x === "string") : [],
          standortPersonen: Array.isArray(m.standorte)
            ? m.standorte.filter((x) => x && typeof x === "object").map((st) => Math.max(0, Number(st.personen) || 0))
            : [],
          ...grenz,
          grosskundeStatus: status,
          notiz: statusEintrag && typeof statusEintrag.notiz === "string" ? statusEintrag.notiz : "",
          aktualisiertAm: statusEintrag ? statusEintrag.aktualisiertAm || null : null,
        });
      }
    } catch {
      nichtPruefbar.push({
        ...(r.fremd ? { raum: r.raum } : { eigen: true }),
        grund: "Raum derzeit nicht lesbar.",
      });
    }
  }

  return { alleMandanten, nichtPruefbar };
}

async function idAusAnfrage(req, rumpf) {
  const url = new URL(req.url);
  const ausQuery = url.searchParams.get("id");
  if (ausQuery && ausQuery.trim()) return ausQuery.trim();
  if (rumpf && typeof rumpf.id === "string" && rumpf.id.trim()) return rumpf.id.trim();
  return null;
}

async function rumpfLesen(req) {
  const cl = Number(req.headers.get("content-length"));
  if (Number.isFinite(cl) && cl > RUMPF_MAX_BYTES) {
    return { fehlerAntwort: fehler(413, "ZU_GROSS", "Die Anfrage ist zu groß.") };
  }
  const roh = await req.text().catch(() => null);
  if (roh === null) return { fehlerAntwort: fehler(400, "RUMPF_UNGUELTIG", "Die Anfrage konnte nicht gelesen werden.") };
  if (Buffer.byteLength(roh, "utf8") > RUMPF_MAX_BYTES) {
    return { fehlerAntwort: fehler(413, "ZU_GROSS", "Die Anfrage ist zu groß.") };
  }
  let r;
  try {
    r = JSON.parse(roh);
  } catch {
    return { fehlerAntwort: fehler(400, "RUMPF_UNGUELTIG", "Die Anfrage enthält kein gültiges JSON-Objekt.") };
  }
  if (zuTief(r)) return { fehlerAntwort: antwort(zuTiefRumpf(), 400) };
  if (!r || typeof r !== "object" || Array.isArray(r)) {
    return { fehlerAntwort: fehler(400, "RUMPF_UNGUELTIG", "Die Anfrage enthält kein gültiges JSON-Objekt.") };
  }
  if (hatVerbotenenSchluessel(r)) {
    return { fehlerAntwort: fehler(400, "SCHLUESSEL_VERBOTEN", "Die Anfrage enthält unzulässige Schlüssel.") };
  }
  return { daten: r };
}

export async function grosskundenBehandeln(req, deps = {}) {
  const url = new URL(req.url);
  const pfad = url.pathname.replace(/\/+$/, "");
  const methode = (req.method || "GET").toUpperCase();

  if (methode !== "GET" && methode !== "POST" && methode !== "PUT" && methode !== "DELETE") {
    return new Response(null, {
      status: 405,
      headers: {
        allow: "GET, POST, PUT, DELETE",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  }
  if (methode !== "GET" && !herkunftErlaubt(req)) {
    return fehler(403, "HERKUNFT", "Diese Anfrage kommt nicht von der Anwendung.");
  }

  try {
    const s = deps.store || store();
    const sitzungLesenFn = typeof deps.sitzungLesenFn === "function" ? deps.sitzungLesenFn : arbeitssitzungLesen;
    const faktorPruefFn = typeof deps.betreiberFaktorFrischFn === "function" ? deps.betreiberFaktorFrischFn : betreiberFaktorFrisch;
    const sitzungErg = await sitzungLesenFn(req, { store: s });
    const sitzung = sitzungErg && sitzungErg.sitzung;
    if (!sitzung) return fehler(401, "NICHT_ANGEMELDET", "Nicht angemeldet.");

    const istBetreiber =
      sitzung.rolle === "betreiber" &&
      sitzung.demo !== true &&
      sitzung.nurSicherung !== true &&
      sitzung.intelligence !== true &&
      sitzung.platzhalter !== true &&
      sitzung.support !== true;
    if (!istBetreiber) return fehler(403, "KEINE_BERECHTIGUNG", "Nur für den Betreiber.");

    if (betreiberPflicht() && sitzung.zweifaktor !== true) {
      await sitzungBeenden(merkmalAus(req));
      return antwort(
        { fehler: "Für Betreiber ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", code: "ZWEITER_FAKTOR", zweifaktor: "neu-anmelden" },
        401
      );
    }

    const betreiberSchreibFaktorPruefen = async (code, aktionHinweis) => {
      const faktor = await faktorPruefFn({ store: s, k: kennungPerson(sitzung), sitzung, code });
      if (faktor && faktor.antwort) return faktor.antwort;
      if (betreiberPflicht() && (!faktor || faktor.aktiv !== true)) {
        return antwort(
          { fehler: `${aktionHinweis} braucht einen eingerichteten zweiten Faktor und einen frischen Code aus der App.`, zweifaktor: "einrichten" },
          403
        );
      }
      return null;
    };

    const b = await bremse(methode === "GET" ? "lesen" : "schreiben", kennungPerson(sitzung));
    if (!b.frei) return zuVielAntwort(b.wartet);

    const heute = heuteBerlin();
    const jahr = Number(heute.slice(0, 4));
    const wer = betreiberKennung(sitzung);
    const qaRaum = qaBetreiberRaum(sitzung);
    const qaMandanten = qaRaum ? await qaRaumMandanten(s, qaRaum) : null;
    const mandantErlaubt = (id) => !qaMandanten || (typeof id === "string" && id !== "" && qaMandanten.has(id));
    const qaEinzelRaumCache = new Map();
    const wiedervorlageErlaubtQa = async (w) => {
      if (!qaRaum) return true;
      if (!w || typeof w !== "object" || !w.mandantId || !mandantErlaubt(w.mandantId)) return false;
      const wr = typeof w.raum === "string" && w.raum.trim() ? w.raum.trim() : null;
      if (wr) return wr === qaRaum;
      const mid = String(w.mandantId);
      if (!qaEinzelRaumCache.has(mid)) {
        const raeume = await raeumeMitMandant(s, mid);
        qaEinzelRaumCache.set(mid, istEinzelRaum(s, raeume, qaRaum));
      }
      return eintragPasstZuRaum(w, qaRaum, mid, qaEinzelRaumCache.get(mid) === true);
    };
    const sichtbareWvFiltern = async (items) => {
      if (!qaRaum) return items;
      const out = [];
      for (const w of items) if (await wiedervorlageErlaubtQa(w)) out.push(w);
      return out;
    };

    /* ---------- 1. Übersicht & Grenzüberschreitungshinweise ---------- */
    if (pfad === "/api/grosskunden") {
      if (methode !== "GET") return new Response(null, { status: 405, headers: { allow: "GET" } });
      const statusMap = await jsonLesen(s, SCHLUESSEL_STATUS, {});
      const preisliste = preislisteDatenNormalisieren(await jsonLesen(s, SCHLUESSEL_PREISLISTE, {}));
      const angebote = angeboteDatenNormalisieren(await jsonLesen(s, SCHLUESSEL_ANGEBOTE, {}), jahr);
      const wiedervorlagen = wiedervorlagenDatenNormalisieren(await jsonLesen(s, SCHLUESSEL_WIEDERVORLAGEN, {}));
      const { alleMandanten, nichtPruefbar } = await mandantenUebersichtLesen(s, sitzung.bestand, heute, statusMap, qaRaum);

      const { vorgangByKey, offeneVorgaenge } = await serialisiert(s, async () => {
        const vgDaten = vorgaengeDatenNormalisieren(await jsonLesen(s, SCHLUESSEL_VORGAENGE, {}));
        const items = [...vgDaten.items];
        const map = new Map();
        let geaendert = false;
        const jetzt = zeitstempel();

        for (const m of alleMandanten) {
          if (!m.schwellenUeberschritten) continue;
          if (m.grosskundeStatus === "abgeschlossen") {
            const letzter = items.find((v) => v && v.key === m.key) || null;
            if (letzter) map.set(m.key, letzter);
            continue;
          }
          const erg = vorgangInListeAbgleichen(items, {
            raum: m.raum,
            mandantId: m.id,
            gruende: m.gruende,
            kennzahlen: { aktiveMa: m.aktiveMa, standorte: m.standorte, planer: m.planer },
            heute,
            wer,
            jetzt,
          });
          if (erg.ok) {
            if (erg.geaendert) geaendert = true;
            if (erg.vorgang) map.set(m.key, erg.vorgang);
          }
        }
        if (geaendert) {
          await s.setJSON(SCHLUESSEL_VORGAENGE, { items });
        }
        const offene = items.filter((v) => v
          && OFFENE_VORGANG_STATUS.has(v.status)
          && (!qaRaum || (v.raum === qaRaum && mandantErlaubt(v.mandantId))));
        return { vorgangByKey: map, offeneVorgaenge: offene };
      });

      const hinweise = alleMandanten
        .filter((m) => m.schwellenUeberschritten)
        .map((m) => {
          const v = vorgangByKey.get(m.key) || null;
          const frist = vorgangFristBerechnen({
            versandAm: v ? v.versandAm : null,
            zugangAm: v ? v.zugangAm : null,
            heute,
          });
          return {
            ...m,
            vorgangId: v ? v.id : null,
            ...frist,
            ...(v ? { vorgang: v } : {}),
          };
        })
        .sort((a, b) => b.aktiveMa - a.aktiveMa || b.standorte - a.standorte);

      const sichtbareAngebote = qaRaum
        ? angebote.items.filter((a) => (!a.mandantRaum || a.mandantRaum === qaRaum) && mandantErlaubt(a.mandantId))
        : angebote.items;
      const sichtbareWiedervorlagen = await sichtbareWvFiltern(wiedervorlagen.items);
      const offeneAngebote = sichtbareAngebote.filter((a) => a.status === "entwurf" || a.status === "gesendet").length;
      const offeneWiedervorlagen = sichtbareWiedervorlagen.filter((w) => !w.erledigt).length;
      const ueberfaelligeWiedervorlagen = sichtbareWiedervorlagen.filter((w) => !w.erledigt && Boolean(w.faelligAm) && w.faelligAm < heute).length;

      const aktVersion = preisversion(AKTUELLE_PREISVERSION);
      const aktIndividuell = aktVersion && aktVersion.individuellAb ? aktVersion.individuellAb : {};
      return antwort({
        heute,
        preisversion: AKTUELLE_PREISVERSION,
        buchungAktiv: false,
        schwellen: istVersionAb2027(AKTUELLE_PREISVERSION)
          ? {
            ma: typeof aktIndividuell.aktiveMitarbeiter === "number"
              ? aktIndividuell.aktiveMitarbeiter - 1
              : GROSSKUNDE_MA_SCHWELLE,
            standorte: typeof aktIndividuell.standorte === "number"
              ? aktIndividuell.standorte - 1
              : null,
            planer: typeof aktIndividuell.planer === "number"
              ? aktIndividuell.planer - 1
              : null,
          }
          : { ma: GROSSKUNDE_MA_SCHWELLE, standorte: GROSSKUNDE_STANDORT_SCHWELLE, planer: GROSSKUNDE_PLANER_SCHWELLE },
        ...(istVersionAb2027(AKTUELLE_PREISVERSION)
          ? { altSchwellen: { ma: GROSSKUNDE_MA_SCHWELLE, standorte: GROSSKUNDE_STANDORT_SCHWELLE, planer: GROSSKUNDE_PLANER_SCHWELLE } }
          : {}),
        kpi: {
          grosskundenHinweise: hinweise.length,
          neueHinweise: hinweise.filter((h) => h.grosskundeStatus === "neu").length,
          preislistePositionen: qaRaum ? 0 : preisliste.items.filter((p) => p.aktiv !== false).length,
          offeneAngebote,
          angenommeneAngebote: sichtbareAngebote.filter((a) => a.status === "angenommen").length,
          offeneWiedervorlagen,
          ueberfaelligeWiedervorlagen,
        },
        hinweise,
        vorgaenge: offeneVorgaenge,
        alleMandanten,
        ...(nichtPruefbar.length ? { nichtPruefbar } : {}),
      });
    }

    /* ---------- 2. Bearbeitungsstatus je Großkunde ---------- */
    if (pfad === "/api/grosskunden/status") {
      if (methode !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
      const { daten, fehlerAntwort } = await rumpfLesen(req);
      if (fehlerAntwort) return fehlerAntwort;

      const mandantId = saubererText(daten.mandantId, 120, { erlaubtLeer: false });
      if (!mandantId) return fehler(422, "MANDANT_FEHLT", "Mandanten-ID fehlt.");
      const raum = saubererText(daten.raum ?? sitzung.bestand, 120, { erlaubtLeer: false }) || sitzung.bestand;
      if (qaRaum && raum !== qaRaum) {
        return fehler(403, "RAUM_GESPERRT", "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.");
      }
      if (qaMandanten && !qaMandanten.has(mandantId)) {
        return fehler(403, "RAUM_GESPERRT", "Kein Zugriff auf einen fremden Mandanten.");
      }
      const status = typeof daten.status === "string" ? daten.status : "";
      if (!GROSSKUNDE_STATUS.includes(status)) {
        return fehler(422, "STATUS_UNGUELTIG", `Status muss einer von ${GROSSKUNDE_STATUS.join(", ")} sein.`);
      }
      const notizAngegeben = daten.notiz !== undefined;
      const notiz = notizAngegeben ? saubererText(daten.notiz ?? "", 1000, { erlaubtLeer: true }) : "";
      if (notiz === null) return fehler(422, "NOTIZ_UNGUELTIG", "Notiz darf höchstens 1000 Zeichen lang sein.");
      const versandPruef = vorgangDatumPruefen(daten.versandAm, "versandAm");
      if (!versandPruef.ok) return fehler(422, "DATUM_UNGUELTIG", versandPruef.fehler);
      const zugangPruef = vorgangDatumPruefen(daten.zugangAm, "zugangAm");
      if (!zugangPruef.ok) return fehler(422, "DATUM_UNGUELTIG", zugangPruef.fehler);

      const faktorFehler = await betreiberSchreibFaktorPruefen(daten.zweifaktor, "Die Statusänderung");
      if (faktorFehler) return faktorFehler;

      return serialisiert(s, async () => {
        const statusMap = { ...(await jsonLesen(s, SCHLUESSEL_STATUS, {})) };
        const vgDaten = vorgaengeDatenNormalisieren(await jsonLesen(s, SCHLUESSEL_VORGAENGE, {}));
        const key = mandantSchluessel(raum, mandantId);
        const bisherStatus = statusMap[key] || null;
        const effNotiz = notizAngegeben ? notiz : (bisherStatus && typeof bisherStatus.notiz === "string" ? bisherStatus.notiz : "");
        const jetzt = zeitstempel();
        const items = [...vgDaten.items];
        const vgErg = vorgangInListeAbgleichen(items, {
          raum,
          mandantId,
          status,
          notiz: notizAngegeben ? notiz : undefined,
          versandAm: versandPruef.angegeben ? versandPruef.wert : undefined,
          zugangAm: zugangPruef.angegeben ? zugangPruef.wert : undefined,
          heute,
          wer,
          jetzt,
        });
        if (!vgErg.ok) return fehler(422, vgErg.code || "VORGANG_UNGUELTIG", vgErg.fehler);

        const eintrag = {
          mandantId,
          raum,
          status,
          notiz: effNotiz,
          aktualisiertAm: jetzt,
          aktualisiertVon: wer,
        };
        statusMap[key] = eintrag;
        await s.setJSON(SCHLUESSEL_STATUS, statusMap);
        if (vgErg.geaendert) {
          await s.setJSON(SCHLUESSEL_VORGAENGE, { items });
        }
        await audit(sitzung, pfad, "ok", "status", mandantId, status);
        return antwort({ ok: true, eintrag: { ...eintrag, key }, vorgang: vgErg.vorgang });
      });
    }

    /* ---------- 3. Großkundenpreisliste CRUD + Versionsverlauf ---------- */
    if (pfad === "/api/grosskunden/preisliste") {
      if (qaRaum) {
        return fehler(403, "QA_RAUM_VERWEIGERT", "Globale Großkundenpreisliste ist für raumgebundene QA-Betreibersitzungen gesperrt.");
      }
      const datenListe = preislisteDatenNormalisieren(await jsonLesen(s, SCHLUESSEL_PREISLISTE, {}));

      if (methode === "GET") {
        return antwort({
          heute,
          preisversion: AKTUELLE_PREISVERSION,
          kategorien: PREISLISTE_KATEGORIEN,
          items: datenListe.items,
          versionen: datenListe.versionen,
          legacyHinweis: "Alt-Vorlagen für Großkunden-Sonderpositionen. Kanonische Preise & Versionen liegen unter /api/preisverwaltung/uebersicht.",
          kanonischerPfad: "/api/preisverwaltung/uebersicht",
          nurSonderpositionen: true,
        });
      }

      if (methode === "DELETE") {
        const rumpf = await req.json().catch(() => ({}));
        const id = await idAusAnfrage(req, rumpf);
        if (!id) return fehler(400, "ID_FEHLT", "ID der Preislistenposition fehlt.");
        const faktorFehler = await betreiberSchreibFaktorPruefen(
          rumpf && typeof rumpf === "object" && !Array.isArray(rumpf) ? rumpf.zweifaktor : undefined,
          "Das Löschen der Preislistenposition"
        );
        if (faktorFehler) return faktorFehler;
        const alt = datenListe.items.find((x) => x.id === id);
        if (!alt) return fehler(404, "NICHT_GEFUNDEN", "Preislistenposition wurde nicht gefunden.");
        const items = datenListe.items.filter((x) => x.id !== id);
        const versionen = [
          {
            id: neueId("plv"),
            itemId: alt.id,
            name: alt.name,
            version: (alt.version || 1) + 1,
            aktion: "geloescht",
            preis: alt.preis,
            gueltigAb: alt.gueltigAb || null,
            gueltigBis: alt.gueltigBis || null,
            zeit: zeitstempel(),
            aenderer: wer,
          },
          ...datenListe.versionen,
        ].slice(0, MAX_VERLAUF_LAENGE);
        await s.setJSON(SCHLUESSEL_PREISLISTE, { items, versionen });
        await audit(sitzung, pfad, "ok", "preisliste-loeschen", null, alt.id);
        return antwort({ ok: true, geloescht: alt.id, items, versionen });
      }

      const { daten, fehlerAntwort } = await rumpfLesen(req);
      if (fehlerAntwort) return fehlerAntwort;

      const name = saubererText(daten.name, 160, { erlaubtLeer: false });
      if (!name) return fehler(422, "NAME_FEHLT", "Bezeichnung ist erforderlich (1–160 Zeichen).");
      const kategorie = typeof daten.kategorie === "string" && PREISLISTE_KATEGORIEN.includes(daten.kategorie)
        ? daten.kategorie
        : null;
      if (!kategorie) {
        return fehler(422, "KATEGORIE_UNGUELTIG", `Kategorie muss eine von ${PREISLISTE_KATEGORIEN.join(", ")} sein.`);
      }
      const einheit = saubererText(daten.einheit ?? "Monat", 40, { erlaubtLeer: false });
      if (!einheit) return fehler(422, "EINHEIT_UNGUELTIG", "Einheit ist ungültig.");
      const preis = zahlPruefen(daten.preis, { min: 0, max: MAX_BETRAG });
      if (preis === null) return fehler(422, "PREIS_UNGUELTIG", "Preis muss eine Zahl ≥ 0 sein.");
      const minMenge = zahlPruefen(daten.minMenge ?? 1, { min: 0, max: MAX_MENGE });
      const maxMenge = daten.maxMenge === null || daten.maxMenge === "" || daten.maxMenge === undefined
        ? null
        : zahlPruefen(daten.maxMenge, { min: 0, max: MAX_MENGE });
      if (minMenge === null || (daten.maxMenge !== null && daten.maxMenge !== "" && daten.maxMenge !== undefined && maxMenge === null)) {
        return fehler(422, "MENGE_UNGUELTIG", "Mengenstaffel ist ungültig.");
      }
      if (maxMenge !== null && maxMenge < minMenge) {
        return fehler(422, "MENGE_BEREICH", "Maximale Menge darf nicht kleiner als minimale Menge sein.");
      }
      const gueltigAb = daten.gueltigAb ? String(daten.gueltigAb).trim() : null;
      const gueltigBis = daten.gueltigBis ? String(daten.gueltigBis).trim() : null;
      if (gueltigAb && !datumGueltig(gueltigAb)) return fehler(422, "DATUM_UNGUELTIG", "Gültig-ab-Datum ist ungültig (JJJJ-MM-TT).");
      if (gueltigBis && !datumGueltig(gueltigBis)) return fehler(422, "DATUM_UNGUELTIG", "Gültig-bis-Datum ist ungültig (JJJJ-MM-TT).");
      if (gueltigAb && gueltigBis && gueltigBis < gueltigAb) {
        return fehler(422, "ZEITRAUM_UNGUELTIG", "Gültig-bis darf nicht vor Gültig-ab liegen.");
      }
      const inklusivBeschreibung = saubererText(daten.inklusivBeschreibung ?? "", 400, { erlaubtLeer: true });
      const notiz = saubererText(daten.notiz ?? "", 1000, { erlaubtLeer: true });
      if (inklusivBeschreibung === null || notiz === null) {
        return fehler(422, "TEXT_ZU_LANG", "Beschreibung oder Notiz überschreitet die zulässige Länge.");
      }
      const aktiv = daten.aktiv !== undefined ? Boolean(daten.aktiv) : true;
      const jetzt = zeitstempel();

      if (methode === "POST") {
        if (datenListe.items.length >= MAX_LISTEN_LAENGE) {
          return fehler(409, "LIMIT_ERREICHT", "Maximale Anzahl von Preislistenpositionen erreicht.");
        }
        const faktorFehler = await betreiberSchreibFaktorPruefen(daten.zweifaktor, "Das Anlegen der Preislistenposition");
        if (faktorFehler) return faktorFehler;
        const eintrag = {
          id: neueId("pl"),
          name,
          kategorie,
          einheit,
          preis,
          minMenge,
          maxMenge,
          inklusivBeschreibung,
          gueltigAb,
          gueltigBis,
          aktiv,
          notiz,
          version: 1,
          erstelltAm: jetzt,
          aktualisiertAm: jetzt,
        };
        const items = [eintrag, ...datenListe.items];
        const versionen = [
          {
            id: neueId("plv"),
            itemId: eintrag.id,
            name: eintrag.name,
            version: 1,
            aktion: "erstellt",
            preis: eintrag.preis,
            gueltigAb,
            gueltigBis,
            zeit: jetzt,
            aenderer: wer,
          },
          ...datenListe.versionen,
        ].slice(0, MAX_VERLAUF_LAENGE);
        await s.setJSON(SCHLUESSEL_PREISLISTE, { items, versionen });
        await audit(sitzung, pfad, "ok", "preisliste-erstellen", null, eintrag.id);
        return antwort({ ok: true, eintrag, items, versionen }, 201);
      }

      /* PUT */
      const id = saubererText(daten.id, 120, { erlaubtLeer: false });
      if (!id) return fehler(400, "ID_FEHLT", "ID der Preislistenposition fehlt.");
      const idx = datenListe.items.findIndex((x) => x.id === id);
      if (idx === -1) return fehler(404, "NICHT_GEFUNDEN", "Preislistenposition wurde nicht gefunden.");
      const faktorFehler = await betreiberSchreibFaktorPruefen(daten.zweifaktor, "Das Aktualisieren der Preislistenposition");
      if (faktorFehler) return faktorFehler;
      const alt = datenListe.items[idx];
      const eintrag = {
        ...alt,
        name,
        kategorie,
        einheit,
        preis,
        minMenge,
        maxMenge,
        inklusivBeschreibung,
        gueltigAb,
        gueltigBis,
        aktiv,
        notiz,
        version: (alt.version || 1) + 1,
        aktualisiertAm: jetzt,
      };
      const items = [...datenListe.items];
      items[idx] = eintrag;
      const versionen = [
        {
          id: neueId("plv"),
          itemId: eintrag.id,
          name: eintrag.name,
          version: eintrag.version,
          aktion: "aktualisiert",
          preis: eintrag.preis,
          gueltigAb,
          gueltigBis,
          zeit: jetzt,
          aenderer: wer,
        },
        ...datenListe.versionen,
      ].slice(0, MAX_VERLAUF_LAENGE);
      await s.setJSON(SCHLUESSEL_PREISLISTE, { items, versionen });
      await audit(sitzung, pfad, "ok", "preisliste-aktualisieren", null, eintrag.id);
      return antwort({ ok: true, eintrag, items, versionen });
    }

    /* ---------- 4. Live-Angebotsrechner (ohne Persistenz, nutzt dynamischen Cache + optionalen Kunden-Override) ---------- */
    if (pfad === "/api/grosskunden/rechner") {
      if (methode !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
      const { daten, fehlerAntwort } = await rumpfLesen(req);
      if (fehlerAntwort) return fehlerAntwort;
      await preisCacheAusStoreLaden(s);
      const preisliste = preislisteDatenNormalisieren(await jsonLesen(s, SCHLUESSEL_PREISLISTE, {}));
      let kundenOverride = null;
      const rechnerMandantId = saubererText(daten.mandantId ?? "", 120, { erlaubtLeer: true });
      const rechnerRaum = saubererText(daten.mandantRaum ?? sitzung.bestand, 120, { erlaubtLeer: false }) || sitzung.bestand;
      if (rechnerMandantId && (!qaRaum || (rechnerRaum === qaRaum && mandantErlaubt(rechnerMandantId)))) {
        try {
          const ovRes = await kundenOverrideLesen(s, { raum: rechnerRaum, mandantId: rechnerMandantId, sitzung });
          if (ovRes.ok && ovRes.vertrag && ovRes.vertrag.aktuell) kundenOverride = ovRes.vertrag.aktuell;
        } catch { /* fail-closed: ohne gültiges Override bleibt Listenpreis */ }
      }
      const erg = angebotRechnen(daten, preisliste.items, { kundenOverride });
      if (!erg.ok) return fehler(422, "RECHNER_UNGUELTIG", erg.fehler);
      return antwort({ ok: true, konfiguration: erg.konfiguration, berechnung: erg.berechnung, hatOverride: Boolean(kundenOverride) });
    }

    /* ---------- 5. Angebote (CRUD + Lebenszyklus) ---------- */
    if (pfad === "/api/grosskunden/angebote") {
      const angeboteDaten = angeboteDatenNormalisieren(await jsonLesen(s, SCHLUESSEL_ANGEBOTE, {}), jahr);

      if (methode === "GET") {
        const id = url.searchParams.get("id");
        if (id) {
          const einzeln = angeboteDaten.items.find((a) => a.id === id);
          if (!einzeln) return fehler(404, "NICHT_GEFUNDEN", "Angebot wurde nicht gefunden.");
          if (qaRaum && ((einzeln.mandantRaum && einzeln.mandantRaum !== qaRaum) || !mandantErlaubt(einzeln.mandantId))) {
            return fehler(403, "RAUM_GESPERRT", "Kein Zugriff auf einen fremden Mandanten.");
          }
          return antwort({ ok: true, angebot: einzeln });
        }
        return antwort({
          heute,
          statusListe: ANGEBOT_STATUS,
          uebergaenge: ANGEBOT_UEBERGAENGE,
          items: qaRaum ? angeboteDaten.items.filter((a) => (!a.mandantRaum || a.mandantRaum === qaRaum) && mandantErlaubt(a.mandantId)) : angeboteDaten.items,
        });
      }

      const { daten, fehlerAntwort } = await rumpfLesen(req);
      if (fehlerAntwort) return fehlerAntwort;

      return serialisiert(s, async () => {
        const angeboteDaten = angeboteDatenNormalisieren(await jsonLesen(s, SCHLUESSEL_ANGEBOTE, {}), jahr);
        const preisliste = preislisteDatenNormalisieren(await jsonLesen(s, SCHLUESSEL_PREISLISTE, {}));

        if (methode === "POST") {
          if (angeboteDaten.items.length >= MAX_LISTEN_LAENGE) {
            return fehler(409, "LIMIT_ERREICHT", "Maximale Anzahl von Angeboten erreicht.");
          }
          const mandantId = saubererText(daten.mandantId, 120, { erlaubtLeer: false });
          const mandantName = saubererText(daten.mandantName ?? mandantId, 160, { erlaubtLeer: false });
          const mandantRaum = saubererText(daten.mandantRaum ?? sitzung.bestand, 120, { erlaubtLeer: true }) ?? sitzung.bestand;
          const titel = saubererText(daten.titel, 180, { erlaubtLeer: false });
          if (!mandantId || !mandantName) return fehler(422, "MANDANT_FEHLT", "Mandant ist erforderlich.");
          if (qaRaum && (mandantRaum !== qaRaum || (qaMandanten && !qaMandanten.has(mandantId)))) {
            return fehler(403, "RAUM_GESPERRT", "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.");
          }
          if (!titel) return fehler(422, "TITEL_FEHLT", "Angebotstitel ist erforderlich (1–180 Zeichen).");
          const gueltigBis = typeof daten.gueltigBis === "string" ? daten.gueltigBis.trim() : "";
          if (!datumGueltig(gueltigBis)) {
            return fehler(422, "DATUM_UNGUELTIG", "Gültig-bis-Datum fehlt oder ist ungültig (JJJJ-MM-TT).");
          }
          const notiz = saubererText(daten.notiz ?? "", 2000, { erlaubtLeer: true });
          if (notiz === null) return fehler(422, "TEXT_ZU_LANG", "Notiz darf höchstens 2000 Zeichen lang sein.");
          const interneNotiz = saubererText(daten.interneNotiz ?? "", 2000, { erlaubtLeer: true });
          if (interneNotiz === null) return fehler(422, "TEXT_ZU_LANG", "Interne Notiz darf höchstens 2000 Zeichen lang sein.");

          const gerechnet = angebotRechnen(daten.konfiguration || daten, preisliste.items);
          if (!gerechnet.ok) return fehler(422, "ANGEBOT_UNGUELTIG", gerechnet.fehler);

          const faktorFehler = await betreiberSchreibFaktorPruefen(daten.zweifaktor, "Das Anlegen des Angebots");
          if (faktorFehler) return faktorFehler;

          const { jahr: nrJahr, laufendeNr, nummer } = naechsteAngebotsnummer(angeboteDaten, jahr);
          const jetzt = zeitstempel();
          const angebot = {
            id: neueId("ang"),
            nummer,
            version: 1,
            mandantId,
            mandantRaum,
            mandantName,
            titel,
            status: "entwurf",
            gueltigBis,
            notiz,
            ...(interneNotiz ? { interneNotiz } : {}),
            konfiguration: gerechnet.konfiguration,
            berechnung: gerechnet.berechnung,
            erstelltAm: jetzt,
            aktualisiertAm: jetzt,
            verlauf: [
              {
                version: 1,
                zeit: jetzt,
                aktion: "erstellt",
                status: "entwurf",
                gesamtNetto: gerechnet.berechnung.gesamtNetto,
                aenderer: wer,
                notiz: "",
              },
            ],
          };

          const items = [angebot, ...angeboteDaten.items];
          await s.setJSON(SCHLUESSEL_ANGEBOTE, { jahr: nrJahr, laufendeNr, items });
          await audit(sitzung, pfad, "ok", "angebot-erstellen", mandantId, nummer);
          return antwort({ ok: true, angebot, items }, 201);
        }

        /* PUT: Statusübergang oder Entwurf aktualisieren */
        const id = saubererText(daten.id, 120, { erlaubtLeer: false });
        if (!id) return fehler(400, "ID_FEHLT", "Angebots-ID fehlt.");
        const idx = angeboteDaten.items.findIndex((a) => a.id === id);
        if (idx === -1) return fehler(404, "NICHT_GEFUNDEN", "Angebot wurde nicht gefunden.");
        const alt = angeboteDaten.items[idx];
        if (qaRaum && ((alt.mandantRaum && alt.mandantRaum !== qaRaum) || !mandantErlaubt(alt.mandantId))) {
          return fehler(403, "RAUM_GESPERRT", "Kein Zugriff auf einen fremden Mandanten.");
        }
        const jetzt = zeitstempel();

        if (daten.aktion === "duplizieren") {
          if (angeboteDaten.items.length >= MAX_LISTEN_LAENGE) {
            return fehler(409, "LIMIT_ERREICHT", "Maximale Anzahl von Angeboten erreicht.");
          }
          const faktorFehler = await betreiberSchreibFaktorPruefen(daten.zweifaktor, "Das Duplizieren des Angebots");
          if (faktorFehler) return faktorFehler;
          const { jahr: nrJahr, laufendeNr, nummer } = naechsteAngebotsnummer(angeboteDaten, jahr);
          const kopie = {
            ...alt,
            id: neueId("ang"),
            nummer,
            version: 1,
            titel: `${alt.titel} (Kopie)`.slice(0, 180),
            status: "entwurf",
            uebernommenAm: null,
            uebernommenAb: null,
            erstelltAm: jetzt,
            aktualisiertAm: jetzt,
            verlauf: [{
              version: 1,
              zeit: jetzt,
              aktion: `dupliziert:${alt.nummer}`,
              status: "entwurf",
              gesamtNetto: alt.berechnung.gesamtNetto,
              aenderer: wer,
              notiz: "",
            }],
          };
          const items = [kopie, ...angeboteDaten.items];
          await s.setJSON(SCHLUESSEL_ANGEBOTE, { jahr: nrJahr, laufendeNr, items });
          await audit(sitzung, pfad, "ok", "angebot-duplizieren", alt.mandantId, nummer);
          return antwort({ ok: true, angebot: kopie, items }, 201);
        }

        if (daten.aktion === "status") {
          const ziel = typeof daten.status === "string" ? daten.status : "";
          if (!ANGEBOT_STATUS.includes(ziel)) {
            return fehler(422, "STATUS_UNGUELTIG", `Unbekannter Angebotsstatus: ${ziel}.`);
          }
          const kommentar = saubererText(daten.notiz ?? "", 500, { erlaubtLeer: true });
          if (kommentar === null) return fehler(422, "TEXT_ZU_LANG", "Kommentar ist zu lang.");
          const faktorFehler = await betreiberSchreibFaktorPruefen(daten.zweifaktor, "Die Angebotsstatus-Änderung");
          if (faktorFehler) return faktorFehler;
          const erlaubt = ANGEBOT_UEBERGAENGE[alt.status] || [];
          if (!erlaubt.includes(ziel)) {
            return fehler(
              409,
              "STATUS_UEBERGANG",
              `Übergang von "${alt.status}" nach "${ziel}" ist nicht zulässig.`
            );
          }
          const neueVersion = (alt.version || 1) + 1;
          const aktualisiert = {
            ...alt,
            status: ziel,
            version: neueVersion,
            aktualisiertAm: jetzt,
            verlauf: [
              {
                version: neueVersion,
                zeit: jetzt,
                aktion: `status:${ziel}`,
                status: ziel,
                gesamtNetto: alt.berechnung.gesamtNetto,
                aenderer: wer,
                notiz: kommentar,
              },
              ...(Array.isArray(alt.verlauf) ? alt.verlauf : []),
            ].slice(0, 50),
          };
          const items = [...angeboteDaten.items];
          items[idx] = aktualisiert;
          await s.setJSON(SCHLUESSEL_ANGEBOTE, { ...angeboteDaten, items });
          await audit(sitzung, pfad, "ok", `angebot-status-${ziel}`, alt.mandantId, alt.nummer);
          return antwort({ ok: true, angebot: aktualisiert, items });
        }

        /* Bearbeiten nur im Status entwurf */
        if (alt.status !== "entwurf") {
          return fehler(
            409,
            "ANGEBOT_GESPERRT",
            `Ein Angebot im Status "${alt.status}" kann nicht mehr bearbeitet werden. Bitte als neuen Entwurf anlegen.`
          );
        }

        const titel = daten.titel !== undefined ? saubererText(daten.titel, 180, { erlaubtLeer: false }) : alt.titel;
        if (!titel) return fehler(422, "TITEL_FEHLT", "Angebotstitel ist ungültig.");
        const gueltigBis = daten.gueltigBis !== undefined ? String(daten.gueltigBis).trim() : alt.gueltigBis;
        if (!datumGueltig(gueltigBis)) return fehler(422, "DATUM_UNGUELTIG", "Gültig-bis-Datum ist ungültig.");
        const notiz = daten.notiz !== undefined ? saubererText(daten.notiz, 2000, { erlaubtLeer: true }) : alt.notiz;
        if (notiz === null) return fehler(422, "TEXT_ZU_LANG", "Notiz ist zu lang.");
        const interneNotiz = daten.interneNotiz !== undefined
          ? saubererText(daten.interneNotiz, 2000, { erlaubtLeer: true })
          : (alt.interneNotiz || "");
        if (interneNotiz === null) return fehler(422, "TEXT_ZU_LANG", "Interne Notiz ist zu lang.");
        const gerechnet = angebotRechnen(daten.konfiguration || alt.konfiguration, preisliste.items);
        if (!gerechnet.ok) return fehler(422, "ANGEBOT_UNGUELTIG", gerechnet.fehler);

        const faktorFehler = await betreiberSchreibFaktorPruefen(daten.zweifaktor, "Das Aktualisieren des Angebots");
        if (faktorFehler) return faktorFehler;

        const neueVersion = (alt.version || 1) + 1;
        const aktualisiert = {
          ...alt,
          titel,
          gueltigBis,
          notiz,
          version: neueVersion,
          konfiguration: gerechnet.konfiguration,
          berechnung: gerechnet.berechnung,
          aktualisiertAm: jetzt,
          verlauf: [
            {
              version: neueVersion,
              zeit: jetzt,
              aktion: "aktualisiert",
              status: alt.status,
              gesamtNetto: gerechnet.berechnung.gesamtNetto,
              aenderer: wer,
              notiz: "",
            },
            ...(Array.isArray(alt.verlauf) ? alt.verlauf : []),
          ].slice(0, 50),
        };
        if (interneNotiz) aktualisiert.interneNotiz = interneNotiz;
        else delete aktualisiert.interneNotiz;
        const items = [...angeboteDaten.items];
        items[idx] = aktualisiert;
        await s.setJSON(SCHLUESSEL_ANGEBOTE, { ...angeboteDaten, items });
        await audit(sitzung, pfad, "ok", "angebot-aktualisieren", alt.mandantId, alt.nummer);
        return antwort({ ok: true, angebot: aktualisiert, items });
      });
    }

    /* ---------- 6. Sichere Druckvorschau (HTML-escaped) ---------- */
    if (pfad === "/api/grosskunden/angebote/druck") {
      if (methode !== "GET") return new Response(null, { status: 405, headers: { allow: "GET" } });
      const id = url.searchParams.get("id");
      if (!id) return fehler(400, "ID_FEHLT", "Angebots-ID fehlt.");
      const angeboteDaten = angeboteDatenNormalisieren(await jsonLesen(s, SCHLUESSEL_ANGEBOTE, {}), jahr);
      const angebot = angeboteDaten.items.find((a) => a.id === id);
      if (!angebot) return fehler(404, "NICHT_GEFUNDEN", "Angebot wurde nicht gefunden.");
      if (qaRaum && ((angebot.mandantRaum && angebot.mandantRaum !== qaRaum) || !mandantErlaubt(angebot.mandantId))) {
        return fehler(403, "RAUM_GESPERRT", "Kein Zugriff auf einen fremden Mandanten.");
      }
      const html = angebotHtmlRendern(angebot);
      const dateiNummer = String(angebot.nummer || "angebot").replace(/[^A-Za-z0-9_-]+/g, "-");
      return new Response(html, {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "content-disposition": `attachment; filename="Angebot-${dateiNummer}.html"`,
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
          "content-security-policy": CRYSTAL_DRUCK_CSP_STRENG,
        },
      });
    }

    /* ---------- 6b. Crystal-PDF-Export (§ 28, Betreiber + 2FA, ohne interneNotiz) ---------- */
    if (pfad === "/api/grosskunden/angebote/pdf") {
      if (methode !== "GET") return new Response(null, { status: 405, headers: { allow: "GET" } });
      if (sitzung.zweifaktor !== true) {
        return antwort(
          { fehler: "Der PDF-Export erfordert eine Sitzung mit zweitem Faktor.", code: "ZWEITER_FAKTOR", zweifaktor: "neu-anmelden" },
          403
        );
      }
      const id = url.searchParams.get("id");
      if (!id) return fehler(400, "ID_FEHLT", "Angebots-ID fehlt.");
      const angeboteDaten = angeboteDatenNormalisieren(await jsonLesen(s, SCHLUESSEL_ANGEBOTE, {}), jahr);
      const angebot = angeboteDaten.items.find((a) => a.id === id);
      if (!angebot) return fehler(404, "NICHT_GEFUNDEN", "Angebot wurde nicht gefunden.");
      if (qaRaum && ((angebot.mandantRaum && angebot.mandantRaum !== qaRaum) || !mandantErlaubt(angebot.mandantId))) {
        return fehler(403, "RAUM_GESPERRT", "Kein Zugriff auf einen fremden Mandanten.");
      }
      const pdfBytes = angebotPDF(angebot);
      const dateiNummer = String(angebot.nummer || "angebot").replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "angebot";
      await audit(sitzung, pfad, "ok", "angebot-pdf", angebot.mandantId, angebot.nummer);
      return new Response(pdfBytes, {
        status: 200,
        headers: {
          "content-type": "application/pdf",
          "content-disposition": `attachment; filename="Angebot-${dateiNummer}.pdf"`,
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        },
      });
    }

    /* ---------- 6c. Vertragsübernahme (§ 28: angenommen, frisch + 2FA, idempotent, ab Folgemonat) ---------- */
    if (pfad === "/api/grosskunden/angebote/uebernehmen") {
      if (methode !== "POST") {
        return new Response(null, {
          status: 405,
          headers: {
            allow: "POST",
            "cache-control": "no-store",
            "x-content-type-options": "nosniff",
          },
        });
      }
      if (sitzung.zweifaktor !== true) {
        return antwort(
          { fehler: "Die Vertragsübernahme erfordert einen zweiten Faktor.", code: "ZWEITER_FAKTOR", zweifaktor: "neu-anmelden" },
          403
        );
      }
      if (!frisch(sitzung)) {
        return antwort(
          { fehler: "Bitte neu anmelden.", code: "SITZUNG_NICHT_FRISCH", neuAnmelden: true },
          401
        );
      }
      const { daten, fehlerAntwort } = await rumpfLesen(req);
      if (fehlerAntwort) return fehlerAntwort;
      const id = saubererText(daten.id, 120, { erlaubtLeer: false });
      if (!id) return fehler(400, "ID_FEHLT", "Angebots-ID fehlt.");

      const angeboteVor = angeboteDatenNormalisieren(await jsonLesen(s, SCHLUESSEL_ANGEBOTE, {}), jahr);
      const vorCheck = angeboteVor.items.find((a) => a.id === id);
      if (!vorCheck) return fehler(404, "NICHT_GEFUNDEN", "Angebot wurde nicht gefunden.");
      if (qaRaum && ((vorCheck.mandantRaum && vorCheck.mandantRaum !== qaRaum) || !mandantErlaubt(vorCheck.mandantId))) {
        return fehler(403, "RAUM_GESPERRT", "Kein Zugriff auf einen fremden Mandanten.");
      }
      if (vorCheck.uebernommenAm) {
        return antwort({
          ok: true,
          idempotent: true,
          angebot: vorCheck,
          ab: vorCheck.uebernommenAb,
          buchungAktiv: false,
        });
      }
      if (vorCheck.status !== "angenommen") {
        return fehler(409, "ANGEBOT_NICHT_ANGENOMMEN", `Nur angenommene Angebote können übernommen werden (aktuell: ${vorCheck.status}).`);
      }
      const geplanteVor = geplantePaketeAusKonfig(vorCheck.konfiguration);
      if (geplanteVor.length > 0) {
        return antwort(
          {
            ok: false,
            code: "GEPLANTE_PAKETE_NICHT_BUCHBAR",
            fehler: `Folgende Branchenpakete sind noch nicht buchbar (${[...new Set(geplanteVor.map((pid) => `Z${paketZustand(pid)}`))].join("/")}) und dürfen nicht als aktive Pakete übernommen werden: ${geplanteVor.join(", ")}.`,
            geplantePakete: geplanteVor,
          },
          409
        );
      }

      const faktor = await faktorPruefFn({ store: s, k: kennungPerson(sitzung), sitzung, code: daten.zweifaktor });
      if (faktor && faktor.antwort) return faktor.antwort;
      if (!faktor || faktor.aktiv !== true) {
        return antwort(
          { fehler: "Die Vertragsübernahme braucht einen eingerichteten zweiten Faktor und einen frischen Code aus der App.", zweifaktor: "einrichten" },
          403
        );
      }

      const zielRaum = saubererText(vorCheck.mandantRaum ?? sitzung.bestand, 120, { erlaubtLeer: false }) || sitzung.bestand;
      const ab = folgemonatErster(heute);
      const jetzt = zeitstempel();

      return await serialisiert(s, () => preisverwaltungSerialisiert(async () => {
        const angeboteDaten = angeboteDatenNormalisieren(await jsonLesen(s, SCHLUESSEL_ANGEBOTE, {}), jahr);
        const idx = angeboteDaten.items.findIndex((a) => a.id === id);
        if (idx === -1) return fehler(404, "NICHT_GEFUNDEN", "Angebot wurde nicht gefunden.");
        const ang = angeboteDaten.items[idx];
        if (ang.uebernommenAm) {
          return antwort({ ok: true, idempotent: true, angebot: ang, ab: ang.uebernommenAb, buchungAktiv: false });
        }
        if (ang.status !== "angenommen") {
          return fehler(409, "ANGEBOT_NICHT_ANGENOMMEN", "Angebot ist nicht im Status angenommen.");
        }

        const k = ang.konfiguration || {};
        const geplanteInnen = geplantePaketeAusKonfig(k);
        if (geplanteInnen.length > 0) {
          return antwort(
            {
              ok: false,
              code: "GEPLANTE_PAKETE_NICHT_BUCHBAR",
              fehler: `Folgende Branchenpakete sind noch nicht buchbar (${[...new Set(geplanteInnen.map((pid) => `Z${paketZustand(pid)}`))].join("/")}) und dürfen nicht als aktive Pakete übernommen werden: ${geplanteInnen.join(", ")}.`,
              geplantePakete: geplanteInnen,
            },
            409
          );
        }
        const vId = typeof k.preisversion === "string" && preisversionBekannt(k.preisversion)
          ? k.preisversion
          : AKTUELLE_PREISVERSION;
        const vKat = preisversion(vId);
        const ohneSpitz = (txt, max = 500) => [...String(txt || "")]
          .filter((c) => c !== "<" && c !== ">")
          .map((c) => (c.charCodeAt(0) < 32 || (c.charCodeAt(0) >= 127 && c.charCodeAt(0) <= 159) ? " " : c))
          .join("")
          .trim()
          .slice(0, max);

        const hatFestpreis = typeof k.manuellerFestpreis === "number";
        const berechneterRabatt = !hatFestpreis && ang.berechnung && ang.berechnung.rabatt ? ang.berechnung.rabatt : null;
        const pilotProzent = !hatFestpreis && k.rabattArt === "pilot" && vKat.rabatte && vKat.rabatte.pilot
          ? Math.max(Number(k.individuellerRabattProzent) || 0, vKat.rabatte.pilot.prozent)
          : null;
        const jahresProzent = !hatFestpreis && (k.rabattArt === "jahr" || k.zahlweise === "jahr") && vKat.rabatte
          ? vKat.rabatte.jahresvorauszahlungProzent
          : null;
        const effRabattProzent = hatFestpreis
          ? 0
          : (pilotProzent !== null
              ? pilotProzent
              : (berechneterRabatt && berechneterRabatt.kaskade === true
                  ? (typeof berechneterRabatt.basisProzent === "number" && berechneterRabatt.basisProzent > 0 ? berechneterRabatt.basisProzent : 0)
                  : (berechneterRabatt && typeof berechneterRabatt.prozent === "number" && berechneterRabatt.prozent > 0
                      ? berechneterRabatt.prozent
                      : (typeof k.individuellerRabattProzent === "number" && k.individuellerRabattProzent > 0
                          ? k.individuellerRabattProzent
                          : 0))));

        const paketPreise = {};
        if (Array.isArray(k.pakete)) {
          for (const pid of k.pakete) {
            if (typeof pid !== "string" || !paketBuchbar(pid)) continue;
            const kanonisch = kanonischesPaket(pid);
            if (vKat.pakete && Object.hasOwn(vKat.pakete, pid) && typeof vKat.pakete[pid] === "number") {
              paketPreise[kanonisch] = typeof vKat.pakete[kanonisch] === "number" ? vKat.pakete[kanonisch] : vKat.pakete[pid];
            }
          }
        }
        const inklAuswahl = [
          ...new Set(
            (Array.isArray(k.inklusivPakete) && k.inklusivPakete.length
              ? k.inklusivPakete
              : (typeof k.inklusivPaket === "string" && k.inklusivPaket.trim() ? [k.inklusivPaket] : []))
              .filter((x) => typeof x === "string" && paketBuchbar(x))
              .map((x) => ohneSpitz(kanonischesPaket(x), 64))
              .filter(Boolean),
          ),
        ].slice(0, 50);

        const wiederkehrendeLeistungen = [];
        if (Array.isArray(k.addons) && vKat.addons) {
          for (const aid of k.addons) {
            if (Object.hasOwn(vKat.addons, aid)) {
              const aObj = vKat.addons[aid];
              if (aObj && typeof aObj.preis === "number") {
                wiederkehrendeLeistungen.push({ id: ohneSpitz(aid, 64), text: ohneSpitz(aObj.name || aid, 160), betrag: aObj.preis, einheit: "Monat", menge: 1 });
              }
            }
          }
        }
        const einmaligeLeistungen = [];
        if (Array.isArray(k.services) && Array.isArray(vKat.services)) {
          for (const sv of k.services) {
            if (!sv || typeof sv !== "object") continue;
            const kat = vKat.services.find((x) => x.id === sv.id);
            if (kat && typeof kat.preis === "number") {
              einmaligeLeistungen.push({
                id: ohneSpitz(kat.id, 64),
                text: ohneSpitz(kat.name || kat.id, 160),
                betrag: kat.preis,
                einheit: ohneSpitz(kat.einheit || "pauschal", 40),
                menge: Number(sv.menge) > 0 ? Number(sv.menge) : 1,
              });
            }
          }
        }
        if (Array.isArray(k.creditNachbuchungen) && Array.isArray(vKat.creditNachbuchungen)) {
          for (const nb of k.creditNachbuchungen) {
            if (!nb || typeof nb !== "object") continue;
            const kat = vKat.creditNachbuchungen.find((x) => x.id === nb.id);
            if (kat && typeof kat.preis === "number") {
              einmaligeLeistungen.push({
                id: ohneSpitz(kat.id, 64),
                text: ohneSpitz(`KI-Nachbuchung ${kat.einheiten || kat.id}`, 160),
                betrag: kat.preis,
                einheit: "Paket",
                menge: Number(nb.menge) > 0 ? Number(nb.menge) : 1,
              });
            }
          }
        }
        if (Array.isArray(k.positionen)) {
          for (const pos of k.positionen) {
            if (!pos || typeof pos !== "object") continue;
            const ziel = pos.einmalig === true ? einmaligeLeistungen : wiederkehrendeLeistungen;
            ziel.push({
              ...(pos.preislisteId ? { id: ohneSpitz(pos.preislisteId, 64) } : {}),
              text: ohneSpitz(pos.bezeichnung || "Position", 160),
              betrag: Number(pos.einzelpreis) || 0,
              einheit: ohneSpitz(pos.einheit || "Monat", 40),
              menge: Number(pos.menge) > 0 ? Number(pos.menge) : 1,
            });
          }
        }
        const intelKat = k.intelligence && Array.isArray(vKat.intelligence)
          ? vKat.intelligence.find((i) => i.id === k.intelligence)
          : null;
        const supKat = k.support && Array.isArray(vKat.support)
          ? vKat.support.find((sv) => sv.id === k.support)
          : null;
        if (k.support === "priority" && (!supKat || supKat.aktiv !== true)) {
          return fehler(422, "PRIORITY_SUPPORT_GESPERRT", "Priority-Support ist derzeit nicht freigegeben (Gate geschlossen).");
        }
        if (supKat && supKat.aktiv === false) {
          return fehler(422, "SUPPORT_GESPERRT", `Supportpaket ${supKat.name || k.support} ist derzeit nicht freigegeben.`);
        }
        const einrPreis = k.einrichtung && vKat.einrichtung && typeof vKat.einrichtung[k.einrichtung] === "number"
          ? vKat.einrichtung[k.einrichtung]
          : null;

        if (wiederkehrendeLeistungen.length > 50 || einmaligeLeistungen.length > 50) {
          return fehler(422, "ZU_VIELE_POSITIONEN", "Maximal 50 wiederkehrende bzw. 50 einmalige Leistungen je Vertragsübernahme.");
        }

        let pilotGueltigBis = null;
        if (!hatFestpreis && k.rabattArt === "pilot") {
          if (!vKat.rabatte || !vKat.rabatte.pilot || typeof vKat.rabatte.pilot !== "object") {
            return fehler(
              422,
              "PILOT_DAUER_FEHLT",
              "Pilotrabatt kann nicht ohne aktive Pilotregel und gültige Laufzeit in dieser Preisversion übernommen werden."
            );
          }
          pilotGueltigBis = pilotOverrideGueltigBis({
            ab,
            pilotMonate: vKat.rabatte.pilot.monate,
            vertragsdauerMonate: k.vertragsdauerMonate,
          });
          if (!pilotGueltigBis) {
            return fehler(
              422,
              "PILOT_DAUER_FEHLT",
              "Pilotrabatt kann nicht ohne explizite, gültige Laufzeit in Monaten übernommen werden."
            );
          }
        }

        /* L-P1-05: Ist-Belegung des Angebots (aktiveMitarbeiter, planer, betriebsleiter, standortPersonen)
           verkürzt NICHT die Tarifgrenzen — Overrides greifen nur bei expliziter Abweichung. */
        const overrideDaten = {
          begruendung: ohneSpitz(`Vertragsübernahme Angebot ${ang.nummer} (ab ${ab})`, 500),
          gueltigAb: ab,
          abrechnungsintervall: k.zahlweise === "jahr" ? "jährlich" : "monatlich",
          ...(hatFestpreis ? { festpreis: k.manuellerFestpreis } : {}),
          ...(typeof k.maxMitarbeiterOverride === "number" ? { maxMitarbeiter: k.maxMitarbeiterOverride } : {}),
          ...(typeof k.planerInklusiveOverride === "number" ? { planerInklusive: k.planerInklusiveOverride } : {}),
          ...(typeof k.betriebsleiterInklusiveOverride === "number" ? { betriebsleiterInklusive: k.betriebsleiterInklusiveOverride } : {}),
          ...(typeof k.standorteInklusiveOverride === "number" ? { standorteInklusive: k.standorteInklusiveOverride } : {}),
          ...(typeof k.individuelleEinheiten === "number" && Number.isInteger(k.individuelleEinheiten) && k.individuelleEinheiten >= 0
            ? { kiKontingent: k.individuelleEinheiten }
            : {}),
          ...(typeof k.wachstumsschutzTage === "number" ? { wachstumsschutzTage: k.wachstumsschutzTage } : {}),
          ...(typeof k.freimonate === "number" && k.freimonate > 0 ? {
            freimonate: k.freimonate,
            freimonateVariante: k.freimonateVariante || "preisreduzierung",
          } : {}),
          ...(pilotProzent !== null ? { sonderrabattProzent: pilotProzent } : {}),
          ...(jahresProzent !== null ? { jahresrabattProzent: jahresProzent } : {}),
          ...(effRabattProzent > 0 ? { rabattProzent: effRabattProzent } : {}),
          ...(pilotGueltigBis ? { rabattGueltigBis: pilotGueltigBis } : {}),
          ...(!hatFestpreis && typeof k.zusatzrabattProzent === "number" && k.zusatzrabattProzent > 0 && k.zusatzrabattGueltigBis ? {
            zusatzrabattProzent: k.zusatzrabattProzent,
            zusatzrabattGueltigBis: k.zusatzrabattGueltigBis,
            ablaufHinweisTage: k.ablaufHinweisTage ?? RABATT_ABLAUF_HINWEIS_TAGE,
          } : {}),
          ...(k.kuendigungsfrist ? { kuendigungsfrist: ohneSpitz(k.kuendigungsfrist, 160) } : {}),
          ...(k.vertragsdauerMonate ? { vertragslaufzeit: `${k.vertragsdauerMonate} Monate` } : {}),
          ...(Object.keys(paketPreise).length ? { paketPreise } : {}),
          ...(inklAuswahl.length ? { inklusivAuswahl: inklAuswahl } : {}),
          ...(k.intelligence ? { intelligenceUmfang: ohneSpitz(k.intelligence, 160) } : {}),
          ...(intelKat && typeof intelKat.preis === "number" ? { intelligenceGrundpreis: intelKat.preis } : {}),
          ...(k.support ? { supportPaket: ohneSpitz(k.support, 160) } : {}),
          ...(supKat && typeof supKat.preis === "number" ? { supportPreis: supKat.preis } : {}),
          ...(einrPreis !== null ? { einrichtungsgebuehr: einrPreis } : {}),
          ...(wiederkehrendeLeistungen.length ? { wiederkehrendeLeistungen } : {}),
          ...(einmaligeLeistungen.length ? { einmaligeLeistungen } : {}),
        };

        const ovVal = kundenOverrideValidieren(overrideDaten);
        if (!ovVal.ok) {
          return fehler(422, "OVERRIDE_UNGUELTIG", ovVal.grund || "Vertragskonditionen ungültig.");
        }

        /* Atomare Koordination unter Raumsperre: erst Bestand prüfen/schreiben (fail-closed 409/503),
           dann Override + globale Hashkette, zuletzt Angebots-Idempotenzmarke setzen. */
        let bestandAktualisiert = false;
        let bestandFehler = null;
        let vorherBestand = null;
        let ovRes = null;

        await unterRaumsperre(zielRaum, async () => {
          let mit;
          try {
            mit = await bestandLesenStreng(s, zielRaum);
          } catch {
            bestandFehler = fehler(503, "BESTAND_NICHT_LESBAR", "Mandantenbestand derzeit nicht lesbar.");
            return;
          }
          if (mit && mit.bestand && Array.isArray(mit.bestand.mandanten)) {
            const m = mit.bestand.mandanten.find((x) => x && typeof x === "object" && x.id === ang.mandantId);
            if (m) {
              /* Folgemonats-Schutz: laufende m.tarif & m.preisversion bleiben VOR `ab` unangetastet!
                 Die Übernahme wird als Vormerkung ab `ab` hinterlegt (keine Rückwirkung, keine sofortige Umstellung;
                 Ausführungs-Job für vorgemerkterTarifwechsel ist bewusst dokumentiert und nicht Teil dieses PR). */
              const vorgemerkterTarifwechsel = k.tarif ? {
                ab: ab.slice(0, 7),
                abDatum: ab,
                von_tarif: m.tarif || "basis",
                zu_tarif: k.tarif,
                preisversion: vId,
                angebotId: ang.id,
                angebotNummer: ang.nummer,
                datum: heute,
                von: wer,
                zweiterFaktor: true,
              } : null;
              const preisversionVorgemerkt = k.preisversion && m.preisversion !== k.preisversion ? {
                ab: ab.slice(0, 7),
                abDatum: ab,
                von_version: m.preisversion || AKTUELLE_PREISVERSION,
                zu_version: k.preisversion,
                angebotId: ang.id,
                angebotNummer: ang.nummer,
                datum: heute,
                von: wer,
              } : null;
              const neuMandant = {
                ...m,
                ...(vorgemerkterTarifwechsel ? { vorgemerkterTarifwechsel } : {}),
                ...(preisversionVorgemerkt ? { preisversionVorgemerkt } : {}),
                angebotId: ang.id,
                uebernommenAm: jetzt,
                vertragAb: ab,
              };
              const erg = await bestandSchreiben(
                s,
                zielRaum,
                { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? neuMandant : x)) },
                { erwarteterStand: mit.stand, durch: "Vertragsübernahme" }
              );
              if (!erg || !erg.ok) {
                bestandFehler = fehler(
                  erg && (erg.status === 409 || erg.grund === "konflikt") ? 409 : 503,
                  (erg && erg.code) || "BESTAND_KONFLIKT",
                  (erg && erg.fehler) || "Mandantenbestand konnte nicht fortgeschrieben werden."
                );
                return;
              }
              vorherBestand = { bestand: mit.bestand, stand: erg.stand };
              bestandAktualisiert = true;
            }
          }

          const rollbackBestand = async () => {
            if (!vorherBestand) return;
            await bestandSchreiben(s, zielRaum, vorherBestand.bestand, {
              erwarteterStand: vorherBestand.stand,
              durch: "Vertragsübernahme-Rollback",
            }).catch(() => null);
            bestandAktualisiert = false;
          };
          try {
            ovRes = await kundenOverrideSpeichern(s, {
              raum: zielRaum,
              mandantId: ang.mandantId,
              override: overrideDaten,
              sitzung,
              jetzt,
              zweifaktorCode: daten.zweifaktor,
              k: kennungPerson(sitzung),
              faktorPruefFn: async () => ({ aktiv: true }),
            });
          } catch (err) {
            await rollbackBestand();
            throw err;
          }
          if (!ovRes || !ovRes.ok) {
            await rollbackBestand();
            bestandFehler = fehler(
              (ovRes && ovRes.status) || 422,
              (ovRes && ovRes.code) || "OVERRIDE_FEHLER",
              (ovRes && ovRes.fehler) || "Vertragskonditionen konnten nicht gespeichert werden."
            );
          }
        });

        if (bestandFehler) return bestandFehler;

        const neueVersion = (ang.version || 1) + 1;
        const aktualisiert = {
          ...ang,
          version: neueVersion,
          uebernommenAm: jetzt,
          uebernommenAb: ab,
          aktualisiertAm: jetzt,
          verlauf: [
            {
              version: neueVersion,
              zeit: jetzt,
              aktion: `uebernommen:ab_${ab}`,
              status: ang.status,
              gesamtNetto: ang.berechnung.gesamtNetto,
              aenderer: wer,
              notiz: `Vertrag vorgemerkt ab ${ab} (keine Rückwirkung, keine sofortige Umstellung)`,
            },
            ...(Array.isArray(ang.verlauf) ? ang.verlauf : []),
          ].slice(0, 50),
        };
        const items = [...angeboteDaten.items];
        items[idx] = aktualisiert;
        await s.setJSON(SCHLUESSEL_ANGEBOTE, { ...angeboteDaten, items });
        await audit(sitzung, pfad, "ok", "angebot-uebernehmen", ang.mandantId, `${ang.nummer}:ab_${ab}`);
        return antwort({
          ok: true,
          idempotent: false,
          ab,
          vorgemerktAb: ab,
          angebot: aktualisiert,
          vertrag: ovRes.vertrag,
          bestandAktualisiert,
          buchungAktiv: false,
          hinweis: `Vertragskonditionen aus ${ang.nummer} sind ab ${ab} vorgemerkt (laufende Tarif-/Preisversion bis dahin unverändert, keine Rückwirkung, kein automatischer Versand, keine Zahlungsauslösung).`,
          items,
        });
      }));
    }

    /* ---------- 7. Wiedervorlagen (CRUD + Überfällig-Erkennung) ---------- */
    if (pfad === "/api/grosskunden/wiedervorlagen") {
      const mitUeberfaellig = (items) =>
        items
          .map((w) => ({ ...w, ueberfaellig: !w.erledigt && Boolean(w.faelligAm) && w.faelligAm < heute }))
          .sort((a, b) => {
            const de = Number(a.erledigt) - Number(b.erledigt);
            if (de !== 0) return de;
            const fa = String(a.faelligAm || "");
            const fb = String(b.faelligAm || "");
            return fa < fb ? -1 : fa > fb ? 1 : 0;
          });

      const sichtbareWv = (items) => sichtbareWvFiltern(items);

      if (methode === "GET") {
        const wvDaten = wiedervorlagenDatenNormalisieren(await jsonLesen(s, SCHLUESSEL_WIEDERVORLAGEN, {}));
        const items = mitUeberfaellig(await sichtbareWv(wvDaten.items));
        return antwort({
          heute,
          prioritaeten: WIEDERVORLAGE_PRIORITAETEN,
          ueberfaelligAnzahl: items.filter((w) => w.ueberfaellig).length,
          offenAnzahl: items.filter((w) => !w.erledigt).length,
          items,
        });
      }

      if (methode === "DELETE") {
        const rumpf = await req.json().catch(() => ({}));
        const id = await idAusAnfrage(req, rumpf);
        if (!id) return fehler(400, "ID_FEHLT", "ID der Wiedervorlage fehlt.");
        return serialisiert(s, async () => {
          const wvDaten = wiedervorlagenDatenNormalisieren(await jsonLesen(s, SCHLUESSEL_WIEDERVORLAGEN, {}));
          const alt = wvDaten.items.find((x) => x.id === id);
          if (alt && !(await wiedervorlageErlaubtQa(alt))) {
            return fehler(403, "RAUM_GESPERRT", "Kein Zugriff auf einen fremden Mandanten.");
          }
          const faktorFehler = await betreiberSchreibFaktorPruefen(
            rumpf && typeof rumpf === "object" && !Array.isArray(rumpf) ? rumpf.zweifaktor : undefined,
            "Das Löschen der Wiedervorlage"
          );
          if (faktorFehler) return faktorFehler;
          if (!alt) return fehler(404, "NICHT_GEFUNDEN", "Wiedervorlage wurde nicht gefunden.");
          const items = wvDaten.items.filter((x) => x.id !== id);
          await s.setJSON(SCHLUESSEL_WIEDERVORLAGEN, { items });
          await audit(sitzung, pfad, "ok", "wiedervorlage-loeschen", alt.mandantId || null, alt.id);
          return antwort({ ok: true, geloescht: alt.id, items: mitUeberfaellig(await sichtbareWv(items)) });
        });
      }

      const { daten, fehlerAntwort } = await rumpfLesen(req);
      if (fehlerAntwort) return fehlerAntwort;
      const jetzt = zeitstempel();

      return serialisiert(s, async () => {
        const wvDaten = wiedervorlagenDatenNormalisieren(await jsonLesen(s, SCHLUESSEL_WIEDERVORLAGEN, {}));

        if (methode === "POST") {
          if (wvDaten.items.length >= MAX_LISTEN_LAENGE) {
            return fehler(409, "LIMIT_ERREICHT", "Maximale Anzahl von Wiedervorlagen erreicht.");
          }
          const titel = saubererText(daten.titel, 160, { erlaubtLeer: false });
          if (!titel) return fehler(422, "TITEL_FEHLT", "Titel der Wiedervorlage ist erforderlich.");
          const beschreibung = saubererText(daten.beschreibung ?? "", 1000, { erlaubtLeer: true });
          if (beschreibung === null) return fehler(422, "TEXT_ZU_LANG", "Beschreibung ist zu lang.");
          const faelligAm = typeof daten.faelligAm === "string" ? daten.faelligAm.trim() : "";
          if (!datumGueltig(faelligAm)) {
            return fehler(422, "DATUM_UNGUELTIG", "Fälligkeitsdatum fehlt oder ist ungültig (JJJJ-MM-TT).");
          }
          const prioritaet = WIEDERVORLAGE_PRIORITAETEN.includes(daten.prioritaet) ? daten.prioritaet : "normal";
          const mandantId = saubererText(daten.mandantId ?? "", 120, { erlaubtLeer: true }) || null;
          const raum = saubererText(daten.raum ?? sitzung.bestand ?? "", 120, { erlaubtLeer: true }) || null;
          if (qaRaum && raum !== qaRaum) {
            return fehler(403, "QA_RAUM_VERWEIGERT", "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.");
          }
          if (qaRaum && !mandantErlaubt(mandantId)) {
            return fehler(403, "RAUM_GESPERRT", "Kein Zugriff auf einen fremden Mandanten.");
          }
          const faktorFehler = await betreiberSchreibFaktorPruefen(daten.zweifaktor, "Das Anlegen der Wiedervorlage");
          if (faktorFehler) return faktorFehler;
          const mandantName = saubererText(daten.mandantName ?? "", 160, { erlaubtLeer: true }) || null;
          const angebotId = saubererText(daten.angebotId ?? "", 120, { erlaubtLeer: true }) || null;
          const angebotNummer = saubererText(daten.angebotNummer ?? "", 60, { erlaubtLeer: true }) || null;

          const eintrag = {
            id: neueId("wv"),
            titel,
            beschreibung,
            faelligAm,
            prioritaet,
            mandantId,
            raum,
            mandantName,
            angebotId,
            angebotNummer,
            erledigt: false,
            erledigtAm: null,
            erstelltAm: jetzt,
            aktualisiertAm: jetzt,
          };
          const items = [eintrag, ...wvDaten.items];
          await s.setJSON(SCHLUESSEL_WIEDERVORLAGEN, { items });
          await audit(sitzung, pfad, "ok", "wiedervorlage-erstellen", mandantId, eintrag.id);
          return antwort(
            {
              ok: true,
              eintrag: { ...eintrag, ueberfaellig: !eintrag.erledigt && eintrag.faelligAm < heute },
              items: mitUeberfaellig(await sichtbareWv(items)),
            },
            201
          );
        }

        /* PUT */
        const id = saubererText(daten.id, 120, { erlaubtLeer: false });
        if (!id) return fehler(400, "ID_FEHLT", "ID der Wiedervorlage fehlt.");
        const idx = wvDaten.items.findIndex((x) => x.id === id);
        if (idx === -1) return fehler(404, "NICHT_GEFUNDEN", "Wiedervorlage wurde nicht gefunden.");
        const alt = wvDaten.items[idx];
        if (!(await wiedervorlageErlaubtQa(alt))) {
          return fehler(403, "RAUM_GESPERRT", "Kein Zugriff auf einen fremden Mandanten.");
        }

        const titel = daten.titel !== undefined ? saubererText(daten.titel, 160, { erlaubtLeer: false }) : alt.titel;
        if (!titel) return fehler(422, "TITEL_FEHLT", "Titel der Wiedervorlage ist ungültig.");
        const beschreibung = daten.beschreibung !== undefined
          ? saubererText(daten.beschreibung, 1000, { erlaubtLeer: true })
          : alt.beschreibung;
        if (beschreibung === null) return fehler(422, "TEXT_ZU_LANG", "Beschreibung ist zu lang.");
        const faelligAm = daten.faelligAm !== undefined ? String(daten.faelligAm).trim() : alt.faelligAm;
        if (!datumGueltig(faelligAm)) return fehler(422, "DATUM_UNGUELTIG", "Fälligkeitsdatum ist ungültig.");
        const prioritaet = daten.prioritaet !== undefined
          ? (WIEDERVORLAGE_PRIORITAETEN.includes(daten.prioritaet) ? daten.prioritaet : null)
          : alt.prioritaet;
        if (!prioritaet) return fehler(422, "PRIORITAET_UNGUELTIG", "Priorität ist ungültig.");
        const faktorFehler = await betreiberSchreibFaktorPruefen(daten.zweifaktor, "Das Aktualisieren der Wiedervorlage");
        if (faktorFehler) return faktorFehler;
        const erledigt = daten.erledigt !== undefined ? Boolean(daten.erledigt) : Boolean(alt.erledigt);

        const eintrag = {
          ...alt,
          titel,
          beschreibung,
          faelligAm,
          prioritaet,
          erledigt,
          erledigtAm: erledigt ? (alt.erledigtAm || jetzt) : null,
          aktualisiertAm: jetzt,
        };
        const items = [...wvDaten.items];
        items[idx] = eintrag;
        await s.setJSON(SCHLUESSEL_WIEDERVORLAGEN, { items });
        await audit(sitzung, pfad, "ok", erledigt ? "wiedervorlage-erledigt" : "wiedervorlage-aktualisieren", alt.mandantId, eintrag.id);
        return antwort({
          ok: true,
          eintrag: { ...eintrag, ueberfaellig: !eintrag.erledigt && eintrag.faelligAm < heute },
          items: mitUeberfaellig(await sichtbareWv(items)),
        });
      });
    }

    return fehler(404, "NICHT_GEFUNDEN", "Gibt es nicht.");
  } catch {
    return fehler(500, "SERVERFEHLER", "Anfrage konnte nicht verarbeitet werden.");
  }
}

export default (req) => grosskundenBehandeln(req);
