/* ==========================================================================
   PLANER-KERN — EIGENER PLANER, ERSTE SCHEIBE (WP-I7 Teil 3, Block K)

   Plan 7.4 (docs/intelligence/PLAN-WARNEN-VORGABEN-PLANVORSCHLAG.md): ganzer
   Zeitraum in drei Schritten, ohne Oberfläche, Schalter AUS.

   1. Feste Punkte: Alles, was schon im Plan steht (Abweichungen, Folge,
      Abwesenheiten), bleibt stehen. Der Planer setzt nur zusätzliche
      Einteilungen für Personen ohne Dienst an diesem Tag; er ändert oder
      entfernt nie einen Eintrag des Bestands. Anheften (WP-I7 Teil 6,
      anheften.mjs): an einem angehefteten Tag setzt er für die Person nichts
      (auch „frei“ bleibt frei); eine unlesbare Karte heißt: nichts rechnen
      (Status „ungueltig“). Angeheftetes steht im Bestand (abweichungen) und
      zählt damit überall als gesetzt, auch in den Aggregaten der Vorgaben.
   2. Aufbauen, Blöcke vor Einzeltagen: erst Nachtblöcke (zusammenhängende
      Tage mit Lücke im selben Nachtdienst), dann Wochenendblöcke (Samstag +
      Sonntag mit Lücke im selben Dienst), dann die übrigen Tage. Ein Block wird
      mit DERSELBEN Person fortgesetzt, solange sie dort einsetzbar ist. Die
      Einsetzbarkeit ist dieselbe Prüfung wie im Planungsassistenten
      (ersatzVorschlaege → hindernisBefunde, Automatik: Muss ungeprüft = nicht
      einteilen). Ohne Blöcke ist der Aufbau Schritt für Schritt `planeMonat`
      (Prüfung: Gleichwertigkeit).
   3. Verbessern: feste Zahl von Zügen, Reihenfolge aus einem festen Startwert
      (eigener Zufallsgenerator, keine Uhr, kein Math.random). Ein Zug
      „verschiebt“ eine eigene Einteilung einer Person auf eine offene Stelle
      und besetzt die frei gewordene Stelle neu (Umbesetzen). Behalten wird ein
      Zug nur, wenn die Besetzung an beiden Tagen strikt besser wird (Rang 2);
      Rang 1 und 3 bleiben durch dieselbe Einsetzbarkeitsprüfung gewahrt.

   Rangfolge (Plan 7.4): Gesetz > Besetzung > Tarif/BV/Muss > Soll >
   Verteilung > Wunsch > Stabilität. `rangVergleich` vergleicht streng in dieser
   Reihenfolge. Wunsch ist NICHT bewertet (null, „nicht bewertet“ — nie
   „erfüllt“). Verteilung (WP-I7 Teil 7, engine/verteilung.mjs): erste Stufe
   Nachtdienste je Person im Kalendermonat aus der Vorgabe `verteilungsregel`;
   nur vollständig Bewertbares zählt, sonst null. Schritt 4 „Ausgleichen“ gibt
   eigene Nachteinteilungen von der höchsten an eine niedrige Person, nur mit
   derselben Einsatzprüfung und nur, wenn der Rang insgesamt besser wird.

   Bestandspersonen (Review #572 A1, Posten): Eine Einteilung kann die
   Postenbesetzung und damit den Dienst ANDERER Personen am selben Tag ändern
   (verdrängen oder hineinziehen). Nach jedem Setzen, Zurücknehmen und Zug wird
   der Tag frisch gegen den Bestand gerechnet (verdraengt); ändert sich der
   Dienst einer Person ohne eigene Einteilung, wird die Einteilung zurück-
   genommen (Aufbau: höchstens 3 Kandidaten je Stelle, dann offen mit Grund
   „verdraengung“), der Zug verworfen bzw. die Nachprüfung nicht bestanden.

   Nachprüfung (fail-closed): Am Ende wird jede eigene Einteilung auf dem
   fertigen Plan nachgeprüft (ohne sie, dann hindernisBefunde). Fällt der
   verbesserte Plan durch, gilt der aufgebaute; fällt auch der durch, setzt der
   Planer nichts (Status „nachpruefung“). Die Nachprüfung hat ein eigenes,
   gleich großes Budget der Vorgaben (frisch gerechnet, unabhängig vom Aufbau).

   Vorwärts (Betreiberentscheidung 26.11., wie planeMonat): Eine Einteilung darf
   an späteren Tagen derselben Person keinen neuen Befund ab Achtung auslösen
   (folgeVorwaerts, einsatz.mjs; betrifft „Dienste in Folge“), und keinen
   neuen Planbefund zu Nachtdiensten in Folge oder § 11 ArbZG (planbefundeNeu,
   Betreiberentscheidung 26.11. Variante A; Grund der offenen Stelle ist die
   Regel). Geprüft im Aufbau je Kandidat (scheitert er, der nächste; zählt
   nicht als Versuch), bei der Blockfortsetzung, im Verbessern und in der
   Nachprüfung. Die Planbefunde haben ein eigenes Budget in Personentagen
   (`planbefundAufwand`, Review #588 B-3), die Nachprüfung ist darin je
   eigener Einteilung mit der Obergrenze eines Aufrufs reserviert (Soll-Modus:
   je Einteilung und je Person getrennt, siehe „Zwischenergebnisse“).

   Zwischenergebnisse (inkrementelle Rechnung): Ein Stand unterscheidet sich
   vom vorigen an genau einem Tag, und der Dienst einer Person an einem Tag
   hängt nur von den Einteilungen desselben Tags ab. Der Planer behält deshalb
   über die Stände hinweg (a) die Besetzung unveränderter Tage, (b) „arbeitet
   die Person an dem Tag“ für die Planbefunde, (c) die Ersatzruhe-Befunde des
   Stands davor je Person und Monatsansicht, solange sich ihre Arbeitstage
   nicht ändern — nach dem Setzen einer geprüften Einteilung sind das die eben
   gerechneten Werte mit der Einteilung —, und (d) in der Nachprüfung die
   Werte des fertigen Plans je Person. Was vorliegt, wird nicht neu gerechnet
   und nicht angemeldet; kein Ergebnis einer Prüfung ändert sich. Messung:
   werkzeug/messung-planqualitaet.mjs (Lage „gross“).

   Aufwand (Lehren #561/#566/#572): EIN Budget je Aufruf, gezählt in
   Personenprüfungen (Besetzung eines Tags = Personen, Ersatzsuche = Personen,
   eine Einsatzprüfung = 1). Jede Arbeit wird VOR ihr angemeldet; reicht es
   nicht, bleibt die Stelle offen (Grund „aufwand“), kein halber Block. Die
   Nachprüfung des jeweils aktuellen Stands ist immer reserviert. Eingaben
   (Monat, Startwert, Budget, Züge, Höchstzahl) werden geprüft; ungültige
   Werte (NaN, Infinity, Bruchzahl, zu groß, kein Kalendermonat) rechnen
   nichts (Status „ungueltig“). Das Budget der Vorgaben (WP-I5/I7) ist eines je
   Aufruf, wie in planeMonat.

   Schalter PLANER_AN (AN seit 30.11.2026): Ohne ihn und ohne ausdrückliche Freigabe je
   Aufruf (`freigabe: true`, nur Prüfungen) rechnet nichts. KI-Pause (auch ein
   unlesbarer Pausenstand) hält den Planer an (Status „pausiert“). Der
   bestehende Planungsassistent (planeMonat) und die Oberfläche sind
   unverändert.

   Soll-orientierte Höchstzahl (`sollOrientiert: true`, der Weg „Planvorschlag“ des Servers): Die feste Höchstzahl zusätzlicher Dienste
   je Person (Vorgabe 3) ließ einen Monat ohne Schichtfolge fast leer und füllte Teilzeit wie Vollzeit. Mit der Option gilt je Person:
   bis zum vertraglichen Monatssoll (sollStunden − schon geplante und gutgeschriebene Stunden, höchstens anteilig nach den Tagen ohne
   Abwesenheit), darüber hinaus höchstens `maxProPerson` Dienste. Die Reihung der Ersatzsuche folgt dabei dem Stundenkonto MIT den
   schon gesetzten Diensten (sonst träfe es immer dieselben). Jede Einteilung besteht unverändert dieselbe Einsatzprüfung; die Option
   ändert nur, WIE VIELE Dienste eine Person bekommen darf, nie, WELCHE zulässig sind. Scheitert eine Stelle nur an der Höchstzahl,
   heißt der Grund „hoechstzahl“. Ohne die Option rechnet der Planer wie bisher.

   Mehrarbeit je Betrieb (Betreiberentscheidung, Planer Nr. 1; ../planer-mehrarbeit.mjs): Im Soll-Modus ist die Zahl der Dienste über dem
   Monatssoll die Einstellung des Betriebs (`kiSteuerung.planerMehrarbeit`, nur die Leitung; ohne Einstellung 3 wie bisher). Vorrang haben
   die Optionen des Aufrufs (`mehrarbeit`, sonst ein ausdrückliches `maxProPerson`; nur Prüfungen und Messung). Dazu die Ausgleichsgrenze des
   Stundenkontos (`einstellungen.ausgleichGrenze`): Mehrarbeit bekommt eine Person nur, soweit ihr Konto am Monatsende (Prognose mit dem
   Plan, bis zum Soll aufgefüllt) darunter bleibt; ist das Konto nicht verfügbar, begrenzt es nichts. Dienste bis zum Monatssoll begrenzt
   das Konto nie. Die Kontogrenze wirkt, sobald der Betrieb die Mehrarbeit eingestellt hat (oder der Aufruf `mehrarbeit` nennt); ohne
   Einstellung bleibt es beim bisherigen Verhalten (3 Dienste, ohne Blick auf das Konto) — die Voreinstellung ändert keinen Vorschlag.
   Harte Grenze (`einstellungen.kontoGrenzeHart`, ../kontogrenzen.mjs; Betreiberentscheidung 15.12.2026): ist sie hinterlegt, sperrt SIE die
   Mehrarbeit — immer, auch ohne Einstellung der Mehrarbeit, gerechnet mit der längsten angebotenen Dienstdauer; die Ausgleichsgrenze ist dann
   Warnschwelle und kürzt nichts (`kontoArt: "hart"`, `kontoWarnschwelle`, `kontoUeberWarnung` im Ergebnis). Ohne sie bleibt alles wie zuvor.
   `mehrarbeit` im Ergebnis nennt die verwendete Zahl, ihre Quelle, die Kontogrenze (null, wenn sie nicht wirkt) und die Zahl der Personen
   im Schichtdienst, deren Mehrarbeit das Konto kürzt (nur Summen). Das Monatssoll selbst rechnet ../monatssoll.mjs (nach Arbeitszeit- und
   Schichtmodell).

   Gezieltes Umbesetzen (nur mit `sollOrientiert`, nach dem Aufbau, vor dem Umbesetzen mit Zufall): Der Aufbau wählt je Stelle nach der Reihung
   der Ersatzsuche; Personen, die fast überall einsetzbar sind (Springerpool, Teilzeit), erreichen so ihre Höchstzahl an Stellen, die auch
   andere hätten übernehmen können, und fehlen dann dort, wo nur sie zulässig sind. Der Schritt sucht für jede offene Stelle, an der eine
   zulässige Person nur an ihrer Höchstzahl scheitert, eine ihrer eigenen Einteilungen, die eine Person mit freier Höchstzahl übernehmen
   darf (umbesetzenGezielt). Übernommen wird das Ergebnis nur bei bestandener Nachprüfung und besserem Rang. Messung Januar 2027
   (werkzeug/messung-planqualitaet.mjs): Die Wirkung ist klein (Sicherheit ohne Schichtfolge 6 → 4 fehlende Besetzungen, Pflege mit Schichtfolge
   100 → 98, Klinik 140 → 137), weil in diesen Betrieben die Kapazität die Grenze ist, nicht die Reihenfolge — siehe „Kapazität“.

   Kapazität (nur mit `sollOrientiert`): `kapazitaet` im Ergebnis nennt die fehlenden Besetzungen im Bestand (`fehltVorher`) und die Zahl der
   Dienste, die alle Personen im Schichtdienst zusammen bis zum Monatssoll (`bisSoll`) und mit der Mehrarbeit (`hoechstens`) noch leisten
   dürfen. Ist `fehltVorher` größer als `hoechstens`, bleibt mindestens die Differenz offen, gleich wie geplant wird; der Erfüllungsbericht
   sagt das (Notiz). Nur Summen über den Betrieb, keine Werte je Person. Befund der Messung: Pflege ohne Schichtfolge 766 fehlende
   Besetzungen gegen höchstens 668 Dienste (alle Personen an der Höchstzahl, 98 offen), Klinik 963 gegen 834 (129 offen). Mit
   Schichtfolge kommen die Personen der Folge an ihren freien Tagen kaum in Frage (Ruhezeit § 5 ArbZG zwischen Spät-, Nacht- und
   Frühdienst); einsetzbar bleiben Springer und Teilzeit, deren Höchstzahl dann erreicht ist.

   Ursache offener Stellen ohne Grund: lueckenUrsache zählt für den Planer nur Personen im Schichtdienst (`nurSchichtdienst`) — sonst hieße
   eine Stelle „ohne Regelhindernis besetzbar“, nur weil Leitung oder Planung an dem Tag frei sind, die keine Automatik einteilt.

   Fachkraftquote je Dienstart (`fachkraftQuote`, nur mit wirkendem Modul und gekennzeichneter Fachkraft-Qualifikation; befunde.mjs
   fachkraftQuoteDienste, dieselbe Rechnung wie fachkraftLage): Eine Besetzung unter der Quote gilt nicht als erfüllt — die Stelle ist offen
   (`quoteFehlt: true`), zählt in der Lücke des Rangs „Besetzung“ und wird im Aufbau und Verbessern weiter gefüllt. Auswahl: solange die Fachkräfte
   hinter der Quote der vorgesehenen Besetzung zurückbleiben, stehen Fachkräfte vor den anderen Personen (Reihenfolge der Ersatzsuche sonst
   unverändert); fehlt bei voller Kopfzahl nur noch die Quote, kommt nur eine Fachkraft in Frage (wie bei einer fehlenden Qualifikation).
   Nie eine Lockerung: Wer eingeteilt wird, besteht dieselbe Einsatzprüfung (ArbZG, Ruhezeit, Höchstzahl, Vorgaben). Bleibt die Quote
   unerreichbar, nennt die offene Stelle den Grund „fachkraftquote“ (oder „hoechstzahl“, „aufwand“, „vorgabe“, wenn diese die Ursache sind).
   Ohne wirkende Quote ist jede dieser Prüfungen ein Nichts: Ergebnis und Rechenaufwand wie vorher.

   Tageswünsche der Beschäftigten (`m.wuensche`: „möchte arbeiten“ / „lieber nicht“ je Person und Tag; Aufbereitung und Fairness in wunsch.mjs):
   ein weiches Ziel der Rangstufe „Wunsch“ — unter Gesetz, Besetzung (mit Qualifikation und Fachkraftquote), Muss, Soll und Verteilung; Abwesenheit
   geht vor (an einem Abwesenheitstag ist ein Wunsch nicht bewertbar). Wirkung nur als AUSWAHL unter zulässigen Personen, nie als Lockerung:
   (a) Aufbau: Reihenfolge der Kandidaten einer Stelle — „möchte“ zuerst, „lieber nicht“ zuletzt, je nach Gewicht (wiederholt nicht erfüllte
   Wünsche der Vormonate wiegen mehr); die Fachkraftquote ordnet danach und geht vor; Monatssoll, Takt und Höchstzahl (Soll-Modus) gelten
   unverändert. Ein Block wird an einem „lieber nicht“-Tag nicht fortgesetzt, solange eine andere Person für den Tag zulässig ist; die einzige
   zulässige Person wird eingeteilt. Keine Stelle bleibt wegen eines Wunsches offen. (b) Rang: der Wert der nicht erfüllten Tageswünsche zählt im Rang „wunsch“ mit (Summe mit den Wunschvorgaben).
   (c) Übergeben und Tauschen: eine eigene Einteilung an einem „lieber nicht“-Tag gilt als unzufrieden; eine eigene Einteilung kann an eine
   Person desselben Tags gehen, die arbeiten möchte — mit denselben Prüfungen wie jeder Zug und nur bei strikt besserem Rang. Ergebnis
   `tageswunsch`: nur Summen (erfüllt, nicht erfüllt, nicht bewertbar je Wunschart), keine Person. Ohne Tageswunsch im Monat rechnet der Planer
   genau wie vorher (kein Aufwand, kein Feld). Der Planer bleibt deterministisch (keine Uhr, kein Zufall in der Reihung).

   Bedarf je Einheit (Wohnbereich, Station; planer-einheit.mjs, dort die Regeln im Einzelnen): Sobald Einheiten einen Bedarf tragen
   (`einheiten[].bedarf`), füllt der Planer den Bedarf JE EINHEIT — mit derselben Zurechnung wie die Bereichsansicht (bereich.mjs: Tageszuordnung,
   Rotation, Zugehörigkeit). Betriebsweit „fehlt 0“ hieß vorher nichts: ein Überhang in Wohnbereich 1 und eine Lücke in Wohnbereich 2 hoben sich auf.
   (a) Personen der Einheit zuerst: Wer zu einer Einheit mit Bedarf für die Dienstart gehört, wird nur dort eingeteilt und nur, solange dort
   Personen fehlen (oder eine Fachkraft zur Quote der Einheit); nie in einer anderen Einheit, nie über den Bedarf der eigenen. (b) Springerpool nur,
   wo die Einheit sonst unterbesetzt bleibt: im Soll-Modus im letzten Durchgang jeder Stufe, nach den Personen der Einheiten (also vor deren
   Mehrarbeit, nie vor deren Monatssoll), und nur bis zur Netto-Lücke — fehlende Besetzungen der Einheiten abzüglich der Springer ohne
   Tageszuordnung im selben Dienst. Der Vorschlag nennt für jeden Springerdienst die Einheit, deren Lücke er füllt (Ergebnis `tageszuordnungen`:
   Person, Tag, Einheit; planer-einheit.mjs Regel 3a); die Übernahme schreibt sie als Tageszuordnung mit. `abweichungen` und das Konto `einheiten` des Ergebnisses
   zeigen den Stand der Einteilungen allein (ohne diese Zuordnungen).
   (c) Fachkraftquote je Einheit: Plätze, die die Quote der Einheit braucht, bleiben Fachkräften vorbehalten; erst im letzten Durchgang darf sie
   auch eine andere Person besetzen (lieber besetzt als leer). (d) Alles Übrige wie bisher und unverändert streng: Einsatzprüfung (ArbZG, Ruhezeit,
   Folgen), Qualifikation, Monatssoll, Takt, Höchstzahl, Kontogrenzen, Tageswünsche (Reihenfolge innerhalb der Gruppen), Reihung der Ersatzsuche.
   Geforderte Qualifikationen (`mindestQual`) hängen weiter am betriebsweiten Dienst. Züge nach dem Aufbau (Umbesetzen, Ausgleichen, Übergeben,
   Tauschen) gelten nur, wenn die Person für die Einheit in Frage kommt und die Lücke der Tage — betriebsweit UND je Einheit — nicht wächst.
   Rang: `einheit` (Netto-Lücke) und `einheitQuote` nach Besetzung und Quote. Ergebnis `einheiten`: Konto je Einheit vorher und mit dem Vorschlag
   (fehlende und überzählige Besetzungen, verfehlte Quoten, Springerdienste ohne Tageszuordnung, Netto-Lücke) — nur Einheiten und Zahlen. `offen`
   bleibt die betriebsweite Liste (der Erfüllungsbericht gleicht sie ab); bleibt eine Stelle offen, weil nur Personen anderer Einheiten zulässig
   wären, heißt der Grund „einheit“. Dienstarten ohne Bedarf je Einheit und Personen einer Einheit ohne Bedarf für die Dienstart folgen der
   betriebsweiten Regel. Ohne Einheitenbedarf rechnet der Planer genau wie vorher (kein Aufwand, kein Feld). Messung: werkzeug/messung-pflegebetrieb.mjs.

   Rein: keine Uhr, keine Ablage, kein Protokoll. Ergebnis ohne Namen und ohne
   Begründungstexte zu Personen; nur die Kennungen, die der Plan braucht.
   ========================================================================== */
import { dim_, pad, addDays, dow, maxFolgeLage, maxNachtFolgeLage } from "../regelwerk.mjs";
import { nachtAnteil, nachtschwelle } from "../fachpruefung.mjs";
import { kiPauseAktiv, kiSteuerungLesen, kiSteuerungUnlesbar, kiPlanerEntscheidung, KI_PLANER_SCHALTER, PLANER_GEWICHTE_STANDARD, planerGewichteNormalisieren } from "../ki-steuerung.mjs";
import { planungsreife, vorschlagErlaubt } from "./planungsreife.mjs";
import { anheftungenLesen, anheftungSperrt } from "./anheften.mjs";
import { lueckenUrsache, budgetNeu } from "./luckenursache.mjs";
import { neuesVorgabenBudget, vorgabenPlanFortschreiben } from "../vorgabenwirkung.mjs";
import { VORGABEN_WIRKUNG_GRENZE } from "../vorgaben.mjs";
import { modulAktivSatz } from "../branchenbefunde.mjs";
import { besetzung, personTag, kontoPrognose, sollStunden, istStunden, abwesenheitAm, qualGueltig, daByIdFuer, besMapFuer, besSchluessel, KEIN_AB_CACHE, istLaufCacheSetzen, istLaufCacheLesen, ptagLaufCacheSetzen, ptagLaufCacheLesen } from "./plan.mjs";
import { sonntagsArbeit, fachkraftQuoteDienste, fachkraftQuoteLuecke, istFachkraftQuote } from "./befunde.mjs";
import { dauer, tagNr, tagAus } from "../schutzpruefung.mjs";
import { ersatzVorschlaege, hindernisBefunde, nachtJahr, stufeRang, verdraengt, folgeVorwaerts, branchenVorabSetzen, planbefundeNeu, planbefundAufwandHoechst, planbefundAufwandMonat, PLANBEFUND_GRENZE, hindertVorschlag } from "./einsatz.mjs";
import { verteilungAufwand, verteilungVorbereiten, verteilungBewerten, nachtZaehlen, nachtAm } from "./verteilung.mjs";
import { wunschAufwand, wunschVorbereiten, wunschBewerten, wunschPerson, tageswunschAufwand, tageswunschVorbereiten, tageswunschBewerten, tageswunschPerson, tageswunschAn, tageswunschReihung } from "./wunsch.mjs";
import { aktiveVorgaben } from "../vorgaben.mjs";
import { vorgabePlanwirkung, VORGABEN_PLANARTEN, ueberlangGueltig } from "../vorgabenwirkung.mjs";
import { mehrarbeitWirksam, MEHRARBEIT } from "../planer-mehrarbeit.mjs";
import { vertragsstundenMonat } from "../monatssoll.mjs";
import { kontoGrenzen, diensteBisHart } from "../kontogrenzen.mjs";
import { einheitenRechner, EINHEIT_PASST, springerZuordnen } from "./planer-einheit.mjs";
import { einheitenPartitionPruefen, planeVorschlagPartitioniert } from "./planer-partition.mjs";
import { heute, istIsoTagGueltig } from "./zeit.mjs";

/** Schalter des eigenen Planers: AN seit dem Betreiberauftrag 29./30.11.2026 (erster IONOS-Testrelease, synthetische Testbetriebe), eine
    bewusste Codeänderung dieser Konstante. Er öffnet nur die globale Sperre; je Betrieb gelten weiter Rolle (plan.edit.all), Pause,
    Hauptschalter, Frage nach der Mitbestimmungsvertretung, Planerschalter, Modus und Planungsreife (kiPlanerEntscheidung, planerModusWirksam). */
export const PLANER_AN = true;

/** Obergrenzen: Aufwand (Personenprüfungen je Aufruf), Züge des Verbesserns, Blocklänge, Höchstzahl zusätzlicher Dienste je Person;
    Aufwand der Planbefunde (Personentage je Aufruf, planbefundeNeu; eigene Einheit, eigenes Budget). */
export const PLANER_GRENZE = Object.freeze({ aufwand: 1000000, zuege: 2000, blockTage: 7, maxProPerson: 31, planbefundAufwand: PLANBEFUND_GRENZE });
/** Höchstzahl eigener Einteilungen je Lauf: so viele Einträge nimmt eine Übernahme an (UEBERNAHME_GRENZE.eintraege, planer-uebernahme.mjs;
    Gleichheit geprüft). Ein größerer Vorschlag ließe sich gar nicht übernehmen („auswahl-zu-gross“) — der Lauf hört deshalb dort auf, die
    übrigen Stellen bleiben offen mit Grund „aufwand“; nach der Übernahme setzt der nächste Vorschlag auf dem übernommenen Stand auf. */
export const PLANER_EINTEILUNGEN_HOECHST = 2000;
/** Tauschen (WP-I7 Rest): höchstens so viele rechnerische Vorabbewertungen möglicher Übergaben und Tausche je Aufruf (deterministisch, ohne Uhr);
    dazu kostet jede Vorabbewertung Aufwand (TAUSCH_KOSTEN) und jeder Versuch den Aufwand der anderen Züge. Grenzen vorläufig, nach Messung (B-4). */
export const TAUSCH_GRENZE = Object.freeze({ bewertungen: 20000, rechnungen: 200000 });
/** Kosten einer Vorabbewertung: Sockel plus 2 je Wunschvorgabe (zwei Personen; höchstens so viele Baukasten-Aufrufe). */
const TAUSCH_KOSTEN = 10;
/** Soll-Modus, Takt im Aufbau: so viele Dienste darf eine Person ihrem Anteil am Monat voraus sein (Blöcke bleiben möglich). */
const TAKT_SPIELRAUM = 2;
/** Soll-Modus: Durchgänge je Stufe mit wachsendem Anteil des Bedarfs (1/n, 2/n, … ganz). */
const SOLL_RUNDEN = 6;
/** Soll-Modus, gezieltes Umbesetzen (Kopf): höchstens so viele Versuche je Aufruf (Terminierung; dazu das Aufwandsbudget). */
export const KETTEN_VERSUCHE = 1500;
/** Vorgaben je Aufruf. */
export const PLANER_STANDARD = Object.freeze({ aufwand: 1000000, zuege: 100, startwert: 1, maxProPerson: 3, planbefundAufwand: PLANBEFUND_GRENZE });

/** Rangfolge (Plan 7.4), streng in dieser Reihenfolge; kleiner ist besser. */
export const RANGFOLGE = Object.freeze(["gesetz", "besetzung", "muss", "soll", "verteilung", "wunsch", "stabilitaet"]);
/** Stufen, die der Planer ohne passende Vorgabe nie bewertet (null): nie „erfüllt“. Verteilung (WP-I7 Teil 7) ist nur bewertet, wenn ihre Vorgaben
    vollständig bewertbar sind (engine/verteilung.mjs); sonst steht sie zusätzlich in `nichtBewertet` des Ergebnisses. Wunsch (WP-I7 Rest,
    engine/wunsch.mjs) ist bewertet, wenn ein Wunschtag bewertbar ist; „wunsch“ steht in `nichtBewertet`, solange Wunschvorgaben fehlen,
    nicht bewertet sind oder Wunschtage nicht bewertbar bleiben (Abwesenheit, Geltung offen). */
