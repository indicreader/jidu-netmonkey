local Blitbuffer = require("ffi/blitbuffer")
local Button = require("ui/widget/button")
local ButtonTable = require("ui/widget/buttontable")
local CenterContainer = require("ui/widget/container/centercontainer")
local ConfirmBox = require("ui/widget/confirmbox")
local DataStorage = require("datastorage")
local Device = require("device")
local Dispatcher = require("dispatcher")
local Font = require("ui/font")
local FrameContainer = require("ui/widget/container/framecontainer")
local Geom = require("ui/geometry")
local HorizontalGroup = require("ui/widget/horizontalgroup")
local ImageWidget = require("ui/widget/imagewidget")
local InfoMessage = require("ui/widget/infomessage")
local InputContainer = require("ui/widget/container/inputcontainer")
local Size = require("ui/size")
local TextBoxWidget = require("ui/widget/textboxwidget")
local TextWidget = require("ui/widget/textwidget")
local UIManager = require("ui/widget/uimanager")
local VerticalGroup = require("ui/widget/verticalgroup")
local VerticalSpan = require("ui/widget/verticalspan")
local Widget = require("ui/widget/widget")
local WidgetContainer = require("ui/widget/container/widgetcontainer")
local lfs = require("libs/libkoreader-lfs")
local _ = require("gettext")

local Screen = Device.screen

local MAX_QR_BYTES = 450
local MAX_QUOTE_BYTES = 95

local BookReceipt = WidgetContainer:extend{
    name = "bookreceipt",
    is_doc_only = false,
}

-- ============================================================================
-- UTF-8, Slug & Path Helpers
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

local function make_slug(s)
    local out = (s or "Book"):gsub("[^%w]+", "_"):gsub("^_+", ""):gsub("_+$", "")
    if out == "" then out = "Book" end
    return out:sub(1, 48)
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

local function safe_mkdir(dir)
    if lfs.attributes(dir, "mode") == "directory" then
        return true
    end
    pcall(function() lfs.mkdir(dir) end)
    return lfs.attributes(dir, "mode") == "directory"
end

local function format_duration_hm(seconds)
    local sec = math.max(0, math.floor(tonumber(seconds) or 0))
    local hours = math.floor(sec / 3600)
    local mins = math.floor((sec % 3600) / 60)
    return string.format("%dh %02dm", hours, mins)
end

local function extract_isbn(identifiers)
    if type(identifiers) == "string" and identifiers ~= "" then
        local isbn = identifiers:match("(%d[%d%-]+%d)")
        if isbn and #isbn >= 10 then
            return isbn:gsub("%-", "")
        end
    elseif type(identifiers) == "table" then
        for _k, v in pairs(identifiers) do
            if type(v) == "string" then
                local isbn = v:match("(%d[%d%-]+%d)")
                if isbn and #isbn >= 10 then
                    return isbn:gsub("%-", "")
                end
            end
        end
    end
    return nil
end

local function deterministic_receipt_id(title)
    local h = 142
    for i = 1, #(title or "") do
        h = (h * 31 + string.byte(title, i)) % 10000
    end
    return string.format("%04d", h)
end

-- ============================================================================
-- Procedural Vertical Barcode Widget (1-bit Pure Black on White)
-- ============================================================================

local BarcodeWidget = Widget:extend{
    code = "9780000000000-KO",
    width = 220,
    height = 36,
}

function BarcodeWidget:getSize()
    return Geom:new{ w = self.width, h = self.height }
end

function BarcodeWidget:paintTo(bb, x, y)
    if not bb or not bb.paintRect then return end
    local code = self.code or "000000-KO"
    local bars = {}
    for i = 1, #code do
        local b = string.byte(code, i)
        -- Generate 4 alternating bar/space widths per character
        table.insert(bars, (b % 3) + 1)
        table.insert(bars, ((math.floor(b / 3)) % 2) + 1)
        table.insert(bars, ((math.floor(b / 6)) % 3) + 1)
        table.insert(bars, ((math.floor(b / 18)) % 2) + 1)
    end
    local total_units = 0
    for _i, u in ipairs(bars) do total_units = total_units + u end
    if total_units <= 0 then return end

    local unit_w = math.max(1, math.floor(self.width / total_units))
    local drawn_w = unit_w * total_units
    local cur_x = x + math.floor((self.width - drawn_w) / 2)
    for idx, u in ipairs(bars) do
        local w = u * unit_w
        if (idx % 2) == 1 then
            bb:paintRect(cur_x, y, w, self.height, Blitbuffer.COLOR_BLACK)
        end
        cur_x = cur_x + w
    end
