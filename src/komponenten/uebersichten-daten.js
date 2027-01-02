/* ==========================================================================
   ÜBERSICHTEN NACH DER DESIGNREFERENZ — die Zahlen (W8, design/referenz/ansichten 11, 12, 29, 30, 31, 33)

   Reine Rechnung über die bestehende Fachlogik, keine eigene Regel: pruefen/befundeFuer (Befunde), ausgleichPruefen
   (§ 3 ArbZG), besetzung (Mindestbesetzung), wochenStundenGeplant, ppugvZeilen (PpUGV), bereitschaftsplan,
   selbstplanLage, pruefeWoche (Lenkzeiten), belastbarkeit. Fehlt die Grundlage, steht null
   („nicht bewertbar“, „nicht erfasst“) — nie 0 und nie „eingehalten“.
   Oberfläche: src/komponenten/uebersichten.jsx. Test: pruefungen/w8-uebersichten.test.js.
   ========================================================================== */
import { addDays, dow, montag, isoKw, pad, dim_, DURCHSCHNITT_TAG, AUSGLEICH_WOCHEN } from "../regelwerk.js";
import { aktive, aktiveImZeitraum, aktiveImAusgleich, personTag, besetzung, wochenStundenGeplant, ausgleichPruefen, istStunden, besetztText } from "../lib/fachlogik.js";
import { istVerfuegbar, zeitraumJahr } from "../istdaten.js";
import { selbstplanLage } from "../lib/selbstplanung.js";
import { einsatzortAnzeige } from "../stempelvorgang.js";

export { isoKw };

/** Kürzel aus Vor- und Nachname. */
export const kuerzelVon = (p) => (`${((p && p.vorname) || "").slice(0, 1)}${((p && p.nachname) || "").slice(0, 1)}`.toUpperCase() || "?");

const tageVon = (von, bis) => { const l = []; for (let d = von; d <= bis; d = addDays(d, 1)) l.push(d); return l; };
const woche = (mo) => Array.from({ length: 7 }, (_, i) => addDays(mo, i));

/* ------------------------------ 29 Prüfung ------------------------------ */
/**
 * Gesamtbild des Zeitraums: Dienste im Plan und wie viele davon ohne personenbezogenen Befund sind.
 * Befunde ohne Person (Besetzung, Qualifikation einer Schicht) zählen als Verstoß/Hinweis, nicht gegen einen Dienst.
 */
export function pruefGesamtbild(m, befunde, von, bis) {
  const mitBefund = new Set((befunde || []).filter((b) => b.personId).map((b) => `${b.personId}|${b.datum}`));
  let dienste = 0, betroffen = 0;
  for (const d of tageVon(von, bis))
    for (const p of aktive(m, d)) {
      if (!personTag(m, p, d).dienstId) continue;
      dienste++;
      if (mitBefund.has(`${p.id}|${d}`)) betroffen++;
    }
  const verstoesse = (befunde || []).filter((b) => b.schwere === "danger").length;
  return { dienste, ohneBefund: dienste - betroffen, quote: dienste ? Math.floor(((dienste - betroffen) / dienste) * 100) : null,
    verstoesse, hinweise: (befunde || []).length - verstoesse };
}

/** § 3 ArbZG im Team: Durchschnitt je Werktag über den Ausgleichszeitraum. Ohne Ist-Daten null (nicht bewertbar). */
export function ausgleichTeam(m, bis) {
  if (m.sichtIstDaten && m.sichtIstDaten.umfang === "keine") return null;
  const werte = [];
  for (const p of aktiveImAusgleich(m, bis)) {   // auch wer im Zeitraum ausgetreten ist (Folgeauftrag zu Befund 3/4)
    const e = ausgleichPruefen(m, p, bis);
    if (!e.nichtVerfuegbar && Number.isFinite(e.durchschnitt)) werte.push(e.durchschnitt);
  }
  if (!werte.length) return null;
  const hoechst = Math.max(...werte);
  return { anzahl: werte.length, mittel: werte.reduce((a, b) => a + b, 0) / werte.length, hoechst, niedrigst: Math.min(...werte),
    grenze: DURCHSCHNITT_TAG, spielraum: DURCHSCHNITT_TAG - hoechst,
    wochen: (m.einstellungen || {}).ausgleichWochen || AUSGLEICH_WOCHEN };
}

