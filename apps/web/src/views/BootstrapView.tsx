import React, { useState } from 'react';
import { apiRequest } from '../api/client.js';
import { Shield, User } from 'lucide-react';

interface BootstrapViewProps {
  onSuccess: (sessionId: string, role: 'GM' | 'PLAYER') => void;
  onSwitchToPlayer: () => void;
}

export const BootstrapView: React.FC<BootstrapViewProps> = ({ onSuccess, onSwitchToPlayer }) => {
  const [bootstrapCode, setBootstrapCode] = useState('');
  const [gmName, setGmName] = useState('Мастер Подземелий');
  const [campaignName, setCampaignName] = useState('Подземелья Вестфолла');
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const res = await apiRequest<{
        session: { id: string };
        role: 'GM';
      }>(recoveryMode ? '/gm/recover' : '/bootstrap/claim', {
        method: 'POST',
        body: JSON.stringify(recoveryMode
          ? { recoveryCode: bootstrapCode.trim().toUpperCase() }
          : { bootstrapCode: bootstrapCode.trim().toUpperCase(), gmName: gmName.trim(), campaignName: campaignName.trim() }),
      });

      localStorage.setItem('dnd_session_id', res.session.id);
      localStorage.setItem('dnd_role', res.role);

      onSuccess(res.session.id, res.role);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Ошибка клейма мастера';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fantasy-table-bg" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', padding: '20px' }}>
      <div className="brass-card" style={{ maxWidth: '440px', width: '100%', padding: '30px' }}>
        <div style={{ textAlign: 'center', marginBottom: '24px' }}>
          <div style={{ fontSize: '2.5rem', marginBottom: '8px' }}>🛡️</div>
          <h1 className="font-display" style={{ fontSize: '1.5rem', color: 'var(--color-brass-glow)', marginBottom: '6px' }}>
            D&D Companion
          </h1>
          <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>
            {recoveryMode ? 'Восстановление доступа мастера' : 'Инициализация роли мастера (Game Master)'}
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

        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: '16px' }}>
            <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--color-parchment)', marginBottom: '6px' }}>
              {recoveryMode ? 'Одноразовый код восстановления:' : 'Одноразовый код мастера (Bootstrap Code):'}
            </label>
            <input
              type="text"
              placeholder={recoveryMode ? 'Выведен командой gm:recover (12 символов)' : 'Выведен в терминал сервера (например: 8A4E727A)'}
              value={bootstrapCode}
              onChange={(e) => setBootstrapCode(e.target.value)}
              style={{
                width: '100%',
                padding: '10px',
                textAlign: 'center',
                fontFamily: 'monospace',
                letterSpacing: '0.15em',
                fontSize: '1.1rem',
                textTransform: 'uppercase',
                background: 'var(--color-surface-raised)',
                color: 'var(--color-brass-glow)',
                border: '1px solid var(--color-brass)',
                borderRadius: 'var(--radius-sm)',
              }}
              required
            />
            <div style={{ fontSize: '0.75rem', color: 'var(--color-text-dim)', marginTop: '4px' }}>
              {recoveryMode
                ? <>Код выдаёт только владелец хоста: <code>docker compose exec app node apps/server/dist/scripts/recover-gm.js</code>.</>
                : <>Смотрите вывод <code>docker compose logs app</code> или консоли запуска.</>}
            </div>
          </div>

          {!recoveryMode && <div style={{ marginBottom: '16px' }}>
            <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--color-text-muted)', marginBottom: '4px' }}>
              Имя мастера:
            </label>
            <input
              type="text"
              value={gmName}
              onChange={(e) => setGmName(e.target.value)}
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
          </div>}

          {!recoveryMode && <div style={{ marginBottom: '24px' }}>
            <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--color-text-muted)', marginBottom: '4px' }}>
              Название кампании:
            </label>
            <input
              type="text"
              value={campaignName}
              onChange={(e) => setCampaignName(e.target.value)}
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
          </div>}

          <button
            type="submit"
            disabled={loading}
            className="btn btn-brass"
            style={{ width: '100%', padding: '12px', fontSize: '1rem', marginBottom: '16px' }}
          >
            <Shield size={16} />
            <span>{loading ? 'Активация...' : recoveryMode ? 'Восстановить доступ' : 'Активировать мастера'}</span>
          </button>

          <button
            type="button"
            onClick={() => { setRecoveryMode((value) => !value); setError(null); setBootstrapCode(''); }}
            className="btn btn-secondary"
            style={{ width: '100%', padding: '8px', fontSize: '0.85rem', marginBottom: '16px' }}
          >
            <Shield size={14} />
            <span>{recoveryMode ? 'У меня есть Bootstrap Code' : 'Восстановить доступ мастера'}</span>
          </button>

          <div style={{ textAlign: 'center', paddingTop: '10px', borderTop: '1px solid var(--color-frame-border)' }}>
            <button
              type="button"
              onClick={onSwitchToPlayer}
              className="btn btn-secondary"
              style={{ width: '100%', padding: '8px', fontSize: '0.85rem' }}
            >
              <User size={14} />
              <span>Я игрок — войти по коду комнаты</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
