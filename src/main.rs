mod serial_drive;
mod launch;
mod audio;
use launch::Launch;
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::time::{Duration, Instant};
use tokio::{
    fs::read,
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    net::UnixListener,
};

use moss::{ADDRESS_SPACE, MOSS16};

enum CommandResponse {
    Text = 0x01,
    Framebuffer = 0x02,
    Memdump = 0x03,
    Snapshot = 0x04,
    UART = 0x05,
    Terminal = 0x06,
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let Some(config) = Launch::parse()? else { return Ok(()); };
    let mut vm = MOSS16::new();
    if let Some(path) = &config.rom {
        vm.install_rom(&read(path).await?).map_err(anyhow::Error::msg)?;
    } else {
        vm.init();
    }
    if let Some(path) = &config.image {
        vm.load_program(&read(path).await?).map_err(anyhow::Error::msg)?;
    }
    let mut drive = serial_drive::SerialDrive::default();
    drive.connected = config.drive;
    if let Some(path) = &config.disk {
        drive.insert(read(path).await?).map_err(anyhow::Error::msg)?;
    }

    let mut disk_path = config.disk.clone();
    let listener = if config.stdio { None } else { Some(UnixListener::bind(&config.socket)?) };
    let _socket_guard = listener.as_ref().map(|_| launch::SocketFile(&config.socket));
    if let Some(screen) = &config.screen {
        let mut command = std::process::Command::new(screen);
        command.arg("--connect").arg(std::env::current_dir()?.join(&config.socket))
            .env_remove("MOSS_VM").env_remove("MOSS_ROM").env_remove("MOSS_IMAGE");
        if let Some(path) = &config.rom { command.env("MOSS_ROM", std::env::current_dir()?.join(path)); }
        if let Some(path) = &config.image { command.env("MOSS_IMAGE", std::env::current_dir()?.join(path)); }
        command.spawn().map_err(|e| anyhow::anyhow!("launch screen {}: {e}", screen.display()))?;
    }
    if listener.is_some() { eprintln!("0xM0SS listening on {}", config.socket.display()); }
    let input: Box<dyn AsyncRead + Unpin> = if config.stdio { Box::new(tokio::io::stdin()) } else { Box::new(tokio::io::empty()) };
    let mut reader = BufReader::new(input).lines();
    let mut w = Output { writer: None, stdio: config.stdio };
    if config.stdio {
        w.writer = Some(Box::new(tokio::io::stdout()));
        send_text_line(&mut w, "Ready\n").await?;
        if drive.connected { send_text_line(&mut w, "Drive: connected\n").await?; }
    }
    let mut pending = std::collections::VecDeque::new();
    let mut terminal_connected = config.terminal;
    let mut terminal_input = std::collections::VecDeque::new();
    let mut terminal_output = Vec::new();
    let mut running = config.run;
    let mut breakpoint = None;
    let mut watch = None;
    let mut at_breakpoint = false;
    let mut saved_debug_settings = None;
    let mut stop_reason = "Paused";
    let mut last_frame = Instant::now();
    // One quarter of a raster frame. Allow short catch-up bursts after OS jitter.
    const BATCH: u32 = moss::MACHINE_HZ / 240;
    let interval = Duration::from_secs_f64(1.0 / 240.0);
    let mut deadline = Instant::now();
    let mut samples = Vec::new();
    let mut muted = config.muted;
    let mut output = audio::Output::default();
    let interrupt = tokio::signal::ctrl_c();
    tokio::pin!(interrupt);
    loop {
        if !running {
            output = audio::Output::default();
            vm.drain_audio(&mut samples);
            samples.clear();
        }
        if w.writer.is_none() {
            if let Some((previous_break, previous_watch)) = saved_debug_settings.take() {
                breakpoint = previous_break;
                watch = previous_watch;
                at_breakpoint &= breakpoint == Some(vm.pc());
            }
        }
        let line = tokio::select! {
            biased;
            _ = &mut interrupt => break,
            // Observe a departing client before accepting its immediate replacement.
            line = reader.next_line(), if w.writer.is_some() => match line {
                Ok(Some(line)) => line,
                Ok(None) if config.stdio => break,
                Err(error) if config.stdio => return Err(error.into()),
                _ => {
                    vm.keyboard_send(0xff);
                    w.writer = None;
                    continue;
                }
            },
            connection = async { listener.as_ref().unwrap().accept().await }, if listener.is_some() => {
                let (socket, _) = connection?;
                if w.writer.is_some() { drop(socket); continue; }
                let (input, output) = socket.into_split();
                reader = BufReader::new(Box::new(input) as Box<dyn AsyncRead + Unpin>).lines();
                w.writer = Some(Box::new(output));
                send_text_line(&mut w, "Ready\n").await?;
                send_text_line(&mut w, if drive.connected { "Drive: connected\n" } else { "Drive: disconnected\n" }).await?;
                send_text_line(&mut w, if terminal_connected { "UART 1: connected\n" } else { "UART 1: disconnected\n" }).await?;
                send_framebuffer(&mut w, &vm.get_framebuffer()).await?;
                continue;
            }
            _ = tokio::time::sleep_until(deadline), if running => {
                for _ in 0..BATCH {
                    if breakpoint == Some(vm.pc()) && !at_breakpoint {
                        running = false;
                        at_breakpoint = true;
                        stop_reason = "Breakpoint";
                        send_snapshot(&mut w, &mut vm, breakpoint, watch, stop_reason).await?;
                        if saved_debug_settings.is_some() { send_memdump(&mut w, &vm.memdump_raw()).await?; }
                        send_framebuffer(&mut w, &vm.get_framebuffer()).await?;
                        break;
                    }
                    at_breakpoint = false;
                    tick(&mut vm, &mut drive, &mut pending, terminal_connected, &mut terminal_input, &mut terminal_output);
                }
                let now = Instant::now();
                deadline = if now.saturating_duration_since(deadline) > interval * 4 { now + interval } else { deadline + interval };
                vm.drain_audio(&mut samples);
                if running && !muted { output.play(&samples); }
                samples.clear();
                flush_terminal(&mut w, &mut terminal_output).await?;
                if w.writer.is_some() && last_frame.elapsed() >= Duration::from_millis(16) {
                    send_framebuffer(&mut w, &vm.get_framebuffer()).await?;
                    last_frame = Instant::now();
                }
                continue;
            }
        };
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        match trimmed {
            "tick" => {
                running = false;
                at_breakpoint = false;
                tick(&mut vm, &mut drive, &mut pending, terminal_connected, &mut terminal_input, &mut terminal_output);
                flush_terminal(&mut w, &mut terminal_output).await?;
                stop_reason = "Stepped";
                send_snapshot(&mut w, &mut vm, breakpoint, watch, stop_reason).await?;
                send_framebuffer(&mut w, &vm.get_framebuffer()).await?;
                send_memdump(&mut w, &vm.memdump_raw()).await?;
            }
            "mute" | "mute on" | "mute off" => {
                if trimmed == "mute on" {
                    muted = true;
                    output = audio::Output::default();
                } else if trimmed == "mute off" {
                    muted = false;
                }
                send_text_line(&mut w, if muted { "Mute: on\n" } else { "Mute: off\n" }).await?;
            }
            "devices" => {
                let link = if drive.connected { "connected" } else { "disconnected" };
                let terminal = if terminal_connected { "connected" } else { "disconnected" };
                let disk = disk_path.as_deref().map(|p| p.to_string_lossy()).unwrap_or_default();
                send_text_line(&mut w, &format!("Devices:{link}\t{terminal}\t{disk}\n")).await?;
            }
            "debug_detach" => {
                if let Some((previous_break, previous_watch)) = saved_debug_settings.take() {
                    breakpoint = previous_break;
                    watch = previous_watch;
                    at_breakpoint &= breakpoint == Some(vm.pc());
                }
            }
            "debug_attach" | "inspect" | "snapshot" => {
                if trimmed == "debug_attach" { saved_debug_settings.get_or_insert((breakpoint, watch)); }
                send_snapshot(
                    &mut w,
                    &mut vm,
                    breakpoint,
                    watch,
                    if running { "Running" } else { stop_reason },
                )
                .await?;
                if trimmed != "snapshot" { send_memdump(&mut w, &vm.memdump_raw()).await?; }
            }
            "frame" => send_framebuffer(&mut w, &vm.get_framebuffer()).await?,
            "memdump" => send_memdump(&mut w, &vm.memdump_raw()).await?,
            "run" => {
                if !running { deadline = Instant::now(); }
                running = true;
                send_snapshot(&mut w, &mut vm, breakpoint, watch, "Running").await?;
            }
            "stop" => {
                running = false;
                stop_reason = "Paused";
                send_snapshot(&mut w, &mut vm, breakpoint, watch, stop_reason).await?;
                if saved_debug_settings.is_some() { send_memdump(&mut w, &vm.memdump_raw()).await?; }
            }
            cmd if cmd.starts_with("break ") || cmd.starts_with("watch ") => {
                let (name, arg) = cmd.split_once(' ').unwrap();
                let value = parse_hex(arg);
                if value.is_none() && arg != "off" {
                    send_text_line(&mut w, "Expected hex address or off\n").await?;
                    continue;
                }
                if name == "break" && breakpoint != value {
                    breakpoint = value;
                    at_breakpoint = false;
                } else if name == "watch" {
                    watch = value;
                }
                send_snapshot(
                    &mut w,
                    &mut vm,
                    breakpoint,
                    watch,
                    if running { "Running" } else { stop_reason },
                )
                .await?;
            }
            "reset" => {
                running = false;
                at_breakpoint = false;
                breakpoint = None;
                watch = None;
                if let Some(saved) = &mut saved_debug_settings { *saved = (None, None); }
                pending.clear();
                terminal_input.clear();
                drive.reset_link();
                vm.reset();
                stop_reason = "Reset";
                send_snapshot(&mut w, &mut vm, breakpoint, watch, stop_reason).await?;
                if saved_debug_settings.is_some() { send_memdump(&mut w, &vm.memdump_raw()).await?; }
                send_framebuffer(&mut w, &vm.get_framebuffer()).await?;
            }
            "exit" | "quit" => {
                send_text_line(&mut w, "Exiting...\n").await?;
                break;
            }
            cmd if cmd.starts_with("load ") => {
                let path = cmd[5..].trim();
                match read(path).await {
                    Ok(bytes) => {
                        if let Err(error) = vm.reset_and_load(&bytes) {
                            send_text_line(&mut w, &format!("Failed to load: {error}\n")).await?;
                            continue;
                        }
                        running = false;
                        at_breakpoint = false;
                        breakpoint = None;
                        watch = None;
                        if let Some(saved) = &mut saved_debug_settings { *saved = (None, None); }
                        pending.clear();
                        terminal_input.clear();
                        stop_reason = "Paused";
                        drive.reset_link();
                        send_text_line(&mut w, format!("Loaded program: {}\n", path).as_str())
                            .await?;
                    }
                    Err(err) => {
                        send_text_line(&mut w, &format!("Failed to load: {err}\n")).await?;
                    }
                }
            }
            "terminal_connect" | "terminal_disconnect" => {
                terminal_connected = trimmed == "terminal_connect";
                if !terminal_connected { terminal_input.clear(); }
                let state = if terminal_connected { "connected" } else { "disconnected" };
                send_text_line(&mut w, &format!("UART 1: {state}\n")).await?;
            }
            cmd if cmd.starts_with("terminal_file ") => {
                let message = if !terminal_connected {
                    "UART 1: terminal disconnected".to_owned()
                } else if !terminal_input.is_empty() {
                    "UART 1: transfer already queued".to_owned()
                } else {
                    match read(&cmd["terminal_file ".len()..]).await {
                        Ok(bytes) => {
                            terminal_input = bytes.into();
                            vm.fill_terminal(&mut terminal_input);
                            "UART 1: file queued".to_owned()
                        }
                        Err(error) => format!("UART 1: {error}"),
                    }
                };
                send_text_line(&mut w, &format!("{message}\n")).await?;
            }
            cmd if cmd.starts_with("terminal_send ") => {
                let result = if !terminal_connected {
                    "UART 1: terminal disconnected\n"
                } else if let Ok(byte) = u8::from_str_radix(cmd[14..].trim(), 16) {
                    if terminal_input.is_empty() { vm.uart1_send(byte); } else { terminal_input.push_back(byte); }
                    "UART 1: sent byte\n"
                } else {
                    "UART 1: expected a hex byte\n"
                };
                send_text_line(&mut w, result).await?;
            }
            "drive_connect" if !pending.is_empty() => {
                send_text_line(&mut w, "Drive: UART transfer pending\n").await?;
            }
            "drive_connect" | "drive_disconnect" => {
                let connect = trimmed == "drive_connect";
                if connect != drive.connected {
                    drive.reset_link();
                    vm.uart_receive(); // Discard an undelivered byte from the old link.
                    drive.connected = connect;
                }
                let state = if connect { "Drive: connected\n" } else { "Drive: disconnected\n" };
                send_text_line(&mut w, state).await?;
            }
            "drive_eject" => {
                drive.eject();
                disk_path = None;
                send_text_line(&mut w, "Drive: disk ejected\n").await?;
            }
            cmd if cmd.starts_with("drive_insert ") => {
                let path = &cmd["drive_insert ".len()..];
                let result = match read(path).await {
                    Ok(bytes) => drive.insert(bytes).map_err(str::to_owned),
                    Err(e) => Err(e.to_string()),
                };
                let message = match result {
                    Ok(()) => { disk_path = Some(path.into()); format!("Drive: inserted {path}\n") },
                    Err(error) => format!("Drive: {error}\n"),
                };
                send_text_line(&mut w, &message).await?;
            }
            cmd if drive.connected && cmd.starts_with("uart_") => {
                send_text_line(&mut w, "UART: disconnect drive to use manual transfer\n").await?;
            }
            cmd if cmd.starts_with("uart_file ") => {
                if !pending.is_empty() {
                    send_text_line(&mut w, "UART: transfer already queued\n").await?;
                    continue;
                }
                match read(&cmd[10..]).await {
                    Ok(bytes) if bytes.len() <= u16::MAX as usize => {
                        pending.extend((bytes.len() as u16).to_be_bytes());
                        pending.extend(bytes);
                        send_text_line(&mut w, "UART: image queued\n").await?;
                    }
                    Ok(_) => {
                        send_text_line(&mut w, "UART: maximum image size is 65535 bytes\n").await?
                    }
                    Err(err) => send_text_line(&mut w, &format!("UART: {err}\n")).await?,
                }
            }
            cmd if cmd.starts_with("uart_send ") => {
                let data = cmd[10..].trim();
                if let Some(value) = parse_hex(data) {
                    vm.uart_send(value as u8);
                    send_text_line(
                        &mut w,
                        format!("Sent UART byte: 0x{:04X}\n", value).as_str(),
                    )
                    .await?;
                } else {
                    send_text_line(&mut w, "Invalid hex value\n").await?;
                }
            }
            cmd if cmd.starts_with("uart_receive") => {
                if let Some(byte) = drive.read_tx(&mut vm) {
                    send_uart(&mut w, &[byte]).await?;
                    send_text_line(
                        &mut w,
                        format!("Received UART byte: 0x{:02X}\n", byte).as_str(),
                    )
                    .await?;
                } else {
                    send_text_line(&mut w, "No UART data available\n").await?;
                }
            }
            cmd if cmd.starts_with("keyboard_send ") => {
                let data = cmd[14..].trim();
                if let Some(value) = parse_hex(data) {
                    vm.keyboard_send(value as u8);
                } else {
                    send_text_line(&mut w, "Invalid hex value\n").await?;
                }
            }
            _ => {
                send_text_line(&mut w, "Unknown command\n").await?;
            }
        }
    }