export const NICHT_BEWERTET = Object.freeze(["wunsch"]);
/** `nichtBewertet` eines Ergebnisses: Verteilung, wenn ihr Rang null ist, und Wunsch, solange nicht alles Gewünschte bewertet ist. */
const nichtBewertetAus = (rang, wunsch, tageswunsch = null) => [...(!rang || rang.verteilung === null ? ["verteilung"] : []),
  ...(!rang || rang.wunsch === null || (!wunsch && !tageswunsch) || (wunsch && !wunsch.vollstaendig) || (tageswunsch && !tageswunsch.vollstaendig) ? NICHT_BEWERTET : [])];

const WEICHE_STUFEN = Object.freeze([
  { stufe: "soll", schluessel: "sollTreue", basisRang: 0 },
  { stufe: "verteilung", schluessel: "fairness", basisRang: 1 },
  { stufe: "wunsch", schluessel: "wunsch", basisRang: 2 },
  { stufe: "stabilitaet", schluessel: "stabilitaet", basisRang: 3 },
]);
const HARTE_STUFEN = Object.freeze(["gesetz", "besetzung", "muss"]);

/**
 * Vergleicht zwei Rangvektoren streng in der Rangfolge: < 0, wenn a besser ist. Eine nicht bewertete Stufe (null) entscheidet nichts —
 * sie macht keinen Plan besser.
 * Harte Stufen (`gesetz`, `besetzung`, `quote`, `einheit`, `einheitQuote`, `muss`) sind durch `gewichte` NIEMALS aufweichbar;
 * konfigurierbare Gewichte ordnen ausschließlich die weichen Stufen (`soll`, `verteilung`, `wunsch`, `stabilitaet`).
 */
export function rangVergleich(a, b, gewichte = null) {
  const vergleichZahl = (x, y) => {
    if (x === null || y === null || x === undefined || y === undefined) return 0;
    const fx = typeof x === "number" && Number.isFinite(x);
    const fy = typeof y === "number" && Number.isFinite(y);
    if (!fx && !fy) return 0;
    if (!fx) return 1; // fail-closed: nicht-endlicher Wert ist schlechter
    if (!fy) return -1;
    return x - y;
  };
  for (const k of HARTE_STUFEN) {
    const d = vergleichZahl(a[k], b[k]);
    if (d !== 0) return d;
    /* Fachkraftquote (nur mit wirkender Quote im Rangvektor): nach der Besetzung, vor Muss — bei gleicher Besetzung zählt die geringere Zahl verfehlter Quoten. */
    if (k === "besetzung" && typeof a.quote === "number" && typeof b.quote === "number") {
      const dq = vergleichZahl(a.quote, b.quote);
      if (dq !== 0) return dq;
    }
    /* Bedarf je Einheit (nur im Einheitenmodus im Rangvektor, Kopf „Bedarf je Einheit“): danach die Netto-Lücke der Einheiten, dann ihre Quote. */
    if (k === "besetzung") for (const f of ["einheit", "einheitQuote"]) {
      if (typeof a[f] === "number" && typeof b[f] === "number") {
        const de = vergleichZahl(a[f], b[f]);
        if (de !== 0) return de;
      }
    }
  }
  const reihenfolge = gewichte
    ? [...WEICHE_STUFEN].sort((x, y) => (gewichte[y.schluessel] - gewichte[x.schluessel]) || (x.basisRang - y.basisRang)).map((s) => s.stufe)
    : RANGFOLGE.slice(HARTE_STUFEN.length);
  for (const k of reihenfolge) {
    const d = vergleichZahl(a[k], b[k]);
    if (d !== 0) return d;
  }
  return 0;
}

