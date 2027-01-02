/* ==========================================================================
   DATENSCHUTZLAUF — Aufbewahrungsfristen auf dem Server, nach festem Plan

   Die Fristen eines Betriebs (plandatenMonate, stammdatenMonate,
   gruendeMonate) setzt server/lib/aufbewahrung.mjs um — bis November 2026
   aber nur, wenn jemand in der Oberfläche auf „Löschlauf ausführen" drückte.
   Öffnete die Leitung die Seite nie, blieb alles liegen: Artikel 17 Abs. 1
   lit. a DSGVO verlangt die Löschung, nicht die Möglichkeit dazu (Art. 5
   Abs. 1 lit. e, Speicherbegrenzung).

   Dieser Lauf macht es auf dem Server, einmal am Tag, für jeden Betrieb
   jedes Raums — mit derselben reinen Rechnung (raeumen), die auch die
   Vorschau in der Oberfläche benutzt. Dazu gehören zwei Dinge, die die
   Oberfläche nie erreichte:

   In-App-Sicherungen (sicherung:<raum>:…) sind Kopien des Bestands —
   samt allem, was die Fristen längst gelöscht haben. Sie werden nach
   festem Plan ausgedünnt (sicherungsPlan): je Kontingent bleiben die
   zwanzig neuesten immer, danach eine je Tag für 14 Tage, eine je Woche
   bis 90 Tage, nichts älter als 90 Tage. Ausnahme S-3 (Betreiberentscheidung
   Datensicherung 2026-12-03): Sicherungen vor dem Datenschutzlauf sind eine
   eigene Kategorie, je betroffenem Betrieb nur dieser Betrieb, höchstens
   7 Tage (VORLAUF_TAGE), ohne Verlängerung. Die Langzeitsicherung außer Haus
   regelt BETRIEB-SICHERUNG (restic), nicht diese Ablage.

   Die Spur (centric-spur, Protokoll) wird nach 30 Tagen gelöscht
   (schutz.mjs, spurAufraeumen). Durchgesetzt wird das täglich und
   unabhängig vom Modus dieses Laufs in spurfrist.mjs (RECHT-1 R-06);
   Schritt 4 unten bleibt, ist aber derselbe, idempotente Aufruf.

   Sicherheitsgurte (Review WP-26):

   - Schalter CENTRIC_DATENSCHUTZLAUF: „aus", „vorschau" (Vorgabe) oder „an".
     In der Vorschau wird gerechnet, protokolliert und im Vermerk berichtet,
     aber nichts gelöscht — beim ersten Ausrollen löscht der Lauf nichts,
     bevor ihn jemand bewusst einschaltet.
   - Fristen werden vor jeder Rechnung geprüft (aufbewahrungFehler). Ein
     Betrieb mit ungültigen Werten wird übersprungen und gemeldet — nie mit
     einem Ersatzwert gelöscht. Plan-, Zeit- und Stempeldaten haben eine
     harte Untergrenze von 24 Monaten (aufbewahrung.mjs, stichtage).
   - Vor jedem löschenden Schreiben eine automatische Sicherung des alten
     Stands — wie beim PUT, wenn ein Bestand auffällig schrumpft. Ein
     Zurückspielen schickt den Betrieb erneut durch den Löschlauf
     (sicherungen.mjs, betriebWiederherstellen); Gelöschtes kommt so nicht
     zurück.
   - Nie zweimal gleichzeitig: Ein zweiter Aufruf, während einer läuft, wird
     übersprungen (in diesem Prozess; mehr als einen Prozess je Ablage gibt
     es nicht, prozesssperre.mjs).

   Geschrieben wird jeder Raum unter seiner Sperre und mit dem
   Schreibjournal (bestand.mjs) — ein Abbruch mittendrin hinterlässt einen
   alten oder einen neuen Stand, keinen halben. Gelesen wird streng: Ein
   Raum mit unlesbarer Datei wird übersprungen und gemeldet, nicht „ohne die
   Lücke" geschrieben. Was geschah, steht im Protokoll und im Vermerk
   datenschutzlauf:letzter.
   ========================================================================== */

import { demoFriststatus } from "./demo-friststatus.mjs";
import { erstelleErstfreigabeHinweis } from "./s9-erstfreigabe-vorlage.mjs";
import { createHash } from "node:crypto";
import { planhistorieNachfuehren } from "./planhistorie.mjs";
import { rueckmeldungenNachfuehren } from "./rueckmeldung.mjs";
import { nachweiseNachfuehren, nachweiseLesen } from "./einsatz-nachweis-ablage.mjs";
import { vorschau, berichtstext, aufbewahrungFehler, aufbewahrungSperrenCodes, sperrenAktivFuerKlasse, stichtage, kalenderTagGueltig } from "./aufbewahrung.mjs";
/* F23 (a), W183: raeumen mit kontrolliertem Standort-Schritt (ohne Schalter dasselbe wie aufbewahrung.mjs). */
import { raeumen } from "./standortloeschung.mjs";
import { bereichsprotokollAnonymePseudonymisieren } from "./modulschreibwege.mjs";
import { bestandLesenStreng, bestandKernLesenStreng, bestandSchreiben, unterRaumsperre } from "./bestand.mjs";
import { kontingent, sicherungAnlegen, betriebsSicherung, VORLAUF_DURCH, VORLAUF_TAGE } from "./sicherungen.mjs";
import { protokoll, spurAufraeumen } from "./schutz.mjs";
import {
  LOESCHREGELN,
  loeschtRegel,
  gesperrteArten,
  vorlaeufigeRegeln,
  regelStatus,
  regelRegister,
  regelnFuer,
  mandantMitRegelfristen,
  aufbewahrungNachRaeumen,
} from "./loeschregeln.mjs";
import { regelregisterWirksam, wirksameRegeln, registerAnkerLesen } from "./regelregister.mjs";
import { registerLesen } from "./regelregister-ablage.mjs";
import { heuteBerlin } from "./zeiterfassung.mjs";
import { altlinksBereinigen } from "./kalender-altlinks.mjs";
import { testansprueche } from "./provisionierung.mjs";
import { dublettenAufraeumen } from "./dublettenpruefung.mjs";
import { personAnonymisiertBereinigen } from "./versand.mjs";
import { standEntfernen } from "./aenderungsstand.mjs";
import { loeschwegKontrolliertAn } from "./schalter.mjs";
import { raumFreigabe } from "./loeschbuch.mjs";
import { kontoIdSchluessel, raummitgliedSchluessel } from "./accounts.mjs";
import { istDemoStand } from "./einwilligung.mjs";
import {
  DEMO_AUFBEWAHRUNG_TAGE,
  demoLoeschungFreigegeben,
  istGeteilterDemoraum,
  istIndividuelleDemoRegistrierung,
} from "./demo-registrierung.mjs";
export { DEMO_AUFBEWAHRUNG_TAGE };

export const VERMERK = "datenschutzlauf:letzter";
const TAG_MS = 86400000;
/* Modus und Leser liegen in aufbewahrung.mjs: Auch das Zurückspielen einer
   Sicherung (sicherungen.mjs) richtet sich danach (N-3), und sicherungen.mjs
   wird von hier eingebunden — kein Kreis. */
import { DATENSCHUTZ_MODI, datenschutzModus } from "./aufbewahrung.mjs";
import { vermerkBereinigen } from "./fehlertext.mjs";
export const MODI = DATENSCHUTZ_MODI;
export const modusAusUmgebung = datenschutzModus;

/** Der feste Plan für In-App-Sicherungen. */
export const SICHERUNGS_PLAN = Object.freeze({ neuesteBehalten: 20, taeglichTage: 14, woechentlichTage: 90, hoechstalterTage: 90 });
/** Variante 1 (Betreiberentscheidung 01.01.2027): auch die 20 neuesten dürfen 30 Tage nicht überschreiten — außer der letzten prüfbar verwendbaren Sicherung. */
export const SICHERUNGS_PLAN_VARIANTE_1 = Object.freeze({ neuesteBehalten: 20, taeglichTage: 14, woechentlichTage: 18, hoechstalterTage: 30, neuesteDeckeltHoechstalter: true });

const planObjektGueltig = (/** @type {any} */ p) => !!p && typeof p === "object" && !Array.isArray(p)
  && Number.isInteger(p.neuesteBehalten) && p.neuesteBehalten >= 1
  && Number.isFinite(p.taeglichTage) && p.taeglichTage >= 0
  && Number.isFinite(p.woechentlichTage) && p.woechentlichTage >= 0
  && Number.isFinite(p.hoechstalterTage) && p.hoechstalterTage >= 1;

const istExaktPlanVariante1 = (/** @type {any} */ p) => !!p && typeof p === "object"
  && p.neuesteBehalten === SICHERUNGS_PLAN_VARIANTE_1.neuesteBehalten
  && p.taeglichTage === SICHERUNGS_PLAN_VARIANTE_1.taeglichTage
  && p.woechentlichTage === SICHERUNGS_PLAN_VARIANTE_1.woechentlichTage
  && p.hoechstalterTage === SICHERUNGS_PLAN_VARIANTE_1.hoechstalterTage
  && p.neuesteDeckeltHoechstalter === true;

