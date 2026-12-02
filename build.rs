use std::{env, path::PathBuf, process::Command};

fn main() {
    println!("cargo:rerun-if-changed=src/audio/output.c");
    if env::var("CARGO_CFG_TARGET_OS").unwrap() != "macos" { return; }
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let object = out.join("audio.o");
    let arch = match env::var("CARGO_CFG_TARGET_ARCH").unwrap().as_str() {
        "aarch64" => "arm64",
        "x86_64" => "x86_64",
        other => panic!("unsupported macOS architecture {other}"),
    };
    assert!(Command::new("clang").args(["-arch", arch, "-std=c11", "-O2", "-c", "src/audio/output.c", "-o"])
        .arg(&object).status().unwrap().success());
    assert!(Command::new("ar").arg("rcs").arg(out.join("libmossaudio.a")).arg(object).status().unwrap().success());
    println!("cargo:rustc-link-search=native={}", out.display());
    println!("cargo:rustc-link-lib=static=mossaudio");
    println!("cargo:rustc-link-lib=framework=AudioToolbox");
}