end

-- ============================================================================
-- Lazy Data Collector (SQLite + Document Metadata + Highlights)
-- ============================================================================

local function open_sq3()
    local ok, mod = pcall(require, "SQ3")
    if ok and mod then return mod end
    local ok2, mod2 = pcall(require, "lua-ljsqlite3/init")
    if ok2 and mod2 then return mod2 end
    return nil
end

local function query_sqlite_stats(title)
    local stats = {
        total_read_time = 0,
        total_read_pages = 0,
        started_ts = nil,
        finished_ts = nil,
        active_days = 1,
    }
    local db_path = DataStorage:getSettingsDir() .. "/statistics.sqlite3"
    if lfs.attributes(db_path, "mode") ~= "file" then
        return stats
    end
    local SQ3 = open_sq3()
    if not SQ3 then return stats end

    local conn
    pcall(function()
        conn = SQ3.open(db_path, "ro")
        local escaped = (title or ""):gsub("'", "''")
        local book_id
        local stmt = conn:prepare(string.format(
            "SELECT id, total_read_time, total_read_pages, last_open FROM book WHERE title = '%s' LIMIT 1",
            escaped
        ))
        if stmt then
            local row = stmt:step()
            if row then
                book_id = tonumber(row[1])
                stats.total_read_time = tonumber(row[2]) or 0
                stats.total_read_pages = tonumber(row[3]) or 0
                stats.finished_ts = tonumber(row[4])
            end
            stmt:close()
        end

        if book_id then
            local stmt2 = conn:prepare(string.format(
                "SELECT MIN(start_time), MAX(start_time), COUNT(DISTINCT date(start_time, 'unixepoch', 'localtime')) FROM page_stat_data WHERE id_book = %d",
                book_id
            ))
            if stmt2 then
                local r2 = stmt2:step()
                if r2 then
                    stats.started_ts = tonumber(r2[1]) or stats.started_ts
                    stats.finished_ts = tonumber(r2[2]) or stats.finished_ts
                    local days = tonumber(r2[3])
                    if days and days >= 1 then
                        stats.active_days = days
                    end
                end
                stmt2:close()
            end
        end
    end)

    if conn then
        pcall(function() conn:close() end)
    end
    return stats
end

local function extract_top_highlights(ui)
    local out = {}
    local raw_list
    if ui and ui.annotation and type(ui.annotation.annotations) == "table" then
        raw_list = ui.annotation.annotations
    elseif ui and ui.doc_settings and ui.doc_settings.readSetting then
        raw_list = ui.doc_settings:readSetting("annotations")
    end

    if type(raw_list) ~= "table" then
        return out
    end

    for _i, ann in ipairs(raw_list) do
        if type(ann) == "table" and ann.text and ann.text ~= "" then
            local clean = ann.text:gsub("[\r\n]+", " "):gsub("%s+", " "):gsub("^%s+", ""):gsub("%s+$", "")
            if clean ~= "" then
                local pg = ann.pageno or ann.page or "?"
                table.insert(out, {
                    text = utf8_truncate(clean, MAX_QUOTE_BYTES),
                    page = tostring(pg),
                })
                if #out >= 2 then break end
            end
        end
    end
    return out
end

