/* F23 (a), W183: kontrollierter Löschweg für Standort-Ergebnisse an Stempeln (nur mit CENTRIC_LOESCHWEG_KONTROLLIERT, vom
   Aufrufer gelesen). Eigenes Modul, damit aufbewahrung.mjs nicht von monatsabschluss.mjs abhängt (Importzyklus
   aufbewahrung → monatsabschluss → stempelintegritaet → aufbewahrung, pruefungen/importzyklen.test.js Z2): Dieses Modul
   hängt von beiden ab, keines von ihm. Rechnung unverändert aus W183. */
import { raeumen as raeumenOhne, vorschau, stichtage, ohneStandort, hatStandort, tagVon, aufbewahrungSperrenCodes } from "./aufbewahrung.mjs";
import { istAbdruck, istDesMonats, abgeschlosseneMonate, korrekturOffen, sha256Hex, ABSCHLUSS_VERLAUF_MAX } from "./monatsabschluss.mjs";

const KEINE_SPERRE = new Set();
const istObjekt = (/** @type {any} */ x) => !!x && typeof x === "object" && !Array.isArray(x);

/**
 * Führt den Löschlauf aus (aufbewahrung.mjs, `raeumen`), mit `standortKontrolliert` samt eigenem Standort-Schritt.
 *
 * @param {any} m
 * @param {string} heuteIso
 * @param {{ module?: readonly any[], regeln?: { moduldaten?: any, modulprotokoll?: any, lohnunterlagen?: any }, gesperrt?: Set<string>,
 *   sperrVermerk?: boolean, standortKontrolliert?: boolean }} [o]  standortKontrolliert: F23 (a), nur mit
 *   CENTRIC_LOESCHWEG_KONTROLLIERT (vom Aufrufer gelesen) — Standort-Ergebnisse über `standortLoeschen` (Prüfvermerk,
 *   Prüfsumme abgeschlossener Monate neu gebunden). Ohne: bytegleich wie bisher.
 * @returns {{mandant: object, bericht: any}}
 */
export function raeumen(m, heuteIso, o = {}) {
  const halteCodes = aufbewahrungSperrenCodes(m, heuteIso);
  const gesperrt = halteCodes.size ? new Set([...(o.gesperrt || KEINE_SPERRE), ...halteCodes]) : (o.gesperrt || KEINE_SPERRE);
  const { standortKontrolliert, ...ohne } = o;
  if (standortKontrolliert !== true || gesperrt.has("standort") || gesperrt.has("grund")) return raeumenOhne(m, heuteIso, ohne);
  /* F23 (a), W183: erst alles Übrige wie bisher, Standort dabei zurückgehalten; dann der eigene Schritt. Dieselbe Rechnung
     im Löschlauf der Leitung (Kette mit gesperrtem Standort, danach standortLoeschen in daten.mjs), im Datenschutzlauf und
     beim Nachspielen nach einer Wiederherstellung (loeschbuch.mjs). */
  const stichtag = stichtage(m, heuteIso).standort;
  const kern = raeumenOhne(m, heuteIso, { ...ohne, gesperrt: new Set([...gesperrt, "standort"]), vermerkAus: gesperrt });
  const s = standortLoeschen(kern.mandant, heuteIso, stichtag);
  const plan = vorschau(m, heuteIso, { module: o.module, regeln: o.regeln, gesperrt });
  return { mandant: s.mandant, bericht: { ...plan, standort: s.anzahl, gesamt: plan.gesamt - plan.standort + s.anzahl,
    ...(s.zurueck ? { standortZurueckgehalten: s.zurueck } : {}), ausgefuehrt: true } };
}

/** F23 (a): Prüfvermerk am Stempel — nur der Tag der Löschung, kein Wert. Setzt nur der Server (stempelintegritaet.mjs). */
export const STANDORT_GELOESCHT = "standortGeloescht";
/** F23 (a): Löschregel der Standort-Ergebnisse (loeschregeln.mjs). */
export const STANDORT_REGEL = "AUFB-GRUND-01";
/** Ergebnisprüfwert eines Monats: Ist-Daten ohne Standortfelder und ohne Prüfvermerk (32 Hex-Zeichen).
 * @param {any} m @param {string} monat */
export function standortErgebnis(m, monat) {
  const ist = istDesMonats(m, monat);
  const s = Object.fromEntries(Object.entries(ist.einstempeln || {}).map(([k, v]) => {
    if (!v || typeof v !== "object" || Array.isArray(v)) return [k, v];
    const { [STANDORT_GELOESCHT]: _weg, ...rest } = ohneStandort(v); void _weg;
    return [k, rest];
  }));
  return sha256Hex(JSON.stringify({ ...ist, einstempeln: s })).slice(0, 32);
}

