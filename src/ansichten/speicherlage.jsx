/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useEffect, useRef } from "react";
import * as SP from "../speicher.js";
import { C } from "../farben.js";
import { Btn, Inp, Pill } from "../ui/bausteine.jsx";
import { NUM } from "../ui/thema.js";
import { hilfeVerweis } from "../kontakt.js";
import { blattStapel, BLATT_ZU, Sheet, BlattHinweis } from "../ui/leisten.jsx";
import { useDialogFokus } from "../ui/dialogfokus.js";
import { Fenster } from "./fenster.jsx";
import { bestaetigeDialog, mitBestaetigung } from "../ui/rueckfrage.jsx";
import { CODEFELD } from "../lib/eingabefelder.js";
import * as KONTO from "../lib/konto-api.js";
import { meinStandAngleichen, abweichungText, uebernahmeSenden } from "../app/uebernahme.js"; import { lade } from "../lib/download.js"; import { standHinweis } from "../lib/entwurfsansicht.js"; import { monatText } from "../../server/lib/monatsabschluss.mjs";


/* ==========================================================================
   NICHT GESPEICHERT

   Bisher stand hier eine Zeile: `melde("Nicht gespeichert: " + e.message)`.
   Ein Hinweis, der nach drei Sekunden verschwindet, und darin der rohe
   Text vom Server — „Failed to fetch" etwa. Wer gerade einen Monat geplant
   hat, konnte daraus weder ablesen, was verloren ist, noch was zu tun
   wäre. Und der schlimmste Fall meldete sich gar nicht: Bei abgelaufener
   Sitzung kehrte der Schreibvorgang wortlos zurück.

   Diese Leiste bleibt stehen, bis es geklärt ist. Sie sagt je nach Lage
   etwas anderes, weil je nach Lage etwas anderes zu tun ist — und sie
   bietet immer den Ausweg an, der nichts voraussetzt: die Arbeit als Datei
   sichern.
   ========================================================================== */
