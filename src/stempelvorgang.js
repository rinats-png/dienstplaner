/* ==========================================================================
   STEMPELN IN DER OBERFLÄCHE — Positionsabfrage, offener Vorgang, Befund

   Rein und ohne React, damit es sich prüfen lässt. Das Urteil selbst fällt
   der Server (server/lib/geo.mjs); hier wird nur entschieden, ob überhaupt
   gemessen wird, welcher Tag gestempelt wird und wie ein gespeicherter
   Befund angezeigt wird.
   ========================================================================== */
import { addDays } from "./regelwerk.js";
import { entfernungText, geoAktiv, grundText, koordinateGueltig, genauigkeitGueltig, einsatzortAm, dienstOrtModus, GENAUIGKEIT_WARNUNG, INNERHALB, AUSSERHALB } from "../server/lib/geo.mjs";
import { startZuordenbar, nachtdienstOffen, heuteBerlin, uhrzeitBerlin } from "../server/lib/zeiterfassung.mjs";
import { betriebstag } from "../server/lib/betriebszeit.mjs";
import { vorlaeufige, istLast } from "./stempelpuffer.js";
import { offenerBeginn, zweitesPaar } from "../server/lib/modul-stempelabschnitt.mjs";

/**
 * Die gespeicherten Stempel, ergänzt um die noch nicht quittierten aus dem
 * Stempelpuffer (WP-07) — nur für die Anzeige, nie für den Bestand: Ein
 * vorläufiger Eintrag trägt `vorlaeufig: true` und landet nie im Speichern
 * (das wiese ihn als erfundenen Stempel ab, WP-06). So zeigt die Stempeluhr
 * nach einem Einstempeln ohne Netz „Ausstempeln" und nicht noch einmal
 * „Einstempeln".
 */
export function mitVorlaeufigen(tab, pid, ereignisse) {
  const wartend = (Array.isArray(ereignisse) ? ereignisse : []).filter((e) => e && e.zustand === "wartet");
  if (!pid || !wartend.length) return tab || {};
  const t = { ...(tab || {}) };
  for (const ev of wartend) {
    const am = new Date(ev.erfasstAm);
    /* W136 (c′): Wartet der Stempel wegen Last (429/503 SPEICHERN_BELEGT), trägt der vorläufige Eintrag das mit. */
    /* Stabilisierung 15.12.: Ebenso, wenn der Server erreichbar ist, den Stempel aber nicht annimmt (503 mit Sperre, nicht lesbarem Bestand …). */
    const last = wartetWegenLast(ev) ? { vorlaeufigLast: true } : wartetWegenStoerung(ev) ? { vorlaeufigStoerung: true } : {};
    if (!Number.isFinite(am.getTime())) continue;
    const zeit = uhrzeitBerlin(am);
    if (ev.art === "start") {
      const k = `${pid}|${heuteBerlin(am)}`;
      if (!t[k]) t[k] = { start: zeit, startAm: ev.erfasstAm, vorlaeufig: true, ...last };
      /* Zweites Paar am geteilten Dienst (W56 D-2): angeboten wird es nur, wenn der Server es annimmt. */
      else if (t[k].start && t[k].ende && !t[k].abschnitt2) {
        /* Die Stempeluhr liest beim offenen zweiten Abschnitt auch über Mitternacht nur abschnitt2. */
        const abschnitt2 = { start: zeit, startAm: ev.erfasstAm, vorlaeufig: true, ...last };
        t[k] = { ...t[k], abschnitt2, vorlaeufig: true, ...last };
      }
    } else {
      const k = `${pid}|${typeof ev.datum === "string" && ev.datum ? ev.datum : heuteBerlin(am)}`;
      const e = t[k];
      /* GD-B1: Eine mit dem wartenden Ende angegebene Pause bleibt am vorläufigen Eintrag — die Stempeluhr belegt das Pausenfeld des
         zweiten Ausstempelns damit vor (pauseVorgabe), statt die erste Angabe still durch die Pause der Dienstart zu ersetzen. */
      const pz = typeof ev.pause === "number" && Number.isFinite(ev.pause) ? { pause: ev.pause } : {};
      if (e && e.start && !e.ende) t[k] = { ...e, ende: zeit, endeAm: ev.erfasstAm, vorlaeufig: true, ...pz, ...last };
      else if (e && offenerBeginn(e)) {
        const abschnitt2 = { ...e.abschnitt2, ende: zeit, endeAm: ev.erfasstAm, vorlaeufig: true, ...pz, ...last };
        t[k] = { ...e, abschnitt2, vorlaeufig: true, ...last };
      }
      else if (!e) t[k] = { ende: zeit, endeAm: ev.erfasstAm, vorlaeufig: true, ...last };
    }
  }
  return t;
}

