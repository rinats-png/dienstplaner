/* ==========================================================================
   FACHPRÜFUNG EINER EINTEILUNG — für Oberfläche und Server (WP-22)

   Bis WP-22 rechnete nur die Oberfläche, ob eine Person einen Dienst an
   einem Tag leisten darf (hindernisBefunde in src/App.jsx); der Server
   kannte nur die Schutzprüfung. Jetzt steht die Prüfung hier — eine
   Fassung, die beide lesen:
   - die Oberfläche mit ihrem vollständigen Plan (personTag),
   - der Server mit der Planrechnung unten (dienstAm: Abweichung, sonst
     Schichtfolge der Einheit mit Teilzeit, ohne Abwesenheit).

   Geprüft wird je Einteilung (Person, Tag, Dienstart):
     bestand                  nicht im Beschäftigungsverhältnis
     schutz/schutzWeich/…     die eine Schutzprüfung (schutzEinsatz)
     keineNacht               Einschränkung an der Person (Nachtfenster des Betriebs)
     qualifikation…           verbindliche Qualifikation fehlt (gesetzlich/betrieblich)
     bewachungNachweis        Bewachungsaufgabe ohne Nachweis nach § 34a GewO
     kompetenz                Einweisung je Gerät (§ 4 MPBetreibV, § 12 BetrSichV)
     ruhezeit…                Ruhezeit zu den Diensten zwei Tage davor und danach
     maxDiensteWoche          Einschränkung an der Person
     keinAlleindienst         Einschränkung an der Person
     tagesgrenze              Dienst über zehn Stunden (§ 3 ArbZG)
   Die Stufe und ob ein Befund sperrt, steht im Befundkatalog
   (BEFUND_KATALOG, server/lib/bestaetigungen.mjs) — eine spätere
   Fachentscheidung ändert nur den Katalog.

   Rein: keine Ablage, kein Datum von außen außer `heute`.
   ========================================================================== */
import { inLuecke, lueckeUeber } from "./beschaeftigung.mjs";
import { alterFuerPerson, schutzEinsatz, nachtFenster, nachtschwelle, nachtAnteil, tagNr, tagAus } from "./schutzpruefung.mjs";
import { pad, pISO, addDays, dow, between, montag, verbindlichkeit, fehlendeKompetenzen,
  HOECHST_TAG, RUHEZEIT_GESETZ, JUGEND_FREIZEIT_STUNDEN, ruhezeitLage, ruhezeitLageFuer, ruhezeitWirksam, ruhezeitWirksamFuer, ruhezeitAusgenommen, ruhezeitStunden, dauerAm } from "./regelwerk.mjs";
import { BEFUND_KATALOG } from "./bestaetigungen.mjs";
import { anzuwendendesModell, modellLage, modellVerzeichnisGemerkt, modellTageAm, BETRIEB_MODELL, ZUORDNUNG_FELD, WIRKUNG_FELDER } from "./schichtmodell-kern.mjs";
import { branchenBefunde, branchenAktivLeer } from "./branchenbefunde.mjs";
import { s34aFehlt, S34A_REGEL } from "./s34a.mjs";
import { istAbs2Verkuerzung, abs2Lage, abs2Heute, abs2PersonAusgeschlossen, ABS2_REGEL,
  abs2Entfaellt, ABS2_ENTFAELLT_REGEL } from "./ruhezeit-ausnahme.mjs";

const liste = (w) => (Array.isArray(w) ? w : []).filter((x) => x && typeof x === "object");
/** Das erste Objekt einer Liste, das passt — ohne Zwischenliste (Laufzeit, WP-22). */
const finde = (w, f) => { if (!Array.isArray(w)) return undefined; for (const x of w) if (x && typeof x === "object" && f(x)) return x; return undefined; };
/** Mutationssicherer O(1)-Lookup nach `id` (fällt bei In-Place-Änderung von Länge/Endpunkten/ID auf Neuaufbau zurück). */
const ID_MAP_CACHE = new WeakMap();
function findeNachId(list, id) {
  if (!Array.isArray(list)) return undefined;
  const len = list.length;
  if (len === 0) return undefined;
  if (len < 6) {
    for (let i = 0; i < len; i += 1) {
      const x = list[i];
      if (x && typeof x === "object" && x.id === id) return x;
    }
    return undefined;
  }
  const first = list[0];
  const last = list[len - 1];
  let cached = ID_MAP_CACHE.get(list);
  if (!cached || cached.len !== len || cached.first !== first || cached.last !== last) {
    const map = new Map();
    for (let i = 0; i < len; i += 1) {
      const x = list[i];
      if (x && typeof x === "object" && !map.has(x.id)) map.set(x.id, x);
    }
    cached = { len, first, last, map };
    ID_MAP_CACHE.set(list, cached);
  }
  const hit = cached.map.get(id);
  if (hit && hit.id === id) return hit;
  /* Sicherheitsnetz gegen In-Place-Umbennenung von `x.id`. */
  if (hit !== undefined) {
    ID_MAP_CACHE.delete(list);
    return finde(list, (x) => x.id === id);
  }
  return undefined;
}
const N1_FMT = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const n1 = (v) => N1_FMT.format(Number(v));
const FKURZ_MONATSTAGE = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const fKurzZiff = (c) => c >= 48 && c <= 57;
const fKurzTagOk = (s) => {
  if (typeof s !== "string" || s.length !== 10 || s.charCodeAt(4) !== 45 || s.charCodeAt(7) !== 45) return false;
  if (!fKurzZiff(s.charCodeAt(0)) || !fKurzZiff(s.charCodeAt(1)) || !fKurzZiff(s.charCodeAt(2)) || !fKurzZiff(s.charCodeAt(3))
    || !fKurzZiff(s.charCodeAt(5)) || !fKurzZiff(s.charCodeAt(6)) || !fKurzZiff(s.charCodeAt(8)) || !fKurzZiff(s.charCodeAt(9))) return false;
  const j = (s.charCodeAt(0) - 48) * 1000 + (s.charCodeAt(1) - 48) * 100 + (s.charCodeAt(2) - 48) * 10 + (s.charCodeAt(3) - 48);
  const mo = (s.charCodeAt(5) - 48) * 10 + (s.charCodeAt(6) - 48);
  const t = (s.charCodeAt(8) - 48) * 10 + (s.charCodeAt(9) - 48);
  const maxT = mo === 2 && ((j % 4 === 0 && j % 100 !== 0) || j % 400 === 0) ? 29 : FKURZ_MONATSTAGE[mo];
  return j >= 100 && mo >= 1 && mo <= 12 && t >= 1 && t <= maxT;
};
const fKurz = (s) => {
  if (!s) return "—";
  if (fKurzTagOk(s)) return `${s.slice(8, 10)}.${s.slice(5, 7)}.`;
  return `${pad(pISO(s).getDate())}.${pad(pISO(s).getMonth() + 1)}.`;
};
const RUHE_OFFSETS = [-2, -1, 1, 2];

/* ------------------------------------------------------------------------
   RUHEZEIT (§ 5 ArbZG)
   ------------------------------------------------------------------------ */
/* Die gesetzliche Grenze und die wirksame Grenze aus der Einstellung (ruhezeitLage: nie unter 11 h, fehlend oder
   ungültig → 11 h) stehen in server/lib/regelwerk.mjs; hier weitergereicht, damit bisherige Importe gelten. */
export { RUHEZEIT_GESETZ, JUGEND_FREIZEIT_STUNDEN, ruhezeitLage, ruhezeitLageFuer, ruhezeitWirksam, ruhezeitWirksamFuer };
/** Befundarten der Ruhezeit, die NUR wegen des zweiten Abschnitts eines geteilten Dienstes fehlt (Betreiberentscheidung
    12.12.2026, Abschnitt 3): unter 11 h bzw. unter der strengeren Vorgabe des Betriebs. Warnen, nicht sperren.
    Ausnahme E7.2: Für Jugendliche (< 18) sperrt jede Ruhezeit unter 12 h hart über `ruhezeitGesetz`. */
export const RUHE_GETEILT = "ruhezeitGeteilt";
export const RUHE_GETEILT_BETRIEB = "ruhezeitGeteiltBetrieb";
export function ruhezeitStufe(ruheStunden, einstellung, person = null, datum = undefined, jugendlich = false) {
  if (typeof ruheStunden !== "number") return "recht";
  const lage = ruhezeitLageFuer(einstellung, person, datum, jugendlich);
  if (ruheStunden >= lage.stunden) return null;
  if (!Number.isFinite(ruheStunden)) return "recht";
  return ruheStunden < lage.gesetzlich ? "recht" : "achtung";
}

/* ------------------------------------------------------------------------
   NACHTFENSTER DES BETRIEBS
   ------------------------------------------------------------------------ */
/* nachtFenster, nachtschwelle und nachtAnteil stehen in server/lib/schutzpruefung.mjs
   (Nachprüfung 948a4ba, A1: die Einsatzregel „kein Nachtdienst“ rechnet dort
   mit demselben Fenster); hier nur weitergereicht. */
export { nachtFenster, nachtschwelle, nachtAnteil };

/* ------------------------------------------------------------------------
   QUALIFIKATIONEN UND NACHWEISE
   ------------------------------------------------------------------------ */
