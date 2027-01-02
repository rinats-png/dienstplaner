/* ==========================================================================
   SELBSTAUSKUNFT ALS ANTRAG MIT FREIGABE (WP-15)

   „Zeiten bestätigen" (POST /api/zeit-bestaetigen) war bis WP-15 sofort Ist:
   Die Person bestätigte „wie geplant" oder „abweichend", und die Zeit zählte
   im Stundenkonto, in den Zuschlägen und in der Lohnausgabe — ohne dass ein
   zweiter Mensch sie je sah. Jetzt gilt (Akzeptanz WP-15: „Selbstauskunft wird
   Antrag; Abweichung markiert; erst nach Freigabe Ist"):

     1. Die Person stellt die Selbstauskunft. Sie wird ein ANTRAG, kein Ist:
        erfassung[Person|Tag] = { start: null, ende: null, bestaetigt: false,
        selbstauskunft: { status: "offen", vorschlag, abweichung, … } }.
        Mit bestaetigt:false zählt der Tag weiter wie vorher (Planzeit, nie die
        Behauptung) — „nicht erfasst", nicht „so gearbeitet".
     2. Die Abweichung vom Plan wird vom SERVER berechnet und am Antrag
        markiert (Beginn, Ende, Dauer, Pause), auch bei „wie geplant"
        (abweichend: false). Der Client liefert sie nicht.
     3. Stempelabgleich: Gibt es für den Tag einen Stempel — oder läuft vom
        Vortag ein offener Beginn in den Tag —, nimmt der Server keine
        Selbstauskunft an (409): Der Stempel ist das Original, eine Abweichung
        davon geht als Korrekturantrag am Stempel (WP-14). Bei der Freigabe
        wird derselbe Abgleich noch einmal gemacht; ist inzwischen ein Stempel
        da, ist die Freigabe verweigert (409) und der Antrag nur noch
        abzulehnen oder zurückzuziehen.
     4. Freigabe: nur Leitung und Planung (staff.edit), nie die antragstellende
        Person selbst (Vier-Augen; fail-closed), mit demselben Plan- und
        Pausencheck wie beim Stellen. Erst dann wird die Zeit Ist
        (bestaetigt: true) — mit Regelhinweisen (§ 3, § 4, § 5 ArbZG, MuSchG,
        JArbSchG), die nur Hinweise sind.
     Geteilter Dienst (GD2): Eine abweichende Angabe nennt beide Abschnitte — `vorschlag.zweiterAbschnitt` { start, ende }
     oder null (nicht gearbeitet) —, und die Abweichung zählt beide. Gespeicherte Anträge ohne dieses Feld werden nicht
     umgeschrieben; ein offener abweichender lässt sich nicht mehr freigeben (nur ablehnen oder zurückziehen).
     5. Ablehnen (Begründung Pflicht) und Zurückziehen (nur die Person) lassen
        den Tag ohne Ist; die Entscheidung bleibt am Eintrag sichtbar, ein neuer
        Antrag ist möglich (der alte wandert in `verlauf`).

   Ablage und Datenschutz (E1/H8+): Der Antrag liegt in `erfassung` selbst und
   erbt damit alle Regeln der Ist-Zeiten — Beschäftigte sehen nur die eigenen,
   der Betriebsrat keine, die Schichtverantwortung für andere nur Beginn, Ende,
   bestätigt, Pause (Positivkatalog in sicht.mjs: der Teilbaum `selbstauskunft`
   mit Grund und Entscheidung wird für Dritte nie ausgeliefert), dieselbe
   Monatsscherbe und Aufbewahrung. Beschäftigte können ihn über das allgemeine
   Speichern weder anlegen noch ändern (erfassungZusammen übergeht Kopien).
   ========================================================================== */

import { selbstauskunftPruefen, geplanterDienst, heuteBerlin, tagePlus, ZWEITER_ABSCHNITT_FEHLT } from "./zeiterfassung.mjs";
import { zweiterAbschnittLage } from "./schutzpruefung.mjs";
import { PRUEFSTAND } from "./pruefstand.mjs";
import { regelHinweise } from "./zeitregeln.mjs";
import { kalendertagEcht, UNGUELTIGER_KALENDERTAG } from "./betriebszeit.mjs";
import { schreibwegPruefen, ZEITMODELL_UNBEKANNT_CODE, ZEITMODELL_UNBEKANNT_TEXT } from "./zeitmodell.mjs";

