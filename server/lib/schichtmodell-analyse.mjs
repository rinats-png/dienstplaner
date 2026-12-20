/* ==========================================================================
   SCHICHTMODELL-ANALYSE (F8) — reine Rechnung mit Bewertungstext, ohne Modell

   Bewertet die hinterlegte Schichtfolge des Betriebs in drei Ebenen (Spezifikation 7.4): A Legalität, B Machbarkeit,
   C Robustheit. Angezeigt werden Zustände mit Kennzahlen, nie „gut/schlecht“, keine Kosten, keine Personalempfehlung.
   Ergebnis nur Summen: keine Person, keine Kennung von Personen, keine Einheit, keine Abwesenheit. Zahlen aus dem
   Personalbestand entfallen unter der Mindestgruppe des Betriebs (kleingruppe.mjs). Gerechnet wird das Modell selbst:
   ohne Abweichungen und Abwesenheiten, je Einheit ihre Folge ab dem Stichtag. Springer (Pool) fahren keine Folge.
   Ein Altmodell aus Dokumenten wird hier nicht eingelesen. Rein: keine Ablage, kein Netz, die Eingabe bleibt unverändert.
   ========================================================================== */
import { addDays, arbeitsEnde, dauerAm, fenster, ruhezeitAusgenommen, ruhezeitWirksam } from "./regelwerk.mjs";
import { dauer, ohneZeiten } from "./schutzpruefung.mjs";
import { einheitAm, einheitDienst, imDienst, qualGueltig } from "./fachpruefung.mjs";
import { mindestFuer } from "./isteinfrieren.mjs";
import { kontiKennzahlen, KONTI_RICHTWERTE } from "./modul-kontimodelle.mjs";
import { modulAktiv } from "./branchenmodule.mjs";
import { bereitschaftIndex, bereitschaftWochenBefunde } from "./modul-bereitschaftsdienst.mjs";
import { geteiltSpanneBefund } from "./modul-geteilterdienst.mjs";
import { rotationUeberschneidungen } from "./modul-rotation.mjs";
import { anlagenBedarf } from "./modul-anlagen.mjs";
import { kontrollgangLuecken } from "./modul-wachbuch.mjs";
import { pruefeRegel } from "./regelbaukasten.mjs";
import { kleingruppeK } from "./kleingruppe.mjs";
import { tarifImMonat } from "./preise.mjs";
import { betriebSicht } from "./sicht.mjs";
import { betriebstag } from "./betriebszeit.mjs";

/** Spezifikation: F8 nur im höchsten Tarif und nur für die Leitung. */
export const F8_TARIF = "enterprise";
export const F8_ROLLEN = Object.freeze(["leitung"]);
/** Gedachte Urlaubsspitze (Anteil der eingeteilten Kräfte) und Ausfallzahlen der Ebene C. */
export const URLAUBSSPITZE_PROZENT = 20;
export const AUSFAELLE = Object.freeze([1, 2, 3]);
const TAG_STUNDEN_MAX = 10, WOCHE_STUNDEN_MAX = 48, TAGE_MAX = 364;

export const HINWEIS_SCHICHTMODELL = "Geprüft wird die hinterlegte Schichtfolge, nicht der aktuelle Plan. Die Zustände ersetzen keine "
  + "Planprüfung und keine rechtliche Bewertung.";

const liste = (w) => (Array.isArray(w) ? w : []);
const runden = (x) => Math.round(x * 10) / 10;
const zahlText = (x) => String(x).replace(".", ",");
const istFrei = (t) => !t || t === "-";
const ggt = (a, b) => (b ? ggt(b, a % b) : a);