/** Zufallsgenerator mit festem Startwert (mulberry32): gleicher Startwert, gleiche Folge. */
export function zufallAus(startwert) {
  let s = startwert >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const ganz = (x, min, max) => typeof x === "number" && Number.isInteger(x) && x >= min && x <= max;

/** Prüft die Eingaben; null, wenn gültig, sonst der Grund. */
function eingabeFehler(m, ym, opt) {
  if (!m || typeof m !== "object" || Array.isArray(m) || !Array.isArray(m.personen) || !Array.isArray(m.dienstarten)) return "Betriebsstand unvollständig";
  if (m.personen.some((p) => !p || typeof p !== "object" || Array.isArray(p) || p.id === undefined || p.id === null)) return "Betriebsstand unvollständig";
  if (m.dienstarten.some((d) => !d || typeof d !== "object" || Array.isArray(d) || d.id === undefined || d.id === null)) return "Betriebsstand unvollständig";
  if (m.abweichungen !== undefined && (!m.abweichungen || typeof m.abweichungen !== "object" || Array.isArray(m.abweichungen))) return "Betriebsstand unvollständig";
  if (typeof ym !== "string" || !/^\d{4}-\d{2}$/.test(ym)) return "Monat nicht im Format JJJJ-MM";
  const mo = Number(ym.slice(5, 7)), j = Number(ym.slice(0, 4));
  if (mo < 1 || mo > 12 || j < 2000 || j > 2100) return "kein gültiger Kalendermonat";
  if (opt.aufwand !== undefined && !ganz(opt.aufwand, 0, PLANER_GRENZE.aufwand)) return "Aufwand ungültig";
  if (opt.zuege !== undefined && !ganz(opt.zuege, 0, PLANER_GRENZE.zuege)) return "Zahl der Züge ungültig";
  if (opt.startwert !== undefined && !ganz(opt.startwert, 0, 4294967295)) return "Startwert ungültig";
  if (opt.maxProPerson !== undefined && !ganz(opt.maxProPerson, 1, PLANER_GRENZE.maxProPerson)) return "Höchstzahl je Person ungültig";
  if (opt.maxEinteilungen !== undefined && !ganz(opt.maxEinteilungen, 0, PLANER_EINTEILUNGEN_HOECHST)) return "Höchstzahl der Einteilungen ungültig";
  if (opt._maxEinteilungen !== undefined && !ganz(opt._maxEinteilungen, 0, PLANER_EINTEILUNGEN_HOECHST)) return "Höchstzahl der Einteilungen ungültig";
  if (opt.vorgabenAufwand !== undefined && !ganz(opt.vorgabenAufwand, 0, VORGABEN_WIRKUNG_GRENZE.aufwand)) return "Budget der Vorgaben ungültig";
  if (opt.planbefundAufwand !== undefined && !ganz(opt.planbefundAufwand, 0, PLANER_GRENZE.planbefundAufwand)) return "Aufwand der Planbefunde ungültig";
  if (opt.tauschRechnungen !== undefined && !ganz(opt.tauschRechnungen, 0, TAUSCH_GRENZE.rechnungen)) return "Rechengrenze des Tauschens ungültig";
  if (opt.sollOrientiert !== undefined && typeof opt.sollOrientiert !== "boolean") return "Angabe zur Höchstzahl ungültig";
  if (opt.teilplan !== undefined && typeof opt.teilplan !== "boolean") return "Angabe zum Teilplan ungültig";
  if (opt.alternativen !== undefined && typeof opt.alternativen !== "boolean") return "Angabe zu Alternativen ungültig";
  if (opt.einheitenPartition !== undefined && typeof opt.einheitenPartition !== "boolean") return "Angabe zur Einheiten-Partitionierung ungültig";
  if (opt.gewichte !== undefined && (!opt.gewichte || typeof opt.gewichte !== "object" || Array.isArray(opt.gewichte))) return "Optimierungsgewichte ungültig";
  if (opt.mehrarbeit !== undefined && !ganz(opt.mehrarbeit, 0, MEHRARBEIT.hoechst)) return "Mehrarbeit ungültig";
  return null;
}

const leer = (m, ym, status, grund, startwert) => ({ status, grund, ym, startwert, gesetzt: [], offen: [], abweichungen: m && m.abweichungen ? m.abweichungen : {},
  rang: null, nichtBewertet: nichtBewertetAus(null), verteilung: null, aufwand: null, verbessert: 0 });

/** Vorwärtsprüfung (folgeVorwaerts) und Planbefunde (planbefundeNeu) einer Einteilung: null = besteht, "aufwand" = Budget leer, sonst der
    Grund („folgeVorwaerts“ oder die Regel des Planbefunds). Dieselben Prüfungen wie planeMonat, in derselben Reihenfolge.
    Vorab `leistenPlan(0)`: die Reserve der Nachprüfung im Budget der Planbefunde wird für JEDE neue Einteilung geprüft, auch wenn
    planbefundeNeu nichts anmeldet (z. B. Rufbereitschaft am Tag, Dienstwechsel ohne neuen Arbeitstag; Review #588): sonst läge der
    Verbrauch nach der Nachprüfung über der Grenze. Am Fachergebnis ändert das nichts (nur Budget leer ⇒ „aufwand“). */
const vorwaerts = (vorher, p, d, da, leisten, stand, leistenPlan = leisten, merk = undefined, branchenVorab = undefined, heuteTag = undefined) => {
  if (!leistenPlan(0)) return "aufwand";
  const bVorab = branchenVorab || (istIsoTagGueltig(heuteTag) ? neuesBranchenVorab() : null);
  const heuteAendern = !!bVorab && istIsoTagGueltig(heuteTag) && bVorab.heuteTag !== heuteTag;
  const hatHeute = heuteAendern && Object.prototype.hasOwnProperty.call(bVorab, "heuteTag");
  const prevHeute = heuteAendern ? bVorab.heuteTag : undefined;
  if (bVorab) {
    if (heuteAendern) bVorab.heuteTag = heuteTag;
    branchenVorabSetzen(vorher, bVorab);
  }
  let f;
  try {
    f = folgeVorwaerts(vorher, p, d, da, leisten, stand);
  } finally {
    if (bVorab) {
      if (heuteAendern) {
        if (hatHeute) bVorab.heuteTag = prevHeute;
        else delete bVorab.heuteTag;
      }
      branchenVorabSetzen(vorher, null);
    }
  }
  if (f !== null) return f === "aufwand" ? f : "folgeVorwaerts";
  const z = planbefundeNeu(vorher, p, d, da, leistenPlan, stand, merk);
  return z === null || z === "aufwand" ? z : z.regel;
};

/* verdraengt (Bestandspersonen eines Tags gegen den Bestand) liegt seit der Korrektur in planeMonat (WP-I5/I7, Review #577) in
   einsatz.mjs, damit planeMonat (Browser) und der Planer dieselbe Prüfung nutzen; hier unverändert weitergereicht. */
export { verdraengt };

function neuesBranchenVorab() {
  return {
    bdIndexByM: new WeakMap(),
    rotationByM: new WeakMap(),
    pflegeIdxByM: new WeakMap(),
    anlagenIdxByM: new WeakMap(),
    anlagenBedarfByMD: new WeakMap(),
    maschinenIdxByM: new WeakMap(),
    aktivByM: new WeakMap(),
  };
}

/**
 * Nachprüfung (fail-closed): Jede eigene Einteilung auf dem fertigen Stand — ohne sie (Bestand dieses Tags wieder hergestellt) muss die
 * Person dienstfrei und ohne Befund ab Achtung einsetzbar sein (Automatik: Muss ungeprüft = Achtung). Zählt die Befunde je Rangstufe.
 * `vorgabenBudget`: das Budget der Vorgaben für die Nachprüfung (unabhängig vom Aufbau).
 * @param {any} m Bestand (vor dem Planer) @param {any} stand fertiger Stand
 * @param {{ personId: any, datum: string, dienstId: any }[]} eigene @param {any} vorgabenBudget
 */
export function nachpruefen(m, stand, eigene, vorgabenBudget, o = {}) {
  const basis = (m && m.abweichungen) || {};
  const hat = Object.prototype.hasOwnProperty;
  const branchenVorab = o.branchenVorab || neuesBranchenVorab();
  const aktivNach = branchenVorab.aktivByM.get(stand) || modulAktivSatz(m);
  const heuteTag = istIsoTagGueltig(o.heuteTag) ? o.heuteTag : heute();
  const daById = daByIdFuer(m);
  const opt = { vorgabenBudget, vorgabenAutomatisch: true, branchenVorab, heuteTag, daById };
  /* Anheften: keine eigene Einteilung an einem angehefteten Tag (unlesbare Karte: keine besteht). */
  const anh = anheftungenLesen(m);
  let gesetz = 0, muss = 0, soll = 0, offenV = 0, durch = true, verdraengte = 0;
  /* `verdraengungGeprueft` (nur Verbessern): der Aufrufer prüft die Bestandspersonen selbst gegen den Stand VOR dem Entfernen — gegen einen
     Zwischenstand ohne die alte Einteilung füllte der Pool einen Posten auf und gälte danach als verdrängt.
     `standNurAusEigenen` (nur intern aus planeVorschlag): ohne Postendienst und ohne sichtEntwuerfe hängt personTag einer Person nie von
     anderen ab (identisch zu verdrKosten & einsatz.mjs:237). Standalone-Aufrufer ohne dieses Flag bleiben fail-closed. */
  const hatPosten = (Array.isArray(m && m.dienstarten) && m.dienstarten.some((x) => x && x.posten))
    || (!!stand && Array.isArray(stand.dienstarten) && stand.dienstarten.some((x) => x && x.posten));
  const hatSichtEntwuerfe = !!((m && m.sichtEntwuerfe) || (stand && stand.sichtEntwuerfe));
  if (!o.verdraengungGeprueft) {
    if (!stand) {
      verdraengte += new Set(eigene.map((e) => e.datum)).size;
    } else if (o.standNurAusEigenen !== true || hatPosten || hatSichtEntwuerfe) {
      /* Bestandspersonen an jedem Tag mit eigener Einteilung unverändert (gegen den Bestand, nicht gegen „ohne diese eine“: auch das
         Zusammenwirken mehrerer Einteilungen am selben Tag, mehrere Posten, Hineinziehen und Verdrängen). */
      const bestand = { ...m, abweichungen: { ...basis } };
      const schl = new Set(eigene.map((e) => `${e.personId}|${e.datum}`));
      for (const d of new Set(eigene.map((e) => e.datum))) verdraengte += verdraengt(bestand, stand, d, schl);
    }
  }
  if (verdraengte) durch = false;
  /* Zwischenergebnisse der Planbefunde je Person (planbefundeNeu, `merk`): Der Stand MIT der Einteilung ist für jede Einteilung derselbe
     fertige Plan — seine Arbeitstage, die Jahresbilanz der Sonntage und die Ersatzruhe je Monatsansicht werden je Person einmal gerechnet.
     Der Stand OHNE die Einteilung unterscheidet sich für die Person nur an diesem einen Tag (ein Tag hängt nur von den Einteilungen
     desselben Tags ab): alle anderen Tage kommen aus dem fertigen Plan. Am Ergebnis ändert das nichts. */
  const jePerson = new Map();
  const NACH_WIN_LEN = 512;
  const nachWinStart = eigene.length ? tagNr(eigene[0].datum) - 200 : 0;
  const merkFuer = (p, d, ohne) => {
    let x = jePerson.get(p.id);
    if (!x) {
      const arr = new Int8Array(NACH_WIN_LEN);
      arr.fill(-1);
      let extra = null;
      const overlay = { d: /** @type {string | null} */ (null), dNr: NaN, amTag: false };
      const arbeitNr = (n) => {
        const idx = n - nachWinStart;
        if (idx >= 0 && idx < NACH_WIN_LEN) {
          let v = arr[idx];
          if (v === -1) {
            const pt = personTag(stand, p, tagAus(n));
            const dx = pt.dienstId ? daById.get(pt.dienstId) : null;
            v = !pt.abwesenheit && !!dx && dx.form !== "ruf" ? 1 : 0;
            arr[idx] = v;
          }
          return v === 1;
        }
        return arbeit(tagAus(n));
      };
      const arbeit = (t) => {
        if (t.length === 10) {
          const n = tagNr(t);
          const idx = n - nachWinStart;
          if (Number.isInteger(n) && idx >= 0 && idx < NACH_WIN_LEN) {
            let v = arr[idx];
            if (v === -1) {
              const pt = personTag(stand, p, t);
              const dx = pt.dienstId ? daById.get(pt.dienstId) : null;
              v = !pt.abwesenheit && !!dx && dx.form !== "ruf" ? 1 : 0;
              arr[idx] = v;
            }
            return v === 1;
          }
        }
        if (!extra) extra = new Map();
        let v = extra.get(t);
        if (v === undefined) {
          const pt = personTag(stand, p, t);
          const dx = pt.dienstId ? daById.get(pt.dienstId) : null;
          v = !pt.abwesenheit && !!dx && dx.form !== "ruf";
          extra.set(t, v);
        }
        return v;
      };
      const arbeitVorher = (t) => (t === overlay.d ? overlay.amTag : arbeit(t));
      const arbeitVorherNr = (n) => (n === overlay.dNr ? overlay.amTag : arbeitNr(n));
      arbeitVorher.nr = undefined;
      const merk = { arbeitVorher, neu: { ersatz: new Map(), sonntag: new Map() } };
      x = { overlay, arbeitVorher, arbeitVorherNr, merk };
      jePerson.set(p.id, x);
    }
    const ptOhne = personTag(ohne, p, d);
    const dxOhne = ptOhne.dienstId ? daById.get(ptOhne.dienstId) : null;
    const amTag = !ptOhne.abwesenheit && !!dxOhne && dxOhne.form !== "ruf";
    const dNr = typeof d === "string" && d.length === 10 ? tagNr(d) : NaN;
    const hatNr = Number.isInteger(dNr) && tagAus(dNr) === d;
    x.overlay.d = d;
    x.overlay.dNr = hatNr ? dNr : NaN;
    x.overlay.amTag = amTag;
    x.arbeitVorher.nr = hatNr ? x.arbeitVorherNr : undefined;
    return x;
  };
  const ptagLaufNach = stand ? ptagLaufCacheLesen(stand) : null;
  const ohneAb = stand && stand.abweichungen ? { ...stand.abweichungen } : {};
  const pById = new Map(m.personen.map((x) => [x.id, x]));
  for (const e of eigene) {
    const p = pById.get(e.personId);
    const da = daById.get(e.dienstId);
    const k = `${e.personId}|${e.datum}`;
    /* Befund 8: wer nicht im Schichtdienst ist, wird nicht automatisch eingeteilt (wie ersatzVorschlaege). */
    if (!p || !da || !stand || !stand.abweichungen || stand.abweichungen[k] !== e.dienstId || anheftungSperrt(anh, e.personId, e.datum)
      || p.imSchichtdienst === false) { durch = false; continue; }
    /* Der Stand ohne diese eine Einteilung: ein neues Standobjekt (eigener Zwischenspeicher) über EINER gemeinsamen Abweichungstabelle, in der
       nur der Schlüssel dieser Einteilung zurückgesetzt wird und danach wieder auf den Stand zurückgeht. Eine Kopie der ganzen Tabelle je
       Einteilung kostete bei 200 Personen und einem Jahr Verlauf (rund 12 000 Schlüssel) 3 bis 9 ms, bei 1 400 Einteilungen mehrere Sekunden
       am Stück (Befund der Messung messung-uebernahme-profil.mjs). Alle Prüfungen lesen die Tabelle noch in dieser Runde, behalten sie nicht. */
    const ov = hat.call(basis, k) ? basis[k] : undefined;
    if (hat.call(basis, k)) ohneAb[k] = basis[k]; else delete ohneAb[k];
    let merkAkt = null;
    try {
      const ohne = { ...stand, abweichungen: ohneAb };
      branchenVorab.aktivByM.set(ohne, aktivNach);
      if (ptagLaufNach) ptagLaufCacheSetzen(ohne, { basis: ptagLaufNach.basis, abByPerson: ptagLaufNach.abByPerson, minD: ptagLaufNach.minD, maxD: ptagLaufNach.maxD, hasOverride: true, overridePid: e.personId, overrideDay: e.datum, overrideVal: ov });
      if (personTag(ohne, p, e.datum).dienstId) { durch = false; continue; }
      for (const b of hindernisBefunde(ohne, p, e.datum, da, opt)) {
        if (stufeRang(b.stufe) >= 2) durch = false;
        if (b.stufe === "recht") gesetz++;
        if (b.regel === "vorgabeMuss") muss++;
        if (b.regel === "vorgabeSoll") soll++;
        if (b.regel === "vorgabeOffen") offenV++;
      }
      /* Vorwärts und Planbefunde: kein neuer Befund ab Achtung an späteren Tagen der Person, kein neuer Planbefund (Nachtdienste in Folge,
         § 11 ArbZG) durch diese Einteilung (Aufwand reserviert der Aufrufer). */
      merkAkt = merkFuer(p, e.datum, ohne);
      if (vorwaerts(ohne, p, e.datum, da, () => true, stand, undefined, merkAkt.merk, branchenVorab, heuteTag) !== null) durch = false;
    } finally {
      if (merkAkt) {
        merkAkt.overlay.d = null;
        merkAkt.overlay.dNr = NaN;
        merkAkt.overlay.amTag = false;
        merkAkt.arbeitVorher.nr = undefined;
      }
      ohneAb[k] = e.dienstId;
    }
  }
  return { durch, gesetz, muss, soll, offenV, verdraengte };
}

/** Der Rest des Plans fehlt an diesem Tag: Summe der fehlenden Personen und der fehlenden Qualifikationen je Dienst. */
const tagesLuecke = (bes) => Object.values(bes).reduce((s, b) => s + Math.max(0, -b.diff) + (b.qualFehlt ? 1 : 0), 0);

/**
 * Eigener Planer für einen Monat (erste Scheibe). Rein; wirft nur bei Programmfehlern der Prüfwege.
 * @param {any} m Betriebsstand
 * @param {string} ym Monat JJJJ-MM
 * @param {{ freigabe?: boolean, sollOrientiert?: boolean, mehrarbeit?: number, aggregate?: boolean, bloecke?: boolean, tauschen?: boolean, tauschRechnungen?: number, zuege?: number, startwert?: number, aufwand?: number, maxProPerson?: number, maxEinteilungen?: number, _maxEinteilungen?: number, vorgabenAufwand?: number, planbefundAufwand?: number, gewichte?: any, heuteTag?: string, fortschritt?: (s: { phase: string, erledigt: number, gesamt: number }) => void, diagnose?: (s: any) => void }} [opt]
 *   `fortschritt` (B-4, nur Anzeige): erhält Phase und Aufwandsverbrauch (höchstens etwa hundert Meldungen je Lauf); wirkt nie auf das Ergebnis.
 *   `diagnose` (nur Prüfungen und Messung, Soll-Modus): erhält am Ende einmal `{ takt: { aufbau, ergebnis, abgelehnt }, gezielt: { ketten, tausche, versuche, uebernommen } }`; wirkt nie auf das Ergebnis.
 */
export function planeVorschlag(m, ym, opt = {}) {
  const o = opt && typeof opt === "object" ? opt : {};
  const fehler = eingabeFehler(m, ym, o);
  const startwert = o.startwert === undefined ? PLANER_STANDARD.startwert : o.startwert;
  if (fehler) return leer(m, ym, "ungueltig", fehler, startwert);
  if (!(PLANER_AN || o.freigabe === true)) return leer(m, ym, "aus", "Planer nicht freigeschaltet", startwert);
  /* KI-Pause hält die Automatik an; ein unlesbarer Pausenstand gilt als Pause (kiPauseAktiv). */
  let pause = true;
  try { pause = kiPauseAktiv(m.einstellungen); } catch { pause = true; }
  if (pause) return leer(m, ym, "pausiert", "Intelligence pausiert", startwert);
  /* Anheften: unlesbare Karte ⇒ nichts rechnen (nie stilles Weglassen). */
  /** @type {any} */
  const anh = anheftungenLesen(m);
  if (!anh.ok) return leer(m, ym, "ungueltig", anh.grund, startwert);

  const grenze = o.aufwand === undefined ? PLANER_STANDARD.aufwand : o.aufwand;
  const zuege = o.zuege === undefined ? PLANER_STANDARD.zuege : o.zuege;
  const maxProPerson = o.maxProPerson === undefined ? PLANER_STANDARD.maxProPerson : o.maxProPerson;
  const vorgabenAufwand = o.vorgabenAufwand === undefined ? VORGABEN_WIRKUNG_GRENZE.aufwand : o.vorgabenAufwand;
  const bloecke = o.bloecke !== false;
  /* Konfigurierbare weiche Optimierungsgewichte (P0-A, § 4.5): ohne explizite Einstellung null (exakt bisheriges Verhalten). */
  let gespeicherteGewichte = null;
  try { const st = kiSteuerungLesen(m.einstellungen); if (st && st.planerGewichte) gespeicherteGewichte = st.planerGewichte; } catch { gespeicherteGewichte = null; }
  const gewichteRoh = o.gewichte !== undefined ? o.gewichte : gespeicherteGewichte;
  const gewichteAktiv = gewichteRoh ? planerGewichteNormalisieren(gewichteRoh) : null;
  const [y, mo] = ym.split("-").map(Number);
  const nTage = dim_(y, mo - 1);
  const tage = []; for (let i = 1; i <= nTage; i++) tage.push(`${ym}-${pad(i)}`);
  const P = Math.max(1, m.personen.length);
  /* W196 (F31 a): Archivierte Dienstarten bietet der Planer nicht an — er füllt sie nicht und führt sie nicht als offene
     Stelle (sonst scheiterte der Vorschlag erst bei der Übernahme an der Schutzdurchsetzung, 409 DIENSTART_ARCHIVIERT).
     Nachschlagen (bestehende Einteilungen) bleibt über m.dienstarten. */
  const angeboten = m.dienstarten.filter((x) => !(x && x.archiviert === true));
  const heuteTag = istIsoTagGueltig(o.heuteTag) ? o.heuteTag : heute();
  /* P0-A (500–5.000 MA): Deterministische, personendisjunkte Einheiten-Teilplanung (planer-partition.mjs).
     Löst das feste 1M-Budget bei großen, entkoppelten Mehr-Einheiten-Betrieben ohne Abschwächung irgendeiner Regel. */
  const part = einheitenPartitionPruefen(m, ym, tage, o, angeboten, PLANER_STANDARD.aufwand);
  if (part) {
    const melderPart = typeof o.fortschritt === "function" ? o.fortschritt : null;
    const maxPart = o.maxEinteilungen !== undefined ? o.maxEinteilungen : null;
    const r = planeVorschlagPartitioniert(m, ym, o, part, angeboten, startwert, grenze, melderPart, (mTeil, optTeil) => planeVorschlag(mTeil, ym, { ...optTeil, heuteTag }), maxPart);
    /* P1: Offene Stellen und Besetzungs-/Quotenrang gegen die betriebsweite Besetzung auf dem vereinten Stand abgleichen
       (wie bewerten() im monolithischen Lauf), damit Einheiten-Überhang/Quali-Reserven keine Abweichung zu erfuellungsbericht erzeugen.
       Das Einheitenkonto (r.einheiten) bleibt davon unberührt. */
    if (r && r.status === "ok" && Array.isArray(r.offen) && r.abweichungen && typeof r.abweichungen === "object") {
      const qInfoP = fachkraftQuoteDienste(m);
      const quoteAnP = qInfoP.size > 0;
      const standP = { ...m, abweichungen: r.abweichungen };
      const altOffen = new Map(r.offen.map((x) => [`${x.datum}|${x.dienstId}`, x]));
      const offenGes = [];
      let lueckeP = 0, quoteLueckeP = 0;
      for (const d of tage) {
        const bes = besetzung(standP, d);
        lueckeP += tagesLuecke(bes);
        for (const da of angeboten) {
          const b = bes[da.id];
          if (!b) continue;
          const qf = quoteAnP && fachkraftQuoteLuecke(m, b, qInfoP.get(da.id)) > 0;
          if (qf) quoteLueckeP++;
          if (b.diff < 0 || b.qualFehlt || qf) {
            const alt = altOffen.get(`${d}|${da.id}`);
            /* Review P2: jede offene Stelle trägt Grund oder Ursache (nie erfunden): ohne Gegenstück der Teilplanung im Teilvorschlag
               „aufwand“ (wie der Kern bei erreichter Höchstzahl — die übrigen Einheiten folgen im nächsten Abschnitt), sonst
               „unvollstaendig“ (Ursache nicht geprüft). */
            const ohneAlt = !alt || (!alt.grund && !alt.ursache);
            offenGes.push({
              datum: d,
              dienstId: da.id,
              fehlt: Math.max(0, -b.diff),
              qualFehlt: !!b.qualFehlt,
              ...(qf ? { quoteFehlt: true } : {}),
              ...(alt && alt.grund ? { grund: alt.grund } : {}),
              ...(alt && !alt.grund && alt.ursache ? { ursache: alt.ursache, ...(Array.isArray(alt.regeln) ? { regeln: alt.regeln } : {}) } : {}),
              ...(ohneAlt ? (r.teilvorschlag === true ? { grund: "aufwand" } : { ursache: "unvollstaendig", regeln: [] }) : {}),
              ...(alt && alt.vorgabenUnvollstaendig ? { vorgabenUnvollstaendig: true } : {}),
            });
          }
        }
      }
      r.offen = offenGes;
      /* Review P2: Zahl der unvollständigen Ursachen nach dem Abgleich neu zählen (wie im monolithischen Lauf). */
      r.ursachenUnvollstaendig = offenGes.filter((x) => x.ursache === "unvollstaendig" || x.vorgabenUnvollstaendig).length;
      if (r.rang && typeof r.rang === "object") {
        r.rang = { ...r.rang, besetzung: lueckeP, ...(quoteAnP ? { quote: quoteLueckeP } : {}) };
        if (!quoteAnP) delete r.rang.quote;
      }
    }
    return r;
  }
  const teilHoechst = o._maxEinteilungen !== undefined ? o._maxEinteilungen : (o.maxEinteilungen !== undefined ? o.maxEinteilungen : PLANER_EINTEILUNGEN_HOECHST);
  /* Fachkraftquote (Kopf): Dienstarten mit wirkender Quote; leer ⇒ alle Hilfen unten ändern nichts. */
  const qInfo = fachkraftQuoteDienste(m);
  const quoteAn = qInfo.size > 0;
  /* Knappheitsbewusste Reihung für geforderte Qualifikationen (`mindestQual`): nur aktiv, wenn mindestens eine Dienstart eine
     Qualifikation fordert — ohne `mindestQual` byteweise unverändert. Sperrt niemanden und lockert keine Regel. */
  const verlangteQuals = new Set();
  for (const da of angeboten) if (da && da.mindestQual && typeof da.mindestQual === "object") {
    for (const [qid, n] of Object.entries(da.mindestQual)) if (Number(n) > 0) verlangteQuals.add(qid);
  }
  const qualAufsparenAn = verlangteQuals.size > 0;
  let qualFairAn = false;
  const qualAuswahl = (stand, b, liste, d) => {
    if (!qualFairAn || !sollModus || !qualAufsparenAn || liste.length < 2) return liste;
    const fehl = b.qualFehlt ? b.qual.filter((q) => !q.ok).map((q) => q.qid) : [];
    if (fehl.length) {
      const mit = [], ohne = [];
      for (const x of liste) (fehl.some((q) => qualGueltig(stand, x.person, q, d)) ? mit : ohne).push(x);
      /* Gleichverteilung innerhalb der qualifizierten Gruppe im Rückfall-Lauf: verhindert Sättigung der
         relKto-Begrenzung (±28) in ersatzVorschlaege, durch die sonst die lexikographisch erste
         Fachkraft erschöpft wird, während gleich qualifizierte Kolleginnen frei bleiben. */
      if (!tw && mit.length > 1) {
        const kto = (x) => (ctx.konten.has(x.person.id) && ctx.konten.get(x.person.id) !== null ? ctx.konten.get(x.person.id) : 0);
        mit.sort((a, b2) => (kto(a) - kto(b2)) || (b2.punkte - a.punkte) || (String(a.person.id) < String(b2.person.id) ? -1 : String(a.person.id) > String(b2.person.id) ? 1 : 0));
      }
      return mit.length ? (ohne.length ? [...mit, ...ohne] : mit) : liste;
    }
    const ohneKnapp = [], mitKnapp = [];
    for (const x of liste) {
      let knapp = false;
      for (const q of verlangteQuals) if (qualGueltig(stand, x.person, q, d)) { knapp = true; break; }
      (knapp ? mitKnapp : ohneKnapp).push(x);
    }
    return ohneKnapp.length && mitKnapp.length ? [...ohneKnapp, ...mitKnapp] : liste;
  };
  /** Fehlende Fachkräfte zur Quote an dieser Besetzung (0 ohne wirkende Quote). */
  const quoteFehlt = (b) => (quoteAn ? fachkraftQuoteLuecke(m, b, qInfo.get(b.da.id)) : 0);
  /** Offene Stelle: zu wenig Personen, fehlende Qualifikation oder Quote nicht erreicht. */
  const luckeB = (b) => b.diff < 0 || b.qualFehlt || quoteFehlt(b) > 0;
  /** Dienste eines Tags, deren Quote nicht erreicht ist. */
  const quoteAnzahl = (bes) => Object.values(bes).reduce((s, b) => s + (quoteFehlt(b) > 0 ? 1 : 0), 0);
  /** Lücke eines Tags für den Vergleich der Züge: erst tagesLuecke (Personen, Qualifikation), bei Gleichstand die Zahl der verfehlten Quoten
      (ganzzahlig, lexikographisch — ein Zug, den die Lücke bisher erlaubte, bleibt erlaubt; die Quote entscheidet nur zwischen Gleichen). */
  const lueckeTag = quoteAn ? (bes) => tagesLuecke(bes) * 4096 + quoteAnzahl(bes) : tagesLuecke;
  /* Bedarf je Einheit (Kopf „Bedarf je Einheit“, planer-einheit.mjs): ohne Einheitenbedarf ist `eAn` false und jede Hilfe unten ist die
     bisherige betriebsweite Rechnung (gleiches Ergebnis, gleicher Aufwand). */
  /** @type {any} */
  const ER = einheitenRechner(m, qInfo);
  const eAn = ER.an === true;
  /** Lücke eines Tags auf einem Stand für den Vergleich der Züge; im Einheitenmodus zählt die Netto-Lücke der Einheiten und ihre Quote mit. */
  const lueckeWert = eAn
    ? (stand, d) => { const bes = besetzung(stand, d), w = ER.tagWert(stand, d, angeboten); return (tagesLuecke(bes) + w.kopf) * 4096 + quoteAnzahl(bes) + w.quote; }
    : (stand, d) => lueckeTag(besetzung(stand, d));
  /** Offene Stelle auf einem Stand (`b`: betriebsweite Besetzung der Stelle): wie luckeB, im Einheitenmodus auch die Lücke einer Einheit. */
  const stelleOffen = eAn ? (stand, d, da, b) => luckeB(b) || ER.offen(stand, d, da.id, 1) : (stand, d, da, b) => luckeB(b);
  /** Einheitenmodus: Die Person kommt für den Dienst an dem Tag in Frage (eigene Einheit mit Lücke, Springer mit Netto-Lücke oder
      betriebsweite Regel); ohne Einheitenbedarf immer. Nur eine Auswahl, nie eine Lockerung. */
  const einheitFrei = eAn ? (stand, p, d, da) => ER.passt(stand, p, d, da.id, 1, true, false) !== EINHEIT_PASST.nein : () => true;
  /** Auswahl für eine offene Stelle (`b`: Besetzung der Stelle): Fachkräfte zuerst, solange sie hinter der Quote der vorgesehenen Besetzung
      zurückbleiben; fehlt bei voller Kopfzahl nur die Quote, nur Fachkräfte. Die Reihenfolge innerhalb der Gruppen bleibt. */
  const quoteAuswahl = (b, liste) => {
    const info = quoteAn ? qInfo.get(b.da.id) : undefined;
    if (!info) return liste;
    const fk = b.personen.filter((x) => istFachkraftQuote(m, x, info)).length;
    const ziel = Math.ceil(Math.max(Number.isFinite(b.soll) ? b.soll : 0, b.anzahl + 1) * info.quote);
    /* Verlangt die Dienstart ohnehin mindestens so viele Personen mit einer Fachkraft-Qualifikation, wie die Quote braucht (mindestQual), ist die
       Quote durch die Qualifikation gedeckt: dann keine zweite Bevorzugung (die Reihenfolge der Ersatzsuche und der Qualifikationsschritte bleibt). */
    const gedeckt = Math.max(0, ...info.quals.map((q) => {
      const v = b.da.mindestQual && b.da.mindestQual[q];
      return typeof v === "number" && Number.isInteger(v) && v > 0 ? v : 0;
    }));
    if (fk >= ziel || (ziel <= gedeckt && !(Math.ceil(b.anzahl * info.quote) > fk))) return liste;
    const mit = liste.filter((x) => istFachkraftQuote(m, x.person, info));
    if (b.diff >= 0 && !b.qualFehlt && Math.ceil(b.anzahl * info.quote) > fk) return mit;
    const dabei = new Set(mit);
    return mit.length && mit.length < liste.length ? [...mit, ...liste.filter((x) => !dabei.has(x))] : liste;
  };

  /* Aufwand: anmelden VOR der Arbeit. `reserve(n)`: die Nachprüfung eines Stands mit n eigenen Einteilungen (je Einteilung eine
     Einsatzprüfung mit der Besetzung des Tags) und die Besetzung aller Tage. */
  const A = { grenze, rest: grenze, ausgeschoepft: false };
  /* … dazu je Tag der Vergleich der Bestandspersonen (Stand und Bestand: 2 P). */
  /* … und je Einteilung die Vorwärtsprüfung (2 je späterem Tag, höchstens maxFolge Tage; fail-closed begrenzt über maxFolgeLage). */
  const mfLage = maxFolgeLage(m && m.einstellungen ? m.einstellungen.maxFolge : undefined);
  const W = mfLage.gueltig ? /** @type {number} */ (mfLage.wert) : 0;
  const reserve = (n) => n * (P + 1 + 2 * W) + 3 * nTage * P;
  /* Fortschritt (B-4, Berechnungsworker): nur lesend aus dem Aufwandszähler, gedrosselt; ein Fehler des Melders bleibt ohne Wirkung. */
  const melder = typeof o.fortschritt === "function" ? o.fortschritt : null;
  const FS = { phase: "aufbauen", naechste: 0, schritt: Math.max(1, Math.floor(grenze / 100)) };
  const melden = (/** @type {string} */ phase) => {
    if (!melder) return;
    const erledigt = grenze - A.rest;
    if (phase) FS.phase = phase; else if (erledigt < FS.naechste) return;
    FS.naechste = erledigt + FS.schritt;
    try { melder({ phase: FS.phase, erledigt, gesamt: grenze }); } catch { /* nur Anzeige */ }
  };
  const leisten = (k, n) => { if (A.rest - k < reserve(n)) { A.ausgeschoepft = true; return false; } A.rest -= k; if (melder) melden(""); return true; };
  /* Planbefunde (planbefundeNeu): eigenes Budget in Personentagen (Review #588 B-3: nicht mit Personenprüfungen vermischen); die
     Nachprüfung ist je eigener Einteilung mit der Obergrenze eines Aufrufs reserviert. Leer ⇒ nicht einteilen (Grund „aufwand“). */
  const pbGrenze = o.planbefundAufwand === undefined ? PLANER_STANDARD.planbefundAufwand : o.planbefundAufwand;
  const PB = { rest: pbGrenze, ausgeschoepft: false };
  /* Reserve der Nachprüfung (nachpruefen). Ohne die Option sollOrientiert wie bisher je Einteilung die Obergrenze eines Aufrufs. Soll-Modus:
     die Nachprüfung rechnet den fertigen Plan je Person nur einmal (Zwischenergebnisse) — reserviert wird je Einteilung der Teil ohne sie
     und je Person einmal der Teil des fertigen Plans, beides genau für diesen Monat (planbefundAufwandMonat). */
  const pbHoechst = planbefundAufwandHoechst(m, y);
  const pbTeile = o.sollOrientiert === true ? planbefundAufwandMonat(m, ym) : null;
  const pbReserve = (n) => (pbTeile ? n * pbTeile.jeEinteilung + Math.min(n, P) * pbTeile.jePerson : n * pbHoechst);
  const pbLeisten = (n) => (k) => { if (PB.rest - k < pbReserve(n)) { PB.ausgeschoepft = true; return false; } PB.rest -= k; return true; };
  if (A.rest < reserve(0)) return { ...leer(m, ym, "aufwand", "Aufwand reicht nicht für die Nachprüfung", startwert), aufwand: { grenze, verbraucht: 0, ausgeschoepft: true } };
  /* Verteilung (WP-I7 Teil 7): Vergleichsgruppen einmal je Aufruf, Aufwand vorab angemeldet (reicht er nicht: „nicht bewertet“). Ohne
     Verteilungsvorgabe: nichts (Aufwand und Ergebnis wie vorher). */
  const vAufwand = verteilungAufwand(m, tage);
  const vt = vAufwand ? verteilungVorbereiten(m, tage, leisten(vAufwand, 0)) : null;
  /* Wunsch (WP-I7 Rest): ebenso — Aufwand vorab; reicht er nicht, ist der Rang „nicht bewertet“. Ohne Wunschvorgabe: nichts. */
  const wAufwand = wunschAufwand(m, tage);
  const vw = wAufwand ? wunschVorbereiten(m, tage, leisten(wAufwand, 0)) : null;
  /* Tageswünsche der Beschäftigten (m.wuensche; Kopf „Tageswünsche“, wunsch.mjs): Aufwand vorab; reicht er nicht, wirken sie nicht und stehen
     als „nicht bewertet“ im Ergebnis. Ohne Tageswunsch im Monat: nichts (Aufwand und Ergebnis wie vorher). */
  const twAufwand = tageswunschAufwand(m, tage);
  const tw0 = twAufwand ? tageswunschVorbereiten(m, tage, leisten(twAufwand, 0)) : null;
  /** Wirkende Tageswünsche (null: keine oder nicht bewertet). */
  const tw = tw0 && !tw0.status ? tw0 : null;
  /** „Lieber nicht“ der Person an dem Tag? */
  const lieberNicht = (pid, d) => { const w = tageswunschAn(tw, pid, d); return !!w && w.art === "lieber_nicht"; };
  /** Reihenfolge der Kandidaten einer Stelle nach den Tageswünschen des Tags: „möchte“ zuerst, „lieber nicht“ zuletzt, je nach Gewicht
      (Fairness); bei Gleichstand bleibt die Reihenfolge der Ersatzsuche. Nur die Reihenfolge unter zulässigen Personen, nie die Zulässigkeit. */
  const wunschReihung = (d, liste) => tageswunschReihung(tw, d, liste);

  /* O(1)-Monats-Cache für istStunden (nur !hatPosten, ohne Erfassung/Sichtentwürfe, eindeutige IDs ohne „|“):
     Nur `ym` trägt eine Personen-Revision im Int32Array; alle anderen 11 Monate bleiben rev=0 für den gesamten Lauf.
     `abwBasis`: exaktes Set der `(pid|ym)`-Paare in `m.abweichungen` (nur auf privatem `mBasis`-Klon gebunden —
     das Aufrufer-Objekt `m` bleibt unberührt, damit spätere In-Place-Mutationen außerhalb sicher sind). */
  const hatPostenPlan = m.dienstarten.some((x) => x && x.posten);
  const ptagBasis = !hatPostenPlan && !m.sichtEntwuerfe ? new Map() : null;
  const branchenVorabPlan = neuesBranchenVorab();
  if (istIsoTagGueltig(heuteTag)) branchenVorabPlan.heuteTag = heuteTag;
  const aktivPlan = modulAktivSatz(m);
  const initAbByPerson = () => {
    const abMap = new Map();
    let minD = "\uffff";
    let maxD = "";
    const b0 = m.abweichungen;
    if (b0 && typeof b0 === "object") {
      const idByStr = new Map(m.personen.map((p) => [String(p.id), p.id]));
      for (const k of Object.keys(b0)) {
        const sep = k.lastIndexOf("|");
        if (sep <= 0) continue;
        const pidStr = k.slice(0, sep);
        const pid = idByStr.has(pidStr) ? idByStr.get(pidStr) : pidStr;
        const tag = k.slice(sep + 1);
        let pm = abMap.get(pid);
        if (!pm) { pm = new Map(); abMap.set(pid, pm); }
        pm.set(tag, b0[k]);
        if (tag < minD) minD = tag;
        if (tag > maxD) maxD = tag;
      }
    }
    return { abByPerson: abMap, minD, maxD };
  };
  const ptagStartInit = ptagBasis ? initAbByPerson() : null;
  const ptagStart = ptagBasis ? { basis: ptagBasis, abByPerson: ptagStartInit.abByPerson, minD: ptagStartInit.minD, maxD: ptagStartInit.maxD, hasOverride: false, overridePid: null, overrideDay: "", overrideVal: undefined } : null;
  const istCacheAktiv = !hatPostenPlan
    && !m.erfassung && !m.sichtEntwuerfe
    && !m.personen.some((x) => !x || String(x.id).includes("|"));
  const istPIdx = istCacheAktiv ? new Map(m.personen.map((x, i) => [x.id, i])) : null;
  const istCache = istCacheAktiv ? new Map() : null;
  let istBasisAbwKeys = null;
  if (istCacheAktiv) {
    const ab0 = m.abweichungen;
    if (ab0 && typeof ab0 === "object") {
      const ks = Object.keys(ab0);
      if (ks.length > 0 && ks.length <= 50000) {
        istBasisAbwKeys = new Set();
        for (let i = 0; i < ks.length; i += 1) {
          const k = ks[i];
          const sep = k.lastIndexOf("|");
          if (sep > 0 && k.length - sep >= 8) istBasisAbwKeys.add(`${k.slice(0, sep)}|${k.slice(sep + 1, sep + 8)}`);
        }
      } else if (ks.length === 0) {
        istBasisAbwKeys = new Set();
      }
    } else {
      istBasisAbwKeys = new Set();
    }
  }
  const abwLeerBasis = istBasisAbwKeys
    ? (pid, mon) => istBasisAbwKeys.size === 0 || !istBasisAbwKeys.has(`${pid}|${mon}`)
    : null;
  let istNextRev = 0;
  const istNeuAnbinden = (stand, revs) => {
    if (istCacheAktiv && revs) {
      const abwLeerImMonat = abwLeerBasis
        ? (pid, mon) => (mon === ym ? false : abwLeerBasis(pid, mon))
        : null;
      istLaufCacheSetzen(stand, { ymPlan: ym, pIdx: istPIdx, revs, cache: istCache, abwLeerImMonat });
    }
  };
  const mBasis = istCacheAktiv || ptagBasis ? { ...m } : m;
  if (ptagStart) ptagLaufCacheSetzen(mBasis, ptagStart);
  if (istCacheAktiv) {
    istLaufCacheSetzen(mBasis, { ymPlan: ym, pIdx: istPIdx, revs: new Int32Array(m.personen.length), cache: istCache, abwLeerImMonat: abwLeerBasis });
  }

  /* Ein Budget der Vorgaben für den ganzen Aufruf (wie planeMonat), Automatik. */
  const personenSortiert = [...m.personen].sort((a, b2) => (String(a.id) < String(b2.id) ? -1 : String(a.id) > String(b2.id) ? 1 : 0));
  const daByIdCtx = daByIdFuer(m);
  const qualByIdCtx = new Map();
  if (Array.isArray(m.qualifikationen)) {
    for (let i = 0; i < m.qualifikationen.length; i += 1) {
      const q = m.qualifikationen[i];
      if (q && !qualByIdCtx.has(q.id)) qualByIdCtx.set(q.id, q);
    }
  }
  const ctx = {
    konten: new Map(),
    einspruenge: {},
    nachtAnzahl: new Map(),
    vorgabenBudget: neuesVorgabenBudget(vorgabenAufwand, { aggregate: o.aggregate === true }),
    vorgabenAutomatisch: true,
    branchenVorab: branchenVorabPlan,
    heuteTag,
    personenSortiert,
    daById: daByIdCtx,
    qualById: qualByIdCtx,
    anh,
  };
  const jahr = y;
  for (const p of m.personen) { ctx.konten.set(p.id, kontoPrognose(mBasis, p, ym)); ctx.nachtAnzahl.set(p.id, nachtJahr(mBasis, p, jahr).anzahl); }
  for (const e of m.einspruenge || []) ctx.einspruenge[e.personId] = (ctx.einspruenge[e.personId] || 0) + 1;
  const werte = [...ctx.konten.values()].filter((k) => k !== null).sort((a, b) => a - b);
  ctx.median = werte.length ? werte[Math.floor(werte.length / 2)] : 0;
  ctx.mittelEinspruenge = m.personen.length ? (m.einspruenge || []).length / m.personen.length : 0;
  const nw = [...ctx.nachtAnzahl.values()].filter((k) => k !== null);
  ctx.nachtMittel = nw.length ? nw.reduce((a, b) => a + b, 0) / nw.length : 0;
  const pruefOpt = { vorgabenBudget: ctx.vorgabenBudget, vorgabenAutomatisch: true, branchenVorab: branchenVorabPlan, heuteTag, daById: daByIdCtx };

  /* Soll-orientierte Höchstzahl (Kopf). Je Person: `sollZahl` = so viele Dienste mittlerer Dauer, wie bis zum Monatssoll fehlen (höchstens
     anteilig nach den Tagen ohne Abwesenheit); `hoechstJe` = sollZahl + Mehrarbeit (maxProPerson, bei Teilzeit im Verhältnis des Solls,
     mindestens 1); `verfVor` = Tage ohne Abwesenheit bis zum Tag (für den Takt im Aufbau). Aufwand vorab (Soll und Ist lesen jeden Tag der
     Person); reicht er nicht oder ist Soll bzw. Ist nicht verfügbar: die feste Zahl, ohne Takt. */
  const sollModus = o.sollOrientiert === true;
  /* Mehrarbeit (Kopf): Option des Aufrufs, sonst ausdrückliches maxProPerson, sonst die Einstellung des Betriebs (Standard 3). */
  let mehr = maxProPerson, mehrQuelle = "aufruf";
  if (sollModus && o.mehrarbeit !== undefined) mehr = o.mehrarbeit;
  else if (sollModus && o.maxProPerson === undefined) {
    let gespeichert = null;
    try { const st = kiSteuerungLesen(m.einstellungen); gespeichert = st && st.planerMehrarbeit ? st.planerMehrarbeit.dienste : null; } catch { gespeichert = null; }
    const w = mehrarbeitWirksam(m, gespeichert);
    mehr = w.dienste; mehrQuelle = w.quelle;
  }
  const kontoWirkt = sollModus && (o.mehrarbeit !== undefined || mehrQuelle === "einstellung");
  /* Grenzen des Stundenkontos (../kontogrenzen.mjs, Betreiberentscheidung 15.12.2026): Eine hinterlegte HARTE Grenze sperrt Mehrarbeit immer
     (auch ohne Einstellung der Mehrarbeit), gerechnet mit der längsten angebotenen Dienstdauer — das Konto am Monatsende übersteigt sie durch
     den Vorschlag nie; die Warnschwelle ist dann nur Hinweis (`kontoUeberWarnung`). Ohne harte Grenze wie bisher: die Warnschwelle
     (Ausgleichsgrenze) hält die Mehrarbeit zurück, sobald der Betrieb die Mehrarbeit eingestellt hat. */
  const grenzenKonto = kontoGrenzen(m);
  const kontoHart = sollModus && grenzenKonto.hart !== null;
  const kontoGrenze = kontoHart ? grenzenKonto.hart : !kontoWirkt ? null : grenzenKonto.warn;
  let kontoGekuerzt = 0, kontoUeberWarnung = 0;
  const hoechstJe = new Map(), sollZahl = new Map(), verfVor = new Map(), kontoFaktor = new Map();
  const dauerVon = new Map(m.dienstarten.map((x) => { let h = 0; try { const d = Number(dauer(x)); h = Number.isFinite(d) && d > 0 ? d : 0; } catch { h = 0; } return [x.id, h]; }));
  if (sollModus && leisten(2 * nTage * P, 0)) {
    const dl = angeboten.filter((x) => !x.rufbereitschaft).map((x) => dauerVon.get(x.id)).filter((h) => h > 0);
    const mittel = dl.length ? dl.reduce((a, b) => a + b, 0) / dl.length : 0;
    const laengste = dl.reduce((a, b) => Math.max(a, b), 0);
    const werteP = [];
    for (const p of m.personen) {
      let soll = null, ist = null;
      try { soll = sollStunden(mBasis, p, ym); ist = /** @type {any} */ (istStunden(mBasis, p, ym)).gesamt; } catch { soll = null; }
      /* `konto`: Prognose zum Monatsende mit dem Plan (für die Ausgleichsgrenze), gelesen, bevor die Reihung die Konten umrechnet. */
      if (mittel > 0 && typeof soll === "number" && Number.isFinite(soll) && soll >= 0 && typeof ist === "number" && Number.isFinite(ist)) {
        /* `anteil`: Maß für die anteilige Mehrarbeit — das Soll, höchstens die Vertragsstunden des Monats. Ein Soll nach Schichtfolge liegt
           je nach Lage der Folge über den Vertragsstunden; der Anteil an der Mehrarbeit folgt dem Vertrag, nicht der Lage (ohne Modell
           ist beides gleich, also wie bisher). */
        let anteil = soll;
        try { const v = vertragsstundenMonat(m, p, ym); if (v > 0) anteil = Math.min(soll, v); } catch { anteil = soll; }
        werteP.push({ p, soll, ist, anteil, konto: ctx.konten.get(p.id) });
      }
    }
    const anteilMax = werteP.reduce((a, x) => Math.max(a, x.anteil), 0);
    const sollMax = werteP.reduce((a, x) => Math.max(a, x.soll), 0);
    /* Reihung im Soll-Modus: der Stand im Monat im VERHÄLTNIS zum eigenen Soll (auf das größte Soll umgerechnet), nicht das Stundenkonto
       in Stunden — sonst käme Teilzeit erst zum Zug, wenn Vollzeit ihr Soll fast erreicht hat (halbes Soll = halber Rückstand in Stunden),
       und ein Betrieb ohne Vorgeschichte reihte nur nach der Vertragsgröße. Das Konto aus den Monaten davor zählt weiter, begrenzt auf zwei
       Dienste Abstand zum Median. */
    const vorMonat = new Map();
    for (const { p, soll, ist } of werteP) { const k = ctx.konten.get(p.id); if (k !== null && k !== undefined) vorMonat.set(p.id, k - (ist - soll)); }
    const vw = [...vorMonat.values()].sort((a, b) => a - b), medVor = vw.length ? vw[Math.floor(vw.length / 2)] : 0;
    for (const { p, soll, ist } of werteP) {
      const fk = soll > 0 && sollMax > 0 ? sollMax / soll : 1;
      const vor = vorMonat.has(p.id) ? Math.max(-2 * mittel, Math.min(2 * mittel, vorMonat.get(p.id) - medVor)) : 0;
      kontoFaktor.set(p.id, fk);
      ctx.konten.set(p.id, (ist - soll) * fk + vor);
    }
    { const w = [...ctx.konten.values()].filter((x) => x !== null).sort((a, b) => a - b); ctx.median = w.length ? w[Math.floor(w.length / 2)] : 0; }
    /* PR #809 (abschnittsweise Planung): Nur Stunden, die über Abweichungen des Monats (etwa aus einem übernommenen früheren Abschnitt oder
       einem früheren Vorschlag) über Soll und Grundzyklus hinausgehen, zählen gegen die Monats-Mehrarbeit — reguläre Zyklusstunden über dem
       Soll (z. B. 31-Tage-Monat) kürzen `ueber` nie. Ohne Abweichungen im Monat wird `mOhneAbw` gar nicht erzeugt. */
    const abwBasis = m.abweichungen && typeof m.abweichungen === "object" ? m.abweichungen : {};
    const abwPersonen = new Set();
    for (const k of Object.keys(abwBasis)) {
      const sep = k.lastIndexOf("|");
      if (sep <= 0 || k.length - sep !== 11 || k.slice(sep + 1, sep + 8) !== ym) continue;
      const v = abwBasis[k];
      if (v && v !== "-") abwPersonen.add(k.slice(0, sep));
    }
    let mOhneAbw = null;
    const mOhneAbwFuer = () => {
      if (mOhneAbw) return mOhneAbw;
      const kopie = {};
      for (const k of Object.keys(abwBasis)) {
        const sep = k.lastIndexOf("|");
        if (sep > 0 && k.length - sep === 11 && k.slice(sep + 1, sep + 8) === ym) continue;
        kopie[k] = abwBasis[k];
      }
      mOhneAbw = { ...m, abweichungen: kopie };
      return mOhneAbw;
    };
    for (const { p, soll, ist, anteil, konto } of werteP) {
      const vor = new Array(nTage);
      let da = 0;
      tage.forEach((d, i) => { if (!abwesenheitAm(m, p.id, d)) da++; vor[i] = da; });
      const rest = Math.max(0, Math.min(soll - ist, soll * da / nTage));
      const bisSoll = Math.min(PLANER_GRENZE.maxProPerson, Math.floor(rest / mittel + 1e-9));
      let ueber = mehr <= 0 ? 0 : anteilMax > 0 ? Math.max(1, Math.round(mehr * anteil / anteilMax)) : mehr;
      if (ueber > 0 && ist > soll && abwPersonen.has(String(p.id))) {
        let istBasis = ist;
        try { istBasis = /** @type {any} */ (istStunden(mOhneAbwFuer(), p, ym)).gesamt; } catch { istBasis = ist; }
        const ueberAusAbw = ist - Math.max(soll, Number.isFinite(istBasis) ? istBasis : ist);
        if (ueberAusAbw > 0) ueber = Math.max(0, ueber - Math.ceil(ueberAusAbw / mittel - 1e-9));
      }
      /* Ausgleichsgrenze des Stundenkontos (Kopf): nur so viel Mehrarbeit, wie das Konto am Monatsende unter der Grenze lässt. */
      if (kontoGrenze !== null && ueber > 0 && typeof konto === "number" && Number.isFinite(konto)) {
        const frei = kontoHart ? Math.max(0, diensteBisHart(grenzenKonto, konto, laengste) - bisSoll)
          : Math.max(0, Math.floor((kontoGrenze - konto - bisSoll * mittel) / mittel + 1e-9));
        if (frei < ueber) { ueber = frei; if (p.imSchichtdienst !== false) kontoGekuerzt++; }
        /* Warnschwelle neben der harten Grenze: nur gezählt (Hinweis), nie gekürzt. */
        if (kontoHart && ueber > 0 && p.imSchichtdienst !== false && konto + (bisSoll + ueber) * mittel > grenzenKonto.warn) kontoUeberWarnung++;
      }
      sollZahl.set(p.id, bisSoll);
      hoechstJe.set(p.id, Math.min(PLANER_GRENZE.maxProPerson, bisSoll + ueber));
      verfVor.set(p.id, vor);
    }
  }
  const hoechst = (pid) => (hoechstJe.has(pid) ? hoechstJe.get(pid) : maxProPerson);
  /** Verwendete Mehrarbeit für das Ergebnis (nur Soll-Modus mit gerechnetem Soll; nur Summen, keine Werte je Person). */
  const mehrarbeitAus = sollModus && hoechstJe.size ? { dienste: mehr, quelle: mehrQuelle, kontoGrenze, kontoGekuerzt,
    /* Nur mit hinterlegter harter Grenze (sonst bleibt die Angabe wie bisher): Art der Grenze, Warnschwelle und Zahl der Hinweise. */
    ...(kontoHart ? { kontoArt: "hart", kontoWarnschwelle: grenzenKonto.warn, kontoUeberWarnung } : {}) } : null;
  /* Personalkapazität des Monats (Soll-Modus; Kopf „Kapazität“): fehlende Besetzungen im Bestand gegen die Zahl der Dienste, die Monatssoll
     und Mehrarbeit aller Personen im Schichtdienst zusammen zulassen. Nur Summen, keine Werte je Person. Aufwand vorab (Besetzung jedes
     Tags im Bestand); reicht er nicht, fehlt die Angabe. */
  let kapazitaet = null, vorPlan = null, einheitenVorher = null;
  if (sollModus && hoechstJe.size && leisten(nTage * P, 0)) {
    vorPlan = { ...m, abweichungen: { ...(m.abweichungen || {}) } };
    let fehltVorher = 0, bisSoll = 0, hoechstens = 0;
    for (const d of tage) { const bes = besetzung(vorPlan, d); for (const da of angeboten) fehltVorher += Math.max(0, -bes[da.id].diff); }
    for (const p of m.personen) { if (p.imSchichtdienst === false) continue; bisSoll += sollZahl.get(p.id) || 0; hoechstens += hoechst(p.id); }
    kapazitaet = { fehltVorher, bisSoll, hoechstens };
    if (eAn) einheitenVorher = ER.konto(vorPlan, tage, angeboten);
  }
  /* Takt nach dem Aufbau (Soll-Modus): Umbesetzen, Ausgleichen, Übergeben und Tauschen verschieben eigene Einteilungen zwischen Tagen und
     Personen. Ohne Blick auf den Takt häuften sie die Dienste einer Person wieder am Monatsanfang oder -ende. Maß: der größte Überhang der
     eigenen Einteilungen über den Anteil der Grenze (Höchstzahl mit Mehrarbeit, wie Stufe 2 des Aufbaus), der den Tagen ohne Abwesenheit
     bis zu diesem Tag entspricht, plus TAKT_SPIELRAUM; 0 = im Takt. Ein Zug gilt nur, wenn er den Überhang keiner Person vergrößert, die
     dabei einen Tag dazubekommt (die Stufe 3 des Aufbaus darf den Takt überschreiten; schlechter wird es danach nicht mehr). Nur eine
     Auswahl unter zulässigen Zügen, nie eine Lockerung; ohne die Option sollOrientiert wirkungslos. */
  const taktIdx = new Map(tage.map((d, i) => [d, i]));
  let taktAbgelehnt = 0;
  const taktUeberhang = (pid, tageDerPerson) => {
    if (!sollModus || !hoechstJe.has(pid)) return 0;
    const v = verfVor.get(pid), ges = v[nTage - 1], g = hoechstJe.get(pid);
    const e = new Array(nTage).fill(0);
    for (const d of tageDerPerson) if (taktIdx.has(d)) e[taktIdx.get(d)] = 1;
    let c = 0, ueber = 0;
    for (let j = 0; j < nTage; j++) { if (!e[j]) continue; c++; ueber = Math.max(ueber, c - (ges ? Math.ceil(g * v[j] / ges - 1e-9) + TAKT_SPIELRAUM : 0)); }
    return ueber;
  };
  /** Eigene Tage je Person aus den eigenen Einteilungen (für taktHaelt; je Stand einmal gebaut). */
  const eigeneTageJe = (eigene) => { const x = new Map(); for (const e of eigene.values()) { const l = x.get(e.personId); if (l) l.push(e.datum); else x.set(e.personId, [e.datum]); } return x; };
  /** Bekommt die Person den Tag `plus` (und gibt `minus` ab): wird ihr Überhang nicht größer? */
  const taktHaelt = (tageJe, pid, plus, minus) => {
    if (!sollModus || !hoechstJe.has(pid)) return true;
    const alt = tageJe.get(pid) || [];
    const neu = alt.filter((d) => d !== minus); neu.push(plus);
    if (taktUeberhang(pid, neu) <= taktUeberhang(pid, alt)) return true;
    taktAbgelehnt++;
    return false;
  };
  /** Reihung MIT den gesetzten Diensten (nur Soll-Modus; nur die Reihenfolge der Kandidaten, nie die Zulässigkeit). */
  const kontoMit = (pid, daId, vz) => {
    if (!sollModus) return;
    const k = ctx.konten.get(pid);
    if (k === null || k === undefined) return;
    ctx.konten.set(pid, k + vz * (dauerVon.get(daId) || 0) * (kontoFaktor.get(pid) || 1));
    const w = [...ctx.konten.values()].filter((x) => x !== null).sort((a, b) => a - b);
    ctx.median = w.length ? w[Math.floor(w.length / 2)] : 0;
  };

  const basis = m.abweichungen || {};
  const hat = Object.prototype.hasOwnProperty;
  /* Zwischenergebnisse je Tag über die Stände hinweg (inkrementelle Rechnung): Ein Stand unterscheidet sich vom vorigen nur an EINEM Tag,
     und der Dienst einer Person an einem Tag hängt nur von den Einteilungen desselben Tags ab (personTag: Schichtfolge, Abwesenheit, eigene
     Abweichung, Postenbesetzung des Tags). Deshalb gelten für alle anderen Tage weiter
     - die Besetzung des Tags (Zwischenspeicher des Plans, `cache(m).bes` via `besMapFuer`) und
     - „arbeitet die Person an dem Tag“ (Planbefunde: Sonntagsbilanz, Ersatzruhe; je Stand eine Karte Tag → Person → Wert, die Karten
       unveränderter Tage teilen sich die Stände).
     Ohne das läse jeder neue Stand jeden Tag jeder Person neu (der Zwischenspeicher des Plans hängt am Stand). Nur Rechenarbeit; kein
     Ergebnis ändert sich. */
  /** @type {WeakMap<any, Map<any, any>>} */
  const TAG_MERK = new WeakMap();
  const tagMerkVon = (stand) => { let t = TAG_MERK.get(stand); if (!t) { t = new Map(); TAG_MERK.set(stand, t); } return t; };
  /** „Arbeitet p am Tag t“ auf diesem Stand, mit den Zwischenergebnissen der Tage (für planbefundeNeu, `merk.arbeitVorher`). */
  const daByIdPlan = !hatPostenPlan ? daByIdCtx : null;
  const ARBEIT_WIN_LEN = 512;
  const arbeitWinStart = tage.length ? tagNr(tage[0]) - 200 : 0;
  const arbeitAuf = (stand, p) => {
    if (!hatPostenPlan) {
      const tm = tagMerkVon(stand);
      let entry = tm.get(p.id);
      if (!entry) {
        const arr = new Int8Array(ARBEIT_WIN_LEN);
        arr.fill(-1);
        entry = { arr, extra: null, stand: null, fn: null };
        tm.set(p.id, entry);
      }
      if (entry.fn && entry.stand === stand) return entry.fn;
      const arr = entry.arr;
      const fn = (t) => {
        if (t.length === 10) {
          const n = tagNr(t);
          const idx = n - arbeitWinStart;
          if (Number.isInteger(n) && idx >= 0 && idx < ARBEIT_WIN_LEN) {
            let v = arr[idx];
            if (v === -1) {
              const pt = personTag(stand, p, t);
              const da = pt.dienstId ? daByIdPlan.get(pt.dienstId) : null;
              v = !pt.abwesenheit && !!da && da.form !== "ruf" ? 1 : 0;
              arr[idx] = v;
            }
            return v === 1;
          }
        }
        if (!entry.extra) entry.extra = new Map();
        let v = entry.extra.get(t);
        if (v === undefined) {
          const pt = personTag(stand, p, t);
          const da = pt.dienstId ? daByIdPlan.get(pt.dienstId) : null;
          v = !pt.abwesenheit && !!da && da.form !== "ruf";
          entry.extra.set(t, v);
        }
        return v;
      };
      fn.nr = (n) => {
        const idx = n - arbeitWinStart;
        if (idx >= 0 && idx < ARBEIT_WIN_LEN) {
          let v = arr[idx];
          if (v === -1) {
            const pt = personTag(stand, p, tagAus(n));
            const da = pt.dienstId ? daByIdPlan.get(pt.dienstId) : null;
            v = !pt.abwesenheit && !!da && da.form !== "ruf" ? 1 : 0;
            arr[idx] = v;
          }
          return v === 1;
        }
        return fn(tagAus(n));
      };
      entry.stand = stand;
      entry.fn = fn;
      return fn;
    }
    const tm = tagMerkVon(stand);
    let roh = null;
    return (t) => {
      let s = tm.get(t);
      if (!s) { s = new Map(); tm.set(t, s); }
      let v = s.get(p.id);
      if (v === undefined) { if (!roh) roh = sonntagsArbeit(stand, p); v = roh(t); s.set(p.id, v); }
      return v;
    };
  };
  /* Ersatzruhe auf dem Stand DAVOR (planbefundeNeu, `merk.alt`): je Stand eine Karte Person → Monatsansicht → Tage mit Befund. Ein neuer
     Stand erbt den Eintrag einer Person nur, wenn sie am geänderten Tag auf beiden Ständen gleich arbeitet (frisch gelesen, auch für
     Personen, die über die Postenbesetzung des Tags betroffen sind) — sonst wird er verworfen und bei Bedarf neu gerechnet. So prüft ein
     Kandidat, dessen Plan sich seit der letzten Prüfung nicht geändert hat, nur noch den Stand MIT der Einteilung. */
  /** @type {WeakMap<any, Map<any, Map<string, Set<string>>>>} */
  const ALT_MERK = new WeakMap();
  const pVon = new Map(m.personen.map((x) => [x.id, x]));
  const altAuf = (stand, p) => {
    let a = ALT_MERK.get(stand);
    if (!a) { a = new Map(); ALT_MERK.set(stand, a); }
    let x = a.get(p.id);
    if (!x) { x = new Map(); a.set(p.id, x); }
    return x;
  };
  /* Die zuletzt geprüfte Einteilung: Wird genau sie auf genau diesem Stand gesetzt, sind ihre Ergebnisse MIT der Einteilung die Werte
     DAVOR des neuen Stands (dieselben Abweichungen) — die nächste Prüfung derselben Person rechnet sie nicht noch einmal. */
  let zuletzt = null;
  const merkAuf = (stand, p, d, da) => {
    zuletzt = { stand, pid: p.id, d, daId: da.id, neuAus: new Map() };
    return { arbeitVorher: arbeitAuf(stand, p), alt: altAuf(stand, p), neuAus: zuletzt.neuAus };
  };
  const tagMerkErben = (alt, neu, d, pid, inPlace = false) => {
    if (!hatPostenPlan) {
      const dNr = tagNr(d);
      const dIdx = Number.isInteger(dNr) ? dNr - arbeitWinStart : -1;
      const t = TAG_MERK.get(alt);
      if (t) {
        if (inPlace) {
          const oldEntry = t.get(pid);
          if (oldEntry) {
            if (dIdx >= 0 && dIdx < ARBEIT_WIN_LEN) oldEntry.arr[dIdx] = -1;
            else if (oldEntry.extra) oldEntry.extra.delete(d);
          }
          if (alt !== neu) TAG_MERK.set(neu, t);
        } else {
          const n = new Map(t);
          const oldEntry = n.get(pid);
          if (oldEntry) {
            const cp = { arr: oldEntry.arr.slice(), extra: oldEntry.extra ? new Map(oldEntry.extra) : null, stand: null, fn: null };
            if (dIdx >= 0 && dIdx < ARBEIT_WIN_LEN) cp.arr[dIdx] = -1;
            else if (cp.extra) cp.extra.delete(d);
            n.set(pid, cp);
          }
          TAG_MERK.set(neu, n);
        }
      }
      if (alt === neu) {
        besMapFuer(alt).delete(besSchluessel(d));
      } else {
        const von = besMapFuer(alt), nach = besMapFuer(neu);
        for (let i = 0; i < tage.length; i++) {
          const td = tage[i];
          if (td === d) continue;
          const tk = besSchluessel(td);
          const v = von.get(tk);
          if (v !== undefined) nach.set(tk, v);
        }
      }
      if (eAn) ER.erben(alt, neu, d);
      const a = ALT_MERK.get(alt);
      if (a && a.size) {
        if (inPlace) {
          a.delete(pid);
          if (alt !== neu && a.size) ALT_MERK.set(neu, a);
        } else {
          const n = new Map(a);
          n.delete(pid);
          if (n.size) ALT_MERK.set(neu, n);
        }
      }
      return;
    }
    const a = ALT_MERK.get(alt);
    /* Vor dem Erben der Tageskarten: der Wert am geänderten Tag auf dem alten Stand (liegt meist vor). */
    const vorher = [];
    if (a && a.size) {
      for (const id of a.keys()) {
        const px = pVon.get(id);
        vorher.push([id, px ? arbeitAuf(alt, px)(d) : null]);
      }
    }
    const t = TAG_MERK.get(alt);
    if (t) { const n = new Map(t); n.delete(d); TAG_MERK.set(neu, n); }
    const von = besMapFuer(alt), nach = besMapFuer(neu);
    for (let i = 0; i < tage.length; i++) { const td = tage[i]; if (td === d) continue; const tk = besSchluessel(td); const v = von.get(tk); if (v !== undefined) nach.set(tk, v); }
    if (eAn) ER.erben(alt, neu, d);
    if (vorher.length) {
      const n = new Map();
      for (const [id, v] of vorher) if (v !== null && arbeitAuf(neu, pVon.get(id))(d) === v) n.set(id, a.get(id));
      ALT_MERK.set(neu, n);
    }
  };
  /** Aufwand des Vergleichs der Bestandspersonen nach dem Setzen im Aufbau (verdraengt: 2 P). Soll-Modus: Ein Betrieb ohne Postendienst
      kennt keine Postenbesetzung — der Dienst einer Person hängt dann nie von anderen ab (personTag), eine Einteilung kann niemanden
      verdrängen oder hineinziehen; der Vergleich entfällt samt Aufwand. Die Nachprüfung vergleicht weiterhin jeden Tag (fail-closed). */
  const verdrKosten = sollModus && !m.dienstarten.some((x) => x && x.posten) ? 0 : 2 * P;
  /** Aufwand der Besetzung eines Tags. Soll-Modus: liegt sie für diesen Stand schon vor (geerbt oder gerechnet), ist es keine neue Arbeit
      — die vielen Durchgänge des Aufbaus lesen jeden Tag immer wieder. Sonst (und ohne die Option, wie bisher) P Personen. */
  const besKosten = (stand, d) => (sollModus && besMapFuer(stand).has(besSchluessel(d)) ? 0 : P);
  /** Stand mit geänderten Abweichungen; die Aggregate der Vorgaben wandern mit (nur dieser Tag wird nachgelesen). */
  const kannAufbauInPlace = !hatPostenPlan && !m.sichtEntwuerfe && !(Array.isArray(m.vorgaben) && m.vorgaben.length > 0);
  const setze = (stand, pid, d, wert, inPlace = false) => {
    const k = `${pid}|${d}`;
    const echtInPlace = inPlace && kannAufbauInPlace && !eAn;
    const ab = inPlace && kannAufbauInPlace ? stand.abweichungen : { ...stand.abweichungen };
    if (wert === undefined) { if (hat.call(basis, k)) ab[k] = basis[k]; else delete ab[k]; } else ab[k] = wert;
    const neu = echtInPlace ? stand : { ...stand, abweichungen: ab };
    if (!echtInPlace) branchenVorabPlan.aktivByM.set(neu, aktivPlan);
    if (ptagBasis) {
      const altPtag = ptagLaufCacheLesen(stand);
      if (altPtag) {
        let abNext;
        let minD = altPtag.minD !== undefined ? altPtag.minD : "\uffff";
        let maxD = altPtag.maxD !== undefined ? altPtag.maxD : "";
        if (inPlace && kannAufbauInPlace) {
          abNext = altPtag.abByPerson;
          let pAb = abNext.get(pid);
          if (!pAb) { pAb = new Map(); abNext.set(pid, pAb); altPtag.lastAbPid = KEIN_AB_CACHE; altPtag.lastAbMap = undefined; }
          if (wert === undefined) { if (hat.call(basis, k)) pAb.set(d, basis[k]); else pAb.delete(d); } else pAb.set(d, wert);
        } else {
          abNext = new Map(altPtag.abByPerson);
          const oldPm = abNext.get(pid);
          const pAb = oldPm ? new Map(oldPm) : new Map();
          if (wert === undefined) { if (hat.call(basis, k)) pAb.set(d, basis[k]); else pAb.delete(d); } else pAb.set(d, wert);
          abNext.set(pid, pAb);
        }
        if (wert !== undefined || hat.call(basis, k)) {
          if (d < minD) minD = d;
          if (d > maxD) maxD = d;
        }
        if (echtInPlace) {
          altPtag.minD = minD;
          altPtag.maxD = maxD;
        } else {
          ptagLaufCacheSetzen(neu, { basis: ptagBasis, abByPerson: abNext, minD, maxD, hasOverride: false, overridePid: null, overrideDay: "", overrideVal: undefined });
        }
      }
    }
    if (istCacheAktiv && d.slice(0, 7) === ym) {
      const altLauf = istLaufCacheLesen(stand);
      if (altLauf) {
        if (echtInPlace) {
          const idx = istPIdx.get(pid);
          if (idx !== undefined) altLauf.revs[idx] = ++istNextRev;
        } else {
          const revs = altLauf.revs.slice();
          const idx = istPIdx.get(pid);
          if (idx !== undefined) revs[idx] = ++istNextRev;
          istNeuAnbinden(neu, revs);
        }
      }
    }
    if (!echtInPlace) vorgabenPlanFortschreiben(ctx.vorgabenBudget, stand, neu, [{ personId: pid, tag: d }]);
    tagMerkErben(stand, neu, d, pid, inPlace && kannAufbauInPlace);
    if (zuletzt && zuletzt.stand === stand && zuletzt.pid === pid && zuletzt.d === d && zuletzt.daId === wert && zuletzt.neuAus.size && pVon.has(pid)) {
      const a = altAuf(neu, pVon.get(pid));
      for (const [f, tageMitBefund] of zuletzt.neuAus) a.set(f, tageMitBefund);
    }
    zuletzt = null;
    return neu;
  };
  const bestand = { ...m, abweichungen: { ...basis } };
  branchenVorabPlan.aktivByM.set(bestand, aktivPlan);
  if (ptagStart) ptagLaufCacheSetzen(bestand, ptagStart);
  if (istCacheAktiv) istNeuAnbinden(bestand, new Int32Array(m.personen.length));
  /** Höchstzahl der Kandidaten, die je Stelle wegen Verdrängung nacheinander versucht werden (verdrängt einer, meist alle: Postenbesetzung). */
  const VERSUCHE = 3;
  /* `lst`: Anmeldung der Vorwärtsprüfung im Aufrufbudget (reicht es nicht: nicht einsetzbar). */
  const einsetzbar = (stand, p, d, da, jeP, lst, lstP) => (jeP[p.id] || 0) < hoechst(p.id) && !anheftungSperrt(anh, p.id, d) && !personTag(stand, p, d).dienstId
    && einheitFrei(stand, p, d, da)
    && !hindernisBefunde(stand, p, d, da, pruefOpt).some(hindertVorschlag)
    && vorwaerts(stand, p, d, da, lst, undefined, lstP, merkAuf(stand, p, d, da), branchenVorabPlan, heuteTag) === null;

  /* ---------- 2. Aufbauen ---------- */
  const aufbauen = (mitBloecken = bloecke, einDurchgang = false) => {
    let stand = { ...m, abweichungen: { ...basis } };
    branchenVorabPlan.aktivByM.set(stand, aktivPlan);
    const abInit = ptagBasis ? initAbByPerson() : null;
    const aufbauPtag = ptagBasis ? { basis: ptagBasis, abByPerson: abInit.abByPerson, minD: abInit.minD, maxD: abInit.maxD, hasOverride: false, overridePid: null, overrideDay: "", overrideVal: undefined } : null;
    if (aufbauPtag) ptagLaufCacheSetzen(stand, aufbauPtag);
    if (istCacheAktiv) istNeuAnbinden(stand, new Int32Array(m.personen.length));
    const aufbauBes = besMapFuer(stand);
    const aufbauIst = istCacheAktiv ? istLaufCacheLesen(stand) : null;
    const aufbauTm = !hatPostenPlan ? tagMerkVon(stand) : null;
    const aufbauAm = !hatPostenPlan ? new Map() : null;
    if (aufbauAm) ALT_MERK.set(stand, aufbauAm);
    const aufbauInPlaceDirekt = kannAufbauInPlace;
    /* Die Besetzung des Bestands ist für die Kapazität schon gerechnet (und angemeldet): derselbe Plan, dieselben Werte. */
    if (vorPlan) { const von = besMapFuer(vorPlan); for (const d of tage) { const tk = besSchluessel(d); const v = von.get(tk); if (v !== undefined) aufbauBes.set(tk, v); } }
    const besKostenAufbau = (d) => (sollModus && aufbauBes.has(besSchluessel(d)) ? 0 : P);
    const setzeAufbau = (pid, d, wert) => {
      if (!aufbauInPlaceDirekt) { stand = setze(stand, pid, d, wert, true); return; }
      const k = `${pid}|${d}`;
      const ab = stand.abweichungen;
      if (wert === undefined) { if (hat.call(basis, k)) ab[k] = basis[k]; else delete ab[k]; } else ab[k] = wert;
      if (aufbauPtag) {
        const abNext = aufbauPtag.abByPerson;
        let pAb = abNext.get(pid);
        if (!pAb) { pAb = new Map(); abNext.set(pid, pAb); aufbauPtag.lastAbPid = KEIN_AB_CACHE; aufbauPtag.lastAbMap = undefined; }
        if (wert === undefined) { if (hat.call(basis, k)) pAb.set(d, basis[k]); else pAb.delete(d); } else pAb.set(d, wert);
        if (wert !== undefined || hat.call(basis, k)) {
          if (d < aufbauPtag.minD) aufbauPtag.minD = d;
          if (d > aufbauPtag.maxD) aufbauPtag.maxD = d;
        }
      }
      if (aufbauIst && d.slice(0, 7) === ym) {
        const idx = istPIdx.get(pid);
        if (idx !== undefined) aufbauIst.revs[idx] = ++istNextRev;
      }
      if (aufbauTm) {
        const oldEntry = aufbauTm.get(pid);
        if (oldEntry) {
          const dNr = tagNr(d);
          const dIdx = Number.isInteger(dNr) ? dNr - arbeitWinStart : -1;
          if (dIdx >= 0 && dIdx < ARBEIT_WIN_LEN) oldEntry.arr[dIdx] = -1;
          else if (oldEntry.extra) oldEntry.extra.delete(d);
        }
      }
      aufbauBes.delete(besSchluessel(d));
      if (eAn) ER.tagVerwerfen(stand, d);
      if (aufbauAm && aufbauAm.size) aufbauAm.delete(pid);
      if (zuletzt && zuletzt.stand === stand && zuletzt.pid === pid && zuletzt.d === d && zuletzt.daId === wert && zuletzt.neuAus.size && pVon.has(pid)) {
        const a = altAuf(stand, pVon.get(pid));
        for (const [f, tageMitBefund] of zuletzt.neuAus) a.set(f, tageMitBefund);
      }
      zuletzt = null;
    };
    const eigene = new Map();     // `${pid}|${d}` → { personId, datum, dienstId, art }
    const jeP = {};
    /* Soll-Modus, drei Stufen (Kopf): 1 = nur bis zum Monatssoll, 2 = mit Mehrarbeit, beide im Takt; 3 = ohne Takt (was dann noch geht).
       Takt: bis zu jedem Tag höchstens der Anteil der Grenze, der dem Anteil der Tage ohne Abwesenheit bis dahin entspricht, plus
       TAKT_SPIELRAUM — sonst wäre die Kapazität am Monatsanfang verbraucht und das Monatsende bliebe leer. Nur eine Auswahl unter
       zulässigen Personen, nie eine Lockerung. */
    let stufe = 0;
    const tagIdx = new Map(tage.map((d, i) => [d, i]));
    const eigTag = new Map();     // pid → je Tag des Monats 1, wenn dort eine eigene Einteilung steht
    const darf = (pid, d) => {
      const n = jeP[pid] || 0;
      if (!sollModus || !hoechstJe.has(pid) || stufe === 3) return n < hoechst(pid);
      const g = stufe === 1 ? sollZahl.get(pid) : hoechstJe.get(pid);
      if (n >= g) return false;
      const v = verfVor.get(pid), ges = v[nTage - 1], e = eigTag.get(pid), i = tagIdx.get(d);
      if (!ges) return false;
      let c = 0;
      for (let j = 0; j < nTage; j++) {
        if (e && e[j]) c++;
        if (j >= i && c + 1 > Math.ceil(g * v[j] / ges - 1e-9) + TAKT_SPIELRAUM) return false;
      }
      return true;
    };
    const merken = (pid, d, wert) => { if (!sollModus) return; let e = eigTag.get(pid); if (!e) { e = new Array(nTage).fill(0); eigTag.set(pid, e); } e[tagIdx.get(d)] = wert; };
    const gekappt = new Map();    // `${d}|${daId}` → Grund (aufwand / vorgabe), wenn die Stelle deshalb offen blieb
    const neuEintrag = (p, d, da, art) => {
      setzeAufbau(p.id, d, da.id);
      eigene.set(`${p.id}|${d}`, { personId: p.id, datum: d, dienstId: da.id, art });
      jeP[p.id] = (jeP[p.id] || 0) + 1;
      kontoMit(p.id, da.id, 1);
      merken(p.id, d, 1);
    };
    const zuruecknehmen = (p, d) => {
      const e = eigene.get(`${p.id}|${d}`);
      setzeAufbau(p.id, d, undefined);
      eigene.delete(`${p.id}|${d}`);
      jeP[p.id] -= 1;
      if (e) kontoMit(p.id, e.dienstId, -1);
      merken(p.id, d, 0);
    };
    /** Einteilung setzen und gegen den Bestand prüfen (Kosten `verdrKosten` vorab angemeldet); verdrängt sie jemanden, zurücknehmen. */
    const setzenOhneVerdraengung = (p, d, da, art) => {
      neuEintrag(p, d, da, art);
      if (!verdrKosten || !verdraengt(bestand, stand, d, eigene)) return true;
      zuruecknehmen(p, d);
      return false;
    };
    /** Füllt (d, da) wie planeMonat; mit `block` wird die gewählte Person über die folgenden Blocktage fortgesetzt. */
    /* `anteil` (nur Soll-Modus, Kopf): die Stelle gilt in diesem Durchgang als gefüllt, sobald dieser Anteil des Bedarfs besetzt ist. */
    const zuFuellen = (b, anteil) => (anteil >= 1 ? luckeB(b) : b.anzahl < Math.ceil(b.soll * anteil - 1e-9));
    /* Einheitenmodus (Kopf „Bedarf je Einheit“). `poolAn`: Springer sind in diesem Durchgang freigegeben (am Ende jeder Stufe, nach den
       Personen der Einheiten); `fkReserve`: Plätze, die die Quote der Einheit braucht, bleiben Fachkräften vorbehalten (bis zur letzten Stufe). */
    let poolAn = true, fkReserve = false;
    /** Ist an der Stelle in diesem Durchgang etwas zu füllen? Getragener Dienst: die Einheiten (bei vollem Anteil auch die betriebsweite Lücke). */
    const zuFuellenS = (d, da, b, anteil) => (eAn && ER.traegt(da.id, d)
      ? (anteil >= 1 && luckeB(b)) || ER.offen(stand, d, da.id, anteil) : zuFuellen(b, anteil));
    /** Auswahl und Reihenfolge der Kandidaten eines getragenen Diensts: Personen der Einheiten mit Lücke (Fachkräfte zuerst, solange der
        Einheit welche fehlen), dann Personen nach der betriebsweiten Regel, dann — wenn freigegeben — Springer. Die Reihenfolge der
        Ersatzsuche und der Tageswünsche bleibt innerhalb der Gruppen. */
    const einheitAuswahl = (d, da, b, anteil, liste, fehlQ) => {
      const vorn = [], mitte = [], betrieb = [], quali = [], poolVorn = [], pool = [];
      const bringt = (x) => !fehlQ || fehlQ.some((q) => qualGueltig(stand, x.person, q, d));
      for (const x of liste) {
        const k = ER.passt(stand, x.person, d, da.id, anteil, poolAn, fkReserve);
        if (k === EINHEIT_PASST.einheit) (ER.fkVor(stand, x.person, d, da.id) ? vorn : mitte).push(x);
        else if (k === EINHEIT_PASST.pool) (ER.fkVor(stand, x.person, d, da.id) ? poolVorn : pool).push(x);
        else if (k === EINHEIT_PASST.betrieb) { if (zuFuellen(b, anteil) && bringt(x)) betrieb.push(x); }
        /* Geforderte Qualifikationen hängen am betriebsweiten Dienst: fehlt bei voller Kopfzahl nur sie, kommt wie bisher in Frage, wer sie mitbringt. */
        else if (anteil >= 1 && fehlQ && bringt(x)) quali.push(x);
      }
      return [...vorn, ...mitte, ...quoteAuswahl(b, betrieb), ...quali, ...poolVorn, ...pool];
    };
    const fuellen = (d, da, block, art, anteil = 1) => {
      /* Höchstens so viele Personen je Stelle und Durchgang (Terminierung; Soll-Modus: auch Bedarf über 12 wird in einem Durchgang gefüllt). */
      let schutz = 0;
      const runden = sollModus ? Math.max(12, P) : 12;
      if (sollModus && gekappt.get(`${d}|${da.id}`) === "hoechstzahl") gekappt.delete(`${d}|${da.id}`);
      const getragen = eAn && ER.traegt(da.id, d);
      if (getragen && gekappt.get(`${d}|${da.id}`) === "einheit") gekappt.delete(`${d}|${da.id}`);
      while (schutz++ < runden) {
        if (!leisten(aufbauInPlaceDirekt ? besKostenAufbau(d) : besKosten(stand, d), eigene.size)) { gekappt.set(`${d}|${da.id}`, "aufwand"); return; }
        const b = besetzung(stand, d)[da.id];
        if (!zuFuellenS(d, da, b, anteil)) return;
        if (eigene.size >= PLANER_EINTEILUNGEN_HOECHST || eigene.size >= teilHoechst) { gekappt.set(`${d}|${da.id}`, "aufwand"); return; }   // mehr nimmt keine Übernahme an
        if (!leisten(P, eigene.size + 1)) { gekappt.set(`${d}|${da.id}`, "aufwand"); return; }
        /* Soll-Modus: fehlt nur noch eine Qualifikation (Kopfzahl erreicht), hilft nur, wer eine der fehlenden mitbringt — sonst wüchse die
           Besetzung über den Bedarf, ohne die Lücke zu schließen, und verbrauchte das Soll anderer Tage. */
        const fehlQ = sollModus && b.diff >= 0 && b.qualFehlt ? b.qual.filter((q) => !q.ok).map((q) => q.qid) : null;
        /* Einheitenmodus, getragener Dienst: die Auswahl nach Einheiten (einheitAuswahl); `ohneEinheit` merkt, ob es außerhalb der Einheiten
           zulässige Personen gäbe (Grund „einheit“ der offenen Stelle). */
        let ohneEinheit = false;
        let moeglich;
        if (getragen) {
          const roh = ersatzVorschlaege(stand, d, da.id, ctx).filter((x) => x.moeglich);
          moeglich = einheitAuswahl(d, da, b, anteil, wunschReihung(d, roh), fehlQ);
          ohneEinheit = roh.length > 0 && !moeglich.length;
        } else moeglich = quoteAuswahl(b, qualAuswahl(stand, b, wunschReihung(d, ersatzVorschlaege(stand, d, da.id, ctx).filter((x) => x.moeglich && (!fehlQ || fehlQ.some((q) => qualGueltig(stand, x.person, q, d))))), d));
        const kand = moeglich.filter((x) => darf(x.person.id, d));
        if (!kand.length) {
          if (ctx.vorgabenBudget.ausgeschoepft) gekappt.set(`${d}|${da.id}`, "vorgabe");
          /* Einheitenmodus, letzter Durchgang: Zulässige Personen gibt es nur außerhalb der Einheiten mit Lücke — das ist der Grund. */
          else if (ohneEinheit && (!sollModus || stufe === 3) && !fkReserve) gekappt.set(`${d}|${da.id}`, "einheit");
          /* Soll-Modus: es gäbe zulässige Personen, alle haben aber ihre Höchstzahl erreicht — das ist der Grund, keine Regel. */
          else if (sollModus && stufe === 3 && moeglich.length && !moeglich.some((x) => (jeP[x.person.id] || 0) < hoechst(x.person.id))) gekappt.set(`${d}|${da.id}`, "hoechstzahl");
          return;
        }
        let p = null, versuche = 0, grundV = "folgeVorwaerts";
        for (const x of kand) {
          /* Vorwärts und Planbefunde (wie planeMonat): scheitert der Kandidat, der nächste — zählt nicht als Versuch. */
          /** @type {any} */
          const f = vorwaerts(stand, x.person, d, da, (k) => leisten(k, eigene.size + 1), undefined, pbLeisten(eigene.size + 1), merkAuf(stand, x.person, d, da), branchenVorabPlan, heuteTag);
          if (f === "aufwand") { gekappt.set(`${d}|${da.id}`, "aufwand"); return; }
          if (f) { grundV = f; continue; }
          if (versuche++ >= VERSUCHE) break;
          if (!leisten(verdrKosten, eigene.size + 1)) { gekappt.set(`${d}|${da.id}`, "aufwand"); return; }
          if (setzenOhneVerdraengung(x.person, d, da, art)) { p = x.person; break; }
        }
        if (!p) { gekappt.set(`${d}|${da.id}`, versuche ? "verdraengung" : grundV); return; }
        /* Block: dieselbe Person an den folgenden Tagen, solange dort eine Lücke ist und sie einsetzbar ist (kein halber Schritt: Kosten vorab). */
        for (const t of block || []) {
          if (eigene.size >= PLANER_EINTEILUNGEN_HOECHST || eigene.size >= teilHoechst || !leisten(3 * P + 1, eigene.size + 1)) break;
          const bt = besetzung(stand, t)[da.id];
          /* Einheitenmodus: der Block läuft nur weiter, solange die Person am Folgetag für ihre Einheit (Springer: für die Einheiten) in Frage kommt. */
          const kt = eAn && ER.traegt(da.id, t) ? ER.passt(stand, p, t, da.id, anteil, poolAn, fkReserve) : EINHEIT_PASST.betrieb;
          if (kt === EINHEIT_PASST.nein) break;
          if (kt === EINHEIT_PASST.betrieb) {
            if (!zuFuellen(bt, anteil)) break;
            /* Fehlt am Folgetag nur die Quote, setzt eine Person ohne Fachkraft-Qualifikation den Block nicht fort. */
            if (quoteAn && qInfo.has(da.id) && bt.diff >= 0 && !bt.qualFehlt && !istFachkraftQuote(m, p, qInfo.get(da.id))) break;
          }
          /* Tageswunsch „lieber nicht“ am Folgetag: der Block endet hier, wenn eine andere Person für den Tag zulässig ist (Ersatzsuche, Kosten
             vorab) — den Tag füllen dann die Einzeltage (die Person dort zuletzt). Ist sie die einzige zulässige, läuft der Block weiter. */
          if (tw && lieberNicht(p.id, t)) {
            if (!leisten(P, eigene.size + 1)) break;
            if (ersatzVorschlaege(stand, t, da.id, ctx).some((x) => x.moeglich && x.person.id !== p.id && !lieberNicht(x.person.id, t) && einheitFrei(stand, x.person, t, da))) break;
          }
          if (!darf(p.id, t) || !einsetzbar(stand, p, t, da, jeP, (k) => leisten(k, eigene.size + 1), pbLeisten(eigene.size + 1))) break;
          if (!setzenOhneVerdraengung(p, t, da, art)) break;
        }
      }
    };
    const bloeckeFuellen = (anteil = 1) => {
      const lueckeAm = (d, da) => { if (!leisten(aufbauInPlaceDirekt ? besKostenAufbau(d) : besKosten(stand, d), eigene.size)) return false; return zuFuellenS(d, da, besetzung(stand, d)[da.id], anteil); };
      /* Nachtblöcke: zusammenhängende Tage mit Lücke im selben Nachtdienst, höchstens blockTage lang. */
      for (const da of angeboten.filter((x) => nachtAnteil(x, m.einstellungen) >= nachtschwelle(m.einstellungen))) {
        let lauf = [];
        const schliessen = () => { while (lauf.length > 1) { const teil = lauf.splice(0, PLANER_GRENZE.blockTage); if (teil.length > 1) fuellen(teil[0], da, teil.slice(1), "nachtblock", anteil); } lauf = []; };
        for (const d of tage) { if (lueckeAm(d, da)) lauf.push(d); else schliessen(); }
        schliessen();
      }
      /* Wochenendblöcke: Samstag und Sonntag desselben Monats mit Lücke im selben Dienst. */
      for (const d of tage) {
        if (dow(d) !== 5) continue;
        const so = addDays(d, 1);
        if (so.slice(0, 7) !== ym) continue;
        for (const da of angeboten) if (lueckeAm(d, da) && lueckeAm(so, da)) fuellen(d, da, [so], "wochenendblock", anteil);
      }
    };
    /* Einzeltage: Tag für Tag, Dienst für Dienst (ohne Blöcke genau planeMonat). */
    const einzelFuellen = (anteil = 1) => { for (const d of tage) for (const da of angeboten) fuellen(d, da, null, "einzel", anteil); };
    if (sollModus) {
      /* Je Stufe in SOLL_RUNDEN Durchgängen mit wachsendem Anteil des Bedarfs: reicht das Personal nicht, verteilt sich die Unterbesetzung
         über den Monat und die Dienste, statt die letzten Tage oder den zuletzt gefüllten Dienst leer zu lassen. */
      /* Einheitenmodus: Springer erst im letzten Durchgang jeder Stufe (nach den Personen der Einheiten; Blöcke bleiben den Einheiten); die
         Plätze, die die Quote der Einheit braucht, bleiben bis zur letzten Stufe Fachkräften vorbehalten — dort erst mit, dann ohne Vorbehalt. */
      fkReserve = eAn && quoteAn;
      for (stufe = 1; stufe <= 2; stufe++) {
        if (einDurchgang) {
          poolAn = true;
          if (mitBloecken) bloeckeFuellen(1);
          einzelFuellen(1);
        } else {
          for (let r = 1; r <= SOLL_RUNDEN; r++) {
            poolAn = false;
            if (mitBloecken) bloeckeFuellen(r / SOLL_RUNDEN);
            poolAn = !eAn || r === SOLL_RUNDEN;
            einzelFuellen(r / SOLL_RUNDEN);
          }
        }
      }
      stufe = 3; poolAn = true;
      if (fkReserve) { einzelFuellen(); fkReserve = false; }
      einzelFuellen();
    } else { if (mitBloecken) bloeckeFuellen(); einzelFuellen(); }
    return { stand, eigene, jeP, gekappt };
  };

  /* ---------- Nachprüfung und Rang ---------- */
  /** Jede eigene Einteilung auf dem fertigen Plan: ohne sie einsetzbar? Dazu der Rangvektor. Kosten sind reserviert. */
  /* Eigenes Budget der Vorgaben für die Nachprüfung (fest, gleich groß; für beide Nachprüfungen eines Aufrufs): unabhängig vom Aufbau. */
  const nachBudget = neuesVorgabenBudget(vorgabenAufwand, { aggregate: o.aggregate === true });
  const bewerten = (r) => {
    A.rest -= reserve(r.eigene.size);
    PB.rest -= pbReserve(r.eigene.size);
    const { durch, gesetz, muss, soll, offenV } = nachpruefen(m, r.stand, [...r.eigene.values()], nachBudget, { branchenVorab: branchenVorabPlan, heuteTag, standNurAusEigenen: true });
    const offen = [];
    let luecke = 0, quoteLuecke = 0;
    for (const d of tage) {
      const bes = besetzung(r.stand, d);
      luecke += tagesLuecke(bes);
      if (quoteAn) quoteLuecke += quoteAnzahl(bes);
      for (const da of angeboten) {
        const b = bes[da.id];
        const qf = quoteFehlt(b) > 0;
        if (b.diff < 0 || b.qualFehlt || qf) {
          const g = r.gekappt.get(`${d}|${da.id}`);
          offen.push({ datum: d, dienstId: da.id, fehlt: Math.max(0, -b.diff), qualFehlt: b.qualFehlt, ...(qf ? { quoteFehlt: true } : {}), ...(g ? { grund: g } : {}) });
        }
      }
    }
    /* Verteilung (Teil 7): aus der Besetzung derselben Tage (schon gerechnet); nicht vollständig bewertbar = null, nie „erfüllt“. */
    const verteilung = vt ? verteilungBewerten(vt, nachtZaehlen(r.stand, vt)) : null;
    /* Soll ungeprüft (Budget der Vorgaben) = nicht bewertet, nie „erfüllt“. */
    /* Wunsch (WP-I7 Rest): auf demselben fertigen Stand; kein bewertbarer Wunschtag = null, nie „erfüllt“. */
    const wunsch = vw ? wunschBewerten(vw, r.stand) : null;
    /* Tageswünsche: derselbe Rang „Wunsch“ (Summe aus Wunschvorgaben und Tageswünschen, soweit bewertet); ohne Tageswunsch wie vorher. */
    const tageswunsch = tw0 ? tageswunschBewerten(tw0, r.stand) : null;
    const wBew = !!(wunsch && wunsch.bewertet), tBew = !!(tageswunsch && tageswunsch.bewertet);
    /* Bedarf je Einheit: Konto der Einheiten auf demselben Stand (Besetzung der Tage ist gerechnet); im Rang nach Besetzung und Quote. */
    const einheiten = eAn ? ER.konto(r.stand, tage, angeboten) : null;
    const einheitQuote = einheiten ? tage.reduce((a, d) => a + ER.tagWert(r.stand, d, angeboten).quote, 0) : 0;
    const rang = { gesetz, besetzung: luecke, ...(quoteAn ? { quote: quoteLuecke } : {}), ...(einheiten ? { einheit: einheiten.netto, ...(quoteAn ? { einheitQuote } : {}) } : {}), muss, soll: offenV ? null : soll, verteilung: verteilung && verteilung.bewertet ? verteilung.summe : null,
      wunsch: wBew || tBew ? (wBew ? wunsch.summe : 0) + (tBew ? tageswunsch.summe : 0) : null, stabilitaet: r.eigene.size };
    return { durch, rang, offen, verteilung, wunsch, tageswunsch, einheiten };
  };
  /** Ist nach der Bewertung noch eine Stelle offen (betriebsweit oder, im Einheitenmodus, in einer Einheit)? */
  const nochOffen = (bw) => bw.offen.length > 0 || (!!bw.einheiten && (bw.einheiten.netto > 0 || (bw.rang.einheitQuote || 0) > 0));

  /* ---------- 3. Verbessern (Umbesetzen) ---------- */
  const verbessern = (r0) => {
    let stand = r0.stand;
    const eigene = new Map(r0.eigene), jeP = { ...r0.jeP };
    const rnd = zufallAus(startwert);
    let behalten = 0;
    const offeneStellen = () => {
      /* aus den Besetzungen des Aufbaus (gleicher Stand: Speicher, keine neue Arbeit) bzw. nach jedem Zug der zwei geänderten Tage */
      const l = [];
      for (const d of tage) { const bes = besetzung(stand, d); for (const da of angeboten) { const b = bes[da.id]; if (stelleOffen(stand, d, da, b)) l.push({ d, da }); } }
      return l;
    };
    if (!leisten(nTage * P, eigene.size)) return { stand, eigene, jeP, gekappt: r0.gekappt, behalten };
    let offenL = offeneStellen();
    for (let z = 0; z < zuege && offenL.length && eigene.size; z++) {
      const S = offenL[Math.floor(rnd() * offenL.length)];
      const kandidaten = [...eigene.values()].filter((e) => e.datum !== S.d);
      if (!kandidaten.length) continue;
      const E = kandidaten[Math.floor(rnd() * kandidaten.length)];
      /* Kosten des Zugs vorab: Besetzung vorher (2 Tage), Einsatzprüfung, Ersatzsuche, Besetzung nachher (2 Tage), Bestandspersonen an
         beiden Tagen gegen den Bestand (4 P); danach bleibt die Nachprüfung reserviert. */
      if (!leisten(9 * P + 1, eigene.size + 1)) break;
      const p = m.personen.find((x) => x.id === E.personId);
      const daS = S.da, daE = m.dienstarten.find((x) => x.id === E.dienstId);
      if (!p || !daE) continue;
      /* Takt (Soll-Modus): die verschobene Einteilung darf den Überhang der Person nicht vergrößern. */
      const tageJe = sollModus ? eigeneTageJe(eigene) : null;
      if (tageJe && !taktHaelt(tageJe, p.id, S.d, E.datum)) continue;
      const vorher = lueckeWert(stand, S.d) + lueckeWert(stand, E.datum);
      const jeP2 = { ...jeP, [p.id]: jeP[p.id] - 1 };
      let s1 = setze(stand, p.id, E.datum, undefined);
      const schritte = [{ pid: p.id, d: E.datum }];
      /* Zug verworfen: der alte Stand gilt weiter; seine Aggregate kommen zurück (die berührten Tage werden nachgelesen). */
      const zurueck = (x) => vorgabenPlanFortschreiben(ctx.vorgabenBudget, x, stand, schritte.map((c) => ({ personId: c.pid, tag: c.d })));
      const lst = (k) => leisten(k, eigene.size + 1), lstP = pbLeisten(eigene.size + 1);
      if (!einsetzbar(s1, p, S.d, daS, jeP2, lst, lstP)) { zurueck(s1); continue; }
      s1 = setze(s1, p.id, S.d, daS.id);
      schritte.push({ pid: p.id, d: S.d });
      jeP2[p.id] += 1;
      let q = null;
      const bE = besetzung(s1, E.datum)[daE.id];
      if (stelleOffen(s1, E.datum, daE, bE) && eigene.size < PLANER_EINTEILUNGEN_HOECHST && eigene.size < teilHoechst) {
        const kand = quoteAuswahl(bE, wunschReihung(E.datum, ersatzVorschlaege(s1, E.datum, daE.id, ctx).filter((x) => x.moeglich && x.person.id !== p.id && (jeP2[x.person.id] || 0) < hoechst(x.person.id)
          && einheitFrei(s1, x.person, E.datum, daE)
          && (!tageJe || taktHaelt(tageJe, x.person.id, E.datum, undefined)))));
        const qx = kand.find((x) => vorwaerts(s1, x.person, E.datum, daE, lst, undefined, lstP, merkAuf(s1, x.person, E.datum, daE), branchenVorabPlan, heuteTag) === null);
        if (qx) { q = qx.person; s1 = setze(s1, q.id, E.datum, daE.id); schritte.push({ pid: q.id, d: E.datum }); jeP2[q.id] = (jeP2[q.id] || 0) + 1; }
      }
      /* Bestandspersonen an beiden Tagen unverändert (Posten: Zurücknehmen kann jemanden in die Postenbesetzung ziehen, Setzen verdrängen). */
      const schl = new Set([...eigene.keys()].filter((k) => k !== `${p.id}|${E.datum}`));
      schl.add(`${p.id}|${S.d}`); if (q) schl.add(`${q.id}|${E.datum}`);
      const sauber = !verdraengt(bestand, s1, S.d, schl) && !verdraengt(bestand, s1, E.datum, schl);
      const nachher = lueckeWert(s1, S.d) + lueckeWert(s1, E.datum);
      if (sauber && nachher < vorher) {
        stand = s1;
        Object.assign(jeP, jeP2);
        eigene.delete(`${p.id}|${E.datum}`);
        eigene.set(`${p.id}|${S.d}`, { personId: p.id, datum: S.d, dienstId: daS.id, art: "verbessert" });
        if (q) eigene.set(`${q.id}|${E.datum}`, { personId: q.id, datum: E.datum, dienstId: daE.id, art: "verbessert" });
        behalten++;
        offenL = offenL.filter((x) => x.d !== S.d && x.d !== E.datum);
        for (const d of [S.d, E.datum]) { const bes = besetzung(stand, d); for (const da of angeboten) { const b = bes[da.id]; if (stelleOffen(stand, d, da, b)) offenL.push({ d, da }); } }
        offenL.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : m.dienstarten.indexOf(a.da) - m.dienstarten.indexOf(b.da)));
      } else zurueck(s1);
    }
    return { stand, eigene, jeP, gekappt: r0.gekappt, behalten };
  };

  /* ---------- 3a. Gezieltes Umbesetzen (nur Soll-Modus; Kopf „Gezieltes Umbesetzen“) ----------
     Für jede offene Stelle S, an der eine zulässige Person P nur an ihrer Höchstzahl scheitert: eine EIGENE Einteilung E von P geht an eine
     Person X, die ihre Höchstzahl noch nicht erreicht hat und dort einsetzbar ist; P übernimmt dafür S. Die Besetzung am Tag von E bleibt,
     S gewinnt eine Person; P behält seine Zahl, X bekommt einen Dienst innerhalb seiner Höchstzahl. Jede der beiden neuen Zuordnungen
     besteht dieselbe Einsetzbarkeitsprüfung wie jede andere (Anheften, Abwesenheit, Befunde ab Achtung, Vorwärts/Planbefunde, Höchstzahl),
     der Takt hält (taktHaelt), keine Verdrängung von Bestandspersonen, die Lücke beider Tage wird strikt kleiner. Bestand und Angeheftetes
     werden nie verändert. Wer wo übernehmen könnte, wird je (Tag, Dienst) einmal mit der Ersatzsuche bestimmt (Auswahl der Versuche; die
     Prüfung selbst ist immer frisch). Kosten vorab angemeldet; höchstens KETTEN_VERSUCHE Versuche. Deterministisch (feste Reihenfolge). */
  const umbesetzenGezielt = (r0) => {
    const ueberInPlace = kannAufbauInPlace;
    let stand = r0.stand;
    let workStand = stand;
    let workPtag = null, workIst = null, workBes = null, workTm = null, workAm = null;
    if (ueberInPlace) {
      workStand = { ...r0.stand, abweichungen: { ...r0.stand.abweichungen } };
      branchenVorabPlan.aktivByM.set(workStand, aktivPlan);
      if (ptagBasis) {
        const altPtag = ptagLaufCacheLesen(r0.stand);
        const abCopy = new Map();
        if (altPtag) for (const [k, v] of altPtag.abByPerson) abCopy.set(k, new Map(v));
        workPtag = { basis: ptagBasis, abByPerson: abCopy, minD: altPtag?.minD ?? "\uffff", maxD: altPtag?.maxD ?? "", hasOverride: false, overridePid: null, overrideDay: "", overrideVal: undefined, lastAbPid: KEIN_AB_CACHE, lastAbMap: undefined };
        ptagLaufCacheSetzen(workStand, workPtag);
      }
      if (istCacheAktiv) {
        const altLauf = istLaufCacheLesen(r0.stand);
        workIst = { revs: altLauf ? altLauf.revs.slice() : new Int32Array(m.personen.length) };
        istNeuAnbinden(workStand, workIst.revs);
      }
      workBes = besMapFuer(workStand);
      const oldBes = besMapFuer(r0.stand);
      for (const [k, v] of oldBes) workBes.set(k, v);
      if (eAn) ER.erben(r0.stand, workStand, "\u0000");
      if (!hatPostenPlan) {
        const oldTm = TAG_MERK.get(r0.stand);
        workTm = new Map();
        if (oldTm) {
          for (const [k, oldEntry] of oldTm) {
            workTm.set(k, { arr: oldEntry.arr.slice(), extra: oldEntry.extra ? new Map(oldEntry.extra) : null, stand: null, fn: null });
          }
        }
        TAG_MERK.set(workStand, workTm);
        const oldAm = ALT_MERK.get(r0.stand);
        workAm = oldAm ? new Map(oldAm) : new Map();
        ALT_MERK.set(workStand, workAm);
      }
      stand = workStand;
    }
    const trialSet = (undo, pid, d, wert) => {
      if (!ueberInPlace) return null;
      const k = `${pid}|${d}`;
      const ab = workStand.abweichungen;
      const hadAb = hat.call(ab, k);
      const oldAb = ab[k];
      const neuVal = wert === undefined ? (hat.call(basis, k) ? basis[k] : undefined) : wert;
      if (neuVal === undefined) delete ab[k]; else ab[k] = neuVal;
      let hadPAb = false, oldPAb = undefined, oldMinD = "", oldMaxD = "", pAbCreated = false;
      if (workPtag) {
        oldMinD = workPtag.minD;
        oldMaxD = workPtag.maxD;
        let pAb = workPtag.abByPerson.get(pid);
        if (!pAb) { pAb = new Map(); workPtag.abByPerson.set(pid, pAb); pAbCreated = true; workPtag.lastAbPid = KEIN_AB_CACHE; workPtag.lastAbMap = undefined; }
        hadPAb = pAb.has(d);
        oldPAb = pAb.get(d);
        if (neuVal === undefined) pAb.delete(d); else pAb.set(d, neuVal);
        if (neuVal !== undefined) {
          if (d < workPtag.minD) workPtag.minD = d;
          if (d > workPtag.maxD) workPtag.maxD = d;
        }
      }
      let istIdx = -1, oldIstRev = 0;
      if (workIst && d.slice(0, 7) === ym) {
        const idx = istPIdx.get(pid);
        if (idx !== undefined) { istIdx = idx; oldIstRev = workIst.revs[idx]; workIst.revs[idx] = ++istNextRev; }
      }
      let tmEntry = null, tmArrIdx = -1, oldTmVal = 0, tmHadExtra = false, oldTmExtra = undefined;
      if (workTm) {
        tmEntry = workTm.get(pid) || null;
        if (tmEntry) {
          const dNr = tagNr(d);
          const dIdx = Number.isInteger(dNr) ? dNr - arbeitWinStart : -1;
          if (dIdx >= 0 && dIdx < ARBEIT_WIN_LEN) { tmArrIdx = dIdx; oldTmVal = tmEntry.arr[dIdx]; tmEntry.arr[dIdx] = -1; }
          else if (tmEntry.extra) { tmHadExtra = tmEntry.extra.has(d); oldTmExtra = tmEntry.extra.get(d); tmEntry.extra.delete(d); }
        }
      }
      const tk = besSchluessel(d);
      const hadBes = workBes.has(tk);
      const oldBes = workBes.get(tk);
      workBes.delete(tk);
      const oldEr = eAn ? ER.tagVerwerfen(workStand, d) : null;
      const hadAm = !!(workAm && workAm.has(pid));
      const oldAm = workAm ? workAm.get(pid) : undefined;
      if (workAm && workAm.size) workAm.delete(pid);
      if (zuletzt && zuletzt.stand === workStand && zuletzt.pid === pid && zuletzt.d === d && zuletzt.daId === wert && zuletzt.neuAus.size && pVon.has(pid)) {
        const a = altAuf(workStand, pVon.get(pid));
        for (const [f, tageMitBefund] of zuletzt.neuAus) a.set(f, tageMitBefund);
      }
      zuletzt = null;
      undo.push({ k, pid, d, hadAb, oldAb, hadPAb, oldPAb, oldMinD, oldMaxD, pAbCreated, istIdx, oldIstRev, tmEntry, tmArrIdx, oldTmVal, tmHadExtra, oldTmExtra, tk, hadBes, oldBes, oldEr, hadAm, oldAm });
      return workStand;
    };
    const trialUndo = (undo) => {
      zuletzt = null;
      const ab = workStand.abweichungen;
      for (let i = undo.length - 1; i >= 0; i--) {
        const u = undo[i];
        if (u.hadAb) ab[u.k] = u.oldAb; else delete ab[u.k];
        if (workPtag) {
          if (u.pAbCreated) { workPtag.abByPerson.delete(u.pid); workPtag.lastAbPid = KEIN_AB_CACHE; workPtag.lastAbMap = undefined; }
          else {
            const pAb = workPtag.abByPerson.get(u.pid);
            if (pAb) { if (u.hadPAb) pAb.set(u.d, u.oldPAb); else pAb.delete(u.d); }
          }
          workPtag.minD = u.oldMinD;
          workPtag.maxD = u.oldMaxD;
        }
        if (workIst && u.istIdx >= 0) workIst.revs[u.istIdx] = u.oldIstRev;
        if (workTm) {
          if (!u.tmEntry) workTm.delete(u.pid);
          else if (u.tmArrIdx >= 0) u.tmEntry.arr[u.tmArrIdx] = u.oldTmVal;
          else if (u.tmEntry.extra) { if (u.tmHadExtra) u.tmEntry.extra.set(u.d, u.oldTmExtra); else u.tmEntry.extra.delete(u.d); }
        }
        if (u.hadBes) workBes.set(u.tk, u.oldBes); else workBes.delete(u.tk);
        if (eAn) ER.tagWiederherstellen(workStand, u.d, u.oldEr);
        if (workAm) { if (u.hadAm) workAm.set(u.pid, u.oldAm); else workAm.delete(u.pid); }
      }
      undo.length = 0;
    };
    const eigene = new Map(r0.eigene), jeP = { ...r0.jeP }, gekappt = new Map(r0.gekappt);
    const kontenVorher = new Map(ctx.konten), medianVorher = ctx.median;
    const zurueckKonten = () => { ctx.konten = kontenVorher; ctx.median = medianVorher; };
    let behalten = 0, versuche = 0, ende = false, ketten = 0, tausche = 0;
    const unter = (pid) => (jeP[pid] || 0) < hoechst(pid);
    const mitLuft = m.personen.filter((x) => x.imSchichtdienst !== false && hoechstJe.has(x.id) && unter(x.id));
    const luft = mitLuft.length > 0;
    const daVon = new Map(m.dienstarten.map((x) => [x.id, x]));
    /** Wer könnte an (Tag, Dienst) zusätzlich arbeiten und hat noch Luft? Je Stelle einmal gesucht; nach einem Zug in der Nähe neu. */
    const ueb = new Map();
    const uebernehmer = (d, da) => {
      const k = `${d}|${da.id}`;
      if (ueb.has(k)) return ueb.get(k);
      if (!leisten(P, eigene.size + 1)) return null;
      const l = ersatzVorschlaege(stand, d, da.id, ctx).filter((x) => x.moeglich && hoechstJe.has(x.person.id) && unter(x.person.id)).map((x) => x.person);
      ueb.set(k, l);
      return l;
    };
    const vergessen = (d) => { const von = addDays(d, -7), bis = addDays(d, 7); for (const k of [...ueb.keys()]) { const t = k.slice(0, 10); if (t >= von && t <= bis) ueb.delete(k); } };
    let tageJe = eigeneTageJe(eigene);
    for (const d of tage) {
      for (const da of angeboten) {
        /* Je Stelle so oft, wie Personen fehlen (Terminierung über `schutz` und die Versuche). */
        for (let schutz = 0; schutz < P && !ende; schutz++) {
          if (eigene.size >= PLANER_EINTEILUNGEN_HOECHST || eigene.size >= teilHoechst) { ende = true; break; }
          if (!leisten(besKosten(stand, d) + P, eigene.size + 1)) { ende = true; break; }
          const b = besetzung(stand, d)[da.id];
          if (!stelleOffen(stand, d, da, b)) break;
          const fehlQ = b.diff >= 0 && b.qualFehlt ? b.qual.filter((q) => !q.ok).map((q) => q.qid) : null;
          const fehlQAlle = b.qualFehlt ? b.qual.filter((q) => !q.ok).map((q) => q.qid) : [];
          if (!luft && !fehlQAlle.length) break;
          /* Fehlt bei voller Kopfzahl nur die Quote, übernimmt nur eine Fachkraft die Stelle. */
          const nurQuote = quoteAn && b.diff >= 0 && !b.qualFehlt && quoteFehlt(b) > 0;
          const zulaessig = ersatzVorschlaege(stand, d, da.id, ctx).filter((x) => x.moeglich && (tageJe.get(x.person.id) || []).length
            && (!nurQuote || istFachkraftQuote(m, x.person, qInfo.get(da.id)))).map((x) => x.person);
          /* Zulässige Personen, die nur an ihrer Höchstzahl scheitern und eigene Einteilungen haben. */
          const anGrenze = luft ? zulaessig.filter((x) => !unter(x.id) && (!fehlQ || fehlQ.some((q) => qualGueltig(stand, x, q, d)))) : [];
          let gefunden = false;
          aussen: for (const p of anGrenze) {
            const eigeneVonP = [...eigene.values()].filter((e) => e.personId === p.id && e.datum !== d).sort((x, y) => (x.datum < y.datum ? -1 : x.datum > y.datum ? 1 : 0));
            for (const E of eigeneVonP) {
              const daE = daVon.get(E.dienstId);
              if (!daE) continue;
              const liste = uebernehmer(E.datum, daE);
              if (liste === null) { ende = true; break aussen; }
              const kand = liste.filter((x) => x.id !== p.id && unter(x.id));
              if (!kand.length) continue;
              if (!taktHaelt(tageJe, p.id, d, E.datum)) continue;
              if (versuche++ >= KETTEN_VERSUCHE) { ende = true; break aussen; }
              /* Kosten des Zugs vorab (wie Umbesetzen): Besetzung beider Tage vorher und nachher, Einsatzprüfungen, Bestandspersonen (4 P). */
              if (!leisten(9 * P + VERSUCHE, eigene.size + 1)) { ende = true; break aussen; }
              const vorher = lueckeWert(stand, d) + lueckeWert(stand, E.datum);
              const jeP2 = { ...jeP, [p.id]: jeP[p.id] - 1 };
              const undo = ueberInPlace ? [] : null;
              let s1 = ueberInPlace ? trialSet(undo, p.id, E.datum, undefined) : setze(stand, p.id, E.datum, undefined);
              const schritte = [{ pid: p.id, d: E.datum }];
              const zurueck = (x) => { if (ueberInPlace) trialUndo(undo); else vorgabenPlanFortschreiben(ctx.vorgabenBudget, x, stand, schritte.map((c) => ({ personId: c.pid, tag: c.d }))); };
              const lst = (k) => leisten(k, eigene.size + 1), lstP = pbLeisten(eigene.size + 1);
              if (!einsetzbar(s1, p, d, da, jeP2, lst, lstP)) { zurueck(s1); continue; }
              s1 = ueberInPlace ? trialSet(undo, p.id, d, da.id) : setze(s1, p.id, d, da.id);
              schritte.push({ pid: p.id, d });
              jeP2[p.id] += 1;
              let q = null, n = 0;
              for (const x of kand) {
                if (n++ >= VERSUCHE) break;
                if (!taktHaelt(tageJe, x.id, E.datum, undefined) || !einsetzbar(s1, x, E.datum, daE, jeP2, lst, lstP)) continue;
                q = x; break;
              }
              if (!q) { zurueck(s1); continue; }
              s1 = ueberInPlace ? trialSet(undo, q.id, E.datum, daE.id) : setze(s1, q.id, E.datum, daE.id);
              schritte.push({ pid: q.id, d: E.datum });
              jeP2[q.id] = (jeP2[q.id] || 0) + 1;
              const schl = new Set([...eigene.keys()].filter((k) => k !== `${p.id}|${E.datum}`));
              schl.add(`${p.id}|${d}`); schl.add(`${q.id}|${E.datum}`);
              const sauber = !verdraengt(bestand, s1, d, schl) && !verdraengt(bestand, s1, E.datum, schl);
              const nachher = lueckeWert(s1, d) + lueckeWert(s1, E.datum);
              if (!sauber || nachher >= vorher) { zurueck(s1); continue; }
              stand = s1;
              Object.assign(jeP, jeP2);
              eigene.delete(`${p.id}|${E.datum}`);
              eigene.set(`${p.id}|${d}`, { personId: p.id, datum: d, dienstId: da.id, art: "verbessert" });
              eigene.set(`${q.id}|${E.datum}`, { personId: q.id, datum: E.datum, dienstId: daE.id, art: "verbessert" });
              kontoMit(p.id, E.dienstId, -1); kontoMit(p.id, da.id, 1); kontoMit(q.id, daE.id, 1);
              tageJe = eigeneTageJe(eigene);
              vergessen(d); vergessen(E.datum);
              behalten++; ketten++; gefunden = true;
              break aussen;
            }
          }
          /* Qualifikationstausch: Fehlt an der Stelle eine verlangte Qualifikation, tauscht eine Person P mit der fehlenden Qualifikation
             eine EIGENE Einteilung E mit einer Person Y, die an der Stelle (d, da) eine EIGENE Einteilung ohne diese Qualifikation hat:
             1) Tagestausch am selben Tag d (E.datum === d, anderer Dienst daE !== da — P ist dabei NICHT in ersatzVorschlaege enthalten,
                weil P an Tag d schon arbeitet);
             2) Tagesübergreifender Tausch (E.datum !== d, P aus zulaessig).
             Die Zahl der Dienste bleibt bei beiden gleich, die Besetzung nach Köpfen auch; behalten nur bei strikt kleinerer Lücke. */
          if (!gefunden && !ende && fehlQAlle.length) {
            const bringt = (x) => fehlQAlle.some((q) => qualGueltig(stand, x, q, d));
            const ohneQ = [...eigene.values()].filter((e) => e.datum === d && e.dienstId === da.id && pVon.has(e.personId) && !bringt(pVon.get(e.personId)))
              .sort((x, y) => (String(x.personId) < String(y.personId) ? -1 : String(x.personId) > String(y.personId) ? 1 : 0)).slice(0, VERSUCHE);
            if (ohneQ.length) {
              const tagEintraegeP = [...eigene.values()].filter((e) => e.datum === d && e.dienstId !== da.id && pVon.has(e.personId) && bringt(pVon.get(e.personId)))
                .sort((x, y) => (String(x.personId) < String(y.personId) ? -1 : String(x.personId) > String(y.personId) ? 1 : 0));
              tagTausch: for (const E of tagEintraegeP) {
                const p = pVon.get(E.personId);
                const daE = daVon.get(E.dienstId);
                if (!daE) continue;
                for (const eY of ohneQ) {
                  const yp = pVon.get(eY.personId);
                  if (versuche++ >= KETTEN_VERSUCHE) { ende = true; break tagTausch; }
                  if (!leisten(9 * P + 1, eigene.size + 1)) { ende = true; break tagTausch; }
                  const vorher = lueckeWert(stand, d);
                  const jeP2 = { ...jeP, [p.id]: jeP[p.id] - 1, [yp.id]: jeP[yp.id] - 1 };
                  const undo = ueberInPlace ? [] : null;
                  let s1 = ueberInPlace ? (trialSet(undo, p.id, d, undefined), trialSet(undo, yp.id, d, undefined)) : setze(setze(stand, p.id, d, undefined), yp.id, d, undefined);
                  const schritte = [{ pid: p.id, d }, { pid: yp.id, d }];
                  const zurueck = (x) => { if (ueberInPlace) trialUndo(undo); else vorgabenPlanFortschreiben(ctx.vorgabenBudget, x, stand, schritte.map((c) => ({ personId: c.pid, tag: c.d }))); };
                  const lst = (k) => leisten(k, eigene.size + 1), lstP = pbLeisten(eigene.size + 1);
                  if (!einsetzbar(s1, p, d, da, jeP2, lst, lstP)) { zurueck(s1); continue; }
                  s1 = ueberInPlace ? trialSet(undo, p.id, d, da.id) : setze(s1, p.id, d, da.id); schritte.push({ pid: p.id, d }); jeP2[p.id] += 1;
                  if (!einsetzbar(s1, yp, d, daE, jeP2, lst, lstP)) { zurueck(s1); continue; }
                  s1 = ueberInPlace ? trialSet(undo, yp.id, d, daE.id) : setze(s1, yp.id, d, daE.id); schritte.push({ pid: yp.id, d }); jeP2[yp.id] += 1;
                  const schl = new Set([...eigene.keys()]);
                  const sauber = !verdraengt(bestand, s1, d, schl);
                  const nachher = lueckeWert(s1, d);
                  if (!sauber || nachher >= vorher) { zurueck(s1); continue; }
                  stand = s1;
                  Object.assign(jeP, jeP2);
                  eigene.set(`${p.id}|${d}`, { personId: p.id, datum: d, dienstId: da.id, art: "verbessert" });
                  eigene.set(`${yp.id}|${d}`, { personId: yp.id, datum: d, dienstId: daE.id, art: "verbessert" });
                  kontoMit(p.id, E.dienstId, -1); kontoMit(p.id, da.id, 1); kontoMit(yp.id, da.id, -1); kontoMit(yp.id, daE.id, 1);
                  tageJe = eigeneTageJe(eigene);
                  vergessen(d);
                  behalten++; tausche++; gefunden = true;
                  break tagTausch;
                }
              }
            }
            tausch: for (const p of !gefunden && !ende && ohneQ.length ? zulaessig.filter(bringt) : []) {
              const eigeneVonP = [...eigene.values()].filter((e) => e.personId === p.id && e.datum !== d).sort((x, y) => (x.datum < y.datum ? -1 : x.datum > y.datum ? 1 : 0));
              for (const E of eigeneVonP) {
                const daE = daVon.get(E.dienstId);
                if (!daE) continue;
                for (const eY of ohneQ) {
                  const yp = pVon.get(eY.personId);
                  /* Vorab (ohne Aufwand): Y ist am Tag von E frei, der Takt hält für beide. */
                  if (personTag(stand, yp, E.datum).dienstId) continue;
                  if (!taktHaelt(tageJe, p.id, d, E.datum) || !taktHaelt(tageJe, yp.id, E.datum, d)) continue;
                  if (versuche++ >= KETTEN_VERSUCHE) { ende = true; break tausch; }
                  if (!leisten(13 * P + 1, eigene.size + 1)) { ende = true; break tausch; }
                  const vorher = lueckeWert(stand, d) + lueckeWert(stand, E.datum);
                  const jeP2 = { ...jeP, [p.id]: jeP[p.id] - 1, [yp.id]: jeP[yp.id] - 1 };
                  const undo = ueberInPlace ? [] : null;
                  let s1 = ueberInPlace ? (trialSet(undo, p.id, E.datum, undefined), trialSet(undo, yp.id, d, undefined)) : setze(setze(stand, p.id, E.datum, undefined), yp.id, d, undefined);
                  const schritte = [{ pid: p.id, d: E.datum }, { pid: yp.id, d }];
                  const zurueck = (x) => { if (ueberInPlace) trialUndo(undo); else vorgabenPlanFortschreiben(ctx.vorgabenBudget, x, stand, schritte.map((c) => ({ personId: c.pid, tag: c.d }))); };
                  const lst = (k) => leisten(k, eigene.size + 1), lstP = pbLeisten(eigene.size + 1);
                  if (!einsetzbar(s1, p, d, da, jeP2, lst, lstP)) { zurueck(s1); continue; }
                  s1 = ueberInPlace ? trialSet(undo, p.id, d, da.id) : setze(s1, p.id, d, da.id); schritte.push({ pid: p.id, d }); jeP2[p.id] += 1;
                  if (!einsetzbar(s1, yp, E.datum, daE, jeP2, lst, lstP)) { zurueck(s1); continue; }
                  s1 = ueberInPlace ? trialSet(undo, yp.id, E.datum, daE.id) : setze(s1, yp.id, E.datum, daE.id); schritte.push({ pid: yp.id, d: E.datum }); jeP2[yp.id] += 1;
                  const schl = new Set([...eigene.keys()].filter((k) => k !== `${p.id}|${E.datum}` && k !== `${yp.id}|${d}`));
                  schl.add(`${p.id}|${d}`); schl.add(`${yp.id}|${E.datum}`);
                  const sauber = !verdraengt(bestand, s1, d, schl) && !verdraengt(bestand, s1, E.datum, schl);
                  const nachher = lueckeWert(s1, d) + lueckeWert(s1, E.datum);
                  if (!sauber || nachher >= vorher) { zurueck(s1); continue; }
                  stand = s1;
                  Object.assign(jeP, jeP2);
                  eigene.delete(`${p.id}|${E.datum}`); eigene.delete(`${yp.id}|${d}`);
                  eigene.set(`${p.id}|${d}`, { personId: p.id, datum: d, dienstId: da.id, art: "verbessert" });
                  eigene.set(`${yp.id}|${E.datum}`, { personId: yp.id, datum: E.datum, dienstId: daE.id, art: "verbessert" });
                  kontoMit(p.id, E.dienstId, -1); kontoMit(p.id, da.id, 1); kontoMit(yp.id, da.id, -1); kontoMit(yp.id, daE.id, 1);
                  tageJe = eigeneTageJe(eigene);
                  vergessen(d); vergessen(E.datum);
                  behalten++; tausche++; gefunden = true;
                  break tausch;
                }
              }
            }
          }
          /* Deterministische Nahbereichs-Reparatur (1-Schicht-Umzug): Fehlt noch Kopfzahl (b.diff < 0) und griff keine Kette über
             die Höchstzahl, versuche eigene Einteilungen E im Nahbereich um d (±fenster Tage) zu verschieben: P übernimmt S, eine
             freie Person X mit freier Höchstzahl übernimmt E. Dieselben Prüfungen wie jeder Zug, strikt kleinere Lücke. */
          if (!gefunden && !ende && luft && b.diff < 0) {
            const mnfLage = maxNachtFolgeLage(m && m.einstellungen ? m.einstellungen.maxNachtFolge : undefined);
            const fenster = Math.max(2, W, mnfLage.gueltig ? /** @type {number} */ (mnfLage.wert) : 0);
            const vonF = addDays(d, -fenster), bisF = addDays(d, fenster);
            const nah = [...eigene.values()].filter((e) => e.datum !== d && e.datum >= vonF && e.datum <= bisF && pVon.has(e.personId)
              && (!fehlQ || fehlQ.some((q) => qualGueltig(stand, pVon.get(e.personId), q, d))))
              .sort((x, y) => (x.datum < y.datum ? -1 : x.datum > y.datum ? 1 : String(x.personId) < String(y.personId) ? -1 : String(x.personId) > String(y.personId) ? 1 : 0));
            rep: for (const E of nah) {
              const p = pVon.get(E.personId);
              const daE = daVon.get(E.dienstId);
              if (!daE) continue;
              if (personTag(stand, p, d).dienstId) continue;
              const liste = uebernehmer(E.datum, daE);
              if (liste === null) { ende = true; break rep; }
              const kand = liste.filter((x) => x.id !== p.id && unter(x.id));
              if (!kand.length) continue;
              if (!taktHaelt(tageJe, p.id, d, E.datum)) continue;
              if (versuche++ >= KETTEN_VERSUCHE) { ende = true; break rep; }
              if (!leisten(9 * P + VERSUCHE, eigene.size + 1)) { ende = true; break rep; }
              const vorher = lueckeWert(stand, d) + lueckeWert(stand, E.datum);
              const jeP2 = { ...jeP, [p.id]: jeP[p.id] - 1 };
              const undo = ueberInPlace ? [] : null;
              let s1 = ueberInPlace ? trialSet(undo, p.id, E.datum, undefined) : setze(stand, p.id, E.datum, undefined);
              const schritte = [{ pid: p.id, d: E.datum }];
              const zurueck = (x) => { if (ueberInPlace) trialUndo(undo); else vorgabenPlanFortschreiben(ctx.vorgabenBudget, x, stand, schritte.map((c) => ({ personId: c.pid, tag: c.d }))); };
              const lst = (k) => leisten(k, eigene.size + 1), lstP = pbLeisten(eigene.size + 1);
              if (!einsetzbar(s1, p, d, da, jeP2, lst, lstP)) { zurueck(s1); continue; }
              s1 = ueberInPlace ? trialSet(undo, p.id, d, da.id) : setze(s1, p.id, d, da.id);
              schritte.push({ pid: p.id, d });
              jeP2[p.id] += 1;
              let q = null, n = 0;
              for (const x of kand) {
                if (n++ >= VERSUCHE) break;
                if (!taktHaelt(tageJe, x.id, E.datum, undefined) || !einsetzbar(s1, x, E.datum, daE, jeP2, lst, lstP)) continue;
                q = x; break;
              }
              if (!q) { zurueck(s1); continue; }
              s1 = ueberInPlace ? trialSet(undo, q.id, E.datum, daE.id) : setze(s1, q.id, E.datum, daE.id);
              schritte.push({ pid: q.id, d: E.datum });
              jeP2[q.id] = (jeP2[q.id] || 0) + 1;
              const schl = new Set([...eigene.keys()].filter((k) => k !== `${p.id}|${E.datum}`));
              schl.add(`${p.id}|${d}`); schl.add(`${q.id}|${E.datum}`);
              const sauber = !verdraengt(bestand, s1, d, schl) && !verdraengt(bestand, s1, E.datum, schl);
              const nachher = lueckeWert(s1, d) + lueckeWert(s1, E.datum);
              if (!sauber || nachher >= vorher) { zurueck(s1); continue; }
              stand = s1;
              Object.assign(jeP, jeP2);
              eigene.delete(`${p.id}|${E.datum}`);
              eigene.set(`${p.id}|${d}`, { personId: p.id, datum: d, dienstId: da.id, art: "verbessert" });
              eigene.set(`${q.id}|${E.datum}`, { personId: q.id, datum: E.datum, dienstId: daE.id, art: "verbessert" });
              kontoMit(p.id, E.dienstId, -1); kontoMit(p.id, da.id, 1); kontoMit(q.id, daE.id, 1);
              tageJe = eigeneTageJe(eigene);
              vergessen(d); vergessen(E.datum);
              behalten++; ketten++; gefunden = true;
              break rep;
            }
          }
          if (!gefunden) break;
        }
        if (ende) break;
        /* Stelle jetzt besetzt: ihr Grund entfällt. */
        if (gekappt.get(`${d}|${da.id}`) === "hoechstzahl") { const b = besetzung(stand, d)[da.id]; if (!stelleOffen(stand, d, da, b)) gekappt.delete(`${d}|${da.id}`); }
      }
      if (ende) break;
    }
    return { stand, eigene, jeP, gekappt, behalten, ketten, tausche, versuche, zurueckKonten };
  };

  /* ---------- 4. Ausgleichen (Verteilung, WP-I7 Teil 7; nachgelagert) ----------
     Nur wenn die Verteilung vollständig bewertet ist und eine Vorgabe überschritten wird. Ein Zug gibt eine EIGENE Nachteinteilung einer
     Person mit dem höchsten Wert einer überschrittenen Vorgabe an eine Person mit niedrigem Wert (derselbe Tag, derselbe Dienst):
     dieselbe Einsetzbarkeitsprüfung (Anheften, Abwesenheit, Befunde ab Achtung, Vorwärts/Planbefunde, Höchstzahl), dazu kein Soll- oder
     offener Vorgabenbefund bei der neuen Person, keine Verdrängung, Besetzung des Tags nicht schlechter, Summe der Überschreitungen
     strikt kleiner. Bestand und Angeheftetes werden nie verändert (nur eigene Einteilungen wechseln die Person). Höchstens `zuege`
     Versuche (Terminierung), Kosten je Versuch vorab angemeldet. Übernommen wird das Ergebnis nur, wenn die Nachprüfung besteht und
     der Rang nach der ganzen Rangfolge besser ist (Gesetz, Besetzung, Muss, Soll vor Verteilung). */
  const ausgleichen = (r0, summe0) => {
    let stand = r0.stand, summe = summe0;
    const eigene = new Map(r0.eigene), jeP = { ...r0.jeP };
    let behalten = 0, versuche = 0;
    let zaehl = nachtZaehlen(stand, vt);
    const lst = (k) => leisten(k, eigene.size + 1), lstP = pbLeisten(eigene.size + 1);
    aussen: while (versuche < zuege && summe > 1e-9) {
      const erg = verteilungBewerten(vt, zaehl);
      if (!erg.bewertet) break;
      const tageJe = sollModus ? eigeneTageJe(eigene) : null;
      const hoch = new Set(), tiefW = new Map();
      for (const r of erg.regeln) {
        if (r.status !== "verletzt" || !(r.ueberschreitung > 0)) continue;
        const max = Math.max(...r.personen.map((x) => x.wert));
        for (const x of r.personen) {
          if (x.wert === max) hoch.add(x.personId);
          else tiefW.set(x.personId, Math.min(tiefW.has(x.personId) ? tiefW.get(x.personId) : Infinity, x.wert));
        }
      }
      const tief = [...tiefW].filter(([id]) => !hoch.has(id)).sort((a, b) => (a[1] - b[1]) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([id]) => id);
      const kandE = [...eigene.values()].filter((e) => vt.nachtIds.has(e.dienstId) && hoch.has(String(e.personId)))
        .sort((a, b) => (a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : String(a.personId) < String(b.personId) ? -1 : String(a.personId) > String(b.personId) ? 1 : 0));
      let gefunden = false;
      for (const E of kandE) {
        for (const qid of tief) {
          if (versuche++ >= zuege) break aussen;
          if (!leisten(9 * P + 1, eigene.size + 1)) break aussen;
          const p = m.personen.find((x) => String(x.id) === String(E.personId)), q = m.personen.find((x) => String(x.id) === qid);
          const da = m.dienstarten.find((x) => x.id === E.dienstId), d = E.datum;
          if (!p || !q || !da) continue;
          if (tageJe && !taktHaelt(tageJe, q.id, d, undefined)) continue;   // Takt (Soll-Modus): wer übernimmt, bleibt im Takt
          const vorher = lueckeWert(stand, d);
          const jeP2 = { ...jeP, [p.id]: jeP[p.id] - 1 };
          let s1 = setze(stand, p.id, d, undefined);
          const schritte = [{ pid: p.id, d }];
          const zurueck = (x) => vorgabenPlanFortschreiben(ctx.vorgabenBudget, x, stand, schritte.map((c) => ({ personId: c.pid, tag: c.d })));
          if (!einsetzbar(s1, q, d, da, jeP2, lst, lstP)
            || hindernisBefunde(s1, q, d, da, pruefOpt).some((b) => b.regel === "vorgabeSoll" || b.regel === "vorgabeOffen")) { zurueck(s1); continue; }
          s1 = setze(s1, q.id, d, da.id);
          schritte.push({ pid: q.id, d });
          jeP2[q.id] = (jeP2[q.id] || 0) + 1;
          const schl = new Set([...eigene.keys()].filter((k) => k !== `${p.id}|${d}`));
          schl.add(`${q.id}|${d}`);
          const z2 = new Map(zaehl);
          nachtAm(stand, vt, d, z2, -1);
          nachtAm(s1, vt, d, z2, 1);
          const e2 = verteilungBewerten(vt, z2);
          if (!verdraengt(bestand, s1, d, schl) && lueckeWert(s1, d) <= vorher && e2.bewertet && e2.summe < summe - 1e-9) {
            stand = s1;
            Object.assign(jeP, jeP2);
            eigene.delete(`${p.id}|${d}`);
            eigene.set(`${q.id}|${d}`, { personId: q.id, datum: d, dienstId: da.id, art: "ausgleich" });
            zaehl = z2; summe = e2.summe; behalten++; gefunden = true;
            break;
          }
          zurueck(s1);
        }
        if (gefunden) break;
      }
      if (!gefunden) break;
    }
    return { stand, eigene, jeP, gekappt: r0.gekappt, behalten };
  };

  /* ---------- 5. Übergeben und Tauschen (WP-I7 Rest; nachgelagert) ----------
     Nur wenn nach dem Ausgleichen noch Überschreitungen der Verteilung oder nicht erfüllte, bewertbare Wünsche bleiben. Ein Zug ist
       - Übergabe: eine EIGENE Einteilung (Person p, Tag d, Dienst D) geht an eine Person q, die an d frei ist; oder
       - Tausch zweier Personen: zwei EIGENE Einteilungen (p an d1 in D1, q an d2 in D2; verschiedene Tage oder Dienste) wechseln die Personen,
         p übernimmt (d2, D2), q übernimmt (d1, D1) — die Besetzung beider Tage bleibt, nur die Personen wechseln.
     Gesucht wird nur für „unzufriedene“ Einteilungen: die Person hat an dem Tag einen nicht erfüllten Wunsch oder den höchsten Wert einer
     überschrittenen Verteilung (Nachtdienst). Vorab wird der Zug rechnerisch bewertet (Nachtzähler, Wunschwert der beiden Personen); nur
     ein strikt besserer Zug (Verteilung zuerst, dann Wunsch; Rangfolge) wird versucht — mit derselben Einsetzbarkeitsprüfung wie jeder
     andere Zug (Anheften, Abwesenheit, Befunde ab Achtung, Vorwärts/Planbefunde, Höchstzahl), dazu kein Soll- oder offener Vorgabenbefund bei
     einer neuen Zuordnung, keine Verdrängung von Bestandspersonen, Besetzung der Tage nicht schlechter. Danach wird der echte Stand neu
     bewertet und nur bei strikter Verbesserung behalten. Bestand und Angeheftetes werden nie verändert. Terminierung: höchstens `zuege`
     Versuche und TAUSCH_GRENZE.bewertungen Vorabbewertungen; Kosten vorab angemeldet (Vorabbewertung TAUSCH_KOSTEN, Versuch 9 P + 1 bzw.
     13 P + 1). Übernommen wird das Ergebnis nur, wenn die Nachprüfung besteht und der Rang in der ganzen Rangfolge besser ist. */
  const tauschen = (r0, w0, t0 = null) => {
    let stand = r0.stand;
    const eigene = new Map(r0.eigene), jeP = { ...r0.jeP };
    /* Wunsch aus Wunschvorgaben (wV) und aus Tageswünschen (wT); `wOn`: eines von beiden ist bewertet. Ohne Tageswunsch wie vorher. */
    const wV = !!(vw && w0 && w0.bewertet), wT = !!(tw && t0 && t0.bewertet);
    const wOn = wV || wT;
    let zaehl = vt ? nachtZaehlen(stand, vt) : null;
    const vBew = (z) => { if (!vt || !z) return null; const e = verteilungBewerten(vt, z); return e.bewertet ? e.summe : null; };
    let vSum = vBew(zaehl), wSum = wOn ? (wV ? w0.summe : 0) + (wT ? t0.summe : 0) : null;
    /** Wunschwert einer Person auf einem Stand: Wunschvorgaben (wunschPerson) und Tageswünsche zusammen; `je` bleibt der Teil der Vorgaben. */
    const LEER_V = { summe: 0, tage: new Set(), je: [] };
    const wunschWert = (s, pid, ueber, basis) => {
      const a = wV ? wunschPerson(vw, s, pid, ueber, basis) : LEER_V;
      if (!wT) return a;
      const b = tageswunschPerson(tw, s, pid, ueber);
      return b.tage.size ? { summe: a.summe + b.summe, tage: new Set([...a.tage, ...b.tage]), je: a.je } : a;
    };
    /** Wunschwert je Person (Summe, nicht erfüllte Tage) auf dem aktuellen Stand, bei Bedarf gerechnet. */
    const wp = new Map();
    const wpGet = (pid) => { let x = wp.get(pid); if (!x) { x = wunschWert(stand, pid); wp.set(pid, x); } return x; };
    /** Tage mit einem nicht erfüllten Tageswunsch „möchte“ und die Personen dazu (auf dem aktuellen Stand; nur mit Tageswünschen). */
    const moechteOffen = () => {
      const x = new Map();
      if (wT) for (const [pid, e] of tw.je) for (const d of wpGet(pid).tage) if (e.tage.get(d) === "moechte") { const l = x.get(d); if (l) l.push(pid); else x.set(d, [pid]); }
      return x;
    };
    /** Vorgaben mit bewertbarem Wunsch: Obergrenze der Baukasten-Aufrufe je Vorabbewertung (zwei Personen). */
    const nWunsch = wV ? vw.regeln.filter((r) => !r.status).length : 0;
    const kosten = TAUSCH_KOSTEN + 2 * nWunsch;
    const rechnungenStart = vw ? vw.rechnungen : 0;
    let abgebrochen = false;
    const rechGrenze = o.tauschRechnungen === undefined ? TAUSCH_GRENZE.rechnungen : o.tauschRechnungen;
    const pMap = new Map(m.personen.map((x) => [String(x.id), x]));
    const daMap = new Map(m.dienstarten.map((x) => [String(x.id), x]));
    /* Wer übernehmen darf: nur Personen im Schichtdienst (wie ersatzVorschlaege; Leitung, Planung, Betriebsrat nie). Reihenfolge fair und
       deterministisch wie die Ersatzsuche: niedrigeres Stundenkonto, seltener eingesprungen, dann Kennung — nicht allein nach Kennung. */
    const kto = (x) => (ctx.konten.has(x.id) && ctx.konten.get(x.id) !== null ? ctx.konten.get(x.id) : 0);
    const alle = m.personen.filter((x) => x.imSchichtdienst !== false).sort((a, b) => (kto(a) - kto(b)) || ((ctx.einspruenge[a.id] || 0) - (ctx.einspruenge[b.id] || 0))
      || (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0));
    const faer = new Map(alle.map((x, i) => [String(x.id), i]));
    const sortE = (a, b) => (a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : String(a.personId) < String(b.personId) ? -1 : String(a.personId) > String(b.personId) ? 1 : 0);
    const lst = (k) => leisten(k, eigene.size + 1), lstP = (k) => pbLeisten(eigene.size + 1)(k);
    /** Strikt besser in der Rangfolge Verteilung, Wunsch (nicht bewertet entscheidet nichts). */
    const besser = (v2, w2) => {
      if (v2 !== null && vSum !== null && Math.abs(v2 - vSum) > 1e-9) return v2 < vSum;
      return wOn && w2 !== null && w2 < wSum - 1e-9;
    };
    let versuche = 0, bewertungen = 0, behalten = 0;
    const moechteVersucht = new Set();
    aussen: for (;;) {
      if (versuche >= zuege) break;
      /* Personen mit dem höchsten Wert einer überschrittenen Verteilung. */
      const hoch = new Set();
      if (vt && vSum !== null && vSum > 1e-9) {
        for (const r of verteilungBewerten(vt, zaehl).regeln) {
          if (r.status !== "verletzt" || !(r.ueberschreitung > 0)) continue;
          const max = Math.max(...r.personen.map((x) => x.wert));
          for (const x of r.personen) if (x.wert === max) hoch.add(x.personId);
        }
      }
      const tageJe = sollModus ? eigeneTageJe(eigene) : null;
      const alleE = [...eigene.values()].sort(sortE);
      /* Tageswunsch „möchte“ nicht erfüllt: eine eigene Einteilung desselben Tags kann an die Person gehen, die arbeiten möchte (nur Übergabe an sie). */
      const mOffen = moechteOffen();
      const unzufrieden = (e) => (vt && hoch.has(String(e.personId)) && vt.nachtIds.has(e.dienstId)) || (wOn && wpGet(String(e.personId)).tage.has(e.datum));
      const kandE = alleE.filter((e) => unzufrieden(e) || mOffen.has(e.datum));
      let gefunden = false;
      for (const E of kandE) {
        const p = pMap.get(String(E.personId)), daE = daMap.get(String(E.dienstId)), d1 = E.datum;
        if (!p || !daE) continue;
        const kandidaten = [];
        const nurMoechte = !unzufrieden(E);
        if (nurMoechte) { for (const qid of mOffen.get(d1) || []) if (qid !== String(p.id) && faer.has(qid)) kandidaten.push({ q: pMap.get(qid), E2: null }); }
        else for (const q of alle) if (String(q.id) !== String(p.id)) kandidaten.push({ q, E2: null });
        const tausche = nurMoechte ? [] : alleE.filter((E2) => String(E2.personId) !== String(p.id) && faer.has(String(E2.personId)) && !(E2.datum === d1 && String(E2.dienstId) === String(E.dienstId)))
          .sort((a, b) => (faer.get(String(a.personId)) - faer.get(String(b.personId))) || sortE(a, b));
        for (const E2 of tausche) kandidaten.push({ q: pMap.get(String(E2.personId)), E2 });
        for (const { q, E2 } of kandidaten) {
          if (!q) continue;
          const d2 = E2 ? E2.datum : d1;
          const daQ = E2 ? daMap.get(String(E2.dienstId)) : null;
          if (E2 && !daQ) continue;
          /* Vorab (ohne Aufwand): wer übernimmt, ist am Tag frei (beim Tausch am selben Tag ist es der getauschte Dienst). */
          if (!E2 && personTag(stand, q, d1).dienstId) continue;
          if (E2 && d2 !== d1 && (personTag(stand, q, d1).dienstId || personTag(stand, p, d2).dienstId)) continue;
          if (bewertungen >= TAUSCH_GRENZE.bewertungen) break aussen;
          /* Harte Grenze der Rechenarbeit (Baukasten-Aufrufe, ohne Uhr): überschritten ⇒ der ganze Schritt entfällt, Ergebnis wie ohne Tauschen. */
          if (vw && vw.rechnungen - rechnungenStart > rechGrenze) { abgebrochen = true; break aussen; }
          if (!leisten(kosten, eigene.size + 1)) break aussen;
          bewertungen++;
          const pid = String(p.id), qid = String(q.id);
          let v2 = vSum;
          if (vt && vSum !== null) {
            const z2 = new Map(zaehl);
            const add = (id, dv) => z2.set(id, (z2.get(id) || 0) + dv);
            if (vt.nachtIds.has(E.dienstId)) { add(pid, -1); add(qid, 1); }
            if (E2 && vt.nachtIds.has(E2.dienstId)) { add(qid, -1); add(pid, 1); }
            v2 = vBew(z2);
          }
          let w2 = wSum;
          if (wOn) {
            const up = new Map([[d1, null]]), uq = new Map();
            if (E2) { up.set(d2, E2.dienstId); uq.set(d2, null); }
            uq.set(d1, E.dienstId);
            w2 = wSum - wpGet(pid).summe - wpGet(qid).summe + wunschWert(stand, pid, up, wpGet(pid)).summe + wunschWert(stand, qid, uq, wpGet(qid)).summe;
          }
          if (!besser(v2, w2)) continue;
          /* Übergabe nur wegen „möchte“: ein gescheiterter Versuch wird in diesem Schritt nicht wiederholt (sonst verbrauchte derselbe Zug nach
             jedem behaltenen Zug erneut einen Versuch). */
          if (nurMoechte) { const k = `${pid}|${d1}|${qid}`; if (moechteVersucht.has(k)) continue; moechteVersucht.add(k); }
          /* Takt (Soll-Modus): wer einen Tag übernimmt, bleibt im Takt (Übergabe: q bekommt d1; Tausch: q gibt dafür d2 ab, p bekommt d2 für d1). */
          if (tageJe && !(taktHaelt(tageJe, q.id, d1, E2 ? d2 : undefined) && (!E2 || taktHaelt(tageJe, p.id, d2, d1)))) continue;

          if (versuche++ >= zuege) break aussen;
          if (!leisten((E2 ? 13 : 9) * P + 1, eigene.size + 1)) break aussen;
          const tage2 = d2 !== d1 ? [d1, d2] : [d1];
          const vorher = tage2.reduce((a, t) => a + lueckeWert(stand, t), 0);
          const jeP2 = { ...jeP, [p.id]: jeP[p.id] - 1 };
          let s1 = setze(stand, p.id, d1, undefined);
          const schritte = [{ pid: p.id, d: d1 }];
          if (E2) { jeP2[q.id] = (jeP2[q.id] || 0) - 1; s1 = setze(s1, q.id, d2, undefined); schritte.push({ pid: q.id, d: d2 }); }
          const zurueck = (x) => vorgabenPlanFortschreiben(ctx.vorgabenBudget, x, stand, schritte.map((c) => ({ personId: c.pid, tag: c.d })));
          const neu = (wer, d, da) => einsetzbar(s1, wer, d, da, jeP2, lst, lstP)
            && !hindernisBefunde(s1, wer, d, da, pruefOpt).some((b) => b.regel === "vorgabeSoll" || b.regel === "vorgabeOffen");
          if (E2) {
            if (!neu(p, d2, daQ)) { zurueck(s1); continue; }
            s1 = setze(s1, p.id, d2, daQ.id); schritte.push({ pid: p.id, d: d2 }); jeP2[p.id] += 1;
          }
          if (!neu(q, d1, daE)) { zurueck(s1); continue; }
          s1 = setze(s1, q.id, d1, daE.id); schritte.push({ pid: q.id, d: d1 }); jeP2[q.id] = (jeP2[q.id] || 0) + 1;
          const schl = new Set([...eigene.keys()].filter((k) => k !== `${p.id}|${d1}` && !(E2 && k === `${q.id}|${d2}`)));
          schl.add(`${q.id}|${d1}`); if (E2) schl.add(`${p.id}|${d2}`);
          const sauber = tage2.every((t) => !verdraengt(bestand, s1, t, schl));
          const nachher = tage2.reduce((a, t) => a + lueckeWert(s1, t), 0);
          if (!sauber || nachher > vorher) { zurueck(s1); continue; }
          /* Echte Bewertung des neuen Stands (nicht die rechnerische Vorabbewertung). */
          let z3 = zaehl, v3 = vSum;
          if (vt && vSum !== null) { z3 = new Map(zaehl); for (const t of tage2) { nachtAm(stand, vt, t, z3, -1); nachtAm(s1, vt, t, z3, 1); } v3 = vBew(z3); }
          let w3 = wSum, wa = null, wb = null;
          if (wOn) { wa = wunschWert(s1, pid); wb = wunschWert(s1, qid); w3 = wSum - wpGet(pid).summe - wpGet(qid).summe + wa.summe + wb.summe; }
          if (!besser(v3, w3)) { zurueck(s1); continue; }
          stand = s1;
          Object.assign(jeP, jeP2);
          eigene.delete(`${p.id}|${d1}`);
          if (E2) eigene.delete(`${q.id}|${d2}`);
          eigene.set(`${q.id}|${d1}`, { personId: q.id, datum: d1, dienstId: daE.id, art: E2 ? "tausch" : "ausgleich" });
          if (E2) eigene.set(`${p.id}|${d2}`, { personId: p.id, datum: d2, dienstId: daQ.id, art: "tausch" });
          zaehl = z3; vSum = v3; wSum = w3;
          if (wOn) { wp.set(pid, wa); wp.set(qid, wb); }
          behalten++; gefunden = true;
          break;
        }
        if (gefunden) break;
      }
      if (!gefunden) break;
    }
    /* Harte Grenze überschritten: nichts davon gilt, der Plan bleibt wie vor dem Schritt. */
    if (abgebrochen) return { stand: r0.stand, eigene: r0.eigene, jeP: r0.jeP, gekappt: r0.gekappt, behalten: 0, abgebrochen: true };
    return { stand, eigene, jeP, gekappt: r0.gekappt, behalten, abgebrochen: false };
  };

  melden("aufbauen");
  const aufgebaut = aufbauen();
  melden("pruefen");
  const bk = bewerten(aufgebaut);
  if (!bk.durch) return { ...leer(m, ym, "nachpruefung", "Nachprüfung des Aufbaus nicht bestanden", startwert), aufwand: { grenze, verbraucht: grenze - A.rest, ausgeschoepft: A.ausgeschoepft || PB.ausgeschoepft, planbefund: { grenze: pbGrenze, verbraucht: pbGrenze - PB.rest, ausgeschoepft: PB.ausgeschoepft } } };
  let ergebnis = aufgebaut, bewertung = bk, verbessert = 0;
  const gezielt = { ketten: 0, tausche: 0, versuche: 0, uebernommen: false };
  /* Gezieltes Umbesetzen (Soll-Modus): nur übernommen, wenn die Nachprüfung besteht und der Rang in der ganzen Rangfolge besser ist. */
  if (sollModus && zuege > 0 && aufgebaut.eigene.size && nochOffen(bk)) {
    melden("verbessern");
    const g = umbesetzenGezielt(aufgebaut);
    Object.assign(gezielt, { ketten: g.ketten, tausche: g.tausche, versuche: g.versuche });
    if (g.behalten > 0) {
      const bg = bewerten(g);
      if (bg.durch && rangVergleich(bg.rang, bk.rang, gewichteAktiv) < 0) { ergebnis = g; bewertung = bg; verbessert = g.behalten; gezielt.uebernommen = true; }
      else g.zurueckKonten();
    }
  }
  if (zuege > 0 && ergebnis.eigene.size && nochOffen(bewertung)) {
    melden("verbessern");
    const v = verbessern(ergebnis);
    if (v.behalten > 0) {
      const bv = bewerten(v);
      if (bv.durch && rangVergleich(bv.rang, bewertung.rang, gewichteAktiv) < 0) { ergebnis = v; bewertung = bv; verbessert += v.behalten; }
    }
  }
  /* Deterministischer Rückfall-Aufbau ohne Blockzwang / im Einzeldurchgang (nur Soll-Modus, nur bei grundsätzlich lösbarer
     Kapazität und verbleibenden offenen Stellen — nie bei unbewertbarem fehlendem maxNachtFolge):
     Verhindert, dass synchronisierte 4-Nacht-Blöcke, 1/6-Runden oder relKto-Sättigung knappe Fachkräfte erschöpfen,
     während ein regelkonformer Vorwärts-Umlauf (F→S→N→frei) 100 % löst. Übernommen nur bei bestandener Nachprüfung
     und streng besserem Rang. */
  const nachtGrenzeFehlt = !maxNachtFolgeLage(m && m.einstellungen ? m.einstellungen.maxNachtFolge : undefined).gueltig;
  const folgeGrenzeFehlt = !mfLage.gueltig;
  const nurUnbewertbareNacht = nachtGrenzeFehlt && bewertung.offen.length > 0 && bewertung.offen.every((x) => x.grund === "nachtfolge");
  const kapazitaetMoeglich = !kapazitaet || kapazitaet.fehltVorher <= kapazitaet.hoechstens;
  if (sollModus && zuege > 0 && bloecke && nochOffen(bewertung) && kapazitaetMoeglich && !folgeGrenzeFehlt && !nurUnbewertbareNacht && P <= 100 && A.rest > reserve(ergebnis.eigene.size) * 4) {
    let besteKonten = new Map(ctx.konten), besteMedian = ctx.median;
    const altLaeufe = [[false, false], [false, true]];
    const vorherQualFair = qualFairAn;
    qualFairAn = true;
    try {
      for (const [bOpt, eOpt] of altLaeufe) {
        if (!nochOffen(bewertung)) break;
        if (A.rest <= reserve(ergebnis.eigene.size) * 3) break;
        for (const p of m.personen) {
          const k = kontoPrognose(m, p, ym);
          ctx.konten.set(p.id, k);
        }
        if (hoechstJe.size) {
          const dl = angeboten.filter((x) => !x.rufbereitschaft).map((x) => dauerVon.get(x.id)).filter((h) => h > 0);
          const mittel = dl.length ? dl.reduce((a, b) => a + b, 0) / dl.length : 0;
          const vorMonat = new Map();
          const sollIst = [];
          for (const p of m.personen) {
            let soll = null, ist = null;
            try { soll = sollStunden(m, p, ym); ist = /** @type {any} */ (istStunden(m, p, ym)).gesamt; } catch { soll = null; }
            if (mittel > 0 && typeof soll === "number" && Number.isFinite(soll) && soll >= 0 && typeof ist === "number" && Number.isFinite(ist)) {
              sollIst.push({ p, soll, ist });
              const k = ctx.konten.get(p.id);
              if (k !== null && k !== undefined) vorMonat.set(p.id, k - (ist - soll));
            }
          }
          const vw = [...vorMonat.values()].sort((a, b) => a - b), medVor = vw.length ? vw[Math.floor(vw.length / 2)] : 0;
          for (const { p, soll, ist } of sollIst) {
            const fk = kontoFaktor.get(p.id) || 1;
            const vor = vorMonat.has(p.id) ? Math.max(-2 * mittel, Math.min(2 * mittel, vorMonat.get(p.id) - medVor)) : 0;
            ctx.konten.set(p.id, (ist - soll) * fk + vor);
          }
        }
        { const w = [...ctx.konten.values()].filter((x) => x !== null).sort((a, b) => a - b); ctx.median = w.length ? w[Math.floor(w.length / 2)] : 0; }
        const alt0 = aufbauen(bOpt, eOpt);
        if (alt0.eigene.size && A.rest > reserve(alt0.eigene.size) && PB.rest > pbReserve(alt0.eigene.size)) {
          const ba0 = bewerten(alt0);
          let kandidat = alt0, bkand = ba0, kVerb = 0;
          if (ba0.durch && nochOffen(ba0) && A.rest > reserve(alt0.eigene.size) * 2 && PB.rest > pbReserve(alt0.eigene.size) * 2) {
            const ag = umbesetzenGezielt(alt0);
            if (ag.behalten > 0 && A.rest > reserve(ag.eigene.size) && PB.rest > pbReserve(ag.eigene.size)) {
              const bag = bewerten(ag);
              if (bag.durch && rangVergleich(bag.rang, ba0.rang, gewichteAktiv) < 0) { kandidat = ag; bkand = bag; kVerb = ag.behalten; }
              else ag.zurueckKonten();
            }
          }
          if (bkand.durch && rangVergleich(bkand.rang, bewertung.rang, gewichteAktiv) < 0) {
            ergebnis = kandidat; bewertung = bkand; verbessert += kVerb;
            besteKonten = new Map(ctx.konten); besteMedian = ctx.median;
            continue;
          }
        }
        ctx.konten = new Map(besteKonten); ctx.median = besteMedian;
      }
    } finally {
      qualFairAn = vorherQualFair;
    }
  }
  /* Ausgleichen (Teil 7): nur übernommen, wenn die Nachprüfung besteht und der Rang in der ganzen Rangfolge besser ist. */
  let ausgeglichen = 0;
  if (vt && zuege > 0 && ergebnis.eigene.size && bewertung.rang.verteilung !== null && bewertung.rang.verteilung > 0) {
    melden("ausgleichen");
    const a = ausgleichen(ergebnis, bewertung.rang.verteilung);
    if (a.behalten > 0) {
      const ba = bewerten(a);
      if (ba.durch && rangVergleich(ba.rang, bewertung.rang, gewichteAktiv) < 0) { ergebnis = a; bewertung = ba; ausgeglichen = a.behalten; }
    }
  }
  /* Übergeben und Tauschen (WP-I7 Rest): nur wenn nach dem Ausgleichen noch eine Überschreitung der Verteilung oder ein nicht erfüllter,
     bewertbarer Wunsch bleibt; übernommen nur bei bestandener Nachprüfung und strikt besserem Rang. */
  let getauscht = 0, tauschAbbruch = false;
  const vOffen = bewertung.rang.verteilung !== null && bewertung.rang.verteilung > 0;
  const wOffen = !!(((bewertung.wunsch && bewertung.wunsch.bewertet) || (tw && bewertung.tageswunsch && bewertung.tageswunsch.bewertet)) && bewertung.rang.wunsch > 0);
  if (zuege > 0 && o.tauschen !== false && ergebnis.eigene.size && (vOffen || wOffen)) {
    melden("ausgleichen");
    const t = tauschen(ergebnis, bewertung.wunsch, bewertung.tageswunsch);
    tauschAbbruch = t.abgebrochen === true;
    if (t.behalten > 0) {
      const bt = bewerten(t);
      if (bt.durch && rangVergleich(bt.rang, bewertung.rang, gewichteAktiv) < 0) { ergebnis = t; bewertung = bt; getauscht = t.behalten; }
    }
  }
  /* Diagnose (nur Prüfungen und Messung, wie `fortschritt` ohne Wirkung auf das Ergebnis): Überhang über den Takt je Person nach dem Aufbau
     und im Ergebnis, dazu die Zahl der Züge, die am Takt scheiterten. */
  if (sollModus && typeof o.diagnose === "function") {
    const je = (r) => { const t = eigeneTageJe(r.eigene), x = {}; for (const [pid, l] of t) { const u = taktUeberhang(pid, l); if (u > 0) x[pid] = u; } return x; };
    try { o.diagnose({ takt: { aufbau: je(aufgebaut), ergebnis: je(ergebnis), abgelehnt: taktAbgelehnt }, gezielt: { ...gezielt } }); } catch { /* nur Anzeige */ }
  }
  const daSortIdx = new Map(m.dienstarten.map((x, idx) => [x.id, idx]));
  const gesetzt = [...ergebnis.eigene.values()].sort((a, b) => (a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : 0)
    || (daSortIdx.get(a.dienstId) ?? -1) - (daSortIdx.get(b.dienstId) ?? -1)
    || (String(a.personId) < String(b.personId) ? -1 : String(a.personId) > String(b.personId) ? 1 : 0));
  /* Einheitenmodus: Tageszuordnung der Springerdienste (planer-einheit.mjs Regel 3a) — die Einheit, deren Lücke der Springer füllt, als
     eigene Liste `tageszuordnungen` (Reihenfolge wie `gesetzt`; die Form der Einträge in `gesetzt` bleibt). Ohne Springerdienst mit
     Zuordnung und ohne Einheitenbedarf fehlt das Feld: das Ergebnis ist dann byteweise wie bisher. */
  const springerZu = eAn ? springerZuordnen(m, qInfo, ER, ergebnis.stand, gesetzt) : null;
  const tageszuordnungen = springerZu && springerZu.size
    ? gesetzt.filter((g) => springerZu.has(`${g.personId}|${g.datum}`)).map((g) => ({ personId: g.personId, datum: g.datum, einheitId: springerZu.get(`${g.personId}|${g.datum}`) })) : null;
  /* Ursache offener Stellen ohne Grund (WP-I7 Teil 5, Betreiberentscheidung 26.11.: unerfüllbares Muss ⇒ Stelle offen + Ursache, nie eine
     Einteilung mit Muss-Verletzung): lueckenUrsache (WP-I8, Kennungen und Zahlen, keine Person) auf dem fertigen Stand, nach dem Planen
     (ohne Wirkung auf den Plan). Ein Budget für alle Stellen (luckenursache: höchstens 400 Personenprüfungen) und ein eigenes Budget der
     Vorgaben; reicht es nicht oder sind Vorgaben nicht vollständig geprüft (auch ungültig beschriebene Muss-Vorgaben), heißt die Ursache
     „unvollstaendig“ — nie eine erfundene. */
  /* Aktive Vorgaben, die im Plan nicht wirken (nie stilles Weglassen): Regelart nur im Testlauf (Grenz-, Besetzungs-, Paarregel), Zeitraum über
     der Grenze, Wunsch-Stärke in einer anderen Regelart. Verteilungs- und Wunschregel bewertet der Planer selbst (Rang). Kennungen, keine Texte. */
  const nichtImPlan = [];
  for (const v of [...aktiveVorgaben(m.vorgaben)].sort((a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0))) {
    if (v.regelart === "verteilungsregel" || v.regelart === "wunschregel") continue;
    let grund = null;
    if (v.staerke === "wunsch") grund = "wunsch_regelart";
    else {
      let wirkt = false;
      try { wirkt = vorgabePlanwirkung(v, { aggregate: !!ctx.vorgabenBudget.aggregat, pause: false }).wirkt; } catch { wirkt = false; }
      if (!wirkt) grund = !VORGABEN_PLANARTEN.includes(v.regelart) ? "regelart_nur_testlauf" : ueberlangGueltig(v) ? "zeitraum_zu_lang" : "nicht_auswertbar";
    }
    if (grund) nichtImPlan.push({ vorgabeId: String(v.id), regelart: String(v.regelart), staerke: String(v.staerke), grund });
  }
  const ursBudget = budgetNeu(), ursVorgaben = neuesVorgabenBudget(vorgabenAufwand, { aggregate: o.aggregate === true });
  const offenMitUrsache = bewertung.offen.map((/** @type {any} */ x) => {
    if (x.grund) return x;
    /* Fachkraftquote: fehlt bei voller Kopfzahl nur sie, gibt es keine Ursache der Regelprüfung (die Stelle ist „besetzt“). Grund: die Höchstzahl,
       wenn jede zulässige Fachkraft sie erreicht hat (Soll-Modus, wie unten), sonst die Quote selbst. */
    if (x.quoteFehlt === true && !x.fehlt && !x.qualFehlt) {
      if (sollModus && Number.isInteger(ursBudget.rest) && ursBudget.rest >= P) {
        ursBudget.rest -= P;
        const info = qInfo.get(x.dienstId);
        const frei = info ? ersatzVorschlaege(ergebnis.stand, x.datum, x.dienstId, { ...ctx, vorgabenBudget: ursVorgaben }).filter((k) => k.moeglich && istFachkraftQuote(m, k.person, info)) : [];
        if (frei.length && frei.every((k) => (ergebnis.jeP[k.person.id] || 0) >= hoechst(k.person.id))) return { ...x, grund: "hoechstzahl" };
      }
      return { ...x, grund: "fachkraftquote" };
    }
    /** @type {any} */
    const r = lueckenUrsache(ergebnis.stand, x.datum, x.dienstId, { budget: ursBudget, vorgabenBudget: ursVorgaben, nurSchichtdienst: true });
    if (!r || r.ok === false) return { ...x, ursache: "unvollstaendig", regeln: [] };
    /* Soll-Modus: „ohne Regelhindernis besetzbar“ stimmt nicht, wenn jede dieser Personen ihre Höchstzahl erreicht hat (etwa nach einem
       Umbesetzen, das eine Person an diesem Tag frei gemacht hat) — dann ist die Höchstzahl der Grund. Dieselbe Ersatzsuche wie im Aufbau,
       im Budget der Ursachen angemeldet (reicht es nicht, bleibt die Ursache stehen). */
    if (sollModus && r.ursache === "direktMoeglich" && Number.isInteger(ursBudget.rest) && ursBudget.rest >= P) {
      ursBudget.rest -= P;
      const bx = besetzung(ergebnis.stand, x.datum)[x.dienstId];
      const fq = bx.diff >= 0 && bx.qualFehlt ? bx.qual.filter((q) => !q.ok).map((q) => q.qid) : null;
      const frei = ersatzVorschlaege(ergebnis.stand, x.datum, x.dienstId, { ...ctx, vorgabenBudget: ursVorgaben })
        .filter((k) => k.moeglich && (!fq || fq.some((q) => qualGueltig(ergebnis.stand, k.person, q, x.datum))));
      if (frei.length && frei.every((k) => (ergebnis.jeP[k.person.id] || 0) >= hoechst(k.person.id))) return { ...x, grund: "hoechstzahl" };
    }
    return { ...x, ursache: r.ursache, regeln: r.kleinste ? [...r.kleinste.regeln] : [], ...(r.vorgabenUnvollstaendig ? { vorgabenUnvollstaendig: true } : {}) };
  });
  /* Unvollständige Ursachen (Budget, Vorgaben nicht vollständig geprüft) bleiben sichtbar: Zahl im Ergebnis, nie still. */
  const ursachenUnvollstaendig = offenMitUrsache.filter((x) => x.ursache === "unvollstaendig" || x.vorgabenUnvollstaendig).length;
  /* Abschnittsweise Planung (PR #809): Höchstzahl der Einteilungen erreicht und Stellen offen ⇒ ausdrücklich ein Teilvorschlag; nach
     der Übernahme setzt der nächste Vorschlag auf dem übernommenen Stand auf. Ohne Kappung fehlen die Felder (Ergebnis byteweise wie bisher). */
  const kappeErreicht = gesetzt.length >= teilHoechst && offenMitUrsache.length > 0;
  const abschnittAus = kappeErreicht ? { teilvorschlag: true, fortsetzungMoeglich: true, abschnitt: { einheitenGeplant: 0, einheitenGesamt: 1, einheitenOffen: 1, einteilungen: gesetzt.length } } : {};
  return { status: "ok", grund: null, ym, startwert, gesetzt, offen: offenMitUrsache, ursachenUnvollstaendig, angeheftet: [...anh.aktiv].filter((k) => k.slice(-10, -3) === ym).length, abweichungen: ergebnis.stand.abweichungen,
    rang: bewertung.rang, nichtBewertet: nichtBewertetAus(bewertung.rang, bewertung.wunsch, bewertung.tageswunsch), verteilung: bewertung.verteilung ? { ...bewertung.verteilung, ausgeglichen } : null,
    ...(bewertung.wunsch ? { wunsch: bewertung.wunsch } : {}), ...(bewertung.tageswunsch ? { tageswunsch: bewertung.tageswunsch } : {}), ...(getauscht ? { getauscht } : {}), ...(tauschAbbruch ? { tauschAbbruch: "rechenaufwand" } : {}),...(nichtImPlan.length ? { vorgabenNichtImPlan: nichtImPlan } : {}), ...(kapazitaet ? { kapazitaet } : {}), ...(mehrarbeitAus ? { mehrarbeit: mehrarbeitAus } : {}),
    /* Bedarf je Einheit (nur im Einheitenmodus): Konto der Einheiten vor dem Vorschlag (soweit der Bestand gerechnet ist) und mit ihm — nur Zahlen. */
    ...(bewertung.einheiten ? { einheiten: { ...(einheitenVorher ? { vorher: einheitenVorher } : {}), nachher: bewertung.einheiten } } : {}), ...(tageszuordnungen ? { tageszuordnungen } : {}),
    ...(gewichteAktiv ? { gewichte: gewichteAktiv } : {}),
    aufwand: { grenze, verbraucht: grenze - A.rest, ausgeschoepft: A.ausgeschoepft || PB.ausgeschoepft, planbefund: { grenze: pbGrenze, verbraucht: pbGrenze - PB.rest, ausgeschoepft: PB.ausgeschoepft } }, verbessert, ...abschnittAus };
}

