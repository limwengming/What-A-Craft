import React from 'react';
import { Lock, SlidersHorizontal } from 'lucide-react';
import { DIFFICULTIES, Difficulty, DIFFICULTY_META, getDifficultyLabel } from '../game/blocks';
import { detectMobileTouchDevice, RenderResolution } from '../game/mobile';
import { EngineSettings } from '../game/VoxelEngine';

interface OptionsPanelProps {
  settings: EngineSettings;
  isFullscreen: boolean;
  difficulty?: Difficulty;
  difficultyDisabled?: boolean;
  onChangeDifficulty?: (next: Difficulty) => void;
  onUpdateSettings: (partial: Partial<EngineSettings>) => void;
  onToggleFullscreen: () => void;
  onOpenHudEditor?: () => void;
  onUiHover: () => void;
  onUiClick: () => void;
}

const RESOLUTION_STEPS: RenderResolution[] = ['performance', 'balanced', 'native'];
const RESOLUTION_LABELS: Record<RenderResolution, string> = {
  performance: '0.75x Performance',
  balanced: '1.0x Balanced',
  native: 'Native Fancy',
};

const SwitchRow: React.FC<{
  testId: string;
  label: string;
  description?: string;
  checked: boolean;
  onToggle: () => void;
}> = ({ testId, label, description, checked, onToggle }) => (
  <div className="mc-options-item bg-black/35 border border-white/10 p-3 flex items-center justify-between gap-3">
    <div className="min-w-0">
      <div className="text-xs font-bold text-stone-200 leading-tight">{label}</div>
      {description && (
        <div className="text-[10px] text-stone-400 mt-0.5 leading-tight">{description}</div>
      )}
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      data-testid={testId}
      onClick={onToggle}
      className={`shrink-0 min-w-[64px] h-7 px-2 border-2 text-xs font-bold cursor-pointer transition-colors ${
        checked
          ? 'bg-[#4b8232] border-[#93e06e] text-white'
          : 'bg-[#2a2d33] border-[#525660] text-stone-300'
      }`}
    >
      {checked ? 'ON' : 'OFF'}
    </button>
  </div>
);

