/* ==========================================================================
   INTELLIGENCE — F7A ALTPLAN-ÜBERNAHME, VORSCHAU (WP-I19 Teil 1, serverseitiger Kern)

   Eingabe: ein bereits STRUKTURIERTER Altplan (Zeilen mit Personenkennzeichen, Datum, Schichtkürzel/-zeiten) — aus dem
   vorhandenen Import-Parser oder aus Prüfdaten. Hier wird KEINE Datei gelesen, kein Parser gerufen, nichts geschrieben.

   Die Vorschau ordnet zu und prüft, rein deterministisch:
   - Schichtkürzel → vorhandene Dienstart (genau/normalisiert); unbekannte und mehrdeutige Kürzel werden gemeldet, nie angelegt.
   - Person → Personalnummer, sonst Name, gegen die Personen der Rollensicht; unbekannt/mehrdeutig wird gemeldet, nie angelegt.
   - Abwesenheitskürzel (krank, Attest, Urlaub …) → nur die Kategorie „Abwesenheit (Art nicht übernommen)“, ohne Grund,
     nie als Abwesenheitseintrag; das Kürzel selbst wird nicht ausgegeben. Auch unbekannte Kürzel werden nie als Text ausgegeben (nur Index, Anzahl, Zeilennummern).
   - Konflikte: Doppelbelegung im Altplan; Ruhezeit, Folgegrenzen, Qualifikation, Aufgaben, Fachkraftquote über die Engine
     (nur NEUE Befunde gegenüber dem heutigen Plan).
   - Unterschied zum heutigen Plan je Zeile (gleich/neu/geaendert/entfaellt/nicht_vergleichbar).

   NICHT hier: kein Modellaufruf (die modellgestützte Zuordnung ist „nicht verfügbar“; Anbieter AUS), keine Protokollierung
   der Zeilen, keine Speicherung, kein Schreiben. Personenbezogene Zeilenfelder erscheinen nicht in der Ausgabe (nur Zeilennummer,
   Kennung der zugeordneten Person aus der Sicht, Dienstart-Kennung).

   Reihenfolge (jede Stufe verweigert im Zweifel): Schalter (Vorgabe AUS) → Sitzung → Positivliste F7A (leitung, planer) →
   Freigabe „F7A“ → Zeilen (Form, Obergrenzen) → Rollensicht (bestandFuerRolle) → Rechnung auf gedachter Kopie.
   ========================================================================== */
import { bestandFuerRolle } from "../../rechte.mjs";
import { personTag, besetzung, qualGueltig } from "../../engine/plan.mjs";
import { mitTagesdatum } from "../../engine/zeit.mjs";
import { addDays, aufgabeGedeckt, aufgabeSchwere } from "../../regelwerk.mjs";
import { mitMerkmalen, pruefen, fachkraftLage } from "../../engine/befunde.mjs";
import { funktionEintrag, rolleDarf } from "../positivliste.mjs";
import { betriebIndexAusSitzung } from "../alias.mjs";
import { leckPruefen, sperrlisteBilden, textPruefen } from "../leckpruefung.mjs";
import { gatewayAn, SCHALTER_AUS } from "../gateway/schalter.mjs";
import { GatewayFehler } from "../gateway/codes.mjs";
import { KiFehler } from "../fehler.mjs";
import { norm, abwesend } from "../../bezeichnungen.mjs";
import { istAbwesenheitsHinweis } from "../../import/altplan-modell.mjs";

export const F7A_TEXT = "Die modellgestützte Zuordnung ist derzeit nicht verfügbar. Es gilt nur die genaue Zuordnung.";
export const F7A_HINWEIS = "Vorschau, nichts übernommen";
export const ABWESENHEIT_HINWEIS = "Abwesenheit (Art nicht übernommen)";
export const MEHRFACH_HINWEIS = "Geteilter Dienst: Engine-Prüfung deckt aktuell nur den ersten Tageseintrag ab";
export const HISTORISCH_GRENZE_MONATE = 24;
export const ALTPLAN_GRENZEN = Object.freeze({
  zeilen: 1500,
  chunkZeilen: 1500,
  gesamtZeilen: 20_000,
  evalFensterTage: 31,
  personen: 2000,
  tage: 93,
  feldLaenge: 64,
  bericht: 200,
});
const ZEILEN_FELDER = ["personalnummer", "vorname", "nachname", "name", "datum", "kuerzel", "beginn", "ende", "pause"];
const KONFLIKT_ARTEN = new Set(["ruhezeit", "folge", "nachtfolge", "qualifikation", "aufgabe", "fachkraft"]);
const PERSONEN_KONFLIKT_ARTEN = new Set(["ruhezeit", "folge", "nachtfolge"]);

const TAG = /^\d{4}-\d{2}-\d{2}$/;
const ZEIT = /^([01]\d|2[0-3]):[0-5]\d$/;
const hatSteuerzeichen = (s) => {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if ((c <= 0x1f && c !== 0x09 && c !== 0x0a && c !== 0x0d) || (c >= 0x7f && c <= 0x9f)) return true;
  }
  return false;
};
const UNSICHERES_MARKUP = /<\/?[a-z][^>]*>|javascript:/i;
const istObj = (w) => !!w && typeof w === "object" && !Array.isArray(w);
const liste = (w) => (Array.isArray(w) ? w.filter(istObj) : []);
const tagGueltig = (s) => typeof s === "string" && TAG.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const tageZwischen = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

/** Berechnet die UTC-Stichtagsgrenze genau N Kalendermonate vor `heute` (schaltjahrsicher). */
export function grenzDatum24Monate(heute, monate = HISTORISCH_GRENZE_MONATE) {
  if (!tagGueltig(heute) || !Number.isInteger(monate) || monate < 1) return null;
  const jahr = Number(heute.slice(0, 4));
  const monat = Number(heute.slice(5, 7));
  const tag = Number(heute.slice(8, 10));
  const gesamtMonate = jahr * 12 + (monat - 1) - monate;
  const zielJahr = Math.floor(gesamtMonate / 12);
  const zielMonat = (gesamtMonate % 12 + 12) % 12 + 1;
  const maxTag = new Date(Date.UTC(zielJahr, zielMonat, 0)).getUTCDate();
  const zielTag = Math.min(tag, maxTag);
  return `${String(zielJahr).padStart(4, "0")}-${String(zielMonat).padStart(2, "0")}-${String(zielTag).padStart(2, "0")}`;
}

