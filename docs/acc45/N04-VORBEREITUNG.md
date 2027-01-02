# N-04: Vorbereitung der Geltungsbereiche der Vertretung (W213)

Stand 06.12.2026. Grundlage: N-04 (`ENTSCHEIDUNG-BETREIBER-2026-12-06.md`), F32 (`F32-BR-GELTUNG.md`, `server/lib/br-einheit.mjs`, dunkler Schalter
`CENTRIC_BR_GELTUNG_SERVER`). **Die Aktivierung der serverseitigen Begrenzung bleibt ausgeschlossen** (nur nach vollständiger Inventur, Rechteprüfung,
Klärung mehrdeutiger Zuordnungen, Information und Beteiligung der Mitarbeitervertretung, Sicherheitsprüfung und gesonderter Freigabe). Dieses Paket ändert
keine wirksamen Rechte.

## 1. Inventur (Teil 1, lesend) — `server/lib/br-inventur.mjs`
`vertretungInventur(konten, raum, ort, jetztMs)` liefert je Betrieb:
- **Zugänge ohne Person** (Betriebsrat/Personalrat/Mitarbeitervertretung als technische Rolle `betriebsrat`): gekürzte Kennung, Art der Einräumung (`einheit`,
  `alle`, `keine`, `unbekannt`, `mehrdeutig`), vorbereitete Zuständigkeit, Kennzeichen `mehrdeutig`.
- **Heute**: ohne aktive Begrenzung betriebsweit, mit aktiver Begrenzung schon die Einräumung; `ohneBegrenzung` ist die feste Grundlage. Zahl der Einträge je Feld.
- **Nachher eingeräumt** (`nachherEingeraeumt`): was bei Aktivierung wirkt — allein die Einräumung der Anmeldung (`einheit ?? gruppe`): `betriebsweit`, `einheit:<id>` oder `minimal`.
  `aenderung` nennt je Feld mit anderem **Inhalt** (Prüfsumme, auch Schwärzung innerhalb von Einträgen) Anzahl vorher und nachher.
- **Nachher vorbereitet** (`nachherVorbereitet`): was die vorbereitete Zuständigkeit ergäbe; wirkt erst nach ausdrücklicher Übernahme. `abweichung` kennzeichnet den Unterschied zur
  Einräumung; `vorbereitetUngueltig` eine veraltete (gelöschte, doppelte, mehrdeutige) Einheit.
- **Personengebundene Zugänge**: getrennt; die Begrenzung gilt nur ohne Person (`wirkung: unberuehrt`); `einheitFehlt` kennzeichnet eine Person ohne aktuelle Einheitszuordnung, `mehrdeutig` mehrere Einheiten zum jüngsten Beginn der Zugehörigkeit.
- `offen`: Zahl der mehrdeutigen Zuordnungen (Zugänge ohne eindeutige Einräumung, Abweichungen und veraltete Vorbereitungen, Personen ohne oder mit mehreren Einheiten).
Keine Codes, Prüfsummen oder Namen in der Ausgabe. Ohne Wirkung: es wird weder ein Konto noch der Bestand verändert (Test I4).

## 2. Vorbereitungsschalter (Teil 2) — `CENTRIC_BR_ZUSTAENDIGKEIT_VORBEREITUNG`
Nur genau `true`, Vorgabe aus; in den 5 Registrierstellen und in `NACH_E8` eingetragen, im Betriebshandbuch beschrieben. Er erlaubt Festlegung und Verwaltung der
Zuständigkeiten **vor** der Aktivierung. Gespeichert wird nur `zustaendigkeitVorbereitet` am Zugang. Die Einräumung der Anmeldung (`gruppe`/`einheit`), die Sicht
und alle Rechte lesen das Feld nicht; die Begrenzung öffnet der Schalter nicht (`POST /api/zugang-br-einheit` bleibt hinter `CENTRIC_BR_GELTUNG_SERVER`).
Test je Rolle: Sicht und Rechte vor und nach dem Schalter, auch mit gesetzter Vorbereitung, identisch (V3).
**Bei der späteren Aktivierung** ist eine ausdrückliche Übernahme der vorbereiteten Zuständigkeit in die Einräumung nötig (nicht gebaut; gehört zur gesonderten Freigabe).

## 3. Verwaltung durch die Kundenleitung (Teil 3)
`POST /api/zugang-br-zustaendigkeit` (nur mit dem Vorbereitungsschalter): Die **Leitung persönlich** (`org.edit`, frisch angemeldet, kein Demo-, Platzhalter- oder
personenloser Zugang) legt die Zuständigkeit selbst fest, ändert oder entfernt sie — ohne Betreiber. Nur im eigenen Betrieb, nur wirksame Zugänge ohne Person; Werte
nur eine Einheit des Betriebs oder `ALLE`. Protokoll alt → neu. Keine Erweiterung von Zugriffsrechten: ohne Festlegung, bei unbekannter oder mehrdeutiger Einheit und für
personengebundene Zugänge ändert sich nichts, und die Inventur zeigt „minimal“, nie mehr (V5). Die Oberfläche dazu (N04-UI) steht in der Zugangsverwaltung der Leitung
(`src/ansichten/zugangsuebergang.jsx`, Karte „Zuständigkeiten der Vertretung vorbereiten“); sie erscheint nur, wenn der Server `vertretung` liefert.

## 4. N-04 a: Rolle statt Name (nur Dokumentation)
Soweit die Identität für die berechtigte Aufgabe nicht erforderlich ist, zeigt die Vertretung die Rolle statt des Namens (heute schon: Bestätigungsprotokoll nur mit Rolle
bzw. Zählwerten, `RECHTEMATRIX.md` ²¹; Auswertungen aggregiert). **Gesetzliche Informationsrechte werden nicht pauschal beschnitten**; eine Änderung je Feld
ist zweck- und berechtigungsabhängig und braucht die Rechtsprüfung je Art der Vertretung (siehe `N09-TEXTE-VERTRETUNG.md`). Es wird nichts umgestellt; ein
späterer Schritt wäre je Feld in `BR_GELTUNG_REGELN` bzw. im Katalog `sicht.mjs` hinter dem Vorbereitungsschalter vorzubereiten.
