/* ==========================================================================
   TEILROLLEN UND PLANWIRKUNG (IMP-6, Vorbedingung 1 vor AN) — Vorgabe AUS

   Beschäftigte, Schichtverantwortung und Betriebsrat sehen höchstens die eigene
   Zuordnung (Q4); der Betriebsrat liest keine Modelle. Ihre Oberflächen rechnen
   deshalb nie selbst nach den Modellen. Bei eingeschalteter Planwirkung
   (CENTRIC_SCHICHTMODELL_WIRKUNG, nur genau "true") gilt für sie:

   1. Sicht (schichtfolgeFuerSicht): GET /api/bestand liefert den vom Server
      gerechneten Dienst der Personen ihrer Sicht im Sichtfenster (SICHTFENSTER,
      wie die Schichtverantwortung) — nur Dienstkennungen je Tag (W71 P6 (7), P2-30 B: an
      Tagen ohne Modell { l: "k" }, bei Klärung { l: "u" }), nie Modelle,
      Modellnamen, Zuordnungen, Versatz oder Gültigkeit. W201 (P2-29 Variante B,
      Betreiberentscheidung 03.12. A-3): einheitlich für ALLE Personen der Sicht mit
      Schichtfolge und jeden Tag, ohne null-Marke für das Betriebsmodell — die Angabe
      verrät nicht, wer eine eigene Zuordnung hat; sie trägt nur den Dienst, den der
      Plan ohnehin zeigt. null nur, wo es nicht an der Zuordnung hängt (Entwurfstag für
      Beschäftigte, P2-31 B; Tag außerhalb des Geltungsbereichs des Betriebsrats, W186).
   2. Schreibweg (abweichungenTeilrollen): Änderungen an Abweichungen werden mit
      dem Modelldienst verglichen, nicht mit der Annahme des Clients:
      - Abweichung gleich dem Modelldienst → entfällt (sie ist der Plan).
      - Gelöschte Abweichung ohne Kennzeichen „server“ (der Client rechnete mit
        der Betriebsfolge) an einem Tag, an dem Modell und Betriebsfolge
        verschieden sind → ausdrücklich der Dienst der Betriebsfolge — das, was
        der Client als Plan zeigte. Nie still der Modelldienst.
      - Mit Kennzeichen (der Client rechnete mit dem Dienst des Servers) bleibt
        die Löschung: Plan = Modelldienst.
      Das Kennzeichen erweitert keine Schreibrechte: Es entscheidet nur, wie eine
      eigene Löschung im eigenen Bereich gelesen wird; beide Ergebnisse könnte der
      Client auch ausdrücklich setzen. Die Rechteprüfung (rechte.mjs) läuft danach
      unverändert.
      Kein Abfrageorakel (Review #436 B1): Entschieden werden NUR Schlüssel, die die
      Schichtverantwortung sieht UND schreiben darf — Person in ihrer Sicht, Tag im
      Sichtfenster (wie die GET-Angabe), Einheit am Tag = eigener Bereich (dieselbe
      Regel wie rechte.mjs). Alles andere geht unverändert an die Rechteprüfung:
      gleicher Status und gleicher Stand wie bei AUS. Sonst verriete 200/403 den
      Modelldienst fremder Zuordnungen (Q4). Andere Teilrollen schreiben keine
      Abweichungen; für sie und den Betreiber bleibt der Rumpf unverändert.

   3. Eigenes Soll (sollFuerEigenePerson): Beschäftigte und Schichtverantwortung mit eigener Zuordnung bekommen das Tagessoll
      NUR der eigenen Person nach ihrem Modell (`sollServer`). Sie rechnen Monatssoll und Stundenkonto sonst mit der Betriebsfolge
      und zeigten andere Zahlen als Leitung, Planung und Lohnexport (Nachtmodell, Wochenendmodell). Nur Zahlen der eigenen Person;
      kein Modell, keine Zuordnung, keine Angabe zu anderen. Der Betriebsrat bekommt es nicht (liest keine Modelle, auch nicht
      das eigene).

   AUS (Vorgabe): beide Wege geben ihre Eingabe unverändert zurück bzw. null —
   keine Angabe in der Antwort, kein Unterschied beim Schreiben. Volle Rollen
   (Planung, Leitung, Kundenrolle) rechnen selbst und bleiben unberührt.
   docs/acc45/IMP-6-MEHRFACHMODELLE.md, „Teilrollen: vom Server gerechneter Dienst“.
   ========================================================================== */
