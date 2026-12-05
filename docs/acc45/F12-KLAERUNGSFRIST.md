# F12 Variante C – Klärungsfrist für Korrekturanträge in eigener Sache (W193)

Stand 05.12.2026, Zweig `w193/f12-klaerung`. Grundlage: Betreiberentscheidung 2026-12-05 11:00 F12 („Variante C als
Grundweg … bauen, dunkel“) mit der verbindlichen Fassung, Konzept `docs/acc45/KONZEPT-F12-AUSNAHMEWEG.md`, Ist-Stand W78 F4.

**Dunkel:** Schalter `CENTRIC_KORREKTUR_KLAERUNGSFRIST`, Vorgabe aus, nur genau `true` schaltet ein. Registriert in
`server/lib/schalter.mjs` (`klaerungsfristAn`), `docs/acc45/RELEASE-SCHALTER.json` (schalter-aus), `docs/BETRIEBSHANDBUCH.md`,
`.env.example` (auskommentiert), `deploy/haertung-soll.json`, Inventur-Konsole (neu gebaut) und `w113` `NACH_E8`.
Ohne Schalter verhält sich alles wie W78 F4 (Tests O1–O3: gleicher Hinweistext, Betreiberfreigabe wie bisher, ein Feld
`notweg` ist 400, Monatsabschluss-Hinweis wie bisher).

**Vor einer Aktivierung erfolgt die fachliche und rechtliche Prüfung** (Arbeitszeitnachweis, § 16 Abs. 2 ArbZG, Berichtigungsrecht
nach Art. 16 DSGVO, Lohnabrechnung) und eine Betreiberfreigabe.

## Regeln mit Schalter

