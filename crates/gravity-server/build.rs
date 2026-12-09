fn main() {
    #[cfg(windows)]
    {
        let mut res = winresource::WindowsResource::new();
        res.set_icon("../gravity-setup/assets/neko-peek.ico");
        res.set("ProductName", "NekoHub");
        res.set("FileDescription", "NekoHub Local AI Control Plane");
        res.set("CompanyName", "Neko Core");
        res.set("LegalCopyright", "Copyright (c) Neko Core");
        res.compile()
            .expect("failed to compile Windows icon resource for nekohub");
    }
    println!("cargo:rerun-if-changed=../gravity-setup/assets/neko-peek.ico");
}
