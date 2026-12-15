local Blitbuffer = require("ffi/blitbuffer")
local Button = require("ui/widget/button")
local ButtonTable = require("ui/widget/buttontable")
local CenterContainer = require("ui/widget/container/centercontainer")
local DataStorage = require("datastorage")
local Device = require("device")
local Dispatcher = require("dispatcher")
local Font = require("ui/font")
local FrameContainer = require("ui/widget/container/framecontainer")
local Geom = require("ui/geometry")
local HorizontalGroup = require("ui/widget/horizontalgroup")
local InfoMessage = require("ui/widget/infomessage")
local InputContainer = require("ui/widget/container/inputcontainer")
local LuaSettings = require("luasettings")
local Size = require("ui/size")
local TextBoxWidget = require("ui/widget/textboxwidget")
local TextWidget = require("ui/widget/textwidget")
local UIManager = require("ui/widget/uimanager")
local VerticalGroup = require("ui/widget/verticalgroup")
local VerticalSpan = require("ui/widget/verticalspan")
local WidgetContainer = require("ui/widget/container/widgetcontainer")
local lfs = require("libs/libkoreader-lfs")
local _ = require("gettext")

local Screen = Device.screen

local QUERY_LIMIT = 100
local MAX_QR_BYTES = 420

local InkDrill = WidgetContainer:extend{
    name = "inkdrill",
    is_doc_only = false,
}

-- ============================================================================
-- Helpers: Lua 5.1 / UTF-8 / Paths / Settings
-- ============================================================================

local function escape_lua_pattern(s)
    if not s or s == "" then return "" end
    return (s:gsub("([%(%)%.%%%+%-%*%?%[%]%^%$])", "%%%1"))
end

local function make_case_insensitive_pattern(word)
    local out = {}
    for i = 1, #word do
        local c = word:sub(i, i)
        if c:match("%a") then
            table.insert(out, "[" .. c:lower() .. c:upper() .. "]")
        else
            table.insert(out, escape_lua_pattern(c))
        end
    end
    return table.concat(out)
end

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

local function sanitize_csv_field(s)
    if not s or s == "" then return "" end
    local out = s:gsub("[\r\n]+", " ")
    out = out:gsub(";", ",")
    out = out:gsub("%s+", " "):gsub("^%s+", ""):gsub("%s+$", "")
    return out
end

local function resolve_export_dir()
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

local function safe_open_settings(path)
    local ok, s = pcall(function()
        return LuaSettings:open(path)
    end)
    if ok and s then return s end
    return nil
end

local function get_progress_path()
    return DataStorage:getSettingsDir() .. "/inkdrill_progress.lua"
end

local function load_progress_map()
    local s = safe_open_settings(get_progress_path())
    if not s then return {} end
    return s:readSetting("words") or {}
end

local function save_word_rating(word_key, rating)
    local s = safe_open_settings(get_progress_path())
    if not s then return end
    local map = s:readSetting("words") or {}
    local entry = map[word_key] or { reviews = 0, streak = 0 }
    entry.reviews = (entry.reviews or 0) + 1
    if rating == "again" then
        entry.streak = 0
    elseif rating == "good" then
        entry.streak = (entry.streak or 0) + 1
    elseif rating == "mastered" then
        entry.streak = math.max((entry.streak or 0) + 2, 5)
    end
    entry.last_rating = rating
    entry.updated_at = os.time()
    map[word_key] = entry
    s:saveSetting("words", map)
    s:flush()
end

-- ============================================================================
-- Sentence Reconstruction & Cloze Masking
-- ============================================================================

local function build_sentence_and_cloze(word, prev_ctx, next_ctx, blank_token)
    local w = word or ""
    local p = prev_ctx or ""
    local n = next_ctx or ""
    local full = (p .. w .. n):gsub("[\r\n]+", " "):gsub("%s+", " "):gsub("^%s+", ""):gsub("%s+$", "")
    if full == "" then
        full = w
    end
    local token = blank_token or "[ ________ ]"
    local cloze = full
    if w ~= "" then
        local pat = make_case_insensitive_pattern(w)
        local replaced, count = cloze:gsub(pat, token, 1)
        if count > 0 then
            cloze = replaced
        else
            cloze = (p .. token .. n):gsub("[\r\n]+", " "):gsub("%s+", " "):gsub("^%s+", ""):gsub("%s+$", "")
        end
    end
    return cloze, full
end

