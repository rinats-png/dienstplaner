/* ==========================================================================
   ZEITNACHWEIS: die Ist-Zeiten einer Person im Monat, Tag für Tag, als Tabelle und Datei (CSV)

   Bisher sah eine beschäftigte Person ihre Zeiten nur als Summe (Kennzahl „Stunden im Monat“) und als Liste der noch zu
   bestätigenden Tage; welche Zeit am einzelnen Tag zählt, stand nirgends. Die Leitung hatte dafür nur das Blatt zum
   Gegenlesen der Lohnausgabe. Dieses Modul rechnet nichts neu: Tag für Tag kommt dasselbe wie in der Monatssumme aus
   server/lib/engine/plan.mjs (istTag, gewertet, Gutschrift bezahlter Abwesenheit) — hier wird nur aufgelistet, benannt, was
   nicht auf bestätigter Zeit beruht, und auf Mehrarbeit (mehr als zehn Stunden am Tag, § 3 ArbZG) und unterschrittene
   Ruhezeit (§ 5 ArbZG, nur Hinweis, aus den erfassten Zeiten wie die Korrekturliste der Leitung) hingewiesen.

   Rechte: Wer die Zeiten einer Person sieht, entscheidet allein der Bestand der Rolle (server/lib/rechte.mjs, istVerfuegbar)
   und kontoSichtbar (eigene Person oder account.view.all, ohne fremden Bereich und Springer-Pool). Fehlt ein Wert, bleibt die
   Zelle leer bzw. „–“, nie 0. Nichts wird gebucht, bestätigt oder gesperrt.
   ========================================================================== */
import { istTag, istStunden, sollStunden, stundenkonto, kontoSichtbar, abwArt } from "./fachlogik.js";
import { entgeltStatus } from "../../server/lib/engine/abwesenheitsarten.mjs";
import { gutschriftStunden } from "../../server/lib/engine/plan.mjs";
import { gewertet } from "../../server/lib/lohnrechnung.mjs";
import { imDienst } from "../../server/lib/fachpruefung.mjs";
import { ruheHinweiseIst } from "./ruhe-ist.js";
import { csvText, csvFeld, csvDatei } from "../csvfeld.js";
import { monatText } from "../../server/lib/monatsabschluss.mjs";
import { dateiTeil } from "./dateiname.js";
import { dateiZahl, rund2, rund1 } from "./zeitkonten.js";
import { DOW } from "../../server/lib/engine/textformat.mjs";
import { dim_, dow, pad } from "../regelwerk.js";

const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
const TAG_ISO = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const ZEIT_HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const fin = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const zahlWert = (v) => ((typeof v === "number" || (typeof v === "string" && v.trim() !== "")) && Number.isFinite(Number(v)) ? Number(v) : null);

function sondereinsatzDauer(s, pauseWert) {
  if (!s || typeof s.start !== "string" || typeof s.ende !== "string") return null;
  if (!ZEIT_HHMM.test(s.start) || !ZEIT_HHMM.test(s.ende)) return null;
  const a = Number(s.start.slice(0, 2)) * 60 + Number(s.start.slice(3));
  let b = Number(s.ende.slice(0, 2)) * 60 + Number(s.ende.slice(3));
  if (b <= a) b += 1440;
  const p = pauseWert !== null && pauseWert >= 0 ? pauseWert : 0;
  return rund2(Math.max(0, b - a - p) / 60);
}

/** Sondereinsätze einer Person im Monat, streng getrennt vom Regelarbeitszeitkonto (`zaehlt: null`). */
export function zeitnachweisSondereinsaetze(m, p, ym) {
  if (!MONAT.test(String(ym)) || !p || !m || !Array.isArray(m.sondereinsaetze)) return [];
  const n = dim_(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1);
  const von = `${ym}-01`;
  const bis = `${ym}-${pad(n)}`;
  const pid = String(p.id);
  return m.sondereinsaetze
    .filter((s) => s && typeof s.datum === "string" && TAG_ISO.test(s.datum) && s.datum >= von && s.datum <= bis
      && Array.isArray(s.zugeteilt) && s.zugeteilt.some((x) => String(x) === pid))
    .sort((a, b) => a.datum.localeCompare(b.datum)
      || String(a.start || "").localeCompare(String(b.start || ""))
      || String(a.id || "").localeCompare(String(b.id || "")))
    .map((s) => {
      const tag = `${DOW[dow(s.datum)]} ${s.datum.slice(8, 10)}.${ym.slice(5)}.`;
      const pauseRoh = zahlWert(s.pause);
      const pause = pauseRoh !== null && pauseRoh >= 0 ? pauseRoh : null;
      const dauer = sondereinsatzDauer(s, pause);
      const lang = dauer !== null && dauer > TAGES_GRENZE_STUNDEN;
      const details = ["Getrennt ausgewiesen (nicht im Regelarbeitszeitkonto)"];
      if (s.kostenstelle) details.push(`Kostenstelle ${s.kostenstelle}`);
      if (s.auftraggeber) details.push(String(s.auftraggeber));
      if (lang) details.push(`Mehr als ${TAGES_GRENZE_STUNDEN} Stunden an einem Tag (§ 3 ArbZG).`);
      return {
        id: s.id || null,
        datum: s.datum,
        tag,
        art: "sondereinsatz",
        bezeichnung: s.bezeichnung || "Sondereinsatz",
        zeit: zeitText(s.start, s.ende, null),
        pause,
        dauer,
        zaehlt: null,
        kostenstelle: s.kostenstelle || "",
        auftraggeber: s.auftraggeber || "",
        status: "getrennt (Sondereinsatz)",
        hinweis: details.join(" · "),
        lang,
      };
    });
}