/**
 * Fehlt im geladenen Bestand ein Stempel, den der Server schon quittiert hat? So bei einem zweiten Reiter desselben
 * Geräts: Bestätigt der andere, liegt hier noch der alte Stand — die Stempeluhr böte „Einstempeln“ erneut an.
 */
export function stempelFehlen(m, pid, ereignisse) {
  return (Array.isArray(ereignisse) ? ereignisse : []).some((ev) => {
    const q = ev && ev.zustand === "bestaetigt" ? ev.quittung : null;
    if (!pid || !q || !q.datum || !q.zeit) return false;
    const e = ((m && m.einstempeln) || {})[`${pid}|${q.datum}`];
    const feld = ev.art === "start" ? "start" : "ende";
    return !(e && (e[feld] === q.zeit || (e.abschnitt2 && e.abschnitt2[feld] === q.zeit)));
  });
}

/** Eine frische, möglichst genaue Messung je Stempelereignis (Geo-Spezifikation B4). */
export const POSITION_OPTIONEN = Object.freeze({ enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });

/** Ist die Geo-Prüfung im Betrieb eingeschaltet? Dieselbe Regel wie auf dem Server (geo.mjs). */
export const geoPruefungAn = geoAktiv;

/** Warum keine Position vorliegt (Spezifikation B4): nach dem Fehlercode der Schnittstelle. */
function positionsGrund(fehler) {
  const code = fehler && typeof fehler === "object" ? fehler.code : null;
  return code === 1 ? "keine_freigabe" : code === 3 ? "timeout" : "nicht_verfuegbar";
}

/**
 * Position für ein Stempelereignis holen — nur, wenn die Prüfung an ist.
 * Bei „aus": fertig(null). Bei fehlender Schnittstelle, Ablehnung oder
 * Zeitüberschreitung: fertig(null, grund) mit „nicht_verfuegbar",
 * „keine_freigabe" oder „timeout" — der Grund ist nur ein Code, keine
 * Position. Die Stempelung hängt nie davon ab.
 */
export function positionHolen(aktiv, fertig, geolocation = (typeof navigator !== "undefined" ? navigator.geolocation : null)) {
  if (!aktiv) return fertig(null);
  if (!geolocation || typeof geolocation.getCurrentPosition !== "function") return fertig(null, "nicht_verfuegbar");
  try {
    geolocation.getCurrentPosition(
      (pos) => (pos && pos.coords
        ? fertig({ lat: pos.coords.latitude, lon: pos.coords.longitude, accuracy: pos.coords.accuracy })
        : fertig(null, "nicht_verfuegbar")),
      (fehler) => fertig(null, positionsGrund(fehler)), POSITION_OPTIONEN);
  } catch {
    return fertig(null, "nicht_verfuegbar");
  }
}

/**
 * Was an `akt.stempeln` geht: die Messung — oder, ohne Position, nur der Grund
 * als Code (`{ grund }`, ohne Koordinate). Ohne Prüfung und ohne Grund: null.
 */
export const koordMitGrund = (koord, grund) => koord || (typeof grund === "string" && grund ? { grund } : null);

