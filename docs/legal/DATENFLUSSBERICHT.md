# Technischer Datenflussbericht (lesend)

**ENTWURF.** Stand `087fbe9`, 2026-11-07. Quelle ausschließlich Repository (Code, `.env.example`, Doku). Kein Zugriff auf VPS, Produktion, Caddy-Live-Konfiguration oder Anbieterkonten. Es werden nur ENV-**Namen** und Code-**Vorgaben** genannt, keine Werte.

## 1. Übersicht

```
Browser/PWA ──TLS──> Caddy (VPS, Anbieter betreibt) ──Docker-Netz "proxy"──> centric-dp-web:3000 (Node)
   │  Gerätespeicher: SW-Cache /api/bestand, Stempelpuffer, Sitzungsmerkmal          │
   │                                                                                 ├─ Ablage: Dateien unter CENTRIC_DATEN (VPS-Volume)
   │                                                                                 ├─ IONOS-SMTP (smtp.ionos.de:465, aktiv; Resend ungenutzt gemäß D-14)
   │                                                                                 ├─ optional Web-Push-Dienste der Browserhersteller
   │                                                                                 ├─ optional Redis-REST (Bremse)
   │                                                                                 ├─ optional Alarm-Webhook
   │                                                                                 └─ Intelligence: nicht verdrahtet, kein Netzcode
   └─ Host-Cron (außerhalb Container): restic → Außer-Haus-Ziel (Ziel offen)
```

## 2. Flüsse im Einzelnen

