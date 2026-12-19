/* ==========================================================================
   ZEITERFASSUNG — was Beschäftigte selbst eintragen dürfen

   Bis Oktober 2026 übernahm der Server bei Beschäftigten jeden eigenen
   Schlüssel aus `erfassung` so, wie er übermittelt wurde: anlegen für
   beliebige Tage, auch künftige, ändern und löschen — auch die Zeiten, die
   /api/stempeln mit Ortsprüfung geschrieben hatte —, mit beliebigen
   Zusatzfeldern. Die Stempeluhr ließ sich so einfach überschreiben.

   Gewollt ist ein einziger Vorgang: „Zeiten bestätigen" in „Meine
   Schichten". Für einen vergangenen Tag mit geplantem Dienst, an dem es
   noch keine erfasste Zeit gibt, bestätigt die Person entweder „wie
   geplant" (start und ende leer) oder „abweichend" mit Beginn, Ende und
   Grund. Das läuft über einen eigenen Endpunkt (POST /api/zeit-bestaetigen)
   mit ausdrücklicher Antwort — nicht über das allgemeine Speichern, das
   eine verworfene Angabe nicht melden kann: Die Oberfläche hätte den Tag
   als bestätigt gezeigt, bis zum nächsten Neuladen.

   Ob an einem Tag Dienst geplant ist, rechnet der Server selbst — mit der
   einen Planrechnung dienstAm (fachpruefung.mjs; WP-38): Schichtfolge der
   Einheit, Teilzeit, Abweichungen, Abwesenheiten, ohne die Postenvergabe —
   die ändert nur, welcher Dienst, nicht ob einer (personTag in
   server/lib/engine/plan.mjs stellt nur im Zweig `ab === undefined && plan`
   von einer Dienstart auf eine andere um; ohne Plandienst bleibt es bei
   keinem). personTag und dienstAm teilen sich einheitAm, einheitDienst,
   teilzeitDienst und imDienst aus fachpruefung.mjs.

   TECHNISCHE SCHULD — Uhr. „Heute" ist hier heuteBerlin() zum Zeitpunkt
   der Anfrage. Tests rechnen ihr „heute" einmal beim Start; fällt
   Mitternacht (Europe/Berlin) dazwischen, verschieben sich die relativen
   Tage. Ziel: eine injizierbare Uhr (server/lib/uhr.mjs, jetzt()), im
   Testserver über eine Umgebungsvariable fest gestellt — nur bei
   NODE_ENV=test —, dieselbe Referenz in den HTTP-Prüfungen; in Unit-Tests
   der Parameter `heute` bzw. vi.setSystemTime.
   ========================================================================== */
import { pauseZuLang } from "./zeitregeln.mjs";
import { dienstAm, imDienst } from "./fachpruefung.mjs";
import { betriebstag, wanduhr, zeitpunktAusWanduhr, kalendertagEcht, BETRIEBSZONE } from "./betriebszeit.mjs";
import { zweiterAbschnittLage, geteilteAbschnitte } from "./schutzpruefung.mjs";

const TAG_MS = 86400000;
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const UHRZEIT = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;
export const RUECKBLICK_TAGE = 14;
const GRUND_MAX = 500;
const FELDER = ["start", "ende", "bestaetigt", "grund", "pause", "zweiterAbschnitt"];
/** GD2: Am geteilten Dienst nennt eine abweichende Angabe beide Abschnitte — sonst fiele der zweite still aus dem Ist. */
export const ZWEITER_ABSCHNITT_FEHLT = "Bei geteiltem Dienst beide Abschnitte angeben: den zweiten mit Beginn und Ende — oder ausdrücklich „nicht gearbeitet“.";
/**
 * Lage eines zweiten Abschnitts (Format HH:MM, hinter dem ersten, ohne Überschneidung, höchstens 24 Stunden; über
 * Mitternacht nur, wenn der geplante geteilte Dienst dorthin reicht) — eine Regel für Antrag und allgemeines Speichern.
 * @param {any} start  Beginn des ersten Abschnitts
 * @param {any} ende   Ende des ersten Abschnitts
 * @param {any} z2     der zweite Abschnitt { start, ende }
 * @param {{bis: number}|null} planZ2  Lage des geplanten zweiten Abschnitts (zweiterAbschnittLage) oder null
 * @returns {string|null} der Abweisungsgrund oder null
 */
export function zweiterAbschnittFehler(start, ende, z2, planZ2) {
  const lage = zweiterAbschnittLage({ start, ende, zweiterAbschnitt: z2 });
  if (!lage) return "Der zweite Abschnitt braucht Beginn und Ende (HH:MM) hinter dem ersten, ohne Überschneidung, höchstens 24 Stunden insgesamt.";
  /* Wie beim ersten: über Mitternacht nur, wenn der geplante Dienst dorthin reicht. */
  if (lage.bis > 1440 && !(planZ2 && planZ2.bis > 1440)) return "Der zweite Abschnitt reicht über Mitternacht, der geplante Dienst aber nicht.";
  return null;
}
/** Höchste Pause in Minuten (wie Korrektur und Antrag, WP-14; Stempeln und Selbstauskunft, WP-16). */
export const PAUSE_MAX = 180;
/** Beginn = Ende (0 oder 24 Stunden): eine Meldung für Selbstauskunft, Korrektur und Antrag (WP-14b M4, F8). */
export const BEGINN_GLEICH_ENDE = "Beginn und Ende sind dieselbe Uhrzeit — das wäre eine Dauer von 0 oder 24 Stunden. "
  + "Bitte die tatsächlichen Zeiten angeben; 24 Stunden gehen nur an einem Tag mit geplantem 24-Stunden-Dienst.";
