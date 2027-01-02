/* ==========================================================================
   MODUL PFLEGEQUALIFIKATION — Niveaus und Verteilung je Dienst (WP-19, Strang B)

   Nach der Entscheidungsmatrix (vorläufig bis zur Nutzerentscheidung):
     Q1 a+b  Niveaus als Gruppen von Qualifikationen des Betriebs. Vorlagen kommen
             aus dem Branchenkatalog (server/lib/branchen.mjs, Pflege); Niveaus
             sind je Betrieb einstellbar. Versorgungsform (vollstationär,
             ambulant) nur, wo der Betrieb sie angibt; sonst leer.
     Q2 a    Betreuungskräfte (§ 43b SGB XI) werden getrennt gezählt und nie als
             Pflege- oder Fachkraft. Eine Fachkraft-Qualifikation (Flag
             fachkraft) lässt sich nicht als Betreuung oder Assistenz zuordnen.
             Umgekehrt (M-PQ1, FN-14 entschieden 2026-11-14): eine Betreuungs-
             qualifikation (§ 43b SGB XI in Grundlage oder Name, oder Merkmal
             „betreuung“) steht nur in der Gruppe betreuung. Der Schreibweg weist
             neue oder geänderte Niveaus ab; ein unverändert gespeichertes Altniveau
             wird nicht still umgedeutet, die Verteilung zählt die Qualifikation
             dort aber nie (nicht als Pflegekraft) und meldet einen Hinweis.
             A1 (Delta-Review 2026-11-22): breitere Erkennung (Positivliste bei
             istBetreuungsQualifikation) und Prüfung auch bei geänderten
             Qualifikationen (pflegeQualAenderung, Umbenennen/Grundlage/Löschen).
     Q3 b    Keine verbindliche Besetzungsprüfung: die Personalbemessungswerte
             sind nicht festgelegt (Fachnachweis offen). Die Verteilung ist eine
             Kennzahl. W21-P: Die Mechanik steht (pflegequalBefunde, Registerregel
             PFLEGEQUAL-BESETZUNG-01): Der Betrieb trägt Mindestwerte (Fachkräfte,
             Pflegekräfte je Dienst) als Moduleinstellung ein; 0 (Vorgabe) = keine
             Prüfung. Ergebnis höchstens Hinweis, nie eine Sperre; keine Zahl im Code.

   Betriebsfeld `pflegeNiveaus` (Sachfeld, Liste mit id): je Niveau Name, Gruppe
   (fachkraft | assistenz | betreuung | sonstige), Versorgungsform und die
   Kennungen der Qualifikationen. Personen tragen ihre Qualifikationen wie bisher.
   Rein: keine Ablage, keine Uhr.
   ========================================================================== */

/* AU-3 (Review #491): Vergleich „unverändert“ unabhängig von der Schlüsselreihenfolge (kein Duplikat; rein, kein Zyklus:
   branchenmodule.mjs importiert dieses Modul nicht). */
import { gleich, modulAktiv, modulParameter, BRANCHENMODULE } from "./branchenmodule.mjs";
import { REGELN_BRANCHEN, alsEinteilungsBefund } from "./branchenkatalog.mjs";

export const PFLEGE_GRUPPEN = Object.freeze(["fachkraft", "assistenz", "betreuung", "sonstige"]);
export const PFLEGE_VERSORGUNG = Object.freeze([null, "vollstationaer", "ambulant", "beides"]);
export const PFLEGE_GRENZEN = Object.freeze({ niveaus: 40, qualifikationen: 50, nameMax: 60 });

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const idOk = (s) => typeof s === "string" && s.length >= 1 && s.length <= 60;
/* Erkennung (Auflage A1, Delta-Review 2026-11-22). Die Zeichenkette wird normalisiert: NFKC (NBSP und NNBSP werden
   Leerzeichen), Kleinschreibung, Leerraum zusammengezogen, „paragraf“/„paragraph“ und „§§“ gelten als „§“.
   Positivliste, klein; im Repo belegt ist nur § 43b SGB XI (FN-14, ENTSCHEIDUNGSLISTE.md; branchen.mjs). Der Rest ist
   eine Annahme ohne Fachnachweis (vorläufig, Fachfreigabe offen):
     - § 43b SGB XI (belegt): „§ 43b“ (mit Paragrafzeichen, auch ohne Gesetz — erkennt damit auch „§ 43b SGB V“ oder
       „§ 43b BetrVG“; im Pflegekatalog hingenommen) oder „43b SGB XI“ (ohne Paragrafzeichen nur mit „SGB XI“).
     - § 87b SGB XI a. F. (nicht im Repo belegt): sachlich der Vorgänger bis 31.12.2016, im Altbestand
       („Betreuungsassistent § 87b“). Gleiche Schreibweisen.
     - Bezeichnungen „Betreuungskraft/-kräfte“, „Betreuungsassistent/-in/-enz“ (Sprachgebrauch für § 43b/§ 87b, nicht
       belegt) und „Alltagsbegleiter/-in/-ung“ (gehört fachlich eher zu § 45a SGB XI; aufgenommen, weil nie Pflegekraft).
       Erkennt auch z. B. „Kinderbetreuungskraft“ (harmlos: nie Pflegekraft).
     - Merkmal „betreuung“ (Groß-/Kleinschreibung und Leerraum egal) — die ausdrückliche Einordnung.
   Vorrang (A-1): Bei fachkraft === true zählen Name und Grundlage nicht, nur das Merkmal.
   Bewusst nicht: andere Paragrafen (§ 43, § 43c, § 87a, § 143b, SGB XII), das bloße Wort „Betreuung“ oder „Betreuer“,
   rechtliche Betreuung (Betreuungsrecht, Berufsbetreuer) — eine Fehlerkennung nähme eine echte Pflegekraft aus der
   Zählung. Nicht aufgenommen: § 53b/§ 53c SGB XI und weitere Haus- oder Landesbezeichnungen; dafür das Merkmal.
   Härtung (Befund H-2): Unsichtbare Format-/Nullbreitenzeichen (u. a. U+00AD, U+200B),
   Bindestriche/Gedankenstriche sowie häufige kyrillische/griechische Verwechslungszeichen
   werden vor der Erkennung normalisiert; für weitere Haus- oder Sonderbezeichnungen
   bleibt das ausdrückliche Merkmal „betreuung“ maßgeblich. */
