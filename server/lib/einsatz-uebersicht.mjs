/* ==========================================================================
   EINSATZÜBERSICHT (N08C-EINSAETZE) — alle Einsätze einer Person, die einen Monat berühren, zeitabschnittsbezogen

   Quelle je Tag: die bestätigte Ist-Zeit (`erfassung`), sonst der Stempel mit vollständigen Zeitpunkten (unbestätigt).
   Dazu Vorschläge zur Zusammenführung getrennt gestempelter Einsätze (einsatzVorschlaege), die Ruhezeit ab dem
   tatsächlichen Ende und der Schattenvergleich der Zuschlagsanteile. Liest nur; keine Uhr, kein Schreiben, keine
   Bewertung der Rechtmäßigkeit. Geteilte Dienste werden gezählt ausgelassen, nie halb gerechnet; in die Ruhezeit gehen sie
   mit erstem Beginn und letztem Ende ein, sonst gilt sie dort als unbekannt (nie über den Tag hinweg gerechnet). Ebenso
   „wie geplant“ bestätigte Tage (Planzeiten) und nicht auswertbare Einsätze.
   ========================================================================== */
import { einsatzAuswerten, einsatzAusStempel, einsatzAusErfassung, einsatzAbschlussSperre, einsatzVorschlaege,
  ruheFolge, EINSATZ_HARTGRENZE_TAGE, EINSATZ_FEHLER } from "./einsatz.mjs";
import { schattenMonat } from "./einsatz-schatten.mjs";
import { feiertagFuer } from "./isteinfrieren.mjs";
import { alterAm, addDays, toMin, zweiterAbschnittLage } from "./schutzpruefung.mjs";
import { fenster, arbeitsEnde, uhrversatz } from "./regelwerk.mjs";
import { geplanterDienst } from "./zeiterfassung.mjs";
import { pruefZeitFuer } from "./istdaten.mjs";
import { giltAlsIst, pruefstandVon, PRUEFSTAND } from "./pruefstand.mjs";
import { fKurz } from "./engine/textformat.mjs";
import { abschlussSperre } from "./monatsabschluss.mjs";
import { kalendertagEcht, betriebstag, zeitpunktAusWanduhr } from "./betriebszeit.mjs";

const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const lesbar = (x) => !!einsatzAusStempel({ startAm: x, endeAm: x });

/* Zeiten eines geteilten Tages als Zeitpunkte, das Ende ab arbeitsEnde (letzter Abschnitt); ungültig → null. */
function geteilteSpanne(tag, z) {
  if (!z || !zweiterAbschnittLage(z)) return null;
  const [von] = fenster(tag, z), bis = arbeitsEnde(tag, z);
  const s = zeitpunktAusWanduhr(tag, toMin(z.start));
  return { startAm: new Date(s).toISOString(), endeAm: new Date(s + (bis - von + uhrversatz(von, bis)) * 60000).toISOString() };
}

/* Eintrag eines Tages für die Ruhezeit; fehlt Beginn oder Ende, ist sie auf dieser Seite unbekannt. */
function ruheEintrag(tag, startAm, endeAm, anlass = "am Einsatz vom") {
  const beginn = lesbar(startAm), ende = lesbar(endeAm) && (!beginn || Date.parse(endeAm) > Date.parse(startAm));
  return { startAm: beginn ? startAm : new Date(zeitpunktAusWanduhr(tag, 0)).toISOString(), endeAm: ende ? endeAm : null,
    beginnUnbekannt: !beginn, endeUnbekannt: !ende,
    unbekannt: `Ruhezeit ${anlass} ${fKurz(tag)} unbekannt: Beginn oder Ende ist nicht sicher bestimmbar. Bitte prüfen.` };
}