/** Eine angegebene Pause: ganze Minuten 0–180. undefined = keine Angabe, null = ungültig. */
export function pauseAngabe(roh) {
  if (roh === undefined || roh === null || roh === "") return undefined;
  const n = typeof roh === "number" ? roh : (typeof roh === "string" && /^\d{1,3}$/.test(roh.trim()) ? Number(roh.trim()) : NaN);
  return Number.isInteger(n) && n >= 0 && n <= PAUSE_MAX ? n : null;
}

const utc = (s) => new Date(`${s}T00:00:00Z`);
const iso = (d) => d.toISOString().slice(0, 10);
export const tagePlus = (s, n) => iso(new Date(utc(s).getTime() + n * TAG_MS));

/** Das heutige Datum dort, wo der Betrieb arbeitet — Alias für betriebstag(jetzt, Europe/Berlin) (WP-ZEIT, ZEIT-A). */
export function heuteBerlin(jetzt = new Date()) {
  return betriebstag(jetzt, BETRIEBSZONE);
}

/* --- Offener Stempelvorgang: technische Zuordnungsgrenze (Geo-Spezifikation B6) ---

   Ein Ende gehört nur dann automatisch zum offenen Beginn, wenn dieser
   höchstens 20 Stunden zurückliegt. Sonst hat die Person das Ausstempeln
   vergessen: Aus 06:00 Uhr Beginn und 06:01 Uhr am Folgetag würde sonst
   eine bestätigte 24-Stunden-Schicht. Die Grenze ist eine Zuordnungsregel,
   keine Aussage darüber, dass 20 Stunden Arbeitszeit zulässig wären — das
   bewertet das Regelwerk.

   Gerechnet wird mit den gespeicherten Minuten (HH:MM, Europe/Berlin), also
   genau mit dem, was Leitung und Person sehen: 06:00 → 02:00 am Folgetag
   sind 20:00 Stunden und werden noch zugeordnet, 02:01 nicht mehr. Die
   Zeitumstellung zählt mit (Nacht 25./26.10.: eine Stunde mehr, 28./29.3.:
   eine weniger).

   Maßgeblich ist der eindeutige Zeitpunkt `startAm` (UTC, ISO), den
   /api/stempeln seit der 20-Stunden-Grenze mitschreibt. Ältere Einträge
   haben nur Tag und Uhrzeit; für sie gilt eine in der Rückstellnacht doppelt
   vorkommende Uhrzeit (02:00–02:59) als die spätere (Winterzeit) — ein
   Beginn in der ersten, sommerzeitlichen Stunde wird dann um eine Stunde zu
   kurz gerechnet. */
export const OFFEN_MAX_MINUTEN = 20 * 60;

/**
 * Der offene Beginn eines Stempeleintrags: erstes Paar ohne Ende, sonst ein begonnenes zweites Paar am geteilten
 * Dienst (W56 D-2, `abschnitt2`) — oder null.
 * @returns {{ start: string, startAm: any, abschnitt: 1|2 } | null}
 */
export function offenerBeginn(e) {
  if (!e || typeof e !== "object" || Array.isArray(e)) return null;
  if (e.start && !e.ende) return { start: e.start, startAm: e.startAm, abschnitt: 1 };
  const a2 = e.abschnitt2 && typeof e.abschnitt2 === "object" && !Array.isArray(e.abschnitt2) ? e.abschnitt2 : null;
  if (e.ende && a2 && a2.start && !a2.ende) return { start: a2.start, startAm: a2.startAm, abschnitt: 2 };
  return null;
}

/**
 * Zeitpunkt (ms) einer Berliner Wanduhrzeit „JJJJ-MM-TT" + „HH:MM" — oder null. Die Abbildung (Frühjahrslücke nach
 * vorn, doppelte Herbststunde die spätere) liegt in betriebszeit.mjs (zeitpunktAusWanduhr, WP-ZEIT).
 */
export function berlinZeitpunkt(datum, uhrzeit) {
  if (!TAG.test(String(datum)) || typeof uhrzeit !== "string" || !UHRZEIT.test(uhrzeit)) return null;
  /* 2026-13-01, 2026-02-30: den Tag gibt es nicht — dieselbe Regel wie zeitpunktAusWanduhr (P2-12, Jahre 2000–2999). */
  if (!kalendertagEcht(datum)) return null;
  return zeitpunktAusWanduhr(datum, Number(uhrzeit.slice(0, 2)) * 60 + Number(uhrzeit.slice(3, 5)), BETRIEBSZONE);
}

/** Die Berliner Uhrzeit (HH:MM, Minuten abgeschnitten) — dieselbe, die /api/stempeln speichert (wanduhr, WP-ZEIT). */
export function uhrzeitBerlin(jetzt = new Date()) {
  return wanduhr(jetzt, BETRIEBSZONE);
}

/** Ein gespeicherter UTC-Zeitpunkt (ISO), auf die Minute abgeschnitten — oder null. */
function zeitpunktAus(iso) {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z$/.test(iso)) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? Math.floor(ms / 60000) * 60000 : null;
}

/**
 * Minuten seit einem offenen Beginn, auf ganze Minuten. Mit `startAm`
 * (eindeutiger Zeitpunkt) gilt dieser; sonst Tag des Vorgangs + Uhrzeit.
 */
export function offenSeitMinuten(datum, start, jetzt = new Date(), startAm = null) {
  const beginn = zeitpunktAus(startAm) ?? berlinZeitpunkt(datum, start);
  const nun = Math.floor(jetzt.getTime() / 60000) * 60000;
  if (beginn === null || !Number.isFinite(nun)) return null;
  return Math.round((nun - beginn) / 60000);
}

/** Darf ein Ende jetzt automatisch diesem offenen Beginn zugeordnet werden? Höchstens 20:00 Stunden. */
export function startZuordenbar(datum, start, jetzt = new Date(), startAm = null) {
  const min = offenSeitMinuten(datum, start, jetzt, startAm);
  return min !== null && min >= 0 && min <= OFFEN_MAX_MINUTEN;
}