| Fluss | Daten | Empfänger / Ort | Schalter (Vorgabe im Code) | Beleg | Offen |
|---|---|---|---|---|---|
| Website (Marketing) | Aufrufdaten | nicht im Repo (Quellen extern) | — | `marketing/` enthält nur Texte/Material | O-08: Hosting, Cookies, Analytics, Formulare |
| App-Auslieferung | Aufrufdaten, statische Dateien, Schriften selbst ausgeliefert | Caddy → Node | — | `deploy/caddy/Caddyfile.vorlage`, `index.html` (keine Fremd-URLs gefunden) | Live-Caddyfile |
| Caddy-Zugriffslog | Roh-IP, Zeit, URL, UA (falls aktiv) | VPS | in Vorlage **kein** `log`-Block | Caddyfile.vorlage (Schluss) | Live-Stand, Rotation (O-07) |
| Docker-Containerlog | stdout/stderr des Servers; laut Suche keine Klartext-IP, URLs ohne Abfrage, Feed-Geheimnis geschwärzt | VPS, `json-file` 3 × 10 MB | — | `deploy/compose.yml:78-82`, `server/lib/schutz.mjs:1012-1022`, `server.mjs:447` | Host-Logrotation/Journal |
| Herkunftsadresse | IP aus XFF nur von vertrauten Proxys | Speicher nur als 16-Hex-Kürzel (SHA-256 **ohne** Geheimnis) in Bremse und Spur | `CENTRIC_VERTRAUTE_PROXYS` (leer = niemandem trauen) | `schutz.mjs:23, 426, 485-487, 572-614, 1065` | Kürzel ist rückführbar (T-04) |
| Protokoll „Spur“ | Art, Kennung, Rolle, Personenkennung, Tag, IP-Kürzel | Ablage `centric-spur` | Löschung nach 30 Tagen nur bei `CENTRIC_DATENSCHUTZLAUF=an`, sonst sporadisch beim Lesen der Lage | `schutz.mjs:1010, 1136-1145`, `datenschutzlauf.mjs:228`, `server/funktionen/lage.mjs:27` | Modusentscheidung |
| Anmeldung/Sitzung | Code-HMAC (Pfeffer), Sitzungs-Hash, Rolle | Ablage `centric-sitzungen` | 12 h fest / 30 min Ruhe, Betreiber 2 h | `sitzungen.mjs:64-70`, `codes.mjs` | — |
| Zweiter Faktor | TOTP-Geheimnis AES-256-GCM (Schlüssel aus Pfeffer), Wiederherstellungscodes als HMAC | Ablage | `CENTRIC_ZWEIFAKTOR_PFLICHT` (aus), `CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT` (in Produktion immer Pflicht) | `zweifaktor.mjs:1-37`, `betreiber-zweifaktor.mjs:44-55` | Kundenrollen ohne 2FA |
| Betriebsbestand | Personal-, Plan-, Zeit-, Abwesenheits-, Schutz-, Moduldaten | Dateiablage auf VPS, keine App-Verschlüsselung ruhender Daten | `CENTRIC_DATEN`, `CENTRIC_ABLAGE` | `rechtliches/auftragsverarbeitung.md:223-227` (Aussage), `server/lib/ablage.mjs` | Datenträgerverschlüsselung IONOS (O-06) |
| Geo-Stempeln | Rohkoordinate nur in der Anfrage; gespeichert Status, Grund, gerundete Entfernung, Genauigkeit, Referenzort | Server | je Betrieb `einstellungen.geoPruefung` (Vorgabe aus) | `geo.mjs:18-21, 309-317` | — |
| Gerät: Stempelpuffer | Stempelereignis inkl. **Rohkoordinate** bis Quittung/Ablehnung, danach geleert; bestätigte Ereignisse 24 h | IndexedDB, Rückfall localStorage | nur wenn Geo an | `src/stempelpuffer.js:23-27, 117-133, 191, 199, 235` | Transparenztext (T-10) |
| Gerät: Service Worker | letzte `/api/bestand`-Antwort (rollengefiltert), an Sitzung gebunden, beim Abmelden gelöscht | Cache Storage | — | `public/sw.js:56, 112, 187-210` | §-25-Inventur (T-10) |
| Gerät: Sitzungsmerkmal | Bearer-Token | sessionStorage; localStorage nur bei „angemeldet bleiben“ | Nutzerwahl | `src/speicher.js:76-81` | §-25-Inventur |
| E-Mail | Empfänger, Betreff, Text | IONOS-SMTP (`smtp.ionos.de:465`, TLSv1.3, `AUTH PLAIN`; aktiv) | `CENTRIC_MAIL_WEG=smtp`, `CENTRIC_SMTP_*`, `CENTRIC_ZUSTELL_*` (Resend `RESEND_API_KEY` ungenutzt gemäß `D-14`) | `server/lib/post-smtp.mjs` (`server/lib/post.mjs` nicht eingesetzt) | Vertragsabdeckung E-Mail-Produkt nach Anhang 1 (siehe Abschnitt 4) |
| Web Push | Push-Endpunkt, verschlüsselter Inhalt | Push-Dienste: `fcm.googleapis.com`, `*.push.services.mozilla.com`, `*.push.apple.com`, `*.notify.windows.com` (+ `CENTRIC_PUSH_HOSTS`) | `VAPID_PUBLIC`, `VAPID_PRIVATE`, `VAPID_KONTAKT` | `server/lib/pushziel.mjs:47-53`, `server/lib/webpush.mjs:52-64` | Drittlandbezug in Texten (T-03) |
| Zustellprotokoll | Zustellversuche | Ablage | `CENTRIC_ZUSTELLPROTOKOLL_TAGE` (30), wirkt nur bei Datenschutzlauf `an` | `server.mjs:527-539` | — |
| Bremse extern | Zählerschlüssel (Kürzel) | Redis-REST (Upstash-kompatibel), falls gesetzt | `REDIS_REST_URL`, `REDIS_REST_TOKEN` (ohne: Ablage) | `.env.example:153-156` | Anbieter/Region falls genutzt |
| Alarm | Betriebsmeldungen | Webhook-Ziel | `CENTRIC_ALARM_WEBHOOK` (aus), `CENTRIC_UEBERWACHUNG` (an) | `.env.example:79-99` | Dienst/Inhalt (O-16) |
| In-App-Sicherungen | Vollkopie des Raumbestands | Ablage `sicherung:<raum>:…` | Ausdünnen bei Anlage: 20 neueste + je Tag eine (ohne Höchstalter); Plan 14 T täglich / 90 T wöchentlich / max. 90 T nur bei `an` | `sicherungen.mjs:97-117`, `datenschutzlauf.mjs:70, 200-212` | Z-03 |
| Außer-Haus-Sicherung | Ablage-Abbild, restic-verschlüsselt | Ziel offen (Empfehlung Hetzner Storage Box oder S3 EU) | Host-Cron, `RESTIC_*`; Retention `--keep-daily 7 --keep-weekly 4 --keep-monthly 12`; Status `CENTRIC_SICHERUNG_STATUS` | `docs/BETRIEB-SICHERUNG.md:7, 25`, `deploy/sicherung/` | Ziel, AVV, Restore auf VPS (B4/B5), Widerspruch zu 60-Tage-Löschung (Z-02) |
| Intelligence | geplant: minimiertes Faktenpaket | keiner (Attrappe; Live-Stumpf wirft) | Namen nur im Code, nicht verdrahtet: `CENTRIC_KI_MODUS`, `CENTRIC_KI_ANBIETER_LIVE`, `CENTRIC_KI_ANBIETER_SCHLUESSEL` (alle aus) | `server/lib/intelligence/gateway/schalter.mjs:13-17`, `anbieter-live.mjs:24-26` | E-25/E-26 |
| Löschläufe | — | Server, täglich (Start + 1 min, dann 24 h) | `CENTRIC_AUFRAEUMEN` (an; `aus` schaltet auch Datenschutzlauf ab), `CENTRIC_DATENSCHUTZLAUF` (`vorschau`) | `server.mjs:493-548`, `aufbewahrung.mjs:167-173` | Modus `an` erst nach Freigabe |
| Öffentliche Zugänge | Registrierung, Selbststart, Demo | Server | `CENTRIC_PUBLIC_REGISTRATION`, `CENTRIC_SELBSTSTART`, `CENTRIC_DEMO` (alle aus) | `.env.example:56-105` | — |
| Selbstregistrierung (Konto) | Adresse, Vor- und Nachname, Betriebsname, Zeitpunkte; Token nur als Prüfsumme; Versandbuch (Zeitpunkte der Bestätigungsmails) | Ablage `centric` (`account:`, `kontoId:`, `regversand:`, `token:`) | `CENTRIC_PUBLIC_REGISTRATION` (aus); Löschung **unbestätigter** Konten (ohne Passwort, ohne Mitgliedschaft) nach `CENTRIC_UNBESTAETIGT_LOESCHEN_TAGE` (Vorgabe 7) ohne Änderung im täglichen Lauf, samt Zeiger, Versandbuch und abgelaufenen Token; Protokoll nur Anzahl | `server/lib/accounts.mjs` (`unbestaetigteSelbstregistrierungenLoeschen`), `server/lib/aufraeumen.mjs` | Auskunft: ein unbestätigtes Konto ist bis zur Löschung über die Adresse auffindbar (Betreiberweg); bestätigte Konten fallen unter die allgemeine Kontolöschung (offen) |
| Testbetrieb-Anspruch | gepfefferter Prüfwert der Anspruchsadresse (ohne `+tag`, Gmail ohne Punkte) und Kontokennung; Tageszähler ohne Personenbezug | Ablage `centric` (`testanspruch:`, `testbetriebe-tag:`) | `CENTRIC_KONTO_TESTBETRIEBE_JE_TAG` (Vorgabe 50) | `server/lib/provisionierung.mjs` | Aufbewahrung des Anspruchsvermerks: unbefristet, damit ein Postfach nur einen Testbetrieb bekommt (Betreiberentscheidung über eine Frist offen) |
| Hosting | gesamter Bestand | IONOS SE, VPS, laut Doku Spanien; Arsys Internet S.L.U. | — | `rechtliches/auftragsverarbeitung.md:356-371` | Vertrag/Region belegen (O-06) |

