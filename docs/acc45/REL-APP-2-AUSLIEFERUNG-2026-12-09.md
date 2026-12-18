# REL-APP-2: Auslieferung der Anwendung am 09.12.2026

**Freigabe:** Betreiber, 09.12.2026, ausschließlich für Commit `b698166bc6e776e4c8c4a489087b3453c57eb01a`, Image `centric-dp:b698166b` (`sha256:69fff032d6e2a9652a782dce93b1e8ad1ddb65d322b31dd931e73623bb2c114d`) und das geprüfte Auslieferungsskript. Alle zehn neuen Schalter und die Kappung bleiben aus.
**Ausgeführt:** durch die Entwicklung über den bestehenden SSH-Zugang `admin`, ohne Rechteänderung; ruhiges Fenster (keine Zugriffe in den 2 h davor), Sicherungs-Cron über 21 h entfernt.

## Verlauf (UTC)
Vorprüfung 05:24 (0 Fehler). Lauf 05:24:35–05:25:40, **ERFOLG** beim ersten Versuch, kein Rückweg nötig.

## Nachweise
- Sicherung und Wiederherstellungsprobe vor dem Wechsel: ok (1897/1897 gleich, 6/6 Bestände lesbar, 37 Zugänge); Rückwegsatz `.vor-20261209T052504Z`.
- Kontrollen nach dem Start: Image-Digest wie freigegeben, 0 Neustarts, `healthy`, Härtung ok, Smoke ok, keine kritischen Logzeilen, Bestände 6/6, `/gesund` 200.
- Nachsicherung und Probe nach dem Wechsel: ok.
- Unabhängige Kontrolle von außen: App und `/gesund` 200, 0 Fehlerzeilen.

## Rückweg
Nur `centric-dp:f0d1e9c5` (`sha256:914fe534…ecb0f`), nie `99163582`. Einschränkungen: lokale Freigabevorlage. Nicht benötigt.

## Offen
- Stundenkonten: Kontobeginn der Betriebe vor dem ersten Monatsabschluss 2027 setzen; Kappung rechtlich offen (RECHT-1).
- Anmeldung und Sichtprüfung durch den Betreiber; Jahreswechsel 2027 nicht erprobt.
