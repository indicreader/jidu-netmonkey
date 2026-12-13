#!/bin/sh
# JIDU6811 Network Monkey - Save PDF or Clean HTML to USB (/mnt/sda1/share/books/)
set -eu

USB_BASE="${NETMONKEY_USB_BASE:-/mnt/sda1/share/userscripts}"
SECRETS_DIR="${NETMONKEY_SECRETS_DIR:-/etc/netmonkey}"
PIN_FILE="${NETMONKEY_PIN_FILE:-$SECRETS_DIR/.pin}"
[ ! -f "$PIN_FILE" ] && [ -f "$USB_BASE/.pin" ] && PIN_FILE="$USB_BASE/.pin"
BOOKS_DIR="${NETMONKEY_BOOKS_DIR:-/mnt/sda1/share/books}"
mkdir -p "$BOOKS_DIR"

is_allowed_origin() {
    case "${1:-}" in
        http://192.168.1.1:8090|http://192.168.1.1|http://netmonkey.lan:8090|http://netmonkey.lan) return 0 ;;
        *) return 1 ;;
    esac
}

is_allowed_host() {
    case "${1:-}" in
        192.168.1.1:8090|192.168.1.1|netmonkey.lan:8090|netmonkey.lan|127.0.0.1:8090|localhost:8090) return 0 ;;
        *) return 1 ;;
    esac
}

send_json() {
    printf 'Status: %s\r\n' "$1"
    if [ -n "${HTTP_ORIGIN:-}" ] && is_allowed_origin "$HTTP_ORIGIN"; then
        printf 'Access-Control-Allow-Origin: %s\r\n' "$HTTP_ORIGIN"
        printf 'Vary: Origin\r\n'
        printf 'Access-Control-Allow-Methods: POST, OPTIONS\r\n'
        printf 'Access-Control-Allow-Headers: Content-Type, Authorization, X-Netmonkey-Pin\r\n'
    fi
    printf 'Content-Type: application/json\r\nCache-Control: no-store\r\n\r\n%s\n' "$2"
}

if [ -n "${HTTP_HOST:-}" ] && ! is_allowed_host "$HTTP_HOST"; then
    send_json "403 Forbidden" '{"ok":false,"error":"Invalid Host header"}'
    exit 0
fi

if [ "${REQUEST_METHOD:-GET}" = "OPTIONS" ]; then
    if [ -n "${HTTP_ORIGIN:-}" ] && is_allowed_origin "$HTTP_ORIGIN"; then
        printf 'Status: 204 No Content\r\nAccess-Control-Allow-Origin: %s\r\nVary: Origin\r\nAccess-Control-Allow-Methods: POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type, Authorization, X-Netmonkey-Pin\r\n\r\n' "$HTTP_ORIGIN"
    else
        send_json "403 Forbidden" '{"ok":false,"error":"Origin not allowed"}'
    fi
    exit 0
fi

if [ "${REQUEST_METHOD:-GET}" != "POST" ]; then
    send_json "405 Method Not Allowed" '{"ok":false,"error":"POST required"}'
    exit 0
fi

if [ ! -f "$PIN_FILE" ]; then
    send_json "403 Forbidden" '{"ok":false,"error":"Router PIN not configured"}'
    exit 0
fi
EXPECTED_PIN=$(tr -d '\r\n' < "$PIN_FILE")
REQ_PIN="${HTTP_X_NETMONKEY_PIN:-}"
if [ -z "$REQ_PIN" ] && [ -n "${HTTP_AUTHORIZATION:-}" ]; then
    case "$HTTP_AUTHORIZATION" in
        "Bearer "*) REQ_PIN="${HTTP_AUTHORIZATION#Bearer }" ;;
    esac
fi
if [ -z "$EXPECTED_PIN" ] || [ "$REQ_PIN" != "$EXPECTED_PIN" ]; then
    send_json "403 Forbidden" '{"ok":false,"error":"Invalid or missing X-Netmonkey-Pin"}'
    exit 0
fi

is_private_ip() {
    ip="$1"
    case "$ip" in
        127.*|10.*|0.*|169.254.*|192.168.*|224.*|240.*|255.*) return 0 ;;
        172.1[6-9].*|172.2[0-9].*|172.3[0-1].*) return 0 ;;
        100.6[4-9].*|100.[7-9][0-9].*|100.1[0-1][0-9].*|100.12[0-7].*) return 0 ;;
        ::1|::|fe80:*|fc*|fd*|::ffff:127.*|::ffff:10.*|::ffff:192.168.*|::ffff:169.254.*) return 0 ;;
    esac
    return 1
}

