/* ==========================================================================
   REGEL-KONFLIKTE ERKLÄREN (F17, E-19) — Vorgabe gegen Vorgabe

   Die Ursachen einzelner Besetzungslücken nennt engine/luckenursache.mjs. Hier
   steht, welche AKTIVEN Vorgaben nicht zugleich erfüllbar sind (als kleinste
   Menge), und welche nachgeben müsste. Gerechnet, ohne Sprachmodell.

   Sicher unerfüllbar (kein Plan erfüllt alle zugleich; bei Monaten: auch 31 Tage):
     1. Zählregeln: „mindestens a“ gegen „höchstens b“ desselben Ereignisses, a > b.
     2. Zählregel „mindestens a“ gegen Musterregel „höchstens n in Folge“ oder „verbotenFolge“ (Selbstverbot).
     3. Mindestzahlen verschiedener Ereignisse, zusammen mehr als der Zeitraum Tage hat.
     4. Zählregel „mindestens a“ zusammen mit „blockregel“ und „verbotenFolge“ / „hoechstensFolge“,
        sobald die gesperrten vollständigen Wochenblöcke weniger als a Tage zulassen (kleinste Dreiermenge).

   Bedingte Parameter-/Folgewidersprüche (unvereinbar, sobald die gemeinsame Dienstart bzw. das Muster eingeteilt wird):
     5. Musterregel „verbotenFolge“ gegen „hoechstensFolge“ (max === 1, danachFrei >= 1) / „montagFrei“ (abstandTage 1 oder 2).
     6. Doppelte „hoechstensFolge“ (gleiches max, beide danachFrei >= 1), doppelte „montagFrei“ sowie
        „montagFrei“ gegen „hoechstensFolge“ (max === 1, danachFrei >= 1) mit widersprüchlicher Freiklasse.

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

const ganzZahl = (x) => typeof x === "number" && Number.isInteger(x);

/** Höchste Zahl Tage in `tage` Tagen bei „hoechstensFolge“ (max + Pause von mindestens 1 Tag). */
function maxFolge(tage, h) {
  const n = h.max, block = n + Math.max(1, h.danachOk ? h.danach : 0);
  return Math.floor(tage / block) * n + Math.min(tage % block, n);
}

/** Kleinste Zahl Tage in `tage` Tagen, die in vollständigen Wochenblöcken von `tageSet` liegen (alle 7 Startwochentage). */
function minBlockTage(tage, tageSet) {
  let min = Infinity;
  for (let s = 0; s < 7; s++) {
    let gesperrt = 0;
    for (let mo = -s; mo < tage; mo += 7) {
      let imFenster = 0;
      for (const w of tageSet) {
        const idx = mo + w;
        if (idx >= 0 && idx < tage) imFenster++;
      }
      if (imFenster === tageSet.size) gesperrt += imFenster;
    }
    if (gesperrt < min) min = gesperrt;
  }
  return min;
}

