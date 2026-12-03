#!/usr/bin/env bash
set +x
set -euo pipefail

project_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
if [[ "${1:-}" == --setup ]]; then
    exec bash "$project_dir/deploy/install-secrets.sh" --setup
fi

if [[ -f "$project_dir/.env" ]]; then
    language_value='^([^[:space:]#]+)([[:space:]]+([#].*)?)?$'
    while IFS= read -r line || [[ -n "$line" ]]; do
        if [[ "$line" =~ ^[[:space:]]*APP_LANGUAGE[[:space:]]*=[[:space:]]*(.*)$ ]]; then
            language=""
            if [[ "${BASH_REMATCH[1]}" =~ $language_value ]]; then
                language="${BASH_REMATCH[1]}"
            fi
            case "$language" in
                \"*\"|\'*\') language="${language:1:${#language}-2}" ;;
            esac
            export APP_LANGUAGE="$language"
        elif [[ -z "${DHL_API_KEY:-}" && "$line" == DHL_API_KEY=* ]]; then
            export DHL_API_KEY="${line#DHL_API_KEY=}"
        fi
    done < "$project_dir/.env"
fi

case "${APP_LANGUAGE-de}" in
    de|en) ;;
    *) printf 'APP_LANGUAGE must be de or en.\n' >&2; exit 1 ;;
esac

say() {
    if [[ "${APP_LANGUAGE:-de}" == en ]]; then
        printf '%s' "$2" >&2
    else
        printf '%s' "$1" >&2
    fi
}

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1 \
        || ! node -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major < 22 || (major === 22 && minor < 18) ? 1 : 0)'; then
    say 'Node.js ab Version 22.18 und npm werden benötigt.' 'Node.js 22.18 or newer and npm are required.'
    printf '\n' >&2
    exit 1
fi
cd -- "$project_dir"
if [[ ! -x node_modules/.bin/tsc ]]; then
    npm ci --no-audit --no-fund
fi
npm run build
if [[ "${1:-}" == --ask-key ]]; then
    if [[ -t 0 ]]; then
        exec 3<&0
    elif ! { exec 3</dev/tty; } 2>/dev/null; then
        say 'Für die Schlüsseleingabe bitte ein interaktives Terminal öffnen.' \
            'Open an interactive terminal to enter the key.'
        printf '\n' >&2
        exit 1
    fi
    say 'DHL-API-Schlüssel eingeben und Enter drücken: ' 'Enter your DHL API key and press Enter: '
    IFS= read -rs DHL_API_KEY <&3
    printf '\n' >&2
    exec 3<&-
    export DHL_API_KEY
elif [[ -z "${DHL_API_KEY:-}" && -t 0 ]]; then
    say 'DHL-API-Schlüssel eingeben oder Enter für die Vorschau: ' \
        'Enter your DHL API key or press Enter for the preview: '
    IFS= read -rs DHL_API_KEY
    printf '\n'
    export DHL_API_KEY
fi

exec node "$project_dir/dist/app.js"
