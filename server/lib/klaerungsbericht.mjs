/* ==========================================================================
   KLÄRUNGSBERICHT — separater, datensparsamer Bericht für die berechtigte Lohnbuchhaltung (W212, N-05 a) — BIBLIOTHEK, dunkel

   Betreiberentscheidung 06.12.2026, N-05 a: Ungeklärte Fälle in eigener Sache (Korrekturantrag und Selbstauskunft ohne zweite
   entscheidende Person, F12 Variante C, korrektur-klaerungsfrist.mjs) werden vor Monatsabschluss und Lohn gekennzeichnet; zusätzlich
   gibt es einen eigenen Bericht für die berechtigte Lohnbuchhaltung, eindeutig dem Exportstand zugeordnet. Das DATEV-Exportformat
   bleibt unverändert: Der Bericht ist ein eigenes Dokument, kein Teil des Exports.

   Inhalt je Fall: Art (korrektur oder selbstauskunft), Tag, Person (Personalnummer; fehlt sie, die interne Kennung), Stand
   („offen“) und Frist (Monat, bis zu dem der gewöhnliche Weg gilt; abgelaufen ja oder nein). Nicht enthalten: Namen, Adressen,
   Begründungen, Freitexte, beantragte Werte, Gesundheitsangaben. Es zählt der Originalwert; der beantragte Wert ist nicht bestätigt.
   Der Bericht entscheidet nichts: kein Fall wird durch ihn oder durch Zeitablauf genehmigt (GENEHMIGT_DURCH_ZEITABLAUF = false).

   Exportbezug: Monat, `exportstand` („kein“ bei offenem Monat, „abgeschlossen“, „exportiert“ nach bestätigtem Lohnexport),
   Revision, Abdruck (Prüfsumme der Ist-Daten zum Abschluss), `abdruckStimmt` (die heutigen Ist-Daten ergeben noch diesen Abdruck,
   wie exportStandGeprueft in monatsabschluss.mjs; false: der Monat wurde nach dem Abschluss verändert) und Stand des Abschlusses.
   Vollständigkeit: Fälle in eigener Sache erkennt der Bericht nur, wenn der Server sie mit CENTRIC_KORREKTUR_KLAERUNGSFRIST
   gekennzeichnet hat (selbstKlaerung). Ohne `opt.klaerungsfrist` meldet er `vollstaendig: false` mit Grund — nie ein
   ungekennzeichnetes „0 offen“.
   Der `hash` bindet den ganzen Bericht (SHA-256 über die kanonische Form) und lässt sich mit `berichtPasst` prüfen. Er ist eine
   Inhaltsprüfsumme (Änderung und Verwechslung erkennen), kein Herkunftsnachweis: ohne Schlüssel kann ihn jeder neu rechnen, der
   den Bericht kennt (`hashArt`). Ein Endpunkt und die Berechtigung („berechtigte Lohnbuchhaltung“) sind NICHT Teil dieser Bibliothek.
   Rein: keine Ablage, keine Uhr.
   ========================================================================== */
import { createHash } from "node:crypto";
import { ABSCHLUSS_FELD } from "./monatsabschluss-stand.mjs";
import { klaerungsfristStand } from "./korrektur-klaerungsfrist.mjs";
import { istAbdruck } from "./monatsabschluss.mjs";

export const GENEHMIGT_DURCH_ZEITABLAUF = false;
export const KLAERUNGSBERICHT_HINWEIS = "Abgerechnet wird der Originalwert. Die beantragten Werte dieser Fälle sind nicht bestätigt und nicht enthalten; "
  + "der Bericht genehmigt nichts, und auch der Ablauf der Frist genehmigt nichts.";

const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
const TAG = /^\d{4}-\d{2}-\d{2}$/;

