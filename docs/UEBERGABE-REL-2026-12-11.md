# Release-Übergabe 11.12.2026 (Stand nach PROJECT FREEZE)

Quellen: `docs/berichte/2026-12-11/1900-TAGESABSCHLUSS.md` (Commit `e8373708`), `docs/CENTRIC-STAND.md` Wiederanlaufstand 19:00 (Commit `e9778a14`, danach aus der Datei entfernt, im Archiv und in der Git-Historie erhalten), `docs/acc45/REL-APP-3-AUSLIEFERUNG-2026-12-11.md`. Keine Neubewertung.

## 1–3 Produktion REL-APP-3
- Läuft: `centric-dp:73c41fed`; Commit `73c41fed449283bd375f2173657053a5ed059700` (Zweig `rel3/kandidat-1112`, Abzweig `origin/release/rel-app-3` = `aad7b042`, dort nichts gepusht).
- Image-ID `sha256:62b65879ca96cd6bf33c94ddbdf555b100f8c0bc6a29a2e65e38c6b9421f0941` (vom Betreiber vorab bestätigt).
- Ausgeliefert 11.12.2026 15:23:29–15:24:31 UTC (16:23–16:25 Berlin).
- Prüfsummen: Archiv `kandidat-73c41fed.tar.gz` sha256 `b7b37178b3dc95b4cd4f9442ff7f94dc5b1bd7c915e2ab2acc72cb42862775ca`; Auslieferungsskript `de4932a520057197567501e48e89ce10ace8b25b939dc10e01b317f9582468be`; Attrappentest `1fc4f62bc92c213ab529fac45e8e478acb0c0da680c38f307161d16895bf5085`; Rückwegimage `centric-dp:b698166b` = `sha256:69fff032d6e2a9652a782dce93b1e8ad1ddb65d322b31dd931e73623bb2c114d`. Ablage: `~/development/scripts/centric-infrastruktur/rel-app-3-kandidat/` (lokal), auf dem VPS `~/ausliefern-73c41fed.sh`, Rückwegsatz `.vor-20261211T152356Z` im App-Verzeichnis.

## 4–5 Gültige Nachweise
- Volllauf (22 837 Tests, 1000 Testdateien) auf Zwischenstand `2a8ce797`; auf dem ausgelieferten Commit gezielte Läufe (508 Tests, Typen). `server/`, `deploy/`, `Dockerfile` gegenüber `4171ec19` unverändert; Datenverträglichkeit b698166b ↔ 4171ec19 256/0.
- Image: Label = Commit, 321 Serverdateien byte-gleich mit dem Archiv, keine Datei ohne Leserecht. Start- und Rückwegprobe (neu → alt → neu, Wegwerfcontainer ohne Netz, synthetische Daten): jeweils healthy, `/` und `/gesund` 200, API ohne Anmeldung 401.
- Auslieferung: Sicherung außer Haus und Wiederherstellungsprobe vor dem Wechsel ok (1904 Dateien gleich, 0 abweichend/fehlend/überzählig, 6/6 Bestände), Nachsicherung ok; Container healthy, 0 Neustarts; App, Impressum und Website 200. Skript: Opus-Review Verdikt A, 74/74, 18/18 Mutanten.
- **Acronis-Ausnahme:** Der zusätzliche manuelle Acronis-Lauf vor dem Wechsel entfiel ausdrücklich nur für diese eine Auslieferung (Betreiberentscheidung 11.12.2026). Es wurde keine Acronis-Sicherung behauptet; die Skriptsicherung außer Haus mit Wiederherstellungsprobe ersetzte sie. Keine dauerhafte Änderung der Sicherungsstrategie; der planmäßige tägliche Acronis-Lauf bleibt.

## 6 Integriert, nicht ausgeliefert (Remote `acc45/steuerung-archiv` = `3ffb37a0`)
Bündel 1112a–e: Paketregister, Gitleaks-Fingerprints; WP-I24 Auskunft, ABN-C1 Pfeffer-Startprüfung, WP-I16/I20, WP-19.8, WR-5-Test; E2E FD-8/PO-8, a11y Posten-Hinweis, Rechtstexte Variante B (Entwurf); Selbstregistrierung vollständig (Schalter aus); Stufen-Nachführung. Lokal liegen auf `acc45` zusätzlich nur Berichts-, Nachweis- und Dokumentationscommits (nicht gepusht).