    Ok(())
}

async fn send_snapshot(
    w: &mut Output,
    vm: &mut MOSS16,
    breakpoint: Option<u16>,
    watch: Option<u16>,
    state: &str,
) -> anyhow::Result<()> {
    let mut payload = format!("State:{state}\n{}", vm.inspect(watch));
    if let Some(address) = breakpoint { payload.push_str(&format!("Break:{address:04X}\n")); }
    w.packet(CommandResponse::Snapshot, payload.as_bytes()).await
}

fn tick(vm: &mut MOSS16, drive: &mut serial_drive::SerialDrive, pending: &mut std::collections::VecDeque<u8>,
        terminal_connected: bool, terminal_input: &mut std::collections::VecDeque<u8>, terminal_output: &mut Vec<u8>) {
    if !pending.is_empty() { vm.fill_uart(pending); }
    if !terminal_input.is_empty() { vm.fill_terminal(terminal_input); }
    drive.tick(vm);
    vm.tick();
    if let Some(byte) = vm.uart1_receive() {
        if terminal_connected { terminal_output.push(byte); }
    }
}

async fn flush_terminal(w: &mut Output, output: &mut Vec<u8>) -> anyhow::Result<()> {
    if !output.is_empty() {
        w.packet(CommandResponse::Terminal, output).await?;
        output.clear();
    }
    Ok(())
}

