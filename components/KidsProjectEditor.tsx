import React, { useEffect, useState } from 'react';
import {
  BookOutline,
  BookProject,
  CharacterBibleEntry,
  ChildrensConfig,
  CloudExportRecord,
  PicturePage,
  User,
  VaultCharacter,
} from '../types';
import {
  generateChildrensStoryboard,
  generateImageWithMeta,
} from '../services/ai';
import { getUserDefaultAuthorName } from '../services/cloud';
import {
  ModelPreferences,
  ModelPreferencesService,
  findPreset,
} from '../services/models';
import {
  composeChildrensCoverPrompt,
  compressImageBase64,
  createDefaultChildrensConfig,
  getTrimSpec,
} from '../services/kidsPresets';
import { collectOrderedReferencesForCover } from '../services/characterVault';
import { KidsProjectSetup } from './KidsProjectSetup';
import { KidsStoryboardBuilder } from './KidsStoryboardBuilder';
import { KidsBookStudio } from './KidsBookStudio';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronLeft,
  Palette,
  Sliders,
  Sparkles,
} from 'lucide-react';

interface KidsProjectEditorProps {
  project: BookProject;
  onUpdateProject: (project: BookProject) => void;
  onBack: () => void;
  user?: User;
  onOpenModels?: () => void;
  vaultCharacters?: VaultCharacter[];
  onSaveVaultCharacter?: (character: VaultCharacter) => void;
  onExportSaved?: (record: CloudExportRecord) => void;
}

const KIDS_STEPS = [
  { id: 0, title: 'Story & Characters', shortTitle: 'Story', icon: Sparkles },
  { id: 1, title: 'Storyboard & Cover', shortTitle: 'Board', icon: BookOpen },
  { id: 2, title: 'Illustrated Studio', shortTitle: 'Studio', icon: Palette },
];

const generateId = () => {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
};

