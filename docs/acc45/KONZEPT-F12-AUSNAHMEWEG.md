# Konzept F12: kontrollierter Ausnahmeweg zur 30-Tage-Regel für entscheidende Personen

Stand 05.12.2026, W169. Nur Konzept, kein Code. Grundlage ist die Betreiberentscheidung F12
(`docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-04-1900.md`, Zeile F12). Bis eine Lösung entschieden ist, gilt der
**Klärungsfall**. Dieses Blatt **empfiehlt, entscheidet aber nicht**.

## 1. Auftrag und Grenzen (aus F12)

- Die 30-Tage-Regel für entscheidende Personen bleibt bestätigt. Sie umfasst die Personenbindung, den eigenen Zugang,
  den zweiten Faktor und den Neubeginn bei sicherheitsrelevanten Änderungen von Identität oder Rolle.
- Gesucht ist ein kontrollierter Ausnahmeweg für neue Betriebe und für nachweisbar unabhängige, berechtigte Personen.
- Für jeden Ausnahmeweg gilt:
  - keine Selbstgenehmigung;
  - keine künstliche Zweitidentität;
  - keine Umgehung der Identitätsprüfung;
  - kein Dauerprozess, in dem der Betreiber persönlich genehmigt;
  - kein pauschaler Betreiberzugriff auf Arbeitszeit- oder Personaldaten.

## 2. Ist-Stand (Kopf `acc45/steuerung-archiv` @ `e0112fe4`)

| Baustein | Stelle | Wirkung |
|---|---|---|
| Wer entscheidet Korrekturen | `server/funktionen/daten.mjs:302-303` (`entscheidetKorrekturen`) | aktiv, Schreibrecht, `staff.edit`: Leitung, Planung (auch Kundenrolle) |
| Keine Selbstgenehmigung (W78 F4, `6ec4e448`) | `server/lib/stempelintegritaet.mjs:587` (`korrekturAnhaengen`) und PUT in `daten.mjs`, Code `SELBSTKORREKTUR`; Zweitidentität `server/lib/lohnfreigabe-vergabe.mjs:36` (`gleicheIdentitaet`, Personalnummer normalisiert, `server/lib/personalnummer.mjs`) | Eigene Zeit darf beantragt, aber nicht genehmigt werden. |
| 30-Tage-Regel (W78 F4 Nacharbeit, `f18002e0`) | `daten.mjs:315-350`: `ENTSCHEIDENDE_NEU`, `entscheidetAlt`, `klaerungNoetig`, `sitzungEntscheidetAlt`, `entscheidendeNeu`. Frist aus `server/lib/lohnfreigabe-person.mjs:43` (`MINDESTALTER_TAGE = 30`, Serverstempel `angelegtAm`) und `server/lib/lohnfreigabe-zugang.mjs:95,103` (`zugangAltGenug`, `personHatAltenZugang`, kein Platzhaltercode) | Über die Zeit von Leitung und Planung entscheidet nur, wessen Person **und** persönlicher Zugang mit zweitem Faktor seit 30 Tagen bestehen. Sonst gilt 403 `ENTSCHEIDENDE_NEU` für Genehmigen, direkte Korrektur und Ist-Speichern (`daten.mjs:2174`, `:3249`, `:3361`, `:3944`). |
| Neubeginn der Frist (W82, `a1e4ac17`) | `lohnfreigabe-person.mjs:179,184` (`ENTSCHEIDENDE_ROLLEN`, `fristNeu`); `personalnummerFristNeu` (`personalnummer.mjs:69`) | Ein Rollenwechsel in Leitung oder Planung und eine geänderte Personalnummer setzen `angelegtAm` neu. |
| Klärungsfall | `daten.mjs:3302-3304` (`klaerungNoetig` → `selbstKlaerung`), `server/lib/korrekturworkflow.mjs:122`; Monatsabschluss `server/lib/monatsabschluss.mjs:397-427, 541-570` (Prüffall `selbstKlaerungen`) | Ohne andere „alte“ entscheidende Person bleibt der Antrag „offen – Klärung“. Es zählt der Originalwert; es gibt keinen Automatismus und keine Freigabe durch Zeitablauf. |
| Betreiberweg heute | `daten.mjs:4190-4262` `POST /api/korrektur-betreiberfreigabe` | Nur der Betreiber, frisch angemeldet, mit zweitem Faktor und Grund, einmal je Antrag; nur ohne andere entscheidende Person, sonst 409 `KEINE_KLAERUNG`. Das ist genau der **persönliche Dauerprozess**, den F12 nicht will. Der Betreiber sieht dabei den Antrag (Person, Tag, Werte). |
| Betriebsrat | `server/lib/sicht.mjs:735` (`erfassung: [NUR_EIGENE, WEG]`), `07fd6b35` | Der Betriebsrat sieht keine Stempel und Ist-Zeiten anderer Personen und hat kein `staff.edit`. |
| Vorbild Unabhängigkeit | `server/lib/lohnfreigabe-eigenkontakt.mjs:43` (`KONTAKT_MINDESTALTER_TAGE`, Freemail-Liste, HMAC-Referenz) | Eigener bestätigter Kontakt als Nachweis beim Einzelrecht Lohnfreigabe. |