## 3. Kernaussagen
1. Kein Drittlandfluss in der Code-Vorgabe; jeder externe Empfänger hängt an einem ENV-Schalter oder an Host-Konfiguration.
2. Roh-IP kann nur außerhalb der Anwendung entstehen (Caddy-Log, Provider, Host); dort fehlt der Nachweis.
3. Das IP-Kürzel der Anwendung ist pseudonym, nicht anonym, und mit geringem Aufwand rückführbar.
4. Löschzusagen hängen an `CENTRIC_DATENSCHUTZLAUF=an` (Fristen, Spur, Sicherungsplan) bzw. an der restic-Retention — beides im Repo nicht als aktiv belegt.

## 4. Abgleich 09.12.2026 (RECHT-1, lesend)

**ENTWURF, KI-gestützt.** Quelle: Quelltext auf `acc45/steuerung-archiv` (Stand 09.12.2026), Betriebsdokumentation und Berichte im Repository, Betreiberangaben vom 09.12.2026 (Inhalt der IONOS-Vertragsunterlagen nur lokal beim Betreiber). Kein Zugriff auf Produktion, VPS oder Anbieterkonten. Drei Stufen werden getrennt: **konfigurierbar** (Code und Schalter vorhanden), **eingesetzt** (in der Produktion eingeschaltet, laut Unterlagen), **Übermittlung nachgewiesen** (ein tatsächlicher Datenfluss ist dokumentiert). Abschnitt 2 oben ist der Stand vom 07.11.2026; wo er abweicht, gilt dieser Abschnitt.