/**
 * „Aktuelle Position übernehmen" (Standortkarte, B3): aus der Antwort der
 * Schnittstelle die Felder für den Standort. Die Koordinate wird auf sechs
 * Stellen gerundet, die Quelle ist „geraet", bestätigt ist sie noch nicht
 * (koordinatenGeprueftAm: null — das tut die Leitung). Über 100 m Ungenauigkeit
 * wird gewarnt; übernommen wird trotzdem, die Leitung entscheidet.
 * @returns {{ ok: boolean, felder?: object, warnung: boolean, meldung: string }}
 */
export function positionsUebernahme(pos) {
  const c = pos && pos.coords;
  const lat = c ? Math.round(c.latitude * 1e6) / 1e6 : NaN, lon = c ? Math.round(c.longitude * 1e6) / 1e6 : NaN;
  if (!koordinateGueltig(lat, lon)) return { ok: false, warnung: false, meldung: "Die Position war ungültig und wurde nicht übernommen." };
  if (!genauigkeitGueltig(c.accuracy)) return { ok: false, warnung: false, meldung: "Die Genauigkeit der Position ist unbekannt — nicht übernommen." };
  const a = Math.round(c.accuracy);
  const warnung = c.accuracy > GENAUIGKEIT_WARNUNG;
  return { ok: true, warnung,
    felder: { lat, lon, koordinatenQuelle: "geraet", koordinatenGeprueftAm: null },
    meldung: `Position übernommen · Genauigkeit ca. ${a} m`
      + (warnung ? ` — schlechter als ${GENAUIGKEIT_WARNUNG} m: bitte mit besserem Empfang wiederholen oder die Werte prüfen.` : "") };
}

/** Ein von Hand geänderter Koordinatenwert: Quelle „manuell", eine frühere Bestätigung gilt nicht mehr. */
export const koordinatenFelder = (feld, wert) => ({ [feld]: wert, koordinatenQuelle: "manuell", koordinatenGeprueftAm: null });

/**
 * Welcher Vorgang wird gestempelt? Ein offener Beginn von gestern (Dienst
 * über Mitternacht) geht vor: Dann heißt es „Ausstempeln" für gestern, nicht
 * „Einstempeln" für heute. Der Server lässt genau das zu
 * (zeiterfassung.mjs, stempelZiel: Ende beim offenen Beginn von gestern).
 *
 * Aber nur, solange der Beginn höchstens 20 Stunden zurückliegt — dieselbe
 * Grenze wie auf dem Server (startZuordenbar). Ein älterer offener Beginn
 * ist ein vergessenes Ausstempeln; dann wird heute neu eingestempelt, und
 * der alte Vorgang bleibt offen für die Korrektur.
 *
 * `offen`: Beginn ohne Ende — unabhängig davon, ob für den Tag (noch) ein
 * Dienst geplant ist; ein offener Beginn muss beendbar bleiben, auch wenn
 * der Dienst nach dem Einstempeln aus dem Plan genommen wurde.
 * `veraltet`: offen, aber nach derselben 20-Stunden-Grenze wie auf dem Server
 * nicht mehr zuordenbar. Ein Ende dazu speichert der Server am selben Tag
 * mit START_VERALTET; liegt der Beginn auf gestern, als eigenes Ende auf
 * heute (START_FEHLT), und der alte Vorgang wird KONFLIKT (zeiterfassung.mjs,
 * stempelZiel). Beides ist kein normaler Abschluss.
 *
 * `heute` ist der betriebliche Kalendertag (WP-ZEIT, ZEIT-C). Fehlt er, gilt
 * betriebstag(jetzt) — nie der Rechnertag des Geräts: Ein Gerät in UTC oder
 * Auckland bot sonst um Mitternacht „Einstempeln" statt „Ausstempeln" an
 * (Befund P2), weil Tag (Gerät) und Zeitpunkte (Berlin) nicht zusammenpassten.
 */