-- ============================================================================
-- SQLite Vocabulary Builder Reader (Bounded Batch + Immediate Handle Close)
-- ============================================================================

local function open_sq3()
    local ok, mod = pcall(require, "SQ3")
    if ok and mod then return mod end
    local ok2, mod2 = pcall(require, "lua-ljsqlite3/init")
    if ok2 and mod2 then return mod2 end
    return nil
end

local function inspect_table_columns(conn, table_name)
    local cols = {}
    pcall(function()
        local stmt = conn:prepare("PRAGMA table_info(" .. table_name .. ")")
        if stmt then
            while true do
                local row = stmt:step()
                if not row then break end
                local cname = row[2]
                if cname then cols[cname:lower()] = true end
            end
            stmt:close()
        end
    end)
    return cols
end

local function get_current_book_title(ui)
    if not ui or not ui.document then return nil end
    local ok, props = pcall(function() return ui.document:getProps() end)
    if ok and type(props) == "table" and props.title and props.title ~= "" then
        return props.title
    end
    if ui.document.file then
        local base = ui.document.file:match("([^/\\]+)$") or ""
        return (base:gsub("%.[^%.]+$", ""))
    end
    return nil
end

local function fetch_vocabulary_items(opts)
    opts = opts or {}
    local db_path = DataStorage:getSettingsDir() .. "/vocabulary_builder.sqlite3"
    if lfs.attributes(db_path, "mode") ~= "file" then
        return {}, "missing_db"
    end
    local SQ3 = open_sq3()
    if not SQ3 then
        return {}, "no_sq3"
    end

    local items = {}
    local conn
    local ok_query = pcall(function()
        conn = SQ3.open(db_path, "ro")
        local vcols = inspect_table_columns(conn, "vocabulary")
        if not vcols["word"] then return end
        local tcols = inspect_table_columns(conn, "title")
        local has_title_tbl = tcols["id"] and (tcols["name"] or tcols["title"])
        local title_col = tcols["name"] and "t.name" or (tcols["title"] and "t.title" or "''")

        local sel_prev = vcols["prev_context"] and "v.prev_context" or "''"
        local sel_next = vcols["next_context"] and "v.next_context" or "''"
        local sel_rev = vcols["review_count"] and "COALESCE(v.review_count, 1)" or "1"
        local sel_streak = vcols["streak_count"] and "COALESCE(v.streak_count, 0)" or "0"
        local sel_last = vcols["last_review"] and "COALESCE(v.last_review, 0)" or "0"
        local sel_ctime = vcols["create_time"] and "COALESCE(v.create_time, 0)" or "0"
        local sel_title = has_title_tbl and ("COALESCE(" .. title_col .. ", '')") or "''"
        local join_sql = has_title_tbl and "LEFT JOIN title t ON v.title_id = t.id" or ""

        local where_sql = ""
        if opts.book_title and opts.book_title ~= "" and has_title_tbl then
            local escaped_title = opts.book_title:gsub("'", "''")
            where_sql = "WHERE " .. title_col .. " = '" .. escaped_title .. "'"
        end

        local order_sql = "ORDER BY " .. sel_rev .. " DESC, " .. sel_streak .. " ASC, " .. sel_ctime .. " DESC"
        local limit_num = tonumber(opts.limit) or QUERY_LIMIT
        local sql = string.format(
            "SELECT v.word, %s, %s, %s, %s, %s, %s, %s FROM vocabulary v %s %s %s LIMIT %d",
            sel_prev, sel_next, sel_rev, sel_streak, sel_last, sel_ctime, sel_title,
            join_sql, where_sql, order_sql, limit_num
        )

        local stmt = conn:prepare(sql)
        if stmt then
            while true do
                local row = stmt:step()
                if not row then break end
                local word = row[1] or ""
                if word ~= "" then
                    table.insert(items, {
                        word = word,
                        prev_context = row[2] or "",
                        next_context = row[3] or "",
                        review_count = tonumber(row[4]) or 1,
                        streak_count = tonumber(row[5]) or 0,
                        last_review = tonumber(row[6]) or 0,
                        create_time = tonumber(row[7]) or 0,
                        book_title = (row[8] and row[8] ~= "") and row[8] or _("Unknown Book"),
                    })
                end
            end
            stmt:close()
        end
    end)

    if conn then
        pcall(function() conn:close() end)
    end

    if not ok_query then
        return {}, "query_error"
    end

    -- Merge local InkDrill progress and sort difficult words first
    local progress = load_progress_map()
    for _i, it in ipairs(items) do
        local p = progress[it.word:lower()]
        it.local_streak = p and (p.streak or 0) or 0
        it.difficulty = (it.review_count * 2) - it.streak_count - it.local_streak
    end

    table.sort(items, function(a, b)
        if a.difficulty == b.difficulty then
            return a.review_count > b.review_count
        end
        return a.difficulty > b.difficulty
    end)

    if opts.hard_only then
        local hard = {}
        for _i, it in ipairs(items) do
            if it.review_count >= 2 or it.streak_count == 0 then
                table.insert(hard, it)
            end
        end
        items = hard
    end

    return items, "ok"
