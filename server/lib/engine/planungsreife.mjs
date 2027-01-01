/* ==========================================================================
   PLANUNGSREIFE (WP-I6)

   „Kann für diesen Zeitraum ein Plan aufgestellt werden?" — die Prüfliste aus
   PLAN-WARNEN-VORGABEN-PLANVORSCHLAG 7.3. Rein: keine Ablage, keine Uhr (das
   Tagesdatum kommt vom Aufrufer), kein Zufall, kein Sprachmodell, kein Netz.
   Die Eingaben werden nie verändert.

   Ort: server/lib/engine/ (AD-06: das Docker-Bild enthält src/ nicht);
   src/engine/planungsreife.js reicht weiter.

   Eingabe  daten    ein Betriebsbestand mit den Feldern des Mandanten
                     (src/App.jsx, Kopfkommentar „Datenbestand"): personen,
                     qualifikationen, dienstarten, abwesenheiten, freigaben,
                     optional vorgaben (Bestandsvorgaben mit `regelart` und
                     `status`; Altform Regelobjekt mit `typ`), wuensche, zyklus.
            optionen { von, bis }            Planungszeitraum (JJJJ-MM-TT)
                     { heute? }              Tagesdatum; ohne dieses wird
                                             „liegt in der Vergangenheit" nicht geprüft
                     { schichtsystemGenutzt? } verlangt dann einen Zyklus
                     { einheitId? }          nur diese Einheit
   Ausgabe  { urteil, bereit, zeitraum, punkte[], luecken[], gruende[], zaehler }

   Urteil
     nicht_bereit          mindestens ein Pflichtpunkt hat eine Lücke
     bereit_mit_hinweisen  alle Pflichtpunkte erfüllt, aber ein Hinweis (z. B. keine Vorgaben)
     bereit                nichts zu beanstanden

   Jeder Punkt: { id, titel, pflicht, status: "ok"|"fehlt"|"hinweis", luecken: [{ text, ids, behebung? }] }
   Die Texte nennen Zahlen und Fachwörter, nie Namen („Bei 3 Personen fehlen
   die Vertragsstunden."); `ids` sind Kennungen (Personen, Dienstarten), die
   die Oberfläche selbst auflöst. Nichts davon gehört in Server-Logs.

   Nicht erfundene Regeln: Was fehlt, ist an den Feldern des Bestands
   gemessen (fehlt ein Feld, ist es leer oder ungültig). Es gibt keine
   fachliche Mindestgröße; Fachfragen: docs/acc45/wp-i3-i6-fragen.md.
   ========================================================================== */
import { addDays, iso, pISO, maxFolgeLage, maxNachtFolgeLage, ruhezeitReifeLage, HOECHST_TAG, AUSGLEICH_WOCHEN } from "../regelwerk.mjs";
import { kontoGrenzeHartFehler } from "../kontogrenzen.mjs";
import { REGELARTEN_ALLE } from "../regelbaukasten-erweitert.mjs";
import { nachtFenster } from "../schutzpruefung.mjs";

export const PLANUNGSREIFE_VERSION = "planungsreife-0.3";

const PRIO_RANG = Object.freeze({ kritisch: 0, hoch: 1, hinweis: 2 });

/** Die neun Pflichtpunkte der Prüfliste (Plan 7.3 plus zwingende Planungsgrenzen) plus das bedingte Schichtsystem. */
export const REIFE_PUNKTE = Object.freeze([
  "personal", "vertragsstunden", "qualifikationen", "abwesenheiten", "dienstarten", "bedarf", "regeln", "vorgaben", "zeitraum",
]);

const ISO_TAG = /^\d{4}-\d{2}-\d{2}$/;
const istTag = (s) => typeof s === "string" && ISO_TAG.test(s) && iso(pISO(s)) === s;
const ZEIT = /^([01]\d|2[0-3]):[0-5]\d$/;
const zahl = (x) => typeof x === "number" && Number.isFinite(x);
const liste = (x) => (Array.isArray(x) ? x : null);
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const istNichtLeererText = (x) => typeof x === "string" && x.trim().length > 0;
const istZeit = (x) => typeof x === "string" && ZEIT.test(x);
const dienstBruttoMin = (d) => {
  const [sh, sm] = d.start.split(":").map(Number);
  const [eh, em] = d.ende.split(":").map(Number);
  let diff = (eh * 60 + em) - (sh * 60 + sm);
  if (diff <= 0) diff += 1440;
  return diff;
};
const MAX_TAGE = 400;
const MAX_WOCHENSTUNDEN = 168;
const PAUSE_AB6H_MIN = 30;
const PAUSE_AB9H_MIN = 45;
const BEDARFSFELDER = ["mo_do", "fr", "sa", "so"];

/** Anzahl + Nomen im richtigen Numerus: „1 Person", „3 Personen". */
const n = (k, eins, viele) => `${k} ${k === 1 ? eins : viele}`;

function punkt(id, titel, pflicht) {
  return { id, titel, pflicht, status: "ok", luecken: [] };
}
function luecke(p, text, ids = [], hinweis = false, behebung = null, extra = null) {
  const sortIds = [...ids].sort();
  const prioritaet = (extra && extra.prioritaet) || (hinweis ? "hinweis" : "kritisch");
  const ziel = extra && extra.ziel ? extra.ziel : null;
  const eintrag = { text, ids: sortIds, hinweis, prioritaet };
  if (extra && extra.personenbezogen === true) eintrag.personenbezogen = true;
  if (behebung) eintrag.behebung = behebung;
  if (ziel) eintrag.ziel = ziel;
  p.luecken.push(eintrag);
  if (hinweis) { if (p.status === "ok") p.status = "hinweis"; } else p.status = "fehlt";
}

/** Monate (JJJJ-MM) zwischen von und bis, beide eingeschlossen. */
function monate(von, bis) {
  const aus = [];
  let y = Number(von.slice(0, 4)), m = Number(von.slice(5, 7));
  const yb = Number(bis.slice(0, 4)), mb = Number(bis.slice(5, 7));
  while (y < yb || (y === yb && m <= mb)) {
    aus.push(`${y}-${String(m).padStart(2, "0")}`);
    if (++m > 12) { m = 1; y++; }
  }
  return aus;
}

/** Einheit der Person am Stichtag (letzter gültiger Eintrag mit ab <= Stichtag), sonst der früheste gültige. */
function einheitDerPerson(p, tag) {
  const z = liste(p.zugehoerigkeit);
  if (z && z.length) {
    const gueltig = z.filter((e) => istObjekt(e) && istTag(e.ab) && istNichtLeererText(e.einheitId))
      .sort((a, b) => (a.ab < b.ab ? -1 : a.ab > b.ab ? 1 : 0));
    if (!gueltig.length) return null;
    const bis = gueltig.filter((e) => e.ab <= tag);
    return (bis.length ? bis[bis.length - 1] : gueltig[0]).einheitId;
  }
  return null;
}