/** Alle Klassen, die in einer Blockregel denselben Block-Wert wie `c` erzwingen; null bei Freiklasse oder möglicher Ausweich-Dienstart. */
function blockGruppeMitglieder(b, c, dienstnamen) {
  if (c === b.frei) return null;
  if (!b.gruppen.has(c)) return [c];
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
  const zaehl = aktiv.filter((v) => v.regelart === "zaehlregel" && fensterTage(v.parameter.fenster) !== null && ganzZahl(v.parameter.grenze)
    && (v.parameter.richtung === "mindestens" || v.parameter.richtung === "hoechstens") && klasse(v.parameter.ereignis) !== "")
    .map((v) => ({ v, e: klasse(v.parameter.ereignis), f: fensterSchluessel(v.parameter.fenster), tage: fensterTage(v.parameter.fenster),
      min: v.parameter.richtung === "mindestens", g: v.parameter.grenze }));
  const muster = aktiv.filter((v) => v.regelart === "musterregel" && v.parameter.art === "hoechstensFolge" && Array.isArray(v.parameter.klassen)
    && ganzZahl(v.parameter.max) && v.parameter.max >= 1)
    .map((v) => {
      const danach = v.parameter.danachFrei === undefined ? 0 : v.parameter.danachFrei;
      const danachOk = ganzZahl(danach) && danach >= 0;
      return { v, klassen: klassenListe(v.parameter.klassen, klasse), max: v.parameter.max, danach: danachOk ? danach : 0,
        danachOk, frei: freiKlasse(v.parameter, klasse) };
    });
  const verboten = aktiv.filter((v) => v.regelart === "musterregel" && v.parameter.art === "verbotenFolge"
    && Array.isArray(v.parameter.von) && Array.isArray(v.parameter.dann))
    .map((v) => {
      const abstand = v.parameter.abstandTage === undefined ? 1 : v.parameter.abstandTage;
      return { v, von: klassenListe(v.parameter.von, klasse), dann: klassenListe(v.parameter.dann, klasse), abstand };
    })
    .filter((x) => x.von.length && x.dann.length && ganzZahl(x.abstand) && x.abstand >= 1);
  const montag = aktiv.filter((v) => v.regelart === "musterregel" && v.parameter.art === "montagFrei" && Array.isArray(v.parameter.klassen))
    .map((v) => ({ v, klassen: klassenListe(v.parameter.klassen, klasse), frei: freiKlasse(v.parameter, klasse) }))
    .filter((x) => x.klassen.length);
  const bloecke = aktiv.filter((v) => v.regelart === "blockregel" && Array.isArray(v.parameter.wochentage))
    .map((v) => {
      const wt = v.parameter.wochentage;
      if (wt.length < 2 || wt.some((x) => !ganzZahl(x) || x < 0 || x > 6)) return null;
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

  const vorgabeId = (v) => (v?.id !== undefined && v?.id !== null ? String(v.id) : "");
  const vorgabeName = (v) => {
    if (typeof v?.name === "string" && v.name.trim()) return v.name.trim();
    if (v?.id !== undefined && v?.id !== null && String(v.id).trim()) return String(v.id).trim();
    return "Regel";
  };
  const aus = [];
  const melde = (liste, ursache) => {
    if (aus.length >= KONFLIKTE_MAX || !gleichzeitig(liste)) return;
    const n = nachgebend(liste);
    aus.push({ ids: liste.map(vorgabeId), namen: liste.map(vorgabeName), ursache, nachgeben: n && n.id !== undefined && n.id !== null ? String(n.id) : null,
      weg: n ? `Nachgeben müsste „${vorgabeName(n)}“ (nach Grundlage, Stärke und Priorität): deaktivieren oder die Grenze ändern.`
        : "Beide Seiten sind gleichrangig. Die Leitung entscheidet, welche Vorgabe geändert oder deaktiviert wird." });
  };

  for (const a of zaehl) {
    if (!a.min) continue;
    for (const b of zaehl) if (!b.min && a.e === b.e && a.f === b.f && a.g > b.g)
      melde([a.v, b.v], `Verlangt werden mindestens ${a.g}, erlaubt sind höchstens ${b.g} im selben Zeitraum.`);
    for (const x of muster) {
      if (!x.klassen.includes(a.e)) continue;
      const moeglich = maxFolge(a.tage, x);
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
  /* 4: sicher unerfüllbare Dreiermenge aus zaehlregel (mindestens), blockregel und verbotenFolge / hoechstensFolge. */
  for (const z of zaehl) {
    if (!z.min || z.g < 1 || z.g > z.tage) continue;
    for (const vf of verboten) {
      if (!vf.von.includes(z.e) || !vf.dann.includes(z.e) || z.g > maxMitAbstand(z.tage, vf.abstand)) continue;
      for (const b of bloecke) {
        if (![...b.tage].some((w) => b.tage.has(w + vf.abstand))) continue;
        const mitglieder = blockGruppeMitglieder(b, z.e, dienstnamen);
        if (mitglieder === null || !mitglieder.every((x) => vf.von.includes(x) && vf.dann.includes(x))) continue;
        const gesperrt = minBlockTage(z.tage, b.tage);
        if (gesperrt > 0 && z.g > z.tage - gesperrt)
          melde([z.v, vf.v, b.v], `Verlangt werden mindestens ${z.g} in ${z.tage} Tagen; Blockregel und verbotene Folge (Abstand ${vf.abstand}) lassen höchstens ${z.tage - gesperrt} zu.`);
      }
    }
    for (const h of muster) {
      if (!h.klassen.includes(z.e) || z.g > maxFolge(z.tage, h)) continue;
      for (const b of bloecke) {
        if (maxFolgeInWoche(b.tage) <= h.max) continue;
        const mitglieder = blockGruppeMitglieder(b, z.e, dienstnamen);
        if (mitglieder === null || !mitglieder.every((x) => h.klassen.includes(x))) continue;
        const gesperrt = minBlockTage(z.tage, b.tage);
        if (gesperrt > 0 && z.g > z.tage - gesperrt)
          melde([z.v, h.v, b.v], `Verlangt werden mindestens ${z.g} in ${z.tage} Tagen; Blockregel und Folgenregel (höchstens ${h.max} in Folge) lassen höchstens ${z.tage - gesperrt} zu.`);
      }
    }
  }
  /* 5: bedingter Folgewiderspruch — verbotenFolge verbietet die von hoechstensFolge (max === 1) oder montagFrei erzwungene Freiklasse. */
  for (const vf of verboten) {
    for (const h of muster) {
      if (h.max !== 1 || !h.danachOk || h.danach < 1 || h.klassen.includes(h.frei) || vf.abstand > h.danach) continue;
      if (vf.dann.includes(h.frei) && h.klassen.some((c) => vf.von.includes(c)))
        melde([vf.v, h.v], `Die verbotene Folge verbietet die Freiklasse „${h.frei}“, die die Folgenregel nach dem Block verlangt.`);
    }
    for (const mf of montag) {
      /* montagFrei greift nur, wenn Samstag (Abstand 2) UND Sonntag (Abstand 1) eine Klasse aus `klassen` tragen. */
      if ((vf.abstand !== 1 && vf.abstand !== 2) || !vf.dann.includes(mf.frei)) continue;
      if (mf.klassen.some((c) => vf.von.includes(c)))
        melde([vf.v, mf.v], `Die verbotene Folge verbietet die Freiklasse „${mf.frei}“, die „Montag frei“ am Montag verlangt.`);
    }
  }
  /* 6: bedingter Parameterwiderspruch — doppelte hoechstensFolge (gleiches max), montagFrei vs. hoechstensFolge (max === 1) und doppelte montagFrei. */
  for (let i = 0; i < muster.length; i++) {
    const a = muster[i];
    if (!a.danachOk || a.danach < 1) continue;
    for (let j = i + 1; j < muster.length; j++) {
      const b = muster[j];
      if (a.max !== b.max || !b.danachOk || b.danach < 1 || a.frei === b.frei) continue;
      if (a.klassen.some((c) => b.klassen.includes(c)) && !b.klassen.includes(a.frei) && !a.klassen.includes(b.frei))
        melde([a.v, b.v], `Beide Folgenregeln verlangen nach demselben Dienst unterschiedliche Freiklassen („${a.frei}“ und „${b.frei}“).`);
    }
    for (const mf of montag) {
      if (a.max !== 1 || a.frei === mf.frei || a.klassen.includes(mf.frei)) continue;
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

const F17_KENNUNG_MUSTER = /^[A-Za-z0-9\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u00FF_.:+-]{1,64}$/u;
const F17_ZAHL_MUSTER = /(?<!\d)\d+(?:[.,]\d+)?/g;
const F17_WERT_BETRAG_MAX = 1_000_000;
const F17_TAG_RE = /^\d{4}-\d{2}-\d{2}$/;
export const F17_FAKTEN_MAX = 120;

const f17IstTag = (s) => typeof s === "string" && F17_TAG_RE.test(s)
  && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
  && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

/**
 * Liefert die unpersönlichen, deterministischen Fakten (`kennzahl.wert` und `regel.art`)
 * für 54-F17 (Regel-Konflikterklärung) direkt aus `vorgabenKonflikte(m)`.
 * Mit `zeitraum` werden nur aktive Vorgaben betrachtet, deren Gültigkeit `[zeitraum.von, zeitraum.bis]` schneidet.
 * `nachId` entsteht ausschließlich aus den aktiven Vorgaben innerhalb `VORGABEN_BETRACHTET`.
 * Stimmt in den zulässigen Zahlenwerten mit `konfliktZahlenMenge` in `server/funktionen/regel-erklaerer.mjs` überein.
 * @param {any} m Betrieb in Rollensicht
 * @param {{ von?: string, bis?: string } | null} [zeitraum]
 * @returns {Array<{ feld: "kennzahl.wert" | "regel.art", ref: string, wert: number | string }>}
 */
export function regelKonflikteFakten(m, zeitraum = null) {
  let hatZeitraum = false;
  if (zeitraum !== null && zeitraum !== undefined) {
    if (!zeitraum || typeof zeitraum !== "object" || !f17IstTag(zeitraum.von) || !f17IstTag(zeitraum.bis) || zeitraum.bis < zeitraum.von) {
      return [{ feld: "kennzahl.wert", ref: "konflikte.anzahl", wert: 0 }];
    }
    hatZeitraum = true;
  }
  const alleAktiv = (Array.isArray(m && m.vorgaben) ? m.vorgaben : [])
    .filter((v) => v && v.status === "aktiv" && v.parameter)
    .slice(0, VORGABEN_BETRACHTET);
  const aktiv = hatZeitraum
    ? alleAktiv.filter((v) => {
      const ab = typeof v.gueltigAb === "string" && v.gueltigAb ? v.gueltigAb : "0000-00-00";
      const bis = typeof v.gueltigBis === "string" && v.gueltigBis ? v.gueltigBis : "9999-99-99";
      return ab <= zeitraum.bis && bis >= zeitraum.von;
    })
    : alleAktiv;
  const konflikte = vorgabenKonflikte(m && typeof m === "object" ? { ...m, vorgaben: aktiv } : m);
  /** @type {Array<{ feld: "kennzahl.wert" | "regel.art", ref: string, wert: number | string }>} */
  const fakten = [{ feld: "kennzahl.wert", ref: "konflikte.anzahl", wert: konflikte.length }];
  if (!konflikte.length) return fakten;
  const nachId = new Map();
  for (const v of aktiv) {
    if (v && typeof v === "object" && v.id !== undefined && v.id !== null) {
      const id = String(v.id);
      if (!nachId.has(id)) nachId.set(id, v);
    }
  }
  const geseheneRegeln = new Set();
  for (let i = 0; i < konflikte.length && fakten.length < F17_FAKTEN_MAX; i++) {
    const k = konflikte[i];
    if (Array.isArray(k.ids)) {
      for (const rohId of k.ids) {
        if (fakten.length >= F17_FAKTEN_MAX) break;
        const id = String(rohId);
        if (geseheneRegeln.has(id) || !F17_KENNUNG_MUSTER.test(id)) continue;
        const v = nachId.get(id);
        if (v && typeof v.regelart === "string" && F17_KENNUNG_MUSTER.test(v.regelart)) {
          geseheneRegeln.add(id);
          fakten.push({ feld: "regel.art", ref: id, wert: v.regelart });
        }
      }
    }
    if (typeof k.ursache === "string" && fakten.length < F17_FAKTEN_MAX) {
      let j = 0;
      for (const treffer of k.ursache.matchAll(F17_ZAHL_MUSTER)) {
        if (fakten.length >= F17_FAKTEN_MAX) break;
        const rohWert = Number(treffer[0].replace(",", "."));
        if (!Number.isFinite(rohWert) || Math.abs(rohWert) > F17_WERT_BETRAG_MAX) continue;
        const wert = Object.is(rohWert, -0) ? 0 : rohWert;
        fakten.push({ feld: "kennzahl.wert", ref: `konflikt.${i}.wert.${j++}`, wert });
      }
    }
  }
  return fakten;
}