function BookReceipt:collectReceiptData()
    if not self.ui or not self.ui.document then
        return nil
    end

    local doc = self.ui.document
    local ok_props, props = pcall(function() return doc:getProps() end)
    props = (ok_props and type(props) == "table") and props or {}

    local title = (props.title and props.title ~= "") and props.title or _("Untitled Book")
    if title == _("Untitled Book") and doc.file then
        local fname = doc.file:match("([^/\\]+)$") or ""
        local base = fname:gsub("%.[^%.]+$", "")
        if base ~= "" then title = base end
    end
    local author = (props.authors and props.authors ~= "") and props.authors or _("Unknown Author")
    local total_pages = 1
    local ok_cnt, cnt = pcall(function() return doc:getPageCount() end)
    if ok_cnt and tonumber(cnt) and tonumber(cnt) > 0 then
        total_pages = math.floor(tonumber(cnt))
    end

    local cur_page = total_pages
    pcall(function()
        if self.ui.view and self.ui.view.state and self.ui.view.state.page then
            cur_page = math.floor(tonumber(self.ui.view.state.page) or total_pages)
        elseif self.ui.getCurrentPage then
            cur_page = math.floor(tonumber(self.ui:getCurrentPage()) or total_pages)
        end
    end)
    cur_page = math.max(1, math.min(cur_page, total_pages))
    local pct = math.floor((cur_page / total_pages) * 100 + 0.5)

    local stats = query_sqlite_stats(title)
    local read_sec = stats.total_read_time > 0 and stats.total_read_time or 0
    local read_mins = read_sec / 60
    local pages_for_wpm = stats.total_read_pages > 0 and stats.total_read_pages or cur_page
    local wpm = 0
    if read_mins >= 1 then
        wpm = math.floor((pages_for_wpm * 275) / read_mins + 0.5)
    end
    local daily_avg = math.floor((read_mins / math.max(1, stats.active_days)) + 0.5)

    local now_ts = os.time()
    local started_str = stats.started_ts and os.date("%Y-%m-%d", stats.started_ts) or os.date("%Y-%m-%d", now_ts)
    local finished_str = stats.finished_ts and os.date("%Y-%m-%d", stats.finished_ts) or os.date("%Y-%m-%d", now_ts)

    local isbn = extract_isbn(props.identifiers)
    local barcode_id = (isbn or ("KO" .. deterministic_receipt_id(title))) .. "-KO"

    local cover_bb
    pcall(function()
        if doc.getCoverPageImage then
            cover_bb = doc:getCoverPageImage()
        end
    end)

    return {
        title = title,
        author = author,
        cur_page = cur_page,
        total_pages = total_pages,
        pct = pct,
        date_str = os.date("%Y-%m-%d %H:%M", now_ts),
        receipt_no = deterministic_receipt_id(title),
        started = started_str,
        finished = finished_str,
        read_time = format_duration_hm(read_sec),
        wpm = wpm,
        daily_avg = daily_avg,
        streak = stats.active_days,
        highlights = extract_top_highlights(self.ui),
        barcode_id = barcode_id,
        cover_bb = cover_bb,
    }
end

-- ============================================================================
-- Receipt Snapshot Exporter (PNG + Markdown Log)
-- ============================================================================

function BookReceipt:saveReceiptFiles(data, card_widget)
    local home = resolve_home_dir()
    local out_dir = home .. "/ReadingReceipts"
    safe_mkdir(out_dir)

    local slug = make_slug(data.title)
    local png_path = out_dir .. "/" .. slug .. "_Receipt.png"
    local md_path = out_dir .. "/book_receipts.md"

    local saved_png = false
    if card_widget and Blitbuffer.new then
        pcall(function()
            local sz = card_widget:getSize()
            if sz and sz.w > 0 and sz.h > 0 then
                local offscreen = Blitbuffer.new(sz.w, sz.h, Blitbuffer.TYPE_BB8)
                if offscreen then
                    offscreen:fill(Blitbuffer.COLOR_WHITE)
                    card_widget:paintTo(offscreen, 0, 0)
                    if offscreen.writePNG then
                        offscreen:writePNG(png_path)
                        saved_png = true
                    end
                    offscreen:free()
                end
            end
        end)
    end

    local f = io.open(md_path, "ab")
    if f then
        f:write(string.format(
            "## %s — %s (%s)\n- Completed: %d%% (%d/%d)\n- Read Time: %s | %d WPM | Streak: %d days\n\n",
            data.title, data.author, data.finished, data.pct, data.cur_page, data.total_pages,
            data.read_time, data.wpm, data.streak
        ))
        f:close()
    end

    if saved_png then
        return true, string.format(_("Saved PNG & log:\n%s"), png_path)
    end
    return true, string.format(_("Saved Markdown receipt log:\n%s"), md_path)
end

-- ============================================================================
-- QR Beam Modal (<= 450 bytes, White Quiet-Zone Padding)
-- ============================================================================

function BookReceipt:buildQRPayload(data)
    local quote_part = ""
    if data.highlights and data.highlights[1] then
        quote_part = ' | Top quote: "' .. data.highlights[1].text .. '"'
    end
    local raw = string.format(
        "Finished: %s by %s | %dp in %s (~%d WPM)%s",
        data.title, data.author, data.total_pages, data.read_time, data.wpm, quote_part
    )
    return utf8_truncate(raw, MAX_QR_BYTES)
end

