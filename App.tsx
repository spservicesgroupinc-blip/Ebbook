
import React, { useState, useEffect, useRef } from 'react';
import { BookProject, AppView, Source, SourceType, WritingStyle, ChapterContent, User, MarketTrendIdea } from './types';
import { Dashboard } from './components/Dashboard';
import { ProjectEditor } from './components/ProjectEditor';
import { KidsProjectEditor } from './components/KidsProjectEditor';
import { AuthScreen } from './components/AuthScreen';
import { writeChapter } from './services/ai';
import { StorageService } from './services/storage';
import { BACKEND_URL, CloudService, getUserDefaultAuthorName } from './services/cloud';
import { createDefaultChildrensConfig } from './services/kidsPresets';
import { Loader2 } from 'lucide-react';
import { CostTracker } from './components/CostTracker';
import { ModelSelectorModal } from './components/ModelSelectorModal';
import { OfflineIndicator } from './components/OfflineIndicator';

const App: React.FC = () => {
  const [view, setView] = useState<AppView>(AppView.AUTH);
  const [projects, setProjects] = useState<BookProject[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [user, setUser] = useState<User | undefined>(undefined);
  
  // Background Generation State
  const [generatingProjectId, setGeneratingProjectId] = useState<string | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);

  // Sync State
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // Model Selector Modal State
  const [isModelModalOpen, setIsModelModalOpen] = useState(false);

  const resolveDefaultAuthorName = (currentUser?: User): string => {
    const accountName = getUserDefaultAuthorName(currentUser);
    if (accountName) return accountName;
    return (localStorage.getItem('lore_author_name') || '').trim();
  };

  const backfillBlankAuthorNames = (
    list: BookProject[],
    defaultAuthor: string
  ): BookProject[] => {
    const cleanDefault = defaultAuthor.trim();
    if (!cleanDefault) return list;
    return list.map((p) =>
      p.authorName && p.authorName.trim()
        ? p
        : { ...p, authorName: cleanDefault }
    );
  };

  // Initial Load from Storage
  useEffect(() => {
    const loadData = async () => {
      try {
        const savedUserRaw = localStorage.getItem('lore_user');
        let parsedUser: User | undefined;
        if (savedUserRaw) {
          const restored = JSON.parse(savedUserRaw) as User;
          parsedUser = BACKEND_URL ? { ...restored, backendUrl: BACKEND_URL } : restored;
          if (BACKEND_URL && restored.backendUrl !== BACKEND_URL) {
            localStorage.setItem('lore_user', JSON.stringify(parsedUser));
          }
          setUser(parsedUser);
          const accountAuthor = getUserDefaultAuthorName(parsedUser);
          if (accountAuthor) {
            localStorage.setItem('lore_author_name', accountAuthor);
          }
        }

        const loadedProjects = await StorageService.getAllProjects();
        const defaultAuthor = resolveDefaultAuthorName(parsedUser);
        setProjects(backfillBlankAuthorNames(loadedProjects, defaultAuthor));
        
        const lastActiveId = await StorageService.getActiveProjectId();
        if (lastActiveId && loadedProjects.find(p => p.id === lastActiveId)) {
          setActiveProjectId(lastActiveId);
          setView(AppView.EDITOR);
          window.history.replaceState({ view: AppView.EDITOR, projectId: lastActiveId }, '');
        } else if (savedUserRaw) {
           setView(AppView.DASHBOARD);
        }
      } catch (e) {
        console.error("Failed to load data", e);
      } finally {
        setIsLoaded(true);
      }
    };
    loadData();
  }, []);

  // Save changes to Local Storage
  useEffect(() => {
    if (!isLoaded) return; 

    const saveData = async () => {
      try {
        await StorageService.saveAllProjects(projects);
        await StorageService.saveActiveProjectId(activeProjectId);
      } catch (e: any) {
        if (e.name === 'QuotaExceededError') {
           alert("⚠️ Disk Full! Your device storage is full.");
        } else {
           console.error("Failed to save project", e);
        }
      }
    };

    const timeout = setTimeout(saveData, 500);
    return () => clearTimeout(timeout);
  }, [projects, activeProjectId, isLoaded]);

  // Auto-save active project to Cloud (Debounced)
  useEffect(() => {
    if (!user || !activeProjectId) return;
    
    const projectToSave = projects.find(p => p.id === activeProjectId);
    if (!projectToSave) return;

    // We debounce cloud saves to avoid overwhelming Apps Script (which is slow)
    // 5 seconds after last change, we push to cloud
    const timeout = setTimeout(async () => {
        try {
            // Quietly sync up
            await CloudService.syncUp(user, projectToSave);
            console.log(`Cloud auto-save complete for ${projectToSave.title}`);
        } catch (e) {
            console.error("Cloud auto-save failed", e);
        }
    }, 5000); 

    return () => clearTimeout(timeout);
  }, [projects, activeProjectId, user]);

  // Handle Browser Back Button
  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      if (!user) {
        setView(AppView.AUTH);
        return;
      }
      if (event.state && event.state.view === AppView.EDITOR) {
        setActiveProjectId(event.state.projectId);
        setView(AppView.EDITOR);
      } else {
        setActiveProjectId(null);
        setView(AppView.DASHBOARD);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [user]);

  // --- Background Generator Logic ---

  const requestWakeLock = async () => {
    try {
      if ('wakeLock' in navigator) {
        wakeLockRef.current = await navigator.wakeLock.request('screen');
      }
    } catch (err: any) {
      if (err.name !== 'NotAllowedError') {
        console.warn(`Wake Lock failed: ${err}`);
      }
    }
  };

  const releaseWakeLock = async () => {
    if (wakeLockRef.current) {
      try {
        await wakeLockRef.current.release();
        wakeLockRef.current = null;
      } catch (err) {
        console.error(`Wake Lock release failed: ${err}`);
      }
    }
  };

  const startBookGeneration = async (projectId: string, style: WritingStyle) => {
    const project = projects.find(p => p.id === projectId);
    if (!project || !project.outline) return;
    
    setGeneratingProjectId(projectId);
    await requestWakeLock();

    const currentChapters: ChapterContent[] = project.outline.chapters.map(outlineChap => {
      const existing = project.chapters.find(c => c.chapterNumber === outlineChap.chapterNumber);
      if (existing) {
        return { ...existing, title: outlineChap.title };
      }
      return {
        chapterNumber: outlineChap.chapterNumber,
        title: outlineChap.title,
        content: '',
        isGenerating: true
      };
    });

    handleUpdateProject({ ...project, chapters: currentChapters });

    let hasFatalError = false;

    for (const chapOutline of project.outline.chapters) {
      const chapterToGen = currentChapters.find(c => c.chapterNumber === chapOutline.chapterNumber);
      
      if (chapterToGen && chapterToGen.content && !chapterToGen.isGenerating) {
        continue;
      }
      
      if (hasFatalError) break;

      try {
        const content = await writeChapter(chapOutline, project.outline, project.sources, style);
        
        setProjects(prevProjects => prevProjects.map(p => {
          if (p.id !== projectId) return p;
          
          const updatedChapters = p.chapters.map(c => 
            c.chapterNumber === chapOutline.chapterNumber 
              ? { ...c, content, isGenerating: false }
              : c
          );
          
          return { ...p, chapters: updatedChapters, lastModified: Date.now() };
        }));

        const idx = currentChapters.findIndex(c => c.chapterNumber === chapOutline.chapterNumber);
        if (idx !== -1) {
            currentChapters[idx] = { ...currentChapters[idx], content, isGenerating: false };
        }

      } catch (e: any) {
         console.error(`Error generating chapter ${chapOutline.chapterNumber}`, e);
         const isFatal = e.status === 401 || e.status === 402 || e.status === 403 || e.message?.includes('OPENROUTER_API_KEY');
         
         if (isFatal) {
             hasFatalError = true;
             alert(`Generation Stopped: ${e.message}`);
         }

         setProjects(prevProjects => prevProjects.map(p => {
            if (p.id !== projectId) return p;
            const updatedChapters = p.chapters.map(c => 
              c.chapterNumber === chapOutline.chapterNumber 
                ? { ...c, isGenerating: false, content: isFatal ? "Stopped due to API error." : "Generation failed. Please retry." }
                : c
            );
            return { ...p, chapters: updatedChapters };
         }));
      }
    }

    setGeneratingProjectId(null);
    await releaseWakeLock();
  };

  // --- End Generator Logic ---

  const handleCreateProject = () => {
    const savedAuthorName = resolveDefaultAuthorName(user);
    const newProject: BookProject = {
      id: crypto.randomUUID(),
      title: 'Untitled Manuscript',
      lastModified: Date.now(),
      sources: [],
      outline: null,
      chapters: [],
      currentStep: 0,
      writingStyle: 'standard',
      authorName: savedAuthorName,
      bookType: 'standard',
    };
    
    setProjects(prev => [newProject, ...prev]);
    setActiveProjectId(newProject.id);
    setView(AppView.EDITOR);
    window.history.pushState({ view: AppView.EDITOR, projectId: newProject.id }, '');
  };

  const handleCreateChildrensProject = () => {
    const savedAuthorName = resolveDefaultAuthorName(user);
    const newProject: BookProject = {
      id: crypto.randomUUID(),
      title: "Untitled Children's Book",
      lastModified: Date.now(),
      sources: [],
      outline: null,
      chapters: [],
      currentStep: 0,
      writingStyle: 'simple',
      authorName: savedAuthorName,
      bookType: 'childrens',
      childrensConfig: createDefaultChildrensConfig(),
      characterBible: [],
      picturePages: [],
    };

    setProjects(prev => [newProject, ...prev]);
    setActiveProjectId(newProject.id);
    setView(AppView.EDITOR);
    window.history.pushState({ view: AppView.EDITOR, projectId: newProject.id }, '');
  };

  const handleImportProject = (imported: BookProject) => {
    const exists = projects.some(p => p.id === imported.id);
    const isKids = imported.bookType === 'childrens';
    const normalized: BookProject = {
      id: exists || typeof imported.id !== 'string' || !imported.id.trim()
        ? crypto.randomUUID()
        : imported.id,
      title: typeof imported.title === 'string' && imported.title.trim()
        ? imported.title.trim().slice(0, 300)
        : 'Imported Project',
      lastModified: Date.now(),
      sources: Array.isArray(imported.sources) ? imported.sources : [],
      outline: imported.outline && typeof imported.outline === 'object' ? imported.outline : null,
      chapters: Array.isArray(imported.chapters) ? imported.chapters : [],
      currentStep: typeof imported.currentStep === 'number' && imported.currentStep >= 0 && imported.currentStep <= 2
        ? imported.currentStep
        : 0,
      customInstruction: typeof imported.customInstruction === 'string' ? imported.customInstruction : undefined,
      writingStyle: imported.writingStyle,
      seriesId: typeof imported.seriesId === 'string' ? imported.seriesId : undefined,
      seriesIndex: typeof imported.seriesIndex === 'number' ? imported.seriesIndex : undefined,
      audioVoice: typeof imported.audioVoice === 'string' ? imported.audioVoice : undefined,
      authorName:
        typeof imported.authorName === 'string' && imported.authorName.trim()
          ? imported.authorName
          : resolveDefaultAuthorName(user),
      bookType: isKids ? 'childrens' : 'standard',
      childrensConfig: isKids
        ? createDefaultChildrensConfig(imported.childrensConfig)
        : undefined,
      characterBible: isKids
        ? Array.isArray(imported.characterBible)
          ? imported.characterBible
          : []
        : undefined,
      picturePages: isKids
        ? Array.isArray(imported.picturePages)
          ? imported.picturePages
          : []
        : undefined,
    };

    setProjects(prev => [normalized, ...prev]);
  };

  const handleCreateProjectFromTrend = (trend: MarketTrendIdea) => {
    const savedAuthorName = resolveDefaultAuthorName(user);
    const ideaTitle = (trend.bookTitle || trend.genre || 'Untitled Book Idea').trim();
    const isChildrensTrend = trend.category === 'childrens';

    const briefLines = [
      `BOOK TITLE: ${ideaTitle}`,
      `GENRE / TREND: ${trend.genre}`,
      '',
      'CORE BOOK CONCEPT & PREMISE:',
      trend.bookIdeaPrompt,
    ];

    if (trend.targetAudience) {
      briefLines.push('', `TARGET AUDIENCE:\n${trend.targetAudience}`);
    }
    if (trend.whyTrending) {
      briefLines.push('', `MARKET MOMENTUM (WHY IT IS TRENDING):\n${trend.whyTrending}`);
    }
    if (trend.salesPotential) {
      briefLines.push('', `SALES & DEMAND SIGNAL:\n${trend.salesPotential}`);
    }

    const conceptSource: Source = {
      id: crypto.randomUUID(),
      type: SourceType.TEXT,
      name: `Market Concept: ${trend.genre}`,
      content: briefLines.join('\n'),
      isProcessing: false,
    };

    const newProject: BookProject = isChildrensTrend
      ? {
          id: crypto.randomUUID(),
          title: ideaTitle,
          lastModified: Date.now(),
          sources: [conceptSource],
          outline: null,
          chapters: [],
          currentStep: 0,
          customInstruction: trend.specialInstructions || '',
          writingStyle: trend.recommendedStyle || 'simple',
          authorName: savedAuthorName,
          bookType: 'childrens',
          childrensConfig: createDefaultChildrensConfig({
            ageGroup: trend.ageGroup || '3-5',
            trimSize: trend.trimSize || '8.5x8.5',
            artStylePreset: trend.artStylePreset || 'watercolor',
            storyStyle: trend.storyStyle || 'rhyming',
          }),
          characterBible: [],
          picturePages: [],
        }
      : {
          id: crypto.randomUUID(),
          title: ideaTitle,
          lastModified: Date.now(),
          sources: [conceptSource],
          outline: null,
          chapters: [],
          currentStep: 0,
          customInstruction: trend.specialInstructions || '',
          writingStyle: trend.recommendedStyle || 'standard',
          authorName: savedAuthorName,
          bookType: 'standard',
        };

    setProjects(prev => [newProject, ...prev]);
    setActiveProjectId(newProject.id);
    setView(AppView.EDITOR);
    window.history.pushState({ view: AppView.EDITOR, projectId: newProject.id }, '');
  };

  const handleCreateSequel = (originalProject: BookProject) => {
     const seriesId = originalProject.seriesId || crypto.randomUUID();
     const nextIndex = (originalProject.seriesIndex || 1) + 1;

     if (!originalProject.seriesId) {
        const updatedOriginal = { ...originalProject, seriesId, seriesIndex: 1 };
        handleUpdateProject(updatedOriginal);
     }

     if (originalProject.bookType === 'childrens') {
       const priorBeats =
         originalProject.picturePages && originalProject.picturePages.length > 0
           ? originalProject.picturePages
               .map(p => `Page ${p.pageNumber}: ${p.storyText}`)
               .join('\n')
           : originalProject.outline?.chapters
               .map(c => `Page ${c.chapterNumber}: ${c.summary}`)
               .join('\n') || 'No previous story beats available.';

       const contextContent = `PREVIOUS CHILDREN'S BOOK CONTEXT (Book ${originalProject.seriesIndex || 1} in Series):
Title: ${originalProject.outline?.title || originalProject.title}
Synopsis: ${originalProject.outline?.description || 'No description available.'}

PREVIOUS STORY BEATS:
${priorBeats}
`;

       const contextSource: Source = {
         id: crypto.randomUUID(),
         type: SourceType.TEXT,
         name: `Series Context: ${originalProject.title}`,
         content: contextContent,
         isProcessing: false,
       };

       // Carry over entire Character Bible (including referenceImageBase64 sheets) & visual/trim/typography config
       const carriedCharacters = (originalProject.characterBible || []).map(c => ({
         ...c,
       }));
       const carriedConfig = createDefaultChildrensConfig({
         ...originalProject.childrensConfig,
         dedication: '',
         typography: originalProject.childrensConfig?.typography
           ? { ...originalProject.childrensConfig.typography }
           : undefined,
       });

       const newKidsSequel: BookProject = {
         id: crypto.randomUUID(),
         title: `Sequel to ${originalProject.title}`,
         lastModified: Date.now(),
         sources: [contextSource],
         outline: null,
         chapters: [],
         currentStep: 0,
         seriesId,
         seriesIndex: nextIndex,
         authorName: originalProject.authorName || resolveDefaultAuthorName(user),
         audioVoice: originalProject.audioVoice,
         bookType: 'childrens',
         childrensConfig: carriedConfig,
         characterBible: carriedCharacters,
         picturePages: [],
       };

       setProjects(prev => [newKidsSequel, ...prev]);
       setActiveProjectId(newKidsSequel.id);
       setView(AppView.EDITOR);
       window.history.pushState({ view: AppView.EDITOR, projectId: newKidsSequel.id }, '');
       return;
     }

     const contextContent = `PREVIOUS BOOK CONTEXT:
Title: ${originalProject.title}
Description: ${originalProject.outline?.description || 'No description available.'}

CHAPTER SUMMARIES:
${originalProject.outline?.chapters.map(c => `Chapter ${c.chapterNumber}: ${c.title}\n${c.summary}`).join('\n\n') || 'No chapters available.'}
`;

    const contextSource: Source = {
      id: crypto.randomUUID(),
      type: SourceType.TEXT,
      name: `Context: ${originalProject.title}`,
      content: contextContent,
      isProcessing: false
    };

    const newProject: BookProject = {
      id: crypto.randomUUID(),
      title: `Sequel to ${originalProject.title}`,
      lastModified: Date.now(),
      sources: [contextSource],
      outline: null,
      chapters: [],
      currentStep: 0,
      seriesId: seriesId,
      seriesIndex: nextIndex,
      authorName: originalProject.authorName || resolveDefaultAuthorName(user),
      bookType: 'standard',
    };

    setProjects(prev => [newProject, ...prev]);
    setActiveProjectId(newProject.id);
    setView(AppView.EDITOR);
    window.history.pushState({ view: AppView.EDITOR, projectId: newProject.id }, '');
  };

  const handleUpdateProject = (updatedProject: BookProject) => {
    setProjects(prev => prev.map(p => p.id === updatedProject.id ? updatedProject : p));
  };

  const handleDeleteProject = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (window.confirm('Are you sure you want to delete this project? This action cannot be undone.')) {
      setProjects(prev => prev.filter(p => p.id !== id));
      if (activeProjectId === id) {
        setActiveProjectId(null);
        setView(AppView.DASHBOARD);
        window.history.replaceState({ view: AppView.DASHBOARD }, '');
      }
    }
  };

  const handleSelectProject = (project: BookProject) => {
    setActiveProjectId(project.id);
    setView(AppView.EDITOR);
    window.history.pushState({ view: AppView.EDITOR, projectId: project.id }, '');
  };

  const handleBackToDashboard = () => {
    setActiveProjectId(null);
    setView(AppView.DASHBOARD);
    window.history.pushState({ view: AppView.DASHBOARD }, '');
  };

  const handleLogin = async (loggedInUser: User) => {
    setIsLoggingIn(true);
    setUser(loggedInUser);
    localStorage.setItem('lore_user', JSON.stringify(loggedInUser));

    const accountAuthor = getUserDefaultAuthorName(loggedInUser);
    if (accountAuthor) {
      localStorage.setItem('lore_author_name', accountAuthor);
    }

    try {
        // Automatically sync down from cloud to get previous books
        const cloudProjects = await CloudService.syncDown(loggedInUser);
        
        // Merge Strategy: Combine cloud and local. If ID exists in both, prefer the one with newer timestamp.
        setProjects(prev => {
            const merged = [...prev];
            cloudProjects.forEach(cp => {
                const existingIdx = merged.findIndex(p => p.id === cp.id);
                if (existingIdx !== -1) {
                    // Update if cloud version is newer
                    if (cp.lastModified > merged[existingIdx].lastModified) {
                        merged[existingIdx] = cp;
                    }
                } else {
                    // Add new from cloud
                    merged.push(cp);
                }
            });
            const hydrated = backfillBlankAuthorNames(
              merged,
              accountAuthor || (localStorage.getItem('lore_author_name') || '')
            );
            // Persist merged state to local storage immediately
            StorageService.saveAllProjects(hydrated);
            return hydrated;
        });

    } catch(e) {
        console.error("Auto-sync on login failed", e);
        if (accountAuthor) {
          setProjects(prev => backfillBlankAuthorNames(prev, accountAuthor));
        }
        // We continue to dashboard even if sync fails, so user isn't stuck
    } finally {
        setIsLoggingIn(false);
        setView(AppView.DASHBOARD);
    }
  };

  const handleLogout = () => {
    setUser(undefined);
    localStorage.removeItem('lore_user');
    localStorage.removeItem('lore_author_name');
    setView(AppView.AUTH);
  };

  const handleSyncProjects = (cloudProjects: BookProject[]) => {
      const merged = [...projects];
      cloudProjects.forEach(cp => {
          const idx = merged.findIndex(p => p.id === cp.id);
          if (idx !== -1) {
              if (cp.lastModified > merged[idx].lastModified) {
                  merged[idx] = cp;
              }
          } else {
              merged.push(cp);
          }
      });
      setProjects(backfillBlankAuthorNames(merged, resolveDefaultAuthorName(user)));
  };

  const activeProject = projects.find(p => p.id === activeProjectId);

  // Loading State for Data
  if (!isLoaded) {
     return (
        <div className="min-h-[100dvh] bg-slate-50 flex items-center justify-center p-6">
           <div className="animate-pulse flex flex-col items-center">
              <div className="w-12 h-12 bg-blue-200 rounded-full mb-4"></div>
              <div className="text-slate-400 font-medium">Initializing Lore...</div>
           </div>
        </div>
     );
  }
  
  // Login loading state
  if (isLoggingIn) {
     return (
        <div className="min-h-[100dvh] bg-slate-50 flex items-center justify-center p-6">
           <div className="flex flex-col items-center text-center">
              <Loader2 className="w-12 h-12 text-blue-600 animate-spin mb-4" />
              <div className="text-slate-800 font-bold text-lg">Syncing Library...</div>
              <p className="text-slate-500 text-sm mt-1">Retrieving your books from the cloud.</p>
           </div>
        </div>
     );
  }

  return (
    <>
      <OfflineIndicator />
      <CostTracker />
      <ModelSelectorModal
        isOpen={isModelModalOpen}
        onClose={() => setIsModelModalOpen(false)}
      />
      {/* Auth Screen (Priority 2) */}
      {(!user || view === AppView.AUTH) ? (
        <AuthScreen onLogin={handleLogin} />
      ) : (
        /* Main App */
        (view === AppView.EDITOR && activeProject) ? (
          activeProject.bookType === 'childrens' ? (
            <KidsProjectEditor
              project={activeProject}
              onUpdateProject={handleUpdateProject}
              onBack={handleBackToDashboard}
              user={user}
              onOpenModels={() => setIsModelModalOpen(true)}
            />
          ) : (
            <ProjectEditor 
              project={activeProject} 
              onUpdateProject={handleUpdateProject}
              onBack={handleBackToDashboard}
              onStartGeneration={(style) => startBookGeneration(activeProject.id, style)}
              isGeneratingGlobal={generatingProjectId === activeProject.id}
              user={user}
              onOpenModels={() => setIsModelModalOpen(true)}
            />
          )
        ) : (
          <Dashboard 
            projects={projects} 
            user={user}
            onCreateProject={handleCreateProject}
            onCreateChildrensProject={handleCreateChildrensProject}
            onCreateFromTrend={handleCreateProjectFromTrend}
            onImportProject={handleImportProject}
            onSelectProject={handleSelectProject}
            onDeleteProject={handleDeleteProject}
            onCreateSequel={handleCreateSequel}
            onSyncProjects={handleSyncProjects}
            onLogout={handleLogout}
            onOpenModels={() => setIsModelModalOpen(true)}
            generatingProjectId={generatingProjectId}
          />
        )
      )}
    </>
  );
};

export default App;
