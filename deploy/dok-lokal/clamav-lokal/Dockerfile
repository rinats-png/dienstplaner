# syntax=docker/dockerfile:1
# =====================================================================
#  CENTRIC Dienstplanung — Isolierter ClamAV-Sidecar (55-F7B / 58)
#
#  Vertrag passend zu deploy/compose.dok-lokal.yml:
#    - Gepinntes Alpine-Basisbild per SHA-256-Digest (kein :latest)
#    - GPL-2.0-Prozessisolation: nur clamd + clamdscan, kein GPL-Linking
#    - Non-Root-Laufzeit als UID:GID 100:101 (clamav:clamav)
#    - 0 Egress: CLAMAV_NO_FRESHCLAM=true, freshclam-Binary entfernt,
#      kein curl/wget im Laufzeitbild, Betrieb nur in dok-isoliert
#    - read_only: true: /var/lib/clamav nur lesend (:ro), flüchtige
#      Laufzeitdaten ausschließlich unter /tmp und /run/clamav (tmpfs)
#    - Interner TCP-INSTREAM/PING-Dienst auf Port 3310 (0 Host-Ports)
#    - Healthcheck: clamdscan --ping 1:1
# =====================================================================

FROM alpine:3.21@sha256:bc21487101ae47172509130ee1092cc273a831968d64b617776d1f69c81e42ab

# Vorab-Reservierung von clamav (100:101): apk upgrade (busybox-post-upgrade)
# legt sonst klogd auf 100:101 an und verschiebt clamav auf 101:102.
RUN addgroup -g 101 -S clamav \
    && adduser -u 100 -S -G clamav -H -s /sbin/nologin clamav \
    && apk upgrade --no-cache \
    && apk add --no-cache clamav-daemon clamav-scanner \
    && rm -f /usr/bin/freshclam /etc/clamav/freshclam.conf /etc/clamav/freshclam.conf.sample \
    && test "$(id -u clamav):$(id -g clamav)" = "100:101" \
    && mkdir -p /etc/clamav /var/lib/clamav /run/clamav \
    && chown 100:101 /run/clamav \
    && chmod 0755 /etc/clamav /var/lib/clamav \
    && chmod 0750 /run/clamav

RUN cat <<'EOF' > /etc/clamav/clamd.conf
Foreground yes
DatabaseDirectory /var/lib/clamav
TemporaryDirectory /tmp
PidFile /run/clamav/clamd.pid
LocalSocket /run/clamav/clamd.sock
FixStaleSocket yes
TCPSocket 3310
MaxThreads 4
MaxConnectionQueueLength 15
MaxFileSize 10M
MaxScanSize 20M
StreamMaxLength 10M
MaxRecursion 16
MaxFiles 512
MaxScanTime 25000
AlertExceedsMax yes
ReadTimeout 30
CommandReadTimeout 5
LogTime yes
LogClean no
LogVerbose no
LogSyslog no
ScanPE yes
ScanELF yes
ScanOLE2 yes
ScanPDF yes
ScanHTML yes
ScanArchive yes
EOF

RUN cat <<'EOF' > /usr/local/bin/clamd-start.sh
#!/bin/sh
set -eu

if [ "${CLAMAV_NO_FRESHCLAM:-true}" != "true" ] || [ "${CLAMAV_NO_MILTERD:-true}" != "true" ]; then
  echo "FEHLER: freshclam und milterd sind im isolierten Sidecar gesperrt." >&2
  exit 1
fi

for familie in main daily bytecode; do
  db_pfad=""
  db_anzahl=0
  for kandidat in "/var/lib/clamav/${familie}.cvd" "/var/lib/clamav/${familie}.cld"; do
    if [ -L "$kandidat" ]; then
      echo "FEHLER: Symlink fuer ClamAV-Signaturdatenbank unzulaessig: $kandidat" >&2
      exit 1
    fi
    if [ -f "$kandidat" ]; then
      db_pfad="$kandidat"
      db_anzahl=$((db_anzahl + 1))
    fi
  done
  if [ "$db_anzahl" -ne 1 ]; then
    echo "FEHLER: Pflicht-Signaturdatenbank ${familie}.c[vl]d unter /var/lib/clamav:ro muss genau 1x vorliegen (gefunden: ${db_anzahl})." >&2
    exit 1
  fi
  db_bytes="$(wc -c < "$db_pfad" | tr -d '[:space:]')"
  if [ -z "$db_bytes" ] || [ "$db_bytes" -le 512 ]; then
    echo "FEHLER: ClamAV-Signaturdatenbank zu klein (<= 512 Bytes): $db_pfad" >&2
    exit 1
  fi
  db_praefix="$(head -c 11 "$db_pfad")"
  if [ "$db_praefix" != "ClamAV-VDB:" ]; then
    echo "FEHLER: Ungueltiger ClamAV-VDB-Header in Signaturdatenbank: $db_pfad" >&2
    exit 1
  fi