export const SPEICHERLAGE = {
  abgemeldet: {
    titel: "Die Sitzung ist abgelaufen — die letzten Änderungen sind noch nicht gespeichert",
    text: "Die Sitzung ist nicht mehr gültig (zum Beispiel nach längerer Pause, nach einer Passwortänderung oder wenn der Zugang entzogen wurde). Gib den Zugangscode "
      + "hier ein: Die Anwendung meldet sich an und schickt die Arbeit sofort hinterher. "
      + "Gehört der Code zu einer anderen Person, fragt die Anwendung vor dem Verwerfen nach — sichere die Änderungen vorher bei Bedarf als Datei. "
      + "Bitte diesen Reiter dabei offen lassen — die Änderungen liegen nur hier.",
    neuAnmelden: true,
  },
  netz: {
    titel: "Keine Verbindung — die letzten Änderungen sind noch nicht gespeichert",
    text: "Die Anwendung erreicht den Server nicht. Das kann am Netz hier liegen oder "
      + "am Server. Die Arbeit ist nicht verloren, solange dieser Reiter offen bleibt.",
    nochmal: true,
  },
  server: {
    titel: "Der Server konnte nicht speichern",
    text: "Ein Fehler auf der Gegenseite. Ein zweiter Versuch hilft oft; hilft er nicht, "
      + "sichere die Arbeit als Datei und melde dich bei uns.",
    nochmal: true, hilfe: true,
  },
  keinRecht: {
    titel: "Diese Änderung ist mit deiner Rolle nicht zulässig",
    text: "Der Server hat sie abgewiesen. Was du siehst, ist noch dein Stand — "
      + "gespeichert ist er nicht. Lade die Seite neu, um den gültigen Stand zu sehen.",
    neuladen: true,
  },
  ausnahmeZurueck: {
    titel: "Die Datenschutz-Berichtigung oder -Löschung ist nicht gespeichert",
    text: "Der Server hat sie abgewiesen, oder der Bestand hat sich inzwischen geändert. Die Änderung wird "
      + "zurückgenommen: Lade die Seite neu und führe den Ausnahmeweg danach noch einmal aus.",
    neuladen: true,
  },
  stempelStand: {
    titel: "Der Bestand ist veraltet — bitte neu laden",
    text: "Seit du die Daten geladen hast, hat sich ein Stempel geändert, und gestempelte Werte bleiben unverändert. "
      + "Die Änderung ist nicht gespeichert. Lade den Bestand neu und trage sie dann noch einmal\u00a0ein.",
    neuladen: true,
  },
  /* WP-48.5 (Review #348 H1): nach „Gleichzeitig bearbeitet" in einer Sitzung mit Teilspeicherung. */
  vollGesperrt: {
    titel: "Gleichzeitig bearbeitet — bitte neu laden",
    text: "Jemand anderes hat dieselben Angaben gespeichert, seit du geladen hast. Deine letzten Änderungen sind "
      + "noch nicht gespeichert und werden nicht über die andere Fassung geschrieben. Sichere sie als Datei und lade "
      + "dann neu.",
    neuladen: true,
  },
  /* Folgepaket #365: nach „Gleichzeitig bearbeitet" ohne Teilspeicherung — gesendet wird erst nach der Entscheidung. */
  konfliktOffen: {
    titel: "Gleichzeitig bearbeitet — bis zur Entscheidung wird nichts gespeichert",
    text: "Jemand anderes hat dieselben Angaben gespeichert, seit du geladen hast. Damit nichts still überschrieben "
      + "wird, sendet diese Seite nichts mehr, bis du entschieden hast: neu laden (deine ungespeicherten Änderungen "
      + "verwerfen) oder deinen Stand übernehmen. Sichere deine Änderungen vorher bei Bedarf als Datei. Am Telefon "
      + "vor dem Schließen der App entscheiden oder als Datei sichern — sonst sind diese Änderungen weg.",
    konflikt: true,
  },
  /* WP-48.5 (Review #350): Nach einem Löschlauf (auch bei unklarem Ausgang) geht aus dieser Seite nichts mehr hinaus. */
  neuLadenPflicht: {
    titel: "Nach dem Löschlauf bitte die Seite neu laden",
    text: "Bis zum Neuladen wird nichts mehr gespeichert: Jeder Stand dieser Seite kann noch enthalten, was der Löschlauf "
      + "gelöscht hat. Sichere nicht gespeicherte Änderungen als Datei, lade neu und trage sie danach noch einmal ein — "
      + "Gelöschtes bitte nicht wieder einspielen.",
    neuladen: true,
  },
  zuGross: {
    titel: "Der Bestand ist zu groß geworden",
    text: "Der Server hat die Übertragung abgewiesen. Sichere die Arbeit als Datei "
      + "und melde dich bei uns — das lässt sich lösen, aber nicht von hier aus.",
    hilfe: true,
  },
  /* P2-12 (Folgepunkt (1) Review #344): 422 UNGUELTIGER_KALENDERTAG. Ein zweiter Versuch schickte denselben Stand —
     deshalb kein „Noch einmal senden". Der Ausweg: das Datum korrigieren (das nächste Speichern nimmt alles mit) oder
     als Datei sichern, verwerfen und neu laden. Offen (Review #354, Auflage 4, Doku-Rest): Nach einem späteren
     erfolgreichen Speichern bleibt die Leiste stehen, bis sie geschlossen oder neu geladen wird — das Räumen gehört
     in den onGespeichert-Weg von App.jsx (Aktionsfabriken-Gate), nicht in diese Ansicht. */
  kalendertag: {
    titel: "Ein Datum gibt es nicht — die letzten Änderungen sind nicht gespeichert",
    text: "Ein neuer oder geänderter Eintrag trägt ein ungültiges Datum (etwa den 30. Februar). Der Server hat den "
      + "Speichervorgang deshalb abgewiesen; gespeichert wurde nichts, auch keine andere Änderung seit dem letzten "
      + "Speichern. Solange der Eintrag so hier steht, scheitert jedes weitere Speichern. Korrigiere das Datum des Eintrags "
      + "(oder entferne ihn) — das nächste Speichern nimmt dann alle Änderungen mit. Oder verwirf die nicht gespeicherten "
      + "Änderungen und lade neu; sichere sie vorher bei Bedarf als Datei.",
    verwerfen: true,
  },
  /* IMP-6 Oberfläche: Der Server hat eine Änderung an Schichtmodellen oder Zuordnungen abgewiesen (422
     MODELL_VERKUERZT_VERSATZ oder eine inhaltliche 403 aus schichtzuordnungZusammen). Kein Rollenproblem; ein zweiter
     Versuch schickte denselben Stand. Der Text des Servers steht darunter (nur Kennungen, keine Namen). */
  schichtmodell: {
    titel: "Schichtmodell oder Zuordnung nicht gespeichert",
    text: "Der Server hat die Änderung an den Schichtmodellen abgewiesen; gespeichert wurde nichts, auch keine andere "
      + "Änderung seit dem letzten Speichern. Der Grund steht unten. Wer Schichtmodelle pflegt (Planung oder "
      + "Leitung), ändert das Schichtmodell oder die Zuordnung entsprechend — das nächste Speichern nimmt dann alle Änderungen "
      + "mit. Sonst: die nicht gespeicherten Änderungen verwerfen und neu laden; vorher bei Bedarf als Datei sichern.",
    verwerfen: true,
  },
  /* Befund B-L4c / Review #381 (2): Nach dem Sitzungsende hat sich ein anderer Zugang angemeldet (anderer Inhaber).
     speicher.js hat nichts gesendet und die Eingaben der vorherigen Sitzung verworfen; die Seite lädt neu. */
  fremd: {
    titel: "Mit einem anderen Zugang angemeldet — die Seite lädt neu",
    text: "Die nicht gespeicherten Eingaben der vorherigen Sitzung gehören nicht zu diesem Zugang. Sie wurden nicht "
      + "gesendet und sind verworfen. Nach dem Neuladen siehst du den Stand dieses Zugangs.",
    neuladen: true, automatischNeuladen: true,
  },
  /* W2 (W1-Livelauf 2026-12-03, Befund 5): 403 REGEL_SPERRE — eine sperrende Regel, nicht die Rolle. Ein zweiter
     Versuch schickte denselben Stand. Der Grund des Servers steht darunter (Datum und Regel). */
  regel: {
    titel: "Eine Regel lässt diese Änderung nicht zu — sie ist nicht gespeichert",
    text: "Der Server hat die Einteilung geprüft und abgewiesen, weil sie gegen eine sperrende Regel verstößt (etwa die "
      + "Ruhezeit nach § 5 ArbZG). Das liegt nicht an deiner Rolle. Gespeichert wurde nichts, auch keine andere Änderung seit "
      + "dem letzten Speichern. Plane die Einteilung so um, dass die Regel eingehalten ist — das nächste Speichern nimmt "
      + "dann alle Änderungen mit. Sonst: die nicht gespeicherten Änderungen verwerfen und neu laden; vorher bei Bedarf als "
      + "Datei sichern.",
    /* § 34a: „umplanen" hilft nicht, wenn noch niemand einen Nachweis hat (neuer Betrieb, erste Schichtfolge) — den Weg
       dorthin nennen. Erst verwerfen: Solange die Änderung aussteht, scheitert auch das Speichern der Nachweise. */
    textS34a: "Der Server hat die Einteilung geprüft und abgewiesen, weil ein Nachweis nach § 34a GewO fehlt. Das liegt "
      + "nicht an deiner Rolle. Gespeichert wurde nichts, auch keine andere Änderung seit dem letzten Speichern. So geht es "
      + "weiter: zuerst die Änderungen verwerfen und neu laden. Dann erfasst die Leitung unter Team → Nachweise die Nachweise "
      + "der betroffenen Personen oder ordnet dort eine Dienstart ohne Bewachung als „Keine Bewachungsaufgabe“ ein. "
      + "Danach die Änderung wiederholen.",
    verwerfen: true,
  },
  /* W1-Livelauf 2026-12-03: 403 UEBERGABE_UNVERAENDERLICH / DIENSTBUCH_… — der Eintrag ist fest (E-11, M-8), nicht die Rolle. */
  eintragFest: {
    titel: "Ein abgeschlossener Eintrag lässt sich nicht ändern — die Änderung ist nicht gespeichert",
    text: "Abgeschlossene Übergaben und Dienstbucheinträge bleiben, wie sie sind; das liegt nicht an deiner Rolle. Eine "
      + "Übergabe lässt sich ergänzen, ein Dienstbucheintrag berichtigen, und neue Dienstbucheinträge gehen für heute und die "
      + "letzten 7 Tage. Gespeichert wurde nichts, auch keine andere Änderung seit dem letzten Speichern. Der Grund steht "
      + "unten. Die nicht gespeicherten Änderungen verwerfen und neu laden; vorher bei Bedarf als Datei sichern.",
    verwerfen: true,
  },
  /* W1-Livelauf 2026-12-03: 403 MODUL_WIRKT_NICHT — das Branchenmodul ist im Betrieb nicht aktiv, nicht die Rolle. */
  modulAus: {
    titel: "Modul in diesem Betrieb nicht aktiv — die Änderung ist nicht gespeichert",
    text: "Die Änderung betrifft Daten eines Branchenmoduls, das in diesem Betrieb nicht wirkt (nicht gebucht, ausgeschaltet, "
      + "in Vorbereitung oder ohne Bestätigung der Mitbestimmung). Das liegt nicht an deiner Rolle. Gespeichert wurde nichts, "
      + "auch keine andere Änderung seit dem letzten Speichern. Der Grund steht unten. Die Leitung kann das Modul unter "
      + "Branchenmodule einschalten. Sonst: die nicht gespeicherten Änderungen verwerfen und neu laden; vorher bei Bedarf als "
      + "Datei sichern.",
    verwerfen: true,
  },
  /* N14-REST: eine Absage zum Inhalt (Personalnummer, Startsaldo, ungültiger Wert). Derselbe Stand scheiterte wieder. */
  abgewiesen: {
    titel: "Der Server hat die Änderung nicht angenommen — sie ist nicht gespeichert",
    text: "Gespeichert wurde nichts, auch keine andere Änderung seit dem letzten Speichern. Der Grund steht unten. "
      + "Korrigiere die Angabe — das nächste Speichern nimmt dann alle Änderungen mit. Oder verwirf die nicht gespeicherten "
      + "Änderungen und lade neu; sichere sie vorher bei Bedarf als Datei.",
    verwerfen: true,
  },
  zuViel: {
    titel: "Gerade zu viele Anfragen — die letzten Änderungen sind noch nicht gespeichert",
    text: "Warte einen Moment und sende dann noch einmal. Die Änderungen bleiben in diesem Reiter erhalten.",
    nochmal: true,
  },
  /* Stabilisierung 15.12.2026 (Betreiberentscheidung 3): 503 mit Erklärung des Servers — Sperre des Widerrufstands, nicht
     lesbarer Bestand, zu großer Betrieb. Kein „Fehler auf der Gegenseite“ und kein „zweiter Versuch hilft oft“: Ob er
     hilft, sagt der Grund darunter. */
  sperre: {
    titel: "Der Server hat die Änderung nicht angenommen — sie ist noch nicht gespeichert",
    text: "Der Server ist erreichbar, kann diese Änderung aber gerade nicht entgegennehmen. Es wurde nichts gespeichert, auch "
      + "keine andere Änderung seit dem letzten Speichern; die Änderungen bleiben in diesem Reiter erhalten. Der Grund steht "
      + "unten, und mit ihm, ob ein neuer Versuch hilft. Bleibt es dabei, sichere die Arbeit als Datei und verständige die "
      + "Betriebsleitung bzw. den Betreiber.",
    nochmal: true,
  },
  /* Stabilisierung 15.12.2026: 403 MONAT_ABGESCHLOSSEN — der Monat ist abgeschlossen, nicht die Rolle fehlt. */
  monatAbgeschlossen: {
    titel: "Der Monat ist abgeschlossen — die Änderung ist nicht gespeichert",
    text: "Die Änderung betrifft Zeiten oder Stempel eines abgeschlossenen Monats. Das liegt nicht an deiner Rolle: Ein "
      + "abgeschlossener Monat bleibt, wie er ist, bis die Leitung ihn wieder öffnet. Gespeichert wurde nichts, auch keine "
      + "andere Änderung seit dem letzten Speichern. Der Grund steht unten. Die nicht gespeicherten Änderungen verwerfen und "
      + "neu laden; vorher bei Bedarf als Datei sichern.",
    verwerfen: true,
  },
  /* Plan-Nachtrag (409 ABWEICHUNG_VERGANGEN): nach „Abbrechen“ im Fenster bleibt die Änderung ungespeichert stehen. Eigener Text statt
     „Woran es lag, ist von hier aus nicht zu erkennen“; „Noch einmal senden“ fragt wieder nach dem Grund. */
  nachtrag: {
    titel: "Die Änderung an einem vergangenen Tag ist nicht gespeichert",
    text: "Für Änderungen vor gestern verlangt der Plan einen Grund (Plan-Nachtrag). Die Änderung steht nur in diesem Reiter. "
      + "Mit „Noch einmal senden“ wirst du nach dem Grund gefragt. In einem abgeschlossenen Monat geht es nur über die "
      + "Korrekturrevision der Leitung; sichere die Arbeit dann als Datei.",
    nochmal: true,
  },
  unbekannt: {
    titel: "Die letzten Änderungen sind nicht gespeichert",
    text: "Woran es lag, ist von hier aus nicht zu erkennen. Ein zweiter Versuch ist "
      + "der erste Schritt; hilft er nicht, sichere die Arbeit als Datei.",
    nochmal: true, hilfe: true,
  },
};

