// Host-side read-only drive on the far end of the UART.
use moss::MOSS16;
use std::collections::VecDeque;

pub const SECTOR_BYTES: usize = 256;

#[derive(Default)]
pub struct SerialDrive {
    pub connected: bool,
    medium: Option<Vec<u8>>,
    // Studio can inspect recent bytes transmitted without a drive attached.
    observed_tx: VecDeque<u8>,
    request: Vec<u8>,
    reply: VecDeque<u8>,
}

impl SerialDrive {
    pub fn reset_link(&mut self) {
        self.observed_tx.clear();
        self.request.clear();
        self.reply.clear();
    }

    pub fn insert(&mut self, image: Vec<u8>) -> Result<(), &'static str> {
        if image.is_empty() || image.len() % SECTOR_BYTES != 0 || image.len() > 65536 * SECTOR_BYTES {
            return Err("expected 1 to 65536 whole 256-byte sectors");
        }
        self.medium = Some(image);
        Ok(())
    }

    pub fn eject(&mut self) {
        self.medium = None;
    }

    pub fn read_tx(&mut self, vm: &mut MOSS16) -> Option<u8> {
        self.observed_tx.pop_front().or_else(|| vm.uart_receive())
    }

    pub fn tick(&mut self, vm: &mut MOSS16) {
        if self.connected {
            if self.reply.is_empty() {
                if let Some(byte) = vm.uart_receive() {
                    self.receive(byte);
                }
            }
            if !self.reply.is_empty() {
                vm.fill_uart(&mut self.reply);
            }
        } else if let Some(byte) = vm.uart_receive() {
            if self.observed_tx.len() == 4096 {
                self.observed_tx.pop_front();
            }
            self.observed_tx.push_back(byte);
        }
    }

    fn receive(&mut self, byte: u8) {
        if self.request.is_empty() && byte != b'R' {
            self.reply.push_back(3);
            return;
        }
        self.request.push(byte);
        if self.request.len() == 3 {
            let sector = u16::from_be_bytes([self.request[1], self.request[2]]) as usize;
            self.request.clear();
            let start = sector * SECTOR_BYTES;
            match &self.medium {
                None => self.reply.push_back(1),
                Some(bytes) => match bytes.get(start..start + SECTOR_BYTES) {
                    None => self.reply.push_back(2),
                    Some(data) => {
                        self.reply.push_back(0);
                        self.reply.extend(data);
                    }
                }
            }
        }
    }
}