/** @param {any} m Betrieb @param {any} p Person dieses Betriebs @param {string} ym „JJJJ-MM" */
export function einsatzUebersicht(m, p, ym) {
  const erfassung = objekt(m.erfassung) ? m.erfassung : {};
  const stempel = objekt(m.einstempeln) ? m.einstempeln : {};
  const praefix = `${p.id}|`;
  /* Ein Einsatz aus einem früheren Schichttag kann in den Monat reichen: bis zur Hartgrenze zurück. */
  const ab = addDays(`${ym}-01`, -EINSATZ_HARTGRENZE_TAGE);
  const tage = [...new Set([...Object.keys(erfassung), ...Object.keys(stempel)]
    .filter((k) => k.startsWith(praefix)).map((k) => k.slice(praefix.length)))]
    .filter((t) => kalendertagEcht(t) && t >= ab && t.slice(0, 7) <= ym).sort();

  const einsaetze = [];
  let ausgelassen = 0;
  const nurRuhe = [], offen = new Map();             // nur für die Ruhezeit
  /* Wie bei den übrigen Einsätzen: nur, was den Monat berührt. */
  const merken = (tag, r) => {
    const berührt = r.beginnUnbekannt || r.endeUnbekannt ? tag.slice(0, 7) === ym
      : betriebstag(new Date(r.startAm)).slice(0, 7) <= ym && betriebstag(new Date(Date.parse(r.endeAm) - 1)).slice(0, 7) >= ym;
    if (berührt) nurRuhe.push(r);
  };
  for (const tag of tage) {
    const er = erfassung[praefix + tag], st = stempel[praefix + tag];
    const bestaetigt = giltAlsIst(er);
    const ohneZeit = bestaetigt && !er.start && !er.ende;              // „wie geplant“
    const ausPlan = bestaetigt && (!er.start || !er.ende);             // Planzeit füllt, was fehlt
    const id = bestaetigt && (ausPlan || objekt(er.zweiterAbschnitt)) ? geplanterDienst(m, p, tag) : null;
    const da = id && Array.isArray(m.dienstarten) ? m.dienstarten.find((x) => x && String(x.id) === String(id)) : null;
    const wieGeplantGeteilt = ohneZeit && !!(da && da.zweiterAbschnitt);
    if (wieGeplantGeteilt || (bestaetigt && objekt(er.zweiterAbschnitt)) || (!bestaetigt && objekt(st) && objekt(st.abschnitt2))) {
      if (tag.slice(0, 7) === ym) ausgelassen++;
      /* Im abgeschlossenen Monat wird „wie geplant“ nicht aus dem heutigen Plan nachgerechnet. */
      const spanne = !bestaetigt ? { startAm: st.startAm, endeAm: st.abschnitt2.endeAm }
        : ohneZeit && abschlussSperre(m, tag) ? null : geteilteSpanne(tag, pruefZeitFuer(m, p, tag, da || {}));
      merken(tag, ruheEintrag(tag, spanne && spanne.startAm, spanne && spanne.endeAm, "am geteilten Dienst vom"));
      continue;
    }
    /* Zweites Stempelpaar begonnen und nicht beendet: Das Ende des ersten ist nicht das Dienstende. */
    if (objekt(st) && objekt(st.abschnitt2) && st.abschnitt2.start && !st.abschnitt2.ende
      && er.korrigiert !== true && er.zweiterAbschnitt === undefined) offen.set(tag, ruheEintrag(tag, st.startAm, null));
    /* Eine bestätigte Ist-Zeit ohne Uhrzeiten wird nicht durch den Stempel ersetzt. */
    const ein = bestaetigt ? einsatzAusErfassung(er, tag) : einsatzAusStempel(st);
    if (!ein) {
      /* „Wie geplant“: Planzeiten, im abgeschlossenen Monat unbekannt. Ein Stempel ohne beide Zeitpunkte: unbekannt. */
      let zeit = bestaetigt ? null : st;
      if (ausPlan && !abschlussSperre(m, tag)) {
        const z = pruefZeitFuer(m, p, tag, da || {});
        zeit = da && z ? einsatzAusErfassung({ ...z, bestaetigt: true }, tag) : null;
      }
      if (bestaetigt || (objekt(st) && (st.start || st.startAm || st.ende || st.endeAm)))
        merken(tag, ruheEintrag(tag, zeit && zeit.startAm, zeit && zeit.endeAm));
      continue;
    }
    const alter = alterAm(p.geburtstag || p.geburtsdatum, tag);
    const a = einsatzAuswerten(ein, { jugendlich: alter !== null && alter < 18,
      feiertag: (t) => { const f = feiertagFuer(m, t, p); return f ? String(f) : null; } });
    if ("fehler" in a) {
      if (tag.slice(0, 7) === ym) einsaetze.push({ tag, quelle: bestaetigt ? "erfassung" : "stempel", bestaetigt, fehler: a.fehler });
      merken(tag, ruheEintrag(tag, ein.startAm, a.fehler === EINSATZ_FEHLER.UNPLAUSIBEL ? null : ein.endeAm));
      continue;
    }
    if (!a.monate.includes(ym)) continue;
    const auswertung = { ...a, ok: undefined };
    einsaetze.push({ tag, quelle: bestaetigt ? "erfassung" : "stempel", bestaetigt,
      /* Belegt sind „automatisch“ und „person“; ohne Angabe und am Stempel fehlt das Feld im JSON. */
      pruefstand: bestaetigt && pruefstandVon(er) !== PRUEFSTAND.OHNE_ANGABE ? pruefstandVon(er) : undefined,
      korrigiert: bestaetigt ? er.korrigiert === true : Array.isArray(st.korrekturen) && st.korrekturen.length > 0,
      abgeschlossen: !!einsatzAbschlussSperre(m, a.startAm, a.endeAm), auswertung });
  }

  const gerechnet = einsaetze.filter((e) => e.auswertung).map((e) => {
    const o = offen.get(e.tag);
    return o ? { ...o, startAm: e.auswertung.startAm, beginnUnbekannt: false } : e.auswertung;
  });
  return { person: String(p.id), monat: ym, einsaetze, ausgelassen,
    vorschlaege: einsatzVorschlaege(m, p.id).filter((v) => v.beginnTag.slice(0, 7) === ym || v.endeTag.slice(0, 7) === ym),
    ruhe: ruheFolge([...gerechnet, ...nurRuhe], { einstellung: m.einstellungen && m.einstellungen.ruhezeit, person: p }),
    /* Abgeschlossene Monate rechnen aus ihrem Freeze: kein Schattenvergleich (einsatz-schatten.mjs, Kopf). */
    schatten: abschlussSperre(m, `${ym}-01`) ? null : schattenMonat(m, p, ym) };
}
