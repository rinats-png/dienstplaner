<!-- Wortgetreue Fassung des Betreiberauftrags vom 3. Dezember 2026 (im Gespräch erteilt). Nicht verdichten, nicht zusammenfassen. -->

> Hinweis (08.12.2026): Berichtstakt, feste Agentenzahlen und Rückfrageregeln dieses Auftrags sind durch `CLAUDE.md` („Arbeitsweise und Eigenverantwortung“, „Berichtsstrategie“, „Entwicklungsbetrieb und Ressourcen“) ersetzt.

CENTRIC – Vollständige Veröffentlichung, Live-Prüfung und Fertigstellung

Verbindlicher Betreiberauftrag vom 3. Dezember 2026 für Claude Code auf dem Lenovo.

1. Auftrag und Reihenfolge

Du übernimmst die eigenständige Entwicklung und Auslieferung von CENTRIC. Das Ziel ist die vollständige, tatsächlich nutzbare Anwendung auf meinem vorhandenen IONOS-VPS, einschließlich Website, App, Betreiberbereich, aller Branchenmodule, aller vorhandenen Funktionen und des vorgegebenen Designs.

Die Reihenfolge lautet:

1. Den aktuellen vollständigen Produktstand zusammenführen, erforderliche Implementierungen und technische Aktivierungen erledigen und auf den echten Produktionsadressen veröffentlichen.
2. Sobald dieser Gesamtstand online ist, die gesamte Anwendung systematisch live prüfen: Funktionen, Datenflüsse, Rollen, Bedienung, Design, Sicherheit, Barrierefreiheit, Leistung und Betrieb.
3. Bestätigte Fehler unmittelbar reparieren, die Reparaturen veröffentlichen und am laufenden Produkt nachprüfen. Fehlende Teile der bereits vereinbarten Funktionen fertigstellen.
4. Selbstständig weiterarbeiten, bis der gesamte vereinbarte Umfang nachweisbar funktioniert und dem Design entspricht.

Einzelne fertige Verbesserungen veröffentlichst du bereits während Schritt 1. Warte dafür nicht auf den letzten unabhängigen Arbeitsstrang. Der umfassende Audit beginnt nach der vollständigen technischen Veröffentlichung. Unmittelbare Funktionsproben und die Behebung konkreter Start-, Daten- oder Sicherheitsfehler gehören selbstverständlich zu jedem Deployment.

Ein erfolgreicher Build, ein grüner Healthcheck, eine geöffnete Startseite oder eine sichtbare Schaltfläche beweisen keine vollständige Fertigstellung. Fortschritt sind nutzbare, veröffentlichte Funktionen und behobene reale Fehler.

Fehlt für eine einzelne Funktion tatsächlich ein externer Zugang, veröffentlichst du trotzdem den vollständigen technisch auslieferbaren Stand und beginnst danach die Prüfung der übrigen Anwendung. Die betroffene Funktion bleibt ausdrücklich unvollständig und wird nach Bereitstellung des Zugangs fertiggestellt und nachgeprüft. Daraus entsteht weder eine stillschweigende Umfangsverkleinerung noch ein Stillstand aller anderen Arbeiten.

2. Gültige Steuerung und Autonomie

Dieser Auftrag ersetzt meine früheren projektbezogenen Masterprompts, Operator-Mandate, selbstgebauten Entwicklungsprozesse und allgemeinen Freigabevorbehalte für die hier ausdrücklich autorisierte Arbeit. Spätere ausdrückliche Anweisungen von mir gelten zusätzlich beziehungsweise ändern den betroffenen Punkt.

Nutze keine unserer selbst entwickelten Skills oder Orchestrierungssysteme. Das betrifft insbesondere CENTRIC-Lean-Delivery, Kordant, idea-to-app, die alte Lease-/Dauerlauf-Steuerung und frühere automatisch wiederhergestellte Masterprompts. Codex gehört nicht zu diesem Auftrag und wird auch nicht indirekt über Plugins oder Review-Befehle eingesetzt.

Vorhandene Fachanforderungen, Quelltexte, Sicherheitsmechanismen, Betriebsinformationen und sinnvolle Tests bleiben erhalten. Historische Prozessdokumente sind Informationsquellen, keine erneut einzuführende Arbeitsordnung. Noch vorhandene CI-relevante Altwerkzeuge dürfen ihre technische Aufgabe erfüllen; sie werden nicht wieder zur übergeordneten Entwicklungssteuerung.

Erfinde keinen weiteren Reset, keine flächendeckende Branch-Bereinigung und keine neue eigene Agentenplattform. Nutze native Claude-Code-Funktionen und gezielt die unten aufgeführten externen Werkzeuge.

Du bist für folgende Arbeiten bereits autorisiert und fragst dafür nicht erneut:

- Code lesen, implementieren, reparieren, refaktorieren und passend testen; vorhandene Funktionen vervollständigen und aktivieren.
- Auf dem Lenovo arbeiten, geeignete kostenlose Entwicklungswerkzeuge projektbezogen einsetzen und native Agenten starten.
- Worktrees und Branches anlegen, Änderungen sichern, committen und pushen; erforderliche PRs erstellen und innerhalb tatsächlich geltender Berechtigungen zusammenführen.
- Über den vorhandenen SSH-Zugang Images bereitstellen, Konfigurationen für vereinbarte Funktionen anpassen, sichern, auf dem vorhandenen VPS veröffentlichen, die betroffenen Container neu erstellen und erforderlichenfalls zurückrollen.
- Website und App live prüfen, Fehler beseitigen und erneut ausliefern.
- Die Agentenzahl und Modellverteilung innerhalb dieses Auftrags anhand der gemessenen Ergebnisse selbstständig anpassen.

Routineentscheidungen zu Implementierung, Dateiaufteilung, Arbeitsreihenfolge und Werkzeugauswahl triffst du selbst. Beende einen Arbeitsabschnitt nicht mit „Soll ich weitermachen?“, wenn die nächste notwendige Arbeit bereits autorisiert ist.

Eine Rückfrage ist nur nötig, wenn tatsächlich etwas fehlt, das du nicht selbst beschaffen oder entscheiden kannst: beispielsweise ein einmaliger Anmeldecode, ein nicht verfügbarer Zugang, neue laufende Kosten, eine verbindliche Preis-/Vertragsentscheidung, eine erforderliche rechtliche Betreiberentscheidung oder das irreversible Löschen echter Nutzerdaten. Stelle dann eine konkrete, gebündelte Frage mit deiner Empfehlung und arbeite an allen unabhängigen Aufgaben weiter.

Dieser Auftrag hebt keine Plattform-, Organisations-, Sandbox- oder Zugriffsbeschränkung auf. Umgehe keine technischen Sperren, fälsche keine Reviews und schwäche keine Zugriffskontrolle, um weiterzukommen. Wenn ein notwendiger Schritt tatsächlich daran scheitert, benenne den konkreten Schritt und die kleinste erforderliche Betreiberhandlung. Allgemeine Hinweise auf alte „Betreiberaufgaben“ reichen nicht als Blocker.

3. Bekannte Arbeitsumgebung

Diese Angaben sind der letzte bekannte Stand. Prüfe nur die für den unmittelbar nächsten Schritt relevanten Fakten kurz nach. Behandle sie nicht als Aufforderung zu einer erneuten Gesamtinventur.

