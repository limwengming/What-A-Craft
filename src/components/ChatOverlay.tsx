import React, { useEffect, useRef, useState } from 'react';
import { Send, X } from 'lucide-react';
import { MpChatMessage } from '../game/multiplayerClient';

interface ChatOverlayProps {
  messages: MpChatMessage[];
  open: boolean;
  isAdmin: boolean;
  guiScale?: number;
  onSend: (text: string) => void;
  onClose: () => void;
}

export const ChatOverlay: React.FC<ChatOverlayProps> = ({
  messages,
  open,
  isAdmin,
  guiScale = 1,
  onSend,
  onClose,
}) => {
  const [draft, setDraft] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const inputRef = useRef<HTMLInputElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open && messages.length === 0) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open, messages.length]);

  useEffect(() => {
    if (open) {
      window.setTimeout(() => {
        inputRef.current?.focus();
      }, 20);
    } else {
      setDraft('');
    }
  }, [open]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, open]);

  // Global Escape handler while chat is open
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  const visibleMessages = open
    ? messages.slice(-40)
    : messages.filter((m) => nowMs - m.timestamp < 9000).slice(-6);

  if (!open && visibleMessages.length === 0) {
    return null;
  }

  const submitDraft = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (text) {
      onSend(text);
    }
    setDraft('');
    onClose();
  };

  return (
    <div
      data-testid="chat-overlay"
      className={`fixed left-2.5 bottom-24 sm:left-4 sm:bottom-28 z-30 w-[min(92vw,420px)] ${
        open ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
      style={{
        transform: guiScale !== 1 ? `scale(${guiScale})` : undefined,
        transformOrigin: 'bottom left',
      }}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {visibleMessages.length > 0 && (
        <div
          ref={scrollRef}
          className={`mb-1.5 space-y-1 px-2.5 py-2 text-xs leading-snug ${
            open
              ? 'max-h-52 overflow-y-auto bg-[#0e1116]/85 border border-white/20'
              : 'bg-[#0e1116]/55'
          }`}
        >
          {visibleMessages.map((msg) => (
            <div key={msg.id} className="break-words mc-text-shadow">
              {msg.system ? (
                <span className="text-[#ffe073] italic">{msg.text}</span>
              ) : (
                <>
                  <span className={msg.isAdmin ? 'text-[#ffd94a] font-bold' : 'text-[#9bd3ff] font-bold'}>
                    &lt;{msg.sender}&gt;{' '}
                  </span>
                  <span className="text-white">{msg.text}</span>
                </>
              )}
            </div>
          ))}
        </div>
      )}

      {open && (
        <form onSubmit={submitDraft} className="flex items-center gap-1.5 bg-[#0e1116]/92 border-2 border-white/35 p-1.5">
          <input
            ref={inputRef}
            type="text"
            data-testid="chat-input"
            value={draft}
            maxLength={180}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={
              isAdmin
                ? 'Message or /difficulty, /time, /weather, /give, /tp, /gamemode, /kick, /ban...'
                : 'Type message... (Enter to send, Esc to close)'
            }
            className="flex-1 bg-transparent text-xs sm:text-sm text-white placeholder-stone-400 outline-none px-1.5"
          />
          <button
            type="submit"
            aria-label="Send message"
            className="mc-btn px-2 py-1 text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close chat"
            className="mc-btn px-2 py-1 text-xs font-bold flex items-center cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </form>
      )}
    </div>
  );
};
