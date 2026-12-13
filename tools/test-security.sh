#!/bin/sh
# Security regression tests for jidu-netmonkey (CGI auth, CORS, Host, POST-only, SSRF, no token vault in bundle)
set -eu

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PASS=0
FAIL=0

ok() {
  PASS=$((PASS + 1))
  printf 'PASS: %s\n' "$1"
}

fail() {
  FAIL=$((FAIL + 1))
  printf 'FAIL: %s\n' "$1" >&2
}

assert_contains() {
  haystack="$1"
  needle="$2"
  label="$3"
  if printf '%s' "$haystack" | grep -qF -- "$needle"; then
    ok "$label"
  else
    fail "$label (expected '$needle')"
  fi
}

assert_not_contains() {
  haystack="$1"
  needle="$2"
  label="$3"
  if printf '%s' "$haystack" | grep -qF -- "$needle"; then
    fail "$label (unexpected '$needle')"
  else
    ok "$label"
  fi
}

if [ "${1:-}" = "--live" ]; then
  BASE_URL="${BASE_URL:-http://192.168.1.1:8090}"
  PIN="${PIN:-}"
  if [ -z "$PIN" ]; then
    echo "Set PIN=<router-pin> for --live mode" >&2
    exit 2
  fi

  run_curl() {
    curl -sS -i "$@"
  }

  r=$(run_curl -H "Host: 192.168.1.1:8090" "$BASE_URL/cgi-bin/api.sh?action=status")
  assert_contains "$r" "403 Forbidden" "live: api.sh rejects missing PIN"

  r=$(run_curl -H "Host: 192.168.1.1:8090" -H "Authorization: Bearer wrongpin" "$BASE_URL/cgi-bin/api.sh?action=status")
  assert_contains "$r" "403 Forbidden" "live: api.sh rejects wrong PIN"

  r=$(run_curl -X OPTIONS -H "Host: 192.168.1.1:8090" -H "Origin: https://evil.example" "$BASE_URL/cgi-bin/api.sh?action=status")
  assert_contains "$r" "403 Forbidden" "live: api.sh rejects foreign Origin on OPTIONS"
  assert_not_contains "$r" "Access-Control-Allow-Origin: *" "live: no wildcard CORS"

  r=$(run_curl -H "Host: evil.example" -H "Authorization: Bearer $PIN" "$BASE_URL/cgi-bin/api.sh?action=status")
  assert_contains "$r" "403 Forbidden" "live: api.sh rejects unexpected Host"

  r=$(run_curl -H "Host: 192.168.1.1:8090" -H "Authorization: Bearer $PIN" "$BASE_URL/cgi-bin/api.sh?action=rebuild")
  assert_contains "$r" "405 Method Not Allowed" "live: api.sh rejects GET on state-changing rebuild"

  r=$(run_curl -H "Host: 192.168.1.1:8090" -H "Origin: http://192.168.1.1:8090" -H "Authorization: Bearer $PIN" "$BASE_URL/cgi-bin/api.sh?action=status")
  assert_contains "$r" "200 OK" "live: api.sh accepts valid PIN and allowed Origin"

  r=$(run_curl -X POST -H "Host: 192.168.1.1:8090" -H "Content-Type: application/json" -d '{"url":"http://127.0.0.1/secret"}' "$BASE_URL/cgi-bin/save.sh")
  assert_contains "$r" "403 Forbidden" "live: save.sh rejects missing PIN"

  r=$(run_curl -X POST -H "Host: 192.168.1.1:8090" -H "Authorization: Bearer $PIN" -H "Content-Type: application/json" -d '{"url":"http://127.0.0.1/secret"}' "$BASE_URL/cgi-bin/save.sh")
  assert_contains "$r" "403 Forbidden" "live: save.sh blocks 127.0.0.1 SSRF"

  bundle=$(curl -sS "$BASE_URL/netmonkey-bundle.js")
  assert_not_contains "$bundle" "__NETMONKEY_TOKEN_VAULT__" "live: netmonkey-bundle.js contains no token vault"

  printf '\nSummary: %d passed, %d failed\n' "$PASS" "$FAIL"
  [ "$FAIL" -eq 0 ]
  exit 0
