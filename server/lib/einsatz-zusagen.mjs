/* ==========================================================================
   EINSATZ ZUSAGEN — Serverweg (WP-23 Option C, Entscheidung 4 des Koordinators, 2026-12-03)

   Eine Einsatzanfrage der Planung (assistenz.js einsatzanfrage: anfragen[] mit typ "einsatz", status "offen", von = bis,
   dienstId, personId) ist das Angebot. Sagt die angefragte Person zu, wirkt die Zusage im aktivierten Betrieb direkt —
   über denselben Kern wie der Sofortweg (plan-sofort.mjs sofortKern/sofortSchreiben): neue Version `sofortaenderung`,
   Verlauf, Spiegel freigaben[ym], Mitteilung, Abbild, Raumsperre, erwarteter Stand.
   POST /api/einsatz-zusagen { anfrage }
   - Die Berechtigung ist das Angebot, kein plan.edit: ein offenes Angebot der Planung an GENAU die Person der Sitzung
     (aktive Person des Betriebs) für GENAU diese Zelle. Fremde, beantwortete, unbekannte und fehlerhafte Angebote
     antworten gleich (angebot-unbekannt, 404) — kein Existenzorakel.
   - Nur heute und künftige Tage eines Monats mit Version im aktivierten Betrieb, nicht abgeschlossen; sonst
     keine-version / vergangen / monat-abgeschlossen. Basisversion ist die aktuelle (der Server liest sie unter der Sperre).
   - Im selben Schreiben wie bisher beantworteEinsatz (plan.js): das Angebot „genehmigt“, ein Einspringer-Eintrag, die
     übrigen offenen Angebote derselben Lücke (Tag und Dienst) „abgelehnt“ mit „anderweitig besetzt“.
   - Nur Angebote mit der Herkunftsmarke des Servers (einsatzangebot.mjs, Review W10 H-3): selbst angelegte Anfragen
     zählen nie. Die Lücke muss noch bestehen (L-24: Dienst am Tag unterbesetzt, sonst luecke-geschlossen; ohne
     festgelegten Bedarf entscheidet das Angebot).
   - Fachprüfung verbindlich, nur über die eigene Zelle (Bereich: die Person selbst): sperrend → befund-sperrt; warnend →
     planung-entscheidet mit Hinweistext, ohne Befunde (Beschäftigte bestätigen nicht — die Planung entscheidet). Hat die Person den Dienst schon, wirkt
     die Zusage ohne neue Version (nur das Angebot und der Einspringer-Eintrag).
   - Antwort und Spur nur Zahlen; die Kennungen der Mitteilungen gehen als `zustellen` an den Aufrufer.
   - Review W10 I-d: Ist ein Bedarf von 2 oder mehr offen, verfallen die übrigen Angebote derselben Lücke nur, wenn die
     Lücke nach der Zusage wirklich geschlossen ist (ohne festgelegten Bedarf wie bisher: sie verfallen).
   - Review W10 I-e: Jede Zusage erzeugt eine kurze Mitteilung an die anbietende Person der Planung (reservierte Kennung
     „n-einsatz-<Anfrage>“, nur vom Server; nur an eine aktive Person), zugestellt über den Aufrufer wie beim Sofortweg.
     L-27: eigene Art `einsatzZugesagt` (nicht dringend, neutraler Titel). I-g: nur an eine Person mit plan.edit.*.

   Review W10 M-12, Entscheidung Variante (a): Der bisherige Weg (PUT) war für Beschäftigte wirkungslos — der Server
   verwarf Status und Abweichung. Deshalb sind Zusage und Absage unabhängig von ENTWURFSMODELL_AN erreichbar; nur der
   versionsbezogene Teil (neue Version über den Sofortweg) bleibt dunkel. Ohne Schalter, im nicht aktivierten Betrieb
   und in Monaten ohne Version: dieselben Prüfungen, die Zelle direkt in `abweichungen`, ohne Version (direktZusagen).
   Der Schalter-Parameter ist nur für Prüfungen.
   ========================================================================== */
