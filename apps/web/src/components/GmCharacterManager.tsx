import React, { useState } from 'react';
import { GameStateProjection } from '@dnd/contracts';
import { apiRequest } from '../api/client.js';

type Props = { state: GameStateProjection; refreshState: () => Promise<void>; addToast: (message: string, type?: 'info' | 'success' | 'error') => void };

export const GmCharacterManager: React.FC<Props> = ({ state, refreshState, addToast }) => {
  const [selectedId, setSelectedId] = useState('');
  const [name, setName] = useState('');
  const [currentHp, setCurrentHp] = useState(10);
  const [maxHp, setMaxHp] = useState(10);
  const [armorClass, setArmorClass] = useState(10);
  const [level, setLevel] = useState(1);
  const [notes, setNotes] = useState('');
  const [stats, setStats] = useState<Array<{ key: string; value: number; modifier: number }>>([]);

  const load = (id: string) => {
    setSelectedId(id);
    const character = state.characters.find((entry) => entry.id === id);
    if (!character) return;
    setName(character.name); setCurrentHp(character.currentHp); setMaxHp(character.maxHp);
    setArmorClass(character.armorClass); setLevel(character.level); setNotes(character.notes || '');
    setStats(character.stats.map((stat) => ({ key: stat.key, value: stat.value, modifier: stat.modifier })));
  };
  const number = (value: string, fallback: number) => Number.isFinite(Number(value)) ? Number(value) : fallback;
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      if (!selectedId) {
        await apiRequest(`/sessions/${state.session.id}/characters`, { method: 'POST', body: JSON.stringify({ name, currentHp, maxHp, armorClass, level, notes, stats: [] }) });
        addToast('Персонаж создан. Характеристики по умолчанию: 10 / +0.', 'success');
      } else {
        await apiRequest(`/characters/${selectedId}`, { method: 'PATCH', body: JSON.stringify({ sessionId: state.session.id, name, currentHp, maxHp, armorClass, level, notes }) });
        if (stats.length) await apiRequest(`/characters/${selectedId}/stats`, { method: 'PUT', body: JSON.stringify({ sessionId: state.session.id, stats }) });
        addToast('Персонаж и характеристики сохранены.', 'success');
      }
      await refreshState();
    } catch (error: unknown) { addToast(error instanceof Error ? error.message : 'Не удалось сохранить персонажа', 'error'); }
  };

  return <form onSubmit={save} style={{ display: 'grid', gap: '10px' }}>
    <label>Редактировать персонажа
      <select value={selectedId} onChange={(e) => load(e.target.value)}><option value="">Создать нового</option>{state.characters.map((character) => <option key={character.id} value={character.id}>{character.name}</option>)}</select>
    </label>
    <label>Имя<input value={name} onChange={(e) => setName(e.target.value)} required /></label>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
      <label>HP<input type="number" min="0" value={currentHp} onChange={(e) => setCurrentHp(number(e.target.value, currentHp))} /></label>
      <label>Max HP<input type="number" min="1" value={maxHp} onChange={(e) => setMaxHp(number(e.target.value, maxHp))} /></label>
      <label>КБ<input type="number" min="0" value={armorClass} onChange={(e) => setArmorClass(number(e.target.value, armorClass))} /></label>
      <label>Уровень<input type="number" min="1" value={level} onChange={(e) => setLevel(number(e.target.value, level))} /></label>
    </div>
    <label>Заметки<textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} /></label>
    {selectedId && <div><strong>Характеристики</strong>{stats.map((stat, index) => <div key={stat.key} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px', marginTop: '5px' }}>
      <span>{stat.key}</span><input aria-label={`${stat.key} value`} type="number" value={stat.value} onChange={(e) => setStats(stats.map((entry, i) => i === index ? { ...entry, value: number(e.target.value, entry.value) } : entry))} />
      <input aria-label={`${stat.key} modifier`} type="number" value={stat.modifier} onChange={(e) => setStats(stats.map((entry, i) => i === index ? { ...entry, modifier: number(e.target.value, entry.modifier) } : entry))} />
    </div>)}</div>}
    <button className="btn btn-brass" type="submit">{selectedId ? 'Сохранить персонажа' : 'Добавить персонажа'}</button>
  </form>;
};
