/* ==========================================================================
   SCHREIBWEGE DER SECHS BRANCHENMODULE (WP-19.2 ff., Rechte)

   Wachbuch, Bereitschaftsdienst, Funktionsdienst, Rotation, Pflegequalifikation
   (der Objektbericht hat kein Betriebsfeld) hängen sich hier in MODUL_SCHREIBWEGE
   (modulschreibwege.mjs) ein — nach dem Nur-Lesen der ausgeschalteten Module
   (G3) und nach den Prüfungen des Voll-Schreibwegs (rechte.mjs).

   Wer schreiben darf, ist hier festgelegt. Wo die Entscheidungen es nicht sagen,
   gilt der strengste Stand (vorläufig, Betreiberentscheidung nötig; siehe
   docs/acc45/wp19-offene-fragen-agent.md, Abschnitt „Rechte“):

     - Voll-Schreibweg (Planung, Leitung, Kundenrolle) für Personenfelder des Plans
       (bereitschaft, funktionsPlan). Schichtverantwortung, Beschäftigte und
       Betriebsrat schreiben diese Module nie.
     - Nur die Organisationsleitung (org.edit: Leitung, Kundenrolle) für alles, was
       Regeln, Tarif oder Zugehörigkeit berührt: Bereitschaftsstufen,
       Funktionsbereiche, Pflegeniveaus und Rotationen (Versetzung ist
       mitbestimmungsrelevant, X2/B2).
     - Wachbuch: nur anhängen (W2 a); eintragen darf nur, wer an dem Tag auf einem
       Posten des Objekts eingeteilt ist (Postenplan). Beschäftigte schreiben hier
       nicht; ihr Weg ist der eigene Endpunkt POST /api/wachbuch (WB-1,
       server/lib/modul-wachbuchweg.mjs, nutzt darfEintragen von hier).

   Rein: keine Ablage. Uhren: der Zeitpunkt der Erfassung im Wachbuch und der Prüftag des
   Bereitschaftsdienstes (betriebstag der Serveruhr, M-BD2/N-BD3; das Modul selbst liest keine Uhr).
   ========================================================================== */
import { wachbuchZusammen } from "./modul-wachbuch.mjs";
import { bereitschaftZusammen } from "./modul-bereitschaftsdienst.mjs";
import { funktionsZusammen } from "./modul-funktionsdienst.mjs";
import { rotationZusammen } from "./modul-rotation.mjs";
import { pflegeZusammen, pflegeQualAenderung } from "./modul-pflegequal.mjs";
import { tourenplanZusammen } from "./modul-tourenplan.mjs";
import { lagerwellenZusammen } from "./modul-lagerwellen.mjs";
import { revierkontrolleZusammen } from "./modul-revierkontrolle.mjs";
import { wechselschichtZusammen } from "./modul-wechselschicht.mjs";
import { BRANCHENMODULE, modulAktiv, gleich } from "./branchenmodule.mjs";
import { postenIdsVon } from "./modul-posten.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { aktivePerson } from "./personengueltig.mjs";
import { MODUL_WIRKT_NICHT_CODE } from "./regelwerk.mjs";

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
/* AU-3 (Review #491): `gleich` ist unabhängig von der Schlüsselreihenfolge — ein unverändert, nur umsortiert gesendetes
   Feld gilt nicht als geändert (sonst Abweisung des ganzen Speicherns, etwa bei Modul „geplant“). */
const geaendert = (altM, neuM, f) => !gleich(istObjekt(altM) ? altM[f] : undefined, istObjekt(neuM) ? neuM[f] : undefined);
const leer = (w) => w === undefined || w === null || (Array.isArray(w) ? !w.length : istObjekt(w) ? !Object.keys(w).length : false);

const VOLL = "voll";
const planung = (ktx) => !!ktx && ktx.umfang === VOLL;
const leitung = (ktx) => planung(ktx) && ktx.darfOrgEdit === true;

const NUR_PLANUNG = "Änderungen an {f} nur durch Planung und Leitung (Voll-Schreibweg).";
const NUR_LEITUNG = "Änderungen an {f} nur durch die Organisationsleitung (org.edit).";
const text = (t, f) => t.replace("{f}", f);

/**
 * Ein Schreibweg mit Rechteprüfung: `rechte` ordnet je Feld die Berechtigung zu
 * („planung" | „leitung"); die Modulprüfung läuft nur, wenn etwas geändert ist.
 * @param {string} modul @param {Record<string, "planung" | "leitung">} rechte
 * @param {(altM: any, neuM: any, ktx: any) => ({ grund?: string, mandant?: any })} pruefen
 */
