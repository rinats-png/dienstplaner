/* WP-39: Aktionen aus dem Aktionsobjekt `akt` in src/App.jsx (AppInnen), Text unveraendert.
   Der Kontext k kommt aus AppInnen (useMemo von akt) und traegt dieselben Werte wie vorher der Abschluss. */
import { ruhezeitVermerk } from "../../../server/lib/ruhezeit-freigabe.mjs";
import { einheitAm, einheitDienst, imDienst, imDienstZeitraum, schichtfolgeAm, schichtfolgeOffen, planDienst } from "../../../server/lib/fachpruefung.mjs";
import { neuVergebenText, NEU_VERGEBEN_LEITUNG } from "../../lib/zugangstexte.js";
import { anBereichErlaubt, befundeFuerEinteilung, darfEinheit, vorlauf, istFreigegeben, personTag, schutzSperre, abwesenheitAm, bestaetigungVermerken, abwArt, abwesenheitTagAufheben, freigabeStand, planAbbild, planstaendeBegrenzen, EXPORT_STAND, lohnexportRueckfrage, ungepruefteIstZeiten, VORLAGEN, genehmigungsStand, antragUmsetzen, eintrittPruefen, eintrittUebernehmen, eintrittVerlegung } from "../../lib/fachlogik.js";
import { uid, zweiterZeiten } from "../../lib/format.js";
import { REGELSTAND, addDays } from "../../regelwerk.js";
import { baueMitteilung } from "../../lib/zustellung.js";
import { fKurz, heute, MON } from "../../lib/datum.js";
import { bestaetigeDialog, rueckfrageVerfuegbar, mitBestaetigung } from "../../ui/rueckfrage.jsx";
import * as SP from "../../speicher.js";
import { sofortOderKlassisch, sofortwegFuer, betriebDer } from "../../lib/sofortweg.js";
import { genehmigungVeraltet, abwesenheitHinweis, eintragHinweis, bewusstBestaetigt } from "../../lib/veraltet.js";
import { einsatzBeantworten, zelleSetzen, entwurfswegFuer, eigenesSpeichernAbschliessen, FOLGE_MEHRFACH } from "../../lib/entwurfsweg.js";
import { einteilungenImZeitraum, mitFreigabeSchreiben, vorGestern, HINDERNIS_TEXT } from "../../lib/abwesenheit-einteilungen.js";
import { korrekturMeldung } from "../../ansichten/korrekturen.jsx";
import { planMitteilungFehlertext } from "../../ansichten/nachrichten.jsx";
import { austrittWertFehler, austrittWeitZurueck } from "../../../server/lib/austritt.mjs";
import { aktuellerBeginn } from "../../../server/lib/beschaeftigung.mjs";
import { monatText, monatAbgeschlossen } from "../../../server/lib/monatsabschluss.mjs";
import { klaerungenImMonat, KLAERUNGSFRIST_HINWEIS_LOHN } from "../../../server/lib/korrektur-klaerungsfrist.mjs";

import { nurKorrekturGrund, bestaetigungsGrund } from "../../istdaten.js";
import { PRUEFSTAND } from "../../../server/lib/pruefstand.mjs";
import { rollenName } from "../../lib/rollen.js";
import { krankSchrittErlaubt, KRANK_HINWEIS_TITEL, KRANK_HINWEIS_TEXT } from "../../../server/lib/krankmeldung.mjs";
import { darf, krankRolle } from "../../lib/berechtigung.js";
import { mitModellen, mitZuordnungen, mitFassungen, modelleMitDienstart, darfSchichtmodelle } from "../../lib/schichtmodelle-pflege.js";
import { schichtmodellPflegeAn } from "../../lib/schichtmodell-schalter.js";
import { nurVergangenVerwendet } from "../../lib/dienstart-archiv.js";
import { darfHoechstzahlUeberschreiten } from "../../../server/lib/bestaetigungen.mjs";
import { behalten } from "../../lib/mitteilungsliste.js";
import { tauschEntscheidungMitteilungen } from "../../lib/tauschgesuche.js";
import { tauschKonflikte } from "../../lib/tausch-konflikte.js";
import { kalendertagEcht, betriebstag } from "../../../server/lib/betriebszeit.mjs";
import { anheftungenLesen, anheftungSperrt } from "../../../server/lib/engine/anheften.mjs";
import { planungsStand } from "../../lib/entwurfsansicht.js";
import { stufeRang } from "../../warnstufen.js";
import { personalnummerFehler } from "../../lib/stammdaten-person.js";

/** Datenreview PR #130 (5): Zugehörigkeit null-sicher sortieren — ab null/leer („von Anfang an“) vor jedem
 *  Datum, gleiche Werte in der bisherigen Reihenfolge (stabile Sortierung, deterministisch). Nicht exportiert:
 *  jeder Export dieser Datei gilt als Aktionsfabrik (pruefungen/wp39-app-aufbau.test.js). */
/* Nicht exportiert: jeder Export dieser Datei gilt als Aktionsfabrik (pruefungen/wp39-app-aufbau.test.js). */
const gleichId = (a, b) => a !== null && a !== undefined && b !== null && b !== undefined
  && String(a) === String(b);
const SV_TAGE_MAX = 62;
const subplanerZustaendigImZeitraum = (m, sub, p, von, bis) => {
  if (!von || !bis || bis < von) return false;
  const pools = new Set((m.einheiten || []).filter((e) => e && e.pool).map((e) => String(e.id)));
  const hatZug = Array.isArray(sub.zugehoerigkeit) && sub.zugehoerigkeit.some((z) => z && typeof z === "object");
  let tage = 0;
  for (let d = von; d <= bis && tage < SV_TAGE_MAX; d = addDays(d, 1), tage += 1) {
    const pe = einheitAm(p, d);
    if (pe === null || pe === undefined || pe === "ALLE" || pools.has(String(pe))) continue;
    const se = einheitAm(sub, d);
    const subEinheit = se !== null && se !== undefined
      ? se
      : (!hatZug && sub.bereich && sub.bereich !== "ALLE" ? sub.bereich : null);
    if (subEinheit !== null && subEinheit !== "ALLE" && !pools.has(String(subEinheit))
      && String(subEinheit) === String(pe)) return true;
  }
  return false;
};

const abSchluessel = (z) => (z && typeof z.ab === "string" ? z.ab : "");
const zugehoerigkeitSortiert = (liste) => [...liste]
  .sort((a, b) => (abSchluessel(a) < abSchluessel(b) ? -1 : abSchluessel(a) > abSchluessel(b) ? 1 : 0));

/* Der erneute Versuch nach einem Fehler trägt dieselbe clientEventId (war die erste Meldung doch gespeichert, kommt
   derselbe Fall zurück statt eines zweiten); erst der Erfolg verbraucht sie. Nur im Speicher des Reiters. */
const krankKennungen = new Map();

/* Anträge, deren Speichern noch nicht bestätigt ist (nur im Speicher des Reiters). */
const antragLaeufe = new Map();
const ANTRAG_OFFEN = "Noch nicht gespeichert — die Angaben bleiben hier stehen. Bitte erneut senden.";
/* Spätestens dann ist der Knopf wieder frei (länger als SCHREIBEN_ZEITGRENZE). */
const ANTRAG_WARTEN_MAX = 60000;
/** Antwort des nächsten Sendeversuchs: true oder { fehler }. */
const antragAntwort = (lauf) => new Promise((ja) => {
  let uhr = null;
  const f = (r) => { clearTimeout(uhr); lauf.warten.delete(f); ja(r); };
  uhr = setTimeout(() => f({ fehler: ANTRAG_OFFEN }), ANTRAG_WARTEN_MAX);
  lauf.warten.add(f);
});
const antragMelden = (lauf, r) => { for (const f of [...lauf.warten]) f(r); };

// Anders als eine Mehrfachauswahl darf ein Verschieben nie nach Weg, Monat
// oder einer Ablehnung des Sofortwegs auf zwei Schreibvorgänge verteilt werden.
async function tabletDienstVerschieben(k, quelle, ziel) {
  const fehler = (text) => ({ ok: false, fehler: text });
  const unklar = () => fehler("Speicherstand unklar. Bitte den Plan neu laden und beide Tage prüfen.");
  const veraltet = () => fehler("Die Auswahl ist nicht mehr aktuell. Bitte Quelle und freies Ziel erneut wählen.");
  const m = betriebDer(k);
  const sitz = k.sitz;
  if (!m || !quelle || !ziel || !sitz?.person || sitz.mandant?.id !== m.id
    || quelle.mandantId !== m.id || ziel.mandantId !== m.id
    || !kalendertagEcht(quelle.datum) || !kalendertagEcht(ziel.datum)
    || !quelle.dienstart || quelle.dienstart === "-" || ziel.dienstart !== "-"
    || (quelle.mitarbeiterId === ziel.mitarbeiterId && quelle.datum === ziel.datum)) return veraltet();
  const ym = quelle.datum.slice(0, 7);
  if (ziel.datum.slice(0, 7) !== ym || monatAbgeschlossen(m, ym))
    return fehler("Verschieben ist nur innerhalb eines offenen Monats möglich.");
  const gleicheSitzung = () => k.ref.current?.session?.personId === sitz.person.id
    && k.ref.current.session.mandantId === m.id && k.ref.current.session.rolle !== "betreiber";
  if (!gleicheSitzung() || typeof navigator !== "undefined" && navigator.onLine === false)
    return fehler("Bitte den Plan mit aktiver Verbindung erneut öffnen.");
  if (SP.regelSperre()) return fehler("Bitte zuerst die abgewiesene Einteilung im Tagesdetail klären.");
  const jetzt = new Date();
  const zellen = [quelle, ziel].map((x, i) => ({
    person: x.mitarbeiterId, tag: x.datum, wert: i === 0 ? "-" : quelle.dienstart,
  }));
  const wege = zellen.map((z) => {
    const entwurf = entwurfswegFuer(m, [z], jetzt);
    if (entwurf) return { art: "entwurf", daten: entwurf };
    const sofort = sofortwegFuer(m, [z], jetzt);
    return sofort ? { art: "sofort", daten: sofort } : { art: "klassisch", daten: null };
  });
  const weg = wege[0];
  if (weg.art !== wege[1].art)
    return fehler("Diese Tage haben unterschiedliche Speicherwege. Bitte die Tagesdetails öffnen.");
  const stand = weg.art === "entwurf" ? planungsStand(m, ym) : m;
  const ich = m.personen.find((p) => p.id === sitz.person.id);
  if (!ich) return veraltet();
  const rechte = { ...sitz, db: k.ref.current, person: ich, mandant: m };
  const vorher = [quelle.dienstart, "-"];
  const abweichungen = { ...stand.abweichungen };
  const folge = [];
  for (const [i, z] of zellen.entries()) {
    const p = stand.personen.find((x) => x.id === z.person);
    if (!p || p.anonym || !imDienst(p, z.tag) || schichtfolgeOffen(p, z.tag)) return veraltet();
    const eid = einheitAm(p, z.tag);
    if (!darfEinheit(rechte, eid) || (!eid && !darf(rechte, "plan.edit.all"))
      || anheftungSperrt(anheftungenLesen(stand), p.id, z.tag))
      return fehler("Für diese beiden Tage fehlt die Bearbeitungsberechtigung.");
    const t = personTag(stand, p, z.tag);
    if (t.abwesenheit || t.quelle === "entwurf" || (t.dienstId || "-") !== vorher[i]) return veraltet();
    const key = `${z.person}|${z.tag}`;
    folge[i] = FOLGE_MEHRFACH.folge(stand, p, z.tag, z.wert);
    if (folge[i]) delete abweichungen[key];
    else abweichungen[key] = z.wert;
  }
  const passt = (betrieb) => zellen.every((z) => {
    const p = betrieb?.personen?.find((x) => x.id === z.person);
    if (!p || !imDienst(p, z.tag)) return false;
    const t = personTag(betrieb, p, z.tag);
    return !t.abwesenheit && t.quelle !== "entwurf" && (t.dienstId || "-") === z.wert;
  });
  const nachher = { ...stand, abweichungen };
  if (!passt(nachher)) return veraltet();
  const pruefung = befundeFuerEinteilung(nachher, ziel.mitarbeiterId, ziel.datum, quelle.dienstart);
  if (!pruefung.da || pruefung.befunde.some((b) => b.sperrt || stufeRang(b.stufe) >= 2))
    return fehler("Bitte die Einteilung im Tagesdetail prüfen. Der Dienst wurde nicht verschoben.");
  try {
    if (!(await eigenesSpeichernAbschliessen())) return fehler("Bitte zuerst die offenen Änderungen klären.");
    if (!gleicheSitzung() || betriebDer(k) !== m || betriebstag() !== betriebstag(jetzt)) return veraltet();
    if (weg.art !== "klassisch") {
      const entwurf = weg.art === "entwurf";
      const daten = { ...weg.daten, zellen: zellen.map((z, i) => {
        if (!folge[i]) return z;
        return entwurf ? { person: z.person, tag: z.tag, folge: true } : { ...z, wert: null };
      }) };
      const r = await (entwurf ? SP.planEntwurfSenden(daten) : SP.planSofortSenden(daten));
      if (!gleicheSitzung()) return unklar();
      const geladen = await k.serverstandNachladen(null);
      if (!r?.status || r.status >= 500) return unklar();
      if (r.status !== 200 || r.daten?.ok !== true)
        return fehler(r.daten?.text || r.daten?.fehler || "Änderung abgewiesen. Bitte den Plan neu laden.");
      if (!geladen || !gleicheSitzung()) return unklar();
      // serverstandNachladen setzt den neuen Bestand per React. Auf dessen Übernahme
      // warten, bevor die Oberfläche eine inverse Verschiebung anbieten kann.
      for (let i = 0; i < 40 && betriebDer(k) === m; i++)
        await new Promise((ok) => setTimeout(ok, 50));
      const aktuell = betriebDer(k);
      if (!gleicheSitzung() || !aktuell || !passt(entwurf ? planungsStand(aktuell, ym) : aktuell)) return unklar();
      if (entwurf) {
        const h = r.daten.hinweise;
        k.melde("Im Entwurf gespeichert. Erst die Veröffentlichung ändert den Dienstplan."
          + (h?.sperrend || h?.warnend ? " Bitte die offenen Befunde im Entwurf prüfen." : ""));
      }
      return { ok: true, entwurf };
    }

    // Beide Zellen, Protokoll und ggf. Mitteilungen als ein einziger Zustand.
    const zeit = jetzt.toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
    const protokoll = zellen.map((z, i) => ({ id: uid("c"), personId: z.person, datum: z.tag,
      von: vorher[i], nach: z.wert, zeit, regelstand: REGELSTAND.version, vorlauf: vorlauf(z.tag) }));
    const neu = { ...nachher, aenderungen: [...protokoll, ...(m.aenderungen || [])].slice(0, 800) };
    if (istFreigegeben(m, ym)) {
      const name = pruefung.da.name || quelle.dienstart;
      const hinweise = zellen.map((z, i) => anBereichErlaubt(rechte, m.personen.find((p) => p.id === z.person))
        ? baueMitteilung(neu, z.person, "planGeaendert",
        `Dienst am ${fKurz(z.tag)} geändert`, i ? `frei → ${name}` : `${name} → frei`, "meine", z.tag) : null);
      neu.nachrichten = [...hinweise.filter(Boolean), ...(m.nachrichten || [])].filter(behalten);
    }
    k.mUpd((alt) => alt === m && gleicheSitzung() ? neu : alt, null);
    // Der React-Speichereffekt kann verzögert laufen. Ein leerer Puffer allein
    // bestätigt keinen PUT. Erst beide Dienstwerte aus dem Serverbestand zählen.
    for (let i = 0; i < 40 && !SP.schreibenAusstehend(); i++)
      await new Promise((ok) => setTimeout(ok, 50));
    if (!gleicheSitzung() || !(await eigenesSpeichernAbschliessen())) {
      const sperre = SP.regelSperre();
      return sperre ? fehler(sperre.text) : unklar();
    }
    const gelesen = await SP.liesZumVergleich();
    const gespeichert = gelesen?.mandanten?.find((x) => x.id === m.id);
    if (!gleicheSitzung() || !passt(gespeichert) || !passt(betriebDer(k))
      || !protokoll.every((a) => gespeichert?.aenderungen?.some((x) => x.id === a.id))) return unklar();
    return { ok: true, entwurf: false };
  } catch {
    return unklar();
  }
}

