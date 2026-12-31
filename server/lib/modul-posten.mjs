/* ==========================================================================
   MODUL POSTEN — Objektbezogene Posten (WP-19, Strang A, Datenmodell)

   Nach der Entscheidungsmatrix (Empfehlungen, vorläufig bis zur
   Nutzerentscheidung):
     P1 a  Eigener Datensatz Objekt → Posten (Betriebsfeld `objekte`),
           optional mit Standortbezug. Je Posten die Sollbesetzung je
           Dienstart und die verlangten Qualifikationen.
     P2 a  Einteilung auf Posten je Tag als eigene Ebene (Betriebsfeld
           `postenPlan`, Schlüssel „personId|Tag" → Posten). Die
           Posten-Dienstarten des Bestands (posten:true/quelle) bleiben
           unverändert (G10 a).
     P3 a  Fehlende Qualifikation und Unterbesetzung eines Postens sind ein
           Hinweis (vorläufige Registerregeln POSTEN-QUAL-01 und
           POSTEN-BESETZUNG-01), nie eine Sperre. Ob die Sachkunde nach
           § 34a GewO für einen Posten verlangt ist, entscheidet der Betrieb
           mit der Qualifikation, die er dem Posten zuweist.

   Postenwechsel innerhalb eines Dienstes (WP-19.1, Betreiberentscheidung
   2026-11-26; Invarianten W1–W13 in docs/acc45/WP19-MODULPLAN.md § 18):
   Der Wert eines Eintrags im Postenplan ist entweder eine Posten-Kennung
   (ganzer Dienst, Bestand unverändert) oder eine Liste zeitlich eindeutig
   abgegrenzter Abschnitte [{ posten }, { ab: "HH:MM", posten }, …]: der
   erste beginnt mit Dienstbeginn, jeder weitere mit `ab`, jeder endet mit
   dem nächsten `ab` bzw. dem Dienstende. Gleicher Schlüssel „Person|Tag“,
   kein neues Feld, keine Migration. Bewertet wird gegen Beginn und Ende
   der Dienstart; was sich nicht eindeutig zuordnen lässt, ist „nicht
   bewertbar“ und zählt nie als besetzt (fail-closed).

   Beide Datenfelder stehen im Positivkatalog (server/lib/sicht.mjs).
   Befunde nur bei aktivem Modul. Rein: keine Ablage, keine Uhr.
   ========================================================================== */
import { modulAktiv, modulNurLesen, BRANCHENMODULE } from "./branchenmodule.mjs";
import { REGELN_BRANCHEN, alsEinteilungsBefund } from "./branchenkatalog.mjs";
import { inLuecke } from "./beschaeftigung.mjs";
import { geteilteAbschnitte } from "./schutzpruefung.mjs";

export const POSTEN_GRENZEN = Object.freeze({ objekte: 500, postenJeObjekt: 100, planEintraege: 200_000, tageSpanne: 731, sollMax: 99, textMax: 120, idMax: 60,
  /* Postenwechsel: höchstens so viele Abschnitte je Person und Tag (W13). */
  abschnitte: 8 });
/** Rollen, die einen Postenwechsel anlegen oder ändern (W3): Leitung und Planung, nicht Demo. */
export const POSTENWECHSEL_ROLLEN = Object.freeze(["leitung", "planer"]);

/** Felder eines Postens. `alleinarbeit` (P4) und der Verweis auf die Gefährdungsbeurteilung sind Sachangaben, keine Personendaten. */
const POSTEN_FELDER = Object.freeze(["id", "name", "soll", "qualifikationen", "alleinarbeit", "gefaehrdungsbeurteilung", "einheitId"]);
/** Felder eines Objekts; `einheitId` (E-1, 2026-12-03): Einheitenzuordnung für das Wachbuch (Posten-Zuordnung geht vor). */
const OBJEKT_FELDER = Object.freeze(["id", "name", "standortId", "posten", "einheitId"]);

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const liste = (w) => (Array.isArray(w) ? w.filter((x) => x && typeof x === "object") : []);
const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const ECHTER_TAG_CACHE = new Map();
const echterTag = (s) => {
  if (typeof s !== "string") return false;
  const hit = ECHTER_TAG_CACHE.get(s);
  if (hit !== undefined) return hit;
  let ok = false;
  if (TAG.test(s)) {
    const t = new Date(`${s}T12:00:00Z`);
    ok = !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === s;
  }
  if (ECHTER_TAG_CACHE.size > 4096) ECHTER_TAG_CACHE.clear();
  ECHTER_TAG_CACHE.set(s, ok);
  return ok;
};
/** Liegt der Tag im plausiblen Bereich (zwei Jahre vor und nach heute)? */
const imFenster = (s, jetzt = Date.now()) => Math.abs(new Date(`${s}T12:00:00Z`).getTime() - jetzt) <= POSTEN_GRENZEN.tageSpanne * 86400000 + 43200000;
const idOk = (s) => typeof s === "string" && s.trim().length >= 1 && s.length <= POSTEN_GRENZEN.idMax;
const idSchluessel = (id) => (typeof id === "string" ? (id.trim().length >= 1 ? id : null) : typeof id === "number" && Number.isFinite(id) ? String(id) : null);
const UHRZEIT = /^([01]\d|2[0-3]):[0-5]\d$/;
const minuten = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
const uhr = (n) => { const x = ((n % 1440) + 1440) % 1440; return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`; };
const TAG_PLUS_CACHE = new Map();
const tagPlus = (s, n) => {
  const k = `${s}|${n}`;
  const hit = TAG_PLUS_CACHE.get(k);
  if (hit !== undefined) return hit;
  const v = new Date(new Date(`${s}T12:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);
  if (TAG_PLUS_CACHE.size > 4096) TAG_PLUS_CACHE.clear();
  TAG_PLUS_CACHE.set(k, v);
  return v;
};
/** Dauer eines Bereitschaftsfensters in Minuten (über Mitternacht erlaubt, gleich = 0; ohne Importzyklus zu modul-bereitschaftsdienst.mjs). */
const bereitschaftDauer = (beginn, ende) => {
  if (typeof beginn !== "string" || typeof ende !== "string" || !UHRZEIT.test(beginn) || !UHRZEIT.test(ende)) return 0;
  return (minuten(ende) - minuten(beginn) + 1440) % 1440;
};
const personNichtImDienst = (p, d) => {
  if (p.eintritt === null || p.eintritt === "") return true;
  if (typeof p.eintritt === "string" && p.eintritt && d < p.eintritt) return true;
  if (typeof p.austritt === "string" && p.austritt && d > p.austritt) return true;
  if (inLuecke(p, d)) return true;
  return p.status === "gesperrt" || p.status === "archiviert" || p.status === "inaktiv";
};
/** Zeitabschnitte einer Dienstart in Minuten ab Mitternacht (geteilte Dienste ohne Pause/Lücke; null bei fehlenden/ungültigen Zeiten). */
function dienstAbschnitte(da) {
  if (!istObjekt(da)) return null;
  const g = geteilteAbschnitte(da);
  if (g) return "abschnitte" in g ? g.abschnitte.map((a) => [a.von, a.bis]) : null;
  if (typeof da.start !== "string" || typeof da.ende !== "string" || !UHRZEIT.test(da.start) || !UHRZEIT.test(da.ende)) return null;
  const s = minuten(da.start);
  let e = minuten(da.ende);
  if (e <= s) e += 1440;
  return [[s, e]];
}

/**
 * Form eines Postenwechsels (ohne Prüfung, ob die Posten bekannt sind). W1: 2 bis POSTEN_GRENZEN.abschnitte Abschnitte;
 * der erste nur { posten }, jeder weitere genau { ab, posten }; Folgeabschnitt mit anderem Posten; die Zeitpunkte in
 * Dienstreihenfolge, relativ zum ersten Wechsel streng steigend innerhalb von 24 Stunden (auch über Mitternacht eindeutig).
 * @param {any} w
 * @returns {string | null}
 */
function wechselFehler(w) {
  if (!Array.isArray(w)) return "Postenplan: der Posten ist eine Kennung oder eine Liste von Abschnitten.";
  if (w.length < 2) return "Postenwechsel: mindestens zwei Abschnitte (ein Posten für den ganzen Dienst ist eine Kennung).";
  if (w.length > POSTEN_GRENZEN.abschnitte) return `Postenwechsel: höchstens ${POSTEN_GRENZEN.abschnitte} Abschnitte je Person und Tag.`;
  let erster = -1, vorher = -1;
  for (let i = 0; i < w.length; i += 1) {
    const a = w[i];
    if (!istObjekt(a)) return "Postenwechsel: jeder Abschnitt ist ein Datensatz.";
    const keys = Object.keys(a);
    const ok = i === 0 ? (keys.length === 1 && keys[0] === "posten")
      : (keys.length === 2 && ((keys[0] === "ab" && keys[1] === "posten") || (keys[0] === "posten" && keys[1] === "ab")));
    if (!ok) return i === 0
      ? "Postenwechsel: der erste Abschnitt beginnt mit dem Dienst und hat nur einen Posten."
      : "Postenwechsel: jeder weitere Abschnitt hat genau Beginn (ab) und Posten.";
    if (!idOk(a.posten)) return "Postenwechsel: der Posten ist eine Kennung.";
    if (i > 0 && a.posten === w[i - 1].posten) return "Postenwechsel: ein Wechsel führt auf einen anderen Posten.";
    if (i === 0) continue;
    if (typeof a.ab !== "string" || !UHRZEIT.test(a.ab)) return "Postenwechsel: Beginn als Uhrzeit HH:MM.";
    const m = minuten(a.ab);
    if (erster < 0) { erster = m; vorher = 0; continue; }
    const rel = (m - erster + 1440) % 1440;
    if (rel <= vorher) return "Postenwechsel: die Wechsel stehen in zeitlicher Reihenfolge, jeder Zeitpunkt nur einmal.";
    vorher = rel;
  }
  return null;
}

/**
 * Die Abschnitte eines Eintrags: Kennung → ein Abschnitt (ab: null); gültige Liste → Kopie; sonst null (unlesbar, W5).
 * @param {any} wert
 * @returns {{ posten: string, ab: string | null }[] | null}
 */
export function postenAbschnitte(wert) {
  if (typeof wert === "string") return idOk(wert) ? [{ posten: wert, ab: null }] : null;
  if (wechselFehler(wert)) return null;
  return wert.map((a, i) => ({ posten: a.posten, ab: i === 0 ? null : a.ab }));
}

/**
 * Textform eines Eintrags im Postenplan für die Berichtigung über den Ausnahmeweg (Art. 16 DSGVO, R2 posten):
 * Kennung → „po1“; Postenwechsel → „po1; 14:00 po2; 18:00 po1“ (erster Abschnitt ohne Uhrzeit, jeder weitere
 * „HH:MM Kennung“). Unlesbar (W5) → null. Rein.
 * @param {any} wert
 * @returns {string | null}
 */
