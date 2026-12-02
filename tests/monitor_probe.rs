use moss::MOSS16;
use std::{env, fs};

fn advance(vm: &mut MOSS16) {
    for _ in 0..30_000 {
        vm.tick();
    }
}

fn display(memory: &[u8]) -> String {
    memory[0x8000..0x8400]
        .chunks_exact(32)
        .map(|row| String::from_utf8_lossy(row).trim_end().to_owned())
        .collect::<Vec<_>>()
        .join("\n")
        .trim_end()
        .to_owned()
}

fn send(vm: &mut MOSS16, input: &[u8]) {
    for &key in input {
        let code = match key {
            b'A'..=b'Z' => key - b'A' + 4,
            b'1'..=b'9' => key - b'1' + 30,
            b'0' => 39, 27 => 41, 13 => 40, 8 => 42, 32 => 44, b'?' => 56,
            _ => panic!("unmapped test key {key}"),
        };
        let shifted = key.is_ascii_uppercase() || key == b'?';
        if shifted { vm.keyboard_send(0x70); }
        vm.keyboard_send(code);
        vm.keyboard_send(code | 128);
        if shifted { vm.keyboard_send(0xf0); }
        advance(vm);
    }
}

fn check_uart(image: &[u8]) {
    let mut vm = MOSS16::new();
    vm.init();
    vm.load_program(image).unwrap();
    vm.tick(); // LDHI R2, 0xD0
    for &byte in b"ABC" {
        vm.uart_send(byte);
    }
    for expected in b"ABC" {
        let memory = vm.memdump_raw();
        assert_eq!(memory[0xD001] & 1, 1);
        assert_eq!(memory[0xD000], *expected);
        let watch = format!("Watch:D000 = {expected:02X}");
        assert!(vm.inspect(Some(0xD000)).lines().any(|line| line == watch));
        vm.tick(); // LDB R2
        let result = format!("R14:{expected:04X}");
        assert!(vm.inspect(None).lines().any(|line| line == result));
        vm.tick(); // JMP read_again
    }
    assert_eq!(vm.memdump_raw()[0xD001] & 1, 0);
    vm.tick();
    assert!(vm.inspect(None).lines().any(|line| line == "R14:0000"));
    println!("PASS: guest consumed A, B, C across debugger watches and memory dumps; RX ready cleared");
}

fn transfer(vm: &mut MOSS16, bytes: &[u8]) {
    send(vm, b"L\r");
    let mut frame = bytes.to_vec();
    let sectors = frame.len().div_ceil(256);
    frame.resize(sectors * 256, 0);
    for (index, sector) in frame.chunks_exact(256).enumerate() {
        let number = index as u16;
        for expected in [b'R', (number >> 8) as u8, number as u8] {
            assert_eq!(vm.uart_receive(), Some(expected));
            advance(vm);
        }
        vm.uart_send(0);
        for chunk in sector.chunks(12) {
            for &byte in chunk { vm.uart_send(byte); }
            advance(vm);
        }
    }
}

fn check_standalone(image: &[u8]) {
    let mut vm = MOSS16::new();
    vm.init();
    vm.load_program(image).unwrap();
    advance(&mut vm);
    assert_eq!(display(&vm.memdump_raw()), "*");
    for key in [b'K', b'Z'] {
        vm.keyboard_send(key - b'A' + 4);
        advance(&mut vm);
        let memory = vm.memdump_raw();
        assert_eq!(display(&memory), format!("*{}", char::from(key)));
        assert_eq!(memory[0xD004] & 1, 0);
    }
    println!("PASS: standalone boot, marker, and two successive keyboard reads");
}

fn check_uart_peer(image: &[u8]) {
    let mut vm = MOSS16::new();
    vm.init();
    vm.load_program(image).unwrap();
    let mut request = Vec::new();
    for _ in 0..4 {
        // Leave the single-byte TX FIFO full across many guest instructions.
        advance(&mut vm);
        request.push(vm.uart_receive().expect("missing guest request byte"));
    }
    assert_eq!(request, b"PING");
    advance(&mut vm);
    assert_eq!(vm.uart_receive(), None);
    assert_eq!(display(&vm.memdump_raw()), "");

    for (i, &byte) in b"PONG".iter().enumerate() {
        vm.uart_send(byte);
        advance(&mut vm);
        let memory = vm.memdump_raw();
        assert_eq!(display(&memory), &"PONG"[..=i]);
        assert_eq!(memory[0xD001] & 1, 0);
    }
    println!("PASS: guest sent PING, host replied PONG, VDU displayed PONG");
}

