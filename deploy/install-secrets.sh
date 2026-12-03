#!/usr/bin/env bash
set +x +a
set -euo pipefail
umask 077

fail() {
    printf '%s\n' "$1" >&2
    exit 1
}

if (( EUID != 0 )); then
    fail 'Bitte mit sudo ./start.sh --setup oder sudo bash deploy/install-secrets.sh starten.'
fi

project_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
destination="$project_dir/.secrets"
compose_files=(-f "$project_dir/compose.yaml")

compose() {
    env -i PATH="$PATH" docker compose --project-directory "$project_dir" \
        --env-file "$project_dir/.env" "${compose_files[@]}" "$@"
}

unset values
declare -A values
load_config() {
    local config line name
    config="$(compose config --environment 2>/dev/null)" || fail 'Compose konnte die vorhandene .env nicht lesen.'
    while IFS= read -r line; do
        name="${line%%=*}"
        case "$name" in
            APP_LANGUAGE|PACKSTATION_PUBLIC_IP|PACKSTATION_CADDY_DATA|PACKSTATION_PROXY_UID|PACKSTATION_PROXY_GID|\
            DHL_API_KEY|DHL_WEB_API_KEY|SHORTCUT_TOKEN|PACKSTATION_WEB_PASSWORD_HASH)
                values[$name]="${line#*=}"
                ;;
        esac
    done <<< "$config"
}

validate_secrets() {
    [[ "${values[DHL_API_KEY]:-}" =~ ^[[:graph:]]{1,1024}$ \
        && "${values[DHL_WEB_API_KEY]:-}" =~ ^[[:graph:]]{1,1024}$ \
        && "${values[SHORTCUT_TOKEN]:-}" =~ ^[A-Za-z0-9_-]{43,128}$ ]] \
        || fail 'Ein DHL-Schlüssel oder der Siri-Token fehlt oder ist ungültig.'
    [[ "${values[DHL_WEB_API_KEY]}" != "${values[DHL_API_KEY]}" ]] \
        || fail 'Für Siri und WebUI sind unterschiedliche DHL-Schlüssel erforderlich.'
}

install_secrets() (
    [[ "${values[PACKSTATION_WEB_PASSWORD_HASH]:-}" =~ ^\$2[aby]\$1[0-4]\$[./A-Za-z0-9]{53}$ ]] \
        || fail 'Der bcrypt-Hash fehlt oder hat keinen Kostenfaktor von 10 bis 14.'

    staging="$(mktemp -d -- "$project_dir/.secrets.XXXXXXXX")"
    cleanup() {
        rm -f -- "$staging"/{dhl_api_key,dhl_api_key_web,shortcut_token,web_password_hash}
        rmdir -- "$staging"
    }
    trap cleanup EXIT
    trap 'exit 1' HUP INT TERM

    printf '%s\n' "${values[DHL_API_KEY]}" > "$staging/dhl_api_key"
    printf '%s\n' "${values[DHL_WEB_API_KEY]}" > "$staging/dhl_api_key_web"
    printf '%s\n' "${values[SHORTCUT_TOKEN]}" > "$staging/shortcut_token"
    printf '%s\n' "${values[PACKSTATION_WEB_PASSWORD_HASH]}" > "$staging/web_password_hash"
    chown 10001:10001 -- "$staging"/{dhl_api_key,dhl_api_key_web,shortcut_token,web_password_hash}
    chmod 0400 -- "$staging"/{dhl_api_key,dhl_api_key_web,shortcut_token,web_password_hash}
    mv -T -n -- "$staging" "$destination"
    [[ ! -d "$staging" ]] || fail 'Das Verzeichnis .secrets existiert bereits. Es wurde nichts ersetzt.'
    trap - EXIT
    printf '%s\n' 'Die vier Compose-Secrets wurden als Dateien in .secrets angelegt.'
)

validate_address() {
    local address="$1" octet
    local -a octets
    [[ "$address" =~ ^(0|[1-9][0-9]{0,2})(\.(0|[1-9][0-9]{0,2})){3}$ && "$address" != 203.0.113.10 ]] \
        || fail 'Bitte eine echte öffentliche IPv4-Adresse ohne Port oder Pfad eintragen.'
    IFS=. read -ra octets <<< "$address"
    for octet in "${octets[@]}"; do
        (( octet <= 255 )) || fail 'Die IPv4-Adresse ist ungültig.'
    done
}

create_config() (
    printf 'Öffentliche IPv4-Adresse: ' >&2
    IFS= read -r address <&3 || fail 'Einrichtung abgebrochen.'
    validate_address "$address"
    printf 'Sprache [de/en, Standard de]: ' >&2
    IFS= read -r language <&3 || fail 'Einrichtung abgebrochen.'
    language="${language:-de}"
    [[ "$language" == de || "$language" == en ]] || fail 'Die Sprache muss de oder en sein.'
    staging="$(mktemp -- "$project_dir/.env.XXXXXXXX")"
    trap 'rm -f -- "$staging"' EXIT
    trap 'exit 1' HUP INT TERM
    printf 'APP_LANGUAGE=%s\nPACKSTATION_PUBLIC_IP=%s\nPACKSTATION_CADDY_DATA=./.caddy-data\n' \
        "$language" "$address" > "$staging"
    chown --reference="$project_dir" -- "$staging"
    ln -T -- "$staging" "$project_dir/.env" || fail 'Die bestehende .env wurde beibehalten.'
)

