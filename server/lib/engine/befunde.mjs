/* ==========================================================================
   RECHENKERN — BEFUNDE (WP-I12)

   Die Planprüfung (pruefen) mit Fachkraftquote und Einschränkungsbewertung, aus src/lib/fachlogik.js
   unverändert herausgelöst. Die Frage „ist dieses Merkmal gebucht und nutzbar?“ (Pakete) steht in server/lib/paketliste.mjs; der
   Rechenkern nutzt sie als Vorgabe und lässt sie über einen Haken ersetzen (merkmalPruefungSetzen / mitMerkmalen).
   ========================================================================== */
import { istAbs2Verkuerzung, abs2Lage, abs2Heute, abs2PersonAusgeschlossen, ABS2_ZUSTAENDE } from "../ruhezeit-ausnahme.mjs";
import { addDays, aufgabeGedeckt, aufgabeSchwere, ersatzruhetage, alterFuerPerson, pauseGenuegt, pausenAnwesenheitAm, pausenLuecke, tagesgrenzeVerletzt, pausePflicht, HOECHST_TAG, dow, freieSonntage, FREIE_SONNTAGE_MIN, vorsorgeFaellig, stundengrenzeAusRegeln, dauerAm, montag, schutzEinsatz, regelMaengel, ruhezeitLageFuer, ruhezeitAusgenommen, RUHEZEIT_GESETZ, ruhezeitStunden, between, NACHT_TAGE_SCHWELLE, maxFolgeLage, maxNachtFolgeLage } from "../regelwerk.mjs";
import { kannMerkmal } from "../paketliste.mjs";
import { geteiltInaktivZusammenfassung, geteiltSpanneBefund } from "../modul-geteilterdienst.mjs";
import { ermittleAktiveTarifRegelgruppen, hatAktivierteBranchenregelwerke, regelwertAnwenden } from "../branchenmodule.mjs";
import { bereitschaftIndex, bereitschaftWochenBefunde, bereitschaftRuheBefunde } from "../modul-bereitschaftsdienst.mjs";
import { anlagenIndex, anlagenPruefBefunde } from "../modul-anlagen.mjs";
import { addMonate, pruefeRegel } from "../regelbaukasten.mjs";
import { n1 } from "./textformat.mjs";
import { JUGEND_FREIZEIT_STUNDEN } from "../jarbschg13.mjs";
import { fKurz } from "./textformat.mjs";
import { imDienst, landFuerEinheit, einheitAm, nachtAnteil, nachtschwelle, sperreWirkt, qualGueltig as qualGueltigAm, schichtmodellWirkungAm, hatServerFolge } from "../fachpruefung.mjs";
import { eingefrorenerTag, feiertagFuer, freezeStatus } from "../isteinfrieren.mjs";
import { feiertage } from "../feiertage.mjs";
import { tagNr, tagAus } from "../schutzpruefung.mjs";
import { pruefZeitFuer, ISTDATEN_TEXT } from "../istdaten.mjs";
import { sperrtBefund as sperrtArt } from "../bestaetigungen.mjs";
import { s34aAktiv, s34aFehlt } from "../s34a.mjs";
import { cache, daByIdFuer, memo, besetzung, qualGueltig, istStunden, absIdx, personTag, abwesenheitAm, abwArt, istTag, istDauer, nachtTageImJahr, nachweisStand } from "./plan.mjs";

/* Merkmalsprüfung (Pakete): Ist ein Merkmal für diesen Betrieb gebucht und nutzbar? Die Paketliste und die
   Prüfung stehen seit WP-I12b in server/lib/paketliste.mjs (gemeinsame Quelle mit dem Client); Vorgabe ist
   diese Prüfung. Der Haken bleibt für Aufrufer, die die Merkmale vorgeben (rechnen: o.merkmale). Er wird nie
   auf den Mandanten geschrieben. */
let merkmalHaken = kannMerkmal;
export function merkmalPruefungSetzen(f) {
  if (typeof f !== "function") throw new TypeError("Merkmalsprüfung muss eine Funktion sein.");
  merkmalHaken = f;
}
/** Führt f mit einer Merkmalsprüfung aus; danach gilt wieder die vorherige (synchron). */
export function mitMerkmalen(f, aufruf) {
  if (typeof f !== "function") throw new TypeError("Merkmalsprüfung muss eine Funktion sein.");
  const vorher = merkmalHaken;
  merkmalHaken = f;
  try { return aufruf(); } finally { merkmalHaken = vorher; }
}
const kann = (m, merkmal) => merkmalHaken(m, merkmal) === true;