const istExaktPlanIst = (/** @type {any} */ p) => !!p && typeof p === "object"
  && p.neuesteBehalten === SICHERUNGS_PLAN.neuesteBehalten
  && p.taeglichTage === SICHERUNGS_PLAN.taeglichTage
  && p.woechentlichTage === SICHERUNGS_PLAN.woechentlichTage
  && p.hoechstalterTage === SICHERUNGS_PLAN.hoechstalterTage
  && p.neuesteDeckeltHoechstalter !== true;

/**
 * Wählt den wirksamen Plan für In-App-Sicherungen anhand von `CENTRIC_RESTIC_STAFFEL` (S-9 Block 6.1):
 * leer/nicht gesetzt → `SICHERUNGS_PLAN` (90 T. / 20 neueste, Vorgabe);
 * `"variante1"` → `SICHERUNGS_PLAN_VARIANTE_1` (30 T. gedeckelt, 14 T. täglich, 18 T. wöchentlich,
 * letzte brauchbare Sicherung geschützt mit Alarm). Unbekannte Werte fallen fail-closed auf
 * `SICHERUNGS_PLAN` zurück (keine stille Verkürzung).
 * @param {string | undefined} [roh]
 * @returns {{ staffel: "ist" | "variante1", gewahlterPlan: Record<string, any>, grund: string, ungueltig?: boolean }}
 */
export function sicherungsplanAusUmgebung(roh = process.env.CENTRIC_RESTIC_STAFFEL) {
  const norm = typeof roh === "string" ? roh.trim().toLowerCase() : "";
  if (!norm) {
    return {
      staffel: "ist",
      gewahlterPlan: { ...SICHERUNGS_PLAN },
      grund: "CENTRIC_RESTIC_STAFFEL nicht gesetzt (dokumentierter Standard 90 Tage / 20 neueste)",
    };
  }
  if (norm === "variante1") {
    return {
      staffel: "variante1",
      gewahlterPlan: { ...SICHERUNGS_PLAN_VARIANTE_1 },
      grund: "CENTRIC_RESTIC_STAFFEL=variante1 (S-9 Block 6.1: max. 30 Tage, 14 T. täglich, 18 T. wöchentlich; letzte brauchbare Sicherung geschützt)",
    };
  }
  return {
    staffel: "ist",
    gewahlterPlan: { ...SICHERUNGS_PLAN },
    grund: "Unbekannter Wert in CENTRIC_RESTIC_STAFFEL — fail-closed auf Standard (90 Tage / 20 neueste), keine stille Verkürzung",
    ungueltig: true,
  };
}

/**
 * @param {any} uebergeben
 * @param {string | undefined} [umgebung]
 * @returns {{ staffel: "ist" | "variante1" | "benutzerdefiniert", gewahlterPlan: Record<string, any>, quelle: string, grund: string, ungueltig: boolean }}
 */
function sicherungsplanEntscheiden(uebergeben, umgebung = process.env.CENTRIC_RESTIC_STAFFEL) {
  if (uebergeben !== undefined && uebergeben !== null) {
    if (!planObjektGueltig(uebergeben)) {
      return {
        staffel: "ist",
        gewahlterPlan: { ...SICHERUNGS_PLAN },
        quelle: "option-ungueltig",
        grund: "Ungültige sicherungsplan-Option — fail-closed auf Standard (90 Tage / 20 neueste), keine stille Verkürzung",
        ungueltig: true,
      };
    }
    const istV1 = istExaktPlanVariante1(uebergeben);
    const istIst = istExaktPlanIst(uebergeben);
    return {
      staffel: istV1 ? "variante1" : (istIst ? "ist" : "benutzerdefiniert"),
      gewahlterPlan: { ...uebergeben },
      quelle: "option",
      grund: istV1
        ? "Explizite sicherungsplan-Option (Variante 1: max. 30 Tage, 14 T. täglich, 18 T. wöchentlich; letzte brauchbare Sicherung geschützt)"
        : (istIst
          ? "Explizite sicherungsplan-Option (Standard 90 Tage / 20 neueste)"
          : "Explizite sicherungsplan-Option"),
      ungueltig: false,
    };
  }
  const ausEnv = sicherungsplanAusUmgebung(umgebung);
  return {
    staffel: ausEnv.staffel,
    gewahlterPlan: ausEnv.gewahlterPlan,
    quelle: ausEnv.ungueltig ? "umgebung-ungueltig" : (ausEnv.staffel === "variante1" ? "umgebung" : "vorgabe"),
    grund: ausEnv.grund,
    ungueltig: Boolean(ausEnv.ungueltig),
  };
}

const sicherungExplizitUnbrauchbar = (meta) => !!meta && typeof meta === "object"
  && (meta.verwendbar === false || meta.beschaedigt === true || meta.pruefstatus === "defekt" || meta.integritaet === "fehler");
const sicherungNachweislichVerwendbar = (meta) => !!meta && typeof meta === "object"
  && (meta.verwendbar === true || meta.integritaet === "ok" || meta.pruefstatus === "verified" || meta.pruefstatus === "geprueft");

