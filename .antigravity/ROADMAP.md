# JIDU6811 Network Monkey — Implementation Roadmap

## Phase 1: Skeleton & Workspace Scaffolding
- [x] Create `jidu-netmonkey/` directory layout (`router/`, `usb/`, `webui/`, `deploy/`, `.antigravity/`)
- [x] Create `router/etc/privoxy/config.template` with `buffer-limit 2048` and intercept settings
- [x] Create `router/etc/privoxy/user.action` (captive portal whitelist, binary bypass, `+prevent-compression`, CSP header crunch)
- [x] Create `router/etc/privoxy/user.filter.template` (strip `<meta http-equiv="Content-Security-Policy">`, inject Base64 payload before `</body>` with `<body[^>]*>` and `</head>` fallbacks)
- [x] Verify directory structure and template syntax

## Phase 2: Network Interception & `fw4` Hotplug Engine (`netmonkey` CLI)
- [x] Create `router/usr/local/bin/netmonkey` (`on`, `off`, `status`, `rebuild`, `healthcheck`, `rollback`, `cert-gen`)
- [x] Implement `table inet netmonkey` nftables HTTP port 80 intercept for IPv4 (`192.168.1.1:8118`) and IPv6 (`[::]:8118`) excluding RFC1918, loopback, and link-local ranges
- [x] Create `router/etc/hotplug.d/iface/99-netmonkey` for `fw4` reload re-attachment when `/tmp/netmonkey.enabled` exists
- [x] Verify `sh -n` syntax on `netmonkey` and `99-netmonkey`

## Phase 3: Atomic Compiler & 4-Layer Safety Valve
- [x] Implement `netmonkey rebuild` with `/mnt/sda1/share/userscripts` mount check and LKG backup (`backups/user.filter.lkg`)
- [x] Wrap each plugin in isolated IIFE + `try/catch` + 150 ms execution-budget timer (`sessionStorage['__jm_tripped_<plugin>']` + `jm:plugin-tripped`)
- [x] Inject loop-step guard (`__ops > 50000`) into plugin `while`/`for` loops and provide `window.JM.observe` (max 10 callbacks/sec)
- [x] Atomic compile to `/tmp/user.filter.new`, `privoxy --config-test`, `mv` to `/etc/privoxy/user.filter`, `SIGHUP` Privoxy, and auto-rollback on failure
- [x] Implement `netmonkey healthcheck` (2s timeout on `http://127.0.0.1:8118`, fail-open nftables teardown + LKG restore)
- [x] Verify compiler against mock syntax-error and infinite-loop plugins

## Phase 4: Core Civic/Legal Scanner & Device Profiles (ES5 / Shadow DOM)
- [x] Create `usb/userscripts/core.js` (ES5/ES2015-safe, `window.top !== window.self` guard, HTML entities, Shadow DOM root via `MutationObserver`)
- [x] Implement `.gov.in`/`.nic.in` Minimalist Mode, PDFs extractor (+ Save to USB), Legal Terms detector, Clean Text mode, and Safety Valve status/reset
- [x] Create device profiles: `kindle.js` (`192.168.1.30`), `jio-stb.js` (`192.168.1.40`), `mobile.js` (`192.168.1.20`)
- [x] Verify ES5 syntax compliance, regex extraction, and Shadow DOM creation

## Phase 5: Visual Control Board Backend (Zero-RAM `uhttpd` CGI API)
- [x] Create `webui/www-netmonkey/cgi-bin/api.sh` (`status`, `list`, `save_plugin`, `toggle_plugin`, `delete_plugin`, `rebuild`, `rollback`, `power`) with path-traversal sanitization and optional PIN header check
- [x] Create `webui/www-netmonkey/cgi-bin/save.sh` (CORS-enabled article/PDF saver to `/mnt/sda1/share/books/`)
- [x] Verify `sh -n` and mock CGI environment tests

## Phase 6: Visual Control Board Frontend (`http://192.168.1.1:8090`)
- [x] Create `webui/www-netmonkey/index.html` (light-themed, zero external CDN dependencies, responsive)
- [x] Implement Top Telemetry & Master Control Strip, Active Scripts & Circuit-Breaker Matrix, In-Browser Plugin Studio, and Connected Devices & Profile Mapper
- [x] Audit for zero external CDN dependencies and responsive layout

## Phase 7: One-Click Deployment Scripts, Docs & Final Audit
- [x] Create `deploy/install.sh` (`apk` install `privoxy` + `zram-swap`, `uhttpd` port `8090`, 30s healthcheck cron, permissions, initial `netmonkey rebuild`)
- [x] Create `deploy/deploy.bat` (`scp -O -r` transfer + remote `install.sh` execution)
- [x] Create `README.md` with setup, Samba path, Control Board URL, and recovery docs
- [x] Final audit of `.antigravity/ROADMAP.md`

