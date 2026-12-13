#!/bin/sh
# Same-origin dashboard auto-login helper: returns LAN PIN only to allowed router Host/Origin (no wildcard CORS)
set -eu

SECRETS_DIR="/etc/netmonkey"
PIN_FILE="$SECRETS_DIR/.pin"
[ -f "$PIN_FILE" ] || PIN_FILE="/mnt/sda1/share/userscripts/.pin"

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
    fi
    printf 'Content-Type: application/json; charset=utf-8\r\nCache-Control: no-store\r\n\r\n%s\n' "$2"
}

if [ -n "${HTTP_HOST:-}" ] && ! is_allowed_host "$HTTP_HOST"; then
    send_json "403 Forbidden" '{"ok":false,"error":"Invalid Host header"}'
    exit 0
fi

if [ -n "${HTTP_ORIGIN:-}" ] && ! is_allowed_origin "$HTTP_ORIGIN"; then
    send_json "403 Forbidden" '{"ok":false,"error":"Origin not allowed"}'
    exit 0
fi

if [ ! -f "$PIN_FILE" ]; then
    send_json "403 Forbidden" '{"ok":false,"error":"Router PIN not configured"}'
    exit 0
fi

PIN=$(tr -d '\r\n' < "$PIN_FILE" | sed 's/[^a-zA-Z0-9._-]//g')
if [ -z "$PIN" ]; then
    send_json "403 Forbidden" '{"ok":false,"error":"Router PIN is empty"}'
    exit 0
fi

send_json "200 OK" "{\"ok\":true,\"pin\":\"$PIN\"}"
