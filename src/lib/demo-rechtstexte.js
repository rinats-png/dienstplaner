/* ==========================================================================
   VORLÄUFIGE DEMOTEXTE FÜR DIE DEMO-REGISTRIERUNG (Betreiberauftrag 18.12.2026, Paket B1)

   Wer sich im Demo-Betrieb ein Konto anlegt, sieht diese beiden kurzen Texte und nimmt sie an. Sie sind AUSDRÜCKLICH
   vorläufig: kein Vertragstext, keine Rechtsberatung, nicht rechtsverbindlich; die finale Fassung folgt nach der
   rechtlichen Prüfung. Sie behaupten nichts, was die Anwendung nicht tut, und nennen keine Firmen-, Register- oder
   Anschriftsangaben (die gibt es erst mit der Rechtsfreigabe). Die einzige Kontaktangabe ist die öffentliche Adresse
   des Projekts.

   Sie ersetzen die Rechtstexte aus rechtliches/*.md NICHT: Diese bleiben Entwürfe (Status ENTWURF), und die Freigabe
   eines echten Stands (FREIGEGEBENER_STAND in server/lib/einwilligung.mjs) bleibt allein Sache des Betreibers.

   Der Stand besteht aus der Revision und einer Prüfsumme (SHA-256, erste acht Hexzeichen) über die zwei Texte in der
   Reihenfolge von DEMO_TEXTE (je Text: Kennung, Zeilenumbruch, Text, Zeilenumbruch). Wer einen Text ändert, muss die
   Prüfsumme nachziehen und damit einen neuen Stand erzeugen; pruefungen/demo-registrierung.test.js rechnet nach und
   vergleicht mit DEMO_STAND in server/lib/einwilligung.mjs (der Server importiert nichts aus src/).
   ========================================================================== */

/** Kontakt des Projekts (öffentlich, Repository und Website). */
export const DEMO_KONTAKT = "info@centric-dienstplanung.de";

export const DEMO_HINWEIS = "Vorläufiger Demotext, keine Rechtsberatung, nicht rechtsverbindlich; die finale Fassung folgt.";

const NUTZUNG = `# Demo-Nutzungsbedingungen (vorläufig)

**${DEMO_HINWEIS}**

## Was das ist

Mit diesem Konto probierst du CENTRIC in einem Demo-Betrieb aus. Das Demo-Konto ist kostenlos. Es kommt kein Vertrag zustande, es wird nichts gebucht und nichts berechnet.

## Was du bekommst

- ein Demo-Konto und einen Demo-Betrieb, in dem du die Leitung bist,
- 30 Tage zum Ausprobieren. Danach werden die Zugänge gesperrt. Der Demo-Betrieb bleibt noch 90 Tage gespeichert und wird danach gelöscht,
- ein Konto, das du nicht bestätigst, wird nach 7 Tagen gelöscht.

## Bitte nur Beispieldaten

Trage im Demo-Betrieb nur erfundene Beispieldaten ein. Gib keine echten Daten von Beschäftigten oder anderen Personen ein. Der Demo-Betrieb ist nicht für den echten Dienstplanbetrieb gedacht.

## Keine Zusagen

Die Demo kann sich ändern, zurückgesetzt oder beendet werden. Es gibt keine Zusage zu Verfügbarkeit, Aufbewahrung oder Ergebnissen. Rechtliche Prüfungen der Anwendung (zum Beispiel zur Arbeitszeit) sind eine Demonstration und ersetzen keine Beratung.

## Fragen

Schreib an ${DEMO_KONTAKT}.
`;

const DATENSCHUTZ = `# Datenschutz bei der Demo (vorläufig)

**${DEMO_HINWEIS}**

## Welche Angaben gespeichert werden

- deine E-Mail-Adresse, dein Vor- und Nachname und der Name deines Demo-Betriebs,
- die Branche, die du für den Demo-Betrieb wählst,
- dein Passwort, nur in geschützter Form (nicht lesbar),
- der Nachweis deiner Zustimmung: Stand dieses Textes und Zeitpunkt,
- die Angaben, die du im Demo-Betrieb selbst einträgst.

## Wofür und auf welcher Grundlage

Nur, um dir das Demo-Konto und den Demo-Betrieb bereitzustellen. An die angegebene E-Mail-Adresse geht eine Nachricht mit dem Bestätigungslink; dafür wird der eingerichtete E-Mail-Versand des Betreibers genutzt. Ist kein E-Mail-Versand eingerichtet, kann die Registrierung nicht abgeschlossen werden und die Seite sagt das. Vorläufige Rechtsgrundlage: Art. 6 Abs. 1 lit. b DSGVO (vorvertragliche Maßnahme / Bereitstellung der angeforderten Demo) bzw. Art. 6 Abs. 1 lit. f DSGVO (Missbrauchsschutz und Betrieb).

## Empfänger

Der Betrieb und der E-Mail-Versand erfolgen über IONOS SE (EU-Hosting und SMTP-Postfach). Es werden keine Daten an Werbenetzwerke oder KI-Anbieter übermittelt.

## Wie lange

Unbestätigte Konten werden nach 7 Tagen gelöscht. Ein Demo-Betrieb ist 30 Tage nutzbar, bleibt danach 90 Tage gespeichert und wird dann gelöscht.

## Deine Rechte

Du hast Rechte auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Datenübertragbarkeit und Widerspruch (Art. 15, 16, 17, 18, 20 und 21 DSGVO): ${DEMO_KONTAKT}. Zudem besteht ein Beschwerderecht bei einer Datenschutz-Aufsichtsbehörde (Art. 77 DSGVO). Angaben zum Anbieter stehen im Impressum: https://centric-dienstplanung.de/impressum.html. Die vollständigen, finalen Datenschutzangaben folgen mit der endgültigen Fassung.
`;

/** Die Texte in der Reihenfolge der Prüfsumme. `text` ist Markdown wie in src/rechtstexte.jsx (markdown()). */
export const DEMO_TEXTE = Object.freeze([
  Object.freeze({ id: "demo-nutzung", titel: "Demo-Nutzungsbedingungen", text: NUTZUNG }),
  Object.freeze({ id: "demo-datenschutz", titel: "Datenschutz bei der Demo", text: DATENSCHUTZ }),
]);

export const DEMO_REVISION = "DEMO-2";
/** Die ersten acht Hexzeichen der SHA-256-Prüfsumme der zwei Texte. */
export const DEMO_PRUEFSUMME = "3ee5b2d3";
/** Der Stand, dem die Oberfläche im Demo-Betrieb zustimmen lässt (Gleichlauf mit DEMO_STAND in server/lib/einwilligung.mjs). */
export const DEMO_STAND = `${DEMO_REVISION}-${DEMO_PRUEFSUMME}`;
/** Diese Texte müssen angenommen werden (Gleichlauf mit DEMO_RECHTSTEXTE_PFLICHT im Server). */
export const DEMO_PFLICHT = Object.freeze(["demo-nutzung", "demo-datenschutz"]);
