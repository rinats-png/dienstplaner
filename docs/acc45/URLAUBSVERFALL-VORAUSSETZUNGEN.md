# Urlaubsverfall: Stand und Voraussetzungen (Stabilisierung, 15.12.2026)

Sachliche Beschreibung des Ist-Stands im Code (Stand `stabil/p0-2026-12-14`, Nachtrag 17.12.2026). Keine Rechtsberatung. Die
Feststellung eines Verfalls ist seit der Betreiberfreigabe vom 17.12.2026 eingeschaltet (Konstante `VERFALL_FESTSTELLUNG_AN = true`), aber nur
für die Leitung, je Posten ausdrücklich und nur nach der serverseitigen Prüfung der Voraussetzungen (Abschnitt 3); die Rechtsprüfung
durch eine Kanzlei steht aus und wird hier nicht behauptet.

## 1. Was heute geschieht

- CENTRIC lässt keinen Urlaub automatisch verfallen. Es gibt keinen Lauf, der Urlaubstage entfernt, kürzt oder löscht.
- Die Feststellung eines Verfalls (Ereignis `verfall`) ist seit 17.12.2026 eingeschaltet: `VERFALL_FESTSTELLUNG_AN = true` in
  `server/lib/urlaubskonto.mjs` (Konstante, kein Umgebungsschalter). Der Endpunkt `POST /api/urlaubskonto` nimmt sie nur von der
  Leitung an und nur, wenn `verfallPruefen` der Rechnung sie zulässt (Abschnitt 3); sonst 409 und der Anspruch bleibt erhalten.
  Ein festgestellter Verfall ist über ein Storno mit Grund aufhebbar (Tests: `pruefungen/urlaubskonto-server.test.js`). Nichts verfällt
  automatisch: es gibt weiter keinen Lauf, der Feststellungen setzt.
- Die Urlaubsfristen-Rechnung (`server/lib/urlaubsfristen.mjs`) ist rein: Sie zeigt je Anspruchsjahr und Anspruchsart den Rest,
  den Übertrag und nur, ab wann ein Verfall möglich wäre und was dafür fehlt (`verfallReif`, `naechsteFrist`, `pruefen`).
  Sie bucht, löscht und versendet nichts.
- Ein Betrieb führt Fristen nur, wenn die Leitung `einstellungen.urlaubsfristen` (mit erstem Fristenjahr `ab`) gesetzt hat.
  Ohne diese Einstellung gibt es kein Fristenkonto.

## 2. Die Hinweis-Modi (nur Erinnerung, kein Verfall)

`server/lib/resturlaub-hinweise.mjs` und `src/app/oeffnen.js`: Die Einstellung `resturlaubHinweise` (nur mit Recht
`org.edit`) kennt `bestaetigung` (Vorgabe, auch bei fehlender oder ungültiger Angabe), `automatisch` und `aus`. Sie steuert
ausschließlich, ob die Mitteilung „Urlaubstage offen“ an die Person nach Klick, beim Öffnen oder gar nicht erzeugt wird.
Der Server sichert: bei `aus` keine neue Mitteilung, höchstens eine je Person und Jahr, kein Versand aus Demo- und
Prüfbetrieben. Die Mitteilung enthält den Satz, dass CENTRIC keinen Urlaub automatisch verfallen lässt. Ein Modus ist
kein Verfallsschalter, und eine versendete Mitteilung gilt nicht als Nachweis der Mitwirkung (siehe 3).

## 3. Voraussetzungen, die die Rechnung vor einem möglichen Verfall verlangt

Die Rechnung nennt einen Verfall erst als „möglich“ (`verfallReif`), wenn alle Punkte erfüllt und dokumentiert sind. Rechtsgrundlagen
laut Quelltextkommentar: § 7 Abs. 3 BUrlG, § 208 SGB IX, EuGH C-684/16, BAG 19.02.2019 (9 AZR 423/16), BAG 20.12.2022
(9 AZR 245/19, 9 AZR 401/19, 9 AZR 266/20), BAG 01.03.2022 (9 AZR 353/21). Die Auslegung ist nicht von CENTRIC geprüft.

1. Fristenführung eingeschaltet und das Anspruchsjahr liegt ab dem ersten Fristenjahr (`ab`).
2. Anspruchsart bekannt. Nicht zugeordneter Urlaub („unbestimmt“) wird wie gesetzlicher Urlaub behandelt und stets zur
   Prüfung gekennzeichnet. Tariflicher und vertraglicher Mehrurlaub folgt dem Gesetz, solange der Betrieb keine
   abweichende Regel mit Fundstelle (`regeln.tarif`/`regeln.vertrag`, 0 bis 24 Monate) hinterlegt hat.
3. Frist abgelaufen: gesetzlicher Urlaub 31.12. des Anspruchsjahres; mit dokumentiertem Übertragungsgrund (betrieblich oder
   persönlich) 31.03. des Folgejahres. Bei langandauernder Arbeitsunfähigkeit gilt die 15-Monats-Frist nur unter den
   Bedingungen der Quelle; die Rechnung stellt dort nie selbst einen Verfall fest.
4. Mitwirkung des Arbeitgebers, alles als Ereignis am Konto dokumentiert: Hinweis mit Fristende (Ereignis `hinweis`,
   Posten je Anspruchsjahr und -art), Aufforderung zur Inanspruchnahme und Belehrung über den Verfall (beide
   `true`), und die nachgewiesene Kenntnisnahme (Ereignis `kenntnisnahme`: App-Bestätigung der Person selbst, oder
   Unterschrift, Empfangsbestätigung, Zugangsnachweis mit Beschreibung). Ein Versand allein genügt nicht.
5. Rechtzeitigkeit: Von der Kenntnisnahme bis zum Fristende müssen die genannten Tage bei den Arbeitstagen je Woche
   noch nehmbar gewesen sein; die Arbeitstage je Woche müssen bekannt sein. Der Hinweis deckt nur die genannten Tage ab.
6. Keine offenen Prüfpunkte am Posten oder an der Person (zum Beispiel Austritt, Wiedereintritt, geänderte Arbeitstage,
   Mehr Urlaub eingetragen als Anspruch, ärztlich nachgewiesene Krankheit im Urlaub nach § 9 BUrlG).
7. Erst dann lässt `verfallPruefen` eine Feststellung zu (nur Leitung, mit Begründung, höchstens die abgedeckten Tage); der Server
   ruft diese Prüfung bei jeder Feststellung auf.

Austritt: Der Rest wird abgegolten (§ 7 Abs. 4 BUrlG), kein Verfall; die Rechnung kennzeichnet ihn zur Prüfung. Die
Verjährung ist eine Einrede und wird nie automatisch angewandt.

## 4. Offen und nicht Sache dieser Stabilisierung

- Die Freigabe der Verfallsfeststellung ist am 17.12.2026 erteilt (Betreiber); je Betrieb stellt die Leitung einen Verfall nur
  nach eigener Prüfung fest.
- Rechtsprüfung der Voraussetzungen 3 bis 6 und der Formulierung der Hinweise durch eine Kanzlei.
- Mitbestimmung (§ 87 Abs. 1 Nr. 5 BetrVG), abweichende tarifliche oder vertragliche Regeln und halbe Urlaubstage sind
  Sache des Betriebs und brauchen dessen dokumentierte Grundlage.
- Die Oberfläche stellt einen Verfall nie automatisch fest: Die Leitung wählt je Posten „Verfall feststellen“ (Karte „Resturlaub und Fristen“
  in der Personalakte, nur bei dokumentierten Voraussetzungen); Texte der Website und der Anwendung dürfen keinen automatischen Verfall
  zusagen.