function kanonisch(x) {
  if (x === undefined) return "null";
  if (x === null || typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map(kanonisch).join(",")}]`;
  return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${kanonisch(x[k])}`).join(",")}}`;
}
const hashVon = (b) => { const { hash: _h, ...rest } = b; void _h; return createHash("sha256").update(kanonisch(rest)).digest("hex"); };

/** Stimmt der Hash des Berichts mit seinem Inhalt überein? */
export const berichtPasst = (b) => objekt(b) && typeof b.hash === "string" && b.hash === hashVon(b);

/**
 * Der Klärungsbericht eines Monats.
 * @param {any} m Betrieb (Sicht des Servers) @param {any} monat JJJJ-MM
 * @param {{ klaerungsfrist?: boolean }} [opt] klaerungsfrist: Der Server kennzeichnet Fälle in eigener Sache (Schalter an).
 */
export function klaerungsbericht(m, monat, opt = {}) {
  const gueltig = typeof monat === "string" && MONAT.test(monat) && objekt(m);
  const personen = gueltig && Array.isArray(m.personen) ? m.personen : [];
  const person = (id) => {
    const p = personen.find((x) => objekt(x) && String(x.id) === id);
    return p && typeof p.personalnummer === "string" && p.personalnummer.trim() ? { personalnummer: p.personalnummer.trim() } : { personalnummer: null, kennung: id };
  };
  const faelle = [];
  const sammeln = (art, schluessel, antrag) => {
    const [id, tag] = String(schluessel).split("|");
    if (!id || !TAG.test(String(tag)) || String(tag).slice(0, 7) !== monat) return;
    const f = klaerungsfristStand(m, antrag, tag);
    if (!f) return;
    faelle.push({ art, tag, person: person(id), stand: "offen", frist: { bis: f.bis, abgelaufen: f.abgelaufen } });
  };
  if (gueltig) {
    const st = objekt(m.einstempeln) ? m.einstempeln : {};
    for (const k of Object.keys(st)) for (const a of objekt(st[k]) && Array.isArray(st[k].antraege) ? st[k].antraege : []) sammeln("korrektur", k, a);
    const erf = objekt(m.erfassung) ? m.erfassung : {};
    for (const k of Object.keys(erf)) if (objekt(erf[k]) && objekt(erf[k].selbstauskunft)) sammeln("selbstauskunft", k, erf[k].selbstauskunft);
  }
  faelle.sort((a, b) => `${a.tag}|${a.art}|${a.person.personalnummer || a.person.kennung}`.localeCompare(`${b.tag}|${b.art}|${b.person.personalnummer || b.person.kennung}`));
  const a = gueltig && objekt(m[ABSCHLUSS_FELD]) && objekt(m[ABSCHLUSS_FELD][monat]) ? m[ABSCHLUSS_FELD][monat] : null;
  const zu = !!a && a.abgeschlossen === true;
  const exportiert = zu && objekt(a.lohnexport);
  const exportBezug = { monat: gueltig ? monat : null, abgeschlossen: zu, exportstand: exportiert ? "exportiert" : zu ? "abgeschlossen" : "kein",
    revision: zu && Number.isInteger(a.revision) ? a.revision : null,
    abdruck: zu && typeof a.abdruck === "string" ? a.abdruck : null,
    abdruckStimmt: zu && typeof a.abdruck === "string" ? istAbdruck(m, monat) === a.abdruck : null,
    stand: zu && typeof a.stand === "string" ? a.stand : null };
  const vollstaendig = gueltig && opt.klaerungsfrist === true;
  const ohneHash = { gueltig, vollstaendig, unvollstaendigGrund: vollstaendig ? null
    : gueltig ? "Die Klärungsfrist (CENTRIC_KORREKTUR_KLAERUNGSFRIST) ist nicht an: Fälle in eigener Sache sind nicht gekennzeichnet, die Liste kann unvollständig sein."
      : "Monat oder Betrieb ungültig.",
    exportBezug, faelle, summe: { offen: faelle.length, abgelaufen: faelle.filter((f) => f.frist.abgelaufen).length }, hinweis: KLAERUNGSBERICHT_HINWEIS, hashArt: "inhaltspruefsumme" };
  return { ...ohneHash, hash: hashVon(ohneHash) };
}