export function postenWertText(wert) {
  const a = postenAbschnitte(wert);
  if (!a) return null;
  return a.map((x, i) => (i === 0 ? x.posten : `${x.ab} ${x.posten}`)).join("; ");
}

/**
 * Umkehrung von postenWertText: „po1“ → "po1"; „po1; 14:00 po2“ → [{ posten: "po1" }, { ab: "14:00", posten: "po2" }].
 * Liefert den Wert nur, wenn er die Form des Postenplans hat (Kennung ohne Leerraum oder gültiger Wechsel nach
 * wechselFehler); sonst null. Ob die Posten im Betrieb bekannt sind und der Wechsel zum Dienst passt, prüft das nicht
 * (Wertschema der Registry und PW-4 auf dem Server). Rein.
 * @param {any} text
 * @returns {string | { posten: string, ab?: string }[] | null}
 */
export function postenWertAusText(text) {
  if (typeof text !== "string") return null;
  const teile = text.split(";").map((t) => t.trim());
  if (teile.some((t) => !t)) return null;
  const kennung = (t) => idOk(t) && !/\s/.test(t);
  if (teile.length === 1) return kennung(teile[0]) ? teile[0] : null;
  if (!kennung(teile[0])) return null;
  /** @type {{ posten: string, ab?: string }[]} */
  const aus = [{ posten: teile[0] }];
  for (const t of teile.slice(1)) {
    const z = /^(\d{2}:\d{2})\s+(\S+)$/.exec(t);
    if (!z) return null;
    aus.push({ ab: z[1], posten: z[2] });
  }
  return wechselFehler(aus) ? null : aus;
}

/** Alle Posten-Kennungen eines Eintrags (ohne Doppelte); unlesbar → keine. @param {any} wert @returns {string[]} */
export function postenIdsVon(wert) {
  const a = postenAbschnitte(wert);
  return a ? [...new Set(a.map((x) => x.posten))] : [];
}

/** Dienstart aus dem Betrieb (mit Zeiten), wenn `da` selbst keine trägt. */
const dienstartVon = (m, da) => {
  if (istObjekt(da) && typeof da.start === "string") return da;
  const id = istObjekt(da) ? da.id : da;
  return liste(m && m.dienstarten).find((x) => x.id === id) || null;
};

/**
 * Zeitfenster eines Dienstes in Minuten: Beginn ab Mitternacht und Dauer (bei einem geteilten Dienst bis zum Ende des
 * zweiten Abschnitts). Ohne gültige Zeiten null.
 * @param {any} da
 * @returns {{ start: number, dauer: number } | null}
 */
export function dienstFenster(da) {
  if (!istObjekt(da) || typeof da.start !== "string" || typeof da.ende !== "string" || !UHRZEIT.test(da.start) || !UHRZEIT.test(da.ende)) return null;
  const s = minuten(da.start);
  let e = minuten(da.ende); if (e <= s) e += 1440;
  const z = da.zweiterAbschnitt;
  if (istObjekt(z)) {
    if (typeof z.start !== "string" || typeof z.ende !== "string" || !UHRZEIT.test(z.start) || !UHRZEIT.test(z.ende)) return null;
    let s2 = minuten(z.start); if (s2 < s) s2 += 1440;
    let e2 = minuten(z.ende); if (e2 <= s2) e2 += 1440;
    if (s2 < e) return null;
    e = e2;
  }
  return { start: s, dauer: e - s };
}

/**
 * Zeiträume eines Eintrags im Dienst in Minuten ab Dienstbeginn (W5). Kennung: der ganze Dienst (ohne Dienstzeiten ein
 * Einheitsfenster). Wechsel: nur mit gültigem Fenster bis 24 Stunden und jedem `ab` echt innerhalb des Dienstes, in
 * Reihenfolge; sonst null (nicht bewertbar).
 * @param {any} wert
 * @param {any} da Dienstart mit start/ende
 * @returns {{ posten: string, von: number, bis: number }[] | null}
 */
export function postenZeitraeume(wert, da) {
  const a = postenAbschnitte(wert);
  if (!a) return null;
  const f = dienstFenster(da);
  if (a.length === 1) return [{ posten: a[0].posten, von: 0, bis: f ? f.dauer : 1 }];
  if (!f || f.dauer > 1440) return null;
  const aus = [];
  let von = 0;
  for (let i = 0; i < a.length; i += 1) {
    const bis = i + 1 < a.length ? (minuten(/** @type {string} */ (a[i + 1].ab)) - f.start + 1440) % 1440 : f.dauer;
    if (bis <= von || bis > f.dauer) return null;
    aus.push({ posten: a[i].posten, von, bis });
    von = bis;
  }
  return aus;
}

/**
 * Prüft die Objekte samt Posten. Leer oder fehlend ist in Ordnung.
 * @param {any} objekte
 * @returns {string | null}
 */
export function pruefeObjekte(objekte) {
  if (objekte === undefined || objekte === null) return null;
  if (!Array.isArray(objekte)) return "Objekte: erwartet wird eine Liste.";
  if (objekte.length > POSTEN_GRENZEN.objekte) return `Objekte: höchstens ${POSTEN_GRENZEN.objekte}.`;
  const ids = new Set();
  const neu = (id, wo) => { if (ids.has(id)) return `${wo}: Kennung „${String(id).slice(0, 30)}" kommt doppelt vor.`; ids.add(id); return null; };
  for (const o of objekte) {
    if (!istObjekt(o)) return "Objekt: erwartet wird ein Datensatz.";
    const wo = `Objekt ${String(o.name || o.id || "").slice(0, 40)}`.trim();
    if (Object.keys(o).some((k) => !OBJEKT_FELDER.includes(k))) return `${wo}: unbekannte Felder.`;
    if (!idOk(o.id)) return `${wo}: Kennung fehlt oder ist zu lang.`;
    if (typeof o.name !== "string" || !o.name.trim() || o.name.length > POSTEN_GRENZEN.textMax) return `${wo}: Name fehlt oder ist zu lang.`;
    if (o.standortId !== undefined && o.standortId !== null && !idOk(o.standortId)) return `${wo}: Standort ungültig.`;
    if (o.einheitId !== undefined && o.einheitId !== null && !idOk(o.einheitId)) return `${wo}: Einheit ungültig.`;
    const d = neu(o.id, wo); if (d) return d;
    if (!Array.isArray(o.posten)) return `${wo}: Posten als Liste erwartet.`;
    if (o.posten.length > POSTEN_GRENZEN.postenJeObjekt) return `${wo}: höchstens ${POSTEN_GRENZEN.postenJeObjekt} Posten.`;
    for (const p of o.posten) {
      if (!istObjekt(p)) return `${wo}: Posten erwartet einen Datensatz.`;
      const pw = `${wo}, Posten ${String(p.name || p.id || "").slice(0, 40)}`;
      if (Object.keys(p).some((k) => !POSTEN_FELDER.includes(k))) return `${pw}: unbekannte Felder.`;
      if (p.alleinarbeit !== undefined && typeof p.alleinarbeit !== "boolean") return `${pw}: Alleinarbeit ist ja oder nein.`;
      if (p.gefaehrdungsbeurteilung !== undefined
        && (typeof p.gefaehrdungsbeurteilung !== "string" || p.gefaehrdungsbeurteilung.length > POSTEN_GRENZEN.textMax))
        return `${pw}: Verweis auf die Gefährdungsbeurteilung ist ein Text mit höchstens ${POSTEN_GRENZEN.textMax} Zeichen.`;
      if (!idOk(p.id)) return `${pw}: Kennung fehlt oder ist zu lang.`;
      if (p.einheitId !== undefined && p.einheitId !== null && !idOk(p.einheitId)) return `${pw}: Einheit ungültig.`;
      if (typeof p.name !== "string" || !p.name.trim() || p.name.length > POSTEN_GRENZEN.textMax) return `${pw}: Name fehlt oder ist zu lang.`;
      const dp = neu(p.id, pw); if (dp) return dp;
      if (p.soll !== undefined && p.soll !== null) {
        if (!istObjekt(p.soll)) return `${pw}: Sollbesetzung je Dienstart erwartet.`;
        for (const [k, n] of Object.entries(p.soll))
          if (k.length > 12 || !Number.isInteger(n) || n < 0 || n > POSTEN_GRENZEN.sollMax)
            return `${pw}: Sollbesetzung ist eine ganze Zahl von 0 bis ${POSTEN_GRENZEN.sollMax}.`;
      }
      if (p.qualifikationen !== undefined && p.qualifikationen !== null
        && (!Array.isArray(p.qualifikationen) || p.qualifikationen.length > 50 || p.qualifikationen.some((q) => !idOk(q))))
        return `${pw}: Qualifikationen als Liste von Kennungen erwartet.`;
    }
  }
  return null;
}

/** Verweise der Objekte und Posten auf Einheiten (E-1) und Standorte: nur auf Einträge des Betriebs. Rein. @param {any} m @returns {string | null} */
function objektEinheitenVerweis(m) {
  const einheiten = new Set((Array.isArray(m && m.einheiten) ? m.einheiten : []).filter(istObjekt).map((e) => idSchluessel(e.id)).filter((x) => x !== null));
  const standorte = Array.isArray(m && m.standorte)
    ? new Set(m.standorte.filter(istObjekt).map((s) => idSchluessel(s.id)).filter((x) => x !== null))
    : null;
  for (const o of Array.isArray(m && m.objekte) ? m.objekte : []) {
    if (!istObjekt(o)) continue;
    const wo = `Objekt ${String(o.name || o.id || "").slice(0, 40)}`.trim();
    if (o.standortId !== undefined && o.standortId !== null && standorte) {
      const sid = idSchluessel(o.standortId);
      if (sid === null || !standorte.has(sid)) return `${wo}: Standort unbekannt.`;
    }
    if (o.einheitId !== undefined && o.einheitId !== null) {
      const oid = idSchluessel(o.einheitId);
      if (oid === null || !einheiten.has(oid)) return `${wo}: Einheit unbekannt.`;
    }
    for (const p of Array.isArray(o.posten) ? o.posten : [])
      if (istObjekt(p) && p.einheitId !== undefined && p.einheitId !== null) {
        const pid = idSchluessel(p.einheitId);
        if (pid === null || !einheiten.has(pid)) return `${wo}, Posten ${String(p.name || p.id || "").slice(0, 40)}: Einheit unbekannt.`;
      }
  }
  return null;
}

/**
 * Löschschutz der Einheiten (E-1, wie rotationEinheitenSchutz): keine Einheit entfernen, der ein Objekt oder Posten zugeordnet ist —
 * erst die Zuordnung lösen. Die Objekte zählen aus der Übermittlung (sonst aus dem gespeicherten Stand). Rein.
 * @param {any} neuM @param {any} altM
 * @returns {{ grund?: string }}
 */
