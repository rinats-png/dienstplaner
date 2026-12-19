# Barrierefreiheitserklärung & B7-Entscheidungsvorlage (Crystal 1.5, Entwurf)

> **Status:** Entwurf zur Betreiber-/Rechtsfreigabe — **keine** Änderung an der gepinnten `website/build.py` (Test „Rechtstexte unverändert“ / `Z5_TEXT_SHA["barrierefreiheit.html"]` bleibt unangetastet). Keine erfundenen Prüfdaten oder Rechtsfreigaben.

## 1. Vorher/Nachher-Textdelta (`barrierefreiheit.html`)

Fundstelle im aktuellen Crystal-1.5-Stand: `website/build.py:2405–2443` (entspricht dem früheren Block `2349–2387` vor der Portierung; `Stand: August 2026` liegt aktuell in Zeile `2441`).

### 1.1 Akzentkontrast (Zeilen `2423–2424`)
- **Vorher:**
  > Der Akzentton ist auf hellen Flächen eigens abgedunkelt, damit Text und Bedienelemente das Kontrastverhältnis 4,5:1 erreichen
- **Vorschlag (Nachher):**
  > In beiden Farbthemen (Crystal Light und Midnight Amber) sind die Akzent- und Texttöne (`#97462f` auf `#f0ece5` hell sowie `#ffd88c` auf `#060b13` dunkel) so abgestimmt, dass Text und Bedienelemente mindestens das Kontrastverhältnis 4,5:1 erreichen.

### 1.2 Kartenränder / Glaskanten (Zeilen `2425–2426`)
- **Vorher:**
  > Karten haben einen sichtbaren Rand, weil Weiß auf der Grundfläche allein nur rund 1,1:1 Unterschied ergibt
- **Vorschlag (Nachher):**
  > Karten und Bedienflächen nutzen abgesetzte Glasflächen mit sichtbaren Licht- bzw. Außenkanten und opaken Rückfällen bei reduzierter Transparenz, erhöhtem Kontrast sowie aktivierten System-Kontrastfarben (`forced-colors`).

### 1.3 Automatisierte Prüfung vs. ausstehende manuelle Abnahme (Zeilen `2434–2436`)
- **Vorher:**
  > Geprüft wird automatisiert (axe-core, WCAG 2.2 A und AA, hell und dunkel, 320 bis 1280 Pixel Breite). Eine Prüfung mit Hilfsmitteln wie Screenreadern durch Betroffene steht noch aus.
- **Vorschlag (Nachher):**
  > Automatisierte Prüfungen erfolgen mit `axe-core` (WCAG 2.2 A und AA, Crystal Light und Midnight Amber, `320` bis `1280` Pixel Breite; im lokalen Vorschau-Lauf auf `20/20` Stichproben `0` Verstöße). Eine manuelle Prüfung mit Hilfsmitteln wie Screenreadern sowie eine Echtgeräte-Abnahme durch Betroffene stehen weiterhin aus.

### 1.4 Stand- und Prüfdatum (Zeilen `2441–2442`)
- **Vorher:**
  > Stand: August 2026. Diese Erklärung wird bei wesentlichen Änderungen überprüft.
- **Vorschlag (Nachher):**
  > Stand: `[FREIGABEDATUM]`. Diese Erklärung wird bei wesentlichen Änderungen überprüft.

*(Unverändert bleiben: Einleitung, Geltungsbereich, Anspruch, Tastatur/Fokus/Sprungmarke, Semantik, Mehrfachcodierung ohne reine Farbe, `prefers-reduced-motion` sowie Rückmelde-Adresse `info@centric-dienstplanung.de`.)*

---

## 2. Kompakte B7-Entscheidungsvorlage (aus `web-abgleich.md`)

Alle 5 Punkte aus dem Nachtrag „B7 – neue Texte der Gestaltung“ zum direkten Abhaken durch den Betreiber:

| Nr. | Offener Punkt (`web-abgleich.md`) | Option A | Option B | Empfehlung | Wahl |
|---|---|---|---|---|---|
| **B7.1** | `demo.html` erbt aus Kopf/Fuß die offenen Werbeaussagen „Vorführung buchen“ (`alle-04`), „Server in der EU“ (`alle-03`) und „Arbeiten bei uns“ (`alle-06`). | Unverändert auf allen Seiten belassen (gemeinsame Entscheidung mit Gesamt-Website). | Formulierungen global durch bestätigte, belegbare Aussagen ersetzen. | **Option A** kurzfristig bis zur globalen Rechtsfreigabe (`B-03`), danach einheitlich **Option B**. | `[ ] A` `[ ] B` |
| **B7.2** | Beispielantrag auf `demo.html` erwähnt Qualifikationen (in der App erst im Paket Business, `br-01` / `pre-12`). | Beispieltext unverändert lassen (allgemeine Illustration ohne Paketbezug). | Kurzen Hinweis „(Paket Business)“ ergänzen. | **Option B** — verhindert falsche Erwartungen an den Basistarif. | `[ ] A` `[ ] B` |
| **B7.3** | Besetzungsfilter „Nur Standorte mit offenen Plätzen zeigen“ & Besetzung je Standort ohne identisches App-Gegenstück. | Als reine Darstellungsidee auf `demo.html` belassen (mit klarem Hinweis „Beispiel“). | Filter/Darstellung entfernen bzw. exakt an den aktuellen App-Stand angleichen. | **Option B** für maximale Ehrlichkeit gegenüber Testkunden (oder klar als Vorschau markieren). | `[ ] A` `[ ] B` |
| **B7.4** | Aussage „Eine Unterbesetzung zeigt CENTRIC mit Zahl und Text, nicht nur mit Farbe“. | Als bestätigte Barrierefreiheits-Zusage stehen lassen. | Nur als Beispielbeschreibung formulieren, bis App-weit abgenommen. | **Option A** nach kurzer Stichprobe in der App (im aktuellen Beispiel & Code bereits Zahl + Text). | `[ ] A` `[ ] B` |
| **B7.5** | `demo.html` bleibt `noindex` / außerhalb `sitemap.xml`; Beträge tragen weiter „Technisch verfügbar – noch nicht buchbar“. | Regel dauerhaft beibehalten (bereits in Tests gepinnt). | `demo.html` nach Produktivfreigabe indexieren / Kennzeichnung bei Go-Live gemäß `server/lib/preise.mjs` anpassen. | **Option A** bis zur offiziellen Tarif-/Buchungsfreigabe. | `[ ] A` `[ ] B` |

## 3. Umsetzung nach Betreiberfreigabe
1. Gewählte Optionen (B4 + B7.1–B7.5) schriftlich bestätigen und `[FREIGABEDATUM]` einsetzen.
2. `website/build.py:2405–2443` und ggf. `demo.html`-Bausteine aktualisieren.
3. `website/DIST-SHA256` neu erzeugen und `Z5_TEXT_SHA["barrierefreiheit.html"]` in `pruefungen/website-crystal.test.js` bewusst nachziehen.
4. `npx vitest run pruefungen/website-*.test.js` und `npm run e2e:website` grün laufen lassen.
