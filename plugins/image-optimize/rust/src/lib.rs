//! @file Decode/orient/resize half of the Image Optimize pipeline.
//!
//! This module deliberately stops at raw RGBA. WebP encoding is done by
//! libwebp (via `@jsquash/webp`) on the JavaScript side: a from-scratch Rust
//! VP8 encoder was found to emit corrupt bitstreams on high-entropy input such
//! as phone camera photos, and to silently drop the alpha channel.

use std::io::Cursor;
use std::{error::Error, fmt};

use image::metadata::Orientation;
use image::{DynamicImage, ImageDecoder, ImageFormat, ImageReader, imageops::FilterType};
use wasm_bindgen::prelude::*;

const MAX_INPUT_BYTES: usize = 100 * 1024 * 1024;
const MAX_OUTPUT_DIMENSION: u32 = 8_192;

#[derive(Debug, PartialEq, Eq)]
enum ProcessingError {
    EmptyInput,
    InputTooLarge,
    UnsupportedFormat,
    InvalidWidth,
    OutputTooTall,
    Decode(String),
}

impl fmt::Display for ProcessingError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::EmptyInput => write!(formatter, "图片内容为空"),
            Self::InputTooLarge => write!(formatter, "图片不能超过 100 MB"),
            Self::UnsupportedFormat => {
                write!(formatter, "仅支持 JPG、PNG、BMP、WebP、GIF、TIFF 和 ICO 图片")
            }
            Self::InvalidWidth => write!(formatter, "目标宽度必须在 1 到 8192 像素之间"),
            Self::OutputTooTall => write!(formatter, "按当前宽度计算出的图片高度超过 8192 像素"),
            Self::Decode(message) => write!(formatter, "图片解码失败：{message}"),
        }
    }
}

impl Error for ProcessingError {}

/// A decoded, orientation-corrected, resized frame ready for WebP encoding.
#[wasm_bindgen]
pub struct DecodedImage {
    width: u32,
    height: u32,
    rgba: Vec<u8>,
}

// Hand-written so a failing assertion prints the shape instead of megabytes of pixels.
impl fmt::Debug for DecodedImage {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("DecodedImage")
            .field("width", &self.width)
            .field("height", &self.height)
            .field("rgba_len", &self.rgba.len())
            .finish()
    }
}

#[wasm_bindgen]
impl DecodedImage {
    #[wasm_bindgen(getter)]
    pub fn width(&self) -> u32 {
        self.width
    }

    #[wasm_bindgen(getter)]
    pub fn height(&self) -> u32 {
        self.height
    }

    /// Consumes the image so the pixel buffer moves out instead of being cloned.
    /// The `DecodedImage` handle is dead once this returns.
    pub fn take_rgba(self) -> Vec<u8> {
        self.rgba
    }
}

/// Decodes `input`, applies its Exif orientation, and scales it to
/// `target_width` keeping the aspect ratio.
#[wasm_bindgen]
pub fn decode_and_resize(input: &[u8], target_width: u32) -> Result<DecodedImage, JsValue> {
    prepare_image(input, target_width).map_err(|error| JsValue::from_str(&error.to_string()))
}

fn prepare_image(input: &[u8], target_width: u32) -> Result<DecodedImage, ProcessingError> {
    validate_input(input, target_width)?;

    let reader = ImageReader::new(Cursor::new(input))
        .with_guessed_format()
        .map_err(|_| ProcessingError::UnsupportedFormat)?;
    let format = reader.format().ok_or(ProcessingError::UnsupportedFormat)?;
    if !is_supported(format) {
        return Err(ProcessingError::UnsupportedFormat);
    }

    let mut decoder = reader
        .into_decoder()
        .map_err(|error| ProcessingError::Decode(error.to_string()))?;
    // Phone cameras store the raw sensor frame plus a rotation flag in Exif.
    // Without applying it, portrait shots come out sideways. Malformed metadata
    // shouldn't fail the whole conversion, so fall back to no transform.
    let orientation = decoder.orientation().unwrap_or(Orientation::NoTransforms);
    let mut source =
        DynamicImage::from_decoder(decoder).map_err(|error| ProcessingError::Decode(error.to_string()))?;
    // Must happen before resizing: a 90-degree orientation swaps the axes, so
    // the aspect ratio the target width applies to is the rotated one.
    source.apply_orientation(orientation);

    let rgba = resize_keep_ratio(&source, target_width)?.into_rgba8();
    Ok(DecodedImage {
        width: rgba.width(),
        height: rgba.height(),
        rgba: rgba.into_raw(),
    })
}

fn is_supported(format: ImageFormat) -> bool {
    matches!(
        format,
        ImageFormat::Jpeg
            | ImageFormat::Png
            | ImageFormat::Bmp
            | ImageFormat::WebP
            | ImageFormat::Gif
            | ImageFormat::Tiff
            | ImageFormat::Ico
    )
}

fn validate_input(input: &[u8], target_width: u32) -> Result<(), ProcessingError> {
    if input.is_empty() {
        return Err(ProcessingError::EmptyInput);
    }
    if input.len() > MAX_INPUT_BYTES {
        return Err(ProcessingError::InputTooLarge);
    }
    if !(1..=MAX_OUTPUT_DIMENSION).contains(&target_width) {
        return Err(ProcessingError::InvalidWidth);
    }
    Ok(())
}

fn resize_keep_ratio(
    source: &DynamicImage,
    target_width: u32,
) -> Result<DynamicImage, ProcessingError> {
    let source_width = u64::from(source.width());
    let source_height = u64::from(source.height());
    let scaled_height =
        ((source_height * u64::from(target_width) + source_width / 2) / source_width).max(1);

    if scaled_height > u64::from(MAX_OUTPUT_DIMENSION) {
        return Err(ProcessingError::OutputTooTall);
    }

    Ok(source.resize_exact(target_width, scaled_height as u32, FilterType::Lanczos3))
}