export const NACHWEIS_VORLAUF = 60;   // Tage, ab denen gewarnt wird
/** Gültigkeitsstand eines einzelnen Nachweises (am Tag `heute`). */
export function nachweisStand(m, p, qualId, heute) {
  const n = finde(p.qualNachweise, (x) => x.qualId === qualId);
  const q = finde(m.qualifikationen, (x) => x.id === qualId);
  if (!q) return { stand: "unbekannt" };
  /* Nur-Status-Nachweise (etwa der Masernschutz nach § 20 IfSG): Erfasst
     wird allein, ob er vorliegt — kein Datum, keine Datei, kein Grund. */
  if (q.nurStatus) {
    if (!n || !n.vorhanden) return { stand: "fehlt", ablauf: null, qual: q, nurStatus: true };
    if (n.ablauf !== undefined && n.ablauf !== null && n.ablauf !== "") {
      if (!stichtagGueltig(n.ablauf) || !stichtagGueltig(heute)) return { stand: "fehlt", ablauf: null, qual: q, nurStatus: true };
      const tage = between(heute, n.ablauf);
      if (!Number.isFinite(tage)) return { stand: "fehlt", ablauf: null, qual: q, nurStatus: true };
      return { stand: tage < 0 ? "abgelaufen" : tage <= NACHWEIS_VORLAUF ? "laeuft_ab" : "gueltig",
        ablauf: n.ablauf, tage, qual: q, nurStatus: true };
    }
    return { stand: "gueltig", ablauf: null, qual: q, unbefristet: true, nurStatus: true };
  }
  if (!q.gueltigMonate) return { stand: "gueltig", ablauf: null, qual: q, unbefristet: true };
  if (!n || !stichtagGueltig(n.ablauf) || !stichtagGueltig(heute)) return { stand: "fehlt", ablauf: null, qual: q };
  const tage = between(heute, n.ablauf);
  if (!Number.isFinite(tage)) return { stand: "fehlt", ablauf: null, qual: q };
  return { stand: tage < 0 ? "abgelaufen" : tage <= NACHWEIS_VORLAUF ? "laeuft_ab" : "gueltig",
    ablauf: n.ablauf, tage, qual: q, datei: n.datei };
}
/** Gilt eine Qualifikation an der Person (Nachweis gültig oder läuft ab)? */
export function qualGueltig(m, p, qualId, heute) {
  if (!Array.isArray(p.qualifikationen) || !p.qualifikationen.includes(qualId)) return false;
  const s = nachweisStand(m, p, qualId, heute);
  return s.stand === "gueltig" || s.stand === "laeuft_ab";
}
/** Wirkt die Sperre dieser Qualifikation hier — und aus welchem Grund? Verbindlichkeit oder null. */
export function sperreWirkt(m, q, land) {
  if (!q || !q.harteSperre) return null;
  const v = verbindlichkeit(q, { land });
  return v.sperrt ? v : null;
}

/* ------------------------------------------------------------------------
   DIE PLANRECHNUNG (für den Server; die Oberfläche hat personTag)
   ------------------------------------------------------------------------ */
/** Welcher Einheit gehört die Person an diesem Tag an? */
export function einheitAm(p, d) {
  let t = null;
  let bestAb = "";
  if (Array.isArray(p.zugehoerigkeit)) {
    for (const z of p.zugehoerigkeit) {
      if (!z || typeof z !== "object") continue;
      const ab = z.ab ? String(z.ab).trim() : "";
      if (ab && !(ab <= d)) continue;   // ab leer: von Anfang an (Eintritt unbekannt)
      if (!t || ab >= bestAb) { t = z; bestAb = ab; }
    }
  }
  return t ? t.einheitId : null;
}
/** Bundesland eines Standorts (lokal, um den Importzyklus über geo.mjs/zeiterfassung.mjs zu vermeiden). Bewusst nur `bundesland`: die Planung rechnet
    unverändert wie vor W40 (pruefungen/pr809-abschnittsplanung.test.js, Standorte mit abweichendem Altfeld `land`); die Rückfallstufe auf `land`
    bleibt der Anzeige in geo.mjs vorbehalten. */
const standortBundeslandLokal = (st) => (st && st.bundesland) || null;
/** Bundesland einer Einheit — Betriebe mit mehreren Standorten rechnen sonst falsch. */
export function landFuerEinheit(m, einheitId) {
  const e = findeNachId(m.einheiten, einheitId);
  if (e && e.standortId && m.standorte) {
    const st = findeNachId(m.standorte, e.standortId);
    const land = standortBundeslandLokal(st);
    if (land) return land;
  }
  return m.bundesland;
}
/** Versatz einer Einheit in Tagen. Wochenversatz bleibt als Sonderfall gültig. */
export function versatzTageVon(e) {
  return e.versatzTage !== undefined && e.versatzTage !== null ? e.versatzTage : (e.versatz || 0) * 7;
}
/** Zykluslänge in Tagen. */
export function zyklusLaenge(m) {
  return m.zyklus && m.zyklus.tage ? m.zyklus.tage.length : ((m.zyklus && m.zyklus.wochen) || 0) * 7;
}
/** Der Dienst der Schichtfolge einer Einheit an einem Tag (oder null). */
export function einheitDienst(m, eid, d) {
  const tage = (m.zyklus && m.zyklus.tage) || null;
  if (!tage || !tage.length || typeof m.anker !== "string") return null;
  let hatDienst = false;
  for (let i = 0; i < tage.length; i += 1) {
    const tid = tage[i];
    if (tid && tid !== "-") { hatDienst = true; break; }
  }
  if (!hatDienst) return null;
  const e = findeNachId(m.einheiten, eid); if (!e || e.pool) return null;
  const len = tage.length;
  const i = (((between(m.anker, d) + versatzTageVon(e)) % len) + len) % len;
  const id = tage[i];
  return id && id !== "-" ? id : null;
}
/** Fährt die Person am Tag die Schichtfolge? `schichtdienstAb` (setzt der Server, s34a-bestand.mjs): davor nicht. */
export const imSchichtdienstAm = (p, d) => p.imSchichtdienst !== false && !(p.schichtdienstAb && d < p.schichtdienstAb);
/** Stabiler Streuwert je Person, damit Teilzeitkräfte nicht alle dieselben Tage haben. */
function idStreu(id) {
  let h = 0;
  const s = String(id);
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}
/**
 * Der Gruppendienst als Teilzeitdienst: `quote` verteilt den Stundenanteil
 * gleichmäßig über die Zyklusdienste, `wochentage` nur an festen Tagen.
 */
export function teilzeitDienst(m, p, datum, plan) {
  const tz = p.teilzeit;
  if (!tz || !tz.aktiv || !plan) return plan;
  if (tz.modus === "wochentage") return (tz.wochentage || []).includes(dow(datum)) ? plan : null;
  const soll = (m.einstellungen && m.einstellungen.sollWochenstunden) || 40;
  const quote = Math.max(0.05, Math.min(1, (p.wochenstunden || soll) / soll));
  if (quote >= 0.999) return plan;
  const len = zyklusLaenge(m);
  const eid = einheitAm(p, datum);
  const e = findeNachId(m.einheiten, eid);
  if (!e || !len) return plan;
  /* Fortlaufende Nummer dieses Dienstes seit dem Ankerdatum — nur so lässt
     sich ein Anteil wie 50 % über mehrere Zyklen exakt einhalten. */
  const tage = between(m.anker, datum) + versatzTageVon(e);
  const zyklen = Math.floor(tage / len);
  const rest = ((tage % len) + len) % len;
  let gesamt = 0;
  for (const t of m.zyklus.tage) if (t && t !== "-") gesamt++;
  if (!gesamt) return plan;
  let vor = 0;
  for (let i = 0; i < rest; i++) { const t = m.zyklus.tage[i]; if (t && t !== "-") vor++; }
  const nr = zyklen * gesamt + vor;
  const versatz = (idStreu(p.id) % 997) / 997;
  return Math.floor((nr + 1 + versatz) * quote) > Math.floor((nr + versatz) * quote) ? plan : null;
}
/* ------------------------------------------------------------------------
   PLANWIRKUNG DER SCHICHTMODELLE JE PERSON (IMP-6, ENTSCHEIDUNGSLISTE P2-4 Punkt 6) — Vorgabe AUS

   Ist die Planwirkung aus (Vorgabe, auch ohne gesetzte Quelle), rechnet planDienst
   wörtlich den bisherigen Ausdruck (Schichtfolge der Einheit mit Teilzeit) — die
   Planrechnung bleibt byte-gleich (pruefungen/imp6-planwirkung.test.js, D3).
   Ist sie an, gilt für jede Person und jeden Tag das zugeordnete Modell
   (schichtmodell-kern.mjs, anzuwendendesModell):
     Betriebsmodell (auch implizit: keine Zuordnung) → Schichtfolge der Einheit wie bisher
     eigenes Modell → Zyklustag ab „Gültig ab“ mit Versatz (Kalendertage); Teilzeit nur als
                      feste Wochentage — eine Quote gilt nicht zusätzlich, das Modell IST die
                      Teilzeit (P2-28 Variante B, E-9; teilzeitModell)
     „keine“ (Lücke, Q5) → kein Dienst aus einem Modell, nie still das Betriebsmodell
     mehrdeutig → „uneindeutig“: kein Dienst, nie still ein Modell gewählt (Klärung)
     ungültig → kein Dienst (Klärung)
   Springer und Personen außerhalb des Schichtdiensts bekommen wie bisher keine Folge.
   Abgeschlossene Monate rechnen weiter aus dem Eingefrorenen (istTag, Soll, Ist,
   Zuschläge, Lohnexport) — die Wirkung ändert sie nicht.

   Quelle des Schalters: CENTRIC_SCHICHTMODELL_WIRKUNG (server/lib/schalter.mjs,
   schichtmodellWirkungAn). Diese Datei liest keine Umgebung (sie erreicht auch die
   Oberfläche); wer die Wirkung einschaltet, setzt die Quelle mit
   schichtmodellWirkungSetzen. Stand PR 2 (Verdrahtung): genau zwei Wege setzen sie —
   der Server (server/lib/schichtmodell-wirkung.mjs, aus der Umgebung) und die
   Oberfläche (src/speicher.js, allein aus `schichtmodellWirkung: true` der Antwort
   von GET /api/bestand; nur Rollen mit vollständiger Sicht bekommen die Angabe).
   ------------------------------------------------------------------------ */
let wirkungQuelle = () => false;
/** Quelle der Planwirkung setzen: eine Funktion (bei jedem Aufruf gelesen) oder ein Wert (nur genau true schaltet ein). */
export function schichtmodellWirkungSetzen(quelle) {
  wirkungQuelle = typeof quelle === "function" ? quelle : quelle === true ? () => true : () => false;
}
/** Ist die Planwirkung an? Nur genau true; eine werfende Quelle gilt als aus (fail-closed). */
export function schichtmodellWirkungAktiv() {
  try { return wirkungQuelle() === true; } catch { return false; }
}