import { ENTWURFSMODELL_AN, betriebMarkiert, pruefeEntwurfsmodell } from "./entwurfsmodell.mjs";
import { aktivePerson } from "./plan-entwurf.mjs";
import { darf } from "./rechte.mjs";
import { sofortKern, sofortSchreiben } from "./plan-sofort.mjs";
import { fachlich, eigenerBetrieb } from "./plan-veroeffentlichen.mjs";
import { monatAbgeschlossen } from "./monatsabschluss.mjs";
import { bestandLesenStreng, bestandSchreiben, unterRaumsperre } from "./bestand.mjs";
import { pruefeGestalt } from "./gestalt.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { randomBytes } from "node:crypto";
import { hatAngebotsmarke, angeboteVerfallen, istSystemAngebot } from "./einsatzangebot.mjs";
import { besetzung } from "./engine/plan.mjs";
import { servermitteilung } from "./mitteilungen.mjs";
import { AUSFALLKETTE_AN, istAusfallketteAktiv } from "./ausfallkette.mjs";

/** Codes und ihr Status. */
export const ZUSAGE_STATUS = Object.freeze({
  "keine-berechtigung": 403, "anfrage-ungueltig": 400, "entwurfsmodell-aus": 409, "betrieb-unbekannt": 404,
  "angebot-unbekannt": 404, "monat-abgeschlossen": 409, "vergangen": 409, "keine-version": 409, "entwurf-unstimmig": 409,
  "konflikt": 409, "bestand-grenze": 422, "schreiben-fehlgeschlagen": 503, "schreiben-unklar": 500,
  "befund-sperrt": 409, "bestaetigung-noetig": 409, "bestaetigung-ungueltig": 422, "pruefung-zu-lang": 503,
  "veroeffentlichung-geaendert": 409, "keine-aenderung": 409, "luecke-geschlossen": 409, "planung-entscheidet": 409,
});
/** Entscheidung des Koordinators (H-3, 4.): Warnungen bestätigen Beschäftigte nicht — die Planung entscheidet. */
export const PLANUNG_ENTSCHEIDET = "Die Regelprüfung meldet einen Hinweis zu diesem Einsatz. Die Planung muss entscheiden — deine Zusage ist noch nicht eingetragen.";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const KENNUNG = /^[A-Za-z0-9_.-]{1,64}$/;
const nein = (code, mehr = {}) => ({ status: ZUSAGE_STATUS[code] || 409, daten: { ok: false, code, ...mehr } });

/** Darf diese Sitzung überhaupt zusagen (vor jedem Lesen)? Eine Person; nie Sicherung, Demo, Intelligence. */
export function sitzungKannZusagen(s) {
  return istObjekt(s) && s.nurSicherung !== true && s.demo !== true && s.intelligence !== true && s.platzhalter !== true
    && typeof s.rolle === "string" && typeof s.person === "string" && KENNUNG.test(s.person);
}

/** Das offene Angebot an genau diese Person, oder null (rein). */
export function offenesAngebot(m, id, ich, { ausfallAn = AUSFALLKETTE_AN } = {}) {
  if (!istObjekt(m) || !ich || !Array.isArray(m.anfragen)) return null;
  const a = m.anfragen.find((x) => istObjekt(x) && x.id === id);
  if (!a || a.typ !== "einsatz" || a.status !== "offen" || String(a.personId) !== String(ich.id)) return null;
  /* P0-C (C-03): System-Angebote sind bei inaktiver Ausfallkette (Master- oder Betriebsschalter aus) fail-closed. */
  if ((a.angebotTyp === "system" || istSystemAngebot(a)) && !istAusfallketteAktiv(m, ausfallAn)) return null;
  /* Review W10 H-3: nur mit der Herkunftsmarke des Servers (angelegt von einer Sitzung mit plan.edit). */
  if (!hatAngebotsmarke(a)) return null;
  /* Review W10 Info 1: kein Angebot an sich selbst — vier Augen bei der Zusage. */
  if (String(a.angebotVon) === String(a.personId)) return null;
  if (typeof a.von !== "string" || !TAG.test(a.von) || a.bis !== a.von || typeof a.dienstId !== "string") return null;
  const dienst = (Array.isArray(m.dienstarten) ? m.dienstarten : []).some((d) => istObjekt(d) && d.id === a.dienstId);
  return dienst ? a : null;
}

