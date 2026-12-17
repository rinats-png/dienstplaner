/* ==========================================================================
   UMSETZUNGEN IM BESTEHENDEN PLAN — NUR ALS VORSCHLAG (Betreiberentscheidung, Planer Nr. 2)

   Lage: Im bestehenden Plan (Schichtfolge, eingetragene Dienste) ist ein Dienst an einem Tag überbesetzt, während am selben Tag in
   einem anderen Dienst Personen fehlen (typisch: Nacht über Bedarf, Früh oder Spät unter Bedarf). Der Planvorschlag füllt nur freie
   Personen auf und ändert bestehende Einteilungen nie. Dieses Modul sucht deshalb getrennt nach UMSETZUNGEN: dieselbe Person, derselbe
   Tag, vom überbesetzten in den unterbesetzten Dienst.

   NUR VORSCHLAG. Reine Rechnung: keine Route, kein Schreiben, kein Protokoll. Das Ergebnis ist eine Liste je Änderung mit Begründung und
   Wirkung auf die fehlende Besetzung; die Planung übernimmt einzeln oder verwirft. Die Übernahme ist keine eigene Schreibstrecke: Sie
   geht als gewöhnliche Planänderung der Person an diesem Tag durch den bestehenden Weg (Entwurf im Freigabemodell, Regelprüfung des
   Servers, Änderungsprotokoll, Mitteilung) — wie eine Änderung von Hand.

   Nie vorgeschlagen wird:
   - ein Tag bis einschließlich heute (`opt.heute`; heute selbst nie: der Dienst kann begonnen oder gestempelt sein) — Vergangenes nie;
   - ein abgeschlossener (gesperrter) Monat: Status „gesperrt“, leere Liste;
   - eine angeheftete Einteilung (unlesbare Anheftungen: nichts), eine Person außerhalb des Schichtdiensts;
   - ein Dienst ohne festgelegten Bedarf als Quelle oder Ziel (kein „über“ oder „unter“ ohne Grundlage), archivierte Dienstarten,
     Rufbereitschaft, Posten.

   Behalten wird eine Umsetzung nur, wenn ALLES gilt (fail closed):
   - Besetzung des Tags: Der abgebende Dienst bleibt mindestens auf Bedarf und verliert keine geforderte Qualifikation; im aufnehmenden
     Dienst fehlt danach weniger; in keinem Dienst des Tags fehlt mehr als vorher (Personen und Qualifikationen);
   - die Person ist im neuen Dienst einsetzbar: Nachprüfung des Planers (planer.mjs `nachpruefen`: ohne Befund ab Achtung — Ruhezeit,
     Tages- und Wochengrenzen, Dienste in Folge, Schutzregeln, Qualifikation, Verfügbarkeit, Abwesenheit —, Vorwärtsprüfung der Folgetage,
     Planbefunde wie Nachtdienste in Folge und § 11 ArbZG, Bestandspersonen des Tags unverändert, kein Gesetzes- und kein Muss-Befund);
   - das Herausnehmen aus dem alten Dienst verletzt keine Muss-Vorgabe (planer-verbessern.mjs `entfernenVorgaben`) und erzeugt keine
     Lücke der Ersatzruhe (`ersatzruheEntfernenOk`);
   - die Umsetzung besteht das alles ZWEIMAL: auf dem laufenden Stand mit allen früheren Vorschlägen der Liste (die Liste ist zusammen
     übernehmbar) UND allein auf dem Bestand (jede Zeile ist einzeln übernehmbar).

   Reihenfolge fest und ohne Zufall: Tage aufsteigend; je Tag die größte Lücke zuerst (dann Reihenfolge der Dienstarten), der am
   stärksten überbesetzte Dienst zuerst; Personen, die im Ziel eine fehlende Qualifikation schließen, zuerst, dann nach Kennung.
   Stundenkonto und Wünsche reihen NICHT (keine Bewertung von Personen). Gleiche Eingabe, gleiche Liste.

   Aufwand: höchstens UMSETZEN_GRENZE.pruefungen Nachprüfungen und UMSETZEN_GRENZE.vorschlaege Vorschläge je Lauf; ist eine Grenze
   erreicht, steht `unvollstaendig: true` — die Liste ist dann gültig, aber nicht abschließend.

   Datenschutz: Das Ergebnis nennt je Zeile Personenkennung, Tag und zwei Dienste — dieselben Angaben wie der Plan selbst; es wird
   dort gerechnet und gezeigt, wo der Plan bearbeitet wird (Leitung, Planung), und verlässt diese Sicht nicht. Kein Grund aus der
   Person (keine Hindernisse anderer Personen, keine Gesundheits- oder Kontodaten) steht im Ergebnis.
   ========================================================================== */
