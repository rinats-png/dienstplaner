# FB7-20 — Echtgeräte- und Screenreader-Grenzen (Stand 2026-12-20)

Dieses Dokument trennt transparent zwischen **lokal im echten Chromium nachgewiesenen** Prüfungen und **extern offenen Echtgeräte-/Screenreader-Prüfungen**. Es wird nichts vorgetäuscht.

## 1. Lokal im echten Chromium automatisiert abgedeckt

1. **Dark-Startbild vor der Anmeldung (`FB7-02` / `FB7-20`):**
   - Spec: `e2e/w3b-e2e2-a11y-startbild.spec.mjs` (`playwright.w3b-e2e2-a11y.config.mjs`)
   - Geprüft auf Desktop (`1280×800`) und Mobil (`390×844`), für `reducedMotion: "reduce"` und `"no-preference"`:
     - `localStorage["centric.thema"] = "dunkel"` setzt `data-v4-thema="dunkel"` bereits vor der Anmeldung.
     - Fallback über `prefers-color-scheme: dark` (ohne `localStorage`-Eintrag) setzt ebenfalls `data-v4-thema="dunkel"`.
     - Startbild-Hintergrund entspricht `C_DUNKEL.bg` (nicht `C_HELL.bg`), Bildmarke lädt `/marke/amber-icon.svg`, Wortmarke `CENTRIC` nutzt exakt `V4_SCHRIFT.familie` (`Geist` als Primärschrift) in `C_DUNKEL.text`.
     - Bei `reducedMotion: "no-preference"` ist das Partikel-Canvas aktiv; bei `reducedMotion: "reduce"` entfällt es.
     - Gegenprobe im Hellmodus (`data-v4-thema="hell"`, `C_HELL.bg`, `/marke/centric15-icon.svg`).
2. **Fokusfallen, `inert`-Steuerung, Escape & Fokusrückkehr der 3 Dialoge + `MBlatt` (`FB7-03` / `FB7-20`):**
   - `DemoTextFenster` (Anmeldeseite mit Demo-Registrierung): `role="dialog"`, `aria-modal="true"`, Hintergrund `inert`, Tab/`Shift+Tab`-Zyklus, `Escape` schließt, `inert` entfernt, Fokus zurück auf Auslöser.
   - `DruckModal` (Betreiberkonsole → Großkunden → Druckvorschau): Initialfokus auf `button[data-modal-schliessen="1"]`, Hintergrund `inert`, Tab/`Shift+Tab`-Zyklus, `Escape` schließt, `inert` entfernt, Fokus zurück auf `Druckvorschau`.
   - `Konfliktfenster` (echter HTTP-409-Versionskonflikt beim Speichern): `role="dialog"`, `aria-modal="true"`, Hintergrund `inert`, Tab/`Shift+Tab`-Zyklus, `Escape` schließt, `inert` entfernt, Fokus nicht auf `body` (bei aktivem Auslösefeld; Randfall: öffnet das Fenster nach `blur()` mit `document.activeElement === document.body`, besitzt `ersatzFokus` in `src/ui/dialogfokus.js` ohne zweites Modal keinen Fallback und der Fokus fällt auf `body` — als separater A11y-Folgehinweis festgehalten, nicht still überdeckt).
   - `MBlatt` (Mobil `390×844`, Mitarbeitende): `role="dialog"`, `aria-modal="true"`, Hintergrund `inert`, Tab/`Shift+Tab`-Zyklus, `Escape` schließt, `inert` entfernt, Fokus zurück auf Auslöser.
3. **Bereits vorhandene automatisierte Suites (Chromium):**
   - `e2e/s24-23-a11y-tastatur-fokus.spec.mjs` (axe-core WCAG 2.2 AA, Rechtfenster, Schnellsuche `Strg+K`, Personalakte-Sheet, Schublade, Kontrast, `prefers-reduced-motion`).
   - `e2e/tablet-abnahme-t01-t18.spec.mjs` (14-Viewport-Matrix).

## 2. Extern offen — nicht lokal nachweisbar (keine Freigabe-Aussage ohne Geräteprüfung)

Die folgenden Prüfungen erfordern physische Endgeräte, echte Safari-/WebKit- bzw. Mobile-Chrome-Engines, echte Betriebssystem-Screenreader oder echte mobile GPUs und bleiben **explizit extern offen** (vgl. `D11` / `D15` sowie `docs/CENTRIC-STAND.md`):

- **iOS Safari / WebKit (iPhone & iPad):** reales Rendering von `backdrop-filter`/WebGL-Glas, Safe-Area-Insets (`viewport-fit=cover`), dynamische Adressleiste (`dvh`), Soft-Keyboard-Verschiebung in Formularen/`MBlatt`, Touch-Gesten & Momentum-Scrolling, PWA „Zum Home-Bildschirm“.
- **Android Chrome (physische Geräte):** reales Rendering/FPS unter Mittelklasse-Hardware, Soft-Keyboard, Zurück-Taste in modalen Dialogen/`MBlatt`, PWA-Installation & Service-Worker-Verhalten (in Playwright blockiert).
- **VoiceOver (iOS/macOS) & TalkBack (Android):** tatsächliche Screenreader-Ansagen für `role="status"`/`aria-live`, `inert`-Ausschluss, Fokusreihenfolge in Dialogen/`MBlatt`/Tabellen, Fokus-Rückgabe nach Escape sowie Touch-Explore-Gesten.
- **Desktop-Screenreader (NVDA/JAWS unter Windows):** reale Lesereihenfolge, Formularfehler-Ansage und Tastaturnavigation außerhalb von Chromium-Headless.
- **Reale GPU-/Thermik-/Akku-Messungen (`Crystal 1.5` WebGL-Renderer):** echte Frame-Zeiten, Speicherdruck, Kontextverlust-Wiederherstellung und Stromverbrauch auf realen mobilen/Desktop-GPUs (Headless-Chromium misst keine reale Display-/GPU-Pipeline).

> Hinweis: `D11` („Mobile Ansicht“) bleibt deshalb bis zur abgeschlossenen iOS-/Android-Echtgeräteabnahme weiterhin als „in Vorbereitung“ gekennzeichnet. Alle 6 rechtlichen/kommerziellen Sperren bleiben unverändert unangetastet.