/* I-d: Ist die Lücke nach der Zusage geschlossen? Ohne festgelegten Bedarf: ja (das Angebot war die Entscheidung). */
function schliesstLuecke(m, a) {
  const nach = { ...m, abweichungen: { ...(istObjekt(m.abweichungen) ? m.abweichungen : {}), [`${a.personId}|${a.von}`]: a.dienstId } };
  const bes = besetzung(nach, a.von)[a.dienstId];
  return !bes || bes.bedarfOffen === true || !Number.isFinite(bes.soll) || bes.diff >= 0;
}

/* Wie beantworteEinsatz (plan.js): Angebot genehmigt, Einspringer-Eintrag, übrige offene Angebote der Lücke verfallen
   (I-d: nur, wenn die Lücke danach geschlossen ist). */
function zusageVermerken(m, a, am) {
  const zu = schliesstLuecke(m, a);
  const anfragen = m.anfragen.map((x) => {
    if (x.id === a.id) return { ...x, status: "genehmigt" };
    if (zu && istObjekt(x) && x.typ === "einsatz" && x.von === a.von && x.dienstId === a.dienstId && x.status === "offen")
      return { ...x, status: "abgelehnt", antwort: "anderweitig besetzt" };
    return x;
  });
  const zeit = new Date(am).toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
  const einspruenge = [{ id: `s${randomBytes(6).toString("hex")}`, personId: a.personId, datum: a.von, dienstId: a.dienstId, zeit },
    ...(Array.isArray(m.einspruenge) ? m.einspruenge : [])];
  return { ...m, anfragen, einspruenge };
}

/* Angefragt wird, wer frei ist: Wurde die Person inzwischen ausdrücklich anders eingeteilt (Einspringen, Tausch, Planung),
   überschreibt die Zusage nichts. Geprüft nach der Fachprüfung — eine sperrende Regel meldet sie selbst. */
function anderweitig(m, a, ich) {
  const hat = istObjekt(m.abweichungen) ? m.abweichungen[`${ich.id}|${a.von}`] : undefined;
  return hat !== a.dienstId && m.dienstarten.some((d) => istObjekt(d) && d.id === hat);
}
const ANDERWEITIG = "Du bist an dem Tag inzwischen für einen anderen Dienst eingeteilt. Die Planung muss entscheiden.";

/* I-e: kurze Mitteilung an die anbietende Person (Planung), sofern aktiv und nicht schon vorhanden. */
function planungMitteilen(m, a, ich, heute) {
  const an = aktivePerson(m, String(a.angebotVon), heute);
  const id = `n-einsatz-${a.id}`;
  const alt = Array.isArray(m.nachrichten) ? m.nachrichten : [];
  /* I-g: nur an eine Person, die heute Pläne bearbeiten darf (plan.edit.*). */
  const planung = !!an && typeof an.rolle === "string" && (darf(an.rolle, "plan.edit.all") || darf(an.rolle, "plan.edit.unit"));
  if (!planung || String(an.id) === String(ich.id) || alt.some((n) => istObjekt(n) && n.id === id)) return { mandant: m, ids: [] };
  const d = m.dienstarten.find((x) => istObjekt(x) && x.id === a.dienstId);
  const name = [ich.vorname, ich.nachname].filter((x) => typeof x === "string" && x).join(" ") || "Eine Person";
  const n = servermitteilung({ id, personId: String(an.id), art: "einsatzZugesagt", titel: "Einsatz zugesagt",
    text: `${name} hat den Einsatz am ${a.von.slice(8, 10)}.${a.von.slice(5, 7)}. (${d && typeof d.name === "string" ? d.name : a.dienstId}) zugesagt.`,
    ziel: "plan", quelle: { art: "einsatzzusage", anfrage: a.id } });
  return { mandant: { ...m, nachrichten: [n, ...alt] }, ids: [id] };
}

/**
 * Die Aktion hinter POST /api/einsatz-absagen (Koordinator, 2026-12-03): Die angebotene Person lehnt ein markiertes
 * offenes Angebot ab. Unabhängig vom Schalter (M-12 (a)), gleiche Sitzungs- und Rumpfprüfung wie die Zusage, kein
 * Existenzorakel (angebot-unbekannt).
 * Wirkung: Status „abgelehnt“, Antwort und `abgesagtAm` als Vermerk für die Planung — kein Plan, keine Version. Gilt
 * unabhängig von Monat, Version und Aktivierung des Betriebs (der Plan bleibt unberührt).
 * @param {{ store: any, sitzung: any, rumpf: any, jetzt: Date, ausfallAn?: boolean }} a
 * @returns {Promise<{ status: number, daten: any, ausgang: string, spur: string }>}
 */
