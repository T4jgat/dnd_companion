import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { io, Socket } from 'socket.io-client';
import { GameStateProjection, PerformActionDto, WsEventEnvelope } from '@dnd/contracts';
import { apiRequest, ApiError } from '../api/client.js';

interface Toast {
  id: string;
  type: 'info' | 'success' | 'error';
  message: string;
}

interface GameContextType {
  state: GameStateProjection | null;
  loading: boolean;
  connected: boolean;
  selectedEntity: { type: 'CHARACTER' | 'ENCOUNTER_ENTITY'; id: string } | null;
  setSelectedEntity: (ent: { type: 'CHARACTER' | 'ENCOUNTER_ENTITY'; id: string } | null) => void;
  actionModalOpen: boolean;
  setActionModalOpen: (open: boolean) => void;
  actionDraft: {
    actorId?: string;
    targetId?: string;
    actionType?: 'ATTACK' | 'DAMAGE' | 'HEAL' | 'ABILITY_CHECK' | 'SAVING_THROW';
  };
  openActionModal: (params?: {
    actorId?: string;
    targetId?: string;
    actionType?: 'ATTACK' | 'DAMAGE' | 'HEAL' | 'ABILITY_CHECK' | 'SAVING_THROW';
  }) => void;
  closeActionModal: () => void;
  performAction: (dto: Omit<PerformActionDto, 'clientCommandId' | 'sessionId'>) => Promise<void>;
  useItem: (instanceId: string, targetEntityId?: string) => Promise<void>;
  equipItem: (instanceId: string, equipped: boolean) => Promise<void>;
  grantItem: (characterId: string, templateId: string, quantity?: number) => Promise<void>;
  undoLatest: () => Promise<void>;
  refreshState: () => Promise<void>;
  toasts: Toast[];
  addToast: (message: string, type?: 'info' | 'success' | 'error') => void;
  removeToast: (id: string) => void;
}

const GameContext = createContext<GameContextType | null>(null);

