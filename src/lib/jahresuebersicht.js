/* ==========================================================================
   JAHRESÜBERSICHT URLAUB UND ZEITKONTO: eine Zeile je Person und Jahr, als Tabelle und Datei (CSV)

   Die Jahresansicht zeigt zwölf Monate je Person als Karten und Säulen; Urlaub, Soll, Ist und Stundenkonto des Jahres standen
   nur verstreut (Personalliste: Resturlaub, Personalakte: Konto, Urlaubsgespräch: Notizen). Dieses Modul rechnet nichts neu:
   Anspruch, genommen und Rest kommen aus urlaubskonto (Fristenführung, Übertrag, halbe Tage, Austritt), Soll, Ist und Konto aus
   derselben Engine wie Lohnausgabe und Zeitkonten (server/lib/engine/plan.mjs). Es rundet nur zur Anzeige (Soll/Ist auf 0,01 h,
   Konto auf 0,1 h) und benennt, was die Zahlen einschränkt.

   Rechte: Aufgeführt sind nur Personen, deren Konten die Rolle sehen darf (kontoSichtbar: eigene Person oder account.view.all,
   ohne fremden Bereich und Springer-Pool); alles Weitere entscheidet der Bestand der Rolle (server/lib/rechte.mjs, sicht.mjs).
   Fehlt ein Wert, bleibt die Zelle leer bzw. „–“, nie 0. Nichts wird gebucht oder verändert.
   ========================================================================== */
import { aktiveImZeitraum, istStunden, sollStunden, stundenkonto, urlaubskonto, kontoSichtbar, abwMonateFuer } from "./fachlogik.js";
import { einheitenImZeitraum } from "../../server/lib/fachpruefung.mjs";
import { n1 } from "../../server/lib/engine/textformat.mjs";
import { csvText, csvFeld, csvDatei } from "../csvfeld.js";
import { dateiZahl, rund1, rund2, grenzeUrteil, grenzeVon, grenzenVon, monatsgrenzeUeberschritten } from "./zeitkonten.js";
import { heute } from "./datum.js";
import { dateiTeil } from "./dateiname.js";
import { pad } from "../regelwerk.js";

const fin = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const JAHR = /^\d{4}$/;

/** Tage (auch halbe) als Text: ganze ohne Nachkommastelle, sonst bis zu zwei, mit Dezimalkomma; leer, wenn nicht verfügbar. */
export const dateiTage = (v) => (fin(v) === null ? "" : String(Math.round(v * 100) / 100).replace(".", ","));

/** Die Personen einer Einheit, die im Jahr an irgendeinem Tag beschäftigt waren (wie Jahresansicht), nach Namen sortiert. */
export function jahresPersonen(m, jahr, einheitId) {
  if (!m || !JAHR.test(String(jahr))) return [];
  return aktiveImZeitraum(m, `${jahr}-01-01`, `${jahr}-12-31`)
    .filter((p) => einheitenImZeitraum(p, `${jahr}-01-01`, `${jahr}-12-31`).includes(einheitId))
    .slice().sort((a, b) => `${a.nachname}|${a.vorname}`.localeCompare(`${b.nachname}|${b.vorname}`, "de"));
}

/** Darf diese Sitzung die Einheit in der Jahresübersicht wählen? Wie die Jahresansicht: Geltungsbereich des Servers, sonst eigener Bereich. */
export function einheitErlaubt(sitz, m, einheitId) {
  if (!sitz || !sitz.person || !m || !(m.einheiten || []).some((e) => e.id === einheitId)) return false;
  const geltung = m.sichtGeltung && typeof m.sichtGeltung === "object" ? m.sichtGeltung : null;
  if (geltung) return geltung.einheit === "ALLE" || geltung.einheit === einheitId;
  return true;   // ohne Geltungsangabe entscheidet der Bestand der Rolle (andere Bereiche sind gekürzt, kontoSichtbar blendet sie aus)
}

/**
 * Jahreszeilen der Personen einer Einheit im Sichtumfang der Rolle.
 * @param {any} sitz Sitzung mit Rolle @param {any} m Betrieb @param {number|string} jahr @param {string} einheitId
 * @returns {Array<{id: string, nachname: string, vorname: string, personalnummer: string, anspruch: number|null, genommen: number|null, rest: number|null,
 *   soll: number|null, ist: number|null, differenz: number|null, konto: number|null, status: string, hinweis: string}>}
 */
