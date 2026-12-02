use std::ops::{RangeInclusive};

use crate::constants::ADDRESS_SPACE;

const PULLED_HIGH: u8 = 0xFF;

pub trait BusDevice: Send + Sync {
    fn read_u8(&mut self, address: u16) -> u8;
    fn write_u8(&mut self, address: u16, value: u8);
    fn tick(&mut self) -> Option<u8>;

    fn peek_u8(&mut self, address: u16) -> u8 {
        self.read_u8(address)
    }
    
    fn drain_audio(&mut self, _output: &mut Vec<i16>) {}

    fn get_framebuffer(&self) -> Option<&[u8]> {
        None
    }
}

pub struct BusDeviceInfo {
    pub name: String,
    pub address: RangeInclusive<u16>,
    pub read_enabled: bool,
    pub write_enabled: bool,
}

pub struct Bus {
    devices: Vec<(BusDeviceInfo, Box<dyn BusDevice>)>,
}

impl Bus {
    pub fn new() -> Self {
        Bus {
            devices: Vec::new(),
        }
    }

    pub fn reset(&mut self) {
        self.devices.clear();
    }

    pub fn get_device_mut(&mut self, name: &str) -> Option<&mut Box<dyn BusDevice>> {
        for (info, device) in &mut self.devices {
            if info.name == name {
                return Some(device);
            }
        }
        None
    }

    pub fn tick(&mut self, mut pending_interrupts: u8) -> u8 {
        for (_range, device) in &mut self.devices {
            if let Some(irq) = device.tick() {
                pending_interrupts |= 1 << irq;
            }
        }

        pending_interrupts
    }

    fn add_dev(&mut self, name: String, range: RangeInclusive<u16>, device: Box<dyn BusDevice>, read_enabled: bool, write_enabled: bool) {
        fn ranges_overlap(a: &RangeInclusive<u16>, b: &RangeInclusive<u16>) -> bool {
            !(a.end() < b.start() || a.start() > b.end())
        }

        if self.devices.iter().any(|(r, _)| ranges_overlap(&r.address, &range)) {
            panic!("Device range overlaps with existing device ranges: {:?}", range);
        }

        let device_info = BusDeviceInfo {
            name: name,
            address: range.clone(),
            read_enabled,
            write_enabled,
        };

        self.devices.push((device_info, device));
    }

    pub fn add_device(&mut self, name: String, start: u16, size: usize, device: Box<dyn BusDevice>, read_enabled: bool, write_enabled: bool) {
        let end = start as u32 + size as u32 - 1;
        if end >= ADDRESS_SPACE as u32 {
            panic!("Device {} range exceeds address space: {}..={}", name, start, end);
        }

        let range = start..=end as u16;
        self.add_dev(name, range, device, read_enabled, write_enabled);
    }

    pub fn read_u8(&mut self, address: u16) -> u8 {
        for (range, device) in &mut self.devices {
            if range.address.contains(&address) && range.read_enabled {
                return device.read_u8(address - *range.address.start());
            }
        }

        PULLED_HIGH
    }

    pub fn write_u8(&mut self, address: u16, value: u8) {
        for (range, device) in &mut self.devices {
            if range.address.contains(&address) {
                if !range.write_enabled { return; }
                device.write_u8(address - *range.address.start(), value);
                return;
            }
        }
    }

    pub fn read_u16(&mut self, address: u16) -> u16 {
        let hi = self.read_u8(address);
        let lo = self.read_u8(address.wrapping_add(1));
        u16::from_be_bytes([hi, lo])
    }

    pub fn write_u16(&mut self, address: u16, value: u16) {
        let [hi, lo] = value.to_be_bytes();
        self.write_u8(address, hi);
        self.write_u8(address.wrapping_add(1), lo);
    }

    pub fn peek(&mut self, address: u16) -> u8 {
        let Some((info, device)) = self.devices.iter_mut().find(|(info, _)| {
            info.read_enabled && info.address.contains(&address)
        }) else { return PULLED_HIGH; };
        device.peek_u8(address - info.address.start())
    }

    pub fn memdump_raw(&mut self) -> Vec<u8> {
        let mut dump = vec![PULLED_HIGH; ADDRESS_SPACE];
        for (range, device) in &mut self.devices {
            if !range.read_enabled { continue; }
            for addr in range.address.clone() {
                dump[addr as usize] = device.peek_u8(addr - *range.address.start());
            }
        }
        dump
    }

    pub fn memdump(&mut self) -> String {
        let mut output = String::new();
        let dump = self.memdump_raw();
        let mut skipping = false;
        
        for chunk_start in (0..dump.len()).step_by(32) {
            let chunk = &dump[chunk_start..chunk_start + 32.min(dump.len() - chunk_start)];
        
            if chunk.iter().all(|&b| b == 0) {
                if !skipping {
                    output.push_str("...\n");
                    skipping = true;
                }
                continue;
            }
        
            skipping = false;
            output.push_str(&format!("{:04X}: ", chunk_start));
        
            for (i, byte) in chunk.iter().enumerate() {
                output.push_str(&format!("{:02X} ", byte));
                if i == 15 {
                    output.push('\t'); // midpoint
                }
            }
            output.push('\n');
        }
    
        output
    }
}
