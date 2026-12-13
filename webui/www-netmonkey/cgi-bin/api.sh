#!/bin/sh
# JIDU6811 Network Monkey - Zero-RAM CGI API (/www-netmonkey/cgi-bin/api.sh)
set -eu

USB_BASE="${NETMONKEY_USB_BASE:-/mnt/sda1/share/userscripts}"
PLUGINS_DIR="$USB_BASE/plugins"
PROFILES_DIR="$USB_BASE/profiles"
CORE_FILE="$USB_BASE/core/core.js"
LKG_FILE="$USB_BASE/backups/user.filter.lkg"
SECRETS_DIR="${NETMONKEY_SECRETS_DIR:-/etc/netmonkey}"
PIN_FILE="${NETMONKEY_PIN_FILE:-$SECRETS_DIR/.pin}"
[ ! -f "$PIN_FILE" ] && [ -f "$USB_BASE/.pin" ] && PIN_FILE="$USB_BASE/.pin"
DEV_MAP="$USB_BASE/device-pins.json"
TOKEN_VAULT="${NETMONKEY_TOKEN_VAULT:-$SECRETS_DIR/.token_vault.json}"
TOKEN_PERSIST_MACS="${NETMONKEY_TOKEN_PERSIST:-$SECRETS_DIR/.token_persistent_macs}"
LEASES_FILE="${NETMONKEY_LEASES:-/tmp/dhcp.leases}"
BOOKS_DIR="${NETMONKEY_BOOKS_DIR:-/mnt/sda1/share/books}"
NETMONKEY_BIN="${NETMONKEY_BIN:-/usr/local/bin/netmonkey}"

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

cors_headers() {
    if [ -n "${HTTP_ORIGIN:-}" ] && is_allowed_origin "$HTTP_ORIGIN"; then
        printf 'Access-Control-Allow-Origin: %s\r\n' "$HTTP_ORIGIN"
        printf 'Vary: Origin\r\n'
        printf 'Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n'
        printf 'Access-Control-Allow-Headers: Content-Type, Authorization, X-Netmonkey-Pin\r\n'
    fi
}

send_json() {
    printf 'Status: %s\r\n' "$1"
    cors_headers
    printf 'Content-Type: application/json; charset=utf-8\r\n'
    printf 'Cache-Control: no-store\r\n\r\n'
    printf '%s\n' "$2"
}

if [ -n "${HTTP_HOST:-}" ] && ! is_allowed_host "$HTTP_HOST"; then
    send_json "403 Forbidden" '{"ok":false,"error":"Invalid Host header"}'
    exit 0
fi

if [ "${REQUEST_METHOD:-GET}" = "OPTIONS" ]; then
    if [ -n "${HTTP_ORIGIN:-}" ] && is_allowed_origin "$HTTP_ORIGIN"; then
        printf 'Status: 204 No Content\r\n'
        cors_headers
        printf '\r\n'
    else
        send_json "403 Forbidden" '{"ok":false,"error":"Origin not allowed"}'
    fi
    exit 0
fi

json_escape() {
    printf '%s' "$1" | awk '
    BEGIN { ORS="" }
    {
        gsub(/\\/, "\\\\\\\\")
        gsub(/"/, "\\\\\"")
        gsub(/\t/, "\\\\t")
        gsub(/\r/, "")
        if (NR > 1) printf "\\n"
        printf "%s", $0
    }'
}

