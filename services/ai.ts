import {
  BookOutline,
  ChapterOutline,
  CharacterBibleEntry,
  ChildrensConfig,
  MarketTrendIdea,
  PicturePageLayout,
  Source,
  WritingStyle,
} from '../types';
import { PricingService } from './pricing';
import { ModelPreferencesService } from './models';
import { ImageAspectRatio } from './kidsPresets';

export interface TrendResult {
  summary?: string;
  trends: MarketTrendIdea[];
  content: string;
  sources: { title: string; uri: string }[];
}

export interface GeneratedStoryboardResult {
  title: string;
  description: string;
  dedication: string;
  pages: Array<{
    pageNumber: number;
    storyText: string;
    illustrationPrompt: string;
    characterIds: string[];
    layout: PicturePageLayout;
  }>;
}

export interface GeneratedImageResult {
  image: string;
  mimeType?: string;
  warning?: string;
}

export type ImageGenerationMode =
  | 'cover'
  | 'sketch'
  | 'childrens-illustration'
  | 'character-sheet';

interface UsagePayload {
  model: string;
  inputCount: number;
  outputCount: number;
  cost?: number;
}

async function postAI<T extends { usage?: UsagePayload | null }>(
  endpoint: string,
  payload: unknown = {}
): Promise<T> {
  const response = await fetch(`/api/ai/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const err = new Error(
      data?.error || `Request failed (${response.status})`
    ) as Error & { status?: number };
    err.status = response.status;
    throw err;
  }

  if (data?.usage) {
    PricingService.trackUsage(
      data.usage.model,
      data.usage.inputCount || 0,
      data.usage.outputCount || 0,
      data.usage.cost
    );
  }

  return data as T;
}

export const researchBookTrends = async (
  categoryOrModel?: 'standard' | 'childrens' | string,
  modelOverride?: string
): Promise<TrendResult> => {
  const isCategory =
    categoryOrModel === 'standard' || categoryOrModel === 'childrens';
  const category: 'standard' | 'childrens' = isCategory
    ? categoryOrModel
    : 'standard';
  const model =
    (isCategory ? modelOverride : categoryOrModel) ||
    ModelPreferencesService.getPreferences().editing;

  const data = await postAI<{
    summary?: string;
    trends?: MarketTrendIdea[];
    content: string;
    sources: { title: string; uri: string }[];
    usage?: UsagePayload | null;
  }>('trends', { model, category });

  return {
    summary: data.summary || '',
    trends: Array.isArray(data.trends) ? data.trends : [],
    content: data.content || 'No trends found.',
    sources: data.sources || [],
  };
};

export const transcribeAudio = async (
  base64Audio: string,
  mimeType: string,
  modelOverride?: string
): Promise<string> => {
  const model =
    modelOverride || ModelPreferencesService.getPreferences().transcription;
  const data = await postAI<{ text: string; usage?: UsagePayload | null }>(
    'transcribe',
    { base64Audio, mimeType, model }
  );
  return data.text || '';
};

export const extractCharactersFromNotes = async (
  sources: Source[],
  childrensConfig?: ChildrensConfig,
  modelOverride?: string
): Promise<Array<{ name: string; role: string; visualDescriptor: string }>> => {
  const model = modelOverride || ModelPreferencesService.getPreferences().writing;
  const data = await postAI<{
    characters: Array<{ name: string; role: string; visualDescriptor: string }>;
    usage?: UsagePayload | null;
  }>('characters', { sources, childrensConfig, model });
  return Array.isArray(data.characters) ? data.characters : [];
};

export interface PhotoCharacterDescription {
  suggestedName: string;
  subjectType: 'pet' | 'person' | 'character';
  visualDescriptor: string;
}

export const describeCharacterFromPhoto = async (
  photoBase64: string,
  options?: {
    name?: string;
    role?: string;
    artStylePrompt?: string;
    modelOverride?: string;
  }
): Promise<PhotoCharacterDescription> => {
  const model =
    options?.modelOverride || ModelPreferencesService.getPreferences().writing;
  const data = await postAI<{
    suggestedName: string;
    subjectType: 'pet' | 'person' | 'character';
    visualDescriptor: string;
    usage?: UsagePayload | null;
  }>('character-from-photo', {
    photoBase64,
    name: options?.name,
    role: options?.role,
    artStylePrompt: options?.artStylePrompt,
    model,
  });
  return {
    suggestedName: data.suggestedName || options?.name || 'Storybook Friend',
    subjectType: data.subjectType || 'character',
    visualDescriptor: data.visualDescriptor || '',
  };
};

export const generateOutline = async (
  sources: Source[],
  customInstruction?: string,
  modelOverride?: string
): Promise<BookOutline> => {
  const model = modelOverride || ModelPreferencesService.getPreferences().writing;
  const data = await postAI<{
    outline: BookOutline;
    usage?: UsagePayload | null;
  }>('outline', { sources, customInstruction, model, mode: 'standard' });
  return data.outline;
};

export const generateChildrensStoryboard = async (
  sources: Source[],
  childrensConfig: ChildrensConfig,
  characterBible: CharacterBibleEntry[],
  customInstruction?: string,
  preferredLayoutMode: 'facing' | 'full-bleed' = 'full-bleed',
  modelOverride?: string
): Promise<GeneratedStoryboardResult> => {
  const model = modelOverride || ModelPreferencesService.getPreferences().writing;
  const compactBible = characterBible.map((c) => ({
    id: c.id,
    name: c.name,
    role: c.role,
    visualDescriptor: c.visualDescriptor,
  }));
  const data = await postAI<{
    storyboard: GeneratedStoryboardResult;
    usage?: UsagePayload | null;
  }>('outline', {
    sources,
    customInstruction,
    model,
    mode: 'childrens-storyboard',
    childrensConfig,
    characterBible: compactBible,
    preferredLayoutMode,
  });
  return data.storyboard;
};

export const generateImageWithMeta = async (
  prompt: string,
  aspectRatio: ImageAspectRatio = '1:1',
  options?: {
    modelOverride?: string;
    mode?: ImageGenerationMode;
    referenceImages?: string[];
  }
): Promise<GeneratedImageResult> => {
  const model =
    options?.modelOverride || ModelPreferencesService.getPreferences().image;
  const data = await postAI<{
    image: string;
    mimeType?: string;
    warning?: string;
    usage?: UsagePayload | null;
  }>('image', {
    prompt,
    aspectRatio,
    model,
    mode: options?.mode || 'cover',
    referenceImages: options?.referenceImages || [],
  });
  return {
    image: data.image,
    mimeType: data.mimeType,
    warning: data.warning,
  };
};

export const generateImage = async (
  prompt: string,
  aspectRatio: ImageAspectRatio = '1:1',
  modelOverride?: string
): Promise<string> => {
  const result = await generateImageWithMeta(prompt, aspectRatio, {
    modelOverride,
    mode: 'cover',
  });
  return result.image;
};

export const writeChapter = async (
  chapter: ChapterOutline,
  outline: BookOutline,
  sources: Source[],
  style: WritingStyle = 'standard',
  modelOverride?: string
): Promise<string> => {
  const model = modelOverride || ModelPreferencesService.getPreferences().writing;
  const data = await postAI<{
    content: string;
    usage?: UsagePayload | null;
  }>('chapter', { chapter, outline, sources, style, model });
  return data.content || '';
};

export const refineChapterText = async (
  currentContent: string,
  instruction: string,
  modelOverride?: string,
  options?: {
    mode?: 'standard' | 'childrens-page';
    storyStyle?: string;
    ageGroup?: string;
  }
): Promise<string> => {
  const model = modelOverride || ModelPreferencesService.getPreferences().editing;
  const data = await postAI<{
    content: string;
    usage?: UsagePayload | null;
  }>('refine', {
    currentContent,
    instruction,
    model,
    mode: options?.mode || 'standard',
    storyStyle: options?.storyStyle,
    ageGroup: options?.ageGroup,
  });
  return data.content || currentContent;
};

export const generateSpeech = async (
  text: string,
  voiceName: string = 'Kore',
  modelOverride?: string
): Promise<string> => {
  const model = modelOverride || ModelPreferencesService.getPreferences().tts;
  const data = await postAI<{
    audio: string;
    mimeType?: string;
    usage?: UsagePayload | null;
  }>('speech', { text, voiceName, model });
  return data.audio || '';
};
