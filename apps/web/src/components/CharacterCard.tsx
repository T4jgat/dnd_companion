import React from 'react';
import { CharacterProjection } from '@dnd/contracts';
import { useGame } from '../context/GameContext.js';
import { Shield, User, Heart, Flame, Sparkles } from 'lucide-react';

interface CharacterCardProps {
  character: CharacterProjection;
}

export const CharacterCard: React.FC<CharacterCardProps> = ({ character }) => {
  const { state, selectedEntity, setSelectedEntity, openActionModal } = useGame();
  const isSelected = selectedEntity?.id === character.id;
  const isGm = state?.currentUser.role === 'GM';
  const isOwner = character.isOwner;

  const hpPercent = character.maxHp > 0 ? Math.round((character.currentHp / character.maxHp) * 100) : 0;
  const isUnconscious = character.currentHp === 0 || character.status === 'UNCONSCIOUS' || character.status === 'DOWN';

  const getBarClass = () => {
    if (isUnconscious) return 'critical';
    if (hpPercent < 40) return 'critical';
    if (hpPercent < 75) return 'wounded';
    return 'healthy';
  };

  return (
    <div
      className={`brass-card ${isSelected ? 'selected' : ''}`}
      onClick={() => setSelectedEntity({ type: 'CHARACTER', id: character.id })}
      style={{
        padding: '14px',
        minWidth: '240px',
        flex: '1 1 240px',
        maxWidth: '320px',
        cursor: 'pointer',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        borderTop: isOwner ? '3px solid var(--color-brass)' : undefined,
      }}
    >
      <div>
        {/* Header: avatar + name + status */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
          <div style={{
            width: '40px',
            height: '40px',
            borderRadius: '50%',
            background: isOwner ? 'rgba(201, 156, 96, 0.2)' : 'rgba(59, 130, 246, 0.2)',
            border: isOwner ? '2px solid var(--color-brass)' : '1px solid rgba(255, 255, 255, 0.2)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--color-text)',
            flexShrink: 0,
          }}>
            <User size={20} />
          </div>

          <div style={{ flex: 1, overflow: 'hidden' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span className="font-display" style={{ fontSize: '1.05rem', fontWeight: 700, whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>
                {character.name}
              </span>
              {isOwner && (
                <span className="badge badge-player" style={{ fontSize: '0.65rem', padding: '1px 5px' }}>Вы</span>
              )}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
              Уровень {character.level} • {character.notes || 'Герой'}
            </div>
          </div>

          {/* AC Badge */}
          <div className="badge badge-ac" style={{ padding: '3px 8px' }}>
            <Shield size={12} />
            <span>{character.armorClass}</span>
          </div>
        </div>

        {/* Health Bar */}
        <div style={{ margin: '10px 0 6px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: '4px' }}>
            <span style={{ color: isUnconscious ? 'var(--color-damage)' : 'var(--color-text-muted)', fontWeight: isUnconscious ? 700 : 400 }}>
              {isUnconscious ? 'БЕЗ СОЗНАНИЯ' : 'Здоровье'}
            </span>
            <span style={{ fontWeight: 700, color: isUnconscious ? 'var(--color-damage)' : 'var(--color-brass-glow)' }}>
              {character.currentHp} / {character.maxHp} HP
            </span>
          </div>
          <div className="hp-bar-track">
            <div
              className={`hp-bar-fill ${getBarClass()}`}
              style={{ width: `${Math.min(100, Math.max(0, hpPercent))}%` }}
            />
          </div>
        </div>
      </div>

      {/* Action shortcuts */}
      <div
        style={{ display: 'flex', gap: '6px', marginTop: '10px', paddingTop: '8px', borderTop: '1px solid rgba(255, 255, 255, 0.06)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {(isGm || isOwner) && <button
          className="btn btn-secondary"
          onClick={() => openActionModal({ actorId: character.id, actionType: 'ATTACK' })}
          title="Сделать бросок"
          style={{ flex: 1, padding: '5px 8px', fontSize: '0.8rem' }}
        >
          <Sparkles size={12} />
          <span>Бросок</span>
        </button>}

        {isGm && (
          <>
            <button
              className="btn btn-danger"
              onClick={() => openActionModal({ targetId: character.id, actionType: 'DAMAGE' })}
              title="Урон"
              style={{ padding: '5px 8px' }}
            >
              <Flame size={12} />
            </button>
            <button
              className="btn btn-success"
              onClick={() => openActionModal({ targetId: character.id, actionType: 'HEAL' })}
              title="Лечение"
              style={{ padding: '5px 8px' }}
            >
              <Heart size={12} />
            </button>
          </>
        )}
      </div>
    </div>
  );
};