export function stempelVorgang(m, p, heuteTag, jetzt = new Date(), ereignisse = vorlaeufige()) {
  const heute = typeof heuteTag === "string" && heuteTag ? heuteTag : betriebstag(jetzt);
  const tab = mitVorlaeufigen((m && m.einstempeln) || {}, p && p.id, ereignisse);
  const gestern = addDays(heute, -1);
  const vom = p ? tab[`${p.id}|${gestern}`] : null;
  if (vom && vom.start && !vom.ende && startZuordenbar(gestern, vom.start, jetzt, vom.startAm))
    return { datum: gestern, st: vom, vortag: true, offen: true, veraltet: false };
  /* Geteilter Dienst (W56 D-2): ein offenes zweites Paar von gestern (zweiter Abschnitt über Mitternacht). */
  const vom2 = offenerBeginn(vom);
  if (vom2 && vom2.abschnitt === 2 && startZuordenbar(gestern, vom2.start, jetzt, vom2.startAm))
    return { datum: gestern, st: vom.abschnitt2, vortag: true, offen: true, veraltet: false, abschnitt: 2 };
  const st = p ? tab[`${p.id}|${heute}`] || null : null;
  /* Einstempeln am Abend vergessen (WP-17, F1/W3): Gestern war ein Dienst
     über Mitternacht geplant, für gestern gibt es keinen Stempel, und sein
     Ende ist höchstens vier Stunden vorbei. Dann bietet die Oberfläche
     neben „Einstempeln" auch „Dienstende stempeln" an — der Server ordnet
     dieses Ende nach derselben Regel dem Nachtdienst von gestern zu
     (zeiterfassung.mjs, nachtdienstOffen), als Ende ohne Beginn. */
  if (p && !st && nachtdienstOffen({ ...m, einstempeln: tab }, p, heute, jetzt))
    return { datum: gestern, st: null, vortag: true, offen: false, veraltet: false, nachtEnde: true };
  /* Geteilter Dienst (W56 D-2): nach dem ersten Paar „Einstempeln“ für den zweiten Abschnitt (dieselbe Regel wie der
     Server, zweitesPaar), danach „Ausstempeln“ für ihn. */
  const o2 = offenerBeginn(st);
  if (o2 && o2.abschnitt === 2)
    return { datum: heute, st: st.abschnitt2, vortag: false, offen: true, abschnitt: 2,
      veraltet: !startZuordenbar(heute, o2.start, jetzt, o2.startAm) };
  if (p && zweitesPaar(m, p, heute, st, "start")) return { datum: heute, st: null, vortag: false, offen: false, veraltet: false, abschnitt: 2 };
  const offen = !!st && !!st.start && !st.ende;
  return { datum: heute, st, vortag: false, offen, veraltet: offen && !startZuordenbar(heute, st.start, jetzt, st.startAm) };
}

/**
 * Unter welchem Schlüssel steht ein gerade gestempelter Eintrag? Der Tag, den
 * der Server gewählt hat (erg.datum), nicht der des Geräts — seit WP-17
 * bestimmt der Server den Tag; mit dem Gerätedatum landete die lokale Kopie
 * bei falsch gestellter Uhr auf dem falschen Tag und ging beim nächsten
 * Speichern als Duplikat hinaus (W2).
 */
export const stempelSchluessel = (pid, erg, geraeteDatum) =>
  `${pid}|${(erg && typeof erg.datum === "string" && erg.datum) || geraeteDatum}`;

/** Ein offener Beginn, zu dem kein Ende mehr automatisch passt (für die Anzeige der Leitung). */
export const endeFehlt = (datum, e, jetzt = new Date()) =>
  !!e && !!e.start && !e.ende && !startZuordenbar(datum, e.start, jetzt, e.startAm);

