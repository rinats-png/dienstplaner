# Modell C — autonome Auslieferung in der Vorveröffentlichungsphase (eine Instanz)

**Status: vorbereitet, NICHT aktiv.** Dieser Stand ändert keine GitHub-Einstellung, kein Ruleset, kein Secret, keine Umgebung,
kein Token, keine Workflow-Datei, nichts am Server und startet keinen Workflow. Aktiv wird Modell C erst mit dem **einen**
Betreiberpaket ([BETREIBERHANDLUNGEN.md](BETREIBERHANDLUNGEN.md), Skript `deploy/vorab/betreiberpaket.sh`).

Vorgabe (Betreiberauftrag 01.12.): **eine** Website und **eine** App auf dem bestehenden IONOS-Server; keine zweite Instanz,
kein Testcontainer, keine Testdomain. Geschlossene Vorveröffentlichungsphase, nur synthetische Daten, geschützter Zugriff.
Claude liefert Website, App und Backend selbständig aus — **nur** solange der Server in der Phase `vorveroeffentlichung` steht.
Kundenpfad (`main`, Umgebung `produktion`, Handliste, G1–G10) bleibt Modell B und unverändert.

## Architektur (Variante A, kleinste Anpassung)

```
integration/release-v4  ── gh workflow run vorveroeffentlichung.yml --ref integration/release-v4 -f quelle_commit=<40 hex>   (Bot)
  pruefung + sicherheit
  bild-vorab: Quelle = Commit aus integration/release-v4 oder release/rc-* (Vorfahrenprüfung), CI des Commits grün (Check-Läufe),
              Bau mit Label revision = Quelle (nachgeprüft), Rechteprüfung, GHCR vorab-<commit>
  ausliefern-vorab [Umgebung vorveroeffentlichung, kein Checkout/npm, Eingaben nur über env:] ── ssh (Schlüssel V) ──►
     authorized_keys: restrict,command="/usr/local/lib/centric/vorab/vorab-ausliefern.sh --ssh"
     vorab-ausliefern.sh (root-eigen, außerhalb jedes Repo-Klons)
        phase                         → nur lesen
        app <digest> <commit>         → Phase · Sperren (fest + Handliste + Vorab-Liste) · Phase · Pull · Phase · Label == commit
                                        · Phase · VORAB-FREIGABEN.md · Phase · deploy.sh (UNVERÄNDERT, env -i, R0) · Phase (sonst R0)
        website <sha256>              → sudo -n vorab-website.sh (root): Phase · feste Quelle · sha256 · Phase · Inhalt
                                        · Phase · website-ausliefern.sh (UNVERÄNDERT) · Phase (sonst website-zurueck.sh)
  smoke-vorab: Außen-Smoke mit Zugangswert
```

## Nachweis je Anforderung

| Anforderung | Umsetzung | Beleg (Test) |
|---|---|---|
| Autonomie nur in Phase `vorveroeffentlichung` | root-eigene Phasendatei, Forced Command und Website-Skript prüfen sie (jeweils selbst) | `modell-c-server.test.js` „Phasen-Schloss“ |
| Entzug wirkt auch für LAUFENDE Auslieferungen | erneute Prüfung vor Pull, nach Pull, vor Listen-Schreiben, unmittelbar vor `deploy.sh`, nach `deploy.sh` (dann R0 + vorige Liste, Exit 9); Website vor/nach Laden, vor/nach Umschalten (dann `website-zurueck.sh`) | „Entzug MITTEN im Lauf“ (Phasenwechsel während Pull, während `deploy.sh`, während Website-Umschaltung; Mutationsbeleg) |
| Grenze des Entzugs | `deploy.sh` bleibt unverändert und wird nicht mitten im Wechsel unterbrochen (Halt-/Sicherungs-/Startfolge ≤ ~3 min); der Entzug greift an dessen Ende mit R0 | dokumentiert; Test „Entzug während deploy.sh“ |
| Bindung Commit ↔ Lauf ↔ Digest | kein frei wählbarer Digest (Eingabe entfernt); App nur mit dem im SELBEN Lauf gebauten Digest und dessen Quell-Commit; Label = Quell-Commit im Lauf nachgeprüft; Server verlangt `app <digest> <commit>` und Label == commit; Vorab-Liste führt Commit = Label | `modell-c-workflow.test.js` (B, D, F, G); Server „Bindung“ |
| CI-grün des Commits | Schritt „CI des Quell-Commits grün“ (abgeschlossene Check-Läufe: ≥1 Erfolg, kein Fehlschlag) vor dem Bau | Workflow-Test (F) |
| Quelle begrenzt | `integration/release-v4` oder `release/rc-*` (Vorfahrenprüfung); Umgebung nur von `integration/release-v4` startbar | Workflow-Test (G), Soll-Prüfung |
| Sperren/Freigabeliste wirksam | fest eingebaute Sperren + gesperrte Zeilen der Handliste (nur gelesen, muss gültig sein) + Vorab-Liste | Server „App: Sperren“ |
| Werkzeuge vor dem Agenten geschützt | Skripte, Phasendatei, sudo-Regel root-eigen außerhalb des Repos; Hash-geprüfte Einrichtung; Ort-/Eigentumsprüfung (Exit 6); Allowlist; Workflow ruft nur Server-Skripte, nutzt keine Repo-Skripte als Autorität; CODEOWNERS deckt `.github/`, `deploy/` (inkl. `deploy/vorab/`), `docs/acc45/releases/`, `docs/acc45/workflow-patches/` — Zusatz für `werkzeug/modell-c-*`, `pruefungen/modell-c-*`, `docs/acc45/modell-c/` im Paket (P-1) | Server „Selbstschutz“, Workflow-Test (H) |
| Website UND App/Backend | `app` und `website` im selben Forced Command, ein Workflow-Lauf | Server „Website“, Workflow-Test (F) |
| keine Selbstfreigabe | Umgebung ohne Prüfer = einmalige Delegation des Betreibers; Bot kann Phase, Skripte, sudo-Regel, `authorized_keys` nicht ändern; Rulesets/Umgebungen/Secrets: Schreibversuche T-C9/T-C10 (`werkzeug/modell-c-pruefen.mjs --schreibversuche`) | `modell-c-pruefen.test.js`, `modell-c-soll.test.js` |

