/// MEMORY CONSTANTS
pub const MEMORY_BANK_SIZE_8K: usize = 8_192; // 8 KiB
pub const MEMORY_BANK_SIZE_4K: usize = 4_096; // 4 KiB
pub const MEMORY_BANK_SIZE_2K: usize = 2_048; // 2 KiB
pub const MEMORY_BANK_SIZE_1K: usize = 1_024; // 1 KiB

pub const ADDRESS_SPACE: usize = 65_536; // 64 KiB 

/// CPU CONSTANTS
pub const STACK_START: u16 = 0x7FFE; // Stack starts at 0x7FFE, grows downwards
pub const STACK_END: u16 = 0x7000; // Stack ends at 0x7000, 4096 bytes total
pub const CPU_STATE_SIZE: u16 = 18; // Return address + compf + interrupt_enabled + 7 registers

pub const IVT_START: u16 = 0xFFF0; // Interrupt vector table starts at 0xFFF0

pub const INTVEC_SYS: u16 = 0xFFF0; // System interrupt vector
pub const INTVEC_SYS_IDX: u8 = ((INTVEC_SYS - IVT_START) / 2) as u8;

pub const INTVEC_HBLANK: u16 = 0xFFF2; // Horizontal blank interrupt vector
pub const INTVEC_HBLANK_IDX: u8 = ((INTVEC_HBLANK - IVT_START) / 2) as u8;
pub const INTVEC_VBLANK: u16 = 0xFFF4; // Vertical blank interrupt vector
pub const INTVEC_VBLANK_IDX: u8 = ((INTVEC_VBLANK - IVT_START) / 2) as u8;

pub const INTVEC_PANIC: u16 = 0xFFF8; // Panic interrupt vector
pub const INTVEC_PANIC_IDX: u8 = ((INTVEC_PANIC - IVT_START) / 2) as u8;
pub const INTVEC_TRAP: u16 = 0xFFFE; // Trap interrupt vector
pub const INTVEC_TRAP_IDX: u8 = ((INTVEC_TRAP - IVT_START) / 2) as u8;

pub const PANIC_SOFTINT: u8 = 0x00; // Soft interrupt for panic
pub const PANIC_BREAK: u8 = 0x01; // Breakpoint panic
pub const PANIC_ILLEGAL: u8 = 0x02; // Illegal instruction panic
pub const PANIC_STACK: u8 = 0x03; // Stack overflow panic
pub const PANIC_MEM: u8 = 0x04; // Memory access violation panic
pub const PANIC_OOM: u8 = 0x05; // Out of memory panic
pub const PANIC_INTR: u8 = 0x06; // Interrupt panic
pub const PANIC_SYS: u8 = 0x07; // System call panic

// CPU register roles. Guest programs define their own calling conventions.
pub const REGISTER_COUNT: usize = 16; // Total number of registers in the CPU
pub const REGISTER_RETURN_ADDRESS: u8 = 1; // Interrupt argument or fault code (R1)
pub const REGISTER_STACK_POINTER: u8 = 7; // Register index for stack pointer (R7)
pub const REGISTER_FRAME_POINTER: u8 = 6; // Register index for frame pointer (R6)
pub const REGISTER_MEMORY_OPERAND: u8 = 14; // Register index for memory transfer data (R14)
pub const REGISTER_ZERO: u8 = 15; // Register index for zero register (R15)

/// DISPLAY CONSTANTS
pub const FRAME_WIDTH: usize = 240; // Width of the display in pixels
pub const FRAME_HEIGHT: usize = 240; // Height of the display in pixels
pub const VERTICAL_SCANLINE_COUNT: usize = 262; // Total number of scanlines in a frame (including blanking) - mimics NTSC
pub const SCANLINE_WIDTH: usize = 256; // Total number of pixels in a horizontal scanline (including blanking)
pub const TILE_MAP_WIDTH: usize = 256; // Width of the tile map in pixels
pub const TILE_MAP_HEIGHT: usize = 256; // Height of the tile map in pixels
pub const FRAME_DURATION_CPU_CYCLES: usize = VERTICAL_SCANLINE_COUNT * SCANLINE_WIDTH; // Total CPU cycles per frame (NTSC timing)
pub const MACHINE_HZ: u32 = FRAME_DURATION_CPU_CYCLES as u32 * 60;
pub const TERMINAL_MODE_CHAR_WIDTH: usize = 8; // Width of a character cell in terminal mode (in pixels)
pub const TERMINAL_MODE_CHAR_HEIGHT: usize = 8; // Height of a character cell in terminal mode (in pixels)
pub const TERMINAL_MODE_H_CHAR_COUNT: usize = TILE_MAP_WIDTH / TERMINAL_MODE_CHAR_WIDTH; // Number of horizontal characters in terminal mode
pub const TERMINAL_MODE_V_CHAR_COUNT: usize = TILE_MAP_HEIGHT / TERMINAL_MODE_CHAR_HEIGHT; // Number of vertical characters in terminal mode
pub const TERMINAL_MODE_CURSOR_BLINK_RATE: usize = 10_00_000; // Number of ticks before the cursor blinks in terminal mode