const UNSICHTBAR = /[\p{Cf}\u034f\u115f\u1160\u180e\u3164\uffa0]/gu;
const HOMOGLYPHEN = Object.freeze({
  "\u0430": "a", "\u0432": "b", "\u0435": "e", "\u043a": "k", "\u043c": "m", "\u043d": "h",
  "\u043e": "o", "\u0440": "p", "\u0441": "c", "\u0442": "t", "\u0443": "y", "\u0445": "x",
  "\u0456": "i", "\u0455": "s", "\u0458": "j", "\u0433": "r", "\u0451": "e",
  "\u03b1": "a", "\u03b2": "b", "\u03b5": "e", "\u03b9": "i", "\u03ba": "k", "\u03bd": "v",
  "\u03bf": "o", "\u03c1": "p", "\u03c4": "t", "\u03c5": "u", "\u03c7": "x",
  "\u0131": "i", "\u017f": "s", "\u0251": "a", "\u0261": "g",
});
const HOMOGLYPH_RE = /[\u0430\u0432\u0435\u043a\u043c\u043d\u043e\u0440\u0441\u0442\u0443\u0445\u0456\u0455\u0458\u0433\u0451\u03b1\u03b2\u03b5\u03b9\u03ba\u03bd\u03bf\u03c1\u03c4\u03c5\u03c7\u0131\u017f\u0251\u0261]/gu;
const STRICHE = /[\p{Pd}\u2212]+/gu;
const normal = (s) => s
  .normalize("NFKC")
  .replace(UNSICHTBAR, "")
  .toLowerCase()
  .replace(HOMOGLYPH_RE, (ch) => HOMOGLYPHEN[ch])
  .replace(/\s+/gu, " ")
  .replace(/paragra(?:ph|f)(?:en)?\.?/g, "§")
  .replace(/§(?:\s*§)+/g, "§")
  .trim();
const NORM_MIT_ZEICHEN = /§[\s\p{Pd}\u2212]*(?:43|87)[\s\p{Pd}\u2212]*b(?![a-z0-9])/u;
const NORM_OHNE_ZEICHEN = /(?<![a-z0-9§])(?:43|87)[\s\p{Pd}\u2212]*b(?:[\s\p{Pd}\u2212]*abs\.?[\s\p{Pd}\u2212]*\d+)?[\s\p{Pd}\u2212]*sgb[\s\p{Pd}\u2212]*xi(?![a-z0-9])/u;
const BEZEICHNUNG = /betreuungs\s*(?:kr(?:a|ä|ae)ft|assist)|alltags\s*begleit/;
const ERKANNT_SPEICHER = new Map();
const erkannt = (s) => {
  if (typeof s !== "string") return false;
  const hit = ERKANNT_SPEICHER.get(s);
  if (hit !== undefined) return hit;
  const n = normal(s);
  const nOhneStrich = n.replace(STRICHE, "");
  const res = NORM_MIT_ZEICHEN.test(n) || NORM_OHNE_ZEICHEN.test(n) || BEZEICHNUNG.test(nOhneStrich);
  if (ERKANNT_SPEICHER.size > 4000) ERKANNT_SPEICHER.clear();
  ERKANNT_SPEICHER.set(s, res);
  return res;
};

/**
 * Ist die Qualifikation eine Betreuungsqualifikation (§ 43b SGB XI, früher § 87b)? Erkannt an Grundlage oder Name
 * (Positivliste oben) oder am Merkmal „betreuung“ (FN-14, Q2 a; A1).
 * @param {any} q
 * @returns {boolean}
 */
