local ConfirmBox = require("ui/widget/confirmbox")
local DataStorage = require("datastorage")
local Device = require("device")
local Dispatcher = require("dispatcher")
local InfoMessage = require("ui/widget/infomessage")
local LuaSettings = require("luasettings")
local Menu = require("ui/widget/menu")
local UIManager = require("ui/widget/uimanager")
local WidgetContainer = require("ui/widget/container/widgetcontainer")
local lfs = require("libs/libkoreader-lfs")
local _ = require("gettext")

local CenterContainer = require("ui/widget/container/centercontainer")
local FrameContainer = require("ui/widget/container/framecontainer")
local InputContainer = require("ui/widget/container/inputcontainer")
local VerticalGroup = require("ui/widget/verticalgroup")
local HorizontalGroup = require("ui/widget/horizontalgroup")
local TextWidget = require("ui/widget/textwidget")
local Button = require("ui/widget/button")
local Geom = require("ui/geometry")
local Size = require("ui/size")
local Blitbuffer = require("ffi/blitbuffer")
local Font = require("ui/font")
local Screen = Device.screen

local DEFAULT_BOOKS_DIR = "/mnt/us/Books"
local MAX_QR_PROFILE_BYTES = 450
local MAX_QR_BOOK_BYTES = 300
local MAX_SCAN_DEPTH = 10
local MAX_SCAN_FILES = 5000
local HTTP_TIMEOUT_SEC = 10

local function resolve_books_dir()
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
    return DEFAULT_BOOKS_DIR
end
local SUPPORTED_EXTS = {
    epub = true,
    pdf  = true,
    mobi = true,
    azw3 = true,
    fb2  = true,
}

local STOPWORDS = {
    a = true, an = true, ["and"] = true, are = true, as = true, at = true,
    be = true, by = true, ["for"] = true, from = true, has = true, he = true,
    ["in"] = true, is = true, it = true, its = true, of = true, on = true,
    ["or"] = true, that = true, the = true, to = true, was = true, were = true,
    will = true, with = true, book = true, novel = true, volume = true,
    vol = true, edition = true, series = true, part = true, story = true,
    tales = true, guide = true, complete = true,
}

local NextRead = WidgetContainer:extend{
    name = "nextread",
    is_doc_only = false,
}

-- ============================================================================
-- UTF-8 & Text Normalization Helpers
-- ============================================================================

