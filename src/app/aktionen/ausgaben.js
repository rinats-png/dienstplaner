/* WP-39: Aktionen aus dem Aktionsobjekt `akt` in src/App.jsx (AppInnen), Text unveraendert.
   Der Kontext k kommt aus AppInnen (useMemo von akt) und traegt dieselben Werte wie vorher der Abschluss. */
import { faelligePersonen, faelligeText } from "../../../server/lib/austritt.mjs";
import { anonymisiere as anonymPerson, vorschau as loeschVorschau, berichtstext as loeschBericht, raeumen as loeschlaufAusfuehren } from "../../aufbewahrung.js";
import { heute, fKurz } from "../../lib/datum.js";
import { datenauskunft, lohnWarnung, zuschlagRueckfrage, planAnteilHinweis, zuschlagWert, ungeprueftBegleitdatei, betriebMitKonten, aktiveImZeitraum, personTag, abwArt, kontoSichtbar, personAktivInLohnausgabe, freezeStatus } from "../../lib/fachlogik.js";
import { lade } from "../../lib/download.js";
import { dateiTeil } from "../../lib/dateiname.js";
import { kalenderDatei } from "../../lib/kalenderdatei.js";
import { auskunftVomServer } from "../../lib/auskunft-ausgabe.js";
import { exportWarnung } from "../../istdaten.js";
import { csvText, csvDatei } from "../../csvfeld.js";
import { einheitAm } from "../../../server/lib/fachpruefung.mjs";
import { n1Ist } from "../../lib/format.js";
import * as SP from "../../speicher.js";
import { loeschlaufSperre } from "../../../server/lib/loeschlauf-sperre.mjs";
import { LOESCHREGELN, gesperrteArten } from "../../../server/lib/loeschregeln.mjs";
import { dim_, pad } from "../../regelwerk.js";
import { kontoVerlaufZeilen, zeitkontenZeilen, grenzeVon, kontoVerlaufCSV, zeitkontenCSV, verlaufDateiname, uebersichtDateiname } from "../../lib/zeitkonten.js";
import { zeitnachweisZeilen, zeitnachweisSichtbar, zeitnachweisCSV, nachweisDateiname } from "../../lib/zeitnachweis.js";
import { mitBestaetigung } from "../../ui/rueckfrage.jsx";
import { UNBESTIMMT_WERT_LABEL } from "../../../server/lib/tarifvorlagen.mjs";

/** Die Zuschlags-CSV ist eine Auswertung; die Zuschlagsbasis ist vorläufig (Betreiberanweisung 2026-11-29, WP16C-Q10 extern offen). */
const ZUSCHLAG_HINWEIS = "Auswertung der Zuschläge – Zuschlagsbasis vorläufig: Prüfung durch das Lohnbüro steht aus";

/**
 * WP-48.5 (3): Löschlauf der Leitung über POST /api/loeschlauf (WP-48.4, Entscheidung 6.1) — nur, wenn der Teilweg
 * aktiv ist (Fähigkeit `teile`, Schalter an) und der Zugang die Rolle Leitung trägt. Zwei Schritte wie auf dem Server:
 * Vorschau (schreibt nichts), Bestätigung mit der Kennung der Vorschau. Die Rechnung macht der Server unter der
 * Raumsperre mit derselben Regel; die Oberfläche löscht nichts selbst. Danach den gespeicherten Stand nachladen.
 */
/* Keine eigene Ausfuhr: Jede Ausfuhr dieser Datei zählt als Aktionsfabrik (WP-39, pruefungen/wp39-app-aufbau.test.js). */
/* Review #350 N: ein Lauf zur Zeit (Doppelklick: sonst zwei Läufe, zwei Rückfragen, vertauschte Meldungen). */
let loeschlaufLaeuft = false;
/** PR #809 Review P1: Teilweg aktiv ODER nach einem einmaligen 413-Rückfall wieder aufnehmbar (speicher.js teilwegFuerLoeschlauf).
    Fehlt die Ausfuhr (ältere Prüf-Attrappen von speicher.js), gilt wie bisher allein teilwegAktiv(). */
