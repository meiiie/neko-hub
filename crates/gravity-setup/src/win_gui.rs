use std::ffi::OsStr;
use std::os::windows::ffi::OsStrExt;
use std::sync::{Arc, Mutex};
use std::time::Instant;

use windows_sys::Win32::Foundation::{COLORREF, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows_sys::Win32::Graphics::Dwm::DwmSetWindowAttribute;
use windows_sys::Win32::Graphics::Gdi::{
    BeginPaint, BitBlt, CLEARTYPE_QUALITY, CreateCompatibleBitmap, CreateCompatibleDC, CreateFontW,
    CreatePen, CreateSolidBrush, DEFAULT_CHARSET, DEFAULT_PITCH, DT_CENTER, DT_SINGLELINE,
    DT_VCENTER, DeleteDC, DeleteObject, DrawTextW, Ellipse, EndPaint, FF_SWISS, FillRect,
    InvalidateRect, LineTo, MoveToEx, OUT_TT_PRECIS, PAINTSTRUCT, PS_SOLID, Polygon, RoundRect,
    SRCCOPY, SelectObject, SetBkMode, SetTextColor, TRANSPARENT,
};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::UI::HiDpi::{
    DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, GetDpiForWindow, SetProcessDpiAwarenessContext,
};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::ReleaseCapture;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CS_DROPSHADOW, CS_HREDRAW, CS_VREDRAW, CreateWindowExW, DefWindowProcW, DestroyWindow,
    DispatchMessageW, GWLP_USERDATA, GetClientRect, GetMessageW, GetSystemMetrics,
    GetWindowLongPtrW, IDC_ARROW, KillTimer, LoadCursorW, MSG, PostQuitMessage, RegisterClassW,
    SM_CXSCREEN, SM_CYSCREEN, SW_MINIMIZE, SW_SHOW, SendMessageW, SetTimer, SetWindowLongPtrW,
    ShowWindow, TranslateMessage, WM_DESTROY, WM_ERASEBKGND, WM_LBUTTONDOWN, WM_MOUSEMOVE,
    WM_NCCALCSIZE, WM_NCLBUTTONDOWN, WM_PAINT, WM_TIMER, WNDCLASSW, WS_EX_APPWINDOW, WS_POPUP,
    WS_VISIBLE,
};

use crate::installer::{SetupArgs, UiProgress, run_install_pipeline};

const LOGICAL_WIDTH: i32 = 468;
const LOGICAL_HEIGHT: i32 = 276;
const TIMER_ID: usize = 1;
const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
const DWMWCP_ROUND: u32 = 2;
const HTCAPTION: usize = 2;

const fn rgb(r: u8, g: u8, b: u8) -> COLORREF {
    (r as u32) | ((g as u32) << 8) | ((b as u32) << 16)
}

fn to_wide(s: &str) -> Vec<u16> {
    OsStr::new(s).encode_wide().chain(Some(0)).collect()
}