import { schichtmodellWirkungAktiv, schichtmodellGesperrt, schichtmodellStichtag, folgtNurBetriebsmodell, schichtmodellWirkungAm, schichtmodellLageAm, planDienst, einheitAm, einheitDienst, teilzeitDienst, imSchichtdienstAm } from "./fachpruefung.mjs";
import { schreibumfang, darf, SCHREIBEN_VOLL, eigeneEinheit, einheitAm as einheitAmRechte } from "./rechte.mjs";
import { SICHTFENSTER } from "./sicht.mjs";
import { addDays } from "./regelwerk.mjs";
import { istEntwurfstag, entwurfVerbergenFuer } from "./planfreigabe.mjs";
import { sollTag } from "./monatssoll.mjs";

const liste = (w) => (Array.isArray(w) ? w : []).filter((x) => x && typeof x === "object");
const TAG = /^\d{4}-\d{2}-\d{2}$/;

/** Sieht und pflegt diese Rolle ALLE Zuordnungen (Vollschreibrecht, org.edit oder pattern.edit, staff.edit — wie
 *  rechte.mjs)? Nur sie rechnet selbst nach den Modellen; alle anderen Rollen sind Teilrollen. */
export function vollsichtSchichtmodelle(rolle) {
  return schreibumfang(rolle) === SCHREIBEN_VOLL && (darf(rolle, "org.edit") || darf(rolle, "pattern.edit")) && darf(rolle, "staff.edit");
}

/** Folgt die Person an diesem Tag dem Betriebsmodell (oder keiner Folge: Springer, nicht im Schichtdienst)? */
const betriebsLage = (l) => l.art === "ohne" || (l.art === "dienst" && l.quelle === "betrieb");

/**
 * Der gerechnete Dienst für eine Teilrolle (GET /api/bestand), oder null (AUS, keine Daten).
 * W71 P2-31 Variante B [S] (Betreiberentscheidung 03.12. A-3, IMP-6 B4): Für Beschäftigte gehen Entwurfstage als null
 * hinaus — dieselbe Regel wie planOhneEntwurf (sicht.mjs) für die Abweichungen: nur mit aktiver Planfreigabe, ein Tag
 * nach heute in einem nicht freigegebenen Monat (planfreigabe.mjs, istEntwurfstag). Ihre Oberfläche zeigt dort ohnehin
 * keinen Plan; die Antwort trug aber den gerechneten Dienst, etwa eine noch nicht freigegebene Umstellung auf ein anderes
 * Modell. Schichtverantwortung und Betriebsrat sehen Entwürfe wie in der Sicht.
 * @param {any} roh gespeicherter eigener Betrieb (mit Zuordnungen und Modellen)
 * @param {any} sicht derselbe Betrieb in der Sicht der Rolle (bestimmt, welche Personen vorkommen dürfen)
 * @param {string} heute JJJJ-MM-TT (Europe/Berlin)
 * @param {{ rolle?: string, tagSichtbar?: (pid: any, tag: string) => boolean, brVerbergen?: boolean }} [o] Rolle der Sitzung; tagSichtbar: W186 Geltungsbereich
 * @returns {null | { von: string, bis: string, personen: Record<string, any[]> }}
 */