/** Ebene A: nur die Folge und die Dienstzeiten, keine Personen. */
function legalitaet(m, folge, arten) {
  const grenze = ruhezeitWirksam((m.einstellungen || {}).ruhezeit);
  let ruhezeit = 0, tagUeber = 0, unpruefbar = 0, stunden = 0, serie = 0, maxSerie = 0;
  /* Zweimal durchlaufen, damit eine Serie über das Zyklusende zählt. */
  for (let i = 0; i < folge.length * 2; i++) {
    serie = istFrei(folge[i % folge.length]) ? 0 : Math.min(serie + 1, folge.length);
    maxSerie = Math.max(maxSerie, serie);
  }
  folge.forEach((id, i) => {
    if (istFrei(id)) return;
    const da = arten.get(id);
    if (!da || ohneZeiten(da)) { unpruefbar += 1; return; }
    stunden += dauer(da);
    if (!da.rufbereitschaft && da.form !== "ruf" && dauer(da) > TAG_STUNDEN_MAX) tagUeber += 1;
    const nx = arten.get(folge[(i + 1) % folge.length]);
    if (!nx || ohneZeiten(nx)) return;
    if ((fenster("2024-01-02", nx)[0] - arbeitsEnde("2024-01-01", da)) / 60 < grenze) ruhezeit += 1;
  });
  const wochenstunden = runden((stunden * 7) / folge.length);
  const serieGrenze = Number((m.einstellungen || {}).maxFolge) || null;
  return {
    ruhezeitVerletzungen: ruhezeit, tageUeberZehnStunden: tagUeber, wochenstunden, laengsteSerie: maxSerie, serieGrenze,
    serieUeberschritten: serieGrenze !== null && maxSerie > serieGrenze ? 1 : 0,
    wochenstundenUeberschritten: wochenstunden > WOCHE_STUNDEN_MAX ? 1 : 0, nichtPruefbareDienste: unpruefbar,
  };
}

/** Wechselbelastung der Folge: dieselben Richtwerte wie der Modell-Assistent (keine Rechtsregel). */
function belastung(m, folge, arten) {
  const dienste = [...new Set(folge.filter((t) => !istFrei(t) && arten.has(t) && !ohneZeiten(arten.get(t))))]
    .sort((a, b) => String(arten.get(a).start).localeCompare(String(arten.get(b).start)));
  const zeiten = Object.fromEntries(dienste.map((d) => [d, arten.get(d)]));
  const einheitenAktiv = liste(m.einheiten).filter((e) => e && !e.pool);
  const gruppen = Math.max(1, einheitenAktiv.length);
  const versatzTage = einheitenAktiv.length > 1
    ? Math.max(0, Number(einheitenAktiv[1].versatz) - Number(einheitenAktiv[0].versatz) || 0)
    : 0;
  const k = kontiKennzahlen({ tage: folge.map((t) => (istFrei(t) ? "-" : t)), gruppen, versatzTage, dienste }, zeiten);
  return { nachtserie: k.maxNacht, dienstserie: k.maxSerie, rueckwaertswechsel: k.rueckwaerts, einzeldienste: k.einzel, gruppen, versatzTage };
}

/** Je Tag und Dienst: Bedarf und eingeteilte Kräfte laut Folge (inkl. Posten-Dienste, W11/P0-B). */
function slots(m, personen, stichtag, tage) {
  const einheiten = liste(m.einheiten).filter((e) => e && !e.pool);
  const arten = liste(m.dienstarten).filter((da) => !!da);
  const aus = [];
  for (let i = 0; i < tage; i++) {
    const d = addDays(stichtag, i);
    const dienstJe = new Map(einheiten.map((e) => [e.id, einheitDienst(m, e.id, d)]));
    for (const da of arten) {
      const soll = mindestFuer(m, da, d) || 0;
      const qual = Object.entries(da.mindestQual || {}).filter(([, n]) => n > 0);
      if (!(soll > 0) && !qual.length && !da.posten) continue;
      const im = personen.filter((x) => dienstJe.get(x.einheit) === da.id);
      aus.push({ da, soll, anzahl: im.length, istPosten: !!da.posten,
        qual: qual.map(([qid, n]) => ({ qid, noetig: n, ist: im.filter((x) => qualGueltig(m, x.p, qid, d)).length })) });
    }
  }
  return aus;
}

