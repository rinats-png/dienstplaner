/* ==========================================================================
   REGELWERK

   Ruhezeiten, Höchstarbeitszeit, Dienstserien und der Ausgleichszeitraum —
   der Teil, bei dem ein Fehler unmittelbar rechtliche Folgen hat. Bis hierher
   steckte er mitten in einer Datei mit über achtzehntausend Zeilen, ohne
   einen einzigen Test.

   Diese Datei enthält nur reine Funktionen: Eingabe rein, Ergebnis raus,
   kein Zustand, kein React, kein Speicher. Das ist der Grund, warum sie sich
   prüfen lässt — und der Grund, warum die Prüfungen in Millisekunden laufen.

   Was hier steht, ist die gesetzliche Untergrenze. Tarifverträge und
   Betriebsvereinbarungen können strenger sein; deren Werte kommen aus den
   Einstellungen des Betriebs und überschreiben die Vorgaben.
   ========================================================================== */
import { pad, iso, pISO, addDays, tagUTC, tagNr, tagAus, dow, toMin, dauer, zweiterAbschnittLage, ohneZeiten, NACHT_VON, NACHT_BIS, nachtMinuten, istNachtdienst, alterAm, alterFuerPerson, istMinderjaehrigAm, schutzBefunde, schutzEinsatz, EINSATZREGEL_TEXTE, regelBefunde, schutzBefundeFuer, jugendMehrschichtig } from "./schutzpruefung.mjs";
import { JUGEND_FREIZEIT_STUNDEN } from "./jarbschg13.mjs";
/* Die Schutzprüfung und ihre Zeit-Helfer stehen seit WP-11 in
   server/lib/schutzpruefung.mjs — eine Fassung für Oberfläche und Server. */
export { pad, iso, pISO, addDays, dow, toMin, dauer, NACHT_VON, NACHT_BIS, nachtMinuten, istNachtdienst, alterAm, alterFuerPerson, istMinderjaehrigAm, schutzBefunde, schutzEinsatz, EINSATZREGEL_TEXTE, regelBefunde, schutzBefundeFuer, jugendMehrschichtig, JUGEND_FREIZEIT_STUNDEN };

/* --------------------------------------------------------------------------
   DATUM UND ZEIT
   -------------------------------------------------------------------------- */

/* --------------------------------------------------------------------------
   REGELSTAND

   Ein Compliance-Werkzeug, das ein Urteil fällt, muss sagen können, nach
   welchem Stand es gerechnet hat. „Die Ruhezeit war zu kurz" ist eine
   Behauptung; „nach ArbZG in der Fassung, die diese Anwendung im September
   2026 kannte, war die Ruhezeit zu kurz" ist eine nachprüfbare Aussage.

   Deshalb trägt jede Entscheidung, die festgehalten wird — eine Änderung am
   Plan, ein Prüfbefund, ein Nachweis nach außen — diese Kennung mit. Ändert
   sich eine Vorschrift, wird die Version hochgezählt; alte Einträge behalten
   ihre und bleiben damit erklärbar.

   Die Fassung ist bewusst grob (Jahr und Monat): Sie soll sagen, welchen
   Rechtsstand die Anwendung kannte, nicht welchen Zeichenstand ihr Quelltext
   hatte. Wer es genauer braucht, findet im Protokoll den Zeitpunkt.
   -------------------------------------------------------------------------- */
export const REGELSTAND = {
  version: "2026.09",
  stand: "2026-09-09",
  /* `version` und `stand` bezeichnen den Rechtsstand, nach dem die Prüflogik
     gerechnet wird — er steht in jedem Protokolleintrag. Die Liste `quellen`
     beschreibt den Umfang. Am 22.10.2026 wurden vier Quellen nachgetragen, die
     schon in dieser Fassung wirkten (EFZG, SGB V/IX, Landesheimpersonal-
     verordnung): Die Rechenlogik ist dieselbe geblieben, nur die Liste war
     unvollständig. Deshalb wird die Version nicht hochgezählt; `quellenstand`
     hält fest, wann die Liste zuletzt vervollständigt wurde. Ändert sich
     dagegen eine Prüfregel, gilt wie bisher: neue Version. */
  quellenstand: "2026-10-22",
  /* Was in dieser Fassung geprüft wird — die Liste ist der Umfang, zu dem
     sich die Anwendung bekennt, nicht eine Liste gelesener Gesetze. */
  quellen: [
    "ArbZG §§ 3–6, 9, 11, 16",
    "ArbSchG § 3 Abs. 2 (BAG 1 ABR 22/21)",
    "BUrlG §§ 3, 7",
    "JArbSchG §§ 8, 14, 16–17",
    "MuSchG §§ 3–6",
    "MiLoG § 17",
    "PflBG §§ 1, 4",
    "PpUGV (Fassung vom 09.11.2020)",
    "GewO § 34a, BewachV",
    "MPBetreibV §§ 4, 10 · BetrSichV § 12",
    /* Nachgetragen (Oktober 2026): Diese Quellen wirkten schon in dieser
       Fassung, standen aber nicht in der Liste. Die Regeln dazu sind im
       Regelregister (src/regelregister.js) mit Fundstelle geführt; ein Test
       hält beide Seiten zusammen. */
    "EFZG § 3",
    "SGB V § 74 · SGB IX §§ 164, 207",
    "Landesheimpersonalverordnung (je Bundesland, vom Betrieb hinterlegt)",
  ],
};

/** Kurzform für Einträge, die den Stand mitführen. */
export const regelstandKennung = () => REGELSTAND.version;

export const between = (a, b) => {
  const na = tagNr(a);
  const nb = tagNr(b);
  return Number.isInteger(na) && Number.isInteger(nb) ? nb - na : Math.round((tagUTC(b) - tagUTC(a)) / 86400000);
};   // ohne Zeitzone (WP-22)
export const dim_ = (y, m) => new Date(y, m + 1, 0).getDate();
export const montag = (s) => addDays(s, -dow(s));

/** ISO-Kalenderwoche eines Datums (JJJJ-MM-TT). */
export function isoKw(datum) {
  const [j, mo, t] = String(datum).split("-").map(Number);
  const d = new Date(Date.UTC(j, mo - 1, t));
  const wt = (d.getUTCDay() + 6) % 7;            // Montag = 0
  d.setUTCDate(d.getUTCDate() - wt + 3);          // Donnerstag derselben Woche
  const erster = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d.getTime() - erster.getTime()) / 86400000 - 3 + ((erster.getUTCDay() + 6) % 7)) / 7);
}

/* --------------------------------------------------------------------------
   DIENSTE
   -------------------------------------------------------------------------- */

/** Anwesenheit von Beginn bis Ende, ohne Pausenabzug. */
export function brutto(d) {
  if (ohneZeiten(d)) return 0;
  let x = toMin(d.ende) - toMin(d.start);
  if (x <= 0) x += 1440;
  return x / 60;
}

/**
 * Lage eines Dienstes auf einer durchgehenden Minutenachse ab 2000-01-01.
 * Dadurch lassen sich Dienste über Mitternacht ohne Sonderfälle vergleichen.
 */
export function fenster(datum, d) {
  const basis = between("2000-01-01", datum) * 1440;
  if (ohneZeiten(d)) return [basis, basis];
  const start = basis + toMin(d.start);
  let ende = basis + toMin(d.ende);
  if (ende <= start) ende += 1440;
  return [start, ende];
}

/* --------------------------------------------------------------------------
   SOMMERZEIT

   Zweimal im Jahr hat der Tag nicht vierundzwanzig Stunden. In der Nacht
   zum letzten Sonntag im März springt die Uhr um zwei auf drei — der Tag
   hat dreiundzwanzig Stunden. Im Oktober zurück von drei auf zwei —
   fünfundzwanzig.

   Für einen Nachtdienst von 22 bis 6 Uhr heißt das: Er dauert in dieser
   einen Nacht sieben Stunden, nicht acht. Im Oktober neun. Gerechnet wurde
   bis hierher stur mit der Uhrzeit, also beide Male mit acht.

   Das ist keine Kleinigkeit. Ein Pflegeheim mit fünf Nachtwachen zahlt im
   Oktober jedes Jahr fünf Stunden zu wenig und im März fünf zu viel. Und
   die Ruhezeit nach § 5 ArbZG wird an derselben Stelle falsch gerechnet:
   In der Märznacht liegt zwischen Dienstende und Dienstbeginn eine Stunde
   weniger, als die Uhr zeigt.

   Die Umstellung gilt europaweit einheitlich um 01:00 UTC, in
   mitteleuropäischer Zeit also um 02:00 Ortszeit (März) beziehungsweise
   03:00 (Oktober). Gerechnet wird hier auf der Ortszeitachse, deshalb liegt
   der Sprungpunkt in beiden Fällen bei 02:00 der Ortszeit vor dem Sprung.
   -------------------------------------------------------------------------- */

/* Gemerkt je (Jahr, Monat) für ganze Jahre 2000–2999 und Monate 1–12 (Laufzeit, WP-48.7 Rest): `new Date(j, m, t)`
   löst je Aufruf die Prozesszeitzone auf (unter Windows teuer, vgl. tagUTC in schutzpruefung.mjs), und uhrsprung
   fragt das für jeden Tag jedes Dienstes zweimal. Der gemerkte Wert ist der der unveränderten Rechnung unten; das
   Ergebnis ist ein reines Kalenderdatum (Differenzialtest pruefungen/zeit-schnellweg.test.js, auch unter anderen
   Prozesszeitzonen). Alles andere rechnet wie bisher, ungemerkt. */
const LETZTER_SONNTAG = new Map();

/** Der letzte Sonntag eines Monats, als ISO-Tag. */
export function letzterSonntag(jahr, monat) {
  const merkbar = Number.isInteger(jahr) && jahr >= 2000 && jahr <= 2999 && Number.isInteger(monat) && monat >= 1 && monat <= 12;
  if (merkbar) {
    const v = LETZTER_SONNTAG.get(jahr * 16 + monat);
    if (v !== undefined) return v;
  }
  const d = new Date(jahr, monat, 0);              // letzter Tag des Monats
  d.setDate(d.getDate() - ((d.getDay() + 7) % 7)); // zurück auf Sonntag
  const ergebnis = iso(d);
  if (merkbar) LETZTER_SONNTAG.set(jahr * 16 + monat, ergebnis);
  return ergebnis;
}

/**
 * Springt an diesem Tag die Uhr? Gibt die Minuten zurück, die dem Tag
 * fehlen (−60 im März) oder die er zusätzlich hat (+60 im Oktober), sonst 0.
 */
export function uhrsprung(datum) {
  const jahr = Number(String(datum).slice(0, 4));
  if (datum === letzterSonntag(jahr, 3)) return -60;
  if (datum === letzterSonntag(jahr, 10)) return 60;
  return 0;
}

/**
 * Wie viele Minuten die Uhr zwischen zwei Punkten der Ortszeitachse
 * gesprungen ist. Beide Werte sind Minuten seit 2000-01-01 00:00 Ortszeit,
 * wie sie fenster() liefert.
 *
 * Wirkliche Dauer = (bis − von) + uhrversatz(von, bis).
 */
export function uhrversatz(von, bis) {
  if (!(bis > von)) return 0;
  let summe = 0;
  const ersterTag = Math.floor(von / 1440);
  const letzterTag = Math.floor((bis - 1) / 1440);
  for (let t = ersterTag; t <= letzterTag; t++) {
    const tag = addDays("2000-01-01", t);
    const sprung = uhrsprung(tag);
    if (!sprung) continue;
    /* Der Sprungpunkt liegt bei 02:00 Ortszeit vor dem Sprung. Er zählt
       nur, wenn er echt zwischen den beiden Punkten liegt — ein Dienst,
       der genau um 02:00 endet, ist noch nicht betroffen. */
    const punkt = t * 1440 + 120;
    if (punkt > von && punkt < bis) summe += sprung;
  }
  return summe;
}

/**
 * Bezahlte Stunden eines Dienstes an einem bestimmten Tag — mit der
 * Sommerzeit. Für alle Tage außer zweien im Jahr dasselbe wie dauer().
 */
