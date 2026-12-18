import React from 'react';
import { detectMobileTouchDevice } from '../game/mobile';
import { EngineSettings } from '../game/VoxelEngine';

interface OptionsPanelProps {
  settings: EngineSettings;
  isFullscreen: boolean;
  onUpdateSettings: (partial: Partial<EngineSettings>) => void;
  onToggleFullscreen: () => void;
  onUiHover: () => void;
  onUiClick: () => void;
}

export const OptionsPanel: React.FC<OptionsPanelProps> = ({
  settings,
  isFullscreen,
  onUpdateSettings,
  onToggleFullscreen,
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

  return (
    <div className="space-y-2.5 sm:space-y-4">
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

        {/* Mouse Sensitivity (0.1x - 3.0x) */}
        <div className="mc-options-item bg-black/35 border border-white/10 p-3">
          <div className="flex justify-between text-xs font-bold text-stone-200 mb-1">
            <span>Mouse Sensitivity</span>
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
        <div className="mc-options-item bg-black/35 border border-white/10 p-3 sm:col-span-2">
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

      <p className="text-[11px] text-stone-400 text-center">
        All video, control, and audio settings auto-save to browser storage.
      </p>
    </div>
  );
};
