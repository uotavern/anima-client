//! ClassicUO's window options (borderless, full screen, locked size, remembered
//! place). They live in the native menu: the game page has no native commands.
use crate::config::{ConfigStore, WindowShape};
use crate::setup::SetupState;
use std::sync::Arc;
use tauri::menu::{CheckMenuItem, MenuItem, Submenu};
use tauri::{AppHandle, LogicalPosition, Manager, WebviewWindow, WindowEvent, Wry};

const FULL_SCREEN: &str = "window-full-screen";
const BORDERLESS: &str = "window-borderless";
const LOCKED: &str = "window-locked";

fn store(app: &AppHandle) -> ConfigStore {
    app.state::<Arc<SetupState>>().config.clone()
}

/// The remembered shape, or the defaults when nothing readable is stored.
pub fn remembered(app: &AppHandle) -> WindowShape {
    let saved = store(app).load().ok().flatten().and_then(|cfg| cfg.window);
    saved.unwrap_or_default().sane()
}

struct Checks {
    borderless: CheckMenuItem<Wry>,
    locked: CheckMenuItem<Wry>,
}

pub fn menu(app: &AppHandle) -> tauri::Result<Submenu<Wry>> {
    let full = MenuItem::with_id(app, FULL_SCREEN, "Full screen", true, Some("F11"))?;
    let check = |id, label| CheckMenuItem::with_id(app, id, label, true, false, None::<&str>);
    let checks = Checks {
        borderless: check(BORDERLESS, "No window border")?,
        locked: check(LOCKED, "Lock window size")?,
    };
    let menu = Submenu::with_items(
        app,
        "Game window",
        true,
        &[&full, &checks.borderless, &checks.locked],
    )?;
    app.manage(checks);
    Ok(menu)
}

pub fn on_menu(app: &AppHandle, id: &str) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let checks = app.state::<Checks>();
    // The window reports its old state for a moment after each change, so mark
    // what was asked for. The shape is saved on closing or quitting.
    let result = match id {
        FULL_SCREEN => window
            .is_fullscreen()
            .and_then(|on| window.set_fullscreen(!on)),
        BORDERLESS => window.is_decorated().and_then(|border| {
            window.set_decorations(!border)?;
            checks.borderless.set_checked(border)
        }),
        LOCKED => window.is_resizable().and_then(|free| {
            window.set_resizable(!free)?;
            checks.locked.set_checked(free)
        }),
        _ => return,
    };
    if let Err(error) = result {
        eprintln!("anima-desktop: window option failed: {error}");
    }
}

/// Finish a new game window: its old place, and saving the next one on close.
pub fn restore(app: &AppHandle, window: &WebviewWindow, shape: WindowShape) {
    // A place on a monitor that is gone would open the window out of reach.
    if let (Some(x), Some(y)) = (shape.x, shape.y) {
        let reachable = window.available_monitors().is_ok_and(|monitors| {
            monitors.iter().any(|m| {
                let (at, size) = (
                    m.position().to_logical::<f64>(m.scale_factor()),
                    m.size().to_logical::<f64>(m.scale_factor()),
                );
                on_monitor((x, y), (at.x, at.y), (size.width, size.height))
            })
        });
        // Moving a maximized window would push it off the screen.
        if reachable && !shape.maximized {
            let _ = window.set_position(LogicalPosition::new(x, y));
        }
    }
    let checks = app.state::<Checks>();
    let _ = checks.borderless.set_checked(shape.borderless);
    let _ = checks.locked.set_checked(shape.locked);
    let (app, target) = (app.clone(), window.clone());
    window.on_window_event(move |event| {
        if matches!(event, WindowEvent::CloseRequested { .. }) {
            remember(&app, &target);
        }
    });
}

/// Enough of the title bar must be on the monitor to grab.
fn on_monitor(place: (f64, f64), at: (f64, f64), size: (f64, f64)) -> bool {
    place.0 >= at.0 - 200.0
        && place.0 <= at.0 + size.0 - 100.0
        && place.1 >= at.1
        && place.1 <= at.1 + size.1 - 60.0
}

/// Save the game window's shape if there still is one.
pub fn remember_open(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        remember(app, &window);
    }
}

fn remember(app: &AppHandle, window: &WebviewWindow) {
    let Ok(decorated) = window.is_decorated() else {
        return; // already gone: keep what was saved
    };
    let mut shape = remembered(app);
    shape.borderless = !decorated;
    shape.locked = !window.is_resizable().unwrap_or(true);
    // macOS calls a full-screen window maximized as well.
    let full = window.is_fullscreen().unwrap_or(false);
    if !full {
        shape.maximized = window.is_maximized().unwrap_or(false);
    }
    let covers = shape.maximized || full || window.is_minimized().unwrap_or(false);
    // Keep the ordinary size to return to while the window covers the screen.
    if let (false, Ok(scale), Ok(size), Ok(at)) = (
        covers,
        window.scale_factor(),
        window.inner_size(),
        window.outer_position(),
    ) {
        let (size, at) = (size.to_logical::<f64>(scale), at.to_logical::<f64>(scale));
        (shape.width, shape.height) = (size.width, size.height);
        (shape.x, shape.y) = (Some(at.x), Some(at.y));
    }
    if let Err(error) = store(app).save_window(shape) {
        eprintln!("anima-desktop: {error}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_damaged_size_is_made_usable() {
        let shape = WindowShape {
            width: 3.0,
            height: f64::NAN,
            ..Default::default()
        };
        let sane = shape.sane();
        assert_eq!((sane.width, sane.height), (480.0, 800.0));
    }

    #[test]
    fn a_place_off_every_monitor_is_not_reachable() {
        let screen = (1920.0, 1080.0);
        assert!(on_monitor((100.0, 50.0), (0.0, 0.0), screen));
        assert!(!on_monitor((2500.0, 50.0), (0.0, 0.0), screen));
        assert!(on_monitor((2500.0, 50.0), (1920.0, 0.0), screen));
        assert!(!on_monitor((100.0, -400.0), (0.0, 0.0), screen));
    }
}
