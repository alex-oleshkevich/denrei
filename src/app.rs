use laravel::config::mail::MailerConfig;
use laravel::foundation::ApplicationBuilder;
use laravel::http::middleware::{ConvertEmptyStringsToNull, LimitUploads, TrimStrings};
use laravel::prelude::*;
use laravel::{Application, model};

use crate::actions::files::VIDEO_LIMIT_BYTES;
use crate::config::auth::Auth;
use crate::config::clerk;
use crate::config::proxies::Proxies;
use crate::console::Serve;
use crate::http::handlers::spa;
use crate::http::middleware::{
    api_errors_are_json, api_requests_are_ajax, app_url_host_only, browser_security_headers, immutable_hashed_assets,
};
use crate::mail::{self, Smtp, SmtpTransport};
use crate::models::User;
use crate::page_rooms::Rooms;
use crate::routes;

laravel::db::migrations!(fn migrations = "database/migrations");

// The server only stops after this many days, so the tick in practice runs at shutdown.
const ROOMS_TICK_DAYS: i64 = 365;

async fn close_page_rooms(rooms: Inject<Rooms>) -> laravel::Result<()> {
    rooms.close_all().await
}

pub fn configure() -> ApplicationBuilder {
    Application::configure()
        .with_migrations(migrations())
        .with_schema(laravel::db::schema!("database/schema"))
        .with_auth(|auth, _| {
            auth.session::<model::Users<User>>();
        })
        .with_config(|config, env| {
            clerk::require_keys(env);
            mail::require_keys(env);
            config.mail.add_mailer("smtp", MailerConfig::custom("smtp"));
        })
        .with_services(|app| {
            app.mail().extend("smtp", async |app, _mailer| {
                SmtpTransport::connect(app.config().section::<Smtp>())
            });
        })
        .with_middleware(|middleware, config| {
            let trusted_proxies = &config.section::<Proxies>().trusted;

            // Unset trusts no proxy, so a client can't pick its own IP with `X-Forwarded-For`.
            if !trusted_proxies.is_empty()
                && let Err(error) = middleware.try_trust_proxies(trusted_proxies)
            {
                panic!("TRUSTED_PROXIES is invalid: {error}");
            }

            middleware.prepend(LimitUploads::bytes(VIDEO_LIMIT_BYTES as usize));
            middleware.replace(TrimStrings::except(["source"]));
            middleware.replace(ConvertEmptyStringsToNull::except([
                "assistant_model",
                "assistant_effort",
            ]));
            middleware.append(app_url_host_only);
            middleware.append(api_requests_are_ajax);
            middleware.append(immutable_hashed_assets);
            middleware.append(browser_security_headers);
        })
        .with_errors(|errors, _| {
            errors.respond(api_errors_are_json);
        })
        .with_ticks(|ticks, _| {
            ticks
                .every(ROOMS_TICK_DAYS.days(), close_page_rooms)
                .name("close-page-rooms")
                .when(|host| host.is_server())
                .run_on_shutdown();
        })
        .with_commands(|commands, _| {
            commands.add::<Serve>();
        })
        .with_routing(|routing, config| {
            // Routes are built later, outside a request, where the config can't be read; so pass it in.
            let auth = Auth::clone(config.section::<Auth>());

            routing.assets("app", spa::files());
            routing
                .web(move |route| routes::web::routes(route, &auth))
                .api(routes::api::routes)
                .routes(routes::oauth::routes)
                .routes(routes::hooks::routes)
                .routes(routes::pwa::routes)
                .health("/up");
        })
}

pub fn create() -> Application {
    configure().create()
}
