/* ==========================================================================
   INTELLIGENCE — F18 PLAN-GUTACHTEN, SERVERSEITIGER KERN (WP-I34)

   Gutachten zum eigenen Plan eines Monats: was gut aufgebaut ist, wo es Konflikte gibt, wo es eng werden kann.
   Belastbarkeitsprobe (Plan 7.5): je Tag und Dienst, ob es bei einem Ausfall einen regelkonformen Ersatz gäbe — dieselbe
   Rechnung wie tagesReserve/belastbarkeit (zusätzlich Eingeteilte, sonst ersatzVorschlaege), mit begrenztem Aufwand.
   Deterministisch aus Satzbausteinen und Zählwerten der Planprüfung. Kein Modell, kein Gateway, kein Anbieter; nichts wird
   geschrieben, eingeteilt oder versendet.

   Bewertet wird der Plan, nie eine Person: keine Kennung, kein Name, kein Befundtext (damit auch keine frei eingegebene
   Begründung), keine Werte je Person. Befunde außerhalb von MIT_WORTLAUT (Schutz, Einschränkung, Nachweise, Abwesenheit …)
   werden je Stufe ohne Art zusammengefasst.
   ========================================================================== */
import { bestandFuerRolle } from "../../rechte.mjs";
import { besetzung } from "../../engine/plan.mjs";
import { mitTagesdatum } from "../../engine/zeit.mjs";
import { pruefen, mitMerkmalen } from "../../engine/befunde.mjs";
import { faktenquelleErzeugen } from "../../engine/rechenkern.mjs";
import { ersatzVorschlaege } from "../../engine/einsatz.mjs";
import { neuesVorgabenBudget } from "../../vorgabenwirkung.mjs";
import { verbesserungAnwenden } from "../../engine/planer-verbessern.mjs";
import { verteilungAufwand, verteilungVorbereiten, verteilungBewerten, nachtZaehlen } from "../../engine/verteilung.mjs";
import { KLEINGRUPPE_K } from "../../kleingruppe.mjs";
import { dim_ } from "../../regelwerk.mjs";
import { funktionEintrag, rolleDarf } from "../positivliste.mjs";
import { betriebIndexAusSitzung } from "../alias.mjs";
import { KiFehler } from "../fehler.mjs";
import { sperrlisteBilden, textPruefen, bekannteAliasPlatzhalterEntfernen } from "../leckpruefung.mjs";
import { befundErklaeren, MIT_WORTLAUT } from "./erklaerer.mjs";
import { ausgabeZahlenInMenge } from "./personalansatz-fakten.mjs";

/** Personengrenze für Plan-Gutachten (entkoppelt von ERKLAERER_PERSONEN; das Gateway erhält nur unpersönliche Summen). */
export const GUTACHTEN_PERSONEN = 2000;

/** Höchstzahl der genannten Tage je Konfliktgruppe; der Rest wird nur gezählt. */
export const GUTACHTEN_TAGE_MAX = 10;
/** Aufwandsgrenze der Belastbarkeitsprobe: höchstens so viele Personenprüfungen (Ersatzsuchen × Personen) je Gutachten. */
export const GUTACHTEN_PROBE_AUFWAND = 40000;
export const GUTACHTEN_HINWEIS = "Gegen die in CENTRIC hinterlegten Regeln geprüft und aus Zählwerten berechnet. Rechtlich nicht geprüft; kein Nachweis, dass der Plan allen rechtlichen Anforderungen genügt. Am Plan wurde nichts geändert.";

const tiefEinfrieren = (o) => {
  if (!o || typeof o !== "object") return o;
  for (const v of Object.values(o)) if (v && typeof v === "object") tiefEinfrieren(v);
  return Object.freeze(o);
};

/** EU-KI-VO-Transparenzangaben für 54-F18 (ohne Rechtsgrundlagen-Nennung, ohne Personenbezug). */
export const GUTACHTEN_TRANSPARENZ = tiefEinfrieren({
  funktion: "F18",
  datenbasis: "berechnet",
  e17Status: "ausstehend",
  rechtlichGeprueft: false,
  personenScoring: false,
  aendertPlan: false,
  klarnamenZulaessig: false,
  hinweis: GUTACHTEN_HINWEIS,
});

const s1Basis = (id, code, titel, stufe, modell) => {
  const eintrag = funktionEintrag(code);
  return {
    id,
    code,
    titel,
    stufe,
    modell,
    modus: "deterministisch_plus_llm",
    klasse: eintrag ? eintrag.klasse : null,
    rollen: eintrag ? [...eintrag.rollen] : [],
    personenbezug: eintrag ? eintrag.personenbezug : false,
    fremdtext: eintrag ? eintrag.fremdtext : false,
    felder: eintrag ? [...eintrag.felder] : [],
    pflichtKennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false },
  };
};

/** S1-Spezifikation für 54-F13 (Planvorschlag-Erklärung; PLANERTEXT_AN=true öffnet F13-Funktions-/E-17-Gate, Live-LLM strikt hinter CENTRIC_KI_ANBIETER_LIVE=ja + W112-B + Credits). */
export const F13_SPEZIFIKATION = tiefEinfrieren({
  ...s1Basis("54-F13", "F13", "Planvorschlag-Erklärung", 2, "gemini-4-hydrogen"),
  kernModul: "server/lib/engine/erfuellungsbericht.mjs",
  erklaerModul: "planer-erklaerung (server/lib)",
  eingabe: { ym: "JJJJ-MM", bericht: "geprüfter Erfüllungsbericht (optional)" },
  ausgabe: { text: "Entwurfstext (optional)", saetze: "Zählwert-Sätze", kennzeichnung: "Pflichtkennzeichnung" },
  rechtlichGeprueft: false,
  freigabeHinweis: "F13-Funktions-/E-17-Gate im Code geöffnet (PLANERTEXT_AN=true, analog GUTACHTEN_AN; deterministisch sofort nutzbar); Live-LLM bleibt strikt getrennt hinter CENTRIC_KI_ANBIETER_LIVE=ja + W112-B-Gates + CENTRIC_KI_MODUS=an + Betriebssteuerung + Credits; persönliche Betreiberbewertung vor Live-Einsatz offen.",
  schutzregeln: [
    "Kein autonomes Eintragen, Übernehmen oder Veröffentlichen.",
    "Keine Punktzahl oder Bewertung je Person.",
    "Gesetzesaussagen tragen stets „rechtlich nicht geprüft“.",
  ],
});