function weg(modul, rechte, pruefen) {
  return Object.freeze({
    modul, felder: Object.freeze(Object.keys(rechte)),
    zusammen(altM, neuM, ktx) {
      if (!istObjekt(neuM)) return { mandant: neuM };
      const feld = Object.keys(rechte).filter((f) => geaendert(altM, neuM, f));
      if (!feld.length) return { mandant: neuM };
      /* Eine Änderung braucht ein wirkendes Modul (gebucht, eingeschaltet, nicht „geplant“, Mitbestimmung bestätigt). Einzige Ausnahme:
         die vom Ausnahmeweg geprüfte Löschung/Berichtigung (Art. 16/17), die der Leitung auch nach dem Abschalten bleibt. */
      const ausnahme = ausnahmeWeg(ktx, modul);
      const loesch = loeschung(ktx, modul);
      if (!ausnahme && !modulAktiv({ ...neuM, pakete: istObjekt(altM) ? altM.pakete : undefined }, modul, ktx.liste || BRANCHENMODULE))
        return { grund: `Branchenmodul ${modul} wirkt in diesem Betrieb nicht (nicht gebucht, aus, in Vorbereitung oder ohne Mitbestimmungsbestätigung) — seine Daten sind nicht änderbar.`, code: MODUL_WIRKT_NICHT_CODE };
      for (const f of feld) {
        if (rechte[f] === "leitung" ? !leitung(ktx) : !planung(ktx))
          return { grund: text(rechte[f] === "leitung" ? NUR_LEITUNG : NUR_PLANUNG, f) };
      }
      const r = pruefen(altM, neuM, { ...ktx, geloescht: loesch ? (loesch.eintraege[feld[0]] || []) : [] });
      return r && r.grund ? { grund: r.grund } : { mandant: r && r.mandant !== undefined ? r.mandant : neuM };
    },
  });
}

/** Die Löschung des Ausnahmewegs für dieses Modul (schon von moduldatenZusammen geprüft) oder null. */
function loeschung(ktx, modul) {
  const a = ktx && ktx.ausnahme;
  return istObjekt(a) && a.modul === modul && a.art === "loeschung" && istObjekt(a.eintraege) ? a : null;
}

/** Die Löschung oder Berichtigung des Ausnahmewegs (Art. 16/17, analog modul-altwege.mjs) oder null. */
function ausnahmeWeg(ktx, modul) {
  const a = ktx && ktx.ausnahme;
  return istObjekt(a) && a.modul === modul && (a.art === "loeschung" || a.art === "berichtigung") ? a : null;
}

/** Wer an dem Tag auf einem Posten des Objekts eingeteilt ist (Postenplan „Person|Tag“ → Posten-Kennung).
    Maßgeblich ist der GESPEICHERTE Stand: Wer Posten und Eintrag im selben Speichern setzt, trägt nichts ein. */
export function darfEintragen(altM) {
  const plan = istObjekt(altM && altM.postenPlan) ? altM.postenPlan : {};
  const objekte = Array.isArray(altM && altM.objekte) ? altM.objekte : [];
  return (objektId, datum, person) => {
    /* Postenwechsel (WP-19.1, W10): einer der Abschnitte des Tages auf einem Posten des Objekts genügt; unlesbar → keiner. */
    const posten = postenIdsVon(plan[`${person}|${datum}`]);
    const o = objekte.find((x) => istObjekt(x) && x.id === objektId);
    return posten.length > 0 && !!o && Array.isArray(o.posten) && o.posten.some((p) => istObjekt(p) && posten.includes(p.id));
  };
}

const wachbuchWeg = weg("wachbuch", { wachbuch: "planung" }, (altM, neuM, ktx) => {
  const person = ktx.sitzung && ktx.sitzung.person;
  if (person === undefined || person === null || person === "") return { grund: "Wachbuch: ohne angemeldete Person kein Eintrag." };
  /* Ein gespeicherter Eintrag wird nie entfernt: Fehlt das Feld in der Übermittlung, gilt es als leer (→ Abweisung). */
  const vorlage = neuM.wachbuch === undefined && !leer(altM && altM.wachbuch) ? { ...neuM, wachbuch: {} } : neuM;
  const heute = betriebstag();
  const r = wachbuchZusammen(altM, vorlage, { person: String(person), jetzt: new Date().toISOString(), darfEintragen: darfEintragen(altM),
    geloescht: ktx.geloescht, einheiten: Array.isArray(vorlage.einheiten) ? vorlage.einheiten : [],
    heute, rolle: ktx.sitzung && ktx.sitzung.rolle,
    demo: !!(ktx.sitzung && ktx.sitzung.demo), personAktiv: !!aktivePerson(altM, person, heute) });
  return r.grund ? { grund: r.grund } : { mandant: r.mandant === vorlage ? neuM : r.mandant };
});

/* Der Prüftag kommt von der Serveruhr (nie aus der Übermittlung); Monatsabschluss und Stufenbindung aus dem gespeicherten Stand.
   Auch der Ausnahmeweg (Art. 17) entfernt in einem abgeschlossenen Monat nichts: erst wiederöffnen (wie die Ist-Daten, WP-16). */
const bereitschaftWeg = weg("bereitschaftsdienst", { bereitschaftStufen: "leitung", bereitschaft: "planung" },
  (altM, neuM) => bereitschaftZusammen(neuM, altM, { heute: betriebstag() }));

