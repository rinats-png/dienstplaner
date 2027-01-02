# Sicherungsbefund vom 02.12.2026

Historische Befunde zum Messzeitpunkt. Daraus folgt keine Freigabe.

## 10. Bewertung restic lokal + Acronis (2026-12-02)

Gemeldet: Sicherung 02.12. 02:30:02 ok (200 Dateien, snapshot_id), Restore-Probe 22.11. ok (0 abweichend, 0 fehlend), Skript-Integrität 7/7, Acronis-Probe 22.11. 12:12:49 ok,
restic ohne identifiziertes externes Netzziel.
- **G6 (formal): erfüllt** (Felder und Fristen), Speicherort wird nicht geprüft.
- **Datenerhalt (sachlich): für den Erstwechsel tragfähig, wenn drei Dinge bestätigt sind:** (1) Der Acronis-Plan umfasst den ganzen Server (oder mindestens `data/`, `zustand/`, `.env`, restic-Repository, restic-Passwortdatei)
  und der **letzte Lauf** ist erfolgreich und jünger als 24–48 h; (2) Verschlüsselung an, Europa, Aufbewahrung 7–14 Tage (IONOS-BESTANDSPRUEFUNG §6.2); (3) restic-Passwort und `.env` (Pfeffer) liegen zusätzlich im Passwortmanager.
- **Bekannte Schwäche (dokumentiert, akzeptiert für den Erstwechsel):** keine Unveränderlichkeit (kein Object Lock), gleicher Anbieter und Konto; ein Image-Restore rollt `zustand/` zurück (§6.3) →
  nach jedem Image-Restore Anwendung gestoppt lassen und `data/` aus restic zurückholen.