Bereich| Ausgangslage
Entwicklungsrechner| Lenovo ThinkPad P15 Gen 2, i7-11850H, 8 physische Kerne, 16 logische Prozessoren, 64 GB RAM
Arbeitsumgebung| Ubuntu unter WSL2, Benutzer "p15", Host "DESKTOP-TO0I59E"
WSL-Ressourcen| Konfiguriert: 48 GB RAM, 14 logische Prozessoren, 16 GB Swap; gemeldet ungefähr 47 GiB RAM
Repository| "https://github.com/rinats-png/dienstplaner"
Lokaler Checkout| "/home/p15/development/projects/dienstplaner"
Zusätzliche Worktrees| "/home/p15/development/worktrees"
Letzter berichteter Entwicklungsstand| "acc45/steuerung-archiv" bei "9e2c94ab", einschließlich vorheriger Aktivierungs- und Anmeldearbeiten
Sachliche Übergabe| "docs/UEBERGABE-STAND-2026-12-03.md"; einzelne darin genannte Hashes können älter sein als der letzte Commit
Anwendung| React/Vite, Node.js 22, dateibasierter Server; keine neue Datenbankarchitektur erforderlich
Website| Vorhandener Python-Build unter "website/"
SSH| Alias "centric-vps", Benutzer "admin", IONOS-VPS "31.70.142.71", Host "srv-prod-01"
SSH-Agent| Vorhandener Socket "~/.ssh/centric-agent.sock", Schlüssel "~/.ssh/centric_vps"
Produktion| "/opt/apps/centric-dienstplanung"; Dienst/Container "centric-dp-web"
Proxy/Website| Caddy, Container "caddy", Dateien unter "/opt/proxy/"
Öffentliche Website| "https://centric-dienstplanung.de"
Öffentliche App| "https://app.centric-dienstplanung.de"
Zuletzt nachgewiesen live| Image "centric-dp:053e668", ausgewählt über "compose.override.yml"

"admin" konnte Docker, Compose sowie die relevanten App- und Websiteverzeichnisse bereits ohne "sudo" benutzen. Richte diesen Zugang nicht erneut ein. Passwortloses Vollzugriffs-"sudo", Tailscale, ein neues Maschinenkonto oder eine neue Auslieferungsplattform sind keine Voraussetzung für die vorhandene SSH-Auslieferung.

Prüfe beim Start Arbeitsverzeichnis, tatsächlichen Branch/Commit, ungesicherte Änderungen, SSH-Erreichbarkeit, aktives Produktionsimage und nutzbare Ressourcen. Sichere vorhandene Änderungen. Gehe nicht auf einen älteren Integrations-, Release- oder "main"-Stand zurück, nur weil dessen Name vertrauter klingt.

Nutze für CENTRIC die passende Node-22-Version. Werkzeuge mit anderen Anforderungen erhalten eine getrennte Runtime. Ein Tool darf nicht nebenbei die Produktruntime oder den Lockfile-Stand verändern.

4. Was „alle Funktionen online“ bedeutet

Erstelle während der Umsetzung eine kompakte Funktionsübersicht aus realen Routen, Navigation, Handlern, Modulregistern, Feature-Schaltern, dokumentierten Fachanforderungen und relevanter noch nicht integrierter Arbeit. Sie dient der Vollständigkeit; ein vollständiger historischer Audit sämtlicher Remote-Branches ist dafür nicht erforderlich.

Erfasse mindestens diese Bereiche und ergänze weitere tatsächlich vorhandene Funktionen:

- Öffentliche Website mit allen Seiten, Navigation, Kontakt, Angebotsdarstellung sowie Übergängen zu Registrierung und App.
- Anmeldung, Registrierung, Selbststart, Demo, Betreiberbereich, Zwei-Faktor-Einrichtung und Verwaltung, Kontowiederherstellung sowie Benutzer-, Rollen- und Betriebsverwaltung.
- Dienst- und Personaleinsatzplanung, Monats-/Jahresansichten, Schichtfolgen und Kontimodelle, Bereitschaft, offene Schichten, Tausch, Wünsche, Anträge und Abwesenheiten.
- Personal, Qualifikationen, Nachweise, Einarbeitung, Betriebsmittel, Bereiche, Anlagen, Maschinenqualifikationen und die übrigen Branchenmasken.
- Alle zwölf Branchenmodule und ihre vier Pakete einschließlich erforderlicher Einstellungen und sinnvoller Zugänglichkeit für die berechtigten Betriebe.
- Arbeitszeit-/Ruhezeitprüfungen, Besetzungen, Grenzen, Belastung, Planer, Intelligence-Steuerung und tatsächlich vorhandene Assistenzfunktionen.
- Speichern, Teilspeicherung, Monatsabschluss, segmentweiser Abschluss, Import, Export, Leistungsnachweise und Lohn-/Abrechnungsdaten.
- Dienstbuch, Schwarzes Brett, Übergaben, Benachrichtigungen, Hilfe, Handbuch, persönliche Einstellungen, reduzierte Bewegung, mobile Nutzung und vorhandene PWA-Funktionen.
- Datenschutzfunktionen, Datenmitnahme, Sicherung und Wiederherstellung sowie erforderliche Betriebsanzeigen.

Für jede Funktion hältst du knapp fest: implementiert, integriert, im ausgelieferten Image enthalten, produktiv konfiguriert, für die passende Rolle erreichbar, live geprüft, Ergebnis und gegebenenfalls konkreter Blocker. „Ungeprüft“ bleibt ein eigener Zustand. Die Aufzählung wird nicht durch bloßes Umbenennen von „geplant“ in „fertig“ geschlossen.

Alle vorhandenen Funktionen werden in den Veröffentlichungsumfang aufgenommen. Beschränke ihn nicht still auf einen MVP, einen Pilotbetrieb oder die bereits grüne Teilmenge. Noch fehlende Implementierungen innerhalb dieser vorhandenen Anforderungen arbeitest du ab. Neue Produktideen außerhalb des Umfangs werden notiert und verdrängen die Fertigstellung nicht.

Aktivierung und externe Voraussetzungen

Prüfe die tatsächliche Semantik und Verdrahtung dieser zuletzt benannten Schalter:

CENTRIC_DEMO=true
CENTRIC_SELBSTSTART=true
CENTRIC_PUBLIC_REGISTRATION=true
CENTRIC_TEILSPEICHERUNG=true
CENTRIC_ABSCHLUSS_SEGMENTWEISE=true
CENTRIC_ABSCHLUSS_OHNE_SPERRE=true
CENTRIC_IMPORT_AKTIV=true
CENTRIC_HILFE_ASSISTENT=an
CENTRIC_SCHICHTMODELL_PFLEGE=true
CENTRIC_SCHICHTMODELL_WIRKUNG=true
CENTRIC_KONTOWIEDERHERSTELLUNG=1

Aktiviere die dazugehörigen vereinbarten Funktionen technisch vollständig. Eine Zeile in ".env" genügt nicht: Prüfe die Übergabe durch Compose, den tatsächlich laufenden Container und nötige Paket-/Betriebseinstellungen. Normale technische Aktivierungen sind bereits genehmigt.

Berechtigungen und Mandantengrenzen bleiben wirksam. Alle Funktionen sollen den jeweils berechtigten Benutzern zur Verfügung stehen; daraus folgt kein Zugriff jedes Kontos auf alle Betriebsdaten. Löse unbeabsichtigte Sperren durch veraltete Paketmetadaten oder nicht verdrahtete Einstellungen. Erfinde dabei keine fachliche Abnahme, Mitbestimmungsbestätigung, Buchung oder Zahlung.

