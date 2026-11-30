
import React, { useState, useEffect, useRef } from 'react';
import { BookProject, BookOutline, ChapterContent, CloudExportRecord, WritingStyle, User } from '../types';
import { generateOutline, generateImage } from '../services/ai';
import { getUserDefaultAuthorName } from '../services/cloud';
import {
  ModelPreferences,
  ModelPreferencesService,
  findPreset,
  getPresetsForTask,
} from '../services/models';
import { SourceInput } from './SourceInput';
import { OutlineBuilder } from './OutlineBuilder';
import { BookReader } from './BookReader';
import { BookOpen, PenTool, FileAudio, ArrowRight, ChevronLeft, Check, Wand2, Feather, AlertTriangle, Sparkles, Sliders, User as UserIcon } from 'lucide-react';

interface ProjectEditorProps {
  project: BookProject;
  onUpdateProject: (project: BookProject) => void;
  onBack: () => void;
  onStartGeneration: (style: WritingStyle) => void;
  isGeneratingGlobal: boolean;
  user?: User;
  onOpenModels?: () => void;
  onExportSaved?: (record: CloudExportRecord) => void;
}

const STEPS = [
  { id: 0, title: 'Materials', icon: FileAudio },
  { id: 1, title: 'Outline', icon: BookOpen },
  { id: 2, title: 'Manuscript', icon: PenTool },
];

const WRITING_STYLES: {id: WritingStyle, name: string, description: string}[] = [
  { id: 'standard', name: 'Balanced', description: 'Clear, engaging, and professional.' },
  { id: 'literary', name: 'Literary', description: 'Rich descriptions, metaphoric, and elevated prose.' },
  { id: 'humorous', name: 'Witty', description: 'Light-hearted, clever, and entertaining.' },
  { id: 'sarcastic', name: 'Edgy', description: 'Sharp wit, heavy sarcasm, and adult humor.' },
  { id: 'technical', name: 'Technical', description: 'Precise, factual, and educational.' },
  { id: 'simple', name: 'Accessible', description: 'Easy to read, simple vocabulary, direct.' },
];