export function schichtfolgeFuerSicht(roh, sicht, heute, fenster = SICHTFENSTER, o = {}) {
  const rolle = o && typeof o === "object" ? o.rolle : undefined;
  /* W186 (F32 b): Betriebsrat ohne Person — nur Tage im Geltungsbereich (sicht.mjs brGeltungTagFuer); sonst kein Prädikat. */
  const tagSichtbar = o && typeof o === "object" && typeof o.tagSichtbar === "function" ? o.tagSichtbar : null;
  if (!schichtmodellWirkungAktiv() || !roh || !sicht || typeof heute !== "string" || !TAG.test(heute)) return null;
  /* Planwirkung für genau einen Betrieb: Ein Betrieb, für den sie gesperrt ist (nicht freigegeben, noch nicht festgeschrieben,
     ungültiger Beginn), bekommt wie bei AUS keinen Dienst des Servers — sonst sähen seine Teilrollen außerhalb des Sichtfensters
     keinen Plan (E-9, schichtmodell-sperre.mjs; pruefungen/wirkung-einzelbetrieb-teilrollen.test.js). */
  if (schichtmodellGesperrt(roh)) return null;
  const entwurfVerbergen = entwurfVerbergenFuer(roh, rolle, o && typeof o === "object" ? o.brVerbergen : undefined);
  const von = addDays(heute, -fenster.vorTage), bis = addDays(heute, fenster.nachTage);
  const sichtbar = new Set(liste(sicht.personen).filter((p) => p.id !== undefined && p.id !== null).map((p) => String(p.id)));
  /** @type {Record<string, any[]>} */
  const personen = {};
  for (const p of liste(roh.personen)) {
    /* W201 P2-29 B: auch Personen, die nur dem Betriebsmodell folgen — sonst verriete die Schlüsselmenge die Zuordnung. */
    if (!sichtbar.has(String(p.id)) || p.springer || p.imSchichtdienst === false) continue;
    const reihe = [];
    let sichtbareTage = 0;
    for (let d = von; d <= bis; d = addDays(d, 1)) {
      if (tagSichtbar && !tagSichtbar(p.id, d)) { reihe.push(null); continue; }
      sichtbareTage += 1;
      if (entwurfVerbergen && istEntwurfstag(roh, d, heute)) { reihe.push(null); continue; }   // P2-31 B: Entwurfstag
      const l = schichtmodellLageAm(roh, p, d);
      if (!schichtmodellWirkungAm(d, roh) || betriebsLage(l)) {                 // vor dem Stichtag (P2-27) bzw. Betriebsmodell
        /* W201 P2-29 B: kein null — derselbe Ausdruck, den die Oberfläche selbst rechnete (Folge der Einheit am Tag, Plan mit
           Teilzeit), also derselbe Wert wie bei einer Person mit gleichem Dienst aus einem eigenen Modell. */
        const eid = einheitAm(p, d);
        const folge = eid && imSchichtdienstAm(p, d) ? einheitDienst(roh, eid, d) : null;
        const rb = folge || "-";
        /* wie planDienst im Zweig AUS/Betriebsmodell, aber ohne die Angabe des Clients (serverFolge) zu lesen */
        const pb = (folge ? teilzeitDienst(roh, p, d, folge) : null) || "-";
        reihe.push(rb === pb ? rb : [rb, pb]);
        continue;
      }
      /* W71 P6 (7), P2-30 B: Lage-Art statt „frei“ — nur „kein Modell“ oder „Klärung“, nie Modell, Zuordnung oder Grund. */
      if (l.art === "keine") { reihe.push({ l: "k" }); continue; }
      if (l.art === "uneindeutig" || l.art === "ungueltig") { reihe.push({ l: "u" }); continue; }
      const r = l.art === "dienst" && l.dienstId ? String(l.dienstId) : "-";
      const plan = planDienst(roh, p, d);
      const pl = plan ? String(plan) : "-";
      reihe.push(r === pl ? r : [r, pl]);
    }
    if (tagSichtbar && !sichtbareTage) continue;                                // keinen Tag im Geltungsbereich: nicht nennen
    personen[String(p.id)] = reihe;
  }
  return { von, bis, personen };
}

/**
 * W201 (P2-29 B, Ruhezeit-Nebenkanal aus Review #436): Ändert die Schichtverantwortung bei Planwirkung eine Abweichung
 * außerhalb des Sichtfensters? Dort kennt sie den Dienst nicht (schichtfolgeServer endet am Fenster); die Schutzprüfung
 * rechnet aber mit dem wahren Plan, und ihre Antwort (etwa 403 Ruhezeit statt 200) verriete den Modelldienst am Nachbartag.
 * Der Aufrufer weist eine solche Änderung deshalb einheitlich ab — vor jeder Schutzrechnung und unabhängig von Person,
 * Bereich und Zuordnung (nur der Tag zählt). Die Schutzregel selbst bleibt unverändert.
 * AUS, volle Rollen und andere Teilrollen (sie schreiben keine Abweichungen; rechte.mjs weist sie ab): null.
 * Verglichen wird wie in abweichungenTeilrollen mit der Sicht der Rolle; unveränderte Einträge zählen nicht.
 * @param {any} bestand übermittelter Rumpf ({ mandanten })
 * @param {{ roh: any, sicht: any, rolle: string, heute: string }} o
 * @returns {null | string} der erste geänderte Schlüssel außerhalb des Fensters
 */
