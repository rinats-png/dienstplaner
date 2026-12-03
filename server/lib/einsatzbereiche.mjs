/* ==========================================================================
   TAGESZUORDNUNG ZUM EINSATZBEREICH (E-15 Schritt 3, docs/acc45/E15-SCHNITT.md)

   Betriebsfeld `einsatzbereiche`: { "Person|JJJJ-MM-TT": Einheit }. Eine Person zählt an diesem Tag in dieser
   Einheit (Springer, Aushilfe aus einer anderen Einheit) — vor Rotation und Zugehörigkeit (engine/bereich.mjs).
   Kein Dienst, keine Planänderung: Die Zuordnung wirkt nur auf Bereichswerte (Besetzung, Verlauf, Prüfung je
   Einheit). Sie liegt bewusst außerhalb des Entwurfsmodells (P18) und gilt sofort.

   Personenbezogen wie `abweichungen`: Plandatenfrist im Löschlauf (aufbewahrung.mjs PLAN_FELDER), bei
   Anonymisierung bleibt der Schlüssel pseudonym, Selbstauskunft nennt die eigenen Einträge.

   Schreiben: Planung, Leitung, Kundenrolle (Vollschreibweg); die Schichtverantwortung nur in die eigene Einheit
   und nur für Personen ihres Bereichs am Tag oder aus dem Springerpool (einsatzbereicheSchicht); alle anderen
   Rollen wirkungslos. Lesen: siehe sicht.mjs. Rein: keine Ablage, keine Uhr außer `jetzt` als Angabe.
   ========================================================================== */

export const EINSATZ_GRENZEN = Object.freeze({ eintraege: 200_000, tageSpanne: 731, idMax: 120 });

/** W13 M-1: Wert in der Sicht der Schichtverantwortung für eine Person ihres Bereichs, die an dem Tag in einer
    anderen Einheit eingesetzt ist — ohne die fremde Einheit zu nennen. Nie gespeichert (keine Einheit heißt so). */
export const EINSATZ_ANDERE = "~andere-einheit";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const liste = (w) => (Array.isArray(w) ? w.filter(istObjekt) : []);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const echterTag = (s) => { if (!TAG.test(s)) return false; const t = new Date(`${s}T12:00:00Z`); return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === s; };
const imFenster = (s, jetzt) => Math.abs(new Date(`${s}T12:00:00Z`).getTime() - jetzt) <= EINSATZ_GRENZEN.tageSpanne * 86400000 + 43200000;

/** Zerlegt „Person|Tag“; null bei falscher Form. */
export function einsatzSchluessel(k) {
  const i = String(k).lastIndexOf("|");
  if (i < 1 || i > EINSATZ_GRENZEN.idMax) return null;
  const tag = String(k).slice(i + 1);
  return echterTag(tag) ? { pid: String(k).slice(0, i), tag } : null;
}

/**
 * Prüft `einsatzbereiche` eines Betriebs; mit `altM` nur neue oder geänderte Einträge streng. Grund oder null.
 * @param {any} m Betrieb (neu) @param {any} [altM] gespeicherter Betrieb @param {{ jetzt?: number }} [o]
 */
export function einsatzbereicheFehler(m, altM = null, { jetzt = Date.now() } = {}) {
  if (!istObjekt(m) || m.einsatzbereiche === undefined) return null;
  const w = m.einsatzbereiche;
  if (!istObjekt(w)) return "Einsatzbereiche: erwartet wird { \"Person|Tag\": Einheit }.";
  const schluessel = Object.keys(w);
  if (schluessel.length > EINSATZ_GRENZEN.eintraege) return `Einsatzbereiche: höchstens ${EINSATZ_GRENZEN.eintraege} Einträge.`;
  const alt = istObjekt(altM && altM.einsatzbereiche) ? altM.einsatzbereiche : {};
  const personen = new Set(liste(m.personen).map((p) => String(p.id)));
  const einheiten = new Set(liste(m.einheiten).map((e) => String(e.id)));
  for (const k of schluessel) {
    if (hat(alt, k) && alt[k] === w[k]) continue;
    const s = einsatzSchluessel(k);
    if (!s) return "Einsatzbereiche: Schlüssel haben die Form „Person|JJJJ-MM-TT“.";
    if (!imFenster(s.tag, jetzt)) return "Einsatzbereiche: der Tag liegt mehr als zwei Jahre von heute entfernt.";
    if (!personen.has(s.pid)) return "Einsatzbereiche: die Person gehört nicht zum Betrieb.";
    if (typeof w[k] !== "string" || !einheiten.has(w[k])) return "Einsatzbereiche: die Einheit ist unbekannt.";
  }
  return null;
}

/** Alle Betriebe eines Bestands prüfen (pruefeGestalt): null oder { grund, feld }. */
export function einsatzbereicheBestandFehler(bestand, vorher = null, o = {}) {
  const mandanten = Array.isArray(bestand && bestand.mandanten) ? bestand.mandanten : [];
  const alt = new Map((Array.isArray(vorher && vorher.mandanten) ? vorher.mandanten : []).filter(istObjekt).map((m) => [m.id, m]));
  for (let i = 0; i < mandanten.length; i++) {
    const m = mandanten[i];
    if (!istObjekt(m)) continue;
    const f = einsatzbereicheFehler(m, alt.get(m.id) || null, o);
    if (f) return { grund: f, feld: `mandanten[${i}].einsatzbereiche` };
  }
  return null;
}