export function pruefen(m, von, bis) {
  return memo(m, `pr|${von}|${bis}`, () => {
    const out = []; const push = (o) => out.push({ id: `${o.art}|${o.datum}|${o.ref || ""}`, ...o });
    const aIndex = anlagenIndex(m);
    const quals = Array.isArray(m.qualifikationen) ? m.qualifikationen : [];
    const qualById = new Map();
    const harteSperren = [];
    for (let i = 0; i < quals.length; i += 1) {
      const q = quals[i];
      if (q && !qualById.has(q.id)) qualById.set(q.id, q);
      if (q && q.harteSperre) harteSperren.push(q);
    }
    const unterschreitungenByKey = new Map();
    if (Array.isArray(m.unterschreitungen)) {
      for (let i = 0; i < m.unterschreitungen.length; i += 1) {
        const u = m.unterschreitungen[i];
        if (!u) continue;
        const uk = `${u.datum}|${u.dienstId}`;
        if (!unterschreitungenByKey.has(uk)) unterschreitungenByKey.set(uk, u);
      }
    }
    const aufgabenByDienst = new Map();
    if (Array.isArray(m.aufgaben)) {
      for (let i = 0; i < m.aufgaben.length; i += 1) {
        const a = m.aufgaben[i];
        if (!a || !Array.isArray(a.dienstarten)) continue;
        for (let j = 0; j < a.dienstarten.length; j += 1) {
          const dk = a.dienstarten[j];
          let arr = aufgabenByDienst.get(dk);
          if (!arr) { arr = []; aufgabenByDienst.set(dk, arr); }
          arr.push(a);
        }
      }
    }
    for (let d = von; d <= bis; d = addDays(d, 1)) {
      const b = besetzung(m, d);
      for (const k of Object.keys(b)) {
        const e = b[k];
        // Fachkraftquote (Pflege, Klinik)
        const fl = fachkraftLage(m, d, k);
        if (fl && !fl.erfuellt)
          push({ art: "fachkraft", schwere: "danger", datum: d, ref: k,
            titel: `${e.da.name}: Fachkraftquote unterschritten`,
            text: `${fl.fk} von ${fl.gesamt} sind Fachkräfte (${fl.ist} %), gefordert sind ${fl.soll} % — es fehlen ${fl.fehlt}` });
        if (e.diff < 0) {
          const u = unterschreitungenByKey.get(`${d}|${k}`);
          push({ art: "besetzung", schwere: u ? "warn" : (e.diff <= -2 ? "danger" : "warn"), datum: d, ref: k,
            titel: `${e.da.name} unterbesetzt${u ? " · dokumentiert" : ""}`,
            text: u ? `${e.anzahl} von ${e.soll} — begründet: ${u.grund}` : `${e.anzahl} von ${e.soll} — es fehlen ${Math.abs(e.diff)}` });
        }
        for (const q of e.qual.filter((x) => !x.ok)) {
          const qn = qualById.get(q.qid);
          push({ art: "qualifikation", schwere: "danger", datum: d, ref: `${k}|${q.qid}`,
            titel: `${e.da.name}: ${qn ? qn.name : q.qid} fehlt`, text: `${q.ist} von ${q.noetig} erforderlich` });
        }

        /* Vorbehaltene Aufgaben — anders als die Quote eine Anwesenheit.

           Eine Schicht kann jede Quote erfüllen und trotzdem rechtswidrig
           sein, weil niemand da ist, der die Pflegeplanung verantworten
           darf (§ 4 PflBG). Geprüft wird je Dienstart, an der die Aufgabe
           hängt. */
        const daAufgaben = aufgabenByDienst.get(k);
        if (daAufgaben) for (const a of daAufgaben) {
          const u = aufgabeGedeckt(a, e.personen, (p, qid) => qualGueltig(m, p, qid, d));
          const schwere = aufgabeSchwere(u);
          if (!schwere) continue;
          push({ art: "aufgabe", schwere, datum: d, ref: `${k}|${a.id}`,
            titel: u.offen ? `${e.da.name}: ${a.name} nicht prüfbar` : `${e.da.name}: ${a.name} nicht abgedeckt`, text: u.text });
        }
        /* Branchenspezifische Besetzungshinweise (über das zuständige Modul; sperren nie, Rollen ohne Daten erhalten nichts). */
        for (const br of anlagenPruefBefunde(m, d, k, e.da.name, e.personen, { auswerten: pruefeRegel, index: aIndex })) push(br);
      }
    }
    /* Abwesenheiten, deren Entgeltstatus nicht geklärt ist: Das Stundenkonto
       schreibt dafür nichts gut — und sagt es, statt still zu kürzen.
       Hebel 2 (P2027 Phase 4): abwByPerson und abwMonate einmal je Mandantenschnappschuss via memo() indizieren. */
    const { abwByPerson, abwMonate } = memo(m, "prAbwIndex", () => {
      const abwMap = m.abweichungen;
      const byPerson = new Map();
      const monateSet = new Set();
      if (abwMap && typeof abwMap === "object") {
        for (const k in abwMap) {
          if (!Object.prototype.hasOwnProperty.call(abwMap, k)) continue;
          const sep = k.lastIndexOf("|");
          if (sep <= 0) continue;
          const pid = k.slice(0, sep);
          const tag = k.slice(sep + 1);
          let pm = byPerson.get(pid);
          if (!pm) { pm = new Map(); byPerson.set(pid, pm); }
          pm.set(tag, abwMap[k]);
          monateSet.add(`${pid}|${tag.slice(0, 7)}`);
        }
      }
      return { abwByPerson: byPerson, abwMonate: monateSet };
    });
    const absMap = absIdx(m);
    const istOpt = { abwMonate };
    const monate = [];
    const hatFreezeIn = new Map();
    for (let ym = von.slice(0, 7); ym <= bis.slice(0, 7); ym = addMonate(ym + "-01", 1).slice(0, 7)) {
      monate.push({ ym, start: `${ym}-01`, ende: `${ym}-31` });
      if (!hatFreezeIn.has(ym)) hatFreezeIn.set(ym, !!freezeStatus(m, ym));
    }
    /* Hebel 1 (P2027 Phase 4): ungeklaert/verteilungOffen können in istStunden() nur bei einer Abwesenheit im Monat
       auftreten (bzw. bei eingefrorenem Monat aus fz.a). Ohne beides entfällt der teure Monatsdurchlauf exakt verlustfrei. */
    for (const p of m.personen) {
      const pAbs = absMap.get(p.id);
      for (let mi = 0; mi < monate.length; mi++) {
        const { ym, start, ende } = monate[mi];
        if (!hatFreezeIn.get(ym)) {
          if (!pAbs) continue;
          let hatAbw = false;
          for (let ai = 0; ai < pAbs.length; ai++) {
            const a = pAbs[ai];
            if (a && a.von <= ende && a.bis >= start) { hatAbw = true; break; }
          }
          if (!hatAbw) continue;
        }
        const istRes = istStunden(m, p, ym, istOpt);
        const n = istRes.ungeklaert;
        if (n > 0)
          push({ art: "entgelt", schwere: "warn", datum: `${ym}-01`, ref: `${p.id}|${ym}`, personId: p.id,
            titel: `${p.nachname}: Entgeltstatus der Abwesenheit nicht geklärt`,
            text: `${n} geplante Abwesenheitstag(e) im ${ym} haben keinen geprüften Entgeltstatus. Das Stundenkonto schreibt dafür nichts gut; bitte Lohnbuchhaltung oder Tarif klären.` });
        /* Entscheidung 2026-12-12 Nr. 1: ohne Schichtfolge und ohne Arbeitszeitverteilung keine stillen 0 h, sondern ein Befund
           mit dem Konfigurationsweg (Personalakte → Arbeitszeitverteilung). */
        const vo = istRes.verteilungOffen;
        if (vo > 0)
          push({ art: "arbeitszeitverteilung", schwere: "warn", datum: `${ym}-01`, ref: `${p.id}|${ym}|verteilung`, personId: p.id,
            titel: `${p.nachname}: Arbeitszeitverteilung nicht hinterlegt`,
            text: `${vo} Abwesenheitstag(e) im ${ym} ohne Schichtfolge: Ohne hinterlegte Arbeitstage ist offen, ob und wie viele Stunden gutzuschreiben sind. Bitte in der Personalakte unter „Arbeitszeitverteilung“ hinterlegen.` });
      }
    }
    const vor = addDays(von, -10);
    /* SI-02 ArbZG: Optionale Sondereinsätze defensiv je Person & Tag indizieren (bei leerem/fehlendem Feld: 0 Overhead). */
    const SE_DATUM_RE = /^\d{4}-\d{2}-\d{2}$/;
    const SE_ZEIT_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
    const sonderByPerson = new Map();
    if (Array.isArray(m.sondereinsaetze) && m.sondereinsaetze.length > 0) {
      const seStartMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
      for (let si = 0; si < m.sondereinsaetze.length; si += 1) {
        const s = m.sondereinsaetze[si];
        if (!s || typeof s !== "object" || typeof s.datum !== "string" || !SE_DATUM_RE.test(s.datum)) continue;
        if (!Array.isArray(s.zugeteilt) || s.zugeteilt.length === 0) continue;
        const pause = typeof s.pause === "number" && Number.isFinite(s.pause) && s.pause >= 0 ? s.pause : 0;
        const startOk = typeof s.start === "string" && SE_ZEIT_RE.test(s.start);
        const endeOk = typeof s.ende === "string" && SE_ZEIT_RE.test(s.ende);
        let std = 0;
        let daSe = null;
        const bez = typeof s.bezeichnung === "string" && s.bezeichnung.trim() ? s.bezeichnung.trim() : "Sondereinsatz";
        if (startOk && endeOk) {
          const sm = seStartMin(s.start);
          let em = seStartMin(s.ende);
          if (em <= sm) em += 1440;
          std = Math.max(0, em - sm - pause) / 60;
          daSe = { id: `se:${s.id || si}`, name: bez, kurz: bez.slice(0, 4) || "SE", start: s.start, ende: s.ende, pause };
        } else if (typeof s.dauer === "number" && Number.isFinite(s.dauer) && s.dauer > 0) {
          std = s.dauer;
        }
        if (!(std > 0) && !daSe) continue;
        const eintrag = { d: s.datum, std, da: daSe, startMin: startOk ? seStartMin(s.start) : -1, bez };
        for (let zi = 0; zi < s.zugeteilt.length; zi += 1) {
          const pid = String(s.zugeteilt[zi]);
          let arr = sonderByPerson.get(pid);
          if (!arr) { arr = []; sonderByPerson.set(pid, arr); }
          arr.push(eintrag);
        }
      }
    }
    /* Personen mit Bereitschaftseintrag und einmaliger O(E)-Index (W20, Höchstarbeitszeit & Ruhezeit). */
    const bIndex = bereitschaftIndex(m);
    const bereitschaftPersonen = bIndex.nachPerson;
    const daById = daByIdFuer(m);
    const cPlan = cache(m);
    const hatPosten = Array.isArray(m.dienstarten) && m.dienstarten.some((x) => x && x.posten && x.quelle);
    const s34aAn = s34aAktiv(m);
    const bisPlus2 = addDays(bis, 2);
    const fensterTage = [];
    for (let d = von; d <= bis; d = addDays(d, 1)) fensterTage.push(d);
    const vorBis2Tage = [];
    for (let d = vor; d <= bisPlus2; d = addDays(d, 1)) vorBis2Tage.push(d);
    let istdatenGemeldet = false;
    const mfLage = maxFolgeLage(m && m.einstellungen ? m.einstellungen.maxFolge : undefined);
    if (!mfLage.gueltig) {
      push({ art: "folge", schwere: "warn", datum: von, ref: "einstellungen|maxFolge",
        titel: "Dienste in Folge nicht bewertbar", text: mfLage.hinweis });
    }
    const maxFolgePlus1 = mfLage.gueltig ? /** @type {number} */ (mfLage.wert) + 1 : null;
    const mnfLage = maxNachtFolgeLage(m && m.einstellungen ? m.einstellungen.maxNachtFolge : undefined);
    if (!mnfLage.gueltig) {
      push({ art: "nachtfolge", schwere: "warn", datum: von, ref: "einstellungen|maxNachtFolge",
        titel: "Nachtdienste in Folge nicht bewertbar", text: mnfLage.hinweis });
    }
    const hatFolge = !!(m.zyklus && Array.isArray(m.zyklus.tage) && m.zyklus.tage.length && typeof m.anker === "string");
    const hatWirkung = schichtmodellWirkungAm(`${addDays(von, -60).slice(0, 4)}-01-01`, m) || schichtmodellWirkungAm(`${addDays(bis, 60).slice(0, 4)}-12-31`, m);
    const sichtEntwurf = m.sichtEntwuerfe || null;
    let hatGeteilteDA = false;
    for (const da of daById.values()) if (da && da.zweiterAbschnitt) { hatGeteilteDA = true; break; }
    for (let ti = 0; ti < vorBis2Tage.length; ti += 1) {
      const mon = vorBis2Tage[ti].slice(0, 7);
      if (!hatFreezeIn.has(mon)) hatFreezeIn.set(mon, !!freezeStatus(m, mon));
    }
    const hatEingefroren = (p, d) => (hatFreezeIn.get(d.slice(0, 7)) ? eingefrorenerTag(m, p, d) : undefined);
    const EXTERN_FAST = Object.freeze({ dienstId: null, plan: null, abweichung: null, abwesenheit: null, quelle: "extern" });
    const LEER_FAST = Object.freeze({ dienstId: null, plan: null, abweichung: null, abwesenheit: null, quelle: "plan" });
    const fastOhneFolge = !hatPosten && !hatFolge && !hatWirkung && !sichtEntwurf;
    for (const p of m.personen) {
      /* Je Person jeden Tag nur einmal rechnen: Ruhezeit, Folge, Pausen, Sonntage, Einschränkungen u. a. fragen dieselben
         Tage mehrfach. Gilt nur während dieses Aufrufs (m ändert sich darin nicht). */
      const tage = new Map();
      const abwVonP = abwByPerson.get(String(p.id)) || null;
      const pAbsAlle = absMap.get(p.id) || null;
      const hatZug = Array.isArray(p.zugehoerigkeit) && p.zugehoerigkeit.length > 0;
      const kannFast = !hatPosten && !sichtEntwurf && !hatServerFolge(p) && (fastOhneFolge || (!hatWirkung && !hatZug));
      const tagVon = (d) => {
        let t = tage.get(d);
        if (!t) {
          if (kannFast) {
            if (!imDienst(p, d)) t = EXTERN_FAST;
            else {
              let abw = null;
              if (pAbsAlle) {
                for (let i = 0; i < pAbsAlle.length; i += 1) {
                  const a = pAbsAlle[i];
                  if (a.von <= d && a.bis >= d && (!abw || abwArt(a.art).rang > abwArt(abw.art).rang)) abw = a;
                }
              }
              const ab = abwVonP ? abwVonP.get(d) : undefined;
              if (ab === undefined && !abw) t = LEER_FAST;
              else {
                const basis = ab !== undefined ? (ab === "-" ? null : ab) : null;
                t = { dienstId: abw ? null : basis, plan: null, abweichung: ab !== undefined ? ab : null, abwesenheit: abw,
                  quelle: ab !== undefined ? "abweichung" : "plan" };
              }
            }
          } else {
            t = personTag(m, p, d);
          }
          tage.set(d, t);
        }
        return t;
      };
      const reihe = [];
      for (let ti = 0; ti < vorBis2Tage.length; ti += 1) {
        const d = vorBis2Tage[ti];
        const t = tagVon(d);
        if (t.dienstId) { const da = daById.get(t.dienstId);
          /* Rufbereitschaft (nur form „ruf"; ein Merker allein nicht, P5 2026-11-29) ist ausgenommen — dieselbe Funktion
             wie die Einsatzprüfung (ruhezeitAusgenommen, regelwerk.mjs); bis 2026-11-29 hier zuerst nur ruhezeitNeutral. */
          if (da && !ruhezeitAusgenommen(da)) reihe.push({ d, da }); }
      }
      for (let i = 1; i < reihe.length; i++) {
        /* § 5 Abs. 1 ArbZG: Die Ruhezeit beginnt am Ende der täglichen Arbeitszeit — beim geteilten Dienst am Ende des letzten
           Abschnitts, sie endet mit dem Beginn des ersten (ruhezeitStunden, wie die Ist-Zeit-Hinweise). Im abgeschlossenen
           Monat bleibt die Prüfung, wie sie war (nur erster Abschnitt).
           Über die Zeitumstellung hinweg ist die Ruhezeit eine Stunde kürzer
           oder länger, als die Uhr zeigt. Im März wurden aus elf Stunden auf
           dem Plan zehn in Wirklichkeit — ein Verstoß gegen § 5 Abs. 1 ArbZG,
           den die Prüfung nicht sah. */
        const davor = hatEingefroren(p, reihe[i].d) === undefined ? reihe[i - 1].da : { ...reihe[i - 1].da, zweiterAbschnitt: null };
        const ruhe = ruhezeitStunden(reihe[i - 1].d, davor, reihe[i].da, between(reihe[i - 1].d, reihe[i].d));
        /* E7.2 (§ 13 JArbSchG): Für Jugendliche (< 18 am Schichttag) gelten verbindlich mind. 12 h als harte Sperre;
           Erwachsene (>= 18) und Personen ohne gültiges Geburtsdatum bleiben bei ruhezeitLage (mind. 11 h). */
        const pRuheLage = ruhezeitLageFuer((m.einstellungen || {}).ruhezeit, p, reihe[i - 1].d);
        const pRuheHinweis = pRuheLage.hinweis && pRuheLage.angehoben !== "jugendschutz" ? ` — ${pRuheLage.hinweis}` : "";
        /* Negierter >=-Vergleich: NaN gilt fail-closed als unterschritten, Infinity (ohneZeiten) bleibt ausgenommen. */
        if (!(ruhe >= pRuheLage.stunden) && reihe[i].d >= von && reihe[i].d <= bis) {
          /* Schwere = Rechtsstufe der Einsatzprüfung (ruhezeitStufe): unter gesetzlicher Grenze (11 h, < 18: 12 h) →
             „danger" (harte Sperre); darunter liegende strengere Betriebsgrenze → „warn" (sperrt nicht). */
          const abs2Ausgeschlossen = abs2PersonAusgeschlossen(p, reihe[i - 1].d) || abs2PersonAusgeschlossen(p, reihe[i].d);
          /* § 5 Abs. 2 ArbZG (Entscheidung 12.12.2026 ab 19:00, Abschnitt 2): Zustand des Ausgleichs sichtbar. Trägt die
             Ausnahme (erfüllt oder geplant) → Warnung; offen oder versäumt bleibt Rechtsverstoß. Jugendliche sind stets
             ausgeschlossen (E7.2: 12 h bleiben hart). */
          const lage = !pRuheLage.jugendlich && ruhe < RUHEZEIT_GESETZ && istAbs2Verkuerzung(ruhe) && !abs2Ausgeschlossen
            ? abs2Lage(m.einstellungen, (t) => tagVon(t).dienstId || null, (id) => daById.get(id), reihe[i].d, abs2Heute()) : null;
          const abs2Text = lage && lage.zustand ? ` — § 5 Abs. 2 ArbZG: Ausgleich ${ABS2_ZUSTAENDE[lage.zustand]}${lage.ausgleich ? ` (Ruhe bis ${fKurz(lage.ausgleich)})` : ` (Frist bis ${fKurz(/** @type {string} */ (lage.fristende))})`}` : "";
          const jugendVerletzt = pRuheLage.jugendlich && (!Number.isFinite(ruhe) || ruhe < JUGEND_FREIZEIT_STUNDEN);
          const istDanger = (!Number.isFinite(ruhe) || ruhe < pRuheLage.gesetzlich) && !(lage && lage.erfuellt);
          push({ art: "ruhezeit", schwere: istDanger ? "danger" : "warn", datum: reihe[i].d,
            ref: jugendVerletzt ? `${p.id}|jarbschg13` : p.id, personId: p.id,
            titel: jugendVerletzt ? `Freizeit unter ${JUGEND_FREIZEIT_STUNDEN} h (Jugendliche, § 13 JArbSchG) — ${p.nachname}` : `Ruhezeit unterschritten — ${p.nachname}`,
            text: jugendVerletzt
              ? `${n1(ruhe)} h zwischen ${reihe[i - 1].da.kurz} am ${fKurz(reihe[i - 1].d)} und ${reihe[i].da.kurz} — Jugendliche (< 18): mindestens ${JUGEND_FREIZEIT_STUNDEN} h ununterbrochene Freizeit (§ 13 JArbSchG, harte Sperre)${pRuheHinweis}.`
              : `${n1(ruhe)} h zwischen ${reihe[i - 1].da.kurz} am ${fKurz(reihe[i - 1].d)} und ${reihe[i].da.kurz}${pRuheHinweis}${abs2Text}`,
            ...(lage && lage.zustand ? { abs2: lage.zustand } : {}) });
        }
      }
      const pSonder = sonderByPerson.size ? (sonderByPerson.get(String(p.id)) || null) : null;
      if (pSonder) {
        const zeitMin = (hhmm) => (typeof hhmm === "string" && SE_ZEIT_RE.test(hhmm)
          ? Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))
          : -1);
        const kombiniert = [];
        for (let i = 0; i < reihe.length; i += 1) {
          kombiniert.push({ d: reihe[i].d, da: reihe[i].da, startMin: zeitMin(reihe[i].da.start), istSonder: false });
        }
        for (let i = 0; i < pSonder.length; i += 1) {
          const se = pSonder[i];
          if (se.da && se.d >= vor && se.d <= bisPlus2) {
            kombiniert.push({ d: se.d, da: se.da, startMin: se.startMin, istSonder: true });
          }
        }
        kombiniert.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : a.startMin - b.startMin));
        for (let i = 1; i < kombiniert.length; i += 1) {
          const prev = kombiniert[i - 1];
          const curr = kombiniert[i];
          if (!prev.istSonder && !curr.istSonder) continue;
          if (curr.d < von || curr.d > bis) continue;
          const davor = !prev.istSonder && hatEingefroren(p, curr.d) !== undefined
            ? { ...prev.da, zweiterAbschnitt: null }
            : prev.da;
          const ruhe = ruhezeitStunden(prev.d, davor, curr.da, between(prev.d, curr.d));
          const pRuheLage = ruhezeitLageFuer((m.einstellungen || {}).ruhezeit, p, prev.d);
          if (!(ruhe >= pRuheLage.stunden)) {
            const jugendVerletzt = pRuheLage.jugendlich && (!Number.isFinite(ruhe) || ruhe < JUGEND_FREIZEIT_STUNDEN);
            const istDanger = !Number.isFinite(ruhe) || ruhe < pRuheLage.gesetzlich;
            push({ art: "ruhezeit", schwere: istDanger ? "danger" : "warn", datum: curr.d,
              ref: jugendVerletzt ? `${p.id}|jarbschg13|se` : `${p.id}|se`, personId: p.id,
              titel: jugendVerletzt
                ? `Freizeit unter ${JUGEND_FREIZEIT_STUNDEN} h (Jugendliche, § 13 JArbSchG, inkl. Sondereinsatz) — ${p.nachname}`
                : `Ruhezeit unterschritten (inkl. Sondereinsatz) — ${p.nachname}`,
              text: `${n1(ruhe)} h zwischen ${prev.da.kurz} am ${fKurz(prev.d)} und ${curr.da.kurz}${pRuheLage.hinweis && pRuheLage.angehoben !== "jugendschutz" ? ` — ${pRuheLage.hinweis}` : ""}` });
          }
        }
      }
      /* Dienste in Folge; Nachtdienste in Folge über nachtfolgeBefunde (gemeinsame Quelle mit dem Planungsassistenten). */
      if (maxFolgePlus1 !== null) {
        let lauf = 0, ab = null;
        for (let ti = 0; ti < vorBis2Tage.length; ti += 1) {
          const d = vorBis2Tage[ti];
          const t = tagVon(d);
          if (t.dienstId) {
            if (!lauf) ab = d; lauf++;
            if (lauf === maxFolgePlus1 && d >= von && d <= bis)
              push({ art: "folge", schwere: "warn", datum: d, ref: p.id, personId: p.id,
                titel: `${lauf} Dienste in Folge — ${p.nachname}`, text: `Serie ab ${fKurz(ab)}, Grenzwert ${mfLage.wert}` });
          } else lauf = 0;
        }
      }
      if (mnfLage.gueltig) for (const b of nachtfolgeBefunde(m, p, von, bis, vor, tagVon)) push(b);
      const pAbw = pAbsAlle;
      if (pAbw && abwVonP) {
        for (let ti = 0; ti < fensterTage.length; ti += 1) {
          const d = fensterTage[ti];
          const a = abwVonP.get(d);
          if (!a || a === "-") continue;
          const w = abwesenheitAm(m, p.id, d);
          if (w) push({ art: "abwesend", schwere: "danger", datum: d, ref: p.id, personId: p.id,
            titel: `Dienst trotz ${abwArt(w.art).label} — ${p.nachname}`, text: `Eingetragen: ${a}. Abwesend bis ${fKurz(w.bis)}` });
        }
      }

      /* --- § 4 ArbZG Ruhepausen und § 3 ArbZG Tagesgrenze ---

         Beide Regeln standen in regelwerk.js und waren dort geprüft, wurden
         aber nie auf einen Plan angewendet: In App.jsx hingen sie als tote
         Importe. Ein Dienst über zehn Stunden und ein Dienst ohne
         ausreichende Pause liefen deshalb ohne Befund durch. */
      for (let ti = 0; ti < fensterTage.length; ti += 1) {
        const d = fensterTage[ti];
        /* Abgeschlossener Monat (WP-16, Review H1): der eingefrorene Dienst und seine Ist-Dauer. Geprüft
           werden wie bisher nur geplante Dienste, kein ungeplanter. */
        const tz = hatEingefroren(p, d) !== undefined ? istTag(m, p, d) : null;
        let da;
        if (tz) da = tz.da && !tz.da.ungeplant ? tz.da : null;
        else {
          const t = tagVon(d);
          if (t.abwesenheit || !t.dienstId) continue;
          da = daById.get(t.dienstId);
        }
        if (!da || da.form === "ruf") continue;

        /* Gegen die tatsächlich erfassten Zeiten, wo sie bestätigt sind —
           sonst gegen den Plan. Die Pause ist Teil der Dienstart, weil sie
           nach § 4 Satz 1 im Voraus feststehen muss. */
        const ist = pruefZeitFuer(m, p, d, da);
        /* Ohne Zugang zu den Ist-Daten nicht bewertbar — nie gegen den Plan
           als Ersatz prüfen. Ein Befund für die ganze Ansicht genügt. */
        if (!ist) {
          if (!istdatenGemeldet) {
            istdatenGemeldet = true;
            push({ art: "istdaten", schwere: "warn", datum: von, ref: "istdaten",
              titel: "Pausen, Tageshöchstarbeitszeit und Ausgleichszeitraum nicht bewertbar",
              text: `${ISTDATEN_TEXT} Diese Prüfungen brauchen die tatsächlichen Arbeitszeiten.` });
          }
          continue;
        }

        /* Jugendliche: § 11 JArbSchG (WP-16) — dieselbe Rechnung wie Stempeln und Korrektur. */
        const alterAmTag = alterFuerPerson(p, d);
        const jungAm = alterAmTag !== null && alterAmTag < 18;
        if (!pauseGenuegt(ist, jungAm, d)) {
          /* W13 L-2 + W14-2: dieselbe Anwesenheit wie pauseGenuegt (beide Abschnitte eines geteilten Dienstes + Sommerzeit).
             Eine Lücke ab 15 min zählt als Pause und wird genannt. */
          const anwesend = pausenAnwesenheitAm(d, ist);
          const luecke = pausenLuecke(ist, d);
          const noetig = pausePflicht(anwesend - (ist.pause || 0) / 60, jungAm);
          push({ art: "pause", schwere: "danger", datum: d, ref: `${p.id}|pause`, personId: p.id,
            titel: `Ruhepause zu kurz — ${p.nachname}`,
            text: `${da.name}: ${ist.pause || 0} min eingetragen${luecke ? ` und ${luecke} min Lücke` : ""}, nötig sind ${noetig} min bei ${n1(anwesend)} h Anwesenheit` });
        }

        const std = tz ? tz.idn.std : istDauer(m, p, d, da).std;
        /* Lange Dienste (Nutzerentscheidung, WP-22): automatisch erlaubt — nur
           ein Hinweis. Ob eine Regelung nach § 7 ArbZG (Tarifvertrag,
           Betriebsvereinbarung) die Verlängerung trägt, verantwortet der Betrieb. */
        if (tagesgrenzeVerletzt(std)) {
          push({ art: "tagesgrenze", schwere: "info", datum: d, ref: `${p.id}|tag`, personId: p.id,
            titel: `Über zehn Stunden — ${p.nachname}`,
            text: `${da.name} ergibt ${n1(std)} h. Mehr als ${HOECHST_TAG} h werktäglich erlaubt § 3 nur mit einer Regelung nach § 7 ArbZG (Tarif oder Betriebsvereinbarung) — das verantwortet der Betrieb.` });
        }
      }
      /* SI-02 ArbZG: Tageshöchstarbeitszeit inkl. Sondereinsatz (defensiv nur falls Sondereinsätze vorhanden). */
      if (pSonder) {
        const seStdTag = new Map();
        for (let i = 0; i < pSonder.length; i += 1) {
          const se = pSonder[i];
          if (se.std > 0 && se.d >= von && se.d <= bis) {
            seStdTag.set(se.d, (seStdTag.get(se.d) || 0) + se.std);
          }
        }
        for (const [d, seStd] of seStdTag) {
          const tz = hatEingefroren(p, d) !== undefined ? istTag(m, p, d) : null;
          let da = null;
          if (tz) da = tz.da && !tz.da.ungeplant ? tz.da : null;
          else {
            const t = tagVon(d);
            if (!t.abwesenheit && t.dienstId) da = daById.get(t.dienstId) || null;
          }
          let regStd = 0;
          if (da && da.form !== "ruf") {
            const ist = pruefZeitFuer(m, p, d, da);
            if (ist) {
              const r = tz ? tz.idn.std : istDauer(m, p, d, da).std;
              if (Number.isFinite(r) && r > 0) regStd = r;
            }
          }
          const gesamtStd = regStd + seStd;
          if (tagesgrenzeVerletzt(gesamtStd) && !tagesgrenzeVerletzt(regStd)) {
            push({ art: "tagesgrenze", schwere: "info", datum: d, ref: `${p.id}|tag|se`, personId: p.id,
              titel: `Über zehn Stunden (inkl. Sondereinsatz) — ${p.nachname}`,
              text: `${regStd > 0 ? `${n1(regStd)} h Regeldienst + ` : ""}${n1(seStd)} h Sondereinsatz ergeben ${n1(gesamtStd)} h. Mehr als ${HOECHST_TAG} h werktäglich erlaubt § 3 nur mit einer Regelung nach § 7 ArbZG (Tarif oder Betriebsvereinbarung) — das verantwortet der Betrieb.` });
          }
        }
      }

      /* --- § 11 ArbZG Sonn- und Feiertagsruhe ---

         Zwei Vorschriften, die vorher beide fehlten. Der Ersatzruhetag wird
         zugeordnet, nicht gezählt: Ein einzelner freier Tag zwischen zwei
         gearbeiteten Sonntagen deckt nur einen von beiden.

         Gesucht wird über den geprüften Zeitraum hinaus, weil der Ersatztag
         davor oder danach liegen darf. Beurteilt wird nur, was vollständig
         im betrachteten Fenster liegt — für einen Anspruch am Rand ist die
         Antwort schlicht noch nicht bekannt, und eine Meldung „kein
         Ersatzruhetag" wäre dort schlicht falsch. */
      /* Rechnung in ersatzruheBefunde und sonntagsfreiBefund (unten; gemeinsam mit dem Planungsassistenten), Ausgabe wie bisher.
         Ersatzruhe je Kalendermonat (ersatzruheMonatsweise): jede Ansicht, auch das 14-Tage-Lagebild, sagt für denselben Tag
         dasselbe wie die Monatsansicht (WP-I7 Teil 5, Review #588). */
      const arbeitet = sonntagsArbeit(m, p, tagVon);
      for (const b of ersatzruheMonatsweise(m, p, von, bis, arbeitet)) push(b);

      const so = sonntagsfreiBefund(m, p, von, bis, arbeitet);
      const letzterSo = so.letzterSo;
      if (letzterSo) {
        const jahr = Number(letzterSo.slice(0, 4));
        if (so.befunde) { for (const b of so.befunde) push(b); } else if (so.befund) push(so.befund);

        /* --- § 6 Abs. 3 ArbZG: die arbeitsmedizinische Untersuchung ---

           Ein Anspruch der Beschäftigten, keine Pflicht. Der Befund sagt dem
           Betrieb, dass das Angebot fällig ist — er sperrt nie einen Einsatz,
           denn wer nicht untersucht werden will, muss nicht. */
        /* Erst die billige Frage: Wäre das Angebot für einen Nachtarbeitnehmer überhaupt fällig? Nur dann die Nachtdienste
           des Jahres zählen (und nur bis zur Schwelle) — 365 Tage je Person waren der größte Posten nach jeder Planänderung. */
        const vs = vorsorgeFaellig({
          nachtTage: NACHT_TAGE_SCHWELLE,
          alter: alterFuerPerson(p, letzterSo),
          letzte: p.nachtvorsorge || null,
          stichtag: letzterSo,
        });
        /* Ohne Rohdaten (Sicht der Schichtverantwortung, Commit S1) gibt es
           weder Untersuchungsdatum noch Alter — und die Pflicht liegt bei
           Planung und Leitung. Kein Befund statt eines falschen. */
        if (vs.faellig && !("sichtbereich" in p) && nachtTageImJahr(m, p, jahr, NACHT_TAGE_SCHWELLE, abwVonP) >= NACHT_TAGE_SCHWELLE)
          push({ art: "vorsorge", schwere: "warn", datum: letzterSo, ref: `${p.id}|vs${jahr}`, personId: p.id,
            titel: `Arbeitsmedizinische Untersuchung anzubieten — ${p.nachname}`,
            text: vs.letzte
              ? `Zuletzt am ${fKurz(vs.letzte)}, fällig seit ${fKurz(vs.faellig_am)} (Abstand ${vs.abstand} Monate).`
              : `Noch keine Untersuchung hinterlegt. Der Anspruch besteht schon vor Beginn der Nachtarbeit.` });
      }
      // Personenbezogene Einschränkungen
      const ein = p.einschraenkungen || {};
      const hatEinschraenkung = !!(ein.keineNacht || ein.keinAlleindienst);
      if (hatEinschraenkung) {
        for (let ti = 0; ti < fensterTage.length; ti += 1) {
          const d = fensterTage[ti];
          const t = tagVon(d);
          if (!t.dienstId) continue;
          const da = daById.get(t.dienstId);
          if (!da) continue;
          if (ein.keineNacht && nachtAnteil(da, m.einstellungen) >= nachtschwelle(m.einstellungen))
            push({ art: "einschraenkung", schwere: EINSCHRAENKUNG_BEWERTUNG.keineNacht.schwere, datum: d, ref: p.id, personId: p.id,
              titel: `Nachtdienst trotz Einschränkung — ${p.nachname}`,
              text: `${da.name} eingeteilt, obwohl keine Nachtdienste zugelassen sind` });
          if (ein.keinAlleindienst) {
            const mit = besetzung(m, d)[t.dienstId].personen.filter((x) => x.id !== p.id && !(x.einschraenkungen || {}).keinAlleindienst);
            if (mit.length === 0)
              push({ art: "einschraenkung", schwere: EINSCHRAENKUNG_BEWERTUNG.keinAlleindienst.schwere, datum: d, ref: p.id, personId: p.id,
                titel: `Alleindienst nicht zulässig — ${p.nachname}`,
                text: `${da.name}: keine weitere eingewiesene Person eingeteilt` });
          }
        }
      }
      /* Ohne Rohdaten kommt die Grenze neutral aus planungsregeln (S1).
         Wochenweise wie maxDiensteWoche (W14-4), damit KW 53 über den Jahreswechsel und Wochen mit freiem Montag geprüft werden. */
      const wNeutral = !ein.wiedereingliederung ? stundengrenzeAusRegeln(p.planungsregeln) : null;
      const w = ein.wiedereingliederung || wNeutral;
      if (w && w.von && w.bis) {
        for (let d = montag(von); d <= bis; d = addDays(d, 7)) {
          const wocheEnde = addDays(d, 6);
          const wVon = d < von ? von : d;
          const wBis = wocheEnde > bis ? bis : wocheEnde;
          if (!(w.von <= wBis && w.bis >= wVon)) continue;
          let std = 0;
          for (let i = 0; i < 7; i++) {
            const tag = addDays(d, i);
            const tt = tagVon(tag);
            if (!tt.dienstId) continue;
            const xx = daById.get(tt.dienstId);
            if (xx) std += dauerAm(tag, xx);
          }
          const gueltig = typeof w.maxStundenWoche === "number" && Number.isFinite(w.maxStundenWoche) && w.maxStundenWoche >= 0;
          if (!(gueltig && Number.isFinite(std) && std <= w.maxStundenWoche))
            push({ art: "einschraenkung", schwere: "warn", datum: w.von > wVon ? w.von : wVon, ref: p.id, personId: p.id, neutral: !!wNeutral,
              titel: wNeutral ? `Wochenstundengrenze überschritten — ${p.nachname}` : `Wiedereingliederung überschritten — ${p.nachname}`,
              text: gueltig
                ? `${n1(std)} h geplant, zulässig sind ${n1(w.maxStundenWoche)} h je Woche`
                : "Grenzwert der Wochenstundengrenze ungültig (nicht bewertbar)" });
        }
      }
      if (ein.maxDiensteWoche !== undefined && ein.maxDiensteWoche !== null) {
        const betrieblich = ein.maxDiensteWocheBetrieblich === true;
        const schw = betrieblich ? "warn" : EINSCHRAENKUNG_BEWERTUNG.maxDiensteWoche.schwere;
        if (typeof ein.maxDiensteWoche !== "number" || !Number.isInteger(ein.maxDiensteWoche) || ein.maxDiensteWoche < 1 || ein.maxDiensteWoche > 7) {
          push({ art: "einschraenkung", schwere: schw, datum: von, ref: `${p.id}|w`, personId: p.id,
            titel: `Höchstzahl Dienste je Woche nicht bewertbar — ${p.nachname}`,
            text: "Grenzwert für Dienste je Woche ungültig (nicht bewertbar; erlaubt: ganze Zahl 1 bis 7)" });
        } else {
          for (let d = montag(von); d <= bis; d = addDays(d, 7)) {
            let n = 0;
            for (let i = 0; i < 7; i++) if (tagVon(addDays(d, i)).dienstId) n++;
            if (n > ein.maxDiensteWoche)
              push({ art: "einschraenkung", schwere: schw, datum: d < von ? von : d, ref: `${p.id}|w`, personId: p.id,
                titel: `${n} Dienste in der Woche — ${p.nachname}`,
                text: betrieblich ? `betriebliche Höchstzahl ${ein.maxDiensteWoche} überschritten` : `vereinbart sind höchstens ${ein.maxDiensteWoche}` });
          }
        }
      }
      // Dienst mit abgelaufenem Pflichtnachweis (SI-03: am Schichtdatum d geprüft)
      for (const qid of (Array.isArray(p.qualifikationen) ? p.qualifikationen : [])) {
        const q = qualById.get(qid);
        if (!q || !q.nachweisPflicht) continue;
        let unterweisungGemeldet = false;
        for (let ti = 0; ti < fensterTage.length; ti += 1) {
          const d = fensterTage[ti];
          const t2 = tagVon(d);
          if (!t2.dienstId) continue;
          const da2 = daById.get(t2.dienstId);
          if (!da2 || !(da2.mindestQual || {})[qid]) continue;
          const st = nachweisStand(m, p, qid, d);
          if (st.stand === "abgelaufen") {
            push({ art: "nachweis", schwere: "danger", datum: d, ref: `${p.id}|${qid}`, personId: p.id,
              titel: `Nachweis abgelaufen — ${p.nachname}`,
              text: `${q.name} seit ${fKurz(st.ablauf)} ungültig, wird aber für ${da2.name} gezählt` });
            break;
          }
          if (!unterweisungGemeldet && st.unterweisung && (st.unterweisung.stand === "abgelaufen" || st.unterweisung.stand === "faellig")) {
            unterweisungGemeldet = true;
            const uwAbgelaufen = st.unterweisung.stand === "abgelaufen";
            push({ art: "nachweis", schwere: "warn", datum: d, ref: `${p.id}|${qid}|unterweisung`, personId: p.id,
              titel: `${uwAbgelaufen ? "Unterweisung abgelaufen" : "Unterweisung fällig"} — ${p.nachname}`,
              text: `${q.name}: Unterweisung${st.unterweisung.ablauf ? ` (${uwAbgelaufen ? "seit" : "bis"} ${fKurz(st.unterweisung.ablauf)})` : ""} — die unbefristete Grundausbildung bleibt davon unberührt.` });
          }
        }
      }
      /* Harte Sperre: eine zwingende Qualifikation gilt für jeden Dienst,
         nicht nur dort, wo sie als Mindestbesetzung genannt ist. */
      if (harteSperren.length) {
        for (const q of harteSperren) {
          for (let ti = 0; ti < fensterTage.length; ti += 1) {
            const d = fensterTage[ti];
            const t2 = tagVon(d);
            if (!t2.dienstId) continue;
            const da2 = daById.get(t2.dienstId);
            if (!da2 || da2.form === "ruf") continue;
            if (qualGueltig(m, p, q.id, d)) continue;
            const v = sperreWirkt(m, q, landFuerEinheit(m, einheitAm(p, d)));
            if (!v) continue;
            const st = nachweisStand(m, p, q.id, d);
            const woher = st.stand === "abgelaufen"
              ? `${q.name} ist seit ${fKurz(st.ablauf)} ungültig.`
              : `${q.name} liegt nicht vor.`;
            push({ art: "sperre", schwere: v.gesetzlich ? "danger" : "warn",
              datum: d, ref: `${p.id}|${q.id}`, personId: p.id,
              titel: `Einsatz ohne ${q.name} — ${p.nachname}`,
              text: `${woher} Der Einsatz am ${fKurz(d)} ist ${v.wort}`
                + (v.gesetzlich ? "." : ` — ${v.label}, kein gesetzliches Verbot.`),
              quelle: q.grundlage || null, ebene: v.ebene });
            break;
          }
        }
      }
      /* § 34a GewO (nur wirksam mit einstellungen.s34a.aktiv): Bewachungsaufgabe ohne Nachweis — je Person der erste Tag. */
      if (s34aAn) for (let ti = 0; ti < fensterTage.length; ti += 1) {
        const d = fensterTage[ti];
        const t2 = tagVon(d);
        const da2 = t2.dienstId && daById.get(t2.dienstId);
        const f = da2 && s34aFehlt(m, p, da2, (qid) => qualGueltigAm(m, p, qid, d));
        if (!f) continue;
        push({ art: "sperre", schwere: "danger", datum: d, ref: `${p.id}|s34a`, personId: p.id,
          titel: `Bewachungsaufgabe ohne Nachweis nach § 34a GewO — ${p.nachname}`,
          text: `${da2.name} am ${fKurz(d)}: es fehlt ${f.fehlt.join("; ")}${f.offen ? ". Die Dienstart ist noch nicht eingeordnet und gilt als Bewachungsaufgabe" : ""}.`,
          quelle: "§ 34a Abs. 1a GewO", ebene: "bund" });
        break;
      }
      const pAbs = absMap.get(p.id);
      if (pAbs && pAbs.length > 1) {
        const l = pAbs.filter((a) => a.bis >= von && a.von <= bis);
        for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++)
          if (l[i].von <= l[j].bis && l[j].von <= l[i].bis)
            push({ art: "ueberlappung", schwere: "danger", datum: l[j].von > von ? l[j].von : von, ref: `${p.id}|${i}|${j}`, personId: p.id,
              titel: `Überlappende Abwesenheiten — ${p.nachname}`,
              text: `${abwArt(l[i].art).label} und ${abwArt(l[j].art).label} überschneiden sich` });
      }
      /* Geteilter Dienst ohne wirkendes Modul (W13 M-1 c): ein Hinweis je Person und Zeitraum, nicht je Tag. */
      if (hatGeteilteDA) {
        const gi = geteiltInaktivZusammenfassung(m, p, von, bis, (_x, t) => tagVon(t).dienstId || null);
        if (gi) push({ art: "geteilt", schwere: "info", datum: gi.erster, ref: `${p.id}|geteilt`, personId: p.id,
          titel: `Geteilter Dienst ohne wirkendes Modul — ${p.nachname}`, text: gi.text });
      }
      /* Höchstspanne geteilter Dienste (W251): derselbe Befund wie bei der Einteilung, Hinweis, nie Sperre; nur bei wirkendem
         Modul. Überschreitungen je Tag, „nicht geprüft“ einmal je Person und Zeitraum. */
      if (hatGeteilteDA) {
        let spanneOffen = false;
        for (let ti = 0; ti < fensterTage.length; ti += 1) {
          const d = fensterTage[ti];
          const tz = hatEingefroren(p, d) !== undefined ? istTag(m, p, d) : null;
          let da = null;
          if (tz) da = tz.da && !tz.da.ungeplant ? tz.da : null;
          else {
            const t = tagVon(d);
            if (!t.abwesenheit && t.dienstId) da = daById.get(t.dienstId);
          }
          const roh = da && geteiltSpanneBefund(m, da, d, { auswerten: pruefeRegel });
          if (!roh || (roh.offen && spanneOffen)) continue;
          if (roh.offen) spanneOffen = true;
          const b = regelwertAnwenden(m, roh, d);
          push({ art: "geteilt", schwere: b.stufe === "achtung" ? "warn" : "info", datum: d, ref: `${p.id}|spanne`, personId: p.id,
            titel: `Höchstspanne ${roh.offen ? "nicht geprüft" : "überschritten"} — ${p.nachname}`, text: `${da.name}: ${b.text}`,
            quelle: roh.offen ? null : roh.quelle, ebene: "betrieb" });
        }
      }
      /* Höchstarbeitszeit je Woche einschließlich Bereitschaft (E-3, W20): nur bei wirkendem Modul und eingetragener Grenze mit
         Grundlage; Hinweis, nie Sperre. Wochen mit Bereitschaftseintrag der Person, die den Zeitraum berühren; reguläre Dienste
         (ohne Rufbereitschaft) der Woche zählen mit. */
      if (bereitschaftPersonen.has(String(p.id))) {
        const regulaerTag = (_pid, tag) => {
          const tt = tagVon(tag);
          if (!tt.dienstId) return 0;
          const xx = daById.get(tt.dienstId);
          return xx && !ruhezeitAusgenommen(xx) ? Math.round(dauerAm(tag, xx) * 60) : 0;
        };
        const regulaer = (_pid, mo) => { let min = 0;
          for (let i = 0; i < 7; i++) min += regulaerTag(_pid, addDays(mo, i));
          return min; };
        for (const w of bereitschaftWochenBefunde(m, { personId: String(p.id), von, bis, regulaerMinuten: regulaer, regulaerTagMinuten: regulaerTag, index: bIndex })) {
          const b = regelwertAnwenden(m, w.befund, w.montag);
          push({ art: "bereitschaft", schwere: b.stufe === "achtung" ? "warn" : "info", datum: w.montag < von ? von : w.montag,
            ref: w.ausgleichsOffen ? `${p.id}|bereit-ausgleich|${w.montag}` : `${p.id}|bereit|${w.montag}`, personId: p.id,
            titel: w.ausgleichsOffen ? `Ausgleichszeitraum nicht angewendet — ${p.nachname}`
              : `Höchstarbeitszeit ${w.zustand === "offen" ? "nicht geprüft" : "überschritten"} — ${p.nachname}`, text: b.text,
            quelle: w.zustand === "offen" ? null : w.befund.quelle, ebene: "betrieb" });
        }
        /* Ruhezeit nach Inanspruchnahme (R4, W20-A2): betrieblich konfigurierbarer Hinweis (0 = aus), nie Sperre. */
        const dienstStart = (tag) => {
          const tt = tagVon(tag);
          if (tt.abwesenheit || !tt.dienstId) return null;
          const xx = daById.get(tt.dienstId);
          return xx && xx.form !== "ruf" && typeof xx.start === "string" ? xx.start : null;
        };
        for (const r of bereitschaftRuheBefunde(m, { personId: String(p.id), von, bis, dienstStart, index: bIndex })) {
          push({ art: "bereitschaft", schwere: "info", datum: r.tag, ref: `${p.id}|bereit-ruhe|${r.tag}`, personId: p.id,
            titel: `Ruhezeit nach Inanspruchnahme unterschritten — ${p.nachname}`, text: r.text,
            quelle: null, ebene: "betrieb" });
        }
      }
      if (!hatPosten) cPlan.ptag.delete(p);
    }
    /* --- Besondere Personengruppen ---

       Jugendliche, Schwangere und Stillende, schwerbehinderte Menschen. Drei
       Fälle, in denen ein Plan unzulässig ist, der für alle anderen in
       Ordnung wäre — und alle drei sind in Pflege und Sicherheit alltäglich.

       Die Regeln stehen in src/regelwerk.js und sind dort geprüft; hier
       werden sie nur auf den Plan angewendet. */
    /* Drei Wege, nie zwei zugleich (Commit S1):
       - Rohdaten (Planung, Leitung): schutzBefunde, mit Fundstelle;
       - Einsatzregeln (Schichtverantwortung, Bereich und Pool): regelBefunde,
         neutral — ohne Diagnose, ohne Gesetz;
       - die Sicht erwartet Einsatzregeln, sie fehlen: Die Prüfung ist nicht
         möglich, und das sperrt (fail-closed). Eine Person ohne Daten ist
         nicht frei planbar. */
    for (const p of m.personen) {
      if (!imDienst(p, von) && !imDienst(p, bis)) continue;
      const abgeleitet = Array.isArray(p.planungsregeln);
      const erwartet = p.sichtbereich === "bereich" || p.sichtbereich === "pool";
      if (!abgeleitet && !erwartet) {
        /* Ohne Merkmal und mit bekanntem Alter ab 18 gibt es nichts zu prüfen —
           das spart bei einem Betrieb ohne Jugendliche und ohne Mutterschutz
           den ganzen Durchlauf. Ein unbekanntes Alter (Geburtsdatum fehlt oder
           ungültig) überspringt die Prüfung nicht: Es wird einmal je Person als
           „nicht bewertbar" gemeldet (Kette A). */
        const alterHeute = alterFuerPerson(p, bis);
        if (!p.mutterschutz && !p.schwerbehindert && alterHeute !== null && alterHeute >= 18) continue;
      }
      if (abgeleitet && !p.planungsregeln.some((x) => x && x.regel !== "stundengrenzeWoche")) continue;
      let datenGemeldet = false;

      for (let d = von; d <= bis; d = addDays(d, 1)) {
        const t = personTag(m, p, d);
        if (t.abwesenheit || !t.dienstId) continue;
        const da = daById.get(t.dienstId);
        if (!da) continue;
        /* Die eine Schutzprüfung (schutzEinsatz), wie im Warndialog. */
        for (const b of schutzEinsatz(p, da, d, m.einstellungen)) {
          if (b.offen) { if (datenGemeldet) continue; datenGemeldet = true; }
          push({ art: "schutz", schwere: b.schwere, datum: d,
            ref: `${p.id}|${b.regel}`, personId: p.id, neutral: b.neutral,
            titel: b.regel === "pruefungNichtMoeglich" ? `Schutzprüfung nicht möglich — ${p.nachname}`
              : b.neutral ? `Einsatzregel verletzt — ${p.nachname}` : `${b.regel} — ${p.nachname}`,
            text: `${b.text} Eingeteilt ist ${da.name} am ${fKurz(d).replace(/\.$/, "")}.` });
        }
      }
    }

    /* --- Die Regeln selbst, nicht der Plan ---

       Eine Sperre ohne Grundlage ist keine Rechtsdurchsetzung, sondern eine
       Behauptung. Und eine tätigkeitsabhängige Anforderung, die pauschal
       jeden Dienst sperrt, ist genau der Fehler, den § 34a GewO nicht
       hergibt — dort unterscheidet das Gesetz nach Tätigkeiten, und wer das
       einebnet, sperrt Menschen von Diensten aus, die sie ausüben dürfen.

       Der Befund hängt am ersten Tag des Zeitraums: Er gilt für den Betrieb,
       nicht für einen Tag. */
    for (const q of Array.isArray(m.qualifikationen) ? m.qualifikationen : []) {
      for (const mangel of regelMaengel(q)) {
        push({ art: "regelsatz", schwere: mangel.schwere, datum: von, ref: `q|${q.id}|${mangel.art}`,
          titel: `Regel prüfen: ${q.name}`, text: mangel.text });
      }
    }

    const maxUrlaub = m && m.einstellungen ? m.einstellungen.maxUrlaubJeEinheit : undefined;
    if (maxUrlaub !== undefined && (typeof maxUrlaub !== "number" || !Number.isInteger(maxUrlaub) || maxUrlaub < 0)) {
      push({ art: "urlaub", schwere: "warn", datum: von, ref: "einstellungen|maxUrlaubJeEinheit",
        titel: "Urlaubsobergrenze nicht bewertbar",
        text: "Die Einstellung „maxUrlaubJeEinheit“ ist ungültig (erlaubt: ganze Zahl ab 0)." });
    } else if (maxUrlaub !== undefined) {
      const personenMitAbw = m.personen.filter((p) => absMap.has(p.id));
      for (let ti = 0; ti < fensterTage.length; ti += 1) {
        const d = fensterTage[ti];
        const urlaubJeEinheit = new Map();
        for (let pi = 0; pi < personenMitAbw.length; pi += 1) {
          const p = personenMitAbw[pi];
          if (!imDienst(p, d)) continue;
          const abw = abwesenheitAm(m, p.id, d);
          if (abw && abw.art === "urlaub") {
            const eid = einheitAm(p, d);
            urlaubJeEinheit.set(eid, (urlaubJeEinheit.get(eid) || 0) + 1);
          }
        }
        for (const e of m.einheiten) {
          const n = urlaubJeEinheit.get(e.id) || 0;
          if (n > maxUrlaub)
            push({ art: "urlaub", schwere: "warn", datum: d, ref: e.id, titel: `${e.name}: ${n} gleichzeitig im Urlaub`,
              text: `Obergrenze ${maxUrlaub}` });
        }
      }
    }
    /* Aktivierte Branchenregelwerke (BT-3): rein hinweisgebend, nur für offene Monate; 0 Overhead ohne Snapshot. */
    if (hatAktivierteBranchenregelwerke(m)) {
      const tarifMonate = new Set();
      for (let ti = 0; ti < fensterTage.length; ti += 1) {
        const tag = fensterTage[ti];
        const ym = tag.slice(0, 7);
        if (tarifMonate.has(ym) || hatFreezeIn.get(ym)) continue;
        tarifMonate.add(ym);
        const tr = ermittleAktiveTarifRegelgruppen(m, tag);
        if (!tr.ok || tr.rueckwirkungBlockiert) continue;
        for (const ag of tr.ausgeschlosseneGruppen) {
          push({
            art: "tarifregelwerk",
            schwere: "info",
            datum: tag,
            ref: `${ag.regelwerkId}|${ag.gruppe}|${ag.grund}`,
            titel: `Tarifgruppe nicht aktiv angewendet (${ag.gruppe})`,
            text: ag.hinweis,
          });
        }
        for (const ah of tr.auslaufHinweise) {
          push({
            art: "tarifregelwerk",
            schwere: "info",
            datum: tag,
            ref: `${ah.regelwerkId}|auslauf|${ah.pfad}`,
            titel: ah.status === "abgelaufen" ? "Tarifstand abgelaufen" : `Tarifstand läuft in ${ah.tageBisAblauf} Tagen ab`,
            text: `${ah.pfad} gilt bis ${ah.gueltigBis}.`,
          });
        }
      }
    }
    out.sort((a, b) => a.datum === b.datum ? (a.schwere === b.schwere ? 0 : a.schwere === "danger" ? -1 : 1) : (a.datum < b.datum ? -1 : 1));
    return out;
  });
}
/* --- Nachtdienste in Folge und § 11 ArbZG je Person (WP-I5/I7, Betreiberentscheidung 26.11. Variante A) ---

   Aus pruefen herausgelöst, Rechnung und Texte unverändert: pruefen ruft sie an derselben Stelle, der Planungsassistent und der
   Planer (planbefundeNeu, einsatz.mjs) vergleichen damit den Stand vor und nach einer Einteilung. Eine Implementierung. */

