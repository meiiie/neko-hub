fn main() {
    #[cfg(windows)]
    {
        let mut res = winresource::WindowsResource::new();
        res.set_icon("../gravity-setup/assets/neko-peek.ico");
        res.set("ProductName", "NekoHub");
        res.set("FileDescription", "NekoHub — Multi-AI Desktop Studio");
        res.set("CompanyName", "Neko Core");
        res.set("LegalCopyright", "Copyright (c) Neko Core");
        res.compile()
            .expect("failed to compile Windows icon resource for NekoHub Desktop");
    }
    println!("cargo:rerun-if-changed=../gravity-setup/assets/neko-peek.ico");
}