/* ---------- Betriebsmodus (WP-I7 Teil 5, Betreiberentscheidung 26.11.) ----------
   AUS / Knopfdruck / automatisch je Betrieb. Vorgabe AUS, solange der Planer nicht freigegeben ist (PLANER_AN, AN seit 30.11.2026; false = Notschalter); nach der
   Freigabe ist Knopfdruck der Standard, automatisch nur, wenn die Leitung es ausdrücklich eingestellt hat (kiSteuerung.planerModus,
   Schreibweg und Rechte in ki-steuerung.mjs). Unlesbarer oder unbekannter Wert = AUS (fail closed).
   Betreiberentscheidung 27.11.: zusätzlich ein Schalter des Betriebs — seit WP-I7 Teil 6 (Betreiberentscheidung 27.11., Trennung von
   den Funktionen mit Modellaufrufen) der EIGENE Planer-Schalter `kiSteuerung.planerSchalter` (nur die Leitung schaltet), nicht mehr F13
   „Planvorschlag“ (bleibt nur die KI-Erklärfunktion; F13 an allein gibt nichts frei, F13 aus sperrt den Planer nicht). Vorrangig die
   globalen Schutzschalter: PLANER_AN, Pause, Hauptschalter, Frage nach der Mitbestimmungsvertretung (kiPlanerEntscheidung, dieselben
   Voraussetzungen wie intelligenceEntscheidung). */