fi

# Local sandbox test mode (no router required)
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

mkdir -p "$TMP/etc/netmonkey" "$TMP/usb/userscripts/core" "$TMP/usb/userscripts/plugins" "$TMP/usb/books" \
  "$TMP/www" "$TMP/privoxy" "$TMP/bin"

TEST_PIN="testpin_12345678"
printf '%s\n' "$TEST_PIN" > "$TMP/etc/netmonkey/.pin"
printf '{"example.com":{"enabled":true,"cookies":[{"name":"sid","value":"SECRET_TOKEN_123"}]}}\n' > "$TMP/etc/netmonkey/.token_vault.json"

printf '/* core */\n' > "$TMP/usb/userscripts/core.js"
printf '/* plugin */\n' > "$TMP/usb/userscripts/plugins/sample.js"
printf '{"sample.js":{"enabled":true}}\n' > "$TMP/usb/userscripts/plugins.json"
printf '{}\n' > "$TMP/usb/userscripts/devices.json"
if [ -f "$REPO_ROOT/router/etc/privoxy/user.filter.template" ]; then
  cp "$REPO_ROOT/router/etc/privoxy/user.filter.template" "$TMP/privoxy/user.filter.template"
else
  printf 'FILTER: netmonkey-inject\ns|<head>|<head><script src="http://192.168.1.1:8090/netmonkey-bundle.js"></script>|i\n' > "$TMP/privoxy/user.filter.template"
fi

# Minimal mock executables for netmonkey rebuild
cat > "$TMP/bin/privoxy" <<'EOF'
#!/bin/sh
exit 0
EOF
cat > "$TMP/bin/pidof" <<'EOF'
#!/bin/sh
exit 1
EOF
chmod +x "$TMP/bin/privoxy" "$TMP/bin/pidof"

rewrite_paths() {
  sed \
    -e "s|/etc/netmonkey|$TMP/etc/netmonkey|g" \
    -e "s|/mnt/sda1/share|$TMP/usb|g" \
    -e "s|/www-netmonkey|$TMP/www|g" \
    -e "s|/etc/privoxy|$TMP/privoxy|g" \
    -e "s|/usr/local/bin/netmonkey|$TMP/bin/netmonkey|g" \
    "$1" > "$2"
  chmod +x "$2"
}

rewrite_paths "$REPO_ROOT/webui/www-netmonkey/cgi-bin/api.sh" "$TMP/api.sh"
rewrite_paths "$REPO_ROOT/webui/www-netmonkey/cgi-bin/save.sh" "$TMP/save.sh"
rewrite_paths "$REPO_ROOT/router/usr/local/bin/netmonkey" "$TMP/bin/netmonkey"

run_cgi() {
  script="$1"
  method="$2"
  query="$3"
  host="$4"
  origin="$5"
  pin="$6"
  body="${7:-}"
  env -i PATH="$TMP/bin:/usr/bin:/bin" \
    REQUEST_METHOD="$method" \
    QUERY_STRING="$query" \
    HTTP_HOST="$host" \
    HTTP_ORIGIN="$origin" \
    HTTP_X_NETMONKEY_PIN="$pin" \
    CONTENT_LENGTH="$(printf '%s' "$body" | wc -c)" \
    sh "$script" <<EOF
$body
EOF
}

# 1. api.sh without PIN -> 403
r=$(run_cgi "$TMP/api.sh" "GET" "action=status" "192.168.1.1:8090" "http://192.168.1.1:8090" "")
assert_contains "$r" "Status: 403 Forbidden" "api.sh rejects missing PIN"

# 2. api.sh with wrong PIN -> 403
r=$(run_cgi "$TMP/api.sh" "GET" "action=status" "192.168.1.1:8090" "http://192.168.1.1:8090" "wrong")
assert_contains "$r" "Status: 403 Forbidden" "api.sh rejects wrong PIN"