/** ISO-Daten (JJJJ-MM-TT) für die Anzeige in deutsche Schreibweise (TT.MM.JJJJ) übersetzen. */
const isoDatumDeutsch = (s) => String(s || "").replace(/\b(\d{4})-(\d{2})-(\d{2})\b(?!T\d{2}:)/g, "$3.$2.$1");

/** Bekannte technische Fehlerkennungen für die lesbare Anzeige übersetzen (Rohwert bleibt im Support-Link). */
const LAGE_TEXT_KARTE = {
  "nicht-angemeldet": "Sitzung nicht angemeldet",
  RAUM_GESPERRT: "Datenraum vorübergehend gesperrt",
  SPEICHERN_BELEGT: "Speicher gerade ausgelastet",
  LESEN_BELEGT: "Lesezugriff gerade ausgelastet",
};
function lageTextAnzeige(text) {
  const s = String(text || "").trim();
  if (!s) return "";
  if (LAGE_TEXT_KARTE[s]) return LAGE_TEXT_KARTE[s];
  if (/^(?:Failed to fetch|NetworkError\b|Load failed$)/i.test(s)) return "Server nicht erreichbar";
  return isoDatumDeutsch(s);
}

/** § 34a-Absage zum Lesen: Name der betroffenen Person (aus `ziel`, nur wenn sie im eigenen Bestand steht) und das Datum
    in deutscher Schreibweise. Nur Anzeige — Prüfung und Servertext bleiben. */