/** Feld der Intelligence-Steuerung, dessen Schalter den Planer im Betrieb freigibt (WP-I7 Teil 6; vorher F13). */
export const PLANER_SCHALTER = KI_PLANER_SCHALTER;

/**
 * Der im Betrieb wirksame Modus.
 * @param {any} einstellungen @param {boolean} [freigegeben] Freigabe des Planers (Vorgabe PLANER_AN; Prüfungen geben ausdrücklich frei)
 * @returns {"aus" | "knopfdruck" | "automatisch"}
 */
export function planerModusWirksam(einstellungen, freigegeben = PLANER_AN) {
  if (freigegeben !== true) return "aus";
  let s;
  /* Unlesbarer Stand der ganzen Steuerung (kein einfaches Objekt, Review #595 B-1): AUS, nicht „nicht vorhanden“. */
  try { if (kiSteuerungUnlesbar(einstellungen)) return "aus"; s = kiSteuerungLesen(einstellungen); } catch { return "aus"; }
  /* Pause, Hauptschalter, Mitbestimmungsfrage, Planer-Schalter des Betriebs: fehlt eines oder ist es unlesbar, AUS. */
  if (kiPlanerEntscheidung(einstellungen) !== "OK") return "aus";
  if (s && s.planerModusUngueltig) return "aus";
  if (!s || !s.planerModus) return "knopfdruck";
  const w = s.planerModus.modus;
  return w === "knopfdruck" || w === "automatisch" ? w : "aus";
}

