
import React, { useEffect, useRef, useState } from 'react';
import {
  BookProject,
  CloudExportCategory,
  CloudExportRecord,
  MarketTrendIdea,
  User,
  VaultCharacter,
} from '../types';
import {
  Plus,
  Clock,
  Trash2,
  Download,
  FileDown,
  BookCopy,
  BookOpen,
  Layers,
  Feather,
  Loader2,
  TrendingUp,
  X,
  ExternalLink,
  Globe,
  Lightbulb,
  Cloud,
  LogOut,
  Sliders,
  Sparkles,
  ArrowRight,
  Users,
  BarChart3,
  Palette,
  Upload,
  FileText,
  Film,
  Image as ImageIcon,
  FolderArchive,
  Menu,
  Coins,
  ChevronRight,
} from 'lucide-react';
import { researchBookTrends, TrendResult } from '../services/ai';
import { CloudService, getUserDefaultAuthorName } from '../services/cloud';
import { ModelPreferencesService } from '../services/models';
import { PricingService, CostSummary } from '../services/pricing';
import { exportBookToDocx } from '../services/docxExporter';
import { exportKidsBookToDocx } from '../services/kidsExport';
import { getTrimSpec } from '../services/kidsPresets';
import ReactMarkdown from 'react-markdown';
import { PWAInstallButton } from './PWAInstallButton';
import { CharacterVaultView } from './CharacterVaultView';
import { CharacterBuilderModal } from './CharacterBuilderModal';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

interface DashboardProps {
  projects: BookProject[];
  vaultCharacters?: VaultCharacter[];
  cloudExports?: CloudExportRecord[];
  user?: User;
  onCreateProject: () => void;
  onCreateChildrensProject: () => void;
  onCreateFromTrend?: (trend: MarketTrendIdea) => void;
  onImportProject?: (project: BookProject) => void;
  onSelectProject: (project: BookProject) => void;
  onDeleteProject: (id: string, e: React.MouseEvent) => void;
  onCreateSequel?: (project: BookProject) => void;
  onSyncProjects?: (projects: BookProject[]) => void;
  onSyncCharacters?: (characters: VaultCharacter[]) => void;
  onSyncExports?: (exportsList: CloudExportRecord[]) => void;
  onExportSaved?: (record: CloudExportRecord) => void;
  onDeleteExport?: (fileId: string) => void;
  onSaveVaultCharacter?: (character: VaultCharacter) => void;
  onDeleteVaultCharacter?: (id: string) => void;
  onDuplicateVaultCharacter?: (character: VaultCharacter) => void;
  onToggleLockVaultCharacter?: (character: VaultCharacter) => void;
  onLogout?: () => void;
  onOpenModels?: () => void;
  generatingProjectId?: string | null;
}

type LibraryFilter = 'all' | 'standard' | 'childrens' | 'characters' | 'exports';