struct WindowCtx {
    progress: Arc<Mutex<UiProgress>>,
    started: Instant,
    hover_btn: u8, // 0 = none, 1 = minimize, 2 = close
    args: SetupArgs,
    auto_close_at: Option<Instant>,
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

pub fn run_setup_window(args: SetupArgs) {
    unsafe {
        let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        let hinstance = GetModuleHandleW(std::ptr::null());
        let class_name = to_wide("NekoHubSilentInstallerClass");
        let window_title = to_wide("NekoHub Setup");

        let wc = WNDCLASSW {
            style: CS_HREDRAW | CS_VREDRAW | CS_DROPSHADOW,
            lpfnWndProc: Some(wnd_proc),
            cbClsExtra: 0,
            cbWndExtra: 0,
            hInstance: hinstance,
            hIcon: std::ptr::null_mut(),
            hCursor: LoadCursorW(std::ptr::null_mut(), IDC_ARROW),
            hbrBackground: std::ptr::null_mut(),
            lpszMenuName: std::ptr::null(),
            lpszClassName: class_name.as_ptr(),
        };
        RegisterClassW(&wc);

        let screen_w = GetSystemMetrics(SM_CXSCREEN);
        let screen_h = GetSystemMetrics(SM_CYSCREEN);
        // Estimate initial DPI via primary window; refined on first paint.
        let win_w = LOGICAL_WIDTH;
        let win_h = LOGICAL_HEIGHT;
        let x = (screen_w - win_w) / 2;
        let y = (screen_h - win_h) / 2;

        let progress = Arc::new(Mutex::new(UiProgress::default()));
        let worker_progress = Arc::clone(&progress);
        let worker_args = args.clone();
        std::thread::spawn(move || {
            run_install_pipeline(worker_args, worker_progress);
        });

        let ctx = Box::new(WindowCtx {
            progress,
            started: Instant::now(),
            hover_btn: 0,
            args,
            auto_close_at: None,
        });
        let ctx_ptr = Box::into_raw(ctx);

        let hwnd = CreateWindowExW(
            WS_EX_APPWINDOW,
            class_name.as_ptr(),
            window_title.as_ptr(),
            WS_POPUP | WS_VISIBLE,
            x,
            y,
            win_w,
            win_h,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            hinstance,
            std::ptr::null(),
        );
        if hwnd.is_null() {
            let _ = Box::from_raw(ctx_ptr);
            return;
        }

        SetWindowLongPtrW(hwnd, GWLP_USERDATA, ctx_ptr as isize);

        // Request native Windows 11 rounded corners + shadow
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
            windows_sys::Win32::UI::WindowsAndMessaging::MoveWindow(hwnd, sx, sy, sw, sh, 1);
        }

        ShowWindow(hwnd, SW_SHOW);
        SetTimer(hwnd, TIMER_ID, 16, None);

        let mut msg: MSG = std::mem::zeroed();
        while GetMessageW(&raw mut msg, std::ptr::null_mut(), 0, 0) > 0 {
            TranslateMessage(&raw const msg);
            DispatchMessageW(&raw const msg);
        }

        let _ = Box::from_raw(ctx_ptr);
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
                    let finished = ctx.progress.lock().map(|g| g.finished).unwrap_or(false);
                    if finished && !ctx.args.preview_only {
                        let deadline = *ctx.auto_close_at.get_or_insert_with(Instant::now);
                        if deadline.elapsed().as_millis() >= 900 {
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

unsafe fn paint_window(hwnd: HWND, ctx: &WindowCtx) {
    unsafe {
        let mut ps: PAINTSTRUCT = std::mem::zeroed();
        let hdc = BeginPaint(hwnd, &raw mut ps);
        let mut rc: RECT = std::mem::zeroed();
        GetClientRect(hwnd, &raw mut rc);
        let w = rc.right - rc.left;
        let h = rc.bottom - rc.top;
        let dpi = GetDpiForWindow(hwnd).max(96);

        // Offscreen double buffer for crisp, flicker-free 60fps painting
        let mem_dc = CreateCompatibleDC(hdc);
        let mem_bmp = CreateCompatibleBitmap(hdc, w, h);
        let old_bmp = SelectObject(mem_dc, mem_bmp);

        // 1. Pure white background
        let bg_brush = CreateSolidBrush(rgb(255, 255, 255));
        FillRect(mem_dc, &raw const rc, bg_brush);
        DeleteObject(bg_brush);

        // 2. Soft ambient warm-to-cool bottom glow (inspired by modern Chrome installer)
        let glow_h = scale(34, dpi).max(1);
        for row in 0..glow_h {
            let t = (row as f32) / (glow_h as f32);
            let strength = t * t * 0.42;
            let y = h - glow_h + row;
            let segs = 12;
            for seg in 0..segs {
                let fx = (seg as f32 + 0.5) / (segs as f32);
                let (tr, tg, tb) = if fx < 0.35 {
                    (255.0f32, 214.0, 178.0) // soft warm peach left
                } else if fx < 0.72 {
                    (206.0, 224.0, 255.0) // soft sky center
                } else {
                    (194.0, 240.0, 214.0) // soft mint right
                };
                let r = (255.0 * (1.0 - strength) + tr * strength) as u8;
                let g = (255.0 * (1.0 - strength) + tg * strength) as u8;
                let b = (255.0 * (1.0 - strength) + tb * strength) as u8;
                let x0 = (w * seg) / segs;
                let x1 = (w * (seg + 1)) / segs;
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

        // 3. Subtle hairline border
        let border_pen = CreatePen(PS_SOLID, 1, rgb(226, 229, 236));
        let null_brush = windows_sys::Win32::Graphics::Gdi::GetStockObject(
            windows_sys::Win32::Graphics::Gdi::NULL_BRUSH,
        );
        let prev_pen = SelectObject(mem_dc, border_pen);
        let prev_br = SelectObject(mem_dc, null_brush);
        let radius = scale(12, dpi);
        RoundRect(mem_dc, 0, 0, w, h, radius, radius);
        SelectObject(mem_dc, prev_pen);
        SelectObject(mem_dc, prev_br);
        DeleteObject(border_pen);

        // 4. Top-right window controls (Minimize & Close)
        draw_window_controls(mem_dc, w, dpi, ctx.hover_btn);

        // Snapshot current progress state
        let snap = ctx.progress.lock().map(|g| g.clone()).unwrap_or_default();

        // 5. Centered title
        SetBkMode(mem_dc, TRANSPARENT as i32);
        let title_font = create_ui_font(scale(21, dpi), 500);
        let prev_font = SelectObject(mem_dc, title_font);
        SetTextColor(
            mem_dc,
            if snap.failed {
                rgb(198, 40, 40)
            } else {
                rgb(31, 31, 35)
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

        // 6. Slim rounded progress bar
        let bar_w = scale(316, dpi);
        let bar_h = scale(5, dpi).max(4);
        let bar_x = (w - bar_w) / 2;
        let bar_y = scale(126, dpi);

        let track_br = CreateSolidBrush(rgb(230, 232, 236));
        let track_pen = CreatePen(PS_SOLID, 1, rgb(230, 232, 236));
        let p0 = SelectObject(mem_dc, track_pen);
        let b0 = SelectObject(mem_dc, track_br);
        RoundRect(
            mem_dc,
            bar_x,
            bar_y,
            bar_x + bar_w,
            bar_y + bar_h,
            bar_h,
            bar_h,
        );
        SelectObject(mem_dc, p0);
        SelectObject(mem_dc, b0);
        DeleteObject(track_pen);
        DeleteObject(track_br);

        let fill_color = if snap.failed {
            rgb(220, 38, 38)
        } else {
            rgb(26, 115, 232) // Chrome signature blue
        };
        let fill_br = CreateSolidBrush(fill_color);
        let fill_pen = CreatePen(PS_SOLID, 1, fill_color);
        let p1 = SelectObject(mem_dc, fill_pen);
        let b1 = SelectObject(mem_dc, fill_br);

        if let Some(pct) = snap.percent {
            let clamped = pct.min(100) as i32;
            let fill_w = (bar_w * clamped) / 100;
            if fill_w > 0 {
                RoundRect(
                    mem_dc,
                    bar_x,
                    bar_y,
                    bar_x + fill_w.max(bar_h),
                    bar_y + bar_h,
                    bar_h,
                    bar_h,
                );
            }
        } else {
            // Smooth indeterminate glide
            let elapsed = ctx.started.elapsed().as_secs_f32();
            let cycle = (elapsed * 0.72) % 1.0;
            let seg_w = (bar_w as f32 * 0.30) as i32;
            let travel = bar_w + seg_w;
            let pos = bar_x - seg_w + (travel as f32 * cycle) as i32;
            let x0 = pos.max(bar_x);
            let x1 = (pos + seg_w).min(bar_x + bar_w);
            if x1 > x0 {
                RoundRect(mem_dc, x0, bar_y, x1, bar_y + bar_h, bar_h, bar_h);
            }
        }
        SelectObject(mem_dc, p1);
        SelectObject(mem_dc, b1);
        DeleteObject(fill_pen);
        DeleteObject(fill_br);

        // 7. Centered NekoHub brand mark
        draw_neko_mark(mem_dc, w / 2, scale(186, dpi), scale(22, dpi));

        // 8. Subtle subtitle at bottom
        let sub_font = create_ui_font(scale(12, dpi), 400);
        let pf2 = SelectObject(mem_dc, sub_font);
        SetTextColor(mem_dc, rgb(107, 114, 128));
        let mut sub_rc = RECT {
            left: scale(24, dpi),
            top: scale(226, dpi),
            right: w - scale(24, dpi),
            bottom: scale(252, dpi),
        };
        let sub_w = to_wide(&snap.subtitle);
        DrawTextW(
            mem_dc,
            sub_w.as_ptr(),
            -1,
            &raw mut sub_rc,
            DT_CENTER | DT_SINGLELINE | DT_VCENTER,
        );
        SelectObject(mem_dc, pf2);
        DeleteObject(sub_font);

        BitBlt(hdc, 0, 0, w, h, mem_dc, 0, 0, SRCCOPY);
        SelectObject(mem_dc, old_bmp);
        DeleteObject(mem_bmp);
        DeleteDC(mem_dc);
        EndPaint(hwnd, &raw const ps);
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

unsafe fn draw_window_controls(
    hdc: windows_sys::Win32::Graphics::Gdi::HDC,
    w: i32,
    dpi: u32,
    hover: u8,
) {
    unsafe {
        let top = scale(10, dpi);
        let btn_w = scale(32, dpi);
        let btn_h = scale(26, dpi);
        let right_pad = scale(12, dpi);
        let close_x0 = w - right_pad - btn_w;
        let min_x0 = close_x0 - btn_w - scale(4, dpi);

        // Minimize button hover bg
        if hover == 1 {
            let br = CreateSolidBrush(rgb(241, 243, 244));
            let pen = CreatePen(PS_SOLID, 1, rgb(241, 243, 244));
            let op = SelectObject(hdc, pen);
            let ob = SelectObject(hdc, br);
            RoundRect(
                hdc,
                min_x0,
                top,
                min_x0 + btn_w,
                top + btn_h,
                scale(6, dpi),
                scale(6, dpi),
            );
            SelectObject(hdc, op);
            SelectObject(hdc, ob);
            DeleteObject(pen);
            DeleteObject(br);
        }
        // Close button hover bg
        if hover == 2 {
            let br = CreateSolidBrush(rgb(254, 226, 226));
            let pen = CreatePen(PS_SOLID, 1, rgb(254, 226, 226));
            let op = SelectObject(hdc, pen);
            let ob = SelectObject(hdc, br);
            RoundRect(
                hdc,
                close_x0,
                top,
                close_x0 + btn_w,
                top + btn_h,
                scale(6, dpi),
                scale(6, dpi),
            );
            SelectObject(hdc, op);
            SelectObject(hdc, ob);
            DeleteObject(pen);
            DeleteObject(br);
        }

        // Minimize glyph (—)
        let min_pen = CreatePen(PS_SOLID, scale(2, dpi).max(1), rgb(26, 115, 232));
        let op = SelectObject(hdc, min_pen);
        let my = top + btn_h / 2;
        MoveToEx(hdc, min_x0 + scale(10, dpi), my, std::ptr::null_mut());
        LineTo(hdc, min_x0 + btn_w - scale(10, dpi), my);
        SelectObject(hdc, op);
        DeleteObject(min_pen);

        // Close glyph (×)
        let close_color = if hover == 2 {
            rgb(220, 38, 38)
        } else {
            rgb(26, 115, 232)
        };
        let close_pen = CreatePen(PS_SOLID, scale(2, dpi).max(1), close_color);
        let op2 = SelectObject(hdc, close_pen);
        let cx = close_x0 + btn_w / 2;
        let cy = top + btn_h / 2;
        let d = scale(5, dpi);
        MoveToEx(hdc, cx - d, cy - d, std::ptr::null_mut());
        LineTo(hdc, cx + d, cy + d);
        MoveToEx(hdc, cx + d, cy - d, std::ptr::null_mut());
        LineTo(hdc, cx - d, cy + d);
        SelectObject(hdc, op2);
        DeleteObject(close_pen);
    }
}

/// Draws the minimalist NekoHub mascot silhouette (curled body + ears + eyes + Sky dot).
unsafe fn draw_neko_mark(hdc: windows_sys::Win32::Graphics::Gdi::HDC, cx: i32, cy: i32, r: i32) {
    unsafe {
        // Outer curled tail / body disc (#5E5B5B)
        let body_br = CreateSolidBrush(rgb(94, 91, 91));
        let body_pen = CreatePen(PS_SOLID, 1, rgb(94, 91, 91));
        let op = SelectObject(hdc, body_pen);
        let ob = SelectObject(hdc, body_br);
        Ellipse(hdc, cx - r, cy - r, cx + r, cy + r);
        SelectObject(hdc, op);
        SelectObject(hdc, ob);
        DeleteObject(body_pen);
        DeleteObject(body_br);

        // Warm ivory cat head (#F5F0E6) + twin ears
        let head_br = CreateSolidBrush(rgb(245, 240, 230));
        let head_pen = CreatePen(PS_SOLID, 1, rgb(245, 240, 230));
        let op2 = SelectObject(hdc, head_pen);
        let ob2 = SelectObject(hdc, head_br);
        let hr = (r * 72) / 100;
        let hy = cy - (r * 8) / 100;
        Ellipse(hdc, cx - hr, hy - hr, cx + hr, hy + (hr * 85) / 100);

        // Left ear
        let left_ear = [
            POINT {
                x: cx - (hr * 85) / 100,
                y: hy - (hr * 20) / 100,
            },
            POINT {
                x: cx - (hr * 72) / 100,
                y: hy - (hr * 115) / 100,
            },
            POINT {
                x: cx - (hr * 15) / 100,
                y: hy - (hr * 72) / 100,
            },
        ];
        Polygon(hdc, left_ear.as_ptr(), 3);

        // Right ear
        let right_ear = [
            POINT {
                x: cx + (hr * 85) / 100,
                y: hy - (hr * 20) / 100,
            },
            POINT {
                x: cx + (hr * 72) / 100,
                y: hy - (hr * 115) / 100,
            },
            POINT {
                x: cx + (hr * 15) / 100,
                y: hy - (hr * 72) / 100,
            },
        ];
        Polygon(hdc, right_ear.as_ptr(), 3);
        SelectObject(hdc, op2);
        SelectObject(hdc, ob2);
        DeleteObject(head_pen);
        DeleteObject(head_br);

        // Dark charcoal eyes (#2A2928)
        let eye_br = CreateSolidBrush(rgb(42, 41, 40));
        let eye_pen = CreatePen(PS_SOLID, 1, rgb(42, 41, 40));
        let op3 = SelectObject(hdc, eye_pen);
        let ob3 = SelectObject(hdc, eye_br);
        let ex_off = (hr * 34) / 100;
        let ew = (r * 11) / 100;
        let eh = (r * 16) / 100;
        Ellipse(hdc, cx - ex_off - ew, hy - eh, cx - ex_off + ew, hy + eh);
        Ellipse(hdc, cx + ex_off - ew, hy - eh, cx + ex_off + ew, hy + eh);
        SelectObject(hdc, op3);
        SelectObject(hdc, ob3);
        DeleteObject(eye_pen);
        DeleteObject(eye_br);

        // Sky accent dot (#60A5FA) top-right (NekoHub active/tilt signature)
        let dot_br = CreateSolidBrush(rgb(96, 165, 250));
        let dot_pen = CreatePen(PS_SOLID, 1, rgb(96, 165, 250));
        let op4 = SelectObject(hdc, dot_pen);
        let ob4 = SelectObject(hdc, dot_br);
        let dr = (r * 16) / 100;
        let dx = cx + (r * 86) / 100;
        let dy = cy - (r * 78) / 100;
        Ellipse(hdc, dx - dr, dy - dr, dx + dr, dy + dr);
        SelectObject(hdc, op4);
        SelectObject(hdc, ob4);
        DeleteObject(dot_pen);
        DeleteObject(dot_br);
    }
}
