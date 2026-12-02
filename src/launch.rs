use anyhow::{Context, Result, bail};
use std::{
    env,
    path::{Path, PathBuf},
};

pub struct Launch {
    pub rom: Option<PathBuf>,
    pub image: Option<PathBuf>,
    pub disk: Option<PathBuf>,
    pub drive: bool,
    pub terminal: bool,
    pub run: bool,
    pub muted: bool,
    pub socket: PathBuf,
    pub stdio: bool,
    pub screen: Option<PathBuf>,
}

impl Launch {
    pub fn parse() -> Result<Option<Self>> {
        let mut config = Self {
            rom: env::var_os("MOSS_ROM").map(Into::into),
            image: None,
            disk: None,
            drive: false,
            terminal: false,
            run: false,
            muted: false,
            socket: env::var_os("MOSS_SOCKET")
                .map(PathBuf::from)
                .unwrap_or_else(|| "/tmp/mossstudio.sock".into()),
            stdio: false,
            screen: None,
        };
        let mut args = env::args_os().skip(1);
        let mut explicit_socket = false;
        while let Some(arg) = args.next() {
            let mut path = || {
                args.next()
                    .map(PathBuf::from)
                    .with_context(|| format!("missing path after {}", arg.to_string_lossy()))
            };
            match arg.to_str() {
                Some("--rom") => config.rom = Some(path()?),
                Some("--image") => config.image = Some(path()?),
                Some("--disk") => {
                    config.disk = Some(path()?);
                    config.drive = true;
                }
                Some("--drive") => config.drive = true,
                Some("--terminal") => config.terminal = true,
                Some("--mute") => config.muted = true,
                Some("--run") => config.run = true,
                Some("--socket") => {
                    config.socket = path()?;
                    explicit_socket = true;
                }
                Some("--stdio") => config.stdio = true,
                Some("--screen") => config.screen = Some(path()?),
                Some("--help" | "-h") => {
                    println!(
                        "moss [--rom FILE] [--image FILE] [--drive | --disk FILE] [--terminal] [--run] [--mute]\n     [--stdio | --socket PATH] [--screen EXECUTABLE]\n\nStarts paused unless --run is given. Sound is on unless --mute is given. A disk implies a connected drive.\nThe optional screen connects to the Unix socket. Ctrl-C ends the machine."
                    );
                    return Ok(None);
                }
                _ => bail!("unknown option {} (see --help)", arg.to_string_lossy()),
            }
        }
        if config.stdio && (explicit_socket || config.screen.is_some()) {
            bail!("--stdio cannot be combined with --socket or --screen");
        }
        Ok(Some(config))
    }
}

// A failed bind must never unlink another session's socket.
pub struct SocketFile<'a>(pub &'a Path);
impl Drop for SocketFile<'_> {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(self.0);
    }
}
