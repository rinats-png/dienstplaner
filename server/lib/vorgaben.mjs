/* ==========================================================================
   INTERNE VORGABEN — Verwaltung (WP-I4, Block K des Intelligence-Plans)

   Eine interne Vorgabe ist eine betriebliche Regel („Wochenend-Rotation",
   „nach Nachtdienst kein Frühdienst"). Sie steht als Liste `vorgaben` im
   Betrieb und wird von der Leitung (org.edit) angelegt, getestet und
   aktiviert. Gerechnet wird sie vom Regelbaukasten (WP-I3,
   regelbaukasten-erweitert.mjs, acht Arten) — hier steht nur die Verwaltung:

     - das Datenmodell (Plan 5.1: Geltung, Zeitraum, Bezug, Stärke, Priorität,
       Grundlage, Ausnahmen, Status),
     - die Prüfung der Form (Schreibweg des Servers) und die Umsetzung in ein
       Regelobjekt des Baukastens,
     - die Stufengrenzen (E-21: Basis 5, Business 25, Enterprise unbegrenzt,
       gezählt werden aktive Vorgaben),
     - Beispielfälle für den Testlauf.

   NICHT hier: die Wirkung im Plan (WP-I5) steht in server/lib/vorgabenwirkung.mjs;
   hindernisBefunde hängt sie an, daher gelten aktive Vorgaben in Ersatzsuche,
   Planungsassistent und Selbstplanung.

   Rein: keine Ablage; einzige Uhr: `jetzt` wird übergeben (Server stempelt).
   ========================================================================== */
import { pruefeRegel, testlauf, REGELARTEN_ALLE } from "./regelbaukasten-erweitert.mjs";
import { zeitraum } from "./regelbaukasten.mjs";
import { modulprotokollFaellig, modulprotokollUeberGrenze } from "./branchenmodule.mjs";
import { tarifImMonat } from "./preise.mjs";
import { betriebstag } from "./betriebszeit.mjs";

export const VORGABEN_REGELARTEN = REGELARTEN_ALLE;
export const VORGABEN_STAERKEN = Object.freeze(["muss", "soll", "wunsch"]);
export const VORGABEN_STATUS = Object.freeze(["entwurf", "aktiv", "inaktiv"]);
export const VORGABEN_GRUNDLAGEN = Object.freeze(["hausregel", "betriebsvereinbarung", "tarif"]);
export const VORGABEN_BEZUEGE = Object.freeze(["woche", "monat", "quartal", "rotation"]);
export const VORGABEN_GELTUNG = Object.freeze(["betrieb", "einheit", "gruppe", "personen"]);
export const VORGABEN_GRENZEN_FELD = Object.freeze({
  max: 200, name: 80, beschreibung: 500, fundstelle: 120, parameterZeichen: 2000,
  einheiten: 50, gruppen: 20, gruppeLaenge: 40, personen: 300, zeitraeume: 20, idLaenge: 30,
});

/** Obergrenzen der Parameter, die Beispielfälle in ihrer Größe bestimmen (Review #561, Befund 1: Denial of Service).
 *  Fachlich: höchstens 366 Ereignisse je Zeitraum, Folgen bis 366 Tage, bis 300 Personen (wie die Grenze der Personenlisten).
 *  Technisch: Der Baukasten wertet höchstens MAX_TAGE (800) Tage aus; 366 + 1 + 366 + 1 bleibt darunter. */
export const VORGABEN_PARAMETER_GRENZE = Object.freeze({ zaehlGrenze: 366, folgeMax: 366, danachFrei: 366, personen: 300, fensterLaenge: 366 });
/** Kumulierter Aufwand der Testläufe einer Anfrage (Einheiten = erzeugte Tage, Ereignisse und Personen der Beispielfälle). Eine einzelne
 *  größte Vorgabe kostet rund 1500, die Grenze lässt also gut dreißig davon in einer Anfrage zu. */
export const VORGABEN_AUFWAND_JE_ANFRAGE = 50000;
/** Zeitbudget aller Testläufe einer Anfrage in Millisekunden (Schutz des Ereignisschleife); wird vor jedem Testlauf geprüft. */
export const VORGABEN_ZEITBUDGET_MS = 2000;

/** Wirkung im Plan (WP-I5): höchstens `aktive` Vorgaben je Prüfung, Zeiträume bis `fensterTage` Tage, kumuliertes Budget `aufwand`
 *  (Tagesabfragen) je Anfrage; ist es aufgebraucht, steht ein Hinweis statt einer stillen Auslassung. Deterministisch, ohne Uhr. */
export const VORGABEN_WIRKUNG_GRENZE = Object.freeze({ aktive: 50, fensterTage: 62, aufwand: 200000 });

/** Aktive Vorgaben je Preisstufe (E-21, Plan 10.2). Unbekannte Stufe: die kleinste (fail closed).
 *  W192 = F8 (Betreiberentscheidung 2026-12-05 11:00, Option a+c): Enterprise nicht mehr „unbegrenzt“, sondern die Wirkgrenze im Plan
 *  (VORGABEN_WIRKUNG_GRENZE.aktive = 50) — mehr wirkt je Prüfung nicht. Keine Erhöhung auf 200 (erst bei Kundenbedarf und nach Lastmessung).
 *  Gespeicherte Vorgaben über der Grenze bleiben (vorgabenZusammen: unverändert und Verringerung erlaubt, keine weitere aktive). */
export const VORGABEN_STUFENGRENZE = Object.freeze({
  basis: 5,
  pro: 25,
  enterprise: VORGABEN_WIRKUNG_GRENZE.aktive,
  corporate: VORGABEN_WIRKUNG_GRENZE.aktive,
  individual: VORGABEN_WIRKUNG_GRENZE.aktive,
});
/** W192 = F8: der verbindliche Text der Grenze (Verwaltung, E-21, Doku). */
export const VORGABEN_GRENZE_TEXT = `Bis zu ${VORGABEN_WIRKUNG_GRENZE.aktive} gleichzeitig wirksame interne Vorgaben; erweiterter Umfang auf Anfrage.`;
/** W85/W89: der Tarif des laufenden Monats (Betriebstag Europe/Berlin) aus dem Tarifverlauf; ohne Verlauf der vereinbarte.
    Eine Quelle für die Serverprüfung (rechte.mjs) und die Anzeige (src/ansichten/vorgaben.jsx). @param {any} m @param {Date} [jetzt] */
export const vorgabenTarifHeute = (m, jetzt = new Date()) => tarifImMonat(m, betriebstag(jetzt).slice(0, 7));
/** @param {any} tarifId @returns {number} */
export function vorgabenGrenze(tarifId) {
  return Object.prototype.hasOwnProperty.call(VORGABEN_STUFENGRENZE, tarifId) ? VORGABEN_STUFENGRENZE[tarifId] : VORGABEN_STUFENGRENZE.basis;
}
/** W192 (Nachbesserung): Stufen, deren Grenze die Wirkgrenze ist, zählen gleichzeitig wirksame Vorgaben (wie VORGABEN_GRENZE_TEXT);
 *  Basis und Business zählen weiter alle aktiven (E-21, unverändert). Unbekannte Stufe: wie Basis. */