end

-- ============================================================================
-- CSV Flashcard Exporter (Strict 1-Semicolon Split)
-- ============================================================================

local function export_vocab_to_csv(hard_only)
    local items, status = fetch_vocabulary_items{ hard_only = hard_only, limit = QUERY_LIMIT }
    if status == "missing_db" then
        return false, _("vocabulary_builder.sqlite3 not found in KOReader settings.")
    end
    if #items == 0 then
        return false, _("No matching vocabulary entries found to export.")
    end

    local out_dir = resolve_export_dir()
    local out_path = out_dir .. "/inkdrill_vocab_export.csv"
    local f, err = io.open(out_path, "wb")
    if not f then
        return false, string.format(_("Cannot write CSV to %s: %s"), out_path, tostring(err))
    end

    local written = 0
    for _i, it in ipairs(items) do
        local cloze, full = build_sentence_and_cloze(it.word, it.prev_context, it.next_context, "[___]")
        local front = sanitize_csv_field(cloze)
        local back = string.format(
            "%s | %s | Book: %s",
            sanitize_csv_field(it.word),
            sanitize_csv_field(full),
            sanitize_csv_field(it.book_title)
        )
        f:write(front .. "; " .. back .. "\n")
        written = written + 1
    end
    f:close()
    items = nil
    return true, string.format(_("Exported %d flashcards to:\n%s"), written, out_path)
end

-- ============================================================================
-- Cloze Flashcard Modal (Cross-DPI + D-Pad/KeyEvent + Touch)
-- ============================================================================

function InkDrill:closeDrillModal()
    if self._drill_modal then
        UIManager:close(self._drill_modal)
        self._drill_modal = nil
    end
    self._drill_items = nil
    self._drill_idx = nil
    collectgarbage("collect")
end

function InkDrill:renderDrillCard()
    if self._drill_modal then
        UIManager:close(self._drill_modal)
        self._drill_modal = nil
    end

    if not self._drill_items or #self._drill_items == 0 or self._drill_idx > #self._drill_items then
        self:closeDrillModal()
        UIManager:show(InfoMessage:new{
            text = _("Drill complete! Great work."),
            timeout = 3,
        })
        return
    end

    local item = self._drill_items[self._drill_idx]
    local cloze, full = build_sentence_and_cloze(item.word, item.prev_context, item.next_context, "[ ________ ]")

    local screen_w = Screen:getWidth()
    local screen_h = Screen:getHeight()
    local card_w = math.floor(screen_w * 0.88)
    local inner_w = card_w - Screen:scaleBySize(32)

    local header_txt = string.format(
        _("%s  ·  Looked up: %dx  (%d/%d)"),
        utf8_truncate(item.book_title, 34),
        item.review_count,
        self._drill_idx,
        #self._drill_items
    )

    local header_widget = TextWidget:new{
        text = header_txt,
        face = Font:getFace("smallinfofont", Screen:scaleBySize(15)),
        max_width = inner_w,
    }

    local body_text = self._revealed
        and string.format(_("Word: %s\n\n%s"), item.word, full)
        or cloze

    local body_widget = TextBoxWidget:new{
        text = body_text,
        face = Font:getFace("cfont", Screen:scaleBySize(19)),
        width = inner_w,
    }

    local btn_rows
    if not self._revealed then
        btn_rows = {
            {
                {
                    text = _("Reveal Word"),
                    callback = function()
                        self._revealed = true
                        self:renderDrillCard()
                    end,
                },
                {
                    text = _("Skip"),
                    callback = function()
                        self._revealed = false
                        self._drill_idx = self._drill_idx + 1
                        self:renderDrillCard()
                    end,
                },
                {
                    text = _("Close"),
                    callback = function()
                        self:closeDrillModal()
                    end,
                },
            },
        }
    else
        local function rate_and_next(rating)
            save_word_rating(item.word:lower(), rating)
            self._revealed = false
            self._drill_idx = self._drill_idx + 1
            self:renderDrillCard()
        end
        btn_rows = {
            {
                { text = _("Again (Hard)"), callback = function() rate_and_next("again") end },
                { text = _("Good"), callback = function() rate_and_next("good") end },
                { text = _("Mastered"), callback = function() rate_and_next("mastered") end },
            },
            {
                {
                    text = _("Skip"),
                    callback = function()
                        self._revealed = false
                        self._drill_idx = self._drill_idx + 1
                        self:renderDrillCard()
                    end,
                },
                {
                    text = _("Close"),
                    callback = function()
                        self:closeDrillModal()
                    end,
                },
            },
        }
    end

    local btn_table = ButtonTable:new{
        width = inner_w,
        buttons = btn_rows,
    }

    local content = VerticalGroup:new{
        align = "center",
        header_widget,
        VerticalSpan:new{ width = Screen:scaleBySize(12) },
        body_widget,
        VerticalSpan:new{ width = Screen:scaleBySize(16) },
        btn_table,
    }

    local card = FrameContainer:new{
        background = Blitbuffer.COLOR_WHITE,
        bordersize = Size.border.window,
        radius = Size.radius.window,
        padding = Screen:scaleBySize(16),
        width = card_w,
        content,
    }

    local center = CenterContainer:new{
        dimen = Geom:new{ w = screen_w, h = screen_h },
        card,
    }

    local modal = InputContainer:new{
        dimen = Geom:new{ w = screen_w, h = screen_h },
        key_events = {
            Close = { { "Back" }, { "Press" } },
        },
        center,
    }
    modal.onClose = function()
        self:closeDrillModal()
        return true
    end
    modal.onTapClose = function()
        self:closeDrillModal()
        return true
    end

    self._drill_modal = modal
    UIManager:show(modal)