export function istBetreuungsQualifikation(q) {
  if (!istObjekt(q)) return false;
  if (typeof q.merkmal === "string" && normal(q.merkmal) === "betreuung") return true;
  /* A-1 (Review #485): Das Fachkraft-Flag ist die ausdrückliche Einordnung des Betriebs (die Fachkraftquote des Kerns
     zählt danach). Name und Grundlage sind nur ein Hinweis; sie nehmen eine Fachkraft nie aus der Zählung
     („Pflegefachkraft, Anleitung Betreuungskräfte“). Gegen das Flag wirkt nur das ausdrückliche Merkmal. */
  if (q.fachkraft === true) return false;
  return erkannt(q.grundlage) || erkannt(q.name);
}

/**
 * Prüft die Niveaus gegen die Qualifikationen des Betriebs.
 * @param {any} niveaus
 * @param {any[]} qualifikationen die Qualifikationen des Betriebs (mit fachkraft-Flag)
 * @param {any[]} [gespeichert] die gespeicherten Niveaus: ein dort unverändert stehendes Niveau (gleiche Kennung, gleicher Inhalt)
 *   wird nicht gegen die Betreuungsregel (M-PQ1) geprüft — Altbestand bleibt speicherbar, die Verteilung zählt ihn richtig.
 * @returns {string | null}
 */
export function pruefePflegeNiveaus(niveaus, qualifikationen = [], gespeichert = []) {
  if (niveaus === undefined || niveaus === null) return null;
  if (!Array.isArray(niveaus)) return "Niveaus: erwartet wird eine Liste.";
  if (niveaus.length > PFLEGE_GRENZEN.niveaus) return `Niveaus: höchstens ${PFLEGE_GRENZEN.niveaus}.`;
  const ids = new Set();
  const belegt = new Set();
  const quals = Array.isArray(qualifikationen) ? qualifikationen : [];
  for (const n of niveaus) {
    if (!istObjekt(n)) return "Niveau: erwartet wird ein Datensatz.";
    const wo = `Niveau ${String(n.name || n.id || "").slice(0, 30)}`.trim();
    if (Object.keys(n).some((k) => !["id", "name", "gruppe", "versorgung", "qualifikationen"].includes(k))) return `${wo}: unbekannte Felder.`;
    if (!idOk(n.id)) return `${wo}: Kennung fehlt oder ist zu lang.`;
    if (ids.has(n.id)) return `${wo}: Kennung kommt doppelt vor.`;
    ids.add(n.id);
    if (typeof n.name !== "string" || !n.name.trim() || n.name.length > PFLEGE_GRENZEN.nameMax) return `${wo}: Name fehlt oder ist zu lang.`;
    if (!PFLEGE_GRUPPEN.includes(n.gruppe)) return `${wo}: Gruppe ist fachkraft, assistenz, betreuung oder sonstige.`;
    if (!PFLEGE_VERSORGUNG.includes(n.versorgung ?? null)) return `${wo}: Versorgungsform unbekannt.`;
    if (!Array.isArray(n.qualifikationen) || n.qualifikationen.length > PFLEGE_GRENZEN.qualifikationen || n.qualifikationen.some((q) => !idOk(q)))
      return `${wo}: Qualifikationen als Liste von Kennungen erwartet.`;
    for (const q of n.qualifikationen) {
      const bek = quals.find((x) => istObjekt(x) && x.id === q);
      if (!bek) return `${wo}: Qualifikation „${String(q).slice(0, 30)}" ist dem Betrieb nicht bekannt.`;
      if (belegt.has(q)) return `${wo}: Qualifikation „${bek.name || q}" steht schon in einem anderen Niveau.`;
      belegt.add(q);
      if (n.gruppe === "fachkraft" && bek.fachkraft !== true) return `${wo}: nur Fachkraft-Qualifikationen gehören in die Gruppe fachkraft.`;
      if ((n.gruppe === "betreuung" || n.gruppe === "assistenz") && bek.fachkraft === true)
        return `${wo}: eine Fachkraft-Qualifikation lässt sich nicht als ${n.gruppe === "betreuung" ? "Betreuung" : "Assistenz"} zählen (Q2 a).`;
      if (n.gruppe !== "betreuung" && istBetreuungsQualifikation(bek) && !unveraendert(n, gespeichert))
        return `${wo}: „${String(bek.name || q).slice(0, 40)}“ ist eine Betreuungsqualifikation (§ 43b SGB XI) und gehört nur in die Gruppe betreuung — sie zählt nie als Pflege- oder Fachkraft (Q2 a, FN-14).`;
    }
  }
  return null;
}

/** Steht das Niveau unverändert (gleiche Kennung, gleicher Inhalt; Schlüsselreihenfolge egal, AU-3) im gespeicherten Stand? */
function unveraendert(n, gespeichert) {
  if (!Array.isArray(gespeichert)) return false;
  const alt = gespeichert.find((x) => istObjekt(x) && x.id === n.id);
  return !!alt && gleich(alt, n);
}

