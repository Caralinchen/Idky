# Hörspiele für Jellyfin

Ein Plugin für Jellyfin 12.4 oder neuer. Es macht Hörspiele bequemer, die als Musik in Jellyfin liegen, ein Ordner je Folge.

> **KI-Hinweis:** Dieses Plugin wurde mit KI erstellt. Code, Tests und Texte stammen von Claude (Anthropic).

## Funktionen

- **Weiterhören:** Folge, Stück und Stelle werden je Benutzer auf deinem Server gespeichert. „Weiterhören“ steht auf der Startseite und auf der Seite der Folge.
- **Reihenfolge:** Folgen sind nach Nummer sortiert, Sonderfolgen stehen am Ende der Serie.
- **Nächste Folge** startet von selbst.
- **Player:** Einschlaf-Timer, Tempo und 30 Sekunden vor und zurück, auch über die Grenze eines Stücks hinweg.
- **Einschlafen:** nach dem Timer ein paar Minuten zurückspulen, sanft leiser werden, „Noch 15 Minuten“ per Knopf und auf Wunsch abends von selbst starten.
- **Nach langen Pausen** geht es 10 bis 30 Sekunden zurück.
- **Playlist „Weiterhören“:** für Apps mit eigener Oberfläche, etwa auf dem Fire TV. Sie beginnt beim zuletzt gehörten Stück.

Jede Funktion hat einen eigenen Schalter unter Dashboard → Plugins → Hörspiele. Jeder Benutzer kann sie ohne Adminrechte für sich abschalten: Benutzermenü → Einstellungen → Hörspiele.

## Was wo funktioniert

| | Jellyfin im Browser | Apps mit eigener Oberfläche (Fire TV, Finamp) |
|---|---|---|
| Hörstand merken | ja | ja, wenn die App ihn meldet |
| Reihenfolge | ja | ja, bei der Sortierung nach Name |
| Weiterhören | auf die Sekunde | über die Playlist, ab dem Anfang des Stücks |
| Einschlaf-Timer, Tempo, 30 Sekunden | ja | nein |

## Installation

1. In Jellyfin unter Dashboard > Plugins die Repositories öffnen und diese Adresse hinzufügen:

   ```
   https://raw.githubusercontent.com/Caralinchen/idky/main/manifest.json
   ```

2. Im Katalog „Hörspiele“ installieren und Jellyfin neu starten.

Bibliotheken mit „Hörspiel“ oder „Hörbuch“ im Namen erkennt das Plugin selbst. Andere lassen sich in den Einstellungen anhaken.

## Gut zu wissen

- Deine Dateien bleiben unverändert. Die Reihenfolge steht nur als Sortiername in Jellyfins Datenbank. Eigene Sortiernamen und gesperrte Folgen bleiben, wie sie sind.
- Das Plugin ergänzt `index.html` und `config.json` nur beim Ausliefern.
- Es lädt nichts aus dem Internet und sendet nichts dorthin.
- Es läuft neben dem Plugin „Bücherregal“.