done

LAUFZEIT_KONFIG="/run/clamav/clamd.conf"
cp /etc/clamav/clamd.conf "$LAUFZEIT_KONFIG"

setze_wert() {
  schluessel="$1"
  wert="$2"
  if [ -z "$wert" ]; then
    return 0
  fi
  case "$wert" in
    *[!0-9KMG]*)
      echo "FEHLER: Ungueltiger Konfigurationswert fuer $schluessel." >&2
      exit 1
      ;;
  esac
  grep -v "^${schluessel} " "$LAUFZEIT_KONFIG" > "${LAUFZEIT_KONFIG}.neu"
  printf '%s %s\n' "$schluessel" "$wert" >> "${LAUFZEIT_KONFIG}.neu"
  mv "${LAUFZEIT_KONFIG}.neu" "$LAUFZEIT_KONFIG"
}

setze_bool() {
  schluessel="$1"
  wert="$2"
  if [ -z "$wert" ]; then
    return 0
  fi
  case "$wert" in
    yes|no) ;;
    *)
      echo "FEHLER: Ungueltiger Bool-Wert fuer $schluessel." >&2
      exit 1
      ;;
  esac
  grep -v "^${schluessel} " "$LAUFZEIT_KONFIG" > "${LAUFZEIT_KONFIG}.neu"
  printf '%s %s\n' "$schluessel" "$wert" >> "${LAUFZEIT_KONFIG}.neu"
  mv "${LAUFZEIT_KONFIG}.neu" "$LAUFZEIT_KONFIG"
}

setze_wert "MaxFileSize" "${CLAMD_CONF_MaxFileSize:-}"
setze_wert "MaxScanSize" "${CLAMD_CONF_MaxScanSize:-}"
setze_wert "StreamMaxLength" "${CLAMD_CONF_StreamMaxLength:-}"
setze_wert "MaxRecursion" "${CLAMD_CONF_MaxRecursion:-}"
setze_wert "MaxFiles" "${CLAMD_CONF_MaxFiles:-}"
setze_wert "MaxScanTime" "${CLAMD_CONF_MaxScanTime:-}"
setze_bool "AlertExceedsMax" "${CLAMD_CONF_AlertExceedsMax:-}"
setze_wert "ReadTimeout" "${CLAMD_CONF_ReadTimeout:-}"
setze_wert "CommandReadTimeout" "${CLAMD_CONF_CommandReadTimeout:-}"

chmod 0644 "$LAUFZEIT_KONFIG"
exec /usr/sbin/clamd --foreground=true --config-file="$LAUFZEIT_KONFIG"
EOF

RUN chmod 0644 /etc/clamav/clamd.conf \
    && chmod 0755 /usr/local/bin/clamd-start.sh

ENV CLAMAV_NO_FRESHCLAM="true" \
    CLAMAV_NO_MILTERD="true" \
    CLAMD_CONF_MaxFileSize="10M" \
    CLAMD_CONF_MaxScanSize="20M" \
    CLAMD_CONF_StreamMaxLength="10M" \
    CLAMD_CONF_MaxRecursion="16" \
    CLAMD_CONF_MaxFiles="512" \
    CLAMD_CONF_MaxScanTime="25000" \
    CLAMD_CONF_AlertExceedsMax="yes" \
    CLAMD_CONF_ReadTimeout="30" \
    CLAMD_CONF_CommandReadTimeout="5"

USER 100:101
EXPOSE 3310

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 CMD ["clamdscan", "--ping", "1:1"]

CMD ["/usr/local/bin/clamd-start.sh"]
