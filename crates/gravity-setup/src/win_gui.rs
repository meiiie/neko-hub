use std::ffi::OsStr;
use std::os::windows::ffi::OsStrExt;
use std::sync::{Arc, Mutex};
use std::time::Instant;

use windows_sys::Win32::Foundation::{COLORREF, HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows_sys::Win32::Graphics::Dwm::DwmSetWindowAttribute;
use windows_sys::Win32::Graphics::Gdi::{
    BeginPaint, BitBlt, CLEARTYPE_QUALITY, CreateCompatibleBitmap, CreateCompatibleDC, CreateFontW,
    CreateSolidBrush, DEFAULT_CHARSET, DEFAULT_PITCH, DT_CENTER, DT_NOPREFIX, DT_SINGLELINE,
    DT_VCENTER, DT_WORDBREAK, DeleteDC, DeleteObject, DrawTextW, EndPaint, FF_SWISS, FillRect,
    InvalidateRect, OUT_TT_PRECIS, PAINTSTRUCT, SRCCOPY, SelectObject, SetBkMode, SetTextColor,
    TRANSPARENT,
};
use windows_sys::Win32::Graphics::GdiPlus::{
    FillModeAlternate, GdipAddPathArc, GdipClosePathFigure, GdipCreateBitmapFromStream,
    GdipCreateFromHDC, GdipCreatePath, GdipCreatePen1, GdipCreateSolidFill, GdipDeleteBrush,
    GdipDeleteGraphics, GdipDeletePath, GdipDeletePen, GdipDisposeImage, GdipDrawImageRectI,
    GdipDrawLine, GdipDrawPath, GdipFillPath, GdipSetInterpolationMode, GdipSetSmoothingMode,
    GdiplusShutdown, GdiplusStartup, GdiplusStartupInput, GpBitmap, GpBrush, GpGraphics, GpPath,
    GpPen, GpSolidFill, InterpolationModeHighQualityBicubic, SmoothingModeHighQuality, UnitPixel,
};
use windows_sys::Win32::System::Com::StructuredStorage::CreateStreamOnHGlobal;
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::System::Memory::{GMEM_MOVEABLE, GlobalAlloc, GlobalLock, GlobalUnlock};
use windows_sys::Win32::UI::HiDpi::{
    DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, GetDpiForWindow, SetProcessDpiAwarenessContext,
};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::ReleaseCapture;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CS_DROPSHADOW, CS_HREDRAW, CS_VREDRAW, CreateWindowExW, DefWindowProcW, DestroyWindow,
    DispatchMessageW, GWLP_USERDATA, GetClientRect, GetMessageW, GetSystemMetrics,
    GetWindowLongPtrW, IDC_ARROW, KillTimer, LoadCursorW, LoadIconW, MSG, MoveWindow,
    PostQuitMessage, RegisterClassW, SM_CXSCREEN, SM_CYSCREEN, SW_MINIMIZE, SW_SHOW, SendMessageW,
    SetTimer, SetWindowLongPtrW, ShowWindow, TranslateMessage, WM_DESTROY, WM_ERASEBKGND,
    WM_LBUTTONDOWN, WM_MOUSEMOVE, WM_NCCALCSIZE, WM_NCLBUTTONDOWN, WM_PAINT, WM_TIMER, WNDCLASSW,
    WS_EX_APPWINDOW, WS_POPUP, WS_VISIBLE,
};

use crate::installer::{SetupArgs, UiProgress, run_install_pipeline};

const NEKO_PEEK_PNG: &[u8] = include_bytes!("../assets/neko-peek-192.png");

const LOGICAL_WIDTH: i32 = 468;
const LOGICAL_HEIGHT: i32 = 290;
const TIMER_ID: usize = 1;
const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
const DWMWCP_ROUND: u32 = 2;
const HTCAPTION: usize = 2;

const fn rgb(r: u8, g: u8, b: u8) -> COLORREF {
    (r as u32) | ((g as u32) << 8) | ((b as u32) << 16)
}

const fn argb(a: u8, r: u8, g: u8, b: u8) -> u32 {
    ((a as u32) << 24) | ((r as u32) << 16) | ((g as u32) << 8) | (b as u32)
}

fn to_wide(s: &str) -> Vec<u16> {
    OsStr::new(s).encode_wide().chain(Some(0)).collect()
}

