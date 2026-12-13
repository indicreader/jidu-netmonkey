#!/bin/sh
# JIDU6811 Network Monkey - Save PDF or Clean HTML to USB (/mnt/sda1/share/books/)
set -eu

BOOKS_DIR="${NETMONKEY_BOOKS_DIR:-/mnt/sda1/share/books}"
mkdir -p "$BOOKS_DIR"

printf 'Access-Control-Allow-Origin: *\r\n'
printf 'Access-Control-Allow-Methods: POST, OPTIONS\r\n'
printf 'Access-Control-Allow-Headers: Content-Type, X-Netmonkey-Pin\r\n'

if [ "${REQUEST_METHOD:-GET}" = "OPTIONS" ]; then
    printf 'Status: 204 No Content\r\n\r\n'
    exit 0
fi

BODY=$(cat)
EPUB_B64=$(printf '%s' "$BODY" | sed -n 's/.*"epub_b64"[ \t]*:[ \t]*"\([^"]*\)".*/\1/p' | head -n 1)
URL=$(printf '%s' "$BODY" | sed -n 's/.*"url"[ \t]*:[ \t]*"\([^"]*\)".*/\1/p' | head -n 1)
TITLE=$(printf '%s' "$BODY" | sed -n 's/.*"title"[ \t]*:[ \t]*"\([^"]*\)".*/\1/p' | head -n 1)

SAFE_BASE=$(printf '%s' "${TITLE:-document}" | tr ' ' '_' | tr -cd 'A-Za-z0-9_-' | cut -c1-48)
[ -z "$SAFE_BASE" ] && SAFE_BASE="saved_doc"
TS=$(date +%s)

if [ -n "$EPUB_B64" ]; then
    OUT="$BOOKS_DIR/${SAFE_BASE}_${TS}.epub"
    if command -v base64 >/dev/null 2>&1; then
        printf '%s' "$EPUB_B64" | base64 -d > "$OUT" 2>/dev/null || true
    else
        printf '%s' "$EPUB_B64" | ucode - "$OUT" <<'UCEOF' 2>/dev/null || true
import { open, stdin } from 'fs';
let raw = stdin.read('all') || '';
let f = open(ARGV[0], 'w');
if (f) { f.write(b64dec(raw)); f.close(); }
UCEOF
    fi
    if [ -s "$OUT" ]; then
        printf 'Status: 200 OK\r\nContent-Type: application/json\r\n\r\n{"ok":true,"file":"%s"}\n' "$(basename "$OUT")"
    else
        rm -f "$OUT"
        printf 'Status: 400 Bad Request\r\nContent-Type: application/json\r\n\r\n{"ok":false,"error":"Invalid epub_b64"}\n'
    fi
    exit 0
fi

if [ -z "$URL" ]; then
    printf 'Status: 400 Bad Request\r\nContent-Type: application/json\r\n\r\n{"ok":false,"error":"Missing url"}\n'
    exit 0
fi

case "$URL" in
    http://*|https://*) ;;
    *)
        printf 'Status: 400 Bad Request\r\nContent-Type: application/json\r\n\r\n{"ok":false,"error":"Only http/https allowed"}\n'
        exit 0
        ;;
esac

case "$URL" in
    *.pdf*|*.PDF*)
        OUT="$BOOKS_DIR/${SAFE_BASE}_${TS}.pdf"
        if curl -L -sS --max-time 20 "$URL" -o "$OUT"; then
            printf 'Status: 200 OK\r\nContent-Type: application/json\r\n\r\n{"ok":true,"file":"%s"}\n' "$(basename "$OUT")"
        else
            rm -f "$OUT"
            printf 'Status: 502 Bad Gateway\r\nContent-Type: application/json\r\n\r\n{"ok":false,"error":"Download failed"}\n'
        fi
        ;;
    *)
        OUT="$BOOKS_DIR/${SAFE_BASE}_${TS}.html"
        if curl -L -sS --max-time 15 "$URL" -o "$OUT"; then
            printf 'Status: 200 OK\r\nContent-Type: application/json\r\n\r\n{"ok":true,"file":"%s"}\n' "$(basename "$OUT")"
        else
            rm -f "$OUT"
            printf 'Status: 502 Bad Gateway\r\nContent-Type: application/json\r\n\r\n{"ok":false,"error":"Fetch failed"}\n'
        fi
        ;;
esac