read_hidden() {
    printf '%s' "$1" >&2
    if ! IFS= read -rs "$2" <&3; then
        printf '\n' >&2
        fail 'Einrichtung abgebrochen.'
    fi
    printf '\n' >&2
}

setup() {
    env -i PATH="$PATH" docker compose version >/dev/null || fail 'Docker Compose v2 ist erforderlich.'
    exec 3</dev/tty || fail 'Bitte die Einrichtung in einem interaktiven Terminal starten.'
    [[ ! -L "$project_dir/.env" && ! -L "$destination" ]] || fail '.env und .secrets dürfen keine symbolischen Links sein.'
    [[ -e "$project_dir/.env" ]] || create_config
    [[ -f "$project_dir/.env" ]] || fail 'Die vorhandene .env ist keine reguläre Datei.'
    load_config
    validate_address "${values[PACKSTATION_PUBLIC_IP]:-}"
    case "${values[APP_LANGUAGE]-de}" in
        de|en) ;;
        *) fail 'APP_LANGUAGE muss de oder en sein.' ;;
    esac

    if [[ "${values[PACKSTATION_CADDY_DATA]:-}" == ./.caddy-data && ! -e "$project_dir/.caddy-data" ]]; then
        install -d -m 700 -o "${values[PACKSTATION_PROXY_UID]:-10001}" -g "${values[PACKSTATION_PROXY_GID]:-10001}" \
            -- "$project_dir/.caddy-data"
    fi
    if [[ -f "$destination/web-accounts/accounts.json" ]]; then
        compose_files+=(-f "$project_dir/deploy/compose.accounts.yaml")
        printf '%s\n' 'Die vorhandene Konfiguration für Einzelkonten wird verwendet.'
    fi
    compose config --quiet 2>/dev/null || fail 'Die lokale Compose-Konfiguration ist ungültig.'
    local new_secrets=1
    if [[ -e "$destination" ]]; then
        [[ -d "$destination" ]] || fail '.secrets ist kein Verzeichnis.'
        new_secrets=0
        printf '%s\n' 'Vorhandene Secret-Dateien werden weiterverwendet.'
    else
        unset siri_key web_key token web_password confirmation
        local siri_key web_key token web_password confirmation
        read_hidden 'DHL-API-Schlüssel für Siri: ' siri_key
        read_hidden 'Separater DHL-API-Schlüssel für die WebUI: ' web_key
        read_hidden 'Siri-Token (leer lassen, um einen zu erzeugen): ' token
        if [[ -z "$token" ]]; then
            token="$(openssl rand -base64 32 | tr '+/' '_-' | tr -d '=')" || fail 'OpenSSL konnte den Siri-Token nicht erzeugen.'
        fi
        read_hidden 'Web-Passwort (12 bis 72 UTF-8-Bytes): ' web_password
        read_hidden 'Web-Passwort wiederholen: ' confirmation
        local LC_ALL=C
        [[ "$web_password" == "$confirmation" && ${#web_password} -ge 12 && ${#web_password} -le 72 ]] \
            || fail 'Die Passwörter stimmen nicht überein oder die Länge ist ungültig.'
        values[DHL_API_KEY]="$siri_key"
        values[DHL_WEB_API_KEY]="$web_key"
        values[SHORTCUT_TOKEN]="$token"
        unset confirmation siri_key web_key token
        validate_secrets
    fi
    exec 3<&-
    compose build app proxy || fail 'Der Docker-Build ist fehlgeschlagen. Korrigiere den Fehler und starte die Einrichtung erneut.'
    if (( new_secrets )); then
        values[PACKSTATION_WEB_PASSWORD_HASH]="$(printf '%s' "$web_password" | env -i PATH="$PATH" docker run --rm -i \
            --network none --log-driver none --entrypoint caddy packstation-proxy-local:current \
            hash-password --algorithm bcrypt --bcrypt-cost 12)" \
            || fail 'Das Web-Passwort konnte nicht gehasht werden.'
        unset web_password
        install_secrets
        unset 'values[DHL_API_KEY]' 'values[DHL_WEB_API_KEY]' 'values[SHORTCUT_TOKEN]' 'values[PACKSTATION_WEB_PASSWORD_HASH]'
    fi
    compose up -d || fail 'Compose konnte den Dienst nicht starten. Prüfe Docker und die Portbelegung und wiederhole den Aufruf.'
    compose ps
    printf 'Sobald das TLS-Zertifikat ausgestellt ist, öffne https://%s/packstation/\n' "${values[PACKSTATION_PUBLIC_IP]}"
}

case "${1:-}" in
    --setup) setup ;;
    '')
        [[ ! -e "$destination" && ! -L "$destination" ]] || fail 'Das Verzeichnis .secrets existiert bereits. Es wurde nichts ersetzt.'
        load_config
        validate_secrets
        install_secrets
        ;;
    *) fail 'Unbekannte Option.' ;;
esac
