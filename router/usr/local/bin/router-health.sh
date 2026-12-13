#!/bin/sh
# Scheduled OpenWrt router health & self-healing script (safe for low-RAM routers)
set -eu

LOG_FILE="/tmp/router-health.log"
MIN_AVAIL_KB=45000

log_health() {
    ts=$(date '+%Y-%m-%d %H:%M:%S')
    printf '%s %s\n' "$ts" "$1" >> "$LOG_FILE"
    logger -t router-health "$1" 2>/dev/null || true
}

# 1. Reclaim clean page/slab caches only if MemAvailable drops below ~44 MB
avail_kb=$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo 2>/dev/null || echo 0)
if [ "${avail_kb:-0}" -gt 0 ] && [ "$avail_kb" -lt "$MIN_AVAIL_KB" ]; then
    sync
    echo 3 > /proc/sys/vm/drop_caches 2>/dev/null || true
    new_avail=$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo 2>/dev/null || echo 0)
    log_health "Low MemAvailable (${avail_kb}KB < ${MIN_AVAIL_KB}KB); dropped caches -> ${new_avail}KB"
fi

# 2. Ensure core DNS services are alive
if ! pidof dnsmasq >/dev/null 2>&1; then
    log_health "dnsmasq down; restarting"
    /etc/init.d/dnsmasq restart 2>/dev/null || true
fi

if [ -x /etc/init.d/nextdns ] && /etc/init.d/nextdns enabled 2>/dev/null; then
    if ! pidof nextdns >/dev/null 2>&1; then
        log_health "nextdns down; restarting"
        /etc/init.d/nextdns restart 2>/dev/null || true
    fi
fi

# 3. Clean stale temporary files older than 60 min (never touch active state files)
find /tmp -maxdepth 1 -type f \( -name 'netmonkey.*.tmp' -o -name '*.tmp' \) -mmin +60 -delete 2>/dev/null || true

# 4. Warn on high disk or conntrack utilization
overlay_pct=$(df -P /overlay 2>/dev/null | awk 'NR==2 {gsub(/%/,"",$5); print $5}')
if [ -n "${overlay_pct:-}" ] && [ "$overlay_pct" -ge 85 ] 2>/dev/null; then
    log_health "WARNING: /overlay disk usage at ${overlay_pct}%"
fi

usb_pct=$(df -P /mnt/sda1 2>/dev/null | awk 'NR==2 {gsub(/%/,"",$5); print $5}')
if [ -n "${usb_pct:-}" ] && [ "$usb_pct" -ge 90 ] 2>/dev/null; then
    log_health "WARNING: /mnt/sda1 disk usage at ${usb_pct}%"
fi

ct_cur=$(cat /proc/sys/net/netfilter/nf_conntrack_count 2>/dev/null || echo 0)
ct_max=$(cat /proc/sys/net/netfilter/nf_conntrack_max 2>/dev/null || echo 0)
if [ "${ct_max:-0}" -gt 0 ] && [ $((ct_cur * 100 / ct_max)) -ge 80 ] 2>/dev/null; then
    log_health "WARNING: conntrack high (${ct_cur}/${ct_max})"
fi

# 5. Cap /tmp/router-health.log at 100 lines
if [ -f "$LOG_FILE" ]; then
    tail -n 100 "$LOG_FILE" > "${LOG_FILE}.new" 2>/dev/null && mv -f "${LOG_FILE}.new" "$LOG_FILE" || true
fi