/** Zählt dieser Dienst für „Nachtdienste in Folge“ (Nachtanteil mindestens die Schwelle des Betriebs)? Ohne Dienstart: nein. */
export const istNachtdienst = (m, da) => !!da && nachtAnteil(da, m.einstellungen) >= nachtschwelle(m.einstellungen);

/**
 * Nachtdienste in Folge (betriebliche Grenze `maxNachtFolge`, Regelregister AZ-NACHTFOLGE-01): je Lauf der Tag, an dem er die Grenze
 * überschreitet, wenn er in `von` … `bis` liegt. Gezählt wird ab `vor` (pruefen: zehn Tage vor `von`); ein Dienst ohne Nachtanteil über
 * der Schwelle oder ein dienstfreier Tag beendet den Lauf.
 */
export function nachtfolgeBefunde(m, p, von, bis, vor = addDays(von, -10), tagVon = (d) => personTag(m, p, d)) {
  const out = [];
  const mnfLage = maxNachtFolgeLage(m && m.einstellungen ? m.einstellungen.maxNachtFolge : undefined);
  if (!mnfLage.gueltig) {
    return [{ art: "nachtfolge", schwere: "warn", datum: von, ref: `${p.id}|nachtfolge`, personId: p.id,
      titel: `Nachtdienste in Folge nicht bewertbar — ${p.nachname}`, text: mnfLage.hinweis }];
  }
  const daById = daByIdFuer(m);
  const nachtCache = new Map();
  const grenze = /** @type {number} */ (mnfLage.wert);
  const bisPlus2 = addDays(bis, 2);
  let nl = 0;
  for (let d = vor; d <= bisPlus2; d = addDays(d, 1)) {
    const t = tagVon(d);
    if (t.dienstId) {
      let istNacht = nachtCache.get(t.dienstId);
      if (istNacht === undefined) {
        istNacht = istNachtdienst(m, daById.get(t.dienstId));
        nachtCache.set(t.dienstId, istNacht);
      }
      nl = istNacht ? nl + 1 : 0;
      if (nl === grenze + 1 && d >= von && d <= bis)
        out.push({ art: "nachtfolge", schwere: "warn", datum: d, ref: p.id, personId: p.id,
          titel: `${nl} Nachtdienste in Folge — ${p.nachname}`, text: `Grenzwert ${grenze}` });
    } else nl = 0;
  }
  return out;
}