/** Mindestbesetzung je Dienst (ohne Rufbereitschaft und Posten) und Tag einer Woche. */
export function besetzungRaster(m, mo) {
  const tage = woche(montag(mo));
  const dienste = (m.dienstarten || []).filter((d) => !d.posten && d.form !== "ruf");
  const zeilen = dienste.map((da) => ({ da, zellen: tage.map((d) => {
    const b = besetzung(m, d)[da.id] || { soll: 0, anzahl: 0 };
    /* W79 F7: ohne festgelegten Bedarf „offen“ (grau) — nie „frei“ oder „ok“; die Zeile bleibt sichtbar. */
    if (b.bedarfOffen) return { datum: d, soll: null, anzahl: b.anzahl, urteil: "offen" };
    return { datum: d, soll: b.soll, anzahl: b.anzahl, urteil: b.soll === 0 ? "frei" : b.anzahl >= b.soll ? "ok" : "fehlt" };
  }) })).filter((z) => z.zellen.some((c) => c.soll > 0 || c.urteil === "offen"));
  return { kw: isoKw(tage[0]), tage, zeilen };
}

/** Ø geplante Wochenstunden je Person über die Wochen des Zeitraums; die höchsten zuerst. */
export function belastungJePerson(m, von, bis, anzahl = 7) {
  const montage = [];
  for (let d = montag(von); d <= bis; d = addDays(d, 7)) montage.push(d);
  /* Wer im Zeitraum irgendwann beschäftigt war (Austritt mitten im Zeitraum zählt; W1-Livelauf 2026-12-03). */
  const leute = aktiveImZeitraum(m, von, bis).filter((p) => p.sichtbereich !== "fremd" && p.imSchichtdienst !== false);
  return leute.map((p) => ({ person: p, kuerzel: kuerzelVon(p),
    schnitt: montage.reduce((a, mo) => a + wochenStundenGeplant(m, p, mo), 0) / montage.length }))
    .filter((x) => x.schnitt > 0)
    .sort((a, b) => b.schnitt - a.schnitt || String(a.person.nachname).localeCompare(String(b.person.nachname)))
    .slice(0, anzahl);
}

/* ---------------------------- 30 Untergrenzen --------------------------- */
const bewertet = (z) => z.urteil === "gruen" || z.urteil === "rot";

/** Je Schicht der schlechteste Wert „Patienten je angerechnete Pflegekraft“ im Zeitraum. */
export function untergrenzenSchichten(zeilen) {
  return ["tag", "nacht"].map((schicht) => {
    const b = (zeilen || []).filter((z) => z.schicht === schicht && bewertet(z));
    if (!b.length) return { schicht, ratio: null, datum: null, urteil: "grau", erlaubt: null };
    let ratio = -1, datum = null;
    for (const z of b) {
      const r = z.angerechnet > 0 ? z.patienten / z.angerechnet : Infinity;
      if (r > ratio) { ratio = r; datum = z.datum; }
    }
    return { schicht, ratio, datum, urteil: b.some((z) => z.urteil === "rot") ? "rot" : "gruen",
      erlaubt: (b[0].grenze || {}).patientenJeKraft ?? null };
  });
}

/** Urteil je Tag und Schicht einer Woche; ohne Zeile grau. */
export function untergrenzenWoche(zeilen, mo) {
  const tage = woche(montag(mo));
  const von = (d, s) => ((zeilen || []).find((z) => z.datum === d && z.schicht === s) || {}).urteil || "grau";
  return { kw: isoKw(tage[0]), tage: tage.map((d) => ({ datum: d, tag: von(d, "tag"), nacht: von(d, "nacht") })) };
}

/* ---------------------------- 11 Bereitschaft --------------------------- */
/** Woche ab Montag, offene Tage im Planfenster und die Anrechnung (Faktor der Dienstart, sonst null). */
export function bereitschaftUebersicht(m, plan, ab) {
  const tage = (plan && plan.tage) || [];
  const mo = montag(ab);
  const wo = tage.filter((t) => t.datum >= mo && t.datum < addDays(mo, 7));
  const rb = ((plan && plan.dienstarten) || []).find((d) => Number.isFinite(d.faktor));
  return { woche: wo, besetztWoche: wo.filter((t) => t.besetzt).length, offen: tage.filter((t) => !t.besetzt).length,
    ersterOffen: (tage.find((t) => !t.besetzt) || {}).datum || null, tageGesamt: tage.length,
    anrechnung: rb ? Math.round(rb.faktor * 100) : null };
}

