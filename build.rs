fn main() -> std::io::Result<()> {
    println!("cargo::rerun-if-changed=database/migrations");
    println!("cargo::rerun-if-changed=database/schema");

    // `embed!("ui/dist")` fails to compile without the directory, and `just test` and `just lint` run before any UI
    // build. An empty directory embeds nothing, so the server then answers 404 for the SPA instead of failing to build.
    std::fs::create_dir_all("ui/dist")?;
    println!("cargo::rerun-if-changed=ui/dist");

    Ok(())
}
