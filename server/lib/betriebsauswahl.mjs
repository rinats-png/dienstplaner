import {
  mitgliedschaftenDesAccounts, mitgliedschaftLesen, mitgliedlaufLesen,
  generationStimmt, accountLesenPerId, raumErlaubt,
} from "./accounts.mjs";
import { HERKUNFT_KONTO } from "./arbeitssitzung.mjs";
import { bestandLesen, voruebergehend } from "./bestand.mjs";
import { wirksameRolle, sitzungsRolleBekannt } from "./rechte.mjs";
import { sitzungAnlegen, sitzungBeenden, sitzungsSchluessel, dauerFuer } from "./sitzungen.mjs";
import { kontoSitzungFuerArbeit, kennungBrauchbar, markerAnlegen, markerLoeschen }
  from "./accountsitzungen.mjs";
import { rollenPflicht, zweifaktorRolle } from "./betreiber-zweifaktor.mjs";
import { kontoFaktorAktiv } from "./kontofaktor.mjs";
import { kontoFaktorPflichtImBuch, kontoZugangImBuch } from "./kontowiderrufbuch.mjs";
import { stelleDerKennung } from "./erstbefuellung.mjs";
import { bindungEntwertet } from "./betriebsfolge.mjs";
import { aktivePerson } from "./personengueltig.mjs";
import { heuteBerlin } from "./zeiterfassung.mjs";
import { vertragszugriffLaden } from "./vertragsstatus-ablage.mjs";

/* ==========================================================================
   VOM ACCOUNT IN EINEN BETRIEB

   Drei Dinge waren bisher getrennt, und sie bleiben es:

     ACCOUNT-SITZUNG   Wer ist das? Eine Identität, nichts weiter.
     MITGLIEDSCHAFT    Die serverseitig hinterlegte Beziehung dieses
                       Accounts zu genau EINEM Raum. Sie trägt die
                       Personenkennung und die Rolle aus der Einladung.
     ARBEITSSITZUNG    Ein ausgewählter Betrieb, und daraus abgeleitete
                       Rechte. Das ist die Sitzung, mit der die Anwendung
                       arbeitet (sitzungen.mjs, `t:`).

   Diese Datei ist die Brücke zwischen der ersten und der dritten — und sie
   ist bewusst die einzige Stelle, an der diese Brücke existiert.

   ---------------------------------------------------------------------------
   Was der Aufrufer sagen darf, und was nicht

   Er darf genau eines sagen: welchen Raum er öffnen möchte. Sonst nichts.
   Keine Rolle, keine Person, keine Kontokennung, keine Mitgliedschaft.
   Alles davon wird hier aus der Ablage geholt:

     1. Die Kontokennung kommt aus der geprüften Account-Sitzung, niemals
        aus dem Rumpf.
     2. Die Mitgliedschaft wird für GENAU diese Kennung und GENAU diesen
        Raum gelesen — `mitgliedschaftLesen` gibt nichts zurück, wenn eines
        von beidem nicht passt (auch nicht „die erste" oder „die einzige").
     3. Die Person steht in der Mitgliedschaft und muss im Bestand des
        Raums wirklich existieren.
     4. Die Rolle entscheidet `wirksameRolle` (rechte.mjs) — dieselbe
        Funktion, die auch jede Anfrage eines Zugangscodes beurteilt. Es
        gibt hier keine zweite Rollenlogik, keine „höchste Rolle" und keine
        Rolle am Account.

   Was gespeichert wird, ist die Rolle der Mitgliedschaft; was gilt,
   entscheidet bei jeder Anfrage neu `wirksameRolle` gegen den Bestand
   (daten.mjs tut das für jede Sitzung). Damit ist die Personalliste die
   faktische Wahrheit und bleibt es auch nach der Auswahl: Wer im Betrieb
   die Rolle einer Person ändert, ändert damit ihre Rechte — ohne dass
   irgendwo eine Sitzung nachgezogen werden müsste.

   ---------------------------------------------------------------------------
   Die Liste ist keine Erlaubnis

   `mitgliedschaftenFuerAuswahl` beantwortet nur: Welche Räume kann dieser
   Mensch überhaupt anwählen? Sie ist eine Anzeige. Die Erlaubnis entsteht
   erst in `betriebWaehlen`, und die liest alles noch einmal aus der Ablage.
   Zwischen Anzeige und Auswahl kann eine Mitgliedschaft entzogen worden
   sein; dann scheitert die Auswahl, obwohl die Liste sie noch nannte. Genau
   so gehört es.

   ---------------------------------------------------------------------------
   Eine Mitgliedschaft ohne Person lässt sich nicht öffnen

   Die Rechte kommen aus dem Personendatensatz. Fehlt er — `person: null`
   oder im Bestand nicht mehr vorhanden —, gibt es nichts, woraus sich eine
   Rolle ableiten ließe; `wirksameRolle` fiele auf die Rolle der Einladung
   zurück, und die Einladung ist eine Absicht, kein Personalstand. Deshalb
   ist so eine Mitgliedschaft nicht anwählbar und steht auch nicht in der
   Liste. Das ist dieselbe Entscheidung wie bei der Provisionierung: Eine
   Mitgliedschaft ohne Person ist kein Zugang.

   ---------------------------------------------------------------------------
   Was hier NICHT geschieht

   Keine automatische Auswahl — auch nicht bei genau einer Mitgliedschaft.
   Der Ablauf ist für eine und für zehn derselbe, und damit gibt es keinen
   zweiten, weniger geprüften Weg hinein. Keine Betriebserstellung, keine
   Mitgliedschaft, keine Rollenänderung, kein Eingriff in Zugangscodes.
   ========================================================================== */

