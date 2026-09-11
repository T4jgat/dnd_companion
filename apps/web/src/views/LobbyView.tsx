import React, { useState, useEffect } from 'react';
import { apiRequest } from '../api/client.js';
import { Users, Shield, ArrowRight, Clock } from 'lucide-react';

interface LobbyViewProps {
  onEnterGame: (sessionId: string) => void;
  onSwitchToGm: () => void;
}

export const LobbyView: React.FC<LobbyViewProps> = ({ onEnterGame, onSwitchToGm }) => {
  const [joinCode, setJoinCode] = useState('');
  const [playerName, setPlayerName] = useState('');
  const [pendingSessionId, setPendingSessionId] = useState<string | null>(null);
  const [approvalStatus, setApprovalStatus] = useState<'PENDING' | 'APPROVED' | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Poll status if pending
  useEffect(() => {
    if (!pendingSessionId || approvalStatus === 'APPROVED') return;

    const interval = setInterval(async () => {
      try {
        const state = await apiRequest<{ approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED' }>('/join/status');
        if (state.approvalStatus === 'APPROVED') {
          setApprovalStatus('APPROVED');
          clearInterval(interval);
        } else if (state.approvalStatus === 'REJECTED') {
          setError('Мастер отклонил запрос на участие');
          setApprovalStatus(null);
          clearInterval(interval);
        }
      } catch {
        // Continue polling
      }
    }, 2000);

    return () => clearInterval(interval);
  }, [pendingSessionId, approvalStatus]);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const res = await apiRequest<{
        session: { id: string };
        participantId: string;
        approvalStatus: 'PENDING' | 'APPROVED';
      }>('/sessions/join', {
        method: 'POST',
        body: JSON.stringify({
          joinCode: joinCode.trim().toUpperCase(),
          playerName: playerName.trim(),
        }),
      });

      localStorage.setItem('dnd_session_id', res.session.id);
      localStorage.setItem('dnd_role', 'PLAYER');

      setPendingSessionId(res.session.id);
      setApprovalStatus(res.approvalStatus);

      if (res.approvalStatus === 'APPROVED') {
        onEnterGame(res.session.id);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Не удалось подключиться к сессии';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fantasy-table-bg" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', padding: '20px' }}>
      <div className="brass-card" style={{ maxWidth: '420px', width: '100%', padding: '30px' }}>
        <div style={{ textAlign: 'center', marginBottom: '24px' }}>
          <div style={{ fontSize: '2.5rem', marginBottom: '8px' }}>⚔️</div>
          <h1 className="font-display" style={{ fontSize: '1.5rem', color: 'var(--color-brass-glow)', marginBottom: '6px' }}>
            Подключение к сессии
          </h1>
          <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>
            Введите 6-значный код комнаты, предоставленный мастером
          </p>
        </div>

        {error && (
          <div style={{
            padding: '10px 14px',
            background: 'rgba(239, 68, 68, 0.15)',
            border: '1px solid var(--color-damage)',
            borderRadius: 'var(--radius-sm)',
            color: '#fca5a5',
            fontSize: '0.85rem',
            marginBottom: '16px',
          }}>
            {error}
          </div>
        )}

        {approvalStatus === 'PENDING' ? (
          <div style={{ textAlign: 'center', padding: '20px 0' }}>
            <div style={{ animation: 'spin 2s linear infinite', display: 'inline-block', marginBottom: '14px' }}>
              <Clock size={40} color="var(--color-brass-glow)" />
            </div>
            <h3 className="font-display" style={{ color: 'var(--color-brass-glow)', marginBottom: '8px' }}>
              Ожидание мастера...
            </h3>
            <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)', lineHeight: 1.4, marginBottom: '20px' }}>
              Мастер должен подтвердить ваше подключение и назначить персонажа на своём экране.
            </p>
            <div style={{ fontSize: '0.75rem', color: 'var(--color-text-dim)' }}>
              Экран обновится автоматически сразу после подтверждения.
            </div>
          </div>
        ) : approvalStatus === 'APPROVED' && pendingSessionId ? (
          <div style={{ textAlign: 'center', padding: '20px 0' }}>
            <div style={{ fontSize: '2rem', marginBottom: '10px' }}>🎉</div>
            <h3 className="font-display" style={{ color: 'var(--color-health)', marginBottom: '8px' }}>
              Допуск получен!
            </h3>
            <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)', marginBottom: '20px' }}>
              Персонаж назначен мастером.
            </p>
            <button
              className="btn btn-brass"
              onClick={() => onEnterGame(pendingSessionId)}
              style={{ width: '100%', padding: '12px' }}
            >
              <span>Войти на игровой стол</span>
              <ArrowRight size={16} />
            </button>
          </div>
        ) : (
          <form onSubmit={handleJoin}>
            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--color-parchment)', marginBottom: '6px' }}>
                Код комнаты (Join Code):
              </label>
              <input
                type="text"
                maxLength={6}
                placeholder="6 знаков (например: A1B2C3)"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                style={{
                  width: '100%',
                  padding: '12px',
                  textAlign: 'center',
                  fontFamily: 'monospace',
                  letterSpacing: '0.2em',
                  fontSize: '1.4rem',
                  textTransform: 'uppercase',
                  background: 'var(--color-surface-raised)',
                  color: 'var(--color-brass-glow)',
                  border: '1px solid var(--color-brass)',
                  borderRadius: 'var(--radius-sm)',
                }}
                required
              />
            </div>

            <div style={{ marginBottom: '24px' }}>
              <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--color-text-muted)', marginBottom: '4px' }}>
                Ваше имя (или никнейм):
              </label>
              <input
                type="text"
                placeholder="Например: Аружан"
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px',
                  background: 'var(--color-surface-raised)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-frame-border)',
                  borderRadius: 'var(--radius-sm)',
                }}
                required
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="btn btn-brass"
              style={{ width: '100%', padding: '12px', fontSize: '1rem', marginBottom: '16px' }}
            >
              <Users size={16} />
              <span>{loading ? 'Подключение...' : 'Подключиться к игре'}</span>
            </button>

            <div style={{ textAlign: 'center', paddingTop: '10px', borderTop: '1px solid var(--color-frame-border)' }}>
              <button
                type="button"
                onClick={onSwitchToGm}
                className="btn btn-secondary"
                style={{ width: '100%', padding: '8px', fontSize: '0.85rem' }}
              >
                <Shield size={14} />
                <span>Я мастер (GM) — активировать код</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
