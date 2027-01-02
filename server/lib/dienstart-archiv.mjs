/* ==========================================================================
   ARCHIVIERTE DIENSTARTEN (W189, F31 a; Betreiberentscheidung 2026-12-05 11:00, ohne Schalter: rein additiv)

   - Feld `archiviert: true` an der Dienstart. Gesetzt bzw. zurückgenommen über den gewöhnlichen Schreibweg der
     Dienstarten (Voll-PUT oder Teilweg `kern:dienstarten`); daten.mjs prüft dort ausdrücklich das Recht (org.edit oder
     pattern.edit am eigenen Betrieb) — ohne Recht 403 DIENSTART_ARCHIV_RECHT.
   - Verlauf `archivVerlauf` ({ aktion: "archiviert"|"reaktiviert", am, von }) setzt nur der Server: Der übermittelte
     Verlauf zählt nie, er kommt aus dem gespeicherten Stand; jede Änderung von `archiviert` hängt einen Eintrag an.
   - Archivieren geht nicht, solange die Dienstart in der Schichtfolge steht oder ab heute eingeteilt ist.
   - Eine archivierte Dienstart nimmt keine neue Einteilung an (auch keine neue Schichtfolge); bestehende Einteilungen,
     Auswertungen, Abrechnung und Export bleiben unverändert (die Dienstart bleibt mit allen Angaben gespeichert).
   ========================================================================== */
export const DIENSTART_ARCHIVIERT = "DIENSTART_ARCHIVIERT";
export const DIENSTART_ARCHIV_RECHT = "DIENSTART_ARCHIV_RECHT";
export const ARCHIV_VERLAUF_MAX = 200;

const TAG = /^\d{4}-\d{2}-\d{2}$/;
const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const liste = (x) => (Array.isArray(x) ? x : []);
const archiviert = (d) => objekt(d) && d.archiviert === true;
const name = (d, id) => (objekt(d) && typeof d.name === "string" && d.name) || String(id);

/** Paare (übermittelter Betrieb, gespeicherter Betrieb). */
function betriebe(bestand, vorher) {
  const alt = new Map(liste(vorher && vorher.mandanten).filter(objekt).map((m) => [m.id, m]));
  return liste(bestand && bestand.mandanten).filter(objekt).map((m) => ({ m, a: alt.get(m.id) || null }));
}

/**
 * Wurde `archiviert` an einer Dienstart geändert (gesetzt, zurückgenommen, auch an einer neuen Dienstart gesetzt)?
 * @param {any} bestand zu schreibender Stand @param {any} vorher gespeicherter Stand @returns {boolean}
 */
export function archivGeaendert(bestand, vorher) {
  for (const { m, a } of betriebe(bestand, vorher)) {
    const alt = new Map(liste(a && a.dienstarten).filter(objekt).map((d) => [String(d.id), d]));
    for (const d of liste(m.dienstarten)) if (objekt(d) && archiviert(d) !== archiviert(alt.get(String(d.id)))) return true;
  }
  return false;
}

/**
 * Normalisiert `archiviert` (nur `true` oder fehlend) und setzt den Verlauf aus dem gespeicherten Stand fort — an Ort
 * und Stelle (der zu schreibende Stand bleibt dasselbe Objekt).
 * @param {any} bestand @param {any} vorher @param {{ am: string, von: any }} o
 */
