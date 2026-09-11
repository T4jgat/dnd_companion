import React, { useState, useEffect } from 'react';
import { useGame } from '../context/GameContext.js';
import { DieType } from '@dnd/contracts';
import { X, Dices, Sword, Flame, Heart, Sparkles } from 'lucide-react';

export const ActionModal: React.FC = () => {
  const { state, actionModalOpen, closeActionModal, actionDraft, performAction } = useGame();

  const [actorId, setActorId] = useState<string>('');
  const [actionType, setActionType] = useState<'ATTACK' | 'DAMAGE' | 'HEAL' | 'ABILITY_CHECK' | 'SAVING_THROW'>('ATTACK');
  const [targetId, setTargetId] = useState<string>('');
  const [dieType, setDieType] = useState<DieType>('D20');
  const [rollValue, setRollValue] = useState<number>(10);
  const [amount, setAmount] = useState<number>(5);
  const [submitting, setSubmitting] = useState(false);

  // Sync draft when opened
  useEffect(() => {
    if (actionModalOpen && state) {
      const defaultActor =
        actionDraft.actorId ||
        state.currentUser.characterId ||
        (state.characters.length > 0 ? state.characters[0].id : '');

      setActorId(defaultActor);
      setActionType(actionDraft.actionType || 'ATTACK');
      const isPlayer = state.currentUser.role === 'PLAYER';
      const draftRequiresVisibleEncounter = actionDraft.actionType === 'DAMAGE' || actionDraft.actionType === 'ATTACK';
      const requestedEncounter = actionDraft.targetId ? state.encounter.find((entity) => entity.id === actionDraft.targetId) : undefined;
      const validPlayerDraftTarget = !isPlayer || !draftRequiresVisibleEncounter ||
        Boolean(requestedEncounter && requestedEncounter.status !== 'REMOVED' && requestedEncounter.hpVisibilityMode !== 'HIDDEN');
      setTargetId(validPlayerDraftTarget ? (actionDraft.targetId || '') : '');

      if (actionDraft.actionType === 'DAMAGE' || actionDraft.actionType === 'HEAL') {
        setDieType('D6');
        setRollValue(6);
        setAmount(6);
      } else {
        setDieType('D20');
        setRollValue(15);
      }
    }
  }, [actionModalOpen, actionDraft, state]);

  if (!actionModalOpen || !state) return null;

  const isGm = state.currentUser.role === 'GM';
  const assignedCharacter = state.characters.find((character) => character.id === state.currentUser.characterId);
  const visibleEncounter = state.encounter.filter((entity) => entity.hpVisibilityMode !== 'HIDDEN' && entity.status !== 'REMOVED');
  const requiresTarget = actionType === 'DAMAGE' || actionType === 'HEAL';
  const targets = isGm
    ? [
        ...state.characters.map((character) => ({ id: character.id, name: `${character.name} (Hero)` })),
        ...state.encounter.filter((entity) => entity.status !== 'REMOVED').map((entity) => ({ id: entity.id, name: `${entity.displayName} (${entity.type})` })),
      ]
    : actionType === 'HEAL'
      ? state.characters.map((character) => ({ id: character.id, name: `${character.name} (Hero)` }))
      : (actionType === 'DAMAGE' || actionType === 'ATTACK')
        ? visibleEncounter.map((entity) => ({ id: entity.id, name: `${entity.displayName} (${entity.type})` }))
        : [];
  const hasValidTarget = targets.some((target) => target.id === targetId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actorId || (requiresTarget && !hasValidTarget)) return;

    setSubmitting(true);
    try {
      if (actionType === 'DAMAGE' || actionType === 'HEAL') {
        await performAction({
          actorEntityId: actorId,
          actionType,
          targetEntityId: targetId || undefined,
          amount: Number(amount),
          modifierKeys: [],
        });
      } else {
        await performAction({
          actorEntityId: actorId,
          actionType,
          targetEntityId: targetId || undefined,
          roll: {
            dieType,
            value: Number(rollValue),
          },
          modifierKeys: [],
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={closeActionModal} role="presentation">
      <div className="modal-content" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Action">
        {/* Modal Header */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '16px 20px',
          borderBottom: '1px solid var(--color-frame-border)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Dices size={20} color="var(--color-brass-glow)" />
            <div className="font-display" style={{ fontSize: '1.2rem', fontWeight: 700, color: 'var(--color-brass-glow)' }}>
              Ввод физического броска / Действие
            </div>
          </div>
          <button
            onClick={closeActionModal}
            aria-label="Close action dialog"
            style={{ background: 'none', border: 'none', color: 'var(--color-text-muted)', cursor: 'pointer' }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Modal Body / Form */}
        <form onSubmit={handleSubmit} style={{ padding: '20px' }}>
          {/* 1. Action Type Selector */}
          <div style={{ marginBottom: '16px' }}>
            <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--color-text-muted)', marginBottom: '6px' }}>
              Тип действия:
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
              <button
                type="button"
                className={`btn ${actionType === 'ATTACK' ? 'btn-brass' : 'btn-secondary'}`}
                onClick={() => { setActionType('ATTACK'); setTargetId(''); setDieType('D20'); }}
                style={{ padding: '8px 4px', fontSize: '0.85rem' }}
              >
                <Sword size={14} />
                <span>Атака</span>
              </button>
              <button
                type="button"
                className={`btn ${actionType === 'DAMAGE' ? 'btn-danger' : 'btn-secondary'}`}
                onClick={() => { setActionType('DAMAGE'); setTargetId(''); }}
                style={{ padding: '8px 4px', fontSize: '0.85rem' }}
              >
                <Flame size={14} />
                <span>Урон (-HP)</span>
              </button>
              <button
                type="button"
                className={`btn ${actionType === 'HEAL' ? 'btn-success' : 'btn-secondary'}`}
                onClick={() => { setActionType('HEAL'); setTargetId(''); }}
                style={{ padding: '8px 4px', fontSize: '0.85rem' }}
              >
                <Heart size={14} />
                <span>Лечение (+HP)</span>
              </button>
            </div>
          </div>

          {/* 2. Actor and Target Pickers */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '16px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--color-text-muted)', marginBottom: '4px' }}>
                Кто совершает:
              </label>
              {isGm ? <select
                value={actorId}
                onChange={(e) => setActorId(e.target.value)}
                style={{
                  width: '100%',
                  padding: '8px',
                  background: 'var(--color-surface-raised)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-frame-border)',
                  borderRadius: 'var(--radius-sm)',
                }}
              >
                {state.characters.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
                {state.currentUser.role === 'GM' && (
                  state.encounter.map((e) => (
                    <option key={e.id} value={e.id}>{e.displayName} (Враг)</option>
                  ))
                )}
              </select> : <div aria-label="Your assigned character" style={{ padding: '8px', border: '1px solid var(--color-frame-border)', borderRadius: 'var(--radius-sm)' }}>
                {assignedCharacter?.name ?? 'No assigned character'}
              </div>}
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--color-text-muted)', marginBottom: '4px' }}>
                Цель:
              </label>
              <select
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
                style={{
                  width: '100%',
                  padding: '8px',
                  background: 'var(--color-surface-raised)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-frame-border)',
                  borderRadius: 'var(--radius-sm)',
                }}
              >
                <option value="">-- Выберите цель --</option>
                {targets.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
              {requiresTarget && !hasValidTarget && <div role="alert" style={{ color: 'var(--color-damage)', fontSize: '0.75rem', marginTop: '4px' }}>Select a target before submitting.</div>}
            </div>
          </div>

          {/* 3. Dice Selection (if ATTACK, CHECK, or ROLL) */}
          {actionType === 'ATTACK' && (
            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--color-text-muted)', marginBottom: '6px' }}>
                Физический кубик:
              </label>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {(['D4', 'D6', 'D8', 'D10', 'D12', 'D20', 'D100'] as DieType[]).map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={`btn ${dieType === d ? 'btn-brass' : 'btn-secondary'}`}
                    onClick={() => setDieType(d)}
                    style={{ flex: 1, padding: '6px 4px', fontSize: '0.8rem' }}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 4. Value Input */}
          <div style={{ marginBottom: '20px' }}>
            <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--color-text-muted)', marginBottom: '6px' }}>
              {actionType === 'DAMAGE' ? 'Количество урона:' : actionType === 'HEAL' ? 'Количество лечения:' : 'Выпавшее значение на физическом кубике:'}
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => actionType === 'DAMAGE' || actionType === 'HEAL' ? setAmount(Math.max(1, amount - 1)) : setRollValue(Math.max(1, rollValue - 1))}
                style={{ padding: '10px 16px', fontSize: '1.2rem' }}
              >
                -
              </button>

              <input
                type="number"
                min="1"
                max={dieType === 'D20' ? 20 : dieType === 'D100' ? 100 : 999}
                value={actionType === 'DAMAGE' || actionType === 'HEAL' ? amount : rollValue}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10) || 1;
                  if (actionType === 'DAMAGE' || actionType === 'HEAL') {
                    setAmount(val);
                  } else {
                    setRollValue(val);
                  }
                }}
                style={{
                  flex: 1,
                  padding: '10px',
                  textAlign: 'center',
                  fontSize: '1.4rem',
                  fontFamily: 'var(--font-display)',
                  fontWeight: 700,
                  background: 'var(--color-surface-raised)',
                  color: 'var(--color-brass-glow)',
                  border: '1px solid var(--color-brass)',
                  borderRadius: 'var(--radius-sm)',
                }}
              />

              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => actionType === 'DAMAGE' || actionType === 'HEAL' ? setAmount(amount + 1) : setRollValue(rollValue + 1)}
                style={{ padding: '10px 16px', fontSize: '1.2rem' }}
              >
                +
              </button>
            </div>
          </div>

          {/* 5. Submit Button */}
          <button
            type="submit"
            disabled={submitting || !actorId || (requiresTarget && !hasValidTarget)}
            className="btn btn-brass"
            style={{ width: '100%', padding: '12px', fontSize: '1rem' }}
          >
            <Sparkles size={18} />
            <span>{submitting ? 'Применение...' : 'Применить действие'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