struct WindowCtx {
    progress: Arc<Mutex<UiProgress>>,
    started: Instant,
    displayed_pct: f32,
    hover_btn: u8,
    auto_close_at: Option<Instant>,
    logo_bmp: *mut GpBitmap,
}

fn scale(v: i32, dpi: u32) -> i32 {
    (v * dpi as i32 + 48) / 96
}

fn hit_test_control(x: i32, y: i32, w: i32, dpi: u32) -> u8 {
    let top = scale(10, dpi);
    let btn_w = scale(32, dpi);
    let btn_h = scale(26, dpi);
    let right_pad = scale(12, dpi);
    let close_x0 = w - right_pad - btn_w;
    let min_x0 = close_x0 - btn_w - scale(4, dpi);
    if y >= top && y <= top + btn_h {
        if x >= close_x0 && x <= close_x0 + btn_w {
            return 2;
        }
        if x >= min_x0 && x <= min_x0 + btn_w {
            return 1;
        }
    }
    0
}

unsafe fn decode_embedded_png(bytes: &[u8]) -> *mut GpBitmap {
    unsafe {
        let hmem = GlobalAlloc(GMEM_MOVEABLE, bytes.len());
        if hmem.is_null() {
            return std::ptr::null_mut();
        }
        let locked = GlobalLock(hmem);
        if locked.is_null() {
            return std::ptr::null_mut();
        }
        std::ptr::copy_nonoverlapping(bytes.as_ptr(), locked.cast::<u8>(), bytes.len());
        GlobalUnlock(hmem);

        let mut stream: *mut std::ffi::c_void = std::ptr::null_mut();
        if CreateStreamOnHGlobal(hmem, 1, &raw mut stream) != 0 || stream.is_null() {
            return std::ptr::null_mut();
        }

        let mut bmp: *mut GpBitmap = std::ptr::null_mut();
        let status = GdipCreateBitmapFromStream(stream, &raw mut bmp);
        if status != 0 {
            return std::ptr::null_mut();
        }
        bmp
    }
}

pub fn run_setup_window(args: SetupArgs) {
    unsafe {
        let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);

        let mut gdip_token: usize = 0;
        let startup = GdiplusStartupInput {
            GdiplusVersion: 1,
            DebugEventCallback: 0,
            SuppressBackgroundThread: 0,
            SuppressExternalCodecs: 0,
        };
        let gdip_ok = GdiplusStartup(
            &raw mut gdip_token,
            &raw const startup,
            std::ptr::null_mut(),
        ) == 0;
        let logo_bmp = if gdip_ok {
            decode_embedded_png(NEKO_PEEK_PNG)
        } else {
            std::ptr::null_mut()
        };

        let hinstance = GetModuleHandleW(std::ptr::null());
        let class_name = to_wide("NekoHubSilentInstallerClass");
        let window_title = to_wide("NekoHub Setup");

        let hicon = LoadIconW(hinstance, std::ptr::without_provenance::<u16>(1));

        let wc = WNDCLASSW {
            style: CS_HREDRAW | CS_VREDRAW | CS_DROPSHADOW,
            lpfnWndProc: Some(wnd_proc),
            cbClsExtra: 0,
            cbWndExtra: 0,
            hInstance: hinstance,
            hIcon: hicon,
            hCursor: LoadCursorW(std::ptr::null_mut(), IDC_ARROW),
            hbrBackground: std::ptr::null_mut(),
            lpszMenuName: std::ptr::null(),
            lpszClassName: class_name.as_ptr(),
        };
        RegisterClassW(&wc);

        let screen_w = GetSystemMetrics(SM_CXSCREEN);
        let screen_h = GetSystemMetrics(SM_CYSCREEN);
        let x = (screen_w - LOGICAL_WIDTH) / 2;
        let y = (screen_h - LOGICAL_HEIGHT) / 2;

        let progress = Arc::new(Mutex::new(UiProgress::default()));
        let worker_progress = Arc::clone(&progress);
        std::thread::spawn(move || {
            run_install_pipeline(args, worker_progress);
        });

        let ctx = Box::new(WindowCtx {
            progress,
            started: Instant::now(),
            displayed_pct: 0.0,
            hover_btn: 0,
            auto_close_at: None,
            logo_bmp,
        });
        let ctx_ptr = Box::into_raw(ctx);

        let hwnd = CreateWindowExW(
            WS_EX_APPWINDOW,
            class_name.as_ptr(),
            window_title.as_ptr(),
            WS_POPUP | WS_VISIBLE,
            x,
            y,
            LOGICAL_WIDTH,
            LOGICAL_HEIGHT,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            hinstance,
            std::ptr::null(),
        );
        if hwnd.is_null() {
            let boxed = Box::from_raw(ctx_ptr);
            if !boxed.logo_bmp.is_null() {
                GdipDisposeImage(boxed.logo_bmp.cast());
            }
            if gdip_ok {
                GdiplusShutdown(gdip_token);
            }
            return;
        }

        SetWindowLongPtrW(hwnd, GWLP_USERDATA, ctx_ptr as isize);

        // Native Windows 11 rounded corners + shadow
        let corner_pref = DWMWCP_ROUND;
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            (&raw const corner_pref).cast(),
            std::mem::size_of::<u32>() as u32,
        );

        let dpi = GetDpiForWindow(hwnd).max(96);
        if dpi != 96 {
            let sw = scale(LOGICAL_WIDTH, dpi);
            let sh = scale(LOGICAL_HEIGHT, dpi);
            let sx = (screen_w - sw) / 2;
            let sy = (screen_h - sh) / 2;
            MoveWindow(hwnd, sx, sy, sw, sh, 1);
        }

        ShowWindow(hwnd, SW_SHOW);
        SetTimer(hwnd, TIMER_ID, 16, None);

        let mut msg: MSG = std::mem::zeroed();
        while GetMessageW(&raw mut msg, std::ptr::null_mut(), 0, 0) > 0 {
            TranslateMessage(&raw const msg);
            DispatchMessageW(&raw const msg);
        }

        let boxed = Box::from_raw(ctx_ptr);
        if !boxed.logo_bmp.is_null() {
            GdipDisposeImage(boxed.logo_bmp.cast());
        }
        if gdip_ok {
            GdiplusShutdown(gdip_token);
        }
    }
}

