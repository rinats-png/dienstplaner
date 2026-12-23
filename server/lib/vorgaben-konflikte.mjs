/* ==========================================================================
   REGEL-KONFLIKTE ERKLÄREN (F17, E-19) — Vorgabe gegen Vorgabe

   Die Ursachen einzelner Besetzungslücken nennt engine/luckenursache.mjs. Hier
   steht, welche AKTIVEN Vorgaben nie zugleich erfüllbar sind, als kleinste
   Menge, und welche nachgeben müsste. Gerechnet, ohne Sprachmodell. Gemeldet
   wird nur, was sicher unerfüllbar ist (bei Monaten: auch mit 31 Tagen):

     1. Zählregeln: „mindestens a“ gegen „höchstens b“ desselben Ereignisses, a > b.
     2. Zählregel „mindestens a“ gegen Musterregel „höchstens n in Folge“ oder „verbotenFolge“ desselben Ereignisses.
     3. Mindestzahlen verschiedener Ereignisse, zusammen mehr als der Zeitraum Tage hat.
     4. Musterregel „verbotenFolge“ / „hoechstensFolge“ gegen „blockregel“ (direkte Blockkollision).
     5. Musterregel „verbotenFolge“ gegen „hoechstensFolge“ / „montagFrei“ (Folgekollision mit Freiklasse).
     6. Doppelte „hoechstensFolge“ / „montagFrei“ (und gekreuzt) mit widersprüchlicher Freiklasse.

   Die Liste ist deshalb nicht vollständig. Keine Personen im Ergebnis.
   Rein: keine Ablage, keine Uhr, kein Zufall, keine Mutation.
   ========================================================================== */
import { klassenAbbildung } from "./vorgabenwirkung.mjs";

const klein = (s) => String(s ?? "").trim().toLowerCase();
const GRUNDLAGE_RANG = { hausregel: 0, betriebsvereinbarung: 1, tarif: 2 };
const STAERKE_RANG = { wunsch: 0, soll: 1, muss: 2 };

/** Größte Tageszahl des Zeitraums; null, wenn nicht beschrieben. */
function fensterTage(f) {
  if (!f || typeof f !== "object") return null;
  if (f.art === "kalendermonat") return 31;
  if (f.art === "kalenderjahr") return 366;
  const n = Number(f.laenge);
  if (f.art !== "rollierend" || !Number.isInteger(n) || n < 1) return null;
  return f.einheit === "tage" ? n : f.einheit === "wochen" ? 7 * n : f.einheit === "monate" ? 31 * n : null;
}
const fensterSchluessel = (f) => (f.art === "rollierend" ? `rollierend:${f.laenge}:${f.einheit}` : f.art);

/** Gibt es sicher einen Tag und jemanden, für die alle gelten? Im Zweifel nein (keine behaupteten Konflikte). */
function gleichzeitig(liste) {
  const ab = liste.map((v) => v.gueltigAb || "0000-00-00").sort().pop();
  const bis = liste.map((v) => v.gueltigBis || "9999-99-99").sort()[0];
  if (ab > bis) return false;
  const eng = liste.filter((v) => v.geltung && v.geltung.art !== "betrieb");
  if (!eng.length) return true;
  const art = eng[0].geltung.art, feld = { einheit: "einheiten", gruppe: "gruppen", personen: "personen" }[art];
  if (!feld || eng.some((v) => v.geltung.art !== art)) return false;
  return (eng[0].geltung[feld] || []).some((x) => eng.every((v) => (v.geltung[feld] || []).map(String).includes(String(x))));
}

