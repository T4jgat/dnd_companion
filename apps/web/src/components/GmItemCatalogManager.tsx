import React, { useState } from 'react';
import { GameStateProjection, ItemCategory } from '@dnd/contracts';
import { apiRequest } from '../api/client.js';

type Props = { state: GameStateProjection; refreshState: () => Promise<void>; addToast: (message: string, type?: 'info' | 'success' | 'error') => void };
const categories: ItemCategory[] = ['WEAPON', 'ARMOR', 'POTION', 'SCROLL', 'TOOL', 'MISC'];

export const GmItemCatalogManager: React.FC<Props> = ({ state, refreshState, addToast }) => {
  const [selectedId, setSelectedId] = useState(''); const [name, setName] = useState(''); const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ItemCategory>('MISC'); const [consumable, setConsumable] = useState(false); const [equippable, setEquippable] = useState(false);
  const [effectType, setEffectType] = useState<'NONE' | 'HEAL' | 'DAMAGE' | 'BUFF'>('NONE'); const [flatAmount, setFlatAmount] = useState(0); const [maxStack, setMaxStack] = useState(99);
  const templates = state.catalog?.itemTemplates || [];
  const load = (id: string) => { setSelectedId(id); const item = templates.find((entry) => entry.id === id); if (!item) return; setName(item.name); setDescription(item.description); setCategory(item.category); setConsumable(item.consumable); setEquippable(item.equippable); setEffectType(item.effect.effectType); setFlatAmount(item.effect.flatAmount); setMaxStack(item.maxStack); };
  const save = async (event: React.FormEvent) => { event.preventDefault(); try {
    const data = { name, description, category, consumable, equippable, maxStack: consumable || !equippable ? maxStack : 1, effect: { effectType, flatAmount } };
    if (selectedId) await apiRequest(`/items/templates/${selectedId}`, { method: 'PATCH', body: JSON.stringify({ sessionId: state.session.id, ...data }) });
    else await apiRequest('/items/templates', { method: 'POST', body: JSON.stringify({ campaignId: state.session.campaignId, ...data }) });
    await refreshState(); addToast(selectedId ? 'Шаблон предмета обновлён.' : 'Предмет добавлен в игровой каталог.', 'success');
  } catch (error: unknown) { addToast(error instanceof Error ? error.message : 'Не удалось сохранить предмет', 'error'); } };
  return <form onSubmit={save} style={{ display: 'grid', gap: '10px' }}>
    <label>Редактировать предмет<select value={selectedId} onChange={(e) => load(e.target.value)}><option value="">Создать новый</option>{templates.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    <label>Название<input value={name} onChange={(e) => setName(e.target.value)} required /></label><label>Описание<textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
    <label>Категория<select value={category} onChange={(e) => setCategory(e.target.value as ItemCategory)}>{categories.map((entry) => <option key={entry}>{entry}</option>)}</select></label>
    <div style={{ display: 'flex', gap: '14px' }}><label><input type="checkbox" checked={consumable} onChange={(e) => setConsumable(e.target.checked)} /> Расходуемый</label><label><input type="checkbox" checked={equippable} onChange={(e) => setEquippable(e.target.checked)} /> Экипируемый</label></div>
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}><label>Эффект<select value={effectType} onChange={(e) => setEffectType(e.target.value as typeof effectType)}><option>NONE</option><option>HEAL</option><option>DAMAGE</option><option>BUFF</option></select></label><label>Сила<input type="number" value={flatAmount} onChange={(e) => setFlatAmount(Number(e.target.value) || 0)} /></label><label>Max stack<input type="number" min="1" value={maxStack} onChange={(e) => setMaxStack(Number(e.target.value) || 1)} /></label></div>
    <button className="btn btn-brass" type="submit">{selectedId ? 'Сохранить предмет' : 'Добавить в каталог'}</button>
  </form>;
};