Belege: `pruefungen/w78-f4-selbstkorrektur.test.js` (N1–N7), `pruefungen/entscheidende-alt.mjs`,
`pruefungen/selbstauskunft.test.js`, `pruefungen/w67-zweitidentitaet-http.test.js`.

**Lücke laut F12:** In einem neuen Betrieb gibt es in den ersten 30 Tagen keine Person, die über die Zeit von Leitung und
Planung entscheiden darf. Der einzige Ausweg ist heute der Betreiber, und zwar je Antrag.

## 3. Varianten

Allen Varianten gemeinsam:
- Der Betreiberweg aus §2 wird für neue Fälle **nicht** erweitert. Er bleibt nur als Notweg für die Datenrettung, oder er
  entfällt; das ist Teil der Entscheidung.
- Selbstgenehmigung und Zweitidentität bleiben gesperrt wie heute (`SELBSTKORREKTUR`, `gleicheIdentitaet`, `fristNeu`).
- Am Antrag stehen Wer, Wann und Weg. Die Spur nennt nur Kennungen, keinen Grund und keine Zeiten.

### Variante A: unabhängige zweite berechtigte Person im Betrieb, Nachweis statt Wartezeit

**Kern.** In einem Betrieb, der jünger als 30 Tage ist, darf eine zweite Person mit `staff.edit` schon vor Ablauf ihrer
30 Tage über die Zeit der Leitung entscheiden, wenn sie **alle** folgenden Nachweise erfüllt:

- eigenes Konto mit bestätigtem eigenem Kontakt, nach der Regel aus `lohnfreigabe-eigenkontakt.mjs`: keine Freemail-Adresse
  der Leitung, nicht derselbe Kontakt wie eine andere entscheidende Person;
- eigener zweiter Faktor;
- eigene, unveränderte Personalnummer;
- die Person war schon vor dem korrigierten Tag angelegt.

Die Entscheidung trägt den Vermerk „Ausnahmeweg A“ und ist für alle entscheidenden Personen sichtbar. Wird die
entscheidende Person innerhalb von 30 Tagen gelöscht, umbenannt, umnummeriert oder wechselt sie die Rolle, fällt die
Entscheidung auf den Originalwert zurück. Dann wird der Antrag wieder „offen – Klärung“, mit Hinweis an die Leitung und
im Monatsabschluss.

- **Missbrauch:**
  - Die Leitung legt eine zweite Person mit eigenem Firmenpostfach an und bedient beide selbst (künstliche Zweitidentität).
    Das lässt sich technisch nicht ausschließen; der Kontaktnachweis erschwert es nur.
  - Gegenmittel: Der Rückfall bei Identitätsänderung, Sichtbarkeit für alle entscheidenden Personen, und je Monat
    höchstens N Ausnahmeentscheidungen.
  - Das Restrisiko ist **hoch**, weil F12 gerade die künstliche Zweitidentität ausschließen soll.
- **Datenschutz:** Es kommt kein neuer Datenzugriff hinzu, denn die zweite Person hat ohnehin `staff.edit`. Gespeichert
  werden die Kontaktreferenz (HMAC) und der Vermerk. Der Betreiber sieht nichts.
- **Mitbestimmung:** Es entsteht keine neue technische Überwachung. Die Rollenzuweisung bleibt Sache des Betriebs.
  Ein Hinweis im Betriebshandbuch genügt.
