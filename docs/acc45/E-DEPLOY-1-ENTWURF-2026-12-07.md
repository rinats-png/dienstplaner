# E-DEPLOY-1: Architektur und Bedrohungsmodell (Entwurf 1, 07.12.2026; Nachtrag 20.12.2026)

> **Stand 20.12.2026:** Der historische Entwurf (§4 `sudo` mit Dateieingaben) ist durch den Ausführer-Modus in `E-DEPLOY-1a` ([E-DEPLOY-1a-STAND-2026-12-08.md](E-DEPLOY-1a-STAND-2026-12-08.md)) abgelöst: `tor/tor.sh` mit `MODUS=ausfuehrer`, `tor-ssh <k0|k1|k2|k3>`, `command=...,restrict`, GitHub-Umgebungsfreigaben, `SSHD_STAND`-Bindung (M-2b). Nach dem Start eines neuen Bildes schaltet `deploy/autonom/vps-deploy.sh` bei jedem Fehler streng auf **R0** (Exit 7 → Tor Exit 8 `dienst-gestoert`, kein automatischer Rückweg, Rückwegsatz `.vor-*` als `.verbraucht` markiert). Die live auf dem Entwicklungsrechner installierte **Betrieb-V2-Härtung (`v2-20261218T211515Z`)** ist eine lokale Aufruf-Hülle und ersetzt das serverseitige Tor nicht (siehe Abgrenzung in [E-DEPLOY-1a-STAND-2026-12-08.md](E-DEPLOY-1a-STAND-2026-12-08.md)). `E-DEPLOY-1` bleibt `IN_PROGRESS`, solange das Tor nicht auf dem VPS installiert und H6 abgeschlossen ist.

Genehmigt vom Betreiber 07.12. mit abgestuftem Modell. E-DEPLOY-2/-3 sind inzwischen entschieden (ENTSCHEIDUNG-BETREIBER-2026-12-07.md) und gehen §3 und §10 vor: Stufe A genehmigt, B zurückgestellt, C als Sammelfreigabe über feste Digests. Nichts davon ist eingerichtet. Änderungen an Berechtigungen, GitHub, SSH erst nach ausdrücklicher Freigabe.

## 1. Angreifermodell
Angenommen wird, dass der Entwicklungsagent fehlerhaft handelt oder durch eingeschleuste Anweisungen gelenkt wird und alles nutzt, was sein Linux-Benutzer erreicht. Er schreibt Quellcode, Tests und Build-Dateien. Geschützt werden: Kundendaten, Pfeffer und Schlüssel, Server, Freigaberegeln, Sicherungen.

