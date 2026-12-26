/* ==========================================================================
   MODUL-ANALYSE (P0-B / G10) — Modul-Übersicht für die Schichtmodell-Analyse

   Liegt bewusst als `server/lib/modul-*.mjs`, damit direkte `modulAktiv`-
   Abfragen innerhalb des Modulkerns bleiben (G10, `pruefungen/modul-kern-nachtrag.test.js`)
   und `server/lib/branchenbefunde.mjs` (inkl. Test-Mocks) unberührt bleibt.
   Rein: keine Ablage, kein Netz, die Eingabe bleibt unverändert.
   ========================================================================== */
import { modulAktiv, modulParameter } from "./branchenmodule.mjs";
import { pruefeRegel } from "./regelbaukasten.mjs";
import { bereitschaftIndex, bereitschaftWochenBefunde } from "./modul-bereitschaftsdienst.mjs";
import { geteiltSpanneBefund } from "./modul-geteilterdienst.mjs";
import { rotationUeberschneidungen } from "./modul-rotation.mjs";
import { anlagenBedarf, istAnlage } from "./modul-anlagen.mjs";
import { kontrollgangLuecken } from "./modul-wachbuch.mjs";

const liste = (w) => (Array.isArray(w) ? w : []);

/** Modul-Übersicht für P0-B (alle 12 Branchenmodule, ohne Personenbezug unter kleingruppeK). */
export function branchenmodulAnalyse(m, stichtag, tage, allSlots, personen, { regulaerTagMinutenFuerPerson, addDays }) {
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
    for (const p of personen) {
      const pid = String(p.p.id);
      if (!bIdx.nachPerson.has(pid)) continue;
      const regulaerTagMinuten = (_pid, tag) => regulaerTagMinutenFuerPerson(p, tag);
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
  const wachbuchIntervall = aktiv("wachbuch") ? modulParameter(m, "wachbuch").kontrollIntervallMinuten : 0;
  const wachbuchLuecken = aktiv("wachbuch") && wachbuchIntervall > 0 && Array.isArray(m.objekte)
    ? m.objekte.reduce((sum, ob) => sum + (ob && ob.id ? kontrollgangLuecken(m.wachbuch, { objektId: ob.id, datum: stichtag, intervallMinuten: wachbuchIntervall }).length : 0), 0)
    : 0;
  const anlagenIds = new Set(liste(m.betriebsmittel).filter((b) => istAnlage(b) && b.id !== undefined && b.id !== null && b.id !== "").map((b) => String(b.id)));
  const maschinenKompetenzen = liste(m.kompetenzen).filter(
    (k) => k && k.art === "geraet" && k.betriebsmittelId !== undefined && k.betriebsmittelId !== null && k.betriebsmittelId !== ""
      && anlagenIds.has(String(k.betriebsmittelId)),
  ).length;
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
    maschinenqual: { aktiv: aktiv("maschinenqual"), kompetenzen: maschinenKompetenzen },
    kontimodelle: { aktiv: aktiv("kontimodelle") },
  };
}
