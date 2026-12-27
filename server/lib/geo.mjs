/* ==========================================================================
   GEO-PRÜFUNG BEIM STEMPELN — die eine Stelle

   Bis hierher stand die Ortsprüfung in server/funktionen/daten.mjs (und als
   ungenutzte Kopie in der Oberfläche). Sie kannte weder die Genauigkeit der
   Messung noch gültige Wertebereiche: Ein Breitengrad jenseits von 90°
   konnte über die Periodizität der Haversine-Formel als „am Einsatzort"
   gelten, und gespeichert wurde die exakte Entfernung im Text.

   Grundsätze (Geo-Spezifikation, Entscheidungen E3, E4, E7):
   - Die Geo-Prüfung ist nie Voraussetzung für die Arbeitszeit. Jedes Urteil
     wird zusammen mit der Stempelzeit gespeichert, keines lehnt sie ab.
   - Drei Zustände: INNERHALB, AUSSERHALB, NICHT_BEWERTBAR. Ungültige oder
     fehlende Daten ergeben NICHT_BEWERTBAR — nie INNERHALB, nie AUSSERHALB.
   - Mit d = Entfernung, a = Genauigkeit, r = Radius:
       d + a ≤ r → INNERHALB;  d − a > r → AUSSERHALB;  sonst NICHT_BEWERTBAR.
     a > 100 m: Qualitätswarnung; a > 1000 m: zwingend NICHT_BEWERTBAR.
   - Rohkoordinate und exakte Entfernung leben nur in der Anfrage. Dauerhaft:
     Status, Grund, gerundete Entfernung, Genauigkeit, Referenzort.
   - Ist die Prüfung im Betrieb aus (einstellungen.geoPruefung, Vorgabe aus),
     wird nichts gemessen und nichts geprüft: NICHT_BEWERTBAR / pruefung_aus.

   Spätere Ortsquellen (Einsatzorte je Dienst) kommen in referenzOrt hinzu —
   hier, nicht in einer zweiten Prüfung.
   P2 (ISSUE:12): Tageszuordnungen in m.einsatzortAm["personId|JJJJ-MM-TT"]
   überschreiben die Dienstart-Vorgabe mit sauberem Fallback und Fail-closed.
   ========================================================================== */

import { geplanterDienst } from "./zeiterfassung.mjs";

export const INNERHALB = "INNERHALB";
export const AUSSERHALB = "AUSSERHALB";
export const NICHT_BEWERTBAR = "NICHT_BEWERTBAR";

export const RADIUS_VORGABE = 200;
export const RADIUS_MIN = 25;
export const RADIUS_MAX = 5000;
export const GENAUIGKEIT_WARNUNG = 100;
export const GENAUIGKEIT_GRENZE = 1000;
export const GENAUIGKEIT_MAX = 100000;

const zahl = (x) => typeof x === "number" && Number.isFinite(x);