/** Ordnet einen Altplan-Zeitraum strikt zwischen historischen Archivdaten (> 24 Monate) und aktuellen/nahen Ist- oder Plandaten ein. */
export function historischeAbgrenzung(von, bis, heute, tage = null) {
  const grenzDatum = grenzDatum24Monate(heute, HISTORISCH_GRENZE_MONATE);
  if (!grenzDatum || !tagGueltig(von) || !tagGueltig(bis)) {
    return {
      status: "unbekannt",
      grenzeMonate: HISTORISCH_GRENZE_MONATE,
      stichtag: tagGueltig(heute) ? heute : null,
      grenzDatum,
      historischTage: 0,
      istOderPlanTage: 0,
      istDatenGetrennt: true,
    };
  }
  let historischTage = 0;
  let istOderPlanTage = 0;
  if (tage && typeof tage[Symbol.iterator] === "function") {
    const gesehen = new Set();
    for (const d of tage) {
      if (!tagGueltig(d) || gesehen.has(d)) continue;
      gesehen.add(d);
      if (d < grenzDatum) historischTage += 1;
      else istOderPlanTage += 1;
    }
  } else {
    for (let d = von; d <= bis; d = addDays(d, 1)) {
      if (d < grenzDatum) historischTage += 1;
      else istOderPlanTage += 1;
    }
  }
  const status = historischTage === 0 ? "aktuell" : (istOderPlanTage === 0 ? "historisch" : "gemischt");
  return {
    status,
    grenzeMonate: HISTORISCH_GRENZE_MONATE,
    stichtag: heute,
    grenzDatum,
    historischTage,
    istOderPlanTage,
    istDatenGetrennt: true,
  };
}
const EINGABE = () => new KiFehler("KI_EINGABE", "Anfrage ungültig.");
const ZU_GROSS = () => new KiFehler("KI_EINGABE", "Zu viele Einträge (max. 20.000). Bei > 20.000 Einträgen je Bereich/Abteilung importieren.");
/** Prüftage VOR/NACH dem Altplan-Fenster: Ruhezeit sowie Dienste/Nächte in Folge über Block-, Monats- und Jahresgrenzen hinweg. */
const randtage = (e) => { const n = (x) => (Number.isInteger(x) && x > 0 ? Math.min(x, 31) : 0); return Math.max(2, n(e.maxFolge) + 1, n(e.maxNachtFolge) + 1); };
const vorlauf = randtage;
const nachlauf = randtage;
const FREI_KUERZEL = new Set(["-", "–", "frei", "off"]);

function betroffeneFenster(tageSortiert, fensterTage, vl, nl) {
  if (!tageSortiert.length) return [];
  const segmente = [];
  let segVon = tageSortiert[0];
  let segBis = tageSortiert[0];
  const lueckeMax = vl + nl + 1;
  for (let i = 1; i < tageSortiert.length; i += 1) {
    const d = tageSortiert[i];
    if (tageZwischen(segBis, d) <= lueckeMax) segBis = d;
    else { segmente.push([segVon, segBis]); segVon = d; segBis = d; }
  }
  segmente.push([segVon, segBis]);
  const fenster = [];
  for (const [sVon, sBis] of segmente) {
    for (let fVon = sVon; fVon <= sBis; fVon = addDays(fVon, fensterTage)) {
      const fBisKand = addDays(fVon, fensterTage - 1);
      const fBis = fBisKand <= sBis ? fBisKand : sBis;
      fenster.push({ wStart: addDays(fVon, -vl), wEnde: addDays(fBis, nl) });
    }
  }
  return fenster;
}

function schichtKonflikteAnTag(m, d) {
  const out = [];
  const b = besetzung(m, d);
  const aufgaben = Array.isArray(m.aufgaben) ? m.aufgaben : [];
  for (const k of Object.keys(b)) {
    const e = b[k];
    const fl = fachkraftLage(m, d, k);
    if (fl && !fl.erfuellt) out.push({ id: `fachkraft|${d}|${k}`, art: "fachkraft", datum: d, personId: null, ref: k, schwere: "danger" });
    for (const q of e.qual) {
      if (!q.ok) out.push({ id: `qualifikation|${d}|${k}|${q.qid}`, art: "qualifikation", datum: d, personId: null, ref: `${k}|${q.qid}`, schwere: "danger" });
    }
    for (const a of aufgaben) {
      if (!(a.dienstarten || []).includes(k)) continue;
      const schwere = aufgabeSchwere(aufgabeGedeckt(a, e.personen, (p, qid) => qualGueltig(m, p, qid)));
      if (schwere) out.push({ id: `aufgabe|${d}|${k}|${a.id}`, art: "aufgabe", datum: d, personId: null, ref: `${k}|${a.id}`, schwere });
    }
  }
  return out;
}

/** Strenge, chunkweise Prüfung der Zeilen; liefert normalisierte Zeilen mit Zeilennummer. Nichts davon wird ausgegeben oder abgelegt. */
function zeilenLesen(zeilen) {
  if (!Array.isArray(zeilen) || zeilen.length < 1) throw EINGABE();
  if (zeilen.length > ALTPLAN_GRENZEN.gesamtZeilen) throw ZU_GROSS();
  const aus = [];
  let min = null, max = null;
  const chunk = ALTPLAN_GRENZEN.chunkZeilen;
  for (let start = 0; start < zeilen.length; start += chunk) {
    const ende = Math.min(start + chunk, zeilen.length);
    for (let i = start; i < ende; i++) {
      const z = zeilen[i];
      if (!istObj(z) || Object.keys(z).some((k) => !ZEILEN_FELDER.includes(k))) throw EINGABE();
      for (const k of ZEILEN_FELDER) {
        const w = z[k];
        if (w === undefined || w === null) continue;
        if (k === "pause") {
          if (!Number.isInteger(w) || w < 0 || w > 360) throw EINGABE();
          continue;
        }
        if (typeof w !== "string" || w.length > ALTPLAN_GRENZEN.feldLaenge) throw EINGABE();
      }
      if (!tagGueltig(z.datum) || typeof z.kuerzel !== "string") throw EINGABE();
      for (const k of ["beginn", "ende"]) if (z[k] !== undefined && z[k] !== null && z[k] !== "" && !ZEIT.test(z[k])) throw EINGABE();
      if (min === null || z.datum < min) min = z.datum;
      if (max === null || z.datum > max) max = z.datum;
      aus.push({ nr: i + 1, pnr: norm(z.personalnummer), vn: norm(z.vorname), nn: norm(z.nachname), name: norm(z.name), datum: z.datum,
        kuerzel: norm(z.kuerzel), istRohAbw: istAbwesenheitsHinweis(z.kuerzel), beginn: z.beginn || null, ende: z.ende || null,
        pause: z.pause !== undefined && z.pause !== null ? z.pause : null });
    }
  }
  if (tageZwischen(min, max) + 1 > ALTPLAN_GRENZEN.tage) throw EINGABE();
  return { zeilen: aus, von: min, bis: max };
}