/** Tagesdauer, ab der auf die Höchstarbeitszeit hingewiesen wird (§ 3 ArbZG: acht, höchstens zehn Stunden werktäglich). */
export const TAGES_GRENZE_STUNDEN = 10;

const zeitText = (start, ende, z) => (start && ende ? `${start}–${ende}${z && z.start && z.ende ? ` und ${z.start}–${z.ende}` : ""}` : "");

/**
 * Die Tage des Monats mit Dienst, Abwesenheit oder getrenntem Sondereinsatz einer Person.
 * @returns {{ zeilen: Array<{id?: string|null, datum: string, tag: string, art: "dienst"|"abwesenheit"|"sondereinsatz", bezeichnung: string, zeit: string, pause: number|null,
 *   dauer: number|null, zaehlt: number|null, status: string, hinweis: string, lang: boolean}>,
 *   ruhe: Array<{tag: string, vorTag: string, stunden: number, vorlaeufig: boolean}>,
 *   sondereinsaetze?: Array<any> }}
 */
export function zeitnachweisZeilen(m, p, ym) {
  if (!MONAT.test(String(ym)) || !p || !m) return { zeilen: [], ruhe: [] };
  const n = dim_(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1);
  const zeilen = [];
  for (let i = 1; i <= n; i++) {
    const d = `${ym}-${pad(i)}`;
    if (!imDienst(p, d)) continue;
    const t = istTag(m, p, d);
    const tag = `${DOW[dow(d)]} ${pad(i)}.${ym.slice(5)}.`;
    if (t.abwesenheit) {
      const art = abwArt(t.abwesenheit.art), es = entgeltStatus(art);
      const h = es === "bezahlt" ? gutschriftStunden(t) : 0;
      zeilen.push({ datum: d, tag, art: "abwesenheit", bezeichnung: art.label, zeit: "", pause: null, dauer: null,
        zaehlt: es === "bezahlt" && h > 0 ? rund2(h) : null,
        status: es === "bezahlt" ? (h > 0 ? "Gutschrift" : "bezahlt, ohne Gutschrift") : es === "unbezahlt" ? "unbezahlt" : "Entgelt ungeklärt",
        hinweis: es === "ungeklaert" ? "Das Stundenkonto schreibt für diesen Tag nichts gut, bis die Art geklärt ist." : "", lang: false });
      continue;
    }
    const da = t.da;
    if (!da || !t.idn) continue;
    const idn = t.idn;
    if (idn.nichtVerfuegbar) {
      zeilen.push({ datum: d, tag, art: "dienst", bezeichnung: da.name || da.id, zeit: "", pause: null, dauer: null, zaehlt: null,
        status: "nicht verfügbar", hinweis: "Die Ist-Zeit dieses Tages ist für deine Rolle nicht einsehbar.", lang: false });
      continue;
    }
    const e = m.erfassung ? m.erfassung[`${p.id}|${d}`] : null;
    const st = m.einstempeln ? m.einstempeln[`${p.id}|${d}`] : null;
    const bestaetigt = !!idn.erfasst;
    const start = bestaetigt && e ? (e.start || da.start) : da.start;
    const ende = bestaetigt && e ? (e.ende || da.ende) : da.ende;
    const zweiter = bestaetigt && e && e.zweiterAbschnitt ? e.zweiterAbschnitt : (!(bestaetigt && e && (e.start || e.ende)) ? da.zweiterAbschnitt : null);
    const pauseWert = bestaetigt && e && zahlWert(e.pause) !== null ? zahlWert(e.pause) : da.pause;
    const hinweise = [];
    let status;
    if (idn.zurPruefung) {
      status = "zur Prüfung";
      hinweise.push(idn.pauseUeberAnwesenheit ? "Die Pause ist so lang wie die Anwesenheit; die Leitung prüft."
        : "Die Leitung prüft die gestempelte Zeit; bis dahin zählt die Planzeit.");
    } else if (bestaetigt) status = "bestätigt";
    else {
      status = "geplant, nicht bestätigt";
      if (st && st.start) hinweise.push(st.ende ? `Gestempelt ${st.start}–${st.ende}, noch nicht bestätigt.` : `Gestempelt ab ${st.start}, noch kein Ende.`);
    }
    if (da.ungeplant) hinweise.push("Ungeplanter Dienst.");
    const dauer = fin(idn.std);
    const lang = dauer !== null && dauer > TAGES_GRENZE_STUNDEN;
    if (lang) hinweise.push(`Mehr als ${TAGES_GRENZE_STUNDEN} Stunden an einem Tag (§ 3 ArbZG).`);
    zeilen.push({ datum: d, tag, art: "dienst", bezeichnung: da.name || da.id, zeit: zeitText(start, ende, zweiter),
      pause: zahlWert(pauseWert), dauer: dauer === null ? null : rund2(dauer),
      zaehlt: dauer === null ? null : rund2(gewertet(da, dauer)), status, hinweis: hinweise.join(" "), lang });
  }
  const seZeilen = zeitnachweisSondereinsaetze(m, p, ym);
  if (seZeilen.length) {
    zeilen.push(...seZeilen);
    zeilen.sort((a, b) => a.datum.localeCompare(b.datum) || (a.art === "sondereinsatz" ? 1 : 0) - (b.art === "sondereinsatz" ? 1 : 0));
  }
  const ruhe = ruheHinweiseIst(m, ym).filter((r) => String(r.personId) === String(p.id))
    .map((r) => ({ tag: r.tag, vorTag: r.vorTag, stunden: rund1(r.stunden), vorlaeufig: r.vorlaeufig })).sort((a, b) => a.tag.localeCompare(b.tag));
  return seZeilen.length ? { zeilen, ruhe, sondereinsaetze: seZeilen } : { zeilen, ruhe };
}