pub const VDU_ADDRESS: u16 = 0x8000; // VDU starts at 0x8000
pub const VDU_SCREEN_MAP_ADDRESS: u16 = VDU_ADDRESS; // Terminal screen map starts at 0x8000
pub const VDU_SCREEN_MAP_SIZE: u16 = TERMINAL_MODE_H_CHAR_COUNT as u16 * TERMINAL_MODE_V_CHAR_COUNT as u16; // Size of the terminal screen map (in bytes)
// Terminal screen map - 32x32 characters, each character is 1 byte (ASCII character)
pub const VDU_FLAGS_REGISTER_ADDRESS: u16 = VDU_SCREEN_MAP_ADDRESS + VDU_SCREEN_MAP_SIZE; // Terminal flags register mapped to 0x8400
// VDU_TERMINAL_FLAGS - Bit 0: Terminal enabled, Bit 1: Cursor enabled, Bit 2: Blinking cursor
pub const VDU_CURSOR_REGISTER_ADDRESS: u16 = VDU_FLAGS_REGISTER_ADDRESS + 1; // Terminal cursor address register mapped to 0x8401

pub const SCANOUT_ADDRESS: u16 = 0x9000; // Scanout starts at 0x9000
pub const SCANOUT_CONTROL_REGISTER_ADDRESS: u16 = SCANOUT_ADDRESS; // Scanout control register address
// Scanout control register - Bit 0: Enable HBlanking IRQ, Bit 1: Enable VBlanking IRQ, Bit 2: Disable Scanout, Bit 3: Select Source (0: VDU, 1: PPU), Bits 4-7: Reserved
pub const SCANOUT_HBLANKING_IRQ_REGISTER_ADDRESS: u16 = 0x9001; // Scanout HBlanking IRQ register address
pub const SCANOUT_STATUS_REGISTER_ADDRESS: u16 = 0x9002; // Scanout status register address
// Scanout status register - Bit 0: HBlanking active, Bit 1: VBlanking active, Bit 2: Scanout active, Bits 3-7: Reserved
pub const SCANOUT_LINE_REGISTER_ADDRESS: u16 = 0x9004; // Scanout line register address
pub const SCANOUT_SIZE: usize = 0x0008; // Size of the scanout memory region (8 bytes for control, status, and line registers)


// UART DEVICE CONSTANTS
pub const UART_DEVICE_ADDRESS: u16 = 0xD000; // UART device starts at 0xD000
pub const UART1_DEVICE_ADDRESS: u16 = 0xD008;
pub const UART_DATA_PIN_OFFSET: u16 = 0x00; // UART data register offset
pub const UART_STATUS_PIN_OFFSET: u16 = 0x01; // UART status register offset
pub const UART_CTRL_PIN_OFFSET: u16 = 0x02; // UART control register offset
pub const UART_DEVICE_SIZE: usize = 3; // Size of the UART device memory region (3 bytes for data, status, and control registers)

pub const UART_RX_READY: u8 = 0x01;
pub const UART_TX_READY: u8 = 0x02;
pub const UART_RX_OVERFLOW: u8 = 0x04;

pub const UART_RX_BUFFER_SIZE: usize = 16;
pub const UART_TX_BUFFER_SIZE: usize = 1;

// KEYBOARD DEVICE CONSTANTS
pub const KEYBOARD_DEVICE_ADDRESS: u16 = 0xD003; // Keyboard device starts at 0xD003

pub const KEY_DATA_PIN_OFFSET: u16 = 0x00;
pub const KEY_STATUS_PIN_OFFSET: u16 = 0x01;

pub const KEYBOARD_DEVICE_SIZE: usize = 2;
pub const KEY_RX_BUFFER_SIZE: usize = 8;

pub const KEY_READY: u8 = 0b0000_0001;
pub const KEY_OVERFLOW: u8 = 0b0000_0010;