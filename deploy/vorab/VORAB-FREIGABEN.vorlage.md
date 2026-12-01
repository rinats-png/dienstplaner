# Vorab-Liste (Modell C, Vorveroeffentlichungsphase) — leere Ausgangsfassung

Liegt auf dem Server als `/opt/apps/centric-dienstplanung/VORAB-FREIGABEN.md` (von `einrichten.sh` angelegt, wenn sie fehlt)
und wird danach nur von `vorab-ausliefern.sh` gefuehrt. Sie gilt nur, solange `/etc/centric/phase` den Wert
`vorveroeffentlichung` traegt. Die Handliste `FREIGEGEBENE-IMAGES.md` des Betreibers bleibt unberuehrt; ihre gesperrten
Zeilen und die fest eingebauten Sperren (`freigabe-lib.sh`) gelten zusaetzlich.

Format wie `deploy/FREIGEGEBENE-IMAGES.md`: `Digest | Commit | Datum | Abnahmebericht | Status | Grund`.

| Digest | Commit | Datum | Abnahmebericht | Status | Grund |
|---|---|---|---|---|---|