/** Arbeitet die Person an diesem Tag im Sinne von § 11 ArbZG (Dienst, nicht abwesend, keine Rufbereitschaft)? Zwischenspeicher je Aufruf. */
export function sonntagsArbeit(m, p, tagVon = (d) => personTag(m, p, d)) {
  const ARBEITET = new Map();
  const daById = daByIdFuer(m);
  return (d) => {
    if (ARBEITET.has(d)) return ARBEITET.get(d);
    const t = tagVon(d);
    const da = t.dienstId ? daById.get(t.dienstId) : null;
    const v = !t.abwesenheit && !!da && da.form !== "ruf";
    ARBEITET.set(d, v);
    return v;
  };
}

/**
 * § 11 Abs. 3 ArbZG: Sonn- und Feiertagsdienste in `von` … `bis` ohne zugeordneten Ersatzruhetag. Zugeordnet wird über den Zeitraum
 * hinaus (je Seite 56 Tage, die längere Frist); gemeldet nur, was mit dem ganzen Fenster beurteilt ist.
 */
export function ersatzruheBefunde(m, p, von, bis, arbeitet = undefined) {
  const eigenerArbeitet = arbeitet === undefined;
  const cPlan = eigenerArbeitet ? cache(m) : null;
  const hattePtag = eigenerArbeitet && p && typeof p === "object" ? cPlan.ptag.has(p) : true;
  const out = [];
  const RAND = 56;                       // die längere Frist, § 11 Abs. 3 Satz 2
  const weitVon = addDays(von, -RAND), weitBis = addDays(bis, RAND);
  const einLand = memo(m, "erEinLand", () => {
    const l0 = m && m.bundesland;
    if (!Array.isArray(m && m.standorte) || m.standorte.length === 0) return l0;
    for (const s of m.standorte) if (s && s.bundesland && s.bundesland !== l0) return null;
    return l0;
  });
  const hatPosten = eigenerArbeitet
    ? memo(m, "erHatPosten", () => Array.isArray(m && m.dienstarten) && m.dienstarten.some((x) => x && x.posten && x.quelle))
    : false;
  try {
    let zielLand = einLand;
    if (!zielLand && p) {
      let pLand = landFuerEinheit(m, einheitAm(p, weitVon));
      if (pLand && Array.isArray(p.zugehoerigkeit)) {
        for (let i = 0; i < p.zugehoerigkeit.length; i += 1) {
          const z = p.zugehoerigkeit[i];
          if (!z || typeof z !== "object") continue;
          const ab = z.ab ? String(z.ab).trim() : "";
          if (ab && ab > weitVon && ab <= weitBis) {
            if (landFuerEinheit(m, z.einheitId) !== pLand) { pLand = null; break; }
          }
        }
      }
      zielLand = pLand;
    }
    let istFei;
    let istFeiNr;
    if (zielLand) {
      const y1 = (weitVon.charCodeAt(0) - 48) * 1000 + (weitVon.charCodeAt(1) - 48) * 100 + (weitVon.charCodeAt(2) - 48) * 10 + (weitVon.charCodeAt(3) - 48);
      const y2 = (weitBis.charCodeAt(0) - 48) * 1000 + (weitBis.charCodeAt(1) - 48) * 100 + (weitBis.charCodeAt(2) - 48) * 10 + (weitBis.charCodeAt(3) - 48);
      const ft1 = feiertage(y1, zielLand);
      const feiNrSet = (y, ft) => memo(m, `erFeiNr|${zielLand}|${y}`, () => {
        const s = new Set();
        for (const k of Object.keys(ft)) s.add(tagNr(k));
        return s;
      });
      if (y1 === y2) {
        const s1 = feiNrSet(y1, ft1);
        istFei = (d) => !!ft1[d];
        istFeiNr = (nr) => s1.has(nr);
      } else if (y2 === y1 + 1) {
        const ft2 = feiertage(y2, zielLand);
        const y1Str = String(y1);
        const s1 = feiNrSet(y1, ft1);
        const s2 = feiNrSet(y2, ft2);
        istFei = (d) => (d.startsWith(y1Str) ? !!ft1[d] : !!ft2[d]);
        istFeiNr = (nr) => s1.has(nr) || s2.has(nr);
      } else if (Number.isInteger(y1) && Number.isInteger(y2) && y2 >= y1 && y2 - y1 <= 200) {
        const ftByJahr = new Map();
        for (let y = y1; y <= y2; y++) ftByJahr.set(y, feiertage(y, zielLand));
        istFei = (d) => {
          const y = (d.charCodeAt(0) - 48) * 1000 + (d.charCodeAt(1) - 48) * 100 + (d.charCodeAt(2) - 48) * 10 + (d.charCodeAt(3) - 48);
          const ft = ftByJahr.get(y);
          return ft ? !!ft[d] : !!feiertagFuer(m, d, p);
        };
      } else {
        istFei = (d) => !!feiertagFuer(m, d, p);
      }
    } else {
      istFei = (d) => !!feiertagFuer(m, d, p);
    }
    let arbeitFn = arbeitet;
    if (eigenerArbeitet) {
      const nWeitVon = tagNr(weitVon);
      const nWeitBis = tagNr(weitBis);
      const nutztScratch = Number.isInteger(nWeitVon) && Number.isInteger(nWeitBis) && nWeitBis >= nWeitVon && nWeitBis - nWeitVon + 1 <= 4000;
      if (nutztScratch) {
        const daById = daByIdFuer(m);
        arbeitFn = (d) => {
          const t = personTag(m, p, d);
          const da = t.dienstId ? daById.get(t.dienstId) : null;
          return !t.abwesenheit && !!da && da.form !== "ruf";
        };
      } else {
        arbeitFn = sonntagsArbeit(m, p);
      }
    }
    const hatDienstNr = typeof /** @type {any} */ (arbeitFn).nr === "function" ? /** @type {any} */ (arbeitFn).nr : undefined;
    const er = hatDienstNr || istFeiNr
      ? ersatzruhetage(arbeitFn, istFei, weitVon, weitBis, { hatDienstNr, istFeiertagNr: istFeiNr })
      : ersatzruhetage(arbeitFn, istFei, weitVon, weitBis);
    for (const o of er.offen) {
      if (o.datum < von || o.datum > bis) continue;
      /* Nur melden, wenn das ganze Fenster betrachtet wurde. */
      if (addDays(o.datum, -(o.frist - 1)) < weitVon) continue;
      if (addDays(o.datum, o.frist - 1) > weitBis) continue;
      out.push({ art: "ersatzruhe", schwere: "warn", datum: o.datum, ref: `${p.id}|er`, personId: p.id,
        titel: `Ersatzruhetag fehlt — ${p.nachname}`,
        text: o.art === "sonntag"
          ? `Dienst am Sonntag, ${fKurz(o.datum)}. Innerhalb von zwei Wochen steht kein freier Werktag zur Verfügung.`
          : `Dienst am Feiertag, ${fKurz(o.datum)}. Innerhalb von acht Wochen steht kein freier Werktag zur Verfügung.` });
    }
    return out;
  } finally {
    if (eigenerArbeitet && !hattePtag && !hatPosten) cPlan.ptag.delete(p);
  }
}

