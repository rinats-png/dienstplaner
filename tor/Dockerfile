# =====================================================================
#  Dockerfile DES TORS (E-DEPLOY-1, U5). Gehört nach der Installation root (/opt/centric-tor).
#  Das Dockerfile im Quellarchiv wird NIE benutzt; das Quellarchiv ist nur Baukontext.
#  Abweichungen vom Release-Dockerfile (bewusst):
#   - npm ci --ignore-scripts: keine Installationsskripte aus Abhängigkeiten oder package.json
#   - Bau über vite direkt, nicht über das Skript "build" aus package.json
#   - feste Dateiliste; keine Geheimnisse, keine Build-Secrets
#  Rest (U5): vite liest vite.config.js aus dem Quellcode; Abhängigkeiten kommen aus der Registry
#  (Änderung an package-lock.json ⇒ Stufe C, also signiert).
#  Basisbild per Digest wie im Release; Änderung nur mit dem Tor selbst (Stufe C).
#  Keine „# syntax=“-Zeile: es gilt das in BuildKit eingebaute Frontend, kein nachgeladenes Frontend-Bild.
#  Vor dem Bau prüft lib/lockfile.py: alle Pakete aus https://registry.npmjs.org/ mit sha512-Integrität.
# =====================================================================
FROM node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a AS bauen
WORKDIR /app
ENV CI=true
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY . .
ARG VITE_ANWENDUNG_URL
ARG VITE_KONTAKT_MAIL
ENV VITE_ANWENDUNG_URL=$VITE_ANWENDUNG_URL \
    VITE_KONTAKT_MAIL=$VITE_KONTAKT_MAIL
# Übersetzen ohne Netz: Quellcode (vite.config.js) kann nichts nachladen oder hinaussenden.
RUN --network=none node node_modules/vite/bin/vite.js build

FROM node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a AS laufzeit
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force

FROM node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a AS bild
ENV NODE_ENV=production \
    PORT=3000 \
    CENTRIC_DATEN=/data \
    CENTRIC_ABLAGE=dateien
RUN apk upgrade --no-cache
WORKDIR /app
COPY --from=laufzeit /app/node_modules ./node_modules
COPY --from=bauen /app/dist ./dist
COPY server ./server
COPY vendor ./vendor
COPY server.mjs package.json ./
# Fachlogik aus src/, die der Server zur Laufzeit lädt (Importhülle wie im Release-Dockerfile; abbild-huelle.test.js).
COPY src/aufbewahrung.js src/csvfeld.js src/fahrzeit.js src/istdaten.js src/migration.js src/paketlogik.js \
     src/ppprl.js src/preisgestaltung.js src/regelregister.js src/regelwerk.js src/schutzkonflikte-hook.js \
     src/standorte.js src/stempelpuffer.js src/stempelvorgang.js src/stufen.js src/tarifwerke.js \
     src/warnstufen.js ./src/
COPY src/lib/berechtigung.js src/lib/dateiname.js src/lib/datum.js src/lib/fachlogik.js src/lib/format.js \
     src/lib/lohn-schalter.js src/lib/rollen.js src/lib/tauschgesuche.js ./src/lib/
COPY werkzeug/ablage-sicherung.mjs werkzeug/ablage-pruefen.mjs werkzeug/journal-pruefen.mjs ./werkzeug/
COPY werkzeug/staging-smoke.mjs werkzeug/staging-geo.mjs werkzeug/staging-aufraeumen.mjs ./werkzeug/
COPY werkzeug/betreiber-2fa-zuruecksetzen.mjs werkzeug/betreiber-faktor-vorlauf.mjs ./werkzeug/
COPY werkzeug/verlustfaelle-pruefen.mjs werkzeug/registrierung-bereit.mjs ./werkzeug/
COPY werkzeug/ersteinrichtungscode-neu.mjs werkzeug/alarm-probe.mjs werkzeug/sicherung-status-projektion.mjs ./werkzeug/
COPY werkzeug/regelregister-anker.mjs ./werkzeug/
COPY werkzeug/betreiber-wr4.mjs werkzeug/verdeckte-eingabe.mjs ./werkzeug/
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
      /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-v* \
 && mkdir -p /data && chown node:node /data && chmod 700 /data
USER node
EXPOSE 3000
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/gesund').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.mjs"]
