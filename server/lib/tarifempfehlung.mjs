/* ==========================================================================
   TARIFEMPFEHLUNG — Reine, deterministische Empfehlungs-Engine (§ 9, § 10, § 11 D-07)

   Browser- und server-kompatibel (0 externe Abhängigkeiten, keine node:*-Imports,
   kein Zugriff auf die Systemuhr). Alle Zahlen stammen ausschließlich aus
   server/lib/preise.mjs (Standard: aktive Preisversion 2026-12-24, BE-02).

   Unverletzliche Regeln:
     - Keine automatische Buchung (keineAutoBuchung: true, buchungAktiv: false)
     - Keine automatische Tarifumstellung (autoTarifumstellung: false)
     - Keine automatische Rabattkombination (10 % Jahresvorauszahlung vs. 20 % Pilot: nur der höhere gilt)
     - Keine vertraulichen > 500-MA-Staffeln im Code (nur Individual ab 1.299 € auf Anfrage)
     - 1. Betriebsleitung kostenlos & zählt nicht gegen die 15/16-Planer-Schwelle; weitere BL zählen als Planer
     - § 11 D-07: Pilot 60 Tage komplett kostenlos (Grundtarif + Pakete + KI inkl. Kontingent),
       regulär 30 Tage ausschließlich Grundtarif kostenlos (Zusatzleistungen ab Buchung kostenpflichtig)
   ========================================================================== */

import {
  AKTUELLE_PREISVERSION,
  TARIF_RANG_VOLL,
  datumGueltig,
  funktionErlaubtFuerBetrieb,
  inklusivPaketeAuswaehlen,
  istPrioritySupportId,
  jahresVorauszahlungBerechnen,
  overrideImZeitraum,
  pilotrabattZulaessig,
  preisRechnen,
  preisversion,
  preisstufe,
  rabattfaehig,
  tarifVon,
  zuCent,
} from "./preise.mjs";
import { tarifLeistungen } from "./leistungen.mjs";
import { paketBuchbar, paketZustand } from "./paketstand.mjs";
import { TESTTAGE } from "./testbetrieb.mjs";

/** Verbindliche Planer-Schwelle für Individual-Empfehlung (15 gezählte Planer + 1. BL = Standard; ab 16 = Individual). */
export const PLANER_SCHWELLE_INDIVIDUAL = 16;

/** Pilot-Testphase nach § 11 D-07 (60 Kalendertage). */
export const TESTPHASE_PILOT_TAGE = 60;

/** Reguläre Testphase (Quelle: server/lib/testbetrieb.mjs). */
export const TESTPHASE_REGULAER_TAGE = TESTTAGE;

/** Deterministisches Referenzdatum für Pilot-Rabattvorschau ohne expliziten Stichtag (kein Date.now()). */
const STANDARD_REFERENZ_STICHTAG = "2026-12-21";

const PROTOTYP_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);

/** Sicherheits- und Mandantengrenzen, die ein Override NIEMALS umgehen darf. */
const VERBOTENE_OVERRIDE_FELDER = new Set([
  "buchungAktiv",
  "keineAutoBuchung",
  "autoBuchung",
  "autoTarifumstellung",
  "mandantIsolation",
  "mandantenIsolationBypass",
  "mandantenBypass",
  "sicherheitsBypass",
  "sperreGesetz",
  "arbzg",
  "ruhezeit",
  "pause",
  "besetzungspruefung",
  "prioritySupportAktiv",
  "priorityAktiv",
  "apiBudget",
  "apiBudgetErhoehung",
]);

/** Zulässige Preis- und Konditionsfelder für Betreiber-Overrides. */
const ERLAUBTE_OVERRIDE_FELDER = new Set([
  "tarifName",
  "grundpreis",
  "maxMitarbeiter",
  "standorteInklusive",
  "planerInklusive",
  "betriebsleiterInklusive",
  "paketeInklusive",
  "inklusivAuswahl",
  "paketPreise",
  "zusatzStandort",
  "zusatzPlaner",
  "zusatzBetriebsleiter",
  "intelligenceGrundpreis",
  "kiKontingent",
  "kiNachbuchungPreise",
  "kostenfreieKiEinheiten",
  "supportPaket",
  "supportPreis",
  "einrichtungsgebuehr",
  "migrationskosten",
  "stundensaetze",
  "jahresrabattProzent",
  "sonderrabattProzent",
  "rabattProzent",
  "freimonate",
  "festpreis",
  "kostenlosesKonto",
  "kostenloseLeistungen",
  "wiederkehrendeLeistungen",
  "einmaligeLeistungen",
  "gueltigAb",
  "gueltigBis",
  "rabattGueltigBis",
  "testTage",
  "tarifErzwungen",
  "begruendung",
]);

/** Lesbare Bezeichnungen aller Branchenpakete der Preisarchitektur 2027. */
export const PAKET_ANZEIGENAMEN = Object.freeze({
  gastronomie: "Gastronomie",
  hotellerie: "Hotellerie",
  einzelhandel: "Einzelhandel",
  reinigung: "Reinigung & Facility",
  veranstaltung: "Veranstaltung",
  freizeit_sport: "Freizeit & Sport",
  pflegeeinrichtungen: "Pflegeeinrichtungen",
  ambulante_pflege: "Ambulante Pflege",
  pflege: "Pflege",
  sicherheit: "Sicherheit",
  industrie: "Industrie",
  logistik: "Logistik",
  transport_verkehr: "Transport & Verkehr",
  werk_objektschutz: "Werk- & Objektschutz",
  komplexe_wechselschicht: "Komplexe Wechselschicht",
  krankenhaus: "Krankenhaus / Klinik",
  klinik: "Klinik",
  feuerwehr: "Feuerwehr",
  krankentransport: "Krankentransport",
  leitstellen: "Leitstellen",
  rettungsdienst: "Rettungsdienst",
  luftrettung: "Luftrettung",
  komplexe_bos: "Komplexe BOS",
});

/** Zuordnung Branchen-/Unternehmensart-Bezeichner → Paketkennung in server/lib/preise.mjs (2026-12-21). */
export const BRANCHE_ZU_PAKET = Object.freeze({
  pflege: "pflegeeinrichtungen",
  pflegebetrieb: "pflegeeinrichtungen",
  pflegeeinrichtung: "pflegeeinrichtungen",
  pflegeeinrichtungen: "pflegeeinrichtungen",
  stationaere_pflege: "pflegeeinrichtungen",
  altenpflege: "pflegeeinrichtungen",
  seniorenheim: "pflegeeinrichtungen",
  ambulant: "ambulante_pflege",
  ambulante_pflege: "ambulante_pflege",
  ambulanter_pflegedienst: "ambulante_pflege",
  pflegedienst_ambulant: "ambulante_pflege",
  pflegedienst: "ambulante_pflege",
  sicherheit: "sicherheit",
  sicherheitsdienst: "sicherheit",
  sicherheitsunternehmen: "sicherheit",
  bewachung: "sicherheit",
  werk_objektschutz: "werk_objektschutz",
  werkschutz: "werk_objektschutz",
  objektschutz: "werk_objektschutz",
  klinik: "krankenhaus",
  krankenhaus: "krankenhaus",
  krankenhaus_klinik: "krankenhaus",
  klinikum: "krankenhaus",
  gesundheitsklinik: "krankenhaus",
  industrie: "industrie",
  produktion: "industrie",
  fertigung: "industrie",
  technik: "industrie",
  energie: "industrie",
  logistik: "logistik",
  spedition: "logistik",
  transport: "transport_verkehr",
  transport_verkehr: "transport_verkehr",
  verkehr: "transport_verkehr",
  komplexe_wechselschicht: "komplexe_wechselschicht",
  gastronomie: "gastronomie",
  gastro: "gastronomie",
  hotellerie: "hotellerie",
  hotel: "hotellerie",
  einzelhandel: "einzelhandel",
  handel: "einzelhandel",
  filiale: "einzelhandel",
  reinigung: "reinigung",
  reinigung_facility: "reinigung",
  facility: "reinigung",
  gebaeudereinigung: "reinigung",
  veranstaltung: "veranstaltung",
  event: "veranstaltung",
  freizeit: "freizeit_sport",
  freizeit_sport: "freizeit_sport",
  sport: "freizeit_sport",
  feuerwehr: "feuerwehr",
  krankentransport: "krankentransport",
  leitstelle: "leitstellen",
  leitstellen: "leitstellen",
  notruf_leitstelle: "leitstellen",
  rettung: "rettungsdienst",
  rettungsdienst: "rettungsdienst",
  luftrettung: "luftrettung",
  komplexe_bos: "komplexe_bos",
  bos: "komplexe_bos",
});

/** Zuordnung KI-Intensität → Intelligence-Tarifkennung (BE-02, 2026-12-24). */
const KI_INTENSITAET_ZU_STUFE_BE02 = Object.freeze({
  keine: null,
  aus: null,
  niedrig: "intelligence",
  gering: "intelligence",
  verstehen: "intelligence",
  einstieg: "intelligence",
  mittel: "plus",
  analysieren: "plus",
  standard: "plus",
  hoch: "max",
  optimieren: "max",
  sehr_hoch: "max",
  prognostizieren: "max",
  intensiv: "max",
  individuell: "max",
  enterprise: "max",
});