/* --- Die Planrechnung ---
   Es gibt genau eine: dienstAm in fachpruefung.mjs (Beschäftigungsverhältnis, Schichtfolge der Einheit, Teilzeit,
   Abweichung, Abwesenheit; WP-38). Hier steht nur die Absicherung der Eingabe (Betrieb, Person, Tag) davor. */
/** Welcher Dienst ist für die Person an diesem Tag geplant? null = keiner. */
export function geplanterDienst(m, p, d) {
  if (!m || !p || !TAG.test(String(d))) return null;
  return dienstAm(m, p, d);
}
export { imDienst };

/**
 * Zweiter Abschnitt einer Ist-Zeit gegen den geplanten Dienst dieses Tages — eine Funktion für das allgemeine Speichern
 * (gestalt.mjs) und die Vorabprüfung der Oberfläche, damit beide dasselbe abweisen.
 * @param {any} m  Betrieb
 * @param {string} personId
 * @param {string} tag
 * @param {any} ist  { start, ende, zweiterAbschnitt }
 * @returns {string|null} der Abweisungsgrund oder null
 */
export function istZweiterAbschnittFehler(m, personId, tag, ist) {
  const person = (Array.isArray(m.personen) ? m.personen : []).find((p) => p && String(p.id) === String(personId));
  const id = person ? geplanterDienst(m, person, tag) : null;
  const da = id ? (m.dienstarten || []).find((x) => x && String(x.id) === String(id)) : null;
  return zweiterAbschnittFehler(ist.start, ist.ende, ist.zweiterAbschnitt, da ? zweiterAbschnittLage(da) : null);
}

/** Läuft die Dienstart über Mitternacht (oder genau 24 Stunden)? */
export function uebernacht(da) {
  if (!da || typeof da.start !== "string" || typeof da.ende !== "string") return false;
  return da.ende === "24:00" || da.ende <= da.start;
}

const minuten = (z) => Number(z.slice(0, 2)) * 60 + Number(z.slice(3, 5));

/**
 * Eine neue Selbstauskunft prüfen. Gibt den bereinigten Eintrag zurück
 * oder { grund }. Geteilter Dienst (GD2): Zu einer abweichenden Zeit gehört `zweiterAbschnitt` — { start, ende } oder null
 * (nicht gearbeitet); der Eintrag trägt dann dasselbe Feld.
 */
export function selbstauskunftPruefen(m, person, datum, wert, heute = heuteBerlin()) {
  /* P2-12 (Variante B): auch ein Tag in richtiger Form, den es nicht gibt (2026-02-30), ist kein gültiges Datum. */
  if (!kalendertagEcht(datum)) return { grund: "Kein gültiges Datum." };
  if (datum >= heute) return { grund: "Zeiten lassen sich erst nach dem Dienst bestätigen." };
  if (datum < tagePlus(heute, -RUECKBLICK_TAGE))
    return { grund: `Zeiten lassen sich höchstens ${RUECKBLICK_TAGE} Tage rückwirkend bestätigen.` };
  const dienstId = geplanterDienst(m, person, datum);
  if (!dienstId) return { grund: "An diesem Tag war kein Dienst geplant." };
  if (!wert || typeof wert !== "object" || Array.isArray(wert)) return { grund: "Ungültige Angabe." };
  if (Object.keys(wert).some((k) => !FELDER.includes(k))) return { grund: "Unbekannte Felder in der Zeitangabe." };
  if (wert.bestaetigt !== true) return { grund: "Eine Selbstauskunft ist eine Bestätigung." };
  const grund = wert.grund ?? "";
  if (typeof grund !== "string" || grund.length > GRUND_MAX) return { grund: "Der Grund ist zu lang oder ungültig." };
  /* Pause (WP-16): ganze Minuten 0–180, kürzer als die Anwesenheit; sonst keine Angabe. */
  const pause = pauseAngabe(wert.pause);
  if (pause === null) return { grund: `Die Pause in Minuten angeben (0 bis ${PAUSE_MAX}).` };
  const mitPause = pause === undefined ? {} : { pause };
  const da = (m.dienstarten || []).find((x) => x && String(x.id) === String(dienstId));
  const anwesend = (s, e) => (minuten(e) - minuten(s) + 1440) % 1440 || 1440;
  const { start = null, ende = null, zweiterAbschnitt: z2 } = wert;
  /* GD2: geteilt ist, was die Rechnung auch bei „wie geplant“ als zweiten Abschnitt zählt (Dienstart, gültiger zweiter). */
  const planZ2 = da ? zweiterAbschnittLage(da) : null;
  if (!planZ2 && z2 !== undefined && z2 !== null) return { grund: "Einen zweiten Abschnitt gibt es nur beim geteilten Dienst." };
  if (start === null && ende === null) {                       // „wie geplant"
    if (planZ2 && z2 !== undefined) return { grund: "„Wie geplant“ gilt für beide Abschnitte — Abweichungen mit den Zeiten beider Abschnitte angeben." };
    /* Gemessen an der wirklichen Dauer des Tages (Zeitumstellung, WP-14b M2) — dieselbe Regel wie die Korrektur. */
    if (pause !== undefined && da && UHRZEIT.test(String(da.start)) && UHRZEIT.test(String(da.ende)) && pauseZuLang(da.start, da.ende, pause, datum, da.zweiterAbschnitt))
      return { grund: "Die Pause muss kürzer sein als der Dienst." };
    return { eintrag: { start: null, ende: null, bestaetigt: true, grund, ...mitPause } };
  }
  if (typeof start !== "string" || typeof ende !== "string" || !UHRZEIT.test(start) || !UHRZEIT.test(ende)
      || start === "24:00")
    return { grund: "Beginn und Ende als Uhrzeit (HH:MM) angeben." };
  /* Beginn = Ende hieße 0 oder 24 Stunden (über Mitternacht gelesen: 24 h). Wie bei Korrektur und Antrag
     (stempelintegritaet.mjs; WP-14b-Review F8) nur an einem Tag mit geplantem
     24-Stunden-Dienst (Dienstart mit Beginn = Ende). */
  if (start === ende && !(da && UHRZEIT.test(String(da.start)) && da.start === da.ende))
    return { grund: BEGINN_GLEICH_ENDE };
  /* Ende vor oder gleich Beginn heißt: über Mitternacht. Das ist nur
     plausibel, wenn der geplante Dienst selbst über Mitternacht läuft. */
  const dauer = anwesend(start, ende);
  if (minuten(ende) <= minuten(start) && !uebernacht(da))
    return { grund: "Das Ende liegt vor dem Beginn, der geplante Dienst läuft aber nicht über Mitternacht." };
  if (dauer > 24 * 60) return { grund: "Unplausible Dauer." };
  if (planZ2) {
    if (z2 === undefined) return { grund: ZWEITER_ABSCHNITT_FEHLT };
    const lageFehler = z2 === null ? null : zweiterAbschnittFehler(start, ende, z2, planZ2);
    if (lageFehler) return { grund: lageFehler };
  }
  if (pause !== undefined && pauseZuLang(start, ende, pause, datum, z2)) return { grund: "Die Pause muss kürzer sein als die Anwesenheit." };
  const mitZ2 = planZ2 ? { zweiterAbschnitt: z2 === null ? null : { start: z2.start, ende: z2.ende } } : {};
  return { eintrag: { start, ende, bestaetigt: true, grund, ...mitPause, ...mitZ2 } };
}

