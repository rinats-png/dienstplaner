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
| Betreiberweg nur als Notweg | `/api/korrektur-betreiberfreigabe` ohne `notweg: "datenrettung"` → 409 `BETREIBERWEG_GESPERRT`. Mit Notweg: wie bisher Betreiber, frisch angemeldet, zweiter Faktor mit frischem Code, einmal je Antrag, nur ohne andere entscheidende Person; zusätzlich Begründung 40–300 Zeichen. Vermerk `notweg: "datenrettung"` an Entscheidung und Korrekturereignis, Spur „Notweg Datenrettung“ ohne Grund. Die Antwort trägt nur den einen Antrag (kein pauschaler Datenzugriff). Test K3. |

Code: `server/lib/korrektur-klaerungsfrist.mjs` (rein, ohne Schalter), `server/lib/korrekturworkflow.mjs` (`klaerungBis`,
`nachklaerung`, `notweg`), `server/funktionen/daten.mjs` (Antrag, Entscheiden, Betreiberfreigabe, Monatsabschluss, Lohnexport),
`src/app/aktionen/plan.js` (Bestätigungsdialoge). Test: `pruefungen/w193-klaerungsfrist.test.js` (in `pruefung:querschnitt`).

## Offene Punkte vor einer Aktivierung
1. **Fachliche und rechtliche Prüfung** der Frist (drei Abschlüsse) und der Darstellung „Originalwert gilt, beantragter Wert nicht bestätigt“ im Lohnexport.
2. **Selbstauskunft in eigener Sache** (WP-15) im Ein-Personen-Betrieb: Sie sperrt den Monatsabschluss wie ein gewöhnlicher Antrag und hat keine Klärungsfrist. Mit Schalter ist der Betreiberweg auch für sie nur Notweg; ohne zweite Person bleibt dann nur Zurückziehen oder der Notweg. Das braucht vor der Aktivierung eine Entscheidung (gleiche Frist wie C oder Prüffall statt Sperre).
3. **Bestehende offene Klärungen** (ohne `klaerungBis`) bekommen die Frist abgeleitet aus dem Tag; der Hinweis im Bestätigungsdialog der Oberfläche zählt nur Anträge mit `klaerungBis`. Der Server-Hinweis zählt alle.
4. Variante A nur bei konkretem Bedarf und belastbarem Nachweis unabhängiger Identitäten; Variante B nicht.
