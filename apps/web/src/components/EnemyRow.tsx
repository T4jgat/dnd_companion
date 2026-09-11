import React from 'react';
import { EncounterEntityProjection } from '@dnd/contracts';
import { EnemyCard } from './EnemyCard.js';
import { Skull } from 'lucide-react';

interface EnemyRowProps {
  enemies: EncounterEntityProjection[];
}

export const EnemyRow: React.FC<EnemyRowProps> = ({ enemies }) => {
  // Filter out boss (which is displayed in BossZone) and only show regular active enemies
  const regularEnemies = enemies.filter((e) => e.type !== 'BOSS');

  if (regularEnemies.length === 0) {
    return (
      <div style={{
        padding: '20px',
        textAlign: 'center',
        background: 'rgba(0, 0, 0, 0.25)',
        border: '1px dashed var(--color-frame-border)',
        borderRadius: 'var(--radius-card)',
        color: 'var(--color-text-muted)',
      }}>
        <Skull size={24} style={{ opacity: 0.4, marginBottom: '6px' }} />
        <div style={{ fontSize: '0.9rem' }}>Нет активных рядовых противников в этой сцене.</div>
      </div>
    );
  }

  return (
    <div style={{
      display: 'flex',
      flexWrap: 'wrap',
      gap: '12px',
      alignItems: 'stretch',
    }}>
      {regularEnemies.map((enemy) => (
        <EnemyCard key={enemy.id} enemy={enemy} />
      ))}
    </div>
  );
};