export const SELBSTAUSKUNFT_STATUS = ["offen", "genehmigt", "abgelehnt", "zurueckgezogen"];
export const SA_GRUND_MIN = 10;
export const SA_GRUND_MAX = 500;
/** Wie viele frühere, entschiedene Anträge eines Tages am Eintrag bleiben. */
export const SA_VERLAUF_MAX = 5;

const TAG = /^\d{4}-\d{2}-\d{2}$/;
const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const min = (z) => Number(z.slice(0, 2)) * 60 + Number(z.slice(3, 5));
/** Differenz zweier Uhrzeiten in Minuten, auf (−12 h, +12 h] gefaltet (Dienste über Mitternacht). */
const diff = (a, b) => { let d = min(a) - min(b); while (d > 720) d -= 1440; while (d <= -720) d += 1440; return d; };
const wer = (w) => ({ personId: w && w.personId !== undefined ? w.personId : null, name: (w && w.name) || null, rolle: (w && w.rolle) || null });

/** Der Berliner Tag eines ISO-Zeitpunkts. */
const berlinTag = (iso) => heuteBerlin(new Date(iso));

/**
 * Stempelabgleich (WP-15): Gibt es zu diesem Tag schon ein Original?
 * @returns {{ok: true} | {ok: false, art: "STEMPEL_VORHANDEN"|"VORTAG_OFFEN"|"VORTAG_REICHT_HINEIN"|"ZEITMODELL_UNBEKANNT", grund: string}}
 */
export function stempelAbgleich(m, personId, datum) {
  const st = m && objekt(m.einstempeln) ? m.einstempeln : {};
  if (objekt(st[`${personId}|${datum}`]))
    return { ok: false, art: "STEMPEL_VORHANDEN", grund: "Für diesen Tag gibt es einen Stempel. Eine Abweichung davon beantragst du als Korrektur am Stempel." };
  const vor = st[`${personId}|${tagePlus(datum, -1)}`];
  /* ZEIT-B Schritt 3 (fail-closed): der Vortag wird gelesen (offen / reicht hinein); trägt er ein unbekanntes Zeitmodell,
     lässt sich nicht sagen, ob er in diesen Tag hineinreicht. */
  if (objekt(vor) && !schreibwegPruefen(vor, tagePlus(datum, -1)).ok)
    return { ok: false, art: ZEITMODELL_UNBEKANNT_CODE, grund: ZEITMODELL_UNBEKANNT_TEXT };
  if (objekt(vor) && vor.start && !vor.ende)
    return { ok: false, art: "VORTAG_OFFEN", grund: "Vom Vortag läuft noch ein offener Stempel in diesen Tag. Bitte zuerst den Vortag klären." };
  /* Ein abgeschlossener Nachtdienst vom Vortag, der in diesen Tag hineinreicht (Ende am Folgetag; Review 10). */
  if (objekt(vor) && vor.ende && vor.endeDatum === datum)
    return { ok: false, art: "VORTAG_REICHT_HINEIN", grund: "Ein Nachtdienst vom Vortag reicht in diesen Tag hinein (gestempelt bis in den Tag). Dafür gibt es schon einen Stempel." };
  return { ok: true };
}

/**
 * Die Abweichung der Angabe vom geplanten Dienst — vom Server gerechnet.
 * @returns {{abweichend: boolean, marken: string[], beginnMin: number, endeMin: number, dauerMin: number,
 *   pauseMin: (number|null), plan: {dienst: string, start: string, ende: string, pause: number,
 *   zweiterAbschnitt?: {start: string, ende: string}}} | null}  null: kein Plan; zweiterAbschnitt nur am geteilten Dienst
 */