/**
 * Prüft, ob ein Plan für den Zeitraum aufgestellt werden kann.
 * @param {any} daten Betriebsbestand (wird nicht verändert)
 * @param {{von?:string, bis?:string, heute?:string, schichtsystemGenutzt?:boolean, einheitId?:string}} [optionen] von und bis werden gebraucht (sonst Fehlerbefund)
 */
export function planungsreife(daten, optionen = {}) {
  const o = optionen || {};
  const p = {
    zeitraum: punkt("zeitraum", "Planungszeitraum offen und ohne freigegebenen Plan", true),
    personal: punkt("personal", "Personen mit Eintritt und Einheit", true),
    vertragsstunden: punkt("vertragsstunden", "Vertragsstunden", true),
    qualifikationen: punkt("qualifikationen", "Qualifikationen und Einsatzeinschränkungen", true),
    abwesenheiten: punkt("abwesenheiten", "Abwesenheiten und Urlaub im Zeitraum", true),
    dienstarten: punkt("dienstarten", "Dienstarten mit Zeiten", true),
    bedarf: punkt("bedarf", "Besetzungsbedarf je Dienst und Tag", true),
    regeln: punkt("regeln", "Zwingende Planungsgrenzen (Ruhezeit, Dienstfolgen)", true),
    vorgaben: punkt("vorgaben", "Interne Vorgaben und Wünsche", true),
  };
  const zaehler = { personen: 0, dienstarten: 0, abwesenheiten: 0, vorgaben: 0, tage: 0, monate: 0 };
  const fertig = (zeitraum) => {
    const punkte = [p.personal, p.vertragsstunden, p.qualifikationen, p.abwesenheiten, p.dienstarten, p.bedarf, p.regeln, p.vorgaben, p.zeitraum];
    if (p.schichtsystem) punkte.splice(6, 0, p.schichtsystem);
    const fehlt = punkte.some((x) => x.pflicht && x.status === "fehlt");
    const hinweis = punkte.some((x) => x.status === "hinweis");
    const urteil = fehlt ? "nicht_bereit" : hinweis ? "bereit_mit_hinweisen" : "bereit";
    const luecken = punkte
      .flatMap((x) => x.luecken.map((l) => {
        const eintrag = { punkt: x.id, text: l.text, ids: l.ids, hinweis: l.hinweis, prioritaet: l.prioritaet || (l.hinweis ? "hinweis" : "kritisch") };
        if (l.personenbezogen === true) eintrag.personenbezogen = true;
        if (l.behebung) eintrag.behebung = l.behebung;
        if (l.ziel) eintrag.ziel = l.ziel;
        return eintrag;
      }));
    const lueckenPriorisiert = [...luecken]
      .sort((a, b) => (PRIO_RANG[a.prioritaet] ?? 9) - (PRIO_RANG[b.prioritaet] ?? 9));
    return {
      version: PLANUNGSREIFE_VERSION, urteil, bereit: urteil !== "nicht_bereit", zeitraum, punkte,
      luecken, lueckenPriorisiert, gruende: luecken.map((l) => l.text), zaehler,
    };
  };

  /* --- Zeitraum und Bestand --------------------------------------------- */
  if (!istObjekt(daten)) { luecke(p.zeitraum, "Es liegen keine Betriebsdaten vor."); return fertig(null); }
  if (!istTag(o.von) || !istTag(o.bis) || o.von > o.bis) {
    luecke(p.zeitraum, "Der Planungszeitraum fehlt oder ist ungültig.");
    return fertig(null);
  }
  let tage = 0;
  for (let d = o.von; d <= o.bis && tage <= MAX_TAGE; d = addDays(d, 1)) tage++;
  if (tage > MAX_TAGE) { luecke(p.zeitraum, `Der Planungszeitraum ist länger als ${MAX_TAGE} Tage.`); return fertig({ von: o.von, bis: o.bis }); }
  const zeitraum = { von: o.von, bis: o.bis };
  zaehler.tage = tage;
  const ms = monate(o.von, o.bis);
  zaehler.monate = ms.length;

  /* 8 Zeitraum: nicht vergangen, kein freigegebener Plan */
  if (o.heute !== undefined) {
    if (!istTag(o.heute)) luecke(p.zeitraum, "Das Tagesdatum ist ungültig.");
    else if (o.bis < o.heute) luecke(p.zeitraum, "Der Planungszeitraum liegt vollständig in der Vergangenheit.");
  }
  if (daten.freigaben !== undefined && daten.freigaben !== null && !istObjekt(daten.freigaben))
    luecke(p.zeitraum, "Die Freigaben sind nicht lesbar.", [], false,
      "Die Monatsfreigaben prüfen und als gültiges Objekt speichern.",
      { prioritaet: "kritisch", ziel: { ansicht: "freigabe" } });
  const freigaben = istObjekt(daten.freigaben) ? daten.freigaben : {};
  const frei = ms.filter((ym) => Object.prototype.hasOwnProperty.call(freigaben, ym) && freigaben[ym]);
  if (frei.length) luecke(p.zeitraum, `Für ${n(frei.length, "Monat", "Monate")} des Zeitraums liegt schon ein freigegebener Plan vor.`, frei, false, null,
    { prioritaet: "kritisch", ziel: { ansicht: "freigabe", monat: frei[0] } });

  /* 1 Personal */
  const personenRoh = liste(daten.personen);
  if (!personenRoh) luecke(p.personal, "Die Personenliste fehlt.");
  const kaputtePersonen = (personenRoh || []).map((x, i) => [x, i])
    .filter(([x]) => !istObjekt(x))
    .map(([, i]) => `#${i}`);
  if (kaputtePersonen.length) luecke(p.personal,
    `${n(kaputtePersonen.length, "Personeneintrag ist", "Personeneinträge sind")} unvollständig oder ungültig.`,
    kaputtePersonen, false,
    "Fehlerhafte Einträge in der Personenliste korrigieren oder entfernen (Personal).",
    { prioritaet: "kritisch", ziel: { ansicht: "personal", ids: [...kaputtePersonen].sort() } });
  const einheitenVorhanden = daten.einheiten !== undefined && daten.einheiten !== null;
  const einheitenRoh = einheitenVorhanden ? liste(daten.einheiten) : null;
  let einheitIds = null;
  if (einheitenVorhanden && !einheitenRoh) {
    luecke(p.personal, "Die Einheitenliste ist nicht lesbar.", [], false,
      "Die angelegten Einheiten/Bereiche in den Betriebseinstellungen prüfen.",
      { prioritaet: "kritisch", ziel: { ansicht: "personal", bereich: "einheit" } });
  } else if (einheitenRoh) {
    const kaputteEinheiten = einheitenRoh.map((e, i) => [e, i])
      .filter(([e]) => !istObjekt(e) || !istNichtLeererText(e.id))
      .map(([, i]) => `#${i}`);
    if (kaputteEinheiten.length) luecke(p.personal,
      `${n(kaputteEinheiten.length, "Einheit ist", "Einheiten sind")} unvollständig oder ohne gültige Kennung.`,
      kaputteEinheiten, false,
      "Jeder Einheit/jedem Bereich in den Betriebseinstellungen eine gültige Kennung geben.",
      { prioritaet: "kritisch", ziel: { ansicht: "personal", bereich: "einheit", ids: [...kaputteEinheiten].sort() } });
    einheitIds = new Set(einheitenRoh.filter((e) => istObjekt(e) && istNichtLeererText(e.id)).map((e) => e.id));
  }
  const alle = (personenRoh || []).filter(istObjekt);
  const aktivSchicht = alle.filter((x) => x.status !== "gesperrt" && x.imSchichtdienst !== false
    && (!o.einheitId || einheitDerPerson(x, o.bis) === o.einheitId || (istNichtLeererText(x.bereich) && x.bereich === o.einheitId)));
  const kaputteDaten = aktivSchicht.filter((x) => {
    const einUngueltig = x.eintritt !== undefined && x.eintritt !== null && x.eintritt !== "" && !istTag(x.eintritt);
    const ausUngueltig = x.austritt !== undefined && x.austritt !== null && x.austritt !== "" && !istTag(x.austritt);
    const invertiert = istTag(x.eintritt) && istTag(x.austritt) && x.eintritt > x.austritt;
    return einUngueltig || ausUngueltig || invertiert;
  }).map((x) => String(x.id ?? "?"));
  if (kaputteDaten.length) luecke(p.personal,
    `Bei ${n(kaputteDaten.length, "Person", "Personen")} ist Eintritt oder Austritt ungültig oder vertauscht.`,
    kaputteDaten, false,
    "Eintritts- und Austrittsdatum in der Personalakte prüfen (gültiges Datum, Eintritt nicht nach Austritt).",
    { prioritaet: "kritisch", ziel: { ansicht: "personal", bereich: "eintritt", ids: [...kaputteDaten].sort() } });
  const kandidaten = alle.filter((x) => {
    if (x.status === "gesperrt" || x.imSchichtdienst === false) return false;
    if (istTag(x.austritt) && x.austritt < o.von) return false;
    if (istTag(x.eintritt) && x.eintritt > o.bis) return false;
    if (o.einheitId && einheitDerPerson(x, o.bis) !== o.einheitId && (!istNichtLeererText(x.bereich) || x.bereich !== o.einheitId)) return false;
    return true;
  });
  /* Datenreview PR #130 (1): Eintritt null/leer heißt „an keinem Tag im Dienst“ (imDienst) — die Person wird
     nicht eingeplant und zählt nicht als einsetzbar. Ein Bestand ohne Feld (Altbestand) bleibt wie bisher. */
  const planbar = kandidaten.filter((x) => x.eintritt !== null && x.eintritt !== "");
  zaehler.personen = planbar.length;
  if (personenRoh && !planbar.length) luecke(p.personal, "Im Planungszeitraum ist keine Person einsetzbar.");
  const idsOhne = (f) => planbar.filter(f).map((x) => String(x.id ?? "?"));
  /* „Eintritt fehlt“ ist eine eigene Lücke, aber ein Hinweis mit Behebung, keine Blockade der Planungsreife. */
  const ohneEintritt = kandidaten.filter((x) => x.eintritt === undefined || x.eintritt === null || x.eintritt === "").map((x) => String(x.id ?? "?"));
  if (ohneEintritt.length) luecke(p.personal, `Bei ${n(ohneEintritt.length, "Person", "Personen")} fehlt der Eintritt.`, ohneEintritt, true,
    "Eintrittsdatum in der Personalakte eintragen (Personal → Person → Eintrittsdatum). Bis dahin wird die Person nicht eingeplant und nicht abgerechnet.",
    { prioritaet: "hoch", ziel: { ansicht: "personal", bereich: "eintritt", ids: [...ohneEintritt].sort() } });
  /* Review W14 L-2: Ein Eintritt vor dem Beginn der ersten Zugehörigkeit (Import, voller Schreibweg) lässt die Person
     dazwischen ohne Einheit — sie wird dort nicht eingeplant. Der Server verlegt nichts still (ein freigegebener Monat
     verlangt eine Rückfrage, siehe setzeEintritt); die Planungsreife nennt die Lücke mit Behebung, ohne zu blockieren. */
  const vorZugehoerigkeit = planbar.filter((x) => {
    const z = (liste(x.zugehoerigkeit) || []).filter((e) => istObjekt(e) && istTag(e.ab)).map((e) => e.ab).sort();
    if (!z.length || !istTag(x.eintritt) || !(z[0] > x.eintritt)) return false;
    return x.eintritt <= o.bis && z[0] > o.von;   // die Lücke [Eintritt, erste Zugehörigkeit) schneidet den Zeitraum
  }).map((x) => String(x.id ?? "?"));
  if (vorZugehoerigkeit.length) luecke(p.personal,
    `Bei ${n(vorZugehoerigkeit.length, "Person", "Personen")} beginnt die erste Zugehörigkeit erst nach dem Eintritt — dazwischen ohne Einheit, dort nicht eingeplant.`,
    vorZugehoerigkeit, true,
    "In der Personalakte das Eintrittsdatum erneut übernehmen (verlegt die erste Zugehörigkeit mit) oder eine Versetzung ab dem Eintritt eintragen.",
    { prioritaet: "hoch", ziel: { ansicht: "personal", bereich: "zugehoerigkeit", ids: [...vorZugehoerigkeit].sort() } });
  const kaputteZuordnung = idsOhne((x) => {
    const bereichUngueltig = x.bereich !== undefined && x.bereich !== null && x.bereich !== "" && !istNichtLeererText(x.bereich);
    const zug = x.zugehoerigkeit;
    const zugUngueltig = zug !== undefined && zug !== null
      && (!Array.isArray(zug) || zug.some((e) => !istObjekt(e) || !istTag(e.ab) || !istNichtLeererText(e.einheitId)));
    return bereichUngueltig || zugUngueltig;
  });
  if (kaputteZuordnung.length) luecke(p.personal,
    `Bei ${n(kaputteZuordnung.length, "Person", "Personen")} ist die Bereichs- oder Zugehörigkeitszuordnung ungültig.`,
    kaputteZuordnung, false,
    "In der Personalakte Bereich und Zugehörigkeit (gültiges Ab-Datum und gültige Einheitskennung) korrigieren.",
    { prioritaet: "kritisch", ziel: { ansicht: "personal", bereich: "zugehoerigkeit", ids: [...kaputteZuordnung].sort() } });
  const ohneEinheit = idsOhne((x) => !einheitDerPerson(x, o.bis) && !istNichtLeererText(x.bereich));
  if (ohneEinheit.length) luecke(p.personal, `Bei ${n(ohneEinheit.length, "Person", "Personen")} fehlt die Einheit.`, ohneEinheit, false,
    "In der Personalakte eine gültige Einheit oder Zugehörigkeit eintragen.",
    { prioritaet: "kritisch", ziel: { ansicht: "personal", bereich: "einheit", ids: [...ohneEinheit].sort() } });
  if (einheitIds) {
    const unbekannteEinheit = idsOhne((x) => {
      const eff = einheitDerPerson(x, o.bis);
      if (eff && eff !== "ALLE" && !einheitIds.has(eff)) return true;
      if (istNichtLeererText(x.bereich) && x.bereich !== "ALLE" && !einheitIds.has(x.bereich)) return true;
      return false;
    });
    if (unbekannteEinheit.length) luecke(p.personal,
      `Bei ${n(unbekannteEinheit.length, "Person", "Personen")} verweist die Zuordnung auf eine unbekannte Einheit.`,
      unbekannteEinheit, false,
      "In der Personalakte eine vorhandene Einheit/einen vorhandenen Bereich auswählen.",
      { prioritaet: "kritisch", ziel: { ansicht: "personal", bereich: "einheit", ids: [...unbekannteEinheit].sort() } });
  }

  /* 2 Vertragsstunden */
  const ohneStunden = idsOhne((x) => !zahl(x.wochenstunden) || x.wochenstunden <= 0 || x.wochenstunden > MAX_WOCHENSTUNDEN);
  if (ohneStunden.length) luecke(p.vertragsstunden, `Bei ${n(ohneStunden.length, "Person", "Personen")} fehlen die Vertragsstunden.`, ohneStunden, false,
    `In der Personalakte gültige Vertragsstunden (Zahl > 0 bis ${MAX_WOCHENSTUNDEN} h/Woche) eintragen.`,
    { prioritaet: "kritisch", ziel: { ansicht: "personal", bereich: "vertragsstunden", ids: [...ohneStunden].sort() } });

  /* 5 Dienstarten */
  const dienstRoh = liste(daten.dienstarten);
  const kaputteDienste = (dienstRoh || []).map((d, i) => [d, i])
    .filter(([d]) => !istObjekt(d))
    .map(([, i]) => `#${i}`);
  if (kaputteDienste.length) luecke(p.dienstarten,
    `${n(kaputteDienste.length, "Dienstarteneintrag ist", "Dienstarteneinträge sind")} unvollständig oder ungültig.`,
    kaputteDienste, false,
    "Fehlerhafte Einträge bei den Dienstarten korrigieren oder entfernen.",
    { prioritaet: "kritisch", ziel: { ansicht: "dienstarten", ids: [...kaputteDienste].sort() } });
  const dienste = (dienstRoh || []).filter(istObjekt);
  zaehler.dienstarten = dienste.length;
  if (!dienstRoh || !dienste.length) luecke(p.dienstarten, "Es sind keine Dienstarten angelegt.", [], false,
    "Mindestens eine Dienstart mit Beginn, Ende und Besetzungsbedarf anlegen.",
    { prioritaet: "kritisch", ziel: { ansicht: "dienstarten" } });
  const ohneZeit = dienste.filter((d) => !(istZeit(d.start) && istZeit(d.ende)))
    .map((d) => String(d.id ?? "?"));
  if (ohneZeit.length) luecke(p.dienstarten, `Bei ${n(ohneZeit.length, "Dienstart", "Dienstarten")} fehlen die Zeiten.`, ohneZeit, false,
    "Bei den betroffenen Dienstarten gültige Beginn- und Endzeiten (HH:MM) eintragen.",
    { prioritaet: "kritisch", ziel: { ansicht: "dienstarten", bereich: "zeiten", ids: [...ohneZeit].sort() } });
  const ungueltigePause = dienste.filter((d) => d.pause !== undefined
    && (!zahl(d.pause) || d.pause < 0 || (istZeit(d.start) && istZeit(d.ende) && d.pause >= dienstBruttoMin(d))))
    .map((d) => String(d.id ?? "?"));
  if (ungueltigePause.length) luecke(p.dienstarten, `Bei ${n(ungueltigePause.length, "Dienstart", "Dienstarten")} ist die Pause ungültig.`, ungueltigePause, false,
    "Bei den betroffenen Dienstarten eine gültige Pausenzeit in Minuten (>= 0 und kürzer als die Schichtdauer) eintragen.",
    { prioritaet: "kritisch", ziel: { ansicht: "dienstarten", bereich: "pause", ids: [...ungueltigePause].sort() } });
  const ungueltigeQuote = dienste.filter((d) => d.fachkraftQuote !== undefined && d.fachkraftQuote !== null && (!zahl(d.fachkraftQuote) || d.fachkraftQuote < 0 || d.fachkraftQuote > 1))
    .map((d) => String(d.id ?? "?"));
  if (ungueltigeQuote.length) luecke(p.bedarf, `Bei ${n(ungueltigeQuote.length, "Dienstart", "Dienstarten")} ist die Fachkraftquote ungültig.`, ungueltigeQuote, false,
    "Bei den betroffenen Dienstarten eine Fachkraftquote zwischen 0 und 1 eintragen.",
    { prioritaet: "kritisch", ziel: { ansicht: "dienstarten", bereich: "fachkraftQuote", ids: [...ungueltigeQuote].sort() } });
  if (o.schichtsystemGenutzt) {
    p.schichtsystem = punkt("schichtsystem", "Schichtsystem oder Schichtfolge", true);
    const z = daten.zyklus;
    if (!istObjekt(z) || !liste(z.tage) || !z.tage.length || !zahl(z.wochen) || !Number.isInteger(z.wochen) || z.wochen < 1 || z.tage.length !== z.wochen * 7)
      luecke(p.schichtsystem, "Das Schichtsystem ist nicht festgelegt.", [], false,
        "Im Schichtsystem eine gültige Wochenanzahl (ganze Zahl ab 1) und genau 7 Einträge je Woche festlegen.",
        { prioritaet: "hoch", ziel: { ansicht: "schichtsystem" } });
  }

  /* 6 Bedarf */
  const bedarfDienste = dienste.filter((d) => !d.posten);
  const ohneBedarf = bedarfDienste.filter((d) => !istObjekt(d.mindest)
    || BEDARFSFELDER.some((f) => !zahl(d.mindest[f]) || !Number.isInteger(d.mindest[f]) || d.mindest[f] < 0))
    .map((d) => String(d.id ?? "?"));
  if (ohneBedarf.length) luecke(p.bedarf, `Bei ${n(ohneBedarf.length, "Dienstart", "Dienstarten")} fehlt der Besetzungsbedarf.`, ohneBedarf, false,
    "Für jede Dienstart den täglichen Besetzungsbedarf (mo_do, fr, sa, so als ganze Zahl >= 0) eintragen.",
    { prioritaet: "kritisch", ziel: { ansicht: "dienstarten", bereich: "mindest", ids: [...ohneBedarf].sort() } });
  else if (dienste.length && !dienste.some((d) => istObjekt(d.mindest) && BEDARFSFELDER.some((f) => zahl(d.mindest[f]) && d.mindest[f] > 0)))
    luecke(p.bedarf, "Der Besetzungsbedarf ist für alle Dienstarten null.", [], true, null,
      { prioritaet: "hinweis", ziel: { ansicht: "dienstarten", bereich: "mindest" } });

  /* 3 Qualifikationen */
  const qualVorhanden = daten.qualifikationen !== undefined && daten.qualifikationen !== null;
  const qualRoh = qualVorhanden ? liste(daten.qualifikationen) : null;
  if (qualVorhanden && !qualRoh) {
    luecke(p.qualifikationen, "Die Qualifikationsliste ist nicht lesbar.", [], false,
      "Den Qualifikationskatalog in den Betriebseinstellungen prüfen.",
      { prioritaet: "kritisch", ziel: { ansicht: "qualifikationen" } });
  } else if (qualRoh) {
    const kaputteQuals = qualRoh.map((q, i) => [q, i])
      .filter(([q]) => !istObjekt(q) || !istNichtLeererText(q.id))
      .map(([, i]) => `#${i}`);
    if (kaputteQuals.length) luecke(p.qualifikationen,
      `${n(kaputteQuals.length, "Qualifikationseintrag ist", "Qualifikationseinträge sind")} unvollständig oder ohne gültige Kennung.`,
      kaputteQuals, false,
      "Im Qualifikationskatalog jedem Eintrag eine gültige Kennung geben.",
      { prioritaet: "kritisch", ziel: { ansicht: "qualifikationen", ids: [...kaputteQuals].sort() } });
  }
  const quals = new Map((qualRoh || []).filter((q) => istObjekt(q) && istNichtLeererText(q.id)).map((q) => [q.id, q]));
  const verlangt = new Map(); // qualId → höchster geforderter Wert je Dienst
  const mindestQualKaputt = [];
  for (const d of dienste) {
    if (d.mindestQual === undefined || d.mindestQual === null) continue;
    if (!istObjekt(d.mindestQual)) {
      mindestQualKaputt.push(String(d.id ?? "?"));
      continue;
    }
    let daKaputt = false;
    for (const [qid, k] of Object.entries(d.mindestQual)) {
      if (k === undefined || k === null || k === 0) continue;
      if (!zahl(k) || !Number.isInteger(k) || k < 0) { daKaputt = true; continue; }
      verlangt.set(qid, Math.max(verlangt.get(qid) || 0, k));
    }
    if (daKaputt) mindestQualKaputt.push(String(d.id ?? "?"));
  }
  if (mindestQualKaputt.length) luecke(p.qualifikationen,
    `Bei ${n(mindestQualKaputt.length, "Dienstart", "Dienstarten")} ist der Qualifikationsbedarf ungültig.`,
    mindestQualKaputt, false,
    "Beim Qualifikationsbedarf der betroffenen Dienstarten ganze Zahlen >= 0 eintragen.",
    { prioritaet: "kritisch", ziel: { ansicht: "dienstarten", bereich: "mindestQual", ids: [...mindestQualKaputt].sort() } });
  const ungueltigePersonQual = idsOhne((x) => {
    const pq = x.qualifikationen;
    if (pq === undefined || pq === null) return false;
    if (!Array.isArray(pq)) return true;
    return pq.some((q) => !istNichtLeererText(q));
  });
  if (ungueltigePersonQual.length) luecke(p.qualifikationen,
    `Bei ${n(ungueltigePersonQual.length, "Person", "Personen")} sind die Qualifikationen ungültig erfasst.`,
    ungueltigePersonQual, false,
    "In der Personalakte nur gültige Qualifikationskennungen (Liste von Textkennungen) hinterlegen.",
    { prioritaet: "kritisch", personenbezogen: true, ziel: { ansicht: "personal", bereich: "qualifikationen", ids: [...ungueltigePersonQual].sort() } });
  if (qualRoh) {
    const unbekanntePersonQual = idsOhne((x) => Array.isArray(x.qualifikationen)
      && x.qualifikationen.some((q) => istNichtLeererText(q) && !quals.has(q)));
    if (unbekanntePersonQual.length) luecke(p.qualifikationen,
      `Bei ${n(unbekanntePersonQual.length, "Person", "Personen")} verweist mindestens eine Qualifikation auf einen unbekannten Eintrag.`,
      unbekanntePersonQual, false,
      "In der Personalakte nur im Katalog angelegte Qualifikationen zuordnen oder fehlende Qualifikationen anlegen.",
      { prioritaet: "kritisch", personenbezogen: true, ziel: { ansicht: "personal", bereich: "qualifikationen", ids: [...unbekanntePersonQual].sort() } });
  }
  const ohneQualAngabe = idsOhne((x) => x.qualifikationen === undefined || x.qualifikationen === null);
  if (ohneQualAngabe.length) {
    const text = `Bei ${n(ohneQualAngabe.length, "Person", "Personen")} sind die Qualifikationen nicht erfasst.`;
    luecke(p.qualifikationen, text, ohneQualAngabe, !verlangt.size, null,
      { prioritaet: verlangt.size ? "kritisch" : "hinweis", personenbezogen: true, ziel: { ansicht: "personal", bereich: "qualifikationen", ids: [...ohneQualAngabe].sort() } }); // Pflicht nur, wenn Dienste Qualifikationen verlangen
  }
  for (const [qid, k] of [...verlangt.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0])))) {
    const traeger = planbar.filter((x) => Array.isArray(x.qualifikationen) && x.qualifikationen.includes(qid)).map((x) => String(x.id ?? "?"));
    const bez = quals.has(qid) && quals.get(qid).name ? quals.get(qid).name : qid;
    if (!quals.has(qid)) luecke(p.qualifikationen, `Die geforderte Qualifikation „${bez}“ ist nicht angelegt.`, [qid], false, null,
      { prioritaet: "kritisch", ziel: { ansicht: "qualifikationen", ids: [qid] } });
    else if (traeger.length < k) luecke(p.qualifikationen, `Für „${bez}“ gibt es ${n(traeger.length, "Person", "Personen")}, je Dienst werden ${k} gebraucht.`, traeger, false, null,
      { prioritaet: "kritisch", ziel: { ansicht: "personal", bereich: "qualifikationen", ids: [...traeger].sort() } });
  }

  /* 4 Abwesenheiten */
  const abwRoh = liste(daten.abwesenheiten);
  if (!abwRoh) luecke(p.abwesenheiten, "Die Abwesenheiten sind nicht erfasst.");
  const idsAlle = new Set(alle.map((x) => x.id));
  const kaputt = [];
  let imZeitraum = 0;
  (abwRoh || []).forEach((a, i) => {
    const gut = istObjekt(a) && istTag(a.von) && istTag(a.bis) && a.von <= a.bis && idsAlle.has(a.personId);
    if (!gut) { kaputt.push(String(a && a.id !== undefined ? a.id : `#${i}`)); return; }
    if (a.von <= o.bis && a.bis >= o.von) imZeitraum++;
  });
  zaehler.abwesenheiten = imZeitraum;
  if (kaputt.length) luecke(p.abwesenheiten, `${n(kaputt.length, "Abwesenheit ist", "Abwesenheiten sind")} unvollständig oder ohne bekannte Person.`, kaputt, false, null,
    { prioritaet: "kritisch", ziel: { ansicht: "abwesenheiten", ids: [...kaputt].sort() } });

  /* 6b Zwingende Planungsgrenzen (P0-A Punkt 1 & 5: keine stillen produktiven Standardwerte 11/6/4). */
  if (daten.einstellungen !== undefined && daten.einstellungen !== null && !istObjekt(daten.einstellungen))
    luecke(p.regeln, "Die Betriebseinstellungen sind nicht lesbar.", ["einstellungen"], false,
      "Betriebseinstellungen prüfen und als gültige Konfiguration speichern.",
      { prioritaet: "kritisch", ziel: { ansicht: "einstellungen", bereich: "einstellungen" } });
  const einst = istObjekt(daten.einstellungen) ? daten.einstellungen : {};
  const ruheLage = ruhezeitReifeLage(einst.ruhezeit);
  if (!ruheLage.gueltig) luecke(p.regeln, ruheLage.hinweis, ["ruhezeit"], false,
    "In den Betriebseinstellungen eine gültige Mindestruhezeit (Zahl zwischen 11 und 24 h) ausdrücklich hinterlegen.",
    { prioritaet: "kritisch", ziel: { ansicht: "einstellungen", bereich: "ruhezeit" } });
  const folgeLage = maxFolgeLage(einst.maxFolge);
  if (!folgeLage.gueltig) luecke(p.regeln, `${folgeLage.hinweis}.`, ["maxFolge"], false,
    "In den Betriebseinstellungen die Höchstzahl Dienste in Folge (ganze Zahl >= 1) ausdrücklich hinterlegen.",
    { prioritaet: "kritisch", ziel: { ansicht: "einstellungen", bereich: "maxFolge" } });
  const nachtFolgeLage = maxNachtFolgeLage(einst.maxNachtFolge);
  if (!nachtFolgeLage.gueltig) luecke(p.regeln, `${nachtFolgeLage.hinweis}.`, ["maxNachtFolge"], false,
    "In den Betriebseinstellungen die Höchstzahl Nachtdienste in Folge (ganze Zahl >= 1) ausdrücklich hinterlegen.",
    { prioritaet: "kritisch", ziel: { ansicht: "einstellungen", bereich: "maxNachtFolge" } });
  if (folgeLage.gueltig && nachtFolgeLage.gueltig && nachtFolgeLage.wert > folgeLage.wert)
    luecke(p.regeln,
      `Die Höchstzahl Nachtdienste in Folge (${nachtFolgeLage.wert}) darf nicht größer sein als die Höchstzahl Dienste in Folge (${folgeLage.wert}).`,
      ["maxFolge", "maxNachtFolge"], false,
      "In den Betriebseinstellungen die Höchstzahl Nachtdienste in Folge höchstens so hoch wie die Höchstzahl Dienste in Folge festlegen.",
      { prioritaet: "kritisch", ziel: { ansicht: "einstellungen", bereich: "maxNachtFolge" } });
  if (einst.maxUrlaubJeEinheit !== undefined && (!zahl(einst.maxUrlaubJeEinheit) || !Number.isInteger(einst.maxUrlaubJeEinheit) || einst.maxUrlaubJeEinheit < 0))
    luecke(p.regeln, "Die Einstellung „maxUrlaubJeEinheit“ ist ungültig.", ["maxUrlaubJeEinheit"], false,
      "In den Betriebseinstellungen eine ganze Zahl ab 0 für gleichzeitige Urlaube je Einheit eintragen.",
      { prioritaet: "kritisch", ziel: { ansicht: "einstellungen", bereich: "maxUrlaubJeEinheit" } });
  const nvFormatOk = einst.nachtVon === undefined || einst.nachtVon === null || istZeit(einst.nachtVon);
  const nbFormatOk = einst.nachtBis === undefined || einst.nachtBis === null || istZeit(einst.nachtBis);
  const nf = nachtFenster(einst);
  if (!nvFormatOk || !nbFormatOk || nf.von === nf.bis)
    luecke(p.regeln, !nvFormatOk || !nbFormatOk
      ? "Die Einstellung des Nachtfensters (nachtVon/nachtBis) ist ungültig."
      : "Die Einstellung des Nachtfensters (nachtVon/nachtBis) ist ungültig: Beginn und Ende dürfen nicht gleich sein.",
    ["nachtFenster"], false,
    "In den Betriebseinstellungen gültige Uhrzeiten (HH:MM) für Beginn und Ende des Nachtfensters festlegen.",
    { prioritaet: "kritisch", ziel: { ansicht: "einstellungen", bereich: "nachtFenster" } });
  if (einst.nachtschichtAbStunden !== undefined && einst.nachtschichtAbStunden !== null
    && (!zahl(einst.nachtschichtAbStunden) || einst.nachtschichtAbStunden <= 0 || einst.nachtschichtAbStunden > 24))
    luecke(p.regeln, "Die Einstellung „nachtschichtAbStunden“ ist ungültig.", ["nachtschichtAbStunden"], false,
      "In den Betriebseinstellungen eine Zahl größer als 0 und höchstens 24 Stunden eintragen.",
      { prioritaet: "kritisch", ziel: { ansicht: "einstellungen", bereich: "nachtschichtAbStunden" } });
  if (einst.ausgleichGrenze !== undefined && einst.ausgleichGrenze !== null && (!zahl(einst.ausgleichGrenze) || einst.ausgleichGrenze <= 0))
    luecke(p.regeln, "Die Einstellung „ausgleichGrenze“ ist ungültig.", ["ausgleichGrenze"], false,
      "In den Betriebseinstellungen eine positive Stundenzahl als Warnschwelle des Stundenkontos eintragen.",
      { prioritaet: "kritisch", ziel: { ansicht: "einstellungen", bereich: "ausgleichGrenze" } });
  if (einst.kontoGrenzeHart !== undefined && einst.kontoGrenzeHart !== null && kontoGrenzeHartFehler(einst.kontoGrenzeHart) !== null)
    luecke(p.regeln, "Die Einstellung „kontoGrenzeHart“ ist ungültig.", ["kontoGrenzeHart"], false,
      "In den Betriebseinstellungen eine Zahl über 0 und höchstens 2000 Stunden eintragen oder das Feld leer lassen.",
      { prioritaet: "kritisch", ziel: { ansicht: "einstellungen", bereich: "kontoGrenzeHart" } });
  if (einst.wochenstunden !== undefined && (!zahl(einst.wochenstunden) || einst.wochenstunden <= 0 || einst.wochenstunden > MAX_WOCHENSTUNDEN))
    luecke(p.regeln, "Die Einstellung „wochenstunden“ ist ungültig.", ["wochenstunden"], false,
      `In den Betriebseinstellungen eine gültige Wochenstundenzahl (> 0 bis ${MAX_WOCHENSTUNDEN} h) eintragen.`,
      { prioritaet: "kritisch", ziel: { ansicht: "einstellungen", bereich: "wochenstunden" } });
  if (einst.sollWochenstunden !== undefined && (!zahl(einst.sollWochenstunden) || einst.sollWochenstunden <= 0 || einst.sollWochenstunden > MAX_WOCHENSTUNDEN))
    luecke(p.regeln, "Die Einstellung „sollWochenstunden“ ist ungültig.", ["sollWochenstunden"], false,
      `In den Betriebseinstellungen eine gültige Soll-Wochenarbeitszeit (> 0 bis ${MAX_WOCHENSTUNDEN} h) eintragen.`,
      { prioritaet: "kritisch", ziel: { ansicht: "einstellungen", bereich: "sollWochenstunden" } });
  if (einst.maxTagesstunden !== undefined && (!zahl(einst.maxTagesstunden) || einst.maxTagesstunden <= 0 || einst.maxTagesstunden > HOECHST_TAG))
    luecke(p.regeln,
      zahl(einst.maxTagesstunden) && einst.maxTagesstunden > HOECHST_TAG
        ? `Die Einstellung „maxTagesstunden“ (${einst.maxTagesstunden} h) überschreitet die gesetzliche Höchstarbeitszeit von ${HOECHST_TAG} h (§ 3 Satz 2 ArbZG; ohne wirksame Öffnung nach § 7 Abs. 1, 3 ArbZG).`
        : "Die Einstellung „maxTagesstunden“ ist ungültig.",
      ["maxTagesstunden"], false,
      `In den Betriebseinstellungen eine gültige Tageshöchstarbeitszeit (> 0 bis ${HOECHST_TAG} h nach § 3 Satz 2 ArbZG) eintragen.`,
      { prioritaet: "kritisch", ziel: { ansicht: "einstellungen", bereich: "maxTagesstunden" } });
  if (einst.ausgleichWochen !== undefined && (!zahl(einst.ausgleichWochen) || !Number.isInteger(einst.ausgleichWochen) || einst.ausgleichWochen < 1 || einst.ausgleichWochen > AUSGLEICH_WOCHEN))
    luecke(p.regeln,
      zahl(einst.ausgleichWochen) && Number.isInteger(einst.ausgleichWochen) && einst.ausgleichWochen > AUSGLEICH_WOCHEN
        ? `Die Einstellung „ausgleichWochen“ (${einst.ausgleichWochen} Wochen) überschreitet den gesetzlichen Ausgleichszeitraum von ${AUSGLEICH_WOCHEN} Wochen (§ 3 Satz 2 ArbZG; ohne wirksame Öffnung nach § 7 Abs. 1, 3 ArbZG).`
        : "Die Einstellung „ausgleichWochen“ ist ungültig.",
      ["ausgleichWochen"], false,
      `In den Betriebseinstellungen eine ganze Zahl zwischen 1 und ${AUSGLEICH_WOCHEN} Wochen (§ 3 Satz 2 ArbZG) eintragen.`,
      { prioritaet: "kritisch", ziel: { ansicht: "einstellungen", bereich: "ausgleichWochen" } });
  if (einst.ausgleichFristMonate !== undefined && (!zahl(einst.ausgleichFristMonate) || !Number.isInteger(einst.ausgleichFristMonate) || einst.ausgleichFristMonate < 1 || einst.ausgleichFristMonate > 24))
    luecke(p.regeln, "Die Einstellung „ausgleichFristMonate“ ist ungültig.", ["ausgleichFristMonate"], false,
      "In den Betriebseinstellungen eine ganze Zahl zwischen 1 und 24 Monaten eintragen.",
      { prioritaet: "kritisch", ziel: { ansicht: "einstellungen", bereich: "ausgleichFristMonate" } });
  if (einst.urlaubsanspruch !== undefined && (!zahl(einst.urlaubsanspruch) || einst.urlaubsanspruch < 0 || einst.urlaubsanspruch > 366))
    luecke(p.regeln, "Die Einstellung „urlaubsanspruch“ ist ungültig.", ["urlaubsanspruch"], false,
      "In den Betriebseinstellungen einen gültigen Urlaubsanspruch (0 bis 366 Tage) eintragen.",
      { prioritaet: "kritisch", ziel: { ansicht: "einstellungen", bereich: "urlaubsanspruch" } });
  if (einst.maxVerschiebungMin !== undefined && einst.maxVerschiebungMin !== null
    && (!zahl(einst.maxVerschiebungMin) || einst.maxVerschiebungMin < 0 || einst.maxVerschiebungMin > 180))
    luecke(p.regeln, "Die Einstellung „maxVerschiebungMin“ ist ungültig.", ["maxVerschiebungMin"], false,
      "In den Betriebseinstellungen einen Wert zwischen 0 und 180 Minuten eintragen oder das Feld leer lassen.",
      { prioritaet: "kritisch", ziel: { ansicht: "einstellungen", bereich: "maxVerschiebungMin" } });
  if (einst.pausen !== undefined) {
    const pv = einst.pausen;
    const pvObjOk = istObjekt(pv);
    const ab6Ok = !pvObjOk || pv.ab6h === undefined || (zahl(pv.ab6h) && pv.ab6h >= PAUSE_AB6H_MIN && pv.ab6h <= 720);
    const ab9Ok = !pvObjOk || pv.ab9h === undefined || (zahl(pv.ab9h) && pv.ab9h >= PAUSE_AB9H_MIN && pv.ab9h <= 720);
    const reihenfolgeOk = !pvObjOk || !zahl(pv.ab6h) || !zahl(pv.ab9h) || pv.ab9h >= pv.ab6h;
    if (!pvObjOk || !ab6Ok || !ab9Ok || !reihenfolgeOk)
      luecke(p.regeln,
        !pvObjOk
          ? "Die Einstellung „pausen“ ist ungültig."
          : !reihenfolgeOk
            ? "Die Pauseneinstellung ist ungültig: „ab9h“ darf nicht kleiner als „ab6h“ sein."
            : `Die Pauseneinstellung ist ungültig (erforderlich nach § 4 ArbZG: ab 6 h mindestens ${PAUSE_AB6H_MIN} Min., ab 9 h mindestens ${PAUSE_AB9H_MIN} Min.).`,
        ["pausen"], false,
        `In den Betriebseinstellungen gültige Pausenwerte festlegen (ab6h >= ${PAUSE_AB6H_MIN} Min., ab9h >= ${PAUSE_AB9H_MIN} Min. und ab9h >= ab6h).`,
        { prioritaet: "kritisch", ziel: { ansicht: "einstellungen", bereich: "pausen" } });
  }
  const ungueltigePersonGrenzen = idsOhne((x) => {
    const ein = x.einschraenkungen;
    if (ein === undefined || ein === null) return false;
    if (!istObjekt(ein)) return true;
    if (ein.keineNacht !== undefined && ein.keineNacht !== null && typeof ein.keineNacht !== "boolean") return true;
    if (ein.keinAlleindienst !== undefined && ein.keinAlleindienst !== null && typeof ein.keinAlleindienst !== "boolean") return true;
    if (ein.maxDiensteWoche !== undefined && ein.maxDiensteWoche !== null
      && (!zahl(ein.maxDiensteWoche) || !Number.isInteger(ein.maxDiensteWoche) || ein.maxDiensteWoche < 1 || ein.maxDiensteWoche > 7)) return true;
    const wg = ein.wiedereingliederung;
    if (wg !== undefined && wg !== null) {
      if (!istObjekt(wg) || !zahl(wg.maxStundenWoche) || wg.maxStundenWoche < 0 || wg.maxStundenWoche > MAX_WOCHENSTUNDEN) return true;
      const vonLeer = wg.von === undefined || wg.von === null || wg.von === "";
      const bisLeer = wg.bis === undefined || wg.bis === null || wg.bis === "";
      if ((!vonLeer && !istTag(wg.von)) || (!bisLeer && !istTag(wg.bis))) return true;
      if (istTag(wg.von) && istTag(wg.bis) && wg.von > wg.bis) return true;
    }
    return false;
  });
  if (ungueltigePersonGrenzen.length) luecke(p.regeln,
    `Bei ${n(ungueltigePersonGrenzen.length, "Person", "Personen")} ist eine Einsatzgrenze (maxDiensteWoche/Wiedereingliederung) ungültig.`,
    ungueltigePersonGrenzen, false,
    "In der Personalakte die Einschränkungen prüfen (maxDiensteWoche 1–7, gültige Wiedereingliederungsdaten und Wochenstunden).",
    { prioritaet: "kritisch", ziel: { ansicht: "personal", bereich: "einschraenkungen", ids: [...ungueltigePersonGrenzen].sort() } });

  /* 7 Vorgaben und Wünsche (fehlen ist ein Hinweis, kaputt ist eine Lücke) */
  const vorRoh = daten.vorgaben === undefined ? undefined : liste(daten.vorgaben);
  if (vorRoh === undefined) luecke(p.vorgaben, "Es sind keine internen Vorgaben hinterlegt.", [], true, null,
    { prioritaet: "hinweis", ziel: { ansicht: "vorgaben" } });
  else if (vorRoh === null) luecke(p.vorgaben, "Die internen Vorgaben sind nicht lesbar.", [], false,
    "Interne Vorgaben prüfen und als gültige Liste speichern.",
    { prioritaet: "kritisch", ziel: { ansicht: "vorgaben" } });
  else {
    zaehler.vorgaben = vorRoh.length;
    /* Bestandsvorgaben (server/lib/vorgaben.mjs) führen die Regelart im Feld „regelart“; „typ“ ist die Form des Regelobjekts
       (vorgabeAlsRegel) und bleibt als Altform lesbar. Nur Entwurf und inaktiv bleiben ungeprüft: sie wirken nicht und sind
       keine Blockade; ohne Status (Regelobjekt) und mit jedem anderen Status wird geprüft (fail-closed). */
    const regelartVon = (v) => (v.regelart !== undefined && v.regelart !== null ? v.regelart : v.typ);
    const ruhend = (v) => v.status === "entwurf" || v.status === "inaktiv";
    const schlecht = vorRoh.map((v, i) => [v, i])
      .filter(([v]) => !istObjekt(v)
        || (!ruhend(v) && (!REGELARTEN_ALLE.includes(regelartVon(v)) || !istObjekt(v.parameter) || !Object.keys(v.parameter).length)))
      .map(([v, i]) => String(v && v.id !== undefined ? v.id : `#${i}`));
    if (schlecht.length) luecke(p.vorgaben, `${n(schlecht.length, "Vorgabe ist", "Vorgaben sind")} unvollständig.`, schlecht, false,
      "Die betroffenen aktiven Vorgaben vervollständigen (gültige Regelart und Parameter) oder auf Entwurf/Inaktiv setzen.",
      { prioritaet: "kritisch", ziel: { ansicht: "vorgaben", ids: [...schlecht].sort() } });
  }
  if (daten.wuensche !== undefined && !liste(daten.wuensche)) luecke(p.vorgaben, "Die Wünsche sind nicht lesbar.", [], false,
    "Die gespeicherten Dienstwünsche prüfen und als gültige Liste speichern.",
    { prioritaet: "kritisch", ziel: { ansicht: "vorgaben" } });

  return fertig(zeitraum);
}