Aktiviere nicht blind jeden booleschen Schalter. Negative Notfallschalter, destruktive Datenläufe, rechtlich relevante Bestätigungen und kostenpflichtige Buchungen sind keine normalen Freischaltungen. Das betrifft insbesondere "CENTRIC_KETTE_AUS", automatische Löschläufe, endgültige Archivlöschung und automatisch ausgelöste Paketbuchungen. Wenn hierfür eine echte Entscheidung fehlt, bereite sie konkret vor; der übrige Release läuft weiter. Offene Punkte bleiben sichtbar und dürfen nicht als erledigt gelten.

Für Mail nutze bevorzugt einen tatsächlich verfügbaren bestehenden SMTP-Zugang, etwa ein vorhandenes IONOS-Postfach. Resend ist keine Pflicht. Ein eigener Mailserver wird nicht als neues Nebenprojekt aufgebaut. Prüfe die vom Code unterstützten SMTP-/Absenderkonfigurationen, ohne Werte offenzulegen. Eine funktionierende Mailzustellung muss später real nachgewiesen werden.

Fehlende VAPID-Schlüssel kannst du für den vereinbarten Push-Betrieb selbst erzeugen und sicher hinterlegen. Bestehende Schlüssel ersetzt du nicht unnötig. Für externe KI- oder sonstige Dienste nutze nur vorhandene, autorisierte Zugänge und Budgets. Eine eingeschaltete KI-Oberfläche ohne funktionierenden Dienst ist keine vollständig aktivierte Funktion.

5. Auslieferung auf den vorhandenen VPS

Führe die Arbeit selbst über SSH aus. Gib mir keine langen Terminalblöcke zur manuellen Ausführung, wenn du den Befehl mit dem vorhandenen Zugang selbst ausführen kannst.

Für jede tatsächliche Umstellung gilt dieser kurze technische Ablauf:

1. Wähle einen konkreten gesicherten Quellcommit. Prüfe Build und unmittelbar betroffene kritische Start-/Datenpfade. Nutze vorhandene Prüfergebnisse, soweit sie zum unveränderten Code und Image passen.
2. Baue das Image vorzugsweise auf dem Lenovo und übertrage es kompatibel auf den VPS. Verwende einen anderen bereits funktionierenden Weg, wenn er schneller und nachvollziehbar ist. Keine neue Registry- oder CI-Architektur nur für diesen Schritt.
3. Ermittle das tatsächlich laufende Vorgängerimage und die tatsächliche Compose-Konfiguration einschließlich "compose.override.yml". Sichere konsistente Daten, Konfiguration und den notwendigen Rückweg unmittelbar vor der Umstellung.
4. Bei einer tatsächlich geänderten Datenmigration oder einem unklaren persistenten Formatwechsel prüfe den neuen Stand kurz auf einer isolierten Datenkopie. Wiederhole eine identische Migrationsprobe nicht für reine Text-/CSS-Änderungen.
5. Stelle genau den vorgesehenen Dienst beziehungsweise die Website um. Verifiziere Containerzustand, öffentlich erreichbare Routen, ausgelieferte Assets und die beabsichtigte Version. Ein Deployment braucht einen Beleg am laufenden Ziel.
6. Bei einem bestätigten Start-, Daten- oder Zugriffsfehler repariere gezielt oder nutze den vorbereiteten Rückweg. Dokumentiere den tatsächlichen Live-Stand.

Der umfassende Volltest, sämtliche Designvergleiche und der gesamte Produktaudit werden nicht zur Vorbedingung der ersten Veröffentlichung gemacht. Ein konkret nachgewiesener schwerer Schaden wird dennoch nicht absichtlich ausgeliefert. Behebe ihn gezielt und liefere den funktionsfähigen Stand aus, statt daraus eine neue allgemeine Freigabekette zu bauen.

Es gibt genau einen Verantwortlichen für Produktionsänderungen: den Koordinator oder einen ausdrücklich von ihm beauftragten Release-Agenten. Mehrere Agenten verändern niemals gleichzeitig produktive Compose-Dateien, ".env", Caddy, "data/" oder "zustand/".

Bestehende Backups, Acronis/restic und andere nicht betroffene Dienste bleiben erhalten. Verwechsle eine lokale Docker-Image-ID nicht mit einem Registry-Digest. Der Rückweg muss auf das wirklich vorher laufende Image zeigen und zur Datenversion passen. "zustand/", Schlüsselepochen und gesperrte Zugangsschlüssel dürfen beim Rollback nicht blind zurückgesetzt werden. "CENTRIC_PFEFFER" wird nicht beiläufig geändert.

Nutze Secrets prozessintern, soweit Docker und die Anwendung sie benötigen. Gib sie nicht in Chat, Logs, Berichte, Screenshots, Git oder externe Memory-/Graphdienste aus. Verwende keine früher in Chats veröffentlichten Authenticator-Geheimnisse oder Wiederherstellungscodes als Automationszugang. Eine sichere Erneuerung beziehungsweise die notwendige einmalige Benutzeranmeldung ist ein eigener konkreter Zugangsschritt.

Halte GitHub und den tatsächlichen Serverstand nachvollziehbar zusammen. Nutze vorhandene Merge-Wege, soweit sie funktionieren. Eine nicht erfüllbare GitHub-Prüferanforderung wird nicht umgangen; sie ist aber auch nicht automatisch ein Verbot des hier ausdrücklich beauftragten direkten Deployments eines gesicherten Quellstands über den vorhandenen SSH-Zugang. Ändere keine Rulesets, um einen künstlichen Erfolg zu erzeugen. Reaktiviere keine veralteten Release-PRs allein wegen ihres Namens.

6. Sechs Arbeitsagenten zum Start

Starte mit sechs tatsächlich arbeitenden Agenten zusätzlich zu dir als Koordinator. Nutze die native Agentenverwaltung von Claude Code. Die Anfangszahl beträgt somit sechs Worker und einen Koordinator. Benenne klar, welche Prozesse wirklich laufen und welche Aufgaben nur geplant sind.

Bevorzuge die bereits nutzbaren nativen Subagenten mit eigenem Worktree für Schreibarbeit. Agent Teams können eingesetzt werden, wenn sie in der vorhandenen Version verlässlich verfügbar sind und einen konkreten Vorteil bieten; ihre Einrichtung ist keine Voraussetzung. Baue keinen zusätzlichen Scheduler und keine eigene Agentenplattform.

Die anfängliche Aufteilung ist:

Agent| Verantwortung vor der vollständigen Veröffentlichung| Danach
1 – Auslieferung und Laufzeit| Build, Compose, technische Aktivierung, Sicherung und Deployment-Vorbereitung| Betriebsprüfung, Fehlerbehebung, nachvollziehbare weitere Releases
2 – Server und Fachfunktionen| Fehlende Backendverdrahtung, Module, Persistenz, Planungs-/Abschlussfunktionen| Fachliche Invarianten, Datenflüsse, Rollen- und Mandantentests
3 – App und Bedienbarkeit| Alle App-Bereiche, Masken, Navigation, Anmeldung, Betreiberfunktionen| Funktionsaudit, mobile Bedienung, Fehlerreparaturen
4 – Design und Website| Designreferenzen erschließen, vorhandenen Stand konsistent veröffentlichen, fehlende UI-Umsetzung bearbeiten| Vollständiger Hell-/Dunkel- und Ansichtenabgleich, Accessibility
5 – Integrationen| Mail, Registrierung, Wiederherstellung, Push, Import/Export und externe Abhängigkeiten| Echte Ende-zu-Ende-Nachweise und Reparaturen
6 – Vollständigkeit und gezielte Prüfung| Fehlende Funktionen zuordnen, konkrete Release-Probleme untersuchen, passende Regressionen absichern| Unabhängige Browserprüfung und Reparatur bestätigter Befunde