export function objektEinheitenSchutz(neuM, altM) {
  if (!istObjekt(neuM) || !Array.isArray(neuM.einheiten) || !istObjekt(altM) || !Array.isArray(altM.einheiten)) return {};
  const bleibt = new Set(neuM.einheiten.filter(istObjekt).map((e) => idSchluessel(e.id)).filter((x) => x !== null));
  const objekte = Array.isArray(neuM.objekte) ? neuM.objekte : Array.isArray(altM.objekte) ? altM.objekte : [];
  const verweise = (id) => objekte.filter(istObjekt).reduce((n, o) => n + (idSchluessel(o.einheitId) === id ? 1 : 0)
    + (Array.isArray(o.posten) ? o.posten.filter((p) => istObjekt(p) && idSchluessel(p.einheitId) === id).length : 0), 0);
  for (const e of altM.einheiten.filter(istObjekt)) {
    const id = idSchluessel(e.id);
    if (id === null || bleibt.has(id)) continue;
    const n = verweise(id);
    if (n) return { grund: `Einheit ${String(e.name || e.id).slice(0, 60)}: ${n === 1 ? "Ein Objekt oder Posten ist" : `${n} Objekte oder Posten sind`} ihr zugeordnet — erst die Zuordnung lösen.` };
  }
  return {};
}

/**
 * Prüft die Einteilung auf Posten ({ "personId|Tag": postenId }). Mit `alt`
 * werden nur neue oder geänderte Einträge streng geprüft (Altbestand blockiert nicht).
 * @param {any} plan
 * @param {any} [alt]
 * @param {Set<string> | null} [bekannt] Kennungen der Posten des Betriebs: neue oder geänderte Einträge müssen darauf zeigen
 * @returns {string | null}
 */
export function pruefePostenPlan(plan, alt, bekannt = null) {
  if (plan === undefined || plan === null) return null;
  if (!istObjekt(plan)) return "Postenplan: erwartet wird { \"Person|Tag\": Posten }.";
  const schluessel = Object.keys(plan);
  if (schluessel.length > POSTEN_GRENZEN.planEintraege) return `Postenplan: höchstens ${POSTEN_GRENZEN.planEintraege} Einträge.`;
  const vorher = istObjekt(alt) ? alt : {};
  for (const k of schluessel) {
    /* Altbestand nach Wert (ein Postenwechsel ist eine Liste, also nie referenzgleich), W4. */
    if (hat(vorher, k) && (vorher[k] === plan[k] || (Array.isArray(plan[k]) && gleich(vorher[k], plan[k])))) continue;
    const i = k.lastIndexOf("|");
    if (i < 1 || i > POSTEN_GRENZEN.idMax || !k.slice(0, i).trim() || !echterTag(k.slice(i + 1))) return "Postenplan: Schlüssel haben die Form „Person|JJJJ-MM-TT“.";
    if (!imFenster(k.slice(i + 1))) return "Postenplan: der Tag liegt mehr als zwei Jahre von heute entfernt.";
    if (Array.isArray(plan[k])) {
      const f = wechselFehler(plan[k]);
      if (f) return f;
    } else if (!idOk(plan[k])) return "Postenplan: der Posten ist eine Kennung.";
    if (bekannt) for (const p of postenIdsVon(plan[k]))
      if (!bekannt.has(p)) return `Postenplan: den Posten „${String(p).slice(0, 30)}“ gibt es im Betrieb nicht.`;
  }
  return null;
}

/** Alle Posten eines Betriebs nach Kennung. @param {any} m @returns {Map<string, { objekt: any, posten: any }>} */
export function postenIndex(m) {
  const ix = new Map();
  const objs = Array.isArray(m && m.objekte) ? m.objekte : [];
  for (let i = 0; i < objs.length; i += 1) {
    const o = objs[i];
    if (!istObjekt(o) || !Array.isArray(o.posten)) continue;
    const ps = o.posten;
    for (let j = 0; j < ps.length; j += 1) {
      const p = ps[j];
      if (istObjekt(p) && idSchluessel(p.id) !== null) ix.set(p.id, { objekt: o, posten: p });
    }
  }
  return ix;
}

/**
 * Einmaliger Index für Posten-Prüfungen (wie bereitschaftIndex in W67).
 * Nur für unveränderte Bestands-Schnappschüsse verwenden.
 * @param {any} m
 */
export function postenPlanIndex(m) {
  const posten = postenIndex(m);
  const dienstarten = new Map();
  const rawDa = Array.isArray(m && m.dienstarten) ? m.dienstarten : [];
  for (let i = 0; i < rawDa.length; i += 1) {
    const d = rawDa[i];
    if (istObjekt(d)) dienstarten.set(d.id, d);
  }
  const qualifikationen = new Map();
  const rawQ = Array.isArray(m && m.qualifikationen) ? m.qualifikationen : [];
  for (let i = 0; i < rawQ.length; i += 1) {
    const q = rawQ[i];
    if (istObjekt(q)) qualifikationen.set(q.id, q);
  }
  const stufenMap = new Map();
  const rawS = Array.isArray(m && m.bereitschaftStufen) ? m.bereitschaftStufen : [];
  for (let i = 0; i < rawS.length; i += 1) {
    const s = rawS[i];
    const sid = istObjekt(s) ? idSchluessel(s.id) : null;
    if (sid !== null) stufenMap.set(sid, s);
  }
  const personenMap = new Map();
  const rawP = Array.isArray(m && m.personen) ? m.personen : [];
  for (let i = 0; i < rawP.length; i += 1) {
    const p = rawP[i];
    const pid = istObjekt(p) ? idSchluessel(p.id) : null;
    if (pid !== null) personenMap.set(pid, p);
  }
  const abwesenheiten = new Map();
  const rawA = Array.isArray(m && m.abwesenheiten) ? m.abwesenheiten : [];
  for (let i = 0; i < rawA.length; i += 1) {
    const a = rawA[i];
    const pid = istObjekt(a) ? idSchluessel(a.personId) : null;
    if (pid === null || !echterTag(a.von) || !echterTag(a.bis)) continue;
    let l = abwesenheiten.get(pid);
    if (!l) { l = []; abwesenheiten.set(pid, l); }
    l.push(a);
  }
  const plan = istObjekt(m && m.postenPlan) ? m.postenPlan : null;
  /** @type {Map<string, { unbekannt: number, nichtImDienst: number, abwesend: number }>} */
  const unstimmigkeitenCache = new Map();
  if (plan && Array.isArray(m && m.personen)) {
    for (const k in plan) {
      if (!hat(plan, k)) continue;
      const v = plan[k];
      const single = typeof v === "string" ? (idOk(v) ? v : null) : null;
      const pids = single !== null ? null : postenIdsVon(v);
      if (single === null && !pids.length) continue;
      const sep = k.lastIndexOf("|");
      if (sep <= 0) continue;
      const pid = k.slice(0, sep);
      const d = k.slice(sep + 1);
      if (!idOk(pid) || !echterTag(d)) continue;
      const p = personenMap.get(pid);
      let art = null;
      if (!p) art = "unbekannt";
      else if (personNichtImDienst(p, d)) art = "nichtImDienst";
      else {
        const abws = abwesenheiten.get(pid);
        if (abws) {
          for (let j = 0; j < abws.length; j += 1) {
            if (abws[j].von <= d && abws[j].bis >= d) {
              art = "abwesend";
              break;
            }
          }
        }
      }
      if (!art) continue;
      if (single !== null) {
        const uk = `${d}|${single}`;
        let u = unstimmigkeitenCache.get(uk);
        if (!u) {
          u = { unbekannt: 0, nichtImDienst: 0, abwesend: 0 };
          unstimmigkeitenCache.set(uk, u);
        }
        u[art] += 1;
      } else {
        for (let j = 0; j < pids.length; j += 1) {
          const uk = `${d}|${pids[j]}`;
          let u = unstimmigkeitenCache.get(uk);
          if (!u) {
            u = { unbekannt: 0, nichtImDienst: 0, abwesend: 0 };
            unstimmigkeitenCache.set(uk, u);
          }
          u[art] += 1;
        }
      }
    }
  }
  const bereitschaftPersonen = new Set();
  if (istObjekt(m && m.bereitschaft)) {
    const bd = m.bereitschaft;
    for (const k in bd) {
      if (!hat(bd, k)) continue;
      const sep = k.lastIndexOf("|");
      if (sep > 0 && idOk(k.slice(0, sep))) bereitschaftPersonen.add(k.slice(0, sep));
    }
  }
  return {
    posten,
    dienstarten,
    qualifikationen,
    stufenMap,
    personenMap,
    plan,
    bereitschaftPersonen,
    unstimmigkeitenCache,
    unstimmigkeitBefundCache: new Map(),
    dienstAbschnitteCache: new WeakMap(),
    idSetCache: new WeakMap(),
    besetzungCache: new WeakMap(),
    besetzungBefundCache: new WeakMap(),
    wechselCache: new WeakMap(),
    zeitraeumeCache: new WeakMap(),
    rbCache: new Map(),
    qualRegelCache: new Map(),
    qualEvalCache: new Map(),
    qualMissingCache: new Map(),
  };
}

/**
 * Besetzung je Posten in einem Dienst an einem Tag, zeitanteilig ohne Doppelzählung (W6): Jede Person zählt zu jedem
 * Zeitpunkt auf höchstens einem Posten. Je Posten: `ist` = wer zum knappsten Zeitpunkt da ist (Reihenfolge der Personen),
 * `min` = deren Zahl, `alle` = wer irgendwann im Dienst auf dem Posten ist, `einzeln` = es gibt einen Zeitpunkt mit genau
 * einer Person, `abschnitte` = Teilzeiträume aus Postenwechseln (HH:MM). Nicht bewertbare Einträge (W5) zählen auf keinem
 * Posten; sie stehen in `nichtBewertbar` (Person, betroffene Posten). Aufwand: ein Durchlauf über die Personen, je Posten
 * ein Sortieren der Zeitgrenzen.
 * @param {any} m
 * @param {string} datum
 * @param {any} da Dienstart oder deren Kennung
 * @param {any[]} personenImDienst
 */