/* ---------------------------- 12 Selbstplanung -------------------------- */
/** Offene Wochenenddienste der Runde (Sa/So mit Bedarf, nicht gedeckt) und wer sich wie oft eingetragen hat. */
export function selbstplanUebersicht(m, runde, max = 6) {
  const offen = [];
  for (const t of selbstplanLage(m, runde))
    if ([5, 6].includes(dow(t.datum)))
      for (const x of t.dienste) if (x.soll > 0 && !x.gedeckt) offen.push({ datum: t.datum, dienst: x.dienst, drin: x.drin, soll: x.soll });
  const zahl = new Map();
  for (const e of (runde && runde.eintraege) || []) zahl.set(e.personId, (zahl.get(e.personId) || 0) + 1);
  const rangliste = [...zahl.entries()].map(([id, anzahl]) => ({ person: (m.personen || []).find((p) => p.id === id), anzahl }))
    .filter((x) => x.person)
    .sort((a, b) => b.anzahl - a.anzahl || String(a.person.nachname).localeCompare(String(b.person.nachname)));
  return { wochenende: offen.slice(0, max), wochenendeOffen: offen.length, rangliste };
}

/* ------------------------------- Diagramme ------------------------------ */
/** Lenkzeit je Tag in Stunden (pruefeWoche); nicht erfasst = null. */
export const lenkzeitTage = (lage, tage) => tage.map((d, i) => {
  const r = ((lage && lage.tage) || [])[i] || {};
  const erfasst = r.urteil && r.urteil !== "grau" && Number.isFinite(r.lenkzeit);
  return { datum: d, stunden: erfasst ? r.lenkzeit / 60 : null, urteil: r.urteil || "grau", verlaengert: !!r.verlaengerung };
});

/** Ausfälle, die jede Woche verkraftet: der schwächste Dienst der Woche (belastbarkeit). */
export const reserveJeWoche = (bl) => (bl || []).map((w) => ({ kw: isoKw(w.von), von: w.von,
  min: w.schwaechste ? w.schwaechste.min : null, stufe: w.stufe, dienst: w.schwaechste ? w.schwaechste.da : null }));

/* ------------------------------ 01 Ablauf ------------------------------- */
/** Stand des Ablaufs: Stationen mit ok (fertig) → Zustand je Schritt; „jetzt“ ist die erste offene Station. */
export function ablaufStand(stationen) {
  const jetzt = stationen.findIndex((s) => !s.ok);
  return { erledigt: stationen.filter((s) => s.ok).length, gesamt: stationen.length, jetzt,
    schritte: stationen.map((s, i) => ({ ...s, nr: i + 1, zustand: s.ok ? "erledigt" : i === jetzt ? "jetzt" : "danach" })) };
}

/* -------------------------- 06 Lagebild (Ring) -------------------------- */
/** Anteil der Besetzung eines Dienstes (besetzung): ohne festen Bedarf ist der Ring voll, sobald jemand da ist. */
export const besetzungAnteil = (b) => (!b ? 0 : b.bedarfOffen || !(b.soll > 0) ? (b.anzahl > 0 ? 1 : 0)
  : Math.max(0, Math.min(1, b.anzahl / b.soll)));

/* -------------------------- 10 Jahresansicht ---------------------------- */
/** Zwölf Monate einer Person: Stunden (istStunden, ohne Ist-Daten null), Monat mit Urlaub, Monat noch geplant. */
export function jahresSaeulen(m, p, jahr, ymHeute) {
  const ohneIst = !istVerfuegbar(m, p, zeitraumJahr(jahr));
  return Array.from({ length: 12 }, (_, i) => {
    const ym = `${jahr}-${pad(i + 1)}`;
    const g = ohneIst ? null : istStunden(m, p, ym).gesamt;
    let urlaub = false;
    for (let t = 1; t <= dim_(jahr, i) && !urlaub; t++) {
      const x = personTag(m, p, `${ym}-${pad(t)}`);
      urlaub = !!(x.abwesenheit && x.abwesenheit.art === "urlaub");
    }
    return { mo: i, ym, stunden: g === null || g === undefined ? null : g, urlaub, geplant: ym > ymHeute };
  });
}

