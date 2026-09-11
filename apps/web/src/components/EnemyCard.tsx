import React from 'react';
import { EncounterEntityProjection } from '@dnd/contracts';
import { useGame } from '../context/GameContext.js';
import { Shield, Sword, Heart, Flame } from 'lucide-react';

interface EnemyCardProps {
  enemy: EncounterEntityProjection;
}

export const EnemyCard: React.FC<EnemyCardProps> = ({ enemy }) => {
  const { state, selectedEntity, setSelectedEntity, openActionModal } = useGame();
  const isGm = state?.currentUser.role === 'GM';
  const isSelected = selectedEntity?.id === enemy.id;

  const hpPercent = enemy.hpPercent ?? 100;
  const isDefeated = enemy.status === 'DEFEATED' || hpPercent === 0;

  const getBarClass = () => {
    if (isDefeated) return 'defeated';
    if (hpPercent < 40) return 'critical';
    if (hpPercent < 75) return 'wounded';
    return 'healthy';
  };

  return (
    <div
      className={`brass-card ${isSelected ? 'selected' : ''}`}
      onClick={() => setSelectedEntity({ type: 'ENCOUNTER_ENTITY', id: enemy.id })}
      style={{
        padding: '12px 14px',
        minWidth: '220px',
        flex: '1 1 220px',
        maxWidth: '300px',
        cursor: 'pointer',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        opacity: isDefeated ? 0.6 : 1,
      }}
    >
      <div>
        {/* Header line: name + AC */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '8px' }}>
          <div>
            <div className="font-display" style={{ fontSize: '1rem', fontWeight: 700, color: isDefeated ? 'var(--color-text-muted)' : 'var(--color-text)' }}>
              {enemy.displayName}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--color-text-dim)' }}>
              {enemy.description || 'Противник'}
            </div>
          </div>

          {enemy.armorClass !== undefined && (
            <div className="badge badge-ac" style={{ fontSize: '0.75rem' }}>
              <Shield size={12} />
              <span>{enemy.armorClass}</span>
            </div>
          )}
        </div>

        {/* HP Bar */}
        {enemy.hpVisibilityMode !== 'HIDDEN' ? (
          <div style={{ margin: '8px 0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', marginBottom: '3px' }}>
              <span style={{ color: 'var(--color-text-muted)' }}>
                {isDefeated ? 'ПОВЕРЖЕН' : enemy.hpStatus || 'Здоровье'}
              </span>
              <span style={{ fontWeight: 600 }}>
                {enemy.currentHp !== undefined && enemy.maxHp !== undefined
                  ? `${enemy.currentHp}/${enemy.maxHp}`
                  : `${hpPercent}%`}
              </span>
            </div>
            <div className="hp-bar-track">
              <div
                className={`hp-bar-fill ${getBarClass()}`}
                style={{ width: `${Math.min(100, Math.max(0, hpPercent))}%` }}
              />
            </div>
          </div>
        ) : (
          <div style={{ margin: '8px 0', fontSize: '0.75rem', color: 'var(--color-text-dim)', fontStyle: 'italic' }}>
            Здоровье скрыто мастером
          </div>
        )}
      </div>

      {/* Action buttons */}
      <div
        style={{ display: 'flex', gap: '6px', marginTop: '10px', paddingTop: '8px', borderTop: '1px solid rgba(255, 255, 255, 0.06)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          className="btn btn-secondary"
          onClick={() => openActionModal({ targetId: enemy.id, actionType: 'ATTACK' })}
          title="Атаковать"
          style={{ flex: 1, padding: '4px 6px', fontSize: '0.8rem' }}
        >
          <Sword size={12} />
          <span>Атака</span>
        </button>
        <button
          className="btn btn-danger"
          onClick={() => openActionModal({ targetId: enemy.id, actionType: 'DAMAGE' })}
          title="Урон"
          style={{ flex: 1, padding: '4px 6px', fontSize: '0.8rem' }}
        >
          <Flame size={12} />
          <span>Урон</span>
        </button>
        {isGm && <button
          className="btn btn-success"
          onClick={() => openActionModal({ targetId: enemy.id, actionType: 'HEAL' })}
          title="Лечение"
          style={{ flex: 1, padding: '4px 6px', fontSize: '0.8rem' }}
        >
          <Heart size={12} />
          <span>+HP</span>
        </button>}
      </div>
    </div>
  );
};
