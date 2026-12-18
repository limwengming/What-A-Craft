import React from 'react';
import { Award, Bug, Maximize2, MessageSquare, Minimize2, Package, Pause, Sun, Users, Volume2, VolumeX } from 'lucide-react';
import {
  ADVANCEMENT_TIER_META,
  AdvancementTier,
  BlockId,
  getBlockDef,
  InventorySlot,
} from '../game/blocks';
import { HudSnapshot } from '../game/VoxelEngine';

interface GameHudProps {
  hud: HudSnapshot;
  inventory: Array<InventorySlot | null>;
  activeSlot: number;
  blockIcons: Record<BlockId, string>;
  debugOpen: boolean;
  modalOpen: boolean;
  renderDistance: number;
  muted: boolean;
  toast: string | null;
  advancement: { title: string; description: string; tier: AdvancementTier } | null;
  onSelectSlot: (index: number) => void;
  onOpenInventory: () => void;
  onOpenAdvancements: () => void;
  onOpenChat?: () => void;
  onToggleDebug: () => void;
  onAdvanceTime: () => void;
  onToggleMute: () => void;
  onToggleFullscreen: () => void;
  onPause: () => void;
  onRequestLock: () => void;
  isTouchDevice?: boolean;
  guiScale?: number;
  isMultiplayer?: boolean;
  pingMs?: number | null;
  remotePlayerCount?: number;
}

const HeartIcon: React.FC<{ state: 'full' | 'half' | 'empty' }> = ({ state }) => (
  <svg viewBox="0 0 9 9" className="w-3.5 h-3.5 sm:w-4 sm:h-4 pixelated shrink-0" aria-hidden="true">
    {/* Black outline */}
    <path
      d="M1 2h1V1h2v1h1V1h2v1h1v3H7v1H6v1H5v1H4V7H3V6H2V5H1V2z"
      fill="#181214"
    />
    {/* Empty dark fill */}
    <path
      d="M2 2h2v1h1V2h2v3H6v1H5v1H4V6H3V5H2V2z"
      fill="#382529"
    />
    {state === 'full' && (
      <>
        <path d="M2 2h2v1h1V2h2v3H6v1H5v1H4V6H3V5H2V2z" fill="#e02424" />
        <rect x="2" y="2" width="1" height="1" fill="#ff9e9e" />
      </>
    )}
    {state === 'half' && (
      <>
        <path d="M2 2h2v5H3V6H2V2z" fill="#e02424" />
        <rect x="2" y="2" width="1" height="1" fill="#ff9e9e" />
      </>
    )}
  </svg>
);

const DrumstickIcon: React.FC<{ state: 'full' | 'half' | 'empty' }> = ({ state }) => (
  <svg viewBox="0 0 9 9" className="w-3.5 h-3.5 sm:w-4 sm:h-4 pixelated shrink-0" aria-hidden="true">
    {/* Dark outline */}
    <path
      d="M4 1h3v1h1v3H7v1H5v1H4v1H1V6h1V5h1V4h1V1z"
      fill="#1b140d"
    />
    {/* Empty core */}
    <path d="M4 2h3v3H5v1H4V2z" fill="#3a2f26" />
    <rect x="2" y="6" width="2" height="1" fill="#5c5146" />
    {state === 'full' && (
      <>
        <path d="M4 2h3v3H5v1H4V2z" fill="#c97a36" />
        <rect x="5" y="2" width="2" height="2" fill="#e69d55" />
        <rect x="2" y="6" width="2" height="1" fill="#e6dfd3" />
      </>
    )}
    {state === 'half' && (
      <>
        <path d="M4 2h1v4H4V2z" fill="#c97a36" />
        <rect x="2" y="6" width="2" height="1" fill="#e6dfd3" />
      </>
    )}
  </svg>
);