/* ------------------------------------------------------------------------
   STICHTAG DER PLANWIRKUNG (ENTSCHEIDUNGSLISTE P2-27, Betreiberentscheidung 2026-11-25: Variante B)

   Die Wirkung gilt nur für Tage ab dem Stichtag; davor rechnet die Planrechnung wörtlich wie bei AUS
   (Betriebsfolge der Einheit). So rechnen vergangene, freigegebene und abgeschlossene Pläne vor dem Einschalten
   nie nachträglich um (Q1–Q3). Quelle wie bei der Wirkung: der Server (schichtmodell-wirkung.mjs, aus
   CENTRIC_SCHICHTMODELL_WIRKUNG_AB) bzw. die Oberfläche (src/speicher.js, aus `schichtmodellWirkungAb` der Antwort).
   Diese Bibliothek kennt ohne gesetzten Stichtag keine Grenze (null = alle Tage, für Prüfungen der Rechenregeln);
   Server und Oberfläche schalten die Wirkung ohne gültigen Stichtag gar nicht erst ein (fail-closed dort).
   ------------------------------------------------------------------------ */
const STICHTAG_FORM = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/** Ist s ein Kalendertag JJJJ-MM-TT (auch der 29.02. nur im Schaltjahr)? */
export function stichtagGueltig(s) {
  if (typeof s !== "string" || !STICHTAG_FORM.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}
let stichtagQuelle = (/** @type {any} */ _m) => null;
/**
 * Quelle des Stichtags setzen: eine Funktion (bei jedem Aufruf gelesen, sie bekommt den Betrieb — E-9: der Server
 * rechnet den Wirkungsbeginn je Betrieb, schichtmodell-wirkung.mjs) oder ein Wert; ungültig = kein Stichtag.
 * M-6 (je Betrieb fail-closed): `false` von der Quelle heißt „für diesen Betrieb keine Wirkung“ (gesperrt); ebenso
 * eine werfende Quelle und ein Wert, der weder null noch ein Kalendertag ist. Nur null/undefined heißt „keine Grenze“.
 */
export function schichtmodellStichtagSetzen(quelle) {
  stichtagQuelle = typeof quelle === "function" ? quelle : (() => quelle);
}
/** @type {{ lesen: () => any, mit: <T>(snap: any, fn: () => T) => T } | null} */
let schalterSnapshotHaken = null;
/** Optionaler Server-Haken (schichtmodell-wirkung.mjs): koppelt opake Schalter-Snapshots ohne schalter.mjs im Rechenbaum. */
export function schichtmodellSnapshotHakenSetzen(haken) {
  schalterSnapshotHaken = haken && typeof haken.lesen === "function" && typeof haken.mit === "function"
    ? Object.freeze({ lesen: haken.lesen, mit: haken.mit }) : null;
}
export function schichtmodellSnapshotLesen() {
  return schalterSnapshotHaken ? schalterSnapshotHaken.lesen() : null;
}
/** @template T @param {any} snap @param {() => T} fn @returns {T} */
export function mitSchichtmodellSnapshot(snap, fn) {
  return schalterSnapshotHaken ? schalterSnapshotHaken.mit(snap, fn) : fn();
}
/* W71 [S]: Planwirkung als DATEN für einen Rechenlauf (Planer-Faden, planer-rechenworker.mjs). Der Faden liest keinen Schalter und hat
   keinen Raum der Anfrage; der Hauptprozess ermittelt den Zustand je Betrieb (planer-auftrag.mjs planwirkungFuerFaden) und gibt ihn mit:
   { an, raum, betrieb, stichtag }. Wirksam nur bei an === true, Betriebskennung und Monatserstem als Stichtag, und nur für genau diesen
   Betrieb; alles andere rechnet wie AUS (fail-closed). Danach gilt wieder der vorige Zustand (auch bei einem Fehler). */
const PLANWIRKUNG_TAG = /^\d{4}-(0[1-9]|1[0-2])-01$/;
/** Trägt `w` eine wirksame Planwirkung (an, Betrieb, Stichtag als Monatserster)? */
export function planwirkungGueltig(/** @type {any} */ w) {
  return w !== null && typeof w === "object" && w.an === true && typeof w.betrieb === "string" && w.betrieb !== ""
    && typeof w.stichtag === "string" && PLANWIRKUNG_TAG.test(w.stichtag) && stichtagGueltig(w.stichtag);
}
/**
 * `fn` mit der Planwirkung aus den Daten `w` rechnen (synchron), danach den vorigen Zustand wiederherstellen.
 * @template T @param {any} w @param {() => T} fn @returns {T}
 */
export function mitPlanwirkung(w, fn) {
  const vorWirkung = wirkungQuelle, vorStichtag = stichtagQuelle;
  const frei = planwirkungGueltig(w);
  const betrieb = frei ? String(w.betrieb) : null, stichtag = frei ? String(w.stichtag) : null;
  wirkungQuelle = frei ? () => true : () => false;
  stichtagQuelle = frei ? (/** @type {any} */ m) => (m !== null && typeof m === "object" && m.id === betrieb ? stichtag : false) : () => null;
  try { return fn(); } finally { wirkungQuelle = vorWirkung; stichtagQuelle = vorStichtag; }
}
/** Der Stichtag (JJJJ-MM-TT) für diesen Betrieb (ohne: allgemein) oder null; eine werfende Quelle oder ein ungültiger Wert gilt als null. */
export function schichtmodellStichtag(m) {
  try { const v = stichtagQuelle(m); return stichtagGueltig(v) ? v : null; } catch { return null; }
}
/** M-6: Ist die Planwirkung für diesen Betrieb gesperrt (Quelle false, ungültig oder werfend)? */
export function schichtmodellGesperrt(m) {
  try { const v = stichtagQuelle(m); return !(v === null || v === undefined || stichtagGueltig(v)); } catch { return true; }
}
/** Wirkt die Planwirkung an diesem Tag (in diesem Betrieb)? An UND nicht gesperrt UND (kein Stichtag ODER Tag ≥ Stichtag). Ein ungültiger Tag: nein. */
export function schichtmodellWirkungAm(d, m) {
  if (!schichtmodellWirkungAktiv()) return false;
  if (schichtmodellGesperrt(m)) return false;
  if (!stichtagGueltig(d)) return false;
  const ab = schichtmodellStichtag(m);
  return ab === null || d >= ab;
}

/* ------------------------------------------------------------------------
   WIRKUNGSBEGINN JE BETRIEB (Betreiberentscheidung E-9, 2026-12-03, mit Nachtrag zur Laufzeitsperre)

   Geschützt ist ein Monat, der abgeschlossen (Monatsabschluss), freigegeben (m.freigaben) oder veröffentlicht
   (P18, m.veroeffentlichung) ist. Der Wirkungsbeginn eines Betriebs ist der spätere von Stichtag und dem Ersten des
   Monats nach seinem letzten geschützten Monat — M-6 (W10 zu d47ced57): und frühestens der Erste des Monats nach dem
   Tag, an dem die Wirkung zum ersten Mal beobachtet wird (`beobachtet`). Der Server schreibt ihn bei der ersten
   Beobachtung fest (WIRKUNG_AB_FELD, schichtmodell-sperre.mjs). Rein: „heute“ kommt nur als Argument herein.
   ------------------------------------------------------------------------ */
/** Das Feld am Betrieb, in dem der Server den Wirkungsbeginn festschreibt (nie aus einer Anfrage). */
export const WIRKUNG_AB_FELD = "schichtmodellWirkungAb";
const MONAT_FORM_G = /^\d{4}-(0[1-9]|1[0-2])$/;
const objektG = (x) => !!x && typeof x === "object" && !Array.isArray(x);
/**
 * Die geschützten Monate eines Betriebs mit Art (abgeschlossen, freigegeben, veroeffentlicht), aufsteigend.
 * @returns {{ monat: string, arten: string[] }[]}
 */
export function geschuetzteMonate(m) {
  /** @type {Map<string, string[]>} */ const aus = new Map();
  if (!objektG(m)) return [];
  const dazu = (mon, art) => { if (!MONAT_FORM_G.test(mon)) return; if (!aus.has(mon)) aus.set(mon, []); /** @type {string[]} */ (aus.get(mon)).push(art); };
  const a = objektG(m.monatsabschluss) ? m.monatsabschluss : {};
  for (const mon of Object.keys(a)) if (objektG(a[mon]) && a[mon].abgeschlossen === true) dazu(mon, "abgeschlossen");
  const f = objektG(m.freigaben) ? m.freigaben : {};
  for (const mon of Object.keys(f)) if (f[mon]) dazu(mon, "freigegeben");
  const v = objektG(m.veroeffentlichung) ? m.veroeffentlichung : {};
  for (const mon of Object.keys(v)) if (objektG(v[mon])) dazu(mon, "veroeffentlicht");
  return [...aus.keys()].sort().map((monat) => ({ monat, arten: /** @type {string[]} */ (aus.get(monat)) }));
}
const folgemonatG = (mon) => { const y = Number(mon.slice(0, 4)), n = Number(mon.slice(5, 7)); return n === 12 ? `${y + 1}-01` : `${y}-${String(n + 1).padStart(2, "0")}`; };
/**
 * Wirkungsbeginn eines Betriebs: max(Stichtag, Erster des Monats nach dem letzten geschützten Monat, Erster des Monats
 * nach dem Beobachtungstag). Ohne gültigen Beobachtungstag nur die ersten beiden.
 * @param {any} m @param {string} stichtag @param {string | null} [beobachtet] JJJJ-MM-TT
 */
export function wirkungsbeginnBetrieb(m, stichtag, beobachtet = null) {
  const g = geschuetzteMonate(m);
  let ab = stichtag;
  const nach = g.length ? `${folgemonatG(g[g.length - 1].monat)}-01` : null;
  if (nach !== null && nach > ab) ab = nach;
  if (stichtagGueltig(beobachtet)) { const b = `${folgemonatG(/** @type {string} */ (beobachtet).slice(0, 7))}-01`; if (b > ab) ab = b; }
  return ab;
}

/**
 * Die Lage der Schichtfolge einer Person an einem Tag nach den zugeordneten Modellen (roh, vor Teilzeit und Abweichung),
 * unabhängig vom Schalter (für Anzeige, Klärungsliste und Vorprüfung):
 * - { art: "dienst", quelle: "betrieb" | "zuordnung", modellId, zuordnungId, dienstId (null = frei), nummer?, index?, laenge? }
 * - { art: "ohne" }                     Springer oder nicht im Schichtdienst: keine Folge (wie bisher)
 * - { art: "keine" }                    kein Modell an diesem Tag (Q5), nie still das Betriebsmodell
 * - { art: "uneindeutig", zuordnungIds } mehrere Zuordnungen gelten (Klärung, kein Vorrang)
 * - { art: "ungueltig", grund }          gespeicherte Zuordnung fehlerhaft (Klärung)
 * @returns {{ art: string } & Record<string, any>}
 */
export function schichtmodellLageAm(m, p, d) {
  if (p.springer || !imSchichtdienstAm(p, d)) return { art: "ohne" };
  const r = anzuwendendesModell(m, p, d);
  if (r.art === "mehrdeutig") return { art: "uneindeutig", zuordnungIds: r.zuordnungIds };
  if (r.art !== "modell") return r;
  if (r.quelle === "betrieb") {
    const eid = einheitAm(p, d);
    return { art: "dienst", quelle: "betrieb", modellId: BETRIEB_MODELL, zuordnungId: r.zuordnungId, dienstId: eid ? einheitDienst(m, eid, d) : null };
  }
  const l = modellLage(m, /** @type {any} */ (r), d);
  if (l.ungueltig) return { art: "ungueltig", grund: "fassung" };   // W83 P6 (4): unpassende Fassung — Klärung, nie still die Grundfassung
  const id = l.tage[l.index];
  return { art: "dienst", quelle: "zuordnung", modellId: r.modellId, zuordnungId: r.zuordnungId, dienstId: id && id !== "-" ? id : null,
    nummer: l.nummer, index: l.index, laenge: l.tage.length };
}

/**
 * Teilzeit im eigenen Modell (ENTSCHEIDUNGSLISTE P2-28, Betreiberentscheidung E-9 2026-12-03: Variante B).
 * Das eigene Modell IST die Teilzeitregelung: eine Quote (teilzeit.modus „quote“) dünnt es nicht zusätzlich aus.
 * Feste Wochentage (modus „wochentage“) gelten weiter, wie in der Betriebsfolge. Das Betriebsmodell rechnet
 * unverändert über teilzeitDienst (mit Quote). Vor dem Stichtag gilt ohnehin die Betriebsfolge (planDienst).
 */
function teilzeitModell(p, datum, plan) {
  const tz = p.teilzeit;
  if (!tz || !tz.aktiv || !plan) return plan;
  if (tz.modus === "wochentage") return (tz.wochentage || []).includes(dow(datum)) ? plan : null;
  return plan;
}

/**
 * Teilzeitprofil nach dem eigenen Modell (Review #431 Befund 4): wirkt die Planwirkung an diesem Tag und gilt dort
 * ein eigenes Modell, die Dienste je Modellzyklus — sonst null (dann rechnet der Aufrufer wie bisher über m.zyklus).
 * gesamt = Diensttage des Modells; dienste = alle (Quote, Variante B) bzw. die an den Wochentagen über einen Zyklus ab d.
 * @returns {null | { modell: string, gesamt: number, dienste: number }}
 */
export function teilzeitImModell(m, p, d) {
  if (!schichtmodellWirkungAm(d, m)) return null;
  const l = schichtmodellLageAm(m, p, d);
  if (l.art !== "dienst" || l.quelle !== "zuordnung") return null;
  const tage = modellTageAm(m, l.modellId, d).tage || modellVerzeichnisGemerkt(m).get(l.modellId).tage;   // W83: geltende Fassung
  const dienst = (t) => !!t && t !== "-";
  const gesamt = tage.filter(dienst).length;
  const tz = p.teilzeit;
  if (!tz || !tz.aktiv || tz.modus !== "wochentage") return { modell: l.modellId, gesamt, dienste: gesamt };
  let dienste = 0, t = d;
  for (let i = 0; i < tage.length; i++, t = addDays(t, 1))
    if (dienst(tage[(l.index + i) % tage.length]) && (tz.wochentage || []).includes(dow(t))) dienste++;
  return { modell: l.modellId, gesamt, dienste };
}

/**
 * Der Plandienst der Schichtfolge einer Person an einem Tag (mit Teilzeit, ohne Abweichung, Posten und Abwesenheit) —
 * die eine Stelle, an der die Planrechnung (personTag, dienstAm, planTag, Postenbesetzung, Schutzrechnung) die
 * Schichtfolge liest. Planwirkung aus: wörtlich der bisherige Ausdruck.
 * @param {any} m Betrieb
 * @param {any} p Person
 * @param {string} d JJJJ-MM-TT
 * @param {any} [eid] Einheit der Person an diesem Tag (Vorgabe einheitAm)
 */
export function planDienst(m, p, d, eid = einheitAm(p, d)) {
  if (!schichtmodellWirkungAm(d, m)) {                                         // AUS oder vor dem Stichtag (P2-27)
    /* Teilrollen (Vorbedingung 1 vor AN): Dienst des Servers, nur wenn speicher.js ihn aus der Antwort gesetzt hat. */
    const s = serverFolgeAm(p, d);
    if (s) return s.plan;
    return eid && !p.springer && imSchichtdienstAm(p, d) ? teilzeitDienst(m, p, d, einheitDienst(m, eid, d)) : null;
  }
  const l = schichtmodellLageAm(m, p, d);
  if (l.art !== "dienst" || !l.dienstId) return null;
  if (l.quelle === "betrieb") return teilzeitDienst(m, p, d, l.dienstId);
  return teilzeitModell(p, d, l.dienstId);
}

/**
 * Folgt die Person an diesem Tag KEINER Schichtfolge (Betreiberentscheidung 2026-12-12 Nr. 1)? Wahr für Springer,
 * Beschäftigte außerhalb des Schichtdienstes (Geschäftszimmer, Verwaltung), ohne Einheit, in einem Pool, im Betrieb
 * ohne Schichtfolge und — bei wirkender Planwirkung — ohne Modell an dem Tag. Dann sagt planDienst nichts über die
 * Arbeitspflicht; sie kommt aus der Arbeitszeitverteilung (arbeitszeitverteilung.mjs) oder ist ungeklärt.
 * Ein Tag „frei“ in einer Schichtfolge ist KEIN solcher Tag. Dieselben Bedingungen wie planDienst.
 * @param {any} m @param {any} p @param {string} d @param {any} [eid]
 */
export function ohneSchichtfolge(m, p, d, eid = einheitAm(p, d)) {
  const ohneBetriebsfolge = () => {
    if (!eid || p.springer) return true;
    const e = finde(m.einheiten, (x) => x.id === eid);
    const tage = (m.zyklus && m.zyklus.tage) || null;
    return !e || !!e.pool || !tage || !tage.length || typeof m.anker !== "string";
  };
  /* Vor `schichtdienstAb` (§ 34a) keine Folge — sonst änderten sich Gutschrift und Urlaubsstand rückwirkend. */
  if (!imSchichtdienstAm(p, d)) return true;
  if (!schichtmodellWirkungAm(d, m)) {
    if (serverFolgeAm(p, d)) return false;   // Teilrollen: Die Folge rechnet der Server
    return ohneBetriebsfolge();
  }
  const l = schichtmodellLageAm(m, p, d);
  /* „uneindeutig“ und „ungueltig“ sind Klärungsfälle der Zuordnung, keine fehlende Folge — dort bleibt es wie bisher. */
  if (l.art === "ohne" || l.art === "keine") return true;
  return l.art === "dienst" && l.quelle === "betrieb" ? ohneBetriebsfolge() : false;
}

/**
 * Die rohe Schichtfolge einer Person an einem Tag (vor Teilzeit, Abweichung, Abwesenheit) für Aktionen und Auswertungen
 * der Oberfläche, die bisher die Folge der Einheit selbst rechneten (setzeAbweichung, mehrfachDienst, urlaubskonto,
 * planVergleich, Ersatzvorschlag). `alt` ist genau der bisherige Ausdruck des Aufrufers.
 * - Planwirkung AUS: alt() — wörtlich wie bisher.
 * - AN, Betriebsmodell (auch implizit), Springer, nicht im Schichtdienst: alt() — AN = AUS ohne eigenes Modell.
 * - AN, eigenes Modell: der Zyklustag des Modells (null = frei).
 * - AN, „keine“ (Lücke, Q5), uneindeutig, ungültig: null — nie still das Betriebsmodell.
 * @param {any} m Betrieb
 * @param {any} p Person
 * @param {string} d JJJJ-MM-TT
 * @param {() => any} alt bisheriger Ausdruck
 */
export function schichtfolgeAm(m, p, d, alt) {
  if (!schichtmodellWirkungAm(d, m)) {                                         // AUS oder vor dem Stichtag (P2-27)
    const s = serverFolgeAm(p, d);                                            // Teilrollen: Dienst des Servers (sonst nie gesetzt)
    return s ? s.roh : alt();
  }
  const l = schichtmodellLageAm(m, p, d);
  if (l.art === "ohne" || (l.art === "dienst" && l.quelle === "betrieb")) return alt();
  return l.art === "dienst" ? l.dienstId : null;
}

/* ------------------------------------------------------------------------
   TEILROLLEN: DER VOM SERVER GERECHNETE DIENST (IMP-6, Vorbedingung 1 vor AN)

   Beschäftigte, Schichtverantwortung und Betriebsrat sehen höchstens die eigene
   Zuordnung (Q4) und rechnen deshalb nie selbst nach den Modellen. Bei AN liefert
   GET /api/bestand ihnen `schichtfolgeServer` (server/lib/schichtfolge-teilrollen.mjs):
     { von, bis, personen: { [personId]: Wert je Tag von … bis } }
   Wert: null = keine Angabe für diesen Tag (bisheriger Ausdruck; seit W201 P2-29 B nur noch Entwurfstag für
   Beschäftigte bzw. Tag außerhalb des Geltungsbereichs des Betriebsrats, nie eine Zuordnungsmarke), "F"/"-" = Dienst
   (roh = Plan), ["F", "-"] = [roh, Plan mit Teilzeit]; W71 P6 (7), P2-30 B: { l: "k" } =
   kein Modell an diesem Tag (Q5), { l: "u" } = Klärung (überschneidend oder ungültig) —
   beides kein Dienst, nur die Lage-Art für den Ersatzvorschlag. W201 (P2-29 B): Alle Personen
   der Sicht mit Schichtfolge stehen darin, auch die mit Betriebsmodell; außerhalb des Fensters
   ist der Dienst aller dieser Personen „offen“: kein Dienst, nie still das Betriebsmodell (Q5).
   Gesetzt wird die Angabe allein von src/speicher.js aus der Antwort des Servers
   (Wächter imp6-teilrollen S1). Ohne Angabe — immer bei AUS — rechnen planDienst
   und schichtfolgeAm wörtlich wie bisher. Bei eingeschalteter eigener Rechnung
   (volle Rollen) wirkt sie nicht.
   ------------------------------------------------------------------------ */
const FOLGE_TAG = /^\d{4}-\d{2}-\d{2}$/;
const LAGE_ARTEN = Object.freeze({ k: "keine", u: "klaerung" });
const lageWert = (v) => v !== null && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 1
  && typeof v.l === "string" && Object.prototype.hasOwnProperty.call(LAGE_ARTEN, v.l);
const folgeWert = (v) => v === null || typeof v === "string"
  || (Array.isArray(v) && v.length === 2 && typeof v[0] === "string" && typeof v[1] === "string") || lageWert(v);
/** @type {null | { von: string, bis: string, personen: Map<string, any[]> }} */
let serverFolge = null;
/** Angabe des Servers prüfen und übernehmen; jede ungültige Form gilt als keine Angabe (fail-closed). */
export function schichtfolgeServerSetzen(x) {
  serverFolge = null;
  if (!x || typeof x !== "object" || Array.isArray(x)) return;
  const { von, bis, personen } = x;
  if (typeof von !== "string" || typeof bis !== "string" || !FOLGE_TAG.test(von) || !FOLGE_TAG.test(bis) || von > bis) return;
  if (!personen || typeof personen !== "object" || Array.isArray(personen)) return;
  const n = between(von, bis) + 1;
  const karte = new Map();
  for (const [pid, reihe] of Object.entries(personen)) {
    if (!Array.isArray(reihe) || reihe.length !== n || !reihe.every(folgeWert)) return;
    karte.set(pid, reihe);
  }
  serverFolge = { von, bis, personen: karte };
}
/** Hat die Oberfläche den Dienst des Servers (und schickt deshalb beim Schreiben das Kennzeichen „server“)? */
export function schichtfolgeServerAktiv() {
  return serverFolge !== null && !schichtmodellWirkungAktiv();
}
const OFFEN = Object.freeze({ roh: null, plan: null, offen: true });
const ohneStrich = (v) => (v === "-" ? null : v);
/** Dienst des Servers für Person und Tag: undefined = keine Angabe (bisheriger Ausdruck). */
export const hatServerFolge = (p) => !!(serverFolge !== null && p && serverFolge.personen.has(String(p.id)));
function serverFolgeAm(p, d) {
  if (serverFolge === null || !p) return undefined;
  const reihe = serverFolge.personen.get(String(p.id));
  if (!reihe) return undefined;
  if (typeof d !== "string" || d < serverFolge.von || d > serverFolge.bis) return OFFEN;
  const v = reihe[between(serverFolge.von, d)];
  if (v === null || v === undefined) return undefined;
  if (lageWert(v)) return { roh: null, plan: null, offen: false, lage: LAGE_ARTEN[/** @type {"k" | "u"} */ (v.l)] };   // P2-30 B: kein Dienst
  return typeof v === "string" ? { roh: ohneStrich(v), plan: ohneStrich(v), offen: false } : { roh: ohneStrich(v[0]), plan: ohneStrich(v[1]), offen: false };
}
/**
 * W71 P6 (7), P2-30 B: die Lage-Art des Servers für eine Teilrolle — "keine" (kein Modell, Q5), "klaerung" oder "offen" (außerhalb
 * des Fensters, eigenes Modell); null = Dienst oder Betriebsmodell oder keine Angabe (immer bei AUS und bei eigener Rechnung).
 * @param {any} p @param {string} d @returns {null | "keine" | "klaerung" | "offen"}
 */
export function schichtmodellLageTeilrolle(p, d) {
  if (schichtmodellWirkungAktiv()) return null;
  const s = serverFolgeAm(p, d);
  if (!s) return null;
  if (s.offen) return "offen";
  return /** @type {any} */ (s).lage || null;
}
/** Ist der Dienst dieser Person an diesem Tag für die Oberfläche unbekannt (außerhalb des Fensters, eigenes Modell)?
 *  Dann löscht eine Aktion keine Abweichung als „Plan“, sondern speichert ausdrücklich; der Server entscheidet. */
export function schichtfolgeOffen(p, d) {
  if (schichtmodellWirkungAktiv()) return false;
  const s = serverFolgeAm(p, d);
  return !!(s && s.offen);
}
/** Folgt die Person nach ihren Zuordnungen immer dem Betriebsmodell (kein Feld, leer oder genau eine unbefristete
 *  Zuordnung „betrieb“)? Dann rechnet jede Oberfläche ihren Dienst selbst richtig. */
export function folgtNurBetriebsmodell(p) {
  const z = p ? p[ZUORDNUNG_FELD] : undefined;
  if (!Array.isArray(z) || !z.length) return true;
  return z.length === 1 && !!z[0] && typeof z[0] === "object" && z[0].modellId === BETRIEB_MODELL
    && (z[0].gueltigAb === null || z[0].gueltigAb === undefined) && (z[0].gueltigBis === null || z[0].gueltigBis === undefined);
}

/**
 * Welche Felder ändern bei Planwirkung die Planrechnung mittelbar (Auslöser der Schutzrechnung, schutzdurchsetzung.mjs)?
 * AUS: keine — die Modelle wirken nicht, die Nachrechnung bleibt wie bisher. AN: die Modelldefinitionen am Betrieb und
 * die Zuordnungen an der Person. Eine Stelle, damit der Auslöser die Felder nicht selbst nennt.
 * @returns {{ betrieb: string[], person: string[] }}
 */
export function schichtmodellPlanfelder() {
  return schichtmodellWirkungAktiv() ? { betrieb: [...WIRKUNG_FELDER.betrieb], person: [...WIRKUNG_FELDER.person] } : { betrieb: [], person: [] };
}

/**
 * Anzeigen je Einheit (Aushang, Monatsplan, Lagebild) zeigen die Folge der Einheit — das Betriebsmodell. Wie viele
 * Personen dieser Einheit folgen an mindestens einem der Tage nicht dem Betriebsmodell (eigenes Modell, Lücke nach Q5,
 * Klärung)? Planwirkung AUS: 0 ohne jede Rechnung (Anzeige wörtlich wie bisher). Nur eine Zahl, keine Namen.
 * @param {any} m Betrieb
 * @param {any} eid Einheit
 * @param {string[]} tage JJJJ-MM-TT
 */
export function abweichendVomBetriebsmodell(m, eid, tage) {
  if (!m || !Array.isArray(tage)) return 0;
  if (!schichtmodellWirkungAktiv()) {
    if (serverFolge === null) return 0;                                       // AUS: ohne jede Rechnung
    /* Teilrollen (W201 P2-29 B): Die Angabe nennt alle Personen einheitlich; gezählt wird nach dem Dienst — eine Lage-Art
       (kein Modell, Klärung) oder ein roher Dienst ungleich der Folge der Einheit. „offen“ (außerhalb des Fensters) gilt für
       alle gleich und zählt nicht; ebenso Tage ohne Angabe (null). Nur eine Zahl, keine Namen. */
    let t = 0;
    for (const p of liste(m.personen)) {
      if (!serverFolge.personen.has(String(p.id))) continue;
      if (tage.some((d) => {
        if (!imDienst(p, d) || einheitAm(p, d) !== eid) return false;
        const s = serverFolgeAm(p, d);
        if (!s || s.offen) return false;
        if (/** @type {any} */ (s).lage) return true;
        return (s.roh || null) !== (einheitDienst(m, eid, d) || null);
      })) t++;
    }
    return t;
  }
  let n = 0;
  for (const p of liste(m.personen)) {
    if (!Array.isArray(p[ZUORDNUNG_FELD]) || !p[ZUORDNUNG_FELD].length) continue;            // implizit: Betriebsmodell
    for (const d of tage) {
      if (!schichtmodellWirkungAm(d, m) || !imDienst(p, d) || einheitAm(p, d) !== eid) continue;   // vor dem Stichtag: Betriebsmodell
      const l = schichtmodellLageAm(m, p, d);
      if (l.art === "ohne" || (l.art === "dienst" && l.quelle === "betrieb")) continue;
      n++;
      break;
    }
  }
  return n;
}

/** Höchstzahl der Tage je Person in schichtmodellKlaerungen (technische Grenze, etwa zehn Jahre). */
const KLAERUNG_TAGE_MAX = 3700;
/**
 * Klärungsfälle der Modellzuordnung in einem Zeitraum (unabhängig vom Schalter): Tage, an denen für eine Person im
 * Schichtdienst kein Modell eindeutig gilt („uneindeutig“) oder die gespeicherte Zuordnung fehlerhaft ist („ungueltig“).
 * „keine“ (Q5) ist kein Klärungsfall. Nur Kennungen; höchstens `grenze` Einträge (danach `begrenzt`).
 * P2-27 (Stichtag): Tage vor dem Stichtag rechnen mit der Betriebsfolge — dort gibt es nichts zu klären; der Zeitraum
 * beginnt deshalb frühestens am Stichtag (`ab`, Vorgabe der gesetzte Stichtag; null = keine Grenze).
 * @returns {{ faelle: { personId: string, datum: string, art: string, zuordnungIds?: any[], grund?: string }[], begrenzt: boolean }}
 */
export function schichtmodellKlaerungen(m, von, bis, grenze = 500, ab = schichtmodellStichtag(m)) {
  const faelle = [];
  if (schichtmodellGesperrt(m)) return { faelle, begrenzt: false };   // M-6: gesperrter Betrieb — keine Wirkung, nichts zu klären
  if (stichtagGueltig(ab) && typeof von === "string" && von < ab) von = ab;
  for (const p of liste(m && m.personen)) {
    if (!Array.isArray(p[ZUORDNUNG_FELD]) || !p[ZUORDNUNG_FELD].length) continue;      // implizit: nie Klärung
    let n = 0;
    for (let d = von; d <= bis; d = addDays(d, 1)) {
      if (++n > KLAERUNG_TAGE_MAX) return { faelle, begrenzt: true };       // Zeitraum ohne Grenze: nie endlos rechnen
      if (!imDienst(p, d)) continue;
      const l = schichtmodellLageAm(m, p, d);
      if (l.art !== "uneindeutig" && l.art !== "ungueltig") continue;
      if (faelle.length >= grenze) return { faelle, begrenzt: true };
      faelle.push({ personId: String(p.id), datum: d, art: l.art, ...(l.zuordnungIds ? { zuordnungIds: l.zuordnungIds } : { grund: l.grund }) });
    }
  }
  return { faelle, begrenzt: false };
}

/** Fehlt der Eintritt ausdrücklich (null oder leer, wie ihn Import und Einzelanlage seit IMP-1 anlegen)?
 *  Ein Bestand ganz ohne Feld (undefined, Altbestand vor IMP-1) zählt nicht dazu. */
export const eintrittFehlt = (p) => !!p && (p.eintritt === null || p.eintritt === "");
/** Ist die Person an diesem Tag im Beschäftigungsverhältnis?
 *  Datenreview PR #130 (1): Eintritt null/leer ergibt keine rückwirkende Beschäftigung — die Person ist an
 *  keinem Tag im Dienst (kein Soll, kein Ist, kein Plan, keine Abschlusslücke), bis ein Datum gesetzt ist. */
export function imDienst(p, d) {
  if (p.eintritt === null || p.eintritt === "") return false;
  if (p.eintritt && d < p.eintritt) return false;
  if (p.austritt && d > p.austritt) return false;
  if (inLuecke(p, d)) return false;
  return p.status !== "gesperrt";
}
/**
 * Beschäftigt an irgendeinem Tag von–bis (beide einschließlich)? Dieselben Regeln wie imDienst: ohne Eintritt (null/leer)
 * nie, gesperrt nie, Eintritt unbekannt (undefined, Altbestand) von Anfang an. Für Zeitraumansichten (Jahr, Monat):
 * Eintritt oder Austritt mitten im Zeitraum gehören dazu (W1-Livelauf 2026-12-03, Befunde 3/4).
 * @param {any} p @param {string} von @param {string} bis
 */
export function imDienstZeitraum(p, von, bis) {
  if (p.eintritt === null || p.eintritt === "") return false;
  if (p.eintritt && p.eintritt > bis) return false;
  if (p.austritt && p.austritt < von) return false;
  if (lueckeUeber(p, von, bis)) return false;
  return p.status !== "gesperrt";
}
/**
 * Einheiten, denen die Person an einem Beschäftigungstag im Zeitraum angehört (einheitAm am ersten Beschäftigungstag,
 * dazu jeder Wechsel bis zum letzten). Ohne Beschäftigung im Zeitraum: leer.
 * @param {any} p @param {string} von @param {string} bis @returns {string[]}
 */
export function einheitenImZeitraum(p, von, bis) {
  if (!imDienstZeitraum(p, von, bis)) return [];
  const anfang = p.eintritt && p.eintritt > von ? p.eintritt : von;
  const ende = p.austritt && p.austritt < bis ? p.austritt : bis;
  const ids = new Set();
  const erste = einheitAm(p, anfang);
  if (erste) ids.add(erste);
  if (Array.isArray(p.zugehoerigkeit)) {
    for (const z of p.zugehoerigkeit) {
      if (z && typeof z === "object" && z.ab && z.ab > anfang && z.ab <= ende && z.einheitId) ids.add(z.einheitId);
    }
  }
  return [...ids];
}
/**
 * Der Dienst einer Person an einem Tag aus Sicht des Servers: Abweichung,
 * sonst Schichtfolge der Einheit mit Teilzeit; an einem Tag mit Abwesenheit
 * oder außerhalb des Beschäftigungsverhältnisses keiner. Posten (Dienstarten,
 * die aus einem Gruppendienst besetzt werden) rechnet nur die Oberfläche.
 */
export function dienstAm(m, p, d) {
  if (!imDienst(p, d)) return null;
  const ab = m.abweichungen && typeof m.abweichungen === "object" ? m.abweichungen[`${p.id}|${d}`] : undefined;
  let basis;
  if (ab !== undefined) basis = ab === "-" || ab === "" || ab === null ? null : ab;
  else basis = planDienst(m, p, d);                       // Schichtfolge (IMP-6: bei Planwirkung das zugeordnete Modell)
  if (!basis) return null;
  const abws = m.abwesenheiten;
  if (Array.isArray(abws)) {
    const pid = String(p.id);
    for (let i = 0; i < abws.length; i += 1) {
      const a = abws[i];
      if (a && typeof a === "object" && String(a.personId) === pid && a.von <= d && a.bis >= d) return null;
    }
  }
  return basis;
}

/* ------------------------------------------------------------------------
   DIE PRÜFUNG EINER EINTEILUNG
   ------------------------------------------------------------------------ */
const SCHUTZ_QUELLE_NEUTRAL = "Schutzvorschrift oder Einsatzregel für diese Person";
const SCHUTZ_QUELLE_EINSCHRAENKUNG = "Schutzvorschrift oder Einsatzeinschränkung für diese Person";
/** Rufbereitschaft: keine Arbeitszeit, solange kein Einsatz erfasst ist. */
export const rufbereitschaft = ruhezeitAusgenommen;   // eine Funktion für alle Ruhezeitprüfungen (regelwerk.mjs)
const stufeVon = (regel, sonst) => (BEFUND_KATALOG[regel] && BEFUND_KATALOG[regel].stufe) || sonst;

/**
 * Die Befunde der Einteilung von Person p in Dienstart da am Tag d.
 * @param {any} m Betrieb (Dienstarten, Qualifikationen, Kompetenzen, Einstellungen)
 * @param {any} p Person (Rohdaten)
 * @param {any} da Dienstart mit start/ende
 * @param {string} d Tag JJJJ-MM-TT
 * @param {{ dienstAm: (p: any, d: string) => any, alleinOhnePartner: (p: any, d: string, daId: any) => boolean, heute: string,
 *   branchen?: { personenImDienst: (d: string, daId: any) => any[], personenImDienstBasis?: (d: string, daId: any) => any[], module?: readonly any[], verbindlich?: boolean, nachtraege?: (m: any) => any, vorab?: any },
 *   eingefroren?: (p: any, d: string) => boolean, vorgemerkt?: (p: any, d: string) => boolean, daById?: Map<any, any>,
 *   vorher?: { dienstAm: (p: any, d: string) => any, art: (id: any) => any } }} k  vorher: Plan vor der Änderung (Server;
 *   ohne Angabe gilt dienstAm). eingefroren: Tag in einem abgeschlossenen Zeitraum (dort kein neuer Befund
 *   ruhezeitGeteilt; ohne Angabe: keiner abgeschlossen)
 * @returns {{ regel: string, stufe: string, text: string, quelle: string, art: string, offen?: boolean, neutral?: boolean,
 *   tag?: string, stunden?: number, entspricht?: string, ausgleichFehlt?: string }[]}
 */
export function einteilungsBefunde(m, p, da, d, k) {
  const g = [];
  const push = (regel, text, quelle, art, stufe) => g.push({ regel, stufe: stufe || stufeVon(regel, "achtung"), text, quelle, art: art || "regel" });
  const e = (p.einschraenkungen && typeof p.einschraenkungen === "object") ? p.einschraenkungen : {};
  const einst = m.einstellungen || {};
  if (!imDienst(p, d)) push("bestand", "nicht im Bestand", "Beschäftigungsverhältnis", "bestand");
  /* Die eine Schutzprüfung: hart → „schutz" (sperrt), weich → „schutzWeich",
     nicht bewertbar → „schutzOffen". Den Grund einer neutralen Einsatzregel
     nennt der Befund nie. */
  for (const b of schutzEinsatz(p, da, d, einst)) {
    const quelle = b.neutral ? SCHUTZ_QUELLE_NEUTRAL : b.regel;
    g.push({ regel: b.sperrt ? "schutz" : b.offen ? "schutzOffen" : b.hinweis ? "schutzHinweis" : "schutzWeich", stufe: b.stufe, text: b.text, quelle,
      art: "schutz", offen: b.offen, neutral: b.neutral, hinweis: b.hinweis });
  }
  if (e.keineNacht && nachtAnteil(da, einst) >= nachtschwelle(einst))
    push("keineNacht", "keine Nachtdienste zugelassen", SCHUTZ_QUELLE_EINSCHRAENKUNG, "schutz");
  /* Verbindliche Qualifikationen: gesetzlich → Rechtsverstoß, betrieblich → Achtung. */
  if (da.form !== "ruf") {
    let land;                                                                // erst, wenn eine Qualifikation sperren kann
    for (const q of (Array.isArray(m.qualifikationen) ? m.qualifikationen : [])) {
      if (!q || typeof q !== "object" || !q.harteSperre) continue;
      if (land === undefined) land = landFuerEinheit(m, einheitAm(p, d));
      const v = sperreWirkt(m, q, land);
      if (!v || qualGueltig(m, p, q.id, k.heute)) continue;
      push(v.gesetzlich ? "qualifikationGesetzlich" : "qualifikationBetrieblich",
        `${q.name} fehlt oder ist abgelaufen — ${v.gesetzlich ? v.label : v.label + ", keine Rechtsvorschrift"}`,
        q.grundlage || v.label, "qualifikation", v.gesetzlich ? "recht" : "achtung");
    }
  }
  /* § 34a GewO: nur Bewachungsaufgaben, Nachweise gültig am Tag der Einteilung (server/lib/s34a.mjs). */
  const bew = s34aFehlt(m, p, da, (qid) => qualGueltig(m, p, qid, d));
  if (bew) push(S34A_REGEL, `Für die Bewachungsaufgabe fehlt: ${bew.fehlt.join("; ")}${bew.offen ? " (Dienstart noch nicht eingeordnet, gilt als Bewachungsaufgabe)" : ""}`,
    "§ 34a Abs. 1a GewO", "qualifikation", "recht");
  /* Kompetenzen, die diese Dienstart voraussetzt (Einweisung je Gerät). */
  for (const f of fehlendeKompetenzen(m.kompetenzen, p.kompetenzNachweise, da.id, d,
    (bmId) => { const bm = liste(m.betriebsmittel).find((x) => x.id === bmId); return bm ? bm.name : null; }))
    push("kompetenz", f.text, "§ 4 MPBetreibV / § 12 BetrSichV", "kompetenz");
  /* Ruhezeit vor und nach dem Dienst (zwei Tage in jede Richtung).
     Rufbereitschaft ist keine Arbeitszeit (form „ruf“, Nutzerentscheidung
     WP-22; seit 2026-11-29 nur die Form, ein Merker allein nicht): Sie
     unterbricht keine Ruhezeit und braucht keine. Tatsächliche Einsätze aus
     einer Rufbereitschaft kennt die Planung nicht.
     Zeitumstellung (2026-11-29): Ruhe wie die Planprüfung (befunde.mjs) mit
     uhrversatz — im März ist die Nacht eine Stunde kürzer, im Oktober länger,
     als die Uhr zeigt. Vorher rechnete die Sperre nach der Uhr.
     Geteilter Dienst (Betreiberentscheidung 12.12.2026, Abschnitt 3): EINE Rechnung für alle Wege — ruhezeitStunden
     (regelwerk.mjs) ab dem Ende des LETZTEN Abschnitts bis zum Beginn des nächsten Dienstes, über Mitternacht und mit
     Zeitumstellung. Die Folge ist zweigeteilt, damit Bestandspläne nicht blockieren (Commit ff9712c8):
     - reicht die Ruhe schon ab dem ersten Abschnitt nicht, bleibt es bei ruhezeitGesetz/ruhezeitBetrieb (wie bisher);
     - fehlt sie nur wegen des zweiten Abschnitts, entsteht ruhezeitGeteilt (unter 11 h, Stufe recht) bzw.
       ruhezeitGeteiltBetrieb (unter der strengeren Vorgabe, Achtung): deutliche, begründete Warnung mit Bestätigung im
       Warndialog, keine Sperre — der Server setzt beide beim Speichern nicht durch (nicht in SERVER_REGELN), so dass
       gewöhnliche Bearbeitungen und Änderungen bestehender Dienstarten nicht abgewiesen werden. Vorschläge schließen
       beide aus (hindertVorschlag), die Selbstplanung sperrt (selbstplanung.js), die Planfreigabe zählt sie
       (ruhezeit-freigabe.mjs). In abgeschlossenen Zeiträumen (k.eingefroren) entsteht dieser Befund nicht. */
  /* Je Regel höchstens ein Befund; erst der gesetzliche Verstoß beendet die Suche — ein milderer Befund zu einem
     Nachbartag verdeckt sonst den sperrenden zum anderen. */
  let ruheGemeldet = null;
  const daLookup = k && k.daById ? (id) => k.daById.get(id) : (id) => findeNachId(m.dienstarten, id);
  const daRuf = rufbereitschaft(da);
  const dNrRuhe = daRuf ? NaN : tagNr(d);
  for (let oi = 0; oi < (daRuf ? 0 : 4); oi++) {
    const off = RUHE_OFFSETS[oi];
    const dd = Number.isInteger(dNrRuhe) ? tagAus(dNrRuhe + off) : addDays(d, off);
    const id = k.dienstAm(p, dd);
    if (!id) continue;
    const other = daLookup(id);
    if (!other || !other.start || !other.ende || rufbereitschaft(other)) continue;
    const [tagDavor, davor, danach] = off < 0 ? [dd, other, da] : [d, da, other];
    const ruhe = ruhezeitStunden(tagDavor, davor, danach, Math.abs(off));
    const rs = ruhezeitStufe(ruhe, einst.ruhezeit, p, tagDavor);
    if (!rs) continue;
    if (!ruheGemeldet) ruheGemeldet = new Set();
    const lage = ruhezeitLageFuer(einst.ruhezeit, p, tagDavor);
    const zusatz = lage.hinweis && lage.angehoben !== "jugendschutz" ? ` — ${lage.hinweis}` : "";
    const jugendVerletzt = lage.jugendlich && rs === "recht";
    const erster = davor.zweiterAbschnitt ? ruhezeitStunden(tagDavor, { ...davor, zweiterAbschnitt: null }, danach, Math.abs(off)) : ruhe;
    if (ruhezeitStufe(erster, einst.ruhezeit, p, tagDavor) === rs || jugendVerletzt) {
      let ausgleichFehlt = "";   // § 5 Abs. 2: Sperre nur, weil der Ausgleich fehlt — das sagt der Befund dazu
      const tagDanach = off < 0 ? d : dd;
      const abs2Ausgeschlossen = abs2PersonAusgeschlossen(p, tagDavor) || abs2PersonAusgeschlossen(p, tagDanach);
      /* § 5 Abs. 2 ArbZG (Entscheidung 12.12.2026 ab 19:00, Abschnitt 2): Bei hinterlegter Ausnahme, höchstens einer
         Stunde Verkürzung und erfülltem oder eingeplantem Ausgleich (mit dieser Einteilung gerechnet) hebt die Ausnahme
         die Sperre auf — es bleibt ein bestätigungspflichtiger Befund (ruhezeitAbs2). Sonst bleibt die Sperre.
         Für Jugendliche (< 18) gilt § 5 Abs. 2 ArbZG nie (E7.2: 12 h bleiben hart). */
      if (rs === "recht" && !lage.jugendlich && istAbs2Verkuerzung(ruhe) && !ruheGemeldet.has(ABS2_REGEL) && !abs2Ausgeschlossen) {
        const a2 = abs2Lage(einst, (t) => (t === d ? da.id : k.dienstAm(p, t)), (id) => daLookup(id),
          tagDanach, typeof k.heute === "string" ? k.heute : abs2Heute());
        if (a2 && a2.erfuellt) {
          ruheGemeldet.add(ABS2_REGEL);
          g.push({ regel: ABS2_REGEL, stufe: "achtung", art: "ruhezeit", quelle: "§ 5 Abs. 2 ArbZG",
            text: `Ruhezeit ${n1(Math.max(0, ruhe))} h zum Dienst am ${fKurz(dd)} — verkürzt nach § 5 Abs. 2 ArbZG, Ausgleich ${a2.zustand === "erfuellt" ? "erfüllt" : "geplant"} (Ruhe bis ${fKurz(/** @type {string} */ (a2.ausgleich))})${zusatz}`,
            zustand: a2.zustand, ausgleich: a2.ausgleich });
          /* Die Ausnahme hebt nur die gesetzliche Elf-Stunden-Sperre auf. Eine strengere Vorgabe von Tarif oder Betrieb
             (über 11 h) bleibt daneben bestehen und wird gemeldet wie ohne Ausnahme (ruhezeitBetrieb, Achtung). */
          if (lage.stunden > RUHEZEIT_GESETZ && !ruheGemeldet.has("ruhezeitBetrieb")) {
            ruheGemeldet.add("ruhezeitBetrieb");
            push("ruhezeitBetrieb", `Ruhezeit ${n1(Math.max(0, ruhe))} h zum Dienst am ${fKurz(dd)} — unter der Vorgabe von ${n1(lage.stunden)} h${zusatz}`,
              `Ruhezeit ${n1(lage.stunden)} h laut Tarif oder Betrieb`, "ruhezeit", "achtung");
          }
          continue;
        }
        if (a2 && a2.zustand) ausgleichFehlt = `Ausgleich nach § 5 Abs. 2 ArbZG fehlt (keine freie Ruhezeit ab 12 h im Kalendermonat oder in vier Wochen, Frist ${a2.zustand === "versaeumt" ? "war" : "bis"} ${fKurz(/** @type {string} */ (a2.fristende))})`;
      }
      const regel = rs === "recht" ? "ruhezeitGesetz" : "ruhezeitBetrieb";
      if (ruheGemeldet.has(regel)) continue;
      ruheGemeldet.add(regel);
      const ruheText = Number.isFinite(ruhe)
        ? `Ruhezeit ${n1(Math.max(0, ruhe))} h zum Dienst am ${fKurz(dd)}`
        : `Ruhezeit nicht berechenbar (ungültige Dienstzeit) zum Dienst am ${fKurz(dd)}`;
      const jugendZusatz = jugendVerletzt
        ? ` — für Jugendliche (< 18) gelten mindestens ${JUGEND_FREIZEIT_STUNDEN} h ununterbrochene Freizeit`
        : "";
      push(regel, `${ruheText}${jugendZusatz}${zusatz}${ausgleichFehlt ? ` — ${ausgleichFehlt}` : ""}`,
        jugendVerletzt ? "§ 13 JArbSchG" : rs === "recht" ? "§ 5 ArbZG" : `Ruhezeit ${n1(lage.stunden)} h laut Tarif oder Betrieb`, "ruhezeit", rs);
      if (ausgleichFehlt) Object.assign(g[g.length - 1], { ausgleichFehlt });
      if (regel === "ruhezeitGesetz") break;
      continue;
    }
    if (typeof k.eingefroren === "function" && k.eingefroren(p, off < 0 ? d : dd)) continue;   // abgeschlossen: unverändert
    const geteiltRegel = rs === "recht" ? RUHE_GETEILT : RUHE_GETEILT_BETRIEB;
    if (ruheGemeldet.has(geteiltRegel)) continue;
    ruheGemeldet.add(geteiltRegel);
    const geteiltText = Number.isFinite(ruhe)
      ? `Ruhezeit ${n1(Math.max(0, ruhe))} h zum Dienst am ${fKurz(dd)}`
      : `Ruhezeit nicht berechenbar (ungültige Dienstzeit) zum Dienst am ${fKurz(dd)}`;
    g.push({ regel: geteiltRegel, stufe: rs,
      text: `${geteiltText} — geteilter Dienst: gerechnet ab Ende des letzten Abschnitts am ${fKurz(tagDavor)}${zusatz}`,
      quelle: rs === "recht" ? "§ 5 Abs. 1 ArbZG" : `Ruhezeit ${n1(lage.stunden)} h laut Tarif oder Betrieb`, art: "ruhezeit",
      tag: dd, stunden: ruhe, entspricht: rs === "recht" ? "ruhezeitGesetz" : "ruhezeitBetrieb" });
  }
  /* § 5 Abs. 2 ArbZG: Nimmt diese Einteilung einer anderen Verkürzung ihren Ausgleich? Sonst würde sie still „offen“. */
  {
    const art = (id) => (id === da.id ? da : daLookup(id));
    const vorher = k.vorher || { dienstAm: k.dienstAm, art: daLookup };
    const heute = typeof k.heute === "string" ? k.heute : abs2Heute();
    const weg = abs2Entfaellt(einst, p, { dienstId: (t) => vorher.dienstAm(p, t), art: vorher.art },
      { dienstId: (t) => (t === d ? da.id : k.dienstAm(p, t)), art }, d, heute);
    if (weg.length) g.push({ regel: ABS2_ENTFAELLT_REGEL, stufe: "achtung", art: "ruhezeit", quelle: "§ 5 Abs. 2 ArbZG",
      text: weg.map((w) => `Ausgleich entfällt: Die Ruhe bis ${fKurz(w.ausgleich)} gleicht die verkürzte Ruhezeit am ${fKurz(w.verkuerzt)} nicht mehr aus — `
        + `Ausgleich ${w.zustand === "versaeumt" ? "versäumt" : "offen"}, Frist ${w.zustand === "versaeumt" ? "war" : "bis"} ${fKurz(w.fristende)}`).join("; ") });
  }
  /* Dienste je Woche: Montag bis Sonntag, der geprüfte Tag nicht doppelt gezählt. `k.vorgemerkt` (wahlweise, Selbstplanung):
     Tage, die noch nicht im Plan stehen, aber schon belegt sind; ein Tag mit beidem zählt einmal. */
  if (e.maxDiensteWoche) {
    const mo = montag(d);
    let n = 0;
    for (let i = 0; i < 7; i++) { const t = addDays(mo, i); if (t !== d && (k.dienstAm(p, t) || (k.vorgemerkt && k.vorgemerkt(p, t)))) n++; }
    if (n >= e.maxDiensteWoche) {
      /* Nur ausdrücklich als rein betrieblich gekennzeichnet: warnt (Leitung mit Begründung); sonst sperrt sie. */
      if (e.maxDiensteWocheBetrieblich === true)
        push("maxDiensteWocheBetrieb", `betriebliche Höchstzahl: bereits ${n} von ${e.maxDiensteWoche} Diensten in der Woche`, "Höchstzahl des Betriebs für diese Person");
      else push("maxDiensteWoche", `bereits ${n} von ${e.maxDiensteWoche} Diensten in der Woche`, SCHUTZ_QUELLE_EINSCHRAENKUNG, "schutz");
    }
  }
  /* Alleindienst: im Dienst braucht es jemanden ohne diese Einschränkung. */
  if (e.keinAlleindienst && k.alleinOhnePartner(p, d, da.id))
    push("keinAlleindienst", "darf nicht allein eingeteilt werden", SCHUTZ_QUELLE_EINSCHRAENKUNG, "schutz");
  /* Lange Dienste (Nutzerentscheidung, WP-22): automatisch erlaubt — ein
     Dienst über zehn Stunden ist nur ein Hinweis (Katalog: Stufe hinweis),
     keine Bestätigung, kein Protokoll. Ob ein Tarifvertrag oder eine
     Betriebsvereinbarung nach § 7 ArbZG die Verlängerung trägt, verantwortet
     der Betrieb. Rufbereitschaft zählt nicht. */
  if (!rufbereitschaft(da) && dauerAm(d, da) > HOECHST_TAG)   // mit Zeitumstellung (2026-11-29), wie die Planprüfung
    push("tagesgrenze", `Dienst über ${n1(HOECHST_TAG)} Stunden (${n1(dauerAm(d, da))} h) — zulässig nur mit Regelung nach § 7 ArbZG`, "§ 3, § 7 ArbZG", "tagesgrenze");
  /* Branchenmodule (WP-19, Andockpunkt A2): nur aktive Module, nur wenn der
     Aufrufer die Besetzung des Dienstes kennt (die Oberfläche). Befundart
     „branche": Hinweis, sperrt nie. Die Nachrechnung des Servers reicht
     k.branchen nicht herein und bleibt dadurch so schnell wie vorher. */
  if (k.branchen && typeof k.branchen.personenImDienst === "function") {
    const bAktiv = k.branchen.vorab && k.branchen.vorab.aktivByM && k.branchen.module === undefined
      && typeof k.branchen.nachtraege !== "function" ? k.branchen.vorab.aktivByM.get(m) : null;
    const branchenLeer = branchenAktivLeer(bAktiv, da);
    if (!branchenLeer) {
      for (const b of branchenBefunde(m, da, d, { ...k.branchen, person: p, dienstAm: k.dienstAm, qualGueltig, einheitAm, heute: k.heute })) g.push(b);
    }
  }
  return g;
}

/** Mindestbesetzung einer Dienstart an einem Tag — ohne Feiertagsanhebung (die rechnet die Oberfläche). */
export function mindestOhneFeiertag(da, d) {
  const md = da && da.mindest;
  if (!md || typeof md !== "object") return 0;
  const w = dow(d);
  const wert = w === 6 ? md.so : w === 5 ? md.sa : w === 4 ? md.fr : md.mo_do;
  return Number(wert) || 0;
}

/* ------------------------------------------------------------------------
   OFFENE SCHUTZKONFLIKTE (Nachprüfung 948a4ba A2; Nachtrag WP-22b)

   Künftige Einteilungen, denen eine harte Schutz- oder Einsatzregel der
   Person widerspricht — dazu die Einschränkung „keine Nacht“ mit dem
   Nachtfenster des Betriebs (dieselbe Quelle wie die Einsatzregel
   keinNachtdienst der Schichtverantwortung und keineNacht des Servers).
   Die Oberfläche rechnet sie im Hauptthread: deshalb ein Generator, der
   nach höchstens SCHUTZKONFLIKT_HAEPPCHEN_MS nachgibt, und Abweichungen je
   Person einmal vorindiziert. Schichtfolge ein Jahr voraus, ausdrückliche
   Einteilungen ohne Grenze.
   ------------------------------------------------------------------------ */
export const SCHUTZKONFLIKT_HAEPPCHEN_MS = 12;

/**
 * @param {any} m Betrieb
 * @param {{ heute: string, dienstAm: (p: any, d: string) => any, abwesend?: (p: any, d: string) => boolean, tageVoraus?: number }} k
 *   dienstAm: Kennung des Dienstes am Tag (Oberfläche: personTag)
 * @returns {Generator<void, Map<string, { person: any, datum: string, da: any }>, void>}
 */
export function* schutzkonflikteSchritte(m, k) {
  const aus = new Map();
  const d0 = k.heute;
  const bis = addDays(d0, k.tageVoraus || 365);
  const einst = (m && m.einstellungen) || {};
  const keineNacht = (p) => !!(p.einschraenkungen && typeof p.einschraenkungen === "object" && p.einschraenkungen.keineNacht === true);
  const relevant = liste(m && m.personen).filter((p) => p.mutterschutz || keineNacht(p)
    || (Array.isArray(p.planungsregeln) && p.planungsregeln.some((r) => r && r.hart))
    || (() => { const a = alterFuerPerson(p, d0); return a !== null && a < 19; })());
  /* Relevanzfilter: Alter unter 19 (Tage / 365,25) ist bewusst eine Obermenge von „unter 18“ (Jugendschutz) —
     er spart nur Personen, die sicher nicht betroffen sind; die Regel selbst prüft schutzEinsatz mit dem genauen Alter. */
  if (!relevant.length) return aus;
  const ids = new Set(relevant.map((p) => String(p.id)));
  /* Abweichungen je Person: ein Durchlauf statt eines Schlüssels je Person und Tag. */
  const abw = new Map();
  const quelle = m.abweichungen && typeof m.abweichungen === "object" ? m.abweichungen : {};
  /* Nachtrag WP-22b (Review HOCH 1): dichter prüfen — im Vorindex je 16
     Schlüssel, danach je Tag; vorher je 64 bzw. je 4 Tage. */
  let t = performance.now();
  let n = 0;
  const zeitUm = () => performance.now() - t > SCHUTZKONFLIKT_HAEPPCHEN_MS;
  for (const key in quelle) {
    if ((++n & 15) === 0 && zeitUm()) { yield; t = performance.now(); }
    const i = key.lastIndexOf("|");
    const pid = key.slice(0, i);
    if (!ids.has(pid)) continue;
    if (!abw.has(pid)) abw.set(pid, []);
    abw.get(pid).push(key.slice(i + 1));
  }
  const daNach = new Map(liste(m.dienstarten).map((x) => [String(x.id), x]));
  const schwelle = nachtschwelle(einst);
  const nachtCache = new Map();
  const istNachtDa = (da) => {
    let v = nachtCache.get(da);
    if (v === undefined) { v = nachtAnteil(da, einst) >= schwelle; nachtCache.set(da, v); }
    return v;
  };
  const pruefe = (p, d) => {
    if (!imDienst(p, d) || (k.abwesend && k.abwesend(p, d))) return;
    const id = k.dienstAm(p, d);
    if (!id) return;
    const da = daNach.get(String(id));
    if (!da || !da.start || !da.ende) return;
    if (schutzEinsatz(p, da, d, einst).some((b) => b.sperrt)
      || (keineNacht(p) && istNachtDa(da)))
      aus.set(`${p.id}|${d}`, { person: p, datum: d, da });
  };
  for (const p of relevant) {
    for (let d = d0; d <= bis; d = addDays(d, 1)) {
      pruefe(p, d);
      if (zeitUm()) { yield; t = performance.now(); }
    }
    for (const d of abw.get(String(p.id)) || []) {
      if (d <= bis) continue;
      pruefe(p, d);
      if (zeitUm()) { yield; t = performance.now(); }
    }
  }
  return aus;
}

export const SCHUTZKONFLIKT_ENTPRELLUNG_MS = 250;

/**
 * Rechnung entprellt starten und in Häppchen ausführen (Oberfläche; als
 * Funktion, damit Verzögerung und Häppchen ohne Browser prüfbar sind).
 * Zurück kommt die Abbruchfunktion; nach ihr wird nichts mehr gemeldet.
 * @param {any} m
 * @param {Parameters<typeof schutzkonflikteSchritte>[1]} k
 * @param {(ergebnis: Map<string, any>) => void} fertig
 * @param {{ verzoegerungMs?: number, timer?: typeof setTimeout, aufraeumen?: typeof clearTimeout }} [opt]
 */
export function planeSchutzkonflikte(m, k, fertig, opt = {}) {
  const timer = opt.timer || setTimeout, aufraeumen = opt.aufraeumen || clearTimeout;
  let vorbei = false;
  const uhr = timer(() => {
    const it = schutzkonflikteSchritte(m, k);
    const weiter = () => {
      if (vorbei) return;
      const r = it.next();
      if (r.done) fertig(r.value); else timer(weiter, 0);
    };
    weiter();
  }, opt.verzoegerungMs === undefined ? SCHUTZKONFLIKT_ENTPRELLUNG_MS : opt.verzoegerungMs);
  return () => { vorbei = true; aufraeumen(uhr); };
}

/** Synchron zu Ende rechnen (Prüfungen). */
export function schutzkonflikteSofort(m, k) {
  const it = schutzkonflikteSchritte(m, k);
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}