export function jahresuebersichtZeilen(sitz, m, jahr, einheitId) {
  if (!sitz || !sitz.person || !m || !JAHR.test(String(jahr)) || !einheitErlaubt(sitz, m, einheitId)) return [];
  const j = Number(jahr), grenze = grenzenVon(m), monate = Array.from({ length: 12 }, (_, i) => `${j}-${pad(i + 1)}`);
  const hy = heute().slice(0, 7);
  const kontoOpt = { abwMonate: abwMonateFuer(m) };
  return jahresPersonen(m, j, einheitId).filter((p) => kontoSichtbar(sitz, p)).map((p) => {
    const u = urlaubskonto(m, p, j);
    const hinweise = [];
    let anspruch = null, genommen = null, rest = null;
    if (u && u.beiLeitung) hinweise.push(u.vermerk || "Urlaub bei der Leitung geführt");
    else if (u && fin(u.anspruch) !== null) {
      anspruch = u.anspruch; genommen = fin(u.genommen); rest = fin(u.rest);
      if (u.pruefen && u.pruefen.length) hinweise.push(`Urlaub zur Prüfung: ${u.pruefen.join("; ")}`);
      if (u.verteilungOffen) hinweise.push(`${u.verteilungOffen} Abwesenheitstag(e) ohne Arbeitszeitverteilung`);
    }
    const sollJe = monate.map((ym) => fin(sollStunden(m, p, ym)));
    const istJe = monate.map((ym) => { const i = istStunden(m, p, ym); return i ? fin(i.gesamt) : null; });
    const soll = sollJe.some((x) => x === null) ? null : rund2(sollJe.reduce((a, x) => a + x, 0));
    const ist = istJe.some((x) => x === null) ? null : rund2(istJe.reduce((a, x) => a + x, 0));
    const k = fin(stundenkonto(m, p, `${j}-12`, kontoOpt));
    const konto = k === null ? null : rund1(k);
    if (soll === null || ist === null) hinweise.push("Soll oder Ist nicht in allen Monaten verfügbar");
    if (konto === null) hinweise.push("kein Stundenkonto (vor Kontobeginn oder nicht verfügbar)");
    if (j === Number(hy.slice(0, 4))) hinweise.push("Jahr läuft: Ist enthält geplante Stunden, Konto bis heute");
    else if (j > Number(hy.slice(0, 4))) hinweise.push("Jahr liegt in der Zukunft: nur Planzeit");
    const ueberMonate = istJe.filter((x) => monatsgrenzeUeberschritten(p, x)).length;
    if (ueberMonate > 0) hinweise.push(`Monatsstundengrenze (${n1(p.stundenGrenzeMonat)} h) in ${ueberMonate} ${ueberMonate === 1 ? "Monat" : "Monaten"} überschritten`);
    return { id: p.id, nachname: p.nachname, vorname: p.vorname, personalnummer: p.personalnummer || "", anspruch, genommen, rest, soll, ist,
      differenz: soll !== null && ist !== null ? rund2(ist - soll) : null, konto, status: grenzeUrteil(konto, grenze), hinweis: hinweise.join("; ") };
  });
}

/** Kennzahlen für die Kacheln. */
export function jahresuebersichtSumme(zeilen) {
  const rest = zeilen.filter((z) => z.rest !== null);
  return { personen: zeilen.length, restTage: rest.length ? rund2(rest.reduce((a, z) => a + z.rest, 0)) : null,
    ueber: zeilen.filter((z) => z.status === "über der Grenze" || z.status === "über der harten Grenze").length,
    hart: zeilen.filter((z) => z.status === "über der harten Grenze").length, unter: zeilen.filter((z) => z.status === "unter der Grenze").length };
}

/* ------------------------------- Datei (CSV) ------------------------------- */
export const JAHR_KOPF = ["Nachname", "Vorname", "Personalnummer", "Jahr", "Urlaubsanspruch mit Übertrag (Tage)", "Urlaub genommen (Tage)", "Resturlaub (Tage)",
  "Soll (h)", "Ist (h)", "Ist minus Soll (h)", "Stundenkonto Jahresende (h)", "Grenze (± h)", "Stand zur Grenze", "Hinweis"];

/** Jahresübersicht als Dateiinhalt (BOM, CRLF, Semikolon, Dezimalkomma; Freitext gegen Formel-Injection). */
export function jahresuebersichtCSV(zeilen, jahr, grenze) {
  const kopf = JAHR_KOPF.map(csvText).join(";");
  return csvDatei([kopf, ...zeilen.map((z) => [csvText(z.nachname), csvText(z.vorname), csvText(z.personalnummer), csvText(String(jahr)),
    csvFeld(dateiTage(z.anspruch)), csvFeld(dateiTage(z.genommen)), csvFeld(dateiTage(z.rest)),
    csvFeld(dateiZahl(z.soll, 2)), csvFeld(dateiZahl(z.ist, 2)), csvFeld(dateiZahl(z.differenz, 2)), csvFeld(dateiZahl(z.konto, 1)),
    csvFeld(dateiZahl(grenze, 1)), csvText(z.status), csvText(z.hinweis)].join(";"))]);
}

export const jahresDateiname = (jahr, einheitName) => `urlaub_zeitkonto_${jahr}${einheitName ? `_${dateiTeil(einheitName)}` : ""}.csv`;

/**
 * Die Ausgabe der Jahresübersicht einer Einheit: erneute Prüfung von Einheit und Sichtumfang, dann Dateiname und Inhalt — oder der
 * Grund, warum keine Datei entsteht. Die Oberfläche zeigt die Meldung an Ort und Stelle (die Jahresansicht hat keinen Aktionsweg).
 * @returns {{ok: true, name: string, inhalt: string, meldung: string} | {ok: false, meldung: string}}
 */
export function jahresuebersichtAusgabe(sitz, m, jahr, einheitId) {
  if (!m || !einheitErlaubt(sitz, m, einheitId)) return { ok: false, meldung: "Diese Einheit ist für dich nicht einsehbar. Es wurde keine Datei erstellt." };
  const zeilen = jahresuebersichtZeilen(sitz, m, jahr, einheitId);
  if (!zeilen.length) return { ok: false, meldung: "Für dieses Jahr gibt es keine Konten, die du sehen darfst. Es wurde keine Datei erstellt." };
  const e = m.einheiten.find((x) => x.id === einheitId);
  return { ok: true, name: jahresDateiname(jahr, e && e.name), inhalt: jahresuebersichtCSV(zeilen, jahr, grenzeVon(m)),
    meldung: `Urlaub und Zeitkonto ${jahr}: ${zeilen.length} ${zeilen.length === 1 ? "Person" : "Personen"} als Datei ausgegeben.` };
}