/** Zuordnung KI-Intensität → Intelligence-Tarifkennung (Legacy 2026-12-21). */
const KI_INTENSITAET_ZU_STUFE = Object.freeze({
  keine: null,
  aus: null,
  niedrig: "assist",
  gering: "assist",
  verstehen: "assist",
  einstieg: "assist",
  mittel: "smart",
  analysieren: "smart",
  standard: "smart",
  hoch: "intel_pro",
  optimieren: "intel_pro",
  sehr_hoch: "advanced",
  prognostizieren: "advanced",
  intensiv: "advanced",
  individuell: "intel_enterprise",
  enterprise: "intel_enterprise",
});

/** Mindesttarif für explizit gewünschte Plattformfunktionen (ohne modulare Paketabdeckung nach § 13). */
const FUNKTION_MINDESTTARIF = Object.freeze({
  qualifikationsmanagement: "pro",
  qualifikation_ablauf: "pro",
  fachkraftquote: "pro",
  betriebsmittel: "pro",
  belastungsanalyse: "pro",
  lohnvorbereitung: "pro",
  lohnexport: "pro",
  monatsabschluss_erweitert: "pro",
  T6: "pro",
  leistungsnachweis: "enterprise",
  zentrale_mehrstandortverwaltung: "corporate",
  konsolidierte_auswertungen: "corporate",
});

const QUALIFIKATIONS_STUFEN_AB_BUSINESS = new Set([
  "ablauf",
  "fachkraftquote",
  "hoch",
  "erweitert",
  "qualifikationsmanagement",
  "qualifikation_ablauf",
  "nachweise",
]);

const rundeEuro = (euro) => zuCent(euro) / 100;

const schluesselNormalisieren = (wert) => {
  if (typeof wert !== "string") return "";
  return wert
    .trim()
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
};

const ganzzahlNichtNegativ = (wert, fallback, feldname) => {
  if (wert === undefined || wert === null || wert === "") return fallback;
  const n = Number(wert);
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(`Ungültige Eingabe für ${feldname}: ${String(wert)}`);
  }
  return Math.round(n);
};

const textListe = (wert) => {
  if (Array.isArray(wert)) return wert.filter((x) => typeof x === "string" && x.trim() !== "").map((x) => x.trim());
  if (typeof wert === "string" && wert.trim() !== "") return [wert.trim()];
  return [];
};

const istSchlichtesObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/**
 * Löst eine Branchen- oder Unternehmensart-Bezeichnung auf die Paketkennung der Preisversion auf.
 * @param {string} branche
 * @param {string} [versionId]
 * @returns {string|null}
 */
export function brancheZuPaket(branche, versionId = AKTUELLE_PREISVERSION) {
  const v = preisversion(versionId);
  const key = schluesselNormalisieren(branche);
  if (!key || key === "sonstiges" || key === "allgemein" || key === "einzelbetrieb" || key === "filialbetrieb" || key === "konzern") {
    return null;
  }
  const kandidat = Object.hasOwn(BRANCHE_ZU_PAKET, key) ? BRANCHE_ZU_PAKET[key] : key;
  if (Object.hasOwn(v.pakete, kandidat)) return kandidat;
  if (v.paketAliase && Object.hasOwn(v.paketAliase, kandidat) && Object.hasOwn(v.pakete, v.paketAliase[kandidat])) {
    return v.paketAliase[kandidat];
  }
  return null;
}

/** Kanonisiert Paketkennungen einer Version, verwirft Prototyp-Schlüssel und verhindert Alias-Doppelberechnung. */
function paketeNormalisieren(v, roheListe) {
  const aliase = v.paketAliase && typeof v.paketAliase === "object" ? v.paketAliase : {};
  const ergebnis = [];
  const unbekannt = [];
  for (const eintrag of roheListe) {
    if (typeof eintrag !== "string") continue;
    const key = schluesselNormalisieren(eintrag);
    if (!key || PROTOTYP_SCHLUESSEL.has(key) || PROTOTYP_SCHLUESSEL.has(eintrag)) {
      unbekannt.push(String(eintrag));
      continue;
    }
    const direkt = Object.hasOwn(v.pakete, key) ? key : (Object.hasOwn(BRANCHE_ZU_PAKET, key) ? BRANCHE_ZU_PAKET[key] : null);
    if (!direkt || !Object.hasOwn(v.pakete, direkt)) {
      unbekannt.push(eintrag);
      continue;
    }
    const kanonisch = Object.hasOwn(aliase, direkt) && Object.hasOwn(v.pakete, aliase[direkt]) ? aliase[direkt] : direkt;
    if (!ergebnis.includes(kanonisch)) ergebnis.push(kanonisch);
  }
  return { pakete: ergebnis, unbekannt };
}

/** Bereinigt ein optionales Betreiber-Override strikt nach Allowlist; blockiert jeden Sicherheits-/Mandanten-Bypass. */
function overrideBereinigen(roh, stichtag) {
  if (roh === undefined || roh === null) {
    return { override: null, aktiv: false, ignoriert: false, blockierteFelder: [] };
  }
  if (!istSchlichtesObjekt(roh)) {
    return { override: null, aktiv: false, ignoriert: true, blockierteFelder: ["<kein_objekt>"] };
  }
  const blockierteFelder = [];
  const sauber = {};
  for (const key of Object.keys(roh)) {
    if (PROTOTYP_SCHLUESSEL.has(key) || VERBOTENE_OVERRIDE_FELDER.has(key)) {
      blockierteFelder.push(key);
      continue;
    }
    if (!ERLAUBTE_OVERRIDE_FELDER.has(key)) continue;
    sauber[key] = roh[key];
  }
  const hatZeitfenster = (sauber.gueltigAb !== undefined && sauber.gueltigAb !== null)
    || (sauber.gueltigBis !== undefined && sauber.gueltigBis !== null);
  const zeitOk = !hatZeitfenster || overrideImZeitraum(sauber, stichtag);
  if (!zeitOk) {
    return { override: null, aktiv: false, ignoriert: true, blockierteFelder };
  }
  return {
    override: Object.keys(sauber).length > 0 ? sauber : null,
    aktiv: Object.keys(sauber).length > 0,
    ignoriert: false,
    blockierteFelder,
  };
}

/** Ermittelt den Paket-Anzeigenamen und dessen Freigabestatus aus paketstand.mjs. */
function paketMeta(id) {
  const zustand = paketZustand(id);
  const buchbar = paketBuchbar(id);
  const stufe = preisstufe(zustand);
  const label = Object.hasOwn(PAKET_ANZEIGENAMEN, id) ? PAKET_ANZEIGENAMEN[id] : id;
  return { id, label, zustand, buchbar, stufe };
}

/** Löst die gewählte KI-Stufe (direkt oder aus kiIntensitaet) gegen die Preisversion auf. */
function kiStufeAufloesen(v, kiStufe, kiIntensitaet) {
  if (typeof kiStufe === "string" && kiStufe.trim() !== "") {
    const key = schluesselNormalisieren(kiStufe);
    if (key === "keine" || key === "aus" || key === "nein" || key === "none") return { id: null, unbekannt: null };
    const gefunden = v.intelligence.find((x) => schluesselNormalisieren(x.id) === key || schluesselNormalisieren(x.name) === key);
    if (gefunden) return { id: gefunden.id, unbekannt: null };
    return { id: null, unbekannt: kiStufe.trim() };
  }
  if (typeof kiIntensitaet === "string" && kiIntensitaet.trim() !== "") {
    const key = schluesselNormalisieren(kiIntensitaet);
    const intensitaetsMap = v.intelligence.some((x) => x.id === "intelligence")
      ? KI_INTENSITAET_ZU_STUFE_BE02
      : KI_INTENSITAET_ZU_STUFE;
    if (Object.hasOwn(intensitaetsMap, key)) {
      const ziel = intensitaetsMap[key];
      if (!ziel) return { id: null, unbekannt: null };
      const gefunden = v.intelligence.find((x) => x.id === ziel);
      return { id: gefunden ? gefunden.id : null, unbekannt: gefunden ? null : kiIntensitaet.trim() };
    }
    return { id: null, unbekannt: kiIntensitaet.trim() };
  }
  return { id: null, unbekannt: null };
}

