import { getMessages } from "@repo/i18n";
import { ALL_FORMATS, BlobSource, Input } from "mediabunny";
import { videoCoreMessages } from "../messages";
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
    throw new Error(getMessages(videoCoreMessages).probe.noVideoTrack);
  }
  return {
    width: await track.getDisplayWidth(),
    height: await track.getDisplayHeight(),
    codec: await track.getCodec(),
    canDecode: await track.canDecode(),
  };
}

export function describeUndecodable(source: SourceInfo): string {
  const m = getMessages(videoCoreMessages).probe;
  return m.undecodable(source.codec ?? m.unknownCodec);
}