import { dim_, pad } from "../regelwerk.mjs";
import { monatAbgeschlossen } from "../monatsabschluss.mjs";
import { freigegebeneMonate } from "../planfreigabe.mjs";
import { neuesVorgabenBudget } from "../vorgabenwirkung.mjs";
import { besetzung, qualGueltig } from "./plan.mjs";
import { nachpruefen } from "./planer.mjs";
import { entfernenVorgaben, ersatzruheEntfernenOk } from "./planer-verbessern.mjs";
import { anheftungenLesen, anheftungSperrt } from "./anheften.mjs";
import { mitTagesdatum } from "./zeit.mjs";

/** Grenzen eines Laufs (Kopf „Aufwand“). */
export const UMSETZEN_GRENZE = Object.freeze({ vorschlaege: 60, pruefungen: 400 });
/** Status eines Ergebnisses. */
export const UMSETZEN_STATUS = Object.freeze(["ok", "ungueltig", "gesperrt", "kein-tag"]);

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const MONAT = /^\d{4}-\d{2}$/, TAG = /^\d{4}-\d{2}-\d{2}$/;
const monatOk = (ym) => typeof ym === "string" && MONAT.test(ym) && Number(ym.slice(5, 7)) >= 1 && Number(ym.slice(5, 7)) <= 12;
const tagOk = (d) => typeof d === "string" && TAG.test(d) && monatOk(d.slice(0, 7)) && Number(d.slice(8, 10)) >= 1
  && Number(d.slice(8, 10)) <= dim_(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1);
const betriebOk = (m) => istObjekt(m) && Array.isArray(m.personen) && Array.isArray(m.dienstarten) && Array.isArray(m.abwesenheiten)
  && (m.abweichungen === undefined || istObjekt(m.abweichungen));

/** Dienstart kommt für eine Umsetzung in Frage (Kopf „Nie vorgeschlagen“). */
const dienstOk = (b) => !!b && !b.bedarfOffen && Number.isFinite(b.soll) && Number.isFinite(b.diff)
  && b.da && b.da.archiviert !== true && b.da.rufbereitschaft !== true && !b.da.posten;
const fehlt = (b) => (dienstOk(b) ? Math.max(0, -b.diff) : 0);
const ueber = (b) => (dienstOk(b) ? Math.max(0, b.diff) : 0);
const qualOffen = (b) => (b && Array.isArray(b.qual) ? b.qual.filter((q) => !q.ok).length : 0);
const mitZelle = (stand, k, wert) => ({ ...stand, abweichungen: { ...(stand.abweichungen || {}), [k]: wert } });

/** Besetzung des Tags nach der Umsetzung gegen vorher (Kopf „Besetzung des Tags“). */
function besetzungBesser(vorher, nachher, von, nach) {
  if (!dienstOk(vorher[von]) || !dienstOk(vorher[nach]) || !nachher[von] || !nachher[nach]) return false;
  if (!(vorher[von].diff > 0) || !(vorher[nach].diff < 0)) return false;
  if (nachher[von].diff < 0 || qualOffen(nachher[von]) > qualOffen(vorher[von])) return false;
  if (!(fehlt(nachher[nach]) < fehlt(vorher[nach]))) return false;
  for (const k of Object.keys(vorher)) {
    if (!nachher[k]) return false;
    if (Math.max(0, -nachher[k].diff) > Math.max(0, -vorher[k].diff) || qualOffen(nachher[k]) > qualOffen(vorher[k])) return false;
  }
  return true;
}