/**
 * Äußerer Einstieg des Planers je Betrieb: Modus, KI-Pause, Planungsreife (WP-I6), dann planeVorschlag. Ein nicht planungsreifer Betrieb
 * bekommt keinen Vorschlag (auch keinen teilweisen, der vollständig wirken könnte), sondern den Status „nicht_planungsreif“ mit den
 * fehlenden Voraussetzungen (Punkt und Text der Prüfliste, ohne Personenkennungen). Im Modus Knopfdruck rechnet nur `knopf: true`
 * (die Planung hat „Vorschlag erstellen“ gedrückt); sonst Status „wartet“.
 * @param {any} m @param {string} ym
 * @param {{ knopf?: boolean, heute?: string, freigabe?: boolean } & Record<string, any>} [opt] übrige Optionen wie planeVorschlag
 */
/** Prüft, ob blockierende Reifelücken lokal begrenzt sind und ein zulässiger Teilplan erstellt werden darf (§ 4.6).
 *  Globale Sperren (Zeitraum/Freigabe, fehlende Dienstarten/Zeiten, fehlender Bedarf, gar kein Personal) blockieren immer. */
function teilplanVorbereiten(m, reife) {
  const fehlt = reife && Array.isArray(reife.luecken) ? reife.luecken.filter((l) => !l.hinweis) : [];
  if (!fehlt.length) return null;
  const ausPersonen = new Set();
  const ausAbwesenheiten = new Set();
  const ausVorgaben = new Set();
  const personVon = new Map((Array.isArray(m.personen) ? m.personen : []).filter((p) => p && p.id !== undefined && p.id !== null).map((p) => [String(p.id), p]));
  const nachIdListe = (arr) => {
    const map = new Map();
    for (let i = 0; i < arr.length; i++) {
      const e = arr[i];
      const key = String(e && e.id !== undefined ? e.id : `#${i}`);
      const bucket = map.get(key);
      if (bucket) bucket.push(e);
      else map.set(key, [e]);
    }
    return map;
  };
  const abwListe = Array.isArray(m.abwesenheiten) ? m.abwesenheiten : [];
  const abwVonId = nachIdListe(abwListe);
  const vorgListe = Array.isArray(m.vorgaben) ? m.vorgaben : [];
  const vorgVonId = nachIdListe(vorgListe);
  const qualKatalog = new Set((Array.isArray(m.qualifikationen) ? m.qualifikationen : []).filter((q) => q && typeof q.id === "string" && q.id.trim()).map((q) => q.id));
  const verlangtQual = (Array.isArray(m.dienstarten) ? m.dienstarten : []).some((d) => d && d.mindestQual && typeof d.mindestQual === "object" && Object.values(d.mindestQual).some((n) => Number(n) > 0));
  const personQualKaputt = (p) => {
    if (!p) return false;
    const pq = p.qualifikationen;
    if (pq === undefined || pq === null) return verlangtQual;
    if (!Array.isArray(pq)) return true;
    return pq.some((q) => typeof q !== "string" || !q.trim() || !qualKatalog.has(q));
  };
  for (const l of fehlt) {
    const ids = Array.isArray(l.ids) ? l.ids : [];
    if (l.punkt === "zeitraum" || l.punkt === "dienstarten" || l.punkt === "bedarf" || l.punkt === "schichtsystem" || l.punkt === "regeln") return null;
    if (l.punkt === "personal" || l.punkt === "vertragsstunden") {
      if (!ids.length) return null;
      for (const id of ids) ausPersonen.add(String(id));
      continue;
    }
    if (l.punkt === "qualifikationen") {
      if (!ids.length || l.ziel?.ansicht !== "personal" || l.personenbezogen !== true) return null;
      if (!ids.every((id) => personQualKaputt(personVon.get(String(id))))) return null;
      for (const id of ids) ausPersonen.add(String(id));
      continue;
    }
    if (l.punkt === "abwesenheiten") {
      if (!ids.length) return null;
      for (const id of ids) {
        const treffer = abwVonId.get(String(id));
        if (!treffer || treffer.length !== 1) return null;
        const a = treffer[0];
        if (!a || typeof a !== "object" || a.personId === undefined || a.personId === null || !personVon.has(String(a.personId))) return null;
        ausPersonen.add(String(a.personId));
        ausAbwesenheiten.add(String(id));
      }
      continue;
    }
    if (l.punkt === "vorgaben") {
      if (!ids.length) return null;
      for (const id of ids) {
        const treffer = vorgVonId.get(String(id));
        if (!treffer || treffer.length !== 1) return null;
        const v = treffer[0];
        if (!v || typeof v !== "object" || (v.staerke !== "wunsch" && v.staerke !== "soll")) return null;
        ausVorgaben.add(String(id));
      }
      continue;
    }
    return null;
  }
  const restPersonen = m.personen.filter((p) => p && !ausPersonen.has(String(p.id)));
  if (!restPersonen.length) return null;
  const zVon = reife && reife.zeitraum ? reife.zeitraum.von : null;
  const zBis = reife && reife.zeitraum ? reife.zeitraum.bis : null;
  const planbareRest = restPersonen.filter((p) => p.status !== "gesperrt" && p.imSchichtdienst !== false && p.eintritt !== null && p.eintritt !== ""
    && (!zVon || !p.austritt || p.austritt >= zVon) && (!zBis || !p.eintritt || p.eintritt <= zBis));
  for (const da of Array.isArray(m.dienstarten) ? m.dienstarten : []) {
    if (!da || !da.mindestQual || typeof da.mindestQual !== "object") continue;
    for (const [qid, k] of Object.entries(da.mindestQual)) {
      const bedarf = Number(k);
      if (!(bedarf > 0)) continue;
      if (!qualKatalog.has(qid)) return null;
      const traegerRest = planbareRest.filter((p) => Array.isArray(p.qualifikationen) && p.qualifikationen.includes(qid)).length;
      if (traegerRest < bedarf) return null;
    }
  }
  const mTeil = {
    ...m,
    personen: restPersonen,
    abwesenheiten: abwListe.filter((a, i) => a && !ausAbwesenheiten.has(String(a.id !== undefined ? a.id : `#${i}`))),
    vorgaben: Array.isArray(m.vorgaben) ? vorgListe.filter((v, i) => v && !ausVorgaben.has(String(v.id !== undefined ? v.id : `#${i}`))) : m.vorgaben,
  };
  return {
    mTeil,
    ausgeschlosseneIds: {
      personen: [...ausPersonen].sort(),
      abwesenheiten: [...ausAbwesenheiten].sort(),
      vorgaben: [...ausVorgaben].sort(),
    },
    voraussetzungen: fehlt.map((l) => ({ punkt: l.punkt, text: l.text })),
  };
}