/** S1-Spezifikation für 54-F16 (Regel-Übersetzer). */
export const F16_SPEZIFIKATION = tiefEinfrieren({
  ...s1Basis("54-F16", "F16", "Regel-Übersetzer", 1, "gemini-3.5-flash-lite"),
  kernModul: "server/lib/regel-satz.mjs",
  route: "/api/regel-uebersetzen",
  eingabe: { satz: "string (max. 200 Zeichen)", id: "optional string" },
  ausgabe: { status: "vorschlag|rueckfrage|abgelehnt", vorgabe: "Entwurf", fragen: "string[]", grund: "string", text: "Entwurfstext (optional)" },
  schutzregeln: [
    "Gesundheitsbegriffe, Personenmerkmale und Personennamen werden abgelehnt.",
    "Nur Entwurf für das Formular; nichts wird automatisch gespeichert oder aktiviert.",
  ],
});

/** S1-Spezifikation für 54-F17 (Regel-Konflikterklärung). */
export const F17_SPEZIFIKATION = tiefEinfrieren({
  ...s1Basis("54-F17", "F17", "Regel-Konflikterklärung", 1, "gemini-3.5-flash-lite"),
  kernModul: "server/lib/vorgaben-konflikte.mjs",
  route: "/api/regel-konflikte",
  eingabe: {},
  ausgabe: { konflikte: "Array<{ ids, namen, ursache, nachgeben, weg }>", text: "Entwurfstext (optional)" },
  schutzregeln: [
    "Keine Personen im Ergebnis.",
    "Kleinste Konfliktmenge stammt ausschließlich aus dem deterministischen Kern.",
    "Keine automatische Änderung oder Deaktivierung von Vorgaben.",
  ],
});

/** S1-Spezifikation für 54-F18 (Plan-Gutachten). */
export const F18_SPEZIFIKATION = tiefEinfrieren({
  ...s1Basis("54-F18", "F18", "Plan-Gutachten", 2, "gemini-4-hydrogen"),
  kernModul: "server/lib/intelligence/funktionen/gutachten.mjs",
  route: "/api/gutachten",
  eingabe: { ym: "JJJJ-MM" },
  ausgabe: { gut: "string[]", konflikte: "Gruppen[]", eng: "string[]", probe: "Belastbarkeitsprobe", empfehlung: "string", hinweis: "GUTACHTEN_HINWEIS", zusammenfassung: "optional KI-Entwurf" },
  rechtlichGeprueft: false,
  schutzregeln: [
    "Bewertet wird der Plan, nie eine Person (keine Kennung, kein Name, kein Befundtext).",
    "Rechtlich nicht geprüft; am Plan wird nichts geändert.",
  ],
});

/** Gebündelte S1-Verträge für 54-F13, 54-F16, 54-F17 und 54-F18. */
export const S1_SPEZIFIKATIONEN_F13_F18 = tiefEinfrieren({
  F13: F13_SPEZIFIKATION,
  F16: F16_SPEZIFIKATION,
  F17: F17_SPEZIFIKATION,
  F18: F18_SPEZIFIKATION,
});

/**
 * Löst eine S1-Spezifikation (`F13`, `F16`, `F17`, `F18`) für das übergebene Profil auf
 * (ohne Umgebungszugriff: unter `"qualitaet"` erhalten Stufe-2-Funktionen `gemini-4-neon`).
 * @param {"F13"|"F16"|"F17"|"F18"} code
 * @param {string} [profil]
 */
export function spezifikationFuerProfil(code, profil = "standard") {
  if (!Object.hasOwn(S1_SPEZIFIKATIONEN_F13_F18, code)) return null;
  const spec = S1_SPEZIFIKATIONEN_F13_F18[code];
  const p = typeof profil === "string" ? profil.trim().toLowerCase() : "standard";
  if (p === "qualitaet" && spec.stufe === 2) {
    return Object.freeze({ ...spec, modell: "gemini-4-neon" });
  }
  return spec;
}

const STUFEN = ["kritisch", "Warnung", "Hinweis"];
const SONSTIGE = Object.freeze({ art: "weitere", thema: "Weitere Prüfungen zu einzelnen Einträgen. Art und Grund nennt das Gutachten nicht.",
  naechsterSchritt: "Die genannten Tage in der Prüfung öffnen." });
/** Aufwandsgrenze der Verteilungsprüfung (Personentage × Vorgaben, wie die Vorbereitung im Planer-Bericht); darüber steht „nicht geprüft“, nie „eingehalten“. */
export const GUTACHTEN_VERTEILUNG_AUFWAND = 1000000;

const GUT = Object.freeze([["ruhezeit", "Keine Befunde zu Ruhezeiten."], ["tagesgrenze", "Keine Befunde zur täglichen Arbeitszeit."],
  ["pause", "Keine Befunde zu Pausen."], ["folge", "Keine Befunde zu Diensten in Folge."]]);

const istObj = (w) => !!w && typeof w === "object" && !Array.isArray(w);
const liste = (w) => (Array.isArray(w) ? w.filter(istObj) : []);
const EINGABE = () => new KiFehler("KI_EINGABE", "Anfrage ungültig.");
const stellenWort = (n) => (n === 1 ? "1 Stelle" : `${n} Stellen`);

/** Zählwerte der Besetzung über die Tage des Monats. */
function besetzungZaehlen(m, tage) {
  const z = { eingeteilt: 0, stellen: 0, offen: 0, ohneReserve: 0, bedarfOffen: 0, qualStellen: 0, qualOffen: 0 };
  for (const d of tage) {
    for (const b of Object.values(besetzung(m, d))) {
      z.eingeteilt += b.anzahl;
      if (b.bedarfOffen || !Number.isFinite(b.soll)) z.bedarfOffen++;
      else if (b.soll > 0) { z.stellen++; if (b.diff < 0) z.offen++; else if (b.diff === 0) z.ohneReserve++; }
      if (b.qual.length) { z.qualStellen++; if (b.qualFehlt) z.qualOffen++; }
    }
  }
  return z;
}