const DAUER_AM_CACHE = new Map();
const DST_SONNTAGE = new Map();
function dstSonntage(jahr) {
  let s = DST_SONNTAGE.get(jahr);
  if (s === undefined) {
    s = [tagNr(letzterSonntag(jahr, 3)), tagNr(letzterSonntag(jahr, 10))];
    DST_SONNTAGE.set(jahr, s);
  }
  return s;
}
const MONATSTAGE_RW = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const ziffRW = (c) => c >= 48 && c <= 57;
export function dauerAm(datum, d) {
  if (d && !d.zweiterAbschnitt && typeof d.start === "string" && typeof d.ende === "string") {
    if (typeof datum === "string" && datum.length === 10 && datum.charCodeAt(4) === 45 && datum.charCodeAt(7) === 45) {
      const c0 = datum.charCodeAt(0), c1 = datum.charCodeAt(1), c2 = datum.charCodeAt(2), c3 = datum.charCodeAt(3);
      const c5 = datum.charCodeAt(5), c6 = datum.charCodeAt(6), c8 = datum.charCodeAt(8), c9 = datum.charCodeAt(9);
      if (ziffRW(c0) && ziffRW(c1) && ziffRW(c2) && ziffRW(c3) && ziffRW(c5) && ziffRW(c6) && ziffRW(c8) && ziffRW(c9)) {
        const jahr = (c0 - 48) * 1000 + (c1 - 48) * 100 + (c2 - 48) * 10 + (c3 - 48);
        const mo = (c5 - 48) * 10 + (c6 - 48);
        const tag = (c8 - 48) * 10 + (c9 - 48);
        const maxTag = mo === 2 && ((jahr % 4 === 0 && jahr % 100 !== 0) || jahr % 400 === 0) ? 29 : MONATSTAGE_RW[mo];
        if (jahr >= 2000 && jahr <= 2999 && mo >= 1 && mo <= 12 && tag >= 1 && tag <= maxTag) {
          /* DST-Sprünge in Europe/Berlin liegen immer am letzten Sonntag im März/Oktober (≥ 25.); ds−1 ist ≥ 24. */
          if ((mo !== 3 && mo !== 10) || tag <= 23) return dauer(d);
          const n = tagNr(datum);
          if (Number.isInteger(n)) {
            const ds = dstSonntage(jahr);
            if (n !== ds[0] - 1 && n !== ds[0] && n !== ds[1] - 1 && n !== ds[1]) return dauer(d);
          }
        }
      }
    }
    const k = `${datum}|${d.start}|${d.ende}|${d.pause || 0}`;
    const hit = DAUER_AM_CACHE.get(k);
    if (hit !== undefined) return hit;
    const [von, bis] = fenster(datum, d);
    const versatz = uhrversatz(von, bis);
    const res = !versatz ? dauer(d) : Math.round((dauer(d) + versatz / 60) * 100) / 100;
    if (DAUER_AM_CACHE.size > 4096) DAUER_AM_CACHE.clear();
    DAUER_AM_CACHE.set(k, res);
    return res;
  }
  const [von, bis] = fenster(datum, d);
  /* Geteilter Dienst (E-6 D-1): auch ein Uhrsprung im zweiten Abschnitt zählt. */
  const z = zweiterAbschnittLage(d);
  const basis = between("2000-01-01", datum) * 1440;
  const versatz = uhrversatz(von, bis) + (z ? uhrversatz(basis + z.von, basis + z.bis) : 0);
  if (!versatz) return dauer(d);
  return Math.round((dauer(d) + versatz / 60) * 100) / 100;
}

/** Anwesenheit an einem bestimmten Tag, ohne Pausenabzug, mit Sommerzeit. */
export function bruttoAm(datum, d) {
  const [von, bis] = fenster(datum, d);
  return (bis - von + uhrversatz(von, bis)) / 60;
}

/* --------------------------------------------------------------------------
   § 4 ArbZG — RUHEPAUSEN

   Mehr als sechs Stunden: dreißig Minuten. Mehr als neun: fünfundvierzig.
   Aufteilbar in Abschnitte von mindestens fünfzehn Minuten.
   -------------------------------------------------------------------------- */

/* § 11 Abs. 1 JArbSchG (WP-16): Jugendliche — mehr als viereinhalb bis sechs
   Stunden: dreißig Minuten; mehr als sechs Stunden: sechzig Minuten. Eine
   Rechnung für Plan, Stempel, Korrektur und Selbstauskunft. */
export function pausePflicht(arbeitsstunden, jugendlich = false) {
  if (jugendlich) {
    if (arbeitsstunden > 6) return 60;
    if (arbeitsstunden > 4.5) return 30;
    return 0;
  }
  if (arbeitsstunden > 9) return 45;
  if (arbeitsstunden > 6) return 30;
  return 0;
}

/**
 * Reicht die eingetragene Pause?
 * Gerechnet wird gegen die Anwesenheit, nicht gegen die bezahlte Zeit —
 * die Pause ist ja gerade das, was dazwischen liegt.
 * Mit `datum` (JJJJ-MM-TT) wird ein Uhrsprung (Sommer-/Winterzeit) berücksichtigt.
 */
export function pauseGenuegt(d, jugendlich = false, datum = null) {
  if (!d || typeof d !== "object") return false;
  if (d.pause !== undefined && d.pause !== null && (typeof d.pause !== "number" || !Number.isFinite(d.pause) || d.pause < 0)) return false;
  const anwesend = datum ? pausenAnwesenheitAm(datum, d) : pausenAnwesenheit(d);
  const noetig = pausePflicht(anwesend - (d.pause || 0) / 60, jugendlich);
  return (d.pause || 0) + pausenLuecke(d, datum) >= noetig;
}

/** Lage des gültigen zweiten Abschnitts relativ zum ersten: { s1, e1, von, bis } in Minuten, sonst null. */
function geteiltLage(d) {
  const z = zweiterAbschnittLage(d);
  if (!z) return null;
  const s1 = toMin(d.start);
  let e1 = toMin(d.ende);
  if (e1 <= s1) e1 += 1440;
  return { s1, e1, von: z.von, bis: z.bis };
}

/**
 * Lücke eines geteilten Dienstes, die als Ruhepause zählt (W13 L-3): ihre Länge in Minuten, wenn sie mindestens
 * 15 Minuten lang ist, sonst 0 (dann ist sie Arbeitszeit, W13 L-1). Ohne zweiten Abschnitt 0.
 * Mit `datum` (JJJJ-MM-TT) wird ein Uhrsprung (Sommer-/Winterzeit) innerhalb der Lücke berücksichtigt.
 */
export function pausenLuecke(d, datum = null) {
  const g = geteiltLage(d);
  if (!g) return 0;
  let luecke = g.von - g.e1;
  if (typeof datum === "string" && /^\d{4}-\d{2}-\d{2}$/.test(datum)) {
    const basis = between("2000-01-01", datum) * 1440;
    luecke += uhrversatz(basis + g.e1, basis + g.von);
  }
  return luecke >= GETEILT_LUECKE_PAUSE_MIN ? luecke : 0;
}

/** Lücke eines geteilten Dienstes, ab der sie als Ruhepause zählt (§ 4 ArbZG: Ruhepausen von mindestens 15 Minuten). */
export const GETEILT_LUECKE_PAUSE_MIN = 15;

/**
 * Anwesenheit für die Pausenpflicht in Stunden (W13 L-1, L-3). Ohne gültigen zweiten Abschnitt: brutto. Mit zweitem
 * Abschnitt zählen immer beide Abschnitte. Eine Lücke unter 15 Minuten ist keine Ruhepause und zählt mit (beide Abschnitte
 * samt Lücke); ab 15 Minuten zählt sie nicht als Anwesenheit, sondern als Pause (pausenLuecke).
 */
export function pausenAnwesenheit(d) {
  const g = geteiltLage(d);
  if (!g) return brutto(d);
  return pausenLuecke(d) > 0 ? (g.e1 - g.s1 + g.bis - g.von) / 60 : (g.bis - g.s1) / 60;
}

/**
 * Anwesenheit für die Pausenpflicht an einem bestimmten Tag, mit Sommerzeit.
 * Ohne `datum` oder ohne Zeiten identisch zu `pausenAnwesenheit(d)`.
 */
export function pausenAnwesenheitAm(datum, d) {
  if (!datum || ohneZeiten(d)) return pausenAnwesenheit(d);
  const g = geteiltLage(d);
  if (!g) return Math.max(0, bruttoAm(datum, d));
  const [von, bis] = fenster(datum, d);
  const basis = between("2000-01-01", datum) * 1440;
  /* Zählt die Lücke nicht als Ruhepause (< 15 min real), umfasst die Arbeitszeit den Sprung innerhalb der Lücke mit. */
  const min = pausenLuecke(d, datum) > 0
    ? (g.e1 - g.s1 + uhrversatz(von, bis)) + (g.bis - g.von + uhrversatz(basis + g.von, basis + g.bis))
    : (g.bis - g.s1 + uhrversatz(basis + g.s1, basis + g.bis));
  return Math.max(0, min) / 60;
}

/* --------------------------------------------------------------------------
   § 5 ArbZG — RUHEZEIT

   Elf Stunden ununterbrochen nach Beendigung der täglichen Arbeitszeit —
   beim geteilten Dienst ab Ende des letzten Abschnitts (ruhezeitStunden,
   die eine Rechnung für alle Wege, Betreiberentscheidung 12.12.2026).
   § 5 Abs. 2 erlaubt in den dort genannten Bereichen (Krankenhäuser und
   andere Einrichtungen zur Behandlung, Pflege und Betreuung von Personen,
   Gaststätten und andere Einrichtungen zur Bewirtung und Beherbergung,
   Verkehrsbetriebe, Rundfunk, Landwirtschaft, Tierhaltung) eine Verkürzung
   um höchstens eine Stunde, wenn jede Verkürzung innerhalb eines
   Kalendermonats oder von vier Wochen durch eine andere Ruhezeit von
   mindestens zwölf Stunden ausgeglichen wird — keine pauschale
   Zehn-Stunden-Regel. Die Prüfung der Voraussetzungen steht in
   ruhezeit-ausnahme.mjs (hinterlegt am Betrieb, nur org.edit): Bei
   erfülltem oder eingeplantem Ausgleich wird aus der Sperre der Einteilung
   ein bestätigungspflichtiger Befund (ruhezeitAbs2, fachpruefung.mjs), die
   Planfreigabe ordnet die Zustände ein; die Grenze unten senkt sie
   nicht (Konzept: docs/acc45/KONZEPT-ARBEITSZEIT-AUSNAHMEN.md). Darum gilt
   (Betreiberentscheidung 2026-11-29) für JEDE Ruhezeitprüfung die eine
   Rechnung ruhezeitLage: Die Einstellung des Betriebs darf die Grenze nur
   anheben, nie senken; fehlt sie oder ist sie ungültig, gelten die 11 h
   des Gesetzes — nie „keine Prüfung“.
   -------------------------------------------------------------------------- */

/** Gesetzliche Mindestruhezeit nach § 5 Abs. 1 ArbZG. Was darüber liegt, ist Tarif oder Betrieb. */
export const RUHEZEIT_GESETZ = 11;
/** Höchster plausibler Wert der Einstellung (Stunden): Die tägliche Ruhezeit liegt zwischen zwei Arbeitstagen im
    24-Stunden-Rhythmus. Ein größerer Wert ist ein Eingabefehler (etwa Minuten statt Stunden) und gilt als ungültig. */
export const RUHEZEIT_EINSTELLUNG_MAX = 24;

const ruheZahl = (v) => String(Math.round(v * 10) / 10).replace(".", ",");

/**
 * Wirksame Ruhezeit aus der Einstellung `einstellungen.ruhezeit` (fail-closed):
 * fehlt (undefined, null, leer) → 11 h, „fehlt“; nicht numerisch, nicht endlich, ≤ 0 oder über 24 → 11 h, „ungueltig“;
 * unter 11 → 11 h, „unter“ (keine belegte Ausnahme); 11 bis 24 → die Einstellung (strenger darf der Betrieb sein).
 * `hinweis` ist ein kurzer sachlicher Text für den Befund, wenn die Einstellung angehoben wurde (sonst null).
 * @param {unknown} einstellung
 * @returns {{ stunden: number, angehoben: null | "fehlt" | "ungueltig" | "unter", hinweis: string | null }}
 */
export function ruhezeitLage(einstellung) {
  const G = RUHEZEIT_GESETZ;
  if (einstellung === undefined || einstellung === null || (typeof einstellung === "string" && einstellung.trim() === ""))
    return { stunden: G, angehoben: "fehlt", hinweis: `Einstellung Ruhezeit fehlt; gesetzliche ${G} h angewendet` };
  const v = typeof einstellung === "number" ? einstellung : typeof einstellung === "string" ? Number(einstellung.trim()) : NaN;
  if (!Number.isFinite(v) || v <= 0 || v > RUHEZEIT_EINSTELLUNG_MAX)
    return { stunden: G, angehoben: "ungueltig",
      hinweis: `Einstellung Ruhezeit ${Number.isFinite(v) ? ruheZahl(v) + " h " : ""}ungültig; gesetzliche ${G} h angewendet` };
  if (v < G) return { stunden: G, angehoben: "unter", hinweis: `Einstellung Ruhezeit ${ruheZahl(v)} h unter ${G} h; gesetzliche ${G} h angewendet` };
  return { stunden: v, angehoben: null, hinweis: null };
}
/** Nur die wirksame Grenze in Stunden (ruhezeitLage). */
export const ruhezeitWirksam = (einstellung) => ruhezeitLage(einstellung).stunden;

