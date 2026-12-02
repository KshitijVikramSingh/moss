use crate::bus::BusDevice;
use crate::constants::MACHINE_HZ;

pub const SAMPLE_RATE: u32 = 48_000;
pub const ADDRESS: u16 = 0xD010;

#[derive(Default)]
pub struct Beeper {
    period: u16,
    remaining: u16,
    high: bool,
    enabled: bool,
    sample_clock: u32,
    samples: Vec<i16>,
}

impl BusDevice for Beeper {
    fn read_u8(&mut self, offset: u16) -> u8 {
        match offset {
            0 => self.period.to_be_bytes()[0],
            1 => self.period.to_be_bytes()[1],
            2 => self.enabled as u8,
            _ => 0,
        }
    }

    fn write_u8(&mut self, offset: u16, value: u8) {
        match offset {
            0 => self.period = (u16::from(value) << 8) | (self.period & 0xff),
            1 => self.period = (self.period & 0xff00) | u16::from(value),
            2 => {
                let enable = value & 1 != 0;
                if enable && !self.enabled {
                    self.high = true;
                    self.remaining = self.period;
                }
                self.enabled = enable;
            }
            _ => {}
        }
    }

    fn tick(&mut self) -> Option<u8> {
        let mut sample = 0;
        if self.enabled && self.period != 0 {
            if self.remaining == 0 {
                self.high = !self.high;
                self.remaining = self.period;
            }
            sample = if self.high { 3500 } else { -3500 };
            self.remaining -= 1;
        }
        self.sample_clock += SAMPLE_RATE;
        if self.sample_clock >= MACHINE_HZ {
            self.sample_clock -= MACHINE_HZ;
            // Bound backlog for embedders that never request audio.
            if self.samples.len() < SAMPLE_RATE as usize / 10 {
                self.samples.push(sample);
            }
        }
        None
    }

    fn drain_audio(&mut self, output: &mut Vec<i16>) {
        output.append(&mut self.samples);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gate_and_period_follow_machine_time() {
        let mut b = Beeper::default();
        b.write_u8(0, 0x3e);
        b.write_u8(1, 0xe1); // 16097 ticks per half-wave, about 125 Hz
        b.write_u8(2, 1);
        for _ in 0..MACHINE_HZ / 60 { b.tick(); }
        assert_eq!(b.samples.len(), 800);
        assert_eq!(b.samples.windows(2).filter(|s| s[0] != s[1]).count(), 4);
        b.samples.clear();
        b.write_u8(2, 0);
        for _ in 0..MACHINE_HZ / 60 { b.tick(); }
        assert_eq!(b.samples, vec![0; 800]);
    }
}