- **Aufwand:** etwa 2,5 PT. Server-Regel, Rückfall-Logik, Vermerk, Oberfläche (Hinweis am Antrag), Monatsabschluss.
- **Testplan:**
  - Ein neuer Betrieb mit zweiter Person, die alle Nachweise hat, darf entscheiden.
  - Jeder fehlende Nachweis führt einzeln zu 403 `ENTSCHEIDENDE_NEU`.
  - Dieselbe Kontaktadresse wie die Leitung, eine Freemail-Adresse oder eine Person, die nach dem korrigierten Tag
    angelegt wurde, führen zu 403.
  - Rückfall nach Umnummerierung, Rollenwechsel oder Löschen innerhalb von 30 Tagen: Der Originalwert gilt wieder, der
    Antrag ist wieder „offen – Klärung“.
  - Nach 30 Tagen gilt die normale Regel.
  - Die Obergrenze je Monat wird geprüft.
  - Teilweg und Voll-PUT sind gleich streng.
  - Die Spur enthält keine Zeiten und keinen Grund.

### Variante B: Vier-Augen mit dem Betriebsrat

**Kern.** Ist ein Betriebsrat mit personengebundenem Zugang (zweiter Faktor) eingerichtet, kann ein Mitglied eine
Korrektur der Leitungszeit **gegenzeichnen**. Die Entscheidung trifft weiter eine Person mit `staff.edit`; bei der
Ein-Personen-Leitung ist das die Leitung selbst. Wirksam wird sie erst mit der Gegenzeichnung. Der Betriebsrat sieht dafür
**nur** diesen einen Antrag: Tag, Original- und Antragswert, Begründung. Er sieht keine weiteren Ist-Zeiten.

- **Missbrauch:**
  - Ein Betriebsrat, den die Leitung selbst angelegt hat und den sie selbst bedient, ist wieder eine Zweitidentität.
    Deshalb gilt für das gegenzeichnende Mitglied dieselbe 30-Tage- oder Nachweisregel wie in Variante A.
  - Ohne Betriebsrat greift der Weg nicht. Das sind gerade kleine, neue Betriebe, also meist.
  - Interessenkonflikt: Der Betriebsrat würde Arbeitgeberentscheidungen mittragen. Das ist rollenfremd.
- **Datenschutz:** Der Betriebsrat erhält heute bewusst keine fremden Ist-Zeiten (`07fd6b35`, `sicht.mjs:735`). Hier
  bekäme er eine neue, eng begrenzte Einsicht in die Zeit der Leitung. Dafür braucht es eine Rechtsgrundlage im
  Beschäftigtenkontext und eine Regelung im Verzeichnis der Verarbeitungstätigkeiten.
- **Mitbestimmung:**
  - Berührt sind § 87 Abs. 1 Nr. 2 und Nr. 6 BetrVG (Arbeitszeit, technische Einrichtung).
  - Nötig wäre eine Betriebsvereinbarung; eine Vorlage müsste es geben.
  - Ob der Betriebsrat so eine Rolle übernehmen darf oder will, ist fachlich und rechtlich **offen**.
- **Aufwand:** etwa 4 PT. Neue Teilsicht für den Betriebsrat, Gegenzeichnungsweg, Oberfläche, Rechtematrix,
  Datenschutzdoku, Vorlage, Tests.
- **Testplan:**
  - Der Betriebsrat sieht genau den einen Antrag und keine anderen Ist-Zeiten (Sichttest je Feld).
  - Gegenzeichnung ohne zweiten Faktor oder mit zu neuem Zugang wird abgewiesen.
  - Ohne Gegenzeichnung zählt der Originalwert.
  - Ohne Betriebsrat ist der Weg nicht sichtbar.
  - Eine Zweitidentität des Betriebsrats (dieselbe Personalnummer) wird abgewiesen.
  - Die Rechtematrix-Zeile ist gepinnt.

### Variante C: zeitlich begrenzte Klärungsfrist mit Originalwert, ohne Betreiber

**Kern.** Der heutige Klärungsfall wird zum geregelten Endzustand, ohne Betreiberfreigabe:

- Der Antrag bleibt „offen – Klärung“, und der **Originalwert gilt**.
- Sobald im Betrieb eine andere entscheidende Person die 30-Tage-Regel erfüllt, entscheidet sie den Antrag auf dem
  normalen Weg. Die Frist für den Antrag endet z. B. mit dem dritten Monatsabschluss nach dem korrigierten Tag.
- Gibt es bis dahin niemanden, wird der Antrag mit dem Vermerk „nicht entschieden – keine unabhängige Person“
  geschlossen. Er bleibt im Monatsabschluss, in der Selbstauskunft und im Lohnexport **mit beiden Werten** sichtbar:
  Originalwert als gültig, beantragter Wert als Vermerk.