export function postenBesetzung(m, datum, da, personenImDienst, zeitraeumeCache = null) {
  const dienst = dienstartVon(m, da);
  const f = dienstFenster(dienst);
  const ende = f ? f.dauer : 1;
  const dienstId = dienst && dienst.id !== undefined ? dienst.id : (istObjekt(da) ? da.id : da);
  const plan = istObjekt(m && m.postenPlan) ? m.postenPlan : null;
  /** @type {Map<string, { person: any, rang: number, von: number, bis: number, teil: boolean }[]>} */
  const segmente = new Map();
  /** @type {Map<string, boolean>} */
  const hatTeilMap = new Map();
  let pIdx = 0;
  const nichtBewertbar = [];
  if (plan && echterTag(datum) && Array.isArray(personenImDienst)) {
    for (let i = 0; i < personenImDienst.length; i += 1) {
      const x = personenImDienst[i];
      if (!istObjekt(x) || idSchluessel(x.id) === null) continue;
      const pk = `${x.id}|${datum}`;
      if (!hat(plan, pk)) continue;
      const w = plan[pk];
      if (w === undefined) continue;
      const rang = pIdx++;
      if (typeof w === "string") {
        if (!idOk(w)) { nichtBewertbar.push({ person: x.id, posten: [] }); continue; }
        let l = segmente.get(w);
        const e = { person: x.id, rang, von: 0, bis: ende, teil: false };
        if (l) l.push(e); else { segmente.set(w, [e]); hatTeilMap.set(w, false); }
        continue;
      }
      let z;
      if (zeitraeumeCache && Array.isArray(w)) {
        let byDienst = zeitraeumeCache.get(w);
        if (!byDienst) { byDienst = new Map(); zeitraeumeCache.set(w, byDienst); }
        z = byDienst.get(dienstId);
        if (z === undefined) { z = postenZeitraeume(w, dienst); byDienst.set(dienstId, z); }
      } else {
        z = postenZeitraeume(w, dienst);
      }
      if (!z) { nichtBewertbar.push({ person: x.id, posten: postenIdsVon(w) }); continue; }
      const teil = z.length > 1;
      for (let j = 0; j < z.length; j += 1) {
        const s = z[j];
        const bis = s.bis < ende ? s.bis : ende;
        let l = segmente.get(s.posten);
        const e = { person: x.id, rang, von: s.von, bis, teil };
        if (l) { l.push(e); if (teil) hatTeilMap.set(s.posten, true); }
        else { segmente.set(s.posten, [e]); hatTeilMap.set(s.posten, teil); }
      }
    }
  }
  /** @type {Map<string, { ist: any[], min: number, alle: any[], einzeln: boolean, abschnitte: { person: any, von: string, bis: string }[] }>} */
  const aus = new Map();
  for (const [posten, segs] of segmente) {
    if (!hatTeilMap.get(posten)) {
      /* Schneller Exaktpfad: kein Postenwechsel auf diesem Posten — jeder Abschnitt deckt [0, ende). */
      const ist = [];
      const seen = segs.length > 8 ? new Set() : null;
      for (let i = 0; i < segs.length; i += 1) {
        const pid = segs[i].person;
        if (seen) {
          if (seen.has(pid)) continue;
          seen.add(pid);
          ist.push(pid);
        } else {
          let dup = false;
          for (let j = 0; j < ist.length; j += 1) if (ist[j] === pid) { dup = true; break; }
          if (!dup) ist.push(pid);
        }
      }
      aus.set(posten, { ist, min: ist.length, alle: ist.slice(), einzeln: ist.length === 1, abschnitte: [] });
      continue;
    }
    const gRaw = [0, ende];
    const delta = new Map();
    for (let i = 0; i < segs.length; i += 1) {
      const s = segs[i];
      if (s.von >= 0 && s.von <= ende) gRaw.push(s.von);
      if (s.bis >= 0 && s.bis <= ende) gRaw.push(s.bis);
      delta.set(s.von, (delta.get(s.von) || 0) + 1);
      delta.set(s.bis, (delta.get(s.bis) || 0) - 1);
    }
    gRaw.sort((a, b) => a - b);
    let gLen = 1;
    for (let i = 1; i < gRaw.length; i += 1) {
      if (gRaw[i] !== gRaw[gLen - 1]) gRaw[gLen++] = gRaw[i];
    }
    let n = 0, min = Infinity, wo = 0, einzeln = false;
    for (let i = 0; i + 1 < gLen; i += 1) {
      n += delta.get(gRaw[i]) || 0;
      if (n < min) { min = n; wo = gRaw[i]; }
      if (n === 1) einzeln = true;
    }
    const istSet = new Map();
    const alleSet = new Map();
    const teilSegs = [];
    for (let i = 0; i < segs.length; i += 1) {
      const s = segs[i];
      if (!alleSet.has(s.person)) alleSet.set(s.person, s.rang);
      if (s.von <= wo && s.bis > wo && !istSet.has(s.person)) istSet.set(s.person, s.rang);
      if (s.teil) teilSegs.push(s);
    }
    const ist = [...istSet.keys()];
    const alle = [...alleSet.keys()];
    teilSegs.sort((a, b) => a.von - b.von || a.rang - b.rang);
    const fStart = /** @type {any} */ (f).start;
    const abschnitte = new Array(teilSegs.length);
    for (let i = 0; i < teilSegs.length; i += 1) {
      const s = teilSegs[i];
      abschnitte[i] = { person: s.person, von: uhr(fStart + s.von), bis: uhr(fStart + s.bis) };
    }
    aus.set(posten, { ist, min: ist.length, alle, einzeln, abschnitte });
  }
  return { nachPosten: aus, nichtBewertbar };
}

/**
 * Soll und Ist je Posten für einen Dienst an einem Tag. Nur Posten mit Soll
 * in diesem Dienst; Ist zählt, wer im Dienst ist und auf den Posten
 * eingeteilt wurde — beim Postenwechsel zum knappsten Zeitpunkt (W6). Nicht
 * bewertbare Wechsel stehen je Posten in `nichtBewertbar` und zählen nicht.
 * @param {any} m
 * @param {string} datum
 * @param {string} dienstId
 * @param {any[]} personenImDienst
 */
export function postenLage(m, datum, dienstId, personenImDienst) {
  const aus = [];
  const { nachPosten, nichtBewertbar } = postenBesetzung(m, datum, dienstId, personenImDienst);
  for (const o of liste(m && m.objekte)) for (const p of liste(o.posten)) {
    const soll = p.soll && Number.isInteger(p.soll[dienstId]) ? p.soll[dienstId] : 0;
    if (soll <= 0) continue;
    const b = nachPosten.get(p.id);
    const ist = b ? b.ist : [];
    const offen = nichtBewertbar.filter((x) => x.posten.includes(p.id)).map((x) => x.person);
    aus.push({ posten: p.id, name: p.name, objekt: o.name, soll, ist, fehlt: Math.max(0, soll - ist.length),
      alleinarbeitHinweis: alleinarbeitHinweis(p, b && b.einzeln ? 1 : ist.length),
      ...(b && b.abschnitte.length ? { istGesamt: b.alle, abschnitte: b.abschnitte } : {}),
      ...(offen.length ? { nichtBewertbar: offen } : {}) });
  }
  return aus;
}

/**
 * P4: Hinweis bei Einzelbesetzung eines Alleinarbeitspostens. Er verweist auf die Gefährdungsbeurteilung des Betriebs;
 * er nennt keine Person und sagt nichts über technische Schutzmittel zu (keine Pauschalbehauptung).
 * @param {any} posten
 * @param {number} anzahl Personen, die auf dem Posten eingeteilt sind
 * @returns {string | null}
 */
export function alleinarbeitHinweis(posten, anzahl) {
  if (!posten || posten.alleinarbeit !== true || anzahl !== 1) return null;
  const ref = typeof posten.gefaehrdungsbeurteilung === "string" && posten.gefaehrdungsbeurteilung.trim()
    ? ` (Verweis: ${posten.gefaehrdungsbeurteilung.trim().slice(0, POSTEN_GRENZEN.textMax)})` : "";
  return `Alleinarbeit: eine Person allein auf dem Posten. Schutzanforderungen laut Gefährdungsbeurteilung des Betriebs prüfen${ref}.`;
}

const REGEL_CACHE = new Map();
const regelNach = (id) => {
  let r = REGEL_CACHE.get(id);
  if (!r) {
    r = REGELN_BRANCHEN.find((x) => x.id === id);
    if (!r) throw new Error(`${id} fehlt im Branchenkatalog.`);
    REGEL_CACHE.set(id, r);
  }
  return r;
};

/**
 * Zählt Einteilungen in `postenPlan` für einen Posten am Tag `d`, deren
 * Person unbekannt (gelöscht), nicht im Dienst (inLuecke/archiviert/inaktiv/ausgetreten)
 * oder am Tag `d` abwesend ist. Ohne Personenliste oder ohne `postenPlan`
 * nur Nullen. Liefert bewusst keine Namen, Kennungen oder Abwesenheitsarten.
 * Bei Postenwechsel zählt die Person je betroffenem Posten höchstens einmal.
 * @param {any} m
 * @param {string} d
 * @param {string} postenId
 * @param {ReturnType<typeof postenPlanIndex> | null} [index]
 * @returns {{ unbekannt: number, nichtImDienst: number, abwesend: number }}
 */
export function postenPlanUnstimmigkeiten(m, d, postenId, index = null) {
  const pidZiel = idSchluessel(postenId);
  if (pidZiel === null) return { unbekannt: 0, nichtImDienst: 0, abwesend: 0 };
  if (index) {
    if (!index.plan || !echterTag(d) || !Array.isArray(m && m.personen)) return { unbekannt: 0, nichtImDienst: 0, abwesend: 0 };
    return index.unstimmigkeitenCache.get(`${d}|${pidZiel}`) || { unbekannt: 0, nichtImDienst: 0, abwesend: 0 };
  }
  const aus = { unbekannt: 0, nichtImDienst: 0, abwesend: 0 };
  if (!m || !istObjekt(m.postenPlan) || !echterTag(d) || !Array.isArray(m.personen)) return aus;
  const personen = new Map();
  for (const p of liste(m.personen)) {
    const pid = idSchluessel(p.id);
    if (pid !== null) personen.set(pid, p);
  }
  const abwesend = new Set();
  for (const a of liste(m.abwesenheiten)) {
    const pid = idSchluessel(a.personId);
    if (pid !== null && echterTag(a.von) && echterTag(a.bis) && a.von <= d && a.bis >= d)
      abwesend.add(pid);
  }
  const suffix = `|${d}`;
  for (const [k, v] of Object.entries(m.postenPlan)) {
    if (!k.endsWith(suffix)) continue;
    const pids = postenIdsVon(v);
    if (!pids.includes(pidZiel)) continue;
    const pid = k.slice(0, -suffix.length);
    if (!idOk(pid)) continue;
    const p = personen.get(pid);
    if (!p) aus.unbekannt += 1;
    else if (personNichtImDienst(p, d)) aus.nichtImDienst += 1;
    else if (abwesend.has(pid)) aus.abwesend += 1;
  }
  return aus;
}