/** Wann entstand eine Sicherung? Metadaten zuerst, sonst die Marke (JJJJ-MM-TT-…). Ungültige Kalendertage (z. B. 2025-02-29) gelten als unbekannt. */
function zeitVon(e) {
  if (e && e.meta && typeof e.meta.zeit === "string") {
    const tag = /^\d{4}-\d{2}-\d{2}/.exec(e.meta.zeit);
    if (tag && kalenderTagGueltig(tag[0])) {
      const z = Date.parse(e.meta.zeit);
      if (Number.isFinite(z)) return z;
    }
  }
  const m = /^(\d{4}-\d{2}-\d{2})-(\d{2})-(\d{2})-(\d{2})/.exec(String(e && e.marke));
  return m && kalenderTagGueltig(m[1]) ? Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`) : NaN;
}

/**
 * Welche In-App-Sicherungen fallen nach dem festen Plan weg?
 * Eingabe: [{ key, marke, meta }]. Die zwanzig neuesten je Kontingent
 * bleiben immer — auch wenn sie älter als 90 Tage sind: Ein Betrieb, der
 * lange keine Sicherung angelegt hat, soll nicht ohne jede dastehen.
 * Ohne erkennbares Alter bleibt eine Sicherung ebenfalls liegen (und wird
 * gemeldet) — lieber behalten als raten.
 *
 * T-15 (Z-03): `aelterAlsHoechstalter` nennt jede Sicherung, die älter als
 * `hoechstalterTage` ist — ob der Plan sie wegnimmt oder als eine der neuesten
 * ihres Kontingents behält (`behaltenTrotzAlter`). Nur zur Anzeige: In der
 * Vorschau wird gezählt und berichtet, gelöscht wird weiter nur `weg` und nur
 * im Modus „an“.
 * @param {any} eintraege
 * @param {Date} [jetzt]
 * @param {any} [plan]
 * @returns {{ weg: string[], ohneAlter: string[], aelterAlsHoechstalter: string[], behaltenTrotzAlter: string[], letzteVerwendbareGeschuetzt: string[], letzteVerwendbareGesichert: boolean | null, alterWarnung: boolean }}
 */
export function sicherungsPlan(eintraege, jetzt = new Date(), plan = SICHERUNGS_PLAN) {
  const t = jetzt.getTime();
  const weg = [];
  const ohneAlter = [];
  const aelterAlsHoechstalter = [];
  const behaltenTrotzAlter = [];
  const letzteVerwendbareGeschuetzt = [];
  /** @type {boolean | null} */
  let letzteVerwendbareGesichert = null;
  let alterWarnung = false;
  const deckeltHoechstalter = plan && plan.neuesteDeckeltHoechstalter === true;
  const schuetzeLetzte = deckeltHoechstalter && plan.letzteVerwendbareSchuetzen !== false;
  const nachKontingent = new Map();
  for (const e of eintraege) {
    const zeit = zeitVon(e);
    if (!Number.isFinite(zeit)) { ohneAlter.push(e.key); continue; }
    const k = kontingent(e.meta);
    /* S-3: Vorlaufkopien nur nach ihrer eigenen Frist — keine andere Regel hält sie länger. */
    if (k === "vorlauf") {
      const alterTage = (t - zeit) / TAG_MS;
      if (alterTage > VORLAUF_TAGE) { weg.push(e.key); if (alterTage > plan.hoechstalterTage) aelterAlsHoechstalter.push(e.key); }
      continue;
    }
    if (!nachKontingent.has(k)) nachKontingent.set(k, []);
    nachKontingent.get(k).push({ ...e, zeit });
  }
  for (const liste of nachKontingent.values()) {
    liste.sort((a, b) => b.zeit - a.zeit);
    let geschuetztKey = null;
    if (schuetzeLetzte) {
      const nichtDefekt = liste.filter((e) => !sicherungExplizitUnbrauchbar(e.meta));
      const ausdruecklich = nichtDefekt.find((e) => sicherungNachweislichVerwendbar(e.meta)) || null;
      /* Unverifizierte Sicherungen gelten nie als nachweislich verwendbar; die neueste nicht-defekte
         Sicherung bleibt dennoch vor Löschung geschützt, mit expliziter Warnung. */
      const gewaehlt = ausdruecklich || nichtDefekt[0] || null;
      geschuetztKey = gewaehlt ? gewaehlt.key : null;
      if (liste.length > 0) {
        if (!ausdruecklich) letzteVerwendbareGesichert = false;
        else if (letzteVerwendbareGesichert === null) letzteVerwendbareGesichert = true;
      }
      if (!ausdruecklich && liste.some((e) => (t - e.zeit) / TAG_MS > plan.hoechstalterTage)) {
        alterWarnung = true;
      }
    }
    const tage = new Set();
    const wochen = new Set();
    liste.forEach((e, i) => {
      const alterTage = (t - e.zeit) / TAG_MS;
      if (alterTage > plan.hoechstalterTage) aelterAlsHoechstalter.push(e.key);
      if (deckeltHoechstalter) {
        if (alterTage > plan.hoechstalterTage) {
          if (schuetzeLetzte && e.key === geschuetztKey) {
            behaltenTrotzAlter.push(e.key);
            letzteVerwendbareGeschuetzt.push(e.key);
            alterWarnung = true;
            return;
          }
          weg.push(e.key);
          return;
        }
        if (i < plan.neuesteBehalten) return;
      } else {
        if (i < plan.neuesteBehalten) { if (alterTage > plan.hoechstalterTage) behaltenTrotzAlter.push(e.key); return; }
        if (alterTage > plan.hoechstalterTage) { weg.push(e.key); return; }
      }
      if (alterTage <= plan.taeglichTage) {
        const tag = new Date(e.zeit).toISOString().slice(0, 10);
        if (tage.has(tag)) weg.push(e.key); else tage.add(tag);
        return;
      }
      if (alterTage <= plan.woechentlichTage) {
        const woche = Math.floor(e.zeit / (7 * TAG_MS));
        if (wochen.has(woche)) weg.push(e.key); else wochen.add(woche);
        return;
      }
      weg.push(e.key);
    });
  }
  return { weg, ohneAlter, aelterAlsHoechstalter, behaltenTrotzAlter, letzteVerwendbareGeschuetzt, letzteVerwendbareGesichert, alterWarnung };
}

let laeuft = false;

/**
 * Der tägliche Lauf.
 * @param {object} store  Ablage „centric"
 * S-8: Gelöscht wird nur, was an einer bestätigten Regel hängt (loeschregeln.mjs); Vorläufiges wird gezählt und als
 * zurückgehalten vermerkt (`zurueckgehalten`, `sicherungenZurueckgehalten`, `regelnVorlaeufig`). `regeln` nur für Prüfungen.
 * @param {{ jetzt?: Date, spur?: boolean, modus?: string, regeln?: Record<string, any>, register?: any, anker?: any, registerWirksam?: boolean, loeschwirkungFreigegeben?: boolean, pfeffer?: string, sicherungsplan?: any, abbruch?: () => boolean }} [o]  modus: aus | vorschau | an
 */
export async function datenschutzLauf(store, {
  jetzt = new Date(),
  spur = true,
  modus = modusAusUmgebung(),
  regeln = LOESCHREGELN,
  register = null,
  anker = null,
  registerWirksam = undefined,
  loeschwirkungFreigegeben = undefined,
  pfeffer = undefined,
  sicherungsplan = undefined,
  abbruch = () => false,
} = {}) {
  const planAuswahl = sicherungsplanEntscheiden(sicherungsplan);
  const vermerk = { zeit: jetzt.toISOString(), modus, uebersprungen: false, raeume: 0, geaendert: [],
    faellig: [], sicherungenGeloescht: 0, sicherungenFaellig: 0, sicherungenOhneAlter: 0,
    /* T-15: In-App-Sicherungen älter als gewahlterPlan.hoechstalterTage (Vorgabe 90, Variante 1: 30) — gezählt in jedem Modus;
       davon behalten, weil sie zu den neuesten ihres Kontingents gehören oder die letzte brauchbare Sicherung sind. */
    sicherungenAelterHoechstalter: 0, sicherungenAelterHoechstalterBehalten: 0,
    sicherungenLetzteGeschuetzt: 0, sicherungenAlterWarnung: false,
    sicherungsplanAuswahl: {
      staffel: planAuswahl.staffel,
      gewahlterPlan: { ...planAuswahl.gewahlterPlan },
      quelle: planAuswahl.quelle,
      grund: planAuswahl.grund,
      ...(planAuswahl.ungueltig ? { ungueltig: true } : {}),
    },
    feeddatenGeloescht: 0, feeddatenFaellig: 0, abbilderGeloescht: 0, abbilderFaellig: 0,
    fehler: planAuswahl.ungueltig ? [{ raum: null, grund: planAuswahl.grund }] : [],
    /* S-8: Regeln, die heute vorläufig sind; je Betrieb, was an ihnen hängt und deshalb bleibt. */
    regelnVorlaeufig: vorlaeufigeRegeln(regeln, heuteBerlin(jetzt)), zurueckgehalten: [], sicherungenZurueckgehalten: 0,
    /* W200 (A-8 „Nachweis … Regel“): je Regel der Tafel Name, Kennung und Status an diesem Tag — keine Personendaten. */
    regelnStand: Object.entries(regeln || {}).map(([name, r]) => ({ name, regelId: r && r.regelId ? String(r.regelId) : null,
      status: regelStatus(r, heuteBerlin(jetzt)) })),
    /* W205 (A-8): Laufzeitregister der Regelfreigaben (Lesemodell, loeschregeln.mjs regelRegister). */
    regelRegister: regelRegister(regeln, heuteBerlin(jetzt)),
    feeddatenZurueckgehalten: 0, abbilderZurueckgehalten: 0,
    /* W87 F16: gesperrte Kalender-Altlinks 90 Tage nach dem Stichtag (kalender-altlinks.mjs). */
    kalenderAltlinksBereinigt: 0, kalenderAltlinksFaellig: 0, kalenderAltlinksZurueckgehalten: 0,
    /* W205 (A-8): Anspruchsvermerke der Testbetriebe nach 12 Monaten (provisionierung.mjs). */
    testanspruchGeloescht: 0, testanspruchFaellig: 0, testanspruchZurueckgehalten: 0,
    /* W23-08 (B-08 / Beschluss Nr. 83): 14-Tage-Vorschau individuell erzeugter Demodaten (strikt vorschau). */
    demoAltDaten: null,
    /* S-9 (§11): Konsolidierte Erstfreigabe-Kurzfassung (nur Zähler und Flags, keine Personendaten). */
    s9ErstfreigabeHinweis: null };
  if (modus === "aus") return { ...vermerk, uebersprungen: true };
  if (laeuft) return { ...vermerk, uebersprungen: true };
  laeuft = true;
  try {
    return await lauf(store, { jetzt, spur, modus, vermerk, regeln, register, anker, registerWirksam, loeschwirkungFreigegeben, pfeffer, sicherungsplan, planAuswahl, abbruch });
  } finally { laeuft = false; }
}

async function lauf(store, {
  jetzt,
  spur,
  modus,
  vermerk,
  regeln,
  register = null,
  anker = null,
  registerWirksam = undefined,
  loeschwirkungFreigegeben = undefined,
  pfeffer = undefined,
  sicherungsplan = undefined,
  planAuswahl = undefined,
  abbruch = () => false,
}) {
  const effektivePlanAuswahl = planAuswahl || sicherungsplanEntscheiden(sicherungsplan);
  const gewahlterPlan = effektivePlanAuswahl.gewahlterPlan;
  let sicherungenGesamt = 0;
  let sicherungenAelter30Tage = 0;
  let sicherungenAelter90Tage = 0;
  let sicherungenAlterWarnung = false;
  let sicherungenLetzteOk = true;
  const heute = heuteBerlin(jetzt);
  const loeschen = modus === "an";
  const rrWirksam = registerWirksam !== undefined ? Boolean(registerWirksam) : regelregisterWirksam();
  let registerStand = register;
  let ankerStand = anker;
  if (rrWirksam && registerStand === null) {
    const gel = await registerLesen(store, { mitAnker: true });
    if (gel.ok === false) throw new Error(`Regelregister nicht lesbar (${gel.grund})`);
    registerStand = gel.register;
    if (ankerStand === null) ankerStand = await registerAnkerLesen();
  }
  const aktiveRegeln = wirksameRegeln(regeln, registerStand, heute, {
    wirksam: rrWirksam,
    loeschwirkungFreigegeben,
    anker: ankerStand,
    pfeffer,
  });
  vermerk.regelnVorlaeufig = vorlaeufigeRegeln(aktiveRegeln, heute);
  vermerk.regelnStand = Object.entries(aktiveRegeln || {}).map(([name, r]) => ({
    name,
    regelId: r && r.regelId ? String(r.regelId) : null,
    status: regelStatus(r, heute),
  }));
  vermerk.regelRegister = regelRegister(aktiveRegeln, heute);
  const gesperrt = gesperrteArten(aktiveRegeln, heute);
  const quellenRegeln = regelnFuer(aktiveRegeln);
  const darf = (/** @type {string} */ n) => loeschtRegel(aktiveRegeln, n, heute);
  if (abbruch()) { vermerk.abgebrochen = true; return vermerk; }
  let kerne = [];
  try { kerne = (await store.list({ prefix: "kern:" })).blobs.map((b) => b.key.slice("kern:".length)); }
  catch (e) { vermerk.fehler.push({ raum: null, grund: `Kerne: ${String((e && e.message) || e).slice(0, 160)}` }); }

  for (const raum of kerne) {
    if (abbruch()) { vermerk.abgebrochen = true; break; }
    vermerk.raeume += 1;
    try {
      /* W20: Vor schreibender/löschender Verarbeitung je Raum die Löschbuch-Raumsperre prüfen (fail-closed überspringen). */
      const freigabe = await raumFreigabe(store, raum, { ms: jetzt.getTime() });
      if (freigabe.frei === false) {
        const grund = `Löschbuch-Raumsperre (${freigabe.grund}) — übersprungen`;
        vermerk.fehler.push({ raum, grund });
        await protokoll("loeschlauf", "system", "fehler", `${raum}: ${grund}`);
        continue;
      }
      await unterRaumsperre(raum, async () => {
        /* 1. Aufbewahrung je Betrieb */
        const g = await bestandLesenStreng(store, raum);
        if (g && g.bestand && Array.isArray(g.bestand.mandanten)) {
          const berichte = [];
          const mandanten = [];
          const nachweisZiele = [];
          for (const m of g.bestand.mandanten) {
            if (!m || typeof m !== "object" || !Array.isArray(m.personen)) { mandanten.push(m); continue; }
            /* Ungültige Fristen: überspringen und melden — nie mit einem
               Ersatzwert löschen (fail-closed, Review WP-26 H1). */
            const ungueltig = aufbewahrungFehler(m.aufbewahrung)
              || (Object.hasOwn(m, "loeschsperren") && m.loeschsperren !== undefined && !Array.isArray(m.loeschsperren)
                ? "Aufbewahrung: loeschsperren muss eine Liste sein." : null);
            if (ungueltig) {
              vermerk.fehler.push({ raum, betrieb: m.id, grund: ungueltig });
              await protokoll("loeschlauf", "system", "fehler", `${raum}/${m.id}: ${ungueltig} — übersprungen`);
              mandanten.push(m);
              continue;
            }
            /* N08C: Nachweise verlängerter Einsätze liegen neben dem Bestand — auch dran, wenn dort nichts fällig ist. */
            nachweisZiele.push(m);
            const mLauf = mandantMitRegelfristen(m, aktiveRegeln);
            const plan = vorschau(mLauf, heute, { gesperrt, regeln: quellenRegeln });
            /* S-8: was nur an vorläufigen Regeln hängt — gezählt, nicht gelöscht. */
            if (gesperrt.size) {
              const frei = vorschau(mLauf, heute, { regeln: quellenRegeln });
              const z = { raum, betrieb: m.id, planSumme: frei.planSumme - plan.planSumme, personen: frei.personen.length - plan.personen.length,
                gruende: frei.gruende - plan.gruende, planerRueckgaengig: frei.planerRueckgaengig - plan.planerRueckgaengig };
              if (z.planSumme + z.personen + z.gruende + z.planerRueckgaengig > 0) vermerk.zurueckgehalten.push(z);
            }
            if (plan.moduldatenZurueckgehalten || plan.modulprotokollZurueckgehalten)
              vermerk.zurueckgehalten.push({ raum, betrieb: m.id, moduldaten: plan.moduldatenZurueckgehalten, modulprotokoll: plan.modulprotokollZurueckgehalten });
            /* W200 (A-8): Übergaben und Dienstbuch an der vorläufigen Regel AUFB-UEBERGABE-01 — nur die Zahl. */
            if (plan.uebergabenZurueckgehalten) vermerk.zurueckgehalten.push({ raum, betrieb: m.id, uebergaben: plan.uebergabenZurueckgehalten });
            /* W200 (A-8): Lohnunterlagen an der vorläufigen Regel AUFB-LOHN-01 — nur die Zahl. */
            if (plan.lohnunterlagenZurueckgehalten) vermerk.zurueckgehalten.push({ raum, betrieb: m.id, lohnunterlagenZurueckgehalten: plan.lohnunterlagenZurueckgehalten });
            if (plan.gesamt === 0) { mandanten.push(m); continue; }
            if (!loeschen) {
              const text = berichtstext(plan);
              vermerk.faellig.push({ raum, betrieb: m.id, bericht: text });
              await protokoll("loeschlauf", "system", "vorschau", `${raum}/${m.id}: fällig — ${text}`);
              mandanten.push(m);
              continue;
            }
            /* F23 (d), W179: Mit CENTRIC_LOESCHWEG_KONTROLLIERT steht die Sperrmenge (S-8) am Betrieb und damit im Löschbuch
               (`ohne`): Das Nachspielen nach einer Wiederherstellung löscht dann nicht mehr als dieser Lauf. */
            /* F23 (a), W183: Standort-Ergebnisse mit Prüfvermerk und neu gebundener Prüfsumme abgeschlossener Monate (gleicher Schalter). */
            const geraeumtRoh = raeumen(mLauf, heute, { gesperrt, regeln: quellenRegeln, sperrVermerk: loeschwegKontrolliertAn(), standortKontrolliert: loeschwegKontrolliertAn() });
            const geraeumt = mLauf === m ? geraeumtRoh : { ...geraeumtRoh, mandant: aufbewahrungNachRaeumen(geraeumtRoh.mandant, m) };
            /* Anonymisierte Personen: Personenbezug im Bereichsprotokoll nur noch pseudonym (Art. 17, A4 bleibt). */
            const ps = bereichsprotokollAnonymePseudonymisieren(geraeumt.mandant);
            const mandant = ps.mandant, bericht = geraeumt.bericht;
            /* L-12: ohne Serverschlüssel kein Pseudonym (auflösbar) — nichts geändert, als Befund gemeldet (nur die Zahl). */
            if (ps.offen) {
              const grund = `Bereichsprotokoll: ${ps.offen} Stellen anonymisierter Personen nicht pseudonymisiert — CENTRIC_PFEFFER fehlt`;
              vermerk.fehler.push({ raum, betrieb: m.id, grund });
              await protokoll("loeschlauf", "system", "fehler", `${raum}/${m.id}: ${grund}`);
            }
            berichte.push({ m, mandant, bericht });
            mandanten.push(mandant);
          }
          /* N08C: Was bei den Nachweisen fällig ist (Stand dieses Laufs, neu Anonymisierte), steht vor dem Löschen fest —
             der Betrieb wird dann gesichert, auch wenn am Bestand selbst nichts zu löschen ist. */
          const nachweisArbeit = [];
          for (const m of nachweisZiele) {
            const stand = mandanten.find((x) => x && x.id === m.id) || m;
            const standMitFrist = mandantMitRegelfristen(stand, aktiveRegeln);
            const halteCodes = aufbewahrungSperrenCodes(stand, heute);
            const fristTag = darf("plandaten") && !halteCodes.has("plan") ? heute : null;
            const r = await nachweiseNachfuehren(store, raum, standMitFrist, { fristTag, zaehlen: true });
            if (r.entfernt || r.geleert) nachweisArbeit.push({ m, stand: standMitFrist, fristTag, r });
          }
          const zuSichern = loeschen ? [...new Set([...berichte.map((x) => x.m), ...nachweisArbeit.map((x) => x.m)])] : [];
          if (zuSichern.length) {
            /* Schutzsicherung vor dem löschenden Schreiben — wie im PUT-Pfad
               bei auffälligem Verlust (daten.mjs). Sie ist der Rückweg: Scheitert
               sie, wird in diesem Raum nichts gelöscht (Betreiberentscheidung
               2026-11-26, A). Der Raum steht mit Grund im Vermerk und im
               Protokoll „loeschlauf“; zusätzlich eine Zeile der Art „fehler“,
               die die Betreiber-Lage zeigt. Die übrigen Räume laufen weiter.
               Der Eintrag im Vermerk trägt art „sicherung“: /gesund (loeschlauf)
               warnt darauf — Fristfehler und andere Einträge nicht (Review #586 B-2).
               Nur der Fehlercode, keine Meldung mit Dateipfad. */
            /* S-3: begrenzt — je betroffenem Betrieb nur dieser Betrieb (umfang „betrieb“, Rückweg über betriebAusSicherung),
               nicht der ganze Raum; eigene Kategorie mit höchstens VORLAUF_TAGE Tagen (sicherungsPlan). */
            try {
              for (const m of zuSichern)
                await sicherungAnlegen(store, raum, betriebsSicherung(g.bestand, { betrieb: m },
                  { stand: g.stand, jetzt, einsatzNachweise: await nachweiseLesen(store, raum, m.id) }),
                  { jetzt, metadata: { zeit: jetzt.toISOString(), durch: VORLAUF_DURCH, automatisch: "ja", vorlauf: "datenschutzlauf",
                    mandantId: String(m.id) } });
            } catch (e) {
              const code = String((e && /** @type {any} */ (e).code) || "Fehler").slice(0, 40);
              await protokoll("fehler", "system", "datenschutzlauf", `${raum}: Sicherung fehlgeschlagen, Änderung nicht durchgeführt (${code})`);
              throw Object.assign(new Error(`Sicherung fehlgeschlagen, Änderung nicht durchgeführt (${code})`), { sicherung: true });
            }
          }
          if (berichte.length) {
            const erg = await bestandSchreiben(store, raum, { ...g.bestand, mandanten },
              { erwarteterStand: g.stand, durch: "Löschlauf (Aufbewahrungsfristen)", sperrVermerk: true });
            if (!erg.ok) throw new Error("Konflikt beim Schreiben");
            for (const { m, mandant, bericht } of berichte) {
              const text = berichtstext(bericht);
              vermerk.geaendert.push({ raum, betrieb: m.id, bericht: text });
              await protokoll("loeschlauf", "system", "erfolg", `${raum}/${m.id}: ${text}`);
              /* E-9, Review-Folgepunkt N4: Bestätigung und offener Code anonymisierter Personen sofort weg. */
              const vorher = new Set(m.personen.filter((p) => p && p.anonym !== true).map((p) => String(p.id)));
              for (const p of Array.isArray(mandant && mandant.personen) ? mandant.personen : [])
                if (p && p.anonym === true && vorher.has(String(p.id))) {
                  await personAnonymisiertBereinigen(store, raum, { ...g.bestand, mandanten }, m.id, p.id);
                  await standEntfernen(store, raum, p.id, m.id);   // WP-I24: Stand „zuletzt gesehen“ der Änderungsübersicht
                }
            }
          }
          for (const { m, stand, fristTag, r } of nachweisArbeit) {
            if (loeschen) await nachweiseNachfuehren(store, raum, stand, { fristTag });
            const feld = loeschen ? "nachweiseGeraeumt" : "nachweiseFaellig";
            vermerk[feld] = (vermerk[feld] || 0) + r.entfernt + r.geleert;
            await protokoll("loeschlauf", "system", loeschen ? "erfolg" : "vorschau",
              `${raum}/${m.id}: Einsatznachweise, ${r.entfernt} entfernt, ${r.geleert} Begründungen gelöscht${loeschen ? "" : " (fällig)"}`);
          }
          /* 1B: Historische Pläne nur mit der Anonymisierung nachziehen — ihre 24 Monate sind vorläufig und löschen nichts. */
          if (loeschen) for (const m of mandanten) if (m && m.id !== undefined) {
            await planhistorieNachfuehren(store, raum, m);
            await rueckmeldungenNachfuehren(store, raum, m);
          }
        }
        /* 1b. Abbilder veröffentlichter Planversionen (WP-23 Option C, P18-6): mit der Plandatenfrist ihres Betriebs (ganzer Monat
              aus der Frist); Abbilder eines Betriebs, den es im Raum nicht mehr gibt, ebenfalls. Unlesbare Schlüssel und Betriebe
              mit ungültiger Frist bleiben liegen (nie still löschen). Vorschau: nur zählen. */
        /* Eigener Fehlerweg (Review W10 I-1): ein Fehler hier steht im Vermerk und hält die übrigen Schritte des Raums nicht auf. */
        try {
          await abbilderRaeumen(store, raum, g && g.bestand && Array.isArray(g.bestand.mandanten) ? g.bestand.mandanten : null,
            heute, { loeschen, vermerk, darf: darf("plandaten"), aktiveRegeln, abbruch });
        } catch (e) {
          vermerk.fehler.push({ raum, grund: `abbilder: ${String((e && e.message) || e).slice(0, 160)}` });
        }
        if (vermerk.abgebrochen || abbruch()) { vermerk.abgebrochen = true; return; }
        /* 2. In-App-Sicherungen nach festem Plan */
        const { blobs } = await store.list({ prefix: `sicherung:${raum}:` });
        const eintraege = [];
        for (const b of blobs) {
          const meta = await store.getMetadata(b.key).catch(() => null);
          eintraege.push({ key: b.key, marke: b.key.split(":").pop(), meta: (meta && meta.metadata) || {} });
        }
        const plan0 = sicherungsPlan(eintraege, jetzt, gewahlterPlan);
        const planV1 = istExaktPlanVariante1(gewahlterPlan)
          ? plan0
          : sicherungsPlan(eintraege, jetzt, SICHERUNGS_PLAN_VARIANTE_1);
        const plan90 = istExaktPlanIst(gewahlterPlan)
          ? plan0
          : sicherungsPlan(eintraege, jetzt, SICHERUNGS_PLAN);
        sicherungenGesamt += eintraege.length;
        sicherungenAelter30Tage += planV1.aelterAlsHoechstalter.length;
        sicherungenAelter90Tage += plan90.aelterAlsHoechstalter.length;
        vermerk.sicherungenLetzteGeschuetzt += plan0.letzteVerwendbareGeschuetzt.length;
        const ohneVerifizierbaresAlter = planV1.ohneAlter.length;
        if (planV1.alterWarnung || plan0.alterWarnung || ohneVerifizierbaresAlter > 0) {
          sicherungenAlterWarnung = true;
          vermerk.sicherungenAlterWarnung = true;
        }
        if (eintraege.length > 0 && (
          planV1.letzteVerwendbareGesichert === false
          || (planV1.aelterAlsHoechstalter.length + ohneVerifizierbaresAlter === eintraege.length
            && planV1.letzteVerwendbareGeschuetzt.length === 0)
        )) {
          sicherungenLetzteOk = false;
        }
        /* S-8: Vorlaufkopien nach ihrer Regel (S-3), alle übrigen nach der Regel der In-App-Sicherungen.
           S-9: Aktive Löschsperren (Top-Level & verschachtelt) halten Sicherungen ihres Mandanten zurück. */
        const mandantenListe = g && g.bestand && Array.isArray(g.bestand.mandanten) ? g.bestand.mandanten : [];
        const sicherungGesperrt = (/** @type {any} */ e, /** @type {boolean} */ vorlaufEintrag) => {
          const mid = e && e.meta && e.meta.mandantId !== undefined ? String(e.meta.mandantId) : null;
          if (!mid) return false;
          const mObj = mandantenListe.find((x) => x && typeof x === "object" && String(x.id) === mid);
          if (!mObj) return false;
          const direkt = Array.isArray(mObj.loeschsperren) ? mObj.loeschsperren : [];
          const nest = mObj.aufbewahrung && typeof mObj.aufbewahrung === "object" && Array.isArray(mObj.aufbewahrung.loeschsperren)
            ? mObj.aufbewahrung.loeschsperren : [];
          const alle = [...direkt, ...nest];
          if (!alle.length) return false;
          const klasse = vorlaufEintrag ? "vorlauf" : "inAppSicherungen";
          return sperrenAktivFuerKlasse(alle, klasse, heute, { mandantId: mid }).length > 0;
        };
        const eintraegeNachKey = new Map(eintraege.map((e) => [e.key, e]));
        const istVorlauf = new Set(eintraege.filter((e) => kontingent(e.meta) === "vorlauf").map((e) => e.key));
        const erlaubt = (/** @type {string} */ k) => {
          const vFlag = istVorlauf.has(k);
          return darf(vFlag ? "vorlauf" : "inAppSicherungen") && !sicherungGesperrt(eintraegeNachKey.get(k), vFlag);
        };
        const zurueck = plan0.weg.filter((k) => !erlaubt(k));
        if (loeschen) vermerk.sicherungenZurueckgehalten += zurueck.length;
        const plan = loeschen ? { ...plan0, weg: plan0.weg.filter(erlaubt) } : plan0;
        vermerk.sicherungenOhneAlter += plan.ohneAlter.length;
        vermerk.sicherungenAelterHoechstalter += plan.aelterAlsHoechstalter.length;
        vermerk.sicherungenAelterHoechstalterBehalten += plan.behaltenTrotzAlter.length;
        if (plan.aelterAlsHoechstalter.length || plan0.alterWarnung || planV1.alterWarnung) {
          const hinweisLetzte = plan0.letzteVerwendbareGeschuetzt.length
            ? `, ${plan0.letzteVerwendbareGeschuetzt.length} letzte brauchbare Sicherung(en) geschützt`
            : "";
          const hatAlterWarnung = plan0.alterWarnung || planV1.alterWarnung;
          const hinweisWarnung = hatAlterWarnung && !plan0.letzteVerwendbareGeschuetzt.length
            ? " — WARNUNG: keine nachweislich brauchbare Sicherung über der Grenze identifiziert"
            : (hatAlterWarnung ? " — WARNUNG: Alter überschritten" : "");
          await protokoll("loeschlauf", "system", loeschen ? (hatAlterWarnung ? "warnung" : "erfolg") : "vorschau",
            `${raum} [staffel=${effektivePlanAuswahl.staffel}]: ${plan.aelterAlsHoechstalter.length} In-App-Sicherung(en) älter als ${gewahlterPlan.hoechstalterTage} Tage`
            + ` (davon ${plan.behaltenTrotzAlter.length} als neueste ihres Kontingents behalten${hinweisLetzte})${hinweisWarnung}`);
        }
        if (!loeschen) { vermerk.sicherungenFaellig += plan.weg.length; return; }
        for (const key of plan.weg) {
          if (abbruch()) { vermerk.abgebrochen = true; return; }
          await store.delete(key);
          vermerk.sicherungenGeloescht += 1;
        }
        if (plan.weg.length)
          await protokoll("loeschlauf", "system", "erfolg", `${raum}: ${plan.weg.length} Sicherung(en) nach Plan entfernt`);
      });
    } catch (e) {
      const grund = String((e && e.message) || e).slice(0, 200);
      vermerk.fehler.push({ raum, grund, ...(e && /** @type {any} */ (e).sicherung ? { art: "sicherung" } : {}) });
      await protokoll("loeschlauf", "system", "fehler", `${raum}: ${grund}`);
    }
  }

  if (vermerk.abgebrochen || abbruch()) { vermerk.abgebrochen = true; return vermerk; }

  /* 3. Alte Kalender-Termine vom Gerät (feeddaten:*, WP-24). Bis WP-24 rechnete die Oberfläche die
        Termine und legte sie hier ab — mit der Art der Abwesenheit im Klartext (auch „Krank“). Seit
        WP-24 rechnet der Feed live aus dem Bestand; diese Einträge liest und schreibt nichts mehr. Sie
        haben keinen Zweck mehr (Art. 5 Abs. 1 lit. c, e DSGVO). Vorschau: nur zählen; an: löschen. */
  if (await feeddatenRaeumen(store, { loeschen: loeschen && darf("feeddaten"), vermerk, zurueckhalten: loeschen && !darf("feeddaten"), abbruch })) {
    vermerk.abgebrochen = true;
    return vermerk;
  }

  /* 3b. W87 F16: gesperrte Kalender-Altlinks (W80 F6) 90 Tage nach wirksamer Sperrung — Sperrnachweis ins Widerrufbuch
         (CENTRIC_ZUSTAND, nur Prüfsumme und Stichtag), dann Eintrag, Termine und Index weg. Vorschau: nur zählen. */
  if (await altlinksBereinigen(store, { heute, loeschen: loeschen && darf("kalenderAltlinks"), vermerk,
    zurueckhalten: loeschen && !darf("kalenderAltlinks"), abbruch })) {
    vermerk.abgebrochen = true;
    return vermerk;
  }

  /* 3c. W205 (A-8): Anspruchsvermerke der Testbetriebe nach 12 Monaten — Regel heute vorläufig (nur gezählt). */
  if (await testansprueche(store, { jetzt, loeschen: loeschen && darf("testanspruch"), vermerk,
    zurueckhalten: loeschen && !darf("testanspruch"), abbruch })) {
    vermerk.abgebrochen = true;
    return vermerk;
  }

  /* 3c-ii. BE-25: Abgelaufene Dubletten-Fingerabdrücke und Prüffälle nach 12 Monaten (nur bei loeschen === true). */
  if (loeschen && !abbruch()) {
    await dublettenAufraeumen(store, jetzt).catch((e) => {
      vermerk.fehler.push({ raum: null, grund: `dubletten: ${String((e && e.message) || e).slice(0, 160)}` });
    });
  }

  /* 3d. W23-08 (B-08 / Beschluss Nr. 83): 14-Tage-Prüfung individuell erzeugter Demoräume.
         Bleibt strikt in „vorschau“, solange demoLoeschungFreigegeben() false ist — auch bei
         CENTRIC_DATENSCHUTZLAUF=an. Geteilte Demoräume (demo-*) und Nicht-Demo-Räume bleiben immer unberührt. */
  const demoAltDaten = await demoAltDatenPruefen(store, { jetzt, abbruch, modus, regeln: aktiveRegeln });
  vermerk.demoAltDaten = demoAltDaten;
  if (demoAltDaten.abgebrochen) { vermerk.abgebrochen = true; return vermerk; }
  if (demoAltDaten.faellig > 0 || demoAltDaten.ausgenommen.unlesbar > 0 || demoAltDaten.ausgenommen.ohneDatum > 0) {
    await protokoll("loeschlauf", "system", "vorschau",
      `Demo-Altdaten (${demoAltDaten.tage}d, ${demoAltDaten.modus}): ${demoAltDaten.faellig} fällig, `
      + `${demoAltDaten.behalten} behalten, ${demoAltDaten.ausgenommen.unlesbar} unlesbar, `
      + `${demoAltDaten.ausgenommen.ohneDatum} ohne Datum, ${demoAltDaten.geloescht} gelöscht`);
  }

  /* 4. Spur nach 30 Tagen — nur, wenn der Lauf eingeschaltet und ihre Regel bestätigt ist (S-8). */
  if (spur && loeschen && darf("spur")) {
    const sp = await spurAufraeumen({ jetzt, abbruch });
    if (sp && sp.abgebrochen) { vermerk.abgebrochen = true; return vermerk; }
  }

  /* 5. Konsolidierte S-9-Erstfreigabe-Kurzfassung (§11, nur Zähler und Flags, zero PII). */
  vermerk.s9ErstfreigabeHinweis = erstelleErstfreigabeHinweis({
    laufErgebnis: vermerk,
    sicherungen: {
      gesamt: sicherungenGesamt,
      faellig: vermerk.sicherungenFaellig,
      geloescht: vermerk.sicherungenGeloescht,
      zurueckgehalten: vermerk.sicherungenZurueckgehalten,
      ohneAlter: vermerk.sicherungenOhneAlter,
      aelterAls30Tage: sicherungenAelter30Tage,
      aelterAls90Tage: sicherungenAelter90Tage,
      behaltenTrotzAlter: vermerk.sicherungenAelterHoechstalterBehalten,
      letzteVerwendbareGesichert: sicherungenGesamt > 0 ? sicherungenLetzteOk : null,
      alterWarnung: sicherungenAlterWarnung,
    },
    loeschsperren: {
      anzahlAktiv: vermerk.zurueckgehalten.length + vermerk.sicherungenZurueckgehalten,
    },
    jetztIso: jetzt.toISOString(),
  });

  try { await store.setJSON(VERMERK, vermerkBereinigen(vermerk)); } catch { /* der Lauf darf daran nicht scheitern */ }   // I13: Fehlertexte ohne Inhaltsausschnitt
  return vermerk;
}

/** feeddaten:* zählen (Vorschau) oder löschen (an). Ein Fehler beim Auflisten oder Löschen wird gemeldet, nie verschluckt. */
/** Abbilder eines Raums nach Frist räumen (P18-6). Ohne lesbaren Bestand: nichts (fail-closed).
 * @param {any} store
 * @param {string} raum
 * @param {any[]|null} mandanten
 * @param {string} heute
 * @param {{ loeschen: boolean, vermerk: any, darf?: boolean, aktiveRegeln?: Record<string, any>, abbruch?: () => boolean }} o
 */
async function abbilderRaeumen(store, raum, mandanten, heute, { loeschen, vermerk, darf = true, aktiveRegeln = LOESCHREGELN, abbruch = () => false }) {
  if (!mandanten) return;
  const { blobs } = await store.list({ prefix: `veroeffentlicht:${raum}:` });
  if (!blobs.length) return;
  const weg = [];
  for (const b of blobs) {
    const teile = String(b.key).slice(`veroeffentlicht:${raum}:`.length).split(":");
    if (teile.length !== 3 || !/^\d{4}-(0[1-9]|1[0-2])$/.test(teile[1])) continue;
    const m = mandanten.find((x) => x && typeof x === "object" && String(x.id) === teile[0]);
    if (!m) { weg.push(b.key); continue; }
    if (aufbewahrungFehler(m.aufbewahrung)) continue;
    if (aufbewahrungSperrenCodes(m, heute).has("plan")) continue;
    const [j, mo] = teile[1].split("-").map(Number);
    const ende = new Date(Date.UTC(j, mo, 0)).toISOString().slice(0, 10);
    if (ende < stichtage(mandantMitRegelfristen(m, aktiveRegeln), heute).plan) weg.push(b.key);
  }
  if (!loeschen || !darf) { vermerk.abbilderFaellig += weg.length; if (loeschen) vermerk.abbilderZurueckgehalten += weg.length; return; }
  for (const k of weg) {
    if (abbruch()) { vermerk.abgebrochen = true; return; }
    await store.delete(k);
    vermerk.abbilderGeloescht += 1;
  }
  if (weg.length) await protokoll("loeschlauf", "system", "erfolg", `${raum}: ${weg.length} Abbild(er) veröffentlichter Planversionen entfernt`);
}

/** @returns {Promise<boolean>} true, wenn kooperativ abgebrochen wurde */
export async function feeddatenRaeumen(store, { loeschen, vermerk, zurueckhalten = false, abbruch = () => false }) {
  if (abbruch()) return true;
  let schluessel = [];
  try { schluessel = (await store.list({ prefix: "feeddaten:" })).blobs.map((b) => b.key); }
  catch (e) {
    vermerk.fehler.push({ raum: null, grund: `feeddaten: ${String((e && e.message) || e).slice(0, 160)}` });
    return false;
  }
  if (!schluessel.length) return false;
  if (!loeschen) {
    vermerk.feeddatenFaellig += schluessel.length;
    if (zurueckhalten) vermerk.feeddatenZurueckgehalten += schluessel.length;
    await protokoll("loeschlauf", "system", "vorschau", `${schluessel.length} alte Kalender-Termine (feeddaten) fällig`);
    return false;
  }
  for (const k of schluessel) {
    if (abbruch()) return true;
    try { await store.delete(k); vermerk.feeddatenGeloescht += 1; }
    catch (e) { vermerk.fehler.push({ raum: null, grund: `feeddaten: ${String((e && e.message) || e).slice(0, 160)}` }); }
  }
  await protokoll("loeschlauf", "system", "erfolg", `${vermerk.feeddatenGeloescht} alte Kalender-Termine (feeddaten) entfernt`);
  return false;
}

const ISO_MIT_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

/**
 * Stabile, nicht rückrechenbare Kurzkennung für Vorschauen und Fehlervermerke —
 * enthält niemals Raum-Klarnamen, Betriebsnamen, E-Mail-Adressen oder Herkunftskürzel.
 * @param {string} raum
 */
export function demoRaumMaskieren(raum) {
  const h = createHash("sha256").update(`demo-altdaten-v1:${String(raum ?? "")}`).digest("hex").slice(0, 10);
  return `t-***${h}`;
}

/** Parst ein reines Kalendertag-Datum (`JJJJ-MM-TT`) oder einen ISO-Zeitstempel mit Zeitzone nach Europe/Berlin. */
function demoTagAusWert(wert) {
  if (typeof wert !== "string") return null;
  const s = wert.trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return kalenderTagGueltig(s) ? s : null;
  if (ISO_MIT_ZONE.test(s) && kalenderTagGueltig(s.slice(0, 10))) {
    const ms = Date.parse(s);
    return Number.isFinite(ms) ? heuteBerlin(new Date(ms)) : null;
  }
  return null;
}

/** Prüft ein Ablaufdatum (`laeuftAb`) fail-closed: `{ gueltig, abgelaufen }`. */
function demoAblaufPruefen(wert, jetztMs, heuteTag) {
  if (typeof wert !== "string") return { gueltig: false, abgelaufen: false };
  const s = wert.trim();
  if (!s) return { gueltig: false, abgelaufen: false };
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return kalenderTagGueltig(s) ? { gueltig: true, abgelaufen: heuteTag > s } : { gueltig: false, abgelaufen: false };
  }
  if (ISO_MIT_ZONE.test(s) && kalenderTagGueltig(s.slice(0, 10))) {
    const ms = Date.parse(s);
    return Number.isFinite(ms) ? { gueltig: true, abgelaufen: jetztMs >= ms } : { gueltig: false, abgelaufen: false };
  }
  return { gueltig: false, abgelaufen: false };
}

/**
 * Prüft die Mitgliedschaften eines `t-`-Raums gegen den Konto-Einwilligungsstand (serverseitige Quelle).
 * @returns {Promise<"demo"|"keine"|"nichtDemo"|"unlesbar">}
 */
async function demoMitgliedschaftenPruefen(store, raum, mitgliederNachRaum) {
  /** @type {Set<string>} */
  const accountIds = new Set();
  try {
    const { blobs } = await store.list({ prefix: raummitgliedSchluessel(raum, "") });
    for (const b of blobs || []) {
      const teile = String(b && b.key).split(":");
      if (teile.length === 3 && teile[1] === raum && teile[2]) accountIds.add(teile[2]);
    }
  } catch { return "unlesbar"; }
  const ohneIndex = mitgliederNachRaum.get(raum);
  if (ohneIndex) for (const id of ohneIndex) accountIds.add(id);
  if (!accountIds.size) return "keine";
  for (const accountId of accountIds) {
    let zeiger;
    try { zeiger = await store.get(kontoIdSchluessel(accountId), { type: "json" }); }
    catch { return "unlesbar"; }
    if (zeiger === null || zeiger === undefined) return "nichtDemo";
    if (typeof zeiger !== "object" || Array.isArray(zeiger) || typeof zeiger.schluessel !== "string" || !zeiger.schluessel) return "unlesbar";
    let konto;
    try { konto = await store.get(zeiger.schluessel, { type: "json" }); }
    catch { return "unlesbar"; }
    if (!konto || typeof konto !== "object" || Array.isArray(konto) || konto.id !== accountId) return "nichtDemo";
    if (!konto.einwilligung || typeof konto.einwilligung !== "object" || !istDemoStand(konto.einwilligung.stand)) return "nichtDemo";
  }
  return "demo";
}

/**
 * Fail-closed 14-Tage-Klassifizierung individuell erzeugter Demoräume (B-08 / Beschluss Nr. 83,
 * rechtliches/datenschutz.md § 6). Rein lesend (`vorschau`), solange `demoLoeschungFreigegeben()` false ist.
 *
 * Geteilte/geseedete Demoräume (`demo-*`), Nicht-`t-`-Räume, reguläre Selbststarts ohne Demo-Nachweis,
 * Betriebe mit `status !== "test"` oder `selbstAngelegt !== true`, Räume mit Vertragsdatensatz (`vertrag:<raum>:*`)
 * und gemischte Mitgliedschaften bleiben garantiert unberührt. Ergebnisse enthalten nur Zähler und maskierte Kennungen.
 *
 * @param {any} store  Ablage „centric“
 * @param {{ jetzt?: Date|number, modus?: string, aufbewahrungTage?: number, regeln?: Record<string, any>, abbruch?: () => boolean }} [o]
 */
export async function demoAltDatenPruefen(store, { jetzt = new Date(), modus = "vorschau", aufbewahrungTage = DEMO_AUFBEWAHRUNG_TAGE, regeln = LOESCHREGELN, abbruch = () => false } = {}) {
  const freigegeben = demoLoeschungFreigegeben();
  const demoRegel = regeln && typeof regeln === "object" && Object.prototype.hasOwnProperty.call(regeln, "individuelleDemo")
    ? regeln.individuelleDemo
    : null;
  const demoRegelTag = Number.isFinite(jetzt instanceof Date ? jetzt.getTime() : Number(jetzt))
    ? heuteBerlin(new Date(jetzt instanceof Date ? jetzt.getTime() : Number(jetzt)))
    : undefined;
  const demoRegelStatus = demoRegel ? regelStatus(demoRegel, demoRegelTag) : "fehlend";
  const regelErlaubtLoeschung = loeschtRegel(regeln, "individuelleDemo", demoRegelTag);
  const ergebnis = {
    tage: Number(aufbewahrungTage),
    /* Auch bei künftiger Freigabe bleibt dieser Prüfhelfer rein lesend („vorschau“). */
    modus: "vorschau",
    loeschwirkungFreigegeben: freigegeben,
    regelId: demoRegel && demoRegel.regelId ? String(demoRegel.regelId) : null,
    regelStatus: demoRegelStatus,
    regelErlaubtLoeschung,
    loeschungErlaubt: modus === "an" && freigegeben && regelErlaubtLoeschung,
    friststatus: { zuordnungOffen: 0, zeitpunktOffen: 0, fristLaeuft: 0, wirkungGesperrt: 0,
      buchGesperrt: 0, klassenfreigabeOffen: 0, bereitZurLoeschung: 0, pruefungOffen: 0 },
    stichtag: "",
    geprueft: 0,
    behalten: 0,
    faellig: 0,
    geloescht: 0,
    ausgenommen: {
      geteilt: 0,
      nichtDemo: 0,
      vertrag: 0,
      statusNichtTest: 0,
      ohneDatum: 0,
      ohneKern: 0,
      unlesbar: 0,
    },
    /** @type {Array<{ kennung: string, alterTage: number|null, erstelltAm: string|null, stichtag: string, grund: "alter-14-tage"|"abgelaufen", aktion: "vorschau" }>} */
    kandidaten: [],
    /** @type {Array<{ kennung: string|null, grund: string }>} */
    fehler: [],
    abgebrochen: false,
  };
  if (abbruch()) { ergebnis.abgebrochen = true; return ergebnis; }
  const fristTage = Number(aufbewahrungTage);
  if (!Number.isInteger(fristTage) || fristTage < 1) {
    ergebnis.fehler.push({ kennung: null, grund: "Ungültige Aufbewahrungsfrist für Demo-Altdaten" });
    return ergebnis;
  }
  const jetztMs = jetzt instanceof Date ? jetzt.getTime() : Number(jetzt);
  if (!Number.isFinite(jetztMs)) {
    ergebnis.fehler.push({ kennung: null, grund: "Ungültiger Zeitstempel" });
    return ergebnis;
  }
  const heuteTag = heuteBerlin(new Date(jetztMs));
  ergebnis.stichtag = heuteTag;

  /* Serverseitige Quellen laden: Nachfassliste `selbststarts`, Verträge (`vertrag:`) und Kerne (`kern:`). */
  let selbststartsListe = [];
  try {
    const roh = await store.get("selbststarts", { type: "json" });
    if (roh !== null && roh !== undefined) {
      if (!Array.isArray(roh)) {
        ergebnis.ausgenommen.unlesbar += 1;
        ergebnis.fehler.push({ kennung: null, grund: "selbststarts nicht lesbar" });
        return ergebnis;
      }
      selbststartsListe = roh;
    }
  } catch {
    ergebnis.ausgenommen.unlesbar += 1;
    ergebnis.fehler.push({ kennung: null, grund: "selbststarts nicht lesbar" });
    return ergebnis;
  }

  /** @type {Set<string>} */
  const vertragsraeume = new Set();
  try {
    const { blobs } = await store.list({ prefix: "vertrag:" });
    for (const b of blobs || []) {
      const key = b && typeof b.key === "string" ? b.key : "";
      if (!key.startsWith("vertrag:")) continue;
      const raum = key.slice("vertrag:".length).split(":")[0];
      if (raum) vertragsraeume.add(raum);
    }
  } catch {
    ergebnis.ausgenommen.unlesbar += 1;
    ergebnis.fehler.push({ kennung: null, grund: "Vertragsliste nicht lesbar" });
    return ergebnis;
  }

  /** @type {string[]} */
  let kerne = [];
  try {
    const { blobs } = await store.list({ prefix: "kern:" });
    kerne = [...new Set((blobs || []).map((b) => String(b.key).slice("kern:".length)).filter(Boolean))];
  } catch {
    ergebnis.ausgenommen.unlesbar += 1;
    ergebnis.fehler.push({ kennung: null, grund: "Kerne nicht lesbar" });
    return ergebnis;
  }

  /** @type {Map<string, any[]>} */
  const selbstNachRaum = new Map();
  for (const e of selbststartsListe) {
    if (!e || typeof e !== "object" || Array.isArray(e) || typeof e.raum !== "string" || !e.raum) continue;
    const liste = selbstNachRaum.get(e.raum) || [];
    liste.push(e);
    selbstNachRaum.set(e.raum, liste);
  }

  /** @type {Map<string, Set<string>>|null} */
  let mitgliederNachRaum = null;
  const ladeMitgliederIndex = async () => {
    if (mitgliederNachRaum !== null) return true;
    const map = new Map();
    try {
      const { blobs } = await store.list({ prefix: "mitglied:" });
      for (const b of blobs || []) {
        const teile = String(b && b.key).split(":");
        if (teile.length === 3 && teile[0] === "mitglied" && teile[1] && teile[2]) {
          const s = map.get(teile[2]) || new Set();
          s.add(teile[1]);
          map.set(teile[2], s);
        }
      }
      mitgliederNachRaum = map;
      return true;
    } catch {
      return false;
    }
  };

  const geseheneRaeume = new Set(kerne);
  const heuteMs = Date.parse(`${heuteTag}T00:00:00Z`);

  for (const raum of kerne) {
    if (abbruch()) { ergebnis.abgebrochen = true; return ergebnis; }
    ergebnis.geprueft += 1;
    if (istGeteilterDemoraum(raum)) { ergebnis.ausgenommen.geteilt += 1; continue; }
    if (!raum.startsWith("t-")) { ergebnis.ausgenommen.nichtDemo += 1; continue; }
    if (vertragsraeume.has(raum)) { ergebnis.ausgenommen.vertrag += 1; continue; }

    let kern;
    try {
      const gelesen = await bestandKernLesenStreng(store, raum);
      kern = gelesen && gelesen.bestand;
    } catch {
      ergebnis.ausgenommen.unlesbar += 1;
      ergebnis.fehler.push({ kennung: demoRaumMaskieren(raum), grund: "Kern nicht lesbar" });
      continue;
    }
    const betriebe = kern && Array.isArray(kern.mandanten) ? kern.mandanten : [];
    const nurTestSelbst = betriebe.length > 0 && betriebe.every((m) =>
      m && typeof m === "object" && !Array.isArray(m) && m.selbstAngelegt === true && m.status === "test");
    if (!nurTestSelbst) { ergebnis.ausgenommen.statusNichtTest += 1; continue; }

    const eintraege = selbstNachRaum.get(raum) || [];
    const selbstAlleDemo = eintraege.length > 0 && eintraege.every(istIndividuelleDemoRegistrierung);
    if (eintraege.length > 0 && !selbstAlleDemo) { ergebnis.ausgenommen.nichtDemo += 1; continue; }

    if (!(await ladeMitgliederIndex())) {
      ergebnis.ausgenommen.unlesbar += 1;
      ergebnis.fehler.push({ kennung: demoRaumMaskieren(raum), grund: "Mitgliedschaftsliste nicht lesbar" });
      continue;
    }
    const mitgliederStatus = await demoMitgliedschaftenPruefen(store, raum, mitgliederNachRaum);
    if (mitgliederStatus === "unlesbar") {
      ergebnis.ausgenommen.unlesbar += 1;
      ergebnis.fehler.push({ kennung: demoRaumMaskieren(raum), grund: "Mitgliedschaft nicht lesbar" });
      continue;
    }
    if (mitgliederStatus === "nichtDemo") { ergebnis.ausgenommen.nichtDemo += 1; continue; }
    if (mitgliederStatus === "keine" && !selbstAlleDemo) { ergebnis.ausgenommen.nichtDemo += 1; continue; }

    /* Erstellungs- und Ablaufdaten streng prüfen (Europe/Berlin). Jede ungültige Angabe hält den Raum fest. */
    let datumUngueltig = false;
    /** @type {string[]} */
    const erstelltTage = [];
    let hatAblauf = false;
    let alleAbgelaufen = true;
    for (const e of eintraege) {
      if (e.angelegt !== undefined && e.angelegt !== null && e.angelegt !== "") {
        const tag = demoTagAusWert(e.angelegt);
        if (!tag) datumUngueltig = true;
        else erstelltTage.push(tag);
      }
      if (e.laeuftAb !== undefined && e.laeuftAb !== null && e.laeuftAb !== "") {
        const ab = demoAblaufPruefen(e.laeuftAb, jetztMs, heuteTag);
        if (!ab.gueltig) datumUngueltig = true;
        else { hatAblauf = true; if (!ab.abgelaufen) alleAbgelaufen = false; }
      }
    }
    for (const m of betriebe) {
      if (m.seit !== undefined && m.seit !== null && m.seit !== "") {
        const tag = demoTagAusWert(m.seit);
        if (!tag) datumUngueltig = true;
        else erstelltTage.push(tag);
      }
      if (m.laeuftAb !== undefined && m.laeuftAb !== null && m.laeuftAb !== "") {
        const ab = demoAblaufPruefen(m.laeuftAb, jetztMs, heuteTag);
        if (!ab.gueltig) datumUngueltig = true;
        else { hatAblauf = true; if (!ab.abgelaufen) alleAbgelaufen = false; }
      }
    }
    const abgelaufen = hatAblauf && alleAbgelaufen;
    if (datumUngueltig || (!erstelltTage.length && !abgelaufen)) {
      ergebnis.ausgenommen.ohneDatum += 1;
      continue;
    }

    const erstelltAm = erstelltTage.length ? erstelltTage.sort().at(-1) : null;
    const alterTage = erstelltAm !== null
      ? Math.floor((heuteMs - Date.parse(`${erstelltAm}T00:00:00Z`)) / TAG_MS)
      : null;
    const faellig = abgelaufen || (alterTage !== null && alterTage >= fristTage);
    if (!faellig) { ergebnis.behalten += 1; continue; }

    const friststatus = await demoFriststatus(store, { raum, eintraege, betriebe, mitgliederStatus, jetztMs, modus });
    ergebnis.friststatus[friststatus] += 1;
    ergebnis.faellig += 1;
    ergebnis.kandidaten.push({
      kennung: demoRaumMaskieren(raum),
      alterTage,
      erstelltAm,
      stichtag: heuteTag,
      grund: abgelaufen ? "abgelaufen" : "alter-14-tage",
      aktion: "vorschau",
    });
  }

  for (const [raum, eintraege] of selbstNachRaum.entries()) {
    if (geseheneRaeume.has(raum)) continue;
    if (istGeteilterDemoraum(raum)) { ergebnis.ausgenommen.geteilt += 1; continue; }
    if (eintraege.some(istIndividuelleDemoRegistrierung)) ergebnis.ausgenommen.ohneKern += 1;
  }

  ergebnis.kandidaten.sort((a, b) => (a.kennung < b.kennung ? -1 : a.kennung > b.kennung ? 1 : 0));
  return ergebnis;
}