### 4.1 Externe Empfänger

| Empfänger | Konfigurierbar (Beleg) | Eingesetzt (Beleg) | Übermittlung nachgewiesen | Folge für die Texte |
|---|---|---|---|---|
| **Resend (USA), Mailversand** | ja: `server/lib/post.mjs` (`api.resend.com`, nur mit `RESEND_API_KEY`, sonst Trockenlauf); Vorgabe aus (`.env.example`, Betriebshandbuch „aus“) | **nein.** Der SMTP-Weg (`server/lib/post-smtp.mjs`) startet nur ohne `RESEND_API_KEY` (sonst Konfigurationsfehler); laut `docs/CENTRIC-STAND.md` (Schalter live, 04.12.) und Bericht `docs/berichte/2026-12-04/0700-FORTSCHRITT.md` ist der SMTP-Weg in der Produktion konfiguriert und funktionsfähig. Kein Beleg für einen gesetzten Resend-Schlüssel; die Alarmierung über Resend (Priorität 4 der Entscheidung vom 07.12.) ist nicht implementiert (`server/lib/gesund.mjs` kennt nur einen Webhook) | nein | Resend nur als „nicht eingesetzt, nur konfigurierbar, Vorgabe aus“ führen (AVV Anlage 2, VVT B4, Datenschutz § 10) |
| IONOS-Postfach per SMTP (1&1 Mail & Media laut Anhang 2) | ja: `CENTRIC_MAIL_WEG=smtp`, `CENTRIC_SMTP_*` (`docs/MAIL-SMTP-IONOS.md`) | ja (Stand 03./04.12.2026; aktueller Schalterstand nach REL-APP-2 nicht erneut erhoben) | im isolierten Probecontainer mit gleicher Konfiguration (03.12., Empfänger nur das eigene Postfach, `docs/berichte/2026-12-03/1017-FORTSCHRITT.md`); Anmeldeprobe aus dem Produktionscontainer (04.12., nur Anmeldung, keine Zustellung). Ein Versand aus der laufenden Produktion an Dritte ist nicht dokumentiert | als eingesetzter Mailweg führen; Vertragsabdeckung des E-Mail-Produkts nach Anhang 1 offen |
| Kontaktpostfach (IONOS) | – | ja; nach Betreiberangabe keine Weiterleitung an andere Anbieter | – | Datenschutz § 10, VVT A3 |
| Kontaktformular über den Server (`server/funktionen/kontakt.mjs`) | ja: `CENTRIC_KONTAKTFORMULAR` (Vorgabe aus), Versand über denselben Mailweg | nicht belegt; die Website beschreibt das `mailto`-Formular | nein | unverändert Entwurf (`KONTAKTFORMULAR-DATENSCHUTZ-ENTWURF.md`) |
| Web-Push (Browserhersteller) | ja: `server/lib/webpush.mjs`, `pushziel.mjs` | Schlüssel gesetzt (`docs/CENTRIC-STAND.md`, 04.12.) | nein (Betreiberliste: konfiguriert, ohne Anmeldungen) | „bei Aktivierung“, Drittlandbewertung offen |
| Alarm-Webhook | ja: `CENTRIC_ALARM_WEBHOOK` (Vorgabe aus) | nicht belegt | nein | VVT A7, AVV Anlage 2 offen |
| Ping-Dienst der Sicherungsskripte | ja: `ALARM_PING_URL`, `PROBE_PING_URL` (`deploy/sicherung/gemeinsam.sh`) | nicht belegt | nein | offen |
| Redis-REST (Bremse) | ja: `REDIS_REST_URL` (Vorgabe aus) | nicht belegt | nein | nicht nennen |
| Schriften, Karten, Analyse | nein: keine Fremd-URLs in `index.html`, `src/`, `public/`, `website/build.py` gefunden | – | – | „keine Drittdienste“ bleibt richtig |
| Modell-Gateway / KI | Namen im Code, nicht verdrahtet; `CENTRIC_HILFE_ASSISTENT=suche` (ohne Antwortdienst) | nein | nein | „keine Live-KI“ bleibt richtig |
| restic außer Haus | ja (`deploy/sicherung/`) | ja, täglich (`docs/acc45/SICHERUNG-IST-2026-12-03.md`); Ziel laut `RECHTSPRUEFUNG-BUENDEL.md` IONOS Object Storage | ja (Snapshots, monatliche Probe) | Region und Vertragsabdeckung offen |
| IONOS Cloud Backup (Acronis) | Agent auf dem VPS (Ist-Erhebung 03.12.) | ja, nach Betreiberangabe regelmäßig erfolgreich | ja (laut Betreiber) | Speicherregion **nicht bestätigt**; keine Zusage vollständiger Wiederherstellbarkeit |
| Claude Code (Anthropic), Entwicklung | – | Entwicklungswerkzeug, kein Dienst der Anwendung | Repository-Inhalte (öffentlich) und synthetische Daten; zusätzlich belegt: lesende Wartungszugriffe aus Entwicklungssitzungen auf den Produktionsserver (u. a. `docs/acc45/SICHERUNG-IST-2026-12-03.md`, Vorprüfungen auf Datenkopien in `docs/CENTRIC-STAND.md`) | getrennt von produktiven Auftragsverarbeitern führen; vor Echtdaten regeln (TOM T-24) |

