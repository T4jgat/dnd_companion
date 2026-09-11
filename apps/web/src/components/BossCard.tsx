import React from 'react';
import { EncounterEntityProjection } from '@dnd/contracts';
import { useGame } from '../context/GameContext.js';
import { Skull, Shield, Sword, Heart, Flame } from 'lucide-react';

interface BossCardProps {
  boss: EncounterEntityProjection;
}

export const BossCard: React.FC<BossCardProps> = ({ boss }) => {
  const { state, selectedEntity, setSelectedEntity, openActionModal } = useGame();
  const isGm = state?.currentUser.role === 'GM';
  const isSelected = selectedEntity?.id === boss.id;

  const hpPercent = boss.hpPercent ?? 100;
  const isDefeated = boss.status === 'DEFEATED' || hpPercent === 0;

  const getBarClass = () => {
    if (isDefeated) return 'defeated';
    if (hpPercent < 40) return 'critical';
    if (hpPercent < 75) return 'wounded';
    return 'healthy';
  };

  return (
    <div
      className={`brass-card notched-corner ${isSelected ? 'selected' : ''}`}
      onClick={() => setSelectedEntity({ type: 'ENCOUNTER_ENTITY', id: boss.id })}
      style={{
        padding: '16px 20px',
        borderLeft: '4px solid var(--color-boss-accent)',
        cursor: 'pointer',
      }}
    >
      {/* Top line: Boss title, badges, AC */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={{
            width: '36px',
            height: '36px',
            borderRadius: 'var(--radius-sm)',
            background: 'rgba(220, 38, 38, 0.2)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--color-boss-accent)',
            border: '1px solid rgba(220, 38, 38, 0.4)',
          }}>
            <Skull size={20} />
          </div>
          <div>
            <div className="font-display" style={{ fontSize: '1.25rem', fontWeight: 900, color: '#fca5a5' }}>
              {boss.displayName}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
              <span className="badge" style={{ background: 'rgba(220, 38, 38, 0.3)', color: '#fca5a5' }}>БОСС</span>
              <span>•</span>
              <span>{boss.description || 'Грозный предводитель'}</span>
            </div>
          </div>
        </div>

        {/* Right stats / AC */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          {boss.armorClass !== undefined && (
            <div className="badge badge-ac" title="Класс брони">
              <Shield size={14} />
              <span style={{ fontSize: '0.85rem' }}>КБ {boss.armorClass}</span>
            </div>
          )}

          {/* Quick Action buttons */}
          <div style={{ display: 'flex', gap: '6px' }} onClick={(e) => e.stopPropagation()}>
            <button
              className="btn btn-secondary"
              onClick={() => openActionModal({ targetId: boss.id, actionType: 'ATTACK' })}
              title="Атаковать босса"
              style={{ padding: '6px 10px' }}
            >
              <Sword size={14} />
              <span className="desktop-only">Атака</span>
            </button>
            <button
              className="btn btn-danger"
              onClick={() => openActionModal({ targetId: boss.id, actionType: 'DAMAGE' })}
              title="Нанести урон"
              style={{ padding: '6px 10px' }}
            >
              <Flame size={14} />
              <span className="desktop-only">-HP</span>
            </button>
            {isGm && <button
              className="btn btn-success"
              onClick={() => openActionModal({ targetId: boss.id, actionType: 'HEAL' })}
              title="Вылечить"
              style={{ padding: '6px 10px' }}
            >
              <Heart size={14} />
              <span className="desktop-only">+HP</span>
            </button>}
          </div>
        </div>
      </div>

      {/* Boss Health Bar */}
      <div style={{ marginTop: '12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: '4px' }}>
          <span style={{ color: 'var(--color-text-muted)' }}>Здоровье босса:</span>
          <span style={{ fontWeight: 700, color: 'var(--color-brass-glow)' }}>
            {boss.currentHp !== undefined && boss.maxHp !== undefined ? (
              `${boss.currentHp} / ${boss.maxHp} HP (${hpPercent}%)`
            ) : boss.hpStatus ? (
              `${boss.hpStatus} (${hpPercent}%)`
            ) : (
              `${hpPercent}%`
            )}
          </span>
        </div>
        <div className="hp-bar-track boss-hp-bar">
          <div
            className={`hp-bar-fill ${getBarClass()}`}
            style={{ width: `${Math.min(100, Math.max(0, hpPercent))}%` }}
          />
        </div>
      </div>

      {/* GM Master notes if available */}
      {boss.masterNotes && (
        <div style={{
          marginTop: '10px',
          padding: '6px 10px',
          background: 'rgba(0, 0, 0, 0.4)',
          borderLeft: '2px solid var(--color-brass)',
          fontSize: '0.8rem',
          color: 'var(--color-parchment)',
          fontStyle: 'italic',
        }}>
          Заметка мастера: {boss.masterNotes}
        </div>
      )}
    </div>
  );
};