/**
 * F23 (a), W183: Standort-Ergebnisse an Stempeln vor `stichtag` entfernen — rein, deterministisch (Nachspielen).
 * Zeiten, Kennzeichen, Korrekturen, Ist-Zeiten, eingefrorenes Ist bleiben. Am Stempel steht danach nur
 * `standortGeloescht: heute`. In einem abgeschlossenen Monat wird die Prüfsumme nachvollziehbar neu gebunden: Eintrag
 * `abdruck` (und eine passende `exportFreigabe.abdruck`) auf die neue Prüfsumme, dazu ein Verlaufsereignis `loeschung`
 * mit Regel, Kategorie, Anzahl, neuer Prüfsumme und Ergebnisprüfwert — keine Werte, kein Ort, kein Hash davon.
 * Fail-closed je Monat (Standort bleibt, gezählt in `zurueck`): laufende Korrektur, Prüfsumme schon vorher abweichend,
 * Verlauf voll, Ergebnisprüfwert verschieden.
 * @param {any} m @param {string} heuteIso @param {string} stichtag
 * @returns {{ mandant: any, anzahl: number, zurueck: number }}
 */
export function standortLoeschen(m, heuteIso, stichtag) {
  const st = m && istObjekt(m.einstempeln) ? m.einstempeln : null;
  if (!st || !stichtag) return { mandant: m, anzahl: 0, zurueck: 0 };
  /** @type {Map<string, string[]>} */
  const jeMonat = new Map();
  for (const [k, v] of Object.entries(st)) {
    const tag = tagVon(k);
    if (!tag || tag >= stichtag || !hatStandort(v)) continue;
    const mon = tag.slice(0, 7);
    jeMonat.set(mon, [...(jeMonat.get(mon) || []), k]);
  }
  if (!jeMonat.size) return { mandant: m, anzahl: 0, zurueck: 0 };
  const abg = new Set(abgeschlosseneMonate(m));
  const ma = istObjekt(m.monatsabschluss) ? m.monatsabschluss : {};
  let anzahl = 0, zurueck = 0;
  const einstempeln = { ...st };
  const abschluss = { ...ma };
  for (const [mon, ks] of [...jeMonat].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (korrekturOffen(m, mon)) { zurueck += ks.length; continue; }
    const neuS = { ...einstempeln };
    for (const k of ks) neuS[k] = { ...ohneStandort(st[k]), [STANDORT_GELOESCHT]: heuteIso };
    if (abg.has(mon)) {
      const e = ma[mon];
      const verlauf = Array.isArray(e.verlauf) ? e.verlauf : [];
      const vorher = { ...m, einstempeln };
      if (istAbdruck(vorher, mon) !== e.abdruck || verlauf.length >= ABSCHLUSS_VERLAUF_MAX - 1) { zurueck += ks.length; continue; }
      const nachher = { ...m, einstempeln: neuS };
      const ergebnis = standortErgebnis(vorher, mon);
      if (standortErgebnis(nachher, mon) !== ergebnis) { zurueck += ks.length; continue; }
      const abdruck = istAbdruck(nachher, mon);
      const ereignis = { id: `loeschung-standort-${heuteIso}-${verlauf.length}`, art: "loeschung", am: `${heuteIso}T00:00:00.000Z`,
        wer: { personId: null, name: "Löschweg (Server)", rolle: "system" }, regelId: STANDORT_REGEL, kategorie: "standort",
        anzahl: ks.length, abdruck, ergebnis,
        grund: `${ks.length} ${ks.length === 1 ? "Stempel" : "Stempeln"}: Standort-Ergebnisse gelöscht (${STANDORT_REGEL}); Prüfsumme neu gebunden, Ergebnis unverändert.` };
      const fg = istObjekt(e.exportFreigabe) && e.exportFreigabe.abdruck === e.abdruck ? { exportFreigabe: { ...e.exportFreigabe, abdruck } } : {};
      abschluss[mon] = { ...e, abdruck, ...fg, verlauf: [...verlauf, ereignis] };
    }
    Object.assign(einstempeln, neuS);
    anzahl += ks.length;
  }
  if (!anzahl) return { mandant: m, anzahl, zurueck };
  return { mandant: { ...m, einstempeln, ...(istObjekt(m.monatsabschluss) ? { monatsabschluss: abschluss } : {}) }, anzahl, zurueck };
}
