use crate::bus::BusDevice;
use crate::constants::{KEY_DATA_PIN_OFFSET, KEY_STATUS_PIN_OFFSET,KEY_RX_BUFFER_SIZE, KEY_READY, KEY_OVERFLOW};

use std::{collections::VecDeque, sync::{Arc, Mutex}};

#[derive(Clone)]
pub struct KeyboardDevice {
    rx_buffer: VecDeque<u8>,
    rx_overflow: bool,
}

impl KeyboardDevice {
    pub fn new() -> Self {
        Self {
            rx_buffer: VecDeque::with_capacity(KEY_RX_BUFFER_SIZE),
            rx_overflow: false,
        }
    }

    pub fn receive_byte(&mut self, byte: u8) {
        if self.rx_buffer.len() >= KEY_RX_BUFFER_SIZE {
            self.rx_overflow = true;
            self.rx_buffer.clear();
            self.rx_buffer.push_back(0xff); // Lost transitions invalidate held-key state.
        }
        self.rx_buffer.push_back(byte);
    }

    fn consume_rx_byte(&mut self) -> u8 {
        self.rx_buffer.pop_front().unwrap_or(0x00)
    }

    fn peek_rx_byte(&self) -> u8 {
        self.rx_buffer.front().copied().unwrap_or(0x00)
    }

    fn read_status(&self) -> u8 {
        let mut status = 0;
        if !self.rx_buffer.is_empty() {
            status |= KEY_READY;
        }
        if self.rx_overflow {
            status |= KEY_OVERFLOW;
        }
        status
    }
}

impl BusDevice for KeyboardDevice {
    fn read_u8(&mut self, addr: u16) -> u8 {
        match addr {
            KEY_DATA_PIN_OFFSET => {
                let byte = self.consume_rx_byte();
                byte
            },
            KEY_STATUS_PIN_OFFSET => self.read_status(),
            _ => 0x00,
        }
    }

    fn peek_u8(&mut self, address: u16) -> u8 {
        if address == KEY_DATA_PIN_OFFSET { return self.peek_rx_byte(); }
        self.read_u8(address)
    }

    fn write_u8(&mut self, _addr: u16, _value: u8) {}

    fn tick(&mut self) -> Option<u8> {
        None
    }
}

impl BusDevice for Arc<Mutex<KeyboardDevice>> {
    fn read_u8(&mut self, addr: u16) -> u8 {
        self.lock().unwrap().read_u8(addr)
    }

    fn peek_u8(&mut self, addr: u16) -> u8 {
        self.lock().unwrap().peek_u8(addr)
    }

    fn write_u8(&mut self, addr: u16, val: u8) {
        self.lock().unwrap().write_u8(addr, val)
    }

    fn tick(&mut self) -> Option<u8> {
        self.lock().unwrap().tick()
    }
}