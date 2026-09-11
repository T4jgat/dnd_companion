import React, { useState } from 'react';
import { useGame } from '../context/GameContext.js';
import { apiRequest } from '../api/client.js';
import { X, Skull, Package, Play, Pause, Power, Plus } from 'lucide-react';
import { HpVisibilityMode } from '@dnd/contracts';
import { GmCharacterManager } from './GmCharacterManager.js';
import { GmItemCatalogManager } from './GmItemCatalogManager.js';

interface GmLibraryModalProps {
  open: boolean;
  onClose: () => void;
}

export const GmLibraryModal: React.FC<GmLibraryModalProps> = ({ open, onClose }) => {
  const { state, addToast, grantItem, refreshState } = useGame();
  const [activeTab, setActiveTab] = useState<'ENEMIES' | 'ITEMS' | 'CHARACTERS' | 'CATALOG' | 'SESSION'>('ENEMIES');

  // Spawn enemy form state
  const [selectedEnemyTemplate, setSelectedEnemyTemplate] = useState<string>('');
  const [customEnemyName, setCustomEnemyName] = useState<string>('');
  const [hpVisibility, setHpVisibility] = useState<HpVisibilityMode>('BAR_ONLY');

  // Grant item form state
  const [selectedCharacterId, setSelectedCharacterId] = useState<string>('');
  const [selectedItemTemplate, setSelectedItemTemplate] = useState<string>('');
  const [grantQuantity, setGrantQuantity] = useState<number>(1);

  if (!open || !state || state.currentUser.role !== 'GM') return null;

  const catalog = state.catalog;
  const itemTemplates = catalog?.itemTemplates || [];
  const enemyTemplates = catalog?.enemyTemplates || [];

  const handleSpawnEnemy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEnemyTemplate) return;

    try {
      await apiRequest('/encounter/spawn', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: state.session.id,
          templateId: selectedEnemyTemplate,
          displayName: customEnemyName.trim() || undefined,
          hpVisibilityMode: hpVisibility,
        }),
      });
      addToast('Противник добавлен в сцену', 'success');
      setCustomEnemyName('');
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Ошибка спавна';
      addToast(msg, 'error');
    }
  };

  const handleGrantItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCharacterId || !selectedItemTemplate) return;

    try {
      await grantItem(selectedCharacterId, selectedItemTemplate, grantQuantity);
      onClose();
    } catch {
      // Toast handled by context
    }
  };

  const handleSetSessionStatus = async (status: 'ACTIVE' | 'PAUSED' | 'ENDED') => {
    try {
      await apiRequest(`/sessions/${state.session.id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      addToast(`Статус сессии изменен: ${status}`, 'info');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Ошибка изменения статуса';
      addToast(msg, 'error');
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '600px' }}>
        {/* Header */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '16px 20px',
          borderBottom: '1px solid var(--color-frame-border)',
        }}>
          <div className="font-display" style={{ fontSize: '1.2rem', fontWeight: 700, color: 'var(--color-brass-glow)' }}>
            Мастерская GM
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--color-text-muted)', cursor: 'pointer' }}>
            <X size={20} />
          </button>
        </div>

        {/* Tabs */}
        <div style={{ display: 'flex', borderBottom: '1px solid var(--color-frame-border)' }}>
          <button
            className="btn"
            onClick={() => setActiveTab('ENEMIES')}
            style={{
              flex: 1,
              borderRadius: 0,
              background: activeTab === 'ENEMIES' ? 'var(--color-surface-raised)' : 'transparent',
              color: activeTab === 'ENEMIES' ? 'var(--color-brass-glow)' : 'var(--color-text-muted)',
              borderBottom: activeTab === 'ENEMIES' ? '2px solid var(--color-brass)' : 'none',
              padding: '12px',
            }}
          >
            <Skull size={16} />
            <span>Добавить врага</span>
          </button>
          <button
            className="btn"
            onClick={() => setActiveTab('ITEMS')}
            style={{
              flex: 1,
              borderRadius: 0,
              background: activeTab === 'ITEMS' ? 'var(--color-surface-raised)' : 'transparent',
              color: activeTab === 'ITEMS' ? 'var(--color-brass-glow)' : 'var(--color-text-muted)',
              borderBottom: activeTab === 'ITEMS' ? '2px solid var(--color-brass)' : 'none',
              padding: '12px',
            }}
          >
            <Package size={16} />
            <span>Выдать предмет</span>
          </button>
          <button className="btn" onClick={() => setActiveTab('CHARACTERS')} style={{ flex: 1, borderRadius: 0, background: activeTab === 'CHARACTERS' ? 'var(--color-surface-raised)' : 'transparent', color: activeTab === 'CHARACTERS' ? 'var(--color-brass-glow)' : 'var(--color-text-muted)', borderBottom: activeTab === 'CHARACTERS' ? '2px solid var(--color-brass)' : 'none', padding: '12px' }}>
            <span>Персонажи</span>
          </button>
          <button className="btn" onClick={() => setActiveTab('CATALOG')} style={{ flex: 1, borderRadius: 0, background: activeTab === 'CATALOG' ? 'var(--color-surface-raised)' : 'transparent', color: activeTab === 'CATALOG' ? 'var(--color-brass-glow)' : 'var(--color-text-muted)', borderBottom: activeTab === 'CATALOG' ? '2px solid var(--color-brass)' : 'none', padding: '12px' }}>
            <span>Каталог</span>
          </button>
          <button
            className="btn"
            onClick={() => setActiveTab('SESSION')}
            style={{
              flex: 1,
              borderRadius: 0,
              background: activeTab === 'SESSION' ? 'var(--color-surface-raised)' : 'transparent',
              color: activeTab === 'SESSION' ? 'var(--color-brass-glow)' : 'var(--color-text-muted)',
              borderBottom: activeTab === 'SESSION' ? '2px solid var(--color-brass)' : 'none',
              padding: '12px',
            }}
          >
            <Play size={16} />
            <span>Управление</span>
          </button>
        </div>

        {/* Tab Content */}
        <div style={{ padding: '20px' }}>
          {/* Tab 1: Spawn Enemy */}
          {activeTab === 'ENEMIES' && (
            <form onSubmit={handleSpawnEnemy}>
              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--color-text-muted)', marginBottom: '4px' }}>
                  Шаблон противника / босса:
                </label>
                <select
                  value={selectedEnemyTemplate}
                  onChange={(e) => setSelectedEnemyTemplate(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px',
                    background: 'var(--color-surface-raised)',
                    color: 'var(--color-text)',
                    border: '1px solid var(--color-frame-border)',
                    borderRadius: 'var(--radius-sm)',
                  }}
                  required
                >
                  <option value="">-- Выберите шаблон --</option>
                  {enemyTemplates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.type === 'BOSS' ? 'Босс' : 'Враг'}, {t.maxHp} HP, КБ {t.armorClass})
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--color-text-muted)', marginBottom: '4px' }}>
                  Имя в сцене (опционально):
                </label>
                <input
                  type="text"
                  placeholder="Оставьте пустым для автонумерации"
                  value={customEnemyName}
                  onChange={(e) => setCustomEnemyName(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px',
                    background: 'var(--color-surface-raised)',
                    color: 'var(--color-text)',
                    border: '1px solid var(--color-frame-border)',
                    borderRadius: 'var(--radius-sm)',
                  }}
                />
              </div>

              <div style={{ marginBottom: '20px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--color-text-muted)', marginBottom: '4px' }}>
                  Режим видимости HP для игроков (Fog of War):
                </label>
                <select
                  value={hpVisibility}
                  onChange={(e) => setHpVisibility(e.target.value as HpVisibilityMode)}
                  style={{
                    width: '100%',
                    padding: '8px',
                    background: 'var(--color-surface-raised)',
                    color: 'var(--color-text)',
                    border: '1px solid var(--color-frame-border)',
                    borderRadius: 'var(--radius-sm)',
                  }}
                >
                  <option value="BAR_ONLY">Полоса здоровья (процент, без цифр)</option>
                  <option value="EXACT">Точные цифры HP</option>
                  <option value="STATUS_ONLY">Словесный статус (Здоров / Ранен / При смерти)</option>
                  <option value="HIDDEN">Полностью скрыть здоровье</option>
                </select>
              </div>

              <button type="submit" className="btn btn-brass" style={{ width: '100%', padding: '10px' }}>
                <Plus size={16} />
                <span>Добавить в сцену</span>
              </button>
            </form>
          )}

          {/* Tab 2: Grant Item */}
          {activeTab === 'ITEMS' && (
            <form onSubmit={handleGrantItem}>
              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--color-text-muted)', marginBottom: '4px' }}>
                  Кому выдать предмет:
                </label>
                <select
                  value={selectedCharacterId}
                  onChange={(e) => setSelectedCharacterId(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px',
                    background: 'var(--color-surface-raised)',
                    color: 'var(--color-text)',
                    border: '1px solid var(--color-frame-border)',
                    borderRadius: 'var(--radius-sm)',
                  }}
                  required
                >
                  <option value="">-- Выберите персонажа --</option>
                  {state.characters.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>

              <div style={{ marginBottom: '14px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--color-text-muted)', marginBottom: '4px' }}>
                  Шаблон предмета:
                </label>
                <select
                  value={selectedItemTemplate}
                  onChange={(e) => setSelectedItemTemplate(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px',
                    background: 'var(--color-surface-raised)',
                    color: 'var(--color-text)',
                    border: '1px solid var(--color-frame-border)',
                    borderRadius: 'var(--radius-sm)',
                  }}
                  required
                >
                  <option value="">-- Выберите предмет --</option>
                  {itemTemplates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.category}, {t.consumable ? 'расходуемый' : 'постоянный'})
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ marginBottom: '20px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--color-text-muted)', marginBottom: '4px' }}>
                  Количество:
                </label>
                <input
                  type="number"
                  min="1"
                  max="99"
                  value={grantQuantity}
                  onChange={(e) => setGrantQuantity(parseInt(e.target.value, 10) || 1)}
                  style={{
                    width: '100%',
                    padding: '8px',
                    background: 'var(--color-surface-raised)',
                    color: 'var(--color-text)',
                    border: '1px solid var(--color-frame-border)',
                    borderRadius: 'var(--radius-sm)',
                  }}
                />
              </div>

              <button type="submit" className="btn btn-brass" style={{ width: '100%', padding: '10px' }}>
                <Package size={16} />
                <span>Выдать в инвентарь</span>
              </button>
            </form>
          )}

          {activeTab === 'CHARACTERS' && <GmCharacterManager state={state} refreshState={refreshState} addToast={addToast} />}

          {activeTab === 'CATALOG' && <GmItemCatalogManager state={state} refreshState={refreshState} addToast={addToast} />}

          {/* Tab 3: Session Control */}
          {activeTab === 'SESSION' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <div style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)', marginBottom: '4px' }}>
                  Текущий статус: <strong>{state.session.status}</strong>
                </div>
                <div style={{ fontSize: '0.8rem', color: 'var(--color-text-dim)' }}>
                  В режиме паузы действия игроков блокируются сервером.
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px' }}>
                <button
                  className="btn btn-success"
                  onClick={() => handleSetSessionStatus('ACTIVE')}
                  disabled={state.session.status === 'ACTIVE'}
                >
                  <Play size={14} />
                  <span>Активна</span>
                </button>
                <button
                  className="btn btn-secondary"
                  onClick={() => handleSetSessionStatus('PAUSED')}
                  disabled={state.session.status === 'PAUSED'}
                >
                  <Pause size={14} />
                  <span>Пауза</span>
                </button>
                <button
                  className="btn btn-danger"
                  onClick={() => handleSetSessionStatus('ENDED')}
                  disabled={state.session.status === 'ENDED'}
                >
                  <Power size={14} />
                  <span>Завершить</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