/**
 * Wirksame Ruhezeit für eine konkrete Person am Schichttag (E7.2, § 13 JArbSchG):
 * Erwachsene (>= 18) bzw. fehlendes Geburtsdatum bleiben bei ruhezeitLage (mind. 11 h / 660 min);
 * Jugendliche (< 18 am Schichttag in Europe/Berlin oder `jugendlich === true`) unterliegen verbindlich
 * mindestens 12 h (720 min). Eine strengere Betriebsgrenze (> 12 h) bleibt als Warnstufe erhalten.
 * @param {unknown} einstellung
 * @param {any} [person]
 * @param {string | number | Date} [datum] Schichttag der vorangehenden Schicht bzw. Zeitpunkt
 * @param {boolean} [jugendlich]
 * @returns {{ stunden: number, angehoben: null | "fehlt" | "ungueltig" | "unter" | "jugendschutz", hinweis: string | null, jugendlich: boolean, gesetzlich: number }}
 */
export function ruhezeitLageFuer(einstellung, person = null, datum = undefined, jugendlich = false) {
  const basis = ruhezeitLage(einstellung);
  const istJugend = jugendlich === true || (person !== null && person !== undefined && istMinderjaehrigAm(person, datum));
  const gesetzlich = istJugend ? JUGEND_FREIZEIT_STUNDEN : RUHEZEIT_GESETZ;
  if (!istJugend || basis.stunden >= JUGEND_FREIZEIT_STUNDEN) {
    return { ...basis, jugendlich: istJugend, gesetzlich };
  }
  return {
    stunden: JUGEND_FREIZEIT_STUNDEN,
    angehoben: "jugendschutz",
    hinweis: `Jugendliche (< 18): gesetzliche ${JUGEND_FREIZEIT_STUNDEN} h Freizeit angewendet (§ 13 JArbSchG)`,
    jugendlich: true,
    gesetzlich,
  };
}
/** Nur die wirksame Grenze in Stunden für eine Person am Schichttag (ruhezeitLageFuer). */
export const ruhezeitWirksamFuer = (einstellung, person = null, datum = undefined, jugendlich = false) =>
  ruhezeitLageFuer(einstellung, person, datum, jugendlich).stunden;

/**
 * Reifeprüfung für `einstellungen.ruhezeit` (streng fail-closed, keine still erfundene Vorgabe):
 * Zulässig ist nur eine endliche Zahl (Typ `number`) zwischen `RUHEZEIT_GESETZ` (11 h) und `RUHEZEIT_EINSTELLUNG_MAX` (24 h).
 * Fehlt der Wert oder ist er nicht-numerisch, `NaN`, `Infinity`, negativ, 0, unter 11 oder über 24, gilt er als blockierend unzulässig.
 * @param {unknown} einstellung
 * @returns {{ gueltig: boolean, wert: number | null, grund: null | "fehlt" | "ungueltig" | "unter", hinweis: string | null }}
 */
export function ruhezeitReifeLage(einstellung) {
  const G = RUHEZEIT_GESETZ, MAX = RUHEZEIT_EINSTELLUNG_MAX;
  if (einstellung === undefined || einstellung === null || (typeof einstellung === "string" && einstellung.trim() === ""))
    return { gueltig: false, wert: null, grund: "fehlt", hinweis: `Die Einstellung „ruhezeit“ fehlt (erforderlich: Zahl ${G} bis ${MAX} h).` };
  if (typeof einstellung !== "number" || !Number.isFinite(einstellung) || einstellung <= 0 || einstellung > MAX)
    return { gueltig: false, wert: null, grund: "ungueltig", hinweis: `Die Einstellung „ruhezeit“ ist ungültig (erforderlich: Zahl ${G} bis ${MAX} h).` };
  if (einstellung < G)
    return { gueltig: false, wert: null, grund: "unter", hinweis: `Die Einstellung „ruhezeit“ (${ruheZahl(einstellung)} h) liegt unter den gesetzlichen ${G} h (§ 5 Abs. 1 ArbZG).` };
  return { gueltig: true, wert: einstellung, grund: null, hinweis: null };
}

/* --------------------------------------------------------------------------
   SCHREIBEN DER EINSTELLUNG (Review B zu #631, Betreiberentscheidung 2026-11-29)
   „Keine unbelegte Ruhezeitverkürzung als zulässig behandeln": Ein NEU
   geschriebener oder GEÄNDERTER Wert `einstellungen.ruhezeit` muss eine
   endliche Zahl (Typ number) von 11 bis 24 Stunden sein. Ein unveränderter
   Bestandswert (auch ein ungültiger oder einer unter 11) blockiert das
   Speichern anderer Felder nie — er wird nicht umgeschrieben, sondern gilt
   über ruhezeitLage als 11 h und wird in der Oberfläche gekennzeichnet.
   Das Entfernen des Felds ist erlaubt (wirksam: 11 h). Es gibt bewusst
   keinen Ausnahme-Schalter: Ausnahmen (§ 5 Abs. 2, § 7 ArbZG) bekommen ein
   eigenes Modell (docs/acc45/KONZEPT-ARBEITSZEIT-AUSNAHMEN.md).
   -------------------------------------------------------------------------- */
/** Stabile Kennung der Absage (422) am Schreibweg; die Oberfläche erkennt sie nur am Code, nie am Text. */
export const RUHEZEIT_UNGUELTIG_CODE = "RUHEZEIT_EINSTELLUNG_UNGUELTIG";

/** Stabile Kennung einer Absage (403) wegen einer sperrenden Regel (Ruhezeit, Schutz, Qualifikation …) — nicht wegen
    der Rolle (W1-Livelauf 2026-12-03, Befund 5). Die Oberfläche erkennt sie nur am Code; der Grund steht in `text`. */
export const REGEL_SPERRE_CODE = "REGEL_SPERRE";
export const REGEL_SPERRE_FEHLER = "Eine Regel lässt diese Änderung nicht zu.";
/** Absagen (403), weil ein Eintrag fest ist — abgeschlossene Übergabe (E-11), Dienstbuch (M-8) — oder ein neuer
    Dienstbucheintrag so nicht geht (Datum, Art, Bezug). Nicht die Rolle (W1-Livelauf, wie Befund 5). Code → `fehler`. */
export const EINTRAG_FEST_CODES = Object.freeze({
  UEBERGABE_UNVERAENDERLICH: "Abgeschlossene Übergaben sind unveränderlich.",
  DIENSTBUCH_UNVERAENDERLICH: "Dienstbucheinträge sind unveränderlich.",
  DIENSTBUCH_EINTRAG_UNGUELTIG: "Dieser Dienstbucheintrag ist so nicht möglich.",
});
export const eintragFestFehler = (code) => (typeof code === "string" && Object.prototype.hasOwnProperty.call(EINTRAG_FEST_CODES, code)
  ? EINTRAG_FEST_CODES[code] : null);

/* W1-Livelauf 2026-12-03 (Muster wie oben): Ein Branchenmodul wirkt im Betrieb nicht (nicht gebucht, aus, in Vorbereitung,
   ohne Mitbestimmungsbestätigung). Die Absage ist keine Rechtefrage; eigener Code, damit die Oberfläche sie nicht als
   „keinRecht“ zeigt. W14 L-2: die vier Quellen setzen ihn selbst (modul-wege.mjs, modul-altwege.mjs, Regelwerte in
   branchenmodule.mjs, modul-wachbuchweg.mjs WB.MODUL), wie REGEL_SPERRE_CODE — kein Abgleich am Wortlaut. */
export const MODUL_WIRKT_NICHT_CODE = "MODUL_WIRKT_NICHT";
export const MODUL_WIRKT_NICHT_FEHLER = "Modul in diesem Betrieb nicht aktiv.";

/**
 * Grund, warum ein zu schreibender Wert der Einstellung Ruhezeit unzulässig ist, sonst null.
 * Zulässig: Typ number, endlich, 11 ≤ Wert ≤ 24. `undefined` (Feld entfernt) ist zulässig (wirksam 11 h).
 * @param {unknown} wert
 * @returns {string | null}
 */
export function ruhezeitEinstellungFehler(wert) {
  if (wert === undefined) return null;
  const G = RUHEZEIT_GESETZ, MAX = RUHEZEIT_EINSTELLUNG_MAX;
  if (typeof wert !== "number" || !Number.isFinite(wert))
    return `Die Mindestruhezeit muss eine Zahl in Stunden sein (${G} bis ${MAX}).`;
  if (wert < G)
    return `Eine Mindestruhezeit von ${ruheZahl(wert)} h liegt unter den gesetzlichen ${G} h (§ 5 Abs. 1 ArbZG). `
      + "Eine Verkürzung ist nur mit einer belegten Ausnahme zulässig, und die lässt sich nicht als Einstellung hinterlegen. "
      + `Erlaubt sind ${G} bis ${MAX} h.`;
  if (wert > MAX) return `Eine Mindestruhezeit von ${ruheZahl(wert)} h ist kein gültiger Wert. Erlaubt sind ${G} bis ${MAX} h.`;
  return null;
}

/**
 * Schreibweg (PUT /api/bestand, Voll- und Teilweg; Anlegen mit altBestand null): der erste Betrieb, dessen
 * Einstellung Ruhezeit sich gegenüber dem gespeicherten Stand GEÄNDERT hat und unzulässig ist. Unverändert
 * (derselbe Wert, auch ein ungültiger) ist nie ein Befund. Ein Betrieb ohne gespeicherten Vorgänger zählt als geändert.
 * @param {any} altBestand gespeicherter Bestand (oder null)
 * @param {any} neuBestand zu schreibender Bestand
 * @returns {{ grund: string, feld: string } | null}
 */
export function bestandRuhezeitFehler(altBestand, neuBestand) {
  const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  const alt = new Map((altBestand && Array.isArray(altBestand.mandanten) ? altBestand.mandanten : [])
    .filter(objekt).map((m) => [String(m.id), m]));
  const neu = neuBestand && Array.isArray(neuBestand.mandanten) ? neuBestand.mandanten : [];
  for (let i = 0; i < neu.length; i++) {
    const m = neu[i];
    if (!objekt(m) || !objekt(m.einstellungen)) continue;
    const wert = m.einstellungen.ruhezeit;
    const vorher = alt.get(String(m.id));
    const vorherWert = vorher && objekt(vorher.einstellungen) ? vorher.einstellungen.ruhezeit : undefined;
    if (vorher && Object.is(vorherWert, wert)) continue;   // unverändert: nie blockieren
    const grund = ruhezeitEinstellungFehler(wert);
    if (grund) return { grund, feld: `mandanten[${i}].einstellungen.ruhezeit` };
  }
  return null;
}

/* --------------------------------------------------------------------------
   VON DER RUHEZEITPRÜFUNG AUSGENOMMENE DIENSTE — eine Funktion für alle Prüfpfade
   Ausgenommen ist nur eine Dienstart der Form Rufbereitschaft (form „ruf").
   Betreiberentscheidung 2026-11-29 (P5): „Ein bloßer Merker ‚Rufbereitschaft‘
   reicht nicht aus, um tatsächlich geleistete Arbeit aus einer
   Ruhezeitprüfung auszunehmen." Die Merker rufbereitschaft und
   ruhezeitNeutral sind Ableitungen der Form (DIENSTFORMEN in
   lohnrechnung.mjs: ruhezeitNeutral nur bei „ruf"; die Oberfläche setzt
   beide aus der Form, dienstarten.jsx) und wirken allein nicht mehr — bis
   2026-11-29 nahm jeder der drei aus, auch einen Regeldienst mit Merker
   (Ruhezeit, Tagesgrenze, BR-Zählung). Neue oder geänderte Dienstarten mit
   Merker ohne Form „ruf" weist der Schreibweg ab (bestandRufmerkerFehler).
   Begründung der Ausnahme: Rufbereitschaft ist nach der
   Rechtsprechung keine Arbeitszeit, solange kein Einsatz erfolgt; sie
   unterbricht die Ruhezeit nicht und braucht keine. Tatsächliche Einsätze
   aus der Rufbereitschaft kennt die Planung nicht (Sonderregel für ihren
   Ausgleich in Krankenhäusern und Pflege: § 5 Abs. 3 ArbZG). Nicht
   ausgenommen: Bereitschaftsdienst (Arbeitszeit) und jede andere Form.
   OFFEN (extern): die Rechtsfrage Rufbereitschaft und wie Einsätze aus der
   Rufbereitschaft zu erfassen sind. Tatsächlich geleistete Zeit (Stempel,
   Ist) prüfen die Ist-Hinweise ohne Ruf-Ausnahme. Einsatz-, Planprüfung
   (befunde.mjs), geteilter Dienst, Ersatzsuche und BR-Auswertung nutzen
   dieselbe Funktion.
   -------------------------------------------------------------------------- */
