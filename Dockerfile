# syntax=docker/dockerfile:1
# =====================================================================
#  CENTRIC — Container-Bau in drei Stufen
#
#  1. bauen     Oberfläche mit Vite übersetzen (braucht alle Werkzeuge)
#  2. laufzeit  nur die Pakete, die der Server zur Laufzeit braucht
#  3. bild      das schlanke Ergebnis: Node 22, dist/, Funktionen, Server, dazu
#               die wenigen Module aus src/, die der Server selbst lädt
#
#  Bauen:  docker build \
#            --build-arg VITE_ANWENDUNG_URL=https://app.centric-dienstplanung.de \
#            --build-arg VITE_KONTAKT_MAIL=info@centric-dienstplanung.de \
#            -t centric-dp .
#
#  VITE_*-Werte werden beim Bauen in die Oberfläche eingesetzt und sind
#  nicht geheim. Geheimnisse kommen NIE hier hinein, sondern zur Laufzeit
#  über die Umgebung (siehe .env.example).
#
#  Basisbild per Digest (WP-32). Ein Tag wie `node:22-alpine` zeigt jede
#  Woche auf ein anderes Bild — zwei Bauten desselben Commits konnten so
#  verschiedene Systempakete enthalten, und niemand sah es. Der Digest ist
#  der Inhalt selbst; das Tag davor steht nur zur Lesbarkeit und wird beim
#  Ziehen ignoriert.
#
#    Stand      2026-12-14 (Dependabot-PR #746, Digest 2dcba0c1…),
#               Multi-Arch-Index, nicht ein einzelnes Bild
#    Ermittelt  docker buildx imagetools inspect node:22-alpine
#               (oder ohne Docker: Registry-API von Docker Hub, Kopf
#               docker-content-digest der Manifestliste)
#    Erneuern   Dependabot (.github/dependabot.yml, Ökosystem docker)
#               schlägt neue Digests wöchentlich als Pull Request vor; der
#               Trivy-Lauf (.github/workflows/lieferkette.yml) prüft das
#               neue Bild, bevor es gemergt wird. Alle drei FROM-Zeilen
#               tragen denselben Digest und werden gemeinsam geändert.
# =====================================================================

# ---------------------------------------------------------------------
FROM node:22-alpine@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498 AS bauen
WORKDIR /app
ENV CI=true
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ARG VITE_ANWENDUNG_URL
ARG VITE_KONTAKT_MAIL
ARG VITE_KONTAKT_TELEFON
ARG VITE_KONTAKT_ZEITEN
ENV VITE_ANWENDUNG_URL=$VITE_ANWENDUNG_URL \
    VITE_KONTAKT_MAIL=$VITE_KONTAKT_MAIL \
    VITE_KONTAKT_TELEFON=$VITE_KONTAKT_TELEFON \
    VITE_KONTAKT_ZEITEN=$VITE_KONTAKT_ZEITEN
RUN npm run build

# ---------------------------------------------------------------------
FROM node:22-alpine@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498 AS laufzeit
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force

# ---------------------------------------------------------------------
FROM node:22-alpine@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498 AS bild
ENV NODE_ENV=production \
    PORT=3000 \
    CENTRIC_DATEN=/data \
    CENTRIC_ABLAGE=dateien
# Bild-Scan 2026-12-02 (Basisbild inzwischen per PR #746 auf Digest 2dcba0c1… gehoben, Stand 2026-12-14): Alpine-Pakete
# werden sicherheitshalber weiter auf den Stand der Paketquelle gehoben (frühere Befunde: libcrypto3/libssl3 HIGH
# CVE-2026-107494, busybox HIGH CVE-2026-140044; weitere folgen laufend), statt je Befund einzelne Pakete zu nennen.
# Reproduzierbar bleibt der Digest des fertigen Bildes (Freigabeliste), nicht der Bauzeitpunkt.
RUN apk upgrade --no-cache
WORKDIR /app

COPY --from=laufzeit /app/node_modules ./node_modules
COPY --from=bauen /app/dist ./dist
COPY server ./server
# IMP-3: SheetJS-Parser (server/lib/import/parser-kern.mjs importiert vendor/sheetjs/xlsx.mjs)
COPY vendor ./vendor
COPY server.mjs package.json ./
# Fachlogik aus src/, die der Server zur Laufzeit lädt (server/funktionen/daten.mjs: Urlaubskonto, Jahreswechsel und
# Halbtag). Genau die Importhülle, nicht ganz src/ (keine Oberfläche). Die Prüfung abbild-huelle.test.js wird rot, sobald
# Hülle und diese Zeilen auseinanderlaufen: fehlende wie überzählige Dateien.
COPY src/aufbewahrung.js src/csvfeld.js src/fahrzeit.js src/istdaten.js src/migration.js src/paketlogik.js \
     src/ppprl.js src/preisgestaltung.js src/regelregister.js src/regelwerk.js src/schutzkonflikte-hook.js \
     src/standorte.js src/stempelpuffer.js src/stempelvorgang.js src/stufen.js src/tarifwerke.js \
     src/warnstufen.js ./src/