| Vorgabe | Umsetzung |
|---|---|
| Keine Selbstgenehmigung, keine Zweitidentität | unverändert aus W78 F4 (`SELBSTKORREKTUR`, `gleicheIdentitaet`, 30-Tage-Regel `ENTSCHEIDENDE_NEU`); gilt auch für die nachträgliche Klärung. Test K2, K6. |
| Keine Genehmigung durch Zeitablauf | Nichts läuft automatisch. Die Frist ist ein abgeleiteter Zustand (`klaerungsfristStand`), der nie entscheidet; der Antrag bleibt `offen`, das Ist bleibt der Originalwert. Test K6, K7. |
| Originalwert, beantragter Wert, offener Status sichtbar | am Antrag am Stempel: `original`, `vorschlag`, `status: "offen"`, `selbstKlaerung`, neu `klaerungBis` (Monat, dessen Abschluss die Frist beendet). Sichtbar für Berechtigte wie bisher (Stempelsicht). Test K4. |
| Hinweis vor dem ersten betroffenen Monatsabschluss | beim Stellen des Antrags (`KLAERUNGSFRIST_HINWEIS_ANTRAG`: Originalwert gilt, beantragter Wert nicht bestätigt, Frist, danach nachträglicher Weg); vor dem Abschließen als Prüffall (409 `ABSCHLUSS_PRUEFFAELLE` mit Klärungsfrist-Text) und danach als Hinweis. Test K1, K5. |
| Hinweis bei der Lohnfreigabe | Server: Antwort von `lohnexport` und `lohnexport-freigeben` trägt `hinweise` mit der Zahl ungeklärter Anträge (davon mit abgelaufener Frist). Oberfläche: Bestätigungsdialog beider Aktionen nennt sie (nur Anträge mit `klaerungBis`, also nur mit Schalter entstanden). |
| Eskalationsfrist | endet mit dem dritten Monatsabschluss ab dem Monat des Antragstags (Antragsmonat, Folgemonat, übernächster Monat). Das ist die strengere Lesart von „spätestens zum 3. Monatsabschluss nach dem Zeitraum“. Gezählt werden Monate, die je abgeschlossen wurden (auch wiedergeöffnete). |
| Danach endet nur der gewöhnliche Weg | Genehmigen und Ablehnen ohne Feld `nachklaerung` → 409 `KLAERUNGSFRIST_ABGELAUFEN`. Mit `nachklaerung` (Begründung 20–300 Zeichen) entscheidet eine berechtigte andere Person wie sonst; im abgeschlossenen Monat erst nach dem Wiederöffnen bzw. über die Korrekturrevision. Die Entscheidung trägt `nachklaerung: { grund }`, die Spur nur „nachträgliche Klärung“. Zurückziehen bleibt. Test K6. |
| Ungeklärte Abweichungen nie als bestätigte Abrechnungswerte | Der beantragte Wert wirkt erst mit einer Entscheidung; bis dahin zählt im Ist und im Lohnexport der Originalwert. Die Hinweise sagen das ausdrücklich. |
| Betreiberweg nur als Notweg | `/api/korrektur-betreiberfreigabe` ohne `notweg: "datenrettung"` → 409 `BETREIBERWEG_GESPERRT`. Mit Notweg: Betreiber, frisch angemeldet, zweiter Faktor mit frischem Code, nur ohne andere entscheidende Person, Begründung 40–300 Zeichen. **Der Notweg genehmigt nicht** (Nacharbeit Opus, Lücke 1): Datenrettung ist von der Genehmigung getrennt. Er vermerkt am Fall (Antrag oder Selbstauskunft) `datenrettung: { wann, durch: Betreiber, grund, kriterium, befunde? }`. Der Fall bleibt `offen` ohne Entscheidung, es entsteht kein Korrekturereignis, Ist und beantragter Wert bleiben unverändert, also keine arbeitsrechtliche Entscheidung. Er ist an ein **objektives Kriterium** gebunden: einen Integritätsbefund am Fall, vom Server gerechnet (`notwegIntegritaet`: beschädigter Vorschlag, beschädigte Zuordnung oder beschädigter Zeitpunkt, fehlendes Original, verlorene Ist-Zeit, widersprüchliche Ist-Zeit einer offenen Selbstauskunft), oder einen **dokumentierten Auftrag des Betriebs** (`datenrettungAuftrag` am Fall; nur die Leitung setzt ihn über `/api/korrektur-datenrettungsauftrag`, mit Begründung 40–300, einmalig, ohne Schalter 404; **nie für den eigenen Fall** und nie aus einer Zweitidentität, sonst 403 `DATENRETTUNG_EIGENER_FALL`). Ohne Kriterium 409 `NOTWEG_OHNE_KRITERIUM`; einmalig, danach 409 `NOTWEG_SCHON_VERMERKT`. Die Spur zeigt „Notweg Datenrettung · Kriterium · keine Genehmigung“ ohne Grund. Die Antwort trägt nur den einen Fall. Die technische Wiederherstellung selbst läuft über die Sicherung bzw. Wiederherstellung (`docs/RESTORE-ANLEITUNG.md`), nicht über diesen Weg. Test K3, K3b, K3c, K3d, S2. |
| Klärungsweg in der Oberfläche | Meldet der Server `KLAERUNGSFRIST_ABGELAUFEN`, bieten die Korrekturanträge und die Selbstauskunft-Freigabeliste der entscheidenden Person die nachträgliche Klärung mit Begründungsfeld an (mindestens 20 Zeichen) und schicken `nachklaerung`. Die Anträge zeigen Klärungsfall, Frist und Datenrettungsvermerk. Beim Stellen erscheint der Hinweis des Servers (`erg.hinweis`). Test `w193-klaerungsweg-oberflaeche.test.js`. |
| Selbstauskunft in eigener Sache (**zur Bestätigung durch den Betreiber**) | Mit Schalter wie C: Eine Selbstauskunft ohne andere entscheidende Person (`klaerungNoetig`, dieselbe Regel wie beim Antrag) wird ein Klärungsfall mit Frist (`selbstKlaerung`, `klaerungBis`) und Hinweis. Im Monatsabschluss ist sie ein Prüffall statt einer Sperre (zählt als `selbstKlaerungen`, nicht als `antraege`). Nach Fristende geht `/api/selbstauskunft-entscheiden` nur noch über den nachträglichen Klärungsweg; der Notweg vermerkt nur. Bis zur Entscheidung ist sie nicht Ist. Ohne Schalter bleibt alles wie bisher (sperrt den Abschluss). Test O4, S1–S3. |
| Kennzeichnung in der Lohnexport-Datei | **Nicht in der Datei**: Die Lohnausgabe (`datevCSV`) hat eine feste Spaltenliste, die Importe erwarten. Prüfsumme und Revision stehen deshalb bewusst nicht darin; eine Kennzeichenspalte oder -zeile änderte Format und Zeilenprüfsumme. Ungeklärte Fälle stehen ohnehin nicht als Werte in der Datei, denn es zählt der Originalwert bzw. bei der Selbstauskunft kein Ist. Die Kennzeichnung trägt mit Schalter die Antwort von `lohnexport` und `lohnexport-freigeben` (`hinweise`) und der Bestätigungsdialog beider Aktionen. |

