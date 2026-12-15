local ConfirmBox = require("ui/widget/confirmbox")
local DataStorage = require("datastorage")
local Dispatcher = require("dispatcher")
local InfoMessage = require("ui/widget/infomessage")
local LuaSettings = require("luasettings")
local Menu = require("ui/widget/menu")
local UIManager = require("ui/widget/uimanager")
local WidgetContainer = require("ui/widget/container/widgetcontainer")
local lfs = require("libs/libkoreader-lfs")
local _ = require("gettext")

local MAX_ARTICLE_BYTES = 512 * 1024
local MAX_ARTICLES_PER_ISSUE = 40
local ARTICLE_EXTS = {
    html = true,
    htm  = true,
    md   = true,
    txt  = true,
}

local NewsDigest = WidgetContainer:extend{
    name = "newsdigest",
    is_doc_only = false,
}

-- ============================================================================
-- Lua 5.1 / LuaJIT 2.1 CRC-32 & Little-Endian Binary Packing
-- ============================================================================

local ok_bit, bit = pcall(require, "bit")

local crc_table
local function init_crc_table()
    if crc_table then return end
    crc_table = {}
    if ok_bit and bit then
        for i = 0, 255 do
            local c = i
            for _k = 1, 8 do
                if bit.band(c, 1) ~= 0 then
                    c = bit.bxor(bit.rshift(c, 1), 0xEDB88320)
                else
                    c = bit.rshift(c, 1)
                end
            end
            crc_table[i] = c
        end
    else
        for i = 0, 255 do
            local c = i
            for _k = 1, 8 do
                if (c % 2) == 1 then
                    c = math.floor(c / 2)
                    -- Arithmetic XOR fallback
                    local poly = 0xEDB88320
                    local res, p = 0, 1
                    local a, b = c, poly
                    while a > 0 or b > 0 do
                        local ra, rb = a % 2, b % 2
                        if ra ~= rb then res = res + p end
                        a = math.floor(a / 2)
                        b = math.floor(b / 2)
                        p = p * 2
                    end
                    c = res
                else
                    c = math.floor(c / 2)
                end
            end
            crc_table[i] = c
        end
    end
end

local function crc32(str)
    init_crc_table()
    local len = #str
    if ok_bit and bit then
        local c = 0xFFFFFFFF
        for i = 1, len do
            local b = string.byte(str, i)
            c = bit.bxor(crc_table[bit.band(bit.bxor(c, b), 0xFF)], bit.rshift(c, 8))
        end
        c = bit.bxor(c, 0xFFFFFFFF)
        if c < 0 then c = c + 4294967296 end
        return c
    else
        local c = 4294967295
        for i = 1, len do
            local b = string.byte(str, i)
            local low = c % 256
            -- xor low byte
            local x, p, aa, bb = 0, 1, low, b
            while aa > 0 or bb > 0 do
                if (aa % 2) ~= (bb % 2) then x = x + p end
                aa = math.floor(aa / 2)
                bb = math.floor(bb / 2)
                p = p * 2
            end
            local tbl = crc_table[x]
            local hi = math.floor(c / 256)
            local nx, np = 0, 1
            local ta, tb = tbl, hi
            while ta > 0 or tb > 0 do
                if (ta % 2) ~= (tb % 2) then nx = nx + np end
                ta = math.floor(ta / 2)
                tb = math.floor(tb / 2)
                np = np * 2
            end
            c = nx
        end
        return 4294967295 - c
    end
end

local function u16le(n)
    n = n % 65536
    return string.char(n % 256, math.floor(n / 256) % 256)
end

local function u32le(n)
    n = n % 4294967296
    local b0 = n % 256
    local b1 = math.floor(n / 256) % 256
    local b2 = math.floor(n / 65536) % 256
    local b3 = math.floor(n / 16777216) % 256
    return string.char(b0, b1, b2, b3)
end