export function absageAnzeige(text, ziel, personen) {
  const t = String(text || "");
  if (!t.includes("§ 34a")) return t;
  const p = ziel && (personen || []).find((x) => String(x.id) === String(ziel.personId));
  const name = p ? [p.vorname, p.nachname].filter(Boolean).join(" ") : "";
  return t.replace(/Einteilung am (\d{4})-(\d{2})-(\d{2})/,
    (_, jahr, monat, tag) => `Einteilung${name ? ` von ${name}` : ""} am ${tag}.${monat}.${jahr}`);
}

/** Rückfrage vor dem Verwerfen (Review #354, Auflage 1). Abbrechen: nichts geschieht (der Auftrag bleibt ausstehend,
    kein Neuladen). Bestätigen: gescheiterter und wartender Auftrag verworfen, dann neu laden.
    @returns {boolean} verworfen */
export function verwerfenMitRueckfrage() {
  const frage = "Alle nicht gespeicherten Änderungen dieser Seite werden verworfen, und die Seite lädt neu. "
    + "Wer sie behalten will, sichert sie vorher als Datei. Jetzt verwerfen?";
  return mitBestaetigung(
    frage,
    { titel: "Änderungen verwerfen?", jaText: "Verwerfen und neu laden", neinText: "Abbrechen", gefahr: true },
    () => {
      SP.allesAusstehendeVerwerfen();
      window.location.reload();
      return true;
    },
    false,
  );
}

/* Befund B-L4c: Nach dem Sitzungsende hat sich eine andere Sitzung angemeldet (anderer Inhaber: Person, Betrieb oder
   Datenraum). speicher.js hat die Eingaben der vorherigen Sitzung verworfen und nichts gesendet; die Seite lädt neu,
   damit auch die Anzeige nichts der vorherigen Sitzung mehr zeigt. */
function fremdVerworfen(melde, still = false) {
  if (!still) melde("Angemeldet mit einem anderen Zugang — die nicht gespeicherten Eingaben der vorherigen Sitzung wurden verworfen.");
  window.location.reload();
}

/** Review #382 A-a: Text, wenn die Konfliktfrage nach einem Anmeldungswechsel keine gültige Absage mehr hat. */
export const OHNE_ABSAGE_TEXT = "Die Konfliktfrage gehört zur vorherigen Anmeldung und lässt sich hier nicht mehr entscheiden. "
  + "Sichere deine Änderungen bei Bedarf als Datei, verwirf sie dann und lade neu.";

/* N14-REST: Nach dem Sitzungsende mit dem Konto (E-Mail und Passwort, ggf. zweiter Faktor) wieder anmelden, ohne die
   Eingaben zu verlieren. Nur die vorhandenen Wege (/api/account/anmelden, mitgliedschaften, betrieb); ob die neue
   Arbeitssitzung zum selben Raum und zur selben Person gehört, prüft speicher.js vor der Übernahme. Die Felder stehen
   ohne eigenen Stil in der Knopfzeile der Leiste. */
export const KONTO_FREMD_TEXT = "Dieser Arbeitsbereich gehört nicht zur bisherigen Anmeldung. Es wurde nichts gesendet — "
  + "deine Änderungen liegen weiter hier.";
export const KONTO_UNKLAR_TEXT = "Die Anmeldung ließ sich nicht prüfen. Es wurde nichts gesendet. Versuche es noch einmal oder "
  + "sichere die Änderungen als Datei.";

/** @param {{ onAngemeldet: () => Promise<void> }} p */
function KontoNeuAnmeldung({ onAngemeldet }) {
  const [offen, setOffen] = useState(false);
  const [email, setEmail] = useState("");
  const [passwort, setPasswort] = useState("");
  const [zf, setZf] = useState(null);
  const [liste, setListe] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(null);

  const fuehreAus = async (fn) => {
    if (laeuft) return;
    setLaeuft(true); setFehler(null);
    try { await fn(); }
    catch (e) {
      if (e && (e.zweifaktor === "erforderlich" || e.zweifaktor === "falsch")) setZf((v) => (v === null ? "" : v));
      setFehler(String((e && e.message) || e));
    }
    finally { setLaeuft(false); }
  };
  const oeffnen = async (raum, einziger) => {
    const erg = await SP.kontoSitzungUebernehmen((await KONTO.betriebOeffnen(raum)).token);
    if (erg === "ok") { setListe(null); await onAngemeldet(); return; }
    /* Falsches Konto: dessen Kontositzung nicht auf diesem Gerät stehen lassen. */
    if (erg === "fremd" && einziger) { await KONTO.abmelden().catch(() => {}); setListe(null); }
    setFehler(erg === "fremd" ? KONTO_FREMD_TEXT : KONTO_UNKLAR_TEXT);
  };
  const anmelden = () => {
    if (!email.trim() || !passwort) return;
    fuehreAus(async () => {
      await KONTO.anmelden(email.trim(), passwort, zf && zf.trim() ? zf.trim() : undefined);
      const m = await KONTO.mitgliedschaften();
      setPasswort(""); setZf(null);
      if (m.length === 1) await oeffnen(m[0].raum, true);
      else if (m.length) setListe(m);
      else setFehler(KONTO_FREMD_TEXT);
    });
  };
  const eingabe = (e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) anmelden(); };

  if (!offen) return <Btn size="sm" kind="quiet" onClick={() => setOffen(true)}>Mit E-Mail und Passwort anmelden</Btn>;
  return (<>
    {liste ? liste.map((m) => (
      <Btn key={m.raum} size="sm" disabled={laeuft} onClick={() => fuehreAus(() => oeffnen(m.raum, false))}>{m.name || m.raum}</Btn>
    )) : (<>
      <Inp type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} onKeyDown={eingabe}
        placeholder="E-Mail" aria-label="E-Mail" />
      <Inp type="password" autoComplete="current-password" value={passwort} onChange={(e) => setPasswort(e.target.value)}
        onKeyDown={eingabe} placeholder="Passwort" aria-label="Passwort" />
      {zf !== null && <Inp value={zf} {...CODEFELD} onChange={(e) => setZf(e.target.value)} onKeyDown={eingabe}
        placeholder="Code aus der App" aria-label="Code aus der App" />}
      <Btn size="sm" disabled={laeuft || !email.trim() || !passwort} onClick={anmelden}>
        {laeuft ? "Läuft …" : "Mit Konto anmelden und senden"}</Btn>
    </>)}
    {fehler && <span role="status">{fehler}</span>}
  </>);
}