fn main() {
    check_uart_peer(&fs::read(env::args_os().nth(6).expect("expected UART ping image")).unwrap());
    check_standalone(&fs::read(env::args_os().nth(5).expect("expected standalone image")).unwrap());
    check_uart(&fs::read(env::args_os().nth(4).expect("expected UART probe image")).unwrap());
    let image = fs::read(env::args_os().nth(1).expect("expected image path")).unwrap();
    let mut vm = MOSS16::new();
    vm.init();
    vm.load_program(&image).unwrap();
    advance(&mut vm);
    assert_eq!(display(&vm.memdump_raw()), "0xM0SS READY\n>");

    for arrow in 79..=82 {
        vm.keyboard_send(arrow);
        vm.keyboard_send(arrow | 128);
    }
    advance(&mut vm);
    assert_eq!(display(&vm.memdump_raw()), "0xM0SS READY\n>");
    send(&mut vm, &[13; 28]);
    send(&mut vm, &[b'A'; 29]);
    let memory = vm.memdump_raw();
    let visible_row = |y: usize| &memory[0x8000 + y * 32..0x8000 + y * 32 + 30];
    assert_eq!(visible_row(0)[0], b'>');
    assert_eq!(visible_row(28), format!(">{}", "A".repeat(29)).as_bytes());
    assert_eq!(visible_row(29), &[b' '; 30]);
    send(&mut vm, b"\x08B\r");
    assert!(display(&vm.memdump_raw()).ends_with(&format!(">{}B\n?\n>", "A".repeat(28))));
    vm.reset();
    vm.load_program(&image).unwrap();
    advance(&mut vm);

    send(&mut vm, b"M 4000 FF\x1b");
    assert_eq!(vm.memdump_raw()[0x4000], 0);
    assert!(display(&vm.memdump_raw()).ends_with(">M 4000 FF\n>"));
    let guest = fs::read(env::args_os().nth(3).expect("expected greeting image")).unwrap();
    let initial = vm.memdump_raw();
    assert!(initial[0x3000..0x7000].iter().all(|&b| b == 0));
    send(&mut vm, b"M 4000 A5\r");
    // Cross the stack boundary by one byte. Reject the entire record and
    // drain its payload so the following transfer starts on a frame boundary.
    transfer(&mut vm, b"MOSSBF\x01\x00\x00\x00\x00\x06\x6f\xff\x00\x02XY");
    assert_eq!(vm.memdump_raw()[0x6fff], 0);
    assert!(display(&vm.memdump_raw()).ends_with("?\n>"));
    transfer(&mut vm, &guest);
    let loaded = vm.memdump_raw();
    assert_eq!(loaded[0x4000], 0xa5, "unaddressed gap was overwritten");
    assert_eq!(&loaded[0x5200..0x5212], b"Hello from MOSS!\n\0");
    send(&mut vm, b"C 1\r");
    assert!(display(&vm.memdump_raw()).ends_with(">C 1\n?\n>"));
    send(&mut vm, b"C\r");
    let cleared = vm.memdump_raw();
    assert_eq!(display(&cleared), ">");
    assert_eq!(&cleared[0x8401..0x8403], &[1, 0]);
    send(&mut vm, b"J 3400\r");
    assert!(display(&vm.memdump_raw()).ends_with("Hello from MOSS!\n>"));
    println!("PASS: monitor-only boot, sparse guest placement, greeting and return");
    send(&mut vm, b"M 3000 41\rD 3000\r");
    let memory = vm.memdump_raw();
    assert_eq!(memory[0x3000], 0x41);
    let screen = display(&memory);
    let dump = format!("3000: 41{}", " 00".repeat(15));
    assert!(screen.split_whitespace().collect::<Vec<_>>().join(" ").contains(&dump));
    println!("{screen}");
    send(&mut vm, b"M 8800 00\rD 8800\r");
    let screen = display(&vm.memdump_raw());
    let dump = format!("8800:{}", " FF".repeat(16));
    assert!(screen.split_whitespace().collect::<Vec<_>>().join(" ").contains(&dump));

    send(&mut vm, b"M 3BCD A0\x08F\r");
    assert_eq!(vm.memdump_raw()[0x3bcd], 0xaf);
    send(&mut vm, b"M 3BCD G1\rM 3BCD\r");
    assert_eq!(vm.memdump_raw()[0x3bcd], 0xaf);

    // Deposit a single RET instruction and verify execution resumes twice.
    send(&mut vm, b"M 3000 02\rJ 3000\rJ 3000\r?\r");
    assert!(display(&vm.memdump_raw()).contains("? - Print help"));
    send(&mut vm, b"M 3001 BC\r");
    assert_eq!(vm.memdump_raw()[0x3001], 0xbc);
    let echo_image = fs::read(env::args_os().nth(2).expect("expected echo image")).unwrap();
    vm.reset();
    vm.load_program(&image).unwrap();
    advance(&mut vm);
    transfer(&mut vm, &echo_image);
    let mut transcript = String::from("0xM0SS READY\n>L\nENTRY 3000\n>");
    for key in [b'K', b'Z'] {
        send(&mut vm, b"J 3000\r");
        transcript.push_str("J 3000");
        assert_eq!(display(&vm.memdump_raw()), transcript);
        send(&mut vm, &[key]);
        transcript.push('\n');
        transcript.push(char::from(key));
        transcript.push_str("\n>");
        assert_eq!(display(&vm.memdump_raw()), transcript);
    }
    send(&mut vm, b"J 3000\r\x1b");
    assert!(display(&vm.memdump_raw()).ends_with("\n\x1b\n>"));
    send(&mut vm, b"J 3000\rHELLO\r");
    assert!(display(&vm.memdump_raw()).ends_with(">J 3000\nH\n>ELLO\n?\n>"));
    send(&mut vm, b"M 3100 5A\r");
    assert_eq!(vm.memdump_raw()[0x3100], 0x5a);
    println!("{transcript}\nPASS: echo ran twice, then monitor modified RAM");
    println!("PASS: modify, dump, backspace, invalid input, jump/return twice, help and follow-up write");
}