local function utf8_truncate(str, max_bytes)
    if not str or #str <= max_bytes then
        return str or ""
    end
    local suffix = "..."
    local cut = math.max(0, max_bytes - #suffix)
    while cut > 0 do
        local b = string.byte(str, cut + 1)
        if not b or b < 0x80 or b >= 0xC0 then
            break
        end
        cut = cut - 1
    end
    local prefix = str:sub(1, cut)
    local space_pos = prefix:match("^.*()%s+")
    if space_pos and space_pos > math.floor(cut * 0.6) then
        prefix = prefix:sub(1, space_pos - 1)
    end
    return prefix .. suffix
end

local function normalize_text(s)
    if not s or s == "" then return "" end
    local out = s:lower()
    out = out:gsub("%b()", " ")
    out = out:gsub("%b[]", " ")
    out = out:gsub("[^%w%s]", " ")
    out = out:gsub("%s+", " "):gsub("^%s+", ""):gsub("%s+$", "")
    return out
end

local function make_book_key(title, author)
    local t = normalize_text(title)
    local a = normalize_text(author)
    if t == "" then return "" end
    if a == "" then return t end
    return t .. "::" .. a
end

local function tokenize_keywords(text)
    local norm = normalize_text(text)
    local tokens = {}
    for w in norm:gmatch("%S+") do
        if #w >= 3 and not STOPWORDS[w] and not w:match("^%d+$") then
            tokens[w] = true
        end
    end
    return tokens
end

local function set_clipboard(text)
    if not text or text == "" then return false end
    local ok = pcall(function()
        if Device.input and Device.input.setClipboardText then
            Device.input.setClipboardText(text)
        end
    end)
    if ok then return true end
    local ok_method = pcall(function()
        if Device.input and Device.input.setClipboardText then
            Device.input:setClipboardText(text)
        end
    end)
    return ok_method
end

local function strip_ext(filename)
    return (filename:gsub("%.[^%.]+$", ""))
end

local function get_ext(filename)
    local ext = filename:match("%.([^%.]+)$")
    return ext and ext:lower() or ""
end

local function parse_filename_meta(filename)
    local base = strip_ext(filename)
    -- Common patterns: "Author - Title" or "Title - Author" or "Title (Author)"
    local before_paren, inside_paren = base:match("^(.-)%s*%(([^%(%)]+)%)%s*$")
    if before_paren and inside_paren and #before_paren > 1 then
        return before_paren:gsub("_", " "), inside_paren:gsub("_", " ")
    end
    local left, right = base:match("^(.-)%s+%-%s+(.+)$")
    if left and right then
        return right:gsub("_", " "), left:gsub("_", " ")
    end
    return base:gsub("_", " "), ""
end

-- ============================================================================
-- RFC-4180 CSV Parser (Handles quoted commas, newlines, and "" escapes)
-- ============================================================================

local function parse_csv_rfc4180(content)
    local rows = {}
    if not content or content == "" then return rows end
    -- Strip UTF-8 BOM if present
    if content:sub(1, 3) == "\239\187\191" then
        content = content:sub(4)
    end
    local len = #content
    local i = 1
    local start = 1
    local row = {}
    local field = {}
    local in_quotes = false

    local function flush_segment(end_idx)
        if end_idx >= start then
            table.insert(field, content:sub(start, end_idx))
        end
    end

    local function push_field()
        local val = #field == 0 and "" or (#field == 1 and field[1] or table.concat(field))
        table.insert(row, val)
        field = {}
    end

    local function push_row()
        if #row > 1 or (#row == 1 and row[1] ~= "") then
            table.insert(rows, row)
        end
        row = {}
    end

    while i <= len do
        local b = string.byte(content, i)
        if in_quotes then
            if b == 34 then -- '"'
                flush_segment(i - 1)
                if i < len and string.byte(content, i + 1) == 34 then
                    table.insert(field, '"')
                    i = i + 2
                else
                    in_quotes = false
                    i = i + 1
                end
                start = i
            else
                i = i + 1
            end
        else
            if b == 34 and start == i and #field == 0 then -- '"'
                in_quotes = true
                i = i + 1
                start = i
            elseif b == 44 then -- ','
                flush_segment(i - 1)
                push_field()
                i = i + 1
                start = i
            elseif b == 13 then -- '\r'
                flush_segment(i - 1)
                push_field()
                push_row()
                if i < len and string.byte(content, i + 1) == 10 then
                    i = i + 2
                else
                    i = i + 1
                end
                start = i
            elseif b == 10 then -- '\n'
                flush_segment(i - 1)
                push_field()
                push_row()
                i = i + 1
                start = i
            else
                i = i + 1
            end
        end
    end
    flush_segment(len)
    if #field > 0 or #row > 0 or start <= len then
        push_field()
        push_row()
    end
    return rows
end

-- ============================================================================
-- Source 1: KOReader Local SQLite (statistics.sqlite3)
-- ============================================================================

local function open_sq3()
    local ok, mod = pcall(require, "SQ3")
    if ok and mod then return mod end
    local ok2, mod2 = pcall(require, "lua-ljsqlite3/init")
    if ok2 and mod2 then return mod2 end
    return nil
end

local function collect_sqlite_history(profile)
    local db_path = DataStorage:getSettingsDir() .. "/statistics.sqlite3"
    if lfs.attributes(db_path, "mode") ~= "file" then
        return 0
    end
    local SQ3 = open_sq3()
    if not SQ3 then return 0 end

    local count = 0
    local conn
    local ok = pcall(function()
        conn = SQ3.open(db_path, "ro")
        local stmt = conn:prepare([[
            SELECT title, authors, pages, total_read_pages, total_read_time
            FROM book
            WHERE (pages > 0 AND (CAST(total_read_pages AS REAL) / pages) >= 0.80)
               OR total_read_time >= 3600
        ]])
        if stmt then
            while true do
                local row = stmt:step()
                if not row then break end
                local title = row[1] or ""
                local authors = row[2] or ""
                local pages = tonumber(row[3]) or 0
                local read_pages = tonumber(row[4]) or 0
                local read_time = tonumber(row[5]) or 0
                if title ~= "" then
                    local completion = pages > 0 and (read_pages / pages) or 0
                    local weight = 2.0 + math.min(read_time / 3600, 10) * 0.3 + completion
                    profile:add_read_book(title, authors, weight, "sqlite")
                    count = count + 1
                end
            end
            stmt:close()
        end
    end)
    if conn then
        pcall(function() conn:close() end)
    end
    return ok and count or 0
end

-- ============================================================================
-- Source 2: Goodreads CSV Export
-- ============================================================================

local function collect_goodreads_csv(profile)
    local csv_path = DataStorage:getSettingsDir() .. "/goodreads_library_export.csv"
    if lfs.attributes(csv_path, "mode") ~= "file" then
        return 0
    end
    local f = io.open(csv_path, "rb")
    if not f then return 0 end
    local content = f:read("*a")
    f:close()

    local rows = parse_csv_rfc4180(content)
    content = nil
    if #rows < 2 then return 0 end

    local header = rows[1]
    local col = {}
    for idx, name in ipairs(header) do
        col[name:lower():gsub("^%s+", ""):gsub("%s+$", "")] = idx
    end
    local i_title = col["title"]
    local i_author = col["author"] or col["author l-f"]
    local i_rating = col["my rating"]
    local i_shelf = col["exclusive shelf"]
    local i_read_count = col["read count"]
    if not i_title then return 0 end

    local count = 0
    for r = 2, #rows do
        local row = rows[r]
        local title = row[i_title] or ""
        local author = i_author and (row[i_author] or "") or ""
        local rating = i_rating and (tonumber(row[i_rating]) or 0) or 0
        local shelf = i_shelf and (row[i_shelf] or ""):lower():gsub("%s+", "") or ""
        local read_count = i_read_count and (tonumber(row[i_read_count]) or 0) or 0

        if title ~= "" then
            if shelf == "to-read" or shelf == "toread" then
                profile:add_want_book(title, author, 12.0, "goodreads")
                count = count + 1
            elseif shelf == "read" or (shelf == "" and read_count > 0) then
                local weight = 2.0
                if rating >= 5 then
                    weight = 5.0
                elseif rating == 4 then
                    weight = 3.5
                elseif rating == 3 then
                    weight = 1.5
                elseif rating == 1 or rating == 2 then
                    weight = -2.5
                end
                profile:add_read_book(title, author, weight, "goodreads")
                count = count + 1
            end
        end
    end
    rows = nil
    return count
end

-- ============================================================================
-- Source 3: Hardcover GraphQL Cache & Sync
-- ============================================================================

local function get_hardcover_cache_path()
    return DataStorage:getSettingsDir() .. "/nextread_hardcover_cache.lua"
end

local function safe_open_settings(path)
    local ok, s = pcall(function()
        return LuaSettings:open(path)
    end)
    if ok and s then
        return s
    end
    return nil
end

local function collect_hardcover_cache(profile)
    local cache = safe_open_settings(get_hardcover_cache_path())
    if not cache then return 0 end
    local read_list = cache:readSetting("read_books") or {}
    local want_list = cache:readSetting("want_books") or {}
    local count = 0
    for _i, item in ipairs(read_list) do
        if item.title and item.title ~= "" then
            local rating = tonumber(item.rating) or 0
            local weight = 2.5
            if rating >= 4.5 then weight = 5.0
            elseif rating >= 3.5 then weight = 3.5
            elseif rating > 0 and rating <= 2.0 then weight = -2.5
            end
            profile:add_read_book(item.title, item.author or "", weight, "hardcover")
            count = count + 1
        end
    end
    for _i, item in ipairs(want_list) do
        if item.title and item.title ~= "" then
            profile:add_want_book(item.title, item.author or "", 12.0, "hardcover")
            count = count + 1
        end
    end
    return count
end

local function read_hardcover_token()
    local p = DataStorage:getSettingsDir() .. "/hardcover_token.txt"
    local f = io.open(p, "rb")
    if not f then return nil end
    local tok = f:read("*a")
    f:close()
    if not tok then return nil end
    tok = tok:gsub("^%s+", ""):gsub("%s+$", "")
    tok = tok:gsub("^[Bb]earer%s+", "")
    if tok == "" then return nil end
    return tok
end

local function sync_hardcover_remote()
    local token = read_hardcover_token()
    if not token then
        return false, _("Missing hardcover_token.txt in KOReader settings directory.")
    end

    local ok_https, https = pcall(require, "ssl.https")
    if not ok_https or not https then
        local ok_s, s = pcall(require, "socket.http")
        if not ok_s or not s then
            return false, _("HTTPS library unavailable on this build.")
        end
        https = s
    end
    pcall(function()
        https.TIMEOUT = HTTP_TIMEOUT_SEC
        local ok_sock, sock_http = pcall(require, "socket.http")
        if ok_sock and sock_http then
            sock_http.TIMEOUT = HTTP_TIMEOUT_SEC
        end
    end)
    local ltn12 = require("ltn12")
    local json = require("json")

    local query = [[
        query NextReadUserBooks {
            me {
                user_books(where: {status_id: {_in: [1, 3]}}, limit: 500) {
                    status_id
                    rating
                    book {
                        title
                        contributions {
                            author {
                                name
                            }
                        }
                    }
                }
            }
        }
    ]]
    local body_str = json.encode({ query = query })
    local resp_chunks = {}
    local _res, code = https.request{
        url = "https://api.hardcover.app/v1/graphql",
        method = "POST",
        headers = {
            ["Content-Type"] = "application/json",
            ["Authorization"] = "Bearer " .. token,
            ["Content-Length"] = tostring(#body_str),
        },
        source = ltn12.source.string(body_str),
        sink = ltn12.sink.table(resp_chunks),
    }

    if tonumber(code) ~= 200 then
        return false, string.format(_("Hardcover sync failed (HTTP %s). Check Wi-Fi & token."), tostring(code))
    end

    local raw = table.concat(resp_chunks)
    local ok_dec, parsed = pcall(json.decode, raw)
    if not ok_dec or type(parsed) ~= "table" or not parsed.data or not parsed.data.me then
        return false, _("Invalid response from Hardcover GraphQL API.")
    end

    local me_obj = parsed.data.me
    if me_obj[1] then me_obj = me_obj[1] end
    local ubooks = me_obj.user_books or {}
    local read_books = {}
    local want_books = {}

    for _i, ub in ipairs(ubooks) do
        local b = ub.book
        if b and b.title then
            local author = ""
            if b.contributions and b.contributions[1] and b.contributions[1].author then
                author = b.contributions[1].author.name or ""
            end
            local entry = {
                title = b.title,
                author = author,
                rating = ub.rating or 0,
            }
            if ub.status_id == 3 then
                table.insert(read_books, entry)
            elseif ub.status_id == 1 then
                table.insert(want_books, entry)
            end
        end
    end

    local cache = safe_open_settings(get_hardcover_cache_path())
    if cache then
        cache:saveSetting("read_books", read_books)
        cache:saveSetting("want_books", want_books)
        cache:saveSetting("synced_at", os.time())
        cache:flush()
    end
    return true, string.format(_("Synced %d read and %d want-to-read books from Hardcover."), #read_books, #want_books)
end

-- ============================================================================
-- Unified Profile Builder
-- ============================================================================

local function build_unified_profile()
    local profile = {
        read_keys = {},
        read_titles = {},
        want_books = {},
        want_keys = {},
        author_weights = {},
        keyword_weights = {},
        favorites = {},
    }

    function profile:add_read_book(title, author, weight, source)
        local key = make_book_key(title, author)
        local norm_t = normalize_text(title)
        if norm_t ~= "" then
            self.read_titles[norm_t] = true
        end
        if key ~= "" then
            self.read_keys[key] = true
        end
        local norm_a = normalize_text(author)
        if norm_a ~= "" then
            self.author_weights[norm_a] = (self.author_weights[norm_a] or 0) + weight
        end
        if weight > 0 then
            for kw in pairs(tokenize_keywords(title)) do
                self.keyword_weights[kw] = (self.keyword_weights[kw] or 0) + (weight * 0.4)
            end
            table.insert(self.favorites, {
                title = title,
                author = author,
                weight = weight,
                source = source,
            })
        end
    end

    function profile:add_want_book(title, author, priority, source)
        local key = make_book_key(title, author)
        if key == "" or self.want_keys[key] then return end
        self.want_keys[key] = true
        table.insert(self.want_books, {
            title = title,
            author = author,
            key = key,
            norm_title = normalize_text(title),
            norm_author = normalize_text(author),
            priority = priority,
            source = source,
        })
    end

    collect_sqlite_history(profile)
    collect_goodreads_csv(profile)
    collect_hardcover_cache(profile)

    -- Remove want_books that are already read
    local filtered_want = {}
    for _i, wb in ipairs(profile.want_books) do
        if not profile.read_keys[wb.key] and not profile.read_titles[wb.norm_title] then
            table.insert(filtered_want, wb)
        end
    end
    profile.want_books = filtered_want

    table.sort(profile.favorites, function(a, b)
        return a.weight > b.weight
    end)

    return profile
end

-- ============================================================================
-- Ignore List Persistence
-- ============================================================================

local function get_ignored_path()
    return DataStorage:getSettingsDir() .. "/nextread_ignored.lua"
end

local function load_ignored_map()
    local s = safe_open_settings(get_ignored_path())
    if not s then return {} end
    return s:readSetting("ignored") or {}
end

local function add_ignored_item(item_key)
    local s = safe_open_settings(get_ignored_path())
    if not s then return end
    local map = s:readSetting("ignored") or {}
    map[item_key] = true
    s:saveSetting("ignored", map)
    s:flush()
end

-- ============================================================================
-- Offline Backlog Scanner & Ranker
-- ============================================================================

local function scan_books_recursive(dir, out_files, depth)
    depth = depth or 0
    if depth > MAX_SCAN_DEPTH or #out_files >= MAX_SCAN_FILES then
        return
    end
    if lfs.attributes(dir, "mode") ~= "directory" then
        return
    end
    for entry in lfs.dir(dir) do
        if #out_files >= MAX_SCAN_FILES then
            break
        end
        if entry ~= "." and entry ~= ".." and not entry:match("%.sdr$") and entry:sub(1, 1) ~= "." then
            local full = dir .. "/" .. entry
            local mode = lfs.attributes(full, "mode")
            if mode == "directory" then
                scan_books_recursive(full, out_files, depth + 1)
            elseif mode == "file" then
                local ext = get_ext(entry)
                if SUPPORTED_EXTS[ext] then
                    table.insert(out_files, {
                        path = full,
                        filename = entry,
                        ext = ext,
                    })
                end
            end
        end
    end
end

local function score_and_rank_recommendations(books_root)
    local root = books_root or resolve_books_dir()
    local profile = build_unified_profile()
    local ignored = load_ignored_map()

    local local_files = {}
    scan_books_recursive(root, local_files)

    local picks = {}
    local matched_want_keys = {}

    for _i, file_info in ipairs(local_files) do
        local title, author = parse_filename_meta(file_info.filename)
        local key = make_book_key(title, author)
        local norm_t = normalize_text(title)
        local norm_a = normalize_text(author)

        local is_read = profile.read_keys[key] or profile.read_titles[norm_t]
        local is_ignored = ignored[file_info.path] or (key ~= "" and ignored[key])

        if not is_read and not is_ignored then
            local score = 1.0
            local reasons = {}

            -- (a) Direct match on Goodreads/Hardcover to-read shelf
            for _j, wb in ipairs(profile.want_books) do
                if (wb.key == key and key ~= "") or (wb.norm_title == norm_t and norm_t ~= "") then
                    score = score + wb.priority
                    matched_want_keys[wb.key] = true
                    table.insert(reasons, _("On To-Read"))
                    break
                end
            end

            -- (b) Favorite / down-weighted author match
            if norm_a ~= "" and profile.author_weights[norm_a] then
                local aw = profile.author_weights[norm_a]
                score = score + aw * 1.8
                if aw > 0 then
                    table.insert(reasons, _("Fav Author"))
                end
            else
                -- Check if any known author name appears in normalized filename
                for known_a, aw in pairs(profile.author_weights) do
                    if #known_a >= 4 and norm_t:find(known_a, 1, true) then
                        score = score + aw * 1.4
                        if aw > 0 then
                            table.insert(reasons, _("Author Match"))
                        end
                        break
                    end
                end
            end

            -- (c) Title / series / topic keyword overlap
            local kw_score = 0
            for kw in pairs(tokenize_keywords(title)) do
                if profile.keyword_weights[kw] then
                    kw_score = kw_score + profile.keyword_weights[kw]
                end
            end
            if kw_score > 0 then
                score = score + math.min(kw_score, 8.0)
                table.insert(reasons, _("Topic Match"))
            end

            -- (d) Slight priority boost for .epub on 256 MB E-Ink Kindle
            if file_info.ext == "epub" then
                score = score + 0.75
            end

            table.insert(picks, {
                kind = "kindle",
                title = title,
                author = author,
                path = file_info.path,
                ext = file_info.ext,
                key = key ~= "" and key or file_info.path,
                score = score,
                reason = #reasons > 0 and table.concat(reasons, " · ") or _("Unread Backlog"),
            })
        end
    end

    -- Add unowned [Wishlist] entries from Goodreads/Hardcover to-read shelves
    for _i, wb in ipairs(profile.want_books) do
        if not matched_want_keys[wb.key] and not ignored[wb.key] then
            local score = wb.priority - 1.5
            if wb.norm_author ~= "" and profile.author_weights[wb.norm_author] then
                score = score + profile.author_weights[wb.norm_author]
            end
            table.insert(picks, {
                kind = "wishlist",
                title = wb.title,
                author = wb.author,
                key = wb.key,
                score = score,
                reason = wb.source == "hardcover" and _("Hardcover Want") or _("Goodreads To-Read"),
            })
        end
    end

    table.sort(picks, function(a, b)
        if a.score == b.score then
            return a.title < b.title
        end
        return a.score > b.score
    end)

    return picks, profile
end

-- ============================================================================
-- Native KOReader QR Modal (White Quiet-Zone Padding)
-- ============================================================================

function NextRead:showQRModal(title_text, payload)
    local ok_qr, QRWidget = pcall(require, "ui/widget/qrwidget")
    if not ok_qr or not QRWidget then
        UIManager:show(InfoMessage:new{
            text = _("QRWidget unavailable on this KOReader build.\n\n") .. payload,
        })
        return
    end

    local screen_w = Screen:getWidth()
    local screen_h = Screen:getHeight()
    local qr_size = math.floor(math.min(screen_w, screen_h) * 0.62)
    local quiet_pad = Size.padding.large * 2

    local qr_widget = QRWidget:new{
        text = payload,
        width = qr_size,
        height = qr_size,
    }

    local qr_padded = FrameContainer:new{
        background = Blitbuffer.COLOR_WHITE,
        bordersize = 0,
        padding = quiet_pad,
        qr_widget,
    }

    local modal
    local close_fn = function()
        if modal then
            UIManager:close(modal)
            modal = nil
        end
        collectgarbage("collect")
    end

    local header = TextWidget:new{
        text = title_text,
        face = Font:getFace("cfont", Screen:scaleBySize(20)),
        bold = true,
    }

    local meta_label = TextWidget:new{
        text = string.format(_("%d bytes · Scan with phone camera"), #payload),
        face = Font:getFace("smallinfofont"),
    }

    local close_btn = Button:new{
        text = _("Close"),
        callback = close_fn,
    }

    local copy_btn = Button:new{
        text = _("Copy Text"),
        callback = function()
            set_clipboard(payload)
            UIManager:show(InfoMessage:new{
                text = _("Copied QR text to clipboard."),
                timeout = 2,
            })
        end,
    }

    local content = VerticalGroup:new{
        align = "center",
        header,
        qr_padded,
        meta_label,
        HorizontalGroup:new{
            allow_newline = false,
            copy_btn,
            close_btn,
        },
    }

    local card = FrameContainer:new{
        background = Blitbuffer.COLOR_WHITE,
        bordersize = Size.border.window,
        radius = Size.radius.window,
        padding = Size.padding.large,
        content,
    }

    local center = CenterContainer:new{
        dimen = Geom:new{ w = screen_w, h = screen_h },
        tap_close_callback = close_fn,
        card,
    }
    center.onTapClose = function()
        close_fn()
        return true
    end

    modal = InputContainer:new{
        dimen = Geom:new{ w = screen_w, h = screen_h },
        key_events = {
            Close = { { "Back" }, { "Press" } },
        },
        center,
    }
    modal.onClose = function()
        close_fn()
        return true
    end

    UIManager:show(modal)
end

function NextRead:buildProfileQRPayload(profile)
    local p = profile or build_unified_profile()
    local seen = {}
    local lines = {}
    for _i, fav in ipairs(p.favorites) do
        local k = normalize_text(fav.title)
        if k ~= "" and not seen[k] then
            seen[k] = true
            local entry = fav.title
            if fav.author and fav.author ~= "" then
                entry = entry .. " (" .. fav.author .. ")"
            end
            table.insert(lines, entry)
            if #lines >= 8 then break end
        end
    end
    local payload
    if #lines == 0 then
        payload = "Recommend 5 great fiction or non-fiction epub books."
    else
        payload = "Based on books I loved: " .. table.concat(lines, "; ") .. ". Suggest 5 similar books."
    end
    return utf8_truncate(payload, MAX_QR_PROFILE_BYTES)
end

function NextRead:beamProfileQR()
    local profile = build_unified_profile()
    local payload = self:buildProfileQRPayload(profile)
    profile = nil
    collectgarbage("collect")
    self:showQRModal(_("Reading Profile QR"), payload)
end

-- ============================================================================
-- Recommendations Menu & Item Actions
-- ============================================================================

function NextRead:openBookFromPath(path)
    local ReaderUI = require("apps/reader/readerui")
    UIManager:nextTick(function()
        if self.ui and self.ui.onClose then
            pcall(function() self.ui:onClose() end)
        end
        collectgarbage("collect")
        ReaderUI:showReader(path)
    end)
end

function NextRead:showPickActions(pick)
    local lookup_query = string.format("%s %s epub", pick.title, pick.author or ""):gsub("%s+", " "):gsub("^%s+", ""):gsub("%s+$", "")
    local buttons = {}

    if pick.kind == "kindle" then
        table.insert(buttons, {
            {
                text = _("Open Book on Kindle"),
                callback = function()
                    UIManager:close(self._action_box)
                    self._action_box = nil
                    self:openBookFromPath(pick.path)
                end,
            },
        })
    else
        table.insert(buttons, {
            {
                text = _("Copy Z-Library Search Query"),
                callback = function()
                    set_clipboard(lookup_query)
                    UIManager:close(self._action_box)
                    self._action_box = nil
                    UIManager:show(InfoMessage:new{
                        text = _("Copied to clipboard:\n") .. lookup_query,
                        timeout = 3,
                    })
                end,
            },
        })
    end

    table.insert(buttons, {
        {
            text = _("QR to Phone"),
            callback = function()
                UIManager:close(self._action_box)
                self._action_box = nil
                self:showQRModal(_("Book Lookup QR"), utf8_truncate(lookup_query, MAX_QR_BOOK_BYTES))
            end,
        },
        {
            text = _("Ignore Book"),
            callback = function()
                add_ignored_item(pick.key)
                UIManager:close(self._action_box)
                self._action_box = nil
                self:showRecommendations()
            end,
        },
    })

    table.insert(buttons, {
        {
            text = _("Cancel"),
            callback = function()
                UIManager:close(self._action_box)
                self._action_box = nil
            end,
        },
    })

    local author_line = (pick.author and pick.author ~= "") and ("\n" .. _("by ") .. pick.author) or ""
    local tag = pick.kind == "kindle" and "[On Kindle]" or "[Wishlist]"
    self._action_box = ConfirmBox:new{
        text = string.format("%s %s%s\n(%s)", tag, pick.title, author_line, pick.reason),
        buttons = buttons,
    }
    UIManager:show(self._action_box)
end

function NextRead:showRecommendations()
    local picks = score_and_rank_recommendations(resolve_books_dir())
    if #picks == 0 then
        UIManager:show(InfoMessage:new{
            text = _("No unread recommendations found. Add books to your library folder or import Goodreads CSV / Hardcover shelves."),
        })
        collectgarbage("collect")
        return
    end

    local menu_items = {}
    local max_show = math.min(#picks, 40)
    for i = 1, max_show do
        local pick = picks[i]
        local tag = pick.kind == "kindle" and "[On Kindle] " or "[Wishlist] "
        local author_part = (pick.author and pick.author ~= "") and (" — " .. pick.author) or ""
        table.insert(menu_items, {
            text = tag .. pick.title .. author_part,
            mandatory = pick.reason,
            callback = function()
                if self._rec_menu then
                    UIManager:close(self._rec_menu)
                    self._rec_menu = nil
                end
                self:showPickActions(pick)
            end,
        })
    end

    picks = nil
    self._rec_menu = Menu:new{
        title = _("NextRead Recommendations"),
        item_table = menu_items,
        is_borderless = true,
        is_popout = false,
        title_bar_left_icon = "appbar.menu",
        close_callback = function()
            if self._rec_menu then
                UIManager:close(self._rec_menu)
                self._rec_menu = nil
            end
            collectgarbage("collect")
        end,
    }
    UIManager:show(self._rec_menu)
end

function NextRead:syncHardcoverNow()
    local ok, msg = sync_hardcover_remote()
    UIManager:show(InfoMessage:new{
        text = msg,
        timeout = ok and 4 or 6,
    })
    collectgarbage("collect")
end

-- ============================================================================
-- Lifecycle, Menu, Dispatcher & End-of-Book Trigger
-- ============================================================================

function NextRead:init()
    self._end_prompted_session = false
    self:registerDispatcherActions()
    if self.ui and self.ui.menu then
        self.ui.menu:registerToMainMenu(self)
    end
end

function NextRead:registerDispatcherActions()
    Dispatcher:registerAction("nextread_show_picks", {
        category = "none",
        event = "NextReadShowPicks",
        title = _("NextRead: Show Recommendations"),
        general = true,
    })
    Dispatcher:registerAction("nextread_beam_qr", {
        category = "none",
        event = "NextReadBeamQR",
        title = _("NextRead: Beam Reading Profile QR"),
        general = true,
    })
    Dispatcher:registerAction("nextread_sync_hardcover", {
        category = "none",
        event = "NextReadSyncHardcover",
        title = _("NextRead: Sync Hardcover Shelves"),
        general = true,
    })
end

function NextRead:onNextReadShowPicks()
    self:showRecommendations()
    return true
end

function NextRead:onNextReadBeamQR()
    self:beamProfileQR()
    return true
end

function NextRead:onNextReadSyncHardcover()
    self:syncHardcoverNow()
    return true
end

function NextRead:addToMainMenu(menu_items)
    menu_items.nextread_recommender = {
        text = _("NextRead Recommender"),
        sorting_hint = "tools",
        sub_item_table = {
            {
                text = _("Show Recommendations"),
                callback = function()
                    self:showRecommendations()
                end,
            },
            {
                text = _("Beam Reading Profile QR to Phone"),
                callback = function()
                    self:beamProfileQR()
                end,
            },
            {
                text = _("Sync Hardcover Shelves (Wi-Fi)"),
                callback = function()
                    self:syncHardcoverNow()
                end,
            },
        },
    }
end

function NextRead:onEndOfBook()
    if self._end_prompted_session then
        return
    end
    self._end_prompted_session = true

    local box
    box = ConfirmBox:new{
        text = _("Finished this book! Ready for your next read?"),
        buttons = {
            {
                {
                    text = _("Show Picks"),
                    callback = function()
                        UIManager:close(box)
                        self:showRecommendations()
                    end,
                },
                {
                    text = _("QR to Phone"),
                    callback = function()
                        UIManager:close(box)
                        self:beamProfileQR()
                    end,
                },
                {
                    text = _("Dismiss"),
                    callback = function()
                        UIManager:close(box)
                    end,
                },
            },
        },
    }
    UIManager:nextTick(function()
        UIManager:show(box)
    end)
end

-- Export internal helpers for offline LuaJIT stress-testing
NextRead._internal = {
    parse_csv_rfc4180 = parse_csv_rfc4180,
    utf8_truncate = utf8_truncate,
    normalize_text = normalize_text,
    tokenize_keywords = tokenize_keywords,
    build_unified_profile = build_unified_profile,
    score_and_rank_recommendations = score_and_rank_recommendations,
    sync_hardcover_remote = sync_hardcover_remote,
    MAX_QR_PROFILE_BYTES = MAX_QR_PROFILE_BYTES,
}

return NextRead
