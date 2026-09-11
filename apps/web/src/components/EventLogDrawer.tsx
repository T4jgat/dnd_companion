import React from 'react';
import { useGame } from '../context/GameContext.js';
import { X, RotateCcw, Clock, ScrollText } from 'lucide-react';

interface EventLogDrawerProps {
  open: boolean;
  onClose: () => void;
}

export const EventLogDrawer: React.FC<EventLogDrawerProps> = ({ open, onClose }) => {
  const { state, undoLatest } = useGame();

  if (!open || !state) return null;
  const isGm = state.currentUser.role === 'GM';

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-content"
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: '560px',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          height: '80vh',
        }}
      >
        {/* Header */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '16px 20px',
          borderBottom: '1px solid var(--color-frame-border)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ScrollText size={20} color="var(--color-brass-glow)" />
            <div className="font-display" style={{ fontSize: '1.2rem', fontWeight: 700, color: 'var(--color-brass-glow)' }}>
              Журнал игровых событий
            </div>
          </div>
          <button
            onClick={onClose}
            style={{ background: 'none', border: 'none', color: 'var(--color-text-muted)', cursor: 'pointer' }}
          >
            <X size={20} />
          </button>
        </div>

        {/* GM Undo action strip */}
        {isGm && (
          <div style={{
            padding: '10px 20px',
            background: 'rgba(201, 156, 96, 0.1)',
            borderBottom: '1px solid var(--color-frame-border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}>
            <span style={{ fontSize: '0.85rem', color: 'var(--color-parchment)' }}>
              Отменить последнее действие в сессии:
            </span>
            <button
              className="btn btn-secondary"
              onClick={undoLatest}
              style={{ padding: '4px 10px', fontSize: '0.8rem' }}
            >
              <RotateCcw size={14} />
              <span>Отменить (Undo)</span>
            </button>
          </div>
        )}

        {/* Event Items List */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '16px 20px' }}>
          {state.events.length === 0 ? (
            <div style={{ textAlign: 'center', color: 'var(--color-text-muted)', padding: '40px 0' }}>
              Журнал пуст.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {state.events.map((event) => {
                const date = new Date(event.createdAt);
                const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
                const isUndo = event.type === 'UNDO';

                return (
                  <div
                    key={event.id}
                    style={{
                      padding: '10px 12px',
                      background: isUndo ? 'rgba(220, 38, 38, 0.15)' : 'var(--color-surface-raised)',
                      borderLeft: isUndo ? '3px solid var(--color-damage)' : '3px solid var(--color-brass)',
                      borderRadius: 'var(--radius-sm)',
                      fontSize: '0.85rem',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--color-text-muted)', fontSize: '0.75rem', marginBottom: '4px' }}>
                      <span style={{ fontWeight: 600, color: 'var(--color-brass-glow)' }}>{event.authorName}</span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <Clock size={11} />
                        {timeStr}
                      </span>
                    </div>
                    <div style={{ color: 'var(--color-text)', lineHeight: 1.4 }}>
                      {event.description}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