## Erstwechsel v4-r1 in diesem Weg

| Bedingung (verbindlich) | Nachweis im Vorab-Weg |
|---|---|
| Freigabe des Kandidaten | Betreiber-Erklärung P-0 im Paket: Kandidat `cd8a8fe25a3a62758d0124c27d54fccc5d942794` (PR #717, unverändert); als Datei `docs/acc45/releases/v4-r1.vorab-erklaerung.md` im Betreiber-Commit (CODEOWNERS) |
| Pfad 0 (kontrollierter Neustart, sauberer synthetischer Bestand) | P-0; Regel „nur synthetische Daten“ in der Phase |
| Sicherung vor dem Wechsel | `deploy.sh` (unverändert): Sicherung + Prüfung vor jedem Wechsel |
| Rückweg | R0 (`--bei-fehler=r0` fest), kein Rücksprung auf gesperrte Stände; Website `website-zurueck.sh` |
| Kandidat = ausgelieferter Stand | Bindung Commit ↔ Label ↔ Digest (oben) |
| G1–G10, Freigabedatei, T0-Pflichten N0–N3 | gelten für den Kundenbetrieb (Phase `kunde`) und werden vor dessen Beginn erfüllt (P-0) |

#717 wird für Modell C **nicht** gemergt und braucht kein weiteres Approval; der Kandidat wird aus `release/rc-v4-r1c` gebaut.

## Ehrliche Restrisiken

- Ein fehlerhaftes Bild trifft die eine Instanz (Sicherung je Wechsel, R0); nur synthetische Daten.
- `admin` ist in der Docker-Gruppe (root-gleich); der Bot hat keine Shell, Schlüssel V nur das Forced Command.
- Website-Archiv und Summe kommen in der Phase vom Bot (Delegation); die Summe sichert nur die Übertragung.
- Ob die Rolle `write` Umgebungen/Secrets ändern kann, ist bis T-C9/T-C10 unbelegt; die serverseitige Grenze bleibt davon unberührt.
- Prüfwerkzeug und Tests sind bis P-1 nicht Code-Owner-geschützt (Befund, Workflow-Test H).

## Dateien

`deploy/vorab/` (`vorab-ausliefern.sh`, `vorab-website.sh`, `einrichten.sh`, `betreiberpaket.sh`, `sudoers.vorlage`,
`VORAB-FREIGABEN.vorlage.md`, `MANIFEST.sha256`), `docs/acc45/workflow-patches/modell-c/` (Workflow nur als Text,
`codeowners-zusatz.txt`), `werkzeug/modell-c-soll.mjs`, `werkzeug/modell-c-pruefen.mjs`, `pruefungen/modell-c-*.test.js`
(über `npm run pruefung:staging-o2`, läuft in der CI). Unverändert: `deploy.sh`, `freigabe-lib.sh`, `abschalten.sh`,
`ruecksprung.sh`, `compose.yml`, `FREIGEGEBENE-IMAGES.md`, `deploy/website/*`, `.github/`.

`MANIFEST.sha256` neu erzeugen, wenn eine der eingerichteten Dateien sich ändert (Test verlangt Gleichstand):

```
sha256sum -t deploy/vorab/vorab-ausliefern.sh deploy/vorab/vorab-website.sh deploy/website/website-ausliefern.sh \
  deploy/website/website-lib.sh deploy/website/website-zurueck.sh deploy/website/centric-dienstplanung.de.caddy \
  deploy/vorab/sudoers.vorlage deploy/vorab/VORAB-FREIGABEN.vorlage.md > deploy/vorab/MANIFEST.sha256
```

Die CI-Shellcheck-Stufe (`betrieb-deploy.yml`) erfasst nur `deploy/*.sh`; Ersatz: `bash -n` und Strukturprüfungen in den Tests.
