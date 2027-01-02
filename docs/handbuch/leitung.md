# Handbuch: Leitung

Rolle `leitung`. Alle Rechte des Betriebs ([Übersicht](README.md)) — alles aus dem [Handbuch Planung](planung.md),
dazu:

| Aufgabe | Wo / Weg |
|---|---|
| Betriebsdaten, Einheiten, Standorte, Dienstarten | „Verwaltung“ → „Betrieb“, „Dienstarten“ |
| Zugänge ausgeben und Rollen vergeben; Zugänge zurückziehen (laufende Sitzungen enden mit) | Verwaltung |
| Standortprüfung beim Stempeln ein- oder ausschalten (Vorgabe aus); Prüfmodus „Hinweis“ oder „verpflichtend“ (nur mit Bestätigung zu Datenschutz und Mitbestimmung) | Betriebseinstellungen |
| Einsatzorte (Kunde, Baustelle) anlegen; je Dienstart festlegen, worauf sich die Standortprüfung bezieht: Standort der Einheit, Einsatzort oder Außendienst (kein fester Ort) | Betriebseinstellungen, Dienstarten |
| Jugendschutz-Einstellung „mehrschichtig“ (§ 14 Abs. 2 Nr. 2 JArbSchG) | Betriebseinstellungen |
| Kosten des Betriebs sehen (Preisgrundlage, nur lesend) | Kostenanzeige |
| Sicherung des Betriebs anlegen | Einstellungen → „Sicherung anlegen“, „Vorher sichern“ |
| Zu einer Sicherung zurückgehen (nur Leitung; die Kundenrolle sieht die Liste) | Einstellungen → „Sicherungen“ → „Zurückspielen“, mit Bestätigung. Es wird nur der eigene Betrieb zurückgesetzt; Stempel mit Korrekturen, Protokoll und Vertragsangaben bleiben, Plan, Personen und Einstellungen gehen auf den Stand der Sicherung zurück. Der jetzige Stand wird vorher gesichert. Was genau bleibt und was nicht, steht im Dialog und in der [RESTORE-ANLEITUNG.md](../RESTORE-ANLEITUNG.md). Bei „nicht vollständig lesbar“ (503) ist Zurückspielen nicht möglich — den Betreiber verständigen (Abschnitt 4a „Unlesbare Datei“) |
| Vollausgabe (ganzer Betrieb als Datei), Sicherungsschlüssel für die Vollausgabe außer Haus anlegen und widerrufen | „Datenmitnahme“ |
| Datenschutz-Anfragen betroffener Personen beantworten | „Datenschutz“ (Auskunft nach Art. 15 DSGVO über `GET /api/auskunft`, WP-26; Löschlauf per Vorgabe auf `vorschau`) |

**Branchenmodule** („Verwaltung“ → „Betrieb“, Abschnitt „Branchenmodule“; Stand 2026-12-03; die Oberflächen der wirkenden Module stehen zusätzlich unter „Planen“ → „Branchenmodule“):

- Ein Modul ist verfügbar, wenn das Paket gebucht ist, und steht zunächst auf „aus“. Ein- und ausschalten kann nur die
  Leitung (Recht „Betrieb verwalten“); die Planung sieht den Stand, schaltet aber nicht.
- **Wachbuch und Objektbericht** sind mitbestimmungsrelevant (§ 87 Abs. 1 Nr. 6 BetrVG). Sie lassen sich nur mit einer
  dokumentierten Grundlage (z. B. Betriebsvereinbarung) und der Bestätigung einschalten, dass die Voraussetzungen der
  Mitbestimmung geklärt sind. Die Bestätigung ersetzt keine Mitbestimmung und keine Betriebsvereinbarung. Ohne sie wirkt
  das Modul nicht. Der Objektbericht wirkt außerdem nur zusammen mit „Objektbezogene Posten“, die Maschinenqualifikationen nur
  zusammen mit der Anlagenbindung.
- Wann und von wem geschaltet und bestätigt wurde, setzt der Server und hält es im Modulprotokoll fest.
- **Nach dem Ausschalten** bleiben die Daten des Moduls erhalten, sind nur lesbar und wirken nicht mehr auf Planung und
  Prüfungen. Mit dem Recht „Daten exportieren“ lassen sie sich als JSON-Datei herunterladen.