/** Ist die Dienstart von der Ruhezeitprüfung ausgenommen (Rufbereitschaft)? Nur form „ruf"; ein Merker allein nie. @param {any} da */
export const ruhezeitAusgenommen = (da) => !!da && da.form === "ruf";

export const RUFMERKER_UNGUELTIG_CODE = "DIENSTART_RUFMERKER_OHNE_FORM";
/** Trägt die Dienstart einen Rufbereitschafts-Merker, ohne die Form „ruf" zu haben? @param {any} da */
export const rufmerkerOhneForm = (da) => !!da && typeof da === "object"
  && (da.rufbereitschaft === true || da.ruhezeitNeutral === true) && da.form !== "ruf";

/**
 * Schreibweg (PUT /api/bestand, Voll- und Teilweg; Anlegen mit altBestand null): die erste Dienstart, die NEU ist
 * oder deren Form bzw. Merker sich GEÄNDERT haben und die einen Rufbereitschafts-Merker ohne Form „ruf" trägt
 * (P5, 2026-11-29). Eine unveränderte gespeicherte Dienstart blockiert nie (keine Umschreibung, keine Migration;
 * ihr Merker ist ohnehin wirkungslos).
 * @param {any} altBestand gespeicherter Bestand (oder null) @param {any} neuBestand zu schreibender Bestand
 * @returns {{ grund: string, feld: string } | null}
 */
export function bestandRufmerkerFehler(altBestand, neuBestand) {
  const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  const kennung = (da) => [da.form, da.rufbereitschaft, da.ruhezeitNeutral].map((x) => JSON.stringify(x ?? null)).join("|");
  const alt = new Map();
  for (const m of altBestand && Array.isArray(altBestand.mandanten) ? altBestand.mandanten : []) {
    if (!objekt(m)) continue;
    for (const da of Array.isArray(m.dienstarten) ? m.dienstarten : []) if (objekt(da)) alt.set(`${m.id}\u0000${da.id}`, kennung(da));
  }
  const neu = neuBestand && Array.isArray(neuBestand.mandanten) ? neuBestand.mandanten : [];
  for (let i = 0; i < neu.length; i++) {
    const m = neu[i];
    if (!objekt(m) || !Array.isArray(m.dienstarten)) continue;
    for (let j = 0; j < m.dienstarten.length; j++) {
      const da = m.dienstarten[j];
      if (!rufmerkerOhneForm(da)) continue;
      if (alt.get(`${m.id}\u0000${da.id}`) === kennung(da)) continue;     // unverändert: nie blockieren
      return { grund: `Die Dienstart „${String(da.name || da.id || "").slice(0, 60)}“ ist als Rufbereitschaft markiert, hat aber nicht die Art „Rufbereitschaft“. `
        + "Ein Merker allein nimmt einen Dienst nicht von Ruhezeit und Tageshöchstarbeitszeit aus. "
        + "Wähle als Art des Dienstes „Rufbereitschaft“ oder entferne den Merker.",
        feld: `mandanten[${i}].dienstarten[${j}]` };
    }
  }
  return null;
}

/** Ende der täglichen Arbeitszeit eines Dienstes am Tag `datum`, in Minuten wie fenster(): beim geteilten Dienst das Ende des
    zweiten Abschnitts (W56, Review Nr. 2). Ab hier läuft die Ruhezeit (§ 5 Abs. 1 ArbZG). */
export function arbeitsEnde(datum, d) {
  const z = zweiterAbschnittLage(d);
  return z ? between("2000-01-01", datum) * 1440 + z.bis : fenster(datum, d)[1];
}

const UHRZEIT_ZEIT = /^([01]\d|2[0-3]):[0-5]\d$/;
export function ruhezeitStunden(datumDavor, dienstDavor, dienstDanach, tageSpaeter = 1) {
  if (ohneZeiten(dienstDavor) || ohneZeiten(dienstDanach)) return Infinity;   // ohne Uhrzeiten nicht bewertbar (Befund: Schutzprüfung)
  /* Laufender Stempel (`src/lib/ruhe-ist.js`) hat nur `start`, noch kein `ende` (`null`/`undefined`).
     Gesetzte, aber ungültige Endzeiten bleiben fail-closed `NaN`. */
  const danachEndeOffen = dienstDanach && (dienstDanach.ende === null || dienstDanach.ende === undefined);
  if (!dienstDavor || !dienstDanach
    || !UHRZEIT_ZEIT.test(dienstDavor.start) || !UHRZEIT_ZEIT.test(dienstDavor.ende)
    || !UHRZEIT_ZEIT.test(dienstDanach.start) || (!danachEndeOffen && !UHRZEIT_ZEIT.test(dienstDanach.ende))) {
    return NaN; // ungültige Uhrzeit: nicht bewertbar (fail-closed über ruhezeitVerletzt / !(ruhe >= grenze))
  }
  if (!dienstDavor.zweiterAbschnitt && Number.isInteger(tageSpaeter) && tageSpaeter >= 0 && tageSpaeter <= 2
    && typeof datumDavor === "string" && datumDavor.length === 10 && datumDavor.charCodeAt(4) === 45 && datumDavor.charCodeAt(7) === 45) {
    const jahr = (datumDavor.charCodeAt(0) - 48) * 1000 + (datumDavor.charCodeAt(1) - 48) * 100 + (datumDavor.charCodeAt(2) - 48) * 10 + (datumDavor.charCodeAt(3) - 48);
    if (jahr >= 2000 && jahr <= 2999) {
      const n = tagNr(datumDavor);
      if (Number.isInteger(n)) {
        const ds = dstSonntage(jahr);
        const hi = n + tageSpaeter;
        if ((ds[0] < n || ds[0] > hi) && (ds[1] < n || ds[1] > hi)) {
          const s1 = toMin(dienstDavor.start);
          const e1 = toMin(dienstDavor.ende);
          const endOff = e1 <= s1 ? e1 + 1440 : e1;
          const startOff = tageSpaeter * 1440 + toMin(dienstDanach.start);
          return (startOff - endOff) / 60;
        }
      }
    }
  }
  const ende = arbeitsEnde(datumDavor, dienstDavor);
  const [start] = fenster(addDays(datumDavor, tageSpaeter), dienstDanach);
  /* In der Nacht der Zeitumstellung ist die Ruhezeit eine Stunde kürzer
     oder länger, als die Uhr zeigt. Im März ist das der Fall, in dem elf
     Stunden auf dem Plan zehn in Wirklichkeit sind — und damit ein Verstoß
     gegen § 5 Abs. 1 ArbZG, den der Plan nicht zeigte. */
  return (start - ende + uhrversatz(ende, start)) / 60;
}

export function ruhezeitVerletzt(einstellungen, datumDavor, dienstDavor, dienstDanach, tageSpaeter = 1, person = null) {
  const noetig = ruhezeitWirksamFuer(einstellungen && einstellungen.ruhezeit, person, datumDavor);
  /* Negierter >=-Vergleich: NaN gilt fail-closed als verletzt, Infinity (ohneZeiten, geprüfter Vertrag) bleibt unverletzt. */
  return !(ruhezeitStunden(datumDavor, dienstDavor, dienstDanach, tageSpaeter) >= noetig);
}

/* --------------------------------------------------------------------------
   § 3 ArbZG — WERKTÄGLICHE ARBEITSZEIT UND AUSGLEICHSZEITRAUM

   Das war die Lücke.

   Acht Stunden werktäglich. Verlängerbar auf zehn, „wenn innerhalb von sechs
   Kalendermonaten oder innerhalb von 24 Wochen im Durchschnitt acht Stunden
   werktäglich nicht überschritten werden."

   Der Durchschnitt ist der Kern der Vorschrift, und genau er fehlte: Bis
   hierher prüfte die Anwendung die Tagesgrenze und ein Stundenkonto gegen
   eine frei gesetzte Schwelle — beides sagt nichts über den gesetzlichen
   Ausgleich. Ein Plan kann Woche für Woche zulässig aussehen und den
   Zeitraum trotzdem reißen.

   Werktage sind Montag bis Samstag. Der Sonntag zählt nicht mit, weder als
   Teiler noch als Ausnahme — Sonntagsarbeit regelt § 9 gesondert, die dort
   geleisteten Stunden fließen aber in den Durchschnitt ein.
   -------------------------------------------------------------------------- */

export const HOECHST_TAG = 10;          // § 3 Satz 2
export const DURCHSCHNITT_TAG = 8;      // § 3 Satz 1
export const AUSGLEICH_WOCHEN = 24;     // § 3 Satz 2, zweite Möglichkeit

/**
 * Wirksamer Ausgleichszeitraum aus `einstellungen.ausgleichWochen` (fail-closed nach § 3 Satz 2 / § 7 Abs. 1, 3 ArbZG):
 * fehlt (undefined, null, leer) → 24 Wochen, „fehlt“;
 * keine ganze Zahl >= 1 → 24 Wochen, „ungueltig“;
 * > 24 Wochen → 24 Wochen, „ueber“ (ohne wirksame Öffnung nach § 7 Abs. 1, 3 ArbZG gilt die gesetzliche Obergrenze);
 * ganze Zahl 1..24 → die Einstellung (strengerer/kürzerer Bezugszeitraum bleibt zulässig).
 * @param {unknown} einstellung
 * @returns {{ wochen: number, gekappt: null | "fehlt" | "ungueltig" | "ueber", hinweis: string | null }}
 */
export function ausgleichWochenLage(einstellung) {
  const G = AUSGLEICH_WOCHEN;
  if (einstellung === undefined || einstellung === null || (typeof einstellung === "string" && einstellung.trim() === ""))
    return { wochen: G, gekappt: "fehlt", hinweis: `Einstellung Ausgleichszeitraum fehlt; gesetzliche ${G} Wochen (§ 3 Satz 2 ArbZG) angewendet` };
  if (typeof einstellung !== "number" || !Number.isInteger(einstellung) || einstellung < 1)
    return { wochen: G, gekappt: "ungueltig", hinweis: `Einstellung Ausgleichszeitraum ungültig; gesetzliche ${G} Wochen (§ 3 Satz 2 ArbZG) angewendet` };
  if (einstellung > G)
    return {
      wochen: G,
      gekappt: "ueber",
      hinweis: `Einstellung Ausgleichszeitraum (${einstellung} Wochen) überschreitet § 3 Satz 2 ArbZG; ohne wirksame Öffnung nach § 7 Abs. 1, 3 ArbZG gelten gesetzliche ${G} Wochen`,
    };
  return { wochen: einstellung, gekappt: null, hinweis: null };
}
/** Nur die wirksame Länge des Ausgleichszeitraums in Wochen (1..24, ausgleichWochenLage). */
export const ausgleichWochenWirksam = (einstellung) => ausgleichWochenLage(einstellung).wochen;

/**
 * Wirksame tägliche Höchstarbeitszeit aus `einstellungen.maxTagesstunden` (fail-closed nach § 3 Satz 2 / § 7 Abs. 1, 3 ArbZG):
 * fehlt → 10 h, „fehlt“; nicht numerisch oder <= 0 → 10 h, „ungueltig“;
 * > 10 h → 10 h, „ueber“ (ohne wirksame Öffnung nach § 7 Abs. 1, 3 ArbZG gilt die gesetzliche 10-h-Grenze);
 * > 0 bis 10 h → die Einstellung.
 * @param {unknown} einstellung
 * @returns {{ stunden: number, gekappt: null | "fehlt" | "ungueltig" | "ueber", hinweis: string | null }}
 */
export function maxTagesstundenLage(einstellung) {
  const G = HOECHST_TAG;
  if (einstellung === undefined || einstellung === null || (typeof einstellung === "string" && einstellung.trim() === ""))
    return { stunden: G, gekappt: "fehlt", hinweis: `Einstellung Tageshöchstarbeitszeit fehlt; gesetzliche ${G} h (§ 3 Satz 2 ArbZG) angewendet` };
  if (typeof einstellung !== "number" || !Number.isFinite(einstellung) || einstellung <= 0)
    return { stunden: G, gekappt: "ungueltig", hinweis: `Einstellung Tageshöchstarbeitszeit ungültig; gesetzliche ${G} h (§ 3 Satz 2 ArbZG) angewendet` };
  if (einstellung > G)
    return {
      stunden: G,
      gekappt: "ueber",
      hinweis: `Einstellung Tageshöchstarbeitszeit (${ruheZahl(einstellung)} h) überschreitet § 3 Satz 2 ArbZG; ohne wirksame Öffnung nach § 7 Abs. 1, 3 ArbZG gelten gesetzliche ${G} h`,
    };
  return { stunden: einstellung, gekappt: null, hinweis: null };
}
/** Nur die wirksame tägliche Höchstarbeitszeit in Stunden (> 0..10, maxTagesstundenLage). */
export const maxTagesstundenWirksam = (einstellung) => maxTagesstundenLage(einstellung).stunden;

