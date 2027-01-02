/* ==========================================================================
   HANDBUCHINHALT

   Vierundsiebzig Kilobyte Text, die beim ersten Laden der Anwendung
   mitkamen und in den allermeisten Sitzungen nie gebraucht wurden. Wer
   morgens seinen Dienstplan aufruft, liest kein Handbuch.

   Jetzt liegt der Inhalt in einer eigenen Datei und wird erst geholt, wenn
   jemand das Handbuch öffnet oder druckt. Für die Anwendung ändert sich
   nichts außer der Ladezeit.

   Eine Änderung war dafür nötig: Kapitel, die nur bei bestimmten
   Branchenpaketen erscheinen, trugen bisher `nurWenn: (m) => kann(m, …)`
   und hingen damit an einer Funktion aus App.jsx. Sie nennen ihre
   Voraussetzung jetzt als Liste von Merkmalen; ausgewertet wird sie dort,
   wo `kann` ohnehin zu Hause ist.
   ========================================================================== */

export const HANDBUCH = [
  /* ------------------------------------------------------------------ */
  {
    id: "start", titel: "Bevor es losgeht", dauer: "5 Minuten",
    einleitung: "Was du bereithalten solltest, damit die Einrichtung in einem Zug durchläuft.",
    abschnitte: [
      {
        titel: "Was du brauchst",
        text: "Die Einrichtung dauert je nach Betriebsgröße ein bis drei Stunden. Wer diese vier Dinge bereitliegen hat, ist in einem Zug durch.",
        schritte: [
          "Eine Liste aller Beschäftigten mit Name, Funktion und Wochenstunden — am besten als Tabelle aus der Lohnbuchhaltung.",
          "Den aktuellen Dienstplan, egal ob Excel, Papier oder Wandkalender. Er wird nicht eingelesen, aber du brauchst ihn zum Vergleichen.",
          "Die Antwort auf die Frage: Nach welchem Modell wird gearbeitet? Vier Gruppen im Wechsel? Fünf? Feste Schichten?",
          "Wer darf was? Wer plant, wer vertritt, wer sieht nur den eigenen Plan.",
        ],
        merke: "Die Liste der Beschäftigten ist der einzige Punkt, der wirklich Zeit kostet. Alles andere ist in Minuten erledigt.",
      },
      {
        titel: "Wie CENTRIC den Plan berechnet",
        text: "Das ist der wichtigste Unterschied zu anderen Programmen — und wer ihn versteht, versteht alles Weitere.",
        schritte: [
          "Andere Programme rollen einen Plan aus: Für jeden Tag und jede Person wird ein Eintrag gespeichert. Ein Jahr für achtzig Personen sind fast dreißigtausend Einträge.",
          "CENTRIC speichert stattdessen die Regel: den Zyklus und den Startpunkt jeder Gruppe. Daraus wird jeder Tag berechnet — vorwärts wie rückwärts, ohne Grenze.",
          "Gespeichert werden nur die Abweichungen von der Regel: wer einspringt, wer tauscht, wer fehlt.",
        ],
        merke: "Deshalb gibt es keine Jahresgrenze und keine Massenänderung, wenn das Modell wechselt. Du änderst die Regel, und der ganze Plan folgt.",
      },
    ],
  },

  /* ------------------------------------------------------------------ */
  {
    id: "betrieb", titel: "Schritt 1 — Den Betrieb einrichten", dauer: "15 Minuten",
    ziel: "betrieb",
    einleitung: "Standorte, Arbeitszeitregeln und Dienstarten. Alles Weitere rechnet mit diesen Werten.",
    abschnitte: [
      {
        titel: "Standorte anlegen",
        text: "Jeder Standort hat ein eigenes Bundesland. Das ist keine Formalie: Feiertage unterscheiden sich, und ein Feiertagszuschlag hängt daran.",
        schritte: [
          "Verwaltung → Betrieb öffnen.",
          "Für jeden Standort Bezeichnung, Bundesland und — wenn beim Stempeln geprüft werden soll — Breiten- und Längengrad sowie den Umkreis in Metern eintragen. „Aktuelle Position übernehmen\" setzt die Koordinate vor Ort.",
          "Der Umkreis gilt für die Standortprüfung beim Stempeln (25 bis 5000 m; 200 Meter sind ein guter Anfang — bei großen Werksgeländen mehr). Die Prüfung selbst schaltet die Organisationsleitung ein; Vorgabe ist aus.",
          "Eine von „Aktuelle Position übernehmen“ gesetzte Koordinate bleibt als „noch nicht bestätigt“ markiert, bis „Koordinate bestätigen“ gedrückt ist (die Prüfung beim Stempeln wartet darauf nicht); ist die Messung ungenauer als 100 m, warnt CENTRIC und die Position sollte wiederholt werden. Von Hand eingetragene Werte stehen als „von Hand“ da.",
          "Eine Standortangabe ist ein Hinweis, kein Beweis: Ein Smartphone-Browser kann gefälschte Positionen nicht zuverlässig erkennen. Ein Häkchen ist kein Anwesenheitsnachweis, ein Ausrufezeichen kein Verstoß — ein auffälliges Ergebnis ist ein Anlass für ein Gespräch, nicht für automatische Konsequenzen.",
        ],
        pruefen: "Im Monatsplan sind die Feiertage deines Bundeslandes rot markiert. Stimmt das nicht, ist das Bundesland falsch.",
        merke: "Betriebe mit mehreren Standorten in verschiedenen Bundesländern legen jeden einzeln an — sonst rechnet CENTRIC mit den falschen Feiertagen.",
      },
      {
        titel: "Arbeitszeitregeln festlegen",
        text: "Die Werte, gegen die jede Prüfung läuft. Sie stammen aus dem Arbeitszeitgesetz und dem Tarif- oder Arbeitsvertrag.",
        schritte: [
          "Wochenarbeitszeit: die vertragliche Regelarbeitszeit einer Vollzeitkraft.",
          "Ruhezeit zwischen zwei Diensten: gesetzlich elf Stunden. CENTRIC nimmt Werte von 11 bis 24 Stunden an; eine Verkürzung lässt sich hier nicht einstellen (zu § 5 Abs. 2 ArbZG siehe „Verkürzte Ruhezeit“).",
          "Höchstzahl Dienste in Folge: üblich sechs, in manchen Modellen sieben.",
          "Ausgleichsgrenze für das Stundenkonto: ab wann wird gewarnt. Vierzig Stunden sind verbreitet.",
        ],
        pruefen: "Prüfung öffnen. Erscheinen dort auf einmal Hunderte Befunde, ist ein Wert zu streng gesetzt.",
        merke: "Diese Werte lieber einmal mit dem Betriebsrat abstimmen als später alle Befunde erklären.",
      },
      {
        titel: "Dienstarten anlegen",
        text: "Früh, Spät, Nacht — oder was auch immer bei euch gefahren wird. Jede Dienstart braucht Zeiten, eine Farbe und eine Mindestbesetzung.",
        schritte: [
          "Verwaltung → Dienstarten, dann „Dienstart anlegen“.",
          "Name, Kürzel, Beginn und Ende eintragen. Über Mitternacht laufende Dienste werden automatisch erkannt.",
          "„Art des Dienstes“ wählen: Regeldienst, Bereitschaftsdienst, Rufbereitschaft oder geteilter Dienst. Die Zeiten eines zweiten Abschnitts trägt diese Maske nicht ein; das geht nur mit dem Branchenmodul „Geteilte Dienste“.",
          "Mindestbesetzung je Wochentag — getrennt für Montag bis Donnerstag, Freitag, Samstag und Sonntag.",
          "Erforderliche Qualifikationen zuordnen, falls ein Dienst ohne bestimmte Kräfte nicht laufen darf.",
        ],
        pruefen: "Lagebild öffnen. Jede Dienstart zeigt eine Zahl wie 8/10 — eingeteilt gegen gefordert. Steht dort 8/0, fehlt die Mindestbesetzung.",
        merke: "Die Dienstform ist wichtiger, als sie aussieht: Rufbereitschaft unterbricht die Ruhezeit nicht, Bereitschaftsdienst zählt nur anteilig aufs Konto.",
      },
    ],
  },

  /* ------------------------------------------------------------------ */
  {
    id: "personal", titel: "Schritt 2 — Personal anlegen", dauer: "20 bis 60 Minuten",
    ziel: "personal",
    einleitung: "Der einzige Schritt, der wirklich Zeit kostet. Es gibt zwei Wege.",
    abschnitte: [
      {
        titel: "Liste einlesen",
        text: "Der schnellere Weg, wenn eine Tabelle vorliegt.",
        schritte: [
          "Team → Personal → Importieren.",
          "Die Tabelle aus Excel kopieren und in das Feld einfügen. Komma, Semikolon und Tabulator werden erkannt.",
          "Spalten zuordnen: Vorname, Nachname, Funktion, Wochenstunden, Einheit.",
          "Die Vorschau zeigt jede Zeile mit Befund. Fehlerhafte Zeilen werden benannt, nicht stillschweigend übersprungen.",
          "Erst wenn die Vorschau stimmt, auf Übernehmen.",
        ],
        pruefen: "Die Personalliste zeigt danach die erwartete Anzahl. Fehlt jemand, stand in der Zeile ein unbekannter Einheitenname.",
        merke: "Personalnummern gleich mit einlesen, wenn vorhanden. Sie werden für die Lohnausgabe gebraucht und lassen sich später nur einzeln nachtragen.",
      },
      {
        titel: "Einzeln anlegen",
        text: "Für kleine Betriebe oder Nachzügler.",
        schritte: [
          "Team → Personal → Person hinzufügen.",
          "Name, Funktion, Einheit und Wochenstunden eintragen.",
          "Eintrittsdatum setzen — davor erscheint die Person in keinem Plan.",
          "Bei Teilzeit die tatsächlichen Wochenstunden eintragen; CENTRIC verteilt die Dienste entsprechend.",
        ],
        pruefen: "Die Person erscheint im Monatsplan ab dem Eintrittsdatum mit Diensten.",
      },
      {
        titel: "Urlaubsanspruch bei Ein- und Austritt",
        text: "Nur Leitung. CENTRIC rechnet nach §§ 3–6 BUrlG und § 208 SGB IX einen Vorschlag mit Herleitung.",
        schritte: [
          "Personalakte öffnen → „Urlaubsanspruch berechnen (Vorschlag)“.",
          "Arbeitstage prüfen, bei Bedarf Urlaub vom früheren Arbeitgeber und den Zeitraum der Schwerbehinderung speichern (nur für die Leitung sichtbar).",
          "Steht „Mehrurlaub offen“, den Wert nach Vertrag oder Tarif eintragen.",
          "Erst „übernehmen“ ändert das Urlaubskonto, und nur für dieses Jahr. Vergangene Jahre bleiben unverändert.",
        ],
        pruefen: "Das Urlaubskonto zeigt den übernommenen Anspruch.",
      },
      {
        titel: "Zugangsarten vergeben",
        text: "Wer darf was sehen und ändern. Anders als bei vielen Anbietern zählt die Zahl der Beschäftigten nicht für den Preis: Bezahlt wird, wer plant.",
        schritte: [
          "In der Personalliste steht je Zeile ein Auswahlfeld für die Zugangsart.",
          "Organisationsleitung: alles im eigenen Betrieb, kostenfrei. Ein Betrieb kann mehrere Leitungspersonen haben, alle mit denselben Rechten; eine Hauptleitung oder besondere Verantwortungsrolle kennt das Rollenmodell nicht. Jede Leitung sieht unter Personal die Liste aller Zugänge des Betriebs. Braucht ein neuer Zugang die Zustimmung einer weiteren Leitung, zählt sie nur zwischen Leitungspersonen, deren Identität der Betreiber bestätigt hat — eine gleiche oder fehlende Personalnummer klärt das nicht. Offene Klärungen stehen in der Zugangsliste; die Bestätigung verfällt bei geändertem Namen oder neuem Zugang. Ein Betrieb mit nur einer Leitung braucht keine Zustimmung.",
          "Planung: Schichtfolge, Monatsplan, Freigabe, alle Anträge. Sitzt im Geschäftszimmer und fährt keine Schicht.",
          "Schichtverantwortung: nur die eigene Einheit, fährt selbst mit.",
          "Beschäftigte: eigener Plan, Anträge, Zeiterfassung.",
          "Betriebsrat: rein lesend, kostenfrei.",
        ],
        pruefen: "Die geänderte Zugangsart erscheint sofort in der Liste, und die betroffene Person sieht beim nächsten Anmelden die neuen Ansichten.",
        merke: "Im Zweifel weniger Rechte vergeben. Nachträglich erweitern ist leicht, entziehen ist unangenehm. Beschäftigte, Betriebsrat und Leitung kosten nichts extra; Planer-Zugänge über dem Kontingent des Tarifs werden zusätzlich berechnet.",
      },
    ],
  },

  /* ------------------------------------------------------------------ */
  {
    id: "quals", titel: "Schritt 3 — Qualifikationen", dauer: "20 Minuten",
    ziel: "quals",
    einleitung: "Wer darf was. Grundlage für Besetzungsprüfung und Ersatzsuche.",
    abschnitte: [
      {
        titel: "Qualifikationen anlegen",
        text: "Sachkunde, Schichtleitung, Erste Hilfe, Fachweiterbildungen — was in eurem Betrieb zählt.",
        schritte: [
          "Verwaltung → Betrieb, Karte „Qualifikationen“ → „Hinzufügen“ (Organisationsleitung). Unter Team → Qualifikationen steht nur die Übersicht.",
          "Bezeichnung, Kürzel und Farbe eintragen.",
          "Gültigkeitsdauer, Nachweispflicht, „zählt als Fachkraft“ und „gesetzlich zwingend“ lassen sich in der Oberfläche zurzeit nicht einstellen. Qualifikationen aus der Branchenvorlage bringen Gültigkeit, Nachweispflicht und Fachkraft-Kennzeichen mit.",
        ],
        pruefen: "Team → Nachweise führt die Nachweise; bei befristeten Qualifikationen trägst du dort das Ablaufdatum ein.",
        merke: "„Gesetzlich zwingend“ wirkt hart: Ohne diese Qualifikation lässt sich die Einteilung auch im Warndialog nicht bestätigen.",
      },
      {
        titel: "Personen zuordnen",
        text: "Ohne Zuordnung kann CENTRIC nicht erkennen, ob ein Dienst fachlich gedeckt ist.",
        schritte: [
          "Personalakte öffnen → Qualifikationen.",
          "Zutreffende auswählen. Das Ablaufdatum wird unter Team → Nachweise eingetragen.",
          "Team → Qualifikationen zeigt die Übersicht; zugeordnet wird dort nicht.",
        ],
        pruefen: "Die Übersicht zeigt je Einheit und Qualifikation, wie viele Personen sie haben. Rot bedeutet: weniger, als je Dienst gefordert sind.",
        merke: "Die Engpassanzeige der Übersicht ist eine der nützlichsten Ansichten überhaupt — sie zeigt, wo ein einziger Ausfall den Betrieb lahmlegt.",
      },
      {
        titel: "Stammdaten und Zugang einer Person",
        text: "Namen, Funktion und Personalnummer lassen sich nach dem Anlegen ändern; den Zugang richtet die Organisationsleitung von der Person aus ein.",
        schritte: [
          "Team → Personal → Person öffnen → Stammdaten: Vorname, Nachname, Funktion und Personalnummer ändern, dann „Stammdaten speichern“. "
            + "Das dürfen Leitung und Planung; die Daten einer Leitung ändert nur eine Leitung. Die E-Mail-Adresse ändert die Person selbst unter Einstellungen.",
          "Die Personalnummer ist je Betrieb einmalig und kommt in die Lohnausgabe. Eine vergebene Nummer lässt sich ändern, aber nicht leeren; frühere Nummern vermerkt der Server.",
          "Zugang (nur Organisationsleitung): in der Personalakte unter „Zugang dieser Person“ den Stand sehen, eine Einladung ausstellen, eine offene Einladung widerrufen "
            + "oder den daraus entstandenen Zugang sperren. Der Code erscheint nur einmal, direkt nach dem Ausstellen.",
        ],
        pruefen: "Die Personalliste zeigt den neuen Namen; Prüfung → Abrechnungsdaten und die Lohnausgabe führen die Person mit ihrer Personalnummer.",
        merke: "Eine Einladung ist ein Inhaberschlüssel: nur der Person selbst geben. Kam der Code nicht an, den Zugang sperren und neu einladen.",
      },
    ],
  },

  /* ------------------------------------------------------------------ */
  {
    id: "folge", titel: "Schritt 4 — Schichtfolge festlegen", dauer: "15 Minuten",
    ziel: "folge",
    einleitung: "Das Herzstück. Aus Zyklus und Startpunkt entsteht der ganze Plan.",
    abschnitte: [
      {
        titel: "Modell wählen",
        text: "Neun geprüfte Modelle stehen bereit, jedes mit gerechneten Kennzahlen.",
        schritte: [
          "Planen → Schichtfolge → „Neu einrichten“.",
          "Die Liste zeigt je Modell: Wochenstunden, Anzahl Gruppen, längste Dienstserie.",
          "Ein Klick öffnet die Vorschau mit dem tatsächlichen Zyklus.",
          "Wenn keines passt: eigenen Zyklus bauen — Dienstart antippen, dann auf die Tage klicken.",
        ],
        pruefen: "Die Kennzahl „Wochenstunden\" muss zur vertraglichen Arbeitszeit passen. Weicht sie um mehr als eine Stunde ab, entstehen dauerhaft Plus- oder Minusstunden.",
        merke: "Die Zahlen sind gerechnet, nicht geschätzt. Ein Modell mit 42 Stunden bei 40 Stunden Vertrag erzeugt zwei Plusstunden je Woche — je Person, jede Woche.",
      },
      {
        titel: "Gruppen und Startpunkte",
        text: "Jede Gruppe startet an einer anderen Stelle des Zyklus. Der Versatz bestimmt, wer wann arbeitet.",
        schritte: [
          "Anzahl Gruppen festlegen — meist gibt das Modell sie vor.",
          "Den Versatz je Gruppe prüfen. Bei gleichmäßigem Versatz deckt jede Gruppe reihum jede Dienstart ab.",
          "Ankerdatum setzen („Erster Tag des Zyklus“): der Tag, an dem Gruppe 1 am Zyklusanfang steht.",
        ],
        pruefen: "Im Monatsplan durchlaufen alle Gruppen dieselbe Abfolge, nur zeitversetzt. Arbeiten zwei Gruppen gleichzeitig dieselbe Schicht, stimmt der Versatz nicht.",
        merke: "Das Ankerdatum verschiebt den gesamten Plan; vor der ersten Freigabe klären. Achtung: „Neu einrichten“ ersetzt Gruppen und Dienstarten durch die Angaben aus dem Assistenten.",
      },
    ],
  },

  /* ------------------------------------------------------------------ */
  {
    id: "plan", titel: "Schritt 5 — Prüfen und freigeben", dauer: "20 Minuten",
    ziel: "plan",
    einleitung: "Vor der Freigabe alle kritischen Befunde klären. Danach ist der Plan verbindlich.",
    abschnitte: [
      {
        titel: "Die Prüfung lesen",
        text: "CENTRIC prüft laufend gegen Arbeitszeitgesetz, Mindestbesetzung und Qualifikationen.",
        schritte: [
          "Oben „Prüfung“ öffnen.",
          "Rote Befunde sind kritisch: Ruhezeitverstoß, Unterbesetzung, fehlende Pflichtqualifikation.",
          "Gelbe sind Hinweise: hohes Stundenkonto, viele Dienste in Folge, ablaufender Nachweis.",
          "Jeder Befund nennt Person, Datum und Grund. Ein Klick führt zum betroffenen Tag.",
        ],
        pruefen: "Nach dem Beheben verschwindet der Befund sofort — die Prüfung rechnet bei jeder Änderung neu.",
        merke: "Gelbe Befunde müssen nicht verschwinden. Rote sollten es, bevor freigegeben wird.",
      },
      {
        titel: "Ruhezeit beim geteilten Dienst",
        text: "Die Ruhezeit wird ab dem Ende des letzten Abschnitts bis zum Beginn des nächsten Dienstes gerechnet.",
        schritte: [
          "Planst du von Hand und fehlt Ruhezeit erst durch den zweiten Abschnitt, warnt CENTRIC, sperrt aber nicht. Du änderst oder fährst dennoch fort; unter elf Stunden bestätigst du vorher, dass du den Hinweis gelesen hast.",
          "In der Selbstplanung ist die Eintragung gesperrt, wenn dadurch weniger als elf Stunden Ruhe bleiben.",
          "Ersatzsuche und Planungsvorschläge schlagen solche Einsätze nicht vor.",
        ],
        merke: "Die Bestätigung ändert nichts an der gesetzlichen Vorgabe. Besser ist es, den Dienst zu ändern.",
      },
      {
        titel: "Verkürzte Ruhezeit (§ 5 Abs. 2 ArbZG)",
        text: "Nur in Krankenhäusern und anderen Einrichtungen zur Behandlung, Pflege und Betreuung, in Gaststätten und Beherbergung, Verkehrsbetrieben, beim Rundfunk, in Landwirtschaft und Tierhaltung darf die Ruhezeit um höchstens eine Stunde verkürzt werden — und nur, wenn jede Verkürzung durch eine andere Ruhezeit von mindestens zwölf Stunden ausgeglichen wird.",
        schritte: [
          "Die Leitung trägt die Ausnahme unter Verwaltung, Betrieb, „Verkürzte Ruhezeit“ ein: Bereich und Nachweis (Art der Einrichtung, rechtliche Grundlage). Wer und wann, vermerkt CENTRIC. Die Eintragung ersetzt keine gesetzliche Voraussetzung; die Branche allein genügt nicht.",
          "Ausgleichszeitraum — so legt CENTRIC das Gesetz aus: Beide Zeiträume gelten, der günstigere zählt. Kalendermonat heißt: derselbe Kalendermonat wie die verkürzte Ruhezeit, Ausgleich davor oder danach. Vier Wochen heißt: 28 Kalendertage nach dem Ende der verkürzten Ruhezeit, nicht „ein Monat“.",
          "Jeder Ausgleich zählt für genau eine Verkürzung. Zwei Verkürzungen brauchen zwei Ruhezeiten von mindestens zwölf Stunden.",
          "Beim Einteilen: Ist der Ausgleich erfüllt oder im Plan eingeplant, sperrt eine Ruhezeit zwischen zehn und elf Stunden nicht; du bestätigst sie im Warndialog. Fehlt der Ausgleich im Plan oder bleibt weniger als zehn Stunden Ruhe, bleibt die Einteilung gesperrt. Eine strengere Ruhezeit von Tarif oder Betrieb gilt daneben weiter und wird wie gewohnt gemeldet.",
          "Prüfung und Planfreigabe zeigen je Verkürzung den Ausgleich: erfüllt (die Ausgleichsruhe liegt vor heute), geplant (nur im Plan), offen (noch keiner, Frist läuft) oder versäumt (Frist vorbei). Offene und versäumte zählen an der Freigabe als Ruhezeit unter elf Stunden.",
          "Die Selbstplanung, Ersatzsuche und Planungsvorschläge nutzen die Ausnahme nicht.",
        ],
        pruefen: "Nimmt eine Einteilung einer früheren Verkürzung den Ausgleich, nennt der Warndialog beide Tage, und du bestätigst. Nach anderen Planänderungen die Prüfung ansehen: Fällt ein eingeplanter Ausgleich weg, steht die Verkürzung dort wieder rot als „Ausgleich offen“.",
        merke: "Grundlage ist der Plan, nicht die erfasste Ist-Zeit. Freigegebene Monate behalten ihren Vermerk; die Ist-Erfassung bleibt immer möglich.",
      },
      {
        titel: "Lücken schließen",
        text: "Wenn ein Dienst unterbesetzt ist.",
        schritte: [
          "Lagebild öffnen oder den Tag im Monatsplan anklicken.",
          "Bei der unterbesetzten Dienstart auf „Besetzen oder anfragen“.",
          "CENTRIC schlägt Personen vor, geordnet nach Eignung. Wer nicht kann, steht unten mit Begründung.",
          "Der Knopf „warum?\" zeigt, weshalb jemand oben steht: Stundenkonto unter dem Mittel, Wunschdienst hinterlegt, lange nicht eingesprungen.",
          "Vor dem Eintragen zeigt CENTRIC die Folgen: Ruhezeit, Wochenstunden, nächste Dienste.",
        ],
        pruefen: "Die Zahl im Lagebild steigt von 8/10 auf 9/10.",
        merke: "Wer abwesend ist, lässt sich nur mit Aufheben der Abwesenheit für diesen Tag einteilen. CENTRIC fragt vorher; die Schichtverantwortung darf das nicht.",
      },
      {
        titel: "Freigeben",
        text: "Mit der Freigabe wird der Monat verbindlich.",
        schritte: [
          "Planen → Monatsplan → „Plan freigeben“.",
          "Ab dann löst jede Änderung eine Mitteilung an die Betroffenen aus.",
          "Der Planstandvergleich zeigt, was sich seit der Freigabe geändert hat.",
          "Plan als Datei für Excel: „Plan als CSV“ im Monatsplan (Organisationsleitung). Für das Schwarze Brett: „Aushang“.",
        ],
        pruefen: "Die Leiste im Monatsplan zeigt „Freigegeben“ mit Stand, Zeitpunkt und Name.",
        merke: "Vor der Freigabe ist alles Entwurf und niemand wird benachrichtigt. Danach zählt jede Änderung in die Planungssicherheit.",
      },
    ],
  },

  /* ------------------------------------------------------------------ */
  {
    id: "betrieb2", titel: "Der laufende Betrieb", dauer: "täglich",
    ziel: "start",
    einleitung: "Was nach der Einrichtung jeden Tag passiert.",
    abschnitte: [
      {
        titel: "Krankmeldung und Ersatz",
        text: "Der häufigste Vorgang überhaupt — und der eigentliche Prüfstein.",
        schritte: [
          "Heute → Lagebild → „Krankmeldung erfassen“; auf schmalen Bildschirmen „Krank“ in der unteren Leiste.",
          "Person und Zeitraum wählen. CENTRIC zeigt sofort alle entstehenden Lücken.",
          "Je Lücke Ersatz suchen. Wer möglich ist, steht oben; wer nicht, unten mit Grund.",
          "Findet sich niemand: erweiterte Anfrage an mehrere Personen gleichzeitig.",
          "Bleibt es unbesetzt: dokumentierte Unterschreitung mit Begründung — nachweisbar für Prüfungen.",
        ],
        pruefen: "Die betroffenen Personen erhalten eine Mitteilung, sichtbar im Postfach.",
      },
      {
        titel: "Offene Schichten ausschreiben",
        text: "Statt zehn Leute anzurufen: die Lücke sichtbar machen und warten, wer sich meldet.",
        schritte: [
          "Entscheiden → Offene Schichten.",
          "Oben stehen die Lücken der nächsten vierzehn Tage, die noch nicht ausgeschrieben sind.",
          "Auf „Ausschreiben\" — CENTRIC zeigt vorher, wie viele Personen die Schicht überhaupt übernehmen dürfen.",
          "Ein Satz zum Grund erhöht die Bereitschaft spürbar: „Krankmeldung, kurzfristig\".",
          "Unterrichtet wird nur, wer sie auch nehmen darf — Ruhezeit, Qualifikation und Abwesenheit sind vorher geprüft.",
          "Meldungen erscheinen nach Eignung geordnet, mit Begründung. Ein Griff auf „Einteilen\".",
        ],
        pruefen: "Nach dem Ausschreiben meldet CENTRIC, wie viele Personen unterrichtet wurden. Steht dort null, darf niemand — dann hilft nur die gezielte Ersatzsuche.",
        merke: "Die Reihenfolge der Meldungen richtet sich nicht danach, wer zuerst kam. Sonst gewinnt, wer am häufigsten aufs Telefon schaut. Stattdessen zählen Stundenkonto, Auslastung und wie oft jemand zuletzt eingesprungen ist.",
      },
      {
        titel: "Anträge entscheiden",
        text: "Urlaub, Tausch, Schulung — mit Blick auf die Folgen.",
        schritte: [
          "Entscheiden → Anträge öffnen.",
          "Links die Liste, rechts die Kapazität der nächsten acht Wochen.",
          "Beim Markieren eines Antrags färben sich die betroffenen Wochen. Rot heißt: diese Woche kippt erst dadurch.",
          "Mehrere auswählen zeigt die Wirkung aller zusammen.",
          "Tastatur: J und K blättern, G genehmigt, A lehnt ab, Leertaste wählt aus.",
        ],
        pruefen: "Unter dem markierten Antrag stehen Urlaubsrest, Stundenkonto und Auslastung der Person.",
        merke: "Wer täglich vierzig Anträge entscheidet, sollte die Tastatur nutzen. Das ist der Unterschied zwischen zwanzig Minuten und fünf.",
      },
      {
        titel: "Checklisten an Schichten",
        text: "Was zu einem Dienst gehört, aber nicht im Plan steht: Rundgang, Schlüsselübergabe, Betäubungsmittelschrank.",
        schritte: [
          "Eine Maske zum Anlegen oder Ändern von Checklisten gibt es in der Anwendung zurzeit nicht.",
          "Ist für eine Dienstart eine Checkliste hinterlegt, finden Beschäftigte sie am Telefon unter „Mehr“ → „Checkliste heute“.",
          "Jeder Punkt hat einen Zeitpunkt (Beginn, laufend, Ende oder feste Uhrzeit) und ist Pflicht oder freiwillig.",
        ],
        merke: "Ein gesetzter Haken lässt sich nicht zurücknehmen, und wer nachträglich abhakt, erzeugt einen Eintrag mit dem Vermerk „nachgetragen\". Eine rückwirkend änderbare Dokumentation wäre als Nachweis wertlos — und genau dafür wird sie gebraucht.",
      },
      {
        titel: "Schneller tippen als klicken",
        text: "Die Suche oben versteht ganze Sätze, nicht nur einzelne Begriffe.",
        schritte: [
          "Suchfeld öffnen und schreiben, was gemeint ist: „Müller krank morgen\".",
          "CENTRIC zeigt, was es verstanden hat, bevor etwas geschieht.",
          "Auch möglich: „Urlaub Schmidt 14.3. bis 20.3.\", „wer kann Freitag Nachtdienst\", „Lagebild morgen\".",
          "Bei mehreren gleichen Namen wird nachgefragt statt geraten.",
        ],
        merke: "Die Zeile führt nie selbst etwas aus. Sie öffnet die passende Ansicht mit vorausgefüllten Feldern — entscheiden tut ein Mensch. Das ist Absicht: ein Dienstplan braucht Vorhersagbarkeit, kein Raten.",
      },
      {
        titel: "Zeiten und Zuschläge",
        text: "Was tatsächlich gearbeitet wurde.",
        schritte: [
          "Beschäftigte bestätigen ihre Zeiten in der Telefonansicht — „wie geplant\" oder mit Abweichung.",
          "Prüfung → Abrechnungsdaten zeigt Zuschläge tagesgenau zerlegt. Solange ein Monat noch nicht vorbei ist, "
            + "enthalten die Stunden auch geplante Dienste; die Spalte heißt dann „Gearbeitet und geplant“.",
          "Abrechnungsdaten → Zeitkonten zeigt Soll, Ist und Stundenkonto aller Konten, die die Rolle sehen darf, mit Ausgabe als CSV. "
            + "In der Personalakte und unter „Mein Stundenkonto“ gibt es die Monatswerte der letzten zwölf Monate als Tabelle, ebenfalls als CSV.",
          "Der Zeitnachweis zeigt die Zeiten einer Person im Monat Tag für Tag (Zeit, Pause, Dauer, was im Stundenkonto zählt, bestätigt oder noch geplant), "
            + "mit Hinweis auf mehr als zehn Stunden an einem Tag und auf unterschrittene Ruhezeit, und lässt sich als CSV ausgeben. Beschäftigte finden ihn unter "
            + "„Meine Schichten“ bzw. in der Telefonansicht unter „Mein Stundenkonto“, die Leitung in der Personalakte.",
          "Planen → Jahresansicht → Tabelle: Urlaub (Anspruch, genommen, Rest) und Zeitkonto (Soll, Ist, Konto zum Jahresende) je Person des Jahres, mit Ausgabe als CSV. "
            + "Es erscheinen nur Personen, deren Konten die eigene Rolle sehen darf.",
          "Lohnausgabe erzeugt eine CSV-Datei mit Stunden je Person und Lohnart — kein amtliches "
            + "DATEV-Importformat, sondern eine Spaltenliste zum Einlesen oder Übernehmen. "
            + "Die Lohnartennummern vorher mit der Lohnbuchhaltung abstimmen. Die Zuschlagsbasis ist vorläufig: "
            + "Die Prüfung durch das Lohnbüro steht aus.",
          "Solange ein Monat noch nicht vorbei ist, enthält die Lohnausgabe nur einen Zwischenstand ohne künftige Planzeiten und ohne "
            + "Mehrarbeit. „Vorläufig mit Planzeiten ausgeben“ erzeugt eine als vorläufig gekennzeichnete Datei — nicht zur Abrechnung.",
        ],
        pruefen: "Die Summe je Lohnart stimmt mit der Zuschlagsübersicht überein.",
        merke: "CENTRIC rechnet Stunden, keine Beträge. Stundensätze und Steuerfreibeträge gehören in die Lohnabrechnung.",
      },
      {
        titel: "Korrektur nach dem Lohnexport",
        text: "Ist der Lohnexport eines Monats bestätigt, ändert die Organisationsleitung ihn nur noch über eine Korrektur. Die Differenz gibt eine zweite, unbeteiligte Person frei.",
        schritte: [
          "Prüfung → Abrechnungsdaten → „Korrektur beginnen“, Anlass und Grund angeben.",
          "„Korrektur verwerfen“ macht die Freigabe ungültig. Geänderte Ist-Zeiten bleiben stehen.",
          "Danach geht „Korrektur neu beginnen“. Wer mitgewirkt hat, wird dabei nur zurückgesetzt, wenn der Stand wieder genau der exportierten Revision entspricht.",
          "Wirken die Änderungen noch, gelten die Mitwirkenden weiter: Sie dürfen die Differenz nicht freigeben. Wer die verworfene Korrektur nur begonnen und nichts geändert hat, zählt nicht mehr dazu.",
        ],
      },
      {
        titel: "Belastbarkeit im Blick behalten",
        text: "Die Frage vor dem Anruf, nicht danach.",
        schritte: [
          "Prüfung → Belastbarkeit.",
          "Je Woche und Dienst: wie viele gleichzeitige Ausfälle verträgt die schwächste Schicht.",
          "Null bedeutet: der nächste Krankheitsfall führt zur Unterbesetzung.",
          "Darunter vier Ausfallszenarien von fünf bis dreißig Prozent.",
        ],
        merke: "Diese Ansicht einmal die Woche öffnen. Sie zeigt Probleme, bevor sie eintreten.",
      },
    ],
  },

  /* ------------------------------------------------------------------ */
  {
    id: "beschaeftigte", titel: "Für Beschäftigte", dauer: "5 Minuten",
    einleitung: "Was die Belegschaft auf dem Telefon sieht. Diesen Teil ausdrucken und aushängen.",
    abschnitte: [
      {
        titel: "Die vier Reiter",
        text: "Beschäftigte landen automatisch in der Telefonansicht, unabhängig vom Gerät.",
        schritte: [
          "Heute: der Dienst des Tages mit großem Knopf zum Ein- und Ausstempeln.",
          "Mein Plan: kommende Dienste als Liste, Woche oder Monat. Tippen öffnet Tausch, Antrag und Wunsch.",
          "Anliegen: Anträge, Krankmeldung, Tauschbörse, Stundenkonto.",
          "Mehr: Verfügbarkeit, Wunschdienste, Nachweise, Schwarzes Brett, Feldmodus.",
        ],
        merke: "Ist die Standortprüfung eingeschaltet, wird beim Stempeln einmalig geprüft, ob jemand am Standort ist. Gespeichert werden das Ergebnis, die Entfernung grob gerundet, die Messgenauigkeit und der Prüfort — keine Koordinate, kein Verlauf, keine Dauerortung. Die Arbeitszeit wird immer erfasst.",
      },
      {
        titel: "Häufige Fragen",
        text: "Was in der Einführung immer gefragt wird.",
        schritte: [
          "„Wann arbeite ich?\" — Reiter Heute, ganz oben.",
          "„Wie viele Urlaubstage habe ich noch?\" — Mehr, oben in den Kennzahlen.",
          "„Kann ich tauschen?\" — Mein Plan, Tag antippen, „Tausch für diesen Tag suchen“. Alle im Betrieb sehen dann deinen Namen und den Tag.",
          "„Warum steht mein Konto im Minus?\" — Anliegen, Stundenkonto, mit Verlauf über sechs Monate.",
          "„Sieht der Chef, wo ich bin?\" — Nein. Ist die Standortprüfung eingeschaltet, sieht die Leitung nur, ob du beim Stempeln am Standort warst, grob gerundet wie weit entfernt und wie genau die Messung war.",
        ],
      },
    ],
  },

  /* ------------------------------------------------------------------ */
  {
    id: "pflege", titel: "Besonderheiten Pflege und Klinik", dauer: "10 Minuten",
    merkmale: ["fachkraftquote", "uebergabe"],
    einleitung: "Was in diesen Branchen zusätzlich gilt.",
    abschnitte: [
      {
        titel: "Fachkraftquote",
        text: "Der Mindestanteil examinierter Kräfte je Dienst — als Anteil geführt, nicht als feste Zahl.",
        schritte: [
          "Dienstarten, Dienstart bearbeiten: Unter „Fachkraft sind“ kennzeichnet die Leitung, welche Qualifikationen als Fachkraft zählen (gilt für den ganzen Betrieb).",
          "Im Feld „Mindestanteil Fachkräfte in Prozent“ legen Leitung und Planung je Dienstart den Anteil fest (ganze Zahl von 1 bis 100); leer heißt: keine Quote. Die Vorlage bringt Vorschläge mit, die du ändern kannst; neu angelegte Dienstarten haben zunächst keine Quote.",
          "Die Prüfung meldet Unterschreitungen als kritischen Befund.",
        ],
        merke: "Eine feste Zahl wäre bei wechselnder Besetzungsstärke ohne Aussage. Zwei Fachkräfte bei vier Personen sind etwas anderes als zwei bei zehn.",
      },
      {
        titel: "Schichtübergabe",
        text: "Ein eigener, dokumentationspflichtiger Vorgang.",
        schritte: [
          "Heute → Übergabe.",
          "Vier Felder: Lage und Besonderheiten (Pflicht), offene Aufgaben, besondere Vorkommnisse, Material.",
          "Nach dem Abschließen nicht mehr änderbar — Ergänzungen werden mit Zeitstempel angehängt.",
          "Fehlende Übergaben der letzten drei Tage stehen oben als Schnellzugriff.",
        ],
        merke: "Die Unveränderbarkeit ist Absicht. Eine nachträglich geänderte Übergabe wäre als Nachweis wertlos.",
      },
    ],
  },

  /* ------------------------------------------------------------------ */
  {
    id: "sicherheit", titel: "Besonderheiten Sicherheitsdienst", dauer: "8 Minuten",
    pakete: ["sicherheit"],   // Nr. 13: vorher Merkmal „sperreEigen“ (= Paket gebucht); kein Modul abfragen (G10)
    einleitung: "Was im Bewachungsgewerbe zusätzlich gilt.",
    abschnitte: [
      {
        titel: "Sachkunde nach § 34a",
        text: "Wie CENTRIC Bewachungsaufgaben prüft.",
        schritte: [
          "Die Branchenvorlage legt Zuverlässigkeit, Unterrichtung, Sachkundeprüfung und gleichwertige Nachweise nach § 34a an.",
          "Unter Verwaltung → Dienstarten bei „Davon mit Qualifikation“ eintragen, wie viele Personen je Dienst sie brauchen. Die Prüfung meldet, wenn sie fehlen.",
          "Unter Team → Nachweise ordnet die Leitung jede Dienstart ein: keine Bewachungsaufgabe, Unterrichtung genügt oder Sachkundeprüfung. Nicht eingeordnet gilt als Bewachungsaufgabe.",
          "Bei wirksamer Prüfung wird eine neue Einteilung ohne erforderlichen Nachweis abgewiesen. Neue Sicherheitsbetriebe starten damit; bestehende aktivieren sie nach der Bestandsprüfung selbst.",
        ],
        merke: "Die Verantwortung für den Einsatz bleibt beim Arbeitgeber.",
      },
      {
        titel: "Außenposten",
        text: "Objekte, die aus dem laufenden Dienst heraus besetzt werden.",
        schritte: [
          "Dienstart anlegen und „Außenposten\" setzen.",
          "Quelldienst wählen — aus welchem Dienst die Besetzung kommt.",
          "CENTRIC verteilt die Posten reihum, damit nicht immer dieselben dort stehen.",
        ],
      },
    ],
  },

  /* ------------------------------------------------------------------
     W7-7: Branchenmodule — nur Aussagen aus docs/handbuch, gegen den Code geprüft (W7-4) und in
     pruefungen/modul-hilfetexte.test.js an die Konstanten gebunden. Erscheint, sobald ein Paket mit Modulen gebucht ist. */
  {
    id: "branchenmodule", titel: "Branchenmodule", dauer: "10 Minuten",
    merkmale: ["posten", "wachbuch", "objektbericht", "bereichsplan", "pflegequal", "bereitschaftsdienst", "geteilterdienst",
      "funktionsdienst", "rotation", "anlagen", "maschinenqual", "kontimodelle",
      "tourenplan", "lagerwellen", "revierkontrolle", "wechselschicht"],
    einleitung: "Was die Module der gebuchten Branchenpakete tun, wer sie ein- und ausschaltet und wer darin arbeitet.",
    abschnitte: [
      {
        titel: "Einschalten und ausschalten",
        text: "Die Module der gebuchten Pakete stehen unter „Verwaltung“ → „Betrieb“ im Abschnitt „Branchenmodule“. Jedes ist zunächst aus.",
        schritte: [
          "Ein- und ausschalten kann nur die Organisationsleitung. Die Planung sieht den Stand, schaltet aber nicht.",
          "Wachbuch, Objektbericht und Revierkontrolle sind mitbestimmungsrelevant (§ 87 Abs. 1 Nr. 6 BetrVG). Alle drei lassen sich nur mit einer dokumentierten Grundlage, etwa einer Betriebsvereinbarung, und einer Bestätigung einschalten.",
          "Der Objektbericht wirkt nur zusammen mit „Objektbezogene Posten“, die Maschinenqualifikationen nur zusammen mit der Anlagenbindung.",
          "Wann und von wem geschaltet und bestätigt wurde, setzt der Server und hält es im Modulprotokoll fest.",
        ],
        merke: "Die Bestätigung dokumentiert nur, dass die Voraussetzungen geklärt sind, und ersetzt keine Mitbestimmung des Betriebsrats und keine Betriebsvereinbarung.",
      },
      {
        titel: "Nach dem Ausschalten und Datenschutz",
        text: "Nach dem Ausschalten bleiben die Daten eines Moduls erhalten, sind nur lesbar und wirken nicht mehr auf Planung und Prüfungen.",
        schritte: [
          "Mit dem Recht „Daten exportieren“ lassen sich die Daten als JSON-Datei herunterladen.",
          "Der Löschlauf löscht Moduldaten mit Personenbezug erst nach einer geprüften Aufbewahrungsregel, Wachbuch und Objektbericht vorerst gar nicht.",
          "Anträge nach Art. 16, 17 oder 18 DSGVO bearbeitet die Leitung beim ausgeschalteten Modul über den Ausnahmeweg: genau die ausgewählten Datensätze, Grund als Kategorie, Aktenzeichen ohne Namen, mit Bestätigungsschritt.",
        ],
        merke: "Der Ausnahmeweg wird ohne Personenbezug protokolliert und bleibt auch nach dem Zurückspielen einer Sicherung wirksam.",
      },
      {
        titel: "Arbeiten in den Modulen",
        text: "Wer was darf, entscheidet der Server; die Oberfläche zeigt nur, was die Rolle bedienen kann.",
        schritte: [
          "Planung: Objekte und Posten samt Einteilung, Zuordnung zu Bereichen und deren Pflege, Einteilung in Bereitschaft und Funktionsdienste, Anlagen, Maschinenkompetenzen, zweiter Abschnitt geteilter Dienste, Objektbericht.",
          "Leitung und Planung finden die Oberflächen der wirkenden Module unter „Planen“ → „Branchenmodule“. Eine Bereitschaft lässt sich mit „Bis“ für mehrere Tage eintragen; der Objektbericht zeigt vor dem Herunterladen eine Vorschau für den gewählten Zeitraum.",
          "Nur die Leitung pflegt Bereitschaftsstufen, Funktionsbereiche, Pflegeniveaus und Rotationen.",
          "Schichtverantwortung: unter „Heute“ → „Branchenmodule“ Personen der eigenen Einheit den Bereichen der Einheit zuordnen. Die Bereiche selbst pflegen Leitung und Planung. Das Wachbuch der eigenen Einheit liest sie nur.",
        ],
      },
      {
        titel: "Wachbuch für Beschäftigte",
        text: "Unter „Heute“ → „Branchenmodule“, am Telefon unter „Mehr“, stehen die eigenen Einträge.",
        schritte: [
          "Eintragen geht für heute oder gestern, wenn du an dem Tag auf einem Posten eingeteilt bist, und nur für die Objekte dieser Posten. Einen Nachtrag zu einem Eintrag schreibst du bis 7 Tage danach; später nur die Leitung, mit Begründung.",
          "Ein gespeicherter Eintrag lässt sich nicht ändern. Eine Korrektur oder Ergänzung trägst du als Nachtrag zu diesem Eintrag ein (Feld „Bezug“); das Original bleibt, wie es ist.",
          "Andere Personen nur nennen, soweit es für den Vorfall nötig ist.",
        ],
      },
      {
        titel: "Mein Einsatz (Posten, Bereitschaft, Rotation)",
        text: "Unter „Meine Schichten“, am Telefon unter „Plan“, steht die Karte „Mein Einsatz“, sobald der Betrieb eines dieser Module eingeschaltet hat.",
        schritte: [
          "Posten: an welchem Tag du auf welchem Posten eines Objekts eingeteilt bist, bei einem Postenwechsel mit der Uhrzeit des Wechsels, und ob der Posten Alleinarbeit ist.",
          "Bereitschaft: das Fenster von Beginn bis Ende. Stufe und Anrechnung siehst du nicht; die pflegen Planung und Leitung.",
          "Rotation: ein Einsatz in einer anderen Einheit mit Zeitraum und ein bestätigter Wechsel der Zugehörigkeit. Ziele und noch nicht bestätigte Wechsel stehen hier nicht.",
          "Die Karte zeigt nur deine eigenen Einträge der kommenden 28 Tage und ändert nichts.",
        ],
      },
      {
        titel: "Für den Betriebsrat",
        text: "Unter „Prüfung“ → „Branchenmodule“ steht, was der Betriebsrat für die Mitbestimmung bei technischen Einrichtungen braucht. Die Ansicht ist nur lesen.",
        schritte: [
          "Je Modul der gebuchten Pakete: der Stand, wann und von wem geschaltet wurde, und die Bestätigung der Mitbestimmung mit ihrer Grundlage.",
          "Das Modulprotokoll, die neuesten Einträge zuerst.",
          "Grund und Aktenzeichen eines Datenschutz-Ausnahmewegs stehen dort nicht, nur Art und Anzahl der Datensätze.",
        ],
      },
    ],
  },

  /* ------------------------------------------------------------------ */
  {
    id: "import", titel: "Import von Personal- und Schichtdaten", dauer: "10 Minuten",
    einleitung: "Für die Leitung: wie das Einlesen einer Personaltabelle aus einer Datei funktioniert, sobald der Betreiber es auf dem Server freigeschaltet hat.",
    abschnitte: [
      {
        titel: "Ist der Dateiimport verfügbar?",
        text: "Das hängt von der Installation ab. Der Knopf „Datei hochladen“ erscheint im Dialog „Personal importieren“; der Server nimmt Importdateien aber nur an, wenn der Betreiber den Dateiimport dort eingeschaltet hat. Meldet der Dialog, der Dateiimport sei noch nicht freigeschaltet, ist er für diese Installation noch aus und es wurde nichts übernommen.",
        schritte: [
          "Solange er aus ist, bleiben zwei Wege: Personen einzeln anlegen oder die Tabelle unter Team → Personal → Importieren als Text einfügen (siehe Schritt 2).",
          "Wer den Dateiimport braucht, wendet sich an den Betreiber. Der Betrieb entscheidet vorher über Datenschutz und, falls vorhanden, über die Mitbestimmung.",
          "Einlesen dürfen Leitung und Planung. Schichtverantwortung, Beschäftigte und Betriebsrat können den Import nicht verwenden.",
        ],
        merke: "Nichts wird übernommen, bevor du die Vorschau ausdrücklich bestätigt hast.",
      },
      {
        titel: "Welche Dateien gehen",
        text: "Gelesen werden Tabellen als Excel-Datei (.xlsx, .xls) und als Textdatei (CSV oder TSV).",
        schritte: [
          "Höchstens 10 MB, höchstens 20.000 Datenzeilen und 200 Spalten je Blatt, höchstens 20 Tabellenblätter.",
          "Die erste Zeile jedes Blatts muss die Spaltenüberschriften enthalten.",
          "Textdateien bitte als UTF-8 speichern; Trenner Semikolon, Komma oder Tabulator werden erkannt. Eine andere Kodierung wird als Windows-1252 gelesen, mit Hinweis zur Prüfung der Umlaute.",
          "Nicht gelesen werden OpenDocument-Tabellen (ODS), Excel-Dateien mit Makros (.xlsm) und passwortgeschützte Dateien. Dann die Datei als .xlsx ohne Makros oder als CSV speichern.",
          "Formeln werden nicht berechnet: Es zählt der Wert, der in der Datei gespeichert ist. Ein Datum, das als Text in der Datei steht, bleibt Text und muss lesbar geschrieben sein.",
        ],
        merke: "Was in der Datei sonst noch steht (Formeln, Makros, Verweise auf andere Dateien), wird nicht ausgeführt und nicht übernommen.",
      },
      {
        titel: "Welche Spalten gelesen werden",
        text: "Die Überschriften werden erkannt und den Feldern zugeordnet; die Zuordnung lässt sich von Hand ändern. Andere Spalten werden nicht gelesen.",
        schritte: [
          "Pflicht: Nachname, Vorname und Einheit (auch „Team“, „Station“, „Wohnbereich“ oder „Gruppe“). Ohne diese drei Zuordnungen geht es nicht weiter.",
          "Freiwillig: Personalnummer, E-Mail, Funktion, Wochenstunden (0 bis 60), Urlaubsanspruch (ganze Tage, 0 bis 60), Eintritt, Standort und Qualifikationen.",
          "Eintritt als TT.MM.JJJJ oder JJJJ-MM-TT. Ein erfundenes Datum wie der 31.02. ist ungültig. Bleibt die Zelle leer, bleibt der Eintritt leer; es wird nie „heute“ eingesetzt.",
          "Qualifikationen in einer Zelle mit Komma, Semikolon oder senkrechtem Strich trennen, höchstens 20 je Zelle. Der Name selbst darf keines dieser Zeichen enthalten.",
          "Die Einheit (und ein angegebener Standort, jede Qualifikation) muss im Betrieb schon vorhanden sein. Fehlt sie, bleibt die Zeile offen, bis sie zugeordnet wird. Nur die Leitung kann mit dem Häkchen „Fehlende Einheiten, Standorte und Qualifikationen mit anlegen“ neue anlegen lassen.",
        ],
        merke: "Neu angelegte Qualifikationen gelten weder als Fachkraft noch als harte Sperre oder nachweispflichtig. Das stellt die Leitung danach selbst ein.",
      },
      {
        titel: "Erst ansehen, dann übernehmen",
        text: "Nichts wird geschrieben, bevor du eine Vorschau geprüft und ausdrücklich bestätigt hast.",
        schritte: [
          "Datei wählen. Sie wird nur zum Lesen an den Server gesendet; danach arbeitet der Import mit dem gelesenen Inhalt, nicht mit der Datei.",
          "Spalten prüfen und bei Bedarf zuordnen. Für jede Zeile steht der Befund da: Fehler, mögliche Dublette, fehlende Einheit.",
          "Je Zeile wählen: als neue Person anlegen, bestehende Person aktualisieren, überspringen oder noch klären.",
          "Vorschau erstellen. Sie nennt, wer neu angelegt und wer geändert wird (alt → neu), welche Einheiten, Standorte und Qualifikationen neu entstehen und wie viele Zeilen offen bleiben.",
          "Häkchen setzen und „Jetzt übernehmen“. Ändert sich danach etwas an der Auswahl oder am Bestand, ist die Vorschau veraltet; dann neu erstellen.",
        ],
        pruefen: "Am Ende steht, wie viele Personen neu angelegt, aktualisiert und übersprungen wurden. Die Personalliste zeigt die neuen Einträge.",
        merke: "Die Übernahme gilt ganz oder gar nicht: Bei einem Fehler bleibt der alte Stand. Zeilen, die auf „Noch klären“ stehen, werden nicht übernommen. Eine Funktion, um einen Import rückgängig zu machen, gibt es nicht.",
      },
      {
        titel: "Doppelte Personen",
        text: "Der Import überschreibt nie von selbst.",
        schritte: [
          "Die Personalnummer zählt, aber nur innerhalb des eigenen Betriebs. Eine gleiche Nummer in der Datei oder im Betrieb ergibt einen Treffer; ähnliche Schreibweisen („01001“, „1001“, „P-1001“) werden als möglicher Treffer gezeigt.",
          "Treffer über die Personalnummer: Standard ist „Noch klären“. Aktualisieren geht nur mit deiner ausdrücklichen Bestätigung je Person. Leere Zellen überschreiben nichts. Geändert werden können Vorname, Nachname, E-Mail, Funktion, Wochenstunden und Urlaubsanspruch; nicht die Personalnummer, die Einheit, der Eintritt, die Rolle und die Qualifikationen.",
          "Gleicher Vor- und Nachname ohne gleiche Nummer ist nur ein Vorschlag zur Prüfung. Über den Namen wird nie zusammengeführt oder aktualisiert.",
          "Steht dieselbe Personalnummer in der Datei mehrfach, werden alle betroffenen Zeilen markiert; sie lassen sich nur überspringen oder klären.",
          "Dieselbe Datei kann für denselben Betrieb 30 Tage lang nicht noch einmal übernommen werden.",
        ],
        merke: "Wer eine Personalnummer mit einliest, vermeidet die meisten Rückfragen.",
      },
      {
        titel: "Wenn eine Meldung erscheint",
        text: "Die Meldungen nennen das Feld oder den Grund, nie den Inhalt der Zelle. In allen Fällen gilt: Es wurde nichts übernommen, solange die Übernahme nicht ausdrücklich als erfolgreich gemeldet wird.",
        schritte: [
          "„Die Datei ist leer“ oder „enthält keine Daten“: eine andere Datei wählen.",
          "„Dieses Dateiformat wird nicht unterstützt“, „OpenDocument-Tabellen (ODS) werden derzeit nicht unterstützt“ oder „Dateien mit Makros (xlsm) werden nicht gelesen“: als .xlsx oder CSV speichern.",
          "„Die Datei ist passwortgeschützt“: ohne Passwort speichern und erneut wählen.",
          "„Die Datei ist zu groß“, „zu viele Zeilen“, „zu viele Spalten“, „zu viele Tabellenblätter“: Datei verkleinern oder aufteilen.",
          "„Die Verarbeitung der Datei hat zu lange gedauert“ oder „benötigt zu viel Arbeitsspeicher“: eine kleinere, einfachere Datei verwenden.",
          "„Die Datei konnte nicht gelesen werden“: in Excel öffnen, neu speichern, erneut versuchen.",
          "„Gerade werden zu viele Dateien gleichzeitig gelesen“ oder „Gerade laufen zu viele Importe“: einige Sekunden warten, offene Importe abschließen oder abbrechen.",
          "„Nicht alle Pflichtspalten sind zugeordnet“: Nachname, Vorname und Einheit zuordnen.",
          "Hinweis zur Zeile, etwa „Nachname fehlt“, „E-Mail ungültig“, „Eintrittsdatum ungültig“, „Wochenstunden ungültig“: die Zeile in der Datei korrigieren; bis dahin lässt sie sich nur überspringen.",
          "„Einheit gibt es noch nicht“: zuordnen, von der Leitung anlegen lassen oder überspringen.",
          "„Die Bestätigung gehört nicht zur aktuellen Vorschau“ oder „Der Bestand hat sich seit der Vorschau geändert“: Vorschau neu erstellen. Es wurde nichts geändert.",
          "„Die Übernahme ist fehlgeschlagen. Bitte den Personalbestand prüfen“: die Personalliste ansehen, bevor erneut übernommen wird, und den Betreiber informieren.",
        ],
      },
      {
        titel: "Datenschutz beim Import",
        text: "Personaldaten gehören dem Betrieb. Der Import behandelt sie sparsam.",
        schritte: [
          "Die Datei wird nicht gespeichert. Der gelesene Inhalt liegt nur im Arbeitsspeicher und wird nach der Übernahme, beim Abbrechen, nach 30 Minuten ohne Aktivität oder spätestens nach zwei Stunden gelöscht. Ein Neustart des Dienstes löscht ihn ebenfalls; dann Datei erneut wählen.",
          "Im Protokoll stehen nur Zahlen, Codes und die Kennung der handelnden Person, nie Dateiname, Namen oder E-Mail-Adressen.",
          "Geschrieben wird nur, was die Vorschau gezeigt hat, nur in den eigenen Betrieb und nur mit den Rechten der angemeldeten Person.",
          "Eine KI liest keine Personaldaten mit. Der Import arbeitet ohne KI.",
          "Spalten, die der Import nicht kennt (zum Beispiel Konfession oder Wohnort), werden nicht gelesen und nicht übernommen.",
        ],
        merke: "Der Import ersetzt keine Prüfung durch den Datenschutz im eigenen Betrieb. Wann und ob er genutzt wird, entscheidet der Betrieb gemeinsam mit dem Betreiber.",
      },
      {
        titel: "Schichtzyklen aus einer Datei",
        text: "Noch nicht möglich.",
        schritte: [
          "Das Einlesen von Schichtmodellen und Schichtzyklen aus einer Datei ist nicht freigegeben. Schichtfolgen legst du wie in Schritt 4 beschrieben an.",
        ],
      },
    ],
  },

  /* ------------------------------------------------------------------ */
  {
    id: "probleme", titel: "Wenn etwas nicht stimmt", dauer: "Nachschlagen",
    einleitung: "Die Fälle, die in der Einführung am häufigsten auftreten.",
    abschnitte: [
      {
        titel: "Der Plan sieht falsch aus",
        text: "Meist liegt es an einem von drei Dingen.",
        schritte: [
          "Arbeiten zwei Gruppen gleichzeitig dieselbe Schicht? → Versatz prüfen unter Schichtfolge.",
          "Fängt der Zyklus am falschen Tag an? → Ankerdatum prüfen.",
          "Fehlen einzelne Personen? → Eintrittsdatum und Einheitenzuordnung prüfen.",
        ],
      },
      {
        titel: "Hunderte Befunde auf einmal",
        text: "Fast immer ein zu streng gesetzter Wert.",
        schritte: [
          "Ruhezeit auf zwölf Stunden gesetzt, obwohl elf gelten? → Verwaltung, Betrieb.",
          "Wochenstunden des Modells passen nicht zum Vertrag? → Schichtfolge, Kennzahlen prüfen.",
          "Mindestbesetzung höher als die Gruppenstärke? → Dienstarten prüfen.",
        ],
      },
      {
        titel: "Jemand kann nicht eingeteilt werden",
        text: "Die Ersatzliste nennt immer den Grund.",
        schritte: [
          "Ruhezeit — der Dienst läge zu dicht am vorherigen.",
          "Abwesend — Urlaub, krank oder Schulung.",
          "Qualifikation fehlt oder ist abgelaufen.",
          "Einsatzeinschränkung — keine Nacht, kein Alleindienst, Wiedereingliederung.",
        ],
        merke: "Steht dort nichts, ist die Person schlicht schon eingeteilt.",
      },
      {
        titel: "Eigenen Leitungszugang sperren",
        text: "Zum Beispiel, wenn dein Zugangscode in falsche Hände geraten ist.",
        schritte: [
          "Team → Personal, Karte „Eigenen Zugang sperren“. Zur Bestätigung SPERREN eintippen.",
          "Du wirst sofort auf allen Geräten mit diesem Code abgemeldet. Der Code gilt nie wieder; einen neuen gibt dir eine andere Leitung per Einladung.",
          "Es geht nur, wenn eine andere Leitung des Betriebs einen nutzbaren Zugang hat, mit dem sie sich schon angemeldet hat. Der Betreiber und eine hinterlegte Vertretung zählen nicht.",
          "Nach der Umstellung auf diese Fassung muss sich die zweite Leitung mit ihrem Zugangscode einmal neu anmelden. Frühere Anmeldungen mit Code sind nicht vermerkt.",
        ],
        merke: "Erst prüfen, ob die zweite Leitung hineinkommt, dann sperren.",
      },
      {
        titel: "Zwei Personen haben gleichzeitig gespeichert",
        text: "CENTRIC überschreibt nicht stillschweigend.",
        schritte: [
          "Es erscheint ein Hinweis mit Name und Zeit der anderen Speicherung.",
          "Der fremde Stand bleibt erhalten. Die eigene Änderung noch einmal vornehmen.",
        ],
        merke: "Ohne diesen Schutz würde bei zwei gleichzeitig arbeitenden Planern still Arbeit verloren gehen.",
      },
    ],
  },

  /* ------------------------------------------------------------------ */
  {
    id: "daten", titel: "Daten und Datenschutz", dauer: "5 Minuten",
    ziel: "mitnahme",
    einleitung: "Was gespeichert wird, wie lange, und wie man wieder herauskommt.",
    abschnitte: [
      {
        titel: "Datenmitnahme",
        text: "Jederzeit, in offenem Format, ohne Gebühr. Die CSV-Tabellen enthalten nicht jedes gespeicherte Feld.",
        schritte: [
          "Verwaltung → Datenmitnahme.",
          "Sieben Tabellen als CSV: Personalstamm, Dienstplan, Abwesenheiten, Zeiten, Anträge, Qualifikationen, Protokoll.",
          "Der Dienstplan des laufenden Jahres wird Tag für Tag ausgeschrieben — so lässt er sich in andere Systeme übernehmen.",
        ],
        merke: "Eine Dienstplanung ist betriebskritisch. Die Frage, wie man wieder herauskommt, gehört an den Anfang eines Vertrags, nicht ans Ende.",
      },
      {
        titel: "Auskunft und Löschung",
        text: "Rechte nach der Datenschutz-Grundverordnung.",
        schritte: [
          "Verwaltung → Datenschutz → Auskunft nach Artikel 15 für eine einzelne Person erzeugen.",
          "Aufbewahrungsdauer einstellen. Anonymisiert wird nicht von selbst, sondern mit dem von Hand ausgelösten „Löschlauf“.",
          "Das Änderungsprotokoll hält fest, wer wann was geändert hat.",
        ],
      },
    ],
  },
];
