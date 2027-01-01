# D-24 — Gebündelte Betreibersitzung & Testmail-/Push-Prüfplan (Runbook)

> **Status:** Vorbereitung im Repository (`E22-D24-SITZUNG`). Alle Hosts, Adressen, Kennungen und Schlüssel sind Platzhalter; keine Geheimnisse einchecken.
> **Vorbedingung:** `D-21`-Restpunkte abgeschlossen; idealerweise direkt mit dem nach `BE-05` freigegebenen Wartungsfenster ([`D23-BE05-WARTUNGSPLAN-RUNBOOK.md`](D23-BE05-WARTUNGSPLAN-RUNBOOK.md)) kombinieren — 24/7/365 zulässig (Betreiberbeschluss 01.01.2027 § 3); Koordination ausschließlich mit tatsächlich laufenden Sicherungs-, Wiederherstellungs-, DB- oder Lock-Prozessen (`flock`/laufende `restic`-/`acronis`-/`OP-05`-Vorgänge), keine pauschale Uhrzeitsperre.

## 1. Strukturierte Einzelsitzung (alle `6` Pflichtangaben je Schritt)

### Schritt 1 — Betreiberzugänge, `.env`-Abgleich & Alt-Reste (`E-13`, `E-16`)
- **Was tun:** SSH-Sitzung öffnen (ohne lokales Sitzungsprotokoll); Alt-Reste aufräumen; `<ENV_DATEI>` (`0600`) gegen `.env.example` abgleichen (`CENTRIC_VERTRAUTE_PROXYS`, `CENTRIC_ABLOESEBUCH`, `CENTRIC_LOESCHBUCH`, `CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS`); `deploy/betreiber/zugaenge-kontrolle.mjs` gegen den laufenden Container ausführen.
- **Warum:** Produktive `.env` und Alt-Sicherungen auf dem Host unterliegen ausschließlich dem Betreiberzugriff.
- **Wo genau:** `<APP_VERZ>` auf `<VPS_HOST>` als `<ADMIN_USER>`.
- **Erwartetes Ergebnis:** `Verwalter aktiv 1, mit Faktor 1; Betreibercodes aktiv 1 (alle Räume), mit Faktor 1; Ursprungsschlüssel nicht gesetzt`; Verwalterschlüssel-Restlaufzeit prüfen (`<= 90 Tage` bei Neuausstellung, Hinweis ab 21 Tagen); `<ENV_DATEI>` Modus `0600`; Alt-Reste bereinigt.
- **Nachkontrolle:** `/gesund` = `200`, `docker compose ps` = `healthy`, keine `.env`-Werte in Logs.
- **Dauer:** ca. `10 min`.

### Schritt 2 — Proxy, Caddy, XFF & IPv6 (`E-12`, `ABN-S2-H`, `ABN-S2-de`)
- **Was tun:** Aktive Caddy-Konfiguration per `diff` gegen `deploy/caddy/Caddyfile.vorlage` prüfen; keine pauschalen `trusted_proxies`, kein IP-Klartext-Zugriffslog; prüfen, dass `CENTRIC_VERTRAUTE_PROXYS` exakt auf die feste Container-IP von `caddy` im Netz `proxy` zeigt; `AAAA`-Record (IPv6) abgleichen; `caddy validate` vor jedem `caddy reload`.
- **Warum:** Falsches XFF lässt Rate-Limiter für alle Nutzer gemeinsam auslösen; Caddy liegt außerhalb des App-Containers.
- **Wo genau:** `<PROXY_VERZ>` auf `<VPS_HOST>`.
- **Erwartetes Ergebnis:** `caddy validate` fehlerfrei; genau einmal HSTS, kein `Server`-Kopf; im Container-Log steht `Herkunft: X-Forwarded-For wird von 1 vertrauten Einträgen angenommen.` (ohne `WARNUNG: Anfrage mit X-Forwarded-For`).
- **Nachkontrolle:** Header-Abruf `https://<APP_HOST>/gesund` + `/einrichten/umgebung` zeigt `vertrauteProxys: true`.
- **Dauer:** ca. `8 min`.