/** Werktage (Mo–Sa) im Zeitraum, beide Enden eingeschlossen. */
export function werktage(von, bis) {
  let n = 0;
  for (let d = von; d <= bis; d = addDays(d, 1)) if (dow(d) < 6) n++;
  return n;
}

const alsZahl = (x) => {
  if (typeof x === "number") return Number.isFinite(x) ? x : null;
  if (typeof x === "string" && x.trim() !== "") {
    const n = Number(x);
    return Number.isFinite(n) ? n : null;
  }
  return null;
};

/**
 * Prüft § 3 ArbZG über einen gleitenden Zeitraum.
 *
 * @param {(datum: string) => number} stundenAmTag  was an diesem Tag gearbeitet wurde
 * @param {string} bis   letzter Tag des Zeitraums
 * @param {object} [opt]
 * @param {number} [opt.wochen]  Länge des Ausgleichszeitraums (Vorgabe 24)
 * @param {number} [opt.grenze]  zulässiger Durchschnitt je Werktag (Vorgabe 8)
 *
 * @returns {{von: string, bis: string, werktage: number, stunden: number,
 *   zulaessig: number, durchschnitt: number, eingehalten: boolean,
 *   ueberhang: number, ungueltig?: boolean}}
 * }
 */
export function ausgleichszeitraum(stundenAmTag, bis, opt = {}) {
  const wochen = opt && opt.wochen === undefined ? AUSGLEICH_WOCHEN : opt.wochen;
  const grenze = opt && opt.grenze === undefined ? DURCHSCHNITT_TAG : opt.grenze;
  if (typeof wochen !== "number" || !Number.isFinite(wochen) || wochen <= 0
    || typeof grenze !== "number" || !Number.isFinite(grenze) || grenze <= 0) {
    return { von: bis, bis, werktage: 0, stunden: 0, zulaessig: 0, durchschnitt: 0, eingehalten: false, ueberhang: 0, ungueltig: true };
  }
  const von = addDays(bis, -(wochen * 7 - 1));

  let stunden = 0;
  let ungueltig = false;
  for (let d = von; d <= bis; d = addDays(d, 1)) {
    const roh = stundenAmTag(d);
    if (roh === undefined || roh === null) continue;
    const v = alsZahl(roh);
    if (v === null || v < 0) { ungueltig = true; continue; }
    stunden += v;
  }

  const tage = werktage(von, bis);
  const zulaessig = tage * grenze;
  const durchschnitt = tage ? stunden / tage : 0;

  return {
    von, bis, werktage: tage,
    stunden: Math.round(stunden * 100) / 100,
    zulaessig: Math.round(zulaessig * 100) / 100,
    durchschnitt: Math.round(durchschnitt * 100) / 100,
    eingehalten: !ungueltig && tage > 0 && stunden <= zulaessig,
    ...(ungueltig ? { ungueltig: true } : {}),
    /* Wie viele Stunden müssen abgebaut werden, um wieder im Rahmen zu
       sein? Das ist die Zahl, die eine Planerin braucht — nicht der
       Durchschnitt auf zwei Nachkommastellen. */
    ueberhang: Math.max(0, Math.round((stunden - zulaessig) * 100) / 100),
  };
}

/**
 * Prüft die Tagesgrenze nach § 3 Satz 2.
 * Über zehn Stunden ist ohne Ausnahmegenehmigung nach § 15 unzulässig.
 */
export function tagesgrenzeVerletzt(stunden, grenze = HOECHST_TAG) {
  if (typeof grenze !== "number" || !Number.isFinite(grenze) || grenze <= 0) return true;
  if (stunden === undefined || stunden === null || stunden === "") return true;
  const s = alsZahl(stunden);
  if (s === null || s < 0) return true;
  return s > grenze + 0.001;   // Rundungsschlupf
}

/* --------------------------------------------------------------------------
   DIENSTSERIEN

   Keine unmittelbare Vorschrift des Arbeitszeitgesetzes, sondern eine Regel
   aus Tarifverträgen und Betriebsvereinbarungen — und aus der Arbeitsmedizin.
   Die Grenze kommt deshalb aus den Einstellungen.
   -------------------------------------------------------------------------- */

/** Höchster plausibler Wert für Dienste bzw. Nachtdienste in Folge (Tage; darüber liegt ein Eingabefehler nahe). */
export const FOLGE_EINSTELLUNG_MAX = 366;

/**
 * Prüft eine ganzzahlige betriebliche Folgengrenze (`maxFolge`, `maxNachtFolge`, strikt fail-closed).
 * Zulässig: Typ `number`, ganze Zahl (schließt `NaN`, `Infinity`, Kommazahlen, Zeichenketten, Booleans, Objekte aus),
 * `1 <= wert <= max`. Fehlt der Wert oder ist er ungültig, liefert `gueltig: false` und `wert: null` (nie stille Defaults).
 * @param {unknown} einstellung
 * @param {string} bezeichnung Fachname für den Hinweis
 * @param {number} [max]
 * @returns {{ gueltig: boolean, wert: number | null, grund: null | "fehlt" | "ungueltig", hinweis: string | null }}
 */
export function ganzzahlFolgeLage(einstellung, bezeichnung, max = FOLGE_EINSTELLUNG_MAX) {
  if (einstellung === undefined || einstellung === null || (typeof einstellung === "string" && einstellung.trim() === ""))
    return { gueltig: false, wert: null, grund: "fehlt", hinweis: `Grenze für ${bezeichnung} fehlt (nicht bewertbar)` };
  if (typeof einstellung !== "number" || !Number.isInteger(einstellung) || einstellung < 1 || einstellung > max)
    return { gueltig: false, wert: null, grund: "ungueltig", hinweis: `Grenze für ${bezeichnung} ungültig (nicht bewertbar; erlaubt: ganze Zahl 1 bis ${max})` };
  return { gueltig: true, wert: einstellung, grund: null, hinweis: null };
}

/** Lage der Einstellung `einstellungen.maxFolge` (fail-closed, keine stillen Defaults). */
export const maxFolgeLage = (einstellung) => ganzzahlFolgeLage(einstellung, "Dienste in Folge");
/** Lage der Einstellung `einstellungen.maxNachtFolge` (fail-closed, keine stillen Defaults). */
export const maxNachtFolgeLage = (einstellung) => ganzzahlFolgeLage(einstellung, "Nachtdienste in Folge");

/**
 * Längste ununterbrochene Dienstfolge im Zeitraum.
 * @param hatDienst (datum) => boolean
 */
export function laengsteFolge(hatDienst, von, bis) {
  let laenge = 0, beste = 0, start = null, besterStart = null;
  for (let d = von; d <= bis; d = addDays(d, 1)) {
    if (hatDienst(d)) {
      if (laenge === 0) start = d;
      laenge++;
      if (laenge > beste) { beste = laenge; besterStart = start; }
    } else laenge = 0;
  }
  return { laenge: beste, ab: besterStart };
}

/** Alle Serien, die über der Grenze liegen. Ungültige Grenze liefert fail-closed einen offenen Befund statt leerer Liste. */
export function folgenUeberGrenze(hatDienst, von, bis, grenze) {
  if (typeof grenze !== "number" || !Number.isInteger(grenze) || grenze < 1)
    return [{ ab: von, bis, laenge: 0, offen: true }];
  const aus = [];
  let laenge = 0, start = null;
  const schliessen = (ende) => {
    if (laenge > grenze) aus.push({ ab: start, bis: ende, laenge });
    laenge = 0; start = null;
  };
  for (let d = von; d <= bis; d = addDays(d, 1)) {
    if (hatDienst(d)) { if (laenge === 0) start = d; laenge++; }
    else schliessen(addDays(d, -1));
  }
  if (laenge) schliessen(bis);
  return aus;
}

/* --------------------------------------------------------------------------
   § 6 ArbZG — NACHTARBEIT

   Nachtzeit ist 23 bis 6 Uhr, in Bäckereien 22 bis 5. Ein Nachtdienst ist
   ein Dienst mit mehr als zwei Stunden in dieser Zeit. Die werktägliche
   Arbeitszeit von Nachtarbeitenden darf acht Stunden nur überschreiten, wenn
   der Ausgleich binnen eines Kalendermonats oder vier Wochen erfolgt — ein
   deutlich kürzerer Zeitraum als der allgemeine.
   -------------------------------------------------------------------------- */

export const NACHT_AUSGLEICH_WOCHEN = 4;

/**
 * Hinweis nach § 6 Abs. 2 ArbZG (Register: AZ-NACHT-AUSGLEICH-01, vorläufig).
 *
 * Gilt nur für Nachtarbeitnehmer (§ 2 Abs. 5). Die werktägliche Arbeitszeit
 * darf acht Stunden nur überschreiten, wenn innerhalb eines Kalendermonats
 * ODER innerhalb von vier Wochen im Durchschnitt acht Stunden werktäglich
 * nicht überschritten werden. Ein Hinweis entsteht deshalb nur, wenn beide
 * Zeiträume über der Grenze liegen. Das ist ein Hinweis, keine Feststellung
 * eines Verstoßes: Tarifliche Abweichungen (§ 7) und die Einordnung als
 * Nachtarbeitnehmer prüft diese Funktion nicht; in die Planprüfung ist sie
 * noch nicht eingehängt.
 *
 * @param {(datum: string) => number} stundenAmTag
 * @param {string} bis  letzter betrachteter Tag
 */
export function nachtAusgleichHinweis(stundenAmTag, bis) {
  const vierWochen = ausgleichszeitraum(stundenAmTag, bis, { wochen: NACHT_AUSGLEICH_WOCHEN });
  const monatErster = bis.slice(0, 8) + "01";
  let stunden = 0;
  for (let d = monatErster; d <= bis; d = addDays(d, 1)) stunden += Number(stundenAmTag(d)) || 0;
  const tage = werktage(monatErster, bis);
  const kalendermonat = { von: monatErster, bis, werktage: tage,
    stunden: Math.round(stunden * 100) / 100, eingehalten: stunden <= tage * DURCHSCHNITT_TAG };
  return { hinweis: !vierWochen.eingehalten && !kalendermonat.eingehalten, vierWochen, kalendermonat };
}

/* --------------------------------------------------------------------------
   WOHER EINE ANFORDERUNG KOMMT — UND WOFÜR SIE GILT

   Bis hierher stand die Rechtsgrundlage einer Qualifikation als Fließtext
   im Datensatz. Für einen Menschen lesbar, für die Anwendung nicht: Sie
   formulierte jede harte Sperre gleich — „Der Einsatz ist unzulässig" —,
   ganz gleich, ob dahinter das Pflegeberufegesetz stand oder eine
   betriebliche Festlegung aus der Gefährdungsbeurteilung. Das ist genau
   die Anmaßung, vor der ein Compliance-Werkzeug sich hüten muss: Es darf
   keine Gesetzeskraft behaupten, die ihm niemand gesagt hat.

   Zwei Merkmale, und sie sind ausdrücklich unabhängig voneinander:

   EBENE — woher die Anforderung stammt. Bundesrecht gilt überall gleich,
   Landesrecht nur in den genannten Ländern, Tarif- und Dienstvereinbarungen
   binden den Betrieb, aber sind kein Gesetz, und eine betriebliche
   Festlegung ist die eigene Entscheidung des Arbeitgebers.

   BEZUG — woran die Anforderung hängt. An der Person, an einer bestimmten
   Tätigkeit oder an einer bestimmten Einrichtung.

   Dass beides getrennt sein muss, zeigt § 34a GewO: Die Sachkundeprüfung
   ist Bundesrecht und gilt trotzdem nicht für jeden Wachmann, sondern nur
   für die dort genannten Tätigkeiten. „Bundesrecht" und „gilt für alle"
   sind eben nicht dasselbe. Dasselbe in der Pflege: Die Fachweiterbildung
   Intensiv ist keine bundeseinheitliche Pflicht, sondern hängt an Land,
   Einrichtung und Funktion.

   Ohne Angabe gilt „betrieblich". Das ist die vorsichtige Richtung: Wer
   nichts hinterlegt hat, bekommt keine Gesetzesbehauptung geschenkt.
   -------------------------------------------------------------------------- */

export const EBENEN = {
  bund: { label: "Bundesrecht", kurz: "Bund", gesetzlich: true,
    wort: "unzulässig", satz: "Gilt bundesweit gleich." },
  land: { label: "Landesrecht", kurz: "Land", gesetzlich: true,
    wort: "unzulässig", satz: "Gilt nur in den genannten Bundesländern." },
  tarif: { label: "Tarif oder Dienstvereinbarung", kurz: "Tarif", gesetzlich: false,
    wort: "nicht vereinbarungsgemäß", satz: "Bindet den Betrieb, ist aber kein Gesetz." },
  betrieb: { label: "Betriebliche Festlegung", kurz: "Betrieb", gesetzlich: false,
    wort: "gegen die betriebliche Vorgabe", satz: "Eigene Entscheidung des Arbeitgebers." },
};

