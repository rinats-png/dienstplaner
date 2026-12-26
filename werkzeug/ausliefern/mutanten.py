#!/usr/bin/env python3
"""Mutanten der Auslieferungsvorlage: je Mutante genau eine Ersetzung in einer Kopie der Vorlage, der Attrappentest muss rot werden.
Aufruf: python3 mutanten.py [Nummer ...]   (ohne Nummer: alle; AUSL_MUT_FILTER=<Teilname> beschränkt den Attrappentest auf passende Fälle). Ändert nie die Vorlage selbst (arbeitet auf einer Kopie des Verzeichnisses).
Nicht Teil der CI: lokaler Nachweis, dass jede Schutzstelle von einem Test getragen wird."""
import os, shutil, subprocess, sys, tempfile

HIER = os.path.dirname(os.path.abspath(__file__))

# (Name, Datei, alt, neu) — "alt" muss genau einmal vorkommen
M = [
 ("Gate in vor_neustart entfernt", "ausliefern.sh.vorlage", '  schutz_gate neustart "$D_VOR" || { meld "Wiederanlauf von VOR verweigert', '  true || { meld "Wiederanlauf von VOR verweigert'),
 ("vor_neustart mit Namenssperre (ausliefern statt neustart)", "ausliefern.sh.vorlage", '  schutz_gate neustart "$D_VOR" || { meld "Wiederanlauf von VOR verweigert', '  schutz_gate ausliefern "$D_VOR" || { meld "Wiederanlauf von VOR verweigert'),
 ("Gate in lauf_zurueck entfernt", "ausliefern.sh.vorlage", '  schutz_gate neustart "$D_VOR" || stopp "Rücksprungschutz: der Wiederanlauf von $TAG_VOR', '  true || stopp "Rücksprungschutz: der Wiederanlauf von $TAG_VOR'),
 ("Marke wird in lauf_zurueck nicht beachtet", "ausliefern.sh.vorlage", '  marke_erlaubt_neustart || stopp "Kein Rückweg:', '  true || stopp "Kein Rückweg:'),
 ("Marke fehlt vor dem ersten up", "ausliefern.sh.vorlage", '''  printf '%s %s vorlage\\n' "$(zeit)" "$D_NEU" >>"$NEU_MARKE" || stopp "Marke neu-gestartet nicht schreibbar: das neue Abbild wird nicht gestartet"''', '  true'),
 ("Marke nicht schreibbar wird ignoriert", "ausliefern.sh.vorlage", '>>"$NEU_MARKE" || stopp "Marke neu-gestartet nicht schreibbar', '>>"$NEU_MARKE" || true # stopp "Marke neu-gestartet nicht schreibbar'),
 ("Umbenennen des Rückwegsatzes scheitert, NEU startet trotzdem", "ausliefern.sh.vorlage", '  mv "$R" "$R.verbraucht" || stopp "Rückwegsatz nicht als verbraucht umbenennbar', '  mv "$R" "$R.verbraucht" || true # stopp "Rückwegsatz nicht als verbraucht umbenennbar'),
 ("Sperre je Instanz statt gemeinsam im Anwendungsverzeichnis", "ausliefern.sh.vorlage", 'readonly SPERRE="$APP/.deploy.lock"', 'readonly SPERRE="$REL/.sperre"'),
 ("Marke je Instanz statt gemeinsam im Anwendungsverzeichnis", "ausliefern.sh.vorlage", 'NEU_MARKE="$APP/.neu-gestartet"', 'NEU_MARKE="$REL/neu-gestartet"'),
 ("Marke nennt ein neueres Abbild: Wiederanlauf trotzdem erlaubt", "ausliefern.sh.vorlage", 'marke_erlaubt_neustart() { marke_lesen && [[ -z "$MARKE_ID" || "$MARKE_ID" == "$D_VOR" ]]; }', 'marke_erlaubt_neustart() { marke_lesen || true; }'),
 ("erneutes Ausliefern nach der Marke erlaubt", "ausliefern.sh.vorlage", '  [[ "$MARKE_ID" != "$D_NEU" ]] || stopp "Das neue Abbild wurde schon einmal gestartet', '  true || stopp "Das neue Abbild wurde schon einmal gestartet'),
 ("Rückwegsatz nicht als verbraucht markiert", "ausliefern.sh.vorlage", '  mv "$R" "$R.verbraucht" || stopp "Rückwegsatz nicht als verbraucht umbenennbar: das neue Abbild wird nicht gestartet"\n  R="$R.verbraucht"', '  R="$R"'),
 ("Phase wechsel: Wiederanlauf von VOR statt R0", "ausliefern.sh.vorlage", '        if r0_nach_wechsel; then ERGEBNIS="HANDLUNG_NOETIG"; GRUND+=" — R0: Dienst aus', '        if { override_setzen "$ZEILE_NEU" "$ZEILE_VOR" && dc 300 up -d --pull never "$DIENST"; }; then ERGEBNIS="HANDLUNG_NOETIG"; GRUND+=" — R0: Dienst aus'),
 ("R0 stellt die Bildzeile auf VOR zurück", "ausliefern.sh.vorlage", '  protokoll "R0 nach Start des neuen Abbilds (kein Abbild-Rückweg)"', '  protokoll "R0 nach Start des neuen Abbilds (kein Abbild-Rückweg)"; override_setzen "$ZEILE_NEU" "$ZEILE_VOR"'),
 ("R0 stellt CENTRIC_PROD_IMAGE auf VOR", "ausliefern.sh.vorlage", '  sich_env_setzen "$REF_NEU" || meld "Hinweis: CENTRIC_PROD_IMAGE nicht auf NEU umstellbar', '  sich_env_setzen "$REF_VOR" || meld "Hinweis: CENTRIC_PROD_IMAGE nicht auf NEU umstellbar'),
 ("R0 hält nichts an", "ausliefern.sh.vorlage", '  [[ -f "$ABSCHALTEN" ]] && { CENTRIC_VERZ="$APP" timeout 180 /bin/bash "$ABSCHALTEN" >/dev/null 2>&1 || rc=$?; } || rc=1\n  if ((rc != 0)); then dc 180 stop "$DIENST" >/dev/null 2>&1 || true; fi', '  true'),
 ("Gate-Ausgang wird ignoriert", "ausliefern.sh.vorlage", '  if ((rc != 0)); then GATE_AUS="Ausgang $rc:', '  rc=0; if ((rc != 0)); then GATE_AUS="Ausgang $rc:'),
 ("Gate: nur Ausgang 3 verweigert", "ausliefern.sh.vorlage", '  if ((rc != 0)); then GATE_AUS="Ausgang $rc: $(tail -n 1 <<<"$GATE_AUS" | cut -c1-200)"; fi\n  return "$rc"', '  if ((rc != 0)); then GATE_AUS="Ausgang $rc: $(tail -n 1 <<<"$GATE_AUS" | cut -c1-200)"; fi\n  ((rc == 3)) || rc=0\n  return "$rc"'),
 ("fehlendes ruecksprung.sh gilt als bestanden", "ausliefern.sh.vorlage", '  [[ -f "$RUECKSPRUNG" && -f "$FREIGABEN" ]] || { GATE_AUS="ruecksprung.sh oder Freigabeliste im Build fehlt"; return 4; }', '  [[ -f "$RUECKSPRUNG" && -f "$FREIGABEN" ]] || { GATE_AUS="fehlt"; return 0; }'),
 ("Registry-Referenz statt lokaler Bild-ID", "ausliefern.sh.vorlage", 'CENTRIC_BILD_REPO=centric-dp timeout 300', 'CENTRIC_BILD_REPO=ghcr.io/rinats-png/dienstplaner timeout 300'),
 ("Freigabeliste des Builds nicht übergeben", "ausliefern.sh.vorlage", 'CENTRIC_FREIGABEN="$FREIGABEN" ', ''),
 ("Prüfung vor der Auslieferung (Ziel NEU) entfällt", "ausliefern.sh.vorlage", '  schutz_gate ausliefern "$D_NEU" || stopp "Rücksprungschutz: das neue Abbild besteht', '  true || stopp "Rücksprungschutz: das neue Abbild besteht'),
 ("Prüfung Neustart VOR vor dem Anhalten entfällt", "ausliefern.sh.vorlage", '  schutz_gate neustart "$D_VOR" || stopp "Rücksprungschutz: der Wiederanlauf des bisherigen Stands bestünde', '  true || stopp "Rücksprungschutz: der Wiederanlauf des bisherigen Stands bestünde'),
 ("Probelauf am Bild NEU in der Vorprüfung entfällt", "ausliefern.sh.vorlage", "'schutz_gate schutz \"$D_NEU\"'", "'true'"),
 ("Bildzeile wird vor der Prüfung auf VOR gesetzt (Prüfung nach der Änderung)", "ausliefern.sh.vorlage", '  marke_erlaubt_neustart || { meld "Marke neu-gestartet nennt ein neueres Abbild oder ist nicht lesbar: kein Wiederanlauf des bisherigen Stands"; return 1; }', '  marke_erlaubt_neustart || { meld "Marke neu-gestartet nennt ein neueres Abbild oder ist nicht lesbar: kein Wiederanlauf des bisherigen Stands"; return 1; }\n  override_setzen "$ZEILE_NEU" "$ZEILE_VOR"'),
 ("Hinweis nach hartem Abbruch nennt zurueck ohne Prüfung", "ausliefern.sh.vorlage", '      elif schutz_gate neustart "$D_VOR"; then', '      elif true; then'),
 ("Hinweis nach hartem Abbruch mit Marke nennt zurueck", "ausliefern.sh.vorlage", '      if ! marke_erlaubt_neustart; then\n        echo "Dienst prüfen', '      if false; then\n        echo "Dienst prüfen'),
 ("Phase wechsel beginnt erst nach dem ersten up", "ausliefern.sh.vorlage", '  phase wechsel\n  T_WECHSEL', '  T_WECHSEL'),
 ("Generator nimmt ein neues Abbild aus der Sperrtabelle", "erzeugen.sh", '((gesperrt == 0)) || { fehler', '((gesperrt == 0 || 1)) || { fehler'),
 ("Generator prüft die Commit-Zeile der Sperrtabelle nicht", "erzeugen.sh", '[[ "$nd" == "${BASH_REMATCH[1]}" || "$nr" == "${BASH_REMATCH[2]}" ]] && gesperrt=1', '[[ "$nd" == "${BASH_REMATCH[1]}" ]] && gesperrt=1'),
 ("Generator erlaubt NEU gleich VOR", "erzeugen.sh", '[[ "$nd" != "$vd" && "$nr" != "$vr" ]] ||', 'true ||'),
 ("Generator überschreibt vorhandene Skripte", "erzeugen.sh", '[[ ! -e "$ziel" ]] ||', 'true ||'),
 ("Zugangssperre: Logprüfung ignoriert", "ausliefern.sh.vorlage", '[[ "$n" == 0 ]] || { ok=1; SPERRBEFUND="Log"; }', 'true'),
 ("Zugangssperre: Abfrage von /gesund?detail=1 ignoriert", "ausliefern.sh.vorlage", '[[ "$x" == "ZUGANG OFFEN" ]] || {', 'true || {'),
 ("Zugangssperre: unklare Antwort gilt als offen", "ausliefern.sh.vorlage", '[[ "$x" == "ZUGANG OFFEN" ]] || {', '[[ "$x" != "ZUGANG GESCHLOSSEN"* ]] || {'),
 ("Zugangssperre: der Erstinbetriebnahme-Hinweis zählt als geschlossene Sperre", "ausliefern.sh.vorlage", "'ALARM Widerrufstand: Rücksprung erkannt|ALARM Widerrufstand: Sperre nach Rücksprung|FEHLER Widerrufstand", "'ALARM Widerrufstand|FEHLER Widerrufstand"),
 ("Zugangssperre: docker logs scheitert -> kein Treffer (fail-open, M-A)", "ausliefern.sh.vorlage", 'if ((rc != 0)); then echo 1; return 0; fi', 'if ((rc != 0)); then echo 0; return 0; fi'),
 ("Zugangssperre: docker logs ohne stderr (2>/dev/null statt 2>&1, M-D)", "ausliefern.sh.vorlage", 'docker logs --since "$2" "$DIENST" 2>&1)', 'docker logs --since "$2" "$DIENST" 2>/dev/null)'),
 ("Zugangssperre: Endkontrolle vor ERFOLG entfällt", "ausliefern.sh.vorlage", '  sperr_endkontrolle || {', '  true || {'),
 ("Zugangssperre: Wartezeit der Endkontrolle entfällt", "ausliefern.sh.vorlage", 'if ((rest > 0)); then meld', 'if ((0)); then meld'),
 ("Zugangssperre: Endkontrolle schlägt an, aber ohne R0 (Phase bleibt nachher)", "ausliefern.sh.vorlage", 'phase wechsel; stopp "Endkontrolle', 'stopp "Endkontrolle'),
 ("Zugangssperre: keine Wiederholung der Detailabfrage bei technischem Fehler", "ausliefern.sh.vorlage", '  x=""\n  for ((i = 0; i < 3; i++)); do', '  x=""\n  for ((i = 0; i < 1; i++)); do'),
 ("Zugangssperre: keine Wiederholung von docker logs bei technischem Fehler", "ausliefern.sh.vorlage", '  for ((i = 0; i < 3; i++)); do\n    if t=$(', '  for ((i = 0; i < 1; i++)); do\n    if t=$('),
 ("Zugangssperre: gemeldete Sperre wird wiederholt (statt sofort gewertet)", "ausliefern.sh.vorlage", '"ZUGANG OFFEN" | "ZUGANG GESCHLOSSEN"*) break ;; esac', '"ZUGANG OFFEN") break ;; esac'),
 ('Opus O4: Endkontrolle liest das Log ab jetzt statt ab dem Wechsel', 'ausliefern.sh.vorlage', '  sperrkontrolle "$T_WECHSEL" Endkontrolle', '  sperrkontrolle "$(date -u +%s)" Endkontrolle'),
 ('erste Messung der Zugangssperre liest das Log ab jetzt statt ab dem Wechsel', 'ausliefern.sh.vorlage', 'sperrkontrolle "$3" Kontrolle || ok=1', 'sperrkontrolle "$(date -u +%s)" Kontrolle || ok=1'),
 ('KRITISCH-Zählung liest das Log ab jetzt statt ab dem Wechsel', 'ausliefern.sh.vorlage', 'logzaehlen \'KRITISCH|WARNUNG: Anfrage mit X-Forwarded-For\' "$3"', 'logzaehlen \'KRITISCH|WARNUNG: Anfrage mit X-Forwarded-For\' "$(date -u +%s)"'),
 ('Opus O14: Endkontrolle vor Sicherung und Probe statt unmittelbar vor ERFOLG', 'ausliefern.sh.vorlage', [('  sperr_endkontrolle || { phase wechsel; stopp "Endkontrolle vor ERFOLG nicht bestanden — ZUGANGSSPERRE NICHT OFFEN ($SPERRBEFUND): Ursache beheben, kein Abbild-Rückweg"; }\n', ''), ('  sicherung_pruefen "$D_NEU" || stopp "Sicherung nachher nicht ok"\n', '  sperr_endkontrolle || { phase wechsel; stopp "Endkontrolle vor ERFOLG nicht bestanden — ZUGANGSSPERRE NICHT OFFEN ($SPERRBEFUND): Ursache beheben, kein Abbild-Rückweg"; }\n  sicherung_pruefen "$D_NEU" || stopp "Sicherung nachher nicht ok"\n')], None),
 ('Endkontrolle zwischen Sicherung und Probe statt unmittelbar vor ERFOLG', 'ausliefern.sh.vorlage', [('  sperr_endkontrolle || { phase wechsel; stopp "Endkontrolle vor ERFOLG nicht bestanden — ZUGANGSSPERRE NICHT OFFEN ($SPERRBEFUND): Ursache beheben, kein Abbild-Rückweg"; }\n', ''), ('  probe_pruefen "$D_NEU" "$SNAP" || stopp "Wiederherstellungsprobe nachher nicht ok"\n', '  sperr_endkontrolle || { phase wechsel; stopp "Endkontrolle vor ERFOLG nicht bestanden — ZUGANGSSPERRE NICHT OFFEN ($SPERRBEFUND): Ursache beheben, kein Abbild-Rückweg"; }\n  probe_pruefen "$D_NEU" "$SNAP" || stopp "Wiederherstellungsprobe nachher nicht ok"\n')], None),
 ('Opus O3: ZUGANG UNKLAR wird nicht wiederholt', 'ausliefern.sh.vorlage', '"ZUGANG OFFEN" | "ZUGANG GESCHLOSSEN"*) break ;; esac', '"ZUGANG OFFEN" | "ZUGANG"*) break ;; esac'),
 ('Opus O11: Pause zwischen den Versuchen der Detailabfrage entfällt', 'ausliefern.sh.vorlage', '*) break ;; esac\n    sleep "$SCHLAF"\n', '*) break ;; esac\n'),
 ('Opus O11: Pause zwischen den Versuchen von docker logs entfällt', 'ausliefern.sh.vorlage', '; then rc=0; break; fi\n    sleep "$SCHLAF"\n', '; then rc=0; break; fi\n'),
 ('Opus O12: Zeitgrenze von docker exec (Detailabfrage) 60 -> 1 s', 'ausliefern.sh.vorlage', 'x=$(timeout 60 docker exec -i "$DIENST" node -e', 'x=$(timeout 1 docker exec -i "$DIENST" node -e'),
 ('Opus O12: Zeitgrenze von docker logs 60 -> 1 s', 'ausliefern.sh.vorlage', 'if t=$(timeout 60 docker logs', 'if t=$(timeout 1 docker logs'),
 ('Opus O1: docker logs mit zwei statt drei Versuchen', 'ausliefern.sh.vorlage', '  local i t rc=1\n  for ((i = 0; i < 3; i++)); do', '  local i t rc=1\n  for ((i = 0; i < 2; i++)); do'),
 ('Opus O9: Detailabfrage mit zwei statt drei Versuchen', 'ausliefern.sh.vorlage', '  x=""\n  for ((i = 0; i < 3; i++)); do', '  x=""\n  for ((i = 0; i < 2; i++)); do'),
 ('Opus O5: Mindestabstand der Endkontrolle 15 -> 1 s', 'ausliefern.sh.vorlage', 'SPERR_ABSTAND=15   #', 'SPERR_ABSTAND=1   #'),
 ('Opus O2: ein gescheiterter docker-logs-Versuch gilt als gelungen (fail-open)', 'ausliefern.sh.vorlage', '    if t=$(timeout 60 docker logs --since "$2" "$DIENST" 2>&1); then rc=0; break; fi', '    t=$(timeout 60 docker logs --since "$2" "$DIENST" 2>&1 || echo "Fehler"); rc=0; break'),
 ('Opus O10: Ausgang von docker logs ignoriert', 'ausliefern.sh.vorlage', 'if t=$(timeout 60 docker logs --since "$2" "$DIENST" 2>&1); then', 'if t=$(timeout 60 docker logs --since "$2" "$DIENST" 2>&1 || true); then'),
 ('Opus O6: T_SPERR wird nie gesetzt (Abstand ohne Bezug)', 'ausliefern.sh.vorlage', '  T_SPERR=$(date -u +%s)\n  return $ok', '  return $ok'),
 ('Opus O7: Ergebnis der Endkontrolle ignoriert', 'ausliefern.sh.vorlage', '  sperr_endkontrolle || { phase wechsel; stopp "Endkontrolle', '  sperr_endkontrolle; true || { phase wechsel; stopp "Endkontrolle'),
 ('Opus O8: sperrkontrolle gibt immer 0 zurück', 'ausliefern.sh.vorlage', '  T_SPERR=$(date -u +%s)\n  return $ok', '  T_SPERR=$(date -u +%s)\n  return 0'),
 ('Opus O13: Fehlerklasse vertauscht (UNKLAR beendet die Schleife, GESCHLOSSEN wird wiederholt)', 'ausliefern.sh.vorlage', '"ZUGANG OFFEN" | "ZUGANG GESCHLOSSEN"*) break ;; esac', '"ZUGANG OFFEN" | "ZUGANG UNKLAR"*) break ;; esac'),
 ('Opus O15: grep -cF statt grep -cE für das Logmuster', 'ausliefern.sh.vorlage', 'grep -cE "$1" <<<"$t"', 'grep -cF "$1" <<<"$t"'),
 ('Opus O18: stopp nach den Kontrollen ohne die Meldung ZUGANGSSPERRE NICHT OFFEN', 'ausliefern.sh.vorlage', '${SPERRBEFUND:+ — ZUGANGSSPERRE NICHT OFFEN ($SPERRBEFUND): Ursache beheben, kein Abbild-Rückweg}"', '"'),
 ("BE-E9b: eine Warnzeile ohne geschlossene Sperre löst R0 aus (Warnungen zählen als Sperre)", "ausliefern.sh.vorlage", 'n="${zs[0]:-1}"; w="${zs[1]:-0}"', 'n=$((${zs[0]:-1} + ${zs[1]:-0})); w="${zs[1]:-0}"'),
 ("BE-E9b: Warnzeilen werden nicht vermerkt", "ausliefern.sh.vorlage", '[[ "$w" == 0 ]] || { meld "$2 Warnzeilen im Log', 'true || { meld "$2 Warnzeilen im Log'),
 ("BE-E9b: Zeilen des Sperrmusters werden zusätzlich als Warnung gezählt", "ausliefern.sh.vorlage", '{ grep -E "$3" <<<"$t" || true; } | grep -cvE "$1" || true', '{ grep -E "$3" <<<"$t" || true; } | grep -cE ".*" || true'),
 ("BE-E9b: Zeile Bis zur Klärung gilt kein Zugangscode (Buch) fehlt im Sperrmuster", "ausliefern.sh.vorlage", '|WARNUNG Widerrufbuch: .*Bis zur Klärung gilt kein', ''),
 ("BE-E9b: Zeile Bis zur Klärung gilt kein Konto-Zugang fehlt im Sperrmuster", "ausliefern.sh.vorlage", '|WARNUNG Konto-Widerrufbuch: .*Bis zur Klärung gilt kein', ''),
 ("Nachweis: jeder andere Schalter (Plan-Nachtrag) gilt als freigegeben", "ausliefern.sh.vorlage", '    CENTRIC_LOESCHWEG_KONTROLLIERT) [[ $KOMPAT_WEG -eq 1 ]] ;;\n    *) return 1 ;;', '    CENTRIC_LOESCHWEG_KONTROLLIERT) [[ $KOMPAT_WEG -eq 1 ]] ;;\n    *) return 0 ;;'),
 # nachweis_ok und die Nullsetzung der Freigaben sind doppelt gesichert: erst beide zusammen entfernt ist ein gescheiterter Nachweis wirksam
 ("Nachweis: ein gescheiterter Nachweis wird ignoriert (Schalter bleibt zulässig)", "ausliefern.sh.vorlage", [('if [[ $nachweis_ok -eq 1 ]] && nachweis_fuer "$s"; then', 'if nachweis_fuer "$s"; then'), ('  KOMPAT_BUCH=0; KOMPAT_WEG=0; KOMPAT_INFO=""; KOMPAT_GRUND=""\n  bilder_ok', '  KOMPAT_BUCH=1; KOMPAT_WEG=1; KOMPAT_INFO=""; KOMPAT_GRUND=""\n  bilder_ok')], None),
 ("Nachweis: die Leseprobe VOR (Rückweg: VOR liest das Buch von NEU) entfällt", "ausliefern.sh.vorlage", '[[ "$(json_text_feld "$lv" ok)" == ja && "$(json_text_feld "$lv" modus)" == lesen ]] ||', 'true ||'),
 ("Nachweis: die Leseprobe NEU (NEU liest das Buch von VOR) entfällt", "ausliefern.sh.vorlage", '[[ "$(json_text_feld "$ln" ok)" == ja && "$(json_text_feld "$ln" modus)" == lesen ]] ||', 'true ||'),
 ("Nachweis: das echte Buch wird für VOR nicht geprüft", "ausliefern.sh.vorlage", '[[ "$(json_text_feld "$ev" ok)" == ja && "$(json_text_feld "$ev" modus)" == echt ]] ||', 'true ||'),
 ("Nachweis: das echte Buch wird für NEU nicht geprüft", "ausliefern.sh.vorlage", '[[ "$(json_text_feld "$en" ok)" == ja && "$(json_text_feld "$en" modus)" == echt ]] ||', 'true ||'),
 ("Nachweis: das Probebuch von VOR muss nicht gültig sein", "ausliefern.sh.vorlage", '[[ "$(json_text_feld "$kv" ok)" == ja && "$(json_text_feld "$kv" modus)" == schreiben && -n "$bv" ]] ||', 'true ||'),
 ("Nachweis: das Probebuch von NEU muss nicht gültig sein", "ausliefern.sh.vorlage", '[[ "$(json_text_feld "$kn" ok)" == ja && "$(json_text_feld "$kn" modus)" == schreiben && -n "$bn" ]] ||', 'true ||'),
 ("Nachweis: keine Auswertung, ob ein Abbild einen Schalter kennt", "ausliefern.sh.vorlage", '  [[ $KOMPAT_BUCH -eq 1 || $KOMPAT_WEG -eq 1 ]] || {', '  true || {'),
 ("Nachweis: die Probe läuft mit Netz (--network none entfällt)", "ausliefern.sh.vorlage", '--pull never --network none --read-only --cap-drop ALL --security-opt no-new-privileges:true --memory 512m --user 1000:1000 -e "FAEHIG_MODUS=$m")', '--pull never --read-only --cap-drop ALL --security-opt no-new-privileges:true --memory 512m --user 1000:1000 -e "FAEHIG_MODUS=$m")'),
 ("Nachweis: das echte Buch wird schreibbar gemountet", "ausliefern.sh.vorlage", '-v "$APP/zustand:/zustand:ro"', '-v "$APP/zustand:/zustand:rw"'),
 ("Nachweis: gesetzte Schalter werden nicht mehr gezählt (Bedingung ohne Wirkung)", "ausliefern.sh.vorlage", '  [[ $gesetzt -eq 0 && $unklar -eq 0 ]]\n}', '  [[ $unklar -eq 0 ]]\n}'),
 ("Vorprüfung: Härtung NEU und VOR im Bericht gelten immer als bestanden", "ausliefern.sh.vorlage", '  if ((rc == 0)); then meld "  ok      $1"; return 0; fi', '  if true; then meld "  ok      $1"; return 0; fi'),
 ("Vorprüfung: Schalter-Fehler wird nicht in die Mängelliste aufgenommen (und nicht gezählt)", "ausliefern.sh.vorlage", '  schalter_pruefen || vp_fehler "Schalter: ${SCHALTER_MUSS_AUS[*]:-nicht prüfbar}${SCHALTER_MUSS_AUS[*]:+ gesetzt (müssen aus sein)}"', '  schalter_pruefen || true'),
 ("Vorprüfung: die Liste der Mängel fehlt im Bericht", "ausliefern.sh.vorlage", '    meld "Nicht erfüllte Voraussetzungen ($VP_FEHLER):"', '    :'),
]

