/* ==========================================================================
   ARBEITSZEITKONTEN: Verlauf je Person und Übersicht je Monat als Tabelle und Datei (CSV)

   Bisher zeigte das Stundenkonto nur eine Linie (Kontoblatt, Personalakte) und eine Liste der Konten über der Grenze
   (Abrechnungsdaten · Freizeitausgleich). Es gab weder die Monatswerte als lesbare Tabelle noch eine Ausgabe, die ein
   Lohnbüro oder die Person selbst weitergeben kann. Dieses Modul rechnet nichts neu: Soll, Ist und Konto kommen aus
   derselben Engine wie Lohnausgabe und Anzeige (server/lib/engine/plan.mjs über fachlogik.js). Es rundet nur zur Anzeige
   (Soll/Ist auf 0,01 h wie die Engine, Konto auf 0,1 h) und benennt, was nicht auf bestätigtem Ist beruht.

   Rechte: Wer ein Konto sieht, entscheidet allein der Bestand der Rolle (server/lib/rechte.mjs, istVerfuegbar) und
   kontoSichtbar (eigene Person oder account.view.all, ohne fremden Bereich und Springer-Pool). Fehlt ein Wert, bleibt die
   Zelle leer bzw. „–“, nie 0.
   ========================================================================== */
import { kontoVerlauf, kontoZeitraum, sollStunden, istStunden, stundenkonto, kontoSichtbar, betriebMitKonten, aktiveImZeitraum,
  ungepruefteIstZeiten } from "./fachlogik.js";
import { pruefHinweis } from "../istdaten.js";
import { csvText, csvFeld, csvDatei } from "../csvfeld.js";
import { monatText } from "../../server/lib/monatsabschluss.mjs";
import { heute, fDatum } from "./datum.js";
import { dateiTeil } from "./dateiname.js";
import { dim_ } from "../regelwerk.js";
import { n1 } from "../../server/lib/engine/textformat.mjs";
import { kontoGrenzen, kontoUrteil } from "../../server/lib/kontogrenzen.mjs";

/** Endliche Zahl oder null (null und NaN bedeuten: nicht verfügbar, nie 0). */
const fin = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
/** Auf Hundertstel bzw. Zehntel gerundet, nie „−0“. */
export const rund2 = (v) => (Math.round(v * 100) / 100) || 0;
export const rund1 = (v) => (Math.round(v * 10) / 10) || 0;

/** Warnschwelle des Ausgleichs (wie Kontoblatt und ausgleichBedarf); die Grenzen selbst kennt server/lib/kontogrenzen.mjs. */
export const grenzeVon = (m) => kontoGrenzen(m).warn;
/** Warnschwelle und harte Grenze des Betriebs (harte Grenze null: nicht hinterlegt). */
export const grenzenVon = (m) => ({ warn: grenzeVon(m), hart: kontoGrenzen(m).hart });
/** Beschriftung der Grenzen für Kacheln: „Grenze ± 40 h“, mit hinterlegter harter Grenze „… · harte Grenze 60 h“. */
export const grenzenText = (m) => { const g = grenzenVon(m);
  return `Grenze ± ${n1(g.warn)} h${g.hart !== null ? ` · harte Grenze ${n1(g.hart)} h` : ""}`; };

/** Zahl als Text der Datei: deutsches Komma, feste Nachkommastellen, leer wenn nicht verfügbar (nie „-0,0“ / „-0,00“). */
export const dateiZahl = (v, stellen) => {
  if (fin(v) === null) return "";
  const f = 10 ** stellen;
  return ((Math.round(v * f) / f) || 0).toFixed(stellen).replace(".", ",");
};

const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Prüft, ob die monatlichen Ist-Stunden die hinterlegte Monatsstundengrenze (`p.stundenGrenzeMonat`)
 * bei Minijob oder Midijob überschreiten. Für andere Beschäftigungsmodelle oder fehlende/ungültige Grenze: null.
 * @param {any} p Person @param {number|null|undefined} ist Ist-Stunden des Monats
 * @returns {null | { grenze: number, ist: number, ueberschreitung: number }}
 */
export function monatsgrenzeUeberschritten(p, ist) {
  if (!p || (p.beschaeftigungsmodell !== "minijob" && p.beschaeftigungsmodell !== "midijob")) return null;
  const g = typeof p.stundenGrenzeMonat === "number" && Number.isFinite(p.stundenGrenzeMonat) && p.stundenGrenzeMonat > 0
    ? p.stundenGrenzeMonat : null;
  const i = fin(ist);
  if (g === null || i === null || i <= g + 1e-9) return null;
  return { grenze: rund2(g), ist: rund2(i), ueberschreitung: rund2(i - g) };
}