/* ANW-T03-1: Absagen des Servers zum Inhalt (eine Regel, ein fester Eintrag, die Rolle …). Ein zweiter Versuch ändert
   daran nichts; wer weiterarbeitet, hält den Stand sonst für gespeichert. Diese Leiste rückt deshalb ins Bild und nimmt
   den Fokus — je Absage einmal, nicht bei jedem weiteren Speicherversuch mit demselben Grund. Netz, Sitzung und
   Serverfehler nicht: Dort tippt jemand womöglich weiter, und die Eingaben gehen beim nächsten Versuch mit. */
export const ABSAGE_ARTEN = Object.freeze(["regel", "keinRecht", "eintragFest", "modulAus", "kalendertag", "schichtmodell",
  "stempelStand", "ausnahmeZurueck", "abgewiesen", "monatAbgeschlossen"]);
/* B1 (Review): Wer gerade in ein Feld tippt, behält den Fokus — die Leiste (role=alert) wird angesagt und rückt erst
   ins Bild, wenn das Feld verlassen ist. */
const tipptGerade = () => {
  const a = typeof document !== "undefined" ? document.activeElement : null;
  return !!a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) && !a.closest("[role=alert]");
};
/** @param {HTMLElement} el */
const zeigen = (el) => {
  if (!el.isConnected) return;
  if (tipptGerade()) {
    document.addEventListener("focusout", () => setTimeout(() => zeigen(el), 0), { once: true });
    return;
  }
  if (typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "nearest" });
  el.focus({ preventScroll: true });
};
/* B1 (Review): Jede Absage rückt einmal ins Bild — eine Leiste, die mit einem später geöffneten Blatt erscheint, nimmt
   den Fokus nicht noch einmal (der Fokus gehört dann dem Blatt und kehrt beim Schließen zum Auslöser zurück). */
let zuletztGezeigt = null;
const absageSchluessel = (lage) => (lage && ABSAGE_ARTEN.includes(lage.art)
  ? `${lage.art}|${lage.text || ""}|${lage.grund || ""}|${lage.bereich || ""}|${lage.ziel ? `${lage.ziel.personId}|${lage.ziel.datum}` : ""}` : null);

