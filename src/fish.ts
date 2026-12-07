import { execFile } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { HOME_DIR } from "./chrome.js";

const run = promisify(execFile);
const FFMPEG = process.env.FLOW_MCP_FFMPEG ?? "ffmpeg";
const KEY_FILE = join(HOME_DIR, "fish-key");
const MODEL = process.env.FLOW_MCP_FISH_MODEL ?? "s1";
const API = "https://api.fish.audio/v1/tts";

// Key from FISH_API_KEY or ~/.flow-mcp/fish-key. Never pass it through a chat.
export const fishKey = (): string | undefined => {
  const key = (process.env.FISH_API_KEY ?? (existsSync(KEY_FILE) ? readFileSync(KEY_FILE, "utf8") : "")).trim();
  return key.length >= 8 ? key : undefined;
};

// Speaks a line with Fish Audio. `voice` is a Fish Audio voice model id (reference_id) from fish.audio; without one,
// Fish Audio's default voice is used. Output is loudness-normalised like the other engines.
export async function speakWithFish(text: string, voice: string | undefined, target: string, speed?: number): Promise<{ output: string; duration: number }> {
  const key = fishKey();
  if (!key) {
    throw new Error(
      "No Fish Audio key yet. Create one at fish.audio (API keys page), then set FISH_API_KEY or save it to ~/.flow-mcp/fish-key. Never paste it into a chat.",
    );
  }
  const body: Record<string, unknown> = { text, format: "mp3", mp3_bitrate: 192, normalize: true, latency: "normal" };
  if (voice) body.reference_id = voice;
  if (speed && speed !== 1) body.prosody = { speed };
  const res = await fetch(API, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}`, model: MODEL },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Fish Audio refused this take (${res.status}): ${(await res.text()).slice(0, 300) || "no detail"}`);
  const raw = target.replace(/\.\w+$/, "") + ".fish.mp3";
  writeFileSync(raw, Buffer.from(await res.arrayBuffer()));
  await run(FFMPEG, ["-y", "-i", raw, "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-ar", "48000", "-ac", "2", target]);
  rmSync(raw, { force: true });
  const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", target]);
  return { output: target, duration: Number(stdout.trim()) };
}