/** Zeitabschnitte (in Minuten ab Mitternacht) je Posten-Eintrag, geschnitten mit den Dienstabschnitten (ohne Lücke geteilter Dienste). */
function postenFensterListe(wert, dienst, fenster, eintrag) {
  if (!fenster) return null;
  if (!Array.isArray(wert)) return fenster;
  const zr = postenZeitraeume(wert, dienst);
  const f = dienstFenster(dienst);
  if (!zr || !f) return fenster;
  const aus = [];
  for (let i = 0; i < zr.length; i += 1) {
    const s = zr[i];
    if (s.posten !== eintrag.posten.id) continue;
    const sv = f.start + s.von;
    const sb = f.start + s.bis;
    for (let j = 0; j < fenster.length; j += 1) {
      const av = Math.max(sv, fenster[j][0]);
      const ab = Math.min(sb, fenster[j][1]);
      if (ab > av) aus.push([av, ab]);
    }
  }
  return aus;
}

function postenBereitschaftAuswerten(m, dienst, d, person, wert, bekanntPosten, { module = BRANCHENMODULE, index = null } = {}) {
  if (!bekanntPosten.length || !istObjekt(m.bereitschaft) || !modulAktiv(m, "bereitschaftsdienst", module)) return [];
  const pid = String(person.id);
  if (index && !index.bereitschaftPersonen.has(pid)) return [];
  const tags = [tagPlus(d, -1), d];
  const k0 = `${pid}|${tags[0]}`;
  const k1 = `${pid}|${tags[1]}`;
  const eintraege = [hat(m.bereitschaft, k0) ? m.bereitschaft[k0] : undefined, hat(m.bereitschaft, k1) ? m.bereitschaft[k1] : undefined];
  if (!istObjekt(eintraege[0]) && !istObjekt(eintraege[1])) return [];
  let fenster;
  if (index && istObjekt(dienst)) {
    fenster = index.dienstAbschnitteCache.get(dienst);
    if (fenster === undefined) {
      fenster = dienstAbschnitte(dienst);
      index.dienstAbschnitteCache.set(dienst, fenster);
    }
  } else {
    fenster = dienstAbschnitte(dienst);
  }
  const stufen = index ? index.stufenMap : new Map(liste(m.bereitschaftStufen).map((s) => [String(s.id), s]));
  const rb = regelNach("POSTEN-BESETZUNG-01");
  const aus = [];
  for (let pi = 0; pi < bekanntPosten.length; pi += 1) {
    const eintrag = bekanntPosten[pi];
    const wo = `Posten ${eintrag.posten.name} (${eintrag.objekt.name})`;
    const pFenster = postenFensterListe(wert, dienst, fenster, eintrag);
    for (let ti = 0; ti < 2; ti += 1) {
      const vortag = ti === 0;
      const offset = vortag ? -1440 : 0;
      const e = eintraege[ti];
      if (!istObjekt(e) || typeof e.beginn !== "string" || typeof e.ende !== "string" || !UHRZEIT.test(e.beginn) || !UHRZEIT.test(e.ende)) continue;
      const dauer = bereitschaftDauer(e.beginn, e.ende);
      if (dauer <= 0) continue;
      const bVon = offset + minuten(e.beginn);
      const bBis = bVon + dauer;
      if (vortag && bBis <= 0) continue;
      const stufe = e.stufe !== undefined && e.stufe !== null ? stufen.get(String(e.stufe)) : null;
      const art = stufe && stufe.art === "rufbereitschaft" ? "Rufbereitschaft"
        : stufe && stufe.art === "bereitschaft" ? "Bereitschaftsdienst" : "Bereitschaftseintrag (Stufe unbekannt)";
      if (!pFenster) {
        const f = alsEinteilungsBefund(rb, { zustand: "offen",
          text: `${wo}: ${art} ${e.beginn}–${e.ende}${vortag ? " (Vortag)" : ""} am selben Tag — zeitliche Überschneidung nicht bewertbar (Dienstzeiten fehlen)` });
        if (f) aus.push(f);
        continue;
      }
      if (!pFenster.some(([v, bis]) => Math.min(bis, bBis) > Math.max(v, bVon))) continue;
      const f = alsEinteilungsBefund(rb, { zustand: stufe ? "verletzt" : "offen",
        text: `${wo}: zeitliche Überschneidung mit ${art} (${e.beginn}–${e.ende}${vortag ? ", Vortag" : ""}) — bitte prüfen` });
      if (f) aus.push(f);
    }
  }
  return aus;
}

/**
 * Kreuzprüfung Posten ↔ Bereitschaftsdienst am selben Tag `d` (inkl.
 * über Mitternacht laufender Bereitschaft vom Vortag mit Offset -1440 min).
 * Nur wenn beide Module aktiv sind; erzeugt ausschließlich nicht-blockierende
 * Hinweise (nie Sperren, keine Personennamen, keine erfundenen Grenzwerte).
 * @param {any} m
 * @param {any} da
 * @param {string} d
 * @param {any} person
 * @param {{ module?: readonly any[], index?: ReturnType<typeof postenPlanIndex> | null }} [o]
 */
export function postenBereitschaftBefunde(m, da, d, person, { module = BRANCHENMODULE, index = null } = {}) {
  if (!m || !istObjekt(person) || idSchluessel(person.id) === null || !da || !echterTag(d)
    || !modulAktiv(m, "posten", module) || !modulAktiv(m, "bereitschaftsdienst", module)) return [];
  if (!istObjekt(m.bereitschaft)) return [];
  const plan = index ? index.plan : (istObjekt(m.postenPlan) ? m.postenPlan : null);
  const pk = `${person.id}|${d}`;
  const wert = plan && hat(plan, pk) ? plan[pk] : undefined;
  if (wert === undefined) return [];
  const ix = index ? index.posten : postenIndex(m);
  const pids = postenIdsVon(wert);
  const bekanntPosten = [];
  for (let i = 0; i < pids.length; i += 1) {
    const e = ix.get(pids[i]);
    if (e) bekanntPosten.push(e);
  }
  if (!bekanntPosten.length) return [];
  const daId = istObjekt(da) ? da.id : da;
  const dienst = istObjekt(da) && typeof da.start === "string"
    ? da
    : (index ? (index.dienstarten.get(daId) || null) : dienstartVon(m, da));
  return postenBereitschaftAuswerten(m, dienst, d, person, wert, bekanntPosten, { module, index });
}

function unstimmigkeitBefundText(wo, d, u) {
  const teile = [];
  if (u.unbekannt) teile.push(u.unbekannt === 1 ? "1 unbekannte Person" : `${u.unbekannt} unbekannte Personen`);
  if (u.nichtImDienst) teile.push(u.nichtImDienst === 1 ? "1 Person nicht im Dienst" : `${u.nichtImDienst} Personen nicht im Dienst`);
  if (u.abwesend) teile.push(u.abwesend === 1 ? "1 abwesende Person" : `${u.abwesend} abwesende Personen`);
  return teile.length ? `${wo}: ${teile.join(", ")} im Postenplan am ${d} — bitte prüfen` : null;
}

/**
 * Befunde zur Einteilung einer Person auf einen Posten: Unterbesetzung des
 * Postens und fehlende Qualifikation der Person. Inaktives Modul → keine.
 * @param {any} m
 * @param {{ id: any, start?: string, ende?: string, zweiterAbschnitt?: any }} da Dienstart
 * @param {string} d Tag
 * @param {any} person die geprüfte Person
 * @param {any[]} personen alle im Dienst (mit der geprüften)
 * @param {{ auswerten: (r: any, k: any) => any, qualGueltig: (m: any, p: any, qid: string, heute: string) => boolean, heute: string, module?: readonly any[], index?: ReturnType<typeof postenPlanIndex> | null }} o
 */