/** Modul-Übersicht für P0-B (alle 12 Branchenmodule, ohne Personenbezug unter kleingruppeK). */
function branchenmodulAnalyse(m, stichtag, tage, allSlots, personen) {
  const aktiv = (id) => modulAktiv(m, id);
  const bis = addDays(stichtag, Math.max(0, tage - 1));
  const postenSlots = allSlots.filter((x) => x.istPosten).length;
  const geteilteDienste = liste(m.dienstarten).filter((d) => d && d.zweiterAbschnitt);
  let geteiltSpannenBefunde = 0;
  if (aktiv("geteilterdienst")) {
    for (const da of geteilteDienste) {
      const gb = geteiltSpanneBefund(m, da, stichtag, { auswerten: pruefeRegel });
      if (gb && !gb.offen) geteiltSpannenBefunde += 1;
    }
  }
  let bereitschaftKonflikte = 0;
  if (aktiv("bereitschaftsdienst") && m.bereitschaft && typeof m.bereitschaft === "object") {
    const bIdx = bereitschaftIndex(m);
    const daById = new Map(liste(m.dienstarten).filter(Boolean).map((d) => [d.id, d]));
    for (const p of personen) {
      const pid = String(p.p.id);
      if (!bIdx.nachPerson.has(pid)) continue;
      const regulaerTagMinuten = (_pid, tag) => {
        const did = einheitDienst(m, p.einheit, tag);
        if (!did || did === "-") return 0;
        const da = daById.get(did);
        return da && !ohneZeiten(da) && !ruhezeitAusgenommen(da) ? Math.round(dauerAm(tag, da) * 60) : 0;
      };
      const regulaerMinuten = (_pid, mo) => {
        let min = 0;
        for (let i = 0; i < 7; i++) min += regulaerTagMinuten(_pid, addDays(mo, i));
        return min;
      };
      for (const w of bereitschaftWochenBefunde(m, { personId: pid, von: stichtag, bis, regulaerMinuten, regulaerTagMinuten, index: bIdx })) {
        if (w.zustand === "verletzt") bereitschaftKonflikte += 1;
      }
    }
  }
  let anlagenUnterdeckung = 0;
  if (aktiv("anlagen")) {
    for (const da of liste(m.dienstarten).filter(Boolean)) {
      const bed = anlagenBedarf(m, stichtag, da.id);
      if (bed && bed.summe > 0) {
        const slot = allSlots.find((s) => s.da.id === da.id);
        if (!slot || slot.anzahl < bed.summe) anlagenUnterdeckung += 1;
      }
    }
  }
  const rotationKonflikte = aktiv("rotation") ? rotationUeberschneidungen(m.rotationen).length : 0;
  const wachbuchLuecken = aktiv("wachbuch") && Array.isArray(m.objekte)
    ? m.objekte.reduce((sum, ob) => sum + (ob && ob.id ? kontrollgangLuecken(m.wachbuch, { objektId: ob.id, datum: stichtag, intervallMinuten: 60 }).length : 0), 0)
    : 0;
  return {
    posten: { aktiv: aktiv("posten"), slots: postenSlots },
    wachbuch: { aktiv: aktiv("wachbuch"), kontrollgangLuecken: wachbuchLuecken },
    objektbericht: { aktiv: aktiv("objektbericht") },
    bereichsplan: { aktiv: aktiv("bereichsplan"), bereiche: liste(m.einheiten).reduce((s, e) => s + liste(e && e.bereiche).length, 0) },
    pflegequal: { aktiv: aktiv("pflegequal"), niveaus: liste(m.pflegeNiveaus).length },
    bereitschaftsdienst: { aktiv: aktiv("bereitschaftsdienst"), wochenVerletzungen: bereitschaftKonflikte },
    geteilterdienst: { aktiv: aktiv("geteilterdienst"), dienstarten: geteilteDienste.length, spannenBefunde: geteiltSpannenBefunde },
    funktionsdienst: { aktiv: aktiv("funktionsdienst"), bereiche: liste(m.funktionsbereiche).length },
    rotation: { aktiv: aktiv("rotation"), ueberschneidungen: rotationKonflikte },
    anlagen: { aktiv: aktiv("anlagen"), unterdecktAmStichtag: anlagenUnterdeckung },
    maschinenqual: { aktiv: aktiv("maschinenqual"), kompetenzen: liste(m.kompetenzen).filter((k) => k && k.anlageId).length },
    kontimodelle: { aktiv: aktiv("kontimodelle") },
  };
}