export async function absagenAktion({ store, sitzung, rumpf, jetzt, ausfallAn = AUSFALLKETTE_AN }) {
  const rolle = istObjekt(sitzung) && typeof sitzung.rolle === "string" ? sitzung.rolle : "?";
  const ab = (e) => ({ ...e, ausgang: "abgewiesen", spur: `Einsatz abgesagt · Rolle ${rolle} · ${e.daten.code}` });
  if (!sitzungKannZusagen(sitzung)) return ab(nein("keine-berechtigung"));
  if (!istObjekt(rumpf) || Object.keys(rumpf).some((k) => k !== "anfrage") || typeof rumpf.anfrage !== "string" || !KENNUNG.test(rumpf.anfrage))
    return ab(nein("anfrage-ungueltig"));
  const heute = betriebstag(jetzt);
  const am = jetzt.toISOString();
  const raum = String(sitzung.bestand);
  return await unterRaumsperre(raum, async () => {
    const mit = await bestandLesenStreng(store, sitzung.bestand);
    const m = eigenerBetrieb(mit, sitzung);
    if (!istObjekt(m)) return ab(nein("betrieb-unbekannt"));
    const a = offenesAngebot(m, rumpf.anfrage, aktivePerson(m, sitzung.person, heute), { ausfallAn });
    if (!a) return ab(nein("angebot-unbekannt"));
    const vermerkt = { ...m, anfragen: m.anfragen.map((x) => (x === a
      ? { ...x, status: "abgelehnt", antwort: "Von der angefragten Person abgesagt", abgesagtAm: am } : x)) };
    const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? vermerkt : x)) };
    if (!pruefeGestalt(neu, { vorher: mit.bestand }).ok) return ab(nein("bestand-grenze"));
    try {
      const erg = await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch: "Einsatz abgesagt" });
      if (!erg.ok) return ab(nein("konflikt"));
    } catch {
      return ab(nein("schreiben-unklar"));
    }
    if (istSystemAngebot(a) && istAusfallketteAktiv(m, ausfallAn) && store && typeof store.setJSON === "function") {
      try {
        const kKey = `ausfallkette:${raum}:${m.id}:${a.ketteId}`;
        const kette = typeof store.get === "function"
          ? await store.get(kKey, { type: "json" })
          : (typeof store.getJSON === "function" ? await store.getJSON(kKey) : null);
        if (kette && typeof kette === "object" && !["BESETZT", "UEBERNOMMEN", "GELOEST_EXTERN", "ABGEBROCHEN", "PAUSIERT"].includes(kette.status)) {
          const wKey = `ausfallwarte:${raum}:${m.id}:${a.ketteId}`;
          const altWarte = typeof store.get === "function"
            ? await store.get(wKey, { type: "json" })
            : (typeof store.getJSON === "function" ? await store.getJSON(wKey) : null);
          const altFaelligMs = altWarte && altWarte.faelligAt ? Date.parse(altWarte.faelligAt) : NaN;
          const zustellungLaeuft = altWarte && typeof altWarte === "object" && altWarte.grund === "zustellung"
            && altWarte.erwarteteVersion === (Number.isInteger(kette.version) ? kette.version : 0)
            && Number.isFinite(altFaelligMs) && altFaelligMs <= jetzt.getTime();
          if (!zustellungLaeuft) {
            await store.setJSON(wKey, {
              raum,
              mandantId: String(m.id),
              ketteId: a.ketteId,
              faelligAt: am,
              erwarteteVersion: Number.isInteger(kette.version) ? kette.version : 0,
              grund: "ablehnung",
              anfrageId: a.id,
            });
          }
        }
      } catch { /* Weiterleitungsauftrag wird beim nächsten Fristablauf spätestens nachgeholt */ }
    }
    return { status: 200, ausgang: "erfolg", spur: `Einsatz abgesagt · Rolle ${rolle} · erfolg`, daten: { ok: true, geschrieben: true } };
  });
}