const tageTeil = (menge) => {
  const alle = [...menge].sort();
  return { tage: alle.slice(0, GUTACHTEN_TAGE_MAX), weitereTage: Math.max(0, alle.length - GUTACHTEN_TAGE_MAX) };
};

/**
 * Belastbarkeitsprobe: je Tag und Dienst mit Bedarf und Einteilung (ohne Posten und Rufbereitschaft, wie belastbarkeit).
 * Ist jemand zusätzlich eingeteilt, trägt der Dienst einen Ausfall ohne Ersatzsuche; sonst wird gesucht. Reicht der Aufwand
 * nicht, zählt der Rest als „nicht geprüft“ (nie als gedeckt). Ergebnis: nur Dienstbezeichnung, Zählwerte und Tage.
 */
function belastbarkeitsProbe(m, tage, aufwand) {
  const dienste = m.dienstarten.filter((d) => !d.posten && d.form !== "ruf");
  /* Die Reihung der Ersatzsuche (Konten, Nächte) wird hier nicht gebraucht: leerer Kontext, sie ändert „möglich“ nicht. */
  const ctx = { konten: new Map(), einspruenge: {}, nachtAnzahl: new Map(), median: 0, nachtMittel: 0, vorgabenBudget: neuesVorgabenBudget() };
  const ohne = new Map();
  let rest = aufwand, geprueft = 0, nichtGeprueft = 0;
  for (const d of tage) {
    const bes = besetzung(m, d);
    for (const da of dienste) {
      const b = bes[da.id];
      if (!b || b.bedarfOffen || !(b.soll > 0) || !b.anzahl) continue;
      if (b.anzahl > b.soll) { geprueft++; continue; }
      if (rest < m.personen.length) { nichtGeprueft++; continue; }
      rest -= m.personen.length;
      geprueft++;
      if (ersatzVorschlaege(m, d, da.id, ctx).some((x) => x.moeglich)) continue;
      const g = ohne.get(da.id) || { dienst: String(da.name || da.kurz || da.id), tage: new Set() };
      g.tage.add(d);
      ohne.set(da.id, g);
    }
  }
  return { geprueft, nichtGeprueft, unvollstaendig: ctx.vorgabenBudget.ausgeschoepft === true,
    dienste: [...ohne.values()].sort((a, b) => b.tage.size - a.tage.size || a.dienst.localeCompare(b.dienst))
      .map((g) => ({ dienst: g.dienst, anzahlTage: g.tage.size, ...tageTeil(g.tage) })) };
}

/**
 * Verteilungsvorgaben (Regelbaukasten, Größe Nachtdienste) auf dem Plan, wie er ist: nur Zahlen je Status, nie Werte je Person.
 * Gruppen unter der Mindestgröße (kleingruppe.mjs) und alles, was nicht vollständig bewertbar ist, zählen als „nicht bewertbar“ (nie als eingehalten).
 * Wunsch-Vorgaben gehören nicht dazu. null: keine Verteilungsvorgabe. Wirft nie.
 * @returns {null | { gesamt: number, eingehalten: number, verletzt: number, nichtBewertbar: number, nichtGeprueft: boolean }}
 */
function verteilungProbe(m, tage) {
  try {
    const aufwand = verteilungAufwand(m, tage);
    if (!aufwand) return null;
    const vt = verteilungVorbereiten(m, tage, aufwand <= GUTACHTEN_VERTEILUNG_AUFWAND);
    if (!vt) return null;
    const regeln = verteilungBewerten(vt, nachtZaehlen(m, vt)).regeln.filter((r) => r.staerke !== "wunsch");
    if (!regeln.length) return null;
    const z = { gesamt: regeln.length, eingehalten: 0, verletzt: 0, nichtBewertbar: 0, nichtGeprueft: aufwand > GUTACHTEN_VERTEILUNG_AUFWAND };
    for (const r of regeln) {
      const n = Array.isArray(r.personen) ? r.personen.length : 0;
      const bekannt = !r.grund && !(Array.isArray(r.nichtBewertbar) && r.nichtBewertbar.length) && n >= KLEINGRUPPE_K;
      if (bekannt && r.status === "erfuellt") z.eingehalten++;
      else if (bekannt && r.status === "verletzt") z.verletzt++;
      else z.nichtBewertbar++;
    }
    return z;
  } catch { return { gesamt: 0, eingehalten: 0, verletzt: 0, nichtBewertbar: 0, nichtGeprueft: true }; }
}
const vorgabenWort = (n) => (n === 1 ? "1 Verteilungsvorgabe" : `${n} Verteilungsvorgaben`);

/** Befunde je Stufe und Art: Anzahl und Tage, nie Text oder Person. */
function gruppieren(m, befunde) {
  const gruppen = new Map();
  for (const b of befunde) {
    const e = befundErklaeren(m, b);
    const kopf = MIT_WORTLAUT.includes(b.art) ? { art: e.art, thema: e.was, naechsterSchritt: e.naechsterSchritt } : SONSTIGE;
    const k = `${e.stufe}|${kopf.art}`;
    const g = gruppen.get(k) || { stufe: e.stufe, ...kopf, anzahl: 0, tage: new Set() };
    g.anzahl++;
    if (typeof b.datum === "string") g.tage.add(b.datum);
    gruppen.set(k, g);
  }
  return [...gruppen.values()]
    .sort((a, b) => STUFEN.indexOf(a.stufe) - STUFEN.indexOf(b.stufe) || b.anzahl - a.anzahl || a.art.localeCompare(b.art))
    .map(({ tage, ...g }) => ({ ...g, ...tageTeil(tage) }));
}