/* ------------------------------ 02 Handbuch ----------------------------- */
/** Stand je Kapitel (handbuchKapitel): Nummer, erledigte Abschnitte (Haken der Person), fertig = alle erledigt. */
export const handbuchStand = (kapitel, gelesen) => (kapitel || []).map((k, i) => {
  const erledigt = k.abschnitte.filter((a) => (gelesen || []).includes(`${k.id}:${a.titel}`)).length;
  return { ...k, nr: i + 1, erledigt, gesamt: k.abschnitte.length, fertig: erledigt === k.abschnitte.length };
});

/* ------------------------- 07 Zeitachse (Woche) ------------------------- */
/** Beschriftung eines Bandes: volle Besetzung „n Pers.“, Lücke „offen“ bzw. „n/soll offen“, ohne festen Bedarf besetztText. */
export const bandText = (s) => (s.bedarfOffen ? besetztText(s) : !s.soll && !s.anzahl ? "kein Bedarf" : s.anzahl >= s.soll ? `${s.anzahl} Pers.`
  : s.anzahl === 0 ? "offen" : `${s.anzahl}/${s.soll} offen`);

const bandTon = (s) => (s.status === "danger" ? "rot" : s.status === "warn" ? "warn" : "");

/** Zeilen der Woche: spuren [{d, b: tagesband}] und das Band des Vortags (für Nachtdienste über Mitternacht).
 *  Je Tag Teile innerhalb 0–1440 Minuten mit Lage (überlappende Dienste untereinander). */
/** E-5, Tag senkrecht: der Tag mit den Nachtdiensten des Vortags oben (0 Uhr bis Ende, `fortsetzung`), nach Beginn sortiert. */
export function tagMitVortag(b, vortag) {
  const weiter = (vortag || []).filter((s) => s.ueberNacht && s.bis - 1440 > 0).map((s) => ({ ...s, von: 0, bis: s.bis - 1440, fortsetzung: true }));
  return weiter.length ? [...weiter, ...b].sort((a, c) => a.von - c.von) : b;
}
/** Suchfilter der Zeitachse: Dienstart (Name, Kürzel) oder eine eingeteilte Person; leer = alles. */
export const bandPasst = (y, suche) => !suche || y.da.name.toLowerCase().includes(suche) || y.da.kurz.toLowerCase().includes(suche)
  || y.personen.some((p) => `${p.vorname} ${p.nachname}`.toLowerCase().includes(suche));
