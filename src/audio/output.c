#include <AudioToolbox/AudioToolbox.h>
#include <stdatomic.h>
#include <stdlib.h>
#include <string.h>

enum { BLOCK = 480, CAPACITY = 4096 };
typedef struct {
    AudioQueueRef queue;
    _Atomic unsigned read, write;
    int16_t ring[CAPACITY];
} Output;

// The callback consumes guest-generated PCM. Missing samples are silence.
static void refill(void *user, AudioQueueRef queue, AudioQueueBufferRef buffer) {
    Output *out = user;
    unsigned read = atomic_load(&out->read);
    unsigned available = atomic_load(&out->write) - read;
    unsigned count = available < BLOCK ? available : BLOCK;
    int16_t *samples = buffer->mAudioData;
    for (unsigned i = 0; i < count; i++) samples[i] = out->ring[(read + i) % CAPACITY];
    atomic_store(&out->read, read + count);
    memset(samples + count, 0, (BLOCK - count) * sizeof(*samples));
    buffer->mAudioDataByteSize = BLOCK * sizeof(*samples);
    AudioQueueEnqueueBuffer(queue, buffer, 0, NULL);
}

void moss_audio_close(Output *out) {
    if (out->queue) AudioQueueDispose(out->queue, true);
    free(out);
}

Output *moss_audio_open(unsigned rate) {
    Output *out = calloc(1, sizeof(*out));
    if (!out) return NULL;
    AudioStreamBasicDescription format = {
        .mSampleRate = rate, .mFormatID = kAudioFormatLinearPCM,
        .mFormatFlags = kLinearPCMFormatFlagIsSignedInteger | kLinearPCMFormatFlagIsPacked,
        .mBytesPerPacket = 2, .mFramesPerPacket = 1, .mBytesPerFrame = 2,
        .mChannelsPerFrame = 1, .mBitsPerChannel = 16
    };
    if (AudioQueueNewOutput(&format, refill, out, NULL, NULL, 0, &out->queue)) goto fail;
    for (unsigned i = 0; i < 2; i++) {
        AudioQueueBufferRef buffer;
        if (AudioQueueAllocateBuffer(out->queue, BLOCK * 2, &buffer)) goto fail;
        refill(out, out->queue, buffer);
    }
    if (AudioQueueStart(out->queue, NULL)) goto fail;
    return out;
fail:
    moss_audio_close(out);
    return NULL;
}

void moss_audio_push(Output *out, const int16_t *samples, size_t count) {
    unsigned write = atomic_load(&out->write);
    unsigned space = CAPACITY - (write - atomic_load(&out->read));
    if (count > space) count = space;
    for (size_t i = 0; i < count; i++) out->ring[(write + i) % CAPACITY] = samples[i];
    atomic_store(&out->write, write + (unsigned)count);
}