export const KidsProjectEditor: React.FC<KidsProjectEditorProps> = ({
  project,
  onUpdateProject,
  onBack,
  user,
  onOpenModels,
  vaultCharacters = [],
  onSaveVaultCharacter,
  onExportSaved,
}) => {
  const [localTitle, setLocalTitle] = useState(project.title);
  const [isGeneratingStoryboard, setIsGeneratingStoryboard] = useState(false);
  const [isGeneratingCover, setIsGeneratingCover] = useState(false);
  const [preferredLayoutMode, setPreferredLayoutMode] = useState<
    'facing' | 'full-bleed'
  >('full-bleed');
  const [error, setError] = useState<string | null>(null);
  const [modelPrefs, setModelPrefs] = useState<ModelPreferences>(() =>
    ModelPreferencesService.getPreferences()
  );

  useEffect(() => {
    return ModelPreferencesService.subscribe(setModelPrefs);
  }, []);

  useEffect(() => {
    setLocalTitle(project.title);
  }, [project.id, project.title]);

  const activeWritingPreset = findPreset('writing', modelPrefs.writing);
  const config = createDefaultChildrensConfig(project.childrensConfig);
  const characterBible = project.characterBible || [];
  const picturePages = project.picturePages || [];

  const updateProject = (updates: Partial<BookProject>) => {
    onUpdateProject({
      ...project,
      bookType: 'childrens',
      childrensConfig: config,
      ...updates,
      lastModified: Date.now(),
    });
  };

  const handleUpdateConfig = (updates: Partial<ChildrensConfig>) => {
    updateProject({
      childrensConfig: {
        ...config,
        ...updates,
        typography: updates.typography
          ? { ...config.typography, ...updates.typography }
          : config.typography,
      },
    });
  };

  const accountAuthorName = getUserDefaultAuthorName(user);
  const effectiveAuthorName =
    project.authorName !== undefined ? project.authorName : accountAuthorName;

  const handleAuthorNameChange = (name: string) => {
    localStorage.setItem('lore_author_name', name);
    updateProject({ authorName: name });
  };

  const handleTitleBlur = () => {
    if (localTitle !== project.title) {
      updateProject({
        title: localTitle,
        outline: project.outline
          ? { ...project.outline, title: localTitle }
          : project.outline,
      });
    }
  };

  const handleGenerateStoryboard = async () => {
    if (project.sources.length === 0) return;
    setIsGeneratingStoryboard(true);
    setError(null);
    try {
      const result = await generateChildrensStoryboard(
        project.sources,
        config,
        characterBible,
        project.customInstruction,
        preferredLayoutMode
      );

      const newPages: PicturePage[] = result.pages.map((p, idx) => ({
        id: generateId(),
        pageNumber: idx + 1,
        storyText: p.storyText,
        illustrationPrompt: p.illustrationPrompt,
        characterIds: p.characterIds,
        layout: p.layout,
        imageStatus: 'idle',
      }));

      const nextOutline: BookOutline = {
        title: result.title || project.title,
        description: result.description || '',
        chapters: newPages.map((p) => ({
          chapterNumber: p.pageNumber,
          title: `Page ${p.pageNumber}`,
          summary: p.storyText,
        })),
        coverImage: project.outline?.coverImage,
      };

      updateProject({
        title: nextOutline.title,
        outline: nextOutline,
        picturePages: newPages,
        childrensConfig: {
          ...config,
          dedication: result.dedication || config.dedication || '',
        },
        currentStep: 1,
      });
      setLocalTitle(nextOutline.title);
    } catch (e: any) {
      setError(e?.message || 'Failed to generate storyboard.');
    } finally {
      setIsGeneratingStoryboard(false);
    }
  };

  const handleGenerateCover = async () => {
    if (!project.outline) return;
    setIsGeneratingCover(true);
    setError(null);
    try {
      const trim = getTrimSpec(config.trimSize);
      const { referenceImages, referenceLabels, charRefIndexMap } =
        collectOrderedReferencesForCover(characterBible);
      const prompt = composeChildrensCoverPrompt(
        project.outline.title,
        project.outline.description,
        effectiveAuthorName,
        config,
        characterBible,
        referenceLabels,
        charRefIndexMap
      );

      const res = await generateImageWithMeta(prompt, trim.aspectRatio, {
        mode: 'cover',
        referenceImages,
        referenceLabels,
      });
      const compressed = await compressImageBase64(res.image, 1800, 0.92);

      updateProject({
        outline: {
          ...project.outline,
          coverImage: compressed,
        },
      });
    } catch (e: any) {
      setError(e?.message || 'Failed to generate cover art.');
    } finally {
      setIsGeneratingCover(false);
    }
  };

  const navigateStep = (step: number) => {
    if (step <= project.currentStep) {
      updateProject({ currentStep: step });
    } else {
      if (step === 1 && picturePages.length > 0) {
        updateProject({ currentStep: 1 });
      }
      if (step === 2 && picturePages.length > 0) {
        updateProject({ currentStep: 2 });
      }
    }
  };

  const handleUpdateOutline = (updatedOutline: BookOutline) => {
    setLocalTitle(updatedOutline.title);
    updateProject({
      title: updatedOutline.title,
      outline: updatedOutline,
    });
  };

  return (
    <div className="min-h-[100dvh] bg-white flex flex-col text-slate-900">
      {/* Top Bar */}
      <div className="border-b border-slate-200 bg-white md:bg-white/95 md:backdrop-blur-md sticky top-0 z-40 pt-safe">
        <div className="h-14 sm:h-16 flex items-center px-2.5 sm:px-4 md:px-6 gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={onBack}
            className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:p-2 -ml-0.5 text-slate-600 hover:text-blue-700 hover:bg-blue-50 rounded-xl sm:rounded-lg transition-colors flex items-center justify-center gap-1 text-sm font-medium group shrink-0"
            aria-label="Back to Library"
          >
            <ChevronLeft
              size={21}
              className="group-hover:-translate-x-0.5 transition-transform"
            />
            <span className="hidden sm:inline">Library</span>
          </button>

          <div className="h-5 w-px bg-slate-200 mx-0.5 sm:mx-2 shrink-0" />

          <span className="hidden lg:inline-flex items-center gap-1 text-amber-800 text-xs font-semibold shrink-0">
            <Palette size={13} />
            Children&apos;s Book
          </span>

          <input
            value={localTitle}
            onChange={(e) => setLocalTitle(e.target.value)}
            onBlur={handleTitleBlur}
            className="font-serif font-bold text-base sm:text-lg leading-normal text-slate-900 bg-transparent border border-transparent hover:border-slate-200 focus:border-blue-400 focus:ring-0 px-2 sm:px-3 py-1.5 min-w-0 flex-1 max-w-lg rounded-md transition-all truncate"
          />

          <div className="hidden sm:block flex-1" />

          {onOpenModels && (
            <button
              type="button"
              onClick={onOpenModels}
              className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 flex items-center justify-center gap-1.5 text-xs font-medium sm:px-2.5 sm:py-2 rounded-xl sm:rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 hover:text-blue-700 text-slate-600 transition-all shrink-0"
              title="Configure OpenRouter AI Models"
              aria-label="Configure OpenRouter AI Models"
            >
              <Sliders size={16} className="text-blue-600" />
              <span className="hidden sm:inline max-w-[140px] truncate">
                {activeWritingPreset.name}
              </span>
            </button>
          )}

          {/* Desktop 3-Step Progress */}
          <div className="hidden md:flex items-center gap-1.5 bg-slate-50 p-1 rounded-lg border border-slate-100 shrink-0 ml-2">
            {KIDS_STEPS.map((step, idx) => {
              const isActive = project.currentStep === step.id;
              const isCompleted = project.currentStep > step.id;
              const hasData =
                (step.id === 1 && picturePages.length > 0) ||
                (step.id === 2 && picturePages.length > 0);
              const canClick = isCompleted || isActive || hasData;

              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => canClick && navigateStep(step.id)}
                  disabled={!canClick}
                  className={`flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md transition-all ${
                    isActive
                      ? 'bg-white text-blue-700 shadow-sm border border-slate-200'
                      : canClick || isCompleted
                        ? 'text-blue-600 hover:bg-blue-50'
                        : 'text-slate-400 cursor-not-allowed'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] ${
                      isActive
                        ? 'bg-blue-100 text-blue-700'
                        : isCompleted || hasData
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-200 text-slate-500'
                    }`}
                  >
                    {isCompleted || hasData ? (
                      <Check size={8} strokeWidth={3} />
                    ) : (
                      idx + 1
                    )}
                  </span>
                  {step.title}
                </button>
              );
            })}
          </div>
        </div>

        {/* Mobile Step Switcher Bar */}
        <div className="md:hidden grid grid-cols-3 gap-1.5 px-3 pb-2.5 pt-0.5 bg-white">
          {KIDS_STEPS.map((step, idx) => {
            const isActive = project.currentStep === step.id;
            const isCompleted = project.currentStep > step.id;
            const hasData =
              (step.id === 1 && picturePages.length > 0) ||
              (step.id === 2 && picturePages.length > 0);
            const canClick = isCompleted || isActive || hasData;

            return (
              <button
                key={step.id}
                type="button"
                onClick={() => canClick && navigateStep(step.id)}
                disabled={!canClick}
                className={`min-h-[40px] flex items-center justify-center gap-1.5 text-xs font-semibold px-2 rounded-xl border transition-all whitespace-nowrap ${
                  isActive
                    ? 'bg-blue-50 text-blue-800 border-blue-200'
                    : canClick
                      ? 'bg-slate-50 text-slate-600 border-slate-200/80'
                      : 'bg-slate-50/50 text-slate-300 border-transparent cursor-not-allowed'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] shrink-0 ${
                    isActive || isCompleted || hasData
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-200 text-slate-400'
                  }`}
                >
                  {isCompleted || hasData ? (
                    <Check size={8} strokeWidth={3} />
                  ) : (
                    idx + 1
                  )}
                </span>
                <span className="truncate">{step.shortTitle}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Workspace — native document scroll prevents nested scroll traps on Android/iOS */}
      <div className="flex-1 bg-white">
        {error && (
          <div className="bg-red-50 border-b border-red-200 p-4 sticky top-0 z-40 flex items-center gap-3">
            <AlertTriangle className="text-red-600 shrink-0" size={20} />
            <div className="flex-1 text-red-800 text-sm font-medium">{error}</div>
            <button
              type="button"
              onClick={() => setError(null)}
              className="text-red-500 hover:text-red-800 font-bold text-sm"
            >
              Dismiss
            </button>
          </div>
        )}

        <div
          className={`mx-auto transition-all ${
            project.currentStep === 2
              ? 'max-w-full p-0 md:px-4 md:py-4'
              : 'max-w-6xl px-4 py-6 pb-24 pb-safe md:px-6 md:py-10'
          }`}
        >
          {project.currentStep === 0 && (
            <KidsProjectSetup
              project={project}
              config={config}
              characterBible={characterBible}
              vaultCharacters={vaultCharacters}
              onSaveVaultCharacter={onSaveVaultCharacter}
              onUpdateProject={updateProject}
              onUpdateConfig={handleUpdateConfig}
              onUpdateCharacterBible={(chars: CharacterBibleEntry[]) =>
                updateProject({ characterBible: chars })
              }
              onAuthorNameChange={handleAuthorNameChange}
              accountAuthorName={accountAuthorName}
              preferredLayoutMode={preferredLayoutMode}
              onPreferredLayoutModeChange={setPreferredLayoutMode}
              onGenerateStoryboard={handleGenerateStoryboard}
              isGeneratingStoryboard={isGeneratingStoryboard}
              onError={setError}
            />
          )}

          {project.currentStep === 1 && (
            <KidsStoryboardBuilder
              outline={
                project.outline || {
                  title: project.title,
                  description: '',
                  chapters: [],
                }
              }
              config={config}
              characterBible={characterBible}
              pages={picturePages}
              authorName={effectiveAuthorName}
              onAuthorNameChange={handleAuthorNameChange}
              onUpdateOutline={handleUpdateOutline}
              onUpdateConfig={handleUpdateConfig}
              onUpdatePages={(nextPages) =>
                updateProject({ picturePages: nextPages })
              }
              onRegenerateStoryboard={handleGenerateStoryboard}
              isRegenerating={isGeneratingStoryboard}
              onGenerateCover={handleGenerateCover}
              isGeneratingCover={isGeneratingCover}
              onContinueToStudio={() => updateProject({ currentStep: 2 })}
            />
          )}

          {project.currentStep === 2 && (
            <KidsBookStudio
              project={project}
              config={config}
              characterBible={characterBible}
              pages={picturePages}
              user={user}
              onUpdateProject={updateProject}
              onUpdateConfig={handleUpdateConfig}
              onUpdatePages={(nextPages) =>
                updateProject({ picturePages: nextPages })
              }
              onGenerateCover={handleGenerateCover}
              isGeneratingCover={isGeneratingCover}
              onExportSaved={onExportSaved}
            />
          )}
        </div>
      </div>
    </div>
  );
};
