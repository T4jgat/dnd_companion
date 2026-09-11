import React from 'react';
import { useGame } from '../context/GameContext.js';
import { RotateCcw, BookOpen, Settings, LogOut, Shield, Wifi, WifiOff } from 'lucide-react';

interface HeaderProps {
  onOpenLog: () => void;
  onOpenGmLibrary: () => void;
  onLogout: () => void;
}

export const Header: React.FC<HeaderProps> = ({ onOpenLog, onOpenGmLibrary, onLogout }) => {
  const { state, connected, undoLatest } = useGame();

  if (!state) return null;
  const isGm = state.currentUser.role === 'GM';

  return (
    <header className="header-bar" style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: '10px 20px',
      background: 'rgba(15, 8, 5, 0.92)',
      borderBottom: '1px solid var(--color-frame-border)',
      backdropFilter: 'blur(8px)',
      position: 'sticky',
      top: 0,
      zIndex: 100,
    }}>
      {/* Left: Branding and Room info */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '1.4rem' }}>🎲</span>
          <div>
            <div className="font-display" style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--color-brass-glow)' }}>
              {state.session.name}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
              {state.session.currentScene || 'Игровая сессия'}
            </div>
          </div>
        </div>

        {/* Room Code Badge */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          background: 'rgba(201, 156, 96, 0.12)',
          border: '1px solid var(--color-brass)',
          padding: '3px 10px',
          borderRadius: 'var(--radius-pill)',
          fontSize: '0.8rem',
        }}>
          <span style={{ color: 'var(--color-text-muted)' }}>Код:</span>
          <span style={{ fontFamily: 'monospace', fontWeight: 700, letterSpacing: '0.1em', color: 'var(--color-brass-glow)' }}>
            {state.session.joinCode}
          </span>
        </div>

        {/* Connection status */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '4px',
          fontSize: '0.75rem',
          color: connected ? 'var(--color-health)' : 'var(--color-damage)',
        }}>
          {connected ? <Wifi size={14} /> : <WifiOff size={14} />}
          <span>{connected ? 'Онлайн' : 'Подключение...'}</span>
        </div>
      </div>

      {/* Right: Actions and User role */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        {/* User Role Badge */}
        <div className={`badge ${isGm ? 'badge-gm' : 'badge-player'}`}>
          <Shield size={12} />
          <span>{isGm ? 'Мастер (GM)' : `Игрок: ${state.currentUser.playerName}`}</span>
        </div>

        {/* GM Undo Button (AC-08) */}
        {isGm && (
          <button
            className="btn btn-secondary"
            onClick={undoLatest}
            title="Отменить последнее действие"
            style={{ padding: '6px 12px', fontSize: '0.85rem' }}
          >
            <RotateCcw size={14} />
            <span className="desktop-only">Undo</span>
          </button>
        )}

        {/* GM Library Drawer */}
        {isGm && (
          <button
            className="btn btn-secondary"
            onClick={onOpenGmLibrary}
            title="Библиотека мастера"
            style={{ padding: '6px 12px', fontSize: '0.85rem' }}
          >
            <Settings size={14} />
            <span className="desktop-only">Мастерская</span>
          </button>
        )}

        {/* Event Log */}
        <button
          className="btn btn-secondary"
          onClick={onOpenLog}
          title="Журнал событий"
          style={{ padding: '6px 12px', fontSize: '0.85rem' }}
        >
          <BookOpen size={14} />
          <span className="desktop-only">Журнал ({state.events.length})</span>
        </button>

        {/* Logout */}
        <button
          className="btn btn-secondary"
          onClick={onLogout}
          title="Выйти"
          style={{ padding: '6px 10px' }}
        >
          <LogOut size={14} />
        </button>
      </div>
    </header>
  );
};
