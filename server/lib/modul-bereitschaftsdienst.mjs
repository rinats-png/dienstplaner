/* ==========================================================================
   MODUL BEREITSCHAFTSDIENST — Stufen, Inanspruchnahme, Anrechnung (WP-19, Strang B)

   Nach der Entscheidungsmatrix (vorläufig bis zur Nutzerentscheidung):
     R1 a  Tarifabhängige Stufen mit Quelle und Fassung; ohne Tarifwert bleibt
           der Faktor leer („ungeklärt“). Keine universellen Faktoren im Code.
     R2 c  Vergütungsbewertung (Stufenfaktor) und Arbeitszeit werden getrennt
           berechnet. Die Arbeitszeit einer Bereitschaft wird nie mit dem
           Faktor verkürzt.
     R4 a  Rufbereitschaft ist eine eigene Stufenart: Arbeitszeit zählt nur die
           tatsächliche Inanspruchnahme; die Vergütung folgt dem Faktor.
     Offen: Opt-out (R3), Ruhezeitbehandlung (R4), Konto (WP-22) — siehe
           docs/acc45/wp19-offene-fragen-agent.md. Dieses Modul rechnet kein
           Konto und keine Ruhezeit.

   Betriebsfelder: `bereitschaftStufen` (Sachfeld: Liste mit id) und
   `bereitschaft` (Personenfeld: Form „personId|Tag“, Wert: der Dienst mit
   Stufe, Fenster und Inanspruchnahmen).

   Monatsabschluss und Rückwirkung (M-BD2, Nachholreview WP-19):
     (a) Ein Eintrag „Person|Tag“ in einem abgeschlossenen Monat (WP-16) ist
         unveränderlich: Anlegen, Ändern und Entfernen werden abgewiesen. Maß-
         geblich ist der GESPEICHERTE Abschlussstand (altM), nie der Rumpf.
         Unveränderte Alteinträge bleiben speicherbar (wie abschlussWiderspruch).
     (b) Die Stufe ist die Tarifversion des Eintrags: Art und ein gesetzter
         Faktor (auch ein leerer, „ungeklärt“) einer Stufe, die ein gespeicherter
         Dienst am oder vor dem Prüftag oder in einem abgeschlossenen Monat trägt,
         sind nicht mehr änderbar. Ein Tarifwert oder eine neue Tariffassung ist
         eine neue Stufe (neue Kennung); vergangene Dienste behalten ihre Stufe
         und damit ihre Vergütung (auch „ungeklärt“). Einen leeren Faktor
         erstmals setzen geht nur bei einer Stufe ohne gebundenen Dienst.

   Rein: keine Ablage, keine Uhr. Der Prüftag (heute, „JJJJ-MM-TT“) kommt vom
   Aufrufer (modul-wege.mjs: betriebstag der Serveruhr).
   ========================================================================== */
import { modulAktiv, betrieblicheGrenzeStand, grenzeText, grenzeNichtWirksamText } from "./branchenmodule.mjs";
import { REGELN_BRANCHEN, alsEinteilungsBefund } from "./branchenkatalog.mjs";
import { monatAbgeschlossen, monatText, monatVon } from "./monatsabschluss.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const ZEIT = /^([01]\d|2[0-3]):[0-5]\d$/;
const echterTag = (s) => { if (typeof s !== "string" || !TAG.test(s)) return false; const t = new Date(`${s}T12:00:00Z`); return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === s; };
const idOk = (s) => typeof s === "string" && s.length >= 1 && s.length <= 60;
const minuten = (z) => Number(z.slice(0, 2)) * 60 + Number(z.slice(3, 5));

export const BEREITSCHAFT_ARTEN = Object.freeze(["bereitschaft", "rufbereitschaft"]);
export const BEREITSCHAFT_GRENZEN = Object.freeze({ stufen: 50, eintraege: 20_000, inanspruchnahmen: 20, quelleMax: 200, nameMax: 60 });
const TAG_MIN = 1440;

/** Dauer eines Fensters von beginn bis ende in Minuten (über Mitternacht erlaubt, nie 0). */
export function fensterMinuten(beginn, ende) {
  const d = (minuten(ende) - minuten(beginn) + TAG_MIN) % TAG_MIN;
  return d === 0 ? 0 : d;
}

/** Minuten ab Beginn des Fensters, mit Überlauf über Mitternacht. */
const relativ = (beginn, z) => (minuten(z) - minuten(beginn) + TAG_MIN) % TAG_MIN;