-- ============================================================================
-- Streaming Pure-Lua ZIP Writer (OCF EPUB Compliant)
-- ============================================================================

local function open_streaming_zip(out_path)
    local f, err = io.open(out_path, "wb")
    if not f then return nil, err end

    local entries = {}
    local offset = 0
    local now = os.date("*t")
    local dos_time = (now.hour * 2048) + (now.min * 32) + math.floor(now.sec / 2)
    local dos_date = ((math.max(now.year, 1980) - 1980) * 512) + (now.month * 32) + now.day

    local writer = {}
    function writer:add_entry(name, data)
        data = data or ""
        local crc = crc32(data)
        local sz = #data
        local nlen = #name
        local lfh = table.concat({
            "PK\003\004",
            u16le(20),       -- version needed
            u16le(0),        -- flags
            u16le(0),        -- compression: 0 (STORE)
            u16le(dos_time),
            u16le(dos_date),
            u32le(crc),
            u32le(sz),
            u32le(sz),
            u16le(nlen),
            u16le(0),        -- extra len
            name,
        })
        f:write(lfh)
        if sz > 0 then
            f:write(data)
        end
        table.insert(entries, {
            name = name,
            crc = crc,
            size = sz,
            offset = offset,
        })
        offset = offset + #lfh + sz
    end

    function writer:finish()
        local cd_offset = offset
        local cd_size = 0
        for _i, e in ipairs(entries) do
            local cdh = table.concat({
                "PK\001\002",
                u16le(20),       -- version made by
                u16le(20),       -- version needed
                u16le(0),        -- flags
                u16le(0),        -- STORE
                u16le(dos_time),
                u16le(dos_date),
                u32le(e.crc),
                u32le(e.size),
                u32le(e.size),
                u16le(#e.name),
                u16le(0),
                u16le(0),
                u16le(0),
                u16le(0),
                u32le(0),
                u32le(e.offset),
                e.name,
            })
            f:write(cdh)
            cd_size = cd_size + #cdh
        end
        local eocd = table.concat({
            "PK\005\006",
            u16le(0),
            u16le(0),
            u16le(#entries),
            u16le(#entries),
            u32le(cd_size),
            u32le(cd_offset),
            u16le(0),
        })
        f:write(eocd)
        f:close()
    end

    function writer:abort()
        pcall(function() f:close() end)
        pcall(function() os.remove(out_path) end)
    end

    return writer, nil
end

-- ============================================================================
-- Path & Settings Helpers
-- ============================================================================

local function safe_mkdir(dir)
    if lfs.attributes(dir, "mode") == "directory" then
        return true
    end
    local ok = pcall(function() lfs.mkdir(dir) end)
    return ok and lfs.attributes(dir, "mode") == "directory"
end

local function resolve_home_dir()
    if _G.G_reader_settings and _G.G_reader_settings.readSetting then
        local home = _G.G_reader_settings:readSetting("home_dir")
        if home and home ~= "" and lfs.attributes(home, "mode") == "directory" then
            return home
        end
    end
    if DataStorage.getDataDir then
        local d = DataStorage:getDataDir()
        if d and d ~= "" and lfs.attributes(d, "mode") == "directory" then
            return d
        end
    end
    return DataStorage:getSettingsDir()
end

local function get_paths()
    local home = resolve_home_dir()
    return {
        home = home,
        inbox = home .. "/NewsInbox",
        archived = home .. "/NewsInbox/archived",
        digests = home .. "/NewsDigests",
    }
end

local function safe_open_settings(path)
    local ok, s = pcall(function() return LuaSettings:open(path) end)
    if ok and s then return s end
    return nil
end

local function get_auto_archive()
    local s = safe_open_settings(DataStorage:getSettingsDir() .. "/newsdigest_settings.lua")
    if not s then return true end
    local v = s:readSetting("auto_archive")
    if v == nil then return true end
    return v == true
end

local function set_auto_archive(val)
    local s = safe_open_settings(DataStorage:getSettingsDir() .. "/newsdigest_settings.lua")
    if not s then return end
    s:saveSetting("auto_archive", val == true)
    s:flush()
end

-- ============================================================================
-- XML / HTML / Markdown Sanitization & Parsing
-- ============================================================================

local function xml_escape(s)
    if not s or s == "" then return "" end
    -- Strip invalid XML 1.0 control chars (keep \t \n \r)
    local out = s:gsub("[%z\1-\8\11\12\14-\31]", "")
    out = out:gsub("&", "&amp;")
    out = out:gsub("<", "&lt;")
    out = out:gsub(">", "&gt;")
    out = out:gsub('"', "&quot;")
    out = out:gsub("'", "&#39;")
    return out
end

local ENTITY_MAP = {
    amp = "&",
    lt = "<",
    gt = ">",
    quot = '"',
    apos = "'",
    nbsp = " ",
    mdash = "—",
    ndash = "–",
    hellip = "...",
    lsquo = "'",
    rsquo = "'",
    ldquo = '"',
    rdquo = '"',
}

local function decode_html_entities(s)
    if not s or s == "" then return "" end
    local out = s:gsub("&([%a]+);", function(name)
        return ENTITY_MAP[name:lower()] or ("&" .. name .. ";")
    end)
    out = out:gsub("&#(%d+);", function(num)
        local n = tonumber(num)
        if n == 38 then return "&"
        elseif n == 60 then return "<"
        elseif n == 62 then return ">"
        elseif n == 34 then return '"'
        elseif n == 39 then return "'"
        elseif n == 160 then return " "
        elseif n and n >= 32 and n < 127 then return string.char(n)
        end
        return " "
    end)
    out = out:gsub("&#x([%da-fA-F]+);", function(hex)
        local n = tonumber(hex, 16)
        if n == 39 then return "'"
        elseif n and n >= 32 and n < 127 then return string.char(n)
        end
        return " "
    end)
    return out
end

local function case_insensitive_pattern(tag)
    local out = {}
    for i = 1, #tag do
        local c = tag:sub(i, i)
        if c:match("%a") then
            table.insert(out, "[" .. c:lower() .. c:upper() .. "]")
        else
            table.insert(out, c)
        end
    end
    return table.concat(out)
end

local function strip_html_block_tag(html, tag)
    local open_p = "<" .. case_insensitive_pattern(tag) .. "[^>]*>"
    local close_p = "</" .. case_insensitive_pattern(tag) .. "%s*>"
    -- Remove balanced/unbalanced occurrences safely
    return (html:gsub(open_p .. ".-" .. close_p, " "))
end

local function count_words(text)
    local count = 0
    for _w in text:gmatch("%S+") do
        count = count + 1
    end
    return count
end

local function parse_html_article(raw, fallback_title)
    local title = fallback_title
    local t_pat = "<" .. case_insensitive_pattern("title") .. "[^>]*>(.-)</" .. case_insensitive_pattern("title") .. "%s*>"
    local extracted_title = raw:match(t_pat)
    if extracted_title then
        extracted_title = decode_html_entities(extracted_title:gsub("<[^>]+>", "")):gsub("%s+", " "):gsub("^%s+", ""):gsub("%s+$", "")
        if extracted_title ~= "" then
            title = extracted_title
        end
    end

    local body = raw
    local body_match = raw:match("<" .. case_insensitive_pattern("body") .. "[^>]*>(.*)</" .. case_insensitive_pattern("body") .. "%s*>")
    if body_match then
        body = body_match
    end

    -- Strip comments and boilerplate blocks
    body = body:gsub("<!%-%-.-%-%->", " ")
    for _i, tag in ipairs({ "script", "style", "nav", "header", "footer", "aside", "noscript", "svg" }) do
        body = strip_html_block_tag(body, tag)
    end

    -- Replace semantic block boundaries with unambiguous internal markers before stripping tags
    local blocks = {}
    local function push_block(btag, text_chunk)
        local clean = decode_html_entities(text_chunk:gsub("<[^>]+>", " "))
        clean = clean:gsub("%s+", " "):gsub("^%s+", ""):gsub("%s+$", "")
        if clean ~= "" then
            table.insert(blocks, { tag = btag, text = clean })
        end
    end

    -- Normalize block tags to newlines with markers
    local norm = body
    local block_tags = { "h1", "h2", "h3", "blockquote", "li", "p", "div" }
    for _i, bt in ipairs(block_tags) do
        local op = "<" .. case_insensitive_pattern(bt) .. "[^>]*>"
        local cl = "</" .. case_insensitive_pattern(bt) .. "%s*>"
        local out_tag = (bt == "h1" or bt == "h2") and "h2" or (bt == "h3" and "h3" or (bt == "blockquote" and "blockquote" or "p"))
        norm = norm:gsub(op, "\n@@BLOCK:" .. out_tag .. "@@")
        norm = norm:gsub(cl, "\n@@END@@")
    end
    norm = norm:gsub("<[Bb][Rr]%s*/?>", " ")
    norm = norm:gsub("<[^>]+>", " ")

    local current_tag = "p"
    local current_buf = {}
    for line in (norm .. "\n"):gmatch("([^\n]*)\n") do
        local mtag, rest = line:match("^@@BLOCK:([%w]+)@@(.*)$")
        if mtag then
            if #current_buf > 0 then
                push_block(current_tag, table.concat(current_buf, " "))
                current_buf = {}
            end
            current_tag = mtag
            if rest and rest ~= "" then
                table.insert(current_buf, rest)
            end
        elseif line:find("^@@END@@") then
            if #current_buf > 0 then
                push_block(current_tag, table.concat(current_buf, " "))
                current_buf = {}
            end
            current_tag = "p"
        else
            local trimmed = line:gsub("^%s+", ""):gsub("%s+$", "")
            if trimmed ~= "" then
                table.insert(current_buf, trimmed)
            end
        end
    end
    if #current_buf > 0 then
        push_block(current_tag, table.concat(current_buf, " "))
    end

    if #blocks == 0 then
        local fallback_txt = decode_html_entities(body:gsub("<[^>]+>", " ")):gsub("%s+", " "):gsub("^%s+", ""):gsub("%s+$", "")
        if fallback_txt ~= "" then
            table.insert(blocks, { tag = "p", text = fallback_txt })
        end
    end

    local xhtml_parts = {}
    local total_words = 0
    for _i, b in ipairs(blocks) do
        total_words = total_words + count_words(b.text)
        table.insert(xhtml_parts, string.format("<%s>%s</%s>", b.tag, xml_escape(b.text), b.tag))
    end

    local est_min = math.max(1, math.floor(total_words / 220 + 0.5))
    return title, table.concat(xhtml_parts, "\n"), total_words, est_min
end

local function parse_text_or_md_article(raw, fallback_title)
    local norm = raw:gsub("\r\n", "\n"):gsub("\r", "\n")
    local title
    local blocks = {}
    local para = {}

    local function flush_para()
        if #para > 0 then
            local joined = table.concat(para, " "):gsub("%s+", " "):gsub("^%s+", ""):gsub("%s+$", "")
            if joined ~= "" then
                table.insert(blocks, { tag = "p", text = joined })
            end
            para = {}
        end
    end

    for line in (norm .. "\n"):gmatch("([^\n]*)\n") do
        local trimmed = line:gsub("^%s+", ""):gsub("%s+$", "")
        if trimmed == "" then
            flush_para()
        elseif trimmed:match("^#%s+(.+)$") and not title then
            flush_para()
            title = trimmed:match("^#%s+(.+)$")
        elseif trimmed:match("^###%s+(.+)$") then
            flush_para()
            table.insert(blocks, { tag = "h3", text = trimmed:match("^###%s+(.+)$") })
        elseif trimmed:match("^##?%s+(.+)$") then
            flush_para()
            table.insert(blocks, { tag = "h2", text = trimmed:match("^##?%s+(.+)$") })
        elseif trimmed:match("^>%s*(.+)$") then
            flush_para()
            table.insert(blocks, { tag = "blockquote", text = trimmed:match("^>%s*(.+)$") })
        else
            if not title and #blocks == 0 and #para == 0 then
                title = trimmed
            else
                table.insert(para, trimmed)
            end
        end
    end
    flush_para()

    if not title or title == "" then
        title = fallback_title
    end
    if #blocks == 0 and title ~= fallback_title then
        table.insert(blocks, { tag = "p", text = title })
    end

    local xhtml_parts = {}
    local total_words = 0
    for _i, b in ipairs(blocks) do
        total_words = total_words + count_words(b.text)
        table.insert(xhtml_parts, string.format("<%s>%s</%s>", b.tag, xml_escape(b.text), b.tag))
    end

    local est_min = math.max(1, math.floor(total_words / 220 + 0.5))
    return title, table.concat(xhtml_parts, "\n"), total_words, est_min
end

-- ============================================================================
-- EPUB Template Generators
-- ============================================================================

local BROADSHEET_CSS = [[
body {
  color: #000000;
  background-color: #ffffff;
  font-family: serif;
  line-height: 1.45;
  margin: 0.6em;
}
h1, h2, h3 {
  font-family: sans-serif;
  color: #000000;
  margin-top: 1.1em;
  margin-bottom: 0.4em;
}
h1.masthead {
  font-size: 1.4em;
  border-bottom: 2px solid #000000;
  padding-bottom: 0.25em;
}
.byline {
  font-family: sans-serif;
  font-size: 0.85em;
  border-bottom: 1px solid #000000;
  padding-bottom: 0.35em;
  margin-bottom: 1em;
}
p {
  margin-top: 0;
  margin-bottom: 0.7em;
  text-align: justify;
}
blockquote {
  border-left: 3px solid #000000;
  padding-left: 0.8em;
  margin-left: 0.5em;
  font-style: italic;
}
ol.toc {
  padding-left: 1.2em;
}
ol.toc li {
  margin-bottom: 0.5em;
}
]]

local function make_xhtml_doc(title, body_html)
    return table.concat({
        '<?xml version="1.0" encoding="utf-8"?>',
        '<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.1//EN" "http://www.w3.org/TR/xhtml11/DTD/xhtml11.dtd">',
        '<html xmlns="http://www.w3.org/1999/xhtml">',
        '<head>',
        '<meta http-equiv="Content-Type" content="text/html; charset=utf-8" />',
        '<title>' .. xml_escape(title) .. '</title>',
        '<link rel="stylesheet" type="text/css" href="style.css" />',
        '</head>',
        '<body>',
        body_html,
        '</body>',
        '</html>',
    }, "\n")
end

-- ============================================================================
-- Streaming Issue Compiler
-- ============================================================================

local function move_file_to_archive(src_path, dst_path)
    local ok = os.rename(src_path, dst_path)
    if ok then return true end
    local fin = io.open(src_path, "rb")
    if not fin then return false end
    local fout = io.open(dst_path, "wb")
    if not fout then
        fin:close()
        return false
    end
    local data = fin:read("*a")
    fin:close()
    fout:write(data)
    fout:close()
    os.remove(src_path)
    return true
end

local function compile_digest_issue(custom_paths)
    local paths = custom_paths or get_paths()
    safe_mkdir(paths.inbox)
    safe_mkdir(paths.archived)
    safe_mkdir(paths.digests)

    if lfs.attributes(paths.inbox, "mode") ~= "directory" then
        return false, _("Unable to access NewsInbox directory: ") .. paths.inbox
    end

    local candidates = {}
    for entry in lfs.dir(paths.inbox) do
        if entry ~= "." and entry ~= ".." and entry ~= "archived" and entry:sub(1, 1) ~= "." then
            local full = paths.inbox .. "/" .. entry
            if lfs.attributes(full, "mode") == "file" then
                local ext = (entry:match("%.([^%.]+)$") or ""):lower()
                if ARTICLE_EXTS[ext] then
                    table.insert(candidates, {
                        name = entry,
                        path = full,
                        ext = ext,
                    })
                end
            end
        end
    end

    table.sort(candidates, function(a, b) return a.name < b.name end)
    if #candidates == 0 then
        return false, string.format(_("NewsInbox is empty.\nDrop .html, .md, or .txt articles into:\n%s"), paths.inbox)
    end

    local stamp = os.date("%Y-%m-%d_%H%M")
    local date_human = os.date("%Y-%m-%d")
    local epub_path = paths.digests .. "/Daily_Digest_" .. stamp .. ".epub"
    local zip, zerr = open_streaming_zip(epub_path)
    if not zip then
        return false, _("Failed to create EPUB: ") .. tostring(zerr)
    end

    -- 1. First ZIP entry MUST be uncompressed mimetype
    zip:add_entry("mimetype", "application/epub+zip")
    zip:add_entry("META-INF/container.xml", table.concat({
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">',
        '  <rootfiles>',
        '    <rootfile full-path="OEBPS/content.opf" media-type="application/adobepdf-opf-xml"/>',
        '  </rootfiles>',
        '</container>',
    }, "\n"):gsub("application/adobepdf%-opf%-xml", "application/oebps-package+xml"))
    zip:add_entry("OEBPS/style.css", BROADSHEET_CSS)

    local articles_meta = {}
    local total_minutes = 0
    local batch_cap = math.min(#candidates, MAX_ARTICLES_PER_ISSUE)

    for i = 1, batch_cap do
        local cand = candidates[i]
        local f = io.open(cand.path, "rb")
        if f then
            local raw = f:read(MAX_ARTICLE_BYTES)
            f:close()
            if raw and #raw > 0 then
                local fallback_title = (cand.name:gsub("%.[^%.]+$", "")):gsub("_", " ")
                local title, body_xhtml, words, est_min
                if cand.ext == "html" or cand.ext == "htm" then
                    title, body_xhtml, words, est_min = parse_html_article(raw, fallback_title)
                else
                    title, body_xhtml, words, est_min = parse_text_or_md_article(raw, fallback_title)
                end
                raw = nil

                local idx_num = #articles_meta + 1
                local fname = string.format("article_%02d.xhtml", idx_num)
                local article_html = table.concat({
                    '<h1 class="masthead">' .. xml_escape(title) .. '</h1>',
                    '<div class="byline">' .. string.format(_("Estimated read: ~%d min · %d words"), est_min, words) .. '</div>',
                    body_xhtml,
                }, "\n")
                zip:add_entry("OEBPS/" .. fname, make_xhtml_doc(title, article_html))

                table.insert(articles_meta, {
                    id = string.format("art%02d", idx_num),
                    href = fname,
                    title = title,
                    minutes = est_min,
                    src_path = cand.path,
                    src_name = cand.name,
                })
                total_minutes = total_minutes + est_min
                body_xhtml = nil
                article_html = nil
                collectgarbage("step")
            end
        end
    end

    if #articles_meta == 0 then
        zip:abort()
        return false, _("All files in NewsInbox were empty (0 bytes) or unreadable.")
    end

    -- 2. Front Page
    local fp_items = {}
    for i, a in ipairs(articles_meta) do
        table.insert(fp_items, string.format(
            '<li><a href="%s">%s</a> <span>(~%d min)</span></li>',
            a.href, xml_escape(a.title), a.minutes
        ))
    end
    local front_body = table.concat({
        '<h1 class="masthead">Daily Digest — ' .. xml_escape(date_human) .. '</h1>',
        '<div class="byline">' .. string.format(_("%d articles · ~%d min total reading time"), #articles_meta, total_minutes) .. '</div>',
        '<ol class="toc">',
        table.concat(fp_items, "\n"),
        '</ol>',
    }, "\n")
    zip:add_entry("OEBPS/frontpage.xhtml", make_xhtml_doc("Daily Digest — " .. date_human, front_body))

    -- 3. content.opf
    local manifest_items = {
        '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
        '<item id="css" href="style.css" media-type="text/css"/>',
        '<item id="frontpage" href="frontpage.xhtml" media-type="application/xhtml+xml"/>',
    }
    local spine_items = {
        '<itemref idref="frontpage"/>',
    }
    for _i, a in ipairs(articles_meta) do
        table.insert(manifest_items, string.format('<item id="%s" href="%s" media-type="application/xhtml+xml"/>', a.id, a.href))
        table.insert(spine_items, string.format('<itemref idref="%s"/>', a.id))
    end
    local opf = table.concat({
        '<?xml version="1.0" encoding="utf-8"?>',
        '<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="BookId" version="2.0">',
        '  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">',
        '    <dc:title>Daily Digest (' .. xml_escape(date_human) .. ')</dc:title>',
        '    <dc:creator>NewsDigest Broadsheet</dc:creator>',
        '    <dc:language>en</dc:language>',
        '    <dc:identifier id="BookId">newsdigest-' .. stamp .. '</dc:identifier>',
        '  </metadata>',
        '  <manifest>',
        '    ' .. table.concat(manifest_items, "\n    "),
        '  </manifest>',
        '  <spine toc="ncx">',
        '    ' .. table.concat(spine_items, "\n    "),
        '  </spine>',
        '</package>',
    }, "\n")
    zip:add_entry("OEBPS/content.opf", opf)

    -- 4. toc.ncx
    local nav_points = {
        table.concat({
            '<navPoint id="nav-front" playOrder="1">',
            '  <navLabel><text>Front Page</text></navLabel>',
            '  <content src="frontpage.xhtml"/>',
            '</navPoint>',
        }, "\n"),
    }
    for idx, a in ipairs(articles_meta) do
        table.insert(nav_points, table.concat({
            string.format('<navPoint id="nav-%d" playOrder="%d">', idx + 1, idx + 1),
            string.format('  <navLabel><text>%s (~%d min)</text></navLabel>', xml_escape(a.title), a.minutes),
            string.format('  <content src="%s"/>', a.href),
            '</navPoint>',
        }, "\n"))
    end
    local ncx = table.concat({
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">',
        '  <head><meta name="dtb:uid" content="newsdigest-' .. stamp .. '"/></head>',
        '  <docTitle><text>Daily Digest (' .. xml_escape(date_human) .. ')</text></docTitle>',
        '  <navMap>',
        '    ' .. table.concat(nav_points, "\n    "),
        '  </navMap>',
        '</ncx>',
    }, "\n")
    zip:add_entry("OEBPS/toc.ncx", ncx)

    zip:finish()

    -- 5. Archive processed files if enabled
    if get_auto_archive() then
        for _i, a in ipairs(articles_meta) do
            move_file_to_archive(a.src_path, paths.archived .. "/" .. a.src_name)
        end
    end

    local count = #articles_meta
    articles_meta = nil
    collectgarbage("collect")
    return true, {
        epub_path = epub_path,
        count = count,
        minutes = total_minutes,
    }
end

-- ============================================================================
-- UI Actions, Menu & Dispatcher
-- ============================================================================

function NewsDigest:openEpub(epub_path)
    local ReaderUI = require("apps/reader/readerui")
    UIManager:nextTick(function()
        if self.ui and self.ui.onClose then
            pcall(function() self.ui:onClose() end)
        end
        collectgarbage("collect")
        ReaderUI:showReader(epub_path)
    end)
end

function NewsDigest:compileAndPrompt()
    local ok, res = compile_digest_issue()
    if not ok then
        UIManager:show(InfoMessage:new{ text = res })
        return
    end
    local box
    box = ConfirmBox:new{
        text = string.format(_("Built Daily Digest (%d articles · ~%d min).\nOpen issue now?"), res.count, res.minutes),
        ok_text = _("Open Issue"),
        cancel_text = _("Later"),
        ok_callback = function()
            UIManager:close(box)
            self:openEpub(res.epub_path)
        end,
    }
    UIManager:show(box)
end

function NewsDigest:browseIssues()
    local paths = get_paths()
    safe_mkdir(paths.digests)
    local items = {}
    if lfs.attributes(paths.digests, "mode") == "directory" then
        for entry in lfs.dir(paths.digests) do
            if entry:match("%.epub$") then
                local full = paths.digests .. "/" .. entry
                table.insert(items, {
                    text = entry,
                    callback = function()
                        if self._issues_menu then
                            UIManager:close(self._issues_menu)
                            self._issues_menu = nil
                        end
                        self:openEpub(full)
                    end,
                })
            end
        end
    end
    table.sort(items, function(a, b) return a.text > b.text end)
    if #items == 0 then
        UIManager:show(InfoMessage:new{
            text = _("No compiled issues found in:\n") .. paths.digests,
        })
        return
    end
    self._issues_menu = Menu:new{
        title = _("NewsDigest Issues"),
        item_table = items,
        is_borderless = true,
        is_popout = false,
        close_callback = function()
            if self._issues_menu then
                UIManager:close(self._issues_menu)
                self._issues_menu = nil
            end
            collectgarbage("collect")
        end,
    }
    UIManager:show(self._issues_menu)
end

function NewsDigest:init()
    self:registerDispatcherActions()
    if self.ui and self.ui.menu then
        self.ui.menu:registerToMainMenu(self)
    end
end

function NewsDigest:registerDispatcherActions()
    Dispatcher:registerAction("newsdigest_compile", {
        category = "none",
        event = "NewsDigestCompile",
        title = _("Compile NewsDigest Issue"),
        general = true,
    })
end

function NewsDigest:onNewsDigestCompile()
    self:compileAndPrompt()
    return true
end

function NewsDigest:addToMainMenu(menu_items)
    menu_items.newsdigest_broadsheet = {
        text = _("NewsDigest Broadsheet"),
        sorting_hint = "tools",
        sub_item_table = {
            {
                text = _("Compile New Issue From NewsInbox"),
                callback = function()
                    self:compileAndPrompt()
                end,
            },
            {
                text = _("Browse Compiled Digest Issues"),
                callback = function()
                    self:browseIssues()
                end,
            },
            {
                text = _("Toggle Auto-Archive Processed Files"),
                checked_func = function()
                    return get_auto_archive()
                end,
                callback = function()
                    set_auto_archive(not get_auto_archive())
                end,
            },
            {
                text = _("Show Inbox Path & Instructions"),
                callback = function()
                    local paths = get_paths()
                    safe_mkdir(paths.inbox)
                    UIManager:show(InfoMessage:new{
                        text = string.format(
                            _("Drop .html, .md, or .txt articles into:\n%s\n\nCompiled EPUBs are saved to:\n%s"),
                            paths.inbox,
                            paths.digests
                        ),
                    })
                end,
            },
        },
    }
end

NewsDigest._internal = {
    crc32 = crc32,
    xml_escape = xml_escape,
    parse_html_article = parse_html_article,
    parse_text_or_md_article = parse_text_or_md_article,
    compile_digest_issue = compile_digest_issue,
    get_paths = get_paths,
}

return NewsDigest
