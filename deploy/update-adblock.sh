#!/bin/sh
set -eu

fetch_hosts() {
    url="$1"
    out="$2"
    tmp="$out.tmp"
    uclient-fetch -q -O "$tmp" "$url"
    grep '^0\.0\.0\.0 ' "$tmp" | grep -v '0\.0\.0\.0 0\.0\.0\.0' > "$tmp.clean"
    rm -f "$tmp"
    [ -s "$tmp.clean" ]
    mv -f "$tmp.clean" "$out"
}

fetch_hosts "https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts" "/mnt/sda1/share/adblock.hosts"
fetch_hosts "https://raw.githubusercontent.com/StevenBlack/hosts/master/alternates/fakenews-gambling-porn/hosts" "/mnt/sda1/share/adblock-kids.hosts"

/etc/init.d/dnsmasq restart