- **Löschlauf:** Moduldaten mit Personenbezug löscht er erst nach einer geprüften Aufbewahrungsregel, Wachbuch und
  Objektbericht vorerst gar nicht (es ist kein Fristtyp nach § 21 BewachV hinterlegt); die Vorschau zählt sie als
  „zurückgehalten“.
- **Datenschutz-Ausnahmeweg (Art. 16/17/18 DSGVO):** Für Anträge betroffener Personen löscht oder berichtigt die Leitung
  bei einem ausgeschalteten Modul genau die ausgewählten Datensätze (Grund als Kategorie, optional ein Aktenzeichen ohne
  Namen, mit Bestätigungsschritt). Manche Datensätze sind nur löschbar. Den Weg gibt es für Module mit eigenen Daten
  (Posten, Wachbuch, Bereichsplan, Pflegequalifikationen, Bereitschaftsdienst, Funktionsdienste, Rotationen). Der Vorgang
  wird ohne Personenbezug protokolliert und bleibt auch nach dem Zurückspielen einer Sicherung wirksam.

Mitteilungen über bestätigte Rechtsverstöße erzeugt der Server an die Leitung.

## Funktionen seit 17.12.2026

Stand 17.12.2026 (Produktion; Nachweise `docs/acc45/PRODUKTIV-SCHALTER-1217.md`, `docs/acc45/PRODUKTIV-SCHALTER-LOHN-1217.md`). Rolle: Leitung. Zusätzlich zu den Funktionen im [Handbuch Planung](planung.md) (Wer kann einspringen?, Änderungen im Plan, Plan-Nachtrag, Erfüllungsbericht mit Wünschen, Hinweise auf Abruf, Hinweis Jugendschutz):

| Funktion | Menüpfad | Was sie tut |
|---|---|---|
| Freigabemodell mit Entwurf | Verwaltung > Einstellungen, Abschnitt „Freigabemodell mit Entwurf“ | Drei Schritte, jeweils mit zweitem Faktor: (1) Mitbestimmungsnachweis erfassen, (2) Modell für den Betrieb einschalten (mit eigens genannter Rechtsgrundlage), (3) bestehende Monate migrieren (erst Trockenlauf, dann Bestätigung). Danach laufen Änderungen zuerst in den Entwurf und werden mit einer Prüfung veröffentlicht; Beschäftigte sehen nur den veröffentlichten Plan. Rückweg binnen 14 Tagen. Die Karte ersetzt weder eine rechtliche Prüfung noch die Beteiligung der Vertretung |
| Monatsklärung der Lohnzeilen | Prüfung > Abrechnungsdaten > Reiter „Stempelbefunde“, Zeile „Klärung der Lohnzeilen“ | Nur für abgeschlossene Monate und nur, wenn der Server einen Anlass feststellt: Klärungsvorgang eröffnen, Vermerke anfügen (je 20 bis 500 Zeichen), mit „geklärt“ oder „nicht klärbar“ schließen. Der Vorgang dokumentiert nur; Stunden, Zeilen und Export bleiben unverändert |
| Lohnarten und Zuschläge pflegen | Prüfung > Abrechnungsdaten > Reiter „Lohnausgabe“ (Karte „Lohnarten des Betriebs“) und „Zuschläge“ | Lohnarten und Zuschlagsregeln mit Quelle (Pflicht), Gültigkeit und Änderungsverlauf bearbeiten; für Lohnart 1200 (Mehrarbeit) „Kontostand“ (Vorgabe) oder „Zuwachs“ wählen. Der Abschluss friert die Wahl ein. Die Lohnausgabe bleibt vorläufig und ersetzt keine Prüfung durch die Lohnstelle |
| Zuschlagsbasis | Prüfung > Abrechnungsdaten > „Lohnausgabe“, Karte „Zuschlagsbasis“ | Je Zuschlagsart Anwesenheit (Vorgabe), Arbeitszeit (Pause anteilig, Annahme wird genannt) oder Tarif (nur mit Quelle und Fundstelle) |
| Probelauf einer internen Vorgabe | Verwaltung > Einstellungen > Interne Vorgaben | Zeigt für einen Monat, was die Vorgabe im Plan melden würde (Zählwerte und Tage, keine Personen); ändert nichts |
| Altplan prüfen | Heute > Lagebild, Karte „Altplan prüfen“ | Tabelle einfügen, Vorschau von Zuordnung, Unterschieden und Konflikten; nichts wird übernommen, der Text bleibt im Arbeitsspeicher |
| Art der Vertretung | Verwaltung > Betrieb, Karte „Art der Vertretung“ | Betriebsrat, Personalrat oder Mitarbeitervertretung festlegen; die Texte der Anwendung folgen. Nur Anzeige, Rechte und Preis bleiben |
| Zuständigkeit der Vertretung vorbereiten | Team > Personal (persönlich als Leitung) | Inventur der Zugänge der Vertretung ohne Person und Festlegung der Zuständigkeit vorab; ändert keine wirksamen Rechte |