export function archivAngleichen(bestand, vorher, o) {
  if (!objekt(bestand) || !Array.isArray(bestand.mandanten)) return;
  const altMandanten = new Map(liste(vorher && vorher.mandanten).filter(objekt).map((m) => [m.id, m]));
  let mandantenNeu = null;
  for (let mi = 0; mi < bestand.mandanten.length; mi++) {
    const m = bestand.mandanten[mi];
    if (!objekt(m) || !Array.isArray(m.dienstarten)) continue;
    const a = altMandanten.get(m.id) || null;
    const alt = new Map(liste(a && a.dienstarten).filter(objekt).map((d) => [String(d.id), d]));
    let dienstartenNeu = null;
    for (let di = 0; di < m.dienstarten.length; di++) {
      const d = m.dienstarten[di];
      if (!objekt(d)) continue;
      const g = alt.get(String(d.id)) || null;
      const archivWeg = hat(d, "archiviert") && d.archiviert !== true;
      const archivGeaendertHier = archiviert(d) !== archiviert(g);
      const gVerlauf = g && Array.isArray(g.archivVerlauf) ? g.archivVerlauf : null;
      const kurzDirekt = !archivGeaendertHier && (!gVerlauf || gVerlauf.length <= ARCHIV_VERLAUF_MAX);
      const neuVerlauf = kurzDirekt
        ? (gVerlauf && gVerlauf.length ? gVerlauf : null)
        : (() => {
            const verlauf = gVerlauf ? [...gVerlauf] : [];
            if (archivGeaendertHier)
              verlauf.push({ aktion: archiviert(d) ? "archiviert" : "reaktiviert", am: o.am, von: o.von === undefined || o.von === null ? null : String(o.von).slice(0, 40) });
            return verlauf.length ? verlauf.slice(-ARCHIV_VERLAUF_MAX) : null;
          })();
      const verlaufGleich = neuVerlauf
        ? (Array.isArray(d.archivVerlauf) && d.archivVerlauf.length === neuVerlauf.length
          && (d.archivVerlauf === neuVerlauf
            || d.archivVerlauf.every((el, idx) => el === neuVerlauf[idx])
            || JSON.stringify(d.archivVerlauf) === JSON.stringify(neuVerlauf)))
        : !hat(d, "archivVerlauf");
      if (!archivWeg && verlaufGleich) continue;
      const zielVerlauf = neuVerlauf && neuVerlauf === gVerlauf ? [...neuVerlauf] : neuVerlauf;
      if (Object.isFrozen(d)) {
        const kopie = { ...d };
        if (archivWeg) delete kopie.archiviert;
        if (zielVerlauf) kopie.archivVerlauf = zielVerlauf; else delete kopie.archivVerlauf;
        if (!dienstartenNeu) dienstartenNeu = [...m.dienstarten];
        dienstartenNeu[di] = kopie;
      } else {
        if (archivWeg) delete d.archiviert;
        if (zielVerlauf) d.archivVerlauf = zielVerlauf; else delete d.archivVerlauf;
      }
    }
    if (dienstartenNeu) {
      if (Object.isFrozen(m)) {
        if (!mandantenNeu) mandantenNeu = [...bestand.mandanten];
        mandantenNeu[mi] = { ...m, dienstarten: dienstartenNeu };
      } else {
        m.dienstarten = dienstartenNeu;
      }
    }
  }
  if (mandantenNeu) bestand.mandanten = mandantenNeu;
}

/**
 * Archivieren nur ohne Schichtfolge und ohne Einteilung ab heute; keine neue Einteilung und keine neue Schichtfolge mit
 * einer archivierten Dienstart. null = in Ordnung.
 * @param {any} bestand @param {any} vorher @param {string} heute
 * @param {{ modelleMit?: (betrieb: any, dienstId: string) => { id: string, name: string }[] }} [o]
 * @returns {null | { code: string, grund: string, modelle?: { id: string, name: string }[] }}
 */