COPY src/lib/berechtigung.js src/lib/dateiname.js src/lib/datum.js src/lib/fachlogik.js src/lib/format.js \
     src/lib/lohn-schalter.js src/lib/rollen.js src/lib/tauschgesuche.js ./src/lib/
# Sicherung und Wiederherstellung der Ablage (BEREITSTELLUNG.md, 5.4) — im Bild,
# damit der VPS kein eigenes Node braucht.
COPY werkzeug/ablage-sicherung.mjs ./werkzeug/
# Rückweg bei unlesbarer Datei (docs/BETRIEB-SICHERUNG.md, §4a) — ebenfalls im
# Bild, aus demselben Grund. journal-pruefen braucht ablage-pruefen, beide die
# Ablage-Bibliothek unter server/ und ablage-sicherung (oben). Aufruf nur mit
# angehaltenem Dienst: docker run --rm --network none --user 1000:1000 \
#   -v "$PWD/data:/data" <bild@digest> node /app/werkzeug/ablage-pruefen.mjs …
COPY werkzeug/ablage-pruefen.mjs werkzeug/journal-pruefen.mjs ./werkzeug/
# Feste Proben für das Pre-Production-Gate (docs/PRE-PRODUCTION-GATE.md, 8).
# Kein Endpunkt, kein Start, keine Argumente: Sie laufen nur, wenn jemand
# ausdrücklich `node /app/werkzeug/staging-….mjs` im Container aufruft, und
# sprechen fest http://127.0.0.1:3000 an. Genau diese drei Dateien.
COPY werkzeug/staging-smoke.mjs werkzeug/staging-geo.mjs werkzeug/staging-aufraeumen.mjs ./werkzeug/

# WP-32d: Betreiber-2FA. Die Wiederherstellung am Server (Datenordner, Pfeffer und Betreibercode noetig; docs/acc45/wp32d-nachweis.md)
# und der Vorlauf, mit dem die Gate-Proben den zweiten Faktor ueber die API einrichten (nur die Proben laden ihn).
COPY werkzeug/betreiber-2fa-zuruecksetzen.mjs werkzeug/betreiber-faktor-vorlauf.mjs ./werkzeug/
# O1 (Verlustweg): Nach einer Wiederherstellung prüfen, ob ein ersetzter Rollenfaktor wieder gilt (docs/RESTORE-ANLEITUNG.md §3).
# Liest die Ablage nur; --erledigt schreibt ausschließlich ins Verlustbuch unter CENTRIC_ZUSTAND.
COPY werkzeug/verlustfaelle-pruefen.mjs ./werkzeug/
# W6f: Freischalt-Prüfung und Überwachung der öffentlichen Registrierung (docker exec, liest nur).
COPY werkzeug/registrierung-bereit.mjs ./werkzeug/
# Betreiberweg: neuer Ersteinrichtungscode für ein Konto ohne aktiven Faktor (BETRIEBSHANDBUCH §5.1; offline, Server gestoppt, --ja).
COPY werkzeug/ersteinrichtungscode-neu.mjs ./werkzeug/
# W74 (B8): Probealarm für den Alarmkanal; Vorgabe Trockenlauf (sendet nichts), Senden nur mit --senden (docs/BETRIEB-UEBERWACHUNG.md).
COPY werkzeug/alarm-probe.mjs ./werkzeug/
# W57 P2-3 / W32: Atomare, geheimnisfreie Statusprojektion für CENTRIC_SICHERUNG_STATUS (kein 3. Mount; Host-Job ruft sie via im_bild).
COPY werkzeug/sicherung-status-projektion.mjs ./werkzeug/
# ID 72 (W210 M1): Externer Hashketten-Anker-Export für das Regelregister (standalone VPS ohne Host-Node).
COPY werkzeug/regelregister-anker.mjs ./werkzeug/
# § 20 WR-4: Offline-CLI für die Vier-Augen-Wiederherstellung (inkl. verdeckter Eingabe, keine Netzaufrufe).
COPY werkzeug/betreiber-wr4.mjs werkzeug/verdeckte-eingabe.mjs ./werkzeug/

# Datenverzeichnis gehört dem unprivilegierten Benutzer `node` (uid 1000).
# Im Betrieb wird es durch einen Bind-Mount ersetzt (./data:/data).
#
# Paketwerkzeuge raus (WP-32). Das Basisbild bringt npm, npx, corepack und
# yarn mit; zur Laufzeit braucht der Dienst keins davon (CMD und
# HEALTHCHECK rufen nur `node`). Der erste Trivy-Lauf fand alle 23 Befunde
# des Bildes — 10 davon HIGH — ausschließlich in den Abhängigkeiten des
# mitgelieferten npm. Was nicht im Bild ist, braucht keinen Fix.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
      /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-v* \
 && mkdir -p /data && chown node:node /data && chmod 700 /data

USER node
EXPOSE 3000
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/gesund').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.mjs"]
