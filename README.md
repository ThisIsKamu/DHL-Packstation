[Deutsch](#deutsch) · [English](#english)

<a name="deutsch"></a>

# Packstation prüfen

Packstation prüfen ist ein eigenständiges, inoffizielles Projekt. Die WebUI zeigt freie Fächer nach Größe, den DHL-Meldezeitpunkt und die typische Wochenauslastung. Auf Wunsch kannst du dieselbe Abfrage auf dem iPhone mit Siri starten. Diese Anleitung führt vom Download bis zur ersten Abfrage.

| Ziel | Was du brauchst |
| --- | --- |
| WebUI lokal ausprobieren | Rechner mit Git, Bash, Node.js ab 22.18 und npm. Für echte Stationsabfragen brauchst du den DHL-API-Schlüssel aus Schritt 1. |
| WebUI und Siri selbst betreiben | Linux-Server mit öffentlicher IPv4, administrativem Zugang, Git, Bash, OpenSSL, Docker Engine, Buildx und Docker Compose v2. Dazu kommen zwei DHL-Schlüssel, ein selbst gewähltes Web-Passwort und ein selbst erzeugter Siri-Token. |
| Siri-Kurzbefehl verwenden | iPhone mit der Apple-App Kurzbefehle und Zugang zum HTTPS-Server. Ein Mac mit der App Kurzbefehle signiert die mitgelieferte Vorlage. |

Wenn der Dienst bereits für dich eingerichtet wurde, kannst du direkt zu [Browser verwenden](#4-browser-verwenden) oder [Siri einrichten](#5-siri-einrichten) springen. Vom Betreiber brauchst du die HTTPS-Adresse und je nach Nutzung das Web-Passwort oder den Siri-Token.

## 1. DHL-API-Schlüssel besorgen

1. Erstelle ein Konto im DHL API Developer Portal und melde dich an. [DHL Developer Portal – Einstieg](https://developer.dhl.com/getting-started?language_content_entity=en)
2. Öffne **Location Finder – Unified** und beantrage API-Zugriff. Falls DHL den Dialog zum Anlegen einer App öffnet, vergib einen App-Namen, füge **Location Finder – Unified** hinzu und lege die App an. Folge dem Antragsdialog, falls das Portal weitere Angaben abfragt. [API-Übersicht](https://developer.dhl.com/api-reference/location-finder-unified) · [DHL-Anleitung zur Zugriffsanfrage](https://developer.dhl.com/getting-started/request-access-to-an-api)
3. Öffne im Portal unter **My Apps** deine App. Prüfe den Status der API und kopiere den API Key aus den App-Details, sobald dein Zugang freigegeben ist. Richte für den HTTPS-Betrieb zwei separate Keys ein, einen für WebUI und einen für Siri. Prüfe das Kontingent beider Keys im Portal. Für den lokalen Test genügt ein Key. [DHL-Anleitung mit Screenshots](https://developer.dhl.com/sites/default/files/2022-03/202203_Location%20Finder%20-%20Unified%20Externer%20Guide%20%28Deutsch%29.pdf)

Die Zugangsdaten haben unterschiedliche Aufgaben.

| Zugangsdaten | Herkunft und Einsatz |
| --- | --- |
| DHL API Key für Siri | Aus **My Apps**. Der Serverdienst `app` verwendet ihn für DHL-Abfragen. |
| Separater DHL API Key für die WebUI | Aus **My Apps**. Der Serverdienst `web` verwendet ihn für DHL-Abfragen. |
| Web-Passwort | Vom Betreiber festgelegt. Damit meldest du dich im Browser an. |
| Siri-Token | Vom Betreiber festgelegt oder vom Startskript erzeugt. Der Kurzbefehl verwendet ihn beim Zugriff auf den eigenen Server. |

Falls DHL in **My Apps** zusätzlich ein API Secret zeigt, braucht Packstation dieses Feld nicht. Die Anwendung verwendet die zwei Werte aus dem Feld **API Key**. [DHL-Anleitung zu API-Zugangsdaten](https://developer.dhl.com/getting-started/find-your-api-credentials)

Kläre vor einer Freigabe an weitere Nutzer, ob DHL die Anzeige für deinen Anwendungsfall erlaubt. Für Location Finder gelten Einschränkungen zur Anzeige, Weitergabe, Speicherung und Veränderung von Standortdaten. Prüfe für den Postfinder dessen eigene Bedingungen. [DHL Location Finder – Legal Terms](https://developer.dhl.com/api-reference/location-finder-unified)

## 2. Projekt holen und lokal ausprobieren

1. Melde dich mit einem GitHub-Konto an, das Zugriff auf das private Repository hat. Öffne das Repository und wähle **Code → Download ZIP**. Entpacke die Datei und öffne den Ordner im Terminal. Alternativ klonst du das Repository mit dem folgenden Befehl. Alle weiteren Befehle führst du im Projektordner aus. [Repository auf GitHub](https://github.com/ThisIsKamu/DHL-Packstation) · [Git installieren](https://git-scm.com/install) · [Node.js herunterladen](https://nodejs.org/download)

   ```bash
   git clone https://github.com/ThisIsKamu/DHL-Packstation.git packstation
   cd packstation
   ```

   Für den HTTPS-Klon eines privaten Repositorys brauchst du auf diesem Rechner eine GitHub-Anmeldung für Git, etwa über die GitHub CLI. Der ZIP-Download nutzt deine Browser-Anmeldung. [GitHub-Anleitung zur Git-Anmeldung](https://docs.github.com/en/get-started/git-basics/caching-your-github-credentials-in-git)

2. Starte die lokale Vorschau unter Linux oder macOS. Das Skript installiert bei Bedarf die gesperrten npm-Abhängigkeiten und kompiliert TypeScript.

   ```bash
   bash start.sh --ask-key
   ```

3. Gib deinen DHL-API-Key bei der verdeckten Abfrage ein oder drücke für eine Vorschau ohne DHL-Abfragen **Enter**. Öffne [http://127.0.0.1:8090/packstation/](http://127.0.0.1:8090/packstation/). Mit einem Key kannst du eine Station deiner Wahl suchen und abfragen. Mit **Strg+C** stoppst du den Server. Ist der Port belegt, verwende zum Beispiel `PORT=8091 bash start.sh --ask-key` und öffne `http://127.0.0.1:8091/packstation/`.

Der Entwicklungsserver bindet ausschließlich an Loopback und hat keine Browser-Anmeldung. Verwende `127.0.0.1` oder `localhost` mit dem eingestellten Port. Wenn er auf einem entfernten Rechner läuft, kannst du vom eigenen Rechner aus einen SSH-Tunnel mit demselben Port auf beiden Seiten öffnen und dann dieselbe lokale URL aufrufen:

```bash
ssh -L 8090:127.0.0.1:8090 BENUTZER@HOST
```

Verwende für einen öffentlich erreichbaren Dienst die folgende HTTPS-Einrichtung.

### Sprache einstellen

Lege bei Bedarf im Projektordner eine Datei `.env` an. Setze darin `APP_LANGUAGE=de` für Deutsch oder `APP_LANGUAGE=en` für Englisch. Fehlt die Einstellung, startet die App auf Deutsch. Ungültige Werte verhindern den Start. Die Sprache wird beim Start aus der Konfiguration übernommen. Die WebUI bietet keinen Sprachschalter. Stationsnamen und Adressen werden so angezeigt, wie DHL sie liefert.

Starte die lokale Vorschau nach der Änderung erneut mit `bash start.sh --ask-key`. Wenn die Docker-Dienste bereits mit der Sprachfunktion laufen, erstelle die beiden betroffenen Container nach der Änderung neu:

```bash
sudo docker compose up -d --no-deps --force-recreate app web
```

## 3. Eigenen HTTPS-Server einrichten

### Server und Netzwerk vorbereiten

1. Richte einen Linux-Server mit öffentlicher IPv4 und SSH-Zugang ein, zum Beispiel eine Cloud-VM. Reserviere möglichst eine feste IP. Die ausgelieferte Konfiguration arbeitet direkt mit der IPv4-Adresse und benötigt keinen DNS-Namen.
2. Installiere auf Ubuntu Git, Bash, OpenSSL, curl und einen Editor. Installiere danach Docker Engine samt Buildx- und Compose-Plugin aus der offiziellen Docker-Paketquelle. Das Compose-Plugin muss auch per `sudo` verfügbar sein, weil das Einrichtungs-Skript es als Root aufruft. [Offizielle Docker-Installation für Ubuntu](https://docs.docker.com/engine/install/ubuntu/)

   ```bash
   sudo apt update
   sudo apt install git bash curl openssl ca-certificates nano
   ```

   Führe jetzt die verlinkte Docker-Installation aus. Prüfe danach mit `sudo docker version`, `sudo docker compose version` und `sudo docker buildx version`, ob alle Komponenten verfügbar sind.

3. Erlaube eingehend **TCP 80 und 443** in der Cloud-Firewall beziehungsweise am Router und auf dem Host. Beide Ports müssen für Caddy frei sein. Wenn der Host hinter einem Router sitzt, leite beide Ports an ihn weiter. Caddy braucht auch funktionierende DNS-Auflösung und ausgehendes HTTPS zur Zertifizierungsstelle. Prüfe die wirksamen Docker-Firewallregeln. Die internen Backend-Ports brauchen keine öffentliche Freigabe. SSH ist nur der administrative Zugang zum Host. [Docker und Firewallregeln](https://docs.docker.com/engine/network/packet-filtering-firewalls/) · [Let's Encrypt zu Firewallregeln](https://letsencrypt.org/docs/integration-guide/#firewall-configuration)
4. Klone das Projekt auf dem Server wie in Schritt 2 und wechsle in seinen Ordner. Nur vertrauenswürdige Deployment-Administratoren sollen in den Checkout und seine Elternverzeichnisse schreiben können. Die folgenden Docker-Befehle sind mit `sudo` angegeben. Auf einem Host, auf dem dein Konto bereits Docker verwalten darf, kannst du `sudo` bei den Docker-Befehlen weglassen. Der Einrichtungsbefehl unten verwendet Root-Rechte.

### Zugangsdaten verdeckt eingeben und starten

1. Starte die Einrichtung im entpackten oder geklonten Projektordner.

   ```bash
   sudo ./start.sh --setup
   ```

   Falls das Entpackprogramm die Berechtigung zum Ausführen entfernt hat, verwende `sudo bash start.sh --setup`.

2. Gib die öffentliche IPv4 ohne Schema, Port oder Pfad ein. Wähle `de` oder `en` für die Oberfläche und die Antworten des Siri-Servers.
3. Gib den DHL-Schlüssel für Siri und den separaten DHL-Schlüssel für die WebUI ein. Gib einen eigenen Siri-Token mit 43 bis 128 Base64url-Zeichen ein oder drücke **Enter**, damit das Skript einen Token erzeugt. Lege danach ein Web-Passwort mit 12 bis 72 UTF-8-Bytes fest und bestätige es. Das Terminal zeigt Schlüssel, Token und Passwort bei der Eingabe verdeckt an.
4. Das Skript prüft das Format der Zugangsdaten, baut die Docker-Images und speichert die Zugangsdaten. Anschließend startet es die Container. Caddy beantragt beim ersten Start das Zertifikat. Falls die Ausgabe auf ein Problem hinweist, prüfe die Container und das Proxy-Protokoll.

   ```bash
   sudo docker compose ps
   sudo docker compose logs --tail=100 proxy
   ```

5. Führe die [öffentliche HTTPS-Prüfung](#öffentlichen-zugang-prüfen) durch. Der lokale Containerzustand und der Zugriff aus dem Internet sind getrennt zu prüfen. Für Siri kannst du den erzeugten Token später im privaten Serverterminal mit `sudo cat .secrets/shortcut_token` abrufen.

Das Skript schreibt Servereinstellungen in `.env`. Es legt die zwei DHL-Schlüssel, den Siri-Token und den bcrypt-Hash des Web-Passworts getrennt in `.secrets/` ab. Dort sind die Dateien für die benötigten Dienste schreibgeschützt eingebunden. Das Passwort im Klartext bleibt im Passwortmanager des Betreibers. Caddys persistenter Zertifikatsspeicher liegt standardmäßig in `.caddy-data/`. Git und der Docker-Build schließen diese lokalen Dateien aus.

Wenn die Einrichtung nach dem Schreiben der Konfiguration oder beim Build abbricht, behebe die gemeldete Ursache und führe `sudo ./start.sh --setup` erneut aus. Das Skript verwendet eine vorhandene `.env` und vorhandene Secrets weiter. Bei vorhandener Konfiguration für Einzelkonten bindet es auch diese erneut ein. Die Befehle zum Ändern von Zugangsdaten findest du unter [Betrieb und Fehlerbehebung](#betrieb-und-fehlerbehebung).

Wenn deine `.env` bisher nur die Sprache für die lokale Vorschau enthält, ergänze dort zuerst `PACKSTATION_PUBLIC_IP` und `PACKSTATION_CADDY_DATA=./.caddy-data`. Trage für `PACKSTATION_PUBLIC_IP` die tatsächlich erreichbare öffentliche IPv4 ein.

| Einstellung in `.env` | Bedeutung |
| --- | --- |
| `PACKSTATION_PUBLIC_IP` | Öffentliche IPv4 ohne Schema, Port oder Pfad. |
| `PACKSTATION_CADDY_DATA` | Persistenter Zertifikatsspeicher, standardmäßig `./.caddy-data`. |
| `APP_LANGUAGE` | `de` für Deutsch (Standard) oder `en` für Englisch. |
| `PACKSTATION_PROXY_UID`, `PACKSTATION_PROXY_GID` | Optional, standardmäßig jeweils `10001`. Der Caddy-Datenpfad muss zu diesen Werten passen. |

### Öffentlichen Zugang prüfen

Führe die Abfragen aus einem anderen Netz aus, zum Beispiel von einem Rechner am Handy-Hotspot. Ersetze die Beispiel-IP durch deine echte IPv4. Die TLS-Prüfung bleibt bei allen Befehlen eingeschaltet.

```bash
PACKSTATION_IP=203.0.113.10
curl -sS -o /dev/null -w '%{http_code}\n' "https://${PACKSTATION_IP}/packstation/"
curl -sS -o /dev/null -w '%{http_code}\n' "https://${PACKSTATION_IP}/api/packstation"
curl -sS -o /dev/null -w '%{http_code}\n' "https://${PACKSTATION_IP}/"
```

Erwartet werden der Reihe nach `200` für die Loginseite, `401` für die API-Abfrage ohne Token und `404` für die Startseite. Die Prüfung mit Zugangsdaten folgt im Browser und im Kurzbefehl.

Bei einem Upgrade führe `sudo ./start.sh --setup` aus und erstelle den Proxy mit `sudo docker compose up -d --no-deps --force-recreate proxy` neu, damit Caddy die geänderte Datei einliest. Ändere alte Browser-Lesezeichen auf `/packstation/` und melde dich erneut an. `/packstation` leitet automatisch auf `/packstation/` um. Der bisherige Pfad `/web/` liefert `404`. Der Pfad im Siri-Kurzbefehl bleibt gleich.

### Zertifikat und automatische Erneuerung

Der Container `proxy` nimmt HTTPS-Verbindungen an. Die [Caddyfile](deploy/Caddyfile) verwendet die öffentliche IPv4 aus `PACKSTATION_PUBLIC_IP` und fordert bei Let's Encrypt über ACME ein IP-Zertifikat mit dem Profil `shortlived` an. Das Zertifikat ist **160 Stunden** gültig, also knapp sieben Tage. Let's Encrypt prüft die Kontrolle über die IP per HTTP-01 auf TCP 80 oder TLS-ALPN-01 auf TCP 443. Caddy beantwortet die Prüfung automatisch. Ein DNS-Eintrag für die IP ist dafür nicht erforderlich. [Caddy-ACME-Konfiguration](https://caddyserver.com/docs/caddyfile/directives/tls#acme) · [Let's Encrypt zu IP-Zertifikaten](https://letsencrypt.org/2026/01/15/6day-and-ip-general-availability.html) · [ACME-Prüfverfahren](https://letsencrypt.org/docs/challenge-types/)

**Im Betrieb ist für die Erneuerung kein Befehl nötig.** Caddy verwaltet das Zertifikat im laufenden Container, beantragt vor Ablauf ein neues und liefert es nach erfolgreicher Erneuerung bei neuen TLS-Verbindungen aus. Es braucht weder Certbot noch einen Cronjob oder einen Neustart. Der Zeitpunkt kann variieren. Lass den Proxy laufen und halte die Ports auch nach der ersten Ausstellung erreichbar. [Automatisches HTTPS in Caddy](https://caddyserver.com/docs/automatic-https)

Das Host-Verzeichnis aus `PACKSTATION_CADDY_DATA` ist im Proxy unter `/data` eingebunden. Caddy speichert dort Zertifikate, private Schlüssel und ACME-Kontodaten. Verwende bei Container-Updates und Neustarts denselben Pfad mit denselben Zugriffsrechten. Schütze Backups des Verzeichnisses wie Zugangsdaten und lade es nie auf GitHub hoch. [Caddy-Datenverzeichnis](https://caddyserver.com/docs/conventions#data-directory)

Auf Ubuntu kannst du mit `systemctl is-enabled docker` prüfen, ob Docker beim Systemstart startet. Falls der Dienst deaktiviert ist, aktiviere ihn mit `sudo systemctl enable --now docker`. Compose konfiguriert Caddy mit `restart: unless-stopped`. Falls du den Proxy manuell gestoppt hast, starte ihn im Projektordner mit `sudo docker compose up -d proxy`.

#### Zertifikat prüfen und eine Erneuerung nachvollziehen

1. Ersetze auf einem Rechner außerhalb des Servernetzes die Beispiel-IP und prüfe das öffentlich ausgelieferte Zertifikat. OpenSSL überprüft die Vertrauenskette und die IP im Zertifikat. Der Befehl zeigt Aussteller, Seriennummer, Laufzeit und die eingetragenen Adressen.

   ```bash
   PACKSTATION_IP=203.0.113.10
   (
     set -o pipefail
     openssl s_client -connect "${PACKSTATION_IP}:443" \
       -verify_ip "$PACKSTATION_IP" -verify_return_error </dev/null |
       openssl x509 -noout -issuer -serial -dates -ext subjectAltName
   )
   ```

2. Notiere bei der Erstausstellung die Werte `serial` und `notAfter`. Führe den Befehl nach der nächsten Erneuerung erneut aus. Eine neue Seriennummer und ein späteres Ablaufdatum zeigen, dass der Proxy das neue Zertifikat ausliefert.
3. Prüfe auf dem Server regelmäßig die Dienste und bei Bedarf die Proxy-Logs.

   ```bash
   sudo docker compose ps
   sudo docker compose logs --since 24h proxy
   ```

   Der Healthcheck von `app` prüft alle 30 Sekunden die TLS-Verbindung zum Proxy. Er schlägt bei einem ungültigen Zertifikat oder weniger als **36 Stunden Restlaufzeit** fehl. Er prüft zusätzlich, ob die lokale Siri-API Anfragen ohne Token abweist und ob der DHL-Key lesbar und vorhanden ist. Dabei wird keine DHL-Abfrage ausgeführt. Der Healthcheck von `proxy` prüft seinen lokalen Statusendpunkt. Für Benachrichtigungen und eine Prüfung aus dem Internet brauchst du einen externen Monitor.

4. Für eine externe Ablaufprüfung kannst du die bereits gesetzte `PACKSTATION_IP` verwenden. Der folgende Befehl liefert einen Fehlerstatus, wenn die TLS-Prüfung fehlschlägt oder das Zertifikat innerhalb der nächsten 36 Stunden abläuft.

   ```bash
   (
     set -o pipefail
     openssl s_client -connect "${PACKSTATION_IP}:443" \
       -verify_ip "$PACKSTATION_IP" -verify_return_error </dev/null |
       openssl x509 -noout -checkend 129600
   )
   ```

#### Wenn Ausstellung oder Erneuerung fehlschlägt

1. Prüfe auf dem Server den Zustand, die letzten Logmeldungen sowie die Portbelegung.

   ```bash
   sudo docker compose ps
   sudo docker compose logs --tail=150 proxy
   sudo docker compose logs --tail=80 app
   sudo docker inspect --format '{{range .State.Health.Log}}{{println .End .ExitCode .Output}}{{end}}' \
     "$(sudo docker compose ps -q app)"
   sudo ss -lntp '( sport = :80 or sport = :443 )'
   date -u
   ```

2. Prüfe, ob `PACKSTATION_PUBLIC_IP` in `.env` mit der tatsächlich erreichbaren öffentlichen IPv4 übereinstimmt. Prüfe Portfreigaben, Weiterleitungen, DNS-Auflösung, ausgehendes HTTPS und die Systemzeit. Bei Schreibfehlern kontrolliere für den Standardpfad die Rechte mit `sudo stat -c '%u:%g %a %n' .caddy-data`. Erwartet werden standardmäßig `10001:10001` und Modus `700`. Der `docker inspect`-Befehl aus Schritt 1 zeigt die Healthcheck-Ausgabe, sofern der Container `app` läuft.
3. Nach einer reinen Netzwerkreparatur lass Caddy weiterlaufen. Er versucht fehlgeschlagene ACME-Vorgänge erneut. Behalte `/data` und vermeide wiederholte Neustarts oder erzwungene Neuausstellungen. Let's Encrypt begrenzt fehlgeschlagene Prüfungen und neue Ausstellungen. [Caddy zu ACME-Wiederholungen](https://caddyserver.com/docs/automatic-https#errors) · [Let's Encrypt zu Ausstellungsgrenzen](https://letsencrypt.org/docs/rate-limits/)
4. Wenn du **Caddyfile oder Proxy-Einstellungen geändert** hast, prüfe erneut die Konfiguration und erstelle nur den Proxy neu. In dieser Konfiguration ist Caddys Admin-API abgeschaltet. Der Proxy-Wechsel unterbricht HTTPS kurz.

   ```bash
   sudo docker compose config --quiet
   sudo docker compose run --build --rm --no-deps proxy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
   sudo docker compose up -d --no-deps --force-recreate proxy
   sudo docker compose logs --follow --tail=100 proxy
   ```

   Wenn sich die **öffentliche IPv4** geändert hat, aktualisiere zusätzlich zuerst `PACKSTATION_PUBLIC_IP` und die Portweiterleitungen. Prüfe die Konfiguration wie oben und starte alle betroffenen Dienste mit `sudo docker compose up -d`, damit auch die WebUI und der Siri-Healthcheck die neue Adresse übernehmen. Passe danach die Adresse im Browser und im Siri-Kurzbefehl an und wiederhole die HTTPS-Prüfung.

## 4. Browser verwenden

1. Öffne `https://DEINE-IP/packstation/` und melde dich als `packstation` mit deinem gewählten Web-Passwort an.
2. Gib einen Ort oder eine PLZ ein. Ortsvorschläge erscheinen ab zwei Buchstaben. Wähle einen Ort aus, um die zugehörigen Stationen zu laden. Bei PLZ und Stationsnummer funktionieren die Vorschläge ab der ersten Ziffer. Mit den Pfeiltasten und **Enter** kannst du sie auch per Tastatur übernehmen.
3. Prüfe die freien Fächer nach Größe. Das Ergebnis zeigt das Datenalter und die genaue DHL-Meldezeit oder **Meldezeit unbekannt**. Über **Verfügbarkeit aktualisieren** kannst du erneut abfragen. Wenn DHL Koordinaten meldet, kannst du unter der typischen Auslastung **Karte von OpenStreetMap laden** wählen. Die Karte zeigt einen Stationsmarker. Die kompakten Links **Apple Karten** und **Google Maps** sind unter der Adresse direkt sichtbar.
4. Speichere bei Bedarf Favoriten und benenne sie im Browser. Sie stehen unterhalb des Suchbereichs. Über **Favoriten prüfen** kannst du bis zu zehn in einem Durchlauf abfragen. Füge zwei bis drei Stationen mit **Zum Vergleich hinzufügen** hinzu und starte **Verfügbarkeit vergleichen**.

Die Oberfläche übernimmt beim ersten Öffnen den Systemmodus. Eine manuelle Wahl über **Hellmodus** oder **Dunkelmodus** speichert der Browser. Der Webdienst ordnet öffentliche IP-Adressen festen Gruppen zu. Nach drei Fehlversuchen innerhalb von fünf Minuten gilt eine fünfminütige Sperre für die jeweilige Gruppe. Geräte mit derselben öffentlichen IP teilen das Limit. Auch unterschiedliche IP-Adressen können in derselben Gruppe landen. Pro IPv4-/24- oder IPv6-/64-Netz läuft jeweils höchstens eine Passwortprüfung gleichzeitig. Zusätzlich begrenzt der Dienst Anmeldeversuche über alle IP-Adressen hinweg und gibt bei Auslastung eine kurze Wartezeit zurück. Über **Abmelden** wird die Sitzung sofort beendet. Sie läuft außerdem nach zwölf Stunden oder bei einem Neustart des Webdienstes ab.

Der Webdienst hält bis zu 128 aktive Browser-Sitzungen. Bei voller Belegung können bestehende Sitzungen erneuert werden. Neue Sitzungen sind wieder möglich, sobald sich jemand abmeldet oder eine Sitzung abläuft.

Nach einem fehlgeschlagenen Anmeldeversuch zeigt das Formular die verbleibenden Versuche. Während der Sperre zählt ein Timer herunter und gibt danach die Anmeldung wieder frei. Bei längerer Wartezeit zeigen An- und Abmeldung einen Ladehinweis. Seitenwechsel blenden sanft über, sofern der Browser das unterstützt und im System keine reduzierte Bewegung eingestellt ist.

## 5. Siri einrichten

### Vorlage auf dem Mac signieren

Lade die unsignierte Vorlage für deine Sprache auf den Mac in **Downloads**. Verwende auf GitHub den Datei-Download, damit du die eigentliche `.shortcut`-Datei erhältst.

- Deutsch: [Wie viele Fächer sind noch frei.shortcut](shortcuts/Wie%20viele%20F%C3%A4cher%20sind%20noch%20frei.shortcut)
- Englisch: [How many lockers are still free.shortcut](shortcuts/How%20many%20lockers%20are%20still%20free.shortcut)

Öffne auf dem Mac **Terminal**. Wenn die Datei unter ihrem Originalnamen in **Downloads** liegt, führe den passenden Befehlsblock aus.

**Deutsch**

```bash
shortcuts sign --mode anyone --input "$HOME/Downloads/Wie viele Fächer sind noch frei.shortcut" --output "$HOME/Downloads/Wie viele Fächer sind noch frei.private.shortcut"
open "$HOME/Downloads/Wie viele Fächer sind noch frei.private.shortcut"
```

**Englisch**

```bash
shortcuts sign --mode anyone --input "$HOME/Downloads/How many lockers are still free.shortcut" --output "$HOME/Downloads/How many lockers are still free.private.shortcut"
open "$HOME/Downloads/How many lockers are still free.private.shortcut"
```

Bestätige den Import in der App **Kurzbefehle**. Apple erhält beim Signieren eine Kopie zur Validierung. Signiere daher die unveränderte Vorlage und trage den Token erst nach dem Import ein. `--mode anyone` erlaubt den Import der signierten Vorlage. Der Zugriff auf die API erfordert weiterhin deinen Token. [Apple-Anleitung zu `shortcuts sign`](https://support.apple.com/en-hk/guide/shortcuts-mac/-apd455c82f02/mac)

Das Kommando gehört zur App Kurzbefehle auf macOS. Unter Windows kannst du die Datei herunterladen und weitergeben. Wenn du nur Windows und iPhone hast, lass die unveränderte Vorlage auf einem Mac signieren. Die signierte Vorlage kannst du anschließend auf dem iPhone öffnen und hinzufügen.

### Server und Token eintragen

1. Öffne den importierten Kurzbefehl im Editor. Ersetze in der **ersten Text-Aktion** den Platzhalter `https://packstation.invalid` durch die HTTPS-Basisadresse deines Servers, bevor du deinen Token einträgst. Verwende weder `/packstation/` noch einen abschließenden Schrägstrich.
2. Füge in die **zweite Text-Aktion** den reinen Siri-Token ein. Es ist der beim Setup erzeugte Wert und entspricht der aktiven Datei `.secrets/shortcut_token`. Wenn du ihn als Betreiber noch brauchst, kannst du ihn in einem privaten Serverterminal mit `sudo cat .secrets/shortcut_token` anzeigen. In die Text-Aktion gehört nur der Token. Der Kurzbefehl setzt daraus selbst den Header `Authorization: Bearer …` zusammen.
3. Der importierte Kurzbefehl heißt je nach Vorlage **Wie viele Fächer sind noch frei** oder **How many lockers are still free**. Wenn du ihn am Mac bearbeitet hast, aktiviere bei Bedarf die iCloud-Synchronisierung für Kurzbefehle und verwende auf Mac und iPhone denselben Apple Account. Prüfe, ob der Kurzbefehl am iPhone in der App sichtbar ist. Alternativ überträgst du die signierte Vorlage und konfigurierst sie direkt auf dem iPhone. [Apple-Anleitung zur Synchronisierung](https://support.apple.com/guide/shortcuts-mac/sync-shortcuts-apdb3a4240b0/mac)

### Erste Abfrage und Siri testen

1. Starte den importierten Kurzbefehl in der Kurzbefehle-App und erlaube den Zugriff auf deine Serveradresse.
2. Gib einen Ort deiner Wahl ein. Die Auswahlliste zeigt Stationsnummer und Straße. Wähle für den ersten Test zwei Packstationen und bestätige die Auswahl.
3. Prüfe, ob die Ausgabe eine Zeile pro Station und **genau eine Meldezeit am Ende** enthält. So sieht die Ausgabe mit Testdaten aus.

   ```text
   Freie Fächer
   Packstation 007: S: 1 M: 0 L: 2 XL: 0
   Packstation 112: S: 3 M: 1 L: 0 XL: 1
   Vor 8 Minuten gemeldet.
   ```

   Bei mehreren Stationen berechnet der Server die Zeitangabe aus dem ältesten verfügbaren DHL-Meldezeitpunkt. Die Ausgabe kann je nach Datenalter auch „Gerade gemeldet“, Stunden oder Tage anzeigen. Fehlt für alle Stationen eine gültige Zeitangabe, steht am Ende „Meldezeit unbekannt“.

Wenn die Abfrage funktioniert, sage **„Hey Siri, Wie viele Fächer sind noch frei“** oder **„Hey Siri, How many lockers are still free“** und nenne auf Siris Rückfrage den Ort. Siri startet den Kurzbefehl über den Namen der importierten Vorlage. Teste den Ablauf auch einmal über Mobilfunk. [Apple-Anleitung zum Starten mit Siri](https://support.apple.com/de-de/guide/shortcuts/apd07c25bb38/ios)

### Bereits installierten Kurzbefehl aktualisieren

Beide Vorlagen verwenden dieselbe API und denselben Siri-Token. Die vom Server erzeugten Antworttexte folgen `APP_LANGUAGE`. Für eine durchgehend englische Ausgabe installiere die englische Vorlage und setze auf dem Server `APP_LANGUAGE=en`. Dein installierter Kurzbefehl funktioniert nach einem Sprachwechsel weiter. Sein Name und die im Kurzbefehl hinterlegten Dialogtexte folgen der importierten Vorlage.

Prüfe im Editor die URL für die Fachzahlen. Steht dort `ansicht=uebersicht`, übernimmt dein Kurzbefehl Änderungen am Schlusssatz direkt vom Server. Du brauchst für solche Textänderungen keine neue Signatur und keinen neuen Import.

Steht dort `ansicht=zeile`, verwendet der Kurzbefehl die ältere Einzelabfrage und zeigt weiterhin Datum und Uhrzeit pro Station. Für die neue Sammelausgabe aktualisiere zuerst den Servercode. Baue im Projektordner mit `sudo docker compose build app` das gemeinsame Image und starte beide Dienste mit `sudo docker compose up -d --no-deps app web`. Beim Neustart des Webdienstes laufen bestehende Browsersitzungen ab. Signiere und importiere danach die aktuelle Vorlage und trage Serveradresse und Siri-Token erneut ein.

Teile nur die unveränderte oder die signierte Vorlage ohne eingetragenen Token. Ein fertig eingerichteter Kurzbefehl enthält deinen API-Zugang.

## Wie Packstation technisch funktioniert

1. Der Browser öffnet `/packstation/` am Caddy-Proxy. Caddy beendet TLS und leitet die Anfrage ohne das Präfix intern an `web:8090` weiter. Der TypeScript-Webdienst liefert die Loginseite, verwaltet Sitzungen im Arbeitsspeicher und sendet nach erfolgreichem Login die WebUI. Der Sitzungscookie ist auf den WebUI-Pfad begrenzt. Browseranfragen an die Suche führen über dieselbe HTTPS-Adresse.
2. Siri sendet `GET /api/packstation` mit einem Bearer-Token an dieselbe IPv4. Caddy leitet diesen Endpunkt intern an `app:8080` weiter. Der Siri-Dienst prüft den Token, sucht Stationen oder fasst die Fachzahlen zusammen und gibt JSON für den Kurzbefehl zurück.
3. Die beiden Node.js-Dienste nutzen getrennte Docker-Netze und DHL-Schlüssel. Nur Caddy veröffentlicht Ports auf dem Host. DHL-Abfragen kommen vom jeweiligen Serverdienst. Packstation braucht keine Datenbank, und Favoriten bleiben im Browserprofil.

## Datenquellen und Bedeutung der Werte

- **PLZ und Gemeinde** kommen aus OpenPLZ. Wenn die PLZ-Suche ausfällt, kannst du eine vollständige PLZ und die bekannte Stationsnummer manuell abfragen. [OpenPLZ für Deutschland](https://www.openplzapi.org/de/germany/)
- **Stationsadresse, Koordinaten und typische Wochenauslastung** kommen aus DHL Location Finder – Unified. Der Server sendet den Schlüssel im Header `DHL-API-Key`. Für Vorschläge sucht er deutsche Packstationen mit Abholung für registrierte Kunden. Eine konkrete Station prüft er anhand der PLZ und Packstationsnummer (`keywordId`). Falls nötig, lädt er die Wochentagswerte über den Standort-Detailabruf nach. Die App speichert keine abgerufenen Standortdaten dauerhaft. Das Kontingent deines Zugangs siehst du im DHL-Portal unter **My Apps**. Bei Überschreitung meldet DHL HTTP `429`. [DHL Location Finder – Unified](https://developer.dhl.com/api-reference/location-finder-unified) · [DHL zu API-Kontingenten](https://developer.dhl.com/getting-started/get-a-higher-rate-limit)
- **Freie Fächer** stammen aus einer undokumentierten DHL-Postfinder-Schnittstelle. Eine gemeldete `0` steht für null freie Fächer. „Keine Angabe“ bedeutet, dass DHL für diese Größe keinen Wert geliefert hat. Die Werte können sich seit dem angezeigten Meldezeitpunkt geändert haben.
- **Karten und Favoriten:** Erst wenn du die eingebettete Karte ausdrücklich lädst, erhält OpenStreetMap die Stationskoordinaten und die IP-Adresse des Browsers. Die Routenlinks geben die Stationsadresse beim Öffnen an den gewählten Kartendienst weiter. Favoriten und ihre Namen bleiben lokal im Browserprofil gespeichert. Die App zeigt für jedes benannte Konto eine eigene Liste. Favoriten aus dem gemeinsamen Zugang bleiben dort verfügbar. Wer Zugriff auf dasselbe Browserprofil hat, kann dessen lokalen Speicher weiterhin einsehen.

## Betrieb und Fehlerbehebung

Der Browserdienst nimmt bis zu 120 Suchanfragen pro 60-Sekunden-Fenster über alle Sitzungen hinweg an. Siri nimmt bis zu 30 Suchanfragen pro Fenster an und meldet eine ausgelastete Suche im bisherigen Kurzbefehlsformat. Eine Anfrage kann mehrere Abfragen beim Anbieter auslösen.

- **Anmeldeereignisse überwachen:** `docker compose logs web` enthält `packstation_auth`-Ereignisse für Erfolg, Fehlversuch, Sperre und Abmeldung. Richte einen Alarm für ungewöhnlich viele Fehlversuche ein.
- **Einzelne Browserkonten:** Erzeuge für jedes Konto einen eigenen bcrypt-Hash mit Caddy und verwende für alle Konten in derselben Datei denselben Kostenfaktor. Lege `.secrets/web-accounts/accounts.json` als JSON-Objekt mit Benutzernamen als Schlüsseln und bcrypt-Hashes als Werten an. Verwende höchstens 128 Konten und Namen mit 1–64 ASCII-Buchstaben, Ziffern, Punkten, Unterstrichen oder Bindestrichen. Setze für das Verzeichnis Modus `0700` und für die Datei `0400`, jeweils mit Eigentümer `10001:10001`. Aktiviere den Modus nach dem Build mit `sudo docker compose -f compose.yaml -f deploy/compose.accounts.yaml up -d --no-deps web`. Verwende diese Compose-Dateien auch bei späteren Neuerstellungen des Webdienstes. Bei der Aktivierung enden bisherige Sitzungen. Pro Konto sind bis zu acht Sitzungen gleichzeitig möglich. Eine weitere Anmeldung ersetzt die älteste Sitzung desselben Kontos. Für einen Widerruf entferne den Eintrag und ersetze die Datei atomar aus demselben Verzeichnis. Das beendet die betroffenen Sitzungen bei der nächsten Anfrage. Erzeuge für ein erneut eingerichtetes Konto einen neuen Hash. Ein leeres JSON-Objekt sperrt alle Browserkonten.
- **Web-Passwort ändern:** Erzeuge mit `sudo docker compose exec proxy caddy hash-password --algorithm bcrypt` einen neuen Hash. Ersetze damit `.secrets/web_password_hash` mit Eigentümer `10001:10001` und Modus `0400`. Erstelle den Webdienst mit `sudo docker compose up -d --force-recreate web` neu. Dadurch laufen bestehende Browsersitzungen ab.
- **Siri meldet einen Zugriffsfehler:** Prüfe den Header `Authorization: Bearer …` und den aktiven Token aus `.secrets/shortcut_token` in der zweiten Text-Aktion. Der Siri-Dienst liest den Token beim Start ein. Für einen Schlüsseltausch ersetze `.secrets/shortcut_token` mit Eigentümer `10001:10001` und Modus `0400`, führe `docker compose up -d --force-recreate app` aus und verteile den aktualisierten Kurzbefehl.
- **Siri startet nicht oder zeigt keine Ausgabe:** Starte zuerst in der Kurzbefehle-App. Prüfe dort die HTTPS-Adresse in der ersten Text-Aktion, erlaube den Zugriff auf den Server und bestätige die Stationsauswahl. Funktioniert der manuelle Lauf, rufe den exakt hinterlegten Namen mit Siri auf.
- **HTTPS startet nicht oder das Zertifikat läuft ab:** Folge den [Schritten zur ACME-Fehlerbehebung](#wenn-ausstellung-oder-erneuerung-fehlschlägt).
- **Ein Dienst meldet `unhealthy`:** Prüfe mit `docker compose ps` und `docker compose logs web app proxy`, welcher Dienst betroffen ist. Die internen Prüfungen bestätigen die Bereitschaft der Dienste. Für die öffentliche HTTPS-Verbindung verwende zusätzlich die [öffentlichen HTTPS-Prüfungen](#öffentlichen-zugang-prüfen).
- **Container-Sicherheitsupdates:** Baue mit `sudo docker compose build --no-cache app proxy` beide Images neu. Der Build übernimmt die verfügbaren Debian- und Alpine-Paketupdates. Starte die Dienste mit `sudo docker compose up -d app web proxy` neu. Nutze bei Einzelkonten auch hier beide Compose-Dateien.
- **Zertifikatserneuerung überwachen:** Lass den Containerzustand von `app` und die öffentliche Zertifikatsrestlaufzeit überwachen. Alarmiere spätestens bei weniger als 36 Stunden Restlaufzeit. Die erfolgreiche Prüfung gibt die gemessene Restlaufzeit aus. Bei wiederholten ARI-Meldungen vergleiche die Restlaufzeit und die letzten erfolgreichen Erneuerungen in `docker compose logs proxy`. Bei `no route to host` prüfe die ausgehende IPv4-Route und Firewall-Regeln für HTTPS zur Zertifizierungsstelle.
- **Ausgelastete Suche:** Siri verarbeitet dienstweit eine Anbietersuche gleichzeitig. Sobald die API eine ausgelastete Suche meldet, starte sie erneut, wenn die laufende Suche fertig ist. Browser und Siri geben Anbieterabfragen ein gemeinsames Zeitbudget von 15 Sekunden. Node.js bricht Anbieteranfragen einschließlich des Lesens der Antwort ab, wenn das verbleibende Zeitbudget erreicht ist. Der Browserdienst lässt bis zu 60 Suchanfragen pro Sitzung und Minute sowie acht gleichzeitige Anbietersuchen zu. Für Anmeldung und Bereitschaftsprüfung bleibt dadurch Kapazität frei.
- **Fachzahlen fehlen:** Teste eine zweite Station. Prüfe bei Anbieterfehlern die Browser-Logs mit `docker compose logs web` oder die Siri-Logs mit `docker compose logs app`. Achte auf gehäufte `401`- und `5xx`-Antworten sowie Kontingentfehler.
- **Öffentlichen Zugriff abschalten:** Führe `docker compose stop proxy` aus.

## Entwicklung und Tests

```text
.
├── src/         TypeScript für Node.js und Browser, HTML und CSS
├── tests/       Regressionstests mit simulierten Anbietern
├── deploy/      Dockerfile und Caddy-Konfiguration
├── shortcuts/   Siri-Vorlage mit Platzhaltern
├── compose.yaml
└── start.sh
```

Die Tests verwenden simulierte Anbieterantworten und lokale HTTP-Server auf Loopback. Node.js ab 22.18 und npm werden benötigt.

| Befehl | Aufgabe |
| --- | --- |
| `npm ci` | Abhängigkeiten aus der Lockdatei installieren. |
| `npm run build` | Server- und Browser-TypeScript nach `dist/` kompilieren. |
| `npm test` | Den Build und alle Tests ausführen. |

```bash
npm ci
npm test
```

## Lizenz und Bildherkunft

Der Projektcode, die Dokumentation und die Siri-Vorlage stehen unter der [MIT-Lizenz](LICENSE).

Die beiden Titelbilder in `src/packstation-hero.webp` und `src/packstation-hero-light.webp` wurden mit OpenAI für dieses Projekt erzeugt. Das Nachtmotiv entstand aus einer Textbeschreibung. Für das Tagmotiv diente ausschließlich das zuvor erzeugte Nachtmotiv als Bildvorlage. Die Titelbilder sind von der MIT-Lizenz ausgenommen. Für externe Dienste und deren Inhalte gelten die jeweiligen Nutzungsbedingungen.

---

<a name="english"></a>

# Check Packstation availability

Packstation prüfen is an independent, unofficial project. The web interface shows how many compartments are free in each size, when DHL reported the data and the typical occupancy by day of the week. You can also run the same check with Siri on your iPhone. This guide takes you from downloading the project to your first check.

| Goal | What you need |
| --- | --- |
| Try the web interface locally | A computer with Git, Bash, Node.js 22.18 or newer, and npm. For live station queries, get the DHL API key in step 1. |
| Host the web interface and Siri API | A Linux server with a public IPv4 address, administrative access, Git, Bash, OpenSSL, Docker Engine, Buildx and Docker Compose v2. You also need two DHL keys, a web password you choose and a Siri token you generate. |
| Use the Siri shortcut | An iPhone with Apple Shortcuts and access to the HTTPS server. Use a Mac with the Shortcuts app to sign the supplied template. |

If someone has already set up the service for you, skip to [Use the web interface](#4-use-the-web-interface) or [Set up Siri](#5-set-up-siri). Ask the operator for the HTTPS address and either the web password or the Siri token, depending on how you plan to connect.

## 1. Get a DHL API key

1. Create an account in the DHL API Developer Portal and sign in. [Get started with the DHL Developer Portal](https://developer.dhl.com/getting-started?language_content_entity=en)
2. Open **Location Finder – Unified** and request API access. If DHL opens the app creation dialog, choose an app name, add **Location Finder – Unified** and create the app. Follow the request form if the portal asks for more information. [API overview](https://developer.dhl.com/api-reference/location-finder-unified) · [DHL guide to requesting access](https://developer.dhl.com/getting-started/request-access-to-an-api)
3. Open your app under **My Apps**. Check the API status and copy the API key from the app details once access has been approved. For an HTTPS deployment, set up separate keys for the web interface and Siri. Check the quota for each key in the portal. One key is enough for local testing. [DHL guide with screenshots](https://developer.dhl.com/sites/default/files/2022-03/202203_Location%20Finder%20-%20Unified%20External%20Guide%20%28English%29.pdf)

Each credential has a specific purpose.

| Credential | Source and use |
| --- | --- |
| DHL API key for Siri | From **My Apps**. The `app` service uses it for DHL queries. |
| Separate DHL API key for the web interface | From **My Apps**. The `web` service uses it for DHL queries. |
| Web password | Set by the operator. You use it to sign in through the browser. |
| Siri token | Set by the operator or generated by the setup script. The shortcut uses it to access your server. |

If DHL also shows an API Secret under **My Apps**, Packstation does not use that field. The application uses the two values labelled **API Key**. [DHL guide to API credentials](https://developer.dhl.com/getting-started/find-your-api-credentials)

Before giving other users access, check with DHL whether your intended use is permitted. Location Finder places restrictions on displaying, sharing, storing and modifying location data. Check the terms that apply to Postfinder separately. [DHL Location Finder – Legal Terms](https://developer.dhl.com/api-reference/location-finder-unified)

## 2. Download and try the project locally

1. Sign in with a GitHub account that has access to the private repository. Open the repository and choose **Code → Download ZIP**. Extract the archive and open the folder in a terminal. Alternatively, clone the repository with the command below. Run the remaining commands from the project directory. [Repository on GitHub](https://github.com/ThisIsKamu/DHL-Packstation) · [Install Git](https://git-scm.com/install) · [Download Node.js](https://nodejs.org/download)

   ```bash
   git clone https://github.com/ThisIsKamu/DHL-Packstation.git packstation
   cd packstation
   ```

   Cloning a private repository over HTTPS requires GitHub authentication for Git on that computer, for example through GitHub CLI. The ZIP download uses your browser sign-in. [GitHub guide to authenticating Git](https://docs.github.com/en/get-started/git-basics/caching-your-github-credentials-in-git)

2. Start the local preview on Linux or macOS. The script installs locked npm dependencies as needed and compiles TypeScript.

   ```bash
   bash start.sh --ask-key
   ```

3. Enter your DHL API key at the hidden prompt or press **Enter** to preview the interface without querying DHL. Open [http://127.0.0.1:8090/packstation/](http://127.0.0.1:8090/packstation/). With a key, you can search for a Packstation and check its availability. Press **Ctrl+C** to stop the server. If the port is already in use, run `PORT=8091 bash start.sh --ask-key`, for example, and open `http://127.0.0.1:8091/packstation/`.

The development server binds exclusively to loopback and has no browser sign-in. Use `127.0.0.1` or `localhost` with the configured port. If the server runs on a remote machine, open an SSH tunnel from your computer using the same port at both ends, then open the same local URL.

```bash
ssh -L 8090:127.0.0.1:8090 USER@HOST
```

For a publicly reachable service, use the HTTPS setup below.

### Set the language

Create a `.env` file in the project directory if needed. Set `APP_LANGUAGE=de` for German or `APP_LANGUAGE=en` for English. German is the default when the setting is omitted. An invalid value prevents startup. The app reads the setting at startup. The web interface has no language switch. Station names and addresses appear as DHL supplies them.

After changing the setting, restart the local preview with `bash start.sh --ask-key`. If your Docker services already run a version that supports language selection, recreate the two affected containers after the change.

```bash
sudo docker compose up -d --no-deps --force-recreate app web
```

## 3. Set up your own HTTPS server

### Prepare the server and network

1. Set up a Linux server, such as a cloud VM, with a public IPv4 address and SSH access. Reserve a static IP if possible. The supplied configuration uses the IPv4 address directly and does not require a DNS name.
2. On Ubuntu, install Git, Bash, OpenSSL, curl and an editor. Then install Docker Engine with the Buildx and Compose plugins from Docker's official package repository. The Compose plugin must also be available through `sudo` because the setup script runs it as root. [Official Docker installation instructions for Ubuntu](https://docs.docker.com/engine/install/ubuntu/)

   ```bash
   sudo apt update
   sudo apt install git bash curl openssl ca-certificates nano
   ```

   Follow the linked Docker installation instructions. Then check that all components are available with `sudo docker version`, `sudo docker compose version` and `sudo docker buildx version`.

3. Allow inbound traffic on **TCP ports 80 and 443** in your cloud firewall or router and on the host. Both ports must be available for Caddy. If the host is behind a router, forward both ports to it. Caddy also needs working DNS resolution and outbound HTTPS access to the certificate authority. Check the effective Docker firewall rules. The internal backend ports can stay private. SSH provides administrative access to the host. [Docker and firewall rules](https://docs.docker.com/engine/network/packet-filtering-firewalls/) · [Let's Encrypt firewall guidance](https://letsencrypt.org/docs/integration-guide/#firewall-configuration)
4. Clone the project on the server as shown in step 2 and change into the project directory. Allow only trusted deployment administrators to write to the checkout and its parent directories. The Docker commands below use `sudo`. If your account already has permission to manage Docker on the host, you can omit `sudo` from those commands. The setup command below uses root privileges.

### Enter credentials privately and start the services

1. Run setup in the extracted or cloned project folder.

   ```bash
   sudo ./start.sh --setup
   ```

   If the archive tool dropped the executable permission, run `sudo bash start.sh --setup`. The setup prompts are in German.

2. Enter the public IPv4 address without a scheme, port or path. Select `de` or `en` for the interface and the Siri server responses.
3. Enter the DHL key for Siri and the separate DHL key for the web interface. Enter your own Siri token of 43 to 128 Base64url characters or press **Enter** to generate one. Then set and confirm a web password of 12 to 72 UTF-8 bytes. The terminal hides the keys, token and password as you type.
4. The script validates the credential formats, builds the Docker images and saves the credentials. It then starts the containers. Caddy requests the certificate on first startup. If setup reports a problem, check the container status and the proxy log.

   ```bash
   sudo docker compose ps
   sudo docker compose logs --tail=100 proxy
   ```

5. [Check public HTTPS access](#check-public-access). Verify container health and access from the internet separately. For Siri, you can retrieve the generated token later in a private server terminal with `sudo cat .secrets/shortcut_token`.

The script writes server settings to `.env`. It stores the two DHL keys, the Siri token and the web password’s bcrypt hash as separate files in `.secrets/`. Each service mounts the files it needs read-only. Keep the original web password in your password manager. Caddy stores its certificate data in `.caddy-data/` by default. Git and the Docker build exclude these local files.

If setup stops after saving the configuration or while building an image, address the reported error and run `sudo ./start.sh --setup` again. The script reuses an existing `.env` and existing secrets. If individual accounts are already configured, it includes that configuration again. See [Operation and troubleshooting](#operation-and-troubleshooting) for credential changes.

If your `.env` currently contains only the language for the local preview, first add `PACKSTATION_PUBLIC_IP` and `PACKSTATION_CADDY_DATA=./.caddy-data`. Set `PACKSTATION_PUBLIC_IP` to your reachable public IPv4 address.

| Setting in `.env` | Purpose |
| --- | --- |
| `PACKSTATION_PUBLIC_IP` | Public IPv4 address without a scheme, port or path. |
| `PACKSTATION_CADDY_DATA` | Persistent certificate storage, default `./.caddy-data`. |
| `APP_LANGUAGE` | `de` for German (default) or `en` for English. |
| `PACKSTATION_PROXY_UID`, `PACKSTATION_PROXY_GID` | Optional, both default to `10001`. Caddy’s data directory must match these values. |

### Check public access

Run these requests from another network, such as a computer connected to your phone's hotspot. Replace the example IP with your actual IPv4 address. All commands keep TLS verification enabled.

```bash
PACKSTATION_IP=203.0.113.10
curl -sS -o /dev/null -w '%{http_code}\n' "https://${PACKSTATION_IP}/packstation/"
curl -sS -o /dev/null -w '%{http_code}\n' "https://${PACKSTATION_IP}/api/packstation"
curl -sS -o /dev/null -w '%{http_code}\n' "https://${PACKSTATION_IP}/"
```

Expect `200` for the login page, `401` for the API request without a token and `404` for the root URL, in that order. Test authenticated access in the browser and the shortcut next.

When upgrading, run `sudo ./start.sh --setup` and recreate the proxy with `sudo docker compose up -d --no-deps --force-recreate proxy` so Caddy reads the updated file. Update old browser bookmarks to `/packstation/` and sign in again. `/packstation` redirects to `/packstation/`. The former `/web/` path returns `404`. The Siri shortcut keeps its existing API path.

### Certificate and automatic renewal

The `proxy` container accepts HTTPS connections. The [Caddyfile](deploy/Caddyfile) uses the public IPv4 address from `PACKSTATION_PUBLIC_IP` and requests an IP address certificate from Let's Encrypt via ACME using the `shortlived` profile. The certificate is valid for **160 hours**, just under seven days. Let's Encrypt verifies control of the IP address via HTTP-01 on TCP port 80 or TLS-ALPN-01 on TCP port 443. Caddy responds automatically. No DNS record for the IP address is required. [Caddy ACME configuration](https://caddyserver.com/docs/caddyfile/directives/tls#acme) · [Let's Encrypt IP address certificates](https://letsencrypt.org/2026/01/15/6day-and-ip-general-availability.html) · [ACME challenge types](https://letsencrypt.org/docs/challenge-types/)

**Renewal runs automatically.** Caddy manages the certificate in the running container, requests a new one before expiry and serves it on new TLS connections once renewal succeeds. Certbot, a cron job and a restart are unnecessary. The timing can vary. Keep the proxy running and the ports reachable after initial issuance. [Automatic HTTPS in Caddy](https://caddyserver.com/docs/automatic-https)

The host directory from `PACKSTATION_CADDY_DATA` is mounted at `/data` in the proxy. Caddy stores certificates, private keys and ACME account data there. Keep the same path and permissions across container updates and restarts. Protect backups of that directory like credentials and keep them off GitHub. [Caddy data directory](https://caddyserver.com/docs/conventions#data-directory)

On Ubuntu, use `systemctl is-enabled docker` to check whether Docker starts at boot. If it is disabled, enable it with `sudo systemctl enable --now docker`. Compose configures Caddy with `restart: unless-stopped`. If you stopped the proxy manually, use `sudo docker compose up -d proxy` from the project directory to start it.

#### Check the certificate and confirm renewal

1. On a computer outside your server network, replace the example IP and check the certificate served publicly. OpenSSL verifies the trust chain and the IP address in the certificate. The command shows the issuer, serial number, validity period and listed addresses.

   ```bash
   PACKSTATION_IP=203.0.113.10
   (
     set -o pipefail
     openssl s_client -connect "${PACKSTATION_IP}:443" \
       -verify_ip "$PACKSTATION_IP" -verify_return_error </dev/null |
       openssl x509 -noout -issuer -serial -dates -ext subjectAltName
   )
   ```

2. Record the `serial` and `notAfter` values after initial issuance. Run the command again after renewal. A new serial number and a later expiry date confirm the proxy is serving the new certificate.
3. Check the services regularly on the server and inspect the proxy logs as needed.

   ```bash
   sudo docker compose ps
   sudo docker compose logs --since 24h proxy
   ```

   The `app` health check verifies the TLS connection to the proxy every 30 seconds. It fails if the certificate is invalid or has less than **36 hours remaining**. It also checks that the local Siri API rejects requests without a token and that the DHL key is present and readable. It makes no request to DHL. The `proxy` health check verifies its local status endpoint. For notifications and checks from the internet, use an external monitor.

4. To check expiry externally, use the already configured `PACKSTATION_IP`. The following command returns an error status if TLS verification fails or the certificate expires within the next 36 hours.

   ```bash
   (
     set -o pipefail
     openssl s_client -connect "${PACKSTATION_IP}:443" \
       -verify_ip "$PACKSTATION_IP" -verify_return_error </dev/null |
       openssl x509 -noout -checkend 129600
   )
   ```

#### If issuance or renewal fails

1. On the server, check service status, recent logs and which processes are listening on the ports.

   ```bash
   sudo docker compose ps
   sudo docker compose logs --tail=150 proxy
   sudo docker compose logs --tail=80 app
   sudo docker inspect --format '{{range .State.Health.Log}}{{println .End .ExitCode .Output}}{{end}}' \
     "$(sudo docker compose ps -q app)"
   sudo ss -lntp '( sport = :80 or sport = :443 )'
   date -u
   ```

2. Check that `PACKSTATION_PUBLIC_IP` in `.env` matches the reachable public IPv4 address. Check firewall rules, port forwarding, DNS resolution, outbound HTTPS and the system clock. If you see write errors, check permissions for the default path with `sudo stat -c '%u:%g %a %n' .caddy-data`. The default is owner and group `10001:10001` and mode `700`. The `docker inspect` command in step 1 shows health check output if the `app` container is running.
3. If you only fixed the network, leave Caddy running. It retries failed ACME operations. Keep `/data` and avoid repeated restarts or forced reissuance. Let's Encrypt limits failed validations and new issuances. [Caddy ACME retries](https://caddyserver.com/docs/automatic-https#errors) · [Let's Encrypt rate limits](https://letsencrypt.org/docs/rate-limits/)
4. If **the Caddyfile or proxy settings changed**, validate the configuration again and recreate only the proxy. This configuration disables Caddy's admin API. Recreating the proxy briefly interrupts HTTPS.

   ```bash
   sudo docker compose config --quiet
   sudo docker compose run --build --rm --no-deps proxy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
   sudo docker compose up -d --no-deps --force-recreate proxy
   sudo docker compose logs --follow --tail=100 proxy
   ```

   If the **public IPv4 address** changed, update `PACKSTATION_PUBLIC_IP` and the port forwarding rules first. Validate the configuration as above and start all affected services with `sudo docker compose up -d` so the web interface and Siri health check pick up the new address. Update the address in the browser and Siri shortcut, then repeat the HTTPS check.

## 4. Use the web interface

1. Open `https://YOUR-IP/packstation/` and sign in as `packstation` with your web password.
2. Enter a city or postal code. City suggestions appear after two letters. Select a city to load its stations. Postal code and station number suggestions appear from the first digit. Use the arrow keys and **Enter** to select a suggestion with the keyboard.
3. Check the free compartments by size. The result shows how old the data is and when DHL reported it, or **Report time unknown**. Select **Refresh availability** to check again. If DHL supplies coordinates, select **Load map from OpenStreetMap** below the typical occupancy to see a map with a station marker. The **Apple Maps** and **Google Maps** links appear directly below the address.
4. Save and rename favorites in the browser as needed. They appear below the search area. Use **Check favorites** to check up to ten at once. Select **Add to comparison** for two or three stations, then select **Compare availability**.

The interface follows the system theme on first use. The browser remembers a manual choice made with **Light mode** or **Dark mode**. The web service assigns public IP addresses to fixed groups. Three failed attempts within five minutes trigger a five-minute lockout for the group. Devices with the same public IP share that limit. Different IP addresses can also end up in the same group. Each IPv4 /24 or IPv6 /64 network can run one password check at a time. The service also limits sign-in attempts across all IP addresses and returns a short retry interval when busy. **Sign out** ends the session immediately. Sessions also expire after twelve hours or when the web service restarts.

The web service supports up to 128 active browser sessions. Existing sessions can be renewed when all slots are occupied. New sessions can be opened once someone signs out or a session expires.

After a failed sign-in, the form shows the remaining attempts. During a lockout, a countdown shows when you can sign in again. Sign-in and sign-out display a progress message if they take longer. Page transitions fade if the browser supports them and the system's reduced-motion setting is off.

## 5. Set up Siri

### Sign the template on a Mac

Download the unsigned template for your language to the **Downloads** folder on your Mac. Use GitHub's file download to get the actual `.shortcut` file.

- German: [Wie viele Fächer sind noch frei.shortcut](shortcuts/Wie%20viele%20F%C3%A4cher%20sind%20noch%20frei.shortcut)
- English: [How many lockers are still free.shortcut](shortcuts/How%20many%20lockers%20are%20still%20free.shortcut)

Open **Terminal** on the Mac. If the file is in **Downloads** under its original name, run the commands for your template.

**German**

```bash
shortcuts sign --mode anyone --input "$HOME/Downloads/Wie viele Fächer sind noch frei.shortcut" --output "$HOME/Downloads/Wie viele Fächer sind noch frei.private.shortcut"
open "$HOME/Downloads/Wie viele Fächer sind noch frei.private.shortcut"
```

**English**

```bash
shortcuts sign --mode anyone --input "$HOME/Downloads/How many lockers are still free.shortcut" --output "$HOME/Downloads/How many lockers are still free.private.shortcut"
open "$HOME/Downloads/How many lockers are still free.private.shortcut"
```

Confirm the import in **Shortcuts**. Apple receives a copy for validation when you sign. Sign the unmodified template and enter the token after importing it. The `--mode anyone` option allows the signed template to be imported. API access still requires your token. [Apple guide to `shortcuts sign`](https://support.apple.com/en-hk/guide/shortcuts-mac/-apd455c82f02/mac)

The command is part of Shortcuts on macOS. On Windows, you can download and transfer the file. If you only have Windows and an iPhone, have the unmodified template signed on a Mac. You can then open the signed template and add it on your iPhone.

### Enter the server address and token

1. Open the imported shortcut in the editor. In the **first Text action**, replace `https://packstation.invalid` with your server's HTTPS base URL before entering the token. Omit `/packstation/` and any trailing slash.
2. In the **second Text action**, enter the Siri token by itself. This is the value generated during setup and stored in the active `.secrets/shortcut_token` file. As the operator, you can retrieve it in a private terminal on the server with `sudo cat .secrets/shortcut_token`. The Text action takes only the token. The shortcut constructs the `Authorization: Bearer …` header for you.
3. The imported shortcut is named **Wie viele Fächer sind noch frei** or **How many lockers are still free**, depending on the template. If you configured it on a Mac, enable iCloud sync for Shortcuts if needed and use the same Apple Account on your Mac and iPhone. Check that the shortcut appears in the iPhone app. Alternatively, transfer the signed template and configure it directly on your iPhone. [Apple guide to syncing shortcuts](https://support.apple.com/guide/shortcuts-mac/sync-shortcuts-apdb3a4240b0/mac)

### Run your first check and test Siri

1. Run the imported shortcut in Shortcuts and allow it to access your server address.
2. Enter a city. The list shows station numbers and streets. For the first test, select two Packstations and confirm.
3. Verify that the output shows one line per station and **exactly one report time at the end**. Here is the English output with sample data.

   ```text
   Free compartments
   Packstation 007: S: 1 M: 0 L: 2 XL: 0
   Packstation 112: S: 3 M: 1 L: 0 XL: 1
   Reported 8 minutes ago.
   ```

   For multiple stations, the server calculates the displayed age from the oldest available DHL report time. Depending on the age of the data, the output may say “Just reported” or show hours or days. If none of the stations has a valid report time, the final line says “Report time unknown.”

Once the check works, say **“Hey Siri, Wie viele Fächer sind noch frei”** or **“Hey Siri, How many lockers are still free”** and say the city when prompted. Siri runs the shortcut by its imported name. Test the same steps over cellular data as well. [Apple guide to running shortcuts with Siri](https://support.apple.com/guide/shortcuts/run-shortcuts-with-siri-apd07c25bb38/ios)

### Update an existing shortcut

Both templates use the same API and Siri token. Server-generated messages follow `APP_LANGUAGE`. For English throughout, install the English template and set `APP_LANGUAGE=en` on the server. An installed shortcut keeps working after the server language changes. Its name and built-in prompts come from the imported template.

Check the URL used to retrieve compartment counts in the editor. If it contains `ansicht=uebersicht`, the shortcut picks up changes to the closing line directly from the server. Those text changes require no new signature or import.

If it contains `ansicht=zeile`, the shortcut uses the older single-station request and still shows a date and time per station. To use the combined summary, update the server code. From the project directory, build the shared image with `sudo docker compose build app` and start both services with `sudo docker compose up -d --no-deps app web`. Existing browser sessions expire when the web service restarts. Then sign and import the current template and enter the server address and Siri token again.

Share only the unmodified template or a signed copy without a token. A configured shortcut contains your API credentials.

## How Packstation works

1. The browser opens `/packstation/` on the Caddy proxy. Caddy terminates TLS and strips the prefix before forwarding the request to `web:8090`. The TypeScript web service serves the sign-in page, holds sessions in memory and returns the web interface after sign-in. The session cookie is scoped to the web interface path. Browser search requests use the same HTTPS address.
2. Siri sends `GET /api/packstation` with a bearer token to the same IPv4 address. Caddy forwards this endpoint internally to `app:8080`. The Siri service checks the token, finds stations or combines availability counts, and returns JSON for the shortcut.
3. The two Node.js services use separate Docker networks and DHL keys. Caddy alone publishes host ports. The server services make the DHL requests. Packstation requires no database, and favourites stay in the browser profile.

## Data sources and what the values mean

- **Postal codes and municipalities** come from OpenPLZ. If postal code lookup is down, enter a complete postal code and a known station number manually. [OpenPLZ for Germany](https://www.openplzapi.org/de/germany/)
- **Station address, coordinates and typical weekly occupancy** come from DHL Location Finder – Unified. The server sends the key in the `DHL-API-Key` header. For suggestions, it searches German Packstations that support pickup by registered customers. It looks up a specific station using the postal code and Packstation number (`keywordId`). If necessary, it fetches the daily figures from the location details endpoint. The app does not keep a permanent copy of retrieved location data. See your quota under **My Apps** in the DHL portal. DHL returns HTTP `429` when you exceed it. [DHL Location Finder – Unified](https://developer.dhl.com/api-reference/location-finder-unified) · [DHL guidance on API quotas](https://developer.dhl.com/getting-started/get-a-higher-rate-limit)
- **Free compartment counts** come from an undocumented DHL Postfinder endpoint. A reported `0` means zero free compartments. “Not reported” means DHL supplied no value for that size. The counts may have changed since the displayed report time.
- **Maps and favorites:** OpenStreetMap receives the station coordinates and the browser's IP address when you choose to load the embedded map. Opening a directions link sends the station address to the selected map service. The browser profile stores favorites and their names locally. The app displays a separate list for each named account. Favorites saved with the shared login stay with that login. People with access to the same browser profile can still inspect its local storage.

## Operation and troubleshooting

The browser service accepts up to 120 search requests per 60-second window across all sessions. Siri accepts up to 30 search requests per window and reports a busy search using the existing shortcut format. A request can trigger multiple provider calls.

- **Monitor sign-in events.** `docker compose logs web` contains `packstation_auth` events for success, failure, lockout and sign-out. Alert on unusually frequent failures.
- **Individual browser accounts.** Generate a separate bcrypt hash with Caddy for each account and use the same cost factor for all accounts in the file. Create `.secrets/web-accounts/accounts.json` as a JSON object with usernames as keys and bcrypt hashes as values. Use at most 128 accounts with names of 1–64 ASCII letters, digits, periods, underscores or hyphens. Set mode `0700` on the directory and `0400` on the file, both owned by `10001:10001`. After building, enable the mode with `sudo docker compose -f compose.yaml -f deploy/compose.accounts.yaml up -d --no-deps web`. Use both Compose files whenever recreating the web service. Activation ends existing sessions. Each account can have up to eight active sessions. An additional sign-in replaces the oldest session for that account. To revoke access, remove the entry and replace the file atomically from the same directory. The affected sessions end on their next request. Generate a fresh hash if reinstating an account. An empty JSON object revokes all browser accounts.
- **Change the web password.** Generate a new hash with `sudo docker compose exec proxy caddy hash-password --algorithm bcrypt`. Replace `.secrets/web_password_hash`, keeping owner and group `10001:10001` and mode `0400`. Recreate the web service with `sudo docker compose up -d --force-recreate web`. Existing browser sessions expire.
- **Siri reports an access error.** Check the `Authorization: Bearer …` header and that the second Text action contains the active token from `.secrets/shortcut_token`. The Siri service reads the token at startup. To rotate it, replace `.secrets/shortcut_token`, keeping owner and group `10001:10001` and mode `0400`. Run `docker compose up -d --force-recreate app` and distribute the updated shortcut.
- **Siri does not start or returns no output.** Run the shortcut from the Shortcuts app first. Check the HTTPS address in the first Text action, allow access to the server and confirm your station selection. If it works in the app, use its exact name with Siri.
- **HTTPS fails to start or the certificate is expiring.** Follow the [ACME troubleshooting steps](#if-issuance-or-renewal-fails).
- **A service reports `unhealthy`.** Use `docker compose ps` and `docker compose logs web app proxy` to identify the affected service. Internal checks verify service readiness. For public HTTPS, also run the [public access checks](#check-public-access).
- **Container security updates.** Rebuild both images with `sudo docker compose build --no-cache app proxy`. The build applies available Debian and Alpine package updates. Recreate the services with `sudo docker compose up -d app web proxy`. Use both Compose files when individual accounts are enabled.
- **Monitor certificate renewal.** Monitor the health of `app` and the public certificate's remaining lifetime. Alert when less than 36 hours remain. A successful health check reports the measured remaining lifetime. If ARI messages recur, check the remaining lifetime and the latest successful renewals in `docker compose logs proxy`. For `no route to host`, verify the outbound IPv4 route and firewall rules for HTTPS to the certificate authority.
- **Search is busy.** Siri handles one provider search at a time across the service. When the API reports a busy search, retry after the current search completes. The browser and Siri share a 15-second budget across provider calls in a search. Node.js aborts provider requests, including response reads, when the remaining budget expires. The browser service allows up to 60 searches per session per minute and eight concurrent provider searches, leaving capacity for sign-in and readiness checks.
- **Compartment counts are missing.** Try another station. If an upstream provider is failing, check the web logs with `docker compose logs web` or Siri logs with `docker compose logs app`. Look for repeated `401` or `5xx` responses and quota errors.
- **Disable public access.** Run `docker compose stop proxy`.

## Development and testing

```text
.
├── src/         TypeScript for Node.js and the browser, plus HTML and CSS
├── tests/       Regression tests with simulated providers
├── deploy/      Dockerfile and Caddy configuration
├── shortcuts/   Siri templates with placeholders
├── compose.yaml
└── start.sh
```

The tests use simulated provider responses and local HTTP servers bound to loopback. Node.js 22.18 or newer and npm are required.

| Command | Purpose |
| --- | --- |
| `npm ci` | Install dependencies from the lock file. |
| `npm run build` | Compile server and browser TypeScript into `dist/`. |
| `npm test` | Run the build and the full test suite. |

```bash
npm ci
npm test
```

## License and image credits

The project code, documentation and Siri templates are available under the [MIT License](LICENSE).

The two hero images in `src/packstation-hero.webp` and `src/packstation-hero-light.webp` were generated with OpenAI for this project. The nighttime image was generated from a text description. The previously generated nighttime image was the only image reference for the daytime version. The hero images are excluded from the MIT License. External services and their content are subject to their own terms of use.