export function NichtGespeichert({ lage, melde, aufGeloest, onKonflikt = null, personen = [] }) {
  const [laeuft, setLaeuft] = useState(false);
  const kasten = useRef(/** @type {HTMLDivElement | null} */ (null));
  const gezeigt = useRef(/** @type {string | null} */ (null));
  const nachBlatt = useRef(false);
  const schluessel = absageSchluessel(lage);
  useEffect(() => {
    const el = kasten.current;
    if (!schluessel || !el || gezeigt.current === schluessel) return;
    gezeigt.current = schluessel;
    if (zuletztGezeigt === schluessel) return;
    /* Steht ein Blatt offen, zeigt es die Leiste selbst (BlattHinweis); die Hauptansicht folgt, sobald das letzte Blatt
       zu ist (sonst gäbe das Blatt den Fokus an seinen Auslöser zurück, und die Leiste läge wieder außerhalb des Bildes). */
    if (!el.closest(".blatt") && blattStapel.length) { nachBlatt.current = true; return; }
    zuletztGezeigt = schluessel;
    zeigen(el);
  }, [schluessel]);
  useEffect(() => {
    if (!schluessel) { nachBlatt.current = false; return undefined; }
    const zu = () => { if (nachBlatt.current && !blattStapel.length && kasten.current) { nachBlatt.current = false; zeigen(kasten.current); } };
    window.addEventListener(BLATT_ZU, zu);
    return () => window.removeEventListener(BLATT_ZU, zu);
  }, [schluessel]);
  /* Review #381 (1): Enter im Codefeld und der Knopf dürfen keinen zweiten Vorgang starten, solange einer läuft. */
  const laeuftJetzt = useRef(false);
  const [code, setCode] = useState("");
  /* Zweiter Faktor: null, bis der Server ihn verlangt — ohne das Feld käme man hier nie wieder hinein. */
  const [zf, setZf] = useState(null);
  const automatisch = !!(lage && SPEICHERLAGE[lage.art] && SPEICHERLAGE[lage.art].automatischNeuladen);
  useEffect(() => { if (automatisch) window.location.reload(); }, [automatisch]);
  if (!lage) return null;
  const l = SPEICHERLAGE[lage.art] || SPEICHERLAGE.unbekannt;
  const ohneAbsage = !!l.konflikt && SP.konfliktOhneAbsage();

  const nochmal = async () => {
    if (laeuftJetzt.current) return;
    laeuftJetzt.current = true;
    setLaeuft(true);
    try {
      const erg = await SP.nochmalSchreiben();
      if (erg.fremd) { fremdVerworfen(melde, lage.art === "fremd"); return; }
      if (erg.ok) { aufGeloest(); melde("Gespeichert."); }
      else melde("Es hat wieder nicht geklappt.");
    } catch { melde("Es hat wieder nicht geklappt."); }
    finally { laeuftJetzt.current = false; setLaeuft(false); }
  };

  /* Anmelden muss in diesem Reiter geschehen, nicht in einem zweiten.

     Bei einer 401 verwirft speicher.js den Zugangsschlüssel — richtig, denn
     er ist tot. Nur: Ein neues Fenster legt seinen Schlüssel dort ab, wo
     dieser Reiter ihn nicht sieht. Der Rat „melde dich nebenan an und komm
     zurück" führte deshalb geradewegs in dieselbe Meldung. */
  const anmeldenUndSenden = async () => {
    const c = code.trim().toUpperCase();
    if (!c || laeuftJetzt.current) return;
    laeuftJetzt.current = true;
    setLaeuft(true);
    try {
      const ergAn = await SP.codeSitzungUebernehmen(c, SP.wirdGemerkt(), zf && zf.trim() ? zf.trim() : undefined,
        () => bestaetigeDialog("Dieser Zugangscode gehört zu einer anderen Person oder einem anderen Betrieb. "
          + "Wenn du wechselst, werden die nicht gespeicherten Änderungen der vorherigen Sitzung verworfen und die Seite lädt neu. "
          + "Sichere sie vorher bei Bedarf über „Als Datei sichern“. Trotzdem wechseln und verwerfen?",
        { titel: "Zugang wechseln?", jaText: "Wechseln und verwerfen", neinText: "Abbrechen", gefahr: true }));
      if (ergAn === "abgebrochen") { melde("Wechsel abgebrochen — deine nicht gespeicherten Änderungen bleiben hier erhalten."); return; }
      if (ergAn === "unklar") { melde("Die Anmeldung ließ sich nicht prüfen. Es wurde nichts gesendet — deine Änderungen liegen weiter hier."); return; }
      if (ergAn === "fremd") { fremdVerworfen(melde, lage.art === "fremd"); return; }
      setZf(null);
      const erg = await SP.nochmalSchreiben();
      if (erg.fremd) { fremdVerworfen(melde, lage.art === "fremd"); return; }
      if (erg.ok) { aufGeloest(); melde("Angemeldet und gespeichert."); }
      else melde("Angemeldet — das Speichern hat trotzdem nicht geklappt.");
    } catch (e) {
      if (e && (e.zweifaktor === "erforderlich" || e.zweifaktor === "falsch")) setZf("");
      melde(String(e.message || e));
    }
    finally { laeuftJetzt.current = false; setLaeuft(false); }
  };

  const sichern = () => {
    const b = SP.ausstehenderBestand();
    if (!b) return melde("Es liegt nichts mehr aus.");
    const marke = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    if (lade(`centric-ungespeichert-${marke}.json`, JSON.stringify(b, null, 2),
      "application/json;charset=utf-8")) {
      SP.ausstehendGesichert();   // WP-48.5: beforeunload fragt danach nicht mehr (nur nach einem Löschlauf wirksam)
      melde("Als Datei gesichert.");
    }
  };

  return (
    <div role="alert" style={{ padding: "16px 20px", borderRadius: "var(--v4-r-mittel)", marginBottom: 20,
      scrollMarginTop: "calc(var(--kopf-hoehe) + 108px)",
      background: C.dangerLight, border: `1px solid ${C.danger}44` }} ref={kasten} tabIndex={-1}>
      <div style={{ fontSize: 15, fontWeight: 650, marginBottom: 6 }}>{l.titel}</div>
      <p style={{ fontSize: 13.5, color: C.dim, lineHeight: 1.6, margin: "0 0 14px", maxWidth: "72ch" }}>
        {l.textS34a && String(lage.text || "").includes("§ 34a") ? l.textS34a : l.text}</p>
      {ohneAbsage && <p style={{ fontSize: 13.5, lineHeight: 1.6, margin: "0 0 14px", maxWidth: "72ch" }}>
        {OHNE_ABSAGE_TEXT}</p>}
      {/* E1 (Review #397): Begründung des Servers zu einer 403 (speicher.js `grund`) — als Text, nie als Markup. */}
      {typeof lage.grund === "string" && lage.grund && <p style={{ fontSize: 13.5, lineHeight: 1.6, margin: "0 0 14px",
        maxWidth: "72ch", overflowWrap: "anywhere" }}>Begründung: {lage.grund}</p>}
      {l.verwerfen && (lage.bereich || lage.text) && <p style={{ fontSize: 13.5, lineHeight: 1.6, margin: "0 0 14px", maxWidth: "72ch" }}>
        {lage.bereich ? <>Bereich: <strong>{lage.bereich}</strong>. </> : null}{lage.art === "kalendertag" ? absageAnzeige(lage.text, lage.ziel, personen) : isoDatumDeutsch(absageAnzeige(lage.text, lage.ziel, personen))}</p>}
      <div style={{ display: "flex", gap: 9, flexWrap: "wrap", alignItems: "center" }}>
        {l.konflikt && onKonflikt && !ohneAbsage && <Btn kind="primary" size="sm" onClick={onKonflikt}>Konflikt entscheiden</Btn>}
        {/* Review #382 A-a: ohne gültige Absage nichts zu entscheiden — sichern, dann verwerfen und neu laden. */}
        {ohneAbsage && <Btn size="sm" kind="danger" onClick={() => { verwerfenMitRueckfrage(); }}>
          Änderungen verwerfen und neu laden</Btn>}
        {l.nochmal && <Btn kind="primary" size="sm" disabled={laeuft} onClick={nochmal}>
          {laeuft ? "Wird gesendet …" : "Noch einmal senden"}</Btn>}
        {l.neuAnmelden && (<>
          <Inp value={code} onChange={(e) => setCode(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229 && !laeuft) anmeldenUndSenden(); }}
            placeholder="Zugangscode" aria-label="Zugangscode"
            style={{ width: 190, textTransform: "uppercase", letterSpacing: ".05em" }} />
          {zf !== null && <Inp value={zf} {...CODEFELD} onChange={(e) => setZf(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229 && !laeuft) anmeldenUndSenden(); }}
            placeholder="Code aus der App" aria-label="Code aus der App" />}
          <Btn kind="primary" size="sm" disabled={laeuft || !code.trim()} onClick={anmeldenUndSenden}>
            {laeuft ? "Läuft …" : "Anmelden und senden"}</Btn>
          <KontoNeuAnmeldung onAngemeldet={async () => {
            const erg = await SP.nochmalSchreiben();
            if (erg.fremd) fremdVerworfen(melde, lage.art === "fremd");
            else if (erg.ok) { aufGeloest(); melde("Angemeldet und gespeichert."); }
            else melde("Angemeldet — das Speichern hat trotzdem nicht geklappt.");
          }} />
        </>)}
        {/* Der Ausweg, der nichts voraussetzt — kein Netz, keine Sitzung,
            kein Recht. Er funktioniert immer. */}
        <Btn size="sm" onClick={sichern}>Als Datei sichern</Btn>
        {l.neuladen && <Btn size="sm" kind="quiet"
          onClick={() => window.location.reload()}>Seite neu laden</Btn>}
        {/* Folgepunkt (1): verwerfen (gescheitert und wartend), dann neu laden — nur nach Rückfrage. */}
        {l.verwerfen && <Btn size="sm" kind="danger" onClick={() => { verwerfenMitRueckfrage(); }}>
          Änderungen verwerfen und neu laden</Btn>}
        {l.hilfe && <a className="btn btn-sm btn-quiet" href={hilfeVerweis({ betreff: "CENTRIC — Speichern schlägt fehl",
          zusatz: `Lage: ${lage.art}\nMeldung: ${lage.text}\nZeit: ${lage.zeit}` })}
          style={{ fontSize: 13, color: C.accent }}>Uns schreiben</a>}
        {/* Review #354: bei „kalendertag" steht der Text schon oben mit dem Bereich — nicht doppelt. */}
        {!l.verwerfen && lage.text && lage.text !== lage.grund && <span style={{ fontSize: 11.5, color: C.dimmer, marginLeft: "auto", ...NUM }}>
          {lageTextAnzeige(lage.text)}</span>}
      </div>
    </div>);
}