export const ProjectEditor: React.FC<ProjectEditorProps> = ({ 
  project, 
  onUpdateProject, 
  onBack,
  onStartGeneration,
  isGeneratingGlobal,
  user,
  onOpenModels,
  onExportSaved
}) => {
  const [isProcessing, setIsProcessing] = useState(false);
  const [localTitle, setLocalTitle] = useState(project.title);
  const [selectedStyle, setSelectedStyle] = useState<WritingStyle>(
    project.writingStyle || 'standard'
  );
  const [error, setError] = useState<string | null>(null);
  const [modelPrefs, setModelPrefs] = useState<ModelPreferences>(() =>
    ModelPreferencesService.getPreferences()
  );

  useEffect(() => {
    return ModelPreferencesService.subscribe(setModelPrefs);
  }, []);

  const activeWritingPreset = findPreset('writing', modelPrefs.writing);
  const writingPresets = getPresetsForTask('writing');

  // Sync title & writing style if project changes externally
  useEffect(() => {
    setLocalTitle(project.title);
  }, [project.id, project.title]);

  useEffect(() => {
    setSelectedStyle(project.writingStyle || 'standard');
  }, [project.id, project.writingStyle]);

  // Auto-start generation when entering Step 2 if chapters are empty or missing
  useEffect(() => {
    if (project.currentStep === 2 && project.outline) {
       const needsGeneration = project.chapters.length === 0 || project.chapters.length < project.outline.chapters.length;
       
       if (needsGeneration && !isProcessing && !isGeneratingGlobal && !error) {
         onStartGeneration(selectedStyle);
       }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.currentStep, project.outline]);

  const updateProject = (updates: Partial<BookProject>) => {
    onUpdateProject({
      ...project,
      ...updates,
      lastModified: Date.now()
    });
  };

  const handleTitleBlur = () => {
     if (localTitle !== project.title) {
       updateProject({ title: localTitle });
     }
  };

  const handleCreateOutline = async () => {
    if (project.sources.length === 0) return;
    setIsProcessing(true);
    setError(null);
    try {
      const generatedOutline = await generateOutline(project.sources, project.customInstruction);
      updateProject({
        outline: generatedOutline,
        chapters: [],
        currentStep: 1,
        title: generatedOutline.title
      });
      setLocalTitle(generatedOutline.title);
    } catch (e: any) {
      setError(e.message || "Failed to generate outline.");
    } finally {
      setIsProcessing(false);
    }
  };

  const accountAuthorName = getUserDefaultAuthorName(user);
  const effectiveAuthorName = project.authorName !== undefined ? project.authorName : accountAuthorName;

  const handleAuthorNameChange = (name: string) => {
    localStorage.setItem('lore_author_name', name);
    updateProject({ authorName: name });
  };

  const handleGenerateCover = async () => {
    if (!project.outline) return;
    setIsProcessing(true);
    setError(null);
    try {
      const trimmedAuthor = (effectiveAuthorName || '').trim();
      const authorInstruction = trimmedAuthor
        ? `Author / Writer Credit: Place the author's name "${trimmedAuthor}" cleanly at the bottom center of the cover (e.g., "BY ${trimmedAuthor.toUpperCase()}" or "${trimmedAuthor}") in legible, balanced typography matching the cover style. Spell "${trimmedAuthor}" with exact accuracy.`
        : `Do NOT invent or add any placeholder author name.`;

      const prompt = `Create a flat 2D front cover design for a book titled "${project.outline.title}". 
      Description: ${project.outline.description}. 
      Style: Minimalist, modern, striking typography, best-selling aesthetic.
      ${authorInstruction}
      IMPORTANT: This must be a flat, rectangular 2D image suitable for printing. Do NOT render a 3D book object, do NOT show a book spine, and do NOT place the book on a table or background surface. Just the artwork itself.`;
      
      const base64Image = await generateImage(prompt, '3:4'); 
      updateProject({
        outline: {
          ...project.outline,
          coverImage: base64Image
        }
      });
    } catch (e: any) {
      console.error("Cover generation failed", e);
      setError("Failed to generate cover image. " + e.message);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleUpdateOutline = (updatedOutline: BookOutline) => {
    updateProject({ outline: updatedOutline });
  };

  const navigateStep = (step: number) => {
    if (step <= project.currentStep) {
      updateProject({ currentStep: step });
    } else {
      if (step === 1 && project.outline) updateProject({ currentStep: 1 });
      if (step === 2 && project.outline && project.chapters.length > 0) updateProject({ currentStep: 2 });
    }
  };

  return (
    <div className="min-h-[100dvh] bg-white flex flex-col print:block text-slate-900">
      
      {/* Top Bar */}
      <div className="border-b border-slate-200 bg-white md:bg-white/95 md:backdrop-blur-md sticky top-0 z-40 print:hidden no-print pt-safe">
        <div className="h-14 sm:h-16 flex items-center px-2.5 sm:px-4 md:px-6 gap-1.5 sm:gap-2">
          <button 
            onClick={onBack}
            className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:p-2 -ml-0.5 text-slate-600 hover:text-blue-700 hover:bg-blue-50 rounded-xl sm:rounded-lg transition-colors flex items-center justify-center gap-1 text-sm font-medium group shrink-0"
            aria-label="Back to Library"
          >
            <ChevronLeft size={21} className="group-hover:-translate-x-0.5 transition-transform" />
            <span className="hidden sm:inline">Library</span>
          </button>
          
          <div className="h-5 w-px bg-slate-200 mx-0.5 sm:mx-2 shrink-0"></div>

          <input 
            value={localTitle}
            onChange={(e) => setLocalTitle(e.target.value)}
            onBlur={handleTitleBlur}
            className="font-serif font-bold text-base sm:text-lg leading-normal text-slate-900 bg-transparent border border-transparent hover:border-slate-200 focus:border-blue-400 focus:ring-0 px-2 sm:px-3 py-1.5 min-w-0 flex-1 max-w-lg rounded-md transition-all truncate"
          />

          <div className="hidden sm:block flex-1"></div>

          {onOpenModels && (
            <button
              onClick={onOpenModels}
              className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 flex items-center justify-center gap-1.5 text-xs font-medium sm:px-2.5 sm:py-2 rounded-xl sm:rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 hover:text-blue-700 text-slate-600 transition-all shrink-0"
              title="Configure OpenRouter AI Models"
              aria-label="Configure OpenRouter AI Models"
            >
              <Sliders size={16} className="text-blue-600" />
              <span className="hidden sm:inline max-w-[140px] truncate">{activeWritingPreset.name}</span>
            </button>
          )}

          {/* Desktop Step Progress */}
          <div className="hidden md:flex items-center gap-2 bg-slate-50 p-1 rounded-lg border border-slate-100 shrink-0 ml-2">
              {STEPS.map((step, idx) => {
                 const isActive = project.currentStep === step.id;
                 const isCompleted = project.currentStep > step.id;
                 const hasData = (step.id === 1 && !!project.outline) || (step.id === 2 && project.chapters.length > 0);
                 const canClick = isCompleted || isActive || hasData;

                 return (
                   <button
                     key={step.id}
                     onClick={() => canClick && navigateStep(step.id)}
                     disabled={!canClick}
                     className={`flex items-center gap-2 text-xs font-medium px-3 py-1.5 rounded-md transition-all whitespace-nowrap ${
                       isActive ? 'bg-white text-blue-700 shadow-sm border border-slate-200' : 
                       (canClick || isCompleted) ? 'text-blue-600 hover:bg-blue-50' : 'text-slate-400 cursor-not-allowed'
                     }`}
                   >
                      <span className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] ${isActive ? 'bg-blue-100 text-blue-700' : (isCompleted || hasData) ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-500'}`}>
                        {(isCompleted || hasData) ? <Check size={8} strokeWidth={3} /> : idx + 1}
                      </span>
                      {step.title}
                   </button>
                 )
              })}
          </div>
        </div>

        {/* Mobile Step Switcher Bar */}
        <div className="md:hidden grid grid-cols-3 gap-1.5 px-3 pb-2.5 pt-0.5 bg-white">
          {STEPS.map((step, idx) => {
            const isActive = project.currentStep === step.id;
            const isCompleted = project.currentStep > step.id;
            const hasData = (step.id === 1 && !!project.outline) || (step.id === 2 && project.chapters.length > 0);
            const canClick = isCompleted || isActive || hasData;

            return (
              <button
                key={step.id}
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
                <span className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] shrink-0 ${isActive ? 'bg-blue-600 text-white' : (isCompleted || hasData) ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-400'}`}>
                  {(isCompleted || hasData) ? <Check size={8} strokeWidth={3} /> : idx + 1}
                </span>
                <span className="truncate">{step.title}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Workspace — native document scroll prevents nested scroll traps on Android/iOS */}
      <div className="flex-1 bg-white print:overflow-visible">
        {error && (
            <div className="bg-red-50 border-b border-red-200 p-4 sticky top-0 z-40 flex items-center gap-3 animate-in slide-in-from-top-2">
                <AlertTriangle className="text-red-600 shrink-0" size={20} />
                <div className="flex-1 text-red-800 text-sm font-medium">{error}</div>
                <button onClick={() => setError(null)} className="text-red-500 hover:text-red-800 font-bold text-sm">Dismiss</button>
            </div>
        )}

        <div className={`mx-auto print:p-0 print:max-w-none transition-all ${project.currentStep === 2 && project.outline ? 'max-w-full p-0 md:px-6 md:py-6 md:max-w-6xl' : 'max-w-6xl px-4 py-6 pb-24 pb-safe md:px-6 md:py-12'}`}>
          
          {project.currentStep === 0 && (
            <div className="animate-in fade-in slide-in-from-bottom-2 print:hidden max-w-4xl mx-auto no-print">
              <div className="mb-10 text-center">
                <div className="w-12 h-12 bg-blue-50 rounded-xl flex items-center justify-center mx-auto mb-4 text-blue-600">
                   <FileAudio size={24} />
                </div>
                <h2 className="text-3xl font-serif font-bold text-slate-900 mb-3">Source Material</h2>
                <p className="text-slate-500 text-lg max-w-xl mx-auto leading-relaxed">Gather your raw thoughts, recordings, and notes. This is the clay we will sculpt into your story.</p>
              </div>
              
              <SourceInput 
                sources={project.sources} 
                onUpdate={(newSources) => updateProject({ sources: newSources })} 
              />

              <div className="mt-10 bg-slate-50 border border-slate-100 rounded-xl p-6">
                 <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2">
                       <UserIcon size={18} className="text-blue-600" />
                       <h3 className="font-bold text-slate-800">Author / Creator Name</h3>
                    </div>
                    {accountAuthorName && effectiveAuthorName.trim() !== accountAuthorName && (
                       <button
                         type="button"
                         onClick={() => handleAuthorNameChange(accountAuthorName)}
                         className="text-xs font-semibold text-blue-600 hover:text-blue-800 transition-colors"
                       >
                         Use account name ({accountAuthorName})
                       </button>
                    )}
                 </div>
                 <p className="text-xs text-slate-500 mb-3">
                    {accountAuthorName
                      ? `Auto-filled from your account (${accountAuthorName}). Edit anytime if this book uses a different byline.`
                      : 'Attached to your book cover art (printed at the bottom as the writer/creator) and your exported PDF and DOCX title pages.'}
                 </p>
                 <input
                    type="text"
                    value={effectiveAuthorName}
                    onChange={(e) => handleAuthorNameChange(e.target.value)}
                    placeholder={accountAuthorName || 'Enter your name or pen name (e.g., Jordan Vance)'}
                    className="w-full px-4 py-3 bg-white border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-400 focus:border-blue-400 outline-none text-slate-800 placeholder:text-slate-400 text-sm font-medium"
                 />
              </div>
              
              <div className="mt-6 bg-slate-50 border border-slate-100 rounded-xl p-6">
                 <div className="flex items-center gap-2 mb-4">
                    <Feather size={18} className="text-blue-600" />
                    <h3 className="font-bold text-slate-800">Choose Writing Style</h3>
                 </div>
                 <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                    {WRITING_STYLES.map(style => (
                       <button
                         key={style.id}
                         onClick={() => {
                           setSelectedStyle(style.id);
                           updateProject({ writingStyle: style.id });
                         }}
                         className={`text-left p-3 rounded-lg border transition-all ${selectedStyle === style.id ? 'bg-white border-blue-500 shadow-md ring-1 ring-blue-500' : 'bg-white border-slate-200 hover:border-blue-300 hover:shadow-sm'}`}
                       >
                          <div className={`font-bold text-sm mb-1 ${selectedStyle === style.id ? 'text-blue-700' : 'text-slate-700'}`}>{style.name}</div>
                          <div className="text-xs text-slate-500 leading-snug">{style.description}</div>
                       </button>
                    ))}
                 </div>
              </div>

              <div className="mt-6 bg-slate-50 border border-slate-100 rounded-xl p-6">
                 <div className="flex items-center justify-between gap-2 mb-4">
                    <div className="flex items-center gap-2">
                       <Sliders size={18} className="text-blue-600" />
                       <h3 className="font-bold text-slate-800">Writing Model (OpenRouter)</h3>
                    </div>
                    {onOpenModels && (
                       <button
                         onClick={onOpenModels}
                         className="text-xs font-semibold text-blue-600 hover:text-blue-800 transition-colors"
                       >
                         Customize all 5 roles &rarr;
                       </button>
                    )}
                 </div>
                 <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                    {writingPresets.map((preset) => {
                       const isSelected = modelPrefs.writing === preset.id;
                       return (
                         <button
                           key={preset.id}
                           onClick={() => ModelPreferencesService.savePreferences({ writing: preset.id })}
                           className={`text-left p-3 rounded-lg border transition-all ${
                             isSelected
                               ? 'bg-white border-blue-500 shadow-md ring-1 ring-blue-500'
                               : 'bg-white border-slate-200 hover:border-blue-300 hover:shadow-sm'
                           }`}
                         >
                           <div className="flex items-center justify-between gap-2 mb-1">
                             <span className={`font-bold text-sm truncate ${isSelected ? 'text-blue-700' : 'text-slate-700'}`}>
                               {preset.name}
                             </span>
                             {preset.badge && (
                               <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                                 preset.badge === 'Free'
                                   ? 'bg-emerald-50 text-emerald-700'
                                   : 'bg-blue-50 text-blue-700'
                               }`}>
                                 {preset.badge}
                               </span>
                             )}
                           </div>
                           <div className="text-xs text-slate-500 leading-snug line-clamp-2">
                             {preset.description}
                           </div>
                           <div className="text-[11px] font-mono text-slate-400 mt-1.5">
                             {preset.pricing.label}
                           </div>
                         </button>
                       );
                    })}
                 </div>
              </div>

              <div className="mt-6 bg-amber-50 border border-amber-100 rounded-xl p-6">
                  <div className="flex items-center gap-2 mb-3 text-amber-800">
                      <Sparkles size={18} />
                      <h3 className="font-bold">Special Instructions (Optional)</h3>
                  </div>
                  <textarea
                      value={project.customInstruction || ''}
                      onChange={(e) => updateProject({ customInstruction: e.target.value })}
                      placeholder="e.g., 'Focus heavily on the childhood years', 'Make it a dark thriller', 'Keep chapters short', 'Avoid metaphors'..."
                      className="w-full p-4 bg-white border border-amber-200 rounded-lg focus:ring-2 focus:ring-amber-400 outline-none text-slate-800 placeholder:text-slate-400 text-sm"
                      rows={3}
                  />
              </div>

              <div className="flex justify-center pt-8 mt-4">
                <button 
                  onClick={handleCreateOutline}
                  disabled={project.sources.length === 0 || isProcessing || project.sources.some(s => s.isProcessing)}
                  className="flex items-center gap-3 bg-blue-600 hover:bg-blue-500 text-white pl-8 pr-6 py-4 rounded-full font-bold text-lg transition-all shadow-lg shadow-blue-600/30 hover:shadow-blue-600/50 hover:-translate-y-1 disabled:opacity-50 disabled:shadow-none disabled:cursor-not-allowed disabled:translate-y-0"
                >
                  {isProcessing ? 'Analyzing...' : 'Generate Structure'}
                  {!isProcessing && <div className="bg-blue-500 rounded-full p-1"><ArrowRight size={16} /></div>}
                </button>
              </div>
            </div>
          )}

          {project.currentStep === 1 && project.outline && (
            <div className="animate-in fade-in slide-in-from-bottom-2 print:hidden no-print">
               <OutlineBuilder 
                 outline={project.outline} 
                 isGenerating={isProcessing && !project.outline} 
                 onRegenerate={handleCreateOutline}
                 onGenerateCover={handleGenerateCover}
                 onUpdateOutline={handleUpdateOutline}
                 authorName={effectiveAuthorName}
                 onAuthorNameChange={handleAuthorNameChange}
               />
               
               <div className="flex flex-col items-center pt-16 pb-8">
                  <button 
                   onClick={() => updateProject({ currentStep: 2 })}
                   className="flex items-center gap-3 bg-blue-600 hover:bg-blue-500 text-white pl-8 pr-6 py-4 rounded-full font-bold text-lg transition-all shadow-lg shadow-blue-600/30 hover:shadow-blue-600/50 hover:-translate-y-1"
                 >
                   {project.chapters.length > 0 ? 'Continue Writing' : 'Start Writing Manuscript'}
                   <div className="bg-blue-500 rounded-full p-1"><Wand2 size={16} /></div>
                 </button>
                 {project.chapters.length === 0 && (
                   <p className="text-sm text-slate-400 mt-4 font-medium">
                      This process may take a few moments per chapter.
                   </p>
                 )}
               </div>
            </div>
          )}

          {project.currentStep === 2 && project.outline && (
            <BookReader 
              projectId={project.id}
              outline={project.outline} 
              chapters={project.chapters} 
              selectedVoice={project.audioVoice || 'Kore'}
              onVoiceChange={(voice) => updateProject({ audioVoice: voice })}
              onChapterUpdate={(updatedChapter) => {
                 const newChapters = project.chapters.map(c => c.chapterNumber === updatedChapter.chapterNumber ? updatedChapter : c);
                 updateProject({ chapters: newChapters });
              }}
              onUpdateOutline={handleUpdateOutline}
              user={user}
              authorName={effectiveAuthorName}
              onAuthorNameChange={handleAuthorNameChange}
              onExportSaved={onExportSaved}
            />
          )}

        </div>
      </div>
    </div>
  );
};
