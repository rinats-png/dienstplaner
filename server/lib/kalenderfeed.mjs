import { dienstAm, imDienst } from "./fachpruefung.mjs";
import { dauer, zweiterAbschnittLage } from "./schutzpruefung.mjs";
import { tagePlus } from "./zeiterfassung.mjs";
import { istEntwurfstag, entwurfVerbergenFuer } from "./planfreigabe.mjs";

/* ==========================================================================
   DIE TERMINE EINES KALENDER-FEEDS, LIVE AUS DEM BESTAND (WP-24)

   Bis WP-24 rechnete die Oberfläche die Termine beim Einrichten und schickte
   sie an /kalender/daten; der Feed zeigte danach den Stand von damals. Ein
   geänderter Plan erreichte den Kalender nie, und die Termine kamen vom
   Gerät — nicht vom Bestand.

   Jetzt rechnet der Server sie bei jedem Abruf aus dem aktuellen Bestand,
   mit derselben Planrechnung wie die Prüfungen (dienstAm, fachpruefung.mjs).

   Was im Feed steht — und was nie:
     - nur die EIGENEN Dienste dieser einen Person: Dienstart, Zeiten, Dauer,
       Pause, Ort. Kein Kollege, keine Besetzung, keine Qualifikation.
     - Abwesenheit nur als ganztägiger Termin mit neutralem Wort. Genannt wird
       die Art nur, wenn sie keine Gesundheits- oder Schutzangabe ist
       (Urlaub, Schulung, Freizeitausgleich, Freistellung); alles andere —
       Krankheit, Mutterschutz, Beschäftigungsverbot, Elternzeit, Kur,
       Sonstiges — heißt „abwesend". Nie ein Grund, nie eine Notiz.
     - keine Schutzmerkmale (Alter, Schwangerschaft, Einschränkungen), keine
       Befunde, keine Konten.
   ========================================================================== */

/** Abwesenheitsarten, deren Name in den Kalender darf. Alles andere: „abwesend". */
export const ABWESENHEIT_OEFFENTLICH = Object.freeze({
  urlaub: "Urlaub", schulung: "Schulung", ausgleich: "Freizeitausgleich", frei: "Freistellung",
});
const NEUTRAL = "abwesend";

/* --------------------------------------------------------------------------
   ENTWÜRFE (WP-23) — dieselbe Regel wie die Sicht, nicht eine zweite

   Beschäftigte bekommen Einteilungen nur für freigegebene Monate und für Tage
   bis einschließlich heute (server/lib/sicht.mjs, planOhneEntwurf). Der Feed
   darf nicht mehr zeigen als die Sicht, die dieselbe Person in der Anwendung
   hat. Entschieden wird an der EINEN Stelle, an der auch Sicht und Oberfläche
   entscheiden: server/lib/planfreigabe.mjs (planFreigabeAktiv, istEntwurfstag).

   Wer den Entwurf sieht, entscheidet wie in der Sicht die Rolle: nur
   Beschäftigte nicht (planfreigabe.mjs entwurfVerbergenFuer, dieselbe Entscheidung wie in der Sicht), der
   Betriebsrat nur, wenn BR_ENTWURF_VERBERGEN gilt (Rechtsfrage offen). Schichtverantwortung, Planung und
   Leitung sehen ihn. Die Rolle im Feed ist
   die der Person im Bestand (p.rolle); ohne Angabe „mitarbeiter" — gleich
   oder strenger als die Sitzung, die dieselbe Person bekäme.
   pruefungen/kalender-feed-live.test.js hält die Gleichheit mit der Sicht
   (bestandFuerRolle) je Betriebsform, Rolle und Tag fest.
   -------------------------------------------------------------------------- */
/** Wirkt der Entwurfsfilter in diesem Betrieb für diese Rolle? (wie sicht.mjs, entwurfVerbergen) */
export const entwurfVerbergen = (m, rolle, brVerbergen) => entwurfVerbergenFuer(m, rolle, brVerbergen);
/** Hinweis statt leerer Zukunft: ein ganztägiger Termin am ersten verborgenen Tag je Monat. */
export const HINWEIS_ENTWURF = "Plan noch nicht veröffentlicht";

/* Die Kennung steht in einer ICS-Zeile (UID): nur sichere Zeichen. */
const sicher = (s) => String(s).replace(/[^A-Za-z0-9_.:-]/g, "_").slice(0, 80);
const stunden = (v) => v.toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Deterministische RFC-5545-SEQUENCE (>= 0) aus veröffentlichter Monatsversion und Änderungsverlauf für Person und Tag. */
export function terminSequenz(m, personId, tag) {
  if (!m || typeof m !== "object" || typeof tag !== "string") return 0;
  const pid = String(personId);
  const ym = tag.slice(0, 7);
  const v = m.veroeffentlichung && typeof m.veroeffentlichung === "object" ? m.veroeffentlichung[ym] : null;
  const basis = v && Number.isInteger(v.version) && v.version > 1 ? v.version - 1 : 0;
  const aend = Array.isArray(m.aenderungen)
    ? m.aenderungen.filter((x) => x && typeof x === "object"
      && (x.datum === tag || x.tag === tag)
      && (String(x.personId ?? "") === pid || String(x.person ?? "") === pid
        || String(x.vonPersonId ?? "") === pid || String(x.nachPersonId ?? "") === pid)).length
    : 0;
  return Math.min(2147483647, basis + aend);
}