Hinweis zum Plan-Nachtrag: Informieren Sie Ihre Planung vorab, dass Änderungen an vergangenen Tagen eine Begründung brauchen. Fragen zu Aufbewahrung des Nachtragsprotokolls und zur Mitbestimmung klärt der Betrieb selbst.

Die öffentliche Registrierung und der öffentliche Selbststart sind weiterhin geschlossen; dass die Schalter für personengebundene Codes gesetzt sind, ändert daran nichts. Weitere Personen laden Sie unter Team > Personal > Einladungen ein.

## Was Sie sehen — und was nicht

- Wie Planung den ganzen eigenen Betrieb, dazu die Preisgrundlage (Tarif, Preisgestaltung) zur Kostenanzeige.
- **Vollausgabe der Leitung:** eigener Betrieb nach Exportkatalog — ohne Notfallkontakt, Bank-, Steuer- und Lohnangaben.
  **Mit Sicherungsschlüssel** enthält sie diese zusätzlich (für die Sicherung außer Haus) — Schlüssel entsprechend
  verwahren. Ein Sicherungsschlüssel gilt nur, solange die Person, die ihn angelegt hat, Leitung dieses Betriebs ist:
  Wird ihr Zugang oder Konto gesperrt, scheidet sie aus, wird sie herabgestuft, ändert sie ihr Passwort oder wird die
  Sicherheit ihres Kontos zurückgesetzt, endet der Schlüssel **dauerhaft** — auch eine spätere Entsperrung oder ein
  zurückgespielter früherer Stand bringt ihn nicht zurück. Automatische Sicherungen, die so einen Schlüssel benutzen,
  fallen dann aus: Das Skript bekommt „401 Sicherungsschlüssel widerrufen“ mit dem Grund (bei `curl -f` ein Fehlercode
  ungleich 0), und die Liste zeigt den Schlüssel unter „Widerrufene Schlüssel“. Lege dann einen neuen an und trage ihn in
  der Sicherung ein. Neue Schlüssel gelten standardmäßig **90 Tage**, höchstens ein Jahr (die längere Laufzeit wählst du
  ausdrücklich), und es gibt höchstens **fünf aktive Schlüssel** je Betrieb; beim sechsten musst du erst einen widerrufen.
  Es wird nichts automatisch gelöscht. Eine Leitung legt einen neuen Schlüssel an. Das Abmelden der Person beendet
  ihn nicht. In der Datenmitnahme steht beim Schlüssel, wer ihn angelegt hat; „verwaist“ heißt: er gilt nicht mehr.
  Spielt der Betreiber die Daten aus einer Sicherung zurück (vollständige Wiederherstellung), gelten **alle**
  früheren Sicherungsschlüssel nicht mehr (Grund „Daten wiederhergestellt“). Lege danach neue an und stelle die
  Sicherung kontrolliert um: neuen Schlüssel eintragen, einen Lauf prüfen, dann den alten Eintrag entfernen.
- **Nicht:** übriger Vertrag und Rechnungen (Betreiber), andere Betriebe.

Einzelheiten: [RECHTEMATRIX.md](../../RECHTEMATRIX.md), Spalten LT, VA-LT, VA-SK und Abschnitt 2.