export const MARKIERUNG_TEXT = Object.freeze({
  START_FEHLT: "Start fehlt",
  START_VERALTET: "Beginn über 20 Stunden alt — nicht zugeordnet",
  ENDE_FEHLT: "Ende fehlt",
  UNGEPLANTER_DIENST: "ohne geplanten Dienst",
  KONFLIKT: "Konflikt — bitte durch die Leitung klären",
  GERAETEDATUM_ABWEICHEND: "Datum des Geräts wich ab",
  LANGER_DIENST: "länger als geplant + 2 Stunden — Ist-Zeit zur Prüfung",
  OFFLINE_ERFASST: "offline erfasst",
  GERAETEZEIT_ABWEICHEND: "Uhr des Geräts wich ab — Zeit zur Prüfung",
  OFFLINE_ALT: "offline erfasst, über 48 Stunden alt — zur Prüfung",
  GERAETEZEIT_PRUEFEN: "Uhr dieses Geräts ließ sich nicht sicher zuordnen — Zeit zur Prüfung (technische Plausibilität, kein Vorwurf)",
  OFFLINE_PRUEFEN: "offline gestempelt — Ist-Zeit zur Prüfung",
  DAUER_NULL: "Beginn gleich Ende — Zeiten über die Korrektur eintragen",
  ZEITUMSTELLUNG: "Nacht der Zeitumstellung — Uhrzeiten passen nicht zur Dauer, Zeiten über die Korrektur eintragen",
  PAUSE_ZU_LANG: "Pause so lang wie die Anwesenheit — Zeiten und Pause über die Korrektur eintragen",
  GETEILT_PRUEFEN: "zweites Stempelpaar des geteilten Dienstes — Ist-Zeit zur Prüfung",
  ORT_PRUEFEN: "Ort nicht bestätigt — bitte klären",
  UNGEPLANT_PRUEFUNG: "ohne geplanten Dienst — Dauer zur Bestätigung",
  PAUSE_ZU_KURZ: "Pause kürzer als gesetzlich nötig (§ 4 ArbZG / § 11 JArbSchG) — Hinweis",
  PAUSE_UNGUELTIG: "Pausenangabe ungültig — ohne Pause gespeichert",
});

/** W136 (c′): Wartet ein Ereignis, weil der Server ausgelastet war (429, 503 SPEICHERN_BELEGT) — nicht wegen des Netzes? */
export const wartetWegenLast = (ev) => !!ev && ev.zustand === "wartet" && !!ev.fehler && istLast(ev.fehler.status, ev.fehler.code);

/** Stabilisierung 15.12.: Wartet ein Ereignis, weil der Server erreichbar ist, es aber nicht annimmt (503 ohne Last: Sperre des
    Widerrufstands, nicht lesbarer Bestand, zu großer Betrieb, Neustart; ebenso 500, 502, 504, 408)? Das ist weder „offline“ noch
    „ausgelastet“. Nur die Anzeige: Der Puffer behandelt diese Antworten unverändert (wartet, wächst im Abstand, nichts geht verloren). */
export const serverAntwortete = (status) => typeof status === "number" && (status >= 500 || status === 408);
export const wartetWegenStoerung = (ev) => !!ev && ev.zustand === "wartet" && !!ev.fehler && serverAntwortete(ev.fehler.status) && !istLast(ev.fehler.status, ev.fehler.code);

export const VORLAEUFIG_OFFLINE = "vorläufig (offline gespeichert)";
export const VORLAEUFIG_LAST = "vorläufig (Server ausgelastet, wird automatisch erneut gesendet)";
export const VORLAEUFIG_STOERUNG = "vorläufig (Server nimmt den Stempel gerade nicht an, wird automatisch erneut gesendet)";

/** Text an einem vorläufigen Eintrag der Stempeluhr (mitVorlaeufigen); "" für einen gespeicherten. */
export const vorlaeufigText = (st) => (!st || !st.vorlaeufig ? "" : st.vorlaeufigLast ? VORLAEUFIG_LAST : st.vorlaeufigStoerung ? VORLAEUFIG_STOERUNG : VORLAEUFIG_OFFLINE);