Code: `server/lib/korrektur-klaerungsfrist.mjs` (rein, ohne Schalter; Frist, Notweg-Kriterium, Vermerk, Auftrag),
`server/lib/korrekturworkflow.mjs` und `server/lib/selbstauskunft.mjs` (`klaerungBis`, `nachklaerung`),
`server/lib/monatsabschluss.mjs` (Selbstauskunft-Klärungsfall als Prüffall), `server/funktionen/daten.mjs` (Antrag,
Selbstauskunft, Entscheiden, Datenrettungsauftrag, Betreiberfreigabe/Notweg, Monatsabschluss, Lohnexport), `src/speicher.js`,
`src/app/aktionen/plan.js`, `src/ansichten/korrekturantraege.jsx`, `src/ansichten/selbstauskunft.jsx` (Oberfläche).
Tests: `pruefungen/w193-klaerungsfrist.test.js`, `pruefungen/w193-klaerungsweg-oberflaeche.test.js` (beide in `pruefung:querschnitt`).

## Offene Punkte vor einer Aktivierung
1. **Fachliche und rechtliche Prüfung** der Frist (drei Abschlüsse) und der Darstellung „Originalwert gilt, beantragter Wert nicht bestätigt“ im Lohnexport.
2. **Selbstauskunft in eigener Sache, zur Bestätigung durch den Betreiber:** Umgesetzt wie C, also Prüffall plus Frist plus späterer Klärungsweg statt Sackgasse (siehe Tabelle). Vor der Aktivierung soll der Betreiber diese Gleichbehandlung bestätigen. Nur mit Schalter entstandene Selbstauskünfte tragen `selbstKlaerung`. Wird der Schalter später abgeschaltet, bleiben sie Prüffälle wie die Anträge aus W78 F4.
3. **Bestehende offene Klärungen** (ohne `klaerungBis`) bekommen die Frist abgeleitet aus dem Tag; der Hinweis im Bestätigungsdialog der Oberfläche zählt nur Anträge mit `klaerungBis`. Der Server-Hinweis zählt alle.
4. Variante A nur bei konkretem Bedarf und belastbarem Nachweis unabhängiger Identitäten; Variante B nicht.
5. **Ein-Personen-Betrieb, zur Betreiberentscheidung:** Dort gibt es keine andere Leitung, die den Auftrag zur Datenrettung setzen dürfte, denn den eigenen Fall darf niemand beauftragen. Der Notweg bleibt dann nur bei einem Integritätsbefund möglich. Ob es dafür einen weiteren dokumentierten Weg geben soll, entscheidet der Betreiber.
6. **Notweg-Kriterien** fachlich bestätigen: Liste der Integritätsbefunde und Auftrag der Leitung. Der Notweg vermerkt nur und repariert nichts. Eine echte Wiederherstellung läuft über die Sicherung.