/**
 * `erfassung` im allgemeinen Speichern einer Beschäftigten oder
 * Schichtverantwortung: Es bleibt der gespeicherte Stand. Neue
 * Selbstauskünfte kommen über POST /api/zeit-bestaetigen; was die
 * Oberfläche hier mitschickt, sind Kopien — veraltet, gekürzt oder
 * identisch — und wird übergangen. Zurückgemeldet wird nur, ob dabei
 * Schlüssel fremder Personen geändert werden sollten.
 */
export function erfassungZusammen(m, geschickt, ich) {
  const alt = m.erfassung && typeof m.erfassung === "object" ? m.erfassung : {};
  const neu = geschickt && typeof geschickt === "object" && !Array.isArray(geschickt) ? geschickt : {};
  const fremd = [...new Set([...Object.keys(alt), ...Object.keys(neu)])]
    .filter((k) => JSON.stringify(alt[k]) !== JSON.stringify(neu[k]))
    .filter((k) => String(k).split("|")[0] !== String(ich));
  return { erfassung: alt, fremd };
}

/* --- Wohin gehört ein Stempel? (Geo-Spezifikation B5, B6, B7) ---

   Bis November 2026 bestimmte das Gerät den Tag: /api/stempeln nahm das
   mitgeschickte `datum` und prüfte nur, ob es heute oder — mit Bezug —
   gestern war. Folgen: Ein Gerät mit falscher Uhr oder Zeitzone stempelte
   auf den falschen Tag; ein Nachtdienst, der um 22 Uhr begann, endete nach
   Mitternacht als „Ende ohne Start" auf dem neuen Tag, wenn die Oberfläche
   das heutige Datum schickte; und ein Beginn nach Mitternacht ließ sich
   dem Vortag zuschlagen, weil dort ein Nachtdienst geplant war.

   Jetzt bestimmt der Server den Tag aus seiner eigenen Uhr in der Zeitzone
   des Betriebs (Europe/Berlin; eine Zeitzone je Betrieb gibt es noch nicht):

   - Beginn: das heutige Datum. Ein Beginn nach Mitternacht gehört zum neuen
     Tag — die Leitung kann die Zuordnung korrigieren (B7). Läuft noch ein
     offener Beginn von gestern innerhalb der 20-Stunden-Grenze (Nachtdienst),
     ist ein neuer Beginn ein doppelter Start: 409 (B5). Ausnahme (W30): Meldet der
     Aufrufer über `zweiterAbschnittOffen` einen aktiven geteilten Dienst für
     gestern (G10: Modulabfrage bleibt außerhalb dieser Datei), dessen zweiter
     Abschnitt erst nach Mitternacht beginnt (`z2.von >= 1440`), liegt für gestern
     ein klares, geschlossenes erstes Paar ohne `abschnitt2` / `endeDatum` vor,
     gibt es heute noch keinen Eintrag (und keinen vorrangigen geplanten Dienst)
     und liegt `jetzt` noch bis `z2.ende` + NACHT_TOLERANZ_MS, gehört ein `start`
     zum Vortag als zweites Paar (`paar2: true`).
   - Ende, in dieser Reihenfolge:
       1. Es gibt einen Eintrag von heute → dorthin.
       2. Offener Beginn von gestern, höchstens 20 Stunden alt → dorthin
          (Nachtdienst), mit `endeDatum` = heute.
       3. Offener Beginn von gestern, älter (vergessenes Ausstempeln, B6.3)
          → nie still anhängen: eigenes Ende ohne Start auf heute
          (START_FEHLT), der alte Vorgang wird als KONFLIKT markiert und
          bleibt für die Korrektur offen — unabhängig vom Gerätedatum.
       4. Kein offener Vorgang, aber gestern war ein Dienst über Mitternacht
          geplant, für gestern gibt es noch keinen Stempeleintrag, und jetzt
          ist es vor dem geplanten Dienstende + NACHT_TOLERANZ_MS → gestern,
          als START_FEHLT. Wer das Einstempeln am Abend vergessen hat, landet
          so beim richtigen Dienst und nicht als loses Ende am Folgetag.
       5. Sonst heute, START_FEHLT.
   - Die Zeitumstellung zählt richtig, weil Datum und Abstand aus dem
     eindeutigen Zeitpunkt gerechnet werden (heuteBerlin, startAm,
     berlinZeitpunkt).

   Das `datum` des Geräts wird angenommen und ignoriert (B7). Weicht es ab —
   außerhalb von zwei Minuten um Mitternacht und nicht der Tag, den der
   Server gewählt hat —, oder ist es kein Datum, trägt der Eintrag die
   Markierung GERAETEDATUM_ABWEICHEND für die Leitung. Nie eine Absage
   deswegen: Eine Stempelung darf nicht an einer falsch gestellten Uhr
   verloren gehen.
   --------------------------------------------------------------------------- */

