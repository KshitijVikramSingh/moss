use std::{sync::{Arc, Mutex}};

use crate::{bus::BusDevice, constants::{FRAME_HEIGHT, FRAME_WIDTH, INTVEC_HBLANK_IDX, INTVEC_VBLANK_IDX, SCANLINE_WIDTH, SCANOUT_ADDRESS, SCANOUT_CONTROL_REGISTER_ADDRESS, SCANOUT_HBLANKING_IRQ_REGISTER_ADDRESS, SCANOUT_LINE_REGISTER_ADDRESS, SCANOUT_SIZE, SCANOUT_STATUS_REGISTER_ADDRESS, VERTICAL_SCANLINE_COUNT}, memory::Memory};

pub trait ScanoutSignalProvider: Send + Sync {
    fn pixel_at(&self, x: u16, y: u16) -> Option<u8>;
}

pub struct Scanout {
    framebuffer: Vec<u8>,
    signal_provider: Arc<Mutex<dyn ScanoutSignalProvider + Send + Sync>>,
    beam_position: (u16, u16),
    v_blanking: bool,
    h_blanking: bool,
    memory: Memory,
}

impl Scanout {
    pub fn new(signal_provider: Arc<Mutex<dyn ScanoutSignalProvider + Send + Sync>>) -> Self {
        Scanout {
            framebuffer: vec![0; FRAME_WIDTH * FRAME_HEIGHT],
            signal_provider,
            beam_position: (0, 0),
            v_blanking: false,
            h_blanking: false,
            memory: Memory::new(SCANOUT_SIZE)
        }
    }

    fn update_status_register(&mut self) {
        let mut status: u8 = 0;
        if self.h_blanking {
            status |= 0x01; // Set HBLANK bit
        }
        if self.v_blanking {
            status |= 0x02; // Set VBLANK bit
        }
        if self.beam_position.0 < FRAME_WIDTH as u16 && self.beam_position.1 < FRAME_HEIGHT as u16 {
            status |= 0x04; // Set SCANOUT ACTIVE bit
        }
        self.memory.write_u8(SCANOUT_STATUS_REGISTER_ADDRESS - SCANOUT_ADDRESS, status);
    }

    fn update_scanout_line_register(&mut self) {
        self.memory.write_u16(SCANOUT_LINE_REGISTER_ADDRESS - SCANOUT_ADDRESS, self.beam_position.1 as u16);
    }

    pub fn tick(&mut self) -> Option<u8> {
        let control: u8 = self.memory.read_u8(SCANOUT_CONTROL_REGISTER_ADDRESS - SCANOUT_ADDRESS);
        // Scanout control register - Bit 0: Enable HBlanking IRQ, Bit 1: Enable VBlanking IRQ, Bit 2: Disable Scanout, Bit 3: Select Source (0: VDU, 1: PPU), Bits 4-7: Reserved

        let enable_hblanking_irq = control & 0x01 != 0;
        let enable_vblanking_irq = control & 0x02 != 0;
        let disable_scanout = control & 0x04 != 0;
        let source_select = (control >> 3) & 0x01;

        if disable_scanout {
            return None;
        }

        let hblank_irq: u8 = self.memory.read_u8(SCANOUT_HBLANKING_IRQ_REGISTER_ADDRESS - SCANOUT_ADDRESS);

        let (x, y) = self.beam_position;
        if x < FRAME_WIDTH as u16 && y < FRAME_HEIGHT as u16 {
            if let Ok(signal_provider) = self.signal_provider.lock() {
                if let Some(pixel) = signal_provider.pixel_at(x, y) {
                    self.framebuffer[y as usize * FRAME_WIDTH + x as usize] = pixel;
                }
            }
        }

        self.beam_position.0 += 1;
        let mut irq: Option<u8> = None;

        if self.beam_position.0 >= FRAME_WIDTH as u16 {
            if !self.h_blanking && enable_hblanking_irq && self.beam_position.1 == hblank_irq as u16 {
                irq = Some(INTVEC_HBLANK_IDX);
            }

            self.h_blanking = true;
        }

        if self.beam_position.0 >= SCANLINE_WIDTH as u16 {
            self.beam_position.0 = 0;
            self.beam_position.1 += 1;
            self.h_blanking = false;
        }

        if self.beam_position.1 >= FRAME_HEIGHT as u16 {
            if !self.v_blanking && enable_vblanking_irq {
                irq = Some(INTVEC_VBLANK_IDX);
            }

            self.v_blanking = true;
        }
        
        if self.beam_position.1 >= VERTICAL_SCANLINE_COUNT as u16 {
            self.beam_position.1 = 0;
            self.v_blanking = false;
        }

        self.update_status_register();
        self.update_scanout_line_register();

        if let Some(irq) = irq {
            return Some(irq);
        }
        None
    }
}

impl BusDevice for Scanout {
    fn read_u8(&mut self, address: u16) -> u8 {
        self.memory.read_u8(address)
    }

    fn write_u8(&mut self, address: u16, value: u8) {
        self.memory.write_u8(address, value);
    }

    fn tick(&mut self) -> Option<u8> {
        Scanout::tick(self)
    }

    fn get_framebuffer(&self) -> Option<&[u8]> {
        Some(&self.framebuffer)
    }
}
#[cfg(test)]
mod tests {
    use super::*;

    struct VisibleSignal;

    impl ScanoutSignalProvider for VisibleSignal {
        fn pixel_at(&self, x: u16, y: u16) -> Option<u8> {
            assert!(usize::from(x) < FRAME_WIDTH && usize::from(y) < FRAME_HEIGHT);
            Some(255)
        }
    }

    #[test]
    fn scanout_only_samples_the_visible_raster() {
        let mut scanout = Scanout::new(Arc::new(Mutex::new(VisibleSignal)));
        for _ in 0..SCANLINE_WIDTH * VERTICAL_SCANLINE_COUNT {
            scanout.tick();
        }
        assert_eq!(scanout.beam_position, (0, 0));
        assert!(scanout.framebuffer.iter().all(|&pixel| pixel == 255));
    }
}