export function abweichungVomPlan(m, person, datum, eintrag) {
  const id = geplanterDienst(m, person, datum);
  const da = id ? (m.dienstarten || []).find((x) => x && String(x.id) === String(id)) : null;
  if (!da) return null;
  const planPause = Number.isFinite(Number(da.pause)) ? Number(da.pause) : 0;
  const start = eintrag.start || da.start, ende = eintrag.ende || da.ende;
  const anw = (s, e) => ((min(e) - min(s) + 1440) % 1440) || 1440;
  const beginnMin = diff(start, da.start), endeMin = diff(ende, da.ende);
  /* GD2: Am geteilten Dienst zählt die Dauer beide Abschnitte; „wie geplant“ (ohne zweiterAbschnitt) übernimmt auch den zweiten. */
  const dz = zweiterAbschnittLage(da) ? da.zweiterAbschnitt : null;
  const iz = dz && (eintrag.zweiterAbschnitt !== undefined ? eintrag.zweiterAbschnitt : dz);
  const dauerMin = anw(start, ende) - anw(da.start, da.ende) + (dz ? (iz ? anw(iz.start, iz.ende) : 0) - anw(dz.start, dz.ende) : 0);
  const pauseMin = eintrag.pause === undefined ? null : Number(eintrag.pause) - planPause;
  const marken = [];
  if (beginnMin !== 0) marken.push("BEGINN");
  if (endeMin !== 0) marken.push("ENDE");
  if (dz && (!iz || iz.start !== dz.start || iz.ende !== dz.ende)) marken.push("ABSCHNITT2");
  if (dauerMin !== 0) marken.push("DAUER");
  if (pauseMin !== null && pauseMin !== 0) marken.push("PAUSE");
  return { abweichend: marken.length > 0, marken, beginnMin, endeMin, dauerMin, pauseMin,
    plan: { dienst: String(da.kurz || da.name || da.id), start: da.start, ende: da.ende, pause: planPause,
      ...(dz ? { zweiterAbschnitt: { start: dz.start, ende: dz.ende } } : {}) } };
}

/**
 * Eine Selbstauskunft als Antrag stellen.
 * @param {any} m  gespeicherter Betrieb
 * @param {any} person  die Person (aus m.personen)
 * @param {{personId: (string|number), name?: (string|null), rolle?: (string|null)}} von
 * @param {string} datum
 * @param {any} wert  { start, ende, grund, pause, zweiterAbschnitt } wie bei selbstauskunftPruefen (ohne bestaetigt)
 * @param {Date} jetzt
 * @param {string} id  Kennung des Antrags
 * @param {string} [heute]
 * @param {{selbstKlaerung?: boolean, klaerungBis?: string}} [opt]  W193 (F12 C, nur mit Schalter vom Server gesetzt): keine andere
 *   Person darf die Selbstauskunft entscheiden — Klärungsfall mit Frist (wie ein Korrekturantrag in eigener Sache)
 * @returns {{status: number, grund: string, art?: string} | {mandant: object, eintrag: object, antrag: object}}
 */
export function selbstauskunftStellen(m, person, von, datum, wert, jetzt, id, heute = heuteBerlin(jetzt), opt = {}) {
  const u = selbstauskunftPruefen(m, person, String(datum), { ...(objekt(wert) ? wert : {}), bestaetigt: true }, heute);
  if (u.grund) return { status: 422, grund: u.grund };
  const k = `${person.id}|${datum}`;
  const alt = objekt(m.erfassung) ? m.erfassung[k] : undefined;
  let verlauf = [];
  if (alt !== undefined && alt !== null) {
    const sa = objekt(alt) ? alt.selbstauskunft : null;
    if (objekt(sa) && sa.status === "offen")
      return { status: 409, grund: "Für diesen Tag liegt schon ein offener Antrag vor.", art: "OFFEN" };
    if (!(objekt(sa) && (sa.status === "abgelehnt" || sa.status === "zurueckgezogen")))
      return { status: 409, grund: "Für diesen Tag ist schon eine Zeit erfasst. Korrekturen nimmt die Leitung vor." };
    const { verlauf: frueher = [], ...ohne } = sa;
    verlauf = [...(Array.isArray(frueher) ? frueher : []), ohne].slice(-SA_VERLAUF_MAX);
  }
  const abgleich = stempelAbgleich(m, person.id, String(datum));
  if (abgleich.ok === false) return { status: 409, grund: abgleich.grund, art: abgleich.art };
  const e = u.eintrag;
  const vorschlag = { start: e.start, ende: e.ende, ...(e.pause !== undefined ? { pause: e.pause } : {}),
    ...(e.zweiterAbschnitt !== undefined ? { zweiterAbschnitt: e.zweiterAbschnitt } : {}) };
  const antrag = {
    id, status: "offen", gestellt: jetzt.toISOString(), von: wer(von),
    wieGeplant: e.start === null && e.ende === null,
    vorschlag, grund: e.grund,
    abweichung: abweichungVomPlan(m, person, String(datum), e),
    stempel: "keiner",
    entschieden: null,
    ...(verlauf.length ? { verlauf } : {}),
    ...(opt && opt.selbstKlaerung === true ? { selbstKlaerung: true } : {}),
    ...(opt && opt.selbstKlaerung === true && typeof opt.klaerungBis === "string" ? { klaerungBis: opt.klaerungBis } : {}),
  };
  const eintrag = { start: null, ende: null, bestaetigt: false, selbstauskunft: antrag };
  return { antrag, eintrag, mandant: { ...m, erfassung: { ...(m.erfassung || {}), [k]: eintrag } } };
}