/** Die drei Teile des Gutachtens und die Empfehlung zum Betrieb `m` (Rollensicht) und Monat. Rein bis auf den Merker der Engine. */
export function gutachtenText(m, ym, probeAufwand = GUTACHTEN_PROBE_AUFWAND) {
  const [j, mo] = ym.split("-").map(Number);
  const tage = Array.from({ length: dim_(j, mo - 1) }, (_, i) => `${ym}-${String(i + 1).padStart(2, "0")}`);
  const z = besetzungZaehlen(m, tage);
  if (!z.eingeteilt) {
    return {
      gut: [],
      konflikte: [],
      eng: [],
      belege: [],
      synthese: {
        lage: "leer",
        staerkenAnzahl: 0,
        konfliktGruppenAnzahl: 0,
        befundeGesamt: 0,
        engpassHinweiseAnzahl: 0,
        ohneErsatzDienste: 0,
        verteilungOffen: false,
        schwerpunkte: [],
      },
      empfehlung: "In diesem Monat ist noch kein Dienst eingetragen. Es gibt nichts zu begutachten.",
      leer: true,
    };
  }
  const befunde = pruefen(m, tage[0], tage[tage.length - 1]);
  const arten = new Set(befunde.map((b) => b.art));
  const gut = GUT.filter(([art]) => !arten.has(art) && (art !== "folge" || Number.isFinite(m.einstellungen.maxFolge))).map(([, s]) => s);
  if (z.stellen && !z.offen && !z.bedarfOffen && !arten.has("besetzung")) gut.push(`Alle Stellen mit festgelegtem Bedarf sind besetzt (${z.stellen}).`);
  if (z.qualStellen && !z.qualOffen && !arten.has("qualifikation")) gut.push("Alle verlangten Qualifikationen sind in den Diensten vorhanden.");
  const eng = [];
  if (z.offen) eng.push(`An ${stellenWort(z.offen)} (Tag und Dienst) sind weniger Personen eingeteilt als festgelegt.`);
  if (z.ohneReserve) eng.push(`An ${stellenWort(z.ohneReserve)} ist genau der Bedarf eingeteilt. Ein Ausfall führt dort zur Unterbesetzung.`);
  if (z.bedarfOffen) eng.push(`An ${stellenWort(z.bedarfOffen)} ist kein Bedarf festgelegt; die Besetzung ist dort nicht bewertbar.`);
  const probe = belastbarkeitsProbe(m, tage, probeAufwand);
  for (const d of probe.dienste) eng.push(`Dienst „${d.dienst}“: An ${d.anzahlTage === 1 ? "1 Tag" : `${d.anzahlTage} Tagen`} gibt es bei einem Ausfall weder eine zusätzlich eingeteilte Person noch einen regelkonformen Ersatz.`);
  if (probe.nichtGeprueft) eng.push(`Die Belastbarkeitsprobe ist unvollständig: ${stellenWort(probe.nichtGeprueft)} (Tag und Dienst) wurden wegen der Größe des Plans nicht geprüft.`);
  if (probe.unvollstaendig) eng.push("Nicht alle internen Vorgaben konnten in der Belastbarkeitsprobe bewertet werden. Die Reserve kann zu hoch erscheinen.");
  if (probe.geprueft && !probe.dienste.length && !probe.nichtGeprueft && !probe.unvollstaendig)
    gut.push("Für jeden geprüften Dienst gibt es bei einem Ausfall eine zusätzlich eingeteilte Person oder einen regelkonformen Ersatz.");
  /* Verteilung (Plan 7.5 „Gut aufgebaut“ / „Wo es eng werden kann“): nur Zählwerte je Vorgabe, nie Werte je Person. */
  const vt = verteilungProbe(m, tage);
  if (vt && vt.gesamt) {
    if (vt.eingehalten) gut.push(vt.eingehalten === vt.gesamt ? `Alle ${vorgabenWort(vt.gesamt)} zur Verteilung der Nachtdienste sind eingehalten.`
      : `${vt.eingehalten} von ${vorgabenWort(vt.gesamt)} zur Verteilung der Nachtdienste ${vt.eingehalten === 1 ? "ist" : "sind"} eingehalten.`);
    if (vt.verletzt) eng.push(`${vt.verletzt === 1 ? "1 Verteilungsvorgabe überschreitet" : `${vt.verletzt} Verteilungsvorgaben überschreiten`} die erlaubte Spannweite der Nachtdienste.`);
    if (vt.nichtBewertbar) eng.push(`${vt.nichtBewertbar === 1 ? "1 Verteilungsvorgabe ist" : `${vt.nichtBewertbar} Verteilungsvorgaben sind`} nicht bewertbar (zu kleine Gruppe, fehlende Angaben oder zu großer Plan). Das zählt nicht als eingehalten.`);
  } else if (vt) eng.push("Die Verteilungsvorgaben konnten nicht geprüft werden. Das zählt nicht als eingehalten.");
  const konflikte = gruppieren(m, befunde);
  const verteilungOffen = !!vt && (vt.verletzt > 0);
  const belege = [
    {
      id: "beleg-besetzung",
      bereich: "besetzung",
      eingeteilt: z.eingeteilt,
      stellen: z.stellen,
      offen: z.offen,
      ohneReserve: z.ohneReserve,
      bedarfOffen: z.bedarfOffen,
      qualStellen: z.qualStellen,
      qualOffen: z.qualOffen,
    },
    ...konflikte.map((k, idx) => ({
      id: `beleg-konflikt-${idx + 1}`,
      bereich: "konflikt",
      stufe: k.stufe,
      art: k.art,
      anzahl: k.anzahl,
      tage: [...k.tage],
      weitereTage: k.weitereTage,
    })),
    {
      id: "beleg-probe",
      bereich: "belastbarkeit",
      geprueft: probe.geprueft,
      nichtGeprueft: probe.nichtGeprueft,
      unvollstaendig: probe.unvollstaendig,
      diensteOhneErsatz: probe.dienste.length,
    },
    ...(vt ? [{
      id: "beleg-verteilung",
      bereich: "verteilung",
      gesamt: vt.gesamt,
      eingehalten: vt.eingehalten,
      verletzt: vt.verletzt,
      nichtBewertbar: vt.nichtBewertbar,
      nichtGeprueft: vt.nichtGeprueft,
    }] : []),
  ];
  const schwerpunkte = [];
  if (konflikte.length) {
    schwerpunkte.push({
      belegId: "beleg-konflikt-1",
      bereich: "konflikt",
      anzahl: befunde.length,
      hinweis: `${befunde.length === 1 ? "1 Befund" : `${befunde.length} Befunde`} in ${konflikte.length === 1 ? "1 Gruppe" : `${konflikte.length} Gruppen`} prüfen.`,
    });
  }
  if (z.offen) {
    schwerpunkte.push({
      belegId: "beleg-besetzung",
      bereich: "besetzung",
      anzahl: z.offen,
      hinweis: `Unterbesetzung an ${stellenWort(z.offen)} klären.`,
    });
  }
  if (probe.dienste.length) {
    schwerpunkte.push({
      belegId: "beleg-probe",
      bereich: "belastbarkeit",
      anzahl: probe.dienste.length,
      hinweis: `Ausfallreserve bei ${probe.dienste.length === 1 ? "1 Dienst" : `${probe.dienste.length} Diensten`} prüfen.`,
    });
  }
  if (verteilungOffen && vt) {
    schwerpunkte.push({
      belegId: "beleg-verteilung",
      bereich: "verteilung",
      anzahl: vt.verletzt,
      hinweis: `Spannweite bei ${vorgabenWort(vt.verletzt)} prüfen.`,
    });
  }
  const synthese = {
    lage: konflikte.length || z.offen ? "konflikte" : (eng.length ? "engpaesse" : "unauffaellig"),
    staerkenAnzahl: gut.length,
    konfliktGruppenAnzahl: konflikte.length,
    befundeGesamt: befunde.length,
    engpassHinweiseAnzahl: eng.length,
    ohneErsatzDienste: probe.dienste.length,
    verteilungOffen,
    schwerpunkte,
  };
  const empfehlung = konflikte.length || z.offen
    ? `Die genannten Tage in der Prüfung öffnen. Ist der Planer freigeschaltet, zeigt „Plan verbessern“ einzelne Änderungen zur Auswahl.${verteilungOffen ? " Zusätzlich die Verteilung der Nachtdienste über die Personen prüfen." : ""}`
    : verteilungOffen ? "Die Prüfung nennt für diesen Monat keine Konflikte. Die Verteilung der Nachtdienste über die Personen prüfen."
      : "Die Prüfung nennt für diesen Monat keine Konflikte.";
  return { gut, konflikte, eng, probe, belege, synthese, empfehlung };
}