export const BEZUEGE = {
  person: { label: "an der Person", satz: "Gilt für die Person unabhängig vom Dienst." },
  taetigkeit: { label: "an der Tätigkeit", satz: "Gilt nur für bestimmte Tätigkeiten." },
  einrichtung: { label: "an der Einrichtung", satz: "Gilt nur in bestimmten Einrichtungen." },
};

/**
 * Wie verbindlich ist diese Qualifikation hier und heute?
 *
 * @param {object} q          Die Qualifikation aus dem Bestand
 * @param {object} [kontext]
 * @param {string} [kontext.land]  Bundesland des Einsatzorts, zweistellig
 */
export function verbindlichkeit(q, kontext = {}) {
  const ebene = q && EBENEN[q.ebene] ? q.ebene : "betrieb";
  const def = EBENEN[ebene];
  const bezug = q && BEZUEGE[q.bezug] ? q.bezug : "person";
  const laender = Array.isArray(q && q.laender) ? q.laender.filter(Boolean) : [];

  /* Landesrecht ohne Länderangabe bindet überall — das ist keine gute
     Konfiguration, aber die sichere Auslegung wäre hier die falsche: Wer
     Landesrecht einträgt und kein Land nennt, meint in aller Regel „mein
     Betrieb". Gemeldet wird der Mangel trotzdem, siehe unten. */
  const giltHier = ebene !== "land" || laender.length === 0
    || (!!kontext.land && laender.includes(kontext.land));

  return {
    ebene, bezug, laender, giltHier,
    label: def.label, kurz: def.kurz, gesetzlich: def.gesetzlich, wort: def.wort,
    /* Eine Sperre wirkt nur, wo die Anforderung überhaupt gilt. */
    sperrt: !!(q && q.harteSperre) && giltHier,
  };
}

/**
 * Mängel in der Konfiguration einer Qualifikation.
 *
 * Nicht der Plan wird geprüft, sondern die Regel selbst. Eine Sperre ohne
 * Rechtsgrundlage ist keine Rechtsdurchsetzung, sondern eine Behauptung —
 * und eine tätigkeitsabhängige Anforderung, die pauschal jeden Dienst
 * sperrt, ist genau der Fehler, den § 34a GewO nicht hergibt.
 */
export function regelMaengel(q) {
  const aus = [];
  const v = verbindlichkeit(q);
  const name = (q && q.name) || "Qualifikation";

  if (q && q.harteSperre && !String(q.grundlage || "").trim())
    aus.push({ art: "ohneGrundlage", schwere: "warn", qualId: q.id,
      text: `${name} ist verbindlich und warnt bei jedem Einsatz, nennt aber keine Grundlage. `
        + "Wer vor einem Dienst warnt, sollte sagen können, worauf er sich stützt." });

  if (q && q.harteSperre && !v.gesetzlich)
    aus.push({ art: "sperreOhneGesetz", schwere: "info", qualId: q.id,
      /* Nicht kleinschreiben: „betriebliche festlegung" las sich wie ein
         Tippfehler. Der Klartext der Ebene ist ein Substantiv. */
      text: `${name} ist hinterlegt als: ${v.label}. Die Anforderung warnt trotzdem bei jedem Einsatz. `
        + "Das ist zulässig, wird aber als betriebliche Vorgabe (Achtung) ausgewiesen, nicht als Rechtsverstoß." });

  if (q && q.harteSperre && v.bezug === "taetigkeit")
    aus.push({ art: "pauschaleSperre", schwere: "warn", qualId: q.id,
      text: `${name} hängt an der Tätigkeit, warnt aber bei jedem Dienst. `
        + "Wo das Recht nach Tätigkeiten unterscheidet — etwa § 34a GewO —, gehört die Anforderung "
        + "an die betreffenden Dienstarten statt an alle." });

  if (q && q.ebene === "land" && !v.laender.length)
    aus.push({ art: "landOhneLand", schwere: "warn", qualId: q.id,
      text: `${name} ist als Landesrecht hinterlegt, nennt aber kein Bundesland. `
        + "Sie wirkt deshalb an allen Standorten gleich." });

  if (q && q.gueltigMonate && q.intervallBetrieblich && v.gesetzlich)
    aus.push({ art: "intervallBetrieblich", schwere: "info", qualId: q.id,
      text: `Die Pflicht zu ${name} folgt aus dem Gesetz, die Wiederholung alle `
        + `${q.gueltigMonate} Monate ist eine betriebliche Festlegung.` });

  return aus;
}

/* --------------------------------------------------------------------------
   § 6 Abs. 3 ArbZG — ARBEITSMEDIZINISCHE UNTERSUCHUNG

   Nachtarbeitnehmer haben das Recht, sich vor Beginn der Beschäftigung und
   danach in regelmäßigen Zeitabständen von nicht weniger als drei Jahren
   arbeitsmedizinisch untersuchen zu lassen. Nach Vollendung des
   fünfzigsten Lebensjahres steht ihnen die Untersuchung jährlich zu.

   Zwei Dinge, die hier bewusst nicht getan werden:

   Es ist ein Anspruch der Beschäftigten, keine Pflicht — wer nicht will,
   muss nicht. Der Befund ist deshalb ein Hinweis an den Betrieb, dass das
   Angebot fällig ist, und niemals eine Einsatzsperre.

   Und wer Nachtarbeitnehmer ist, steht in § 2 Abs. 5: wer Nachtarbeit in
   Wechselschicht leistet oder an mindestens 48 Tagen im Kalenderjahr. Die
   zweite Hälfte lässt sich zählen, die erste nicht — deshalb genügt hier
   die gezählte Schwelle, und der Kommentar sagt, warum das die
   vorsichtigere Richtung ist: Wer in Wechselschicht fährt, kommt fast
   immer auch über 48 Tage.
   -------------------------------------------------------------------------- */

export const NACHT_TAGE_SCHWELLE = 48;     // § 2 Abs. 5 Nr. 2
export const VORSORGE_MONATE = 36;         // § 6 Abs. 3 Satz 1
export const VORSORGE_MONATE_AB_50 = 12;   // § 6 Abs. 3 Satz 2

/**
 * Ist die arbeitsmedizinische Untersuchung fällig?
 *
 * @param {object} p
 * @param {number} p.nachtTage      Nachtdienste im laufenden Kalenderjahr
 * @param {number|null} p.alter     Alter am Stichtag, null wenn unbekannt
 * @param {string|null} p.letzte    Datum der letzten Untersuchung, ISO
 * @param {string} p.stichtag       Bezugstag, ISO
 */
export function vorsorgeFaellig({ nachtTage, alter, letzte, stichtag }) {
  if (!Number.isFinite(nachtTage) || nachtTage < NACHT_TAGE_SCHWELLE)
    return { nachtarbeitnehmer: false, faellig: false };

  const abstand = alter !== null && alter >= 50 ? VORSORGE_MONATE_AB_50 : VORSORGE_MONATE;

  /* Ohne jede Untersuchung ist das Angebot schon vor Beginn der
     Beschäftigung fällig — deshalb hier kein "unbekannt, also gut". */
  if (!letzte) return { nachtarbeitnehmer: true, faellig: true, abstand, letzte: null, faellig_am: null };

  const [jy, jm, jd] = String(letzte).split("-").map(Number);
  const f = new Date(jy, (jm - 1) + abstand, jd);
  const faelligAm = iso(f);
  return { nachtarbeitnehmer: true, faellig: stichtag >= faelligAm, abstand, letzte, faellig_am: faelligAm };
}

/* --------------------------------------------------------------------------
   § 11 ArbZG — SONN- UND FEIERTAGSRUHE

   Zwei getrennte Vorschriften, die gern verwechselt werden.

   Absatz 1: Mindestens fünfzehn Sonntage im Jahr müssen beschäftigungsfrei
   bleiben. Das ist eine Jahresbilanz je Person, kein Ereignis an einem
   einzelnen Tag — sie lässt sich erst beurteilen, wenn man das ganze Jahr
   ansieht, und deshalb rechnet die Funktion auch mit dem noch offenen Rest
   des Jahres.

   Absatz 3: Wer an einem Sonntag arbeitet, muss einen Ersatzruhetag
   innerhalb eines den Beschäftigungstag einschließenden Zeitraums von zwei
   Wochen haben. Bei Feiertagsarbeit an einem Werktag sind es acht Wochen.

   Der Ersatzruhetag ist ein ganzer freier Tag — kein Tag mit einem kurzen
   Dienst, und auch kein Tag, der ohnehin schon als Ersatz für einen anderen
   Sonntag verbraucht ist. Das zweite ist der Grund, warum hier zugeordnet
   und nicht bloß gezählt wird: Bei zwei Sonntagen in Folge und nur einem
   freien Tag dazwischen wäre eine Zählung zufrieden, die Vorschrift nicht.
   -------------------------------------------------------------------------- */

export const FREIE_SONNTAGE_MIN = 15;       // § 11 Abs. 1
export const ERSATZ_TAGE_SONNTAG = 14;      // § 11 Abs. 3 Satz 1
export const ERSATZ_TAGE_FEIERTAG = 56;     // § 11 Abs. 3 Satz 2

/**
 * Ordnet jedem Sonn- und Feiertagsdienst einen Ersatzruhetag zu.
 *
 * `hatDienst(datum)` sagt, ob an dem Tag gearbeitet wird; `istFeiertag`
 * ebenso. Beide bekommen ISO-Tage. Zurück kommt eine Liste der Tage, für
 * die kein freier Tag mehr übrig war.
 *
 * Zugeordnet wird gierig und vom frühesten Anspruch aus: Wer den engeren
 * Zeitraum hat — der Sonntag mit zwei Wochen —, greift zuerst zu. Andernfalls
 * verbraucht ein Feiertag mit acht Wochen Spielraum den einen freien Tag,
 * den der Sonntag daneben zwingend gebraucht hätte.
 */
const ER_SCRATCH_MAX = 4096 + 2 * ERSATZ_TAGE_FEIERTAG;
const ER_ARBEIT_SCRATCH = new Int8Array(ER_SCRATCH_MAX);
const ER_BELEGT_SCRATCH = new Uint8Array(ER_SCRATCH_MAX);
let erScratchAktiv = false;