## Phase 8: Advanced Modular Plugins Pack (`usb/userscripts/plugins/`)
- [x] Create `paywall-surgery.js` (blur/overlay/overflow removal + `__NEXT_DATA__`/`__INITIAL_STATE__`/`data-*` doc extraction)
- [x] Create `web-to-epub-bridge.js` (in-memory Store-mode ZIP `.epub` builder + `POST` to `save.sh`)
- [x] Create `spa-xray.js` (`fetch`/`XHR` JSON logger + `__NEXT_DATA__`/`_buildManifest.js` route drawer)
- [x] Create `device-handoff.js` (`Teleport` button + `handoff_save`/`handoff_load` CGI endpoints + auto-scroll resume)
- [x] Create `table-liberator.js` (`>5` row table `[CSV]` badge + `rowspan`/`colspan` 2D matrix exporter)
- [x] Create `eink-canvas-crusher.js.disabled` (Kindle 1-bit high-contrast threshold filter, disabled by default)
- [x] Verify ES5 compliance across all 6 plugins and `sh -n` + mock handoff CGI tests

## Phase 9: 2.4 GHz & Repeater Device Detection Fix
- [x] Runtime `ubus call network.wireless status` + `jsonfilter` (`2g`/`5g`) with `/sys/class/net/phy*-ap*` + `iw dev` channel fallback
- [x] Merge `/tmp/dhcp.leases` + `ip neigh show dev br-lan` (`REACHABLE|STALE|DELAY`), deduplicated by MAC/IP (`LAN/Repeater` band)
- [x] Lowercase MAC normalization + locally-administered bit check (`[26ae]` -> `randomizedMac: true`)
- [x] Auto-refresh `/tmp/netmonkey-bands.json` in `api.sh?action=status` when missing or >15s stale
- [x] Distinct color-coded `2.4G`, `5G`, and `LAN/Repeater` badges in `index.html`
- [x] Validate `sh -n` and deploy via `deploy/deploy.bat`

## Phase 10: BPC News Engine (`paywall-surgery.js` + Privoxy `user.action`)
- [x] Add BPC cookie crunch & Google referer action block for 24 Indian/global metered news domains in `router/etc/privoxy/user.action`
- [x] Upgrade `paywall-surgery.js` with JSON-LD `articleBody` restorer, Piano/ad/paywall stripper, `localStorage` meter cleaner, and `window.JM.observe` SPA guard
- [x] Verify ES5 compliance, Privoxy `<15 KB` footprint, and deploy via `deploy/deploy.bat`

## Phase 11: Server-Side Privoxy `kindle-diet` HTML Stripper
- [x] Add `CLIENT-HEADER-TAGGER: kindle-ua` and `FILTER: kindle-diet` in `router/etc/privoxy/user.filter.template`
- [x] Target `TAG:^KINDLE-DEVICE$` in `router/etc/privoxy/user.action` (`+filter{kindle-diet} -filter{netmonkey-inject}`)
- [x] Compile lightweight `__KINDLE_B64_PAYLOAD__` (`core.js` + `kindle.js`) in `netmonkey rebuild`
- [x] Verify `sh -n`, Privoxy `--config-test`, and deploy via `deploy/deploy.bat`

## Phase 12: Privoxy HTTPS Inspection (`+https-inspection`) & USB Cert Cache
- [x] Install `openssl-util` and `ca-bundle` in `deploy/install.sh`
- [x] Implement `cmd_cert_gen` (RSA-2048 Root CA in `/mnt/sda1/share/userscripts/ca/`, published to `/www-netmonkey/netmonkey-ca.crt`) and `cmd_enable_https` (probes `FEATURE_HTTPS_INSPECTION`, configures UCI `/etc/config/privoxy`)
- [x] Add Root CA download button & setup guide to `webui/www-netmonkey/index.html`
- [x] Validate `sh -n`, fix `kindle-diet` `#` comment parsing, and deploy via `deploy/deploy.bat` (Note: stock OpenWrt `privoxy-4.2.0-r1` lacks `FEATURE_HTTPS_INSPECTION`, so TLS bumping is safely skipped while HTTP + Root CA remain active)