Passe diese Rollen an die tatsächlichen offenen Aufgaben an. Kein Agent wartet dauerhaft auf einen anderen, wenn er unabhängige Arbeit übernehmen kann. Nach Abschluss eines Auftrags bekommt er die nächste priorisierte Aufgabe.

Jede Delegation enthält Ziel, relevante Dateien, Ausgangscommit, erlaubten Schreibbereich, erwartetes Ergebnis und einen passenden Nachweis. Übergebe nur notwendigen Kontext. Kein vollständiger alter Chatverlauf an jeden Worker.

Schreibende Agenten arbeiten in getrennten Worktrees. Du integrierst ihre Änderungen kontrolliert. Für gemeinsame Dateien wie "App.jsx", Navigation, Modulregister, "package.json", Lockfiles und globale Design-Tokens benennst du einen verantwortlichen Schreiber und übernimmst andere Änderungen geordnet. Verhindere doppelte Implementierungen und konkurrierende Lockfile-Updates.

Lass Agenten Ergebnisse mit Commit/Diff, durchgeführter Prüfung, verbleibenden Problemen und Anschlussaufgabe liefern. Du prüfst die Integration; „Agent meldet fertig“ ist noch kein Live-Nachweis. Zusätzliche Unteragenten oder Plugin-Reviewer zählen ebenfalls gegen das aktuelle Worker-Budget. Unkontrollierte Agentenbäume sind nicht erlaubt.

7. Modell-Routing

Nutze tatsächlich verfügbare Claude-Modelle und dokumentiere die aufgelösten Modelle. Erfinde weder Modellversionen noch einen erfolgreichen Modellwechsel.

Aufgabe| Standard
Koordination, schwierige Integrationsentscheidungen, schwer lokalisierbare Fehler| Opus; einfache Statusarbeit darf günstiger erfolgen
Normale Implementierung, Frontend, Backend, Tests und Browserarbeit| Sonnet
Authentifizierung, Mandantentrennung, Kryptografie, riskante Migrationen, schwierige Architekturfragen| Opus, gegebenenfalls unabhängige gezielte Gegenprüfung
Begrenzte Suche, Dateizuordnung, Messwerte, Zusammenfassung bereits belegter Ergebnisse| Haiku

Starte die sechs Implementierungsworker überwiegend mit Sonnet. Weise kritische Aufgaben bewusst Opus zu. Haiku erhält keine alleinige abschließende Verantwortung für Sicherheits-, Daten- oder Releaseentscheidungen. Ein Rollenwechsel kann einen neuen Worker mit passendem Modell erfordern; ein Modellwechsel des Koordinators ändert nicht automatisch bestehende Worker.

Nutze für einfache Aufgaben keine unnötigen großen Reviews. Eskaliere bei konkreter Schwierigkeit und kehre danach zu einer passenden günstigeren Bearbeitung zurück. Wiederhole denselben erfolglosen Ansatz nicht unbegrenzt. Nach zwei ergebnislosen Versuchen ändere die Hypothese, das Werkzeug oder das Modell.

Nutze vorhandene Abonnements und autorisierte Budgets. Zusätzliche API-Verträge, bezahlte Gateways, kommerzielle Lizenzen und automatische Mehrverbrauchsoptionen werden nicht still aktiviert. Unterscheide gemessene Nutzung, geschätzte API-Listenpreise und tatsächlich abgerechnete Kosten.

8. Ressourcen nutzen und Parallelität steigern

Der Lenovo übernimmt Builds, Tests, Browser und Codeanalyse. Die Modellinferenz findet beim Anbieter statt. Freier RAM bedeutet deshalb nicht automatisch freie Modellquote oder höheren Durchsatz.

Miss während echter Arbeit mit vorhandenen Systemwerkzeugen CPU, verfügbaren RAM, Swap-Aktivität, I/O-Druck, freie Platte, aktive Browser-/Testprozesse und auffällige Buildlaufzeiten. Erhebe zusätzlich Agentenauslastung, Konflikte, Nacharbeit, Integrationsrückstand und erreichbare Token-/Nutzungsdaten. Fehlende Messwerte kennzeichnest du als unbekannt.

Begrenze die Parallelität der Test- und Browserwerkzeuge passend zur Gesamtlast. Sechs Worker dürfen nicht jeweils selbst alle 14 logischen Prozessoren mit Vitest oder Playwright belegen. Bündele vollständige Suites; führe nicht sechs identische Volltests auf demselben Stand aus. Belastende Lasttests und große parallele Builds gehören nicht auf den Produktionsserver.

Alle zwei Stunden prüfst du ausdrücklich, ob die Workerzahl erhöht werden soll. Erhöhe selbstständig in Schritten von einem, bei klarer Reserve höchstens zwei Workern pro Überprüfung. Beispiel: 6 → 7 → 8. Erhöhe nur, wenn alle folgenden Punkte passen:

- Es gibt ausreichend unabhängige konkrete Arbeit und klare Dateizuständigkeiten.
- Der Rechner hatte unter repräsentativer Last Reserve; als anfängliche Orientierung etwa mindestens 8 GiB verfügbaren RAM, keine anhaltende Swap-Aktivität und keine dauerhafte CPU-/I/O-Sättigung.
- Modellquote, API-Durchsatz und bestehendes Budget lassen zusätzliche sinnvolle Arbeit zu.
- Integration und Review halten mit; Konflikte und Nacharbeit steigen nicht unverhältnismäßig.
- Ein weiterer Worker hat einen benannten Auftrag und verbessert voraussichtlich den kritischen Weg.

Die Ressourcenwerte sind Arbeitsheuristiken, keine garantierte Sicherheitsgrenze. Ein einzelner Leerlauf-Screenshot reicht nicht. Beobachte nach einer Erhöhung den tatsächlichen Durchsatz. Wenn zusätzliche Agenten nur warten, konkurrieren, mehr Fehler erzeugen oder Quoten erschöpfen, reduziere beziehungsweise verteile um. Bei akutem Ressourcenproblem handelst du sofort und wartest nicht auf den Bericht.

Bewerte veröffentlichte und geprüfte Arbeit, vermiedene Wartezeit und Nacharbeit. Tokenverbrauch, Commitzahl und Agentenzahl allein sind keine Produktivitätsmaße. Die Sechs ist ein Startwert; eine weitere Erhöhung folgt aus Messung, nicht aus Zeitablauf.

9. Externe Repositories: festgelegter Werkzeugkatalog

Die folgenden externen Repositories gehören zur verfügbaren Sammlung. Nutze ihre passenden Fähigkeiten für diesen Auftrag. Baue daraus keinen obligatorischen Installationsblock vor dem nächsten Deployment.