const funktionsWeg = weg("funktionsdienst", { funktionsbereiche: "leitung", funktionsPlan: "planung" },
  /* Waisenschutz (M-UI-4) außer bei der geprüften LÖSCHUNG des Ausnahmewegs dieses Moduls (Art. 17; Sachfeld und Einteilung je eigens,
     wie bisher). Eine Berichtigung (Art. 16) entfernt keinen Bereich und bleibt unter dem Waisenschutz (Review #723 C). */
  (altM, neuM, ktx) => funktionsZusammen(neuM, altM, { waisen: !loeschung(ktx, "funktionsdienst") }));

const rotationWeg = weg("rotation", { rotationen: "leitung" }, (_altM, neuM) => rotationZusammen(neuM));

const pflegeNiveauWeg = weg("pflegequal", { pflegeNiveaus: "leitung" }, (altM, neuM) => pflegeZusammen(neuM, altM));

/* Auflage A1 (Delta-Review M-PQ1, 2026-11-22): Ändern sich die Qualifikationen des Betriebs, prüft pflegeQualAenderung
   die gespeicherten Niveaus — auch ohne Änderung an den Niveaus und auch bei Modul „geplant“ oder aus (die Niveaus
   bleiben gespeichert und würden sonst nach dem Einschalten falsch zählen). Wer `qualifikationen` schreiben darf, regelt
   rechte.mjs; hier keine weitere Rechte- oder Modulbedingung. Danach der Schreibweg der Niveaus wie bisher.
   Folgereview 2026-11-22: Änderungen ohne Wechsel der Einordnung (Betreuung → Betreuung) gehen durch (A-2); die
   Typprüfung `fachkraft` (H-1) gilt für neue oder geänderte Qualifikationen jedes Betriebs. */
const pflegeWeg = Object.freeze({
  modul: pflegeNiveauWeg.modul, felder: pflegeNiveauWeg.felder,
  zusammen(altM, neuM, ktx) {
    if (istObjekt(neuM) && geaendert(altM, neuM, "qualifikationen")) {
      const r = pflegeQualAenderung(neuM, altM);
      if (r.grund) return { grund: r.grund };
    }
    return pflegeNiveauWeg.zusammen(altM, neuM, ktx);
  },
});

const tourenplanWeg = weg("tourenplan", { touren: "leitung", tourenPlan: "planung" }, (altM, neuM, ktx) => {
  /* `weg` hat modulAktiv (inkl. in derselben Übermittlung servergeprüfter Schalter aus branchenmoduleZusammen) bereits geprüft. */
  const r = tourenplanZusammen(altM, neuM, {
    rolle: ktx.sitzung && ktx.sitzung.rolle,
    demo: !!(ktx.sitzung && ktx.sitzung.demo),
    darf: (recht) => (recht === "org.edit" ? leitung(ktx) : planung(ktx)),
  }, { waisen: !loeschung(ktx, "tourenplan") });
  if (!r.ok) return { grund: r.grund };
  const mandant = { ...neuM };
  if (r.touren !== undefined) mandant.touren = r.touren;
  if (r.tourenPlan !== undefined) mandant.tourenPlan = r.tourenPlan;
  return { mandant };
});

const lagerwellenWeg = weg("lagerwellen", { lagerbereiche: "leitung", wellenPlan: "planung" }, (altM, neuM, ktx) =>
  lagerwellenZusammen(altM, neuM, { orgEdit: leitung(ktx), planEdit: planung(ktx) },
    { waisen: !loeschung(ktx, "lagerwellen"), heute: betriebstag() }));

const revierkontrolleWeg = weg("revierkontrolle", { reviere: "leitung", revierPlan: "planung" }, (altM, neuM, ktx) =>
  revierkontrolleZusammen(altM, neuM, {
    rolle: ktx.sitzung && ktx.sitzung.rolle,
    darfOrgEdit: leitung(ktx),
    umfang: ktx.umfang,
    demo: !!(ktx.sitzung && ktx.sitzung.demo),
  }, { waisen: !loeschung(ktx, "revierkontrolle"), module: ktx.liste || BRANCHENMODULE, ausnahme: ktx.ausnahme, modulGeprueft: true }));

const wechselschichtWeg = weg("wechselschicht", { wechselgruppen: "leitung", wechselPlan: "planung" }, (altM, neuM, ktx) => {
  const r = wechselschichtZusammen(altM, neuM, {
    demo: !!(ktx.sitzung && ktx.sitzung.demo),
    darfOrgEdit: leitung(ktx),
    darfPlanEditAll: planung(ktx),
  }, { waisen: !loeschung(ktx, "wechselschicht") });
  if (r.ok) return { mandant: neuM };
  return { grund: "grund" in r ? r.grund : "Änderung abgelehnt." };
});

/** Die Schreibwege der Module (Objektbericht hat keine Betriebsfelder). */
export const MODULWEGE_WP19 = Object.freeze([
  wachbuchWeg, bereitschaftWeg, funktionsWeg, rotationWeg, pflegeWeg,
  tourenplanWeg, lagerwellenWeg, revierkontrolleWeg, wechselschichtWeg,
]);