unsafe extern "system" fn wnd_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    unsafe {
        let ptr = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *mut WindowCtx;

        match msg {
            WM_NCCALCSIZE => 0,
            WM_ERASEBKGND => 1,
            WM_TIMER => {
                if !ptr.is_null() {
                    let ctx = &mut *ptr;
                    let (target, finished) = ctx
                        .progress
                        .lock()
                        .map(|g| (g.target_percent, g.finished))
                        .unwrap_or((None, false));

                    // Smooth cubic ease-out monotonic interpolation toward target_percent
                    if let Some(t) = target {
                        let tf = f32::from(t);
                        if tf > ctx.displayed_pct {
                            let delta = (tf - ctx.displayed_pct) * 0.14;
                            ctx.displayed_pct = (ctx.displayed_pct + delta.max(0.35)).min(tf);
                        }
                    }

                    if finished {
                        let deadline = *ctx.auto_close_at.get_or_insert_with(Instant::now);
                        if deadline.elapsed().as_millis() >= 650 {
                            DestroyWindow(hwnd);
                            return 0;
                        }
                    }
                }
                InvalidateRect(hwnd, std::ptr::null(), 0);
                0
            }
            WM_MOUSEMOVE => {
                if !ptr.is_null() {
                    let ctx = &mut *ptr;
                    let x = (lparam & 0xffff) as i16 as i32;
                    let y = ((lparam >> 16) & 0xffff) as i16 as i32;
                    let mut rc: RECT = std::mem::zeroed();
                    GetClientRect(hwnd, &raw mut rc);
                    let dpi = GetDpiForWindow(hwnd).max(96);
                    let hit = hit_test_control(x, y, rc.right - rc.left, dpi);
                    if hit != ctx.hover_btn {
                        ctx.hover_btn = hit;
                        InvalidateRect(hwnd, std::ptr::null(), 0);
                    }
                }
                0
            }
            WM_LBUTTONDOWN => {
                let x = (lparam & 0xffff) as i16 as i32;
                let y = ((lparam >> 16) & 0xffff) as i16 as i32;
                let mut rc: RECT = std::mem::zeroed();
                GetClientRect(hwnd, &raw mut rc);
                let dpi = GetDpiForWindow(hwnd).max(96);
                match hit_test_control(x, y, rc.right - rc.left, dpi) {
                    1 => {
                        ShowWindow(hwnd, SW_MINIMIZE);
                        0
                    }
                    2 => {
                        DestroyWindow(hwnd);
                        0
                    }
                    _ => {
                        ReleaseCapture();
                        SendMessageW(hwnd, WM_NCLBUTTONDOWN, HTCAPTION, 0);
                        0
                    }
                }
            }
            WM_PAINT => {
                if !ptr.is_null() {
                    paint_window(hwnd, &*ptr);
                }
                0
            }
            WM_DESTROY => {
                KillTimer(hwnd, TIMER_ID);
                PostQuitMessage(0);
                0
            }
            _ => DefWindowProcW(hwnd, msg, wparam, lparam),
        }
    }
}

