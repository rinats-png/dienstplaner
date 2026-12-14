# =====================================================================
#  stellvertreter.py <repo-wurzel> <zertifikat> <schlüssel> [port] — NUR für tor/ci/erprobung.sh (Wegwerf-Runner).
#  HTTPS auf 127.0.0.1 mit einer Wegwerf-CA, unterschieden nach dem Host-Kopf:
#    github.com                       statische Dateien eines nackten Git-Repositorys („dumb HTTP“, nur lesen)
#    app.centric-dienstplanung.de     Weiterleitung an den Container centric-dp-web (Netz proxy, Port 3000)
#  Alles andere: 404. Keine Verbindung nach außen. Jede Anfrage steht mit Host und Pfad auf stderr.
# =====================================================================
import http.client
import http.server
import os
import ssl
import subprocess
import sys
import urllib.parse

WURZEL = os.path.realpath(sys.argv[1])
ZERT, SCHLUESSEL = sys.argv[2], sys.argv[3]
PORT = int(sys.argv[4]) if len(sys.argv) > 4 else 443
GITHUB, APP = "github.com", "app.centric-dienstplanung.de"


class Stellvertreter(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"

    def antwort(self, code, inhalt=b"", art="text/plain"):
        self.send_response(code)
        self.send_header("Content-Type", art)
        self.send_header("Content-Length", str(len(inhalt)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(inhalt)

    def do_GET(self):
        host = (self.headers.get("Host") or "").split(":")[0].lower()
        if host == GITHUB:
            return self.git(urllib.parse.urlsplit(self.path).path)
        if host == APP:
            return self.app()
        return self.antwort(404)

    do_HEAD = do_GET

    def git(self, pfad):
        teile = [t for t in pfad.split("/") if t]
        if not teile or any(t in (".", "..") for t in teile):
            return self.antwort(404)
        p = os.path.realpath(os.path.join(WURZEL, *teile))
        if not p.startswith(WURZEL + os.sep) or not os.path.isfile(p):
            return self.antwort(404)
        with open(p, "rb") as f:
            # Kein Inhaltstyp des „smart“-Protokolls: git fällt auf „dumb HTTP“ zurück.
            return self.antwort(200, f.read(), "application/octet-stream")

    def app(self):
        try:
            ip = subprocess.check_output(
                ["docker", "inspect", "-f", "{{.NetworkSettings.Networks.proxy.IPAddress}}", "centric-dp-web"],
                text=True, timeout=10).strip()
            c = http.client.HTTPConnection(ip, 3000, timeout=15)
            c.request(self.command, self.path, headers={"Host": APP})
            r = c.getresponse()
            inhalt, code, art = r.read(), r.status, r.getheader("Content-Type", "text/plain")
        except Exception:  # noqa: BLE001 — jeder Fehler ist für den Aufrufer „nicht erreichbar“
            inhalt, code, art = b"", 502, "text/plain"
        return self.antwort(code, inhalt, art)

    def log_message(self, fmt, *args):
        host = self.headers.get("Host", "-") if getattr(self, "headers", None) else "-"
        sys.stderr.write("%s %s\n" % (host, fmt % args))


kontext = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
kontext.load_cert_chain(ZERT, SCHLUESSEL)
dienst = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Stellvertreter)
dienst.socket = kontext.wrap_socket(dienst.socket, server_side=True)
dienst.serve_forever()
