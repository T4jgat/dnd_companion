import React from 'react';
import { CharacterProjection } from '@dnd/contracts';
import { Shield, Heart } from 'lucide-react';

interface CharacterStatsCardProps {
  character: CharacterProjection;
}

export const CharacterStatsCard: React.FC<CharacterStatsCardProps> = ({ character }) => {
  return (
    <div className="brass-card" style={{ padding: '16px', height: '100%', display: 'flex', flexDirection: 'column' }}>
      {/* Title */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
        <div>
          <div className="font-display" style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--color-brass-glow)' }}>
            Характеристики: {character.name}
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
            Уровень {character.level} • {character.status}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '8px' }}>
          <div className="badge badge-ac">
            <Shield size={14} />
            <span>КБ {character.armorClass}</span>
          </div>
          <div className="badge" style={{ background: 'rgba(16, 185, 129, 0.15)', color: '#34d399', border: '1px solid rgba(16, 185, 129, 0.3)' }}>
            <Heart size={14} />
            <span>{character.currentHp}/{character.maxHp} HP</span>
          </div>
        </div>
      </div>

      {/* Dynamic Stat Tiles Grid */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(65px, 1fr))',
        gap: '8px',
        marginBottom: '14px',
      }}>
        {character.stats.map((stat) => {
          const modStr = stat.modifier >= 0 ? `+${stat.modifier}` : `${stat.modifier}`;
          return (
            <div key={stat.key} className="stat-tile">
              <span className="label">{stat.displayName || stat.key}</span>
              <span className="modifier">{modStr}</span>
              <span className="score">{stat.value}</span>
            </div>
          );
        })}
      </div>

      {/* Notes / Lore box */}
      {character.notes && (
        <div style={{
          marginTop: 'auto',
          padding: '10px 12px',
          background: 'rgba(0, 0, 0, 0.35)',
          borderLeft: '2px solid var(--color-brass)',
          borderRadius: 'var(--radius-sm)',
          fontSize: '0.8rem',
          color: 'var(--color-parchment)',
          lineHeight: 1.4,
        }}>
          <strong>Заметки:</strong> {character.notes}
        </div>
      )}
    </div>
  );
};