/** Löst einmalige Einrichtungs-, Migrations- und Service-Positionen aus der Preisversion auf. */
function einmalLeistungenAufloesen(v, tarifId, einrichtung, migration, services) {
  const posten = [];
  const hinweise = [];

  if (einrichtung !== null && einrichtung !== undefined && einrichtung !== false && einrichtung !== "") {
    const key = schluesselNormalisieren(typeof einrichtung === "string" ? einrichtung : "persoenlich");
    const eCfg = v.einrichtung && typeof v.einrichtung === "object" ? v.einrichtung : {};
    if (!key || PROTOTYP_SCHLUESSEL.has(key)) {
      hinweise.push(`Ungültige Einrichtungsart „${String(einrichtung)}“ wurde ignoriert.`);
    } else if (key === "selbst" || key === "selbsteinrichtung" || key === "keine" || key === "kostenlos") {
      posten.push({ art: "einrichtung", id: "einrichtung_selbst", text: "Selbsteinrichtung", betrag: 0, abPreis: false });
    } else if (key === "konzern") {
      hinweise.push("Einrichtung Konzern: Preis nach Angebot (nicht im Standardbetrag enthalten).");
      posten.push({ art: "einrichtung", id: "einrichtung_konzern", text: "Einrichtung Konzern (nach Angebot)", betrag: 0, abPreis: false, nachAngebot: true });
    } else {
      const zielKey = key === "persoenlich" || key === "persoenlichab" || key === "gefuehrt"
        ? (tarifId === "pro" ? "business" : tarifId)
        : key;
      const zuordnung = {
        basis: { feld: "basis", text: "Persönliche Einrichtung Basis", abPreis: false },
        business: { feld: "business", text: "Persönliche Einrichtung Business", abPreis: false },
        pro: { feld: "business", text: "Persönliche Einrichtung Business", abPreis: false },
        enterprise: { feld: "enterpriseAb", text: "Persönliche Einrichtung Enterprise", abPreis: true },
        enterpriseab: { feld: "enterpriseAb", text: "Persönliche Einrichtung Enterprise", abPreis: true },
        corporate: { feld: "corporateAb", text: "Persönliche Einrichtung Corporate", abPreis: true },
        corporateab: { feld: "corporateAb", text: "Persönliche Einrichtung Corporate", abPreis: true },
        individual: { feld: "individualAb", text: "Persönliche Einrichtung Individual", abPreis: true },
        individualab: { feld: "individualAb", text: "Persönliche Einrichtung Individual", abPreis: true },
      };
      const meta = Object.hasOwn(zuordnung, zielKey) ? zuordnung[zielKey] : null;
      if (meta && typeof eCfg[meta.feld] === "number") {
        posten.push({
          art: "einrichtung",
          id: `einrichtung_${meta.feld}`,
          text: meta.text,
          betrag: eCfg[meta.feld],
          abPreis: meta.abPreis,
        });
      } else if (typeof eCfg.persoenlichAb === "number") {
        posten.push({
          art: "einrichtung",
          id: "einrichtung_persoenlich",
          text: "Persönliche Einrichtung",
          betrag: eCfg.persoenlichAb,
          abPreis: true,
        });
      }
    }
  }

  const katalog = Array.isArray(v.services) ? v.services : [];
  if (migration !== null && migration !== undefined && migration !== false && migration !== "") {
    if (migration === true) {
      hinweise.push("Datenmigration gewünscht: Aufwand und Preis nach Angebot.");
      posten.push({ art: "migration", id: "migration_angebot", text: "Datenmigration (nach Angebot)", betrag: 0, abPreis: false, nachAngebot: true });
    } else if (typeof migration === "string") {
      const key = schluesselNormalisieren(migration);
      if (key === "keine" || key === "nein") {
        /* nichts hinzufügen */
      } else if (key === "nach_angebot" || key === "angebot" || key === "ja") {
        hinweise.push("Datenmigration gewünscht: Aufwand und Preis nach Angebot.");
        posten.push({ art: "migration", id: "migration_angebot", text: "Datenmigration (nach Angebot)", betrag: 0, abPreis: false, nachAngebot: true });
      } else {
        const srv = katalog.find((s) => schluesselNormalisieren(s.id) === key || schluesselNormalisieren(s.name) === key);
        if (srv && typeof srv.preis === "number") {
          posten.push({ art: "migration", id: srv.id, text: srv.name, betrag: srv.preis, abPreis: !!srv.abPreis });
        } else {
          hinweise.push(`Datenmigration „${migration}“: Preis nach Angebot.`);
          posten.push({ art: "migration", id: "migration_angebot", text: `Datenmigration (${migration}, nach Angebot)`, betrag: 0, abPreis: false, nachAngebot: true });
        }
      }
    }
  }

  for (const sid of services) {
    const key = schluesselNormalisieren(sid);
    const srv = katalog.find((s) => schluesselNormalisieren(s.id) === key || schluesselNormalisieren(s.name) === key);
    if (!srv) continue;
    if (posten.some((p) => p.id === srv.id)) continue;
    if (typeof srv.preis === "number") {
      posten.push({ art: "services", id: srv.id, text: srv.name, betrag: srv.preis, abPreis: !!srv.abPreis });
    } else {
      hinweise.push(`${srv.name}: Preis nach Angebot${srv.zusatz ? ` (${srv.zusatz})` : ""}.`);
      posten.push({ art: "services", id: srv.id, text: `${srv.name} (nach Angebot)`, betrag: 0, abPreis: false, nachAngebot: true });
    }
  }

  return { posten, hinweise };
}

const BEKANNTE_SONDERFUNKTIONEN = new Set([
  "T6", "R7", "R8",
  ...Object.keys(FUNKTION_MINDESTTARIF),
]);

/** Ermittelt alle über den Basis-Umfang hinaus angeforderten, bekannten Funktionen (inkl. Qualifikationsbedarf). */
function benoetigteFunktionenErmitteln(qualifikationsbedarf, gewuenschteFunktionen, v) {
  const funktionen = new Set();
  for (const raw of textListe(gewuenschteFunktionen)) {
    const key = raw === "T6" || raw === "R7" || raw === "R8" ? raw : schluesselNormalisieren(raw);
    if (!key || PROTOTYP_SCHLUESSEL.has(key) || PROTOTYP_SCHLUESSEL.has(raw)) continue;
    const bekannt = BEKANNTE_SONDERFUNKTIONEN.has(key) || Boolean(v && v.funktionen && Object.hasOwn(v.funktionen, key));
    if (bekannt) funktionen.add(key);
  }
  if (qualifikationsbedarf === true) {
    funktionen.add("qualifikationsmanagement");
  } else {
    for (const raw of textListe(qualifikationsbedarf)) {
      const key = schluesselNormalisieren(raw);
      if (QUALIFIKATIONS_STUFEN_AB_BUSINESS.has(key)) {
        funktionen.add(key === "ablauf" ? "qualifikation_ablauf" : (key === "fachkraftquote" ? "fachkraftquote" : "qualifikationsmanagement"));
      }
    }
  }
  return [...funktionen];
}

/** Baut die Leistungsliste eines Tarifs aus server/lib/leistungen.mjs + Tarifgrenzen. */
function leistungenFuerTarif(v, t, kostenloseBL = 1) {
  const basisZeilen = tarifLeistungen(t.id, t.paketeInklusive || 0, true, undefined, v.funktionen);
  const rahmen = [];
  if (t.id === "individual") {
    rahmen.push("Individuelle Kapazitäten für Mitarbeitende, Standorte und Planer");
    if (kostenloseBL > 0) {
      rahmen.push(`${kostenloseBL === 1 ? "1. Betriebsleitung" : `${kostenloseBL} Betriebsleitungen`} kostenlos (zählt nicht gegen die Großkundenschwelle)`);
    } else {
      rahmen.push("Betriebsleitungen gemäß Override als Planer gezählt (0 kostenlos)");
    }
    rahmen.push("Persönliche Konditionen auf Anfrage");
  } else {
    rahmen.push(`Bis ${t.maxMitarbeiter} aktive Mitarbeitende (Wachstumsschutz: ${t.wachstumsschutzToleranzProzent ?? 10} % bis ${t.wachstumsschutzMaxMitarbeiter ?? t.maxMitarbeiter} MA für ${t.wachstumsschutzTage ?? 69} Tage)`);
    rahmen.push(`${t.standorteInklusive} ${t.standorteInklusive === 1 ? "Standort" : "Standorte"} inklusive (weitere Standorte ${v.zusatzStandort} € netto/Monat)`);
    rahmen.push(`${t.planerInklusive} Planer inklusive (weitere Planer ${v.zusatzPlaner} € netto/Monat)`);
    if (kostenloseBL > 0) {
      rahmen.push(`${kostenloseBL === 1 ? "1. Betriebsleitung" : `${kostenloseBL} Betriebsleitungen`} kostenlos (nicht gegen die ${PLANER_SCHWELLE_INDIVIDUAL - 1}/${PLANER_SCHWELLE_INDIVIDUAL}-Planer-Schwelle gezählt; weitere BL ${v.zusatzBetriebsleiter ?? v.zusatzPlaner} € netto/Monat)`);
    } else {
      rahmen.push(`Betriebsleitungen gemäß Override als Planer gezählt (0 kostenlos; je BL ${v.zusatzBetriebsleiter ?? v.zusatzPlaner} € netto/Monat)`);
    }
    if (t.paketeInklusive > 0) {
      rahmen.push(`${t.paketeInklusive} Branchenpakete nach Wahl inklusive (Anrechnung bis ${v.inklusivAnrechnung ?? 99} € je Platz, keine Doppelberechnung)`);
    }
    rahmen.push("Kostenlose Selbsteinrichtung");
  }
  const liste = [...rahmen];
  for (const z of basisZeilen) {
    if (!liste.includes(z)) liste.push(z);
  }
  return liste;
}

