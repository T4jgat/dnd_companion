import React, { useEffect, useMemo, useState } from 'react';
import { ItemInstanceProjection } from '@dnd/contracts';
import { useGame } from '../context/GameContext.js';

interface ItemUseModalProps {
  item: ItemInstanceProjection;
  onClose: () => void;
}

/** Collects the user choice required by the server-owned item effect. */
export const ItemUseModal: React.FC<ItemUseModalProps> = ({ item, onClose }) => {
  const { state, useItem, refreshState } = useGame();
  const [targetId, setTargetId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const intent = item.effect?.effectType ?? 'NONE';
  const isGm = state?.currentUser.role === 'GM';
  const party = useMemo(() => state?.characters ?? [], [state?.characters]);
  const visibleEnemies = useMemo(
    () => (state?.encounter ?? []).filter((entity) => entity.status !== 'REMOVED' && entity.hpVisibilityMode !== 'HIDDEN'),
    [state?.encounter]
  );
  const targets = intent === 'DAMAGE'
    ? visibleEnemies
    : intent === 'HEAL' || intent === 'BUFF'
      ? party
      : [];

  useEffect(() => {
    const ownerFallback = item.ownerCharacterId;
    setTargetId((intent === 'HEAL' || intent === 'BUFF') ? ownerFallback : '');
  }, [item.id, item.ownerCharacterId, intent]);

  const requiresTarget = intent === 'DAMAGE';
  const label = intent === 'DAMAGE' ? 'Choose an enemy' : intent === 'HEAL' ? 'Choose a character to heal' : intent === 'BUFF' ? 'Choose a character' : 'Confirm use';

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting || (requiresTarget && !targetId)) return;
    setSubmitting(true);
    try {
      await useItem(item.id, targetId || undefined);
      await refreshState();
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" role="presentation" onClick={onClose}>
      <form className="modal-content" role="dialog" aria-modal="true" aria-label={`Use ${item.name}`} onClick={(event) => event.stopPropagation()} onSubmit={submit} style={{ padding: '20px', maxWidth: '420px' }}>
        <h2 className="font-display" style={{ marginTop: 0 }}>{item.name}</h2>
        <p style={{ color: 'var(--color-text-muted)' }}>{item.description || 'Use this item?'}</p>
        {intent === 'NONE' ? <p>This item has no target. Consume one unit?</p> : <label style={{ display: 'block', marginBottom: '16px' }}>
          <span style={{ display: 'block', marginBottom: '6px' }}>{label}</span>
          <select aria-label={label} value={targetId} onChange={(event) => setTargetId(event.target.value)} style={{ width: '100%', padding: '8px' }}>
            <option value="">-- Select --</option>
            {targets.map((target) => <option key={target.id} value={target.id}>{'displayName' in target ? target.displayName : target.name}</option>)}
          </select>
          {requiresTarget && !targetId && <span role="alert" style={{ display: 'block', color: 'var(--color-damage)', fontSize: '0.8rem', marginTop: '4px' }}>An enemy target is required.</span>}
          {isGm && intent === 'DAMAGE' && <span style={{ display: 'block', color: 'var(--color-text-dim)', fontSize: '0.75rem', marginTop: '4px' }}>Only visible encounter targets are listed.</span>}
        </label>}
        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>Cancel</button>
          <button type="submit" className="btn btn-brass" disabled={submitting || (requiresTarget && !targetId)}>{submitting ? 'Using…' : 'Use item'}</button>
        </div>
      </form>
    </div>
  );
};