export const OptionsPanel: React.FC<OptionsPanelProps> = ({
  settings,
  isFullscreen,
  difficulty,
  difficultyDisabled = false,
  onChangeDifficulty,
  onUpdateSettings,
  onToggleFullscreen,
  onOpenHudEditor,
  onUiHover,
  onUiClick,
}) => {
  const cycleDayOption = () => {
    onUiClick();
    if (!settings.dayCycleEnabled) {
      onUpdateSettings({ dayCycleEnabled: true, dayCycleSpeed: 1 });
    } else if (settings.dayCycleSpeed < 2) {
      onUpdateSettings({ dayCycleEnabled: true, dayCycleSpeed: 3 });
    } else {
      onUpdateSettings({ dayCycleEnabled: false, dayCycleSpeed: 1 });
    }
  };

  const dayCycleLabel = !settings.dayCycleEnabled
    ? 'Off'
    : settings.dayCycleSpeed >= 2
      ? 'Fast (3x)'
      : 'Normal (1x)';

  const isMobile = detectMobileTouchDevice();
  const maxRenderDistance = isMobile ? 6 : 12;
  const resStepIdx = Math.max(0, RESOLUTION_STEPS.indexOf(settings.renderResolution));
  const activeDifficulty: Difficulty = difficulty ?? settings.difficulty ?? 'normal';

  return (
    <div className="space-y-2.5 sm:space-y-4">
      {/* Classic Four-Tier Difficulty Selector */}
      <div className="mc-options-item bg-black/35 border border-white/10 p-3">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <span className="text-xs font-bold text-stone-200">Difficulty</span>
          {difficultyDisabled ? (
            <span className="inline-flex items-center gap-1 text-[11px] text-stone-400">
              <Lock className="w-3 h-3" />
              <span>Host / OP only in Multiplayer</span>
            </span>
          ) : (
            <span className="text-xs font-bold text-[#ffff88]">
              {getDifficultyLabel(activeDifficulty)}
            </span>
          )}
        </div>
        <div className="grid grid-cols-4 gap-1.5" data-testid="opt-difficulty-selector">
          {DIFFICULTIES.map((diff) => {
            const selected = activeDifficulty === diff;
            return (
              <button
                key={diff}
                type="button"
                disabled={difficultyDisabled}
                data-testid={`opt-diff-${diff}`}
                onMouseEnter={onUiHover}
                onClick={() => {
                  if (difficultyDisabled) return;
                  onUiClick();
                  if (onChangeDifficulty) {
                    onChangeDifficulty(diff);
                  } else {
                    onUpdateSettings({ difficulty: diff });
                  }
                }}
                className={`py-1.5 text-xs font-bold border-2 transition-colors ${
                  difficultyDisabled ? 'opacity-65 cursor-not-allowed' : 'cursor-pointer'
                } ${
                  selected
                    ? 'bg-[#4b8232] border-[#d6ffbf] text-white'
                    : 'bg-[#1c1f26] border-[#4e535e] text-stone-300 hover:border-stone-300'
                }`}
              >
                {getDifficultyLabel(diff)}
              </button>
            );
          })}
        </div>
        <p className="mt-1.5 text-[11px] text-stone-300 leading-snug">
          {DIFFICULTY_META[activeDifficulty].description}
        </p>
      </div>

      <div className="mc-options-grid grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-4">
        {/* Render Distance (2 - 12 desktop, 2 - 6 mobile) */}
        <div className="mc-options-item bg-black/35 border border-white/10 p-3">
          <div className="flex justify-between text-xs font-bold text-stone-200 mb-1">
            <span>Render Distance</span>
            <span className="tabular-nums text-[#ffff88]">
              {Math.min(maxRenderDistance, settings.renderDistance)} Chunks
            </span>
          </div>
          <input
            type="range"
            data-testid="opt-render-distance"
            min={2}
            max={maxRenderDistance}
            step={1}
            value={Math.min(maxRenderDistance, settings.renderDistance)}
            onChange={(e) => onUpdateSettings({ renderDistance: Number(e.target.value) })}
            className="w-full accent-[#5ab841] cursor-pointer"
          />
        </div>

        {/* Render Resolution (Adaptive DPR Preset) */}
        <div className="mc-options-item bg-black/35 border border-white/10 p-3">
          <div className="flex justify-between text-xs font-bold text-stone-200 mb-1 gap-2">
            <span>Render Resolution</span>
            <span className="tabular-nums text-[#ffff88] truncate">
              {RESOLUTION_LABELS[settings.renderResolution]}
            </span>
          </div>
          <input
            type="range"
            data-testid="opt-render-resolution"
            min={0}
            max={2}
            step={1}
            value={resStepIdx}
            onChange={(e) => {
              const idx = Math.max(0, Math.min(2, Number(e.target.value)));
              onUpdateSettings({ renderResolution: RESOLUTION_STEPS[idx] });
            }}
            className="w-full accent-[#5ab841] cursor-pointer"
          />
        </div>

        {/* Field of View (60 - 100) */}
        <div className="mc-options-item bg-black/35 border border-white/10 p-3">
          <div className="flex justify-between text-xs font-bold text-stone-200 mb-1">
            <span>FOV</span>
            <span className="tabular-nums text-[#ffff88]">{settings.fov}°</span>
          </div>
          <input
            type="range"
            data-testid="opt-fov"
            min={60}
            max={100}
            step={1}
            value={settings.fov}
            onChange={(e) => onUpdateSettings({ fov: Number(e.target.value) })}
            className="w-full accent-[#5ab841] cursor-pointer"
          />
        </div>

        {/* Mouse / Touch Look Sensitivity (0.1x - 3.0x) */}
        <div className="mc-options-item bg-black/35 border border-white/10 p-3">
          <div className="flex justify-between text-xs font-bold text-stone-200 mb-1">
            <span>{isMobile ? 'Look Sensitivity' : 'Mouse Sensitivity'}</span>
            <span className="tabular-nums text-[#ffff88]">
              {settings.mouseSensitivity.toFixed(1)}x
            </span>
          </div>
          <input
            type="range"
            data-testid="opt-sensitivity"
            min={0.1}
            max={3.0}
            step={0.1}
            value={settings.mouseSensitivity}
            onChange={(e) => onUpdateSettings({ mouseSensitivity: Number(e.target.value) })}
            className="w-full accent-[#5ab841] cursor-pointer"
          />
        </div>

        {/* Sound Effects Volume (0 - 100%) */}
        <div className="mc-options-item bg-black/35 border border-white/10 p-3">
          <div className="flex justify-between text-xs font-bold text-stone-200 mb-1">
            <span>Sound Volume</span>
            <span className="tabular-nums text-[#ffff88]">
              {settings.muted ? 'Muted' : `${Math.round(settings.volume * 100)}%`}
            </span>
          </div>
          <input
            type="range"
            data-testid="opt-sound"
            min={0}
            max={1}
            step={0.05}
            value={settings.muted ? 0 : settings.volume}
            onChange={(e) => {
              const v = Number(e.target.value);
              onUpdateSettings({ volume: v, muted: v <= 0 });
            }}
            className="w-full accent-[#5ab841] cursor-pointer"
          />
        </div>

        {/* Ambient Music Volume (0 - 100%) */}
        <div className="mc-options-item bg-black/35 border border-white/10 p-3">
          <div className="flex justify-between text-xs font-bold text-stone-200 mb-1">
            <span>Music Volume</span>
            <span className="tabular-nums text-[#ffff88]">
              {settings.muted ? 'Muted' : `${Math.round(settings.musicVolume * 100)}%`}
            </span>
          </div>
          <input
            type="range"
            data-testid="opt-music"
            min={0}
            max={1}
            step={0.05}
            value={settings.muted ? 0 : settings.musicVolume}
            onChange={(e) => {
              const v = Number(e.target.value);
              onUpdateSettings({ musicVolume: v, muted: settings.muted && v <= 0 });
            }}
            className="w-full accent-[#5ab841] cursor-pointer"
          />
        </div>
      </div>

      {/* Toggle Buttons Grid */}
      <div className="mc-options-grid grid grid-cols-1 sm:grid-cols-2 gap-2">
        <button
          type="button"
          data-testid="opt-graphics-quality"
          onMouseEnter={onUiHover}
          onClick={() => {
            onUiClick();
            const nextQuality = settings.graphicsQuality === 'fancy' ? 'fast' : 'fancy';
            onUpdateSettings({
              graphicsQuality: nextQuality,
              shadowsEnabled: nextQuality === 'fancy',
            });
          }}
          className="mc-btn mc-modal-btn py-2 text-xs sm:text-sm font-bold cursor-pointer"
        >
          Graphics: {settings.graphicsQuality === 'fancy' ? 'Fancy' : 'Fast'}
        </button>

        <button
          type="button"
          data-testid="opt-shadows"
          onMouseEnter={onUiHover}
          onClick={() => {
            onUiClick();
            onUpdateSettings({ shadowsEnabled: !settings.shadowsEnabled });
          }}
          className="mc-btn mc-modal-btn py-2 text-xs sm:text-sm font-bold cursor-pointer"
        >
          Soft Shadows: {settings.shadowsEnabled ? 'On' : 'Off'}
        </button>

        <button
          type="button"
          data-testid="opt-day-cycle"
          onMouseEnter={onUiHover}
          onClick={cycleDayOption}
          className="mc-btn mc-modal-btn py-2 text-xs sm:text-sm font-bold cursor-pointer"
        >
          Day/Night Cycle: {dayCycleLabel}
        </button>

        {!isMobile && (
          <button
            type="button"
            data-testid="btn-sprint-key"
            onMouseEnter={onUiHover}
            onClick={() => {
              onUiClick();
              onUpdateSettings({ sprintKey: settings.sprintKey === 'ctrl' ? 'r' : 'ctrl' });
            }}
            className="mc-btn mc-modal-btn py-2 text-xs sm:text-sm font-bold cursor-pointer"
          >
            Sprint Key: {settings.sprintKey === 'ctrl' ? 'Ctrl / Double-W' : 'R / Double-W'}
          </button>
        )}

        {!isMobile && (
          <button
            type="button"
            data-testid="opt-auto-jump"
            onMouseEnter={onUiHover}
            onClick={() => {
              onUiClick();
              onUpdateSettings({ autoJump: !settings.autoJump });
            }}
            className="mc-btn mc-modal-btn py-2 text-xs sm:text-sm font-bold cursor-pointer"
          >
            Auto-Jump (PE): {settings.autoJump ? 'On' : 'Off'}
          </button>
        )}

        <button
          type="button"
          data-testid="btn-fullscreen"
          onMouseEnter={onUiHover}
          onClick={() => {
            onUiClick();
            onToggleFullscreen();
          }}
          className="mc-btn mc-modal-btn py-2 text-xs sm:text-sm font-bold cursor-pointer"
        >
          Fullscreen & Key Lock (F11): {isFullscreen ? 'On' : 'Off'}
        </button>
      </div>

      {/* Mobile-Only Section: Touch Controls & HUD Customizer */}
      {isMobile && (
        <div
          data-testid="touch-settings-section"
          className="pt-2 sm:pt-3 border-t border-white/15 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs sm:text-sm font-bold text-[#8ed4ff] tracking-wide">
              Touch Controls &amp; HUD
            </h3>
            <span className="text-[11px] text-stone-400">Mobile PE Layout</span>
          </div>

          <div className="mc-options-grid grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {/* D-Pad / Joystick Size (70% - 150%) */}
            <div className="mc-options-item bg-black/35 border border-white/10 p-3">
              <div className="flex justify-between text-xs font-bold text-stone-200 mb-1">
                <span>D-Pad / Joystick Size</span>
                <span className="tabular-nums text-[#ffff88]">{settings.dpadSize}%</span>
              </div>
              <input
                type="range"
                data-testid="opt-dpad-size"
                min={70}
                max={150}
                step={5}
                value={settings.dpadSize}
                onChange={(e) => onUpdateSettings({ dpadSize: Number(e.target.value) })}
                className="w-full accent-[#5ab841] cursor-pointer"
              />
            </div>

            {/* Action Buttons Size (70% - 150%) */}
            <div className="mc-options-item bg-black/35 border border-white/10 p-3">
              <div className="flex justify-between text-xs font-bold text-stone-200 mb-1">
                <span>Action Buttons Size</span>
                <span className="tabular-nums text-[#ffff88]">{settings.actionButtonSize}%</span>
              </div>
              <input
                type="range"
                data-testid="opt-action-size"
                min={70}
                max={150}
                step={5}
                value={settings.actionButtonSize}
                onChange={(e) => onUpdateSettings({ actionButtonSize: Number(e.target.value) })}
                className="w-full accent-[#5ab841] cursor-pointer"
              />
            </div>

            {/* Touch HUD Opacity (20% - 100%) */}
            <div className="mc-options-item bg-black/35 border border-white/10 p-3 sm:col-span-2">
              <div className="flex justify-between text-xs font-bold text-stone-200 mb-1">
                <span>Touch HUD Opacity</span>
                <span className="tabular-nums text-[#ffff88]">{settings.touchHudOpacity}%</span>
              </div>
              <input
                type="range"
                data-testid="opt-touch-opacity"
                min={20}
                max={100}
                step={5}
                value={settings.touchHudOpacity}
                onChange={(e) => onUpdateSettings({ touchHudOpacity: Number(e.target.value) })}
                className="w-full accent-[#5ab841] cursor-pointer"
              />
            </div>

            {/* Auto-Jump Switch */}
            <SwitchRow
              testId="opt-auto-jump"
              label="Auto-Jump"
              description="Step up 1-block ledges automatically"
              checked={settings.autoJump}
              onToggle={() => {
                onUiClick();
                onUpdateSettings({ autoJump: !settings.autoJump });
              }}
            />

            {/* Haptic Feedback Switch */}
            <SwitchRow
              testId="opt-haptic-feedback"
              label="Haptic Feedback"
              description="Gentle vibration on block break"
              checked={settings.hapticFeedback}
              onToggle={() => {
                onUiClick();
                onUpdateSettings({ hapticFeedback: !settings.hapticFeedback });
              }}
            />
          </div>

          {onOpenHudEditor && (
            <button
              type="button"
              data-testid="btn-customize-touch-layout"
              onMouseEnter={onUiHover}
              onClick={() => {
                onUiClick();
                onOpenHudEditor();
              }}
              className="mc-btn-green mc-modal-btn w-full py-2.5 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              <SlidersHorizontal className="w-4 h-4 shrink-0" />
              <span>Customize Controls Layout</span>
            </button>
          )}
        </div>
      )}

      <p className="text-[11px] text-stone-400 text-center">
        All video, control, and audio settings auto-save to browser storage.
      </p>
    </div>
  );
};
