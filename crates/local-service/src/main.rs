//! Active 5 Local Print & Analytics Service daemon binary.

#![forbid(unsafe_code)]

use local_api::LocalApiSecurityConfig;
use local_database::LocalDatabase;
use local_service::{build_router, AppState};
use std::sync::{Arc, Mutex};

#[tokio::main]
async fn main() {
    let token = std::env::var("ACTIVE5_LOCAL_TOKEN")
        .unwrap_or_else(|_| "active5-dev-local-token-change-me".to_string());
    let db_path = std::env::var("ACTIVE5_DB_PATH").unwrap_or_else(|_| "active5_local.db".to_string());

    let security = LocalApiSecurityConfig::localhost_default(token)
        .expect("valid localhost security configuration");
    let bind_addr = security.bind_addr;

    let db = LocalDatabase::open_path(&db_path).expect("open local SQLite database");
    db.apply_migrations().expect("apply SQLite migrations");

    let app = build_router(AppState {
        security: Arc::new(security),
        db: Arc::new(Mutex::new(db)),
    });

    let listener = tokio::net::TcpListener::bind(bind_addr)
        .await
        .expect("bind local service listener");
    println!("Active 5 local-service listening on http://{bind_addr}");

    axum::serve(listener, app)
        .await
        .expect("serve local HTTP API");
}