/**
 * Ersatzruhe-Befunde in `von` … `bis`, gerechnet je Kalendermonat (Rechnung der Monatsansicht: ersatzruheBefunde Monatsanfang …
 * Monatsende) und auf den Zeitraum gefiltert. Die Zuordnung der Ersatzruhetage ist gierig und hängt am Fenster; mit demselben Schnitt
 * wie die Monatsansicht sagt jede Ansicht (14-Tage-Lagebild, Startseite, freie Zeiträume) für einen Tag dasselbe wie der Monat, und die
 * Prüfung des Planungsassistenten (planbefundeNeu, je Monatsansicht) deckt sie mit ab. Für einen ganzen Monat gleich ersatzruheBefunde.
 */
export function ersatzruheMonatsweise(m, p, von, bis, arbeitet = sonntagsArbeit(m, p)) {
  const out = [];
  for (let f = `${von.slice(0, 7)}-01`, n = 0; f <= bis && n < 1200; n++) {
    const naechster = Number(f.slice(5, 7)) === 12 ? `${Number(f.slice(0, 4)) + 1}-01-01` : `${f.slice(0, 5)}${String(Number(f.slice(5, 7)) + 1).padStart(2, "0")}-01`;
    for (const b of ersatzruheBefunde(m, p, f, addDays(naechster, -1), arbeitet)) if (b.datum >= von && b.datum <= bis) out.push(b);
    f = naechster;
  }
  return out;
}