export function postenBefunde(m, da, d, person, personen, { auswerten, qualGueltig, heute, module = BRANCHENMODULE, index = null } = /** @type {any} */ ({})) {
  if (!istObjekt(person) || idSchluessel(person.id) === null || !da || !echterTag(d) || !modulAktiv(m, "posten", module)) return [];
  const plan = index ? index.plan : (istObjekt(m && m.postenPlan) ? m.postenPlan : null);
  const pk = `${person.id}|${d}`;
  const wert = plan && hat(plan, pk) ? plan[pk] : undefined;
  if (wert === undefined) return [];
  const ix = index ? index.posten : postenIndex(m);
  const daId = istObjekt(da) ? da.id : da;
  const sollVon = (e) => (e && istObjekt(e.posten.soll) && hat(e.posten.soll, daId) && Number.isInteger(e.posten.soll[daId]) ? e.posten.soll[daId] : 0);
  const dienst = istObjekt(da) && typeof da.start === "string"
    ? da
    : (index ? (index.dienstarten.get(daId) || null) : dienstartVon(m, da));
  let eigeneOk;
  let pids;
  if (typeof wert === "string") {
    eigeneOk = idOk(wert);
    pids = eigeneOk ? [wert] : [];
  } else if (index && Array.isArray(wert)) {
    let byDienst = index.wechselCache.get(wert);
    if (!byDienst) {
      byDienst = new Map();
      index.wechselCache.set(wert, byDienst);
    }
    let hit = byDienst.get(daId);
    if (!hit) {
      hit = { ok: !!postenZeitraeume(wert, dienst), pids: postenIdsVon(wert) };
      byDienst.set(daId, hit);
    }
    eigeneOk = hit.ok;
    pids = hit.pids;
  } else {
    eigeneOk = !!postenZeitraeume(wert, dienst);
    pids = postenIdsVon(wert);
  }
  /* Alle bekannten Posten der Person (für Kreuzprüfung Bereitschaft & Unstimmigkeiten auch ohne Soll)
     sowie die mit Soll in diesem Dienst (für Besetzungs- & Qualifikationsprüfung, W6). */
  const bekanntPosten = [];
  const betroffen = [];
  for (let i = 0; i < pids.length; i += 1) {
    const e = ix.get(pids[i]);
    if (!e) continue;
    bekanntPosten.push(e);
    if (sollVon(e) > 0) betroffen.push(e);
  }
  if (!bekanntPosten.length) return [];
  const aus = [];
  const rbBasis = regelNach("POSTEN-BESETZUNG-01");

  /* Kreuzprüfung Posten ↔ Bereitschaftsdienst (inkl. Vortag-Überhang -1440 min; nur wenn beide Module aktiv sind). */
  const bdBef = postenBereitschaftAuswerten(m, dienst, d, person, wert, bekanntPosten, { module, index });
  for (let i = 0; i < bdBef.length; i += 1) aus.push(bdBef[i]);

  /* Nicht-blockierender Hinweis auf unbekannte, nicht im Dienst befindliche (inLuecke/ausgetreten) oder abwesende Personen im selben Posten. */
  for (let i = 0; i < bekanntPosten.length; i += 1) {
    const eintrag = bekanntPosten[i];
    const wo = `Posten ${eintrag.posten.name} (${eintrag.objekt.name})`;
    if (index) {
      const uk = `${d}|${eintrag.posten.id}`;
      let ub = index.unstimmigkeitBefundCache.get(uk);
      if (ub === undefined) {
        const text = unstimmigkeitBefundText(wo, d, postenPlanUnstimmigkeiten(m, d, eintrag.posten.id, index));
        ub = text ? alsEinteilungsBefund(rbBasis, { zustand: "offen", text }) : null;
        index.unstimmigkeitBefundCache.set(uk, ub);
      }
      if (ub) aus.push(ub);
    } else {
      const text = unstimmigkeitBefundText(wo, d, postenPlanUnstimmigkeiten(m, d, eintrag.posten.id));
      if (text) {
        const f = alsEinteilungsBefund(rbBasis, { zustand: "offen", text });
        if (f) aus.push(f);
      }
    }
  }

  if (!betroffen.length) return aus;
  if (typeof auswerten !== "function" || typeof qualGueltig !== "function") throw new Error("postenBefunde: Auswertung oder Qualifikationsprüfung fehlt.");
  /* W5: Ein Postenwechsel, der sich nicht dem Dienst zuordnen lässt, ist nicht bewertbar — nie „besetzt“, nie still. */
  if (!eigeneOk) {
    for (let i = 0; i < betroffen.length; i += 1) {
      const e = betroffen[i];
      const b = alsEinteilungsBefund({ ...rbBasis, parameter: { anforderungen: [{ art: "anzahl", min: sollVon(e) }] } },
        { zustand: "offen", text: `Posten ${e.posten.name} (${e.objekt.name}): Postenwechsel passt nicht zu den Zeiten des Dienstes — nicht bewertbar` });
      if (b) aus.push(b);
    }
    return aus;
  }
  let besetzungsErgebnis;
  let besCacheKey = null;
  let bBefundMap = null;
  if (index && Array.isArray(personen)) {
    let nachTagDienst = index.besetzungCache.get(personen);
    if (!nachTagDienst) {
      nachTagDienst = new Map();
      index.besetzungCache.set(personen, nachTagDienst);
    }
    besCacheKey = `${d}|${daId}`;
    let idSet = index.idSetCache.get(personen);
    if (!idSet) {
      idSet = new Set();
      for (let i = 0; i < personen.length; i += 1) {
        const x = personen[i];
        if (istObjekt(x)) idSet.add(x.id);
      }
      index.idSetCache.set(personen, idSet);
    }
    let cached = nachTagDienst.get(besCacheKey);
    if (!cached) {
      cached = { idSet, bes: postenBesetzung(m, d, dienst || da, personen, index.zeitraeumeCache) };
      nachTagDienst.set(besCacheKey, cached);
    }
    if (cached.idSet.has(person.id)) {
      besetzungsErgebnis = cached.bes;
      let nachTag = index.besetzungBefundCache.get(personen);
      if (!nachTag) {
        nachTag = new Map();
        index.besetzungBefundCache.set(personen, nachTag);
      }
      bBefundMap = nachTag.get(besCacheKey);
      if (!bBefundMap) {
        bBefundMap = new Map();
        nachTag.set(besCacheKey, bBefundMap);
      }
    } else {
      besetzungsErgebnis = postenBesetzung(m, d, dienst || da, [...liste(personen), person]);
    }
  } else {
    const pListe = liste(personen);
    let hatPerson = false;
    for (let i = 0; i < pListe.length; i += 1) {
      if (pListe[i].id === person.id) { hatPerson = true; break; }
    }
    const mitPerson = hatPerson ? pListe : [...pListe, person];
    besetzungsErgebnis = postenBesetzung(m, d, dienst || da, mitPerson);
  }
  const { nachPosten } = besetzungsErgebnis;
  const rqBasis = regelNach("POSTEN-QUAL-01");
  const qualMap = index ? index.qualifikationen : null;
  const rawQuals = qualMap ? null : liste(m.qualifikationen);
  for (let i = 0; i < betroffen.length; i += 1) {
    const eintrag = betroffen[i];
    const soll = sollVon(eintrag);
    const wo = `Posten ${eintrag.posten.name} (${eintrag.objekt.name})`;
    if (bBefundMap) {
      const bHit = bBefundMap.get(eintrag.posten.id);
      if (bHit && bHit.auswerten === auswerten) {
        if (bHit.befund) aus.push(bHit.befund);
      } else {
        const bes = nachPosten.get(eintrag.posten.id);
        const ist = bes ? bes.ist : [];
        let rb = index.rbCache.get(soll);
        if (!rb) { rb = { ...rbBasis, parameter: { anforderungen: [{ art: "anzahl", min: soll }] } }; index.rbCache.set(soll, rb); }
        const istObjs = new Array(ist.length);
        for (let k = 0; k < ist.length; k += 1) istObjs[k] = { id: ist[k] };
        const eb = auswerten(rb, { personen: istObjs, datum: d });
        let b = null;
        if (eb.status === "verletzt") {
          const zeit = bes && bes.abschnitte.length ? " (knappster Zeitpunkt)" : "";
          b = alsEinteilungsBefund(rb, { ...eb, text: `${wo}: ${ist.length} von ${soll} besetzt${zeit}` });
          if (b) aus.push(b);
        }
        bBefundMap.set(eintrag.posten.id, { auswerten, befund: b });
      }
    } else {
      const bes = nachPosten.get(eintrag.posten.id);
      const ist = bes ? bes.ist : [];
      const rb = { ...rbBasis, parameter: { anforderungen: [{ art: "anzahl", min: soll }] } };
      const istObjs = new Array(ist.length);
      for (let k = 0; k < ist.length; k += 1) istObjs[k] = { id: ist[k] };
      const eb = auswerten(rb, { personen: istObjs, datum: d });
      if (eb.status === "verletzt") {
        const zeit = bes && bes.abschnitte.length ? " (knappster Zeitpunkt)" : "";
        const b = alsEinteilungsBefund(rb, { ...eb, text: `${wo}: ${ist.length} von ${soll} besetzt${zeit}` });
        if (b) aus.push(b);
      }
    }

    const quals = Array.isArray(eintrag.posten.qualifikationen) ? eintrag.posten.qualifikationen : [];
    const istStandardAuswerten = Boolean(index && typeof auswerten === "function" && /** @type {any} */ (auswerten).istStandardRegelpruefung === true);
    for (let j = 0; j < quals.length; j += 1) {
      const qid = quals[j];
      const q = idSchluessel(qid) === null ? null : (qualMap ? qualMap.get(qid) : rawQuals.find((x) => x.id === qid));
      let rq;
      const rk = index ? `${eintrag.posten.id}|${qid}` : "";
      if (index) {
        rq = index.qualRegelCache.get(rk);
        if (!rq) {
          rq = { ...rqBasis, bezeichnung: `Qualifikation für ${wo}`,
            parameter: { anforderungen: [{ art: "anzahlMit", merkmal: `qual:${qid}`, min: 1 }] } };
          index.qualRegelCache.set(rk, rq);
        }
      } else {
        rq = { ...rqBasis, bezeichnung: `Qualifikation für ${wo}`,
          parameter: { anforderungen: [{ art: "anzahlMit", merkmal: `qual:${qid}`, min: 1 }] } };
      }
      if (!q || !echterTag(heute)) {
        if (!q && index) {
          let mb = index.qualMissingCache.get(rk);
          if (mb === undefined) {
            mb = alsEinteilungsBefund(rq, { zustand: "offen", text: `${wo}: Qualifikation „${String(qid).slice(0, 30)}" ist nicht bekannt — nicht bewertbar` });
            index.qualMissingCache.set(rk, mb);
          }
          if (mb) aus.push(mb);
        } else {
          const text = !q
            ? `${wo}: Qualifikation „${String(qid).slice(0, 30)}" ist nicht bekannt — nicht bewertbar`
            : `${wo}: Stichtag ungültig — Qualifikation „${String(q.name || qid).slice(0, 30)}" nicht bewertbar`;
          const b = alsEinteilungsBefund(rq, { zustand: "offen", text });
          if (b) aus.push(b);
        }
        continue;
      }
      const hatQual = !!qualGueltig(m, person, qid, heute);
      if (istStandardAuswerten) {
        const ek = `${rk}|${d}|${hatQual ? 1 : 0}`;
        let eb = index.qualEvalCache.get(ek);
        if (eb === undefined) {
          const merkmale = hatQual ? [`qual:${qid}`] : [];
          const eq = auswerten(rq, { personen: [{ id: person.id, merkmale }], datum: d });
          eb = eq.status === "verletzt"
            ? alsEinteilungsBefund(rq, { ...eq, text: `${q.name} fehlt oder ist abgelaufen — verlangt für ${wo}` })
            : null;
          index.qualEvalCache.set(ek, eb);
        }
        if (eb) aus.push(eb);
      } else {
        const merkmale = hatQual ? [`qual:${qid}`] : [];
        const eq = auswerten(rq, { personen: [{ id: person.id, merkmale }], datum: d });
        if (eq.status === "verletzt") {
          const b = alsEinteilungsBefund(rq, { ...eq, text: `${q.name} fehlt oder ist abgelaufen — verlangt für ${wo}` });
          if (b) aus.push(b);
        }
      }
    }
  }
  return aus;
}

/**
 * Welche Prüfungen von postenZusammen auf dem Ausnahmeweg Art. 16/17 gelten (R2, Betreiberentscheidung 2026-11-30, Option A).
 * Ohne Angabe für `posten`: alle (Vorgabe). Mit Angabe:
 *   bekannt  aus — das Wertschema der Berichtigung prüft gegen den gespeicherten Betrieb (F6), bei Löschung gibt es nichts Neues;
 *   dienst   nur bei einer Berichtigung an — eine berichtigte Abschnittsliste muss zum Dienst passen wie jede andere (PW-4);
 *   waisen   an, solange das Modul nicht nur lesbar ist (Löschweg bei wirkendem Modul über ausnahmeUi: kein entfernter Posten mit
 *            Einteilungen). Nur lesbar (ausgeschaltet) bleibt der dokumentierte Stand: Objekte sind löschbar, ihre Zuordnungen
 *            eigens (docs/acc45/wp19-modul-rest-nachweis.md §2, §2a).
 * Der Schalterstand kommt aus der Übermittlung (nach branchenmoduleZusammen geprüft), Pakete aus dem gespeicherten Betrieb —
 * wie im Nur-Lesen des Modulschreibwegs (modulschreibwege.mjs). Rein.
 * @param {any} neuM übermittelter Betrieb
 * @param {any} altM gespeicherter Betrieb
 * @param {any} ausnahme die Ausnahmeangabe, nur wenn sie `posten` betrifft; sonst undefined
 * @param {readonly any[]} [liste] Registry (Prüfmodus nur in Tests)
 * @returns {{ bekannt: boolean, dienst: boolean, waisen: boolean }}
 */
