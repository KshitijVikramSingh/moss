const vertexShaderSrc = `
    attribute vec2 a_position;
    attribute vec2 a_texCoord;

    varying vec2 v_position;
    varying vec2 v_texCoord;

    void main() {
        gl_Position = vec4(a_position, 0.0, 1.0);
        v_position = a_position;
        v_texCoord = a_texCoord;
    }
`;

const fragmentShaderSrc = `
    precision mediump float;

    uniform sampler2D u_texture;
    uniform float u_time;
    uniform vec2 u_resolution;

    varying vec2 v_position;
    varying vec2 v_texCoord;

    vec2 inverseBarrel(vec2 uv) {
        vec2 offset = uv - 0.5;
        float r2 = dot(offset, offset);
        float k = 0.08;
        return 0.5 + offset * (1.0 + k * r2);
    }

    float rand(vec2 co) {
        return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
        vec2 uv = inverseBarrel(v_texCoord);

        if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
            gl_FragColor = vec4(0.0);
            return;
        }

        vec3 color = texture2D(u_texture, uv).rgb;

        vec2 px = 1.0 / u_resolution;

        // Glow
        vec3 glow = 0.08 * (
            texture2D(u_texture, uv + vec2(px.x, 0.0)).rgb +
            texture2D(u_texture, uv - vec2(px.x, 0.0)).rgb +
            texture2D(u_texture, uv + vec2(0.0, px.y)).rgb +
            texture2D(u_texture, uv - vec2(0.0, px.y)).rgb
        );
        color += glow;

        // Scanlines
        float scanline = 0.92 + 0.08 * sin((uv.y + u_time * 0.25) * u_resolution.y * 0.5);
        color *= scanline;

        // Aperture grille
        float grille = 0.96 + 0.04 * sin(uv.x * u_resolution.x * 1.5 + u_time * 0.2);
        color *= grille;

        // Pixel mask (checkerboard)
        vec2 maskUV = floor(mod(uv * u_resolution, 2.0));
        float mask = mix(0.95, 1.0, step(1.0, mod(maskUV.x + maskUV.y, 2.0)));
        color *= mask;

        // Concave shading
        float concave = smoothstep(0.7, 1.0, distance(uv, vec2(0.5)));
        color *= 1.0 - 0.15 * concave;

        // Vignette
        float vignette = smoothstep(0.85, 0.4, distance(uv, vec2(0.5)));
        color *= vignette;

        // Flicker + subtle noise
        float flicker = 1.0 + 0.003 * sin(u_time * 120.0 + uv.y * 800.0);
        float grain = 1.0 + (rand(uv + u_time) - 0.5) * 0.02;
        color *= flicker * grain;

        gl_FragColor = vec4(color, 1.0);
    }
`;

export default function initFrameRenderer(canvas: HTMLCanvasElement, scale: number) {
	const gl = canvas.getContext('webgl')!;

	function createShader(type, source) {
		const shader = gl.createShader(type)!;
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
			throw new Error(gl.getShaderInfoLog(shader) ?? "Shader compilation failed");
		}
		return shader;
	}

	const vs = createShader(gl.VERTEX_SHADER, vertexShaderSrc);
	const fs = createShader(gl.FRAGMENT_SHADER, fragmentShaderSrc);
	const program = gl.createProgram()!;
	gl.attachShader(program, vs);
	gl.attachShader(program, fs);
	gl.linkProgram(program);
	gl.useProgram(program);

	const buffer = gl.createBuffer();
	gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
	gl.bufferData(
		gl.ARRAY_BUFFER,
		new Float32Array([
			//  x     y     u     v
			-1,
			-1,
			0,
			1, // bottom-left → flip v
			1,
			-1,
			1,
			1, // bottom-right
			-1,
			1,
			0,
			0, // top-left
			1,
			1,
			1,
			0, // top-right
		]),
		gl.STATIC_DRAW
	);

	const aPosition = gl.getAttribLocation(program, 'a_position');
	const aTexCoord = gl.getAttribLocation(program, 'a_texCoord');
	gl.enableVertexAttribArray(aTexCoord);
	gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
	gl.enableVertexAttribArray(aPosition);
	gl.vertexAttribPointer(aPosition, 2, gl.FLOAT, false, 16, 0);
	gl.vertexAttribPointer(aTexCoord, 2, gl.FLOAT, false, 16, 8);

	const texture = gl.createTexture();
	gl.bindTexture(gl.TEXTURE_2D, texture);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

	const uTime = gl.getUniformLocation(program, 'u_time');
	const uRes = gl.getUniformLocation(program, 'u_resolution');

	let latestPixels: Uint8ClampedArray | null = null;
	let latestWidth = 0;
	let latestHeight = 0;

	function render() {
		if (latestPixels && latestWidth && latestHeight) {
			canvas.width = latestWidth * scale;
			canvas.height = latestHeight * scale;
			gl.viewport(0, 0, canvas.width, canvas.height);

			gl.bindTexture(gl.TEXTURE_2D, texture);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, latestWidth, latestHeight, 0, gl.RGBA, gl.UNSIGNED_BYTE, latestPixels);

			gl.useProgram(program);
			gl.uniform1f(uTime, performance.now() * 0.001);
			gl.uniform2f(uRes, canvas.width, canvas.height);

			gl.clear(gl.COLOR_BUFFER_BIT);
			gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
		}
		requestAnimationFrame(render);
	}

	requestAnimationFrame(render);

	function updateFrame({ pixels, width, height }) {
		latestPixels = new Uint8ClampedArray(pixels);
		latestWidth = width;
		latestHeight = height;
	}

	return { updateFrame };
}