function BookReceipt:showReceiptQR(data)
    local payload = self:buildQRPayload(data)
    local ok_qr, QRWidget = pcall(require, "ui/widget/qrwidget")
    if not ok_qr or not QRWidget then
        UIManager:show(InfoMessage:new{
            text = _("QRWidget unavailable on this build.\n\n") .. payload,
        })
        return
    end

    local screen_w = Screen:getWidth()
    local screen_h = Screen:getHeight()
    local qr_size = math.floor(math.min(screen_w, screen_h) * 0.56)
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
            text = _("Book Receipt QR"),
            face = Font:getFace("cfont", Screen:scaleBySize(18)),
            bold = true,
        },
        qr_padded,
        TextWidget:new{
            text = string.format(_("%d bytes · Scan with phone"), #payload),
            face = Font:getFace("smallinfofont", Screen:scaleBySize(13)),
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
        padding = Screen:scaleBySize(12),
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
-- Thermal-Printer Receipt Modal UI (600x800 Safe + Cross-DPI + D-Pad/Touch)
-- ============================================================================

function BookReceipt:closeReceiptModal()
    if self._receipt_modal then
        UIManager:close(self._receipt_modal)
        self._receipt_modal = nil
    end
    if self._active_cover_bb then
        pcall(function()
            if self._active_cover_bb.free then
                self._active_cover_bb:free()
            end
        end)
        self._active_cover_bb = nil
    end
    self._active_card = nil
    collectgarbage("collect")
end

function BookReceipt:showReceiptModal()
    local data = self:collectReceiptData()
    if not data then
        UIManager:show(InfoMessage:new{
            text = _("Open a book first to generate its Book Completion Receipt."),
        })
        return
    end

    self:closeReceiptModal()
    self._active_cover_bb = data.cover_bb

    local screen_w = Screen:getWidth()
    local screen_h = Screen:getHeight()
    local card_w = math.floor(screen_w * 0.86)
    local inner_w = card_w - Screen:scaleBySize(24)

    local mono_face = Font:getFace("smallinfofont", Screen:scaleBySize(12))
    local title_face = Font:getFace("cfont", Screen:scaleBySize(16))

    -- Cover thumbnail (max ~15% of screen height so 600x800 never overflows)
    local cover_widget
    local max_cov_h = math.min(Screen:scaleBySize(120), math.floor(screen_h * 0.15))
    local max_cov_w = math.min(Screen:scaleBySize(85), math.floor(inner_w * 0.30))
    if data.cover_bb then
        cover_widget = FrameContainer:new{
            background = Blitbuffer.COLOR_WHITE,
            color = Blitbuffer.COLOR_BLACK,
            bordersize = Screen:scaleBySize(1),
            padding = Screen:scaleBySize(2),
            ImageWidget:new{
                image = data.cover_bb,
                width = max_cov_w,
                height = max_cov_h,
                scale_factor = 0,
            },
        }
    else
        cover_widget = FrameContainer:new{
            background = Blitbuffer.COLOR_WHITE,
            color = Blitbuffer.COLOR_BLACK,
            bordersize = Screen:scaleBySize(1),
            padding = Screen:scaleBySize(6),
            TextWidget:new{
                text = "[ " .. utf8_truncate(data.title, 18) .. " ]",
                face = mono_face,
            },
        }
    end

    local lines = {
        "*** KOREADER LIBRARY RECEIPT ***",
        string.format("DATE: %s | #%s", data.date_str, data.receipt_no),
        "====================================",
        "TITLE: " .. utf8_truncate(data.title, 34),
        "AUTHOR: " .. utf8_truncate(data.author, 33),
        string.format("COMPLETED: %d%% (PAGE %d / %d)", data.pct, data.cur_page, data.total_pages),
        "------------------------------------",
        string.format("STARTED: %s | FINISHED: %s", data.started, data.finished),
        string.format("READ TIME: %s   | WPM: %d", data.read_time, data.wpm),
        string.format("DAILY AVG: %d min | STREAK: %d DAYS", data.daily_avg, data.streak),
        "------------------------------------",
        "*** TOP HIGHLIGHTS ***",
    }
    if #data.highlights == 0 then
        table.insert(lines, "• (No highlights recorded yet)")
    else
        for _i, hl in ipairs(data.highlights) do
            table.insert(lines, string.format('• "%s" - p.%s', hl.text, hl.page))
        end
    end
    table.insert(lines, "------------------------------------")
    table.insert(lines, "*** THANK YOU FOR READING ***")

    local body_box = TextBoxWidget:new{
        text = table.concat(lines, "\n"),
        face = mono_face,
        width = inner_w,
    }

    local barcode = BarcodeWidget:new{
        code = data.barcode_id,
        width = math.floor(inner_w * 0.72),
        height = math.max(20, math.floor(screen_h * 0.045)),
    }

    local card
    local btn_table = ButtonTable:new{
        width = inner_w,
        buttons = {
            {
                {
                    text = _("Beam QR to Phone"),
                    callback = function()
                        self:showReceiptQR(data)
                    end,
                },
                {
                    text = _("Save Receipt"),
                    callback = function()
                        local _ok, msg = self:saveReceiptFiles(data, card)
                        UIManager:show(InfoMessage:new{ text = msg, timeout = 3 })
                    end,
                },
            },
            {
                {
                    text = _("Close"),
                    callback = function()
                        self:closeReceiptModal()
                    end,
                },
            },
        },
    }

    local content = VerticalGroup:new{
        align = "center",
        TextWidget:new{
            text = _("BOOK COMPLETION RECEIPT"),
            face = title_face,
            bold = true,
        },
        VerticalSpan:new{ width = Screen:scaleBySize(4) },
        cover_widget,
        VerticalSpan:new{ width = Screen:scaleBySize(4) },
        body_box,
        VerticalSpan:new{ width = Screen:scaleBySize(4) },
        barcode,
        TextWidget:new{
            text = data.barcode_id,
            face = mono_face,
        },
        VerticalSpan:new{ width = Screen:scaleBySize(6) },
        btn_table,
    }

    card = FrameContainer:new{
        background = Blitbuffer.COLOR_WHITE,
        color = Blitbuffer.COLOR_BLACK,
        bordersize = Size.border.window,
        radius = Size.radius.window,
        padding = Screen:scaleBySize(10),
        width = card_w,
        content,
    }
    self._active_card = card

    local center = CenterContainer:new{
        dimen = Geom:new{ w = screen_w, h = screen_h },
        card,
    }
    center.onTapClose = function()
        self:closeReceiptModal()
        return true
    end

    local modal = InputContainer:new{
        dimen = Geom:new{ w = screen_w, h = screen_h },
        key_events = {
            Close = { { "Back" }, { "Press" } },
        },
        center,
    }
    modal.onClose = function()
        self:closeReceiptModal()
        return true
    end

    self._receipt_modal = modal
    UIManager:show(modal)
end

-- ============================================================================
-- Lifecycle, Menu, Dispatcher & End-of-Book Hook
-- ============================================================================

function BookReceipt:init()
    self._end_prompted_session = false
    self:registerDispatcherActions()
    if self.ui and self.ui.menu then
        self.ui.menu:registerToMainMenu(self)
    end
end

function BookReceipt:registerDispatcherActions()
    Dispatcher:registerAction("bookreceipt_show", {
        category = "none",
        event = "BookReceiptShow",
        title = _("Show Book Receipt"),
        reader = true,
    })
end

function BookReceipt:onBookReceiptShow()
    self:showReceiptModal()
    return true
end

function BookReceipt:addToMainMenu(menu_items)
    menu_items.book_receipt_generator = {
        text = _("Book Receipt Generator"),
        sorting_hint = "tools",
        sub_item_table = {
            {
                text = _("Show Current Book Receipt"),
                callback = function()
                    self:showReceiptModal()
                end,
            },
            {
                text = _("Save Receipt PNG & Log"),
                callback = function()
                    local data = self:collectReceiptData()
                    if not data then
                        UIManager:show(InfoMessage:new{ text = _("Open a book first.") })
                        return
                    end
                    local _ok, msg = self:saveReceiptFiles(data, self._active_card)
                    if data.cover_bb and data.cover_bb.free then
                        pcall(function() data.cover_bb:free() end)
                    end
                    UIManager:show(InfoMessage:new{ text = msg, timeout = 3 })
                end,
            },
            {
                text = _("Beam Book Receipt QR to Phone"),
                callback = function()
                    local data = self:collectReceiptData()
                    if not data then
                        UIManager:show(InfoMessage:new{ text = _("Open a book first.") })
                        return
                    end
                    if data.cover_bb and data.cover_bb.free then
                        pcall(function() data.cover_bb:free() end)
                    end
                    self:showReceiptQR(data)
                end,
            },
        },
    }
end

function BookReceipt:onEndOfBook()
    if self._end_prompted_session then
        return
    end
    self._end_prompted_session = true
    local box
    box = ConfirmBox:new{
        text = _("Book completed! View your Book Completion Receipt?"),
        ok_text = _("View Receipt"),
        cancel_text = _("Later"),
        ok_callback = function()
            UIManager:close(box)
            self:showReceiptModal()
        end,
    }
    UIManager:nextTick(function()
        UIManager:show(box)
    end)
end

function BookReceipt:onCloseDocument()
    self:closeReceiptModal()
end

BookReceipt._internal = {
    utf8_truncate = utf8_truncate,
    format_duration_hm = format_duration_hm,
    extract_isbn = extract_isbn,
    query_sqlite_stats = query_sqlite_stats,
    MAX_QR_BYTES = MAX_QR_BYTES,
}

return BookReceipt