## 7 Entwickelt, nicht integriert (Zweig → Commit, Stand)
- Bündel **1112h** noch zu bilden: `preise/version-1211-1112` `477ef892` (Preisversion 2026-12-11, Opus-Delta freigegeben), `doku/auftrag-1112` `d0332cc3`, `doku/selbststart-hinweise-1112` `ee4f6886`; Vorstufe `sammel/buendel-1112g` `5abb313b` (Volllauf rc=20: vier Testdateien, Ursachen behoben bzw. umask-abhängig; mit `umask 022` neu zu mergen).
- **ZEIT-Gruppe** `zeit/buendel-1112` `9fd6eb0f` (Opus freigegeben; Rücksprung gegen produktives Bild vor Aktivierung wiederholen).
- **Intelligence** `intel/buendel-1112` `9684f7f3` (WP-I30/I31 dunkel; Opus-Auflage behoben; Hinweise C-1..C-4 offen).
- **Produktionshärtung + PUSH-1** `haertung/prod-push-1112` `6d9d303d` und Bündel `sammel/buendel-1112f` `52efaaac` (Opus freigegeben; benötigt Freigabe der geschützten Pfade `deploy/haertung-pruefen.py`, `deploy/inventur-konsole.sh`). Weiterer lokaler Härtungszweig `haertung/sec-1112` (Einzelheiten nur lokal).
- **Import** `import/buendel-1112` `a25b1ae1` (IMP-6 nachgewiesen, IMP-7 lesend + Schalter, IMP-8 teilweise; `deploy/haertung-soll.json` nachzuziehen).
- **2FA-Assistent** `s5/2fa-assistent-1112` `b6ad48b0` (Opus-Auflage umgesetzt; Browserlauf @390 mit Timeout `waitForSelector`, Ursache ungeklärt; Delta-Review fehlt).
- **Zwischenabnahme/Nachbesserung** `abnahme/zwischen-1112` `186e5277`, `abnahme/nachbesserung-1112` `7c8f11c5` (Browserlauf und 1024×768-Vollnachlauf offen).
- **K4** `k4/buendel-1112` `a627b4c1` (nicht reviewt; K4 laut Register zurückgestellt).
- Weitere Zweige und Worktrees (u. a. `fachmix/technisch-1112`, `tarif/textabgleich-1112`, `recht1/*`) sind im Register der Arbeitspakete (`docs/acc45/`) geführt und bleiben unverändert erhalten.

## 8 Integriert, aber noch nicht ausgeliefert
Alle Pakete aus Abschnitt 6 (Bündel 1112a–e).

## 9 Zwingend fehlende Auslieferungsvoraussetzungen (Folge-Release)
Freigabe der geschützten Pfade (D-04) für Härtung und Import-Nachzug; Browserläufe (2FA, Zwischenabnahme, Nachbesserung) und 2FA-Delta-Review; Volllauf der neuen Bündel mit `umask 022`; Digest-Freigabe des Betreibers je Auslieferung; Überführung des ausgelieferten Standes in `release/rel-app-3` (PR) und Fortschreibung von `FREIGEGEBENE-IMAGES.md`; im Datenschutztext als „vorgesehen“ ausgewiesen, noch nicht umgesetzt: automatische Löschung individuell erzeugter Demodaten nach 14 Tagen (Beschluss Nr. 83).

## 10 Persönliche Betreiberhandlungen (nicht delegierbar)
Testanruf zur Telefonnummer und Posteingang der Testmail bestätigen (I-01); Wirtschafts-Identifikationsnummer nennen, falls erteilt (I-02); IONOS-AVV mit Anhängen lokal ablegen; Nachweis der Code-Rotation Z1–Z7 (Z-201); Entscheidungen R-1 (Zweig `rel3/kandidat-1112` nach dem Merge löschen oder belassen; enthält einen Zwischencommit mit nicht erforderlichen Betriebsangaben, Details lokal), D-03 (Zweitfreigabe 2FA-Zurücksetzen), D-04 (geschützte Pfade); VPS-Kernel-Neustart 15.–17.12. durch den Betreiber.

## 11 Kontingent
Wochenverbrauch 31,0 %, Rate 0,39 %/h, Reset Di 15.12.2026 13:00; API-Modus Abo, 0,0066 von 190 USD (`centric-kontingent status`, 11.12. 19:25).

## 12 Gesicherte Stände und unvollständige Arbeiten
Alle Zweige und Worktrees sind unverändert erhalten; es gibt keine laufenden Agenten und keine uncommitteten Änderungen in Haupt- oder Arbeits-Worktrees (zwei alte Prüf-Worktrees `dienstplaner-fix1-review`, `dienstplaner-p3` enthalten je eine untracked Datei). Unvollständig: 2FA (Browserfehler), Import (E2E E9–E12 ungelaufen), Abnahme (Browserläufe), K4 (nicht reviewt), Bündel 1112h/f (nicht integriert). Gesicherte Zwischenstände mit WIP-Commits: `preise` `d27b08fe` → fertig `477ef892`, `zeit` `b348065d` → `9fd6eb0f`, `intel` `eab3e893` → `9684f7f3`, `nachbesserung` `6eb70497` → `7c8f11c5`.