function sichtVon(bestand, sitzung, idx) {
  const sb = bestandFuerRolle(bestand, { ...sitzung, betrieb: idx });
  const m = sb && Array.isArray(sb.mandanten) ? sb.mandanten[0] : null;
  if (!istObj(m)) throw new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");
  return m;
}
const nachKennung = (a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0);
const rechenbar = (m) => ({ ...m, personen: liste(m.personen).sort(nachKennung), dienstarten: liste(m.dienstarten),
  abwesenheiten: liste(m.abwesenheiten), abweichungen: istObj(m.abweichungen) ? m.abweichungen : {},
  einspruenge: liste(m.einspruenge), qualifikationen: liste(m.qualifikationen), einheiten: liste(m.einheiten),
  einstellungen: istObj(m.einstellungen) ? m.einstellungen : {} });

/** Kürzel → dienst | frei | abwesenheit | unbekannt | mehrdeutig. Nie angelegt, nie geraten. */
function kuerzelIndex(dienstarten) {
  const nach = new Map();
  for (const da of dienstarten) for (const s of [da.kurz, da.name]) {
    const k = norm(s); if (!k) continue;
    if (!nach.has(k)) nach.set(k, new Set());
    nach.get(k).add(String(da.id));
  }
  return nach;
}
const ZEITFENSTER_KUERZEL_RE = /^([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/;
function zeitFensterIndex(dienstarten) {
  const nach = new Map();
  for (const da of dienstarten) {
    if (!da || typeof da.start !== "string" || typeof da.ende !== "string") continue;
    const s = da.start.trim();
    const e = da.ende.trim();
    if (!ZEIT.test(s) || !ZEIT.test(e)) continue;
    const k = `${s}-${e}`;
    if (!nach.has(k)) nach.set(k, new Set());
    nach.get(k).add(String(da.id));
  }
  return nach;
}
function kuerzelZu(k, nach, zeitNach = null, istRohAbw = false) {
  if (nach.has(k)) { const ids = [...nach.get(k)]; return ids.length === 1 ? { art: "dienst", dienstId: ids[0] } : { art: "mehrdeutig" }; }
  if (FREI_KUERZEL.has(k) || k === "") return { art: "frei" };
  if (abwesend(k) || istRohAbw || istAbwesenheitsHinweis(k)) return { art: "abwesenheit" };
  if (zeitNach && ZEITFENSTER_KUERZEL_RE.test(k) && zeitNach.has(k)) {
    const ids = [...zeitNach.get(k)];
    return ids.length === 1
      ? { art: "dienst", dienstId: ids[0], nurZeitfenster: true }
      : { art: "mehrdeutig" };
  }
  return { art: "unbekannt" };
}

/** Person: Personalnummer vor Name; Name = „vorname nachname“ oder „nachname vorname“. */
function personenIndex(personen) {
  const pnr = new Map(), name = new Map();
  const ein = (m, k, id) => { if (!k) return; if (!m.has(k)) m.set(k, new Set()); m.get(k).add(String(id)); };
  for (const p of personen) {
    ein(pnr, norm(p.personalnummer), p.id);
    const vn = norm(p.vorname), nn = norm(p.nachname);
    if (vn && nn) { ein(name, `${vn} ${nn}`, p.id); ein(name, `${nn} ${vn}`, p.id); }
  }
  return { pnr, name };
}
function personZu(z, idx) {
  let ids;
  if (z.pnr) ids = [...(idx.pnr.get(z.pnr) || [])];
  else {
    const n = z.name || (z.vn && z.nn ? `${z.vn} ${z.nn}` : "");
    if (!n) return { art: "unbekannt" };
    ids = [...(idx.name.get(n) || [])];
  }
  return ids.length === 1 ? { art: "person", id: ids[0] } : { art: ids.length === 0 ? "unbekannt" : "mehrdeutig" };
}

/**
 * Einstufung je Zeile, nur Zeilennummern. „sicher“ nur: Person über die Personalnummer, mit heutigem Plan vergleichbar, keine
 * Zeitabweichung, kein neuer Befund in der Nähe (Folgegrenzen: alle Zeilen der Person). Ohne rechenbare Prüfung ist nichts sicher.
 * Abwesenheitszeilen werden nicht übernommen und deshalb nicht eingestuft.
 */
function einstufen(zeilen, brauchbar, diff, befunde, rechenbarOk, zeitAbweichung, verworfen, mehrfachZeilen = new Set(), zusatzPruefen = new Set()) {
  const ohnePersonTage = new Set();
  const folgePersonen = new Set();
  const personNahTage = new Map();
  for (const b of befunde) {
    if (b.personId === null) {
      ohnePersonTage.add(b.datum);
    } else {
      const pid = String(b.personId);
      if (b.art === "folge" || b.art === "nachtfolge") {
        folgePersonen.add(pid);
      } else {
        let tage = personNahTage.get(pid);
        if (!tage) { tage = new Set(); personNahTage.set(pid, tage); }
        tage.add(b.datum);
        tage.add(addDays(b.datum, -1));
        tage.add(addDays(b.datum, 1));
      }
    }
  }
  const betroffen = (z) => {
    const pid = String(z.personId);
    if (ohnePersonTage.has(z.datum) || folgePersonen.has(pid)) return true;
    const tage = personNahTage.get(pid);
    return !!(tage && tage.has(z.datum));
  };
  const status = new Map(diff.map((d) => [d.zeile, d.status]));
  const sicher = [], bittePruefen = [];
  for (const z of brauchbar) {
    const ok = rechenbarOk && z.pnr && status.get(z.nr) !== "nicht_vergleichbar" && !zeitAbweichung.has(z.nr) && !mehrfachZeilen.has(z.nr) && !zusatzPruefen.has(z.nr) && !betroffen(z);
    (ok ? sicher : bittePruefen).push(z.nr);
  }
  const erkannt = new Set([...sicher, ...bittePruefen]);
  return { sicher, bittePruefen, nichtErkannt: zeilen.map((z) => z.nr).filter((nr) => verworfen.has(nr) && !erkannt.has(nr)) };
}

const F7A_GEMINI_TEXT_MAX = 4000;
const F7A_ZEITRAUM_MAX_TAGE = 62;
const fremdeSitzung = (s) => s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true;

function dispatcherBereit(d) {
  if (!d || typeof d.ausfuehren !== "function" || typeof d.status !== "function") return false;
  try { return d.status()?.bereit === true; } catch { return false; }
}

/**
 * Strenge Gegenprobe optionaler strukturierter Modellvorschläge: nur erlaubte Quell- und Kandidaten-Kennungen aus der
 * Ausgangsstruktur werden behalten. Ein `modellvertrauen` allein gibt NIEMALS eine Zelle frei (`freigegeben: false`).
 * @param {unknown} vorschlaege
 * @param {{ erlaubteQuellen: Set<string>, erlaubteKandidaten: Set<string>, sperrliste: any }} o
 */
export function f7aVorschlaegeValidieren(vorschlaege, o) {
  if (!Array.isArray(vorschlaege) || !o || !(o.erlaubteQuellen instanceof Set) || !(o.erlaubteKandidaten instanceof Set)) return [];
  if (!o.sperrliste || !textPruefen("", o.sperrliste).ok) return [];
  const aus = [];
  const gesehen = new Set();
  for (const v of vorschlaege.slice(0, ALTPLAN_GRENZEN.bericht)) {
    if (!istObj(v)) continue;
    const quelleId = typeof v.quelleId === "string" ? v.quelleId : "";
    const kandidatId = typeof v.kandidatId === "string" ? v.kandidatId : "";
    if (!quelleId || !kandidatId || !o.erlaubteQuellen.has(quelleId) || !o.erlaubteKandidaten.has(kandidatId)) continue;
    if (hatSteuerzeichen(quelleId) || hatSteuerzeichen(kandidatId)) continue;
    if (!textPruefen(quelleId, o.sperrliste).ok || !textPruefen(kandidatId, o.sperrliste).ok) continue;
    const schluessel = `${quelleId}|${kandidatId}`;
    if (gesehen.has(schluessel)) continue;
    gesehen.add(schluessel);
    const vertrauen = typeof v.modellvertrauen === "number" && Number.isFinite(v.modellvertrauen)
      ? Math.min(1, Math.max(0, v.modellvertrauen)) : null;
    aus.push({ quelleId, kandidatId, modellvertrauen: vertrauen, kiVorschlag: true, freigegeben: false, geprueftDurchEngine: false });
  }
  return aus;
}

async function geminiF7aZusammenfassung(dispatcher, sitzung, von, bis, maskiertesPaket, sperrliste) {
  const gekappt = tageZwischen(von, bis) + 1 > F7A_ZEITRAUM_MAX_TAGE;
  if (!dispatcherBereit(dispatcher) || typeof maskiertesPaket !== "string" || !sperrliste || !textPruefen("", sperrliste).ok) {
    return { ki: null, kiZeitfensterAbgeschnitten: false };
  }
  const { f7aPaketPruefen } = await import("./altplan-maskierung.mjs");
  if (!f7aPaketPruefen(maskiertesPaket)) {
    return { ki: null, kiZeitfensterAbgeschnitten: false };
  }
  let paketGeprueft;
  try { paketGeprueft = JSON.parse(maskiertesPaket); } catch { return { ki: null, kiZeitfensterAbgeschnitten: false }; }
  if (!leckPruefen(paketGeprueft, sperrliste).ok) {
    return { ki: null, kiZeitfensterAbgeschnitten: false };
  }
  /* Kanonische Neu-Serialisierung verhindert, dass doppelte JSON-Schlüssel
     (z. B. {"ueberschrift":"max@example.com","ueberschrift":"Name"}) nach
     JSON.parse unbemerkt im Rohtext an den Dispatcher durchgereicht werden. */
  const kanonischesPaket = JSON.stringify(paketGeprueft);
  if (!f7aPaketPruefen(kanonischesPaket)) {
    return { ki: null, kiZeitfensterAbgeschnitten: false };
  }
  const bisGekappt = gekappt ? addDays(von, F7A_ZEITRAUM_MAX_TAGE - 1) : bis;
  try {
    const erg = await dispatcher.ausfuehren({
      funktion: "F7A",
      sitzung,
      anfrage: { funktion: "F7A", eingabe: { zeitraum: { von, bis: bisGekappt }, fremdtext: [kanonischesPaket] } },
      deterministischerRueckfall: () => null,
    });
    if (!erg || erg.ok !== true || erg.modus !== "gemini_gateway" || !erg.ergebnis) {
      return { ki: null, kiZeitfensterAbgeschnitten: false };
    }
    const g = erg.ergebnis;
    const t = g.status === "fertig" && g.ergebnis && typeof g.ergebnis.text === "string" ? g.ergebnis.text.trim() : "";
    const k = g.kennzeichnung;
    if (!t || [...t].length > F7A_GEMINI_TEXT_MAX || !k || k.kiGestuetzt !== true || k.entwurf !== true || k.veroeffentlicht !== false) {
      return { ki: null, kiZeitfensterAbgeschnitten: gekappt };
    }
    if (hatSteuerzeichen(t) || UNSICHERES_MARKUP.test(t) || !textPruefen(t, sperrliste).ok) {
      return { ki: null, kiZeitfensterAbgeschnitten: gekappt };
    }
    return {
      ki: {
        verfuegbar: true,
        text: t,
        quelle: "gemini",
        kennzeichnung: {
          kiGestuetzt: true,
          entwurf: true,
          veroeffentlicht: false,
          geprueft: k.geprueft === true,
          ...(gekappt ? {
            zeitfensterAbgeschnitten: true,
            zeitfenster: { von, bis: bisGekappt, angefordertBis: bis, maxTage: F7A_ZEITRAUM_MAX_TAGE },
          } : {}),
        },
      },
      kiZeitfensterAbgeschnitten: gekappt,
    };
  } catch {
    return { ki: null, kiZeitfensterAbgeschnitten: gekappt };
  }
}

const zuMinuten = (hhmm) => (typeof hhmm === "string" && ZEIT.test(hhmm)
  ? Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))
  : null);