function teilwegFuerLoeschlauf(sp) {
  let f = null;
  try { f = sp.teilwegFuerLoeschlauf; } catch { f = null; }
  return typeof f === "function" ? f() === true : sp.teilwegAktiv();
}
async function loeschlaufUeberServer(o) {
  if (loeschlaufLaeuft) { o.melde("Der Löschlauf läuft bereits."); return { ergebnis: "laeuft" }; }
  loeschlaufLaeuft = true;
  try { return await loeschlaufSchritte(o); } finally { loeschlaufLaeuft = false; }
}
/** W151: Eine Vorschau „Nicht ausführbar“ zeigt nur den Grund — keine Rückfrage, kein Bestätigen-Knopf. */
function nichtAusfuehrbar(zeige, melde, bericht, warnung) {
  if (typeof zeige === "function") zeige({ titel: "Löschlauf nicht ausführbar", hinweis: true, inhalt: [bericht, warnung].filter(Boolean).join("\n\n") });
  melde("Löschlauf nicht ausführbar — es wurde nichts gelöscht. Den Grund zeigt das Fenster.");
  return { ergebnis: "gesperrt" };
}
/** Führt `ausfuehren` erst nach Bestätigung aus; nutzt übergebenes `bestaetigen` (z. B. Datenschutz-Fenster) oder zentralen Crystal-1.5-Dialog. */
function nachBestaetigung(frage, opt, ausfuehren, bestaetigen = null, danach = null) {
  if (typeof bestaetigen === "function") {
    const antwort = bestaetigen(frage, opt);
    if (antwort && typeof antwort.then === "function") {
      return antwort.then((ja) => (ja ? ausfuehren() : undefined)).finally(() => { if (danach) danach(); });
    }
    try { return antwort ? ausfuehren() : undefined; }
    finally { if (danach) danach(); }
  }
  const ergebnis = mitBestaetigung(frage, opt, ausfuehren);
  if (ergebnis && typeof ergebnis.finally === "function") {
    return ergebnis.finally(() => { if (danach) danach(); });
  }
  if (danach) danach();
  return ergebnis;
}
const ANONYM_TEXT = "Name und Kontaktdaten werden ersetzt; das lässt sich nicht rückgängig machen. Frühere Personalnummern können noch bis zu einem Löschlauf gespeichert bleiben, alte Angaben auch in abgeschlossenen Monaten und Sicherungen. Planungsdaten bleiben als Statistik erhalten.";
/** F23: Namen der wählbaren Kategorien (Rückfrage, Meldungen); die Codes kennt der Server (loeschlauf.mjs, WAHL_KATEGORIEN). */
const KATEGORIE_TEXT = { plan: "Plan-, Zeit- und Stempeldaten", stamm: "Anonymisierung ausgeschiedener Personen", grund: "Abwesenheitsgründe und Standort-Ergebnisse" };
const GEHEIM_SCHLUESSEL = new Set(["passwort", "password", "kennwort", "passphrase", "secret", "geheimnis", "token"]);
function hatGeheimFeld(wert, gesehen = new WeakSet(), tiefe = 0) {
  if (!wert || typeof wert !== "object") return false;
  if (tiefe > 16) return true;
  if (gesehen.has(wert)) return false;
  gesehen.add(wert);
  if (Array.isArray(wert)) return wert.some((x) => hatGeheimFeld(x, gesehen, tiefe + 1));
  for (const k of Object.keys(wert)) {
    if (GEHEIM_SCHLUESSEL.has(k.toLowerCase()) || hatGeheimFeld(wert[k], gesehen, tiefe + 1)) return true;
  }
  return false;
}
async function loeschlaufSchritte({ melde, serverstandNachladen, zeige, bestaetigen = null, kategorien = null, pilotFreigabe = null }) {
  const wahl = kategorien ? { kategorien } : {};
  const hatPf = pilotFreigabe !== null && pilotFreigabe !== undefined;
  if (hatPf && (typeof pilotFreigabe !== "object" || Array.isArray(pilotFreigabe))) {
    melde("Die Angabe zur Löschfreigabe ist ungültig. Es wurde nichts gelöscht.");
    return { ergebnis: "fehler" };
  }
  if (hatPf && hatGeheimFeld(pilotFreigabe)) {
    melde("Passwörter oder Geheimnisse dürfen nicht in der Löschfreigabe stehen. Es wurde nichts gelöscht.");
    return { ergebnis: "fehler" };
  }
  const pf = hatPf ? { pilotFreigabe } : {};
  const nurText = kategorien ? ` Nur gewählt: ${kategorien.map((k) => KATEGORIE_TEXT[k] || k).join("; ")}.` : "";
  /* Erst alles Ausstehende speichern: Der Server rechnet auf dem gespeicherten Stand. */
  await SP.schreibenAbschliessen();
  if (SP.schreibenAusstehend()) {
    melde("Erst die offenen Änderungen speichern oder klären, dann den Löschlauf starten.");
    return { ergebnis: "ausstehend" };
  }
  /* Review #350 H1: Auch ein gescheiterter Auftrag (Leiste „nicht gespeichert“) muss vorher gespeichert oder verworfen
     sein — „Noch einmal senden“ nach dem Löschlauf brächte sonst Gelöschtes zurück (Art. 17). */
  if (SP.ausstehend()) {
    melde("Erst die nicht gespeicherten Änderungen speichern oder verwerfen, dann den Löschlauf starten.");
    return { ergebnis: "ausstehend" };
  }
  let v;
  try { v = await SP.loeschlaufServer({ vorschau: true, ...wahl }); }
  catch (e) { melde(String((e && e.message) || "Keine Verbindung.")); return { ergebnis: "fehler" }; }
  if (v.status !== 200) { melde(String(v.daten.text || v.daten.fehler || "Der Löschlauf ist gerade nicht möglich.")); return { ergebnis: "fehler", status: v.status }; }
  if (!v.daten.faellig) { melde(kategorien ? "In der gewählten Auswahl ist nichts fällig." : "Nichts fällig — alle Fristen eingehalten."); return { ergebnis: "nichts" }; }
  if (v.daten.zahlen && v.daten.zahlen.gesperrt > 0) return nichtAusfuehrbar(zeige, melde, v.daten.bericht, v.daten.warnung);
  const namen = faelligeText(v.daten.personen);
  const frage = `Noch ist nichts gelöscht. Nach der Bestätigung: ${v.daten.bericht}${nurText}\n\n${namen ? `${namen}\n\n` : ""}${v.daten.warnung ? `${v.daten.warnung}\n\n` : ""}Das lässt sich nicht rückgängig machen. `
    + "Bei Zweifel vorher eine Sicherung anlegen.";
  const dlgOpt = { titel: "Löschlauf bestätigen", jaText: "Löschlauf ausführen", neinText: "Abbrechen", gefahr: true };
  const ja = typeof bestaetigen === "function"
    ? await bestaetigen(frage, dlgOpt)
    : await mitBestaetigung(frage, dlgOpt, () => true, false);
  if (!ja) return { ergebnis: "abgebrochen" };
  /* Review #350: Ab hier ist die Bestätigung hinausgegangen. Hat der Server gelöscht — oder ist das unklar (Netz,
     Zeitgrenze, 5xx) —, geht aus dieser Seite nichts mehr hinaus, bis sie neu geladen ist (SP.neuLadenPflichtSetzen):
     Jeder ausstehende, gescheiterte oder spätere Stand könnte Gelöschtes zurückbringen (Art. 17). */
  const unklar = () => {
    SP.neuLadenPflichtSetzen();
    melde("Ausgang unklar: Möglicherweise wurde gelöscht. Bitte die Seite neu laden, bevor du weiterarbeitest.");
    return { ergebnis: "unklar" };
  };
  let a;
  try { a = await SP.loeschlaufServer({ bestaetigt: v.daten.kennung, ...wahl, ...pf }); }
  catch (e) {
    /* Abgemeldet: abgewiesen, bevor etwas geschah. Sonst (Netz) ist der Ausgang unklar. */
    if (e && e.message === "nicht-angemeldet") { melde("Die Sitzung ist abgelaufen — es wurde nichts gelöscht."); return { ergebnis: "fehler" }; }
    return unklar();
  }
  if (!a.status || a.status >= 500) return unklar();
  const standortHinweisText = (daten) => {
    const n = Number(daten && daten.standortZurueckgehalten);
    if (!(n > 0)) return "";
    return ` ${daten.standortHinweis || `Standort-Ergebnisse an ${n === 1 ? "1 Stempel" : `${n} Stempeln`} nicht gelöscht (Prüfsumme oder Korrektur des Monats).`}`;
  };
  if (a.status === 200 && a.daten.ausgefuehrt) {
    SP.neuLadenPflichtSetzen();
    /* Gespeicherten Stand nachladen, damit die Ansicht stimmt; gesendet wird bis zum Neuladen nichts mehr. */
    await serverstandNachladen((s) => s);
    melde(`${String(a.daten.bericht || "Löschlauf ausgeführt.")}${nurText}${standortHinweisText(a.daten)} Das Protokoll steht unter Verwaltung > Datenschutz. Bitte die Seite neu laden, bevor du weiterarbeitest.`);
    return { ergebnis: "ausgefuehrt" };
  }
  const basisMeldung = String(a.daten.text || a.daten.fehler || "Es wurde nichts gelöscht.");
  const hinweiseText = a.status !== 200 && Array.isArray(a.daten.hinweise)
    ? a.daten.hinweise.filter((h) => typeof h === "string" && h.trim()).join(" ")
    : "";
  const zusatz = a.status === 200 ? standortHinweisText(a.daten) : "";
  const meldung = hinweiseText && !basisMeldung.includes(hinweiseText)
    ? `${basisMeldung} (${hinweiseText})`
    : (zusatz && !basisMeldung.includes(zusatz.trim()) ? `${basisMeldung}${zusatz}` : basisMeldung);
  melde(meldung);
  return { ergebnis: a.status === 200 ? "ohneWirkung" : "fehler", status: a.status };
}