/* Nach „Meinen Stand übernehmen“: Was wegen des zu neuen Zugangs nicht mitging (ENTSCHEIDENDE_NEU, app/uebernahme.js),
   bleibt mit vollständiger Liste stehen, bis es über „Fertig“ geschlossen wird (nicht per Escape oder Klick daneben) — die eigenen Eingaben sind sonst nirgends mehr. */
function UebernahmeRest({ rest, onSchliessen, melde }) {
  const sichern = () => {
    const marke = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    if (lade(`centric-nicht-uebernommen-${marke}.json`, JSON.stringify({ ...rest.meiner, nichtUebernommen: rest.liste }, null, 2),
      "application/json;charset=utf-8")) melde("Als Datei gesichert.");
  };
  return (
    <BlattHinweis.Provider value={null}>
    <Sheet open nurKnopf onClose={onSchliessen} titel="Nicht übernommen" width={560}>
      <p>Dein Zugang ist für die Zeit von Leitung und Planung noch zu neu. Bei diesen Ist-Zeiten
        ({rest.liste.length}) bleibt der gespeicherte Stand:
        {rest.liste.map((a) => <span key={`${a.name}|${a.datum}`}><br />{a.name}, {a.datum.split("-").reverse().join(".")}:
          {" "}{abweichungText(a)}</span>)}
      </p>
      <Btn size="sm" onClick={sichern}>Als Datei sichern</Btn>
    </Sheet>
    </BlattHinweis.Provider>);
}

/* P2-20 (Hinweis, Verhalten unverändert): „Meinen Stand übernehmen" schickt den ganzen eigenen Stand mit dem ETag
   der Absage; der Server schreibt ihn ohne Abgleich. Ersetzt wird damit auch, was andere seit dem letzten eigenen
   Laden an anderer Stelle geändert haben (weitere Monate, Stammdaten), die der Dialog nicht nennt — das sagt der
   Text ehrlich dazu. Er trägt auch beim reinen Stammdaten-Konflikt ohne Monatsliste. */
const WEITERES_ERSETZT = "Auch weitere Änderungen anderer seit deinem letzten Laden, etwa in anderen Monaten "
  + "oder in den Stammdaten, können dabei ersetzt werden.";