/**
 * § 11 Abs. 1 ArbZG, Jahresbilanz am letzten Sonntag jedes von `von` … `bis` abgedeckten Kalenderjahrs (Sonntage danach zählen als
 * noch offen): `befund` bei „unterschritten“ (danger, selbst mit allen offenen Sonntagen keine 15) oder „knapp“ (warn), sonst null;
 * ohne Sonntag im Zeitraum `letzterSo` null. Umfasst der Zeitraum Sonntage in mehreren Kalenderjahren, enthält `befunde` alle Befunde
 * chronologisch je Kalenderjahr (und `befund` den letzten davon oder null).
 */
function sonntagsfreiJahrBefund(p, letzterSo, arbeitet) {
  const jahr = Number(letzterSo.slice(0, 4));
  const fs = freieSonntage(arbeitet, jahr, letzterSo);
  if (!(fs.verletzt || fs.knapp)) return null;
  return { art: "sonntagsfrei", schwere: fs.verletzt ? "danger" : "warn",
    datum: letzterSo, ref: `${p.id}|so${jahr}`, personId: p.id,
    titel: `Freie Sonntage ${fs.verletzt ? "unterschritten" : "knapp"} — ${p.nachname}`,
    text: fs.verletzt
      ? `${fs.frei} frei, ${fs.gearbeitet} gearbeitet. Selbst mit allen ${fs.offen} noch offenen Sonntagen sind ${FREIE_SONNTAGE_MIN} nicht mehr erreichbar.`
      : `${fs.frei} von ${FREIE_SONNTAGE_MIN} bisher frei, ${fs.offen} Sonntage stehen noch offen.` };
}