/** Abstand zweier Koordinaten in Metern (Haversine, Erdradius 6 371 km), auf ganze Meter. */
export function abstandMeter(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const bogen = (g) => (g * Math.PI) / 180;
  const dLat = bogen(lat2 - lat1);
  const dLon = bogen(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(bogen(lat1)) * Math.cos(bogen(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export const koordinateGueltig = (lat, lon) => zahl(lat) && zahl(lon)
  && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
export const genauigkeitGueltig = (a) => zahl(a) && a > 0 && a <= GENAUIGKEIT_MAX;
export const radiusGueltig = (r) => zahl(r) && r >= RADIUS_MIN && r <= RADIUS_MAX;

/* --------------------------------------------------------------------------
   STANDORTANGABEN BEIM SCHREIBEN

   Dieselben Wertebereiche wie in der Prüfung, an einer Stelle: Breite
   −90…90, Länge −180…180, Umkreis 25…5000 m, jeweils als endliche Zahl.
   Fehlende Werte (undefined, null) sind erlaubt — ein Standort ohne
   Koordinaten ist gültig, er ist nur nicht prüfbar.

   Geprüft wird nur, was neu ist oder sich ändert. Ein früher gespeicherter
   ungültiger Wert blockiert keinen unabhängigen Schreibvorgang; die Prüfung
   beim Stempeln behandelt ihn als NICHT_BEWERTBAR. Ungültiges wird
   abgewiesen, nicht still korrigiert.
   -------------------------------------------------------------------------- */
/* Herkunft der Koordinate (B2): beschreibt die Herkunft, nicht die Qualität. */
export const GEO_QUELLEN = Object.freeze(["adresse", "geraet", "karte", "manuell"]);
/* Art eines Einsatzorts (B9). Neutrale Kategorien, keine Personen. */
export const EINSATZORT_ARTEN = Object.freeze(["kunde", "objekt", "patient", "baustelle", "sonstiger"]);
/* Vorgabe-Umkreis am Einsatzort, wenn keiner hinterlegt ist (B9); am Standort gilt RADIUS_VORGABE. */
export const EINSATZORT_RADIUS_VORGABE = 100;

const datumGueltig = (x) => {
  if (typeof x !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
  const d = new Date(`${x}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === x;
};
const STANDORT_FELDER = {
  lat: { gueltig: (x) => zahl(x) && x >= -90 && x <= 90, text: "Der Breitengrad muss eine Zahl zwischen −90 und 90 sein." },
  lon: { gueltig: (x) => zahl(x) && x >= -180 && x <= 180, text: "Der Längengrad muss eine Zahl zwischen −180 und 180 sein." },
  radius: { gueltig: radiusGueltig, text: `Der Umkreis muss eine Zahl zwischen ${RADIUS_MIN} und ${RADIUS_MAX} Metern sein.` },
  koordinatenQuelle: { gueltig: (x) => GEO_QUELLEN.includes(x), text: `Die Quelle der Koordinate muss „${GEO_QUELLEN.join("“, „")}“ sein.` },
  koordinatenGeprueftAm: { gueltig: datumGueltig, text: "Das Datum der Bestätigung muss ein gültiges Datum im Format JJJJ-MM-TT sein." },
  art: { gueltig: (x) => EINSATZORT_ARTEN.includes(x), text: `Die Art muss „${EINSATZORT_ARTEN.join("“, „")}“ sein.` },
  aktiv: { gueltig: (x) => typeof x === "boolean", text: "Das Feld „aktiv“ muss ja oder nein sein." },
};
const gesetzt = (x) => x !== undefined && x !== null;

/** Grund, warum eine neue oder geänderte Standortangabe ungültig ist — oder null. */
export function standorteFehler(alteStandorte, neueStandorte) {
  const alt = new Map((Array.isArray(alteStandorte) ? alteStandorte : []).filter((s) => s && typeof s === "object")
    .map((s) => [String(s.id), s]));
  for (const st of Array.isArray(neueStandorte) ? neueStandorte : []) {
    if (!st || typeof st !== "object") continue;
    const vorher = alt.get(String(st.id));
    for (const [feld, regel] of Object.entries(STANDORT_FELDER)) {
      const wert = st[feld];
      if (!gesetzt(wert)) continue;
      if (vorher && Object.is(vorher[feld], wert)) continue;          // unverändert: Altbestand blockiert nicht
      if (!regel.gueltig(wert)) return `Standort „${st.name || st.id}": ${regel.text}`;
    }
  }
  return null;
}

/** Dasselbe über alle Betriebe eines Bestands (zugeordnet über die Betriebskennung). */
export function bestandStandorteFehler(altBestand, neuBestand) {
  const alt = new Map((altBestand && Array.isArray(altBestand.mandanten) ? altBestand.mandanten : [])
    .filter((m) => m && typeof m === "object").map((m) => [String(m.id), m]));
  for (const m of neuBestand && Array.isArray(neuBestand.mandanten) ? neuBestand.mandanten : []) {
    if (!m || typeof m !== "object") continue;
    const vorher = alt.get(String(m.id)) || {};
    const grund = standorteFehler(vorher.standorte, m.standorte) || standorteFehler(vorher.einsatzorte, m.einsatzorte);   // Einsatzorte: dieselben Wertebereiche (WP-20)
    if (grund) return grund;
  }
  return null;
}

/** Ist die Geo-Prüfung in diesem Betrieb eingeschaltet? Fehlt das Feld: aus. */
export const geoAktiv = (m) => !!(m && m.einstellungen && m.einstellungen.geoPruefung === true);

/**
 * Entfernung, wie sie dauerhaft gespeichert wird (E4): unter 1 km auf 50 m,
 * 1 bis 5 km auf 100 m, darüber nur „>5 km". Als Zeichenkette.
 */
export function entfernungRunden(d) {
  if (!zahl(d) || d < 0) return null;
  if (d < 1000) {
    const r = Math.round(d / 50) * 50;
    if (r < 1000) return String(r);
  }
  if (d <= 5000) return String(Math.min(5000, Math.round(d / 100) * 100));
  return ">5 km";
}

/** Lesbare Form einer gerundeten Entfernung. */
export function entfernungText(gerundet) {
  if (gerundet === null || gerundet === undefined) return "";
  if (gerundet === ">5 km") return "mehr als 5 km";
  const n = Number(gerundet);
  return n < 1000 ? `ca. ${n} m` : `ca. ${String(n / 1000).replace(".", ",")} km`;
}

/** Bundesland eines Standorts — ältere Bestände nennen das Feld „land". */
export const standortBundesland = (st) => (st && (st.bundesland || st.land)) || null;

/** Welche Einheit hat die Person an diesem Tag? */
export function einheitAm(person, datum) {
  const liste = (person && Array.isArray(person.zugehoerigkeit) ? person.zugehoerigkeit : [])
    .filter((z) => z && (!z.ab || z.ab <= datum))
    .sort((a, b) => String(a.ab || "").localeCompare(String(b.ab || "")));
  return liste.length ? liste[liste.length - 1].einheitId : null;
}

/* --------------------------------------------------------------------------
   ORT JE DIENST (WP-20)

   Eine Dienstart kann ihren eigenen Referenzort haben (dienstart.ortModus):
     standort      (Vorgabe) der Standort der Einheit am Tag
     einsatzort    ein Einsatzort des Betriebs aus m.einsatzorte (dienstart.einsatzortId);
                   getrennt von den Standorten, die Preis und Feiertage bestimmen
     aussendienst  kein fester Ort — nichts wird gemessen oder verglichen
   Der Betrieb wählt außerdem, wie streng geprüft wird (geoModus):
     aus       Schalter geoPruefung aus: nichts wird gemessen
     hinweis   (Vorgabe, wenn an) Ergebnis wird gespeichert und angezeigt
     pflicht   dazu bekommt ein Stempel, dessen Ort nicht bestätigt ist, die
               Markierung ORT_PRUEFEN — die Leitung klärt es. Abgelehnt wird
               nie (E3): Die Arbeitszeit wird in jedem Fall erfasst.
   -------------------------------------------------------------------------- */
export const ORT_MODI = Object.freeze(["standort", "einsatzort", "aussendienst"]);
export const GEO_MODI = Object.freeze(["aus", "hinweis", "pflicht"]);
export const MARKIERUNG_ORT = "ORT_PRUEFEN";
/** Die Bestätigung, die die Leitung für den Pflichtmodus gibt (Server verlangt sie in derselben Anfrage). */
export const GEO_MODUS_TEXT = "Datenschutz und Mitbestimmung für die verpflichtende Standortprüfung (Markierung bei abweichendem Ort) wurden betrieblich geprüft.";

/** Der Ortsmodus einer Dienstart; fehlend oder unbekannt: der Standort der Einheit. */
export const dienstOrtModus = (da) => (da && typeof da === "object" && ORT_MODI.includes(da.ortModus) ? da.ortModus : "standort");

/** Der Prüfmodus des Betriebs. „pflicht" wirkt nur bei eingeschaltetem Schalter. */
export function geoModus(m) {
  if (!geoAktiv(m)) return "aus";
  return m.einstellungen.geoModus === "pflicht" ? "pflicht" : "hinweis";
}

/**
 * Abstandsklasse statt Zahl: innerhalb | bis_1km | bis_5km | ueber_5km, oder
 * null, wenn kein Abstand bekannt ist. Mehr als die Klasse braucht niemand,
 * der den Befund liest — und bei Einsatzorten wird nur sie gespeichert.
 */
export function abstandsklasse(status, d) {
  if (status === INNERHALB) return "innerhalb";
  if (!zahl(d) || d < 0) return null;
  return d <= 1000 ? "bis_1km" : d <= 5000 ? "bis_5km" : "ueber_5km";
}
const KLASSE_TEXT = { bis_1km: "weniger als 1 km", bis_5km: "1 bis 5 km", ueber_5km: "mehr als 5 km" };

/** Die Dienstart, die an diesem Tag für die Person geplant ist (oder null). */
function dienstartAm(m, person, datum) {
  try {
    const id = geplanterDienst(m, person, datum);
    return id ? (Array.isArray(m.dienstarten) ? m.dienstarten : []).find((x) => x && x.id === id) || null : null;
  } catch { return null; }
}

/* --------------------------------------------------------------------------
   TAGESZUORDNUNG EINSATZORT (Geo P2, ISSUE:12)

   m.einsatzortAm["personId|JJJJ-MM-TT"] = {
     ortModus: "standort" | "einsatzort" | "aussendienst",
     einsatzortId?: string,   // Pflicht bei ortModus „einsatzort"
     dienstId?: string,       // optional: gilt nur, wenn dieser Dienst anliegt
     geaendertAm?: string,    // nur vom Server (ortAngabenZusammen)
     geaendertVon?: string,   // nur vom Server (ortAngabenZusammen)
   }
   Keine Rohkoordinaten, kein Umkreis in der Zuordnung — Ziel ist immer ein
   Einsatzort aus m.einsatzorte (oder der Einheitsstandort / Außendienst).
   -------------------------------------------------------------------------- */
export const EINSATZORT_AM_FELDER = Object.freeze(["ortModus", "einsatzortId", "dienstId", "geaendertAm", "geaendertVon"]);
export const EINSATZORT_AM_MAX_EINTRAG = 200_000;
const EINSATZORT_AM_ID_MAX = 120;
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** Zerlegt „personId|JJJJ-MM-TT“ mit echter Kalenderprüfung; null bei falscher Form. */
export function einsatzortAmSchluessel(k) {
  if (typeof k !== "string") return null;
  const i = k.lastIndexOf("|");
  if (i < 1 || i > EINSATZORT_AM_ID_MAX) return null;
  const pid = k.slice(0, i);
  const tag = k.slice(i + 1);
  return datumGueltig(tag) ? { pid, tag } : null;
}

/**
 * Wirksame Tageszuordnung aus m.einsatzortAm für (Person, Datum, Dienstart).
 * Liefert null, wenn keine Zuordnung greift (sauberer Fallback auf Dienstart) —
 * oder ein Objekt `{ ortModus, einsatzortId, dienstId, quelle: "zuordnung" }`,
 * bei beschädigtem Eintrag `{ ungueltig: true, ortModus: "einsatzort", einsatzortId: null, grund: "einsatzort_ungueltig", quelle: "zuordnung" }` (Fail-closed).
 * @param {any} m
 * @param {any} person
 * @param {string} datum
 * @param {string | null} [dienstId]
 */
export function einsatzortAm(m, person, datum, dienstId = null) {
  if (!istObjekt(m) || !istObjekt(m.einsatzortAm)) return null;
  if (!person || person.id === undefined || person.id === null || typeof datum !== "string" || !datumGueltig(datum)) return null;
  const key = `${person.id}|${datum}`;
  if (!hat(m.einsatzortAm, key)) return null;
  const e = m.einsatzortAm[key];
  if (e === undefined) return null;
  if (!istObjekt(e)) {
    return { quelle: "zuordnung", ungueltig: true, ortModus: "einsatzort", einsatzortId: null, dienstId: null, grund: "einsatzort_ungueltig" };
  }
  /* Ist dienstId an der Zuordnung gesetzt, gilt sie nur für genau diesen Dienst — sonst sauberer Fallback. */
  if (gesetzt(e.dienstId)) {
    if (typeof e.dienstId !== "string" || !e.dienstId) {
      return { quelle: "zuordnung", ungueltig: true, ortModus: "einsatzort", einsatzortId: null, dienstId: null, grund: "einsatzort_ungueltig" };
    }
    if (!dienstId || String(e.dienstId) !== String(dienstId)) return null;
  }
  if (!ORT_MODI.includes(e.ortModus)) {
    return { quelle: "zuordnung", ungueltig: true, ortModus: "einsatzort", einsatzortId: null, dienstId: typeof e.dienstId === "string" ? e.dienstId : null, grund: "einsatzort_ungueltig" };
  }
  if (e.ortModus === "einsatzort") {
    if (typeof e.einsatzortId !== "string" || !e.einsatzortId) {
      return { quelle: "zuordnung", ungueltig: true, ortModus: "einsatzort", einsatzortId: null, dienstId: typeof e.dienstId === "string" ? e.dienstId : null, grund: "einsatzort_ungueltig" };
    }
    return { quelle: "zuordnung", ungueltig: false, ortModus: "einsatzort", einsatzortId: e.einsatzortId, dienstId: typeof e.dienstId === "string" ? e.dienstId : null, grund: null };
  }
  return { quelle: "zuordnung", ungueltig: false, ortModus: e.ortModus, einsatzortId: null, dienstId: typeof e.dienstId === "string" ? e.dienstId : null, grund: null };
}

/** Wie viele Einträge in m.einsatzortAm verweisen auf diesen Einsatzort? */
export function einsatzortAmVerwendet(m, einsatzortId) {
  if (!istObjekt(m) || !istObjekt(m.einsatzortAm) || typeof einsatzortId !== "string" || !einsatzortId) return 0;
  let n = 0;
  for (const e of Object.values(m.einsatzortAm)) {
    if (istObjekt(e) && e.ortModus === "einsatzort" && e.einsatzortId === einsatzortId) n += 1;
  }
  return n;
}

/** Standort der Einheit einer Person an einem Tag — nie ein Rückfall auf standorte[0]. */
function einheitsStandortAm(m, person, datum) {
  const orte = m && Array.isArray(m.standorte) ? m.standorte : [];
  const eid = einheitAm(person, datum);
  const einheit = (m && Array.isArray(m.einheiten) ? m.einheiten : []).find((x) => x && x.id === eid);
  return (einheit && orte.find((x) => x && x.id === einheit.standortId)) || null;
}

/** Interne Auflösung mit Priorität: einsatzortAm → Dienstart → Standort der Einheit. */
function referenzAufloesen(m, person, datum, dienstart) {
  const dId = dienstart && dienstart.id !== undefined && dienstart.id !== null ? String(dienstart.id) : null;
  const zuordnung = einsatzortAm(m, person, datum, dId);
  if (zuordnung) {
    if (zuordnung.ungueltig) {
      return { quelle: "zuordnung", ortModus: "einsatzort", st: null, einsatzortId: zuordnung.einsatzortId, grund: zuordnung.grund || "einsatzort_ungueltig" };
    }
    if (zuordnung.ortModus === "aussendienst") {
      return { quelle: "zuordnung", ortModus: "aussendienst", st: null, einsatzortId: null, grund: null };
    }
    if (zuordnung.ortModus === "einsatzort") {
      const st = (Array.isArray(m && m.einsatzorte) ? m.einsatzorte : []).find((x) => x && x.id === zuordnung.einsatzortId) || null;
      return { quelle: "zuordnung", ortModus: "einsatzort", st, einsatzortId: zuordnung.einsatzortId, grund: st ? null : "kein_referenzort" };
    }
    return { quelle: "zuordnung", ortModus: "standort", st: einheitsStandortAm(m, person, datum), einsatzortId: null, grund: null };
  }
  const modus = dienstOrtModus(dienstart);
  if (modus === "aussendienst") return { quelle: "dienstart", ortModus: "aussendienst", st: null, einsatzortId: null, grund: null };
  if (modus === "einsatzort") {
    const eoId = dienstart && typeof dienstart.einsatzortId === "string" ? dienstart.einsatzortId : null;
    const st = (Array.isArray(m && m.einsatzorte) ? m.einsatzorte : []).find((x) => x && eoId && x.id === eoId) || null;
    return { quelle: "dienstart", ortModus: "einsatzort", st, einsatzortId: eoId, grund: null };
  }
  return { quelle: "dienstart", ortModus: "standort", st: einheitsStandortAm(m, person, datum), einsatzortId: null, grund: null };
}

/**
 * Der Referenzort für ein Stempelereignis: zuerst eine Tageszuordnung in
 * m.einsatzortAm, sonst der Ort der Dienstart (ortModus „einsatzort“ oder
 * „aussendienst“), sonst der Standort der Einheit am Tag. Ist das Ziel eines
 * Einsatzorts nicht auffindbar oder eine Zuordnung ungültig, gibt es keinen
 * (null) — nie einen Rückfall auf den Standort oder die Dienstart.
 */
export function referenzOrt(m, person, datum, dienstart) {
  return referenzAufloesen(m, person, datum, dienstart).st || null;
}

/* Gründe, die das Gerät für eine fehlende Position nennen darf (B1, B4): Die Freigabe wurde verweigert,
   die Messung dauerte zu lange oder das Gerät kann nicht orten. Nur diese Werte werden übernommen;
   alles andere bleibt „keine_position". */
export const POSITION_GRUENDE = Object.freeze(["keine_freigabe", "timeout", "nicht_verfuegbar"]);

/* Texte für die Anzeige (B13, B14). Gespeichert wird nur, was hier steht: Ergebnis, gerundete Entfernung,
   Messgenauigkeit, Prüfort — nie eine Koordinate. */
export const GEO_DATENSCHUTZ_TEXT = "Beim Stempeln wird einmalig geprüft, ob du am Standort bist. Gespeichert werden das Ergebnis, "
  + "die Entfernung grob gerundet, die Messgenauigkeit und der Prüfort (Standort oder Einsatzort) — keine Koordinate, kein Verlauf.";
export const GEO_SPOOFING_TEXT = "Eine Standortangabe ist ein Hinweis, kein Beweis: Ein Smartphone-Browser kann gefälschte Positionen "
  + "nicht zuverlässig erkennen. Ein Häkchen ist kein Anwesenheitsnachweis, ein Ausrufezeichen kein Verstoß — ein auffälliges "
  + "Ergebnis ist ein Anlass für ein Gespräch, nicht für automatische Konsequenzen.";

const TEXTE = {
  aussendienst: "Außendienst — ohne festen Ort",
  pruefung_aus: "Ohne Standortprüfung erfasst",
  keine_position: "Ohne Standortfreigabe erfasst",
  keine_freigabe: "Ohne Standortfreigabe erfasst",
  timeout: "Standort nicht bewertbar (Zeitüberschreitung bei der Ortung)",
  nicht_verfuegbar: "Standort nicht bewertbar (Ortung auf diesem Gerät nicht verfügbar)",
  einsatzort_ungueltig: "Einsatzort nicht nutzbar (inaktiv)",
  ungueltige_koordinate: "Standort nicht bewertbar (ungültige Position)",
  ungueltige_genauigkeit: "Standort nicht bewertbar (Genauigkeit unbekannt)",
  kein_referenzort: "Kein Standort hinterlegt",
  keine_koordinate_am_referenzort: "Kein Standort hinterlegt",
  radius_ungueltig: "Standort nicht bewertbar (Umkreis ungültig)",
  genauigkeit_zu_schlecht: "Standort nicht bewertbar (Messung zu ungenau)",
};

/** Klartext zu einem Grund (für die Anzeige des Befunds); leer ohne Grund. */
export const grundText = (grund) => (grund ? TEXTE[grund] || "Standort nicht bewertbar" : "");

/**
 * Das Geo-Urteil eines Stempelereignisses.
 *
 * Der Referenzort kommt von der Dienstart, die an dem Tag für die Person
 * geplant ist (dienstId überschreibt das; undefined: aus dem Plan). Die
 * Koordinate des Geräts ist nur Eingabe — das Urteil fällt der Server.
 * @param {{ m: any, person: any, datum: string, messung?: { lat?: any, lon?: any, accuracy?: any, grund?: any } | null, dienstId?: (string|null) }} e
 * @returns {{ geo: object, geprueft: boolean, innerhalb: (boolean|null), text: string, markierungen: string[] }}
 *   geo: das gespeicherte Objekt; geprueft/innerhalb/text: die bisherigen Felder;
 *   markierungen: Kennzeichen für den Stempel (nur im Modus „pflicht").
 */
export function geoUrteil({ m, person, datum, messung, dienstId }) {
  const modus = geoModus(m);
  const da = dienstId === undefined ? dienstartAm(m, person, datum)
    : (Array.isArray(m && m.dienstarten) ? m.dienstarten : []).find((x) => x && x.id === dienstId) || null;
  const aufl = referenzAufloesen(m, person, datum, da);
  const ortModus = aufl.ortModus;
  const st = aufl.st;
  const quelleZusatz = aufl.quelle === "zuordnung" ? { quelle: "zuordnung" } : {};
  const referenz = ortModus === "aussendienst" ? { art: "aussendienst", id: null, name: "Außendienst", ...quelleZusatz }
    : ortModus === "einsatzort"
      ? { art: "einsatzort", id: st ? st.id : aufl.einsatzortId, name: st ? st.name || null : null, ...quelleZusatz }
      : st ? { art: "standort", id: st.id, name: st.name || null, ...quelleZusatz } : null;
  const klar = (grund) => grund !== "pruefung_aus" && grund !== "aussendienst";
  const nicht = (grund, extra = {}) => ({
    geo: { status: NICHT_BEWERTBAR, grund, entfernungGerundet: null, abstandsklasse: null, genauigkeitM: null,
      genauigkeitWarnung: false, referenz, ...extra },
    geprueft: false, innerhalb: null, text: TEXTE[grund] || "Standort nicht bewertbar",
    markierungen: modus === "pflicht" && klar(grund) ? [MARKIERUNG_ORT] : [],
  });

  if (!geoAktiv(m)) return nicht("pruefung_aus");
  /* Außendienst: kein fester Ort. Die mitgeschickte Position wird weder
     verglichen noch gespeichert. */
  if (ortModus === "aussendienst") return nicht("aussendienst");
  const lat = messung && messung.lat, lon = messung && messung.lon, a = messung && messung.accuracy;
  if ((lat === null || lat === undefined) && (lon === null || lon === undefined)) {
    const g = messung && messung.grund;
    return nicht(POSITION_GRUENDE.includes(g) ? g : "keine_position");
  }
  if (!koordinateGueltig(lat, lon)) return nicht("ungueltige_koordinate");
  if (!genauigkeitGueltig(a)) return nicht("ungueltige_genauigkeit");
  const genauigkeitM = Math.round(a);
  const genauigkeitWarnung = a > GENAUIGKEIT_WARNUNG;
  if (aufl.grund) return nicht(aufl.grund, { genauigkeitM, genauigkeitWarnung });
  if (!st) return nicht("kein_referenzort", { genauigkeitM, genauigkeitWarnung });
  /* Ein inaktiver Einsatzort gilt nicht — und fällt nie auf den Standort zurück (B10). */
  if (ortModus === "einsatzort" && st.aktiv === false) return nicht("einsatzort_ungueltig", { genauigkeitM, genauigkeitWarnung });
  if (!koordinateGueltig(st.lat, st.lon)) return nicht("keine_koordinate_am_referenzort", { genauigkeitM, genauigkeitWarnung });
  const r = st.radius === undefined || st.radius === null ? (ortModus === "einsatzort" ? EINSATZORT_RADIUS_VORGABE : RADIUS_VORGABE) : st.radius;
  if (!radiusGueltig(r)) return nicht("radius_ungueltig", { genauigkeitM, genauigkeitWarnung });

  const d = abstandMeter(lat, lon, st.lat, st.lon);            // exakt, nur hier
  /* Die gerundete Entfernung bleibt am Standort der Einheit (E4). Bei einem
     Einsatzort — beim Kunden, vielleicht in der Wohnung — wird nur die Klasse gespeichert. */
  const entfernungGerundet = ortModus === "standort" ? entfernungRunden(d) : null;
  if (a > GENAUIGKEIT_GRENZE) return nicht("genauigkeit_zu_schlecht", { entfernungGerundet, genauigkeitM, genauigkeitWarnung });
  const status = d + a <= r ? INNERHALB : d - a > r ? AUSSERHALB : NICHT_BEWERTBAR;
  const klasse = abstandsklasse(status, d);
  if (status === NICHT_BEWERTBAR) return nicht("genauigkeit_zu_schlecht", { entfernungGerundet, abstandsklasse: klasse, genauigkeitM, genauigkeitWarnung });
  const geo = { status, grund: null, entfernungGerundet, abstandsklasse: klasse, genauigkeitM, genauigkeitWarnung, referenz };
  const ortWort = ortModus === "einsatzort" ? "Am Einsatzort" : "Am Standort";
  return {
    geo, geprueft: true, innerhalb: status === INNERHALB,
    text: status === INNERHALB ? ortWort
      : `Abweichend, ${ortModus === "standort" ? entfernungText(entfernungGerundet) : KLASSE_TEXT[klasse]} entfernt`,
    markierungen: status === AUSSERHALB && modus === "pflicht" ? [MARKIERUNG_ORT] : [],
  };
}

/* --------------------------------------------------------------------------
   DIENSTARTEN BEIM SCHREIBEN (WP-20)

   ortModus nur aus ORT_MODI; „einsatzort" braucht einen vorhandenen Ort in
   m.einsatzorte. Geprüft wird nur, was neu ist oder sich ändert (Altbestand
   blockiert nichts) — außer einem Ort, der verschwindet, auf den eine
   Dienstart noch zeigt: Das wäre ein neuer Fehler, den die Prüfung beim
   Stempeln nur als „nicht bewertbar" sähe.
   -------------------------------------------------------------------------- */
/** Grund, warum die Ortsangaben der Dienstarten ungültig sind — oder null. */
export function dienstartOrtFehler(alteDienstarten, neueDienstarten, einsatzorte, alteEinsatzorte) {
  const alt = new Map((Array.isArray(alteDienstarten) ? alteDienstarten : []).filter((d) => d && typeof d === "object")
    .map((d) => [String(d.id), d]));
  const ids = new Set((Array.isArray(einsatzorte) ? einsatzorte : []).filter((s) => s && typeof s === "object").map((s) => String(s.id)));
  const idsAlt = new Set((Array.isArray(alteEinsatzorte) ? alteEinsatzorte : []).filter((s) => s && typeof s === "object").map((s) => String(s.id)));
  for (const d of Array.isArray(neueDienstarten) ? neueDienstarten : []) {
    if (!d || typeof d !== "object") continue;
    const vorher = alt.get(String(d.id));
    const name = `Dienstart „${d.name || d.id}"`;
    const geaendert = !vorher || !Object.is(vorher.ortModus, d.ortModus) || !Object.is(vorher.einsatzortId, d.einsatzortId);
    if (geaendert) {
      if (gesetzt(d.ortModus) && !ORT_MODI.includes(d.ortModus))
        return `${name}: Der Ortsmodus muss „standort", „einsatzort" oder „aussendienst" sein.`;
      if (d.ortModus === "einsatzort" && !(typeof d.einsatzortId === "string" && d.einsatzortId && ids.has(d.einsatzortId)))
        return `${name}: Für einen Einsatzort muss ein vorhandener Ort gewählt sein.`;
    } else if (d.ortModus === "einsatzort" && typeof d.einsatzortId === "string" && idsAlt.has(d.einsatzortId) && !ids.has(d.einsatzortId)) {
      return `${name}: Der gewählte Einsatzort wird noch verwendet und lässt sich nicht entfernen.`;
    }
  }
  return null;
}

/** Dasselbe über alle Betriebe eines Bestands. */
export function bestandDienstartOrtFehler(altBestand, neuBestand) {
  const alt = new Map((altBestand && Array.isArray(altBestand.mandanten) ? altBestand.mandanten : [])
    .filter((m) => m && typeof m === "object").map((m) => [String(m.id), m]));
  for (const m of neuBestand && Array.isArray(neuBestand.mandanten) ? neuBestand.mandanten : []) {
    if (!m || typeof m !== "object") continue;
    const vorher = alt.get(String(m.id)) || {};
    const grund = dienstartOrtFehler(vorher.dienstarten, m.dienstarten, m.einsatzorte, vorher.einsatzorte);
    if (grund) return grund;
  }
  return null;
}

const gleichZuordnung = (a, b) => {
  if (!istObjekt(a) || !istObjekt(b)) return Object.is(a, b);
  return Object.is(a.ortModus, b.ortModus) && Object.is(a.einsatzortId, b.einsatzortId) && Object.is(a.dienstId, b.dienstId)
    && Object.keys(a).every((k) => EINSATZORT_AM_FELDER.includes(k)) && Object.keys(b).every((k) => EINSATZORT_AM_FELDER.includes(k));
};

/**
 * Grund, warum eine neue oder geänderte Tageszuordnung in m.einsatzortAm
 * ungültig ist — oder null (Fail-closed gegen unbekannte Felder inkl. Roh-
 * koordinaten/Radius, falsche Kalenderdaten, unbekannte Person/Dienstart/
 * Einsatzort, neu zugewiesene inaktive Einsatzorte sowie Löschen noch
 * referenzierter Einsatzorte).
 * @param {any} altM
 * @param {any} neuM
 */
export function einsatzortAmFehler(altM, neuM) {
  if (!istObjekt(neuM) || neuM.einsatzortAm === undefined) return null;
  const neu = neuM.einsatzortAm;
  const altRoh = istObjekt(altM) ? altM.einsatzortAm : undefined;
  if (!istObjekt(neu)) {
    if (Object.is(altRoh, neu)) return null;
    return "Einsatzort-Zuordnungen: erwartet wird ein Objekt { \"Person|JJJJ-MM-TT\": { ortModus, einsatzortId } }.";
  }
  const schluessel = Object.keys(neu);
  if (schluessel.length > EINSATZORT_AM_MAX_EINTRAG) {
    return `Einsatzort-Zuordnungen: höchstens ${EINSATZORT_AM_MAX_EINTRAG} Einträge.`;
  }
  const alt = istObjekt(altRoh) ? altRoh : {};
  const personen = new Set((Array.isArray(neuM.personen) ? neuM.personen : []).filter(istObjekt).map((p) => String(p.id)));
  const dienstarten = new Set((Array.isArray(neuM.dienstarten) ? neuM.dienstarten : []).filter(istObjekt).map((d) => String(d.id)));
  const orte = new Map((Array.isArray(neuM.einsatzorte) ? neuM.einsatzorte : []).filter(istObjekt).map((o) => [String(o.id), o]));
  const orteAlt = new Set((istObjekt(altM) && Array.isArray(altM.einsatzorte) ? altM.einsatzorte : []).filter(istObjekt).map((o) => String(o.id)));

  for (const k of schluessel) {
    const eintrag = neu[k];
    const vorher = hat(alt, k) ? alt[k] : undefined;
    const unveraendert = vorher !== undefined && gleichZuordnung(vorher, eintrag);
    if (unveraendert) {
      if (istObjekt(eintrag) && eintrag.ortModus === "einsatzort" && typeof eintrag.einsatzortId === "string"
        && orteAlt.has(eintrag.einsatzortId) && !orte.has(eintrag.einsatzortId)) {
        const s = einsatzortAmSchluessel(k);
        return `Einsatzort-Zuordnung${s ? ` (${s.tag})` : ""}: Der gewählte Einsatzort wird noch verwendet und lässt sich nicht entfernen.`;
      }
      continue;
    }
    const s = einsatzortAmSchluessel(k);
    if (!s) return "Einsatzort-Zuordnungen: Schlüssel haben die Form „Person|JJJJ-MM-TT“ mit gültigem Datum.";
    if (!personen.has(s.pid)) return `Einsatzort-Zuordnung (${s.tag}): Die Person gehört nicht zum Betrieb.`;
    if (!istObjekt(eintrag)) return `Einsatzort-Zuordnung (${s.tag}): Erwartet wird ein Objekt mit ortModus.`;
    for (const feld of Object.keys(eintrag)) {
      if (!EINSATZORT_AM_FELDER.includes(feld)) {
        return `Einsatzort-Zuordnung (${s.tag}): Unzulässiges Feld „${feld}“.`;
      }
    }
    if (!ORT_MODI.includes(eintrag.ortModus)) {
      return `Einsatzort-Zuordnung (${s.tag}): Der Ortsmodus muss „standort", „einsatzort" oder „aussendienst" sein.`;
    }
    if (eintrag.ortModus === "einsatzort") {
      if (typeof eintrag.einsatzortId !== "string" || !eintrag.einsatzortId || !orte.has(eintrag.einsatzortId)) {
        return `Einsatzort-Zuordnung (${s.tag}): Für einen Einsatzort muss ein vorhandener Ort gewählt sein.`;
      }
      const ziel = orte.get(eintrag.einsatzortId);
      const zielGeaendert = !istObjekt(vorher) || !Object.is(vorher.ortModus, eintrag.ortModus) || !Object.is(vorher.einsatzortId, eintrag.einsatzortId);
      if (zielGeaendert && ziel && ziel.aktiv === false) {
        return `Einsatzort-Zuordnung (${s.tag}): Der gewählte Einsatzort ist inaktiv.`;
      }
    } else if (gesetzt(eintrag.einsatzortId)) {
      return `Einsatzort-Zuordnung (${s.tag}): Eine Einsatzort-Kennung ist nur beim Modus „einsatzort" zulässig.`;
    }
    if (gesetzt(eintrag.dienstId) && (typeof eintrag.dienstId !== "string" || !eintrag.dienstId || !dienstarten.has(eintrag.dienstId))) {
      return `Einsatzort-Zuordnung (${s.tag}): Die angegebene Dienstart ist unbekannt.`;
    }
  }
  return null;
}

/** Dasselbe über alle Betriebe eines Bestands. */
export function bestandEinsatzortAmFehler(altBestand, neuBestand) {
  const alt = new Map((altBestand && Array.isArray(altBestand.mandanten) ? altBestand.mandanten : [])
    .filter(istObjekt).map((m) => [String(m.id), m]));
  for (const m of neuBestand && Array.isArray(neuBestand.mandanten) ? neuBestand.mandanten : []) {
    if (!istObjekt(m)) continue;
    const grund = einsatzortAmFehler(alt.get(String(m.id)) || {}, m);
    if (grund) return grund;
  }
  return null;
}

/**
 * Fehlt m.einsatzortAm in einer Übermittlung ganz oder ist es null, bleibt der
 * gespeicherte Stand (kein stilles Löschen durch ältere Clients).
 * Bei `nurBekannte: true` (Wiederherstellen): nur Einträge zu bekannten
 * Personen und (bei ortModus „einsatzort“) vorhandenen Einsatzorten.
 * @param {any} bestand
 * @param {any} vorher
 * @param {{ nurBekannte?: boolean }} [o]
 */
export function einsatzortAmAngleichen(bestand, vorher, { nurBekannte = false } = {}) {
  if (!istObjekt(bestand) || !Array.isArray(bestand.mandanten)) return bestand;
  const alt = new Map((Array.isArray(vorher && vorher.mandanten) ? vorher.mandanten : []).filter(istObjekt).map((m) => [m.id, m]));
  let mandantenNeu = null;
  for (let mi = 0; mi < bestand.mandanten.length; mi++) {
    const m = bestand.mandanten[mi];
    if (!istObjekt(m) || m.einsatzortAm !== undefined) continue;
    const a = alt.get(m.id);
    let hatWert = true;
    let wert;
    if (!a || !hat(a, "einsatzortAm")) {
      if (!hat(m, "einsatzortAm")) continue;
      hatWert = false;
    } else if (!nurBekannte || !istObjekt(a.einsatzortAm)) {
      wert = a.einsatzortAm;
    } else {
      const personen = new Set((Array.isArray(m.personen) ? m.personen : []).filter(istObjekt).map((p) => String(p.id)));
      const orte = new Set((Array.isArray(m.einsatzorte) ? m.einsatzorte : []).filter(istObjekt).map((o) => String(o.id)));
      wert = Object.fromEntries(Object.entries(a.einsatzortAm).filter(([k, e]) => {
        const s = einsatzortAmSchluessel(k);
        if (!s || !personen.has(s.pid) || !istObjekt(e) || !ORT_MODI.includes(e.ortModus)) return false;
        if (e.ortModus === "einsatzort") return typeof e.einsatzortId === "string" && orte.has(e.einsatzortId);
        return true;
      }));
    }
    if (hatWert && hat(m, "einsatzortAm") && m.einsatzortAm === wert) continue;
    if (Object.isFrozen(m)) {
      const kopie = { ...m };
      if (hatWert) kopie.einsatzortAm = wert; else delete kopie.einsatzortAm;
      if (!mandantenNeu) mandantenNeu = [...bestand.mandanten];
      mandantenNeu[mi] = kopie;
    } else {
      if (hatWert) m.einsatzortAm = wert; else delete m.einsatzortAm;
    }
  }
  if (mandantenNeu) bestand.mandanten = mandantenNeu;
  return bestand;
}