/**
 * Schreibweg der Schichtverantwortung. Die Rückfüllung hat Unsichtbares (Einträge fremder Einheiten) schon wieder
 * eingesetzt. Erlaubt ist je geändertem Eintrag: Person des eigenen Bereichs am Tag oder aus dem Springerpool, und
 * vorher wie nachher nur die eigene Einheit (oder kein Eintrag).
 * @param {any} alt gespeichert @param {any} neu übermittelt (nach Rückfüllung)
 * @param {{ eigene: string, personErlaubt: (pid: string, tag: string) => boolean, ab?: (string|null) }} o  ab: frühester Tag (Schichtverantwortung: heute)
 * @returns {{ ok: true, plan: any } | { ok: false, grund: string }}
 */
export function einsatzbereicheSchicht(alt, neu, { eigene, personErlaubt, ab = null }) {
  const a = istObjekt(alt) ? alt : {};
  /* W10 H-2: fehlt das Feld oder ist es null, bleibt der gespeicherte Stand (kein stilles Löschen). */
  if (neu === undefined || neu === null) return { ok: true, plan: alt };
  if (!istObjekt(neu)) return { ok: false, grund: "Einsatzbereiche: ungültige Form." };
  /* W13 M-1: Der Marker steht für den gespeicherten Einsatz in einer anderen Einheit — zurück wird er dieser Wert. */
  const n = { ...neu };
  for (const [k, v] of Object.entries(n)) {
    if (v !== EINSATZ_ANDERE) continue;
    if (!hat(a, k) || String(a[k]) === String(eigene)) return { ok: false, grund: "Einsatzbereiche: ungültige Angabe." };
    n[k] = a[k];
  }
  for (const k of new Set([...Object.keys(a), ...Object.keys(n)])) {
    if (a[k] === n[k]) continue;
    const s = einsatzSchluessel(k);
    if (!s) return { ok: false, grund: "Einsatzbereiche: ungültiger Schlüssel." };
    /* W13 Info: Die Schichtverantwortung ordnet ab heute zu; Vergangenes bleibt der Planung. */
    if (ab && s.tag < ab) return { ok: false, grund: `Einsatzbereiche: Tage vor ${ab} ordnet die Planung zu.` };
    if (!personErlaubt(s.pid, s.tag)) return { ok: false, grund: `Diese Person ordnest du am ${s.tag} nicht zu: nur dein Bereich und Springer.` };
    for (const v of [a[k], n[k]])
      if (v !== undefined && String(v) !== String(eigene))
        return { ok: false, grund: "Einsatzbereiche: die Schichtverantwortung ordnet nur in die eigene Einheit zu." };
  }
  return { ok: true, plan: n };
}

/**
 * W10 H-2: Fehlt `einsatzbereiche` an einem gespeicherten Betrieb ganz oder ist es null, gilt der gespeicherte Stand —
 * eine Oberfläche oder ein Altclient ohne das Feld löscht nichts. Ausdrücklich leeren: `{}`. An Ort und Stelle.
 * @param {any} bestand zu schreiben @param {any} vorher gespeichert
 */
export function einsatzbereicheAngleichen(bestand, vorher) {
  const alt = new Map((Array.isArray(vorher && vorher.mandanten) ? vorher.mandanten : []).filter(istObjekt).map((m) => [m.id, m]));
  for (const m of Array.isArray(bestand && bestand.mandanten) ? bestand.mandanten : []) {
    if (!istObjekt(m) || (m.einsatzbereiche !== undefined && m.einsatzbereiche !== null)) continue;
    const a = alt.get(m.id);
    if (a && hat(a, "einsatzbereiche")) m.einsatzbereiche = a.einsatzbereiche;
    else delete m.einsatzbereiche;
  }
  return bestand;
}

/* ---------- Sicht ---------- */

/**
 * Schichtverantwortung: die eigenen Einträge; Einträge in die eigene Einheit (wer bei ihr aushilft); Personen ihres
 * Bereichs am Tag (`imBereich`), die anderswo eingesetzt sind, mit dem Marker EINSATZ_ANDERE statt der fremden
 * Einheit (W13 M-1) — so rechnet sie ihre Einheit wie die Planung. Alles andere bleibt verborgen.
 * @param {any} w @param {{ eigene: any, ich: any, imBereich?: (pid: string, tag: string) => boolean }} ctx
 */
export function einsatzbereicheSchichtSicht(w, ctx) {
  if (!istObjekt(w)) return {};
  const eigene = ctx.eigene !== null && ctx.eigene !== undefined ? String(ctx.eigene) : null;
  const aus = {};
  for (const [k, v] of Object.entries(w)) {
    const s = einsatzSchluessel(k);
    if (s && ctx.ich !== null && ctx.ich !== undefined && s.pid === String(ctx.ich)) aus[k] = v;
    else if (eigene !== null && String(v) === eigene) aus[k] = v;
    else if (eigene !== null && s && typeof ctx.imBereich === "function" && ctx.imBereich(s.pid, s.tag)) aus[k] = EINSATZ_ANDERE;
  }
  return aus;
}