# 3. api.sh with foreign Origin -> 403 on OPTIONS and no wildcard ACAO
r=$(run_cgi "$TMP/api.sh" "OPTIONS" "action=status" "192.168.1.1:8090" "https://evil.example" "")
assert_contains "$r" "Status: 403 Forbidden" "api.sh rejects foreign Origin on OPTIONS"
assert_not_contains "$r" "Access-Control-Allow-Origin: *" "api.sh never emits wildcard CORS"

# 4. api.sh with unexpected Host -> 403
r=$(run_cgi "$TMP/api.sh" "GET" "action=status" "evil.example" "http://192.168.1.1:8090" "$TEST_PIN")
assert_contains "$r" "Status: 403 Forbidden" "api.sh rejects unexpected Host"

# 5. api.sh GET on state-changing action -> 405
r=$(run_cgi "$TMP/api.sh" "GET" "action=rebuild" "192.168.1.1:8090" "http://192.168.1.1:8090" "$TEST_PIN")
assert_contains "$r" "Status: 405 Method Not Allowed" "api.sh rejects GET on state-changing rebuild"

# 6. api.sh with valid PIN + allowed Host/Origin -> 200
r=$(run_cgi "$TMP/api.sh" "GET" "action=status" "192.168.1.1:8090" "http://192.168.1.1:8090" "$TEST_PIN")
assert_contains "$r" "Status: 200 OK" "api.sh accepts valid PIN and allowed Origin"
assert_contains "$r" "Access-Control-Allow-Origin: http://192.168.1.1:8090" "api.sh echoes allowed Origin"

# 7. save.sh without PIN -> 403
r=$(run_cgi "$TMP/save.sh" "POST" "" "192.168.1.1:8090" "http://192.168.1.1:8090" "" '{"url":"https://example.com/a.pdf"}')
assert_contains "$r" "Status: 403 Forbidden" "save.sh rejects missing PIN"

# 8. save.sh with SSRF targets -> 403
for ssrf_url in "http://127.0.0.1/a.pdf" "http://localhost/a.pdf" "http://192.168.1.1/a.pdf" "http://169.254.169.254/latest/meta-data/"; do
  r=$(run_cgi "$TMP/save.sh" "POST" "" "192.168.1.1:8090" "http://192.168.1.1:8090" "$TEST_PIN" "{\"url\":\"$ssrf_url\"}")
  assert_contains "$r" "Status: 403 Forbidden" "save.sh blocks SSRF target $ssrf_url"
done

# 9. netmonkey rebuild emits no token vault into bundle or filter
rebuild_out=$(PATH="$TMP/bin:/usr/bin:/bin" sh "$TMP/bin/netmonkey" rebuild 2>&1) || true
if [ -f "$TMP/www/netmonkey-bundle.js" ]; then
  bundle_txt=$(cat "$TMP/www/netmonkey-bundle.js")
  assert_not_contains "$bundle_txt" "__NETMONKEY_TOKEN_VAULT__" "built bundle omits __NETMONKEY_TOKEN_VAULT__"
  assert_not_contains "$bundle_txt" "SECRET_TOKEN_123" "built bundle omits token values"
else
  fail "netmonkey rebuild did not produce netmonkey-bundle.js ($rebuild_out)"
fi

if [ -f "$TMP/privoxy/user.filter" ]; then
  filter_txt=$(cat "$TMP/privoxy/user.filter")
  assert_not_contains "$filter_txt" "__NETMONKEY_TOKEN_VAULT__" "user.filter omits __NETMONKEY_TOKEN_VAULT__"
  assert_not_contains "$filter_txt" "SECRET_TOKEN_123" "user.filter omits token values"
fi

printf '\nSummary: %d passed, %d failed\n' "$PASS" "$FAIL"
[ "$FAIL" -eq 0 ]