export function postenAusnahmePruefungen(neuM, altM, ausnahme, liste = BRANCHENMODULE) {
  if (!istObjekt(ausnahme)) return { bekannt: true, dienst: true, waisen: true };
  const alt = istObjekt(altM) ? altM : {};
  const stand = { ...alt, einstellungen: istObjekt(neuM) && istObjekt(neuM.einstellungen) ? neuM.einstellungen : alt.einstellungen };
  return { bekannt: false, dienst: ausnahme.art === "berichtigung", waisen: !modulNurLesen(stand, "posten", liste) };
}

/**
 * Schreibweg: prüft Objekte und Postenplan. Mit `altM` nur Geändertes streng
 * (ein alter fehlerhafter Eintrag blockiert nicht den ganzen Betrieb).
 * @param {any} neuM
 * @param {any} [altM]
 * @param {{ bekannt?: boolean, dienst?: boolean, waisen?: boolean, dienstAm?: (m: any, p: any, d: string) => any }} [o]
 *   bekannt: false auf dem Ausnahmeweg Art. 16/17 (dort prüft das Wertschema der Berichtigung, F6);
 *   dienst: PW-4-Prüfung neuer oder geänderter Wechsel gegen den Dienst (Vorgabe wie `bekannt`). Der Schreibweg schaltet sie
 *   auf dem Ausnahmeweg für eine Berichtigung ein: eine berichtigte Abschnittsliste muss zum Dienst passen wie jede andere (R2);
 *   waisen: ein entfernter Posten darf keine Einteilung zurücklassen (Vorgabe wie `bekannt`). Der Schreibweg schaltet sie auf
 *   dem Ausnahmeweg ein, solange das Modul nicht nur lesbar ist (Löschweg bei wirkendem Modul, ausnahmeUi, R2);
 *   dienstAm: Dienst einer Person an einem Tag (PW-4); ohne diese Funktion keine Dienstprüfung
 * @returns {{ grund?: string }}
 */
export function postenZusammen(neuM, altM, { bekannt = true, dienst = bekannt, waisen = bekannt, dienstAm = undefined } = {}) {
  if (!neuM || typeof neuM !== "object") return {};
  if (!(altM && gleich(neuM.objekte, altM.objekte))) {
    const f = pruefeObjekte(neuM.objekte);
    if (f) return { grund: f };
    const fe = objektEinheitenVerweis(neuM);
    if (fe) return { grund: fe };
  }
  /* Neue oder geänderte Einteilungen müssen auf einen Posten der (neuen) Objekte zeigen; Altbestand blockiert nicht. */
  const f2 = pruefePostenPlan(neuM.postenPlan, altM && altM.postenPlan, bekannt ? new Set(postenIndex(neuM).keys()) : null);
  if (f2) return { grund: f2 };
  /* PW-4: neue oder geänderte Wechsel müssen zum Dienst der Person an dem Tag passen (auf dem Ausnahmeweg nur bei Berichtigung). */
  if (dienst) {
    const f3 = postenWechselImDienst(neuM, altM, dienstAm);
    if (f3) return { grund: f3 };
  }
  /* Ein Posten, der aus den Objekten verschwindet, darf keine Einteilung zurücklassen (verwaiste Einteilung). */
  const planFuerWaisen = istObjekt(neuM.postenPlan) ? neuM.postenPlan : (altM && istObjekt(altM.postenPlan) ? altM.postenPlan : null);
  if (waisen && altM && planFuerWaisen) {
    const jetzt = postenIndex(neuM);
    const entfernt = [...postenIndex(altM).keys()].filter((id) => !jetzt.has(id));
    if (entfernt.length) {
      const weg = new Set(entfernt);
      if (Object.values(planFuerWaisen).some((v) => postenIdsVon(v).some((x) => weg.has(x)))) return { grund: "Postenplan: ein entfernter Posten hat noch Einteilungen — erst die Einteilungen lösen." };
    }
  }
  return {};
}

/**
 * PW-4 (Betreiberentscheidung 2026-11-29): Der Server prüft einen neuen oder geänderten Postenwechsel gegen den Dienst, den die
 * Person an dem Tag hat (nicht nur die Oberfläche). Gilt dieselbe Regel wie in der Oberfläche und in W5: Die Person hat an dem Tag
 * einen Dienst mit bekannten Zeiten (höchstens 24 Stunden), und jeder Wechselzeitpunkt liegt echt innerhalb des Dienstes
 * (nach Beginn, vor Ende; auch über Mitternacht) in Reihenfolge — also `postenZeitraeume`, keine neue Zeitlogik. Die Zeiten sind wie
 * bei den Dienstarten nominale Uhrzeiten (Zeitumstellung: C4 im Nachweis). Unveränderte Einträge (Altdaten) und Einzelkennungen
 * werden nie geprüft; ohne `dienstAm` (Aufrufer ohne Dienststand) wird nichts geprüft. Rein; wirft nie.
 * @param {any} neuM Betrieb nach dem Schreiben (Personen, Schichtfolge, Abweichungen, Dienstarten)
 * @param {any} altM Betrieb davor
 * @param {((m: any, p: any, d: string) => any) | undefined} dienstAm Dienst einer Person an einem Tag (Kennung) oder keiner
 * @returns {string | null}
 */
export function postenWechselImDienst(neuM, altM, dienstAm) {
  if (typeof dienstAm !== "function" || !istObjekt(neuM && neuM.postenPlan)) return null;
  const alt = istObjekt(altM && altM.postenPlan) ? altM.postenPlan : {};
  /* C4 (Aufwand): Personen und Abwesenheiten je Person einmal je Aufruf aufbauen (nur bei Bedarf), nicht je Eintrag durchsuchen.
     Der Dienststand sieht je Person eine flache Sicht des Betriebs, deren Abwesenheiten nur die dieser Person sind (gleiches Ergebnis). */
  /** @type {{ nachId: Map<string, any>, abwNachPerson: Map<string, any[]> } | null} */
  let index = null;
  const sichten = new Map();
  const indexVon = () => {
    if (index) return index;
    const nachId = new Map(), abwNachPerson = new Map();
    for (const x of liste(neuM.personen)) { const id = idSchluessel(x.id); if (id !== null && !nachId.has(id)) nachId.set(id, x); }
    for (const a of liste(neuM.abwesenheiten)) { const id = idSchluessel(a.personId); if (id === null) continue; const l = abwNachPerson.get(id); if (l) l.push(a); else abwNachPerson.set(id, [a]); }
    index = { nachId, abwNachPerson };
    return index;
  };
  const sichtVon = (pid) => {
    let sicht = sichten.get(pid);
    if (!sicht) { sicht = { ...neuM, abwesenheiten: indexVon().abwNachPerson.get(pid) || [] }; sichten.set(pid, sicht); }
    return sicht;
  };
  for (const [k, v] of Object.entries(neuM.postenPlan)) {
    if (!Array.isArray(v) || (hat(alt, k) && gleich(alt[k], v))) continue;
    const i = k.lastIndexOf("|");
    if (i < 1) continue;                                       // Form meldet pruefePostenPlan
    const pid = k.slice(0, i), tag = k.slice(i + 1);
    const person = indexVon().nachId.get(pid);
    let dienst = null;
    try { dienst = person ? dienstAm(sichtVon(pid), person, tag) : null; } catch { dienst = null; }
    if (!dienst) return `Postenwechsel am ${tag}: die Person hat an diesem Tag keinen Dienst.`;
    const da = dienstartVon(neuM, dienst);
    if (!postenZeitraeume(v, da)) {
      const f = dienstFenster(da);
      const z = f && istObjekt(da.zweiterAbschnitt) ? da.zweiterAbschnitt : null;   // geteilter Dienst: beide Abschnitte nennen
      return f && f.dauer <= 1440
        ? `Postenwechsel am ${tag}: die Zeitpunkte liegen nicht innerhalb des Dienstes (${da.start}–${da.ende}${z ? ` · ${z.start}–${z.ende}` : ""} Uhr).`
        : `Postenwechsel am ${tag}: Beginn und Ende des Dienstes sind nicht bekannt — kein Wechsel möglich.`;
    }
  }
  return null;
}

/* ---- Pflege: reine Funktionen für die Oberfläche (nichts wird verändert, Ergebnis wird vom Server noch einmal geprüft) ---- */

/** Nächste freie Kennung „<präfix><n>“. */
const freieId = (belegt, praefix) => { let n = belegt.size + 1; while (belegt.has(`${praefix}${n}`)) n += 1; return `${praefix}${n}`; };
const alleIds = (objekte) => new Set(liste(objekte).flatMap((o) => [o.id, ...liste(o.posten).map((p) => p.id)]));
const einteilungenAuf = (m, postenIds) => (istObjekt(m && m.postenPlan)
  ? Object.values(m.postenPlan).filter((v) => postenIdsVon(v).some((x) => postenIds.has(x))).length : 0);

/** @param {any[]} objekte @param {string} name */
export function objektHinzufuegen(objekte, name) {
  const alt = liste(objekte);
  return [...alt, { id: freieId(alleIds(alt), "o"), name: String(name || "").trim() || "Neues Objekt", posten: [] }];
}
/** @param {any[]} objekte @param {string} objektId @param {string} name */
export function postenHinzufuegen(objekte, objektId, name) {
  const alt = liste(objekte);
  if (!alt.some((o) => o.id === objektId)) return objekte;
  const id = freieId(alleIds(alt), "p");
  return alt.map((o) => (o.id === objektId ? { ...o, posten: [...liste(o.posten), { id, name: String(name || "").trim() || "Neuer Posten", soll: {}, qualifikationen: [] }] } : o));
}
/** Nur diese Felder eines Postens sind änderbar; die Kennung nie. */
const AENDERBAR = Object.freeze(["name", "soll", "qualifikationen", "alleinarbeit", "gefaehrdungsbeurteilung"]);
/** @param {any[]} objekte @param {string} objektId @param {string} postenId @param {Record<string, any>} patch */
export function postenAendern(objekte, objektId, postenId, patch) {
  const nimm = Object.fromEntries(AENDERBAR.filter((k) => istObjekt(patch) && hat(patch, k)).map((k) => [k, patch[k]]));
  return liste(objekte).map((o) => (o.id !== objektId ? o : { ...o, posten: liste(o.posten).map((p) => (p.id === postenId ? { ...p, ...nimm } : p)) }));
}
/** Sollbesetzung eines Dienstes setzen; ohne Zahl entfällt der Eintrag. Ungültiges bleibt stehen (pruefeObjekte meldet es). */
export function sollSetzen(soll, dienstId, n) {
  const neu = { ...(istObjekt(soll) ? soll : {}) };
  if (n === undefined || n === null || (typeof n === "number" && Number.isNaN(n))) delete neu[dienstId];
  else neu[dienstId] = n;
  return neu;
}
/**
 * Entfernt einen Posten — nur ohne Einteilung im Postenplan (sonst bliebe der Plan ohne Posten).
 * @returns {{ objekte: any[] } | { grund: string }}
 */
