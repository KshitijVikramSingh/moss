use std::sync::{Arc, Mutex};

use crate::{bus::BusDevice, constants::{MEMORY_BANK_SIZE_2K, TERMINAL_MODE_CHAR_HEIGHT, TERMINAL_MODE_CHAR_WIDTH, TERMINAL_MODE_CURSOR_BLINK_RATE, TERMINAL_MODE_H_CHAR_COUNT, TERMINAL_MODE_V_CHAR_COUNT, VDU_ADDRESS, VDU_CURSOR_REGISTER_ADDRESS, VDU_FLAGS_REGISTER_ADDRESS, VDU_SCREEN_MAP_ADDRESS, VDU_SCREEN_MAP_SIZE}, memory::Memory, scanout::ScanoutSignalProvider, vdu::char::CHAR_ROM};

mod char;

#[derive(Clone)]
pub struct VDU {
    memory: Memory,
    font_memory: Memory,
    blink_counter: usize,
    blink_on: bool
}

impl VDU {
    pub fn new() -> Self {
        let mut vdu = VDU {
            memory: Memory::new(MEMORY_BANK_SIZE_2K),
            font_memory: Memory::new(MEMORY_BANK_SIZE_2K),
            blink_counter: 0,
            blink_on: false
        };

        vdu.load_font(&CHAR_ROM);
        vdu
    }

    fn load_font(&mut self, font_data: &[u8]) {
        for (index, byte) in font_data.iter().enumerate() {
            self.font_memory.write_u8(index as u16, *byte);
        }

        // Initialize the screen map with empty characters
        for i in 0..VDU_SCREEN_MAP_SIZE {
            self.memory.write_u8(VDU_SCREEN_MAP_ADDRESS - VDU_ADDRESS + i as u16, 0x20); // ASCII space character
        }

        // Initialize the cursor position to the top-left corner
        self.memory.write_u16(VDU_CURSOR_REGISTER_ADDRESS - VDU_ADDRESS, 0x0000); // Cursor at (0, 0)
        // Initialize the flags register to enable terminal mode and cursor visibility
        self.memory.write_u8(VDU_FLAGS_REGISTER_ADDRESS - VDU_ADDRESS, 0x07); // Enable terminal mode and cursor visibility
    }

    pub fn tick(&mut self) {
        let flags = self.memory.read_u8(VDU_FLAGS_REGISTER_ADDRESS - VDU_ADDRESS);
        let cursor_blinking = flags & 0x04 != 0;

        if cursor_blinking {
            self.blink_counter = (self.blink_counter + 1) % TERMINAL_MODE_CURSOR_BLINK_RATE;
            if self.blink_counter == 0 {
                self.blink_on = !self.blink_on;
            }
        } else {
            self.blink_on = true;
        }
    }
}

impl BusDevice for VDU {
    fn read_u8(&mut self, address: u16) -> u8 {
        self.memory.read_u8(address)
    }

    fn write_u8(&mut self, address: u16, value: u8) {
        self.memory.write_u8(address, value);
    }

    fn tick(&mut self) -> Option<u8> {
        self.tick();
        None
    }
}

impl BusDevice for Arc<Mutex<VDU>> {
    fn read_u8(&mut self, addr: u16) -> u8 {
        self.lock().unwrap().read_u8(addr)
    }

    fn write_u8(&mut self, addr: u16, val: u8) {
        self.lock().unwrap().write_u8(addr, val)
    }

    fn tick(&mut self) -> Option<u8> {
        self.lock().unwrap().tick();
        None
    }
}

impl ScanoutSignalProvider for VDU {
    fn pixel_at(&self, x: u16, y: u16) -> Option<u8> {
        let flags = self.memory.read_u8(VDU_FLAGS_REGISTER_ADDRESS - VDU_ADDRESS);
        let cursor = self.memory.read_u16(VDU_CURSOR_REGISTER_ADDRESS - VDU_ADDRESS);

        let terminal_enabled = flags & 0x01 != 0; // Check if terminal is enabled

        if !terminal_enabled {
            return None; // Terminal mode is not enabled
        }

        // 1. Compute character cell X/Y
        let cell_x = x / TERMINAL_MODE_CHAR_WIDTH as u16;
        let cell_y = y / TERMINAL_MODE_CHAR_HEIGHT as u16;

        if cell_x >= TERMINAL_MODE_H_CHAR_COUNT as u16 || cell_y >= TERMINAL_MODE_V_CHAR_COUNT as u16 {
            return None; // Out of bounds
        }

        // 2. Index into screen map (char index)
        let char_index = cell_y * TERMINAL_MODE_H_CHAR_COUNT as u16 + cell_x;
        let cursor_enabled = flags & 0x02 != 0;

        let cursor_x = (cursor >> 8) as u16;
        let cursor_y = (cursor & 0xFF) as u16;

        let char_code = self.memory.read_u8(VDU_SCREEN_MAP_ADDRESS - VDU_ADDRESS + char_index);

        let glyph_row = y % TERMINAL_MODE_CHAR_HEIGHT as u16;
        let mut glyph_byte = self.font_memory.read_u8((char_code as u16) * 8 + glyph_row);

        // Cursor override (render-time only)
        if cursor_enabled && self.blink_on {
            if cursor_x == cell_x && cursor_y == cell_y {
                // Invert the row (XOR)
                glyph_byte ^= 0xFF;
            }
        }

        let bit_index = 7 - (x % 8);
        let pixel = (glyph_byte >> bit_index) & 0x01;

        Some(pixel * 255)
    }
}