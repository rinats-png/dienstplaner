# Handbuch: Planung

Rolle `planer`. Rechte: alle außer Betriebsdaten verwalten (`org.edit`), Zugänge und Rollen vergeben
(`roles.assign`) und Kosten sehen (`billing.view`) ([Übersicht](README.md)).

## Was Sie tun können

| Aufgabe | Wo |
|---|---|
| Monatsplan aller Einheiten, Personaleinsatz, Jahresansicht, Bereitschaft, Sondereinsätze | „Planen“ |
| Schichtfolge bearbeiten, Dienstarten anlegen und ändern | „Schichtfolge“, „Dienstarten“ |
| Selbstplanungsrunden öffnen und übernehmen (mit Warndialog) | „Selbstplanung“ |
| Anträge aller Einheiten entscheiden, Abwesenheiten pflegen (auch für einen Tag aufheben) | „Anträge“ |
| Personal anlegen und bearbeiten: Qualifikationen, Nachweise, Kompetenzen, Einarbeitung, Beschäftigungsmodell | „Wer mitfährt“ |
| Prüfungen und Auswertungen: Prüfung, Untergrenzen, Lenkzeiten, Belastung, Planstand, Leistungsnachweis, Abrechnungsdaten | „Nachsehen“ |
| Betriebsprotokoll (im gelieferten Bestand enthalten) | — (Datenmitnahme und Vollausgabe sind der Leitung vorbehalten) |

**Branchenmodule** („Planen“ → „Branchenmodule“, sobald ein Modul im Betrieb wirkt; der Stand aller Module steht unter „Verwaltung“ → „Betrieb“): Die Planung sieht den Stand aller Module und arbeitet in den
eingeschalteten Modulen: Objekte, Posten und Einteilung auf Posten, Zuordnung zu Bereichen und deren Pflege, Einteilung in
Bereitschaft und Funktionsdienste, Anlagen, Maschinenkompetenzen, zweiter Abschnitt geteilter Dienste, Objektbericht.
Nur die Leitung pflegt Bereitschaftsstufen, Funktionsbereiche, Pflegeniveaus und Rotationen, schaltet Module ein und aus,
setzt betriebliche Regelwerte und führt den Datenschutz-Ausnahmeweg.

**Warnen statt sperren:** Ein Befund der Stufe „Achtung“ lässt sich mit Bestätigung übergehen; das erzeugt einen
unveränderlichen Eintrag im Bestätigungsprotokoll (wer, wann, Grundart) und — bei einem Rechtsverstoß — eine
Mitteilung an die Leitung. Sperrende Befunde lassen sich nicht bestätigen; der Server prüft jede neue Einteilung
selbst nach und weist ab, was hart sperrt. Einige Regeln (Ruhezeit unter 11 h, Einschränkungen, Qualifikationen je
Gerät) prüft bisher nur die Oberfläche.

## Funktionen seit 17.12.2026

Stand 17.12.2026 (Produktion; Nachweis `docs/acc45/PRODUKTIV-SCHALTER-1217.md`). Rolle: Planung, soweit nicht anders genannt; die Leitung hat dieselben Wege.

