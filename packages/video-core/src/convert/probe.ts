import { ALL_FORMATS, BlobSource, Input } from "mediabunny";
import type { SourceInfo } from "../queue/types";

// Ask the browser directly whether it can decode this track. This is an exact
// runtime check — far better than guessing from the container — and it is what
// lets HEVC work on machines whose OS/browser supports it.
export async function probeVideo(file: File): Promise<SourceInfo> {
  const input = new Input({
    formats: ALL_FORMATS,
    source: new BlobSource(file),
  });
  const track = await input.getPrimaryVideoTrack();
  if (!track) {
    throw new Error("这个文件里没有找到视频轨道。");
  }
  return {
    width: await track.getDisplayWidth(),
    height: await track.getDisplayHeight(),
    codec: await track.getCodec(),
    canDecode: await track.canDecode(),
  };
}

export function describeUndecodable(source: SourceInfo): string {
  return (
    `当前浏览器无法解码该视频的编码格式（${source.codec ?? "未知"}）。` +
    `如果是 HEVC/H.265，请换用支持它的浏览器/系统，或先转成 H.264。`
  );
}