/** @returns {{ verdeckt: boolean, branchenmodule?: any, machbarkeit?: any, robustheit?: any }} */
function personalEbenen(m, stichtag, tage) {
  const einheiten = new Set(liste(m.einheiten).filter((e) => e && !e.pool).map((e) => e.id));
  const personen = liste(m.personen).filter((p) => p && p.imSchichtdienst !== false && imDienst(p, stichtag))
    .map((p) => ({ p, einheit: einheitAm(p, stichtag) })).filter((x) => einheiten.has(x.einheit));
  const k = kleingruppeK(m);
  if (personen.length < k) return { verdeckt: true };
  const s = slots(m, personen, stichtag, tage);
  /* Qualifikationen, die weniger als k (aber mindestens eine) Person trägt, werden nicht ausgewiesen. */
  const verdeckteQual = new Set();
  for (const qid of new Set(s.flatMap((x) => x.qual.map((q) => q.qid)))) {
    const n = personen.filter((x) => qualGueltig(m, x.p, qid, stichtag)).length;
    if (n > 0 && n < k) verdeckteQual.add(qid);
  }
  const qual = s.flatMap((x) => x.qual.filter((q) => !verdeckteQual.has(q.qid)));
  const soll = s.reduce((a, x) => a + x.soll, 0);
  const gedeckt = s.reduce((a, x) => a + Math.min(x.anzahl, x.soll), 0);
  const bedarf = s.reduce((a, x) => a + x.soll * dauer(x.da), 0) / (tage / 7);
  const kapazitaet = personen.reduce((a, x) => a + (Number(x.p.wochenstunden) || 0), 0);
  const unter = (ist) => s.filter((x) => x.soll > 0 && ist(x) < x.soll).length;
  const bedarfOk = soll > 0;
  /** @type {Record<string, number|null>} */
  const ausfaelle = Object.fromEntries(AUSFAELLE.map((n) => [`unterdecktBei${n}Ausfaellen`, bedarfOk ? unter((x) => x.anzahl - n) : null]));
  return {
    verdeckt: false,
    branchenmodule: branchenmodulAnalyse(m, stichtag, tage, s, personen),
    machbarkeit: {
      deckungsgrad: bedarfOk ? Math.round((gedeckt / soll) * 1000) / 10 : null,
      unterdeckteDienste: bedarfOk ? unter((x) => x.anzahl) : null,
      bedarfStundenJeWoche: bedarfOk ? runden(bedarf) : null,
      kapazitaetStundenJeWoche: runden(kapazitaet),
      fehlendeQualifikationsSlots: qual.reduce((a, q) => a + Math.max(0, q.noetig - q.ist), 0),
      qualifikationenNichtAusgewiesen: verdeckteQual.size,
    },
    robustheit: {
      ...ausfaelle,
      unterdecktBeiUrlaubsspitze: bedarfOk ? unter((x) => x.anzahl - Math.ceil((x.anzahl * URLAUBSSPITZE_PROZENT) / 100)) : null,
      unterdecktBeiHoehererMindestbesetzung: bedarfOk ? s.filter((x) => x.soll > 0 && x.anzahl < x.soll + 1).length : null,
      qualifikationsSlotsBeiEinemAusfall: qual.filter((q) => q.ist - 1 < q.noetig).length,
    },
  };
}

function texte(a, b, c, w) {
  const saetze = [];
  const teile = [];
  if (a.ruhezeitVerletzungen) teile.push(`${a.ruhezeitVerletzungen} Wechsel unter der Ruhezeit`);
  if (a.tageUeberZehnStunden) teile.push(`${a.tageUeberZehnStunden} Dienste über ${TAG_STUNDEN_MAX} Stunden`);
  if (a.wochenstundenUeberschritten) teile.push(`im Mittel ${zahlText(a.wochenstunden)} Stunden je Woche (über ${WOCHE_STUNDEN_MAX})`);
  if (a.serieUeberschritten) teile.push(`${a.laengsteSerie} Dienste am Stück (Grenze ${a.serieGrenze})`);
  if (a.nichtPruefbareDienste) teile.push(`${a.nichtPruefbareDienste} Dienste ohne prüfbare Uhrzeiten`);
  saetze.push(teile.length ? `Legalität: ${teile.join(", ")}.`
    : "Legalität: regelkonform bei Ruhezeit, Dienstlänge, Wochenstunden und Dienstserie.");
  if (!b) {
    saetze.push("Machbarkeit und Robustheit: nicht ausgewiesen, weil die Gruppe dafür zu klein ist.");
  } else {
    saetze.push(b.deckungsgrad === null ? "Machbarkeit: keine Mindestbesetzung hinterlegt."
      : `Machbarkeit: Deckungsgrad ${zahlText(b.deckungsgrad)} %, Bedarf ${zahlText(b.bedarfStundenJeWoche)} h gegen Kapazität `
        + `${zahlText(b.kapazitaetStundenJeWoche)} h je Woche.`);
    if (b.fehlendeQualifikationsSlots) saetze.push(`Es fehlen rechnerisch ${b.fehlendeQualifikationsSlots} Qualifikationsslots im Durchlauf.`);
    if (b.qualifikationenNichtAusgewiesen) saetze.push("Einzelne Qualifikationen sind wegen kleiner Gruppen nicht ausgewiesen.");
    if (c.unterdecktBei1Ausfaellen !== null) saetze.push(`Robustheit: unterdeckte Dienste bei einem, zwei, drei Ausfällen: `
      + `${AUSFAELLE.map((n) => c[`unterdecktBei${n}Ausfaellen`]).join(", ")}; bei ${URLAUBSSPITZE_PROZENT} % Urlaubsspitze: `
      + `${c.unterdecktBeiUrlaubsspitze}.`);
  }
  saetze.push(`Wechselbelastung: höchstens ${w.nachtserie} Nächte und ${w.dienstserie} Dienste am Stück, `
    + `${w.rueckwaertswechsel} Rückwärtswechsel je Zyklus.`);
  return saetze;
}