/** Toleranz um Mitternacht für das mitgeschickte Gerätedatum (B7: zwei Minuten). */
export const GERAETE_TOLERANZ_MS = 2 * 60 * 1000;
/** Ein Ende ohne Beginn gehört noch bis so lange nach dem geplanten Ende des Nachtdiensts zu gestern. */
export const NACHT_TOLERANZ_MS = 4 * 60 * 60 * 1000;

/** Kennzeichen eines ersten Paars, nach dem kein zweites beginnt (vgl. modul-stempelabschnitt.mjs, ohne Importzyklus). */
const ERSTES_PAAR_UNKLAR = ["START_FEHLT", "START_VERALTET", "KONFLIKT", "DAUER_NULL"];
const IST_VORHANDEN = "ist_vorhanden";
const UHRZEIT_STUNDE = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Gehört ein `start` auf `heute` zum zweiten Abschnitt eines geplanten geteilten Dienstes von `gestern`,
 * dessen zweiter Abschnitt erst nach Mitternacht beginnt (`z2.von >= 1440`)?
 */
function abschnitt2NachMitternacht(m, person, heute, gestern, eGestern, jetzt, zweiterAbschnittOffen) {
  if (!zweiterAbschnittOffen) return false;
  if (!eGestern || typeof eGestern !== "object" || Array.isArray(eGestern)) return false;
  if (!eGestern.start || !eGestern.ende || eGestern.abschnitt2 || eGestern.endeDatum) return false;
  const mk = Array.isArray(eGestern.markierungen) ? eGestern.markierungen : [];
  if (ERSTES_PAAR_UNKLAR.some((x) => mk.includes(x) && !(x === "KONFLIKT" && eGestern.konfliktGrund === IST_VORHANDEN))) return false;
  const dienstGestern = geplanterDienst(m, person, gestern);
  const daGestern = dienstGestern ? (m.dienstarten || []).find((x) => x && String(x.id) === String(dienstGestern)) : null;
  const g = daGestern ? geteilteAbschnitte(daGestern) : null;
  if (!g || !("abschnitte" in g)) return false;
  const [a1, z2] = g.abschnitte;
  if (z2.von < 1440) return false;
  if (UHRZEIT_STUNDE.test(String(eGestern.start)) && UHRZEIT_STUNDE.test(String(eGestern.ende))) {
    const s1 = minuten(eGestern.start);
    let e1 = minuten(eGestern.ende);
    if (e1 <= s1) e1 += 1440;
    if (s1 <= a1.bis && e1 >= z2.von) return false;
  }
  const z2EndeMs = berlinZeitpunkt(heute, daGestern.zweiterAbschnitt.ende);
  const jetztMs = jetzt.getTime();
  if (z2EndeMs === null || jetztMs > z2EndeMs + NACHT_TOLERANZ_MS) return false;
  /* Hat heute ein eigener geplanter Dienst Vorrang (früherer Beginn als z2, oder nach z2.ende näher an / ab heutigem Beginn)? */
  const dienstHeute = geplanterDienst(m, person, heute);
  const daHeute = dienstHeute ? (m.dienstarten || []).find((x) => x && String(x.id) === String(dienstHeute)) : null;
  if (daHeute && typeof daHeute.start === "string" && UHRZEIT_STUNDE.test(daHeute.start)) {
    const heuteStartMin = minuten(daHeute.start);
    if (heuteStartMin < z2.von - 1440) return false;
    const heuteStartMs = berlinZeitpunkt(heute, daHeute.start);
    if (heuteStartMs !== null && jetztMs > z2EndeMs && (jetztMs - z2EndeMs) >= (heuteStartMs - jetztMs)) return false;
  }
  return true;
}

/**
 * Bestimmt den Tag eines Stempels und die Markierungen, die sich daraus ergeben.
 * @param {object} m  der Betrieb
 * @param {object} person
 * @param {"start"|"ende"} art
 * @param {Date} jetzt  Serverzeit
 * @param {any} geraeteDatum  das mitgeschickte `datum` — wird ignoriert, nur verglichen
 * @param {{ zweiterAbschnittOffen?: boolean }} [opt]  vom Aufrufer gemeldete Freigabe für gestern (G10)
 * @returns {{ datum: string, markierungen: string[], konfliktAm: string|null, paar2?: true }
 *   | { status: 409, code: string, grund: string, datum: string }}
 */
