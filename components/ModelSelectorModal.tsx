import React, { useEffect, useState } from 'react';
import {
  X,
  Check,
  Sliders,
  PenTool,
  Sparkles,
  Image as ImageIcon,
  Mic,
  Headphones,
  Layers,
  RotateCcw,
} from 'lucide-react';
import {
  DEFAULT_MODEL_PREFERENCES,
  MODEL_BUNDLES,
  MODEL_TASK_META,
  ModelPreferences,
  ModelPreferencesService,
  ModelTask,
  getPresetsForTask,
} from '../services/models';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

interface ModelSelectorModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const TASK_ORDER: ModelTask[] = [
  'writing',
  'editing',
  'image',
  'transcription',
  'tts',
];

const TASK_ICONS: Record<ModelTask, React.FC<{ size?: number; className?: string }>> = {
  writing: PenTool,
  editing: Sparkles,
  image: ImageIcon,
  transcription: Mic,
  tts: Headphones,
};

export const ModelSelectorModal: React.FC<ModelSelectorModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [prefs, setPrefs] = useState<ModelPreferences>(() =>
    ModelPreferencesService.getPreferences()
  );
  const [activeTask, setActiveTask] = useState<ModelTask>('writing');

  useBodyScrollLock(isOpen);

  useEffect(() => {
    return ModelPreferencesService.subscribe(setPrefs);
  }, []);

  if (!isOpen) return null;

  const handleSelectModel = (task: ModelTask, modelId: string) => {
    ModelPreferencesService.savePreferences({ [task]: modelId });
  };

  const handleApplyBundle = (bundleModels: ModelPreferences) => {
    ModelPreferencesService.savePreferences(bundleModels);
  };

  const handleReset = () => {
    ModelPreferencesService.savePreferences(DEFAULT_MODEL_PREFERENCES);
  };

  const isBundleActive = (bundleModels: ModelPreferences) =>
    TASK_ORDER.every((task) => prefs[task] === bundleModels[task]);

  const presets = getPresetsForTask(activeTask);
  const ActiveIcon = TASK_ICONS[activeTask];

  return (
    <div className="fixed inset-0 z-[70] bg-slate-900/60 sm:backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full max-w-4xl h-[100dvh] sm:h-auto sm:max-h-[88dvh] rounded-none sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden border-0 sm:border border-slate-200">
        {/* Header */}
        <div className="bg-blue-950 text-white pt-safe shrink-0">
          <div className="px-4 sm:px-6 py-3.5 sm:py-5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <div className="p-2 sm:p-2.5 bg-white/10 rounded-xl border border-white/10 text-blue-200 shrink-0">
                <Sliders size={18} />
              </div>
              <div className="min-w-0">
                <h2 className="text-base sm:text-xl font-serif font-bold tracking-tight truncate">
                  OpenRouter AI Models
                </h2>
                <p className="text-blue-200 text-xs mt-0.5 line-clamp-1">
                  Choose a curated preset for each stage of your book workflow.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                onClick={handleReset}
                className="min-w-[40px] min-h-[40px] text-xs font-medium text-blue-200 hover:text-white bg-white/10 hover:bg-white/15 px-2.5 rounded-lg transition-colors flex items-center justify-center gap-1.5"
                title="Reset to Recommended Defaults"
                aria-label="Reset to Recommended Defaults"
              >
                <RotateCcw size={14} />
                <span className="hidden sm:inline">Reset</span>
              </button>
              <button
                onClick={onClose}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-blue-200 hover:text-white hover:bg-white/10 rounded-lg transition-colors"
                aria-label="Close modal"
              >
                <X size={20} />
              </button>
            </div>
          </div>
        </div>

        {/* Quick Preset Bundles — compact horizontal rail on mobile so model list gets maximum height */}
        <div className="px-4 sm:px-6 py-2.5 sm:py-4 bg-slate-50 border-b border-slate-200 shrink-0">
          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-slate-400 mb-2">
            <Layers size={12} />
            Quick Preset Profiles
          </div>
          <div className="flex md:grid md:grid-cols-4 gap-2 overflow-x-auto no-scrollbar pb-0.5">
            {MODEL_BUNDLES.map((bundle) => {
              const active = isBundleActive(bundle.models);
              return (
                <button
                  key={bundle.id}
                  onClick={() => handleApplyBundle(bundle.models)}
                  className={`text-left p-2.5 sm:p-3 rounded-xl border transition-all shrink-0 w-[180px] md:w-auto ${
                    active
                      ? 'bg-blue-50 border-blue-500 ring-1 ring-blue-500 shadow-sm'
                      : 'bg-white border-slate-200 hover:border-blue-300'
                  }`}
                >
                  <div className="flex items-center justify-between mb-0.5 sm:mb-1 gap-1">
                    <span
                      className={`text-xs font-bold truncate ${
                        active ? 'text-blue-800' : 'text-slate-800'
                      }`}
                    >
                      {bundle.name}
                    </span>
                    {active && <Check size={14} className="text-blue-600 shrink-0" />}
                  </div>
                  <p className="text-[11px] text-slate-500 leading-snug line-clamp-2">
                    {bundle.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Body: Task Sidebar + Preset List */}
        <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
          {/* Task Tabs */}
          <div className="md:w-64 border-b md:border-b-0 md:border-r border-slate-200 bg-white p-2 sm:p-3 flex md:flex-col gap-1.5 overflow-x-auto no-scrollbar md:overflow-y-auto shrink-0">
            {TASK_ORDER.map((task) => {
              const Icon = TASK_ICONS[task];
              const isActive = activeTask === task;
              const selectedPreset = getPresetsForTask(task).find(
                (p) => p.id === prefs[task]
              );
              return (
                <button
                  key={task}
                  onClick={() => setActiveTask(task)}
                  className={`text-left px-3 py-2.5 rounded-xl border transition-all flex items-start gap-2.5 shrink-0 md:shrink ${
                    isActive
                      ? 'bg-blue-50 border-blue-200 text-blue-900'
                      : 'border-transparent hover:bg-slate-50 text-slate-600'
                  }`}
                >
                  <div
                    className={`p-1.5 rounded-lg mt-0.5 shrink-0 ${
                      isActive
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    <Icon size={14} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate">
                      {MODEL_TASK_META[task].title}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate mt-0.5">
                      {selectedPreset?.name || prefs[task]}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Model Cards for Active Task */}
          <div className="flex-1 min-h-0 overflow-y-auto scroll-touch p-4 sm:p-5 bg-slate-50/50">
            <div className="flex items-start gap-3 mb-4">
              <div className="p-2 bg-blue-100 text-blue-700 rounded-lg">
                <ActiveIcon size={18} />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-base">
                  {MODEL_TASK_META[activeTask].title}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {MODEL_TASK_META[activeTask].subtitle}
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              {presets.map((preset) => {
                const isSelected = prefs[activeTask] === preset.id;
                return (
                  <button
                    key={`${preset.task}-${preset.id}`}
                    onClick={() => handleSelectModel(activeTask, preset.id)}
                    className={`w-full text-left p-4 rounded-xl border transition-all flex items-start justify-between gap-4 ${
                      isSelected
                        ? 'bg-white border-blue-500 ring-1 ring-blue-500 shadow-md shadow-blue-900/5'
                        : 'bg-white border-slate-200 hover:border-blue-300 hover:shadow-sm'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className="font-bold text-sm text-slate-900">
                          {preset.name}
                        </span>
                        <span className="text-[11px] font-medium text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
                          {preset.provider}
                        </span>
                        {preset.badge && (
                          <span
                            className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded ${
                              preset.badge === 'Free'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-blue-50 text-blue-700 border border-blue-200'
                            }`}
                          >
                            {preset.badge}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        {preset.description}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-400">
                        <span>{preset.id}</span>
                        <span>•</span>
                        <span className="text-slate-600 font-semibold">
                          {preset.pricing.label}
                        </span>
                      </div>
                    </div>

                    <div
                      className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                        isSelected
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'border-slate-300 bg-white'
                      }`}
                    >
                      {isSelected && <Check size={14} strokeWidth={3} />}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] bg-white border-t border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <p className="text-xs text-slate-500 leading-snug">
            Powered by <span className="font-semibold text-slate-700">OpenRouter</span>. Saved automatically.
          </p>
          <button
            onClick={onClose}
            className="bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold px-5 py-2.5 rounded-lg transition-colors shadow-sm shrink-0"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
