# Handbuch: Betriebsrat

Rolle `betriebsrat`. Rechte: Pläne sehen (eigener, Einheit, alle) und Personalliste sehen — **nur lesend**; Ändern,
Entscheiden und Zuweisen sind für diese Rolle ausgeschlossen ([Übersicht](README.md)). Die Rechtetabelle der Oberfläche
nennt zusätzlich „Protokoll einsehen“ und „Daten exportieren“; beide haben im Integrationsstand keine Wirkung — das
Betriebsprotokoll liefert der Server dem Betriebsrat nicht, Datenmitnahme und Vollausgabe sind der Leitung vorbehalten
(Abweichung, Klärung in WP-27, siehe [Nachweis](../acc45/wp41-nachweis.md)).

## Was Sie tun können

- Pläne aller Einheiten und die Personalliste für den Plan einsehen.
- Kompetenznachweise einsehen.
- Das Bestätigungsprotokoll („Warnen statt sperren“) als **Zählwerte** je Monat, Regel und Stufe einsehen — ohne Namen,
  ohne Einträge, unter einer Gruppengröße von 3 nur „<3“.
- Im Schichtdienst: die **eigene** Arbeitszeit stempeln und die eigenen Stempelereignisse sehen.

**Branchenmodule** („Prüfung“ → „Branchenmodule“, nur wenn ein Paket mit Modulen gebucht ist; Stand 2026-12-03): je Modul
der Stand, wann und von wem geschaltet wurde, die Bestätigung der Mitbestimmung (§ 87 Abs. 1 Nr. 6 BetrVG) mit Zeitpunkt,
Person und Grundlage, dazu das Modulprotokoll, die neuesten Einträge zuerst. Nur lesen. Grund und Aktenzeichen eines
Datenschutz-Ausnahmewegs stehen dort nicht, nur Art und Anzahl der Datensätze.

## Funktionen seit 17.12.2026

- **Standardsicht:** Die Antwort für die Vertretung trägt das Kennzeichen `sichtStandard` (Vorbereitung der aggregierten Standardsicht). Es ändert weder Rechte noch Daten und ist nicht sichtbar.
- **Art der Vertretung:** Hat die Leitung unter Verwaltung > Betrieb die Art festgelegt (Betriebsrat, Personalrat, Mitarbeitervertretung), folgen die Texte der Anwendung. Kennung, Rechte und Preis bleiben.
- **Freigabemodell mit Entwurf:** Schaltet die Leitung es für den Betrieb ein, erfasst sie zuvor den Mitbestimmungsnachweis (Art der Vertretung, Vereinbarungen oder Begründung). Ob die Mitbestimmung nach § 87 Abs. 1 Nr. 6 BetrVG greift, ist nicht Sache dieser Beschreibung; eine rechtliche Freigabe wird nicht behauptet.

## Was Sie sehen — und was nicht

- **Nicht:** Kontaktdaten, Gesundheits- und Schutzmerkmale, Konten, personenbezogene Ist-Zeiten und Stempel anderer
  (auch keine personenbezogene Auswertung der eigenen Erfassung), Anträge, Nachrichten, Notrufe, Dienstbuch,
  Übergaben, Notizen, Selbstplanung, Bewerbungen.
- Abwesenheiten anderer nur als „abwesend“.
- Eine aggregierte Auswertung der Arbeitszeiten für den Betriebsrat ist ein offenes Thema.

Einzelheiten: [RECHTEMATRIX.md](../../RECHTEMATRIX.md), Spalte BR und Fußnoten 14, 21. Ob die Zählwerte der
Mitbestimmung genügen (und welche Mindestgröße), ist fachlich offen (Muster-Betriebsvereinbarung:
[MUSTER-BETRIEBSVEREINBARUNG.md](../intelligence/MUSTER-BETRIEBSVEREINBARUNG.md)).