export function stempelZiel(m, person, art, jetzt = new Date(), geraeteDatum = null, { zweiterAbschnittOffen = false } = {}) {
  const heute = heuteBerlin(jetzt);
  const gestern = tagePlus(heute, -1);
  const tab = (m && m.einstempeln) || {};
  const eintrag = (d) => tab[`${person.id}|${d}`] || null;
  /* Offen ist auch ein begonnenes zweites Paar am geteilten Dienst (W56 D-2, abschnitt2) — sein Ende nach
     Mitternacht gehört wie beim Nachtdienst zum Vortag. */
  const vonGestern = offenerBeginn(eintrag(gestern));
  const gesternZuordenbar = !!vonGestern && startZuordenbar(gestern, vonGestern.start, jetzt, vonGestern.startAm);

  const markierungen = [];
  let konfliktAm = null;
  let paar2 = false;
  let datum;
  if (art === "start") {
    if (!eintrag(heute) && gesternZuordenbar) {
      return { status: 409, code: "STEMPEL_SCHON_EINGESTEMPELT", datum: gestern,
        grund: `Du bist seit gestern ${vonGestern.start} Uhr eingestempelt — bitte zuerst ausstempeln.` };
    }
    if (!eintrag(heute) && abschnitt2NachMitternacht(m, person, heute, gestern, eintrag(gestern), jetzt, zweiterAbschnittOffen)) {
      datum = gestern;
      paar2 = true;
    } else {
      datum = heute;
    }
  } else if (eintrag(heute)) {
    datum = heute;
  } else if (gesternZuordenbar) {
    datum = gestern;
  } else if (vonGestern) {
    datum = heute;                                   // B6.3: nicht anhängen
    konfliktAm = gestern;
  } else if (!eintrag(gestern) && nachtdienstOffen(m, person, heute, jetzt)) {
    datum = gestern;                                 // F1: vergessenes Einstempeln am Abend
  } else {
    datum = heute;
  }

  if (geraeteDatum !== null && geraeteDatum !== undefined && geraeteDatum !== "") {
    const g = String(geraeteDatum);
    const heuteRund = new Set([heute, heuteBerlin(new Date(jetzt.getTime() - GERAETE_TOLERANZ_MS)),
      heuteBerlin(new Date(jetzt.getTime() + GERAETE_TOLERANZ_MS))]);
    if (!TAG.test(g) || (!heuteRund.has(g) && g !== datum)) markierungen.push("GERAETEDATUM_ABWEICHEND");
  }
  return paar2 ? { datum, markierungen, konfliktAm, paar2: true } : { datum, markierungen, konfliktAm };
}

/**
 * War gestern ein Dienst über Mitternacht geplant, für gestern noch kein
 * Stempeleintrag da, und ist sein Ende (+ NACHT_TOLERANZ_MS) noch nicht
 * vorbei? Dieselbe Regel nutzt die Oberfläche (src/stempelvorgang.js), um
 * „Dienstende stempeln" anzubieten (WP-17, F1/W3).
 */
export function nachtdienstOffen(m, person, heute, jetzt = new Date()) {
  const gestern = tagePlus(heute, -1);
  if (m && m.einstempeln && m.einstempeln[`${person.id}|${gestern}`]) return false;
  const dienstId = geplanterDienst(m, person, gestern);
  const da = dienstId ? (m.dienstarten || []).find((x) => x && String(x.id) === String(dienstId)) : null;
  if (!uebernacht(da)) return false;
  const ende = berlinZeitpunkt(heute, da.ende === "24:00" ? "00:00" : da.ende);
  return ende !== null && jetzt.getTime() <= ende + NACHT_TOLERANZ_MS;
}

/* --- Ein langer Dienst wird nicht automatisch bestätigt ---

   Ergibt ein Ende eine Dauer über der Grenze, entsteht keine bestätigte
   Ist-Zeit, sondern eine zur Prüfung (bestaetigt: false, Markierung
   LANGER_DIENST); die Leitung bestätigt sie in den Stempelbefunden.

   Die Grenze ist die geplante Dauer des Dienstes plus LANGER_DIENST_PUFFER
   (zwei Stunden für Übergaben und Verspätungen) — gemessen über die ganze
   Spanne von Beginn bis Ende, also auch für Bereitschaftsdienst und
   Rufbereitschaft (RB 17–07: 14 Stunden). Ohne geplanten Dienst gilt
   LANGER_DIENST_MINUTEN: die Höchstarbeitszeit nach § 3 ArbZG (zehn Stunden)
   plus zwei Stunden.

   Bis zur Review-Auflage W1 galt pauschal zwölf Stunden — reguläre
   Zwölfstundendienste (T12 06–18, N12 18–06) und Rufbereitschaften wurden
   dann zur Prüfung gestellt, und 05:55–18:10 ging mit der Planzeit 12,0
   statt 12,25 Stunden ins Konto, ohne Hinweis. */
export const LANGER_DIENST_MINUTEN = 12 * 60;
export const LANGER_DIENST_PUFFER = 2 * 60;

/** Ab wie vielen Minuten ist ein gestempelter Dienst an diesem Tag „lang"? */
export function langerDienstGrenze(m, person, datum) {
  const dienstId = geplanterDienst(m, person, datum);
  const da = dienstId ? (m.dienstarten || []).find((x) => x && String(x.id) === String(dienstId)) : null;
  if (!da || typeof da.start !== "string" || typeof da.ende !== "string"
      || !UHRZEIT.test(da.start) || !UHRZEIT.test(da.ende)) return LANGER_DIENST_MINUTEN;
  const beginn = minuten(da.start);
  const ende = da.ende === "24:00" ? 1440 : minuten(da.ende);
  let dauer = ende - beginn;
  if (dauer <= 0) dauer += 1440;
  return dauer + LANGER_DIENST_PUFFER;
}