/**
 * Prüft eine Bereitschaftsstufe. Faktor: Zahl von 0 bis 1 oder null (ungeklärt).
 * @param {any} s
 * @param {any[]} [andere] übrige Stufen für die Eindeutigkeit
 * @returns {string | null}
 */
export function pruefeBereitschaftStufe(s, andere = []) {
  if (!istObjekt(s)) return "Stufe: erwartet wird ein Datensatz.";
  if (Object.keys(s).some((k) => !["id", "name", "art", "faktor", "quelle"].includes(k))) return "Stufe: unbekannte Felder.";
  if (!idOk(s.id)) return "Stufe: Kennung fehlt oder ist zu lang.";
  const wo = `Stufe ${String(s.name || s.id).slice(0, 30)}`;
  if (andere.some((x) => istObjekt(x) && x.id === s.id && x !== s)) return `${wo}: Kennung kommt doppelt vor.`;
  if (typeof s.name !== "string" || !s.name.trim() || s.name.length > BEREITSCHAFT_GRENZEN.nameMax) return `${wo}: Name fehlt oder ist zu lang.`;
  if (!BEREITSCHAFT_ARTEN.includes(s.art)) return `${wo}: Art ist „bereitschaft“ oder „rufbereitschaft“.`;
  if (s.faktor !== undefined && s.faktor !== null && (typeof s.faktor !== "number" || !Number.isFinite(s.faktor) || s.faktor < 0 || s.faktor > 1))
    return `${wo}: Faktor ist eine Zahl von 0 bis 1 oder leer (ungeklärt).`;
  if (s.quelle !== undefined && s.quelle !== null && (typeof s.quelle !== "string" || s.quelle.length > BEREITSCHAFT_GRENZEN.quelleMax))
    return `${wo}: Quelle ist zu lang.`;
  return null;
}

/**
 * Prüft einen Eintrag „Bereitschaft je Person und Tag“. Inanspruchnahmen liegen
 * im Fenster; das Fenster darf über Mitternacht gehen.
 * @param {any} e
 * @param {any[]} stufen
 * @returns {string | null}
 */
export function pruefeBereitschaftEintrag(e, stufen) {
  if (!istObjekt(e)) return "Bereitschaft: erwartet wird ein Dienst.";
  if (Object.keys(e).some((k) => !["stufe", "beginn", "ende", "inanspruchnahmen"].includes(k))) return "Bereitschaft: unbekannte Felder.";
  if (!idOk(e.stufe) || !stufen.some((s) => istObjekt(s) && s.id === e.stufe)) return "Bereitschaft: Stufe unbekannt.";
  if (typeof e.beginn !== "string" || !ZEIT.test(e.beginn) || typeof e.ende !== "string" || !ZEIT.test(e.ende)) return "Bereitschaft: Beginn und Ende im Format HH:MM.";
  const dauer = fensterMinuten(e.beginn, e.ende);
  if (dauer <= 0) return "Bereitschaft: das Fenster hat keine Dauer.";
  const liste = e.inanspruchnahmen === undefined ? [] : e.inanspruchnahmen;
  if (!Array.isArray(liste) || liste.length > BEREITSCHAFT_GRENZEN.inanspruchnahmen) return `Inanspruchnahme: höchstens ${BEREITSCHAFT_GRENZEN.inanspruchnahmen} Einträge als Liste.`;
  for (const i of liste) {
    if (!istObjekt(i) || !("von" in i) || !("bis" in i) || Object.keys(i).some((k) => !["von", "bis"].includes(k))) return "Inanspruchnahme: erwartet wird { von, bis }.";
    if (typeof i.von !== "string" || !ZEIT.test(i.von) || typeof i.bis !== "string" || !ZEIT.test(i.bis)) return "Inanspruchnahme: Zeiten im Format HH:MM.";
    const laenge = inanspruchnahmeLaenge(i);
    if (laenge <= 0) return "Inanspruchnahme: das Ende muss nach dem Beginn liegen.";
    if (relativ(e.beginn, i.von) + laenge > dauer) return "Inanspruchnahme: liegt außerhalb des Fensters.";
  }
  return null;
}

/** Länge einer Inanspruchnahme in Minuten (über Mitternacht erlaubt; gleiche Zeit = 0). */
export const inanspruchnahmeLaenge = (i) => (minuten(i.bis) - minuten(i.von) + TAG_MIN) % TAG_MIN;