### Schritt 3 — E-Mail-Zustellprüfung (`E-9`, `FN:D5`, `docs/MAIL-SMTP-IONOS.md`)
- **Was tun:** Im Provider-Kundencenter (IONOS) SMTP-Freischaltung für Anwendungen & Sendelimits prüfen; eigenes Versandpostfach in `<ENV_DATEI>` prüfen (`CENTRIC_MAIL_WEG=smtp`, `CENTRIC_SMTP_HOST`, `CENTRIC_SMTP_PORT=465`, `CENTRIC_SMTP_SICHER=tls`, `RESEND_API_KEY` leer); Testmail-Matrix aus § 2 abarbeiten.
- **Warum:** Postfach-Passwort, Kundencenter und externes Prüfpostfach gehören zum Betreiberzugriff.
- **Wo genau:** Mail-Provider-Konsole → `<ENV_DATEI>` → synthetischer Testbetrieb → Prüfpostfach.
- **Erwartetes Ergebnis:** Siehe Testmail-Matrix (§ 2): Posteingang, `SPF=pass`, `DKIM=pass`, `DMARC=pass`, kein Passwort im Log.
- **Nachkontrolle:** `GET https://<APP_HOST>/zustellung/schluessel` liefert `mail: true`; `/gesund?detail=1` (`zustellung`) ohne `Konfiguration abgelehnt`.
- **Dauer:** ca. `10 min`.

### Schritt 4 — DNS & Mail-Authentifizierung (`D-22`, SPF/DKIM/DMARC, AAAA)
- **Was tun:** Prüfen, ob genau **ein** SPF-Eintrag (`v=spf1 ... ~all`), der gültige DKIM-Eintrag und `_dmarc.<DOMAIN>` (`v=DMARC1; p=none; ...`) existieren; `AAAA`-Record abgleichen; nur bei Bedarf `A`-Record für `<QA_HOST>` setzen.
- **Warum:** DNS-Zonenänderungen sind nur beim Domainanbieter möglich.
- **Wo genau:** DNS-Panel des Domainanbieters.
- **Erwartetes Ergebnis:** `dig +short TXT` liefert gültige SPF-/DKIM-/DMARC-Einträge ohne doppelten SPF.
- **Nachkontrolle:** Externe `dig`-Abfrage und TLS-Prüfung.
- **Dauer:** ca. `5 min`.

### Schritt 5 — WebPush-Zustellprüfung (`E-9`, `FN:D6`, `FN:P15`)
- **Was tun:** Auf physischem Android-Gerät (Chrome) und iPhone (installierte PWA, iOS >= 16.4) im synthetischen Testbetrieb unter `Einstellungen → Benachrichtigungen` Push aktivieren und Push-Matrix aus § 2 abarbeiten.
- **Warum:** Echte FCM-/APNs-Zustellung erfordert reale Browser-Push-Registrierungen auf Betreibergeräten.
- **Wo genau:** Smartphone + `https://<APP_HOST>` (Testbetrieb).
- **Erwartetes Ergebnis:** Siehe Push-Matrix (§ 2): System-Push erscheint ohne Klarnamen/Zeiten; Tippen öffnet App; Abmeldung löscht Abo.
- **Nachkontrolle:** `GET /zustellung/schluessel` (`vapid` gesetzt), `GET /zustellung/status` (`zugestellt`), `/gesund?detail=1` (`0` Push-`401/403`-Fehler).
- **Dauer:** ca. `7 min`.

