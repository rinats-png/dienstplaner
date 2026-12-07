# shellcheck shell=bash
# =====================================================================
#  Signaturprüfer „ssh“ des Tors (E-DEPLOY-1, erste Scheibe).
#  Schnittstelle für jeden Prüfer (später WebAuthn, E-DEPLOY-3):
#    pruefer_bereit                  → 0 nur, wenn Schlüsselliste und Schlüsselsperre gültig sind
#    signatur_pruefen <manifest> <signatur>
#                                    → 0 nur bei gültiger Signatur genau dieser Bytes durch einen
#                                      erlaubten, nicht gesperrten Schlüssel im Namensraum des Tors
#  Keine Ausgabe, keine Fehlermeldung nach außen (U13). Alles Unbekannte ist ungültig.
#
#  Dateien (gehören root, liegen im Tor):
#    erlaubte-signierer  nur Zeilen
#        centric-betreiber namespaces="centric-tor-freigabe" <SCHLUESSELART> <base64>
#      (Haupt- und Ersatzschlüssel; keine Platzhalter, keine Zertifizierungsstellen, keine Optionen sonst)
#    schluessel-sperre   Sperrliste für Schlüssel (ssh-keygen -r, KRL oder öffentliche Schlüssel); muss
#      existieren, darf leer sein. Fehlt sie, scheitert ssh-keygen selbst (fail-closed).
# =====================================================================

PRUEFER_PRINZIPAL="centric-betreiber"
PRUEFER_NAMENSRAUM="centric-tor-freigabe"

pruefer_bereit() {
  local f="$WURZEL/erlaubte-signierer" z n=0
  vertraut_datei "$f" && vertraut_datei "$WURZEL/schluessel-sperre" || return 1
  while IFS= read -r z || [[ -n "$z" ]]; do
    [[ -z "$z" || "$z" == \#* ]] && continue
    [[ "$z" =~ ^centric-betreiber\ namespaces=\"centric-tor-freigabe\"\ ([a-z0-9@.-]+)\ [A-Za-z0-9+/]{20,}={0,2}$ ]] || return 1
    [[ "${BASH_REMATCH[1]}" == "$SCHLUESSELART" ]] || return 1
    n=$((n + 1))
  done <"$f"
  ((n >= 1 && n <= 4))
}

signatur_pruefen() {
  local m="$1" s="$2"
  [[ "$(head -c 29 -- "$s")" == "-----BEGIN SSH SIGNATURE-----" ]] || return 1
  pruefer_bereit || return 1
  "$SSH_KEYGEN" -Y verify -f "$WURZEL/erlaubte-signierer" -I "$PRUEFER_PRINZIPAL" -n "$PRUEFER_NAMENSRAUM" \
    -r "$WURZEL/schluessel-sperre" -s "$s" <"$m" >/dev/null 2>&1
}