export function archivFehler(bestand, vorher, heute, o = {}) {
  for (const { m, a } of betriebe(bestand, vorher)) {
    const da = new Map(liste(m.dienstarten).filter(objekt).map((d) => [String(d.id), d]));
    const daAlt = new Map(liste(a && a.dienstarten).filter(objekt).map((d) => [String(d.id), d]));
    const arch = new Set([...da].filter(([, d]) => archiviert(d)).map(([id]) => id));
    if (!arch.size) continue;
    const neuArch = new Set([...arch].filter((id) => !archiviert(daAlt.get(id))));
    /* Schichtmodelle (IMP-6) und ihre Fassungen: Ein Modell, das eine archivierte Dienstart nennt, erzeugte später
       Einteilungen, die die Schutzdurchsetzung abweist — Archivieren wird abgelehnt (die Absage nennt die Modelle), ebenso
       ein Modell bzw. eine Fassung, die eine archivierte Dienstart neu aufnimmt. Wer die Modelle liest, entscheidet der
       Aufrufer (o.modelleMit, aus der Modellbibliothek; Wächter imp6-zyklen-grenzfaelle D2: dieses Modul liest sie nicht). */
    const nennt = (b, id) => (b && typeof o.modelleMit === "function" ? liste(o.modelleMit(b, id)) : []);
    for (const id of arch) {
      const jetzt = nennt(m, id);
      if (!jetzt.length) continue;
      const vorher = new Set(nennt(a, id).map((x) => x.id));
      if (!neuArch.has(id) && jetzt.every((x) => vorher.has(x.id))) continue;
      const liste_ = jetzt.map((x) => ({ id: x.id, name: typeof x.name === "string" && x.name ? x.name : x.id }));
      return { code: DIENSTART_ARCHIVIERT, modelle: liste_,
        grund: neuArch.has(id)
          ? `Die Dienstart „${name(da.get(id), id)}" wird noch im Schichtmodell ${liste_.map((x) => `„${x.name}“`).join(", ")} verwendet. Erst das Schichtmodell ändern, dann archivieren.`
          : `Die Dienstart „${name(da.get(id), id)}" ist archiviert und kann nicht in ein Schichtmodell.` };
    }
    const tage = objekt(m.zyklus) ? liste(m.zyklus.tage).map(String) : [];
    const tageAlt = a && objekt(a.zyklus) ? liste(a.zyklus.tage).map(String) : [];
    for (const id of arch) {
      if (!tage.includes(id)) continue;
      if (neuArch.has(id))
        return { code: DIENSTART_ARCHIVIERT, grund: `Die Dienstart „${name(da.get(id), id)}" steht noch in der Schichtfolge. Erst die Schichtfolge ändern, dann archivieren.` };
      if (JSON.stringify(tage) !== JSON.stringify(tageAlt))
        return { code: DIENSTART_ARCHIVIERT, grund: `Die Dienstart „${name(da.get(id), id)}" ist archiviert und kann nicht in die Schichtfolge.` };
    }
    const abw = objekt(m.abweichungen) ? m.abweichungen : {};
    const abwAlt = a && objekt(a.abweichungen) ? a.abweichungen : {};
    for (const k of Object.keys(abw)) {
      const w = abw[k];
      if (typeof w !== "string" || !arch.has(w)) continue;
      const tag = String(k).split("|")[1] || "";
      if (!TAG.test(tag)) continue;
      if (abwAlt[k] !== w)
        return { code: DIENSTART_ARCHIVIERT, grund: `Einteilung am ${tag} nicht möglich: Die Dienstart „${name(da.get(w), w)}" ist archiviert.` };
      if (neuArch.has(w) && tag >= heute)
        return { code: DIENSTART_ARCHIVIERT, grund: `Die Dienstart „${name(da.get(w), w)}" ist ab heute noch eingeteilt (${tag}). Erst umplanen, dann archivieren.` };
    }
  }
  return null;
}

/**
 * W189 (Opus-Korrektur): `archivVerlauf` trägt Personenkennungen (`von`) — nur Rollen mit org.edit oder pattern.edit lesen ihn
 * (rechte.mjs bestandFuerRolle). Für alle anderen: dieselbe Sicht ohne das Feld (Kopien, die Eingabe bleibt unberührt);
 * `archiviert` bleibt (Anzeige „archiviert“). Gespeichert wird nichts anders: archivAngleichen nimmt den Verlauf immer aus dem
 * gespeicherten Stand.
 * @param {any} sicht Bestand in der Sicht einer Rolle
 */
export function archivVerlaufOhne(sicht) {
  if (!objekt(sicht) || !Array.isArray(sicht.mandanten)) return sicht;
  let geaendert = false;
  const mandanten = sicht.mandanten.map((/** @type {any} */ m) => {
    if (!objekt(m) || !Array.isArray(m.dienstarten) || !m.dienstarten.some((/** @type {any} */ d) => objekt(d) && "archivVerlauf" in d)) return m;
    geaendert = true;
    return { ...m, dienstarten: m.dienstarten.map((/** @type {any} */ d) => {
      if (!objekt(d) || !("archivVerlauf" in d)) return d;
      const { archivVerlauf: _v, ...rest } = d; // eslint-disable-line no-unused-vars
      return rest;
    }) };
  });
  return geaendert ? { ...sicht, mandanten } : sicht;
}
