#[cfg(target_os = "macos")]
mod mac {
    use std::{ffi::c_void, ptr::NonNull};
    unsafe extern "C" {
        fn moss_audio_open(rate: u32) -> *mut c_void;
        fn moss_audio_push(out: *mut c_void, samples: *const i16, count: usize);
        fn moss_audio_close(out: *mut c_void);
    }
    #[derive(Default)]
    pub struct Output {
        queue: Option<NonNull<c_void>>,
        failed: bool,
    }
    impl Output {
        pub fn play(&mut self, samples: &[i16]) {
            if self.queue.is_none() && !self.failed && samples.iter().any(|&s| s != 0) {
                self.queue = NonNull::new(unsafe { moss_audio_open(moss::SAMPLE_RATE) });
                self.failed = self.queue.is_none();
                if self.failed { eprintln!("0xM0SS could not open the audio output"); }
            }
            if let Some(queue) = self.queue {
                unsafe { moss_audio_push(queue.as_ptr(), samples.as_ptr(), samples.len()); }
            }
        }
    }
    impl Drop for Output {
        fn drop(&mut self) {
            if let Some(queue) = self.queue { unsafe { moss_audio_close(queue.as_ptr()); } }
        }
    }
}
#[cfg(target_os = "macos")]
pub use mac::Output;

#[cfg(not(target_os = "macos"))]
#[derive(Default)]
pub struct Output;
#[cfg(not(target_os = "macos"))]
impl Output { pub fn play(&mut self, _: &[i16]) {} }