export function aenderungAusserhalbFenster(bestand, { roh, sicht, rolle, heute }, fenster = SICHTFENSTER) {
  if (!schichtmodellWirkungAktiv() || vollsichtSchichtmodelle(rolle) || rolle !== "subplaner") return null;
  if (schichtmodellGesperrt(roh)) return null;                                 // Planwirkung für diesen Betrieb gesperrt: wie AUS
  if (typeof heute !== "string" || !TAG.test(heute) || !bestand || !Array.isArray(bestand.mandanten) || !roh || typeof roh.id !== "string") return null;
  const neuM = bestand.mandanten.find((x) => x && typeof x === "object" && x.id === roh.id);
  const neuAb = neuM && neuM.abweichungen;
  if (!neuAb || typeof neuAb !== "object" || Array.isArray(neuAb)) return null;            // Form prüft rechte.mjs
  const altAb = sicht && sicht.abweichungen && typeof sicht.abweichungen === "object" ? sicht.abweichungen : {};
  const von = addDays(heute, -fenster.vorTage), bis = addDays(heute, fenster.nachTage);
  for (const k of new Set([...Object.keys(altAb), ...Object.keys(neuAb)])) {
    if (altAb[k] === neuAb[k]) continue;
    const tag = String(k).split("|")[1] || "";
    if (TAG.test(tag) && (tag < von || tag > bis)) return k;
  }
  return null;
}

/**
 * Schreibweg der Teilrollen: die übermittelten Abweichungen des eigenen Betriebs gegen den Modelldienst entscheiden.
 * Gibt den Rumpf unverändert zurück (AUS, volle Rolle, nichts zu entscheiden) oder eine Kopie mit angepassten
 * Abweichungen. Verglichen wird mit dem, was die Rolle gelesen hat (Sicht des gespeicherten Stands) — ein für sie
 * unsichtbarer Eintrag gilt nie als gelöscht.
 * @param {any} bestand übermittelter Rumpf ({ mandanten })
 * @param {{ roh: any, sicht: any, rolle: string, person: any, heute: string, basisServer: boolean }} o roh = gespeicherter
 *   eigener Betrieb, sicht = derselbe Betrieb in der Sicht der Rolle, person = Person der Sitzung, heute = JJJJ-MM-TT
 */
export function abweichungenTeilrollen(bestand, { roh, sicht, rolle, person, heute, basisServer }, fenster = SICHTFENSTER) {
  if (!schichtmodellWirkungAktiv() || vollsichtSchichtmodelle(rolle)) return bestand;
  if (schichtmodellGesperrt(roh)) return bestand;                              // Planwirkung für diesen Betrieb gesperrt: wie AUS
  /* Nur die Schichtverantwortung schreibt Abweichungen (rechte.mjs einheitZusammen); alle anderen: unverändert. */
  if (rolle !== "subplaner" || person === null || person === undefined || typeof heute !== "string" || !TAG.test(heute)) return bestand;
  if (!bestand || !Array.isArray(bestand.mandanten) || !roh || typeof roh.id !== "string") return bestand;
  const i = bestand.mandanten.findIndex((x) => x && typeof x === "object" && x.id === roh.id);
  if (i < 0) return bestand;
  const neuM = bestand.mandanten[i];
  const neuAb = neuM.abweichungen;
  if (!neuAb || typeof neuAb !== "object" || Array.isArray(neuAb)) return bestand;          // Form prüft rechte.mjs
  const altAb = sicht && sicht.abweichungen && typeof sicht.abweichungen === "object" ? sicht.abweichungen : {};
  const personen = new Map(liste(roh.personen).map((p) => [String(p.id), p]));
  const ich = personen.get(String(person));
  const eigene = ich ? eigeneEinheit(roh, ich) : null;
  if (!eigene) return bestand;
  const sichtbar = new Set(liste(sicht && sicht.personen).filter((p) => p.id !== undefined && p.id !== null).map((p) => String(p.id)));
  const von = addDays(heute, -fenster.vorTage), bis = addDays(heute, fenster.nachTage);
  let aus = null;
  for (const k of new Set([...Object.keys(altAb), ...Object.keys(neuAb)])) {
    if (altAb[k] === neuAb[k]) continue;
    const [pid, tag] = String(k).split("|");
    const p = personen.get(pid);
    if (!p || !TAG.test(tag || "")) continue;                                  // ungültig: entscheidet rechte.mjs
    /* B1: nur, was die Rolle sieht und schreiben darf, im Fenster — sonst unverändert an die Rechteprüfung */
    if (!sichtbar.has(pid) || tag < von || tag > bis || einheitAmRechte(p, tag) !== eigene) continue;
    const l = schichtmodellLageAm(roh, p, tag);
    if (!schichtmodellWirkungAm(tag, roh) || betriebsLage(l)) continue;             // Betriebsmodell oder vor dem Stichtag (P2-27): wie bisher
    const modell = l.art === "dienst" && l.dienstId ? String(l.dienstId) : "-";
    if (neuAb[k] === undefined) {
      if (basisServer) continue;                                               // Plan des Clients = Modelldienst
      const eid = einheitAm(p, tag);
      const folge = (eid ? einheitDienst(roh, eid, tag) : null) || "-";        // Plan, den der Client sah
      if (folge === modell) continue;
      if (!aus) aus = { ...neuAb };
      aus[k] = folge;
    } else if (neuAb[k] === modell) {
      if (!aus) aus = { ...neuAb };
      delete aus[k];                                                           // gleich dem Modelldienst: keine Abweichung
    }
  }
  if (!aus) return bestand;
  const mandanten = [...bestand.mandanten];
  mandanten[i] = { ...neuM, abweichungen: aus };
  return { ...bestand, mandanten };
}