/** Schlüssel des nicht aufzählbaren Felds einer Alternative mit ihrem vollen Planer-Ergebnis (nur im selben Faden lesbar). */
export const ALTERNATIVE_ERGEBNIS = Symbol.for("centric.planer.alternative.ergebnis");
/** Anzeigeschlüssel der Varianten (Plan 7.4: ausgewogen = der Vorschlag selbst, wunschnah, möglichst stabil) je Gewichtungsprofil. */
export const VARIANTEN_SCHLUESSEL = Object.freeze({ wunschfreundlich: "wunschnah", stabilitaet: "stabil" });
export const VARIANTE_BASIS = "ausgewogen";

/** Erzeugt bis zu 2 kompakte deterministische Alternativen mit alternativen weichen Gewichtungsprofilen (§ 4.6). */
function alternativenErzeugen(m, ym, rest, basisErgebnis) {
  const basisG = basisErgebnis.gewichte || PLANER_GEWICHTE_STANDARD;
  const profile = [
    { profil: "wunschfreundlich", startwert: ((basisErgebnis.startwert || 1) + 1) >>> 0, gewichte: { ...basisG, wunsch: 100, fairness: 50, stabilitaet: 30 } },
    { profil: "stabilitaet", startwert: ((basisErgebnis.startwert || 1) + 2) >>> 0, gewichte: { ...basisG, stabilitaet: 100, mehrarbeitScheu: 90, wunsch: 20 } },
  ];
  const aufwandAlt = Math.min(rest.aufwand === undefined ? PLANER_STANDARD.aufwand : rest.aufwand, 250000);
  const aus = [];
  for (const p of profile) {
    const rAlt = planeVorschlag(m, ym, { ...rest, alternativen: false, teilplan: false, freigabe: true, startwert: p.startwert, aufwand: aufwandAlt, gewichte: p.gewichte });
    if (rAlt.status !== "ok") continue;
    const eintrag = {
      profil: p.profil,
      startwert: rAlt.startwert,
      gesetztAnzahl: Array.isArray(rAlt.gesetzt) ? rAlt.gesetzt.length : 0,
      offenAnzahl: Array.isArray(rAlt.offen) ? rAlt.offen.length : 0,
      rang: rAlt.rang,
      nichtBewertet: rAlt.nichtBewertet,
      gewichte: p.gewichte,
    };
    /* Das volle Ergebnis der Variante (für ihren Erfüllungsbericht, 54-F13 Variantenvergleich) hängt nicht sichtbar am Eintrag:
       nicht aufzählbar, damit Vergleiche, JSON und die Übertragung aus dem Faden nur die Zählwerte sehen. */
    Object.defineProperty(eintrag, ALTERNATIVE_ERGEBNIS, { value: rAlt, enumerable: false });
    aus.push(eintrag);
  }
  return aus;
}