/* M-12 (a): ohne Version — die Zelle direkt (wie bisher der PUT der Planung), Angebot, Einspringer und Lücke wie
   zusageVermerken, offene Angebote der geänderten Zelle verfallen; Fachprüfung wie im versionsbezogenen Teil. */
async function direktZusagen({ store, sitzung, raum, mit, m, a, ich, ym, rolle, heute, am, imBereich, ab }) {
  const k = `${ich.id}|${a.von}`;
  const vermerkt = zusageVermerken(m, a, am);
  const alt = istObjekt(m.abweichungen) ? m.abweichungen : {};
  const kandidat = { ...vermerkt, abweichungen: { ...alt, [k]: a.dienstId } };
  const f = await fachlich(m, kandidat, {}, sitzung, heute, { pruefmodus: false, imBereich });
  if (f.absage && f.absage.daten.code === "bestaetigung-noetig") return ab(nein("planung-entscheidet", { text: PLANUNG_ENTSCHEIDET }));
  if (f.absage) return ab(f.absage);
  if (anderweitig(m, a, ich)) return ab(nein("planung-entscheidet", { text: ANDERWEITIG }));
  const mt = planungMitteilen(angeboteVerfallen(m, f.mandant), a, ich, heute);
  const neuM = mt.mandant;
  const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? neuM : x)) };
  if (!pruefeGestalt(neu, { vorher: mit.bestand }).ok) return ab(nein("bestand-grenze"));
  try {
    const erg = await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch: "Einsatz zugesagt" });
    if (!erg.ok) return ab(nein("konflikt"));
  } catch {
    return ab(nein("schreiben-unklar"));
  }
  return { status: 200, ausgang: "erfolg", spur: `Einsatz zugesagt · Monat ${ym} · ohne Version · Rolle ${rolle}`,
    daten: { ok: true, geschrieben: true, ym, version: 0, aenderungen: Object.is(alt[k], a.dienstId) ? 0 : 1, mitteilungen: mt.ids.length }, zustellen: mt.ids };
}

/**
 * Die Aktion hinter POST /api/einsatz-zusagen.
 * @param {{ store: any, sitzung: any, rumpf: any, jetzt: Date }} a
 * @param {any} [an] Schalter — nur für Prüfungen
 * @returns {Promise<{ status: number, daten: any, ausgang: string, spur: string, zustellen?: string[] }>}
 */
