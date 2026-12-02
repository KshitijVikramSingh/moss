// Run the shipped guest on the real bus, sampling the sound it sends to the host.
use moss::{MACHINE_HZ, MOSS16};

#[test]
fn snake_articulates_steps_and_food_on_vblank() {
    let disk = include_bytes!("../disks/mossmon/programs/snake.mdsk");
    let size = 12 + u16::from_be_bytes([disk[10], disk[11]]) as usize;
    let mut vm = MOSS16::new();
    vm.init();
    let monitor = include_bytes!("../disks/mossmon/mossmon.mdsk");
    let monitor_size = 12 + u16::from_be_bytes([monitor[10], monitor[11]]) as usize;
    vm.load_program(&monitor[..monitor_size]).unwrap();
    vm.load_program(&disk[..size]).unwrap();
    let mut pcm = Vec::new();
    let mut previous = 0;
    let mut notes = Vec::new();
    for frame in 1..=37 {
        for _ in 0..MACHINE_HZ / 60 { vm.tick(); }
        if frame == 3 {
            // Check the opening snake on scanout. A blank ROM glyph can
            // still occupy a VDU cell and participate in collisions.
            let pixels = vm.get_framebuffer();
            let body = [0, 0, 0x38, 0x44, 0x44, 0x44, 0x38, 0];
            let head = [0x38, 0x44, 0x5c, 0x54, 0x5c, 0x40, 0x38, 0];
            for (cell_x, glyph) in [(13, body), (14, body), (15, head)] {
                for y in 0..8 {
                    let row = (15 * 8 + y) * 240 + cell_x * 8;
                    for x in 0..8 {
                        let lit = glyph[y] & (0x80 >> x) != 0;
                        assert_eq!(pixels[row + x] != 0, lit);
                    }
                }
            }
        }
        pcm.clear();
        vm.drain_audio(&mut pcm);
        assert_eq!(pcm.len(), 800);
        let ram = vm.memdump_raw();
        let gate = ram[0xd012];
        if gate != previous {
            notes.push((frame, gate, u16::from_be_bytes([ram[0xd010], ram[0xd011]])));
        }
        if gate != 0 {
            assert!(pcm.iter().any(|&s| s != 0));
        }
        if gate == 0 && previous == 0 {
            assert!(pcm.iter().all(|&s| s == 0), "sound leaked into rest at frame {frame}");
        }
        previous = gate;
    }
    assert_eq!(notes, [(9,1,14373),(10,0,14373),(18,1,14373),(19,0,14373),
        (27,1,14373),(28,0,14373),(36,1,3593),(37,0,3593)]);
}