/** Kurze Kennzeichnung dessen, was die Zahlen eines Monats einschränkt (leer, wenn nichts). */
function monatsHinweise(m, p, ym, konto, zeitraum, pruef, ungeprueft, ist = null) {
  const t = [];
  if (p && p.imSchichtdienst === false) t.push("kein Schichtdienst");
  if (zeitraum && typeof zeitraum.kontobeginn === "string" && zeitraum.kontobeginn.startsWith(`${ym}-`) && zeitraum.kontobeginn !== `${ym}-01`) {
    t.push(`Kontobeginn im Monat: ab ${fDatum(zeitraum.kontobeginn)}`);
  }
  if (konto === null) t.push(zeitraum && zeitraum.begonnen === false ? "vor Kontobeginn oder Eintritt, kein Konto" : "Konto nicht verfügbar");
  const laufend = !(zeitraum && zeitraum.abgeschlossen) && ym >= heute().slice(0, 7);
  if (laufend && konto !== null) t.push(zeitraum.zukunft ? "Monat liegt nach heute, Stand von heute" : "laufender Monat, Konto bis heute, Soll und Ist mit Planzeit");
  if (pruef) t.push(`${pruef} ${pruef === 1 ? "Ist-Zeit" : "Ist-Zeiten"} zur Prüfung, bis dahin Planzeit`);
  if (ungeprueft) t.push(`${ungeprueft} ${ungeprueft === 1 ? "Ist-Zeit" : "Ist-Zeiten"} nicht geprüft`);
  const mg = monatsgrenzeUeberschritten(p, ist);
  if (mg) t.push(`Monatsstundengrenze (${n1(mg.grenze)} h) um ${n1(mg.ueberschreitung)} h überschritten`);
  return t.join("; ");
}

/**
 * Verlauf des Stundenkontos einer Person: die letzten `monate` Monate bis einschließlich `bisYm`.
 * Veränderung = Konto minus Konto des Vormonats, nur innerhalb eines Jahres (ein Jahreswechsel bringt Übertrag oder Neustart)
 * und nur, wenn beide Konten vorliegen; sie enthält auch Buchungen von Hand (Korrektur, Auszahlung).
 * @returns {Array<{ym: string, monat: string, soll: number|null, ist: number|null, veraenderung: number|null, konto: number|null, hinweis: string}>}
 */
export function kontoVerlaufZeilen(m, p, bisYm, monate = 12) {
  if (!MONAT.test(String(bisYm)) || !p) return [];
  const n = Math.max(1, Math.min(36, Math.trunc(monate) || 12));
  /* Ein Monat mehr als gezeigt: Er liefert nur die Vergleichsbasis der ersten Zeile. */
  const kv = kontoVerlauf(m, p, bisYm, n + 1);
  return kv.slice(1).map((x, i) => {
    const vor = kv[i];
    const konto = fin(x.kto) === null ? null : rund1(x.kto);
    const vorKonto = fin(vor.kto) === null ? null : rund1(vor.kto);
    const veraenderung = konto !== null && vorKonto !== null && vor.ym.slice(0, 4) === x.ym.slice(0, 4) ? rund1(konto - vorKonto) : null;
    const ph = pruefHinweis(m, x.ym, p.id);
    const ug = ungepruefteIstZeiten(m, x.ym, p.id);
    const ist = fin(x.ist) === null ? null : rund2(x.ist);
    return { ym: x.ym, monat: monatText(x.ym), soll: fin(x.soll) === null ? null : rund2(x.soll), ist,
      veraenderung, konto, hinweis: monatsHinweise(m, p, x.ym, konto, kontoZeitraum(m, p, x.ym), ph ? ph.anzahl : 0, ug ? ug.anzahl : 0, ist) };
  });
}

/** Urteil zur Grenze des Ausgleichs (± Warnschwelle, in beide Richtungen wie im Kontoblatt). `grenze`: die Warnschwelle als Zahl
    (wie bisher) oder { warn, hart } — mit hinterlegter harter Grenze heißt ein Konto darüber „über der harten Grenze“
    (Überschreitung, kein bloßer Hinweis; server/lib/kontogrenzen.mjs). */
export function grenzeUrteil(konto, grenze) {
  const g = grenze && typeof grenze === "object" ? grenze : { warn: grenze, hart: null };
  return kontoUrteil(fin(konto), g).text;
}

/**
 * Übersicht aller Arbeitszeitkonten eines Monats: Personen im Sichtumfang der Rolle (kontoSichtbar), die im Monat
 * beschäftigt sind. Differenz = Ist − Soll des Monats (auf Hundertstel), Konto = Stand wie in Personalakte und Abrechnung.
 * @param {any} sitz Sitzung mit Rolle @param {any} m Betrieb @param {string} ym Monat JJJJ-MM
 */