/** @param {any} m @param {string} ym @param {Record<string, any>} [opt] */
export function planerEinstieg(m, ym, opt = {}) {
  const o = opt && typeof opt === "object" ? opt : {};
  const startwert = o.startwert === undefined ? PLANER_STANDARD.startwert : o.startwert;
  const fehler = eingabeFehler(m, ym, o);
  if (fehler) return { ...leer(m, ym, "ungueltig", fehler, startwert), modus: "aus" };
  const freigegeben = PLANER_AN || o.freigabe === true;
  if (!freigegeben) return { ...leer(m, ym, "aus", "Planer nicht freigeschaltet", startwert), modus: "aus" };
  /* Vorrangig die globalen Schutzschalter des Betriebs (Pause, auch unlesbar; Hauptschalter; Mitbestimmungsfrage), dann der Planer-Schalter. */
  let pause = true;
  try { pause = kiPauseAktiv(m.einstellungen); } catch { pause = true; }
  const code = pause ? "KI_PAUSIERT" : kiPlanerEntscheidung(m.einstellungen);
  if (code === "KI_PAUSIERT") return { ...leer(m, ym, "pausiert", "Intelligence pausiert", startwert), modus: "aus" };
  if (code !== "OK") return { ...leer(m, ym, "aus", "Planer im Betrieb nicht freigeschaltet (Hauptschalter, Frage nach der Vertretung oder Schalter des Planers)", startwert), modus: "aus" };
  const modus = planerModusWirksam(m.einstellungen, true);
  if (modus === "aus") return { ...leer(m, ym, "aus", "Planer im Betrieb aus", startwert), modus };
  const [y, mo] = ym.split("-").map(Number);
  const zeitraum = { von: `${ym}-01`, bis: `${ym}-${pad(dim_(y, mo - 1))}` };
  let reife = null;
  try { reife = planungsreife(m, { ...zeitraum, heute: typeof o.heute === "string" ? o.heute : undefined }); } catch { reife = null; }
  const e = vorschlagErlaubt(reife, modus, o.knopf === true);
  const { knopf: _k, heute: _h, heuteTag: _ht, teilplan: mitTeilplan, alternativen: mitAlternativen, ...rest } = o; // eslint-disable-line no-unused-vars
  if (!e.erlaubt) {
    if (e.grund === "wartet_auf_knopfdruck") return { ...leer(m, ym, "wartet", "Vorschlag nur auf Knopfdruck", startwert), modus };
    if (e.grund === "aus") return { ...leer(m, ym, "aus", "Planer im Betrieb aus", startwert), modus };
    const fehlt = reife && Array.isArray(reife.luecken) ? reife.luecken.filter((l) => !l.hinweis).map((l) => ({ punkt: l.punkt, text: l.text })) : [];
    /* P0-A (§ 4.6): Bestmöglicher zulässiger Teilplan statt Totalverweigerung bei lokal begrenzten Lücken. */
    if (mitTeilplan === true && reife && e.grund === "nicht_bereit") {
      const tp = teilplanVorbereiten(m, reife);
      if (tp) {
        const erg = planeVorschlag(tp.mTeil, ym, { ...rest, freigabe: true });
        if (erg.status === "ok") {
          const alt = mitAlternativen === true ? alternativenErzeugen(tp.mTeil, ym, rest, erg) : null;
          return { ...erg, status: "teilplan", teilplan: true, modus, ausgeschlosseneIds: tp.ausgeschlosseneIds, voraussetzungen: tp.voraussetzungen, ...(alt && alt.length ? { alternativen: alt } : {}) };
        }
      }
    }
    return { ...leer(m, ym, "nicht_planungsreif", "Betrieb für diesen Monat nicht planungsreif: kein Vorschlag", startwert), modus,
      voraussetzungen: fehlt.length ? fehlt : [{ punkt: "pruefung", text: "Die Planungsreife ließ sich nicht prüfen." }] };
  }
  const erg = planeVorschlag(m, ym, { ...rest, freigabe: true });
  if (mitAlternativen === true && erg.status === "ok") {
    const alt = alternativenErzeugen(m, ym, rest, erg);
    if (alt.length) return { ...erg, modus, alternativen: alt };
  }
  return { ...erg, modus };
}