- Es gibt keine Freigabe durch Zeitablauf. Der Zeitablauf schließt nur die Klärung, nie zugunsten des Antrags.

- **Missbrauch:**
  - Es gibt keinen Weg, die eigene Zeit wirksam zu ändern; das ist der strengste Fall.
  - Risiko in die andere Richtung: Ist der Originalwert falsch (z. B. vergessenes Ausstempeln), steht ein falscher
    Arbeitszeitnachweis. Der Vermerk mit beiden Werten macht das für Lohnbüro und Prüfung sichtbar. Die Leitung kann
    den Fehler außerhalb des Systems belegen.
- **Datenschutz:**
  - Es entsteht kein neuer Zugriff. Der Betreiber sieht nichts mehr; das ist sogar weniger als heute.
  - Der Vermerk im Export ist eine zusätzliche Angabe zur eigenen Arbeitszeit der Leitung; Zweck ist die Richtigkeit
    des Nachweises.
- **Mitbestimmung:** Es entsteht keine neue Überwachung. Die Darstellung im Export sollte im Betriebshandbuch erklärt
  werden.
- **Aufwand:** etwa 1,5 PT.
  - Frist am Antrag und Abschlusszustand in `korrekturworkflow.mjs`.
  - Prüffall im Monatsabschluss: `monatsabschluss.mjs:541-570`, `selbstKlaerungen`.
  - Vermerk im Lohnexport.
  - Betreiberweg für neue Fälle abschalten oder als Notweg kennzeichnen.
- **Testplan:**
  - Ein Ein-Personen-Betrieb stellt einen Antrag: Es gilt der Originalwert, der Antrag ist „offen – Klärung“.
  - Kommt eine alte zweite Person hinzu, entscheidet sie normal.
  - Am Fristende ohne entscheidende Person: Der Antrag ist geschlossen mit Vermerk, und der Originalwert gilt weiter.
  - Der Zeitablauf genehmigt nie (Mutante: Genehmigung durch Ablauf wird rot).
  - Der Export enthält beide Werte, die Selbstauskunft zeigt den Vermerk.
  - Bestehende Betreiberfreigaben bleiben unverändert.
  - Die Spur enthält keine Zeiten.

## 4. Vergleich

| | A zweite Person mit Nachweis | B Vier-Augen mit dem Betriebsrat | C Klärungsfrist mit Originalwert |
|---|---|---|---|
| Selbstgenehmigung ausgeschlossen | ja | ja | ja |
| Künstliche Zweitidentität | Restrisiko **hoch** (nur erschwert) | Restrisiko mittel (gleiche Nachweisfrage) | entfällt (niemand genehmigt) |
| Betreiber im Dauerprozess | nein | nein | nein |
| Betreiberzugriff auf Daten | nein | nein | nein (weniger als heute) |
| Neuer Datenzugriff | nein | ja (Betriebsrat, eng) | nein |
| Mitbestimmung | Hinweis genügt | Betriebsvereinbarung nötig, offen | Hinweis genügt |
| Wirkt im neuen Ein-Personen-Betrieb | nein (braucht zweite Person) | nur mit Betriebsrat | ja |
| Aufwand | ca. 2,5 PT | ca. 4 PT | ca. 1,5 PT |

## 5. Empfehlung (keine Entscheidung)

- **C als Grundweg.** C erfüllt alle Grenzen aus F12 ohne Restrisiko, wirkt gerade im neuen Ein-Personen-Betrieb und
  nimmt den Betreiber aus dem Vorgang.
- **A nur als spätere Ergänzung** für neue Betriebe mit mehreren Personen, und nur wenn der Betreiber das Restrisiko
  „Zweitidentität mit eigenem Firmenpostfach“ ausdrücklich trägt.
- **B nicht als allgemeiner Weg.** B ist rollenfremd für den Betriebsrat, braucht eine Betriebsvereinbarung und greift in
  kleinen Betrieben nicht. Höchstens als freiwillige Zusatzoption, wenn ein Betrieb das per Vereinbarung will.

Zu entscheiden sind:
1. Variante C (ja oder nein), mit der Fristlänge, z. B. drei Monatsabschlüsse.
2. Ob der Betreiberweg (`/api/korrektur-betreiberfreigabe`) für neue Fälle entfällt oder als Notweg bleibt.
3. Ob A später geprüft wird.
4. Ob B überhaupt weiterverfolgt wird.

Bis dahin gilt der Klärungsfall unverändert.