export const Dashboard: React.FC<DashboardProps> = ({
  projects,
  vaultCharacters = [],
  cloudExports = [],
  user,
  onCreateProject,
  onCreateChildrensProject,
  onCreateFromTrend,
  onImportProject,
  onSelectProject,
  onDeleteProject,
  onCreateSequel,
  onSyncProjects,
  onSyncCharacters,
  onSyncExports,
  onExportSaved,
  onDeleteExport,
  onSaveVaultCharacter,
  onDeleteVaultCharacter,
  onDuplicateVaultCharacter,
  onToggleLockVaultCharacter,
  onLogout,
  onOpenModels,
  generatingProjectId,
}) => {
  const [libraryFilter, setLibraryFilter] = useState<LibraryFilter>('all');
  const [exportCategoryFilter, setExportCategoryFilter] = useState<'all' | CloudExportCategory>('all');
  const [isCharacterBuilderOpen, setIsCharacterBuilderOpen] = useState(false);
  const [editingCharacter, setEditingCharacter] = useState<VaultCharacter | null>(null);
  const [showTrends, setShowTrends] = useState(false);
  const [trendCategory, setTrendCategory] = useState<'standard' | 'childrens'>('standard');
  const [isResearching, setIsResearching] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [trendData, setTrendData] = useState<TrendResult | null>(null);
  const [exportingDocxId, setExportingDocxId] = useState<string | null>(null);
  const [showCreateSheet, setShowCreateSheet] = useState(false);
  const [showMenuSheet, setShowMenuSheet] = useState(false);
  const [costs, setCosts] = useState<CostSummary>({
    sessionCost: 0,
    totalCost: 0,
    totalTokens: 0,
  });
  const [importFeedback, setImportFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  useBodyScrollLock(showCreateSheet || showMenuSheet || showTrends);

  useEffect(() => {
    const unsubscribe = PricingService.subscribe((summary) => {
      setCosts({ ...summary });
    });
    return unsubscribe;
  }, []);

  const formatUsd = (cost: number) =>
    new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 4,
    }).format(cost);

  const formatTokenCount = (num: number) => {
    if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
    if (num >= 1_000) return `${(num / 1_000).toFixed(1)}k`;
    return num.toString();
  };

  const formatFileSize = (bytes?: number) => {
    if (!bytes || bytes <= 0) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const filteredExports = cloudExports.filter((item) =>
    exportCategoryFilter === 'all' ? true : item.category === exportCategoryFilter
  );

  const isSafeHttpUrl = (url: string) => {
    try {
      const parsed = new URL(url);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  };

  const filteredProjects = projects.filter((p) => {
    const isKids = p.bookType === 'childrens';
    if (libraryFilter === 'childrens') return isKids;
    if (libraryFilter === 'standard') return !isKids;
    return true;
  });

  const kidsCount = projects.filter((p) => p.bookType === 'childrens').length;
  const standardCount = projects.length - kidsCount;

  const formatDate = (timestamp: number) => {
    return new Date(timestamp).toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
  };

  const handleDownloadDocx = async (e: React.MouseEvent, project: BookProject) => {
    e.stopPropagation();
    if (exportingDocxId) return;
    setExportingDocxId(project.id);
    try {
      if (project.bookType === 'childrens') {
        const effectiveKidsProject =
          project.authorName && project.authorName.trim()
            ? project
            : { ...project, authorName: getUserDefaultAuthorName(user) };
        const { driveExport } = await exportKidsBookToDocx(effectiveKidsProject, user);
        if (driveExport) {
          onExportSaved?.(driveExport);
          setImportFeedback({
            type: 'success',
            message: `"${project.title}" DOCX downloaded & backed up to Google Drive.`,
          });
        }
      } else if (project.outline) {
        const { driveExport } = await exportBookToDocx(
          project.outline,
          project.chapters,
          project.authorName || getUserDefaultAuthorName(user),
          { user, projectId: project.id }
        );
        if (driveExport) {
          onExportSaved?.(driveExport);
          setImportFeedback({
            type: 'success',
            message: `"${project.title}" DOCX downloaded & backed up to Google Drive.`,
          });
        }
      }
    } catch (err) {
      console.error('DOCX export failed:', err);
    } finally {
      setExportingDocxId(null);
    }
  };

  const handleBackup = (e: React.MouseEvent, project: BookProject) => {
    e.stopPropagation();
    const element = document.createElement('a');
    const file = new Blob([JSON.stringify(project, null, 2)], {
      type: 'application/json',
    });
    element.href = URL.createObjectURL(file);
    element.download = `backup_${project.title.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.json`;
    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);
  };

  const handleImportJson = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !onImportProject) return;
    setImportFeedback(null);
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const parsed = JSON.parse(String(e.target?.result || ''));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || typeof parsed.title !== 'string') {
          setImportFeedback({
            type: 'error',
            message: 'Invalid Lore project backup file. Please select a valid .json export.',
          });
          return;
        }
        onImportProject(parsed as BookProject);
        setImportFeedback({
          type: 'success',
          message: `Imported "${parsed.title}" into your library.`,
        });
      } catch {
        setImportFeedback({
          type: 'error',
          message: 'Could not read backup JSON file. Verify the file is valid JSON.',
        });
      }
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  const handleCloudSync = async () => {
    if (!user || !onSyncProjects) return;
    setIsSyncing(true);
    setImportFeedback(null);
    try {
      // 1. Push & pull all books (standard manuscripts + children's illustrated books)
      for (const p of projects) {
        await CloudService.syncUp(user, p);
      }
      const cloudProjects = await CloudService.syncDown(user);
      onSyncProjects(cloudProjects);

      // 2. Push & pull all Character Vault profiles + turnaround sheets
      for (const c of vaultCharacters) {
        await CloudService.syncCharacterUp(user, c);
      }
      const cloudCharacters = await CloudService.syncCharactersDown(user);
      if (onSyncCharacters && cloudCharacters.length > 0) {
        onSyncCharacters(cloudCharacters);
      }

      // 3. Sync user settings (AI model presets & author default)
      await CloudService.saveUserSettings(user, {
        modelPreferences: ModelPreferencesService.getPreferences(),
        defaultAuthorName: getUserDefaultAuthorName(user),
        updatedAt: Date.now(),
      });

      // 4. Refresh complete list of Drive-backed PDFs, Covers, DOCX, Docs & Videos
      const latestExports = await CloudService.listExports(user).catch(() => cloudExports);
      onSyncExports?.(latestExports);

      const totalBooks = Math.max(cloudProjects.length, projects.length);
      const totalChars = Math.max(cloudCharacters.length, vaultCharacters.length);
      const totalExports = latestExports.length;

      setImportFeedback({
        type: 'success',
        message: `Full Drive sync complete: ${totalBooks} ${totalBooks === 1 ? 'book' : 'books'}, ${totalChars} ${totalChars === 1 ? 'character' : 'characters'}, ${totalExports} saved ${totalExports === 1 ? 'export' : 'exports'} & settings.`,
      });
    } catch (e: any) {
      setImportFeedback({
        type: 'error',
        message: 'Sync failed: ' + (e?.message || 'Unable to reach Drive backend.'),
      });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleOpenNewCharacter = () => {
    setEditingCharacter(null);
    setIsCharacterBuilderOpen(true);
  };

  const handleOpenEditCharacter = (character: VaultCharacter) => {
    setEditingCharacter(character);
    setIsCharacterBuilderOpen(true);
  };

  const handleSaveBuiltCharacter = (character: VaultCharacter) => {
    onSaveVaultCharacter?.(character);
    setIsCharacterBuilderOpen(false);
    setEditingCharacter(null);
    setImportFeedback({
      type: 'success',
      message: `Saved "${character.name}" (${character.status === 'locked' ? 'Locked' : 'Draft'}) to your Character Vault.`,
    });
  };

  const handleResearch = async (overrideCategory?: 'standard' | 'childrens') => {
    const cat = overrideCategory || trendCategory;
    setIsResearching(true);
    setTrendData(null);
    try {
      const data = await researchBookTrends(cat);
      setTrendData(data);
    } catch (e) {
      console.error(e);
      setTrendData({
        summary: '',
        trends: [],
        content: 'Unable to retrieve trends at this time. Please try again later.',
        sources: [],
      });
    } finally {
      setIsResearching(false);
    }
  };

  const handleUseTrendIdea = (trend: MarketTrendIdea) => {
    if (!onCreateFromTrend) return;
    setShowTrends(false);
    onCreateFromTrend({
      ...trend,
      category: trend.category || trendCategory,
    });
  };

  const isLibraryTab =
    libraryFilter === 'all' ||
    libraryFilter === 'standard' ||
    libraryFilter === 'childrens';

  return (
    <div className="min-h-[100dvh] bg-slate-50 text-slate-900 pb-mobile-nav md:pb-20">
      {/* Shared hidden JSON import input (works from both desktop toolbar & mobile sheets) */}
      {onImportProject && (
        <input
          ref={importInputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={handleImportJson}
        />
      )}

      {/* Header */}
      <header className="bg-blue-950 border-b border-blue-900 text-white shadow-sm pt-safe sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 md:px-12 h-14 md:h-[4.5rem] flex items-center justify-between gap-3">
          {/* Brand Zone — always spacious and never overlapped */}
          <div className="flex items-center gap-2.5 min-w-0 shrink-0">
            <div className="bg-white/10 text-blue-100 p-2 rounded-lg border border-white/10 shrink-0">
              <Feather size={18} strokeWidth={2} />
            </div>
            <div className="min-w-0">
              <h1 className="font-serif text-xl md:text-2xl font-bold tracking-tight leading-none whitespace-nowrap">
                Lore
              </h1>
              {user && (
                <p
                  className="hidden sm:block text-[11px] text-blue-200/90 font-medium truncate max-w-[180px] mt-0.5"
                  title={`Signed in as ${user.fullName || user.username} (@${user.username})`}
                >
                  {user.fullName || user.penName || user.username}
                </p>
              )}
            </div>
          </div>

          {/* Mobile Compact Header Actions (2 spacious 44x44 touch targets — zero collision) */}
          <div className="flex md:hidden items-center gap-1 shrink-0">
            {user && (
              <button
                type="button"
                onClick={handleCloudSync}
                disabled={isSyncing}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-blue-100 hover:bg-white/10 active:bg-white/15 transition-colors"
                title="Sync to Google Drive"
                aria-label="Sync to Google Drive"
              >
                {isSyncing ? (
                  <Loader2 size={20} className="animate-spin text-blue-200" />
                ) : (
                  <Cloud size={20} />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowMenuSheet(true)}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-blue-100 hover:bg-white/10 active:bg-white/15 transition-colors"
              title="Account & Settings"
              aria-label="Open menu and settings"
            >
              <Menu size={22} />
            </button>
          </div>

          {/* Desktop Toolbar */}
          <div className="hidden md:flex items-center gap-2 shrink-0">
            <PWAInstallButton variant="header" />

            {user && (
              <>
                <button
                  onClick={handleCloudSync}
                  disabled={isSyncing}
                  className="bg-blue-900/50 hover:bg-blue-800 text-blue-100 border border-blue-800 px-3 py-2 rounded-lg font-medium text-xs flex items-center gap-2 transition-colors whitespace-nowrap"
                  title="Sync to Drive"
                  aria-label="Sync to Drive"
                >
                  <Cloud size={16} className={isSyncing ? 'animate-spin' : ''} />
                  <span className="hidden lg:inline">
                    {isSyncing ? 'Syncing...' : 'Sync'}
                  </span>
                </button>
                <button
                  onClick={onLogout}
                  className="bg-blue-900/50 hover:bg-red-900/50 text-blue-100 hover:text-red-100 border border-blue-800 hover:border-red-800 p-2 rounded-lg transition-colors"
                  title="Logout"
                  aria-label="Logout"
                >
                  <LogOut size={16} />
                </button>
                <div className="h-6 w-px bg-blue-800 mx-0.5" />
              </>
            )}

            {onOpenModels && (
              <button
                onClick={onOpenModels}
                className="bg-blue-900/50 hover:bg-blue-800 text-blue-100 border border-blue-800 px-3 py-2 rounded-lg font-medium text-xs flex items-center gap-2 transition-colors whitespace-nowrap"
                title="Choose OpenRouter AI Models"
                aria-label="Choose OpenRouter AI Models"
              >
                <Sliders size={16} />
                <span className="hidden xl:inline">AI Models</span>
              </button>
            )}

            <button
              onClick={() => setShowTrends(true)}
              className="bg-blue-900/50 hover:bg-blue-800 text-blue-100 border border-blue-800 px-3 py-2 rounded-lg font-medium text-xs flex items-center gap-2 transition-colors whitespace-nowrap"
              title="Market Trends"
              aria-label="Market Trends"
            >
              <TrendingUp size={16} />
              <span className="hidden lg:inline">Trends</span>
            </button>

            <button
              onClick={onCreateChildrensProject}
              className="bg-amber-500 hover:bg-amber-400 text-slate-950 px-3.5 py-2 rounded-lg font-bold text-xs flex items-center gap-1.5 transition-colors shadow-sm whitespace-nowrap"
              title="New Children's Illustrated Book"
            >
              <Palette size={15} />
              <span>New Children&apos;s Book</span>
            </button>

            <button
              onClick={onCreateProject}
              className="bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-lg font-semibold text-xs flex items-center gap-1.5 transition-colors shadow-sm whitespace-nowrap"
            >
              <Plus size={16} />
              <span>New Manuscript</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-6xl mx-auto px-4 sm:px-6 md:px-12 py-5 md:py-10">
        {/* Section Title & Filter Controls */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3.5 mb-5 md:mb-8">
          <div className="flex items-baseline justify-between md:justify-start gap-3">
            <h2 className="text-xl sm:text-2xl font-serif font-bold text-slate-900">
              {libraryFilter === 'characters'
                ? 'Character Vault'
                : libraryFilter === 'exports'
                  ? 'Saved Exports'
                  : 'My Library'}
            </h2>
            <span className="text-xs sm:text-sm text-slate-500 font-medium tabular-nums">
              {libraryFilter === 'characters'
                ? `${vaultCharacters.length} ${vaultCharacters.length === 1 ? 'character' : 'characters'}`
                : libraryFilter === 'exports'
                  ? `${cloudExports.length} ${cloudExports.length === 1 ? 'file' : 'files'}`
                  : `${filteredProjects.length} ${filteredProjects.length === 1 ? 'project' : 'projects'}`}
            </span>
          </div>

          {/* Mobile Single-Line Sub-Filter (only on Library view — never wraps to multiple lines) */}
          {isLibraryTab && (
            <div className="md:hidden grid grid-cols-3 gap-1 bg-slate-200/70 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setLibraryFilter('all')}
                className={`min-h-[38px] px-2 rounded-lg text-xs font-semibold transition-all whitespace-nowrap tabular-nums ${
                  libraryFilter === 'all'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                All ({projects.length})
              </button>
              <button
                type="button"
                onClick={() => setLibraryFilter('standard')}
                className={`min-h-[38px] px-2 rounded-lg text-xs font-semibold transition-all whitespace-nowrap tabular-nums ${
                  libraryFilter === 'standard'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                Books ({standardCount})
              </button>
              <button
                type="button"
                onClick={() => setLibraryFilter('childrens')}
                className={`min-h-[38px] px-2 rounded-lg text-xs font-semibold transition-all whitespace-nowrap tabular-nums ${
                  libraryFilter === 'childrens'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                Kids ({kidsCount})
              </button>
            </div>
          )}

          {/* Desktop Single-Row Tab Bar + Import */}
          <div className="hidden md:flex items-center gap-2 min-w-0">
            <div className="inline-flex items-center bg-white border border-slate-200 rounded-xl p-1 overflow-x-auto no-scrollbar max-w-full">
              <button
                type="button"
                onClick={() => setLibraryFilter('all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap tabular-nums shrink-0 ${
                  libraryFilter === 'all'
                    ? 'bg-blue-950 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All Projects ({projects.length})
              </button>
              <button
                type="button"
                onClick={() => setLibraryFilter('standard')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap tabular-nums shrink-0 ${
                  libraryFilter === 'standard'
                    ? 'bg-blue-950 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Books ({standardCount})
              </button>
              <button
                type="button"
                onClick={() => setLibraryFilter('childrens')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap tabular-nums shrink-0 ${
                  libraryFilter === 'childrens'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Palette size={12} />
                Children&apos;s Books ({kidsCount})
              </button>
              <button
                type="button"
                onClick={() => setLibraryFilter('characters')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap tabular-nums shrink-0 ${
                  libraryFilter === 'characters'
                    ? 'bg-blue-950 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Users size={12} />
                Characters ({vaultCharacters.length})
              </button>
              <button
                type="button"
                onClick={() => setLibraryFilter('exports')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap tabular-nums shrink-0 ${
                  libraryFilter === 'exports'
                    ? 'bg-blue-950 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FolderArchive size={12} />
                Saved Exports ({cloudExports.length})
              </button>
            </div>

            {onImportProject && isLibraryTab && (
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-200 hover:border-blue-300 hover:text-blue-700 text-slate-600 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                title="Import Lore JSON Backup"
              >
                <Upload size={13} />
                <span>Import JSON</span>
              </button>
            )}
          </div>
        </div>

        {importFeedback && (
          <div
            className={`mb-5 px-4 py-3 rounded-xl border text-xs sm:text-sm flex items-center justify-between gap-3 ${
              importFeedback.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-700'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
          >
            <span className="font-medium">{importFeedback.message}</span>
            <button
              type="button"
              onClick={() => setImportFeedback(null)}
              className="p-1 opacity-70 hover:opacity-100 rounded"
              aria-label="Dismiss notice"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {libraryFilter === 'characters' ? (
          <CharacterVaultView
            characters={vaultCharacters}
            onCreateNew={handleOpenNewCharacter}
            onEdit={handleOpenEditCharacter}
            onDuplicate={(char) => onDuplicateVaultCharacter?.(char)}
            onToggleLock={(char) => onToggleLockVaultCharacter?.(char)}
            onDelete={(id) => onDeleteVaultCharacter?.(id)}
          />
        ) : libraryFilter === 'exports' ? (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-white border border-slate-200 rounded-2xl p-3">
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                {(
                  [
                    { id: 'all', label: 'All Files' },
                    { id: 'pdf', label: 'PDFs' },
                    { id: 'cover', label: 'Covers' },
                    { id: 'docx', label: 'DOCX' },
                    { id: 'doc', label: 'Google Docs' },
                    { id: 'video', label: 'Videos' },
                  ] as const
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setExportCategoryFilter(cat.id)}
                    className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      exportCategoryFilter === cat.id
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={handleCloudSync}
                disabled={isSyncing}
                className="inline-flex items-center justify-center gap-1.5 px-3 min-h-[38px] rounded-lg border border-slate-200 hover:border-blue-300 hover:text-blue-700 text-slate-600 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <Cloud size={13} className={isSyncing ? 'animate-spin' : ''} />
                {isSyncing ? 'Refreshing...' : 'Refresh from Drive'}
              </button>
            </div>

            {filteredExports.length === 0 ? (
              <div className="text-center py-16 px-4 bg-white rounded-xl border-2 border-dashed border-slate-200 shadow-sm">
                <div className="w-16 h-16 bg-blue-50 rounded-full flex items-center justify-center mx-auto mb-4 text-blue-600">
                  <FolderArchive size={26} />
                </div>
                <h3 className="text-lg font-bold text-slate-900 mb-2">
                  No synced exports yet
                </h3>
                <p className="text-slate-500 text-sm max-w-md mx-auto leading-relaxed">
                  Every KDP PDF, standard PDF, front cover, DOCX, Google Doc, and cartoon video you export is automatically backed up to your private Google Drive Exports folder so nothing is ever lost.
                </p>
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm divide-y divide-slate-100 overflow-hidden">
                {filteredExports.map((item) => {
                  const IconComponent =
                    item.category === 'video'
                      ? Film
                      : item.category === 'cover'
                        ? ImageIcon
                        : item.category === 'docx'
                          ? FileDown
                          : FileText;
                  const typeLabel =
                    item.category === 'pdf'
                      ? 'PDF'
                      : item.category === 'cover'
                        ? 'Cover'
                        : item.category === 'docx'
                          ? 'DOCX'
                          : item.category === 'doc'
                            ? 'Google Doc'
                            : item.category === 'video'
                              ? 'Video'
                              : 'File';

                  return (
                    <div
                      key={item.id}
                      className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-700 border border-blue-100 flex items-center justify-center shrink-0">
                          <IconComponent size={18} />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-sm text-slate-900 truncate">
                            {item.fileName}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-0.5">
                            <span className="font-semibold text-slate-700">
                              {typeLabel}
                            </span>
                            {item.projectTitle && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate max-w-[240px]">
                                  {item.projectTitle}
                                </span>
                              </>
                            )}
                            {item.sizeBytes ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">
                                  {formatFileSize(item.sizeBytes)}
                                </span>
                              </>
                            ) : null}
                            {item.updatedAt ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{formatDate(item.updatedAt)}</span>
                              </>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                        {isSafeHttpUrl(item.url) && (
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold transition-colors whitespace-nowrap"
                          >
                            <ExternalLink size={13} />
                            Open in Drive
                          </a>
                        )}
                        {onDeleteExport && (
                          <button
                            type="button"
                            onClick={() => onDeleteExport(item.id)}
                            className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                            title="Remove from Google Drive"
                            aria-label={`Remove ${item.fileName} from Google Drive`}
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : filteredProjects.length === 0 ? (
          <div className="text-center py-16 sm:py-24 px-4 bg-white rounded-xl border-2 border-dashed border-slate-200 shadow-sm">
            <div className="w-16 h-16 sm:w-20 sm:h-20 bg-blue-50 rounded-full flex items-center justify-center mx-auto mb-5 sm:mb-6 text-blue-500">
              {libraryFilter === 'childrens' ? (
                <Palette size={28} strokeWidth={1.5} />
              ) : (
                <Feather size={28} strokeWidth={1.5} />
              )}
            </div>
            <h3 className="text-lg font-bold text-slate-900 mb-2">
              {libraryFilter === 'childrens'
                ? "No children's books yet"
                : 'No manuscripts yet'}
            </h3>
            <p className="text-slate-500 text-sm sm:text-base max-w-md mx-auto mb-8 font-light leading-relaxed">
              {libraryFilter === 'childrens'
                ? 'Build a Character Bible, craft a rhyming or bedtime storyboard, illustrate every spread, and export KDP-ready PDFs.'
                : 'Begin your journey by creating a new manuscript or illustrated children’s picture book.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-4">
              <button
                onClick={onCreateProject}
                className="text-blue-600 font-semibold border-b-2 border-blue-100 hover:border-blue-600 pb-0.5 transition-all"
              >
                New Standard Manuscript &rarr;
              </button>
              <button
                onClick={onCreateChildrensProject}
                className="text-amber-700 font-semibold border-b-2 border-amber-200 hover:border-amber-600 pb-0.5 transition-all"
              >
                New Children&apos;s Book &rarr;
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-5">
            {filteredProjects.map((project) => {
              const isGenerating = generatingProjectId === project.id;
              const isKids = project.bookType === 'childrens';
              const kidsPages = project.picturePages || [];
              const kidsIllustrated = kidsPages.filter((p) =>
                Boolean(p.imageBase64)
              ).length;
              const kidsTrim = isKids
                ? getTrimSpec(project.childrensConfig?.trimSize)
                : null;
              const kidsAge = project.childrensConfig?.ageGroup || '3-5';
              const canExportDocx = isKids
                ? kidsPages.length > 0
                : Boolean(
                    project.outline &&
                      project.chapters.some((c) => c.content && !c.isGenerating)
                  );
              const canCreateSequel = isKids
                ? Boolean(project.outline || kidsPages.length > 0)
                : Boolean(project.outline);

              const statusLabel = isKids
                ? "Children's Book"
                : isGenerating
                  ? 'Writing Now'
                  : project.outline
                    ? 'In Progress'
                    : 'Drafting';

              const progressLabel = isKids
                ? kidsPages.length > 0
                  ? `${kidsPages.length} Story Pages`
                  : 'Character & Story Setup'
                : project.outline
                  ? `${project.outline.chapters.length} Chapters`
                  : 'Source Gathering';

              return (
                <div
                  key={project.id}
                  onClick={() => onSelectProject(project)}
                  className={`group bg-white rounded-2xl border border-slate-200 hover:border-blue-300 active:scale-[0.995] transition-all cursor-pointer flex flex-col sm:min-h-[14.5rem] relative overflow-hidden ${
                    isGenerating ? 'ring-2 ring-blue-500 ring-offset-2' : ''
                  }`}
                >
                  <div className="p-4 sm:p-6 flex-1 flex flex-col">
                    {/* Clean unboxed editorial metadata line */}
                    <div className="flex items-center justify-between gap-2 text-xs mb-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`font-semibold truncate ${
                            isKids ? 'text-amber-700' : 'text-blue-700'
                          }`}
                        >
                          {statusLabel}
                        </span>
                        {project.seriesId && (
                          <>
                            <span className="text-slate-300" aria-hidden="true">·</span>
                            <span className="text-purple-700 font-medium whitespace-nowrap">
                              {project.seriesIndex ? `Vol. ${project.seriesIndex}` : 'Series'}
                            </span>
                          </>
                        )}
                      </div>
                      <ChevronRight
                        size={16}
                        className="text-slate-300 group-hover:text-blue-600 transition-colors shrink-0 md:hidden"
                      />
                    </div>

                    <h3 className="font-serif font-bold text-lg sm:text-xl text-slate-900 mb-2 line-clamp-2 leading-snug group-hover:text-blue-700 transition-colors">
                      {project.title}
                    </h3>

                    {isKids && kidsTrim && (
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 mb-2 tabular-nums">
                        <span>{kidsTrim.shortLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span>Ages {kidsAge}</span>
                        {kidsPages.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-blue-700 font-medium">
                              {kidsIllustrated}/{kidsPages.length} illustrated
                            </span>
                          </>
                        )}
                      </div>
                    )}

                    <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-auto pt-1 tabular-nums">
                      {isGenerating ? (
                        <span className="text-blue-700 font-medium inline-flex items-center gap-1.5">
                          <Loader2 size={12} className="animate-spin" />
                          Auto-saving chapters...
                        </span>
                      ) : (
                        <>
                          <Clock size={12} className="text-slate-400 shrink-0" />
                          <span>Edited {formatDate(project.lastModified)}</span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Clean Card Footer */}
                  <div className="bg-slate-50/70 border-t border-slate-100 px-4 sm:px-6 py-2.5 flex items-center justify-between gap-2 relative z-20">
                    <span className="text-xs font-medium text-slate-600 truncate">
                      {progressLabel}
                    </span>

                    <div className="flex items-center gap-0.5 shrink-0">
                      {canExportDocx && (
                        <button
                          type="button"
                          onClick={(e) => handleDownloadDocx(e, project)}
                          disabled={exportingDocxId === project.id}
                          className="min-h-[38px] px-2.5 text-blue-700 hover:bg-blue-50 rounded-lg transition-colors flex items-center gap-1 text-xs font-semibold whitespace-nowrap"
                          title="Download DOCX"
                          aria-label="Download DOCX"
                        >
                          {exportingDocxId === project.id ? (
                            <Loader2 size={14} className="animate-spin" />
                          ) : (
                            <FileDown size={14} />
                          )}
                          <span>DOCX</span>
                        </button>
                      )}
                      {onCreateSequel && canCreateSequel && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onCreateSequel(project);
                          }}
                          className="min-w-[38px] min-h-[38px] flex items-center justify-center text-slate-500 hover:text-purple-700 hover:bg-purple-50 rounded-lg transition-colors"
                          title={
                            isKids
                              ? 'Create Sequel (Carries Character Bible & Art Style)'
                              : 'Create Sequel / Next in Series'
                          }
                          aria-label="Create sequel"
                        >
                          <BookCopy size={16} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => handleBackup(e, project)}
                        className="min-w-[38px] min-h-[38px] flex items-center justify-center text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition-colors"
                        title="Backup JSON"
                        aria-label="Backup project JSON"
                      >
                        <Download size={16} />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => onDeleteProject(project.id, e)}
                        className="min-w-[38px] min-h-[38px] flex items-center justify-center text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                        title="Delete"
                        aria-label="Delete project"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Native Mobile Fixed Bottom Tab Bar */}
      <nav
        aria-label="Primary navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200 pb-safe shadow-[0_-4px_16px_rgba(15,23,42,0.06)]"
      >
        <div className="grid grid-cols-5 items-center h-16 px-1">
          <button
            type="button"
            onClick={() => setLibraryFilter(isLibraryTab ? libraryFilter : 'all')}
            className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
              isLibraryTab ? 'text-blue-700' : 'text-slate-500'
            }`}
          >
            <BookOpen size={20} strokeWidth={isLibraryTab ? 2.25 : 1.75} />
            <span className="text-[10px] font-semibold tracking-tight">Library</span>
          </button>

          <button
            type="button"
            onClick={() => setLibraryFilter('characters')}
            className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
              libraryFilter === 'characters' ? 'text-blue-700' : 'text-slate-500'
            }`}
          >
            <Users size={20} strokeWidth={libraryFilter === 'characters' ? 2.25 : 1.75} />
            <span className="text-[10px] font-semibold tracking-tight">Characters</span>
          </button>

          <div className="flex items-center justify-center">
            <button
              type="button"
              onClick={() => setShowCreateSheet(true)}
              className="w-11 h-11 rounded-2xl bg-blue-600 hover:bg-blue-700 active:scale-95 text-white flex items-center justify-center shadow-md shadow-blue-600/25 transition-transform"
              aria-label="Create new project"
            >
              <Plus size={22} strokeWidth={2.5} />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setLibraryFilter('exports')}
            className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
              libraryFilter === 'exports' ? 'text-blue-700' : 'text-slate-500'
            }`}
          >
            <FolderArchive size={20} strokeWidth={libraryFilter === 'exports' ? 2.25 : 1.75} />
            <span className="text-[10px] font-semibold tracking-tight">Exports</span>
          </button>

          <button
            type="button"
            onClick={() => setShowMenuSheet(true)}
            className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
              showMenuSheet ? 'text-blue-700' : 'text-slate-500'
            }`}
          >
            <Sliders size={20} strokeWidth={showMenuSheet ? 2.25 : 1.75} />
            <span className="text-[10px] font-semibold tracking-tight">Tools</span>
          </button>
        </div>
      </nav>

      {/* Mobile Slide-Up Create Sheet */}
      {showCreateSheet && (
        <div
          className="md:hidden fixed inset-0 z-50 bg-slate-900/55 flex items-end"
          onClick={() => setShowCreateSheet(false)}
        >
          <div
            className="w-full max-h-[85dvh] overflow-y-auto scroll-touch bg-white rounded-t-3xl shadow-2xl border-t border-slate-200 px-5 pt-2 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto mt-1 mb-4" />
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-serif text-lg font-bold text-slate-900">
                Create New
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateSheet(false)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-slate-400 hover:bg-slate-100"
                aria-label="Close"
              >
                <X size={20} />
              </button>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  setShowCreateSheet(false);
                  onCreateProject();
                }}
                className="w-full flex items-center gap-3.5 p-3.5 rounded-2xl bg-blue-50/80 hover:bg-blue-100/70 border border-blue-200/70 text-left transition-colors"
              >
                <div className="w-11 h-11 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                  <Feather size={20} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-sm text-slate-900">
                    New Standard Book
                  </div>
                  <div className="text-xs text-slate-600">
                    Chapters, outline, audiobook &amp; KDP export
                  </div>
                </div>
                <ChevronRight size={18} className="text-blue-400 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowCreateSheet(false);
                  onCreateChildrensProject();
                }}
                className="w-full flex items-center gap-3.5 p-3.5 rounded-2xl bg-amber-50/80 hover:bg-amber-100/70 border border-amber-200/80 text-left transition-colors"
              >
                <div className="w-11 h-11 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center shrink-0">
                  <Palette size={20} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-sm text-slate-900">
                    New Children&apos;s Book
                  </div>
                  <div className="text-xs text-slate-600">
                    Illustrated spreads, Character Vault &amp; print PDF
                  </div>
                </div>
                <ChevronRight size={18} className="text-amber-500 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowCreateSheet(false);
                  setLibraryFilter('characters');
                  handleOpenNewCharacter();
                }}
                className="w-full flex items-center gap-3.5 p-3.5 rounded-2xl bg-slate-50 hover:bg-slate-100 border border-slate-200/80 text-left transition-colors"
              >
                <div className="w-11 h-11 rounded-xl bg-slate-800 text-white flex items-center justify-center shrink-0">
                  <Users size={20} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-sm text-slate-900">
                    New Vault Character
                  </div>
                  <div className="text-xs text-slate-600">
                    Build a reusable 3-view character model sheet
                  </div>
                </div>
                <ChevronRight size={18} className="text-slate-400 shrink-0" />
              </button>

              {onImportProject && (
                <button
                  type="button"
                  onClick={() => {
                    setShowCreateSheet(false);
                    importInputRef.current?.click();
                  }}
                  className="w-full flex items-center gap-3.5 px-4 min-h-[52px] rounded-2xl hover:bg-slate-50 border border-slate-200 text-left transition-colors"
                >
                  <Upload size={18} className="text-slate-600 shrink-0" />
                  <span className="font-semibold text-sm text-slate-800 flex-1">
                    Import Backup (.json)
                  </span>
                  <ChevronRight size={16} className="text-slate-400 shrink-0" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mobile Slide-Up Account & Tools Sheet */}
      {showMenuSheet && (
        <div
          className="md:hidden fixed inset-0 z-50 bg-slate-900/55 flex items-end"
          onClick={() => setShowMenuSheet(false)}
        >
          <div
            className="w-full max-h-[85dvh] overflow-y-auto scroll-touch bg-white rounded-t-3xl shadow-2xl border-t border-slate-200 px-5 pt-2 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto mt-1 mb-4" />

            <div className="flex items-center justify-between mb-4">
              <div className="min-w-0">
                <h3 className="font-serif text-lg font-bold text-slate-900 truncate">
                  {user?.fullName || user?.penName || user?.username || 'Author Studio'}
                </h3>
                {user?.username && (
                  <p className="text-xs text-slate-500 truncate">
                    @{user.username}
                    {user.penName && user.penName !== user.fullName
                      ? ` · Pen name: ${user.penName}`
                      : ''}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowMenuSheet(false)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 shrink-0"
                aria-label="Close menu"
              >
                <X size={20} />
              </button>
            </div>

            <div className="space-y-2">
              <PWAInstallButton
                variant="menu-row"
                onActionComplete={() => setShowMenuSheet(false)}
              />

              {user && (
                <button
                  type="button"
                  onClick={() => {
                    setShowMenuSheet(false);
                    handleCloudSync();
                  }}
                  disabled={isSyncing}
                  className="w-full flex items-center gap-3.5 px-4 min-h-[52px] rounded-xl bg-slate-50 hover:bg-slate-100 text-left transition-colors"
                >
                  <Cloud size={18} className="text-blue-700 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-slate-900">
                      {isSyncing ? 'Syncing to Drive...' : 'Sync Everything to Drive'}
                    </div>
                    <div className="text-xs text-slate-500">
                      Books, characters, exports &amp; settings
                    </div>
                  </div>
                  <ChevronRight size={16} className="text-slate-400 shrink-0" />
                </button>
              )}

              {onOpenModels && (
                <button
                  type="button"
                  onClick={() => {
                    setShowMenuSheet(false);
                    onOpenModels();
                  }}
                  className="w-full flex items-center gap-3.5 px-4 min-h-[52px] rounded-xl bg-slate-50 hover:bg-slate-100 text-left transition-colors"
                >
                  <Sliders size={18} className="text-slate-700 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-slate-900">
                      AI Model Presets
                    </div>
                    <div className="text-xs text-slate-500">
                      Configure writing, image &amp; editing models
                    </div>
                  </div>
                  <ChevronRight size={16} className="text-slate-400 shrink-0" />
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setShowMenuSheet(false);
                  setShowTrends(true);
                }}
                className="w-full flex items-center gap-3.5 px-4 min-h-[52px] rounded-xl bg-slate-50 hover:bg-slate-100 text-left transition-colors"
              >
                <TrendingUp size={18} className="text-slate-700 shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-slate-900">
                    Market Trends Research
                  </div>
                  <div className="text-xs text-slate-500">
                    Discover trending KDP &amp; e-book niches
                  </div>
                </div>
                <ChevronRight size={16} className="text-slate-400 shrink-0" />
              </button>

              {onImportProject && (
                <button
                  type="button"
                  onClick={() => {
                    setShowMenuSheet(false);
                    importInputRef.current?.click();
                  }}
                  className="w-full flex items-center gap-3.5 px-4 min-h-[52px] rounded-xl bg-slate-50 hover:bg-slate-100 text-left transition-colors"
                >
                  <Upload size={18} className="text-slate-700 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-slate-900">
                      Import JSON Backup
                    </div>
                    <div className="text-xs text-slate-500">
                      Restore a previously exported book file
                    </div>
                  </div>
                  <ChevronRight size={16} className="text-slate-400 shrink-0" />
                </button>
              )}

              {/* Live AI Cost Summary (replaces floating mobile badge) */}
              <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-slate-200 bg-white mt-2">
                <div className="flex items-center gap-2.5 text-slate-700">
                  <Coins size={16} className="text-blue-600 shrink-0" />
                  <span className="text-xs font-semibold">AI Usage Cost</span>
                </div>
                <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-slate-600">
                  <span>Session {formatUsd(costs.sessionCost)}</span>
                  <span className="text-slate-300" aria-hidden="true">·</span>
                  <span>{formatTokenCount(costs.totalTokens)} tok</span>
                </div>
              </div>

              {user && onLogout && (
                <button
                  type="button"
                  onClick={() => {
                    setShowMenuSheet(false);
                    onLogout();
                  }}
                  className="w-full flex items-center justify-center gap-2 mt-2 min-h-[48px] rounded-xl border border-red-200 bg-red-50/70 hover:bg-red-100 text-red-700 text-sm font-semibold transition-colors"
                >
                  <LogOut size={16} />
                  Sign Out
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Market Trends Modal */}
      {showTrends && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 sm:backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full max-w-4xl h-[100dvh] sm:h-[85dvh] rounded-none sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden border-0 sm:border border-slate-200">
            {/* Modal Header */}
            <div className="bg-blue-950 text-white pt-safe shrink-0">
              <div className="p-4 sm:p-6 flex justify-between items-start gap-3">
                <div className="min-w-0">
                  <h2 className="text-xl sm:text-2xl font-serif font-bold flex items-center gap-2">
                    <Globe size={22} className="text-blue-300 shrink-0" />
                    <span className="truncate">
                      {trendCategory === 'childrens'
                        ? "Children's Book & KDP Market Research"
                        : 'E-Book Market Research'}
                    </span>
                  </h2>
                  <p className="text-blue-200 text-xs sm:text-sm mt-1">
                    {trendCategory === 'childrens'
                      ? 'Live web research of Amazon KDP picture books, board books, and early-reader niches.'
                      : 'Deep web analysis of current sales trends and popular genres.'}
                  </p>
                </div>
                <button
                  onClick={() => setShowTrends(false)}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center text-blue-200 hover:text-white hover:bg-white/10 rounded-lg transition-colors shrink-0"
                  aria-label="Close market trends"
                >
                  <X size={22} />
                </button>
              </div>

              {/* Category Toggle Bar */}
              <div className="px-4 sm:px-6 pb-4 flex items-center gap-2">
                <div className="inline-flex rounded-xl bg-blue-900/70 p-1 border border-blue-800">
                  <button
                    type="button"
                    onClick={() => {
                      setTrendCategory('standard');
                      setTrendData(null);
                    }}
                    className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                      trendCategory === 'standard'
                        ? 'bg-white text-blue-950'
                        : 'text-blue-200 hover:text-white'
                    }`}
                  >
                    Standard Books
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTrendCategory('childrens');
                      setTrendData(null);
                    }}
                    className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                      trendCategory === 'childrens'
                        ? 'bg-amber-400 text-slate-950'
                        : 'text-blue-200 hover:text-white'
                    }`}
                  >
                    <Palette size={13} />
                    Children&apos;s Books (KDP)
                  </button>
                </div>
              </div>
            </div>

            {/* Modal Body */}
            <div className="flex-1 min-h-0 overflow-y-auto scroll-touch p-4 sm:p-8 pb-[max(2rem,env(safe-area-inset-bottom))] bg-slate-50">
              {!trendData && !isResearching && (
                <div className="flex flex-col items-center justify-center h-full text-center space-y-6">
                  <div
                    className={`w-20 h-20 rounded-full flex items-center justify-center ${
                      trendCategory === 'childrens'
                        ? 'bg-amber-100 text-amber-600'
                        : 'bg-blue-100 text-blue-600'
                    }`}
                  >
                    {trendCategory === 'childrens' ? (
                      <Palette size={38} />
                    ) : (
                      <TrendingUp size={40} />
                    )}
                  </div>
                  <div className="max-w-md">
                    <h3 className="text-xl font-bold text-slate-900 mb-2">
                      {trendCategory === 'childrens'
                        ? "Discover Trending Children's Book Niches"
                        : 'Discover Your Next Bestseller'}
                    </h3>
                    <p className="text-slate-500 mb-8 text-sm sm:text-base">
                      {trendCategory === 'childrens'
                        ? 'Research live Amazon KDP picture book demand, age bands, trim sizes, art styles, and rhyming vs. prose hooks.'
                        : 'Our AI will scour the web for real-time data on gross sales, trending tropes, and rising niches to help you find a profitable story idea.'}
                    </p>
                    <button
                      onClick={() => handleResearch(trendCategory)}
                      className="bg-blue-600 hover:bg-blue-500 text-white px-8 py-4 rounded-xl font-bold text-lg shadow-xl shadow-blue-600/20 hover:scale-105 transition-all flex items-center gap-3 mx-auto"
                    >
                      <Lightbulb size={20} />
                      {trendCategory === 'childrens'
                        ? "Analyze Children's KDP Trends"
                        : 'Analyze Market Trends'}
                    </button>
                  </div>
                </div>
              )}

              {isResearching && (
                <div className="flex flex-col items-center justify-center h-full text-center space-y-6 animate-pulse">
                  <Loader2 size={48} className="animate-spin text-blue-600" />
                  <h3 className="text-xl font-bold text-slate-700">
                    {trendCategory === 'childrens'
                      ? "Scanning Children's KDP Niches..."
                      : 'Analyzing Global Sales Data...'}
                  </h3>
                </div>
              )}

              {trendData && (
                <div className="animate-in fade-in slide-in-from-bottom-4 space-y-6">
                  {trendData.trends && trendData.trends.length > 0 ? (
                    <>
                      {trendData.summary && (
                        <div className="bg-blue-50 border border-blue-100 rounded-xl p-5 text-slate-700 text-sm leading-relaxed">
                          <div className="text-xs font-bold uppercase tracking-wider text-blue-700 mb-1">
                            Market Overview
                          </div>
                          {trendData.summary}
                        </div>
                      )}

                      <div className="space-y-5">
                        {trendData.trends.map((trend, idx) => (
                          <div
                            key={`${trend.genre}-${idx}`}
                            className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden hover:border-blue-200 hover:shadow-md transition-all"
                          >
                            <div className="p-6">
                              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-4">
                                <div className="flex items-start gap-3">
                                  <span className="shrink-0 w-7 h-7 rounded-lg bg-blue-950 text-white font-bold text-xs flex items-center justify-center mt-0.5">
                                    #{idx + 1}
                                  </span>
                                  <div>
                                    <h3 className="font-serif font-bold text-lg text-slate-900 leading-snug">
                                      {trend.genre}
                                    </h3>
                                    <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs text-slate-500">
                                      {trend.salesPotential && (
                                        <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                                          <BarChart3 size={13} />
                                          {trend.salesPotential}
                                        </span>
                                      )}
                                      {trend.ageGroup && (
                                        <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 font-bold text-[11px]">
                                          Ages {trend.ageGroup}
                                        </span>
                                      )}
                                      {trend.trimSize && (
                                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[11px]">
                                          {trend.trimSize}
                                        </span>
                                      )}
                                      {trend.artStylePreset && (
                                        <span className="px-2 py-0.5 rounded bg-purple-50 text-purple-700 font-semibold text-[11px] capitalize">
                                          {trend.artStylePreset.replace('-', ' ')}
                                        </span>
                                      )}
                                      {trend.storyStyle && (
                                        <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-semibold text-[11px] capitalize">
                                          {trend.storyStyle}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>

                                {onCreateFromTrend && (
                                  <button
                                    onClick={() => handleUseTrendIdea(trend)}
                                    className="shrink-0 bg-blue-600 hover:bg-blue-500 text-white px-4 py-2.5 rounded-lg font-bold text-xs flex items-center justify-center gap-2 shadow-sm hover:shadow-md transition-all cursor-pointer"
                                  >
                                    <Sparkles size={14} />
                                    Use This Book Idea
                                    <ArrowRight size={14} />
                                  </button>
                                )}
                              </div>

                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm text-slate-600 mb-5">
                                {trend.whyTrending && (
                                  <div className="bg-slate-50 rounded-lg p-3.5 border border-slate-100">
                                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1 flex items-center gap-1.5">
                                      <TrendingUp size={12} className="text-blue-500" />
                                      Why It&apos;s Trending
                                    </div>
                                    <p className="leading-relaxed text-slate-700 text-xs sm:text-sm">
                                      {trend.whyTrending}
                                    </p>
                                  </div>
                                )}
                                {trend.targetAudience && (
                                  <div className="bg-slate-50 rounded-lg p-3.5 border border-slate-100">
                                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1 flex items-center gap-1.5">
                                      <Users size={12} className="text-blue-500" />
                                      Target Audience
                                    </div>
                                    <p className="leading-relaxed text-slate-700 text-xs sm:text-sm">
                                      {trend.targetAudience}
                                    </p>
                                  </div>
                                )}
                              </div>

                              <div className="bg-amber-50/70 border border-amber-100 rounded-lg p-4">
                                <div className="flex items-center justify-between gap-2 mb-1.5">
                                  <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800 flex items-center gap-1.5">
                                    <Lightbulb size={12} />
                                    Suggested Book Concept
                                  </span>
                                  {trend.recommendedStyle && (
                                    <span className="text-[11px] font-medium text-amber-700 capitalize">
                                      Style: {trend.storyStyle || trend.recommendedStyle}
                                    </span>
                                  )}
                                </div>
                                <div className="font-serif font-bold text-slate-900 text-base mb-1">
                                  {trend.bookTitle}
                                </div>
                                <p className="text-sm text-slate-700 leading-relaxed">
                                  {trend.bookIdeaPrompt}
                                </p>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <div className="prose prose-slate max-w-none prose-headings:font-serif prose-headings:text-blue-900 prose-a:text-blue-600">
                      <ReactMarkdown>{trendData.content}</ReactMarkdown>
                    </div>
                  )}

                  {trendData.sources.filter((s) => isSafeHttpUrl(s.uri)).length > 0 && (
                    <div className="mt-8 pt-6 border-t border-slate-200">
                      <h4 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-4">
                        Sources &amp; References
                      </h4>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {trendData.sources
                          .filter((s) => isSafeHttpUrl(s.uri))
                          .map((source, idx) => (
                            <a
                              key={idx}
                              href={source.uri}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center gap-2 p-3 bg-white border border-slate-200 rounded-lg text-sm text-slate-600 hover:text-blue-600 hover:border-blue-300 transition-all group"
                            >
                              <ExternalLink
                                size={14}
                                className="shrink-0 group-hover:text-blue-500"
                              />
                              <span className="truncate">{source.title}</span>
                            </a>
                          ))}
                      </div>
                    </div>
                  )}

                  <div className="mt-8 flex justify-center">
                    <button
                      onClick={() => handleResearch(trendCategory)}
                      className="text-blue-600 hover:text-blue-800 font-bold text-sm flex items-center gap-2 bg-blue-50 hover:bg-blue-100 px-4 py-2 rounded-lg transition-colors"
                    >
                      <TrendingUp size={14} /> Refresh Analysis
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Character Vault Builder Modal */}
      {isCharacterBuilderOpen && (
        <CharacterBuilderModal
          initialCharacter={editingCharacter}
          onSave={handleSaveBuiltCharacter}
          onClose={() => {
            setIsCharacterBuilderOpen(false);
            setEditingCharacter(null);
          }}
        />
      )}
    </div>
  );
};