export async function zusagenAktion({ store, sitzung, rumpf, jetzt }, an = ENTWURFSMODELL_AN) {
  const rolle = istObjekt(sitzung) && typeof sitzung.rolle === "string" ? sitzung.rolle : "?";
  const ab = (e) => ({ ...e, ausgang: "abgewiesen", spur: `Einsatz zugesagt · Rolle ${rolle} · ${e.daten.code}` });
  if (!sitzungKannZusagen(sitzung)) return ab(nein("keine-berechtigung"));
  if (!istObjekt(rumpf) || Object.keys(rumpf).some((k) => k !== "anfrage") || typeof rumpf.anfrage !== "string" || !KENNUNG.test(rumpf.anfrage))
    return ab(nein("anfrage-ungueltig"));
  const heute = betriebstag(jetzt);
  const am = jetzt.toISOString();
  const raum = String(sitzung.bestand);
  return await unterRaumsperre(raum, async () => {
    const mit = await bestandLesenStreng(store, sitzung.bestand);
    const m = eigenerBetrieb(mit, sitzung);
    if (!istObjekt(m)) return ab(nein("betrieb-unbekannt"));
    const ich = aktivePerson(m, sitzung.person, heute);
    /* Ohne aktive Person, fremdes, beantwortetes, unbekanntes oder System-Angebot: dieselbe Antwort (C-03). */
    const a = offenesAngebot(m, rumpf.anfrage, ich);
    if (!a || a.angebotTyp === "system" || istSystemAngebot(a)) return ab(nein("angebot-unbekannt"));
    const ym = a.von.slice(0, 7);
    if (monatAbgeschlossen(m, ym)) return ab(nein("monat-abgeschlossen"));
    if (a.von < heute) return ab(nein("vergangen"));
    /* L-24: die Lücke muss noch bestehen (Dienst am Tag unterbesetzt); ohne festgelegten Bedarf entscheidet das Angebot. */
    const bes = besetzung(m, a.von)[a.dienstId];
    if (bes && !bes.bedarfOffen && Number.isFinite(bes.soll) && bes.diff >= 0) return ab(nein("luecke-geschlossen"));
    const v = istObjekt(m.veroeffentlichung) && istObjekt(m.veroeffentlichung[ym]) ? m.veroeffentlichung[ym] : null;
    const version = v && Number.isInteger(v.version) ? v.version : 0;
    const imBereich = (pid) => String(pid) === String(ich.id);
    /* M-12 (a): versionsbezogen (dunkel) nur mit Schalter, im aktivierten Betrieb und im Monat mit Version. */
    if (!(an === true && betriebMarkiert(m) && version >= 1))
      return direktZusagen({ store, sitzung, raum, mit, m, a, ich, ym, rolle, heute, am, imBereich, ab });
    if (pruefeEntwurfsmodell(m)) return ab(nein("entwurf-unstimmig"));

    const vermerkt = zusageVermerken(m, a, am);
    const zellen = [{ person: String(ich.id), tag: a.von, wert: a.dienstId }];
    /* E-13 (W22): Die Differenz enthält nur die eigene Zelle; die Mitteilung geht nur an die zusagende Person selbst,
       die der Änderung eben zugestimmt hat. Verbindlich wie bisher — ausdrücklich, weil sofortKern ohne Angabe
       fail-closed vorläufig mitteilt. */
    const b = sofortKern(vermerkt, { ym, v, version, zellen, ich, rolle, heute, am, jetzt, stufe: "verbindlich" });
    if (b.absage && b.absage.daten.code === "keine-aenderung") {
      /* Die Person hat den Dienst schon: nur das Angebot und der Einspringer-Eintrag, keine neue Version. */
      const mt = planungMitteilen(vermerkt, a, ich, heute);
      const neu = { ...mit.bestand, mandanten: mit.bestand.mandanten.map((x) => (x === m ? mt.mandant : x)) };
      if (!pruefeGestalt(neu, { vorher: mit.bestand }).ok) return ab(nein("bestand-grenze"));
      try {
        const erg = await bestandSchreiben(store, raum, neu, { erwarteterStand: mit.stand, durch: "Einsatz zugesagt" });
        if (!erg.ok) return ab(nein("konflikt"));
      } catch {
        return ab(nein("schreiben-unklar"));
      }
      return { status: 200, ausgang: "erfolg", spur: `Einsatz zugesagt · Monat ${ym} · ohne neue Version · Rolle ${rolle}`,
        daten: { ok: true, geschrieben: true, ym, version, aenderungen: 0, mitteilungen: mt.ids.length }, zustellen: mt.ids };
    }
    if (b.absage) return ab(b.absage);
    const f = await fachlich(m, b.mandant, {}, sitzung, heute, { pruefmodus: false, imBereich });
    /* Warnung: kein Fehler, sondern „Planung muss entscheiden“ — ohne die Befunde (sie können andere betreffen). */
    if (f.absage && f.absage.daten.code === "bestaetigung-noetig") return ab(nein("planung-entscheidet", { text: PLANUNG_ENTSCHEIDET }));
    if (f.absage) return ab(f.absage);
    if (anderweitig(m, a, ich)) return ab(nein("planung-entscheidet", { text: ANDERWEITIG }));
    const mt = planungMitteilen(f.mandant, a, ich, heute);
    const w = await sofortSchreiben({ store, sitzung, raum, mit, m, neuM: mt.mandant, b, am, durch: "Einsatz zugesagt" });
    if (w) return ab(w);
    const ids = [...b.neueIds, ...mt.ids];
    return { status: 200, ausgang: "erfolg",
      spur: `Einsatz zugesagt · Monat ${ym} · Version ${b.version} · Rolle ${rolle} · Änderungen ${b.diff.length} · Mitteilungen ${ids.length}`,
      daten: { ok: true, geschrieben: true, ym, version: b.version, aenderungen: b.diff.length, mitteilungen: ids.length },
      zustellen: ids };
  });
}
