# Empfehlung E-DEPLOY-3 (Entwurf, nicht erprobt)

## Kern
Ein FIDO2-Schlüssel hat **keine Anzeige**. Er bestätigt, was das Gerät ihm vorlegt. Vertrauenswürdig ist deshalb nur die Anzeige eines Geräts, das der Agent nicht erreicht: dein Android-Telefon, nicht dieser PC (weder WSL noch Windows).

## Verfahren
- **Empfohlen: WebAuthn am Telefon.** Eine eigene kleine Freigabeseite (eigene Adresse, Dateien gehören root, nicht Teil der Anwendung) zeigt Commit, Image-Digest, enthaltene Pakete, Prüfergebnisse, Ablauf und laufende Nummer. Die Signatur bindet den Hash genau dieses Inhalts. Du hältst den Schlüssel per NFC oder USB-C ans Telefon. Das Tor prüft die Signatur.
- Alternative: `ssh-keygen -Y sign` mit `ed25519-sk`. Wenig Eigenbau, aber braucht einen zweiten, sauberen Rechner; FIDO-Unterstützung unter Android (Termux) ist **nicht belegt**.
- Verworfen: Schlüsseldatei oder Signieren auf diesem PC.

## Hardware und Kosten (Stand der Suche 07.12., vor Kauf prüfen)
| Gerät | Stückpreis | zwei Stück |
|---|---|---|
| YubiKey 5C NFC (Yubico-Shop EU) | ca. 68–74 € | ca. 136–148 € |
| Nitrokey 3C NFC (Hersteller-Shop) | ca. 59 € | ca. 118 € |

Empfehlung: **zwei YubiKey 5C NFC** (meine Einschätzung: verbreitetste Unterstützung auf Android); Nitrokey ist günstiger mit offener Firmware. Kauf erst nach erfolgreichem Prototyp.

## Verträglichkeit
WebAuthn mit Sicherheitsschlüsseln wird von Android- und Windows-Browsern unterstützt. **Zu erproben:** PIN-Abfrage per NFC an deinem Telefonmodell. Prototyp zuerst mit dem im Telefon eingebauten Passkey (kostenlos), nur zum Test, nicht für die Produktion.

## Verlust, Widerruf, Wechsel
- Beide Schlüssel von Anfang an registriert, Ersatz getrennt aufbewahrt.
- Verlust: Mit dem anderen Schlüssel den verlorenen sperren (signierter Auftrag), neuen registrieren.
- Beide verloren: nur über den Notfallzugang (IONOS-Konsole, root); das muss ein Weg bleiben, den der Agent nicht hat.
- Planmäßiger Wechsel wie Verlust; jede Schlüsseländerung wird protokolliert und alarmiert. PIN pflicht.

## Grenzen
- Die Anzeige ist nur so ehrlich wie das Tor, das die Seite erzeugt; die Angaben zu Tests und Review muss das Tor selbst erheben oder als „vom Agenten behauptet“ kennzeichnen.
- Sie zeigt, welches Artefakt freigegeben wird, nicht, ob sein Code gutartig ist.
- Ein kompromittiertes Telefon kann falsch anzeigen.