export function postenEntfernen(m, postenId) {
  const eintrag = postenIndex(m).get(postenId);
  if (!eintrag) return { grund: "Posten unbekannt." };
  const n = einteilungenAuf(m, new Set([postenId]));
  if (n > 0) return { grund: `Der Posten hat noch ${n} Einteilung${n === 1 ? "" : "en"} im Postenplan — erst dort lösen.` };
  return { objekte: liste(m.objekte).map((o) => ({ ...o, posten: liste(o.posten).filter((p) => p.id !== postenId) })) };
}
/** Entfernt ein Objekt samt Posten — nur, wenn keiner seiner Posten eingeteilt ist. */
export function objektEntfernen(m, objektId) {
  const o = liste(m && m.objekte).find((x) => x.id === objektId);
  if (!o) return { grund: "Objekt unbekannt." };
  const n = einteilungenAuf(m, new Set(liste(o.posten).map((p) => p.id)));
  if (n > 0) return { grund: `Auf den Posten des Objekts gibt es noch ${n} Einteilung${n === 1 ? "" : "en"} im Postenplan — erst dort lösen.` };
  return { objekte: liste(m.objekte).filter((x) => x.id !== objektId) };
}

/**
 * Einteilung einer Person an einem Tag auf einen Posten setzen (leer: lösen). Der Server prüft dasselbe noch einmal.
 * @param {any} m
 * @param {string} personId
 * @param {string} tag
 * @param {string | null} postenId
 * @returns {{ plan: Record<string, string> } | { grund: string }}
 */
export function einteilungSetzen(m, personId, tag, postenId) {
  if (typeof personId !== "string" || !personId.trim() || personId.includes("|") || personId.length > POSTEN_GRENZEN.idMax) return { grund: "Person ungültig." };
  if (typeof tag !== "string" || !echterTag(tag)) return { grund: "Tag ungültig (JJJJ-MM-TT)." };
  const alt = istObjekt(m && m.postenPlan) ? m.postenPlan : {};
  const plan = { ...alt };
  const k = `${personId}|${tag}`;
  if (postenId === null || postenId === undefined || postenId === "") delete plan[k];
  /* Mit Postenwechsel ändert die Auswahl nur den Anfangsposten; die Wechsel bleiben (kein stiller Verlust). */
  else if (Array.isArray(alt[k])) plan[k] = [{ posten: postenId }, ...alt[k].slice(1)];
  else plan[k] = postenId;
  const fehler = pruefePostenPlan(plan, alt, new Set(postenIndex(m).keys()));
  return fehler ? { grund: fehler } : { plan };
}

const einteilungOk = (personId, tag) => {
  if (typeof personId !== "string" || !personId.trim() || personId.includes("|") || personId.length > POSTEN_GRENZEN.idMax) return "Person ungültig.";
  if (typeof tag !== "string" || !echterTag(tag)) return "Tag ungültig (JJJJ-MM-TT).";
  return null;
};

/**
 * Postenwechsel anlegen oder ändern (Oberfläche, rein): ab `ab` (HH:MM) ist die Person auf `postenId`. Verlangt eine
 * bestehende Einteilung des Tages und den Dienst der Person (Beginn/Ende), damit der Zeitpunkt eindeutig im Dienst liegt
 * (W1, W5). Ein vorhandener Wechsel zur selben Uhrzeit wird ersetzt. Der Server prüft dasselbe noch einmal.
 * @param {any} m @param {string} personId @param {string} tag @param {string} ab @param {string} postenId
 * @param {any} dienst Dienstart der Person an diesem Tag (mit start/ende)
 * @returns {{ plan: Record<string, any> } | { grund: string }}
 */
export function wechselSetzen(m, personId, tag, ab, postenId, dienst) {
  const f0 = einteilungOk(personId, tag);
  if (f0) return { grund: f0 };
  if (typeof ab !== "string" || !UHRZEIT.test(ab)) return { grund: "Postenwechsel: Beginn als Uhrzeit HH:MM." };
  const f = dienstFenster(dienstartVon(m, dienst));
  if (!f || f.dauer > 1440) return { grund: "Postenwechsel: Beginn und Ende des Dienstes sind nicht bekannt — kein Wechsel möglich." };
  const alt = istObjekt(m && m.postenPlan) ? m.postenPlan : {};
  const k = `${personId}|${tag}`;
  const abschnitte = postenAbschnitte(alt[k]);
  if (!abschnitte) return { grund: alt[k] === undefined ? "Postenwechsel: zuerst den Anfangsposten wählen." : "Postenwechsel: die Einteilung ist nicht lesbar — erst neu wählen." };
  const rel = (s) => (minuten(s) - f.start + 1440) % 1440;
  const r = rel(ab);
  if (r <= 0 || r >= f.dauer) return { grund: `Postenwechsel: ${ab} Uhr liegt nicht innerhalb des Dienstes.` };
  const rest = abschnitte.slice(1).filter((x) => x.ab !== ab);
  const neu = [...rest, { ab, posten: postenId }].sort((a, b) => rel(/** @type {string} */ (a.ab)) - rel(/** @type {string} */ (b.ab)));
  const liste2 = [{ posten: abschnitte[0].posten }, ...neu.map((x) => ({ ab: x.ab, posten: x.posten }))];
  /* Ein Wechsel auf den Posten, auf dem die Person ohnehin ist, ist keiner. */
  for (let i = 1; i < liste2.length; i += 1) if (liste2[i].posten === liste2[i - 1].posten) return { grund: "Postenwechsel: ein Wechsel führt auf einen anderen Posten." };
  const plan = { ...alt, [k]: liste2 };
  const fehler = pruefePostenPlan(plan, alt, new Set(postenIndex(m).keys()));
  return fehler ? { grund: fehler } : { plan };
}

/**
 * Einen Postenwechsel entfernen (Oberfläche, rein). Gleiche Nachbarposten werden zusammengefasst; bleibt ein Abschnitt,
 * ist der Eintrag wieder eine Kennung (W1, kanonische Form).
 * @param {any} m @param {string} personId @param {string} tag @param {string} ab
 * @returns {{ plan: Record<string, any> } | { grund: string }}
 */
export function wechselEntfernen(m, personId, tag, ab) {
  const f0 = einteilungOk(personId, tag);
  if (f0) return { grund: f0 };
  const alt = istObjekt(m && m.postenPlan) ? m.postenPlan : {};
  const k = `${personId}|${tag}`;
  const abschnitte = postenAbschnitte(alt[k]);
  if (!abschnitte || abschnitte.length < 2 || !abschnitte.some((x) => x.ab === ab)) return { grund: "Postenwechsel: diesen Wechsel gibt es nicht." };
  const uebrig = abschnitte.filter((x) => x.ab !== ab);
  const zusammen = uebrig.filter((x, i) => i === 0 || x.posten !== uebrig[i - 1].posten);
  const plan = { ...alt, [k]: zusammen.length === 1 ? zusammen[0].posten : zusammen.map((x, i) => (i === 0 ? { posten: x.posten } : { ab: x.ab, posten: x.posten })) };
  const fehler = pruefePostenPlan(plan, alt, new Set(postenIndex(m).keys()));
  return fehler ? { grund: fehler } : { plan };
}

/**
 * Schreibweg (Server, W3): Einen Postenwechsel neu anlegen oder ändern dürfen nur Leitung und Planung (nicht Demo). Geprüft
 * werden neue oder geänderte Einträge in Listenform; eine Einzelkennung und Unverändertes bleiben bei den bestehenden
 * Rechten (Löschen und Zurücksetzen auf einen Posten gehen also wie bisher). Rein; wirft nie.
 * @param {any} neuM @param {any} altM @param {any} sitzung
 * @returns {{ grund?: string }}
 */
export function postenWechselZusammen(neuM, altM, sitzung) {
  const neu = istObjekt(neuM && neuM.postenPlan) ? neuM.postenPlan : {};
  const alt = istObjekt(altM && altM.postenPlan) ? altM.postenPlan : {};
  const darf = !!sitzung && sitzung.demo !== true && POSTENWECHSEL_ROLLEN.includes(sitzung.rolle);
  if (darf) return {};
  for (const [k, v] of Object.entries(neu))
    if (Array.isArray(v) && !(hat(alt, k) && gleich(alt[k], v))) return { grund: "Postenwechsel: anlegen und ändern können nur Leitung und Planung." };
  return {};
}

/**
 * G10 a: Vorschlag aus den Posten-Dienstarten des Bestands (`posten: true`): je Ort ein Objekt, je Posten-Dienstart ein Posten.
 * Soll: Mindestwert der Dienstart (Mo–Do) für den Dienst, aus dem die Dienstart schöpft (`quelle`), sonst für sie selbst.
 * Nichts Vorhandenes wird verändert; Objekte mit gleichem Namen (ohne Groß-/Kleinschreibung) werden ergänzt, nicht doppelt
 * angelegt. Reiner Vorschlag: gespeichert wird erst, wenn die Leitung ihn übernimmt (und der Server ihn geprüft hat).
 * @param {any} m
 * @returns {{ objekte: any[], neu: number }}
 */
export function objekteAusDienstarten(m) {
  const objekte = liste(m && m.objekte).map((o) => ({ ...o, posten: [...liste(o.posten)] }));
  const belegt = alleIds(objekte);
  let neu = 0;
  const dienstarten = liste(m && m.dienstarten).filter((d) => d.posten === true && typeof d.id === "string").slice(0, POSTEN_GRENZEN.objekte * 2);
  for (const d of dienstarten) {
    const pid = `pd-${d.id}`;
    if (!idOk(pid) || belegt.has(pid)) continue;
    const ort = typeof d.ort === "string" && d.ort.trim() ? d.ort.trim().slice(0, POSTEN_GRENZEN.textMax) : "Objekt aus Dienstart";
    const name = typeof d.name === "string" && d.name.trim() ? d.name.trim().slice(0, POSTEN_GRENZEN.textMax) : d.id;
    let o = objekte.find((x) => String(x.name).toLowerCase() === ort.toLowerCase());
    if (!o) {
      if (objekte.length >= POSTEN_GRENZEN.objekte) break;
      o = { id: freieId(belegt, "o"), name: ort, posten: [] };
      belegt.add(o.id);
      objekte.push(o);
    }
    if (o.posten.length >= POSTEN_GRENZEN.postenJeObjekt) continue;
    const dienst = typeof d.quelle === "string" && d.quelle ? d.quelle : d.id;
    const mindest = d.mindest && Number.isInteger(d.mindest.mo_do) && d.mindest.mo_do >= 0 && d.mindest.mo_do <= POSTEN_GRENZEN.sollMax ? d.mindest.mo_do : null;
    const posten = { id: pid, name, qualifikationen: [] };
    if (mindest !== null && dienst.length <= 12) posten.soll = { [dienst]: mindest };
    o.posten.push(posten);
    belegt.add(pid);
    neu += 1;
  }
  return { objekte, neu };
}
