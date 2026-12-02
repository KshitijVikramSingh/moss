import { Socket } from 'net';
import { spawn } from 'node:child_process';
import { type WebContents } from 'electron';

let memoryAccumulator = Buffer.alloc(0);

const connectIndex = process.argv.indexOf('--connect');
const attachPath = connectIndex >= 0 ? process.argv[connectIndex + 1] : undefined;
if (connectIndex >= 0 && !attachPath) throw new Error('--connect requires a socket path');

const WIDTH = 240;
const HEIGHT = 240;
const BYTES_PER_PIXEL = 4;
const FRAMEBUFFER_SIZE = WIDTH * HEIGHT;
const EXPECTED_FRAME_SIZE = FRAMEBUFFER_SIZE;

enum PacketType {
	TEXT = 0x01,
	FRAME = 0x02,
	MEMORY = 0x03,
	SNAPSHOT = 0x04,
	UART = 0x05,
	TERMINAL = 0x06,
}

function decodeRgb332Frame(buffer: Buffer): Uint8ClampedArray {
	if (buffer.length !== EXPECTED_FRAME_SIZE) {
		throw new Error(`Expected frame size ${EXPECTED_FRAME_SIZE}, got ${buffer.length}`);
	}

	const frame = buffer.subarray(0, FRAMEBUFFER_SIZE);
	const pixels = new Uint8ClampedArray(FRAMEBUFFER_SIZE * BYTES_PER_PIXEL);

	for (let i = 0; i < frame.length; i++) {
		const byte = frame[i];
		const r = (((byte >> 5) & 0x07) * 255) / 7;
		const g = (((byte >> 2) & 0x07) * 255) / 7;
		const b = ((byte & 0x03) * 255) / 3;
		const idx = i * BYTES_PER_PIXEL;
		pixels[idx] = r | 0;
		pixels[idx + 1] = g | 0;
		pixels[idx + 2] = b | 0;
		pixels[idx + 3] = 255;
	}

	return pixels;
}

function handleFrame(buffer: Buffer<ArrayBuffer>, screen: WebContents): Buffer<ArrayBuffer> {
	const len = buffer.readUInt16BE(1);
	const frameBuf = buffer.slice(3, 3 + len);

	const pixels = decodeRgb332Frame(frameBuf);
	if (!screen.isDestroyed()) screen.send('frame:rgba', { width: WIDTH, height: HEIGHT, pixels: pixels.buffer });

	buffer = buffer.slice(3 + len);
	return buffer;
}

function handleMemory(
	buffer: Buffer<ArrayBuffer>,
	publish: Publish
): Buffer<ArrayBuffer> {
	const len = buffer.readUInt16BE(1);
	const chunk = buffer.slice(3, 3 + len);

	memoryAccumulator = Buffer.concat([memoryAccumulator, chunk]);

	if (memoryAccumulator.length === 65536) {
		publish('memory:data', new Uint8Array(memoryAccumulator));
		memoryAccumulator = Buffer.alloc(0);
	}

	buffer = buffer.slice(3 + len);
	return buffer;
}

type Publish = (channel: string, payload: unknown) => void;

export default function initializeMossConnection(screen: WebContents, publish: Publish) {
	const vm = attachPath ? undefined : process.env.MOSS_VM;
	const args = ['--stdio'];
	if (process.argv.includes('--mute')) args.push('--mute');
	if (process.env.MOSS_ROM) {
        args.push('--rom', process.env.MOSS_ROM, '--terminal', '--run');
        if (process.env.MOSS_DISK) args.push('--disk', process.env.MOSS_DISK);
        else args.push('--drive');
    }
	else if (process.env.MOSS_IMAGE) args.push('--image', process.env.MOSS_IMAGE, '--run');
	const child = vm ? spawn(vm, args, { stdio: ['pipe', 'pipe', 'inherit'] }) : undefined;
	const socket = child ? undefined : new Socket();
	const reader = child?.stdout ?? socket!;
	const writer = child?.stdin ?? socket!;
	let buffer = Buffer.alloc(0);
	socket?.connect(attachPath || process.env.MOSS_SOCKET || '/tmp/mossstudio.sock');
	const closed = new Promise<void>(resolve => {
		if (child) child.once('close', () => resolve());
		else socket!.once('close', () => resolve());
	});
	if (child) writer.on('error', err => console.error('VM input closed:', err));
	child?.on('error', err => console.error('VM launch failed', err));

	reader.on('data', (chunk) => {
		try {
			buffer = Buffer.concat([buffer, chunk]);
			

			while (buffer.length >= 3) {
				const type = buffer[0];
				const len = buffer.readUInt16BE(1);

				if (buffer.length < 3 + len) break;

				switch (type) {
					case PacketType.TEXT:
						publish('vm:text', buffer.subarray(3, 3 + len).toString('utf8'));
						buffer = buffer.subarray(3 + len);
						break;
					case PacketType.FRAME:
						buffer = handleFrame(buffer, screen);
						break;
					case PacketType.MEMORY:
						buffer = handleMemory(buffer, publish);
						break;
					case PacketType.SNAPSHOT:
						publish('snapshot:data', buffer.subarray(3, 3 + len).toString('utf8'));
						buffer = buffer.subarray(3 + len);
						break;
					case PacketType.TERMINAL:
						publish('terminal:data', buffer.subarray(3, 3 + len).toString('hex'));
						buffer = buffer.subarray(3 + len);
						break;
					case PacketType.UART:
						publish('uart', { bytes: Uint8Array.from(buffer.subarray(3, 3 + len)).buffer, text: buffer.subarray(3, 3 + len).toString('utf8') });
						buffer = buffer.subarray(3 + len);
						break;
					default:
						buffer = Buffer.alloc(0);
						break;
				}
			}
		} catch (err) {
			console.warn('Error processing data:', err);
			buffer = Buffer.alloc(0); // Reset buffer on error
		}
	});

	reader.on('error', (err) => {
		console.error('Socket error:', err);
	});

	return {
		write: (command: string) => writer.write(command),
		closed,
		async shutdown() {
			if (!writer.destroyed && !writer.writableEnded) writer.end('quit\n');
			const timeout = setTimeout(() => {
				if (child) child.kill('SIGKILL');
				else socket?.destroy();
			}, 2000);
			try { await closed; } finally { clearTimeout(timeout); }
		},
	};
}
