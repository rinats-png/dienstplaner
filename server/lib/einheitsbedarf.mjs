/* ==========================================================================
   BEDARF JE EINHEIT (E-15, Betreiberentscheidung 2026-12-03; docs/acc45/E15-SCHNITT.md)

   Datenmodell: `einheiten[].bedarf` = { [dienstartId]: { mo_do, fr, sa, so } }, je Feld eine ganze Zahl
   0..999 (wie `dienstart.mindest`), geschlossenes Objekt. Eine Einheit ohne `bedarf` oder eine Dienstart, die
   darin fehlt, hat „kein Bedarf hinterlegt“ — nie 0 und nie ein Anteil des Betriebsbedarfs. `{}` heißt
   ausdrücklich: kein Bedarf je Einheit. Der Springerpool trägt keinen Bedarf.

   Regeln am Schreibweg (wie A-4 bei `mindest`):
   - Fehlt `bedarf` an einer gespeicherten Einheit (Feld fehlt oder null), bleibt der gespeicherte Stand
     (einheitenBedarfAngleichen) — eine Oberfläche, die das Feld nicht kennt, löscht nichts.
   - Streng geprüft wird nur, was neu ist oder sich geändert hat, und zwar je Dienstart: ein gespeicherter
     Eintrag einer inzwischen gelöschten Dienstart sperrt kein anderes Speichern.
   - Ändern dürfen nur Rollen mit org.edit oder pattern.edit (Leitung, Kundenrolle, Planung — wie die
     Mindestbesetzung, WP-22). Die Prüfung steht in rechte.mjs (bedarfGeaendert).
   Rein: keine Ablage, keine Uhr.
   ========================================================================== */

export const BEDARF_FELDER = Object.freeze(["mo_do", "fr", "sa", "so"]);
export const BEDARF_MAX = 999;

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const leer = (v) => v === undefined || v === null;
const liste = (w) => (Array.isArray(w) ? w : []);
const kennung = (x) => `${typeof x}\u0000${String(x)}`;

/** Grund, warum ein Tageswert-Satz { mo_do, fr, sa, so } ungültig ist, oder null. */
export function bedarfSatzFehler(s) {
  if (!istObjekt(s)) return "ist kein Objekt mit mo_do, fr, sa und so";
  const fremd = Object.keys(s).filter((k) => !BEDARF_FELDER.includes(k));
  if (fremd.length) return `kennt kein Feld ${fremd.join(", ")}`;
  for (const f of BEDARF_FELDER) {
    const v = s[f];
    if (leer(v)) return `fehlt ${f} — Pflicht, 0 ist erlaubt`;
    if (!Number.isInteger(v) || v < 0 || v > BEDARF_MAX) return `${f} ist keine ganze Zahl von 0 bis ${BEDARF_MAX}`;
  }
  return null;
}

/** Zwei Werte gleich (Schlüsselreihenfolge egal)? */
function wertGleich(a, b) {
  if (a === b) return true;
  if (!istObjekt(a) || !istObjekt(b)) return JSON.stringify(a) === JSON.stringify(b);
  const ka = Object.keys(a).sort(), kb = Object.keys(b).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && wertGleich(a[k], b[k]));
}

/** Ist `bedarf` dasselbe wie das gespeicherte? Fehlen und null zählen gleich (beides: nichts angegeben). */
export function bedarfGleich(a, b) {
  if (leer(a) || leer(b)) return leer(a) && leer(b);
  return wertGleich(a, b);
}

/** Gespeicherte Einheiten eines Betriebs nach Kennung (Typ und Wert). */
function gespeicherteEinheiten(vorher, mandantId) {
  const m = liste(vorher && vorher.mandanten).find((x) => istObjekt(x) && x.id === mandantId);
  const ix = new Map();
  for (const e of liste(m && m.einheiten)) if (istObjekt(e)) ix.set(kennung(e.id), e);
  return ix;
}

/**
 * Prüft den Bedarf einer Einheit gegen den gespeicherten (oder null: alles neu). Gibt einen Grund oder null.
 * @param {any} e Einheit (neu)
 * @param {any} alt gespeicherte Einheit derselben Kennung oder null
 * @param {Set<string>} dienstarten Kennungen der Dienstarten des neuen Stands (als Text)
 */
export function einheitBedarfFehler(e, alt, dienstarten) {
  if (!istObjekt(e) || leer(e.bedarf)) return null;
  const altBedarf = alt && istObjekt(alt.bedarf) ? alt.bedarf : null;
  if (alt && bedarfGleich(e.bedarf, alt.bedarf)) return null;
  if (!istObjekt(e.bedarf)) return "ist der Bedarf je Einheit kein Objekt { Dienstart: { mo_do, fr, sa, so } }";
  const geaendert = Object.keys(e.bedarf).filter((k) => !(altBedarf && Object.prototype.hasOwnProperty.call(altBedarf, k)
    && wertGleich(altBedarf[k], e.bedarf[k])));
  if (e.pool === true && geaendert.length) return "trägt der Springerpool keinen Bedarf — Springer zählen im Einsatzbereich am Tag";
  if (Object.keys(e.bedarf).length > 500) return "hat mehr als 500 Dienstarten im Bedarf";
  for (const k of geaendert) {
    if (!dienstarten.has(k)) return `nennt im Bedarf die unbekannte Dienstart ${k.slice(0, 40)}`;
    const f = bedarfSatzFehler(e.bedarf[k]);
    if (f) return `hat für Dienstart ${k.slice(0, 40)} einen ungültigen Bedarf: ${f}`;
  }
  return null;
}