### Schritt 6 — Persönliche Betreiber-2FA, Recovery & Wiederherstellung (`E-10`, `FN:Z9`, `FN:Z11`, `WR-5`, `WR-4`, `OP-04`)
- **Was tun:** Betreiberanmeldung mit TOTP prüfen; aktuelle `10` einmalige Recovery-Codes (`WIEDERHERSTELLUNG_ANZAHL=10`) von Verwalter + Betreiber im Passwortmanager verifizieren (Alt-Codes entfernen) sowie Erneuerungsweg über `WR-2` mit frischem TOTP bestätigen; Quittung `WP:WR-5` (`docs/acc45/KONTO-WIEDERHERSTELLUNG.md`) prüfen/zeichnen. Nach Betreiberentscheidung `OP-04` (`2026-12-30 11:49 CET`, Einzelunternehmen) ist **keine** Ehepartner- oder Vertrauensperson verpflichtend; `WR-4` bleibt absichtlich inaktiv (`CENTRIC_BETREIBER_WR4_FREIGABE=AUS`, `0` Vertrauenspersonen, `0` Fälle).
- **Warum:** Persönliche 2FA-Apps, Tresore und formale Quittungen sind personengebunden. Bei Doppelverlust (Authenticator und alle `10` Recovery-Codes) bleibt `werkzeug/betreiber-2fa-zuruecksetzen.mjs` auf `WR-4` absichtlich fail-closed (kein Solo-Offline-Reset, kein Mastercode, kein E-Mail-only-Reset).
- **Wo genau:** Authenticator-App, Passwortmanager, Betreiberkonsole `https://<APP_HOST>`.
- **Erwartetes Ergebnis:** 2FA aktiv & verifiziert; `10` aktuelle Recovery-Codes (`WIEDERHERSTELLUNG_ANZAHL=10`), `0` Alt-Codes im Tresor; `WR-2`-Erneuerung mit frischem TOTP bekannt; `WR-5` quittiert; `WR-4` bewusst inaktiv (`CENTRIC_BETREIBER_WR4_FREIGABE=AUS`, `0` VPs, `0` Fälle).
- **Nachkontrolle:** Audit-Protokoll (ohne Secrets) und `zugaenge-kontrolle.mjs` (`mit Faktor 1`).
- **Dauer:** ca. `12 min`.

### Schritt 7 — GitHub-Berechtigungen & Branch-Schutz (`D-12`)
- **Was tun:** Token-Scopes auf Minimalrechte prüfen (kein unnötiges `Administration`); Rulesets für `main`, `integration/release-v4` und `koordination/lease` gegen `docs/acc45/BETREIBER-BRANCHSCHUTZ.md` abgleichen (leere Bypass-Liste, `Restrict deletions`, `Block force pushes`).
- **Warum:** Repository-Admin-Einstellungen liegen ausschließlich beim Inhaber.
- **Wo genau:** GitHub Repository Settings → Rules & Personal Access Tokens.
- **Erwartetes Ergebnis:** Alle drei Schutzziele aktiv; `node werkzeug/branchschutz-pruefen.mjs` endet mit Exit `0`.
- **Nachkontrolle:** Lesender Lauf von `node werkzeug/branchschutz-pruefen.mjs`.
- **Dauer:** ca. `8 min`.

### Schritt 8 — Rückfallprobe (`E-14`) & Zielsystemprüfungen (`FN:S3`, `FN:S5`, `FN:Z10`, `FN:T11`)
- **Was tun:** `./ruecksprung.sh --trocken` (bzw. bei freigegebenem Fenster A→B→A nur auf P0-geschütztem Ziel ohne Schreibspur, sonst stoppt die Rücksprungsperre); unter bestätigter Bedingung **`0` echte Kundendaten** (`BM-S21`) die Schalter `CENTRIC_ABLOESEBUCH`, `CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS`, `CENTRIC_TEILSPEICHERUNG`, `CENTRIC_BESTAND_FENSTER` prüfen, `verlust-melden` mit Betreibercode (Erwartung `403`) testen sowie isolierten Wegwerf-Prüfraum für `FN:S3` (Löschlauf) und `FN:T11` (Schichtzyklus-Import ohne Planwirkung) ausführen und vollständig entfernen.
- **Warum:** Live-Schalter- und Rückfallprüfungen benötigen VPS-Zugriff und die Bestätigung „0 echte Kundendaten“.
- **Wo genau:** `<APP_VERZ>` auf `<VPS_HOST>` + synthetischer Wegwerf-Prüfraum.
- **Erwartetes Ergebnis:** Rückfall-Trockenlauf konsistent; `verlust-melden` mit Betreibercode liefert `403`; `FN:S3/S5/Z10/T11` protokolliert; keine Testreste in Produktion.
- **Nachkontrolle:** `/gesund` = `ok`, aktives Image unverändert, `zugaenge-kontrolle.mjs` sauber.
- **Dauer:** ca. `15 min`.

## 2. Konkreter Testmail- & WebPush-Prüfplan (`E-9`, `FN:D5`, `FN:D6`, `FN:P15`)

> **Datenschutzregel:** Ausschließlich synthetischer Testbetrieb und eigene Prüfadressen; keine echten Beschäftigtenadressen, keine Klarnamen/Zeiten im Betreff, Mailrumpf oder Push-Text (nur Hinweis + Verweis in die Anwendung).