def main():
    sel = [int(a) for a in sys.argv[1:]] or list(range(1, len(M) + 1))
    gesamt = 0; ueberlebt = []
    for n in sel:
        name, datei, alt, neu = M[n - 1]
        t = tempfile.mkdtemp(prefix="ausl-mut.")
        try:
            # Das Werkzeugverzeichnis liegt unter <Wurzel>/werkzeug/ausliefern: eine Kopie mit deploy/ daneben
            w = os.path.join(t, "w"); shutil.copytree(os.path.join(HIER, "..", "..", "deploy"), os.path.join(w, "deploy"))
            shutil.copytree(HIER, os.path.join(w, "werkzeug", "ausliefern"))
            p = os.path.join(w, "werkzeug", "ausliefern", datei)
            s = open(p, encoding="utf-8").read()
            paare = alt if isinstance(alt, list) else [(alt, neu)]
            falsch = [(a, s.count(a)) for a, _ in paare if s.count(a) != 1]
            if falsch:
                print(f"{n:2d} FEHLER (Ersetzung nicht eindeutig, {falsch[0][1]}x): {name}"); ueberlebt.append(n); continue
            for a, b in paare: s = s.replace(a, b)
            open(p, "w", encoding="utf-8").write(s)
            r = subprocess.run(["bash", os.path.join(w, "werkzeug", "ausliefern", "ausliefern-test.sh")] + ([os.environ["AUSL_MUT_FILTER"]] if os.environ.get("AUSL_MUT_FILTER") else []), capture_output=True, text=True, timeout=900)
            rot = r.returncode != 0
            fails = sum(1 for z in r.stdout.splitlines() if "FAIL" in z)
            print(f"{n:2d} {'ROT (%d)' % fails if rot else 'UEBERLEBT'}: {name}", flush=True)
            if not rot: ueberlebt.append(n)
        finally:
            shutil.rmtree(t, ignore_errors=True)
    print("FERTIG, überlebt:", ueberlebt or "keine")
    return 1 if ueberlebt else 0

if __name__ == "__main__":
    sys.exit(main())
