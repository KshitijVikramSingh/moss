use crate::{bus::BusDevice};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Memory {
    data: Vec<u8>,
}

impl Memory {
    pub fn new(size: usize) -> Self {
        Memory {
            data: vec![0; size],
        }
    }

    pub fn read_u8(&self, address: u16) -> u8 {
        self.data[address as usize]
    }

    pub fn write_u8(&mut self, address: u16, value: u8) {
        self.data[address as usize] = value;
    }

    pub fn read_u16(&self, address: u16) -> u16 {
        let hi = self.read_u8(address) as u16;
        let lo = self.read_u8(address + 1) as u16;
        (hi << 8) | lo
    }

    pub fn write_u16(&mut self, address: u16, value: u16) {
        self.write_u8(address, (value >> 8) as u8);
        self.write_u8(address + 1, (value & 0xFF) as u8);
    }
}

impl BusDevice for Memory {
    fn read_u8(&mut self, address: u16) -> u8 {
        Memory::read_u8(self, address)
    }

    fn write_u8(&mut self, address: u16, value: u8) {
        self.write_u8(address, value);
    }

    fn tick(&mut self) -> Option<u8> {
        None
    }
}