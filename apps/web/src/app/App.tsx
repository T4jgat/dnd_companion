import React, { useState, useEffect } from 'react';
import { GameProvider } from '../context/GameContext.js';
import { GameBoardView } from '../views/GameBoardView.js';
import { BootstrapView } from '../views/BootstrapView.js';
import { LobbyView } from '../views/LobbyView.js';
import { apiRequest } from '../api/client.js';

export const App: React.FC = () => {
  const [sessionId, setSessionId] = useState<string | null>(() => localStorage.getItem('dnd_session_id'));
  const [activeView, setActiveView] = useState<'BOOTSTRAP' | 'LOBBY' | 'GAME'>('BOOTSTRAP');

  useEffect(() => {
    // Check bootstrap status
    apiRequest<{ claimed: boolean }>('/bootstrap/status')
      .then((res) => {
        if (sessionId) {
          apiRequest('/auth/me').then(() => setActiveView('GAME')).catch(() => setActiveView(res.claimed ? 'LOBBY' : 'BOOTSTRAP'));
        } else if (res.claimed) {
          setActiveView('LOBBY');
        } else {
          setActiveView('BOOTSTRAP');
        }
      })
      .catch(() => {
        setActiveView('LOBBY');
      });
  }, [sessionId]);

  const handleBootstrapSuccess = (newSessionId: string, _newRole: 'GM' | 'PLAYER') => {
    setSessionId(newSessionId);
    setActiveView('GAME');
  };

  const handleEnterGame = (newSessionId: string) => {
    setSessionId(newSessionId);
    setActiveView('GAME');
  };

  const handleLogout = () => {
    localStorage.removeItem('dnd_session_id');
    localStorage.removeItem('dnd_role');
    setSessionId(null);
    apiRequest('/auth/logout', { method: 'POST' }).catch(() => {});
    setActiveView('LOBBY');
  };

  if (activeView === 'GAME' && sessionId) {
    return (
      <GameProvider sessionId={sessionId}>
        <GameBoardView onLogout={handleLogout} />
      </GameProvider>
    );
  }

  if (activeView === 'BOOTSTRAP') {
    return (
      <BootstrapView
        onSuccess={handleBootstrapSuccess}
        onSwitchToPlayer={() => setActiveView('LOBBY')}
      />
    );
  }

  return (
    <LobbyView
      onEnterGame={handleEnterGame}
      onSwitchToGm={() => setActiveView('BOOTSTRAP')}
    />
  );
};