export function aktionenPlan(k) {
  const { jetzt, mUpd, melde, ref, serverstandNachladen, setKrank, setView, setVorbelegung, sitz, wer } = k;
  /* `akt` ist beim Aufbau noch nicht fertig: Glieder erst beim Aufruf aus k lesen. */
  const akt = { get stempelKorrigieren() { return k.akt.stempelKorrigieren; } };
  /* „genehmigt“, „abgelehnt“, „freigegeben“ erst, wenn der Server den Stand mit der Änderung angenommen hat. Bis dahin
     meldet bei einem Fehlschlag nur die Leiste „Nicht gespeichert“; gelingt ein erneutes Senden, folgt die Meldung. */
  const meldeNachSpeichern = (text, mid, erkennt) => SP.bestaetigungErwarten(
    (b) => (b.mandanten || []).some((m) => m.id === mid && erkennt(m)), () => melde(text), () => {});
  /* RB-2: Krankmeldung ohne Recht zur endgültigen Bestätigung — über den Server, Status „eingegangen“. */
  const krankMeldenServer = async (pid, von, bis, notiz) => {
    /* clientEventId (Review RB-2, L1): eine Netzwiederholung liefert denselben Fall statt eines zweiten. */
    const angabe = JSON.stringify([sitz.mandant.id, sitz.person && sitz.person.id, pid, von, bis, notiz || ""]);
    if (!krankKennungen.has(angabe)) krankKennungen.set(angabe, uid("km"));
    try {
      const erg = await SP.krankmeldung("melden", { personId: pid, von, bis, ...(notiz ? { notiz } : {}), clientEventId: krankKennungen.get(angabe) });
      krankKennungen.delete(angabe);
      await serverstandNachladen((s2) => {
        const session = s2.session || {};
        if (!gleichId(session.mandantId, sitz.mandant.id) || !gleichId(session.personId, sitz.person?.id)) return s2;
        // Wie in sicht.mjs: eigene Anmerkung und nur das abgeleitete Merkmal der meldenden Person.
        const fall = { id: erg.fall.id, personId: pid, von, bis, status: erg.fall.status, gemeldetVonMir: true,
          ...(notiz && gleichId(pid, session.personId) ? { notiz } : {}) };
        return { ...s2, mandanten: s2.mandanten.map((m) => !gleichId(m.id, session.mandantId) ? m
          : { ...m, krankmeldungen: [fall, ...(m.krankmeldungen || []).filter((f) => !f || f.id !== fall.id)] }) };
      });
      melde("Krankmeldung eingegangen · wirksam, sobald Planung oder Leitung sie endgültig bestätigt.");
      return true;
    } catch (e) {
      melde((e && e.message) || "Die Krankmeldung ließ sich nicht speichern.");
      return false;
    }
  };
  /* Der Betrieb, wie er gerade im Zustand steht (ohne ref: der der Sitzung). */
  const stand = () => {
    const s = ref && ref.current;
    return (s && (s.mandanten || []).find((x) => x.id === s.session.mandantId)) || sitz.mandant;
  };
  /* Stehen im Zeitraum ausdrückliche Einteilungen und ist noch nichts gewählt, wird erst gefragt (true: nichts schreiben).
     Dieselbe Frage steht nur einmal an (Doppelklick, Taste „G“). */
  const erstFragen = (f) => {
    const m = stand();
    const zellen = einteilungenImZeitraum(sitz, m, f.pid, f.von, f.bis);
    if (!zellen.length) return false;
    const frage = { ...f, zellen, mandantId: m.id, schluessel: f.antragId || `${f.pid}|${f.art}|${f.von}|${f.bis}` };
    k.setEinteilungsfragen((q) => (q.some((x) => x.schluessel === frage.schluessel) ? q : [...q, frage]));
    return true;
  };
  /* Die Wahl der Rückfrage; Mitternacht dazwischen: was inzwischen vor gestern liegt, bleibt stehen. */
  const gewaehlt = (wahl) => ((wahl && wahl.freigeben) || []).filter((z) => !vorGestern(z.tag));
  return {
      /* --- Plan --- */
      verschiebeTabletDienst: (quelle, ziel) => tabletDienstVerschieben(k, quelle, ziel),
      /* ANW-T03-1: `best` aus dem Warndialog (Tagesfenster) — die Bestätigungen gehen mit derselben Änderung zum Server
         (bisheriger Weg und Sofortweg); der Entwurf prüft erst bei der Veröffentlichung. */
      setzeAbweichung: (pid, d, dienstId, best) => zelleSetzen(k, { pid, d, wert: dienstId, ...(best ? { best } : {}) }, () => mUpd((m) => {
        const p = m.personen.find((x) => x.id === pid); if (!p) return m;
        const eid = einheitAm(p, d);
        if (!darfEinheit({ db: ref.current, mandant: m, person: sitz.person, rolle: "kunde" }, eid)) { melde("Keine Berechtigung für diesen Bereich."); return m; }
        /* Review W10 L-22: der Plan der Person (planDienst: Planwirkung, Springer, nicht im Schichtdienst, Teilzeit) — vorher
           die rohe Gruppenfolge, sodass „F“ für einen Springer die Abweichung löschte und die Person frei hatte. */
        const plan = planDienst(m, p, d, eid);
        const ab = { ...m.abweichungen }, key = `${pid}|${d}`;
        const vorher = ab[key] !== undefined ? ab[key] : plan;
        /* Teilrollen: außerhalb des Fensters des Servers ist der Plan unbekannt — ausdrücklich speichern, der Server entscheidet. */
        if (!schichtfolgeOffen(p, d) && ((dienstId === "-" && !plan) || dienstId === plan)) delete ab[key]; else ab[key] = dienstId;
        const nachher = ab[key] !== undefined ? ab[key] : plan;
        let next = { ...m, abweichungen: ab };
        if (vorher !== nachher) {
          if (best) next = bestaetigungVermerken(next, best, wer(), "plan");
          const vl = vorlauf(d);
          next = { ...next, aenderungen: [{ id: uid("c"), personId: pid, datum: d, von: vorher || "-",
            nach: nachher || "-", zeit: new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" }), regelstand: REGELSTAND.version, vorlauf: vl }, ...(next.aenderungen || [])].slice(0, 800) };
          if (istFreigegeben(m, d.slice(0, 7))) {
            const nam = (x) => x === "-" || !x ? "frei" : (m.dienstarten.find((y) => y.id === x) || {}).name || x;
            next = { ...next, nachrichten: [baueMitteilung(next, pid, "planGeaendert", `Dienst am ${fKurz(d)} geändert`,
              `${nam(vorher)} → ${nam(nachher)}${vl < 14 ? ` · ${vl} Tage Vorlauf` : ""}`, "meine", d), ...(next.nachrichten || [])].filter(behalten) };
          }
        }
        return next;
      }, null)),

      /* ANW-T03-1 (B2, Review): Eine abgewiesene Einteilung zurücknehmen = die Zelle auf den Stand setzen, den der Server
         gespeichert hat — frisch gelesen (liesZumVergleich: kein ETag, kein Übernehmen des Bestands), nie aus dem
         Änderungsprotokoll geraten (das fehlt etwa nach rundeUebernehmen, und nach A gespeichert → B → C abgewiesen
         nennt es B). Ist der Stand nicht sicher bekannt (Lesen gescheitert, Betrieb oder Feld fehlt), ändert sich nichts.
         Mitgenommen: lokale Protokoll- und Mitteilungseinträge genau dieser Zelle, die der Server nicht kennt.
         @returns {Promise<boolean>} zurückgenommen */
      zelleAufServerstand: async (pid, d) => {
        const mid = ((ref.current || {}).session || {}).mandantId;
        let ms = null;
        try {
          const srv = await SP.liesZumVergleich();
          ms = (Array.isArray(srv && srv.mandanten) ? srv.mandanten : []).find((x) => x && x.id === mid) || null;
        } catch { ms = null; }
        if (!ms || !ms.abweichungen || typeof ms.abweichungen !== "object") {
          melde("Der gespeicherte Stand ließ sich nicht sicher lesen — nichts geändert. Bitte erneut versuchen oder die Seite neu laden.");
          return false;
        }
        const key = `${pid}|${d}`;
        const hat = Object.prototype.hasOwnProperty.call(ms.abweichungen, key);
        const wert = ms.abweichungen[key];
        const aendBekannt = new Set((ms.aenderungen || []).map((a) => a && a.id));
        const nachrBekannt = new Set((ms.nachrichten || []).map((n) => n && n.id));
        mUpd((m) => {
          const ab = { ...m.abweichungen };
          if (hat) ab[key] = wert; else delete ab[key];
          return { ...m, abweichungen: ab,
            aenderungen: (m.aenderungen || []).filter((a) => !(a && String(a.personId) === String(pid) && a.datum === d && !aendBekannt.has(a.id))),
            nachrichten: (m.nachrichten || []).filter((n) => !(n && n.art === "planGeaendert" && String(n.personId) === String(pid)
              && n.tag === d && !nachrBekannt.has(n.id))) };
        }, "Einteilung auf den gespeicherten Stand zurückgenommen");
        return true;
      },

      /* --- Krankmeldung, Ersatz, Freigabe, Zeiten, Einschränkungen --- */
      oeffneKrankmeldung: (pid, von, bis) => setKrank({ pid: pid || "",
        von: von || heute(), bis: bis || von || heute() }),
      oeffneAbwesenheit: (pid, art, von, bis) => { setView("antraege");
        setVorbelegung({ pid, art: art || "urlaub", von: von || heute(),
          bis: bis || von || heute() }); },
      /* RB-2 (Betreiberentscheidung 2026-11-11): Wer nicht endgültig bestätigen darf (Beschäftigte,
         Schichtverantwortung), meldet über POST /api/krankmeldung — der Fall ist „eingegangen“ und wird
         erst mit der endgültigen Bestätigung durch Planung oder Leitung wirksam. Planung und Leitung tragen
         die Abwesenheit wie bisher unmittelbar ein (das ist selbst die endgültige Bestätigung). */
      krankmelden: (pid, von, bis, notiz) => (!krankSchrittErlaubt(krankRolle(sitz), "endgueltig")
        ? krankMeldenServer(pid, von, bis, notiz) : k.akt.krankUnmittelbar(pid, von, bis, notiz)),
      krankBestaetigen: async (id, schritt) => {
        try {
          const erg = await SP.krankmeldung(schritt, { id });
          await serverstandNachladen((s2) => ({ ...s2, mandanten: s2.mandanten.map((m) => {
            if (m.id !== (s2.session || {}).mandantId) return m;
            const fall = (m.krankmeldungen || []).find((f) => f && f.id === id);
            if (schritt !== "endgueltig" || !fall)
              return { ...m, krankmeldungen: (m.krankmeldungen || []).map((f) => (f && f.id === id ? { ...f, status: erg.fall.status } : f)) };
            const abw = Array.isArray(m.abwesenheiten) ? m.abwesenheiten : [];
            const abwId = `a-${fall.id}`;
            const gleiche = abw.find((x) => x && (x.id === abwId || (gleichId(x.personId, fall.personId) && x.art === "krank" && x.von === fall.von && x.bis === fall.bis)));
            const zielId = gleiche ? gleiche.id : abwId;
            const abwNeu = gleiche ? abw : [...abw, { id: abwId, personId: fall.personId, art: "krank", von: fall.von, bis: fall.bis,
              notiz: typeof fall.notiz === "string" ? fall.notiz : "" }];
            return { ...m, abwesenheiten: abwNeu,
              krankmeldungen: (m.krankmeldungen || []).map((f) => (f && f.id === id ? { ...f, status: erg.fall.status, abwesenheitId: zielId } : f)) };
          }) }));
          melde(schritt === "endgueltig" ? "Krankmeldung endgültig bestätigt · im Plan eingetragen."
            : schritt === "ablehnen" ? "Krankmeldung abgelehnt · ohne Wirkung auf den Plan."
              : schritt === "zurueckziehen" ? "Krankmeldung zurückgezogen."
                : "Krankmeldung vorläufig bestätigt · noch nicht wirksam.");
          return true;
        } catch (e) {
          melde((e && e.message) || "Der Schritt ließ sich nicht speichern.");
          return false;
        }
      },
      krankUnmittelbar: (pid, von, bis, notiz) => {
        let p = null;
        let betroffen = [];
        const abwId = uid("a");
        let mid = null;
        let geaendert = false;
        let abbruch = null;
        mUpd((m) => {
          p = (m.personen || []).find((x) => x && gleichId(x.id, pid));
          if (!p) return m;
          if (!von || !bis || typeof von !== "string" || typeof bis !== "string"
            || !/^\d{4}-\d{2}-\d{2}$/.test(von) || !/^\d{4}-\d{2}-\d{2}$/.test(bis) || bis < von) {
            abbruch = "Der Zeitraum der Krankmeldung ist ungültig.";
            return m;
          }
          if (!imDienstZeitraum(p, von, bis)) {
            abbruch = "Die Person ist in diesem Zeitraum nicht beschäftigt. Nichts eingetragen.";
            return m;
          }
          let dPruef = von;
          for (let tage = 0; dPruef <= bis && tage < 370; dPruef = addDays(dPruef, 1), tage += 1) {
            if (!imDienst(p, dPruef)) {
              abbruch = `Die Person ist am ${fKurz(dPruef)} nicht beschäftigt. Nichts eingetragen.`;
              return m;
            }
          }
          if (dPruef <= bis) {
            abbruch = "Der Zeitraum der Krankmeldung ist zu lang. Nichts eingetragen.";
            return m;
          }
          let mon = von.slice(0, 7);
          for (let nr = 0; mon <= bis.slice(0, 7) && nr < 24; nr += 1) {
            if (monatAbgeschlossen(m, mon)) {
              abbruch = `Der Monat ${monatText(mon)} ist bereits abgeschlossen. Bitte im Klärungsweg bearbeiten.`;
              return m;
            }
            const [jj, mm] = mon.split("-").map(Number);
            mon = mm === 12 ? `${jj + 1}-01` : `${jj}-${String(mm + 1).padStart(2, "0")}`;
          }
          const hinweis = abwesenheitHinweis(m, { personId: pid, art: "krank", von, bis });
          const ueber = (m.abwesenheiten || []).filter((x) => x && gleichId(x.personId, pid)
            && typeof x.von === "string" && typeof x.bis === "string" && x.von <= bis && x.bis >= von);
          if (ueber.length > 0) {
            abbruch = hinweis
              ? hinweis.replace(/\n\nTrotzdem genehmigen\?$/, "")
              : "Für diese Person steht im Zeitraum schon eine andere Abwesenheit. Bitte im Plan klären.";
            return m;
          }
          mid = m.id;
          betroffen = [];
          for (let d = von; d <= bis; d = addDays(d, 1)) if (personTag(m, p, d).dienstId) betroffen.push(d);
          /* Nicht an Ausgeschiedene, Gesperrte, Anonymisierte oder die gemeldete Person selbst (wie krankEmpfaenger am Server);
             Schichtverantwortung über zugehoerigkeit (Rückfall: bereich ohne zugehoerigkeit) im gesamten Zeitraum [von..bis]. */
          const plan = (m.personen || []).filter((x) => x && !gleichId(x.id, p.id) && imDienst(x, heute()) && !x.anonym
            && (["leitung", "planer"].includes(x.rolle)
              || (x.rolle === "subplaner" && subplanerZustaendigImZeitraum(m, x, p, von, bis))));
          /* S2-14 / RB-4: Neutraler Wortlaut (kein Name, kein „Krankmeldung“, keine Freitext-notiz/Diagnose).
             art bleibt „planGeaendert“, weil server/lib/mitteilungen.mjs (nurVomServer) clientseitige
             „krankmeldungEingegangen“-Mitteilungen strikt verwirft. */
          const nachr = plan.map((x) => baueMitteilung(m, x.id, "planGeaendert",
            KRANK_HINWEIS_TITEL,
            KRANK_HINWEIS_TEXT,
            "lage")).filter(Boolean);
          geaendert = true;
          return { ...m, abwesenheiten: [...(m.abwesenheiten || []), { id: abwId, personId: pid, art: "krank", von, bis, notiz }],
            nachrichten: [...nachr, ...(m.nachrichten || [])].filter(behalten) };
        }, "Krankmeldung erfasst");
        if (!geaendert) { if (abbruch) melde(abbruch); return Promise.resolve(false); }
        const erfolgText = `Krankmeldung erfasst · ${betroffen.length} betroffene Dienste.`;
        if (!SP.angemeldet()) {
          melde(erfolgText);
          return Promise.resolve(true);
        }
        return new Promise((resolve) => {
          let fertig = false;
          const abschluss = (wert) => { if (!fertig) { fertig = true; resolve(wert); } };
          const fehlerMelden = () => {
            const lage = SP.ausstehend();
            melde((lage && (lage.grund || lage.text)) || "Die Krankmeldung ließ sich nicht speichern.");
            abschluss(false);
          };
          SP.bestaetigungErwarten(
            (b) => (b.mandanten || []).some((m) => m.id === mid && (m.abwesenheiten || []).some((a) => a && a.id === abwId)),
            () => { melde(erfolgText); abschluss(true); },
            () => { if (!fertig) fehlerMelden(); }
          );
          (async () => {
            /* Der Speicher-Effekt übergibt den Auftrag erst nach dem Zeichnen (wie assistenz.js). */
            for (let i = 0; i < 40 && !SP.schreibenAusstehend() && !SP.ausstehend(); i += 1)
              await new Promise((ok) => setTimeout(ok, 50));
            if (fertig) return;
            await SP.schreibenAbschliessen();
            if (fertig) return;
            if (SP.ausstehend()) { fehlerMelden(); return; }
            if (SP.schreibenAusstehend()) {
              melde("Die Krankmeldung ist noch nicht gespeichert. Bitte die Meldung oben beachten.");
              abschluss(false);
              return;
            }
            melde("Die Krankmeldung ist noch nicht bestätigt. Bitte prüfen und erneut versuchen.");
            abschluss(false);
          })();
        });
      },
      setzeEinsprung: (pid, d, dienstId, best) => sofortOderKlassisch(k, "einsprung", { pid, d, dienstId, best }, () => mUpd((m0) => {
        let m = m0;
        const p = m.personen.find((x) => x.id === pid);
        const da = m.dienstarten.find((x) => x.id === dienstId);
        if (!p) { melde("Person nicht gefunden."); return m; }
        if (!imDienst(p, d)) { melde(`${p.vorname} ${p.nachname} ist am ${fKurz(d)} nicht beschäftigt. Nichts geändert.`); return m; }
        const sperre = schutzSperre(m, p, d, da);
        if (sperre) { melde(`Nicht möglich: ${sperre.text}.`); return m; }
        /* Eine bestehende Abwesenheit schlägt jede Einteilung — sonst wird
           die Zuteilung angenommen, wirkt aber nicht. Gesperrt wird nicht:
           Der Warndialog bietet an, die Abwesenheit für diesen Tag
           aufzuheben (best.abwesenheitAufheben). */
        const abw = abwesenheitAm(m, pid, d);
        if (abw && !(best && best.abwesenheitAufheben)) {
          melde(`${p.vorname} ${p.nachname} ist am ${fKurz(d)} ${abwArt(abw.art).label.toLowerCase()}. Erst die Abwesenheit für diesen Tag aufheben.`);
          return m;
        }
        let nachrAbw = [];
        if (abw) {
          const r = abwesenheitTagAufheben(m, pid, d);
          m = { ...m, abwesenheiten: r.abwesenheiten };
          nachrAbw = [baueMitteilung(m, pid, "antragEntschieden", `${abwArt(abw.art).label} am ${fKurz(d)} aufgehoben`,
            `Die Planung hat dich für ${da ? da.name : dienstId} eingeteilt. Der übrige Zeitraum bleibt bestehen.`, "meine")].filter(Boolean);
        }
        const vorher = personTag(m, p, d).dienstId;
        /* War die Person ohne die Abwesenheit ohnehin für diesen Dienst
           geplant, ist sie mit dem Aufheben wieder eingeteilt — das ist
           kein „bereits eingeteilt", und die Bestätigung gehört ins Protokoll. */
        if (vorher === dienstId && !abw) { melde(`${p.nachname} ist bereits eingeteilt.`); return m; }
        melde(abw && vorher === dienstId
          ? `${p.vorname} ${p.nachname} für ${fKurz(d)} wieder eingeteilt.`
          : vorher
            ? `${p.vorname} ${p.nachname} für ${fKurz(d)} umgeteilt.`
            : `${p.vorname} ${p.nachname} für ${fKurz(d)} eingeteilt.`);
        m = bestaetigungVermerken(m, best, wer(), "einsprung");
        if (nachrAbw.length) m = { ...m, nachrichten: [...nachrAbw, ...(m.nachrichten || [])].filter(behalten) };
        return { ...m,
          abweichungen: { ...m.abweichungen, [`${pid}|${d}`]: dienstId },
          einspruenge: [{ id: uid("s"), personId: pid, datum: d, dienstId, zeit: new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" }) }, ...(m.einspruenge || [])].slice(0, 500),
          aenderungen: [{ id: uid("c"), personId: pid, datum: d, von: "-", nach: dienstId,
            zeit: new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" }), regelstand: REGELSTAND.version, vorlauf: vorlauf(d) }, ...(m.aenderungen || [])].slice(0, 800),
          nachrichten: [baueMitteilung(m, pid, "planGeaendert", `Zusätzlicher Dienst am ${fKurz(d)}`,
            `${da ? da.name : dienstId} · ${da ? `${da.start}–${da.ende}${zweiterZeiten(da)}` : ""} · als Ersatz eingeteilt`, "meine", d), ...(m.nachrichten || [])].filter(behalten) };
      }, "Ersatz eingeteilt")),
      freigeben: (ym2) => mUpd((m) => {
        const zeit = new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
        const alt = freigabeStand(m, ym2);
        const stand = (alt ? alt.stand : 0) + 1;
        const wer = `${sitz.person.vorname} ${sitz.person.nachname}`;
        const nachr = m.personen.filter((p) => imDienst(p, heute()) && !p.anonym).map((p) =>
          baueMitteilung(m, p.id, "planFreigegeben",
            `Dienstplan ${MON[Number(ym2.slice(5)) - 1]} ${ym2.slice(0, 4)} freigegeben`,
            stand === 1 ? "Der Plan ist ab sofort verbindlich."
              : `Stand ${stand} — der Plan wurde nach Änderungen erneut freigegeben.`,
            "meine")).filter(Boolean);
        meldeNachSpeichern(`Plan freigegeben · Stand ${stand}.`, m.id, (x) => {
          const f = (x.freigaben || {})[ym2];
          return !!f && f.stand === stand && f.zeit === zeit && f.durch === wer; });
        /* § 5 ArbZG: derselbe Vermerk, den der Server setzt (seiner zählt) — sonst fehlte der Hinweis an der Freigabe bis zum Neuladen. */
        const ruhe = ruhezeitVermerk(m, ym2);
        return { ...m, freigaben: { ...(m.freigaben || {}), [ym2]: { stand, zeit, durch: wer,
          ...(ruhe.unterschreitungen || ruhe.ausnahmenAbs2 ? { ruhezeit: ruhe } : {}) } },
          planstaende: { ...planstaendeBegrenzen(m.planstaende, ym2, heute()), [ym2]: planAbbild(m, ym2) },
          nachrichten: [...nachr, ...(m.nachrichten || [])].filter(behalten) };
      }, "Plan freigegeben"),
      /* Die eigene Zeit bestätigt der Server über einen eigenen Weg und sagt,
         ob es geklappt hat; erst dann wird hier nachgezogen. Vorher verschwand
         der Tag aus „Zeiten bestätigen", auch wenn der Server die Angabe
         verworfen hatte. Für andere Personen (Leitung, Planung) bleibt es beim
         gewöhnlichen Speichern. */
      /* Lange Dienste zur Prüfung (WP-17, W1): Die Leitung bestätigt die
         gestempelte Zeit; danach zählt sie im Konto. Vermerk im Protokoll. */
      /* Stempelkorrektur (WP-06): Die Ist-Zeit eines gestempelten Tages
         ändert nur der Server, als Ereignis mit Grund am Stempel — das
         Original bleibt. Übernommen wird, was er gespeichert hat. */
      /* Vom Server geschrieben (Korrektur, Antrag, Entscheidung, Bestätigung): über serverstandNachladen übernehmen — kein
         „Rückgängig“-Schritt, der alte Stand ließe sich nicht zurückschreiben (Konfliktdialog). */
      stempelKorrigieren: async (pid, d, start, ende, grund, pause, zweiterAbschnitt) => {
        try {
          const erg = await SP.stempelKorrektur(pid, d, start, ende, grund, pause, zweiterAbschnitt);
          const k = `${pid}|${d}`;
          await serverstandNachladen((s2) => ({ ...s2, mandanten: s2.mandanten.map((m) => m.id !== (s2.session || {}).mandantId ? m
            : { ...m, einstempeln: { ...(m.einstempeln || {}), [k]: erg.eintrag },
              erfassung: { ...(m.erfassung || {}), [k]: erg.erfassung } }) }));
          melde(korrekturMeldung(erg));
          return true;
        } catch (e) {
          melde(e.message || "Die Korrektur ließ sich nicht speichern.");
          return false;
        }
      },
      /* Korrekturworkflow (WP-14): Antrag stellen, zurückziehen, entscheiden. Übernommen wird,
         was der Server gespeichert hat. */
      /* Monatsabschluss (WP-16): Abschließen (Leitung, Planung) und Wiederöffnen (nur Leitung, mit Grund)
         laufen über den Server; übernommen wird der Eintrag, den er gespeichert hat. Offene Prüffälle:
         einmal nachfragen, dann ausdrücklich „trotzdem“. */
      monatAbschliessen: async (monat, extra = {}) => {
        /* W152 (TEILPUT-STUFE2.md Abschnitt 11): 503 SPEICHERN_BELEGT heißt, der Abschluss stand länger als 15 s hinter
           anderen Schreibvorgängen (meist Stempel zum Schichtwechsel). Der Server hat nichts geschrieben, der Monat ist
           offen. Das soll die Meldung so sagen, mit einer Wartezeit, nach der sich ein neuer Versuch lohnt. */
        const zusatz = extra && extra.ohneZweiteFreigabe && typeof extra.ohneZweiteFreigabe.grund === "string"
          ? { ohneZweiteFreigabe: { grund: extra.ohneZweiteFreigabe.grund } } : {};
        const ausnahmeText = zusatz.ohneZweiteFreigabe ? " (ohne zweite Freigabe — Begründung steht im Verlauf)" : "";
        const fehlerText = (e) => (e && e.code === "SPEICHERN_BELEGT"
          ? "Der Monat ist nicht abgeschlossen: Gerade wird sehr viel gespeichert (etwa viele Stempel zum Schichtwechsel). "
            + "Es wurde nichts geändert. Bitte in ein bis zwei Minuten noch einmal abschließen."
          : (e && e.message) || "Der Monat ließ sich nicht abschließen.");
        const uebernehmen = (erg) => serverstandNachladen((s2) => ({ ...s2, mandanten: s2.mandanten.map((m) => m.id !== (s2.session || {}).mandantId ? m
          : { ...m, monatsabschluss: { ...(m.monatsabschluss || {}), [monat]: erg.eintrag } }) }));
        try {
          const erg = await SP.monatsabschluss("abschliessen", monat, zusatz); await uebernehmen(erg);
          /* W9-Lohn 7: Hinweise des Servers (nur mit Schalter, z. B. „Übertrag ins Folgejahr prüfen (Δ … h)“) anhängen. */
          melde(`Monat abgeschlossen${ausnahmeText} — Ist-Zeiten, Stempel, Korrekturen und Anträge dieses Monats sind gesperrt.`
            + (erg && Array.isArray(erg.hinweise) && erg.hinweise.length ? ` Hinweis: ${erg.hinweise.join(" · ")}` : ""));
          return true;
        } catch (e) {
          if (e && e.code === "ABSCHLUSS_PRUEFFAELLE"
            && rueckfrageVerfuegbar()
            && await bestaetigeDialog(e.message, { titel: "Trotz Prüffällen abschließen?", jaText: "Trotzdem abschließen", neinText: "Abbrechen", gefahr: true })) {
            try {
              const erg = await SP.monatsabschluss("abschliessen", monat, { trotzPrueffaellen: true, ...zusatz }); await uebernehmen(erg);
              melde(`Monat abgeschlossen${ausnahmeText} — die offenen Prüffälle stehen im Verlauf.`
                + (erg && Array.isArray(erg.hinweise) && erg.hinweise.length ? ` Hinweis: ${erg.hinweise.join(" · ")}` : ""));
              return true;
            } catch (e2) { melde(fehlerText(e2)); return false; }
          }
          melde(fehlerText(e));
          return false;
        }
      },
      monatWiederoeffnen: async (monat, grund) => {
        try {
          const erg = await SP.monatsabschluss("wiederoeffnen", monat, { grund });
          await serverstandNachladen((s2) => ({ ...s2, mandanten: s2.mandanten.map((m) => m.id !== (s2.session || {}).mandantId ? m
            : { ...m, monatsabschluss: { ...(m.monatsabschluss || {}), [monat]: erg.eintrag } }) }));
          melde("Monat wiedergeöffnet — Korrekturen stehen weiter als Ereignis am Stempel.");
          return true;
        } catch (e) {
          melde((e && e.message) || "Der Monat ließ sich nicht wiederöffnen.");
          return false;
        }
      },
      /* Lohnexport bestätigen (WP-16 Nachtrag, Betreiberentscheidung 2026-11-03): Wann, Wer, Prüfsumme — sperrt einfaches Wiederöffnen. */
      lohnexportBestaetigen: async (monat, trotzVormonat = null, ohneZweiteFreigabe = null) => {
        /* Bestätigt wird genau die ausgegebene Datei (WP-16, Nachtrag dritter Review H-2): Prüfsumme, Abschluss, Revision
           und Zeilen-Prüfsumme des Standes, aus dem sie entstand. Der Server vergleicht mit dem heutigen Abschluss.
           Der ausgegebene Stand gilt nur in dieser Sitzung — nach dem Neuladen erst die Lohnausgabe neu erzeugen
           (sonst EXPORTSTAND_FEHLT, fail-closed). */
        const schluessel = `${sitz.mandant.id}|${monat}`;
        const exportStand = EXPORT_STAND.get(schluessel);
        if (!exportStand) { melde(`Bitte zuerst die Lohnausgabe für ${monatText(monat)} erzeugen — bestätigt wird genau die ausgegebene Datei.`); return false; }
        /* Offene oder geänderte Vormonate (Nachtrag vierter Review A-2): Die Rückfrage nennt sie; ohne Überstimmung
           (Kategorie und Begründung aus dem Monatsabschluss) bestätigt der Server nicht. */
        const rf = lohnexportRueckfrage(sitz.mandant, monat);
        if (rf.vormonate && !trotzVormonat) { melde(`${rf.text} Bestätigen nur mit Kategorie und Begründung.`); return false; }
        /* W193 (F12 C): ungeklärte Anträge in eigener Sache — nur solche mit Frist (der Server setzt sie nur mit Schalter). */
        const klaerungK = klaerungenImMonat(sitz.mandant, monat, { nurMitFrist: true });
        const ug = ungepruefteIstZeiten(sitz.mandant, monat);   // Entscheidung 14.12.2026 Nr. 6
        if (!(await bestaetigeDialog(`Lohnexport für ${monatText(monat)} bestätigen (Revision ${exportStand.revision}, Prüfsumme ${String(exportStand.abdruck).slice(0, 12)})?`
          + (ug ? `\n\n${ug.text}` : "")
          + (klaerungK.offen ? `\n\n${KLAERUNGSFRIST_HINWEIS_LOHN(klaerungK)}` : "")
          + (rf.vormonate ? `\n\n${rf.text}\nBegründung: ${trotzVormonat.grund}` : "")
          + (ohneZweiteFreigabe ? `\n\nOhne zweite Freigabe (einzige freigabeberechtigte Person). Begründung: ${ohneZweiteFreigabe.grund}` : "")
          + "\n\nDanach lässt sich der Monat nicht mehr einfach wiederöffnen — Änderungen brauchen den Korrekturprozess.",
        { titel: "Lohnexport bestätigen", jaText: "Lohnexport bestätigen", neinText: "Abbrechen", gefahr: true }))) return false;
        try {
          const erg = await SP.monatsabschluss("lohnexport", monat, { exportStand, trotzVormonat, ohneZweiteFreigabe });
          EXPORT_STAND.delete(schluessel);
          await serverstandNachladen((s2) => ({ ...s2, mandanten: s2.mandanten.map((m) => m.id !== (s2.session || {}).mandantId ? m
            : { ...m, monatsabschluss: { ...(m.monatsabschluss || {}), [monat]: erg.eintrag } }) }));
          melde("Lohnexport bestätigt.");
          return true;
        } catch (e) {
          if (e && (e.code === "EXPORTSTAND_ABWEICHEND" || e.code === "FREEZE_NICHT_REPRODUZIERBAR")) EXPORT_STAND.delete(schluessel);
          melde((e && e.message) || "Der Lohnexport ließ sich nicht bestätigen.");
          return false;
        }
      },
      /* W9-Lohn 5 (CENTRIC_LOHN_ZWEITE_FREIGABE): den ausgegebenen Stand des ersten Lohnexports freigeben — bestätigen muss
         danach eine andere Person. Der Stand bleibt in der Sitzung, die Freigabe bindet der Server an Prüfsumme und Zeilen. */
      lohnexportFreigeben: async (monat) => {
        const exportStand = EXPORT_STAND.get(`${sitz.mandant.id}|${monat}`);
        if (!exportStand) { melde(`Bitte zuerst die Lohnausgabe für ${monatText(monat)} erzeugen — freigegeben wird genau die ausgegebene Datei.`); return false; }
        const klaerungF = klaerungenImMonat(sitz.mandant, monat, { nurMitFrist: true });   // W193 (F12 C), wie beim Bestätigen
        const ug = ungepruefteIstZeiten(sitz.mandant, monat);
        if (!(await bestaetigeDialog(`Lohnexport für ${monatText(monat)} freigeben (Prüfsumme ${String(exportStand.abdruck).slice(0, 12)})?\n\nBestätigen muss danach eine andere Person.`
          + (ug ? `\n\n${ug.text}` : "")
          + (klaerungF.offen ? `\n\n${KLAERUNGSFRIST_HINWEIS_LOHN(klaerungF)}` : ""),
        { titel: "Lohnexport freigeben", jaText: "Lohnexport freigeben", neinText: "Abbrechen" }))) return false;
        try {
          const erg = await SP.monatsabschluss("lohnexport-freigeben", monat, { exportStand });
          await serverstandNachladen((s2) => ({ ...s2, mandanten: s2.mandanten.map((m) => m.id !== (s2.session || {}).mandantId ? m
            : { ...m, monatsabschluss: { ...(m.monatsabschluss || {}), [monat]: erg.eintrag } }) }));
          melde("Lohnexport freigegeben — bestätigen muss eine andere Person.");
          return true;
        } catch (e) {
          melde((e && e.message) || "Der Lohnexport ließ sich nicht freigeben.");
          return false;
        }
      },
      /* WP-16c: Korrekturrevision nach bestätigtem Lohnexport (der Server entscheidet; die Differenz kommt mit dem Fehler). */
      monatKorrektur: async (aktion, monat, extra = {}) => {
        try {
          const erg = await SP.monatsabschluss(aktion, monat, extra);
          /* Wie Abschließen/Wiederöffnen: den Serverstand nachladen, sonst läuft ein PUT mit altem ETag hinterher (Konfliktdialog). */
          await serverstandNachladen((s2) => ({ ...s2, mandanten: s2.mandanten.map((m) => m.id !== (s2.session || {}).mandantId ? m
            : { ...m, monatsabschluss: { ...(m.monatsabschluss || {}), [monat]: erg.eintrag } }) }));
          melde(aktion === "korrektur-beginnen" ? "Korrektur begonnen — der exportierte Stand ist als Revision abgelegt."
            : aktion === "korrektur-verwerfen" ? "Korrektur verworfen."
            : aktion === "klaerung-oeffnen" ? "Klärungsvorgang eröffnet — es werden keine Werte ergänzt."
            : aktion === "klaerung-vermerken" ? "Vermerk gespeichert."
            : aktion === "klaerung-schliessen" ? "Klärungsvorgang geschlossen." : "Freigabe gespeichert.");
          return { ok: true, ...erg };
        } catch (e) {
          if (e && e.code === "KORREKTUR_DIFFERENZ_FEHLT" && e.differenz) return { ok: false, differenz: e.differenz };
          melde((e && e.message) || "Der Schritt ließ sich nicht ausführen.");
          return { ok: false };
        }
      },
      /* WP-15: neuer Stand einer Selbstauskunft (Antrag) in erfassung übernehmen. */
      uebernehmeSelbstauskunft: (pid, d, erg) => serverstandNachladen((s2) => ({ ...s2, mandanten: s2.mandanten.map((m) =>
        m.id !== (s2.session || {}).mandantId ? m
          : { ...m, erfassung: { ...(m.erfassung || {}), [`${pid}|${d}`]: erg.eintrag } }) })),
      korrekturBeantragen: async (datum, start, ende, pause, grund) => {
        try {
          const erg = await SP.korrekturAntrag(datum, start, ende, pause, grund);
          const k = `${sitz.person.id}|${datum}`;
          await serverstandNachladen((s2) => ({ ...s2, mandanten: s2.mandanten.map((m) => m.id !== (s2.session || {}).mandantId ? m
            : { ...m, einstempeln: { ...(m.einstempeln || {}), [k]: erg.eintrag } }) }));
          /* W193 Nacharbeit (Lücke 3): den Hinweis des Servers zeigen (Klärungsfall, Frist), sonst den festen Text. */
          melde(erg && typeof erg.hinweis === "string" && erg.hinweis ? erg.hinweis : "Antrag gestellt — die Leitung entscheidet. Dein Stempel bleibt unverändert.");
          return true;
        } catch (e) {
          /* W9-B6: die Begründung auch zurück ins Formular (am Feld), nicht nur in die Statuszeile. */
          const fehler = (e && e.message) || "Der Antrag ließ sich nicht stellen.";
          melde(fehler);
          return { fehler };
        }
      },
      korrekturEntscheiden: async (pid, datum, antragId, entscheidung, begruendung, nachklaerung) => {
        try {
          const erg = await SP.korrekturEntscheiden(pid, datum, antragId, entscheidung, begruendung, nachklaerung);
          const k = `${pid}|${datum}`;
          await serverstandNachladen((s2) => ({ ...s2, mandanten: s2.mandanten.map((m) => m.id !== (s2.session || {}).mandantId ? m
            : { ...m, einstempeln: { ...(m.einstempeln || {}), [k]: erg.eintrag },
              ...(erg.erfassung ? { erfassung: { ...(m.erfassung || {}), [k]: erg.erfassung } } : {}) }) }));
          melde(entscheidung === "genehmigt" ? korrekturMeldung(erg)
            : entscheidung === "abgelehnt" ? "Antrag abgelehnt — die Begründung steht am Antrag." : "Antrag zurückgezogen.");
          return true;
        } catch (e) {
          melde(e.message || "Die Entscheidung ließ sich nicht speichern.");
          /* W193 (F12 C): Klärungsfrist abgelaufen — die Ansicht bietet den nachträglichen Klärungsweg mit Begründung an. */
          return e && e.code === "KLAERUNGSFRIST_ABGELAUFEN" ? { nachklaerung: true } : false;
        }
      },
      /* W8-A: Einzelrecht „Lohnfreigabe“ erteilen/entziehen (POST /api/lohnfreigabe-recht); danach Bestand samt ETag, Verlauf und Nachrichten neu laden. */
      lohnfreigabeRechtSetzen: async (personId, erteilen) => {
        try {
          const erg = await SP.lohnfreigabeRecht({ personId, erteilen });
          const spiegeln = (s2) => ({ ...s2, mandanten: s2.mandanten.map((m) => {
            if (m.id !== (s2.session || {}).mandantId || !erg || !erg.ereignis) return m;
            const ev = erg.ereignis;
            const personen = (Array.isArray(m.personen) ? m.personen : []).map((p) => {
              if (String(p.id) !== String(ev.person)) return p;
              if (ev.aktion === "erteilt") {
                return { ...p, lohnfreigabe: { am: ev.am, von: ev.von, rolle: p.rolle, kennung: ev.kennung,
                  ...(ev.betreiberFreigabe === "ausstehend" ? { betreiberFreigabe: { status: "ausstehend", seit: ev.am } } : {}) } };
              }
              const { lohnfreigabe: _weg, ...rest } = p;
              return rest;
            });
            const verlauf = [...(Array.isArray(m.lohnfreigabeVerlauf) ? m.lohnfreigabeVerlauf : []), ev];
            return { ...m, personen, lohnfreigabeVerlauf: verlauf };
          }) });
          if (typeof serverstandNachladen === "function") await serverstandNachladen(spiegeln);
          melde(erteilen
            ? (erg && erg.hinweis ? `Lohnfreigaberecht erteilt — ${erg.hinweis}` : "Lohnfreigaberecht erteilt.")
            : "Lohnfreigaberecht entzogen.");
          return { ok: true, ...erg };
        } catch (e) {
          const fehler = (e && e.message) || "Das Lohnfreigaberecht ließ sich nicht ändern.";
          melde(fehler);
          return { ok: false, fehler, code: e && e.code, status: e && e.status };
        }
      },
      /* W8-A: Datenrettungsauftrag an einem offenen Klärungsfall (POST /api/korrektur-datenrettungsauftrag); danach Bestand neu laden. */
      datenrettungBeauftragen: async ({ art = "antrag", personId, datum, antragId, grund }) => {
        try {
          const erg = await SP.korrekturDatenrettungsauftrag({ art, personId, datum, antragId, grund });
          const schluessel = `${personId}|${datum}`;
          const spiegeln = (s2) => ({ ...s2, mandanten: s2.mandanten.map((m) => {
            if (m.id !== (s2.session || {}).mandantId || !erg || !erg.eintrag) return m;
            return art === "selbstauskunft"
              ? { ...m, erfassung: { ...(m.erfassung || {}), [schluessel]: erg.eintrag } }
              : { ...m, einstempeln: { ...(m.einstempeln || {}), [schluessel]: erg.eintrag } };
          }) });
          if (typeof serverstandNachladen === "function") await serverstandNachladen(spiegeln);
          melde("Datenrettungsauftrag vermerkt — der Fall bleibt offen.");
          return { ok: true, ...erg };
        } catch (e) {
          const fehler = (e && e.message) || "Der Datenrettungsauftrag ließ sich nicht speichern.";
          melde(fehler);
          return { ok: false, fehler, code: e && e.code, status: e && e.status };
        }
      },
      /* Lange Dienste zur Prüfung (WP-17, W1): Die Leitung bestätigt die
         gestempelte Zeit — seit WP-06 als Korrekturereignis mit Grund. */
      langerDienstBestaetigen: (pid, d) => {
        const e = (sitz.mandant.erfassung || {})[`${pid}|${d}`];
        /* Dauer 0 nie unverändert bestätigen (Nachprüfung B1). */
        if (!e || nurKorrekturGrund(e.grund)) return;      // WP-14b: Herbstnacht ebenso
        return akt.stempelKorrigieren(pid, d, e.start, e.ende, bestaetigungsGrund(e));
      },
      bestaetigeZeit: async (pid, d, start, ende, grund, zweiterAbschnitt, pause) => {
        if (!sitz.person || pid !== sitz.person.id) {
          /* Gestempelter Tag: nur als Korrektur (WP-06). */
          if ((sitz.mandant.einstempeln || {})[`${pid}|${d}`])
            return akt.stempelKorrigieren(pid, d, start, ende, grund || "Zeit durch die Leitung bestätigt", pause, zweiterAbschnitt);
          mUpd((m) => {
            /* Freigegebene Selbstauskunft: Der Antrag bleibt am Eintrag (der Server lässt ihn nicht entfernen), die Korrektur
               ist als solche gekennzeichnet; Pause und „ungeplant“ bleiben, soweit nicht neu angegeben. */
            const alt = (m.erfassung || {})[`${pid}|${d}`] || {};
            const bleibt = alt.selbstauskunft ? { selbstauskunft: alt.selbstauskunft, korrigiert: true,
              ...(alt.pause !== undefined ? { pause: alt.pause } : {}), ...(alt.ungeplant === true ? { ungeplant: true } : {}) } : {};
            return { ...m, erfassung: { ...(m.erfassung || {}), [`${pid}|${d}`]: { ...bleibt, start, ende, bestaetigt: true, grund: grund || "", pruefstand: PRUEFSTAND.PERSON,
              ...(pause === undefined || pause === null || pause === "" ? {} : { pause: Number(pause) }),
              ...(zweiterAbschnitt ? { zweiterAbschnitt } : {}) } } };
          }, null);
          return;
        }
        try {
          const erg = await SP.zeitBestaetigen(d, start, ende, grund, pause, zweiterAbschnitt);
          await serverstandNachladen((s2) => ({ ...s2, mandanten: s2.mandanten.map((m) => m.id !== (s2.session || {}).mandantId ? m
            : { ...m, erfassung: { ...(m.erfassung || {}), [`${pid}|${d}`]: erg.eintrag } }) }));
          /* W193 Nacharbeit: den Hinweis des Servers zeigen (Klärungsfall, Frist), sonst den festen Text. */
          melde(erg && typeof erg.hinweis === "string" && erg.hinweis ? erg.hinweis : "Zeit beantragt — sie zählt nach der Freigabe durch die Leitung.");
          return true;
        } catch (e) {
          melde(e.message || "Die Zeit ließ sich nicht bestätigen.");
          /* Der Grund auch zurück ins Blatt „Tatsächliche Zeit“, damit die Angaben dort stehen bleiben. */
          return { fehler: e.message || "Die Zeit ließ sich nicht bestätigen." };
        }
      },
      setzeEinschraenkung: (pid, k, v) => mUpd((m) => ({ ...m, personen: m.personen.map((p) => {
        if (p.id !== pid) return p;
        const e = { ...(p.einschraenkungen || {}), [k]: v };
        /* Das Kennzeichen „rein betrieblich“ gehört zur Zahl: ohne Zahl oder bei neuer Zahl ohne Leitung fällt es weg. */
        if (k === "maxDiensteWoche" && (!v || !darfHoechstzahlUeberschreiten(krankRolle(sitz)))) delete e.maxDiensteWocheBetrieblich;
        return { ...p, einschraenkungen: e };
      }) }), "Einsatzeinschränkung geändert"),
      /* E-13: Bestätigungsaufgabe zu einer vorläufigen Planänderung (Server: plan-vorlaeufig.mjs). „verwerfen“ verwirft nur
         die Mitteilung, nie die Planänderung. Danach den gespeicherten Stand nachladen (eigener Serverweg). */
      planMitteilungEntscheiden: async (id, entscheidung) => {
        try {
          const { status, daten } = await SP.planMitteilungEntscheiden(id, entscheidung);
          if (status === 200) {
            melde(entscheidung === "bestaetigen" ? "Bestätigt – die verbindliche Mitteilung ist verschickt."
              : "Mitteilung verworfen. Die Planänderung selbst bleibt; bitte ggf. im Plan korrigieren.");
            if (typeof serverstandNachladen === "function") await serverstandNachladen((s2) => s2);
          } else {
            melde(planMitteilungFehlertext(status, daten));
          }
        } catch (e) {
          melde((e && e.message) || "Die Aufgabe ließ sich nicht erledigen.");
        }
      },
      /* Postfach: Sprung zur betroffenen Ansicht (nur Ziele aus mitteilungsSprung, also aus der eigenen Navigation). */
      mitteilungAnsehen: (ansicht) => { setView(ansicht); k.setDetail(null); },
      alleGelesen: () => mUpd((m) => ({ ...m, nachrichten: (m.nachrichten || []).map((n) =>
        n.personId === sitz.person.id ? { ...n, gelesen: true } : n) }), null),
      loescheAbweichung: (pid, d) => zelleSetzen(k, { pid, d, zurueck: true }, () => mUpd((m) => { const ab = { ...m.abweichungen }; delete ab[`${pid}|${d}`]; return { ...m, abweichungen: ab }; }, null)),
      setzeZyklusTag: (i, v) => mUpd((m) => ({ ...m, zyklus: { ...m.zyklus, tage: m.zyklus.tage.map((d, k) => (k === i ? v : d)), vorlage: null } }), "Schichtfolge geändert"),
      setzeZyklusWochen: (w) => mUpd((m) => ({ ...m, zyklus: { ...m.zyklus, wochen: w,
        tage: Array.from({ length: w * 7 }, (_, i) => m.zyklus.tage[i] || "-"), vorlage: null } }), "Zykluslänge geändert"),
      ladeVorlage: (vid) => mUpd((m) => {
        const v = VORLAGEN.find((x) => x.id === vid); if (!v) return m;
        return { ...m, zyklus: { wochen: v.wochen, tage: [...v.tage], vorlage: v.id },
          dienstarten: m.dienstarten.map((d) => v.zeiten[d.id] ? { ...d, start: v.zeiten[d.id][0], ende: v.zeiten[d.id][1] } : d) };
      }, "Vorlage geladen"),
      setzeVersatz: (eid, tage) => mUpd((m) => ({ ...m, einheiten: m.einheiten.map((e) => e.id === eid
        ? { ...e, versatzTage: tage, versatz: Math.round(tage / 7) } : e) }), "Startpunkt geändert"),
      /* IMP-6 Oberfläche: mehrere Schichtmodelle je Person. Die Ansicht (schichtmodelle.jsx) hat den Entwurf mit derselben
         Bibliothek wie der Server geprüft; Wann/Wer/Version setzt der Server. Keine Wirkung auf die Planrechnung. */
      setzeSchichtmodelle: (liste, text) => mUpd((m) => mitModellen(m, liste), text || "Schichtmodelle geändert"),
      setzeSchichtmodellZuordnungen: (pid, liste, text) => mUpd((m) => mitZuordnungen(m, pid, liste), text || "Schichtmodell-Zuordnung geändert"),
      /* W202 (P2-24 (b)): Fassungen eines Modells mit Gültigkeitsbeginn; geprüft wie oben, Wann/Wer/Version vom Server. */
      setzeSchichtmodellFassungen: (modellId, liste, text) => mUpd((m) => mitFassungen(m, modellId, liste), text || "Fassungen des Schichtmodells geändert"),

      /* --- Dienstarten --- */
      neueDienstart: (f) => mUpd((m) => {
        const id = f.kurz && !m.dienstarten.some((d) => d.id === f.kurz) ? f.kurz : uid("d").toUpperCase().slice(-4);
        return { ...m, dienstarten: [...m.dienstarten, { ...f, id }] };
      }, `Dienstart „${f.name}" angelegt`),
      /* W189 (F31 a): Archivstand und Verlauf bleiben beim Bearbeiten erhalten (das Formular kennt sie nicht). */
      aendereDienstart: (id, f) => mUpd((m) => ({ ...m, dienstarten: m.dienstarten.map((d) => d.id === id ? { ...f, id,
        ...(d.archiviert === true ? { archiviert: true } : {}), ...(Array.isArray(d.archivVerlauf) ? { archivVerlauf: d.archivVerlauf } : {}) } : d) }), `Dienstart „${f.name}" geändert`),
      /* W189 (F31 a): archivieren bzw. reaktivieren — nur Leitung und Planung (der Server prüft org.edit/pattern.edit und
         setzt den Verlauf). Archiviert: für neue Einteilungen nicht mehr angeboten, die Historie bleibt. */
      archiviereDienstart: (id, an) => mUpd((m) => ({ ...m, dienstarten: m.dienstarten.map((d) => {
        if (d.id !== id) return d;
        if (an) return { ...d, archiviert: true };
        const { archiviert: _weg, ...rest } = d;
        return rest;
      }) }), an ? "Dienstart archiviert" : "Dienstart reaktiviert"),
      /* E-15: Bedarf je Einheit ({} = kein Bedarf hinterlegt; der Server prüft Form und Recht, einheitsbedarf.mjs). */
      setzeEinheitBedarf: (eid, bedarf) => mUpd((m) => ({ ...m, einheiten: (m.einheiten || []).map((e) => (e && e.id === eid ? { ...e, bedarf } : e)) }),
        "Bedarf je Einheit geändert"),
      loescheDienstart: (id) => mUpd((m) => {
        const zTreffer = (m.zyklus && Array.isArray(m.zyklus.tage) ? m.zyklus.tage : []).filter((t) => gleichId(t, id)).length;
        const abwTreffer = Object.values(m.abweichungen || {}).filter((v) => gleichId(v, id)).length;
        const n = zTreffer + abwTreffer;
        const weitere = [];
        const bedarfN = (Array.isArray(m.einheiten) ? m.einheiten : [])
          .filter((e) => e && e.bedarf && typeof e.bedarf === "object" && !Array.isArray(e.bedarf)
            && Object.keys(e.bedarf).some((k) => gleichId(k, id))).length;
        if (bedarfN > 0) weitere.push(`${bedarfN}× Bedarf je Einheit`);
        const ausschrN = (Array.isArray(m.ausschreibungen) ? m.ausschreibungen : [])
          .filter((a) => a && a.status === "offen" && gleichId(a.dienstId, id)).length;
        if (ausschrN > 0) weitere.push(`${ausschrN}× offene Ausschreibung`);
        const selbstN = (Array.isArray(m.selbstplanung) ? m.selbstplanung : [])
          .reduce((acc, r) => acc + (r && r.status === "offen" && Array.isArray(r.eintraege)
            ? r.eintraege.filter((e) => e && gleichId(e.dienstId, id)).length : 0), 0);
        if (selbstN > 0) weitere.push(`${selbstN}× offene Selbstplanung`);
        const anfrN = (Array.isArray(m.anfragen) ? m.anfragen : [])
          .filter((a) => a && a.status === "offen" && gleichId(a.dienstId, id)).length;
        if (anfrN > 0) weitere.push(`${anfrN}× offene Anfrage`);
        const ortN = m.einsatzortAm && typeof m.einsatzortAm === "object" && !Array.isArray(m.einsatzortAm)
          ? Object.values(m.einsatzortAm).filter((e) => e && typeof e === "object" && gleichId(e.dienstId, id)).length : 0;
        if (ortN > 0) weitere.push(`${ortN}× Tageszuordnung Einsatzort`);
        const aufgN = (Array.isArray(m.aufgaben) ? m.aufgaben : [])
          .filter((a) => a && Array.isArray(a.dienstarten) && a.dienstarten.some((dk) => gleichId(dk, id))).length;
        if (aufgN > 0) weitere.push(`${aufgN}× Aufgabe`);
        const kompN = (Array.isArray(m.kompetenzen) ? m.kompetenzen : [])
          .filter((k2) => k2 && Array.isArray(k2.pflichtFuer) && k2.pflichtFuer.some((dk) => gleichId(dk, id))).length;
        if (kompN > 0) weitere.push(`${kompN}× Kompetenz`);
        if (n > 0) {
          /* W189 (F31 a): Nur noch vergangene Dienste? Dann ist Archivieren der Weg (Server: DIENSTART_VERWENDET, archivierbar). */
          if (!weitere.length && nurVergangenVerwendet(m, id, heute())) {
            melde(`Dienstart wird noch ${n}× in vergangenen Diensten verwendet. Stattdessen archivieren: Dann wird sie für neue Einteilungen nicht mehr angeboten.`);
          } else {
            melde(weitere.length
              ? `Dienstart wird noch ${n}× verwendet (${weitere.join(", ")}).`
              : `Dienstart wird noch ${n}× verwendet.`);
          }
          return m;
        }
        if (weitere.length) {
          melde(`Dienstart wird noch verwendet (${weitere.join(", ")}). Bitte zuerst dort ändern oder entfernen.`);
          return m;
        }
        /* IMP-6: Ein Schichtmodell, das die Dienstart nennt, sperrt das Löschen (Server: 403 DIENSTART_VERWENDET). */
        const sm = modelleMitDienstart(m, id);
        /* Review #423 H3: Den Weg nur nennen, wenn diese Sitzung ihn hat (Schalter an und Pflegerecht wie der Server). */
        if (sm.length) { melde(`Dienstart wird noch im Schichtmodell „${sm[0].name}“ verwendet. ${schichtmodellPflegeAn() && darfSchichtmodelle(sitz)
          ? "Bitte zuerst das Schichtmodell ändern (Schichtfolge, Abschnitt „Schichtmodelle je Person“)."
          : "Schichtmodelle ändern Planung oder Leitung; bitte dort melden."}`); return m; }
        return { ...m, dienstarten: m.dienstarten.filter((d) => d.id !== id) };
      }, "Dienstart gelöscht"),

      /* --- Personal --- */
      neuePerson: (f) => {
        /* Datenreview PR #130 (4): ein geleertes Datumsfeld speichert null (nicht ""), ein ungültiges wird
           abgewiesen — vor dem Speichern, damit kein Protokolleintrag „angelegt“ ohne Person entsteht. */
        const e = eintrittPruefen(f.eintritt);
        if (!e.ok) { melde(e.fehler); return { fehler: e.fehler }; }
        /* Personalnummer (optional): dieselbe Prüfung wie bei den Stammdaten; der Server weist ein Doppel ohnehin ab. */
        const nummer = String(f.personalnummer ?? "").trim();
        const nrFehler = nummer ? personalnummerFehler(sitz && sitz.mandant, {}, nummer) : null;
        if (nrFehler) { melde(nrFehler); return { fehler: nrFehler }; }
        mUpd((m) => ({ ...m, personen: [...m.personen, {
        id: uid("p"), vorname: f.vorname, nachname: f.nachname, funktion: f.funktion || "",
        ...(nummer ? { personalnummer: nummer } : {}),
        /* IMP-1 Review: keine erfundene Adresse — ohne Angabe bleibt die E-Mail leer. */
        email: f.email || "",
        zugehoerigkeit: [{ ab: e.wert, einheitId: f.einheitId }], eintritt: e.wert, austritt: null,
        wochenstunden: f.wochenstunden, urlaubsanspruch: f.urlaubsanspruch, urlaubsuebertrag: 0, stundenuebertrag: 0,
        qualifikationen: [], einfuehrung: { erledigt: false, schritt: 0 }, rolle: f.rolle,
        bereich: ["leitung", "planer", "betriebsrat"].includes(f.rolle) ? "ALLE" : f.einheitId, status: "aktiv",
        /* Entscheidung 2026-12-12: gewählte Arbeitstage als Arbeitszeitverteilung ab Eintritt (ohne Eintritt ab heute). */
        ...(Array.isArray(f.arbeitstage) && f.arbeitstage.length ? { arbeitszeitverteilung: [{ ab: e.wert || heute(), tage: [...f.arbeitstage] }] } : {}) }] }),
        `${f.vorname} ${f.nachname} angelegt als ${rollenName(sitz && sitz.mandant, f.rolle)}`);
        /* ANW-T03-2: sichtbare Bestätigung, mit der Folge für die Planung. */
        melde(`${f.vorname} ${f.nachname} wurde angelegt.${e.wert === null ? " Eintritt fehlt: noch nicht planbar."
          : e.wert > heute() ? ` Planbar ab ${e.wert.split("-").reverse().join(".")}.` : ""}`);
        return true;
      },
      /* Datenreview PR #130 (2): Eintritt bearbeiten — leer behält das bestehende Datum, gültig wird übernommen,
         ungültig ist ein Fehler (eintrittUebernehmen). */
      setzeEintritt: (pid, roh) => {
        /* Review W14 L-1: Reicht die Verlegung der ersten Zugehörigkeit in einen Monat mit freigegebenem Plan, wird zuerst
           nachgefragt (Dienste dieser Monate ändern sich). Ohne Zusage bleibt alles, wie es war. */
        const vorher = sitz && sitz.mandant && Array.isArray(sitz.mandant.personen) ? sitz.mandant.personen.find((x) => x.id === pid) : null;
        const rv = vorher ? eintrittUebernehmen(vorher, roh) : null;
        const plan = rv && rv.ok ? eintrittVerlegung(vorher, rv.wert, sitz.mandant.freigaben) : null;
        const ausfuehren = (freigabeBestaetigt) => mUpd((m) => {
          const p = m.personen.find((x) => x.id === pid); if (!p) return m;
          const r = eintrittUebernehmen(p, roh);
          if (!r.ok) { melde(r.fehler); return m; }
          if (r.wert === (p.eintritt === undefined ? null : p.eintritt)) return m;
          /* W9-B3: Ein vorverlegter Eintritt verlegt den Beginn der ersten Zugehörigkeit mit, wenn sie später begann — sonst gehört die
             Person dazwischen keiner Schichtgruppe an (Selbststart: Zugehörigkeit ab Starttag). Spätere Abschnitte bleiben. */
          const v = eintrittVerlegung(p, r.wert, m.freigaben);
          /* Fail-safe: Ohne Zusage nie in einen freigegebenen Monat verlegen (etwa wenn der Stand sich inzwischen geändert hat). */
          if (v && v.freigegeben.length && !freigabeBestaetigt) {
            melde("Eintritt nicht geändert: Die Verlegung reicht in einen freigegebenen Monat."); return m; }
          const zug = Array.isArray(p.zugehoerigkeit) ? p.zugehoerigkeit : null;
          const erste = v && zug ? zug.find((z) => z.ab === v.von) : null;
          const zugehoerigkeit = erste ? zug.map((z) => (z === erste ? { ...z, ab: r.wert } : z)) : p.zugehoerigkeit;
          /* L-1: nicht still — der Hinweis nennt die Verlegung und ab wann die Dienste neu berechnet werden. */
          if (v) melde(`${`${p.vorname || ""} ${p.nachname || ""}`.trim() || "Person"}: Eintritt ${fKurz(r.wert)} — erste Zugehörigkeit von `
            + `${fKurz(v.von)} auf ${fKurz(v.auf)} verlegt, Dienste ab ${fKurz(v.auf)} neu berechnet.`);
          return { ...m, personen: m.personen.map((x) => (x.id === pid ? { ...x, eintritt: r.wert, ...(zug ? { zugehoerigkeit } : {}) } : x)) };
        }, "Eintritt geändert");
        if (plan && plan.freigegeben.length) {
          const monate = plan.freigegeben.map((ym) => monatText(ym)).join(", ");
          const frage = `Der Eintritt verlegt die erste Zugehörigkeit von ${fKurz(plan.von)} auf ${fKurz(plan.auf)}. Davon ist der freigegebene Plan `
            + `für ${monate} betroffen: Dienste ab ${fKurz(plan.auf)} werden neu berechnet. Trotzdem ändern?`;
          return mitBestaetigung(frage,
            { titel: "Eintritt ändern?", jaText: "Trotzdem ändern", neinText: "Abbrechen", gefahr: true },
            () => ausfuehren(true),
            undefined,
            () => melde("Eintritt nicht geändert: Die Verlegung reicht in einen freigegebenen Monat."));
        }
        ausfuehren(false);
      },
      setzeRolle: (pid, r) => mUpd((m) => {
        const p = (m.personen || []).find((x) => x.id === pid);
        if (!p) return m;
        const aktivL = (x) => x.rolle === "leitung" && (x.status === undefined || x.status === null || x.status === "aktiv")
          && !x.anonym && !x.austritt && !x.zugangRuht;
        const leitungen = (m.personen || []).filter(aktivL);
        if (aktivL(p) && r !== "leitung" && leitungen.length <= 1) {
          melde("Der letzte Zugang mit Organisationsleitung kann nicht umgestellt werden."); return m; }
        melde(`${p.vorname} ${p.nachname}: ${rollenName(m, r)}.`);
        return { ...m, personen: m.personen.map((x) => x.id === pid ? { ...x, rolle: r, rolleSeit: heute(),
          rolleVerlauf: [...(x.rolleVerlauf || [{ ab: x.rolleSeit || x.eintritt, rolle: x.rolle }]), { ab: heute(), rolle: r }],
          bereich: ["leitung", "planer", "betriebsrat"].includes(r) ? "ALLE" : (x.bereich === "ALLE" ? einheitAm(x, heute()) : x.bereich) } : x) };
      }, "Zugangsart geändert"),
      versetze: (pid, eid, ab) => mUpd((m) => ({ ...m, personen: m.personen.map((p) => p.id === pid
        ? { ...p, zugehoerigkeit: zugehoerigkeitSortiert([...p.zugehoerigkeit.filter((z) => z.ab !== ab), { ab, einheitId: eid }]) } : p) }), "Versetzung eingetragen"),
      /* W250: erst prüfen und bei weiter Rückdatierung nachfragen — vor dem Speichern, sonst entstünde ein Protokolleintrag ohne Wirkung. */
      setzeAustritt: (pid, roh) => {
        const d = roh ? String(roh).trim() || null : null;
        const vorher = ref.current.mandanten.find((x) => x.id === ref.current.session.mandantId)?.personen.find((x) => x.id === pid);
        if (typeof roh === "string" && !d && (!vorher || !vorher.austritt)) return;
        const ausfuehren = () => {
          /* S1: War der Austritt schon wirksam, hebt seine Rücknahme oder Verschiebung die Sperre des Zugangs nicht auf. */
          if (vorher && vorher.austritt && vorher.austritt < heute() && (!d || d >= heute()))
            melde(`Ein früherer Zugang bleibt gesperrt. ${neuVergebenText(vorher.rolle)}`);
          mUpd((m) => ({ ...m, personen: m.personen.map((p) => p.id === pid ? { ...p, austritt: d } : p) }),
            d ? "Austritt eingetragen" : "Austritt zurückgenommen");
        };
        if (d) {
          const p = vorher;
          const fehler = austrittWertFehler(d, p && aktuellerBeginn(p));
          if (fehler) { melde(fehler); return; }
          /* Wie beim Rollenwechsel: Ohne eine verbleibende Organisationsleitung käme niemand mehr in die Verwaltung. */
          const alle = ref.current.mandanten.find((x) => x.id === ref.current.session.mandantId)?.personen || [];
          const aktivL = (x) => x.rolle === "leitung" && (x.status === undefined || x.status === null || x.status === "aktiv")
            && !x.anonym && !x.austritt && !x.zugangRuht;
          if (p && p.rolle === "leitung" && !alle.some((x) => x.id !== pid && aktivL(x))) {
            melde("Für die letzte Organisationsleitung kann kein Austritt eingetragen werden. Erst eine Nachfolge bestimmen."); return; }
          /* S1: Ein schon wirksamer Austritt beendet den Zugang; bei einer Leitung kann ihn danach niemand neu vergeben. */
          const endet = p && p.rolle === "leitung" && d < heute() && !(p.austritt && p.austritt < heute());
          const weit = austrittWeitZurueck(d, heute());
          const tagText = d.split("-").reverse().join(".");
          if (weit || endet) {
            const frage = [weit ? `Der Austritt ${tagText} liegt mehr als 12 Monate zurück.` : `Austritt zum ${tagText} eintragen?`,
              "Der Zugang endet damit sofort und bleibt auch nach einer Rücknahme gesperrt.",
              p && p.rolle === "leitung" ? NEU_VERGEBEN_LEITUNG : "",
              weit ? "Der nächste Löschlauf kann die Person unwiderruflich anonymisieren. Trotzdem eintragen?" : ""].filter(Boolean).join(" ");
            return mitBestaetigung(frage,
              { titel: "Austritt eintragen?", jaText: "Austritt eintragen", neinText: "Abbrechen", gefahr: true },
              ausfuehren);
          }
        }
        ausfuehren();
      },
      toggleQual: (pid, qid) => mUpd((m) => ({ ...m, personen: m.personen.map((p) => p.id === pid
        ? { ...p, qualifikationen: p.qualifikationen.includes(qid) ? p.qualifikationen.filter((x) => x !== qid) : [...p.qualifikationen, qid] } : p) }), null),
      /* `wahl` kommt aus der Rückfrage (einteilungsfrage.jsx): `freigeben` = die freizugebenden Einteilungen, [] = stehen lassen. */
      neueAbwesenheit: (pid, art, von, bis, wahl) => {
        /* Doppelabwesenheit nur bewusst; mit `wahl` ist die Frage schon beantwortet. */
        const hinweis = !wahl && eintragHinweis(stand(), [pid], art, von, bis);
        if (hinweis && !bewusstBestaetigt(hinweis)) { melde("Abwesenheit nicht eingetragen."); return; }
        if (!wahl && erstFragen({ pid, art, von, bis })) return;
        mitFreigabeSchreiben(k, (m) => ({ ...m, abwesenheiten: [...m.abwesenheiten,
          { id: uid("a"), personId: pid, art, von, bis, notiz: "" }] }), gewaehlt(wahl), "Abwesenheit eingetragen");
        melde("Abwesenheit eingetragen.");
      },
      /* Am Befund „Dienst trotz Abwesenheit“. */
      dienstFreigeben: (pid, d) => {
        const z = einteilungenImZeitraum(sitz, stand(), pid, d, d, { amBefund: true })[0];
        if (!z) { melde("An diesem Tag steht keine Einteilung mehr."); return; }
        if (z.hindernis) { melde(`Nicht freigegeben: ${HINDERNIS_TEXT[z.hindernis]}.`); return; }
        mitFreigabeSchreiben(k, null, [z], "Dienst freigegeben");
        /* Vor gestern kann der Server einen Plan-Nachtrag verlangen — dann ist noch nichts gespeichert. */
        if (!vorGestern(d)) melde(`Dienst am ${fKurz(d)} freigegeben.`);
      },
      loescheAbwesenheit: (aid) => mUpd((m) => ({ ...m, abwesenheiten: m.abwesenheiten.filter((a) => a.id !== aid) }), "Abwesenheit gelöscht"),

      /* --- Anträge --- */
      /* Zweimal derselbe Antrag ist keiner.

         Ein Doppelklick auf „Antrag stellen" — auf dem Telefon im Bus,
         bei stockender Verbindung der Normalfall — legte zwei offene
         Anträge derselben Person für denselben Zeitraum an. Die Planung
         sah doppelt, genehmigte einmal und ließ den zweiten stehen.

         Gefunden wird über Person, Art und Zeitraum, nicht über die
         Kennung: Die ist bei jedem Klick eine neue. */
      /* „Antrag abgesendet.“ erst, wenn der Server den Stand mit dem Antrag angenommen hat. Liefert true oder { fehler }.
         Erneutes Senden eines noch nicht gespeicherten Antrags legt keinen zweiten an, sondern sendet ihn noch einmal. */
      stelleAntrag: (a) => {
        const mid = sitz.mandant.id;
        const typ = a.typ || "abwesenheit";
        const tauschPartner = (x) => (x.partnerId === null || x.partnerId === undefined || x.partnerId === "" ? "" : String(x.partnerId));
        const tauschDienst = (x) => (x.dienstId === null || x.dienstId === undefined || x.dienstId === "" ? "" : String(x.dienstId));
        const schluessel = JSON.stringify(typ === "tausch"
          ? [mid, sitz.person.id, typ, a.art, a.von, a.bis, tauschPartner(a), tauschDienst(a)]
          : [mid, sitz.person.id, typ, a.art, a.von, a.bis]);
        const schonDa = (stand().anfragen || []).find((x) => x.personId === sitz.person.id
          && x.status === "offen" && (x.typ || "abwesenheit") === typ
          && x.art === a.art && x.von === a.von && x.bis === a.bis
          && (typ !== "tausch" || (tauschPartner(x) === tauschPartner(a) && tauschDienst(x) === tauschDienst(a))));
        const wartend = antragLaeufe.get(schluessel);
        if (schonDa) {
          if (!wartend || wartend.id !== schonDa.id) { melde("Dieser Antrag liegt bereits offen vor."); return Promise.resolve(true); }
          const antwort = antragAntwort(wartend);
          const nichts = () => antragMelden(wartend, { fehler: ANTRAG_OFFEN });
          if (Object.keys(a).some((f) => JSON.stringify(a[f]) !== JSON.stringify(schonDa[f])))
            mUpd((m) => ({ ...m, anfragen: m.anfragen.map((x) => (x.id === wartend.id ? { ...x, ...a } : x)) }), null);
          else if (SP.ausstehend()) SP.nochmalSchreiben().then((r) => { if (r && (r.nichts || r.gesperrt || r.fremd)) nichts(); }, nichts);
          else if (!SP.schreibenAusstehend()) nichts();
          return antwort;
        }
        const lauf = { id: uid("r"), warten: new Set() };
        antragLaeufe.set(schluessel, lauf);
        const antwort = antragAntwort(lauf);
        SP.bestaetigungErwarten((b) => (b.mandanten || []).some((m) => m.id === mid && (m.anfragen || []).some((x) => x.id === lauf.id)),
          () => { if (antragLaeufe.get(schluessel) === lauf) antragLaeufe.delete(schluessel); melde("Antrag abgesendet."); antragMelden(lauf, true); },
          () => antragMelden(lauf, { fehler: ANTRAG_OFFEN }));
        /* Tausch mit festem Partner: beginnt „offen“ — die Zusage gibt die Gegenseite (der Server setzt den Wert ohnehin). */
        mUpd((m) => ({ ...m, anfragen: [{ id: lauf.id, personId: sitz.person.id, status: "offen",
          erstellt: jetzt(), antwort: "", ...a, ...(a.typ === "tausch" && a.partnerId ? { partnerAntwort: "offen" } : {}) }, ...m.anfragen] }), "Antrag gestellt");
        return antwort; },
      zieheAntragZurueck: (id) => {
        const a0 = (stand().anfragen || []).find((a) => a.id === id);
        if (!a0 || (a0.status !== undefined && a0.status !== "offen")) { melde("Der Antrag ist bereits entschieden und kann nicht zurückgezogen werden."); return; }
        mUpd((m) => ({ ...m, anfragen: m.anfragen.filter((a) => a.id !== id || (a.status !== undefined && a.status !== "offen")) }), "Antrag zurückgezogen");
      },
      /* Review W10 M-12 (a): Zusage und Absage über den Server (POST /api/einsatz-zusagen bzw. -absagen), nie über den
         PUT — der verwarf sie für Beschäftigte still. Status, Abweichung und Einspringer-Eintrag setzt der Server. */
      beantworteEinsatz: (id, ja) => einsatzBeantworten(k, id, ja === true),
      /* Die gewählte Gegenseite eines Tauschs sagt zu oder ab (server/lib/tausch-gegenseite.mjs). Zusage und Absage setzt nur sie
         selbst; eine Absage beendet den Antrag, die Zusage geht zur Entscheidung an die Planung. Die Mitteilung erzeugt der Server. */
      tauschAntworten: (id, ja) => {
        const a0 = (stand().anfragen || []).find((x) => x.id === id);
        if (!a0 || a0.typ !== "tausch" || a0.status !== "offen" || a0.partnerId === null || a0.partnerId === undefined || a0.partnerId === ""
          || String(a0.partnerId) !== String(sitz.person.id) || (a0.partnerAntwort && a0.partnerAntwort !== "offen")) {
          melde("Diese Tauschanfrage ist nicht mehr offen. Nichts geändert."); return;
        }
        const mid = sitz.mandant.id, wunsch = ja ? "zugestimmt" : "abgelehnt";
        SP.bestaetigungErwarten((b) => (b.mandanten || []).some((x) => x.id === mid && (x.anfragen || []).some((y) => y.id === id && y.partnerAntwort === wunsch)),
          () => melde(ja ? "Zustimmung gespeichert. Die Planung entscheidet." : "Absage gespeichert. Der Tausch findet nicht statt."), () => {});
        mUpd((m) => {
          const cur = (m.anfragen || []).find((x) => x.id === id);
          if (!cur || cur.typ !== "tausch" || cur.status !== "offen" || cur.partnerId === null || cur.partnerId === undefined || cur.partnerId === ""
            || String(cur.partnerId) !== String(sitz.person.id) || (cur.partnerAntwort && cur.partnerAntwort !== "offen")) return m;
          return { ...m, anfragen: m.anfragen.map((x) => (x.id === id ? { ...x, partnerAntwort: wunsch } : x)) };
        }, ja ? "Tausch zugestimmt" : "Tausch abgelehnt");
      },
      /* Die Planung nimmt eine offene Einsatzanfrage („Wer kann einspringen?“) zurück. Zusage und Absage gibt nur die angefragte
         Person (beantworteEinsatz); „Genehmigen“ und „Ablehnen“ der Anträge passen hier nicht (falscher Text an die Person). */
      einsatzanfrageZurueckziehen: (id) => {
        const a0 = (stand().anfragen || []).find((x) => x.id === id);
        if (!a0 || a0.typ !== "einsatz" || a0.status !== "offen") { melde("Die Anfrage ist inzwischen beantwortet. Nichts geändert."); return; }
        const wer = `${sitz.person.vorname} ${sitz.person.nachname}`;
        const jetzt = new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
        mUpd((m) => {
          const a = m.anfragen.find((x) => x.id === id); if (!a || a.status !== "offen") return m;
          const istSystem = a.angebotTyp === "system" && a.angebotDienst === "ausfallkette";
          melde(istSystem
            ? "System-Einsatzanfrage zurückgezogen. Die Ausfallkette wird beim Speichern automatisch weitergeleitet."
            : "Einsatzanfrage zurückgezogen.");
          return { ...m, anfragen: m.anfragen.map((x) => (x.id === id
            ? { ...x, status: "abgelehnt", antwort: "Von der Planung zurückgezogen", entschieden: jetzt, durch: wer } : x)),
            nachrichten: [baueMitteilung(m, a.personId, "antragEntschieden", `Einsatzanfrage für ${fKurz(a.von)} zurückgezogen`,
              "Die Planung hat die Anfrage zurückgezogen. Du musst nichts tun.", "meine"), ...(m.nachrichten || [])].filter(behalten) };
        }, "Einsatzanfrage zurückgezogen");
      },
      entscheideAntrag: (id, ja, text, wahl) => {
        /* Erst die letzte Stufe trägt die Abwesenheit ein — nur dann wird nach Einteilungen gefragt. */
        const m0 = stand();
        const a0 = (m0.anfragen || []).find((x) => x.id === id);
        /* Entschieden wird nur ein offener Antrag: ein zweites Mal (Sammelauswahl, Rückfrage offen) trüge die Abwesenheit
           doppelt ein, tauschte Dienste zurück oder ließe sie trotz „abgelehnt“ stehen. */
        if (!a0 || a0.status !== "offen") { melde("Der Antrag ist inzwischen entschieden. Nichts geändert."); return; }
        const veraltet = ja ? genehmigungVeraltet(m0, a0) : null;
        if (veraltet) { melde(veraltet); return; }
        /* Harte Schutzbefunde sperren auch hier (wie beim Zuteilen in der Tauschbörse, Kette B), für beide Seiten des Tauschs. */
        const konflikte = ja && a0.typ === "tausch" ? tauschKonflikte(m0, a0) : null;
        if (konflikte && konflikte.sperre) { melde(`Nicht möglich: ${konflikte.sperre}. Nichts geändert.`); return; }
        if (ja && !wahl && a0.typ === "abwesenheit"
          && genehmigungsStand(m0, { ...a0, freigaben: [...(a0.freigaben || []), {}] }).fertig) {
          const hinweis = abwesenheitHinweis(m0, a0);
          if (hinweis && !bewusstBestaetigt(hinweis)) { melde("Nicht genehmigt, der Antrag bleibt offen."); return; }
          if (erstFragen({ antragId: id, pid: a0.personId, art: a0.art, von: a0.von, bis: a0.bis, text })) return;
        }
        mitFreigabeSchreiben(k, (m) => {
        const a = m.anfragen.find((x) => x.id === id); if (!a || a.status !== "offen") return m;
        const wer = `${sitz.person.vorname} ${sitz.person.nachname}`;
        const jetzt = new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
        const entschieden = (status) => (x) => (x.anfragen || []).some((y) => y.id === id && y.status === status
          && y.entschieden === jetzt && y.durch === wer);
        // Mehrstufige Genehmigung: erst wenn alle Stufen erteilt sind, gilt der
        // Antrag als genehmigt. Eine Ablehnung beendet den Vorgang sofort.
        if (ja) {
          const freigaben = [...(a.freigaben || []), { von: wer, zeit: jetzt }];
          const st = genehmigungsStand(m, { ...a, freigaben });
          if (!st.fertig) {
            meldeNachSpeichern(`Mitgezeichnet. Es fehlt noch ${st.offen === 1 ? "eine Freigabe" : `${st.offen} Freigaben`} durch ${st.naechste}.`,
              m.id, (x) => (x.anfragen || []).some((y) => y.id === id && (y.freigaben || []).some((f) => f.von === wer && f.zeit === jetzt)));
            return { ...m, anfragen: m.anfragen.map((x) => x.id === id ? { ...x, freigaben } : x) };
          }
          const erg = antragUmsetzen(m, a);
          meldeNachSpeichern(`Antrag genehmigt${(a.freigaben || []).length ? " — alle Stufen erteilt" : ""}.`, m.id, entschieden("genehmigt"));
          return { ...erg, anfragen: erg.anfragen.map((x) => x.id === id
            ? { ...x, status: "genehmigt", freigaben, entschieden: jetzt, durch: wer, antwort: text || "" } : x),
            nachrichten: [...(a.typ === "tausch" ? tauschEntscheidungMitteilungen(m, a, true, text, baueMitteilung, fKurz)
              : [baueMitteilung(m, a.personId, "antragEntschieden", "Antrag genehmigt", `${abwArt(a.art).label} ${fKurz(a.von)} wurde genehmigt.${text ? " " + text : ""}`, "meine")]),
              ...(erg.nachrichten || [])].filter(behalten) };
        }
        meldeNachSpeichern("Antrag abgelehnt.", m.id, entschieden("abgelehnt"));
        return { ...m, anfragen: m.anfragen.map((x) => x.id === id
          ? { ...x, status: "abgelehnt", entschieden: jetzt, durch: wer, antwort: text || "" } : x),
          /* W8 (2026-12-03): wie die Genehmigung antragEntschieden — nicht planGeaendert (dringend, Betreff „Dienstplan geändert“, E-13). */
          nachrichten: [...(a.typ === "tausch" ? tauschEntscheidungMitteilungen(m, a, false, text, baueMitteilung, fKurz)
            : [baueMitteilung(m, a.personId, "antragEntschieden", "Antrag abgelehnt", `${abwArt(a.art).label} ${fKurz(a.von)} wurde abgelehnt.${text ? " " + text : ""}`, "meine")]),
            ...(m.nachrichten || [])].filter(behalten) };
        }, gewaehlt(wahl), "Antrag entschieden");
      },
  };
}