export function Konfliktfenster({ lage, onSchliessen, onUebernehmen, melde }) {
  const rahmen = useRef(null);
  const [uebernehmenFrage, setUebernehmenFrage] = useState(false);
  const nurKnopf = !!(lage && lage.nachUebernahme);   // die Liste schließt nur über ihre Schaltfläche, nicht per Escape
  useDialogFokus(rahmen, !nurKnopf, onSchliessen, true);

  if (lage && lage.nachUebernahme) return <UebernahmeRest rest={lage.nachUebernahme} onSchliessen={onSchliessen} melde={melde} />;
  const monate = Array.isArray(lage && lage.monate) ? lage.monate.map(monatText) : [];   // „2026-11“ → „November 2026“
  const kern = !!(lage && lage.kernBetroffen);
  const wer = (lage && lage.durch) || "jemand anderes";
  const wann = lage && lage.zeit ? new Date(lage.zeit) : null;

  /* Was „Meinen Stand übernehmen“ nicht speichern kann, steht vor der Entscheidung da (app/uebernahme.js). */
  const angleichen = (stand, o) => meinStandAngleichen(stand, lage && lage.bestand, SP.zugangsdaten(), { gelesen: SP.gelesenerStand(), ...o });
  const fest = lage && !lage.ohneUebernehmen ? angleichen(lage.meiner).ausgelassen : [];

  const sichern = () => {
    const marke = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    /* Die Liste „Nicht übernommen“ geht vollständig mit, mit eigenem und gespeichertem Wert. */
    const inhalt = fest.length ? { ...lage.meiner, nichtUebernommen: fest } : lage.meiner ?? null;
    if (lade(`centric-mein-stand-${marke}.json`, JSON.stringify(inhalt, null, 2),
      "application/json;charset=utf-8")) melde("Als Datei gesichert.");
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Gleichzeitig bearbeitet"
      style={{ position: "fixed", inset: 0, background: "var(--c-ueberlagerung)",
        backdropFilter: "blur(6px)", zIndex: 90, display: "flex", alignItems: "center",
        justifyContent: "center", padding: 20 }}>
      {/* B-P3: auch am Telefon (Telefonschale) — höher als der Bildschirm wird das Blatt in sich gerollt, nicht abgeschnitten. */}
      <div ref={rahmen} tabIndex={-1} className="blatt"
        style={{ maxWidth: 560, padding: 28, outline: "none", maxHeight: "100%", overflowY: "auto" }}>
        <div style={{ fontSize: 18, fontWeight: 650, marginBottom: 10 }}>
          {monate.length === 1   /* Eine Planänderung schreibt auch Protokoll und Mitteilungen („kern“): die Monate zuerst nennen. */
            ? `${monate[0]} wurde gleichzeitig bearbeitet`
            : monate.length > 1
              ? `${monate.length} Monate wurden gleichzeitig bearbeitet`
              : kern
                ? "Die Stammdaten wurden gleichzeitig geändert"
                : "Gleichzeitig bearbeitet"}
        </div>

        <p style={{ fontSize: 13.5, color: C.dim, lineHeight: 1.6, margin: "0 0 14px" }}>
          {wer} hat gespeichert
          {wann && `, während du gearbeitet hast — zuletzt um ${
            wann.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" })}`}.
          Arbeit in verschiedenen Monaten führt CENTRIC von selbst zusammen;
          hier überschneidet sie sich wirklich.
        </p>

        {monate.length > 0 && (
          <div style={{ display: "flex", gap: 7, flexWrap: "wrap", marginBottom: 16 }}>
            {monate.map((mo) => <Pill key={mo} tone="warn" size="sm">{mo}</Pill>)}
          </div>)}

        <div style={{ display: "grid", gap: 10, marginBottom: 6 }}>
          <div className="karte" style={{ padding: "13px 15px" }}>
            <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 3 }}>
              Neu laden</div>
            <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.5, marginBottom: 10 }}>
              {lage && lage.selbstAbgleich
                ? `Du siehst den Stand von ${wer}. Deine Änderungen seit dem letzten Speichern sind dann weg. `
                  + "Lädst du nicht neu, bleiben sie erhalten: Beim nächsten Speichern gleicht CENTRIC sie mit dem gespeicherten "
                  + "Stand ab und fragt bei Überschneidungen nach."
                : <>Du siehst den Stand von {wer}. Deine Änderungen seit dem letzten
              Speichern sind weg.</>}</div>
            {/* Folgepaket #365: ohne Teilweg sichtbar verwerfen (Rückfrage), sonst schickte das Schließen nichts, aber
                der Browser fragte „Seite verlassen?". Mit Teilweg (ohneUebernehmen) unverändert. */}
            <Btn size="sm" kind="primary" onClick={() => {
              if (lage && lage.ohneUebernehmen) window.location.reload(); else verwerfenMitRueckfrage(); }}>
              Neu laden</Btn>
          </div>

          {/* WP-48.5 (Entscheidung 6.4): War in dieser Sitzung der Teilweg aktiv, gibt es kein blindes Übernehmen —
              auch nicht im Rückfall auf den Voll-PUT. Ohne Teilweg bleibt die Karte wie bisher. */}
          {!(lage && lage.ohneUebernehmen) && <div className="karte" style={{ padding: "13px 15px" }}>
            <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 3 }}>
              Meinen Stand nehmen</div>
            <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.5, marginBottom: 10 }}>
              Dein Stand wird gespeichert. Was {wer}
              {monate.length ? ` in ${monate.join(", ")}` : ""} geändert hat, ist
              danach weg. {WEITERES_ERSETZT} Bitte vorher kurz Rücksprache halten.
              {fest.length > 0 && <><br /><br /><strong>Nicht übernommen</strong> werden {fest.length > 20 ? `${fest.length} Ist-Zeiten` : "diese Ist-Zeiten"} (gestempelt,
                abgeschlossen, Selbstauskunft oder eigene Zeit); dort bleibt der gespeicherte Stand.
                {fest.slice(0, 20).map((a) => <span key={`${a.name}|${a.datum}`}><br />{a.name}, {a.datum.split("-").reverse().join(".")}:
                  {" "}{abweichungText(a)}</span>)}
                {fest.length > 20 && <><br />… und {fest.length - 20} weitere. Vollständig in der gesicherten Datei.</>}</>}</div>
            <Btn size="sm" kind="danger" onClick={() => setUebernehmenFrage(true)}>Meinen Stand übernehmen</Btn>
          </div>}

          <div className="karte" style={{ padding: "13px 15px" }}>
            <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 3 }}>
              Erst einmal sichern</div>
            <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.5, marginBottom: 10 }}>
              Legt deinen Stand als Datei ab. Nichts geht verloren, gespeichert
              ist damit aber auch nichts.</div>
            <Btn size="sm" onClick={sichern}>Als Datei sichern</Btn>
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 14 }}>
          <Btn kind="quiet" onClick={onSchliessen}>Später entscheiden</Btn>
        </div>
      </div>
      {uebernehmenFrage && (
        <Fenster titel="Fremde Änderungen überschreiben?" breit={480} onClose={() => setUebernehmenFrage(false)}>
          <div className="c15-dialog-koerper">
            <p className="c15-dialog-absatz-dim">
              {`Die Änderungen von ${wer}${monate.length ? ` in ${monate.join(", ")}` : ""} werden überschrieben. ${WEITERES_ERSETZT} Das lässt sich nicht rückgängig machen.`}
            </p>
            <div className="c15-dialog-fuss">
              <Btn kind="quiet" onClick={() => setUebernehmenFrage(false)}>Abbrechen</Btn>
              <Btn kind="danger" onClick={() => {
                setUebernehmenFrage(false);
                const gelesen = SP.gelesenerStand();   // vor konfliktLoesen: danach gilt der Stand der Absage als gelesen
                onUebernehmen((o) => uebernahmeSenden({ ...o, angleichen: (stand, x) => angleichen(stand, { gelesen, ...x }) }));
              }}>Trotzdem übernehmen</Btn>
            </div>
          </div>
        </Fenster>)}
    </div>);
}

/* ==========================================================================
   OHNE NETZ

   Der Dienstarbeiter hält den zuletzt geladenen Plan bereit. Das ist genau
   dann nützlich, wenn es zählt — Kellergeschoss, Parkhaus, Funkloch — und
   genau dann gefährlich, wenn niemand merkt, dass der Stand alt ist.

   Deshalb diese Leiste. Sie sagt beides: dass die Verbindung fehlt und wie
   alt das ist, was auf dem Bildschirm steht.
   ========================================================================== */
export function Offlineleiste({ lage, m, ym }) {
  if (!lage) return null;
  const geholt = lage.geholt ? new Date(lage.geholt) : null;
  const minuten = geholt ? Math.round((Date.now() - geholt.getTime()) / 60000) : null;
  const alter = minuten === null ? null
    : minuten < 2 ? "gerade eben"
      : minuten < 60 ? `vor ${minuten} Minuten`
        : minuten < 1440 ? `vor ${Math.round(minuten / 60)} Stunden`
          : `vor ${Math.round(minuten / 1440)} Tagen`;

  return (
    <div role="status" style={{ padding: "12px 18px", borderRadius: "var(--v4-r-mittel)", marginBottom: 20,
      background: C.warnLight, border: `1px solid ${C.warn}33`,
      display: "flex", gap: 14, alignItems: "baseline", flexWrap: "wrap" }} className="noprint">
      <span style={{ fontSize: 14, fontWeight: 640 }}>Keine Verbindung</span>
      {/* min(): auch in der Telefonschale bei 320 px kein waagrechtes Scrollen (B-P2). */}
      <span style={{ fontSize: 13.5, color: C.dim, lineHeight: 1.55, flex: 1, minWidth: "min(260px, 100%)" }}>
        Der Plan ist lesbar, aber Änderungen lassen sich nicht speichern.
        {alter ? ` Der angezeigte Stand wurde ${alter} geholt.` : ""}{standHinweis(m, ym) ? ` Veröffentlichter Plan: ${standHinweis(m, ym)}.` : null}
        {" "}Sobald die Verbindung zurück ist, verschwindet dieser Hinweis.
      </span>
    </div>);
}