/**
 * Berechnet die vollständige, deterministische Tarifempfehlung (rein, frontend-kompatibel).
 *
 * @param {object} [eingabe]
 * @param {string} [eingabe.unternehmensart="einzelbetrieb"]
 * @param {string} [eingabe.branche="sonstiges"]
 * @param {number} [eingabe.mitarbeiter=0]
 * @param {number} [eingabe.standorte=1]
 * @param {number[]} [eingabe.standortPersonen]
 * @param {number} [eingabe.planer=1]
 * @param {number} [eingabe.betriebsleitungen=0]
 * @param {number} [eingabe.betriebsleiter] Alias für betriebsleitungen
 * @param {string} [eingabe.organisationsstruktur="zentral"]
 * @param {string[]|string} [eingabe.schichtmodelle=[]]
 * @param {boolean|string|string[]} [eingabe.qualifikationsbedarf=false]
 * @param {string[]} [eingabe.gewuenschteFunktionen=[]]
 * @param {string[]} [eingabe.branchenpakete]
 * @param {string[]} [eingabe.addons=[]]
 * @param {string|null} [eingabe.kiStufe=null]
 * @param {string|null} [eingabe.kiIntensitaet=null]
 * @param {string} [eingabe.supportStufe="standard"]
 * @param {string|boolean|null} [eingabe.einrichtung="selbst"]
 * @param {string|boolean|null} [eingabe.migration=null]
 * @param {string[]} [eingabe.services=[]]
 * @param {"monat"|"jahr"} [eingabe.zahlweise="monat"]
 * @param {boolean} [eingabe.istPilot=false]
 * @param {boolean|{ aktiv?: boolean, nummer?: number, seit?: string }|null} [eingabe.pilotRabatt=false]
 * @param {object|null} [eingabe.override=null]
 * @param {string} [eingabe.preisversion]
 * @param {string} [eingabe.stichtag]
 * @param {{ versionId?: string, stichtag?: string }} [opts]
 */