unsafe fn build_rounded_rect_path(x: f32, y: f32, w: f32, h: f32, r: f32) -> *mut GpPath {
    unsafe {
        let mut path: *mut GpPath = std::ptr::null_mut();
        if GdipCreatePath(FillModeAlternate, &raw mut path) != 0 || path.is_null() {
            return std::ptr::null_mut();
        }
        let d = (r * 2.0).min(w).min(h);
        if d <= 0.5 {
            GdipDeletePath(path);
            return std::ptr::null_mut();
        }
        GdipAddPathArc(path, x, y, d, d, 180.0, 90.0);
        GdipAddPathArc(path, x + w - d, y, d, d, 270.0, 90.0);
        GdipAddPathArc(path, x + w - d, y + h - d, d, d, 0.0, 90.0);
        GdipAddPathArc(path, x, y + h - d, d, d, 90.0, 90.0);
        GdipClosePathFigure(path);
        path
    }
}

unsafe fn fill_rounded_rect(
    g: *mut GpGraphics,
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    r: f32,
    color: u32,
) {
    unsafe {
        let path = build_rounded_rect_path(x, y, w, h, r);
        if path.is_null() {
            return;
        }
        let mut brush: *mut GpSolidFill = std::ptr::null_mut();
        if GdipCreateSolidFill(color, &raw mut brush) == 0 && !brush.is_null() {
            GdipFillPath(g, brush.cast::<GpBrush>(), path);
            GdipDeleteBrush(brush.cast::<GpBrush>());
        }
        GdipDeletePath(path);
    }
}

