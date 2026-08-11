/* tslint:disable */
/* eslint-disable */

/**
 * A decoded, orientation-corrected, resized frame ready for WebP encoding.
 */
export class DecodedImage {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Consumes the image so the pixel buffer moves out instead of being cloned.
     * The `DecodedImage` handle is dead once this returns.
     */
    take_rgba(): Uint8Array;
    readonly height: number;
    readonly width: number;
}

/**
 * Decodes `input`, applies its Exif orientation, and scales it to
 * `target_width` keeping the aspect ratio.
 */
export function decode_and_resize(input: Uint8Array, target_width: number): DecodedImage;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_decodedimage_free: (a: number, b: number) => void;
    readonly decode_and_resize: (a: number, b: number, c: number, d: number) => void;
    readonly decodedimage_take_rgba: (a: number, b: number) => void;
    readonly decodedimage_height: (a: number) => number;
    readonly decodedimage_width: (a: number) => number;
    readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
    readonly __wbindgen_export: (a: number, b: number) => number;
    readonly __wbindgen_export2: (a: number, b: number, c: number) => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