export const VORGABEN_ZAEHLT_WIRKSAM = Object.freeze(["enterprise", "corporate", "individual"]);
export const vorgabenZaehltWirksam = (/** @type {any} */ tarifId) => typeof tarifId === "string" && VORGABEN_ZAEHLT_WIRKSAM.includes(tarifId);

/** Betriebsrat (Betreiberentscheidung 2026-12-19 07:26 CET, § 6.4 br-rechte=JA): Lesesicht ohne Personenbezug (Ziel B) ist
 *  eingeschaltet. Bewusste Codeänderung dieser einen Konstante (kein Betriebs- oder Umgebungsschalter). */
export const VORGABEN_BETRIEBSRAT_LESEN = true;

const FELDER = ["id", "name", "beschreibung", "regelart", "parameter", "geltung", "gueltigAb", "gueltigBis", "bezug", "staerke",
  "prioritaet", "grundlage", "ausnahmen", "status"];
/** Vom Server gesetzt; was der Client schickt, wird überschrieben. */
export const VORGABEN_SERVERFELDER = Object.freeze(["geaendertAm", "geaendertVon", "aktiviertAm", "aktiviertVon", "version"]);

/* Wortstämme, die in Vorgaben nichts zu suchen haben (Plan 6.3) — wie im Baukasten; dort nicht exportiert. */
const VERBOTEN = /krank|gesund|fehlzeit|leistung|zuverl|verhalten|diagnos|schwanger|behinder|disziplin/i;

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const ISO_TAG = /^\d{4}-\d{2}-\d{2}$/;
const istTag = (s) => {
  if (typeof s !== "string" || !ISO_TAG.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
const ID = /^[a-z0-9][a-z0-9-]{0,29}$/;
const textOk = (s, max) => typeof s === "string" && s.length <= max;
const idListe = (l, max) => Array.isArray(l) && l.length <= max && l.every((x) => typeof x === "string" && x.length >= 1 && x.length <= 60)
  && new Set(l).size === l.length;

const ganzIn = (x, von, bis) => typeof x === "number" && Number.isInteger(x) && x >= von && x <= bis;
const FENSTER_ARTEN = ["kalendermonat", "kalenderjahr", "rollierend"], FENSTER_EINHEITEN = ["tage", "wochen", "monate"];
/** Art und Einheit des Zeitraums einer Zählregel (sonst scheiterte sie erst beim Aktivieren). Nur, was gesetzt ist; Fehlendes prüft der Baukasten. */
function fensterFehler(f) {
  if (f === undefined || f === null) return null;
  if (!istObjekt(f)) return "Der Zeitraum der Zählregel hat eine unbekannte Form.";
  if (f.art !== undefined && !FENSTER_ARTEN.includes(f.art)) return "Zeitraum: Art ist Kalendermonat, Kalenderjahr oder rollierend.";
  if (f.einheit !== undefined && !FENSTER_EINHEITEN.includes(f.einheit)) return "Zeitraum: Einheit ist Tage, Wochen oder Monate.";
  if (f.art === "rollierend" && f.einheit === undefined) return "Zeitraum: Bei „rollierend“ fehlt die Einheit.";
  return null;
}
/** Größenbestimmende Parameter: Abweisungstext oder null. Nur, was gesetzt ist, wird geprüft; ob es fehlt, prüft der Baukasten. */
function groessenFehler(v) {
  const G = VORGABEN_PARAMETER_GRENZE, p = (v && v.parameter) || {};
  const zahl = (name, x, von, bis) => (x === undefined || ganzIn(x, von, bis) ? null : `${name} ist eine ganze Zahl von ${von} bis ${bis} (höchstens ${bis}).`);
  switch (v && v.regelart) {
    case "zaehlregel": return fensterFehler(p.fenster) || zahl("Grenze", p.grenze, 0, G.zaehlGrenze) || zahl("Länge des Fensters", p.fenster && p.fenster.laenge, 1, G.fensterLaenge);
    case "musterregel":
      /* „Montag frei“: der Auslöser sind Dienste, nie die Freiklasse (sonst löste jedes freie Wochenende aus; Review #595 C2). */
      if (p.art === "montagFrei" && Array.isArray(p.klassen) && p.klassen.some((k) => String(k).trim().toLowerCase() === String(p.frei || "frei").toLowerCase()))
        return "„Montag frei“: Die Dienstarten am Wochenende dürfen nicht „frei“ sein.";
      return zahl("Höchstens in Folge", p.max, 1, G.folgeMax) || zahl("Danach frei", p.danachFrei, 0, G.danachFrei);
    case "besetzungsregel":
      for (const a of Array.isArray(p.anforderungen) ? p.anforderungen : []) {
        if (a && (a.art === "anzahl" || a.art === "anzahlMit")) { const f = zahl("Mindestens", a.min, 0, G.personen); if (f) return f; }
      }
      return null;
    case "paarregel": return zahl("Mindestens", p.min, 0, G.personen);
    default: return null;
  }
}
/** Geschätzter Aufwand des Testlaufs (Größe der Beispielfälle), ohne sie zu erzeugen. Nur für geprüfte Vorgaben. */
export function vorgabeTestAufwand(v) {
  const p = (v && v.parameter) || {};
  switch (v && v.regelart) {
    case "zaehlregel": return 2 * (Number(p.grenze) + 2);
    case "musterregel": return 2 * ((Number(p.max) || 0) + (Number(p.danachFrei) || 0) + 3);
    case "besetzungsregel": {
      const a0 = p.anforderungen && p.anforderungen[0];
      if (a0 && a0.art === "quoteMit") return 2 * (100 + 2);   // W67 (R10): Beispielfälle mit 100 synthetischen Personen
      return 2 * (((a0 && Number(a0.min)) || 0) + 2);
    }
    case "paarregel": return 2 * ((p.min === undefined ? 1 : Number(p.min)) + 2);
    default: return 10;
  }
}

/** Die Regelkennung im Baukasten — Großbuchstaben, damit sie dem Kennungsformat des Bestätigungsprotokolls entspricht. */
export const vorgabeRegelId = (v) => `VORGABE-${String(v && v.id).toUpperCase()}`;

const GRUNDLAGE_TEXT = { hausregel: "Hausregel", betriebsvereinbarung: "Betriebsvereinbarung", tarif: "Tarifvertrag" };

/**
 * Die Vorgabe als Regelobjekt des Baukastens. Status und Stärke bestimmen die Wirkung:
 * nur „aktiv" wirkt (Prüfstatus verified), Entwurf und inaktiv bleiben „watchlist" (keine Wirkung);
 * Muss deckelt bei „achtung" mit Bestätigung, Soll und Wunsch bei „hinweis" ohne Folge (Plan 5.1).
 * @param {any} v
 * @param {{ wirkend?: boolean }} [o] wirkend: true rechnet auch einen Entwurf (Testlauf)
 */
export function vorgabeAlsRegel(v, { wirkend = false } = {}) {
  const muss = v.staerke === "muss";
  const g = v.grundlage || {};
  return {
    id: vorgabeRegelId(v), typ: v.regelart, bezeichnung: v.name, parameter: v.parameter,
    ebene: "intern", quelle: GRUNDLAGE_TEXT[g.art] || "Hausregel", fundstelle: g.fundstelle || null,
    pruefstatus: wirkend || v.status === "aktiv" ? "verified" : "watchlist",
    hoechsteStufe: muss ? "achtung" : "hinweis", folge: muss ? "bestaetigung" : "keine",
    gueltigAb: v.gueltigAb || null, gueltigBis: v.gueltigBis || null, regelstand: null,
  };
}

/**
 * Prüft die Form einer Vorgabe und, ob der Baukasten ihre Parameter rechnen kann.
 * Gibt die erste Abweisung als Text zurück, sonst null.
 * @param {any} v
 * @returns {string | null}
 */
export function pruefeVorgabe(v) {
  const G = VORGABEN_GRENZEN_FELD;
  if (!istObjekt(v)) return "Vorgabe: erwartet wird ein Datensatz.";
  const wo = `Vorgabe ${String(v.name || v.id || "").slice(0, 30)}`.trim();
  if (Object.keys(v).some((k) => !FELDER.includes(k) && !VORGABEN_SERVERFELDER.includes(k))) return `${wo}: unbekannte Felder.`;
  if (typeof v.id !== "string" || !ID.test(v.id)) return `${wo}: Kennung fehlt oder ist ungültig (Kleinbuchstaben, Ziffern, Bindestrich, höchstens ${G.idLaenge}).`;
  if (typeof v.name !== "string" || !v.name.trim() || v.name.length > G.name) return `${wo}: Name fehlt oder ist zu lang.`;
  if (v.beschreibung !== undefined && !textOk(v.beschreibung, G.beschreibung)) return `${wo}: Beschreibung ist zu lang.`;
  if (VERBOTEN.test(v.name) || VERBOTEN.test(String(v.beschreibung || "")))
    return `${wo}: Vorgaben nennen kein Personenmerkmal wie Gesundheit, Leistung oder Verhalten (Plan 6.3); bitte weglassen.`;
  if (!VORGABEN_REGELARTEN.includes(v.regelart)) return `${wo}: Regelart unbekannt.`;
  if (!istObjekt(v.parameter) || JSON.stringify(v.parameter).length > G.parameterZeichen) return `${wo}: Parameter fehlen oder sind zu lang.`;
  if (VERBOTEN.test(JSON.stringify(v.parameter))) return `${wo}: Parameter nennen ein Personenmerkmal wie Gesundheit, Leistung oder Verhalten (Plan 6.3); bitte weglassen.`;
  if (!VORGABEN_STAERKEN.includes(v.staerke)) return `${wo}: Stärke ist Muss, Soll oder Wunsch.`;
  if (!Number.isInteger(v.prioritaet) || v.prioritaet < 1 || v.prioritaet > 99) return `${wo}: Priorität ist eine ganze Zahl von 1 bis 99.`;
  if (!VORGABEN_BEZUEGE.includes(v.bezug)) return `${wo}: Bezugszeitraum ist Woche, Monat, Quartal oder Schichtrotation.`;
  if (!VORGABEN_STATUS.includes(v.status)) return `${wo}: Status ist Entwurf, aktiv oder inaktiv.`;
  for (const f of ["gueltigAb", "gueltigBis"]) if (v[f] !== undefined && v[f] !== null && v[f] !== "" && !istTag(v[f])) return `${wo}: ${f === "gueltigAb" ? "Gültig ab" : "Gültig bis"} ist kein Datum.`;
  if (v.gueltigAb && v.gueltigBis && v.gueltigAb > v.gueltigBis) return `${wo}: Gültig ab liegt nach gültig bis.`;

  const geltung = v.geltung;
  if (!istObjekt(geltung) || !VORGABEN_GELTUNG.includes(geltung.art)) return `${wo}: Geltung ist Betrieb, Einheit, Qualifikationsgruppe oder einzelne Personen.`;
  if (Object.keys(geltung).some((k) => !["art", "einheiten", "gruppen", "personen"].includes(k))) return `${wo}: Geltung hat unbekannte Felder.`;
  if (geltung.einheiten !== undefined && !idListe(geltung.einheiten, G.einheiten)) return `${wo}: Einheiten als Liste von Kennungen erwartet.`;
  if (geltung.gruppen !== undefined && !(Array.isArray(geltung.gruppen) && geltung.gruppen.length <= G.gruppen
    && geltung.gruppen.every((x) => typeof x === "string" && x.trim() && x.length <= G.gruppeLaenge && !VERBOTEN.test(x)))) return `${wo}: Qualifikationsgruppen (Namen von Qualifikationen) als kurze Texte ohne Personenmerkmal erwartet.`;
  if (geltung.personen !== undefined && !idListe(geltung.personen, G.personen)) return `${wo}: Personen als Liste von Kennungen erwartet.`;
  const hat = (k) => Array.isArray(geltung[k]) && geltung[k].length > 0;
  if (geltung.art === "einheit" && !hat("einheiten")) return `${wo}: Bei Geltung „Einheit" fehlt die Einheit.`;
  if (geltung.art === "gruppe" && !hat("gruppen")) return `${wo}: Bei Geltung „Qualifikationsgruppe" fehlt die Qualifikation.`;
  if (geltung.art === "personen" && !hat("personen")) return `${wo}: Bei Geltung „einzelne Personen" fehlt die Person.`;

  const g = v.grundlage;
  if (!istObjekt(g) || !VORGABEN_GRUNDLAGEN.includes(g.art)) return `${wo}: Grundlage ist Hausregel, Betriebsvereinbarung oder Tarif.`;
  if (Object.keys(g).some((k) => !["art", "fundstelle"].includes(k))) return `${wo}: Grundlage hat unbekannte Felder.`;
  if (g.fundstelle !== undefined && !textOk(g.fundstelle, G.fundstelle)) return `${wo}: Fundstelle ist zu lang.`;

  if (v.ausnahmen !== undefined) {
    const a = v.ausnahmen;
    if (!istObjekt(a) || Object.keys(a).some((k) => !["personen", "zeitraeume", "teilzeitAnteilig"].includes(k))) return `${wo}: Ausnahmen haben eine unbekannte Form.`;
    if (a.personen !== undefined && !idListe(a.personen, G.personen)) return `${wo}: Ausnahmen: Personen als Liste von Kennungen erwartet.`;
    if (a.teilzeitAnteilig !== undefined && typeof a.teilzeitAnteilig !== "boolean") return `${wo}: Ausnahmen: „Teilzeit anteilig" ist Ja oder Nein.`;
    /* Eine Mindestzahl freier Tage (Frei-/Ruhetage) wird nie anteilig nach unten gesetzt (Betreiberentscheidung I5-2). */
    if (a.teilzeitAnteilig === true && v.regelart === "zaehlregel" && istObjekt(v.parameter) && v.parameter.richtung === "mindestens"
      && String(v.parameter.ereignis === undefined || v.parameter.ereignis === null ? "" : v.parameter.ereignis).trim().toLowerCase() === "frei")
      return `${wo}: Eine Mindestzahl freier Tage gilt nie anteilig; „Teilzeit anteilig" ist hier nicht möglich.`;
    if (a.zeitraeume !== undefined && !(Array.isArray(a.zeitraeume) && a.zeitraeume.length <= G.zeitraeume
      && a.zeitraeume.every((z) => istObjekt(z) && Object.keys(z).every((k) => ["von", "bis"].includes(k)) && istTag(z.von) && istTag(z.bis) && z.von <= z.bis)))
      return `${wo}: Ausnahmen: Zeiträume als Liste mit Von und Bis erwartet.`;
  }

  const gf = groessenFehler(v);
  if (gf) return `${wo}: ${gf}`;
  /* Der Baukasten ist der Prüfer der Parameter: Er wirft bei unvollständigen Parametern und bei Personenmerkmalen. */
  try { pruefeRegel(vorgabeAlsRegel({ ...v, gueltigAb: null, gueltigBis: null }, { wirkend: true }), {}); }
  catch (e) { return `${wo}: ${String((e && e.message) || e).replace(/^Regelbaukasten:\s*/, "").slice(0, 200)}`; }
  return null;
}

/**
 * Die Vorgaben in der Sicht des Betriebsrats (Entscheidung 2026-11-25, 1.2). Solange der Schalter AUS ist: leer. Eingeschaltet: Zahl und Text
 * ohne Personenbezug (keine Personenkennungen in Geltung und Ausnahmen, keine Stempel-Personen).
 * @param {any} liste @param {boolean} [offen]
 */
export function vorgabenBetriebsratSicht(liste, offen = VORGABEN_BETRIEBSRAT_LESEN) {
  if (offen !== true || !Array.isArray(liste)) return [];
  const nimm = (o, felder) => Object.fromEntries(felder.filter((f) => o && Object.prototype.hasOwnProperty.call(o, f)).map((f) => [f, o[f]]));
  return liste.filter(istObjekt).map((v) => {
    const personenBezogen = istObjekt(v.geltung) && v.geltung.art === "personen";
    return {
      ...nimm(v, personenBezogen
        ? ["id", "name", "regelart", "parameter", "bezug", "staerke", "prioritaet", "status", "gueltigAb", "gueltigBis", "version", "geaendertAm", "aktiviertAm"]
        : ["id", "name", "beschreibung", "regelart", "parameter", "bezug", "staerke", "prioritaet", "status", "gueltigAb", "gueltigBis", "version", "geaendertAm", "aktiviertAm"]),
      ...(istObjekt(v.geltung) ? { geltung: nimm(v.geltung, ["art", "einheiten", "gruppen"]) } : {}),
      ...(istObjekt(v.grundlage) ? { grundlage: nimm(v.grundlage, ["art", "fundstelle"]) } : {}),
      ...(istObjekt(v.ausnahmen) ? { ausnahmen: nimm(v.ausnahmen, ["zeitraeume", "teilzeitAnteilig"]) } : {}),
    };
  });
}

/** Aktive Vorgaben. */
export const aktiveVorgaben = (liste) => (Array.isArray(liste) ? liste : []).filter((v) => istObjekt(v) && v.status === "aktiv");

/**
 * Der Schreibweg: prüft die übermittelte Liste gegen den gespeicherten Stand und setzt Wann/Wer.
 * Was unverändert ist, bleibt unberührt (auch Altbestand wird nicht nachträglich abgewiesen);
 * Neues oder Geändertes wird streng geprüft.
 *
 *   - Ändern, Anlegen, Aktivieren, Löschen: nur die Organisationsleitung (`darfOrgEdit`); für jede andere Rolle ist das Feld wirkungslos (der gespeicherte Stand gilt, kein 403).
 *   - Höchstens `grenze` aktive Vorgaben; ein Betrieb über der Grenze (Stufenwechsel nach unten)
 *     behält seine aktiven, kann aber keine weitere aktivieren.
 *   - Wann und Wer (geaendertAm/-Von, aktiviertAm/-Von, version) setzt der Server; Angaben des Clients werden verworfen.
 *
 * @param {any} altM gespeicherter Betrieb
 * @param {any} neuM übermittelter Betrieb
 * `ktx.wirksam` (W192): Prüfer „gleichzeitig wirksam“ (vorgabenwirkung.mjs, vorgabeWirksamFuerGrenze), für Stufen aus VORGABEN_ZAEHLT_WIRKSAM.
 *   Fehlt er, zählen alle aktiven (fail closed, nie mehr als bisher erlaubt). Ohne Import hier: vorgabenwirkung.mjs importiert diese Datei.
 * @param {{ darfOrgEdit: boolean, person: any, tarif?: any, jetzt: string, zeitBudgetMs?: number, wirksam?: (v: any) => boolean }} ktx
 * @returns {{ grund?: string, mandant?: any }}
 */
export function vorgabenZusammen(altM, neuM, { darfOrgEdit, person, tarif, jetzt, zeitBudgetMs = VORGABEN_ZEITBUDGET_MS, wirksam }) {
  if (!istObjekt(neuM)) return { mandant: neuM };
  const hatAlt = !!altM && Object.prototype.hasOwnProperty.call(altM, "vorgaben");
  const alt = Array.isArray(altM && altM.vorgaben) ? altM.vorgaben : [];
  const hatNeu = Object.prototype.hasOwnProperty.call(neuM, "vorgaben");
  /* Der gespeicherte Stand gilt: wie gespeichert (auch ein nicht listenförmiger Altbestand), oder ohne das Feld. */
  const gespeichert = () => {
    /* Reihenfolge der Felder bleibt (Abdrücke vergleichen sie). */
    const aus = {};
    for (const [k, v] of Object.entries(neuM)) {
      if (k !== "vorgaben") aus[k] = v;
      else if (hatAlt) aus[k] = altM.vorgaben;
    }
    if (hatAlt && !hatNeu) aus.vorgaben = altM.vorgaben;
    return { mandant: aus };
  };
  /* Wer org.edit nicht hat, sieht das Feld nicht und ändert es nicht: Was eine veraltete oder gefälschte Kopie
     mitschickt, ist wirkungslos (kein 403, damit eine Kopie, die sonst Erlaubtes ändert, nicht deswegen scheitert). */
  if (!darfOrgEdit || !hatNeu) return gespeichert();
  const neu = neuM.vorgaben;
  const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  /* Ohne Serverfelder vergleichen: Ein Rundweg ändert nichts, auch wenn die Stempel mitkommen. */
  const ohneStempel = (v) => { if (!istObjekt(v)) return v; const k = { ...v }; for (const f of VORGABEN_SERVERFELDER) delete k[f]; return k; };
  const altMap = new Map(alt.filter(istObjekt).map((v) => [v.id, v]));
  if (!Array.isArray(neu)) return { grund: "Vorgaben: erwartet wird eine Liste." };
  /* Nichts geändert (auch Altbestand ohne Prüfung): der gespeicherte Stand gilt, mitgeschickte Stempel sind wirkungslos. */
  if (hatAlt && gleich(neu.map(ohneStempel), alt.map(ohneStempel))) return gespeichert();
  if (!hatAlt && neu.length === 0) return gespeichert();
  if (neu.length > VORGABEN_GRENZEN_FELD.max) return { grund: `Vorgaben: höchstens ${VORGABEN_GRENZEN_FELD.max}.` };

  const ids = new Set();
  const aus = [];
  let aufwand = 0;
  const start = performance.now();
  /* Bezüge nur zum eigenen Betrieb (der übermittelte Betrieb, damit eine im selben Schritt angelegte Einheit oder Person zählt). */
  const kennungen = (l) => new Set((Array.isArray(l) ? l : []).filter(istObjekt).map((x) => String(x.id)));
  const bekannt = { einheiten: kennungen(neuM.einheiten), personen: kennungen(neuM.personen) };
  for (const v of neu) {
    const f = pruefeVorgabeKurz(v, altMap, bekannt);
    if (f) return { grund: f };
    if (ids.has(v.id)) return { grund: `Vorgabe ${String(v.id).slice(0, 30)}: Kennung kommt doppelt vor.` };
    ids.add(v.id);
    const vorher = altMap.get(v.id);
    const k = ohneStempel(v);
    if (vorher && gleich(k, ohneStempel(vorher))) { aus.push(vorher); continue; }
    /* „Erst testen, dann aktivieren" erzwingt der Server: Wer aktiv wird oder als aktive Vorgabe geändert wird, muss den Testlauf
       mit den Beispielfällen bestehen (nicht nur die Oberfläche). Deaktivieren und Entwürfe sind nicht daran gebunden. */
    if (v.status === "aktiv") {
      /* Kumulierter Deckel je Anfrage (Summe über alle Testläufe) und Zeitbudget, bevor gerechnet wird. */
      aufwand += vorgabeTestAufwand(k);
      if (aufwand > VORGABEN_AUFWAND_JE_ANFRAGE)
        return { grund: `Vorgaben: Der Rechenaufwand für die Tests ist in einer Anfrage zu groß (Grenze ${VORGABEN_AUFWAND_JE_ANFRAGE}); bitte weniger Vorgaben auf einmal aktivieren oder ändern.` };
      if (performance.now() - start >= zeitBudgetMs) return { grund: "Vorgaben: Die Tests dauern zu lange; bitte weniger Vorgaben auf einmal aktivieren oder ändern." };
      const t = vorgabeTestlauf(k);
      if (!t.ok) return { grund: `Vorgabe ${String(v.name || v.id).slice(0, 30)}: Vor dem Aktivieren muss der Test bestanden sein (${t.fehler || "Test nicht bestanden"}).` };
    }
    const st = { ...k, geaendertAm: jetzt, geaendertVon: person === undefined || person === null ? null : String(person),
      version: vorher && Number.isInteger(vorher.version) && vorher.version >= 1 ? vorher.version + 1 : 1 };
    if (v.status === "aktiv" && !(vorher && vorher.status === "aktiv")) { st.aktiviertAm = jetzt; st.aktiviertVon = st.geaendertVon; }
    /* Auch eine deaktivierte Vorgabe behält, wann und von wem sie aktiviert wurde: Daran hängt, dass sie nicht gelöscht werden kann (Teil 3). */
    else if (vorher) {
      if (vorher.aktiviertAm) st.aktiviertAm = vorher.aktiviertAm;
      else if (vorher.status !== "entwurf") st.aktiviertAm = vorher.geaendertAm || jetzt;   // Altbestand ohne Marke (aktiv oder inaktiv; inaktiv gilt als früher aktiv): bleibt nachweisbar, auch über den Wechsel zum Entwurf (Review #561, Befund 3, Rest-Befund A)
      if (vorher.aktiviertVon !== undefined) st.aktiviertVon = vorher.aktiviertVon;
      else if (vorher.status !== "entwurf") st.aktiviertVon = vorher.geaendertVon === undefined ? null : vorher.geaendertVon;
    }
    aus.push(st);
  }
  /* Deaktivieren statt Löschen (Entscheidung 2026-11-25, 1.3): Nur ein Entwurf, der nie aktiv war, lässt sich entfernen (inaktiv ohne Marke gilt als früher aktiv). */
  for (const [id, vorher] of altMap) {
    if (ids.has(id) || (vorher.status === "entwurf" && !vorher.aktiviertAm)) continue;
    return { grund: `Vorgabe ${String(vorher.name || id).slice(0, 30)}: Eine Vorgabe, die aktiv ist oder war, wird deaktiviert und nicht gelöscht (Nachweis der Änderungen).` };
  }
  const grenze = vorgabenGrenze(tarif);
  const nachWirkung = vorgabenZaehltWirksam(tarif) && typeof wirksam === "function";
  const zaehle = (/** @type {any[]} */ l) => (nachWirkung ? aktiveVorgaben(l).filter((v) => wirksam(v) === true).length : aktiveVorgaben(l).length);
  const aktivNeu = zaehle(aus);
  if (aktivNeu > grenze && aktivNeu > zaehle(alt))
    return { grund: nachWirkung
      ? `In dieser Preisstufe sind höchstens ${grenze} gleichzeitig wirksame Vorgaben möglich (derzeit ${aktivNeu}; Wünsche und Vorgaben, die nur im Testlauf rechnen, zählen nicht).`
      : `In dieser Preisstufe sind höchstens ${grenze} aktive Vorgaben möglich (derzeit ${aktivNeu}).` };

  /* Änderungsprotokoll: im Modulprotokoll des Betriebs (Aufbewahrung, Obergrenze und Löschweg wie dort); nur Art, Kennung, Zeit, Person,
     Version und die Namen der geänderten Felder — keine Werte. Die Person ist die Kennung, die der Server schon an der Vorgabe führt. */
  const wer = person === undefined || person === null ? null : String(person);
  const ereignisse = [];
  for (const v of aus) {
    const vorher = altMap.get(v.id);
    if (vorher === v) continue;
    const e = { modul: "vorgaben", regelId: vorgabeRegelId(v), am: jetzt, von: wer, version: v.version };
    if (!vorher) {
      ereignisse.push({ art: "vorgabe-angelegt", ...e });
      if (v.status === "aktiv") ereignisse.push({ art: "vorgabe-aktiviert", ...e });
      continue;
    }
    const felder = FELDER.filter((f) => f !== "id" && f !== "status" && !gleich(v[f], vorher[f]));
    if (vorher.status !== "aktiv" && v.status === "aktiv") ereignisse.push({ art: "vorgabe-aktiviert", ...e });
    else if (vorher.status === "aktiv" && v.status !== "aktiv") ereignisse.push({ art: "vorgabe-deaktiviert", ...e });
    else ereignisse.push({ art: "vorgabe-geaendert", ...e, felder });
  }
  for (const [id, vorher] of altMap) if (!ids.has(id)) ereignisse.push({ art: "vorgabe-geloescht", modul: "vorgaben", regelId: vorgabeRegelId(vorher), am: jetzt, von: wer, version: vorher.version });
  if (!ereignisse.length) return { mandant: { ...neuM, vorgaben: aus } };
  const einst = istObjekt(neuM.einstellungen) ? neuM.einstellungen : {};
  let bisher = Array.isArray(einst.modulprotokoll) ? einst.modulprotokoll : [];
  /* An der Grenze zuerst nach geprüfter Frist fällige Einträge entfernen (heute keine: Regel ungeprüft, FN-32); sonst bleibt die Grenze eine
     Sperre — außer fürs Deaktivieren, das immer geht. */
  /* Einträge der Bereichszuordnung (WP-19.4) zählen nicht mit (eigene Grenzen, Review #578 B-1). */
  /* Zahl ODER Bytes (Review #590 B-1, modulprotokollUeberGrenze). */
  if (modulprotokollUeberGrenze(bisher, ereignisse, "Deaktivieren")) bisher = modulprotokollFaellig({ einstellungen: { modulprotokoll: bisher } }, jetzt.slice(0, 10)).rest;
  const ueber = modulprotokollUeberGrenze(bisher, ereignisse, "Deaktivieren");
  if (ueber && ereignisse.some((x) => x.art !== "vorgabe-deaktiviert"))
    return { grund: `${ueber}alles andere wieder, sobald ältere Einträge nach einer geprüften Aufbewahrungsregel entfallen dürfen.` };
  return { mandant: { ...neuM, vorgaben: aus, einstellungen: { ...einst, modulprotokoll: [...bisher, ...ereignisse] } } };
}

/** Streng nur, wenn neu oder geändert (Altbestand bleibt stehen). */
function pruefeVorgabeKurz(v, altMap, bekannt) {
  if (!istObjekt(v)) return "Vorgabe: erwartet wird ein Datensatz.";
  const vorher = altMap.get(v.id);
  const k = { ...v }; for (const f of VORGABEN_SERVERFELDER) delete k[f];
  const kv = vorher ? { ...vorher } : null;
  if (kv) for (const f of VORGABEN_SERVERFELDER) delete kv[f];
  if (kv && JSON.stringify(k) === JSON.stringify(kv)) return null;
  return pruefeVorgabe(k) || pruefeBezuege(k, bekannt, vorher);
}

/** Einheiten und Personen in Geltung und Ausnahmen müssen dem eigenen Betrieb gehören (nicht aus einem anderen Betrieb, nicht erfunden).
 *  Was die gespeicherte Vorgabe schon nannte, bleibt zulässig (eine inzwischen gelöschte Kennung blockiert keine Änderung); neu hinzukommen darf nur Bekanntes. */
function pruefeBezuege(v, bekannt, vorher) {
  const wo = `Vorgabe ${String(v.name || v.id || "").slice(0, 30)}`.trim();
  /* Altbestand muss keine Liste tragen (Review #555): nur eine Liste zählt, alles andere ist leer. */
  const frueher = (...pfad) => { const l = pfad.reduce((o, k) => (o && o[k]) || [], vorher || {}); return new Set(Array.isArray(l) ? l.map(String) : []); };
  const fremd = (liste, menge, alt) => Array.isArray(liste) && liste.some((x) => !menge.has(String(x)) && !alt.has(String(x)));
  if (fremd(v.geltung && v.geltung.einheiten, bekannt.einheiten, frueher("geltung", "einheiten"))) return `${wo}: Geltung nennt eine Einheit, die es in diesem Betrieb nicht gibt.`;
  if (fremd(v.geltung && v.geltung.personen, bekannt.personen, frueher("geltung", "personen"))) return `${wo}: Geltung nennt eine Person, die es in diesem Betrieb nicht gibt.`;
  if (fremd(v.ausnahmen && v.ausnahmen.personen, bekannt.personen, frueher("ausnahmen", "personen"))) return `${wo}: Ausnahmen nennen eine Person, die es in diesem Betrieb nicht gibt.`;
  return null;
}

/* --------------------------------------------------------------------------
   Parameterfelder für die Oberfläche (Auswahlfelder statt freier Eingabe)
   -------------------------------------------------------------------------- */
const T = (pfad, label, typ = "text", extra = {}) => ({ pfad, label, typ, ...extra });
/** Felder je Regelart. typ: text | zahl | liste (Texte, Komma) | zahlenliste (Wochentage 0–6, Komma) | wahl. */
export const PARAMETER_FELDER = Object.freeze({
  zaehlregel: [T("ereignis", "Was wird gezählt"), T("fenster.art", "Zeitraum", "wahl", { optionen: ["kalendermonat", "kalenderjahr", "rollierend"] }),
    T("fenster.laenge", "Länge (nur rollierend)", "zahl", { optional: true }), T("fenster.einheit", "Einheit (nur rollierend)", "wahl", { optionen: ["tage", "wochen", "monate"], optional: true }),
    T("richtung", "Richtung", "wahl", { optionen: ["hoechstens", "mindestens"] }), T("grenze", "Grenze", "zahl")],
  grenzregel: [T("groesse", "Größe"), T("hoechstens", "Höchstens", "zahl", { optional: true }), T("mindestens", "Mindestens", "zahl", { optional: true })],
  besetzungsregel: [T("anforderungen.0.art", "Art", "wahl", { optionen: ["anzahl", "anzahlMit", "quoteMit"] }),
    T("anforderungen.0.merkmal", "Merkmal (Qualifikation)", "text", { optional: true }), T("anforderungen.0.min", "Mindestens", "zahl")],
  paarregel: [T("wenn", "Wenn vorhanden"), T("dann", "dann auch"), T("min", "Mindestens", "zahl", { optional: true })],
  musterregel: [T("art", "Muster", "wahl", { optionen: ["verbotenFolge", "hoechstensFolge", "montagFrei"] }),
    T("von", "Nach Dienstart(en)", "liste", { optional: true }), T("dann", "kein(e) Dienstart(en)", "liste", { optional: true }),
    T("klassen", "Dienstart(en) im Block", "liste", { optional: true }), T("max", "Höchstens in Folge", "zahl", { optional: true }),
    T("danachFrei", "Danach frei (Tage)", "zahl", { optional: true })],
  blockregel: [T("wochentage", "Wochentage (0 = Montag … 6 = Sonntag)", "zahlenliste")],
  verteilungsregel: [T("groesse", "Größe"), T("maxAbweichung", "Höchste Abweichung", "zahl")],
  wunschregel: [T("wunsch", "Wunsch", "wahl", { optionen: ["frei", "dienstart", "keineDienstart"] }), T("wochentage", "Wochentage (0 = Montag … 6 = Sonntag)", "zahlenliste"),
    T("klassen", "Dienstart(en)", "liste", { optional: true }), T("prioritaet", "Wichtigkeit (1 bis 5)", "zahl", { optional: true })],
});

const lies = (o, pfad) => pfad.split(".").reduce((x, k) => (x === undefined || x === null ? undefined : x[k]), o);
function setze(o, pfad, wert) {
  const teile = pfad.split(".");
  let x = o;
  teile.forEach((k, i) => {
    if (i === teile.length - 1) { x[k] = wert; return; }
    if (x[k] === undefined) x[k] = /^\d+$/.test(teile[i + 1]) ? [] : {};
    x = x[k];
  });
}

/** Parameter → Formularwerte (alles als Text). */
export function felderAusParametern(regelart, parameter) {
  const aus = {};
  for (const f of PARAMETER_FELDER[regelart] || []) {
    const w = lies(parameter, f.pfad);
    aus[f.pfad] = w === undefined || w === null ? "" : Array.isArray(w) ? w.join(", ") : String(w);
  }
  return aus;
}

/** Formularwerte (Text) → Parameter; leere optionale Felder entfallen. */
export function parameterAusFeldern(regelart, werte) {
  const p = {};
  for (const f of PARAMETER_FELDER[regelart] || []) {
    const roh = String((werte && werte[f.pfad]) ?? "").trim();
    if (roh === "") continue;
    /** @type {any} */
    let w = roh;
    if (f.typ === "zahl") { w = Number(roh.replace(",", ".")); if (!Number.isFinite(w)) continue; }
    else if (f.typ === "liste") w = roh.split(",").map((x) => x.trim()).filter(Boolean);
    else if (f.typ === "zahlenliste") w = roh.split(",").map((x) => Number(x.trim())).filter((x) => Number.isInteger(x));
    setze(p, f.pfad, w);
  }
  if (regelart === "blockregel" && p.wochentage === undefined) p.wochentage = [];
  return p;
}

/* --------------------------------------------------------------------------
   TESTLAUF mit Beispielfällen

   Erzeugt aus den Parametern je einen Fall, der die Vorgabe erfüllen, und einen,
   der sie verletzen muss, und lässt den Baukasten rechnen. Das zeigt, dass die
   Vorgabe so rechnet, wie sie gemeint ist — es ist keine Prüfung des echten Plans
   (das ist die Anbindung in WP-I5). Synthetische Daten, keine Personen.
   -------------------------------------------------------------------------- */
const TAG0 = "2026-03-02"; // ein Montag
const addT = (tag, n) => { const d = new Date(`${tag}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/**
 * Beispielfälle für eine Vorgabe: [{ id, erwartet: "erfuellt" | "verletzt", kontext }] oder null,
 * wenn für diese Regelart oder diese Parameter kein Beispiel erzeugt werden kann.
 * @param {any} v
 */
export function beispielFaelle(v) {
  const p = (v && v.parameter) || {};
  if (groessenFehler(v)) return null;   // Selbstschutz: nie Listen in der Größe ungeprüfter Parameter anlegen
  const tage = (start, klassen) => Object.fromEntries(klassen.map((k, i) => [addT(start, i), k]));
  switch (v && v.regelart) {
    case "zaehlregel": {
      const g = Number(p.grenze);
      if (!Number.isInteger(g) || g < 0 || !p.fenster) return null;
      const stich = "2026-03-31";
      /* W67 (R10): Die Ereignisse liegen im Fenster der Regel (bisher immer ab 01.03. — bei rollierenden Fenstern und
         Grenzen über 31 zählten sie nicht). Gezählt werden verschiedene Tage; passt die Zahl nicht ins Fenster, fehlt der
         Fall: „höchstens“ ohne möglichen Verstoß hat nur den erfüllenden Fall, „mindestens“ über der Fenstergröße keinen. */
      let z;
      try { z = zeitraum(p.fenster, stich); } catch { return null; }
      const fensterTage = [];
      for (let t = z.von; t <= z.bis && fensterTage.length <= g + 1; t = addT(t, 1)) fensterTage.push(t);
      const ereig = (n) => (n >= 0 && n <= fensterTage.length ? fensterTage.slice(0, n) : null);
      const bis = p.richtung === "hoechstens";
      const ok = ereig(bis ? Math.min(g, fensterTage.length) : g), daneben = bis ? ereig(g + 1) : (g >= 1 ? ereig(g - 1) : null);
      if (!ok) return null;
      return [{ id: "1-genau-an-der-grenze", erwartet: "erfuellt", kontext: { ereignisse: ok, stichtag: stich } },
        ...(daneben ? [{ id: "2-eins-daneben", erwartet: "verletzt", kontext: { ereignisse: daneben, stichtag: stich } }] : [])];
    }
    case "grenzregel": {
      const h = p.hoechstens, m = p.mindestens;
      const hat = (x) => typeof x === "number" && Number.isFinite(x);
      if (!hat(h) && !hat(m)) return null;
      const ok = hat(h) ? h : m;
      return [{ id: "1-an-der-grenze", erwartet: "erfuellt", kontext: { wert: ok } },
        { id: "2-ueber-der-grenze", erwartet: "verletzt", kontext: { wert: hat(h) ? h + 1 : m - 1 } }];
    }
    case "verteilungsregel": {
      const a = Number(p.maxAbweichung);
      if (!Number.isFinite(a) || a < 0) return null;
      return [{ id: "1-gleichmaessig", erwartet: "erfuellt", kontext: { werte: { p1: 2, p2: 2 + a } } },
        { id: "2-ungleich", erwartet: "verletzt", kontext: { werte: { p1: 2, p2: 3 + a } } }];
    }
    case "paarregel": {
      if (!p.wenn || !p.dann) return null;
      const min = p.min === undefined ? 1 : Number(p.min);
      const dann = Array.from({ length: min }, (_, i) => ({ id: `d${i}`, merkmale: [p.dann] }));
      return [{ id: "1-mit-partner", erwartet: "erfuellt", kontext: { personen: [{ id: "w", merkmale: [p.wenn] }, ...dann] } },
        { id: "2-allein", erwartet: "verletzt", kontext: { personen: [{ id: "w", merkmale: [p.wenn] }] } }];
    }
    case "besetzungsregel": {
      const a = p.anforderungen && p.anforderungen[0];
      if (!a) return null;
      const mit = (m, n) => Array.from({ length: n }, (_, i) => ({ id: `m${i}`, merkmale: [m] }));
      const ohne = (n) => Array.from({ length: n }, (_, i) => ({ id: `o${i}`, merkmale: [] }));
      if (a.art === "anzahl" && Number.isInteger(a.min) && a.min >= 1) return [{ id: "1-genug", erwartet: "erfuellt", kontext: { personen: ohne(a.min) } },
        { id: "2-zu-wenige", erwartet: "verletzt", kontext: { personen: ohne(a.min - 1) } }];
      if (a.art === "anzahlMit" && a.merkmal && Number.isInteger(a.min) && a.min >= 1) return [{ id: "1-genug", erwartet: "erfuellt", kontext: { personen: mit(a.merkmal, a.min) } },
        { id: "2-zu-wenige", erwartet: "verletzt", kontext: { personen: [...mit(a.merkmal, a.min - 1), ...ohne(1)] } }];
      if (a.art === "quoteMit" && a.merkmal) {
        /* W67 (R10): „Anteil mit Merkmal“ — 100 synthetische Personen; erfüllt genau an der Grenze, verletzt eine Person daneben. */
        const N = 100, E = 1e-9;
        const zahlOk = (x) => typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 1;
        const hatMin = zahlOk(a.min), hatMax = zahlOk(a.max);
        if ((!hatMin && !hatMax) || (hatMin && hatMax && a.min > a.max)) return null;
        const k = hatMin ? Math.ceil(a.min * N - E) : Math.floor(a.max * N + E);
        if (hatMax && k > Math.floor(a.max * N + E)) return null;
        const kv = hatMin && k >= 1 ? k - 1 : (hatMax && Math.floor(a.max * N + E) + 1 <= N ? Math.floor(a.max * N + E) + 1 : null);
        const fall = (n) => [...mit(a.merkmal, n), ...ohne(N - n)];
        return [{ id: "1-anteil-an-der-grenze", erwartet: "erfuellt", kontext: { personen: fall(k) } },
          ...(kv === null ? [] : [{ id: "2-anteil-daneben", erwartet: "verletzt", kontext: { personen: fall(kv) } }])];
      }
      return null;
    }
    case "musterregel": {
      if (p.art === "verbotenFolge" && Array.isArray(p.von) && Array.isArray(p.dann) && p.von.length && p.dann.length) {
        const frei = "frei";
        return [{ id: "1-ohne-folge", erwartet: "erfuellt", kontext: { tage: tage(TAG0, [p.von[0], frei]), von: TAG0, bis: addT(TAG0, 1) } },
          { id: "2-mit-folge", erwartet: "verletzt", kontext: { tage: tage(TAG0, [p.von[0], p.dann[0]]), von: TAG0, bis: addT(TAG0, 1) } }];
      }
      if (p.art === "hoechstensFolge" && Array.isArray(p.klassen) && p.klassen.length && Number.isInteger(p.max) && p.max >= 1) {
        const danach = Number.isInteger(p.danachFrei) ? p.danachFrei : 0;
        const k = (n) => Array(n).fill(p.klassen[0]);
        const frei = Array(danach).fill("frei");
        /* W67 (R10): ein freier Tag vor dem Block — ein Block am ersten Tag des Zeitraums ist im Baukasten ehrlich „offen“
           (er könnte vorher begonnen haben), der erfüllende Fall bestand deshalb nie. */
        const ok = ["frei", ...k(p.max), ...frei, "frei"], zuLang = ["frei", ...k(p.max + 1), ...frei, "frei"];
        return [{ id: "1-im-Rahmen", erwartet: "erfuellt", kontext: { tage: tage(TAG0, ok), von: TAG0, bis: addT(TAG0, ok.length - 1) } },
          { id: "2-zu-lang", erwartet: "verletzt", kontext: { tage: tage(TAG0, zuLang), von: TAG0, bis: addT(TAG0, zuLang.length - 1) } }];
      }
      if (p.art === "montagFrei" && Array.isArray(p.klassen) && p.klassen.length) {
        /* Samstag, Sonntag, Montag nach TAG0 (ein Montag). */
        const sa = addT(TAG0, 5);
        const k = p.klassen[0];
        return [{ id: "1-montag-frei", erwartet: "erfuellt", kontext: { tage: tage(sa, [k, k, "frei"]), von: sa, bis: addT(sa, 2) } },
          { id: "2-montag-dienst", erwartet: "verletzt", kontext: { tage: tage(sa, [k, k, k]), von: sa, bis: addT(sa, 2) } }];
      }
      return null;
    }
    case "blockregel": {
      if (!Array.isArray(p.wochentage) || p.wochentage.length < 2) return null;
      const bis = addT(TAG0, 6);
      const alle = (a, b) => Object.fromEntries(Array.from({ length: 7 }, (_, i) => [addT(TAG0, i), p.wochentage.includes(i) ? (i === p.wochentage[0] ? a : b) : "frei"]));
      return [{ id: "1-gleich", erwartet: "erfuellt", kontext: { tage: alle("F", "F"), von: TAG0, bis } },
        { id: "2-verschieden", erwartet: "verletzt", kontext: { tage: alle("F", "N"), von: TAG0, bis } }];
    }
    case "wunschregel": {
      if (!Array.isArray(p.wochentage) || !p.wochentage.length) return null;
      const bis = addT(TAG0, 6);
      const klassen = Array.isArray(p.klassen) ? p.klassen : [];
      let gut, schlecht;
      if (p.wunsch === "frei") { gut = "frei"; schlecht = "F"; }
      else if (p.wunsch === "dienstart" && klassen.length) { gut = klassen[0]; schlecht = "frei"; }
      else if (p.wunsch === "keineDienstart" && klassen.length) { gut = "frei"; schlecht = klassen[0]; }
      else return null;
      const wochen = (k) => Object.fromEntries(Array.from({ length: 7 }, (_, i) => [addT(TAG0, i), p.wochentage.includes(i) ? k : (k === gut ? schlecht : gut)]));
      return [{ id: "1-erfuellt", erwartet: "erfuellt", kontext: { tage: wochen(gut), von: TAG0, bis } },
        { id: "2-nicht-erfuellt", erwartet: "verletzt", kontext: { tage: wochen(schlecht), von: TAG0, bis } }];
    }
    default: return null;
  }
}

/**
 * Testlauf einer Vorgabe (auch eines Entwurfs) gegen Fälle; ohne Fälle gegen die Beispielfälle.
 * Ein Fehler der Parameter wird zum Ergebnis `fehler`, nie zur Ausnahme.
 * @param {any} v
 * @param {Array<{ id: string, kontext: any, erwartet?: string }>} [faelle]
 */
export function vorgabeTestlauf(v, faelle) {
  const f = pruefeVorgabe(v);
  if (f) return { ok: false, fehler: f, ergebnisse: [] };
  const fall = faelle || beispielFaelle(v);
  if (!fall || !fall.length) return { ok: false, fehler: "Für diese Vorgabe gibt es noch keine Beispielfälle.", ergebnisse: [] };
  let lauf;
  try { lauf = testlauf(vorgabeAlsRegel({ ...v, gueltigAb: null, gueltigBis: null }, { wirkend: true }), fall); }
  catch { return { ok: false, fehler: "Der Test konnte mit diesen Werten nicht gerechnet werden.", ergebnisse: [] }; }   // nie zur Ausnahme (Rest-Befund B)
  const erwartet = new Map(fall.map((x) => [x.id, x.erwartet]));
  const ergebnisse = lauf.ergebnisse.map((e) => ({ ...e, erwartet: erwartet.get(e.id) || null, stimmt: erwartet.get(e.id) ? erwartet.get(e.id) === e.status : null }));
  return { ok: ergebnisse.every((e) => e.stimmt !== false), fehler: null, anzahl: lauf.anzahl, ergebnisse };
}
