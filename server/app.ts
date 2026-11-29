import "dotenv/config";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { findPreset } from "../services/models.js";
import type { ModelTask } from "../services/models.js";

const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

const ALLOWED_ASPECT_RATIOS = new Set(["1:1", "3:4", "4:5", "4:3", "16:9", "9:16"]);
const ALLOWED_IMAGE_MODES = new Set([
  "cover",
  "sketch",
  "childrens-illustration",
  "character-sheet",
]);
const ALLOWED_VOICES = new Set([
  "Kore",
  "Puck",
  "Fenrir",
  "Charon",
  "Zephyr",
  "Aoede",
]);

const LEGACY_VOICE_MAP: Record<string, string> = {
  nova: "Kore",
  echo: "Puck",
  onyx: "Fenrir",
  fable: "Charon",
  shimmer: "Zephyr",
  alloy: "Aoede",
};

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function getOpenRouterApiKey(): string {
  const key = process.env.OPENROUTER_API_KEY?.trim();
  if (!key) {
    const err = new Error(
      "OPENROUTER_API_KEY is not configured. Please add OPENROUTER_API_KEY to your environment variables."
    ) as Error & { status?: number };
    err.status = 500;
    throw err;
  }
  return key;
}

function getOpenRouterHeaders(isJson = true): Record<string, string> {
  const vercelOrigin = process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : undefined;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${getOpenRouterApiKey()}`,
    "HTTP-Referer":
      process.env.OPENROUTER_SITE_URL ||
      process.env.APP_URL ||
      vercelOrigin ||
      "https://lore.app",
    "X-Title": "Lore",
  };
  if (isJson) {
    headers["Content-Type"] = "application/json";
  }
  return headers;
}

function resolveAllowedModel(task: ModelTask, requestedModel?: unknown) {
  const modelId =
    typeof requestedModel === "string" ? requestedModel.trim() : undefined;
  return findPreset(task, modelId);
}

function normalizeVoice(voiceName?: unknown): string {
  if (typeof voiceName !== "string") return "Kore";
  const trimmed = voiceName.trim();
  if (ALLOWED_VOICES.has(trimmed)) return trimmed;
  if (LEGACY_VOICE_MAP[trimmed]) return LEGACY_VOICE_MAP[trimmed];
  return "Kore";
}

function mimeToAudioFormat(mimeType: string): { format: string; ext: string } {
  const lower = mimeType.toLowerCase();
  if (lower.includes("wav")) return { format: "wav", ext: "wav" };
  if (lower.includes("mpeg") || lower.includes("mp3"))
    return { format: "mp3", ext: "mp3" };
  if (lower.includes("ogg")) return { format: "ogg", ext: "ogg" };
  if (lower.includes("flac")) return { format: "flac", ext: "flac" };
  if (lower.includes("mp4") || lower.includes("m4a") || lower.includes("aac"))
    return { format: "m4a", ext: "m4a" };
  return { format: "webm", ext: "webm" };
}

function isFatalHttpStatus(status: number): boolean {
  return (
    status === 400 ||
    status === 401 ||
    status === 402 ||
    status === 403 ||
    status === 404
  );
}

function isSafeExternalHttpsUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "0.0.0.0" ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.") ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.endsWith(".local") ||
      host.endsWith(".internal")
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function openRouterPostJson(
  endpoint: string,
  body: Record<string, any>
) {
  const response = await fetch(`${OPENROUTER_BASE_URL}${endpoint}`, {
    method: "POST",
    headers: getOpenRouterHeaders(true),
    body: JSON.stringify(body),
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const upstreamMsg =
      data?.error?.metadata?.raw ||
      data?.error?.message ||
      data?.message ||
      `OpenRouter request failed (${response.status})`;
    const err = new Error(String(upstreamMsg)) as Error & { status?: number };
    err.status = response.status;
    throw err;
  }

  return data;
}

function formatApiError(error: any, defaultMessage: string) {
  const rawMessage = String(error?.message || "");
  const rawStatus = Number(error?.status || 0);

  if (rawMessage.includes("OPENROUTER_API_KEY is not configured")) {
    return { status: 500, message: rawMessage };
  }
  if (rawStatus === 401 || rawStatus === 403) {
    return {
      status: rawStatus,
      message:
        "OpenRouter authentication failed. Please verify OPENROUTER_API_KEY in your environment variables.",
    };
  }
  if (rawStatus === 402) {
    return {
      status: 402,
      message:
        "Insufficient OpenRouter credits for this model. Switch to a lower-cost or Free preset, or add credits on OpenRouter.",
    };
  }
  if (rawStatus === 429) {
    return {
      status: 429,
      message:
        "OpenRouter rate limit reached for this model. Try again shortly or pick another preset model.",
    };
  }
  if (rawStatus === 404) {
    return {
      status: 404,
      message: `Selected model is currently unavailable on OpenRouter. Try selecting another model preset. (${rawMessage})`,
    };
  }

  return {
    status: rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500,
    message: rawMessage || defaultMessage,
  };
}

function extractTextFromMessageContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part: any) => (typeof part?.text === "string" ? part.text : ""))
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

function extractUsage(data: any, modelId: string) {
  if (!data?.usage) return null;
  return {
    model: modelId,
    inputCount: Number(data.usage.prompt_tokens || 0),
    outputCount: Number(data.usage.completion_tokens || 0),
    cost: typeof data.usage.cost === "number" ? data.usage.cost : undefined,
  };
}

function parseJsonResponse(rawText: string) {
  const cleaned = rawText
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error("Model returned invalid JSON.");
  }
}

interface SourcePayload {
  id: string;
  type: "AUDIO" | "TEXT" | "IMAGE";
  content: string;
  mimeType?: string;
  name: string;
  transcription?: string;
}

interface ChapterOutlinePayload {
  chapterNumber: number;
  title: string;
  summary: string;
}

interface BookOutlinePayload {
  title: string;
  description: string;
  chapters: ChapterOutlinePayload[];
}

function buildMultimodalUserParts(
  promptText: string,
  sources: SourcePayload[],
  maxTextChars?: number
) {
  const contentParts: any[] = [{ type: "text", text: promptText }];
  if (!Array.isArray(sources)) return contentParts;

  for (const source of sources) {
    if (!source || typeof source !== "object") continue;
    const safeName = typeof source.name === "string" ? source.name.slice(0, 200) : "Source";
    if (source.type === "TEXT" && typeof source.content === "string") {
      const textBody = maxTextChars
        ? source.content.slice(0, maxTextChars)
        : source.content;
      contentParts.push({
        type: "text",
        text: `\n\n--- Source: ${safeName} (Notes) ---\n${textBody}`,
      });
    } else if (source.type === "AUDIO" && typeof source.transcription === "string") {
      const transcriptBody = maxTextChars
        ? source.transcription.slice(0, maxTextChars)
        : source.transcription;
      contentParts.push({
        type: "text",
        text: `\n\n--- Source: ${safeName} (Transcript) ---\n${transcriptBody}`,
      });
    } else if (source.type === "IMAGE" && typeof source.content === "string" && source.content) {
      const rawMime = typeof source.mimeType === "string" ? source.mimeType.toLowerCase().trim() : "";
      const mime = /^image\/(png|jpeg|jpg|webp|gif)$/.test(rawMime) ? rawMime : "image/jpeg";
      contentParts.push({
        type: "text",
        text: `\n\n--- Source: ${safeName} (Visual Reference) ---`,
      });
      contentParts.push({
        type: "image_url",
        image_url: {
          url: `data:${mime};base64,${source.content}`,
        },
      });
    }
  }

  return contentParts;
}

function sanitizeReferenceImages(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const valid: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)) {
      valid.push(trimmed);
    } else if (/^[A-Za-z0-9+/=\s]{100,}$/.test(trimmed)) {
      const mime = trimmed.startsWith("iVBOR")
        ? "image/png"
        : trimmed.startsWith("UklGR")
          ? "image/webp"
          : "image/jpeg";
      valid.push(`data:${mime};base64,${trimmed}`);
    }
    if (valid.length >= 4) break;
  }
  return valid;
}

function createAiRouter() {
  const router = express.Router();

  // 1. Market Trend Research (OpenRouter Web Search plugin — standard & children's books)
  router.post("/trends", async (req: Request, res: Response) => {
    try {
      const category =
        req.body?.category === "childrens" ? "childrens" : "standard";
      const preset = resolveAllowedModel("editing", req.body?.model);

      const allowedStyles = new Set([
        "standard",
        "literary",
        "humorous",
        "sarcastic",
        "technical",
        "simple",
      ]);
      const allowedAgeGroups = new Set(["0-3", "3-5", "5-8"]);
      const allowedTrims = new Set(["8.5x8.5", "8x10", "8.5x11", "8.25x6"]);
      const allowedArtPresets = new Set([
        "watercolor",
        "gouache",
        "pastel",
        "ink-wash",
        "3d-storybook",
        "paper-cutout",
        "custom",
      ]);
      const allowedStoryStyles = new Set([
        "rhyming",
        "bedtime",
        "silly",
        "adventure",
        "educational",
      ]);

      const isChildrens = category === "childrens";

      const promptText = isChildrens
        ? `Act as a children's publishing & Amazon KDP market analyst. Perform deep online research to identify the current top 5 trending illustrated children's book niches (Board Books ages 0-3, Picture Books ages 3-5, and Early Readers ages 5-8) for the current week/month.

Return ONLY valid JSON matching this exact schema (no markdown fences, no commentary):
{
  "summary": "A concise 1-2 sentence overview of the current illustrated children's book & KDP market.",
  "trends": [
    {
      "genre": "Children's Niche or Theme Name",
      "whyTrending": "Why parents, teachers, and gift buyers are buying this right now",
      "salesPotential": "Estimated KDP demand signal, category velocity, or seasonal momentum",
      "targetAudience": "Specific parent/gift-buyer & child age demographic",
      "bookTitle": "An irresistible, read-aloud working title for an original children's book",
      "bookIdeaPrompt": "A rich 3-5 sentence original children's story premise with memorable main character(s), cozy setting, heartwarming arc, and visual appeal",
      "specialInstructions": "Concise guidance on read-aloud cadence, themes, visual motifs, and emotional takeaway",
      "recommendedStyle": "One of: standard, literary, humorous, simple",
      "ageGroup": "One of: 0-3, 3-5, 5-8",
      "trimSize": "One of: 8.5x8.5, 8x10, 8.5x11, 8.25x6",
      "artStylePreset": "One of: watercolor, gouache, pastel, ink-wash, 3d-storybook, paper-cutout",
      "storyStyle": "One of: rhyming, bedtime, silly, adventure, educational"
    }
  ]
}

Provide exactly 5 distinct, high-potential illustrated children's book trends.`
        : `Act as a publishing market analyst. Perform deep online research to identify the current top 5 trending ebook topics/genres for the current week/month.

Return ONLY valid JSON matching this exact schema (no markdown fences, no commentary):
{
  "summary": "A concise 1-2 sentence overview of the current ebook market.",
  "trends": [
    {
      "genre": "Genre or Topic Name",
      "whyTrending": "Why it is trending right now (viral events, BookTok, seasonal demand, etc.)",
      "salesPotential": "Estimated gross sales potential, bestseller ranking, or demand signal",
      "targetAudience": "Specific reader demographic and what they are looking for",
      "bookTitle": "A compelling, marketable working title for an original ebook in this trend",
      "bookIdeaPrompt": "A rich 3-5 sentence original book concept, core hook, setting/topic, and narrative arc ready to serve as source material for outlining a full book",
      "specialInstructions": "Concise writing guidance on tone, pacing, must-have tropes or takeaways, and reader expectations",
      "recommendedStyle": "One of: standard, literary, humorous, sarcastic, technical, simple"
    }
  ]
}

Provide exactly 5 distinct, high-potential trends.`;

      const trendItemProperties: Record<string, any> = {
        genre: { type: "string" },
        whyTrending: { type: "string" },
        salesPotential: { type: "string" },
        targetAudience: { type: "string" },
        bookTitle: { type: "string" },
        bookIdeaPrompt: { type: "string" },
        specialInstructions: { type: "string" },
        recommendedStyle: {
          type: "string",
          enum: [
            "standard",
            "literary",
            "humorous",
            "sarcastic",
            "technical",
            "simple",
          ],
        },
      };
      const trendItemRequired = [
        "genre",
        "whyTrending",
        "salesPotential",
        "targetAudience",
        "bookTitle",
        "bookIdeaPrompt",
        "specialInstructions",
        "recommendedStyle",
      ];

      if (isChildrens) {
        trendItemProperties.ageGroup = {
          type: "string",
          enum: ["0-3", "3-5", "5-8"],
        };
        trendItemProperties.trimSize = {
          type: "string",
          enum: ["8.5x8.5", "8x10", "8.5x11", "8.25x6"],
        };
        trendItemProperties.artStylePreset = {
          type: "string",
          enum: [
            "watercolor",
            "gouache",
            "pastel",
            "ink-wash",
            "3d-storybook",
            "paper-cutout",
          ],
        };
        trendItemProperties.storyStyle = {
          type: "string",
          enum: ["rhyming", "bedtime", "silly", "adventure", "educational"],
        };
        trendItemRequired.push(
          "ageGroup",
          "trimSize",
          "artStylePreset",
          "storyStyle"
        );
      }

      const trendsSchemaPayload = {
        model: preset.id,
        plugins: [{ id: "web", max_results: 5 }],
        messages: [{ role: "user", content: promptText }],
        response_format: {
          type: "json_schema",
          json_schema: {
            name: isChildrens ? "childrens_book_trends" : "ebook_market_trends",
            strict: true,
            schema: {
              type: "object",
              properties: {
                summary: { type: "string" },
                trends: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: trendItemProperties,
                    required: trendItemRequired,
                    additionalProperties: false,
                  },
                },
              },
              required: ["summary", "trends"],
              additionalProperties: false,
            },
          },
        },
      };

      let data: any;
      try {
        data = await openRouterPostJson("/chat/completions", trendsSchemaPayload);
      } catch (schemaErr: any) {
        if (Number(schemaErr?.status || 0) === 400) {
          data = await openRouterPostJson("/chat/completions", {
            model: preset.id,
            plugins: [{ id: "web", max_results: 5 }],
            messages: [{ role: "user", content: promptText }],
          });
        } else {
          throw schemaErr;
        }
      }

      const message = data?.choices?.[0]?.message;
      const rawContent =
        extractTextFromMessageContent(message?.content) || "No trends found.";

      let summary = "";
      let trends: Array<Record<string, any>> = [];
      let content = rawContent;

      try {
        const parsed = parseJsonResponse(rawContent);
        if (parsed && Array.isArray(parsed.trends) && parsed.trends.length > 0) {
          summary =
            typeof parsed.summary === "string" ? parsed.summary.trim() : "";
          trends = parsed.trends
            .filter(
              (item: any) =>
                item && (item.genre || item.bookTitle || item.bookIdeaPrompt)
            )
            .map((item: any) => {
              const rawStyle = String(item.recommendedStyle || "standard")
                .toLowerCase()
                .trim();
              const base: Record<string, any> = {
                genre: String(item.genre || "Trending Topic").trim(),
                whyTrending: String(item.whyTrending || "").trim(),
                salesPotential: String(
                  item.salesPotential || "High Demand"
                ).trim(),
                targetAudience: String(item.targetAudience || "").trim(),
                bookTitle: String(
                  item.bookTitle || item.genre || "Untitled Concept"
                ).trim(),
                bookIdeaPrompt: String(item.bookIdeaPrompt || "").trim(),
                specialInstructions: String(
                  item.specialInstructions || ""
                ).trim(),
                recommendedStyle: allowedStyles.has(rawStyle)
                  ? rawStyle
                  : "standard",
                category,
              };
              if (isChildrens) {
                const rawAge = String(item.ageGroup || "3-5").trim();
                const rawTrim = String(item.trimSize || "8.5x8.5").trim();
                const rawArt = String(item.artStylePreset || "watercolor")
                  .toLowerCase()
                  .trim();
                const rawStory = String(item.storyStyle || "rhyming")
                  .toLowerCase()
                  .trim();
                base.ageGroup = allowedAgeGroups.has(rawAge) ? rawAge : "3-5";
                base.trimSize = allowedTrims.has(rawTrim) ? rawTrim : "8.5x8.5";
                base.artStylePreset = allowedArtPresets.has(rawArt)
                  ? rawArt
                  : "watercolor";
                base.storyStyle = allowedStoryStyles.has(rawStory)
                  ? rawStory
                  : "rhyming";
              }
              return base;
            });
          content = summary || rawContent;
        }
      } catch {
        trends = [];
      }

      const sources: { title: string; uri: string }[] = [];
      const seenUrls = new Set<string>();
      const annotations = Array.isArray(message?.annotations)
        ? message.annotations
        : [];
      for (const ann of annotations) {
        const citation = ann?.url_citation;
        if (typeof citation?.url === "string" && !seenUrls.has(citation.url)) {
          try {
            const parsedUrl = new URL(citation.url);
            if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
              continue;
            }
          } catch {
            continue;
          }
          seenUrls.add(citation.url);
          sources.push({
            title: String(citation.title || citation.url),
            uri: citation.url,
          });
        }
      }

      res.json({
        summary,
        trends,
        content,
        sources,
        usage: extractUsage(data, preset.id),
      });
    } catch (error: any) {
      console.error("Trend research error:", error);
      const formatted = formatApiError(error, "Failed to research trends.");
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 2. Audio Transcription
  router.post("/transcribe", async (req: Request, res: Response) => {
    try {
      const { base64Audio, mimeType, model } = (req.body || {}) as {
        base64Audio?: string;
        mimeType?: string;
        model?: string;
      };

      if (!base64Audio || !mimeType) {
        res.status(400).json({ error: "Missing audio data or MIME type." });
        return;
      }

      const preset = resolveAllowedModel("transcription", model);
      const { format } = mimeToAudioFormat(mimeType);

      const data = await openRouterPostJson("/chat/completions", {
        model: preset.id,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "input_audio",
                input_audio: {
                  data: base64Audio,
                  format,
                },
              },
              {
                type: "text",
                text: "Transcribe the following audio precisely. Return only the transcript text.",
              },
            ],
          },
        ],
      });

      const text = extractTextFromMessageContent(
        data?.choices?.[0]?.message?.content
      );

      res.json({
        text: text.trim(),
        usage: extractUsage(data, preset.id),
      });
    } catch (error: any) {
      console.error("Transcription error:", error);
      const formatted = formatApiError(error, "Failed to transcribe audio.");
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 2b. Auto-Extract Characters from Notes (Children's Book Character Bible)
  router.post("/characters", async (req: Request, res: Response) => {
    try {
      const { sources = [], childrensConfig, model } = (req.body || {}) as {
        sources?: SourcePayload[];
        childrensConfig?: Record<string, any>;
        model?: string;
      };

      const preset = resolveAllowedModel("writing", model);
      const ageGroup = String(childrensConfig?.ageGroup || "3-5");
      const artStylePrompt = String(childrensConfig?.artStylePrompt || "");

      const promptText = `You are a children's book art director and character designer. Analyze the provided story notes, transcripts, and images to propose 2 to 5 recurring characters for a Children's Book Character Bible (Ages ${ageGroup}).

For each character, write a concrete, locked "visualDescriptor" that an illustrator can draw identically on every page: specify exact species or approximate age, skin/fur/feather tone, hair style & color, exact clothing items & colors, shoes, and signature accessories or props.
${artStylePrompt ? `Book art direction context: ${artStylePrompt}` : ""}

Return ONLY valid JSON matching this exact schema (no markdown fences, no commentary):
{
  "characters": [
    {
      "name": "Character Name",
      "role": "e.g., Main Character, Best Friend, Wise Sidekick, Parent",
      "visualDescriptor": "Concrete locked visual appearance including species/age, hair/fur, exact clothing, colors, and signature accessories."
    }
  ]
}`;

      const contentParts = buildMultimodalUserParts(promptText, sources, 8000);

      const payload = {
        model: preset.id,
        messages: [{ role: "user", content: contentParts }],
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "character_bible_extraction",
            strict: true,
            schema: {
              type: "object",
              properties: {
                characters: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      name: { type: "string" },
                      role: { type: "string" },
                      visualDescriptor: { type: "string" },
                    },
                    required: ["name", "role", "visualDescriptor"],
                    additionalProperties: false,
                  },
                },
              },
              required: ["characters"],
              additionalProperties: false,
            },
          },
        },
      };

      let data: any;
      try {
        data = await openRouterPostJson("/chat/completions", payload);
      } catch (schemaErr: any) {
        if (Number(schemaErr?.status || 0) === 400) {
          data = await openRouterPostJson("/chat/completions", {
            model: preset.id,
            messages: [{ role: "user", content: contentParts }],
          });
        } else {
          throw schemaErr;
        }
      }

      const rawText = extractTextFromMessageContent(
        data?.choices?.[0]?.message?.content
      );
      if (!rawText) {
        throw new Error("AI returned an empty character list.");
      }

      const parsed = parseJsonResponse(rawText);
      const characters = Array.isArray(parsed?.characters)
        ? parsed.characters
            .filter((c: any) => c && c.name)
            .map((c: any) => ({
              name: String(c.name || "").trim(),
              role: String(c.role || "Character").trim(),
              visualDescriptor: String(c.visualDescriptor || "").trim(),
            }))
        : [];

      res.json({
        characters,
        usage: extractUsage(data, preset.id),
      });
    } catch (error: any) {
      console.error("Character extraction error:", error);
      const formatted = formatApiError(
        error,
        "Failed to extract characters from notes."
      );
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 2c. Analyze Uploaded Photo (Dog/Pet or Person) to Create Cartoon Character Descriptor
  router.post("/character-from-photo", async (req: Request, res: Response) => {
    try {
      const { photoBase64, name, role, artStylePrompt, model } = (req.body || {}) as {
        photoBase64?: string;
        name?: string;
        role?: string;
        artStylePrompt?: string;
        model?: string;
      };

      const safePhotos = sanitizeReferenceImages(
        typeof photoBase64 === "string" ? [photoBase64] : []
      );
      if (safePhotos.length === 0) {
        res.status(400).json({ error: "Please upload a valid image file (PNG, JPG, or WebP)." });
        return;
      }

      const preset = resolveAllowedModel("writing", model);
      const safeName = typeof name === "string" ? name.trim().slice(0, 120) : "";
      const safeRole = typeof role === "string" ? role.trim().slice(0, 120) : "";
      const safeArtStyle =
        typeof artStylePrompt === "string" ? artStylePrompt.trim().slice(0, 1000) : "";

      const promptText = `You are a master children's book character designer. Look closely at the uploaded photo of a real dog, pet, or person and write a concrete, unmistakable locked visual character description so an illustrator can draw a charming cartoon character that closely resembles them on every page of a children's book.

${safeName ? `Character Name: ${safeName}` : "Also suggest a warm, memorable children's book name if one isn't provided."}
${safeRole ? `Character Role: ${safeRole}` : ""}
${safeArtStyle ? `Book Art Style Context: ${safeArtStyle}` : ""}

What to capture accurately from the photo:
- If it is a DOG or PET: exact breed/mix look, coat color(s) and distinctive markings (patches, spots, muzzle, chest, paws), fur texture (fluffy, curly, sleek, scruffy), ear shape (floppy, pointy, folded), eye color & expression, tail type, collar/harness/bandana color, and playful storybook charm.
- If it is a PERSON: approximate age group (toddler, young child, parent, grandparent, etc.), skin tone, hair color/length/texture/style (curls, braids, bangs, etc.), eye shape/color, glasses or freckles if present, exact clothing colors/items visible (or cozy storybook-friendly outfit matching the photo), and warm friendly smile/expression.
- Keep it joyful, respectful, child-friendly, concrete, and repeatable across illustrations.

Return ONLY valid JSON matching this exact schema (no markdown fences, no commentary):
{
  "suggestedName": "Warm storybook character name",
  "subjectType": "pet | person | character",
  "visualDescriptor": "Detailed 2-4 sentence locked visual appearance capturing exact likeness from the photo."
}`;

      const contentParts: any[] = [
        { type: "image_url", image_url: { url: safePhotos[0] } },
        { type: "text", text: promptText },
      ];

      const payload = {
        model: preset.id,
        messages: [{ role: "user", content: contentParts }],
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "photo_character_descriptor",
            strict: true,
            schema: {
              type: "object",
              properties: {
                suggestedName: { type: "string" },
                subjectType: {
                  type: "string",
                  enum: ["pet", "person", "character"],
                },
                visualDescriptor: { type: "string" },
              },
              required: ["suggestedName", "subjectType", "visualDescriptor"],
              additionalProperties: false,
            },
          },
        },
      };

      let data: any;
      try {
        data = await openRouterPostJson("/chat/completions", payload);
      } catch (schemaErr: any) {
        if (Number(schemaErr?.status || 0) === 400) {
          data = await openRouterPostJson("/chat/completions", {
            model: preset.id,
            messages: [{ role: "user", content: contentParts }],
          });
        } else {
          throw schemaErr;
        }
      }

      const rawText = extractTextFromMessageContent(
        data?.choices?.[0]?.message?.content
      );
      if (!rawText) {
        throw new Error("AI could not analyze the uploaded photo.");
      }

      const parsed = parseJsonResponse(rawText);
      const rawSubject = String(parsed?.subjectType || "character").trim().toLowerCase();
      const subjectType =
        rawSubject === "pet" || rawSubject === "person" ? rawSubject : "character";

      res.json({
        suggestedName:
          safeName ||
          String(parsed?.suggestedName || "Storybook Friend").trim().slice(0, 120),
        subjectType,
        visualDescriptor: String(parsed?.visualDescriptor || "").trim(),
        usage: extractUsage(data, preset.id),
      });
    } catch (error: any) {
      console.error("Photo character analysis error:", error);
      const formatted = formatApiError(
        error,
        "Failed to analyze uploaded character photo."
      );
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 3. Book Outline & Children's Storyboard Generation
  router.post("/outline", async (req: Request, res: Response) => {
    try {
      const {
        sources = [],
        customInstruction,
        model,
        mode = "standard",
        childrensConfig,
        characterBible = [],
        preferredLayoutMode = "full-bleed",
      } = (req.body || {}) as {
        sources?: SourcePayload[];
        customInstruction?: string;
        model?: string;
        mode?: "standard" | "childrens-storyboard";
        childrensConfig?: {
          ageGroup?: string;
          trimSize?: string;
          targetPageCount?: number;
          storyStyle?: string;
          artStylePreset?: string;
          artStylePrompt?: string;
          dedication?: string;
        };
        characterBible?: Array<{
          id: string;
          name: string;
          role: string;
          visualDescriptor: string;
        }>;
        preferredLayoutMode?: "facing" | "full-bleed";
      };

      const preset = resolveAllowedModel("writing", model);

      if (mode === "childrens-storyboard") {
        const requestedPages = Number(childrensConfig?.targetPageCount);
        const targetPageCount =
          Number.isFinite(requestedPages) && requestedPages >= 6
            ? Math.max(6, Math.min(48, Math.round(requestedPages)))
            : 16;
        const ageGroup = String(childrensConfig?.ageGroup || "3-5");
        const storyStyle = String(childrensConfig?.storyStyle || "rhyming");
        const artStylePrompt = String(
          childrensConfig?.artStylePrompt ||
            "Whimsical full-color children's watercolor picture book illustration."
        );

        // Account for 4 front/back matter pages (Title Page, Copyright/Dedication, End Page + Parity)
        const storyInteriorSlots = Math.max(2, targetPageCount - 4);
        const isFacingDefault = preferredLayoutMode === "facing";
        const targetEntries = isFacingDefault
          ? Math.max(2, Math.floor(storyInteriorSlots / 2))
          : storyInteriorSlots;

        const ageGuidance: Record<string, string> = {
          "0-3":
            "Board Book (Ages 0-3): Very short 1-2 joyful sentences per page (5-15 words), concrete familiar objects, rhythmic repetition, gentle comforting warmth.",
          "3-5":
            "Picture Book (Ages 3-5): 2-4 punchy read-aloud sentences per page (15-40 words), vivid sensory verbs, clear emotional arc and satisfying resolution.",
          "5-8":
            "Early Reader (Ages 5-8): 3-5 engaging sentences per page (35-70 words), expressive dialogue, curiosity, humor, and rich world-building.",
        };

        const storyStyleGuidance: Record<string, string> = {
          rhyming:
            "STRICT RHYMING COUPLETS OR QUATRAINS: Write every page in musical, natural read-aloud rhyme with consistent bouncy meter (anapestic or trochaic rhythm). Never force awkward rhymes or break the beat.",
          bedtime:
            "GENTLE BEDTIME LULLABY: Calm, dreamy, soothing read-aloud cadence that gradually slows down toward cozy sleep by the final page.",
          silly:
            "SILLY & PLAYFUL: Fun read-aloud sound effects, whimsical surprises, and giggle-worthy visual comedy.",
          adventure:
            "READ-ALOUD ADVENTURE: Exciting discovery, brave problem-solving, momentum across page turns, and heartwarming triumph.",
          educational:
            "SOCIAL-EMOTIONAL / EDUCATIONAL: Warm story-first exploration of feelings, kindness, curiosity, or nature without feeling preachy.",
        };

        const validCharIds = new Set(
          (Array.isArray(characterBible) ? characterBible : [])
            .map((c) => String(c.id || ""))
            .filter(Boolean)
        );

        const characterBibleText =
          Array.isArray(characterBible) && characterBible.length > 0
            ? `CHARACTER BIBLE (You MUST use these exact character IDs in characterIds and copy their locked visual appearance faithfully into every illustrationPrompt where they appear):\n${characterBible
                .map(
                  (c) =>
                    `- ID: "${c.id}" | Name: ${c.name} (${c.role}) | Locked Visuals: ${c.visualDescriptor}`
                )
                .join("\n")}`
            : "No pre-defined character bible entries were provided; invent consistent recurring visual details (clothing, colors, hair/fur) and repeat them faithfully in every illustrationPrompt.";

        let promptText = `You are an award-winning children's picture book author and art director.
Transform the provided source materials into a complete, print-ready page-by-page Children's Book Storyboard.

TARGET FORMAT & PAGE MATH:
- Target Total Book Length: ${targetPageCount} pages (including 4 front/back matter pages: Title Page, Copyright/Dedication, and Closing End Page).
- Generate EXACTLY ${targetEntries} story ${isFacingDefault ? "spreads (each using layout \"facing-text-left-art-right\", which spans 2 interior pages so " + targetEntries + " × 2 + 4 = " + targetPageCount + " pages)" : "fully illustrated pages (EVERY SINGLE STORY PAGE MUST HAVE ITS OWN FULL-COLOR ARTWORK using \"full-bleed-text-bottom\", \"full-bleed-text-top\", or \"framed-vignette\", so " + targetEntries + " + 4 = " + targetPageCount + " pages)"}.
- Age Group: ${ageGuidance[ageGroup] || ageGuidance["3-5"]}
- Storytelling Style: ${storyStyleGuidance[storyStyle] || storyStyleGuidance["rhyming"]}
- Locked Global Art Style: ${artStylePrompt}

${characterBibleText}

STRICT RULES FOR EVERY PAGE:
1. "storyText": Clean, joyful read-aloud story text formatted with line breaks where natural for reading aloud.
2. "illustrationPrompt": Rich visual art brief describing exact character poses/expressions (repeating the exact locked visual descriptors of all present characters), setting, lighting, camera framing, color mood, and deliberate uncluttered negative space where text will sit. MUST end with: "No text, letters, words, logos, or watermarks inside the illustration."
3. "characterIds": Array of matching IDs from the Character Bible above who appear in that scene (use [] if none from the list appear).
4. "layout": ${isFacingDefault ? 'Use "facing-text-left-art-right" on every spread so the book lands cleanly on ' + targetPageCount + " interior pages." : 'Every single page MUST be illustrated with art: choose ONLY from "full-bleed-text-bottom", "full-bleed-text-top", or "framed-vignette" (NEVER use "facing-text-left-art-right") so every page has full artwork and the book lands cleanly on ' + targetPageCount + " pages."}

Return ONLY valid JSON matching this exact schema (no markdown fences, no commentary):
{
  "title": "Enchanting children's book title",
  "description": "Warm 2-3 sentence back-cover synopsis",
  "dedication": "A sweet 1-sentence dedication (e.g., For every little dreamer who looks up at the stars.)",
  "pages": [
    {
      "pageNumber": 1,
      "storyText": "Read-aloud text for this page/spread",
      "illustrationPrompt": "Detailed scene prompt with locked character appearances, lighting, framing, negative space, and: No text, letters, words, logos, or watermarks inside the illustration.",
      "characterIds": [],
      "layout": "${isFacingDefault ? "facing-text-left-art-right" : "full-bleed-text-bottom"}"
    }
  ]
}`;

        if (customInstruction && customInstruction.trim()) {
          promptText += `\n\nIMPORTANT SPECIAL INSTRUCTIONS:\n"${customInstruction.trim()}"`;
        }

        const contentParts = buildMultimodalUserParts(promptText, sources, 8000);
        const storyboardPayload = {
          model: preset.id,
          messages: [{ role: "user", content: contentParts }],
          response_format: {
            type: "json_schema",
            json_schema: {
              name: "childrens_book_storyboard",
              strict: true,
              schema: {
                type: "object",
                properties: {
                  title: { type: "string" },
                  description: { type: "string" },
                  dedication: { type: "string" },
                  pages: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        pageNumber: { type: "integer" },
                        storyText: { type: "string" },
                        illustrationPrompt: { type: "string" },
                        characterIds: {
                          type: "array",
                          items: { type: "string" },
                        },
                        layout: {
                          type: "string",
                          enum: [
                            "full-bleed-text-bottom",
                            "full-bleed-text-top",
                            "facing-text-left-art-right",
                            "framed-vignette",
                          ],
                        },
                      },
                      required: [
                        "pageNumber",
                        "storyText",
                        "illustrationPrompt",
                        "characterIds",
                        "layout",
                      ],
                      additionalProperties: false,
                    },
                  },
                },
                required: ["title", "description", "dedication", "pages"],
                additionalProperties: false,
              },
            },
          },
        };

        let data: any;
        try {
          data = await openRouterPostJson("/chat/completions", storyboardPayload);
        } catch (schemaErr: any) {
          if (Number(schemaErr?.status || 0) === 400) {
            data = await openRouterPostJson("/chat/completions", {
              model: preset.id,
              messages: [{ role: "user", content: contentParts }],
            });
          } else {
            throw schemaErr;
          }
        }

        const rawText = extractTextFromMessageContent(
          data?.choices?.[0]?.message?.content
        );
        if (!rawText) {
          throw new Error(
            "AI returned an empty storyboard. Please check your source notes and try again."
          );
        }

        const parsed = parseJsonResponse(rawText);
        const allowedLayouts = new Set([
          "full-bleed-text-bottom",
          "full-bleed-text-top",
          "facing-text-left-art-right",
          "framed-vignette",
        ]);

        const pages = Array.isArray(parsed?.pages)
          ? parsed.pages.map((p: any, idx: number) => {
              const rawLayout = String(p?.layout || "").trim();
              let safeLayout = allowedLayouts.has(rawLayout)
                ? rawLayout
                : isFacingDefault
                  ? "facing-text-left-art-right"
                  : "full-bleed-text-bottom";
              // Guarantee every page is illustrated with art when full-bleed mode is selected
              if (!isFacingDefault && safeLayout === "facing-text-left-art-right") {
                safeLayout = "full-bleed-text-bottom";
              }
              const rawPrompt = String(p?.illustrationPrompt || "").trim();
              const hasNoTextClause = /no text|no letters|no words/i.test(rawPrompt);
              const illustrationPrompt = hasNoTextClause
                ? rawPrompt
                : `${rawPrompt} No text, letters, words, logos, or watermarks inside the illustration.`.trim();

              return {
                pageNumber: idx + 1,
                storyText: String(p?.storyText || "").trim(),
                illustrationPrompt,
                characterIds: Array.isArray(p?.characterIds)
                  ? p.characterIds
                      .map((id: any) => String(id))
                      .filter((id: string) => validCharIds.has(id))
                  : [],
                layout: safeLayout,
              };
            })
          : [];

        res.json({
          storyboard: {
            title: String(parsed?.title || "Untitled Storybook").trim(),
            description: String(parsed?.description || "").trim(),
            dedication: String(
              parsed?.dedication || childrensConfig?.dedication || ""
            ).trim(),
            pages,
          },
          usage: extractUsage(data, preset.id),
        });
        return;
      }

      // Standard book outline path (unchanged behavior)
      let promptText = `You are a professional book editor. Analyze the provided source materials to create a comprehensive book outline.

The source material may include text notes, audio transcripts, and visual references (images).
Your job is to find the narrative arc, themes, and key events to structure a cohesive non-fiction or fiction book.

STRUCTURE REQUIREMENTS:
1. Introduction: Include a distinct "Introduction" chapter first (assign it chapterNumber: 0). This section MUST set the context, tone, and hook the reader. It MUST NOT summarize the entire book's plot or ending.
2. Chapter 1: Begin the actual narrative or main content here, following the Introduction.
3. Subsequent Chapters: Develop the story/content step-by-step.

If images are provided, incorporate their visual details (settings, characters, mood) into the descriptions and summaries.

Return ONLY valid JSON matching this exact structure (no markdown fences, no commentary):
{
  "title": "A creative and engaging title for the book",
  "description": "A compelling synopsis of the book",
  "chapters": [
    { "chapterNumber": 0, "title": "Introduction title", "summary": "Detailed points to cover" },
    { "chapterNumber": 1, "title": "Chapter 1 title", "summary": "Detailed plot points to cover" }
  ]
}`;

      if (customInstruction && customInstruction.trim()) {
        promptText += `\n\nIMPORTANT SPECIAL INSTRUCTIONS:\nThe user has provided specific guidance for this outline: "${customInstruction}".\nYou must prioritize this request when structuring the book.`;
      }

      const contentParts = buildMultimodalUserParts(promptText, sources);

      const outlinePayload = {
        model: preset.id,
        messages: [{ role: "user", content: contentParts }],
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "book_outline",
            strict: true,
            schema: {
              type: "object",
              properties: {
                title: {
                  type: "string",
                  description: "A creative and engaging title for the book.",
                },
                description: {
                  type: "string",
                  description: "A synopsis of the book.",
                },
                chapters: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      chapterNumber: { type: "integer" },
                      title: { type: "string" },
                      summary: {
                        type: "string",
                        description:
                          "Detailed plot points to cover in this chapter.",
                      },
                    },
                    required: ["chapterNumber", "title", "summary"],
                    additionalProperties: false,
                  },
                },
              },
              required: ["title", "description", "chapters"],
              additionalProperties: false,
            },
          },
        },
      };

      let data: any;
      try {
        data = await openRouterPostJson("/chat/completions", outlinePayload);
      } catch (schemaErr: any) {
        if (Number(schemaErr?.status || 0) === 400) {
          data = await openRouterPostJson("/chat/completions", {
            model: preset.id,
            messages: [{ role: "user", content: contentParts }],
          });
        } else {
          throw schemaErr;
        }
      }

      const rawText = extractTextFromMessageContent(
        data?.choices?.[0]?.message?.content
      );

      if (!rawText) {
        throw new Error(
          "AI returned an empty response. Please try again or check your source material."
        );
      }

      const outline = parseJsonResponse(rawText);

      res.json({
        outline,
        usage: extractUsage(data, preset.id),
      });
    } catch (error: any) {
      console.error("Outline generation error:", error);
      const formatted = formatApiError(error, "Failed to generate outline.");
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 4. Image Generation (Covers, Standard Sketches, Children's Illustrations & Character Sheets)
  router.post("/image", async (req: Request, res: Response) => {
    try {
      const {
        prompt,
        aspectRatio = "1:1",
        model,
        mode = "cover",
        referenceImages = [],
      } = (req.body || {}) as {
        prompt?: string;
        aspectRatio?: string;
        model?: string;
        mode?: "cover" | "sketch" | "childrens-illustration" | "character-sheet";
        referenceImages?: string[];
      };

      if (!prompt || typeof prompt !== "string") {
        res.status(400).json({ error: "Missing image prompt." });
        return;
      }

      const safeMode = ALLOWED_IMAGE_MODES.has(mode) ? mode : "cover";
      const safeAspectRatio = ALLOWED_ASPECT_RATIOS.has(aspectRatio)
        ? aspectRatio
        : "1:1";
      const preset = resolveAllowedModel("image", model);
      const safeRefs = sanitizeReferenceImages(referenceImages);

      let finalPrompt = prompt.trim().slice(0, 12000);
      if (safeMode === "character-sheet" && safeRefs.length > 0) {
        finalPrompt = `Transform the real person, dog, or pet in the attached reference photo into an adorable, expressive illustrated children's book cartoon character that unmistakably resembles them—preserving exact fur markings, breed, ears, and collar (for pets) or hair color/style, skin tone, facial features, glasses, and outfit (for people)—rendered fully as a hand-illustrated storybook cartoon (NOT a photograph).\n\n${finalPrompt}`;
      } else if (safeMode === "childrens-illustration" && safeRefs.length > 0) {
        finalPrompt = `Use the attached reference image(s) to preserve exact character faces, proportions, outfits, colors, and visual art style.\n\n${finalPrompt}`;
      }

      const buildPayload = (
        includeRefs: boolean,
        includeAspectRatio: boolean
      ) => {
        const userContent: any =
          includeRefs && safeRefs.length > 0
            ? [
                ...safeRefs.map((url) => ({
                  type: "image_url",
                  image_url: { url },
                })),
                { type: "text", text: finalPrompt },
              ]
            : finalPrompt;

        const body: Record<string, any> = {
          model: preset.id,
          modalities: ["image", "text"],
          messages: [
            {
              role: "user",
              content: userContent,
            },
          ],
        };

        if (includeAspectRatio) {
          body.image_config = {
            aspect_ratio: safeAspectRatio,
          };
        }

        return body;
      };

      let data: any;
      let warning: string | undefined;

      try {
        data = await openRouterPostJson(
          "/chat/completions",
          buildPayload(safeRefs.length > 0, true)
        );
      } catch (firstErr: any) {
        const status = Number(firstErr?.status || 0);
        const isParamRejection = status === 400 || status === 422;

        if (isParamRejection && safeRefs.length > 0) {
          warning =
            "Model fell back to text-only character descriptors because reference images were not accepted by this preset.";
          try {
            data = await openRouterPostJson(
              "/chat/completions",
              buildPayload(false, true)
            );
          } catch (secondErr: any) {
            const secondStatus = Number(secondErr?.status || 0);
            if (secondStatus === 400 || secondStatus === 422) {
              warning =
                "Model fell back to default aspect ratio and text descriptors for this preset.";
              data = await openRouterPostJson(
                "/chat/completions",
                buildPayload(false, false)
              );
            } else {
              throw secondErr;
            }
          }
        } else if (isParamRejection) {
          warning =
            "Model fell back to default aspect ratio for this preset.";
          data = await openRouterPostJson(
            "/chat/completions",
            buildPayload(false, false)
          );
        } else {
          throw firstErr;
        }
      }

      const message = data?.choices?.[0]?.message;
      let imageSourceUrl: string | undefined;

      if (Array.isArray(message?.images) && message.images.length > 0) {
        const firstImg = message.images[0];
        imageSourceUrl =
          firstImg?.image_url?.url ||
          firstImg?.url ||
          (firstImg?.b64_json
            ? `data:image/png;base64,${firstImg.b64_json}`
            : undefined);
      }

      if (!imageSourceUrl && Array.isArray(message?.content)) {
        for (const part of message.content) {
          if (part?.type === "image_url" && part?.image_url?.url) {
            imageSourceUrl = part.image_url.url;
            break;
          }
        }
      }

      if (!imageSourceUrl) {
        res
          .status(500)
          .json({ error: "No image data found in OpenRouter response." });
        return;
      }

      let base64Image = "";
      let mimeType = "image/png";

      if (imageSourceUrl.startsWith("data:")) {
        const match = imageSourceUrl.match(/^data:([^;]+);base64,(.+)$/s);
        if (!match) {
          throw new Error("Invalid base64 image data returned by OpenRouter.");
        }
        mimeType = match[1];
        base64Image = match[2];
      } else if (isSafeExternalHttpsUrl(imageSourceUrl)) {
        const imgResp = await fetch(imageSourceUrl, { redirect: "error" });
        if (!imgResp.ok) {
          throw new Error("Failed to download generated image asset.");
        }
        const rawContentType = (imgResp.headers.get("content-type") || "image/png").split(";")[0].trim().toLowerCase();
        if (!rawContentType.startsWith("image/")) {
          throw new Error("Returned asset is not a valid image.");
        }
        mimeType = rawContentType;
        const buf = Buffer.from(await imgResp.arrayBuffer());
        base64Image = buf.toString("base64");
      } else {
        throw new Error("Unsupported image URL returned by model.");
      }

      res.json({
        image: base64Image,
        mimeType,
        warning,
        usage: {
          model: preset.id,
          inputCount: 1,
          outputCount: 0,
          cost:
            typeof data?.usage?.cost === "number" ? data.usage.cost : undefined,
        },
      });
    } catch (error: any) {
      console.error("Image generation error:", error);
      const formatted = formatApiError(error, "Failed to generate image.");
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 5. Chapter Writing
  router.post("/chapter", async (req: Request, res: Response) => {
    try {
      const {
        chapter,
        outline,
        sources = [],
        style = "standard",
        model,
      } = (req.body || {}) as {
        chapter?: ChapterOutlinePayload;
        outline?: BookOutlinePayload;
        sources?: SourcePayload[];
        style?: string;
        model?: string;
      };

      if (!chapter || !outline) {
        res.status(400).json({ error: "Missing chapter or outline data." });
        return;
      }

      const preset = resolveAllowedModel("writing", model);
      const isIntro = chapter.chapterNumber === 0;
      const chapterLabel = isIntro
        ? "Introduction"
        : `Chapter ${chapter.chapterNumber}`;

      const styleInstructions: Record<string, string> = {
        standard: "Write in a clear, engaging, and professional manner.",
        literary: "Use rich descriptions, metaphors, and elevated prose.",
        humorous: "Be witty, light-hearted, and entertaining.",
        technical: "Be precise, factual, and educational.",
        simple:
          "Use simple vocabulary and direct sentence structures for high readability.",
        sarcastic:
          "Write in a highly sarcastic, witty manner with adult humor and a cynical, sharp tone. Do not be afraid to be edgy.",
      };

      const contextIntro = `You are a best-selling author. Write the full content for the ${chapterLabel}: "${chapter.title}".
         
Book Title: ${outline.title}
Book Description: ${outline.description}

Summary/Goals for this section: ${chapter.summary}

Writing Style: ${styleInstructions[style] || styleInstructions["standard"]}

Instructions:
- Write in an engaging, high-quality literary style matching the requested tone.
- Ensure continuity with the overall book theme.
- Use the source material as the factual/narrative basis but expand creatively.
- Format with Markdown (headers, paragraphs). Do NOT repeat the chapter title as an H1 heading at the very top.
- If images are provided in the source material, use them to vividly describe scenes, characters, or items.
${
  isIntro
    ? "- IMPORTANT: This is the Introduction. Focus on setting the stage, introducing the world/characters, and hooking the reader. Do NOT summarize the entire plot."
    : ""
}`;

      const contentParts = buildMultimodalUserParts(contextIntro, sources, 5000);

      const MAX_RETRIES = 3;
      let lastError: any;

      for (let i = 0; i < MAX_RETRIES; i++) {
        try {
          const data = await openRouterPostJson("/chat/completions", {
            model: preset.id,
            messages: [{ role: "user", content: contentParts }],
          });

          const content = extractTextFromMessageContent(
            data?.choices?.[0]?.message?.content
          );

          res.json({
            content,
            usage: extractUsage(data, preset.id),
          });
          return;
        } catch (error: any) {
          lastError = error;
          if (isFatalHttpStatus(Number(error?.status || 0))) {
            throw error;
          }
          console.warn(
            `OpenRouter attempt ${i + 1} failed for chapter ${chapter.chapterNumber}:`,
            error?.message
          );
          await delay(2000 * Math.pow(2, i));
        }
      }

      throw lastError || new Error(`Failed to write ${chapterLabel}.`);
    } catch (error: any) {
      console.error("Chapter writing error:", error);
      const formatted = formatApiError(error, "Failed to write chapter.");
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 6. Chapter & Children's Page Refinement / Polishing
  router.post("/refine", async (req: Request, res: Response) => {
    try {
      const {
        currentContent,
        instruction,
        model,
        mode = "standard",
        storyStyle,
        ageGroup,
      } = (req.body || {}) as {
        currentContent?: string;
        instruction?: string;
        model?: string;
        mode?: "standard" | "childrens-page";
        storyStyle?: string;
        ageGroup?: string;
      };

      if (typeof currentContent !== "string" || !currentContent.trim() || typeof instruction !== "string" || !instruction.trim()) {
        res.status(400).json({ error: "Missing content or instruction." });
        return;
      }

      const preset = resolveAllowedModel("editing", model);
      const isChildrensPage = mode === "childrens-page";

      const prompt = isChildrensPage
        ? `You are an expert children's picture book editor.
Target Age Group: ${ageGroup || "3-5"}
Storytelling Style: ${storyStyle || "rhyming"}

Task: ${instruction}

Current Page Text:
${currentContent}

Rules:
- Keep the text concise, punchy, and tailored for reading aloud to ages ${ageGroup || "3-5"} (typically 1-4 short sentences).
- ${storyStyle === "rhyming" ? "Preserve natural, musical rhyme and bouncy read-aloud meter." : "Keep warm, clear read-aloud rhythm."}
- Return ONLY the rewritten story page text with no markdown headings, quotes, or conversational filler.`
        : `You are an expert book editor.

Task: ${instruction}

Current Text:
${currentContent}

Return ONLY the rewritten text in Markdown format. Do not add conversational filler.`;

      const data = await openRouterPostJson("/chat/completions", {
        model: preset.id,
        messages: [
          {
            role: "user",
            content: prompt,
          },
        ],
      });

      const content =
        extractTextFromMessageContent(data?.choices?.[0]?.message?.content) ||
        currentContent;

      res.json({
        content: content.trim(),
        usage: extractUsage(data, preset.id),
      });
    } catch (error: any) {
      console.error("Refine text error:", error);
      const formatted = formatApiError(error, "Failed to refine chapter text.");
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 7. Text-to-Speech via OpenRouter /audio/speech
  router.post("/speech", async (req: Request, res: Response) => {
    try {
      const { text, voiceName = "Kore", model } = (req.body || {}) as {
        text?: string;
        voiceName?: string;
        model?: string;
      };

      if (!text || typeof text !== "string") {
        res.status(400).json({ error: "Missing text for speech generation." });
        return;
      }

      const preset = resolveAllowedModel("tts", model);
      const safeVoice = normalizeVoice(voiceName);

      const response = await fetch(`${OPENROUTER_BASE_URL}/audio/speech`, {
        method: "POST",
        headers: getOpenRouterHeaders(true),
        body: JSON.stringify({
          model: preset.id,
          input: text.slice(0, 4096),
          voice: safeVoice,
          response_format: "wav",
        }),
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        const err = new Error(
          errData?.error?.message ||
            `Speech generation failed (${response.status})`
        ) as Error & { status?: number };
        err.status = response.status;
        throw err;
      }

      const audioBuffer = Buffer.from(await response.arrayBuffer());
      if (audioBuffer.length === 0) {
        res.status(500).json({ error: "No audio data generated." });
        return;
      }

      res.json({
        audio: audioBuffer.toString("base64"),
        mimeType: response.headers.get("content-type") || "audio/wav",
        usage: {
          model: preset.id,
          inputCount: text.length,
          outputCount: 0,
        },
      });
    } catch (error: any) {
      console.error("TTS generation error:", error);
      const formatted = formatApiError(error, "Failed to generate speech.");
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  return router;
}

const SAFE_REWRITTEN_API_PATH_RE = /^[a-zA-Z0-9/_-]+$/;

export function createApiApp(): express.Express {
  const app = express();
  const jsonParser = express.json({ limit: "50mb" });

  // Restore /api/* paths when Vercel rewrites /api/(.*) -> /api/index?__path=$1
  app.use((req: Request, res: Response, next: NextFunction) => {
    const rawUrl = req.url || "/";
    let parsed: URL;
    try {
      parsed = new URL(rawUrl, "http://localhost");
    } catch {
      res.status(400).json({ error: "Malformed request URL." });
      return;
    }

    const rewrittenPath = parsed.searchParams.get("__path");
    if (rewrittenPath !== null) {
      const cleaned = rewrittenPath.replace(/^\/+/, "");
      if (
        !cleaned ||
        cleaned.includes("..") ||
        cleaned.includes("//") ||
        !SAFE_REWRITTEN_API_PATH_RE.test(cleaned)
      ) {
        res.status(400).json({ error: "Invalid API route path." });
        return;
      }

      parsed.searchParams.delete("__path");
      const remainingQuery = parsed.searchParams.toString();
      req.url = `/api/${cleaned}${remainingQuery ? `?${remainingQuery}` : ""}`;
    }

    next();
  });

  app.use((req: Request, res: Response, next: NextFunction) => {
    // If a serverless host already consumed the body stream and pre-parsed req.body,
    // avoid hanging in body-parser while leaving live streams untouched for express.json().
    if (req.readableEnded) {
      const existingBody = (req as Request & { body?: unknown }).body;
      if (typeof existingBody === "string" && existingBody.trim()) {
        try {
          req.body = JSON.parse(existingBody);
        } catch {
          res.status(400).json({ error: "Invalid JSON request body." });
          return;
        }
      }
      if (req.body !== undefined) {
        next();
        return;
      }
    }
    jsonParser(req, res, next);
  });

  const aiRouter = createAiRouter();
  app.use("/api/ai", aiRouter);
  app.use("/ai", aiRouter);

  const handleHealth = (_req: Request, res: Response) => {
    res.json({
      ok: true,
      configured: Boolean(process.env.OPENROUTER_API_KEY?.trim()),
    });
  };

  app.get("/api/health", handleHealth);
  app.get("/health", handleHealth);

  app.use("/api", (_req: Request, res: Response) => {
    res.status(404).json({ error: "API endpoint not found." });
  });

  app.use(
    (
      err: any,
      req: Request,
      res: Response,
      next: NextFunction
    ) => {
      if (!err) {
        next();
        return;
      }
      if (res.headersSent) {
        next(err);
        return;
      }
      const status = Number(err.status || err.statusCode || 500);
      if (err.type === "entity.too.large" || status === 413) {
        res.status(413).json({
          error:
            "Request payload is too large. Try using fewer or smaller images.",
        });
        return;
      }
      if (err.type === "entity.parse.failed" || (err instanceof SyntaxError && status === 400)) {
        res.status(400).json({ error: "Invalid JSON request payload." });
        return;
      }
      if (req.path.startsWith("/api") || req.path.startsWith("/ai")) {
        res.status(status >= 400 && status < 600 ? status : 500).json({
          error:
            typeof err.message === "string" && err.message
              ? err.message
              : "Unexpected server error.",
        });
        return;
      }
      next(err);
    }
  );

  return app;
}
