import React from 'react';
import { ItemInstanceProjection } from '@dnd/contracts';
import { useGame } from '../context/GameContext.js';
import { Sparkles, Package, FlaskConical, Shield, Sword } from 'lucide-react';

interface InventoryDockProps {
  items: ItemInstanceProjection[];
}

export const InventoryDock: React.FC<InventoryDockProps> = ({ items }) => {
  const { useItem, equipItem } = useGame();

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

  return (
    <div style={{
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))',
      gap: '12px',
    }}>
      {items.map((item) => (
        <div
          key={item.id}
          className="brass-card"
          style={{
            padding: '12px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            background: 'var(--color-surface-raised)',
          }}
        >
          <div>
            {/* Top row: Icon + name + quantity */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
              <div style={{
                width: '32px',
                height: '32px',
                borderRadius: 'var(--radius-sm)',
                background: 'rgba(0, 0, 0, 0.4)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}>
                {getCategoryIcon(item.category)}
              </div>

              <div style={{ flex: 1, overflow: 'hidden' }}>
                <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--color-text)', whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>
                  {item.name}
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-dim)' }}>
                  {item.category}
                </div>
              </div>

              {/* Quantity badge */}
              <div className="badge badge-gm" style={{ fontSize: '0.75rem', padding: '2px 6px' }}>
                x{item.quantity}
              </div>
            </div>

            {/* Description */}
            <div style={{
              fontSize: '0.8rem',
              color: 'var(--color-text-muted)',
              marginBottom: '10px',
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
            }}>
              {item.description || 'Игровой предмет'}
            </div>
          </div>

          {/* Action Button: Use item if consumable */}
          <div>
            {item.consumable ? (
              <button
                className="btn btn-brass"
                onClick={() => useItem(item.id)}
                style={{ width: '100%', padding: '6px', fontSize: '0.8rem' }}
              >
                <Sparkles size={14} />
                <span>Использовать</span>
              </button>
            ) : item.equippable ? (
              <button
                className={item.equipped ? 'btn btn-secondary' : 'btn btn-brass'}
                onClick={() => equipItem(item.id, !item.equipped)}
                style={{ width: '100%', padding: '6px', fontSize: '0.8rem' }}
                aria-pressed={item.equipped}
              >
                <Shield size={14} />
                <span>{item.equipped ? 'Снять' : 'Экипировать'}</span>
              </button>
            ) : (
              <div style={{ fontSize: '0.75rem', textAlign: 'center', color: 'var(--color-text-dim)', padding: '4px' }}>
                Постоянный предмет
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
};