resolve_safe_ip() {
    h=$(printf '%s' "$1" | tr 'A-Z' 'a-z')
    case "$h" in
        ""|localhost|*.local|*.lan|*.internal|*.localhost) return 1 ;;
    esac
    if printf '%s' "$h" | grep -qE '^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$'; then
        is_private_ip "$h" && return 1
        printf '%s' "$h"
        return 0
    fi
    case "$h" in
        *:*) is_private_ip "$h" && return 1; printf '%s' "$h"; return 0 ;;
    esac
    ips=$(nslookup "$h" 2>/dev/null | awk '/^Address( 1)?: / {print $NF}' | grep -E '^[0-9.]+$|^[0-9a-fA-F:]+$' || true)
    [ -z "$ips" ] && return 1
    first_safe=""
    for ip in $ips; do
        is_private_ip "$ip" && return 1
        [ -z "$first_safe" ] && first_safe="$ip"
    done
    [ -n "$first_safe" ] || return 1
    printf '%s' "$first_safe"
    return 0
}

safe_fetch_url() {
    cur_url="$1"
    out_file="$2"
    max_t="$3"
    hop=0
    while [ "$hop" -lt 4 ]; do
        case "$cur_url" in
            http://*|https://*) ;;
            *) return 1 ;;
        esac
        authority=$(printf '%s' "$cur_url" | sed -n 's#^https\?://\([^/?#]*\).*#\1#p')
        case "$authority" in
            *@*|"" ) return 1 ;;
        esac
        host=$(printf '%s' "$authority" | sed 's/:[0-9]*$//' | tr -d '[]')
        port=$(printf '%s' "$authority" | sed -n 's/.*:\([0-9]*\)$/\1/p')
        if [ -z "$port" ]; then
            case "$cur_url" in https://*) port=443 ;; *) port=80 ;; esac
        fi
        safe_ip=$(resolve_safe_ip "$host") || return 2
        hdr_tmp="/tmp/nm_save_hdr_$$"
        rm -f "$hdr_tmp"
        if ! curl -sS --max-redirs 0 --max-time "$max_t" --resolve "$host:$port:$safe_ip" -D "$hdr_tmp" -o "$out_file" "$cur_url"; then
            rm -f "$hdr_tmp" "$out_file"
            return 3
        fi
        code=$(awk 'NR==1{print $2}' "$hdr_tmp" 2>/dev/null || echo 200)
        loc=$(awk 'BEGIN{IGNORECASE=1} /^Location:/{sub(/^Location:[ \t]*/,""); sub(/\r$/,""); print; exit}' "$hdr_tmp" 2>/dev/null || true)
        rm -f "$hdr_tmp"
        case "$code" in
            301|302|303|307|308)
                [ -z "$loc" ] && return 3
                case "$loc" in
                    http://*|https://*) cur_url="$loc" ;;
                    /*) cur_url=$(printf '%s' "$cur_url" | sed -n 's#^\(https\?://[^/]*\).*#\1#p')"$loc" ;;
                    *) return 3 ;;
                esac
                hop=$((hop + 1))
                ;;
            *)
                return 0
                ;;
        esac
    done
    return 3
}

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
        send_json "200 OK" "{\"ok\":true,\"file\":\"$(basename "$OUT")\"}"
    else
        rm -f "$OUT"
        send_json "400 Bad Request" '{"ok":false,"error":"Invalid epub_b64"}'
    fi
    exit 0
fi

if [ -z "$URL" ]; then
    send_json "400 Bad Request" '{"ok":false,"error":"Missing url"}'
    exit 0
fi

case "$URL" in
    *.pdf*|*.PDF*)
        OUT="$BOOKS_DIR/${SAFE_BASE}_${TS}.pdf"
        rc=0
        safe_fetch_url "$URL" "$OUT" 20 || rc=$?
        ;;
    *)
        OUT="$BOOKS_DIR/${SAFE_BASE}_${TS}.html"
        rc=0
        safe_fetch_url "$URL" "$OUT" 15 || rc=$?
        ;;
esac

if [ "$rc" -eq 0 ] && [ -s "$OUT" ]; then
    send_json "200 OK" "{\"ok\":true,\"file\":\"$(basename "$OUT")\"}"
elif [ "$rc" -eq 2 ] || [ "$rc" -eq 1 ]; then
    rm -f "$OUT"
    send_json "403 Forbidden" '{"ok":false,"error":"Blocked private or invalid URL"}'
else
    rm -f "$OUT"
    send_json "502 Bad Gateway" '{"ok":false,"error":"Fetch failed"}'
fi