end

function InkDrill:startClozeDrill(current_book_only)
    local book_title = current_book_only and get_current_book_title(self.ui) or nil
    if current_book_only and not book_title then
        UIManager:show(InfoMessage:new{
            text = _("Open a book first to drill vocabulary from the current book."),
        })
        return
    end

    local items, status = fetch_vocabulary_items{
        book_title = book_title,
        limit = QUERY_LIMIT,
    }
    if status == "missing_db" then
        UIManager:show(InfoMessage:new{
            text = _("vocabulary_builder.sqlite3 not found. Look up words in KOReader first."),
        })
        return
    end
    if #items == 0 then
        UIManager:show(InfoMessage:new{
            text = _("No vocabulary entries found for this filter."),
        })
        return
    end

    self._drill_items = items
    self._drill_idx = 1
    self._revealed = false
    self:renderDrillCard()
end

-- ============================================================================
-- QR Beam (<= 420 chars, White Quiet-Zone Padding, D-Pad + Touch Close)
-- ============================================================================

function InkDrill:buildTopHardWordsQR()
    local items, status = fetch_vocabulary_items{ limit = 20 }
    if status == "missing_db" or #items == 0 then
        return nil, _("No vocabulary words available to beam.")
    end
    local lines = {}
    local limit = math.min(#items, 5)
    for i = 1, limit do
        local it = items[i]
        table.insert(lines, string.format("%d. %s (%dx)", i, it.word, it.review_count))
    end
    items = nil
    local payload = "Define & quiz me on these words: " .. table.concat(lines, "; ")
    return utf8_truncate(payload, MAX_QR_BYTES), nil
end

function InkDrill:beamHardWordsQR()
    local payload, err = self:buildTopHardWordsQR()
    if not payload then
        UIManager:show(InfoMessage:new{ text = err })
        return
    end

    local ok_qr, QRWidget = pcall(require, "ui/widget/qrwidget")
    if not ok_qr or not QRWidget then
        UIManager:show(InfoMessage:new{
            text = _("QRWidget unavailable on this build.\n\n") .. payload,
        })
        return
    end

    local screen_w = Screen:getWidth()
    local screen_h = Screen:getHeight()
    local qr_size = math.floor(math.min(screen_w, screen_h) * 0.58)
    local quiet_pad = Screen:scaleBySize(16)

    local qr_padded = FrameContainer:new{
        background = Blitbuffer.COLOR_WHITE,
        bordersize = 0,
        padding = quiet_pad,
        QRWidget:new{
            text = payload,
            width = qr_size,
            height = qr_size,
        },
    }

    local modal
    local close_fn = function()
        if modal then
            UIManager:close(modal)
            modal = nil
        end
        collectgarbage("collect")
    end

    local content = VerticalGroup:new{
        align = "center",
        TextWidget:new{
            text = _("Top 5 Hard Words QR"),
            face = Font:getFace("cfont", Screen:scaleBySize(19)),
            bold = true,
        },
        qr_padded,
        TextWidget:new{
            text = string.format(_("%d bytes · Scan with phone"), #payload),
            face = Font:getFace("smallinfofont", Screen:scaleBySize(14)),
        },
        HorizontalGroup:new{
            allow_newline = false,
            Button:new{ text = _("Close"), callback = close_fn },
        },
    }

    local card = FrameContainer:new{
        background = Blitbuffer.COLOR_WHITE,
        bordersize = Size.border.window,
        radius = Size.radius.window,
        padding = Screen:scaleBySize(14),
        content,
    }

    local center = CenterContainer:new{
        dimen = Geom:new{ w = screen_w, h = screen_h },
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

-- ============================================================================
-- Lifecycle, Menu & Dispatcher
-- ============================================================================

function InkDrill:init()
    self:registerDispatcherActions()
    if self.ui and self.ui.menu then
        self.ui.menu:registerToMainMenu(self)
    end
end

function InkDrill:registerDispatcherActions()
    Dispatcher:registerAction("inkdrill_drill_all", {
        category = "none",
        event = "InkDrillAll",
        title = _("InkDrill: Cloze Drill (All Books)"),
        general = true,
    })
    Dispatcher:registerAction("inkdrill_drill_book", {
        category = "none",
        event = "InkDrillBook",
        title = _("InkDrill: Cloze Drill (This Book)"),
        reader = true,
    })
    Dispatcher:registerAction("inkdrill_export_csv", {
        category = "none",
        event = "InkDrillExportCSV",
        title = _("InkDrill: Export Repeat Lookups CSV"),
        general = true,
    })
    Dispatcher:registerAction("inkdrill_beam_qr", {
        category = "none",
        event = "InkDrillBeamQR",
        title = _("InkDrill: Beam Hard Words QR"),
        general = true,
    })
end

function InkDrill:onInkDrillAll()
    self:startClozeDrill(false)
    return true
end

function InkDrill:onInkDrillBook()
    self:startClozeDrill(true)
    return true
end

function InkDrill:onInkDrillExportCSV()
    local _ok, msg = export_vocab_to_csv(true)
    UIManager:show(InfoMessage:new{ text = msg, timeout = 4 })
    collectgarbage("collect")
    return true
end

function InkDrill:onInkDrillBeamQR()
    self:beamHardWordsQR()
    return true
end

function InkDrill:addToMainMenu(menu_items)
    menu_items.inkdrill_vocab_trainer = {
        text = _("InkDrill Vocab Trainer"),
        sorting_hint = "tools",
        sub_item_table = {
            {
                text = _("Start Cloze Drill (All Books)"),
                callback = function()
                    self:startClozeDrill(false)
                end,
            },
            {
                text = _("Start Cloze Drill (This Book)"),
                callback = function()
                    self:startClozeDrill(true)
                end,
            },
            {
                text = _("Export Repeat Lookups to CSV"),
                callback = function()
                    local _ok, msg = export_vocab_to_csv(true)
                    UIManager:show(InfoMessage:new{ text = msg, timeout = 4 })
                    collectgarbage("collect")
                end,
            },
            {
                text = _("Export All Vocabulary to CSV"),
                callback = function()
                    local _ok, msg = export_vocab_to_csv(false)
                    UIManager:show(InfoMessage:new{ text = msg, timeout = 4 })
                    collectgarbage("collect")
                end,
            },
            {
                text = _("Beam Hard Words QR to Phone"),
                callback = function()
                    self:beamHardWordsQR()
                end,
            },
        },
    }
end

function InkDrill:onCloseDocument()
    self:closeDrillModal()
end

InkDrill._internal = {
    escape_lua_pattern = escape_lua_pattern,
    build_sentence_and_cloze = build_sentence_and_cloze,
    sanitize_csv_field = sanitize_csv_field,
    utf8_truncate = utf8_truncate,
    fetch_vocabulary_items = fetch_vocabulary_items,
    export_vocab_to_csv = export_vocab_to_csv,
    resolve_export_dir = resolve_export_dir,
    MAX_QR_BYTES = MAX_QR_BYTES,
}

return InkDrill
