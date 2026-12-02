export type SourceLocation = { file?: string; line: number };

export function sourceError(location: SourceLocation, message: string) {
	const where = location.file ? location.file + ':' + location.line : 'line ' + location.line;
	return new Error(where + ': ' + message);
}

export function atSource<T>(location: SourceLocation, action: () => T): T {
	try {
		return action();
	} catch (error) {
		throw sourceError(location, error instanceof Error ? error.message : String(error));
	}
}