/**
 * Neue und geänderte Bedarfe aller Betriebe prüfen. Gibt null oder { grund, feld } zurück.
 * @param {any} bestand der zu schreibende Stand
 * @param {any} [vorher] der gespeicherte Stand (null: alles ist neu)
 */
export function einheitenBedarfFehler(bestand, vorher = null) {
  const mandanten = liste(bestand && bestand.mandanten);
  for (let i = 0; i < mandanten.length; i++) {
    const m = mandanten[i];
    if (!istObjekt(m) || !Array.isArray(m.einheiten)) continue;
    const alt = gespeicherteEinheiten(vorher, m.id);
    const das = new Set(liste(m.dienstarten).filter(istObjekt).map((d) => String(d.id)));
    const gesehen = new Set();
    for (let j = 0; j < m.einheiten.length; j++) {
      const e = m.einheiten[j];
      if (!istObjekt(e)) continue;
      const k = kennung(e.id);
      /* Eine zweite Kopie derselben Kennung ist neu (wie bei den Dienstarten). */
      const g = gesehen.has(k) ? null : alt.get(k) || null;
      gesehen.add(k);
      const f = einheitBedarfFehler(e, g, das);
      if (f) return { grund: `Die Einheit ${String(e.name || e.id || j).slice(0, 60)} ${f}.`, feld: `mandanten[${i}].einheiten[${j}].bedarf` };
    }
  }
  return null;
}

/**
 * Gespeicherte Einheiten ohne Angabe (`bedarf` fehlt oder null) behalten den gespeicherten Bedarf. An Ort und
 * Stelle (der Bestand bleibt dasselbe Objekt, wie dienstartenAngleichen). Gibt die Anzahl übernommener Bedarfe.
 * @param {any} bestand
 * @param {any} [vorher]
 */
export function einheitenBedarfAngleichen(bestand, vorher = null) {
  let n = 0;
  let mandantenNeu = null;
  const mandanten = liste(bestand && bestand.mandanten);
  for (let mi = 0; mi < mandanten.length; mi++) {
    const m = mandanten[mi];
    if (!istObjekt(m) || !Array.isArray(m.einheiten)) continue;
    const alt = gespeicherteEinheiten(vorher, m.id);
    let einheitenNeu = null;
    for (let ei = 0; ei < m.einheiten.length; ei++) {
      const e = m.einheiten[ei];
      if (!istObjekt(e) || !leer(e.bedarf)) continue;
      const g = alt.get(kennung(e.id));
      const hatGespeichert = !!g && !leer(g.bedarf);
      if (!hatGespeichert && e.bedarf !== null) continue;
      const wert = hatGespeichert ? JSON.parse(JSON.stringify(g.bedarf)) : undefined;
      if (hatGespeichert) n += 1;
      if (Object.isFrozen(e)) {
        const kopie = { ...e };
        if (hatGespeichert) kopie.bedarf = wert; else delete kopie.bedarf;
        if (!einheitenNeu) einheitenNeu = [...m.einheiten];
        einheitenNeu[ei] = kopie;
      } else {
        if (hatGespeichert) e.bedarf = wert; else delete e.bedarf;
      }
    }
    if (einheitenNeu) {
      if (Object.isFrozen(m)) {
        if (!mandantenNeu) mandantenNeu = [...bestand.mandanten];
        mandantenNeu[mi] = { ...m, einheiten: einheitenNeu };
      } else {
        m.einheiten = einheitenNeu;
      }
    }
  }
  if (mandantenNeu) bestand.mandanten = mandantenNeu;
  return n;
}

/**
 * Ändert der übermittelte Betrieb einen Bedarf je Einheit (für die Rechteprüfung)? Fehlen und null zählen als
 * unverändert (der gespeicherte Stand bleibt). Eine neue Einheit mit nicht leerem Bedarf ist eine Änderung.
 * @param {any} altM gespeicherter Betrieb
 * @param {any} neuM übermittelter Betrieb
 */
export function bedarfGeaendert(altM, neuM) {
  if (!istObjekt(neuM) || !Array.isArray(neuM.einheiten)) return false;
  const alt = new Map(liste(altM && altM.einheiten).filter(istObjekt).map((e) => [kennung(e.id), e]));
  for (const e of neuM.einheiten) {
    if (!istObjekt(e) || leer(e.bedarf)) continue;
    const g = alt.get(kennung(e.id));
    if (!g) { if (!istObjekt(e.bedarf) || Object.keys(e.bedarf).length) return true; continue; }
    if (!bedarfGleich(e.bedarf, g.bedarf) && !(leer(g.bedarf) && istObjekt(e.bedarf) && !Object.keys(e.bedarf).length)) return true;
  }
  return false;
}

/* ---------- Sicht ---------- */

/** Einheiten ohne Bedarf (Beschäftigte: sie sehen keine Lage und keinen Bedarf). */
export function einheitenOhneBedarf(w) {
  if (!Array.isArray(w)) return w;
  return w.map((e) => {
    if (!istObjekt(e) || !Object.prototype.hasOwnProperty.call(e, "bedarf")) return e;
    const { bedarf: _weg, ...rest } = e; void _weg;
    return rest;
  });
}

/** Einheiten für die Schichtverantwortung: Bedarf nur an der eigenen Einheit. */
export function einheitenBedarfNurEigene(w, eigene) {
  if (!Array.isArray(w)) return w;
  return w.map((e) => {
    if (!istObjekt(e) || !Object.prototype.hasOwnProperty.call(e, "bedarf")) return e;
    if (eigene !== null && eigene !== undefined && String(e.id) === String(eigene)) return e;
    const { bedarf: _weg, ...rest } = e; void _weg;
    return rest;
  });
}
