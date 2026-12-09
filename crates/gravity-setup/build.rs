fn main() {
    #[cfg(windows)]
    {
        let mut res = winresource::WindowsResource::new();
        res.set_icon("assets/neko-peek.ico");
        res.set("ProductName", "NekoHub");
        res.set("FileDescription", "NekoHub 1-Click Installer");
        res.set("CompanyName", "Neko Core");
        res.set("LegalCopyright", "Copyright (c) Neko Core");
        res.compile()
            .expect("failed to compile Windows icon resource for NekoHubSetup");
    }
    println!("cargo:rerun-if-changed=assets/neko-peek.ico");
}