export function aktionenAusgaben(k) {
  const { mUpd, melde, ref, setAusgabe, ym } = k;
  return {
      /* --- Datenschutz --- */
      anonymisiere: (pid, opt = {}) => {
        const durchfuehren = () => mUpd((m) => {
          melde("Datensatz anonymisiert.");
          return { ...m, personen: m.personen.map((p) => p.id === pid
            ? { ...anonymPerson(p), anonymSeit: heute() } : p),
            nachrichten: (m.nachrichten || []).filter((n) => n.personId !== pid) };
        }, "Datensatz anonymisiert");
        if (opt && opt.bestaetigt === true) return durchfuehren();
        return nachBestaetigung(ANONYM_TEXT,
          { titel: "Person anonymisieren?", jaText: "Jetzt anonymisieren", neinText: "Abbrechen", gefahr: true },
          durchfuehren,
          opt && typeof opt.bestaetigen === "function" ? opt.bestaetigen : null);
      },

      /* Der Löschlauf über alle drei Fristen. Bis hierher standen die
         Fristen im Bestand und taten nichts — Artikel 17 DSGVO verlangt
         die Löschung, nicht die Absicht dazu. */
      loeschlauf: (kategorien, opt = {}) => {
        const dlgBestaetigen = opt && typeof opt.bestaetigen === "function" ? opt.bestaetigen : undefined;
        const hatPilotFreigabe = !!opt && Object.prototype.hasOwnProperty.call(opt, "pilotFreigabe")
          && opt.pilotFreigabe !== undefined && opt.pilotFreigabe !== null;
        const pilotFreigabe = hatPilotFreigabe ? opt.pilotFreigabe : undefined;
        if (hatPilotFreigabe && (typeof pilotFreigabe !== "object" || Array.isArray(pilotFreigabe))) {
          melde("Die Angabe zur Löschfreigabe ist ungültig. Es wurde nichts gelöscht.");
          return { ergebnis: "fehler" };
        }
        if (hatPilotFreigabe && hatGeheimFeld(pilotFreigabe)) {
          melde("Passwörter oder Geheimnisse dürfen nicht in der Löschfreigabe stehen. Es wurde nichts gelöscht.");
          return { ergebnis: "fehler" };
        }
        /* F23: Eine Auswahl einzelner Kategorien (nur Array; der Klick reicht sonst ein Ereignis herein) gilt nur auf dem Weg über
           den Server. Auf dem alten Weg (Speichern) nie stillschweigend alles löschen. */
        const wahl = Array.isArray(kategorien) && kategorien.length && kategorien.length < 3 ? kategorien : null;
        /* WP-48.5 (3): Mit aktivem Teilweg löst die Leitung den Löschlauf über den eigenen Weg aus. Ohne Teilweg
           (Schalter aus) und für alle anderen Rollen (Kundenrolle) bleibt es beim heutigen Weg unten. */
        /* PR #809 Review P1: auch nach einem einmaligen 413-Rückfall mit ausstehender Wiederaufnahme (teilwegFuerLoeschlauf) —
           sonst nähme das nächste Speichern den Teilweg wieder auf und die Löschung nur-serverseitiger Felder ginge verloren. */
        if (teilwegFuerLoeschlauf(SP) && (SP.zugangsdaten() || {}).rolle === "leitung")
          return loeschlaufUeberServer({ melde, serverstandNachladen: k.serverstandNachladen, zeige: setAusgabe,
            ...(dlgBestaetigen ? { bestaetigen: dlgBestaetigen } : {}), ...(wahl ? { kategorien: wahl } : {}),
            ...(hatPilotFreigabe ? { pilotFreigabe } : {}) });
        if (hatPilotFreigabe) {
          melde("Die Pilot-Löschfreigabe kann nur über den Server-Löschweg geprüft werden. Es wurde nichts gelöscht.");
          return { ergebnis: "fehler" };
        }
        if (wahl) { melde("Die Auswahl einzelner Kategorien ist hier nicht möglich. Es wurde nichts gelöscht."); return; }
        if (loeschlaufLaeuft) { melde("Der Löschlauf läuft bereits."); return; }
        const tagHeute = heute();
        const regelSperren = gesperrteArten(LOESCHREGELN, tagHeute);
        const s2 = ref.current;
        const m0 = s2.mandanten.find((x) => x.id === s2.session.mandantId);
        const vor = loeschVorschau(m0, tagHeute, { gesperrt: regelSperren });
        if (vor.gesamt === 0) { melde("Nichts fällig — alle Fristen eingehalten."); return; }
        /* W151: Derselbe Grund wie auf dem Server (lib/loeschlauf-sperre.mjs) — die Schreibkette würde das Speichern
           abweisen; dann keine Rückfrage, nichts gelöscht. Prüft Stempel, abgeschlossene Monate und die eigene Ist-Zeit
           (eigene Person; Zweitidentität und „Sitzung zu neu“ prüft nur der Server, er weist dann ab). */
        const ich = s2.session && s2.session.personId;
        const eigen = (pid) => ich !== null && ich !== undefined && String(pid) === String(ich);
        const sp = loeschlaufSperre(m0, loeschlaufAusfuehren(m0, tagHeute, { gesperrt: regelSperren }).mandant, tagHeute, vor, loeschBericht(vor, { faellig: true }),
          { roh: m0, eigen });
        if (sp) { nichtAusfuehrbar(setAusgabe, melde, sp.bericht, sp.warnung); return; }
        const namen = faelligeText(faelligePersonen(vor.personen));
        const frage = `Noch ist nichts gelöscht. Nach der Bestätigung: ${loeschBericht(vor)}\n\n${namen ? `${namen}\n\n` : ""}Das lässt sich nicht rückgängig machen. `
          + "Bei Zweifel vorher eine Sicherung anlegen.";
        const ausfuehren = () => {
          const sAkt = ref.current;
          const mAkt = sAkt.mandanten.find((x) => x.id === sAkt.session.mandantId);
          const tagAkt = heute();
          const sperrenAkt = gesperrteArten(LOESCHREGELN, tagAkt);
          const vorAkt = loeschVorschau(mAkt, tagAkt, { gesperrt: sperrenAkt });
          if (vorAkt.gesamt === 0) { melde("Nichts fällig — alle Fristen eingehalten."); return; }
          const ichAkt = sAkt.session && sAkt.session.personId;
          const spAkt = loeschlaufSperre(mAkt, loeschlaufAusfuehren(mAkt, tagAkt, { gesperrt: sperrenAkt }).mandant, tagAkt, vorAkt, loeschBericht(vorAkt, { faellig: true }),
            { roh: mAkt, eigen: (pid) => ichAkt !== null && ichAkt !== undefined && String(pid) === String(ichAkt) });
          if (spAkt) { nichtAusfuehrbar(setAusgabe, melde, spAkt.bericht, spAkt.warnung); return; }
          let text = "";
          /* WP-48.5 (3): Bei aktivem Teilweg (Kundenrolle) geht dieser Schreibvorgang als Voll-PUT — Stempel stehen nie im
             Delta, ihr Löschen braucht den ganzen Bestand wie heute. Ohne Teilweg wirkungslos. */
          if (teilwegFuerLoeschlauf(SP)) SP.naechstesSpeichernVoll({ loeschlauf: true });
          mUpd((m) => {
            const { mandant, bericht } = loeschlaufAusfuehren(m, tagAkt, { gesperrt: sperrenAkt });
            text = loeschBericht(bericht);
            return mandant;
          }, `Löschlauf: ${loeschBericht(vorAkt)}`);
          melde(text || "Löschlauf ausgeführt.");
        };
        loeschlaufLaeuft = true;
        return nachBestaetigung(frage,
          { titel: "Löschlauf bestätigen", jaText: "Löschlauf ausführen", neinText: "Abbrechen", gefahr: true },
          ausfuehren,
          dlgBestaetigen || null,
          () => { loeschlaufLaeuft = false; });
      },
      /* W5 (Exportwege): Die Auskunft nach Art. 15 kommt vom Server (GET /api/auskunft?person=…, lib/auskunft.mjs) —
         vollständig (Stempel, Markierungen, eingefrorenes Ist) und protokolliert, damit die Person die Leitung als
         Empfängerin in ihrer eigenen Auskunft findet. Vorher baute die Oberfläche einen Text aus dem Bestand im Browser,
         ohne Protokoll und unvollständig. Lehnt der Server ab, gibt es keine Datei, nur seine Begründung. Ohne
         Anmeldung (Vorführbestand im Browser) bleibt der Text aus dem Bestand. */
      datenauskunft: async (pid) => {
        if (SP.angemeldet()) { await auskunftVomServer(pid, pid, { melde, setAusgabe }); return; }
        const s2 = ref.current; const m = s2.mandanten.find((x) => x.id === s2.session.mandantId);
        const p = m.personen.find((x) => x.id === pid);
        const inhalt = datenauskunft(m, pid);
        if (lade(`datenauskunft_${p.nachname}.txt`, inhalt, "text/plain;charset=utf-8")) melde("Auskunft erstellt.");
        else setAusgabe({ titel: "Datenauskunft", inhalt });
      },
      exportZuschlaege: (ym2) => {
        const s2 = ref.current; const m = s2.mandanten.find((x) => x.id === s2.session.mandantId);
        /* Dieselbe Rückfrage wie bei der Lohnausgabe (Nachprüfung WP-17, A1):
           Auch hier zählen Ist-Zeiten zur Prüfung vorläufig mit der Planzeit. */
        /* Laufender oder künftiger Monat: Die Zahlen enthalten Planzeit — in Spaltenkopf, Rückfrage und Meldung. */
        const plan = planAnteilHinweis(m, ym2);
        /* Sichtumfang (K3-30): Rückfrage, Datei und Begleitdatei rechnen über dieselben Personen. */
        const mk = betriebMitKonten(k.sitz, m);
        const roh = lohnWarnung(mk, ym2, exportWarnung(mk, ym2));
        const warnung = zuschlagRueckfrage(mk, ym2, roh, plan);
        if (warnung) {
          return mitBestaetigung(warnung,
            { titel: "Zuschläge trotzdem exportieren?", jaText: "Trotzdem ausgeben", neinText: "Abbrechen" },
            erstelle);
        }
        return erstelle();
        function erstelle() {
          const regeln = (m.zuschlaege || []).filter((z) => z && z.aktiv);
          const kopf = ["Nachname", "Vorname", "Personalnummer", plan ? "Gearbeitet und geplant" : "Gearbeitet", "Nacht", "Sonntag", "Feiertag", "Samstag",
            ...regeln.map((z) => `${z.name} (${typeof z.prozent === "number" && Number.isFinite(z.prozent) ? `${z.prozent}%` : UNBESTIMMT_WERT_LABEL})`), "Zuschlagswert gesamt"];
          const z = [kopf.map(csvText).join(";")];   // Freitext gegen Formel-Injection (SI-02)
          /* ANW-T03-10: Die Spalte trägt die Personalnummer des Betriebs, nie die interne Kennung; ohne Nummer bleibt sie
             leer (die Rückmeldung nennt die Anzahl). */
          let ohneNummer = 0;
          const genannt = new Map();   // wer in der CSV steht, mit deren Angaben — nur diese nennt die Begleitdatei
          const st = freezeStatus(m, ym2);
          for (const p of m.personen.filter((x) => personAktivInLohnausgabe(m, x, ym2, st) && kontoSichtbar(k.sitz, x))) {
            if (!p.personalnummer) ohneNummer += 1;
            const w = zuschlagWert(m, p, ym2);
            const hatUnbestimmt = w.zeilen.some((l) => l.unbestimmt);
            z.push([csvText(p.nachname), csvText(p.vorname), csvText(p.personalnummer || ""), n1Ist(w.std.gesamt), n1Ist(w.std.nacht), n1Ist(w.std.sonntag),
              n1Ist(w.std.feiertag), n1Ist(w.std.samstag),
              ...w.zeilen.map((l) => (l.unbestimmt ? csvText(UNBESTIMMT_WERT_LABEL) : n1Ist(l.wert))),
              hatUnbestimmt ? csvText(UNBESTIMMT_WERT_LABEL) : n1Ist(w.summe)].join(";"));
            genannt.set(String(p.id), { personalnummer: p.personalnummer || "", nachname: p.nachname, vorname: p.vorname });
          }
          const inhalt = csvDatei(z);
          const fehlt = ohneNummer ? ` Ohne Personalnummer: ${ohneNummer} (Spalte bleibt leer).` : "";
          const name = `zuschlaege_${plan ? "VORLAEUFIG_mit_Planzeit_" : ""}${ym2}.csv`;
          /* Entscheidung 14.12.2026 Nr. 6: Begleitdatei zuerst, gezählt nur im Sichtumfang der Ausgabe. */
          const b = ungeprueftBegleitdatei(mk, ym2, name, genannt);
          const bFehlt = !!b && !lade(b.name, b.inhalt, "text/plain;charset=utf-8");
          if (lade(name, inhalt, "text/csv;charset=utf-8")) {
            void SP.csvExportAudit({ art: "zuschlaege", zeitraum: ym2, zeilen: genannt.size, vorlaeufig: !!plan });
            melde(`${ZUSCHLAG_HINWEIS}. Datei erstellt.${fehlt}${plan ? ` ${plan}` : ""}${b && !bFehlt ? ` Begleitdatei: ${b.name}.` : ""}`);
            if (bFehlt) setAusgabe({ titel: "Begleitdatei: nicht geprüfte Ist-Zeiten", inhalt: b.inhalt });
          } else setAusgabe({ titel: `Zuschläge – ${ZUSCHLAG_HINWEIS}${fehlt}`, inhalt, begleit: b ? b.inhalt : undefined });
        }
      },

      /* --- Arbeitszeitkonten (Verlauf einer Person, Übersicht eines Monats) --- */
      /* Nur Konten im Sichtumfang der Rolle (kontoSichtbar, dazu der Rollenschutz der Engine: ohne Zugang kein Wert); jede
         Ausgabe sagt in der Meldung, was sie enthält — oder warum nichts ausgegeben wurde. */
      exportKontoVerlauf: (pid, ym2) => {
        const s2 = ref.current; const m = s2.mandanten.find((x) => x.id === s2.session.mandantId);
        const p = m && m.personen.find((x) => String(x.id) === String(pid));
        if (!p || !kontoSichtbar(k.sitz, p)) { melde("Das Stundenkonto dieser Person ist für dich nicht einsehbar. Es wurde keine Datei erstellt."); return; }
        const zeilen = kontoVerlaufZeilen(m, p, ym2, 12);
        if (!zeilen.some((z) => z.konto !== null)) { melde("Für diese Monate liegt kein Stundenkonto vor. Es wurde keine Datei erstellt."); return; }
        const inhalt = kontoVerlaufCSV(p, zeilen);
        const mitHinweis = zeilen.filter((z) => z.hinweis && /Prüfung|nicht geprüft|Planzeit/.test(z.hinweis)).length;
        const name = verlaufDateiname(p, ym2);
        const hinweis = mitHinweis ? ` In ${mitHinweis} ${mitHinweis === 1 ? "Monat" : "Monaten"} stehen Einschränkungen in der Spalte Hinweis.` : "";
        if (lade(name, inhalt, "text/csv;charset=utf-8")) {
          void SP.csvExportAudit({ art: "konto-verlauf", zeitraum: ym2, zeilen: zeilen.length });
          melde(`Stundenkonto von ${p.vorname} ${p.nachname}: ${zeilen.length} Monate als Datei ausgegeben.${hinweis}`);
        } else setAusgabe({ titel: `Stundenkonto ${p.vorname} ${p.nachname}`, inhalt });
      },
      exportZeitkonten: (ym2) => {
        const s2 = ref.current; const m = s2.mandanten.find((x) => x.id === s2.session.mandantId);
        const zeilen = zeitkontenZeilen(k.sitz, m, ym2);
        if (!zeilen.length) { melde("Für diesen Monat gibt es keine Konten, die du sehen darfst. Es wurde keine Datei erstellt."); return; }
        const inhalt = zeitkontenCSV(zeilen, ym2, grenzeVon(m));
        const ohneKonto = zeilen.filter((z) => z.konto === null).length;
        const hinweis = ohneKonto ? ` Ohne Konto: ${ohneKonto} (Zelle leer, Grund in der Spalte Hinweis).` : "";
        if (lade(uebersichtDateiname(ym2), inhalt, "text/csv;charset=utf-8")) {
          void SP.csvExportAudit({ art: "zeitkonten", zeitraum: ym2, zeilen: zeilen.length });
          melde(`Zeitkonten ${ym2}: ${zeilen.length} ${zeilen.length === 1 ? "Person" : "Personen"} als Datei ausgegeben.${hinweis}`);
        } else setAusgabe({ titel: `Zeitkonten ${ym2}`, inhalt });
      },

      /* Zeitnachweis einer Person (Tag für Tag): Sichtumfang wie oben erneut geprüft. */
      exportZeitnachweis: (pid, ym2) => {
        const s2 = ref.current; const m = s2.mandanten.find((x) => x.id === s2.session.mandantId);
        const p = m && m.personen.find((x) => String(x.id) === String(pid));
        if (!p || !zeitnachweisSichtbar(k.sitz, p)) { melde("Der Zeitnachweis dieser Person ist für dich nicht einsehbar. Es wurde keine Datei erstellt."); return; }
        const { zeilen } = zeitnachweisZeilen(m, p, ym2);
        if (!zeilen.length) { melde("Für diesen Monat gibt es keine Dienste und keine Abwesenheiten. Es wurde keine Datei erstellt."); return; }
        const inhalt = zeitnachweisCSV(p, zeilen);
        const offen = zeilen.filter((z) => z.art === "dienst" && z.status !== "bestätigt").length;
        const hinweis = offen ? ` ${offen} ${offen === 1 ? "Dienst ist" : "Dienste sind"} noch nicht bestätigt (Spalte Status, dort zählt die Planzeit).` : "";
        if (lade(nachweisDateiname(p, ym2), inhalt, "text/csv;charset=utf-8")) {
          void SP.csvExportAudit({ art: "zeitnachweis", zeitraum: ym2, zeilen: zeilen.length });
          melde(`Zeitnachweis ${ym2} von ${p.vorname} ${p.nachname}: ${zeilen.length} ${zeilen.length === 1 ? "Tag" : "Tage"} als Datei ausgegeben.${hinweis}`);
        } else setAusgabe({ titel: `Zeitnachweis ${p.vorname} ${p.nachname} ${ym2}`, inhalt });
      },

      /* --- Ausgaben --- */
      exportCSV: () => {
        const s = ref.current; const m = s.mandanten.find((x) => x.id === s.session.mandantId);
        const [y, mo] = ym.split("-").map(Number); const n = dim_(y, mo - 1);
        const tage = Array.from({ length: n }, (_, i) => `${ym}-${pad(i + 1)}`);
        const z = [["Nachname", "Vorname", m.einheitLabel, ...tage.map(fKurz)].map(csvText).join(";")];
        /* Zelle wie im Plan: das Kürzel der Dienstart, nie ihre interne Kennung (bei doppeltem oder geändertem Kürzel weicht sie ab). */
        const kurz = new Map((m.dienstarten || []).map((d) => [d.id, d.kurz || d.id]));
        /* Wer an irgendeinem Tag des Monats beschäftigt ist (Eintritt/Austritt mitten im Monat); Einheit am ersten
           Beschäftigungstag des Monats. */
        for (const p of aktiveImZeitraum(m, tage[0], tage[tage.length - 1])) {
          const e = m.einheiten.find((x) => x.id === einheitAm(p, p.eintritt && p.eintritt > tage[0] ? p.eintritt : tage[0]));
          /* Freitext gegen Formel-Injection und Trennzeichen (SI-02) */
          z.push([csvText(p.nachname), csvText(p.vorname), csvText(e ? e.name : ""), ...tage.map((d) => {
            const t = personTag(m, p, d); return csvText(t.abwesenheit ? abwArt(t.abwesenheit.art).label : kurz.get(t.dienstId) || t.dienstId || ""); })].join(";"));
        }
        const inhalt = csvDatei(z);
        if (lade(`dienstplan_${ym}.csv`, inhalt, "text/csv;charset=utf-8")) {
          void SP.csvExportAudit({ art: "dienstplan", zeitraum: ym, zeilen: Math.max(0, z.length - 1) });
          melde("CSV erstellt.");
        } else setAusgabe({ titel: "CSV", inhalt });
      },
      exportICS: (pid) => {
        const s = ref.current; const m = s.mandanten.find((x) => x.id === s.session.mandantId);
        const p = m.personen.find((x) => x.id === pid);
        if (!p) return;
        const [y, mo] = ym.split("-").map(Number); const n = dim_(y, mo - 1);
        /* W5 (Exportwege): dieselbe Kalenderdatei wie „Meine Schichten → Kalender“ (src/lib/kalenderdatei.js). Vorher
           ungeschützte TEXT-Werte, „LOCATION:undefined“, kein DTSTAMP, 24:00 als 23:59, ungefaltete Zeilen. */
        const inhalt = kalenderDatei(m, p, Array.from({ length: n }, (_, i) => `${ym}-${pad(i + 1)}`));
        if (lade(`schichten_${dateiTeil(p.nachname)}_${ym}.ics`, inhalt, "text/calendar;charset=utf-8")) melde("Kalenderdatei erstellt."); else setAusgabe({ titel: "Kalender", inhalt });
      },
      exportJSON: () => { const s = ref.current; const inhalt = JSON.stringify(s, null, 2);
        if (lade(`centric_sicherung_${heute()}.json`, inhalt, "application/json")) melde("Sicherung erstellt."); else setAusgabe({ titel: "Sicherung", inhalt }); },
  };
}