/** Was dieser Mensch überhaupt anwählen kann — die Anzeige, nicht die
    Erlaubnis. */
const anzeigbar = (m) => m && m.status === "aktiv" && !!m.person;

/**
 * Die anwählbaren Betriebe eines Accounts.
 *
 * Herausgegeben wird das Wenigste, das für eine Auswahl reicht: der Raum
 * (der stabile Bezeichner, mit dem die Auswahl später arbeitet) und der
 * Name des Betriebs, damit ein Mensch erkennt, was er anklickt.
 *
 * Bewusst NICHT dabei:
 *
 *   rolle       Für die Auswahl ohne Bedeutung, und ihre Ausgabe wäre eine
 *               Einladung, sie im Browser zu merken und später mitzuschicken.
 *               Wer die Rechte wissen will, wählt und bekommt sie vom
 *               Server.
 *   person      Eine Personenkennung des Betriebs gehört nicht in eine
 *               Kontoauskunft.
 *   status      Die Liste enthält ausschließlich anwählbare
 *               Mitgliedschaften, also wäre das Feld immer gleich.
 *   accountId, Speicherschlüssel, mandantId, Betriebsindex, Zeiten
 *               Interna.
 *
 * Ein Raum, dessen Bestand sich nicht lesen lässt, wird mit seinem Raumnamen
 * als Namen genannt statt verschwiegen: Ein vorübergehender Ablagefehler
 * soll keinen Arbeitsbereich unsichtbar machen.
 *
 * @param {object} store  Ablage „centric"
 * @param {string} accountId
 * @returns {Promise<{ok: true, mitgliedschaften: {raum: string, name: string}[]}>}
 */
export async function mitgliedschaftenFuerAuswahl(store, accountId, { vorLesen = null } = {}) {
  const alle = await mitgliedschaftenDesAccounts(store, accountId, { nurAktive: true });
  const heute = heuteBerlin();
  const aus = [];
  for (const m of alle) {
    if (!anzeigbar(m)) continue;
    if (m.mandantId !== undefined && m.mandantId !== null && m.mandantId !== "") {
      const zugM = await vertragszugriffLaden(store, {
        raum: m.raum,
        mandantId: String(m.mandantId),
        rolle: m.rolle,
        zweck: "lesen",
        quelle: "sitzung",
        heute,
        schalterAn: true,
      }).catch(() => null);
      if (zugM && !zugM.erlaubt && (zugM.fall === "abgeschlossen" || zugM.fall === "export_beendet")) continue;
    }
    let name = m.raum;
    /* `vorLesen` (Lesegrenze) belegt vor dem Lesen und gibt die Freigabe zurück; seine Absage wird nicht verschluckt. */
    const frei = vorLesen ? await vorLesen(m.raum) : null;
    try {
      const gelesen = await bestandLesen(store, m.raum);
      const stelle = gelesen && gelesen.bestand ? stelleDerKennung(gelesen.bestand, m.mandantId) : null;
      const mandant = stelle !== null ? gelesen.bestand.mandanten[stelle] : null;
      if (mandant && mandant.name) name = String(mandant.name);
    } catch { /* Name unbekannt (auch bei vorübergehendem Lesefehler), Raum bleibt anwählbar */ }
    finally { if (frei) frei(); }
    aus.push({ raum: m.raum, name });
  }
  return { ok: true, mitgliedschaften: aus };
}

