use std::{error::Error, fmt};

use image::{DynamicImage, ImageFormat, imageops::FilterType};
use wasm_bindgen::prelude::*;
use webp_rust::{ImageBuffer, encode_lossy};

const MAX_INPUT_BYTES: usize = 100 * 1024 * 1024;
const MAX_OUTPUT_DIMENSION: u32 = 8_192;
const WEBP_OPTIMIZATION_LEVEL: usize = 2;

#[derive(Debug, PartialEq, Eq)]
enum ProcessingError {
    EmptyInput,
    InputTooLarge,
    UnsupportedFormat,
    InvalidWidth,
    InvalidQuality,
    OutputTooTall,
    Decode(String),
    Encode(String),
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
            Self::InvalidQuality => write!(formatter, "WebP 质量必须在 1 到 100 之间"),
            Self::OutputTooTall => write!(formatter, "按当前宽度计算出的图片高度超过 8192 像素"),
            Self::Decode(message) => write!(formatter, "图片解码失败：{message}"),
            Self::Encode(message) => write!(formatter, "WebP 编码失败：{message}"),
        }
    }
}

impl Error for ProcessingError {}

#[wasm_bindgen]
pub fn resize_to_webp(input: &[u8], target_width: u32, quality: u8) -> Result<Vec<u8>, JsValue> {
    process_image(input, target_width, quality)
        .map_err(|error| JsValue::from_str(&error.to_string()))
}

fn process_image(input: &[u8], target_width: u32, quality: u8) -> Result<Vec<u8>, ProcessingError> {
    validate_input(input, target_width, quality)?;

    let format = image::guess_format(input).map_err(|_| ProcessingError::UnsupportedFormat)?;
    if !matches!(
        format,
        ImageFormat::Jpeg
            | ImageFormat::Png
            | ImageFormat::Bmp
            | ImageFormat::WebP
            | ImageFormat::Gif
            | ImageFormat::Tiff
            | ImageFormat::Ico
    ) {
        return Err(ProcessingError::UnsupportedFormat);
    }

    let source = image::load_from_memory_with_format(input, format)
        .map_err(|error| ProcessingError::Decode(error.to_string()))?;
    let resized = resize_keep_ratio(&source, target_width)?;
    let rgba = resized.to_rgba8();
    let webp_image = ImageBuffer {
        width: rgba.width() as usize,
        height: rgba.height() as usize,
        rgba: rgba.into_raw(),
    };

    encode_lossy(&webp_image, WEBP_OPTIMIZATION_LEVEL, quality as usize, None)
        .map_err(|error| ProcessingError::Encode(error.to_string()))
}

fn validate_input(input: &[u8], target_width: u32, quality: u8) -> Result<(), ProcessingError> {
    if input.is_empty() {
        return Err(ProcessingError::EmptyInput);
    }
    if input.len() > MAX_INPUT_BYTES {
        return Err(ProcessingError::InputTooLarge);
    }
    if !(1..=MAX_OUTPUT_DIMENSION).contains(&target_width) {
        return Err(ProcessingError::InvalidWidth);
    }
    if !(1..=100).contains(&quality) {
        return Err(ProcessingError::InvalidQuality);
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
    use std::io::Cursor;

    use image::{ImageBuffer as RasterBuffer, ImageFormat, Rgba};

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

    #[test]
    fn rejects_invalid_parameters() {
        let image = sample_png(8, 4);
        assert_eq!(
            process_image(&[], 4, 82).unwrap_err(),
            ProcessingError::EmptyInput
        );
        assert_eq!(
            process_image(&image, 0, 82).unwrap_err(),
            ProcessingError::InvalidWidth
        );
        assert_eq!(
            process_image(&image, 4, 0).unwrap_err(),
            ProcessingError::InvalidQuality
        );
    }

    #[test]
    fn rejects_non_image_input() {
        assert_eq!(
            process_image(b"plain text", 100, 82).unwrap_err(),
            ProcessingError::UnsupportedFormat
        );
    }

    #[test]
    fn resizes_and_encodes_webp() {
        let output =
            process_image(&sample_png(64, 32), 32, 82).expect("valid PNG should be converted");

        assert!(output.len() > 12);
        assert_eq!(&output[0..4], b"RIFF");
        assert_eq!(&output[8..12], b"WEBP");

        let decoded = webp_rust::decode(&output).expect("output should decode as WebP");
        assert_eq!(decoded.width, 32);
        assert_eq!(decoded.height, 16);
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
            let input = sample_image(format, 24, 12);
            let output = process_image(&input, 12, 82)
                .unwrap_or_else(|error| panic!("{format:?} input should convert: {error}"));
            let decoded = webp_rust::decode(&output).expect("output should decode as WebP");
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
}