| ID | Kanal | Testfall | Erwartetes Ergebnis | Nachweis (ohne Secrets) |
|---|---|---|---|---|
| M-1 | Mail | Trockenlauf vor Aktivierung (kein Schlüssel/SMTP aus) | Status `zugestellt` mit `trocken`, kein Versand | `/zustellung/status` |
| M-2 | Mail | Konfigurationsabfrage `GET /zustellung/schluessel` | `mail: true`, kein API-Schlüssel/Passwort in Antwort | Statuscode + JSON-Keys |
| M-3 | Mail | Testmail (z. B. Dienstplan geändert) an eigenes Postfach (min. 2 Anbieter) | Posteingang (nicht Spam), Betreff `<Art> — <Betrieb>`, Text „Bitte in CENTRIC öffnen.“ | Header-Auszug (ohne Token) |
| M-4 | Mail | Header-Authentifizierung | `SPF=pass`, `DKIM=pass`, `DMARC=pass` | Header-Prüfzeilen |
| M-5 | Mail | Datenschutz-Inhaltsprüfung | Keine Personennamen, Zeiten, Gesundheits-/Schutzangaben | Sichtprüfung |
| M-6 | Mail | Negativfall falsches SMTP-Passwort / ungültige Domain (im Test) | Klasse `konfiguration`, keine Empfängersperre, kein Passwort im Log, Warnung in `/gesund?detail=1` | Log-Prüfung (redigiert) |
| M-7 | Mail | Negativfall ungültige Empfängeradresse (422 auf `to`) | Dauerhaft fehlgeschlagen bzw. Adresssperre per HMAC (`CENTRIC_PFEFFER`) | `/zustellung/status` |
| P-1 | Push | Schlüsselabfrage `GET /zustellung/schluessel` | `vapid` = 87-Zeichen publicKey (base64url) | Länge + Format |
| P-2 | Push | Android Chrome: Aktivieren + Test-Auslösung im Hintergrund | System-Push `<Art>` ohne Klarnamen/Zeiten; Tippen öffnet App | Datum + Gerätetyp |
| P-3 | Push | iOS Safari (installierte PWA, iOS >= 16.4): Aktivieren + Auslösung | System-Push erscheint auf Sperrbildschirm/Mitteilungscenter | Datum + iOS-Version |
| P-4 | Push | Push-Berechtigung im Browser verweigert | App bleibt voll nutzbar, kein Abbruch/Fehlerbanner | Sichtprüfung |
| P-5 | Push | Abmelden (Logout) auf geteiltem Gerät | Push-Anmeldung wird entfernt; keine weitere Zustellung nach Logout | `/zustellung/status` |
| P-6 | Push | Zustellstatus & Gesundheit | `/zustellung/status` = `zugestellt`; `/gesund?detail=1` ohne `401/403` | JSON-Zähler |
| P-7 | Push | Fremder Push-Endpunkt (nicht Allowlist) | Ablehnung mit HTTP `400` (`CENTRIC_PUSH_HOSTS`-Schutz) | Statuscode |

*Lokal vorab abgedeckt:* `npx vitest run pruefungen/post-smtp.test.js` (SMTP-Protokoll, TLS/STARTTLS, AUTH PLAIN/LOGIN, Header-Injection, Dot-Stuffing, kein Passwort in Ausgaben) sowie `pruefungen/webpush-echt.test.js`.

## 3. Offene Reste außerhalb des Repositories (`D-24`)

- [ ] Durchführung der Sitzung (ca. `60–75 min` netto) auf dem Zielsystem und mit physischen Endgeräten.
- [ ] Reale SMTP-Testmail (M-3..M-5) & reale WebPush-Zustellung (P-2..P-5) auf Android/iOS.
- [ ] Quittierung `WP:WR-5` (kein `WR-4`-Pflichtsetup nach `OP-04` vom `2026-12-30 11:49 CET`, Einzelunternehmen; `CENTRIC_BETREIBER_WR4_FREIGABE=AUS`, `0` Vertrauenspersonen, `0` Fälle; Doppelverlust über `werkzeug/betreiber-2fa-zuruecksetzen.mjs` bleibt fail-closed).
- [ ] Prüfung der VPS-`.env`-Schalter, Caddy-Konfiguration, GitHub-Rulesets und `E-14` / `FN:S3,S5,Z10,T11` bei `0` echten Kundendaten.