/**
 * Verteilung der Personen eines Dienstes nach Niveau und Gruppe (Q2 a: Betreuung
 * getrennt, nie als Pflege). Eine Person zählt in dem Niveau mit der höchsten Gruppe
 * (fachkraft vor assistenz vor betreuung vor sonstige).
 *
 * M-PQ1 (Lesepfad für Altbestand): Eine Betreuungsqualifikation (istBetreuungsQualifikation) in einem Niveau außerhalb der
 * Gruppe betreuung zählt dort nicht — die Person also nie deshalb als Pflege- oder Fachkraft. Solche Niveaus stehen in
 * `hinweise` (nur Niveau und Qualifikation, keine Personen); ohne Fehlzuordnung fehlt das Feld (Ergebnis wie bisher).
 * @param {any} m
 * @param {any[]} personenImDienst
 * @param {{ qualGueltig: (m: any, p: any, qid: string, heute: string) => boolean, heute: string }} o
 */
const RANG_GRUPPE = Object.freeze({ fachkraft: 0, assistenz: 1, betreuung: 2, sonstige: 3 });

/** Indiziert Niveaus und Qualifikationen eines Betriebs einmalig (vermeidet wiederholte NFKC-/Regex-Läufe je Person). */
function pflegeIndexBauen(m) {
  const niveaus = Array.isArray(m && m.pflegeNiveaus) ? m.pflegeNiveaus.filter(istObjekt) : [];
  const quals = Array.isArray(m && m.qualifikationen) ? m.qualifikationen : [];
  const qualsById = new Map();
  const betreuungsQ = new Set();
  const flagGegenName = new Set();
  for (const q of quals) {
    if (!istObjekt(q)) continue;
    qualsById.set(q.id, q);
    const istBetreu = istBetreuungsQualifikation(q);
    if (istBetreu) betreuungsQ.add(q.id);
    else if (q.fachkraft === true && (erkannt(q.grundlage) || erkannt(q.name))) flagGegenName.add(q.id);
  }
  const niveauSortiert = niveaus.slice().sort((a, b) => RANG_GRUPPE[a.gruppe] - RANG_GRUPPE[b.gruppe] || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const niveauQuals = new Map();
  const qualFach = new Set();
  const qualAssist = new Set();
  const unbekanntFach = [];
  const unbekanntAssist = [];
  const unbekanntFachGesehen = new Set();
  const unbekanntAssistGesehen = new Set();
  for (const n of niveauSortiert) {
    const liste = Array.isArray(n.qualifikationen) ? n.qualifikationen : [];
    const gueltige = [];
    for (const q of liste) {
      if (n.gruppe !== "betreuung" && betreuungsQ.has(q)) continue;
      if (!qualsById.has(q)) {
        const qKey = String(q);
        if (n.gruppe === "fachkraft" && !unbekanntFachGesehen.has(qKey)) {
          unbekanntFachGesehen.add(qKey);
          unbekanntFach.push({ qid: qKey, niveau: n.id, name: n.name });
        } else if (n.gruppe === "assistenz" && !unbekanntAssistGesehen.has(qKey)) {
          unbekanntAssistGesehen.add(qKey);
          unbekanntAssist.push({ qid: qKey, niveau: n.id, name: n.name });
        }
        continue;
      }
      gueltige.push(q);
      if (n.gruppe === "fachkraft") qualFach.add(q);
      else if (n.gruppe === "assistenz") qualAssist.add(q);
    }
    niveauQuals.set(n.id, gueltige);
  }
  return { niveaus, niveauSortiert, niveauQuals, qualsById, betreuungsQ, flagGegenName, qualFach, qualAssist, unbekanntFach, unbekanntAssist };
}

export function pflegeVerteilung(m, personenImDienst, { qualGueltig, heute } = /** @type {any} */ ({})) {
  if (typeof qualGueltig !== "function") throw new Error("pflegeVerteilung: Qualifikationsprüfung fehlt.");
  const ix = pflegeIndexBauen(m);
  const { niveauSortiert, niveauQuals, qualsById, betreuungsQ, flagGegenName } = ix;
  const fehl = (n, q) => n.gruppe !== "betreuung" && betreuungsQ.has(q);
  const zaehl = new Map(niveauSortiert.map((n) => [n.id, 0]));
  let ohne = 0;
  for (const p of Array.isArray(personenImDienst) ? personenImDienst : []) {
    const pQuals = Array.isArray(p && p.qualifikationen) ? new Set(p.qualifikationen) : null;
    let gefunden = null;
    if (pQuals && pQuals.size) {
      /* niveauSortiert ist bereits nach (rang, id) sortiert — der erste Treffer entspricht sort()[0]. */
      for (const n of niveauSortiert) {
        const nq = niveauQuals.get(n.id);
        if (nq && nq.some((q) => pQuals.has(q) && qualGueltig(m, p, q, heute))) {
          gefunden = n;
          break;
        }
      }
    }
    if (gefunden) zaehl.set(gefunden.id, zaehl.get(gefunden.id) + 1);
    else ohne++;
  }
  const niveauListe = niveauSortiert.map((n) => ({ id: n.id, name: n.name, gruppe: n.gruppe, versorgung: n.versorgung ?? null, anzahl: zaehl.get(n.id) }));
  const summe = (g) => niveauListe.filter((n) => n.gruppe === g).reduce((s, n) => s + n.anzahl, 0);
  /* A-1 (Folgereview 2026-11-22): fachkraft === true hat Vorrang (wie die Kernquote fachkraftLage); deutet Name oder
     Grundlage dennoch auf eine Betreuungskraft, zählt sie als Fachkraft, aber nicht still — weicher Hinweis (art
     „fachkraftflag“), keine Abweisung. Mit Merkmal „betreuung“ gilt die Betreuungsregel oben (dort kein Flag-Hinweis). */
  const qName = (id) => { const q = qualsById.get(id); return String((q && q.name) || id).slice(0, 40); };
  const hinweise = niveauSortiert.flatMap((n) => {
    const liste = Array.isArray(n.qualifikationen) ? n.qualifikationen : [];
    const falsch = liste.filter((q) => fehl(n, q));
    const flag = liste.filter((q) => flagGegenName.has(q));
    return [
      ...(falsch.length ? [{ niveau: n.id, name: n.name, gruppe: n.gruppe, qualifikationen: falsch,
        text: `Niveau „${String(n.name || n.id || "").slice(0, 60)}“ enthält eine Betreuungsqualifikation (§ 43b SGB XI) außerhalb der Gruppe Betreuung. Sie zählt hier nicht und nie als Pflegekraft — bitte das Niveau berichtigen.` }] : []),
      ...(flag.length ? [{ niveau: n.id, name: n.name, gruppe: n.gruppe, art: "fachkraftflag", qualifikationen: flag,
        text: `Niveau „${String(n.name || n.id || "").slice(0, 60)}“: ${flag.map((q) => `„${qName(q)}“`).join(", ")} trägt das Fachkraft-Kennzeichen, Name oder Grundlage deuten aber auf eine Betreuungskraft (§ 43b SGB XI). Sie zählt als Fachkraft — bitte die Einordnung der Qualifikation prüfen.` }] : []),
    ];
  });
  return {
    niveaus: niveauListe,
    fachkraefte: summe("fachkraft"),
    pflegekraefte: summe("fachkraft") + summe("assistenz"),
    betreuung: summe("betreuung"),
    ohneNiveau: ohne,
    ...(hinweise.length ? { hinweise } : {}),
  };
}

/**
 * Schreibweg (Prüfung, A1): geänderte Qualifikationen des Betriebs gegen die Niveaus. Läuft, wenn sich `qualifikationen`
 * ändert — auch ohne Änderung an den Niveaus und unabhängig davon, ob das Modul wirkt (die Niveaus bleiben gespeichert).
 * Geprüft wird nur eine Qualifikation, die in einem Niveau außerhalb der Gruppe betreuung steht und sich geändert hat
 * (umbenannt, Grundlage oder Merkmal geändert, gelöscht):
 *   - wird sie dadurch Betreuungsqualifikation → abgewiesen (gehört nur in die Gruppe betreuung);
 *   - war sie im gespeicherten Stand Betreuungsqualifikation und ist es danach nicht mehr → abgewiesen (sonst zählte die
 *     Person still als Pflegekraft, ohne Hinweis).
 * Eine unveränderte Qualifikation wird nie abgewiesen (Altbestand bleibt speicherbar, keine Migration); der Lesepfad
 * (pflegeVerteilung) zählt sie dann nicht und meldet einen Hinweis. Die Gruppe betreuung ist frei: dort zählt sie
 * ohnehin nur als Betreuung.
 * A-2 (Folgereview 2026-11-22): Eine Änderung, die die Einordnung nicht ändert (vorher und nachher
 * Betreuungsqualifikation: Tippfehler, Umbenennung, präzisere Grundlage), geht durch — der Lesepfad zählt sie weiter
 * nicht und meldet weiter den Hinweis. Abgewiesen bleibt jeder Wechsel der Einordnung (in beide Richtungen, auch
 * Löschen und Fachkraft-Flag). Die Meldung nennt den Ausweg, der auch bei Modul „geplant“ oder aus ausführbar ist:
 * das Altniveau über den Ausnahmeweg der Leitung löschen (moduldatenAusnahme, Löschung), danach ist die Qualifikation
 * frei; bei wirkendem Modul genügt es, das Niveau zu berichtigen.
 * H-1 (Folgereview 2026-11-22): Typprüfung — `fachkraft` ist true, false oder fehlt, geprüft nur bei neuen oder
 * geänderten Einträgen (gleiche Kennung, anderer Inhalt), unabhängig von Niveaus und Branche; die Kernquote liest das
 * Feld truthy, das Modul nur === true. Ein unverändert gespeicherter Altbestand bleibt speicherbar (keine Migration).
 * @param {any} neuM
 * @param {any} [altM]
 * @returns {{ grund?: string }}
 */
export function pflegeQualAenderung(neuM, altM) {
  if (!istObjekt(neuM)) return {};
  const neuQ = Array.isArray(neuM.qualifikationen) ? neuM.qualifikationen : [];
  const altQ = istObjekt(altM) && Array.isArray(altM.qualifikationen) ? altM.qualifikationen : [];
  const finde = (liste, id) => liste.find((x) => istObjekt(x) && x.id === id);
  for (const q of neuQ) {
    if (!istObjekt(q) || !Object.prototype.hasOwnProperty.call(q, "fachkraft") || typeof q.fachkraft === "boolean") continue;
    if (gleich(q, finde(altQ, q.id))) continue;
    return { grund: `Qualifikation „${String(q.name || q.id || "").slice(0, 40)}“: fachkraft ist true oder false (H-1).` };
  }
  const niveaus = Array.isArray(neuM.pflegeNiveaus) ? neuM.pflegeNiveaus.filter((n) => istObjekt(n) && Array.isArray(n.qualifikationen)) : [];
  if (!niveaus.length) return {};
  const AUSWEG = "erst das Niveau berichtigen; solange das Modul nicht wirkt (geplant oder aus): das Niveau über den Ausnahmeweg der Leitung löschen (Löschung), danach die Qualifikation ändern";
  for (const n of niveaus) {
    if (n.gruppe === "betreuung") continue;
    for (const id of n.qualifikationen) {
      const neu = finde(neuQ, id);
      const alt = finde(altQ, id);
      if (gleich(neu, alt)) continue;
      const istNeu = istBetreuungsQualifikation(neu), istAlt = istBetreuungsQualifikation(alt);
      if (istNeu && istAlt) continue;
      const wo = `Niveau „${String(n.name || n.id || "").slice(0, 40)}“ (Gruppe ${String(n.gruppe).slice(0, 20)})`;
      const name = String((neu && neu.name) || (alt && alt.name) || id).slice(0, 40);
      if (istNeu)
        return { grund: `Qualifikation „${name}“ wäre danach eine Betreuungsqualifikation (§ 43b SGB XI), steht aber im ${wo}. Sie gehört nur in die Gruppe betreuung — ${AUSWEG} (Q2 a, FN-14).` };
      if (istAlt)
        return { grund: `Qualifikation „${name}“ ist eine Betreuungsqualifikation (§ 43b SGB XI) im ${wo}. Umbenennen, Grundlage oder Fachkraft-Kennzeichen ändern oder Löschen ließe sie still als Pflegekraft zählen — ${AUSWEG} (Q2 a, FN-14).` };
    }
  }
  return {};
}

/**
 * Schreibweg (Prüfung): Niveaus gegen die Qualifikationen des Betriebs.
 * @param {any} neuM
 * @param {any} [altM] gespeicherter Stand: unverändert gespeicherte Niveaus bleiben speicherbar (M-PQ1, kein stilles Umdeuten).
 * @returns {{ grund?: string }}
 */
export function pflegeZusammen(neuM, altM) {
  if (!neuM || typeof neuM !== "object") return {};
  const gespeichert = altM && typeof altM === "object" && Array.isArray(altM.pflegeNiveaus) ? altM.pflegeNiveaus : [];
  const f = pruefePflegeNiveaus(neuM.pflegeNiveaus, Array.isArray(neuM.qualifikationen) ? neuM.qualifikationen : [], gespeichert);
  return f ? { grund: f } : {};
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
 * Erzeugt „offen“-Hinweise für unbekannte Qualifikations-IDs in den für minF/minP maßgeblichen Niveaus
 * (nicht in `m.qualifikationen`, inkl. leerem Katalog) und unterdrückt für betroffene Gruppen eine stille
 * Einstufung als „verletzt“ (`0 von min`), konsistent zu `posten`/`funktionsdienst`/`tourenplan`/`revierkontrolle`.
 */
function pruefePflegeBesetzung(rb, wo, ix, minF, minP, fach, pfleg, auswerten, d) {
  const befunde = [];
  const gesehen = new Set();
  const sammle = (eintraege) => {
    for (let i = 0; i < eintraege.length; i += 1) {
      const qid = eintraege[i].qid;
      if (gesehen.has(qid)) continue;
      gesehen.add(qid);
      const f = alsEinteilungsBefund(rb, {
        zustand: "offen",
        text: `${wo}: Qualifikation „${qid.slice(0, 30)}“ ist nicht bekannt — nicht bewertbar`,
      });
      if (f) befunde.push(f);
    }
  };
  if (minF > 0 || minP > 0) sammle(ix.unbekanntFach);
  if (minP > 0) sammle(ix.unbekanntAssist);
  const hatUnbekFach = ix.unbekanntFach.length > 0;
  const hatUnbekPfleg = hatUnbekFach || ix.unbekanntAssist.length > 0;
  const pruefe = (min, l, was, unbekannt) => {
    if (min <= 0 || unbekannt) return;
    const r = { ...rb, bezeichnung: `Mindestbesetzung ${was}`, parameter: { anforderungen: [{ art: "anzahl", min }] } };
    const e = auswerten(r, { personen: l, datum: d });
    if (e.status === "verletzt") {
      const f = alsEinteilungsBefund(r, { ...e, text: `${wo}: ${l.length} von ${min} ${was} besetzt` });
      if (f) befunde.push(f);
    }
  };
  pruefe(minF, fach, "Fachkräften", hatUnbekFach);
  pruefe(minP, pfleg, "Pflegekräften", hatUnbekPfleg);
  return befunde;
}

/**
 * Einmaliger O(Q + N)-Index der Pflegeniveaus und Qualifikationen eines Betriebs (wie bereitschaftIndex in W67).
 * Nur für unveränderte Bestands-Schnappschüsse verwenden.
 * @param {any} m
 */
export function pflegequalIndex(m) {
  const ix = pflegeIndexBauen(m);
  return {
    mandant: m,
    ix,
    hatNiveaus: ix.niveaus.length > 0,
    schichtCache: new WeakMap(),
    metaByModule: new WeakMap(),
  };
}

/**
 * Befunde zur Besetzung eines Dienstes nach Qualifikationsniveau (Q3 b): Fachkräfte und Pflegekräfte (ohne Betreuung) gegen
 * die Mindestwerte des Betriebs (Moduleinstellung). Wert 0 oder fehlend = keine Prüfung; inaktives Modul = keine Befunde.
 * Die Person (Einteilung, Vertretung oder Ersatzkandidat) zählt mit; wer ausfällt, steht nicht in `personen` (Ausfall).
 * Ohne eingerichtete Niveaus: „offen“ (nicht bewertbar), kein Verstoß. Nur Hinweis, sperrt nie.
 * @param {any} m
 * @param {any} da
 * @param {string} d
 * @param {any} person
 * @param {any[]} personen alle im Dienst
 * @param {{ auswerten: (r: any, k: any) => any, qualGueltig: (m: any, p: any, qid: string, heute: string) => boolean, heute: string, module?: readonly any[], index?: ReturnType<typeof pflegequalIndex> | null }} o
 */
export function pflegequalBefunde(m, da, d, person, personen, { auswerten, qualGueltig, heute, module = BRANCHENMODULE, index = null } = /** @type {any} */ ({})) {
  if (!istObjekt(person) || !istObjekt(da)) return [];
  const nutzeIndex = index && index.mandant === m ? index : null;
  let minF = 0;
  let minP = 0;
  if (nutzeIndex && nutzeIndex.metaByModule && Array.isArray(module)) {
    let meta = nutzeIndex.metaByModule.get(module);
    if (!meta) {
      const aktiv = modulAktiv(m, "pflegequal", module);
      if (aktiv) {
        const par = modulParameter(m, "pflegequal", module);
        meta = {
          aktiv: true,
          minF: Number.isInteger(par.mindestFachkraefte) ? par.mindestFachkraefte : 0,
          minP: Number.isInteger(par.mindestPflegekraefte) ? par.mindestPflegekraefte : 0,
        };
      } else {
        meta = { aktiv: false, minF: 0, minP: 0 };
      }
      nutzeIndex.metaByModule.set(module, meta);
    }
    if (!meta.aktiv) return [];
    minF = meta.minF;
    minP = meta.minP;
  } else {
    if (!modulAktiv(m, "pflegequal", module)) return [];
    const par = modulParameter(m, "pflegequal", module);
    minF = Number.isInteger(par.mindestFachkraefte) ? par.mindestFachkraefte : 0;
    minP = Number.isInteger(par.mindestPflegekraefte) ? par.mindestPflegekraefte : 0;
  }
  if (minF <= 0 && minP <= 0) return [];
  if (typeof auswerten !== "function" || typeof qualGueltig !== "function") throw new Error("pflegequalBefunde: Auswertung oder Qualifikationsprüfung fehlt.");
  const wo = `Dienst ${String(da.name || da.id).slice(0, 40)}`;
  const rb = regelNach("PFLEGEQUAL-BESETZUNG-01");
  const hatNiveaus = nutzeIndex ? nutzeIndex.hatNiveaus : (Array.isArray(m && m.pflegeNiveaus) && m.pflegeNiveaus.some(istObjekt));
  if (!hatNiveaus) {
    const f = alsEinteilungsBefund(rb, { zustand: "offen", text: `${wo}: Pflegeniveaus sind nicht eingerichtet — Besetzung nach Qualifikation nicht bewertbar` });
    return f ? [f] : [];
  }

  /* O(1)-Schicht-Cache bei explizitem Bestands-Index (wie bereitschaftIndex in W67):
     gilt nur, wenn `person` bereits in derselben `personen`-Referenz enthalten ist. */
  if (nutzeIndex && Array.isArray(personen)) {
    let nachSchluessel = nutzeIndex.schichtCache.get(personen);
    if (!nachSchluessel) {
      nachSchluessel = new Map();
      nutzeIndex.schichtCache.set(personen, nachSchluessel);
    }
    const cacheKey = `${d}|${da.id}|${heute}|${minF}|${minP}`;
    let cached = nachSchluessel.get(cacheKey);
    if (!cached || cached.qualGueltig !== qualGueltig || cached.auswerten !== auswerten) {
      const ix = nutzeIndex.ix;
      const qualFach = ix.qualFach;
      const qualAssist = ix.qualAssist;
      const idSet = new Set();
      const fach = [];
      const pfleg = [];
      for (let i = 0; i < personen.length; i += 1) {
        const p = personen[i];
        if (!istObjekt(p)) continue;
        if (p.id !== undefined && p.id !== null) {
          const k = String(p.id);
          if (idSet.has(k)) continue;
          idSet.add(k);
        }
        const pQuals = Array.isArray(p.qualifikationen) ? p.qualifikationen : null;
        if (!pQuals || !pQuals.length) continue;
        let istFach = false;
        let istPfleg = false;
        for (let j = 0; j < pQuals.length; j += 1) {
          const q = pQuals[j];
          if (qualFach.has(q) && qualGueltig(m, p, q, heute)) {
            istFach = true;
            istPfleg = true;
            break;
          }
          if (!istPfleg && qualAssist.has(q) && qualGueltig(m, p, q, heute)) {
            istPfleg = true;
          }
        }
        if (istFach) fach.push({ id: p.id });
        if (istPfleg) pfleg.push({ id: p.id });
      }
      const befunde = pruefePflegeBesetzung(rb, wo, ix, minF, minP, fach, pfleg, auswerten, d);
      cached = { qualGueltig, auswerten, idSet, fach, pfleg, befunde, vorschauCache: new Map() };
      nachSchluessel.set(cacheKey, cached);
    }
    const pKey = person.id !== undefined && person.id !== null ? String(person.id) : null;
    if (pKey === null || cached.idSet.has(pKey)) return cached.befunde;
    /* Person ist noch nicht in `personen` (z. B. Einteilungs-Vorschau): nur die eine Person ergänzen (O(Q)). */
    const pQuals = Array.isArray(person.qualifikationen) ? person.qualifikationen : null;
    let pFach = false;
    let pPfleg = false;
    if (pQuals && pQuals.length) {
      const ix = nutzeIndex.ix;
      for (let j = 0; j < pQuals.length; j += 1) {
        const q = pQuals[j];
        if (ix.qualFach.has(q) && qualGueltig(m, person, q, heute)) {
          pFach = true;
          pPfleg = true;
          break;
        }
        if (!pPfleg && ix.qualAssist.has(q) && qualGueltig(m, person, q, heute)) pPfleg = true;
      }
    }
    if (!pFach && !pPfleg) return cached.befunde;
    const istStandardAuswerten = /** @type {any} */ (auswerten).istStandardRegelpruefung === true;
    const vKey = istStandardAuswerten ? `${pFach ? 1 : 0}|${pPfleg ? 1 : 0}` : null;
    if (vKey !== null && cached.vorschauCache.has(vKey)) return cached.vorschauCache.get(vKey);
    const fachMit = pFach ? [...cached.fach, { id: person.id }] : cached.fach;
    const pflegMit = pPfleg ? [...cached.pfleg, { id: person.id }] : cached.pfleg;
    const erg = pruefePflegeBesetzung(rb, wo, nutzeIndex.ix, minF, minP, fachMit, pflegMit, auswerten, d);
    if (vKey !== null) cached.vorschauCache.set(vKey, erg);
    return erg;
  }

  /* Pfad ohne Index (einzelner Aufruf): ein einziger Durchlauf ohne mehrfache Zwischenlisten. */
  const raw = Array.isArray(personen) ? personen : [];
  const gesehen = new Set();
  const ix = pflegeIndexBauen(m);
  const qualFach = ix.qualFach;
  const qualAssist = ix.qualAssist;
  const fach = [];
  const pfleg = [];
  let hatPerson = false;
  const zaehlePerson = (p) => {
    const pQuals = Array.isArray(p.qualifikationen) ? p.qualifikationen : null;
    if (!pQuals || !pQuals.length) return;
    let istFach = false;
    let istPfleg = false;
    for (let j = 0; j < pQuals.length; j += 1) {
      const q = pQuals[j];
      if (qualFach.has(q) && qualGueltig(m, p, q, heute)) {
        istFach = true;
        istPfleg = true;
        break;
      }
      if (!istPfleg && qualAssist.has(q) && qualGueltig(m, p, q, heute)) {
        istPfleg = true;
      }
    }
    if (istFach) fach.push({ id: p.id });
    if (istPfleg) pfleg.push({ id: p.id });
  };
  for (let i = 0; i < raw.length; i += 1) {
    const x = raw[i];
    if (!istObjekt(x)) continue;
    if (x.id === person.id) hatPerson = true;
    if (x.id !== undefined && x.id !== null) {
      const k = String(x.id);
      if (gesehen.has(k)) continue;
      gesehen.add(k);
    }
    zaehlePerson(x);
  }
  if (!hatPerson) {
    const pk = person.id !== undefined && person.id !== null ? String(person.id) : null;
    if (pk === null || !gesehen.has(pk)) zaehlePerson(person);
  }
  return pruefePflegeBesetzung(rb, wo, ix, minF, minP, fach, pfleg, auswerten, d);
}