## 2. Umgehungswege
| Nr. | Weg | Gegenmaßnahme | Rest |
|---|---|---|---|
| U1 | GitHub-Adminkonto auf dem Entwicklungsrechner | Maschinenkonto ohne Admin; Betreiber-Token entfernen | vorhandene Browsersitzungen: Browsersteuerung nicht verbinden |
| U2 | SSH als `admin` (Gruppe docker) | eigener Benutzer, erzwungener Befehl; admin-Schlüssel vom Rechner | **offen bis H6**: lokale Betrieb-V2-Hülle (`v2-20261218T211515Z`) sichert nur den Aufruf auf dem Entwicklungsrechner, nicht serverseitig |
| U3 | WSL erreicht Windows-Dateien und Windows-Programme | Signier- und Notfallschlüssel **nie** auf diesem Rechner, auch nicht unter Windows | ohne zweites Gerät oder Sicherheitsschlüssel keine echte Trennung |
| U4 | CI-Workflow ändern | Token ohne `workflow`-Recht, nur HTTPS (ein SSH-Schlüssel könnte Workflows ändern); Ruleset | vor Einrichtung an GitHub prüfen |
| U5 | Build führt Code aus (Dockerfile, npm-Skripte) | Tor nutzt eigenes Dockerfile; Quellcode nur als Kontext; Bau ohne Skripte und Geheimnisse; Änderung an Abhängigkeiten ⇒ Signatur | Build-Werkzeuge selbst verarbeiten Quellcode |
| U6 | Containerparameter (Mounts, Rechte, Netz) | Compose-Datei gehört root; die aus dem Repo wird ignoriert | |
| U7 | **Anwendungsimage liest Daten und Pfeffer und sendet sie hinaus** | ausgehender Verkehr nur zu festen Zielen (Firewall root) | **nicht vollständig verhinderbar**: Mail, Push und Antworten an Clients bleiben Kanäle |
| U8 | Oberflächencode greift im Browser Eingaben ab | strenge CSP aus dem root-Proxy | nicht vollständig verhinderbar |
| U9 | Image verschiebt Rechte in der App (neue Hintertür) | unabhängige Prüfung | **keine technische Garantie** |
| U10 | Prüfungen oder Tests selbst abschwächen | Abnahmeprüfungen liegen beim Tor, nicht im Release | Image kann Prüfungen täuschen |
| U11 | Freigabe wiederverwenden, Downgrade | laufende Nummer, höchstens 72 h, Sperrliste beim Tor | |
| U12 | Datenformat ändert sich, Rückweg zerstört Daten | Formatänderung ⇒ Signatur; Tor spielt nie `zustand/` zurück; seit `7b8717f16` nach Start des neuen Bildes immer R0 (kein automatischer Rückweg) | Betreiber entscheidet nach R0 über Datenrückweg |
| U13 | Protokolle/Ausgaben des Tors verraten Geheimnisse | nur feste Meldungen, keine Containerlogs ungefiltert | |

## 3. Zentrale Folgerung zum abgestuften Modell
Jede Änderung an Server- oder Oberflächencode kann Daten erreichen (U7 bis U9). Eine Einordnung als „risikoarm“ nach Dateipfaden ist **keine** Sicherheitsgrenze. Technisch zuverlässig automatisch sind deshalb nur:

**Stufe A (automatisch, technisch begrenzt):** Rückweg auf den unmittelbar vorigen freigegebenen Stand; Neustart; erneutes Ausliefern eines freigegebenen Artefakts nach Ausfall; Sicherung, Wiederherstellungsprobe, Gesundheitsprüfung, Alarm; Bau und isolierte Abnahme eines Kandidaten (ohne Umschalten).

**Stufe B (automatisch nur mit bewusst angenommenem Restrisiko, Betreiberentscheidung E-DEPLOY-2):** Codeänderungen außerhalb einer Sperrmenge (Anmeldung, Rechte, Sicht, Schlüssel, Datenformat, Ablage, Versand, Netz, Abhängigkeiten, Build, deploy/, CI); alles Unbekannte zählt zur Sperrmenge. Zusätzlich: grüner Volllauf im Tor, unabhängige Prüfung außerhalb des Agenten, Ankündigung mit Einspruchsfrist (z. B. 12 h), höchstens eine Auslieferung je Tag, Notaus. Das senkt das Risiko, beweist aber nichts.

**Stufe C (Signatur):** alles Übrige, insbesondere Tor, Berechtigungen, Freigaberegeln, Migrationen, Zugangsdaten.

Zum Aufwand bei Stufe C: **Sammelfreigabe**. Eine Signatur gilt für genau einen Stand, der beliebig viele Pakete enthalten darf (z. B. wöchentlich ein Kommando).

## 4. Aufbau
- **Konten:** `centric-agent` (VPS, ohne sudo/docker, `command=`, `restrict`); GitHub-Maschinenkonto (Schreiben); Betreiberkonto und `admin` nur noch beim Betreiber (Notfallzugang, zusätzlich IONOS-Konsole).
- **Tor:** `/opt/centric-tor` (root:root), Aufruf über genau eine sudo-Regel ohne Parameterfreiheit; Anfragen als Datei mit festem Schema. Aktionen: `status`, `kandidat <commit> <sha256>`, `ausliefern <nummer>`, `rueckweg`, `abnahme`.
- **Artefakt:** Quellarchiv eines Commits mit SHA-256; Image-ID wird beim Bau festgehalten; ausgeliefert wird nur diese ID.
- **Ablauf:** Freigabe prüfen → Sperrliste → Prüfsumme → Bau → isolierte Abnahme → Probe auf Datenkopie → Sicherung und Wiederherstellungsprobe → Rückwegsatz (verschlüsselt, befristet) → Wechsel → Gesundheit und Rauchprüfung → sonst Rückweg → Alarm.
- **Wiederverwendung:** Schaltlogik aus W226 nach Review; Freigabeprüfung aus dem Repo entfällt.