export const GameProvider: React.FC<{ children: React.ReactNode; sessionId: string }> = ({
  children,
  sessionId,
}) => {
  const [state, setState] = useState<GameStateProjection | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [connected, setConnected] = useState<boolean>(false);
  const [selectedEntity, setSelectedEntity] = useState<{
    type: 'CHARACTER' | 'ENCOUNTER_ENTITY';
    id: string;
  } | null>(null);
  const [actionModalOpen, setActionModalOpen] = useState(false);
  const [actionDraft, setActionDraft] = useState<{
    actorId?: string;
    targetId?: string;
    actionType?: 'ATTACK' | 'DAMAGE' | 'HEAL' | 'ABILITY_CHECK' | 'SAVING_THROW';
  }>({});
  const [toasts, setToasts] = useState<Toast[]>([]);

  const addToast = useCallback((message: string, type: 'info' | 'success' | 'error' = 'info') => {
    const id = Math.random().toString(36).substring(2, 9);
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Fetch Authoritative Snapshot
  const refreshState = useCallback(async () => {
    try {
      const snap = await apiRequest<GameStateProjection>(`/sessions/${sessionId}/state`);
      setState(snap);
      setLoading(false);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Не удалось загрузить состояние';
      addToast(msg, 'error');
      setLoading(false);
    }
  }, [sessionId, addToast]);

  // Setup Socket.IO connection
  useEffect(() => {
    refreshState();

    const socket: Socket = io({
      auth: { sessionId },
      withCredentials: true,
      transports: ['websocket', 'polling'],
    });

    socket.on('connect', () => {
      setConnected(true);
      refreshState();
    });

    socket.on('disconnect', () => {
      setConnected(false);
    });

    socket.on('game:snapshot', (snap: GameStateProjection) => {
      setState(snap);
      setLoading(false);
    });

    socket.on('game:update', (envelope: WsEventEnvelope<GameStateProjection>) => {
      setState((current) => {
        if (!current) return envelope.payload;
        if (envelope.stateVersion <= current.session.stateVersion) return current;
        if (envelope.stateVersion > current.session.stateVersion + 1) {
          void refreshState();
          return current;
        }
        return envelope.payload;
      });
    });

    return () => {
      socket.disconnect();
    };
  }, [sessionId, refreshState]);

  const openActionModal = (params?: {
    actorId?: string;
    targetId?: string;
    actionType?: 'ATTACK' | 'DAMAGE' | 'HEAL' | 'ABILITY_CHECK' | 'SAVING_THROW';
  }) => {
    setActionDraft(params || {});
    setActionModalOpen(true);
  };

  const closeActionModal = () => {
    setActionModalOpen(false);
    setActionDraft({});
  };

  const performAction = async (dto: Omit<PerformActionDto, 'clientCommandId' | 'sessionId'>) => {
    if (!state) return;
    const commandId = crypto.randomUUID();
    try {
      const res = await apiRequest<{ success: boolean; result: { description: string } }>(
        '/actions',
        {
          method: 'POST',
          body: JSON.stringify({
            ...dto,
            sessionId: state.session.id,
            clientCommandId: commandId,
          }),
        }
      );
      addToast(res.result.description, 'success');
      closeActionModal();
    } catch (err: unknown) {
      const msg = err instanceof ApiError ? err.message : 'Ошибка выполнения действия';
      addToast(msg, 'error');
      throw err;
    }
  };

  const useItem = async (instanceId: string, targetEntityId?: string) => {
    if (!state) return;
    try {
      const res = await apiRequest<{ success: boolean; description: string }>('/items/use', {
        method: 'POST',
        body: JSON.stringify({
          clientCommandId: crypto.randomUUID(),
          instanceId,
          targetEntityId,
          sessionId: state.session.id,
        }),
      });
      addToast(res.description, 'success');
    } catch (err: unknown) {
      const msg = err instanceof ApiError ? err.message : 'Ошибка расхода предмета';
      addToast(msg, 'error');
      throw err;
    }
  };

  const grantItem = async (characterId: string, templateId: string, quantity = 1) => {
    if (!state) return;
    try {
      const res = await apiRequest<{ success: boolean; description: string }>(
        `/characters/${characterId}/items/grant`,
        {
          method: 'POST',
          body: JSON.stringify({
            templateId,
            quantity,
            sessionId: state.session.id,
          }),
        }
      );
      addToast(res.description, 'success');
    } catch (err: unknown) {
      const msg = err instanceof ApiError ? err.message : 'Ошибка выдачи предмета';
      addToast(msg, 'error');
      throw err;
    }
  };

  const equipItem = async (instanceId: string, equipped: boolean) => {
    if (!state) return;
    try {
      await apiRequest(`/items/instances/${instanceId}/equip`, {
        method: 'PATCH',
        body: JSON.stringify({ sessionId: state.session.id, equipped }),
      });
      addToast(equipped ? 'Предмет экипирован' : 'Предмет снят', 'success');
    } catch (err: unknown) {
      const msg = err instanceof ApiError ? err.message : 'Ошибка экипировки';
      addToast(msg, 'error');
      throw err;
    }
  };

  const undoLatest = async () => {
    if (!state) return;
    try {
      const res = await apiRequest<{ success: boolean; description: string }>(
        `/sessions/${state.session.id}/undo`,
        {
          method: 'POST',
          body: JSON.stringify({}),
        }
      );
      addToast(res.description, 'info');
    } catch (err: unknown) {
      const msg = err instanceof ApiError ? err.message : 'Отмена невозможна';
      addToast(msg, 'error');
    }
  };

  return (
    <GameContext.Provider
      value={{
        state,
        loading,
        connected,
        selectedEntity,
        setSelectedEntity,
        actionModalOpen,
        setActionModalOpen,
        actionDraft,
        openActionModal,
        closeActionModal,
        performAction,
        useItem,
        equipItem,
        grantItem,
        undoLatest,
        refreshState,
        toasts,
        addToast,
        removeToast,
      }}
    >
      {children}
      {/* Global Toasts */}
      <div className="toast-container">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.type}`} onClick={() => removeToast(t.id)}>
            <span>{t.type === 'error' ? '⚠️' : t.type === 'success' ? '⚔️' : '📜'}</span>
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </GameContext.Provider>
  );
};

export const useGame = () => {
  const ctx = useContext(GameContext);
  if (!ctx) throw new Error('useGame must be used within GameProvider');
  return ctx;
};
