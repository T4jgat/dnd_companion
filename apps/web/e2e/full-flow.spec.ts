import { expect, test } from '@playwright/test';
import { execFileSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const workspace = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const composeFile = path.join(workspace, 'compose.validation.yaml');

test('GM/player Docker flow, reconnect, responsive tabs and cookie-only auth', async ({ browser }) => {
  const gmContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const gm = await gmContext.newPage();
  await gm.goto('/');
  await expect(gm.getByText('Инициализация роли мастера')).toBeVisible();
  await gm.getByPlaceholder(/Выведен в терминал/).fill(process.env.E2E_BOOTSTRAP_CODE!);
  await gm.getByRole('button', { name: 'Активировать мастера' }).click();
  await expect(gm.getByText('Основная игровая сессия')).toBeVisible();
  await expect.poll(() => gm.getByText('Онлайн').count()).toBe(1);
  expect(await gm.evaluate(() => localStorage.getItem('dnd_token'))).toBeNull();

  const roomText = await gm.getByText('Код:').locator('..').innerText();
  const roomCode = roomText.match(/[A-F0-9]{6}/)?.[0];
  expect(roomCode).toBeTruthy();

  const playerContext = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const player = await playerContext.newPage();
  await player.goto('/');
  await expect(player.getByText('Подключение к сессии')).toBeVisible();
  await player.getByPlaceholder(/6 знаков/).fill(roomCode!);
  await player.getByPlaceholder(/Например: Аружан/).fill('E2E Player');
  await player.getByRole('button', { name: 'Подключиться к игре' }).click();
  await expect(player.getByText('Ожидание мастера...')).toBeVisible();

  await expect(gm.getByText(/Ожидают подтверждения: E2E Player/)).toBeVisible();
  await gm.getByRole('button', { name: /Одобрить \(E2E Player\)/ }).click();
  await expect(player.getByText('Допуск получен!')).toBeVisible({ timeout: 10_000 });
  await player.getByRole('button', { name: 'Войти на игровой стол' }).click();
  await expect(player.getByText('Герои партии')).toBeVisible();
  expect(await player.evaluate(() => localStorage.getItem('dnd_token'))).toBeNull();

  await gm.getByTitle('Библиотека мастера').click();
  await gm.getByRole('button', { name: 'Управление' }).click();
  await gm.getByRole('button', { name: 'Активна' }).click();
  await expect(gm.getByText('Статус сессии изменен: ACTIVE')).toBeVisible();

  await expect(player.getByRole('tab', { name: 'Инвентарь' })).toBeVisible();
  await expect(player.getByRole('tab', { name: 'Характеристики' })).toBeVisible();
  await player.getByRole('tab', { name: 'Характеристики' }).click();
  await expect(player.getByText('Лист характеристик')).toBeVisible();

  const persistedHp = await player.evaluate(async () => {
    const state = await fetch('/api/sessions/' + localStorage.getItem('dnd_session_id') + '/state').then((response) => response.json());
    const character = state.characters.find((entry: { id: string }) => entry.id === state.currentUser.characterId);
    const csrf = document.cookie.split('; ').find((entry) => entry.startsWith('csrf_token='))?.split('=')[1];
    const response = await fetch('/api/actions', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'x-csrf-token': decodeURIComponent(csrf || '') },
      body: JSON.stringify({
        clientCommandId: crypto.randomUUID(),
        sessionId: state.session.id,
        actorEntityId: character.id,
        actionType: 'DAMAGE',
        targetEntityId: character.id,
        amount: 1,
      }),
    });
    if (!response.ok) throw new Error(await response.text());
    return character.currentHp - 1;
  });

  execFileSync('docker', ['compose', '-f', composeFile, 'restart', 'app'], { cwd: workspace });
  await expect.poll(async () => {
    try {
      return (await player.request.get('/health/ready')).status();
    } catch {
      return 0;
    }
  }, { timeout: 20_000 }).toBe(200);
  await player.reload();
  await expect(player.getByText('Герои партии')).toBeVisible();
  await expect.poll(() => player.getByText('Онлайн').count()).toBe(1);
  const restoredState = await player.evaluate(() => fetch('/api/sessions/' + localStorage.getItem('dnd_session_id') + '/state').then((response) => response.json()));
  const restoredCharacter = restoredState.characters.find((entry: { id: string }) => entry.id === restoredState.currentUser.characterId);
  expect(restoredCharacter.currentHp).toBe(persistedHp);

  await gmContext.close();
  await playerContext.close();
});