export const GameHud: React.FC<GameHudProps> = ({
  hud,
  inventory,
  activeSlot,
  blockIcons,
  debugOpen,
  modalOpen,
  renderDistance,
  muted,
  toast,
  advancement,
  onSelectSlot,
  onOpenInventory,
  onOpenAdvancements,
  onOpenChat,
  onToggleDebug,
  onAdvanceTime,
  onToggleMute,
  onToggleFullscreen,
  onPause,
  onRequestLock,
  isTouchDevice = false,
  guiScale = 1,
  isMultiplayer = false,
  pingMs = null,
  remotePlayerCount = 0,
}) => {
  const activeItem = inventory[activeSlot];
  const activeBlockDef = activeItem ? getBlockDef(activeItem.id) : null;

  const hearts = Array.from({ length: 10 }, (_, i) => {
    const val = hud.health - i * 2;
    return val >= 2 ? 'full' : val === 1 ? 'half' : 'empty';
  });

  const drumsticks = Array.from({ length: 10 }, (_, i) => {
    const val = hud.hunger - (9 - i) * 2;
    return val >= 2 ? 'full' : val === 1 ? 'half' : 'empty';
  });

  return (
    <div className="fixed inset-0 z-10 pointer-events-none select-none">
      {/* Underwater tint */}
      {hud.underwater && <div className="fixed inset-0 bg-[#1a528a]/35 pointer-events-none" />}

      {/* Red damage flash vignette */}
      {hud.hurtFlash > 0.01 && (
        <div
          className="fixed inset-0 bg-[#c41414] pointer-events-none"
          style={{ opacity: Math.min(0.45, hud.hurtFlash * 0.45) }}
        />
      )}

      {/* Center crosshair + Targeted Mob Health Indicator */}
      <div className="fixed inset-0 flex items-center justify-center pointer-events-none">
        <div className="relative w-5 h-5">
          <div className="absolute left-1/2 top-0.5 bottom-0.5 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_2px_rgba(0,0,0,0.95)]" />
          <div className="absolute top-1/2 left-0.5 right-0.5 h-0.5 -translate-y-1/2 bg-white shadow-[0_0_2px_rgba(0,0,0,0.95)]" />
        </div>
      </div>

      {hud.targetMobName && !modalOpen && (
        <div
          data-testid="target-mob-bar"
          className="fixed left-1/2 top-[56%] -translate-x-1/2 bg-[#14171d]/88 border border-white/20 px-2.5 py-1 flex flex-col items-center gap-1 min-w-[110px]"
        >
          <div className="text-[11px] font-bold text-white mc-text-shadow leading-none">
            {hud.targetMobName}{' '}
            <span className="text-stone-300 tabular-nums">
              {hud.targetMobHp}/{hud.targetMobMaxHp}
            </span>
          </div>
          <div className="w-24 h-1.5 bg-[#2a1717] border border-black/70 overflow-hidden">
            <div
              className="h-full bg-[#e03232]"
              style={{
                width: `${Math.max(0, Math.min(100, Math.round((hud.targetMobHp / Math.max(1, hud.targetMobMaxHp)) * 100)))}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Top Bar: unified responsive row with edge-anchored guiScale so compact viewports stay spacious */}
      <div
        className="fixed flex items-start justify-between gap-2"
        style={{
          top: 'max(8px, env(safe-area-inset-top))',
          left: 'max(10px, env(safe-area-inset-left))',
          right: 'max(10px, env(safe-area-inset-right))',
        }}
      >
        {/* Left: compact world/state badge (hidden when F3 debug screen is open so F3 takes top-left cleanly) */}
        <div
          className="min-w-0"
          style={{
            transform: guiScale !== 1 ? `scale(${guiScale})` : undefined,
            transformOrigin: 'top left',
          }}
        >
          {!debugOpen ? (
            <div className="inline-flex flex-wrap items-center gap-2 bg-[#14171d]/82 border border-white/15 px-2.5 py-1 text-[11px] sm:text-xs text-stone-100">
              <span className="font-bold text-white truncate max-w-[120px] sm:max-w-[180px]">
                {hud.worldName}
              </span>
              {isMultiplayer && (
                <>
                  <span className="text-stone-400">|</span>
                  <span className="inline-flex items-center gap-1 text-[#8ef29e] font-bold">
                    <Users className="w-3 h-3" />
                    <span>{remotePlayerCount + 1}/8</span>
                    {pingMs !== null && (
                      <span className="text-[10px] text-stone-300 tabular-nums">{pingMs}ms</span>
                    )}
                  </span>
                </>
              )}
              <span className="text-stone-400">|</span>
              <span className="tabular-nums text-stone-200">
                {hud.x}, {hud.y}, {hud.z}
              </span>
              {hud.sneaking && (
                <span className="text-[#ffe28a] font-bold uppercase text-[10px]">Sneak</span>
              )}
              {hud.sprinting && (
                <span className="text-[#8ef29e] font-bold uppercase text-[10px]">Sprint</span>
              )}
              {hud.flying && (
                <span className="text-[#8ed4ff] font-bold uppercase text-[10px]">Fly</span>
              )}
            </div>
          ) : (
            <div
              data-testid="f3-debug"
              className="flex flex-col items-start gap-0.5 text-[11px] sm:text-xs text-white font-mono leading-tight"
            >
              <span className="bg-black/62 px-1.5 py-0.5 font-bold">
                What a Craft 1.0 (Greedy Meshed)
              </span>
              <span className="bg-black/62 px-1.5 py-0.5 tabular-nums">
                {hud.fps} fps ({hud.frameTimeMs.toFixed(1)} ms) • Render: {renderDistance} chunks
              </span>
              <span className="bg-black/62 px-1.5 py-0.5 tabular-nums">
                XYZ: {hud.x} / {hud.y} / {hud.z}
              </span>
              <span className="bg-black/62 px-1.5 py-0.5 tabular-nums">
                Chunk: {hud.chunkX} {hud.chunkZ} • Queue: {hud.chunkQueueSize} • Drops: {hud.entityCount} • Mobs: {hud.mobCount}
              </span>
              <span className="bg-black/62 px-1.5 py-0.5">
                Facing: {hud.facing}
              </span>
              <span className="bg-black/62 px-1.5 py-0.5">
                Biome: {hud.biome} • Mode: {hud.gameMode === 'creative' ? 'Creative' : 'Survival'}
              </span>
              <span className="bg-black/62 px-1.5 py-0.5">
                State:{' '}
                {hud.flying
                  ? 'Flying'
                  : hud.sprinting
                    ? 'Sprinting'
                    : hud.sneaking
                      ? 'Sneaking'
                      : hud.inWater
                        ? 'Swimming'
                        : 'Walking'}
              </span>
            </div>
          )}
        </div>

        {/* Right: compact icon controls + F3 Right Column directly underneath when debugOpen */}
        <div
          className="flex flex-col items-end gap-1.5 shrink-0"
          style={{
            transform: guiScale !== 1 ? `scale(${guiScale})` : undefined,
            transformOrigin: 'top right',
          }}
        >
          <div
            className="pointer-events-auto flex items-center gap-1 sm:gap-1.5"
            onMouseDown={(e) => e.stopPropagation()}
            onMouseUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
          >
            {!isTouchDevice && onOpenChat && (
              <button
                type="button"
                onClick={onOpenChat}
                title="Open Chat / Commands (T)"
                data-testid="hud-btn-chat"
                className="mc-btn px-2 py-1.5 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span className="hidden md:inline">T</span>
              </button>
            )}
            {!isTouchDevice && (
              <button
                type="button"
                onClick={onOpenInventory}
                title="Inventory & Crafting (E)"
                data-testid="hud-btn-inventory"
                className="mc-btn px-2 py-1.5 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <Package className="w-3.5 h-3.5" />
                <span className="hidden md:inline">E</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenAdvancements}
              title="Advancements (L)"
              data-testid="hud-btn-advancements"
              className="mc-btn px-2 py-1.5 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
            >
              <Award className="w-3.5 h-3.5 text-[#ffd94a]" />
              <span className="hidden md:inline">L</span>
            </button>
            <button
              type="button"
              onClick={onToggleDebug}
              title="Debug Screen (F3)"
              data-testid="hud-btn-f3"
              className={`mc-btn px-2 py-1.5 text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                debugOpen ? 'border-[#ffff80]' : ''
              }`}
            >
              <Bug className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">F3</span>
            </button>
            <button
              type="button"
              onClick={onAdvanceTime}
              title="Cycle Time of Day"
              className="mc-btn px-2 py-1.5 text-[11px] font-bold flex items-center cursor-pointer"
            >
              <Sun className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              title="Toggle Mute (M)"
              className="mc-btn px-2 py-1.5 text-[11px] font-bold flex items-center cursor-pointer"
            >
              {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={onToggleFullscreen}
              title="Fullscreen & Key Lock (F11)"
              data-testid="hud-btn-fullscreen"
              className={`mc-btn px-2 py-1.5 text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                hud.isFullscreen ? 'border-[#ffff80]' : ''
              }`}
            >
              {hud.isFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
              <span className="hidden lg:inline">F11</span>
            </button>
            {!isTouchDevice && (
              <button
                type="button"
                onClick={onPause}
                title="Game Menu (Esc)"
                data-testid="hud-btn-pause"
                className="mc-btn px-2 py-1.5 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <Pause className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Esc</span>
              </button>
            )}
          </div>

          {debugOpen && (
            <div className="flex flex-col items-end gap-0.5 text-[11px] sm:text-xs text-white font-mono leading-tight">
              <span className="bg-black/62 px-1.5 py-0.5 tabular-nums">
                Targeted Block:{' '}
                {hud.targetBlockPos
                  ? `${hud.targetBlockPos[0]}, ${hud.targetBlockPos[1]}, ${hud.targetBlockPos[2]}`
                  : 'None'}
              </span>
              <span className="bg-black/62 px-1.5 py-0.5">
                Looking At: {hud.targetBlockName ?? 'Air'}
                {hud.redstonePower > 0 ? ` (Power: ${hud.redstonePower})` : ''}
              </span>
              {hud.miningStage >= 0 && (
                <span className="bg-black/62 px-1.5 py-0.5 text-[#ffd966] tabular-nums">
                  Breaking Stage: {hud.miningStage + 1}/10
                </span>
              )}
              <span className="bg-black/62 px-1.5 py-0.5 tabular-nums">
                Modified Blocks: {hud.modifiedCount}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Advancement Made Toast */}
      {advancement && (() => {
        const meta = ADVANCEMENT_TIER_META[advancement.tier];
        return (
          <div
            data-testid="advancement-toast"
            style={{
              borderColor: meta.borderHex,
              backgroundColor: meta.bgHex,
            }}
            className="fixed top-14 right-3 z-20 flex items-center gap-3 border-2 px-3.5 py-2.5 shadow-[0_8px_24px_rgba(0,0,0,0.8)] max-w-xs"
          >
            <Award className="w-6 h-6 shrink-0" style={{ color: meta.accentHex }} />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span
                  className="text-[11px] font-bold uppercase tracking-wider"
                  style={{ color: meta.accentHex }}
                >
                  Advancement Made!
                </span>
                <span
                  className="text-[9px] font-bold uppercase px-1 py-0.5 border"
                  style={{ borderColor: meta.borderHex, color: meta.accentHex }}
                >
                  {meta.label}
                </span>
              </div>
              <div className="text-xs font-bold text-white truncate">{advancement.title}</div>
              <div className="text-[11px] text-stone-200 truncate">{advancement.description}</div>
            </div>
          </div>
        );
      })()}

      {/* Transient Toast */}
      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 bg-[#14171d]/90 border border-white/20 px-3.5 py-1.5 text-xs font-bold text-stone-100 mc-text-shadow">
          {toast}
        </div>
      )}

      {/* Bottom HUD Cluster: Item label, Survival Hearts & Hunger, 9-slot Hotbar */}
      <div
        className="fixed left-1/2 flex flex-col items-center gap-1.5 max-w-[98vw]"
        style={{
          bottom: 'max(8px, env(safe-area-inset-bottom))',
          transform: guiScale !== 1 ? `translateX(-50%) scale(${guiScale})` : 'translateX(-50%)',
          transformOrigin: 'bottom center',
        }}
      >
        {!isTouchDevice && !hud.pointerLocked && !modalOpen && (
          <button
            type="button"
            onMouseDown={(e) => e.stopPropagation()}
            onMouseUp={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onRequestLock();
            }}
            className="pointer-events-auto bg-[#14171d]/85 hover:bg-[#232833] border border-white/20 px-3 py-1 text-[11px] text-stone-200 cursor-pointer"
          >
            Click canvas for mouse look
          </button>
        )}

        {/* Selected block/item name strip */}
        <div className="min-h-[22px] flex items-center justify-center">
          {activeBlockDef && (
            <span className="bg-[#14181f]/88 border border-white/15 px-2.5 py-0.5 text-xs font-bold text-stone-100 mc-text-shadow">
              {activeBlockDef.name}
            </span>
          )}
        </div>

        {/* Survival Mode: 10 Hearts (left) & 10 Drumsticks (right) above hotbar */}
        {hud.gameMode === 'survival' && (
          <div
            data-testid="survival-bars"
            className="w-full flex items-center justify-between gap-2 px-0.5"
          >
            <div className="flex items-center gap-0.5" aria-label={`Health ${hud.health} of 20`}>
              {hearts.map((state, idx) => (
                <HeartIcon key={idx} state={state} />
              ))}
            </div>
            <div className="flex items-center gap-0.5" aria-label={`Hunger ${hud.hunger} of 20`}>
              {drumsticks.map((state, idx) => (
                <DrumstickIcon key={idx} state={state} />
              ))}
            </div>
          </div>
        )}

        {/* 9-Slot Hotbar */}
        <div
          data-testid="hotbar"
          onMouseDown={(e) => e.stopPropagation()}
          onMouseUp={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          className="pointer-events-auto flex items-center gap-0.5 sm:gap-1 bg-[#14171d]/92 border-2 border-[#393d45] p-1 shadow-[0_8px_24px_rgba(0,0,0,0.65)]"
        >
          {Array.from({ length: 9 }, (_, i) => {
            const slot = inventory[i];
            const isSelected = i === activeSlot;
            const icon = slot ? blockIcons[slot.id] : undefined;
            const def = slot ? getBlockDef(slot.id) : null;
            const maxDur = def?.maxDurability ?? 0;
            const durRatio =
              slot && maxDur > 0 && slot.durability !== undefined
                ? Math.max(0, Math.min(1, slot.durability / maxDur))
                : null;

            return (
              <button
                key={i}
                type="button"
                data-testid={`hotbar-slot-${i}`}
                onClick={() => onSelectSlot(i)}
                title={
                  def
                    ? durRatio !== null && slot?.durability !== undefined
                      ? `${def.name} (${slot.durability}/${maxDur})`
                      : `${def.name} (${i + 1})`
                    : `Empty Slot ${i + 1}`
                }
                className={`relative flex items-center justify-center cursor-pointer ${
                  isTouchDevice ? 'w-9 h-9' : 'w-9 h-9 sm:w-12 sm:h-12'
                } ${isSelected ? 'voxel-slot-active z-10' : 'voxel-slot hover:bg-[#2a2f38]'}`}
              >
                <span className="absolute top-0.5 left-1 text-[9px] text-stone-400 leading-none">
                  {i + 1}
                </span>
                {slot && icon && (
                  <img
                    src={icon}
                    alt={def?.name ?? 'Item'}
                    className={`${
                      isTouchDevice ? 'w-7 h-7' : 'w-7 h-7 sm:w-9 sm:h-9'
                    } pixelated pointer-events-none`}
                    draggable={false}
                  />
                )}
                {slot && hud.gameMode === 'survival' && slot.count > 1 && (
                  <span className="absolute bottom-0.5 right-1 text-[10px] sm:text-xs font-bold text-white mc-text-shadow tabular-nums leading-none">
                    {slot.count}
                  </span>
                )}
                {durRatio !== null && (
                  <div className="absolute bottom-1 left-1 right-1 h-1 bg-[#141414]">
                    <div
                      className="h-full"
                      style={{
                        width: `${Math.max(5, Math.round(durRatio * 100))}%`,
                        backgroundColor:
                          durRatio > 0.55 ? '#52d43b' : durRatio > 0.25 ? '#e8c431' : '#e03636',
                      }}
                    />
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