function schichtZeitfenster(zl, daById) {
  if (zl.ziel === "-") return null;
  const da = daById.get(String(zl.ziel));
  const start = zuMinuten(zl.beginn || (da && da.start) || null);
  const endeRoh = zuMinuten(zl.ende || (da && da.ende) || null);
  if (start === null || endeRoh === null || start === endeRoh) return null;
  return { start, ende: endeRoh > start ? endeRoh : endeRoh + 1440 };
}
/** Legitime, echt getrennte Mehrfachschichten am selben Tag (z. B. geteilter Dienst 06:00–10:00 + 16:00–20:00): bleiben erhalten.
 *  Nachtschichten (`nacht === true`), Mitternachtsüberschreitungen (`ende > 1440`) und Überschreitung der ArbZG-Grenze (> 10 h = 600 Min.)
 *  werden strikt abgelehnt, damit etwa F + N nicht fälschlich als zulässige Mehrfachschicht durchgeht. */
function istGetrennteMehrfachschicht(gruppe, daById) {
  const fenster = [];
  let gesamtDauer = 0;
  for (const zl of gruppe) {
    const da = zl.ziel === "-" ? null : daById.get(String(zl.ziel));
    if (da && da.nacht === true) return false;
    const f = schichtZeitfenster(zl, daById);
    if (!f || f.ende > 1440) return false;
    gesamtDauer += f.ende - f.start;
    fenster.push(f);
  }
  if (gesamtDauer > 600) return false;
  fenster.sort((a, b) => a.start - b.start || a.ende - b.ende);
  for (let i = 1; i < fenster.length; i++) {
    if (!(fenster[i - 1].ende < fenster[i].start)) return false;
  }
  return true;
}