/**
 * Einen Antrag entscheiden: genehmigen (→ Ist), ablehnen oder — nur die Person selbst — zurückziehen.
 * Das Recht (staff.edit für Genehmigen/Ablehnen) prüft der Aufrufer.
 * @param {any} m
 * @param {{personId: (string|number), datum: string, antragId: string, entscheidung: string, begruendung?: string}} r
 * @param {{personId: (string|number|null), name?: (string|null), rolle?: (string|null)}} durch
 * @param {Date} jetzt
 * @param {{gleicheIdentitaet?: boolean, betreiberFreigabe?: {grund: string, notweg?: string}, nachklaerung?: {grund: string}}} [opt]  W67: entscheidende und antragstellende Person sind dieselbe (Personalnummer,
 *   vom Aufrufer geprüft) — Vier-Augen-Sperre wie bei gleicher Kennung; Zurückziehen bleibt an die Kennung gebunden.
 * @returns {{status: number, grund: string, art?: string} | {mandant: object, eintrag: object, antrag: object,
 *   hinweise: Array<{code: string, text: string}>}}
 */
export function selbstauskunftEntscheiden(m, r, durch, jetzt, opt = {}) {
  const { personId, datum, antragId, entscheidung } = r || {};
  const begruendung = typeof (r && r.begruendung) === "string" ? r.begruendung.trim() : "";
  if (!["genehmigt", "abgelehnt", "zurueckgezogen"].includes(entscheidung))
    return { status: 400, grund: "Entscheidung: genehmigt, abgelehnt oder zurueckgezogen." };
  if (!TAG.test(String(datum || "")) || personId === undefined || personId === null || personId === "")
    return { status: 400, grund: "Person und Tag angeben." };
  /* P2-12 (Variante B): richtige Form, aber den Tag gibt es nicht (2026-02-30) — nur diese Anfrage wird abgewiesen. */
  if (!kalendertagEcht(datum)) return { status: 422, grund: "Diesen Kalendertag gibt es nicht.", art: UNGUELTIGER_KALENDERTAG };
  const k = `${personId}|${datum}`;
  const alt = objekt(m.erfassung) ? m.erfassung[k] : undefined;
  const sa = objekt(alt) ? alt.selbstauskunft : null;
  if (!objekt(sa) || sa.id !== antragId) return { status: 404, grund: "Diesen Antrag gibt es nicht." };
  if (sa.status !== "offen") return { status: 409, grund: "Dieser Antrag ist schon entschieden." };
  const eigen = sa.von && String(sa.von.personId) === String(durch.personId);
  if (entscheidung === "zurueckgezogen" && !eigen)
    return { status: 403, grund: "Zurückziehen kann nur, wer den Antrag gestellt hat." };
  /* Vier-Augen: die eigene Selbstauskunft gibt niemand selbst frei oder lehnt sie selbst ab. */
  if (entscheidung !== "zurueckgezogen" && (eigen || opt.gleicheIdentitaet === true))
    return { status: 403, grund: "Die eigene Selbstauskunft gibt eine andere Person frei.", art: "VIER_AUGEN" };
  if (entscheidung === "abgelehnt" && (begruendung.length < SA_GRUND_MIN || begruendung.length > SA_GRUND_MAX))
    return { status: 422, grund: `Eine Ablehnung braucht eine Begründung (${SA_GRUND_MIN}–${SA_GRUND_MAX} Zeichen).` };
  if (begruendung.length > SA_GRUND_MAX) return { status: 422, grund: "Die Begründung ist zu lang." };

  /* W78 F4 (Opus 2): Betreiberfreigabe im Ein-Personen-Betrieb — nur genehmigen, mit Grund (vom Aufrufer geprüft). */
  const betreiber = entscheidung === "genehmigt" && objekt(opt.betreiberFreigabe) && typeof opt.betreiberFreigabe.grund === "string"
    ? { betreiberFreigabe: { grund: opt.betreiberFreigabe.grund,
      /* W193: Notweg Datenrettung (nur mit Schalter vom Server gesetzt) */
      ...(typeof opt.betreiberFreigabe.notweg === "string" ? { notweg: opt.betreiberFreigabe.notweg } : {}) } } : {};
  const entschieden = { durch: wer(durch), wann: jetzt.toISOString(), ...(begruendung ? { begruendung } : {}), ...betreiber,
    /* W193: nachträglicher Klärungsweg nach Fristende (nur mit Schalter vom Server gesetzt) */
    ...(objekt(opt.nachklaerung) && entscheidung !== "zurueckgezogen" ? { nachklaerung: { grund: String(opt.nachklaerung.grund) } } : {}) };
  const neuSa = { ...sa, status: entscheidung, entschieden };
  if (entscheidung !== "genehmigt") {
    const eintrag = { start: null, ende: null, bestaetigt: false, selbstauskunft: neuSa };
    return { antrag: neuSa, eintrag, hinweise: [], mandant: { ...m, erfassung: { ...m.erfassung, [k]: eintrag } } };
  }

  /* Genehmigen: derselbe Abgleich wie beim Stellen, gegen den Stand von jetzt. */
  const abgleich = stempelAbgleich(m, personId, String(datum));
  if (abgleich.ok === false)
    return { status: 409, grund: `${abgleich.grund} Der Antrag lässt sich nur noch ablehnen oder zurückziehen.`, art: abgleich.art };
  const person = (m.personen || []).find((x) => x && String(x.id) === String(personId));
  if (!person) return { status: 404, grund: "Person nicht gefunden." };
  /* Plan und Angaben erneut prüfen, gemessen an dem Tag, an dem sie gestellt wurden (Rückblick-Frist). */
  const v = sa.vorschlag || {};
  const u = selbstauskunftPruefen(m, person, String(datum), { start: v.start ?? null, ende: v.ende ?? null, bestaetigt: true,
    grund: sa.grund || "", ...(v.pause !== undefined ? { pause: v.pause } : {}),
    ...(v.zweiterAbschnitt !== undefined ? { zweiterAbschnitt: v.zweiterAbschnitt } : {}) }, berlinTag(sa.gestellt));
  if (u.grund === ZWEITER_ABSCHNITT_FEHLT)
    return { status: 409, art: "ZWEITER_ABSCHNITT_FEHLT", grund: "Der Antrag nennt nur einen Abschnitt des geteilten Dienstes — der zweite fiele weg. "
      + "Er lässt sich nur noch ablehnen oder zurückziehen; danach beide Abschnitte angeben." };
  if (u.grund) return { status: 409, grund: `Der Antrag passt nicht mehr zum Plan: ${u.grund}`, art: "PLAN_GEAENDERT" };
  /* Der Plan, an dem die Abweichung markiert wurde, muss noch derselbe sein — auch bei „wie geplant“, wo sonst
     still der heutige Plan übernommen würde (Review 7). */
  const planJetzt = abweichungVomPlan(m, person, String(datum), u.eintrag);
  /* GD2: Ein nachträglich zum geteilten Dienst umgebauter Plan darf eine neue „wie geplant“-Anfrage nicht still
     mit dem ungesehenen zweiten Abschnitt genehmigen (fail-closed: PLAN_GEAENDERT). Nur das Alt-Schema ohne
     `dauerMin` (vor GD2, ohne zweiten Abschnitt am Plan) vergleicht wie bisher nur den ersten Abschnitt. */
  const { zweiterAbschnitt: planZweiter, ...planErster } = planJetzt ? planJetzt.plan : {};
  const istAltOhneZweiten = !sa.abweichung?.plan?.zweiterAbschnitt && sa.abweichung?.dauerMin === undefined;
  const planVergleich = planZweiter && !istAltOhneZweiten ? planJetzt.plan : planErster;
  if (!sa.abweichung || !planJetzt || JSON.stringify(sa.abweichung.plan) !== JSON.stringify(planVergleich))
    return { status: 409, grund: "Der Antrag passt nicht mehr zum Plan: Der Plan dieses Tages hat sich seit dem Antrag geändert.", art: "PLAN_GEAENDERT" };
  /* „Nicht gearbeitet“ (null) steht nur am Antrag — an der Ist-Zeit fehlt das Feld, wie bei Stempel und Korrektur. */
  const { zweiterAbschnitt: z2, ...erster } = u.eintrag;
  const e = z2 ? u.eintrag : erster;
  const ist = { ...e, pruefstand: PRUEFSTAND.PERSON, selbstauskunft: neuSa };
  const da = (m.dienstarten || []).find((d) => d && String(d.id) === String(geplanterDienst(m, person, String(datum))));
  const istZ = { start: e.start || (da && da.start), ende: e.ende || (da && da.ende),
    pause: e.pause !== undefined ? e.pause : (da && Number(da.pause)) || 0,
    /* „Wie geplant“ am geteilten Dienst: auch der zweite Abschnitt wird Ist — die Hinweise zählen ihn mit. */
    ...(z2 ? { zweiterAbschnitt: z2 } : (!e.start && !e.ende && da && da.zweiterAbschnitt ? { zweiterAbschnitt: da.zweiterAbschnitt } : {})) };
  const hinweise = regelHinweise(m, person.id, String(datum), istZ);
  return { antrag: neuSa, eintrag: ist, hinweise, mandant: { ...m, erfassung: { ...m.erfassung, [k]: ist } } };
}