/** Alle Prüfungen einer Umsetzung auf einem Stand (Kopf „Behalten wird“); `zaehler.n` zählt die Nachprüfungen. */
function zulaessig(stand, p, d, von, nach, anh, zaehler) {
  const k = `${p.id}|${d}`;
  if (anheftungSperrt(anh, p.id, d) || p.imSchichtdienst === false) return false;
  const vorher = besetzung(stand, d);
  if (!vorher[von] || !vorher[von].personen.some((x) => x.id === p.id)) return false;
  const mit = mitZelle(stand, k, nach);
  if (!besetzungBesser(vorher, besetzung(mit, d), von, nach)) return false;
  if (entfernenVorgaben(stand, p, d).muss) return false;
  zaehler.n++;
  const ohne = mitZelle(stand, k, "-");
  const np = nachpruefen(ohne, mit, [{ personId: p.id, datum: d, dienstId: nach }], neuesVorgabenBudget());
  if (!np.durch || np.gesetz > 0 || np.muss > 0 || np.verdraengte > 0) return false;
  return ersatzruheEntfernenOk(stand, mit, p, d);
}

const summen = (stand, tage) => {
  let f = 0, u = 0;
  for (const d of tage) for (const b of Object.values(besetzung(stand, d))) { f += fehlt(b); u += ueber(b); }
  return { fehlt: f, ueber: u };
};

const leer = (ym, status, grund) => ({ status, grund, ym, vorschlaege: [], fehltVorher: 0, fehltNachher: 0, ueberVorher: 0, ueberNachher: 0, veroeffentlicht: false, unvollstaendig: false });

/**
 * Umsetzungen im bestehenden Plan eines Monats suchen (Kopf). Rein; ändert `m` nicht; wirft nie (Fehler: Status „ungueltig“).
 * @param {any} m Betrieb (Bestand)
 * @param {string} ym Monat JJJJ-MM
 * @param {{ heute: string, vorschlaege?: number, pruefungen?: number }} opt `heute`: heutiger Betriebstag (Pflicht); Grenzen nur kleiner
 * @returns {{ status: "ok" | "ungueltig" | "gesperrt" | "kein-tag", grund: string | null, ym: string,
 *   vorschlaege: { personId: string, datum: string, vonDienstId: string, nachDienstId: string, grund: "ueberbesetzt",
 *     von: { bedarf: number, besetzt: number }, nach: { bedarf: number, besetzt: number, fehltVorher: number, fehltNachher: number },
 *     qualifikation: boolean, sollVorgabe: boolean }[],
 *   fehltVorher: number, fehltNachher: number, ueberVorher: number, ueberNachher: number, veroeffentlicht: boolean, unvollstaendig: boolean }}
 *   `von`/`nach`: Besetzung des Tags VOR dieser Umsetzung auf dem Bestand; `qualifikation`: die Person schließt im Ziel eine fehlende
 *   Qualifikation; `sollVorgabe`: eine Soll-Vorgabe kann vom Herausnehmen berührt sein (nicht bewertet). Summen: fehlende und überzählige
 *   Besetzungen der Tage nach heute im Bestand und mit allen Vorschlägen. `veroeffentlicht`: der Monat ist freigegeben.
 */