unsafe fn paint_window(hwnd: HWND, ctx: &WindowCtx) {
    unsafe {
        let mut ps: PAINTSTRUCT = std::mem::zeroed();
        let hdc = BeginPaint(hwnd, &raw mut ps);
        let mut rc: RECT = std::mem::zeroed();
        GetClientRect(hwnd, &raw mut rc);
        let w = rc.right - rc.left;
        let h = rc.bottom - rc.top;
        let dpi = GetDpiForWindow(hwnd).max(96);

        let mem_dc = CreateCompatibleDC(hdc);
        let mem_bmp = CreateCompatibleBitmap(hdc, w, h);
        let old_bmp = SelectObject(mem_dc, mem_bmp);

        // 1. Pure crisp white surface
        let bg_brush = CreateSolidBrush(rgb(255, 255, 255));
        FillRect(mem_dc, &raw const rc, bg_brush);
        DeleteObject(bg_brush);

        // 2. Soft continuous warm-to-cool ambient bottom glow (Chrome installer signature)
        let glow_h = scale(38, dpi).max(1);
        for row in 0..glow_h {
            let t = (row as f32) / (glow_h as f32);
            let strength = t * t * t * 0.38;
            let y = h - glow_h + row;
            let cols = 48;
            for col in 0..cols {
                let fx = (col as f32 + 0.5) / (cols as f32);
                // Smooth horizontal interpolation: warm peach -> soft sky -> soft mint
                let (tr, tg, tb) = if fx < 0.5 {
                    let u = fx * 2.0;
                    (
                        252.0 * (1.0 - u) + 206.0 * u,
                        214.0 * (1.0 - u) + 224.0 * u,
                        178.0 * (1.0 - u) + 255.0 * u,
                    )
                } else {
                    let u = (fx - 0.5) * 2.0;
                    (
                        206.0 * (1.0 - u) + 194.0 * u,
                        224.0 * (1.0 - u) + 238.0 * u,
                        255.0 * (1.0 - u) + 216.0 * u,
                    )
                };
                let r = (255.0 * (1.0 - strength) + tr * strength) as u8;
                let g = (255.0 * (1.0 - strength) + tg * strength) as u8;
                let b = (255.0 * (1.0 - strength) + tb * strength) as u8;
                let x0 = (w * col) / cols;
                let x1 = (w * (col + 1)) / cols;
                let band = RECT {
                    left: x0,
                    top: y,
                    right: x1,
                    bottom: y + 1,
                };
                let br = CreateSolidBrush(rgb(r, g, b));
                FillRect(mem_dc, &raw const band, br);
                DeleteObject(br);
            }
        }

        // GDI+ anti-aliased layer: subtle border, window controls, progress bar, 3D Neko Peek logo
        let mut gdip_g: *mut GpGraphics = std::ptr::null_mut();
        if GdipCreateFromHDC(mem_dc, &raw mut gdip_g) == 0 && !gdip_g.is_null() {
            GdipSetSmoothingMode(gdip_g, SmoothingModeHighQuality);
            GdipSetInterpolationMode(gdip_g, InterpolationModeHighQualityBicubic);

            // Hairline rounded outer border
            let border_path = build_rounded_rect_path(
                0.5,
                0.5,
                w as f32 - 1.0,
                h as f32 - 1.0,
                scale(10, dpi) as f32,
            );
            if !border_path.is_null() {
                let mut pen: *mut GpPen = std::ptr::null_mut();
                if GdipCreatePen1(argb(255, 224, 227, 234), 1.0, UnitPixel, &raw mut pen) == 0
                    && !pen.is_null()
                {
                    GdipDrawPath(gdip_g, pen, border_path);
                    GdipDeletePen(pen);
                }
                GdipDeletePath(border_path);
            }

            // Top-right minimize & close controls
            draw_window_controls_gdip(gdip_g, w, dpi, ctx.hover_btn);

            let snap = ctx.progress.lock().map(|g| g.clone()).unwrap_or_default();

            // Slim anti-aliased rounded progress bar
            let bar_w = scale(316, dpi) as f32;
            let bar_h = scale(4, dpi).max(4) as f32;
            let bar_x = (w as f32 - bar_w) / 2.0;
            let bar_y = scale(124, dpi) as f32;
            let bar_r = bar_h / 2.0;

            fill_rounded_rect(
                gdip_g,
                bar_x,
                bar_y,
                bar_w,
                bar_h,
                bar_r,
                argb(255, 232, 234, 237),
            );

            let fill_color = if snap.failed {
                argb(255, 217, 48, 37)
            } else {
                argb(255, 26, 115, 232)
            };

            if snap.target_percent.is_some() {
                let pct = ctx.displayed_pct.clamp(0.0, 100.0);
                let fill_w = (bar_w * pct) / 100.0;
                if fill_w > 1.0 {
                    fill_rounded_rect(
                        gdip_g,
                        bar_x,
                        bar_y,
                        fill_w.max(bar_h),
                        bar_h,
                        bar_r,
                        fill_color,
                    );
                }
            } else {
                // Smooth eased indeterminate glide
                let elapsed = ctx.started.elapsed().as_secs_f32();
                let raw_t = (elapsed * 0.68) % 1.0;
                // Smooth ease-in-out curve
                let cycle = raw_t * raw_t * (3.0 - 2.0 * raw_t);
                let seg_w = bar_w * 0.28;
                let travel = bar_w + seg_w;
                let pos = bar_x - seg_w + travel * cycle;
                let x0 = pos.max(bar_x);
                let x1 = (pos + seg_w).min(bar_x + bar_w);
                if x1 - x0 > 1.0 {
                    fill_rounded_rect(
                        gdip_g,
                        x0,
                        bar_y,
                        (x1 - x0).max(bar_h),
                        bar_h,
                        bar_r,
                        fill_color,
                    );
                }
            }

            // Official 3D Neko Peek mascot (BRAND_SYSTEM.md §3 & §5) rendered with bicubic anti-aliasing
            if !ctx.logo_bmp.is_null() {
                let logo_size = scale(68, dpi);
                let lx = (w - logo_size) / 2;
                let ly = scale(156, dpi);
                GdipDrawImageRectI(gdip_g, ctx.logo_bmp.cast(), lx, ly, logo_size, logo_size);
            }

            GdipDeleteGraphics(gdip_g);
        }

        // Crisp ClearType title & optional error/subtitle
        let snap = ctx.progress.lock().map(|g| g.clone()).unwrap_or_default();
        SetBkMode(mem_dc, TRANSPARENT as i32);
        let title_font = create_ui_font(scale(20, dpi), 500);
        let prev_font = SelectObject(mem_dc, title_font);
        SetTextColor(
            mem_dc,
            if snap.failed {
                rgb(217, 48, 37)
            } else {
                rgb(32, 33, 36)
            },
        );
        let mut title_rc = RECT {
            left: scale(24, dpi),
            top: scale(64, dpi),
            right: w - scale(24, dpi),
            bottom: scale(104, dpi),
        };
        let title_w = to_wide(&snap.title);
        DrawTextW(
            mem_dc,
            title_w.as_ptr(),
            -1,
            &raw mut title_rc,
            DT_CENTER | DT_SINGLELINE | DT_VCENTER,
        );
        SelectObject(mem_dc, prev_font);
        DeleteObject(title_font);

        if !snap.subtitle.is_empty() {
            let sub_font = create_ui_font(scale(12, dpi), 400);
            let pf2 = SelectObject(mem_dc, sub_font);
            SetTextColor(
                mem_dc,
                if snap.failed {
                    rgb(185, 28, 28)
                } else {
                    rgb(95, 99, 104)
                },
            );
            let mut sub_rc = RECT {
                left: scale(26, dpi),
                top: scale(230, dpi),
                right: w - scale(26, dpi),
                bottom: h - scale(14, dpi),
            };
            let sub_w = to_wide(&snap.subtitle);
            DrawTextW(
                mem_dc,
                sub_w.as_ptr(),
                -1,
                &raw mut sub_rc,
                DT_CENTER | DT_WORDBREAK | DT_NOPREFIX,
            );
            SelectObject(mem_dc, pf2);
            DeleteObject(sub_font);
        }

        BitBlt(hdc, 0, 0, w, h, mem_dc, 0, 0, SRCCOPY);
        SelectObject(mem_dc, old_bmp);
        DeleteObject(mem_bmp);
        DeleteDC(mem_dc);
        EndPaint(hwnd, &raw const ps);
    }
}