| Funktion | Menüpfad | Was sie tut |
|---|---|---|
| Wer kann einspringen? | Heute > Start, Karte „Wer kann einspringen?“ | Person und Tag nennen: die Karte zeigt gerechnet, wer den Dienst übernehmen könnte, mit Hindernis und Lösungswegen. Ein Vorschlag, keine Änderung; nichts wird eingeteilt. Erscheint nur, wenn der Betrieb die Funktion unter „Intelligence: Steuerung und Transparenz“ freigegeben hat (deterministisch, ohne LLM) |
| Änderungen im Plan | Heute > Start, Karte „Änderungen im Plan“ | Übersicht, was sich im gewählten Zeitraum am Plan geändert hat; „Gesehen“ merkt den gezeigten Stand. Ebenfalls je Betrieb freigegeben |
| Plan-Nachtrag | Planen > Monatsplan | Wer eine Einteilung vor gestern ändert, nennt im Dialog „Plan-Nachtrag“ je Zelle einen Grund; die Änderung steht im Nachtragsprotokoll des Betriebs. In abgeschlossenen Monaten geht es nur über die Korrekturrevision |
| Erfüllungsbericht mit Wünschen | Planen > Monatsplan > Planvorschlag | Der Bericht zeigt zusätzlich Wunschtage, Tausche und Vorgaben ohne Wirkung (nur Zählwerte; unter der Mindestgruppe keine Zahlen) |
| Hinweise auf Abruf | Heute > Lagebild, Karte „Hinweise auf Abruf“ | Frühwarnungen und Abschluss-Prüfliste auf Knopfdruck; das Wochenbriefing nur die Leitung. Ohne KI, nur lesend |
| Hinweis Jugendschutz | Planen > Monatsplan und Prüfung > Prüfung | Bei jugendlichen Personen weniger als 12 Stunden Freizeit zwischen zwei Diensten: Hinweis (Stufe Hinweis), keine Sperre. Eine Planungshilfe, keine rechtliche Bewertung |
| Historische Pläne analysieren | Team > Personal > „Personal importieren“, Art „Historischer Dienstplan“ | Erkennt wiederkehrende Muster; es wird nichts gespeichert oder übernommen |
| Zuschlagsbasis sehen | Prüfung > Abrechnungsdaten > „Lohnausgabe“ | Planung sieht die Zuschlagsbasis je Zuschlagsart; ändern kann sie nur die Leitung |
| Branchenmodule im Menü Planen | Planen > Branchenmodule | Die Moduloberflächen der im Betrieb wirkenden Module (Posten, Bereitschaft, Bereiche, Anlagen und weitere) an einer Stelle, ohne Weg über „Verwaltung“. Erscheint nur, wenn ein Modul wirkt; schalten kann nur die Leitung |
| Bereitschaft für einen Zeitraum | Planen > Branchenmodule > Bereitschaft, Feld „Bis“ | Derselbe Dienst für jeden Tag von „am Tag“ bis „Bis“ (höchstens 31 Tage). Die Maske nennt vorher die Zahl der Tage, die ersetzten Einträge und Tage, an denen die Person abwesend ist (Hinweis, keine Sperre) |
| Objektbericht für den Zeitraum ansehen | Planen > Branchenmodule > Objektbericht, „Vorschau für diesen Zeitraum“ | Zahlen je Posten (Soll, Ist, Fehlbestand, ungeklärte Dienstzeit) und Ereignisse nach Art für das gewählte Objekt, vor dem Herunterladen der CSV-Datei; keine Namen, kein Freitext |

**Freigabemodell mit Entwurf:** Die Funktion ist im System freigegeben, wirkt aber je Betrieb erst, wenn die Leitung sie einschaltet (siehe [Handbuch Leitung](leitung.md)). Solange das nicht geschehen ist, ändert sich am Planen nichts.

## Was Sie sehen — und was nicht

- Den ganzen eigenen Betrieb: Personendaten für den Plan, Kontakt (Telefon, Anschrift, E-Mail), Gesundheits- und
  Schutzmerkmale, Konten, Zeiten und Stempel (Ortsurteil ohne Koordinaten), Nachrichten, Notrufe, Dienstbuch,
  Übergaben, Notizen, Lohnarten.
- **Nicht:** Notfallkontakt, Bank-, Steuer-, Sozialversicherungs- und Lohnangaben, frühere Anmeldeadressen
  (nur Vollausgabe mit Sicherungsschlüssel), Preisgrundlage und Vertrag des Betriebs, andere Betriebe.

Einzelheiten: [RECHTEMATRIX.md](../../RECHTEMATRIX.md), Spalte PL.
