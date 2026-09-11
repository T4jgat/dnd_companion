import { DieType } from '@dnd/contracts';

export class RollOutOfRangeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RollOutOfRangeError';
  }
}

export class DiceService {
  private static readonly MAX_VALUES: Record<string, number> = {
    D4: 4,
    D6: 6,
    D8: 8,
    D10: 10,
    D12: 12,
    D20: 20,
    D100: 100,
  };

  /**
   * Validates that a physical dice roll entered by player/GM is within bounds.
   * Throws RollOutOfRangeError if out of bounds (AC-04).
   */
  static validateRoll(dieType: DieType, value: number, customMax?: number): void {
    if (!Number.isInteger(value)) {
      throw new RollOutOfRangeError(`Значение броска должно быть целым числом, получено: ${value}`);
    }

    if (value < 1) {
      throw new RollOutOfRangeError(`Минимальное значение для ${dieType} равно 1, получено: ${value}`);
    }

    const max = dieType === 'CUSTOM' ? (customMax ?? 20) : DiceService.MAX_VALUES[dieType];

    if (!max) {
      throw new RollOutOfRangeError(`Неизвестный тип кубика: ${dieType}`);
    }

    if (value > max) {
      throw new RollOutOfRangeError(
        `Значение ${value} превышает максимальное (${max}) для кубика типа ${dieType}`
      );
    }
  }

  /**
   * Evaluates simple dice string e.g. "2d4+2" or returns flat value.
   */
  static evaluateDiceString(diceExpr: string): number {
    const trimmed = diceExpr.trim().toLowerCase();
    const match = /^(\d+)d(\d+)(?:([+-])(\d+))?$/.exec(trimmed);
    if (!match) {
      const parsed = parseInt(trimmed, 10);
      return isNaN(parsed) ? 0 : parsed;
    }
    const count = parseInt(match[1], 10);
    const sides = parseInt(match[2], 10);
    const sign = match[3] === '-' ? -1 : 1;
    const bonus = match[4] ? parseInt(match[4], 10) * sign : 0;

    // For deterministic server evaluation if physical roll is not provided
    let sum = 0;
    for (let i = 0; i < count; i++) {
      sum += Math.floor(Math.random() * sides) + 1;
    }
    return Math.max(1, sum + bonus);
  }
}
