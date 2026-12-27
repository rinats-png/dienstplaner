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
import { personTag } from "../../engine/plan.mjs";
import { mitTagesdatum } from "../../engine/zeit.mjs";
import { addDays } from "../../regelwerk.mjs";
import { mitMerkmalen, pruefen } from "../../engine/befunde.mjs";
import { funktionEintrag, rolleDarf } from "../positivliste.mjs";
import { betriebIndexAusSitzung } from "../alias.mjs";
import { sperrlisteBilden, textPruefen } from "../leckpruefung.mjs";
import { gatewayAn, SCHALTER_AUS } from "../gateway/schalter.mjs";
import { GatewayFehler } from "../gateway/codes.mjs";
import { KiFehler } from "../fehler.mjs";
import { norm, abwesend } from "../../bezeichnungen.mjs";

export const F7A_TEXT = "Die modellgestützte Zuordnung ist derzeit nicht verfügbar. Es gilt nur die genaue Zuordnung.";
export const F7A_HINWEIS = "Vorschau, nichts übernommen";
export const ABWESENHEIT_HINWEIS = "Abwesenheit (Art nicht übernommen)";
export const ALTPLAN_GRENZEN = Object.freeze({ zeilen: 1500, personen: 400, tage: 93, feldLaenge: 64, bericht: 200 });
const ZEILEN_FELDER = ["personalnummer", "vorname", "nachname", "name", "datum", "kuerzel", "beginn", "ende"];
const KONFLIKT_ARTEN = new Set(["ruhezeit", "folge", "nachtfolge", "qualifikation", "aufgabe", "fachkraft"]);

const TAG = /^\d{4}-\d{2}-\d{2}$/;
const ZEIT = /^([01]\d|2[0-3]):[0-5]\d$/;
const istObj = (w) => !!w && typeof w === "object" && !Array.isArray(w);
const liste = (w) => (Array.isArray(w) ? w.filter(istObj) : []);
const tagGueltig = (s) => typeof s === "string" && TAG.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const tageZwischen = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const gleich = (a, b) => a !== null && a !== undefined && b !== null && b !== undefined && String(a) === String(b);
const EINGABE = () => new KiFehler("KI_EINGABE", "Anfrage ungültig.");
/** Prüftage NACH dem Altplan: Ruhezeit und Dienste/Nächte in Folge melden den späteren Tag, auch wenn ihn der letzte Altplan-Tag auslöst. */
const nachlauf = (e) => { const n = (x) => (Number.isInteger(x) && x > 0 ? Math.min(x, 31) : 0); return Math.max(2, n(e.maxFolge) + 1, n(e.maxNachtFolge) + 1); };
const FREI_KUERZEL = new Set(["-", "–", "frei", "off"]);