unsafe fn draw_window_controls_gdip(g: *mut GpGraphics, w: i32, dpi: u32, hover: u8) {
    unsafe {
        let top = scale(10, dpi) as f32;
        let btn_w = scale(32, dpi) as f32;
        let btn_h = scale(26, dpi) as f32;
        let right_pad = scale(12, dpi) as f32;
        let close_x0 = w as f32 - right_pad - btn_w;
        let min_x0 = close_x0 - btn_w - scale(4, dpi) as f32;
        let r = scale(6, dpi) as f32;

        if hover == 1 {
            fill_rounded_rect(g, min_x0, top, btn_w, btn_h, r, argb(255, 241, 243, 244));
        }
        if hover == 2 {
            fill_rounded_rect(g, close_x0, top, btn_w, btn_h, r, argb(255, 254, 226, 226));
        }

        let stroke = (dpi as f32 / 96.0 * 1.65).max(1.4);
        let mut min_pen: *mut GpPen = std::ptr::null_mut();
        if GdipCreatePen1(argb(255, 26, 115, 232), stroke, UnitPixel, &raw mut min_pen) == 0
            && !min_pen.is_null()
        {
            let my = top + btn_h / 2.0;
            let pad = scale(10, dpi) as f32;
            GdipDrawLine(g, min_pen, min_x0 + pad, my, min_x0 + btn_w - pad, my);
            GdipDeletePen(min_pen);
        }

        let close_col = if hover == 2 {
            argb(255, 217, 48, 37)
        } else {
            argb(255, 26, 115, 232)
        };
        let mut close_pen: *mut GpPen = std::ptr::null_mut();
        if GdipCreatePen1(close_col, stroke, UnitPixel, &raw mut close_pen) == 0
            && !close_pen.is_null()
        {
            let cx = close_x0 + btn_w / 2.0;
            let cy = top + btn_h / 2.0;
            let d = scale(4, dpi) as f32 + 0.5;
            GdipDrawLine(g, close_pen, cx - d, cy - d, cx + d, cy + d);
            GdipDrawLine(g, close_pen, cx + d, cy - d, cx - d, cy + d);
            GdipDeletePen(close_pen);
        }
    }
}

unsafe fn create_ui_font(height: i32, weight: i32) -> windows_sys::Win32::Graphics::Gdi::HFONT {
    unsafe {
        let face = to_wide("Segoe UI");
        CreateFontW(
            -height,
            0,
            0,
            0,
            weight,
            0,
            0,
            0,
            u32::from(DEFAULT_CHARSET),
            u32::from(OUT_TT_PRECIS),
            0,
            u32::from(CLEARTYPE_QUALITY),
            (DEFAULT_PITCH | FF_SWISS) as u32,
            face.as_ptr(),
        )
    }
}