export function sonntagsfreiBefund(m, p, von, bis, arbeitet = sonntagsArbeit(m, p)) {
  /* Die Jahresbilanz nach Absatz 1 ist kein Tagesereignis. Sie hängt am
     letzten Sonntag jedes Kalenderjahrs im geprüften Zeitraum, damit sie
     überhaupt irgendwo erscheint — und sie meldet erst dann einen Verstoß,
     wenn selbst alle noch offenen Sonntage die fünfzehn nicht mehr retten. */
  const letzteJeJahr = [];
  const nVon = typeof von === "string" && von.length === 10 ? tagNr(von) : NaN;
  const nBis = typeof bis === "string" && bis.length === 10 ? tagNr(bis) : NaN;
  if (Number.isInteger(nVon) && Number.isInteger(nBis) && tagAus(nVon) === von && tagAus(nBis) === bis) {
    if (nVon <= nBis) {
      const yVon = Number(von.slice(0, 4));
      const yBis = Number(bis.slice(0, 4));
      for (let y = yVon; y <= yBis; y++) {
        const segVon = y === yVon ? nVon : tagNr(`${y}-01-01`);
        const segBis = y === yBis ? nBis : tagNr(`${y}-12-31`);
        const wBis = (((segBis + 3) % 7) + 7) % 7;
        const cand = segBis - ((wBis + 1) % 7);
        if (cand >= segVon) letzteJeJahr.push(tagAus(cand));
      }
    }
  } else {
    let letzter = null;
    for (let d = von; d <= bis; d = addDays(d, 1)) {
      if (dow(d) === 6) {
        if (letzter && letzter.slice(0, 4) !== d.slice(0, 4)) letzteJeJahr.push(letzter);
        letzter = d;
      }
    }
    if (letzter) letzteJeJahr.push(letzter);
  }
  if (!letzteJeJahr.length) return { letzterSo: null, befund: null };
  if (letzteJeJahr.length === 1) {
    const letzterSo = letzteJeJahr[0];
    return { letzterSo, befund: sonntagsfreiJahrBefund(p, letzterSo, arbeitet) };
  }
  const letzterSo = letzteJeJahr[letzteJeJahr.length - 1];
  const befunde = [];
  for (const soTag of letzteJeJahr) {
    const b = sonntagsfreiJahrBefund(p, soTag, arbeitet);
    if (b) befunde.push(b);
  }
  return { letzterSo, befund: befunde.length ? befunde[befunde.length - 1] : null, befunde };
}