/** Meldung nach dem Tippen, wenn der Stempel noch wartet (Ergebnis aus abarbeiten). */
export function stempelWarteMeldung(art, r) {
  const was = art === "start" ? "Einstempeln" : "Ausstempeln";
  if (r && istLast(r.status, r.code))
    return `${was} vorläufig — der Server ist gerade ausgelastet. Der Stempel ist auf dem Gerät gespeichert und wird automatisch erneut gesendet.`;
  /* Stabilisierung 15.12.: Der Server ist erreichbar und nimmt den Stempel nicht an (Sperre, nicht lesbarer Bestand, zu großer Betrieb).
     Er geht nicht verloren; die Wiederholung kommt in wachsendem Abstand von selbst. */
  if (r && serverAntwortete(r.status))
    return `${was} vorläufig — der Server nimmt den Stempel gerade nicht an. Der Stempel ist auf dem Gerät gespeichert und wird automatisch erneut gesendet. Bleibt es dabei, bitte die Betriebsleitung verständigen.`;
  return `${was} vorläufig (offline gespeichert) — wird gesendet, sobald Netz da ist.`;
}

/** Anzeigetext eines Stempelereignisses im Puffer (WP-07). */
export function pufferZustandText(ev) {
  if (!ev) return "";
  if (ev.zustand === "wartet") return wartetWegenLast(ev) ? VORLAEUFIG_LAST : wartetWegenStoerung(ev) ? VORLAEUFIG_STOERUNG : VORLAEUFIG_OFFLINE;
  if (ev.zustand === "bestaetigt") {
    /* Bei mehreren Quittungen nennt die Sammelmeldung nur den letzten Stempel. */
    const markierungen = ev.quittung?.markierungen;
    return Array.isArray(markierungen) && markierungen.includes("KONFLIKT")
      ? `übertragen · ${MARKIERUNG_TEXT.KONFLIKT}` : "übertragen";
  }
  if (ev.zustand === "abgelehnt") return `abgelehnt: ${(ev.fehler && ev.fehler.grund) || "ohne Angabe"}`;
  return "";
}

/* Kennung für „bestätigt“. Als Escape geschrieben: Die Oberfläche zeigt sie
   als Icon (App.jsx, GEO_SYMBOL_ICON), nicht als Textzeichen (Gestaltprüfung). */
const HAKEN = "\u2713";

/**
 * Anzeige eines gespeicherten Befunds für Start oder Ende — auch für alte
 * Einträge ohne geoStart/geoEnde (aus innerhalb… und geprueft… abgeleitet).
 * @param {any} eintrag  einstempeln-Eintrag
 * @param {"Start"|"Ende"} phase
 */
export function geoAnzeige(eintrag, phase) {
  if (!eintrag || !eintrag[phase === "Start" ? "start" : "ende"]) return null;
  const geo = eintrag[`geo${phase}`];
  if (geo && typeof geo === "object") {
    /* Einsatzorte speichern nur die Abstandsklasse (WP-20), keine Entfernung. */
    const KLASSE = { bis_1km: "weniger als 1 km", bis_5km: "1 bis 5 km", ueber_5km: "mehr als 5 km" };
    const basis = { entfernung: geo.entfernungGerundet != null ? entfernungText(geo.entfernungGerundet) : KLASSE[geo.abstandsklasse] || "",
      genauigkeit: geo.genauigkeitM ?? null,
      warnung: !!geo.genauigkeitWarnung, referenz: geo.referenz && geo.referenz.name ? geo.referenz.name : null,
      referenzQuelle: geo.referenz && geo.referenz.quelle === "zuordnung" ? "zuordnung" : null,
      /* B11: bei „nicht bewertbar" der Grund als Klartext. */
      grundText: geo.status === INNERHALB || geo.status === AUSSERHALB ? "" : grundText(geo.grund) };
    if (geo.status === INNERHALB) return { symbol: HAKEN, ton: "ok", text: "Standort bestätigt", ...basis };
    if (geo.status === AUSSERHALB) return { symbol: "!", ton: "warn", text: "Standort abweichend", ...basis };
    if (geo.grund === "pruefung_aus") return { symbol: "○", ton: "text", text: "Geo-Prüfung aus", ...basis };
    if (geo.grund === "aussendienst") return { symbol: "○", ton: "text", text: "Außendienst — ohne festen Ort", ...basis };
    return { symbol: "?", ton: "text", text: "Standort nicht bewertbar", ...basis };
  }
  /* Altbestand: nur das bisherige Urteil. Der alte Text trug die exakte
     Entfernung; er wird nicht angezeigt. */
  const innerhalb = eintrag[`innerhalb${phase}`];
  const leer = { entfernung: "", genauigkeit: null, warnung: false, referenz: null, grundText: "" };
  if (innerhalb === true) return { symbol: HAKEN, ton: "ok", text: "Standort bestätigt", ...leer };
  if (innerhalb === false) return { symbol: "!", ton: "warn", text: "Standort abweichend", ...leer };
  return { symbol: "?", ton: "text", text: "Standort nicht bewertbar", ...leer };
}