sanitize_name() {
    case "$1" in
        */*|*..*) return 1 ;;
    esac
    b=$(basename "$1" .js)
    b=$(basename "$b" .js.disabled)
    case "$b" in
        *[!A-Za-z0-9_-]*|"") return 1 ;;
        *) printf '%s' "$b"; return 0 ;;
    esac
}

get_qparam() {
    printf '%s' "${QUERY_STRING:-}" | tr '&' '\n' | sed -n "s/^$1=//p" | head -n 1
}

# Mandatory LAN PIN check (fail closed if .pin is missing/empty or mismatched)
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

require_post() {
    if [ "${REQUEST_METHOD:-GET}" != "POST" ]; then
        send_json "405 Method Not Allowed" '{"ok":false,"error":"POST required"}'
        exit 0
    fi
}

ACTION=$(get_qparam "action")

case "$ACTION" in
    save_plugin|toggle_plugin|delete_plugin|save_device_map|handoff_save|token_vault_save|token_persist_set|rebuild|rollback|power|harvest_delete|dinner_pause|dinner_resume)
        require_post
        ;;
esac

case "$ACTION" in
    status)
        privoxy="stopped"
        pidof privoxy >/dev/null 2>&1 && privoxy="running"
        nft="inactive"
        nft list table inet netmonkey >/dev/null 2>&1 && nft="active"
        usb_df=$(df -h /mnt/sda1 2>/dev/null | awk 'NR==2{print $3 "/" $2 " (" $5 ")"}' || echo "unmounted")
        zram_info=$(free -m 2>/dev/null | awk '/Swap:/{print $3 "MB/" $2 "MB"}' || echo "0MB/0MB")
        lkg_ts="none"
        [ -f "$LKG_FILE" ] && lkg_ts=$(date -r "$LKG_FILE" +"%Y-%m-%d %H:%M:%S" 2>/dev/null || echo "present")

        BANDS_CACHE="/tmp/netmonkey-bands.json"
        now_s=$(date +%s 2>/dev/null || echo 0)
        file_s=$(date -r "$BANDS_CACHE" +%s 2>/dev/null || echo 0)
        if [ ! -f "$BANDS_CACHE" ] || [ $((now_s - file_s)) -gt 15 ]; then
            "$NETMONKEY_BIN" detect-bands >/dev/null 2>&1 || true
        fi
        devices_json="[]"
        [ -f "$BANDS_CACHE" ] && devices_json=$(cat "$BANDS_CACHE")
        dev_map="{}"
        [ -f "$DEV_MAP" ] && dev_map=$(cat "$DEV_MAP")

        send_json "200 OK" "{\"ok\":true,\"privoxy\":\"$privoxy\",\"nftables\":\"$nft\",\"usb\":\"$(json_escape "$usb_df")\",\"zram\":\"$(json_escape "$zram_info")\",\"lkg\":\"$(json_escape "$lkg_ts")\",\"devices\":$devices_json,\"device_map\":$dev_map}"
        ;;

    list)
        items="["
        first=1
        add_item() {
            f="$1"; kind="$2"; enabled="$3"
            [ -f "$f" ] || return 0
            nm=$(basename "$f")
            sz=$(wc -c < "$f" | tr -d ' ')
            mt=$(date -r "$f" +"%Y-%m-%d %H:%M:%S" 2>/dev/null || echo "-")
            [ "$first" -eq 0 ] && items="$items,"
            first=0
            items="$items{\"name\":\"$(json_escape "$nm")\",\"kind\":\"$kind\",\"enabled\":$enabled,\"size\":$sz,\"mtime\":\"$(json_escape "$mt")\"}"
        }
        [ -f "$CORE_FILE" ] && add_item "$CORE_FILE" "core" "true"
        for f in "$PROFILES_DIR"/*.js; do [ -f "$f" ] && add_item "$f" "profile" "true"; done
        for f in "$PLUGINS_DIR"/*.js; do [ -f "$f" ] && add_item "$f" "plugin" "true"; done
        for f in "$PLUGINS_DIR"/*.js.disabled; do [ -f "$f" ] && add_item "$f" "plugin" "false"; done
        items="$items]"
        send_json "200 OK" "{\"ok\":true,\"scripts\":$items}"
        ;;

    read_plugin|read_script)
        raw_name=$(get_qparam "name")
        kind=$(get_qparam "kind")
        clean=$(sanitize_name "$raw_name") || { send_json "400 Bad Request" '{"ok":false,"error":"Invalid script name"}'; exit 0; }
        if [ "$kind" = "core" ] && [ "$clean" = "core" ]; then
            target="$CORE_FILE"
        elif [ "$kind" = "profile" ]; then
            target="$PROFILES_DIR/$clean.js"
        else
            target="$PLUGINS_DIR/$clean.js"
            [ -f "$target" ] || target="$PLUGINS_DIR/$clean.js.disabled"
        fi
        if [ ! -f "$target" ]; then
            send_json "404 Not Found" '{"ok":false,"error":"Script not found"}'
            exit 0
        fi
        code=$(json_escape "$(cat "$target")")
        send_json "200 OK" "{\"ok\":true,\"name\":\"$clean\",\"kind\":\"${kind:-plugin}\",\"code\":\"$code\"}"
        ;;

    harvest_list)
        items="["
        first=1
        if [ -d "$BOOKS_DIR" ]; then
            for f in "$BOOKS_DIR"/*.epub "$BOOKS_DIR"/*.pdf "$BOOKS_DIR"/*.csv; do
                [ -f "$f" ] || continue
                nm=$(basename "$f")
                sz=$(wc -c < "$f" | tr -d ' ')
                mt=$(date -r "$f" +"%Y-%m-%d %H:%M:%S" 2>/dev/null || echo "-")
                [ "$first" -eq 0 ] && items="$items,"
                first=0
                items="$items{\"name\":\"$(json_escape "$nm")\",\"size\":$sz,\"mtime\":\"$(json_escape "$mt")\"}"
            done
        fi
        items="$items]"
        send_json "200 OK" "{\"ok\":true,\"files\":$items}"
        ;;

    harvest_delete)
        raw_file=$(get_qparam "file")
        # URL-decode spaces/common chars and reject path traversal
        dec_file=$(printf '%s' "$raw_file" | sed 's/+/ /g; s/%20/ /g; s/%28/(/g; s/%29/)/g; s/%2C/,/g')
        case "$dec_file" in
            */*|*..*) send_json "400 Bad Request" '{"ok":false,"error":"Invalid filename"}'; exit 0 ;;
            *.epub|*.pdf|*.csv) ;;
            *) send_json "400 Bad Request" '{"ok":false,"error":"Unsupported file type"}'; exit 0 ;;
        esac
        if [ -f "$BOOKS_DIR/$dec_file" ]; then
            rm -f "$BOOKS_DIR/$dec_file"
            send_json "200 OK" '{"ok":true}'
        else
            send_json "404 Not Found" '{"ok":false,"error":"File not found"}'
        fi
        ;;

    save_plugin)
        raw_name=$(get_qparam "name")
        SAFE_NAME=$(printf '%s' "$raw_name" | sed 's/[^a-zA-Z0-9._-]//g; s/^\.*//')
        case "$SAFE_NAME" in
            ""|*..*|.*|*/*)
                send_json "400 Bad Request" '{"status":"error","ok":false,"error":"Invalid plugin name"}'
                exit 0
                ;;
            *.js) ;;
            *)
                send_json "400 Bad Request" '{"status":"error","ok":false,"error":"Only .js files are allowed"}'
                exit 0
                ;;
        esac
        mkdir -p "$PLUGINS_DIR"
        if [ -n "${CONTENT_LENGTH:-}" ] && [ "${CONTENT_LENGTH}" -gt 0 ] 2>/dev/null; then
            dd bs=1 count="${CONTENT_LENGTH:-0}" 2>/dev/null > "$PLUGINS_DIR/$SAFE_NAME"
        else
            cat > "$PLUGINS_DIR/$SAFE_NAME"
        fi
        chmod 644 "$PLUGINS_DIR/$SAFE_NAME"
        rm -f "$PLUGINS_DIR/$SAFE_NAME.disabled"
        send_json "200 OK" "{\"status\":\"ok\",\"ok\":true,\"file\":\"$SAFE_NAME\",\"saved\":\"$SAFE_NAME\"}"
        ;;

    toggle_plugin)
        raw_name=$(get_qparam "name")
        clean=$(sanitize_name "$raw_name") || { send_json "400 Bad Request" '{"ok":false,"error":"Invalid plugin name"}'; exit 0; }
        if [ -f "$PLUGINS_DIR/$clean.js" ]; then
            mv -f "$PLUGINS_DIR/$clean.js" "$PLUGINS_DIR/$clean.js.disabled"
            send_json "200 OK" "{\"ok\":true,\"enabled\":false,\"name\":\"$clean\"}"
        elif [ -f "$PLUGINS_DIR/$clean.js.disabled" ]; then
            mv -f "$PLUGINS_DIR/$clean.js.disabled" "$PLUGINS_DIR/$clean.js"
            send_json "200 OK" "{\"ok\":true,\"enabled\":true,\"name\":\"$clean\"}"
        else
            send_json "404 Not Found" '{"ok":false,"error":"Plugin not found"}'
        fi
        ;;

    delete_plugin)
        raw_name=$(get_qparam "name")
        clean=$(sanitize_name "$raw_name") || { send_json "400 Bad Request" '{"ok":false,"error":"Invalid plugin name"}'; exit 0; }
        rm -f "$PLUGINS_DIR/$clean.js" "$PLUGINS_DIR/$clean.js.disabled"
        send_json "200 OK" "{\"ok\":true,\"deleted\":\"$clean\"}"
        ;;

    save_device_map)
        mkdir -p "$USB_BASE"
        cat > "$DEV_MAP"
        send_json "200 OK" '{"ok":true}'
        ;;

    handoff_save)
        mkdir -p "$USB_BASE"
        cat > "$USB_BASE/handoff.json"
        send_json "200 OK" '{"ok":true}'
        ;;

    handoff_load)
        if [ -f "$USB_BASE/handoff.json" ]; then
            send_json "200 OK" "{\"ok\":true,\"handoff\":$(cat "$USB_BASE/handoff.json")}"
        else
            send_json "200 OK" '{"ok":true,"handoff":null}'
        fi
        ;;

    token_vault_get)
        if [ -f "$TOKEN_VAULT" ]; then
            printf 'Status: 200 OK\r\n'
            cors_headers
            printf 'Content-Type: application/json; charset=utf-8\r\nCache-Control: no-store\r\n\r\n'
            cat "$TOKEN_VAULT"
            printf '\n'
        else
            send_json "200 OK" '{}'
        fi
        ;;

    token_vault_save)
        mkdir -p "$USB_BASE"
        if [ -n "${CONTENT_LENGTH:-}" ] && [ "${CONTENT_LENGTH}" -gt 0 ] 2>/dev/null; then
            dd bs=1 count="${CONTENT_LENGTH:-0}" 2>/dev/null > "$TOKEN_VAULT.tmp"
        else
            cat > "$TOKEN_VAULT.tmp"
        fi
        if command -v jsonfilter >/dev/null 2>&1 && ! jsonfilter -i "$TOKEN_VAULT.tmp" -e '@' >/dev/null 2>&1; then
            rm -f "$TOKEN_VAULT.tmp"
            send_json "400 Bad Request" '{"ok":false,"error":"Invalid JSON"}'
            exit 0
        fi
        mv -f "$TOKEN_VAULT.tmp" "$TOKEN_VAULT"
        chmod 600 "$TOKEN_VAULT"
        send_json "200 OK" '{"ok":true}'
        ;;

    token_device_mode)
        ip="${REMOTE_ADDR:-}"
        mac=""
        if [ -n "$ip" ] && [ -r /proc/net/arp ]; then
            mac=$(awk -v ip="$ip" '$1==ip {print tolower($4); exit}' /proc/net/arp 2>/dev/null || true)
        fi
        mode="lan-only"
        if [ -n "$mac" ] && [ -f "$TOKEN_PERSIST_MACS" ] && grep -qi "^${mac}$" "$TOKEN_PERSIST_MACS" 2>/dev/null; then
            mode="persistent"
        fi
        send_json "200 OK" "{\"ok\":true,\"mode\":\"$mode\",\"mac\":\"$mac\"}"
        ;;

    token_persist_get)
        macs_json="["
        first=1
        if [ -f "$TOKEN_PERSIST_MACS" ]; then
            while IFS= read -r m || [ -n "$m" ]; do
                m=$(printf '%s' "$m" | tr -d ' \r\n\t' | tr 'A-Z' 'a-z')
                [ -z "$m" ] && continue
                [ "$first" -eq 0 ] && macs_json="$macs_json,"
                macs_json="$macs_json\"$m\""
                first=0
            done < "$TOKEN_PERSIST_MACS"
        fi
        macs_json="$macs_json]"
        send_json "200 OK" "{\"ok\":true,\"macs\":$macs_json}"
        ;;

    token_persist_set)
        mac=$(get_qparam "mac" | tr -d ' \r\n\t' | tr 'A-Z' 'a-z')
        keep=$(get_qparam "keep")
        case "$mac" in
            [0-9a-f][0-9a-f]:[0-9a-f][0-9a-f]:[0-9a-f][0-9a-f]:[0-9a-f][0-9a-f]:[0-9a-f][0-9a-f]:[0-9a-f][0-9a-f]) ;;
            *) send_json "400 Bad Request" '{"ok":false,"error":"Invalid MAC"}'; exit 0 ;;
        esac
        mkdir -p "$USB_BASE"
        touch "$TOKEN_PERSIST_MACS"
        grep -vi "^${mac}$" "$TOKEN_PERSIST_MACS" > "$TOKEN_PERSIST_MACS.tmp" 2>/dev/null || true
        if [ "$keep" = "1" ] || [ "$keep" = "true" ]; then
            printf '%s\n' "$mac" >> "$TOKEN_PERSIST_MACS.tmp"
        fi
        mv -f "$TOKEN_PERSIST_MACS.tmp" "$TOKEN_PERSIST_MACS"
        chmod 600 "$TOKEN_PERSIST_MACS"
        send_json "200 OK" '{"ok":true}'
        ;;

    rebuild|rollback)
        out=$("$NETMONKEY_BIN" "$ACTION" 2>&1) && ok="true" || ok="false"
        send_json "200 OK" "{\"ok\":$ok,\"log\":\"$(json_escape "$out")\"}"
        ;;

    power)
        mode=$(get_qparam "mode")
        case "$mode" in
            on|off)
                out=$("$NETMONKEY_BIN" "$mode" 2>&1) && ok="true" || ok="false"
                send_json "200 OK" "{\"ok\":$ok,\"log\":\"$(json_escape "$out")\"}"
                ;;
            *)
                send_json "400 Bad Request" '{"ok":false,"error":"Invalid power mode"}'
                ;;
        esac
        ;;

    legal_lookup)
        q=$(get_qparam "q" | tr -cd 'A-Za-z0-9 ._-' | cut -c1-80)
        enc=$(printf '%s' "$q" | sed 's/ /+/g')
        ic="https://www.indiacode.nic.in/handle/123456789/1362/simple-search?query=$enc"
        sci="https://www.google.com/search?q=site:sci.gov.in+OR+site:ecourts.gov.in+$enc"
        pdf="https://www.google.com/search?q=site:indiacode.nic.in+OR+site:gov.in+filetype:pdf+$enc"
        send_json "200 OK" "{\"ok\":true,\"query\":\"$(json_escape "$q")\",\"indiacode\":\"$ic\",\"ecourts\":\"$sci\",\"pdf\":\"$pdf\"}"
        ;;

    rss_fetch)
        raw_url=$(get_qparam "url")
        RSS_URL=$(ucode -e '
            let s = ARGV[0] || "";
            s = replace(s, /%([0-9A-Fa-f]{2})/g, function(m, h) { return chr(hex(h)); });
            print(s);
        ' "$raw_url" 2>/dev/null || printf '%s' "$raw_url")
        case "$RSS_URL" in
            http://*|https://*) ;;
            *)
                send_json "400 Bad Request" '{"ok":false,"error":"Invalid URL scheme"}'
                exit 0
                ;;
        esac
        RSS_HOST=$(printf '%s' "$RSS_URL" | sed -E 's#^https?://([^/:?#]+).*#\1#' | tr 'A-Z' 'a-z')
        case "$RSS_HOST" in
            ""|localhost|*.local|0.0.0.0|127.*|10.*|192.168.*|169.254.*|172.1[6-9].*|172.2[0-9].*|172.3[0-1].*|\[::1\]*|fe80*|fc*|fd*)
                send_json "403 Forbidden" '{"ok":false,"error":"Private or loopback host blocked"}'
                exit 0
                ;;
        esac
        RSS_TMP="/tmp/nm-rss-fetch.xml"
        if ! curl -sSL --max-time 12 -A "Mozilla/5.0" "$RSS_URL" -o "$RSS_TMP" 2>/dev/null || [ ! -s "$RSS_TMP" ]; then
            rm -f "$RSS_TMP"
            send_json "502 Bad Gateway" '{"ok":false,"error":"Failed to fetch RSS feed"}'
            exit 0
        fi
        OUT_JSON=$(ucode - "$RSS_TMP" <<'UCEOF'
import { readfile } from 'fs';
let xml = readfile(ARGV[0]) || '';
function unesc(s) {
    if (!s) return '';
    s = replace(s, /<!\[CDATA\[/g, '');
    s = replace(s, /\]\]>/g, '');
    s = replace(s, /<(script|style|iframe)[^>]*>[^<]*<\/(script|style|iframe)>/gi, '');
    s = replace(s, /<(br|\/p|\/div|\/li|\/h[1-6])[^>]*>/gi, '\n');
    s = replace(s, /<[^>]+>/g, '');
    let ent = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", nbsp: ' ' };
    s = replace(s, /&([A-Za-z]+|#[0-9]+|#x[0-9A-Fa-f]+);/g, function(m, k) {
        if (ent[k]) return ent[k];
        if (substr(k, 0, 2) == '#x') return chr(hex(substr(k, 2)));
        if (substr(k, 0, 1) == '#') return chr(int(substr(k, 1)));
        return m;
    });
    s = replace(s, /[ \t]+\n/g, '\n');
    s = replace(s, /\n\n\n+/g, '\n\n');
    return trim(s);
}
function tagVal(blk, names) {
    let low = lc(blk);
    for (let i = 0; i < length(names); i++) {
        let n = lc(names[i]);
        let p = index(low, '<' + n + '>');
        if (p < 0) p = index(low, '<' + n + ' ');
        if (p >= 0) {
            let rest = substr(blk, p);
            let lowRest = substr(low, p);
            let gt = index(lowRest, '>');
            let close = index(lowRest, '</' + n + '>');
            if (gt >= 0 && close > gt) return unesc(substr(rest, gt + 1, close - gt - 1));
        }
    }
    return '';
}
let lowXml = lc(xml);
let firstItem = index(lowXml, '<item');
let firstEntry = index(lowXml, '<entry');
let cut = (firstItem >= 0 && (firstEntry < 0 || firstItem < firstEntry)) ? firstItem : firstEntry;
let header = cut >= 0 ? substr(xml, 0, cut) : xml;
let feedTitle = tagVal(header, ['title']) || 'RSS Feed';
let items = [];
let rem = xml, remLow = lowXml;
while (length(items) < 30) {
    let iPos = index(remLow, '<item');
    let ePos = index(remLow, '<entry');
    let start = (iPos >= 0 && (ePos < 0 || iPos < ePos)) ? iPos : ePos;
    if (start < 0) break;
    let isAtom = (start == ePos);
    let endTag = isAtom ? '</entry>' : '</item>';
    let chunk = substr(rem, start);
    let chunkLow = substr(remLow, start);
    let close = index(chunkLow, endTag);
    if (close < 0) break;
    let blk = substr(chunk, 0, close + length(endTag));
    let title = tagVal(blk, ['title']) || 'Untitled';
    let pub = tagVal(blk, ['pubDate', 'updated', 'published', 'dc:date']);
    let link = tagVal(blk, ['link']);
    if (!link) {
        let lm = match(blk, /<link[^>]*href=["']([^"']+)["']/i);
        if (lm && lm[1]) link = unesc(lm[1]);
    }
    let body = tagVal(blk, ['content:encoded', 'content', 'description', 'summary']);
    push(items, { title: title, pubDate: pub, link: link, body: body });
    let adv = close + length(endTag);
    rem = substr(chunk, adv);
    remLow = substr(chunkLow, adv);
}
printf('%J\n', { ok: true, feedTitle: feedTitle, items: items });
UCEOF
        )
        rm -f "$RSS_TMP"
        if [ -n "$OUT_JSON" ]; then
            send_json "200 OK" "$OUT_JSON"
        else
            send_json "500 Internal Server Error" '{"ok":false,"error":"Failed to parse XML"}'
        fi
        ;;

    dinner_status)
        OUT_JSON=$(/usr/local/bin/netmonkey dinner-status 2>/dev/null || printf '{"ok":true,"active":false,"macs":[],"until":0,"minutes":30,"message":""}')
        send_json "200 OK" "$OUT_JSON"
        ;;

    dinner_pause)
        BODY=""
        if [ -n "${CONTENT_LENGTH:-}" ] && [ "${CONTENT_LENGTH}" -gt 0 ] 2>/dev/null; then
            BODY=$(dd bs=1 count="${CONTENT_LENGTH:-0}" 2>/dev/null)
        else
            BODY=$(cat)
        fi
        D_ARGS=$(BODY_JSON="$BODY" ucode -e '
            let d = json(getenv("BODY_JSON") || "{}");
            let mins = int(d.minutes || 30);
            let msg = replace("" + (d.message || "Dinner is ready! Internet is paused — please come to the table."), /[\r\n]+/g, " ");
            let macs = (type(d.macs) == "array") ? d.macs : [];
            printf("%d\n%s\n", mins, msg);
            for (let m in macs) printf("%s\n", m);
        ' 2>/dev/null || true)
        D_MINS=$(printf '%s\n' "$D_ARGS" | sed -n '1p')
        D_MSG=$(printf '%s\n' "$D_ARGS" | sed -n '2p')
        D_MACS=$(printf '%s\n' "$D_ARGS" | sed -n '3,$p' | tr '\n' ' ')
        OUT_JSON=$(/usr/local/bin/netmonkey dinner-pause "$D_MINS" "$D_MSG" $D_MACS 2>/dev/null || printf '{"ok":false,"error":"Failed to pause"}')
        send_json "200 OK" "$OUT_JSON"
        ;;

    dinner_resume)
        OUT_JSON=$(/usr/local/bin/netmonkey dinner-resume 2>/dev/null || printf '{"ok":false,"error":"Failed to resume"}')
        send_json "200 OK" "$OUT_JSON"
        ;;

    *)
        send_json "400 Bad Request" '{"ok":false,"error":"Unknown action"}'
        ;;
esac