/**
 * Darf die Arbeitssitzung die Kennung des gewählten Betriebs tragen? (WP-18-Nachtrag, siehe betriebWaehlen)
 * @param {Record<string, any>} felder  die Felder der neuen Arbeitssitzung
 * @param {any} m  die frisch gelesene Mitgliedschaft
 * @param {string|null} rolle  die wirksame Rolle der Person
 * @param {any} mandant  der Betrieb, auf den Index und Kennung der Mitgliedschaft zeigen
 */
function kennungZulaessig(felder, m, rolle, mandant) {
  if (!m || m.status !== "aktiv") return false;
  if (felder.demo !== undefined || felder.nurSicherung !== undefined) return false;
  if (m.rolle === "betreiber" || rolle === "betreiber") return false;
  if (!zweifaktorRolle(m.rolle) || !zweifaktorRolle(rolle)) return false;
  if (!mandant || typeof mandant.id !== "string" || !mandant.id) return false;
  return mandant.id === String(m.mandantId);
}

/**
 * Öffnet genau einen Betrieb für genau diesen Account.
 *
 * Jeder Fehlschlag gibt denselben Grund nach außen — die Ebene darüber macht
 * daraus eine einzige Absage. Ob es den Raum gibt, ob dort eine
 * Mitgliedschaft besteht, ob sie entzogen wurde: alles dasselbe. Sonst wäre
 * dieser Endpunkt ein Verzeichnis fremder Betriebe.
 *
 * Die Arbeitssitzung hängt an der Account-Sitzung, mit der sie geöffnet wird
 * (`kontoSitzung`: Kennung und Ende der Sitzung, geprüft vom Aufrufer). Ohne
 * sie entsteht nichts. Die Arbeitssitzung läuft nie über das Ende ihrer
 * Anmeldung hinaus — `gueltigBis` ist entsprechend gekappt, damit die Antwort
 * wahr bleibt.
 *
 * @param {object} store  Ablage „centric"
 * @param {{accountId?: string, raum?: unknown,
 *   kontoSitzung?: ({id?: unknown, bis?: unknown}|null),
 *   jetzt?: () => number, kontoAblage?: (object|null),
 *   vorLesen?: (((raum: string) => Promise<unknown>)|null)}} o
 * @returns {Promise<{ok: true, token: string, gueltigBis: number, raum: string,
 *     name: string, rolle: string, person: string, betrieb: number}
 *   |{ok: false, grund: string, vertragsSperre?: {status: number, code: (string|null), fehler: (string|null), leseUndExportNur?: boolean, exportEnde?: string}}>}
 */
