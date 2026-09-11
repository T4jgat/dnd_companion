import React from 'react';
import { CharacterProjection } from '@dnd/contracts';
import { CharacterCard } from './CharacterCard.js';
import { Users } from 'lucide-react';

interface PartyRowProps {
  characters: CharacterProjection[];
}

export const PartyRow: React.FC<PartyRowProps> = ({ characters }) => {
  if (characters.length === 0) {
    return (
      <div style={{
        padding: '20px',
        textAlign: 'center',
        background: 'rgba(0, 0, 0, 0.25)',
        border: '1px dashed var(--color-frame-border)',
        borderRadius: 'var(--radius-card)',
        color: 'var(--color-text-muted)',
      }}>
        <Users size={24} style={{ opacity: 0.4, marginBottom: '6px' }} />
        <div style={{ fontSize: '0.9rem' }}>В партии пока нет персонажей.</div>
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
      {characters.map((character) => (
        <CharacterCard key={character.id} character={character} />
      ))}
    </div>
  );
};