/**
 * @param {{
 *   sitzung: { rolle: string, person: string, bestand: string, betrieb?: number|string },
 *   anfrage: { zeilen: { personalnummer?: string, vorname?: string, nachname?: string, name?: string, datum: string, kuerzel: string, beginn?: string, ende?: string }[] },
 *   heute: string,
 *   ladeBestand: (raum: string) => any|Promise<any>,
 *   schalter?: { prozess: () => unknown, laufzeit: () => unknown },
 *   funktionenFreigegeben?: Iterable<string>,
 *   dispatcher?: { status: () => { bereit: boolean }, ausfuehren: (e: any) => Promise<any> } | null,
 *   maskiertesPaket?: string | null,
 *   sperrliste?: any,
 *   doppeltePersonenZeilen?: Set<number>,
 *   mappings?: any,
 *   mandantId?: string,
 *   standortId?: string,
 *   vorlageId?: string,
 *   legendeHash?: string | null,
 *   legendeStatus?: { vorhanden?: boolean, konflikteAnzahl?: number } | null,
 * }} o
 */
export async function altplanVorschau(o) {
  const schalter = (o && o.schalter) || SCHALTER_AUS;
  if (!gatewayAn(schalter)) throw new GatewayFehler("KI_AUS", "Intelligence ist ausgeschaltet.");
  const sitzung = o.sitzung;
  if (!istObj(sitzung) || typeof sitzung.rolle !== "string" || typeof sitzung.person !== "string" || typeof sitzung.bestand !== "string"
    || !sitzung.person || !sitzung.bestand) throw new KiFehler("KI_NICHT_ANGEMELDET", "Nicht angemeldet.");
  if (!rolleDarf(funktionEintrag("F7A"), sitzung.rolle)) throw new KiFehler("KI_ROLLE", "Diese Rolle darf die Funktion nicht auslösen.");
  if (!new Set(o.funktionenFreigegeben || []).has("F7A")) throw new KiFehler("KI_FUNKTION", "Diese Funktion ist nicht freigeschaltet.");
  const an = o.anfrage;
  if (!istObj(an) || Object.keys(an).some((k) => k !== "zeilen")) throw EINGABE();
  const { zeilen, von, bis } = zeilenLesen(an.zeilen);
  if (!tagGueltig(o.heute)) throw EINGABE();

  const bestand = await o.ladeBestand(sitzung.bestand);
  const idx = betriebIndexAusSitzung(sitzung, bestand);
  if (idx === null) throw new KiFehler("KI_NICHT_GEFUNDEN", "Nicht gefunden.");
  const rohAusBestand = bestand && Array.isArray(bestand.mandanten) ? bestand.mandanten[idx] : null;
  const r = rechenbar(sichtVon(bestand, sitzung, idx));
  if (r.personen.length > ALTPLAN_GRENZEN.personen) throw EINGABE();

  const dIdx = kuerzelIndex(r.dienstarten), zIdx = zeitFensterIndex(r.dienstarten), pIdx = personenIndex(r.personen);
  const daById = new Map(r.dienstarten.map((x) => [String(x.id), x]));
  const pById = new Map(r.personen.map((x) => [String(x.id), x]));
  const z = { gesamt: zeilen.length, zugeordnet: 0, abwesenheit: 0, unbekanntKuerzel: 0, mehrdeutigKuerzel: 0, unbekanntePerson: 0, mehrdeutigePerson: 0, doppelt: 0 };
  const bericht = { kuerzelUnbekannt: [], kuerzelMehrdeutig: [], zeilenOhnePerson: [], zeilenPersonMehrdeutig: [], zeilenAbwesenheit: [], zeilenDoppelt: [], zeitAbweichung: [] };
  const merke = (l, nr) => { if (l.length < ALTPLAN_GRENZEN.bericht) l.push(nr); };
  const unbekannt = new Map();
  const neuBestaetigen = new Map();
  const pausenAbw = new Set();
  const nurZeitZeilen = new Set();
  const historischZeilen = new Set();
  const entwurfKonfliktZeilen = new Set();
  const datenabgrenzung = historischeAbgrenzung(von, bis, o.heute, zeilen.map((x) => x.datum));
  const doppeltePersonenZeilen = o.doppeltePersonenZeilen instanceof Set ? o.doppeltePersonenZeilen : new Set();
  let ausMappingZaehler = 0;
  const mappingAktiv = o.mappings && typeof o.mandantId === "string" && typeof o.standortId === "string" && typeof o.vorlageId === "string";
  const mappingAufloesenFn = mappingAktiv
    ? (await import("./altplan-tabelle.mjs")).mappingAufloesen
    : null;

  /* 1) Zuordnung je Zeile in speicherbegrenzten Blöcken (<= 1500 Zeilen); globale Zusammenführung über alle Blöcke. */
  const zugeordnet = [], verworfen = new Set(), zeitAbw = new Set();
  let verarbeitet = 0;
  const chunk = ALTPLAN_GRENZEN.chunkZeilen;
  for (let start = 0; start < zeilen.length; start += chunk) {
    const ende = Math.min(start + chunk, zeilen.length);
    for (let i = start; i < ende; i++) {
      const zl = zeilen[i];
      verarbeitet++;
      let k = kuerzelZu(zl.kuerzel, dIdx, null, zl.istRohAbw === true);
      let ausMapping = false;
      if (k.art === "unbekannt" && mappingAktiv) {
        const mr = mappingAufloesenFn(o.mappings, {
          mandantId: o.mandantId,
          standortId: o.standortId,
          vorlageId: o.vorlageId,
          typ: "kuerzel",
          rohCode: zl.kuerzel,
          aktLegendeHash: o.legendeHash ?? null,
        });
        if (mr.status === "treffer" && mr.ziel) {
          if (mr.ziel.rolle === "dienstfrei") { k = { art: "frei" }; ausMapping = true; }
          else if (mr.ziel.rolle === "abwesenheit") { k = { art: "abwesenheit" }; ausMapping = true; }
          else if (mr.ziel.rolle === "dienst" && mr.ziel.dienstId && daById.has(String(mr.ziel.dienstId))) {
            k = { art: "dienst", dienstId: String(mr.ziel.dienstId) };
            ausMapping = true;
          }
        } else if (mr.status === "neu_bestaetigen") {
          const mk = `${mr.eintragId}|${mr.grund}`;
          if (!neuBestaetigen.has(mk)) {
            neuBestaetigen.set(mk, { eintragId: mr.eintragId, grund: mr.grund, anzahl: 0, zeilen: [] });
          }
          const nb = neuBestaetigen.get(mk);
          nb.anzahl++;
          if (nb.zeilen.length < 50) nb.zeilen.push(zl.nr);
        }
      }
      if (k.art === "unbekannt") {
        k = kuerzelZu(zl.kuerzel, dIdx, zIdx, zl.istRohAbw === true);
      }
      if (ausMapping) ausMappingZaehler++;
      if (k.art === "abwesenheit") { z.abwesenheit++; merke(bericht.zeilenAbwesenheit, zl.nr); continue; }
      if (k.art === "unbekannt") {
        z.unbekanntKuerzel++; verworfen.add(zl.nr);
        /* Nie der Text: nur ein stabiler, anonymer Index je verschiedenem Kürzel (nach erstem Auftreten) mit Zeilennummern. */
        if (!unbekannt.has(zl.kuerzel)) unbekannt.set(zl.kuerzel, { index: unbekannt.size + 1, anzahl: 0, zeilen: [] });
        const u = unbekannt.get(zl.kuerzel); u.anzahl++; if (u.zeilen.length < 50) u.zeilen.push(zl.nr);
        continue;
      }
      if (k.art === "mehrdeutig") { verworfen.add(zl.nr); z.mehrdeutigKuerzel++; merke(bericht.kuerzelMehrdeutig, zl.nr); continue; }
      const p = personZu(zl, pIdx);
      if (p.art === "unbekannt") { verworfen.add(zl.nr); z.unbekanntePerson++; merke(bericht.zeilenOhnePerson, zl.nr); continue; }
      if (p.art === "mehrdeutig") { verworfen.add(zl.nr); z.mehrdeutigePerson++; merke(bericht.zeilenPersonMehrdeutig, zl.nr); continue; }
      if (k.nurZeitfenster) nurZeitZeilen.add(zl.nr);
      if (datenabgrenzung.grenzDatum && zl.datum < datenabgrenzung.grenzDatum) historischZeilen.add(zl.nr);
      zugeordnet.push({ ...zl, personId: p.id, ziel: k.art === "frei" ? "-" : k.dienstId });
    }
  }

  /* 2) Doppel-/Mehrfachbelegung global über alle Blöcke: echt getrennte Mehrfachschichten bleiben als Array erhalten,
        identische/überlappende/nahtlose oder widersprüchliche Mehrfachzeilen werden als `doppelt` abgewiesen. */
  const nachSchluessel = new Map();
  for (const zl of zugeordnet) {
    const s = `${zl.personId}|${zl.datum}`;
    if (!nachSchluessel.has(s)) nachSchluessel.set(s, []);
    nachSchluessel.get(s).push(zl);
  }
  const brauchbar = [];
  const mehrfachTage = new Map();
  const mehrfachZeilen = new Set();
  for (const [schluessel, g] of nachSchluessel.entries()) {
    if (g.length > 1) {
      if (istGetrennteMehrfachschicht(g, daById)) {
        const sortiert = [...g].sort((a, b) => (schichtZeitfenster(a, daById)?.start ?? 0) - (schichtZeitfenster(b, daById)?.start ?? 0));
        mehrfachTage.set(schluessel, sortiert);
        for (const x of sortiert) { brauchbar.push(x); mehrfachZeilen.add(x.nr); }
      } else {
        z.doppelt += g.length;
        for (const x of g) { verworfen.add(x.nr); merke(bericht.zeilenDoppelt, x.nr); }
      }
    } else brauchbar.push(g[0]);
  }
  brauchbar.sort((a, b) => a.nr - b.nr);
  z.zugeordnet = brauchbar.length;
  bericht.zeilenDoppelt.sort((a, b) => a - b);

  /* 3) Zeit- & Pausenabweichung (Hinweis): Zeiten/Pausen im Altplan weichen von der Dienstart oder § 4 ArbZG ab; es wird nichts angepasst. */
  for (const zl of brauchbar) {
    const da = zl.ziel === "-" ? null : daById.get(String(zl.ziel));
    const zeitUnvollstaendigOderNull = zl.ziel !== "-"
      && (Boolean(zl.beginn) !== Boolean(zl.ende) || (zl.beginn === "00:00" && zl.ende === "00:00"));
    if (zeitUnvollstaendigOderNull
      || (da && ((zl.beginn && da.start && zl.beginn !== da.start) || (zl.ende && da.ende && zl.ende !== da.ende)))) {
      zeitAbw.add(zl.nr);
      merke(bericht.zeitAbweichung, zl.nr);
    }
    if (zl.ziel !== "-" && zl.pause !== null && zl.pause !== undefined) {
      const f = schichtZeitfenster(zl, daById);
      const dauer = f ? (f.ende - f.start) : null;
      const widerspruch = dauer !== null && zl.pause >= dauer;
      const netto = dauer !== null ? dauer - zl.pause : null;
      const gesetzlichZuKurz = netto !== null && ((netto > 540 && zl.pause < 45) || (netto > 360 && zl.pause < 30));
      const daAbweichung = Boolean(da && Number.isFinite(da.pause) && da.pause !== zl.pause);
      if (widerspruch || gesetzlichZuKurz || daAbweichung) {
        pausenAbw.add(zl.nr);
      }
    }
  }

  /* 4) Unterschied und Konflikte gegen eine GEDACHTE Kopie (überlappende Zeitfenster mit Vor-/Nachlauf über Block-, Monats- und Jahresgrenzen). */
  const ergebnis = mitTagesdatum(o.heute, () => mitMerkmalen(() => false, () => {
    const diff = [];
    const summe = { gleich: 0, neu: 0, geaendert: 0, entfaellt: 0, nicht_vergleichbar: 0 };
    const abw = { ...r.abweichungen };
    const geaendertePersonen = new Set();
    const geaenderteTage = new Set();
    for (const zl of brauchbar) {
      const p = pById.get(String(zl.personId));
      let heutig = null, vergleichbar = true, hatAbwesenheit = false, quelle = null;
      try {
        const t = personTag(r, p, zl.datum);
        heutig = t.dienstId || null;
        hatAbwesenheit = Boolean(t.abwesenheit);
        quelle = t.quelle || null;
        if (t.abwesenheit || t.quelle === "extern" || t.quelle === "entwurf") vergleichbar = false;
        if (t.quelle === "entwurf") entwurfKonfliktZeilen.add(zl.nr);
      } catch { vergleichbar = false; }
      const neu = zl.ziel === "-" ? null : zl.ziel;
      let status;
      if (!vergleichbar) status = "nicht_vergleichbar";
      else if (heutig === neu) status = "gleich";
      else if (heutig === null) status = "neu";
      else if (neu === null) status = "entfaellt";
      else status = "geaendert";
      summe[status]++;
      if (status === "neu" || status === "geaendert" || status === "entfaellt"
        || (status === "nicht_vergleichbar" && !hatAbwesenheit && quelle !== "extern")) {
        geaendertePersonen.add(String(p.id));
        geaenderteTage.add(zl.datum);
      }
      /* Immer gesetzt: an Tagen mit Abwesenheit (oder ohne Planung) gilt in der Engine die Abwesenheit vor der Abweichung; der Test pinnt das.
         Bei legitimen getrennten Mehrfachschichten bleibt der erste Abschnitt im gedachten Plan, beide Zeilen in `diff`. */
      const tagSchl = `${p.id}|${zl.datum}`;
      const gruppe = mehrfachTage.get(tagSchl);
      abw[tagSchl] = gruppe ? gruppe[0].ziel : zl.ziel;
      diff.push({
        zeile: zl.nr, personId: String(p.id), datum: zl.datum, status, heute: vergleichbar ? heutig : null, vorschlag: neu,
        ...(gruppe ? { hinweis: MEHRFACH_HINWEIS } : {}),
      });
    }
    const gedacht = { ...r, abweichungen: abw };
    const schl = (b) => `${b.datum}|${b.art}|${b.ref}`;
    let konflikte = [], alle = [], konflikteStatus = "ok";
    if (geaendertePersonen.size > 0) {
      try {
        const vl = vorlauf(r.einstellungen);
        const nl = nachlauf(r.einstellungen);
        const tageSortiert = [...geaenderteTage].sort();
        const fenster = betroffeneFenster(tageSortiert, ALTPLAN_GRENZEN.evalFensterTage, vl, nl);
        const hatPosten = r.dienstarten.some((d) => d && d.posten);
        const gesehenIds = new Set();
        if (hatPosten) {
          for (const { wStart, wEnde } of fenster) {
            const alt = new Set(pruefen(r, wStart, wEnde).map((b) => b.id));
            for (const b of pruefen(gedacht, wStart, wEnde)) {
              if (!KONFLIKT_ARTEN.has(b.art) || alt.has(b.id) || gesehenIds.has(b.id)) continue;
              gesehenIds.add(b.id);
              alle.push({ art: b.art, datum: b.datum, personId: b.personId !== undefined ? String(b.personId) : null, ref: b.ref || null, schwere: b.schwere });
            }
          }
        } else {
          const betroffenePersonen = r.personen.filter((p) => geaendertePersonen.has(String(p.id)));
          const rBetroffen = { ...r, personen: betroffenePersonen };
          const gedachtBetroffen = { ...gedacht, personen: betroffenePersonen };
          for (const { wStart, wEnde } of fenster) {
            const alt = new Set(pruefen(rBetroffen, wStart, wEnde).map((b) => b.id));
            for (const b of pruefen(gedachtBetroffen, wStart, wEnde)) {
              if (!PERSONEN_KONFLIKT_ARTEN.has(b.art) || alt.has(b.id) || gesehenIds.has(b.id)) continue;
              gesehenIds.add(b.id);
              alle.push({ art: b.art, datum: b.datum, personId: b.personId !== undefined ? String(b.personId) : null, ref: b.ref || null, schwere: b.schwere });
            }
          }
          const hatSchichtPruefung = r.dienstarten.some((d) => d && (
            (d.mindestQual !== undefined && d.mindestQual !== null && (!istObj(d.mindestQual) || Object.keys(d.mindestQual).length > 0))
            || (d.fachkraftQuote !== undefined && d.fachkraftQuote !== null && d.fachkraftQuote !== 0)
          )) || (Array.isArray(r.aufgaben) && r.aufgaben.length > 0);
          if (hatSchichtPruefung) {
            for (const d of tageSortiert) {
              const alt = new Set(schichtKonflikteAnTag(r, d).map((b) => b.id));
              for (const b of schichtKonflikteAnTag(gedacht, d)) {
                if (alt.has(b.id) || gesehenIds.has(b.id)) continue;
                gesehenIds.add(b.id);
                alle.push({ art: b.art, datum: b.datum, personId: null, ref: b.ref, schwere: b.schwere });
              }
            }
          }
        }
        alle.sort((a, b) => (schl(a) < schl(b) ? -1 : schl(a) > schl(b) ? 1 : 0));
        konflikte = alle.slice(0, ALTPLAN_GRENZEN.bericht);
      } catch { konflikte = []; alle = []; konflikteStatus = "nicht_rechenbar"; }
    }
    return { diff, summe, konflikte, alle, konflikteStatus };
  }));

  if (mappingAktiv) z.ausMapping = ausMappingZaehler;
  bericht.kuerzelUnbekannt = [...unbekannt.values()].slice(0, ALTPLAN_GRENZEN.bericht);
  if (neuBestaetigen.size > 0) bericht.neuBestaetigen = [...neuBestaetigen.values()].slice(0, ALTPLAN_GRENZEN.bericht);
  if (mehrfachZeilen.size > 0) bericht.zeilenMehrfachschicht = [...mehrfachZeilen].sort((a, b) => a - b).slice(0, ALTPLAN_GRENZEN.bericht);
  if (pausenAbw.size > 0) bericht.pausenAbweichung = [...pausenAbw].sort((a, b) => a - b).slice(0, ALTPLAN_GRENZEN.bericht);
  if (nurZeitZeilen.size > 0) bericht.zeilenNurZeitfenster = [...nurZeitZeilen].sort((a, b) => a - b).slice(0, ALTPLAN_GRENZEN.bericht);
  const doppeltAusMatrix = [...brauchbar].filter((x) => doppeltePersonenZeilen.has(x.nr)).map((x) => x.nr);
  if (doppeltAusMatrix.length > 0) bericht.zeilenDoppeltePersonenzeile = doppeltAusMatrix.slice(0, ALTPLAN_GRENZEN.bericht);
  if (historischZeilen.size > 0) bericht.zeilenHistorisch = [...historischZeilen].sort((a, b) => a - b).slice(0, ALTPLAN_GRENZEN.bericht);
  if (entwurfKonfliktZeilen.size > 0) bericht.zeilenEntwurfKonflikt = [...entwurfKonfliktZeilen].sort((a, b) => a - b).slice(0, ALTPLAN_GRENZEN.bericht);
  const zusatzPruefen = new Set([...pausenAbw, ...nurZeitZeilen, ...doppeltAusMatrix, ...historischZeilen, ...entwurfKonfliktZeilen]);
  const einstufungErg = einstufen(zeilen, brauchbar, ergebnis.diff, ergebnis.alle, ergebnis.konflikteStatus === "ok", zeitAbw, verworfen, mehrfachZeilen, zusatzPruefen);
  const legendeInfo = istObj(o.legendeStatus) ? o.legendeStatus : null;
  const klaerGruende = [];
  if (z.mehrdeutigePerson > 0) klaerGruende.push("mehrdeutige_person");
  if (z.unbekanntePerson > 0) klaerGruende.push("unbekannte_person");
  if (z.unbekanntKuerzel > 0) klaerGruende.push("unbekanntes_kuerzel");
  if (z.mehrdeutigKuerzel > 0) klaerGruende.push("mehrdeutiges_kuerzel");
  if (z.doppelt > 0) klaerGruende.push("doppelte_belegung_oder_ueberlappung");
  if (doppeltAusMatrix.length > 0) klaerGruende.push("doppelte_personenzeile");
  if (zeitAbw.size > 0) klaerGruende.push("zeit_unplausibel_oder_abweichend");
  if (pausenAbw.size > 0) klaerGruende.push("pause_unplausibel_oder_abweichend");
  if (nurZeitZeilen.size > 0) klaerGruende.push("nur_zeitfenster");
  if ((z.unbekanntKuerzel > 0 || z.mehrdeutigKuerzel > 0) && legendeInfo && legendeInfo.vorhanden === false) {
    klaerGruende.push("legende_fehlt");
  }
  if (legendeInfo && Number.isInteger(legendeInfo.konflikteAnzahl) && legendeInfo.konflikteAnzahl > 0) {
    klaerGruende.push("legende_konflikt");
  }
  if (neuBestaetigen.size > 0) klaerGruende.push("mapping_neu_bestaetigen");
  if (ergebnis.alle.length > 0) klaerGruende.push("konflikt_regelpruefung");
  if (ergebnis.konflikteStatus !== "ok") klaerGruende.push("konflikt_nicht_pruefbar");
  if (entwurfKonfliktZeilen.size > 0) klaerGruende.push("entwurf_konflikt");
  if (datenabgrenzung.historischTage > 0) klaerGruende.push("historischer_plan_getrennt");
  const klaerungspflicht = {
    erforderlich: klaerGruende.length > 0,
    gruende: klaerGruende,
    offeneZeilen: einstufungErg.bittePruefen.length + einstufungErg.nichtErkannt.length,
  };
  let zusammenfassung = { verfuegbar: false, text: F7A_TEXT };
  let kiZeitfensterAbgeschnitten = false;
  if (!fremdeSitzung(sitzung) && dispatcherBereit(o.dispatcher) && o.maskiertesPaket) {
    const sperrliste = o.sperrliste !== undefined
      ? o.sperrliste
      : (istObj(rohAusBestand) ? sperrlisteBilden(rohAusBestand, { raum: sitzung.bestand }) : null);
    const kiErg = await geminiF7aZusammenfassung(o.dispatcher, sitzung, von, bis, o.maskiertesPaket, sperrliste);
    kiZeitfensterAbgeschnitten = kiErg.kiZeitfensterAbgeschnitten === true;
    if (kiErg.ki) zusammenfassung = kiErg.ki;
  }
  const abgeschnitten = verarbeitet < zeilen.length;
  return {
    funktion: "F7A", quelle: "berechnet", hinweis: F7A_HINWEIS, zeitraum: { von, bis },
    zusammenfassung,
    vollstaendigkeit: {
      verarbeitet,
      gesamt: zeilen.length,
      komplett: verarbeitet === zeilen.length && !abgeschnitten && !kiZeitfensterAbgeschnitten,
      abgeschnitten,
      kiZeitfensterAbgeschnitten,
    },
    zahlen: z,
    einstufung: einstufungErg,
    datenabgrenzung,
    klaerungspflicht,
    abwesenheit: z.abwesenheit > 0 ? { hinweis: ABWESENHEIT_HINWEIS, anzahl: z.abwesenheit } : null,
    nichtZugeordnet: bericht,
    unterschied: { summe: ergebnis.summe, zeilen: ergebnis.diff },
    konflikte: ergebnis.konflikte,
    konflikteStatus: ergebnis.konflikteStatus,
  };
}