export function ersatzruhetage(hatDienst, istFeiertag, von, bis, opt = undefined) {
  const nVon = tagNr(von);
  const nBis = tagNr(bis);
  const len = nBis - nVon + 1;
  if (Number.isInteger(nVon) && Number.isInteger(nBis) && len > 0 && len <= 4000) {
    const hatDienstNr = opt && typeof opt.hatDienstNr === "function" ? opt.hatDienstNr : null;
    const istFeiertagNr = opt && typeof opt.istFeiertagNr === "function" ? opt.istFeiertagNr : null;
    const OFF = ERSATZ_TAGE_FEIERTAG - 1;
    const gesamt = len + 2 * OFF;
    const basisNr = nVon - OFF;
    const basisDow = (((basisNr + 3) % 7) + 7) % 7;
    const nutztScratch = !erScratchAktiv && gesamt <= ER_SCRATCH_MAX;
    const arbeit = nutztScratch ? ER_ARBEIT_SCRATCH : new Int8Array(gesamt);
    const belegtFlag = nutztScratch ? ER_BELEGT_SCRATCH : new Uint8Array(gesamt);
    if (nutztScratch) {
      erScratchAktiv = true;
      arbeit.fill(-1, 0, gesamt);
      belegtFlag.fill(0, 0, gesamt);
    } else {
      arbeit.fill(-1);
    }
    try {
      const getArbeit = (idx) => {
        let v = arbeit[idx];
        if (v === -1) {
          const nr = basisNr + idx;
          v = (hatDienstNr ? hatDienstNr(nr) : hatDienst(tagAus(nr))) ? 1 : 0;
          arbeit[idx] = v;
        }
        return v === 1;
      };
      const anspruch = [];
      const endeIdx = OFF + len;
      for (let idx = OFF; idx < endeIdx; idx++) {
        if (!getArbeit(idx)) continue;
        const sonntag = (basisDow + idx) % 7 === 6;
        const nr = basisNr + idx;
        let datum = "";
        let feiertag;
        if (istFeiertagNr) {
          feiertag = istFeiertagNr(nr);
          if (!sonntag && !feiertag) continue;
          datum = tagAus(nr);
        } else {
          datum = tagAus(nr);
          feiertag = istFeiertag(datum);
          if (!sonntag && !feiertag) continue;
        }
        /* Ein Feiertag, der auf einen Sonntag fällt, ist ein Sonntag — die
           kürzere Frist gilt. */
        anspruch.push({ idx, datum, art: sonntag ? "sonntag" : "feiertag",
          frist: sonntag ? ERSATZ_TAGE_SONNTAG : ERSATZ_TAGE_FEIERTAG });
      }
      if (!anspruch.length) return { offen: [], belegt: [] };
      if (anspruch.length > 1) {
        anspruch.sort((a, b) => (a.frist - b.frist) || (a.idx - b.idx));
      }
      const belegtIdxs = [];
      const offen = [];
      for (let ai = 0; ai < anspruch.length; ai++) {
        const a = anspruch[ai];
        const weite = a.frist - 1;
        let gefunden = -1;
        for (let abstand = 1; abstand <= weite; abstand++) {
          let idx = a.idx + abstand;
          if (!belegtFlag[idx] && (basisDow + idx) % 7 !== 6 && !getArbeit(idx)) { gefunden = idx; break; }
          idx = a.idx - abstand;
          if (!belegtFlag[idx] && (basisDow + idx) % 7 !== 6 && !getArbeit(idx)) { gefunden = idx; break; }
        }
        if (gefunden >= 0) { belegtFlag[gefunden] = 1; belegtIdxs.push(gefunden); }
        else offen.push({ datum: a.datum, art: a.art, frist: a.frist });
      }
      if (belegtIdxs.length > 1) belegtIdxs.sort((x, y) => x - y);
      const belegt = new Array(belegtIdxs.length);
      for (let i = 0; i < belegtIdxs.length; i++) belegt[i] = tagAus(basisNr + belegtIdxs[i]);
      return { offen, belegt };
    } finally {
      if (nutztScratch) erScratchAktiv = false;
    }
  }
  const anspruch = [];
  for (let d = von; d <= bis; d = addDays(d, 1)) {
    if (!hatDienst(d)) continue;
    const sonntag = dow(d) === 6;
    const feiertag = istFeiertag(d);
    if (!sonntag && !feiertag) continue;
    /* Ein Feiertag, der auf einen Sonntag fällt, ist ein Sonntag — die
       kürzere Frist gilt. */
    anspruch.push({ datum: d, art: sonntag ? "sonntag" : "feiertag",
      frist: sonntag ? ERSATZ_TAGE_SONNTAG : ERSATZ_TAGE_FEIERTAG });
  }
  if (!anspruch.length) return { offen: [], belegt: [] };
  if (anspruch.length > 1) {
    anspruch.sort((a, b) => (a.frist - b.frist) || (a.datum < b.datum ? -1 : 1));
  }

  const belegt = new Set();
  const offen = [];
  for (const a of anspruch) {
    /* „Innerhalb eines den Beschäftigungstag einschließenden Zeitraums von
       zwei Wochen." Der Zeitraum ist nicht um den Tag zentriert — er darf
       beliebig liegen, solange er beide Tage enthält. Ein Zeitraum von n
       Tagen, der Tag und Ersatztag umfasst, existiert genau dann, wenn ihr
       Abstand höchstens n − 1 beträgt. Beim Sonntag also dreizehn Tage in
       jede Richtung, nicht sechs.

       Gesucht wird vom Tag aus nach außen, und bei gleichem Abstand zuerst
       nach hinten: Ein Ruhetag nach dem gearbeiteten Sonntag ist der
       naheliegende Fall, und er lässt die früheren Tage für ältere
       Ansprüche frei. */
    const weite = a.frist - 1;
    let gefunden = null;
    for (let abstand = 1; abstand <= weite && !gefunden; abstand++) {
      for (const k of [abstand, -abstand]) {
        const t = addDays(a.datum, k);
        if (belegt.has(t) || hatDienst(t)) continue;
        if (dow(t) === 6) continue;        // ein Sonntag ist kein Ersatz für einen Sonntag
        gefunden = t; break;
      }
    }
    if (gefunden) belegt.add(gefunden);
    else offen.push(a);
  }
  return { offen, belegt: belegt.size > 1 ? [...belegt].sort() : [...belegt] };
}

/**
 * Die Jahresbilanz nach § 11 Abs. 1.
 *
 * Gezählt werden die Sonntage des Kalenderjahres ohne Dienst. Solange das
 * Jahr läuft, zählen die noch nicht verplanten Sonntage als frei mit —
 * sonst meldete die Prüfung im Januar für jeden einen Verstoß.
 */
export function freieSonntage(hatDienst, jahr, bisDatum = null) {
  let frei = 0, gearbeitet = 0, offen = 0;
  const startStr = `${jahr}-01-01`;
  const endStr = `${jahr}-12-31`;
  const nStart = tagNr(startStr);
  const nEnd = tagNr(endStr);
  if (Number.isInteger(nStart) && Number.isInteger(nEnd) && tagAus(nStart) === startStr && tagAus(nEnd) === endStr) {
    const w = (((nStart + 3) % 7) + 7) % 7;
    const ersterSo = nStart + (6 - w);
    const bisStrOk = typeof bisDatum === "string" && bisDatum.length === 10;
    const nBis = bisStrOk ? tagNr(bisDatum) : null;
    const bisOk = bisStrOk && Number.isInteger(nBis) && tagAus(nBis) === bisDatum;
    const hatNr = typeof hatDienst.nr === "function" ? hatDienst.nr : null;
    if (!bisDatum || bisOk) {
      for (let n = ersterSo; n <= nEnd; n += 7) {
        if (bisOk && nBis !== null && n > nBis) { offen++; continue; }
        if (hatNr ? hatNr(n) : hatDienst(tagAus(n))) gearbeitet++; else frei++;
      }
    } else {
      for (let n = ersterSo; n <= nEnd; n += 7) {
        const d = tagAus(n);
        if (bisDatum && d > bisDatum) { offen++; continue; }
        if (hatDienst(d)) gearbeitet++; else frei++;
      }
    }
  } else {
    for (let d = startStr; d <= endStr; d = addDays(d, 1)) {
      if (dow(d) !== 6) continue;
      if (bisDatum && d > bisDatum) { offen++; continue; }
      if (hatDienst(d)) gearbeitet++; else frei++;
    }
  }
  const moeglich = frei + offen;
  return {
    frei, gearbeitet, offen,
    moeglich,
    /* Nur wenn selbst alle offenen Sonntage frei bleiben die Zahl nicht mehr
       erreichen, steht der Verstoß fest. Vorher ist es eine Warnung wert,
       aber keine Feststellung. */
    verletzt: moeglich < FREIE_SONNTAGE_MIN,
    knapp: moeglich >= FREIE_SONNTAGE_MIN && frei < FREIE_SONNTAGE_MIN,
    noetig: FREIE_SONNTAGE_MIN,
  };
}

/* --------------------------------------------------------------------------
   BESONDERE PERSONENGRUPPEN

   Drei Fälle, in denen die Software einen Plan verhindern muss, der sonst
   zulässig wäre. Alle drei sind in Pflege und Sicherheit alltäglich.
   -------------------------------------------------------------------------- */

/**
 * Wie schwer wiegt das Ergebnis von aufgabeGedeckt() in der Planprüfung?
 * null: gedeckt und bewertbar — kein Befund. Eine Aufgabe ohne Qualifikation
 * meldet gedeckt:true mit offen:true; das ist „nicht bewertbar" und darf nie
 * als erfüllt durchgehen, sondern bleibt als Hinweis sichtbar.
 */
export function aufgabeSchwere(ergebnis) {
  if (ergebnis.gedeckt && !ergebnis.offen) return null;
  return ergebnis.offen ? "warn" : "danger";
}

/** Die Wochenstundengrenze einer Person: aus den Rohdaten
    (einschraenkungen.wiedereingliederung) oder — ohne sie — aus den
    Einsatzregeln. { von, bis, maxStundenWoche, neutral } oder null. */
export function stundengrenzeFuer(person) {
  const w = person && person.einschraenkungen && person.einschraenkungen.wiedereingliederung;
  if (w) return { von: w.von, bis: w.bis, maxStundenWoche: w.maxStundenWoche, neutral: false };
  const n = stundengrenzeAusRegeln(person && person.planungsregeln);
  return n ? { ...n, neutral: true } : null;
}

/**
 * Schutz bei der Einteilung eines Dienstes (Ersatzsuche, Vergabe,
 * Selbstplanung — alles, was hindernisse() in App.jsx fragt; Commit S2).
 * Dieselbe Prüfung wie die Planprüfung (schutzBefundeFuer), auf beiden
 * Sichten — Rohdaten oder Einsatzregeln, sonst sperrend:
 * - harte Befunde sperren (hindernisse), weiche sind Hinweise;
 * - die Wochenstundengrenze ist weich wie in der Planprüfung (Commit S2a):
 *   Würde der Dienst sie überschreiten, gibt es einen Hinweis, keine Sperre.
 *   wochenStunden sind die in der Woche schon geplanten Stunden (Zahl oder
 *   Funktion); grenze beschreibt die Überschreitung.
 * Texte für die Einsatzregeln sind neutral; mit Rohdaten trägt der Text die
 * Fundstelle wie in der Planprüfung.
 * @param {any} person
 * @param {any} dienstart
 * @param {string} datum
 * @param {number | (() => number)} [wochenStunden]
 * @param {any} [einst] Einstellungen des Betriebs (jugendschutz.mehrschichtig)
 * @returns {{ hindernisse: string[], hinweise: string[], grenze: null | { maxStundenWoche: number, neutral: boolean } }}
 */
export function einsatzSchutz(person, dienstart, datum, wochenStunden = 0, einst = undefined) {
  const hindernisse = [], hinweise = [];
  for (const b of schutzEinsatz(person, dienstart, datum, einst)) {
    const satz = String(b.text || "").replace(/\.$/, "");
    (b.sperrt ? hindernisse : hinweise).push(b.neutral ? satz : `${b.regel}: ${satz}`);
  }
  const g = stundengrenzeHinweis(person, dienstart, datum, wochenStunden);
  if (g) hinweise.push(g.text);
  return { hindernisse, hinweise, grenze: g ? g.grenze : null };
}

/**
 * Die Wochenstundengrenze bei einer Einteilung (S2a): weich, ein Hinweis.
 * Allein für Stellen, die die Schutzbefunde schon aus schutzEinsatz haben
 * (Warndialog) und nur die Grenze dazunehmen — so steht kein Befund doppelt.
 * @param {any} person
 * @param {any} dienstart
 * @param {string} datum
 * @param {number | (() => number)} [wochenStunden]
 * @returns {null | { text: string, grenze: { maxStundenWoche: number, neutral: boolean } }}
 */
export function stundengrenzeHinweis(person, dienstart, datum, wochenStunden = 0) {
  const w = stundengrenzeFuer(person);
  if (!w || w.von > datum || w.bis < datum) return null;
  const std = typeof wochenStunden === "function" ? wochenStunden() : wochenStunden;
  const label = w.neutral ? "Wochenstundengrenze" : "Wiedereingliederung";
  if (typeof w.maxStundenWoche !== "number" || !Number.isFinite(w.maxStundenWoche) || w.maxStundenWoche < 0
    || typeof std !== "number" || !Number.isFinite(std) || std < 0) {
    return { text: `${label}: Grenzwert oder Wochenstunden ungültig (nicht bewertbar)`,
      grenze: { maxStundenWoche: w.maxStundenWoche, neutral: w.neutral } };
  }
  const schichtStd = datum && !ohneZeiten(dienstart) ? dauerAm(datum, dienstart) : dauer(dienstart);
  if (std + schichtStd <= w.maxStundenWoche) return null;
  const h = Number(w.maxStundenWoche).toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return { text: `${label}: höchstens ${h} h je Woche`,
    grenze: { maxStundenWoche: w.maxStundenWoche, neutral: w.neutral } };
}

/** Die Wochenstundengrenze aus den Einsatzregeln — in der Form, die die
    Prüfung bisher aus einschraenkungen.wiedereingliederung las. */
export function stundengrenzeAusRegeln(planungsregeln) {
  const r = (Array.isArray(planungsregeln) ? planungsregeln : [])
    .find((x) => x && x.regel === "stundengrenzeWoche");
  return r ? { von: r.von, bis: r.bis, maxStundenWoche: r.wert } : null;
}

/* --------------------------------------------------------------------------
   § 7 BUrlG — URLAUBSVERFALL UND HINWEISPFLICHT

   Nach der Rechtsprechung des EuGH (C-684/16) und des BAG (9 AZR 541/15)
   verfällt Urlaub nur, wenn der Arbeitgeber rechtzeitig und ausdrücklich auf
   den drohenden Verfall hingewiesen hat. Ohne Hinweis wird er übertragen und
   häuft sich an.

   Die Anwendung führt Urlaubskonten und ist damit die natürliche Stelle für
   diesen Hinweis. Das ist kein Beiwerk: Es nimmt dem Betrieb ein echtes
   Haftungsrisiko ab.
   -------------------------------------------------------------------------- */