export function zeitkontenZeilen(sitz, m, ym) {
  if (!MONAT.test(String(ym)) || !sitz || !m) return [];
  const mk = betriebMitKonten(sitz, m);
  const von = `${ym}-01`, bis = `${ym}-${String(dim_(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1)).padStart(2, "0")}`;
  const grenze = grenzenVon(m);
  /* Prüffälle und ungeprüfte Zeiten einmal für den Monat, dann je Person nachgeschlagen. */
  const zaehle = (liste) => { const z = new Map(); for (const f of liste || []) z.set(String(f.personId), (z.get(String(f.personId)) || 0) + 1); return z; };
  const ph = pruefHinweis(mk, ym), ug = ungepruefteIstZeiten(mk, ym);
  const pruef = zaehle(ph && ph.faelle), ungeprueft = zaehle(ug && ug.faelle);
  const personen = aktiveImZeitraum(mk, von, bis).filter((p) => kontoSichtbar(sitz, p))
    .slice().sort((a, b) => `${a.nachname}|${a.vorname}`.localeCompare(`${b.nachname}|${b.vorname}`, "de"));
  return personen.map((p) => {
    const soll = fin(sollStunden(mk, p, ym)), istG = istStunden(mk, p, ym), ist = istG ? fin(istG.gesamt) : null;
    const k = fin(stundenkonto(mk, p, ym));
    const konto = k === null ? null : rund1(k);
    const status = p.imSchichtdienst === false ? "kein Schichtdienst" : grenzeUrteil(konto, grenze);
    return { id: p.id, nachname: p.nachname, vorname: p.vorname, personalnummer: p.personalnummer || "",
      soll: soll === null ? null : rund2(soll), ist: ist === null ? null : rund2(ist),
      differenz: soll !== null && ist !== null ? rund2(ist - soll) : null, konto, status,
      hinweis: monatsHinweise(mk, p, ym, konto, kontoZeitraum(mk, p, ym), pruef.get(String(p.id)) || 0, ungeprueft.get(String(p.id)) || 0, ist) };
  });
}

/** Kennzahlen der Übersicht für die Kacheln. */
export function zeitkontenSumme(zeilen) {
  const mitKonto = zeilen.filter((z) => z.konto !== null);
  return { personen: zeilen.length, ohneKonto: zeilen.length - mitKonto.length,
    /* „ueber“ zählt jedes Konto über der Warnschwelle, auch die über der harten Grenze; „hart“ nennt diese eigens. */
    ueber: zeilen.filter((z) => z.status === "über der Grenze" || z.status === "über der harten Grenze").length,
    hart: zeilen.filter((z) => z.status === "über der harten Grenze").length, unter: zeilen.filter((z) => z.status === "unter der Grenze").length };
}

/* ------------------------------- Dateien (CSV) ------------------------------- */
export const VERLAUF_KOPF = ["Nachname", "Vorname", "Personalnummer", "Monat", "Soll (h)", "Ist (h)", "Veränderung Konto (h)", "Stundenkonto (h)", "Hinweis"];
export const UEBERSICHT_KOPF = ["Nachname", "Vorname", "Personalnummer", "Monat", "Soll (h)", "Ist (h)", "Ist minus Soll (h)", "Stundenkonto (h)",
  "Grenze (± h)", "Stand zur Grenze", "Hinweis"];

/** Verlauf einer Person als Dateiinhalt (BOM, CRLF, Semikolon). Texte gegen Formel-Injection, Zahlen mit Komma. */
export function kontoVerlaufCSV(p, zeilen) {
  const kopf = VERLAUF_KOPF.map(csvText).join(";");
  return csvDatei([kopf, ...zeilen.map((z) => [csvText(p.nachname), csvText(p.vorname), csvText(p.personalnummer || ""), csvText(z.ym),
    csvFeld(dateiZahl(z.soll, 2)), csvFeld(dateiZahl(z.ist, 2)), csvFeld(dateiZahl(z.veraenderung, 1)), csvFeld(dateiZahl(z.konto, 1)),
    csvText(z.hinweis)].join(";"))]);
}

/** Übersicht eines Monats als Dateiinhalt. */
export function zeitkontenCSV(zeilen, ym, grenze) {
  const kopf = UEBERSICHT_KOPF.map(csvText).join(";");
  return csvDatei([kopf, ...zeilen.map((z) => [csvText(z.nachname), csvText(z.vorname), csvText(z.personalnummer), csvText(ym),
    csvFeld(dateiZahl(z.soll, 2)), csvFeld(dateiZahl(z.ist, 2)), csvFeld(dateiZahl(z.differenz, 2)), csvFeld(dateiZahl(z.konto, 1)),
    csvFeld(dateiZahl(grenze, 1)), csvText(z.status), csvText(z.hinweis)].join(";"))]);
}

/** Dateinamen: ohne Personendaten außer dem Namen der Person im Verlauf, Umlaute bleiben (dateiTeil). */
export const verlaufDateiname = (p, ym) => `stundenkonto_${dateiTeil(p.nachname)}_${dateiTeil(p.vorname)}_bis_${ym}.csv`;
export const uebersichtDateiname = (ym) => `zeitkonten_${ym}.csv`;
