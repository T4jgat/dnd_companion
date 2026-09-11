import React, { useState } from 'react';
import { useGame } from '../context/GameContext.js';
import { Header } from '../components/Header.js';
import { BossCard } from '../components/BossCard.js';
import { EnemyRow } from '../components/EnemyRow.js';
import { PartyRow } from '../components/PartyRow.js';
import { InventoryDock } from '../components/InventoryDock.js';
import { CharacterStatsCard } from '../components/CharacterStatsCard.js';
import { ActionModal } from '../components/ActionModal.js';
import { EventLogDrawer } from '../components/EventLogDrawer.js';
import { GmLibraryModal } from '../components/GmLibraryModal.js';
import { apiRequest } from '../api/client.js';
import { Dices, UserCheck, ShieldAlert } from 'lucide-react';

interface GameBoardViewProps {
  onLogout: () => void;
}

export const GameBoardView: React.FC<GameBoardViewProps> = ({ onLogout }) => {
  const { state, loading, selectedEntity, openActionModal, addToast } = useGame();
  const [logOpen, setLogOpen] = useState(false);
  const [gmLibraryOpen, setGmLibraryOpen] = useState(false);
  const [lowerTab, setLowerTab] = useState<'INVENTORY' | 'STATS'>('INVENTORY');

  if (loading || !state) {
    return (
      <div className="fantasy-table-bg" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh' }}>
        <div style={{ textAlign: 'center', color: 'var(--color-brass-glow)' }}>
          <div style={{ fontSize: '3rem', animation: 'pulse 1.5s infinite' }}>🎲</div>
          <div className="font-display" style={{ marginTop: '12px', fontSize: '1.2rem' }}>
            Загрузка игрового стола...
          </div>
        </div>
      </div>
    );
  }

  const isGm = state.currentUser.role === 'GM';

  // Find boss if any in encounter
  const bossEntity = state.encounter.find((e) => e.type === 'BOSS');

  // Find currently selected character or default to assigned/first character
  let activeChar = state.characters.find((c) => c.id === selectedEntity?.id);
  if (!activeChar) {
    activeChar = state.characters.find((c) => c.isOwner) || state.characters[0];
  }

  // Pending participants waiting for GM approval
  const pendingParticipants = state.participants.filter((p) => p.approvalStatus === 'PENDING');

  const handleApproveParticipant = async (participantId: string, characterId?: string) => {
    try {
      await apiRequest(`/sessions/${state.session.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ participantId, characterId }),
      });
      addToast('Игрок одобрен', 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Ошибка одобрения';
      addToast(msg, 'error');
    }
  };

  const handleRejectParticipant = async (participantId: string) => {
    try {
      await apiRequest(`/sessions/${state.session.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ participantId }),
      });
      addToast('Запрос игрока отклонён', 'info');
    } catch (err: unknown) {
      addToast(err instanceof Error ? err.message : 'Ошибка отклонения', 'error');
    }
  };

  return (
    <div className="fantasy-table-bg" style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      {/* Top Header */}
      <Header
        onOpenLog={() => setLogOpen(true)}
        onOpenGmLibrary={() => setGmLibraryOpen(true)}
        onLogout={onLogout}
      />

      {/* Main Board Container (Layout based on mock S.pdf) */}
      <main style={{
        flex: 1,
        maxWidth: '1440px',
        width: '100%',
        margin: '0 auto',
        padding: '16px 20px 80px',
        display: 'flex',
        flexDirection: 'column',
        gap: '20px',
      }}>
        {/* GM Alert: Pending players waiting for approval */}
        {isGm && pendingParticipants.length > 0 && (
          <div style={{
            background: 'rgba(245, 158, 11, 0.15)',
            border: '1px solid var(--color-warning)',
            borderRadius: 'var(--radius-card)',
            padding: '12px 16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <ShieldAlert size={18} color="var(--color-warning)" />
              <span style={{ fontSize: '0.9rem', color: '#fef3c7' }}>
                Ожидают подтверждения: {pendingParticipants.map((p) => p.playerName).join(', ')}
              </span>
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {pendingParticipants.map((p) => (
                <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <select
                    id={`char-select-${p.id}`}
                    defaultValue={state.characters[0]?.id || ''}
                    style={{
                      padding: '4px 8px',
                      background: 'var(--color-surface-raised)',
                      color: 'var(--color-text)',
                      border: '1px solid var(--color-frame-border)',
                      borderRadius: 'var(--radius-sm)',
                      fontSize: '0.8rem',
                    }}
                  >
                    {state.characters.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                  <button
                    className="btn btn-brass"
                    onClick={() => {
                      const select = document.getElementById(`char-select-${p.id}`) as HTMLSelectElement;
                      handleApproveParticipant(p.id, select?.value);
                    }}
                    style={{ padding: '4px 10px', fontSize: '0.8rem' }}
                  >
                    <UserCheck size={14} />
                    <span>Одобрить ({p.playerName})</span>
                  </button>
                  <button
                    className="btn btn-danger"
                    onClick={() => handleRejectParticipant(p.id)}
                    style={{ padding: '4px 10px', fontSize: '0.8rem' }}
                  >
                    Отклонить
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 1. Zone 1: Boss Zone */}
        {bossEntity && (
          <section>
            <BossCard boss={bossEntity} />
          </section>
        )}

        {/* 2. Zone 2: Active Enemies Zone */}
        <section>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
            <h2 className="font-display" style={{ fontSize: '1rem', color: 'var(--color-brass-glow)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
              Активные противники
            </h2>
          </div>
          <EnemyRow enemies={state.encounter} />
        </section>

        {/* 3. Zone 3: Player Characters Zone */}
        <section>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
            <h2 className="font-display" style={{ fontSize: '1rem', color: 'var(--color-brass-glow)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
              Герои партии
            </h2>
          </div>
          <PartyRow characters={state.characters} />
        </section>

        {/* 4. Lower Deck: Inventory & Character Stats */}
        <div className="mobile-only lower-tabs" role="tablist" aria-label="Нижняя панель">
          <button className={`btn ${lowerTab === 'INVENTORY' ? 'btn-brass' : 'btn-secondary'}`} onClick={() => setLowerTab('INVENTORY')} role="tab" aria-selected={lowerTab === 'INVENTORY'}>Инвентарь</button>
          <button className={`btn ${lowerTab === 'STATS' ? 'btn-brass' : 'btn-secondary'}`} onClick={() => setLowerTab('STATS')} role="tab" aria-selected={lowerTab === 'STATS'}>Характеристики</button>
        </div>
        <section className="lower-deck">
          {/* Inventory Zone (Zone 4) */}
          <div className={lowerTab === 'INVENTORY' ? 'lower-panel-active' : 'lower-panel-inactive'}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
              <h2 className="font-display" style={{ fontSize: '1rem', color: 'var(--color-brass-glow)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                Инвентарь и предметы
              </h2>
            </div>
            <InventoryDock items={state.inventory} />
          </div>

          {/* Character Stats Zone (Zone 5) */}
          <div className={lowerTab === 'STATS' ? 'lower-panel-active' : 'lower-panel-inactive'}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
              <h2 className="font-display" style={{ fontSize: '1rem', color: 'var(--color-brass-glow)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                Лист характеристик
              </h2>
            </div>
            {activeChar ? (
              <CharacterStatsCard character={activeChar} />
            ) : (
              <div style={{ color: 'var(--color-text-muted)', textAlign: 'center', padding: '20px' }}>
                Выберите персонажа для просмотра характеристик.
              </div>
            )}
          </div>
        </section>
      </main>

      {/* Floating Action Button (FAB) for Quick Physical Dice Action */}
      <div style={{
        position: 'fixed',
        bottom: '24px',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 90,
      }}>
        <button
          className="btn btn-brass"
          onClick={() => openActionModal()}
          style={{
            padding: '12px 24px',
            borderRadius: 'var(--radius-pill)',
            fontSize: '1rem',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.8), 0 0 16px rgba(201, 156, 96, 0.5)',
            border: '2px solid var(--color-brass-glow)',
          }}
        >
          <Dices size={20} />
          <span>Сделать действие / Бросок кубика</span>
        </button>
      </div>

      {/* Modals & Drawers */}
      <ActionModal />
      <EventLogDrawer open={logOpen} onClose={() => setLogOpen(false)} />
      <GmLibraryModal open={gmLibraryOpen} onClose={() => setGmLibraryOpen(false)} />
    </div>
  );
};