/** Der Betrieb in der Sicht der Rolle, auf dem das Gutachten rechnet. */
function gutachtenSicht(sitzung, bestand) {
  const idx = betriebIndexAusSitzung(sitzung, bestand);
  if (idx === null) throw new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");
  const sb = bestandFuerRolle(bestand, { ...sitzung, betrieb: idx });
  const sicht = sb && Array.isArray(sb.mandanten) ? sb.mandanten[0] : null;
  if (!istObj(sicht)) throw new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");
  if (liste(sicht.personen).length > GUTACHTEN_PERSONEN) throw EINGABE();
  return { ...sicht, personen: liste(sicht.personen), dienstarten: liste(sicht.dienstarten), abwesenheiten: liste(sicht.abwesenheiten),
    abweichungen: istObj(sicht.abweichungen) ? sicht.abweichungen : {}, einspruenge: liste(sicht.einspruenge),
    qualifikationen: liste(sicht.qualifikationen), einheiten: liste(sicht.einheiten),
    einstellungen: istObj(sicht.einstellungen) ? sicht.einstellungen : {} };
}

const befundSchluessel = (b) => `${b.art}|${b.personId ?? ""}|${b.datum}|${b.ref ?? ""}`;
const befundeZaehlen = (n) => (n === 1 ? "1 Befund" : `${n} Befunde`);

/**
 * Nachrechnung zur Liste des Verbessern-Modus: dieselbe Prüfung wie das Gutachten, einmal ohne und einmal mit den Änderungen.
 * Gezählt werden die Befunde unter „Konflikte“. „Alle“ nur, wenn danach wirklich keiner übrig ist. Nur Zahlen und Sätze.
 */
export function verbesserungText(m, ym, r) {
  const [j, mo] = ym.split("-").map(Number);
  const von = `${ym}-01`, bis = `${ym}-${String(dim_(j, mo - 1)).padStart(2, "0")}`;
  const offenNach = new Map();
  const vorher = pruefen(m, von, bis);
  for (const b of pruefen({ ...m, abweichungen: verbesserungAnwenden(m.abweichungen, r.aenderungen) }, von, bis)) {
    const k = befundSchluessel(b);
    offenNach.set(k, (offenNach.get(k) || 0) + 1);
  }
  let geloest = 0;
  for (const b of vorher) {
    const k = befundSchluessel(b), n = offenNach.get(k) || 0;
    if (n) offenNach.set(k, n - 1); else geloest++;
  }
  const offen = vorher.length - geloest;
  const neu = [...offenNach.values()].reduce((a, b) => a + b, 0);
  const aenderungen = r.aenderungen.length;
  const vorzeitig = r.ungeprueft > 0 || r.konflikteAbgeschnitten > 0 || r.aufwand.ausgeschoepft === true || r.nichtBewertbar > 0 || r.datenOffen === true;
  const saetze = [];
  if (!vorher.length) saetze.push("Die Prüfung nennt für diesen Monat keine Befunde.");
  else if (!aenderungen) saetze.push(vorzeitig ? `„Plan verbessern“ nennt keine Änderung, hat aber nicht alles geprüft. Offen: ${befundeZaehlen(offen)}.`
    : `„Plan verbessern“ findet keine Änderung. Offen: ${befundeZaehlen(offen)}.`);
  else {
    saetze.push(`${aenderungen === 1 ? "1 Änderung löst" : `${aenderungen} Änderungen lösen`} ${geloest} von ${vorher.length === 1 ? "1 Befund" : `${vorher.length} Befunden`}.`);
    if (!offen && !neu) saetze.push("Damit sind alle Konflikte gelöst (nachgerechnet).");
    else {
      if (offen) saetze.push(`Offen bleiben ${befundeZaehlen(offen)}.`);
      if (neu) saetze.push(`Dabei entstehen neu ${befundeZaehlen(neu)}.`);
    }
  }
  if (vorzeitig) saetze.push("Die Suche wurde wegen der Größe des Plans nicht vollständig durchgeführt.");
  return { aenderungen, befunde: vorher.length, geloest, offen, neu, vorzeitig, saetze };
}