/** Summen des Monats aus der Engine (dieselben Zahlen wie Kennzahl und Lohnausgabe); null = nicht verfügbar. */
export function zeitnachweisSumme(m, p, ym) {
  if (!MONAT.test(String(ym)) || !p || !m) return { soll: null, ist: null, differenz: null, konto: null };
  const soll = fin(sollStunden(m, p, ym)), istG = istStunden(m, p, ym), ist = istG ? fin(istG.gesamt) : null, k = fin(stundenkonto(m, p, ym));
  return { soll: soll === null ? null : rund2(soll), ist: ist === null ? null : rund2(ist),
    differenz: soll !== null && ist !== null ? rund2(ist - soll) : null, konto: k === null ? null : rund1(k) };
}

/** Darf die Sitzung den Zeitnachweis dieser Person sehen und ausgeben? Eigene Person oder Konten im Sichtumfang der Rolle. */
export const zeitnachweisSichtbar = (sitz, p) => !!sitz && !!sitz.person && !!p && kontoSichtbar(sitz, p);

/* ------------------------------- Datei (CSV) ------------------------------- */
export const NACHWEIS_KOPF = ["Nachname", "Vorname", "Personalnummer", "Datum", "Wochentag", "Art", "Bezeichnung", "Zeit", "Pause (min)", "Dauer (h)",
  "Zählt (h)", "Status", "Hinweis"];

/** Zeitnachweis eines Monats als Dateiinhalt (BOM, CRLF, Semikolon, Dezimalkomma; Freitext gegen Formel-Injection). */
export function zeitnachweisCSV(p, zeilen, extraSondereinsaetze = []) {
  const kopf = NACHWEIS_KOPF.map(csvText).join(";");
  const alle = Array.isArray(extraSondereinsaetze) && extraSondereinsaetze.length
    ? [...zeilen, ...extraSondereinsaetze]
    : zeilen;
  return csvDatei([kopf, ...alle.map((z) => [csvText(p.nachname), csvText(p.vorname), csvText(p.personalnummer || ""), csvText(z.datum), csvText(z.tag.split(" ")[0]),
    csvText(z.art === "dienst" ? "Dienst" : z.art === "sondereinsatz" ? "Sondereinsatz" : "Abwesenheit"), csvText(z.bezeichnung), csvText(z.zeit),
    csvFeld(z.pause === null ? "" : String(z.pause)), csvFeld(dateiZahl(z.dauer, 2)), csvFeld(dateiZahl(z.zaehlt, 2)), csvText(z.status), csvText(z.hinweis)].join(";"))]);
}

/** Dateiname mit dem Namen der Person und dem Monat; Umlaute bleiben, Pfadzeichen nicht. */
export const nachweisDateiname = (p, ym) => `zeitnachweis_${dateiTeil(p.nachname)}_${dateiTeil(p.vorname)}_${ym}.csv`;
export const nachweisMonatText = (ym) => monatText(ym);