/**
 * Wie schwer eine Einschränkung an der Person wiegt — für Planprüfung
 * (pruefen: schwere) und Einteilung (hindernisBefunde: stufe) aus derselben
 * Quelle: der Spalte `sperrt` im Befundkatalog (SPERR_REGELN, WP-11). Bis
 * dahin meldete die Planprüfung „keine Nacht" als Verstoß (danger), der
 * Warndialog nur „Achtung" zum Wegklicken, und die Höchstzahl Dienste je
 * Woche war hier „warn", im Dialog „recht". Bis zur Fachentscheidung gilt
 * die strenge Variante (Review H1): alle drei sperren.
 */
export const EINSCHRAENKUNG_BEWERTUNG = Object.fromEntries(["keineNacht", "keinAlleindienst", "maxDiensteWoche"]
  .map((k) => [k, sperrtArt(k) ? { stufe: "recht", schwere: "danger" } : { stufe: "achtung", schwere: "warn" }]));
export function fachkraftLage(m, datum, dienstId) {
  if (!kann(m, "fachkraftquote")) return null;
  const da = m.dienstarten.find((x) => x.id === dienstId);
  if (!da || da.fachkraftQuote === undefined || da.fachkraftQuote === null || da.fachkraftQuote === 0) return null;
  if (typeof da.fachkraftQuote !== "number" || !Number.isFinite(da.fachkraftQuote) || da.fachkraftQuote < 0 || da.fachkraftQuote > 1) {
    const b0 = besetzung(m, datum)[dienstId];
    const gesamt = b0 ? b0.anzahl : 0;
    return { fk: 0, gesamt, ist: 0, soll: 0, noetig: 0, fehlt: 0, erfuellt: false, ungueltig: true };
  }
  const b = besetzung(m, datum)[dienstId];
  const fkQuals = m.qualifikationen.filter((q) => q.fachkraft).map((q) => q.id);
  if (!fkQuals.length) return null;
  const fk = b.personen.filter((p) => fkQuals.some((q) => qualGueltig(m, p, q, datum))).length;
  const ist = b.anzahl > 0 ? fk / b.anzahl : 0;
  const noetig = b.anzahl > 0 ? Math.ceil(b.anzahl * da.fachkraftQuote - 1e-12) : 0;
  return { fk, gesamt: b.anzahl, ist: Math.round(ist * 100), soll: Math.round(da.fachkraftQuote * 100),
    noetig, fehlt: Math.max(0, noetig - fk), erfuellt: fk >= noetig };
}

/**
 * Dienstarten, an denen die Fachkraftquote WIRKT (Planer): Map Kennung → { quote, quals }. Leer, wenn das Modul nicht wirkt (`kann`), keine
 * Qualifikation als Fachkraft gekennzeichnet ist oder keine Dienstart eine gültige Quote trägt — dann rechnet der Planer wie ohne Quote.
 * Dieselbe Rechnung wie fachkraftLage (nur einmal je Betrieb statt je Tag und Dienst); eine ungültige Quote (außerhalb 0 bis 1) wirkt nicht,
 * archivierte Dienstarten bietet der Planer nicht an.
 * @param {any} m @returns {Map<any, { quote: number, quals: string[] }>}
 */
export function fachkraftQuoteDienste(m) {
  const aus = new Map();
  if (!m || !Array.isArray(m.dienstarten) || !Array.isArray(m.qualifikationen) || !kann(m, "fachkraftquote")) return aus;
  const quals = m.qualifikationen.filter((q) => q && q.fachkraft).map((q) => q.id);
  if (!quals.length) return aus;
  for (const da of m.dienstarten) {
    if (da && da.archiviert !== true && typeof da.fachkraftQuote === "number" && Number.isFinite(da.fachkraftQuote) && da.fachkraftQuote > 0 && da.fachkraftQuote <= 1) aus.set(da.id, { quote: da.fachkraftQuote, quals });
  }
  return aus;
}
/** Ist die Person Fachkraft im Sinne der Quote (gültige Nachweise einer gekennzeichneten Qualifikation)? @param {any} m @param {any} p @param {{ quals: string[] }} info @param {string} [tag] */
export const istFachkraftQuote = (m, p, info, tag) => info.quals.some((q) => qualGueltig(m, p, q, tag));
/**
 * Wie viele Fachkräfte der Besetzung `b` (Eintrag aus besetzung) zur Quote fehlen; 0 ohne wirkende Quote. Rechnung wie fachkraftLage
 * (noetig = aufrunden(Besetzung × Quote)).
 * @param {any} m @param {any} b @param {{ quote: number, quals: string[] } | undefined} info @param {string} [tag]
 */
export function fachkraftQuoteLuecke(m, b, info, tag) {
  if (!info || !b) return 0;
  const fk = b.personen.filter((p) => istFachkraftQuote(m, p, info, tag)).length;
  const noetig = b.anzahl > 0 ? Math.ceil(b.anzahl * info.quote - 1e-12) : 0;
  return Math.max(0, noetig - fk);
}
