# Modell C — Rückbau und Entzug der Autonomie

**Sofort (eine Handlung genügt, der Bot kann keine davon rückgängig machen):**
- `echo kunde | sudo tee /etc/centric/phase` — Forced Command und `vorab-website.sh` liefern nichts mehr aus (Exit 9);
- oder die Zeile `centric-vorab` aus `~admin/.ssh/authorized_keys` entfernen;
- oder `gh api -X DELETE repos/rinats-png/dienstplaner/environments/vorveroeffentlichung`.

Das Abschalten des Workflows allein genügt nicht.

**Übergang zum Kundenbetrieb:** Phase `kunde` setzen, Schlüsselzeile entfernen, `/etc/sudoers.d/centric-vorab` entfernen,
Umgebung `vorveroeffentlichung` löschen. Danach gilt wieder ausschließlich Modell B: Handliste `FREIGEGEBENE-IMAGES.md`
(der laufende Digest wird dort nach Abnahme eingetragen), Umgebung `produktion` mit Prüfer, G1–G10.

**Vollständig zurück (vor der Übernahme):** Revert-PR dieses Vorbereitungs-PR (`deploy/vorab/`, `docs/acc45/modell-c/`,
`docs/acc45/workflow-patches/modell-c/`, `werkzeug/modell-c-soll.mjs`, `pruefungen/modell-c-*.test.js`, Eintrag in
`pruefung:staging-o2`). Nach der Übernahme zusätzlich Revert-PR für `.github/workflows/vorveroeffentlichung.yml` (Betreiber),
am Server `/usr/local/lib/centric/vorab` umbenennen.

**Laufende Auslieferung:** Eine bereits laufende Auslieferung stoppt nur der Phasenwechsel (`kunde`): Das Server-Skript prüft die
Phase vor jedem irreversiblen Schritt und nach `deploy.sh` erneut (dann R0). Das Entfernen der Schlüsselzeile oder der Umgebung
wirkt erst auf die nächste Verbindung.
