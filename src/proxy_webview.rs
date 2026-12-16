//! The sign-in windows' webviews (wry) told about ytm-core's proxy setting: wry is a
//! window, so this stays in the app.

#[cfg(windows)]
use crate::proxy::{Setting, active};
#[cfg(target_os = "linux")]
use crate::proxy::webkit_proxy;

/// A sign-in window's webview. WebView2 follows Windows' proxy by itself, so only a
/// custom proxy, or none at all, needs saying. (Chromium takes no password here: an
/// authenticated proxy asks for it in the window.) WebKitGTK goes by the desktop's
/// proxy settings, which outside GNOME and KDE are usually none: it's told whichever
/// proxy is in effect. `unbound`: no device-bound sessions (see `login::run`).
pub fn webview(b: wry::WebViewBuilder<'_>, unbound: bool) -> wry::WebViewBuilder<'_> {
    #[cfg(windows)]
    {
        use wry::WebViewBuilderExtWindows;
        // wry's own defaults, which these arguments replace.
        const DEFAULT: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection";
        let features = if unbound { format!("{DEFAULT},DeviceBoundSessions,EnableBoundSessionCredentials") } else { DEFAULT.to_owned() };
        match (active(), active().resolve()) {
            (Setting::Off, _) => return b.with_additional_browser_args(format!("{features} --no-proxy-server")),
            (Setting::Custom(_), Some(p)) => {
                let scheme = if p.scheme().starts_with("socks") { "socks5" } else { p.scheme() };
                let (host, port) = (p.host_str().unwrap_or_default(), p.port_or_known_default().unwrap_or(8080));
                return b.with_additional_browser_args(format!("{features} --proxy-server={scheme}://{host}:{port}"));
            }
            _ if unbound => return b.with_additional_browser_args(features),
            _ => {}
        }
    }
    #[cfg(not(windows))]
    let _ = unbound;
    #[cfg(target_os = "linux")]
    if let Some(p) = webkit_proxy() {
        let endpoint = wry::ProxyEndpoint { host: p.host_str().unwrap_or_default().to_owned(), port: p.port_or_known_default().unwrap_or(8080).to_string() };
        return b.with_proxy_config(if p.scheme().starts_with("socks") { wry::ProxyConfig::Socks5(endpoint) } else { wry::ProxyConfig::Http(endpoint) });
    }
    b
}
