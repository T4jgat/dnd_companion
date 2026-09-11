import React, { useState } from 'react';
import { ItemInstanceProjection } from '@dnd/contracts';
import { useGame } from '../context/GameContext.js';
import { Sparkles, Package, FlaskConical, Shield, Sword } from 'lucide-react';
import { ItemUseModal } from './ItemUseModal.js';

interface InventoryDockProps {
  items: ItemInstanceProjection[];
}

export const InventoryDock: React.FC<InventoryDockProps> = ({ items }) => {
  const { state, equipItem } = useGame();
  const [selectedItem, setSelectedItem] = useState<ItemInstanceProjection | null>(null);
  const isGm = state?.currentUser.role === 'GM';

  const getCategoryIcon = (category: string) => {
    switch (category) {
      case 'POTION': return <FlaskConical size={18} color="#ef4444" />;
      case 'WEAPON': return <Sword size={18} color="#60a5fa" />;
      case 'ARMOR': return <Shield size={18} color="#f59e0b" />;
      default: return <Package size={18} color="#9ca3af" />;
    }
  };

  if (items.length === 0) {
    return (
      <div style={{
        padding: '24px',
        textAlign: 'center',
        background: 'rgba(0, 0, 0, 0.25)',
        border: '1px dashed var(--color-frame-border)',
        borderRadius: 'var(--radius-card)',
        color: 'var(--color-text-muted)',
      }}>
        <Package size={24} style={{ opacity: 0.4, marginBottom: '6px' }} />
        <div style={{ fontSize: '0.9rem' }}>Инвентарь пуст. Мастер может выдать предметы из мастерской.</div>
      </div>
    );
  }

  const groups = isGm
    ? Array.from(items.reduce((grouped, item) => {
        const owner = item.ownerCharacterName ?? 'Unassigned character';
        grouped.set(owner, [...(grouped.get(owner) ?? []), item]);
        return grouped;
      }, new Map<string, ItemInstanceProjection[]>()).entries())
    : [['Your inventory', items] as [string, ItemInstanceProjection[]]];

  const renderItem = (item: ItemInstanceProjection) => (
    <div
      key={item.id}
      className="brass-card"
      style={{
        padding: '12px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
        background: 'var(--color-surface-raised)', minWidth: 0,
      }}
    >
      <div>
        {isGm && <div className="badge badge-gm" style={{ marginBottom: '6px', width: 'fit-content' }}>Owner: {item.ownerCharacterName ?? 'Unknown'}</div>}
        {/* Top row: Icon + name + quantity */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
          <div style={{ width: '32px', height: '32px', borderRadius: 'var(--radius-sm)', background: 'rgba(0, 0, 0, 0.4)', border: '1px solid rgba(255, 255, 255, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            {getCategoryIcon(item.category)}
          </div>
          <div style={{ flex: 1, overflow: 'hidden' }}>
            <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--color-text)', whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>{item.name}</div>
            <div style={{ fontSize: '0.75rem', color: 'var(--color-text-dim)' }}>{item.category}</div>
          </div>
          <div className="badge badge-gm" style={{ fontSize: '0.75rem', padding: '2px 6px' }}>x{item.quantity}</div>
        </div>
        <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)', marginBottom: '10px', overflowWrap: 'anywhere' }}>{item.description || 'Игровой предмет'}</div>
      </div>
      <div>{item.consumable ? <button className="btn btn-brass" onClick={() => setSelectedItem(item)} style={{ width: '100%', padding: '6px', fontSize: '0.8rem' }}><Sparkles size={14} /><span>Использовать</span></button>
        : item.equippable ? <button className={item.equipped ? 'btn btn-secondary' : 'btn btn-brass'} onClick={() => equipItem(item.id, !item.equipped)} style={{ width: '100%', padding: '6px', fontSize: '0.8rem' }} aria-pressed={item.equipped}><Shield size={14} /><span>{item.equipped ? 'Снять' : 'Экипировать'}</span></button>
        : <div style={{ fontSize: '0.75rem', textAlign: 'center', color: 'var(--color-text-dim)', padding: '4px' }}>Постоянный предмет</div>}</div>
    </div>
  );

  return <>
    {groups.map(([owner, group]) => <section key={owner} style={{ marginBottom: '18px' }}>
      {isGm && <h3 className="font-display" style={{ margin: '0 0 8px', fontSize: '1rem' }}>{owner}</h3>}
      <div style={{
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fill, minmax(min(200px, 100%), 1fr))',
      gap: '12px',
      }}>{group.map(renderItem)}</div>
    </section>)}
    {selectedItem && <ItemUseModal item={selectedItem} onClose={() => setSelectedItem(null)} />}
  </>;
};