fn parse_hex(s: &str) -> Option<u16> {
    u16::from_str_radix(s.trim_start_matches("0x"), 16).ok()
}

async fn send_text_line(w: &mut Output, text: &str) -> anyhow::Result<()> {
    w.packet(CommandResponse::Text, text.as_bytes()).await
}

async fn send_uart(w: &mut Output, data: &[u8]) -> anyhow::Result<()> {
    w.packet(CommandResponse::UART, data).await
}

async fn send_framebuffer(w: &mut Output, framebuffer: &[u8]) -> anyhow::Result<()> {
    w.packet(CommandResponse::Framebuffer, framebuffer).await
}

async fn send_memdump(w: &mut Output, memory: &[u8]) -> anyhow::Result<()> {
    for chunk in memory.chunks(ADDRESS_SPACE - 1) {
        w.packet(CommandResponse::Memdump, chunk).await?;
    }
    Ok(())
}

struct Output {
    writer: Option<Box<dyn AsyncWrite + Unpin>>,
    stdio: bool,
}

impl Output {
    async fn packet(&mut self, kind: CommandResponse, payload: &[u8]) -> anyhow::Result<()> {
        let Some(writer) = &mut self.writer else { return Ok(()); };
        let write = async {
            writer.write_u8(kind as u8).await?;
            writer.write_u16(payload.len() as u16).await?;
            writer.write_all(payload).await?;
            writer.flush().await
        };
        if self.stdio {
            write.await?;
        } else if !matches!(tokio::time::timeout(Duration::from_millis(500), write).await, Ok(Ok(()))) {
            self.writer = None;
        }
        Ok(())
    }
}
