use crate::{bus::BusDevice, constants::{UART_CTRL_PIN_OFFSET, UART_DATA_PIN_OFFSET, UART_RX_BUFFER_SIZE, UART_RX_OVERFLOW, UART_RX_READY, UART_STATUS_PIN_OFFSET, UART_TX_BUFFER_SIZE, UART_TX_READY}};
use std::{collections::VecDeque, sync::{Arc, Mutex}};

#[derive(Clone)]
pub struct UARTDevice {
    rx_buffer: VecDeque<u8>,
    tx_buffer: VecDeque<u8>,
    rx_overflow: bool,
}

impl UARTDevice {
    pub fn new() -> Self {
        Self {
            rx_buffer: VecDeque::with_capacity(UART_RX_BUFFER_SIZE),
            tx_buffer: VecDeque::with_capacity(UART_TX_BUFFER_SIZE),
            rx_overflow: false,
        }
    }

    pub fn receive_byte(&mut self, byte: u8) {
        if self.rx_buffer.len() >= UART_RX_BUFFER_SIZE {
            self.rx_overflow = true;
        } else {
            self.rx_buffer.push_back(byte);
        }
    }

    pub fn fill_rx(&mut self, pending: &mut VecDeque<u8>) {
        let count = pending.len().min(UART_RX_BUFFER_SIZE - self.rx_buffer.len());
        self.rx_buffer.extend(pending.drain(..count));
    }

    pub fn consume_tx_byte(&mut self) -> Option<u8> {
        self.tx_buffer.pop_front()
    }

    fn read_status(&self) -> u8 {
        let mut status = 0;
        if !self.rx_buffer.is_empty() {
            status |= UART_RX_READY;
        }
        if self.tx_buffer.len() < UART_TX_BUFFER_SIZE {
            status |= UART_TX_READY;
        }
        if self.rx_overflow {
            status |= UART_RX_OVERFLOW;
        }
        status
    }
}

impl BusDevice for UARTDevice {
    fn read_u8(&mut self, address: u16) -> u8 {
        if address == UART_DATA_PIN_OFFSET {
            return self.rx_buffer.pop_front().unwrap_or(0);
        }
        self.peek_u8(address)
    }

    fn peek_u8(&mut self, address: u16) -> u8 {
        match address {
            UART_DATA_PIN_OFFSET => self.rx_buffer.front().copied().unwrap_or(0),
            UART_STATUS_PIN_OFFSET => self.read_status(),
            UART_CTRL_PIN_OFFSET => 0,
            _ => 0,
        }
    }

    fn write_u8(&mut self, address: u16, value: u8) {
        match address {
            0x00 => {
                // UART_DATA: Write byte to TX buffer if space available
                if self.tx_buffer.len() < UART_TX_BUFFER_SIZE {
                    self.tx_buffer.push_back(value);
                }
            }
            0x01 => {
                // UART_STATUS: allow clearing overflow flag
                if value & 0x04 == 0 {
                    self.rx_overflow = false;
                }
            }
            0x02 => {
                // UART_CTRL: stub
            }
            _ => {}
        }
    }

    fn tick(&mut self) -> Option<u8> {
        None
    }
}


impl BusDevice for Arc<Mutex<UARTDevice>> {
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