export function tarifEmpfehlen(eingabe = {}, opts = {}) {
  if (!eingabe || typeof eingabe !== "object" || Array.isArray(eingabe)) {
    throw new Error("Eingabe für tarifEmpfehlen muss ein Objekt sein.");
  }
  const versionId = typeof opts.versionId === "string" && opts.versionId.trim()
    ? opts.versionId.trim()
    : (typeof eingabe.preisversion === "string" && eingabe.preisversion.trim() ? eingabe.preisversion.trim() : AKTUELLE_PREISVERSION);
  const v = preisversion(versionId);

  const standortPersonen = Array.isArray(eingabe.standortPersonen) && eingabe.standortPersonen.length > 0
    ? eingabe.standortPersonen.map((x, idx) => ganzzahlNichtNegativ(x, 0, `standortPersonen[${idx}]`))
    : null;
  const standorte = standortPersonen
    ? standortPersonen.length
    : Math.max(1, ganzzahlNichtNegativ(eingabe.standorte, 1, "standorte"));
  const mitarbeiterFallback = standortPersonen ? standortPersonen.reduce((a, n) => a + n, 0) : 0;
  const mitarbeiter = ganzzahlNichtNegativ(eingabe.mitarbeiter, mitarbeiterFallback, "mitarbeiter");
  const planer = ganzzahlNichtNegativ(eingabe.planer, 1, "planer");
  const blRoh = eingabe.betriebsleitungen !== undefined ? eingabe.betriebsleitungen : eingabe.betriebsleiter;
  const betriebsleitungen = ganzzahlNichtNegativ(blRoh, 0, "betriebsleitungen");
  const zahlweise = eingabe.zahlweise === "jahr" ? "jahr" : "monat";
  const istPilot = eingabe.istPilot === true;
  const unternehmensart = typeof eingabe.unternehmensart === "string" && eingabe.unternehmensart.trim()
    ? eingabe.unternehmensart.trim()
    : "einzelbetrieb";
  const branche = typeof eingabe.branche === "string" && eingabe.branche.trim()
    ? eingabe.branche.trim()
    : "sonstiges";
  const organisationsstruktur = typeof eingabe.organisationsstruktur === "string" && eingabe.organisationsstruktur.trim()
    ? eingabe.organisationsstruktur.trim()
    : "zentral";
  const schichtmodelle = textListe(eingabe.schichtmodelle);
  const qualifikationsbedarf = eingabe.qualifikationsbedarf ?? false;
  const gewuenschteFunktionen = textListe(eingabe.gewuenschteFunktionen);
  const addonsRoh = textListe(eingabe.addons);
  const supportStufe = typeof eingabe.supportStufe === "string" && eingabe.supportStufe.trim()
    ? schluesselNormalisieren(eingabe.supportStufe)
    : "standard";
  const einrichtung = eingabe.einrichtung === undefined ? "selbst" : eingabe.einrichtung;
  const migration = eingabe.migration === undefined ? null : eingabe.migration;
  const services = textListe(eingabe.services);

  const stichtagExplizit = opts.stichtag !== undefined && opts.stichtag !== null
    ? opts.stichtag
    : (eingabe.stichtag !== undefined && eingabe.stichtag !== null ? eingabe.stichtag : undefined);
  const stichtagUngueltig = stichtagExplizit !== undefined && !datumGueltig(stichtagExplizit);
  const stichtag = stichtagUngueltig
    ? stichtagExplizit
    : (stichtagExplizit !== undefined ? stichtagExplizit : (v.gueltigAb || STANDARD_REFERENZ_STICHTAG));
  const stichtagGueltig = !stichtagUngueltig && datumGueltig(stichtag);
  const stichtagFuerFunktion = stichtagGueltig ? stichtag : (v.gueltigAb || STANDARD_REFERENZ_STICHTAG);

  const hinweise = [];
  const optionaleZusatzleistungen = [];
  if (stichtagUngueltig) {
    hinweise.push(`Ungültiger Stichtag „${String(stichtagExplizit)}“ — zeitgebundene Overrides und Pilotrabatte werden fail-closed nicht angewendet.`);
  }

  /* Override strikt bereinigen — Sicherheits- & Mandantengrenzen nie umgehbar! */
  const ovInfo = stichtagUngueltig && eingabe.override !== undefined && eingabe.override !== null
    ? { override: null, aktiv: false, ignoriert: true, blockierteFelder: [] }
    : overrideBereinigen(eingabe.override, stichtag);
  let ov = ovInfo.override;
  if (ovInfo.blockierteFelder.length > 0) {
    hinweise.push(`Unzulässige Override-Felder wurden aus Sicherheitsgründen ignoriert (${ovInfo.blockierteFelder.join(", ")}). Automatische Buchung und Tarifumstellung bleiben gesperrt.`);
  }
  if (ovInfo.ignoriert) {
    hinweise.push("Das angegebene Override ist außerhalb seines Gültigkeitszeitraums oder ungültig und wurde ignoriert.");
  }
  if (ov && ovInfo.aktiv) {
    hinweise.push(`Betreiber-Override aktiv${typeof ov.begruendung === "string" && ov.begruendung.trim() ? `: ${ov.begruendung.trim()}` : "."} Sicherheits- und Mandantengrenzen bleiben unverändert.`);
  }

  /* Branchenpakete zusammenstellen & alias-bereinigt deduplizieren */
  const paketeEingabe = Array.isArray(eingabe.branchenpakete) ? [...eingabe.branchenpakete] : [];
  const autoBranchenPaket = brancheZuPaket(branche, versionId) || brancheZuPaket(unternehmensart, versionId);
  if (autoBranchenPaket) paketeEingabe.push(autoBranchenPaket);
  if (paketeEingabe.length === 0 && schichtmodelle.some((s) => schluesselNormalisieren(s) === "komplexe_wechselschicht")) {
    paketeEingabe.push("komplexe_wechselschicht");
  }
  const { pakete: ausgewaehltePakete, unbekannt: unbekanntePakete } = paketeNormalisieren(v, paketeEingabe);
  for (const up of unbekanntePakete) {
    hinweise.push(`Unbekanntes Branchenpaket „${up}“ wurde nicht berechnet.`);
  }
  for (const pid of ausgewaehltePakete) {
    const meta = paketMeta(pid);
    if (!meta.buchbar) {
      hinweise.push(`Branchenpaket ${meta.label} (${v.pakete[pid]} € netto/Monat vorgesehen): Status „${meta.stufe}“ — derzeit noch nicht buchbar.`);
    }
  }

  /* Add-ons prüfen */
  const gueltigeAddons = [];
  let dediziertAngefragt = false;
  for (const raw of addonsRoh) {
    const key = schluesselNormalisieren(raw);
    if (!key || PROTOTYP_SCHLUESSEL.has(key) || !v.addons || !Object.hasOwn(v.addons, key)) continue;
    const addon = v.addons[key];
    if (addon.nachAngebot || addon.preis === null) {
      dediziertAngefragt = true;
      optionaleZusatzleistungen.push({
        art: "addon",
        id: addon.id,
        text: `${addon.name} (nach Angebot)`,
        betrag: 0,
        einmalig: false,
        abPreis: false,
        nachAngebot: true,
        buchbar: false,
        hinweis: "Individuelles Angebot erforderlich.",
      });
      hinweise.push(`${addon.name}: Preis nach Angebot — Kontakt empfohlen.`);
    } else if (!gueltigeAddons.includes(addon.id)) {
      gueltigeAddons.push(addon.id);
    }
  }
  if (gewuenschteFunktionen.some((f) => schluesselNormalisieren(f) === "dediziert") && !dediziertAngefragt) {
    dediziertAngefragt = true;
    const ded = v.addons && v.addons.dediziert;
    if (ded) {
      optionaleZusatzleistungen.push({
        art: "addon",
        id: ded.id,
        text: `${ded.name} (nach Angebot)`,
        betrag: 0,
        einmalig: false,
        nachAngebot: true,
        buchbar: false,
      });
      hinweise.push(`${ded.name}: Preis nach Angebot — Kontakt empfohlen.`);
    }
  }

  /* Support-Stufe prüfen (Blocker 1: Priority ist hart deaktiviert — inkl. Alias-Schreibweisen und override.supportPaket!) */
  let effSupport = "standard";
  let priorityAngefragt = false;
  const ovSupportRoh = ov && typeof ov.supportPaket === "string" ? ov.supportPaket : "";
  const supportIstPriority = istPrioritySupportId(eingabe.supportStufe) || istPrioritySupportId(supportStufe);
  const ovSupportIstPriority = istPrioritySupportId(ovSupportRoh);
  if (supportIstPriority || ovSupportIstPriority) {
    priorityAngefragt = true;
    const sup = Array.isArray(v.support) ? v.support.find((s) => istPrioritySupportId(s.id)) : null;
    optionaleZusatzleistungen.push({
      art: "support",
      id: "priority",
      text: "Priority-Support (derzeit nicht buchbar)",
      betrag: 0,
      einmalig: false,
      buchbar: false,
      hinweis: sup && sup.vorbehalt ? "Leistungsfähigkeit derzeit offen — noch nicht aktiv buchbar." : "Derzeit nicht aktiv buchbar.",
    });
    hinweise.push("Priority-Support ist derzeit noch nicht aktiv buchbar (Leistungsfähigkeit offen) und wurde nicht berechnet.");
    if (ov) {
      ov = { ...ov };
      delete ov.supportPaket;
      delete ov.supportPreis;
    }
  } else if (supportStufe && supportStufe !== "standard") {
    const sup = Array.isArray(v.support) ? v.support.find((s) => s.id === supportStufe && s.aktiv === true) : null;
    if (sup) {
      effSupport = sup.id;
    } else {
      hinweise.push(`Unbekannte Support-Stufe „${supportStufe}“ — Standard-Support angesetzt.`);
    }
  }

  /* KI / Intelligence auflösen */
  const { id: kiStufeAufgeloest, unbekannt: kiUnbekannt } = kiStufeAufloesen(v, eingabe.kiStufe, eingabe.kiIntensitaet);
  if (kiUnbekannt) {
    hinweise.push(`Unbekannte Intelligence-Stufe/Intensität „${kiUnbekannt}“ wurde nicht berechnet.`);
  }
  const kiEintrag = kiStufeAufgeloest ? v.intelligence.find((x) => x.id === kiStufeAufgeloest) : null;
  const kiEnterpriseAngefragt = Boolean(kiEintrag && kiEintrag.aufAnfrage);
  if (kiEnterpriseAngefragt) {
    hinweise.push(`${kiEintrag.name} (ab ${kiEintrag.preis} € netto/Monat): individuelles Kontingent auf Anfrage.`);
  }

  /* Pilotrabatt prüfen (nicht kumulierbar mit 10 % Jahresvorauszahlung; ungültige Nummern/Daten fail-closed!) */
  let pilotrabattObj = null;
  if (eingabe.pilotRabatt === true) {
    if (stichtagGueltig) {
      pilotrabattObj = { nummer: 1, seit: stichtag };
    }
  } else if (istSchlichtesObjekt(eingabe.pilotRabatt) && typeof eingabe.pilotRabatt === "object" && eingabe.pilotRabatt.aktiv !== false) {
    const pilotObj = eingabe.pilotRabatt;
    const nrRoh = Object.hasOwn(pilotObj, "nummer") ? pilotObj.nummer : undefined;
    const nr = nrRoh === undefined ? 1 : nrRoh;
    const seitRoh = Object.hasOwn(pilotObj, "seit") ? pilotObj.seit : undefined;
    const seitUngueltig = seitRoh !== undefined && (typeof seitRoh !== "string" || !datumGueltig(seitRoh));
    const seit = seitRoh !== undefined ? seitRoh : stichtag;
    if (!pilotrabattZulaessig(nr, v)) {
      hinweise.push(`Pilotrabatt abgelehnt: ungültige oder außerhalb des Kontingents liegende Pilotkundennummer (${String(nr)}; zulässig sind ganze Zahlen 1–${v.rabatte.pilot ? v.rabatte.pilot.hoechstKunden : 10}).`);
    } else if (seitUngueltig || !datumGueltig(seit)) {
      hinweise.push(`Pilotrabatt abgelehnt: ungültiges Startdatum (${String(seit)}).`);
    } else {
      pilotrabattObj = { nummer: nr, seit };
    }
  }

  /* Betriebsleitungen & Planer-Zählung (1. BL kostenlos, nicht gegen 15/16-Schwelle — außer per Override geändert!) */
  const kostenloseBLStandard = (tarifVon(v, "basis") || {}).kostenloseBetriebsleiter ?? 1;
  const kostenloseBL = ov && typeof ov.betriebsleiterInklusive === "number" && Number.isFinite(ov.betriebsleiterInklusive) && ov.betriebsleiterInklusive >= 0
    ? Math.round(ov.betriebsleiterInklusive)
    : kostenloseBLStandard;
  const zusatzBetriebsleitungen = Math.max(0, betriebsleitungen - kostenloseBL);
  const gezaehltePlaner = planer + zusatzBetriebsleitungen;
  if (betriebsleitungen > 0) {
    if (kostenloseBL === 0) {
      hinweise.push(`${zusatzBetriebsleitungen} Betriebsleitung(en) zählen durch Override als Planer (${gezaehltePlaner} gezählte Planer gesamt; 0 kostenlose Betriebsleitungen).`);
    } else {
      hinweise.push(
        zusatzBetriebsleitungen > 0
          ? `${kostenloseBL === 1 ? "1. Betriebsleitung" : `${kostenloseBL} Betriebsleitungen`} kostenlos (nicht gegen die ${PLANER_SCHWELLE_INDIVIDUAL - 1}/${PLANER_SCHWELLE_INDIVIDUAL}-Planer-Schwelle gezählt); ${zusatzBetriebsleitungen} weitere Betriebsleitung(en) zählen als Planer (${gezaehltePlaner} gezählte Planer gesamt).`
          : `${kostenloseBL === 1 ? "1. Betriebsleitung" : `${kostenloseBL} Betriebsleitungen`} kostenlos und nicht gegen die ${PLANER_SCHWELLE_INDIVIDUAL - 1}/${PLANER_SCHWELLE_INDIVIDUAL}-Planer-Schwelle gezählt (${gezaehltePlaner} gezählte Planer).`,
      );
    }
  }

  /* Schwellenwerte für Individual */
  const maSchwelle = typeof v.individuellAb.aktiveMitarbeiter === "number" ? v.individuellAb.aktiveMitarbeiter : 501;
  const planerSchwelle = typeof v.individuellAb.planer === "number" ? v.individuellAb.planer : PLANER_SCHWELLE_INDIVIDUAL;
  const benoetigteFunktionen = benoetigteFunktionenErmitteln(qualifikationsbedarf, gewuenschteFunktionen, v);
  const rangListe = TARIF_RANG_VOLL.filter((id) => !!tarifVon(v, id));
  const erzwungenerTarif = ov && typeof ov.tarifErzwungen === "string" && tarifVon(v, ov.tarifErzwungen) ? ov.tarifErzwungen : null;

  /* Hilfsfunktion: bewertet einen einzelnen Tarif über preisRechnen (override optional nur für Zieltarif!) */
  const bewerteTarif = (tarifId, ovFuerTarif) => {
    const t = tarifVon(v, tarifId);
    const istIndividual = tarifId === "individual";
    const effMaxMA = !istIndividual && ovFuerTarif && typeof ovFuerTarif.maxMitarbeiter === "number" && Number.isFinite(ovFuerTarif.maxMitarbeiter) && ovFuerTarif.maxMitarbeiter >= 0
      ? Math.round(ovFuerTarif.maxMitarbeiter)
      : t.maxMitarbeiter;
    const nichtZulaessigGruende = [];

    if (!istIndividual) {
      if (typeof effMaxMA === "number" && mitarbeiter > effMaxMA) {
        nichtZulaessigGruende.push(`${mitarbeiter} aktive Mitarbeitende überschreiten das Limit von ${effMaxMA} im Tarif ${t.name}.`);
      }
      if (gezaehltePlaner >= planerSchwelle) {
        nichtZulaessigGruende.push(`${gezaehltePlaner} gezählte Planer erreichen die Individual-Schwelle (ab ${planerSchwelle}).`);
      }
      /* Funktionsprüfung (§ 13: modulbezogene Pflichtfunktionen über Paket erlaubt, nie pauschales Business!) */
      for (const fn of benoetigteFunktionen) {
        const erlaubtDurchPreise = funktionErlaubtFuerBetrieb(
          versionId,
          { tarif: tarifId, pakete: ausgewaehltePakete },
          fn,
          { stichtag: stichtagFuerFunktion },
        );
        const sollRangId = Object.hasOwn(FUNKTION_MINDESTTARIF, fn) ? FUNKTION_MINDESTTARIF[fn] : null;
        const sollRang = sollRangId ? TARIF_RANG_VOLL.indexOf(sollRangId) : -1;
        const istRang = TARIF_RANG_VOLL.indexOf(tarifId);
        const erlaubtDurchTarif = sollRang >= 0 && istRang >= sollRang;
        if (!erlaubtDurchPreise && sollRangId && !erlaubtDurchTarif) {
          const sollName = (tarifVon(v, sollRangId) || {}).name || sollRangId;
          nichtZulaessigGruende.push(`Funktion „${fn}“ erfordert mindestens ${sollName}.`);
        }
      }
    }

    const zulaessig = nichtZulaessigGruende.length === 0;
    const rechnungMonat = preisRechnen(versionId, {
      tarif: tarifId,
      planer: istIndividual ? 0 : planer,
      betriebsleiter: istIndividual ? Math.min(1, betriebsleitungen) : betriebsleitungen,
      standorte: istIndividual ? 1 : standorte,
      ...(!istIndividual && standortPersonen ? { standortPersonen } : {}),
      aktiveMitarbeiter: mitarbeiter,
      pakete: istIndividual ? [] : ausgewaehltePakete,
      addons: istIndividual ? [] : gueltigeAddons,
      support: istIndividual ? "standard" : effSupport,
      intelligence: istIndividual ? null : kiStufeAufgeloest,
      zahlweise: istIndividual ? "monat" : zahlweise,
      pilotrabatt: istIndividual ? null : pilotrabattObj,
      stichtag: stichtagGueltig ? stichtag : undefined,
      override: ovFuerTarif,
    });
    const rechnungOhneRabatt = preisRechnen(versionId, {
      tarif: tarifId,
      planer: istIndividual ? 0 : planer,
      betriebsleiter: istIndividual ? Math.min(1, betriebsleitungen) : betriebsleitungen,
      standorte: istIndividual ? 1 : standorte,
      ...(!istIndividual && standortPersonen ? { standortPersonen } : {}),
      aktiveMitarbeiter: mitarbeiter,
      pakete: istIndividual ? [] : ausgewaehltePakete,
      addons: istIndividual ? [] : gueltigeAddons,
      support: istIndividual ? "standard" : effSupport,
      intelligence: istIndividual ? null : kiStufeAufgeloest,
      zahlweise: "monat",
      pilotrabatt: null,
      stichtag: stichtagGueltig ? stichtag : undefined,
      override: ovFuerTarif ? { ...ovFuerTarif, jahresrabattProzent: undefined, sonderrabattProzent: undefined, rabattProzent: undefined } : null,
    });

    const effPaketeInkl = !istIndividual
      ? (ovFuerTarif && typeof ovFuerTarif.paketeInklusive === "number" ? ovFuerTarif.paketeInklusive : (t.paketeInklusive || 0))
      : 0;
    const inklusivPakete = istIndividual
      ? ausgewaehltePakete.map((id) => {
        const meta = paketMeta(id);
        return {
          id,
          label: meta.label,
          listenPreis: v.pakete[id],
          anrechnung: 0,
          restbetrag: 0,
          status: "auf Anfrage",
          buchbar: meta.buchbar,
          stufe: meta.stufe,
        };
      })
      : inklusivPaketeAuswaehlen(v, ausgewaehltePakete, {
        inklPakete: effPaketeInkl,
        inklusivPakete: ovFuerTarif && Array.isArray(ovFuerTarif.inklusivAuswahl) ? ovFuerTarif.inklusivAuswahl : null,
      }).posten.map((p) => {
        const meta = paketMeta(p.id);
        const enthaltenIn = p.status.startsWith("in ") ? p.status.replace(/^in\s+|\s+enthalten$/g, "") : null;
        return {
          id: p.id,
          label: meta.label,
          listenPreis: p.preis,
          anrechnung: typeof p.anrechnung === "number" ? p.anrechnung : 0,
          restbetrag: p.betrag,
          status: p.status,
          buchbar: meta.buchbar,
          stufe: meta.stufe,
          ...(enthaltenIn ? { enthaltenIn } : {}),
        };
      });

    /* Rabatt- & Jahresberechnung über jahresVorauszahlungBerechnen (keine Kumulierung, keine Rabattzeile bei Individual!) */
    const rabattBasisCent = rechnungMonat.posten
      .filter((p) => !p.einmalig && rabattfaehig(v, p.art))
      .reduce((sum, p) => sum + zuCent(p.betrag), 0);
    const nichtRabattCent = rechnungMonat.posten
      .filter((p) => !p.einmalig && !rabattfaehig(v, p.art))
      .reduce((sum, p) => sum + zuCent(p.betrag), 0);

    let jahrNetto = null;
    let effektiverMonatBeiJahr = null;
    let rabattJahr = 0;
    let rabattMonat = 0;
    let rabattArt = null;
    let rabattProzent = 0;
    let jahresVergleich = null;

    if (!istIndividual) {
      if (rechnungMonat.kostenlosesKonto || rechnungMonat.freimonatAngewendet || rechnungMonat.festpreisAngewendet) {
        jahrNetto = (zuCent(rechnungMonat.gesamt) * 12) / 100;
        effektiverMonatBeiJahr = rechnungMonat.gesamt;
      } else if (rechnungMonat.rabatt && rechnungMonat.rabatt.prozent > 0) {
        rabattArt = rechnungMonat.rabatt.art;
        rabattProzent = rechnungMonat.rabatt.prozent;
        rabattMonat = rechnungMonat.rabatt.betrag;
        const jv = jahresVorauszahlungBerechnen(rabattBasisCent / 100, rabattProzent);
        jahrNetto = (zuCent(jv.jahresNetto) + nichtRabattCent * 12) / 100;
        effektiverMonatBeiJahr = (zuCent(jv.effektiverMonatsNetto) + nichtRabattCent) / 100;
        rabattJahr = jv.rabattBetrag;
      } else {
        jahrNetto = (zuCent(rechnungMonat.gesamt) * 12) / 100;
        effektiverMonatBeiJahr = rechnungMonat.gesamt;
      }

      /* Optionaler Vergleich für 10 % Jahresvorauszahlung (nur ohne Festpreis/Freimonat/kostenloses Konto) */
      if (!rechnungMonat.kostenlosesKonto && !rechnungMonat.freimonatAngewendet && !rechnungMonat.festpreisAngewendet) {
        const jvBasis = jahresVorauszahlungBerechnen(
          rabattBasisCent / 100,
          ovFuerTarif && typeof ovFuerTarif.jahresrabattProzent === "number" ? ovFuerTarif.jahresrabattProzent : (v.rabatte.jahresvorauszahlungProzent || 0),
        );
        jahresVergleich = {
          rabattProzent: jvBasis.rabattProzent,
          jahrNetto: (zuCent(jvBasis.jahresNetto) + nichtRabattCent * 12) / 100,
          rabattJahr: jvBasis.rabattBetrag,
          effektiverMonatNetto: (zuCent(jvBasis.effektiverMonatsNetto) + nichtRabattCent) / 100,
        };
      }
    }

    return {
      grundtarif: tarifId,
      tarifName: (ovFuerTarif && typeof ovFuerTarif.tarifName === "string" && ovFuerTarif.tarifName && tarifId === erzwungenerTarif) ? ovFuerTarif.tarifName : t.name,
      tarif: t,
      abPreis: Boolean(t.abPreis),
      zulaessig,
      grundNichtZulaessig: nichtZulaessigGruende.length ? nichtZulaessigGruende.join(" ") : null,
      monatNetto: rechnungMonat.gesamt,
      monatNettoOhneRabatt: rechnungOhneRabatt.gesamt,
      jahrNetto,
      effektiverMonatBeiJahr,
      rabattJahr,
      rabattMonat,
      rabattArt,
      rabattProzent,
      jahresVergleich,
      inklusivPakete,
      posten: rechnungMonat.posten,
      postenOhneRabatt: rechnungOhneRabatt.posten,
      kontaktEmpfohlen: istIndividual,
    };
  };

  /* Alle zulässigen Grundtarife systematisch zum regulären Listenpreis durchrechnen.
     `override.maxMitarbeiter` gilt nur für den gezielten/erzwungenen Tarif bzw. zur Erweiterung kleinerer Tarife —
     höhere Standardtarife werden niemals pauschal beschnitten. */
  const bewertungen = rangListe.map((tarifId) => {
    const t = tarifVon(v, tarifId);
    const ovMaxGilt = ov && typeof ov.maxMitarbeiter === "number"
      && (tarifId === erzwungenerTarif || (!erzwungenerTarif && typeof t.maxMitarbeiter === "number" && ov.maxMitarbeiter > t.maxMitarbeiter));
    return bewerteTarif(tarifId, ovMaxGilt ? { maxMitarbeiter: ov.maxMitarbeiter } : null);
  });

  /* Gewinner ermitteln */
  const zulaessigeStandard = bewertungen.filter((b) => b.grundtarif !== "individual" && b.zulaessig);
  const individualEintrag = bewertungen.find((b) => b.grundtarif === "individual");
  const erzwingung = erzwungenerTarif ? bewertungen.find((b) => b.grundtarif === erzwungenerTarif) : null;
  const istIndividualPflicht = mitarbeiter >= maSchwelle
    || gezaehltePlaner >= planerSchwelle
    || zulaessigeStandard.length === 0;

  let gewaehltBasis;
  if (erzwingung) {
    gewaehltBasis = erzwingung;
  } else if (istIndividualPflicht) {
    gewaehltBasis = individualEintrag;
  } else {
    /* Systematisch den günstigsten zulässigen Tarif wählen; bei Gleichstand den größeren Tarif (mehr Kapazität). */
    gewaehltBasis = [...zulaessigeStandard].sort((a, b) => {
      const diff = zuCent(a.monatNetto) - zuCent(b.monatNetto);
      if (diff !== 0) return diff;
      return TARIF_RANG_VOLL.indexOf(b.grundtarif) - TARIF_RANG_VOLL.indexOf(a.grundtarif);
    })[0];
  }

  /* Preis-Overrides gelten gezielt für den empfohlenen/erzwungenen Tarif — Listenpreise der Alternativen bleiben unverfälscht. */
  const gewaehlt = ov ? bewerteTarif(gewaehltBasis.grundtarif, ov) : gewaehltBasis;

  const kontaktEmpfohlen = gewaehlt.grundtarif === "individual"
    || dediziertAngefragt
    || kiEnterpriseAngefragt
    || priorityAngefragt;

  /* Einmalige Kosten über preisRechnen (damit Overrides auf einrichtungsgebuehr/migrationskosten wirken) */
  const einmalAufgeloest = einmalLeistungenAufloesen(v, gewaehlt.grundtarif, einrichtung, migration, services);
  hinweise.push(...einmalAufgeloest.hinweise);
  const einmalRechnung = einmalAufgeloest.posten.length > 0
    ? preisRechnen(versionId, {
      tarif: gewaehlt.grundtarif,
      planer: 0,
      standorte: 1,
      aktiveMitarbeiter: 0,
      einmalig: einmalAufgeloest.posten.map((p) => ({
        art: p.art,
        id: p.id,
        text: p.text,
        betrag: p.betrag,
      })),
      stichtag: stichtagGueltig ? stichtag : undefined,
      override: ov ? {
        einrichtungsgebuehr: ov.einrichtungsgebuehr,
        migrationskosten: ov.migrationskosten,
        stundensaetze: ov.stundensaetze,
        kostenloseLeistungen: ov.kostenloseLeistungen,
      } : null,
    })
    : { posten: [] };

  const einmalPosten = einmalRechnung.posten
    .filter((p) => p.einmalig === true)
    .map((p, idx) => {
      const quelle = /** @type {{ abPreis?: boolean, nachAngebot?: boolean }} */ (einmalAufgeloest.posten[idx] || {});
      return {
        art: p.art,
        id: p.id,
        text: p.text,
        betrag: p.betrag,
        abPreis: Boolean(quelle.abPreis),
        ...(quelle.nachAngebot ? { nachAngebot: true } : {}),
      };
    });
  const einmalKosten = einmalPosten.reduce((sum, p) => sum + zuCent(p.betrag), 0) / 100;

  /* Erforderliche vs. optionale Zusatzleistungen trennen */
  const erforderlicheZusatzleistungen = [];
  for (const p of gewaehlt.posten) {
    if (p.art === "grund") continue;
    if (p.art === "standort" || p.art === "planer" || p.art === "betriebsleiter") {
      erforderlicheZusatzleistungen.push({
        art: p.art,
        text: p.text,
        ...(p.menge !== undefined ? { menge: p.menge } : {}),
        ...(p.einzel !== undefined ? { einzel: p.einzel } : {}),
        betrag: p.betrag,
      });
    } else if (p.art === "paket" && p.betrag > 0) {
      const meta = paketMeta(p.id);
      erforderlicheZusatzleistungen.push({
        art: "paket",
        id: p.id,
        text: p.status === "angerechnet" ? `${meta.label} (Restbetrag nach Anrechnung)` : `Branchenpaket ${meta.label}`,
        betrag: p.betrag,
        buchbar: meta.buchbar,
        stufe: meta.stufe,
      });
    } else if (p.art === "intelligence" || p.art === "support" || p.art === "addon" || p.art === "creditZusatzpaket" || p.art === "creditNachbuchung" || p.art === "sonderposition") {
      optionaleZusatzleistungen.push({
        art: p.art,
        ...(p.id ? { id: p.id } : {}),
        text: p.text,
        betrag: p.betrag,
        ...(p.credits !== undefined ? { credits: p.credits } : {}),
        einmalig: false,
        ...(p.art === "intelligence" && kiEnterpriseAngefragt ? { abPreis: true, nachAngebot: true } : {}),
      });
    }
  }

  if (gewaehlt.grundtarif === "individual") {
    for (const pid of ausgewaehltePakete) {
      const meta = paketMeta(pid);
      optionaleZusatzleistungen.push({
        art: "paket",
        id: pid,
        text: `Branchenpaket ${meta.label} (im Einzelangebot)`,
        betrag: 0,
        einmalig: false,
        nachAngebot: true,
        buchbar: meta.buchbar,
        stufe: meta.stufe,
      });
    }
    if (kiEintrag) {
      optionaleZusatzleistungen.push({
        art: "intelligence",
        id: kiEintrag.id,
        text: `${kiEintrag.name} (im Einzelangebot)`,
        betrag: 0,
        ...(kiEintrag.credits !== null && kiEintrag.credits !== undefined ? { credits: kiEintrag.credits } : {}),
        einmalig: false,
        nachAngebot: true,
      });
    }
  }
  const standardTestTage = istPilot ? TESTPHASE_PILOT_TAGE : (v.testbetrieb ? v.testbetrieb.tage : TESTPHASE_REGULAER_TAGE);
  const testphaseTage = ov && typeof ov.testTage === "number" && Number.isInteger(ov.testTage) && ov.testTage >= 0 && ov.testTage <= 365
    ? ov.testTage
    : standardTestTage;

  const postenText = (p) => (p.art === "paket" ? `Branchenpaket ${paketMeta(p.id).label}` : (p.text || p.id || p.art));

  const pilotFreiArten = new Set(["grund", "paket", "intelligence"]);
  let preisWaehrendTestphaseCent = 0;
  const kostenlosEnthalten = [];
  const separatBestellteZusatzleistungen = [];

  for (const p of gewaehlt.posten) {
    if (p.einmalig) continue;
    if (istPilot) {
      if (pilotFreiArten.has(p.art)) {
        if (p.art === "grund") kostenlosEnthalten.push(`Grundtarif ${gewaehlt.tarifName}`);
        else if (p.art === "paket") kostenlosEnthalten.push(`Branchenpaket ${paketMeta(p.id).label}`);
        else if (p.art === "intelligence") kostenlosEnthalten.push(`${postenText(p)} (inkl. regulärem Kontingent${p.credits ? `: ${p.credits} Einheiten` : ""})`);
      } else if (p.betrag > 0) {
        preisWaehrendTestphaseCent += zuCent(p.betrag);
        separatBestellteZusatzleistungen.push({
          art: p.art,
          ...(p.id ? { id: p.id } : {}),
          text: postenText(p),
          betrag: p.betrag,
          einmalig: false,
        });
      }
    } else if (p.art === "grund") {
      kostenlosEnthalten.push(`Grundtarif ${gewaehlt.tarifName}`);
    } else if (p.betrag > 0) {
      preisWaehrendTestphaseCent += zuCent(p.betrag);
      separatBestellteZusatzleistungen.push({
        art: p.art,
        ...(p.id ? { id: p.id } : {}),
        text: postenText(p),
        betrag: p.betrag,
        einmalig: false,
      });
    }
  }
  for (const ep of einmalPosten) {
    if (ep.betrag > 0 || ep.nachAngebot) {
      separatBestellteZusatzleistungen.push({
        art: ep.art,
        id: ep.id,
        text: ep.text,
        betrag: ep.betrag,
        einmalig: true,
        ...(ep.abPreis ? { abPreis: true } : {}),
        ...(ep.nachAngebot ? { nachAngebot: true } : {}),
      });
    }
  }

  const preisWaehrendTestphase = preisWaehrendTestphaseCent / 100;
  const testphaseRegel = istPilot
    ? `Pilotphase (${testphaseTage} Tage): Grundtarif, ausgewählte Branchenpakete und ausgewähltes Intelligence-Paket inkl. regulärem Kontingent komplett kostenlos. Separat bestellte Einmal- und Zusatzleistungen werden transparent ausgewiesen.`
    : `Reguläre Testphase (${testphaseTage} Tage): Ausschließlich der Grundtarif ist kostenlos. Zusatz-Branchenpakete, Intelligence, Zusatzstandorte, Zusatzplaner, Support sowie Einrichtung und Migration sind ab Buchung kostenpflichtig.`;

  /* Nicht-Kumulierbarkeit von Rabatten transparent erläutern (einheitlich auf äußeres kontaktEmpfohlen prüfen!) */
  let rabattHinweis = null;
  const jvProzent = ov && typeof ov.jahresrabattProzent === "number" ? ov.jahresrabattProzent : (v.rabatte.jahresvorauszahlungProzent || 0);
  if (!kontaktEmpfohlen && zahlweise === "jahr" && pilotrabattObj && v.rabatte.pilot) {
    rabattHinweis = `Keine Rabattkombination: Pilotrabatt (${v.rabatte.pilot.prozent} %) und Jahresvorauszahlung (${jvProzent} %) werden nicht kumuliert — es gilt ausschließlich der höhere Rabatt (${gewaehlt.rabattProzent} %).`;
    hinweise.push(rabattHinweis);
  } else if (kontaktEmpfohlen) {
    hinweise.push(
      gewaehlt.grundtarif === "individual"
        ? `Individual-Angebot ab ${individualEintrag.tarif.grund} € netto/Monat auf Anfrage — keine Standardrabattzeile.`
        : "Individuelles Angebot / Kontakt empfohlen — keine Standardrabattzeile.",
    );
  }

  /* Wachstumsschutz-Hinweis (aus server/lib/preise.mjs) */
  if (gewaehlt.grundtarif !== "individual" && typeof gewaehlt.tarif.wachstumsschutzTage === "number") {
    hinweise.push(`Wachstumsschutz: ${gewaehlt.tarif.wachstumsschutzTage} Tage mit ${gewaehlt.tarif.wachstumsschutzToleranzProzent ?? 10} % Toleranz (bis ${gewaehlt.tarif.wachstumsschutzMaxMitarbeiter} MA) — keine automatische Tarifumstellung.`);
  }
  hinweise.push("Unverbindliche Empfehlung — keine automatische Buchung und keine automatische Tarifumstellung.");

  const effMonatNetto = kontaktEmpfohlen ? gewaehlt.monatNettoOhneRabatt : gewaehlt.monatNetto;

  /* Begründung formulieren (einheitlich unrabattiert bei äußerem kontaktEmpfohlen!) */
  let begruendung;
  if (erzwingung) {
    begruendung = `Tarif ${gewaehlt.tarifName} wurde per Betreiber-Override vorgegeben.`;
  } else if (gewaehlt.grundtarif === "individual") {
    const gruende = [];
    if (mitarbeiter >= maSchwelle) gruende.push(`${mitarbeiter} aktive Mitarbeitende (ab ${maSchwelle} MA Individual)`);
    if (gezaehltePlaner >= planerSchwelle) gruende.push(`${gezaehltePlaner} gezählte Planer (ab ${planerSchwelle} Planern Individual; 1. BL nicht mitgezählt)`);
    if (!gruende.length) gruende.push("Anforderungen außerhalb der Standardtarife");
    begruendung = `Individual empfohlen (ab ${gewaehlt.tarif.grund} € netto/Monat, Preis auf Anfrage): ${gruende.join(" und ")}.`;
  } else {
    const proAlt = bewertungen.find((b) => b.grundtarif === "pro");
    const proAltMonat = proAlt ? (kontaktEmpfohlen ? proAlt.monatNettoOhneRabatt : proAlt.monatNetto) : null;
    const zusatzStandorte = Math.max(0, standorte - gewaehlt.tarif.standorteInklusive);
    const zusatzPlanerAnzahl = Math.max(0, planer - gewaehlt.tarif.planerInklusive);
    if (gewaehlt.grundtarif === "basis" && (zusatzStandorte > 0 || zusatzPlanerAnzahl > 0) && proAlt && proAltMonat !== null && effMonatNetto < proAltMonat) {
      const teile = [];
      if (zusatzStandorte > 0) teile.push(`${zusatzStandorte} Zusatzstandort${zusatzStandorte === 1 ? "" : "e"}`);
      if (zusatzPlanerAnzahl > 0) teile.push(`${zusatzPlanerAnzahl} Zusatzplaner`);
      begruendung = `${gewaehlt.tarifName} + ${teile.join(" + ")} (${rundeEuro(effMonatNetto)} € netto/Monat) ist günstiger als ${proAlt.tarifName} (${rundeEuro(proAltMonat)} € netto/Monat) — Ersparnis ${rundeEuro(proAltMonat - effMonatNetto)} €/Monat bei ${mitarbeiter} MA, ${standorte} Standorten und ${planer} Planern.`;
    } else if (gewaehlt.grundtarif === "pro" && mitarbeiter <= (tarifVon(v, "basis").maxMitarbeiter || 0) && benoetigteFunktionen.length > 0) {
      begruendung = `${gewaehlt.tarifName} empfohlen, da angeforderte Funktionen (${benoetigteFunktionen.join(", ")}) über den Basis-Umfang hinausgehen.`;
    } else {
      begruendung = `${gewaehlt.tarifName} ist der günstigste zulässige Tarif für ${mitarbeiter} MA, ${standorte} ${standorte === 1 ? "Standort" : "Standorte"} und ${gezaehltePlaner} gezählte Planer`
        + `${ausgewaehltePakete.length ? ` inkl. optimierter Anrechnung von ${ausgewaehltePakete.length} Branchenpaket(en)` : ""}.`;
    }
  }

  /* Alternativen berechnen (bei äußerem kontaktEmpfohlen durchgängig ohne Rabatt / ohne jahrNetto) */
  const alternativen = bewertungen
    .filter((b) => b.grundtarif !== gewaehlt.grundtarif)
    .map((b) => {
      const altMonat = kontaktEmpfohlen ? b.monatNettoOhneRabatt : b.monatNetto;
      const altJahr = kontaktEmpfohlen ? null : b.jahrNetto;
      let ersparnisMonatNetto = null;
      if (b.zulaessig) {
        ersparnisMonatNetto = (zuCent(altMonat) - zuCent(effMonatNetto)) / 100;
      }
      return {
        grundtarif: b.grundtarif,
        tarifName: b.tarifName,
        abPreis: b.abPreis,
        zulaessig: b.zulaessig,
        grundNichtZulaessig: b.grundNichtZulaessig,
        monatNetto: altMonat,
        monatNettoOhneRabatt: b.monatNettoOhneRabatt,
        jahrNetto: altJahr,
        ersparnisMonatNetto,
        kontaktEmpfohlen: b.kontaktEmpfohlen,
        inklusivPakete: b.inklusivPakete,
        begruendung: b.zulaessig
          ? (ersparnisMonatNetto !== null && ersparnisMonatNetto > 0
            ? `${b.tarifName} kostet ${rundeEuro(ersparnisMonatNetto)} € netto/Monat mehr als die Empfehlung.`
            : (b.grundtarif === "individual"
              ? `Individuelles Angebot ab ${b.tarif.grund} € netto/Monat auf Anfrage.`
              : `Alternative im Tarif ${b.tarifName}.`))
          : b.grundNichtZulaessig,
      };
    })
    .sort((a, b) => {
      if (a.zulaessig !== b.zulaessig) return a.zulaessig ? -1 : 1;
      if (a.kontaktEmpfohlen !== b.kontaktEmpfohlen) return a.kontaktEmpfohlen ? 1 : -1;
      return zuCent(a.monatNetto) - zuCent(b.monatNetto);
    });

  const empfehlung = {
    grundtarif: gewaehlt.grundtarif,
    tarifName: gewaehlt.tarifName,
    abPreis: gewaehlt.abPreis,
    begruendung,
    enthalteneLeistungen: leistungenFuerTarif(v, gewaehlt.tarif, kostenloseBL),
    inklusivPakete: gewaehlt.inklusivPakete,
    erforderlicheZusatzleistungen,
    optionaleZusatzleistungen,
    monatNetto: effMonatNetto,
    monatNettoOhneRabatt: gewaehlt.monatNettoOhneRabatt,
    jahrNetto: kontaktEmpfohlen ? null : gewaehlt.jahrNetto,
    effektiverMonatBeiJahr: kontaktEmpfohlen ? null : gewaehlt.effektiverMonatBeiJahr,
    rabattJahr: kontaktEmpfohlen ? 0 : gewaehlt.rabattJahr,
    rabattMonat: kontaktEmpfohlen ? 0 : gewaehlt.rabattMonat,
    rabattArt: kontaktEmpfohlen ? null : gewaehlt.rabattArt,
    rabattProzent: kontaktEmpfohlen ? 0 : gewaehlt.rabattProzent,
    rabattHinweis,
    jahresVergleich: kontaktEmpfohlen ? null : gewaehlt.jahresVergleich,
    einmalKosten,
    einmalPosten,
    preisWaehrendTestphase,
    testphaseTage,
    testphaseRegel,
    testphaseDetails: {
      modus: istPilot ? "pilot" : "regulaer",
      tage: testphaseTage,
      kostenlosEnthalten,
      sofortKostenpflichtigMonatNetto: preisWaehrendTestphase,
      separatBestellteZusatzleistungen,
    },
    preisNachTestphase: effMonatNetto,
    kontaktEmpfohlen,
    hinweise,
    kennzahlen: {
      mitarbeiter,
      standorte,
      planer,
      betriebsleitungen,
      kostenloseBetriebsleitungen: kostenloseBL,
      zusatzBetriebsleitungen,
      gezaehltePlaner,
      wachstumsschutzTage: gewaehlt.tarif.wachstumsschutzTage ?? 69,
      wachstumsschutzMaxMitarbeiter: gewaehlt.tarif.wachstumsschutzMaxMitarbeiter ?? null,
    },
    posten: gewaehlt.posten,
    overrideAktiv: ovInfo.aktiv,
    overrideIgnoriert: ovInfo.ignoriert,
  };

  return {
    empfehlung,
    alternativen,
    keineAutoBuchung: true,
    buchungAktiv: false,
    autoTarifumstellung: false,
    preisversion: v.id,
    eingaben: {
      unternehmensart,
      branche,
      mitarbeiter,
      standorte,
      ...(standortPersonen ? { standortPersonen } : {}),
      planer,
      betriebsleitungen,
      organisationsstruktur,
      schichtmodelle,
      qualifikationsbedarf,
      gewuenschteFunktionen,
      branchenpakete: ausgewaehltePakete,
      addons: gueltigeAddons,
      kiStufe: kiStufeAufgeloest,
      supportStufe: effSupport,
      einrichtung,
      migration,
      services,
      zahlweise,
      istPilot,
    },
  };
}

export default tarifEmpfehlen;