**Ergebnis Resend:** konfigurierbar, nicht eingesetzt, keine Übermittlung nachgewiesen. Der frühere Satz „Resend ist der einzige im Quelltext implementierte Versandweg“ ist seit dem SMTP-Weg falsch und wurde ersetzt; der Testabgleich (`pruefungen/rechtstexte.test.js`, T-03) prüft jetzt beide Wege und den gegenseitigen Ausschluss.

### 4.2 Widersprüche zwischen Texten und Betreiberangaben

1. **Firma und Rechtsform:** *(historisch 09.12.2026, abgelöst durch Betreiberentscheidung 30.12.2026: **Einzelunternehmen**, Geschäftsbezeichnung **CENTRIC Dienstplanung**, **KEINE UG**):* Die Website nannte früher „Centric UG (haftungsbeschränkt)“ bzw. vorübergehend „Gründung … in Vorbereitung“. **[BEREINIGT am 30.12.2026 in `website/build.py:1082,1088,2728,2742,2743,2756,2765,2972` sowie `rechtliches/*.md` — durchgängig `CENTRIC Dienstplanung`, Einzelunternehmen, keine UG.]**
2. **AVV mit IONOS:** Website-Datenschutz (Abschnitt 8) „Liste der Unterauftragsverarbeiter … liegt derzeit im Entwurf vor“ und „ob der E-Mail-Dienst vom AVV erfasst ist, ist noch nicht abschließend geklärt“ — seit 09.12. liegt Anhang 2 (V4.6) vor und nennt 1&1 Mail & Media für E-Mail; die Abdeckung des konkreten E-Mail-Produkts nach Anhang 1 (Abschnitt 7: VPS, Cloud Server, Cloud Backup) bleibt zu bestätigen.
3. **Rechtsentwürfe (R2) zum Mailweg:** „Resend einziger Versandweg, SMTP nicht implementiert“ — widerlegt durch `post-smtp.mjs` und Produktionsstand; in R3 korrigiert.
4. **Sicherung:** R2-Texte „Einrichtung nicht belegt“ — überholt (restic läuft, Acronis läuft). Gegenrichtung: Website „Sicherungen“ und VVT-Altstand nennen die Acronis-Sicherung nicht; Speicherregion unbestätigt.
5. **Restic-Ziel IONOS Object Storage:** Betreiberangabe nennt als AVV-Leistungen VPS, Cloud Server und Cloud Backup; ob Object Storage erfasst ist, ist offen.
6. **Entwicklungswerkzeug:** Betreiberangabe „getrennt von produktiven Auftragsverarbeitern, kein produktiver Datenfluss“ vs. belegte lesende Entwicklungszugriffe auf den Produktionsserver. Solange nur synthetische Daten vorliegen, betrifft das keine Kundendaten; vor echten Beschäftigtendaten zu regeln.
7. **Selbststart/Demo:** Texte sagten „per Voreinstellung aus“; laut Betriebsunterlagen (04.12.) waren Demo und Selbststart produktiv an. Aktueller Stand nach REL-APP-2 nicht erneut erhoben.

