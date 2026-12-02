# Übergabe Kandidat v4-r1e

Schnitt-Commit S: 5e6229609468ed8fdcbf77d4b61e357d5c13ac2d
Basis (voriger Release): 274bfa0baca5681f383eea334aab69875f31d5c1
rc-Zweig (Vorschlag): release/rc-v4-r1e

Dieses Dokument ist eine Vorbereitung, kein Freigabeurteil. Das Werkzeug hat nichts gepusht, nichts gemergt und keinen Workflow ausdrücklich gestartet.

Nächste Schritte (je Schritt führt ihn die genannte Rolle aus):

1. Koordination: lokalen Zweig anlegen: node werkzeug/release-kandidat.mjs --kandidat 5e6229609468ed8fdcbf77d4b61e357d5c13ac2d --basis 274bfa0baca5681f383eea334aab69875f31d5c1 --release-id v4-r1e --ausgabe <verzeichnis außerhalb des Repositorys> --anlegen
2. Koordination (Maschinenkonto): Zweig einmal pushen und Entwurfs-PR öffnen: git push origin release/rc-v4-r1e und gh pr create --draft --base main --head release/rc-v4-r1e. Oder, nur auf ausdrücklichen Betreiberauftrag, Schritt 1 mit dem Zusatz --ausfuehren (Push und Entwurfs-PR durch das Werkzeug, feste Allowlist). Ohne diesen Zusatz führt das Werkzeug beides nicht aus. Push und Pull Request können reguläre CI-Workflows auslösen (Prüfung, Sicherheit, Lieferkette, Betrieb); das Werkzeug startet keinen Workflow ausdrücklich. Reguläre CI läuft, ihre Logs und Artefakte im öffentlichen Repository sind öffentlich und kosten Laufzeit. Ein Release-Image wird dadurch weder veröffentlicht noch ausgeliefert (nur der Betreiber-Workflow deploy.yml per workflow_dispatch).
3. Claude: Vorprüfung aus dem Kandidaten-Worktree: node werkzeug/release-pruefung.mjs --kandidat 5e6229609468ed8fdcbf77d4b61e357d5c13ac2d --basis 274bfa0baca5681f383eea334aab69875f31d5c1 --digest <sha256:…> --release-id v4-r1e --bild-info <datei>
4. Betreiber: Release-PR nach main mergen (Release-Commit M), Bildbau und Auslieferung selbst auslösen.
5. Betreiber: Freigabedatei aus der Vorlage (freigabe-vorlage.json) ausfüllen: kandidatCommit = M, digest, freigegebenDurch, datum, rueckweg, Annahmen mit Grund; als docs/acc45/releases/<id>.freigabe.json commiten.
6. Claude: Endprüfung auf main-HEAD (release-pruefung ohne Übersteuerung); nur Exit 0 zählt.

Zu beachten: Die Vorlagen-Hashes gelten für den Baum von S; nach dem Release-Merge ist Baum(M) = Baum(S), die Hashes bleiben gleich (RELEASE-PROZESS Abschnitt 1).