/**
 * Darf jetzt ein Vorschlag gerechnet werden? (Plan 7.3: automatisch / nur auf
 * Knopfdruck / aus.) Ein nicht planungsreifer Bestand wird nie gerechnet.
 * @param {{urteil?:string}} reife Ergebnis von planungsreife()
 * @param {"automatisch"|"knopfdruck"|"aus"} modus
 * @param {boolean} [knopf] Die Planung hat „Vorschlag erstellen" gedrückt
 * @returns {{erlaubt:boolean, grund:string}}
 */
export function vorschlagErlaubt(reife, modus, knopf = false) {
  if (!reife || !["nicht_bereit", "bereit", "bereit_mit_hinweisen"].includes(reife.urteil)) return { erlaubt: false, grund: "keine_pruefung" };
  if (modus === "aus") return { erlaubt: false, grund: "aus" };
  if (reife.urteil === "nicht_bereit") return { erlaubt: false, grund: "nicht_bereit" };
  if (modus === "automatisch") return { erlaubt: true, grund: "automatisch" };
  if (modus === "knopfdruck") return knopf ? { erlaubt: true, grund: "knopfdruck" } : { erlaubt: false, grund: "wartet_auf_knopfdruck" };
  return { erlaubt: false, grund: "unbekannter_modus" };
}
