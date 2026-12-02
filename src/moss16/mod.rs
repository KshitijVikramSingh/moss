mod mossvm;
mod snapshot;

use mossvm::MOSSVM;

pub struct MOSS16 {
    vm: MOSSVM,
}

impl MOSS16 {
    pub fn new() -> Self {
        Self { vm: MOSSVM::new() }
    }

    pub fn install_rom(&mut self, image: &[u8]) -> Result<(), &'static str> {
        self.vm.install_rom(image)
    }

    pub fn init(&mut self) {
        self.vm.init();
    }

    pub fn uart_send(&mut self, data: u8) {
        self.vm.uart_receive(0, data);
    }

    pub fn uart_receive(&mut self) -> Option<u8> {
        self.vm.uart_consume(0)
    }

    pub fn uart1_send(&mut self, data: u8) {
        self.vm.uart_receive(1, data);
    }

    pub fn uart1_receive(&mut self) -> Option<u8> {
        self.vm.uart_consume(1)
    }

    pub fn keyboard_send(&mut self, byte: u8) {
        self.vm.receive_keyboard_byte(byte);
    }

    pub fn drain_audio(&mut self, output: &mut Vec<i16>) { self.vm.drain_audio(output); }

    pub fn get_framebuffer(&mut self) -> Vec<u8> {
        self.vm.get_framebuffer()
    }

    pub fn memdump(&mut self) -> String {
        self.vm.memdump()
    }

    pub fn memdump_raw(&mut self) -> Vec<u8> {
        self.vm.memdump_raw()
    }

    pub fn load_program(&mut self, program: &[u8]) -> Result<(), &'static str> {
        self.vm.load_program(program, false)
    }

    pub fn reset_and_load(&mut self, program: &[u8]) -> Result<(), &'static str> {
        self.vm.load_program(program, true)
    }

    pub fn tick(&mut self) {
        self.vm.tick();
    }

    pub fn fill_uart(&mut self, pending: &mut std::collections::VecDeque<u8>) {
        self.vm.fill_uart(0, pending)
    }

    pub fn fill_terminal(&mut self, pending: &mut std::collections::VecDeque<u8>) {
        self.vm.fill_uart(1, pending)
    }

    pub fn pc(&self) -> u16 { self.vm.pc() }

    pub fn inspect(&mut self, watch: Option<u16>) -> String { self.vm.inspect(watch) }

    pub fn reset(&mut self) {
        self.vm.reset();
    }
}