/**
 * Steht ein Hinweis an?
 * @param offen         nicht genommene Tage
 * @param heuteDatum    Stichtag
 * @param letzterHinweis Datum des letzten protokollierten Hinweises
 */
export function urlaubshinweisFaellig(offen, heuteDatum, letzterHinweis) {
  if (!offen || offen <= 0) return { faellig: false };
  const jahr = Number(String(heuteDatum).slice(0, 4));
  const monat = Number(String(heuteDatum).slice(5, 7));

  /* Der Hinweis muss so früh kommen, dass der Urlaub noch zu nehmen ist.
     Ab Oktober bleibt dafür ein Vierteljahr — das ist die übliche Praxis. */
  if (monat < 10) return { faellig: false };

  const schonGewarnt = letzterHinweis
    && Number(String(letzterHinweis).slice(0, 4)) === jahr
    && Number(String(letzterHinweis).slice(5, 7)) >= 10;
  if (schonGewarnt) return { faellig: false };

  return {
    faellig: true,
    offen,
    verfaelltAm: `${jahr}-12-31`,
    /* Übertragung bis zum 31. März nur bei dringenden betrieblichen oder
       persönlichen Gründen (§ 7 Abs. 3 Satz 2). */
    uebertragBis: `${jahr + 1}-03-31`,
    text: `${offen} ${offen === 1 ? "Urlaubstag ist" : "Urlaubstage sind"} offen und ${offen === 1 ? "kann" : "können"} zum 31.12.${jahr} verfallen, `
      + "wenn die Voraussetzungen erfüllt sind; Stand im Urlaubskonto.",
  };
}

/* --------------------------------------------------------------------------
   KOMPETENZEN

   Eine Qualifikation sagt, was jemand ist: Pflegefachkraft, Notfallsanitäter,
   Elektrofachkraft. Eine Kompetenz sagt, was jemand an einer bestimmten
   Sache darf: dieses Beatmungsgerät bedienen, diese Anlage schalten, diesen
   Stapler fahren.

   Der Unterschied ist keine Wortklauberei. „Geräteeinweisung" als
   Qualifikation führen heißt: Wer sie hat, gilt als eingewiesen — in was,
   steht nirgends. § 4 MPBetreibV verlangt die Einweisung aber je Gerät, und
   nach § 12 BetrSichV gilt dasselbe für Arbeitsmittel. Wer zwölf
   Beatmungsgeräte betreibt, braucht zwölf Nachweise, nicht einen.

   Deshalb hier ein eigenes Objekt, das vier Dinge zusammenbringt:

     woran   das Betriebsmittel oder die Tätigkeit
     wer     die freigebende Stelle — nicht jede Einweisung darf jeder geben
     wann    Erteilung und Wiederholung
     wofür   die Dienstarten, für die sie Voraussetzung ist

   Die Prüfung selbst ist bewusst einfach gehalten und rein: Sie bekommt
   Kompetenz und Nachweis und sagt, wie es steht. Was daraus folgt —
   Hinweis, Warnung oder Sperre — entscheidet die Anwendung.
   -------------------------------------------------------------------------- */

/** Wie lange vorher auf eine ablaufende Kompetenz hingewiesen wird. */
export const KOMPETENZ_VORLAUF = 60;

/**
 * Stand einer Kompetenz an einer Person.
 *
 * @param {object} kompetenz  Eintrag aus m.kompetenzen
 * @param {object|null} nachweis  Eintrag aus person.kompetenzNachweise
 * @param {string} heuteDatum
 * @returns {{stand: string, bis: (string|null), tage: (number|null),
 *   unbefristet: boolean, zurueckgenommen?: string}}
 *   stand: "fehlt" | "gueltig" | "laeuft_ab" | "abgelaufen"
 */
export function kompetenzStand(kompetenz, nachweis, heuteDatum) {
  if (!kompetenz) return { stand: "fehlt", bis: null, tage: null, unbefristet: false };
  if (!nachweis || !nachweis.ab)
    return { stand: "fehlt", bis: null, tage: null, unbefristet: false };

  /* Eine zurückgenommene Freigabe zählt nicht — sie steht weiter im
     Verlauf, damit nachvollziehbar bleibt, dass es sie gab. */
  if (nachweis.zurueckgenommen)
    return { stand: "fehlt", bis: null, tage: null, unbefristet: false,
      zurueckgenommen: nachweis.zurueckgenommen };

  /* Ohne Wiederholungsfrist gilt sie, bis jemand sie zurücknimmt. Ein
     ausdrücklich gesetztes Ende wirkt trotzdem. */
  const frist = kompetenz.wiederholungMonate;
  const bis = nachweis.bis
    || (frist ? addDays(nachweis.ab, Math.round(frist * 30.44)) : null);
  if (!bis) return { stand: "gueltig", bis: null, tage: null, unbefristet: true };

  const tage = between(heuteDatum, bis);
  return {
    stand: tage < 0 ? "abgelaufen" : tage <= KOMPETENZ_VORLAUF ? "laeuft_ab" : "gueltig",
    bis, tage, unbefristet: false,
  };
}

/** Gilt die Kompetenz an diesem Tag? */
export function kompetenzGilt(kompetenz, nachweis, datum) {
  const s = kompetenzStand(kompetenz, nachweis, datum);
  return s.stand === "gueltig" || s.stand === "laeuft_ab";
}

/**
 * Widersprüche in einer Kompetenz. Dasselbe Muster wie regelMaengel für
 * Qualifikationen: Die Anwendung soll sagen können, was an einer Vorgabe
 * nicht schlüssig ist, statt sie stillschweigend anzuwenden.
 */
export function kompetenzMaengel(k) {
  const aus = [];
  const name = (k && k.name) || "Kompetenz";
  if (!k) return aus;

  if ((k.pflichtFuer || []).length && !String(k.grundlage || "").trim())
    aus.push({ art: "ohneGrundlage", schwere: "warn", kompetenzId: k.id,
      text: `${name} ist Voraussetzung für einen Dienst, nennt aber keine Grundlage. `
        + "Wer eine Einteilung verhindert, sollte sagen können, worauf er sich stützt." });

  if (k.art === "geraet" && !k.betriebsmittelId)
    aus.push({ art: "geraetOhneMittel", schwere: "warn", kompetenzId: k.id,
      text: `${name} ist als Geräteeinweisung angelegt, nennt aber kein Betriebsmittel. `
        + "§ 4 MPBetreibV und § 12 BetrSichV verlangen die Einweisung je Gerät — "
        + "ohne Zuordnung bleibt offen, worauf sie sich bezieht." });

  if (!String(k.freigabeStelle || "").trim())
    aus.push({ art: "ohneFreigabeStelle", schwere: "info", kompetenzId: k.id,
      text: `Für ${name} ist keine freigebende Stelle hinterlegt. `
        + "Bei einer Prüfung ist das die erste Frage." });

  return aus;
}

/**
 * Welche Kompetenzen fehlen dieser Person für diese Dienstart?
 *
 * Steht hier statt in der Oberfläche, damit sie sich prüfen lässt: Die
 * Sperrwirkung ist der Grund, warum es das Objekt überhaupt gibt, und was
 * einen Dienst verhindert, gehört in den geprüften Kern.
 *
 * @param {Array} kompetenzen   alle Kompetenzen des Betriebs
 * @param {Array} nachweise     die Nachweise der Person
 * @param {string} dienstId
 * @param {string} datum
 * @param {Function} [mittelName] gibt zu einer Betriebsmittelkennung den Namen
 * @returns {Array<{komp: object, stand: object, text: string}>}
 */
export function fehlendeKompetenzen(kompetenzen, nachweise, dienstId, datum, mittelName) {
  const aus = [];
  for (const k of kompetenzen || []) {
    if (!(k.pflichtFuer || []).includes(dienstId)) continue;
    const n = (nachweise || []).find((x) => x.kompetenzId === k.id) || null;
    if (kompetenzGilt(k, n, datum)) continue;
    const stand = kompetenzStand(k, n, datum);
    const woran = k.betriebsmittelId && mittelName ? mittelName(k.betriebsmittelId) : null;
    aus.push({ komp: k, stand,
      text: `${k.name}${woran ? ` (${woran})` : ""} `
        + (stand.stand === "abgelaufen" ? `abgelaufen am ${stand.bis}` : "fehlt")
        + (k.grundlage ? ` — ${k.grundlage}` : "") });
  }
  return aus;
}

/* --------------------------------------------------------------------------
   VORBEHALTENE AUFGABEN — § 4 PflBG

   Manche Tätigkeiten darf nur ausüben, wer eine bestimmte Berufserlaubnis
   hat. § 4 PflBG nennt drei: die Erhebung und Feststellung des individuellen
   Pflegebedarfs, die Organisation und Steuerung des Pflegeprozesses sowie
   die Analyse, Evaluation und Sicherung der Qualität der Pflege. Sie sind
   Pflegefachpersonen vorbehalten — nicht „möglichst", sondern ausschließlich.

   Der Unterschied zur Fachkraftquote: Die Quote ist ein Anteil („mindestens
   die Hälfte"). Eine vorbehaltene Aufgabe ist eine Anwesenheit („mindestens
   eine, die es darf"). Eine Schicht mit vier Hilfskräften und einer Quote
   von null erfüllt keine Quote — aber sie kann trotzdem rechtswidrig sein,
   weil niemand da ist, der die Pflegeplanung verantworten darf.

   Deshalb ein eigenes Objekt: eine Aufgabe, die an Dienstarten hängt und
   eine Qualifikation verlangt. Die Anwendung prüft je Schicht, ob jemand da
   ist, der sie ausüben darf — und sagt, wenn nicht.

   Weil § 4 PflBG nur für die Pflege gilt und andere Gewerbe eigene
   Vorbehalte kennen (§ 34a GewO für bestimmte Bewachungstätigkeiten,
   Schaltberechtigung im Energiebereich), ist die Aufgabe allgemein
   modelliert und trägt ihre Grundlage selbst.
   -------------------------------------------------------------------------- */

/** Die Aufgaben aus § 4 Abs. 2 PflBG, als Vorschlag für Pflege und Klinik. */
export const AUFGABEN_PFLBG = [
  { name: "Pflegebedarf erheben und feststellen",
    grundlage: "§ 4 Abs. 2 Nr. 1 PflBG — Erhebung und Feststellung des individuellen "
      + "Pflegebedarfs, Planung der Pflege",
    vorbehalten: true },
  { name: "Pflegeprozess organisieren und steuern",
    grundlage: "§ 4 Abs. 2 Nr. 2 PflBG — Organisation, Gestaltung und Steuerung des "
      + "Pflegeprozesses",
    vorbehalten: true },
  { name: "Pflegequalität analysieren und sichern",
    grundlage: "§ 4 Abs. 2 Nr. 3 PflBG — Analyse, Evaluation, Sicherung und Entwicklung "
      + "der Qualität der Pflege",
    vorbehalten: true },
];

/**
 * Ist die Aufgabe in dieser Schicht abgedeckt?
 *
 * @param {object} aufgabe            { name, qualifikationId, mindestens, grundlage }
 * @param {Array} personenImDienst    wer in dieser Schicht arbeitet
 * @param {Function} hatQualifikation (person, qualId) => boolean
 * @returns {{gedeckt: boolean, ist: number, noetig: number, text: string,
 *   offen?: boolean}}
 */
export function aufgabeGedeckt(aufgabe, personenImDienst, hatQualifikation) {
  const rohMind = aufgabe ? aufgabe.mindestens : undefined;
  if (rohMind !== undefined && rohMind !== null && (typeof rohMind !== "number" || !Number.isInteger(rohMind) || rohMind < 1)) {
    return { gedeckt: false, ist: 0, noetig: 1, offen: true,
      text: `${(aufgabe && aufgabe.name) || "Diese Aufgabe"} hat eine ungültige Mindestbesetzung (nicht bewertbar).` };
  }
  const noetig = rohMind === undefined || rohMind === null ? 1 : rohMind;
  const qid = aufgabe && aufgabe.qualifikationId;
  if (!qid)
    return { gedeckt: true, ist: 0, noetig, offen: true,
      text: `${(aufgabe && aufgabe.name) || "Diese Aufgabe"} nennt keine Qualifikation. `
        + "Ohne sie lässt sich nicht prüfen, wer sie ausüben darf." };

  const ist = (personenImDienst || []).filter((p) => hatQualifikation(p, qid)).length;
  const gedeckt = ist >= noetig;
  return {
    gedeckt, ist, noetig,
    text: gedeckt
      ? `${aufgabe.name}: ${ist} von ${noetig} nötigen im Dienst.`
      : `${aufgabe.name}: niemand im Dienst, der sie ausüben darf`
        + (noetig > 1 ? ` (${ist} von ${noetig})` : "")
        + (aufgabe.grundlage ? ` — ${aufgabe.grundlage}` : ""),
  };
}