/**
 * Summe der Inanspruchnahmen als Vereinigung: überlappende oder doppelte
 * Zeiträume desselben Dienstes zählen nur einmal, aneinandergrenzende bleiben
 * unverändert. Die Zeiten liegen relativ zum Fensterbeginn (Mitternacht ist so
 * kein Sonderfall).
 *
 * Verbindlich für jede spätere Rechnung (Konto WP-22, Ruhezeit R4, Höchst-
 * arbeitszeit): Die Arbeitszeit der Inanspruchnahmen eines Dienstes ist DIESER
 * Wert (Vereinigung). Die Längen einzelner Inanspruchnahmen
 * (inanspruchnahmeLaenge) dürfen nie aufsummiert werden — überlappende oder
 * doppelte Einträge zählten sonst mehrfach (M-BD1, N-2).
 * @param {any} e
 * @returns {number}
 */
export function inanspruchnahmeMinuten(e) {
  const liste = (Array.isArray(e.inanspruchnahmen) ? e.inanspruchnahmen : [])
    .map((i) => { const von = relativ(e.beginn, i.von); return [von, von + inanspruchnahmeLaenge(i)]; })
    .filter(([v, b]) => b > v)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let summe = 0;
  let [von, bis] = [0, 0];
  for (const [v, b] of liste) {
    if (v > bis) { summe += bis - von; [von, bis] = [v, b]; }
    else if (b > bis) bis = b;
  }
  return summe + (bis - von);
}

/**
 * Anrechnung eines Eintrags: Arbeitszeit und Vergütungsbewertung getrennt (R2 c, R4 a).
 * @param {any} e
 * @param {any} stufe
 * @returns {{ dauerMinuten: number, arbeitszeitMinuten: number, verguetungsMinuten: number | null, status: "ok" | "ungeklaert" }}
 */
export function bereitschaftAnrechnung(e, stufe) {
  const dauer = fensterMinuten(e.beginn, e.ende);
  const inan = inanspruchnahmeMinuten(e);
  const arbeitszeit = stufe.art === "rufbereitschaft" ? inan : dauer;
  const faktor = typeof stufe.faktor === "number" ? stufe.faktor : null;
  const verguetung = faktor === null ? null : Math.round(dauer * faktor);
  return { dauerMinuten: dauer, arbeitszeitMinuten: arbeitszeit, verguetungsMinuten: verguetung, status: faktor === null ? "ungeklaert" : "ok" };
}

/** ISO-Woche (Montag als Anfang) als Schlüssel „JJJJ-Wnn“, reproduzierbar ohne Uhr. */
export function wochenSchluessel(datum) {
  const t = new Date(`${datum}T12:00:00Z`);
  const tag = (t.getUTCDay() + 6) % 7;
  const mo = new Date(t.getTime() - tag * 86400000);
  return mo.toISOString().slice(0, 10);
}

/**
 * Höchstarbeitszeit je Person und Woche einschließlich Bereitschaft (betriebliche Grenze, E-3: nur mit Grundlage,
 * nie über 48 h, wirksam, wenn der Montag der Woche im Gültigkeitszeitraum der Grundlage liegt; 0 = keine Prüfung).
 * Ein eingetragener, aber nicht wirksamer Wert wird nicht geprüft — je betroffener Woche ein offener Hinweis.
 * Liefert je Überschreitung einen Befund in der Form von einteilungsBefunde.
 * @param {any} m
 * @param {{ module?: readonly any[] }} [o]
 * @returns {any[]}
 */
export function bereitschaftHoechstBefunde(m, { module } = {}) {
  if (!modulAktiv(m, "bereitschaftsdienst", module)) return [];
  return bereitschaftWochenBefunde(m, { module }).map((w) => w.befund);
}

/**
 * Wie bereitschaftHoechstBefunde, aber je Person und Woche und mit Bezug (Prüfansicht, Planprüfung). Der Wochenwert ist die
 * Arbeitszeit der Bereitschaft (Vereinigung der Inanspruchnahmen, nie mit dem Stufenfaktor verkürzt) zuzüglich der regulären
 * Dienste der Woche, wenn der Aufrufer sie liefert (`regulaerMinuten(personId, montag)`; ohne: nur Bereitschaft). Ein Dienst
 * zählt zur Woche seines Beginns (auch über Mitternacht). Jede Woche mit Eintrag ist ein Eintrag; ohne wirksame Grenze mit
 * Grundlage (E-3) „offen“ (je Montag einmal, nur wenn ein Wert eingetragen ist), nie eine Prüfung.
 * @param {any} m
 * @param {{ module?: readonly any[], personId?: string, von?: string, bis?: string, regulaerMinuten?: (personId: string, montag: string) => number }} [o]
 *   personId: nur diese Person; von/bis: nur Wochen, die den Zeitraum berühren (Tage JJJJ-MM-TT).
 * @returns {{ personId: string, montag: string, zustand: "offen" | "verletzt", minuten: number, grenze: number | null, befund: any }[]}
 */