/** Wie `verbesserungText`, auf der Rollensicht und mit dem Tagesdatum des Gutachtens. */
export function verbesserungZaehlen({ sitzung, bestand, ym, heute, ergebnis }) {
  const m = gutachtenSicht(sitzung, bestand);
  return mitTagesdatum(heute, () => mitMerkmalen(() => false, () => verbesserungText(m, ym, ergebnis)));
}

const istDispatcher = (d) => istObj(d) && typeof d.status === "function" && typeof d.ausfuehren === "function";
const F18_GEMINI_TEXT_MAX = 4000;
const YM_RE = /^20\d{2}-(0[1-9]|1[0-2])$/;
const TAG_RE = /^\d{4}-\d{2}-\d{2}$/;
const SPERRWOERTER_F18 = /punktzahl|\bscore\b|gesamtnote|schulnote|rangliste|leistungsbewertung|unzuverl|zuverl[äa]ssig|rechtssicher|rechtskonform|gesetzeskonform/i;
const fremdeSitzung = (s) => s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true;
const istIsoTag = (s) => typeof s === "string" && TAG_RE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
  && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

/**
 * Prüft einen F18-Entwurfstext gegen Personen-Scoring und unzulässige Rechtsgarantie-Aussagen.
 * @param {unknown} text
 */
export function gutachtenTextZulaessig(text) {
  if (typeof text !== "string") return false;
  const nfkc = text.normalize("NFKC");
  if (/(?![\t\n\r])\p{Cc}/u.test(nfkc) || /[\u034f\u180e]/u.test(nfkc)) return false;
  const ohneCf = nfkc.replace(/\p{Cf}/gu, "");
  const s = ohneCf.normalize("NFC").trim();
  if (!s || [...s].length > F18_GEMINI_TEXT_MAX) return false;
  const ohneKombinierend = ohneCf.replace(/\p{Mn}/gu, "").normalize("NFC");
  const nfdBasis = ohneCf.normalize("NFD").replace(/\p{Mn}/gu, "");
  return !SPERRWOERTER_F18.test(s) && !SPERRWOERTER_F18.test(ohneKombinierend) && !SPERRWOERTER_F18.test(nfdBasis);
}

/** Extrahiert die unpersönlichen `kennzahl.wert`-Fakten aus einem bereits gerechneten Gutachten. */
function faktenAusGutachten(g) {
  if (!g || g.leer) return [];
  const bes = Array.isArray(g.belege) ? g.belege.find((b) => b && b.id === "beleg-besetzung") : null;
  const pr = Array.isArray(g.belege) ? g.belege.find((b) => b && b.id === "beleg-probe") : null;
  const vt = Array.isArray(g.belege) ? g.belege.find((b) => b && b.id === "beleg-verteilung") : null;
  const syn = g.synthese || {};
  /** @type {Array<{ feld: "kennzahl.wert", ref: string, wert: number }>} */
  const fakten = [];
  const dazu = (ref, w) => {
    if (typeof w === "number" && Number.isFinite(w)) fakten.push({ feld: "kennzahl.wert", ref, wert: w });
  };
  if (bes) {
    dazu("gutachten.eingeteilt", bes.eingeteilt);
    dazu("gutachten.stellen", bes.stellen);
    dazu("gutachten.offen", bes.offen);
    dazu("gutachten.ohne_reserve", bes.ohneReserve);
    dazu("gutachten.qual_offen", bes.qualOffen);
  }
  dazu("gutachten.befunde_gesamt", syn.befundeGesamt);
  dazu("gutachten.konflikt_gruppen", syn.konfliktGruppenAnzahl);
  if (pr) {
    dazu("gutachten.probe_geprueft", pr.geprueft);
    dazu("gutachten.probe_ohne_ersatz", pr.diensteOhneErsatz);
  }
  if (vt) {
    dazu("gutachten.verteilung_verletzt", vt.verletzt);
  }
  return fakten;
}

/**
 * Rechnet geprüfte, rein unpersönliche `kennzahl.wert`-Fakten für F18 (Plan-Gutachten).
 * Fail-closed `null` bei ungültiger Sicht, zu großem Betrieb oder ungültigem Monat/Datum.
 * @param {any} sicht @param {string} ym @param {string} heute
 * @returns {Array<{ feld: "kennzahl.wert", ref: string, wert: number }> | null}
 */
export function gutachtenKennzahlenGeprueft(sicht, ym, heute) {
  if (!istObj(sicht) || typeof ym !== "string" || !YM_RE.test(ym) || !istIsoTag(heute)) return null;
  if (liste(sicht.personen).length > GUTACHTEN_PERSONEN) return null;
  const m = {
    ...sicht,
    personen: liste(sicht.personen),
    dienstarten: liste(sicht.dienstarten),
    abwesenheiten: liste(sicht.abwesenheiten),
    abweichungen: istObj(sicht.abweichungen) ? sicht.abweichungen : {},
    einspruenge: liste(sicht.einspruenge),
    qualifikationen: liste(sicht.qualifikationen),
    einheiten: liste(sicht.einheiten),
    einstellungen: istObj(sicht.einstellungen) ? sicht.einstellungen : {},
  };
  try {
    const g = mitTagesdatum(heute, () => mitMerkmalen(() => false, () => gutachtenText(m, ym)));
    return faktenAusGutachten(g);
  } catch {
    return null;
  }
}

/**
 * Faktenquelle des Gateways für F18 (WP-I12-Schnittstelle).
 * @param {string | (() => string)} heute JJJJ-MM-TT
 */