/**
 * @param {any} m Betrieb (Rollensicht) @param {{ stichtag: string }} opt
 * @returns {any} { ok: false, grund } oder { ok: true, zustaende, ebenen, bewertung, hinweis }
 */
export function schichtmodellAnalyse(m, { stichtag }) {
  const folge = m && m.zyklus && m.zyklus.tage;
  if (!Array.isArray(folge) || !folge.length || folge.length > TAGE_MAX || folge.every(istFrei)
    || typeof m.anker !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(String(stichtag))) return { ok: false, grund: "kein-zyklus" };
  const arten = new Map(liste(m.dienstarten).map((d) => [d.id, d]));
  const tage = Math.min((folge.length * 7) / ggt(folge.length, 7), TAGE_MAX);
  const a = legalitaet(m, folge, arten);
  const w = belastung(m, folge, arten);
  const p = personalEbenen(m, stichtag, tage);
  const b = p.verdeckt ? null : p.machbarkeit;
  const c = p.verdeckt ? null : p.robustheit;

  const zustaende = [];
  if (a.ruhezeitVerletzungen || a.tageUeberZehnStunden || a.wochenstundenUeberschritten || a.serieUeberschritten) zustaende.push("Regelbefunde");
  else if (!a.nichtPruefbareDienste) zustaende.push("regelkonform");
  if (b && (b.unterdeckteDienste > 0 || b.fehlendeQualifikationsSlots > 0
    || (b.bedarfStundenJeWoche !== null && b.kapazitaetStundenJeWoche < b.bedarfStundenJeWoche))) zustaende.push("rechnerisch unterdeckt");
  if (c && c.unterdecktBei1Ausfaellen > (b.unterdeckteDienste || 0)) zustaende.push("geringe Reserve");
  if (w.nachtserie > KONTI_RICHTWERTE.nachtserie || w.dienstserie > KONTI_RICHTWERTE.serie || a.ruhezeitVerletzungen) zustaende.push("hohe Wechselbelastung");

  return { ok: true, stichtag, zyklusTage: folge.length, betrachteteTage: tage, zustaende,
    ebenen: { legalitaet: a, machbarkeit: b, robustheit: c, wechselbelastung: w, branchenmodule: p.verdeckt ? null : p.branchenmodule },
    bewertung: texte(a, b, c, w), hinweis: HINWEIS_SCHICHTMODELL };
}

/** Tarif des laufenden Monats über den Tarifverlauf; Unbekanntes heißt nein. @param {any} m @param {string} tag */
export function f8ImTarif(m, tag) {
  try { return tarifImMonat(m, String(tag).slice(0, 7)) === F8_TARIF; } catch { return false; }
}

/**
 * Serverseitige Entscheidung und Rechnung für eine Sitzung: nur Leitung, nie Demo oder Sicherungszugang, nur im Tarif.
 * Noch an keinem Weg eingehängt. @param {{ m: any, sitzung: any, jetzt: Date }} o m = eigener Betrieb der Sitzung
 */
export function schichtmodellAnalyseFuer({ m, sitzung, jetzt }) {
  if (!sitzung || sitzung.demo === true || sitzung.nurSicherung === true || !F8_ROLLEN.includes(sitzung.rolle))
    return { ok: false, grund: "keine-berechtigung" };
  const stichtag = betriebstag(jetzt);
  if (!m || !f8ImTarif(m, stichtag)) return { ok: false, grund: "tarif" };
  return schichtmodellAnalyse(betriebSicht(m, sitzung), { stichtag });
}