/** Fenster des Soll-Verlaufs: der Konto-Übertrag braucht das Vorjahr, das Konto selbst höchstens den Monat nach heute. */
export const SOLL_FENSTER = Object.freeze({ vorTage: 400, nachTage: 62 });
/**
 * Das Tagessoll der eigenen Person nach ihrem Schichtmodell für die Oberfläche einer Teilrolle (GET /api/bestand `sollServer`),
 * oder null (Wirkung aus oder für den Betrieb gesperrt, volle Rolle, Betriebsrat, keine Person, Person folgt nur dem Betriebsmodell).
 * Je Tag h[i]: Soll in Stunden, wo die Rechenstelle (monatssoll.mjs sollTag) nach der Schichtfolge rechnet — null, wo die Oberfläche
 * dasselbe selbst richtig rechnet (Werktage, Arbeitszeitverteilung, Tage vor dem Wirkungsbeginn).
 * @param {any} roh gespeicherter eigener Betrieb @param {any} personId Kennung der Person der Sitzung @param {string} heute JJJJ-MM-TT
 * @param {{ rolle?: string }} [o]
 * @returns {null | { person: string, von: string, bis: string, h: (number | null)[] }}
 */
export function sollFuerEigenePerson(roh, personId, heute, o = {}) {
  if (!schichtmodellWirkungAktiv() || !roh || typeof heute !== "string" || !TAG.test(heute) || personId === null || personId === undefined) return null;
  const rolle = o && typeof o === "object" ? o.rolle : undefined;
  if (rolle === "betriebsrat" || rolle === "betreiber" || (rolle !== undefined && vollsichtSchichtmodelle(rolle))) return null;
  if (schichtmodellGesperrt(roh)) return null;
  const p = liste(roh.personen).find((x) => String(x.id) === String(personId));
  if (!p || p.springer || p.imSchichtdienst === false || folgtNurBetriebsmodell(p)) return null;
  const beginn = schichtmodellStichtag(roh);
  if (!beginn) return null;
  const heuteVor = addDays(heute, -SOLL_FENSTER.vorTage);
  const von = beginn > heuteVor ? beginn : heuteVor, bis = addDays(heute, SOLL_FENSTER.nachTage);
  if (von > bis) return null;
  /** @type {(number | null)[]} */ const h = [];
  for (let d = von; d <= bis; d = addDays(d, 1)) {
    const t = schichtmodellWirkungAm(d, roh) ? sollTag(roh, p, d) : null;
    h.push(t && t.grundlage === "folge" ? Math.round(t.stunden * 10000) / 10000 : null);
  }
  return h.some((v) => v !== null) ? { person: String(p.id), von, bis, h } : null;
}