/**
 * GD2-Altbestand, nur lesend: freigegebene „abweichend“-Angaben an einem Tag mit geteiltem Dienst, die nur den ersten
 * Abschnitt nennen (vor GD2 gestellt: am Vorschlag fehlt das Feld; null heißt dort „nicht gearbeitet“ und ist kein Fall)
 * und seither nicht korrigiert wurden (Eintrag unverändert gegenüber dem Vorschlag, ohne `korrigiert`). Älteste zuerst.
 */
export function zweiterAbschnittNachzuholen(m) {
  const erf = m && objekt(m.erfassung) ? m.erfassung : {};
  const faelle = [];
  for (const [k, e] of Object.entries(erf)) {
    const sa = objekt(e) ? e.selbstauskunft : null;
    if (!objekt(sa) || sa.status !== "genehmigt" || sa.wieGeplant === true || !objekt(sa.vorschlag)) continue;
    const v = sa.vorschlag;
    if (e.bestaetigt !== true || e.korrigiert === true || e.zweiterAbschnitt || Object.prototype.hasOwnProperty.call(v, "zweiterAbschnitt")) continue;
    if (!v.start || !v.ende || e.start !== v.start || e.ende !== v.ende) continue;
    const [personId, datum] = k.split("|");
    const person = (m.personen || []).find((p) => p && String(p.id) === personId);
    const id = person ? geplanterDienst(m, person, datum) : null;
    const da = id ? (m.dienstarten || []).find((x) => x && String(x.id) === String(id)) : null;
    if (!da || !zweiterAbschnittLage(da)) continue;
    faelle.push({ personId, datum, start: e.start, ende: e.ende, ...(e.pause !== undefined ? { pause: e.pause } : {}),
      plan: { start: da.zweiterAbschnitt.start, ende: da.zweiterAbschnitt.ende } });
  }
  return faelle.sort((a, b) => a.datum.localeCompare(b.datum) || a.personId.localeCompare(b.personId));
}

/** Offene Selbstauskünfte (für die Freigabe-Liste der Leitung und den Monatsabschluss), älteste zuerst. */
export function offeneSelbstauskuenfte(m, monat) {
  const erf = m && objekt(m.erfassung) ? m.erfassung : {};
  return Object.entries(erf)
    .filter(([k, e]) => objekt(e) && objekt(e.selbstauskunft) && e.selbstauskunft.status === "offen"
      && (monat === undefined || String(k.split("|")[1] || "").startsWith(monat)))
    .map(([k, e]) => ({ personId: k.split("|")[0], datum: k.split("|")[1], antrag: e.selbstauskunft }))
    .sort((a, b) => a.datum.localeCompare(b.datum));
}