/* --- Offline-Stempel (WP-07): Ereigniskennung, Erfassungszeit, Prüfung ---

   Ein Gerät ohne Netz legt jedes Stempeln als Ereignis in eine Warteschlange
   (src/stempelpuffer.js): eine zufällige Kennung (clientEventId, UUID v4),
   die Uhrzeit des Geräts beim Drücken (erfasstAm) und beim Absenden
   (gesendetAm). Es bleibt dort, bis der Server es quittiert hat — auch über
   einen Neustart hinweg. Der Server macht daraus genau einen Stempel:

   - Kennung: Ein Ereignis mit einer Kennung, die schon an einem Stempel
     derselben Person steht, ergibt keinen zweiten Stempel, sondern die
     Antwort des ersten (daten.mjs, unter der Raumsperre, also auch bei
     gleichzeitigen Wiederholungen aus zwei Reitern oder Geräten). Die
     Kennung steht im Stempel selbst (ereignisStart/ereignisEnde) und wird
     mit ihm in einem Schreibvorgang gespeichert — es gibt keinen Zustand,
     in dem der Stempel geschrieben, die Kennung aber verloren ist. Gesucht
     wird unter den Stempeln der Person aus den letzten
     IDEMPOTENZ_TAGE Tagen (und um den Tag des Ereignisses).

   - Zeit: Kommt ein Ereignis gleich an (nicht offline, höchstens
     ONLINE_FENSTER_MS nach dem Drücken), gilt wie bisher die Uhr des Servers.
     Sonst gilt die Erfassungszeit des Ereignisses — gestempelt hat der
     Mensch, als er gedrückt hat, nicht als das Netz zurückkam. Sie wird nie
     still übernommen:
       • Der Abstand der Geräteuhr zur Serveruhr ergibt sich aus gesendetAm
         und dem Eingang. Weicht er um mehr als UHR_TOLERANZ_MS ab, wird die
         Erfassungszeit um ihn berichtigt und der Stempel als
         GERAETEZEIT_ABWEICHEND markiert (die Berichtigung setzt voraus, dass
         die Uhr zwischen Drücken und Senden nicht verstellt wurde — darum
         zur Prüfung).
       • Fehlt gesendetAm oder ist erfasstAm kein Zeitpunkt: markiert; ohne
         lesbare Erfassungszeit gilt der Eingang.
       • Nie in der Zukunft: Liegt die (berichtigte) Erfassungszeit nach dem
         Eingang, gilt der Eingang; ab UHR_TOLERANZ_MS darüber markiert.
       • Älter als OFFLINE_MAX_ALTER_MS: gespeichert, als OFFLINE_ALT markiert
         — zur Prüfung durch die Leitung, nie abgelehnt. Datenverlust ist
         schlimmer als ein Prüffall.
     Ergibt ein solches Ende eine Ist-Zeit, ist sie unbestätigt
     (OFFLINE_PRUEFEN, src/istdaten.js zurPruefung) — die Leitung bestätigt
     oder korrigiert sie über den Korrekturweg (WP-06).
   - Tag und Zuordnung bestimmt weiter stempelZiel — mit der Erfassungszeit
     als „jetzt", also so, als wäre das Ereignis rechtzeitig angekommen. */
export const IDEMPOTENZ_TAGE = 14;
export const ONLINE_FENSTER_MS = 60 * 1000;
export const UHR_TOLERANZ_MS = 5 * 60 * 1000;
export const OFFLINE_MAX_ALTER_MS = 48 * 60 * 60 * 1000;
export const EREIGNIS_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
/** Markierungen, die eine Ist-Zeit aus einem Offline-Stempel zur Prüfung stellen. */
export const OFFLINE_PRUEF_MARKIERUNGEN = Object.freeze(["GERAETEZEIT_ABWEICHEND", "OFFLINE_ALT",
  /* ZEIT-D: nur mit CENTRIC_ZEIT_PLAUSIBILITAET und Zeitmodell 2 gesetzt (Marke PLAUS_MARKE des Plausibilitätsmoduls); sonst nie vorhanden. */
  "GERAETEZEIT_PRUEFEN"]);

/* Review-Auflage A1: Die Erfassungszeit eines Offline-Ereignisses ist eine
   Angabe des Geräts. Flugmodus und eine zurückgestellte Geräteuhr genügen,
   um sie zu fälschen — ohne manipuliertes Programm, und unsichtbar für die
   Versatzprüfung, wenn die Uhr vor dem Senden wieder richtig steht. Liegt
   die maßgebliche Zeit eines Beginns oder Endes deshalb OFFLINE_SOFORT_MS
   oder mehr vor (oder nach) dem Eingang, ist die Ist-Zeit nicht automatisch
   bestätigt (OFFLINE_PRUEFEN) — die Leitung bestätigt sie über den
   Korrekturweg (WP-06). Lockern lässt sich das nur über den
   Betriebsschalter einstellungen.offlineStempelVertrauen (org.edit, Wann und
   Wer setzt der Server; Vorgabe streng). */
export const OFFLINE_SOFORT_MS = 15 * 60 * 1000;
/** Kam ein Offline-Ereignis erst OFFLINE_SOFORT_MS oder später nach seiner maßgeblichen Zeit an? */
export function offlineVerspaetet(info) {
  if (!info || typeof info !== "object" || info.offline !== true) return false;
  const ein = Date.parse(info.eingangAm), zeit = Date.parse(info.zeitAm);
  if (!Number.isFinite(ein) || !Number.isFinite(zeit)) return true;
  return Math.abs(ein - zeit) >= OFFLINE_SOFORT_MS;
}
/** Ist der Betriebsschalter „Offline-Stempeln vertrauen" an? Vorgabe: aus. */
export const offlineVertrauen = (m) => !!(m && m.einstellungen && m.einstellungen.offlineStempelVertrauen === true);

const ISO_ZEIT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const zeitLesen = (x) => {
  if (typeof x !== "string" || !ISO_ZEIT.test(x)) return null;
  const ms = Date.parse(x);
  return Number.isFinite(ms) ? ms : null;
};

/**
 * Prüft die Ereignisangaben eines Stempelns und bestimmt den maßgeblichen Zeitpunkt.
 * @param {any} rumpf  { clientEventId?, erfasstAm?, gesendetAm?, offline? }
 * @param {Date} eingang  Serverzeit beim Eintreffen
 * @returns {{ fehler: string } | { id: string|null, zeitpunkt: Date, offline: boolean,
 *   markierungen: string[], info: object|null, quelle: string }}
 *   `quelle` (ZEIT-B Schritt 4, Plan § 2.1): woher der maßgebliche Zeitpunkt stammt — eingang | eingang_ersatz |
 *   geraet_ungeprueft | geraet_berichtigt | geraet. Zusatzfeld außerhalb von `info`; `info` bleibt unverändert.
 */
