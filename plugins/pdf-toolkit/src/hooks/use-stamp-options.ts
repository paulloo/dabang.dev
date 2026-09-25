import { getDefaultSettings } from "@repo/watermark-core/controls";
import {
  loadPreset,
  savePreset,
  setLogoBitmap,
  type WatermarkSettings,
} from "@repo/watermark-core/render";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_PAGE_NUMBER_OPTIONS,
  validatePageNumberOptions,
  type PageNumberOptions,
} from "../lib/page-number-options";
import type { PdfError } from "../lib/errors";
import { toPdfWatermarkSettings } from "../lib/watermark-options";

const PRESET_SAVED_FEEDBACK_MS = 2000;

/**
 * Logo 文件：导出时原样交给 Worker；预览在主线程画，所以同时解码成 ImageBitmap
 * 交给 watermark-core。`version` 在位图就绪后递增，驱动预览重绘。
 */
function useWatermarkLogo() {
  const [file, setFile] = useState<File | null>(null);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<PdfError | null>(null);
  const requestRef = useRef(0);

  useEffect(() => () => setLogoBitmap(null), []);

  const choose = useCallback(async (next: File | null) => {
    const request = ++requestRef.current;
    setFile(next);
    setError(null);
    let bitmap: ImageBitmap | null = null;
    let failure: PdfError | null = null;
    if (next) {
      try {
        bitmap = await createImageBitmap(next);
      } catch {
        failure = { code: "logoUnreadable" };
      }
    }
    // 连续选了两张图时，只让最后一次生效。
    if (request !== requestRef.current) {
      bitmap?.close();
      return;
    }
    setLogoBitmap(bitmap);
    setError(failure);
    setVersion((value) => value + 1);
  }, []);

  return { file, version, error, choose };
}

export function useStampOptions() {
  const [watermark, setWatermark] = useState<WatermarkSettings>(() =>
    toPdfWatermarkSettings(loadPreset() ?? getDefaultSettings()),
  );
  const [presetSaved, setPresetSaved] = useState(false);
  const [numbers, setNumbers] = useState<PageNumberOptions>(
    DEFAULT_PAGE_NUMBER_OPTIONS,
  );
  const logo = useWatermarkLogo();
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    },
    [],
  );

  const updateWatermark = useCallback((next: WatermarkSettings) => {
    setWatermark(toPdfWatermarkSettings(next));
  }, []);

  const saveWatermarkPreset = useCallback(() => {
    savePreset(watermark);
    setPresetSaved(true);
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = setTimeout(
      () => setPresetSaved(false),
      PRESET_SAVED_FEEDBACK_MS,
    );
  }, [watermark]);

  return {
    watermark,
    updateWatermark,
    presetSaved,
    saveWatermarkPreset,
    logo,
    numbers,
    setNumbers,
    numbersError: validatePageNumberOptions(numbers),
  };
}

export type StampOptions = ReturnType<typeof useStampOptions>;
