import { evaluatePrerequisite } from './prerequisite';

describe('evaluatePrerequisite', () => {
  it('treats null or undefined as always satisfied', () => {
    expect(evaluatePrerequisite(null, 0)).toBe(true);
    expect(evaluatePrerequisite(undefined, 0)).toBe(true);
  });

  it('evaluates fragment_count with gte, lt and eq', () => {
    expect(evaluatePrerequisite({ type: 'fragment_count', op: 'gte', value: 1 }, 1)).toBe(true);
    expect(evaluatePrerequisite({ type: 'fragment_count', op: 'gte', value: 2 }, 1)).toBe(false);
    expect(evaluatePrerequisite({ type: 'fragment_count', op: 'lt', value: 1 }, 0)).toBe(true);
    expect(evaluatePrerequisite({ type: 'fragment_count', op: 'lt', value: 1 }, 1)).toBe(false);
    expect(evaluatePrerequisite({ type: 'fragment_count', op: 'eq', value: 2 }, 2)).toBe(true);
    expect(evaluatePrerequisite({ type: 'fragment_count', op: 'eq', value: 2 }, 1)).toBe(false);
  });

  it('rejects unknown or malformed prerequisites', () => {
    expect(evaluatePrerequisite('gte 1', 5)).toBe(false);
    expect(evaluatePrerequisite({ type: 'other', op: 'gte', value: 1 }, 5)).toBe(false);
    expect(evaluatePrerequisite({ type: 'fragment_count', op: 'gt', value: 1 }, 5)).toBe(false);
    expect(evaluatePrerequisite({ type: 'fragment_count', op: 'gte', value: -1 }, 5)).toBe(false);
    expect(evaluatePrerequisite({ type: 'fragment_count', op: 'gte', value: 1.5 }, 5)).toBe(false);
  });
});