/**
 * @param {any} m Betrieb (vollständig, aus dem aktuellen Bestand)
 * @param {string|number} personId
 * @param {string} heute Tag JJJJ-MM-TT (Berlin)
 * @param {number} [tage] Vorschau in Tagen
 * @param {boolean} [brVerbergen] nur für Prüfungen: BR_ENTWURF_VERBERGEN
 * @returns {object[]} Termine in der Form von terminFehler (kalender.mjs)
 */
export function feedTermine(m, personId, heute, tage = 180, brVerbergen = undefined) {
  if (!m || !Array.isArray(m.personen)) return [];
  const p = m.personen.find((x) => x && String(x.id) === String(personId));
  if (!p || p.anonym) return [];
  const daNach = new Map((Array.isArray(m.dienstarten) ? m.dienstarten : []).map((x) => [String(x.id), x]));
  const meineAbw = (Array.isArray(m.abwesenheiten) ? m.abwesenheiten : [])
    .filter((a) => a && String(a.personId) === String(p.id) && typeof a.von === "string" && typeof a.bis === "string");
  const out = [];
  const rolle = typeof p.rolle === "string" ? p.rolle : "mitarbeiter";
  const hinweisMonate = new Set();
  const verbergen = entwurfVerbergen(m, rolle, brVerbergen);
  /* Ab gestern: Ein Nachtdienst, der heute erst endet, darf um Mitternacht nicht aus dem Kalender verschwinden. */
  for (let n = -1; n <= tage; n++) {
    const d = tagePlus(heute, n);
    if (!imDienst(p, d)) continue;

    /* Abwesenheit hat Vorrang — sie überschreibt den Dienst. */
    const abw = meineAbw.find((a) => a.von <= d && a.bis >= d);
    if (abw) {
      out.push({ id: sicher(`abw-${p.id}-${d}`), datum: d, bis: tagePlus(d, 1), ganztags: true,
        titel: ABWESENHEIT_OEFFENTLICH[abw.art] || NEUTRAL, text: "",
        sequence: terminSequenz(m, p.id, d), status: "CONFIRMED" });
      continue;
    }

    /* Entwurf: nichts ausliefern, stattdessen einmal je Monat der Hinweis. */
    if (verbergen && istEntwurfstag(m, d, heute)) {
      const monat = d.slice(0, 7);
      if (!hinweisMonate.has(monat)) {
        hinweisMonate.add(monat);
        out.push({ id: sicher(`entwurf-${p.id}-${monat}`), datum: d, bis: tagePlus(d, 1), ganztags: true,
          titel: HINWEIS_ENTWURF, text: "", sequence: 0, status: "TENTATIVE" });
      }
      continue;
    }

    const id = dienstAm(m, p, d);
    if (!id || id === "F0") continue;                                  // „F0": wie bisher in der Oberfläche kein Dienst
    const da = daNach.get(String(id));
    if (!da) continue;
    const seq = terminSequenz(m, p.id, d);
    const ort = String(da.ort || (m.standorte && m.standorte[0] ? m.standorte[0].name : "") || "").slice(0, 200);
    /* Dienstart ohne Uhrzeiten: Ganztagstermin, nie erfundene Zeiten. */
    if (!da.start || !da.ende) {
      out.push({ id: sicher(`d-${p.id}-${d}`), datum: d, bis: tagePlus(d, 1), ganztags: true,
        titel: `${String(da.name || id).slice(0, 180)} (ohne Uhrzeit)`, text: "ohne Uhrzeit", ort,
        sequence: seq, status: "CONFIRMED" });
      continue;
    }
    if (typeof da.start !== "string" || typeof da.ende !== "string") continue;
    const termin = (kennung, tag, von, bis) => out.push({
      id: sicher(kennung), datum: tag, von,
      endDatum: bis <= von ? tagePlus(tag, 1) : tag, bisZeit: bis, ganztags: false,   // über Mitternacht: Ende am Folgetag
      titel: String(da.name || id).slice(0, 200),
      text: `${stunden(dauer(da))} Stunden${da.pause ? ` · ${da.pause} Min Pause` : ""}`,
      ort,
      sequence: seq,
      status: "CONFIRMED",
    });
    termin(`d-${p.id}-${d}`, d, da.start, da.ende);
    /* Geteilter Dienst: der zweite Abschnitt als eigener Termin (er kann erst nach Mitternacht beginnen); die Kennung des ersten bleibt. */
    const zweiter = zweiterAbschnittLage(da);
    if (zweiter) termin(`d-${p.id}-${d}-2`, zweiter.von >= 1440 ? tagePlus(d, 1) : d, da.zweiterAbschnitt.start, da.zweiterAbschnitt.ende);
  }
  /* Von gestern bleibt nur, was bis in den heutigen Tag reicht. */
  const gestern = tagePlus(heute, -1);
  return out.filter((/** @type {any} */ t) => t.datum !== gestern || (!t.ganztags && t.endDatum >= heute));
}
