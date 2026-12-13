#!/bin/sh
# JIDU6811 Network Monkey - One-Click Router Installer
set -eu

STAGE="${NETMONKEY_STAGE:-/tmp/netmonkey-deploy}"
USB_BASE="/mnt/sda1/share/userscripts"

echo "[1/6] Installing privoxy, zram-swap, openssl-util, and ca-bundle..."
if command -v apk >/dev/null 2>&1; then
    apk update
    apk add --no-cache privoxy zram-swap openssl-util ca-bundle
else
    opkg update
    opkg install privoxy zram-swap openssl-util ca-bundle
fi

echo "[2/6] Installing router binaries, Privoxy config, and hotplug hooks..."
mkdir -p /usr/local/bin /etc/privoxy /etc/hotplug.d/iface /etc/hotplug.d/firewall
cp -f "$STAGE/router/usr/local/bin/netmonkey" /usr/local/bin/netmonkey
chmod 755 /usr/local/bin/netmonkey
cp -f "$STAGE/router/etc/hotplug.d/iface/99-netmonkey" /etc/hotplug.d/iface/99-netmonkey
cp -f "$STAGE/router/etc/hotplug.d/iface/99-netmonkey" /etc/hotplug.d/firewall/99-netmonkey
chmod 755 /etc/hotplug.d/iface/99-netmonkey /etc/hotplug.d/firewall/99-netmonkey

cp -f "$STAGE/router/etc/privoxy/config.template" /etc/privoxy/config
cp -f "$STAGE/router/etc/privoxy/user.action" /etc/privoxy/user.action
cp -f "$STAGE/router/etc/privoxy/user.filter.template" /etc/privoxy/user.filter.template

echo "[3/6] Installing USB userscripts, profiles, secrets dir, and backup dirs..."
mkdir -p "$USB_BASE/core" "$USB_BASE/profiles" "$USB_BASE/plugins" "$USB_BASE/backups" /mnt/sda1/share/books /etc/netmonkey
chmod 700 /etc/netmonkey
for sf in .pin .token_vault.json .token_persistent_macs; do
    if [ -f "$USB_BASE/$sf" ] && [ ! -f "/etc/netmonkey/$sf" ]; then
        mv -f "$USB_BASE/$sf" "/etc/netmonkey/$sf"
    fi
    rm -f "$USB_BASE/$sf" 2>/dev/null || true
    [ -f "/etc/netmonkey/$sf" ] && chmod 600 "/etc/netmonkey/$sf"
done
if [ ! -s /etc/netmonkey/.pin ]; then
    head -c 8 /dev/urandom | hexdump -v -e '/1 "%02x"' > /etc/netmonkey/.pin
    chmod 600 /etc/netmonkey/.pin
fi
if [ -f "$USB_BASE/backups/user.filter.lkg" ] && grep -q '__NETMONKEY_TOKEN_VAULT__' "$USB_BASE/backups/user.filter.lkg" 2>/dev/null; then
    rm -f "$USB_BASE/backups/user.filter.lkg"
fi
rm -f /www-netmonkey/netmonkey-bundle.js /tmp/netmonkey.bundle.js /tmp/netmonkey.kindle.js 2>/dev/null || true
cp -f "$STAGE/usb/userscripts/core/core.js" "$USB_BASE/core/core.js"
cp -f "$STAGE/usb/userscripts/profiles/"*.js "$USB_BASE/profiles/"
cp -f "$STAGE/usb/userscripts/plugins/"* "$USB_BASE/plugins/" 2>/dev/null || true

echo "[4/6] Installing Visual Control Board (/www-netmonkey) & uhttpd:8090..."
mkdir -p /www-netmonkey/cgi-bin
ln -sfn /mnt/sda1/share/books /www-netmonkey/books
cp -f "$STAGE/webui/www-netmonkey/index.html" /www-netmonkey/index.html
cp -f "$STAGE/webui/www-netmonkey/cgi-bin/api.sh" /www-netmonkey/cgi-bin/api.sh
cp -f "$STAGE/webui/www-netmonkey/cgi-bin/save.sh" /www-netmonkey/cgi-bin/save.sh
cp -f "$STAGE/webui/www-netmonkey/cgi-bin/md" /www-netmonkey/cgi-bin/md
chmod 755 /www-netmonkey/cgi-bin/api.sh /www-netmonkey/cgi-bin/save.sh /www-netmonkey/cgi-bin/md

uci set uhttpd.netmonkey=uhttpd
uci delete uhttpd.netmonkey.listen_http 2>/dev/null || true
uci add_list uhttpd.netmonkey.listen_http='0.0.0.0:8090'
uci set uhttpd.netmonkey.home='/www-netmonkey'
uci set uhttpd.netmonkey.cgi_prefix='/cgi-bin'
uci set uhttpd.netmonkey.index_page='index.html'
uci set uhttpd.netmonkey.rfc1918_filter='0'
uci commit uhttpd

# Enforce strict kids subnet isolation (block 192.168.20.0/24 from :8090 and :8118)
uci -q delete firewall.block_kids_netmonkey || true
uci set firewall.block_kids_netmonkey=rule
uci set firewall.block_kids_netmonkey.name='Block-Kids-NetMonkey'
uci set firewall.block_kids_netmonkey.src='*'
uci set firewall.block_kids_netmonkey.src_ip='192.168.20.0/24'
uci set firewall.block_kids_netmonkey.proto='tcp'
uci set firewall.block_kids_netmonkey.dest_port='8090 8118'
uci set firewall.block_kids_netmonkey.target='DROP'
uci commit firewall
/etc/init.d/firewall reload >/dev/null 2>&1 || true

echo "[4b/6] Installing LuCI Services -> NetMonkey menu & clearing LuCI caches..."
mkdir -p /usr/share/luci/menu.d /www/luci-static/resources/view/netmonkey
cp -f "$STAGE/router/usr/share/luci/menu.d/luci-app-netmonkey.json" /usr/share/luci/menu.d/luci-app-netmonkey.json
cp -f "$STAGE/router/www/luci-static/resources/view/netmonkey/dashboard.js" /www/luci-static/resources/view/netmonkey/dashboard.js
chmod 644 /usr/share/luci/menu.d/luci-app-netmonkey.json /www/luci-static/resources/view/netmonkey/dashboard.js
rm -f /tmp/luci-indexcache
rm -rf /tmp/luci-modulecache/*
/etc/init.d/rpcd restart >/dev/null 2>&1 || true
/etc/init.d/uhttpd restart

echo "[5/6] Installing 30-second fail-open healthcheck cron..."
CRON_FILE="/etc/crontabs/root"
touch "$CRON_FILE"
sed -i '/netmonkey healthcheck/d' "$CRON_FILE"
printf '* * * * * /usr/local/bin/netmonkey healthcheck\n' >> "$CRON_FILE"
printf '* * * * * sleep 30; /usr/local/bin/netmonkey healthcheck\n' >> "$CRON_FILE"
/etc/init.d/cron enable >/dev/null 2>&1 || true
/etc/init.d/cron restart >/dev/null 2>&1 || true

echo "[6/6] Enabling Privoxy HTTPS inspection, restarting Privoxy, and running initial atomic rebuild..."
/etc/init.d/privoxy enable >/dev/null 2>&1 || true
/etc/init.d/privoxy restart >/dev/null 2>&1 || true
/usr/local/bin/netmonkey enable-https
/usr/local/bin/netmonkey rebuild

echo "JIDU6811 Network Monkey installed! Control Board: http://192.168.1.1:8090 (and LuCI -> Services -> NetMonkey)"