## Phase 13: Privoxy Startup & `nftables` Persistence Hardening
- [x] Move RSA-2048 CA key to `/etc/privoxy/ca/` (`chown privoxy:privoxy`, `chmod 700/600`) to avoid FAT32 permission issues
- [x] Probe `FEATURE_HTTPS_INSPECTION` and cleanly strip `+https-inspection` / `ca_*` on non-TLS OpenWrt `privoxy-4.2.0-r1`
- [x] Bind `127.0.0.1:8118`, `192.168.1.1:8118`, `[::1]:8118` with `permit_access` for `127.0.0.1` and `192.168.1.0/24`
- [x] Wire `/etc/hotplug.d/iface/99-netmonkey` and `/etc/hotplug.d/firewall/99-netmonkey` for `fw4` reloads
- [x] Validate `sh -n`, deploy via `deploy/deploy.bat`, and verify 60-second persistence across two 30s cron cycles

## Phase 14: Legal Acts Finder (#490080) & PDF Finder (#489200) Plugins
- [x] Port #489200 to `usb/userscripts/plugins/pdf-finder-downloader.js` (`Array.prototype.slice.call` fix, inline `[⬇️]` / `[💾 USB]` / `[-]` pills, `>2` PDFs floating bar, `window.JM.observe`)
- [x] Port #490080 to `usb/userscripts/plugins/legal-acts-finder.js` (ES5 + Shadow DOM drawer, `Alt+Shift+L`, `@media print` hide, `IN`/`UK`/`US`/`INT` sniffing, `BNS`/`BNSS`/`BSA`/`IPC`/`CrPC`/case citations, India Code / SCI / eCourts / `.gov.in` PDF links, `localStorage['nm_la_*']`)
- [x] Add `action=legal_lookup` in `webui/www-netmonkey/cgi-bin/api.sh` and register starter templates in `webui/www-netmonkey/index.html`
- [x] Validate `sh -n`, deploy via `deploy/deploy.bat`, and run `netmonkey rebuild`

## Phase 15: Vivaldi-Style RSS Auto-Detector & In-Place Reader (`rss-auto-reader.js`)
- [x] Add `action=rss_fetch` in `webui/www-netmonkey/cgi-bin/api.sh` (scheme/SSRF validation, `curl` to `/tmp/nm-rss-fetch.xml`, `ucode` RSS 2.0 & Atom parser with entity decoding and script/pixel stripping)
- [x] Create `usb/userscripts/plugins/rss-auto-reader.js` (ES5-safe feed discovery filtering `/comments/feed/`, `📰 RSS View` pill + `Auto` checkbox in `localStorage['nm_rss_autoreload']`, in-place `68ch` light reader with feed switcher & `↩ Original Page`)
- [x] Register in `webui/www-netmonkey/index.html`, validate `sh -n`, deploy via `deploy/deploy.bat`, and run `netmonkey rebuild`

## Phase 16: Jio STB Fast-Path Bypass & Streaming/DNS Optimization
- [x] Add Jio STB MAC/IP (`0c:f0:7b:ea:f2:b6` / `192.168.1.167`) bypass in `router/usr/local/bin/netmonkey` (`attach_nft`)
- [x] Add streaming/image/font bypasses (`.m3u8`, `.ts`, `.mpd`, `.m4s`, `.jpg`, `.png`, `.webp`, etc.) in `router/etc/privoxy/user.action`
- [x] Configure `dnsmasq` DHCP tag (`jiostb` -> `1.1.1.1,8.8.8.8`) and allow `acs.oss.jio.com` while keeping OTA blocks (`fota/stbupdate/ota.jio.com`)
- [x] Validate `sh -n`, deploy via `deploy/deploy.bat`, enable `netmonkey on`, and verify `nft` + `dnsmasq`

## Phase 17 (P0): Client-Side `.js` Upload, Universal `0.0.0.0:8090` & LuCI Integration
- [x] Add **Upload `.js`** button + hidden `<input type="file" accept=".js" multiple>` and mobile-responsive viewport styling in `webui/www-netmonkey/index.html`
- [x] Harden `save_plugin` in `webui/www-netmonkey/cgi-bin/api.sh` (`sed 's/[^a-zA-Z0-9._-]//g'`, strict `*.js` check, `dd bs=1 count="$CONTENT_LENGTH"`, JSON `{"status":"ok","file":"..."}`)
- [x] Bind `uhttpd.netmonkey.listen_http='0.0.0.0:8090'` in `deploy/install.sh` and add Privoxy bypass for `192.168.1.1` / `.192.168.1.1` in `router/etc/privoxy/user.action`
- [x] Add LuCI `Services -> NetMonkey` menu (`router/usr/share/luci/menu.d/luci-app-netmonkey.json`) and view (`router/www/luci-static/resources/view/netmonkey/dashboard.js`) with HTTP `:8090` iframe + fullscreen button, cache clearing, and service restarts