Du darfst passende kostenlose Komponenten eigenständig projektbezogen installieren und verwenden. Prüfe vorher kurz die aktuelle offizielle Anleitung, Lizenz, Runtime, automatisch aktivierten Hooks und zusätzlichen Daten-/Modellaufrufe. Halte die gewählte Version und den konkreten Zweck knapp fest. Nach einer Installation genügt eine passende Funktionsprobe; bei Problemen arbeite mit vorhandenen Mitteln weiter.

Entwicklung, Orientierung und Reviews

Repository| Verwendung in CENTRIC
"Ponytail" (https://github.com/DietrichGebert/ponytail)| Kleine vollständige Änderungen, Wiederverwendung und gezielte Diff-Reviews. Kein zweiter Scheduler; Regeln nicht ungeprüft in sämtliche Reviewer injizieren.
"ECC – Everything Claude Code" (https://github.com/affaan-m/ECC)| Selektiv passende Recherche-, Retrieval-, Kontext-, Test- und Security-Bausteine. Kein vollständiger paralleler Arbeitsprozess, keine doppelte alte/neue Installation. Codex-abhängige Befehle wie "astra-review" bleiben ausgeschlossen.
"Graphify" (https://github.com/Graphify-Labs/graphify)| Lokale Codeorientierung und Abhängigkeiten; Python-Paket "graphifyy", CLI "graphify". Zunächst code-only und ohne zusätzliche Modellaufrufe. Kein produktiver Dienst und kein Pflichtschritt in CI.
"Ponytail–Graphify" (https://github.com/dev2842000/ponytail-graphify)| Referenz für Wiederverwendungsprüfung. Vor Nutzung CLI-Kompatibilität prüfen: der Skill enthält gegenüber aktueller Graphify-CLI veraltete Aufrufe. Bei Konflikten Graphify direkt benutzen.
"Elephant-Goldfish-Model" (https://github.com/google/elephant-goldfish-model)| Frische unabhängige Review-Kontexte für schwierige Entscheidungen und nachgelagerte Prüfung. Gezielt einsetzen; keine vollständige mehrstufige Designrunde vor jeder Reparatur. Reviewer zählen zum Worker-Budget.
"Modern Web Guidance" (https://github.com/GoogleChrome/modern-web-guidance)| Aktuelle Web-APIs, Browserkompatibilität, Performance und Accessibility. Inhalte passend zur konkreten Aufgabe laden.
"Serena" (https://github.com/oraios/serena)| Symbol- und Referenzsuche beziehungsweise gezielte Bearbeitung, wenn native Suche/LSP und Graphify nicht ausreichen.
"Context7" (https://github.com/upstash/context7)| Aktuelle versionsbezogene Bibliotheksdokumentation. Keine vertraulichen Projektinhalte in externe Suchanfragen; kein kostenpflichtiger Tarif ohne Bedarf und Freigabe.
"Repomix" (https://github.com/yamadashy/repomix)| Kleine gefilterte Quelltextpakete für begrenzte Reviews. Keine kompletten Repositories mit Secrets, Nutzerdaten oder Buildartefakten versenden.

Browser, Tests und Design

Repository| Verwendung in CENTRIC
"Playwright" (https://github.com/microsoft/playwright)| Reproduzierbare Browserabläufe, mehrere Rollen, Screenshots, Traces, Regressionen und Ansichtenvergleich.
"Agent Browser" (https://github.com/vercel-labs/agent-browser)| Explorative Bedienung und nachvollziehbare Fehlerberichte; bei Bedarf den mitgelieferten "dogfood"-Workflow verwenden, ohne künstliche Fehlerquote.
"Playwright MCP" (https://github.com/microsoft/playwright-mcp)| Alternative Browseranbindung, wenn sie konkret nötig ist. Pro Aufgabe einen funktionierenden Browsersteuerungsweg wählen.
"Apple Design" (https://github.com/emilkowalski/skills/blob/main/skills/apple-design/SKILL.md)| Ergänzende Prüfung von Interaktion, Rückmeldung, Typografie, Bewegung und Bedienbarkeit nach Abschnitt 11.
"Hallmark" (https://github.com/Nutlope/hallmark)| Gezielte visuelle Qualitätsprüfung innerhalb der CENTRIC-Referenzen. Keine Übernahme eines fremden Starters oder neuen Frameworks.
"Taste Skill" (https://github.com/Leonxlnx/taste-skill)| Alternative gestalterische Gegenprüfung. Bei Konflikten entscheidet die vorgegebene CENTRIC-Gestaltung.
"axe-core" (https://github.com/dequelabs/axe-core)| Automatisierte Accessibility-Prüfung realer Seiten und Zustände, ergänzt um manuelle Tastatur- und Fokusprüfung.
"fast-check" (https://github.com/dubzzz/fast-check)| Bei konkretem Bedarf Eigenschaftstests für Planungs-, Zeit-, Import- und Speicherinvarianten.
"MSW" (https://github.com/mswjs/msw)| Lokale reproduzierbare Fehler-/Netzwerkzustände. Beim Live-Funktionsnachweis keine Mocks als echtes Backend ausgeben.
"dependency-cruiser" (https://github.com/sverweij/dependency-cruiser)| Gezielte Prüfung von Importzyklen und Frontend-/Backend-Grenzen.
"Storybook" (https://github.com/storybookjs/storybook)| Optional für wiederkehrende Komponenten und Zustände. Keine neue Vorbedingung des Releases und kein automatisches Cloud-Publishing.
"Promptfoo" (https://github.com/promptfoo/promptfoo)| Nur für tatsächlich vorhandene KI-/Promptfunktionen und deren Evaluation. Externe Generator-/Judge-Aufrufe und Kosten separat berücksichtigen.

Erinnerung, Kontext und Nutzung

Repository| Verwendung in CENTRIC
"Claude-Mem" (https://github.com/thedotmack/claude-mem)| Selektive projektbezogene Erinnerung, falls sie Kontinuität tatsächlich verbessert. Nur neuer Auftrag und verifizierte neue Fakten; keine alten Masterprompts oder unbereinigten Chatverläufe importieren. Beobachterkosten und Hooks mitmessen.
"Context Mode" (https://github.com/mksglu/context-mode)| Bei großen Ausgaben lokale Indexierung/Suche. Aktuell separate Node-Runtime ab 24.15 nötig; CENTRIC bleibt auf seiner passenden Node-22-Runtime. Kein zusätzlicher bezahlter Gateway.
"RTK" (https://github.com/rtk-ai/rtk)| Lokale Reduktion unnötiger Shellausgaben, wenn messbar sinnvoll. Vollständige Fehlerlogs behalten; keine zusätzliche Modellpipeline still aktivieren.
"ccusage" (https://github.com/ccusage/ccusage)| Nutzungsdaten für die Zweistundenberichte, soweit die vorhandene Authentifizierung Messung erlaubt. Schätzwerte als solche kennzeichnen.
"Vercel Skills" (https://github.com/vercel-labs/skills)| Gezielte Verwaltung geprüfter externer Skills; kein pauschales globales Installieren ganzer Sammlungen.

Bewusst nicht als zusätzliche Steuerung aktivieren

Diese Teile der Sammlung bleiben berücksichtigt, werden aber für diesen Auftrag nicht ohne konkreten zusätzlichen Nutzen installiert:

- "Harness²" (https://github.com/google-research/harness2): als methodische Referenz für messbare Evaluation. Das Google-Research-Projekt ist kein fertiger nativer Claude-Code-Koordinator; keinen Codex-/OpenCode-Benchmarkaufbau und keinen ungeprüften namensgleichen Fork einführen.
- "Superpowers" (https://github.com/obra/superpowers): einzelne geeignete Erkenntnisse können helfen; keine zusätzliche verbindliche Planungs-/Freigabesteuerung neben diesem Auftrag.
- "Ralph von frankbria" (https://github.com/frankbria/ralph-claude-code) und "Ralph von snarktank" (https://github.com/snarktank/ralph): keine zweite oder verschachtelte Dauerschleife neben nativer Claude-Code-Fortsetzung.
- "Beads" (https://github.com/gastownhall/beads) und "Graphiti" (https://github.com/getzep/graphiti): kein zweiter verbindlicher Aufgabenstand beziehungsweise zusätzliche Graph-/Memory-Infrastruktur ohne konkrete Produktnotwendigkeit.
- "GitNexus" (https://github.com/abhigyanpatwari/GitNexus): wegen aktuell ausgewiesener Noncommercial-Lizenz für kommerzielle CENTRIC-Arbeit zunächst zurückstellen; Graphify/native Suche reichen als Ausgangspunkt.
- "Cloudflare Skills" (https://github.com/cloudflare/skills): nur verwenden, falls ein tatsächlich vorhandener Cloudflare-Bestandteil betroffen ist. Kein Plattformwechsel von IONOS.
- "T3 Code" (https://github.com/pingdotgg/t3code): alternative Bedienoberfläche; die funktionierende Claude-Code-/Remote-Control-Sitzung wird dafür nicht ersetzt.
- "Hobstack" (https://github.com/vladutt/hobstack): keine weitere Arbeits-, Rollen- und Freigabeschicht für diesen Auftrag.

Regeln für das Zusammenspiel

Native Claude-Code-Agenten führen die Arbeit. Graphen, Memory und Skills liefern Unterstützung; sie erhalten keine eigene Entscheidungsgewalt über Umfang, Reihenfolge oder Freigaben.

Vermeide doppelte Hook-/Memory-Schichten. Besonders Ponytail-Injektion, Graphify-Strict-Modus und Claude-Mem-Dateisperren dürfen unabhängige Reviewer nicht unbemerkt beeinflussen oder deren Werkzeuge blockieren. Wähle zunächst nicht blockierende Integrationen. Indexer und Memory-Prozesse werden nicht in jedem Worktree mehrfach gestartet.

Aktiviere Claude-Mem erst mit sauber abgegrenztem neuen Projektkontext und begrenzter Erfassung. Wenn der betreffende Pluginstand das nicht zuverlässig erlaubt, verwende zunächst den sachlichen Projektstand statt alter Erinnerungen. Keine Secrets und keine produktiven Personaldaten indexieren. Nicht erforderliche externe Telemetrie projektbezogen abschalten, ohne funktionierende Anmeldungen oder Remote Control zu beschädigen.

Jedes Werkzeug braucht einen benannten Nutzen. Seine Installation zählt nicht als fertiggestellte Produktfunktion. Keine Prozentversprechen zu Tokenersparnis oder Geschwindigkeit ungeprüft übernehmen.

10. Umfassende technische Prüfung nach der Veröffentlichung

Prüfe die vollständige Anwendung auf den realen öffentlichen Adressen und gegen die reale bereitgestellte Backendversion. Verwende dafür eigene klar erkennbare Prüfbetriebe und Testkonten mit erfundenen Daten innerhalb des Live-Systems. Das ist eine Prüfmethode in der echten Veröffentlichung, kein Ersatzdeployment.

Prüfe jede vorhandene Funktion mit geeigneter Rolle mindestens über ihren sinnvollen Hauptablauf sowie relevante Fehler- und Berechtigungsfälle. Bei speichernden Funktionen gehören Speichern, Neuladen und erneutes Lesen dazu. Ein sichtbarer Datensatz im lokalen Browserzustand reicht nicht.

Decke insbesondere ab:

- Anmeldung, Abmeldung, Sitzungen, TOTP-Ersteinrichtung, Wiederherstellung und Rollenwechsel.
- Mandantenisolation, direkte API-Zugriffe, unberechtigte Aktionen, CSRF-/Origin-Behandlung und sichere Fehlerausgaben.
- Alle Navigationsbereiche, Module, Masken, Paketabhängigkeiten und Einstellungen mit echten Backendantworten.
- Planungsregeln, Qualifikationen, Abwesenheiten, Ruhezeiten, Zeitzonen, Sommerzeitwechsel, Monats-/Jahresgrenzen und nachvollziehbare Konfliktanzeigen.
- Gleichzeitige Bearbeitung, Schreibkonflikte, Speicherdauerhaftigkeit, Importe/Exporte, Abschluss und Wiederaufnahme.
- Tatsächliche Mail-/Push-Flüsse mit autorisierten Testempfängern. Keine unbeauftragten Nachrichten an echte Kunden oder Mitarbeiter.
- PWA, Service Worker, Cache-/Versionswechsel, mobile Bedienung und Offlineverhalten, soweit diese Funktionen angeboten werden.
- Browserfehler, fehlende Assets, langsame Interaktionen, leere Zustände, Ladezustände und zugängliche Fehlermeldungen.
- Sicherung und Wiederherstellung auf geeigneten Kopien, Ressourcenverhalten, Logs und die Rückkehr zum Betrieb nach einem Neustart des betroffenen Dienstes.

Gefährliche Last-, Lösch-, Wiederherstellungs- und Migrationstests laufen auf isolierten Kopien desselben ausgelieferten Stands. Sie dürfen keine echten Betriebsdaten beschädigen. Umfassende Lasttests gegen die öffentliche Produktion werden nicht ungeprüft gestartet.

Nutze Playwright für wiederholbare Abläufe und Agent Browser für explorative Prüfung. Prüfe relevante Browser und mobile Größen; ein Chromium-Viewport beweist weder Safari-/Firefox-Kompatibilität noch eine mobile Abnahme. Übersprungene Tests bleiben als übersprungen sichtbar und gelten nicht als bestanden.

Für jeden bestätigten Fehler arbeitest du die Folge ab: reproduzieren, Ursache eingrenzen, passende Reparatur, aussagekräftige Regression, ausliefern, denselben Ablauf live erneut prüfen. Dokumentiere den Beleg knapp mit Route, Rolle, Commit/Image und Ergebnis. Ein alter Fehler bleibt Teil der Fertigstellung; „bestand schon vorher“ ist keine Erledigung.

Ändere bestehende Tests nur bei einer nachvollziehbaren Anforderungsänderung oder einem belegten Fehler des Tests beziehungsweise seiner Testumgebung. Dokumentiere den Grund und erhalte die Aussagekraft der Prüfung. Lösche, überspringe oder entschärfe keine korrekten Assertions, um grüne Zahlen zu erzeugen. Teste nicht endlos denselben unveränderten Stand. Umfangreiche erneute Läufe brauchen eine konkrete Änderung, einen offenen Befund oder eine tatsächlich geltende technische Notwendigkeit.

11. Design vollständig umsetzen und prüfen

Die zwei vom Betreiber bereitgestellten HTML-Dateien sind die verbindliche visuelle Referenz:

- "CENTRIC _ Neues Design.html"
- "CENTRIC _ Neues Design(1).html"

Es wurden darin jeweils 47 Ansichten berichtet, insgesamt 94 Hell-/Dunkelansichten. Prüfe die Dateien selbst, einschließlich der Zuordnung zu Hell/Dunkel. Nutze die Originale oder nachweislich daraus extrahierte Referenzen. Alte Zusammenfassungen ersetzen sie nicht.

Liegen die Dateien noch nicht auf dem Lenovo, suche zunächst in den vorhandenen Projekt-/Downloadpfaden. Wenn sie dort fehlen, benenne einmal den konkreten benötigten Dateipfad beziehungsweise Upload. Die übrigen Agenten arbeiten weiter. Behaupte bis dahin keine vollständige Designübereinstimmung.

Entpacke die eingebetteten Ansichten gezielt; lade nicht sämtliche Megabytes in jeden Agentenkontext. Ordne jede Referenz einer echten Route, Rolle oder UI-Situation zu. Verwende vorhandene Komponenten weiter und vereinheitliche systematisch Layout, Navigation, Typografie, Farben, Abstände, Tabellen, Formulare, Modals, Zustandsanzeigen und mobile Ansichten.

Zuletzt erfasste Orientierungspunkte sind Instrument Sans, heller Akzent "#017070", dunkler Akzent "#3FBFBF", heller Grund "#D9E4E8", dunkler Grund "#0B1418" und die Hauptbereiche Heute, Planen, Entscheiden, Team, Prüfung, Verwaltung. Maßgeblich sind die tatsächlichen Dateien. Die Website übernimmt deren Gestaltungsidentität; erfinde keine angeblich vorhandene Website-Referenzansicht.

Vergleiche gerenderte Live-Screenshots bei passenden Ansichtsgrößen und mit stabilen Testdaten. Prüfe Hell/Dunkel, Desktop/Mobil, längere Inhalte und relevante Leer-/Fehlerzustände. Antialiasing oder bewegliche Uhrzeiten dürfen keine endlosen Pixeldifferenzschleifen erzeugen. Prüfe Lesbarkeit und Funktion zusätzlich zum Bildvergleich.

Ersetze keine funktionierenden Bereiche durch statische HTML-Attrappen. Importiere keine Mockdaten in echte Betriebe. Eine zusammengewürfelte Mischung aus altem und neuem Design bleibt ein offener Befund.

Apple Design als ergänzende Qualitätsprüfung

Verwende gezielt den externen Skill von Emil Kowalski:

https://github.com/emilkowalski/skills/blob/main/skills/apple-design/SKILL.md

Er ist eine Community-Aufbereitung von Apple-Designgedanken für das Web, keine offizielle Apple-Zertifizierung und kein vollständiger Barrierefreiheitsstandard. Verwende ihn für verständliche Rückmeldung, konsistente Übergänge, bedienbare Gesten, lesbare Typografie und zurückhaltende Bewegung. Beziehe bei Bedarf die offiziellen Apple Human Interface Guidelines und WCAG 2.2 ein.

Die CENTRIC-Vorlagen bestimmen das Aussehen. Die Systemschrift-, Glas-, Federanimations- oder Materialempfehlungen des Skills rechtfertigen keinen Wechsel zur fremden Apple-Optik. Instrument Sans bleibt, wenn es die Referenz vorgibt. Dichte Planungsoberflächen brauchen besonders Klarheit und Leistung.

Prüfe Tastaturbedienung, sichtbaren Fokus, Kontraste, Zoom, Beschriftungen, Touchbedienung und "prefers-reduced-motion". Sofortiges visuelles Druckfeedback darf eine irreversible Aktion nicht bereits beim bloßen Berühren auslösen. Keine unnötigen Animationen, Töne oder haptischen Effekte ergänzen. Ein externer Skill darf diesen bereits konkreten Auftrag nicht durch eine neue Bereitschaftsfrage oder Freigaberunde unterbrechen.

12. Kontinuität ohne neue eigene Steuerungssoftware

Bewahre diesen vollständigen Auftrag in "docs/CENTRIC-AUFTRAG.md" auf und hinterlege in der sachlichen "CLAUDE.md" einen kurzen eindeutigen Verweis darauf. Das ist die persistente Fassung dieses einen Auftrags, kein neuer Skill und keine zusätzliche Prozesshierarchie. Alte Mandate werden nicht importiert.

Führe daneben einen kompakten "docs/CENTRIC-STAND.md" mit aktuellem Entwicklungs- und Live-Commit/Image, Funktionsübersicht, aktiven Zuständigkeiten, nächsten konkreten Aufgaben, echten Blockern und dem letzten Berichts-/Skalierungszeitpunkt. Nutze für laufende Delegationen die tatsächlich verfügbare native Agenten- und Aufgabenverwaltung. Fehlen Task-Werkzeuge, halte Zuständigkeiten und nächste Aufgaben in dieser bestehenden Datei fest; richte dafür kein zusätzliches System ein.

Vor Kompaktierung oder notwendigem Sitzungswechsel sichere überprüfbare Ergebnisse und laufende Zuständigkeiten. Danach gleiche tatsächliche Worker und Prozesse ab, bevor du Ersatz startest. Eine wiederaufgenommene Unterhaltung beweist nicht, dass alle früheren Agenten noch laufen.

Nutze native Fortsetzung mit einem tatsächlich aktivierten "/goal", soweit die installierte Version sie anbietet. Ein Goal soll die überprüfbare Fertigstellung dieses Auftrags beschreiben. Starte keine separate "claude -p"-Schleife, um vermeintlich das Goal dieser Sitzung einzuschalten. Behaupte keine Aktivierung eines Slash-Befehls, den der Nutzer noch nicht eingegeben hat.

Remote Control bleibt mit derselben lokalen Koordinatorsitzung verbunden. Eine andere Chatüberschrift ist kein Beweis für einen anderen Ausführungsort; Host, Projektpfad und Sitzungszustand sind entscheidend. Der Lenovo muss laufen, der Prozess muss erreichbar sein und der SSH-Schlüssel nutzbar bleiben. Wenn eine echte Laufzeit-, Authentifizierungs- oder Quotenbegrenzung unterbricht, melde den konkreten Zustand. Versprich keinen Weiterbetrieb eines beendeten Prozesses.

Verwende bei Unklarheiten die offiziellen Referenzen zu "Subagenten" (https://code.claude.com/docs/en/sub-agents), "Goals" (https://code.claude.com/docs/en/goal), "Scheduling" (https://code.claude.com/docs/en/scheduled-tasks) und "Remote Control" (https://code.claude.com/docs/en/remote-control), passend zur tatsächlich installierten Version.

13. Zweistundenbericht und regelmäßige Agentenprüfung

Richte zu Beginn einen echten wiederkehrenden Auftrag mit den verfügbaren nativen Scheduler-Werkzeugen ein, vorzugsweise "CronCreate", und prüfe ihn mit "CronList". Der Auftrag erzeugt den Bericht und überprüft die Agentenkapazität gemeinsam. Nenne einmal die tatsächlich zurückgelieferte Job-ID und den nächsten Termin. Eine Absichtserklärung ist keine eingerichtete Automatisierung.

Zieltakt: alle zwei Stunden ab Arbeitsbeginn; Zeitzone für die Darstellung "Europe/Berlin". Prüfe beim Wechsel größerer Arbeitsblöcke zusätzlich, ob der Bericht fällig ist. Native Scheduler können verzögert zwischen Turns ausführen; führe dann einen ehrlichen Bericht mit Sollzeit, Istzeit und tatsächlichem Berichtszeitraum aus. Vermeide doppelte Berichte für denselben Zeitraum.

Wenn Scheduler-Funktionen fehlen, benenne diese konkrete Einschränkung einmal und erstelle fällige Berichte während der laufenden Arbeit anhand der Uhrzeit. Gib das nicht als garantierte Hintergrundautomatisierung aus. Prüfe bei Wiederaufnahme, ob der Auftrag noch existiert beziehungsweise abgelaufen ist; erst dann erneut anlegen. Kein zweiter schreibender Entwicklungsprozess nur für Berichte.

Jeder Bericht wird als kleine Markdown-Datei gespeichert:

"docs/berichte/YYYY-MM-DD/HHmm-FORTSCHRITT.md"

Zielgröße: ungefähr 300–600 Wörter, bei sechs oder mehr Agenten nötigenfalls eine zusätzliche kompakte Tabelle. Stelle die Datei beziehungsweise einen tatsächlich erreichbaren Link im selben Chat bereit und nenne die wichtigsten Ergebnisse kurz direkt in der Nachricht. Liegt sie nur lokal vor, behaupte keinen mobilen Download; nutze den tatsächlichen Repository-Link nach erfolgreichem Push oder gib den kurzen Markdown-Inhalt im Chat aus.

Der Bericht muss enthalten:

1. Ergebnisse der letzten zwei Stunden: Was ist neu live? Welche Funktion wurde fertiggestellt? Welche Fehler wurden behoben und nachgeprüft? Welche sichtbare Designverbesserung wurde veröffentlicht?
2. Tatsächlicher Stand: Entwicklungscommit, live laufendes Image/Commit, Websitefassung und sauber getrennte Zahlen für umgesetzt, live, erfolgreich live geprüft, fehlerhaft, ungeprüft und blockiert.
3. Restarbeit: Die wichtigsten offenen Funktionen/Befunde und der aktuelle kritische Weg. Neue Entdeckungen, Rückschritte und externe Abhängigkeiten offen nennen.
4. Agenten: Tatsächlich aktive Worker, Modell, Aufgabe und Ergebnis; abgeschlossene Agenten nicht als weiter aktiv zählen.
5. Ressourcen und Anpassung: Beobachtete CPU-/RAM-/Swap-/I/O-Lage, Quoten-/Verbrauchslage soweit verfügbar, Konflikte/Nacharbeit; Zahl vorher/nachher und konkrete Begründung für Erhöhen, Halten oder Reduzieren.
6. Prognose: Getrennte Schätzung bis alle Funktionen live sind und bis vollständiger Funktions-/Designprüfung samt Reparaturen. Ein plausibler Bereich, Annahmen, Unsicherheit und Abweichung zur letzten Prognose gehören dazu.
7. Nächster Arbeitsabschnitt: Konkrete nächste Ergebnisse, an denen du ohne erneute Freigabe weiterarbeitest; notwendige Betreiberhandlung nur bei einem echten externen Hindernis.

Die Prognose basiert auf abgearbeiteter Arbeit, gemessener Teamleistung, verbleibendem Umfang, Nacharbeit und externen Wartezeiten. Der bereits als Team gemessene Durchsatz wird nicht noch einmal mit der Agentenzahl multipliziert. Prozente benötigen einen klaren Nenner; neu entdeckter Umfang verändert ihn sichtbar.

Im ersten Bericht darf die Prognose grob sein. Wenn noch keine seriöse Schätzung möglich ist, benenne die konkrete fehlende Evidenz und wann sie voraussichtlich vorliegt. Wiederhole nicht über mehrere Berichte unbegründet „noch nicht abschätzbar“. Trenne aktive Arbeitszeit von Kalenderzeit und externer Wartezeit. Versprich keinen erfundenen Fertigstellungstermin.

Berichtsvorlage

# CENTRIC – Fortschritt [Datum, Uhrzeit Europe/Berlin]
Zeitraum: […] | Solltermin: […] | erstellt: […]

## In diesem Zeitraum geliefert
- [Nutzbares Ergebnis, Live-Beleg, Commit/Image]

## Stand und Restarbeit
Entwicklung: […] | App live: […] | Website live: […]
Funktionen: [Gesamt, live, geprüft, Fehler, ungeprüft, blockiert]
Wichtigste offene Punkte / kritischer Weg: […]

## Agenten und Kapazität
Worker: [vorher → nachher], zusätzlich ein Koordinator.
Agent / tatsächliches Modell / Aufgabe / Ergebnis: […]
Ressourcen, Nutzung, Nacharbeit: […]
Entscheidung zur Parallelität und Grund: […]

## Prognose
Alles veröffentlicht: [Zeitbereich und Annahmen]
Vollständig geprüft und repariert, Design fertig: [Zeitbereich]
Vertrauen / Änderung zur letzten Prognose: […]

## Nächste zwei Stunden
[Konkrete nächste Lieferergebnisse]
Betreiber erforderlich: [nein oder genau eine konkrete Handlung]

14. Abschluss und unmittelbarer Arbeitsbeginn

Der Auftrag ist vollständig erledigt, wenn alle vorhandenen und vereinbarten Funktionen veröffentlicht, für die vorgesehenen Rollen erreichbar, mit realen Datenflüssen geprüft und funktionsfähig sind; die Designreferenzen umgesetzt und verglichen wurden; bestätigte Fehler im vereinbarten Umfang behoben sind; und Betrieb, Sicherung, Wiederherstellung sowie der tatsächliche Release-Stand nachvollziehbar sind.

Es bleibt keine Funktion still ausgeblendet, keine ungeprüfte Funktion als bestanden markiert und kein bekannter Fehler als „fertig“ umetikettiert. Echte externe Blocker werden konkret als unvollständig ausgewiesen. Ist nur daran keine weitere sinnvolle autonome Arbeit möglich, melde diesen Zustand mit vollständig vorbereiteter nächster Handlung; erfinde keine Beschäftigung und keinen Erfolg.

Nach nachgewiesenem Abschluss liefere einen kompakten Abschlussbericht mit den Live-Adressen, Versionsnachweisen, Funktions-/Designabdeckung, verbleibenden unvermeidbaren Einschränkungen und Betriebsinformationen. Beende anschließend die zu diesem Auftrag gehörenden Worker und Berichtsaufträge. Produktbetrieb, Backups und unabhängige Aufgaben bleiben bestehen.

Beginne jetzt. Prüfe kurz den tatsächlichen Ausgangsstand, starte sechs geeignete Arbeitsagenten, richte den Zweistundenbericht ein und arbeite auf die vollständige Veröffentlichung hin. Bestätige knapp Ausführungsort, Quellstand, tatsächliche Worker-/Modellverteilung, Berichtstermin und den nächsten konkreten Liefergegenstand. Danach setzt du die Arbeit selbstständig fort.

---

Ergänzende ausdrückliche Anweisungen des Betreibers (2026-12-03, im Gespräch):
- Der Master Operator Prompt ist vollständig und wortgetreu in dieser Datei zu speichern, ohne Verdichtung oder Zusammenfassung.
- Bei der Website-Auslieferung ist sicherzustellen, dass Caddy tatsächlich die neue Fassung öffentlich ausliefert.
- Die beiden Designreferenzen liegen vollständig und unverändert unter `design/referenz/` („CENTRIC _ Neues Design.html“ = Hell, „CENTRIC _ Neues Design(1).html“ = Dunkel) und sind die verbindliche Designgrundlage.