### 4.3 Website-Stellen, die nach Freigabe anzupassen wären (nicht geändert)

| Fundstelle `website/build.py` | Inhalt heute | Anpassung |
|---|---|---|
| Fußzeile (Adressblock und Copyright, um Zeile 650–656) | „Centric UG (haftungsbeschränkt)“ | **[BEREINIGT 30.12.2026 in `website/build.py:1082,1088` — `CENTRIC Dienstplanung`, Einzelunternehmen, kein UG-Zusatz]** |
| Kontaktseite „Anschrift“ (um Zeile 1862) | wie oben | wie oben |
| Impressum (um Zeile 1871–1890) | Firma ohne Gründungsstand; kein Hinweis auf fehlende Registereintragung | „in Gründung“, Satz „keine Handelsregistereintragung“, Vertretung im Gründungsstadium nach Rechtsklärung |
| Datenschutz Abschnitt 1 (um Zeile 1901) | Verantwortlicher ohne Gründungsstand | wie oben |
| Datenschutz Abschnitt 6, Mailversand (um Zeile 1990) | „E-Mail-Dienst der IONOS SE eingerichtet (SMTP)“ | richtig; ggf. 1&1 Mail & Media als Unterauftragnehmer nennen |
| Datenschutz Abschnitt 8 (um Zeile 2018–2028) | AVV „besteht“; Unterauftragnehmerliste „im Entwurf“; E-Mail-Abdeckung „nicht abschließend geklärt“ | AVV vom 09.12.2026 mit Anhang 2; Arsys, Acronis, 1&1 Mail & Media, Open-Xchange (soweit genutzt); externe Sicherung (Acronis) mit unbestätigter Region |
| Seite Datenschutz/Sicherheit: Karte „Sicherungen“ (um Zeile 1487–1491) und Liste „Unterauftragsverarbeiter (derzeit im Entwurf)“ (um Zeile 1466) | ohne Acronis/restic; Liste „im Entwurf“ | externe Sicherung ohne Zusage der Wiederherstellbarkeit; Liste vorhanden |
| FAQ „Wo liegen unsere Daten?“ (um Zeile 1498–1503, 1782–1784) | Server Spanien | richtig; Sicherungsregion als nicht bestätigt ergänzen, falls Sicherungen erwähnt werden |
| Datenschutz Abschnitt 5 Testzugang (um Zeile 1925–1946) | Testzugang mit erfundenen Daten | richtig; ggf. Satz zum derzeitigen Stand (nur synthetische Daten) |

