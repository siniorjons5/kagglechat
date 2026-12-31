import { DEFAULT_GEMINI_MODEL } from "./config.ts";
import { getGeminiClient } from "./gemini.ts";

export interface EnhanceImagePromptInput {
  subject: string;
  style?: string;
  aspectRatio?: string;
  lighting?: string;
  quality?: string;
}

export interface EnhanceImagePromptResult {
  positivePrompt: string;
  negativePrompt: string;
}

const IMAGE_PROMPT_SYSTEM_INSTRUCTION = `You are a world-class prompt engineer for FLUX.1, Midjourney, and SDXL.
The user will send a subject description (in Persian or English) along with preset choices for style, aspect ratio, lighting, and quality.
Write a crisp, cohesive, vivid English image generation prompt optimized for photorealistic coherence and visual clarity.
Return ONLY valid JSON with two string fields:
- "positivePrompt": the complete English prompt (single paragraph, no preamble, no markdown fences).
- "negativePrompt": concise English negative prompt keywords to avoid artifacts.`;

export async function enhanceImagePrompt(
  input: EnhanceImagePromptInput
): Promise<EnhanceImagePromptResult> {
  const ai = getGeminiClient();

  const userSpec = [
    `Subject: ${input.subject}`,
    input.style ? `Style: ${input.style}` : "",
    input.lighting ? `Lighting: ${input.lighting}` : "",
    input.quality ? `Quality: ${input.quality}` : "",
    input.aspectRatio ? `Aspect Ratio: ${input.aspectRatio}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const interaction = await ai.interactions.create({
    model: DEFAULT_GEMINI_MODEL,
    input: userSpec,
    system_instruction: IMAGE_PROMPT_SYSTEM_INSTRUCTION,
    store: false,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          positivePrompt: {
            type: "string",
            description: "Complete English image generation prompt.",
          },
          negativePrompt: {
            type: "string",
            description: "Concise English negative prompt.",
          },
        },
        required: ["positivePrompt", "negativePrompt"],
      },
    },
  });

  const rawText = interaction.output_text?.trim() ?? "";
  try {
    const parsed = JSON.parse(rawText) as Partial<EnhanceImagePromptResult>;
    return {
      positivePrompt: String(parsed.positivePrompt ?? "").trim(),
      negativePrompt: String(parsed.negativePrompt ?? "").trim(),
    };
  } catch {
    return {
      positivePrompt: rawText,
      negativePrompt: "blurry, low quality, distorted anatomy, watermark, text",
    };
  }
}