#[cfg(test)]
mod tests {
    use image::{ImageBuffer as RasterBuffer, Rgba};

    use super::*;

    fn sample_image(format: ImageFormat, width: u32, height: u32) -> Vec<u8> {
        let image = RasterBuffer::from_fn(width, height, |x, y| {
            Rgba([(x % 255) as u8, (y % 255) as u8, ((x + y) % 255) as u8, 255])
        });
        let mut bytes = Cursor::new(Vec::new());
        DynamicImage::ImageRgba8(image)
            .write_to(&mut bytes, format)
            .expect("sample image should encode");
        bytes.into_inner()
    }

    fn sample_png(width: u32, height: u32) -> Vec<u8> {
        sample_image(ImageFormat::Png, width, height)
    }

    /// Splices a minimal Exif APP1 segment carrying `orientation` in right
    /// after the JPEG SOI marker.
    fn with_exif_orientation(jpeg: &[u8], orientation: u8) -> Vec<u8> {
        let mut tiff = Vec::new();
        tiff.extend_from_slice(b"II"); // little endian
        tiff.extend_from_slice(&0x002Au16.to_le_bytes());
        tiff.extend_from_slice(&8u32.to_le_bytes()); // offset of IFD0
        tiff.extend_from_slice(&1u16.to_le_bytes()); // one entry
        tiff.extend_from_slice(&0x0112u16.to_le_bytes()); // Orientation tag
        tiff.extend_from_slice(&3u16.to_le_bytes()); // SHORT
        tiff.extend_from_slice(&1u32.to_le_bytes()); // count
        tiff.extend_from_slice(&u16::from(orientation).to_le_bytes());
        tiff.extend_from_slice(&[0, 0]); // value field padding
        tiff.extend_from_slice(&0u32.to_le_bytes()); // no next IFD

        let mut payload = Vec::from(*b"Exif\0\0");
        payload.extend_from_slice(&tiff);

        let mut out = Vec::from(&jpeg[..2]); // SOI
        out.extend_from_slice(&[0xFF, 0xE1]);
        out.extend_from_slice(&((payload.len() + 2) as u16).to_be_bytes());
        out.extend_from_slice(&payload);
        out.extend_from_slice(&jpeg[2..]);
        out
    }

    #[test]
    fn rejects_invalid_parameters() {
        let image = sample_png(8, 4);
        assert_eq!(
            prepare_image(&[], 4).unwrap_err(),
            ProcessingError::EmptyInput
        );
        assert_eq!(
            prepare_image(&image, 0).unwrap_err(),
            ProcessingError::InvalidWidth
        );
        assert_eq!(
            prepare_image(&image, MAX_OUTPUT_DIMENSION + 1).unwrap_err(),
            ProcessingError::InvalidWidth
        );
    }

    #[test]
    fn rejects_non_image_input() {
        assert_eq!(
            prepare_image(b"plain text", 100).unwrap_err(),
            ProcessingError::UnsupportedFormat
        );
    }

    #[test]
    fn resizes_keeping_aspect_ratio() {
        let decoded = prepare_image(&sample_png(64, 32), 32).expect("valid PNG should decode");
        assert_eq!(decoded.width, 32);
        assert_eq!(decoded.height, 16);
        assert_eq!(decoded.rgba.len(), 32 * 16 * 4);
    }

    #[test]
    fn accepts_all_supported_input_formats() {
        for format in [
            ImageFormat::Jpeg,
            ImageFormat::Png,
            ImageFormat::Bmp,
            ImageFormat::WebP,
            ImageFormat::Gif,
            ImageFormat::Tiff,
            ImageFormat::Ico,
        ] {
            let decoded = prepare_image(&sample_image(format, 24, 12), 12)
                .unwrap_or_else(|error| panic!("{format:?} input should decode: {error}"));
            assert_eq!(decoded.width, 12, "unexpected width for {format:?}");
            assert_eq!(decoded.height, 6, "unexpected height for {format:?}");
        }
    }

    #[test]
    fn rejects_excessively_tall_output() {
        let source = DynamicImage::new_rgba8(1, 2);
        assert_eq!(
            resize_keep_ratio(&source, MAX_OUTPUT_DIMENSION).unwrap_err(),
            ProcessingError::OutputTooTall
        );
    }

    #[test]
    fn applies_exif_rotation_before_resizing() {
        // Orientation 6 means "rotate 90 degrees clockwise", the value a phone
        // writes for a portrait shot. The 40x20 sensor frame becomes 20x40, so
        // a target width of 20 must yield a 20x40 output, not 20x10.
        let landscape = sample_image(ImageFormat::Jpeg, 40, 20);

        let upright = prepare_image(&landscape, 20).expect("plain JPEG should decode");
        assert_eq!((upright.width, upright.height), (20, 10));

        let rotated = prepare_image(&with_exif_orientation(&landscape, 6), 20)
            .expect("JPEG with Exif orientation should decode");
        assert_eq!((rotated.width, rotated.height), (20, 40));
    }

    #[test]
    fn ignores_malformed_exif_rather_than_failing() {
        let jpeg = sample_image(ImageFormat::Jpeg, 40, 20);
        // Orientation 9 is out of the 1..=8 range defined by Exif.
        let decoded = prepare_image(&with_exif_orientation(&jpeg, 9), 20)
            .expect("a bogus orientation value must not fail the conversion");
        assert_eq!((decoded.width, decoded.height), (20, 10));
    }
}