export function bereitschaftWochenBefunde(m, { module, personId, von, bis, regulaerMinuten } = {}) {
  if (!modulAktiv(m, "bereitschaftsdienst", module)) return [];
  const standAm = (tag) => betrieblicheGrenzeStand(m, "bereitschaftsdienst", "hoechstArbeitszeitStunden", tag, module);
  if (standAm("2000-01-03").zustand === "keine") return [];
  const stufen = Array.isArray(m.bereitschaftStufen) ? m.bereitschaftStufen : [];
  const summen = new Map();
  for (const [k, e] of Object.entries(m.bereitschaft && typeof m.bereitschaft === "object" ? m.bereitschaft : {})) {
    const [pid, tag] = [k.slice(0, k.lastIndexOf("|")), k.slice(k.lastIndexOf("|") + 1)];
    if (personId !== undefined && pid !== personId) continue;
    const stufe = istObjekt(e) ? stufen.find((s) => istObjekt(s) && s.id === e.stufe) : null;
    if (!stufe || !echterTag(tag)) continue;
    const mo = wochenSchluessel(tag);
    if ((von !== undefined && addTage(mo, 6) < von) || (bis !== undefined && mo > bis)) continue;
    const woche = `${pid}|${mo}`;
    summen.set(woche, (summen.get(woche) || 0) + bereitschaftAnrechnung(e, stufe).arbeitszeitMinuten);
  }
  const regel = REGELN_BRANCHEN.find((r) => r.id === "BEREIT-HOECHST-01");
  if (!regel) throw new Error("BEREIT-HOECHST-01 fehlt im Branchenkatalog.");
  const aus = /** @type {any[]} */ ([]);
  const offenGemeldet = new Set();
  for (const [woche, bereit] of [...summen.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    const cut = woche.lastIndexOf("|");
    const [pid, montag] = [woche.slice(0, cut), woche.slice(cut + 1)];
    const stand = standAm(montag);
    if (stand.zustand !== "wirksam") {
      const text = grenzeNichtWirksamText(stand, montag);
      if (text && !offenGemeldet.has(montag)) {
        offenGemeldet.add(montag);
        const b = alsEinteilungsBefund(regel, { zustand: "offen", text: `Woche ab ${montag}: ${text}` });
        if (b) aus.push({ personId: pid, montag, zustand: "offen", minuten: bereit, grenze: null, befund: b });
      }
      continue;
    }
    const grenze = /** @type {number} */ (stand.wert);
    const reg = typeof regulaerMinuten === "function" ? Math.max(0, Number(regulaerMinuten(pid, montag)) || 0) : 0;
    const min = bereit + reg;
    if (min > grenze * 60) {
      const b = alsEinteilungsBefund(regel, { zustand: "verletzt",
        text: `Woche ab ${montag}: ${Math.round(min / 60 * 10) / 10} Stunden Arbeitszeit (${reg ? "Dienste und Bereitschaft" : "Bereitschaft"}), ${grenzeText(stand.grundlage)}: ${String(grenze).replace(".", ",")} Stunden` });
      if (b) aus.push({ personId: pid, montag, zustand: "verletzt", minuten: min, grenze, befund: { ...b, quelle: grenzeText(stand.grundlage) } });
    }
  }
  return aus;
}

/**
 * Arbeitszeit der Bereitschaft einer Person im Monat „JJJJ-MM“ in Minuten (Stundenkonto-Anzeige, getrennt vom Ist des Kontos):
 * Bereitschaft zählt voll, Rufbereitschaft nur die Inanspruchnahme (R2 c, R4 a), nie mit dem Stufenfaktor. Ein Dienst zählt zum
 * Monat seines Beginntags (Monatsgrenze: ein Fenster über Mitternacht wandert nicht in den Folgemonat). Ohne wirkendes Modul 0.
 * @param {any} m @param {string} personId @param {string} ym
 * @param {{ module?: readonly any[] }} [o]
 * @returns {{ minuten: number, ungeklaert: number, dienste: number }}
 */
export function bereitschaftMonatsMinuten(m, personId, ym, { module } = {}) {
  const leer = { minuten: 0, ungeklaert: 0, dienste: 0 };
  if (!m || !modulAktiv(m, "bereitschaftsdienst", module) || !istObjekt(m.bereitschaft)) return leer;
  const stufen = Array.isArray(m.bereitschaftStufen) ? m.bereitschaftStufen : [];
  const aus = { ...leer };
  for (const [k, e] of Object.entries(m.bereitschaft)) {
    const i = k.lastIndexOf("|");
    if (k.slice(0, i) !== personId || k.slice(i + 1, i + 8) !== ym || !echterTag(k.slice(i + 1)) || !istObjekt(e)) continue;
    const stufe = stufen.find((s) => istObjekt(s) && s.id === e.stufe);
    if (!stufe) { aus.ungeklaert++; continue; }                  // fehlende Stufe: nicht still 0, gezählt
    aus.minuten += bereitschaftAnrechnung(e, stufe).arbeitszeitMinuten;
    aus.dienste++;
  }
  return aus;
}

const addTage = (tag, n) => new Date(new Date(`${tag}T12:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);

/* Zwei-Jahres-Fenster um den Prüftag (wie bisher: Abstand höchstens 731 Tage und 12 Stunden, gemessen von Tagesmitte zu Tagesmitte). */
const FENSTER_MS = 731 * 86400000 + 43200000;
const abstandMs = (tag, heute) => Math.abs(new Date(`${tag}T12:00:00Z`).getTime() - new Date(`${heute}T12:00:00Z`).getTime());
const tagDes = (k) => k.slice(k.lastIndexOf("|") + 1);
const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const abgeschlossenText = (tag) =>
  `Bereitschaft: Der Monat ${monatText(monatVon(tag))} ist abgeschlossen — Bereitschaftsdienste dieses Monats ändern sich erst nach dem Wiederöffnen durch die Leitung. Es wurde nichts gespeichert.`;
const OHNE_PRUEFTAG = "Bereitschaft: ohne Prüftag lässt sich die Änderung nicht prüfen. Es wurde nichts gespeichert.";

/**
 * Bindung der Stufen (M-BD2 b): Kennungen der Stufen, die ein GESPEICHERTER
 * Dienst am oder vor dem Prüftag oder in einem abgeschlossenen Monat trägt.
 * @param {any} altM gespeicherter Betrieb
 * @param {string} heute Prüftag „JJJJ-MM-TT“
 * @returns {Set<string>}
 */
export function gebundeneStufen(altM, heute) {
  const aus = new Set();
  const alt = istObjekt(altM && altM.bereitschaft) ? altM.bereitschaft : {};
  for (const [k, e] of Object.entries(alt)) {
    const tag = tagDes(k);
    if (!istObjekt(e) || !echterTag(tag)) continue;
    if (tag <= heute || monatAbgeschlossen(altM, tag)) aus.add(String(e.stufe));   // der heutige Dienst läuft schon
  }
  return aus;
}

/**
 * Schreibweg-Vertrag der Stufen und Einträge (Prüfung, keine Ablage).
 * @param {any} neuM
 * @param {any} [altM] gespeicherter Stand: Mit ihm werden nur neue oder geänderte Einträge gegen Person, Monatsabschluss und
 *   Zwei-Jahres-Fenster geprüft. Monatsabschluss und Bindung der Stufen kommen nur aus ihm, nie aus neuM.
 * @param {{ heute?: string }} [o] heute: Prüftag „JJJJ-MM-TT“ des Aufrufers (Serveruhr, betriebstag).
 * @returns {{ grund?: string }}
 */
export function bereitschaftZusammen(neuM, altM, { heute } = {}) {
  if (!neuM || typeof neuM !== "object") return {};
  const tagOk = echterTag(heute);
  const mitAlt = altM !== undefined && istObjekt(altM);
  if (neuM.bereitschaftStufen !== undefined) {
    if (!Array.isArray(neuM.bereitschaftStufen) || neuM.bereitschaftStufen.length > BEREITSCHAFT_GRENZEN.stufen) return { grund: "Stufen: Liste erwartet, höchstens " + BEREITSCHAFT_GRENZEN.stufen + "." };
    for (const s of neuM.bereitschaftStufen) { const f = pruefeBereitschaftStufe(s, neuM.bereitschaftStufen); if (f) return { grund: f }; }
  }
  /* M-BD2 b: Art und Faktor (auch leer) einer gebundenen Stufe bleiben (die Stufe ist die Tarifversion vergangener Dienste). */
  if (mitAlt) {
    const vorher = Array.isArray(altM.bereitschaftStufen) ? altM.bereitschaftStufen.filter(istObjekt) : [];
    const nachher = Array.isArray(neuM.bereitschaftStufen) ? neuM.bereitschaftStufen : [];
    const geaendert = vorher.filter((s0) => {
      const s1 = nachher.find((x) => istObjekt(x) && x.id === s0.id);
      if (!s1) return false;                          // entfernt: die Einträge prüfen ihre Stufe selbst (Stufe unbekannt)
      const f0 = typeof s0.faktor === "number" ? s0.faktor : null;
      const f1 = typeof s1.faktor === "number" ? s1.faktor : null;
      return s1.art !== s0.art || f1 !== f0;              // auch ein leerer Faktor einer gebundenen Stufe bleibt leer
    });
    if (geaendert.length) {
      if (!tagOk) return { grund: OHNE_PRUEFTAG };
      const gebunden = gebundeneStufen(altM, /** @type {string} */ (heute));
      const s0 = geaendert.find((s) => gebunden.has(String(s.id)));
      if (s0) return { grund: `Stufe ${String(s0.name || s0.id).slice(0, 30)}: Art und Faktor gelten für vergangene oder abgeschlossene Dienste und sind nicht mehr änderbar. Für eine neue Tariffassung eine neue Stufe anlegen und künftige Dienste ihr zuordnen. Es wurde nichts gespeichert.` };
    }
  }
  const vorherE = mitAlt && istObjekt(altM.bereitschaft) ? altM.bereitschaft : {};
  /* M-BD2 a: Entfernte Einträge abgeschlossener Monate (fehlt das Feld, gilt es als leer). Auch der Ausnahmeweg (Art. 17) erst nach dem Wiederöffnen. */
  if (mitAlt) {
    const neuE = istObjekt(neuM.bereitschaft) ? neuM.bereitschaft : neuM.bereitschaft === undefined ? {} : null;
    if (neuE) {
      for (const k of Object.keys(vorherE)) {
        if (hat(neuE, k)) continue;
        if (monatAbgeschlossen(altM, tagDes(k))) return { grund: abgeschlossenText(tagDes(k)) };
      }
    }
  }
  if (neuM.bereitschaft !== undefined) {
    if (!istObjekt(neuM.bereitschaft)) return { grund: "Bereitschaft: Form „Person|Tag“ erwartet." };
    const keys = Object.keys(neuM.bereitschaft);
    if (keys.length > BEREITSCHAFT_GRENZEN.eintraege) return { grund: `Bereitschaft: höchstens ${BEREITSCHAFT_GRENZEN.eintraege} Einträge.` };
    const stufen = Array.isArray(neuM.bereitschaftStufen) ? neuM.bereitschaftStufen : [];
    for (const k of keys) {
      const i = k.lastIndexOf("|");
      if (i < 1 || !echterTag(k.slice(i + 1))) return { grund: "Bereitschaft: Schlüssel haben die Form „Person|JJJJ-MM-TT“." };
      const f = pruefeBereitschaftEintrag(neuM.bereitschaft[k], stufen);
      if (f) return { grund: f };
      if (altM !== undefined && hat(vorherE, k) && gleich(vorherE[k], neuM.bereitschaft[k])) continue;
      /* M-BD2 a: neu oder geändert in einem abgeschlossenen Monat (gespeicherter Abschlussstand). */
      if (mitAlt && monatAbgeschlossen(altM, k.slice(i + 1))) return { grund: abgeschlossenText(k.slice(i + 1)) };
      if (Array.isArray(neuM.personen) && !neuM.personen.some((p) => istObjekt(p) && String(p.id) === k.slice(0, i))) return { grund: "Bereitschaft: die Person gehört nicht zum Betrieb." };
      if (!tagOk) return { grund: OHNE_PRUEFTAG };
      if (abstandMs(k.slice(i + 1), /** @type {string} */ (heute)) > FENSTER_MS)
        return { grund: "Bereitschaft: der Tag liegt mehr als zwei Jahre von heute entfernt." };
    }
  }
  return {};
}
