#!/bin/sh
# Low-RAM Dual-Band Isolated Kids Wi-Fi Setup for OpenWrt (JIDU6811 / MT7621A / fw4)
set -eu

KIDS_SSID="Kids-WiFi"
KIDS_PASS="${KIDS_PASS:-ChangeMeStrongPass123}"

# 1. Detect 2.4 GHz and 5 GHz radios automatically
RADIO_2G=""
RADIO_5G=""
for r in radio0 radio1; do
    band=$(uci -q get "wireless.$r.band" || true)
    case "$band" in
        2g) RADIO_2G="$r" ;;
        5g) RADIO_5G="$r" ;;
    esac
done
[ -n "$RADIO_2G" ] || RADIO_2G="radio0"
[ -n "$RADIO_5G" ] || RADIO_5G="radio1"

# 2. Isolated Bridge & Interface (192.168.2.1/24)
uci batch <<EOF
set network.br_kids=device
set network.br_kids.type='bridge'
set network.br_kids.name='br-kids'
set network.br_kids.bridge_empty='1'

set network.kids=interface
set network.kids.device='br-kids'
set network.kids.proto='static'
set network.kids.ipaddr='192.168.2.1'
set network.kids.netmask='255.255.255.0'
commit network
EOF

# 3. Dual-Band Wi-Fi APs (same SSID + password + client & bridge isolation)
uci batch <<EOF
set wireless.kids_2g=wifi-iface
set wireless.kids_2g.device='$RADIO_2G'
set wireless.kids_2g.network='kids'
set wireless.kids_2g.mode='ap'
set wireless.kids_2g.ssid='$KIDS_SSID'
set wireless.kids_2g.encryption='psk2'
set wireless.kids_2g.key='$KIDS_PASS'
set wireless.kids_2g.isolate='1'
set wireless.kids_2g.bridge_isolate='1'
set wireless.kids_2g.disabled='0'

set wireless.kids_5g=wifi-iface
set wireless.kids_5g.device='$RADIO_5G'
set wireless.kids_5g.network='kids'
set wireless.kids_5g.mode='ap'
set wireless.kids_5g.ssid='$KIDS_SSID'
set wireless.kids_5g.encryption='psk2'
set wireless.kids_5g.key='$KIDS_PASS'
set wireless.kids_5g.isolate='1'
set wireless.kids_5g.bridge_isolate='1'
set wireless.kids_5g.disabled='0'
commit wireless
EOF

# 4. Lightweight Dedicated dnsmasq for kids (keeps lan + adblock-lean untouched)
uci batch <<EOF
set dhcp.kids=dhcp
set dhcp.kids.interface='kids'
set dhcp.kids.instance='kids_dns'
set dhcp.kids.dhcpv4='server'
set dhcp.kids.ignore='0'
set dhcp.kids.force='1'
set dhcp.kids.start='100'
set dhcp.kids.limit='100'
set dhcp.kids.leasetime='12h'
delete dhcp.kids.dhcp_option
add_list dhcp.kids.dhcp_option='6,192.168.2.1'

del_list dhcp.@dnsmasq[0].notinterface='kids'
add_list dhcp.@dnsmasq[0].notinterface='kids'
set dhcp.@dnsmasq[0].bind_interfaces='1'

set dhcp.kids_dns=dnsmasq
delete dhcp.kids_dns.interface
add_list dhcp.kids_dns.interface='kids'
delete dhcp.kids_dns.notinterface
add_list dhcp.kids_dns.notinterface='loopback'
delete dhcp.kids_dns.listen_address
add_list dhcp.kids_dns.listen_address='192.168.2.1'
set dhcp.kids_dns.bind_interfaces='1'
set dhcp.kids_dns.localservice='1'
set dhcp.kids_dns.noresolv='1'
set dhcp.kids_dns.cachesize='150'
delete dhcp.kids_dns.server
add_list dhcp.kids_dns.server='1.1.1.3'
add_list dhcp.kids_dns.server='1.0.0.3'
delete dhcp.kids_dns.address
add_list dhcp.kids_dns.address='/www.google.com/216.239.38.120'
add_list dhcp.kids_dns.address='/www.youtube.com/216.239.38.120'
add_list dhcp.kids_dns.address='/m.youtube.com/216.239.38.120'
add_list dhcp.kids_dns.address='/youtubei.googleapis.com/216.239.38.120'
add_list dhcp.kids_dns.address='/youtube.googleapis.com/216.239.38.120'
add_list dhcp.kids_dns.address='/www.youtube-nocookie.com/216.239.38.120'
add_list dhcp.kids_dns.address='/www.bing.com/204.79.197.220'
commit dhcp
EOF