export const gutachtenFaktenquelle = (heute) => ({ funktion, sicht, zeitraum } = /** @type {any} */ ({})) => {
  if (funktion !== "F18" || !istObj(zeitraum) || typeof zeitraum.von !== "string" || !istIsoTag(zeitraum.von)) return [];
  const tag = typeof heute === "function" ? heute() : heute;
  return gutachtenKennzahlenGeprueft(sicht, zeitraum.von.slice(0, 7), tag) || [];
};

/**
 * P-10-Gegenrechnung für F18: prüft Sperrwörter (kein Personen-Scoring, keine
 * unzulässige Rechtsgarantie) sowie Zahlentreue bei vorhandenen `kennzahl.wert`-Fakten.
 * @param {{ ausgabe: any, paket: any }} a
 * @returns {{ ok: boolean }}
 */
export function gutachtenGegenrechnung(a) {
  try {
    if (!istObj(a) || !istObj(a.ausgabe) || !istObj(a.paket)) return { ok: false };
    const { ausgabe, paket } = a;
    if (paket.funktion !== "F18" || !Array.isArray(paket.fakten)) return { ok: false };
    if (ausgabe.text !== undefined && !gutachtenTextZulaessig(ausgabe.text)) return { ok: false };
    const jeRef = new Map();
    const erlaubteWerte = new Set();
    const erlaubteZeiten = [];
    const erlaubteDaten = [];
    const erlaubteMonate = [];
    const datumDazu = (d) => { if (typeof d === "string" && istIsoTag(d) && !erlaubteDaten.includes(d)) erlaubteDaten.push(d); };
    const monatDazu = (m) => { if (typeof m === "string" && /^\d{4}-(?:0[1-9]|1[0-2])$/.test(m) && !erlaubteMonate.includes(m)) erlaubteMonate.push(m); };
    const zeitDazu = (z) => { if (typeof z === "string" && /^\d{1,2}:\d{2}$/.test(z) && !erlaubteZeiten.includes(z)) erlaubteZeiten.push(z); };
    if (istObj(paket.zeitraum)) {
      datumDazu(paket.zeitraum.von);
      datumDazu(paket.zeitraum.bis);
      if (istIsoTag(paket.zeitraum.von)) monatDazu(paket.zeitraum.von.slice(0, 7));
      if (istIsoTag(paket.zeitraum.bis)) monatDazu(paket.zeitraum.bis.slice(0, 7));
    }
    monatDazu(paket.regelstand);
    monatDazu(paket.tarifstand);
    if (istObj(paket.versionen)) {
      monatDazu(paket.versionen.regelstand);
      monatDazu(paket.versionen.tarifstand);
    }
    for (const f of paket.fakten) {
      if (!istObj(f)) continue;
      if (f.feld === "kennzahl.wert" && typeof f.ref === "string" && typeof f.wert === "number" && Number.isFinite(f.wert)) {
        jeRef.set(f.ref, f.wert);
        erlaubteWerte.add(Object.is(f.wert, -0) ? 0 : f.wert);
      } else if (f.art === "zahl" && typeof f.wert === "number" && Number.isFinite(f.wert)) {
        erlaubteWerte.add(Object.is(f.wert, -0) ? 0 : f.wert);
      } else if (f.art === "zeit") {
        zeitDazu(f.wert);
      } else if (f.art === "datum") {
        datumDazu(f.wert);
      }
      datumDazu(f.datum);
      datumDazu(f.bis);
    }
    if (jeRef.size > 0) {
      if (!ausgabeZahlenInMenge(ausgabe, erlaubteWerte, { jeRef, erlaubteDaten, erlaubteZeiten, erlaubteMonate })) {
        return { ok: false };
      }
    }
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

/** Optionaler KI-Entwurf über den injizierten Dispatcher. Fail-closed: ohne offenes Gate, bei Fehler, unvollständiger Kennzeichnung, Sperrlisten-Treffer oder Gegenrechnungsabweichung null. */
async function gutachtenZusammenfassungHolen(dispatcher, sitzung, ym, creditsFreigabe, basis, rohAusBestand, rohMandant, sicht, heute) {
  try {
    const st = dispatcher.status();
    if (!st || st.bereit !== true) return null;
    if (rohMandant !== undefined) {
      const idsOk = istObj(rohMandant) && rohMandant.id !== undefined && rohMandant.id !== null
        && istObj(rohAusBestand) && rohAusBestand.id !== undefined && rohAusBestand.id !== null
        && String(rohMandant.id) === String(rohAusBestand.id);
      if (!idsOk) return null;
    }
    const rohBasis = rohMandant !== undefined ? rohMandant : rohAusBestand;
    if (!istObj(rohBasis)) return null;
    const sperrliste = sperrlisteBilden(rohBasis, { raum: sitzung.bestand });
    if (!textPruefen("", sperrliste).ok) return null;
    const [j, mo] = ym.split("-").map(Number);
    const von = `${ym}-01`;
    const bis = `${ym}-${String(dim_(j, mo - 1)).padStart(2, "0")}`;
    const fakten = [...faktenAusGutachten(basis)];
    const geseheneRefs = new Set(fakten.map((f) => f.ref));
    if (istObj(sicht) && istIsoTag(heute)) {
      try {
        const kernFakten = faktenquelleErzeugen({ heute: () => heute })({
          funktion: "F18",
          sicht,
          zeitraum: { von, bis },
        });
        for (const f of kernFakten) {
          if (f && f.feld === "kennzahl.wert" && typeof f.ref === "string" && !geseheneRefs.has(f.ref)
            && typeof f.wert === "number" && Number.isFinite(f.wert)) {
            geseheneRefs.add(f.ref);
            fakten.push({ feld: "kennzahl.wert", ref: f.ref, wert: f.wert });
          }
        }
      } catch {
        /* fail-closed: ohne Kernkennzahlen bleiben nur die Gutachten-Fakten erlaubt */
      }
    }
    const zeitRe = /^([01]?\d|2[0-3]):([0-5]\d)$/;
    const zuMin = (s) => {
      const [h, mi] = s.split(":").map(Number);
      return h * 60 + mi;
    };
    if (istObj(sicht) && Array.isArray(sicht.dienstarten)) {
      for (const da of sicht.dienstarten) {
        if (!istObj(da)) continue;
        const s = typeof da.start === "string" && zeitRe.test(da.start) ? da.start : null;
        const en = typeof da.ende === "string" && zeitRe.test(da.ende) ? da.ende : null;
        if (s) fakten.push({ feld: "dienstart.beginn", art: "zeit", wert: s });
        if (en) fakten.push({ feld: "dienstart.ende", art: "zeit", wert: en });
        if (s && en) {
          let dauer = zuMin(en) - zuMin(s);
          if (dauer <= 0) dauer += 1440;
          fakten.push({ feld: "dienstart.dauer", art: "zahl", wert: dauer });
        }
      }
    }
    const geseheneDaten = new Set();
    if (Array.isArray(basis.belege)) {
      for (const beleg of basis.belege) {
        if (!istObj(beleg) || !Array.isArray(beleg.tage)) continue;
        for (const tag of beleg.tage) {
          if (typeof tag === "string" && istIsoTag(tag) && !geseheneDaten.has(tag)) {
            geseheneDaten.add(tag);
            fakten.push({ feld: "befund.regel", art: "datum", datum: tag, wert: tag });
          }
        }
      }
    }
    const anfrage = {
      funktion: "F18",
      eingabe: { zeitraum: { von, bis } },
      ...(Number.isInteger(creditsFreigabe) && creditsFreigabe >= 0 && creditsFreigabe <= 40 ? { creditsFreigabe } : {}),
    };
    const r = await dispatcher.ausfuehren({
      funktion: "F18",
      sitzung,
      anfrage,
    });
    if (!r || r.ok !== true || r.modus !== "gemini_gateway" || !istObj(r.ergebnis)) return null;
    const e = r.ergebnis;
    const text = e.status === "fertig" && istObj(e.ergebnis) && typeof e.ergebnis.text === "string" ? e.ergebnis.text.trim() : "";
    const k = e.kennzeichnung;
    if (!text || !gutachtenTextZulaessig(text) || !istObj(k) || k.kiGestuetzt !== true || k.entwurf !== true || k.veroeffentlicht !== false) return null;
    const pruefText = istObj(sicht)
      ? bekannteAliasPlatzhalterEntfernen(text, { dienstarten: sicht.dienstarten, einheiten: sicht.einheiten })
      : text;
    if (/[{}]/.test(pruefText)) return null;
    if (gutachtenGegenrechnung({ ausgabe: { text: pruefText }, paket: { funktion: "F18", zeitraum: { von, bis }, fakten } }).ok !== true) return null;
    if (!textPruefen(pruefText, sperrliste).ok) return null;
    return {
      verfuegbar: true,
      quelle: "gemini",
      text,
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: k.geprueft === true },
    };
  } catch {
    return null;
  }
}

/**
 * @param {{ sitzung: { rolle: string, person: string, bestand: string, betrieb?: number|string, demo?: boolean, nurSicherung?: boolean, intelligence?: boolean, platzhalter?: boolean }, anfrage: any, heute: string,
 *   ladeBestand: (raum: string) => any|Promise<any>, freigegeben: boolean,
 *   dispatcher?: { status: () => any, ausfuehren: Function } | null,
 *   rohMandant?: any,
 *   creditsFreigabe?: number }} o  Die Schalter prüft der Aufrufer (`freigegeben`).
 */
export async function begutachten(o) {
  const sitzung = o && o.sitzung;
  if (!istObj(sitzung) || typeof sitzung.rolle !== "string" || typeof sitzung.person !== "string" || typeof sitzung.bestand !== "string"
    || !sitzung.person || !sitzung.bestand) throw new KiFehler("KI_NICHT_ANGEMELDET", "Nicht angemeldet.");
  if (!rolleDarf(funktionEintrag("F18"), sitzung.rolle)) throw new KiFehler("KI_ROLLE", "Diese Rolle darf die Funktion nicht auslösen.");
  if (o.freigegeben !== true) throw new KiFehler("KI_FUNKTION", "Diese Funktion ist nicht freigeschaltet.");
  const a = o.anfrage;
  if (!istObj(a) || Object.getOwnPropertySymbols(a).length > 0
    || Object.keys(a).some((k) => k !== "ym" && k !== "creditsFreigabe")
    || typeof a.ym !== "string" || !YM_RE.test(a.ym)) throw EINGABE();
  const hatAnfrageFreigabe = Object.hasOwn(a, "creditsFreigabe") && a.creditsFreigabe !== undefined;
  if (hatAnfrageFreigabe && (!Number.isInteger(a.creditsFreigabe) || a.creditsFreigabe < 0 || a.creditsFreigabe > 40)) {
    throw EINGABE();
  }
  const creditsFreigabe = hatAnfrageFreigabe
    ? a.creditsFreigabe
    : (Number.isInteger(o.creditsFreigabe) && o.creditsFreigabe >= 0 && o.creditsFreigabe <= 40 ? o.creditsFreigabe : undefined);

  const bestand = await o.ladeBestand(sitzung.bestand);
  const idx = betriebIndexAusSitzung(sitzung, bestand);
  const rohAusBestand = idx !== null && bestand && Array.isArray(bestand.mandanten) ? bestand.mandanten[idx] : null;
  const m = gutachtenSicht(sitzung, bestand);
  const basis = { funktion: "F18", quelle: "berechnet", ym: a.ym, hinweis: GUTACHTEN_HINWEIS, transparenz: GUTACHTEN_TRANSPARENZ,
    ...mitTagesdatum(o.heute, () => mitMerkmalen(() => false, () => gutachtenText(m, a.ym))) };
  if (basis.leer || fremdeSitzung(sitzung) || !istDispatcher(o.dispatcher)) return basis;
  const zusammenfassung = await gutachtenZusammenfassungHolen(o.dispatcher, sitzung, a.ym, creditsFreigabe, basis, rohAusBestand, o.rohMandant, m, o.heute);
  return zusammenfassung ? { ...basis, zusammenfassung } : basis;
}