/** Strenge Prüfung der Zeilen; liefert normalisierte Zeilen mit Zeilennummer. Nichts davon wird ausgegeben, geloggt oder gespeichert. */
function zeilenLesen(zeilen) {
  if (!Array.isArray(zeilen) || zeilen.length < 1 || zeilen.length > ALTPLAN_GRENZEN.zeilen) throw EINGABE();
  const aus = zeilen.map((z, i) => {
    if (!istObj(z) || Object.keys(z).some((k) => !ZEILEN_FELDER.includes(k))) throw EINGABE();
    for (const k of ZEILEN_FELDER) {
      const w = z[k];
      if (w === undefined || w === null) continue;
      if (typeof w !== "string" || w.length > ALTPLAN_GRENZEN.feldLaenge) throw EINGABE();
    }
    if (!tagGueltig(z.datum) || typeof z.kuerzel !== "string") throw EINGABE();
    for (const k of ["beginn", "ende"]) if (z[k] !== undefined && z[k] !== null && z[k] !== "" && !ZEIT.test(z[k])) throw EINGABE();
    return { nr: i + 1, pnr: norm(z.personalnummer), vn: norm(z.vorname), nn: norm(z.nachname), name: norm(z.name), datum: z.datum,
      kuerzel: norm(z.kuerzel), beginn: z.beginn || null, ende: z.ende || null };
  });
  let min = aus[0].datum, max = aus[0].datum;
  for (const z of aus) { if (z.datum < min) min = z.datum; if (z.datum > max) max = z.datum; }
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
function kuerzelZu(k, nach) {
  if (nach.has(k)) { const ids = [...nach.get(k)]; return ids.length === 1 ? { art: "dienst", dienstId: ids[0] } : { art: "mehrdeutig" }; }
  if (FREI_KUERZEL.has(k) || k === "") return { art: "frei" };
  if (abwesend(k)) return { art: "abwesenheit" };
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
function einstufen(zeilen, brauchbar, diff, befunde, rechenbarOk, zeitAbweichung, verworfen) {
  const nah = (a, b) => Math.abs(tageZwischen(a, b)) <= 1;
  const betroffen = (z) => befunde.some((b) => (b.personId === null ? b.datum === z.datum
    : b.personId === String(z.personId) && (b.art === "folge" || b.art === "nachtfolge" || nah(b.datum, z.datum))));
  const status = new Map(diff.map((d) => [d.zeile, d.status]));
  const sicher = [], bittePruefen = [];
  for (const z of brauchbar) {
    const ok = rechenbarOk && z.pnr && status.get(z.nr) !== "nicht_vergleichbar" && !zeitAbweichung.has(z.nr) && !betroffen(z);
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

async function geminiF7aZusammenfassung(dispatcher, sitzung, von, bis, maskiertesPaket, sperrliste) {
  if (!dispatcherBereit(dispatcher) || typeof maskiertesPaket !== "string" || !sperrliste || !textPruefen("", sperrliste).ok) return null;
  const { f7aPaketPruefen } = await import("./altplan-maskierung.mjs");
  if (!f7aPaketPruefen(maskiertesPaket)) return null;
  const bisGekappt = tageZwischen(von, bis) + 1 > F7A_ZEITRAUM_MAX_TAGE ? addDays(von, F7A_ZEITRAUM_MAX_TAGE - 1) : bis;
  try {
    const erg = await dispatcher.ausfuehren({
      funktion: "F7A",
      sitzung,
      anfrage: { funktion: "F7A", eingabe: { zeitraum: { von, bis: bisGekappt }, fremdtext: [maskiertesPaket] } },
      deterministischerRueckfall: () => null,
    });
    if (!erg || erg.ok !== true || erg.modus !== "gemini_gateway" || !erg.ergebnis) return null;
    const g = erg.ergebnis;
    const t = g.status === "fertig" && g.ergebnis && typeof g.ergebnis.text === "string" ? g.ergebnis.text.trim() : "";
    const k = g.kennzeichnung;
    if (!t || [...t].length > F7A_GEMINI_TEXT_MAX || !k || k.kiGestuetzt !== true || k.entwurf !== true || k.veroeffentlicht !== false) return null;
    if (!textPruefen(t, sperrliste).ok) return null;
    return {
      verfuegbar: true,
      text: t,
      quelle: "gemini",
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: k.geprueft === true },
    };
  } catch {
    return null;
  }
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

  const dIdx = kuerzelIndex(r.dienstarten), pIdx = personenIndex(r.personen);
  const z = { gesamt: zeilen.length, zugeordnet: 0, abwesenheit: 0, unbekanntKuerzel: 0, mehrdeutigKuerzel: 0, unbekanntePerson: 0, mehrdeutigePerson: 0, doppelt: 0 };
  const bericht = { kuerzelUnbekannt: [], kuerzelMehrdeutig: [], zeilenOhnePerson: [], zeilenPersonMehrdeutig: [], zeilenAbwesenheit: [], zeilenDoppelt: [], zeitAbweichung: [] };
  const merke = (l, nr) => { if (l.length < ALTPLAN_GRENZEN.bericht) l.push(nr); };
  const unbekannt = new Map();

  /* 1) Zuordnung je Zeile. */
  const zugeordnet = [], verworfen = new Set(), zeitAbw = new Set();
  for (const zl of zeilen) {
    const k = kuerzelZu(zl.kuerzel, dIdx);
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
    zugeordnet.push({ ...zl, personId: p.id, ziel: k.art === "frei" ? "-" : k.dienstId });
  }

  /* 2) Doppelbelegung im Altplan: gleiche Person und Tag mehrfach — keine der Zeilen wird vorgeschlagen. */
  const nachSchluessel = new Map();
  for (const zl of zugeordnet) {
    const s = `${zl.personId}|${zl.datum}`;
    if (!nachSchluessel.has(s)) nachSchluessel.set(s, []);
    nachSchluessel.get(s).push(zl);
  }
  const brauchbar = [];
  for (const g of nachSchluessel.values()) {
    if (g.length > 1) { z.doppelt += g.length; for (const x of g) { verworfen.add(x.nr); merke(bericht.zeilenDoppelt, x.nr); } } else brauchbar.push(g[0]);
  }
  brauchbar.sort((a, b) => a.nr - b.nr);
  z.zugeordnet = brauchbar.length;
  bericht.zeilenDoppelt.sort((a, b) => a - b);

  /* 3) Zeitabweichung (Hinweis): Zeiten im Altplan weichen von der Dienstart ab; es wird nichts angepasst. */
  for (const zl of brauchbar) {
    const da = zl.ziel === "-" ? null : r.dienstarten.find((x) => gleich(x.id, zl.ziel));
    if (da && ((zl.beginn && da.start && zl.beginn !== da.start) || (zl.ende && da.ende && zl.ende !== da.ende))) { zeitAbw.add(zl.nr); merke(bericht.zeitAbweichung, zl.nr); }
  }

  /* 4) Unterschied und Konflikte gegen eine GEDACHTE Kopie (nur im Speicher). */
  const ergebnis = mitTagesdatum(o.heute, () => mitMerkmalen(() => false, () => {
    const diff = [];
    const summe = { gleich: 0, neu: 0, geaendert: 0, entfaellt: 0, nicht_vergleichbar: 0 };
    const abw = { ...r.abweichungen };
    for (const zl of brauchbar) {
      const p = r.personen.find((x) => gleich(x.id, zl.personId));
      let heutig = null, vergleichbar = true;
      try {
        const t = personTag(r, p, zl.datum);
        heutig = t.dienstId || null;
        if (t.abwesenheit || t.quelle === "extern" || t.quelle === "entwurf") vergleichbar = false;
      } catch { vergleichbar = false; }
      const neu = zl.ziel === "-" ? null : zl.ziel;
      let status;
      if (!vergleichbar) status = "nicht_vergleichbar";
      else if (heutig === neu) status = "gleich";
      else if (heutig === null) status = "neu";
      else if (neu === null) status = "entfaellt";
      else status = "geaendert";
      summe[status]++;
      /* Immer gesetzt: an Tagen mit Abwesenheit (oder ohne Planung) gilt in der Engine die Abwesenheit vor der Abweichung; der Test pinnt das. */
      abw[`${p.id}|${zl.datum}`] = zl.ziel;
      diff.push({ zeile: zl.nr, personId: String(p.id), datum: zl.datum, status, heute: vergleichbar ? heutig : null, vorschlag: neu });
    }
    const gedacht = { ...r, abweichungen: abw };
    const schl = (b) => `${b.datum}|${b.art}|${b.ref}`;
    let konflikte = [], alle = [], konflikteStatus = "ok";
    try {
      const ende = addDays(bis, nachlauf(r.einstellungen));
      const alt = new Set(pruefen(r, von, ende).map((b) => b.id));
      alle = pruefen(gedacht, von, ende).filter((b) => KONFLIKT_ARTEN.has(b.art) && !alt.has(b.id))
        .map((b) => ({ art: b.art, datum: b.datum, personId: b.personId !== undefined ? String(b.personId) : null, ref: b.ref || null, schwere: b.schwere }))
        .sort((a, b) => (schl(a) < schl(b) ? -1 : schl(a) > schl(b) ? 1 : 0));
      konflikte = alle.slice(0, ALTPLAN_GRENZEN.bericht);
    } catch { konflikte = []; alle = []; konflikteStatus = "nicht_rechenbar"; }
    return { diff, summe, konflikte, alle, konflikteStatus };
  }));

  bericht.kuerzelUnbekannt = [...unbekannt.values()].slice(0, ALTPLAN_GRENZEN.bericht);
  let zusammenfassung = { verfuegbar: false, text: F7A_TEXT };
  if (!fremdeSitzung(sitzung) && dispatcherBereit(o.dispatcher) && o.maskiertesPaket) {
    const sperrliste = o.sperrliste !== undefined
      ? o.sperrliste
      : (istObj(rohAusBestand) ? sperrlisteBilden(rohAusBestand, { raum: sitzung.bestand }) : null);
    const ki = await geminiF7aZusammenfassung(o.dispatcher, sitzung, von, bis, o.maskiertesPaket, sperrliste);
    if (ki) zusammenfassung = ki;
  }
  return {
    funktion: "F7A", quelle: "berechnet", hinweis: F7A_HINWEIS, zeitraum: { von, bis },
    zusammenfassung,
    zahlen: z,
    einstufung: einstufen(zeilen, brauchbar, ergebnis.diff, ergebnis.alle, ergebnis.konflikteStatus === "ok", zeitAbw, verworfen),
    abwesenheit: z.abwesenheit > 0 ? { hinweis: ABWESENHEIT_HINWEIS, anzahl: z.abwesenheit } : null,
    nichtZugeordnet: bericht,
    unterschied: { summe: ergebnis.summe, zeilen: ergebnis.diff },
    konflikte: ergebnis.konflikte,
    konflikteStatus: ergebnis.konflikteStatus,
  };
}