## 5. Abnahme ohne Betreiberzugänge
1. Vor dem Wechsel: Modulprüfung gegen das Kandidatenimage, Container ohne Netz nach außen, leere Ablage, Wegwerf-Verwalterschlüssel. Prüfwerkzeug gehört dem Tor.
2. Nach dem Wechsel: Erreichbarkeit, Abweisung ohne/mit falschem Zugang, Demo-Lesewege, Härtung, Bestandsvergleich.
3. Später, nur falls nötig: Prüfzugang in einem eigenen Prüfraum, befristet, widerrufbar, beim Tor verwahrt, nie beim Agenten. Braucht neuen Servercode (Stufe C). Die 2FA persönlicher Zugänge bleibt unverändert.
Grenze: Schritt 1 ersetzt die Live-Prüfung mit echtem Betrieb nicht vollständig.

## 6. Alarmierung
Befund: Die Anwendung kennt nur `CENTRIC_ALARM_WEBHOOK`; dieser ist nicht gesetzt.
- **Auf dem Server, außerhalb der Anwendung:** root-Zeitgeber sendet über Resend mit eigenem, nur sendendem Schlüssel: Gesundheit, Platz/Speicher, Sicherung, Deploy, Rückweg, Anmeldeauffälligkeiten (nur Zähler). Feste Texte ohne Namen, Räume, Fehlermeldungen.
- **Extern und unabhängig:** Erreichbarkeitsdienst prüft `/gesund` und erwartet ein Lebenszeichen von Sicherung und Zeitgeber. Konto legt der Betreiber an; nur kostenfrei.
- Grenze: Fällt Resend aus, bleibt nur der externe Dienst.
- Offen zu prüfen: Versandweg und Tarifgrenze der vorhandenen Resend-Einrichtung.

## 7. Signaturschlüssel
Empfohlen: Hardware-Sicherheitsschlüssel (`ed25519-sk`, Berührung nötig), zweiter als Ersatz; Anschaffung ist eine Betreiberausgabe. Ohne Kauf: Schlüssel mit Passphrase auf einem zweiten Gerät, das der Agent nicht erreicht. Nicht auf dem Entwicklungsrechner (U3). Verlust: neuer Schlüssel über den Notfallzugang. Teil 4 bleibt davon unberührt offen.

## 8. Umstellung (jeder Schritt mit Rückweg)
1. Tor bauen und lokal testen (isoliert, ohne VPS). 2. Opus-Review. 3. Betreibersitzung: Schlüssel, Tor installieren, `centric-agent` anlegen, **parallel** zum heutigen Zugang. 4. Trockenläufe, erzwungener Fehlschlag, Rückweg mit echtem Docker. 5. Betreiberzugänge vom Rechner entfernen, Maschinenkonto aktivieren. 6. Negativtests: Der Agent versucht jeden Weg aus §2. 7. Erst danach E-8-Nachweis.

## 9. Eine Betreibersitzung (grob 60 bis 90 Minuten)
Signaturschlüssel erzeugen · Maschinenkonto und Token · Ruleset · Installationsskript mit sudo · Resend-Schlüssel nur auf dem Server eintragen · externen Überwachungsdienst anlegen · Testalarm bestätigen · alte Zugänge entfernen · Notfallzugang erproben.

## 10. Offene Entscheidungen
- **E-DEPLOY-2:** Stufe B zulassen? Empfehlung: zunächst nein. Mit Stufe A und Sammelfreigabe beginnen, nach einigen Wochen neu bewerten.
- **E-DEPLOY-3:** Hardware-Sicherheitsschlüssel kaufen oder zweites Gerät?