export function stempelEreignis(rumpf, eingang = new Date()) {
  const r = rumpf && typeof rumpf === "object" ? rumpf : {};
  let id = null;
  if (r.clientEventId !== undefined && r.clientEventId !== null) {
    if (typeof r.clientEventId !== "string" || !EREIGNIS_ID.test(r.clientEventId.toLowerCase()))
      return { fehler: "Die Kennung des Stempelereignisses ist ungültig." };
    id = r.clientEventId.toLowerCase();
  }
  const ein = eingang.getTime();
  const erfasst = zeitLesen(r.erfasstAm);
  const gesendet = zeitLesen(r.gesendetAm);
  const verzug = erfasst !== null && gesendet !== null ? gesendet - erfasst : null;
  const offline = r.offline === true || (verzug !== null && verzug > ONLINE_FENSTER_MS);
  if (!offline) return { id, zeitpunkt: eingang, offline: false, markierungen: [], info: null, quelle: "eingang" };

  const markierungen = ["OFFLINE_ERFASST"];
  const abweichend = () => { if (!markierungen.includes("GERAETEZEIT_ABWEICHEND")) markierungen.push("GERAETEZEIT_ABWEICHEND"); };
  const versatz = gesendet !== null ? ein - gesendet : null;
  let zeit, quelle;
  if (erfasst === null) { abweichend(); zeit = ein; quelle = "eingang_ersatz"; }
  else if (versatz === null) { abweichend(); zeit = erfasst; quelle = "geraet_ungeprueft"; }
  else if (Math.abs(versatz) > UHR_TOLERANZ_MS) { abweichend(); zeit = erfasst + versatz; quelle = "geraet_berichtigt"; }
  else { zeit = erfasst; quelle = "geraet"; }
  /* Nie in der Zukunft (Nachprüfung): Was nach dem Eingang liegt, gilt als
     Eingang — ohne Toleranz. Markiert wird erst ab UHR_TOLERANZ_MS; darunter
     ist es ehrlicher Uhrversatz. */
  if (zeit > ein) { if (zeit > ein + UHR_TOLERANZ_MS) abweichend(); zeit = ein; quelle = "eingang_ersatz"; }
  if (ein - zeit > OFFLINE_MAX_ALTER_MS) markierungen.push("OFFLINE_ALT");
  /* Nur geprüfte Zeitpunkte werden gespeichert, nie die Rohangabe (Review L4). */
  const info = { offline: true,
    geraetAm: erfasst !== null ? r.erfasstAm : null,
    gesendetAm: gesendet !== null ? r.gesendetAm : null,
    eingangAm: eingang.toISOString(), versatzMs: versatz,
    zeitAm: new Date(zeit).toISOString() };
  return { id, zeitpunkt: new Date(zeit), offline: true, markierungen, info, quelle };
}

/** So viele Tage werden höchstens einzeln nachgeschlagen; ein weiteres Fenster geht über alle Schlüssel. */
const NACHSCHLAGEN_MAX_TAGE = 400;

/** Die Stempel einer Person von `ab` bis `bis` (beide JJJJ-MM-TT) als [Schlüssel, Tag], in der Folge der Tage. */
export function stempelSchluessel(einstempeln, personId, ab, bis) {
  const praefix = `${personId}|`;
  const tage = Math.round((Date.parse(`${bis}T00:00:00Z`) - Date.parse(`${ab}T00:00:00Z`)) / 86400000);
  if (!(tage >= 0 && tage <= NACHSCHLAGEN_MAX_TAGE))
    return Object.keys(einstempeln).filter((k) => k.startsWith(praefix) && k.slice(praefix.length) >= ab && k.slice(praefix.length) <= bis)
      .map((k) => [k, k.slice(praefix.length)]);
  const aus = [];
  for (let i = 0, t = ab; i <= tage; i++, t = tagePlus(t, 1))
    if (Object.prototype.hasOwnProperty.call(einstempeln, praefix + t)) aus.push([praefix + t, t]);
  return aus;
}

/**
 * Steht ein Ereignis mit dieser Kennung schon an einem Stempel der Person?
 * @returns {{ schluessel: string, datum: string, art: "start"|"ende", eintrag: object, gesamt?: object, abschnitt?: number } | null}
 */
export function ereignisFinden(m, personId, id, heute, ereignisTag = heute) {
  if (!id || !m || !m.einstempeln) return null;
  const ab = tagePlus([tagePlus(heute, -IDEMPOTENZ_TAGE), ereignisTag].sort()[0], -2);
  /* Die Tage des Fensters nachschlagen statt alle Stempel des Betriebs durchzugehen (bei langer Historie
     Hunderttausende, je Stempel). Ein Stempel trägt nie einen Tag nach dem Eingang (stempelZiel: heute oder gestern des
     Stempelzeitpunkts, der nie in der Zukunft liegt); zwei Tage Spielraum. */
  for (const [k, datum] of stempelSchluessel(m.einstempeln, personId, ab, tagePlus([heute, ereignisTag].sort()[1], 2))) {
    const e = m.einstempeln[k];
    if (!e || typeof e !== "object") continue;
    if (e.ereignisStart === id) return { schluessel: k, datum, art: "start", eintrag: e };
    if (e.ereignisEnde === id) return { schluessel: k, datum, art: "ende", eintrag: e };
    /* Zweites Stempelpaar am geteilten Dienst (W56 D-2): `eintrag` ist das Paar, `gesamt` der Eintrag des Tages. */
    const a2 = e.abschnitt2 && typeof e.abschnitt2 === "object" ? e.abschnitt2 : null;
    if (a2 && a2.ereignisStart === id) return { schluessel: k, datum, art: "start", eintrag: a2, gesamt: e, abschnitt: 2 };
    if (a2 && a2.ereignisEnde === id) return { schluessel: k, datum, art: "ende", eintrag: a2, gesamt: e, abschnitt: 2 };
  }
  return null;
}
