use laravel::routing::Router;

use crate::http::handlers::pwa;

pub fn routes(route: &mut Router) {
    route.get("/sw.js", pwa::service_worker);
    route.get("/{slug}/manifest.webmanifest", pwa::manifest);
    route.get("/{slug}/app-icon.svg", pwa::icon);
    route.get("/{slug}/app-icon.png", pwa::touch_icon);
}