## 5. Aktualisierung 2026-12-28 — Produktiv-KI (Google Gemini Developer API, nicht live)

**Maßgeblich für alle aktiven KI-Aussagen (ersetzt historische Zeilen „Intelligence: nicht verdrahtet, kein Netzcode“ oben):**

| Empfänger / Pfad | Status (Quelltext `48d3de3cd`) | Verarbeitungsort & Aufbewahrung (Betreiberentscheidung 28.12.2026) | Offen vor Live-Schaltung |
|---|---|---|---|
| **Google Cloud EMEA Limited** (DE-Ländertabelle; ältere Entwurfsverweise: Google Ireland Limited / Google LLC) — **Gemini Developer API (`gemini_generate`, Paid Tier 1 / Paid Services)**; Modelle: `gemini-3.5-flash-lite`, `gemini-4-neon`, `gemini-4-carbon` (Standardalternative `gemini-4-hydrogen`); **19 BE-02-Funktionen** (`53`, `54-F1`..`F6`, `54-F8`..`F18`, `55-F7A`) | **konfigurierbar, nicht live** (`CENTRIC_KI_ANBIETER_LIVE=aus`, `CENTRIC_GEMINI_GLOBAL_FREIGABE` aus, `CENTRIC_KI_AVV_DATUM` **nicht befüllt**); Transportweg im Code vorhanden (`server/lib/intelligence/transport/*`, `konfig/developer-api.mjs`; `store: false` in `http-transport.mjs` entfernt, BE-10A in `positivliste.mjs` umgesetzt) | **Global (inkl. USA, keine EU-Datenresidenz-Garantie / kein nachgewiesener EWR-only-Modus)**; **kein belegtes ZDR**; bis zu **55 Tage Missbrauchsüberwachung** (**K03: keine 7-Tage-Löschzusage für Klarnamen oder Google-Prompts/-Antworten; produktiver Transfer identifizierbarer Beschäftigtendaten derzeit nicht freigabefähig; nur synthetische oder wirksam anonymisierte Inhalte**); optionales AI-Studio-Projektlogging (`GenerateContent`, `Interactions`) am `30.12.2026` **separat/AUS** (bei Aktivierung 7/14/28/55 Tage wählbar); **kein Modelltraining (Paid Services)**; Nutzlast: HMAC-Alias-pseudonymisierte Faktenpakete (0 Klarnamen im Standardmodus, **keine Gesundheits-/Diagnose-/Patienten-/Bankdaten**); automatische DPA-Einbeziehung belegt (Processor DPA v10 `07.05.2026`, `business.safety.google/processorterms/`), Anlage 3A § 7 (DPF/SCCs) + TIA | projektspezifisches `CENTRIC_KI_AVV_DATUM`, Beschäftigtendaten-/Art.-9-Zulässigkeit, TIA-Abzeichnung, dienstspezifische DPA-§-11.2-Liste (`business.safety.google/subprocessors/`; Cloud/Vertex-Liste nicht übertragbar), Vorab-Kundeninformation |
| **Lokale Dokumenten-Pipeline (`55-F7B`) & Schwärzung (`58`)** | strikt lokal ohne externe KI | keine Übermittlung an Google; F7B-Originale sofort nach Übernahme bzw. max. **7 Tage** (max. 24 h Audit-Stichprobe) — durch Googles 55-Tage-Missbrauchsüberwachung **nicht verlängert** | — |
| **Entwicklungswerkzeuge (Claude Code / Anthropic, Google Antigravity / Google)** | keine produktiven Auftragsverarbeiter der Anwendung | strikt getrennt von Kundendaten / Gemini Developer API; nur synthetische Daten | Wartungs-/Entwicklungszugriffe vor Echtdaten regeln (**T-24**) |