export async function betriebWaehlen(store,
  { accountId, raum, kontoSitzung = null, jetzt = Date.now, kontoAblage = null, vorLesen = null } = {}) {
  /** @type {(grund: string) => {ok: false, grund: string}} */
  const absage = (grund) => ({ ok: false, grund });

  if (!accountId || typeof accountId !== "string") return absage("konto");
  /* Ohne Anmeldung, an der die Arbeit hängen kann, entsteht keine. */
  const asId = kontoSitzung && kontoSitzung.id;
  const asBis = Number(kontoSitzung && kontoSitzung.bis);
  if (!kennungBrauchbar(asId) || !Number.isFinite(asBis) || asBis < jetzt())
    return absage("konto-sitzung");
  /* Die Form des Raumnamens prüft dieselbe Funktion, die auch eine
     Mitgliedschaft prüft — samt Ausschluss der Demoräume: Ein Demozugang
     braucht kein Konto und darf über diesen Weg nicht entstehen. */
  if (typeof raum !== "string" || !raumErlaubt(raum)) return absage("raum");

  /* Die Mitgliedschaft, noch einmal frisch aus der Ablage. Die Liste von
     vorhin zählt hier nicht. */
  const m = await mitgliedschaftLesen(store, accountId, raum).catch(() => null);
  if (!m) return absage("keine-mitgliedschaft");
  if (m.status !== "aktiv") return absage(`status:${m.status}`);
  if (!m.person) return absage("ohne-person");
  /* Eine Mitgliedschaft mit einer Rolle, die es nicht gibt (Altbestand),
     ergibt keine Arbeitssitzung (Commit D1e). Nach außen dieselbe Absage
     wie jede andere. */
  if (!sitzungsRolleBekannt(m.rolle)) return absage("rolle");

  /* Die Generation dieser Beziehung muss stimmen, bevor irgendetwas
     entsteht: Eine Mitgliedschaft, deren Generation nicht die aktuelle ist,
     ist unbrauchbar — etwa weil ein Entzug den Lauf schon weitergezählt hat
     und nur das Schreiben des Status scheiterte. Und ein Altbestand ohne
     Generation bekommt hier keine untergeschoben: Er wird abgewiesen, bis
     sie ausdrücklich nachgetragen ist (accounts.mjs). */
  const lauf = await mitgliedlaufLesen(store, accountId, raum);
  if (!lauf.ok) return absage("lauf");
  if (!generationStimmt(m, lauf.generation)) return absage("generation");

  /* Der Account selbst, autoritativ gelesen: Seine Epoche geht in die
     Bindung der Arbeitssitzung ein, und sein Zustand wird hier noch einmal
     geprüft — nicht nur beim Cookie. */
  const konto = await accountLesenPerId(store, accountId).catch(() => null);
  if (!konto) return absage("konto-fehlt");
  if (konto.status !== "aktiv") return absage("konto-status");
  /* BE-1 (kontowiderrufbuch.mjs): Kontosperre oder Entzug im Konto-Widerrufbuch gilt, auch wenn eine zurückgespielte
     Ablage beides „aktiv“ mit passender Generation zeigt. Nicht prüfbar → wirft (fail-closed, 503). */
  if (await kontoZugangImBuch(store, accountId, { raum, generation: m.generation })) return absage("widerrufen");
  const epoche = Number(konto.epoche);
  if (!Number.isInteger(epoche) || epoche < 1) return absage("epoche");

  /* „Nicht lesbar" oder „gerade gesperrt" ist nicht „kein Bestand": weiterreichen
     (→ 503), statt den Betrieb als fehlend abzulehnen (bestand.mjs, voruebergehend). */
  /* Lesegrenze (lib/lesegrenze.mjs): vor dem Lesen; bei Auslastung wirft sie, angelegt ist dann nichts. */
  if (vorLesen) await vorLesen(raum);
  const gelesenAm = jetzt();
  const gelesen = await bestandLesen(store, raum).catch((e) => { if (voruebergehend(e)) throw e; return null; });
  if (!gelesen || !gelesen.bestand) return absage("kein-bestand");

  /* Der Betriebsindex aus der Mitgliedschaft muss auf denselben Mandanten
     zeigen wie ihre Mandantenkennung. Beides steht in der Mitgliedschaft,
     und wenn es auseinanderläuft — ein Mandant wurde entfernt, die Indizes
     verschoben —, dann öffnet dieser Weg nichts: Ein falscher Index wäre ein
     Zugang zum falschen Betrieb im selben Raum. */
  /* W225 (Betreibervorgabe 07.12.): maßgeblich ist allein die Kennung der Mitgliedschaft. Steht sie genau einmal im
     Raum, gilt ihre JETZIGE Stelle — auch nach Löschen oder Umsortieren davor; doppelt oder fehlend: nichts. Wurde der
     Betrieb nach dem Entstehen der Mitgliedschaft entfernt (auch wieder eingefügt), gilt sie nicht (betriebsfolge.mjs). */
  const stelle = stelleDerKennung(gelesen.bestand, m.mandantId);
  if (stelle === null) return absage("kein-mandant");
  /* Maßgeblich ist das Entstehen der Mitgliedschaft (eingeladenAm), nicht ihre Aktivierung: Eine vor der Entfernung
     ausgesprochene Einladung, nach dem Wiedereinfügen angenommen, wäre sonst ein Erbe. */
  if (bindungEntwertet(gelesen.bestand, m.mandantId, m.eingeladenAm)) return absage("betrieb-entfernt");
  const mandant = gelesen.bestand.mandanten[stelle];
  if (!mandant || typeof mandant !== "object" || String(mandant.id) !== String(m.mandantId)) return absage("kein-mandant");

  /* Die Person muss es wirklich geben. Ohne sie gibt es keine Rolle, die
     sich ableiten ließe. */
  const person = (Array.isArray(mandant.personen) ? mandant.personen : [])
    .find((p) => p && String(p.id) === String(m.person));
  if (!person) return absage("person-fehlt");
  /* Dieselbe strenge Regel wie arbeitssitzungPruefen (sitzungPersonGilt → aktivePerson):
     genau einmal im Betrieb, nicht anonymisiert, aktiv, nicht ausgetreten, Zugang ruht nicht. */
  if (!aktivePerson(mandant, m.person, heuteBerlin(new Date(jetzt())))) return absage("person-fort");

  /* Die Felder der Arbeitssitzung. Gespeichert wird die Rolle der
     Mitgliedschaft; was gilt, entscheidet `wirksameRolle` bei jeder Anfrage
     neu gegen den Bestand. Kein `konto` — es gibt keinen Zugangscode, auf
     den sich eine Sperrung beziehen könnte —, und kein `demo`. Die Betriebskennung (`mandantId`) kommt nur unter den
     Bedingungen von kennungZulaessig dazu (unten). */
  /** @type {Record<string, any>} */
  const felder = {
    bestand: raum,
    name: `${person.vorname || ""} ${person.nachname || ""}`.trim() || String(person.id),
    rolle: m.rolle,
    person: m.person,
    betrieb: stelle,
    /* W225: Lesezeitpunkt des Bestands = Beginn der Bindung (betriebsfolge.mjs, bindungSeit). */
    bindungSeit: gelesenAm,
    einheit: m.einheit ?? null,
    /* Der Anker, an dem diese Sitzung hängt. Vier Werte, alle aus der
       Ablage: die Kennung aus der geprüften Account-Sitzung, Epoche aus dem
       Account, Generation aus dem Lauf der Beziehung. Kein Wert kommt aus
       der Anfrage, und eine Rolle steht nicht darin — sie ist kein
       Widerrufsanker (arbeitssitzung.mjs). Raum und Person stehen schon
       oben; doppelt wird nichts gespeichert. */
    herkunft: { art: HERKUNFT_KONTO, accountId, epoche, generation: lauf.generation,
      sitzung: String(asId) },
  };

  /* Die Rolle, die jetzt gilt — aus der Person im Bestand, über dieselbe
     Funktion, die jede Anfrage beurteilt. Sie geht in die Antwort, damit
     eine Oberfläche weiß, was sie anzeigen darf; verbindlich ist sie
     ohnehin erst wieder bei der nächsten Anfrage. */
  const rolle = wirksameRolle(felder, gelesen.bestand) || m.rolle;

  /* § 11 (BE19): Nach Vertragsende / Abschluss kein Betriebsbeitritt; im Exportfenster nur berechtigte Lese-/Exportrollen. */
  const zugW = await vertragszugriffLaden(store, {
    raum,
    mandantId: String(mandant.id),
    rolle,
    zweck: "lesen",
    quelle: "sitzung",
    heute: heuteBerlin(new Date(jetzt())),
    schalterAn: true,
  });
  if (!zugW.erlaubt) {
    return {
      ok: false,
      grund: zugW.code || "VERTRAG_UNLESBAR",
      vertragsSperre: {
        status: zugW.status,
        code: zugW.code,
        fehler: zugW.grund,
        ...(zugW.leseUndExportNur ? { leseUndExportNur: true } : {}),
        ...(zugW.exportEnde ? { exportEnde: zugW.exportEnde } : {}),
      },
    };
  }

  /* SI-P4, Review-Auflage M1: Ein Konto kennt (noch) keinen zweiten Faktor. Unter Pflicht
     (CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1) öffnet dieser Weg deshalb keinen Betrieb mit den Rechten von Leitung,
     Planung oder Kunde — maßgeblich sind die Rolle der Mitgliedschaft UND die wirksame Rolle der Person. Abgewiesen
     wird, statt eine Sitzung ohne zweiten Faktor anzulegen; der Weg in diese Rolle ist der Zugangscode mit Faktor.
     Ohne Pflicht bleibt es wie bisher. Die Account-Anmeldung selbst ist nur eine Identität ohne Rolle und ohne
     Bestand (anmeldung.mjs) — die Rechte entstehen erst hier, also wird hier geprüft. */
  /* OPT-1-F: Seit es einen zweiten Faktor am Konto gibt (kontofaktor.mjs), öffnet dieser Weg unter Pflicht auch
     Leitung, Planung und Kunde — aber nur, wenn BEIDES stimmt:
       - die Account-Sitzung ist mit bestandenem Faktor entstanden (`zweifaktor: true` im Datensatz der Sitzung,
         frisch gelesen über ihre Kennung, nie aus der Anfrage und nie aus dem Parameter `kontoSitzung`), und
       - der Faktor des Kontos ist jetzt aktiv (ein Lesefehler ist kein Ja).
     Sonst bleibt es bei der Absage oben. Die Arbeitssitzung trägt dann `zweifaktor: true`; damit hält sie auch die
     Prüfung jeder Anfrage (rollenSitzungOhneFaktor) — auf demselben Feld wie eine Sitzung aus Zugangscode + Faktor. */
  const kontoMitFaktor = await kontoSitzungFuerArbeit(String(asId), { accountId, epoche },
    { ablage: kontoAblage, jetzt }).catch(() => null);
  /* OPT-1-F, Befund 3 (Zusatzprüfung): Der Faktor des Kontos wird immer gelesen. Ist er aktiv oder nicht lesbar,
     öffnet eine Sitzung OHNE bestandenen Faktor keinen Betrieb — in keiner Rolle, mit oder ohne Pflicht. Sonst würde
     eine ältere, schwächer geschützte Sitzung (vor der Aktivierung entstanden, Abmelden gescheitert) wieder gelten. */
  /** @type {boolean|null} */
  let faktorAktiv = null;
  try { faktorAktiv = await kontoFaktorAktiv(store, accountId); } catch { faktorAktiv = null; }
  const mitFaktor = faktorAktiv === true && !!(kontoMitFaktor && kontoMitFaktor.ok && kontoMitFaktor.zweifaktor === true);
  if (faktorAktiv !== false && !mitFaktor) return absage("zweifaktor-pflicht");
  /* W30-F8 (BE-2 A1, Tiefenschutz wie accountanmeldung.mjs / arbeitssitzung.mjs): Zeigt die Ablage keinen aktiven
     Faktor, prüft betriebWaehlen das Konto-Widerrufbuch direkt — eine Sitzung ohne Faktor öffnet keinen Betrieb,
     wenn der Faktor laut Buch Pflicht ist (fail-closed; nicht prüfbar wirft → 503 wie kontoZugangImBuch). */
  if (!mitFaktor && await kontoFaktorPflichtImBuch(store, accountId)) return absage("zweifaktor-pflicht");
  /* OPT-4: Die Pflicht gilt auch je Konto (`faktorPflicht`, gesetzt mit dem Ersteinrichtungscode) — unabhängig vom
     Schalter, wie `pflichtErzwungen` für einen Zugang aus der Ersteinrichtung. Maßgeblich sind wieder beide Rollen. */
  const kontoPflicht = konto.faktorPflicht === true;
  if ((rollenPflicht() || kontoPflicht) && (zweifaktorRolle(m.rolle) || zweifaktorRolle(rolle)) && !mitFaktor)
    return absage("zweifaktor-pflicht");
  if (mitFaktor) felder.zweifaktor = true;

  /* Kontositzung mit Betriebskennung (WP-18-Nachtrag). Eine Sitzung aus einem Zugangscode trägt seit Oktober 2026 die
     Kennung ihres Betriebs (mandantId); Einladungen verlangen sie (einladungen.mjs, leitungPruefen). Die Arbeitssitzung
     aus einem Konto bekommt sie hier — für genau den gewählten, oben geprüften Betrieb und nur, wenn:
       - die Mitgliedschaft existiert und aktiv ist (oben: Status, Generation, Person, Betriebsindex = Kennung),
       - die Rolle der Mitgliedschaft UND die wirksame Rolle der Person eine Funktionsrolle sind (leitung, planer,
         subplaner, kunde — dieselbe Menge wie beim zweiten Faktor, betreiber-zweifaktor.mjs). Beide, nicht eine von
         beiden: Die Kennung soll aus keiner der zwei Angaben allein entstehen,
       - es keine Demo-, keine Sicherungs- und keine Betreibersitzung ist (Demoräume schließt raumErlaubt oben aus; die
         Felder tragen weder `demo` noch `nurSicherung`; „betreiber" ist keine Funktionsrolle).
     Die Kennung ist keine Rolle und kein Recht: Gespeichert bleibt die Rolle der Mitgliedschaft, und jede Anfrage
     entscheidet weiter über `wirksameRolle` gegen den Bestand. Bei jeder Anfrage prüft arbeitssitzungPruefen, dass sie
     noch die Kennung der Mitgliedschaft ist. Nach außen geht sie nicht (Antwort unten unverändert). */
  if (kennungZulaessig(felder, m, rolle, mandant)) felder.mandantId = String(mandant.id);

  /* Die Arbeit überlebt ihre Anmeldung nicht: Die Dauer endet spätestens mit
     der Account-Sitzung. Ein einzelner Zeitstempel `nun` verhindert, dass
     Dauerberechnung, Sitzung und Marker um eine Millisekunde auseinanderlaufen. */
  const nun = jetzt();
  const dauer = Math.min(dauerFuer(rolle), asBis - nun);
  if (!(dauer > 0)) return absage("konto-sitzung");

  let angelegt;
  try {
    angelegt = await sitzungAnlegen(felder, dauer, { jetzt: () => nun });
  } catch {
    /* Ohne Sitzung kein Zugang. Kein halbes Ergebnis. */
    return absage("speichern");
  }

  /* Der Marker sagt dem Logout, was er mit wegräumen kann. Er ist Hygiene, keine
     Autorität: Scheitert er, gilt die Sitzung trotzdem nur, solange ihre
     Anmeldung gilt, und der Aufräumlauf findet sie später. */
  const arbeitsId = sitzungsSchluessel(angelegt.token).slice(2);
  await markerAnlegen(String(asId), arbeitsId,
    { seit: nun, bis: angelegt.gueltigBis }, { ablage: kontoAblage });

  /* Nachkontrolle: Zwischen der Prüfung der Anmeldung und dem Anlegen kann ein
     Logout gelaufen sein. Dann bekäme der Aufrufer ein Merkmal, das beim
     Ausgeben schon tot ist — und eine Datei bliebe liegen. Also noch einmal
     nachsehen; im Zweifel weg damit. */
  const noch = await kontoSitzungFuerArbeit(String(asId), { accountId, epoche },
    { ablage: kontoAblage, jetzt });
  if (!noch.ok) {
    await sitzungBeenden(angelegt.token);
    await markerLoeschen(String(asId), arbeitsId, { ablage: kontoAblage });
    return absage("konto-sitzung");
  }

  return { ok: true, token: angelegt.token, gueltigBis: angelegt.gueltigBis,
    raum, name: mandant.name ? String(mandant.name) : raum,
    rolle, person: m.person, betrieb: stelle };
}