/** Welche Vorgabe nachgibt: niedrigere Grundlage, dann schwächere Stärke, dann größere Prioritätszahl. Gleichrang: null. */
export function nachgebend(liste) {
  const rang = (v) => [GRUNDLAGE_RANG[v.grundlage && v.grundlage.art] ?? 0, STAERKE_RANG[v.staerke] ?? 0, -(Number(v.prioritaet) || 0)];
  const vergleich = (a, b) => { const x = rang(a), y = rang(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };
  const s = [...liste].sort(vergleich);
  return s.length > 1 && vergleich(s[0], s[1]) < 0 ? s[0] : null;
}

/** Höchstzahl gemeldeter Widersprüche und betrachteter Vorgaben. */
export const KONFLIKTE_MAX = 20;
const VORGABEN_BETRACHTET = 200;

/** Höchste Zahl Tage mit derselben Klasse in `tage` Tagen, wenn d und d+abstand sie nicht zugleich tragen dürfen. */
function maxMitAbstand(tage, abstand) {
  const q = Math.floor(tage / abstand);
  const r = tage % abstand;
  return r * Math.ceil((q + 1) / 2) + (abstand - r) * Math.ceil(q / 2);
}

/** Längste lückenlose Tagesfolge (0..6) innerhalb einer Wochen-Blockregel. */
function maxFolgeInWoche(tageSet) {
  let max = 0, lauf = 0;
  for (let w = 0; w <= 6; w++) {
    lauf = tageSet.has(w) ? lauf + 1 : 0;
    if (lauf > max) max = lauf;
  }
  return max;
}

/** Alle Klassen, die in einer Blockregel denselben Block-Wert wie `c` erzwingen; null bei möglicher Ausweich-Dienstart. */
function blockGruppeMitglieder(b, c, dienstnamen) {
  if (c === b.frei || !b.gruppen.has(c)) return [c];
  const g = b.gruppen.get(c);
  if (dienstnamen.has(g)) return null;
  const alle = [];
  for (const [k, v] of b.gruppen) if (v === g) alle.push(k);
  return alle;
}

const klassenListe = (liste, klasse) => [...new Set(liste.map(klasse).filter(Boolean))];
const freiKlasse = (p, klasse) => klasse(typeof p.frei === "string" && p.frei ? p.frei : "frei");

/**
 * @param {any} m Betrieb (vorgaben, dienstarten)
 * @returns {Array<{ ids: string[], namen: string[], ursache: string, nachgeben: string | null, weg: string }>}
 */
export function vorgabenKonflikte(m) {
  const aktiv = (Array.isArray(m && m.vorgaben) ? m.vorgaben : []).filter((v) => v && v.status === "aktiv" && v.parameter).slice(0, VORGABEN_BETRACHTET);
  const kl = klassenAbbildung(m || {});
  const klasse = (s) => klein(kl(s));
  const dienstnamen = new Set();
  for (const d of Array.isArray(m && m.dienstarten) ? m.dienstarten : []) {
    if (!d || typeof d !== "object") continue;
    for (const x of [d.id, d.kurz, d.name]) if (klein(x)) dienstnamen.add(klein(x));
  }
  const zaehl = aktiv.filter((v) => v.regelart === "zaehlregel" && fensterTage(v.parameter.fenster) !== null && Number.isInteger(v.parameter.grenze)
    && (v.parameter.richtung === "mindestens" || v.parameter.richtung === "hoechstens") && klasse(v.parameter.ereignis) !== "")
    .map((v) => ({ v, e: klasse(v.parameter.ereignis), f: fensterSchluessel(v.parameter.fenster), tage: fensterTage(v.parameter.fenster),
      min: v.parameter.richtung === "mindestens", g: v.parameter.grenze }));
  const muster = aktiv.filter((v) => v.regelart === "musterregel" && v.parameter.art === "hoechstensFolge" && Array.isArray(v.parameter.klassen)
    && Number.isInteger(v.parameter.max) && v.parameter.max >= 1)
    .map((v) => {
      const danach = v.parameter.danachFrei === undefined ? 0 : Number(v.parameter.danachFrei);
      return { v, klassen: klassenListe(v.parameter.klassen, klasse), max: v.parameter.max, danach,
        danachOk: Number.isInteger(danach) && danach >= 0, frei: freiKlasse(v.parameter, klasse) };
    });
  const verboten = aktiv.filter((v) => v.regelart === "musterregel" && v.parameter.art === "verbotenFolge"
    && Array.isArray(v.parameter.von) && Array.isArray(v.parameter.dann))
    .map((v) => {
      const abstand = v.parameter.abstandTage === undefined ? 1 : Number(v.parameter.abstandTage);
      return { v, von: klassenListe(v.parameter.von, klasse), dann: klassenListe(v.parameter.dann, klasse), abstand };
    })
    .filter((x) => x.von.length && x.dann.length && Number.isInteger(x.abstand) && x.abstand >= 1);
  const montag = aktiv.filter((v) => v.regelart === "musterregel" && v.parameter.art === "montagFrei" && Array.isArray(v.parameter.klassen))
    .map((v) => ({ v, klassen: klassenListe(v.parameter.klassen, klasse), frei: freiKlasse(v.parameter, klasse) }))
    .filter((x) => x.klassen.length);
  const bloecke = aktiv.filter((v) => v.regelart === "blockregel" && Array.isArray(v.parameter.wochentage))
    .map((v) => {
      const wt = v.parameter.wochentage;
      if (wt.length < 2 || wt.some((x) => !Number.isInteger(x) || x < 0 || x > 6)) return null;
      const gruppen = new Map();
      const gObj = v.parameter.gruppen;
      if (gObj && typeof gObj === "object" && !Array.isArray(gObj)) {
        for (const k of Object.keys(gObj)) {
          const kk = klasse(k), gv = klein(gObj[k]);
          if (kk && gv) gruppen.set(kk, gv);
        }
      }
      return { v, tage: new Set(wt), gruppen, frei: freiKlasse(v.parameter, klasse) };
    })
    .filter(Boolean);

  const aus = [];
  const melde = (liste, ursache) => {
    if (aus.length >= KONFLIKTE_MAX || !gleichzeitig(liste)) return;
    const n = nachgebend(liste);
    aus.push({ ids: liste.map((v) => String(v.id)), namen: liste.map((v) => String(v.name)), ursache, nachgeben: n ? String(n.id) : null,
      weg: n ? `Nachgeben müsste „${n.name}“ (nach Grundlage, Stärke und Priorität): deaktivieren oder die Grenze ändern.`
        : "Beide Seiten sind gleichrangig. Die Leitung entscheidet, welche Vorgabe geändert oder deaktiviert wird." });
  };

  for (const a of zaehl) {
    if (!a.min) continue;
    for (const b of zaehl) if (!b.min && a.e === b.e && a.f === b.f && a.g > b.g)
      melde([a.v, b.v], `Verlangt werden mindestens ${a.g}, erlaubt sind höchstens ${b.g} im selben Zeitraum.`);
    for (const x of muster) {
      if (!x.klassen.includes(a.e)) continue;
      const n = x.max, block = n + Math.max(1, Number(x.v.parameter.danachFrei) || 0);
      const moeglich = Math.floor(a.tage / block) * n + Math.min(a.tage % block, n);
      if (a.g > moeglich) melde([a.v, x.v], `Verlangt werden mindestens ${a.g} in ${a.tage} Tagen; die Folgenregel lässt höchstens ${moeglich} zu.`);
    }
    for (const vf of verboten) {
      if (!vf.von.includes(a.e) || !vf.dann.includes(a.e)) continue;
      const moeglich = maxMitAbstand(a.tage, vf.abstand);
      if (a.g > moeglich) melde([a.v, vf.v], `Verlangt werden mindestens ${a.g} in ${a.tage} Tagen; die verbotene Folge (Abstand ${vf.abstand}) lässt höchstens ${moeglich} zu.`);
    }
  }
  /* 3: je Zeitraum die höchste Mindestzahl jedes Ereignisses; die größten zuerst, bis die Tage nicht reichen (kleinste Menge). */
  for (const f of new Set(zaehl.map((z) => z.f))) {
    const je = new Map();
    for (const z of zaehl) if (z.min && z.f === f && z.g <= z.tage && (!je.has(z.e) || je.get(z.e).g < z.g)) je.set(z.e, z);
    const menge = [];
    let summe = 0;
    for (const z of [...je.values()].sort((a, b) => b.g - a.g)) {
      menge.push(z); summe += z.g;
      if (summe > z.tage) { melde(menge.map((x) => x.v), `Zusammen werden mindestens ${summe} Tage verlangt; der Zeitraum hat höchstens ${z.tage}.`); break; }
    }
  }
  /* 4: direkte Kollision von verbotenFolge / hoechstensFolge mit blockregel derselben Kalenderwoche. */
  for (const vf of verboten) {
    const selbst = vf.von.filter((c) => vf.dann.includes(c));
    if (!selbst.length) continue;
    for (const b of bloecke) {
      if (![...b.tage].some((w) => b.tage.has(w + vf.abstand))) continue;
      const kollidiert = selbst.some((c) => {
        const mitglieder = blockGruppeMitglieder(b, c, dienstnamen);
        return mitglieder !== null && mitglieder.every((x) => vf.von.includes(x) && vf.dann.includes(x));
      });
      if (kollidiert) melde([vf.v, b.v], `Die verbotene Folge (Abstand ${vf.abstand}) widerspricht der Blockregel auf denselben Wochentagen.`);
    }
  }
  for (const h of muster) {
    for (const b of bloecke) {
      if (maxFolgeInWoche(b.tage) <= h.max) continue;
      const kollidiert = h.klassen.some((c) => {
        const mitglieder = blockGruppeMitglieder(b, c, dienstnamen);
        return mitglieder !== null && mitglieder.every((x) => h.klassen.includes(x));
      });
      if (kollidiert) melde([h.v, b.v], `Die Blockregel verlangt mehr als ${h.max} gleiche Tage in Folge; die Folgenregel verbietet diese Blocklänge.`);
    }
  }
  /* 5: verbotenFolge verbietet genau die Freiklasse, die hoechstensFolge oder montagFrei erzwingt. */
  for (const vf of verboten) {
    for (const h of muster) {
      if (!h.danachOk || h.danach < 1 || h.klassen.includes(h.frei) || vf.abstand > h.danach) continue;
      if (vf.dann.includes(h.frei) && h.klassen.some((c) => vf.von.includes(c)))
        melde([vf.v, h.v], `Die verbotene Folge verbietet die Freiklasse „${h.frei}“, die die Folgenregel nach dem Block verlangt.`);
    }
    for (const mf of montag) {
      if ((vf.abstand !== 1 && vf.abstand !== 2) || !vf.dann.includes(mf.frei)) continue;
      if (mf.klassen.some((c) => vf.von.includes(c)))
        melde([vf.v, mf.v], `Die verbotene Folge verbietet die Freiklasse „${mf.frei}“, die „Montag frei“ am Montag verlangt.`);
    }
  }
  /* 6: doppelte hoechstensFolge / montagFrei (und gekreuzt) mit unvereinbaren Freiklassen. */
  for (let i = 0; i < muster.length; i++) {
    const a = muster[i];
    if (!a.danachOk || a.danach < 1) continue;
    for (let j = i + 1; j < muster.length; j++) {
      const b = muster[j];
      if (!b.danachOk || b.danach < 1 || a.frei === b.frei) continue;
      if (a.klassen.some((c) => b.klassen.includes(c)) && !b.klassen.includes(a.frei) && !a.klassen.includes(b.frei))
        melde([a.v, b.v], `Beide Folgenregeln verlangen nach demselben Dienst unterschiedliche Freiklassen („${a.frei}“ und „${b.frei}“).`);
    }
    for (const mf of montag) {
      if (a.frei === mf.frei || a.klassen.includes(mf.frei)) continue;
      if (a.klassen.some((c) => mf.klassen.includes(c)))
        melde([a.v, mf.v], `Die Folgenregel verlangt nach demselben Dienst „${a.frei}“, „Montag frei“ verlangt „${mf.frei}“.`);
    }
  }
  for (let i = 0; i < montag.length; i++) {
    const a = montag[i];
    for (let j = i + 1; j < montag.length; j++) {
      const b = montag[j];
      if (a.frei !== b.frei && a.klassen.some((c) => b.klassen.includes(c)))
        melde([a.v, b.v], `Beide „Montag frei“-Regeln verlangen nach demselben Dienst unterschiedliche Freiklassen („${a.frei}“ und „${b.frei}“).`);
    }
  }
  return aus;
}
