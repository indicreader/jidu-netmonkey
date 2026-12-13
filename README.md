# JIDU6811 Network Monkey

Offline-first, zero-flash-wear, modular network-level userscript injector and device-specific web optimizer for OpenWrt (`JIDU6811`, `192.168.1.1`) paired with `/mnt/sda1`.

## Screenshots

### Control Board (`:8090`)
![NetMonkey Control Board](screenshots/control-board.png)

### Live Script Test Lab (`/test.html` & Top-Left Options Menu)
![NetMonkey Test Lab](screenshots/test-lab.png)

## Architecture
- **HTTP Intercept & Proxy:** `table inet netmonkey` (`nftables`) redirects LAN HTTP (`tcp dport 80`) to Privoxy (`8118`) while excluding RFC1918, loopback, and link-local destinations.
- **Zero Flash Wear:** All scripts, profiles, plugins, and Last-Known-Good (`LKG`) backups live on `/mnt/sda1/share/userscripts/`. `/etc/privoxy/` stays under 15 KB. Memory swap uses `zram-swap` only.
- **4-Layer Safety Valve:**
  1. Per-plugin isolated `eval(atob(...))` + `try/catch` + 150 ms execution budget (`sessionStorage['__jm_tripped_<plugin>']` + `jm:plugin-tripped`).
  2. Loop-step guard (`__ops > 50000`) + throttled `window.JM.observe()` (max 10 callbacks/sec).
  3. Atomic `netmonkey rebuild` with `privoxy --config-test` and automatic `user.filter.lkg` rollback.
  4. 30-second cron `netmonkey healthcheck` (fail-open teardown if Privoxy hangs > 2s).

## Quick Setup
1. From Windows, run:
   ```bat
   deploy\deploy.bat
   ```
2. Open the **Visual Control Board**: `http://192.168.1.1:8090` (bound to `0.0.0.0:8090` for phones, laptops, Kindle, and Tailscale/VPN clients), **or** log into LuCI (`http://192.168.1.1/cgi-bin/luci`) and open **Services → NetMonkey**.
3. Click **ON** to activate HTTP interception.

## Managing & Uploading Plugins
- **In-Browser Upload (Mobile & Desktop):** Click **Upload `.js`** next to **+ New Plugin** in the Control Board to select one or more `.js` files; they are uploaded directly via `POST /cgi-bin/api.sh?action=save_plugin&name=<filename>` and automatically compiled with `netmonkey rebuild`.
- **Samba Share:** Access `/mnt/sda1/share/userscripts/` from Windows File Explorer:
`\\192.168.1.1\share\userscripts\` (or `\\192.168.1.1\LocalShare\userscripts\`)

- `core/core.js` — Civic/legal scanner, PDF extractor, and Shadow DOM toolbar.
- `profiles/` — `kindle.js`, `jio-stb.js`, `mobile.js`.
- `plugins/` — Custom `.js` plugins (rename to `.js.disabled` or toggle in the Control Board).

## Recovery & Rollback
- **Control Board:** Click **OFF** or **ROLLBACK**.
- **SSH (`ssh root@192.168.1.1`):**
  ```sh
  netmonkey off
  netmonkey rollback
  ```
- **LKG Backups:** Stored at `/mnt/sda1/share/userscripts/backups/user.filter.lkg` (and mirrored/accessible under `/mnt/sda1/backups/` if configured).
