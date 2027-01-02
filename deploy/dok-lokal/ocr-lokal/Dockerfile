# syntax=docker/dockerfile:1
# =====================================================================
#  CENTRIC Dienstplanung — Isolierter OCR-Sidecar (55-F7B / 58)
#
#  Vertrag passend zu deploy/compose.dok-lokal.yml und sidecar.mjs:
#    - Gepinntes Node-22-Alpine-Basisbild per SHA-256-Digest
#    - Lizenz- & Prozessisolation: Tesseract (Apache-2.0, Paket deu,
#      TIFF/BMP nativ via Leptonica) + Poppler (GPL-2.0: pdfinfo, pdftoppm)
#      + libheif-tools (heif-convert) + libwebp-tools (dwebp) — kein ImageMagick!
#      Reine Kindprozesse per execFile ohne Shell und ohne GPL-Linking
#    - Non-Root-Laufzeit als UID:GID 1000:1000 (node:node)
#    - read_only: true: Quellcode root-eigen und unveraenderlich,
#      fluechtige Arbeitsdaten nur in /tmp (tmpfs) mit finally-Loeschung
#    - 0 Egress, 0 Host-Ports, 0 Protokollierung von Dokumentinhalten
# =====================================================================

FROM node:22-alpine@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498

RUN apk upgrade --no-cache && apk add --no-cache tesseract-ocr tesseract-ocr-data-deu poppler-utils libheif-tools libwebp-tools && id -u node | grep -qx 1000 && id -g node | grep -qx 1000 && tesseract --list-langs | grep -qx deu && pdftoppm -v >/dev/null 2>&1 && pdfinfo -v >/dev/null 2>&1 && command -v heif-convert >/dev/null 2>&1 && command -v dwebp >/dev/null 2>&1

WORKDIR /app

# PDF_SEITEN_MAX=20 ist bewusst auf 768m RAM / 128m /tmp begrenzt (Upload-Strukturparser akzeptiert bis zu 50 Seiten).
ENV NODE_ENV=production PORT=8080 OMP_THREAD_LIMIT=1 OCR_MAX_GLEICHZEITIG=1 LC_ALL=C.UTF-8 TESSERACT_LANG=deu PDF_SEITEN_MAX=20 OCR_TIMEOUT_MS=30000 OCR_MAX_BYTES=10485760 OCR_MAX_ANTWORT_BYTES=2097152 OCR_MAX_RENDER_BYTES=67108864 OCR_MAX_SEITE_PX=12000 OCR_MAX_PIXEL=64000000 OCR_ERLAUBTE_MIMES=application/pdf,image/png,image/jpeg,image/webp,image/tiff,image/bmp,image/heic,image/heif

COPY --chown=root:root server.mjs ./server.mjs
RUN chmod 0444 /app/server.mjs

USER 1000:1000
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 CMD ["wget", "-T", "3", "-qO-", "http://127.0.0.1:8080/health"]

CMD ["node", "server.mjs"]