export function umsetzungenVorschlagen(m, ym, opt) {
  const o = istObjekt(opt) ? opt : {};
  if (!betriebOk(m) || !monatOk(ym) || !tagOk(o.heute)) return leer(typeof ym === "string" ? ym : "", "ungueltig", "eingabe");
  const grenzeV = Number.isInteger(o.vorschlaege) && o.vorschlaege >= 0 ? Math.min(o.vorschlaege, UMSETZEN_GRENZE.vorschlaege) : UMSETZEN_GRENZE.vorschlaege;
  const grenzeP = Number.isInteger(o.pruefungen) && o.pruefungen >= 0 ? Math.min(o.pruefungen, UMSETZEN_GRENZE.pruefungen) : UMSETZEN_GRENZE.pruefungen;
  try {
    return mitTagesdatum(o.heute, () => {
      if (monatAbgeschlossen(m, ym)) return leer(ym, "gesperrt", "monat_abgeschlossen");
      const anh = anheftungenLesen(m);
      const [y, mo] = ym.split("-").map(Number);
      const tage = [];
      for (let i = 1; i <= dim_(y, mo - 1); i++) { const d = `${ym}-${pad(i)}`; if (d > o.heute) tage.push(d); }
      if (!tage.length) return leer(ym, "kein-tag", null);
      const bestand = { ...m, abweichungen: { ...(m.abweichungen || {}) } };
      let stand = bestand;
      const vorher = summen(bestand, tage);
      const liste = [], zaehler = { n: 0 };
      let unvollstaendig = false;
      const reihe = m.dienstarten.map((x) => x.id);
      const voll = () => liste.length >= grenzeV || zaehler.n >= grenzeP;
      for (const d of tage) {
        const abgelehnt = new Set();   // Person × Quelle × Ziel dieses Tags: schon geprüft, nicht zulässig
        for (;;) {
          const bes = besetzung(stand, d);
          const ziele = reihe.filter((id) => fehlt(bes[id]) > 0).sort((a, b) => fehlt(bes[b]) - fehlt(bes[a]) || reihe.indexOf(a) - reihe.indexOf(b));
          const quellen = reihe.filter((id) => ueber(bes[id]) > 0).sort((a, b) => ueber(bes[b]) - ueber(bes[a]) || reihe.indexOf(a) - reihe.indexOf(b));
          if (!ziele.length || !quellen.length) break;
          let gefunden = null;
          suche: for (const nach of ziele) for (const von of quellen) {
            const offeneQual = (bes[nach].qual || []).filter((q) => !q.ok).map((q) => q.qid);
            const schliesst = (p) => offeneQual.some((qid) => qualGueltig(stand, p, qid));
            const personen = [...bes[von].personen].sort((a, b) => Number(schliesst(b)) - Number(schliesst(a)) || (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0));
            for (const p of personen) {
              const merk = `${p.id}|${von}|${nach}`;
              if (abgelehnt.has(merk)) continue;
              if (voll()) { unvollstaendig = true; break suche; }
              const gut = zulaessig(stand, p, d, von, nach, anh, zaehler) && (stand === bestand || zulaessig(bestand, p, d, von, nach, anh, zaehler));
              if (!gut) { abgelehnt.add(merk); continue; }
              const b0 = besetzung(bestand, d);
              gefunden = { personId: String(p.id), datum: d, vonDienstId: von, nachDienstId: nach, grund: /** @type {"ueberbesetzt"} */ ("ueberbesetzt"),
                von: { bedarf: b0[von].soll, besetzt: b0[von].anzahl },
                nach: { bedarf: b0[nach].soll, besetzt: b0[nach].anzahl, fehltVorher: fehlt(b0[nach]), fehltNachher: fehlt(b0[nach]) - 1 },
                qualifikation: schliesst(p), sollVorgabe: entfernenVorgaben(stand, p, d).soll === true };
              break suche;
            }
          }
          if (!gefunden) break;
          liste.push(gefunden);
          stand = mitZelle(stand, `${gefunden.personId}|${d}`, gefunden.nachDienstId);
        }
        if (unvollstaendig) break;
      }
      const nachher = summen(stand, tage);
      return { status: "ok", grund: null, ym, vorschlaege: liste, fehltVorher: vorher.fehlt, fehltNachher: nachher.fehlt, ueberVorher: vorher.ueber, ueberNachher: nachher.ueber,
        veroeffentlicht: freigegebeneMonate(m).has(ym), unvollstaendig };
    });
  } catch { return leer(ym, "ungueltig", "rechnung"); }
}