/**
 * Neutrale Anzeige des wirksamen Ortsmodus für (Person, Tag, Dienstart) —
 * zuerst m.einsatzortAm, sonst Dienstart. Liest m.einsatzorte (Planung/Leitung)
 * oder m.eigeneEinsatzorte (Beschäftigte/SV, ohne Koordinaten). Keine Ortsprüfung.
 * @param {any} m @param {any} person @param {string} datum @param {any} dienstart
 */
export function einsatzortAnzeige(m, person, datum, dienstart) {
  const dId = dienstart && dienstart.id !== undefined && dienstart.id !== null ? String(dienstart.id) : null;
  const zuordnung = einsatzortAm(m, person, datum, dId);
  const findeOrt = (id) => {
    if (typeof id !== "string" || !id) return null;
    if (Array.isArray(m && m.einsatzorte)) return m.einsatzorte.find((o) => o && o.id === id) || null;
    const eigene = m && m.eigeneEinsatzorte && typeof m.eigeneEinsatzorte === "object" ? m.eigeneEinsatzorte : null;
    return eigene && Object.prototype.hasOwnProperty.call(eigene, id) ? eigene[id] : null;
  };
  if (zuordnung) {
    if (zuordnung.ungueltig) return { art: "einsatzort", quelle: "zuordnung", label: "Einsatzort nicht nutzbar", ungueltig: true };
    if (zuordnung.ortModus === "aussendienst") return { art: "aussendienst", quelle: "zuordnung", label: "Außendienst", ungueltig: false };
    if (zuordnung.ortModus === "standort") return { art: "standort", quelle: "zuordnung", label: "Standort der Einheit", ungueltig: false };
    const ort = findeOrt(zuordnung.einsatzortId);
    if (!ort) return { art: "einsatzort", quelle: "zuordnung", label: "Einsatzort nicht nutzbar", ungueltig: true };
    return { art: "einsatzort", quelle: "zuordnung", label: ort.name || ort.id, ungueltig: ort.aktiv === false };
  }
  const modus = dienstOrtModus(dienstart);
  if (modus === "aussendienst") return { art: "aussendienst", quelle: "dienstart", label: "Außendienst", ungueltig: false };
  if (modus === "einsatzort") {
    const eoId = dienstart && typeof dienstart.einsatzortId === "string" ? dienstart.einsatzortId : null;
    const ort = findeOrt(eoId);
    if (!ort) {
      /* Beschäftigte/SV erhalten m.einsatzorte nicht (WP-20): nicht fälschlich als „nicht nutzbar“ melden. */
      if (!Array.isArray(m && m.einsatzorte) && eoId) return { art: "einsatzort", quelle: "dienstart", label: "Einsatzort (Dienstart)", ungueltig: false };
      return { art: "einsatzort", quelle: "dienstart", label: "Einsatzort nicht nutzbar", ungueltig: true };
    }
    return { art: "einsatzort", quelle: "dienstart", label: ort.name || ort.id, ungueltig: ort.aktiv === false };
  }
  return { art: "standort", quelle: "dienstart", label: "Standort der Einheit", ungueltig: false };
}