# 5. Firewall Zone, Isolation, Forced DNS Redirect & Study/Sleep Schedules
uci batch <<EOF
set firewall.kids=zone
set firewall.kids.name='kids'
set firewall.kids.network='kids'
set firewall.kids.input='DROP'
set firewall.kids.output='ACCEPT'
set firewall.kids.forward='DROP'

set firewall.kids_wan=forwarding
set firewall.kids_wan.src='kids'
set firewall.kids_wan.dest='wan'

set firewall.kids_dhcp=rule
set firewall.kids_dhcp.name='Allow-Kids-DHCP'
set firewall.kids_dhcp.src='kids'
set firewall.kids_dhcp.proto='udp'
set firewall.kids_dhcp.src_port='68'
set firewall.kids_dhcp.dest_port='67'
set firewall.kids_dhcp.target='ACCEPT'

set firewall.kids_dns=rule
set firewall.kids_dns.name='Allow-Kids-DNS'
set firewall.kids_dns.src='kids'
set firewall.kids_dns.proto='tcp udp'
set firewall.kids_dns.dest_port='53'
set firewall.kids_dns.target='ACCEPT'

set firewall.kids_block_router=rule
set firewall.kids_block_router.name='Block-Kids-Router-Admin'
set firewall.kids_block_router.src='kids'
set firewall.kids_block_router.proto='tcp'
set firewall.kids_block_router.dest_port='22 80 443 8090'
set firewall.kids_block_router.target='DROP'

set firewall.kids_block_lan=rule
set firewall.kids_block_lan.name='Block-Kids-To-LAN'
set firewall.kids_block_lan.src='kids'
set firewall.kids_block_lan.dest='*'
set firewall.kids_block_lan.dest_ip='192.168.1.0/24'
set firewall.kids_block_lan.target='DROP'

set firewall.kids_force_dns=redirect
set firewall.kids_force_dns.name='Force-Kids-DNS'
set firewall.kids_force_dns.src='kids'
set firewall.kids_force_dns.proto='tcp udp'
set firewall.kids_force_dns.src_dport='53'
set firewall.kids_force_dns.dest_ip='192.168.2.1'
set firewall.kids_force_dns.dest_port='53'
set firewall.kids_force_dns.target='DNAT'

set firewall.kids_study_block=rule
set firewall.kids_study_block.name='Kids-Study-Hours-Block'
set firewall.kids_study_block.src='kids'
set firewall.kids_study_block.dest='wan'
set firewall.kids_study_block.start_time='17:00:00'
set firewall.kids_study_block.stop_time='19:00:00'
set firewall.kids_study_block.weekdays='Mon Tue Wed Thu Fri'
set firewall.kids_study_block.utc_time='0'
set firewall.kids_study_block.target='REJECT'

set firewall.kids_sleep_night=rule
set firewall.kids_sleep_night.name='Kids-Sleep-Night-Block'
set firewall.kids_sleep_night.src='kids'
set firewall.kids_sleep_night.dest='wan'
set firewall.kids_sleep_night.start_time='22:00:00'
set firewall.kids_sleep_night.stop_time='23:59:59'
set firewall.kids_sleep_night.utc_time='0'
set firewall.kids_sleep_night.target='REJECT'

set firewall.kids_sleep_morning=rule
set firewall.kids_sleep_morning.name='Kids-Sleep-Morning-Block'
set firewall.kids_sleep_morning.src='kids'
set firewall.kids_sleep_morning.dest='wan'
set firewall.kids_sleep_morning.start_time='00:00:00'
set firewall.kids_sleep_morning.stop_time='07:00:00'
set firewall.kids_sleep_morning.utc_time='0'
set firewall.kids_sleep_morning.target='REJECT'
commit firewall
EOF

# 6. nftables DoT (853) + Public DoH Bypass Guard (loaded natively by fw4)
cat <<'EOF' > /etc/nftables.d/30-kids-dns-guard.nft
chain kids_dns_guard {
    type filter hook forward priority filter - 5; policy accept;
    iifname "br-kids" tcp dport 853 reject with tcp reset
    iifname "br-kids" udp dport 853 reject
    iifname "br-kids" ip daddr {
        1.1.1.1, 1.0.0.1,
        8.8.8.8, 8.8.4.4,
        9.9.9.9, 149.112.112.112,
        94.140.14.14, 94.140.15.15,
        208.67.222.222, 208.67.220.220
    } tcp dport 443 drop
    iifname "br-kids" ip daddr {
        1.1.1.1, 1.0.0.1,
        8.8.8.8, 8.8.4.4,
        9.9.9.9, 149.112.112.112,
        94.140.14.14, 94.140.15.15,
        208.67.222.222, 208.67.220.220
    } udp dport 443 drop
}
EOF

/etc/init.d/network reload
wifi reload
/etc/init.d/dnsmasq restart
/etc/init.d/firewall restart