/** Rote Jetzt-Linie: Minuten seit Mitternacht in der Betriebszeitzone Europe/Berlin, nicht in der Zeitzone des Geräts (W9). */
export function jetztMinBerlin(d = new Date()) {
  const t = Object.fromEntries(new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return Number(t.hour) * 60 + Number(t.minute);
}
export function wochenBand(spuren, vorher) {
  return spuren.map(({ d, b }, i) => {
    const vortag = i === 0 ? (vorher || []) : spuren[i - 1].b;
    const roh = [
      ...vortag.filter((s) => s.ueberNacht).map((s) => ({ s, von: 0, bis: s.bis - 1440, fortsetzung: true })),
      ...b.filter((s) => !s.ohneUhrzeit).map((s) => ({ s, von: s.von, bis: Math.min(1440, s.bis), fortsetzung: false })),
    ].filter((t) => t.bis > t.von).sort((a, c) => a.von - c.von);
    const lagen = [];
    const teile = roh.map((t) => {
      let l = 0;
      while ((lagen[l] || []).some((o) => t.von < o.bis && o.von < t.bis)) l++;
      (lagen[l] = lagen[l] || []).push(t);
      return { key: `${t.s.da.id}${t.fortsetzung ? "-v" : ""}`, da: t.s.da, von: t.von, bis: t.bis, lage: l,
        fortsetzung: t.fortsetzung, text: t.fortsetzung ? "" : bandText(t.s),
        ton: bandTon(t.s), status: t.s.status };
    });
    /* Ohne Uhrzeit kein Platz auf der Stundenachse: eigene Reihe unter den Bändern. */
    const ohne = b.filter((s) => s.ohneUhrzeit).map((s) => ({ key: s.da.id, da: s.da, text: bandText(s), ton: bandTon(s), status: s.status }));
    return ohne.length ? { datum: d, teile, lagen: lagen.length, ohne } : { datum: d, teile, lagen: Math.max(1, lagen.length) };
  });
}

/* ------------------------- 44 Telefon Mein Plan ------------------------- */
/** Eine Kalenderwoche einer Person ab Montag: Dienst, Abwesenheit oder frei je Tag (personTag). */
export function planWoche(m, p, ab) {
  const tage = Array.from({ length: 7 }, (_, i) => {
    const datum = addDays(ab, i);
    const t = personTag(m, p, datum);
    return { datum, dienstId: t.dienstId || null, abwesenheit: t.abwesenheit || null, t };
  });
  return { ab, kw: isoKw(ab), tage, personId: p?.id };
}

/** Wie auf der Heute-Karte: Ein Tagesort ersetzt die Vorgabe der Dienstart. */
export function telefonDienstort(m, personId, datum, da) {
  if (!da) return "";
  if (personId == null) return da.ort || "";
  // Ältere Offline-Antworten enthalten statt des verborgenen Katalogs [].
  const teilansicht = ["eigene", "personen"].includes(m.sichtIstDaten?.umfang);
  const daten = teilansicht && Array.isArray(m.einsatzorte) && !m.einsatzorte.length
    ? { ...m, einsatzorte: undefined } : m;
  const ort = einsatzortAnzeige(daten, { id: personId }, datum, da);
  if (ort.ungueltig) return "Einsatzort nicht nutzbar";
  return ort.art === "standort" && ort.quelle === "dienstart" ? da.ort || "" : ort.label;
}
/** Montag der Woche von datum, um k Wochen verschoben. */
export const wocheAb = (datum, k = 0) => addDays(montag(datum), 7 * k);

/* ------------------------------ 04 Übergabe ----------------------------- */
/** Die Schicht, an die übergeben wird: nächste Dienstart nach Beginn (ohne Posten und Ruf), nach der letzten die erste. */
export function folgeDienst(m, dienstId) {
  const reihe = (Array.isArray(m && m.dienstarten) ? m.dienstarten : [])
    .filter((d) => d && !d.posten && d.form !== "ruf")
    .slice()
    .sort((a, b) => String(a.start || "").localeCompare(String(b.start || "")));
  const i = reihe.findIndex((d) => d.id === dienstId);
  return i < 0 || reihe.length < 2 ? null : reihe[(i + 1) % reihe.length];
}

/* ---------------------------- 33 Belastbarkeit -------------------------- */
/** Eine Durchrechnung aus ausfallSzenario als Karte: Anteil, Großzahl mit Vorzeichen, Satz mit Betroffenen. */
export function welleText(s) {
  const n = Math.abs(s.neu);
  const gross = s.neu === 0 ? "0" : `${s.neu < 0 ? "−" : "+"}${n}`;
  const wer = s.betroffen === 1 ? "betroffen wäre 1 Person" : `betroffen wären ${s.betroffen} Personen`;
  const text = s.neu < 0
    ? `${n === 1 ? "Regelverstoß" : "Regelverstöße"} gegenüber heute (${n} weniger), ${wer}.`
    : s.neu === 0
      ? `keine Veränderung bei Regelverstößen gegenüber heute, ${wer}.`
      : `${n === 1 ? "zusätzlicher Regelverstoß" : "zusätzliche Regelverstöße"} gegenüber heute, ${wer}.`;
  return { titel: `${Math.round(s.anteil * 100)} % fallen aus`, gross, text };
}
/** Erste Woche ohne Reserve aus belastbarkeit: Titel, schwächster Dienst, Tag zum Öffnen. Sonst null. */
export function reserveBand(bl) {
  const w = bl.find((x) => x.stufe === "ohne Reserve");
  if (!w) return null;
  const d = w.schwaechste;
  const kw = w.von ? isoKw(w.von) : w.kw;
  return { titel: `KW ${kw} hat keine Reserve.`,
    text: d ? `Ein einziger Ausfall im Dienst „${d.da.name}“ reißt die Mindestbesetzung.`
      : "Ein einziger Ausfall reißt die Mindestbesetzung.",
    tag: (d && d.minTag) || w.von };
}
